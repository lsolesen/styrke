// js/ipad-helper.js — Styrke & VBT Lab Live QR v5:
// Dual Live-Indtastning via Firestore (`styrke_live_captures`):
// 1. 📱 Stations-iPad Mode (role=station): Ved racket/dynamometeret — deltagerliste + store touch-venlige sæt-kort (RM-sæt, OneRep VBT Load-Velocity, Kropsvægt/Weighted, Hånddynamometer H/V).
// 2. 🤳 Atlet Mobil Mode (role=athlete): Fælles Hold-QR eller personlig QR — atleten ser kun sit eget testkort, taster dagens vægt + sæt ind og får øjeblikkelig e1RM, relativ styrke (× KV), træningszoner, Load-Velocity-graf & Før/Efter-fremgang!
import { generateQrSvg } from "./qr-svg.js?v=19";
import { getFirestoreForLiveCapture } from "./cloud-sync.js?v=19";
import {
  getModuleById,
  isDefaultFloorIpadModule,
  recomputeTestSessionMetrics
} from "./storage.js?v=19";
import {
  DEFAULT_MVT_BY_EXERCISE,
  evaluateRmSets,
  evaluateVbtProfile,
  evaluateBodyweightExercise,
  evaluateHandDynamometer,
  renderLoadVelocitySvg
} from "./strength-vbt-engine.js?v=19";

export const WORKSPACE_COLLECTION = "styrke_lab_workspaces";
export const LIVE_COLLECTION = "styrke_live_captures";
const IPAD_BACKUPS_KEY = "styrke_vbt_lab_live_backups_v1";
const HOST_SESSIONS_KEY = "styrke_vbt_lab_host_live_sessions_v1";
const PUBLIC_BASE_URL_KEY = "styrke_vbt_lab_public_base_url";
const TTL_MS = 4 * 60 * 60 * 1000;

const hostListeners = new Map();

function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fmtDa(val, dec = 1) {
  if (val === null || val === undefined || val === "") return "–";
  const n = Number(val);
  if (!Number.isFinite(n)) return "–";
  return n.toFixed(dec).replace(".", ",");
}

function parseNumOrEmpty(raw) {
  if (raw === null || raw === undefined) return "";
  const s = String(raw).trim().replace(",", ".");
  if (!s) return "";
  const n = Number(s);
  return Number.isFinite(n) ? n : "";
}

export function parseIpadHash(hashStr = window.location.hash) {
  const h = String(hashStr || "").replace(/^#/, "");
  if (!h.includes("ipad=")) return null;
  const sp = new URLSearchParams(h);
  const sessionId = sp.get("ipad");
  const role = sp.get("role") === "athlete" ? "athlete" : "station";
  const athleteId = sp.get("ath") || "";
  const view = sp.get("view") || "";
  const projectId = sp.get("p") || "";
  const apiKey = sp.get("k") || "";
  const appId = sp.get("a") || "";
  if (!sessionId) return null;
  return { sessionId, role, athleteId, view, projectId, apiKey, appId };
}

export function isIpadHelperMode() {
  return Boolean(parseIpadHash());
}

export function buildFirestoreSecurityRulesSnippet(hostAuthExpr = "true") {
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /${WORKSPACE_COLLECTION}/{wsId}/{document=**} {
      allow read, write: if ${hostAuthExpr};
    }
    match /${LIVE_COLLECTION}/{sessionId} {
      allow read, write: if true;
    }
    // Eksisterende søster-apps i samme Firebase-projekt forbliver 100 % isolerede:
    match /force_workspaces/{wsId}/{document=**} { allow read, write: if ${hostAuthExpr}; }
    match /force_live_captures/{sessionId} { allow read, write: if true; }
    match /vo2_workspaces/{wsId}/{document=**} { allow read, write: if ${hostAuthExpr}; }
    match /vo2_live_captures/{sessionId} { allow read, write: if true; }
  }
}`;
}

function loadHostSessions() {
  try { return JSON.parse(localStorage.getItem(HOST_SESSIONS_KEY) || "{}"); } catch { return {}; }
}
function saveHostSessions(map) {
  try { localStorage.setItem(HOST_SESSIONS_KEY, JSON.stringify(map)); } catch {}
}

export async function cleanupExpiredLiveCaptures() {
  const map = loadHostSessions();
  const now = Date.now();
  let changed = false;
  for (const [sid, info] of Object.entries(map)) {
    if (!info?.expiresAt || info.expiresAt < now) {
      delete map[sid];
      changed = true;
      try {
        const { sdk, db } = await getFirestoreForLiveCapture();
        if (sdk && db) await sdk.deleteDoc(sdk.doc(db, LIVE_COLLECTION, sid));
      } catch {}
    }
  }
  if (changed) saveHostSessions(map);
}

const IPAD_TEST_GUIDES = {
  __bio: {
    cue: "Vejning i let træningstøj uden sko (bruges automatisk til relativ styrke × KV og Weighted øvelser). Højde måles barfodet mod væg.",
    trials: "1 måling pr. runde"
  },
  back_squat: {
    cue: "Kontrolleret dybde til parallel. Log opvarmnings-/topsæt (kg × reps) eller slå OneRep VBT til og tast 3–6 stigende sæt (kg + m/s).",
    trials: "Bedste sæt tæller · e1RM & zoner"
  },
  front_squat: {
    cue: "Høje albuer og kontrolleret dybde. Log RM-sæt (kg × reps) eller 3–6 stigende OneRep VBT-sæt.",
    trials: "Bedste sæt tæller · e1RM & zoner"
  },
  deadlift: {
    cue: "Død start fra gulv på hver gentagelse uden bounce. Log RM-sæt (kg × reps) eller stigende OneRep VBT-sæt.",
    trials: "Bedste sæt tæller · MVT 0,15 m/s"
  },
  trap_bar_deadlift: {
    cue: "Neutralt greb, stolt bryst og eksplosiv koncentrisk fase fra gulvet. Log RM-sæt eller OneRep VBT-sæt.",
    trials: "Bedste sæt tæller · MVT 0,15 m/s"
  },
  bench_press: {
    cue: "Kontrolleret berøring på brystet uden bounce og fuld udstrækning. Log RM-sæt eller OneRep VBT-sæt.",
    trials: "Bedste sæt tæller · MVT 0,17 m/s"
  },
  military_press: {
    cue: "Stående skulderpres med spændt core uden benafsæt (strict press). Log RM-sæt eller OneRep VBT-sæt.",
    trials: "Bedste sæt tæller · MVT 0,20 m/s"
  },
  hip_thrust: {
    cue: "Skulderblade på bænk, fuld hofteekstension og kort markering i toppen. Log RM-sæt eller OneRep VBT-sæt.",
    trials: "Bedste sæt tæller · MVT 0,25 m/s"
  },
  pull_ups: {
    cue: "Strakte arme i bunden, hage over stangen i toppen. Tast Max gentagelser (kun KV) og/eller Weighted RM (+ekstra kg × reps).",
    trials: "Max reps eller Weighted RM"
  },
  push_ups: {
    cue: "Strakt krop som en planke, bryst til gulv/klods og fuld udstrækning. Tast Max gentagelser og/eller Weighted RM.",
    trials: "Max reps eller Weighted RM"
  },
  hand_grip: {
    cue: "Stående med armen langs siden. Klem maksimalt på dynamometeret i 3 sek. Skift hånd mellem forsøg (2–3 forsøg pr. hånd).",
    trials: "2–3 forsøg pr. hånd · bedste tæller"
  }
};

function buildStationSpec(modDef, labSettings = null) {
  const mvtMap = { ...DEFAULT_MVT_BY_EXERCISE, ...(labSettings?.mvtByExercise || {}) };
  const mvt = Number(mvtMap[modDef.id] ?? modDef.defaultMvt ?? 0.25);
  return {
    id: modDef.id,
    name: modDef.shortName || modDef.name,
    fullName: modDef.name,
    subtitle: modDef.subtitle || "",
    engineType: modDef.engineType || "rm_barbell",
    supportsVbtToggle: Boolean(modDef.supportsVbtToggle || modDef.engineType === "rm_barbell" || modDef.engineType === "vbt_barbell"),
    defaultVbtOpen: modDef.engineType === "vbt_barbell",
    mvt,
    surfaceType: modDef.surfaceType || modDef.engineType || "rm_barbell",
    surfaceBadge: modDef.surfaceBadge || "🏋️ Styrke",
    primaryMetric: modDef.primaryMetric || `${modDef.id}_e1rm`,
    fields: (modDef.fields || []).map((f) => ({
      key: f.key,
      label: f.label,
      unit: f.unit || "",
      dec: f.dec ?? 1,
      dir: f.dir || "higher",
      editable: Boolean(f.editable),
      derived: Boolean(f.derived),
      hideOnReport: Boolean(f.hideOnReport)
    }))
  };
}

// Udtrækker seneste gyldige Før-test snapshot pr. øvelse for en udøver (til øjeblikkelig fremgangs-feedback på iPad/Mobil!)
function buildBaselineByModuleForAthlete(athlete, currentTestId, currentRoundName, modIds, labSettings) {
  const tests = (athlete?.tests || [])
    .filter((t) => !t.invalidTest)
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));

  const curKey = String(currentRoundName || "").trim().toLowerCase();
  const earlier = tests.filter((t) => {
    if (currentTestId && t.id === currentTestId) return false;
    const tk = String(t.roundLabel || t.name || "").trim().toLowerCase();
    if (curKey && tk === curKey) return false;
    return true;
  });

  if (!earlier.length) return {};
  // Brug første test (Før-test) eller seneste forudgående test med data på øvelsen
  const mvtMap = { ...DEFAULT_MVT_BY_EXERCISE, ...(labSettings?.mvtByExercise || {}) };
  const out = {};

  for (const mid of modIds) {
    // Find den seneste tidligere runde (eller Før-testen), der faktisk har en måling på netop denne øvelse
    let refT = null;
    for (let i = 0; i < earlier.length; i++) {
      const cand = earlier[i];
      const cm = cand.metrics || {};
      const hasVal =
        typeof cm[`${mid}_e1rm`] === "number" ||
        typeof cm[`${mid}_vbt_e1rm`] === "number" ||
        typeof cm[`${mid}_total_e1rm`] === "number" ||
        typeof cm[`${mid}_max_reps`] === "number" ||
        typeof cm[`${mid}_best_avg`] === "number";
      if (hasVal) {
        refT = cand;
        break; // Foretræk Før-testen (første gyldige baseline) så fremgang matches mod Før-test!
      }
    }
    if (!refT) continue;
    const rm = refT.metrics || {};
    let vbtSnapshot = null;
    if (Array.isArray(refT.vbtSetsByModule?.[mid]) && refT.vbtSetsByModule[mid].length >= 2) {
      const mvt = Number(refT.mvtByModule?.[mid] ?? mvtMap[mid] ?? 0.25);
      const ev = evaluateVbtProfile(refT.vbtSetsByModule[mid], { mvt, bodyWeightKg: Number(refT.weightKg) || 0 });
      if (ev.isValidProfile) {
        vbtSnapshot = {
          isValidProfile: true,
          slopeA: ev.slopeA,
          interceptB: ev.interceptB,
          e1rmVbt: ev.e1rmVbt,
          l0: ev.l0,
          v0: ev.v0,
          mvt: ev.mvt
        };
      }
    }
    out[mid] = {
      roundLabel: refT.roundLabel || refT.name || refT.date || "Før-test",
      date: refT.date || "",
      e1rm: typeof rm[`${mid}_e1rm`] === "number" ? rm[`${mid}_e1rm`] : null,
      vbtE1rm: typeof rm[`${mid}_vbt_e1rm`] === "number" ? rm[`${mid}_vbt_e1rm`] : null,
      load075: typeof rm[`${mid}_vbt_load_075`] === "number" ? rm[`${mid}_vbt_load_075`] : null,
      load050: typeof rm[`${mid}_vbt_load_050`] === "number" ? rm[`${mid}_vbt_load_050`] : null,
      totalE1rm: typeof rm[`${mid}_total_e1rm`] === "number" ? rm[`${mid}_total_e1rm`] : null,
      maxReps: typeof rm[`${mid}_max_reps`] === "number" ? rm[`${mid}_max_reps`] : null,
      avgKg: typeof rm[`${mid}_best_avg`] === "number" ? rm[`${mid}_best_avg`] : null,
      vbtSnapshot
    };
  }
  return out;
}

// ==================== HOST QR MODAL (PC -> STATIONS-IPAD & ATLET MOBIL) ====================
export async function openHostIpadQrModal({
  mode = "round", // 'round' (helt hold) | 'athlete' (én udøver)
  state,
  team = null,
  roundName = "Før-test",
  roundDate = "",
  roundModuleIds = [],
  roundIpadModuleIds = null,
  includeBioStation = true,
  initialStationId = "",
  athlete = null,
  test = null,
  onRemoteDataApplied
}) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    alert("📴 Du er offline lige nu (ingen internetforbindelse).\n\nLive iPad & Atlet Mobil QR kræver netværksforbindelse.\n\nDu kan fortsat indtaste alle styrke- og VBT-sæt direkte på PC'en — alt gemmes sikkert lokalt.");
    return;
  }
  const { sdk, db, config, isOffline, errorMessage } = await getFirestoreForLiveCapture();
  if (isOffline) {
    alert("📴 Du er offline lige nu — Live iPad/Mobil QR kræver internetforbindelse.");
    return;
  }
  if (errorMessage && (!sdk || !db)) {
    alert(`Kunne ikke åbne Live QR-forbindelse:\n${errorMessage}`);
    return;
  }
  if (!sdk || !db || !config?.apiKey || !config?.projectId) {
    alert("Slå først Firebase Cloud-synkronisering til under ⚙️ Indstillinger → ☁️ Cloud-synkronisering, så PC, iPads og telefoner kan kommunikere live.");
    return;
  }

  const allRoundModIds = mode === "athlete" && test
    ? (Array.isArray(test.activeModules) && test.activeModules.length ? [...test.activeModules] : ["back_squat", "bench_press"])
    : (roundModuleIds.length ? [...roundModuleIds] : ["back_squat", "bench_press"]);

  let selectedIpadModIds = Array.isArray(roundIpadModuleIds)
    ? allRoundModIds.filter((id) => roundIpadModuleIds.includes(id))
    : allRoundModIds.filter((id) => isDefaultFloorIpadModule(id, state.labSettings));
  if (!selectedIpadModIds.length && allRoundModIds.length) {
    selectedIpadModIds = [...allRoundModIds];
  }
  let bioEnabledOnIpad = Boolean(includeBioStation);

  const computeStationsArray = () => [
    ...(bioEnabledOnIpad ? [{
      id: "__bio",
      name: "⚖️ Vægt & Højde",
      fullName: "Basale data (Kropsvægt, Højde & Samtykke)",
      isBioStation: true,
      engineType: "bio",
      fields: []
    }] : []),
    ...allRoundModIds
      .filter((mid) => selectedIpadModIds.includes(mid))
      .map((mid) => getModuleById(mid, state.labSettings))
      .filter(Boolean)
      .map((m) => buildStationSpec(m, state.labSettings))
  ];

  let stations = computeStationsArray();
  const defaultFirstStation = initialStationId && stations.some((s) => s.id === initialStationId)
    ? initialStationId
    : (mode === "athlete" && stations.length > 1 && stations[0].isBioStation && test?.weightKg
        ? stations[1].id
        : (stations[0]?.id || "__bio"));

  const keyTag = mode === "athlete"
    ? `ath_${athlete?.id}_${test?.id}`
    : `round_${team?.id || "all"}_${roundName}`;
  const hostMap = loadHostSessions();
  let sessionId = Object.keys(hostMap).find((k) => hostMap[k]?.keyTag === keyTag && hostMap[k]?.expiresAt > Date.now());
  if (!sessionId) sessionId = `slive_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  const expiresAt = Date.now() + TTL_MS;
  hostMap[sessionId] = { keyTag, mode, expiresAt };
  saveHostSessions(hostMap);

  const rmFormula = state.labSettings?.rmFormula || "epley";
  const mvtDefaults = { ...DEFAULT_MVT_BY_EXERCISE, ...(state.labSettings?.mvtByExercise || {}) };

  const athletesMap = {};
  const athleteOrder = [];

  const members = mode === "athlete" && athlete
    ? [athlete]
    : (state.athletes || []).filter((a) => {
        if (a.profile?.archived) return false;
        if (!state.labSettings?.showExamples && a.profile?.category === "Eksempel") return false;
        if (!team?.tag) return true;
        return (a.profile?.tags || []).some((t) => t.toLowerCase() === team.tag.toLowerCase());
      });

  members.forEach((a) => {
    const matchT = mode === "athlete" && test
      ? test
      : (a.tests || []).find((t) => (t.roundLabel || t.name || "").trim().toLowerCase() === String(roundName || "").trim().toLowerCase());

    const lastKnownW = matchT?.weightKg ?? a.tests?.[a.tests.length - 1]?.weightKg ?? "";
    const lastKnownH = matchT?.heightCm ?? a.tests?.[a.tests.length - 1]?.heightCm ?? "";

    const curMetrics = {};
    const curTrials = {};
    const curRmSets = {};
    const curVbtSets = {};
    const curMvtByMod = {};

    allRoundModIds.forEach((mid) => {
      const modDef = getModuleById(mid, state.labSettings);
      if (!modDef) return;
      (modDef.fields || []).forEach((f) => {
        if (matchT?.metrics?.[f.key] !== undefined && matchT?.metrics?.[f.key] !== null) {
          curMetrics[f.key] = matchT.metrics[f.key];
        }
      });
      if (Array.isArray(matchT?.rmSetsByModule?.[mid]) && matchT.rmSetsByModule[mid].length) {
        curRmSets[mid] = JSON.parse(JSON.stringify(matchT.rmSetsByModule[mid]));
      } else if (matchT?.metrics?.[`${mid}_top_weight`] || matchT?.metrics?.[`${mid}_top_reps`]) {
        curRmSets[mid] = [
          { weightKg: matchT.metrics[`${mid}_top_weight`] ?? "", reps: matchT.metrics[`${mid}_top_reps`] ?? "", excluded: false },
          { weightKg: "", reps: "", excluded: false }
        ];
      }
      if (Array.isArray(matchT?.vbtSetsByModule?.[mid]) && matchT.vbtSetsByModule[mid].length) {
        curVbtSets[mid] = JSON.parse(JSON.stringify(matchT.vbtSetsByModule[mid]));
      }
      if (matchT?.mvtByModule?.[mid]) {
        curMvtByMod[mid] = Number(matchT.mvtByModule[mid]);
      } else {
        curMvtByMod[mid] = Number(mvtDefaults[mid] ?? modDef.defaultMvt ?? 0.25);
      }
      if (modDef.engineType === "dynamometer_lr") {
        for (const sideKey of [`${mid}_right_kg`, `${mid}_left_kg`]) {
          if (Array.isArray(matchT?.scalarTrials?.[sideKey]) && matchT.scalarTrials[sideKey].length) {
            curTrials[sideKey] = [...matchT.scalarTrials[sideKey]];
          } else if (matchT?.metrics?.[sideKey] !== undefined && matchT?.metrics?.[sideKey] !== "") {
            curTrials[sideKey] = [matchT.metrics[sideKey], "", ""];
          }
        }
      }
    });

    const baselineByMod = buildBaselineByModuleForAthlete(
      a,
      matchT?.id || "",
      roundName || test?.roundLabel || test?.name || "",
      allRoundModIds,
      state.labSettings
    );

    athleteOrder.push(a.id);
    athletesMap[a.id] = {
      athleteId: a.id,
      testId: matchT?.id || "",
      name: a.profile?.name || "Udøver",
      sex: a.profile?.sex || "Mand",
      dob: a.profile?.dob || "",
      consentAccepted: Boolean(a.profile?.consentAccepted),
      weightKg: matchT ? (matchT.weightKg ?? "") : lastKnownW,
      heightCm: matchT ? (matchT.heightCm ?? "") : lastKnownH,
      metrics: curMetrics,
      scalarTrials: curTrials,
      rmSetsByModule: curRmSets,
      vbtSetsByModule: curVbtSets,
      mvtByModule: curMvtByMod,
      baselineByMod
    };
  });

  const savedBase = localStorage.getItem(PUBLIC_BASE_URL_KEY) || "";
  const defaultBase = window.location.origin + window.location.pathname;
  let activeBaseUrl = savedBase || defaultBase;

  let athleteAccessEnabled = true;
  let disabledAthletesMap = {};

  const docPayload = {
    sessionId,
    appId: "vih-styrke-vbt-lab",
    mode,
    rmFormula,
    status: "active",
    athleteAccessEnabled: true,
    disabledAthletes: {},
    publicBaseUrl: activeBaseUrl,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    expiresAt,
    updatedBy: "host",
    title: mode === "athlete"
      ? `${athlete?.profile?.name || "Udøver"} — ${test?.name || "Test"}`
      : `${team?.name || "Hold"} — ${roundName}`,
    roundName: roundName || test?.roundLabel || test?.name || "Testrunde",
    roundDate: roundDate || test?.date || new Date().toISOString().slice(0, 10),
    initialStationId: defaultFirstStation,
    stations,
    athleteOrder,
    athletesMap
  };

  const docRef = sdk.doc(db, LIVE_COLLECTION, sessionId);
  try {
    if (typeof sdk.getDoc === "function") {
      try {
        const existingSnap = await sdk.getDoc(docRef);
        if (existingSnap && existingSnap.exists()) {
          const ex = existingSnap.data();
          if (typeof ex?.athleteAccessEnabled === "boolean") {
            athleteAccessEnabled = ex.athleteAccessEnabled;
            docPayload.athleteAccessEnabled = athleteAccessEnabled;
          }
          if (ex?.disabledAthletes && typeof ex.disabledAthletes === "object") {
            disabledAthletesMap = { ...ex.disabledAthletes };
            docPayload.disabledAthletes = disabledAthletesMap;
          }
        }
      } catch {}
    }
    await Promise.race([
      sdk.setDoc(docRef, JSON.parse(JSON.stringify(docPayload)), { merge: true }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("Firestore svarede ikke inden for 6 sekunder (tjek internetforbindelse eller Firestore Rules for styrke_live_captures).")), 6000))
    ]);
  } catch (err) {
    const offNow = typeof navigator !== "undefined" && navigator.onLine === false;
    alert(
      offNow
        ? "📴 Forbindelsen røg (du er offline). Live iPad/Mobil-session kræver internetforbindelse."
        : `Kunne ikke oprette Live QR-session i Firestore:\n${err?.message || err}`
    );
    return;
  }

  let selectedQrRole = mode === "athlete" ? "athlete" : "station";
  let showPerAthleteControlDrawer = false;

  const buildUrl = (b, roleVal, extraParams = "") =>
    `${b.replace(/#.*$/, "")}#ipad=${encodeURIComponent(sessionId)}&role=${encodeURIComponent(roleVal)}${extraParams}&p=${encodeURIComponent(config.projectId)}&k=${encodeURIComponent(config.apiKey)}`;

  let modal = document.getElementById("hostIpadQrModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "hostIpadQrModal";
    modal.className = "modal-backdrop no-print";
    document.body.appendChild(modal);
  }
  modal.classList.remove("hidden");

  const openPrintableQrPosterWindow = (curBase) => {
    const rosterList = athleteOrder.map((id) => athletesMap[id]).filter(Boolean);
    const cardsHtml = rosterList.map((r) => {
      const athUrl = buildUrl(curBase, "athlete", `&ath=${encodeURIComponent(r.athleteId)}`);
      const svg = generateQrSvg(athUrl, { pixelSize: 148, quietZone: 2 });
      const isOff = !athleteAccessEnabled || Boolean(disabledAthletesMap[r.athleteId]);
      return `
        <div class="poster-qr-card ${isOff ? "is-locked" : ""}">
          <div class="pqc-name">${esc(r.name)}</div>
          <div class="pqc-sub">${esc(docPayload.roundName)} · ${esc(r.sex)}</div>
          <div class="pqc-svg">${svg}</div>
          <div class="pqc-hint">${isOff ? "🔒 Adgang lukket" : "🤳 Scan med kamera"}</div>
        </div>
      `;
    }).join("");

    const win = window.open("", "_blank");
    if (!win) {
      alert("Pop-up blev blokeret af browseren — tillad pop-ups for at åbne A4 QR-posteren til print.");
      return;
    }
    win.document.write(`<!DOCTYPE html>
<html lang="da">
<head>
  <meta charset="UTF-8" />
  <title>Atlet QR-Poster — ${esc(docPayload.title)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 16px; color: #0f172a; background: #f8fafc; }
    .poster-topbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; background: #0f172a; color: #fff; padding: 12px 18px; border-radius: 10px; margin-bottom: 16px; }
    .poster-btn { background: #f59e0b; color: #0f172a; border: none; padding: 9px 16px; border-radius: 8px; font-weight: 800; font-size: 13.5px; cursor: pointer; }
    .poster-head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2.5px solid #0f172a; padding-bottom: 8px; margin-bottom: 14px; }
    .poster-head h1 { margin: 0; font-size: 20px; }
    .poster-head .meta { font-size: 12.5px; color: #475569; font-weight: 700; }
    .poster-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
    .poster-qr-card { background: #ffffff; border: 1.5px solid #cbd5e1; border-radius: 10px; padding: 10px 8px; text-align: center; break-inside: avoid; page-break-inside: avoid; }
    .poster-qr-card.is-locked { opacity: 0.45; }
    .pqc-name { font-size: 13px; font-weight: 900; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .pqc-sub { font-size: 10.5px; color: #64748b; font-weight: 700; margin-bottom: 6px; }
    .pqc-svg svg { width: 136px; height: 136px; margin: 0 auto; display: block; }
    .pqc-hint { font-size: 10px; font-weight: 800; color: #047857; margin-top: 5px; text-transform: uppercase; letter-spacing: 0.03em; }
    @media print {
      body { background: #ffffff; padding: 0; }
      .no-print { display: none !important; }
      @page { size: A4 portrait; margin: 10mm; }
    }
  </style>
</head>
<body>
  <div class="poster-topbar no-print">
    <div>
      <strong>🪧 Atlet QR-Poster (${rosterList.length} personlige QR-koder)</strong>
      <div style="font-size:12px;color:#cbd5e1;">Hver QR-kode åbner direkte atletens eget testkort. Du kan når som helst spærre eller lukke adgangen centralt fra PC'en!</div>
    </div>
    <button class="poster-btn" onclick="window.print()">🖨️ Udskriv / Gem A4 PDF</button>
  </div>
  <div class="poster-head">
    <div>
      <div style="font-size:10.5px;font-weight:800;color:#b45309;text-transform:uppercase;letter-spacing:0.05em;">STYRKE &amp; VBT LAB · PERSONLIGE ATLET QR-KODER</div>
      <h1>${esc(docPayload.title)}</h1>
    </div>
    <div class="meta">📅 ${esc(docPayload.roundDate)} · ${rosterList.length} atleter</div>
  </div>
  <div class="poster-grid">${cardsHtml}</div>
</body>
</html>`);
    win.document.close();
  };

  if (hostListeners.has(sessionId)) {
    try { hostListeners.get(sessionId)(); } catch {}
  }
  const unsub = sdk.onSnapshot(docRef, (snap) => {
    if (!snap.exists()) return;
    const data = snap.data();
    if (!data) return;
    if (typeof data.athleteAccessEnabled === "boolean") athleteAccessEnabled = data.athleteAccessEnabled;
    if (data.disabledAthletes && typeof data.disabledAthletes === "object") disabledAthletesMap = { ...data.disabledAthletes };
    if (data.updatedBy === "ipad") {
      applyIncomingIpadDataToHost({ data, state, roundName: docPayload.roundName, roundDate: docPayload.roundDate, modIds: allRoundModIds, onRemoteDataApplied });
      const badgeEl = document.getElementById("ipadModalLiveStatusBadge");
      if (badgeEl) {
        badgeEl.className = "badge badge-success";
        badgeEl.textContent = data.status === "locked"
          ? "🔒 Afsluttet & låst"
          : "🟢 Enhed(er) forbundet — synkroniserer live!";
      }
    }
  });
  hostListeners.set(sessionId, unsub);

  const renderModalContent = (curBase) => {
    activeBaseUrl = curBase;
    const isPosterTab = selectedQrRole === "poster";
    const effectiveRole = isPosterTab ? "station" : selectedQrRole;
    const extraHash = isPosterTab
      ? "&view=poster"
      : (selectedQrRole === "athlete" && mode === "athlete" && athlete?.id ? `&ath=${encodeURIComponent(athlete.id)}` : "");
    const fullUrl = buildUrl(curBase, effectiveRole, extraHash);
    const qrSvg = generateQrSvg(fullUrl, { pixelSize: 216 });
    const isLocalhost = /localhost|127\.0\.0\.1|^file:/i.test(curBase);
    const lockedAthCount = Object.values(disabledAthletesMap || {}).filter(Boolean).length;

    modal.innerHTML = `
      <div class="modal-card" style="max-width:650px;">
        <div class="modal-header">
          <div>
            <h2 style="margin:0;font-size:16.5px;">📱 Live Styrkerums-QR &amp; Central Adgangsstyring</h2>
            <div class="help-text">${esc(docPayload.title)} (${athleteOrder.length} ${athleteOrder.length === 1 ? "udøver" : "udøvere"} · ${stations.length} stationer)</div>
          </div>
          <button type="button" id="closeHostQrModalBtn" class="btn btn-ghost btn-sm">✕</button>
        </div>
        <div class="modal-body">
          <!-- CENTRAL ADGANGSKONTROL -->
          <div style="background:${athleteAccessEnabled ? "#ecfdf5" : "#fef2f2"};border:1.5px solid ${athleteAccessEnabled ? "#10b981" : "#ef4444"};border-radius:10px;padding:10px 12px;margin-bottom:10px;">
            <div class="flex-between" style="gap:8px;flex-wrap:wrap;">
              <div>
                <div style="font-size:12.5px;font-weight:900;color:${athleteAccessEnabled ? "#065f46" : "#991b1b"};">
                  ${athleteAccessEnabled
                    ? `🟢 Atlet-QR adgang er ÅBEN${lockedAthCount ? ` (${lockedAthCount} enkeltperson${lockedAthCount === 1 ? "" : "er"} spærret)` : " for hele holdet"}`
                    : "🔴 Atlet-QR adgang er LUKKET centralt (Stations-iPad virker stadig)"}
                </div>
                <div class="help-text" style="font-size:11.2px;">
                  ${athleteAccessEnabled
                    ? "Atleterne kan scanne deres personlige QR-kode på Hold-iPad'en eller A4-posteren og taste dagens sæt ind."
                    : "Alle atlet-telefoner er øjeblikkeligt spærret med besked om, at træneren har lukket adgangen."}
                </div>
              </div>
              <div class="btn-group">
                ${athleteOrder.length > 1 ? `
                  <button type="button" id="togglePerAthLockDrawerBtn" class="btn btn-secondary btn-xs">
                    👤 Enkelt-adgang (${athleteOrder.length - lockedAthCount}/${athleteOrder.length})
                  </button>
                ` : ""}
                <button type="button" id="toggleCentralAthAccessBtn" class="btn ${athleteAccessEnabled ? "btn-danger" : "btn-primary"} btn-xs" style="font-weight:800;">
                  ${athleteAccessEnabled ? "🔒 Luk atlet-adgang nu" : "🔓 Åbn atlet-adgang igen"}
                </button>
              </div>
            </div>

            ${showPerAthleteControlDrawer && athleteOrder.length > 1 ? `
              <div style="margin-top:10px;padding-top:8px;border-top:1px dashed #cbd5e1;max-height:165px;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(185px,1fr));gap:6px;">
                ${athleteOrder.map((aid) => {
                  const r = athletesMap[aid];
                  if (!r) return "";
                  const isBlocked = Boolean(disabledAthletesMap[aid]);
                  return `
                    <button type="button" class="btn btn-xs host-tog-ath-access-btn" data-aid="${esc(aid)}" style="justify-content:space-between;background:${isBlocked ? "#fee2e2" : "#ffffff"};border:1px solid ${isBlocked ? "#fca5a5" : "#cbd5e1"};color:${isBlocked ? "#991b1b" : "#0f172a"};font-weight:700;">
                      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${isBlocked ? "🔒 " : "🟢 "}${esc(r.name)}</span>
                      <span style="font-size:10px;opacity:0.8;">${isBlocked ? "Lukket" : "Åben"}</span>
                    </button>
                  `;
                }).join("")}
              </div>
            ` : ""}
          </div>

          <!-- 3-Mode Switcher -->
          <div class="qr-mode-switcher">
            <button type="button" class="qr-mode-tab ${selectedQrRole === "station" ? "active" : ""}" data-qrmode="station">
              📱 Stations-iPad<br/>
              <span style="font-size:10px;font-weight:600;opacity:0.85;">Tast ved racket + vis QR</span>
            </button>
            <button type="button" class="qr-mode-tab ${selectedQrRole === "poster" ? "active" : ""}" data-qrmode="poster">
              🪧 QR-Poster (Hold-iPad)<br/>
              <span style="font-size:10px;font-weight:600;opacity:0.85;">Personlige QR-kort &amp; A4 print</span>
            </button>
            <button type="button" class="qr-mode-tab ${selectedQrRole === "athlete" ? "active" : ""}" data-qrmode="athlete">
              🤳 ${mode === "athlete" ? "Personlig Atlet-QR" : "Fælles Hold-QR"}<br/>
              <span style="font-size:10px;font-weight:600;opacity:0.85;">${mode === "athlete" ? "Direkte til udøveren" : "Vælg navn på mobilen"}</span>
            </button>
          </div>

          <div style="background:#f8fafc;border:1.5px solid #cbd5e1;border-radius:10px;padding:9px 12px;margin-bottom:10px;">
            <div style="font-size:11.5px;font-weight:800;color:#0f172a;margin-bottom:6px;">
              🏋️ Aktive øvelser i QR-sessionen:
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              <label class="checkbox-inline" style="padding:4px 9px;border-radius:999px;border:1px solid ${bioEnabledOnIpad ? "#f59e0b" : "#cbd5e1"};background:${bioEnabledOnIpad ? "#fef3c7" : "#ffffff"};font-weight:700;color:#0f172a;">
                <input type="checkbox" id="qrToggleBioStationChk" ${bioEnabledOnIpad ? "checked" : ""} />
                <span>⚖️ Vægt &amp; Højde</span>
              </label>
              ${allRoundModIds.map((mid) => {
                const m = getModuleById(mid, state.labSettings);
                if (!m) return "";
                const on = selectedIpadModIds.includes(mid);
                return `
                  <label class="checkbox-inline" style="padding:4px 9px;border-radius:999px;border:1px solid ${on ? "#10b981" : "#cbd5e1"};background:${on ? "#dcfce7" : "#ffffff"};font-weight:700;color:#0f172a;">
                    <input type="checkbox" class="qr-station-mod-chk" value="${esc(mid)}" ${on ? "checked" : ""} />
                    <span>${esc(m.shortName || m.name)}</span>
                  </label>
                `;
              }).join("")}
            </div>
          </div>

          <div class="flex-between mb-8">
            <span id="ipadModalLiveStatusBadge" class="badge badge-warning">⏳ Klar til scanning...</span>
            <div class="btn-group">
              ${athleteOrder.length > 1 ? `<button type="button" id="printQrPosterBtn" class="btn btn-secondary btn-xs" style="font-weight:800;">🖨️ Print A4 QR-Poster (${athleteOrder.length} koder)</button>` : ""}
              <span class="help-text">Udløber om 4 t.</span>
            </div>
          </div>

          <div style="text-align:center;padding:4px 0;">
            ${qrSvg}
            <div class="help-text mt-4" style="font-weight:700;color:#334155;">
              ${isPosterTab
                ? "🪧 Scan med Hold-iPad'en: Åbner direkte QR-Poster siden med en personlig QR-kode til hver atlet (eller klik på én atlet for stor enkelt-QR)!"
                : selectedQrRole === "athlete"
                ? (mode === "athlete"
                    ? `🤳 Personlig QR: Åbner direkte ${esc(athlete?.profile?.name || "udøverens")} eget testkort uden navneliste`
                    : "🤳 Fælles Hold-QR: Atleterne scanner samme kode og vælger eget navn")
                : "📱 Stations-iPad: Har både øvelses-faner, '🪧 Atlet QR-Poster'-fane i toppen og hurtig '🤳 Vis QR'-knap på hver atlet!"}
            </div>
          </div>

          ${isLocalhost ? `<div class="lac-baseline-notice warn mt-8"><strong>Bemærk:</strong> Du kører på <code>localhost</code>. Indsæt computerens Wi-Fi IP (f.eks. <code>http://192.168.1.25:5173/</code>) eller din hostede URL herunder, så iPads og atlet-telefoner kan åbne QR-koderne:</div>` : ""}

          <div class="form-field mt-8">
            <label style="font-size:11.5px;">Offentlig / Lokal Wi-Fi URL til appen (synkroniseres også til Hold-iPad'ens QR-poster)</label>
            <div style="display:flex;gap:6px;">
              <input id="ipadPublicBaseInput" type="text" class="text-input" value="${esc(curBase)}" placeholder="https://dit-center.web.app/" />
              <button type="button" id="updateQrBaseBtn" class="btn btn-secondary btn-sm">Opdatér QR</button>
            </div>
          </div>

          <div class="flex-between mt-12">
            <button type="button" id="copyIpadLinkBtn" class="btn btn-secondary btn-sm">📋 Kopiér link</button>
            <a href="${esc(fullUrl)}" target="_blank" rel="noopener" class="btn btn-primary btn-sm">Åbn i ny fane (test live) ↗</a>
          </div>

          <div class="ipad-qr-footer-bar mt-16">
            <button type="button" id="killIpadSessionBtn" class="ipad-wipe-trigger-link">🧨 Kill-Switch (Luk &amp; fjernslet hele sessionen)</button>
            <button type="button" id="doneHostQrModalBtn" class="btn btn-secondary btn-sm">Luk vindue (lytter i baggrunden)</button>
          </div>
        </div>
      </div>
    `;

    modal.querySelector("#closeHostQrModalBtn").onclick = () => modal.classList.add("hidden");
    modal.querySelector("#doneHostQrModalBtn").onclick = () => modal.classList.add("hidden");

    modal.querySelectorAll(".qr-mode-tab").forEach((tb) => {
      tb.onclick = () => {
        selectedQrRole = tb.dataset.qrmode || "station";
        renderModalContent(curBase);
      };
    });

    const toggleCentralBtn = modal.querySelector("#toggleCentralAthAccessBtn");
    if (toggleCentralBtn) {
      toggleCentralBtn.onclick = async () => {
        athleteAccessEnabled = !athleteAccessEnabled;
        try {
          await sdk.setDoc(docRef, {
            athleteAccessEnabled,
            updatedBy: "host",
            updatedAt: Date.now()
          }, { merge: true });
        } catch {}
        renderModalContent(curBase);
      };
    }

    const perAthBtn = modal.querySelector("#togglePerAthLockDrawerBtn");
    if (perAthBtn) {
      perAthBtn.onclick = () => {
        showPerAthleteControlDrawer = !showPerAthleteControlDrawer;
        renderModalContent(curBase);
      };
    }

    modal.querySelectorAll(".host-tog-ath-access-btn").forEach((btn) => {
      btn.onclick = async () => {
        const aid = btn.dataset.aid;
        if (!aid) return;
        disabledAthletesMap[aid] = !disabledAthletesMap[aid];
        try {
          if (typeof sdk.updateDoc === "function") {
            await sdk.updateDoc(docRef, {
              [`disabledAthletes.${aid}`]: Boolean(disabledAthletesMap[aid]),
              updatedBy: "host",
              updatedAt: Date.now()
            });
          } else {
            await sdk.setDoc(docRef, { disabledAthletes: disabledAthletesMap, updatedBy: "host", updatedAt: Date.now() }, { merge: true });
          }
        } catch {}
        renderModalContent(curBase);
      };
    });

    const printPosterBtn = modal.querySelector("#printQrPosterBtn");
    if (printPosterBtn) {
      printPosterBtn.onclick = () => openPrintableQrPosterWindow(curBase);
    }

    const pushUpdatedStationsLive = async () => {
      stations = computeStationsArray();
      if (!stations.length) {
        bioEnabledOnIpad = true;
        stations = computeStationsArray();
      }
      const nextInit = stations.some((s) => s.id === defaultFirstStation) ? defaultFirstStation : stations[0].id;
      try {
        await sdk.setDoc(docRef, {
          stations: JSON.parse(JSON.stringify(stations)),
          initialStationId: nextInit,
          updatedBy: "host",
          updatedAt: Date.now()
        }, { merge: true });
      } catch {}
      renderModalContent(curBase);
    };

    const bioChk = modal.querySelector("#qrToggleBioStationChk");
    if (bioChk) {
      bioChk.onchange = () => {
        bioEnabledOnIpad = bioChk.checked;
        pushUpdatedStationsLive();
      };
    }
    modal.querySelectorAll(".qr-station-mod-chk").forEach((chk) => {
      chk.onchange = () => {
        selectedIpadModIds = Array.from(modal.querySelectorAll(".qr-station-mod-chk:checked")).map((c) => c.value);
        pushUpdatedStationsLive();
      };
    });

    modal.querySelector("#updateQrBaseBtn").onclick = async () => {
      const nextB = modal.querySelector("#ipadPublicBaseInput").value.trim() || defaultBase;
      localStorage.setItem(PUBLIC_BASE_URL_KEY, nextB);
      try {
        await sdk.setDoc(docRef, { publicBaseUrl: nextB, updatedBy: "host", updatedAt: Date.now() }, { merge: true });
      } catch {}
      renderModalContent(nextB);
    };
    modal.querySelector("#copyIpadLinkBtn").onclick = async () => {
      try {
        await navigator.clipboard.writeText(fullUrl);
        modal.querySelector("#copyIpadLinkBtn").textContent = "✓ Link kopieret!";
      } catch {}
    };
    modal.querySelector("#killIpadSessionBtn").onclick = async () => {
      if (!confirm("Vil du lukke og fjernslette hele denne QR-session med det samme? Alle allerede modtagne målinger på PC'en bevares.")) return;
      try { await sdk.deleteDoc(docRef); } catch {}
      if (hostListeners.has(sessionId)) {
        try { hostListeners.get(sessionId)(); } catch {}
        hostListeners.delete(sessionId);
      }
      modal.classList.add("hidden");
    };
  };

  renderModalContent(activeBaseUrl);
}

// ==================== HOST MODTAGER LIVE DATA FRA STATIONS-IPAD & ATLET MOBIL ====================
function applyIncomingIpadDataToHost({ data, state, roundName, roundDate, modIds, onRemoteDataApplied }) {
  const mapObj = data.athletesMap || {};
  const changedAthletes = [];

  for (const row of Object.values(mapObj)) {
    const ath = (state.athletes || []).find((a) => a.id === row.athleteId);
    if (!ath) continue;
    let touched = false;

    if (row.dob && row.dob !== ath.profile.dob) {
      ath.profile.dob = row.dob;
      touched = true;
    }
    if (row.consentAccepted && !ath.profile.consentAccepted) {
      ath.profile.consentAccepted = true;
      ath.profile.consentAcceptedAt = Date.now();
      touched = true;
    }

    let targetTest = row.testId
      ? (ath.tests || []).find((t) => t.id === row.testId)
      : (ath.tests || []).find((t) => (t.roundLabel || t.name || "").trim().toLowerCase() === String(roundName || "").trim().toLowerCase());

    const hasAnyMetric = Object.values(row.metrics || {}).some((v) => v !== "" && v !== null && v !== undefined);
    const hasAnyTrial = Object.values(row.scalarTrials || {}).some((arr) => Array.isArray(arr) && arr.some((x) => x !== "" && x !== null));
    const hasAnyRmSet = Object.values(row.rmSetsByModule || {}).some((arr) => Array.isArray(arr) && arr.some((s) => s?.weightKg || s?.reps));
    const hasAnyVbtSet = Object.values(row.vbtSetsByModule || {}).some((arr) => Array.isArray(arr) && arr.some((s) => s?.weightKg || s?.velocityMs));
    const hasBio = (row.weightKg !== "" && row.weightKg !== undefined) || (row.heightCm !== "" && row.heightCm !== undefined);

    if (!targetTest && (hasAnyMetric || hasAnyTrial || hasAnyRmSet || hasAnyVbtSet || hasBio)) {
      const prev = ath.tests?.[ath.tests.length - 1] || null;
      targetTest = {
        id: `tst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        updatedAt: Date.now(),
        name: `Test #${(ath.tests || []).length + 1} — ${roundName}`,
        roundLabel: roundName || "",
        date: roundDate || new Date().toISOString().slice(0, 10),
        weightKg: parseNumOrEmpty(row.weightKg),
        heightCm: parseNumOrEmpty(row.heightCm) || (prev?.heightCm ?? ""),
        invalidTest: false,
        equipment: { tester: state.labSettings?.lastTester || "" },
        moduleEquipment: { ...(prev?.moduleEquipment || {}) },
        activeModules: [...(modIds || [])],
        metrics: {},
        rmSetsByModule: {},
        vbtSetsByModule: {},
        mvtByModule: {},
        scalarTrials: {}
      };
      ath.tests = ath.tests || [];
      ath.tests.push(targetTest);
      touched = true;
    }

    if (targetTest) {
      const nextW = parseNumOrEmpty(row.weightKg);
      if (nextW !== "" && Number(nextW) !== Number(targetTest.weightKg)) {
        targetTest.weightKg = nextW;
        touched = true;
      }
      const nextH = parseNumOrEmpty(row.heightCm);
      if (nextH !== "" && Number(nextH) !== Number(targetTest.heightCm)) {
        targetTest.heightCm = nextH;
        touched = true;
      }

      if (row.rmSetsByModule && typeof row.rmSetsByModule === "object") {
        targetTest.rmSetsByModule = targetTest.rmSetsByModule || {};
        for (const [mId, setsArr] of Object.entries(row.rmSetsByModule)) {
          if (!Array.isArray(setsArr)) continue;
          const cleanArr = setsArr.map((s) => ({
            weightKg: parseNumOrEmpty(s?.weightKg),
            reps: parseNumOrEmpty(s?.reps),
            excluded: Boolean(s?.excluded)
          }));
          if (JSON.stringify(targetTest.rmSetsByModule[mId] || []) !== JSON.stringify(cleanArr)) {
            targetTest.rmSetsByModule[mId] = cleanArr;
            if (!targetTest.activeModules.includes(mId)) targetTest.activeModules.push(mId);
            touched = true;
          }
        }
      }

      if (row.vbtSetsByModule && typeof row.vbtSetsByModule === "object") {
        targetTest.vbtSetsByModule = targetTest.vbtSetsByModule || {};
        for (const [mId, setsArr] of Object.entries(row.vbtSetsByModule)) {
          if (!Array.isArray(setsArr)) continue;
          const cleanArr = setsArr.map((s) => ({
            weightKg: parseNumOrEmpty(s?.weightKg),
            velocityMs: parseNumOrEmpty(s?.velocityMs),
            excluded: Boolean(s?.excluded)
          }));
          if (JSON.stringify(targetTest.vbtSetsByModule[mId] || []) !== JSON.stringify(cleanArr)) {
            targetTest.vbtSetsByModule[mId] = cleanArr;
            if (!targetTest.activeModules.includes(mId)) targetTest.activeModules.push(mId);
            touched = true;
          }
        }
      }

      if (row.mvtByModule && typeof row.mvtByModule === "object") {
        targetTest.mvtByModule = targetTest.mvtByModule || {};
        for (const [mId, mvtV] of Object.entries(row.mvtByModule)) {
          const n = Number(mvtV);
          if (Number.isFinite(n) && n > 0 && targetTest.mvtByModule[mId] !== n) {
            targetTest.mvtByModule[mId] = n;
            touched = true;
          }
        }
      }

      if (row.scalarTrials && typeof row.scalarTrials === "object") {
        targetTest.scalarTrials = targetTest.scalarTrials || {};
        for (const [k, arr] of Object.entries(row.scalarTrials)) {
          if (!Array.isArray(arr)) continue;
          const cleanTrials = arr.map((v) => parseNumOrEmpty(v));
          if (JSON.stringify(targetTest.scalarTrials[k] || []) !== JSON.stringify(cleanTrials)) {
            targetTest.scalarTrials[k] = cleanTrials;
            touched = true;
          }
        }
      }

      targetTest.metrics = targetTest.metrics || {};
      for (const [k, rawVal] of Object.entries(row.metrics || {})) {
        if (rawVal === "" || rawVal === null || rawVal === undefined) continue;
        const parsed = Number(String(rawVal).replace(",", "."));
        if (Number.isFinite(parsed) && targetTest.metrics[k] !== parsed) {
          targetTest.metrics[k] = parsed;
          touched = true;
        }
      }

      if (touched) {
        targetTest.updatedAt = Date.now();
        recomputeTestSessionMetrics(targetTest, state.labSettings);
      }
    }

    if (touched) {
      ath.updatedAt = Date.now();
      changedAthletes.push(ath);
    }
  }

  if (changedAthletes.length && typeof onRemoteDataApplied === "function") {
    onRemoteDataApplied(changedAthletes);
  }
}

// ==================== SHARED LIVE EVALUATION & INSTANT REWARD RENDERER ====================
function isAthleteCompletedOnStation(athObj, station, rmFormula = "epley") {
  if (!athObj || !station) return false;
  if (station.isBioStation) {
    return athObj.weightKg !== "" && athObj.weightKg !== null && athObj.weightKg !== undefined && Number(athObj.weightKg) > 0;
  }
  const mid = station.id;
  const bw = Number(String(athObj.weightKg ?? "").replace(",", ".")) || 0;
  if (station.engineType === "rm_barbell" || station.engineType === "vbt_barbell") {
    const rm = evaluateRmSets(athObj.rmSetsByModule?.[mid] || [], { bodyWeightKg: bw, formula: rmFormula });
    if (rm.bestE1rm !== null) return true;
    const mvt = Number(athObj.mvtByModule?.[mid] ?? station.mvt ?? 0.25);
    const vbt = evaluateVbtProfile(athObj.vbtSetsByModule?.[mid] || [], { mvt, bodyWeightKg: bw });
    return Boolean(vbt.isValidProfile && vbt.e1rmVbt !== null);
  }
  if (station.engineType === "bodyweight_rm") {
    const m = athObj.metrics || {};
    const bwRes = evaluateBodyweightExercise({
      bodyWeightKg: bw,
      maxBwReps: m[`${mid}_max_reps`],
      extraKg: m[`${mid}_extra_kg`],
      weightedReps: m[`${mid}_weighted_reps`],
      formula: rmFormula
    });
    return bwRes.maxBwReps !== null || bwRes.totalE1rm !== null;
  }
  if (station.engineType === "dynamometer_lr") {
    const dyn = evaluateHandDynamometer({
      rightTrials: athObj.scalarTrials?.[`${mid}_right_kg`] || [],
      leftTrials: athObj.scalarTrials?.[`${mid}_left_kg`] || [],
      bodyWeightKg: bw
    });
    return dyn.avgKg !== null;
  }
  return false;
}

function getAthleteStationPreviewBadge(athObj, station, rmFormula = "epley") {
  if (!athObj || !station) return "–";
  if (station.isBioStation) {
    const w = parseNumOrEmpty(athObj.weightKg);
    return w !== "" ? `${fmtDa(w, 1)} kg` : "–";
  }
  const mid = station.id;
  const bw = Number(String(athObj.weightKg ?? "").replace(",", ".")) || 0;
  if (station.engineType === "rm_barbell" || station.engineType === "vbt_barbell") {
    const rm = evaluateRmSets(athObj.rmSetsByModule?.[mid] || [], { bodyWeightKg: bw, formula: rmFormula });
    if (rm.bestE1rm !== null) return `${fmtDa(rm.bestE1rm, 1)} kg`;
    const mvt = Number(athObj.mvtByModule?.[mid] ?? station.mvt ?? 0.25);
    const vbt = evaluateVbtProfile(athObj.vbtSetsByModule?.[mid] || [], { mvt, bodyWeightKg: bw });
    if (vbt.isValidProfile && vbt.e1rmVbt !== null) return `${fmtDa(vbt.e1rmVbt, 1)} kg`;
    return "–";
  }
  if (station.engineType === "bodyweight_rm") {
    const m = athObj.metrics || {};
    const bwRes = evaluateBodyweightExercise({
      bodyWeightKg: bw,
      maxBwReps: m[`${mid}_max_reps`],
      extraKg: m[`${mid}_extra_kg`],
      weightedReps: m[`${mid}_weighted_reps`],
      formula: rmFormula
    });
    if (bwRes.totalE1rm !== null) return `${fmtDa(bwRes.totalE1rm, 1)} kg`;
    if (bwRes.maxBwReps !== null) return `${bwRes.maxBwReps} reps`;
    return "–";
  }
  if (station.engineType === "dynamometer_lr") {
    const dyn = evaluateHandDynamometer({
      rightTrials: athObj.scalarTrials?.[`${mid}_right_kg`] || [],
      leftTrials: athObj.scalarTrials?.[`${mid}_left_kg`] || [],
      bodyWeightKg: bw
    });
    return dyn.avgKg !== null ? `${fmtDa(dyn.avgKg, 1)} kg` : "–";
  }
  return "–";
}

function renderDeltaBannerHtml(nowVal, prevVal, unit, label, roundLabel) {
  const n = Number(nowVal);
  const p = Number(prevVal);
  if (!Number.isFinite(n) || !Number.isFinite(p) || p <= 0) return "";
  const diff = n - p;
  const pct = (diff / p) * 100;
  const sign = diff > 0 ? "+" : "";
  const isGain = diff > 0.1;
  const ico = isGain ? "🟢" : diff < -0.1 ? "🟡" : "⚪";
  const dec = unit === "reps" ? 0 : 1;
  return `
    <div class="athlete-reward-delta ${isGain ? "is-gain" : ""}">
      ${ico} <strong>${sign}${fmtDa(diff, dec)} ${esc(unit)} ${esc(label)} (${sign}${fmtDa(pct, 1)} %)</strong>
      siden <strong>${esc(roundLabel || "Før-test")}</strong> (${fmtDa(p, dec)} ${esc(unit)})
    </div>
  `;
}

// ==================== EXERCISE CARD RENDERER (DELT MELLEM STATIONS-IPAD & ATLET MOBIL) ====================
function renderInteractiveExerciseBodyHtml({ curAth, curStation, rmFormula, isLocked, vbtOpenSet }) {
  const mid = curStation.id;
  const bw = Number(String(curAth.weightKg ?? "").replace(",", ".")) || 0;
  const base = curAth.baselineByMod?.[mid] || null;

  if (curStation.isBioStation) {
    return `
      <div class="flex-between mb-12" style="padding:12px 14px;background:${curAth.consentAccepted ? "#ecfdf5" : "#fef3c7"};border:1.5px solid ${curAth.consentAccepted ? "#10b981" : "#f59e0b"};border-radius:11px;">
        <div>
          <strong style="font-size:14px;color:#0f172a;">Samtykke til lagring &amp; styrkeprofil</strong>
          <div class="help-text">Accepterer registrering af testdata og Før/Efter-sammenligning.</div>
        </div>
        <button type="button" id="ipadToggleConsentBtn" class="btn ${curAth.consentAccepted ? "btn-primary" : "btn-secondary"} btn-sm" style="${curAth.consentAccepted ? "background:#047857 !important;border-color:#047857 !important;" : ""}" ${isLocked ? "disabled" : ""}>
          ${curAth.consentAccepted ? "✓ Samtykke givet" : "Klik for at give samtykke"}
        </button>
      </div>

      <div class="ipad-bio-grid">
        <div class="ipad-set-tile">
          <label class="ipad-tile-lbl">⚖️ DAGENS KROPSVÆGT (KG)</label>
          <input type="number" step="0.1" inputmode="decimal" id="ipadWeightInp" class="ipad-touch-inp" value="${esc(curAth.weightKg ?? "")}" placeholder="f.eks. 76,5" ${isLocked ? "disabled" : ""} />
          <div class="help-text mt-4">Bruges automatisk til relativ styrke (× KV)</div>
        </div>
        <div class="ipad-set-tile">
          <label class="ipad-tile-lbl">📏 HØJDE (CM)</label>
          <input type="number" step="0.5" inputmode="decimal" id="ipadHeightInp" class="ipad-touch-inp" value="${esc(curAth.heightCm ?? "")}" placeholder="f.eks. 181" ${isLocked ? "disabled" : ""} />
        </div>
        <div class="ipad-set-tile">
          <label class="ipad-tile-lbl">🎂 FØDSELSDATO</label>
          <input type="date" id="ipadDobInp" class="ipad-touch-inp" style="font-family:var(--font-sans);font-size:15px;" value="${esc(curAth.dob ?? "")}" ${isLocked ? "disabled" : ""} />
        </div>
      </div>
    `;
  }

  // Ensure arrays are initialized cleanly
  curAth.rmSetsByModule = curAth.rmSetsByModule || {};
  curAth.vbtSetsByModule = curAth.vbtSetsByModule || {};
  curAth.mvtByModule = curAth.mvtByModule || {};
  curAth.scalarTrials = curAth.scalarTrials || {};
  curAth.metrics = curAth.metrics || {};

  let html = "";

  // 1) STANG / RM-TEST (+ VALGFRI ONEREP VBT)
  if (curStation.engineType === "rm_barbell" || curStation.engineType === "vbt_barbell") {
    if (!Array.isArray(curAth.rmSetsByModule[mid]) || !curAth.rmSetsByModule[mid].length) {
      curAth.rmSetsByModule[mid] = [
        { weightKg: "", reps: "", excluded: false },
        { weightKg: "", reps: "", excluded: false },
        { weightKg: "", reps: "", excluded: false }
      ];
    }
    const rmEval = evaluateRmSets(curAth.rmSetsByModule[mid], { bodyWeightKg: bw, formula: rmFormula });

    const hasVbtData = Array.isArray(curAth.vbtSetsByModule[mid]) && curAth.vbtSetsByModule[mid].some((s) => s?.weightKg !== "" || s?.velocityMs !== "");
    const vbtKey = `${curAth.athleteId}::${mid}`;
    const vbtOpen = Boolean(curStation.defaultVbtOpen || hasVbtData || vbtOpenSet.has(vbtKey));

    if (vbtOpen && (!Array.isArray(curAth.vbtSetsByModule[mid]) || !curAth.vbtSetsByModule[mid].length)) {
      curAth.vbtSetsByModule[mid] = [
        { weightKg: "", velocityMs: "", excluded: false },
        { weightKg: "", velocityMs: "", excluded: false },
        { weightKg: "", velocityMs: "", excluded: false },
        { weightKg: "", velocityMs: "", excluded: false }
      ];
    }
    const mvtVal = Number(curAth.mvtByModule[mid] ?? curStation.mvt ?? 0.25);
    const vbtEval = vbtOpen ? evaluateVbtProfile(curAth.vbtSetsByModule[mid] || [], { mvt: mvtVal, bodyWeightKg: bw }) : null;

    html += `
      <div class="flex-between mb-8" style="gap:8px;flex-wrap:wrap;">
        <div>
          <strong style="font-size:14.5px;color:#0f172a;">🏋️ Submaksimal RM-test (1–10RM · bedste sæt tæller)</strong>
          ${base?.e1rm ? `<span class="badge badge-neutral" style="margin-left:6px;">Før-test (${esc(base.roundLabel)}): <strong>${fmtDa(base.e1rm, 1)} kg e1RM</strong></span>` : ""}
        </div>
        <div class="btn-group">
          ${curStation.supportsVbtToggle ? `
            <button type="button" class="btn ${vbtOpen ? "btn-primary" : "btn-secondary"} btn-sm ipad-toggle-vbt-btn" data-modid="${esc(mid)}">
              ⚡ ${vbtOpen ? "OneRep VBT aktiv" : "Slå OneRep VBT til"}
            </button>
          ` : ""}
          ${!isLocked ? `<button type="button" class="btn btn-secondary btn-sm ipad-add-rm-set-btn" data-modid="${esc(mid)}">+ Ekstra sæt</button>` : ""}
        </div>
      </div>

      <div class="ipad-sets-grid">
        ${rmEval.evaluatedSets.map((s, sIdx) => {
          const isBest = rmEval.bestSet && rmEval.bestSet.index === sIdx;
          return `
            <div class="ipad-set-tile ${isBest ? "is-best-set" : ""}" data-rm-tile-idx="${sIdx}">
              <div class="flex-between mb-6">
                <span class="ipad-tile-lbl" style="color:${isBest ? "#047857" : "#475569"};">SÆT #${sIdx + 1} ${isBest ? "★ TOPSÆT" : ""}</span>
                <span class="mono ipad-set-e1rm-chip" data-rm-chip-idx="${sIdx}" style="font-size:12px;font-weight:800;color:#0f172a;">
                  ${s.e1rm !== null ? `e1RM: ${fmtDa(s.e1rm, 1)} kg` : ""}
                </span>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <div>
                  <label class="ipad-sub-lbl">Vægt (kg)</label>
                  <input type="number" step="0.5" inputmode="decimal" class="ipad-touch-inp ipad-rm-w-inp" data-modid="${esc(mid)}" data-sidx="${sIdx}" value="${esc(s.weightKg)}" placeholder="kg" ${isLocked ? "disabled" : ""} />
                </div>
                <div>
                  <label class="ipad-sub-lbl">Reps (1–10)</label>
                  <input type="number" step="1" inputmode="numeric" class="ipad-touch-inp ipad-rm-r-inp" data-modid="${esc(mid)}" data-sidx="${sIdx}" value="${esc(s.reps)}" placeholder="reps" ${isLocked ? "disabled" : ""} />
                </div>
              </div>
            </div>
          `;
        }).join("")}
      </div>

      <div id="ipadRmRewardSlot">
        ${rmEval.bestE1rm !== null ? renderRmRewardBoxHtml({ rmEval, rmFormula, base, bw }) : ""}
      </div>

      ${vbtOpen ? `
        <div class="ipad-vbt-panel mt-14">
          <div class="flex-between mb-10" style="gap:8px;flex-wrap:wrap;">
            <div>
              <strong style="font-size:14.5px;color:#0f172a;">⚡ OneRep VBT Load-Velocity Profil (3–6 stigende sæt)</strong>
              <div class="help-text">Tast Vægt (kg) og Mean Velocity (m/s) fra OneRep-sensoren. Markér evt. et sløjt sæt med 🚫.</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <label style="font-size:12px;font-weight:800;color:#0f172a;">MVT (m/s):
                <input type="number" step="0.01" inputmode="decimal" class="ipad-touch-inp ipad-vbt-mvt-inp" data-modid="${esc(mid)}" value="${esc(mvtVal)}" style="width:82px;height:38px;font-size:14px;display:inline-block;margin-left:4px;" ${isLocked ? "disabled" : ""} />
              </label>
              ${!isLocked ? `<button type="button" class="btn btn-secondary btn-sm ipad-add-vbt-set-btn" data-modid="${esc(mid)}">+ VBT-sæt</button>` : ""}
            </div>
          </div>

          <div class="ipad-sets-grid">
            ${(curAth.vbtSetsByModule[mid] || []).map((vs, vIdx) => `
              <div class="ipad-set-tile ${vs.excluded ? "is-excluded-set" : ""}">
                <div class="flex-between mb-6">
                  <span class="ipad-tile-lbl">VBT-SÆT #${vIdx + 1}</span>
                  ${!isLocked ? `
                    <button type="button" class="btn btn-ghost btn-xs ipad-vbt-exc-btn" data-modid="${esc(mid)}" data-vidx="${vIdx}">
                      ${vs.excluded ? "↩ Medtag" : "🚫 Fejl-sæt"}
                    </button>
                  ` : ""}
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                  <div>
                    <label class="ipad-sub-lbl">Vægt (kg)</label>
                    <input type="number" step="0.5" inputmode="decimal" class="ipad-touch-inp ipad-vbt-w-inp" data-modid="${esc(mid)}" data-vidx="${vIdx}" value="${esc(vs.weightKg ?? "")}" placeholder="kg" ${isLocked ? "disabled" : ""} />
                  </div>
                  <div>
                    <label class="ipad-sub-lbl">Hastighed (m/s)</label>
                    <input type="number" step="0.01" inputmode="decimal" class="ipad-touch-inp ipad-vbt-v-inp" data-modid="${esc(mid)}" data-vidx="${vIdx}" value="${esc(vs.velocityMs ?? "")}" placeholder="fx 0,68" ${isLocked ? "disabled" : ""} />
                  </div>
                </div>
              </div>
            `).join("")}
          </div>

          <div id="ipadVbtRewardSlot">
            ${renderVbtRewardBoxHtml({ vbtEval, base })}
          </div>
        </div>
      ` : ""}
    `;
    return html;
  }

  // 2) KROPSVÆGTS- & WEIGHTED REPS (PULL-UPS, PUSH-UPS, DIPS)
  if (curStation.engineType === "bodyweight_rm") {
    const m = curAth.metrics;
    const bwEval = evaluateBodyweightExercise({
      bodyWeightKg: bw,
      maxBwReps: m[`${mid}_max_reps`],
      extraKg: m[`${mid}_extra_kg`],
      weightedReps: m[`${mid}_weighted_reps`],
      formula: rmFormula
    });
    return `
      ${!bw ? `<div class="lac-baseline-notice warn mb-10">⚠️ Indtast udøverens <strong>kropsvægt (kg)</strong> for at beregne Total e1RM (KV + ekstra kg) og relativ styrke.</div>` : ""}
      <div class="ipad-bio-grid">
        <div class="ipad-set-tile">
          <label class="ipad-tile-lbl">🤸 MAX GENTAGELSER (KUN KV)</label>
          <input type="number" step="1" inputmode="numeric" class="ipad-touch-inp ipad-bw-metric-inp" data-modid="${esc(mid)}" data-fkey="${esc(mid)}_max_reps" value="${esc(m[`${mid}_max_reps`] ?? "")}" placeholder="f.eks. 12" ${isLocked ? "disabled" : ""} />
          <div class="help-text mt-4">Uden ekstra belastning</div>
        </div>
        <div class="ipad-set-tile">
          <label class="ipad-tile-lbl">🏋️ WEIGHTED: EKSTRA VÆGT (KG)</label>
          <input type="number" step="0.5" inputmode="decimal" class="ipad-touch-inp ipad-bw-metric-inp" data-modid="${esc(mid)}" data-fkey="${esc(mid)}_extra_kg" value="${esc(m[`${mid}_extra_kg`] ?? "")}" placeholder="f.eks. 15" ${isLocked ? "disabled" : ""} />
          <div class="help-text mt-4">Bælte / vest i kg</div>
        </div>
        <div class="ipad-set-tile">
          <label class="ipad-tile-lbl">🔢 WEIGHTED: REPS</label>
          <input type="number" step="1" inputmode="numeric" class="ipad-touch-inp ipad-bw-metric-inp" data-modid="${esc(mid)}" data-fkey="${esc(mid)}_weighted_reps" value="${esc(m[`${mid}_weighted_reps`] ?? "")}" placeholder="f.eks. 5" ${isLocked ? "disabled" : ""} />
          <div class="help-text mt-4">Gentagelser med ekstra vægt</div>
        </div>
      </div>
      <div id="ipadBwRewardSlot">
        ${renderBwRewardBoxHtml({ bwEval, base })}
      </div>
    `;
  }

  // 3) HÅNDDYNAMOMETER HØJRE & VENSTRE
  if (curStation.engineType === "dynamometer_lr") {
    const rKey = `${mid}_right_kg`;
    const lKey = `${mid}_left_kg`;
    if (!Array.isArray(curAth.scalarTrials[rKey]) || !curAth.scalarTrials[rKey].length) {
      curAth.scalarTrials[rKey] = ["", "", ""];
    }
    if (!Array.isArray(curAth.scalarTrials[lKey]) || !curAth.scalarTrials[lKey].length) {
      curAth.scalarTrials[lKey] = ["", "", ""];
    }
    const dynEval = evaluateHandDynamometer({
      rightTrials: curAth.scalarTrials[rKey],
      leftTrials: curAth.scalarTrials[lKey],
      bodyWeightKg: bw
    });
    return `
      <div class="grid-2col">
        ${[
          { label: "✊ HØJRE HÅND (KG)", key: rKey, best: dynEval.bestRight },
          { label: "✊ VENSTRE HÅND (KG)", key: lKey, best: dynEval.bestLeft }
        ].map((side) => `
          <div class="ipad-set-tile">
            <div class="flex-between mb-8">
              <span class="ipad-tile-lbl">${side.label}</span>
              ${side.best !== null ? `<span class="badge badge-success">★ Bedst: ${fmtDa(side.best, 1)} kg</span>` : `<span class="help-text">2–3 forsøg</span>`}
            </div>
            <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;">
              ${curAth.scalarTrials[side.key].map((tv, tIdx) => `
                <div>
                  <label class="ipad-sub-lbl">Forsøg #${tIdx + 1}</label>
                  <input type="number" step="0.1" inputmode="decimal" class="ipad-touch-inp ipad-dyn-inp" data-modid="${esc(mid)}" data-fkey="${esc(side.key)}" data-tidx="${tIdx}" value="${esc(tv ?? "")}" placeholder="kg" ${isLocked ? "disabled" : ""} />
                </div>
              `).join("")}
            </div>
          </div>
        `).join("")}
      </div>
      <div id="ipadDynRewardSlot">
        ${renderDynRewardBoxHtml({ dynEval, base })}
      </div>
    `;
  }

  return `<p class="help-text">Ukendt øvelsestype.</p>`;
}

function renderRmRewardBoxHtml({ rmEval, rmFormula, base, bw }) {
  if (!rmEval || rmEval.bestE1rm === null) return "";
  return `
    <div class="athlete-reward-box mt-12">
      <div class="flex-between" style="gap:10px;flex-wrap:wrap;">
        <div>
          <div class="reward-kicker">🏆 ESTIMERET MAX (${rmFormula === "brzycki" ? "BRZYCKI" : "EPLEY"})</div>
          <div class="reward-big-val">
            ${fmtDa(rmEval.bestE1rm, 1)} kg
            <span class="reward-sub">e1RM (${fmtDa(rmEval.bestSet.weightKg, 1)} kg × ${rmEval.bestSet.reps})</span>
          </div>
        </div>
        ${rmEval.relStrength !== null
          ? `<div class="reward-rel-pill">Relativ styrke: <strong>${fmtDa(rmEval.relStrength, 2)} × KV</strong></div>`
          : (!bw ? `<span class="badge badge-warning">Tast kropsvægt for × KV</span>` : "")}
      </div>
      ${renderDeltaBannerHtml(rmEval.bestE1rm, base?.e1rm, "kg", "e1RM", base?.roundLabel)}
      <div style="font-size:10.5px;font-weight:800;color:#334155;margin:10px 0 5px;letter-spacing:0.03em;">TRÆNINGSZONER (% AF e1RM):</div>
      <div class="zone-strip-grid">
        ${rmEval.trainingZones.map((z) => `
          <div class="zone-mini-tile">
            <div class="zm-pct">${z.pct} %</div>
            <div class="zm-kg">${fmtDa(z.loadKg, 1)} kg</div>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function renderVbtRewardBoxHtml({ vbtEval, base }) {
  if (!vbtEval) return "";
  if (!vbtEval.isValidProfile) {
    return `<div class="help-text mt-10">${esc(vbtEval.warningText || vbtEval.reason || "")}</div>`;
  }
  return `
    <div class="athlete-reward-box mt-12">
      <div class="flex-between" style="gap:10px;flex-wrap:wrap;">
        <div>
          <div class="reward-kicker">⚡ ONEREP VBT LOAD-VELOCITY PROFIL</div>
          <div class="reward-big-val">
            ${fmtDa(vbtEval.e1rmVbt, 1)} kg
            <span class="reward-sub">VBT e1RM @ MVT ${fmtDa(vbtEval.mvt, 2)} m/s</span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="badge ${vbtEval.qualityTier === "green" ? "badge-success" : vbtEval.qualityTier === "yellow" ? "badge-warning" : "badge-error"}" style="font-size:12.5px;">
            ${esc(vbtEval.qualityBadge)}
          </span>
          ${vbtEval.relE1rmVbt !== null ? `<div class="reward-rel-pill">Relativ: <strong>${fmtDa(vbtEval.relE1rmVbt, 2)} × KV</strong></div>` : ""}
        </div>
      </div>
      ${vbtEval.warningText ? `<div class="lac-baseline-notice warn mt-8">${esc(vbtEval.warningText)}</div>` : ""}
      ${renderDeltaBannerHtml(vbtEval.e1rmVbt, base?.vbtE1rm ?? base?.e1rm, "kg", "VBT e1RM", base?.roundLabel)}
      <div class="mt-10" style="background:#ffffff;border:1px solid #cbd5e1;border-radius:10px;padding:8px;">
        ${renderLoadVelocitySvg(vbtEval, { compareVbtResult: base?.vbtSnapshot || null, width: 480, height: 215, lightPrintMode: true })}
      </div>
      <div class="derived-kpi-row mt-8">
        <span class="derived-kpi-chip">Load @ 0,75 m/s: <strong>${fmtDa(vbtEval.loadAt075, 1)} kg</strong>${base?.load075 ? ` (Før: ${fmtDa(base.load075, 1)})` : ""}</span>
        <span class="derived-kpi-chip">Load @ 0,50 m/s: <strong>${fmtDa(vbtEval.loadAt050, 1)} kg</strong>${base?.load050 ? ` (Før: ${fmtDa(base.load050, 1)})` : ""}</span>
        <span class="derived-kpi-chip">L0: <strong>${fmtDa(vbtEval.l0, 1)} kg</strong> · V0: <strong>${fmtDa(vbtEval.v0, 2)} m/s</strong></span>
      </div>
    </div>
  `;
}

function renderBwRewardBoxHtml({ bwEval, base }) {
  if (!bwEval || (bwEval.maxBwReps === null && bwEval.totalE1rm === null)) return "";
  return `
    <div class="athlete-reward-box mt-12">
      <div class="flex-between" style="gap:10px;flex-wrap:wrap;">
        <div>
          <div class="reward-kicker">🤸 KROPSVÆGT &amp; WEIGHTED PROFIL</div>
          <div class="reward-big-val">
            ${bwEval.totalE1rm !== null ? `${fmtDa(bwEval.totalE1rm, 1)} kg Total e1RM` : `${bwEval.maxBwReps} gentagelser`}
            ${bwEval.netExtraE1rm !== null ? `<span class="reward-sub">(${bwEval.netExtraE1rm >= 0 ? "+" : ""}${fmtDa(bwEval.netExtraE1rm, 1)} kg netto over KV)</span>` : ""}
          </div>
        </div>
        ${bwEval.relStrength !== null ? `<div class="reward-rel-pill">Relativ styrke: <strong>${fmtDa(bwEval.relStrength, 2)} × KV</strong></div>` : ""}
      </div>
      ${bwEval.totalE1rm !== null
        ? renderDeltaBannerHtml(bwEval.totalE1rm, base?.totalE1rm, "kg", "Total e1RM", base?.roundLabel)
        : renderDeltaBannerHtml(bwEval.maxBwReps, base?.maxReps, "reps", "Max reps", base?.roundLabel)}
    </div>
  `;
}

function renderDynRewardBoxHtml({ dynEval, base }) {
  if (!dynEval || dynEval.avgKg === null) return "";
  return `
    <div class="athlete-reward-box mt-12">
      <div class="flex-between" style="gap:10px;flex-wrap:wrap;">
        <div>
          <div class="reward-kicker">✊ HÅNDDYNAMOMETER GREBSSTYRKE</div>
          <div class="reward-big-val">
            ${fmtDa(dynEval.avgKg, 1)} kg
            <span class="reward-sub">Gns. (H: ${fmtDa(dynEval.bestRight, 1)} kg · V: ${fmtDa(dynEval.bestLeft, 1)} kg · Total: ${fmtDa(dynEval.totalKg, 1)} kg)</span>
          </div>
        </div>
        ${dynEval.relGrip !== null ? `<div class="reward-rel-pill">Relativ: <strong>${fmtDa(dynEval.relGrip, 2)} kg/KV</strong></div>` : ""}
      </div>
      ${dynEval.asymPct !== null ? `
        <div class="help-text mt-6" style="font-weight:700;color:${dynEval.asymPct >= 15 ? "#b45309" : "#334155"};">
          H/V-asymmetri: <strong>${fmtDa(dynEval.asymPct, 1)} %</strong> (${esc(dynEval.dominantHand)})
        </div>
      ` : ""}
      ${renderDeltaBannerHtml(dynEval.avgKg, base?.avgKg, "kg", "Grebsstyrke (Gns.)", base?.roundLabel)}
    </div>
  `;
}

// ==================== CLIENT ENTRYPOINT (STATIONS-IPAD & ATLET MOBIL) ====================
export async function initIpadHelperMode() {
  const params = parseIpadHash();
  if (!params) return false;

  document.documentElement.classList.add("is-ipad-mode");
  const shell = document.createElement("div");
  shell.className = "ipad-helper-shell";
  shell.innerHTML = `
    <div class="ipad-container" id="ipadRootBox">
      <div class="card" style="max-width:480px;margin:32px auto;">
        <div class="card-body" style="padding:22px;text-align:center;">
          <strong>🏋️ Forbinder til Styrke &amp; VBT Lab...</strong>
          <div class="help-text mt-6">Henter dagens øvelser og deltagerliste live.</div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(shell);
  const root = shell.querySelector("#ipadRootBox");

  let wakeLock = null, wakeOn = false;
  const requestWake = async () => {
    try {
      if ("wakeLock" in navigator) {
        wakeLock = await navigator.wakeLock.request("screen");
        wakeOn = true;
        wakeLock.addEventListener("release", () => { wakeOn = false; });
      }
    } catch {}
  };
  requestWake();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") requestWake(); });

  const { sdk, db, isOffline, errorMessage } = await getFirestoreForLiveCapture({
    apiKey: params.apiKey,
    projectId: params.projectId,
    appId: params.appId || undefined
  });

  if (!sdk || !db) {
    let hasLocalBackup = false;
    try {
      const allB = JSON.parse(localStorage.getItem(IPAD_BACKUPS_KEY) || "{}");
      hasLocalBackup = Boolean(allB?.[params.sessionId]?.data);
    } catch {}
    root.innerHTML = `
      <div class="card" style="max-width:540px;margin:24px auto;">
        <div class="card-body" style="padding:20px;">
          <h2 style="margin:0 0 8px;">${isOffline ? "📴 Enheden er offline" : "⚠️ Kunne ikke forbinde til QR-sessionen"}</h2>
          <p class="help-text" style="font-size:13.5px;line-height:1.5;margin-bottom:14px;">
            ${isOffline
              ? "Live indtastning kræver internetforbindelse. Tjek Wi-Fi eller mobildata og tryk <strong>Prøv igen</strong>."
              : esc(errorMessage || "Kunne ikke oprette forbindelse til Firestore. Tjek at sikkerhedsreglerne tillader styrke_live_captures.")}
          </p>
          ${hasLocalBackup ? `<div class="lac-baseline-notice info mb-12">✓ Dine seneste indtastninger fra denne session ligger gemt i enhedens lokale backup.</div>` : ""}
          <button type="button" class="btn btn-primary btn-sm" onclick="window.location.reload()">🔄 Prøv igen</button>
        </div>
      </div>
    `;
    return true;
  }

  const docRef = sdk.doc(db, LIVE_COLLECTION, params.sessionId);
  let sessionDoc = null;
  let localStationId = params.view === "poster" ? "__qr_poster" : null;
  let selectedAthId = null;
  let spotlightQrAthId = null; // Stor enkelt-atlet QR på Hold-iPad'en til lynhurtig scanning
  let posterSearchQuery = "";
  let athSearchFilter = "";

  const buildPersonalAthleteQrUrl = (athleteId) => {
    const rawBase = (sessionDoc?.publicBaseUrl || (window.location.origin + window.location.pathname)).replace(/#.*$/, "");
    return `${rawBase}#ipad=${encodeURIComponent(params.sessionId)}&role=athlete&ath=${encodeURIComponent(athleteId)}&p=${encodeURIComponent(params.projectId)}&k=${encodeURIComponent(params.apiKey)}`;
  };
  const vbtOpenSet = new Set();
  let pendingFieldPatch = {};
  let pushTimer = null;
  let syncState = "online";

  const saveLocalIpadBackup = () => {
    try {
      const all = JSON.parse(localStorage.getItem(IPAD_BACKUPS_KEY) || "{}");
      all[params.sessionId] = { savedAt: Date.now(), data: sessionDoc };
      localStorage.setItem(IPAD_BACKUPS_KEY, JSON.stringify(all));
    } catch {}
  };

  const updateBadgeOnly = () => {
    const b = root.querySelector("#ipadLiveSyncPill");
    if (!b) return;
    b.className = `ipad-sync-icon-badge ${syncState === "online" ? "st-online" : syncState === "syncing" ? "st-syncing" : "st-offline"}`;
    b.innerHTML = `<span class="sync-dot"></span><span>${syncState === "online" ? "Live synkroniseret" : syncState === "syncing" ? "Gemmer..." : "Offline (lokal backup)"}</span>`;
  };

  const queuePatch = (dotPath, val, immediate = false) => {
    if (!sessionDoc || sessionDoc.status === "locked") return;
    if (params.role === "athlete") {
      if (sessionDoc.athleteAccessEnabled === false) return;
      const targetAid = params.athleteId || selectedAthId;
      if (targetAid && sessionDoc.disabledAthletes?.[targetAid]) return;
    }
    pendingFieldPatch[dotPath] = val;
    pendingFieldPatch.updatedAt = Date.now();
    pendingFieldPatch.updatedBy = "ipad";
    saveLocalIpadBackup();
    syncState = "syncing";
    updateBadgeOnly();

    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(async () => {
      const patchToSend = { ...pendingFieldPatch };
      pendingFieldPatch = {};
      try {
        if (typeof sdk.updateDoc === "function") {
          await sdk.updateDoc(docRef, JSON.parse(JSON.stringify(patchToSend)));
        } else {
          await sdk.setDoc(docRef, JSON.parse(JSON.stringify(sessionDoc)), { merge: true });
        }
        syncState = "online";
      } catch {
        syncState = "offline";
      }
      updateBadgeOnly();
    }, immediate ? 25 : 220);
  };

  // Wire all exercise inputs inside `root` without losing focus while typing!
  const wireExerciseInputs = ({ curAth, curStation, rmFormula, isLocked, onStructuralChange }) => {
    if (!curAth || !curStation || isLocked) return;
    const aid = curAth.athleteId;
    const mid = curStation.id;
    const getBw = () => Number(String(curAth.weightKg ?? "").replace(",", ".")) || 0;
    const base = curAth.baselineByMod?.[mid] || null;

    // Bio controls
    const consentBtn = root.querySelector("#ipadToggleConsentBtn");
    if (consentBtn) {
      consentBtn.onclick = () => {
        curAth.consentAccepted = !curAth.consentAccepted;
        queuePatch(`athletesMap.${aid}.consentAccepted`, curAth.consentAccepted, true);
        onStructuralChange();
      };
    }
    const wInp = root.querySelector("#ipadWeightInp");
    if (wInp) {
      wInp.onchange = () => {
        curAth.weightKg = parseNumOrEmpty(wInp.value);
        queuePatch(`athletesMap.${aid}.weightKg`, curAth.weightKg, true);
        onStructuralChange();
      };
    }
    const hInp = root.querySelector("#ipadHeightInp");
    if (hInp) {
      hInp.onchange = () => {
        curAth.heightCm = parseNumOrEmpty(hInp.value);
        queuePatch(`athletesMap.${aid}.heightCm`, curAth.heightCm, true);
      };
    }
    const dInp = root.querySelector("#ipadDobInp");
    if (dInp) {
      dInp.onchange = () => {
        curAth.dob = dInp.value;
        queuePatch(`athletesMap.${aid}.dob`, curAth.dob, true);
      };
    }

    // Toggle VBT panel & add set buttons
    root.querySelectorAll(".ipad-toggle-vbt-btn").forEach((btn) => {
      btn.onclick = () => {
        const vk = `${aid}::${btn.dataset.modid}`;
        if (vbtOpenSet.has(vk)) vbtOpenSet.delete(vk);
        else vbtOpenSet.add(vk);
        onStructuralChange();
      };
    });
    root.querySelectorAll(".ipad-add-rm-set-btn").forEach((btn) => {
      btn.onclick = () => {
        const m = btn.dataset.modid;
        curAth.rmSetsByModule[m] = curAth.rmSetsByModule[m] || [];
        curAth.rmSetsByModule[m].push({ weightKg: "", reps: "", excluded: false });
        onStructuralChange();
      };
    });
    root.querySelectorAll(".ipad-add-vbt-set-btn").forEach((btn) => {
      btn.onclick = () => {
        const m = btn.dataset.modid;
        curAth.vbtSetsByModule[m] = curAth.vbtSetsByModule[m] || [];
        curAth.vbtSetsByModule[m].push({ weightKg: "", velocityMs: "", excluded: false });
        onStructuralChange();
      };
    });

    // Live RM evaluation + surgical DOM update (preserves focus across inputs!)
    const syncRmLive = (immediate = false) => {
      const bw = getBw();
      const rmEval = evaluateRmSets(curAth.rmSetsByModule[mid] || [], { bodyWeightKg: bw, formula: rmFormula });
      curAth.metrics = curAth.metrics || {};
      if (rmEval.bestSet) {
        curAth.metrics[`${mid}_top_weight`] = rmEval.bestSet.weightKg;
        curAth.metrics[`${mid}_top_reps`] = rmEval.bestSet.reps;
        queuePatch(`athletesMap.${aid}.metrics.${mid}_top_weight`, rmEval.bestSet.weightKg);
        queuePatch(`athletesMap.${aid}.metrics.${mid}_top_reps`, rmEval.bestSet.reps);
      }
      if (rmEval.bestE1rm !== null) {
        curAth.metrics[`${mid}_e1rm`] = rmEval.bestE1rm;
        queuePatch(`athletesMap.${aid}.metrics.${mid}_e1rm`, rmEval.bestE1rm);
        if (rmEval.relStrength !== null) {
          curAth.metrics[`${mid}_rel_e1rm`] = rmEval.relStrength;
          queuePatch(`athletesMap.${aid}.metrics.${mid}_rel_e1rm`, rmEval.relStrength);
        }
      }
      queuePatch(`athletesMap.${aid}.rmSetsByModule.${mid}`, curAth.rmSetsByModule[mid], immediate);

      // Update per-set e1RM chips, best-set highlight & reward box in-place
      rmEval.evaluatedSets.forEach((s, idx) => {
        const isBest = Boolean(rmEval.bestSet && rmEval.bestSet.index === idx);
        const tile = root.querySelector(`[data-rm-tile-idx="${idx}"]`);
        if (tile) tile.classList.toggle("is-best-set", isBest);
        const chip = root.querySelector(`[data-rm-chip-idx="${idx}"]`);
        if (chip) chip.textContent = s.e1rm !== null ? `e1RM: ${fmtDa(s.e1rm, 1)} kg` : "";
      });
      const slot = root.querySelector("#ipadRmRewardSlot");
      if (slot) {
        slot.innerHTML = rmEval.bestE1rm !== null ? renderRmRewardBoxHtml({ rmEval, rmFormula, base, bw }) : "";
      }
      updateRosterPreviewInPlace(aid);
    };

    root.querySelectorAll(".ipad-rm-w-inp").forEach((inp) => {
      const apply = (imm) => {
        const idx = Number(inp.dataset.sidx) || 0;
        curAth.rmSetsByModule[mid][idx].weightKg = parseNumOrEmpty(inp.value);
        syncRmLive(imm);
      };
      inp.oninput = () => apply(false);
      inp.onchange = () => apply(true);
    });
    root.querySelectorAll(".ipad-rm-r-inp").forEach((inp) => {
      const apply = (imm) => {
        const idx = Number(inp.dataset.sidx) || 0;
        curAth.rmSetsByModule[mid][idx].reps = parseNumOrEmpty(inp.value);
        syncRmLive(imm);
      };
      inp.oninput = () => apply(false);
      inp.onchange = () => apply(true);
    });

    // Live VBT evaluation + surgical DOM update
    const syncVbtLive = (immediate = false) => {
      const bw = getBw();
      const mvtVal = Number(curAth.mvtByModule[mid] ?? curStation.mvt ?? 0.25);
      const vbtEval = evaluateVbtProfile(curAth.vbtSetsByModule[mid] || [], { mvt: mvtVal, bodyWeightKg: bw });
      curAth.metrics = curAth.metrics || {};
      if (vbtEval.isValidProfile && vbtEval.e1rmVbt !== null) {
        curAth.metrics[`${mid}_vbt_e1rm`] = vbtEval.e1rmVbt;
        curAth.metrics[`${mid}_vbt_r2`] = vbtEval.r2;
        curAth.metrics[`${mid}_vbt_l0`] = vbtEval.l0;
        curAth.metrics[`${mid}_vbt_v0`] = vbtEval.v0;
        queuePatch(`athletesMap.${aid}.metrics.${mid}_vbt_e1rm`, vbtEval.e1rmVbt);
        queuePatch(`athletesMap.${aid}.metrics.${mid}_vbt_r2`, vbtEval.r2);
        if (vbtEval.loadAt075 !== null) {
          curAth.metrics[`${mid}_vbt_load_075`] = vbtEval.loadAt075;
          queuePatch(`athletesMap.${aid}.metrics.${mid}_vbt_load_075`, vbtEval.loadAt075);
        }
        if (vbtEval.loadAt050 !== null) {
          curAth.metrics[`${mid}_vbt_load_050`] = vbtEval.loadAt050;
          queuePatch(`athletesMap.${aid}.metrics.${mid}_vbt_load_050`, vbtEval.loadAt050);
        }
      }
      queuePatch(`athletesMap.${aid}.vbtSetsByModule.${mid}`, curAth.vbtSetsByModule[mid], immediate);
      const slot = root.querySelector("#ipadVbtRewardSlot");
      if (slot) slot.innerHTML = renderVbtRewardBoxHtml({ vbtEval, base });
      updateRosterPreviewInPlace(aid);
    };

    root.querySelectorAll(".ipad-vbt-mvt-inp").forEach((inp) => {
      inp.onchange = () => {
        const v = Number(String(inp.value).replace(",", ".")) || curStation.mvt || 0.25;
        curAth.mvtByModule[mid] = v;
        queuePatch(`athletesMap.${aid}.mvtByModule.${mid}`, v);
        syncVbtLive(true);
      };
    });
    root.querySelectorAll(".ipad-vbt-w-inp").forEach((inp) => {
      const apply = (imm) => {
        const idx = Number(inp.dataset.vidx) || 0;
        curAth.vbtSetsByModule[mid][idx].weightKg = parseNumOrEmpty(inp.value);
        syncVbtLive(imm);
      };
      inp.oninput = () => apply(false);
      inp.onchange = () => apply(true);
    });
    root.querySelectorAll(".ipad-vbt-v-inp").forEach((inp) => {
      const apply = (imm) => {
        const idx = Number(inp.dataset.vidx) || 0;
        curAth.vbtSetsByModule[mid][idx].velocityMs = parseNumOrEmpty(inp.value);
        syncVbtLive(imm);
      };
      inp.oninput = () => apply(false);
      inp.onchange = () => apply(true);
    });
    root.querySelectorAll(".ipad-vbt-exc-btn").forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.vidx) || 0;
        curAth.vbtSetsByModule[mid][idx].excluded = !curAth.vbtSetsByModule[mid][idx].excluded;
        syncVbtLive(true);
        onStructuralChange();
      };
    });

    // Bodyweight / Weighted RM inputs
    root.querySelectorAll(".ipad-bw-metric-inp").forEach((inp) => {
      const apply = (imm) => {
        const fk = inp.dataset.fkey;
        const val = parseNumOrEmpty(inp.value);
        curAth.metrics[fk] = val;
        queuePatch(`athletesMap.${aid}.metrics.${fk}`, val, imm);
        const bwEval = evaluateBodyweightExercise({
          bodyWeightKg: getBw(),
          maxBwReps: curAth.metrics[`${mid}_max_reps`],
          extraKg: curAth.metrics[`${mid}_extra_kg`],
          weightedReps: curAth.metrics[`${mid}_weighted_reps`],
          formula: rmFormula
        });
        if (bwEval.totalE1rm !== null) {
          curAth.metrics[`${mid}_total_e1rm`] = bwEval.totalE1rm;
          queuePatch(`athletesMap.${aid}.metrics.${mid}_total_e1rm`, bwEval.totalE1rm);
        }
        const slot = root.querySelector("#ipadBwRewardSlot");
        if (slot) slot.innerHTML = renderBwRewardBoxHtml({ bwEval, base });
        updateRosterPreviewInPlace(aid);
      };
      inp.oninput = () => apply(false);
      inp.onchange = () => apply(true);
    });

    // Hand dynamometer trials
    root.querySelectorAll(".ipad-dyn-inp").forEach((inp) => {
      const apply = (imm) => {
        const fk = inp.dataset.fkey;
        const idx = Number(inp.dataset.tidx) || 0;
        curAth.scalarTrials[fk] = curAth.scalarTrials[fk] || ["", "", ""];
        curAth.scalarTrials[fk][idx] = parseNumOrEmpty(inp.value);
        const dynEval = evaluateHandDynamometer({
          rightTrials: curAth.scalarTrials[`${mid}_right_kg`] || [],
          leftTrials: curAth.scalarTrials[`${mid}_left_kg`] || [],
          bodyWeightKg: getBw()
        });
        if (dynEval.bestRight !== null) {
          curAth.metrics[`${mid}_right_kg`] = dynEval.bestRight;
          queuePatch(`athletesMap.${aid}.metrics.${mid}_right_kg`, dynEval.bestRight);
        }
        if (dynEval.bestLeft !== null) {
          curAth.metrics[`${mid}_left_kg`] = dynEval.bestLeft;
          queuePatch(`athletesMap.${aid}.metrics.${mid}_left_kg`, dynEval.bestLeft);
        }
        if (dynEval.avgKg !== null) {
          curAth.metrics[`${mid}_best_avg`] = dynEval.avgKg;
          queuePatch(`athletesMap.${aid}.metrics.${mid}_best_avg`, dynEval.avgKg);
        }
        queuePatch(`athletesMap.${aid}.scalarTrials.${fk}`, curAth.scalarTrials[fk], imm);
        const slot = root.querySelector("#ipadDynRewardSlot");
        if (slot) slot.innerHTML = renderDynRewardBoxHtml({ dynEval, base });
        updateRosterPreviewInPlace(aid);
      };
      inp.oninput = () => apply(false);
      inp.onchange = () => apply(true);
    });
  };

  const updateRosterPreviewInPlace = (aid) => {
    if (!sessionDoc) return;
    const rmFormula = sessionDoc.rmFormula || "epley";
    const stations = sessionDoc.stations || [];
    const curStation = stations.find((s) => s.id === localStationId) || stations[0];
    const athObj = sessionDoc.athletesMap?.[aid];
    if (!athObj || !curStation) return;
    const btn = root.querySelector(`[data-athpick="${aid}"]`);
    if (btn) {
      const done = isAthleteCompletedOnStation(athObj, curStation, rmFormula);
      btn.classList.toggle("is-done", done);
      const valSpan = btn.querySelector(".ipad-ath-val");
      if (valSpan) valSpan.textContent = getAthleteStationPreviewBadge(athObj, curStation, rmFormula);
    }
  };

  // ==================== MAIN RENDERER (STATIONS-IPAD + QR-POSTER VS. ATLET MOBIL) ====================
  const renderIpadUi = () => {
    if (!sessionDoc) {
      root.innerHTML = `
        <div class="card" style="max-width:520px;margin:32px auto;">
          <div class="card-body" style="text-align:center;padding:28px;">
            <h2>🔒 QR-sessionen er lukket eller udløbet</h2>
            <p class="help-text">Forbindelsen er lukket centralt af træneren, eller de 4 timer er udløbet. Alle dine indtastede sæt er gemt.</p>
          </div>
        </div>
      `;
      return;
    }

    const isAthleteMobile = params.role === "athlete";
    const rmFormula = sessionDoc.rmFormula || "epley";
    const isLocked = sessionDoc.status === "locked";
    const athleteAccessEnabled = sessionDoc.athleteAccessEnabled !== false;
    const disabledAthletes = sessionDoc.disabledAthletes || {};
    const stations = sessionDoc.stations || [];
    const order = sessionDoc.athleteOrder || Object.keys(sessionDoc.athletesMap || {});
    const roster = order.map((id) => sessionDoc.athletesMap?.[id]).filter(Boolean);

    // ==================== FLOW B: 🤳 ATLET MOBIL SELF-SERVICE (EGEN TELEFON) ====================
    if (isAthleteMobile) {
      // 1) Central adgangs-spærring fra trænerens PC eller Hold-iPad
      if (!athleteAccessEnabled || isLocked) {
        root.innerHTML = `
          <div class="ipad-mobile-wrap">
            <div class="card" style="max-width:480px;margin:36px auto;border:1.5px solid #fca5a5;">
              <div class="card-body" style="text-align:center;padding:28px 22px;">
                <div style="font-size:38px;margin-bottom:8px;">🔒</div>
                <h2 style="margin:0 0 8px;">Atlet-adgang er lukket</h2>
                <p class="help-text" style="font-size:13.5px;line-height:1.5;">
                  Træneren har lukket for mobil-indtastning på <strong>${esc(sessionDoc.title || "denne testrunde")}</strong>.
                  Dine allerede indtastede sæt er gemt i databasen — skærmen åbner automatisk igen, hvis træneren genåbner adgangen.
                </p>
              </div>
            </div>
          </div>
        `;
        return;
      }

      const lockedToSpecificAthId = params.athleteId && roster.some((r) => r.athleteId === params.athleteId)
        ? params.athleteId
        : "";
      const storageSelfKey = `styrke_vbt_lab_self_ath_${params.sessionId}`;

      if (lockedToSpecificAthId) {
        selectedAthId = lockedToSpecificAthId;
      } else if (roster.length === 1) {
        selectedAthId = roster[0].athleteId;
      } else if (!selectedAthId) {
        try {
          const savedSelf = sessionStorage.getItem(storageSelfKey);
          if (savedSelf && roster.some((r) => r.athleteId === savedSelf)) selectedAthId = savedSelf;
        } catch {}
      }
      const curAth = roster.find((r) => r.athleteId === selectedAthId) || null;

      // Tjek om netop denne enkelte atlet er spærret centralt
      if (curAth && disabledAthletes[curAth.athleteId]) {
        root.innerHTML = `
          <div class="ipad-mobile-wrap">
            <div class="card" style="max-width:480px;margin:36px auto;border:1.5px solid #fca5a5;">
              <div class="card-body" style="text-align:center;padding:28px 22px;">
                <div style="font-size:38px;margin-bottom:8px;">🔒</div>
                <h2 style="margin:0 0 8px;">Din QR-adgang er lukket</h2>
                <p class="help-text" style="font-size:13.5px;line-height:1.5;">
                  Træneren har låst indtastningen for <strong>${esc(curAth.name)}</strong>. Dine gemte resultater ligger sikkert på holdets testrunde.
                </p>
              </div>
            </div>
          </div>
        `;
        return;
      }

      // Step 1: Athlete picks their own name (kun ved Fælles Hold-QR uden personligt `&ath=` ID)
      if (!curAth) {
        const qLow = athSearchFilter.trim().toLowerCase();
        const shownRoster = (qLow ? roster.filter((r) => r.name.toLowerCase().includes(qLow)) : roster)
          .filter((r) => !disabledAthletes[r.athleteId]);
        root.innerHTML = `
          <div class="ipad-mobile-wrap">
            <div class="ipad-dark-banner mb-12">
              <div>
                <div style="font-size:11px;font-weight:800;color:#fbbf24;letter-spacing:0.04em;">🤳 ATLET SELF-SERVICE · STYRKE &amp; VBT LAB</div>
                <strong style="font-size:16px;color:#ffffff;">${esc(sessionDoc.title || "Testrunde")}</strong>
              </div>
              <span class="badge" style="background:rgba(255,255,255,0.12);color:#e2e8f0;">📅 ${esc(sessionDoc.roundDate)}</span>
            </div>

            <div class="card">
              <div class="card-header">
                <div>
                  <h2 style="margin:0;font-size:17px;">Vælg dit navn på holdet</h2>
                  <div class="help-text">Du åbner kun dit eget personlige testkort med live e1RM &amp; Før/Efter-feedback.</div>
                </div>
              </div>
              <div class="card-body">
                ${roster.length > 8 ? `
                  <input type="search" id="selfAthSearchInp" class="ipad-touch-inp mb-10" style="font-family:var(--font-sans);text-align:left;" value="${esc(athSearchFilter)}" placeholder="🔍 Søg dit navn..." />
                ` : ""}
                <div style="display:flex;flex-direction:column;gap:8px;">
                  ${shownRoster.map((r) => `
                    <button type="button" class="ipad-self-pick-btn" data-pickselfath="${esc(r.athleteId)}">
                      <span><strong>${esc(r.name)}</strong></span>
                      <span class="help-text" style="font-weight:700;">Åbn mit testkort →</span>
                    </button>
                  `).join("")}
                </div>
              </div>
            </div>
          </div>
        `;
        const sInp = root.querySelector("#selfAthSearchInp");
        if (sInp) {
          sInp.oninput = () => {
            athSearchFilter = sInp.value;
            clearTimeout(window._ipadSearchTimer1);
            window._ipadSearchTimer1 = setTimeout(() => renderIpadUi(), 130);
          };
        }
        root.querySelectorAll("[data-pickselfath]").forEach((b) => {
          b.onclick = () => {
            selectedAthId = b.dataset.pickselfath;
            try { sessionStorage.setItem(storageSelfKey, selectedAthId); } catch {}
            renderIpadUi();
          };
        });
        return;
      }

      // Step 2: Athlete's personal card (hvis låst via personlig QR `&ath=`, vises IKKE "Skift navn", så eleven kun har sin egen profil!)
      const exerciseStations = stations.filter((s) => !s.isBioStation);
      const effectiveStations = exerciseStations.length ? exerciseStations : stations;
      if (!localStationId || localStationId === "__qr_poster" || !effectiveStations.some((s) => s.id === localStationId)) {
        localStationId = effectiveStations[0]?.id || "__bio";
      }
      const curStation = effectiveStations.find((s) => s.id === localStationId) || effectiveStations[0];
      const doneExercises = effectiveStations.filter((st) => isAthleteCompletedOnStation(curAth, st, rmFormula)).length;
      const stationGuide = IPAD_TEST_GUIDES[curStation?.id] || null;

      root.innerHTML = `
        <div class="ipad-mobile-wrap">
          <div class="ipad-dark-banner mb-10">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <span id="ipadLiveSyncPill" class="ipad-sync-icon-badge st-online"><span class="sync-dot"></span><span>Live synkroniseret</span></span>
              <div>
                <strong style="font-size:16px;color:#ffffff;">${esc(curAth.name)}</strong>
                <span style="font-size:12px;color:#cbd5e1;margin-left:6px;">${esc(sessionDoc.roundName || "")}</span>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="badge" style="background:rgba(16,185,129,0.22);color:#6ee7b7;border:1px solid rgba(16,185,129,0.4);">
                ✓ ${doneExercises}/${effectiveStations.length} øvelser
              </span>
              ${(!lockedToSpecificAthId && roster.length > 1) ? `<button type="button" id="athSwitchNameBtn" class="btn btn-ghost btn-xs" style="color:#e2e8f0;border-color:rgba(255,255,255,0.2);">Skift navn</button>` : ""}
            </div>
          </div>

          <!-- Hurtig Kropsvægt-bjælke på mobilen -->
          <div class="card mb-10">
            <div class="card-body" style="padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="font-size:12.5px;font-weight:800;color:#0f172a;">⚖️ Dagens kropsvægt:</span>
                <input type="number" step="0.1" inputmode="decimal" id="selfQuickWeightInp" class="ipad-touch-inp" style="width:96px;height:38px;font-size:15px;" value="${esc(curAth.weightKg ?? "")}" placeholder="kg" ${isLocked ? "disabled" : ""} />
                <span class="help-text" style="font-weight:700;">kg</span>
              </div>
              <span class="help-text" style="font-size:11.5px;">Beregner automatisk <strong>Relativ styrke (× KV)</strong></span>
            </div>
          </div>

          <!-- Øvelses-faner -->
          <div class="ipad-station-tabs-bar mb-10">
            ${effectiveStations.map((st, idx) => {
              const stDone = isAthleteCompletedOnStation(curAth, st, rmFormula);
              const isAct = st.id === curStation?.id;
              return `
                <button type="button" class="ipad-station-tab ${isAct ? "active" : ""}" data-ipadstation="${esc(st.id)}">
                  <span class="ist-num">${stDone ? "✓" : idx + 1}</span>
                  <span class="ist-name">${esc(st.name)}</span>
                </button>
              `;
            }).join("")}
          </div>

          ${curStation ? `
            <div class="card">
              <div class="card-header">
                <div>
                  <h2 style="margin:0;font-size:18px;">${esc(curStation.fullName || curStation.name)}</h2>
                  <div class="help-text">${esc(curStation.subtitle || "")}</div>
                </div>
                <span class="badge badge-neutral">${esc(curStation.surfaceBadge || "")}</span>
              </div>
              ${stationGuide?.cue ? `
                <div class="ipad-test-guide-strip">
                  <span class="itg-ico">ℹ️</span>
                  <span>${esc(stationGuide.cue)}</span>
                </div>
              ` : ""}
              <div class="card-body">
                ${renderInteractiveExerciseBodyHtml({ curAth, curStation, rmFormula, isLocked, vbtOpenSet })}
              </div>
            </div>
          ` : ""}
        </div>
      `;

      const swBtn = root.querySelector("#athSwitchNameBtn");
      if (swBtn) {
        swBtn.onclick = () => {
          selectedAthId = null;
          try { sessionStorage.removeItem(storageSelfKey); } catch {}
          renderIpadUi();
        };
      }
      const qwInp = root.querySelector("#selfQuickWeightInp");
      if (qwInp) {
        qwInp.onchange = () => {
          curAth.weightKg = parseNumOrEmpty(qwInp.value);
          queuePatch(`athletesMap.${curAth.athleteId}.weightKg`, curAth.weightKg, true);
          renderIpadUi();
        };
      }
      root.querySelectorAll("[data-ipadstation]").forEach((btn) => {
        btn.onclick = () => {
          localStationId = btn.dataset.ipadstation;
          renderIpadUi();
        };
      });

      wireExerciseInputs({
        curAth,
        curStation,
        rmFormula,
        isLocked,
        onStructuralChange: () => renderIpadUi()
      });
      return;
    }

    // ==================== FLOW A: 📱 HOLD- / STATIONS-IPAD MODE (+ 🪧 ATLET QR-POSTER & STOR ENKELT-QR) ====================
    const isPosterMode = localStationId === "__qr_poster";
    if (!isPosterMode && (!localStationId || !stations.some((s) => s.id === localStationId))) {
      localStationId = sessionDoc.initialStationId || stations[0]?.id || "__bio";
    }
    const curStation = isPosterMode ? null : (stations.find((s) => s.id === localStationId) || stations[0]);

    if (!selectedAthId || !roster.some((r) => r.athleteId === selectedAthId)) {
      selectedAthId = roster[0]?.athleteId || null;
    }
    const selectedIdx = Math.max(0, roster.findIndex((r) => r.athleteId === selectedAthId));
    const curAth = roster[selectedIdx] || null;
    const exerciseOnlyStations = stations.filter((s) => !s.isBioStation);
    const doneCount = isPosterMode
      ? roster.filter((r) => exerciseOnlyStations.length ? exerciseOnlyStations.every((st) => isAthleteCompletedOnStation(r, st, rmFormula)) : false).length
      : roster.filter((r) => isAthleteCompletedOnStation(r, curStation, rmFormula)).length;
    const stationGuide = curStation ? (IPAD_TEST_GUIDES[curStation.id] || null) : null;
    const spotlightAth = spotlightQrAthId ? roster.find((r) => r.athleteId === spotlightQrAthId) : null;

    // Render Single-Athlete Spotlight QR Modal Overlay (til hurtig scanning ved Hold-iPad'en!)
    const renderSpotlightOverlayHtml = () => {
      if (!spotlightAth) return "";
      const sIdx = roster.findIndex((r) => r.athleteId === spotlightAth.athleteId);
      const personalUrl = buildPersonalAthleteQrUrl(spotlightAth.athleteId);
      const qrSvg = generateQrSvg(personalUrl, { pixelSize: 276, quietZone: 3 });
      const isAthBlocked = !athleteAccessEnabled || Boolean(disabledAthletes[spotlightAth.athleteId]);
      const doneExCnt = exerciseOnlyStations.filter((st) => isAthleteCompletedOnStation(spotlightAth, st, rmFormula)).length;
      return `
        <div class="ipad-qr-spotlight-backdrop" id="ipadSpotlightBackdrop">
          <div class="ipad-qr-spotlight-card">
            <div class="flex-between mb-10" style="gap:8px;">
              <div>
                <div style="font-size:11px;font-weight:900;color:#b45309;text-transform:uppercase;letter-spacing:0.05em;">🤳 PERSONLIG ATLET-QR</div>
                <h2 style="margin:2px 0 0;font-size:22px;color:#0f172a;">${esc(spotlightAth.name)}</h2>
                <div class="help-text">${esc(sessionDoc.roundName || "")} · ✓ ${doneExCnt}/${exerciseOnlyStations.length || stations.length} øvelser klar</div>
              </div>
              <button type="button" id="closeSpotlightQrBtn" class="btn btn-ghost btn-sm" style="font-size:18px;">✕</button>
            </div>

            ${isAthBlocked ? `
              <div class="lac-baseline-notice warn mb-10" style="text-align:center;">
                🔒 <strong>Adgangen er aktuelt spærret</strong> (${!athleteAccessEnabled ? "hele holdets atlet-adgang er lukket" : "denne atlet er spærret"}).
                Du kan åbne den med knappen herunder.
              </div>
            ` : ""}

            <div style="padding:10px;background:#f8fafc;border:1.5px solid #cbd5e1;border-radius:14px;text-align:center;opacity:${isAthBlocked ? "0.38" : "1"};">
              ${qrSvg}
              <div style="font-size:13px;font-weight:800;color:#0f172a;margin-top:8px;">
                Peg telefonens kamera mod koden — åbner kun ${esc(spotlightAth.name.split(" ")[0])}s eget testkort
              </div>
            </div>

            <div class="flex-between mt-12" style="gap:8px;flex-wrap:wrap;">
              <div class="btn-group">
                <button type="button" id="spotPrevAthBtn" class="btn btn-secondary btn-sm" ${sIdx <= 0 ? "disabled" : ""}>← Forrige atlet</button>
                <button type="button" id="spotNextAthBtn" class="btn btn-secondary btn-sm" ${sIdx >= roster.length - 1 ? "disabled" : ""}>Næste atlet →</button>
              </div>
              <div class="btn-group">
                ${!isLocked ? `
                  <button type="button" id="spotToggleSingleAthLockBtn" class="btn ${disabledAthletes[spotlightAth.athleteId] ? "btn-primary" : "btn-ghost"} btn-sm" style="font-weight:800;">
                    ${disabledAthletes[spotlightAth.athleteId] ? "🔓 Genåbn for atlet" : "🔒 Spær denne atlet"}
                  </button>
                ` : ""}
                <button type="button" id="doneSpotlightQrBtn" class="btn btn-primary btn-sm">Færdig</button>
              </div>
            </div>
          </div>
        </div>
      `;
    };

    root.innerHTML = `
      <div class="ipad-dark-banner mb-10">
        <div class="ipad-unified-left">
          <span id="ipadLiveSyncPill" class="ipad-sync-icon-badge st-online"><span class="sync-dot"></span><span>Live synkroniseret</span></span>
          <strong style="font-size:15.5px;color:#ffffff;">${esc(sessionDoc.title || "Testrunde")}</strong>
          <span class="badge" style="background:rgba(255,255,255,0.12);color:#e2e8f0;">📅 ${esc(sessionDoc.roundDate)}</span>
          <span class="badge" style="background:${athleteAccessEnabled ? "rgba(16,185,129,0.22)" : "rgba(239,68,68,0.25)"};color:${athleteAccessEnabled ? "#6ee7b7" : "#fca5a5"};border:1px solid ${athleteAccessEnabled ? "rgba(16,185,129,0.45)" : "rgba(239,68,68,0.5)"};">
            ${athleteAccessEnabled ? "🟢 Atlet-QR åben" : "🔴 Atlet-QR lukket"}
          </span>
        </div>
        <div class="ipad-unified-right">
          <span class="ipad-wakelock-pill ${wakeOn ? "is-on" : ""}" title="Skærm holdes vågen">☀</span>
          ${!isLocked ? `
            <button type="button" id="ipadToggleGlobalAthAccessBtn" class="btn ${athleteAccessEnabled ? "btn-secondary" : "btn-primary"} btn-sm" style="font-weight:800;">
              ${athleteAccessEnabled ? "🔒 Luk Atlet-QR" : "🔓 Åbn Atlet-QR"}
            </button>
            <button type="button" id="ipadLockFinishBtn" class="btn btn-danger btn-sm">🔒 Afslut &amp; Lås alt</button>
          ` : `<span class="badge badge-error">🔒 Session låst</span>`}
        </div>
      </div>

      <!-- Station Tabs Bar + Dedikeret "🪧 Atlet QR-Poster" Fane på Hold-iPad -->
      <div class="ipad-station-tabs-bar">
        ${stations.map((st, stIdx) => {
          const stDone = roster.filter((r) => isAthleteCompletedOnStation(r, st, rmFormula)).length;
          const isActive = !isPosterMode && st.id === curStation?.id;
          return `
            <button type="button" class="ipad-station-tab ${isActive ? "active" : ""}" data-ipadstation="${esc(st.id)}">
              <span class="ist-num">${stIdx + 1}</span>
              <span class="ist-name">${esc(st.name)}</span>
              <span class="ist-cnt ${stDone === roster.length && roster.length > 0 ? "is-all-done" : ""}">${stDone}/${roster.length}</span>
            </button>
          `;
        }).join("")}

        <button type="button" class="ipad-station-tab ipad-poster-tab ${isPosterMode ? "active" : ""}" data-ipadstation="__qr_poster" style="margin-left:auto;">
          <span class="ist-num">🪧</span>
          <span class="ist-name">Atlet QR-Poster (${roster.length})</span>
        </button>
      </div>

      ${isPosterMode ? (() => {
        const pLow = posterSearchQuery.trim().toLowerCase();
        const filteredPosterRoster = pLow ? roster.filter((r) => r.name.toLowerCase().includes(pLow)) : roster;
        return `
          <div class="card">
            <div class="card-header" style="gap:10px;flex-wrap:wrap;">
              <div>
                <h2 style="margin:0;font-size:18px;">🪧 Personlige Atlet QR-koder (${roster.length} deltagere)</h2>
                <div class="help-text">Lad Hold-iPad'en ligge fremme som QR-poster, eller tryk på et kort for at vise koden i fuld skærm. Du kan lukke adgangen når som helst øverst eller fra PC'en.</div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                ${roster.length > 6 ? `
                  <input type="search" id="posterSearchInp" class="compact-input" style="width:210px;height:34px;font-size:13px;" value="${esc(posterSearchQuery)}" placeholder="🔍 Filtrér navn..." />
                ` : ""}
                <button type="button" id="ipadPrintPosterBtn" class="btn btn-secondary btn-sm" style="font-weight:800;">🖨️ Udskriv A4 Poster</button>
              </div>
            </div>
            <div class="card-body">
              ${!athleteAccessEnabled ? `
                <div class="lac-baseline-notice warn mb-12">
                  🔒 <strong>Atlet-QR adgangen er LUKKET lige nu.</strong> Ingen telefoner kan indtaste data, før du trykker <strong>🔓 Åbn Atlet-QR</strong> øverst eller på PC'en.
                </div>
              ` : ""}
              <div class="ipad-qr-poster-grid">
                ${filteredPosterRoster.map((r) => {
                  const pUrl = buildPersonalAthleteQrUrl(r.athleteId);
                  const qrSvg = generateQrSvg(pUrl, { pixelSize: 152, quietZone: 2 });
                  const isBlocked = !athleteAccessEnabled || Boolean(disabledAthletes[r.athleteId]);
                  const doneEx = exerciseOnlyStations.filter((st) => isAthleteCompletedOnStation(r, st, rmFormula)).length;
                  const allExDone = exerciseOnlyStations.length > 0 && doneEx === exerciseOnlyStations.length;
                  return `
                    <div class="ipad-poster-card ${isBlocked ? "is-blocked" : ""} ${allExDone ? "is-all-done" : ""}" data-open-spotlight="${esc(r.athleteId)}">
                      <div class="flex-between" style="gap:4px;margin-bottom:6px;">
                        <strong class="ipc-name" title="${esc(r.name)}">${esc(r.name)}</strong>
                        <span class="badge ${allExDone ? "badge-success" : "badge-neutral"}" style="font-size:10.5px;padding:1px 6px;">
                          ${doneEx}/${exerciseOnlyStations.length || stations.length}
                        </span>
                      </div>
                      <div class="ipc-qr-wrap">${qrSvg}</div>
                      <div class="flex-between mt-6" style="gap:4px;">
                        <span style="font-size:11px;font-weight:800;color:${isBlocked ? "#b91c1c" : "#047857"};">
                          ${isBlocked ? "🔒 Spærret" : "🤳 Tryk for stor QR"}
                        </span>
                        ${!isLocked ? `
                          <button type="button" class="btn btn-ghost btn-xs ipc-lock-btn" data-toggle-athlock="${esc(r.athleteId)}" title="${disabledAthletes[r.athleteId] ? "Genåbn adgang for denne atlet" : "Spær adgang for denne atlet"}">
                            ${disabledAthletes[r.athleteId] ? "🔓" : "🔒"}
                          </button>
                        ` : ""}
                      </div>
                    </div>
                  `;
                }).join("")}
              </div>
            </div>
          </div>
        `;
      })() : `
        <div class="${roster.length > 1 ? "ipad-roster-grid" : "ipad-single-pane"}">
          ${roster.length > 1 ? `
            <div class="ipad-athlete-list">
              <div class="ipad-ath-list-head" style="padding:10px 12px;background:#0f172a;color:#f8fafc;display:flex;justify-content:space-between;font-size:12px;font-weight:800;">
                <span>DELTAGERE (${roster.length})</span>
                <span class="mono" style="color:#fbbf24;">${doneCount}/${roster.length}</span>
              </div>
              <div class="ipad-ath-list-scroll" style="overflow-y:auto;flex:1;">
                ${roster.map((r) => {
                  const done = isAthleteCompletedOnStation(r, curStation, rmFormula);
                  const previewVal = getAthleteStationPreviewBadge(r, curStation, rmFormula);
                  const isAthBlocked = Boolean(disabledAthletes[r.athleteId]);
                  return `
                    <div class="ipad-ath-row-wrap" style="display:flex;align-items:stretch;border-bottom:1px solid #e2e8f0;">
                      <button type="button" class="ipad-ath-btn ${r.athleteId === selectedAthId ? "active" : ""} ${done ? "is-done" : ""}" style="border-bottom:none;flex:1;" data-athpick="${esc(r.athleteId)}">
                        <span class="ipad-ath-name">${isAthBlocked ? "🔒 " : ""}${esc(r.name)}</span>
                        <span class="mono ipad-ath-val" style="font-size:12.5px;">${esc(previewVal)}</span>
                      </button>
                      <button type="button" class="ipad-quick-qr-btn" data-open-spotlight="${esc(r.athleteId)}" title="Vis ${esc(r.name)}s personlige QR-kode">
                        🤳
                      </button>
                    </div>
                  `;
                }).join("")}
              </div>
            </div>
          ` : ""}

          ${curAth && curStation ? `
            <div class="ipad-main-pane">
              <div class="card ipad-main-card">
                <div class="card-header" style="gap:10px;flex-wrap:wrap;">
                  <div>
                    <h2 style="font-size:19px;margin:0;">
                      ${esc(curAth.name)}
                      <span class="help-text" style="font-weight:600;">(${esc(curAth.sex)}${curAth.weightKg ? ` · ${fmtDa(curAth.weightKg, 1)} kg` : ""})</span>
                    </h2>
                    <div class="ipad-station-head-meta">
                      <strong>${esc(curStation.fullName || curStation.name)}</strong>
                      ${curStation.surfaceBadge ? `<span class="badge badge-neutral">${esc(curStation.surfaceBadge)}</span>` : ""}
                      ${stationGuide?.trials ? `<span class="ipad-trials-hint-pill">${esc(stationGuide.trials)}</span>` : ""}
                    </div>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-secondary btn-sm" id="stationShowSingleAthQrBtn" title="Vis personlig QR-kode så atleten selv kan scanne og taste på sin telefon">
                      🤳 Vis ${esc(curAth.name.split(" ")[0])}s QR
                    </button>
                    ${!curStation.isBioStation ? `
                      <label style="font-size:11.5px;font-weight:800;color:#475569;display:flex;align-items:center;gap:5px;background:#f8fafc;padding:4px 8px;border-radius:8px;border:1px solid #cbd5e1;">
                        <span>⚖️ KV:</span>
                        <input type="number" step="0.1" inputmode="decimal" id="stationQuickWeightInp" class="compact-input mono" style="width:68px;height:28px;font-weight:800;" value="${esc(curAth.weightKg ?? "")}" placeholder="kg" ${isLocked ? "disabled" : ""} />
                        <span>kg</span>
                      </label>
                    ` : ""}
                    ${roster.length > 1 ? `
                      <div class="btn-group">
                        <button type="button" id="ipadPrevAthBtn" class="btn btn-secondary btn-sm" ${selectedIdx === 0 ? "disabled" : ""}>← Forrige</button>
                        <button type="button" id="ipadNextAthBtn" class="btn btn-primary btn-sm" ${selectedIdx >= roster.length - 1 ? "disabled" : ""}>Næste →</button>
                      </div>
                    ` : ""}
                  </div>
                </div>

                ${stationGuide?.cue ? `
                  <div class="ipad-test-guide-strip">
                    <span class="itg-ico">ℹ️</span>
                    <span>${esc(stationGuide.cue)}</span>
                  </div>
                ` : ""}

                <div class="card-body">
                  ${renderInteractiveExerciseBodyHtml({ curAth, curStation, rmFormula, isLocked, vbtOpenSet })}
                </div>
              </div>
            </div>
          ` : ""}
        </div>
      `}

      ${renderSpotlightOverlayHtml()}
    `;

    root.querySelectorAll("[data-ipadstation]").forEach((btn) => {
      btn.onclick = () => {
        localStationId = btn.dataset.ipadstation;
        renderIpadUi();
      };
    });

    root.querySelectorAll("[data-athpick]").forEach((btn) => {
      btn.onclick = () => {
        selectedAthId = btn.dataset.athpick;
        renderIpadUi();
      };
    });

    // Open Single-Athlete Spotlight QR from roster, header button, or poster card!
    root.querySelectorAll("[data-open-spotlight]").forEach((el) => {
      el.onclick = (ev) => {
        if (ev.target.closest("[data-toggle-athlock]")) return;
        spotlightQrAthId = el.dataset.openSpotlight;
        renderIpadUi();
      };
    });
    const showCurQrBtn = root.querySelector("#stationShowSingleAthQrBtn");
    if (showCurQrBtn && curAth) {
      showCurQrBtn.onclick = () => {
        spotlightQrAthId = curAth.athleteId;
        renderIpadUi();
      };
    }

    // Spotlight overlay controls
    const spotBackdrop = root.querySelector("#ipadSpotlightBackdrop");
    if (spotBackdrop) {
      spotBackdrop.onclick = (ev) => {
        if (ev.target === spotBackdrop) {
          spotlightQrAthId = null;
          renderIpadUi();
        }
      };
    }
    const closeSpot = root.querySelector("#closeSpotlightQrBtn");
    if (closeSpot) closeSpot.onclick = () => { spotlightQrAthId = null; renderIpadUi(); };
    const doneSpot = root.querySelector("#doneSpotlightQrBtn");
    if (doneSpot) doneSpot.onclick = () => { spotlightQrAthId = null; renderIpadUi(); };

    const spotPrev = root.querySelector("#spotPrevAthBtn");
    if (spotPrev && spotlightAth) {
      spotPrev.onclick = () => {
        const i = roster.findIndex((r) => r.athleteId === spotlightAth.athleteId);
        if (i > 0) { spotlightQrAthId = roster[i - 1].athleteId; renderIpadUi(); }
      };
    }
    const spotNext = root.querySelector("#spotNextAthBtn");
    if (spotNext && spotlightAth) {
      spotNext.onclick = () => {
        const i = roster.findIndex((r) => r.athleteId === spotlightAth.athleteId);
        if (i >= 0 && i < roster.length - 1) { spotlightQrAthId = roster[i + 1].athleteId; renderIpadUi(); }
      };
    }
    const spotLockBtn = root.querySelector("#spotToggleSingleAthLockBtn");
    if (spotLockBtn && spotlightAth) {
      spotLockBtn.onclick = () => {
        const aid = spotlightAth.athleteId;
        sessionDoc.disabledAthletes = sessionDoc.disabledAthletes || {};
        const nextVal = !sessionDoc.disabledAthletes[aid];
        sessionDoc.disabledAthletes[aid] = nextVal;
        queuePatch(`disabledAthletes.${aid}`, nextVal, true);
        renderIpadUi();
      };
    }

    // Poster search, individual lock buttons & print from Hold-iPad
    const pSearch = root.querySelector("#posterSearchInp");
    if (pSearch) {
      pSearch.oninput = () => {
        posterSearchQuery = pSearch.value;
        clearTimeout(window._ipadSearchTimer2);
        window._ipadSearchTimer2 = setTimeout(() => {
          renderIpadUi();
          const reInp = root.querySelector("#posterSearchInp");
          if (reInp) {
            reInp.focus();
            reInp.setSelectionRange(reInp.value.length, reInp.value.length);
          }
        }, 130);
      };
    }
    root.querySelectorAll("[data-toggle-athlock]").forEach((btn) => {
      btn.onclick = (ev) => {
        ev.stopPropagation();
        const aid = btn.dataset.toggleAthlock;
        if (!aid) return;
        sessionDoc.disabledAthletes = sessionDoc.disabledAthletes || {};
        const nextVal = !sessionDoc.disabledAthletes[aid];
        sessionDoc.disabledAthletes[aid] = nextVal;
        queuePatch(`disabledAthletes.${aid}`, nextVal, true);
        renderIpadUi();
      };
    });
    const ipadPrintBtn = root.querySelector("#ipadPrintPosterBtn");
    if (ipadPrintBtn) {
      ipadPrintBtn.onclick = () => window.print();
    }

    // Global Athlete-QR Open/Close toggle right from the Hold-iPad topbar!
    const togGlobAthBtn = root.querySelector("#ipadToggleGlobalAthAccessBtn");
    if (togGlobAthBtn) {
      togGlobAthBtn.onclick = () => {
        const nextOpen = sessionDoc.athleteAccessEnabled === false;
        sessionDoc.athleteAccessEnabled = nextOpen;
        queuePatch("athleteAccessEnabled", nextOpen, true);
        renderIpadUi();
      };
    }

    const prevB = root.querySelector("#ipadPrevAthBtn");
    if (prevB) prevB.onclick = () => { selectedAthId = roster[Math.max(0, selectedIdx - 1)]?.athleteId; renderIpadUi(); };
    const nextB = root.querySelector("#ipadNextAthBtn");
    if (nextB) nextB.onclick = () => { selectedAthId = roster[Math.min(roster.length - 1, selectedIdx + 1)]?.athleteId; renderIpadUi(); };

    const sqw = root.querySelector("#stationQuickWeightInp");
    if (sqw && curAth) {
      sqw.onchange = () => {
        curAth.weightKg = parseNumOrEmpty(sqw.value);
        queuePatch(`athletesMap.${curAth.athleteId}.weightKg`, curAth.weightKg, true);
        renderIpadUi();
      };
    }

    const lockBtn = root.querySelector("#ipadLockFinishBtn");
    if (lockBtn) {
      lockBtn.onclick = () => {
        if (!confirm("Vil du afslutte og låse hele sessionen (både iPad og alle atlet-telefoner)? Alle data er gemt på hovedcomputeren.")) return;
        sessionDoc.status = "locked";
        queuePatch("status", "locked", true);
        renderIpadUi();
      };
    }

    if (!isPosterMode && curStation) {
      wireExerciseInputs({
        curAth,
        curStation,
        rmFormula,
        isLocked,
        onStructuralChange: () => renderIpadUi()
      });
    }
  };

  sdk.onSnapshot(docRef, (snap) => {
    if (!snap.exists()) {
      sessionDoc = null;
      renderIpadUi();
      return;
    }
    const prevAccess = sessionDoc?.athleteAccessEnabled;
    const prevStatus = sessionDoc?.status;
    const prevDisabledJson = JSON.stringify(sessionDoc?.disabledAthletes || {});
    sessionDoc = snap.data();

    const accessChanged =
      prevAccess !== sessionDoc?.athleteAccessEnabled ||
      prevStatus !== sessionDoc?.status ||
      prevDisabledJson !== JSON.stringify(sessionDoc?.disabledAthletes || {});

    const act = document.activeElement;
    if (accessChanged || !act || (act.tagName !== "INPUT" && act.tagName !== "TEXTAREA" && act.tagName !== "SELECT")) {
      renderIpadUi();
    } else {
      updateBadgeOnly();
    }
  });

  return true;
}
