// js/views/profile-view.js — Styrke- & VBT-profil: Relativ Styrke, Træningszoner (60–90 % e1RM), Load-Velocity-grafer, Grebsasymmetri & Udvikling
import { getAllTestModules } from "../storage.js?v=19";
import {
  DEFAULT_MVT_BY_EXERCISE,
  TRAINING_ZONE_PCTS,
  evaluateVbtProfile,
  renderLoadVelocitySvg
} from "../strength-vbt-engine.js?v=19";

function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fmtDa(val, dec = 1) {
  if (val === null || val === undefined || val === "" || !Number.isFinite(Number(val))) return "–";
  return Number(val).toFixed(dec).replace(".", ",");
}

function renderTrendSvg(points, { dir = "higher", width = 460, height = 175 } = {}) {
  if (points.length < 2) return "";
  const padL = 46, padR = 20, padT = 22, padB = 32;
  const plotW = width - padL - padR, plotH = height - padT - padB;
  const vals = points.map((p) => p.val);
  let minV = Math.min(...vals), maxV = Math.max(...vals);
  const padV = (maxV - minV) * 0.22 || Math.abs(maxV) * 0.08 || 1;
  minV -= padV; maxV += padV;

  const xOf = (i) => padL + (i / (points.length - 1)) * plotW;
  const yOf = (v) => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;
  const poly = points.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.val).toFixed(1)}`).join(" ");
  const first = points[0].val, last = points[points.length - 1].val;
  const improved = dir === "lower" ? last < first : last > first;
  const stroke = improved ? "#047857" : "#b45309";

  return `
    <svg class="svg-chart" viewBox="0 0 ${width} ${height}">
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#e2e8f0" rx="4"/>
      <polyline fill="none" stroke="${stroke}" stroke-width="2.6" points="${poly}"/>
      ${points.map((p, i) => `
        <circle cx="${xOf(i).toFixed(1)}" cy="${yOf(p.val).toFixed(1)}" r="4.8" fill="${stroke}" stroke="#fff" stroke-width="1.6"/>
        <text x="${xOf(i).toFixed(1)}" y="${(yOf(p.val) - 8).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#0f172a" font-family="monospace">${p.fmt}</text>
        <text x="${xOf(i).toFixed(1)}" y="${height - 10}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#475569">${esc(p.label)}</text>
      `).join("")}
    </svg>
  `;
}

export function renderProfileView({ container, state, athlete, test }) {
  if (!container) return;
  if (!athlete || !test) {
    container.innerHTML = `<div class="card"><div class="card-body"><p class="help-text">Ingen testrunder på denne udøver endnu.</p></div></div>`;
    return;
  }

  const validTests = (athlete.tests || []).filter((t) => !t.invalidTest).sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
  const curIdx = validTests.findIndex((t) => t.id === test.id);
  const firstTest = validTests.length >= 2 && validTests[0].id !== test.id ? validTests[0] : (curIdx > 0 ? validTests[curIdx - 1] : null);
  const allMods = getAllTestModules(state.labSettings);
  const m = test.metrics || {};
  const bw = Number(test.weightKg) || 0;
  const mvtDefaults = { ...DEFAULT_MVT_BY_EXERCISE, ...(state.labSettings?.mvtByExercise || {}) };

  // 1. Training Zones rows for all exercises with e1RM
  const zoneRows = [];
  for (const mod of allMods) {
    const e1rm = m[`${mod.id}_e1rm`] ?? m[`${mod.id}_total_e1rm`] ?? null;
    if (typeof e1rm === "number" && e1rm > 0) {
      const rel = bw > 0 ? e1rm / bw : (m[`${mod.id}_rel_e1rm`] ?? null);
      zoneRows.push({ mod, e1rm, rel });
    }
  }

  // 2. VBT profiles on active test
  const vbtCards = [];
  for (const mod of allMods) {
    const sets = test.vbtSetsByModule?.[mod.id];
    if (!Array.isArray(sets) || sets.length < 2) continue;
    const mvt = Number(test.mvtByModule?.[mod.id] ?? mvtDefaults[mod.id] ?? mod.defaultMvt ?? 0.25);
    const vRes = evaluateVbtProfile(sets, { mvt, bodyWeightKg: bw });
    if (!vRes.isValidProfile) continue;
    const prevSets = firstTest?.vbtSetsByModule?.[mod.id];
    const prevVbt = Array.isArray(prevSets) ? evaluateVbtProfile(prevSets, { mvt, bodyWeightKg: Number(firstTest.weightKg) || 0 }) : null;
    vbtCards.push({ mod, vRes, prevVbt: prevVbt?.isValidProfile ? prevVbt : null });
  }

  // 3. Hand dynamometer asymmetry
  const gripR = typeof m.hand_grip_right_kg === "number" ? m.hand_grip_right_kg : null;
  const gripL = typeof m.hand_grip_left_kg === "number" ? m.hand_grip_left_kg : null;
  const gripAsym = typeof m.hand_grip_asym_pct === "number" ? m.hand_grip_asym_pct : null;

  // 4. Longitudinal trend cards across >= 2 rounds
  const trendCards = [];
  const seenKeys = new Set();
  for (const mod of allMods) {
    for (const f of mod.fields || []) {
      if (f.hideOnReport || seenKeys.has(f.key)) continue;
      seenKeys.add(f.key);
      const pts = [];
      for (const t of validTests) {
        const val = t.metrics?.[f.key];
        if (typeof val === "number" && Number.isFinite(val)) {
          pts.push({ label: t.roundLabel || t.name || t.date, val, fmt: fmtDa(val, f.dec ?? 1) });
        }
      }
      if (pts.length >= 2) {
        const delta = pts[pts.length - 1].val - pts[0].val;
        const pct = pts[0].val !== 0 ? (delta / Math.abs(pts[0].val)) * 100 : 0;
        const good = f.dir === "lower" ? delta < 0 : delta > 0;
        trendCards.push({ mod, field: f, pts, delta, pct, good });
      }
    }
  }

  container.innerHTML = `
    <!-- Træningszoner & Relativ Styrke -->
    <div class="card mb-12">
      <div class="card-header">
        <div>
          <h2>🏋️ Styrkeprofil &amp; Træningszoner — ${esc(test.name)}</h2>
          <p class="card-sub">Estimeret 1RM, relativ styrke (× kropsvægt) og direkte træningsbelastninger til styrkeprogrammet.</p>
        </div>
        ${bw > 0 ? `<span class="badge badge-neutral">Kropsvægt: <strong>${fmtDa(bw, 1)} kg</strong></span>` : ""}
      </div>
      <div class="card-body">
        ${zoneRows.length ? `
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Øvelse</th>
                  <th style="text-align:right;">e1RM (kg)</th>
                  <th style="text-align:right;">Relativ (× KV)</th>
                  ${TRAINING_ZONE_PCTS.map((pct) => `<th style="text-align:right;">${pct} %</th>`).join("")}
                </tr>
              </thead>
              <tbody>
                ${zoneRows.map((r) => `
                  <tr>
                    <td><strong>${esc(r.mod.name)}</strong></td>
                    <td class="mono" style="text-align:right;font-weight:900;">${fmtDa(r.e1rm, 1)} kg</td>
                    <td class="mono" style="text-align:right;">${r.rel ? `${fmtDa(r.rel, 2)} ×` : "–"}</td>
                    ${TRAINING_ZONE_PCTS.map((pct) => `<td class="mono" style="text-align:right;">${fmtDa(r.e1rm * (pct / 100), 1)} kg</td>`).join("")}
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        ` : `<p class="help-text">Indtast mindst ét RM-sæt under <strong>Data &amp; Tests</strong> for at generere styrkeprofil og træningszoner.</p>`}
      </div>
    </div>

    ${vbtCards.length ? `
      <div class="card mb-12">
        <div class="card-header">
          <h2>⚡ OneRep VBT Load-Velocity Profiler</h2>
          <p class="card-sub">${firstTest ? `Fuldt optrukken linje = ${esc(test.roundLabel || test.name)} · Stiplet linje = ${esc(firstTest.roundLabel || firstTest.name)}` : "Lineær regression ved øvelsens Minimum Velocity Threshold (MVT)"}</p>
        </div>
        <div class="card-body">
          <div class="grid-2col">
            ${vbtCards.map(({ mod, vRes, prevVbt }) => `
              <div class="card" style="box-shadow:none;">
                <div class="card-header">
                  <strong>${esc(mod.name)}</strong>
                  <span class="badge ${vRes.qualityTier === "green" ? "badge-success" : vRes.qualityTier === "yellow" ? "badge-warning" : "badge-error"}">${esc(vRes.qualityBadge)}</span>
                </div>
                <div class="card-body">
                  ${renderLoadVelocitySvg(vRes, { compareVbtResult: prevVbt, lightPrintMode: true })}
                  <div class="derived-kpi-row mt-8">
                    <span class="derived-kpi-chip">VBT e1RM: <strong>${fmtDa(vRes.e1rmVbt, 1)} kg</strong></span>
                    <span class="derived-kpi-chip">0,75 m/s: <strong>${fmtDa(vRes.loadAt075, 1)} kg</strong></span>
                    <span class="derived-kpi-chip">0,50 m/s: <strong>${fmtDa(vRes.loadAt050, 1)} kg</strong></span>
                  </div>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
    ` : ""}

    ${(gripR !== null && gripL !== null) ? `
      <div class="card mb-12">
        <div class="card-header"><h2>✊ Hånddynamometer — Højre/Venstre Balance</h2></div>
        <div class="card-body">
          <div class="derived-kpi-row">
            <span class="derived-kpi-chip">Højre hånd: <strong>${fmtDa(gripR, 1)} kg</strong></span>
            <span class="derived-kpi-chip">Venstre hånd: <strong>${fmtDa(gripL, 1)} kg</strong></span>
            <span class="derived-kpi-chip">Asymmetri: <strong>${fmtDa(gripAsym, 1)} %</strong></span>
          </div>
        </div>
      </div>
    ` : ""}

    <!-- Udviklingsgrafer på tværs af retests -->
    <div class="card">
      <div class="card-header">
        <h2>📈 Udvikling på tværs af testrunder (${validTests.length} runder)</h2>
      </div>
      <div class="card-body">
        ${trendCards.length ? `
          <div class="grid-2col">
            ${trendCards.map((tc) => `
              <div class="card" style="box-shadow:none;">
                <div class="card-header">
                  <strong>${esc(tc.field.label)}</strong>
                  <span class="badge ${tc.good ? "badge-success" : "badge-warning"}">
                    ${tc.delta > 0 ? "+" : ""}${fmtDa(tc.delta, tc.field.dec ?? 1)} ${esc(tc.field.unit || "")} (${tc.pct > 0 ? "+" : ""}${fmtDa(tc.pct, 1)} %)
                  </span>
                </div>
                <div class="card-body">${renderTrendSvg(tc.pts, { dir: tc.field.dir })}</div>
              </div>
            `).join("")}
          </div>
        ` : `<p class="help-text">Opret mindst 2 testrunder (f.eks. Før-test og Efter-test) for at se udviklingsgrafer over tid.</p>`}
      </div>
    </div>
  `;
}
