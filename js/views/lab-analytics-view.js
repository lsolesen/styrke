// js/views/lab-analytics-view.js — "📊 Analyse" v2.2 (Styrke & 1RM)
// 1. Hold: Før vs. Efter (Parret fremgang på tværs af alle øvelser, Podium & Komplet Holdtabel m. CSV-eksport)
// 2. Årgangs-duel (Hold A vs. Hold B — Før, Efter & Fremgang side om side)
// 3. Alle tiders rangliste & Kropsvægt (Top 15 + SBD-Total + Relativ styrke + Scatterplot)
import { getAllTestModules } from "../storage.js?v=19";
import { renderScatterPlotSvg } from "../charts-svg.js?v=19";

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtDa(val, dec = 1) {
  if (val === null || val === undefined || val === "" || !Number.isFinite(Number(val))) return "–";
  return Number(val).toLocaleString("da-DK", {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec
  });
}

function fmtSigned(val, dec = 1, unit = "") {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return "–";
  const sign = val > 0 ? "+" : "";
  return `${sign}${fmtDa(val, dec)}${unit ? ` ${unit}` : ""}`;
}

function numVal(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function calcStats(nums) {
  const valid = (nums || []).filter((v) => typeof v === "number" && Number.isFinite(v));
  const n = valid.length;
  if (!n) return { n: 0, mean: null, sd: null, median: null, min: null, max: null };
  const sorted = [...valid].sort((a, b) => a - b);
  const sum = valid.reduce((a, b) => a + b, 0);
  const mean = sum / n;
  const variance = n > 1 ? valid.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  const mid = Math.floor(n / 2);
  const median = n % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { n, mean, sd, median, min: sorted[0], max: sorted[n - 1] };
}

// Core strength exercise definitions
const CORE_EXERCISES = [
  { id: "back_squat", label: "Back Squat", short: "Squat", metricKey: "back_squat_e1rm", relKey: "back_squat_rel_e1rm", unit: "kg", dec: 1, isLift: true },
  { id: "deadlift", label: "Dødløft", short: "Dødløft", metricKey: "deadlift_e1rm", relKey: "deadlift_rel_e1rm", unit: "kg", dec: 1, isLift: true },
  { id: "bench_press", label: "Bænkpres", short: "Bænkpres", metricKey: "bench_press_e1rm", relKey: "bench_press_rel_e1rm", unit: "kg", dec: 1, isLift: true },
  { id: "military_press", label: "Military Press", short: "Military", metricKey: "military_press_e1rm", relKey: "military_press_rel_e1rm", unit: "kg", dec: 1, isLift: true },
  { id: "front_squat", label: "Front Squat", short: "Front Sq", metricKey: "front_squat_e1rm", relKey: "front_squat_rel_e1rm", unit: "kg", dec: 1, isLift: true },
  { id: "trap_bar_deadlift", label: "Trap Bar Dødløft", short: "Trap Bar", metricKey: "trap_bar_deadlift_e1rm", relKey: "trap_bar_deadlift_rel_e1rm", unit: "kg", dec: 1, isLift: true },
  { id: "hip_thrust", label: "Hip Thrust", short: "Hip Thrust", metricKey: "hip_thrust_e1rm", relKey: "hip_thrust_rel_e1rm", unit: "kg", dec: 1, isLift: true },
  { id: "pull_ups", label: "Pull-ups", short: "Pull-ups", metricKey: "pull_ups_max_reps", relKey: "pull_ups_rel_e1rm", assistKey: "pull_ups_assist", unit: "reps", dec: 0, isLift: false },
  { id: "push_ups", label: "Push-ups", short: "Push-ups", metricKey: "push_ups_max_reps", relKey: "push_ups_rel_e1rm", assistKey: "push_ups_assist", unit: "reps", dec: 0, isLift: false },
  { id: "hand_grip", label: "Grebsstyrke (H/V)", short: "Greb", metricKey: "hand_grip_best_avg", relKey: "hand_grip_rel_grip", unit: "kg", dec: 1, isLift: false }
];

function buildExerciseCatalog(labSettings) {
  const catalog = [...CORE_EXERCISES];
  const seen = new Set(catalog.map((e) => e.id));
  for (const mod of getAllTestModules(labSettings) || []) {
    if (!mod?.id || seen.has(mod.id)) continue;
    const p = mod.id;
    if (mod.engineType === "bodyweight_rm") {
      catalog.push({ id: p, label: mod.name, short: mod.shortName || mod.name, metricKey: `${p}_max_reps`, relKey: `${p}_rel_e1rm`, assistKey: `${p}_assist`, unit: "reps", dec: 0, isLift: false });
    } else if (mod.engineType === "dynamometer_lr") {
      catalog.push({ id: p, label: mod.name, short: mod.shortName || mod.name, metricKey: `${p}_best_avg`, relKey: `${p}_rel_grip`, unit: "kg", dec: 1, isLift: false });
    } else {
      catalog.push({ id: p, label: mod.name, short: mod.shortName || mod.name, metricKey: `${p}_e1rm`, relKey: `${p}_rel_e1rm`, unit: "kg", dec: 1, isLift: true });
    }
    seen.add(p);
  }
  return catalog;
}

function getExerciseVal(test, ex, { requireNoAssist = false } = {}) {
  if (!test || test.invalidTest) return null;
  const m = test.metrics || {};
  if (ex.id === "sbd_total") {
    const sq = numVal(m.back_squat_e1rm);
    const bn = numVal(m.bench_press_e1rm);
    const dl = numVal(m.deadlift_e1rm);
    if (sq !== null && bn !== null && dl !== null) return +(sq + bn + dl).toFixed(1);
    return null;
  }
  if (requireNoAssist && ex.assistKey) {
    const assist = String(m[ex.assistKey] || "").trim();
    if (assist && !/^(ingen|uden|uden elastik|gulv|gulv \(standard\)|none|-)$/i.test(assist)) {
      return null;
    }
  }
  return numVal(m[ex.metricKey]);
}

function getRelativeVal(test, ex) {
  if (!test || test.invalidTest) return null;
  const bw = numVal(test.weightKg);
  if (!bw) return null;
  const m = test.metrics || {};
  if (ex.id === "sbd_total") {
    const tot = getExerciseVal(test, ex);
    return tot !== null ? +(tot / bw).toFixed(2) : null;
  }
  if (ex.relKey && numVal(m[ex.relKey]) !== null) {
    return numVal(m[ex.relKey]);
  }
  if (ex.isLift) {
    const v = getExerciseVal(test, ex);
    return v !== null ? +(v / bw).toFixed(2) : null;
  }
  return null;
}

function getTeamTags(state) {
  const teams = state.labSettings?.teams || [];
  const tags = [];
  const seen = new Set();
  for (const tm of teams) {
    const tg = String(tm.tag || tm.name || "").trim();
    if (tg && !seen.has(tg)) {
      seen.add(tg);
      tags.push(tg);
    }
  }
  for (const a of state.athletes || []) {
    if (a.profile?.archived || (!state.labSettings?.showExamples && a.profile?.category === "Eksempel")) continue;
    for (const tg of a.profile?.tags || []) {
      const clean = String(tg || "").trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        tags.push(clean);
      }
    }
  }
  return tags;
}

function shortTeamName(tag) {
  return String(tag || "").replace(/^VIH Styrketræning\//i, "");
}

function getAthletesForTeam(state, teamTag, { sex = "", search = "" } = {}) {
  const q = search.trim().toLowerCase();
  return (state.athletes || []).filter((a) => {
    if (a.profile?.archived) return false;
    if (!state.labSettings?.showExamples && a.profile?.category === "Eksempel") return false;
    if (teamTag) {
      const tags = a.profile?.tags || [];
      if (!tags.includes(teamTag) && a.profile?.groupTag !== teamTag) return false;
    }
    if (sex && (a.profile?.sex || "") !== sex) return false;
    if (q && !(a.profile?.name || "").toLowerCase().includes(q)) return false;
    return true;
  });
}

function getRoundsForAthletes(athletes) {
  const map = new Map();
  for (const a of athletes) {
    for (const t of a.tests || []) {
      if (t.invalidTest) continue;
      const lbl = String(t.roundLabel || t.name || t.date || "Test").trim();
      if (!map.has(lbl)) {
        map.set(lbl, { label: lbl, date: t.date || "", count: 0 });
      }
      const entry = map.get(lbl);
      entry.count++;
      if (t.date && (!entry.date || t.date < entry.date)) entry.date = t.date;
    }
  }
  const rankRound = (lbl) => {
    const low = lbl.toLowerCase();
    if (low.startsWith("før") || low.includes("pre")) return 0;
    if (low.startsWith("efter") || low.includes("post")) return 1;
    if (low.includes("stævne") || low.includes("1rm")) return 2;
    return 3;
  };
  return Array.from(map.values()).sort((a, b) => {
    const ra = rankRound(a.label), rb = rankRound(b.label);
    if (ra !== rb) return ra - rb;
    return (a.date || "").localeCompare(b.date || "");
  });
}

function findTestByRound(ath, roundLabel) {
  if (!roundLabel) return null;
  return (ath.tests || []).find((t) => !t.invalidTest && String(t.roundLabel || t.name || t.date || "Test").trim() === roundLabel) || null;
}

// Persistent UI state inside Analyse view
let activeTab = "team_compare"; // 'team_compare' | 'duel' | 'alltime'
let selectedTeam = "";
let roundA = "";
let roundB = "";
let focusExId = "back_squat";
let filterSex = "";
let filterSearch = "";
let searchDebounceTimer = null;
let tableSortKey = "name";
let tableSortDir = "asc";

let duelTeamA = "";
let duelTeamB = "";

let allTimeTeam = "";
let allTimeMode = "abs"; // 'abs' | 'rel'
let scatterExId = "back_squat";

// Compatibility export for js/app.js
export function setLabPageMode() {
  // Single unified Analyse page
}

function exportTeamMatrixCsv(teamTag, rA, rB, rows, activeExercises) {
  const sep = ";";
  const headers = ["Udøver", "Køn", "Vægt (kg)"];
  for (const ex of activeExercises) {
    headers.push(`${ex.short} (${rA || "Før"})`);
    if (rB && rB !== rA) {
      headers.push(`${ex.short} (${rB})`);
      headers.push(`${ex.short} Δ (${ex.unit})`);
      headers.push(`${ex.short} Δ (%)`);
    }
  }
  const lines = [headers.map((h) => `"${String(h).replace(/"/g, '""')}"`).join(sep)];
  for (const row of rows) {
    const cols = [
      `"${String(row.ath.profile?.name || "").replace(/"/g, '""')}"`,
      `"${String(row.ath.profile?.sex || "")}"`,
      row.bw !== null ? fmtDa(row.bw, 1) : ""
    ];
    for (const ex of activeExercises) {
      const cell = row.byEx[ex.id] || {};
      cols.push(cell.vA !== null && cell.vA !== undefined ? fmtDa(cell.vA, ex.dec) : "");
      if (rB && rB !== rA) {
        cols.push(cell.vB !== null && cell.vB !== undefined ? fmtDa(cell.vB, ex.dec) : "");
        cols.push(cell.diff !== null && cell.diff !== undefined ? fmtDa(cell.diff, ex.dec) : "");
        cols.push(cell.pct !== null && cell.pct !== undefined ? fmtDa(cell.pct, 1) : "");
      }
    }
    lines.push(cols.join(sep));
  }
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = shortTeamName(teamTag).replace(/[^a-z0-9æøå_-]+/gi, "_");
  a.href = url;
  a.download = `Styrke_${safeName}_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function renderLabAnalyticsView({
  container,
  state,
  onSelectAthleteTest
}) {
  if (!container) return;

  const rerender = () => renderLabAnalyticsView({ container, state, onSelectAthleteTest });
  const allTeams = getTeamTags(state);
  const catalog = buildExerciseCatalog(state.labSettings);
  const sbdEx = { id: "sbd_total", label: "SBD-Total (Squat + Bænk + Dødløft)", short: "SBD-Total", unit: "kg", dec: 1, isLift: true };

  // Auto-select sensible default team (prefer a team that has both Før & Efter with ≥5 athletes)
  if (!selectedTeam || !allTeams.includes(selectedTeam)) {
    const scored = allTeams.map((tg) => {
      const aths = getAthletesForTeam(state, tg);
      const rds = getRoundsForAthletes(aths);
      const hasTwo = rds.length >= 2 && rds[1].count >= 5 ? 1 : 0;
      return { tg, hasTwo, cnt: aths.length };
    });
    const best = scored.filter((x) => x.hasTwo).pop() || scored[scored.length - 1];
    selectedTeam = best ? best.tg : "";
  }

  // Auto-select duel defaults
  if (!duelTeamA || !allTeams.includes(duelTeamA)) duelTeamA = allTeams[allTeams.length - 2] || allTeams[0] || "";
  if (!duelTeamB || !allTeams.includes(duelTeamB) || duelTeamB === duelTeamA) {
    duelTeamB = allTeams.find((t) => t !== duelTeamA) || duelTeamA;
  }

  let bodyHtml = "";
  let exportPayload = null;

  // ==================== TAB 1: HOLD — FØR VS. EFTER ====================
  if (activeTab === "team_compare") {
    const teamAthletesAll = getAthletesForTeam(state, selectedTeam);
    const rounds = getRoundsForAthletes(teamAthletesAll);
    const roundLabels = rounds.map((r) => r.label);

    if (!roundA || !roundLabels.includes(roundA)) {
      roundA = roundLabels[0] || "";
    }
    if (!roundB || !roundLabels.includes(roundB)) {
      roundB = roundLabels.length >= 2 ? roundLabels[1] : roundLabels[0] || "";
    }
    const hasTwoRounds = Boolean(roundA && roundB && roundA !== roundB);

    const athletes = getAthletesForTeam(state, selectedTeam, { sex: filterSex, search: filterSearch });

    // Determine which exercises actually have data on this team
    const activeExercises = catalog.filter((ex) =>
      teamAthletesAll.some((a) => {
        const tA = findTestByRound(a, roundA);
        const tB = hasTwoRounds ? findTestByRound(a, roundB) : null;
        return getExerciseVal(tA, ex) !== null || getExerciseVal(tB, ex) !== null;
      })
    );

    if (activeExercises.length && !activeExercises.some((e) => e.id === focusExId)) {
      focusExId = activeExercises[0].id;
    }
    const focusEx = activeExercises.find((e) => e.id === focusExId) || activeExercises[0] || catalog[0];

    // Compute per-exercise summary cards (paired when 2 rounds)
    const exSummaries = activeExercises.map((ex) => {
      const valsA = [], valsB = [], pairedA = [], pairedB = [], relB = [];
      for (const a of athletes) {
        const tA = findTestByRound(a, roundA);
        const tB = hasTwoRounds ? findTestByRound(a, roundB) : null;
        const vA = getExerciseVal(tA, ex);
        const vB = getExerciseVal(tB, ex);
        if (vA !== null) valsA.push(vA);
        if (vB !== null) valsB.push(vB);
        if (vA !== null && vB !== null) {
          pairedA.push(vA);
          pairedB.push(vB);
        }
        const rVal = getRelativeVal(tB || tA, ex);
        if (rVal !== null) relB.push(rVal);
      }
      const stA = calcStats(valsA);
      const stB = calcStats(valsB);
      const pStA = calcStats(pairedA);
      const pStB = calcStats(pairedB);
      const pDiff = pStA.mean !== null && pStB.mean !== null ? pStB.mean - pStA.mean : null;
      const pPct = pStA.mean && pDiff !== null ? (pDiff / pStA.mean) * 100 : null;
      const relSt = calcStats(relB);
      return { ex, stA, stB, pStA, pStB, pDiff, pPct, relSt };
    });

    // Build rows for full team table + podiums
    const tableRows = athletes.map((a) => {
      const tA = findTestByRound(a, roundA);
      const tB = hasTwoRounds ? findTestByRound(a, roundB) : null;
      const bw = numVal((tB || tA)?.weightKg) ?? numVal(tA?.weightKg);
      const byEx = {};
      for (const ex of activeExercises) {
        const vA = getExerciseVal(tA, ex);
        const vB = hasTwoRounds ? getExerciseVal(tB, ex) : null;
        const diff = vA !== null && vB !== null ? +(vB - vA).toFixed(ex.dec) : null;
        const pct = vA && diff !== null ? +((diff / vA) * 100).toFixed(1) : null;
        const rel = getRelativeVal(tB || tA, ex);
        const assistA = ex.assistKey ? String(tA?.metrics?.[ex.assistKey] || "").trim() : "";
        const assistB = ex.assistKey ? String(tB?.metrics?.[ex.assistKey] || "").trim() : "";
        byEx[ex.id] = { vA, vB, diff, pct, rel, assistA, assistB };
      }
      return { ath: a, tA, tB, bw, byEx };
    });

    // Sort table rows
    tableRows.sort((r1, r2) => {
      let aVal, bVal;
      if (tableSortKey === "name") {
        aVal = r1.ath.profile?.name || "";
        bVal = r2.ath.profile?.name || "";
        return tableSortDir === "asc" ? aVal.localeCompare(bVal, "da") : bVal.localeCompare(aVal, "da");
      }
      if (tableSortKey === "bw") {
        aVal = r1.bw ?? -1;
        bVal = r2.bw ?? -1;
      } else {
        const [exId, sub] = tableSortKey.split("::");
        aVal = r1.byEx[exId]?.[sub] ?? -999999;
        bVal = r2.byEx[exId]?.[sub] ?? -999999;
      }
      return tableSortDir === "asc" ? aVal - bVal : bVal - aVal;
    });

    exportPayload = { teamTag: selectedTeam, rA: roundA, rB: roundB, rows: tableRows, activeExercises };

    // Podiums for focusEx
    const topGain = hasTwoRounds && focusEx
      ? tableRows
          .filter((r) => r.byEx[focusEx.id]?.diff !== null && r.byEx[focusEx.id]?.diff > 0)
          .sort((a, b) => (b.byEx[focusEx.id].diff - a.byEx[focusEx.id].diff))
          .slice(0, 5)
      : [];

    const topAbs = focusEx
      ? tableRows
          .map((r) => {
            const c = r.byEx[focusEx.id] || {};
            const val = hasTwoRounds ? (c.vB ?? c.vA) : c.vA;
            return { row: r, val, test: (hasTwoRounds && c.vB !== null) ? r.tB : r.tA };
          })
          .filter((x) => x.val !== null)
          .sort((a, b) => b.val - a.val)
          .slice(0, 5)
      : [];

    const topRel = focusEx
      ? tableRows
          .map((r) => ({ row: r, rel: r.byEx[focusEx.id]?.rel ?? null, val: hasTwoRounds ? (r.byEx[focusEx.id]?.vB ?? r.byEx[focusEx.id]?.vA) : r.byEx[focusEx.id]?.vA }))
          .filter((x) => x.rel !== null)
          .sort((a, b) => b.rel - a.rel)
          .slice(0, 5)
      : [];

    const sortArrow = (k) => tableSortKey === k ? (tableSortDir === "asc" ? " ▲" : " ▼") : "";

    bodyHtml = `
      <!-- FILTER & TEAM PICKER BAR -->
      <div class="hub-filter-bar-card mb-12">
        <div class="hub-filter-row" style="flex-wrap:wrap;gap:8px;align-items:center;">
          <span class="hub-page-badge">🏟️ Hold</span>
          <select id="anaTeamSel" class="select-input" style="width:auto;min-width:220px;font-weight:800;">
            ${allTeams.map((tg) => `<option value="${esc(tg)}" ${tg === selectedTeam ? "selected" : ""}>${esc(shortTeamName(tg))}</option>`).join("")}
          </select>

          <select id="anaRoundASel" class="select-input" style="width:auto;min-width:130px;font-weight:700;" title="Før-test / Test A">
            ${rounds.length ? rounds.map((r) => `<option value="${esc(r.label)}" ${r.label === roundA ? "selected" : ""}>${esc(r.label)} (n=${r.count})</option>`).join("") : `<option value="">Ingen runder</option>`}
          </select>
          <span style="font-weight:800;color:#64748b;">→</span>
          <select id="anaRoundBSel" class="select-input" style="width:auto;min-width:130px;font-weight:700;" title="Efter-test / Test B">
            ${rounds.length ? rounds.map((r) => `<option value="${esc(r.label)}" ${r.label === roundB ? "selected" : ""}>${esc(r.label)} (n=${r.count})</option>`).join("") : `<option value="">Ingen runder</option>`}
          </select>

          <select id="anaSexSel" class="select-input" style="width:auto;min-width:110px;">
            <option value="">Alle køn</option>
            <option value="Kvinde" ${filterSex === "Kvinde" ? "selected" : ""}>Kvinder</option>
            <option value="Mand" ${filterSex === "Mand" ? "selected" : ""}>Mænd</option>
          </select>

          <input id="anaSearchInp" type="search" class="text-input hub-search-inp" style="width:auto;min-width:140px;max-width:210px;height:29px;padding:3px 8px;font-size:12px;" placeholder="Søg udøver..." value="${esc(filterSearch)}" />

          <button type="button" id="anaExportCsvBtn" class="btn btn-secondary btn-sm" style="margin-left:auto;">📥 Eksportér CSV / Excel</button>
        </div>
      </div>

      <!-- EXERCISE OVERVIEW KPI CARDS -->
      ${exSummaries.length ? `
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;margin-bottom:16px;">
          ${exSummaries.map((s) => {
            const isFocus = focusEx && s.ex.id === focusEx.id;
            const hasPaired = hasTwoRounds && s.pStA.n > 0;
            const deltaColor = s.pDiff > 0 ? "#15803d" : s.pDiff < 0 ? "#b91c1c" : "#475569";
            const deltaBg = s.pDiff > 0 ? "#dcfce7" : s.pDiff < 0 ? "#fee2e2" : "#f1f5f9";
            return `
              <div class="card" data-pick-focus="${esc(s.ex.id)}" style="cursor:pointer;padding:12px 14px;border:2px solid ${isFocus ? "#0284c7" : "#e2e8f0"};background:${isFocus ? "#f0f9ff" : "#fff"};transition:border-color .15s;">
                <div class="flex-between" style="margin-bottom:6px;">
                  <strong style="font-size:13.5px;color:#0f172a;">${esc(s.ex.label)}</strong>
                  ${hasPaired ? `<span style="font-size:11px;font-weight:800;padding:2px 7px;border-radius:999px;background:${deltaBg};color:${deltaColor};">${fmtSigned(s.pPct, 1, "%")}</span>` : ""}
                </div>
                ${hasPaired ? `
                  <div style="font-size:17px;font-weight:800;color:#0f172a;" class="mono">
                    ${fmtDa(s.pStA.mean, s.ex.dec)} → ${fmtDa(s.pStB.mean, s.ex.dec)} <small style="font-size:11.5px;color:#64748b;">${esc(s.ex.unit)}</small>
                  </div>
                  <div style="font-size:11.5px;color:${deltaColor};font-weight:700;margin-top:3px;">
                    ${fmtSigned(s.pDiff, s.ex.dec, s.ex.unit)} (n=${s.pStA.n} parrede)
                  </div>
                ` : `
                  <div style="font-size:17px;font-weight:800;color:#0f172a;" class="mono">
                    ${s.stA.mean !== null ? `${fmtDa(s.stA.mean, s.ex.dec)} <small style="font-size:11.5px;color:#64748b;">${esc(s.ex.unit)}</small>` : "–"}
                  </div>
                  <div style="font-size:11.5px;color:#64748b;margin-top:3px;">
                    ${esc(roundA || "Test")} (n=${s.stA.n})${hasTwoRounds ? ` · ${esc(roundB)}: n=${s.stB.n}` : ""}
                  </div>
                `}
                ${s.relSt.mean !== null ? `<div style="font-size:11px;color:#475569;margin-top:4px;">Relativt snit: <strong>${fmtDa(s.relSt.mean, 2)} × KV</strong> (n=${s.relSt.n})</div>` : ""}
              </div>
            `;
          }).join("")}
        </div>
      ` : `<div class="card" style="padding:20px;"><p class="help-text">Ingen målinger fundet for det valgte filter.</p></div>`}

      <!-- PODIUM CARDS FOR FOCUS EXERCISE -->
      ${focusEx && (topGain.length || topAbs.length) ? `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-bottom:16px;">
          ${hasTwoRounds ? `
            <div class="card" style="padding:14px;">
              <div class="flex-between mb-8">
                <strong style="font-size:13.5px;">🚀 Størst fremgang — ${esc(focusEx.short)}</strong>
                <span class="help-text" style="font-size:11px;">${esc(roundA)} → ${esc(roundB)}</span>
              </div>
              ${topGain.length ? topGain.map((r, i) => {
                const c = r.byEx[focusEx.id];
                return `
                  <div class="toplist-row" data-jump-ath="${esc(r.ath.id)}" data-jump-tst="${esc((r.tB || r.tA)?.id || "")}" style="cursor:pointer;">
                    <span class="toplist-rank">${i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}.`}</span>
                    <span class="toplist-name">${esc(r.ath.profile?.name)} <small style="color:#64748b;">(${fmtDa(c.vA, focusEx.dec)} → ${fmtDa(c.vB, focusEx.dec)})</small></span>
                    <span class="toplist-val" style="color:#15803d;">${fmtSigned(c.diff, focusEx.dec, focusEx.unit)} <small>(${fmtSigned(c.pct, 0, "%")})</small></span>
                  </div>
                `;
              }).join("") : `<p class="help-text">Ingen parrede fremgange i ${esc(focusEx.short)}.</p>`}
            </div>
          ` : ""}

          <div class="card" style="padding:14px;">
            <div class="flex-between mb-8">
              <strong style="font-size:13.5px;">🥇 Stærkest absolut — ${esc(focusEx.short)}</strong>
              <span class="help-text" style="font-size:11px;">${esc(hasTwoRounds ? roundB : roundA)}</span>
            </div>
            ${topAbs.length ? topAbs.map((item, i) => `
              <div class="toplist-row" data-jump-ath="${esc(item.row.ath.id)}" data-jump-tst="${esc(item.test?.id || "")}" style="cursor:pointer;">
                <span class="toplist-rank">${i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}.`}</span>
                <span class="toplist-name">${esc(item.row.ath.profile?.name)}</span>
                <span class="toplist-val">${fmtDa(item.val, focusEx.dec)} ${esc(focusEx.unit)}</span>
              </div>
            `).join("") : `<p class="help-text">Ingen målinger.</p>`}
          </div>

          ${topRel.length ? `
            <div class="card" style="padding:14px;">
              <div class="flex-between mb-8">
                <strong style="font-size:13.5px;">⚖️ Stærkest relativt — ${esc(focusEx.short)}</strong>
                <span class="help-text" style="font-size:11px;">× kropsvægt</span>
              </div>
              ${topRel.map((item, i) => `
                <div class="toplist-row" data-jump-ath="${esc(item.row.ath.id)}" data-jump-tst="${esc((item.row.tB || item.row.tA)?.id || "")}" style="cursor:pointer;">
                  <span class="toplist-rank">${i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}.`}</span>
                  <span class="toplist-name">${esc(item.row.ath.profile?.name)} <small style="color:#64748b;">(${fmtDa(item.row.bw, 1)} kg)</small></span>
                  <span class="toplist-val">${fmtDa(item.rel, 2)} × KV</span>
                </div>
              `).join("")}
            </div>
          ` : ""}
        </div>
      ` : ""}

      <!-- FULL TEAM COMPARISON TABLE -->
      <div class="card" style="padding:14px;">
        <div class="flex-between mb-10">
          <div>
            <h2 style="margin:0;font-size:15px;">📋 Samlet Holdtabel — ${esc(shortTeamName(selectedTeam))}</h2>
            <div class="help-text" style="font-size:12px;">${tableRows.length} udøvere · klik på kolonneoverskrift for at sortere, eller på et navn for at åbne udøveren</div>
          </div>
        </div>
        <div style="overflow-x:auto;">
          <table class="data-table" style="width:100%;font-size:12.5px;">
            <thead>
              <tr>
                <th data-sort-col="name" style="cursor:pointer;text-align:left;min-width:140px;">Udøver${sortArrow("name")}</th>
                <th style="text-align:center;">Køn</th>
                <th data-sort-col="bw" style="cursor:pointer;text-align:right;">Vægt${sortArrow("bw")}</th>
                ${activeExercises.map((ex) => {
                  if (!hasTwoRounds) {
                    return `<th data-sort-col="${esc(ex.id)}::vA" style="cursor:pointer;text-align:right;">${esc(ex.short)}<br/><small style="color:#64748b;">${esc(roundA)}</small>${sortArrow(`${ex.id}::vA`)}</th>`;
                  }
                  return `
                    <th data-sort-col="${esc(ex.id)}::vA" style="cursor:pointer;text-align:right;border-left:2px solid #e2e8f0;">${esc(ex.short)}<br/><small style="color:#64748b;">${esc(roundA)}</small>${sortArrow(`${ex.id}::vA`)}</th>
                    <th data-sort-col="${esc(ex.id)}::vB" style="cursor:pointer;text-align:right;">${esc(ex.short)}<br/><small style="color:#0284c7;">${esc(roundB)}</small>${sortArrow(`${ex.id}::vB`)}</th>
                    <th data-sort-col="${esc(ex.id)}::pct" style="cursor:pointer;text-align:right;">Δ %${sortArrow(`${ex.id}::pct`)}</th>
                  `;
                }).join("")}
              </tr>
            </thead>
            <tbody>
              ${tableRows.map((row) => `
                <tr>
                  <td>
                    <button type="button" class="user-name-link" style="font-size:12.5px;padding:0;text-align:left;" data-jump-ath="${esc(row.ath.id)}" data-jump-tst="${esc((row.tB || row.tA)?.id || "")}">
                      ${esc(row.ath.profile?.name)}
                    </button>
                  </td>
                  <td style="text-align:center;color:#64748b;">${row.ath.profile?.sex === "Kvinde" ? "K" : "M"}</td>
                  <td class="mono" style="text-align:right;">${row.bw !== null ? `${fmtDa(row.bw, 1)}` : "–"}</td>
                  ${activeExercises.map((ex) => {
                    const c = row.byEx[ex.id] || {};
                    const aTag = c.assistA ? ` <small title="${esc(c.assistA)}" style="color:#b45309;">(${esc(c.assistA)})</small>` : "";
                    const bTag = c.assistB ? ` <small title="${esc(c.assistB)}" style="color:#b45309;">(${esc(c.assistB)})</small>` : "";
                    if (!hasTwoRounds) {
                      return `<td class="mono" style="text-align:right;">${c.vA !== null ? fmtDa(c.vA, ex.dec) : "–"}${aTag}</td>`;
                    }
                    const pCls = c.pct > 0 ? "color:#15803d;font-weight:700;" : c.pct < 0 ? "color:#b91c1c;font-weight:700;" : "color:#64748b;";
                    return `
                      <td class="mono" style="text-align:right;border-left:2px solid #f1f5f9;">${c.vA !== null ? fmtDa(c.vA, ex.dec) : "–"}${aTag}</td>
                      <td class="mono" style="text-align:right;font-weight:700;">${c.vB !== null ? fmtDa(c.vB, ex.dec) : "–"}${bTag}</td>
                      <td class="mono" style="text-align:right;${pCls}">${c.pct !== null ? fmtSigned(c.pct, 1, "%") : "–"}</td>
                    `;
                  }).join("")}
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ==================== TAB 2: ÅRGANGS-DUEL (HOLD A VS. HOLD B) ====================
  else if (activeTab === "duel") {
    const athsA = getAthletesForTeam(state, duelTeamA, { sex: filterSex });
    const athsB = getAthletesForTeam(state, duelTeamB, { sex: filterSex });
    const rdsA = getRoundsForAthletes(athsA);
    const rdsB = getRoundsForAthletes(athsB);
    const rA1 = rdsA[0]?.label || "", rA2 = rdsA[1]?.label || "";
    const rB1 = rdsB[0]?.label || "", rB2 = rdsB[1]?.label || "";

    const summarizeTeamEx = (aths, r1, r2, ex) => {
      const v1 = [], v2 = [], p1 = [], p2 = [];
      for (const a of aths) {
        const t1 = findTestByRound(a, r1);
        const t2 = r2 ? findTestByRound(a, r2) : null;
        const x1 = getExerciseVal(t1, ex);
        const x2 = getExerciseVal(t2, ex);
        if (x1 !== null) v1.push(x1);
        if (x2 !== null) v2.push(x2);
        if (x1 !== null && x2 !== null) { p1.push(x1); p2.push(x2); }
      }
      const s1 = calcStats(v1), s2 = calcStats(v2);
      const ps1 = calcStats(p1), ps2 = calcStats(p2);
      const diff = ps1.mean !== null && ps2.mean !== null ? ps2.mean - ps1.mean : null;
      const pct = ps1.mean && diff !== null ? (diff / ps1.mean) * 100 : null;
      return { s1, s2, pN: ps1.n, diff, pct };
    };

    const sharedRows = [...catalog, sbdEx]
      .map((ex) => ({
        ex,
        A: summarizeTeamEx(athsA, rA1, rA2, ex),
        B: summarizeTeamEx(athsB, rB1, rB2, ex)
      }))
      .filter((r) => (r.A.s1.n > 0 || r.A.s2.n > 0) && (r.B.s1.n > 0 || r.B.s2.n > 0));

    bodyHtml = `
      <div class="hub-filter-bar-card mb-12">
        <div class="hub-filter-row" style="flex-wrap:wrap;gap:8px;align-items:center;">
          <span class="hub-page-badge">⚔️ Hold A</span>
          <select id="anaDuelASel" class="select-input" style="width:auto;min-width:200px;font-weight:800;">
            ${allTeams.map((tg) => `<option value="${esc(tg)}" ${tg === duelTeamA ? "selected" : ""}>${esc(shortTeamName(tg))}</option>`).join("")}
          </select>
          <strong style="color:#64748b;">VS.</strong>
          <span class="hub-page-badge">Hold B</span>
          <select id="anaDuelBSel" class="select-input" style="width:auto;min-width:200px;font-weight:800;">
            ${allTeams.map((tg) => `<option value="${esc(tg)}" ${tg === duelTeamB ? "selected" : ""}>${esc(shortTeamName(tg))}</option>`).join("")}
          </select>
          <select id="anaSexSel" class="select-input" style="width:auto;min-width:110px;">
            <option value="">Alle køn</option>
            <option value="Kvinde" ${filterSex === "Kvinde" ? "selected" : ""}>Kvinder</option>
            <option value="Mand" ${filterSex === "Mand" ? "selected" : ""}>Mænd</option>
          </select>
        </div>
      </div>

      <div class="card" style="padding:16px;">
        <h2 style="margin:0 0 4px 0;font-size:15.5px;">⚔️ ${esc(shortTeamName(duelTeamA))} <span style="color:#64748b;">vs.</span> ${esc(shortTeamName(duelTeamB))}</h2>
        <div class="help-text mb-12" style="font-size:12px;">
          Viser kun øvelser som begge hold har testet. Hold A: n=${athsA.length} (${esc(rA1 || "–")}${rA2 ? ` → ${esc(rA2)}` : ""}) · Hold B: n=${athsB.length} (${esc(rB1 || "–")}${rB2 ? ` → ${esc(rB2)}` : ""})
        </div>
        ${sharedRows.length ? `
          <div style="overflow-x:auto;">
            <table class="data-table" style="width:100%;font-size:12.5px;">
              <thead>
                <tr>
                  <th style="text-align:left;">Øvelse</th>
                  <th style="text-align:right;background:#f0f9ff;">Hold A: Før</th>
                  <th style="text-align:right;background:#f0f9ff;">Hold A: Efter</th>
                  <th style="text-align:right;background:#f0f9ff;">Hold A: Fremgang</th>
                  <th style="text-align:right;background:#f8fafc;border-left:2px solid #cbd5e1;">Hold B: Før</th>
                  <th style="text-align:right;background:#f8fafc;">Hold B: Efter</th>
                  <th style="text-align:right;background:#f8fafc;">Hold B: Fremgang</th>
                  <th style="text-align:right;border-left:2px solid #cbd5e1;">Forskel (B − A)</th>
                </tr>
              </thead>
              <tbody>
                ${sharedRows.map(({ ex, A, B }) => {
                  const refA = A.s2.mean ?? A.s1.mean;
                  const refB = B.s2.mean ?? B.s1.mean;
                  const vsDiff = refA !== null && refB !== null ? refB - refA : null;
                  const vsColor = vsDiff > 0 ? "#15803d" : vsDiff < 0 ? "#b91c1c" : "#475569";
                  return `
                    <tr>
                      <td><strong>${esc(ex.label)}</strong> <small style="color:#64748b;">(${esc(ex.unit)})</small></td>
                      <td class="mono" style="text-align:right;">${A.s1.mean !== null ? `${fmtDa(A.s1.mean, ex.dec)} <small style="color:#64748b;">(n=${A.s1.n})</small>` : "–"}</td>
                      <td class="mono" style="text-align:right;font-weight:700;">${A.s2.mean !== null ? `${fmtDa(A.s2.mean, ex.dec)} <small style="color:#64748b;">(n=${A.s2.n})</small>` : "–"}</td>
                      <td class="mono" style="text-align:right;color:${A.diff > 0 ? "#15803d" : "#475569"};">${A.diff !== null ? `${fmtSigned(A.diff, ex.dec)} (${fmtSigned(A.pct, 1, "%")})` : "–"}</td>
                      <td class="mono" style="text-align:right;border-left:2px solid #e2e8f0;">${B.s1.mean !== null ? `${fmtDa(B.s1.mean, ex.dec)} <small style="color:#64748b;">(n=${B.s1.n})</small>` : "–"}</td>
                      <td class="mono" style="text-align:right;font-weight:700;">${B.s2.mean !== null ? `${fmtDa(B.s2.mean, ex.dec)} <small style="color:#64748b;">(n=${B.s2.n})</small>` : "–"}</td>
                      <td class="mono" style="text-align:right;color:${B.diff > 0 ? "#15803d" : "#475569"};">${B.diff !== null ? `${fmtSigned(B.diff, ex.dec)} (${fmtSigned(B.pct, 1, "%")})` : "–"}</td>
                      <td class="mono" style="text-align:right;border-left:2px solid #e2e8f0;font-weight:800;color:${vsColor};">${vsDiff !== null ? fmtSigned(vsDiff, ex.dec, ex.unit) : "–"}</td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
        ` : `<p class="help-text">De to valgte hold deler ingen fælles øvelser for dette filter.</p>`}
      </div>
    `;
  }

  // ==================== TAB 3: ALLE TIDERS RANGLISTE & KROPSVÆGT ====================
  else if (activeTab === "alltime") {
    const scopeAthletes = getAthletesForTeam(state, allTimeTeam, { sex: filterSex });
    const lbExercises = [
      catalog.find((e) => e.id === "back_squat"),
      catalog.find((e) => e.id === "deadlift"),
      catalog.find((e) => e.id === "bench_press"),
      sbdEx,
      catalog.find((e) => e.id === "military_press"),
      catalog.find((e) => e.id === "pull_ups"),
      catalog.find((e) => e.id === "hand_grip")
    ].filter(Boolean);

    const buildLeaderboard = (ex) => {
      const items = [];
      for (const a of scopeAthletes) {
        let best = null;
        for (const t of a.tests || []) {
          if (t.invalidTest) continue;
          const val = allTimeMode === "rel"
            ? getRelativeVal(t, ex)
            : getExerciseVal(t, ex, { requireNoAssist: ex.id === "pull_ups" });
          if (val === null) continue;
          if (!best || val > best.val) {
            best = { ath: a, test: t, val, bw: numVal(t.weightKg), team: shortTeamName(a.profile?.tags?.[0] || a.profile?.groupTag || "") };
          }
        }
        if (best) items.push(best);
      }
      return items.sort((a, b) => b.val - a.val).slice(0, 15);
    };

    const scatterOptions = [
      catalog.find((e) => e.id === "back_squat"),
      catalog.find((e) => e.id === "deadlift"),
      catalog.find((e) => e.id === "bench_press"),
      sbdEx,
      catalog.find((e) => e.id === "hand_grip")
    ].filter(Boolean);

    const scatterEx = scatterOptions.find((e) => e.id === scatterExId) || scatterOptions[0];
    const scatterPoints = [];
    if (scatterEx) {
      for (const a of scopeAthletes) {
        let best = null;
        for (const t of a.tests || []) {
          if (t.invalidTest) continue;
          const bw = numVal(t.weightKg);
          const y = getExerciseVal(t, scatterEx);
          if (bw !== null && y !== null && (!best || y > best.y)) {
            best = {
              x: bw,
              y,
              name: a.profile?.name || "Udøver",
              date: t.date || t.roundLabel || "",
              athleteId: a.id,
              testId: t.id,
              color: a.profile?.sex === "Kvinde" ? "#db2777" : "#0284c7"
            };
          }
        }
        if (best) scatterPoints.push(best);
      }
    }

    bodyHtml = `
      <div class="hub-filter-bar-card mb-12">
        <div class="hub-filter-row" style="flex-wrap:wrap;gap:8px;align-items:center;">
          <span class="hub-page-badge">🏆 Rangliste</span>
          <select id="anaAllTimeTeamSel" class="select-input" style="width:auto;min-width:200px;font-weight:700;">
            <option value="">Alle årgange (${allTeams.length} hold)</option>
            ${allTeams.map((tg) => `<option value="${esc(tg)}" ${tg === allTimeTeam ? "selected" : ""}>${esc(shortTeamName(tg))}</option>`).join("")}
          </select>
          <select id="anaSexSel" class="select-input" style="width:auto;min-width:110px;">
            <option value="">Alle køn</option>
            <option value="Kvinde" ${filterSex === "Kvinde" ? "selected" : ""}>Kvinder</option>
            <option value="Mand" ${filterSex === "Mand" ? "selected" : ""}>Mænd</option>
          </select>
          <div style="display:inline-flex;gap:4px;margin-left:auto;">
            <button type="button" class="btn btn-sm ${allTimeMode === "abs" ? "btn-primary" : "btn-secondary"}" data-atmode="abs">Absolut (kg / reps)</button>
            <button type="button" class="btn btn-sm ${allTimeMode === "rel" ? "btn-primary" : "btn-secondary"}" data-atmode="rel">Relativ (× KV)</button>
          </div>
        </div>
      </div>

      <!-- SCATTERPLOT: BODY WEIGHT VS STRENGTH -->
      <div class="card mb-12" style="padding:14px;">
        <div class="flex-between mb-8" style="flex-wrap:wrap;gap:8px;">
          <div>
            <h2 style="margin:0;font-size:15px;">📈 Kropsvægt vs. Styrke — ${esc(scatterEx?.label || "")}</h2>
            <div class="help-text" style="font-size:12px;">n=${scatterPoints.length} udøvere med registreret kropsvægt (blå = Mænd, pink = Kvinder) · klik på et punkt for at åbne udøveren</div>
          </div>
          <select id="anaScatterExSel" class="select-input" style="width:auto;min-width:210px;font-weight:700;">
            ${scatterOptions.map((ex) => `<option value="${esc(ex.id)}" ${ex.id === scatterEx?.id ? "selected" : ""}>${esc(ex.label)}</option>`).join("")}
          </select>
        </div>
        <div id="anaScatterWrap" style="width:100%;overflow-x:auto;">
          ${renderScatterPlotSvg(scatterPoints, {
            xLabel: "Kropsvægt (kg)",
            yLabel: `${scatterEx?.short || "Styrke"} (${scatterEx?.unit || "kg"})`,
            width: 780,
            height: 310
          })}
        </div>
      </div>

      <!-- TOP 15 LEADERBOARD GRID -->
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px;">
        ${lbExercises.map((ex) => {
          const rows = buildLeaderboard(ex);
          const unitLbl = allTimeMode === "rel" ? "× KV" : ex.unit;
          const dec = allTimeMode === "rel" ? 2 : ex.dec;
          return `
            <div class="card" style="padding:14px;">
              <div class="flex-between mb-8">
                <strong style="font-size:13.5px;">🏆 ${esc(ex.label)}${ex.id === "pull_ups" && allTimeMode === "abs" ? " <small style='color:#64748b;'>(uden elastik)</small>" : ""}</strong>
                <span class="help-text" style="font-size:11px;">Top ${rows.length} (${esc(unitLbl)})</span>
              </div>
              ${rows.length ? rows.map((item, idx) => `
                <div class="toplist-row" data-jump-ath="${esc(item.ath.id)}" data-jump-tst="${esc(item.test.id)}" style="cursor:pointer;">
                  <span class="toplist-rank">${idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}.`}</span>
                  <span class="toplist-name">
                    ${esc(item.ath.profile?.name)}
                    <small style="color:#64748b;"> · ${esc(item.team)}${item.bw ? ` (${fmtDa(item.bw, 0)} kg)` : ""}</small>
                  </span>
                  <span class="toplist-val">${fmtDa(item.val, dec)} ${esc(unitLbl)}</span>
                </div>
              `).join("") : `<p class="help-text">Ingen data for dette filter.</p>`}
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  // Render full shell
  container.innerHTML = `
    <div class="sub-nav-bar mb-12" style="background:#fff;border-radius:10px;padding:6px;border:1px solid #e2e8f0;display:flex;gap:6px;flex-wrap:wrap;">
      <button type="button" class="sub-nav-btn ${activeTab === "team_compare" ? "active" : ""}" data-anatab="team_compare">
        <span class="snav-ico">🏟️</span><span>1. Hold: Før vs. Efter</span>
      </button>
      <button type="button" class="sub-nav-btn ${activeTab === "duel" ? "active" : ""}" data-anatab="duel">
        <span class="snav-ico">⚔️</span><span>2. Årgangs-duel (Hold A vs. B)</span>
      </button>
      <button type="button" class="sub-nav-btn ${activeTab === "alltime" ? "active" : ""}" data-anatab="alltime">
        <span class="snav-ico">🏆</span><span>3. Alle tiders rangliste &amp; Kropsvægt</span>
      </button>
    </div>
    ${bodyHtml}
  `;

  // ==================== WIRE EVENTS ====================
  container.querySelectorAll("[data-anatab]").forEach((btn) => {
    btn.onclick = () => {
      activeTab = btn.dataset.anatab;
      rerender();
    };
  });

  const teamSel = container.querySelector("#anaTeamSel");
  if (teamSel) {
    teamSel.onchange = () => {
      selectedTeam = teamSel.value;
      roundA = "";
      roundB = "";
      rerender();
    };
  }
  const rASel = container.querySelector("#anaRoundASel");
  if (rASel) rASel.onchange = () => { roundA = rASel.value; rerender(); };

  const rBSel = container.querySelector("#anaRoundBSel");
  if (rBSel) rBSel.onchange = () => { roundB = rBSel.value; rerender(); };

  const sexSel = container.querySelector("#anaSexSel");
  if (sexSel) sexSel.onchange = () => { filterSex = sexSel.value; rerender(); };

  const searchInp = container.querySelector("#anaSearchInp");
  if (searchInp) {
    searchInp.oninput = () => {
      filterSearch = searchInp.value;
      if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => {
        rerender();
        const el = container.querySelector("#anaSearchInp");
        if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
      }, 150);
    };
  }

  const expBtn = container.querySelector("#anaExportCsvBtn");
  if (expBtn && exportPayload) {
    expBtn.onclick = () => exportTeamMatrixCsv(
      exportPayload.teamTag,
      exportPayload.rA,
      exportPayload.rB,
      exportPayload.rows,
      exportPayload.activeExercises
    );
  }

  container.querySelectorAll("[data-pick-focus]").forEach((card) => {
    card.onclick = () => {
      focusExId = card.dataset.pickFocus;
      rerender();
    };
  });

  container.querySelectorAll("[data-sort-col]").forEach((th) => {
    th.onclick = () => {
      const k = th.dataset.sortCol;
      if (tableSortKey === k) tableSortDir = tableSortDir === "asc" ? "desc" : "asc";
      else { tableSortKey = k; tableSortDir = k === "name" ? "asc" : "desc"; }
      rerender();
    };
  });

  const duelASel = container.querySelector("#anaDuelASel");
  if (duelASel) duelASel.onchange = () => { duelTeamA = duelASel.value; rerender(); };

  const duelBSel = container.querySelector("#anaDuelBSel");
  if (duelBSel) duelBSel.onchange = () => { duelTeamB = duelBSel.value; rerender(); };

  const atTeamSel = container.querySelector("#anaAllTimeTeamSel");
  if (atTeamSel) atTeamSel.onchange = () => { allTimeTeam = atTeamSel.value; rerender(); };

  container.querySelectorAll("[data-atmode]").forEach((btn) => {
    btn.onclick = () => { allTimeMode = btn.dataset.atmode; rerender(); };
  });

  const scatSel = container.querySelector("#anaScatterExSel");
  if (scatSel) scatSel.onchange = () => { scatterExId = scatSel.value; rerender(); };

  // Click to jump to athlete (table rows, podium rows, leaderboard rows, scatter dots)
  container.querySelectorAll("[data-jump-ath]").forEach((el) => {
    el.onclick = () => {
      if (typeof onSelectAthleteTest === "function") {
        onSelectAthleteTest(el.dataset.jumpAth, el.dataset.jumpTst || null);
      }
    };
  });
  container.querySelectorAll(".scatter-dot-hit").forEach((dot) => {
    dot.style.cursor = "pointer";
    dot.onclick = () => {
      if (typeof onSelectAthleteTest === "function" && dot.dataset.athid) {
        onSelectAthleteTest(dot.dataset.athid, dot.dataset.testid || null);
      }
    };
  });
}
