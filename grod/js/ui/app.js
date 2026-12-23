(function (GRoD) {
  "use strict";
  const {
    UNIT_SYSTEMS, fromEnglish, toEnglish, parseINP6, exportINP6, parseDynoCsv,
    parseDynamometerFile, parseProjectFile, parseCblOrCblx, exportXdiagOutputCSV,
    TUBING_CATALOG, COUNTERWEIGHT_CATALOG, CRANK_CATALOG, MOTOR_CATALOG, ROD_GUIDE_CATALOG,
    ROD_GRADES, ROD_DIAMETERS, ROD_DESIGN_OPTIONS, API_ROD_CODES, PUMPING_UNITS, DEMO_CASES,
    findUnitById, findRodGrade, findRodGuide, defaultWeightPerFt, parseSurveyText, generateBuildAndHoldSurvey,
    lookupGSRoDRecommendedUnitSize,
    runFullGRoDAnalysis, runDiagnosticGRoDAnalysis, computeFourBarStrokeIn, performGibbsDownholeDiagnostic, detectPumpValveEvents,
    designEmpiricalTaperLengths, buildRodStringByOption, runApiUnitSearch, computeRequiredSinkerBar,
    designGSRoDSinkerBarIterative, computeAutoDampingGSRoD,
    calculateFluidProperties, calculatePumpCapacityAndEfficiency, calculateWellboreFluidPressures, calculateIPR,
    renderDynoCard, renderLineChart, buildGRoDPdfReportHTML, CatalogAdmin
  } = GRoD;

/**
 * GRoD_V02 Interactive Engineering Studio Controller
 */
let currentUnitSys = 'english';
let state = structuredClone(DEMO_CASES.vertical.caseData);
let lastResult = null;
let lastSearchRows = [];
let pinnedCases = [];
let lastCBalOut = null;
let cbalSlots = null; // 4 slots: [{ masterId, auxId, move|null }]
let cbalCrankKey = null;
let lenDistMode = 'actual'; // 'actual' | 'pct'
let lastLoadedSurfCardSpm = null;
let lastLoadedSurfCardMeta = null;

const $ = (id) => document.getElementById(id);
const escHtml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function fmt(val, kind = null, dec = 1) {
  if (val == null || !Number.isFinite(val)) return '—';
  const v = kind ? fromEnglish(val, kind, currentUnitSys) : val;
  return v.toLocaleString(undefined, { maximumFractionDigits: dec, minimumFractionDigits: dec });
}

function uLbl(kind) {
  return UNIT_SYSTEMS[currentUnitSys][kind] || '';
}

function setField(id, engVal, kind = null, dec = 2) {
  const el = $(id);
  if (!el) return;
  if (el.tagName === 'SELECT' || el.type === 'text' || el.tagName === 'TEXTAREA') {
    el.value = engVal ?? '';
    return;
  }
  if (engVal === null || engVal === undefined || engVal === '') {
    el.value = '';
    return;
  }
  const disp = kind ? fromEnglish(engVal, kind, currentUnitSys) : engVal;
  el.value = Number.isFinite(disp) ? Number(disp.toFixed(dec)) : '';
}

function readField(id, kind = null, fallback = 0) {
  const el = $(id);
  if (!el) return fallback;
  const raw = parseFloat(el.value);
  if (!Number.isFinite(raw)) return fallback;
  return kind ? toEnglish(raw, kind, currentUnitSys) : raw;
}

/* ============================================================================
 * Dropdowns, Search Filters & Equipment Catalog Sync
 * ============================================================================ */
const UNIT_TYPE_LABELS = {
  1: 'Conventional',
  2: 'Mark II',
  3: 'Air Balanced',
  4: 'Rotaflex',
  5: 'Strap Jack',
  6: 'Hydraulic',
};

function formatUnitOptionLabel(u) {
  const typeLbl = UNIT_TYPE_LABELS[Number(u.unitType)] || 'Unit';
  const id = String(u.id || '').trim();
  const desc = String(u.desc || '').trim();
  const mfr = String(u.mfr || '').trim();
  if (desc || mfr) {
    return [`${id} (${typeLbl})`, desc, mfr].filter(Boolean).join(' — ');
  }
  const name = String(u.name || '').trim();
  if (name) {
    return name.toLowerCase().includes(`(${typeLbl.toLowerCase()})`)
      ? `${id} — ${name}`
      : `${id} (${typeLbl}) — ${name}`;
  }
  return `${id} (${typeLbl})`;
}

function populateUnitDropdown(filterText = '', preserveId = null) {
  const unitSel = $('in_unitId');
  if (!unitSel) return;
  const prevVal = preserveId !== null && preserveId !== undefined && String(preserveId) !== ''
    ? String(preserveId)
    : String(unitSel.value || state.unit.unitID || '');
  const q = filterText.trim().toLowerCase();
  const filtered = q
    ? PUMPING_UNITS.filter((u) => {
        const lbl = formatUnitOptionLabel(u).toLowerCase();
        return u.id.toLowerCase().includes(q) || lbl.includes(q) || (u.name || '').toLowerCase().includes(q);
      })
    : PUMPING_UNITS;
  const list = filtered.length > 0 ? filtered : PUMPING_UNITS;
  const HP = window.HardwareProfiles;
  let entries;
  if (HP && typeof HP.filterItems === 'function') {
    // UI filter only: full PUMPING_UNITS catalog stays untouched. Any current/imported
    // selected unit outside the active profile (or search) is injected so it never resets.
    entries = HP.filterItems('units', list, {
      getId: (u) => u.id,
      getLabel: (u) => formatUnitOptionLabel(u),
      getAltIds: (u) => [u.unitKey].filter(Boolean),
      selectedId: prevVal,
      lookupSelected: (id) => PUMPING_UNITS.find(
        (u) => String(u.id) === String(id)
          || (u.unitKey && String(u.unitKey) === String(id))
          || HP.normUnitKey(u.id) === HP.normUnitKey(id)
      ) || null,
      currentTag: ' (Current)',
    }).items;
  } else {
    entries = list.map((u) => ({ value: u.id, label: formatUnitOptionLabel(u), external: false }));
  }
  unitSel.innerHTML = '';
  for (const entry of entries) {
    const opt = document.createElement('option');
    opt.value = entry.value;
    opt.textContent = entry.label;
    if (entry.external) opt.dataset.hwpExternal = '1';
    unitSel.appendChild(opt);
  }
  const match = entries.find((e) => String(e.value) === prevVal)
    || (prevVal && HP && typeof HP.normUnitKey === 'function'
      ? entries.find((e) => HP.normUnitKey(e.value) === HP.normUnitKey(prevVal))
      : null);
  if (prevVal && match) unitSel.value = match.value;
}

function populateMotorDropdown(filterText = '') {
  const mSel = $('el_motorPreset');
  if (!mSel) return;
  const prevVal = mSel.value || state.motor.motorID;
  const q = filterText.trim().toLowerCase();
  const filtered = q
    ? MOTOR_CATALOG.filter((m) => m.id === 'CUSTOM' || m.id.toLowerCase().includes(q) || (m.label || '').toLowerCase().includes(q))
    : MOTOR_CATALOG;
  const list = filtered.length > 0 ? filtered : MOTOR_CATALOG;
  mSel.innerHTML = list.map((m) => `<option value="${m.id}">${m.label || m.id}</option>`).join('');
  if (list.some((m) => m.id === prevVal)) mSel.value = prevVal;
}

function populateStaticDropdowns() {
  const tubSel = $('in_tubingSize');
  if (tubSel) {
    tubSel.innerHTML = '';
    for (const t of TUBING_CATALOG) {
      const opt = document.createElement('option');
      opt.value = t.key;
      opt.textContent = t.name;
      tubSel.appendChild(opt);
    }
  }

  populateUnitDropdown($('in_unitSearch')?.value || '');
  populateMotorDropdown($('el_motorSearch')?.value || '');

  if ($('in_rodDesignOpt')) {
    $('in_rodDesignOpt').innerHTML = (ROD_DESIGN_OPTIONS || [])
      .map((o) => `<option value="${o.id}">${o.name}</option>`)
      .join('');
  }

  if ($('rd_apiCode')) {
    $('rd_apiCode').innerHTML = (API_ROD_CODES || [])
      .map((c) => `<option value="${c.code}">${c.label}</option>`)
      .join('');
    $('rd_apiCode').value = '86';
  }

  const steelOpts = ROD_GRADES.filter((g) => g.isSteel)
    .map((g) => `<option value="${g.id}">${g.name} (${(g.mts / 1000).toFixed(0)}k)</option>`)
    .join('');
  if ($('rd_steelGrade')) { $('rd_steelGrade').innerHTML = steelOpts; $('rd_steelGrade').value = '7'; }
  if ($('rd_sinkerGrade')) { $('rd_sinkerGrade').innerHTML = steelOpts; $('rd_sinkerGrade').value = '1'; }

  const diamOptsHtml = (arr) => arr.map((d) => `<option value="${d.d}">${d.label}</option>`).join('');
  if ($('rd_maxDiam')) { $('rd_maxDiam').innerHTML = diamOptsHtml(ROD_DIAMETERS.filter((x) => x.d >= 0.75 && x.d <= 1.25)); $('rd_maxDiam').value = '1'; }
  if ($('rd_minDiam')) { $('rd_minDiam').innerHTML = diamOptsHtml(ROD_DIAMETERS.filter((x) => x.d >= 0.5 && x.d <= 1.0)); $('rd_minDiam').value = '0.75'; }
  if ($('rd_fgDiam')) { $('rd_fgDiam').innerHTML = diamOptsHtml(ROD_DIAMETERS.filter((x) => x.d >= 0.75 && x.d <= 1.25)); $('rd_fgDiam').value = '1'; }
  if ($('rd_sinkerDiam')) { $('rd_sinkerDiam').innerHTML = diamOptsHtml(ROD_DIAMETERS.filter((x) => x.d >= 0.875 && x.d <= 2.0)); $('rd_sinkerDiam').value = '1.25'; }

  if ($('cbal_crankId')) {
    populateCbalCrankOptions();
    syncCrankCatalogUI(state.unit.crankCid || state.unit.crankID || state.unit.crankId || '');
  }
}

/* ---- CBal (SuiteCBal) 4-slot UI helpers ---- */
const CBAL_SLOT_COLORS = ['#f59e0b', '#38bdf8', '#22c55e', '#a78bfa'];

function ensureCbalSlots() {
  if (!Array.isArray(cbalSlots) || cbalSlots.length !== 4) {
    cbalSlots = Array.from({ length: 4 }, () => ({ masterId: 0, auxId: 0, move: null }));
  }
  return cbalSlots;
}

function defaultCbalSlots(masters) {
  const list = masters || [];
  const pick = list.find((m) => /^ORO$/i.test(m.id)) || list.find((m) => m.weight > 0) || list[0];
  return Array.from({ length: 4 }, (_, i) => ({
    masterId: i === 0 && pick ? pick.mid : 0,
    auxId: 0,
    move: null,
  }));
}

function populateCbalCrankOptions(preserveVal) {
  const sel = $('cbal_crankId');
  if (!sel) return;
  const CB = window.SuiteCBal;
  const HP = window.HardwareProfiles;
  const prevRaw = preserveVal !== undefined && preserveVal !== null && String(preserveVal) !== ''
    ? String(preserveVal)
    : String(sel.value || '');
  const useCB = !!(CB && typeof CB.crankOptions === 'function');
  const options = useCB
    ? CB.crankOptions()
    : (CRANK_CATALOG || []).map((c) => ({
        value: String(c.id),
        label: c.name || String(c.id),
      }));
  const fallbackLabel = (info) => `${info.id}${info.mfr ? ' — ' + info.mfr : ''} (M ${Number(info.moment) || 0})`;
  let entries;
  if (HP && typeof HP.filterItems === 'function') {
    entries = HP.filterItems('cranks', options, {
      getId: (o) => String(o.value),
      getLabel: (o) => o.label,
      getAltIds: (o) => {
        if (useCB && CB.crankInfo) {
          const info = CB.crankInfo(o.value);
          if (info && info.id) return [String(info.id)];
        }
        const legacy = (CRANK_CATALOG || []).find(
          (c) => String(c.id) === String(o.value) || String(c.cid) === String(o.value)
        );
        return legacy ? [String(legacy.id), String(legacy.name || '')].filter(Boolean) : [];
      },
      selectedId: prevRaw,
      lookupSelected: (id) => {
        if (useCB) {
          const info = CB.crankInfo ? CB.crankInfo(id) : null;
          if (!info) return null;
          const hit = options.find((o) => String(o.value) === String(info.cid));
          return hit || { value: String(info.cid), label: fallbackLabel(info) };
        }
        const legacy = (CRANK_CATALOG || []).find(
          (c) => String(c.id) === String(id) || String(c.cid) === String(id)
        );
        return legacy ? { value: String(legacy.id), label: legacy.name || String(legacy.id) } : null;
      },
      currentTag: ' (Current)',
    }).items;
  } else {
    entries = options.map((o) => ({ value: String(o.value), label: o.label, external: false }));
  }
  sel.innerHTML = '';
  for (const entry of entries) {
    const opt = document.createElement('option');
    opt.value = String(entry.value);
    opt.textContent = entry.label;
    if (entry.external) opt.dataset.hwpExternal = '1';
    sel.appendChild(opt);
  }
  let canon = prevRaw;
  if (prevRaw && useCB && CB.crankInfo) {
    const info = CB.crankInfo(prevRaw);
    if (info) canon = String(info.cid);
  }
  if (prevRaw && entries.some((e) => String(e.value) === canon)) sel.value = canon;
  else if (prevRaw && entries.some((e) => String(e.value) === prevRaw)) sel.value = prevRaw;
}

function updateCbalCrankInfo() {
  const el = $('cbal_crankInfo');
  if (!el) return;
  const CB = window.SuiteCBal;
  const info = CB ? CB.crankInfo($('cbal_crankId')?.value) : null;
  if (info) {
    el.textContent = `${info.id} - ${info.mfr || 'Crank'} - bare crank moment ${Math.round(Number(info.moment) || 0).toLocaleString()} in-lbf`;
    return;
  }
  const c = (CRANK_CATALOG || []).find((x) => String(x.id) === String($('cbal_crankId')?.value));
  el.textContent = c
    ? `${c.name || c.id} - bare crank moment ${Math.round(c.crankEffect || (c.crankMomentM || 0) * 1000 || 0).toLocaleString()} in-lbf`
    : '';
}

function getCbalMastersForCrank(crankCid) {
  const CB = window.SuiteCBal;
  const cbal = CB && crankCid ? CB.cbalFor(crankCid) : null;
  return cbal ? (cbal.masters || []) : [];
}

/** Keep slot IDs valid for the selected crank; returns true when state changed. */
function normalizeCbalSlots(masters) {
  ensureCbalSlots();
  let changed = false;
  cbalSlots.forEach((slot) => {
    const master = masters.find((m) => String(m.mid) === String(slot.masterId)) || null;
    if (!master) {
      if (slot.masterId) { slot.masterId = 0; changed = true; }
      if (slot.auxId) { slot.auxId = 0; changed = true; }
      slot.move = null;
      return;
    }
    const aux = (master.aux || []).find((a) => String(a.aid) === String(slot.auxId)) || null;
    if (!aux && slot.auxId) {
      slot.auxId = 0;
      changed = true;
    }
    if (slot.move != null) {
      const mv = Number(slot.move);
      // Keep negative / beyond-travel moves; SuiteCBal evaluates them and the UI
      // flags them instead of silently clamping to 0..maxMove.
      if (!Number.isFinite(mv)) {
        slot.move = null;
        changed = true;
      }
    }
  });
  return changed;
}

function filterCbalSlotEntries(category, list, selectedId, labelFn, valueFn) {
  const arr = Array.isArray(list) ? list : [];
  const sel = selectedId === null || selectedId === undefined || String(selectedId) === '0'
    ? ''
    : String(selectedId);
  const HP = window.HardwareProfiles;
  if (HP && typeof HP.filterItems === 'function') {
    return HP.filterItems(category, arr, {
      getId: (x) => String(valueFn(x)),
      getLabel: labelFn,
      selectedId: sel,
      skipValues: ['0'],
      currentTag: ' (Current)',
    }).items;
  }
  return arr.map((x) => ({ value: String(valueFn(x)), label: labelFn(x), external: false }));
}

function renderCbalSlots() {
  const wrap = $('cbalSlots');
  if (!wrap) return;
  ensureCbalSlots();
  const CB = window.SuiteCBal;
  const crank = CB ? CB.crankInfo($('cbal_crankId')?.value) : null;
  if (!CB || !crank) {
    wrap.innerHTML = '<div class="field-hint" style="margin:6px 0;">Shared equipment database (db/suite-db.js) is not loaded.</div>';
    return;
  }
  const masters = getCbalMastersForCrank(crank.cid);
  normalizeCbalSlots(masters);
  const masterLabel = (m) => {
    const wt = m.weight == null ? '?' : Number(m.weight).toLocaleString();
    return `${m.id} - ${wt} lb @ DCG ${m.dcg}" (max ${m.maxMove}")`;
  };
  const auxLabel = (a) => {
    const wt = a.weight == null ? '?' : Number(a.weight).toLocaleString();
    return `${a.id} - ${wt} lb @ DCG ${a.dcg}"`;
  };
  wrap.innerHTML = cbalSlots.map((slot, i) => {
    const master = masters.find((m) => String(m.mid) === String(slot.masterId)) || null;
    const auxList = master ? (master.aux || []) : [];
    const masterEntries = filterCbalSlotEntries('masterWeights', masters, slot.masterId, masterLabel, (m) => m.mid);
    const masterOpts = [
      '<option value="0">None</option>',
      ...masterEntries.map((e) => {
        const sel = String(e.value) === String(slot.masterId) ? ' selected' : '';
        const ext = e.external ? ' data-hwp-external="1"' : '';
        return `<option value="${escHtml(e.value)}"${sel}${ext}>${escHtml(e.label)}</option>`;
      }),
    ].join('');
    const auxEntries = filterCbalSlotEntries('auxWeights', auxList, slot.auxId, auxLabel, (a) => a.aid);
    const auxOpts = [
      '<option value="0">None</option>',
      ...auxEntries.map((e) => {
        const sel = String(e.value) === String(slot.auxId) ? ' selected' : '';
        const ext = e.external ? ' data-hwp-external="1"' : '';
        return `<option value="${escHtml(e.value)}"${sel}${ext}>${escHtml(e.label)}</option>`;
      }),
    ].join('');
    const maxMove = master ? (Number(master.maxMove) || 0) : 0;
    const moveVal = slot.move == null ? '' : slot.move;
    const auxSel = master ? (master.aux || []).find((a) => String(a.aid) === String(slot.auxId)) : null;
    const info = master
      ? `<strong>${escHtml(master.id)}</strong> - ${master.weight == null ? '?' : Number(master.weight).toLocaleString()} lb - DCG ${master.dcg}" - max move ${maxMove}"${auxSel ? ` - aux <strong>${escHtml(auxSel.id)}</strong> ${auxSel.weight == null ? '?' : Number(auxSel.weight).toLocaleString()} lb @ DCG ${auxSel.dcg}"` : ''}`
      : '<span style="color:var(--text-muted)">No master weight selected</span>';
    return `
      <div class="cbal-slot-row" data-slot="${i}" style="padding:8px 0;border-top:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:4px;">
          <strong style="font-size:12px;color:${CBAL_SLOT_COLORS[i]};">Slot ${i + 1}</strong>
          <span class="field-hint" id="cbal_m_info${i}" style="margin:0;">${info}</span>
        </div>
        <div style="display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1.1fr) minmax(0,0.65fr);gap:8px;align-items:end;">
          <div class="field"><label for="cbal_m_master${i}">Master weight</label><select id="cbal_m_master${i}" data-slot="${i}">${masterOpts}</select></div>
          <div class="field"><label for="cbal_m_aux${i}">Auxiliary weight</label><select id="cbal_m_aux${i}" data-slot="${i}" ${master ? '' : 'disabled'}>${auxOpts}</select></div>
          <div class="field"><label for="cbal_m_move${i}">Move (in)</label><input type="number" id="cbal_m_move${i}" data-slot="${i}" step="0.1" value="${moveVal}" placeholder="Auto" ${master ? '' : 'disabled'} title="Existing or pinned slide distance: 0 = outermost. Leave blank for Auto-solve. Negative = outside outermost; beyond ${maxMove} in = past full inward travel (flagged out of range)." /></div>
        </div>
      </div>`;
  }).join('');
}

function wireCbalSlotEvents() {
  const wrap = $('cbalSlots');
  if (!wrap || wrap.dataset.wired === '1') return;
  wrap.dataset.wired = '1';
  const handle = (e, commitSelect) => {
    const target = e.target;
    if (!target) return;
    const slotIdx = Number(target.dataset?.slot);
    if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx >= 4) return;
    ensureCbalSlots();
    const slot = cbalSlots[slotIdx];
    const CB = window.SuiteCBal;
    const crank = CB ? CB.crankInfo($('cbal_crankId')?.value) : null;
    if (!crank) return;
    const masters = getCbalMastersForCrank(crank.cid);
    if (target.id === `cbal_m_master${slotIdx}`) {
      if (!commitSelect) return;
      const mid = Number(target.value) || 0;
      slot.masterId = mid;
      slot.auxId = 0;
      normalizeCbalSlots(masters);
      renderCbalSlots();
      runCBalOptimizerUI();
      return;
    }
    if (target.id === `cbal_m_aux${slotIdx}`) {
      if (!commitSelect) return;
      slot.auxId = Number(target.value) || 0;
      normalizeCbalSlots(masters);
      runCBalOptimizerUI();
      return;
    }
    if (target.id === `cbal_m_move${slotIdx}`) {
      const raw = String(target.value ?? '').trim();
      if (raw === '') {
        slot.move = null;
      } else {
        const v = parseFloat(raw);
        // Accept negative / beyond-max moves so they can be evaluated and flagged.
        slot.move = Number.isFinite(v) ? v : null;
      }
      if (commitSelect && slot.move != null) target.value = String(slot.move);
      runCBalOptimizerUI();
    }
  };
  wrap.addEventListener('change', (e) => handle(e, true));
  wrap.addEventListener('input', (e) => {
    if (e.target?.id?.startsWith('cbal_m_move')) handle(e, false);
  });
}

function syncCrankCatalogUI(crankRef) {
  const CB = window.SuiteCBal;
  const sel = $('cbal_crankId');
  if (!sel) return;
  let info = CB ? CB.crankInfo(crankRef) : null;
  if (!info && CB && sel.options.length > 0) {
    info = CB.crankInfo(sel.options[0].value);
  }
  if (info) {
    const val = String(info.cid);
    if (![...sel.options].some((o) => o.value === val)) populateCbalCrankOptions(val);
    if ([...sel.options].some((o) => o.value === val)) sel.value = val;
    const key = String(info.cid);
    if (cbalCrankKey !== key) {
      cbalCrankKey = key;
      cbalSlots = defaultCbalSlots(getCbalMastersForCrank(info.cid));
      state.unit.crankCid = info.cid;
      state.unit.crankID = info.id;
      renderCbalSlots();
    } else if (!cbalSlots || !$('cbalSlots')?.children.length) {
      ensureCbalSlots();
      normalizeCbalSlots(getCbalMastersForCrank(info.cid));
      renderCbalSlots();
    }
    updateCbalCrankInfo();
    runCBalOptimizerUI();
    return;
  }
  // Legacy fallback if the shared database wasn't loaded.
  const c = (CRANK_CATALOG || []).find((x) => String(x.id) === String(crankRef)) || CRANK_CATALOG[0];
  if (c) {
    const legacyVal = String(c.id);
    if (![...sel.options].some((o) => o.value === legacyVal)) populateCbalCrankOptions(legacyVal);
    if ([...sel.options].some((o) => o.value === legacyVal)) sel.value = legacyVal;
    const key = String(c.id);
    if (cbalCrankKey !== key) {
      cbalCrankKey = key;
      cbalSlots = null;
      renderCbalSlots();
    }
  }
  updateCbalCrankInfo();
  runCBalOptimizerUI();
}
function populateCrankHolesForUnit(unitObj, activeStrokeIn = 0) {
  const holeSel = $('in_crankHole');
  if (!holeSel) return null;
  const holes = unitObj.crankHoles || [{ hole: 1, stroke: unitObj.stroke, R: unitObj.R }];
  holeSel.innerHTML = '';
  let matchedIdx = -1;
  holes.forEach((h, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    const dispS = fromEnglish(h.stroke, 'smallLen', currentUnitSys).toFixed(1);
    opt.textContent = `Hole ${h.hole} — ${dispS} ${uLbl('smallLen')} (R = ${h.R.toFixed(2)}")`;
    holeSel.appendChild(opt);
    if (activeStrokeIn > 0 && Math.abs(h.stroke - activeStrokeIn) < 2.5) matchedIdx = idx;
  });
  const cust = document.createElement('option');
  cust.value = 'custom';
  cust.textContent = 'Custom Surface Stroke / Dim R';
  holeSel.appendChild(cust);

  if (matchedIdx < 0 && state.unit.crankHole) {
    const hm = /^(\d+)/.exec(state.unit.crankHole.trim());
    if (hm) {
      const hNum = parseInt(hm[1], 10);
      const found = holes.findIndex((h) => h.hole === hNum);
      if (found >= 0) {
        // Keep the imported/custom stroke while borrowing the named hole's
        // geometry. A hole number alone must not replace a different stroke.
        holeSel.value = 'custom';
        return holes[found];
      }
    }
  }
  if (matchedIdx >= 0) {
    holeSel.value = String(matchedIdx);
    return holes[matchedIdx];
  }
  holeSel.value = 'custom';
  return null;
}

async function updateSinkerCalcUI(updateLenInput = false) {
  const infoEl = $('rd_sinkerCalcInfo');
  const pumpDepth = readField('in_pumpDepth', 'depth', state.well.pumpDepth || 0);
  const pumpDiam = readField('in_pumpDiam', 'smallLen', state.pump.diameter || 0);
  const tbgGrad = readField('in_tbgGrad', 'gradient', state.well.tubingGradient || 0.433);
  const sinkDiam = parseFloat($('rd_sinkerDiam')?.value) || 1.25;
  const barLenFt = parseFloat($('rd_barLen')?.value) || 25;

  if (!(pumpDepth > 0) || !(pumpDiam > 0)) {
    if (infoEl) infoEl.textContent = 'Enter Pump Depth & Pump Diameter in Steps 1–2 to compute required sinker bar quantity.';
    return null;
  }
  const calc = await computeRequiredSinkerBar({
    pumpDepth,
    pumpDiameter: pumpDiam,
    fluidGradient: tbgGrad,
    sinkerDiam: sinkDiam,
    rodLengthFt: barLenFt,
  });
  if (updateLenInput && calc.totalLengthFt > 0) {
    setField('rd_sinkerLen', calc.totalLengthFt, 'depth', 0);
  }
  if (infoEl) {
    infoEl.innerHTML =
      `Formula <code>W_sb = (0.433&middot;G&middot;L&middot;f)/0.978</code>: ` +
      `f = <b>${calc.plungerFactor.toFixed(4)}</b>${calc.interpolated ? ' (interp.)' : ''} &rarr; ` +
      `Required <b>${fmt(calc.requiredWeightLb, 'load', 0)} ${uLbl('load')}</b> ` +
      `(${fmt(calc.wpf, 'weightPerFt', 3)} ${uLbl('weightPerFt')}) &rarr; ` +
      `<strong style="color:var(--accent);">${calc.barCount} bars &times; ${calc.rodLengthFt} ft = ${fmt(calc.totalLengthFt, 'depth', 0)} ${uLbl('depth')}</strong>`;
  }
  return calc;
}

function updateRodDesignControlsUI() {
  const opt = parseInt($('in_rodDesignOpt')?.value, 10) || 1;
  const panel = $('rodDesignControls');
  if (!panel) return;
  if (opt === 1) {
    panel.style.display = 'none';
    return;
  }
  panel.style.display = 'block';
  document.querySelectorAll('#rodDesignControls .rd-api').forEach((el) => (el.style.display = opt === 2 ? 'block' : 'none'));
  document.querySelectorAll('#rodDesignControls .rd-fg').forEach((el) => (el.style.display = (opt >= 3 && opt <= 5) ? 'block' : 'none'));
  document.querySelectorAll('#rodDesignControls .rd-steel').forEach((el) => (el.style.display = opt === 6 ? 'block' : 'none'));
  const steelGradeField = $('rd_steelGrade')?.closest('.field');
  if (steelGradeField) steelGradeField.style.display = 'block';
}

function updateUnitBadges() {
  const sys = UNIT_SYSTEMS[currentUnitSys];
  document.querySelectorAll('.u-depth').forEach((el) => (el.textContent = sys.depth));
  document.querySelectorAll('.u-smallLen').forEach((el) => (el.textContent = sys.smallLen));
  document.querySelectorAll('.u-pressure').forEach((el) => (el.textContent = sys.pressure));
  document.querySelectorAll('.u-load').forEach((el) => (el.textContent = sys.load));
  document.querySelectorAll('.u-torque').forEach((el) => (el.textContent = sys.torque));
  document.querySelectorAll('.u-stress').forEach((el) => (el.textContent = sys.stress));
  document.querySelectorAll('.u-gradient').forEach((el) => (el.textContent = sys.gradient));
  document.querySelectorAll('.u-weightPerFt').forEach((el) => (el.textContent = sys.weightPerFt));
  document.querySelectorAll('.u-modulus').forEach((el) => (el.textContent = sys.modulus));
  document.querySelectorAll('.u-flow').forEach((el) => (el.textContent = sys.flow));
  document.querySelectorAll('.u-gor').forEach((el) => (el.textContent = sys.gor));
  document.querySelectorAll('.u-temp').forEach((el) => (el.textContent = sys.temp));
}

function syncUnitGeomFields(unitObj) {
  setField('in_geomA', unitObj.A, null, 2);
  setField('in_geomC', unitObj.C, null, 2);
  setField('in_geomI', unitObj.I, null, 2);
  setField('in_geomP', unitObj.P, null, 2);
  setField('in_geomK', unitObj.K, null, 2);
  setField('in_geomR', unitObj.R, null, 2);
}

function updateRodLengthBadge() {
  const badge = $('rodLenStatusBadge');
  if (!badge) return;
  const totalLen = (state.rods.tapers || []).reduce((s, t) => s + (t.length || 0), 0);
  const pd = state.well.pumpDepth || 5000;
  const diff = Math.abs(totalLen - pd);
  badge.textContent = `Total: ${fmt(totalLen, 'depth', 0)} / ${fmt(pd, 'depth', 0)} ${uLbl('depth')}`;
  badge.className = diff > 15 ? 'badge badge-warn' : 'badge badge-ok';
}

function renderTaperTable() {
  const tbody = $('taperTableBody');
  if (!tbody) return;
  tbody.innerHTML = '';
  const tapers = state.rods.tapers || [];
  if ($('in_rodSectionsCount')) $('in_rodSectionsCount').value = String(tapers.length);
  updateRodLengthBadge();
  const pd = Math.max(100, state.well.pumpDepth || 5000);

  tapers.forEach((t, idx) => {
    const tr = document.createElement('tr');
    const gradeOpts = ROD_GRADES.map(
      (g) => `<option value="${g.id}" ${g.id === Number(t.rodTypeId) ? 'selected' : ''}>${g.name}</option>`
    ).join('');
    const diamOpts = ROD_DIAMETERS.map(
      (d) => `<option value="${d.d}" ${Math.abs(d.d - t.diameter) < 0.01 ? 'selected' : ''}>${d.label}</option>`
    ).join('');

    const lenDisp = lenDistMode === 'pct'
      ? ((t.length / pd) * 100).toFixed(1)
      : fromEnglish(t.length, 'depth', currentUnitSys).toFixed(1);

    tr.innerHTML = `
      <td>${idx + 1}</td>
      <td><select class="t-diam">${diamOpts}</select></td>
      <td><select class="t-grade">${gradeOpts}</select></td>
      <td><input type="number" step="${lenDistMode === 'pct' ? 1 : 25}" class="t-len" value="${lenDisp}" style="width:90px" title="${lenDistMode === 'pct' ? '% of Pump Depth' : 'Actual Length'}" /></td>
      <td><input type="number" step="0.1" class="t-mod" value="${fromEnglish(t.modulus, 'modulus', currentUnitSys).toFixed(2)}" style="width:80px" /></td>
      <td><input type="number" step="1000" class="t-mts" value="${fromEnglish(t.mts, 'stress', currentUnitSys).toFixed(0)}" style="width:95px" /></td>
      <td><input type="number" step="0.01" class="t-wt" value="${fromEnglish(t.weightPerFt, 'weightPerFt', currentUnitSys).toFixed(3)}" style="width:80px" /></td>
      <td>
        <select class="t-guide">
          ${(ROD_GUIDE_CATALOG || []).map((rg) => {
            const val = rg.id === 0 ? 'N - NO' : (rg.id === 1 ? 'M' : (rg.id === 2 ? 'W' : rg.enumName));
            const curId = findRodGuide ? findRodGuide(t.guideType).id : 0;
            const lbl = rg.id === 0 ? 'Bare' : (rg.id === 1 ? 'Molded' : (rg.id === 2 ? 'Wheeled' : `${rg.name}${rg.maxSideLb ? ` (${rg.maxSideLb}#)` : ''}`));
            return `<option value="${val}" ${curId === rg.id ? 'selected' : ''}>${lbl}</option>`;
          }).join('')}
        </select>
      </td>
      <td><button type="button" class="btn btn-sm t-del">X</button></td>
    `;

    tr.querySelector('.t-diam').addEventListener('change', (e) => {
      const d = parseFloat(e.target.value);
      t.diameter = d;
      const g = findRodGrade(t.rodTypeId);
      t.weightPerFt = defaultWeightPerFt(d, g.isSteel, g.id);
      renderTaperTable();
      GRoD.Wizard?.refreshReadinessAndRail();
    });
    tr.querySelector('.t-grade').addEventListener('change', (e) => {
      const gid = parseInt(e.target.value, 10);
      const g = findRodGrade(gid);
      t.rodTypeId = gid;
      t.modulus = g.modulus;
      t.mts = g.mts;
      t.weightPerFt = defaultWeightPerFt(t.diameter, g.isSteel, g.id);
      renderTaperTable();
      GRoD.Wizard?.refreshReadinessAndRail();
    });
    tr.querySelector('.t-len').addEventListener('change', (e) => {
      const v = parseFloat(e.target.value) || 0;
      t.length = lenDistMode === 'pct'
        ? (v / 100) * Math.max(100, state.well.pumpDepth || 5000)
        : toEnglish(v, 'depth', currentUnitSys);
      t.autoLength = false;
      updateRodLengthBadge();
      GRoD.Wizard?.refreshReadinessAndRail();
    });
    tr.querySelector('.t-mod').addEventListener('change', (e) => {
      t.modulus = toEnglish(parseFloat(e.target.value) || 30.5, 'modulus', currentUnitSys);
    });
    tr.querySelector('.t-mts').addEventListener('change', (e) => {
      t.mts = toEnglish(parseFloat(e.target.value) || 115000, 'stress', currentUnitSys);
    });
    tr.querySelector('.t-wt').addEventListener('change', (e) => {
      t.weightPerFt = toEnglish(parseFloat(e.target.value) || 2, 'weightPerFt', currentUnitSys);
    });
    tr.querySelector('.t-guide').addEventListener('change', (e) => {
      t.guideType = e.target.value;
    });
    tr.querySelector('.t-del').addEventListener('click', () => {
      if (state.rods.tapers.length > 1) {
        state.rods.tapers.splice(idx, 1);
        renderTaperTable();
        GRoD.Wizard?.refreshReadinessAndRail();
      }
    });

    tbody.appendChild(tr);
  });
}

/* ============================================================================
 * Form State Binding (readFormToState / writeStateToForm)
 * ============================================================================ */
function writeStateToForm() {
  updateUnitBadges();
  const { meta, well, pump, damping, unit, motor, rods, flowline, ipr, survey } = state;

  if ($('hdrCaseSubtitle')) {
    $('hdrCaseSubtitle').textContent = `${meta.wellName} — ${meta.caseName} · ${unit.unitID} (${uLbl('depth')}, ${uLbl('load')}, ${uLbl('torque')})`;
  }

  // Step 1: General & Trajectory
  $('in_wellName').value = meta.wellName || '';
  if ($('in_analyst')) $('in_analyst').value = meta.analyst || '';
  if ($('in_company')) $('in_company').value = meta.company || '';
  if ($('in_caseName')) $('in_caseName').value = meta.caseName || 'BASE CASE';
  if ($('in_date')) $('in_date').value = meta.date || new Date().toLocaleDateString();
  if ($('in_comments')) $('in_comments').value = meta.comments || '';
  const isDev = (well.wellDeviationType || 0) > 0 || (survey && survey.length > 0);
  if ($('in_wellDevType')) $('in_wellDevType').value = isDev ? '1' : '0';
  if ($('in_shallowBigBore')) $('in_shallowBigBore').checked = !!well.shallowBigBore;
  if ($('in_polyLinedTubing')) $('in_polyLinedTubing').checked = !!well.polyLinedTubing;
  if ($('in_devDate')) $('in_devDate').value = well.devDate || meta.date || new Date().toLocaleDateString();

  // Step 2: Pump, Tubing, Fluid & Friction
  setField('in_pumpDepth', well.pumpDepth, 'depth', 1);
  setField('in_pumpDiam', pump.diameter, 'smallLen', 3);
  if ($('in_pumpEff')) setField('in_pumpEff', pump.pumpEfficiencyPct ?? 80, null, 0);
  $('in_fillOpt').value = String(pump.pumpFillageOption || 1);
  setField('in_fillPct', pump.percentFillage ?? 100, null, 1);
  if ($('in_fillInches')) {
    const sEst = unit.strokeOverride || 144;
    const fPct = pump.pumpFillageOption === 1 ? 100 : (pump.percentFillage ?? 100);
    setField('in_fillInches', (1 - fPct / 100) * sEst, 'smallLen', 1);
  }
  setField('in_freeGas', pump.freeGasPercent || 0, null, 1);

  $('in_tubingSize').value = String(well.tubingSizeKey || 3);
  setField('in_anchorDepth', well.tubingAnchorDepth || 0, 'depth', 1);
  if ($('in_perfTop')) setField('in_perfTop', well.perfTop || 0, 'depth', 0);
  if ($('in_perfBot')) setField('in_perfBot', well.perfBottom || 0, 'depth', 0);
  setField('in_thp', well.tubingPressure || 50, 'pressure', 1);
  setField('in_chp', well.casingPressure || 0, 'pressure', 1);
  setField('in_pip', well.pumpIntakePressure || 100, 'pressure', 1);
  setField('in_fluidDepth', well.trueFluidDepth || well.pumpDepth * 0.85, 'depth', 1);
  setField('in_tbgGrad', well.tubingGradient || 0.433, 'gradient', 4);
  setField('in_wc', well.waterCut || 0, null, 1);
  setField('in_api', well.oilGravityAPI || 35, null, 1);
  if ($('grad_api')) setField('grad_api', well.oilGravityAPI || 35, null, 1);
  if ($('grad_wc')) setField('grad_wc', well.waterCut || 0, null, 1);
  if ($('grad_wsg')) setField('grad_wsg', well.waterSG || 1.02, null, 2);

  setField('in_upDamp', damping.upstrokeDamping, null, 3);
  setField('in_dnDamp', damping.downstrokeDamping, null, 3);
  if ($('in_autoDamping')) $('in_autoDamping').checked = !!damping.autoDamping;
  if ($('in_fluidInertia')) $('in_fluidInertia').checked = !!pump.includeFluidInertia;
  setField('in_pumpFric', pump.pumpFriction, 'load', 1);
  setField('in_sbFric', pump.stuffingBoxFriction, 'load', 1);
  setField('in_flLen', flowline.lengthFt || 0, 'depth', 0);

  if ($('in_pumpLoadCoeff')) setField('in_pumpLoadCoeff', pump.pumpLoadCoeff ?? 5, null, 1);
  if ($('in_pumpLoadAdj')) setField('in_pumpLoadAdj', pump.pumpLoadAdj || 0, 'load', 0);
  if ($('in_buoyAdj')) setField('in_buoyAdj', pump.buoyantWeightAdj || 0, 'load', 0);
  if ($('in_compIdx')) setField('in_compIdx', pump.compressibilityIndex ?? 0, null, 1);
  if ($('in_svLeak')) setField('in_svLeak', pump.svLeakRate || 0, 'flow', 1);
  if ($('in_pumpAdvToggle') && $('pumpAdvancedBox')) {
    const hasAdv = !!((pump.pumpLoadAdj || 0) !== 0 || (pump.buoyantWeightAdj || 0) !== 0 || (pump.compressibilityIndex || 0) > 0 || (pump.svLeakRate || 0) > 0);
    $('in_pumpAdvToggle').checked = hasAdv;
    $('pumpAdvancedBox').style.display = hasAdv ? 'grid' : 'none';
  }

  // Step 4: Unit & CBal
  const uMatch = findUnitById(unit.unitID);
  if ($('in_unitId')) {
    populateUnitDropdown($('in_unitSearch')?.value || '', uMatch.id);
    $('in_unitId').value = uMatch.id;
  }
  const targetStroke = unit.strokeOverride > 0 ? unit.strokeOverride : uMatch.stroke;
  const matchedHole = populateCrankHolesForUnit(uMatch, targetStroke);
  const geomToShow = unit.customGeometry
    ? { ...uMatch, ...unit.customGeometry }
    : (matchedHole ? { ...uMatch, R: matchedHole.R } : uMatch);
  setField('in_stroke', targetStroke, 'smallLen', 2);
  $('in_rotKey').value = String(unit.rotationKey === -1 ? -1 : 1);
  $('in_cbalOpt').value = String(unit.cbalOption || 0);
  if ($('in_cbalAutoToggle')) $('in_cbalAutoToggle').checked = (unit.cbalOption || 0) === 0;
  if ($('in_cbalMinEnerToggle')) $('in_cbalMinEnerToggle').checked = (unit.cbalOption || 0) === 2;
  setField('in_actualCbal', unit.actualCBal || 0, null, 0); // in-lbs per GRoD_V02 Spec
  setField('in_airMax', unit.maxAirPressure || uMatch.pAirMax || 240, 'pressure', 1);
  setField('in_airMin', unit.minAirPressure || uMatch.pAirMin || 115, 'pressure', 1);
  $('in_isHydraulic').checked = !!unit.selectHydraulic;
  setField('in_upTimePct', unit.upstrokeTimePct || 50, null, 0);
  $('in_applyDerating').checked = !!rods.applyDerating;
  syncUnitGeomFields(geomToShow);
  if (uMatch.crankId) syncCrankCatalogUI(unit.crankID || uMatch.crankId);
  if ($('cbal_rotReadout')) $('cbal_rotReadout').textContent = unit.rotationKey === -1 ? 'Rotation: Counter-Clockwise (-1)' : 'Rotation: Clockwise (+1)';

  // Step 3: Rods
  $('in_rodDesignOpt').value = String(rods.taperDesignOption || 1);
  $('rd_incSinker').checked = !!rods.includeSinkerBar;
  setField('rd_sinkerLen', rods.sinkerBarLength || 200, 'depth', 0);
  if (rods.sinkerBarDiameter > 0) $('rd_sinkerDiam').value = String(rods.sinkerBarDiameter);
  if (rods.minRodDiam > 0) $('rd_minDiam').value = String(rods.minRodDiam);
  if (rods.maxRodDiam > 0) $('rd_maxDiam').value = String(rods.maxRodDiam);
  if ($('in_addGuideWt')) $('in_addGuideWt').checked = !!rods.addGuideWeight;
  $('in_sf').value = String(rods.serviceFactor || 0.9);
  updateRodDesignControlsUI();
  updateSinkerCalcUI(false);
  renderTaperTable();

  // Step 1 Survey fields
  setField('in_rodMu', rods.rodFrictionCoeff || 0.2, null, 2);
  setField('in_moldedRatio', rods.moldedGuideFrictionRatio || 1.5, null, 2);
  setField('in_wheeledRatio', rods.wheeledGuideFrictionRatio || 0.5, null, 2);
  setField('in_maxSideBase', rods.maxSideLoadBase || 50, 'load', 1);
  setField('in_maxSideMolded', rods.maxSideLoadMolded || 40, 'load', 1);
  setField('in_maxSideWheeled', rods.maxSideLoadWheeled || 200, 'load', 1);
  $('in_surveyText').value = (survey || []).map((s) => `${s.md}, ${s.inc}, ${s.az}`).join('\n');

  // IPR Drawer
  $('ipr_mode').value = ipr?.mode || 'Vogel';
  setField('ipr_pr', ipr?.staticPressure || 2000, 'pressure', 1);
  setField('ipr_pb', ipr?.bubblePoint || 1400, 'pressure', 1);
  setField('ipr_rd', ipr?.reservoirDepth || well.pumpDepth, 'depth', 1);
  setField('ipr_pwf', ipr?.testPwf || 1000, 'pressure', 1);
  setField('ipr_qo', ipr?.testOilRate || 180, 'flow', 1);
  setField('ipr_qw', ipr?.testWaterRate || 70, 'flow', 1);

  // Step 5: Electrical & Speed
  if ($('el_motorPreset')) {
    const mHit = (MOTOR_CATALOG || []).find((m) => m.id !== 'CUSTOM' && String(motor.motorID || '').toUpperCase().startsWith(m.id.toUpperCase()));
    $('el_motorPreset').value = mHit ? mHit.id : 'CUSTOM';
  }
  const elTypeStr = motor.isGasEngine ? (motor.gasEngineSpeed ? 'gasHigh' : 'gasSlow') : (motor.slipMode || 'nemaD');
  $('el_type').value = elTypeStr;
  if ($('el_gasToggle')) $('el_gasToggle').checked = !!motor.isGasEngine;
  if (motor.isGasEngine) {
    const rad = document.querySelector(`input[name="gasSpeedType"][value="${elTypeStr}"]`);
    if (rad) rad.checked = true;
  }
  setField('el_hp', motor.powerRatingHP || motor.gasEngineHP || 50, null, 0);
  if ($('el_hz')) $('el_hz').value = String(motor.lineFrequencyHz === 50 ? 50 : 60);
  if ($('el_volts')) setField('el_volts', motor.ratedVolts || (motor.lineFrequencyHz === 50 ? 380 : 460), null, 0);
  if ($('el_ampsRated')) setField('el_ampsRated', motor.ratedAmps || '', null, 0);
  $('el_slipOn').value = motor.considerMotorSlip ? '1' : '0';
  if ($('el_mSheave')) setField('el_mSheave', motor.motorSheaveDiam || 0, null, 1);
  if ($('el_uSheave')) setField('el_uSheave', motor.reducerSheaveDiam || 0, null, 1);
  if ($('el_beltSlip')) setField('el_beltSlip', motor.nominalBeltSlipPct ?? 1, null, 1);
  setField('el_cost', motor.electricCostCentsPerKwh || 10, null, 1);
  setField('el_runtime', motor.runtimeHours || 24, null, 0);
  if ($('el_recNemaD')) $('el_recNemaD').checked = !!motor.recommendNemaD;

  if ($('in_spdOpt')) $('in_spdOpt').value = String(motor.pumpingSpeedOption || 1);
  setField('in_spm', pump.spm, null, 2);
  if ($('in_desiredBpd')) setField('in_desiredBpd', motor.desiredProductionBPD || 250, 'flow', 0);

  // PVT & PIP Drawers
  setField('pvt_api', well.oilGravityAPI || 35, null, 1);
  setField('pip_fl', well.trueFluidDepth || well.pumpDepth * 0.85, 'depth', 1);
  setField('pip_chp', well.casingPressure || 0, 'pressure', 1);
  setField('pip_wsg', well.waterSG || 1.02, null, 2);
  setField('pip_api', well.oilGravityAPI || 35, null, 1);
  setField('pip_wc', well.waterCut || 0, null, 1);

  // Sync Wizard disclosures, locks, and live rail
  GRoD.Wizard?.syncTrajectoryUI(isDev ? '1' : '0');
  GRoD.Wizard?.syncRotationUI(unit.rotationKey);
  GRoD.Wizard?.applyFillageLocking();
  GRoD.Wizard?.applyStep4Locks();
  GRoD.Wizard?.applyStep5Locks();
  GRoD.Wizard?.refreshReadinessAndRail();
}

function readFormToState() {
  state.meta.wellName = $('in_wellName').value || 'Well 1';
  if ($('in_analyst')) state.meta.analyst = $('in_analyst').value || '';
  if ($('in_company')) state.meta.company = $('in_company').value || '';
  if ($('in_caseName')) state.meta.caseName = $('in_caseName').value || 'BASE CASE';
  if ($('in_date')) state.meta.date = $('in_date').value || '';
  if ($('in_comments')) state.meta.comments = $('in_comments').value || '';
  state.well.wellDeviationType = parseInt($('in_wellDevType')?.value || '0', 10) || 0;
  state.well.shallowBigBore = !!$('in_shallowBigBore')?.checked;
  state.well.polyLinedTubing = !!$('in_polyLinedTubing')?.checked;
  if ($('in_devDate')) state.well.devDate = $('in_devDate').value || '';

  state.well.pumpDepth = readField('in_pumpDepth', 'depth', 5000);
  state.pump.diameter = readField('in_pumpDiam', 'smallLen', 1.75);
  if ($('in_pumpEff')) state.pump.pumpEfficiencyPct = readField('in_pumpEff', null, 80);
  state.well.tubingSizeKey = parseInt($('in_tubingSize').value, 10) || 3;
  state.well.tubingAnchorDepth = readField('in_anchorDepth', 'depth', 0);
  if ($('in_perfTop')) state.well.perfTop = readField('in_perfTop', 'depth', 0);
  if ($('in_perfBot')) state.well.perfBottom = readField('in_perfBot', 'depth', 0);
  state.well.tubingPressure = readField('in_thp', 'pressure', 50);
  state.well.casingPressure = readField('in_chp', 'pressure', 0);
  state.well.pumpIntakePressure = readField('in_pip', 'pressure', 100);
  state.well.tubingGradient = readField('in_tbgGrad', 'gradient', 0.433);
  state.well.waterCut = readField('in_wc', null, 0);
  state.well.oilGravityAPI = readField('in_api', null, 35);
  state.well.trueFluidDepth = readField('in_fluidDepth', 'depth', 4000);
  if ($('in_pumpLoadCoeff')) state.pump.pumpLoadCoeff = readField('in_pumpLoadCoeff', null, 5);
  if ($('in_pumpLoadAdj')) state.pump.pumpLoadAdj = readField('in_pumpLoadAdj', 'load', 0);
  if ($('in_buoyAdj')) state.pump.buoyantWeightAdj = readField('in_buoyAdj', 'load', 0);
  if ($('in_compIdx')) state.pump.compressibilityIndex = readField('in_compIdx', null, 0);
  if ($('in_svLeak')) state.pump.svLeakRate = readField('in_svLeak', 'flow', 0);
  if ($('in_fluidInertia')) state.pump.includeFluidInertia = !!$('in_fluidInertia').checked;

  if ($('in_spdOpt')) state.motor.pumpingSpeedOption = parseInt($('in_spdOpt').value, 10) || 1;
  state.pump.spm = readField('in_spm', null, 8);
  if ($('in_desiredBpd')) state.motor.desiredProductionBPD = readField('in_desiredBpd', 'flow', 250);
  state.pump.pumpFillageOption = parseInt($('in_fillOpt').value, 10) || 1;
  state.pump.percentFillage = state.pump.pumpFillageOption === 1 ? 100 : readField('in_fillPct', null, 100);
  state.damping.autoDamping = !!$('in_autoDamping')?.checked;
  state.damping.upstrokeDamping = readField('in_upDamp', null, 0.05);
  state.damping.downstrokeDamping = readField('in_dnDamp', null, 0.15);
  state.pump.pumpFriction = readField('in_pumpFric', 'load', 200);
  state.pump.stuffingBoxFriction = readField('in_sbFric', 'load', 100);
  state.pump.freeGasPercent = state.pump.pumpFillageOption === 3 ? readField('in_freeGas', null, 0) : 0;
  state.flowline.lengthFt = readField('in_flLen', 'depth', 0);

  state.unit.unitID = $('in_unitId').value;
  state.unit.strokeOverride = readField('in_stroke', 'smallLen', 144);
  state.unit.rotationKey = parseInt($('in_rotKey').value, 10) || 1;
  state.unit.cbalOption = parseInt($('in_cbalOpt').value, 10) || 0;
  state.unit.actualCBal = readField('in_actualCbal', null, 0); // in-lbs directly per GRoD_V02 Spec
  state.unit.maxAirPressure = readField('in_airMax', 'pressure', 240);
  state.unit.minAirPressure = readField('in_airMin', 'pressure', 115);
  state.unit.selectHydraulic = $('in_isHydraulic').checked;
  state.unit.hydraulicStroke = state.unit.strokeOverride;
  state.unit.upstrokeTimePct = Math.max(20, Math.min(80, readField('in_upTimePct', null, 50)));
  state.unit.downstrokeTimePct = 100 - state.unit.upstrokeTimePct;
  state.rods.applyDerating = $('in_applyDerating').checked;
  state.unit.customGeometry = {
    A: readField('in_geomA', null, 155),
    C: readField('in_geomC', null, 120),
    I: readField('in_geomI', null, 120),
    P: readField('in_geomP', null, 144),
    K: readField('in_geomK', null, 186),
    R: readField('in_geomR', null, 46.5),
  };

  state.rods.taperDesignOption = parseInt($('in_rodDesignOpt').value, 10) || 1;
  state.rods.includeSinkerBar = $('rd_incSinker').checked;
  state.rods.sinkerBarDiameter = parseFloat($('rd_sinkerDiam').value) || 1.25;
  state.rods.sinkerBarLength = readField('rd_sinkerLen', 'depth', 200);
  state.rods.minRodDiam = parseFloat($('rd_minDiam').value) || 0.75;
  state.rods.maxRodDiam = parseFloat($('rd_maxDiam').value) || 1.0;
  state.rods.serviceFactor = parseFloat($('in_sf').value) || 0.9;
  if ($('in_addGuideWt')) state.rods.addGuideWeight = $('in_addGuideWt').checked;
  state.rods.rodFrictionCoeff = readField('in_rodMu', null, 0.2);
  state.rods.moldedGuideFrictionRatio = readField('in_moldedRatio', null, 1.5);
  state.rods.wheeledGuideFrictionRatio = readField('in_wheeledRatio', null, 0.5);
  state.rods.maxSideLoadBase = readField('in_maxSideBase', 'load', 50);
  state.rods.maxSideLoadMolded = readField('in_maxSideMolded', 'load', 40);
  state.rods.maxSideLoadWheeled = readField('in_maxSideWheeled', 'load', 200);
  if (state.well.wellDeviationType === 0) state.survey = [];

  state.ipr = {
    mode: $('ipr_mode').value,
    staticPressure: readField('ipr_pr', 'pressure', 2000),
    bubblePoint: readField('ipr_pb', 'pressure', 1400),
    reservoirDepth: readField('ipr_rd', 'depth', state.well.pumpDepth),
    testPwf: readField('ipr_pwf', 'pressure', 1000),
    testOilRate: readField('ipr_qo', 'flow', 180),
    testWaterRate: readField('ipr_qw', 'flow', 70),
    gradBelowPump: state.well.tubingGradient || 0.433,
  };

  const elType = $('el_type').value;
  if ($('el_motorPreset')) state.motor.motorID = $('el_motorPreset').value;
  state.motor.isGasEngine = !!$('el_gasToggle')?.checked || elType.startsWith('gas');
  state.motor.gasEngineSpeed = elType === 'gasHigh' ? 1 : 0;
  state.motor.slipMode = elType === 'normalSlip' ? 'normalSlip' : 'nemaD';
  state.motor.powerRatingHP = readField('el_hp', null, 50);
  state.motor.gasEngineHP = state.motor.powerRatingHP;
  if ($('el_hz')) state.motor.lineFrequencyHz = parseInt($('el_hz').value, 10) || 60;
  if ($('el_volts')) state.motor.ratedVolts = readField('el_volts', null, 460);
  if ($('el_ampsRated')) state.motor.ratedAmps = readField('el_ampsRated', null, 0);
  state.motor.considerMotorSlip = $('el_slipOn').value === '1';
  if ($('el_mSheave')) state.motor.motorSheaveDiam = readField('el_mSheave', null, 0);
  if ($('el_uSheave')) state.motor.reducerSheaveDiam = readField('el_uSheave', null, 0);
  if ($('el_beltSlip')) state.motor.nominalBeltSlipPct = readField('el_beltSlip', null, 1);
  state.motor.electricCostCentsPerKwh = readField('el_cost', null, 10);
  state.motor.runtimeHours = readField('el_runtime', null, 24);
  if ($('el_recNemaD')) state.motor.recommendNemaD = $('el_recNemaD').checked;
}

function renderKV(containerId, rows) {
  const el = $(containerId);
  if (!el) return;
  el.innerHTML = rows.map(([k, v]) => `<div class="k">${k}</div><div class="v">${v}</div>`).join('');
}

/* ============================================================================
 * Render Results Command Center (Health Scorecard, What-If, Report, Charts)
 * ============================================================================ */
function renderAllResults(res) {
  lastResult = res;
  const { waveResult, torqueResult, electricalResult, rodLoadingResult, apiResult, devAnalysis, iprResult, spmSweep, unit } = res;
  const ws = waveResult.summary;
  const es = electricalResult.summary;

  // Sync Stage 2 Quick What-If Bar
  if ($('wi_spm')) $('wi_spm').value = Number(res.effectiveCase.pump.spm).toFixed(2);
  if ($('wi_crankHole') && $('in_crankHole')) {
    $('wi_crankHole').innerHTML = $('in_crankHole').innerHTML;
    $('wi_crankHole').value = $('in_crankHole').value;
  }
  if ($('wi_cbalAuto')) $('wi_cbalAuto').checked = (state.unit.cbalOption || 0) === 0;
  if ($('wi_cbalM')) {
    $('wi_cbalM').value = Math.round(state.unit.cbalOption === 0 ? torqueResult.effectiveCBalM : (state.unit.actualCBal || torqueResult.effectiveCBalM));
    $('wi_cbalM').disabled = (state.unit.cbalOption || 0) === 0;
  }

  // Render Default 7-Page Engineering Report Preview inline + Print container
  const reportHtml = buildGRoDPdfReportHTML(res, currentUnitSys);
  if ($('reportPreviewBody')) $('reportPreviewBody').innerHTML = reportHtml;
  if ($('printReportContainer')) $('printReportContainer').innerHTML = reportHtml;

  // Executive Health Scorecard Strip (preserving slot #5 Peak Torque for diagnostics/tests)
  const structPct = (100 * ws.pprl) / Math.max(1000, unit.structureRating || 30500);
  const kpis = [
    { lbl: `PPRL (${uLbl('load')})`, val: fmt(ws.pprl, 'load', 0), cls: structPct > 100 ? 'bad' : (structPct > 90 ? 'warn' : 'ok') },
    { lbl: 'Structure Load %', val: `${structPct.toFixed(1)}%`, cls: structPct > 100 ? 'bad' : (structPct > 90 ? 'warn' : 'ok') },
    { lbl: `Net BPD (${uLbl('flow')})`, val: fmt(ws.totalLiquidBPD, 'flow', 0), cls: 'ok' },
    { lbl: 'Pump Fillage %', val: `${ws.fillagePct.toFixed(0)}%`, cls: ws.fillagePct < 85 ? 'warn' : 'ok' },
    { lbl: `MPRL (${uLbl('load')})`, val: fmt(ws.mprl, 'load', 0), cls: ws.mprl < 1500 ? 'warn' : '' },
    { lbl: `Peak Torque (${uLbl('torque')})`, val: fmt(torqueResult.peakTorqueMInLbf, 'torque', 1), cls: torqueResult.reducerLoadingPct > 100 ? 'bad' : (torqueResult.reducerLoadingPct > 85 ? 'warn' : 'ok') },
    { lbl: 'Gearbox Torque %', val: `${torqueResult.reducerLoadingPct.toFixed(1)}%`, cls: torqueResult.reducerLoadingPct > 100 ? 'bad' : (torqueResult.reducerLoadingPct > 85 ? 'warn' : 'ok') },
    { lbl: 'Rod Fatigue %', val: `${rodLoadingResult.maxLoadingPct.toFixed(1)}%`, cls: rodLoadingResult.maxLoadingPct > 100 ? 'bad' : (rodLoadingResult.maxLoadingPct > 90 ? 'warn' : 'ok') },
    { lbl: 'Monthly Power ($/mo)', val: `$${es.monthlyBillUSD.toFixed(0)}`, cls: '' },
    res.expertScore ? {
      lbl: 'GSRoD Design Grade',
      val: `${res.expertScore.grade} (${res.expertScore.totalScorePct.toFixed(0)}%)`,
      cls: res.expertScore.totalScorePct >= 80 ? 'ok' : (res.expertScore.totalScorePct >= 60 ? 'warn' : 'bad'),
    } : null,
  ].filter(Boolean);
  $('globalKpiStrip').innerHTML = kpis
    .map((k) => `<div class="kpi-pill ${k.cls}"><div class="lbl">${k.lbl}</div><div class="val">${k.val}</div></div>`)
    .join('');

  // Dyno Charts & Summaries
  const convP = (pt) => ({ x: fromEnglish(pt.posIn, 'smallLen', currentUnitSys), y: fromEnglish(pt.load, 'load', currentUnitSys) });
  renderDynoCard($('chartDynoOverlay'), $('tipDynoOverlay'), {
    title: `${state.meta.wellName} — Surface & Downhole Cards`,
    xLabel: `Position (${uLbl('smallLen')})`,
    yLabel: `Load (${uLbl('load')})`,
    seriesList: [
      { name: 'Surface Card', color: '#38bdf8', pts: waveResult.surfCard.map(convP), width: 2.5 },
      { name: 'Downhole Pump Card', color: '#f59e0b', pts: waveResult.pumpCard.map(convP), width: 2.2 },
    ],
    guides: [
      { y: fromEnglish(ws.buoyantRodWeight, 'load', currentUnitSys), label: `Wrf (${fmt(ws.buoyantRodWeight, 'load', 0)})`, color: '#94a3b8' },
      { y: fromEnglish(ws.buoyantRodWeight + ws.fluidLoadW, 'load', currentUnitSys), label: `Wrf + Fo (${fmt(ws.buoyantRodWeight + ws.fluidLoadW, 'load', 0)})`, color: '#22c55e' },
      { y: fromEnglish(ws.fluidLoadW, 'load', currentUnitSys), label: `Fo (${fmt(ws.fluidLoadW, 'load', 0)})`, color: '#a78bfa' },
    ],
  });

  const simValveEvents = detectPumpValveEvents(waveResult.pumpCard);
  renderDynoCard($('chartPumpCard'), $('tipPumpCard'), {
    title: `Downhole Pump Card (${ws.fillagePct.toFixed(0)}% Fillage)`,
    xLabel: `Plunger Stroke (${uLbl('smallLen')})`,
    yLabel: `Pump Load (${uLbl('load')})`,
    seriesList: [
      { name: 'Downhole Pump Card', color: '#f59e0b', fill: 'rgba(245, 158, 11, 0.12)', pts: waveResult.pumpCard.map(convP), width: 2.5 },
    ],
    guides: [
      { y: fromEnglish(ws.fluidLoadW, 'load', currentUnitSys), label: `Fo = ${fmt(ws.fluidLoadW, 'load', 0)} ${uLbl('load')}`, color: '#22c55e' },
      { y: 0, label: 'Zero', color: '#475569' },
    ],
    markers: buildValveEventMarkers(simValveEvents, convP),
  });
  if ($('pumpCardSubtitle')) {
    $('pumpCardSubtitle').textContent = `Sp Gross: ${fmt(ws.grossPumpStrokeIn, 'smallLen', 1)} ${uLbl('smallLen')} · Net: ${fmt(ws.netPumpStrokeIn, 'smallLen', 1)} ${uLbl('smallLen')}`;
  }

  renderKV('waveSummaryKv', [
    ['Peak Polished Rod Load (PPRL)', `${fmt(ws.pprl, 'load', 0)} ${uLbl('load')} (${structPct.toFixed(1)}% Struct)`],
    ['Minimum Polished Rod Load (MPRL)', `${fmt(ws.mprl, 'load', 0)} ${uLbl('load')}`],
    ['Buoyant Rod Weight (Wrf) / Fo', `${fmt(ws.buoyantRodWeight, 'load', 0)} / ${fmt(ws.fluidLoadW, 'load', 0)} ${uLbl('load')}`],
    ['SV Load / TV Load', `${fmt(ws.svLoad, 'load', 0)} / ${fmt(ws.tvLoad, 'load', 0)} ${uLbl('load')}`],
    ['Surface Stroke / Gross Pump Stroke', `${fmt(ws.surfaceStrokeIn, 'smallLen', 1)} / ${fmt(ws.grossPumpStrokeIn, 'smallLen', 1)} ${uLbl('smallLen')}`],
    ['Net Liquid Stroke (Sp) / Spacing', `${fmt(ws.netPumpStrokeIn, 'smallLen', 1)} / ${fmt(ws.spacingGuideIn, 'smallLen', 0)} ${uLbl('smallLen')}`],
    ['Tubing Stretch / Lost Displ.', `${fmt(ws.tubingStretchIn, 'smallLen', 2)} ${uLbl('smallLen')} / ${fmt(ws.lostDisplacementBPD, 'flow', 1)} ${uLbl('flow')}`],
    ['Polished Rod / Rod Loss / Pump', `${fmt(ws.prhp, 'power', 2)} / ${fmt(ws.lossAlongRodStringHP, 'power', 2)} / ${fmt(ws.pumpHP, 'power', 2)} ${uLbl('power')}`],
    ['Total Liquid / Oil / Water', `${fmt(ws.totalLiquidBPD, 'flow', 1)} / ${fmt(ws.bopd, 'flow', 1)} / ${fmt(ws.bwpd, 'flow', 1)} ${uLbl('flow')}`],
    ['Neutral Point (Buoyancy)', waveResult.bucklingSummary?.neutralPoint ? `${fmt(waveResult.bucklingSummary.neutralPoint.md, 'depth', 0)} ${uLbl('depth')} (${fmt(waveResult.bucklingSummary.neutralPoint.diam, 'smallLen', 3)}")` : 'Below Pump (All Tension)'],
  ]);

  if (apiResult) {
    renderKV('waveVsApiKv', [
      ['PPRL (Wave vs API 11L)', `${fmt(ws.pprl, 'load', 0)} vs ${fmt(apiResult.pprl, 'load', 0)} ${uLbl('load')}`],
      ['MPRL (Wave vs API 11L)', `${fmt(ws.mprl, 'load', 0)} vs ${fmt(apiResult.mprl, 'load', 0)} ${uLbl('load')}`],
      ['Gross Stroke Sp (Wave vs API)', `${fmt(ws.grossPumpStrokeIn, 'smallLen', 1)} vs ${fmt(apiResult.sp, 'smallLen', 1)} ${uLbl('smallLen')}`],
      ['Peak Torque (Wave vs API)', `${fmt(torqueResult.peakTorqueMInLbf, 'torque', 1)} vs ${fmt(apiResult.ptMInLbf, 'torque', 1)} ${uLbl('torque')}`],
      ['PRHP (Wave vs API)', `${fmt(ws.prhp, 'power', 2)} vs ${fmt(apiResult.prhp, 'power', 2)} ${uLbl('power')}`],
      ['API Frequency Factor Fc', apiResult.Fc.toFixed(4)],
      ['Dimensionless Speed N/No\'', apiResult.N_Nop.toFixed(4)],
    ]);
  }
  const alerts = [];
  if (structPct > 100) alerts.push(`Structural overload (${structPct.toFixed(1)}%).`);
  if (torqueResult.reducerLoadingPct > 100) alerts.push(`Gearbox overload (${torqueResult.reducerLoadingPct.toFixed(1)}%).`);
  if (rodLoadingResult.maxLoadingPct > 100) alerts.push(`Rod string fatigue exceeds 100% (${rodLoadingResult.maxLoadingPct.toFixed(1)}%).`);
  if (devAnalysis.summary.buckledFootage > 0) alerts.push(`Effective compressive buckling detected over ${fmt(devAnalysis.summary.buckledFootage, 'depth', 0)} ${uLbl('depth')}.`);
  if ($('waveAlertsBox')) {
    if (alerts.length > 0) {
      $('waveAlertsBox').style.display = 'block';
      $('waveAlertsBox').innerHTML = '<strong>Warnings:</strong> ' + alerts.join(' ');
      if ($('dynoStatusBadge')) { $('dynoStatusBadge').className = 'badge badge-warn'; $('dynoStatusBadge').textContent = 'Check Alerts'; }
    } else {
      $('waveAlertsBox').style.display = 'none';
      if ($('dynoStatusBadge')) { $('dynoStatusBadge').className = 'badge badge-ok'; $('dynoStatusBadge').textContent = 'Design OK'; }
    }
  }

  // GSRoD Expert System Score & Verification Panel
  const xScore = res.expertScore;
  if ($('expertScoreBadge') && xScore) {
    $('expertScoreBadge').textContent = `Grade ${xScore.grade} — ${xScore.totalScorePct.toFixed(1)}%`;
    $('expertScoreBadge').className = xScore.totalScorePct >= 80 ? 'badge badge-ok' : (xScore.totalScorePct >= 60 ? 'badge badge-warn' : 'badge badge-bad');
  }
  if ($('expertScoreBody') && xScore) {
    const catHtml = (xScore.categories || []).map((c) => {
      const col = c.score >= 80 ? '#22c55e' : (c.score >= 60 ? '#f59e0b' : '#ef4444');
      return `<div style="display:grid;grid-template-columns:160px 1fr 120px 180px;align-items:center;gap:10px;padding:4px 0;border-bottom:1px solid var(--border);font-size:12px;">
        <strong>${c.label}</strong>
        <div style="height:8px;background:var(--bg);border-radius:4px;overflow:hidden;"><div style="width:${Math.max(2, Math.min(100, c.score)).toFixed(0)}%;height:100%;background:${col};"></div></div>
        <span style="text-align:right;font-weight:700;color:${col};">${c.score.toFixed(0)}/100</span>
        <span style="color:var(--text-muted);font-size:11px;text-align:right;">${c.summary || (typeof c.valPct === 'number' ? `${c.valPct.toFixed(1)}%` : String(c.valPct || ''))}</span>
      </div>`;
    }).join('');
    const verHtml = (xScore.verifications || []).length > 0
      ? `<div style="margin-top:8px;display:flex;flex-direction:column;gap:4px;">${xScore.verifications.map((v) => {
          const cls = v.level === 'bad' ? '#ef4444' : (v.level === 'warn' ? '#f59e0b' : '#38bdf8');
          return `<div style="font-size:11.5px;padding:5px 8px;border-left:3px solid ${cls};background:var(--bg-elev);border-radius:4px;"><b>[${v.code}]</b> ${v.msg}</div>`;
        }).join('')}</div>`
      : '';
    $('expertScoreBody').innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:18px;margin-bottom:8px;font-size:12px;color:var(--text-muted);">
        <span>Overall Score: <strong style="color:var(--text)">${xScore.totalScorePct.toFixed(1)}% (${xScore.grade})</strong></span>
        <span>Max Rec. Speed: <strong style="color:var(--text)">${Number.isFinite(xScore.maxRecSpm) ? xScore.maxRecSpm.toFixed(1) : '—'} SPM</strong></span>
        <span>Fluid Velocity Past Plunger: <strong style="color:var(--text)">${Number.isFinite(xScore.fluidVelocityFtS) ? xScore.fluidVelocityFtS.toFixed(2) : '—'} ft/s</strong></span>
      </div>
      ${catHtml}
      ${verHtml}
    `;
  }

  // Torque & Permissible Load
  const rateT = fromEnglish(unit.reducerRating || 640, 'torque', currentUnitSys);
  renderLineChart($('chartTorque'), $('tipTorque'), {
    title: `Gearbox Torque vs. Crank Angle (Rating: ${rateT.toFixed(0)} ${uLbl('torque')})`,
    xLabel: 'Crank Angle (deg)',
    yLabel: `Torque (${uLbl('torque')})`,
    xDomain: [0, 360],
    seriesList: [
      { name: 'Net Torque', color: '#38bdf8', width: 2.5, pts: torqueResult.series.map((s) => ({ x: s.deg, y: fromEnglish(s.netTorqueM, 'torque', currentUnitSys) })) },
      { name: 'Well Load Torque', color: '#f59e0b', dashed: true, pts: torqueResult.series.map((s) => ({ x: s.deg, y: fromEnglish(s.rodTorqueM, 'torque', currentUnitSys) })) },
      { name: 'Counterbalance Torque', color: '#22c55e', dashed: true, pts: torqueResult.series.map((s) => ({ x: s.deg, y: fromEnglish(s.cbalTorqueM, 'torque', currentUnitSys) })) },
    ],
    hLines: [
      { y: rateT, label: `+Rating (${rateT.toFixed(0)})`, color: '#ef4444' },
      { y: -rateT, label: `-Rating`, color: '#ef4444' },
    ],
  });

  const permMinY = Math.min(0, fromEnglish(ws.mprl, 'load', currentUnitSys) - 0.35 * fromEnglish(Math.max(2000, ws.pprl - ws.mprl), 'load', currentUnitSys));
  const permMaxY = Math.max(
    fromEnglish(ws.pprl, 'load', currentUnitSys) + 0.35 * fromEnglish(Math.max(2000, ws.pprl - ws.mprl), 'load', currentUnitSys),
    fromEnglish(unit.structureRating || 30500, 'load', currentUnitSys) * 1.05
  );
  const mapPerm = (posIn, val) => {
    if (val == null) return null;
    const yDisp = fromEnglish(val, 'load', currentUnitSys);
    if (yDisp > permMaxY * 1.4 || yDisp < permMinY * 1.4) return null;
    return { x: fromEnglish(posIn, 'smallLen', currentUnitSys), y: yDisp };
  };
  renderDynoCard($('chartPermissible'), $('tipPermissible'), {
    title: 'Permissible Load Diagram',
    xLabel: `Surface Position (${uLbl('smallLen')})`,
    yLabel: `Load (${uLbl('load')})`,
    yDomain: [permMinY, permMaxY],
    seriesList: [
      { name: 'Surface Card', color: '#38bdf8', pts: waveResult.surfCard.map(convP), width: 2.5 },
      { name: 'Permissible Up', color: '#ef4444', pts: torqueResult.series.map((s) => mapPerm(s.posIn, s.permLoadUp)), close: false, dashed: true },
      { name: 'Permissible Down', color: '#22c55e', pts: torqueResult.series.map((s) => mapPerm(s.posIn, s.permLoadDn)), close: false, dashed: true },
    ],
  });

  if ($('torqueSummaryBadge')) {
    $('torqueSummaryBadge').textContent = `${torqueResult.reducerLoadingPct.toFixed(1)}% Reducer Rating`;
    $('torqueSummaryBadge').className = torqueResult.reducerLoadingPct > 100 ? 'badge badge-bad' : 'badge badge-ok';
  }
  const ib = torqueResult.inBalance;
  const isForceCBal = unit.unitType === 3 || unit.unitType === 4;
  const cbalKvTitle = unit.unitType === 3
    ? 'Air Cyl. Load (Exist / In Bal)'
    : (unit.unitType === 4 ? 'Weight Box Load (Exist / In Bal)' : 'CBal Moment (Exist / In Bal)');
  const cbalKvVal = isForceCBal
    ? `${fmt(torqueResult.effectiveCBalM, 'load', 0)} / ${ib ? fmt(ib.effectiveCBalM, 'load', 0) : '—'} ${uLbl('load')}`
    : `${fmt(torqueResult.effectiveCBalK, 'torque', 1)} / ${ib ? fmt(ib.effectiveCBalK, 'torque', 1) : '—'} ${uLbl('torque')}`;
  renderKV('torqueKv', [
    ['Peak / Min Torque (Existing)', `${fmt(torqueResult.peakTorqueMInLbf, 'torque', 1)} / ${fmt(torqueResult.minTorqueM, 'torque', 1)} ${uLbl('torque')}`],
    ['Peak / Min Torque (In Balance)', ib ? `${fmt(ib.peakTorqueMInLbf, 'torque', 1)} / ${fmt(ib.minTorqueM, 'torque', 1)} ${uLbl('torque')}` : '—'],
    ['Peak Upstroke / Downstroke Torque', `${fmt(torqueResult.peakUpstrokeM, 'torque', 1)} / ${fmt(torqueResult.peakDownstrokeM, 'torque', 1)} ${uLbl('torque')}`],
    ['RMS Torque / Cyclic Load Factor (CLF)', `${fmt(torqueResult.rmsTorqueM, 'torque', 1)} ${uLbl('torque')} / CLF ${torqueResult.clf.toFixed(3)}`],
    [cbalKvTitle, cbalKvVal],
    ['Counterbalance Effect Peak / CBE90', `${fmt(torqueResult.cbeLbs, 'load', 0)} / ${fmt(torqueResult.cbe90ExistLb, 'load', 0)} ${uLbl('load')} (Bal: ${fmt(torqueResult.cbe90BalLb, 'load', 0)})`],
    ['Reducer Loading (Exist / In Bal)', `${torqueResult.reducerLoadingPct.toFixed(1)}% / ${ib ? ib.reducerLoadingPct.toFixed(1) : (torqueResult.gbLoadingOptPct?.toFixed(1) || '—')}% (${torqueResult.xdiagBalanceTier || torqueResult.balanceStatus})`],
    ['Min-Energy CBal (GSRoD)', torqueResult.minEnergyCBalK != null ? `${fmt(torqueResult.minEnergyCBalK, 'torque', 1)} ${uLbl('torque')} (Peak ~${fmt(torqueResult.minEnergyPeakTorqueM, 'torque', 1)})` : '—'],
    ['Motor Power (CLF / 0.81) & Speed Var.', `${(torqueResult.motorPowerHp || 0).toFixed(2)} HP · ${es.speedVariationPct.toFixed(2)}%`],
  ]);

  setField('cbal_targetM', torqueResult.effectiveCBalK, null, 1);
  runCBalOptimizerUI();

  // Rod Fatigue, Axial & SPM Sweep
  if ($('rodLoadingTableBody')) {
    $('rodLoadingTableBody').innerHTML = rodLoadingResult.details
      .map((d) => {
        const badge = d.loadingPct > 100 ? '<span class="badge badge-bad">OVER</span>' : (d.loadingPct > 90 ? '<span class="badge badge-warn">HIGH</span>' : '<span class="badge badge-ok">OK</span>');
        return `<tr>
          <td>#${d.taperIndex}</td>
          <td>${d.gradeName}</td>
          <td class="num">${fmt(d.mdTop, 'depth', 0)} &ndash; ${fmt(d.mdBottom, 'depth', 0)}</td>
          <td class="num">${fmt(d.diameter, 'smallLen', 3)}</td>
          <td class="num">${fmt(d.maxLoad, 'load', 0)}</td>
          <td class="num">${fmt(d.minLoad, 'load', 0)}</td>
          <td class="num">${fmt(d.smax, 'stress', 0)}</td>
          <td class="num">${fmt(d.smin, 'stress', 0)}</td>
          <td class="num">${fmt(d.sAllow, 'stress', 0)}</td>
          <td class="num"><strong>${d.loadingPct.toFixed(1)}%</strong></td>
          <td>${badge}</td>
        </tr>`;
      })
      .join('');
  }

  renderLineChart($('chartAxial'), $('tipAxial'), {
    title: 'Axial Load (True vs Effective) & Buckling Profile vs. Depth',
    xLabel: `Measured Depth (${uLbl('depth')})`,
    yLabel: `Axial Force (${uLbl('load')})`,
    seriesList: [
      { name: 'True Max Axial', color: '#38bdf8', pts: waveResult.axialProfile.map((a) => ({ x: fromEnglish(a.md, 'depth', currentUnitSys), y: fromEnglish(a.maxLoad, 'load', currentUnitSys) })) },
      { name: 'True Min Axial (Neutral=0)', color: '#f59e0b', pts: waveResult.axialProfile.map((a) => ({ x: fromEnglish(a.md, 'depth', currentUnitSys), y: fromEnglish(a.minLoad, 'load', currentUnitSys) })) },
      { name: 'Effective Min Axial', color: '#ef4444', dashed: true, pts: waveResult.axialProfile.map((a) => ({ x: fromEnglish(a.md, 'depth', currentUnitSys), y: fromEnglish(a.effMin, 'load', currentUnitSys) })) },
    ],
  });

  renderLineChart($('chartSpmSweep'), $('tipSpmSweep'), {
    title: 'SPM Sensitivity Sweep (API RP 11L: 2 - 14 SPM)',
    xLabel: 'Pumping Speed (SPM)',
    yLabel: `Fluid Rate (${uLbl('flow')}) & Rod Load %`,
    seriesList: [
      { name: `Displacement (${uLbl('flow')})`, color: '#22c55e', pts: spmSweep.map((r) => ({ x: r.spm, y: fromEnglish(r.pd, 'flow', currentUnitSys) })) },
      { name: 'Top Rod Loading (%)', color: '#f59e0b', dashed: true, pts: spmSweep.map((r) => ({ x: r.spm, y: r.rodPct })) },
    ],
  });

  // 3D Deviation & Rod Guides
  const traj = res.trajectory;
  renderLineChart($('chartWellboreProfile'), $('tipWellboreProfile'), {
    title: devAnalysis.isDeviated ? 'Wellbore Vertical Section (TVD vs Horizontal Departure)' : 'Vertical Wellbore Trajectory',
    xLabel: `Horizontal Closure (${uLbl('depth')})`,
    yLabel: `TVD (${uLbl('depth')})`,
    invertY: true,
    seriesList: [
      { name: 'Wellbore Path', color: '#38bdf8', width: 2.8, pts: traj.map((t) => ({ x: fromEnglish(t.closureDist, 'depth', currentUnitSys), y: fromEnglish(t.tvd, 'depth', currentUnitSys) })) },
    ],
  });

  const slPts = devAnalysis.stations.map((s) => ({ x: fromEnglish(s.mdMid, 'depth', currentUnitSys), y: fromEnglish(s.maxSidePerRod, 'load', currentUnitSys) }));
  renderLineChart($('chartSideLoad'), $('tipSideLoad'), {
    title: 'Side Load per Rod & Thresholds along MD',
    xLabel: `Measured Depth (${uLbl('depth')})`,
    yLabel: `Max Side Load / Rod (${uLbl('load')})`,
    seriesList: [
      { name: 'Side Load / Rod', color: '#a78bfa', pts: slPts.length > 0 ? slPts : [{ x: 0, y: 0 }, { x: fromEnglish(state.well.pumpDepth, 'depth', currentUnitSys), y: 0 }] },
    ],
    hLines: [
      { y: fromEnglish(state.rods.maxSideLoadMolded || 40, 'load', currentUnitSys), label: 'Molded Guide Limit', color: '#22c55e' },
      { y: fromEnglish(state.rods.maxSideLoadBase || 50, 'load', currentUnitSys), label: 'Bare Rod Limit', color: '#f59e0b' },
      { y: fromEnglish(state.rods.maxSideLoadWheeled || 200, 'load', currentUnitSys), label: 'Wheeled Limit', color: '#ef4444' },
    ],
  });

  const ds = devAnalysis.summary;
  renderKV('devSummaryKv', [
    ['Wellbore Classification', devAnalysis.isDeviated ? '3D Deviated Survey Active' : 'Vertical Well'],
    ['Max Inclination / Max DLS', `${ds.maxInc.toFixed(2)} deg / ${fmt(ds.maxDLS, 'dls', 2)} ${uLbl('dls')}`],
    ['Max Side Load per Rod', `${fmt(ds.maxSideLoadPerRod, 'load', 1)} ${uLbl('load')}`],
    ['Total Coulomb Drag Load', `${fmt(ds.maxDragLb, 'load', 0)} ${uLbl('load')}`],
    ['Recommended Molded / Wheeled Guides', `${ds.moldedCount} Molded / ${ds.wheeledCount} Wheeled`],
    ['Buckled Rod Footage', `${fmt(ds.buckledFootage, 'depth', 0)} ${uLbl('depth')}`],
  ]);

  if ($('guideTableBody')) {
    $('guideTableBody').innerHTML = devAnalysis.stations.slice(0, 120).map((s) => `
      <tr>
        <td class="num">${fmt(s.mdBottom, 'depth', 0)}</td>
        <td class="num">${fmt(s.tvd, 'depth', 0)}</td>
        <td class="num">${s.inc.toFixed(1)}</td>
        <td class="num">${fmt(s.dls, 'dls', 2)}</td>
        <td class="num">${fmt(s.maxSidePerRod, 'load', 1)}</td>
        <td class="num">${fmt(s.bucklingForce, 'load', 0)}</td>
        <td>${s.recType}</td>
        <td class="num">${s.guidesPerRod}</td>
      </tr>
    `).join('');
  }

  // API RP 11L Scorecard
  if (apiResult) {
    renderKV('apiFullKv', [
      ['Net Plunger Stroke (Sp)', `${fmt(apiResult.sp, 'smallLen', 2)} ${uLbl('smallLen')}`],
      ['Pump Displacement (PD)', `${fmt(apiResult.pd, 'flow', 1)} ${uLbl('flow')}`],
      ['PPRL / MPRL', `${fmt(apiResult.pprl, 'load', 0)} / ${fmt(apiResult.mprl, 'load', 0)} ${uLbl('load')}`],
      ['Peak Reducer Torque (PT)', `${fmt(apiResult.ptMInLbf, 'torque', 1)} ${uLbl('torque')}`],
      ['Counterbalance Effect (CBE)', `${fmt(apiResult.cbe, 'load', 0)} ${uLbl('load')}`],
      ['Polished Rod HP (PRHP)', `${fmt(apiResult.prhp, 'power', 2)} ${uLbl('power')}`],
      ['Brake HP (BHP) / Eff', `${fmt(apiResult.bhp, 'power', 2)} ${uLbl('power')} (${apiResult.effGb.toFixed(1)}%)`],
      ['Recommended NEMA D Motor', `${apiResult.nemaD_HP.toFixed(1)} HP`],
      ['Top Rod Stress Loading', `${apiResult.rodLoadingPct.toFixed(1)}%`],
      ['Fc / N/No / N/No\' / Fo/Sk', `${apiResult.Fc.toFixed(3)} / ${apiResult.N_No.toFixed(3)} / ${apiResult.N_Nop.toFixed(3)} / ${apiResult.Fo_Sk.toFixed(3)}`],
    ]);
  }

  runPvtAndCapacityUI();
  renderIprPanel(iprResult, ws.totalLiquidBPD);

  // Electrical Chart
  renderLineChart($('chartElectrical'), $('tipElectrical'), {
    title: `Motor Input Power & Current (${electricalResult.motorSpec.id})`,
    xLabel: 'Crank Angle (deg)',
    yLabel: 'Input kW & Motor Amps',
    xDomain: [0, 360],
    seriesList: [
      { name: 'Input Power (kW)', color: '#f59e0b', width: 2.3, pts: electricalResult.series.map((s) => ({ x: s.deg, y: s.kw })) },
      { name: 'Line Current (Amps)', color: '#38bdf8', pts: electricalResult.series.map((s) => ({ x: s.deg, y: s.amps })) },
    ],
  });
  renderKV('elecKv', [
    ['Motor Specification', `${electricalResult.motorSpec.id} (${es.minMotorRPM}–${es.maxMotorRPM} RPM)`],
    ['Input HP (Non-Detent / Detent)', `${fmt(es.inputHpNonDetent, 'power', 2)} / ${fmt(es.inputHpDetent, 'power', 2)} ${uLbl('power')}`],
    ['Prime Mover Output / Unit Loss', `${fmt(es.primeMoverOutputHP, 'power', 2)} / ${fmt(es.unitDriveTrainLossHP, 'power', 2)} ${uLbl('power')}`],
    ['Efficiency (Surf / Motor / Rod / Sys)', `${es.surfaceEquipEffPct.toFixed(0)}% / ${es.motorEffPct.toFixed(0)}% / ${ws.rodEfficiencyPct.toFixed(0)}% / ${es.overallSystemEffPct.toFixed(1)}%`],
    ['Avg Input kW / Peak kW / Regen', `${es.avgKw.toFixed(2)} / ${es.peakKw.toFixed(2)} / -${es.peakRegenKw.toFixed(2)} kW`],
    ['RMS / Peak Up / Peak Dn Amps', `${es.rmsAmps.toFixed(1)} / ${es.peakUpAmps.toFixed(1)} / ${es.peakDnAmps.toFixed(1)} A`],
    ['Avg / Max / Min Power Factor', `${es.avgPF.toFixed(3)} / ${es.maxPF.toFixed(3)} / ${es.minPF.toFixed(3)} (${es.kvarRequired.toFixed(1)} kVAR)`],
    ['Daily Energy / Monthly Bill / KVA', `${es.kwhPerDay.toFixed(0)} kWh/d / $${es.monthlyBillUSD.toFixed(2)}/mo / ${es.kva.toFixed(1)} KVA`],
    ['Motor Load % / VFD Req Hz', `${es.motorLoadPct.toFixed(1)}% / ${electricalResult.vfdReqHz.toFixed(1)} Hz`],
  ]);

  if ($('diag_csvInput') && !$('diag_csvInput').value.trim()) {
    $('diag_csvInput').value = waveResult.surfCard.map((p) => `${p.posIn.toFixed(2)}, ${p.load.toFixed(0)}`).join('\n');
    runGibbsDiagUI();
  }
}

function renderIprPanel(iprResult, pumpRateBpd) {
  if (!iprResult) return;
  renderLineChart($('chartIpr'), $('tipIpr'), {
    title: `Reservoir IPR (${iprResult.mode} Model · AOF = ${fmt(iprResult.aof, 'flow', 0)} ${uLbl('flow')})`,
    xLabel: `Total Liquid Flow Rate (${uLbl('flow')})`,
    yLabel: `Bottomhole Flowing Pressure Pwf (${uLbl('pressure')})`,
    seriesList: [
      { name: 'IPR Curve', color: '#22c55e', width: 2.5, pts: iprResult.curve.map((p) => ({ x: fromEnglish(p.q, 'flow', currentUnitSys), y: fromEnglish(p.pwf, 'pressure', currentUnitSys) })) },
    ],
    vLines: [
      { x: fromEnglish(pumpRateBpd || 250, 'flow', currentUnitSys), label: `Pump (${fmt(pumpRateBpd || 250, 'flow', 0)})`, color: '#38bdf8' },
    ],
    markers: [
      { x: fromEnglish(iprResult.operatingRate, 'flow', currentUnitSys), y: fromEnglish(iprResult.operatingPwf, 'pressure', currentUnitSys), label: `Op Pwf: ${fmt(iprResult.operatingPwf, 'pressure', 0)}`, color: '#f59e0b' },
    ],
  });
  renderKV('iprOutputKv', [
    ['AOF (Max Reservoir Rate)', `${fmt(iprResult.aof, 'flow', 1)} ${uLbl('flow')}`],
    ['Productivity Index (PI)', `${(fromEnglish(iprResult.pi, 'flow', currentUnitSys) / Math.max(0.01, fromEnglish(1, 'pressure', currentUnitSys))).toFixed(3)} ${uLbl('flow')}/${uLbl('pressure')}`],
    ['Operating Pwf @ Pump Rate', `${fmt(iprResult.operatingPwf, 'pressure', 1)} ${uLbl('pressure')}`],
    ['Operating PIP @ Pump Depth', `${fmt(iprResult.operatingPip, 'pressure', 1)} ${uLbl('pressure')}`],
  ]);
}

/* ============================================================================
 * CBal Optimizer UI (Exact GRoD_V02 Section 3 Step 4 Formulas)
 * ============================================================================ */
function runCBalOptimizerUI() {
  const CB = window.SuiteCBal;
  const kvEl = $('cbalOutputKv');
  if (!CB) {
    lastCBalOut = null;
    if ($('cbalSlots') && !$('cbalSlots').children.length) renderCbalSlots();
    if (kvEl) {
      renderKV('cbalOutputKv', [['Shared Database', '<span style="color:var(--amber)">Load db/suite-db.js + db/cbal-model.js</span>']]);
    }
    return;
  }
  const crank = CB.crankInfo($('cbal_crankId')?.value);
  if (!crank) {
    lastCBalOut = null;
    return;
  }
  const masters = getCbalMastersForCrank(crank.cid);
  normalizeCbalSlots(masters);
  const slots = ensureCbalSlots().map((s) => ({ masterId: s.masterId, auxId: s.auxId, move: s.move }));
  const ev = CB.evaluate(crank.cid, slots);
  const rawTarget = parseFloat($('cbal_targetM')?.value);
  const targetMVal = Number.isFinite(rawTarget) ? Math.abs(rawTarget) : ev.existingM / 1000;
  const targetMInLb = targetMVal * 1000;
  const solved = CB.solve(crank.cid, slots, targetMInLb);

  // Achievable range with any pinned slots held at their fixed move.
  let rangeMin = solved.crankEffect;
  let rangeMax = solved.crankEffect;
  for (const r of solved.rows) {
    if (r.pinned) {
      rangeMin += r.moment;
      rangeMax += r.moment;
    } else {
      rangeMin += r.momentAtMax;
      rangeMax += r.momentAtZero;
    }
  }
  const feasible = !!solved.feasible && targetMInLb >= rangeMin - 0.5 && targetMInLb <= rangeMax + 0.5;
  const balancedOutputM = solved.existingM;

  lastCBalOut = {
    crank,
    existingM: ev.existingM,
    existingMomentM: ev.existingM / 1000,
    balancedOutputM,
    minMomentM: rangeMin / 1000,
    maxMomentM: rangeMax / 1000,
    targetMomentM: targetMInLb / 1000,
    feasible,
    slots: solved.rows.map((r) => ({
      masterId: r.masterId,
      auxId: r.auxId,
      master: r.master,
      aux: r.aux,
      pinned: r.pinned,
      move: r.move,
      moment: r.moment,
      momentAtZero: r.momentAtZero,
      momentAtMax: r.momentAtMax,
      masterArm: r.masterArm,
      auxArm: r.auxArm,
      maxMove: r.maxMove,
    })),
  };

  const fmtWt = (w) => (w == null ? '?' : Number(w).toLocaleString());
  const fmtLb = (n) => Math.round(Number(n) || 0).toLocaleString();

  const tableRows = solved.rows.map((r, i) => {
    const m = r.master && !r.master.isNone ? r.master : null;
    const a = r.aux && !r.aux.isNone ? r.aux : null;
    const infoEl = $(`cbal_m_info${i}`);
    if (infoEl) {
      infoEl.innerHTML = m
        ? `<strong>${escHtml(m.id)}</strong> - ${fmtWt(m.weight)} lb - DCG ${m.dcg}" - max move ${r.maxMove}"${a ? ` - aux <strong>${escHtml(a.id)}</strong> ${fmtWt(a.weight)} lb @ DCG ${a.dcg}"` : ''}`
        : '<span style="color:var(--text-muted)">No master weight selected</span>';
    }
    if (!m) {
      return `<tr><td><strong style="color:${CBAL_SLOT_COLORS[i]}">Slot ${i + 1}</strong></td><td colspan="5" style="color:var(--text-muted)">None</td></tr>`;
    }
    const inputTxt = r.pinned
      ? `${Number(r.move).toFixed(2)} in <span style="color:var(--text-muted);font-size:10px;">(fixed)</span>`
      : '<span style="color:var(--text-muted)">Auto</span>';
    return `<tr>
      <td><strong style="color:${CBAL_SLOT_COLORS[i]}">Slot ${i + 1}</strong></td>
      <td>${escHtml(m.id)} (${fmtWt(m.weight)} lb)</td>
      <td>${a ? `${escHtml(a.id)} (${fmtWt(a.weight)} lb)` : '<span style="color:var(--text-muted)">None</span>'}</td>
      <td class="num">${inputTxt}</td>
      <td class="num"><strong>${Number(r.move).toFixed(2)} in</strong></td>
      <td class="num">${fmtLb(r.moment)}</td>
    </tr>`;
  }).join('');
  if ($('cbalMoveBody')) {
    $('cbalMoveBody').innerHTML = tableRows || '<tr><td colspan="6" style="color:var(--text-muted)">Select master weights to configure counterbalance slots.</td></tr>';
  }

  if ($('chartCbalGraphic')) {
    const maxArm = Math.max(1, ...masters.map((m) => Number(m.dcg) || 0), ...solved.rows.map((r) => Number(r.master?.dcg) || 0));
    const x0 = 42, x1 = 300, laneTop = 34, laneH = 28;
    const height = 46 + 4 * laneH;
    const lanes = solved.rows.map((r, i) => {
      const y = laneTop + i * laneH;
      const m = r.master && !r.master.isNone ? r.master : null;
      const a = r.aux && !r.aux.isNone ? r.aux : null;
      if (!m) {
        return `<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="var(--border)" stroke-width="1" stroke-dasharray="3 3"/>
          <text x="${x0 + 6}" y="${y - 5}" fill="var(--text-muted)" font-size="8.5">S${i + 1}: None</text>`;
      }
      const armX = x0 + (Math.max(0, Math.min(maxArm, Number(r.masterArm) || 0)) / maxArm) * (x1 - x0);
      const bw = 46, bh = 18;
      const bx = Math.max(x0 + 2, Math.min(x1 - bw, armX - bw / 2));
      const color = CBAL_SLOT_COLORS[i];
      const auxX = x0 + (Math.max(0, Math.min(maxArm, Number(r.auxArm) || 0)) / maxArm) * (x1 - x0);
      const auxMark = a
        ? `<circle cx="${auxX.toFixed(1)}" cy="${y}" r="4" fill="${color}" stroke="var(--bg-card)" stroke-width="1.2"/>`
        : '';
      const fullId = String(m.id || '');
      const shortId = fullId.length > 9 ? fullId.slice(0, 8) + '.' : fullId;
      return `<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="var(--border)" stroke-width="2"/>
        <rect x="${bx.toFixed(1)}" y="${(y - bh / 2).toFixed(1)}" width="${bw}" height="${bh}" rx="4" fill="${color}" opacity="0.9"/>
        <text x="${(bx + bw / 2).toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="middle" fill="#0f172a" font-size="8" font-weight="800">${escHtml(shortId)}</text>
        ${auxMark}
        <text x="${x1 + 5}" y="${y + 3}" fill="var(--text-muted)" font-size="7.5">S${i + 1} ${Number(r.move).toFixed(1)}"</text>`;
    }).join('');
    $('chartCbalGraphic').innerHTML = `
      <svg viewBox="0 0 350 ${height}" aria-label="Crank Counterweight Geometry">
        <circle cx="22" cy="${laneTop + 1.5 * laneH}" r="12" fill="var(--bg-elev)" stroke="var(--accent)" stroke-width="2"/>
        <text x="22" y="${laneTop + 1.5 * laneH + 3}" text-anchor="middle" fill="var(--text)" font-size="7" font-weight="700">Shaft</text>
        <line x1="${x0}" y1="${laneTop - 10}" x2="${x0}" y2="${laneTop + 4 * laneH - 14}" stroke="var(--accent)" stroke-width="2"/>
        <text x="8" y="14" fill="var(--chart-label)" font-size="8.5">Crank: ${escHtml(crank.id)} | bare moment ${fmtLb(crank.moment)} in-lbf | move 0 = outermost</text>
        ${lanes}
        <text x="8" y="${height - 5}" fill="var(--green)" font-size="9" font-weight="700">Resulting: ${fmtLb(balancedOutputM)} in-lbs (${(balancedOutputM / 1000).toFixed(1)} M) | Target: ${fmtLb(targetMInLb)} in-lbs</text>
      </svg>`;
  }

  if (kvEl) {
    renderKV('cbalOutputKv', [
      ['Crank', `${escHtml(crank.id)} - bare moment ${fmtLb(crank.moment)} in-lbf`],
      ['Existing Moment', `${fmtLb(ev.existingM)} in-lbs (${(ev.existingM / 1000).toFixed(1)} M)`],
      ['Balanced Target Moment', `${fmtLb(targetMInLb)} in-lbs (${(targetMInLb / 1000).toFixed(1)} M)`],
      ['Min-Energy Target (GSRoD)', lastResult?.torqueResult?.minEnergyCBalK != null ? `${lastResult.torqueResult.minEnergyCBalK.toFixed(1)} M in-lbs` : 'Run simulation to compute'],
      ['Resulting Moment (Solved)', `${fmtLb(balancedOutputM)} in-lbs (${(balancedOutputM / 1000).toFixed(1)} M)`],
      ['Achievable Min / Max', `${fmtLb(rangeMin)} / ${fmtLb(rangeMax)} in-lbs`],
      ['Target Feasibility', feasible ? '<span style="color:var(--green)">Feasible</span>' : '<span style="color:var(--amber)">Out of Achievable Range</span>'],
    ]);
  }
}

async function runPvtAndCapacityUI() {
  const api = parseFloat($('pvt_api')?.value) || 35;
  const gasSG = parseFloat($('pvt_gasSG')?.value) || 0.7;
  const tempF = toEnglish(parseFloat($('pvt_temp')?.value) || 140, 'temp', currentUnitSys);
  const gor = toEnglish(parseFloat($('pvt_gor')?.value) || 350, 'gor', currentUnitSys);
  const sepP = toEnglish(parseFloat($('pvt_sepP')?.value) || 40, 'pressure', currentUnitSys);
  const knownPb = toEnglish(parseFloat($('pvt_pb')?.value) || 0, 'pressure', currentUnitSys);

  const flDepth = toEnglish(parseFloat($('pip_fl')?.value) || 4200, 'depth', currentUnitSys);
  const chp = toEnglish(parseFloat($('pip_chp')?.value) || 0, 'pressure', currentUnitSys);
  const wsg = parseFloat($('pip_wsg')?.value) || 1.02;
  const pipApi = parseFloat($('pip_api')?.value) || api;
  const pipWc = parseFloat($('pip_wc')?.value) || 0;

  const wp = await calculateWellboreFluidPressures({
    oilAPI: pipApi,
    waterCutPct: pipWc,
    waterSG: wsg,
    pumpDepth: state.well.pumpDepth,
    fluidLevelFromSurf: flDepth,
    casingPressure: chp,
  });

  const pvt = await calculateFluidProperties({
    oilAPI: api, gasSG, tempF, sepPressure: sepP, producingGOR: gor, pip: state.well.pumpIntakePressure, knownPb,
  });

  const parsePair = (txt, d1, d2) => {
    const m = String(txt || '').split('/');
    return [parseFloat(m[0]) || d1, parseFloat(m[1]) || d2];
  };
  const [fStart, tStart] = parsePair($('cap_start')?.value, 95, 20);
  const [fDown, tDown] = parsePair($('cap_down')?.value, 70, 80);

  const bpdTot = lastResult?.waveResult?.summary?.totalLiquidBPD || 250;
  const wcF = (state.well.waterCut || 0) / 100;
  const cap = await calculatePumpCapacityAndEfficiency({
    oilRateBPD: bpdTot * (1 - wcF),
    waterRateBPD: bpdTot * wcF,
    oilAPI: api, gasSG, producingGOR: gor, pumpTempF: tempF,
    viscosityCp: parseFloat($('cap_mu')?.value) || 4.5,
    pip: state.well.pumpIntakePressure,
    tubingPressure: state.well.tubingPressure,
    tubingGradient: wp.tubingGradient,
    pumpDepth: state.well.pumpDepth,
    pumpDiameter: state.pump.diameter,
    plungerClearanceIn: parseFloat($('cap_clr')?.value) || 0.003,
    plungerLengthFt: parseFloat($('cap_plen')?.value) || 4,
    gasVentingEffPct: parseFloat($('cap_vent')?.value) || 50,
    actualPumpDisplacementBPD: lastResult?.waveResult?.summary?.grossCapacityBPD || 300,
    runtimeHours: state.motor.runtimeHours || 24,
    fillStartupPct: fStart, timeStartupPct: tStart, fillPumpdownPct: fDown, timePumpdownPct: tDown,
  });

  window.__lastCapOut = cap;
  window.__lastPipOut = wp;

  renderKV('pvtOutputKv', [
    ['Oil SG / Corrected Gas SG', `${pvt.oilSG.toFixed(4)} / ${pvt.gammaGs.toFixed(4)}`],
    ['Bubble Point (Pb)', `${fmt(pvt.bubblePointPsi, 'pressure', 1)} ${uLbl('pressure')}`],
    ['Solution GOR @ Pb / @ PIP', `${fmt(pvt.solutionGORAtPb, 'gor', 1)} / ${fmt(pvt.rsAtPip, 'gor', 1)} ${uLbl('gor')}`],
    ['Oil FVF Bob / Bo(PIP)', `${pvt.bob.toFixed(4)} / ${pvt.boAtPip.toFixed(4)} bbl/STB`],
    ['Redlich-Kwong Gas Z(PIP)', pvt.zPip.toFixed(4)],
    ['Gas FVF Bg', `${pvt.bg.toFixed(5)} ft3/SCF`],
  ]);

  renderKV('pipOutputKv', [
    ['Mixture Tubing Gradient', `${fmt(wp.tubingGradient, 'gradient', 4)} ${uLbl('gradient')}`],
    ['Submergence above Pump', `${fmt(wp.submergence, 'depth', 0)} ${uLbl('depth')}`],
    ['Gas-Col Casing Factor', wp.gasColFactor.toFixed(4)],
    ['Calculated PIP from Fluid Level', `${fmt(wp.pipFromFluidLevel, 'pressure', 1)} ${uLbl('pressure')}`],
  ]);

  renderKV('capOutputKv', [
    ['Plunger Slippage Loss', `${fmt(cap.slippageBPD, 'flow', 2)} ${uLbl('flow')}`],
    ['Free Gas Volume @ Pump Intake', `${fmt(cap.freeGasBPD, 'flow', 2)} ${uLbl('flow')}`],
    ['Required Pump Capacity', `${fmt(cap.requiredPumpCapacityBPD, 'flow', 1)} ${uLbl('flow')}`],
    ['Apparent Capacity Efficiency', `${cap.apparentEffPct.toFixed(1)}%`],
    ['Time-Weighted Avg Fillage', `${cap.avgFillagePct.toFixed(1)}%`],
    ['Volumetric Pump Efficiency', `${cap.pumpEffPct.toFixed(1)}%`],
  ]);

  if ($('chartCapGraphic')) {
    renderLineChart($('chartCapGraphic'), null, {
      title: 'Pump Efficiency Breakdown (%)',
      xLabel: 'Metric Index (1=Fillage, 2=Volumetric, 3=Apparent)',
      yLabel: 'Efficiency (%)',
      seriesList: [
        { name: 'Efficiency %', color: '#22c55e', pts: [{ x: 1, y: cap.avgFillagePct }, { x: 2, y: cap.pumpEffPct }, { x: 3, y: cap.apparentEffPct }] },
      ],
    });
  }
}

async function runGradDrawerUI() {
  const api = parseFloat($('grad_api')?.value) || 35;
  const wc = parseFloat($('grad_wc')?.value) || 0;
  const wsg = parseFloat($('grad_wsg')?.value) || 1.02;
  const wp = await calculateWellboreFluidPressures({
    oilAPI: api, waterCutPct: wc, waterSG: wsg,
    pumpDepth: state.well.pumpDepth, fluidLevelFromSurf: state.well.trueFluidDepth || 4000, casingPressure: state.well.casingPressure || 0,
  });
  window.__lastGradOut = wp;
  renderKV('gradOutputKv', [
    ['Oil Specific Gravity', `${wp.oilSG.toFixed(4)}`],
    ['Mixture Specific Gravity', `${wp.mixSG.toFixed(4)}`],
    ['Derived Tubing Gradient', `<strong>${fmt(wp.tubingGradient, 'gradient', 4)} ${uLbl('gradient')}</strong>`],
  ]);
}

/* ============================================================================
 * Dyno File Parser (.dyn, .dat, .tfr, .dns, .dynx, .xddx, .xdg, CSV) & Inverse Gibbs
 * ============================================================================ */
function parseDynoFileText(input, filename = '') {
  return parseDynamometerFile
    ? parseDynamometerFile(input, filename)
    : { format: 'csv', pts: parseDynoCsv(String(input || '')), spm: null };
}

function buildValveEventMarkers(events, convFn) {
  if (!events) return [];
  const tvc = convFn(events.tvc);
  const svo = convFn(events.svo);
  const svc = convFn(events.svc);
  const tvo = convFn(events.tvo);
  const strokeSpan = Math.max(1e-3, Math.abs(svc.x - tvc.x));
  const tvoNearSvc = Math.abs(svc.x - tvo.x) < 0.14 * strokeSpan;
  const ptTip = (name, raw) => `${name} — Pos: ${fmt(raw.posIn, 'smallLen', 1)} ${uLbl('smallLen')}, Load: ${fmt(raw.load, 'load', 0)} ${uLbl('load')}`;
  return [
    { x: tvc.x, y: tvc.y, label: 'TVC', color: '#38bdf8', dx: 18, dy: 18, tooltip: ptTip('TVC (Traveling Valve Close)', events.tvc) },
    { x: svo.x, y: svo.y, label: 'SVO', color: '#22c55e', dx: 16, dy: -16, tooltip: ptTip('SVO (Standing Valve Open)', events.svo) },
    { x: svc.x, y: svc.y, label: 'SVC', color: '#a78bfa', dx: -16, dy: -16, tooltip: ptTip('SVC (Standing Valve Close)', events.svc) },
    { x: tvo.x, y: tvo.y, label: 'TVO', color: '#f43f5e', dx: tvoNearSvc ? -20 : -14, dy: tvoNearSvc ? 20 : -18, tooltip: ptTip('TVO (Traveling Valve Open)', events.tvo) },
  ];
}

async function runGibbsDiagUI() {
  readFormToState();
  const rawText = $('diag_csvInput')?.value || '';
  const parsed = parseDynoFileText(rawText);
  const pts = parsed.pts || [];
  if (parsed.format && parsed.format !== 'csv' && pts.length >= 8 && $('diag_csvInput')) {
    $('diag_csvInput').value = pts.map((p) => `${p.pos.toFixed(4)}, ${p.load.toFixed(2)}`).join('\n');
    if (parsed.spm) lastLoadedSurfCardSpm = parsed.spm;
    lastLoadedSurfCardMeta = {
      format: parsed.format,
      wellName: parsed.wellName || '',
      collector: parsed.collector || '',
      dynoDate: parsed.dynoDate || '',
      stroke: parsed.stroke || null,
      spm: parsed.spm || null,
      pointCount: parsed.pointCount || pts.length,
    };
  }
  const btnRunDiag = $('btnRunDiagSim');
  if (pts.length < 8) {
    if (btnRunDiag) btnRunDiag.style.display = 'none';
    renderKV('gibbsKv', [['Input Status', '<span style="color:var(--amber)">Enter or upload a .dyn, .dat, .tfr, .dns, .dynx, .xdg, .xddx, or CSV file with at least 8 (Position_in, Load_lbf) rows.</span>']]);
    if ($('gibbsExpertBox')) $('gibbsExpertBox').innerHTML = '';
    return;
  }
  if (btnRunDiag) btnRunDiag.style.display = 'inline-flex';
  const activeTapers = (state.rods.tapers && state.rods.tapers.length > 0)
    ? state.rods.tapers
    : (lastResult ? lastResult.effectiveCase.rods.tapers : []);

  const spmForGibbs = parsed.spm || lastLoadedSurfCardSpm || state.pump.spm || 8;
  const res = await performGibbsDownholeDiagnostic({
    surfaceCard: pts,
    spm: spmForGibbs,
    tapers: activeTapers,
    upDamping: state.damping.upstrokeDamping,
    downDamping: state.damping.downstrokeDamping,
    tubingGradient: state.well.tubingGradient,
    stuffingBoxFriction: state.pump.stuffingBoxFriction || 0,
    pumpDepth: state.well.pumpDepth,
    pumpDiameter: state.pump.diameter || 0,
    tubingSizeKey: state.well.tubingSizeKey || 3,
    tubingAnchorDepth: state.well.tubingAnchorDepth || 0,
    tubingPressure: state.well.tubingPressure || 50,
    casingPressure: state.well.casingPressure || 0,
    oilAPI: state.well.oilGravityAPI || 35,
    runtimeHours: state.motor?.runtimeHours || 24,
    predictedGrossPumpStrokeIn: lastResult?.waveResult?.summary?.grossPumpStrokeIn || 0,
    predictedPRHP: lastResult?.waveResult?.summary?.prhp || 0,
    isDeviated: (state.survey || []).length > 2,
  });

  const conv = (p) => ({ x: fromEnglish(p.posIn, 'smallLen', currentUnitSys), y: fromEnglish(p.load, 'load', currentUnitSys) });
  const boxGuides = res.lines ? [
    { x: fromEnglish(res.lines.V1, 'smallLen', currentUnitSys), label: 'V1', color: '#a78bfa' },
    { x: fromEnglish(res.lines.V2, 'smallLen', currentUnitSys), label: 'V2', color: '#f43f5e' },
    { y: fromEnglish(res.lines.H3, 'load', currentUnitSys), label: `H3 (${fmt(res.lines.H3, 'load', 0)})`, color: '#f59e0b' },
    { y: fromEnglish(res.lines.H4, 'load', currentUnitSys), label: `H4 (${fmt(res.lines.H4, 'load', 0)})`, color: '#94a3b8' },
  ] : [];
  const diagSeries = [
    { name: 'Measured Surface Card', color: '#38bdf8', pts: res.surfaceResampled.map(conv), width: 2 },
    { name: 'Diagnostic Downhole Card', color: '#22c55e', fill: 'rgba(34, 197, 94, 0.12)', pts: res.pumpCard.map(conv), width: 2.5 },
  ];
  if (res.pumpCardUnstretched && res.pumpCardUnstretched.length > 8) {
    diagSeries.push({ name: 'De-Stretched Pump Card', color: '#c084fc', pts: res.pumpCardUnstretched.map(conv), width: 1.5, dashed: true });
  }
  const diagValveEvents = res.valveEvents || detectPumpValveEvents(res.pumpCard, res.lines?.H3, res.lines?.H4);
  renderDynoCard($('chartGibbsDiag'), $('tipGibbsDiag'), {
    title: 'Inverse Gibbs Fourier Diagnostic Card (GSRoD V1/V2/H3/H4)',
    xLabel: `Position (${uLbl('smallLen')})`,
    yLabel: `Load (${uLbl('load')})`,
    seriesList: diagSeries,
    guides: boxGuides,
    markers: buildValveEventMarkers(diagValveEvents, conv),
  });

  const cardMetaStr = lastLoadedSurfCardMeta
    ? [lastLoadedSurfCardMeta.format?.toUpperCase(), lastLoadedSurfCardMeta.collector, lastLoadedSurfCardMeta.wellName, lastLoadedSurfCardMeta.dynoDate, `${pts.length} pts`, lastLoadedSurfCardMeta.spm ? `${lastLoadedSurfCardMeta.spm.toFixed(2)} SPM` : null].filter(Boolean).join(' · ')
    : `Manual / Predicted (${pts.length} pts @ ${spmForGibbs.toFixed(2)} SPM)`;

  const fmtValvePt = (pt) => pt ? `${fmt(pt.posIn, 'smallLen', 1)} ${uLbl('smallLen')}, ${fmt(pt.load, 'load', 0)} ${uLbl('load')}` : '—';
  renderKV('gibbsKv', [
    ['Loaded Card Source', cardMetaStr],
    ['Automated Diagnosis', `<strong>${res.summary.diagnosis}</strong>`],
    ['Active Diagnosis Flags', (res.summary.diagnosisFlags && res.summary.diagnosisFlags.length > 0) ? res.summary.diagnosisFlags.join(', ') : 'Normal Operation'],
    ['Valve Events (TVC / SVO)', diagValveEvents ? `<span style="color:#38bdf8;font-weight:700;">TVC</span> ${fmtValvePt(diagValveEvents.tvc)} &nbsp;|&nbsp; <span style="color:#22c55e;font-weight:700;">SVO</span> ${fmtValvePt(diagValveEvents.svo)}` : '—'],
    ['Valve Events (SVC / TVO)', diagValveEvents ? `<span style="color:#a78bfa;font-weight:700;">SVC</span> ${fmtValvePt(diagValveEvents.svc)} &nbsp;|&nbsp; <span style="color:#f43f5e;font-weight:700;">TVO</span> ${fmtValvePt(diagValveEvents.tvo)}` : '—'],
    ['Surface Roughness Index', res.summary.cardRoughness != null ? res.summary.cardRoughness.toFixed(3) : '—'],
    ['Surface Stroke / Gross Pump Stroke', `${fmt(res.summary.surfaceStrokeIn, 'smallLen', 1)} / ${fmt(res.summary.grossPumpStrokeIn, 'smallLen', 1)} ${uLbl('smallLen')}`],
    ['Net Pump Stroke (V2 - V1) / Fillage', `${fmt(res.summary.netPumpStrokeIn, 'smallLen', 1)} ${uLbl('smallLen')} (${res.summary.apparentFillagePct.toFixed(1)}%)`],
    ['XD Net Production / Est. PIP (psia)', `${res.summary.xdNetProductionBPD > 0 ? fmt(res.summary.xdNetProductionBPD, 'flow', 0) + ' ' + uLbl('flow') : '—'} / ${res.summary.xdPipFromLinesPsia != null ? fmt(res.summary.xdPipFromLinesPsia, 'pressure', 0) + ' psia' : '—'}`],
    ['Actual Surface PPRL / MPRL', `${fmt(res.summary.pprl, 'load', 0)} / ${fmt(res.summary.mprl, 'load', 0)} ${uLbl('load')}`],
    ['Fluid Load (H3 - H4) / Tubing Stretch', `${fmt(res.summary.fluidLoad, 'load', 0)} ${uLbl('load')} / ${fmt(res.summary.theoTubStretchIn, 'smallLen', 2)} ${uLbl('smallLen')}`],
    ['Diagnostic Pump Max / Min Load', `${fmt(res.summary.pumpMaxLoad, 'load', 0)} / ${fmt(res.summary.pumpMinLoad, 'load', 0)} ${uLbl('load')}`],
  ]);

  if ($('gibbsExpertBox')) {
    const msgs = res.summary.expertMessages || [];
    $('gibbsExpertBox').innerHTML = msgs.length === 0 ? '' : `
      <div style="display:flex;flex-direction:column;gap:5px;">
        <div style="font-size:11.5px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.04em;">GSRoD Expert System Advisories (Mask: 0x${((res.summary.diagnosisMask || 0) >>> 0).toString(16)})</div>
        ${msgs.map((m) => {
          const col = m.level === 'bad' ? '#ef4444' : (m.level === 'warn' ? '#f59e0b' : (m.level === 'ok' ? '#22c55e' : '#38bdf8'));
          return `<div style="font-size:12px;padding:6px 10px;border-left:3px solid ${col};background:var(--bg-elev);border-radius:4px;"><b>[${m.code}]</b> ${m.msg}</div>`;
        }).join('')}
      </div>
    `;
  }
}

async function runDiagnosticSimulation(transitionToResults = true) {
  const badge = $('simTimestampBadge');
  const parsed = parseDynoFileText($('diag_csvInput')?.value || '');
  if (parsed.pts.length < 8) {
    renderKV('gibbsKv', [['Input Status', '<span style="color:var(--amber)">Load a .dat, .dyn, or CSV surface card (at least 8 points) first.</span>']]);
    return;
  }
  const spmUse = parsed.spm || lastLoadedSurfCardSpm || null;
  if (spmUse && $('in_spm') && !String($('in_spm').value || '').trim()) {
    $('in_spm').value = spmUse;
  }
  let minP = Infinity, maxP = -Infinity;
  for (const pt of parsed.pts) {
    if (pt.pos < minP) minP = pt.pos;
    if (pt.pos > maxP) maxP = pt.pos;
  }
  const measStroke = Math.max(10, maxP - minP);
  if ($('in_stroke') && !String($('in_stroke').value || '').trim()) {
    setField('in_stroke', measStroke, 'smallLen', 1);
  }
  if (!validateRequiredFields()) {
    GRoD.Wizard?.closeAllDrawers();
    return;
  }
  try {
    const t0 = performance.now();
    readFormToState();
    const res = await runDiagnosticGRoDAnalysis(state, parsed.pts, spmUse);
    renderAllResults(res);
    const dtMs = (performance.now() - t0).toFixed(1);
    if (badge) {
      badge.className = 'badge badge-ok';
      badge.textContent = `Diagnostic Solved ${dtMs} ms (${new Date().toLocaleTimeString()})`;
    }
    GRoD.Wizard?.closeAllDrawers();
    if (transitionToResults) {
      GRoD.Wizard?.showStage('results');
    }
  } catch (err) {
    console.error('GRoD_V02 diagnostic simulation error:', err);
    if (badge) {
      badge.className = 'badge badge-bad';
      badge.textContent = `Error: ${err.message || err}`;
    }
  }
}

async function loadPredictedSurfaceCardIntoDiag() {
  lastLoadedSurfCardSpm = null;
  lastLoadedSurfCardMeta = null;
  if (!lastResult) {
    readFormToState();
    lastResult = await runFullGRoDAnalysis(state);
  }
  if (!lastResult) return;
  $('diag_csvInput').value = lastResult.waveResult.surfCard
    .map((p) => `${p.posIn.toFixed(2)}, ${p.load.toFixed(0)}`)
    .join('\n');
  runGibbsDiagUI();
}

function renderCaseComparison() {
  const tbody = $('caseCompareBody');
  if (!tbody) return;
  tbody.innerHTML = pinnedCases.map((c) => `
    <tr>
      <td><strong>${c.label}</strong></td>
      <td>${c.unitId} / ${fmt(c.strokeIn, 'smallLen', 0)} / ${c.spm}</td>
      <td class="num">${fmt(c.pprl, 'load', 0)}</td>
      <td class="num">${fmt(c.mprl, 'load', 0)}</td>
      <td class="num">${fmt(c.netBpd, 'flow', 0)}</td>
      <td class="num">${fmt(c.peakTorqueM, 'torque', 1)}</td>
      <td class="num">${c.redPct.toFixed(1)}%</td>
      <td class="num">${c.rodMaxPct.toFixed(1)}%</td>
      <td class="num">$${c.monthlyUSD.toFixed(0)}</td>
    </tr>
  `).join('');

  const colors = ['#38bdf8', '#f59e0b', '#22c55e', '#a78bfa', '#ef4444'];
  const conv = (pt) => ({ x: fromEnglish(pt.posIn, 'smallLen', currentUnitSys), y: fromEnglish(pt.load, 'load', currentUnitSys) });
  if (pinnedCases.length > 0) {
    renderDynoCard($('chartCaseCompare'), $('tipCaseCompare'), {
      title: 'Overlaid Surface Dynamometer Cards',
      xLabel: `Position (${uLbl('smallLen')})`,
      yLabel: `Load (${uLbl('load')})`,
      seriesList: pinnedCases.map((c, idx) => ({
        name: c.label, color: colors[idx % colors.length], pts: c.surfCard.map(conv), width: 2.2,
      })),
    });
  }
}

/* ============================================================================
 * 5-Tab Equipment Catalog Admin Drawer
 * ============================================================================ */
let admCat = 'units';
let admSelectedId = null;

function openCatalogAdminOn(catKey = 'units', newBlank = false) {
  admCat = catKey;
  admSelectedId = null;
  document.querySelectorAll('#admTabBar button').forEach((b) => {
    b.classList.toggle('btn-primary', b.dataset.admCat === admCat);
  });
  renderAdminList();
  renderAdminForm(newBlank ? null : CatalogAdmin.getList(admCat)[0]);
  GRoD.Wizard?.openDrawer('drawerCatalogAdmin');
}

function renderAdminList() {
  const tbody = $('admListBody');
  if (!tbody) return;
  const q = ($('admSearch')?.value || '').trim().toLowerCase();
  const list = CatalogAdmin.getList(admCat).filter((it) => {
    if (!q) return true;
    return String(it.id).toLowerCase().includes(q) || String(it.name || it.label || '').toLowerCase().includes(q);
  });
  tbody.innerHTML = list.map((it) => {
    const label = it.name || it.label || it.id;
    let spec = '';
    if (admCat === 'units') spec = `${it.reducerRating}M / ${(it.structureRating / 1000).toFixed(0)}k / ${it.stroke}"`;
    else if (admCat === 'cranks') spec = `${it.crankMomentM}M / L=${it.crankLengthIn}"`;
    else if (admCat === 'counterweights') spec = `${it.weightLb} lb / Arm ${it.armLength}"`;
    else if (admCat === 'rodGrades') spec = `${(it.mts / 1000).toFixed(0)}k psi · ${it.rule}`;
    else if (admCat === 'motors') spec = `${it.hp} HP · ${it.hz}Hz · ${it.volts}V`;
    const tag = it.isCustom ? ' <span class="badge badge-step">Custom</span>' : (it.isCustomOverride ? ' <span class="badge badge-warn">Edited</span>' : '');
    return `<tr data-id="${it.id}" style="cursor:pointer;"><td><strong>${it.id}</strong>${tag}<br/><span style="font-size:10.5px;color:var(--text-muted)">${label}</span></td><td>${spec}</td><td><button type="button" class="btn btn-sm adm-pick">Edit</button></td></tr>`;
  }).join('');
}

function admField(id, lbl, val, type = 'text', step = 'any') {
  return `<div class="field"><label for="adm_f_${id}">${lbl}</label><input type="${type}" step="${step}" id="adm_f_${id}" value="${val ?? ''}" /></div>`;
}

function renderAdminForm(item) {
  const body = $('admFormBody');
  if (!body) return;
  const isNew = !item;
  admSelectedId = item ? item.id : null;
  if ($('admFormTitle')) $('admFormTitle').textContent = isNew ? `Add New (${admCat})` : `Edit ${item.id}`;
  if ($('admStatusMsg')) $('admStatusMsg').textContent = '';

  if (admCat === 'units') {
    const u = item || { id: '', name: '', unitType: 1, crankId: '94110B', reducerRating: 640, structureRating: 30500, stroke: 144, R: 46.5, A: 180, C: 120, I: 120, P: 144, K: 186, gearRatio: 30.12, SU: -500 };
    const holesStr = (u.crankHoles || [{ stroke: u.stroke, R: u.R }]).map((h) => `${h.stroke}:${h.R}`).join(', ');
    body.innerHTML = [
      admField('id', 'Unit Designation (ID)', u.id),
      admField('name', 'Manufacturer / Description', u.name),
      `<div class="field"><label for="adm_f_unitType">Unit Type</label><select id="adm_f_unitType"><option value="1" ${u.unitType === 1 ? 'selected' : ''}>1 - Conventional</option><option value="2" ${u.unitType === 2 ? 'selected' : ''}>2 - Mark II</option><option value="3" ${u.unitType === 3 ? 'selected' : ''}>3 - Air Balanced</option><option value="4" ${u.unitType === 4 ? 'selected' : ''}>4 - Rotaflex</option><option value="5" ${u.unitType === 5 ? 'selected' : ''}>5 - Strap Jack</option></select></div>`,
      admField('crankId', 'Crank Type ID', u.crankId || '94110B'),
      admField('reducerRating', 'Gearbox Rating (M in-lbf)', u.reducerRating, 'number', 10),
      admField('structureRating', 'Structural Capacity (lbs)', u.structureRating, 'number', 500),
      admField('stroke', 'Max Stroke (in)', u.stroke, 'number', 1),
      admField('gearRatio', 'Gear Ratio', u.gearRatio || 30.12, 'number', 0.01),
      admField('A', 'Dim A (in)', u.A, 'number', 0.5),
      admField('C', 'Dim C (in)', u.C, 'number', 0.5),
      admField('I', 'Dim I (in)', u.I, 'number', 0.5),
      admField('P', 'Dim P (in)', u.P, 'number', 0.5),
      admField('K', 'Dim K (in)', u.K, 'number', 0.5),
      admField('R', 'Default Dim R (in)', u.R, 'number', 0.1),
      admField('SU', 'Struct Unbalance SU (lbs)', u.SU || 0, 'number', 50),
      `<div class="field field-wide"><label for="adm_f_holes">Crank Holes (stroke:R comma-separated)</label><input type="text" id="adm_f_holes" value="${holesStr}" /></div>`,
    ].join('');
  } else if (admCat === 'cranks') {
    const c = item || { id: '', name: '', crankMomentM: 470, crankLengthIn: 110, crankInertia: 215000 };
    body.innerHTML = [
      admField('id', 'Crank Model ID', c.id),
      admField('name', 'Manufacturer / Group Label', c.name),
      admField('crankMomentM', 'Bare Crank Moment (M in-lbf)', c.crankMomentM, 'number', 1),
      admField('crankLengthIn', 'Total Crank Length (in)', c.crankLengthIn, 'number', 1),
      admField('crankInertia', 'Crank Inertia (lb-in^2)', c.crankInertia || 200000, 'number', 1000),
    ].join('');
  } else if (admCat === 'counterweights') {
    const cw = item || { id: '', label: '', weightLb: 3500, armLength: 64 };
    body.innerHTML = [
      admField('id', 'Weight ID / Code', cw.id),
      admField('label', 'Display Label', cw.label),
      admField('weightLb', 'Single Block Weight (lbs)', cw.weightLb ?? cw.weight ?? 0, 'number', 50),
      admField('armLength', 'Effective Arm / Length (in)', cw.armLength ?? 0, 'number', 0.5),
    ].join('');
  } else if (admCat === 'rodGrades') {
    const g = item || { id: Math.max(90, ...ROD_GRADES.map((x) => Number(x.id) || 0)) + 1, name: '', isSteel: true, mts: 140000, modulus: 30.5, density: 490, rule: 'goodman', cB3: 0.25, cMin: 0.5625 };
    body.innerHTML = [
      admField('id', 'Numeric Grade ID', g.id, 'number', 1),
      admField('name', 'Grade Name', g.name),
      `<div class="field"><label for="adm_f_isSteel">Material</label><select id="adm_f_isSteel"><option value="1" ${g.isSteel !== false ? 'selected' : ''}>Steel</option><option value="0" ${g.isSteel === false ? 'selected' : ''}>Fiberglass</option></select></div>`,
      admField('mts', 'Min Tensile Strength (psi)', g.mts, 'number', 1000),
      admField('modulus', 'Elastic Modulus (MM psi)', g.modulus, 'number', 0.1),
      admField('density', 'Density (lb/ft^3)', g.density, 'number', 1),
      admField('rule', 'Fatigue Rule (goodman/norris97/tenaris_plus)', g.rule),
      admField('cB3', 'cB3 Constant', g.cB3 ?? 0.25, 'number', 0.01),
      admField('cMin', 'cMin Constant', g.cMin ?? 0.5625, 'number', 0.01),
    ].join('');
  } else if (admCat === 'motors') {
    const m = item || { id: '', label: '', hp: 75, hz: 60, volts: 460, slipMode: 'nemaD' };
    body.innerHTML = [
      admField('id', 'Motor ID Code', m.id),
      admField('label', 'Description Label', m.label),
      admField('hp', 'Rated Power (HP)', m.hp, 'number', 5),
      admField('hz', 'Line Frequency (50/60 Hz)', m.hz, 'number', 10),
      admField('volts', 'Rated Voltage (V)', m.volts, 'number', 20),
      `<div class="field"><label for="adm_f_slipMode">Slip Mode</label><select id="adm_f_slipMode"><option value="nemaD" ${m.slipMode === 'nemaD' ? 'selected' : ''}>NEMA D High-Slip</option><option value="normalSlip" ${m.slipMode === 'normalSlip' ? 'selected' : ''}>Normal Slip</option><option value="gasSlow" ${m.slipMode === 'gasSlow' ? 'selected' : ''}>Gas Engine</option></select></div>`,
    ].join('');
  }
}

function saveAdminForm() {
  const v = (id) => $(`adm_f_${id}`)?.value;
  const num = (id, d = 0) => { const x = parseFloat(v(id)); return Number.isFinite(x) ? x : d; };
  let item;
  if (admCat === 'units') {
    const id = (v('id') || '').trim();
    if (!id) return;
    const holes = String(v('holes') || '').split(',').map((tok, i) => {
      const [s, r] = tok.trim().split(':').map(Number);
      return Number.isFinite(s) && Number.isFinite(r) ? { hole: i + 1, stroke: s, R: r } : null;
    }).filter(Boolean);
    item = {
      id, name: v('name') || id, unitType: parseInt(v('unitType'), 10) || 1,
      crankId: v('crankId') || '94110B', reducerRating: num('reducerRating', 640),
      structureRating: num('structureRating', 30500), stroke: num('stroke', 144),
      gearRatio: num('gearRatio', 30.12),
      A: num('A', 180), C: num('C', 120), I: num('I', 120), P: num('P', 144), K: num('K', 186), R: num('R', 46.5),
      SU: num('SU', 0),
      crankHoles: holes.length > 0 ? holes : [{ hole: 1, stroke: num('stroke', 144), R: num('R', 46.5) }],
    };
  } else if (admCat === 'cranks') {
    const id = (v('id') || '').trim();
    if (!id) return;
    const momM = num('crankMomentM', 470);
    item = { id, name: v('name') || id, crankMomentM: momM, crankEffect: momM * 1000, crankLengthIn: num('crankLengthIn', 110), crankInertia: num('crankInertia', 200000) };
  } else if (admCat === 'counterweights') {
    const id = (v('id') || '').trim();
    if (!id) return;
    const wt = num('weightLb', 2500);
    const arm = num('armLength', 60);
    item = { id, cwType: id, label: v('label') || `${id} (${wt} lb, Arm ${arm}")`, weightLb: wt, weight: wt, armLength: arm };
  } else if (admCat === 'rodGrades') {
    const id = parseInt(v('id'), 10);
    if (!Number.isFinite(id) || !(v('name') || '').trim()) return;
    item = {
      id, name: v('name').trim(), isSteel: v('isSteel') !== '0',
      mts: num('mts', 120000), modulus: num('modulus', 30.5), density: num('density', 490),
      rule: v('rule') || 'goodman', cB3: num('cB3', 0.25), cMin: num('cMin', 0.5625),
    };
  } else if (admCat === 'motors') {
    const id = (v('id') || '').trim();
    if (!id) return;
    item = { id, label: v('label') || id, hp: num('hp', 75), hz: parseInt(v('hz'), 10) || 60, volts: num('volts', 460), slipMode: v('slipMode') || 'nemaD' };
  }
  CatalogAdmin.upsertItem(admCat, item);
  populateStaticDropdowns();
  renderTaperTable();
  renderAdminList();
  renderAdminForm(item);
  if ($('admStatusMsg')) $('admStatusMsg').textContent = `Saved "${item.id}" to localStorage (${CatalogAdmin.STORAGE_KEY}).`;
}

/* ============================================================================
 * Case Validation, New Case Reset & Simulation Execution
 * ============================================================================ */
function clearValidationErrors() {
  document.querySelectorAll('.field-error').forEach((el) => el.classList.remove('field-error'));
  const box = $('validationAlertBox');
  if (box) {
    box.style.display = 'none';
    box.innerHTML = '';
  }
}

function validateRequiredFields() {
  clearValidationErrors();
  const missing = [];

  const reqText = (id, label, step) => {
    const el = $(id);
    if (!el || el.disabled) return;
    if (!String(el.value || '').trim()) {
      el.classList.add('field-error');
      missing.push({ id, label, step });
    }
  };
  const reqNum = (id, label, step, allowZero = true) => {
    const el = $(id);
    if (!el || el.disabled) return;
    const raw = String(el.value || '').trim();
    const num = parseFloat(raw);
    if (!raw || !Number.isFinite(num) || (!allowZero && num <= 0)) {
      el.classList.add('field-error');
      missing.push({ id, label, step });
    }
  };

  // Step 1: Well & Survey
  reqText('in_wellName', 'Well Name', 1);
  reqNum('el_runtime', 'Run Time (hr/day)', 1, false);
  reqNum('in_pumpDepth', 'Pump Depth', 1, false);
  if (String($('in_wellDevType')?.value || '0') === '1' && (!state.survey || state.survey.length < 2)) {
    missing.push({ id: 'surveyTextInput', label: 'Directional Survey (at least 2 stations)', step: 1 });
  }

  // Step 2: Pump & Fluid
  reqNum('in_pumpDiam', 'Pump Diameter', 2, false);
  reqNum('in_thp', 'Tubing Pressure (THP)', 2, true);
  reqNum('in_pip', 'Pump Intake Pressure (PIP)', 2, true);
  reqNum('in_tbgGrad', 'Tubing Fluid Gradient', 2, false);
  const fillOpt = $('in_fillOpt')?.value || '1';
  if (fillOpt === '2') reqNum('in_fillPct', 'Pump Fillage (%)', 2, false);
  if (fillOpt === '3') reqNum('in_freeGas', 'Free Gas (%)', 2, true);

  // Step 3: Rod String
  reqNum('in_sf', 'Service Factor', 3, false);
  if (($('in_rodDesignOpt')?.value || '1') === '1') {
    const lenInputs = Array.from(document.querySelectorAll('#taperTableBody .t-len'));
    const hasValidLen = lenInputs.length > 0 && lenInputs.every((inp) => {
      const v = parseFloat(inp.value);
      const ok = String(inp.value || '').trim() !== '' && Number.isFinite(v) && v > 0;
      if (!ok) inp.classList.add('field-error');
      return ok;
    });
    if (!hasValidLen) {
      missing.push({ id: 'taperTableBody', label: 'Rod Taper Length(s)', step: 3 });
    }
  }

  // Step 4: Surface Unit & CBal
  reqText('in_unitId', 'Surface Unit', 4);
  reqNum('in_stroke', 'Stroke Length', 4, false);
  if (($('in_cbalOpt')?.value || '0') !== '0') {
    reqNum('in_actualCbal', 'Actual Counterbalance (M in-lbf)', 4, true);
  }

  // Step 5: Drive & Speed
  const spdOpt = $('in_spdOpt')?.value || '1';
  if (spdOpt === '1') reqNum('in_spm', 'Pumping Speed (SPM)', 5, false);
  if (spdOpt === '2') reqNum('in_desiredBpd', 'Desired Production (BPD)', 5, false);
  if (spdOpt === '3') {
    const subMode = $('el_spdSubMode')?.value || 'sheave';
    if (subMode === 'sheave') {
      reqNum('el_mSheave', 'Motor Sheave Diameter', 5, false);
      reqNum('el_uSheave', 'Unit Sheave Diameter', 5, false);
    } else {
      reqNum('el_vfdMinSpm', 'VFD Min SPM', 5, false);
      reqNum('el_vfdMaxSpm', 'VFD Max SPM', 5, false);
    }
  }
  if (!$('el_recNemaD')?.checked) {
    reqNum('el_hp', 'Motor / Engine Rating (HP)', 5, false);
    if (!$('el_gasToggle')?.checked) {
      reqNum('el_volts', 'Motor Rated Volts', 5, false);
    }
  }

  if (missing.length > 0) {
    const box = $('validationAlertBox');
    if (box) {
      const byStep = {};
      for (const m of missing) {
        if (!byStep[m.step]) byStep[m.step] = [];
        byStep[m.step].push(m.label);
      }
      const listHtml = Object.keys(byStep)
        .sort((a, b) => Number(a) - Number(b))
        .map((st) => `<li><strong>Step ${st}:</strong> ${byStep[st].join(', ')}</li>`)
        .join('');
      box.innerHTML = `<strong>Cannot run simulation — please fill in the following empty field(s):</strong><ul style="margin:6px 0 0 18px;">${listHtml}</ul>`;
      box.style.display = 'block';
    }
    const firstStep = Math.min(...missing.map((m) => m.step));
    GRoD.Wizard?.goToStep(firstStep);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const badge = $('simTimestampBadge');
    if (badge) {
      badge.className = 'badge badge-bad';
      badge.textContent = `Missing ${missing.length} field(s)`;
    }
    return false;
  }
  return true;
}

function hasCaseData() {
  const checkIds = ['in_wellName', 'in_company', 'in_pumpDepth', 'in_pumpDiam', 'in_spm'];
  return checkIds.some((id) => String($(id)?.value || '').trim() !== '');
}

function clearAllFieldsForNewCase() {
  GRoD.api?.invalidateRun();
  clearValidationErrors();
  const blank = structuredClone(DEMO_CASES.vertical.caseData);
  blank.meta = { wellName: '', caseName: '', company: '', analyst: '', date: '', comments: '' };
  blank.well.pumpDepth = '';
  blank.well.perfTop = '';
  blank.well.perfBottom = '';
  blank.well.tubingAnchorDepth = '';
  blank.well.tubingPressure = '';
  blank.well.casingPressure = '';
  blank.well.tubingGradient = '';
  blank.well.pumpIntakePressure = '';
  blank.well.trueFluidDepth = '';
  blank.well.waterCut = '';
  blank.well.oilGravityAPI = '';
  blank.well.wellDeviationType = 0;
  blank.pump.diameter = '';
  blank.pump.spm = '';
  blank.pump.pumpEfficiencyPct = '';
  blank.pump.percentFillage = '';
  blank.pump.pumpFriction = '';
  blank.pump.stuffingBoxFriction = '';
  blank.pump.pumpLoadCoeff = '';
  blank.pump.pumpLoadAdj = '';
  blank.pump.buoyantWeightAdj = '';
  blank.damping.upstrokeDamping = '';
  blank.damping.downstrokeDamping = '';
  blank.flowline.lengthFt = '';
  blank.unit.strokeOverride = '';
  blank.unit.actualCBal = '';
  blank.unit.maxAirPressure = '';
  blank.unit.minAirPressure = '';
  blank.motor.powerRatingHP = '';
  blank.motor.ratedVolts = '';
  blank.motor.desiredProductionBPD = '';
  blank.motor.runtimeHours = '';
  blank.motor.electricCostCentsPerKwh = '';
  blank.motor.motorSheaveDiam = '';
  blank.motor.reducerSheaveDiam = '';
  blank.motor.nominalBeltSlipPct = '';
  blank.rods.serviceFactor = '';
  blank.rods.sinkerBarLength = '';
  blank.rods.tapers = [{ rodTypeId: 3, diameter: 0.875, length: '', mts: 115000, modulus: 30.5, weightPerFt: 2.224, guideType: 'none' }];
  blank.survey = [];

  state = blank;
  lastResult = null;
  if ($('diag_csvInput')) $('diag_csvInput').value = '';
  if ($('demoSelect')) $('demoSelect').value = '';
  if ($('newCasePromptBox')) $('newCasePromptBox').style.display = 'none';
  try {
    writeStateToForm();
  } catch (err) {
    console.warn('New case form reset warning:', err);
  }
  [
    'in_company', 'in_wellName', 'in_analyst', 'in_caseName', 'in_date', 'in_comments', 'el_runtime',
    'in_pumpDepth', 'in_anchorDepth', 'in_perfTop', 'in_perfBot',
    'in_pumpDiam', 'in_pumpEff', 'in_thp', 'in_chp', 'in_pip', 'in_tbgGrad', 'in_wc', 'in_api', 'in_fluidDepth',
    'in_fillInches', 'in_fillPct', 'in_freeGas', 'in_upDamp', 'in_dnDamp', 'in_pumpFric', 'in_sbFric', 'in_flLen',
    'in_sf', 'rd_sinkerLen', 'in_stroke', 'in_actualCbal', 'in_airMax', 'in_airMin',
    'in_spm', 'in_desiredBpd', 'el_hp', 'el_volts', 'el_ampsRated', 'el_mSheave', 'el_uSheave', 'el_beltSlip', 'el_cost',
  ].forEach((id) => {
    if ($(id)) $(id).value = '';
  });
  // standard defaults after a clear
  setField('in_upDamp', 0.05, null, 3);
  setField('in_dnDamp', 0.15, null, 3);
  setField('in_sbFric', 100, 'load', 1);
  setField('in_pumpFric', 200, 'load', 1);
  document.querySelectorAll('#taperTableBody .t-len').forEach((inp) => { inp.value = ''; });
  if ($('hdrCaseSubtitle')) $('hdrCaseSubtitle').textContent = 'New Blank Case — Enter parameters in Steps 1–5';
  GRoD.Wizard?.goToStep(1);
}

let _simBusy = false;
async function runSimulation(transitionToResults = true) {
  const badge = $('simTimestampBadge');
  if (_simBusy) return;
  if (!validateRequiredFields()) return;
  _simBusy = true;
  const runBtn = $('btnRunSim');
  if (runBtn) runBtn.disabled = true;
  if (badge) { badge.className = 'badge'; badge.textContent = 'Solving on server…'; }
  try {
    const t0 = performance.now();
    readFormToState();
    const res = await runFullGRoDAnalysis(state);
    renderAllResults(res);
    const dtMs = (performance.now() - t0).toFixed(1);
    if (badge) {
      badge.className = 'badge badge-ok';
      badge.textContent = `Solved ${dtMs} ms (${new Date().toLocaleTimeString()})`;
    }
    if (transitionToResults) {
      GRoD.Wizard?.showStage('results');
    }
  } catch (err) {
    console.error('GRoD_V02 simulation error:', err);
    if (badge) {
      badge.className = 'badge badge-bad';
      badge.textContent = `Error: ${err.message || err}`;
    }
    if ($('waveAlertsBox')) {
      $('waveAlertsBox').style.display = 'block';
      $('waveAlertsBox').innerHTML = `<strong>Simulation Error:</strong> ${err.message || err}`;
    }
  } finally {
    _simBusy = false;
    if (runBtn) runBtn.disabled = false;
  }
}

/* ============================================================================
 * Scoped Hardware Profiles (js/hardware-profiles.js + hardware-profiles-ui.js)
 * UI filter only: full catalogs stay loaded for calculations/hydration/imports.
 * ============================================================================ */
function grodHardwareCatalogProvider() {
  const normLabel = (raw) => String(raw || '').trim().toUpperCase();
  const normCrankKey = (raw) => String(raw || '').toUpperCase().replace(/\s+CRANKS?$/, '').trim();
  return {
    units() {
      return (PUMPING_UNITS || []).map((u) => {
        const label = formatUnitOptionLabel(u);
        return {
          id: String(u.id),
          label,
          meta: [
            u.reducerRating ? `${Math.round(u.reducerRating)}k gearbox` : '',
            u.stroke ? `${Number(u.stroke).toFixed(1)}" stroke` : '',
          ].filter(Boolean).join(' · '),
          groupKey: String(u.id).trim().toUpperCase(),
          groupLabel: label,
          crankKey: normCrankKey(u.crankId),
        };
      });
    },
    cranks() {
      const CB = window.SuiteCBal;
      if (CB && typeof CB.crankOptions === 'function') {
        return CB.crankOptions().map((o) => {
          const info = CB.crankInfo ? CB.crankInfo(o.value) : null;
          const rawLabel = String((info && info.id) || o.label || '').split(' — ')[0].trim();
          const mfr = info && info.mfr ? String(info.mfr).trim() : '';
          const moment = info && info.moment != null
            ? `${Math.round(Number(info.moment) || 0).toLocaleString()} in-lb bare`
            : '';
          const meta = [
            info && info.cid != null ? `CID ${info.cid}` : `CID ${o.value}`,
            mfr,
            moment,
          ].filter(Boolean).join(' · ');
          return {
            id: String(o.value),
            label: o.label,
            meta,
            groupKey: normLabel(rawLabel),
            groupLabel: rawLabel,
          };
        });
      }
      const list = (CRANK_CATALOG || []).map((c) => {
        const label = String(c.id || '').trim();
        return {
          id: String(c.id),
          label: c.name || label,
          meta: c.cid != null ? `CID ${c.cid}` : '',
          groupKey: normLabel(label),
          groupLabel: label,
        };
      });
      return list.length ? list : undefined;
    },
    masterWeights() {
      const DB = window.SuiteDB;
      if (!DB || !Array.isArray(DB.masterWeights)) return undefined;
      return DB.masterWeights.map((m) => ({
        id: String(m.mid),
        label: `${m.id} (MID ${m.mid})`,
        meta: m.weight != null ? `${Number(m.weight).toLocaleString()} lb` : 'Weight ?',
        groupKey: normLabel(m.id),
        groupLabel: String(m.id || '').trim(),
      }));
    },
    auxWeights() {
      const DB = window.SuiteDB;
      if (!DB || !Array.isArray(DB.auxWeights)) return undefined;
      return DB.auxWeights.map((a) => ({
        id: String(a.aid),
        label: `${a.id} (AID ${a.aid})`,
        meta: a.weight != null ? `${Number(a.weight).toLocaleString()} lb` : 'Weight ?',
        groupKey: normLabel(a.id),
        groupLabel: String(a.id || '').trim(),
      }));
    },
  };
}
GRoD.hardwareCatalogProvider = grodHardwareCatalogProvider;

function refreshGrodHardwareProfileDropdowns() {
  const unitSel = $('in_unitId');
  if (unitSel) {
    populateUnitDropdown($('in_unitSearch')?.value || '', unitSel.value || state.unit.unitID || '');
  }
  const crankSel = $('cbal_crankId');
  if (crankSel) {
    populateCbalCrankOptions(crankSel.value || '');
  }
  const CB = window.SuiteCBal;
  if ($('cbalSlots') && CB && typeof CB.crankInfo === 'function' && CB.crankInfo($('cbal_crankId')?.value)) {
    renderCbalSlots();
  }
}

let grodHwProfileUiInited = false;
function initGrodHardwareProfiles() {
  if (grodHwProfileUiInited) return;
  grodHwProfileUiInited = true;
  const UI = window.HardwareProfilesUI;
  const HP = window.HardwareProfiles;
  const provider = grodHardwareCatalogProvider();
  if (UI && typeof UI.mountInlineBar === 'function') {
    UI.mountInlineBar($('grodHwProfileBar'), {
      selectId: 'grodHwProfileSelect',
      chkId: 'grodHwShowAll',
      catalog: provider,
    });
    UI.mountInlineBar($('cbalHwProfileBar'), {
      selectId: 'cbalHwProfileSelect',
      chkId: 'cbalHwShowAll',
      catalog: provider,
      compact: true,
    });
  }
  if (HP && typeof HP.onChange === 'function') {
    HP.onChange(() => refreshGrodHardwareProfileDropdowns());
  }
}

/* ============================================================================
 * Event Wiring
 * ============================================================================ */
function wireEvents() {
  $('btnRunSim')?.addEventListener('click', async () => await runSimulation(true));

  $('btnWhatIfRerun')?.addEventListener('click', async () => {
    if ($('wi_spm') && $('in_spm')) $('in_spm').value = $('wi_spm').value;
    if ($('wi_crankHole') && $('in_crankHole') && $('in_crankHole').value !== $('wi_crankHole').value) {
      $('in_crankHole').value = $('wi_crankHole').value;
      const u = findUnitById($('in_unitId').value);
      const hole = (u.crankHoles || [])[parseInt($('in_crankHole').value, 10)];
      if (hole) {
        state.unit.crankHole = `${hole.hole} - ${hole.stroke} (in)`;
        state.unit.strokeOverride = hole.stroke;
        setField('in_stroke', hole.stroke, 'smallLen', 2);
        setField('in_geomR', hole.R, null, 2);
      }
    }
    const auto = !!$('wi_cbalAuto')?.checked;
    if ($('in_cbalOpt')) $('in_cbalOpt').value = auto ? '0' : '1';
    if ($('in_cbalAutoToggle')) $('in_cbalAutoToggle').checked = auto;
    if (!auto && $('wi_cbalM') && $('in_actualCbal')) $('in_actualCbal').value = $('wi_cbalM').value;
    GRoD.Wizard?.applyStep4Locks();
    await runSimulation(true);
  });

  $('wi_cbalAuto')?.addEventListener('change', (e) => {
    if ($('wi_cbalM')) $('wi_cbalM').disabled = e.target.checked;
  });

  $('btnNewCase')?.addEventListener('click', () => {
    pendingImportFile = null;
    if ($('casePromptMessage')) $('casePromptMessage').innerHTML = 'Do you want to save the current case as a <code>.inp6</code> file before clearing all fields for a new case?';
    if ($('btnNewCaseSaveClear')) $('btnNewCaseSaveClear').innerHTML = 'Save .inp6 &amp; Clear';
    if ($('btnNewCaseDiscardClear')) $('btnNewCaseDiscardClear').innerHTML = 'Discard &amp; Clear All Fields';
    if (hasCaseData()) {
      if ($('newCasePromptBox')) $('newCasePromptBox').style.display = 'block';
    } else {
      clearAllFieldsForNewCase();
    }
  });
  $('btnNewCaseSaveClear')?.addEventListener('click', () => {
    if (pendingImportFile) {
      exportInp6Action();
      const file = pendingImportFile;
      pendingImportFile = null;
      if ($('newCasePromptBox')) $('newCasePromptBox').style.display = 'none';
      loadInp6File(file);
      return;
    }
    exportInp6Action();
    clearAllFieldsForNewCase();
  });
  $('btnNewCaseDiscardClear')?.addEventListener('click', () => {
    if (pendingImportFile) {
      const file = pendingImportFile;
      pendingImportFile = null;
      if ($('newCasePromptBox')) $('newCasePromptBox').style.display = 'none';
      loadInp6File(file);
      return;
    }
    clearAllFieldsForNewCase();
  });
  $('btnNewCaseCancel')?.addEventListener('click', () => {
    pendingImportFile = null;
    if ($('casePromptMessage')) $('casePromptMessage').innerHTML = 'Do you want to save the current case as a <code>.inp6</code> file before clearing all fields for a new case?';
    if ($('btnNewCaseSaveClear')) $('btnNewCaseSaveClear').innerHTML = 'Save .inp6 &amp; Clear';
    if ($('btnNewCaseDiscardClear')) $('btnNewCaseDiscardClear').innerHTML = 'Discard &amp; Clear All Fields';
    if ($('newCasePromptBox')) $('newCasePromptBox').style.display = 'none';
  });

  $('demoSelect')?.addEventListener('change', async (e) => {
    const key = e.target.value;
    if (!key || !DEMO_CASES[key]) return;
    clearValidationErrors();
    if ($('newCasePromptBox')) $('newCasePromptBox').style.display = 'none';
    state = structuredClone(DEMO_CASES[key].caseData);
    GRoD.api?.invalidateRun();
    if ($('diag_csvInput')) $('diag_csvInput').value = '';
    writeStateToForm();
    const inResults = $('resultsWorkspace') && !$('resultsWorkspace').classList.contains('stage-hidden');
    if (inResults) {
      await runSimulation(true);
    } else {
      GRoD.Wizard?.goToStep(1);
    }
  });

  $('unitSystemSelect')?.addEventListener('change', (e) => {
    readFormToState();
    currentUnitSys = e.target.value;
    writeStateToForm();
    if (lastResult) renderAllResults(lastResult);
  });

  $('in_unitSearch')?.addEventListener('input', (e) => populateUnitDropdown(e.target.value));
  $('el_motorSearch')?.addEventListener('input', (e) => populateMotorDropdown(e.target.value));

  $('in_unitId')?.addEventListener('change', (e) => {
    const u = findUnitById(e.target.value);
    state.unit.unitID = u.id;
    state.unit.customGeometry = null;
    state.unit.crankHole = '';
    const firstHole = (u.crankHoles && u.crankHoles[0]) || { hole: 1, stroke: u.stroke, R: u.R };
    state.unit.strokeOverride = firstHole.stroke;
    populateCrankHolesForUnit(u, firstHole.stroke);
    setField('in_stroke', firstHole.stroke, 'smallLen', 2);
    syncUnitGeomFields({ ...u, R: firstHole.R });
    if (u.crankId) syncCrankCatalogUI(u.crankId);
    GRoD.Wizard?.refreshReadinessAndRail();
  });

  $('in_crankHole')?.addEventListener('change', (e) => {
    if (e.target.value === 'custom') return;
    const u = findUnitById($('in_unitId').value);
    const hole = (u.crankHoles || [])[parseInt(e.target.value, 10)];
    if (!hole) return;
    state.unit.crankHole = `${hole.hole} - ${hole.stroke} (in)`;
    state.unit.strokeOverride = hole.stroke;
    setField('in_stroke', hole.stroke, 'smallLen', 2);
    setField('in_geomR', hole.R, null, 2);
    GRoD.Wizard?.refreshReadinessAndRail();
  });

  ['in_geomR', 'in_geomA', 'in_geomC', 'in_geomP', 'in_geomK'].forEach((id) => {
    $(id)?.addEventListener('change', async () => {
      const u = findUnitById($('in_unitId').value);
      const geom = {
        ...u,
        A: readField('in_geomA', null, u.A), C: readField('in_geomC', null, u.C),
        I: readField('in_geomI', null, u.I), P: readField('in_geomP', null, u.P),
        K: readField('in_geomK', null, u.K), R: readField('in_geomR', null, u.R),
      };
      const sIn = await computeFourBarStrokeIn(geom);
      if ($('in_crankHole')) $('in_crankHole').value = 'custom';
      state.unit.strokeOverride = sIn;
      setField('in_stroke', sIn, 'smallLen', 2);
      GRoD.Wizard?.refreshReadinessAndRail();
    });
  });

  $('in_pumpAdvToggle')?.addEventListener('change', (e) => {
    if ($('pumpAdvancedBox')) $('pumpAdvancedBox').style.display = e.target.checked ? 'grid' : 'none';
  });

  $('in_pumpDepth')?.addEventListener('change', () => {
    state.well.pumpDepth = readField('in_pumpDepth', 'depth', 5000);
    updateRodLengthBadge();
    GRoD.Wizard?.refreshReadinessAndRail();
  });

  $('el_motorPreset')?.addEventListener('change', (e) => {
    const preset = (MOTOR_CATALOG || []).find((m) => m.id === e.target.value);
    if (!preset || preset.id === 'CUSTOM') return;
    $('el_type').value = preset.slipMode || 'nemaD';
    setField('el_hp', preset.hp, null, 0);
    if ($('el_hz')) $('el_hz').value = String(preset.hz);
    if ($('el_volts')) setField('el_volts', preset.volts, null, 0);
    if ($('el_ampsRated')) $('el_ampsRated').value = '';
    GRoD.Wizard?.applyStep5Locks();
  });

  $('btnEstimateUnit')?.addEventListener('click', async () => {
    readFormToState();
    const tgtBpd = lastResult?.waveResult?.summary?.grossCapacityBPD || state.motor?.desiredProductionBPD || 250;
    const hasFg = (state.rods.tapers || []).some((t) => !findRodGrade(t.rodTypeId).isSteel);
    const gsrodRec = lookupGSRoDRecommendedUnitSize ? await lookupGSRoDRecommendedUnitSize(state.well.pumpDepth, tgtBpd, hasFg) : null;
    const rows = await runApiUnitSearch({
      targetRateBPD: tgtBpd, pumpDepth: state.well.pumpDepth, pumpDiameter: state.pump.diameter,
      fluidSG: (state.well.tubingGradient || 0.433) / 0.433, tubingPressure: state.well.tubingPressure,
      pip: state.well.pumpIntakePressure, anchored: state.well.tubingAnchorDepth >= state.well.pumpDepth - 10,
      tubingSizeKey: state.well.tubingSizeKey, serviceFactor: state.rods.serviceFactor,
    });
    let best = rows.find((r) => r.reducerPct <= 95 && r.rodLoadPct <= 95) || rows[0];
    if (gsrodRec && rows.length > 0) {
      const exactMatch = rows.find((r) => {
        const u = findUnitById(r.unitId);
        return Math.abs((u.reducerRating || 0) - gsrodRec.gearboxRatingM) <= 50 && Math.abs(r.strokeIn - gsrodRec.strokeIn) <= 6 && r.reducerPct <= 95 && r.rodLoadPct <= 95;
      });
      if (exactMatch) best = exactMatch;
    }
    if (best) {
      state.unit.unitID = best.unitId;
      state.unit.customGeometry = null;
      state.unit.strokeOverride = best.strokeIn;
      state.unit.cbalOption = 0;
      state.pump.spm = best.spm;
      writeStateToForm();
      if ($('txtEstimatedUnitSize')) {
        $('txtEstimatedUnitSize').style.display = 'block';
        const xNote = gsrodRec ? ` · GSRoD Table (${gsrodRec.tableDepthFt} ft ${gsrodRec.rodFamily}): ${gsrodRec.gearboxRatingM}-${gsrodRec.structuralRatingLb}-${gsrodRec.strokeIn}"` : '';
        $('txtEstimatedUnitSize').innerHTML = `<strong>Recommended:</strong> ${best.unitId} @ ${best.strokeIn}" stroke, ${best.spm} SPM (Gearbox ${best.reducerPct.toFixed(0)}%, Rod ${best.rodLoadPct.toFixed(0)}%)${xNote}`;
      }
    }
  });

  const applyRodDesignOption = async () => {
    readFormToState();
    const opt = parseInt($('in_rodDesignOpt').value, 10) || 1;
    state.rods.taperDesignOption = opt;
    if (opt === 1) { renderTaperTable(); GRoD.Wizard?.refreshReadinessAndRail(); return; }
    state.rods.tapers = await buildRodStringByOption({
      option: opt, pumpDepth: state.well.pumpDepth, pumpDiameter: state.pump.diameter,
      fluidGradient: state.well.tubingGradient, tubingPressure: state.well.tubingPressure,
      pip: state.well.pumpIntakePressure, serviceFactor: state.rods.serviceFactor,
      spm: state.pump.spm, strokeIn: state.unit.strokeOverride || 144,
      steelGradeId: parseInt($('rd_steelGrade').value, 10) || 7, apiRodCode: $('rd_apiCode').value || '86',
      maxRodDiam: parseFloat($('rd_maxDiam').value) || 1.0, minRodDiam: parseFloat($('rd_minDiam').value) || 0.75,
      fgDiameter: parseFloat($('rd_fgDiam').value) || 1.0, fgPctOfDepth: parseFloat($('rd_fgPct').value) || 65,
      includeSinkerBar: $('rd_incSinker').checked, sinkerBarDiam: parseFloat($('rd_sinkerDiam').value) || 1.25,
      sinkerBarLen: readField('rd_sinkerLen', 'depth', 200), sinkerBarGradeId: parseInt($('rd_sinkerGrade').value, 10) || 1,
      existingTapers: state.rods.tapers,
    });
    renderTaperTable();
    GRoD.Wizard?.refreshReadinessAndRail();
  };

  $('in_autoDamping')?.addEventListener('change', async (e) => {
    if (!e.target.checked || !computeAutoDampingGSRoD) return;
    readFormToState();
    const damp = await computeAutoDampingGSRoD({
      tapers: state.rods.tapers,
      spm: state.pump.spm,
      strokeIn: state.unit.strokeOverride || 144,
      pumpDepth: state.well.pumpDepth,
    });
    setField('in_upDamp', damp.upstrokeDamping, null, 3);
    setField('in_dnDamp', damp.downstrokeDamping, null, 3);
    state.damping.upstrokeDamping = damp.upstrokeDamping;
    state.damping.downstrokeDamping = damp.downstrokeDamping;
  });

  $('in_rodDesignOpt')?.addEventListener('change', () => { updateRodDesignControlsUI(); applyRodDesignOption(); });
  $('rd_sinkerDiam')?.addEventListener('change', () => updateSinkerCalcUI(true));
  $('rd_barLen')?.addEventListener('change', () => updateSinkerCalcUI(true));
  $('rd_incSinker')?.addEventListener('change', (e) => updateSinkerCalcUI(!!e.target.checked));
  ['in_pumpDepth', 'in_pumpDiam', 'in_tbgGrad'].forEach((id) => {
    $(id)?.addEventListener('change', () => updateSinkerCalcUI(false));
  });
  $('btnGSRoDSinkerAuto')?.addEventListener('click', async () => {
    if (!designGSRoDSinkerBarIterative) return;
    readFormToState();
    const tapers = state.rods.tapers || [];
    const nonSink = tapers.filter((t) => !t.isSinker && t.diameter < 1.125);
    const aboveRod = nonSink[nonSink.length - 1] || tapers[tapers.length - 1];
    const hasFg = tapers.some((t) => !findRodGrade(t.rodTypeId).isSteel);
    const conv = await designGSRoDSinkerBarIterative({
      pumpDepth: state.well.pumpDepth,
      pumpDiameter: state.pump.diameter,
      fluidGradient: state.well.tubingGradient,
      tubingPressure: state.well.tubingPressure,
      sinkerDiam: parseFloat($('rd_sinkerDiam')?.value) || 1.25,
      rodLengthFt: parseFloat($('rd_barLen')?.value) || 25,
      aboveRodDiam: aboveRod ? aboveRod.diameter : 0.875,
      hasFiberglass: hasFg,
      pumpFriction: state.pump.pumpFriction,
      spm: state.pump.spm,
      strokeIn: state.unit.strokeOverride || 144,
      trajectory: state.survey || [],
    });
    if (!conv || conv.totalLengthFt <= 0) return;
    if ($('rd_incSinker')) $('rd_incSinker').checked = true;
    setField('rd_sinkerLen', conv.totalLengthFt, 'depth', 0);
    if ($('rd_sinkerCalcInfo')) {
      $('rd_sinkerCalcInfo').innerHTML =
        `GSRoD Iterative Band <b>${conv.targetStressBand}</b> (est. <b>${Math.round(conv.estimatedBotStressPsi)} psi</b>): ` +
        `<strong style="color:var(--accent);">${conv.barCount} bars &times; ${conv.rodLengthFt} ft = ${fmt(conv.totalLengthFt, 'depth', 0)} ${uLbl('depth')}</strong>`;
    }
    const sinkGradeId = parseInt($('rd_sinkerGrade')?.value, 10) || 1;
    const sg = findRodGrade(sinkGradeId);
    const pumpDepth = state.well.pumpDepth || 5000;
    const sinkLen = Math.min(pumpDepth * 0.4, conv.totalLengthFt);
    const sinkTaper = {
      diameter: conv.sinkerDiam,
      length: sinkLen,
      modulus: sg.modulus,
      mts: sg.mts,
      weightPerFt: conv.wpf,
      rodTypeId: sg.id,
      guideType: 'N - NO',
      guideWeight: 0,
      isSinker: true,
    };
    const last = tapers[tapers.length - 1];
    if (last && (last.isSinker || last.diameter >= 1.125)) {
      tapers[tapers.length - 1] = sinkTaper;
    } else {
      tapers.push(sinkTaper);
    }
    if (tapers.length >= 2 && pumpDepth > 0) {
      const aboveSum = tapers.slice(0, tapers.length - 2).reduce((acc, t) => acc + (Number(t.length) || 0), 0);
      tapers[tapers.length - 2].length = Math.max(25, pumpDepth - aboveSum - sinkLen);
    }
    state.rods.tapers = tapers;
    state.rods.includeSinkerBar = true;
    state.rods.sinkerBarDiameter = conv.sinkerDiam;
    state.rods.sinkerBarLength = sinkLen;
    renderTaperTable();
    GRoD.Wizard?.refreshReadinessAndRail();
  });
  $('btnApplySinkerQty')?.addEventListener('click', async () => {
    const calc = await updateSinkerCalcUI(true);
    if (!calc || calc.totalLengthFt <= 0) return;
    if ($('rd_incSinker')) $('rd_incSinker').checked = true;
    const opt = parseInt($('in_rodDesignOpt')?.value, 10) || 1;
    if (opt !== 1) {
      applyRodDesignOption();
      return;
    }
    readFormToState();
    const sinkGradeId = parseInt($('rd_sinkerGrade')?.value, 10) || 1;
    const sg = findRodGrade(sinkGradeId);
    const pumpDepth = state.well.pumpDepth || 5000;
    const sinkLen = Math.min(pumpDepth * 0.4, calc.totalLengthFt);
    const sinkTaper = {
      diameter: calc.sinkerDiam,
      length: sinkLen,
      modulus: sg.modulus,
      mts: sg.mts,
      weightPerFt: calc.wpf,
      rodTypeId: sg.id,
      guideType: 'N - NO',
      guideWeight: 0,
      isSinker: true,
    };
    const tapers = state.rods.tapers || [];
    const last = tapers[tapers.length - 1];
    const hasBottomSinker = last && (last.isSinker || last.diameter >= 1.125);
    if (hasBottomSinker) {
      tapers[tapers.length - 1] = sinkTaper;
    } else {
      tapers.push(sinkTaper);
    }
    // Adjust the lowest non-sinker taper so total string length stays equal to pumpDepth
    if (tapers.length >= 2 && pumpDepth > 0) {
      const aboveSum = tapers.slice(0, tapers.length - 2).reduce((acc, t) => acc + (Number(t.length) || 0), 0);
      const targetPrev = Math.max(25, pumpDepth - aboveSum - sinkLen);
      tapers[tapers.length - 2].length = targetPrev;
    }
    state.rods.tapers = tapers;
    state.rods.includeSinkerBar = true;
    state.rods.sinkerBarDiameter = calc.sinkerDiam;
    state.rods.sinkerBarLength = sinkLen;
    renderTaperTable();
    GRoD.Wizard?.refreshReadinessAndRail();
  });
  $('in_lenDistMode')?.addEventListener('change', (e) => { lenDistMode = e.target.value; renderTaperTable(); });
  $('in_rodSectionsCount')?.addEventListener('change', (e) => {
    const n = Math.max(1, Math.min(10, parseInt(e.target.value, 10) || 1));
    while (state.rods.tapers.length < n) {
      state.rods.tapers.push({ diameter: 0.75, length: 500, modulus: 30.5, mts: 115000, weightPerFt: 1.634, rodTypeId: 3, guideType: 'N - NO', guideWeight: 0 });
    }
    if (state.rods.tapers.length > n) state.rods.tapers.length = n;
    renderTaperTable();
    GRoD.Wizard?.refreshReadinessAndRail();
  });

  $('btnAutoTaper')?.addEventListener('click', async () => {
    const opt = parseInt($('in_rodDesignOpt').value, 10) || 1;
    if (opt === 1) {
      readFormToState();
      const diams = state.rods.tapers.length > 0 ? state.rods.tapers.map((t) => t.diameter) : [1.0, 0.875, 0.75];
      const rtypes = state.rods.tapers.length > 0 ? state.rods.tapers.map((t) => t.rodTypeId) : [7, 7, 7];
      state.rods.tapers = await designEmpiricalTaperLengths({
        pumpDepth: state.well.pumpDepth, pumpDiameter: state.pump.diameter,
        fluidGradient: state.well.tubingGradient, tubingPressure: state.well.tubingPressure,
        pip: state.well.pumpIntakePressure, diameters: diams, rodTypeIds: rtypes,
        serviceFactor: state.rods.serviceFactor, spm: state.pump.spm, strokeIn: state.unit.strokeOverride || 144,
      });
      renderTaperTable();
      GRoD.Wizard?.refreshReadinessAndRail();
    } else {
      applyRodDesignOption();
    }
  });

  $('btnAddTaper')?.addEventListener('click', () => {
    if (state.rods.tapers.length >= 10) return;
    state.rods.tapers.push({ diameter: 0.75, length: 500, modulus: 30.5, mts: 115000, weightPerFt: 1.634, rodTypeId: 3, guideType: 'N - NO', guideWeight: 0 });
    renderTaperTable();
    GRoD.Wizard?.refreshReadinessAndRail();
  });

  // Slide-Over Drawer Openers
  $('btnModalPip')?.addEventListener('click', () => {
    setField('pip_api', parseFloat($('in_api')?.value) || 35, null, 1);
    setField('pip_wc', parseFloat($('in_wc')?.value) || 0, null, 1);
    if ($('in_fluidDepth')?.value) $('pip_fl').value = $('in_fluidDepth').value;
    if ($('in_chp')?.value) $('pip_chp').value = $('in_chp').value;
    runPvtAndCapacityUI();
    GRoD.Wizard?.openDrawer('drawerPip');
  });
  $('btnModalGrad')?.addEventListener('click', () => {
    if ($('grad_api')) $('grad_api').value = $('in_api')?.value || '35';
    if ($('grad_wc')) $('grad_wc').value = $('in_wc')?.value || '0';
    runGradDrawerUI();
    GRoD.Wizard?.openDrawer('drawerGrad');
  });
  ['grad_api', 'grad_wc', 'grad_wsg'].forEach((id) => $(id)?.addEventListener('change', runGradDrawerUI));
  $('btnApplyGrad')?.addEventListener('click', () => {
    runGradDrawerUI();
    if (window.__lastGradOut) {
      state.well.oilGravityAPI = parseFloat($('grad_api').value) || 35;
      state.well.waterCut = parseFloat($('grad_wc').value) || 0;
      state.well.waterSG = parseFloat($('grad_wsg').value) || 1.02;
      state.well.tubingGradient = window.__lastGradOut.tubingGradient;
      setField('in_api', state.well.oilGravityAPI, null, 1);
      setField('in_wc', state.well.waterCut, null, 1);
      setField('in_tbgGrad', state.well.tubingGradient, 'gradient', 4);
    }
    GRoD.Wizard?.closeAllDrawers();
    GRoD.Wizard?.refreshReadinessAndRail();
  });

  $('btnModalCbal')?.addEventListener('click', () => {
    readFormToState();
    if ($('cbal_rotReadout')) $('cbal_rotReadout').textContent = state.unit.rotationKey === -1 ? 'Rotation: Counter-Clockwise (-1)' : 'Rotation: Clockwise (+1)';
    runCBalOptimizerUI();
    GRoD.Wizard?.openDrawer('drawerCbal');
  });
  $('btnModalCap')?.addEventListener('click', () => { runPvtAndCapacityUI(); GRoD.Wizard?.openDrawer('drawerCap'); });
  $('btnModalIpr')?.addEventListener('click', () => { GRoD.Wizard?.openDrawer('drawerIpr'); });

  // Capacity Drawer Tabs
  $('capDrawerTabs')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cap-tab]');
    if (!b) return;
    document.querySelectorAll('#capDrawerTabs button').forEach((x) => x.classList.toggle('btn-primary', x === b));
    document.querySelectorAll('.cap-tab-panel').forEach((p) => { p.style.display = p.id === b.dataset.capTab ? 'block' : 'none'; });
  });
  $('btnApplyCapToBpd')?.addEventListener('click', () => {
    runPvtAndCapacityUI();
    if (window.__lastCapOut) {
      state.motor.desiredProductionBPD = Math.round(window.__lastCapOut.requiredPumpCapacityBPD || 250);
      setField('in_desiredBpd', state.motor.desiredProductionBPD, 'flow', 0);
    }
    GRoD.Wizard?.closeAllDrawers();
    GRoD.Wizard?.refreshReadinessAndRail();
  });

  // CBal Controls (4 slots; auto-calculate immediately on any weight, move, or target change)
  wireCbalSlotEvents();
  $('cbal_crankId')?.addEventListener('change', (e) => {
    syncCrankCatalogUI(e.target.value);
    runCBalOptimizerUI();
  });
  $('cbal_targetM')?.addEventListener('change', runCBalOptimizerUI);
  $('cbal_targetM')?.addEventListener('input', runCBalOptimizerUI);
  $('btnApplyCbalToUnit')?.addEventListener('click', async () => {
    runCBalOptimizerUI();
    if (!lastCBalOut) return;
    $('in_cbalOpt').value = '1';
    if ($('in_cbalAutoToggle')) $('in_cbalAutoToggle').checked = false;
    state.unit.cbalOption = 1;
    state.unit.actualCBal = Math.round(lastCBalOut.existingM);
    setField('in_actualCbal', Math.round(lastCBalOut.existingM), null, 0);
    GRoD.Wizard?.applyStep4Locks();
    GRoD.Wizard?.closeAllDrawers();
    const inResults = $('resultsWorkspace') && !$('resultsWorkspace').classList.contains('stage-hidden');
    await runSimulation(inResults);
  });

  // Pin / Compare
  const pinCurrent = async () => {
    if (!lastResult) await runSimulation(false);
    if (!lastResult) return;
    const ws = lastResult.waveResult.summary;
    const tr = lastResult.torqueResult;
    const rl = lastResult.rodLoadingResult;
    const es = lastResult.electricalResult.summary;
    pinnedCases.push({
      label: `Case ${pinnedCases.length + 1}: ${state.unit.unitID}`,
      unitId: state.unit.unitID, strokeIn: ws.surfaceStrokeIn, spm: lastResult.effectiveCase.pump.spm,
      pprl: ws.pprl, mprl: ws.mprl, netBpd: ws.totalLiquidBPD,
      peakTorqueM: tr.peakTorqueMInLbf, redPct: tr.reducerLoadingPct,
      rodMaxPct: rl.maxLoadingPct, monthlyUSD: es.monthlyBillUSD, surfCard: lastResult.waveResult.surfCard,
    });
    renderCaseComparison();
  };
  $('btnPinCase')?.addEventListener('click', pinCurrent);
  $('btnPinCaseHeader')?.addEventListener('click', pinCurrent);
  $('btnClearCases')?.addEventListener('click', () => { pinnedCases = []; renderCaseComparison(); });

  // Deviation Survey
  $('btnGenSurvey')?.addEventListener('click', () => {
    readFormToState();
    state.survey = generateBuildAndHoldSurvey({
      totalMD: state.well.pumpDepth + 200, kop: parseFloat($('syn_kop').value) || 1000,
      buildRate: parseFloat($('syn_build').value) || 2.5, maxInc: parseFloat($('syn_maxInc').value) || 25,
      leadDir: parseFloat($('syn_az').value) || 45,
    });
    $('in_surveyText').value = state.survey.map((s) => `${s.md}, ${s.inc}, ${s.az}`).join('\n');
    GRoD.Wizard?.refreshReadinessAndRail();
  });
  $('btnClearSurvey')?.addEventListener('click', () => { state.survey = []; $('in_surveyText').value = ''; GRoD.Wizard?.refreshReadinessAndRail(); });
  $('btnApplySurveyText')?.addEventListener('click', () => { state.survey = parseSurveyText($('in_surveyText').value); GRoD.Wizard?.refreshReadinessAndRail(); });

  // API Search
  $('btnRunApiSearch')?.addEventListener('click', async () => {
    readFormToState();
    const targetBpd = toEnglish(parseFloat($('opt_targetRate').value) || 250, 'flow', currentUnitSys);
    lastSearchRows = await runApiUnitSearch({
      targetRateBPD: targetBpd, pumpDepth: state.well.pumpDepth, pumpDiameter: state.pump.diameter,
      fluidSG: (state.well.tubingGradient || 0.433) / 0.433, tubingPressure: state.well.tubingPressure,
      pip: state.well.pumpIntakePressure, anchored: (state.well.tubingAnchorDepth || 0) >= state.well.pumpDepth - 10,
      tubingSizeKey: state.well.tubingSizeKey, serviceFactor: state.rods.serviceFactor,
      rodTypeId: state.rods.tapers[0]?.rodTypeId || 3,
    });
    $('apiSearchBody').innerHTML = lastSearchRows.length === 0
      ? '<tr><td colspan="12">No designs matched target rate within unit/rod limits.</td></tr>'
      : lastSearchRows.map((r, idx) => `
        <tr>
          <td>${r.unitId}</td><td>${r.unitType}</td>
          <td class="num">${fmt(r.strokeIn, 'smallLen', 0)}</td><td class="num">${r.spm}</td><td>${r.rodCode}</td>
          <td class="num">${fmt(r.rateBPD, 'flow', 0)}</td><td class="num">${fmt(r.pprl, 'load', 0)}</td>
          <td class="num">${fmt(r.ptMInLbf, 'torque', 1)}</td><td class="num">${r.reducerPct.toFixed(0)}%</td>
          <td class="num">${r.rodLoadPct.toFixed(0)}%</td><td class="num">${fmt(r.bhp, 'power', 1)}</td>
          <td><button type="button" class="btn btn-sm btn-primary apply-search" data-idx="${idx}">Apply</button></td>
        </tr>`).join('');
  });
  $('apiSearchBody')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('.apply-search');
    if (!btn) return;
    const row = lastSearchRows[parseInt(btn.dataset.idx, 10)];
    if (!row) return;
    state.unit.unitID = row.unitId; state.unit.customGeometry = null; state.unit.strokeOverride = row.strokeIn;
    state.pump.spm = row.spm; state.rods.tapers = row.tapers;
    writeStateToForm();
    await runSimulation(true);
  });

  // PVT & PIP Apply
  $('btnCalcPvt')?.addEventListener('click', runPvtAndCapacityUI);
  $('btnApplyPip')?.addEventListener('click', async () => {
    const flDepth = toEnglish(parseFloat($('pip_fl').value) || 4200, 'depth', currentUnitSys);
    const chp = toEnglish(parseFloat($('pip_chp').value) || 0, 'pressure', currentUnitSys);
    const wsg = parseFloat($('pip_wsg').value) || 1.02;
    const api = parseFloat($('pip_api')?.value) || 35;
    const wc = parseFloat($('pip_wc')?.value) || 0;
    const wp = await calculateWellboreFluidPressures({
      oilAPI: api, waterCutPct: wc, waterSG: wsg,
      pumpDepth: state.well.pumpDepth, fluidLevelFromSurf: flDepth, casingPressure: chp,
    });
    state.well.pumpIntakePressure = wp.pipFromFluidLevel;
    state.well.trueFluidDepth = flDepth;
    state.well.casingPressure = chp;
    state.well.oilGravityAPI = api;
    state.well.waterCut = wc;
    state.well.waterSG = wsg;
    setField('in_api', api, null, 1);
    setField('in_wc', wc, null, 1);
    setField('in_pip', wp.pipFromFluidLevel, 'pressure', 1);
    setField('in_fluidDepth', flDepth, 'depth', 1);
    setField('in_chp', chp, 'pressure', 1);
    GRoD.Wizard?.closeAllDrawers();
    GRoD.Wizard?.refreshReadinessAndRail();
  });

  // IPR Calc & Apply
  const computeIprDrawer = async () => {
    readFormToState();
    const lines = $('ipr_fetkText').value.trim().split(/\r?\n/);
    const pts = [];
    for (const ln of lines) {
      const cols = ln.split(/[,\t;\s]+/);
      if (cols.length >= 2) {
        const pwf = toEnglish(parseFloat(cols[0]), 'pressure', currentUnitSys);
        const q = toEnglish(parseFloat(cols[1]), 'flow', currentUnitSys);
        if (Number.isFinite(pwf) && Number.isFinite(q)) pts.push({ pwf, q });
      }
    }
    state.ipr.fetkovichPoints = pts;
    const iprRes = await calculateIPR({
      ...state.ipr, pumpDepth: state.well.pumpDepth,
      targetPumpCapacityBPD: lastResult?.waveResult?.summary?.totalLiquidBPD || 250,
    });
    window.__lastIprRes = iprRes;
    renderIprPanel(iprRes, lastResult?.waveResult?.summary?.totalLiquidBPD || 250);
  };
  $('btnCalcIpr')?.addEventListener('click', computeIprDrawer);
  $('btnApplyIprRate')?.addEventListener('click', () => {
    computeIprDrawer();
    if (window.__lastIprRes) {
      state.motor.desiredProductionBPD = Math.round(window.__lastIprRes.operatingRate || 250);
      setField('in_desiredBpd', state.motor.desiredProductionBPD, 'flow', 0);
    }
    GRoD.Wizard?.closeAllDrawers();
    GRoD.Wizard?.refreshReadinessAndRail();
  });
  $('btnSyncIprPip')?.addEventListener('click', () => {
    computeIprDrawer();
    if (!window.__lastIprRes) return;
    state.well.pumpIntakePressure = Math.round(window.__lastIprRes.operatingPip * 10) / 10;
    setField('in_pip', state.well.pumpIntakePressure, 'pressure', 1);
    GRoD.Wizard?.closeAllDrawers();
    GRoD.Wizard?.refreshReadinessAndRail();
  });

  // Inverse Gibbs Diagnostic
  $('btnLoadPredSurf')?.addEventListener('click', loadPredictedSurfaceCardIntoDiag);
  $('btnRunGibbs')?.addEventListener('click', runGibbsDiagUI);
  $('btnRunDiagSim')?.addEventListener('click', async () => await runDiagnosticSimulation(true));
  $('diag_csvFile')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseDynoFileText(reader.result, file.name);
        if (parsed.caseData) {
          state = parsed.caseData;
          writeStateToForm();
        }
        lastLoadedSurfCardSpm = parsed.spm || null;
        lastLoadedSurfCardMeta = parsed.pts?.length >= 8 ? {
          format: parsed.format || 'file',
          wellName: parsed.wellName || '',
          collector: parsed.collector || '',
          dynoDate: parsed.dynoDate || '',
          stroke: parsed.stroke || null,
          spm: parsed.spm || null,
          pointCount: parsed.pointCount || parsed.pts.length,
        } : null;
        if ($('diag_csvInput')) {
          $('diag_csvInput').value = parsed.pts && parsed.pts.length > 0
            ? parsed.pts.map((p) => `${p.pos.toFixed(4)}, ${p.load.toFixed(2)}`).join('\n')
            : (typeof reader.result === 'string' ? reader.result : '');
        }
        if (parsed.spm && $('in_spm')) $('in_spm').value = parsed.spm.toFixed(2);
        if (parsed.stroke && $('in_stroke')) setField('in_stroke', parsed.stroke, 'smallLen', 1);
        runGibbsDiagUI();
      } catch (err) {
        renderKV('gibbsKv', [['File Import Error', `<span style="color:var(--red)">${err.message || err}</span>`]]);
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  });

  $('cbal_importFile')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file || !parseCblOrCblx) return;
    const reader = new FileReader();
    reader.onload = () => {
      const cbl = parseCblOrCblx(reader.result, file.name);
      if (cbl && cbl.targetMomentInLb > 0) {
        setField('cbal_targetM', cbl.targetMomentInLb / 1000, null, 1);
        runCBalOptimizerUI();
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  });

  // Equipment Admin Drawer & Inline Quick-Add Shortcuts
  $('btnCatalogAdmin')?.addEventListener('click', () => openCatalogAdminOn('units', false));
  $('btnQuickAddGrade')?.addEventListener('click', () => openCatalogAdminOn('rodGrades', true));
  $('btnQuickAddUnit')?.addEventListener('click', () => openCatalogAdminOn('units', true));
  $('btnQuickAddCrank')?.addEventListener('click', () => openCatalogAdminOn('cranks', true));
  $('btnQuickAddCwt')?.addEventListener('click', () => openCatalogAdminOn('counterweights', true));
  $('btnQuickAddMotor')?.addEventListener('click', () => openCatalogAdminOn('motors', true));

  $('admTabBar')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-adm-cat]');
    if (b) openCatalogAdminOn(b.dataset.admCat, false);
  });
  $('admSearch')?.addEventListener('input', renderAdminList);
  $('admListBody')?.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const hit = CatalogAdmin.getList(admCat).find((x) => String(x.id) === tr.dataset.id);
    if (hit) renderAdminForm(hit);
  });
  $('btnAdmNew')?.addEventListener('click', () => renderAdminForm(null));
  $('btnAdmSave')?.addEventListener('click', saveAdminForm);
  $('btnAdmDelete')?.addEventListener('click', () => {
    const curId = $('adm_f_id')?.value || admSelectedId;
    if (!curId) return;
    CatalogAdmin.deleteItem(admCat, curId);
    populateStaticDropdowns();
    renderTaperTable();
    renderAdminList();
    renderAdminForm(CatalogAdmin.getList(admCat)[0] || null);
    if ($('admStatusMsg')) $('admStatusMsg').textContent = `Removed "${curId}" from ${admCat}.`;
  });
  $('btnAdmExport')?.addEventListener('click', () => {
    downloadFile('grod_v02_custom_catalog.json', CatalogAdmin.exportJson(), 'application/json');
  });
  $('admImportFile')?.addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        CatalogAdmin.importJson(String(r.result));
        populateStaticDropdowns();
        renderTaperTable();
        renderAdminList();
        renderAdminForm(CatalogAdmin.getList(admCat)[0] || null);
        if ($('admStatusMsg')) $('admStatusMsg').textContent = 'Imported custom catalog JSON.';
      } catch (err) {
        if ($('admStatusMsg')) $('admStatusMsg').textContent = `Import error: ${err.message}`;
      }
    };
    r.readAsText(f);
  });
  $('btnAdmReset')?.addEventListener('click', () => {
    CatalogAdmin.resetAll();
    populateStaticDropdowns();
    renderTaperTable();
    renderAdminList();
    renderAdminForm(CatalogAdmin.getList(admCat)[0] || null);
    if ($('admStatusMsg')) $('admStatusMsg').textContent = 'Custom catalog entries cleared.';
  });

  // File Import / Export & Print
  const handleInp6Upload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (hasCaseData()) {
      pendingImportFile = file;
      if ($('casePromptMessage')) $('casePromptMessage').innerHTML = `Save the current case before importing <strong>${file.name.replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</strong>?`;
      if ($('btnNewCaseSaveClear')) $('btnNewCaseSaveClear').textContent = 'Save .inp6 & Import';
      if ($('btnNewCaseDiscardClear')) $('btnNewCaseDiscardClear').textContent = 'Import Without Saving';
      if ($('newCasePromptBox')) $('newCasePromptBox').style.display = 'block';
      e.target.value = '';
      return;
    }
    loadInp6File(file);
    e.target.value = '';
  };
  let pendingImportFile = null;
  const loadInp6File = (file) => {
    const reader = new FileReader();
    reader.onload = async () => {
      clearValidationErrors();
      if ($('newCasePromptBox')) $('newCasePromptBox').style.display = 'none';
      const parsed = parseProjectFile
        ? parseProjectFile(reader.result, file.name)
        : { format: 'inp6', caseData: parseINP6(String(reader.result)), surfaceCard: [] };
      GRoD.api?.invalidateRun();
      state = parsed.caseData;
      lastLoadedSurfCardSpm = parsed.measuredSpm || null;
      if ($('diag_csvInput')) {
        $('diag_csvInput').value = (parsed.surfaceCard && parsed.surfaceCard.length >= 8)
          ? parsed.surfaceCard.map((p) => `${p.pos.toFixed(4)}, ${p.load.toFixed(2)}`).join('\n')
          : '';
      }
      writeStateToForm();
      if (parsed.surfaceCard && parsed.surfaceCard.length >= 8) {
        runGibbsDiagUI();
      }
      const inResults = $('resultsWorkspace') && !$('resultsWorkspace').classList.contains('stage-hidden');
      if (inResults) {
        if (parsed.surfaceCard && parsed.surfaceCard.length >= 8) await runDiagnosticSimulation(true);
        else await runSimulation(true);
      } else {
        GRoD.Wizard?.goToStep(1);
      }
    };
    reader.readAsArrayBuffer(file);
  };
  $('importInp6File')?.addEventListener('change', handleInp6Upload);
  $('step0ImportInp6File')?.addEventListener('change', handleInp6Upload);

  const exportInp6Action = () => {
    readFormToState();
    const xml = exportINP6(state);
    downloadFile(`${(state.meta.wellName || 'grod_case').replace(/[^A-Za-z0-9_-]/g, '_')}.inp6`, xml, 'application/xml');
  };
  $('btnExportInp6')?.addEventListener('click', exportInp6Action);
  $('btnExportInp6FromResults')?.addEventListener('click', exportInp6Action);

  $('btnExportCsv')?.addEventListener('click', async () => {
    if (!lastResult) await runSimulation(false);
    if (!lastResult) return;
    const lines = ['CrankDeg,SurfPos_in,SurfLoad_lbf,PumpPos_in,PumpLoad_lbf'];
    const sc = lastResult.waveResult.surfCard;
    const pc = lastResult.waveResult.pumpCard;
    for (let i = 0; i < sc.length; i++) {
      lines.push(`${sc[i].deg.toFixed(1)},${sc[i].posIn.toFixed(3)},${sc[i].load.toFixed(1)},${pc[i].posIn.toFixed(3)},${pc[i].load.toFixed(1)}`);
    }
    downloadFile(`${(state.meta.wellName || 'grod_cards').replace(/[^A-Za-z0-9_-]/g, '_')}_cards.csv`, lines.join('\n'), 'text/csv');
  });

  $('btnExportXdiagCsv')?.addEventListener('click', async () => {
    if (!lastResult) await runSimulation(false);
    if (!lastResult || !exportXdiagOutputCSV) return;
    const csv = exportXdiagOutputCSV(lastResult);
    downloadFile(`${(state.meta.wellName || 'xdiag_output1').replace(/[^A-Za-z0-9_-]/g, '_')}_xdiag.csv`, csv, 'text/csv');
  });

  $('btnPrintReport')?.addEventListener('click', async () => {
    if (!lastResult) await runSimulation(false);
    if (lastResult && $('printReportContainer')) {
      $('printReportContainer').innerHTML = buildGRoDPdfReportHTML(lastResult, currentUnitSys);
    }
    window.print();
  });

  $('btnToggleTheme')?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    applyTheme(next, true);
  });
}

function applyTheme(theme, rerenderCharts = false) {
  const isLight = theme === 'light';
  if (isLight) document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;
  const btn = $('btnToggleTheme');
  if (btn) {
    btn.textContent = isLight ? '🌙 Dark' : '☀️ Light';
    btn.setAttribute('aria-pressed', isLight ? 'true' : 'false');
  }
  try { localStorage.setItem('grod_v02_theme', isLight ? 'light' : 'dark'); } catch (_) {}
  if (rerenderCharts && lastResult) {
    renderAllResults(lastResult);
    renderCaseComparison();
  }
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

// Init
let savedTheme = 'dark';
try {
  /* Stored choice wins; first visit follows the OS colour scheme. */
  savedTheme = localStorage.getItem('grod_v02_theme') || localStorage.getItem('srodweb_theme')
    || (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
} catch (_) {}
applyTheme(savedTheme, false);
populateStaticDropdowns();
wireEvents();
writeStateToForm();
initGrodHardwareProfiles();
// (GRoD offline) No automatic solve at start-up: press RUN to simulate.

})(window.GRoD = window.GRoD || {});
