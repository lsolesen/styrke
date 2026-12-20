// js/roster-importer.js — Deltagerliste-import (CSV/Excel/Indsæt), Tvær-app Holdliste JSON/CSV & Hurtig Dublet-Merge Motor
import {
  getEffectiveTeamCategory,
  teamCategoryToDefaultAthleteCategory,
  syncPlannedRoundsToAthlete,
  uid
} from "./storage.js?v=19";

const DA_ROUND_MONTHS = ["Jan", "Feb", "Mar", "Apr", "Maj", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dec"];

export function isoDateToShortDanishRoundLabel(isoDate) {
  const m = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "Test #1";
  const mo = DA_ROUND_MONTHS[Math.max(0, Math.min(11, Number(m[2]) - 1))];
  return `${mo} '${m[1].slice(2)}`;
}

export function parseDelimitedCsvMatrix(rawText) {
  const text = String(rawText || "").replace(/^\uFEFF/, "");
  const sampleLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 12);

  const countOutsideQuotes = (line, ch) => {
    let inQ = false, cnt = 0;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') inQ = !inQ;
      else if (!inQ && line[i] === ch) cnt++;
    }
    return cnt;
  };

  let cComma = 0, cSemi = 0, cTab = 0;
  for (const sl of sampleLines) {
    cComma += countOutsideQuotes(sl, ",");
    cSemi += countOutsideQuotes(sl, ";");
    cTab += countOutsideQuotes(sl, "\t");
  }
  const delim = cTab >= cComma && cTab >= cSemi && cTab > 0 ? "\t" : (cSemi > cComma ? ";" : ",");

  const rows = [];
  let curRow = [];
  let curCell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          curCell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        curCell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delim) {
        curRow.push(curCell.trim());
        curCell = "";
      } else if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        curRow.push(curCell.trim());
        if (curRow.some((c) => c !== "")) rows.push(curRow);
        curRow = [];
        curCell = "";
      } else {
        curCell += ch;
      }
    }
  }
  curRow.push(curCell.trim());
  if (curRow.some((c) => c !== "")) rows.push(curRow);
  return rows;
}

export async function extractDroppedFilesFromDataTransfer(dataTransfer) {
  if (!dataTransfer) return [];
  return Array.from(dataTransfer.files || []);
}

export function normName(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/æ/g, "ae")
    .replace(/ø/g, "oe")
    .replace(/å/g, "aa")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function compactAlpha(str) {
  return normName(str).replace(/\s+/g, "");
}

export function diceSimilarity(a, b) {
  const s1 = compactAlpha(a);
  const s2 = compactAlpha(b);
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;
  const bigrams = new Map();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }
  let inter = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const cnt = bigrams.get(bg) || 0;
    if (cnt > 0) {
      bigrams.set(bg, cnt - 1);
      inter++;
    }
  }
  return (2 * inter) / ((s1.length - 1) + (s2.length - 1));
}

export function normalizeIsoDob(rawDob) {
  const s = String(rawDob || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  return "";
}

export function compareAthleteDobs(dobARaw, dobBRaw) {
  const dA = normalizeIsoDob(dobARaw);
  const dB = normalizeIsoDob(dobBRaw);
  if (!dA && !dB) return { status: "none", dA, dB };
  if (!dA || !dB) return { status: "one_missing", dA, dB };
  if (dA === dB) return { status: "exact_match", dA, dB };

  const [yA, mA, dayA] = dA.split("-");
  const [yB, mB, dayB] = dB.split("-");
  if (yA === yB && mA === dayB && dayA === mB) {
    return { status: "near_typo", dA, dB, detail: "dag/måned byttet?" };
  }
  const tA = Date.parse(dA);
  const tB = Date.parse(dB);
  const diffDays = Number.isFinite(tA) && Number.isFinite(tB) ? Math.round(Math.abs(tA - tB) / 86400000) : 9999;
  if (yA === yB && (mA === mB || dayA === dayB) && diffDays <= 31) {
    return { status: "near_typo", dA, dB, detail: "lille datoafvigelse i samme fødselsår" };
  }
  return { status: "different", dA, dB, diffDays };
}

export function makeCanonicalMergePairKey(idA, idB) {
  return [String(idA || ""), String(idB || "")].sort().join("::");
}

function isRealSurnameToken(tok) {
  return typeof tok === "string" && tok.length >= 2;
}

export function extractAthleteCohortYears(ath, teamDateByTagLow = null) {
  const years = new Set();
  for (const rawTg of (ath?.profile?.tags || [])) {
    const s = String(rawTg || "");
    const tl = s.trim().toLowerCase();
    if (teamDateByTagLow && tl && teamDateByTagLow.has(tl)) {
      const yr = parseInt(String(teamDateByTagLow.get(tl)).slice(0, 4), 10);
      if (yr >= 1990 && yr <= 2100) years.add(yr);
    }
    // 1. Eksplicitte 4-cifrede årstal (fx F2019, E2024, 2026)
    for (const m of s.matchAll(/(?:[FEfe]\s*)?(20\d{2})\b/g)) {
      years.add(parseInt(m[1], 10));
    }
    // 2. Sæsonspænd (fx 25/26 eller 19-20)
    for (const m of s.matchAll(/\b(\d{2})\s*[/-]\s*(\d{2})\b/g)) {
      const y1 = parseInt(m[1], 10);
      const y2 = parseInt(m[2], 10);
      if (Math.abs(y2 - y1) === 1) {
        years.add(2000 + y1);
        years.add(2000 + y2);
      }
    }
    // 3. Kort sæsonkode på hold/tag (fx F26, E23, F19)
    for (const m of s.matchAll(/\b[FEfe](\d{2})\b/g)) {
      years.add(2000 + parseInt(m[1], 10));
    }
  }
  for (const tst of (ath?.tests || [])) {
    const dYr = parseInt(String(tst?.date || "").slice(0, 4), 10);
    if (dYr >= 1990 && dYr <= 2100) years.add(dYr);
    const rl = String(tst?.roundLabel || tst?.name || "");
    for (const m of rl.matchAll(/\b[FEfe](\d{2})\b/g)) {
      years.add(2000 + parseInt(m[1], 10));
    }
    for (const m of rl.matchAll(/\b(20\d{2})\b/g)) {
      years.add(parseInt(m[1], 10));
    }
  }
  return years;
}

export function compareAthleteTeamAndYearContext(athA, athB, teamDateByTagLow = null) {
  const tagsA = (athA?.profile?.tags || []).map((t) => String(t || "").trim()).filter(Boolean);
  const tagsB = (athB?.profile?.tags || []).map((t) => String(t || "").trim()).filter(Boolean);
  const lowB = new Set(tagsB.map((t) => t.toLowerCase()));
  const sharedTeams = tagsA.filter((t) => lowB.has(t.toLowerCase()));
  const sameTeam = sharedTeams.length > 0;

  const yearsA = extractAthleteCohortYears(athA, teamDateByTagLow);
  const yearsB = extractAthleteCohortYears(athB, teamDateByTagLow);
  const sharedYears = [...yearsA].filter((y) => yearsB.has(y)).sort();
  const sameYear = sharedYears.length > 0;
  const differentYears = !sameYear && yearsA.size > 0 && yearsB.size > 0;

  let minYearGap = null;
  if (differentYears) {
    for (const ya of yearsA) {
      for (const yb of yearsB) {
        const g = Math.abs(ya - yb);
        if (minYearGap === null || g < minYearGap) minYearGap = g;
      }
    }
  }

  return {
    sameTeam,
    sharedTeams,
    sameYear,
    sharedYears,
    differentYears,
    minYearGap,
    yearsA: [...yearsA].sort(),
    yearsB: [...yearsB].sort()
  };
}

export function computeNameMatchScore(nameA, candidateAth) {
  const nA = normName(nameA);
  const nB = normName(candidateAth?.profile?.name);
  if (!nA || !nB) return { score: 0, reason: "", isFullNameMatch: false, isFirstNameOnly: false };

  const tokA = nA.split(" ").filter(Boolean);
  const tokB = nB.split(" ").filter(Boolean);
  const hasSurnameA = tokA.length >= 2 && isRealSurnameToken(tokA[tokA.length - 1]);
  const hasSurnameB = tokB.length >= 2 && isRealSurnameToken(tokB[tokB.length - 1]);
  const bothHaveFullNames = hasSurnameA && hasSurnameB;

  if (nA === nB) {
    if (bothHaveFullNames) {
      return { score: 1.0, reason: "Eksakt fuldt navn", isFullNameMatch: true, isFirstNameOnly: false };
    }
    return { score: 0.84, reason: "Kun fornavn / kort navn", isFullNameMatch: false, isFirstNameOnly: true };
  }

  // Hvis begge har fornavn + 1-bogstavs initial, og initialerne er FORSKELLIGE (fx "Freja A" vs "Freja H") -> aldrig samme person
  if (
    tokA.length === 2 &&
    tokB.length === 2 &&
    tokA[0] === tokB[0] &&
    tokA[1].length === 1 &&
    tokB[1].length === 1 &&
    tokA[1] !== tokB[1]
  ) {
    return { score: 0, reason: "", isFullNameMatch: false, isFirstNameOnly: false };
  }

  if (bothHaveFullNames && tokA[0] === tokB[0] && tokA[tokA.length - 1] === tokB[tokB.length - 1]) {
    return { score: 0.95, reason: "Samme for- og efternavn", isFullNameMatch: true, isFirstNameOnly: false };
  }

  // Fornavn + forbogstav på efternavn matcher fuldt efternavn (fx "Caroline O" <-> "Caroline Olsen")
  if (
    tokA.length >= 2 &&
    tokB.length >= 2 &&
    tokA[0] === tokB[0] &&
    ((tokA[tokA.length - 1].length === 1 && tokB[tokB.length - 1].startsWith(tokA[tokA.length - 1])) ||
      (tokB[tokB.length - 1].length === 1 && tokA[tokA.length - 1].startsWith(tokB[tokB.length - 1])))
  ) {
    return { score: 0.88, reason: "Fornavn + efternavns-initial", isFullNameMatch: false, isFirstNameOnly: false };
  }

  if ((tokA.length === 1 && tokB[0] === tokA[0]) || (tokB.length === 1 && tokA[0] === tokB[0])) {
    return { score: 0.80, reason: "Kun fornavns-match", isFullNameMatch: false, isFirstNameOnly: true };
  }

  const sim = diceSimilarity(nA, nB);
  const fullFuzzy = bothHaveFullNames && sim >= 0.86;
  return {
    score: sim,
    reason: sim >= 0.82 ? "Tæt stavemåde" : "Navnelighed",
    isFullNameMatch: fullFuzzy,
    isFirstNameOnly: !bothHaveFullNames
  };
}

const _mergeSuggestionsCache = new Map();

export function findTeamMergeSuggestions(athletes, options = {}) {
  const list = (athletes || []).filter((a) => !a.profile?.archived);
  if (list.length < 2) return [];
  const labSettings = options?.labSettings || null;
  const dismissedPairs = Array.isArray(options?.dismissedPairs)
    ? options.dismissedPairs
    : (Array.isArray(labSettings?.dismissedMergePairs) ? labSettings.dismissedMergePairs : []);
  const doNotMergeIds = Array.isArray(options?.doNotMergeIds)
    ? options.doNotMergeIds
    : (Array.isArray(labSettings?.doNotMergeIds) ? labSettings.doNotMergeIds : []);
  const includeDismissed = Boolean(options?.includeDismissed);

  const teamDateByTagLow = new Map();
  for (const tm of (labSettings?.teams || [])) {
    const tl = String(tm?.tag || tm?.name || "").trim().toLowerCase();
    if (tl && tm?.createdAt) teamDateByTagLow.set(tl, String(tm.createdAt));
  }

  const sig = [
    "V2_COHORT",
    includeDismissed ? "ALL" : "ACT",
    dismissedPairs.length,
    dismissedPairs[dismissedPairs.length - 1] || "",
    doNotMergeIds.length,
    doNotMergeIds[doNotMergeIds.length - 1] || "",
    list.length,
    list.map((a) => `${a.id}:${a.updatedAt || 0}`).join("|")
  ].join("::");
  if (_mergeSuggestionsCache.has(sig)) return _mergeSuggestionsCache.get(sig);

  const dismissedSet = new Set(dismissedPairs.map(String));
  const lockedIdSet = new Set(doNotMergeIds.map(String));
  const suggestions = [];

  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      const canonicalKey = makeCanonicalMergePairKey(a.id, b.id);
      const isDismissedPair = dismissedSet.has(canonicalKey) || dismissedSet.has(`${a.id}__${b.id}`) || dismissedSet.has(`${b.id}__${a.id}`);
      const isLockedPerson = lockedIdSet.has(String(a.id)) || lockedIdSet.has(String(b.id));
      if (!includeDismissed && (isDismissedPair || isLockedPerson)) continue;

      // Køn-tjek: hvis begge har eksplicit forskelligt køn, spring kun fornavns-støj over medmindre fuldt navn eller fødselsdato matcher
      const sexDiffers = a.profile?.sex && b.profile?.sex && a.profile.sex !== b.profile.sex;

      const mAB = computeNameMatchScore(a.profile?.name, b);
      const mBA = computeNameMatchScore(b.profile?.name, a);
      const bestMatch = mAB.score >= mBA.score ? mAB : mBA;
      const nameScore = bestMatch.score;
      if (nameScore < 0.72) continue;

      const dobCmp = compareAthleteDobs(a.profile?.dob, b.profile?.dob);
      if (sexDiffers && !bestMatch.isFullNameMatch && dobCmp.status !== "exact_match") continue;

      const ctx = compareAthleteTeamAndYearContext(a, b, teamDateByTagLow);

      let dobBadge = "";
      if (dobCmp.status === "exact_match") {
        dobBadge = `🎂 Samme fødselsdato (${dobCmp.dA})`;
      } else if (dobCmp.status === "near_typo") {
        dobBadge = `📅 Tjek fødselsdato (${dobCmp.dA} vs. ${dobCmp.dB})`;
      } else if (dobCmp.status === "different") {
        if (!bestMatch.isFullNameMatch && !ctx.sameTeam) continue;
        dobBadge = `⚠️ Forskellig fødselsdato (${dobCmp.dA} ≠ ${dobCmp.dB})`;
      } else if (dobCmp.status === "one_missing") {
        dobBadge = `📅 Fødselsdato kun på én (${dobCmp.dA || dobCmp.dB})`;
      }

      let contextBadge = "";
      let contextKind = "neutral"; // 'same_team' | 'same_year' | 'diff_year' | 'neutral'
      if (ctx.sameTeam) {
        const shortTm = String(ctx.sharedTeams[0] || "").replace(/^VIH Styrketræning\//i, "");
        contextBadge = `🏟️ Samme hold (${shortTm})`;
        contextKind = "same_team";
      } else if (ctx.sameYear) {
        contextBadge = `📅 Samme årgang (${ctx.sharedYears.join("/")})`;
        contextKind = "same_year";
      } else if (ctx.differentYears) {
        contextBadge = `⏳ Forskellige år (${ctx.yearsA[0]} vs. ${ctx.yearsB[0]})`;
        contextKind = "diff_year";
      }

      // Prioriteringslogik:
      // HØJ PRIORITET ('high'):
      //   1. Fornavn + efternavn matcher (uanset om personen gik på flere hold/år)
      //   2. Samme fødselsdato
      //   3. Samme hold ELLER samme årgang (også selvom kun fornavn / kort navn er tastet ind)
      // LAV PRIORITET ('low' — gemmes som standard væk under filterknap):
      //   - Kun fornavns-match / kort navn på tværs af FORSKELLIGE år (eller uden fælles år/hold), eller forskellig fødselsdato
      const hasExactDob = dobCmp.status === "exact_match";
      const hasDiffDob = dobCmp.status === "different";

      let priorityTier = "low";
      let priorityScore = nameScore * 100;

      if (!hasDiffDob && (bestMatch.isFullNameMatch || hasExactDob || ctx.sameTeam || ctx.sameYear)) {
        priorityTier = "high";
        if (bestMatch.isFullNameMatch && ctx.sameTeam) priorityScore = 195 + nameScore;
        else if (bestMatch.isFullNameMatch && ctx.sameYear) priorityScore = 188 + nameScore;
        else if (hasExactDob) priorityScore = 184 + nameScore;
        else if (bestMatch.isFullNameMatch) priorityScore = 176 + nameScore;
        else if (ctx.sameTeam) priorityScore = 165 + nameScore;
        else if (ctx.sameYear) priorityScore = 155 + nameScore;
      } else {
        priorityTier = "low";
        const gapPenalty = ctx.minYearGap ? Math.min(25, ctx.minYearGap * 3) : 8;
        priorityScore = 80 + nameScore * 20 - gapPenalty - (hasDiffDob ? 25 : 0);
      }

      if (nameScore >= 0.78 || (hasExactDob && nameScore >= 0.65)) {
        const richnessA = (a.profile?.name || "").trim().length + (dobCmp.dA ? 8 : 0) + Math.min(6, (a.tests || []).length * 2);
        const richnessB = (b.profile?.name || "").trim().length + (dobCmp.dB ? 8 : 0) + Math.min(6, (b.tests || []).length * 2);
        const keep = richnessA >= richnessB ? a : b;
        const dup = keep === a ? b : a;
        suggestions.push({
          pairKey: canonicalKey,
          keepAth: keep,
          mergeAth: dup,
          score: priorityScore,
          nameScore,
          priorityTier,
          isFullNameMatch: bestMatch.isFullNameMatch,
          isFirstNameOnly: bestMatch.isFirstNameOnly,
          sameTeam: ctx.sameTeam,
          sameYear: ctx.sameYear,
          differentYears: ctx.differentYears,
          contextKind,
          contextBadge,
          reason: bestMatch.reason || "Navnelighed",
          dobStatus: dobCmp.status,
          dobBadge,
          isDismissedPair,
          isLockedPerson
        });
      }
    }
  }

  suggestions.sort((x, y) => y.score - x.score);
  if (_mergeSuggestionsCache.size > 160) {
    _mergeSuggestionsCache.delete(_mergeSuggestionsCache.keys().next().value);
  }
  _mergeSuggestionsCache.set(sig, suggestions);
  return suggestions;
}

export function mergeAthletesInState(state, keepId, mergeId) {
  const athletes = state?.athletes || [];
  const keepIdx = athletes.findIndex((a) => a.id === keepId);
  const mergeIdx = athletes.findIndex((a) => a.id === mergeId);
  if (keepIdx === -1 || mergeIdx === -1 || keepIdx === mergeIdx) return null;

  const kept = athletes[keepIdx];
  const merged = athletes[mergeIdx];

  const seen = new Set((kept.profile?.tags || []).map((t) => String(t).toLowerCase()));
  kept.profile.tags = kept.profile.tags || [];
  for (const tg of (merged.profile?.tags || [])) {
    if (!seen.has(String(tg).toLowerCase())) {
      seen.add(String(tg).toLowerCase());
      kept.profile.tags.push(tg);
    }
  }
  kept.profile.groupTag = kept.profile.tags.join(", ");
  if (!kept.profile.dob && merged.profile?.dob) kept.profile.dob = merged.profile.dob;
  if (!kept.profile.email && merged.profile?.email) kept.profile.email = merged.profile.email;
  if (!kept.profile.category && merged.profile?.category) kept.profile.category = merged.profile.category;
  if (merged.profile?.consentAccepted) kept.profile.consentAccepted = true;

  kept.tests = kept.tests || [];
  for (const mt of (merged.tests || [])) {
    const match = kept.tests.find(
      (kt) =>
        (kt.roundLabel && mt.roundLabel && kt.roundLabel.toLowerCase() === mt.roundLabel.toLowerCase()) ||
        (kt.name && mt.name && kt.name.toLowerCase() === mt.name.toLowerCase())
    );
    if (!match) {
      kept.tests.push(mt);
    } else {
      match.metrics = { ...(mt.metrics || {}), ...(match.metrics || {}) };
      match.rmSetsByModule = { ...(mt.rmSetsByModule || {}), ...(match.rmSetsByModule || {}) };
      match.vbtSetsByModule = { ...(mt.vbtSetsByModule || {}), ...(match.vbtSetsByModule || {}) };
      match.scalarTrials = { ...(mt.scalarTrials || {}), ...(match.scalarTrials || {}) };
      if (!match.weightKg && mt.weightKg) match.weightKg = mt.weightKg;
      if (!match.heightCm && mt.heightCm) match.heightCm = mt.heightCm;
    }
  }

  kept.updatedAt = Date.now();
  athletes.splice(mergeIdx, 1);
  if (state.activeAthleteId === mergeId) state.activeAthleteId = kept.id;
  state.deletedIds = state.deletedIds || { athletes: [], tests: [] };
  state.deletedIds.athletes = Array.from(new Set([...(state.deletedIds.athletes || []), mergeId]));
  return kept;
}

export function buildSharedTeamRosterPayload(state, team, appId = "vih-styrke-vbt-lab") {
  const tagLow = String(team?.tag || team?.name || "").trim().toLowerCase();
  const members = (state?.athletes || []).filter(
    (a) => !a.profile?.archived && (a.profile?.tags || []).some((t) => String(t || "").toLowerCase() === tagLow)
  );
  return {
    format: "vih-shared-team-roster-v1",
    sourceAppId: appId,
    exportedAt: new Date().toISOString(),
    team: {
      name: team?.name || "",
      tag: team?.tag || team?.name || "",
      teamCategory: getEffectiveTeamCategory(team) || "",
      sex: team?.sex || "Begge"
    },
    members: members.map((a) => ({
      name: a.profile?.name || "",
      sex: a.profile?.sex || "Mand",
      dob: normalizeIsoDob(a.profile?.dob) || "",
      category: a.profile?.category || teamCategoryToDefaultAthleteCategory(getEffectiveTeamCategory(team)),
      email: a.profile?.email || "",
      consentAccepted: Boolean(a.profile?.consentAccepted)
    }))
  };
}

export function applySharedTeamRosterPayload(state, payload, targetTeam = null) {
  if (!state || !payload || typeof payload !== "object") return { added: 0, updated: 0 };
  state.athletes = Array.isArray(state.athletes) ? state.athletes : [];
  state.labSettings = state.labSettings || {};
  state.labSettings.teams = Array.isArray(state.labSettings.teams) ? state.labSettings.teams : [];

  const srcTeam = payload.team || {};
  let tm = targetTeam;
  if (!tm && (srcTeam.name || srcTeam.tag)) {
    const key = String(srcTeam.tag || srcTeam.name).trim().toLowerCase();
    tm = state.labSettings.teams.find((t) => String(t.tag || t.name || "").trim().toLowerCase() === key);
    if (!tm) {
      tm = {
        id: uid("team"),
        name: srcTeam.name || srcTeam.tag,
        tag: srcTeam.tag || srcTeam.name,
        disciplineId: state.labSettings.disciplines?.[0]?.id || "styrke_generel",
        teamCategory: srcTeam.teamCategory || "",
        sex: srcTeam.sex || "Begge",
        customModules: null,
        plannedRounds: [],
        updatedAt: Date.now()
      };
      state.labSettings.teams.push(tm);
    }
  }
  const teamTag = String(tm?.tag || tm?.name || srcTeam.tag || srcTeam.name || "").trim();
  const defCat = teamCategoryToDefaultAthleteCategory(getEffectiveTeamCategory(tm));
  let added = 0, updated = 0;

  for (const m of (payload.members || [])) {
    const cleanName = String(m?.name || "").trim();
    if (!cleanName) continue;
    const nKey = normName(cleanName);
    const dobIso = normalizeIsoDob(m?.dob);
    let existing = state.athletes.find(
      (a) =>
        normName(a.profile?.name) === nKey &&
        (!dobIso || !normalizeIsoDob(a.profile?.dob) || dobIso === normalizeIsoDob(a.profile?.dob))
    );
    if (!existing) {
      const tags = teamTag ? [teamTag] : [];
      existing = {
        id: uid("ath"),
        updatedAt: Date.now(),
        profile: {
          name: cleanName,
          sex: m?.sex || "Mand",
          dob: dobIso,
          category: m?.category || defCat,
          email: m?.email || "",
          tags,
          groupTag: tags.join(", "),
          consentAccepted: Boolean(m?.consentAccepted),
          archived: false
        },
        tests: []
      };
      if (tm) syncPlannedRoundsToAthlete(existing, tm, state.labSettings);
      state.athletes.push(existing);
      added++;
    } else if (teamTag && !(existing.profile.tags || []).some((t) => String(t).toLowerCase() === teamTag.toLowerCase())) {
      existing.profile.tags.push(teamTag);
      existing.profile.groupTag = existing.profile.tags.join(", ");
      existing.updatedAt = Date.now();
      updated++;
    }
  }
  return { added, updated, team: tm };
}
