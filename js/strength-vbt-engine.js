// js/strength-vbt-engine.js — Øvelseskatalog & 4 Styrke/VBT-beregningsmotorer
export const DEFAULT_MVT_BY_EXERCISE = {
  back_squat: 0.30, front_squat: 0.30, deadlift: 0.15, trap_bar_deadlift: 0.15,
  bench_press: 0.17, military_press: 0.20, hip_thrust: 0.25, pull_ups: 0.25, push_ups: 0.25
};
export const TRAINING_ZONE_PCTS = [60, 70, 80, 85, 90];

export function buildExerciseModuleSpec({ id, name, shortName, subtitle, engineType = "rm_barbell", defaultMvt = 0.25, supportsVbtToggle = false, category = "strength" }) {
  const p = id;
  let fields = [];
  let primaryMetric = `${p}_e1rm`;
  let surfaceBadge = "🏋️ Styrke / RM";
  if (engineType === "rm_barbell" || engineType === "vbt_barbell") {
    surfaceBadge = engineType === "vbt_barbell" ? "⚡ OneRep VBT" : "🏋️ RM-Styrke";
    fields = [
      { key: `${p}_e1rm`, label: `${shortName || name} e1RM`, unit: "kg", dec: 1, dir: "higher", derived: true },
      { key: `${p}_rel_e1rm`, label: `${shortName || name} Relativ styrke`, unit: "× KV", dec: 2, dir: "higher", derived: true },
      { key: `${p}_top_weight`, label: "Topsæt vægt", unit: "kg", dec: 1, dir: "higher", editable: true, hideOnReport: true },
      { key: `${p}_top_reps`, label: "Topsæt reps", unit: "reps", dec: 0, dir: "higher", editable: true, hideOnReport: true },
      { key: `${p}_vbt_e1rm`, label: `${shortName || name} VBT e1RM (@MVT)`, unit: "kg", dec: 1, dir: "higher", derived: true },
      { key: `${p}_vbt_load_075`, label: "Load @ 0,75 m/s", unit: "kg", dec: 1, dir: "higher", derived: true },
      { key: `${p}_vbt_load_050`, label: "Load @ 0,50 m/s", unit: "kg", dec: 1, dir: "higher", derived: true },
      { key: `${p}_vbt_r2`, label: "VBT R²-kvalitet", unit: "R²", dec: 3, dir: "higher", derived: true, hideOnReport: true },
      { key: `${p}_vbt_l0`, label: "Teoretisk L0", unit: "kg", dec: 1, dir: "higher", derived: true, hideOnReport: true },
      { key: `${p}_vbt_v0`, label: "Teoretisk V0", unit: "m/s", dec: 2, dir: "higher", derived: true, hideOnReport: true }
    ];
    if (engineType === "vbt_barbell") primaryMetric = `${p}_vbt_e1rm`;
  } else if (engineType === "bodyweight_rm") {
    surfaceBadge = "🤸 Kropsvægt / Weighted";
    primaryMetric = `${p}_total_e1rm`;
    fields = [
      { key: `${p}_total_e1rm`, label: `${shortName || name} Total e1RM (KV+kg)`, unit: "kg", dec: 1, dir: "higher", derived: true },
      { key: `${p}_net_extra_e1rm`, label: `${shortName || name} Netto Ekstra-kg e1RM`, unit: "kg", dec: 1, dir: "higher", derived: true },
      { key: `${p}_rel_e1rm`, label: `${shortName || name} Relativ styrke`, unit: "× KV", dec: 2, dir: "higher", derived: true },
      { key: `${p}_max_reps`, label: "Max gentagelser (KV)", unit: "reps", dec: 0, dir: "higher", editable: true },
      { key: `${p}_extra_kg`, label: "Ekstra vægt", unit: "kg", dec: 1, dir: "higher", editable: true, hideOnReport: true },
      { key: `${p}_weighted_reps`, label: "Weighted gentagelser", unit: "reps", dec: 0, dir: "higher", editable: true, hideOnReport: true }
    ];
  } else if (engineType === "dynamometer_lr") {
    surfaceBadge = "✊ Hånddynamometer";
    primaryMetric = `${p}_best_avg`;
    fields = [
      { key: `${p}_best_avg`, label: "Grebsstyrke Gns. (H/V)", unit: "kg", dec: 1, dir: "higher", derived: true },
      { key: `${p}_right_kg`, label: "Højre hånd (bedste)", unit: "kg", dec: 1, dir: "higher", editable: true },
      { key: `${p}_left_kg`, label: "Venstre hånd (bedste)", unit: "kg", dec: 1, dir: "higher", editable: true },
      { key: `${p}_total_kg`, label: "Grebsstyrke Total (H+V)", unit: "kg", dec: 1, dir: "higher", derived: true },
      { key: `${p}_rel_grip`, label: "Relativ grebsstyrke", unit: "kg/KV", dec: 2, dir: "higher", derived: true },
      { key: `${p}_asym_pct`, label: "H/V-Asymmetri", unit: "%", dec: 1, dir: "lower", derived: true }
    ];
  }
  return {
    id, name, shortName: shortName || name, subtitle, engineType,
    supportsVbtToggle: Boolean(supportsVbtToggle || engineType === "rm_barbell" || engineType === "vbt_barbell"),
    defaultMvt, surfaceBadge, surfaceType: engineType,
    equipCategory: engineType === "vbt_barbell" ? "vbt_sensor" : engineType === "dynamometer_lr" ? "dynamometer" : "barbell",
    category, multiTrialScalar: engineType === "dynamometer_lr", primaryMetric, fields
  };
}

export const BUILTIN_STRENGTH_MODULES = [
  buildExerciseModuleSpec({ id: "back_squat", name: "Back Squat", shortName: "Back Squat", subtitle: "Submaksimal RM (1–10RM) & OneRep VBT Load-Velocity", engineType: "rm_barbell", defaultMvt: 0.30, supportsVbtToggle: true }),
  buildExerciseModuleSpec({ id: "front_squat", name: "Front Squat", shortName: "Front Squat", subtitle: "Submaksimal RM (1–10RM) & OneRep VBT Load-Velocity", engineType: "rm_barbell", defaultMvt: 0.30, supportsVbtToggle: true }),
  buildExerciseModuleSpec({ id: "deadlift", name: "Dødløft", shortName: "Dødløft", subtitle: "Submaksimal RM & OneRep VBT Load-Velocity", engineType: "rm_barbell", defaultMvt: 0.15, supportsVbtToggle: true }),
  buildExerciseModuleSpec({ id: "trap_bar_deadlift", name: "Trap Bar Dødløft", shortName: "Trap Bar DL", subtitle: "Submaksimal RM & OneRep VBT Load-Velocity", engineType: "rm_barbell", defaultMvt: 0.15, supportsVbtToggle: true }),
  buildExerciseModuleSpec({ id: "bench_press", name: "Bænkpres", shortName: "Bænkpres", subtitle: "Submaksimal RM & OneRep VBT Load-Velocity", engineType: "rm_barbell", defaultMvt: 0.17, supportsVbtToggle: true }),
  buildExerciseModuleSpec({ id: "military_press", name: "Military Press", shortName: "Military Press", subtitle: "Stående skulderpres — RM & VBT", engineType: "rm_barbell", defaultMvt: 0.20, supportsVbtToggle: true }),
  buildExerciseModuleSpec({ id: "hip_thrust", name: "Hip Thrust", shortName: "Hip Thrust", subtitle: "Barbell Hip Thrust — RM & VBT", engineType: "rm_barbell", defaultMvt: 0.25, supportsVbtToggle: true }),
  buildExerciseModuleSpec({ id: "pull_ups", name: "Pull-ups", shortName: "Pull-ups", subtitle: "Max reps (kropsvægt) eller Weighted RM (+ekstra kg)", engineType: "bodyweight_rm", defaultMvt: 0.25, supportsVbtToggle: true }),
  buildExerciseModuleSpec({ id: "push_ups", name: "Push-ups", shortName: "Push-ups", subtitle: "Max gentagelser eller Weighted Push-ups", engineType: "bodyweight_rm", defaultMvt: 0.25 }),
  buildExerciseModuleSpec({ id: "hand_grip", name: "Hånddynamometer H/V", shortName: "Hånddynamometer", subtitle: "2–3 forsøg pr. hånd — bedste H/V, relativ styrke & asymmetri", engineType: "dynamometer_lr" })
];

export function computeEstimated1RM(weightKg, reps, formula = "epley") {
  const w = Number(weightKg);
  const r = Number(reps);
  if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(r) || r < 1) return null;
  if (Math.abs(r - 1) < 1e-6) return +w.toFixed(1);
  if (formula === "brzycki") return +(w * (36 / Math.max(1, 37 - Math.min(r, 35)))).toFixed(1);
  return +(w * (1 + r / 30)).toFixed(1);
}

export function evaluateRmSets(sets = [], { bodyWeightKg = 0, formula = "epley" } = {}) {
  let bestSet = null, bestE1rm = null;
  const evaluatedSets = (sets || []).map((s, idx) => {
    const w = Number(String(s?.weightKg ?? "").replace(",", "."));
    const r = Number(String(s?.reps ?? "").replace(",", "."));
    const excluded = Boolean(s?.excluded);
    const valid = !excluded && Number.isFinite(w) && w > 0 && Number.isFinite(r) && r >= 1 && r <= 20;
    const e1rm = valid ? computeEstimated1RM(w, r, formula) : null;
    if (e1rm !== null && (bestE1rm === null || e1rm > bestE1rm)) {
      bestE1rm = e1rm;
      bestSet = { index: idx, weightKg: w, reps: r, e1rm };
    }
    return { index: idx, weightKg: s?.weightKg ?? "", reps: s?.reps ?? "", excluded, e1rm, valid };
  });
  const bw = Number(bodyWeightKg) || 0;
  const relStrength = bestE1rm !== null && bw > 0 ? +(bestE1rm / bw).toFixed(2) : null;
  const trainingZones = bestE1rm !== null
    ? TRAINING_ZONE_PCTS.map((pct) => ({ pct, loadKg: +(bestE1rm * (pct / 100)).toFixed(1) }))
    : [];
  return { evaluatedSets, bestSet, bestE1rm, relStrength, trainingZones, formula };
}

export function evaluateVbtProfile(sets = [], { mvt = 0.30, bodyWeightKg = 0 } = {}) {
  const cleanMvt = Number(mvt) > 0 ? Number(mvt) : 0.30;
  const parsedSets = (sets || []).map((s, idx) => {
    const kgNum = Number(String(s?.weightKg ?? "").replace(",", "."));
    const velNum = Number(String(s?.velocityMs ?? "").replace(",", "."));
    const excluded = Boolean(s?.excluded);
    const valid = !excluded && Number.isFinite(kgNum) && kgNum > 0 && Number.isFinite(velNum) && velNum > 0 && velNum < 3.5;
    return { index: idx, weightKg: Number.isFinite(kgNum) ? kgNum : NaN, velocityMs: Number.isFinite(velNum) ? velNum : NaN, excluded, valid };
  });
  const active = parsedSets.filter((p) => p.valid);
  if (active.length < 2) return { sets: parsedSets, activeCount: active.length, isValidProfile: false, mvt: cleanMvt, reason: "Indtast 3–6 stigende sæt med (Vægt i kg, Mean Velocity i m/s)." };
  const n = active.length;
  const meanX = active.reduce((a, p) => a + p.weightKg, 0) / n;
  const meanY = active.reduce((a, p) => a + p.velocityMs, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of active) { sxx += (p.weightKg - meanX) ** 2; syy += (p.velocityMs - meanY) ** 2; sxy += (p.weightKg - meanX) * (p.velocityMs - meanY); }
  if (sxx <= 1e-9 || syy <= 1e-9) return { sets: parsedSets, activeCount: n, isValidProfile: false, mvt: cleanMvt, reason: "Sættene skal have forskellige vægte og hastigheder." };
  const slopeA = sxy / sxx;
  const interceptB = meanY - slopeA * meanX;
  const r2 = Math.max(0, Math.min(1, (sxy * sxy) / (sxx * syy)));
  if (slopeA >= -0.0005) return { sets: parsedSets, activeCount: n, isValidProfile: false, r2: +r2.toFixed(3), mvt: cleanMvt, qualityTier: "red", qualityBadge: "🔴 Ugyldig hældning", warningText: "Hastigheden falder ikke med stigende vægt." };
  const v0 = +interceptB.toFixed(2);
  const l0 = +(-interceptB / slopeA).toFixed(1);
  const loadAtV = (tv) => { const kg = (tv - interceptB) / slopeA; return Number.isFinite(kg) && kg > 0 ? +kg.toFixed(1) : null; };
  const e1rmVbt = loadAtV(cleanMvt);
  const bw = Number(bodyWeightKg) || 0;
  const qualityTier = r2 < 0.90 ? "red" : r2 < 0.95 ? "yellow" : "green";
  return {
    sets: parsedSets, activeCount: n, isValidProfile: true, slopeA, interceptB, r2: +r2.toFixed(3),
    mvt: cleanMvt, v0, l0, e1rmVbt, relE1rmVbt: e1rmVbt !== null && bw > 0 ? +(e1rmVbt / bw).toFixed(2) : null,
    loadAt075: loadAtV(0.75), loadAt050: loadAtV(0.50),
    qualityTier, qualityBadge: `${qualityTier === "green" ? "🟢" : qualityTier === "yellow" ? "🟡" : "🔴"} R² = ${r2.toFixed(2).replace(".", ",")}`,
    warningText: r2 < 0.90 ? "Advarsel: R² < 0,90 — ujævn indsats eller fejl-sæt." : ""
  };
}

export function renderLoadVelocitySvg(vbtResult, { compareVbtResult = null, width = 480, height = 220, lightPrintMode = false } = {}) {
  if (!vbtResult || !vbtResult.isValidProfile) return "";
  const padL = 46, padR = 20, padT = 20, padB = 32;
  const plotW = width - padL - padR, plotH = height - padT - padB;
  const maxX = Math.max(vbtResult.e1rmVbt || 0, ...vbtResult.sets.filter((s) => s.valid).map((s) => s.weightKg)) * 1.12 || 120;
  const maxY = Math.max(1.25, (vbtResult.v0 || 1.1) * 1.05);
  const xOf = (kg) => padL + (kg / maxX) * plotW;
  const yOf = (v) => padT + plotH - (v / maxY) * plotH;
  const lineCol = vbtResult.qualityTier === "red" ? "#ef4444" : vbtResult.qualityTier === "yellow" ? "#f59e0b" : "#10b981";
  const xEnd = Math.min(maxX, vbtResult.l0 || maxX);
  const yEnd = Math.max(0, vbtResult.slopeA * xEnd + vbtResult.interceptB);
  const mvtY = yOf(vbtResult.mvt);
  return `
    <svg class="svg-chart" viewBox="0 0 ${width} ${height}">
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="${lightPrintMode ? "#ffffff" : "#0f172a"}" stroke="${lightPrintMode ? "#cbd5e1" : "#334155"}" rx="6" />
      <line x1="${padL}" y1="${mvtY.toFixed(1)}" x2="${padL + plotW}" y2="${mvtY.toFixed(1)}" stroke="#f59e0b" stroke-dasharray="4,3" />
      <line x1="${xOf(0).toFixed(1)}" y1="${yOf(vbtResult.interceptB).toFixed(1)}" x2="${xOf(xEnd).toFixed(1)}" y2="${yOf(yEnd).toFixed(1)}" stroke="${lineCol}" stroke-width="2.5" />
      ${vbtResult.sets.filter((s) => Number.isFinite(s.weightKg) && Number.isFinite(s.velocityMs)).map((s) => `<circle cx="${xOf(s.weightKg).toFixed(1)}" cy="${yOf(s.velocityMs).toFixed(1)}" r="4.5" fill="${lineCol}" stroke="#fff" stroke-width="1.4" />`).join("")}
    </svg>
  `;
}

export function evaluateBodyweightExercise({ bodyWeightKg = 0, maxBwReps = null, extraKg = 0, weightedReps = null, assistNote = "", formula = "epley" } = {}) {
  const bw = Number(bodyWeightKg) || 0;
  const bwRepsN = Number(String(maxBwReps ?? "").replace(",", "."));
  const maxBwRepsClean = Number.isFinite(bwRepsN) && bwRepsN >= 0 ? Math.round(bwRepsN) : null;
  const addKgN = Number(String(extraKg ?? "").replace(",", "."));
  const wRepsN = Number(String(weightedReps ?? "").replace(",", "."));
  const assistClean = String(assistNote ?? "").trim();
  const hasAssist = assistClean !== "" && !/^(ingen|uden|uden elastik|gulv|gulv \(standard\)|none|-)$/i.test(assistClean);
  let totalE1rm = null, netExtraE1rm = null, relStrength = null;
  if (bw > 0 && Number.isFinite(addKgN) && addKgN >= 0 && Number.isFinite(wRepsN) && wRepsN >= 1) {
    totalE1rm = computeEstimated1RM(bw + addKgN, wRepsN, formula);
  } else if (!hasAssist && bw > 0 && maxBwRepsClean !== null && maxBwRepsClean >= 1 && maxBwRepsClean <= 20) {
    totalE1rm = computeEstimated1RM(bw, maxBwRepsClean, formula);
  }
  if (totalE1rm !== null && bw > 0) {
    netExtraE1rm = +(totalE1rm - bw).toFixed(1);
    relStrength = +(totalE1rm / bw).toFixed(2);
  }
  return { maxBwReps: maxBwRepsClean, totalE1rm, netExtraE1rm, relStrength, assistNote: assistClean, hasAssist };
}

export function evaluateHandDynamometer({ rightTrials = [], leftTrials = [], bodyWeightKg = 0 } = {}) {
  const pVal = (arr) => (arr || []).map((v) => Number(String(v ?? "").replace(",", "."))).filter((n) => Number.isFinite(n) && n > 0);
  const rV = pVal(rightTrials), lV = pVal(leftTrials);
  const bestRight = rV.length ? +Math.max(...rV).toFixed(1) : null;
  const bestLeft = lV.length ? +Math.max(...lV).toFixed(1) : null;
  let avgKg = null, totalKg = null, asymPct = null, dominantHand = "";
  if (bestRight !== null && bestLeft !== null) {
    totalKg = +(bestRight + bestLeft).toFixed(1);
    avgKg = +(totalKg / 2).toFixed(1);
    const mx = Math.max(bestRight, bestLeft);
    if (mx > 0) { asymPct = +((Math.abs(bestRight - bestLeft) / mx) * 100).toFixed(1); dominantHand = bestRight > bestLeft ? "Højre" : bestLeft > bestRight ? "Venstre" : "Lige"; }
  } else if (bestRight !== null || bestLeft !== null) {
    avgKg = bestRight ?? bestLeft; totalKg = avgKg;
  }
  const bw = Number(bodyWeightKg) || 0;
  return { bestRight, bestLeft, avgKg, totalKg, relGrip: avgKg !== null && bw > 0 ? +(avgKg / bw).toFixed(2) : null, asymPct, dominantHand };
}
