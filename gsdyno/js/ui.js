/* ============================================================================
 * XDIAG Web Workstation UI, Interactive Plotting, Validation & Morphing Engine
 * Connects Parsers, WaveSolver, DeviatedSolver, and Diagnostics cleanly.
 * ========================================================================== */
(function () {
  'use strict';

  const XDiag = window.XDiag || {};
  const { Parsers, WaveSolver, DeviatedSolver, Diagnostics } = XDiag;

  const state = {
    well: null,
    solver: null,
    diag: null,
    viewMode: 'overlay', // 'overlay' | 'side-by-side'
    morphView: 'absolute', // 'absolute' | 'ghost'
    morphDepth: 0,
    morphPlaying: false,
    morphRafId: null,
    morphLastTs: 0,
    mainHitPoints: [],
    pumpHitPoints: []
  };

  const TAPER_COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#a78bfa', '#f472b6', '#fb7185'];

  const STD_TUBING_IDS = {
    '1.660': 1.380,
    '1.900': 1.610,
    '2.063': 1.751,
    '2.375': 1.995,
    '2.875': 2.441,
    '3.500': 2.992,
    '4.000': 3.476,
    '4.500': 3.958
  };

  const STD_ROD_DIAMS = [
    { val: 0.500, label: '0.500" (1/2")' },
    { val: 0.625, label: '0.625" (5/8")' },
    { val: 0.750, label: '0.750" (3/4")' },
    { val: 0.875, label: '0.875" (7/8")' },
    { val: 0.980, label: '0.980" (Fiber)' },
    { val: 1.000, label: '1.000" (1")' },
    { val: 1.125, label: '1.125" (1-1/8")' },
    { val: 1.250, label: '1.250" (1-1/4" SB)' },
    { val: 1.322, label: '1.322" (Electra)' },
    { val: 1.500, label: '1.500" (1-1/2" SB)' },
    { val: 1.625, label: '1.625" (1-5/8" SB)' },
    { val: 1.750, label: '1.750" (1-3/4" SB)' },
    { val: 2.000, label: '2.000" (2" SB)' }
  ];

  function setSelectNumericValue(selectEl, numVal, decimals = 3) {
    const target = Number(numVal);
    const opts = Array.from(selectEl.options);
    let matched = opts.find((o) => Math.abs(parseFloat(o.value) - target) < 0.005);
    if (!matched && Number.isFinite(target) && target > 0) {
      const valStr = target.toFixed(decimals);
      const opt = document.createElement('option');
      opt.value = valStr;
      opt.textContent = `${valStr}" (Custom)`;
      selectEl.appendChild(opt);
      matched = opt;
    }
    if (matched) selectEl.value = matched.value;
  }

  const $ = (id) => document.getElementById(id);

  function fmt(num, digits = 1) {
    if (num === null || num === undefined || !Number.isFinite(Number(num))) return '--';
    return Number(num).toFixed(digits);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* --------------------------------------------------------------------------
   * Tabs & Input Binding
   * ------------------------------------------------------------------------*/
  function initTabs() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        const target = $(btn.dataset.tab);
        if (target) target.classList.add('active');
      });
    });
  }

  function populateFormFromWell(well) {
    $('inWellName').value = well.wellName || 'Unknown Well';
    $('inSPM').value = Number(well.spm || 8).toFixed(2);
    $('inPumpDepth').value = Math.round(well.pumpDepth || 5000);
    $('inTubingPressure').value = Number(well.tubingPressure || 0).toFixed(1);
    $('inCasingPressure').value = Number(well.casingPressure || 0).toFixed(1);
    $('inStuffingBox').value = Number(well.stuffingBoxFriction || 0).toFixed(1);
    $('inRuntime').value = Number(well.runtimeHours || 24).toFixed(1);
    $('inTubingAnchorDepth').value = Math.round(well.tubingAnchorDepth || 0);
    $('inMeasuredStroke').value = Number(well.measuredStroke || 0).toFixed(2);
    $('inTubingAnchored').checked = Boolean(well.tubingAnchored);

    $('inPlungerSize').value = Number(well.plungerSize || 1.75).toFixed(4).replace(/\.?0+$/, '');
    setSelectNumericValue($('inTubingOD'), Number(well.tubingOD || 2.875), 3);
    $('inTubingID').value = Number(well.tubingID || 2.441).toFixed(3);
    $('inFluidLevel').value = Math.round(well.fluidLevel || 0);
    $('inOilAPI').value = Number(well.oilAPI || 35).toFixed(1);
    $('inWaterSPGR').value = Number(well.waterSPGR || 1.03).toFixed(3);
    $('inWaterCut').value = Number(well.waterCut || 0).toFixed(1);
    $('inFluidSPGR').value = Number(well.fluidSPGR || 0.9).toFixed(4);
    $('inKnownPIP').value = well.pumpIntakePressure ? Number(well.pumpIntakePressure).toFixed(1) : '';
    $('inFriction').value = Number(well.friction || 0.2).toFixed(3);
    $('inIncludeBuoyancy').checked = well.includeBuoyancy !== false;

    renderRodTable(well);
    renderSurveyTable(well);
    renderSurfaceTextarea(well);

    const fileName = well.dynaFile || well.wellName || 'Custom Case';
    $('loadedFileLabel').textContent = `Active: ${fileName}`;
    $('cardPointStats').textContent = `${(well.surfaceCard || []).length} pts (${well.ntstepsUpstroke || '?'} up)`;
    autoMatchGbStroke();
  }

  function renderSurfaceTextarea(well) {
    const pts = well.surfaceCard || [];
    $('inSurfaceCSV').value = pts.map((p) => `${p.pos.toFixed(3)}, ${p.load.toFixed(1)}`).join('\n');
  }

  function renderRodTable(well) {
    const tbody = $('rodTable').querySelector('tbody');
    tbody.innerHTML = '';
    const rods = well.rodTapers || [];
    const gradeEntries = Object.entries(Parsers.ROD_GRADES || {});

    let sumLen = 0;
    rods.forEach((r, idx) => {
      sumLen += Number(r.length) || 0;
      const tr = document.createElement('tr');

      const gradeOptions = gradeEntries.map(([k, spec]) => {
        const sel = (r.gradeKey === k) ? 'selected' : '';
        return `<option value="${escapeHtml(k)}" ${sel}>${escapeHtml(spec.label)}</option>`;
      }).join('');

      const dVal = Number(r.diameter || 0.875);
      const hasStdDiam = STD_ROD_DIAMS.some((d) => Math.abs(d.val - dVal) < 0.004);
      const diamList = hasStdDiam ? STD_ROD_DIAMS : [...STD_ROD_DIAMS, { val: dVal, label: `${dVal.toFixed(3)}"` }].sort((a, b) => a.val - b.val);
      const diamOptions = diamList.map((d) => {
        const sel = Math.abs(d.val - dVal) < 0.004 ? 'selected' : '';
        return `<option value="${d.val.toFixed(3)}" ${sel}>${escapeHtml(d.label)}</option>`;
      }).join('');

      tr.innerHTML = `
        <td class="mono">${idx + 1}</td>
        <td><select class="rod-diam">${diamOptions}</select></td>
        <td><input type="number" step="25" class="rod-len" value="${Number(r.length || 1000)}" /></td>
        <td><select class="rod-grade">${gradeOptions}</select></td>
        <td><input type="number" step="0.5" class="rod-e" value="${((Number(r.E) || 30.5e6) / 1e6).toFixed(2)}" /></td>
        <td><input type="number" step="1" class="rod-rho" value="${Number(r.density || 490).toFixed(0)}" /></td>
        <td><input type="number" step="0.02" class="rod-damp" value="${Number(r.frictionCoef ?? well.friction ?? 0.2).toFixed(2)}" /></td>
        <td><button type="button" class="btn btn-sm btn-ghost rod-del" title="Remove">&times;</button></td>
      `;

      tr.querySelector('.rod-diam').addEventListener('change', () => {
        if (state.well.rodTapers[idx]) state.well.rodTapers[idx].weightPerFt = 0;
        syncRodTableToWell();
      });

      tr.querySelector('.rod-grade').addEventListener('change', (ev) => {
        const spec = Parsers.getRodSpec(ev.target.value);
        tr.querySelector('.rod-e').value = (spec.E / 1e6).toFixed(2);
        tr.querySelector('.rod-rho').value = spec.rho.toFixed(0);
        if (state.well.rodTapers[idx]) {
          state.well.rodTapers[idx].weightPerFt = 0;
          state.well.rodTapers[idx].code = spec.code;
        }
        syncRodTableToWell();
      });

      tr.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('change', () => {
          if (inp.classList.contains('rod-rho') && state.well.rodTapers[idx]) {
            state.well.rodTapers[idx].weightPerFt = 0;
          }
          syncRodTableToWell();
        });
      });

      tr.querySelector('.rod-del').addEventListener('click', () => {
        if ((state.well.rodTapers || []).length <= 1) return;
        state.well.rodTapers.splice(idx, 1);
        renderRodTable(state.well);
      });

      tbody.appendChild(tr);
    });

    $('rodTotalLen').textContent = `Total: ${Math.round(sumLen)} ft`;
  }

  function syncRodTableToWell() {
    if (!state.well) return;
    const prevTapers = state.well.rodTapers || [];
    const rows = Array.from($('rodTable').querySelectorAll('tbody tr'));
    let sumLen = 0;
    state.well.rodTapers = rows.map((tr, idx) => {
      const prev = prevTapers[idx] || {};
      const diam = parseFloat(tr.querySelector('.rod-diam').value) || 0.875;
      const len = parseFloat(tr.querySelector('.rod-len').value) || 1000;
      const gradeKey = tr.querySelector('.rod-grade').value;
      const spec = Parsers.getRodSpec(gradeKey);
      const eMpsi = parseFloat(tr.querySelector('.rod-e').value) || (spec.E / 1e6);
      const rho = parseFloat(tr.querySelector('.rod-rho').value) || spec.rho;
      const damp = parseFloat(tr.querySelector('.rod-damp').value);
      sumLen += len;
      return {
        ...prev,
        code: prev.code || spec.code,
        gradeKey,
        label: prev.label || spec.label,
        diameter: diam,
        length: len,
        E: eMpsi * 1e6,
        density: rho,
        frictionCoef: Number.isFinite(damp) ? damp : 0.2
      };
    });
    $('rodTotalLen').textContent = `Total: ${Math.round(sumLen)} ft`;
    if (sumLen > 0) $('inPumpDepth').value = Math.round(sumLen);
  }

  function renderSurveyTable(well) {
    const tbody = $('surveyTable').querySelector('tbody');
    tbody.innerHTML = '';
    const survey = well.survey || [];
    survey.forEach((st, idx) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="mono">${idx + 1}</td>
        <td><input type="number" step="50" class="sv-md" value="${Number(st.md || 0)}" /></td>
        <td><input type="number" step="0.1" class="sv-inc" value="${Number(st.inc || 0)}" /></td>
        <td><input type="number" step="1" class="sv-azi" value="${Number(st.azi || 0)}" /></td>
        <td><button type="button" class="btn btn-sm btn-ghost sv-del">&times;</button></td>
      `;
      tr.querySelectorAll('input').forEach((inp) => inp.addEventListener('change', syncSurveyTableToWell));
      tr.querySelector('.sv-del').addEventListener('click', () => {
        state.well.survey.splice(idx, 1);
        renderSurveyTable(state.well);
      });
      tbody.appendChild(tr);
    });
    $('surveyStats').textContent = `${survey.length} station${survey.length === 1 ? '' : 's'}`;
  }

  function syncSurveyTableToWell() {
    if (!state.well) return;
    const rows = Array.from($('surveyTable').querySelectorAll('tbody tr'));
    state.well.survey = rows.map((tr) => ({
      md: parseFloat(tr.querySelector('.sv-md').value) || 0,
      inc: parseFloat(tr.querySelector('.sv-inc').value) || 0,
      azi: parseFloat(tr.querySelector('.sv-azi').value) || 0
    }));
    $('surveyStats').textContent = `${state.well.survey.length} stations`;
  }

  function readFormIntoWell() {
    const w = state.well || Parsers.createDefaultCase();
    w.wellName = $('inWellName').value.trim() || 'Well';
    w.spm = parseFloat($('inSPM').value) || 8.0;
    w.pumpDepth = parseFloat($('inPumpDepth').value) || 5000;
    w.tubingPressure = parseFloat($('inTubingPressure').value) || 0;
    w.casingPressure = parseFloat($('inCasingPressure').value) || 0;
    w.stuffingBoxFriction = parseFloat($('inStuffingBox').value) || 0;
    w.runtimeHours = parseFloat($('inRuntime').value) || 24;
    w.tubingAnchorDepth = parseFloat($('inTubingAnchorDepth').value) || 0;
    w.measuredStroke = parseFloat($('inMeasuredStroke').value) || 0;
    w.tubingAnchored = $('inTubingAnchored').checked;

    w.plungerSize = parseFloat($('inPlungerSize').value) || 1.75;
    w.tubingOD = parseFloat($('inTubingOD').value) || 2.875;
    w.tubingID = parseFloat($('inTubingID').value) || 2.441;
    w.fluidLevel = parseFloat($('inFluidLevel').value) || 0;
    w.oilAPI = parseFloat($('inOilAPI').value) || 35;
    w.waterSPGR = parseFloat($('inWaterSPGR').value) || 1.03;
    w.waterCut = parseFloat($('inWaterCut').value) || 0;
    w.fluidSPGR = parseFloat($('inFluidSPGR').value) || 0.9;
    const pipVal = parseFloat($('inKnownPIP').value);
    w.pumpIntakePressure = Number.isFinite(pipVal) ? pipVal : 0;
    w.friction = parseFloat($('inFriction').value) || 0.2;
    w.includeBuoyancy = $('inIncludeBuoyancy').checked;

    syncRodTableToWell();
    syncSurveyTableToWell();
    state.well = w;
    return w;
  }

  function applySurfaceTextarea() {
    if (!state.well) return;
    const txt = $('inSurfaceCSV').value.trim();
    const lines = txt.split(/\r?\n/).filter(Boolean);
    const pts = [];
    for (const line of lines) {
      const m = line.split(/[,\t;\s]+/).map(Number).filter(Number.isFinite);
      if (m.length >= 2) pts.push({ pos: m[0], load: m[1] });
    }
    if (pts.length < 4) {
      alert('Please supply at least 4 valid (Position, Load) points.');
      return;
    }
    const norm = Parsers.normalizeSurfaceCard(pts, (state.well.runtimeHours || 24) / 24);
    state.well.surfaceCard = norm.points;
    state.well.ntstepsUpstroke = norm.ntstepsUpstroke;
    state.well.groundTruth = null;
    $('cardPointStats').textContent = `${norm.points.length} pts (${norm.ntstepsUpstroke} up)`;
    runAnalysis();
  }

  /* --------------------------------------------------------------------------
   * Core Solver & Diagnostics Runner
   * ------------------------------------------------------------------------*/
  function runAnalysis() {
    const well = readFormIntoWell();
    const useDeviated = Array.isArray(well.survey) && well.survey.length >= 2 && DeviatedSolver;

    const badge = $('solverModeBadge');
    if (useDeviated) {
      badge.textContent = 'Deviated TEImpred Solver';
      badge.className = 'badge badge-warning';
      state.solver = DeviatedSolver.solveDeviatedWave(well, { totalStations: 28 });
    } else {
      badge.textContent = '12-Harmonic Fourier Solver';
      badge.className = 'badge badge-info';
      state.solver = WaveSolver.solveInverseWave(well, { totalStations: 28 });
    }

    state.diag = Diagnostics.runDiagnostics(state.solver, well);

    // Clamp morph depth & setup taper ticks
    const maxDepth = state.solver.stations[state.solver.stations.length - 1].depth;
    $('morphSlider').min = 0;
    $('morphSlider').max = maxDepth;
    $('morphSlider').step = Math.max(1, Math.round(maxDepth / 250));
    if (state.morphDepth > maxDepth) state.morphDepth = maxDepth;
    $('morphSlider').value = state.morphDepth;

    updateKpis();
    updateDiagnosisPanel();
    renderRodStressTable();
    runGearboxAnalysis();
    updateExpertReportPanel();
    updateValidationPanel();
    renderTaperControls();
    renderDualPlots();
    renderMorphFrame();
  }

  function updateKpis() {
    const m = state.diag.metrics;
    const s = state.solver;
    $('kpiGrossStroke').textContent = `${fmt(m.grossStroke, 2)} in`;
    $('kpiSurfaceStroke').textContent = `Surface: ${fmt(s.surfaceStroke, 2)} in`;
    $('kpiFillage').textContent = `${fmt(m.pumpFillage * 100, 1)} %`;
    $('kpiNetStroke').textContent = `Net Stroke: ${fmt(m.netStroke, 2)} in`;
    $('kpiFluidLoad').textContent = `${Math.round(m.fluidLoad).toLocaleString()} lbf`;
    $('kpiPeakMinLoad').textContent = `Peak/Min: ${Math.round(m.maxPumpLoad)} / ${Math.round(m.minPumpLoad)} lbf`;
    $('kpiPIP').textContent = `${fmt(m.pipPsia, 1)} psia`;
    $('kpiFluidSub').textContent = `Fl.Lvl: ${Math.round(m.fluidLevelFt || 0)} ft (${Math.round(m.fluidOverPumpFt || 0)} ft over pump)`;
    $('kpiNetBPD').textContent = `${fmt(m.netProductionBPD, 1)} BPD`;
    $('kpiTheoBPD').textContent = `Theo: ${fmt(m.theoDisplacementBPD, 1)} BPD • Vol Eff: ${fmt(m.volEffPct || 0, 1)}%`;
    $('kpiMatchScore').textContent = `${state.diag.matchScore10000} / 10000`;
    $('kpiMatchLabel').textContent = state.diag.matchTitle;
  }

  function updateDiagnosisPanel() {
    const d = state.diag;
    const sevClass = d.severity === 'critical' ? 'badge-critical' : (d.severity === 'warning' ? 'badge-warning' : 'badge-normal');
    const sevText = d.severity === 'critical' ? 'Critical' : (d.severity === 'warning' ? 'Warning' : 'Normal');

    $('headerSeverityBadge').className = `badge ${sevClass}`;
    $('headerSeverityBadge').textContent = sevText;
    $('diagSeverityBadge').className = `badge ${sevClass}`;
    $('diagSeverityBadge').textContent = sevText;

    $('primarySummaryBox').textContent = d.primarySummary;

    const fl = $('findingsList');
    fl.innerHTML = '';
    d.findings.forEach((f) => {
      const cls = f.tag === 'Critical' ? 'sev-critical' : (f.tag === 'Warning' ? 'sev-warning' : 'sev-normal');
      const bCls = f.tag === 'Critical' ? 'badge-critical' : (f.tag === 'Warning' ? 'badge-warning' : 'badge-normal');
      const div = document.createElement('div');
      div.className = `finding-card ${cls}`;
      div.innerHTML = `
        <div class="finding-head">
          <span>${escapeHtml(f.msg)}</span>
          <span class="badge ${bCls}">${escapeHtml(f.tag)}</span>
        </div>`;
      fl.appendChild(div);
    });

    const expList = $('explanationList');
    expList.innerHTML = '';
    const sentences = (d.cardExplanation || '')
      .split(/(?<=[.!?])\s+/)
      .filter((s) => s.trim().length > 0);
    sentences.forEach((sent) => {
      const li = document.createElement('li');
      li.textContent = sent;
      expList.appendChild(li);
    });

    const recList = $('recommendationList');
    recList.innerHTML = '';
    (d.recommendations || []).forEach((rec) => {
      const li = document.createElement('li');
      li.textContent = rec;
      recList.appendChild(li);
    });
  }

  function updateExpertReportPanel() {
    const container = $('expertReportSections');
    if (!container || !Diagnostics.buildExpertReport || !state.well || !state.solver || !state.diag) return;
    const report = Diagnostics.buildExpertReport(state.well, state.solver, state.diag, lastGbRun?.analysis || null);
    state.expertReport = report;
    const sec = report.sections;
    const ss = report.surfaceSummary;

    const blocks = [
      { title: 'Downhole Equipment Analysis', lines: sec.downholeEquipmentAnalysis },
      { title: 'Rod Stress Analysis', lines: sec.rodStressAnalysis },
      { title: 'Surface Equipment Analysis', lines: sec.surfaceEquipmentAnalysis },
      { title: 'Input Data Analysis', lines: sec.inputDataAnalysis },
      { title: 'Dynamometer Card Processing Options', lines: sec.dynamometerCardProcessingOptions }
    ];

    container.innerHTML = '';
    blocks.forEach((b) => {
      const card = document.createElement('div');
      card.className = 'finding-card';
      const bodyHtml = (b.lines || []).map(l => `<div style="margin-top:4px;font-size:12.5px;color:var(--text-secondary);line-height:1.45;">${escapeHtml(l)}</div>`).join('');
      card.innerHTML = `<div class="finding-head"><span style="font-weight:700;color:var(--text-primary);">${escapeHtml(b.title)}</span></div>${bodyHtml}`;
      container.appendChild(card);
    });

    const summaryCard = document.createElement('div');
    summaryCard.className = 'finding-card';
    summaryCard.innerHTML = `
      <div class="finding-head"><span style="font-weight:700;color:var(--text-primary);">System &amp; Power Summary</span></div>
      <div style="margin-top:4px;font-size:12px;color:var(--text-secondary);display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:6px;">
        <span>PPRL / MPRL: <strong class="mono">${Math.round(ss.pprl)} / ${Math.round(ss.mprl)} lbs</strong></span>
        <span>MPRL/PPRL: <strong class="mono">${ss.mprlPprlRatio.toFixed(3)}</strong></span>
        <span>PRHP: <strong class="mono">${ss.prhp.toFixed(1)} HP</strong>${ss.plhp ? ` (PLHP ${ss.plhp.toFixed(1)})` : ''}</span>
        <span>System Eff: <strong class="mono">${Math.round(ss.systemEffPct)}%</strong></span>
        <span>Max Rod Load: <strong class="mono">${Math.round(ss.maxRodLoadingPct)}%</strong></span>
        <span>Daily Power: <strong class="mono">${Math.round(ss.dailyKwh)} kWh ($${Math.round(ss.monthlyBill)}/mo)</strong></span>
      </div>`;
    container.appendChild(summaryCard);
  }

  function resampleLoop(pts, nTarget) {
    if (!pts || !pts.length) return [];
    if (pts.length === nTarget) return pts;
    const out = [];
    for (let i = 0; i < nTarget; i++) {
      const f = (i * (pts.length - 1)) / Math.max(1, nTarget - 1);
      const lo = Math.floor(f);
      const hi = Math.min(pts.length - 1, lo + 1);
      const t = f - lo;
      out.push({
        pos: pts[lo].pos * (1 - t) + pts[hi].pos * t,
        load: pts[lo].load * (1 - t) + pts[hi].load * t
      });
    }
    return out;
  }

  function updateValidationPanel() {
    const gt = state.well?.groundTruth;
    const tbody = $('validationTable').querySelector('tbody');
    tbody.innerHTML = '';

    const svBox = $('surveyDiagBox');
    if (state.solver?.surveySummary) {
      svBox.style.display = 'block';
      const ss = state.solver.surveySummary;
      $('surveyDiagDetails').innerHTML =
        `Stations: ${ss.stationCount} &bull; Total MD: ${fmt(ss.totalMD, 0)} ft &bull; Pump TVD: ${fmt(ss.pumpTVD, 1)} ft<br>` +
        `Max Inc: ${fmt(ss.maxInclinationDeg, 1)}&deg; &bull; Max Dogleg: ${fmt(ss.maxDoglegDeg100, 2)} &deg;/100ft &bull; ` +
        `Coulomb Drag: ${Math.round(ss.totalSideDragLbf)} lbf` +
        (ss.forwardSurfaceMatchScore !== null ? ` &bull; Forward Verifier: ${fmt(ss.forwardSurfaceMatchScore, 1)}/10000` : '');
    } else {
      svBox.style.display = 'none';
    }

    const badge = $('gtStatusBadge');
    if (!gt || !gt.pumpCard || !gt.pumpCard.length) {
      badge.textContent = 'No Embedded Ground Truth';
      badge.className = 'badge badge-info';
      $('gtSummaryText').textContent = 'Selected input does not contain pre-computed binary ground truth. Computed KPIs and shape metrics are displayed below.';
      const rows = [
        ['Gross Pump Stroke (in)', fmt(state.diag.metrics.grossStroke, 2), '--', '--'],
        ['Net Stroke (in)', fmt(state.diag.metrics.netStroke, 2), '--', '--'],
        ['Pump Fillage (%)', fmt(state.diag.metrics.pumpFillage * 100, 1), '--', '--'],
        ['Rods Weight in Air (lbf)', Math.round(state.solver.wRodsInAir), '--', '--'],
        ['Rods Weight in Fluid (lbf)', Math.round(state.solver.wRodsInFluid), '--', '--']
      ];
      rows.forEach(([k, c, g, d]) => {
        tbody.insertAdjacentHTML('beforeend', `<tr><td>${k}</td><td class="mono">${c}</td><td class="mono">${g}</td><td class="mono">${d}</td></tr>`);
      });
      return;
    }

    // Curve diff
    const comp = state.solver.pumpCard;
    const gtLoop = gt.pumpCard;
    const cmpA = comp.length === gtLoop.length ? comp : resampleLoop(comp, gtLoop.length);
    let maxPosDiff = 0;
    let maxLoadDiff = 0;
    let sqLoadErr = 0;
    for (let i = 0; i < gtLoop.length; i++) {
      const dp = Math.abs(cmpA[i].pos - gtLoop[i].pos);
      const dl = Math.abs(cmpA[i].load - gtLoop[i].load);
      if (dp > maxPosDiff) maxPosDiff = dp;
      if (dl > maxLoadDiff) maxLoadDiff = dl;
      sqLoadErr += dl * dl;
    }
    const rmseLoad = Math.sqrt(sqLoadErr / gtLoop.length);

    badge.textContent = rmseLoad < 5 ? 'Verified Match' : 'GT Comparison Active';
    badge.className = `badge ${rmseLoad < 5 ? 'badge-normal' : 'badge-warning'}`;
    $('gtSummaryText').textContent =
      `Comparing ${comp.length}-pt reconstructed pump card against saved ${gtLoop.length}-pt XDIAG ground truth.`;

    const m = state.diag.metrics;
    const gtFillPct = gt.XDPumpFillage ? (gt.XDPumpFillage <= 1.5 ? gt.XDPumpFillage * 100 : gt.XDPumpFillage) : null;

    function addDiffRow(label, compVal, gtVal, unit, digits = 2, tolWarn = 2, tolBad = 10) {
      if (gtVal === null || gtVal === undefined || !Number.isFinite(gtVal) || gtVal === 0 && label !== 'Fluid Load (lbf)') {
        tbody.insertAdjacentHTML('beforeend',
          `<tr><td>${label}</td><td class="mono">${fmt(compVal, digits)} ${unit}</td><td class="mono">--</td><td class="mono">--</td></tr>`);
        return;
      }
      const diff = compVal - gtVal;
      const absD = Math.abs(diff);
      const cls = absD <= tolWarn ? 'delta-good' : (absD <= tolBad ? 'delta-warn' : 'delta-bad');
      const sign = diff >= 0 ? '+' : '';
      tbody.insertAdjacentHTML('beforeend',
        `<tr><td>${label}</td><td class="mono">${fmt(compVal, digits)} ${unit}</td><td class="mono">${fmt(gtVal, digits)} ${unit}</td><td class="mono ${cls}">${sign}${fmt(diff, digits)}</td></tr>`);
    }

    tbody.insertAdjacentHTML('beforeend',
      `<tr><td>Curve Max Pos Diff</td><td class="mono" colspan="2">${gtLoop.length} pts point-by-point</td><td class="mono ${maxPosDiff < 0.05 ? 'delta-good' : 'delta-warn'}">${fmt(maxPosDiff, 5)} in</td></tr>`);
    tbody.insertAdjacentHTML('beforeend',
      `<tr><td>Curve Max Load Diff</td><td class="mono" colspan="2">RMS = ${fmt(rmseLoad, 3)} lbf</td><td class="mono ${maxLoadDiff < 5 ? 'delta-good' : 'delta-warn'}">${fmt(maxLoadDiff, 3)} lbf</td></tr>`);

    addDiffRow('Gross Pump Stroke', m.grossStroke, gt.GrossPumpStroke, 'in', 2, 0.1, 0.5);
    addDiffRow('Net Fluid Stroke', m.netStroke, gt.XDNetStroke, 'in', 2, 2.0, 6.0);
    addDiffRow('Pump Fillage', m.pumpFillage * 100, gtFillPct, '%', 1, 3.0, 8.0);
    addDiffRow('Fluid Load Fo', m.fluidLoad, gt.XDFluidLoad, 'lbf', 1, 150, 500);
    addDiffRow('Est. PIP', m.pipPsia, gt.XDPintakeFromLines, 'psia', 1, 25, 80);
    addDiffRow('Net Production', m.netProductionBPD, gt.XDNetProduction, 'BPD', 1, 8, 25);
    addDiffRow('Rod Weight in Air', state.solver.wRodsInAir, gt.WrodsInAir, 'lbf', 0, 50, 200);
  }

  /* --------------------------------------------------------------------------
   * High-DPI Canvas Plotter (Dual Plot + Hover Tooltips + V1/V2/H3/H4)
   * ------------------------------------------------------------------------*/
  function setupHiDPICanvas(canvas) {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(240, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function niceStep(range, targetTicks = 6) {
    if (range <= 0) return 1;
    const raw = range / targetTicks;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    if (norm < 1.5) return 1 * mag;
    if (norm < 3) return 2 * mag;
    if (norm < 7) return 5 * mag;
    return 10 * mag;
  }

  function drawAxes(ctx, pad, plotW, plotH, bounds, xTitle, yTitle) {
    const { minX, maxX, minY, maxY } = bounds;
    ctx.save();
    ctx.strokeStyle = '#1d2b40';
    ctx.lineWidth = 1;
    ctx.font = '11px "Cascadia Mono", Consolas, monospace';
    ctx.fillStyle = '#8aa0bd';

    const stepX = niceStep(maxX - minX, 6);
    const startX = Math.ceil(minX / stepX) * stepX;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let x = startX; x <= maxX + 1e-9; x += stepX) {
      const px = pad.l + ((x - minX) / (maxX - minX)) * plotW;
      ctx.beginPath();
      ctx.moveTo(px, pad.t);
      ctx.lineTo(px, pad.t + plotH);
      ctx.stroke();
      ctx.fillText(Math.abs(x) < 1e-6 ? '0' : Number(x.toPrecision(4)).toString(), px, pad.t + plotH + 6);
    }

    const stepY = niceStep(maxY - minY, 6);
    const startY = Math.ceil(minY / stepY) * stepY;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let y = startY; y <= maxY + 1e-9; y += stepY) {
      const py = pad.t + plotH - ((y - minY) / (maxY - minY)) * plotH;
      ctx.beginPath();
      ctx.moveTo(pad.l, py);
      ctx.lineTo(pad.l + plotW, py);
      ctx.stroke();
      ctx.fillText(Math.round(y).toLocaleString(), pad.l - 7, py);
    }

    // Outer frame
    ctx.strokeStyle = '#334866';
    ctx.strokeRect(pad.l, pad.t, plotW, plotH);

    // Axis titles
    ctx.fillStyle = '#9db0c9';
    ctx.font = '600 11.5px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(xTitle, pad.l + plotW / 2, pad.t + plotH + 34);

    ctx.save();
    ctx.translate(14, pad.t + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'top';
    ctx.fillText(yTitle, 0, 0);
    ctx.restore();
    ctx.restore();
  }

  function computeBounds(pointLists) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    pointLists.forEach((pts) => {
      if (!pts) return;
      pts.forEach((p) => {
        if (p.pos < minX) minX = p.pos;
        if (p.pos > maxX) maxX = p.pos;
        if (p.load < minY) minY = p.load;
        if (p.load > maxY) maxY = p.load;
      });
    });
    if (!Number.isFinite(minX)) return { minX: 0, maxX: 100, minY: 0, maxY: 10000 };
    const dx = Math.max(5, maxX - minX);
    const dy = Math.max(200, maxY - minY);
    return {
      minX: Math.min(0, minX) - dx * 0.06,
      maxX: maxX + dx * 0.06,
      minY: minY - dy * 0.10,
      maxY: maxY + dy * 0.10
    };
  }

  function drawLoopSeries(ctx, pad, plotW, plotH, bounds, pts, color, opts = {}) {
    if (!pts || !pts.length) return [];
    const { minX, maxX, minY, maxY } = bounds;
    const toX = (x) => pad.l + ((x - minX) / (maxX - minX)) * plotW;
    const toY = (y) => pad.t + plotH - ((y - minY) / (maxY - minY)) * plotH;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = opts.lineWidth || 2.3;
    if (opts.dash) ctx.setLineDash(opts.dash);
    ctx.beginPath();
    const mapped = [];
    for (let i = 0; i < pts.length; i++) {
      const px = toX(pts[i].pos);
      const py = toY(pts[i].load);
      mapped.push({ px, py, idx: i, pos: pts[i].pos, load: pts[i].load, name: opts.name || 'Card', color, ntUp: opts.ntUp || Math.floor(pts.length / 2) });
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();

    if (opts.fillAlpha) {
      ctx.globalAlpha = opts.fillAlpha;
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.restore();
    return mapped;
  }

  function drawDiagnosticCursors(ctx, pad, plotW, plotH, bounds, metrics) {
    if (!metrics) return;
    const { minX, maxX, minY, maxY } = bounds;
    const toX = (x) => pad.l + ((x - minX) / (maxX - minX)) * plotW;
    const toY = (y) => pad.t + plotH - ((y - minY) / (maxY - minY)) * plotH;

    ctx.save();
    ctx.strokeStyle = '#f59e0b';
    ctx.fillStyle = '#fbbf24';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([5, 4]);
    ctx.font = '700 10.5px "Cascadia Mono", monospace';

    const vLines = [
      { x: metrics.v1, label: `V1 (${fmt(metrics.v1, 1)}")` },
      { x: metrics.v2, label: `V2 (${fmt(metrics.v2, 1)}")` }
    ];
    vLines.forEach((v, idx) => {
      const px = toX(v.x);
      if (px < pad.l || px > pad.l + plotW) return;
      ctx.beginPath();
      ctx.moveTo(px, pad.t);
      ctx.lineTo(px, pad.t + plotH);
      ctx.stroke();
      ctx.textAlign = idx === 0 ? 'left' : 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(v.label, px + (idx === 0 ? 4 : -4), pad.t + 6);
    });

    const hLines = [
      { y: metrics.h3, label: `H3 (${Math.round(metrics.h3)} lbf)` },
      { y: metrics.h4, label: `H4 (${Math.round(metrics.h4)} lbf)` }
    ];
    hLines.forEach((h, idx) => {
      const py = toY(h.y);
      if (py < pad.t || py > pad.t + plotH) return;
      ctx.beginPath();
      ctx.moveTo(pad.l, py);
      ctx.lineTo(pad.l + plotW, py);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.textBaseline = idx === 0 ? 'bottom' : 'top';
      ctx.fillText(h.label, pad.l + plotW - 6, py + (idx === 0 ? -3 : 3));
    });
    ctx.restore();
  }

  function renderDualPlots() {
    if (!state.well || !state.solver || !state.diag) return;
    const showNoTubing = $('chkTubingStretch').checked;
    const showGT = $('chkGroundTruth').checked && Boolean(state.well.groundTruth?.pumpCard?.length);
    const showRef = $('chkRefLines').checked;
    const grid = $('canvasGrid');
    const wrapPump = $('wrapPumpOnly');

    const pad = { l: 64, r: 18, t: 20, b: 42 };
    const surfPts = state.well.surfaceCard;
    const pumpPts = state.diag.rawCard;
    const noTubingPts = state.diag.noTubingCard;
    const gtPts = state.well.groundTruth?.pumpCard || null;
    const ntUp = state.solver.ntstepsUpstroke;

    if (state.viewMode === 'side-by-side') {
      grid.classList.add('side-by-side');
      wrapPump.style.display = 'block';

      // Canvas 1: Surface Card
      const c1 = setupHiDPICanvas($('canvasMainPlot'));
      const pw1 = c1.w - pad.l - pad.r, ph1 = c1.h - pad.t - pad.b;
      c1.ctx.clearRect(0, 0, c1.w, c1.h);
      const b1 = computeBounds([surfPts]);
      drawAxes(c1.ctx, pad, pw1, ph1, b1, 'Polished Rod Position (in)', 'Surface Load (lbf)');
      state.mainHitPoints = drawLoopSeries(c1.ctx, pad, pw1, ph1, b1, surfPts, '#38bdf8', { name: 'Surface Card', ntUp, fillAlpha: 0.08 });

      // Canvas 2: Pump Card + cursors + optional overlays
      const c2 = setupHiDPICanvas($('canvasPumpOnly'));
      const pw2 = c2.w - pad.l - pad.r, ph2 = c2.h - pad.t - pad.b;
      c2.ctx.clearRect(0, 0, c2.w, c2.h);
      const b2 = computeBounds([pumpPts, showNoTubing ? noTubingPts : null, showGT ? gtPts : null]);
      drawAxes(c2.ctx, pad, pw2, ph2, b2, 'Plunger Position (in)', 'Downhole Pump Load (lbf)');
      let hits2 = [];
      hits2 = hits2.concat(drawLoopSeries(c2.ctx, pad, pw2, ph2, b2, pumpPts, '#22c55e', { name: 'Predicted Pump Card', ntUp, fillAlpha: 0.1 }));
      if (showNoTubing) {
        hits2 = hits2.concat(drawLoopSeries(c2.ctx, pad, pw2, ph2, b2, noTubingPts, '#a78bfa', { name: 'Tubing-Corrected Card', ntUp, lineWidth: 1.9 }));
      }
      if (showGT) {
        hits2 = hits2.concat(drawLoopSeries(c2.ctx, pad, pw2, ph2, b2, gtPts, '#f472b6', { name: 'Saved Ground Truth', ntUp, dash: [6, 4], lineWidth: 2 }));
      }
      if (showRef) drawDiagnosticCursors(c2.ctx, pad, pw2, ph2, b2, state.diag.metrics);
      state.pumpHitPoints = hits2;
    } else {
      grid.classList.remove('side-by-side');
      wrapPump.style.display = 'none';

      const c1 = setupHiDPICanvas($('canvasMainPlot'));
      const pw = c1.w - pad.l - pad.r, ph = c1.h - pad.t - pad.b;
      c1.ctx.clearRect(0, 0, c1.w, c1.h);
      const b = computeBounds([surfPts, pumpPts, showNoTubing ? noTubingPts : null, showGT ? gtPts : null]);
      drawAxes(c1.ctx, pad, pw, ph, b, 'Position (in)', 'Load (lbf)');

      let hits = [];
      hits = hits.concat(drawLoopSeries(c1.ctx, pad, pw, ph, b, surfPts, '#38bdf8', { name: 'Surface Card', ntUp, fillAlpha: 0.06 }));
      hits = hits.concat(drawLoopSeries(c1.ctx, pad, pw, ph, b, pumpPts, '#22c55e', { name: 'Predicted Pump Card', ntUp, fillAlpha: 0.10 }));
      if (showNoTubing) {
        hits = hits.concat(drawLoopSeries(c1.ctx, pad, pw, ph, b, noTubingPts, '#a78bfa', { name: 'Tubing-Corrected Card', ntUp, lineWidth: 1.9 }));
      }
      if (showGT) {
        hits = hits.concat(drawLoopSeries(c1.ctx, pad, pw, ph, b, gtPts, '#f472b6', { name: 'Saved Ground Truth', ntUp, dash: [6, 4], lineWidth: 2 }));
      }
      if (showRef) drawDiagnosticCursors(c1.ctx, pad, pw, ph, b, state.diag.metrics);
      state.mainHitPoints = hits;
      state.pumpHitPoints = [];
    }
  }

  function bindPlotTooltip(canvasId, tooltipId, getHits) {
    const canvas = $(canvasId);
    const tip = $(tooltipId);
    canvas.addEventListener('mousemove', (ev) => {
      const pts = getHits();
      if (!pts || !pts.length) { tip.style.display = 'none'; return; }
      const rect = canvas.getBoundingClientRect();
      const mx = ev.clientX - rect.left;
      const my = ev.clientY - rect.top;

      let best = null, bestD2 = 324; // 18px radius
      for (let i = 0; i < pts.length; i++) {
        const dx = pts[i].px - mx;
        const dy = pts[i].py - my;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; best = pts[i]; }
      }
      if (!best) { tip.style.display = 'none'; return; }

      const phase = best.idx < best.ntUp ? 'Upstroke' : 'Downstroke';
      tip.innerHTML = `
        <div style="font-weight:700;color:${best.color};">${escapeHtml(best.name)}</div>
        <div class="mono">Pos: <b>${best.pos.toFixed(2)} in</b></div>
        <div class="mono">Load: <b>${Math.round(best.load).toLocaleString()} lbf</b></div>
        <div style="color:#98abc4;">Phase: ${phase} (pt #${best.idx + 1})</div>
      `;
      tip.style.display = 'block';
      const left = Math.min(rect.width - 185, Math.max(8, best.px + 12));
      const top = Math.min(rect.height - 85, Math.max(8, best.py - 12));
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
    });
    canvas.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  }

  /* --------------------------------------------------------------------------
   * Surface-to-Pump Depth Morphing Studio
   * ------------------------------------------------------------------------*/
  function renderTaperControls() {
    const stations = state.solver?.stations || [];
    if (!stations.length) return;
    const totalDepth = stations[stations.length - 1].depth || 1;
    const ticksDiv = $('taperTicks');
    ticksDiv.innerHTML = '';

    const boundaries = state.solver.taperBoundaries || [];
    boundaries.forEach((tb) => {
      const pct = Math.max(0, Math.min(100, (tb.depth / totalDepth) * 100));
      const span = document.createElement('span');
      span.className = 'taper-tick';
      span.style.left = `${pct}%`;
      span.textContent = `${Math.round(tb.depth)} ft`;
      span.title = `Jump to Taper #${tb.taperIndex + 1} bottom (${tb.diameter}" @ ${tb.depth} ft)`;
      span.addEventListener('click', () => {
        state.morphPlaying = false;
        updateMorphPlayButton();
        state.morphDepth = tb.depth;
        $('morphSlider').value = tb.depth;
        renderMorphFrame();
      });
      ticksDiv.appendChild(span);
    });

    // Taper proportional bar
    const bar = $('taperDiagramBar');
    bar.innerHTML = '';
    const rods = WaveSolver.normalizeTapers(state.well);
    const sumLen = rods.reduce((s, r) => s + r.length, 0) || 1;
    rods.forEach((r, idx) => {
      const seg = document.createElement('div');
      seg.className = 'taper-seg';
      seg.style.width = `${(r.length / sumLen) * 100}%`;
      seg.style.background = TAPER_COLORS[idx % TAPER_COLORS.length];
      seg.textContent = `${r.diameter}"`;
      seg.title = `Taper ${idx + 1}: ${r.diameter}" x ${Math.round(r.length)} ft (${r.label || r.gradeKey})`;
      bar.appendChild(seg);
    });
    const pin = document.createElement('div');
    pin.id = 'taperCursorPin';
    pin.className = 'taper-cursor-pin';
    bar.appendChild(pin);
  }

  function interpolateStationAtDepth(depth) {
    const stations = state.solver?.stations || [];
    if (!stations.length) return null;
    if (depth <= stations[0].depth) return stations[0];
    const last = stations[stations.length - 1];
    if (depth >= last.depth) return last;

    let lo = 0;
    for (let i = 0; i < stations.length - 1; i++) {
      if (depth >= stations[i].depth && depth <= stations[i + 1].depth) {
        lo = i;
        break;
      }
    }
    const s0 = stations[lo];
    const s1 = stations[lo + 1];
    const span = Math.max(1e-6, s1.depth - s0.depth);
    const t = (depth - s0.depth) / span;

    const points = s0.points.map((p, idx) => ({
      pos: p.pos * (1 - t) + s1.points[idx].pos * t,
      load: p.load * (1 - t) + s1.points[idx].load * t
    }));

    return {
      depth,
      tvd: (s0.tvd !== undefined && s1.tvd !== undefined) ? (s0.tvd * (1 - t) + s1.tvd * t) : undefined,
      taperDiameter: s1.taperDiameter,
      taperMaterial: s1.taperMaterial,
      remainingRodWeight: s0.remainingRodWeight * (1 - t) + s1.remainingRodWeight * t,
      stroke: s0.stroke * (1 - t) + s1.stroke * t,
      minLoad: s0.minLoad * (1 - t) + s1.minLoad * t,
      maxLoad: s0.maxLoad * (1 - t) + s1.maxLoad * t,
      doglegDeg100: s1.doglegDeg100,
      sideForce: s1.sideForce,
      points
    };
  }

  function normalizeLoop01(pts) {
    const pMin = Math.min(...pts.map((p) => p.pos));
    const pMax = Math.max(...pts.map((p) => p.pos));
    const lMin = Math.min(...pts.map((p) => p.load));
    const lMax = Math.max(...pts.map((p) => p.load));
    const dp = Math.max(1e-6, pMax - pMin);
    const dl = Math.max(1e-6, lMax - lMin);
    return pts.map((p) => ({ pos: (p.pos - pMin) / dp, load: (p.load - lMin) / dl }));
  }

  function renderMorphFrame() {
    const stations = state.solver?.stations || [];
    if (!stations.length) return;
    const totalDepth = stations[stations.length - 1].depth || 1;
    const st = interpolateStationAtDepth(state.morphDepth);
    if (!st) return;

    // Live telemetry readouts
    $('roDepth').textContent = `${Math.round(st.depth)} ft`;
    $('roTaper').textContent = `${st.taperDiameter}" (${st.taperMaterial})`;
    $('roRemWeight').textContent = `${Math.round(st.remainingRodWeight).toLocaleString()} lbf`;
    $('roStroke').textContent = `${fmt(st.stroke, 2)} in`;
    $('roPeak').textContent = `${Math.round(st.maxLoad).toLocaleString()} lbf`;
    $('roMin').textContent = `${Math.round(st.minLoad).toLocaleString()} lbf`;

    const pin = $('taperCursorPin');
    if (pin) pin.style.left = `${Math.max(0, Math.min(100, (st.depth / totalDepth) * 100))}%`;

    const extra = $('roSurveyExtra');
    if (st.tvd !== undefined) {
      extra.style.display = 'block';
      extra.textContent = `TVD: ${fmt(st.tvd, 1)} ft | Dogleg: ${fmt(st.doglegDeg100, 2)} deg/100ft | Side Force: ${Math.round(st.sideForce || 0)} lbf`;
    } else {
      extra.style.display = 'none';
    }

    const { ctx, w, h } = setupHiDPICanvas($('canvasMorph'));
    const pad = { l: 64, r: 18, t: 20, b: 42 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;
    ctx.clearRect(0, 0, w, h);

    const sSurf = stations[0];
    const sPump = stations[stations.length - 1];

    if (state.morphView === 'absolute') {
      const absBounds = computeBounds([sSurf.points, sPump.points]);
      drawAxes(ctx, pad, pw, ph, absBounds, 'Position @ z (in)', 'Axial Load @ z (lbf)');
      drawLoopSeries(ctx, pad, pw, ph, absBounds, sSurf.points, 'rgba(56, 189, 248, 0.28)', { dash: [4, 4], lineWidth: 1.4 });
      drawLoopSeries(ctx, pad, pw, ph, absBounds, sPump.points, 'rgba(34, 197, 94, 0.28)', { dash: [4, 4], lineWidth: 1.4 });
      drawLoopSeries(ctx, pad, pw, ph, absBounds, st.points, '#38bdf8', { lineWidth: 2.6, fillAlpha: 0.12 });
    } else {
      const normBounds = { minX: -0.06, maxX: 1.06, minY: -0.08, maxY: 1.08 };
      drawAxes(ctx, pad, pw, ph, normBounds, 'Normalized Stroke Fraction (0..1)', 'Normalized Load Fraction (0..1)');
      drawLoopSeries(ctx, pad, pw, ph, normBounds, normalizeLoop01(sSurf.points), 'rgba(56, 189, 248, 0.34)', { dash: [5, 4], lineWidth: 1.5 });
      drawLoopSeries(ctx, pad, pw, ph, normBounds, normalizeLoop01(sPump.points), 'rgba(34, 197, 94, 0.36)', { dash: [5, 4], lineWidth: 1.5 });
      drawLoopSeries(ctx, pad, pw, ph, normBounds, normalizeLoop01(st.points), '#fbbf24', { lineWidth: 2.6, fillAlpha: 0.13 });
    }

    // Subtle HUD badge in top right of canvas
    ctx.save();
    ctx.font = '700 11.5px "Cascadia Mono", monospace';
    ctx.fillStyle = '#e7eef8';
    ctx.textAlign = 'right';
    ctx.fillText(`z = ${Math.round(st.depth)} / ${Math.round(totalDepth)} ft (${Math.round((st.depth / totalDepth) * 100)}%)`, w - 26, pad.t + 16);
    ctx.restore();
  }

  function updateMorphPlayButton() {
    $('btnMorphPlay').innerHTML = state.morphPlaying ? '&#10074;&#10074; Pause' : '&#9654; Play';
  }

  function stepMorphAnimation(ts) {
    if (!state.morphPlaying) return;
    if (!state.morphLastTs) state.morphLastTs = ts;
    const dt = Math.min(0.1, (ts - state.morphLastTs) / 1000);
    state.morphLastTs = ts;

    const stations = state.solver?.stations || [];
    const maxDepth = stations.length ? stations[stations.length - 1].depth : 0;
    const speed = parseFloat($('selMorphSpeed').value) || 1;
    const durationSec = 5.5 / speed;
    state.morphDepth += (maxDepth / durationSec) * dt;

    if (state.morphDepth >= maxDepth) {
      if ($('chkMorphLoop').checked) {
        state.morphDepth = 0;
      } else {
        state.morphDepth = maxDepth;
        state.morphPlaying = false;
        updateMorphPlayButton();
      }
    }
    $('morphSlider').value = state.morphDepth;
    renderMorphFrame();
    if (state.morphPlaying) state.morphRafId = requestAnimationFrame(stepMorphAnimation);
  }

  /* --------------------------------------------------------------------------
   * File Drop / Picker & Demo Case Loader
   * ------------------------------------------------------------------------*/
  function handleFileObject(file) {
    if (!file) return;
    const lower = file.name.toLowerCase();
    const isBinary = lower.endsWith('.xdg') || lower.endsWith('.rdg') || lower.endsWith('.dns');
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = Parsers.parseDynoFile(reader.result, file.name);
        state.well = parsed;
        state.morphDepth = 0;
        populateFormFromWell(parsed);
        runAnalysis();
      } catch (err) {
        alert(`Could not parse ${file.name}: ${err.message}`);
      }
    };
    if (isBinary) reader.readAsArrayBuffer(file);
    else reader.readAsText(file);
  }

  function loadSelectedDemo() {
    const key = $('demoSelect').value;
    const demo = Parsers.loadDemoCase(key);
    state.well = demo;
    state.morphDepth = 0;
    populateFormFromWell(demo);
    runAnalysis();
  }

  function initEvents() {
    initTabs();

    $('btnLoadDemo').addEventListener('click', loadSelectedDemo);
    $('demoSelect').addEventListener('change', loadSelectedDemo);
    $('btnRunDiag').addEventListener('click', runAnalysis);
    $('btnApplyEdits').addEventListener('click', runAnalysis);
    $('btnApplySurfacePts').addEventListener('click', applySurfaceTextarea);

    $('btnAddRod').addEventListener('click', () => {
      if (!state.well) return;
      state.well.rodTapers.push({ gradeKey: 'api-d', label: 'D (API Steel)', diameter: 0.75, length: 1000, E: 30.5e6, density: 490, frictionCoef: 0.2 });
      renderRodTable(state.well);
    });

    $('inTubingOD').addEventListener('change', (ev) => {
      const key = Number(ev.target.value).toFixed(3);
      if (STD_TUBING_IDS[key]) {
        $('inTubingID').value = STD_TUBING_IDS[key].toFixed(3);
      }
    });

    $('btnAddSurvey').addEventListener('click', () => {
      if (!state.well) return;
      const sv = state.well.survey || [];
      const lastMd = sv.length ? sv[sv.length - 1].md : 0;
      const lastInc = sv.length ? sv[sv.length - 1].inc : 0;
      const lastAzi = sv.length ? sv[sv.length - 1].azi : 0;
      sv.push({ md: lastMd + 500, inc: lastInc, azi: lastAzi });
      state.well.survey = sv;
      renderSurveyTable(state.well);
    });

    $('btnClearSurvey').addEventListener('click', () => {
      if (!state.well) return;
      state.well.survey = [];
      renderSurveyTable(state.well);
      runAnalysis();
    });

    // View mode & toggles
    $('btnViewOverlay').addEventListener('click', () => {
      state.viewMode = 'overlay';
      $('btnViewOverlay').classList.add('active');
      $('btnViewSideBySide').classList.remove('active');
      renderDualPlots();
    });
    $('btnViewSideBySide').addEventListener('click', () => {
      state.viewMode = 'side-by-side';
      $('btnViewSideBySide').classList.add('active');
      $('btnViewOverlay').classList.remove('active');
      renderDualPlots();
    });

    ['chkTubingStretch', 'chkGroundTruth', 'chkRefLines'].forEach((id) => {
      $(id).addEventListener('change', renderDualPlots);
    });

    // Morph Studio controls
    $('btnMorphViewAbs').addEventListener('click', () => {
      state.morphView = 'absolute';
      $('btnMorphViewAbs').classList.add('active');
      $('btnMorphViewGhost').classList.remove('active');
      $('morphViewDesc').innerHTML = 'Absolute Load shifts down as suspended rod weight above depth <em>z</em> is shed.';
      renderMorphFrame();
    });
    $('btnMorphViewGhost').addEventListener('click', () => {
      state.morphView = 'ghost';
      $('btnMorphViewGhost').classList.add('active');
      $('btnMorphViewAbs').classList.remove('active');
      $('morphViewDesc').innerHTML = 'Normalized View shows Surface &amp; Pump ghost outlines while morphing active card shape.';
      renderMorphFrame();
    });

    $('morphSlider').addEventListener('input', (ev) => {
      state.morphPlaying = false;
      updateMorphPlayButton();
      state.morphDepth = parseFloat(ev.target.value) || 0;
      renderMorphFrame();
    });

    $('btnMorphPlay').addEventListener('click', () => {
      state.morphPlaying = !state.morphPlaying;
      updateMorphPlayButton();
      if (state.morphPlaying) {
        state.morphLastTs = 0;
        const stations = state.solver?.stations || [];
        const maxDepth = stations.length ? stations[stations.length - 1].depth : 0;
        if (state.morphDepth >= maxDepth) state.morphDepth = 0;
        state.morphRafId = requestAnimationFrame(stepMorphAnimation);
      }
    });

    $('btnMorphReset').addEventListener('click', () => {
      state.morphPlaying = false;
      updateMorphPlayButton();
      state.morphDepth = 0;
      $('morphSlider').value = 0;
      renderMorphFrame();
    });

    // Drag & Drop zone
    const dz = $('dropZone');
    const fi = $('fileInput');
    dz.addEventListener('click', () => fi.click());
    dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } });
    fi.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) handleFileObject(e.target.files[0]);
      fi.value = '';
    });
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('drag-over');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) handleFileObject(e.dataTransfer.files[0]);
    });

    bindPlotTooltip('canvasMainPlot', 'tooltipMain', () => state.mainHitPoints);
    bindPlotTooltip('canvasPumpOnly', 'tooltipPump', () => state.pumpHitPoints);

    window.addEventListener('resize', () => {
      renderDualPlots();
      renderMorphFrame();
      if (lastGbRun) {
        const GBCharts = window.GSDyno?.GBCharts;
        if (GBCharts) {
          GBCharts.drawChartLoadPos('chartLoadPos', 'chartLoadPosOverlay', lastGbRun.positions, lastGbRun.loads, lastGbRun.analysis.split, lastGbRun.analysis.results, lastGbRun.analysis.summary.structLoad);
          GBCharts.drawChartTorqueAngle('chartTorqueAngle', 'chartTorqueAngleOverlay', lastGbRun.analysis.results, lastGbRun.analysis.summary.gbRating);
        }
      }
    });
  }

  /* --------------------------------------------------------------------------
   * GSDyno-Suite: Rod Taper Stress & % Goodman Table
   * ------------------------------------------------------------------------*/
  function renderRodStressTable() {
    const tbody = document.querySelector('#rodStressTable tbody');
    const badge = $('rodStressBadge');
    if (!tbody || !Diagnostics.computeRodTaperStress) return;
    const rows = Diagnostics.computeRodTaperStress(state.well, state.solver);
    tbody.innerHTML = '';
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="muted-note">No rod tapers defined.</td></tr>';
      badge.className = 'badge badge-info';
      badge.textContent = 'No Data';
      return;
    }

    let maxGoodman = 0;
    let sfUsed = 0.9;
    rows.forEach((r) => {
      sfUsed = r.serviceFactor || sfUsed;
      if (r.goodmanPct > maxGoodman) maxGoodman = r.goodmanPct;
      const cls = r.goodmanPct > 100 ? 'delta-bad' : (r.goodmanPct > 85 ? 'delta-warn' : 'delta-good');
      const botCls = r.botMinStress < 0 ? 'delta-warn' : '';
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="mono">#${r.index}</td>
        <td class="mono">${r.grade}</td>
        <td class="mono">${r.isSinker ? '@' : ''}${r.diameter.toFixed(3)}"</td>
        <td class="mono">${Math.round(r.length)}</td>
        <td class="mono">${Math.round(r.peakStress).toLocaleString()}</td>
        <td class="mono">${Math.round(r.minStress).toLocaleString()}</td>
        <td class="mono ${botCls}">${Math.round(r.botMinStress).toLocaleString()}</td>
        <td class="mono ${cls}">${r.goodmanPct.toFixed(1)}%</td>
      `;
      tbody.appendChild(tr);
    });
    const noteEl = $('rodStressNote');
    if (noteEl) {
      noteEl.innerHTML = `API Modified Goodman (<span class="mono">SF = ${sfUsed.toFixed(2)}</span>) at top of each taper. <span class="mono">@</span> Sinker bar stress uses elevator-neck diameter (7/8" or 1"). Values &gt; 100% indicate overstressed sections.`;
    }

    if (maxGoodman > 100) {
      badge.className = 'badge badge-critical';
      badge.textContent = `Overstressed (${maxGoodman.toFixed(0)}%)`;
    } else if (maxGoodman > 85) {
      badge.className = 'badge badge-warning';
      badge.textContent = `High Stress (${maxGoodman.toFixed(0)}%)`;
    } else {
      badge.className = 'badge badge-normal';
      badge.textContent = `OK (${maxGoodman.toFixed(0)}%)`;
    }
  }

  /* --------------------------------------------------------------------------
   * GSDyno-Suite: Shared-DB Gearbox, 4-Slot Counterbalance & Quick CBE
   * ------------------------------------------------------------------------*/
  let lastGbRun = null;
  let cbUiInited = false;

  const CBAL_SLOT_COLORS = ['#f59e0b', '#38bdf8', '#22c55e', '#a78bfa'];
  const cbUi = {
    gb: { key: null, slots: null },
    qb: { key: null, slots: null }
  };

  function showDbToast(msg, kind = 'ok') {
    const el = $('dbToast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'db-toast' + (kind === 'warn' ? ' warn' : kind === 'err' ? ' err' : '');
    el.style.display = 'block';
  }

  /* ---- Shared 4-slot CBal helpers (db/cbal-model.js) ---- */
  function cbalLib() {
    return window.SuiteCBal || null;
  }

  function cbCrankSelectId(prefix) {
    return prefix === 'gb' ? 'gbCrankId' : 'qbCrankId';
  }

  function cbSlotWrapId(prefix) {
    return prefix + 'CbSlots';
  }

  function cbMasters(crankCid) {
    const CB = cbalLib();
    const cbal = CB && crankCid != null ? CB.cbalFor(crankCid) : null;
    return cbal ? (cbal.masters || []) : [];
  }

  function defaultCbSlots(masters) {
    const list = masters || [];
    const pick = list.find((m) => /^ORO$/i.test(m.id)) || list.find((m) => Number(m.weight) > 0) || list[0];
    return Array.from({ length: 4 }, (_, i) => ({
      masterId: i === 0 && pick ? pick.mid : 0,
      auxId: 0,
      move: null
    }));
  }

  function ensureCbSlots(prefix) {
    const st = cbUi[prefix];
    if (!Array.isArray(st.slots) || st.slots.length !== 4) {
      st.slots = Array.from({ length: 4 }, () => ({ masterId: 0, auxId: 0, move: null }));
    }
    return st.slots;
  }

  function normalizeCbSlots(prefix, masters) {
    const slots = ensureCbSlots(prefix);
    slots.forEach((slot) => {
      const master = (masters || []).find((m) => String(m.mid) === String(slot.masterId)) || null;
      if (!master) {
        slot.masterId = 0;
        slot.auxId = 0;
        slot.move = null;
        return;
      }
      if (slot.auxId && !(master.aux || []).some((a) => String(a.aid) === String(slot.auxId))) {
        slot.auxId = 0;
      }
      if (slot.move != null) {
        const mv = Number(slot.move);
        // Keep negative / beyond-travel values; the DB math evaluates them and
        // the UI flags them instead of silently clamping them to 0..maxMove.
        slot.move = Number.isFinite(mv) ? mv : null;
      }
    });
    return slots;
  }

  function populateCbCrankSelect(prefix, preserveVal) {
    const sel = $(cbCrankSelectId(prefix));
    if (!sel) return;
    const CB = cbalLib();
    if (!CB || typeof CB.crankOptions !== 'function') {
      sel.innerHTML = '<option value="">Shared DB not loaded</option>';
      return;
    }
    const HP = window.HardwareProfiles;
    const options = CB.crankOptions();
    const prevRaw = preserveVal !== undefined && preserveVal !== null && String(preserveVal) !== ''
      ? String(preserveVal)
      : String(sel.value || '');
    const cLabel = (info) => `${info.id}${info.mfr ? ' — ' + info.mfr : ''}${info.moment != null ? ` (M ${info.moment})` : ''}`;
    let entries;
    if (HP && typeof HP.filterItems === 'function') {
      entries = HP.filterItems('cranks', options, {
        getId: (o) => String(o.value),
        getLabel: (o) => o.label,
        getAltIds: (o) => {
          const info = CB.crankInfo ? CB.crankInfo(o.value) : null;
          return info && info.id ? [String(info.id)] : [];
        },
        selectedId: prevRaw,
        lookupSelected: (id) => {
          const info = CB.crankInfo ? CB.crankInfo(id) : null;
          if (!info) return null;
          const hit = options.find((o) => String(o.value) === String(info.cid));
          return hit || { value: String(info.cid), label: cLabel(info) };
        },
        currentTag: ' (Current)'
      }).items;
    } else {
      entries = options.map((o) => ({ value: String(o.value), label: o.label, external: false }));
    }
    sel.innerHTML = entries.map((e) => {
      const ext = e.external ? ' data-hwp-external="1"' : '';
      return `<option value="${escapeHtml(e.value)}"${ext}>${escapeHtml(e.label)}</option>`;
    }).join('');
    let canon = prevRaw;
    if (prevRaw && CB.crankInfo) {
      const info = CB.crankInfo(prevRaw);
      if (info) canon = String(info.cid);
    }
    if (prevRaw && entries.some((e) => String(e.value) === canon)) sel.value = canon;
    else if (prevRaw && entries.some((e) => String(e.value) === prevRaw)) sel.value = prevRaw;
  }

  function populateCbCrankSelects(preserveMap) {
    const map = preserveMap && typeof preserveMap === 'object' ? preserveMap : {};
    ['gb', 'qb'].forEach((prefix) => populateCbCrankSelect(prefix, map[prefix]));
  }

  function updateCbCrankNote(prefix, text) {
    const note = $(prefix === 'gb' ? 'gbCrankNote' : 'qbCrankNote');
    if (note) note.textContent = text;
  }

  function renderCbSlots(prefix, opts = {}) {
    const wrap = $(cbSlotWrapId(prefix));
    if (!wrap) return;
    const CB = cbalLib();
    const sel = $(cbCrankSelectId(prefix));
    const crank = CB ? CB.crankInfo(sel ? sel.value : '') : null;
    if (!CB || !crank) {
      wrap.innerHTML = '<div class="muted-note" style="margin:6px 0;">Shared equipment database (db/suite-db.js) is not loaded.</div>';
      return;
    }
    const masters = cbMasters(crank.cid);
    const slots = normalizeCbSlots(prefix, masters);
    const showMove = opts.showMove !== false;

    wrap.innerHTML = slots.map((slot, i) => {
      const master = masters.find((m) => String(m.mid) === String(slot.masterId)) || null;
      const masterOpts = cbMasterOptionsHtml(masters, slot.masterId);
      const auxOpts = cbAuxOptionsHtml(master, slot.auxId);
      const maxMove = master ? (Number(master.maxMove) || 0) : 0;
      const moveVal = slot.move == null ? '' : slot.move;
      const info = master
        ? `<strong>${escapeHtml(master.id)}</strong> - ${master.weight == null ? '?' : Number(master.weight).toLocaleString()} lb - DCG ${master.dcg}" - max move ${maxMove}"`
        : 'No master weight selected';
      const gridCols = showMove
        ? 'minmax(0,1.25fr) minmax(0,1.1fr) minmax(0,0.65fr)'
        : 'minmax(0,1.2fr) minmax(0,1.1fr)';
      return `
        <div class="cbal-slot-row" style="padding:7px 0;border-top:1px solid var(--border);">
          <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:3px;">
            <strong style="font-size:12px;color:${CBAL_SLOT_COLORS[i]};">Slot ${i + 1}</strong>
            <span class="muted-note" id="${prefix}_m_info${i}" style="margin:0;">${info}</span>
          </div>
          <div style="display:grid;grid-template-columns:${gridCols};gap:8px;align-items:end;">
            <div class="field"><label for="${prefix}_m_master${i}">Master weight</label><select id="${prefix}_m_master${i}" data-cb-prefix="${prefix}" data-cb-slot="${i}" data-cb-kind="master">${masterOpts}</select></div>
            <div class="field"><label for="${prefix}_m_aux${i}">Auxiliary weight</label><select id="${prefix}_m_aux${i}" data-cb-prefix="${prefix}" data-cb-slot="${i}" data-cb-kind="aux"${master ? '' : ' disabled'}>${auxOpts}</select></div>
            ${showMove ? `<div class="field"><label for="${prefix}_m_move${i}">Existing move (in)</label><input type="number" id="${prefix}_m_move${i}" data-cb-prefix="${prefix}" data-cb-slot="${i}" data-cb-kind="move" step="0.1" value="${moveVal}" placeholder="0" ${master ? '' : 'disabled'} title="Existing slide distance: 0 = outermost, max ${maxMove} in (negative = outside outermost)" /></div>` : ''}
          </div>
        </div>`;
    }).join('');
  }

  function setCbCrank(prefix, crankRef, opts = {}) {
    const CB = cbalLib();
    if (!CB) return false;
    const sel = $(cbCrankSelectId(prefix));
    const info = CB.crankInfo(crankRef);
    if (!sel || !info) return false;
    const val = String(info.cid);
    if (!Array.from(sel.options).some((o) => o.value === val)) populateCbCrankSelect(prefix, val);
    if (!Array.from(sel.options).some((o) => o.value === val)) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = `${info.id}${info.mfr ? ' — ' + info.mfr : ''} (CID ${info.cid})`;
      sel.appendChild(opt);
    }
    sel.value = val;
    const st = cbUi[prefix];
    if (st.key !== val || opts.reset) {
      st.key = val;
      st.slots = defaultCbSlots(cbMasters(info.cid));
      renderCbSlots(prefix, { showMove: prefix === 'gb' });
    } else if (!$(cbSlotWrapId(prefix))?.children.length) {
      renderCbSlots(prefix, { showMove: prefix === 'gb' });
    }
    return true;
  }

  function applyUnitToCbCrank(prefix, unit) {
    const CB = cbalLib();
    const sel = $(cbCrankSelectId(prefix));
    if (!CB) {
      updateCbCrankNote(prefix, 'Shared equipment database (db/suite-db.js) is not loaded.');
      return;
    }
    const unitCrankInfo = unit && unit.crankCid != null ? CB.crankInfo(unit.crankCid) : null;
    if (unitCrankInfo) {
      setCbCrank(prefix, unitCrankInfo.cid);
      updateCbCrankNote(prefix, `Matched from unit: ${unitCrankInfo.id} (CID ${unitCrankInfo.cid}, bare crank moment ${Math.round(Number(unitCrankInfo.moment) || 0).toLocaleString()} in-lbf).`);
      return;
    }
    if (!sel) return;
    if (!cbUi[prefix].key || !sel.value) {
      const def = CB.crankInfo('94110B') || CB.crankInfo(sel.options[0] && sel.options[0].value);
      if (def) setCbCrank(prefix, def.cid);
    } else if (!$(cbSlotWrapId(prefix))?.children.length) {
      renderCbSlots(prefix, { showMove: prefix === 'gb' });
    }
    const rawLabel = unit ? (unit.crankLabelRaw || unit.crankType || '') : '';
    updateCbCrankNote(prefix, rawLabel
      ? `Unit crank "${rawLabel}" has no CBal geometry match - choose a crank model above.`
      : 'Unit has no crank label - choose a crank model above.');
  }

  function readCbSlots(prefix, includeMove) {
    const slots = ensureCbSlots(prefix);
    const CB = cbalLib();
    const sel = $(cbCrankSelectId(prefix));
    const info = CB ? CB.crankInfo(sel ? sel.value : '') : null;
    if (!info) return slots;
    for (let i = 0; i < 4; i++) {
      const mSel = $(`${prefix}_m_master${i}`);
      if (!mSel) continue;
      const masterId = Number(mSel.value) || 0;
      const auxSel = $(`${prefix}_m_aux${i}`);
      const auxId = auxSel ? (Number(auxSel.value) || 0) : 0;
      let move = null;
      if (includeMove) {
        const moveEl = $(`${prefix}_m_move${i}`);
        const raw = moveEl ? String(moveEl.value ?? '').trim() : '';
        if (raw !== '') {
          const n = parseFloat(raw);
          if (Number.isFinite(n)) move = n;
        }
      }
      slots[i] = { masterId, auxId, move };
    }
    cbUi[prefix].slots = slots;
    return slots;
  }

  function wireCbSlotEvents(prefix, rerun) {
    const wrap = $(cbSlotWrapId(prefix));
    if (!wrap || wrap.dataset.cbWired === '1') return;
    wrap.dataset.cbWired = '1';
    const handle = (e, commit) => {
      const t = e.target;
      if (!t || t.dataset?.cbPrefix !== prefix) return;
      const kind = t.dataset.cbKind;
      const i = Number(t.dataset.cbSlot);
      if (!Number.isInteger(i) || i < 0 || i >= 4) return;
      const CB = cbalLib();
      const sel = $(cbCrankSelectId(prefix));
      const crank = CB ? CB.crankInfo(sel ? sel.value : '') : null;
      if (!crank) return;
      const slots = ensureCbSlots(prefix);
      const finish = () => {
        rerun();
      };
      if (kind === 'master') {
        if (!commit) return;
        const mid = Number(t.value) || 0;
        slots[i].masterId = mid;
        slots[i].auxId = 0;
        renderCbSlots(prefix, { showMove: prefix === 'gb' });
        finish();
        return;
      }
      if (kind === 'aux') {
        if (!commit) return;
        slots[i].auxId = Number(t.value) || 0;
        finish();
        return;
      }
      if (kind === 'move') {
        const raw = String(t.value ?? '').trim();
        if (raw === '') {
          slots[i].move = null;
        } else {
          const n = parseFloat(raw);
          slots[i].move = Number.isFinite(n) ? n : null;
        }
        if (commit && slots[i].move != null) t.value = String(slots[i].move);
        finish();
      }
    };
    wrap.addEventListener('change', (e) => handle(e, true));
    wrap.addEventListener('input', (e) => {
      if (e.target?.dataset?.cbKind === 'move') handle(e, false);
    });
  }

  function initCbUi() {
    if (cbUiInited) return;
    cbUiInited = true;
    populateCbCrankSelects();
    wireCbSlotEvents('gb', () => runGearboxAnalysis());
    wireCbSlotEvents('qb', () => updateQuickCbe());

    $('gbCrankId')?.addEventListener('change', (e) => {
      const CB = cbalLib();
      const info = CB ? CB.crankInfo(e.target.value) : null;
      if (!info) return;
      setCbCrank('gb', info.cid);
      updateCbCrankNote('gb', `Manual crank selection: ${info.id} (CID ${info.cid}, bare crank moment ${Math.round(Number(info.moment) || 0).toLocaleString()} in-lbf).`);
      runGearboxAnalysis();
    });
    $('qbCrankId')?.addEventListener('change', (e) => {
      const CB = cbalLib();
      const info = CB ? CB.crankInfo(e.target.value) : null;
      if (!info) return;
      setCbCrank('qb', info.cid);
      updateCbCrankNote('qb', `Manual crank selection: ${info.id} (CID ${info.cid}, bare crank moment ${Math.round(Number(info.moment) || 0).toLocaleString()} in-lbf).`);
      updateQuickCbe();
    });
  }

  function gbUnitOptionLabel(u) {
    return [u && u.unitKey, u && u.unitDesc, u && u.mfr]
      .map((v) => String(v == null ? '' : v).trim())
      .filter(Boolean)
      .join(' — ');
  }

  function populateUnitSelect(selId, searchId, placeholderText, preserveVal) {
    const GBDatabase = window.GSDyno?.GBDatabase;
    const sel = $(selId);
    if (!GBDatabase || !sel) return;
    const allUnits = GBDatabase.getUnits();
    const prevRaw = preserveVal !== undefined && preserveVal !== null && String(preserveVal) !== ''
      ? String(preserveVal)
      : String(sel.value || '');
    const q = String($(searchId)?.value || '').trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    let matched = allUnits;
    if (tokens.length) {
      matched = allUnits.filter((u) => {
        const hay = [u.unitKey, u.unitId, u.unitDesc, u.mfr, u.crankType, u.crankLabelRaw]
          .filter(Boolean).join(' ').toLowerCase();
        return tokens.every((tok) => hay.includes(tok));
      });
      if (!matched.length) matched = allUnits;
    }
    const HP = window.HardwareProfiles;
    let entries;
    if (HP && typeof HP.filterItems === 'function') {
      // UI filter only: never mutates allUnits. Current/imported unit outside the
      // active profile (or outside the search text) is injected and kept selected.
      entries = HP.filterItems('units', matched, {
        getId: (u) => String(u.unitKey),
        getLabel: (u) => gbUnitOptionLabel(u),
        getAltIds: (u) => [u.unitId, u.unitDesc].filter(Boolean),
        selectedId: prevRaw,
        lookupSelected: (id) => {
          const target = HP.normUnitKey(id);
          if (!target) return null;
          return allUnits.find((u) => HP.normUnitKey(u.unitKey) === target
            || HP.normUnitKey(u.unitId) === target
            || HP.normUnitKey(u.unitDesc) === target) || null;
        },
        currentTag: ' (Current)'
      }).items;
    } else {
      entries = matched.map((u) => ({
        value: String(u.unitKey),
        label: gbUnitOptionLabel(u),
        external: false
      }));
    }
    sel.innerHTML = '';
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = placeholderText || '-- Select Pumping Unit --';
    sel.appendChild(ph);
    for (const entry of entries) {
      const opt = document.createElement('option');
      opt.value = entry.value;
      opt.textContent = entry.label;
      if (entry.external) opt.dataset.hwpExternal = '1';
      sel.appendChild(opt);
    }
    if (prevRaw) {
      const match = entries.find((e) => String(e.value) === prevRaw)
        || (HP && typeof HP.normUnitKey === 'function'
          ? entries.find((e) => HP.normUnitKey(e.value) === HP.normUnitKey(prevRaw))
          : null);
      if (match) sel.value = String(match.value);
    }
  }

  function populateGbDropdowns() {
    const GBDatabase = window.GSDyno?.GBDatabase;
    if (!GBDatabase) return;

    const units = GBDatabase.getUnits();
    const summary = GBDatabase.getSummary();

    const badge = $('dbStatusBadge');
    if (badge) {
      badge.textContent = `${summary.unitCount} Units (${summary.source})`;
    }

    initCbUi();

    populateUnitSelect('gbUnitSize', 'gbUnitSearch', '-- Select Pumping Unit --');
    populateUnitSelect('qbUnitSize', 'qbUnitSearch', '-- Select Pumping Unit --');
    const gbUnitSel0 = $('gbUnitSize');
    if (gbUnitSel0 && !gbUnitSel0.value && !$('gbUnitSearch')?.value && units.length > 0) {
      const firstKey = String(units[0].unitKey);
      // Only auto-select the first catalog unit when it is actually visible in the
      // profile-filtered option list; never set a value that is absent from the select.
      if (Array.from(gbUnitSel0.options).some((o) => o.value === firstKey)) {
        gbUnitSel0.value = firstKey;
      }
    }

    const admStrokeUnit = $('admStrokeUnitKey');
    if (admStrokeUnit) {
      admStrokeUnit.innerHTML = '';
      units.forEach((u) => {
        const opt = document.createElement('option');
        opt.value = u.unitKey;
        opt.textContent = u.unitKey;
        admStrokeUnit.appendChild(opt);
      });
    }

    onGbUnitChange();
    onQbUnitChange();
  }

  /* ---- Scoped Hardware Profiles (js/hardware-profiles.js + hardware-profiles-ui.js) ----
   * UI filter only: full master catalogs stay loaded for analysis, hydration and imports.
   */
  function gsdynoHardwareCatalogProvider() {
    const normLabel = (raw) => String(raw || '').trim().toUpperCase();
    const normCrankKey = (raw) => String(raw || '').toUpperCase().replace(/\s+CRANKS?$/, '').trim();
    const mapCranks = (CB) => (typeof CB.crankOptions === 'function' ? CB.crankOptions() : []).map((o) => {
      const info = CB.crankInfo ? CB.crankInfo(o.value) : null;
      const rawLabel = String((info && info.id) || o.label || '').split(' — ')[0].trim();
      const mfr = info && info.mfr ? String(info.mfr).trim() : '';
      const moment = info && info.moment != null
        ? `${Math.round(Number(info.moment) || 0).toLocaleString()} in-lb bare`
        : '';
      return {
        id: String(o.value),
        label: o.label,
        meta: [
          info && info.cid != null ? `CID ${info.cid}` : `CID ${o.value}`,
          mfr,
          moment
        ].filter(Boolean).join(' · '),
        groupKey: normLabel(rawLabel),
        groupLabel: rawLabel
      };
    });
    return {
      units() {
        const GBDatabase = window.GSDyno?.GBDatabase;
        if (!GBDatabase || typeof GBDatabase.getUnits !== 'function') return undefined;
        return GBDatabase.getUnits().map((u) => {
          const label = gbUnitOptionLabel(u);
          return {
            id: String(u.unitKey),
            label,
            meta: [
              u.gbRating ? `GB ${Math.round(Number(u.gbRating) / 1000)}k` : '',
              u.structLoad ? `Struct ${Math.round(Number(u.structLoad))} lb` : ''
            ].filter(Boolean).join(' · '),
            groupKey: String(u.unitKey || '').trim().toUpperCase(),
            groupLabel: label,
            crankKey: normCrankKey(u.crankType || u.crankId || '')
          };
        });
      },
      cranks() {
        const CB = cbalLib();
        if (!CB || typeof CB.crankOptions !== 'function') return undefined;
        const list = mapCranks(CB);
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
          groupLabel: String(m.id || '').trim()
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
          groupLabel: String(a.id || '').trim()
        }));
      }
    };
  }
  if (window.GSDyno) window.GSDyno.hardwareCatalogProvider = gsdynoHardwareCatalogProvider;

  function refreshHardwareProfileDropdowns() {
    // Re-filter lists in place, preserving every current/imported selection.
    ['gb', 'qb'].forEach((prefix) => {
      const selId = prefix === 'gb' ? 'gbUnitSize' : 'qbUnitSize';
      const searchId = prefix === 'gb' ? 'gbUnitSearch' : 'qbUnitSearch';
      const sel = $(selId);
      if (sel) populateUnitSelect(selId, searchId, '-- Select Pumping Unit --', sel.value);
    });
    ['gb', 'qb'].forEach((prefix) => {
      const sel = $(cbCrankSelectId(prefix));
      if (sel) populateCbCrankSelect(prefix, sel.value);
    });
    const CB = cbalLib();
    if (CB && typeof CB.crankInfo === 'function') {
      ['gb', 'qb'].forEach((prefix) => {
        const crankSel = $(cbCrankSelectId(prefix));
        if ($(cbSlotWrapId(prefix)) && CB.crankInfo(crankSel ? crankSel.value : '')) {
          renderCbSlots(prefix, { showMove: prefix === 'gb' });
        }
      });
    }
    const gbSum = lastGbRun?.analysis?.summary;
    if (gbSum) updateRecommendedCwMovement(gbSum);
  }

  let hardwareProfileUiInited = false;
  function initHardwareProfileUi() {
    if (hardwareProfileUiInited) return;
    hardwareProfileUiInited = true;
    const UI = window.HardwareProfilesUI;
    const HP = window.HardwareProfiles;
    const provider = gsdynoHardwareCatalogProvider();
    if (UI && typeof UI.mountInlineBar === 'function') {
      UI.mountInlineBar($('gbHwProfileBar'), {
        selectId: 'gbHwProfileSelect',
        chkId: 'gbHwShowAll',
        catalog: provider
      });
      UI.mountInlineBar($('qbHwProfileBar'), {
        selectId: 'qbHwProfileSelect',
        chkId: 'qbHwShowAll',
        catalog: provider,
        compact: true
      });
    }
    if (HP && typeof HP.onChange === 'function') {
      HP.onChange(() => refreshHardwareProfileDropdowns());
    }
  }

  function onGbUnitChange() {
    const GBDatabase = window.GSDyno?.GBDatabase;
    if (!GBDatabase) return;
    const unitKey = $('gbUnitSize').value;
    const slSelect = $('gbStrokeLength');
    slSelect.innerHTML = '<option value="">-- Select Stroke --</option>';
    if (!unitKey) return;
    const unit = GBDatabase.getUnit(unitKey) || null;
    const strokes = GBDatabase.getStrokes(unitKey);
    strokes.forEach((s, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = `${Number(s.sl).toFixed(1)}" (R=${s.r}")`;
      opt.dataset.sl = s.sl;
      opt.dataset.r = s.r;
      slSelect.appendChild(opt);
    });
    applyUnitToCbCrank('gb', unit);
    autoMatchGbStroke();
  }

  function autoMatchGbStroke() {
    const slSelect = $('gbStrokeLength');
    const note = $('gbStrokeMatchNote');
    if (!slSelect || slSelect.options.length <= 1) {
      if (note) note.textContent = '';
      return;
    }
    const cardStroke = state.well?.measuredStroke || state.solver?.surfaceStroke || parseFloat($('inMeasuredStroke')?.value) || 0;
    if (cardStroke > 0) {
      let bestIdx = 1;
      let bestDiff = Infinity;
      for (let i = 1; i < slSelect.options.length; i++) {
        const sl = parseFloat(slSelect.options[i].dataset.sl);
        const diff = Math.abs(sl - cardStroke);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      slSelect.selectedIndex = bestIdx;
      const matchedSl = slSelect.options[bestIdx].dataset.sl;
      if (note) {
        note.textContent = `Card stroke: ${cardStroke.toFixed(1)}" - matched to ${Number(matchedSl).toFixed(1)}"`;
      }
    } else if (slSelect.selectedIndex <= 0) {
      slSelect.selectedIndex = 1;
      if (note) note.textContent = '';
    }
  }

  function runGearboxAnalysis() {
    const GBDatabase = window.GSDyno?.GBDatabase;
    const GBSolver = window.GSDyno?.GBSolver;
    const GBCharts = window.GSDyno?.GBCharts;
    if (!GBDatabase || !GBSolver || !GBCharts || !state.well?.surfaceCard?.length) return;

    const inputPU = state.well.pumpingUnit;
    const hasInputPU = inputPU && inputPU.A > 0 && inputPU.P > 0 && inputPU.C > 0 &&
      inputPU.I > 0 && inputPU.K > 0 && inputPU.R > 0 && inputPU.kinematicStroke > 0 &&
      inputPU.gearboxRating > 0 && inputPU.structRating > 0;
    const unitKey = $('gbUnitSize').value;
    const selectedUnit = GBDatabase.getUnit(unitKey);
    let unit = selectedUnit;
    const slSelect = $('gbStrokeLength');
    const slOpt = slSelect.options[slSelect.selectedIndex];
    let stroke = slOpt && slOpt.dataset.sl ? { sl: parseFloat(slOpt.dataset.sl), r: parseFloat(slOpt.dataset.r) } : null;
    const statusBadge = $('gbStatusBadge');

    if ((!unit || !stroke) && !hasInputPU) {
      if (statusBadge) {
        statusBadge.className = 'badge badge-info';
        statusBadge.textContent = 'Select Unit & Stroke';
      }
      return;
    }

    let canRecommendMovement = true;
    if (hasInputPU) {
      const normalize = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const inputIds = [inputPU.unitID, inputPU.api, inputPU.name].map(normalize).filter(Boolean);
      const selectedIds = [selectedUnit?.unitKey, selectedUnit?.unitDesc].map(normalize).filter(Boolean);
      canRecommendMovement = inputIds.some((id) => selectedIds.includes(id));
      // XDIAG binary files contain the actual unit geometry and ratings. Use
      // those values for this card instead of a merely similar dropdown unit.
      unit = {
        ...(selectedUnit || {}),
        unitKey: inputPU.unitID || selectedUnit?.unitKey,
        unitDesc: inputPU.api || inputPU.name || selectedUnit?.unitDesc,
        A: inputPU.A, P: inputPU.P, C: inputPU.C, I: inputPU.I, K: inputPU.K,
        gbRating: inputPU.gearboxRating * 1000,
        structLoad: inputPU.structRating * 100,
        B_Unbal: inputPU.unbalance,
        crankEffect: canRecommendMovement ? selectedUnit?.crankEffect || 0 : 0,
        crankLength: canRecommendMovement ? selectedUnit?.crankLength || 0 : 0
      };
      stroke = { sl: inputPU.kinematicStroke, r: inputPU.R };
    }

    const CB = cbalLib();
    const crank = CB ? CB.crankInfo($('gbCrankId')?.value) : null;
    const slots = readCbSlots('gb', true);
    const existingSlots = slots.map((s) => ({ masterId: s.masterId, auxId: s.auxId, move: s.move == null ? 0 : s.move }));
    const fileCbMoment = state.well.counterbalance;
    let existingM;
    if (CB && crank) {
      // The 4-slot Counterbalance UI defines the existing counterbalance moment
      // (0 move = outermost, inward reduces arm), overriding any moment in a loaded card.
      existingM = CB.evaluate(crank.cid, existingSlots).existingM;
    } else if (hasInputPU && fileCbMoment?.entered && Number.isFinite(fileCbMoment.val3) && Math.abs(fileCbMoment.val3) > 1) {
      existingM = fileCbMoment.val3;
    } else {
      existingM = unit?.crankEffect || 0;
    }
    const rotation = hasInputPU ? inputPU.crankRot : (parseInt($('gbRotation').value, 10) || -1);

    const positions = state.well.surfaceCard.map((p) => p.pos);
    const loads = state.well.surfaceCard.map((p) => p.load);
    const spm = Number(state.well.spm) || 5;

    const analysis = GBSolver.runTorqueAnalysis({ positions, loads, spm, unit, stroke, rotation, existingM });
    if (!analysis) return;
    analysis.summary.canRecommendMovement = canRecommendMovement;

    lastGbRun = { positions, loads, analysis };
    const s = analysis.summary;

    const currPct = s.gbLoading * 100;
    const optPct = s.gbLoadingOpt * 100;
    $('kpiGbLoadCurr').textContent = `${currPct.toFixed(1)} %`;
    $('kpiGbLoadCurr').style.color = currPct > 80 ? '#f87171' : currPct > 60 ? '#fbbf24' : '#4ade80';
    $('kpiGbPeakCurr').textContent = `Peak Torque: ${Math.round(s.peakCurrentSigned).toLocaleString()} in-lb`;

    $('kpiGbLoadOpt').textContent = `${optPct.toFixed(1)} %`;
    $('kpiGbPeakOpt').textContent = `Opt. Torque: ${Math.round(s.peakOptSigned).toLocaleString()} in-lb`;

    $('kpiGbClf').textContent = s.clf.toFixed(2);
    $('kpiGbCbeOpt').textContent = `Opt. Moment: ${Math.round(Math.abs(s.M_optimized)).toLocaleString()} in-lb`;

    $('kpiGbMotorHp').textContent = `${s.motorPowerHp.toFixed(1)} hp`;
    $('kpiGbPrHp').textContent = `PR Power: ${s.prPowerHp.toFixed(1)} hp`;

    if (statusBadge) {
      if (currPct > 100) {
        statusBadge.className = 'badge badge-critical';
        statusBadge.textContent = `Overloaded (${currPct.toFixed(0)}%)${hasInputPU ? ' — XDIAG file unit' : ''}`;
      } else if (currPct > 80) {
        statusBadge.className = 'badge badge-warning';
        statusBadge.textContent = `High GB Load (${currPct.toFixed(0)}%)${hasInputPU ? ' — XDIAG file unit' : ''}`;
      } else {
        statusBadge.className = 'badge badge-normal';
        statusBadge.textContent = `Balanced (${currPct.toFixed(0)}%)${hasInputPU ? ' — XDIAG file unit' : ''}`;
      }
    }

    updateRecommendedCwMovement(s);

    GBCharts.drawChartLoadPos('chartLoadPos', 'chartLoadPosOverlay', positions, loads, analysis.split, analysis.results, s.structLoad);
    GBCharts.drawChartTorqueAngle('chartTorqueAngle', 'chartTorqueAngleOverlay', analysis.results, s.gbRating);
  }

  function syncGbPinControls() {
    const pinMode = !!$('gbRecPinMode')?.checked;
    const fields = $('gbRecPinFields');
    if (fields) fields.style.display = pinMode ? 'flex' : 'none';
    const aSel = $('gbRecPinSlotA');
    const bSel = $('gbRecPinSlotB');
    if (aSel && bSel && aSel.value === bSel.value) {
      const a = Number(aSel.value) || 0;
      bSel.value = String((a + 1) % 4);
    }
  }

  function readGbPinConfig() {
    const pinMode = !!$('gbRecPinMode')?.checked;
    let a = Number($('gbRecPinSlotA')?.value);
    let b = Number($('gbRecPinSlotB')?.value);
    if (!Number.isInteger(a) || a < 0 || a > 3) a = 0;
    if (!Number.isInteger(b) || b < 0 || b > 3) b = 1;
    if (b === a) b = (a + 1) % 4;
    return { pinMode, a, b };
  }

  function cbMasterOptionsHtml(masters, selectedId) {
    const fmtWt = (w) => (w == null ? '?' : Number(w).toLocaleString());
    const list = Array.isArray(masters) ? masters : [];
    const HP = window.HardwareProfiles;
    const selRaw = selectedId === null || selectedId === undefined ? '' : String(selectedId);
    const sel = selRaw === '0' ? '' : selRaw;
    const labelFn = (m) => `${m.id} - ${fmtWt(m.weight)} lb @ DCG ${m.dcg}" (max ${m.maxMove}")`;
    let entries;
    if (HP && typeof HP.filterItems === 'function') {
      entries = HP.filterItems('masterWeights', list, {
        getId: (m) => String(m.mid),
        getLabel: labelFn,
        selectedId: sel,
        skipValues: ['0'],
        currentTag: ' (Current)'
      }).items;
    } else {
      entries = list.map((m) => ({ value: String(m.mid), label: labelFn(m), external: false }));
    }
    return [
      `<option value="0"${!sel ? ' selected' : ''}>None</option>`,
      ...entries.map((e) => {
        const isSel = sel && String(e.value) === sel ? ' selected' : '';
        const ext = e.external ? ' data-hwp-external="1"' : '';
        return `<option value="${escapeHtml(e.value)}"${isSel}${ext}>${escapeHtml(e.label)}</option>`;
      })
    ].join('');
  }

  function cbAuxOptionsHtml(master, selectedId) {
    const fmtWt = (w) => (w == null ? '?' : Number(w).toLocaleString());
    const auxList = master && !master.isNone && master.aux ? master.aux : [];
    const HP = window.HardwareProfiles;
    const selRaw = selectedId === null || selectedId === undefined ? '' : String(selectedId);
    const sel = selRaw === '0' ? '' : selRaw;
    const labelFn = (a) => `${a.id} - ${fmtWt(a.weight)} lb @ DCG ${a.dcg}"`;
    let entries;
    if (HP && typeof HP.filterItems === 'function') {
      entries = HP.filterItems('auxWeights', auxList, {
        getId: (a) => String(a.aid),
        getLabel: labelFn,
        selectedId: sel,
        skipValues: ['0'],
        currentTag: ' (Current)'
      }).items;
    } else {
      entries = auxList.map((a) => ({ value: String(a.aid), label: labelFn(a), external: false }));
    }
    return [
      `<option value="0"${!sel ? ' selected' : ''}>None</option>`,
      ...entries.map((e) => {
        const isSel = sel && String(e.value) === sel ? ' selected' : '';
        const ext = e.external ? ' data-hwp-external="1"' : '';
        return `<option value="${escapeHtml(e.value)}"${isSel}${ext}>${escapeHtml(e.label)}</option>`;
      })
    ].join('');
  }

  function updateRecommendedCwMovement(summary) {
    const CB = cbalLib();
    const body = $('gbRecBody');
    const summaryEl = $('gbRecSummary');
    const warnEl = $('gbCwWarning');
    if (!body) return;

    const crank = CB ? CB.crankInfo($('gbCrankId')?.value) : null;
    if (!CB || !crank) {
      body.innerHTML = '<tr><td colspan="6" class="muted-note">Shared CBal database (db/suite-db.js + db/cbal-model.js) is not loaded.</td></tr>';
      if (summaryEl) summaryEl.textContent = '';
      if (warnEl) warnEl.style.display = 'none';
      return;
    }

    syncGbPinControls();
    const pin = readGbPinConfig();
    const slots = readCbSlots('gb', true);
    const masters = cbMasters(crank.cid);
    const pinIs = (i) => pin.pinMode && (i === pin.a || i === pin.b);
    const solveSlots = slots.map((s, i) => {
      let move = null;
      if (pinIs(i)) {
        const pinInputId = i === pin.a ? 'gbRecPinMoveA' : 'gbRecPinMoveB';
        const raw = String($(pinInputId)?.value ?? '').trim();
        const fallback = s.move == null ? 0 : Number(s.move);
        const n = raw === '' ? fallback : parseFloat(raw);
        move = Number.isFinite(n) ? n : fallback;
      }
      return { masterId: s.masterId, auxId: s.auxId, move };
    });
    const target = Math.abs(Number(summary?.M_optimized) || 0);
    const solved = CB.solve(crank.cid, solveSlots, target);
    const hasAny = slots.some((s) => masters.some((m) => String(m.mid) === String(s.masterId)));
    const fmtLb = (n) => Math.round(Number(n) || 0).toLocaleString();

    const rows = solved.rows.map((r, i) => {
      const slot = slots[i] || { masterId: 0, auxId: 0, move: null };
      const m = r.master && !r.master.isNone ? r.master : null;
      const exVal = slot.move == null ? '' : escapeHtml(String(slot.move));
      const recMove = Number(r.move) || 0;
      const maxMove = m ? (Number(m.maxMove) || 0) : 0;
      const beyond = m ? recMove > maxMove + 1e-9 : Math.abs(recMove) > 1e-9;
      const recColor = recMove < -1e-9 ? '#f87171' : beyond ? '#fbbf24' : 'inherit';
      const recTag = pinIs(i) ? ' <span class="muted-note">(set)</span>' : '';
      const outTag = recMove < -1e-9
        ? ' <span class="muted-note">(negative - outside outer)</span>'
        : beyond ? ` <span class="muted-note">(&gt; max ${maxMove.toFixed(2)} in)</span>` : '';
      return `<tr>
        <td><strong style="color:${CBAL_SLOT_COLORS[i]}">Slot ${i + 1}</strong></td>
        <td><select data-gb-rec-kind="master" data-gb-rec-slot="${i}" aria-label="Slot ${i + 1} master weight">${cbMasterOptionsHtml(masters, slot.masterId)}</select></td>
        <td><select data-gb-rec-kind="aux" data-gb-rec-slot="${i}" aria-label="Slot ${i + 1} auxiliary weight"${m ? '' : ' disabled'}>${cbAuxOptionsHtml(m, slot.auxId)}</select></td>
        <td class="num"><input type="number" step="0.1" data-gb-rec-kind="move" data-gb-rec-slot="${i}" value="${exVal}" placeholder="0" ${m ? '' : 'disabled'} style="width:86px;text-align:right;" aria-label="Slot ${i + 1} existing move" /></td>
        <td class="num"><strong style="color:${recColor};">${recMove.toFixed(2)} in</strong>${recTag}${outTag}</td>
        <td class="num">${fmtLb(r.moment)}</td>
      </tr>`;
    }).join('');

    body.innerHTML = rows || '<tr><td colspan="6" class="muted-note">Select master weights to configure counterbalance slots.</td></tr>';
    if (summaryEl) {
      const pinTxt = pin.pinMode
        ? ` | Fixed: Slot ${pin.a + 1}, Slot ${pin.b + 1} (other slots solved)`
        : '';
      summaryEl.textContent = `Target total moment: ${fmtLb(target)} in-lb (${(target / 1000).toFixed(1)} M) | Achievable: ${fmtLb(solved.minM)} - ${fmtLb(solved.maxM)} in-lb | Solved total: ${fmtLb(solved.existingM)} in-lb (${(solved.existingM / 1000).toFixed(1)} M)${pinTxt}`;
    }
    if (warnEl) {
      let msg = '';
      if (!hasAny) {
        msg = 'Select at least one master counterweight to compute recommended movement.';
      } else if (solved.negative) {
        msg = 'One or more recommended moves are negative — the weight would have to sit outside the outermost position (arm > DCG). The values are shown as calculated for reference, not disabled.';
      } else if (solved.outOfRange) {
        msg = 'One or more recommended moves exceed the physical slide travel with the selected weights. The values are shown as calculated for reference, not disabled.';
      } else if (!solved.feasible) {
        if (target > solved.maxM + 0.5) {
          msg = `Target moment is above the maximum achievable (${fmtLb(solved.maxM)} in-lb) with the selected weights — add counterweight.`;
        } else if (target < solved.minM - 0.5) {
          msg = `Target moment is below the minimum achievable (${fmtLb(solved.minM)} in-lb) at full inward travel — remove weight.`;
        } else {
          msg = 'Target moment cannot be reached with the selected counterweights.';
        }
      }
      warnEl.textContent = msg;
      warnEl.style.display = msg ? 'block' : 'none';
    }
  }

  function wireGbRecControls() {
    const body = $('gbRecBody');
    if (body && body.dataset.gbRecWired !== '1') {
      body.dataset.gbRecWired = '1';
      body.addEventListener('change', (e) => {
        const t = e.target;
        const kind = t?.dataset?.gbRecKind;
        if (!kind) return;
        const i = Number(t.dataset.gbRecSlot);
        if (!Number.isInteger(i) || i < 0 || i >= 4) return;
        const slots = readCbSlots('gb', true);
        if (kind === 'master') {
          slots[i].masterId = Number(t.value) || 0;
          slots[i].auxId = 0;
        } else if (kind === 'aux') {
          slots[i].auxId = Number(t.value) || 0;
        } else if (kind === 'move') {
          const raw = String(t.value ?? '').trim();
          if (raw === '') {
            slots[i].move = null;
          } else {
            const n = parseFloat(raw);
            slots[i].move = Number.isFinite(n) ? n : null;
          }
        }
        cbUi.gb.slots = slots;
        renderCbSlots('gb', { showMove: true });
        runGearboxAnalysis();
      });
    }

    const pinMode = $('gbRecPinMode');
    if (pinMode && pinMode.dataset.wired !== '1') {
      pinMode.dataset.wired = '1';
      pinMode.addEventListener('change', () => {
        syncGbPinControls();
        const sum = lastGbRun?.analysis?.summary;
        if (sum) updateRecommendedCwMovement(sum);
      });
    }
    ['gbRecPinSlotA', 'gbRecPinSlotB'].forEach((id) => {
      const el = $(id);
      if (!el || el.dataset.wired === '1') return;
      el.dataset.wired = '1';
      el.addEventListener('change', () => {
        syncGbPinControls();
        const sum = lastGbRun?.analysis?.summary;
        if (sum) updateRecommendedCwMovement(sum);
      });
    });
    ['gbRecPinMoveA', 'gbRecPinMoveB'].forEach((id) => {
      const el = $(id);
      if (!el || el.dataset.wired === '1') return;
      el.dataset.wired = '1';
      const onMove = () => {
        const sum = lastGbRun?.analysis?.summary;
        if (sum) updateRecommendedCwMovement(sum);
      };
      el.addEventListener('input', onMove);
      el.addEventListener('change', onMove);
    });
    syncGbPinControls();
  }

  function onQbUnitChange() {
    const GBDatabase = window.GSDyno?.GBDatabase;
    if (!GBDatabase) return;
    const unitKey = $('qbUnitSize').value;
    const slSelect = $('qbStrokeLength');
    slSelect.innerHTML = '<option value="">-- Select Stroke --</option>';
    const unit = unitKey ? GBDatabase.getUnit(unitKey) : null;
    if (unit) {
      GBDatabase.getStrokes(unitKey).forEach((s, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = `${Number(s.sl).toFixed(1)}" (R=${s.r}")`;
        opt.dataset.sl = s.sl;
        opt.dataset.r = s.r;
        slSelect.appendChild(opt);
      });
      applyUnitToCbCrank('qb', unit);
    } else {
      applyUnitToCbCrank('qb', null);
      updateCbCrankNote('qb', 'Select a pumping unit to auto-match its crank, or pick a crank model manually.');
    }
    updateQuickCbe();
  }

  function updateQuickCbe() {
    const GBDatabase = window.GSDyno?.GBDatabase;
    const GBSolver = window.GSDyno?.GBSolver;
    if (!GBDatabase || !GBSolver) return;

    const pprl = parseFloat($('qbPPRL').value);
    const mprl = parseFloat($('qbMPRL').value);
    const unit = GBDatabase.getUnit($('qbUnitSize').value);
    const slSelect = $('qbStrokeLength');
    const slOpt = slSelect.options[slSelect.selectedIndex];
    const stroke = slOpt && slOpt.dataset.sl ? { sl: parseFloat(slOpt.dataset.sl), r: parseFloat(slOpt.dataset.r) } : null;

    const body = $('qbRecBody');
    const summaryEl = $('qbRecSummary');
    const warnEl = $('qbCwcWarning');
    const CB = cbalLib();
    const crank = CB ? CB.crankInfo($('qbCrankId')?.value) : null;
    const slots = readCbSlots('qb', false);

    if (!Number.isFinite(pprl) || !Number.isFinite(mprl)) {
      $('qbEffCBE').textContent = '-';
      $('qbTFmax').textContent = '-';
      $('qbMic').textContent = '-';
      $('qbCbeNote').textContent = 'Enter Peak Load (PPRL) and Min Load (MPRL).';
      if (body) body.innerHTML = '';
      if (summaryEl) summaryEl.textContent = '';
      if (warnEl) warnEl.style.display = 'none';
      return;
    }

    const out = GBSolver.calcQuickCBE({
      pprl, mprl, unit, stroke,
      crankId: crank ? crank.cid : null,
      slots: slots.map((s) => ({ masterId: s.masterId, auxId: s.auxId, move: null }))
    });
    if (!out) return;
    $('qbEffCBE').textContent = `${Math.round(out.effCBE).toLocaleString()} lb`;
    if (!unit || !stroke) {
      $('qbTFmax').textContent = '-';
      $('qbMic').textContent = '-';
      $('qbCbeNote').textContent = 'Select a Pumping Unit and Stroke Length to compute TF_max and M_ic.';
      if (body) body.innerHTML = '';
      if (summaryEl) summaryEl.textContent = '';
      if (warnEl) warnEl.style.display = 'none';
      return;
    }

    $('qbTFmax').textContent = `${out.tfMax.toFixed(2)} in`;
    $('qbMic').textContent = `${Math.round(out.mIc).toLocaleString()} in-lb`;
    $('qbCbeNote').textContent = '';

    const solved = out.solved;
    if (body && (!solved || !crank)) {
      body.innerHTML = '<tr><td colspan="5" class="muted-note">Shared CBal database (db/suite-db.js + db/cbal-model.js) is not loaded.</td></tr>';
      if (summaryEl) summaryEl.textContent = '';
      if (warnEl) warnEl.style.display = 'none';
      return;
    }
    if (!solved || !crank) return;

    const target = Math.abs(Number(out.mIc) || 0);
    const masters = cbMasters(crank.cid);
    const hasAny = slots.some((s) => masters.some((m) => String(m.mid) === String(s.masterId)));
    const fmtWt = (w) => (w == null ? '?' : Number(w).toLocaleString());
    const fmtLb = (n) => Math.round(Number(n) || 0).toLocaleString();
    const rows = solved.rows.map((r, i) => {
      const m = r.master && !r.master.isNone ? r.master : null;
      const a = r.aux && !r.aux.isNone ? r.aux : null;
      if (!m) {
        return `<tr><td><strong style="color:${CBAL_SLOT_COLORS[i]}">Slot ${i + 1}</strong></td><td colspan="4" class="muted-note">None</td></tr>`;
      }
      return `<tr>
        <td><strong style="color:${CBAL_SLOT_COLORS[i]}">Slot ${i + 1}</strong></td>
        <td>${escapeHtml(m.id)} (${fmtWt(m.weight)} lb)</td>
        <td>${a ? `${escapeHtml(a.id)} (${fmtWt(a.weight)} lb)` : '<span class="muted-note">None</span>'}</td>
        <td class="num"><strong>${Number(r.move).toFixed(2)} in</strong></td>
        <td class="num">${fmtLb(r.moment)}</td>
      </tr>`;
    }).join('');
    if (body) body.innerHTML = rows || '<tr><td colspan="5" class="muted-note">Select master weights to configure counterbalance slots.</td></tr>';
    if (summaryEl) {
      summaryEl.textContent = `Target total moment: ${fmtLb(target)} in-lb (${(target / 1000).toFixed(1)} M) | Achievable: ${fmtLb(solved.minM)} - ${fmtLb(solved.maxM)} in-lb | Solved total: ${fmtLb(solved.existingM)} in-lb (${(solved.existingM / 1000).toFixed(1)} M)`;
    }
    if (warnEl) {
      let msg = '';
      if (!hasAny) {
        msg = 'Select at least one master counterweight to compute movement.';
      } else if (!solved.feasible) {
        if (target > solved.maxM + 0.5) {
          msg = `Required moment is above the maximum achievable (${fmtLb(solved.maxM)} in-lb) with the selected weights — add counterweight.`;
        } else if (target < solved.minM - 0.5) {
          msg = `Required moment is below the minimum achievable (${fmtLb(solved.minM)} in-lb) at full inward travel — remove weight.`;
        } else {
          msg = 'Required moment cannot be reached with the selected counterweights.';
        }
      }
      warnEl.textContent = msg;
      warnEl.style.display = msg ? 'block' : 'none';
    }
  }

  function initSuiteExtensions() {
    const GBDatabase = window.GSDyno?.GBDatabase;
    const GBCharts = window.GSDyno?.GBCharts;
    initCbUi();
    wireGbRecControls();
    if (GBDatabase) {
      GBDatabase.initDatabases(() => {
        populateGbDropdowns();
        if (state.well) runGearboxAnalysis();
        updateQuickCbe();
      });
    }
    if (GBCharts) GBCharts.initChartInteractions();

    // Suite Top-Level Navigation Tabs
    document.querySelectorAll('.suite-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.suite-nav-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.suite-view').forEach((v) => v.classList.remove('active'));
        btn.classList.add('active');
        const target = $(btn.dataset.suiteTab);
        if (target) target.classList.add('active');
        if (btn.dataset.suiteTab === 'viewAdvanced') renderMorphFrame();
        if (btn.dataset.suiteTab === 'viewMain') {
          renderDualPlots();
          if (lastGbRun && GBCharts) {
            GBCharts.drawChartLoadPos('chartLoadPos', 'chartLoadPosOverlay', lastGbRun.positions, lastGbRun.loads, lastGbRun.analysis.split, lastGbRun.analysis.results, lastGbRun.analysis.summary.structLoad);
            GBCharts.drawChartTorqueAngle('chartTorqueAngle', 'chartTorqueAngleOverlay', lastGbRun.analysis.results, lastGbRun.analysis.summary.gbRating);
          }
        }
      });
    });

    // Database Import / Export / Inline Add Drawer
    $('dbFileInput')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file || !GBDatabase) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const sum = GBDatabase.importDatabaseText(reader.result, file.name);
          populateGbDropdowns();
          runGearboxAnalysis();
          updateQuickCbe();
          showDbToast(`Imported ${file.name}: ${sum.unitCount} units, ${sum.cwCount} counterweights.`);
        } catch (err) {
          showDbToast(`Failed to import JSON: ${err.message}`, 'err');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    $('btnToggleDbManager')?.addEventListener('click', () => {
      const drawer = $('dbManagerDrawer');
      drawer.style.display = drawer.style.display === 'none' ? 'block' : 'none';
    });

    document.querySelectorAll('.db-subtab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.db-subtab').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.db-pane').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        $(btn.dataset.dbtab)?.classList.add('active');
      });
    });

    $('btnExportDb')?.addEventListener('click', () => {
      GBDatabase?.downloadDatabaseJSON();
      showDbToast('Exported database.json');
    });

    $('btnAdmAddUnit')?.addEventListener('click', () => {
      try {
        const added = GBDatabase.addUnit({
          unitKey: $('admUnitKey').value,
          unitDesc: $('admUnitDesc').value,
          gbRating: $('admGbRating').value,
          structLoad: $('admStructLoad').value,
          A: $('admA').value,
          P: $('admP').value,
          C: $('admC').value,
          I: $('admI').value,
          K: $('admK').value,
          crankLength: $('admCrankLen').value,
          crankEffect: $('admCrankEffect').value,
          B_Unbal: $('admBUnbal').value
        });
        if ($('gbUnitSearch')) $('gbUnitSearch').value = '';
        populateGbDropdowns();
        populateUnitSelect('gbUnitSize', 'gbUnitSearch', '-- Select Pumping Unit --', added.unitKey);
        $('gbUnitSize').value = added.unitKey;
        onGbUnitChange();
        showDbToast(`Added unit "${added.unitKey}". Export database.json to save permanently.`);
      } catch (err) {
        showDbToast(err.message, 'err');
      }
    });

    $('btnAdmAddStroke')?.addEventListener('click', () => {
      try {
        const key = $('admStrokeUnitKey').value;
        GBDatabase.addStroke(key, $('admStrokeLength').value, $('admStrokeR').value);
        if ($('gbUnitSearch')) $('gbUnitSearch').value = '';
        populateGbDropdowns();
        populateUnitSelect('gbUnitSize', 'gbUnitSearch', '-- Select Pumping Unit --', key);
        $('gbUnitSize').value = key;
        onGbUnitChange();
        showDbToast(`Added stroke to "${key}".`);
      } catch (err) {
        showDbToast(err.message, 'err');
      }
    });

    $('btnAdmAddCw')?.addEventListener('click', () => {
      try {
        const cw = GBDatabase.addCounterweight($('admCwType').value, $('admCwWeight').value, $('admCwArmLength').value);
        populateGbDropdowns();
        showDbToast(`Added counterweight "${cw.cwType}" to exported JSON. Slot selections use the shared CBal geometry.`);
      } catch (err) {
        showDbToast(err.message, 'err');
      }
    });

    // GB selectors live re-run
    $('gbUnitSize')?.addEventListener('change', () => {
      onGbUnitChange();
      runGearboxAnalysis();
    });
    $('gbStrokeLength')?.addEventListener('change', runGearboxAnalysis);
    $('gbRotation')?.addEventListener('change', runGearboxAnalysis);

    // Search Catalog Units filters (same pattern as GRoD surface unit)
    $('gbUnitSearch')?.addEventListener('input', () => {
      populateUnitSelect('gbUnitSize', 'gbUnitSearch', '-- Select Pumping Unit --');
    });
    $('qbUnitSearch')?.addEventListener('input', () => {
      populateUnitSelect('qbUnitSize', 'qbUnitSearch', '-- Select Pumping Unit --');
    });

    // Quick CBE Estimator live inputs
    $('qbUnitSize')?.addEventListener('change', onQbUnitChange);
    ['qbPPRL', 'qbMPRL', 'qbStrokeLength'].forEach((id) => {
      $(id)?.addEventListener('input', updateQuickCbe);
      $(id)?.addEventListener('change', updateQuickCbe);
    });
  }

  window.addEventListener('DOMContentLoaded', () => {
    initEvents();
    initSuiteExtensions();
    loadSelectedDemo();
    initHardwareProfileUi();
  });
})();
