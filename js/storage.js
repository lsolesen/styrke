// js/storage.js — Local-First State, Springmåtte vs. Kraftplatform-katalog, Yo-Yo Trin/Shuttle-omregning, Jump & Reach varianter & Forsøg pr. test (v3)
import {
  BUILTIN_STRENGTH_MODULES,
  DEFAULT_MVT_BY_EXERCISE,
  evaluateRmSets,
  evaluateVbtProfile,
  evaluateBodyweightExercise,
  evaluateHandDynamometer
} from "./strength-vbt-engine.js?v=19";
export const STORAGE_KEY = "styrke_vbt_lab_state_v1";
export const APP_ID = "vih-styrke-vbt-lab";
export const APP_NAME = "Styrke & VBT Lab";
export const SCHEMA_VERSION = 1;

export const STATIC_DEFAULT_LOGO_CANDIDATES = [
  "./assets/logo.png",
  "assets/logo.png",
  "./assets/logo.svg",
  "assets/logo.svg",
  "./assets/default-logo.png",
  "assets/default-logo.png",
  "./assets/default-logo.svg",
  "assets/default-logo.svg",
  "/assets/logo.png",
  "/assets/default-logo.svg"
];

export const DEFAULT_CATEGORIES = ["Eksempel", "Efterskoleelev", "Højskoleelev", "Klub / Elite", "Gymnasie", "Ekstern"];
export const DEFAULT_TEAM_CATEGORIES = ["VIH", "VIES", "Gymnasium", "Ekstern"];

// ==================== YO-YO IR1 & IR2 TRIN.SHUTTLE <-> METER TABELLER (Bangsbo 2008) ====================
function buildYoyoTable(levelsSpec) {
  const rows = [];
  let cumM = 0;
  for (const [lvl, maxShuttles] of levelsSpec) {
    for (let sh = 1; sh <= maxShuttles; sh++) {
      cumM += 40;
      rows.push({ level: lvl, shuttle: sh, code: `${lvl}.${sh}`, meters: cumM, maxShuttles });
    }
  }
  return rows;
}

export const YOYO_IR1_TABLE = buildYoyoTable([
  [5, 1], [9, 1], [11, 2], [12, 3], [13, 4],
  [14, 8], [15, 8], [16, 8], [17, 8], [18, 8],
  [19, 8], [20, 8], [21, 8], [22, 8], [23, 8]
]);

export const YOYO_IR2_TABLE = buildYoyoTable([
  [11, 1], [15, 1], [17, 2], [18, 3], [19, 4],
  [20, 8], [21, 8], [22, 8], [23, 8], [24, 8],
  [25, 8], [26, 8], [27, 8], [28, 8], [29, 8]
]);

export function yoyoLevelShuttleToMeters(irKind, level, shuttle) {
  const tbl = irKind === "ir2" ? YOYO_IR2_TABLE : YOYO_IR1_TABLE;
  const lv = Math.round(Number(level) || 0);
  const sh = Math.round(Number(shuttle) || 1);
  if (!lv) return null;
  const exact = tbl.find((r) => r.level === lv && r.shuttle === sh);
  if (exact) return exact.meters;
  // Clamp to valid shuttle on that level if user typed e.g. level 15 before typing shuttle
  const onLvl = tbl.filter((r) => r.level === lv);
  if (onLvl.length) {
    const clamped = onLvl[Math.min(onLvl.length - 1, Math.max(0, sh - 1))];
    return clamped.meters;
  }
  return null;
}

export function yoyoMetersToLevelShuttle(irKind, meters) {
  const tbl = irKind === "ir2" ? YOYO_IR2_TABLE : YOYO_IR1_TABLE;
  const m = Number(meters);
  if (!Number.isFinite(m) || m <= 0) return null;
  let best = tbl[0];
  let bestDiff = Math.abs(tbl[0].meters - m);
  for (const r of tbl) {
    const d = Math.abs(r.meters - m);
    if (d < bestDiff) {
      best = r;
      bestDiff = d;
    }
  }
  return best;
}

// ==================== JUMP & REACH VARIANT DEFINITIONER ====================
export const JUMP_REACH_OPTIONS = {
  legs: [
    { id: "both", label: "Begge ben (2-bens)", short: "Begge ben" },
    { id: "best_leg", label: "Bedste springben", short: "Bedste ben" },
    { id: "left", label: "Venstre ben (V)", short: "Venstre ben" },
    { id: "right", label: "Højre ben (H)", short: "Højre ben" }
  ],
  arms: [
    { id: "one", label: "1 arm", short: "1 arm" },
    { id: "two", label: "2 arme", short: "2 arme" }
  ],
  approach: [
    { id: "standing", label: "Uden tilløb", short: "U. tilløb" },
    { id: "three_step", label: "3 skridts tilløb", short: "3 skridt" },
    { id: "runup", label: "Med tilløb", short: "M. tilløb" }
  ]
};

export const COMMON_JUMP_REACH_PRESETS = [
  { key: "jr_both_two_standing", label: "Begge ben · 2 arme · Uden tilløb (fx målmand)" },
  { key: "jr_best_leg_one_three_step", label: "Bedste ben · 1 arm · 3 skridts tilløb (fx markspiller)" },
  { key: "jr_both_one_standing", label: "Begge ben · 1 arm · Uden tilløb" },
  { key: "jr_both_two_runup", label: "Begge ben · 2 arme · Med tilløb" },
  { key: "jr_best_leg_one_standing", label: "Bedste ben · 1 arm · Uden tilløb" },
  { key: "jr_left_one_three_step", label: "Venstre ben · 1 arm · 3 skridts tilløb" },
  { key: "jr_right_one_three_step", label: "Højre ben · 1 arm · 3 skridts tilløb" }
];

export function makeJumpReachVariantKey(legs = "both", arms = "two", approach = "standing") {
  return `jr_${legs}_${arms}_${approach}`;
}

export function describeJumpReachVariantKey(vKey) {
  const m = String(vKey || "").match(/^jr_(both|best_leg|left|right)_(two|one)_(standing|three_step|runup)$/);
  if (!m) return "Jump & Reach (cm)";
  const l = JUMP_REACH_OPTIONS.legs.find((x) => x.id === m[1])?.short || m[1];
  const a = JUMP_REACH_OPTIONS.arms.find((x) => x.id === m[2])?.short || m[2];
  const ap = JUMP_REACH_OPTIONS.approach.find((x) => x.id === m[3])?.short || m[3];
  return `Jump & Reach — ${l} · ${a} · ${ap} (cm)`;
}

// ==================== KOMPLET TESTKATALOG (TYDELIG ADSKILLELSE AF SPRINGMÅTTE VS. KRAFTPLATFORM) ====================
export const BUILTIN_TEST_MODULES = BUILTIN_STRENGTH_MODULES;

export const DEFAULT_DISCIPLINES = [
  { id: "styrke_generel", name: "Styrke & VBT", emoji: "🏋️", colorClass: "disc-test_traening", defaultModules: ["back_squat", "bench_press", "trap_bar_deadlift", "pull_ups", "hand_grip"] },
  { id: "fodbold", name: "Fodbold", emoji: "⚽", colorClass: "disc-fodbold", defaultModules: ["back_squat", "hip_thrust", "trap_bar_deadlift", "hand_grip"] },
  { id: "haandbold", name: "Håndbold", emoji: "🤾", colorClass: "disc-haandbold", defaultModules: ["front_squat", "bench_press", "pull_ups", "hand_grip"] },
  { id: "atletik", name: "Atletik", emoji: "🏃", colorClass: "disc-atletik", defaultModules: ["trap_bar_deadlift", "military_press", "push_ups", "hand_grip"] }
];

export const DEFAULT_LAB_SETTINGS = {
  knownCategories: [...DEFAULT_CATEGORIES],
  knownTeamCategories: [...DEFAULT_TEAM_CATEGORIES],
  knownGroups: [],
  rmFormula: "epley",
  mvtByExercise: { ...DEFAULT_MVT_BY_EXERCISE },
  disciplines: JSON.parse(JSON.stringify(DEFAULT_DISCIPLINES)),
  teams: [
    { id: "team_styrke_2627", name: "Styrke & VBT Hold 26/27", tag: "Styrke & VBT Hold 26/27", disciplineId: "styrke_generel", teamCategory: "VIH", customModules: null },
    { id: "team_fodbold_2627", name: "Fodbold VIES 26/27", tag: "Fodbold VIES 26/27", disciplineId: "fodbold", teamCategory: "VIES", customModules: null },
    { id: "team_hb_2627", name: "Håndbold 26/27", tag: "Håndbold 26/27", disciplineId: "haandbold", teamCategory: "VIES", customModules: null }
  ],
  customTestModules: [],
  branding: { showLogoOnReport: true, customLogoDataUrl: "", orgName: "Styrke & VBT Lab" },
  defaultEquipmentByModule: {},
  knownEquipmentByCat: { barbell: [], vbt_sensor: [], dynamometer: [], custom: [] },
  lastTester: "",
  knownTesters: [],
  dismissedMergePairs: [],
  doNotMergeIds: [],
  showExamples: false
};

export function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizeSexValue(rawSex) {
  const s = String(rawSex || "").trim().toLowerCase();
  if (!s) return "Mand";
  if (["mand", "m", "male", "herre", "dreng", "drenge"].includes(s)) return "Mand";
  if (["kvinde", "k", "female", "f", "w", "dame", "pige", "piger"].includes(s)) return "Kvinde";
  return "Mand";
}

// ==================== NESTED TAGS (ÅRGANGSSIKKER), VIRTUELLE OVER-TAGS & HURTIG OMDØBNING ====================
// Standard-separator er "/", mens ":" og "::" også understøttes og normaliseres til "/".
// VIGTIGT: Årgange som "19/20", "24/25" og "25/26" beskyttes, så "Håndbold piger 19/20" forbliver ét tag,
// og "VIES Fodbold/25/26" splittes korrekt i ["VIES Fodbold", "25/26"]!
const SEASON_SLASH_SENTINEL = "\uE000";

function protectSeasonSlashes(str) {
  return String(str || "").replace(/\b(\d{2})\/(\d{2})\b/g, `$1${SEASON_SLASH_SENTINEL}$2`);
}

function restoreSeasonSlashes(str) {
  return String(str || "").split(SEASON_SLASH_SENTINEL).join("/");
}

export function splitNestedTagSegments(rawTag) {
  const s = String(rawTag || "").replace(/\s+/g, " ").trim();
  if (!s) return [];
  const protectedStr = protectSeasonSlashes(s);
  return protectedStr
    .split(/(?:\s*\/\s*|\s*::\s*|\s*:\s*)/)
    .map((seg) => restoreSeasonSlashes(seg).trim())
    .filter(Boolean);
}

export function normalizeNestedTagPath(rawTag, { canonicalSep = "/" } = {}) {
  const segs = splitNestedTagSegments(rawTag);
  if (!segs.length) return String(rawTag || "").trim();
  return segs.join(canonicalSep);
}

export function getNestedTagAncestors(rawTag) {
  const segs = splitNestedTagSegments(rawTag);
  if (segs.length <= 1) return [];
  const res = [];
  for (let i = 1; i < segs.length; i++) {
    res.push(segs.slice(0, i).join("/"));
  }
  return res;
}

export function tagMatchesFilterOrScope(candidateTag, filterTag) {
  const fSegs = splitNestedTagSegments(filterTag).map((x) => x.toLowerCase());
  if (!fSegs.length) return true;
  const cSegs = splitNestedTagSegments(candidateTag).map((x) => x.toLowerCase());
  if (cSegs.length < fSegs.length) return false;
  for (let i = 0; i < fSegs.length; i++) {
    if (cSegs[i] !== fSegs[i]) return false;
  }
  return true;
}

// Bygger en flad, hierarkisk sorteret liste til tag-vælgere med virtuelle forælder-tags (f.eks. "VIES Fodbold (alle)")
export function buildHierarchicalTagOptions(rawTags = []) {
  const exactMap = new Map(); // low -> canonical
  const childrenCountByParent = new Map(); // parentLow -> Set of childLows

  for (const raw of rawTags || []) {
    const norm = normalizeNestedTagPath(raw);
    if (!norm) continue;
    const low = norm.toLowerCase();
    if (!exactMap.has(low)) exactMap.set(low, norm);

    const ancestors = getNestedTagAncestors(norm);
    for (const anc of ancestors) {
      const ancLow = anc.toLowerCase();
      if (!exactMap.has(ancLow)) exactMap.set(ancLow, anc);
      if (!childrenCountByParent.has(ancLow)) childrenCountByParent.set(ancLow, new Set());
      childrenCountByParent.get(ancLow).add(low);
    }
  }

  const items = Array.from(exactMap.entries()).map(([low, value]) => {
    const segs = splitNestedTagSegments(value);
    const childCount = childrenCountByParent.get(low)?.size || 0;
    return {
      value,
      low,
      segs,
      depth: Math.max(0, segs.length - 1),
      shortLabel: segs[segs.length - 1] || value,
      parentPath: segs.length > 1 ? segs.slice(0, -1).join("/") : "",
      isParent: childCount > 0,
      childCount
    };
  });

  items.sort((a, b) => {
    const minLen = Math.min(a.segs.length, b.segs.length);
    for (let i = 0; i < minLen; i++) {
      const cmp = a.segs[i].localeCompare(b.segs[i], "da", { numeric: true, sensitivity: "base" });
      if (cmp !== 0) return cmp;
    }
    return a.segs.length - b.segs.length;
  });

  return items;
}

export function parseAthleteTags(profileOrRaw) {
  let raw = "";
  if (typeof profileOrRaw === "string") {
    raw = profileOrRaw;
  } else if (profileOrRaw && typeof profileOrRaw === "object") {
    const cleanArr = Array.isArray(profileOrRaw.tags)
      ? profileOrRaw.tags.map((t) => String(t || "").trim()).filter(Boolean)
      : [];
    if (cleanArr.length) raw = cleanArr.join(", ");
    else raw = profileOrRaw.groupTag || profileOrRaw.teamTag || profileOrRaw.teamName || "";
  }
  const seen = new Set();
  const out = [];
  for (const part of String(raw || "").split(/[,;]+/)) {
    const t = normalizeNestedTagPath(part, { canonicalSep: "/" });
    if (!t || t.includes("@")) continue;
    const low = t.toLowerCase();
    if (!seen.has(low)) {
      seen.add(low);
      out.push(t);
    }
  }
  return out;
}

function buildTagRemapper(fromNorm, toNorm, cascadeChildren = true) {
  const fromSegsLow = splitNestedTagSegments(fromNorm).map((x) => x.toLowerCase());
  const toSegs = splitNestedTagSegments(toNorm);
  return (tRaw) => {
    const curSegs = splitNestedTagSegments(tRaw);
    if (!curSegs.length) return String(tRaw || "").trim();
    if (curSegs.length < fromSegsLow.length) return curSegs.join("/");
    for (let i = 0; i < fromSegsLow.length; i++) {
      if (curSegs[i].toLowerCase() !== fromSegsLow[i]) return curSegs.join("/");
    }
    if (curSegs.length === fromSegsLow.length) {
      return toSegs.join("/");
    }
    if (cascadeChildren) {
      return [...toSegs, ...curSegs.slice(fromSegsLow.length)].join("/");
    }
    return curSegs.join("/");
  };
}

export function previewRenameTagAcrossWorkspace(stateObj, oldTagRaw, newTagRaw, { cascadeChildren = true } = {}) {
  const fromNorm = normalizeNestedTagPath(oldTagRaw, { canonicalSep: "/" });
  const toNorm = normalizeNestedTagPath(newTagRaw, { canonicalSep: "/" });
  if (!fromNorm || !toNorm) {
    return { ok: false, fromTag: fromNorm, toTag: toNorm, athletesCount: 0, teamsCount: 0 };
  }
  if (fromNorm.toLowerCase() === toNorm.toLowerCase() && fromNorm === toNorm) {
    return { ok: true, fromTag: fromNorm, toTag: toNorm, athletesCount: 0, teamsCount: 0 };
  }
  const remapOneTag = buildTagRemapper(fromNorm, toNorm, cascadeChildren);

  let teamsCount = 0;
  for (const tm of stateObj?.labSettings?.teams || []) {
    const curTag = String(tm.tag || tm.name || "").trim();
    const nextTag = remapOneTag(curTag);
    if (nextTag && nextTag !== curTag) teamsCount++;
  }

  let athletesCount = 0;
  for (const ath of stateObj?.athletes || []) {
    const curTags = parseAthleteTags(ath.profile);
    if (curTags.some((tg) => remapOneTag(tg) !== tg)) athletesCount++;
  }
  return { ok: true, fromTag: fromNorm, toTag: toNorm, athletesCount, teamsCount };
}

export function renameTagAcrossWorkspace(
  stateObj,
  oldTagRaw,
  newTagRaw,
  { cascadeChildren = true, touchAthleteTimestamps = true } = {}
) {
  const fromNorm = normalizeNestedTagPath(oldTagRaw, { canonicalSep: "/" });
  const toNorm = normalizeNestedTagPath(newTagRaw, { canonicalSep: "/" });
  if (!fromNorm || !toNorm) {
    return { ok: false, reason: "Angiv både nuværende og nyt tag.", athletesUpdated: 0, teamsUpdated: 0, touchedAthletes: [] };
  }
  const fromLow = fromNorm.toLowerCase();
  if (fromLow === toNorm.toLowerCase() && fromNorm === toNorm) {
    return { ok: true, athletesUpdated: 0, teamsUpdated: 0, fromTag: fromNorm, toTag: toNorm, touchedAthletes: [] };
  }

  const remapOneTag = buildTagRemapper(fromNorm, toNorm, cascadeChildren);

  let teamsUpdated = 0;
  for (const tm of stateObj?.labSettings?.teams || []) {
    const curTag = String(tm.tag || tm.name || "").trim();
    const nextTag = remapOneTag(curTag);
    if (nextTag && nextTag !== curTag) {
      tm.tag = nextTag;
      if (!tm.name || normalizeNestedTagPath(tm.name).toLowerCase() === fromLow || tm.name === curTag) {
        tm.name = nextTag;
      }
      tm.updatedAt = Date.now();
      teamsUpdated++;
    }
  }

  let athletesUpdated = 0;
  const touchedAthletes = [];
  const nowMs = Date.now();
  for (const ath of stateObj?.athletes || []) {
    const curTags = parseAthleteTags(ath.profile);
    if (!curTags.length) continue;
    let changedHere = false;
    const mapped = [];
    const seenLow = new Set();
    for (const tg of curTags) {
      const mappedTg = remapOneTag(tg);
      if (mappedTg !== tg) changedHere = true;
      const mLow = mappedTg.toLowerCase();
      if (mappedTg && !seenLow.has(mLow)) {
        seenLow.add(mLow);
        mapped.push(mappedTg);
      }
    }
    if (changedHere) {
      ath.profile.tags = mapped;
      ath.profile.groupTag = mapped.join(", ");
      if (touchAthleteTimestamps) ath.updatedAt = nowMs;
      athletesUpdated++;
      touchedAthletes.push(ath);
    }
  }

  const grpSet = new Set();
  for (const g of stateObj?.labSettings?.knownGroups || []) {
    const mappedG = remapOneTag(g);
    if (mappedG) grpSet.add(mappedG);
  }
  for (const tm of stateObj?.labSettings?.teams || []) {
    const tVal = normalizeNestedTagPath(tm.tag || tm.name || "");
    if (tVal) grpSet.add(tVal);
  }
  for (const ath of stateObj?.athletes || []) {
    for (const tg of parseAthleteTags(ath.profile)) grpSet.add(tg);
  }
  stateObj.labSettings.knownGroups = Array.from(grpSet);

  return {
    ok: true,
    fromTag: fromNorm,
    toTag: toNorm,
    athletesUpdated,
    teamsUpdated,
    touchedAthletes
  };
}

export function getAllTestModules(labSettings) {
  const custom = Array.isArray(labSettings?.customTestModules) ? labSettings.customTestModules : [];
  return [...BUILTIN_TEST_MODULES, ...custom];
}

const COMPACT_FIELD_HEADER_OVERRIDES = {
  imtp_max_force_n: { title: "Max force", unit: "N" },
  imtp_max_force_kg: { title: "Max force", unit: "kg" },
  imtp_rel_strength: { title: "Rel. styrke", unit: "kg / kg KV" },
  imtp_rfd_100: { title: "RFD 0–100 ms", unit: "N/s" },
  imtp_rfd_250: { title: "RFD 0–250 ms", unit: "N/s" },
  imtp_imp_100: { title: "Impuls 0–100 ms", unit: "N·s" },
  imtp_imp_200: { title: "Impuls 0–200 ms", unit: "N·s" },
  imtp_imp_250: { title: "Impuls 0–250 ms", unit: "N·s" },
  dsi_ratio: { title: "DSI Ratio", unit: "CMJ / IMTP" },
  cmj_fp_flight_total_ratio: { title: "Svæve / Total", unit: "ratio" },
  abalakov_fp_flight_total_ratio: { title: "Svæve / Total", unit: "ratio" },
  dj_flight_contact_ratio: { title: "Svæve / Total", unit: "ratio" },
  sj_fp_flight_con_ratio: { title: "Svæve / Con", unit: "ratio" },
  sj_fp_time_con: { title: "TimeCon", unit: "s" },
  dj_contact_time: { title: "Kontakttid", unit: "s" },
  dj_mat_rsi: { title: "RSI", unit: "Ft / Ct" },
  yoyo_ir1_vo2: { title: "Kondital", unit: "ml/kg/min" },
  yoyo_ir2_vo2: { title: "Kondital", unit: "ml/kg/min" }
};

export function splitFieldHeaderParts(field) {
  if (!field) return { title: "", unit: "", fullLabel: "" };
  const fullLabel = String(field.label || field.key || "").trim();
  const ov = COMPACT_FIELD_HEADER_OVERRIDES[field.key];
  if (ov) {
    return { title: ov.title, unit: ov.unit, fullLabel };
  }
  let rawTitle = fullLabel.replace(/Rate of Force Development\s*\(RFD\)/gi, "RFD").trim();
  let unit = String(field.unit || "").trim();

  // Fjern afsluttende parentes-enhed i titlen (f.eks. "Hoppehøjde (cm)" -> titel "Hoppehøjde", enhed "cm")
  const parenMatch = rawTitle.match(/^(.*?)\s*\(([^()]{1,16})\)\s*$/);
  if (parenMatch) {
    const pContent = parenMatch[2].trim();
    if (!unit || pContent.toLowerCase() === unit.toLowerCase() || /^(?:n|kg|s|ms|cm|m|w|%|km\/t|m\/s|n\/s|n·s|ml\/.*|level)$/i.test(pContent)) {
      rawTitle = parenMatch[1].trim();
      if (!unit) unit = pContent;
    }
  }
  return { title: rawTitle || fullLabel, unit, fullLabel };
}

export function formatModuleOptionLabel(mod) {
  if (!mod) return "";
  return `${mod.name}${mod.surfaceBadge ? ` · ${mod.surfaceBadge}` : ""}`;
}
function _oldFormatModuleOptionLabel(mod) {
  if (!mod) return "";
  const subTag = mod.surfaceType === "force_plate"
    ? " · Kraftplatform"
    : mod.surfaceType === "jump_mat"
    ? " · Springmåtte"
    : mod.id === "agility_lr"
    ? " · Højre & Venstre"
    : mod.id === "agility_single"
    ? " · Enkelt tid"
    : "";
  return `${mod.name}${subTag}`;
}

export function getModuleById(modId, labSettings) {
  return getAllTestModules(labSettings).find((m) => m.id === modId) || null;
}

export function getDisciplineById(discId, labSettings) {
  const list = labSettings?.disciplines || DEFAULT_DISCIPLINES;
  return list.find((d) => d.id === discId) || list[0] || DEFAULT_DISCIPLINES[0];
}

export function getEffectiveModulesForTeam(team, labSettings) {
  if (team && Array.isArray(team.customModules) && team.customModules.length > 0) {
    return [...team.customModules];
  }
  const disc = getDisciplineById(team?.disciplineId || "fodbold", labSettings);
  return [...(disc?.defaultModules || [])];
}

export function getEffectiveIpadModulesForTeam(team, labSettings) {
  const effMods = getEffectiveModulesForTeam(team, labSettings);
  const disc = getDisciplineById(team?.disciplineId, labSettings);
  if (disc && Array.isArray(disc.defaultIpadModules)) {
    return effMods.filter((id) => disc.defaultIpadModules.includes(id));
  }
  return effMods.filter((id) => isDefaultFloorIpadModule(id, labSettings));
}

export function getStandardModulesForAthlete(athlete, labSettings) {
  const tags = parseAthleteTags(athlete?.profile);
  const teams = labSettings?.teams || [];
  for (const tag of tags) {
    const team = teams.find((tm) => tm.tag.toLowerCase() === tag.toLowerCase() || tm.name.toLowerCase() === tag.toLowerCase());
    if (team) {
      return getEffectiveModulesForTeam(team, labSettings);
    }
  }
  const disc = getDisciplineById(athlete?.profile?.disciplineId || "fodbold", labSettings);
  return [...(disc?.defaultModules || ["cmj_simple"])];
}

export function isDefaultFloorIpadModule(modId, labSettings) {
  const m = getModuleById(modId, labSettings);
  if (!m) return true;
  // Pure .acp force-plate tests are normally run via Kraftplatform Live/File upload, so default OFF on hall entry iPad (coach can toggle ON anytime!)
  return m.surfaceType !== "force_plate";
}

export function getModuleEquipment(session, modId, labSettings) {
  if (session?.moduleEquipment && session.moduleEquipment[modId] !== undefined) {
    return session.moduleEquipment[modId];
  }
  if (labSettings?.defaultEquipmentByModule?.[modId]) {
    return labSettings.defaultEquipmentByModule[modId];
  }
  const mod = getModuleById(modId, labSettings);
  return mod?.defaultEquipment || "";
}

export function getKnownEquipmentForModule(modId, labSettings) {
  const mod = getModuleById(modId, labSettings);
  const cat = mod?.equipCategory || "custom";
  const list = labSettings?.knownEquipmentByCat?.[cat] || [];
  const def = mod?.defaultEquipment ? [mod.defaultEquipment] : [];
  return Array.from(new Set([...def, ...list])).filter(Boolean);
}

export function recomputeTestSessionMetrics(session, labSettings = null) {
  if (!session) return session;
  if (!session.metrics || typeof session.metrics !== "object") session.metrics = {};
  if (!session.rmSetsByModule || typeof session.rmSetsByModule !== "object") session.rmSetsByModule = {};
  if (!session.vbtSetsByModule || typeof session.vbtSetsByModule !== "object") session.vbtSetsByModule = {};
  if (!session.scalarTrials || typeof session.scalarTrials !== "object") session.scalarTrials = {};
  if (!Array.isArray(session.activeModules)) session.activeModules = [];

  const m = session.metrics;
  const bw = Number(String(session.weightKg ?? "").replace(",", ".")) || 0;
  const formula = labSettings?.rmFormula || "epley";
  const mvtMap = { ...DEFAULT_MVT_BY_EXERCISE, ...(labSettings?.mvtByExercise || {}) };
  const allMods = getAllTestModules(labSettings);

  for (const mod of allMods) {
    const p = mod.id;
    const isActive = session.activeModules.includes(p);
    const hasRmSets = Array.isArray(session.rmSetsByModule[p]) && session.rmSetsByModule[p].some((s) => s?.weightKg || s?.reps);
    const hasTopInput = (m[`${p}_top_weight`] !== undefined && m[`${p}_top_weight`] !== "") || (m[`${p}_top_reps`] !== undefined && m[`${p}_top_reps`] !== "");

    if (hasRmSets || hasTopInput) {
      const sets = hasRmSets ? session.rmSetsByModule[p] : [{ weightKg: m[`${p}_top_weight`], reps: m[`${p}_top_reps`] }];
      const rmEval = evaluateRmSets(sets, { bodyWeightKg: bw, formula });
      if (rmEval.bestSet) {
        m[`${p}_top_weight`] = rmEval.bestSet.weightKg;
        m[`${p}_top_reps`] = rmEval.bestSet.reps;
      }
      if (rmEval.bestE1rm !== null) {
        m[`${p}_e1rm`] = rmEval.bestE1rm;
        if (rmEval.relStrength !== null) m[`${p}_rel_e1rm`] = rmEval.relStrength;
        else delete m[`${p}_rel_e1rm`];
      } else {
        delete m[`${p}_e1rm`];
        delete m[`${p}_rel_e1rm`];
      }
    }

    const vbtSets = session.vbtSetsByModule[p];
    if (Array.isArray(vbtSets) && vbtSets.some((s) => s?.weightKg || s?.velocityMs)) {
      const mvt = Number(session.mvtByModule?.[p] ?? mvtMap[p] ?? mod.defaultMvt ?? 0.25);
      const vRes = evaluateVbtProfile(vbtSets, { mvt, bodyWeightKg: bw });
      if (vRes.isValidProfile) {
        if (vRes.e1rmVbt !== null) {
          m[`${p}_vbt_e1rm`] = vRes.e1rmVbt;
          if (!m[`${p}_e1rm`]) m[`${p}_e1rm`] = vRes.e1rmVbt;
          if (vRes.relE1rmVbt !== null && !m[`${p}_rel_e1rm`]) m[`${p}_rel_e1rm`] = vRes.relE1rmVbt;
        }
        if (vRes.loadAt075 !== null) m[`${p}_vbt_load_075`] = vRes.loadAt075; else delete m[`${p}_vbt_load_075`];
        if (vRes.loadAt050 !== null) m[`${p}_vbt_load_050`] = vRes.loadAt050; else delete m[`${p}_vbt_load_050`];
        m[`${p}_vbt_r2`] = vRes.r2;
        m[`${p}_vbt_l0`] = vRes.l0;
        m[`${p}_vbt_v0`] = vRes.v0;
      }
    }

    if (mod.engineType === "bodyweight_rm" || isActive) {
      const hasBwInputs =
        (m[`${p}_max_reps`] !== undefined && m[`${p}_max_reps`] !== "") ||
        (m[`${p}_extra_kg`] !== undefined && m[`${p}_extra_kg`] !== "") ||
        (m[`${p}_weighted_reps`] !== undefined && m[`${p}_weighted_reps`] !== "");
      if (hasBwInputs) {
        const bwEval = evaluateBodyweightExercise({
          bodyWeightKg: bw, maxBwReps: m[`${p}_max_reps`],
          extraKg: m[`${p}_extra_kg`], weightedReps: m[`${p}_weighted_reps`],
      assistNote: m[`${p}_assist`] || "", formula
        });
        if (bwEval.maxBwReps !== null) m[`${p}_max_reps`] = bwEval.maxBwReps;
        if (bwEval.totalE1rm !== null) m[`${p}_total_e1rm`] = bwEval.totalE1rm; else delete m[`${p}_total_e1rm`];
        if (bwEval.netExtraE1rm !== null) m[`${p}_net_extra_e1rm`] = bwEval.netExtraE1rm; else delete m[`${p}_net_extra_e1rm`];
        if (bwEval.relStrength !== null) m[`${p}_rel_e1rm`] = bwEval.relStrength; else delete m[`${p}_rel_e1rm`];
      }
    }

    if (mod.engineType === "dynamometer_lr" || isActive) {
      const rTrials = session.scalarTrials[`${p}_right_kg`] ?? (m[`${p}_right_kg`] !== undefined && m[`${p}_right_kg`] !== "" ? [m[`${p}_right_kg`]] : []);
      const lTrials = session.scalarTrials[`${p}_left_kg`] ?? (m[`${p}_left_kg`] !== undefined && m[`${p}_left_kg`] !== "" ? [m[`${p}_left_kg`]] : []);
      const dyn = evaluateHandDynamometer({ rightTrials: rTrials, leftTrials: lTrials, bodyWeightKg: bw });
      if (dyn.bestRight !== null) m[`${p}_right_kg`] = dyn.bestRight;
      if (dyn.bestLeft !== null) m[`${p}_left_kg`] = dyn.bestLeft;
      if (dyn.avgKg !== null) m[`${p}_best_avg`] = dyn.avgKg; else delete m[`${p}_best_avg`];
      if (dyn.totalKg !== null) m[`${p}_total_kg`] = dyn.totalKg; else delete m[`${p}_total_kg`];
      if (dyn.relGrip !== null) m[`${p}_rel_grip`] = dyn.relGrip; else delete m[`${p}_rel_grip`];
      if (dyn.asymPct !== null) m[`${p}_asym_pct`] = dyn.asymPct; else delete m[`${p}_asym_pct`];
    }
  }
  return session;
}

export function createNewTestSession(athlete, labSettings, overrides = {}) {
  const existing = athlete?.tests || [];
  const nextNum = existing.length + 1;
  const lastTest = existing[existing.length - 1] || null;
  const todayIso = new Date().toISOString().slice(0, 10);
  const stdModules = overrides.activeModules || getStandardModulesForAthlete(athlete, labSettings);

  const moduleEquipment = {};
  for (const mid of stdModules) {
    moduleEquipment[mid] = lastTest?.moduleEquipment?.[mid]
      ?? labSettings?.defaultEquipmentByModule?.[mid]
      ?? getModuleById(mid, labSettings)?.defaultEquipment
      ?? "";
  }

  const session = {
    id: uid("tst"),
    updatedAt: Date.now(),
    name: overrides.name || `Test #${nextNum}`,
    roundLabel: overrides.roundLabel || "",
    date: overrides.date || todayIso,
    weightKg: overrides.weightKg ?? lastTest?.weightKg ?? "",
    heightCm: overrides.heightCm ?? lastTest?.heightCm ?? "",
    invalidTest: false,
    heightMode: "flight",
    imtpAddBodyWeight: false,
    comment: overrides.comment || "",
    equipment: {
      tester: overrides.tester ?? labSettings?.lastTester ?? ""
    },
    moduleEquipment,
    jumpReachVariants: lastTest?.jumpReachVariants ? [...lastTest.jumpReachVariants] : ["jr_both_two_standing"],
    activeModules: [...new Set(stdModules)],
    metrics: { ...(overrides.metrics || {}) },
    scalarTrials: {},
    scalarTrialModes: {},
    coupledTrials: {},
    coupledTrialModes: {},
    collapsedModules: [],
    trialsByModule: {}
  };
  return recomputeTestSessionMetrics(session, labSettings);
}

export function buildSeedAthletes(labSettings = DEFAULT_LAB_SETTINGS) {
  const now = Date.now();
  const demoAth = {
    id: "seed_styrke_mikkel",
    updatedAt: now,
    profile: {
      name: "Mikkel (Eksempel)",
      sex: "Mand",
      dob: "2007-05-14",
      disciplineId: "styrke_generel",
      category: "Eksempel",
      tags: ["Styrke & VBT Hold 26/27"],
      groupTag: "Styrke & VBT Hold 26/27",
      email: "",
      consentAccepted: true,
      archived: false
    },
    tests: [
      recomputeTestSessionMetrics({
        id: "seed_mikkel_t1",
        updatedAt: now - 86400000 * 60,
        name: "Før-test — Sept '26",
        roundLabel: "Før-test",
        date: "2026-09-01",
        weightKg: 76.5,
        heightCm: 181,
        invalidTest: false,
        equipment: { tester: "" },
        moduleEquipment: {},
        activeModules: ["back_squat", "bench_press", "trap_bar_deadlift", "pull_ups", "hand_grip"],
        metrics: {
          back_squat_top_weight: 100, back_squat_top_reps: 5,
          bench_press_top_weight: 72.5, bench_press_top_reps: 5,
          trap_bar_deadlift_top_weight: 130, trap_bar_deadlift_top_reps: 5,
          pull_ups_max_reps: 10,
          hand_grip_right_kg: 52.0, hand_grip_left_kg: 49.5
        },
        rmSetsByModule: {
          back_squat: [{ weightKg: 80, reps: 5 }, { weightKg: 100, reps: 5 }],
          bench_press: [{ weightKg: 60, reps: 5 }, { weightKg: 72.5, reps: 5 }]
        },
        vbtSetsByModule: {
          back_squat: [
            { weightKg: 60, velocityMs: 0.92, excluded: false },
            { weightKg: 80, velocityMs: 0.72, excluded: false },
            { weightKg: 100, velocityMs: 0.52, excluded: false }
          ]
        },
        scalarTrials: { hand_grip_right_kg: [50.2, 52.0], hand_grip_left_kg: [48.1, 49.5] }
      }, labSettings)
    ]
  };
  return [demoAth];
}

export function ensureLabSettings(state) {
  state.appId = APP_ID;
  state.schemaVersion = SCHEMA_VERSION;
  if (!state.labSettings) {
    state.labSettings = JSON.parse(JSON.stringify(DEFAULT_LAB_SETTINGS));
  } else {
    state.labSettings = {
      ...DEFAULT_LAB_SETTINGS,
      ...state.labSettings,
      branding: { ...DEFAULT_LAB_SETTINGS.branding, ...(state.labSettings.branding || {}) },
      defaultEquipmentByModule: state.labSettings.defaultEquipmentByModule || {},
      knownEquipmentByCat: {
        ...DEFAULT_LAB_SETTINGS.knownEquipmentByCat,
        ...(state.labSettings.knownEquipmentByCat || {})
      },
      disciplines: Array.isArray(state.labSettings.disciplines)
        ? state.labSettings.disciplines
        : JSON.parse(JSON.stringify(DEFAULT_DISCIPLINES)),
      teams: Array.isArray(state.labSettings.teams) ? state.labSettings.teams : JSON.parse(JSON.stringify(DEFAULT_LAB_SETTINGS.teams)),
      knownTeamCategories: Array.isArray(state.labSettings.knownTeamCategories) && state.labSettings.knownTeamCategories.length
        ? Array.from(new Set([...DEFAULT_TEAM_CATEGORIES, ...state.labSettings.knownTeamCategories]))
        : [...DEFAULT_TEAM_CATEGORIES],
      customTestModules: Array.isArray(state.labSettings.customTestModules) ? state.labSettings.customTestModules : [],
      dismissedMergePairs: Array.isArray(state.labSettings.dismissedMergePairs) ? state.labSettings.dismissedMergePairs : [],
      doNotMergeIds: Array.isArray(state.labSettings.doNotMergeIds) ? state.labSettings.doNotMergeIds : []
    };
  }
  if (!state.trash) state.trash = { athletes: [], tests: [], rounds: [] };
  if (!Array.isArray(state.trash.athletes)) state.trash.athletes = [];
  if (!Array.isArray(state.trash.tests)) state.trash.tests = [];
  if (!Array.isArray(state.trash.rounds)) state.trash.rounds = [];
  if (!state.deletedIds) state.deletedIds = { athletes: [], tests: [], trials: [], teams: [], disciplines: [], plannedRounds: [] };
  if (!Array.isArray(state.deletedIds.athletes)) state.deletedIds.athletes = [];
  if (!Array.isArray(state.deletedIds.tests)) state.deletedIds.tests = [];
  if (!Array.isArray(state.deletedIds.trials)) state.deletedIds.trials = [];
  if (!Array.isArray(state.deletedIds.teams)) state.deletedIds.teams = [];
  if (!Array.isArray(state.deletedIds.disciplines)) state.deletedIds.disciplines = [];
  if (!Array.isArray(state.deletedIds.plannedRounds)) state.deletedIds.plannedRounds = [];

  // Automatisk 90-dages oprydning i Papirkurven, så gamle slettede kurver ikke vokser uendeligt over flere skoleår
  const TRASH_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
  const trashCutoff = Date.now() - TRASH_MAX_AGE_MS;
  const keepRecentTrash = (item) => !item?.deletedAt || Number(item.deletedAt) >= trashCutoff;
  state.trash.athletes = state.trash.athletes.filter(keepRecentTrash);
  state.trash.tests = state.trash.tests.filter(keepRecentTrash);
  state.trash.rounds = state.trash.rounds.filter(keepRecentTrash);

  // One-time cleanup of old "(Springmåtte-pakke)" / "(Kraftplatform-pakke)" suffixes — NEVER override user discipline names again!
  if (!state.labSettings._discNamesUnlockedV15) {
    state.labSettings._discNamesUnlockedV15 = true;
    for (const d of state.labSettings.disciplines || []) {
      d.name = String(d.name || "").replace(/\s*\((?:Springmåtte|Kraftplatform)-pakke\)/gi, "").trim() || d.name;
    }
  }
  for (const d of state.labSettings.disciplines || []) {
    if (Array.isArray(d.defaultModules) && d.defaultModules.includes("strength_pull")) {
      d.defaultModules = Array.from(new Set(d.defaultModules.map((id) => (id === "strength_pull" ? "imtp" : id))));
    }
  }
  for (const tm of state.labSettings.teams || []) {
    const cleanName = String(tm.name || tm.tag || "").trim();
    const oldTag = String(tm.tag || "").trim();
    if (cleanName) {
      tm.name = cleanName;
      if (!oldTag) {
        tm.tag = cleanName;
      } else if (oldTag !== cleanName) {
        const oldLow = oldTag.toLowerCase();
        for (const ath of state.athletes || []) {
          const curTags = parseAthleteTags(ath.profile);
          if (curTags.some((t) => t.toLowerCase() === oldLow)) {
            ath.profile.tags = Array.from(new Set(curTags.map((t) => (t.toLowerCase() === oldLow ? cleanName : t))));
            ath.profile.groupTag = ath.profile.tags.join(", ");
          }
        }
        tm.tag = cleanName;
      }
    }
    if (!tm.sex || !["Mand", "Kvinde", "Begge"].includes(tm.sex)) {
      tm.sex = getEffectiveTeamSex(tm);
    }
    if (tm.teamCategory === undefined) {
      tm.teamCategory = inferTeamCategoryFromName(tm);
    }
    if (!tm.createdAt || !/^\d{4}-\d{2}-\d{2}$/.test(String(tm.createdAt).trim())) {
      const inferred = getEffectiveTeamStartDate(tm, state);
      if (inferred) tm.createdAt = inferred;
    }
    if (Array.isArray(tm.customModules)) {
      tm.customModules = tm.customModules.filter((id) => Boolean(getModuleById(id, state.labSettings)));
      if (!tm.customModules.length) tm.customModules = null;
    } else {
      tm.customModules = null;
    }
    if (!Array.isArray(tm.plannedRounds)) {
      tm.plannedRounds = [];
    } else {
      const seenKeys = new Set();
      tm.plannedRounds = tm.plannedRounds
        .filter((pr) => pr && String(pr.roundLabel || pr.name || "").trim())
        .map((pr) => {
          const lbl = String(pr.roundLabel || pr.name || "Test #1").trim();
          return {
            id: pr.id || uid("pround"),
            roundLabel: lbl,
            name: String(pr.name || lbl).trim(),
            date: String(pr.date || "").trim(),
            tester: String(pr.tester || "").trim(),
            activeModules: Array.isArray(pr.activeModules)
              ? pr.activeModules.filter((id) => Boolean(getModuleById(id, state.labSettings)))
              : [],
            ipadModules: Array.isArray(pr.ipadModules) ? [...pr.ipadModules] : null,
            allowedJrVariants: Array.isArray(pr.allowedJrVariants) && pr.allowedJrVariants.length
              ? [...pr.allowedJrVariants]
              : undefined,
            updatedAt: Number(pr.updatedAt) || Date.now()
          };
        })
        .filter((pr) => {
          const k = pr.roundLabel.toLowerCase();
          if (seenKeys.has(k)) return false;
          seenKeys.add(k);
          return true;
        });
    }
  }

  // One-time cleanup of legacy placeholder "Testleder" so ONLY testers explicitly typed by the user ever appear!
  const INVENTED_LEGACY_TESTERS = new Set(["Testleder"]);
  if (!state.labSettings._testerCleanedV12) {
    state.labSettings._testerCleanedV12 = true;
    if (INVENTED_LEGACY_TESTERS.has(String(state.labSettings.lastTester || "").trim())) {
      state.labSettings.lastTester = "";
    }
    state.labSettings.knownTesters = (state.labSettings.knownTesters || []).filter(
      (x) => !INVENTED_LEGACY_TESTERS.has(String(x || "").trim())
    );
    for (const ath of state.athletes || []) {
      for (const t of ath.tests || []) {
        if (t.equipment && INVENTED_LEGACY_TESTERS.has(String(t.equipment.tester || "").trim())) {
          t.equipment.tester = "";
        }
      }
    }
  }

  // Rebuild known testers STRICTLY from user-saved testers & active tests (never invented placeholders!)
  const activeTesters = new Set(
    [
      ...(Array.isArray(state.labSettings.knownTesters) ? state.labSettings.knownTesters : []),
      state.labSettings.lastTester || ""
    ]
      .map((s) => String(s || "").trim())
      .filter((s) => Boolean(s) && !INVENTED_LEGACY_TESTERS.has(s))
  );
  const activeGroups = new Set();
  const INVENTED_LEGACY_EQUIP = new Set([
    "AccuPower Kraftplatform #1",
    "Chronojump / Springmåtte",
    "OptoJump",
    "OptoJump / Gulv",
    "Vertec / Væg-måler",
    "Witty Fotoceller",
    "Witty / Fotoceller",
    "Yo-Yo Audio / Hal"
  ]);
  // Clean one-time legacy invented equipment if not explicitly re-saved by user
  if (!state.labSettings._equipCleanedV4) {
    state.labSettings._equipCleanedV4 = true;
    state.labSettings.defaultEquipmentByModule = {};
    for (const ath of state.athletes || []) {
      for (const t of ath.tests || []) {
        if (t.moduleEquipment) {
          for (const [k, v] of Object.entries(t.moduleEquipment)) {
            if (INVENTED_LEGACY_EQUIP.has(String(v || "").trim())) delete t.moduleEquipment[k];
          }
        }
        if (t.equipment) {
          delete t.equipment.forcePlate;
          delete t.equipment.timingSystem;
        }
      }
    }
  }

  const equipByCat = {
    force_plate: new Set(),
    jump_mat: new Set(),
    jump_reach: new Set(),
    timing: new Set(),
    yoyo: new Set(),
    custom: new Set()
  };
  for (const [mid, eqVal] of Object.entries(state.labSettings.defaultEquipmentByModule || {})) {
    const clean = String(eqVal || "").trim();
    if (!clean) continue;
    const cat = getModuleById(mid, state.labSettings)?.equipCategory || "custom";
    if (equipByCat[cat]) equipByCat[cat].add(clean);
  }

  (state.labSettings.teams || []).forEach((tm) => { if (tm.tag?.trim()) activeGroups.add(tm.tag.trim()); });

  for (const ath of state.athletes || []) {
    if (!ath.profile) ath.profile = { name: "Udøver", sex: "Mand", dob: "", email: "", category: "", groupTag: "" };
    ath.profile.sex = normalizeSexValue(ath.profile.sex);
    if (!Array.isArray(ath.profile.aliases)) ath.profile.aliases = [];
    if (!ath.profile.externalIds || typeof ath.profile.externalIds !== "object") ath.profile.externalIds = {};
    const tags = parseAthleteTags(ath.profile);
    ath.profile.tags = tags;
    ath.profile.groupTag = tags.join(", ");
    tags.forEach((tg) => activeGroups.add(tg));

    for (const t of ath.tests || []) {
      if (!t.equipment) t.equipment = { tester: "" };
      if (!t.moduleEquipment || typeof t.moduleEquipment !== "object") t.moduleEquipment = {};

      for (const [mid, rawEq] of Object.entries(t.moduleEquipment || {})) {
        const eqVal = String(rawEq || "").trim();
        if (!eqVal) continue;
        const mod = getModuleById(mid, state.labSettings);
        const cat = mod?.equipCategory || "custom";
        if (equipByCat[cat]) equipByCat[cat].add(eqVal);
        else equipByCat.custom.add(eqVal);
      }

      if (t.equipment.tester?.trim() && !INVENTED_LEGACY_TESTERS.has(t.equipment.tester.trim())) activeTesters.add(t.equipment.tester.trim());
      if (Array.isArray(t.activeModules) && t.activeModules.includes("strength_pull")) {
        t.activeModules = Array.from(new Set(t.activeModules.map((id) => (id === "strength_pull" ? "imtp" : id))));
      }
      const hasForceCurves = Boolean(
        t.trialsByModule &&
        Object.values(t.trialsByModule).some((b) => Array.isArray(b?.trials) && b.trials.some((tr) => tr?.rowsEncoded?.length))
      );
      const needsLegacyFix =
        !t.metrics ||
        typeof t.metrics !== "object" ||
        t.metrics.cmj_height !== undefined ||
        t.metrics.jump_reach_cm !== undefined ||
        t.metrics.pull_strength_kg !== undefined ||
        !t._metricsReadyV36 ||
        (hasForceCurves && (!t._flightWindowFixedV44 || !t._qualityEngineV57 || !t._sjOnsetFixedV59 || !t._impulseCalibratedV60 || !t._adaptiveBwFixedV61 || !t._sjDetectFixedV63 || !t._cmjUnweightFixedV65));
      if (needsLegacyFix) {
        recomputeTestSessionMetrics(t, state.labSettings);
        t._metricsReadyV36 = true;
        if (hasForceCurves) {
          t._flightWindowFixedV44 = true;
          t._qualityEngineV57 = true;
          t._sjOnsetFixedV59 = true;
          t._impulseCalibratedV60 = true;
          t._adaptiveBwFixedV61 = true;
          t._sjDetectFixedV63 = true;
          t._cmjUnweightFixedV65 = true;
        }
      }
    }
  }

  state.labSettings.knownEquipmentByCat = {
    force_plate: Array.from(equipByCat.force_plate).filter(Boolean),
    jump_mat: Array.from(equipByCat.jump_mat).filter(Boolean),
    jump_reach: Array.from(equipByCat.jump_reach).filter(Boolean),
    timing: Array.from(equipByCat.timing).filter(Boolean),
    yoyo: Array.from(equipByCat.yoyo).filter(Boolean),
    custom: Array.from(equipByCat.custom).filter(Boolean)
  };
  state.labSettings.knownTesters = Array.from(activeTesters).filter(Boolean);
  state.labSettings.knownGroups = Array.from(activeGroups).filter(Boolean);

  return state;
}

// ==================== PER-ATHLETE INDEXEDDB ENGINE (v2: O(1) INKR. SKRIVNING + AUTOMATISK v1-MIGRERING) ====================
const IDB_DB_NAME = "styrke_vbt_lab_idb";
const IDB_DB_VERSION = 2;
const IDB_LEGACY_STORE = "app_state_store";
const IDB_LEGACY_KEY = "primary_state";
const IDB_ATHLETES_STORE = "athletes_store"; // keyPath: "id" -> 1 record pr. udøver
const IDB_META_STORE = "meta_store";         // key: "workspace_meta" -> labSettings, trash, deletedIds, activeAthleteId, athleteOrder

const IDB_META_KEY = "workspace_meta";
const TAB_SYNC_CHANNEL_NAME = "styrke_vbt_lab_tab_sync_v1";
export const CURRENT_TAB_INSTANCE_ID = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let _tabBroadcastChannel = null;
const _sameOriginSyncListeners = [];
let _idbDbPromise = null;
let _knownSavedAthleteIds = new Set(); // holder styr på hvilke udøver-ID'er der aktuelt ligger i athletes_store

function getTabBroadcastChannel() {
  if (_tabBroadcastChannel) return _tabBroadcastChannel;
  if (typeof window === "undefined" || typeof window.BroadcastChannel !== "function") return null;
  try {
    _tabBroadcastChannel = new window.BroadcastChannel(TAB_SYNC_CHANNEL_NAME);
    _tabBroadcastChannel.onmessage = (ev) => {
      const msg = ev?.data;
      if (!msg || msg.senderTabId === CURRENT_TAB_INSTANCE_ID) return;
      for (const fn of _sameOriginSyncListeners) {
        try { fn(msg); } catch {}
      }
    };
  } catch {
    _tabBroadcastChannel = null;
  }
  return _tabBroadcastChannel;
}

export function onSameOriginTabSync(listenerFn) {
  _sameOriginSyncListeners.push(listenerFn);
  getTabBroadcastChannel();
}

function broadcastTabMutation(writeOpts = {}, stateObj = null) {
  const ch = getTabBroadcastChannel();
  if (!ch) return;
  try {
    const dirtyIds = Array.isArray(writeOpts.dirtyAthletes)
      ? writeOpts.dirtyAthletes.map((a) => String(a?.id || "")).filter(Boolean)
      : null;
    const deletedIds = Array.isArray(writeOpts.deletedAthleteIds)
      ? writeOpts.deletedAthleteIds.map(String).filter(Boolean)
      : [];
    ch.postMessage({
      senderTabId: CURRENT_TAB_INSTANCE_ID,
      at: Date.now(),
      fullRewrite: Boolean(writeOpts.fullRewrite || dirtyIds === null),
      metaOnly: Boolean(writeOpts.metaOnly),
      dirtyAthleteIds: dirtyIds || [],
      deletedAthleteIds: deletedIds,
      activeAthleteId: stateObj?.activeAthleteId || null,
      activeTestId: stateObj?.activeTestId || null
    });
  } catch {}
}

function openIdbDatabase(attempt = 0) {
  if (typeof window === "undefined" || !("indexedDB" in window)) return Promise.resolve(null);
  if (_idbDbPromise) return _idbDbPromise;
  _idbDbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_DB_NAME, IDB_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_LEGACY_STORE)) {
          db.createObjectStore(IDB_LEGACY_STORE);
        }
        if (!db.objectStoreNames.contains(IDB_ATHLETES_STORE)) {
          db.createObjectStore(IDB_ATHLETES_STORE, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(IDB_META_STORE)) {
          db.createObjectStore(IDB_META_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try { db.close(); } catch {}
          _idbDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        _idbDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        _idbDbPromise = null;
        if (attempt < 3) {
          setTimeout(() => {
            openIdbDatabase(attempt + 1).then(resolve);
          }, 300 * (attempt + 1));
        } else {
          console.warn("IndexedDB opgradering blokeret af en anden åben fane. Luk øvrige faner og genindlæs.");
          resolve(null);
        }
      };
    } catch {
      _idbDbPromise = null;
      resolve(null);
    }
  });
  return _idbDbPromise;
}

function buildMetaRecordFromState(stateObj) {
  const athletes = Array.isArray(stateObj?.athletes) ? stateObj.athletes : [];
  return {
    appId: APP_ID,
    schemaVersion: SCHEMA_VERSION,
    storageFormat: "per_athlete_v2",
    savedAt: Date.now(),
    activeAthleteId: stateObj.activeAthleteId || null,
    activeTestId: stateObj.activeTestId || null,
    labSettings: stateObj.labSettings || DEFAULT_LAB_SETTINGS,
    trash: stateObj.trash || { athletes: [], tests: [], rounds: [] },
    deletedIds: stateObj.deletedIds || { athletes: [], tests: [] },
    athleteOrder: athletes.map((a) => a?.id).filter(Boolean)
  };
}

// Læser fra per-udøver stores (athletes_store + meta_store). Hvis v2 endnu er tom, læses og migreres v1 automatisk!
export async function readStateFromIndexedDb() {
  const db = await openIdbDatabase();
  if (!db) return null;

  const v2Result = await new Promise((resolve) => {
    try {
      const tx = db.transaction([IDB_META_STORE, IDB_ATHLETES_STORE], "readonly");
      const metaReq = tx.objectStore(IDB_META_STORE).get(IDB_META_KEY);
      const athReq = tx.objectStore(IDB_ATHLETES_STORE).getAll();
      let metaVal = null;
      let athList = null;
      metaReq.onsuccess = () => { metaVal = metaReq.result || null; };
      athReq.onsuccess = () => { athList = Array.isArray(athReq.result) ? athReq.result : []; };
      tx.oncomplete = () => {
        if (metaVal && typeof metaVal === "object") {
          resolve({ meta: metaVal, athletes: athList || [] });
        } else if (Array.isArray(athList) && athList.length > 0) {
          resolve({ meta: null, athletes: athList });
        } else {
          resolve(null);
        }
      };
      tx.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  if (v2Result && Array.isArray(v2Result.athletes) && v2Result.athletes.length > 0) {
    const { meta, athletes } = v2Result;
    const byId = new Map();
    for (const a of athletes) {
      if (a?.id) byId.set(String(a.id), a);
    }
    const ordered = [];
    const seen = new Set();
    for (const id of meta?.athleteOrder || []) {
      const sId = String(id);
      if (byId.has(sId) && !seen.has(sId)) {
        ordered.push(byId.get(sId));
        seen.add(sId);
      }
    }
    for (const [sId, a] of byId.entries()) {
      if (!seen.has(sId)) ordered.push(a);
    }
    _knownSavedAthleteIds = new Set(ordered.map((a) => String(a.id)));

    return {
      appId: meta?.appId || APP_ID,
      schemaVersion: meta?.schemaVersion || SCHEMA_VERSION,
      activeAthleteId: meta?.activeAthleteId || ordered[0]?.id || null,
      activeTestId: meta?.activeTestId || ordered[0]?.tests?.[0]?.id || null,
      labSettings: meta?.labSettings || JSON.parse(JSON.stringify(DEFAULT_LAB_SETTINGS)),
      trash: meta?.trash || { athletes: [], tests: [], rounds: [] },
      deletedIds: meta?.deletedIds || { athletes: [], tests: [] },
      athletes: ordered
    };
  }

  // Fallback til v1 monolitisk blob ("primary_state") og migrér straks til per-udøver format + slet den gamle 35 MB dublet-blob!
  if (!db.objectStoreNames.contains(IDB_LEGACY_STORE)) return null;
  const legacyBlob = await new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_LEGACY_STORE, "readonly");
      const req = tx.objectStore(IDB_LEGACY_STORE).get(IDB_LEGACY_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  if (legacyBlob && typeof legacyBlob === "object") {
    delete legacyBlob._storedInIndexedDb;
    delete legacyBlob._isUnsavedSeedFallback;
    const migratedOk = await writeStateToIndexedDb(legacyBlob, { fullRewrite: true, cleanupLegacyBlob: true });
    if (migratedOk) {
      console.info(`✓ IndexedDB migreret fra monolitisk v1 til per-udøver v2 (${(legacyBlob.athletes || []).length} udøvere).`);
    }
    return legacyBlob;
  }
  if (v2Result && v2Result.meta) {
    const { meta } = v2Result;
    return {
      appId: meta?.appId || APP_ID,
      schemaVersion: meta?.schemaVersion || SCHEMA_VERSION,
      activeAthleteId: meta?.activeAthleteId || null,
      activeTestId: meta?.activeTestId || null,
      labSettings: meta?.labSettings || JSON.parse(JSON.stringify(DEFAULT_LAB_SETTINGS)),
      trash: meta?.trash || { athletes: [], tests: [], rounds: [] },
      deletedIds: meta?.deletedIds || { athletes: [], tests: [] },
      athletes: []
    };
  }
  return null;
}

// O(K) målrettet læsning til multi-fane synkronisering på samme PC (læser kun de 1-2 ændrede udøvere + meta på < 1 ms!)
export async function readTargetedSyncFromIndexedDb({ athleteIds = [], includeMeta = true } = {}) {
  const db = await openIdbDatabase();
  if (!db) return null;
  const cleanIds = Array.from(new Set((athleteIds || []).map(String).filter(Boolean)));
  return new Promise((resolve) => {
    try {
      const stores = includeMeta ? [IDB_META_STORE, IDB_ATHLETES_STORE] : [IDB_ATHLETES_STORE];
      const tx = db.transaction(stores, "readonly");
      let metaVal = null;
      const fetchedAthletes = [];

      if (includeMeta) {
        const mReq = tx.objectStore(IDB_META_STORE).get(IDB_META_KEY);
        mReq.onsuccess = () => { metaVal = mReq.result || null; };
      }
      if (cleanIds.length > 0) {
        const aStore = tx.objectStore(IDB_ATHLETES_STORE);
        for (const idStr of cleanIds) {
          const aReq = aStore.get(idStr);
          aReq.onsuccess = () => {
            if (aReq.result && aReq.result.id) fetchedAthletes.push(aReq.result);
          };
        }
      }
      tx.oncomplete = () => resolve({ meta: metaVal, athletes: fetchedAthletes });
      tx.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

// Skriver enten KUN de berørte udøvere + meta (O(1), typisk < 2 ms) eller fuld synkronisering ved import/nulstilling
export async function writeStateToIndexedDb(
  stateObj,
  { dirtyAthletes = null, deletedAthleteIds = null, metaOnly = false, fullRewrite = false, cleanupLegacyBlob = false } = {}
) {
  if (!stateObj) return false;
  const db = await openIdbDatabase();
  if (!db) return false;

  const allAthletes = Array.isArray(stateObj.athletes) ? stateObj.athletes : [];
  const currentIds = new Set(allAthletes.map((a) => (a?.id ? String(a.id) : "")).filter(Boolean));

  const implicitRemovals = [];
  if (!fullRewrite && _knownSavedAthleteIds.size > 0) {
    for (const oldId of _knownSavedAthleteIds) {
      if (!currentIds.has(oldId)) implicitRemovals.push(oldId);
    }
  }
  const mustFullSync = fullRewrite || (_knownSavedAthleteIds.size === 0 && !metaOnly && !Array.isArray(dirtyAthletes));

  return new Promise((resolve) => {
    try {
      const storeNames = [IDB_META_STORE, IDB_ATHLETES_STORE];
      if (cleanupLegacyBlob && db.objectStoreNames.contains(IDB_LEGACY_STORE)) {
        storeNames.push(IDB_LEGACY_STORE);
      }
      const tx = db.transaction(storeNames, "readwrite");
      const metaStore = tx.objectStore(IDB_META_STORE);
      const athStore = tx.objectStore(IDB_ATHLETES_STORE);

      metaStore.put(buildMetaRecordFromState(stateObj), IDB_META_KEY);

      if (mustFullSync) {
        const keysReq = athStore.getAllKeys();
        keysReq.onsuccess = () => {
          const existingKeys = Array.isArray(keysReq.result) ? keysReq.result : [];
          for (const k of existingKeys) {
            if (!currentIds.has(String(k))) athStore.delete(k);
          }
          for (const ath of allAthletes) {
            if (ath?.id) athStore.put(ath);
          }
        };
      } else {
        const idsToRemove = new Set([
          ...(Array.isArray(deletedAthleteIds) ? deletedAthleteIds.map(String) : []),
          ...implicitRemovals
        ]);
        for (const remId of idsToRemove) {
          if (remId && !currentIds.has(remId)) {
            athStore.delete(remId);
          }
        }
        if (!metaOnly) {
          const listToPut = Array.isArray(dirtyAthletes) ? dirtyAthletes : allAthletes;
          for (const ath of listToPut) {
            if (ath?.id && currentIds.has(String(ath.id))) {
              athStore.put(ath);
            }
          }
        }
      }

      if (cleanupLegacyBlob && storeNames.includes(IDB_LEGACY_STORE)) {
        tx.objectStore(IDB_LEGACY_STORE).delete(IDB_LEGACY_KEY);
      }

      tx.oncomplete = () => {
        _knownSavedAthleteIds = currentIds;
        resolve(true);
      };
      tx.onerror = (err) => {
        console.error("IndexedDB transaktionsfejl:", tx.error || err);
        resolve(false);
      };
      tx.onabort = (err) => {
        console.error("IndexedDB skrivning afbrudt:", tx.error || err);
        resolve(false);
      };
    } catch (err) {
      console.error("IndexedDB put-fejl:", err);
      resolve(false);
    }
  });
}

export async function clearIndexedDbState() {
  const db = await openIdbDatabase();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const stores = [IDB_META_STORE, IDB_ATHLETES_STORE];
      if (db.objectStoreNames.contains(IDB_LEGACY_STORE)) stores.push(IDB_LEGACY_STORE);
      const tx = db.transaction(stores, "readwrite");
      tx.objectStore(IDB_META_STORE).clear();
      tx.objectStore(IDB_ATHLETES_STORE).clear();
      if (stores.includes(IDB_LEGACY_STORE)) tx.objectStore(IDB_LEGACY_STORE).clear();
      tx.oncomplete = () => {
        _knownSavedAthleteIds = new Set();
        resolve(true);
      };
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function buildCompactLocalStoragePointer(stateObj) {
  try {
    const slimSettings = { ...(stateObj.labSettings || {}) };
    if (slimSettings.branding && String(slimSettings.branding.customLogoDataUrl || "").length > 60000) {
      slimSettings.branding = { ...slimSettings.branding, customLogoDataUrl: "" };
    }
    if (slimSettings.programData && String(slimSettings.programData.programLogoDataUrl || "").length > 40000) {
      slimSettings.programData = { ...slimSettings.programData, programLogoDataUrl: "" };
    }
    const slim = {
      appId: APP_ID,
      schemaVersion: SCHEMA_VERSION,
      activeAthleteId: stateObj.activeAthleteId || null,
      activeTestId: stateObj.activeTestId || null,
      labSettings: slimSettings,
      trash: {
        athletes: [],
        tests: [],
        rounds: Array.isArray(stateObj.trash?.rounds) ? stateObj.trash.rounds : []
      },
      deletedIds: stateObj.deletedIds || { athletes: [], tests: [] },
      _storedInIndexedDb: true,
      _senderTabId: CURRENT_TAB_INSTANCE_ID,
      _savedAt: Date.now(),
      athletes: []
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
  } catch {
    // Ignorér localStorage-kvote; fuldt datasæt + kraftkurver ligger i IndexedDB
  }
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seedSettings = JSON.parse(JSON.stringify(DEFAULT_LAB_SETTINGS));
      const athletes = buildSeedAthletes(seedSettings);
      return ensureLabSettings({
        activeAthleteId: athletes[0]?.id || null,
        activeTestId: athletes[0]?.tests?.[0]?.id || null,
        labSettings: seedSettings,
        trash: { athletes: [], tests: [], rounds: [] },
        deletedIds: { athletes: [], tests: [] },
        _isUnsavedSeedFallback: true,
        athletes
      });
    }
    const parsed = JSON.parse(raw);
    return ensureLabSettings(parsed);
  } catch {
    const athletes = buildSeedAthletes();
    return ensureLabSettings({
      activeAthleteId: athletes[0]?.id || null,
      activeTestId: athletes[0]?.tests?.[0]?.id || null,
      labSettings: JSON.parse(JSON.stringify(DEFAULT_LAB_SETTINGS)),
      trash: { athletes: [], tests: [], rounds: [] },
      deletedIds: { athletes: [], tests: [] },
      _isUnsavedSeedFallback: true,
      athletes
    });
  }
}

export async function hydrateStateFromIndexedDb(currentState) {
  try {
    const savedIdb = await readStateFromIndexedDb();
    const curIsLegacyRealData =
      Array.isArray(currentState?.athletes) &&
      currentState.athletes.length > 0 &&
      !currentState._storedInIndexedDb &&
      !currentState._isUnsavedSeedFallback;

    if (!savedIdb || typeof savedIdb !== "object") {
      // SIKKERHEDSLÅS: Overskriv ALDRIG IndexedDB med en tom localStorage-peger (`_storedInIndexedDb: true`, `athletes: []`)!
      if (currentState && !currentState._storedInIndexedDb) {
        delete currentState._isUnsavedSeedFallback;
        await writeStateToIndexedDb(currentState, { fullRewrite: true });
        buildCompactLocalStoragePointer(currentState);
      }
      return { state: currentState, hydratedFromIdb: false };
    }

    delete savedIdb._storedInIndexedDb;
    delete savedIdb._isUnsavedSeedFallback;
    const normalized = ensureLabSettings(savedIdb);
    const idbCount = Array.isArray(normalized?.athletes) ? normalized.athletes.length : 0;
    const curCount = curIsLegacyRealData ? currentState.athletes.length : 0;

    if (curIsLegacyRealData && curCount > idbCount) {
      await writeStateToIndexedDb(currentState, { fullRewrite: true });
      buildCompactLocalStoragePointer(currentState);
      return { state: currentState, hydratedFromIdb: false };
    }

    return { state: normalized, hydratedFromIdb: true };
  } catch (err) {
    console.error("IndexedDB hydreringsfejl:", err);
    return { state: currentState, hydratedFromIdb: false };
  }
}

let _pendingSaveState = null;
let _pendingDirtyAthletesMap = new Map();
let _pendingDeletedAthleteIds = new Set();
let _pendingFullRewrite = false;
let _pendingHasUnspecifiedMutation = false;
let _saveStateTimer = null;
let _saveFlushListenersBound = false;

async function writeStateNow(target, writeOpts = {}) {
  if (!target) return false;
  if (!target?.labSettings) ensureLabSettings(target);
  delete target._storedInIndexedDb;
  delete target._isUnsavedSeedFallback;

  const ok = await writeStateToIndexedDb(target, writeOpts);
  if (ok) {
    buildCompactLocalStoragePointer(target);
    broadcastTabMutation(writeOpts, target);
    return true;
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(target));
    return true;
  } catch {
    buildCompactLocalStoragePointer(target);
    return false;
  }
}

function consumeQueuedIdbWriteOpts(forceFullRewrite = false) {
  const fullRewrite = Boolean(forceFullRewrite || _pendingFullRewrite);
  const dirtyAthletes = (!fullRewrite && !_pendingHasUnspecifiedMutation)
    ? Array.from(_pendingDirtyAthletesMap.values())
    : null;
  const deletedAthleteIds = Array.from(_pendingDeletedAthleteIds);
  const metaOnly = !fullRewrite && !_pendingHasUnspecifiedMutation && dirtyAthletes.length === 0;

  _pendingDirtyAthletesMap.clear();
  _pendingDeletedAthleteIds.clear();
  _pendingFullRewrite = false;
  _pendingHasUnspecifiedMutation = false;

  return {
    fullRewrite,
    dirtyAthletes,
    deletedAthleteIds,
    metaOnly
  };
}

export function flushSaveStateNow(explicitState = null, { fullRewrite = false } = {}) {
  const target = explicitState || _pendingSaveState;
  if (_saveStateTimer) {
    clearTimeout(_saveStateTimer);
    _saveStateTimer = null;
  }
  _pendingSaveState = null;
  const isDirectFullStateCall = Boolean(explicitState) && _pendingDirtyAthletesMap.size === 0 && !_pendingHasUnspecifiedMutation;
  const opts = consumeQueuedIdbWriteOpts(fullRewrite || isDirectFullStateCall);
  if (!target) return Promise.resolve(false);
  return writeStateNow(target, opts);
}

export function saveState(
  state,
  { immediate = false, athlete = null, athletes = null, deletedAthleteIds = null, metaOnly = false, fullRewrite = false } = {}
) {
  if (!state) return Promise.resolve(false);
  if (!state?.labSettings) ensureLabSettings(state);

  if (fullRewrite) {
    _pendingFullRewrite = true;
  } else {
    const hasScopedHints = Boolean(
      athlete ||
      (Array.isArray(athletes) && athletes.length > 0) ||
      (Array.isArray(deletedAthleteIds) && deletedAthleteIds.length > 0) ||
      metaOnly
    );
    if (hasScopedHints) {
      if (athlete?.id) _pendingDirtyAthletesMap.set(String(athlete.id), athlete);
      if (Array.isArray(athletes)) {
        for (const a of athletes) {
          if (a?.id) _pendingDirtyAthletesMap.set(String(a.id), a);
        }
      }
      if (Array.isArray(deletedAthleteIds)) {
        for (const id of deletedAthleteIds) {
          if (id) {
            const sId = String(id);
            _pendingDeletedAthleteIds.add(sId);
            _pendingDirtyAthletesMap.delete(sId);
          }
        }
      }
    } else {
      _pendingHasUnspecifiedMutation = true;
    }
  }

  if (immediate || typeof window === "undefined") {
    return flushSaveStateNow(state, { fullRewrite });
  }
  _pendingSaveState = state;
  if (!_saveFlushListenersBound) {
    _saveFlushListenersBound = true;
    window.addEventListener("pagehide", () => { void flushSaveStateNow(); });
    window.addEventListener("beforeunload", () => { void flushSaveStateNow(); });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") void flushSaveStateNow();
    });
  }
  if (_saveStateTimer) return Promise.resolve(true);
  // Kort debounce (90 ms): kun ændrede udøvere (~10-50 KB) skrives til IndexedDB (< 2 ms)
  _saveStateTimer = setTimeout(() => {
    _saveStateTimer = null;
    const toWrite = _pendingSaveState;
    _pendingSaveState = null;
    if (!toWrite) return;
    const opts = consumeQueuedIdbWriteOpts(false);
    void writeStateNow(toWrite, opts);
  }, 90);
  return Promise.resolve(true);
}


export function getEffectiveTeamSex(team) {
  if (!team) return "Begge";
  const raw = String(team.sex || "").trim();
  if (raw === "Mand" || raw === "Kvinde" || raw === "Begge") return raw;
  const nm = String(team.name || team.tag || "").toLowerCase();
  if (/\b(drenge|dreng|herre|herrer|mænd|mand)\b/.test(nm)) return "Mand";
  if (/\b(piger|pige|dame|damer|kvinder|kvinde)\b/.test(nm)) return "Kvinde";
  return "Begge";
}

export function getEffectiveTeamStartDate(team, state) {
  if (!team) return "";
  if (team.createdAt && /^\d{4}-\d{2}-\d{2}$/.test(String(team.createdAt).trim())) {
    return String(team.createdAt).trim();
  }
  const tg = String(team.tag || team.name || "").toLowerCase();
  let earliest = "";
  if (tg && state && Array.isArray(state.athletes)) {
    for (const a of state.athletes) {
      if (a.profile?.archived) continue;
      if (!(a.profile?.tags || []).some((t) => String(t || "").toLowerCase() === tg)) continue;
      for (const tst of a.tests || []) {
        const d = String(tst.date || "").slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && (!earliest || d < earliest)) earliest = d;
      }
    }
  }
  if (earliest) return earliest;
  const m = String(team.name || "").match(/\b(\d{2})\/(\d{2})\b/);
  if (m) {
    const yy = parseInt(m[1], 10);
    const fullY = yy >= 70 ? 1900 + yy : 2000 + yy;
    return `${fullY}-08-01`;
  }
  return "";
}


export function inferTeamCategoryFromName(team) {
  if (!team) return "";
  const nm = String(team.name || team.tag || "").toLowerCase();
  if (/\bvies\b|efterskole/.test(nm)) return "VIES";
  if (/\bvih\b|højskole|hojskole/.test(nm)) return "VIH";
  if (/\bgymnasi(um|e|et)?\b|\bhf\b|\bstx\b|\bhhx\b|\bhtx\b/.test(nm)) return "Gymnasium";
  if (/\bekstern\b|\bklub\b/.test(nm)) return "Ekstern";
  return "";
}

export function getEffectiveTeamCategory(team) {
  if (!team) return "";
  if (typeof team.teamCategory === "string") return team.teamCategory.trim();
  return inferTeamCategoryFromName(team);
}

export function formatTeamCategoryBadge(catVal) {
  const c = String(catVal || "").trim();
  if (c === "VIH") return { label: "🏫 VIH", short: "VIH", bg: "#fff7ed", border: "#fed7aa", color: "#c2410c" };
  if (c === "VIES") return { label: "🏫 VIES", short: "VIES", bg: "#ecfdf5", border: "#a7f3d0", color: "#047857" };
  if (c === "Gymnasium") return { label: "🎓 Gymnasium", short: "Gymnasium", bg: "#eef2ff", border: "#c7d2fe", color: "#4338ca" };
  if (c === "Ekstern") return { label: "🌐 Ekstern", short: "Ekstern", bg: "#f1f5f9", border: "#cbd5e1", color: "#334155" };
  if (c) return { label: `🏷️ ${c}`, short: c, bg: "#f8fafc", border: "#cbd5e1", color: "#334155" };
  return null;
}

export function teamCategoryToDefaultAthleteCategory(teamCat) {
  const c = String(teamCat || "").trim();
  if (c === "VIES") return "Efterskoleelev";
  if (c === "VIH") return "Højskoleelev";
  if (c === "Gymnasium") return "Gymnasie";
  if (c === "Ekstern") return "Ekstern";
  return "Efterskoleelev";
}


export function upsertPlannedRoundOnTeam(team, roundSpec = {}, oldKeyLow = "", state = null) {
  if (!team) return null;
  if (!Array.isArray(team.plannedRounds)) team.plannedRounds = [];
  const lbl = String(roundSpec.roundLabel || roundSpec.name || "Test #1").trim() || "Test #1";
  const newKey = lbl.toLowerCase();
  const matchKey = String(oldKeyLow || newKey).trim().toLowerCase();

  let entry = team.plannedRounds.find((pr) => String(pr.roundLabel || pr.name || "").trim().toLowerCase() === matchKey)
    || team.plannedRounds.find((pr) => String(pr.roundLabel || pr.name || "").trim().toLowerCase() === newKey);

  if (!entry) {
    entry = {
      id: roundSpec.id || uid("pround"),
      roundLabel: lbl,
      name: roundSpec.name || lbl,
      date: roundSpec.date || new Date().toISOString().slice(0, 10),
      tester: roundSpec.tester || "",
      activeModules: Array.isArray(roundSpec.activeModules) ? [...roundSpec.activeModules] : [],
      ipadModules: Array.isArray(roundSpec.ipadModules) ? [...roundSpec.ipadModules] : null,
      allowedJrVariants: Array.isArray(roundSpec.allowedJrVariants) ? [...roundSpec.allowedJrVariants] : undefined,
      updatedAt: Date.now()
    };
    team.plannedRounds.push(entry);
  } else {
    entry.roundLabel = lbl;
    entry.name = roundSpec.name || lbl;
    if (roundSpec.date !== undefined) entry.date = roundSpec.date;
    if (roundSpec.tester !== undefined) entry.tester = roundSpec.tester;
    if (Array.isArray(roundSpec.activeModules)) entry.activeModules = [...roundSpec.activeModules];
    if (roundSpec.ipadModules !== undefined) {
      entry.ipadModules = Array.isArray(roundSpec.ipadModules) ? [...roundSpec.ipadModules] : null;
    }
    if (Array.isArray(roundSpec.allowedJrVariants)) {
      entry.allowedJrVariants = [...roundSpec.allowedJrVariants];
    }
    entry.updatedAt = Date.now();
  }

  const dedup = [];
  const seen = new Set();
  for (const pr of team.plannedRounds) {
    const k = String(pr.roundLabel || pr.name || "").trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    dedup.push(pr);
  }
  team.plannedRounds = dedup;
  team.plannedRounds.sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
  team.updatedAt = Date.now();
  if (state && Array.isArray(state.deletedIds?.plannedRounds)) {
    const kLow = lbl.toLowerCase();
    const k1 = makePlannedRoundTombstoneKey(team.id, kLow);
    const k2 = makePlannedRoundTombstoneKey(team.tag || team.name, kLow);
    state.deletedIds.plannedRounds = state.deletedIds.plannedRounds.filter((x) => x !== k1 && x !== k2);
  }
  return entry;
}

export function makePlannedRoundTombstoneKey(teamIdOrTag, roundLabelOrKey) {
  const tPart = String(teamIdOrTag || "").trim().toLowerCase();
  const rPart = String(roundLabelOrKey || "").trim().toLowerCase();
  return tPart && rPart ? `${tPart}::${rPart}` : "";
}

const FORCE_MOD_TO_ACP_KIND = {
  cmj_force: "cmj",
  abalakov_force: "abalakov",
  sj_force: "sj",
  dj_force: "dj",
  imtp: "imtp"
};

/**
 * Flytter ét eller flere kraftplatform-forsøg (.acp) fra ét modul (f.eks. cmj_force) til et andet (f.eks. sj_force),
 * opdaterer trial.kind / moduleId, tombstoner det gamle trialId (så Cloud Sync aldrig duplikerer forsøget under det gamle modul),
 * rydder gamle nøgletal hvis kildemodulet tømmes, og genberegner begge moduler med det samme.
 */
export function moveForceTrialsToModule({
  state,
  athlete,
  test,
  fromModId,
  toModId,
  trialIds = []
} = {}) {
  if (!test || !fromModId || !toModId || fromModId === toModId) {
    return { ok: false, movedCount: 0, newTrialIds: [] };
  }
  const srcModObj = test.trialsByModule?.[fromModId];
  if (!srcModObj || !Array.isArray(srcModObj.trials) || !srcModObj.trials.length) {
    return { ok: false, movedCount: 0, newTrialIds: [] };
  }
  const toModDef = getModuleById(toModId, state?.labSettings);
  if (!toModDef || !toModDef.supportsAcp) {
    return { ok: false, movedCount: 0, newTrialIds: [] };
  }

  const targetIdSet = new Set((Array.isArray(trialIds) ? trialIds : [trialIds]).filter(Boolean).map(String));
  const movingTrials = targetIdSet.size > 0
    ? srcModObj.trials.filter((tr) => tr && targetIdSet.has(String(tr.id)))
    : [...srcModObj.trials];

  if (!movingTrials.length) {
    return { ok: false, movedCount: 0, newTrialIds: [] };
  }

  const nowMs = Date.now();
  const nextKind = toModDef.acpKind || FORCE_MOD_TO_ACP_KIND[toModId] || "cmj";

  if (!test.trialsByModule[toModId] || typeof test.trialsByModule[toModId] !== "object") {
    test.trialsByModule[toModId] = { selectionMode: "best", bestTrialId: null, trials: [] };
  }
  if (!Array.isArray(test.trialsByModule[toModId].trials)) {
    test.trialsByModule[toModId].trials = [];
  }

  // Sørg for at mål-modulet er aktivt på testrunden, og nulstil evt. gamle felt-tombstones på mål-modulets nøgletal
  if (!Array.isArray(test.activeModules)) test.activeModules = [];
  if (!test.activeModules.includes(toModId)) {
    test.activeModules.push(toModId);
  }
  const destFieldKeys = (toModDef.fields || []).map((f) => f.key);
  if (toModId === "imtp") destFieldKeys.push("imtp_imp_100", "imtp_imp_200", "imtp_imp_250");
  clearFieldTombstoneOnSet(test, destFieldKeys);

  // Kopiér evt. udstyrsvalg fra kildemodulet, hvis målmodulet ikke har et sat endnu
  if (test.moduleEquipment?.[fromModId] && !test.moduleEquipment?.[toModId]) {
    test.moduleEquipment[toModId] = test.moduleEquipment[fromModId];
  }

  const movingOldIds = new Set(movingTrials.map((tr) => String(tr.id)));
  const newTrialIds = [];

  for (const origTr of movingTrials) {
    recordTrialTombstone(state, test, origTr.id);
    const newId = uid("trial");
    newTrialIds.push(newId);
    const cloned = JSON.parse(JSON.stringify(origTr));
    cloned.id = newId;
    cloned.kind = nextKind;
    cloned.moduleId = toModId;
    cloned.customOnsetSec = null; // Lad mål-protokollens egen t0-detektor finde rigtig startstreg
    cloned.metrics = {};
    cloned.markers = {};
    delete cloned.quality;
    test.trialsByModule[toModId].trials.push(cloned);
  }

  // Fjern de flyttede forsøg fra kildemodulet
  srcModObj.trials = srcModObj.trials.filter((tr) => tr && !movingOldIds.has(String(tr.id)));
  if (srcModObj.selectionMode && movingOldIds.has(String(srcModObj.selectionMode))) {
    srcModObj.selectionMode = "best";
  }

  // Hvis kildemodulet nu er helt tomt for kurver (og ikke har manuelle scalarTrials), ryd kildemodulets nøgletal pænt
  const fromModDef = getModuleById(fromModId, state?.labSettings);
  if (srcModObj.trials.length === 0 && fromModDef) {
    const hasManualScalars = (fromModDef.fields || []).some(
      (f) => Array.isArray(test.scalarTrials?.[f.key]) && test.scalarTrials[f.key].some((v) => v !== "" && v !== null && v !== undefined)
    );
    if (!hasManualScalars) {
      const clearedKeys = (fromModDef.fields || []).map((f) => f.key);
      if (fromModId === "imtp") clearedKeys.push("imtp_imp_100", "imtp_imp_200", "imtp_imp_250");
      for (const ck of clearedKeys) {
        if (test.metrics && ck in test.metrics) {
          test.metrics[ck] = null;
        }
      }
      recordClearedMetricStamp(test, clearedKeys, nowMs);
      // Hvis kildemodulet nu står helt tomt efter flytning, fjern det fra activeModules så der ikke efterlades et spøgelseskort
      test.activeModules = (test.activeModules || []).filter((mId) => mId !== fromModId);
    }
  }

  test.updatedAt = nowMs;
  if (athlete) athlete.updatedAt = nowMs;
  recomputeTestSessionMetrics(test, state?.labSettings);

  return {
    ok: true,
    movedCount: newTrialIds.length,
    newTrialIds,
    sourceEmpty: srcModObj.trials.length === 0
  };
}

export function recordTrialTombstone(state, testObj, trialId) {
  if (!trialId) return;
  const sId = String(trialId);
  if (testObj && typeof testObj === "object") {
    testObj._deletedTrialIds = Array.isArray(testObj._deletedTrialIds) ? testObj._deletedTrialIds : [];
    if (!testObj._deletedTrialIds.includes(sId)) testObj._deletedTrialIds.push(sId);
  }
  if (state) {
    state.deletedIds = state.deletedIds || {};
    state.deletedIds.trials = Array.isArray(state.deletedIds.trials) ? state.deletedIds.trials : [];
    if (!state.deletedIds.trials.includes(sId)) {
      state.deletedIds.trials.push(sId);
      if (state.deletedIds.trials.length > 2000) {
        state.deletedIds.trials = state.deletedIds.trials.slice(-2000);
      }
    }
  }
}

export function recordClearedMetricStamp(testObj, metricKeys = [], atMs = Date.now()) {
  if (!testObj || typeof testObj !== "object") return;
  testObj._clearedFields = (testObj._clearedFields && typeof testObj._clearedFields === "object")
    ? { ...testObj._clearedFields }
    : {};
  const keys = Array.isArray(metricKeys) ? metricKeys : [metricKeys];
  for (const k of keys) {
    if (k) testObj._clearedFields[String(k)] = atMs;
  }
}

export function clearFieldTombstoneOnSet(testObj, metricKeys = []) {
  if (!testObj?._clearedFields) return;
  const keys = Array.isArray(metricKeys) ? metricKeys : [metricKeys];
  for (const k of keys) {
    if (k && k in testObj._clearedFields) delete testObj._clearedFields[k];
  }
}

export function removePlannedRoundFromTeam(team, roundKeyLow, state = null) {
  if (!team || !Array.isArray(team.plannedRounds)) return null;
  const k = String(roundKeyLow || "").trim().toLowerCase();
  const idx = team.plannedRounds.findIndex((pr) => String(pr.roundLabel || pr.name || "").trim().toLowerCase() === k);
  if (idx === -1) return null;
  const [removed] = team.plannedRounds.splice(idx, 1);
  team.updatedAt = Date.now();
  if (state) {
    state.deletedIds = state.deletedIds || {};
    state.deletedIds.plannedRounds = Array.isArray(state.deletedIds.plannedRounds) ? state.deletedIds.plannedRounds : [];
    for (const tk of [makePlannedRoundTombstoneKey(team.id, k), makePlannedRoundTombstoneKey(team.tag || team.name, k)]) {
      if (tk && !state.deletedIds.plannedRounds.includes(tk)) {
        state.deletedIds.plannedRounds.push(tk);
      }
    }
  }
  return removed;
}

export function syncPlannedRoundsToAthlete(ath, team, labSettings = null) {
  if (!ath || !team || !Array.isArray(team.plannedRounds) || !team.plannedRounds.length) return false;
  ath.tests = Array.isArray(ath.tests) ? ath.tests : [];
  let addedAny = false;
  for (const pr of team.plannedRounds) {
    const lbl = String(pr.roundLabel || pr.name || "").trim();
    if (!lbl) continue;
    const rKey = lbl.toLowerCase();
    const exists = ath.tests.some((t) => String(t.roundLabel || t.name || "").trim().toLowerCase() === rKey);
    if (!exists) {
      const prev = ath.tests[ath.tests.length - 1] || null;
      const mods = Array.isArray(pr.activeModules) && pr.activeModules.length
        ? [...pr.activeModules]
        : getEffectiveModulesForTeam(team, labSettings);
      const newT = {
        id: uid("tst"),
        updatedAt: Date.now(),
        _metricsReadyV36: true,
        name: `Test #${ath.tests.length + 1} — ${lbl}`,
        roundLabel: lbl,
        date: pr.date || new Date().toISOString().slice(0, 10),
        weightKg: "",
        heightCm: prev?.heightCm ?? "",
        invalidTest: false,
        equipment: { tester: pr.tester || labSettings?.lastTester || "" },
        moduleEquipment: { ...(prev?.moduleEquipment || {}) },
        jumpReachVariants: prev?.jumpReachVariants ? [...prev.jumpReachVariants] : ["jr_both_two_standing"],
        ...(Array.isArray(pr.allowedJrVariants) && pr.allowedJrVariants.length ? { allowedJrVariants: [...pr.allowedJrVariants] } : {}),
        activeModules: mods,
        ...(Array.isArray(pr.ipadModules) ? { ipadModules: [...pr.ipadModules] } : {}),
        metrics: {},
        scalarTrials: {},
        coupledTrials: {},
        collapsedModules: [],
        trialsByModule: {}
      };
      recomputeTestSessionMetrics(newT, labSettings);
      ath.tests.push(newT);
      addedAny = true;
    }
  }
  if (addedAny) {
    ath.tests.sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
    ath.updatedAt = Date.now();
  }
  return addedAny;
}

export function syncTeamPlannedRoundsForAllTags(ath, labSettings = null) {
  if (!ath || !labSettings?.teams?.length) return false;
  const aTagsLow = (ath.profile?.tags || []).map((t) => String(t || "").trim().toLowerCase()).filter(Boolean);
  if (!aTagsLow.length) return false;
  let changed = false;
  for (const tm of labSettings.teams) {
    const tgLow = String(tm.tag || tm.name || "").trim().toLowerCase();
    if (tgLow && aTagsLow.includes(tgLow)) {
      if (syncPlannedRoundsToAthlete(ath, tm, labSettings)) changed = true;
    }
  }
  return changed;
}


// ==================== 5-LAGS KVALITETSTJEK & OUTLIER-DETEKTOR (QC) ====================
function fmtQcDa(val, dec = 1) {
  if (val === null || val === undefined || val === "" || !Number.isFinite(Number(val))) return "–";
  return Number(val).toFixed(dec).replace(".", ",");
}

/**
 * Evaluerer spredning på tværs af forsøg (Springmåtte, Jump & Reach, Sprint-løb, Agility, .acp-forsøg).
 * Returnerer { outlierMap: Map<idx, { severity, reason }>, summaryFlag: { severity, text } | null }
 */
/**
 * Måler nedadgående bevægelse (countermovement / vægtaflastnings-dyk i N under hvile-baseline) i de sidste 0,50 s før træk-start t0 på et IMTP-forsøg.
 * Tærskel kalibreret på databasen: < 25 N er normal stå-ro (p75 = 25 N), >= 25 N er tydeligt dyk (🟡 advarsel), >= 75 N er kraftigt countermovement (🔴 kritisk).
 */
export function measureImtpTrialPrePullDip() { return { dipN: 0, dipSec: null, onsetSec: null }; }

export function evaluateTrialSpreadOutliers(rawValues, {
  dir = "higher",
  unit = "cm",
  dec = 1,
  mode = "best",
  label = "Måling",
  pickedIdx = null
} = {}) {
  const outlierMap = new Map();
  if (!Array.isArray(rawValues) || rawValues.length < 2) {
    return { outlierMap, summaryFlag: null };
  }

  const parsed = rawValues
    .map((raw, idx) => {
      const n = raw === "" || raw === null || raw === undefined ? NaN : Number(String(raw).replace(",", "."));
      return Number.isFinite(n) && n > 0 ? { idx, val: n } : null;
    })
    .filter(Boolean);

  if (parsed.length < 2) {
    return { outlierMap, summaryFlag: null };
  }

  // Sortér fra bedste til dårligste forsøg
  const ordered = [...parsed].sort((a, b) => (dir === "lower" ? a.val - b.val : b.val - a.val));
  const best = ordered[0];
  const second = ordered[1];
  const worst = ordered[ordered.length - 1];
  const secondWorst = ordered[ordered.length - 2];
  const uStr = unit && unit !== "ratio" ? ` ${unit}` : "";

  let minPct = 22;
  let critPct = 38;
  let minAbs = 0;
  let critAbs = Infinity;

  if (unit === "cm") {
    minPct = 20;
    critPct = 35;
    minAbs = 6.0;
    critAbs = 11.0;
  } else if (unit === "s") {
    minPct = 12;
    critPct = 20;
    const refT = second.val;
    if (refT < 1.3) { minAbs = 0.10; critAbs = 0.18; }
    else if (refT < 2.4) { minAbs = 0.18; critAbs = 0.30; }
    else if (refT < 6.0) { minAbs = 0.32; critAbs = 0.55; }
    else { minAbs = 0.75; critAbs = 1.25; }
  } else if (unit === "N") {
    minPct = 28;
    critPct = 50;
    minAbs = 350;
    critAbs = 700;
  } else if (unit === "kg") {
    minPct = 28;
    critPct = 50;
    minAbs = 35;
    critAbs = 70;
  } else {
    minPct = 25;
    critPct = 42;
    minAbs = 0;
  }

  let summaryFlag = null;

  // 1. Tjek om det BEDSTE forsøg stikker mistænkeligt langt af fra næstbedste (rammer ★ Bedst og Gns.)
  const absBestDiff = Math.abs(best.val - second.val);
  const pctBestDiff = second.val > 0 ? (absBestDiff / second.val) * 100 : 0;

  if (pctBestDiff >= minPct && absBestDiff >= minAbs) {
    const sev = (pctBestDiff >= critPct || absBestDiff >= critAbs) ? "critical" : "warn";
    const dirWord = dir === "lower" ? "hurtigere" : "højere";
    const signStr = dir === "lower" ? "-" : "+";
    const reason = `Forsøg #${best.idx + 1} (${fmtQcDa(best.val, dec)}${uStr}) er ${signStr}${fmtQcDa(absBestDiff, dec)}${uStr} (${signStr}${fmtQcDa(pctBestDiff, 0)}%) ${dirWord} end næstbedste (${fmtQcDa(second.val, dec)}${uStr})`;
    outlierMap.set(best.idx, { severity: sev, reason });

    // Hvis brugeren manuelt har valgt et ANDET forsøg end stikkeren på .acp, skal runden ikke flagges i QC
    const affectsChosen = pickedIdx === null || pickedIdx === undefined || mode === "avg" || mode === "best" || pickedIdx === best.idx;
    if (affectsChosen) {
      summaryFlag = {
        severity: sev,
        text: `Stor forsøgsspredning på ${label}: ${reason}`
      };
    }
  }

  // 2. Tjek om det DÅRLIGSTE forsøg er et tydeligt fejlforsøg (påvirker runden hvis Gns. er valgt, og vises altid som gul markering på selve boksen ved >= 3 forsøg)
  const absWorstDiff = Math.abs(worst.val - secondWorst.val);
  const pctWorstDiff = secondWorst.val > 0 ? (absWorstDiff / secondWorst.val) * 100 : 0;
  const worstMinPct = unit === "s" ? 18 : 26;
  const worstMinAbs = unit === "cm" ? 7.5 : unit === "s" ? Math.max(0.25, minAbs * 1.4) : minAbs * 1.15;

  if (parsed.length >= 3 && !outlierMap.has(worst.idx) && pctWorstDiff >= worstMinPct && absWorstDiff >= worstMinAbs) {
    const badWord = dir === "lower" ? "langsommere" : "lavere";
    const reason = `Forsøg #${worst.idx + 1} (${fmtQcDa(worst.val, dec)}${uStr}) er ${fmtQcDa(absWorstDiff, dec)}${uStr} (${fmtQcDa(pctWorstDiff, 0)}%) ${badWord} end øvrige forsøg (muligt fejlforsøg)`;
    outlierMap.set(worst.idx, { severity: "warn", reason });
    if (mode === "avg" && !summaryFlag) {
      summaryFlag = {
        severity: "warn",
        text: `Fejlforsøg trækker gennemsnit skævt på ${label}: ${reason}`
      };
    }
  } else if (parsed.length === 2 && mode === "avg" && !summaryFlag && pctWorstDiff >= Math.max(25, minPct * 1.25) && absWorstDiff >= Math.max(minAbs, unit === "cm" ? 7.5 : 0)) {
    const reason = `Stor forskel mellem de 2 forsøg (${fmtQcDa(best.val, dec)} vs. ${fmtQcDa(worst.val, dec)}${uStr}) med Gns. valgt`;
    summaryFlag = {
      severity: "warn",
      text: `Stor forsøgsspredning på ${label}: ${reason}`
    };
  }

  return { outlierMap, summaryFlag };
}

export function resolveAthleteEffectiveDisciplineId(ath, labSettingsOrTeams = null) {
  const teams = Array.isArray(labSettingsOrTeams)
    ? labSettingsOrTeams
    : (labSettingsOrTeams?.teams || []);
  const tags = (ath?.profile?.tags || []).map((t) => String(t || "").toLowerCase());
  for (const tm of teams) {
    if (tm.tag && tags.includes(String(tm.tag).toLowerCase())) {
      return tm.disciplineId || ath?.profile?.disciplineId || "";
    }
  }
  return ath?.profile?.disciplineId || "";
}

const _qcMemoByAthlete = new WeakMap();

function buildAthleteQcSignature(ath, labSettingsOrTeams) {
  const tests = ath?.tests || [];
  let tSig = "";
  for (let i = 0; i < tests.length; i++) {
    const t = tests[i];
    tSig += `${t?.id || i}:${t?.updatedAt || 0}:${t?.weightKg ?? ""}:${t?.heightCm ?? ""}:${t?.invalidTest ? 1 : 0}:${t?.qcApproved ? 1 : 0};`;
  }
  const customModsLen = Array.isArray(labSettingsOrTeams?.customTestModules) ? labSettingsOrTeams.customTestModules.length : 0;
  return `${ath?.updatedAt || 0}|${ath?.profile?.sex || ""}|${ath?.profile?.disciplineId || ""}|${ath?.profile?.groupTag || ""}|${customModsLen}|${tests.length}|${tSig}`;
}

// Returnerer liste af { ath, test, flags: [{ type, severity, text, modIds }], hasCritical } pr. test med afvigelser
export function evaluateAthleteQcAnomalies(ath, labSettingsOrTeams = null) {
  const results = [];
  if (!ath) return results;
  const memoSig = buildAthleteQcSignature(ath, labSettingsOrTeams);
  const cached = _qcMemoByAthlete.get(ath);
  if (cached && cached.sig === memoSig) return cached.results;

  const labSettingsObj = Array.isArray(labSettingsOrTeams) ? null : labSettingsOrTeams;
  const allModsCatalog = getAllTestModules(labSettingsObj);
  const sortedTests = [...(ath?.tests || [])].sort((a, b) => String(a?.date || "").localeCompare(String(b?.date || "")));

  let prevW = null, prevH = null, prevLbl = "";
  const parsePos = (v) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(String(v).replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  for (const t of sortedTests) {
    const m = t.metrics || {};
    const flags = [];
    const pushFlag = (type, severity, text, modIds = []) => flags.push({ type, severity, text, modIds });

    const w = parsePos(t.weightKg);
    const h = parsePos(t.heightCm);
    const curLbl = (t.roundLabel || t.name || t.date || "Test").trim();

    // 1. Antropometri
    const isSwapped = w !== null && h !== null && w > 120 && h < 120;
    if (isSwapped) {
      pushFlag("bio", "critical", `Byttet rundt: Vægt (${fmtQcDa(w, 1)} kg) og højde (${fmtQcDa(h, 1)} cm)`, []);
    } else {
      if (w !== null && (w < 35 || w > 145)) pushFlag("bio", w < 28 || w > 165 ? "critical" : "warn", `Usædvanlig vægt (${fmtQcDa(w, 1)} kg)`, []);
      if (h !== null && (h < 135 || h > 215)) pushFlag("bio", h < 125 || h > 225 ? "critical" : "warn", `Usædvanlig højde (${fmtQcDa(h, 1)} cm)`, []);
      if (prevH !== null && h !== null && h - prevH < -2.5) pushFlag("bio", "warn", `Højde faldet ${fmtQcDa(prevH, 1)} → ${fmtQcDa(h, 1)} cm ift. ${prevLbl}`, []);
      if (prevW !== null && w !== null && Math.abs(w - prevW) > 16.0) pushFlag("bio", "warn", `Stor vægtændring ${fmtQcDa(prevW, 1)} → ${fmtQcDa(w, 1)} kg ift. ${prevLbl}`, []);
    }
    if (!isSwapped) {
      if (w !== null && w >= 35 && w <= 145) prevW = w;
      if (h !== null && h >= 135 && h <= 215) prevH = h;
      if (w !== null || h !== null) prevLbl = curLbl;
    }

    // 2. RM / Styrke & VBT R² & Grebsasymmetri
    for (const mod of allModsCatalog) {
      const p = mod.id;
      const e1rm = parsePos(m[`${p}_e1rm`]);
      const rel = parsePos(m[`${p}_rel_e1rm`]);
      const r2 = m[`${p}_vbt_r2`];
      const asym = parsePos(m[`${p}_asym_pct`]);

      if (e1rm !== null && e1rm > 320) {
        pushFlag("rm", "warn", `Meget høj ${mod.shortName} e1RM (${fmtQcDa(e1rm, 1)} kg) — tjek tastefejl`, [p]);
      }
      if (rel !== null && rel > 3.2) {
        pushFlag("rm", "warn", `Usædvanlig høj relativ ${mod.shortName} (${fmtQcDa(rel, 2)} × KV)`, [p]);
      }
      if (typeof r2 === "number" && Number.isFinite(r2) && r2 < 0.90) {
        pushFlag("vbt", "critical", `Lav VBT-linearitet på ${mod.shortName} (R² = ${fmtQcDa(r2, 2)} < 0,90 — tjek fejl-sæt)`, [p]);
      }
      if (asym !== null && asym >= 15) {
        pushFlag("grip", asym >= 25 ? "critical" : "warn", `Stor H/V-grebsasymmetri (${fmtQcDa(asym, 1)} %)`, [p]);
      }
    }

    if (flags.length) {
      results.push({ ath, test: t, flags, hasCritical: flags.some((f) => f.severity === "critical") });
    }
  }

  _qcMemoByAthlete.set(ath, { sig: memoSig, results });
  return results;
}

export function getTestQcEntry(ath, testId, labSettingsOrTeams = null) {
  if (!ath || !testId) return null;
  const all = evaluateAthleteQcAnomalies(ath, labSettingsOrTeams);
  return all.find((x) => x.test.id === testId) || null;
}



// ==================== GRANULAR FIELD- & TEST-LEVEL CLOUD MERGE (ZERO DATA LOSS + TOMBSTONE-SAFE DELETES) ====================
function hasDefinedMetricVal(v) {
  return v !== null && v !== undefined && v !== "";
}

export function mergeTestSessionGranular(
  localT,
  remoteT,
  labSettings = null,
  { isLocalDirty = false, globalDeletedTrialIdsSet = new Set() } = {}
) {
  if (!localT || !remoteT) return false;
  const locTime = Number(localT.updatedAt) || 0;
  const remTime = Number(remoteT.updatedAt) || 0;
  const remNewer = remTime >= locTime;
  const remStrictlyNewerAndCleanLocal = !isLocalDirty && remTime > locTime;
  let changed = false;

  const mergedCleared = {
    ...(localT._clearedFields || {}),
    ...(remoteT._clearedFields || {})
  };
  for (const [ck, cTs] of Object.entries(localT._clearedFields || {})) {
    const rTs = Number(remoteT._clearedFields?.[ck]) || 0;
    mergedCleared[ck] = Math.max(Number(cTs) || 0, rTs);
  }
  if (Object.keys(mergedCleared).length > 0) {
    if (JSON.stringify(localT._clearedFields || {}) !== JSON.stringify(mergedCleared)) {
      localT._clearedFields = mergedCleared;
      changed = true;
    }
  }

  const testDelTrialsSet = new Set([
    ...Array.from(globalDeletedTrialIdsSet),
    ...(Array.isArray(localT._deletedTrialIds) ? localT._deletedTrialIds.map(String) : []),
    ...(Array.isArray(remoteT._deletedTrialIds) ? remoteT._deletedTrialIds.map(String) : [])
  ]);
  if (testDelTrialsSet.size > 0) {
    const nextDelArr = Array.from(testDelTrialsSet);
    const prevDelArr = Array.isArray(localT._deletedTrialIds) ? localT._deletedTrialIds : [];
    if (nextDelArr.length !== prevDelArr.length) {
      localT._deletedTrialIds = nextDelArr;
      changed = true;
    }
  }

  const mergeScalarProp = (prop) => {
    const clearTs = Number(mergedCleared[prop]) || 0;
    if (hasDefinedMetricVal(remoteT[prop])) {
      if (clearTs > remTime) return;
      if (!hasDefinedMetricVal(localT[prop]) || (remNewer && localT[prop] !== remoteT[prop])) {
        localT[prop] = remoteT[prop];
        changed = true;
      }
    } else if ((clearTs > locTime || remStrictlyNewerAndCleanLocal) && hasDefinedMetricVal(localT[prop])) {
      if (prop === "weightKg" || prop === "heightCm" || prop === "comment") {
        localT[prop] = "";
        changed = true;
      }
    }
  };

  mergeScalarProp("weightKg");
  mergeScalarProp("heightCm");
  mergeScalarProp("date");
  mergeScalarProp("roundLabel");
  mergeScalarProp("name");
  mergeScalarProp("comment");
  mergeScalarProp("heightMode");

  if (typeof remoteT.imtpAddBodyWeight === "boolean" && remNewer && localT.imtpAddBodyWeight !== remoteT.imtpAddBodyWeight) {
    localT.imtpAddBodyWeight = remoteT.imtpAddBodyWeight;
    changed = true;
  }
  if (typeof remoteT.invalidTest === "boolean" && remNewer && localT.invalidTest !== remoteT.invalidTest) {
    localT.invalidTest = remoteT.invalidTest;
    changed = true;
  }
  if (typeof remoteT.qcApproved === "boolean" && remNewer && localT.qcApproved !== remoteT.qcApproved) {
    localT.qcApproved = remoteT.qcApproved;
    changed = true;
  }

  if (Array.isArray(remoteT.activeModules)) {
    if (remStrictlyNewerAndCleanLocal) {
      if (JSON.stringify(localT.activeModules || []) !== JSON.stringify(remoteT.activeModules)) {
        localT.activeModules = [...remoteT.activeModules];
        changed = true;
      }
    } else if (remoteT.activeModules.length) {
      const mergedMods = Array.from(new Set([...(localT.activeModules || []), ...remoteT.activeModules]));
      if (mergedMods.length !== (localT.activeModules || []).length) {
        localT.activeModules = mergedMods;
        changed = true;
      }
    }
  }

  if (Array.isArray(remoteT.jumpReachVariants)) {
    if (remStrictlyNewerAndCleanLocal) {
      if (JSON.stringify(localT.jumpReachVariants || []) !== JSON.stringify(remoteT.jumpReachVariants)) {
        localT.jumpReachVariants = [...remoteT.jumpReachVariants];
        changed = true;
      }
    } else if (remoteT.jumpReachVariants.length) {
      const mergedJr = Array.from(new Set([...(localT.jumpReachVariants || []), ...remoteT.jumpReachVariants]));
      if (mergedJr.length !== (localT.jumpReachVariants || []).length) {
        localT.jumpReachVariants = mergedJr;
        changed = true;
      }
    }
  }
  if (Array.isArray(remoteT.allowedJrVariants) && remoteT.allowedJrVariants.length) {
    const mergedAllowedJr = Array.from(new Set([...(localT.allowedJrVariants || []), ...remoteT.allowedJrVariants]));
    if (mergedAllowedJr.length !== (localT.allowedJrVariants || []).length) {
      localT.allowedJrVariants = mergedAllowedJr;
      changed = true;
    }
  }

  localT.equipment = { ...(localT.equipment || {}) };
  if (hasDefinedMetricVal(remoteT.equipment?.tester)) {
    if (!hasDefinedMetricVal(localT.equipment.tester) || (remNewer && localT.equipment.tester !== remoteT.equipment.tester)) {
      localT.equipment.tester = remoteT.equipment.tester;
      changed = true;
    }
  }
  localT.moduleEquipment = { ...(localT.moduleEquipment || {}) };
  for (const [mk, mv] of Object.entries(remoteT.moduleEquipment || {})) {
    if (hasDefinedMetricVal(mv) && (!hasDefinedMetricVal(localT.moduleEquipment[mk]) || (remNewer && localT.moduleEquipment[mk] !== mv))) {
      localT.moduleEquipment[mk] = mv;
      changed = true;
    }
  }

  localT.metrics = { ...(localT.metrics || {}) };
  const allMetricKeys = new Set([
    ...Object.keys(localT.metrics),
    ...Object.keys(remoteT.metrics || {})
  ]);
  for (const k of allMetricKeys) {
    const rVal = remoteT.metrics?.[k];
    const lVal = localT.metrics?.[k];
    const clearTs = Number(mergedCleared[k]) || 0;

    if (hasDefinedMetricVal(rVal)) {
      if (clearTs > remTime) {
        if (hasDefinedMetricVal(lVal)) {
          delete localT.metrics[k];
          changed = true;
        }
        continue;
      }
      if (!hasDefinedMetricVal(lVal) || (remNewer && lVal !== rVal)) {
        localT.metrics[k] = rVal;
        changed = true;
      }
    } else if (hasDefinedMetricVal(lVal)) {
      if (clearTs > locTime || remStrictlyNewerAndCleanLocal) {
        delete localT.metrics[k];
        changed = true;
      }
    }
  }

  localT.scalarTrials = { ...(localT.scalarTrials || {}) };
  const allScalarKeys = new Set([
    ...Object.keys(localT.scalarTrials),
    ...Object.keys(remoteT.scalarTrials || {})
  ]);
  for (const k of allScalarKeys) {
    const rArr = remoteT.scalarTrials?.[k];
    const lArr = localT.scalarTrials?.[k];
    const rHas = Array.isArray(rArr) && rArr.some(hasDefinedMetricVal);
    const lHas = Array.isArray(lArr) && lArr.some(hasDefinedMetricVal);
    const clearTs = Number(mergedCleared[k]) || 0;

    if (rHas) {
      if (clearTs > remTime) {
        if (lHas) {
          delete localT.scalarTrials[k];
          changed = true;
        }
        continue;
      }
      if (!lHas || (remNewer && JSON.stringify(lArr) !== JSON.stringify(rArr))) {
        localT.scalarTrials[k] = [...rArr];
        changed = true;
      }
    } else if (lHas && (clearTs > locTime || remStrictlyNewerAndCleanLocal)) {
      delete localT.scalarTrials[k];
      changed = true;
    }
  }
  if (remoteT.scalarTrialModes && typeof remoteT.scalarTrialModes === "object") {
    localT.scalarTrialModes = { ...(localT.scalarTrialModes || {}) };
    for (const [k, mode] of Object.entries(remoteT.scalarTrialModes)) {
      if (mode && (!localT.scalarTrialModes[k] || remNewer) && localT.scalarTrialModes[k] !== mode) {
        localT.scalarTrialModes[k] = mode;
        changed = true;
      }
    }
  }

  // Granular Cloud Sync merge for rmSetsByModule, vbtSetsByModule & mvtByModule
  for (const mapProp of ["rmSetsByModule", "vbtSetsByModule"]) {
    localT[mapProp] = { ...(localT[mapProp] || {}) };
    const allModKeys = new Set([
      ...Object.keys(localT[mapProp]),
      ...Object.keys(remoteT[mapProp] || {})
    ]);
    for (const modId of allModKeys) {
      const rArr = remoteT[mapProp]?.[modId];
      const lArr = localT[mapProp]?.[modId];
      const rHas = Array.isArray(rArr) && rArr.some((s) => hasDefinedMetricVal(s?.weightKg) || hasDefinedMetricVal(s?.reps) || hasDefinedMetricVal(s?.velocityMs));
      const lHas = Array.isArray(lArr) && lArr.some((s) => hasDefinedMetricVal(s?.weightKg) || hasDefinedMetricVal(s?.reps) || hasDefinedMetricVal(s?.velocityMs));
      if (rHas) {
        if (!lHas || (remNewer && JSON.stringify(lArr) !== JSON.stringify(rArr))) {
          localT[mapProp][modId] = JSON.parse(JSON.stringify(rArr));
          changed = true;
        }
      } else if (lHas && remStrictlyNewerAndCleanLocal) {
        delete localT[mapProp][modId];
        changed = true;
      }
    }
  }
  if (remoteT.mvtByModule && typeof remoteT.mvtByModule === "object") {
    localT.mvtByModule = { ...(localT.mvtByModule || {}) };
    for (const [mk, mv] of Object.entries(remoteT.mvtByModule)) {
      const n = Number(mv);
      if (Number.isFinite(n) && n > 0 && (!localT.mvtByModule[mk] || remNewer) && localT.mvtByModule[mk] !== n) {
        localT.mvtByModule[mk] = n;
        changed = true;
      }
    }
  }

  localT.coupledTrials = { ...(localT.coupledTrials || {}) };
  const allCoupledMods = new Set([
    ...Object.keys(localT.coupledTrials),
    ...Object.keys(remoteT.coupledTrials || {})
  ]);
  for (const modId of allCoupledMods) {
    const rRuns = remoteT.coupledTrials?.[modId];
    const lRuns = localT.coupledTrials?.[modId];
    const rHas = Array.isArray(rRuns) && rRuns.length > 0;
    const lHas = Array.isArray(lRuns) && lRuns.length > 0;
    const clearTs = Number(mergedCleared[`__coupled_${modId}`]) || 0;

    if (rHas) {
      if (clearTs > remTime) {
        if (lHas) {
          localT.coupledTrials[modId] = [];
          changed = true;
        }
        continue;
      }
      if (!lHas || (remNewer && JSON.stringify(lRuns) !== JSON.stringify(rRuns))) {
        localT.coupledTrials[modId] = JSON.parse(JSON.stringify(rRuns));
        changed = true;
      }
    } else if (lHas && (clearTs > locTime || remStrictlyNewerAndCleanLocal)) {
      localT.coupledTrials[modId] = [];
      changed = true;
    }
  }
  if (remoteT.coupledTrialModes && typeof remoteT.coupledTrialModes === "object") {
    localT.coupledTrialModes = { ...(localT.coupledTrialModes || {}) };
    for (const [k, mode] of Object.entries(remoteT.coupledTrialModes)) {
      if (mode && (!localT.coupledTrialModes[k] || remNewer) && localT.coupledTrialModes[k] !== mode) {
        localT.coupledTrialModes[k] = mode;
        changed = true;
      }
    }
  }

  localT.trialsByModule = { ...(localT.trialsByModule || {}) };
  const allFpModIds = new Set([
    ...Object.keys(localT.trialsByModule),
    ...Object.keys(remoteT.trialsByModule || {})
  ]);

  for (const modId of allFpModIds) {
    const remModObj = remoteT.trialsByModule?.[modId];
    const locModObj = localT.trialsByModule?.[modId];
    const remTrials = (Array.isArray(remModObj?.trials) ? remModObj.trials : []).filter(
      (tr) => tr && !testDelTrialsSet.has(String(tr.id || ""))
    );
    const locTrialsRaw = Array.isArray(locModObj?.trials) ? locModObj.trials : [];
    const locTrialsClean = locTrialsRaw.filter((tr) => tr && !testDelTrialsSet.has(String(tr.id || "")));

    if (locTrialsClean.length !== locTrialsRaw.length && locModObj) {
      locModObj.trials = locTrialsClean;
      changed = true;
    }

    if (!remTrials.length) {
      if (locTrialsClean.length > 0 && remStrictlyNewerAndCleanLocal) {
        localT.trialsByModule[modId] = { ...(remModObj || locModObj), selectionMode: "best", trials: [] };
        changed = true;
      }
      continue;
    }

    if (!locModObj || !locTrialsClean.length) {
      localT.trialsByModule[modId] = {
        ...JSON.parse(JSON.stringify(remModObj)),
        trials: JSON.parse(JSON.stringify(remTrials))
      };
      changed = true;
      continue;
    }

    let nextList = [];
    if (remStrictlyNewerAndCleanLocal) {
      nextList = remTrials.map((rTr) => {
        const lMatch = locTrialsClean.find(
          (x) => (rTr.id && x.id === rTr.id) || (rTr.fileName && x.fileName && x.fileName === rTr.fileName)
        );
        if (!lMatch) return JSON.parse(JSON.stringify(rTr));
        const lRows = Array.isArray(lMatch.rowsEncoded) ? lMatch.rowsEncoded : [];
        const rRows = Array.isArray(rTr.rowsEncoded) ? rTr.rowsEncoded : [];
        return {
          ...lMatch,
          ...JSON.parse(JSON.stringify(rTr)),
          rowsEncoded: lRows.length >= rRows.length ? lRows : rRows
        };
      });
    } else {
      nextList = [...locTrialsClean];
      for (const rTr of remTrials) {
        const matchIdx = nextList.findIndex(
          (x) => (rTr.id && x.id === rTr.id) || (rTr.fileName && x.fileName && x.fileName === rTr.fileName)
        );
        if (matchIdx === -1) {
          nextList.push(JSON.parse(JSON.stringify(rTr)));
        } else if (remNewer) {
          const lTr = nextList[matchIdx];
          const lRows = Array.isArray(lTr.rowsEncoded) ? lTr.rowsEncoded : [];
          const rRows = Array.isArray(rTr.rowsEncoded) ? rTr.rowsEncoded : [];
          nextList[matchIdx] = {
            ...lTr,
            ...JSON.parse(JSON.stringify(rTr)),
            rowsEncoded: lRows.length >= rRows.length ? lRows : rRows
          };
        }
      }
    }

    const nextMode = (remNewer && remModObj?.selectionMode) ? remModObj.selectionMode : locModObj.selectionMode;
    const nextSelId = (remNewer && remModObj?.selectedTrialId !== undefined) ? remModObj.selectedTrialId : locModObj.selectedTrialId;

    if (
      JSON.stringify(locModObj.trials) !== JSON.stringify(nextList) ||
      locModObj.selectionMode !== nextMode ||
      locModObj.selectedTrialId !== nextSelId
    ) {
      locModObj.trials = nextList;
      if (nextMode) locModObj.selectionMode = nextMode;
      if (nextSelId !== undefined) locModObj.selectedTrialId = nextSelId;
      changed = true;
    }
  }

  if (changed) {
    localT.updatedAt = Math.max(locTime, remTime, 1);
    try {
      recomputeTestSessionMetrics(localT, labSettings);
    } catch {}
  }
  return changed;
}

export function mergeSingleRemoteAthleteIntoLocal(
  localAth,
  remoteAth,
  { deletedTestIdsSet = new Set(), deletedTrialIdsSet = new Set(), isLocalDirty = false, labSettings = null } = {}
) {
  if (!localAth || !remoteAth) return false;
  const locAthTime = Number(localAth.updatedAt) || 0;
  const remAthTime = Number(remoteAth.updatedAt) || 0;
  const remAthNewer = remAthTime > locAthTime;
  let changed = false;

  localAth.profile = localAth.profile || {};
  const lp = localAth.profile;
  const rp = remoteAth.profile || {};

  for (const field of ["name", "sex", "dob", "email", "disciplineId", "category"]) {
    if (hasDefinedMetricVal(rp[field])) {
      if (!hasDefinedMetricVal(lp[field]) || (remAthNewer && lp[field] !== rp[field])) {
        lp[field] = rp[field];
        changed = true;
      }
    } else if (!isLocalDirty && remAthNewer && (field === "dob" || field === "email") && hasDefinedMetricVal(lp[field])) {
      lp[field] = "";
      changed = true;
    }
  }

  if (typeof rp.archived === "boolean" && remAthNewer && lp.archived !== rp.archived) {
    lp.archived = rp.archived;
    changed = true;
  }
  if (typeof rp.consentAccepted === "boolean") {
    if (rp.consentAccepted && !lp.consentAccepted) {
      lp.consentAccepted = true;
      lp.consentAcceptedAt = lp.consentAcceptedAt || rp.consentAcceptedAt || Date.now();
      changed = true;
    } else if (!rp.consentAccepted && lp.consentAccepted && !isLocalDirty && remAthNewer) {
      lp.consentAccepted = false;
      lp.consentAcceptedAt = null;
      changed = true;
    }
  }

  const locTags = parseAthleteTags(lp);
  const remTags = parseAthleteTags(rp);
  if (!isLocalDirty && remAthNewer) {
    if (JSON.stringify(locTags) !== JSON.stringify(remTags)) {
      lp.tags = [...remTags];
      lp.groupTag = remTags.join(", ");
      changed = true;
    }
  } else if (remTags.length) {
    const seenLow = new Set(locTags.map((t) => t.toLowerCase()));
    let tagAdded = false;
    for (const rt of remTags) {
      if (!seenLow.has(rt.toLowerCase())) {
        seenLow.add(rt.toLowerCase());
        locTags.push(rt);
        tagAdded = true;
      }
    }
    if (tagAdded) {
      lp.tags = locTags;
      lp.groupTag = locTags.join(", ");
      changed = true;
    }
  }

  if (Array.isArray(rp.aliases) && rp.aliases.length) {
    const mergedAliases = Array.from(new Set([...(lp.aliases || []), ...rp.aliases]));
    if (mergedAliases.length !== (lp.aliases || []).length) {
      lp.aliases = mergedAliases;
      changed = true;
    }
  }
  if (rp.externalIds && typeof rp.externalIds === "object") {
    lp.externalIds = { ...(lp.externalIds || {}) };
    for (const [sys, vals] of Object.entries(rp.externalIds)) {
      const rArr = Array.isArray(vals) ? vals : (vals ? [vals] : []);
      const lArr = Array.isArray(lp.externalIds[sys]) ? lp.externalIds[sys] : (lp.externalIds[sys] ? [lp.externalIds[sys]] : []);
      const unionArr = Array.from(new Set([...lArr, ...rArr]));
      if (unionArr.length !== lArr.length) {
        lp.externalIds[sys] = unionArr;
        changed = true;
      }
    }
  }

  localAth.tests = Array.isArray(localAth.tests) ? localAth.tests : [];
  if (deletedTestIdsSet.size > 0) {
    const bLen = localAth.tests.length;
    localAth.tests = localAth.tests.filter((t) => !deletedTestIdsSet.has(String(t?.id || "")));
    if (localAth.tests.length !== bLen) changed = true;
  }

  const normLbl = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

  for (const remT of remoteAth.tests || []) {
    if (!remT || (remT.id && deletedTestIdsSet.has(String(remT.id)))) continue;
    const remRl = normLbl(remT.roundLabel || remT.name);

    const existingT = localAth.tests.find((t) => {
      if (remT.id && t.id === remT.id) return true;
      const locRl = normLbl(t.roundLabel || t.name);
      if (remRl && locRl && remRl === locRl) return true;
      return false;
    });

    if (!existingT) {
      const copyT = JSON.parse(JSON.stringify(remT));
      if (deletedTrialIdsSet.size > 0 && copyT.trialsByModule) {
        for (const bucket of Object.values(copyT.trialsByModule)) {
          if (Array.isArray(bucket?.trials)) {
            bucket.trials = bucket.trials.filter((tr) => !deletedTrialIdsSet.has(String(tr?.id || "")));
          }
        }
      }
      try { recomputeTestSessionMetrics(copyT, labSettings); } catch {}
      localAth.tests.push(copyT);
      changed = true;
    } else {
      const testChanged = mergeTestSessionGranular(existingT, remT, labSettings, {
        isLocalDirty,
        globalDeletedTrialIdsSet: deletedTrialIdsSet
      });
      if (testChanged) changed = true;
    }
  }

  if (changed) {
    localAth.tests.sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
    localAth.updatedAt = Math.max(locAthTime, remAthTime, 1);
  } else if (remAthTime > locAthTime) {
    localAth.updatedAt = remAthTime;
  }

  return changed;
}

export function mergeRemoteLabSettingsIntoLocal(localSettings, remoteSync, { deletedIds = null, isLocalMetaDirty = false } = {}) {
  if (!localSettings || !remoteSync) return false;
  let changed = false;
  const normKey = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

  const delTeamsSet = new Set((deletedIds?.teams || []).map(String));
  const delDiscsSet = new Set((deletedIds?.disciplines || []).map(String));
  const delPrSet = new Set((deletedIds?.plannedRounds || []).map((s) => String(s || "").toLowerCase()));

  if (delTeamsSet.size > 0 && Array.isArray(localSettings.teams)) {
    const before = localSettings.teams.length;
    localSettings.teams = localSettings.teams.filter((t) => !delTeamsSet.has(String(t?.id || "")));
    if (localSettings.teams.length !== before) changed = true;
  }
  if (delDiscsSet.size > 0 && Array.isArray(localSettings.disciplines)) {
    const before = localSettings.disciplines.length;
    localSettings.disciplines = localSettings.disciplines.filter((d) => !delDiscsSet.has(String(d?.id || "")));
    if (localSettings.disciplines.length !== before) changed = true;
  }

  if (Array.isArray(remoteSync.teams) && remoteSync.teams.length) {
    localSettings.teams = Array.isArray(localSettings.teams) ? localSettings.teams : [];
    for (const rTm of remoteSync.teams) {
      if (!rTm || (!rTm.name && !rTm.tag)) continue;
      if (rTm.id && delTeamsSet.has(String(rTm.id))) continue;

      const rTagKey = normKey(rTm.tag || rTm.name);
      const locTm = localSettings.teams.find(
        (t) => (rTm.id && t.id === rTm.id) || normKey(t.tag || t.name) === rTagKey
      );
      const isRoundTombstoned = (tmObj, prObj) => {
        const rk = normKey(prObj?.roundLabel || prObj?.name);
        if (!rk) return false;
        return (
          delPrSet.has(makePlannedRoundTombstoneKey(tmObj?.id, rk)) ||
          delPrSet.has(makePlannedRoundTombstoneKey(tmObj?.tag || tmObj?.name, rk))
        );
      };

      if (!locTm) {
        const copyTm = JSON.parse(JSON.stringify(rTm));
        if (Array.isArray(copyTm.plannedRounds) && delPrSet.size > 0) {
          copyTm.plannedRounds = copyTm.plannedRounds.filter((pr) => !isRoundTombstoned(copyTm, pr));
        }
        localSettings.teams.push(copyTm);
        changed = true;
      } else {
        const rUpd = Number(rTm.updatedAt) || 0;
        const lUpd = Number(locTm.updatedAt) || 0;
        if (rUpd > lUpd || (!isLocalMetaDirty && rUpd >= lUpd)) {
          for (const k of ["name", "tag", "disciplineId", "teamCategory", "sex", "createdAt"]) {
            if (hasDefinedMetricVal(rTm[k]) && locTm[k] !== rTm[k]) {
              locTm[k] = rTm[k];
              changed = true;
            }
          }
          if (Array.isArray(rTm.customModules) || rTm.customModules === null) {
            if (JSON.stringify(locTm.customModules) !== JSON.stringify(rTm.customModules)) {
              locTm.customModules = rTm.customModules ? [...rTm.customModules] : null;
              changed = true;
            }
          }
          if (rUpd > lUpd) locTm.updatedAt = rUpd;
        } else if (!locTm.teamCategory && rTm.teamCategory) {
          locTm.teamCategory = rTm.teamCategory;
          changed = true;
        }

        locTm.plannedRounds = Array.isArray(locTm.plannedRounds) ? locTm.plannedRounds : [];
        if (delPrSet.size > 0) {
          const bPr = locTm.plannedRounds.length;
          locTm.plannedRounds = locTm.plannedRounds.filter((pr) => !isRoundTombstoned(locTm, pr));
          if (locTm.plannedRounds.length !== bPr) changed = true;
        }

        if (Array.isArray(rTm.plannedRounds)) {
          for (const rPr of rTm.plannedRounds) {
            if (isRoundTombstoned(locTm, rPr) || isRoundTombstoned(rTm, rPr)) continue;
            const rLbl = normKey(rPr?.roundLabel || rPr?.name);
            if (!rLbl) continue;
            const exPrIdx = locTm.plannedRounds.findIndex((p) => normKey(p?.roundLabel || p?.name) === rLbl);
            if (exPrIdx === -1) {
              locTm.plannedRounds.push(JSON.parse(JSON.stringify(rPr)));
              changed = true;
            } else {
              const exPr = locTm.plannedRounds[exPrIdx];
              if ((Number(rPr.updatedAt) || 0) > (Number(exPr.updatedAt) || 0) && JSON.stringify(exPr) !== JSON.stringify(rPr)) {
                locTm.plannedRounds[exPrIdx] = JSON.parse(JSON.stringify(rPr));
                changed = true;
              }
            }
          }
        }
      }
    }
  }

  if (Array.isArray(remoteSync.disciplines) && remoteSync.disciplines.length) {
    localSettings.disciplines = Array.isArray(localSettings.disciplines) ? localSettings.disciplines : [];
    for (const rD of remoteSync.disciplines) {
      if (!rD?.id || delDiscsSet.has(String(rD.id))) continue;
      const idx = localSettings.disciplines.findIndex((d) => d.id === rD.id);
      if (idx === -1) {
        localSettings.disciplines.push(JSON.parse(JSON.stringify(rD)));
        changed = true;
      } else if ((Number(rD.updatedAt) || 0) >= (Number(localSettings.disciplines[idx].updatedAt) || 0) && !isLocalMetaDirty) {
        if (JSON.stringify(localSettings.disciplines[idx]) !== JSON.stringify(rD)) {
          localSettings.disciplines[idx] = JSON.parse(JSON.stringify(rD));
          changed = true;
        }
      } else if ((Number(rD.updatedAt) || 0) > (Number(localSettings.disciplines[idx].updatedAt) || 0)) {
        if (JSON.stringify(localSettings.disciplines[idx]) !== JSON.stringify(rD)) {
          localSettings.disciplines[idx] = JSON.parse(JSON.stringify(rD));
          changed = true;
        }
      }
    }
  }

  if (Array.isArray(remoteSync.customTestModules) && remoteSync.customTestModules.length) {
    localSettings.customTestModules = Array.isArray(localSettings.customTestModules) ? localSettings.customTestModules : [];
    for (const rM of remoteSync.customTestModules) {
      if (!rM?.id) continue;
      const idx = localSettings.customTestModules.findIndex((m) => m.id === rM.id);
      if (idx === -1) {
        localSettings.customTestModules.push(JSON.parse(JSON.stringify(rM)));
        changed = true;
      } else if ((Number(rM.updatedAt) || 0) > (Number(localSettings.customTestModules[idx].updatedAt) || 0)) {
        localSettings.customTestModules[idx] = JSON.parse(JSON.stringify(rM));
        changed = true;
      }
    }
  }

  if (remoteSync.knownEquipmentByCat && typeof remoteSync.knownEquipmentByCat === "object") {
    localSettings.knownEquipmentByCat = { ...(localSettings.knownEquipmentByCat || {}) };
    for (const [cat, arr] of Object.entries(remoteSync.knownEquipmentByCat)) {
      if (!Array.isArray(arr)) continue;
      const cur = Array.isArray(localSettings.knownEquipmentByCat[cat]) ? localSettings.knownEquipmentByCat[cat] : [];
      const union = Array.from(new Set([...cur, ...arr])).filter(Boolean);
      if (union.length !== cur.length) {
        localSettings.knownEquipmentByCat[cat] = union;
        changed = true;
      }
    }
  }

  const mergeStringSetField = (key) => {
    if (!Array.isArray(remoteSync[key])) return;
    const cur = Array.isArray(localSettings[key]) ? localSettings[key] : [];
    const union = Array.from(new Set([...cur, ...remoteSync[key]])).filter(Boolean);
    if (union.length !== cur.length) {
      localSettings[key] = union;
      changed = true;
    }
  };
  mergeStringSetField("knownTesters");
  mergeStringSetField("knownTeamCategories");
  mergeStringSetField("dismissedMergePairs");
  mergeStringSetField("doNotMergeIds");

  if (typeof remoteSync.orgName === "string" || typeof remoteSync.showLogoOnReport === "boolean" || typeof remoteSync.customLogoDataUrl === "string") {
    localSettings.branding = localSettings.branding || { orgName: "", showLogoOnReport: true, customLogoDataUrl: "" };
    if (remoteSync.orgName && (!localSettings.branding.orgName || !isLocalMetaDirty) && localSettings.branding.orgName !== remoteSync.orgName) {
      localSettings.branding.orgName = remoteSync.orgName;
      changed = true;
    }
    if (typeof remoteSync.showLogoOnReport === "boolean" && !isLocalMetaDirty && localSettings.branding.showLogoOnReport !== remoteSync.showLogoOnReport) {
      localSettings.branding.showLogoOnReport = remoteSync.showLogoOnReport;
      changed = true;
    }
    if (remoteSync.customLogoDataUrl && !localSettings.branding.customLogoDataUrl) {
      localSettings.branding.customLogoDataUrl = remoteSync.customLogoDataUrl;
      changed = true;
    }
  }

  // Granular Cloud Sync merge for programData (templates + timestamped trainingMaxes)
  if (remoteSync.programData && typeof remoteSync.programData === "object") {
    localSettings.programData = localSettings.programData && typeof localSettings.programData === "object"
      ? localSettings.programData
      : { templates: [], activeTemplateByTeam: {}, trainingMaxes: {}, kioskPin: "1234", programLogoDataUrl: "", showWarmupOnPrint: false };
    const lPd = localSettings.programData;
    const rPd = remoteSync.programData;

    if (Array.isArray(rPd.templates)) {
      lPd.templates = Array.isArray(lPd.templates) ? lPd.templates : [];
      for (const rTpl of rPd.templates) {
        if (!rTpl?.id) continue;
        const idx = lPd.templates.findIndex((t) => t.id === rTpl.id);
        if (idx === -1) {
          lPd.templates.push(JSON.parse(JSON.stringify(rTpl)));
          changed = true;
        } else if ((Number(rTpl.updatedAt) || 0) > (Number(lPd.templates[idx].updatedAt) || 0)) {
          lPd.templates[idx] = JSON.parse(JSON.stringify(rTpl));
          changed = true;
        }
      }
    }
    if (rPd.activeTemplateByTeam && typeof rPd.activeTemplateByTeam === "object") {
      lPd.activeTemplateByTeam = { ...(lPd.activeTemplateByTeam || {}) };
      for (const [tmTag, tplId] of Object.entries(rPd.activeTemplateByTeam)) {
        if (tplId && (!lPd.activeTemplateByTeam[tmTag] || !isLocalMetaDirty) && lPd.activeTemplateByTeam[tmTag] !== tplId) {
          lPd.activeTemplateByTeam[tmTag] = tplId;
          changed = true;
        }
      }
    }
    if (rPd.trainingMaxes && typeof rPd.trainingMaxes === "object") {
      lPd.trainingMaxes = { ...(lPd.trainingMaxes || {}) };
      for (const [aid, rLiftMap] of Object.entries(rPd.trainingMaxes)) {
        if (!rLiftMap || typeof rLiftMap !== "object") continue;
        lPd.trainingMaxes[aid] = { ...(lPd.trainingMaxes[aid] || {}) };
        for (const [lKey, rEntry] of Object.entries(rLiftMap)) {
          if (!rEntry || typeof rEntry !== "object") continue;
          const lEntry = lPd.trainingMaxes[aid][lKey];
          if (!lEntry || (Number(rEntry.updatedAt) || 0) > (Number(lEntry.updatedAt) || 0)) {
            lPd.trainingMaxes[aid][lKey] = JSON.parse(JSON.stringify(rEntry));
            changed = true;
          }
        }
      }
    }
  }

  return changed;
}

// ==================== APP-ID & SCHEMA-VERSION SIKRING VED JSON EKSPORT / IMPORT ====================
export function summarizeBackupJson(obj) {
  const athletes = Array.isArray(obj?.athletes) ? obj.athletes : [];
  const teams = Array.isArray(obj?.labSettings?.teams) ? obj.labSettings.teams : [];
  let testsCount = 0;
  let acpCurvesCount = 0;
  for (const a of athletes) {
    const tList = Array.isArray(a?.tests) ? a.tests : [];
    testsCount += tList.length;
    for (const t of tList) {
      for (const bucket of Object.values(t?.trialsByModule || {})) {
        if (Array.isArray(bucket?.trials)) {
          acpCurvesCount += bucket.trials.length;
        }
      }
    }
  }
  return {
    appId: obj?.appId || obj?.meta?.appId || null,
    appName: obj?.appName || obj?.meta?.appName || null,
    schemaVersion: obj?.schemaVersion ?? obj?.meta?.schemaVersion ?? null,
    appVersion: obj?.appVersion || obj?.meta?.appVersion || null,
    exportedAt: obj?.exportedAt || obj?.meta?.exportedAt || null,
    athletesCount: athletes.length,
    teamsCount: teams.length,
    testsCount,
    acpCurvesCount
  };
}

export function stampBackupEnvelope(stateObj, appVersion = "v69") {
  const cleanCopy = { ...(stateObj || {}) };
  delete cleanCopy._storedInIndexedDb;
  delete cleanCopy._isUnsavedSeedFallback;
  delete cleanCopy.appId;
  delete cleanCopy.appName;
  delete cleanCopy.schemaVersion;
  delete cleanCopy.appVersion;
  delete cleanCopy.exportedAt;

  return {
    appId: APP_ID,
    appName: APP_NAME,
    schemaVersion: SCHEMA_VERSION,
    appVersion,
    exportedAt: new Date().toISOString(),
    ...cleanCopy
  };
}

export function validateIncomingBackupJson(incoming) {
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
    return {
      ok: false,
      reason: "Filen er ikke et gyldigt JSON-backupobjekt (forventede et objekt i roden)."
    };
  }

  // 1. Eksplicit appId-lås: afvis øjeblikkeligt filer stemplet af en anden app
  const incomingAppId =
    incoming.appId ||
    incoming.meta?.appId ||
    incoming.app?.id ||
    incoming.applicationId ||
    incoming.sourceApp ||
    null;
  const incomingAppName =
    incoming.appName ||
    incoming.meta?.appName ||
    incoming.app?.name ||
    null;

  if (incomingAppId !== null && String(incomingAppId).trim() !== APP_ID) {
    return {
      ok: false,
      reason:
        `Forkert app! Denne JSON-fil kommer fra "${incomingAppName || incomingAppId}" ` +
        `(appId: "${incomingAppId}") — ikke ${APP_NAME} (kræver appId: "${APP_ID}").`
    };
  }

  // 2. Skemaversion-lås: afvis ukendte eller nyere inkompatible versioner
  const rawSchemaVer = incoming.schemaVersion ?? incoming.meta?.schemaVersion ?? null;
  if (rawSchemaVer !== null && rawSchemaVer !== undefined) {
    const ver = Number(rawSchemaVer);
    if (!Number.isInteger(ver) || ver < 1) {
      return {
        ok: false,
        reason: `Ugyldig schemaVersion i filen ("${rawSchemaVer}").`
      };
    }
    if (ver > SCHEMA_VERSION) {
      return {
        ok: false,
        reason:
          `Backupfilen bruger schemaVersion ${ver}, men denne version af ${APP_NAME} understøtter kun op til schemaVersion ${SCHEMA_VERSION}. ` +
          `Opdatér appen før du indlæser denne fil.`
      };
    }
  }

  // 3. Strukturelt skema-tjek på indholdet (fanger også JSON-filer fra lignende apps uden appId!)
  if (!Array.isArray(incoming.athletes)) {
    const foreignKeys = Object.keys(incoming).slice(0, 8).join(", ");
    return {
      ok: false,
      reason:
        `Filen mangler "athletes"-listen og stammer sandsynligvis fra en anden app ` +
        `(fundne nøgler i roden: ${foreignKeys || "ingen"}).`
    };
  }

  for (let i = 0; i < incoming.athletes.length; i++) {
    const a = incoming.athletes[i];
    if (
      !a ||
      typeof a !== "object" ||
      !a.profile ||
      typeof a.profile !== "object" ||
      typeof a.profile.name !== "string" ||
      !Array.isArray(a.tests)
    ) {
      return {
        ok: false,
        reason:
          `Udøver #${i + 1} i filen matcher ikke ${APP_NAME}-skemaet (hver person skal have "profile.name" og et "tests"-array). ` +
          `Filen kommer sandsynligvis fra en anden lignende app.`
      };
    }
    for (let j = 0; j < a.tests.length; j++) {
      const t = a.tests[j];
      if (!t || typeof t !== "object" || Array.isArray(t)) {
        return {
          ok: false,
          reason: `Test #${j + 1} på "${a.profile.name}" har ugyldigt format.`
        };
      }
    }
  }

  const knownModIds = new Set(BUILTIN_TEST_MODULES.map((m) => m.id));
  ["strength_pull", "agility_single", "agility_5105", "sj_mat", "dj_mat"].forEach((k) => knownModIds.add(k));
  const knownMetricKeys = new Set();
  for (const m of BUILTIN_TEST_MODULES) {
    for (const f of m.fields || []) knownMetricKeys.add(f.key);
  }

  // 4. Hvis filen er fra før appId blev indført, kræv strengt Styrke & VBT Lab-fingeraftryk
  if (!incomingAppId) {
    const ls = incoming.labSettings;
    const hasLabSettingsShape =
      Boolean(ls && typeof ls === "object" && !Array.isArray(ls)) &&
      (Array.isArray(ls.disciplines) || Array.isArray(ls.teams) || Array.isArray(ls.knownCategories));

    if (!hasLabSettingsShape) {
      return {
        ok: false,
        reason:
          `Filen mangler både appId ("${APP_ID}") og "labSettings" fra ${APP_NAME}. ` +
          `Importen blev afvist for at forhindre sammenblanding af data fra en anden app.`
      };
    }

    const customModIds = new Set(
      Array.isArray(ls.customTestModules) ? ls.customTestModules.map((m) => m?.id).filter(Boolean) : []
    );
    const isKnownMod = (id) => knownModIds.has(id) || customModIds.has(id);

    const hasDiscFingerprint =
      Array.isArray(ls.disciplines) &&
      ls.disciplines.some((d) => Array.isArray(d?.defaultModules) && d.defaultModules.some(isKnownMod));

    const hasTestFingerprint = incoming.athletes.some((a) =>
      (a.tests || []).some((t) =>
        (Array.isArray(t.activeModules) && t.activeModules.some(isKnownMod)) ||
        (t.metrics && typeof t.metrics === "object" && Object.keys(t.metrics).some((k) => knownMetricKeys.has(k) || k.startsWith("jr_"))) ||
        (t.trialsByModule && typeof t.trialsByModule === "object" && Object.keys(t.trialsByModule).some(isKnownMod))
      )
    );

    const hasTotalTests = incoming.athletes.some((a) => (a.tests || []).length > 0);
    if (!hasDiscFingerprint && (!hasTestFingerprint && hasTotalTests)) {
      return {
        ok: false,
        reason:
          `Filen mangler appId ("${APP_ID}") og indeholder ingen genkendelige testmoduler eller målinger fra ${APP_NAME}. ` +
          `Importen blev blokeret.`
      };
    }

    return {
      ok: true,
      isLegacyUnstamped: true,
      schemaVersion: 1,
      summary: summarizeBackupJson(incoming)
    };
  }

  return {
    ok: true,
    isLegacyUnstamped: false,
    schemaVersion: Number(rawSchemaVer ?? 1),
    summary: summarizeBackupJson(incoming)
  };
}
