// js/views/program-view.js — "🗓️ Program" v2.4.0
// - Tidsbestemt Træningsmaks (TM) med historik, direkte tal-input & AMRAP / 1RM-rekalibrering
// - Låst iPad-Kiosk (både via Live QR over Firebase OG lokal fuldskærms-lås med PIN)
import {
  ensureProgramData,
  parseProgramTemplate,
  resolveAthleteTM,
  recordAthleteTmUpdate,
  calculateRecalibrated1RM,
  formatTmDateShort,
  roundWeightKg,
  normalizeLiftKey,
  DEFAULT_LIFTOSCRIPT_TEMPLATE
} from "../program-engine.js?v=19";
import { uid, STATIC_DEFAULT_LOGO_CANDIDATES } from "../storage.js?v=19";
import { generateQrSvg } from "../qr-svg.js?v=19";
import { getFirestoreForLiveCapture } from "../cloud-sync.js?v=19";

const LIVE_COLLECTION = "styrke_live_captures";
const PUBLIC_BASE_URL_KEY = "styrke_vbt_lab_public_base_url";
const TM_HOST_Listeners = new Map();

export function isTmQrKioskMode(hashStr = typeof window !== "undefined" ? window.location.hash : "") {
  return String(hashStr || "").includes("tmkiosk=");
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtKg(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return "–";
  const n = Number(val);
  return Number.isInteger(n) ? `${n}` : n.toLocaleString("da-DK", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function shortTeamName(tag) {
  return String(tag || "").replace(/^VIH Styrketræning\//i, "");
}

function getTeamTags(state) {
  const seen = new Set();
  const out = [];
  for (const tm of state.labSettings?.teams || []) {
    const tg = String(tm.tag || tm.name || "").trim();
    if (tg && !seen.has(tg)) { seen.add(tg); out.push(tg); }
  }
  for (const a of state.athletes || []) {
    if (a.profile?.archived || (!state.labSettings?.showExamples && a.profile?.category === "Eksempel")) continue;
    for (const tg of a.profile?.tags || []) {
      const clean = String(tg || "").trim();
      if (clean && !seen.has(clean)) { seen.add(clean); out.push(clean); }
    }
  }
  return out;
}

function getTeamAthletes(state, teamTag) {
  return (state.athletes || [])
    .filter((a) => {
      if (a.profile?.archived) return false;
      if (!state.labSettings?.showExamples && a.profile?.category === "Eksempel") return false;
      if (!teamTag) return true;
      const tags = a.profile?.tags || [];
      return tags.includes(teamTag) || a.profile?.groupTag === teamTag;
    })
    .sort((a, b) => String(a.profile?.name || "").localeCompare(String(b.profile?.name || ""), "da"));
}

// Persistent local UI state
let progSubTab = "print"; // 'print' | 'tm_ipad' | 'editor'
let selectedTeam = "";
let selectedWeekIdx = 0;
let selectedPrintAthId = "__all__";
let selectedTmAthId = "";
let openCalcKey = "";
let openHistKey = "";
let localKioskLocked = false;
let _cachedTplText = null;
let _cachedParsedTpl = null;
let _resolvedStaticProgLogo = undefined;
let _isProbingStaticProgLogo = false;
let _staticProgLogoWaiters = [];

function ensureStaticProgLogoResolved(onResolved) {
  if (_resolvedStaticProgLogo !== undefined) return _resolvedStaticProgLogo;
  if (typeof Image === "undefined") {
    _resolvedStaticProgLogo = "./assets/logo.svg";
    return _resolvedStaticProgLogo;
  }
  if (typeof onResolved === "function") _staticProgLogoWaiters.push(onResolved);
  if (_isProbingStaticProgLogo) return "";
  _isProbingStaticProgLogo = true;

  const finish = (found) => {
    _resolvedStaticProgLogo = found;
    _isProbingStaticProgLogo = false;
    const list = _staticProgLogoWaiters.splice(0);
    for (const fn of list) {
      try { fn(found); } catch {}
    }
  };

  let idx = 0;
  const tryNext = () => {
    if (idx >= STATIC_DEFAULT_LOGO_CANDIDATES.length) {
      finish("");
      return;
    }
    const cand = STATIC_DEFAULT_LOGO_CANDIDATES[idx++];
    const img = new Image();
    img.onload = () => finish(cand);
    img.onerror = tryNext;
    img.src = cand;
  };
  tryNext();
  return "";
}

function getParsedTemplateCached(text) {
  const s = String(text || "");
  if (_cachedTplText !== s || !_cachedParsedTpl) {
    _cachedTplText = s;
    _cachedParsedTpl = parseProgramTemplate(s);
  }
  return _cachedParsedTpl;
}

function getBaseShortName(modId) {
  const map = {
    back_squat: "Squat",
    bench_press: "Bænk",
    deadlift: "Dødløft",
    military_press: "Military",
    front_squat: "Front Sq",
    trap_bar_deadlift: "Trap Bar",
    hip_thrust: "Hip Thrust"
  };
  return map[modId] || "";
}

function getCachedAthleteTM(athlete, exName, programData, tmCache) {
  if (!tmCache) return resolveAthleteTM(athlete, exName, programData);
  const k = `${athlete?.id || ""}::${exName}`;
  if (!tmCache.has(k)) tmCache.set(k, resolveAthleteTM(athlete, exName, programData));
  return tmCache.get(k);
}

function renderSetChipsHtml(ex, athlete, programData, roundStep, tmCache = null) {
  const tmInfo = getCachedAthleteTM(athlete, ex.name, programData, tmCache);
  const tmKg = tmInfo.tmKg;
  const inheritsBase = ex.isVariant && tmInfo.source !== "independent" && tmInfo.baseModId;
  const baseLbl = inheritsBase ? ` af ${getBaseShortName(tmInfo.baseModId)}` : "";

  const chips = (ex.setGroups || []).map((sg) => {
    const srText = `${sg.sets}×${sg.reps}`;
    let kgHtml = "";
    if (sg.pct !== null && tmKg) {
      const calc = roundWeightKg((tmKg * sg.pct) / 100, roundStep);
      kgHtml = `<strong>${fmtKg(calc)} kg</strong> <small style="color:#64748b;">(${sg.pct}%${esc(baseLbl)})</small>`;
    } else if (sg.pct !== null) {
      kgHtml = `<strong>${sg.pct}%${esc(baseLbl)}</strong>`;
    }
    const rpeHtml = sg.rpe ? `<span class="prog-rpe">@RPE ${esc(sg.rpe)}</span>` : "";
    return `<span class="prog-set-chip"><span>${esc(srText)}</span>${kgHtml}${rpeHtml}</span>`;
  });

  return chips.join("") || `<span class="help-text">–</span>`;
}

function renderWarmupHtml(ex, athlete, programData, roundStep, tmCache = null) {
  if (!ex.warmupGroups || !ex.warmupGroups.length) return "";
  const tmInfo = getCachedAthleteTM(athlete, ex.name, programData, tmCache);
  const tmKg = tmInfo.tmKg;
  const firstWorkPct = (ex.setGroups || []).find((sg) => sg.pct !== null)?.pct ?? null;
  const workBaseKg = (tmKg && firstWorkPct !== null)
    ? roundWeightKg((tmKg * firstWorkPct) / 100, roundStep)
    : tmKg;

  const parts = ex.warmupGroups.map((wg) => {
    if (wg.pct !== null && workBaseKg) {
      const kg = Math.max(20, roundWeightKg((workBaseKg * wg.pct) / 100, roundStep) || 20);
      return `${wg.sets}×${wg.reps} @ ${fmtKg(kg)} kg`;
    }
    return `${wg.sets}×${wg.reps}${wg.pct !== null ? ` (${wg.pct}% af arbejdssæt)` : ""}`;
  });
  return `<div class="prog-warmup-line">Opvarmning: ${esc(parts.join(" · "))}</div>`;
}

function renderAthleteWeekSheet({ athlete, week, teamTag, logoUrl, programData, roundStep, showWarmup, tmCache = null }) {
  const tmSq = getCachedAthleteTM(athlete, "Squat", programData, tmCache);
  const tmBn = getCachedAthleteTM(athlete, "Bench Press", programData, tmCache);
  const tmDl = getCachedAthleteTM(athlete, "Deadlift", programData, tmCache);

  const tmSummary = [
    tmSq.tmKg ? `SQ: ${fmtKg(tmSq.tmKg)} kg` : null,
    tmBn.tmKg ? `BP: ${fmtKg(tmBn.tmKg)} kg` : null,
    tmDl.tmKg ? `DL: ${fmtKg(tmDl.tmKg)} kg` : null
  ].filter(Boolean).join(" · ");

  return `
    <article class="prog-sheet">
      <header class="prog-sheet-header">
        <div>
          <div class="prog-sheet-ath-name">${esc(athlete.profile?.name || "Udøver")}</div>
          <div class="prog-sheet-meta">
            <span class="prog-sheet-meta-pill">${esc(week.title)}</span>
            <span>${esc(shortTeamName(teamTag))}</span>
            ${tmSummary ? `<span>TM: ${esc(tmSummary)}</span>` : ""}
          </div>
        </div>
        <div class="prog-sheet-logo-slot">${logoUrl ? `<img src="${esc(logoUrl)}" alt="Logo" class="prog-sheet-logo" style="height:44px;width:auto;max-height:48px;max-width:170px;object-fit:contain;display:block;" />` : ""}</div>
      </header>

      ${week.days.map((day) => `
        <div class="prog-day-block">
          <div class="prog-day-head ${day.isOptional ? "is-optional" : ""}">
            <span>${esc(day.title)}</span>
            ${day.isOptional ? `<span class="prog-opt-badge">Frivillig dag</span>` : `<span style="font-size:10.5px;opacity:0.85;">RPE / Note</span>`}
          </div>
          <table class="prog-day-table">
            <thead>
              <tr>
                <th style="width:36%;">Øvelse &amp; fokuspunkter</th>
                <th>Sæt × Reps &amp; Vægt</th>
                <th style="width:92px;text-align:right;">Udført</th>
              </tr>
            </thead>
            <tbody>
              ${day.exercises.map((ex) => `
                <tr>
                  <td>
                    <div class="prog-ex-name">${esc(ex.name)}</div>
                    ${ex.note ? `<div class="prog-ex-note">${esc(ex.note)}</div>` : ""}
                  </td>
                  <td>
                    <div class="prog-set-pills">${renderSetChipsHtml(ex, athlete, programData, roundStep, tmCache)}</div>
                    ${showWarmup ? renderWarmupHtml(ex, athlete, programData, roundStep, tmCache) : ""}
                  </td>
                  <td class="prog-check-col">RPE ___ <span class="prog-check-box"></span></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `).join("")}
    </article>
  `;
}

// ==================== SHARED TM LIFT CARD HTML ====================
function renderTmLiftCardHtml({ liftName, info, isVariant = false }) {
  const pctOfTest = info.test1rm && info.tmKg ? Math.round((info.tmKg / info.test1rm) * 100) : null;
  const isCalcOpen = openCalcKey === liftName;
  const isHistOpen = openHistKey === liftName;
  const isIndep = info.source === "independent";
  const isNewTestWinner = info.source === "test_1rm_newer";

  const borderCol = isNewTestWinner ? "#0284c7" : (isIndep || info.source === "adjusted" ? "#2d6a4f" : "#d1dfd7");
  const bgCol = isNewTestWinner ? "#f0f9ff" : (isIndep ? "#f4f8f5" : "#ffffff");

  return `
    <div class="tm-card" style="border-color:${borderCol};background:${bgCol};">
      <div class="flex-between" style="gap:6px;">
        <span class="tm-card-title" style="font-size:${isVariant ? "13px" : "14.5px"};">${esc(liftName)}</span>
        ${isVariant
          ? `<span style="font-size:10.5px;font-weight:800;padding:2px 7px;border-radius:999px;background:${isIndep ? "#dcfce7" : "#f1f5f9"};color:${isIndep ? "#15803d" : "#475569"};">${isIndep ? "Eget TM" : "Arver"}</span>`
          : (pctOfTest !== null && pctOfTest !== 100
              ? `<span class="badge" style="background:#fef3c7;color:#92400e;font-size:11px;">${pctOfTest}% af test (${fmtKg(info.test1rm)} kg)</span>`
              : (info.test1rm ? `<span class="help-text" style="font-size:11px;">Test-1RM: ${fmtKg(info.test1rm)} kg</span>` : ""))}
      </div>

      <div class="tm-val-big mono" style="font-size:${isVariant ? "20px" : "24px"};">
        ${info.tmKg ? `${fmtKg(info.tmKg)} kg` : "Ikke sat"}
      </div>

      <div style="font-size:11px;color:${isNewTestWinner ? "#0369a1" : "#475569"};font-weight:${isNewTestWinner ? "700" : "500"};margin-bottom:8px;min-height:15px;">
        🕒 ${esc(info.statusText || "")}
      </div>

      <!-- Direkte kg-indtastning -->
      <div style="display:flex;gap:5px;margin-bottom:7px;">
        <input
          type="number"
          step="0.5"
          min="10"
          max="500"
          class="compact-input mono"
          data-tm-direct-inp="${esc(liftName)}"
          value="${info.tmKg !== null && info.tmKg !== undefined ? info.tmKg : ""}"
          placeholder="Tast TM i kg..."
          style="flex:1;height:32px;font-size:13px;font-weight:700;"
        />
        <button type="button" class="btn btn-primary btn-xs" data-tm-direct-save="${esc(liftName)}" style="background:#1b4332;border-color:#1b4332;padding:0 11px;">
          Gem
        </button>
      </div>

      <!-- Hurtigknapper + 1RM-beregner toggle -->
      <div class="tm-btn-row" style="align-items:center;">
        ${!isVariant ? `<button type="button" class="btn btn-secondary btn-xs" data-tm-adj="${esc(liftName)}" data-tm-mode="pct" data-tm-val="-5">−5%</button>` : ""}
        <button type="button" class="btn btn-secondary btn-xs" data-tm-adj="${esc(liftName)}" data-tm-mode="kg" data-tm-val="-2.5">−2,5</button>
        <button type="button" class="btn btn-secondary btn-xs" data-tm-adj="${esc(liftName)}" data-tm-mode="kg" data-tm-val="2.5">+2,5</button>
        ${!isVariant ? `<button type="button" class="btn btn-secondary btn-xs" data-tm-adj="${esc(liftName)}" data-tm-mode="pct" data-tm-val="5">+5%</button>` : ""}
        <button type="button" class="btn ${isCalcOpen ? "btn-primary" : "btn-ghost"} btn-xs" data-tm-togcalc="${esc(liftName)}" title="Rekalibrér 1RM ud fra AMRAP / reps-sæt">
          🧮 1RM
        </button>
        ${info.history?.length ? `<button type="button" class="btn btn-ghost btn-xs" data-tm-toghist="${esc(liftName)}" title="Se tidsstemplet TM-historik">🕒 (${info.history.length})</button>` : ""}
        ${(isVariant && isIndep) || (!isVariant && info.source === "adjusted") ? `
          <button type="button" class="btn btn-ghost btn-xs" data-tm-reset="${esc(liftName)}" title="Gå tilbage til Test-1RM / arv">↩</button>
        ` : ""}
      </div>

      <!-- Udfoldelig 1RM / AMRAP Lommeregner -->
      ${isCalcOpen ? `
        <div style="margin-top:10px;padding:10px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;">
          <div style="font-size:11px;font-weight:800;color:#1b4332;margin-bottom:6px;">🧮 Rekalibrér TM fra sæt / AMRAP</div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px;margin-bottom:8px;">
            <div>
              <label style="font-size:10px;color:#64748b;display:block;">Vægt (kg)</label>
              <input type="number" step="0.5" class="compact-input mono" data-calc-w="${esc(liftName)}" placeholder="fx 80" style="width:100%;height:30px;font-size:12.5px;" />
            </div>
            <div>
              <label style="font-size:10px;color:#64748b;display:block;">Reps</label>
              <input type="number" step="1" min="1" max="30" class="compact-input mono" data-calc-r="${esc(liftName)}" placeholder="fx 8" style="width:100%;height:30px;font-size:12.5px;" />
            </div>
            <div>
              <label style="font-size:10px;color:#64748b;display:block;">RPE (valgfri)</label>
              <select class="compact-input" data-calc-rpe="${esc(liftName)}" style="width:100%;height:30px;font-size:11.5px;padding:0 4px;">
                <option value="10">Maks / AMRAP</option>
                <option value="9.5">RPE 9.5</option>
                <option value="9">RPE 9 (1 i tank)</option>
                <option value="8.5">RPE 8.5</option>
                <option value="8">RPE 8 (2 i tank)</option>
                <option value="7">RPE 7 (3 i tank)</option>
              </select>
            </div>
          </div>
          <div data-calc-preview="${esc(liftName)}" class="help-text" style="font-size:11.5px;">Indtast vægt og gentagelser for at se estimeret 1RM.</div>
        </div>
      ` : ""}

      <!-- Udfoldelig Historik-log -->
      ${isHistOpen && info.history?.length ? `
        <div style="margin-top:8px;padding:8px;border-radius:7px;background:#f8fafc;border:1px dashed #cbd5e1;font-size:11px;">
          <strong style="display:block;margin-bottom:4px;color:#334155;">TM-historik:</strong>
          ${[...info.history].reverse().map((h) => `
            <div class="flex-between" style="padding:2px 0;border-bottom:1px solid #f1f5f9;">
              <span><strong>${fmtKg(h.kg)} kg</strong> ${h.note ? `<small style="color:#64748b;">(${esc(h.note)})</small>` : ""}</span>
              <span style="color:#64748b;">${esc(formatTmDateShort(h.updatedAt || h.dateIso))}</span>
            </div>
          `).join("")}
        </div>
      ` : ""}
    </div>
  `;
}

// ==================== LIVE FIREBASE QR MODAL FOR TM-IPAD ====================
async function openHostTmIpadQrModal({ state, teamTag, athletes, parsed, pd, onRemoteTmApplied }) {
  const { sdk, db, config, isOffline, errorMessage } = await getFirestoreForLiveCapture();
  if (isOffline || !sdk || !db || !config?.apiKey || !config?.projectId) {
    alert(
      isOffline
        ? "📴 Du er offline lige nu.\n\nTip: Brug i stedet knappen '🔒 Lås skærm til Kiosk' på fanen Træningsmaks, hvis du vil lægge denne enhed frem i styrkelokalet offline."
        : (errorMessage || "Slå først Firebase Cloud-synkronisering til under ⚙️ Indstillinger → ☁️ Cloud-synkronisering for at dele QR-kode til en ekstern iPad.")
    );
    return;
  }

  const safeSlug = String(teamTag || "hold").toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 28);
  const sessionId = `tmlive_${safeSlug}`;
  const docRef = sdk.doc(db, LIVE_COLLECTION, sessionId);
  const formula = state.labSettings?.rmFormula || "epley";
  const roundStep = Number(pd.templates?.[0]?.roundStepKg) || 2.5;

  const baseLifts = ["Squat", "Bench Press", "Deadlift", "Military Press"];
  const variantNames = (parsed.variants || []).map((v) => v.name);

  const athletesPayload = {};
  for (const a of athletes) {
    const test1rms = {};
    for (const bl of baseLifts) {
      const inf = resolveAthleteTM(a, bl, pd);
      if (inf.testInfo) test1rms[bl] = inf.testInfo;
    }
    athletesPayload[a.id] = {
      id: a.id,
      name: a.profile?.name || "Udøver",
      test1rms,
      tms: pd.trainingMaxes[a.id] || {}
    };
  }

  await sdk.setDoc(docRef, {
    sessionType: "tm_kiosk",
    teamTag,
    teamTitle: shortTeamName(teamTag),
    formula,
    roundStep,
    baseLifts,
    variantNames,
    athletes: athletesPayload,
    updatedBy: "host",
    updatedAt: Date.now(),
    expiresAt: Date.now() + 12 * 60 * 60 * 1000
  });

  if (TM_HOST_Listeners.has(sessionId)) {
    try { TM_HOST_Listeners.get(sessionId)(); } catch {}
  }
  const unsub = sdk.onSnapshot(docRef, (snap) => {
    if (!snap.exists()) return;
    const d = snap.data();
    if (!d || d.updatedBy !== "ipad" || !d.athletes) return;
    let changed = false;
    for (const [aid, aObj] of Object.entries(d.athletes)) {
      const remTms = aObj?.tms || {};
      pd.trainingMaxes[aid] = pd.trainingMaxes[aid] || {};
      for (const [lKey, rEntry] of Object.entries(remTms)) {
        if (rEntry?._deleted) {
          if (pd.trainingMaxes[aid][lKey]) {
            delete pd.trainingMaxes[aid][lKey];
            changed = true;
          }
          continue;
        }
        const lEntry = pd.trainingMaxes[aid][lKey];
        if (!lEntry || (Number(rEntry?.updatedAt) || 0) > (Number(lEntry?.updatedAt) || 0)) {
          pd.trainingMaxes[aid][lKey] = rEntry;
          changed = true;
        }
      }
    }
    if (changed && typeof onRemoteTmApplied === "function") onRemoteTmApplied();
  });
  TM_HOST_Listeners.set(sessionId, unsub);

  let baseUrl = localStorage.getItem(PUBLIC_BASE_URL_KEY) || (window.location.origin + window.location.pathname);
  let modal = document.getElementById("hostTmQrModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "hostTmQrModal";
    modal.className = "modal-backdrop no-print";
    document.body.appendChild(modal);
  }
  modal.classList.remove("hidden");

  const renderModal = () => {
    const cleanBase = baseUrl.replace(/#.*$/, "");
    const appIdParam = config.appId ? `&a=${encodeURIComponent(config.appId)}` : "";
    const kioskUrl = `${cleanBase}#tmkiosk=${encodeURIComponent(sessionId)}&p=${encodeURIComponent(config.projectId)}&k=${encodeURIComponent(config.apiKey)}${appIdParam}`;
    const qrSvg = generateQrSvg(kioskUrl, { pixelSize: 220 });

    modal.innerHTML = `
      <div class="modal-card" style="max-width:540px;">
        <div class="modal-header">
          <div>
            <h2 style="margin:0;font-size:17px;">📱 Træningsmaks-iPad QR — ${esc(shortTeamName(teamTag))}</h2>
            <div class="help-text">Scan med iPad i styrkelokalet eller elevernes telefoner (synkroniserer live)</div>
          </div>
          <button type="button" id="closeTmQrModalBtn" class="btn btn-ghost btn-xs">✕</button>
        </div>
        <div class="modal-body" style="text-align:center;padding:16px;">
          <div style="display:inline-block;padding:12px;background:#fff;border:1px solid #cbd5e1;border-radius:12px;">
            ${qrSvg}
          </div>
          <div class="mt-10" style="text-align:left;">
            <label style="font-size:11px;font-weight:700;color:#475569;">Offentlig URL (hvis du hoster på GitHub Pages / Netlify / lokal IP):</label>
            <div style="display:flex;gap:6px;margin-top:4px;">
              <input id="tmQrBaseInp" type="text" class="compact-input mono" style="flex:1;font-size:11.5px;" value="${esc(cleanBase)}" />
              <button type="button" id="tmQrCopyBtn" class="btn btn-secondary btn-xs">📋 Kopiér link</button>
            </div>
          </div>
          <div class="help-text mt-10" style="font-size:12px;">
            🟢 Live-forbindelse aktiv: Når en elev gemmer nyt Træningsmaks eller bruger AMRAP-beregneren på iPad'en, opdateres dit ugeprogram automatisk med tidsstempel.
          </div>
        </div>
      </div>
    `;
    modal.querySelector("#closeTmQrModalBtn").onclick = () => modal.classList.add("hidden");
    modal.querySelector("#tmQrBaseInp").onchange = (e) => {
      baseUrl = e.target.value.trim() || baseUrl;
      try { localStorage.setItem(PUBLIC_BASE_URL_KEY, baseUrl); } catch {}
      renderModal();
    };
    modal.querySelector("#tmQrCopyBtn").onclick = () => {
      navigator.clipboard?.writeText(kioskUrl);
      modal.querySelector("#tmQrCopyBtn").textContent = "✓ Kopieret";
    };
  };
  renderModal();
}

// ==================== WIRE TM CARD INTERACTIONS ====================
function wireTmCardsEvents({ rootEl, athlete, pd, formula, roundStep, onChanged, onRerenderOnly }) {
  if (!rootEl || !athlete) return;

  const findByAttrVal = (attr, val) =>
    Array.from(rootEl.querySelectorAll(`[${attr}]`)).find((el) => el.getAttribute(attr) === val) || null;

  const commitKg = (liftName, kgVal, method, note = "") => {
    const num = Number(String(kgVal ?? "").replace(",", "."));
    if (!Number.isFinite(num) || num <= 0) return;
    recordAthleteTmUpdate(pd, athlete.id, liftName, { kg: num, method, note });
    openCalcKey = "";
    onChanged(liftName);
  };

  rootEl.querySelectorAll("[data-tm-direct-save]").forEach((btn) => {
    btn.onclick = () => {
      const liftName = btn.dataset.tmDirectSave;
      const inp = findByAttrVal("data-tm-direct-inp", liftName);
      if (inp && inp.value) commitKg(liftName, inp.value, "direct", "Direkte indtastet");
    };
  });

  rootEl.querySelectorAll("[data-tm-direct-inp]").forEach((inp) => {
    inp.onkeydown = (e) => {
      if (e.key === "Enter" && inp.value) {
        e.preventDefault();
        commitKg(inp.dataset.tmDirectInp, inp.value, "direct", "Direkte indtastet");
      }
    };
  });

  rootEl.querySelectorAll("[data-tm-adj]").forEach((btn) => {
    btn.onclick = () => {
      const exName = btn.dataset.tmAdj;
      const mode = btn.dataset.tmMode;
      const delta = Number(btn.dataset.tmVal);
      const cur = resolveAthleteTM(athlete, exName, pd);
      const base = cur.tmKg || 40;
      const nextKg = mode === "pct"
        ? roundWeightKg(base * (1 + delta / 100), roundStep)
        : Math.max(10, +(base + delta).toFixed(1));
      const sign = delta > 0 ? "+" : "";
      commitKg(exName, nextKg, mode, `${sign}${delta}${mode === "pct" ? "%" : " kg"}`);
    };
  });

  rootEl.querySelectorAll("[data-tm-togcalc]").forEach((btn) => {
    btn.onclick = () => {
      const k = btn.dataset.tmTogcalc;
      openCalcKey = openCalcKey === k ? "" : k;
      onRerenderOnly();
    };
  });

  rootEl.querySelectorAll("[data-tm-toghist]").forEach((btn) => {
    btn.onclick = () => {
      const k = btn.dataset.tmToghist;
      openHistKey = openHistKey === k ? "" : k;
      onRerenderOnly();
    };
  });

  rootEl.querySelectorAll("[data-tm-reset]").forEach((btn) => {
    btn.onclick = () => {
      const exName = btn.dataset.tmReset;
      const exKey = normalizeLiftKey(exName);
      if (pd.trainingMaxes[athlete.id]) {
        delete pd.trainingMaxes[athlete.id][exKey];
        onChanged(exName, true);
      }
    };
  });

  if (openCalcKey) {
    const wInp = findByAttrVal("data-calc-w", openCalcKey);
    const rInp = findByAttrVal("data-calc-r", openCalcKey);
    const rpeSel = findByAttrVal("data-calc-rpe", openCalcKey);
    const prevBox = findByAttrVal("data-calc-preview", openCalcKey);

    const updateCalc = () => {
      if (!prevBox) return;
      const res = calculateRecalibrated1RM({
        weightKg: wInp?.value,
        reps: rInp?.value,
        rpe: rpeSel?.value || 10,
        formula,
        roundStep
      });
      if (!res) {
        prevBox.innerHTML = `Indtast vægt og gentagelser for at beregne ny 1RM.`;
        return;
      }
      prevBox.innerHTML = `
        <div style="margin-bottom:6px;color:#0f172a;">
          Estimeret 1RM: <strong class="mono">${fmtKg(res.raw1rm)} kg</strong>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-xs" id="applyCalc100Btn" style="background:#1b4332;border-color:#1b4332;">
            ✓ Brug 100% (${fmtKg(res.tm100)} kg)
          </button>
          <button type="button" class="btn btn-secondary btn-xs" id="applyCalc95Btn">
            ✓ Konservativ 95% (${fmtKg(res.tm95)} kg)
          </button>
        </div>
      `;
      prevBox.querySelector("#applyCalc100Btn").onclick = () =>
        commitKg(openCalcKey, res.tm100, "amrap", `AMRAP ${res.summaryNote}`);
      prevBox.querySelector("#applyCalc95Btn").onclick = () =>
        commitKg(openCalcKey, res.tm95, "amrap", `95% af ${res.summaryNote}`);
    };
    if (wInp) wInp.oninput = updateCalc;
    if (rInp) rInp.oninput = updateCalc;
    if (rpeSel) rpeSel.onchange = updateCalc;
  }
}

// ==================== MAIN PROGRAM VIEW ====================
export function renderProgramView({ container, state, onMutate }) {
  if (!container) return;
  const rerender = () => renderProgramView({ container, state, onMutate });
  const pd = ensureProgramData(state);
  const allTeams = getTeamTags(state);

  if (!selectedTeam || !allTeams.includes(selectedTeam)) {
    selectedTeam = allTeams[allTeams.length - 1] || "";
  }
  const athletes = getTeamAthletes(state, selectedTeam);

  const tplId = pd.activeTemplateByTeam[selectedTeam] || pd.templates[0]?.id;
  const activeTpl = pd.templates.find((t) => t.id === tplId) || pd.templates[0];
  const parsed = getParsedTemplateCached(activeTpl?.text || "");
  const weeks = parsed.weeks || [];

  if (selectedWeekIdx >= weeks.length) selectedWeekIdx = 0;
  const curWeek = weeks[selectedWeekIdx] || null;
  const roundStep = Number(activeTpl?.roundStepKg) || 2.5;
  const formula = state.labSettings?.rmFormula || "epley";
  const showBrandLogo = state.labSettings?.branding?.showLogoOnReport !== false;
  const customBrandLogo = state.labSettings?.branding?.customLogoDataUrl || pd.programLogoDataUrl || "";
  const logoUrl = !showBrandLogo
    ? ""
    : (customBrandLogo || ensureStaticProgLogoResolved(() => {
        container.querySelectorAll(".prog-sheet-logo-slot").forEach((slot) => {
          if (_resolvedStaticProgLogo) {
            slot.innerHTML = `<img src="${esc(_resolvedStaticProgLogo)}" alt="Logo" class="prog-sheet-logo" style="height:44px;width:auto;max-height:48px;max-width:170px;object-fit:contain;display:block;" />`;
          }
        });
      }) || "");

  const appTopbar = document.querySelector(".app-topbar");
  if (appTopbar) appTopbar.classList.toggle("hidden", localKioskLocked);

  let bodyHtml = "";

  // ==================== SUB-TAB 1: UGEPROGRAM & PRINT ====================
  if (progSubTab === "print" && !localKioskLocked) {
    const tmRenderCache = new Map();
    const targetAthletes = selectedPrintAthId === "__all__"
      ? athletes
      : athletes.filter((a) => a.id === selectedPrintAthId);

    bodyHtml = `
      <div class="hub-filter-bar-card mb-12 no-print">
        <div class="hub-filter-row" style="flex-wrap:wrap;gap:8px;align-items:center;">
          <span class="hub-page-badge">🏟️ Hold</span>
          <select id="progTeamSel" class="select-input" style="width:auto;min-width:190px;font-weight:800;">
            ${allTeams.map((tg) => `<option value="${esc(tg)}" ${tg === selectedTeam ? "selected" : ""}>${esc(shortTeamName(tg))}</option>`).join("")}
          </select>

          <select id="progWeekSel" class="select-input" style="width:auto;min-width:150px;font-weight:700;">
            ${weeks.map((w, i) => `<option value="${i}" ${i === selectedWeekIdx ? "selected" : ""}>${esc(w.title)}</option>`).join("")}
          </select>

          <select id="progPrintAthSel" class="select-input" style="width:auto;min-width:170px;">
            <option value="__all__" ${selectedPrintAthId === "__all__" ? "selected" : ""}>Hele holdet (${athletes.length} sider)</option>
            ${athletes.map((a) => `<option value="${esc(a.id)}" ${a.id === selectedPrintAthId ? "selected" : ""}>${esc(a.profile?.name)}</option>`).join("")}
          </select>

          <label class="checkbox-inline" style="font-size:12px;margin-left:4px;">
            <input type="checkbox" id="progShowWarmupChk" ${pd.showWarmupOnPrint ? "checked" : ""} />
            <span>Vis opvarmning</span>
          </label>

          <button type="button" id="progOpenTmQrBtn" class="btn btn-secondary btn-sm" style="margin-left:auto;">
            📱 Del TM-iPad QR
          </button>

          <button type="button" id="progPrintNowBtn" class="btn btn-primary btn-sm" style="background:#1b4332;border-color:#1b4332;">
            🖨️ Print ugeark (${targetAthletes.length})
          </button>
        </div>
      </div>

      ${curWeek && targetAthletes.length ? `
        <div id="progPrintSheetsWrap">
          ${targetAthletes.map((ath) => renderAthleteWeekSheet({
            athlete: ath,
            week: curWeek,
            teamTag: selectedTeam,
            logoUrl,
            programData: pd,
            roundStep,
            showWarmup: Boolean(pd.showWarmupOnPrint),
            tmCache: tmRenderCache
          })).join("")}
        </div>
      ` : `<div class="card" style="padding:20px;"><p class="help-text">Vælg et hold med udøvere og en gyldig skabelon for at se ugeprogrammet.</p></div>`}
    `;
  }

  // ==================== SUB-TAB 2: TRÆNINGSMAKS & 1RM-BEREGNER ====================
  else if (progSubTab === "tm_ipad" || localKioskLocked) {
    if (!selectedTmAthId || !athletes.some((a) => a.id === selectedTmAthId)) {
      selectedTmAthId = athletes[0]?.id || "";
    }
    const selAth = athletes.find((a) => a.id === selectedTmAthId) || null;
    const baseLifts = ["Squat", "Bench Press", "Deadlift", "Military Press"];

    bodyHtml = `
      <div class="hub-filter-bar-card mb-12 no-print">
        <div class="hub-filter-row" style="flex-wrap:wrap;gap:8px;align-items:center;">
          <span class="hub-page-badge">📱 Træningsmaks — ${esc(shortTeamName(selectedTeam))}</span>
          ${!localKioskLocked ? `
            <select id="progTeamSel" class="select-input" style="width:auto;min-width:190px;font-weight:800;">
              ${allTeams.map((tg) => `<option value="${esc(tg)}" ${tg === selectedTeam ? "selected" : ""}>${esc(shortTeamName(tg))}</option>`).join("")}
            </select>
            <button type="button" id="progOpenTmQrBtn" class="btn btn-secondary btn-sm" style="margin-left:auto;">
              📱 Åbn på ekstern iPad (QR)
            </button>
            <button type="button" id="progLockLocalKioskBtn" class="btn btn-primary btn-sm" style="background:#1b4332;border-color:#1b4332;">
              🔒 Lås skærm til Kiosk
            </button>
          ` : `
            <span class="help-text" style="font-size:12.5px;">Vælg dit navn til venstre og justér dit Træningsmaks eller brug 🧮 1RM-beregneren.</span>
            <button type="button" id="progUnlockLocalKioskBtn" class="btn btn-ghost btn-xs" style="margin-left:auto;">
              🔓 Lås op (Træner)
            </button>
          `}
        </div>
      </div>

      <div style="display:grid;grid-template-columns:240px 1fr;gap:14px;align-items:start;">
        <div class="card" style="padding:10px;max-height:74vh;overflow-y:auto;">
          <div style="font-size:11.5px;font-weight:800;color:#64748b;text-transform:uppercase;margin-bottom:8px;">Vælg dit navn (${athletes.length})</div>
          <div style="display:flex;flex-direction:column;gap:4px;">
            ${athletes.map((a) => {
              const hasCustom = Object.keys(pd.trainingMaxes[a.id] || {}).length > 0;
              const isAct = a.id === selAth?.id;
              return `
                <button type="button" data-pick-tmath="${esc(a.id)}" class="btn btn-sm ${isAct ? "btn-primary" : "btn-ghost"}" style="justify-content:space-between;text-align:left;${isAct ? "background:#1b4332;border-color:#1b4332;" : ""}">
                  <span>${esc(a.profile?.name)}</span>
                  ${hasCustom ? `<span style="font-size:10px;padding:1px 6px;border-radius:999px;background:${isAct ? "rgba(255,255,255,0.22)" : "#dcfce7"};color:${isAct ? "#fff" : "#15803d"};">TM</span>` : ""}
                </button>
              `;
            }).join("")}
          </div>
        </div>

        <div class="card" id="tmCardsHostBox" style="padding:16px;">
          ${selAth ? `
            <div class="flex-between mb-12" style="flex-wrap:wrap;gap:8px;">
              <div>
                <h2 style="margin:0;font-size:18px;color:#1b4332;">${esc(selAth.profile?.name)} — Træningsmaks (TM)</h2>
                <div class="help-text" style="font-size:12px;">Nyeste dato vinder automatisk (en ny midtvejs-test opdaterer TM, mens Test-1RM altid forbliver låst).</div>
              </div>
              ${!localKioskLocked ? `<button type="button" id="progResetAllTmBtn" class="btn btn-ghost btn-xs">↩ Nulstil alle til Test-1RM</button>` : ""}
            </div>

            <div style="font-size:12px;font-weight:800;color:#475569;text-transform:uppercase;margin-bottom:8px;">Hovedløft</div>
            <div class="tm-kiosk-grid mb-16">
              ${baseLifts.map((bl) => renderTmLiftCardHtml({
                liftName: bl,
                info: resolveAthleteTM(selAth, bl, pd),
                isVariant: false
              })).join("")}
            </div>

            ${parsed.variants.length ? `
              <div style="font-size:12px;font-weight:800;color:#475569;text-transform:uppercase;margin-bottom:8px;">Varianter i programmet (arver fra hovedløft — kan løsrives)</div>
              <div class="tm-kiosk-grid">
                ${parsed.variants.map((vr) => renderTmLiftCardHtml({
                  liftName: vr.name,
                  info: resolveAthleteTM(selAth, vr.name, pd),
                  isVariant: true
                })).join("")}
              </div>
            ` : ""}
          ` : `<p class="help-text">Ingen udøvere på dette hold.</p>`}
        </div>
      </div>
    `;
  }

  // ==================== SUB-TAB 3: REDIGÉR SKABELON ====================
  else if (progSubTab === "editor") {
    bodyHtml = `
      <div class="hub-filter-bar-card mb-12 no-print">
        <div class="hub-filter-row" style="flex-wrap:wrap;gap:8px;align-items:center;">
          <span class="hub-page-badge">✏️ Skabelon</span>
          <select id="progTplSel" class="select-input" style="width:auto;min-width:220px;font-weight:800;">
            ${pd.templates.map((t) => `<option value="${esc(t.id)}" ${t.id === activeTpl?.id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}
          </select>
          <button type="button" id="progNewTplBtn" class="btn btn-secondary btn-sm">+ Ny skabelon</button>
          <label style="font-size:12px;margin-left:8px;">Afrunding:
            <select id="progRoundStepSel" class="select-input" style="width:auto;margin-left:4px;">
              <option value="1.25" ${roundStep === 1.25 ? "selected" : ""}>1,25 kg</option>
              <option value="2.5" ${roundStep === 2.5 ? "selected" : ""}>2,5 kg</option>
              <option value="5" ${roundStep === 5 ? "selected" : ""}>5 kg</option>
            </select>
          </label>
          <span class="help-text" style="margin-left:auto;font-size:12px;">
            Genkendt: <strong>${weeks.length} uger</strong> · <strong>${parsed.variants.length} varianter</strong>
          </span>
        </div>
      </div>

      <div class="card" style="padding:16px;">
        <div class="flex-between mb-8" style="flex-wrap:wrap;gap:8px;">
          <input id="progTplNameInp" type="text" class="text-input" style="max-width:340px;font-weight:800;" value="${esc(activeTpl?.name || "")}" placeholder="Skabelonnavn..." />
          <button type="button" id="progSaveTplBtn" class="btn btn-primary btn-sm" style="background:#1b4332;border-color:#1b4332;">💾 Gem skabelon</button>
        </div>
        <div class="help-text mb-8" style="font-size:12px;">
          Brug <code># Uge ...</code>, <code>## Dag ... (Frivillig)</code>, <code>// fokuspunkt</code> og <code>Variant: Squat / 5x5 / 70%</code> eller <code>@8</code>.
        </div>
        <textarea id="progTplTextarea" class="text-input mono" rows="22" style="width:100%;font-size:12.5px;line-height:1.45;resize:vertical;">${esc(activeTpl?.text || "")}</textarea>
      </div>
    `;
  }

  container.innerHTML = `
    ${!localKioskLocked ? `
      <div class="sub-nav-bar mb-12 no-print" style="background:#fff;border-radius:10px;padding:6px;border:1px solid #e2e8f0;display:flex;gap:6px;flex-wrap:wrap;">
        <button type="button" class="sub-nav-btn ${progSubTab === "print" ? "active" : ""}" data-progtab="print">
          <span class="snav-ico">🖨️</span><span>1. Ugeprogram &amp; Print</span>
        </button>
        <button type="button" class="sub-nav-btn ${progSubTab === "tm_ipad" ? "active" : ""}" data-progtab="tm_ipad">
          <span class="snav-ico">📱</span><span>2. Træningsmaks &amp; 1RM-beregner</span>
        </button>
        <button type="button" class="sub-nav-btn ${progSubTab === "editor" ? "active" : ""}" data-progtab="editor">
          <span class="snav-ico">✏️</span><span>3. Redigér Skabelon</span>
        </button>
      </div>
    ` : ""}
    ${bodyHtml}
  `;

  // ==================== WIRE EVENTS ====================
  container.querySelectorAll("[data-progtab]").forEach((btn) => {
    btn.onclick = () => { progSubTab = btn.dataset.progtab; rerender(); };
  });

  const teamSel = container.querySelector("#progTeamSel");
  if (teamSel) {
    teamSel.onchange = () => {
      selectedTeam = teamSel.value;
      selectedPrintAthId = "__all__";
      selectedTmAthId = "";
      rerender();
    };
  }

  const qrBtn = container.querySelector("#progOpenTmQrBtn");
  if (qrBtn) {
    qrBtn.onclick = () => openHostTmIpadQrModal({
      state,
      teamTag: selectedTeam,
      athletes,
      parsed,
      pd,
      onRemoteTmApplied: () => {
        onMutate({ syncMeta: true, rerender: false });
        rerender();
      }
    });
  }

  const lockBtn = container.querySelector("#progLockLocalKioskBtn");
  if (lockBtn) {
    lockBtn.onclick = () => {
      const pin = prompt("Vælg en 4-cifret PIN-kode til at låse op igen:", pd.kioskPin || "1234");
      if (pin === null) return;
      pd.kioskPin = pin.trim() || "1234";
      localKioskLocked = true;
      progSubTab = "tm_ipad";
      onMutate({ syncMeta: true, rerender: false });
      rerender();
    };
  }

  const unlockBtn = container.querySelector("#progUnlockLocalKioskBtn");
  if (unlockBtn) {
    unlockBtn.onclick = () => {
      const entered = prompt("Indtast træner-PIN for at låse kiosk-skærmen op:");
      if (entered === null) return;
      if (entered.trim() !== String(pd.kioskPin || "1234")) {
        alert("Forkert PIN-kode.");
        return;
      }
      localKioskLocked = false;
      if (appTopbar) appTopbar.classList.remove("hidden");
      rerender();
    };
  }

  const wkSel = container.querySelector("#progWeekSel");
  if (wkSel) wkSel.onchange = () => { selectedWeekIdx = Number(wkSel.value) || 0; rerender(); };

  const athSel = container.querySelector("#progPrintAthSel");
  if (athSel) athSel.onchange = () => { selectedPrintAthId = athSel.value; rerender(); };

  const warmChk = container.querySelector("#progShowWarmupChk");
  if (warmChk) {
    warmChk.onchange = () => {
      pd.showWarmupOnPrint = warmChk.checked;
      onMutate({ syncMeta: true, rerender: false });
      rerender();
    };
  }

  const printBtn = container.querySelector("#progPrintNowBtn");
  if (printBtn) {
    printBtn.onclick = async () => {
      const imgs = Array.from(container.querySelectorAll(".prog-sheet-logo"));
      await Promise.all(imgs.map((im) => (
        im.complete ? Promise.resolve() : new Promise((res) => { im.onload = res; im.onerror = res; setTimeout(res, 400); })
      )));
      document.body.classList.add("is-printing-program");
      const cleanup = () => {
        document.body.classList.remove("is-printing-program");
        window.removeEventListener("afterprint", cleanup);
      };
      window.addEventListener("afterprint", cleanup);
      setTimeout(() => window.print(), 60);
    };
  }

  container.querySelectorAll("[data-pick-tmath]").forEach((btn) => {
    btn.onclick = () => {
      selectedTmAthId = btn.dataset.pickTmath;
      openCalcKey = "";
      openHistKey = "";
      rerender();
    };
  });

  const tmHostBox = container.querySelector("#tmCardsHostBox");
  const curTmAth = athletes.find((a) => a.id === selectedTmAthId);
  if (tmHostBox && curTmAth) {
    wireTmCardsEvents({
      rootEl: tmHostBox,
      athlete: curTmAth,
      pd,
      formula,
      roundStep,
      onChanged: () => {
        onMutate({ syncMeta: true, rerender: false });
        rerender();
      },
      onRerenderOnly: () => rerender()
    });
  }

  const resetAllTmBtn = container.querySelector("#progResetAllTmBtn");
  if (resetAllTmBtn) {
    resetAllTmBtn.onclick = () => {
      if (!confirm("Nulstil alle Træningsmaks for denne udøver tilbage til Test-1RM?")) return;
      delete pd.trainingMaxes[selectedTmAthId];
      onMutate({ syncMeta: true, rerender: false });
      rerender();
    };
  }

  const tplSel = container.querySelector("#progTplSel");
  if (tplSel) {
    tplSel.onchange = () => {
      pd.activeTemplateByTeam[selectedTeam] = tplSel.value;
      selectedWeekIdx = 0;
      onMutate({ syncMeta: true, rerender: false });
      rerender();
    };
  }

  const newTplBtn = container.querySelector("#progNewTplBtn");
  if (newTplBtn) {
    newTplBtn.onclick = () => {
      const id = uid("tpl");
      pd.templates.push({
        id,
        name: `Ny skabelon #${pd.templates.length + 1}`,
        text: DEFAULT_LIFTOSCRIPT_TEMPLATE,
        roundStepKg: 2.5,
        updatedAt: Date.now()
      });
      pd.activeTemplateByTeam[selectedTeam] = id;
      selectedWeekIdx = 0;
      onMutate({ syncMeta: true, rerender: false });
      rerender();
    };
  }

  const stepSel = container.querySelector("#progRoundStepSel");
  if (stepSel && activeTpl) {
    stepSel.onchange = () => {
      activeTpl.roundStepKg = Number(stepSel.value) || 2.5;
      activeTpl.updatedAt = Date.now();
      onMutate({ syncMeta: true, rerender: false });
      rerender();
    };
  }

  const saveTplBtn = container.querySelector("#progSaveTplBtn");
  if (saveTplBtn && activeTpl) {
    saveTplBtn.onclick = () => {
      activeTpl.name = (container.querySelector("#progTplNameInp")?.value || "").trim() || activeTpl.name;
      activeTpl.text = container.querySelector("#progTplTextarea")?.value || "";
      activeTpl.updatedAt = Date.now();
      onMutate({ syncMeta: true, rerender: false });
      rerender();
    };
  }
}

// ==================== STANDALONE CLIENT FOR SCANNED TM-IPAD QR (#tmkiosk=...) ====================
export async function initTmQrKioskMode() {
  if (typeof window === "undefined") return false;
  const h = String(window.location.hash || "").replace(/^#/, "");
  if (!h.includes("tmkiosk=")) return false;

  const sp = new URLSearchParams(h);
  const sessionId = sp.get("tmkiosk");
  const projectId = sp.get("p") || "";
  const apiKey = sp.get("k") || "";
  const appId = sp.get("a") || undefined;
  if (!sessionId || !projectId || !apiKey) return false;

  document.documentElement.classList.add("is-ipad-mode");
  const shell = document.createElement("div");
  shell.className = "ipad-helper-shell";
  shell.innerHTML = `<div class="ipad-container" id="tmQrKioskRoot" style="max-width:980px;margin:16px auto;"><div class="card" style="padding:22px;text-align:center;"><strong>📱 Forbinder til Træningsmaks-kiosk...</strong></div></div>`;
  document.body.appendChild(shell);
  const root = shell.querySelector("#tmQrKioskRoot");

  const { sdk, db, errorMessage } = await getFirestoreForLiveCapture({ apiKey, projectId, appId });
  if (!sdk || !db) {
    root.innerHTML = `<div class="card" style="padding:20px;"><strong>Kunne ikke forbinde:</strong> ${esc(errorMessage || "Tjek internetforbindelsen.")}</div>`;
    return true;
  }

  const docRef = sdk.doc(db, LIVE_COLLECTION, sessionId);
  let sessionDoc = null;
  let activeAthId = "";

  const renderClient = () => {
    if (!sessionDoc) return;
    const athList = Object.values(sessionDoc.athletes || {}).sort((a, b) => String(a.name).localeCompare(String(b.name), "da"));
    if (!activeAthId && athList.length) activeAthId = athList[0].id;
    const curAthObj = sessionDoc.athletes?.[activeAthId] || null;

    const virtualPd = { trainingMaxes: {} };
    let virtualAth = null;
    if (curAthObj) {
      virtualPd.trainingMaxes[curAthObj.id] = curAthObj.tms || {};
      const virtualTests = Object.entries(curAthObj.test1rms || {}).map(([liftLbl, tInf], idx) => {
        const modMap = { "Squat": "back_squat", "Bench Press": "bench_press", "Deadlift": "deadlift", "Military Press": "military_press" };
        const mId = modMap[liftLbl] || "back_squat";
        return {
          id: `vt_${idx}`,
          date: tInf.dateIso || "",
          updatedAt: tInf.updatedAt || 0,
          roundLabel: tInf.roundLabel || "Test",
          metrics: { [`${mId}_e1rm`]: tInf.kg }
        };
      });
      virtualAth = { id: curAthObj.id, profile: { name: curAthObj.name }, tests: virtualTests };
    }

    root.innerHTML = `
      <div class="ipad-dark-banner mb-12" style="background:linear-gradient(135deg,#1b4332 0%,#2d6a4f 100%);border-bottom-color:#a7f3d0;">
        <div>
          <strong style="font-size:16px;">📱 Træningsmaks &amp; 1RM-rekalibrering — ${esc(sessionDoc.teamTitle || "")}</strong>
          <div style="font-size:12px;opacity:0.88;">Vælg dit navn, justér dit TM eller brug 🧮 1RM-beregneren før næste uges træning</div>
        </div>
        <span class="badge badge-success">🟢 Live synkroniseret</span>
      </div>

      <div style="display:grid;grid-template-columns:220px 1fr;gap:12px;align-items:start;">
        <div class="card" style="padding:10px;max-height:76vh;overflow-y:auto;">
          ${athList.map((a) => `
            <button type="button" data-kiosk-ath="${esc(a.id)}" class="btn btn-sm ${a.id === activeAthId ? "btn-primary" : "btn-ghost"}" style="width:100%;justify-content:flex-start;margin-bottom:4px;${a.id === activeAthId ? "background:#1b4332;border-color:#1b4332;" : ""}">
              ${esc(a.name)}
            </button>
          `).join("")}
        </div>
        <div class="card" id="kioskCardsBox" style="padding:16px;">
          ${virtualAth ? `
            <h2 style="margin:0 0 12px;font-size:18px;color:#1b4332;">${esc(virtualAth.profile.name)}</h2>
            <div class="tm-kiosk-grid mb-14">
              ${(sessionDoc.baseLifts || []).map((bl) => renderTmLiftCardHtml({
                liftName: bl,
                info: resolveAthleteTM(virtualAth, bl, virtualPd),
                isVariant: false
              })).join("")}
            </div>
            ${(sessionDoc.variantNames || []).length ? `
              <div style="font-size:12px;font-weight:800;color:#475569;text-transform:uppercase;margin-bottom:8px;">Varianter</div>
              <div class="tm-kiosk-grid">
                ${(sessionDoc.variantNames || []).map((vn) => renderTmLiftCardHtml({
                  liftName: vn,
                  info: resolveAthleteTM(virtualAth, vn, virtualPd),
                  isVariant: true
                })).join("")}
              </div>
            ` : ""}
          ` : ""}
        </div>
      </div>
    `;

    root.querySelectorAll("[data-kiosk-ath]").forEach((b) => {
      b.onclick = () => { activeAthId = b.dataset.kioskAth; openCalcKey = ""; openHistKey = ""; renderClient(); };
    });

    const cardsBox = root.querySelector("#kioskCardsBox");
    if (cardsBox && virtualAth) {
      wireTmCardsEvents({
        rootEl: cardsBox,
        athlete: virtualAth,
        pd: virtualPd,
        formula: sessionDoc.formula || "epley",
        roundStep: Number(sessionDoc.roundStep) || 2.5,
        onChanged: async (liftName, isReset = false) => {
          const lKey = normalizeLiftKey(liftName);
          const nextMap = virtualPd.trainingMaxes[virtualAth.id] || {};
          sessionDoc.athletes[virtualAth.id].tms = nextMap;
          renderClient();
          const fieldVal = isReset ? { _deleted: true, updatedAt: Date.now() } : nextMap[lKey];
          await sdk.updateDoc(docRef, {
            [`athletes.${virtualAth.id}.tms.${lKey}`]: fieldVal,
            updatedBy: "ipad",
            updatedAt: Date.now()
          });
        },
        onRerenderOnly: () => renderClient()
      });
    }
  };

  sdk.onSnapshot(docRef, (snap) => {
    if (!snap.exists()) return;
    sessionDoc = snap.data();
    renderClient();
  });
  return true;
}
