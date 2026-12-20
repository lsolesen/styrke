// js/program-engine.js — Parser, Tidsstemplet Træningsmaks (TM), Historik & AMRAP-beregner (v2.4.0)
// Holder programdata 100% adskilt fra låste testresultater (Test-1RM).
import { computeEstimated1RM } from "./strength-vbt-engine.js?v=19";

export const DEFAULT_LIFTOSCRIPT_TEMPLATE = `# Week 43 - 5RM
## Day 1
// Make sure to make depth. Knees follow toes. Make a good turn. Keep 1 rep in the tank. First set a gauge for the next attempts.
Squat / 3x6-8 / @6
// Bracing. Elbows under bar. Stop on the chest. Perfect technique. Make sure you can make the last rep. First set a gauge for the next attempts.
Bench Press / 3x6-8 / @6
// Bracing. Patience in the bottom. Step through the floor. Stop on technical breakdown. First set a gauge for the next attempts.
Deadlift / 3x6-8 / @6

## Day 2
// Make sure to make depth. Knees follow toes. Make a good turn. Keep 1 rep in the tank.
Test: Squat / 1x5+ @7+, 1x5+ @8+, 1x5+ @9+ / 80%+ / warmup: 1x5 30%, 1x5 50%, 1x5 70%, 1x5 80%, 1x3 90%
// Bracing. Elbows under bar. Stop on the chest. Perfect technique.
Test: Bench Press / ...Test: Squat / 80%
// Bracing. Patience in the bottom. Step through the floor.
Test: Deadlift / ...Test: Squat / 80%
// Full ROM. As many reps as possible.
Test: Chin Up / 3x4+ (AMRAP)

## Day 3
// 505 Tempo. Knees follow toes. Depth. Patience.
Tempo: Squat / 5x5 / 42.5%
// Narrow grip. Hands next to the smooth part of the bar.
Narrow: Bench Press / 5x6 / 57.5%
// Romanian Deadlift. Straight back. Slight bent in knees. Push butt backwards.
Romanian: Deadlift / 5x6 / 50%


# Week 44 - x6
## Day 1
// Knees follow toes. Depth. Turn.
Squat / 5x6 / 70%
// Bracing. Elbows under bar.
Bench Press / 6x6 / 70%
// Bracing. Patience in the bottom. Step through the floor.
Deadlift / 5x6 / 70%

## Day 2
// 505 Tempo. Knees follow toes. Depth. Patience.
Tempo: Squat / 5x5 / 52.5%
// Narrow grip. Hands next to the smooth part of the bar.
Narrow: Bench Press / 6x5 / 65%
// Snatch grip. Straight back. Push through the floor.
Snatch: Deadlift / 5x6 / 60%

## Day 3
// Stop squat. 2 seconds stop in the bottom.
Stop: Squat / 5x6 / 57.5%
// Medium grip. 2 seconds stop on the chest.
Medium: Bench Press / 5x5 / 70%
// Romanian Deadlift. Straight back. Slight bent in knees. Push butt backwards.
Romanian: Deadlift / 5x5 / 55%


# Week 45 - x5
## Day 1
// Knees follow toes. Depth. Turn.
Squat / 5x5 / 75%
// Bracing. Elbows under bar.
Bench Press / 5x5 / 75%
// Bracing. Patience in the bottom. Step through the floor.
Deadlift / 4x5 / 75%

## Day 2
Tempo: Squat / 4x4 / 57.5%
Narrow: Bench Press / 5x5 / 65%
Snatch: Deadlift / 4x5 / 62.5%

## Day 3
Stop: Squat / 5x5 / 62.5%
Medium: Bench Press / 5x5 / 57.5%
// Romanian Deadlift. Straight back. Slight bent in knees. Push butt backwards.
Romanian: Deadlift / 4x5 / 57.5%


# Week 46 - x4
## Day 1
// Knees follow toes. Depth. Turn.
Squat / 4x4 / 77.5%
// Bracing. Elbows under bar.
Bench Press / 5x4 / 77.5%
// Bracing. Patience in the bottom. Step through the floor.
Deadlift / 4x4 / 77.5%

## Day 2
Tempo: Squat / 4x4 / 55%
Narrow: Bench Press / 5x4 / 67.5%
Snatch: Deadlift / 4x4 / 65%

## Day 3
Stop: Squat / 5x4 / 65%
Medium: Bench Press / 4x4 / 57.5%
// Romanian Deadlift. Straight back. Slight bent in knees. Push butt backwards.
Romanian: Deadlift / 4x4 / 57.5%


# Week 47 - x3
## Day 1
// Knees follow toes. Depth. Turn.
Squat / 5x3 / 80%
// Bracing. Elbows under bar.
Bench Press / 6x3 / 80%
// Bracing. Patience in the bottom. Step through the floor.
Deadlift / 4x3 / 80%

## Day 2
Tempo: Squat / 5x3 / 60%
Narrow: Bench Press / 5x4 / 65%
Snatch: Deadlift / 4x4 / 60%

## Day 3
Stop: Squat / 5x3 / 70%
Incline: Bench Press / 5x5 / 55%
// Romanian Deadlift. Straight back. Slight bent in knees. Push butt backwards.
Romanian: Deadlift / 4x3 / 65%


# Week 48 - x2
## Day 1
// Knees follow toes. Depth. Turn.
Squat / 2x3 @7, 2x2 @8, 2x1 @8
// Bracing. Elbows under bar.
Bench Press / 2x3 @7, 2x2 @8, 2x1 @8
// Bracing. Patience in the bottom. Step through the floor.
Deadlift / 2x3, 2x2, 1x1 / @7

## Day 2
Tempo: Squat / 5x3 / 57.5%
Narrow: Bench Press / 5x5 / 65%
Snatch: Deadlift / 5x4 / 62.5%

## Day 3
Stop: Squat / 5x4 / 62.5%
Medium: Bench Press / 5x4 / 57.5%
// Romanian Deadlift. Straight back. Slight bent in knees. Push butt backwards.
Romanian: Deadlift / 4x4 / 60%

## Day 4 (Frivillig)
Front: Squat / 2x3 55%, 3x2 60%
// Bracing. Elbows under bar. Stop on the chest. Perfect technique.
Bench Press / 1x8 50%, 1x7 60%, 1x6 62.5%, 1x5 68%, 1x4 75%, 1x3 80%, 1x2 85%, 1x1 92.5%, 1x2 85%, 1x3 80%, 1x4 75%
Deadlift / 3x3 80%, 2x2 84%


# Week 49 - Meet x1
## Day 1
// Perfect explosive technique. Knees follow toes. Depth. Turn.
Squat / 1x5 60%, 1x4 70%, 1x3 77.5%, 1x2 85%, 2x1 93%
// Perfect explosive technique. Pause on the chest. Bracing. Elbows under bar.
Bench Press / 1x5 60%, 1x4 70%, 1x3 77.5%, 1x2 85%, 3x1 93%
// Perfect technique. Bracing. Patience in the bottom. Step through the floor.
Deadlift / 1x5 60%, 1x4 70%, 1x3 77.5%, 1x2 85%, 1x1 93%

## Day 2
Squat / 1x5 55%, 1x4 65%, 1x3 70%, 1x2 75%, 1x1 80%
Bench Press / 1x5 55%, 1x4 65%, 1x3 70%, 1x2 75%, 1x1 80%
Deadlift / 1x5 55%, 1x4 65%, 1x3 70%, 1x2 75%, 1x1 80%

## Day 3 - 1RM Test
// Make sure to be a bit conservative on the first and second lift to get a good start.
Competition: Squat / 1x1 92.5%+ @7+, 1x1 97.5%+ @8+, 1x1 102.5%+ @9.5+ / warmup: 1x5 30%, 1x5 50%, 1x5 60%, 1x3 65%, 1x1 80%, 1x1 90%
// Make sure to be a bit conservative on the first and second lift to get at good start.
Competition: Bench Press / 1x1 92.5%+ @7+, 1x1 97.5%+ @8+, 1x1 102.5%+ @9.5+ / warmup: 1x5 30%, 1x5 50%, 1x5 60%, 1x3 65%, 1x1 80%, 1x1 90%
// Make sure to be a bit conservative on the first and second lift to get at good start.
Competition: Deadlift / 1x1 92.5%+ @7+, 1x1 97.5%+ @8+, 1x1 102.5%+ @9.5+ / warmup: 1x5 30%, 1x5 50%, 1x5 60%, 1x3 65%, 1x1 80%, 1x1 90%
`;

export function toLocalIsoDate(ts = Date.now()) {
  const d = new Date(Number(ts) || Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function formatTmDateShort(isoOrTs) {
  if (!isoOrTs) return "";
  const months = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
  if (typeof isoOrTs === "string" && /^\d{4}-\d{2}-\d{2}/.test(isoOrTs)) {
    const [, m, d] = isoOrTs.slice(0, 10).split("-");
    return `${parseInt(d, 10)}. ${months[Math.max(0, Math.min(11, parseInt(m, 10) - 1))]}`;
  }
  const dt = new Date(Number(isoOrTs));
  if (Number.isNaN(dt.getTime())) return "";
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${dt.getDate()}. ${months[dt.getMonth()]} kl. ${hh}:${mm}`;
}

export function ensureProgramData(state) {
  state.labSettings = state.labSettings || {};
  if (!state.labSettings.programData || typeof state.labSettings.programData !== "object") {
    state.labSettings.programData = {
      templates: [
        {
          id: "tpl_default_7w",
          name: "Styrke 7-ugers blok (Uge 43–49)",
          text: DEFAULT_LIFTOSCRIPT_TEMPLATE,
          roundStepKg: 2.5,
          updatedAt: Date.now()
        }
      ],
      activeTemplateByTeam: {},
      trainingMaxes: {},
      kioskPin: "1234",
      programLogoDataUrl: "",
      showWarmupOnPrint: false
    };
  }
  const pd = state.labSettings.programData;
  if (!Array.isArray(pd.templates) || !pd.templates.length) {
    pd.templates = [{
      id: "tpl_default_7w",
      name: "Styrke 7-ugers blok (Uge 43–49)",
      text: DEFAULT_LIFTOSCRIPT_TEMPLATE,
      roundStepKg: 2.5,
      updatedAt: Date.now()
    }];
  }
  if (!pd.activeTemplateByTeam || typeof pd.activeTemplateByTeam !== "object") pd.activeTemplateByTeam = {};
  if (!pd.trainingMaxes || typeof pd.trainingMaxes !== "object") pd.trainingMaxes = {};
  if (!pd.kioskPin) pd.kioskPin = "1234";
  return pd;
}

export function normalizeLiftKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function resolveBaseModuleId(exerciseName) {
  const raw = String(exerciseName || "").trim();
  const basePart = raw.includes(":") ? raw.split(":").slice(1).join(":").trim() : raw;
  const low = basePart.toLowerCase();
  if (low.includes("front squat")) return "front_squat";
  if (low.includes("squat")) return "back_squat";
  if (low.includes("trap bar")) return "trap_bar_deadlift";
  if (low.includes("deadlift") || low.includes("dødløft")) return "deadlift";
  if (low.includes("bench") || low.includes("bænk")) return "bench_press";
  if (low.includes("military") || low.includes("ohp") || low.includes("overhead")) return "military_press";
  if (low.includes("hip thrust")) return "hip_thrust";
  if (low.includes("chin") || low.includes("pull-up") || low.includes("pullup")) return "pull_ups";
  if (low.includes("push-up") || low.includes("pushup")) return "push_ups";
  return null;
}

export function getBaseLiftLabel(modId) {
  const map = {
    back_squat: "Squat",
    bench_press: "Bench Press",
    deadlift: "Deadlift",
    military_press: "Military Press",
    front_squat: "Front Squat",
    trap_bar_deadlift: "Trap Bar Deadlift",
    hip_thrust: "Hip Thrust"
  };
  return map[modId] || "";
}

/**
 * Finder seneste låste Test-1RM inkl. dato og testnavn (sorteret kronologisk på testdato + updatedAt).
 */
export function getLatestLockedTest1RMInfo(athlete, modId) {
  if (!athlete || !modId) return null;
  const valid = [];
  for (const t of athlete.tests || []) {
    if (!t || t.invalidTest) continue;
    const v = Number(t.metrics?.[`${modId}_e1rm`]);
    if (Number.isFinite(v) && v > 0) {
      valid.push({
        kg: v,
        dateIso: String(t.date || "").slice(0, 10),
        updatedAt: Number(t.updatedAt) || 0,
        roundLabel: String(t.roundLabel || t.name || "Test").trim(),
        testId: t.id || ""
      });
    }
  }
  if (!valid.length) return null;
  valid.sort((a, b) => {
    if (a.dateIso && b.dateIso && a.dateIso !== b.dateIso) {
      return a.dateIso.localeCompare(b.dateIso);
    }
    return a.updatedAt - b.updatedAt;
  });
  return valid[valid.length - 1];
}

export function getLockedTest1RM(athlete, modId) {
  return getLatestLockedTest1RMInfo(athlete, modId)?.kg ?? null;
}

/**
 * Afgør kronologisk om en testrunde (fx en Midtvejs-test) er nyere end en manuel TM-justering.
 */
export function isTestNewerThanTm(testInfo, tmEntry) {
  if (!tmEntry || !(Number(tmEntry.kg) > 0)) return Boolean(testInfo);
  if (!testInfo) return false;
  const tmDate = String(tmEntry.dateIso || toLocalIsoDate(tmEntry.updatedAt)).slice(0, 10);
  const tstDate = String(testInfo.dateIso || "").slice(0, 10);
  if (tstDate && tmDate) {
    if (tstDate > tmDate) return true;
    if (tstDate < tmDate) return false;
    return (Number(testInfo.updatedAt) || 0) > (Number(tmEntry.updatedAt) || 0);
  }
  return (Number(testInfo.updatedAt) || 0) > (Number(tmEntry.updatedAt) || 0);
}

/**
 * Gemmer en ny TM-værdi med tidsstempel, dato, metode, note og rullende historik (op til 15 punkter).
 */
export function recordAthleteTmUpdate(programData, athleteId, exerciseName, { kg, method = "direct", note = "", ts = Date.now() } = {}) {
  if (!programData || !athleteId || !exerciseName) return null;
  const cleanKg = Number(kg);
  if (!Number.isFinite(cleanKg) || cleanKg <= 0) return null;

  programData.trainingMaxes = programData.trainingMaxes || {};
  programData.trainingMaxes[athleteId] = programData.trainingMaxes[athleteId] || {};

  const exKey = normalizeLiftKey(exerciseName);
  const prev = programData.trainingMaxes[athleteId][exKey];
  const prevHist = Array.isArray(prev?.history) ? [...prev.history] : [];
  if (prev && Number(prev.kg) > 0 && !prevHist.length) {
    prevHist.push({
      kg: Number(prev.kg),
      updatedAt: Number(prev.updatedAt) || ts - 1000,
      dateIso: prev.dateIso || toLocalIsoDate(prev.updatedAt || ts - 1000),
      method: prev.method || "adjust",
      note: prev.note || ""
    });
  }

  const dateIso = toLocalIsoDate(ts);
  const logItem = {
    kg: cleanKg,
    updatedAt: ts,
    dateIso,
    method,
    note: String(note || "").trim()
  };
  const history = [...prevHist, logItem].slice(-15);

  const nextEntry = {
    kg: cleanKg,
    isIndependent: exerciseName.includes(":"),
    updatedAt: ts,
    dateIso,
    method,
    note: logItem.note,
    history
  };
  programData.trainingMaxes[athleteId][exKey] = nextEntry;
  return nextEntry;
}

/**
 * Beregner ny 1RM / TM ud fra et AMRAP- eller RPE-sæt (fx 80 kg x 8 reps @ RPE 9).
 */
export function calculateRecalibrated1RM({ weightKg, reps, rpe = 10, formula = "epley", roundStep = 2.5 } = {}) {
  const w = Number(String(weightKg ?? "").replace(",", "."));
  const r = Number(String(reps ?? "").replace(",", "."));
  const rpeNum = rpe === "" || rpe === null || rpe === undefined ? 10 : Number(String(rpe).replace(",", "."));
  if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(r) || r < 1) return null;

  const rir = Number.isFinite(rpeNum) && rpeNum >= 5 && rpeNum <= 10 ? Math.max(0, 10 - rpeNum) : 0;
  const effReps = r + rir;
  const raw1rm = effReps <= 1 ? w : computeEstimated1RM(w, effReps, formula);
  if (!Number.isFinite(raw1rm) || raw1rm <= 0) return null;

  const tm100 = roundWeightKg(raw1rm, roundStep);
  const tm95 = roundWeightKg(raw1rm * 0.95, roundStep);
  const rpeTxt = rir > 0 ? ` @RPE ${rpeNum}` : " (AMRAP)";
  const summaryNote = `${w} kg × ${r}${rpeTxt}`;

  return {
    raw1rm: +raw1rm.toFixed(1),
    tm100,
    tm95,
    effReps,
    summaryNote
  };
}

/**
 * Tidsbestemt TM-opslag:
 * - Hovedløft: Sammenligner seneste låste Test-1RM med seneste manuelle/AMRAP TM — det nyeste vinder!
 * - Varianter (fx "Narrow: Bench Press"): Bruger eget TM hvis løsrevet, ellers arver det hovedløftets aktuelle TM.
 */
export function resolveAthleteTM(athlete, exerciseName, programData) {
  const athMap = programData?.trainingMaxes?.[athlete?.id] || {};
  const exKey = normalizeLiftKey(exerciseName);
  const modId = resolveBaseModuleId(exerciseName);
  const baseLabel = getBaseLiftLabel(modId);
  const baseKey = normalizeLiftKey(baseLabel);
  const testInfo = getLatestLockedTest1RMInfo(athlete, modId);
  const test1rm = testInfo?.kg ?? null;

  const isVariant = exerciseName.includes(":") && exKey !== baseKey;

  // 1. Hvis det er en variant med sit eget selvstændige TM
  if (isVariant && athMap[exKey] && Number(athMap[exKey].kg) > 0) {
    const entry = athMap[exKey];
    return {
      tmKg: Number(entry.kg),
      source: "independent",
      test1rm,
      testInfo,
      tmEntry: entry,
      updatedAt: entry.updatedAt || null,
      dateIso: entry.dateIso || "",
      statusText: `Eget TM · ${formatTmDateShort(entry.updatedAt || entry.dateIso)}${entry.note ? ` (${entry.note})` : ""}`,
      history: Array.isArray(entry.history) ? entry.history : [],
      baseModId: modId,
      exKey,
      baseKey
    };
  }

  // 2. Find hovedløftets gældende TM (nyeste af Test-1RM vs. manuel/AMRAP justering)
  const baseEntry = (!isVariant ? athMap[exKey] : null) || (baseKey ? athMap[baseKey] : null);
  const hasBaseEntry = Boolean(baseEntry && Number(baseEntry.kg) > 0);

  if (hasBaseEntry && !isTestNewerThanTm(testInfo, baseEntry)) {
    return {
      tmKg: Number(baseEntry.kg),
      source: isVariant ? "inherited_tm" : "adjusted",
      test1rm,
      testInfo,
      tmEntry: baseEntry,
      updatedAt: baseEntry.updatedAt || null,
      dateIso: baseEntry.dateIso || "",
      statusText: isVariant
        ? `Arver hovedløft (${formatTmDateShort(baseEntry.dateIso || baseEntry.updatedAt)})`
        : `Justeret ${formatTmDateShort(baseEntry.updatedAt || baseEntry.dateIso)}${baseEntry.note ? ` · ${baseEntry.note}` : ""}`,
      history: Array.isArray(baseEntry.history) ? baseEntry.history : [],
      baseModId: modId,
      exKey,
      baseKey
    };
  }

  if (testInfo) {
    const supersededOldTm = hasBaseEntry && isTestNewerThanTm(testInfo, baseEntry);
    return {
      tmKg: testInfo.kg,
      source: supersededOldTm ? "test_1rm_newer" : "test_1rm",
      test1rm,
      testInfo,
      tmEntry: baseEntry || null,
      updatedAt: testInfo.updatedAt || null,
      dateIso: testInfo.dateIso || "",
      statusText: supersededOldTm
        ? `Opdateret fra ny test: ${testInfo.roundLabel} (${formatTmDateShort(testInfo.dateIso)})`
        : `Fra test: ${testInfo.roundLabel}${testInfo.dateIso ? ` (${formatTmDateShort(testInfo.dateIso)})` : ""}`,
      history: Array.isArray(baseEntry?.history) ? baseEntry.history : [],
      baseModId: modId,
      exKey,
      baseKey
    };
  }

  return {
    tmKg: null,
    source: "none",
    test1rm: null,
    testInfo: null,
    tmEntry: null,
    updatedAt: null,
    dateIso: "",
    statusText: "Ingen test endnu — tast TM eller brug 1RM-beregner",
    history: [],
    baseModId: modId,
    exKey,
    baseKey
  };
}

export function roundWeightKg(kg, step = 2.5) {
  if (!Number.isFinite(kg) || kg <= 0) return null;
  const s = Number(step) > 0 ? Number(step) : 2.5;
  return Math.round(kg / s) * s;
}

function parseSetSegment(seg, fallbackPct = null, fallbackRpe = null) {
  const s = seg.trim();
  if (!s) return null;
  const srMatch = s.match(/(\d+)\s*x\s*(\d+(?:-\d+)?\+?)/i);
  const sets = srMatch ? parseInt(srMatch[1], 10) : 1;
  const reps = srMatch ? srMatch[2] : s;

  const pctMatch = s.match(/(\d+(?:[.,]\d+)?)\s*%\+?/);
  const pct = pctMatch ? parseFloat(pctMatch[1].replace(",", ".")) : fallbackPct;

  const rpeMatch = s.match(/@\s*(\d+(?:[.,]\d+)?\+?)/);
  const rpe = rpeMatch ? rpeMatch[1].replace(",", ".") : fallbackRpe;

  const isAmrap = /\(AMRAP\)/i.test(s) || /\+/.test(reps);
  return { sets, reps, pct, rpe, isAmrap, raw: s };
}

export function parseProgramTemplate(text) {
  const lines = String(text || "").split(/\r?\n/);
  const weeks = [];
  let curWeek = null;
  let curDay = null;
  let pendingNotes = [];
  const exLookup = new Map();

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("# ") || (line.startsWith("#") && !line.startsWith("##"))) {
      const title = line.replace(/^#+\s*/, "").trim();
      curWeek = { id: `wk_${weeks.length + 1}`, title, days: [] };
      weeks.push(curWeek);
      curDay = null;
      pendingNotes = [];
      continue;
    }

    if (line.startsWith("##")) {
      const title = line.replace(/^#+\s*/, "").trim();
      if (!curWeek) {
        curWeek = { id: "wk_1", title: "Uge 1", days: [] };
        weeks.push(curWeek);
      }
      const isOptional = /\b(frivillig|optional|ekstra|bonus)\b/i.test(title);
      curDay = { id: `day_${curWeek.days.length + 1}`, title, isOptional, exercises: [] };
      curWeek.days.push(curDay);
      pendingNotes = [];
      continue;
    }

    if (line.startsWith("//")) {
      const note = line.replace(/^\/\/\s*/, "").replace(/\*\*/g, "").trim();
      if (note) pendingNotes.push(note);
      continue;
    }

    if (!curWeek) {
      curWeek = { id: "wk_1", title: "Uge 1", days: [] };
      weeks.push(curWeek);
    }
    if (!curDay) {
      curDay = { id: "day_1", title: "Dag 1", isOptional: false, exercises: [] };
      curWeek.days.push(curDay);
    }

    const parts = line.split("/").map((p) => p.trim()).filter(Boolean);
    if (!parts.length) continue;

    const exName = parts[0];
    let setSpecStr = parts[1] || "";
    let globalPct = null;
    let globalRpe = null;
    let warmupStr = "";

    if (setSpecStr.startsWith("...")) {
      const refName = setSpecStr.slice(3).trim().toLowerCase();
      const refEx = exLookup.get(refName);
      if (refEx) {
        setSpecStr = refEx._rawSetSpec || "";
        if (!warmupStr && refEx._rawWarmup) warmupStr = refEx._rawWarmup;
      }
    }

    for (let i = 2; i < parts.length; i++) {
      const pt = parts[i];
      if (/^warmup\s*:/i.test(pt)) {
        warmupStr = pt.replace(/^warmup\s*:/i, "").trim();
      } else {
        const pm = pt.match(/(\d+(?:[.,]\d+)?)\s*%\+?/);
        if (pm) globalPct = parseFloat(pm[1].replace(",", "."));
        const rm = pt.match(/@\s*(\d+(?:[.,]\d+)?\+?)/);
        if (rm) globalRpe = rm[1].replace(",", ".");
      }
    }

    const setGroups = setSpecStr
      .split(",")
      .map((seg) => parseSetSegment(seg, globalPct, globalRpe))
      .filter(Boolean);

    const warmupGroups = warmupStr
      ? warmupStr.split(",").map((seg) => parseSetSegment(seg, null, null)).filter(Boolean)
      : [];

    const exObj = {
      name: exName,
      baseModId: resolveBaseModuleId(exName),
      isVariant: exName.includes(":"),
      note: pendingNotes.join(" · "),
      setGroups,
      warmupGroups,
      _rawSetSpec: setSpecStr,
      _rawWarmup: warmupStr
    };

    exLookup.set(exName.toLowerCase(), exObj);
    curDay.exercises.push(exObj);
    pendingNotes = [];
  }

  const variantsMap = new Map();
  for (const wk of weeks) {
    for (const d of wk.days) {
      for (const ex of d.exercises) {
        if (ex.isVariant && ex.baseModId && !variantsMap.has(normalizeLiftKey(ex.name))) {
          variantsMap.set(normalizeLiftKey(ex.name), {
            name: ex.name,
            key: normalizeLiftKey(ex.name),
            baseModId: ex.baseModId
          });
        }
      }
    }
  }

  return {
    weeks,
    variants: Array.from(variantsMap.values())
  };
}
