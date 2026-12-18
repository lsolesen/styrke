// js/roster-importer.js — Deltagerliste-import (CSV/Excel/Indsæt), Tvær-app Holdliste JSON/CSV & Hurtig Dublet-Merge Motor
import {
  getEffectiveTeamCategory,
  teamCategoryToDefaultAthleteCategory,
  syncPlannedRoundsToAthlete,
  uid
} from "./storage.js?v=13";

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

export function computeNameMatchScore(nameA, candidateAth) {
  const nA = normName(nameA);
  const nB = normName(candidateAth?.profile?.name);
  if (!nA || !nB) return { score: 0, reason: "" };
  if (nA === nB) return { score: 1.0, reason: "Eksakt navnematch" };

  const tokA = nA.split(" ");
  const tokB = nB.split(" ");
  if (tokA.length >= 2 && tokB.length >= 2 && tokA[0] === tokB[0] && tokA[tokA.length - 1] === tokB[tokB.length - 1]) {
    return { score: 0.92, reason: "Samme for- og efternavn" };
  }
  if ((tokA.length === 1 && tokB[0] === tokA[0]) || (tokB.length === 1 && tokA[0] === tokB[0])) {
    return { score: 0.80, reason: "Fornavns-match" };
  }
  const sim = diceSimilarity(nA, nB);
  return { score: sim, reason: sim >= 0.82 ? "Tæt stavemåde" : "Navnelighed" };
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

  const sig = [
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

      const mAB = computeNameMatchScore(a.profile?.name, b);
      const mBA = computeNameMatchScore(b.profile?.name, a);
      const nameScore = Math.max(mAB.score, mBA.score);
      const baseReason = mAB.score >= mBA.score ? mAB.reason : mBA.reason;

      const dobCmp = compareAthleteDobs(a.profile?.dob, b.profile?.dob);
      let adjustedScore = nameScore;
      let dobBadge = "";

      if (dobCmp.status === "exact_match" && nameScore >= 0.65) {
        adjustedScore = Math.min(1.0, Math.max(nameScore + 0.08, 0.88));
        dobBadge = `🎂 Samme fødselsdato (${dobCmp.dA})`;
      } else if (dobCmp.status === "near_typo" && nameScore >= 0.78) {
        adjustedScore = Math.min(0.96, nameScore + 0.02);
        dobBadge = `📅 Tjek fødselsdato (${dobCmp.dA} vs. ${dobCmp.dB})`;
      } else if (dobCmp.status === "different") {
        if (nameScore < 0.96) continue;
        adjustedScore = 0.79;
        dobBadge = `⚠️ Forskellig fødselsdato (${dobCmp.dA} ≠ ${dobCmp.dB})`;
      } else if (dobCmp.status === "one_missing") {
        dobBadge = `📅 Fødselsdato kun på én (${dobCmp.dA || dobCmp.dB})`;
      }

      if (adjustedScore >= 0.78) {
        const richnessA = (a.profile?.name || "").trim().length + (dobCmp.dA ? 8 : 0) + Math.min(6, (a.tests || []).length * 2);
        const richnessB = (b.profile?.name || "").trim().length + (dobCmp.dB ? 8 : 0) + Math.min(6, (b.tests || []).length * 2);
        const keep = richnessA >= richnessB ? a : b;
        const dup = keep === a ? b : a;
        suggestions.push({
          pairKey: canonicalKey,
          keepAth: keep,
          mergeAth: dup,
          score: adjustedScore,
          reason: baseReason || "Navnelighed",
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
