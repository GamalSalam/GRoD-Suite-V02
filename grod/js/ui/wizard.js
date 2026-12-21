/**
 * GRoD_V02 Two-Stage Studio Controller, 5-Step Guided Stepper, Live Wellbore Rail,
 * Progressive Disclosure, Mutual Exclusion Locks, and Slide-Over Drawer Lifecycle.
 */
(function (GRoD) {
  "use strict";

  const $ = (id) => document.getElementById(id);

  function initWizard() {
    const stepBtns = Array.from(document.querySelectorAll('#stepStepper .step-btn'));
    const stepPanels = Array.from(document.querySelectorAll('.step-panel'));
    const inputWorkspace = $('inputWorkspace');
    const resultsWorkspace = $('resultsWorkspace');
    const studioBody = $('studioBody');
    const btnToggleRail = $('btnToggleRail');
    const btnCollapseRail = $('btnCollapseRail');
    const btnNavPrev = $('btnNavPrev');
    const btnNavNext = $('btnNavNext');
    const footerHint = $('footerStepHint');
    const drawerBackdrop = $('drawerBackdrop');

    let currentStep = 0;
    let activeDrawerId = null;

    /* ---------------- 6-Step Navigation (0: Start + Steps 1..5) ---------------- */
    function goToStep(stepNum) {
      currentStep = Math.max(0, Math.min(5, Number.isFinite(Number(stepNum)) ? Number(stepNum) : 0));
      stepBtns.forEach((b) => b.classList.toggle('active', Number(b.dataset.step) === currentStep));
      stepPanels.forEach((p) => p.classList.toggle('active', p.id === `step-${currentStep}`));

      const isStart = currentStep === 0;
      const isFinish = currentStep === 5;
      const btnDiagMode = $('btnDiagMode');
      const btnRunSim = $('btnRunSim');

      if (btnNavPrev) btnNavPrev.disabled = isStart;
      if (btnNavNext) {
        btnNavNext.disabled = isFinish;
        btnNavNext.style.display = isFinish ? 'none' : 'inline-flex';
      }
      if (btnDiagMode) btnDiagMode.style.display = isFinish ? 'inline-flex' : 'none';
      if (btnRunSim) btnRunSim.style.display = isFinish ? 'inline-flex' : 'none';
      if (footerHint) {
        footerHint.textContent = isStart
          ? 'Start / Case Setup'
          : (isFinish ? 'Step 5 of 5 — Ready to Run' : `Step ${currentStep} of 5`);
      }
      refreshReadinessAndRail();
    }

    stepBtns.forEach((b) => {
      b.addEventListener('click', () => goToStep(Number(b.dataset.step)));
    });
    if (btnNavPrev) btnNavPrev.addEventListener('click', () => goToStep(currentStep - 1));
    if (btnNavNext) btnNavNext.addEventListener('click', () => goToStep(currentStep + 1));

    /* ---------------- Stage Switching (Input Studio <-> Results Command Center) ---------------- */
    function showStage(stage) {
      const toResults = stage === 'results';
      if (inputWorkspace) inputWorkspace.classList.toggle('stage-hidden', toResults);
      if (resultsWorkspace) resultsWorkspace.classList.toggle('stage-hidden', !toResults);
      if (toResults) {
        // Sync results subtabs cleanly and mount Gibbs inner if currently on Gibbs subtab
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        goToStep(currentStep);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }

    $('btnBackToInput')?.addEventListener('click', () => showStage('input'));

    /* ---------------- Live Rail Collapse ---------------- */
    function setRailCollapsed(collapsed) {
      if (!studioBody) return;
      studioBody.classList.toggle('rail-collapsed', !!collapsed);
      if (btnToggleRail) btnToggleRail.textContent = collapsed ? 'Show Live Rail' : 'Hide Live Rail';
    }
    btnToggleRail?.addEventListener('click', () => setRailCollapsed(!studioBody?.classList.contains('rail-collapsed')));
    btnCollapseRail?.addEventListener('click', () => setRailCollapsed(true));

    /* ---------------- Conditional Disclosure & Strict Mutual Exclusion ---------------- */
    function syncTrajectoryUI(val) {
      const v = String(val) === '1' ? '1' : '0';
      if ($('in_wellDevType')) $('in_wellDevType').value = v;
      document.querySelectorAll('#trajSegCards .seg-card').forEach((c) => {
        c.classList.toggle('active', c.dataset.traj === v);
      });
      if ($('sec_deviationSurvey')) {
        $('sec_deviationSurvey').style.display = v === '1' ? 'block' : 'none';
      }
    }

    document.querySelectorAll('#trajSegCards .seg-card').forEach((c) => {
      c.addEventListener('click', () => {
        syncTrajectoryUI(c.dataset.traj);
        refreshReadinessAndRail();
      });
    });

    function syncRotationUI(val) {
      const r = String(val) === '-1' ? '-1' : '1';
      if ($('in_rotKey')) $('in_rotKey').value = r;
      document.querySelectorAll('#rotSegCards .seg-card').forEach((c) => {
        c.classList.toggle('active', c.dataset.rot === r);
      });
    }

    document.querySelectorAll('#rotSegCards .seg-card').forEach((c) => {
      c.addEventListener('click', () => {
        if ($('in_isHydraulic')?.checked) return;
        syncRotationUI(c.dataset.rot);
        refreshReadinessAndRail();
      });
    });

    function applyFillageLocking() {
      const opt = Number($('in_fillOpt')?.value || 1);
      const elIn = $('in_fillInches');
      const elPct = $('in_fillPct');
      const elGas = $('in_freeGas');
      if (opt === 1) {
        if (elIn) { elIn.disabled = true; elIn.value = '0'; }
        if (elPct) { elPct.disabled = true; elPct.value = '100'; }
        if (elGas) { elGas.disabled = true; elGas.value = '0'; }
      } else if (opt === 2) {
        if (elIn) elIn.disabled = false;
        if (elPct) elPct.disabled = false;
        if (elGas) { elGas.disabled = true; elGas.value = '0'; }
      } else {
        if (elIn) elIn.disabled = true;
        if (elPct) elPct.disabled = true;
        if (elGas) elGas.disabled = false;
      }
    }

    $('in_fillOpt')?.addEventListener('change', () => { applyFillageLocking(); refreshReadinessAndRail(); });
    $('in_fillPct')?.addEventListener('change', () => {
      const stroke = parseFloat($('in_stroke')?.value) || 100;
      const pct = Math.max(15, Math.min(100, parseFloat($('in_fillPct')?.value) || 100));
      if ($('in_fillInches')) $('in_fillInches').value = ((1 - pct / 100) * stroke).toFixed(1);
    });
    $('in_fillInches')?.addEventListener('change', () => {
      const stroke = Math.max(10, parseFloat($('in_stroke')?.value) || 100);
      const inc = Math.max(0, Math.min(stroke * 0.85, parseFloat($('in_fillInches')?.value) || 0));
      if ($('in_fillPct')) $('in_fillPct').value = (((stroke - inc) / stroke) * 100).toFixed(1);
    });

    function applyStep4Locks() {
      const isHyd = !!$('in_isHydraulic')?.checked;
      if ($('hydraulicOptWrap')) $('hydraulicOptWrap').style.display = isHyd ? 'block' : 'none';

      // Lock beam/crank/gearbox unit options when simulating constant-velocity hydraulic pumping
      ['in_unitSearch', 'in_unitId', 'in_crankHole', 'in_rotKey', 'btnModalCbal',
        'in_geomA', 'in_geomC', 'in_geomI', 'in_geomP', 'in_geomK', 'in_geomR'].forEach((id) => {
        if ($(id)) $(id).disabled = isHyd;
      });
      document.querySelectorAll('#rotSegCards .seg-card').forEach((c) => {
        c.disabled = isHyd;
        c.classList.toggle('disabled', isHyd);
      });
      if ($('geomDetailsBox')) {
        $('geomDetailsBox').classList.toggle('input-locked', isHyd);
        if (isHyd) $('geomDetailsBox').open = false;
      }

      // Air Max/Min Pressure shown ONLY when an Air Balanced unit (unitType === 3) is active
      const uMatch = !isHyd && GRoD.findUnitById ? GRoD.findUnitById($('in_unitId')?.value) : null;
      const isAirBal = !isHyd && Number(uMatch?.unitType) === 3;
      if ($('airMaxFieldWrap')) $('airMaxFieldWrap').style.display = isAirBal ? 'block' : 'none';
      if ($('airMinFieldWrap')) $('airMinFieldWrap').style.display = isAirBal ? 'block' : 'none';
      if ($('in_airMax')) $('in_airMax').disabled = !isAirBal;
      if ($('in_airMin')) $('in_airMin').disabled = !isAirBal;

      const cbalOptVal = $('in_cbalOpt')?.value || '0';
      const autoCbal = cbalOptVal === '0';
      const minEnerCbal = cbalOptVal === '2';
      if ($('in_cbalAutoToggle')) $('in_cbalAutoToggle').checked = autoCbal;
      if ($('in_cbalMinEnerToggle')) $('in_cbalMinEnerToggle').checked = minEnerCbal;
      if ($('in_actualCbal')) $('in_actualCbal').disabled = (autoCbal || minEnerCbal);
    }

    $('in_isHydraulic')?.addEventListener('change', () => { applyStep4Locks(); refreshReadinessAndRail(); });
    $('in_unitId')?.addEventListener('change', () => { applyStep4Locks(); });
    $('in_cbalAutoToggle')?.addEventListener('change', (e) => {
      if ($('in_cbalOpt')) $('in_cbalOpt').value = e.target.checked ? '0' : '1';
      applyStep4Locks();
      refreshReadinessAndRail();
    });
    $('in_cbalMinEnerToggle')?.addEventListener('change', (e) => {
      if ($('in_cbalOpt')) $('in_cbalOpt').value = e.target.checked ? '2' : '1';
      applyStep4Locks();
      refreshReadinessAndRail();
    });
    $('in_cbalOpt')?.addEventListener('change', applyStep4Locks);

    function applyStep5Locks() {
      const recNemaD = !!$('el_recNemaD')?.checked;
      const isGas = !!$('el_gasToggle')?.checked;
      if ($('gasEngineSpeedWrap')) $('gasEngineSpeedWrap').style.display = isGas ? 'flex' : 'none';
      const elTypeVal = $('el_type')?.value || 'nemaD';
      if (isGas && !elTypeVal.startsWith('gas') && $('el_type')) {
        const checkedGas = document.querySelector('input[name="gasSpeedType"]:checked')?.value || 'gasSlow';
        $('el_type').value = checkedGas;
      } else if (!isGas && elTypeVal.startsWith('gas') && $('el_type')) {
        $('el_type').value = 'nemaD';
      }

      if ($('el_motorSearch')) $('el_motorSearch').disabled = recNemaD || isGas;
      if ($('el_motorPreset')) $('el_motorPreset').disabled = recNemaD || isGas;
      if ($('el_type')) $('el_type').disabled = recNemaD;
      if ($('el_hp')) $('el_hp').disabled = recNemaD;
      if ($('el_hz')) $('el_hz').disabled = recNemaD || isGas;
      if ($('el_volts')) $('el_volts').disabled = recNemaD || isGas;

      // Strict Mutual Exclusion for Speed & Production Modes 1 / 2 / 3
      const spdOpt = Number($('in_spdOpt')?.value || 1);
      document.querySelectorAll('input[name="spdModeRadio"]').forEach((r) => {
        r.checked = Number(r.value) === spdOpt;
      });
      [1, 2, 3].forEach((m) => {
        const card = $(`spdModeCard${m}`);
        if (card) {
          card.classList.toggle('active', m === spdOpt);
          card.classList.toggle('locked', m !== spdOpt);
        }
      });

      if ($('in_spm')) $('in_spm').disabled = spdOpt !== 1;
      if ($('in_desiredBpd')) $('in_desiredBpd').disabled = spdOpt !== 2;
      if ($('btnModalCap')) $('btnModalCap').disabled = spdOpt !== 2;
      if ($('btnModalIpr')) $('btnModalIpr').disabled = spdOpt !== 2;

      const subMode = $('el_spdSubMode')?.value || 'sheave';
      const m3Locked = spdOpt !== 3;
      ['el_spdSubMode', 'el_mSheave', 'el_uSheave', 'el_beltSlip', 'el_sheaveGrooves', 'el_vfdMinSpm', 'el_vfdMaxSpm'].forEach((id) => {
        if ($(id)) $(id).disabled = m3Locked;
      });
      if ($('sheaveGroovesWrap')) $('sheaveGroovesWrap').style.display = subMode === 'sheave' ? 'block' : 'none';
      if ($('vfdMinWrap')) $('vfdMinWrap').style.display = subMode === 'vfd' ? 'block' : 'none';
      if ($('vfdMaxWrap')) $('vfdMaxWrap').style.display = subMode === 'vfd' ? 'block' : 'none';

      // Live Sheave / Overall Ratio Readout
      const mSh = parseFloat($('el_mSheave')?.value) || 0;
      const uSh = parseFloat($('el_uSheave')?.value) || 44;
      const uObj = GRoD.findUnitById ? GRoD.findUnitById($('in_unitId')?.value) : null;
      const gr = uObj?.gearRatio || 29.88;
      const slipPct = Math.max(0, Math.min(15, parseFloat($('el_beltSlip')?.value) || 1));
      const hz = Number($('el_hz')?.value || 60);
      const syncRpm = hz === 50 ? 980 : 1175;
      const shRatio = mSh > 0 ? (uSh / mSh) : 0;
      const osr = shRatio * gr;
      const calcSpm = osr > 0 ? (syncRpm * (1 - slipPct / 100)) / osr : 0;
      if ($('sheaveLiveReadout')) {
        $('sheaveLiveReadout').textContent = mSh > 0
          ? `Reducer Ratio: ${gr.toFixed(2)}:1 · Sheave Ratio: ${shRatio.toFixed(3)} · Overall: ${osr.toFixed(1)}:1 · Est. SPM: ${calcSpm.toFixed(2)}`
          : `Reducer Ratio: ${gr.toFixed(2)}:1 · Set Motor Sheave > 0" to compute Operating SPM`;
      }
      if ($('motorLiveReadout')) {
        const hp = parseFloat($('el_hp')?.value) || 50;
        const volts = parseFloat($('el_volts')?.value) || (hz === 50 ? 380 : 460);
        const ampsEst = (hp * 746) / (1.732 * volts * 0.88 * 0.80);
        $('motorLiveReadout').textContent = recNemaD
          ? 'Auto-Recommend NEMA D Active (Engine will size optimal HP)'
          : (isGas
            ? `Gas Engine (${elTypeVal === 'gasHigh' ? 'Multi-Cyl High Speed' : 'Single-Cyl Slow'}) · ${hp} HP`
            : `${hp} HP · ${hz} Hz · ${volts} V · Est. FLA ~${ampsEst.toFixed(0)} A`);
      }
    }

    document.querySelectorAll('input[name="spdModeRadio"]').forEach((r) => {
      r.addEventListener('change', () => {
        if ($('in_spdOpt')) $('in_spdOpt').value = r.value;
        applyStep5Locks();
        refreshReadinessAndRail();
      });
    });
    [1, 2, 3].forEach((m) => {
      $(`spdModeCard${m}`)?.addEventListener('click', (e) => {
        if (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
        if ($('in_spdOpt')) $('in_spdOpt').value = String(m);
        applyStep5Locks();
        refreshReadinessAndRail();
      });
    });
    ['el_spdSubMode', 'el_mSheave', 'el_uSheave', 'el_beltSlip', 'el_recNemaD', 'el_hp', 'el_hz', 'el_volts', 'el_type'].forEach((id) => {
      $(id)?.addEventListener('change', () => { applyStep5Locks(); refreshReadinessAndRail(); });
    });
    $('el_gasToggle')?.addEventListener('change', () => { applyStep5Locks(); refreshReadinessAndRail(); });
    document.querySelectorAll('input[name="gasSpeedType"]').forEach((r) => {
      r.addEventListener('change', () => {
        if ($('el_type') && $('el_gasToggle')?.checked) $('el_type').value = r.value;
        applyStep5Locks();
      });
    });

    /* ---------------- Slide-Over Drawer Lifecycle ---------------- */
    function openDrawer(drawerId) {
      closeAllDrawers();
      const el = $(drawerId);
      if (!el) return;
      if (drawerId === 'drawerGibbs') {
        const inner = $('gibbsDiagInner');
        const host = $('gibbsDrawerMount');
        if (inner && host && inner.parentElement !== host) host.appendChild(inner);
      }
      activeDrawerId = drawerId;
      if (drawerBackdrop) { drawerBackdrop.hidden = false; void drawerBackdrop.offsetWidth; drawerBackdrop.classList.add('open'); }
      el.hidden = false;
      el.setAttribute('aria-hidden', 'false');
      void el.offsetWidth;
      el.classList.add('open');
    }

    function closeAllDrawers() {
      document.querySelectorAll('.grod-drawer').forEach((d) => {
        d.classList.remove('open');
        d.setAttribute('aria-hidden', 'true');
        d.hidden = true;
      });
      if (drawerBackdrop) {
        drawerBackdrop.classList.remove('open');
        drawerBackdrop.hidden = true;
      }
      activeDrawerId = null;
    }

    drawerBackdrop?.addEventListener('click', closeAllDrawers);
    document.querySelectorAll('.drawer-close').forEach((btn) => btn.addEventListener('click', closeAllDrawers));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && activeDrawerId) closeAllDrawers();
    });

    /* ---------------- Live Wellbore Schematic & Pre-Check Side Rail ---------------- */
    function refreshReadinessAndRail() {
      const pd = Math.max(200, parseFloat($('in_pumpDepth')?.value) || 5000);
      const pDiam = parseFloat($('in_pumpDiam')?.value) || 1.75;
      const anch = parseFloat($('in_anchorDepth')?.value) || 0;
      const fl = parseFloat($('in_fluidDepth')?.value) || pd * 0.8;
      const perfT = parseFloat($('in_perfTop')?.value) || 0;
      const perfB = parseFloat($('in_perfBot')?.value) || 0;
      const dev = String($('in_wellDevType')?.value || '0') === '1';

      // Collect live tapers directly from DOM table rows
      const tapers = [];
      let totalRodLen = 0;
      document.querySelectorAll('#taperTableBody tr').forEach((tr) => {
        const d = parseFloat(tr.querySelector('.t-diam')?.value) || 0.875;
        const len = parseFloat(tr.querySelector('.t-len')?.value) || 0;
        const mts = parseFloat(tr.querySelector('.t-mts')?.value) || 115000;
        const mod = parseFloat(tr.querySelector('.t-mod')?.value) || 30.5;
        const wt = parseFloat(tr.querySelector('.t-wt')?.value) || 2.2;
        const gid = parseInt(tr.querySelector('.t-grade')?.value, 10) || 3;
        tapers.push({ diameter: d, length: len, mts, modulus: mod, weightPerFt: wt, rodTypeId: gid });
        totalRodLen += len;
      });

      const rodDiff = Math.abs(totalRodLen - pd);
      const step1Ok = Boolean(($('in_wellName')?.value || '').trim());
      const step2Ok = pd > 100 && pDiam > 0.5;
      const step3Status = totalRodLen <= 0 ? 'inc' : (rodDiff > 25 ? 'warn' : 'ok');
      const step4Ok = Boolean($('in_unitId')?.value);
      const step5Ok = (parseFloat($('in_spm')?.value) || 0) > 0 || Number($('in_spdOpt')?.value) !== 1;

      const setBadge = (id, status, lbl) => {
        const el = $(id);
        if (!el) return;
        el.className = `step-readiness ${status}`;
        el.textContent = lbl;
      };
      setBadge('badgeStep1', step1Ok ? 'ok' : 'warn', step1Ok ? 'Ready' : 'Name');
      setBadge('badgeStep2', step2Ok ? 'ok' : 'inc', step2Ok ? 'Ready' : 'Check');
      setBadge('badgeStep3', step3Status, step3Status === 'ok' ? 'Exact' : (step3Status === 'warn' ? 'Len Δ' : 'Empty'));
      setBadge('badgeStep4', step4Ok ? 'ok' : 'inc', step4Ok ? 'Ready' : 'Unit');
      setBadge('badgeStep5', step5Ok ? 'ok' : 'warn', step5Ok ? 'Ready' : 'Check');

      // Render Wellbore SVG
      const svgHost = $('liveWellboreSvg');
      if (svgHost) {
        const W = 290, H = 230;
        const maxD = Math.max(pd + 300, perfB + 150, 1000);
        const yAt = (d) => 24 + (Math.max(0, d) / maxD) * (H - 42);
        const xC = dev ? 105 : 145;
        const yPump = yAt(pd);
        const yFl = yAt(Math.min(pd, fl));
        const yAnch = anch > 0 ? yAt(anch) : null;

        let rodSvg = '';
        let accMd = 0;
        tapers.forEach((t, idx) => {
          const y0 = yAt(accMd);
          accMd += t.length;
          const y1 = yAt(Math.min(maxD, accMd));
          const w = Math.max(2.2, Math.min(8, t.diameter * 4.5));
          const xTop = dev && accMd > pd * 0.35 ? xC + Math.max(0, (accMd - t.length - pd * 0.35) / pd) * 65 : xC;
          const xBot = dev && accMd > pd * 0.35 ? xC + ((accMd - pd * 0.35) / pd) * 65 : xC;
          const col = ['#38bdf8', '#22c55e', '#f59e0b', '#a78bfa'][idx % 4];
          rodSvg += `<line x1="${xTop.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${xBot.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${col}" stroke-width="${w.toFixed(1)}" stroke-linecap="round"/>`;
        });

        const pathX = (y) => (dev && y > yAt(pd * 0.35)) ? xC + ((y - yAt(pd * 0.35)) / (H - 42)) * 85 : xC;
        const xp = pathX(yPump);
        const tubingPath = dev
          ? `M ${xC - 16} 22 L ${xC - 16} ${yAt(pd * 0.35).toFixed(1)} L ${(xp - 16).toFixed(1)} ${yPump.toFixed(1)} M ${xC + 16} 22 L ${xC + 16} ${yAt(pd * 0.35).toFixed(1)} L ${(xp + 16).toFixed(1)} ${yPump.toFixed(1)}`
          : `M ${xC - 16} 22 L ${xC - 16} ${yPump.toFixed(1)} M ${xC + 16} 22 L ${xC + 16} ${yPump.toFixed(1)}`;

        svgHost.innerHTML = `
          <svg viewBox="0 0 ${W} ${H}" aria-label="Live Wellbore Schematic">
            <rect x="0" y="0" width="${W}" height="${H}" fill="transparent"/>
            <line x1="20" y1="22" x2="${W - 12}" y2="22" stroke="var(--chart-border)" stroke-width="1.5"/>
            <text x="22" y="16" fill="var(--chart-tick)" font-size="9.5">Surface (0 ft) ${dev ? '· 3D Deviated' : '· Vertical'}</text>
            <!-- Fluid column shading -->
            <rect x="${xC - 15}" y="${yFl.toFixed(1)}" width="30" height="${Math.max(2, yPump - yFl).toFixed(1)}" fill="rgba(56,189,248,0.18)"/>
            <!-- Tubing -->
            <path d="${tubingPath}" fill="none" stroke="var(--chart-label)" stroke-width="2"/>
            <!-- Fluid Level marker -->
            <line x1="${xC - 26}" y1="${yFl.toFixed(1)}" x2="${xC + 26}" y2="${yFl.toFixed(1)}" stroke="#38bdf8" stroke-dasharray="3 2" stroke-width="1.3"/>
            <text x="${W - 8}" y="${(yFl + 3).toFixed(1)}" text-anchor="end" fill="#38bdf8" font-size="9">Fluid: ${Math.round(fl)}</text>
            ${yAnch ? `<polygon points="${xC - 21},${yAnch - 4} ${xC - 15},${yAnch} ${xC - 21},${yAnch + 4}" fill="#f59e0b"/><text x="12" y="${(yAnch + 3).toFixed(1)}" fill="#f59e0b" font-size="9">Anchor ${Math.round(anch)}</text>` : ''}
            ${perfB > perfT ? `<line x1="${xC - 22}" y1="${yAt(perfT).toFixed(1)}" x2="${xC - 22}" y2="${yAt(perfB).toFixed(1)}" stroke="#ef4444" stroke-dasharray="2 2" stroke-width="2"/>` : ''}
            ${rodSvg}
            <!-- Pump -->
            <rect x="${(xp - 8).toFixed(1)}" y="${(yPump - 6).toFixed(1)}" width="16" height="12" rx="2" fill="#f59e0b"/>
            <text x="${W - 8}" y="${(yPump + 4).toFixed(1)}" text-anchor="end" fill="#f59e0b" font-size="9.5" font-weight="700">Pump ${pDiam.toFixed(2)}" @ ${Math.round(pd)}</text>
          </svg>
        `;
      }

      // Instant API RP 11L Pre-Check Diagnostics
      const preEl = $('preCheckList');
      if (preEl && GRoD.runApiRP11L) {
        const spm = parseFloat($('in_spm')?.value) || 6;
        const stroke = parseFloat($('in_stroke')?.value) || 144;
        const grad = parseFloat($('in_tbgGrad')?.value) || 0.433;
        const thp = parseFloat($('in_thp')?.value) || 50;
        const pip = parseFloat($('in_pip')?.value) || 100;
        const sf = parseFloat($('in_sf')?.value) || 0.9;
        const tubKey = parseInt($('in_tubingSize')?.value, 10) || 3;
        const uObj = GRoD.findUnitById ? GRoD.findUnitById($('in_unitId')?.value) : null;
        const apiParams = {
          tapers: tapers.length ? tapers : [{ diameter: 0.875, length: pd, modulus: 30.5, mts: 115000, weightPerFt: 2.224, rodTypeId: 3 }],
          pumpDepth: pd,
          pumpDiameter: pDiam,
          strokeIn: stroke,
          spm,
          tubingSizeKey: tubKey,
          anchored: anch >= pd - 10,
          fluidSG: grad / 0.433,
          tubingPressure: thp,
          pip,
          unitType: (uObj?.unitType <= 3 ? uObj.unitType : 1),
          serviceFactor: sf,
        };
        const lenColor = rodDiff <= 15 ? 'var(--green)' : 'var(--amber)';
        // GRoD: the API RP 11L estimate is computed on the server (no run cost); the rod-length check shows instantly.
        const renderPre = (api) => {
        const gbEstPct = uObj && api ? (100 * api.ptMInLbf) / Math.max(1, uObj.reducerRating) : 0;
        preEl.innerHTML = `
          <div class="precheck-item"><span class="k">Rod Stack vs Pump Depth</span><span class="v" style="color:${lenColor}">${Math.round(totalRodLen)} / ${Math.round(pd)} ft</span></div>
          ${api ? `
          <div class="precheck-item"><span class="k">API 11L Est. Rate</span><span class="v">${Math.round(api.pd)} BPD</span></div>
          <div class="precheck-item"><span class="k">API 11L Est. PPRL</span><span class="v">${Math.round(api.pprl).toLocaleString()} lbs</span></div>
          <div class="precheck-item"><span class="k">API 11L Peak Torque</span><span class="v">${api.ptMInLbf.toFixed(1)} M (${gbEstPct.toFixed(0)}%)</span></div>
          <div class="precheck-item"><span class="k">API 11L Top Rod %</span><span class="v">${api.rodLoadingPct.toFixed(1)}%</span></div>
          ` : ''}
        `;
        };
        renderPre(null);
        if (GRoD.api && GRoD.api.debounced) {
          GRoD.api.debounced('runApiRP11L', [apiParams], 700).then((api) => { if (api) renderPre(api); }).catch(() => {});
        }
      }
    }

    // Bind live input refreshes on Step 1-5 changes
    inputWorkspace?.addEventListener('change', refreshReadinessAndRail);
    inputWorkspace?.addEventListener('input', (e) => {
      if (e.target.matches('input[type="number"], input[type="text"]')) refreshReadinessAndRail();
    });

    // Stage 2 View Switcher & Sub-Tabs
    $('btnViewReport')?.addEventListener('click', () => {
      if ($('viewReportPreview')) $('viewReportPreview').style.display = 'block';
      if ($('viewInteractiveDiag')) $('viewInteractiveDiag').style.display = 'none';
      $('btnViewReport')?.classList.add('btn-primary');
      $('btnViewDiag')?.classList.remove('btn-primary');
    });

    function switchDiagSubtab(subId) {
      if ($('viewReportPreview')) $('viewReportPreview').style.display = 'none';
      if ($('viewInteractiveDiag')) $('viewInteractiveDiag').style.display = 'block';
      $('btnViewDiag')?.classList.add('btn-primary');
      $('btnViewReport')?.classList.remove('btn-primary');
      document.querySelectorAll('#diagSubtabBar button').forEach((b) => {
        b.classList.toggle('btn-primary', b.dataset.subtab === subId);
      });
      document.querySelectorAll('.subtab-panel').forEach((p) => {
        p.classList.toggle('active', p.id === subId);
      });
      if (subId === 'subtab-gibbs') {
        const inner = $('gibbsDiagInner');
        const tabMount = $('gibbsTabMount');
        if (inner && tabMount && inner.parentElement !== tabMount) tabMount.appendChild(inner);
      }
    }

    $('btnViewDiag')?.addEventListener('click', () => {
      const cur = document.querySelector('#diagSubtabBar button.btn-primary')?.dataset.subtab || 'subtab-dyno';
      switchDiagSubtab(cur);
    });

    $('diagSubtabBar')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-subtab]');
      if (btn) switchDiagSubtab(btn.dataset.subtab);
    });

    // Dual Downhole Diagnostic Triggers
    $('btnDiagMode')?.addEventListener('click', () => openDrawer('drawerGibbs'));
    $('btnOpenGibbsDiag')?.addEventListener('click', () => openDrawer('drawerGibbs'));

    // Initialize Step 0 (Start / Case Setup) cleanly on first load
    syncTrajectoryUI($('in_wellDevType')?.value || '0');
    applyFillageLocking();
    applyStep4Locks();
    applyStep5Locks();
    goToStep(0);

    GRoD.Wizard = {
      goToStep,
      showStage,
      openDrawer,
      closeAllDrawers,
      syncTrajectoryUI,
      syncRotationUI,
      applyFillageLocking,
      applyStep4Locks,
      applyStep5Locks,
      refreshReadinessAndRail,
      switchDiagSubtab,
      getCurrentStep: () => currentStep,
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWizard);
  } else {
    initWizard();
  }
})(window.GRoD = window.GRoD || {});
