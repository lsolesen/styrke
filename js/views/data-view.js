// js/views/data-view.js — Styrke & VBT Lab: Dedikeret RM-test (1–10RM + Træningszoner), OneRep VBT Load-Velocity, Kropsvægt/Weighted & Hånddynamometer H/V
import {
  getAllTestModules,
  getModuleById,
  formatModuleOptionLabel,
  getStandardModulesForAthlete,
  getModuleEquipment,
  getKnownEquipmentForModule,
  recomputeTestSessionMetrics,
  getTestQcEntry,
  recordClearedMetricStamp,
  clearFieldTombstoneOnSet,
  uid
} from "../storage.js?v=13";
import {
  DEFAULT_MVT_BY_EXERCISE,
  buildExerciseModuleSpec,
  evaluateRmSets,
  evaluateVbtProfile,
  evaluateBodyweightExercise,
  evaluateHandDynamometer,
  renderLoadVelocitySvg
} from "../strength-vbt-engine.js?v=13";
import { captureCurrentFocusBeforeRender, restorePendingFocus } from "../focus-guard.js?v=13";
import { attachDragSort } from "../dnd-sortable.js?v=13";
import { renderTesterComboHtml, wireTesterCombo } from "../tester-combo.js?v=13";

let openEquipMenuModId = null;
let pendingRemoveCardModId = null;
let showCustomExerciseDrawer = false;
let vbtOpenByModKey = new Set();

function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fmtVal(v, dec = 1) {
  if (v === null || v === undefined || v === "") return "–";
  const n = Number(v);
  if (!Number.isFinite(n)) return esc(v);
  return n.toFixed(dec).replace(".", ",");
}

function isModuleCompleted(test, mod) {
  if (!test || !mod) return false;
  const p = mod.id;
  const m = test.metrics || {};
  if (mod.engineType === "rm_barbell" || mod.engineType === "vbt_barbell") {
    return (typeof m[`${p}_e1rm`] === "number" && m[`${p}_e1rm`] > 0) ||
           (typeof m[`${p}_vbt_e1rm`] === "number" && m[`${p}_vbt_e1rm`] > 0);
  }
  if (mod.engineType === "bodyweight_rm") {
    return (typeof m[`${p}_max_reps`] === "number" && m[`${p}_max_reps`] > 0) ||
           (typeof m[`${p}_total_e1rm`] === "number" && m[`${p}_total_e1rm`] > 0);
  }
  if (mod.engineType === "dynamometer_lr") {
    return typeof m[`${p}_best_avg`] === "number" && m[`${p}_best_avg`] > 0;
  }
  return (mod.fields || []).some((f) => m[f.key] !== undefined && m[f.key] !== null && m[f.key] !== "");
}

function buildModuleSummaryChips(test, mod) {
  const m = test.metrics || {};
  const p = mod.id;
  const chips = [];
  if (mod.engineType === "rm_barbell" || mod.engineType === "vbt_barbell") {
    if (typeof m[`${p}_e1rm`] === "number") chips.push({ label: "e1RM", value: `${fmtVal(m[`${p}_e1rm`], 1)} kg` });
    if (typeof m[`${p}_rel_e1rm`] === "number") chips.push({ label: "Relativ", value: `${fmtVal(m[`${p}_rel_e1rm`], 2)} × KV` });
    if (typeof m[`${p}_vbt_e1rm`] === "number") chips.push({ label: "VBT e1RM", value: `${fmtVal(m[`${p}_vbt_e1rm`], 1)} kg` });
  } else if (mod.engineType === "bodyweight_rm") {
    if (typeof m[`${p}_max_reps`] === "number") chips.push({ label: "Max reps", value: `${fmtVal(m[`${p}_max_reps`], 0)} reps` });
    if (m[`${p}_assist`] && String(m[`${p}_assist`]).trim()) chips.push({ label: p === "pull_ups" ? "Elastik" : "Variant", value: String(m[`${p}_assist`]).trim() });
    if (typeof m[`${p}_total_e1rm`] === "number") chips.push({ label: "Total e1RM", value: `${fmtVal(m[`${p}_total_e1rm`], 1)} kg` });
    if (typeof m[`${p}_net_extra_e1rm`] === "number") chips.push({ label: "Netto", value: `+${fmtVal(m[`${p}_net_extra_e1rm`], 1)} kg` });
  } else if (mod.engineType === "dynamometer_lr") {
    if (typeof m[`${p}_best_avg`] === "number") chips.push({ label: "Gns. H/V", value: `${fmtVal(m[`${p}_best_avg`], 1)} kg` });
    if (typeof m[`${p}_rel_grip`] === "number") chips.push({ label: "Relativ", value: `${fmtVal(m[`${p}_rel_grip`], 2)} × KV` });
    if (typeof m[`${p}_asym_pct`] === "number") chips.push({ label: "Asymmetri", value: `${fmtVal(m[`${p}_asym_pct`], 1)} %` });
  }
  return chips;
}

export function renderDataView({
  container,
  state,
  athlete,
  test,
  onMutate,
  onOpenIpadQr
}) {
  if (!container) return;
  if (!athlete || !test) {
    container.innerHTML = `<div class="card"><div class="card-body"><p class="help-text">Vælg en udøver eller opret en ny testrunde (+ i toppen).</p></div></div>`;
    return;
  }

  captureCurrentFocusBeforeRender(container);

  if (!Array.isArray(test.activeModules)) test.activeModules = getStandardModulesForAthlete(athlete, state.labSettings);
  if (!Array.isArray(test.collapsedModules)) test.collapsedModules = [];
  if (!test.metrics || typeof test.metrics !== "object") test.metrics = {};
  if (!test.rmSetsByModule || typeof test.rmSetsByModule !== "object") test.rmSetsByModule = {};
  if (!test.vbtSetsByModule || typeof test.vbtSetsByModule !== "object") test.vbtSetsByModule = {};
  if (!test.scalarTrials || typeof test.scalarTrials !== "object") test.scalarTrials = {};
  if (!test.mvtByModule || typeof test.mvtByModule !== "object") test.mvtByModule = {};

  const allMods = getAllTestModules(state.labSettings);
  const stdIds = getStandardModulesForAthlete(athlete, state.labSettings);
  const activeMods = test.activeModules.map((id) => getModuleById(id, state.labSettings)).filter(Boolean);
  const unusedMods = allMods.filter((m) => !test.activeModules.includes(m.id));
  const bw = Number(String(test.weightKg ?? "").replace(",", ".")) || 0;
  const formula = state.labSettings?.rmFormula || "epley";
  const mvtDefaults = { ...DEFAULT_MVT_BY_EXERCISE, ...(state.labSettings?.mvtByExercise || {}) };

  const completedCount = activeMods.filter((m) => isModuleCompleted(test, m)).length;
  const remainingCount = Math.max(0, activeMods.length - completedCount);
  const qcEntry = getTestQcEntry(athlete, test.id, state.labSettings);
  const hasOpenQc = Boolean(qcEntry && !test.invalidTest && !test.qcApproved);

  // Previous test for comparison in VBT SVG
  const sortedTests = [...(athlete.tests || [])].filter((t) => !t.invalidTest).sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
  const curIdx = sortedTests.findIndex((t) => t.id === test.id);
  const prevTest = curIdx > 0 ? sortedTests[curIdx - 1] : null;

  const commitChange = ({ rerender = true, syncMeta = false } = {}) => {
    recomputeTestSessionMetrics(test, state.labSettings);
    test.updatedAt = Date.now();
    athlete.updatedAt = Date.now();
    onMutate({ athlete, syncMeta, rerender });
  };

  container.innerHTML = `
    <!-- 1. Kompakt 1-linjes Testrunde Metadata & Antropometri -->
    <div class="single-line-session-bar mb-12">
      <div class="compact-field" style="flex:1.15 1 150px;">
        <label for="dvTestNameInp">TESTRUNDE</label>
        <input id="dvTestNameInp" type="text" class="compact-input" style="width:100%;" value="${esc(test.name || "")}" placeholder="f.eks. Før-test — Sept '26" />
      </div>
      <div class="compact-field" style="flex:0.75 1 100px;">
        <label for="dvRoundLblInp">ARK-KOLONNE</label>
        <input id="dvRoundLblInp" type="text" class="compact-input" style="width:100%;" value="${esc(test.roundLabel || "")}" placeholder="Før-test" />
      </div>
      <div class="compact-field" style="flex:0.85 1 122px;">
        <label for="dvDateInp">DATO</label>
        <input id="dvDateInp" type="date" class="compact-input" style="width:100%;" value="${esc(test.date || "")}" />
      </div>
      <div class="compact-field" style="flex:1.15 1 165px;">
        <label for="dvTesterInp">TESTLEDER</label>
        ${renderTesterComboHtml({
          inputId: "dvTesterInp",
          value: test.equipment?.tester || "",
          knownTesters: state.labSettings?.knownTesters || [],
          placeholder: "Tast testleder (gemmes)...",
          compact: true
        })}
      </div>

      <div class="sl-divider"></div>

      <div class="compact-field" style="width:82px;">
        <label for="dvWeightInp">VÆGT (KG)</label>
        <input id="dvWeightInp" type="number" step="0.1" inputmode="decimal" class="compact-input mono" style="width:100%;" value="${esc(test.weightKg ?? "")}" placeholder="kg" />
      </div>
      <div class="compact-field" style="width:84px;">
        <label for="dvHeightInp">HØJDE (CM)</label>
        <input id="dvHeightInp" type="number" step="0.5" inputmode="decimal" class="compact-input mono" style="width:100%;" value="${esc(test.heightCm ?? "")}" placeholder="cm" />
      </div>
      <div class="compact-field" style="width:90px;">
        <label for="dvSexSel">KØN</label>
        <select id="dvSexSel" class="compact-input" style="width:100%;">
          <option value="Mand" ${athlete.profile?.sex === "Mand" ? "selected" : ""}>Mand</option>
          <option value="Kvinde" ${athlete.profile?.sex === "Kvinde" ? "selected" : ""}>Kvinde</option>
        </select>
      </div>

      <div class="sl-divider"></div>

      <div style="display:flex;align-items:flex-end;gap:6px;flex-wrap:wrap;">
        <button type="button" id="dvOpenIpadQrBtn" class="btn btn-secondary btn-sm" style="height:32px;white-space:nowrap;" title="Åbn Stations-iPad eller Atlet Mobil QR-kode">📱 iPad / Mobil QR</button>
        <label class="checkbox-inline" style="height:32px;padding:0 9px;border:1px solid ${test.invalidTest ? "#ef4444" : "var(--border-color)"};border-radius:7px;background:${test.invalidTest ? "#fef2f2" : "var(--bg-subtle)"};font-weight:700;font-size:12px;white-space:nowrap;">
          <input type="checkbox" id="dvInvalidTestChk" ${test.invalidTest ? "checked" : ""} />
          <span>🚫 Ugyldig</span>
        </label>
      </div>
    </div>

    ${(!bw || hasOpenQc) ? `
      <div class="mb-12" style="display:flex;flex-direction:column;gap:8px;">
        ${!bw ? `<div class="lac-baseline-notice warn" style="margin:0;">⚠️ Indtast <strong>kropsvægt (kg)</strong> ovenfor for automatisk beregning af relativ styrke (<code>× KV</code>) og Weighted Pull-ups/Push-ups.</div>` : ""}
        ${hasOpenQc ? `
          <div class="lac-baseline-notice warn" style="margin:0;">
            <div class="flex-between">
              <div>
                <strong>${qcEntry.hasCritical ? "🔴" : "🟡"} Kvalitetstjek (${qcEntry.flags.length}):</strong>
                ${qcEntry.flags.map((f) => esc(f.text)).join(" · ")}
              </div>
              <button type="button" id="dvApproveQcBtn" class="btn btn-secondary btn-xs">✓ Godkend måling</button>
            </div>
          </div>
        ` : ""}
      </div>
    ` : ""}

    <!-- 2. Øvelser i runden — Kontrolbjælke -->
    <div class="card mb-12">
      <div class="card-body" style="padding:10px 14px;">
        <div class="flex-between" style="gap:10px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:14px;">🏋️ Øvelser i runden:</strong>
            <span class="badge badge-neutral" title="Skift 1RM-formel under ⚙️ Indstillinger">📐 ${formula === "brzycki" ? "Brzycki" : "Epley"}</span>
            <span class="badge ${remainingCount === 0 && activeMods.length > 0 ? "badge-success" : "badge-neutral"}">
              ✓ ${completedCount} af ${activeMods.length} gennemført${remainingCount > 0 ? ` · ${remainingCount} mangler` : ""}
            </span>
            ${completedCount > 0 ? `
              <button type="button" id="dvCollapseDoneBtn" class="btn btn-secondary btn-xs">▾ Luk gennemførte (${completedCount})</button>
              <button type="button" id="dvExpandAllBtn" class="btn btn-ghost btn-xs">▸ Åbn alle</button>
            ` : ""}
          </div>
          <div class="btn-group">
            ${unusedMods.length ? `
              <select id="dvAddModSel" class="select-input" style="width:auto;min-width:210px;">
                <option value="">+ Tilføj øvelse til testrunden...</option>
                ${unusedMods.map((m) => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.surfaceBadge || "")})</option>`).join("")}
              </select>
            ` : ""}
            <button type="button" id="dvToggleCustomExBtn" class="btn btn-secondary btn-sm">+ Ny egen øvelse</button>
          </div>
        </div>

        ${showCustomExerciseDrawer ? `
          <div class="inline-edit-drawer mt-10">
            <div class="flex-between mb-8">
              <strong>+ Opret ny egen styrkeøvelse (gemmes i kataloget)</strong>
              <button type="button" id="dvCloseCustomExBtn" class="btn btn-ghost btn-xs">✕</button>
            </div>
            <div class="form-grid">
              <div class="form-field">
                <label>Øvelsesnavn</label>
                <input id="dvCustNameInp" type="text" class="text-input" placeholder="f.eks. Bulgarian Split Squat eller Dips" />
              </div>
              <div class="form-field">
                <label>Testtype / Beregningsmotor</label>
                <select id="dvCustEngineSel" class="select-input">
                  <option value="rm_barbell">🏋️ Submaksimal RM (1–10RM) + Valgfri OneRep VBT</option>
                  <option value="bodyweight_rm">🤸 Kropsvægt / Weighted RM (+ekstra kg)</option>
                  <option value="dynamometer_lr">✊ Isometrisk / Dynamometer (Højre &amp; Venstre)</option>
                </select>
              </div>
              <div class="form-field">
                <label>Standard MVT (m/s — ved VBT)</label>
                <input id="dvCustMvtInp" type="number" step="0.01" class="text-input" value="0.25" />
              </div>
              <div class="form-field" style="display:flex;align-items:flex-end;">
                <button type="button" id="dvSaveCustomExBtn" class="btn btn-primary btn-sm">✓ Opret &amp; tilføj til runde</button>
              </div>
            </div>
          </div>
        ` : ""}
      </div>
    </div>

    <!-- 3. Aktivt Øvelseskort-stack (Drag & Drop) -->
    <div id="dvCardsDndContainer" style="display:flex;flex-direction:column;gap:12px;">
      ${activeMods.map((mod, mIdx) => {
        const p = mod.id;
        const done = isModuleCompleted(test, mod);
        const collapsed = test.collapsedModules.includes(p);
        const isStd = stdIds.includes(p);
        const chips = buildModuleSummaryChips(test, mod);
        const equipVal = getModuleEquipment(test, p, state.labSettings);
        const knownEq = getKnownEquipmentForModule(p, state.labSettings);

        // RM sets
        if ((mod.engineType === "rm_barbell" || mod.engineType === "vbt_barbell") && (!Array.isArray(test.rmSetsByModule[p]) || !test.rmSetsByModule[p].length)) {
          const tw = test.metrics?.[`${p}_top_weight`];
          const tr = test.metrics?.[`${p}_top_reps`];
          test.rmSetsByModule[p] = tw || tr ? [{ weightKg: tw ?? "", reps: tr ?? "", excluded: false }, { weightKg: "", reps: "", excluded: false }] : [{ weightKg: "", reps: "", excluded: false }, { weightKg: "", reps: "", excluded: false }, { weightKg: "", reps: "", excluded: false }];
        }
        // VBT sets
        const hasVbtData = Array.isArray(test.vbtSetsByModule[p]) && test.vbtSetsByModule[p].some((s) => s?.weightKg || s?.velocityMs);
        const vbtKey = `${test.id}::${p}`;
        const vbtOpen = hasVbtData || vbtOpenByModKey.has(vbtKey) || mod.engineType === "vbt_barbell";
        if (vbtOpen && (!Array.isArray(test.vbtSetsByModule[p]) || !test.vbtSetsByModule[p].length)) {
          test.vbtSetsByModule[p] = [
            { weightKg: "", velocityMs: "", excluded: false },
            { weightKg: "", velocityMs: "", excluded: false },
            { weightKg: "", velocityMs: "", excluded: false },
            { weightKg: "", velocityMs: "", excluded: false }
          ];
        }

        const rmEval = (mod.engineType === "rm_barbell" || mod.engineType === "vbt_barbell")
          ? evaluateRmSets(test.rmSetsByModule[p] || [], { bodyWeightKg: bw, formula })
          : null;

        const mvtVal = Number(test.mvtByModule?.[p] ?? mvtDefaults[p] ?? mod.defaultMvt ?? 0.25);
        const vbtEval = vbtOpen
          ? evaluateVbtProfile(test.vbtSetsByModule[p] || [], { mvt: mvtVal, bodyWeightKg: bw })
          : null;
        const prevVbtEval = (vbtOpen && prevTest && Array.isArray(prevTest.vbtSetsByModule?.[p]))
          ? evaluateVbtProfile(prevTest.vbtSetsByModule[p], { mvt: Number(prevTest.mvtByModule?.[p] ?? mvtVal), bodyWeightKg: Number(prevTest.weightKg) || 0 })
          : null;

        const bwEval = mod.engineType === "bodyweight_rm"
          ? evaluateBodyweightExercise({
              bodyWeightKg: bw,
              maxBwReps: test.metrics?.[`${p}_max_reps`],
              extraKg: test.metrics?.[`${p}_extra_kg`],
              weightedReps: test.metrics?.[`${p}_weighted_reps`],
              assistNote: test.metrics?.[`${p}_assist`] || "",
              formula
            })
          : null;

        if (mod.engineType === "dynamometer_lr") {
          if (!Array.isArray(test.scalarTrials[`${p}_right_kg`]) || !test.scalarTrials[`${p}_right_kg`].length) {
            const rv = test.metrics?.[`${p}_right_kg`];
            test.scalarTrials[`${p}_right_kg`] = rv !== undefined && rv !== "" ? [rv, "", ""] : ["", "", ""];
          }
          if (!Array.isArray(test.scalarTrials[`${p}_left_kg`]) || !test.scalarTrials[`${p}_left_kg`].length) {
            const lv = test.metrics?.[`${p}_left_kg`];
            test.scalarTrials[`${p}_left_kg`] = lv !== undefined && lv !== "" ? [lv, "", ""] : ["", "", ""];
          }
        }
        const dynEval = mod.engineType === "dynamometer_lr"
          ? evaluateHandDynamometer({
              rightTrials: test.scalarTrials[`${p}_right_kg`] || [],
              leftTrials: test.scalarTrials[`${p}_left_kg`] || [],
              bodyWeightKg: bw
            })
          : null;

        return `
          <div class="card mod-card-item ${done ? "is-completed-card" : ""}" data-dnd-id="${esc(p)}" draggable="true">
            <div class="card-header dv-card-header" data-toggle-collapse="${esc(p)}" style="cursor:pointer;">
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                <span class="dnd-handle" title="Træk for at ændre rækkefølge">⠿</span>
                <span class="help-text mono" style="font-weight:800;">#${mIdx + 1}</span>
                <div>
                  <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                    <strong style="font-size:15.5px;">${esc(mod.name)}</strong>
                    <span class="badge badge-neutral" style="font-size:11px;">${esc(mod.surfaceBadge || "")}</span>
                    ${isStd ? `<span title="Standardøvelse for holdet" style="color:#d97706;">★</span>` : ""}
                  </div>
                  <div class="help-text" style="font-size:11.5px;">${esc(mod.subtitle || "")}</div>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                ${chips.map((c) => `<span class="badge badge-success" style="font-size:11.5px;">${esc(c.label)}: <strong>${esc(c.value)}</strong></span>`).join("")}
                <span class="badge ${done ? "badge-success" : "badge-neutral"}">${done ? "✓ Klar" : "Mangler"}</span>
                <button type="button" class="btn btn-ghost btn-xs dv-collapse-btn" data-toggle-collapse="${esc(p)}">${collapsed ? "▸" : "▾"}</button>
              </div>
            </div>

            ${!collapsed ? `
              <div class="card-body">
                <!-- Udstyr / Rack / Sensor -->
                <div class="flex-between mb-12" style="background:var(--bg-subtle);padding:7px 10px;border-radius:8px;border:1px solid var(--border-color);gap:8px;flex-wrap:wrap;">
                  <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:220px;">
                    <span style="font-size:11.5px;font-weight:800;color:var(--text-secondary);">⚙️ UDSTYR:</span>
                    <input type="text" class="compact-input dv-equip-inp" data-modid="${esc(p)}" list="eqList_${esc(p)}" value="${esc(equipVal)}" placeholder="f.eks. Eleiko stang / OneRep VBT / Jamar..." style="flex:1;max-width:340px;" />
                    <datalist id="eqList_${esc(p)}">${knownEq.map((e) => `<option value="${esc(e)}"></option>`).join("")}</datalist>
                  </div>
                  ${mod.supportsVbtToggle ? `
                    <button type="button" class="btn ${vbtOpen ? "btn-primary" : "btn-secondary"} btn-xs dv-toggle-vbt-btn" data-modid="${esc(p)}">
                      ⚡ ${vbtOpen ? "Skjul OneRep VBT" : "Slå OneRep VBT til"}
                    </button>
                  ` : ""}
                </div>

                <!-- MOTOR 1: SUBMAKSIMAL RM-TEST (1–10RM + Træningszoner) -->
                ${(mod.engineType === "rm_barbell" || mod.engineType === "vbt_barbell") ? `
                  <div class="mb-12">
                    <div class="flex-between mb-8">
                      <strong style="font-size:13px;">🏋️ Submaksimal RM-test (1RM – 10RM · bedste sæt tæller)</strong>
                      <button type="button" class="btn btn-secondary btn-xs dv-add-rm-set-btn" data-modid="${esc(p)}">+ Tilføj sæt</button>
                    </div>
                    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(195px,1fr));gap:8px;">
                      ${(rmEval?.evaluatedSets || []).map((s, sIdx) => {
                        const isBest = rmEval?.bestSet && rmEval.bestSet.index === sIdx;
                        return `
                          <div style="background:${isBest ? "#ecfdf5" : "var(--bg-subtle)"};border:1.5px solid ${isBest ? "#10b981" : "var(--border-color)"};border-radius:9px;padding:8px 10px;">
                            <div class="flex-between mb-4">
                              <span style="font-size:11px;font-weight:800;color:${isBest ? "#047857" : "var(--text-muted)"};">SÆT #${sIdx + 1} ${isBest ? "★ BEDST" : ""}</span>
                              ${s.e1rm ? `<span class="mono" style="font-size:11.5px;font-weight:800;color:#0f172a;">e1RM: ${fmtVal(s.e1rm, 1)} kg</span>` : ""}
                            </div>
                            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                              <div>
                                <label style="font-size:10.5px;font-weight:700;color:var(--text-muted);">Vægt (kg)</label>
                                <input type="number" step="0.5" inputmode="decimal" class="text-input mono dv-rm-w-inp" data-modid="${esc(p)}" data-sidx="${sIdx}" value="${esc(s.weightKg)}" placeholder="kg" />
                              </div>
                              <div>
                                <label style="font-size:10.5px;font-weight:700;color:var(--text-muted);">Reps (1–10)</label>
                                <input type="number" step="1" inputmode="numeric" class="text-input mono dv-rm-r-inp" data-modid="${esc(p)}" data-sidx="${sIdx}" value="${esc(s.reps)}" placeholder="reps" />
                              </div>
                            </div>
                          </div>
                        `;
                      }).join("")}
                    </div>

                    ${rmEval?.bestE1rm ? `
                      <div class="athlete-reward-box mt-12">
                        <div class="flex-between" style="gap:8px;flex-wrap:wrap;">
                          <div>
                            <div class="reward-kicker">ESTIMERET 1RM (${formula === "brzycki" ? "BRZYCKI" : "EPLEY"})</div>
                            <div class="reward-big-val">${fmtVal(rmEval.bestE1rm, 1)} kg <span class="reward-sub">e1RM (fra ${fmtVal(rmEval.bestSet.weightKg, 1)} kg × ${rmEval.bestSet.reps})</span></div>
                          </div>
                          ${rmEval.relStrength ? `<div class="reward-rel-pill">Relativ styrke: <strong>${fmtVal(rmEval.relStrength, 2)} × KV</strong></div>` : ""}
                        </div>
                        <div style="font-size:11px;font-weight:800;color:var(--text-secondary);margin:10px 0 5px;">TRÆNINGSZONER TIL VIDERE STYRKETRÆNING (% AF e1RM):</div>
                        <div class="zone-strip-grid">
                          ${rmEval.trainingZones.map((z) => `
                            <div class="zone-mini-tile">
                              <div class="zm-pct">${z.pct} %</div>
                              <div class="zm-kg">${fmtVal(z.loadKg, 1)} kg</div>
                            </div>
                          `).join("")}
                        </div>
                      </div>
                    ` : ""}
                  </div>
                ` : ""}

                <!-- MOTOR 2: ONEREP VBT LOAD-VELOCITY PROFILERING -->
                ${vbtOpen ? `
                  <div style="background:#f8fafc;border:1.5px solid #cbd5e1;border-radius:10px;padding:12px 14px;margin-top:10px;">
                    <div class="flex-between mb-8" style="gap:8px;flex-wrap:wrap;">
                      <div>
                        <strong style="font-size:13.5px;">⚡ OneRep VBT Load-Velocity Profil (3–6 stigende sæt)</strong>
                        <div class="help-text">Indtast belastning (kg) og Mean Velocity (m/s). Ekskludér evt. fejl-sæt med 🚫.</div>
                      </div>
                      <div style="display:flex;align-items:center;gap:8px;">
                        <label style="font-size:11.5px;font-weight:800;">MVT (m/s):
                          <input type="number" step="0.01" class="compact-input mono dv-vbt-mvt-inp" data-modid="${esc(p)}" value="${esc(mvtVal)}" style="width:72px;margin-left:4px;" />
                        </label>
                        <button type="button" class="btn btn-secondary btn-xs dv-add-vbt-set-btn" data-modid="${esc(p)}">+ VBT-sæt</button>
                      </div>
                    </div>

                    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));gap:8px;margin-bottom:10px;">
                      ${(test.vbtSetsByModule[p] || []).map((vs, vIdx) => `
                        <div style="background:${vs.excluded ? "#fef2f2" : "#ffffff"};border:1px solid ${vs.excluded ? "#fca5a5" : "#cbd5e1"};border-radius:8px;padding:7px 9px;opacity:${vs.excluded ? "0.65" : "1"};">
                          <div class="flex-between mb-4">
                            <span style="font-size:11px;font-weight:800;color:#475569;">VBT-SÆT #${vIdx + 1}</span>
                            <button type="button" class="btn btn-ghost btn-xs dv-vbt-exc-btn" data-modid="${esc(p)}" data-vidx="${vIdx}" title="Markér/ekskludér fejl-sæt">
                              ${vs.excluded ? "↩ Medtag" : "🚫 Fejl-sæt"}
                            </button>
                          </div>
                          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                            <input type="number" step="0.5" inputmode="decimal" class="text-input mono dv-vbt-w-inp" data-modid="${esc(p)}" data-vidx="${vIdx}" value="${esc(vs.weightKg ?? "")}" placeholder="Vægt (kg)" />
                            <input type="number" step="0.01" inputmode="decimal" class="text-input mono dv-vbt-v-inp" data-modid="${esc(p)}" data-vidx="${vIdx}" value="${esc(vs.velocityMs ?? "")}" placeholder="m/s" />
                          </div>
                        </div>
                      `).join("")}
                    </div>

                    ${vbtEval?.isValidProfile ? `
                      <div class="grid-2col" style="align-items:center;">
                        <div>
                          <div class="flex-between mb-8">
                            <span class="badge ${vbtEval.qualityTier === "green" ? "badge-success" : vbtEval.qualityTier === "yellow" ? "badge-warning" : "badge-error"}" style="font-size:12.5px;">
                              ${esc(vbtEval.qualityBadge)}
                            </span>
                            <strong class="mono" style="font-size:16px;color:#0f172a;">VBT e1RM: ${fmtVal(vbtEval.e1rmVbt, 1)} kg</strong>
                          </div>
                          ${vbtEval.warningText ? `<div class="lac-baseline-notice warn mb-8">${esc(vbtEval.warningText)}</div>` : ""}
                          <div class="derived-kpi-row">
                            <span class="derived-kpi-chip">Load @ 0,75 m/s: <strong>${fmtVal(vbtEval.loadAt075, 1)} kg</strong></span>
                            <span class="derived-kpi-chip">Load @ 0,50 m/s: <strong>${fmtVal(vbtEval.loadAt050, 1)} kg</strong></span>
                            <span class="derived-kpi-chip">L0 (max load): <strong>${fmtVal(vbtEval.l0, 1)} kg</strong></span>
                            <span class="derived-kpi-chip">V0 (max hast.): <strong>${fmtVal(vbtEval.v0, 2)} m/s</strong></span>
                            ${vbtEval.relE1rmVbt ? `<span class="derived-kpi-chip">Relativ VBT: <strong>${fmtVal(vbtEval.relE1rmVbt, 2)} × KV</strong></span>` : ""}
                          </div>
                        </div>
                        <div>
                          ${renderLoadVelocitySvg(vbtEval, { compareVbtResult: prevVbtEval?.isValidProfile ? prevVbtEval : null, lightPrintMode: true })}
                        </div>
                      </div>
                    ` : `<div class="help-text">${esc(vbtEval?.warningText || vbtEval?.reason || "Indtast mindst 2–3 stigende VBT-sæt for at se Load-Velocity-graf og VBT e1RM.")}</div>`}
                  </div>
                ` : ""}

                <!-- MOTOR 3: KROPSVÆGTS- & WEIGHTED REPS -->
                ${mod.engineType === "bodyweight_rm" ? `
                  <div class="grid-3col">
                    <div class="form-field">
                      <label>Max gentagelser (kun kropsvægt)</label>
                      <input type="number" step="1" inputmode="numeric" class="text-input mono dv-metric-inp" data-fkey="${esc(p)}_max_reps" value="${esc(test.metrics?.[`${p}_max_reps`] ?? "")}" placeholder="f.eks. 12" />
                    </div>
                    <div class="form-field">
                      <label>Weighted: Ekstra vægt (kg)</label>
                      <input type="number" step="0.5" inputmode="decimal" class="text-input mono dv-metric-inp" data-fkey="${esc(p)}_extra_kg" value="${esc(test.metrics?.[`${p}_extra_kg`] ?? "")}" placeholder="f.eks. 15" />
                    </div>
                    <div class="form-field">
                      <label>Weighted: Antal reps</label>
                      <input type="number" step="1" inputmode="numeric" class="text-input mono dv-metric-inp" data-fkey="${esc(p)}_weighted_reps" value="${esc(test.metrics?.[`${p}_weighted_reps`] ?? "")}" placeholder="f.eks. 5" />
                    </div>
                  </div>
                  <div class="form-field mt-8" style="max-width:340px;">
                    <label>${p === "pull_ups" ? "Elastik / hjælp (valgfrit)" : "Variant / skalering (valgfrit)"}</label>
                    <input type="text" list="dl_assist_${esc(p)}" class="text-input dv-metric-text-inp" data-fkey="${esc(p)}_assist" value="${esc(test.metrics?.[`${p}_assist`] ?? "")}" placeholder="${p === "pull_ups" ? "Ingen (ren KV) — eller f.eks. Grøn, Lilla, Sort" : "Gulv (standard) — eller f.eks. Knæ, Bænk, Boks 45 cm"}" />
                    <datalist id="dl_assist_${esc(p)}">
                      ${p === "pull_ups"
                        ? `<option value="Ingen"></option><option value="Gul"></option><option value="Rød"></option><option value="Sort"></option><option value="Lilla"></option><option value="Grøn"></option><option value="Blå"></option><option value="Lige ben"></option>`
                        : `<option value="Gulv (standard)"></option><option value="Knæ"></option><option value="Bænk"></option><option value="Boks 45 cm"></option><option value="Boks 50 cm"></option>`}
                    </datalist>
                  </div>
                  ${(bwEval?.totalE1rm !== null || bwEval?.maxBwReps !== null) ? `
                    <div class="derived-kpi-row mt-10">
                      ${bwEval.maxBwReps !== null ? `<span class="derived-kpi-chip">Max reps (KV): <strong>${bwEval.maxBwReps} reps</strong></span>` : ""}
                      ${bwEval.totalE1rm !== null ? `<span class="derived-kpi-chip">Total e1RM (KV+kg): <strong>${fmtVal(bwEval.totalE1rm, 1)} kg</strong></span>` : ""}
                      ${bwEval.netExtraE1rm !== null ? `<span class="derived-kpi-chip">Netto Ekstra-kg e1RM: <strong>${bwEval.netExtraE1rm >= 0 ? "+" : ""}${fmtVal(bwEval.netExtraE1rm, 1)} kg</strong></span>` : ""}
                      ${bwEval.relStrength !== null ? `<span class="derived-kpi-chip">Relativ styrke: <strong>${fmtVal(bwEval.relStrength, 2)} × KV</strong></span>` : ""}
                    </div>
                  ` : ""}
                ` : ""}

                <!-- MOTOR 4: HÅNDDYNAMOMETER HØJRE & VENSTRE -->
                ${mod.engineType === "dynamometer_lr" ? `
                  <div class="grid-2col">
                    ${[
                      { side: "right", label: "✊ Højre hånd (kg)", key: `${p}_right_kg`, best: dynEval?.bestRight },
                      { side: "left", label: "✊ Venstre hånd (kg)", key: `${p}_left_kg`, best: dynEval?.bestLeft }
                    ].map((sObj) => {
                      const arr = test.scalarTrials[sObj.key] || ["", "", ""];
                      return `
                        <div style="background:var(--bg-subtle);border:1px solid var(--border-color);border-radius:9px;padding:10px 12px;">
                          <div class="flex-between mb-8">
                            <strong>${sObj.label}</strong>
                            ${sObj.best !== null ? `<span class="badge badge-success">★ Bedst: ${fmtVal(sObj.best, 1)} kg</span>` : `<span class="help-text">2–3 forsøg</span>`}
                          </div>
                          <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;">
                            ${arr.map((tv, tIdx) => `
                              <div>
                                <label style="font-size:10.5px;font-weight:700;color:var(--text-muted);">Forsøg #${tIdx + 1}</label>
                                <input type="number" step="0.1" inputmode="decimal" class="text-input mono dv-dyn-inp" data-fkey="${esc(sObj.key)}" data-tidx="${tIdx}" value="${esc(tv ?? "")}" placeholder="kg" />
                              </div>
                            `).join("")}
                          </div>
                        </div>
                      `;
                    }).join("")}
                  </div>
                  ${dynEval?.avgKg !== null ? `
                    <div class="derived-kpi-row mt-10">
                      <span class="derived-kpi-chip">Gns. (H/V): <strong>${fmtVal(dynEval.avgKg, 1)} kg</strong></span>
                      <span class="derived-kpi-chip">Total (H+V): <strong>${fmtVal(dynEval.totalKg, 1)} kg</strong></span>
                      ${dynEval.relGrip !== null ? `<span class="derived-kpi-chip">Relativ grebsstyrke: <strong>${fmtVal(dynEval.relGrip, 2)} kg/KV</strong></span>` : ""}
                      ${dynEval.asymPct !== null ? `<span class="derived-kpi-chip" style="${dynEval.asymPct >= 15 ? "border-color:#f59e0b;background:#fef3c7;color:#92400e;" : ""}">H/V-Asymmetri: <strong>${fmtVal(dynEval.asymPct, 1)} %</strong> (${esc(dynEval.dominantHand)})</span>` : ""}
                    </div>
                  ` : ""}
                ` : ""}

                <div class="flex-end mt-12">
                  ${pendingRemoveCardModId === p ? `
                    <span class="help-text" style="color:#b91c1c;font-weight:700;">Fjern "${esc(mod.name)}" fra denne testrunde?</span>
                    <button type="button" class="btn btn-danger btn-xs dv-confirm-rm-mod-btn" data-modid="${esc(p)}">Ja, fjern</button>
                    <button type="button" class="btn btn-ghost btn-xs dv-cancel-rm-mod-btn">Annuller</button>
                  ` : `
                    <button type="button" class="btn btn-ghost btn-xs dv-ask-rm-mod-btn" data-modid="${esc(p)}">🗑 Fjern øvelse fra runde</button>
                  `}
                </div>
              </div>
            ` : ""}
          </div>
        `;
      }).join("")}
    </div>

    <!-- 4. Trænerkommentar til Feedbackark -->
    <div class="card mt-12">
      <div class="card-body" style="padding:12px 14px;">
        <div class="form-field">
          <label for="dvCommentInp">Trænerkommentar &amp; træningsfokus (vises på A4 Feedbackarket)</label>
          <textarea id="dvCommentInp" rows="2" class="text-input" placeholder="f.eks. Flot fremgang i Back Squat e1RM (+8 kg). Fokus på eksplosiv koncentrisk fase i næste blok...">${esc(test.comment || "")}</textarea>
        </div>
      </div>
    </div>
  `;

  // ==================== EVENT WIRING ====================
  container.querySelector("#dvTestNameInp").onchange = (e) => { test.name = e.target.value.trim() || test.name; commitChange({ rerender: true }); };
  container.querySelector("#dvRoundLblInp").onchange = (e) => { test.roundLabel = e.target.value.trim(); commitChange({ rerender: true }); };
  container.querySelector("#dvDateInp").onchange = (e) => { test.date = e.target.value; commitChange({ rerender: true }); };
  container.querySelector("#dvWeightInp").onchange = (e) => { test.weightKg = e.target.value === "" ? "" : Number(e.target.value); commitChange({ rerender: true }); };
  container.querySelector("#dvHeightInp").onchange = (e) => { test.heightCm = e.target.value === "" ? "" : Number(e.target.value); commitChange({ rerender: true }); };
  container.querySelector("#dvSexSel").onchange = (e) => { athlete.profile.sex = e.target.value; commitChange({ rerender: true }); };
  container.querySelector("#dvInvalidTestChk").onchange = (e) => { test.invalidTest = e.target.checked; commitChange({ rerender: true }); };
  container.querySelector("#dvCommentInp").onchange = (e) => { test.comment = e.target.value; commitChange({ rerender: false }); };

  wireTesterCombo(container, {
    inputId: "dvTesterInp",
    state,
    onSelectValue: (val) => {
      test.equipment = test.equipment || {};
      test.equipment.tester = val;
      if (val) state.labSettings.lastTester = val;
      commitChange({ rerender: false, syncMeta: true });
    }
  });

  const qrBtn = container.querySelector("#dvOpenIpadQrBtn");
  if (qrBtn && onOpenIpadQr) qrBtn.onclick = () => onOpenIpadQr(athlete, test);

  const appQcBtn = container.querySelector("#dvApproveQcBtn");
  if (appQcBtn) appQcBtn.onclick = () => { test.qcApproved = true; commitChange({ rerender: true }); };

  const colDoneBtn = container.querySelector("#dvCollapseDoneBtn");
  if (colDoneBtn) {
    colDoneBtn.onclick = () => {
      test.collapsedModules = activeMods.filter((m) => isModuleCompleted(test, m)).map((m) => m.id);
      commitChange({ rerender: true });
    };
  }
  const expAllBtn = container.querySelector("#dvExpandAllBtn");
  if (expAllBtn) {
    expAllBtn.onclick = () => { test.collapsedModules = []; commitChange({ rerender: true }); };
  }

  const addModSel = container.querySelector("#dvAddModSel");
  if (addModSel) {
    addModSel.onchange = () => {
      const mid = addModSel.value;
      if (!mid) return;
      if (!test.activeModules.includes(mid)) test.activeModules.push(mid);
      test.collapsedModules = test.collapsedModules.filter((id) => id !== mid);
      commitChange({ rerender: true });
    };
  }

  container.querySelector("#dvToggleCustomExBtn").onclick = () => {
    showCustomExerciseDrawer = !showCustomExerciseDrawer;
    renderDataView({ container, state, athlete, test, onMutate, onOpenIpadQr });
  };
  const closeCust = container.querySelector("#dvCloseCustomExBtn");
  if (closeCust) closeCust.onclick = () => { showCustomExerciseDrawer = false; renderDataView({ container, state, athlete, test, onMutate, onOpenIpadQr }); };
  const saveCust = container.querySelector("#dvSaveCustomExBtn");
  if (saveCust) {
    saveCust.onclick = () => {
      const name = container.querySelector("#dvCustNameInp").value.trim();
      if (!name) return alert("Indtast navn på øvelsen.");
      const engineType = container.querySelector("#dvCustEngineSel").value;
      const defaultMvt = Number(container.querySelector("#dvCustMvtInp").value) || 0.25;
      const slug = "custom_" + name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") + "_" + Date.now().toString(36).slice(-4);
      const spec = buildExerciseModuleSpec({
        id: slug, name, shortName: name,
        subtitle: engineType === "bodyweight_rm" ? "Egen kropsvægts-/weighted øvelse" : engineType === "dynamometer_lr" ? "Egen isometrisk H/V-test" : "Egen styrke- & VBT-øvelse",
        engineType, defaultMvt, supportsVbtToggle: engineType === "rm_barbell", category: "custom"
      });
      state.labSettings.customTestModules = Array.isArray(state.labSettings.customTestModules) ? state.labSettings.customTestModules : [];
      state.labSettings.customTestModules.push(spec);
      test.activeModules.push(spec.id);
      showCustomExerciseDrawer = false;
      commitChange({ rerender: true, syncMeta: true });
    };
  }

  container.querySelectorAll("[data-toggle-collapse]").forEach((el) => {
    el.onclick = (e) => {
      if (e.target.closest(".dnd-handle")) return;
      const mid = el.dataset.toggleCollapse;
      if (test.collapsedModules.includes(mid)) test.collapsedModules = test.collapsedModules.filter((x) => x !== mid);
      else test.collapsedModules.push(mid);
      commitChange({ rerender: true });
    };
  });

  container.querySelectorAll(".dv-equip-inp").forEach((inp) => {
    inp.onchange = () => {
      const mid = inp.dataset.modid;
      test.moduleEquipment = test.moduleEquipment || {};
      test.moduleEquipment[mid] = inp.value.trim();
      commitChange({ rerender: false, syncMeta: true });
    };
  });

  container.querySelectorAll(".dv-toggle-vbt-btn").forEach((btn) => {
    btn.onclick = () => {
      const k = `${test.id}::${btn.dataset.modid}`;
      if (vbtOpenByModKey.has(k)) vbtOpenByModKey.delete(k);
      else vbtOpenByModKey.add(k);
      renderDataView({ container, state, athlete, test, onMutate, onOpenIpadQr });
    };
  });

  // RM set inputs
  container.querySelectorAll(".dv-add-rm-set-btn").forEach((btn) => {
    btn.onclick = () => {
      const mid = btn.dataset.modid;
      test.rmSetsByModule[mid] = test.rmSetsByModule[mid] || [];
      test.rmSetsByModule[mid].push({ weightKg: "", reps: "", excluded: false });
      renderDataView({ container, state, athlete, test, onMutate, onOpenIpadQr });
    };
  });
  container.querySelectorAll(".dv-rm-w-inp").forEach((inp) => {
    inp.onchange = () => {
      const mid = inp.dataset.modid, idx = Number(inp.dataset.sidx);
      test.rmSetsByModule[mid][idx].weightKg = inp.value === "" ? "" : Number(inp.value);
      clearFieldTombstoneOnSet(test, [`${mid}_e1rm`, `${mid}_top_weight`]);
      commitChange({ rerender: true });
    };
  });
  container.querySelectorAll(".dv-rm-r-inp").forEach((inp) => {
    inp.onchange = () => {
      const mid = inp.dataset.modid, idx = Number(inp.dataset.sidx);
      test.rmSetsByModule[mid][idx].reps = inp.value === "" ? "" : Number(inp.value);
      clearFieldTombstoneOnSet(test, [`${mid}_e1rm`, `${mid}_top_reps`]);
      commitChange({ rerender: true });
    };
  });

  // VBT set inputs
  container.querySelectorAll(".dv-vbt-mvt-inp").forEach((inp) => {
    inp.onchange = () => {
      const mid = inp.dataset.modid;
      test.mvtByModule[mid] = Number(inp.value) || 0.25;
      commitChange({ rerender: true });
    };
  });
  container.querySelectorAll(".dv-add-vbt-set-btn").forEach((btn) => {
    btn.onclick = () => {
      const mid = btn.dataset.modid;
      test.vbtSetsByModule[mid] = test.vbtSetsByModule[mid] || [];
      test.vbtSetsByModule[mid].push({ weightKg: "", velocityMs: "", excluded: false });
      renderDataView({ container, state, athlete, test, onMutate, onOpenIpadQr });
    };
  });
  container.querySelectorAll(".dv-vbt-w-inp").forEach((inp) => {
    inp.onchange = () => {
      const mid = inp.dataset.modid, idx = Number(inp.dataset.vidx);
      test.vbtSetsByModule[mid][idx].weightKg = inp.value === "" ? "" : Number(inp.value);
      commitChange({ rerender: true });
    };
  });
  container.querySelectorAll(".dv-vbt-v-inp").forEach((inp) => {
    inp.onchange = () => {
      const mid = inp.dataset.modid, idx = Number(inp.dataset.vidx);
      test.vbtSetsByModule[mid][idx].velocityMs = inp.value === "" ? "" : Number(inp.value);
      commitChange({ rerender: true });
    };
  });
  container.querySelectorAll(".dv-vbt-exc-btn").forEach((btn) => {
    btn.onclick = () => {
      const mid = btn.dataset.modid, idx = Number(btn.dataset.vidx);
      test.vbtSetsByModule[mid][idx].excluded = !test.vbtSetsByModule[mid][idx].excluded;
      commitChange({ rerender: true });
    };
  });

  // Bodyweight / direct metric inputs
  container.querySelectorAll(".dv-metric-inp").forEach((inp) => {
    inp.onchange = () => {
      const fk = inp.dataset.fkey;
      if (inp.value === "") {
        delete test.metrics[fk];
        recordClearedMetricStamp(test, [fk]);
      } else {
        test.metrics[fk] = Number(inp.value);
        clearFieldTombstoneOnSet(test, [fk]);
      }
      commitChange({ rerender: true });
    };
  });

  // Bodyweight assist / variant text inputs
  container.querySelectorAll(".dv-metric-text-inp").forEach((inp) => {
    inp.onchange = () => {
      const fk = inp.dataset.fkey;
      const val = String(inp.value || "").trim();
      if (!val || /^ingen$/i.test(val)) {
        delete test.metrics[fk];
        recordClearedMetricStamp(test, [fk]);
      } else {
        test.metrics[fk] = val;
        clearFieldTombstoneOnSet(test, [fk]);
      }
      commitChange({ rerender: true });
    };
  });

  // Dynamometer trials
  container.querySelectorAll(".dv-dyn-inp").forEach((inp) => {
    inp.onchange = () => {
      const fk = inp.dataset.fkey, idx = Number(inp.dataset.tidx);
      test.scalarTrials[fk] = test.scalarTrials[fk] || ["", "", ""];
      test.scalarTrials[fk][idx] = inp.value === "" ? "" : Number(inp.value);
      commitChange({ rerender: true });
    };
  });

  // Remove exercise from round
  container.querySelectorAll(".dv-ask-rm-mod-btn").forEach((btn) => {
    btn.onclick = () => { pendingRemoveCardModId = btn.dataset.modid; renderDataView({ container, state, athlete, test, onMutate, onOpenIpadQr }); };
  });
  container.querySelectorAll(".dv-cancel-rm-mod-btn").forEach((btn) => {
    btn.onclick = () => { pendingRemoveCardModId = null; renderDataView({ container, state, athlete, test, onMutate, onOpenIpadQr }); };
  });
  container.querySelectorAll(".dv-confirm-rm-mod-btn").forEach((btn) => {
    btn.onclick = () => {
      const mid = btn.dataset.modid;
      test.activeModules = test.activeModules.filter((id) => id !== mid);
      pendingRemoveCardModId = null;
      commitChange({ rerender: true });
    };
  });

  // Drag & Drop reordering of exercise cards
  const dndBox = container.querySelector("#dvCardsDndContainer");
  if (dndBox) {
    attachDragSort(dndBox, {
      itemSelector: ".mod-card-item",
      onReorder: (newOrderIds) => {
        test.activeModules = newOrderIds;
        commitChange({ rerender: true });
      }
    });
  }

  restorePendingFocus(container);
}
