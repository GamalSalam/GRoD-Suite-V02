/**
 * XDIAG Downhole Card Diagnostics, Valve-Event Cursors & Expert Rules (js/diagnostics.js)
 * Implements rules and formulas from XDIAG_DIAGNOSTICS.md Sections 2 & 3:
 *  - XDIAG.match::SplitPumpCard (99-point resampling & [0, 10000] L1 template scoring)
 *  - XDIAG.SetLines (V1, V2, H3, H4 placement, Gross/Net Stroke, Fillage %, Fo, PIP, BPD)
 *  - XDIAG.detect (ExtraCheckForHittingUp, ExtraCheckForHittingDown, TubingStretch removal g_PumpPosNoTubing)
 *  - XDIAG.Classify (32-bit PUMPDIAGNOSIS.Diagnosis flag bitmask)
 *  - XDIAG.MakeDiag (Fluid Pound tiers, Gas Interference/Lock, TV/SV Leaks, Tubing Movement, Tagging, Friction, Explanations & Corrective Actions)
 */
(function (root) {
  'use strict';

  const XDiag = (root.XDiag = root.XDiag || {});
  const PATTERN_POINTS = 98; // PatternPointCount = 98 -> 99 resampled points [0..98]

  // 32-bit PUMPDIAGNOSIS.Diagnosis Bitmask Constants (XDIAG.Classify)
  const DIAG_BITS = {
    FULL_PUMP:         1,
    FLUID_POUND:       2,
    GAS_INTERFERENCE:  4,
    SHALLOW_FRICTION:  1024,
    ROD_TBG_FRICTION:  2048,
    BENT_BARREL:       4096,
    BAD_ANCHOR:        8192,
    WORN_BARREL:       16384,
    ADJUST_PHASE:      65536,
    VSP:               16777216,
    GAS_EXP_OR_SB:     268435456,
    HITTING_UP_DOWN:   536870912,
    LEAK_SLIGHT:      -1073741824,
    LEAK_MODERATE:    -2147483648,
    LEAK_SEVERE:       1073741824
  };

  /**
   * match::SplitPumpCard
   * Splits pump card into Upstroke (minPos -> maxPos) and Downstroke (maxPos -> minPos),
   * resampling each onto 99 uniformly spaced positions and normalizing loads to [0, 10000].
   */
  function splitPumpCard(pumpCard) {
    const n = pumpCard.length;
    let minIdx = 0, maxIdx = 0;
    let minPos = Infinity, maxPos = -Infinity, minLoad = Infinity, maxLoad = -Infinity;
    for (let i = 0; i < n; i++) {
      const p = pumpCard[i];
      if (p.pos < minPos) { minPos = p.pos; minIdx = i; }
      if (p.pos > maxPos) { maxPos = p.pos; maxIdx = i; }
      if (p.load < minLoad) minLoad = p.load;
      if (p.load > maxLoad) maxLoad = p.load;
    }

    const extractHalf = (startIdx, endIdx) => {
      const seq = [];
      let i = startIdx;
      for (let step = 0; step < n; step++) {
        seq.push(pumpCard[i]);
        if (i === endIdx) break;
        i = (i + 1) % n;
      }
      return seq;
    };

    const upRaw = extractHalf(minIdx, maxIdx);
    const dnRaw = extractHalf(maxIdx, minIdx);
    const posSpan = Math.max(1e-6, maxPos - minPos);
    const loadSpan = Math.max(1e-6, maxLoad - minLoad);

    const resampleHalf = (seq, ascending) => {
      const out = new Float64Array(PATTERN_POINTS + 1);
      for (let k = 0; k <= PATTERN_POINTS; k++) {
        const u = k / PATTERN_POINTS;
        const targetPos = ascending ? (minPos + u * posSpan) : (maxPos - u * posSpan);
        let val = seq[seq.length - 1].load;
        for (let j = 0; j < seq.length - 1; j++) {
          const p0 = seq[j].pos, p1 = seq[j + 1].pos;
          if ((ascending && p0 <= targetPos && targetPos <= p1) ||
              (!ascending && p0 >= targetPos && targetPos >= p1) ||
              Math.abs(p1 - p0) < 1e-9) {
            const denom = Math.abs(p1 - p0) < 1e-9 ? 1 : (p1 - p0);
            const f = Math.max(0, Math.min(1, (targetPos - p0) / denom));
            val = seq[j].load + f * (seq[j + 1].load - seq[j].load);
            break;
          }
        }
        out[k] = Math.max(0, Math.min(10000, ((val - minLoad) / loadSpan) * 10000));
      }
      return out;
    };

    return {
      upNorm: resampleHalf(upRaw, true),
      dnNorm: resampleHalf(dnRaw, false),
      upRaw,
      dnRaw,
      minPos,
      maxPos,
      minLoad,
      maxLoad,
      grossStroke: maxPos - minPos
    };
  }

  function scoreL1Match(obsVec, tmplVec) {
    let diff = 0;
    for (let i = 0; i <= PATTERN_POINTS; i++) diff += Math.abs(obsVec[i] - tmplVec[i]);
    return Math.max(0, 1.0 - diff / ((PATTERN_POINTS + 1) * 10000));
  }

  function buildCanonicalTemplates() {
    const mk = (fn) => {
      const a = new Float64Array(PATTERN_POINTS + 1);
      for (let i = 0; i <= PATTERN_POINTS; i++) a[i] = Math.max(0, Math.min(10000, fn(i / PATTERN_POINTS)));
      return a;
    };
    const up = [
      { id: 'full-up', title: 'Full Pump Upstroke', diag: DIAG_BITS.FULL_PUMP, vec: mk(u => u < 0.08 ? 125000 * u : 9600) },
      { id: 'gas-exp-up', title: 'Gas Expansion Upstroke', diag: DIAG_BITS.GAS_EXP_OR_SB, vec: mk(u => 9600 * (1 - Math.exp(-5.5 * u))) },
      { id: 'tv-leak-slight', title: 'Slight TV Leak', diag: DIAG_BITS.FULL_PUMP | DIAG_BITS.LEAK_SLIGHT, vec: mk(u => u < 0.14 ? 68000 * u : 9600 - 1100 * (u - 0.14)) },
      { id: 'tv-leak-mod', title: 'Moderate TV Leak', diag: DIAG_BITS.FULL_PUMP | DIAG_BITS.LEAK_MODERATE, vec: mk(u => u < 0.25 ? 36000 * u : 9200 - 2600 * (u - 0.25)) },
      { id: 'tv-leak-sev', title: 'Severe TV Leak', diag: DIAG_BITS.FULL_PUMP | DIAG_BITS.LEAK_SEVERE, vec: mk(u => 4500 + 2500 * Math.sin(Math.PI * u)) }
    ];
    const dn = [
      { id: 'full-dn', title: 'Full Pump Downstroke', fillage: 0.99, diag: DIAG_BITS.FULL_PUMP, vec: mk(u => u < 0.06 ? 9500 - 150000 * u : 500) }
    ];
    for (let pf = 0.20; pf <= 0.90; pf += 0.10) {
      const dropU = 1.0 - pf;
      dn.push({
        id: `fp-${Math.round(pf * 100)}`,
        title: `Fluid Pound (${Math.round(pf * 100)}%)`,
        fillage: pf,
        diag: DIAG_BITS.FLUID_POUND,
        vec: mk(u => u < dropU ? 9400 : (u < dropU + 0.07 ? 9400 - ((u - dropU) / 0.07) * 8900 : 500))
      });
      dn.push({
        id: `gas-${Math.round(pf * 100)}`,
        title: `Gas Interference (${Math.round(pf * 100)}%)`,
        fillage: pf,
        diag: DIAG_BITS.GAS_INTERFERENCE,
        vec: mk(u => 500 + 8900 * Math.pow(Math.max(0, 1 - u / Math.max(0.25, 1 - pf * 0.7)), 1.3))
      });
    }
    dn.push({ id: 'sv-leak-mod', title: 'Moderate SV Leak', fillage: 0.95, diag: DIAG_BITS.FULL_PUMP | DIAG_BITS.LEAK_MODERATE, vec: mk(u => u < 0.18 ? 9500 - 48000 * u : 600 + 2500 * u) });
    return { up, dn };
  }

  const CANONICAL_TEMPLATES = buildCanonicalTemplates();

  function analyzeLoopGeometry(split, well) {
    const { upNorm, dnNorm, minPos, maxPos, minLoad, maxLoad, grossStroke } = split;
    const upRaw = split.upRaw, dnRaw = split.dnRaw;

    const sliceMean = (arr, u0, u1) => {
      const i0 = Math.floor(u0 * PATTERN_POINTS), i1 = Math.ceil(u1 * PATTERN_POINTS);
      let s = 0, c = 0;
      for (let i = i0; i <= i1; i++) { s += arr[i]; c++; }
      return c ? s / c : 0;
    };

    const upMid = sliceMean(upNorm, 0.30, 0.78);
    const upLate = sliceMean(upNorm, 0.72, 0.92);
    const upEarly = sliceMean(upNorm, 0.08, 0.25);
    const dnMid = sliceMean(dnNorm, 0.20, 0.70);

    const midThresh = 5500;
    let firstBelowIdx = -1;
    for (let i = 0; i <= PATTERN_POINTS; i++) {
      if (dnNorm[i] < midThresh) { firstBelowIdx = i; break; }
    }
    const crossFracFromTop = firstBelowIdx >= 0 ? firstBelowIdx / PATTERN_POINTS : 0.02;
    const effectiveFillageFromDn = Math.max(0.05, Math.min(0.99, 1.0 - crossFracFromTop));

    let maxNegSlope = 0;
    let maxSlopePosFrac = crossFracFromTop;
    const w = 4;
    for (let i = w; i <= PATTERN_POINTS - w; i++) {
      const slope = (dnNorm[i - w] - dnNorm[i + w]) / ((2 * w) / PATTERN_POINTS);
      if (slope > maxNegSlope) {
        maxNegSlope = slope;
        maxSlopePosFrac = i / PATTERN_POINTS;
      }
    }

    const isFullDown = crossFracFromTop <= 0.14;
    const dnTransitionWidth = (() => {
      let iHi = 0, iLo = PATTERN_POINTS;
      for (let i = 0; i <= PATTERN_POINTS; i++) { if (dnNorm[i] > 7800) iHi = i; else break; }
      for (let i = iHi; i <= PATTERN_POINTS; i++) { if (dnNorm[i] < 2200) { iLo = i; break; } }
      return (iLo - iHi) / PATTERN_POINTS;
    })();

    // Find exact Traveling Valve opening position on downstroke (where unloading reaches lower plateau)
    let dnBot = Infinity;
    for (let i = Math.floor(0.35 * PATTERN_POINTS); i <= Math.floor(0.92 * PATTERN_POINTS); i++) {
      if (dnNorm[i] < dnBot) dnBot = dnNorm[i];
    }
    if (!Number.isFinite(dnBot)) dnBot = 500;
    let tvOpenIdx = firstBelowIdx >= 0 ? firstBelowIdx : Math.floor(0.05 * PATTERN_POINTS);
    const kneeThresh = Math.min(2200, dnBot + 900);
    for (let i = Math.max(2, tvOpenIdx); i <= PATTERN_POINTS - 3; i++) {
      if (dnNorm[i] <= kneeThresh) {
        // Wait until slope flattens onto the lower baseline
        const localDrop = dnNorm[i] - dnNorm[Math.min(PATTERN_POINTS, i + 3)];
        if (localDrop < 250 || dnNorm[i] <= dnBot + 350) {
          tvOpenIdx = i;
          break;
        }
      }
    }
    const tvOpenFrac = tvOpenIdx / PATTERN_POINTS;

    let upRiseIdx = 0;
    for (let i = 0; i <= PATTERN_POINTS; i++) {
      if (upNorm[i] >= 5500) { upRiseIdx = i; break; }
    }
    const upRiseFrac = upRiseIdx / PATTERN_POINTS;

    // Apparent tubing movement from upstroke load-transfer tilt (20% -> 80% of load rise)
    let up20Idx = 0, up80Idx = 0;
    for (let i = 0; i <= PATTERN_POINTS; i++) {
      if (upNorm[i] >= 2500) { up20Idx = i; break; }
    }
    for (let i = up20Idx; i <= PATTERN_POINTS; i++) {
      if (upNorm[i] >= 8000) { up80Idx = i; break; }
    }
    const upTiltIn = Math.max(0, ((up80Idx - up20Idx) / PATTERN_POINTS) * grossStroke);

    // ExtraCheckForHittingUp (> 150 lbf and >= 6% in top 5%)
    let hittingUp = false;
    for (let i = 1; i < upRaw.length; i++) {
      if (upRaw[i].pos >= maxPos - 0.05 * grossStroke) {
        const dL = upRaw[i].load - upRaw[i - 1].load;
        const pct = Math.abs(upRaw[i - 1].load) > 1 ? dL / Math.abs(upRaw[i - 1].load) : 0;
        if (dL > 150 && pct >= 0.06) { hittingUp = true; break; }
      }
    }
    // ExtraCheckForHittingDown (> 150 lbf and >= 45% in bottom 5%)
    let hittingDown = false;
    let resetBottomBaseline = null;
    for (let i = 1; i < dnRaw.length; i++) {
      if (dnRaw[i].pos <= minPos + 0.05 * grossStroke) {
        const dL = dnRaw[i - 1].load - dnRaw[i].load;
        const pct = Math.abs(dnRaw[i - 1].load) > 1 ? dL / Math.abs(dnRaw[i - 1].load) : 0;
        if (dL > 150 && pct >= 0.45) {
          hittingDown = true;
          resetBottomBaseline = dnRaw[i - 1].load;
          break;
        }
      }
    }

    const tvSlopeDrop = upEarly > 2500 ? (upEarly - upLate) / 10000 : 0;
    let tvLeakLevel = 0;
    if (upMid < 6200 && (maxLoad - minLoad) > 100) tvLeakLevel = DIAG_BITS.LEAK_SEVERE;
    else if (tvSlopeDrop > 0.16 || upRiseFrac > 0.34) tvLeakLevel = DIAG_BITS.LEAK_MODERATE;
    else if (tvSlopeDrop > 0.08) tvLeakLevel = DIAG_BITS.LEAK_SLIGHT;

    const postOpenStart = Math.min(0.88, Math.max(0.35, tvOpenFrac + 0.05));
    const dnMinPost = (() => {
      let mn = Infinity;
      const i0 = Math.floor(postOpenStart * PATTERN_POINTS);
      const i1 = Math.floor(0.92 * PATTERN_POINTS);
      for (let i = i0; i <= i1; i++) if (dnNorm[i] < mn) mn = dnNorm[i];
      return Number.isFinite(mn) ? mn : dnBot;
    })();
    const dnEndVal = dnNorm[Math.floor(0.95 * PATTERN_POINTS)];
    const dnEndCreep = (dnEndVal - dnMinPost) / 10000;
    const dnMidToEndRise = (dnNorm[Math.floor(0.85 * PATTERN_POINTS)] - dnNorm[Math.floor(0.35 * PATTERN_POINTS)]) / 10000;
    let svLeakLevel = 0;
    if (isFullDown && dnMid > 3800) svLeakLevel = DIAG_BITS.LEAK_SEVERE;
    else if (isFullDown && (dnMidToEndRise > 0.16 || dnMid > 2400)) svLeakLevel = DIAG_BITS.LEAK_MODERATE;
    else if ((isFullDown && dnMidToEndRise > 0.08) || (!isFullDown && dnEndCreep > 0.042 && dnEndVal > 400)) svLeakLevel = DIAG_BITS.LEAK_SLIGHT;

    const theoreticalFo =
      (0.433 * (well.fluidSPGR || 0.9) * (well.pumpDepth || 5000) + (well.tubingPressure || 0) - (well.casingPressure || 0)) *
      ((Math.PI * Math.pow(well.plungerSize || 1.75, 2)) / 4);
    const theoTubingStretch = XDiag.WaveSolver ? XDiag.WaveSolver.calcTubingStretch(theoreticalFo, well) : 0;
    const tubingMovementIn = (!well.tubingAnchored && theoTubingStretch > 0.5)
      ? Math.min(theoTubingStretch, Math.max(upTiltIn, theoTubingStretch * 0.95))
      : Math.round(upTiltIn * 10) / 10;

    let upDiag = 0;
    let dnDiag = 0;
    if (isFullDown) {
      dnDiag |= DIAG_BITS.FULL_PUMP;
      upDiag |= DIAG_BITS.FULL_PUMP;
    } else if (dnTransitionWidth > 0.28 || (maxNegSlope < 32000 && dnTransitionWidth > 0.18)) {
      dnDiag |= DIAG_BITS.GAS_INTERFERENCE;
      upDiag |= DIAG_BITS.GAS_EXP_OR_SB;
    } else {
      dnDiag |= DIAG_BITS.FLUID_POUND;
      upDiag |= DIAG_BITS.FULL_PUMP;
    }

    if (tvLeakLevel) upDiag |= tvLeakLevel;
    if (svLeakLevel) dnDiag |= svLeakLevel;
    if (hittingUp) upDiag |= DIAG_BITS.HITTING_UP_DOWN;
    if (hittingDown) dnDiag |= DIAG_BITS.HITTING_UP_DOWN;
    const tbgMoveThresh = Math.max(1.5, 0.04 * grossStroke);
    if (tubingMovementIn > tbgMoveThresh && !well.tubingAnchored) dnDiag |= DIAG_BITS.BAD_ANCHOR;
    if (well.tubingAnchored && tubingMovementIn > Math.max(1.5, 0.10 * grossStroke)) {
      upDiag |= DIAG_BITS.BAD_ANCHOR;
      dnDiag |= DIAG_BITS.BAD_ANCHOR;
    }

    let bestUp = CANONICAL_TEMPLATES.up[0], bestUpScore = -1;
    for (const t of CANONICAL_TEMPLATES.up) {
      const s = scoreL1Match(upNorm, t.vec);
      if (s > bestUpScore) { bestUpScore = s; bestUp = t; }
    }
    let bestDn = CANONICAL_TEMPLATES.dn[0], bestDnScore = -1;
    for (const t of CANONICAL_TEMPLATES.dn) {
      const s = scoreL1Match(dnNorm, t.vec);
      if (s > bestDnScore) { bestDnScore = s; bestDn = t; }
    }

    const combinedScore = Math.round(((bestUpScore + bestDnScore) / 2) * 10000);

    return {
      upDiag,
      dnDiag,
      bestUp,
      bestDn,
      upScore: bestUpScore,
      dnScore: bestDnScore,
      matchScore10000: combinedScore,
      patternFillage: isFullDown ? 0.99 : Math.max(0.05, Math.min(0.96, 1.0 - tvOpenFrac)),
      effectiveFillageFromDn,
      upRiseFrac,
      maxNegSlope,
      dnTransitionWidth,
      hittingUp,
      hittingDown,
      resetBottomBaseline,
      tvLeakLevel,
      svLeakLevel,
      tubingMovementIn,
      theoTubingStretch
    };
  }

  function removeTubingStretch(pumpCard, stretchIn, minLoad, maxLoad) {
    if (!stretchIn || stretchIn <= 0.1) return pumpCard.map(p => ({ ...p }));
    const span = Math.max(1, maxLoad - minLoad);
    const corr = pumpCard.map(p => {
      const f = Math.max(0, Math.min(1, (p.load - minLoad) / span));
      return { pos: p.pos - stretchIn * (f - 0.5), load: p.load };
    });
    const mn = Math.min(...corr.map(p => p.pos));
    return corr.map(p => ({ pos: p.pos - mn, load: p.load }));
  }

  function computeLineSettingsAndMetrics(pumpCard, well, geom) {
    const posArr = pumpCard.map(p => p.pos);
    const loadArr = pumpCard.map(p => p.load);
    const pMin = Math.min(...posArr), pMax = Math.max(...posArr);
    const fMin = Math.min(...loadArr), fMax = Math.max(...loadArr);
    const grossStroke = pMax - pMin;
    const loadRange = fMax - fMin;

    let v1 = pMin + 0.01 * grossStroke;
    let v2 = pMin + 0.98 * grossStroke;

    const isFullDn = (geom.dnDiag & DIAG_BITS.FULL_PUMP) > 0;
    const eps = grossStroke < 100 ? 0.01 : 0.005;
    if (!isFullDn && (geom.patternFillage - 0.01) * grossStroke > v1) {
      v2 = Math.min(pMax, (geom.patternFillage + eps) * grossStroke);
    }

    const fDnRemoved = 0.012;
    const fUpRemoved = 0.012;
    let h4 = fMin + fDnRemoved * loadRange;
    let h3 = fMin + (1 - fUpRemoved) * loadRange;
    if (geom.hittingDown && geom.resetBottomBaseline !== null) {
      h4 = Math.max(h4, geom.resetBottomBaseline);
    }
    if (h3 > fMax) h3 = fMax - 0.07 * loadRange;
    if (h4 < fMin) h4 = fMin + 0.07 * loadRange;

    const Dp = Number(well.plungerSize) || 1.75;
    const Ap = (Math.PI * Dp * Dp) / 4.0;
    const fspgr = Number(well.fluidSPGR) || 0.9;
    const oilSpgr = 141.5 / ((Number(well.oilAPI) || 35) + 131.5);
    const tvdPump = (well.survey && well.survey.length && XDiag.DeviatedSolver)
      ? XDiag.DeviatedSolver.interpolateSurveyAtMD(XDiag.DeviatedSolver.computeSurveyGeometry(well.survey), well.pumpDepth || 0).tvd
      : (Number(well.pumpDepth) || 0);

    const pAbove = 0.433 * fspgr * tvdPump + (Number(well.tubingPressure) || 0);
    const casingAtPump = Number(well.casingPressure) || 0;
    const maxFo = Math.max(0, Ap * (pAbove - casingAtPump));
    const minFo = Math.max(0, Ap * (pAbove - casingAtPump - tvdPump * 0.433 * oilSpgr));

    let fo = h3 - h4;
    if (fo > maxFo && maxFo > 0) fo = maxFo;
    if (fo < minFo && minFo < maxFo) fo = minFo;

    const netStroke = Math.max(0, v2 - v1);
    const pumpFillage = grossStroke > 0 ? Math.min(1, netStroke / grossStroke) : 0;
    const spm = Number(well.spm) || 8.0;
    const rt = Number(well.runtimeHours) || 24;
    const theoDisplacementBPD = 0.1166 * Dp * Dp * grossStroke * spm * (rt / 24.0);
    const netProductionBPD = 0.1166 * Dp * Dp * netStroke * spm * (rt / 24.0);
    const pipPsia = Math.max(14.7, pAbove - fo / Ap + 14.7);
    const fluidOverPumpFt = Math.max(0, (pipPsia - 14.7 - casingAtPump) / (0.433 * fspgr));
    const fluidLevelFt = Math.max(0, tvdPump - fluidOverPumpFt);
    const volEffPct = (theoDisplacementBPD > 0 && Number(well.grossProduction) > 0)
      ? (Number(well.grossProduction) / theoDisplacementBPD) * 100
      : pumpFillage * 100;
    const estPumpFriction = Math.max(0, (fMax - fMin) - fo);

    return {
      v1, v2, h3, h4,
      grossStroke,
      netStroke,
      pumpFillage,
      fluidLoad: fo,
      pipPsia,
      fluidOverPumpFt,
      fluidLevelFt,
      pAboveGauge: pAbove,
      theoDisplacementBPD,
      netProductionBPD,
      volEffPct,
      estPumpFriction,
      minPumpLoad: fMin,
      maxPumpLoad: fMax,
      apump: Ap
    };
  }

  function runDiagnostics(solverResult, well) {
    const rawCard = solverResult.pumpCard;
    const splitRaw = splitPumpCard(rawCard);
    const geomRaw = analyzeLoopGeometry(splitRaw, well);

    const noTubingCard = removeTubingStretch(rawCard, geomRaw.tubingMovementIn, splitRaw.minLoad, splitRaw.maxLoad);
    const activeCard = geomRaw.tubingMovementIn > 1.0 && !well.tubingAnchored ? noTubingCard : rawCard;
    const splitActive = activeCard === rawCard ? splitRaw : splitPumpCard(activeCard);
    const geom = activeCard === rawCard ? geomRaw : analyzeLoopGeometry(splitActive, well);

    const metrics = computeLineSettingsAndMetrics(rawCard, well, geom);
    const f = metrics.pumpFillage;
    const pctStr = `${Math.round(f * 100)}%`;

    const findings = [];
    const recommendations = [];
    let primarySummary = '';
    let cardExplanation = '';
    let severity = 'normal';

    const liftSeverity = (s) => {
      if (s === 'critical') severity = 'critical';
      else if (s === 'warning' && severity !== 'critical') severity = 'warning';
    };

    const isStuckOrParted = metrics.grossStroke < 0.25 * solverResult.surfaceStroke || (metrics.maxPumpLoad - metrics.minPumpLoad) < 250;
    const isGasLock = !isStuckOrParted && ((geom.upDiag & DIAG_BITS.GAS_EXP_OR_SB) > 0) && ((geom.dnDiag & DIAG_BITS.GAS_INTERFERENCE) > 0) && f < 0.15;

    if (isStuckOrParted) {
      liftSeverity('critical');
      primarySummary = 'Severe Undertravel / Possible Stuck Pump or Rod Part';
      findings.push({ tag: 'Critical', msg: 'There is severe undertravel or minimal downhole load transfer; rods may have parted or the plunger is stuck.' });
      cardExplanation += 'The reconstructed downhole card shows almost no enclosed work area or stroke relative to the surface card. ';
      recommendations.push('Verify polished rod load baseline (check for shallow/deep rod part), pressure-test tubing, and inspect pump spacing.');
    } else if (isGasLock) {
      liftSeverity('critical');
      primarySummary = 'Gas Lock Detected';
      findings.push({ tag: 'Critical', msg: 'The pump is gas locked (gas compression/expansion loop with <15% fluid fillage).' });
      cardExplanation += 'Free gas trapped inside the barrel compresses during downstroke and re-expands during upstroke so pressure never crosses tubing/casing pressure to open the valves. ';
      recommendations.push('Lower the pump intake below the perforations, respace the pump closer to bottom to minimize clearance volume, or install a gas anchor.');
    } else if ((geom.dnDiag & 7) === DIAG_BITS.FLUID_POUND) {
      let msg;
      if (f > 0.85) { msg = `There is slight fluid pound with ${pctStr} pump fillage.`; liftSeverity('warning'); }
      else if (f > 0.60) { msg = `There is fluid pound with ${pctStr} pump fillage.`; liftSeverity('warning'); }
      else if (f > 0.40) { msg = `There is severe fluid pound with only ${pctStr} pump fillage.`; liftSeverity('critical'); }
      else { msg = `There is fluid pound with only ${pctStr} pump fillage.`; liftSeverity('critical'); }
      primarySummary = f <= 0.60 ? 'Severe Fluid Pound' : 'Fluid Pound';
      findings.push({ tag: f <= 0.60 ? 'Critical' : 'Warning', msg });
      cardExplanation += `During the downstroke, the barrel is only partially filled (${pctStr}). The traveling valve remains closed until position drops to V2 (${metrics.v2.toFixed(1)} in), where the plunger impacts the fluid surface and produces a sharp load drop from H3 (${metrics.h3.toFixed(0)} lbf) to H4 (${metrics.h4.toFixed(0)} lbf). `;
      recommendations.push('To better match system production capacity with available inflow, reduce pumping speed (SPM), install a pump-off controller (POC), use a smaller plunger size, or shorten the stroke length.');
    } else if ((geom.dnDiag & 7) === DIAG_BITS.GAS_INTERFERENCE) {
      let msg;
      if (f >= 0.80) { msg = `There is slight gas interference with ${pctStr} pump fillage.`; liftSeverity('warning'); }
      else if (f >= 0.60) { msg = `There is gas interference with ${pctStr} pump fillage.`; liftSeverity('warning'); }
      else { msg = `There is severe gas interference with only ${pctStr} pump fillage.`; liftSeverity('critical'); }
      primarySummary = f < 0.60 ? 'Severe Gas Interference' : 'Gas Interference';
      findings.push({ tag: f < 0.60 ? 'Critical' : 'Warning', msg });
      cardExplanation += 'Compressed free gas inside the pump barrel slows the traveling valve opening on downstroke, creating a smooth concave unloading curve instead of a sharp vertical load drop. On the upstroke, trapped gas re-expansion delays standing valve opening. ';
      recommendations.push('Improve downhole gas separation (dip-tube / poor-boy gas anchor), lower the pump intake, or minimize pump dead-space.');
    } else {
      primarySummary = 'Full Pump';
      findings.push({ tag: 'Normal', msg: `The pump is full (${pctStr} fillage) and transferring fluid load cleanly.` });
      cardExplanation += `The pump card encloses a full, near-rectangular parallelogram loop between SV open (V1=${metrics.v1.toFixed(1)} in) and TV open (V2=${metrics.v2.toFixed(1)} in), transferring the fluid load Fo = ${metrics.fluidLoad.toFixed(0)} lbf cleanly across stroke reversals. `;
    }

    if (geom.tvLeakLevel) {
      const sev = geom.tvLeakLevel === DIAG_BITS.LEAK_SEVERE ? 'Severe' : (geom.tvLeakLevel === DIAG_BITS.LEAK_MODERATE ? 'Moderate' : 'Slight');
      liftSeverity(geom.tvLeakLevel === DIAG_BITS.LEAK_SLIGHT ? 'warning' : 'critical');
      findings.push({ tag: geom.tvLeakLevel === DIAG_BITS.LEAK_SLIGHT ? 'Warning' : 'Critical', msg: `There is a ${sev.toLowerCase()} traveling valve or plunger leak.` });
      cardExplanation += 'Rounding at the upper corners and declining load across the upstroke indicate fluid slipping past the traveling valve or worn plunger clearance. ';
      recommendations.push('Perform a physical Traveling Valve check; if severe leakage is confirmed, schedule a pump pull to replace plunger/TV ball-and-seat.');
    }
    if (geom.svLeakLevel) {
      const sev = geom.svLeakLevel === DIAG_BITS.LEAK_SEVERE ? 'Severe' : (geom.svLeakLevel === DIAG_BITS.LEAK_MODERATE ? 'Moderate' : 'Slight');
      liftSeverity(geom.svLeakLevel === DIAG_BITS.LEAK_SLIGHT ? 'warning' : 'critical');
      findings.push({ tag: geom.svLeakLevel === DIAG_BITS.LEAK_SLIGHT ? 'Warning' : 'Critical', msg: `There is a ${sev.toLowerCase()} standing valve leak.` });
      cardExplanation += 'Early load transfer or upward load creep along the downstroke indicates tubing fluid leaking back through the standing valve. ';
      recommendations.push('Perform a Standing Valve check; pull and inspect/replace standing valve assembly if leakage persists.');
    }

    const tbgMoveThresh = Math.max(1.5, 0.04 * metrics.grossStroke);
    if (geom.tubingMovementIn > tbgMoveThresh && (!well.tubingAnchored || geom.tubingMovementIn > 0.10 * metrics.grossStroke)) {
      liftSeverity('warning');
      if (well.tubingAnchored) {
        findings.push({ tag: 'Warning', msg: `There are ${geom.tubingMovementIn.toFixed(1)} in of tubing movement, which may indicate a malfunctioning or loose tubing anchor.` });
        recommendations.push('Inspect/reset the tubing anchor—an unseated anchor reduces effective pump stroke.');
      } else {
        findings.push({ tag: 'Warning', msg: `Unanchored tubing stretches by approximately ${geom.tubingMovementIn.toFixed(1)} in each stroke, tilting the pump card parallelogram.` });
        recommendations.push('Install a tubing anchor catcher near the pump depth to eliminate elastic tubing stretch and recover lost plunger stroke.');
      }
      cardExplanation += `Load transfer tilts diagonally along both sides of the card (~${geom.tubingMovementIn.toFixed(1)} in horizontal stretch shift) because unanchored tubing breathes elastically as fluid load shifts between SV and TV. `;
    }

    if (geom.hittingUp || geom.hittingDown) {
      liftSeverity('critical');
      const dir = geom.hittingUp && geom.hittingDown ? 'both up and down' : (geom.hittingUp ? 'up (top)' : 'down (bottom)');
      findings.push({ tag: 'Critical', msg: `The pump is incorrectly spaced and is hitting ${dir}.` });
      cardExplanation += `Sharp load spikes (>150 lbf) near stroke reversal confirm mechanical contact (${dir}). `;
      recommendations.push('Respace the rod string at the polished rod clamp immediately to prevent buckled rods or damaged pump internals.');
    }

    if (solverResult.surveySummary && solverResult.surveySummary.totalSideDragLbf > 250) {
      liftSeverity('warning');
      findings.push({
        tag: 'Warning',
        msg: `Deviated wellbore side-load drag totals ~${Math.round(solverResult.surveySummary.totalSideDragLbf)} lbf (max dogleg ${solverResult.surveySummary.maxDoglegDeg100.toFixed(2)} deg/100ft).`
      });
      recommendations.push('Review rod guide placement at high-dogleg intervals (>2 deg/100ft) and consider wheeled/molded guides to minimize rod-tubing wear.');
    }

    if (!recommendations.length) {
      recommendations.push('Pump mechanical condition and fillage are healthy. Continue routine dynamometer surveillance.');
    }

    return {
      rawCard,
      noTubingCard,
      upDiag: geom.upDiag,
      dnDiag: geom.dnDiag,
      matchScore10000: geom.matchScore10000,
      matchTitle: `${geom.bestUp.title} / ${geom.bestDn.title}`,
      metrics,
      tubingMovementIn: geom.tubingMovementIn,
      hittingUp: geom.hittingUp,
      hittingDown: geom.hittingDown,
      severity,
      primarySummary,
      findings,
      cardExplanation: cardExplanation.trim(),
      recommendations
    };
  }

  /**
   * API RP 11BR Modified Goodman Stress & % Loading per Rod Taper.
   */
  function getGradeTensileStrength(gradeStr) {
    const g = String(gradeStr || '').toUpperCase();
    if (g.includes('FIBER') || g.includes('FG') || g.includes('16399')) return 25000;
    if (g.includes('HS') || g.includes('HL') || g.includes('EL') || g.includes('UD') || g.includes('MMS') || g.includes('97')) return 140000;
    if (g.includes('K') && !g.includes('KD')) return 90000;
    if (g.includes('C') && !g.includes('COR')) return 90000;
    return 115000; // Grade D / KD default
  }

  function computeRodTaperStress(well, solver) {
    const rods = (well && (well.rodTapers || well.rods)) || [];
    const stations = (solver && solver.stations) || [];
    if (!rods.length || !stations.length) return [];

    const serviceFactor = Number(well.serviceFactor) > 0 ? Number(well.serviceFactor) : 0.9;
    const findNearestStation = (targetDepth) => {
      let bestSt = stations[0];
      let bestDist = Math.abs((stations[0].depth || 0) - targetDepth);
      for (let i = 1; i < stations.length; i++) {
        const d = Math.abs((stations[i].depth || 0) - targetDepth);
        if (d < bestDist) {
          bestDist = d;
          bestSt = stations[i];
        }
      }
      return bestSt;
    };

    let cumDepth = 0;
    return rods.map((r, idx) => {
      const topDepth = cumDepth;
      const len = Number(r.length) || 0;
      cumDepth += len;
      const botDepth = cumDepth;
      const diam = Number(r.diameter) || 0.75;
      const gradeLabel = r.grade || r.gradeKey || r.label || 'D';
      const isSinker = String(r.gradeKey || '').startsWith('sb-') || Number(r.code) === 8193 || diam >= 1.25;
      // XDIAG elevator-neck rule: 7/8" for 1.25" sinker bars, 1" for other sinker bars
      const stressDiam = isSinker ? (Math.abs(diam - 1.25) < 0.05 ? 0.875 : 1.0) : diam;
      const area = Math.PI * Math.pow(stressDiam / 2, 2);

      const topSt = findNearestStation(topDepth);
      const botSt = findNearestStation(botDepth);

      const maxLoad = Number(topSt.maxLoad) || 0;
      const minLoad = Number(topSt.minLoad) || 0;
      const botMinLoad = Number(botSt.minLoad) || 0;
      const peakStress = area > 0 ? maxLoad / area : 0;
      const minStress = area > 0 ? minLoad / area : 0;
      const botMinStress = area > 0 ? botMinLoad / area : 0;
      const ts = Number(r.tensile) > 0 ? Number(r.tensile) : getGradeTensileStrength(gradeLabel);
      const sAllow = (ts / 4 + 0.5625 * minStress) * serviceFactor;
      const goodmanPct = sAllow > 0 ? (peakStress / sAllow) * 100 : 0;

      return {
        index: idx + 1,
        diameter: diam,
        stressDiameter: stressDiam,
        isSinker,
        length: len,
        topDepth,
        botDepth,
        grade: gradeLabel,
        tensileStrength: ts,
        serviceFactor,
        maxLoad,
        minLoad,
        peakStress,
        minStress,
        botMinStress,
        allowStress: sAllow,
        goodmanPct,
        calcMethod: 'API MG'
      };
    });
  }

  /**
   * Builds the full XDIAG Expert Diagnostic Analysis Report + Surface/Power summary.
   */
  function buildExpertReport(well, solver, diag, gbAnalysis = null) {
    const m = diag.metrics || {};
    const surf = (well && well.surfaceCard) || [];
    const surfPtsCount = surf.length;
    const pprl = surfPtsCount ? Math.max(...surf.map(p => p.load)) : 0;
    const mprl = surfPtsCount ? Math.min(...surf.map(p => p.load)) : 0;
    const mprlPprlRatio = pprl > 0 ? mprl / pprl : 0;

    // Rod Stress Analysis
    const rodStress = computeRodTaperStress(well, solver);
    const maxRodLoadingPct = rodStress.length ? Math.max(...rodStress.map(r => r.goodmanPct)) : 0;
    const overloadedRods = rodStress.filter(r => r.goodmanPct > 100);

    // Surface / Gearbox / Power metrics
    const pu = (well && well.pumpingUnit) || {};
    const structRatingLbs = (Number(pu.structRating) || 0) * 100;
    const unitStructLoadingPct = structRatingLbs > 0 ? (pprl / structRatingLbs) * 100 : null;

    const gbSum = gbAnalysis && gbAnalysis.summary ? gbAnalysis.summary : null;
    const gbRes = gbAnalysis && gbAnalysis.results ? gbAnalysis.results : null;
    const spm = Number(well.spm) || 8.0;
    const rt = Number(well.runtimeHours) || 24.0;
    const elecCost = Number(well.electricityCost) > 0 ? Number(well.electricityCost) : 0.05;
    const motorHp = Number(well.motor && well.motor.hp) || 0;

    // Fallback PRHP from surface card area if gbAnalysis not provided
    let prhp = gbSum ? gbSum.prPowerHp : 0;
    if (!gbSum && surfPtsCount >= 4) {
      let area = 0;
      for (let i = 0; i < surfPtsCount; i++) {
        const j = (i + 1) % surfPtsCount;
        area += (surf[i].pos * surf[j].load - surf[j].pos * surf[i].load) * 0.5;
      }
      prhp = (Math.abs(area) / 12.0) * (spm / 33000.0);
    }

    const hasExistingCb = !!(gbSum && Math.abs(gbSum.M_existing || 0) > 100) ||
      !!(well.counterbalance && well.counterbalance.entered && Math.abs(well.counterbalance.val3 || 0) > 100);
    const gbLoadingExistPct = (gbSum && hasExistingCb) ? gbSum.gbLoading * 100 : null;
    const gbLoadingOptPct = gbSum ? gbSum.gbLoadingOpt * 100 : null;
    const plhp = (gbSum && gbSum.gbLoading > 0) ? (prhp / gbSum.gbLoading) : null;
    const prhpPlhpRatio = (plhp && plhp > 0) ? (prhp / plhp) : null;
    const motorPowerHp = gbSum ? gbSum.motorPowerHp : (prhp / 0.81);
    const motorLoadingPct = motorHp > 0 ? (motorPowerHp / motorHp) * 100 : null;

    // Energy & Cost (XDIAG: 0.7457 kW/HP * runtimeHours / motorEff)
    const dailyKwh = motorPowerHp * 0.7457 * rt;
    const monthlyBill = dailyKwh * 30.5 * elecCost;
    const grossProd = Number(well.grossProduction) > 0 ? Number(well.grossProduction) : (m.netProductionBPD || 0);
    const wc = Math.max(0, Math.min(100, Number(well.waterCut) || 0)) / 100;
    const oilBpd = grossProd * (1 - wc);
    const costPerBblFluid = grossProd > 0 ? (dailyKwh * elecCost) / grossProd : null;
    const costPerBblOil = oilBpd > 0 ? (dailyKwh * elecCost) / oilBpd : null;

    // Hydraulic HP & System Efficiency (Motor -> Pump)
    const dpPsi = Math.max(0, (m.pAboveGauge || 0) - Math.max(0, (m.pipPsia || 14.7) - 14.7));
    const hydraulicHp = 0.00001701 * grossProd * dpPsi;
    const systemEffPct = motorPowerHp > 0 ? Math.min(99, (hydraulicHp / motorPowerHp) * 100) : 0;

    // Load Cell Shift check (negative downhole min load indicates load cell reading low)
    let loadShiftLbs = 0;
    if (m.minPumpLoad < -50) {
      loadShiftLbs = Math.round(Math.abs(m.minPumpLoad) + 150);
    }

    // IPR Drawdown Potential (Fetkovich N=1 / linear PI approximation when PIP > 30 psig & oil > 0)
    let iprPotential = null;
    const pipGauge = Math.max(0, (m.pipPsia || 14.7) - 14.7);
    if (pipGauge > 30 && oilBpd > 0 && (m.fluidOverPumpFt || 0) > 100) {
      const estResPress = Math.max(pipGauge * 1.45, 0.433 * (well.fluidSPGR || 0.9) * (well.pumpDepth || 5000) * 0.85);
      const drawdown = Math.max(100, estResPress - pipGauge);
      const addFactor = Math.min(2.5, pipGauge / drawdown);
      const addOil = oilBpd * addFactor;
      iprPotential = {
        currentOilBpd: oilBpd,
        additionalOilBpd: addOil,
        totalOilBpd: oilBpd + addOil,
        targetPipPsig: 0
      };
    }

    // --- Build XDIAG-style expert report sections ---
    const downholeAnalysis = [];
    const primaryMsg = diag.findings && diag.findings[0] ? diag.findings[0].msg : diag.primarySummary;
    const secondaryMsgs = (diag.findings || []).slice(1).map(f => f.msg).join(' ');
    const flText = (m.fluidOverPumpFt || 0) <= 25
      ? `GSDyno estimates the fluid level at the pump, corresponding to a pump intake pressure of ${(m.pipPsia || 14.7).toFixed(1)} psi.`
      : `GSDyno estimates the fluid level at ${Math.round(m.fluidLevelFt)} feet from surface (${Math.round(m.fluidOverPumpFt)} feet over pump), corresponding to a pump intake pressure of ${(m.pipPsia || 14.7).toFixed(1)} psi.`;
    let p1 = `${primaryMsg}${secondaryMsgs ? ' ' + secondaryMsgs : ''} ${flText}`;
    if (iprPotential && iprPotential.additionalOilBpd >= 1.0) {
      p1 += ` If the pump intake pressure is reduced to the target minimum of 0.0 psi, ${iprPotential.additionalOilBpd.toFixed(1)} additional barrels of oil can be produced, for a total of ${iprPotential.totalOilBpd.toFixed(1)} BPD oil.`;
    }
    downholeAnalysis.push(p1);
    if (surfPtsCount > 0 && surfPtsCount < 70) {
      downholeAnalysis.push('Warning: The results in this case may be unreliable because the dynamometer card contains too few points. Please see the Input Data Analysis section for more details.');
    }

    const rodStressAnalysis = [];
    if (overloadedRods.length === 0) {
      rodStressAnalysis.push('The rod string is not overloaded.');
    } else {
      rodStressAnalysis.push(overloadedRods.map(r => `Rod taper #${r.index} (${r.diameter}" ${r.grade}) is overloaded at ${r.goodmanPct.toFixed(1)}% API MG.`).join(' '));
    }

    const surfaceEquipmentAnalysis = [];
    if (gbLoadingExistPct === null && gbLoadingOptPct !== null) {
      surfaceEquipmentAnalysis.push(`The gearbox loading for existing conditions cannot be calculated because there is no counterbalance information. The gearbox will be ${Math.round(gbLoadingOptPct)}% loaded if you balance the pumping unit for minimum torque.`);
    } else if (gbLoadingExistPct !== null && gbLoadingOptPct !== null) {
      const gbStr = gbLoadingExistPct > 100
        ? `The gearbox is ${Math.round(gbLoadingExistPct - 100)}% overloaded.`
        : `The gearbox is not overloaded (${Math.round(gbLoadingExistPct)}% loaded).`;
      const mExist = Math.abs(gbSum.M_existing || 0);
      const mOpt = Math.abs(gbSum.M_optimized || 0);
      const imbal = mOpt > 0 ? Math.abs(mExist - mOpt) / mOpt : 0;
      const imbalStr = imbal <= 0.02 ? 'The pumping unit is in good balance.'
        : imbal <= 0.06 ? 'The pumping unit is slightly out of balance.'
        : imbal <= 0.20 ? 'The pumping unit is out of balance.'
        : 'The pumping unit is severely out of balance.';
      const balStr = (imbal > 0.02 && gbLoadingOptPct < gbLoadingExistPct)
        ? ` Balancing the unit for minimum torque will lower the gearbox loading to ${Math.round(gbLoadingOptPct)}%.`
        : '';
      surfaceEquipmentAnalysis.push(`${gbStr} ${imbalStr}${balStr}`);
    } else {
      surfaceEquipmentAnalysis.push('Run Gearbox Torque Analysis to evaluate gearbox loading and counterbalance optimization.');
    }

    if (unitStructLoadingPct !== null) {
      surfaceEquipmentAnalysis.push(
        unitStructLoadingPct > 100.5
          ? `The structure of the pumping unit is ${Math.round(unitStructLoadingPct - 100)}% overloaded.`
          : 'The structure of the pumping unit is not overloaded.'
      );
    }

    const inputDataAnalysis = [];
    if (surfPtsCount > 0 && surfPtsCount < 70) {
      inputDataAnalysis.push(`Warning: The measured dynamometer card contains only ${surfPtsCount} points. At least 70 points are recommended for more accurate results.`);
    }
    if (Math.abs(loadShiftLbs) >= 200) {
      const dir = loadShiftLbs > 0 ? 'low' : 'high';
      inputDataAnalysis.push(`The load cell appears to be reading ${dir} by ${Math.abs(loadShiftLbs)} lbs. This load shift was not corrected.`);
    }
    if (Number(well.grossProduction) > 0 && m.netProductionBPD > 0) {
      const pctDiff = ((m.netProductionBPD - Number(well.grossProduction)) / Number(well.grossProduction)) * 100;
      if (pctDiff >= 30) {
        inputDataAnalysis.push(`The calculated pump displacement is ${Math.round(pctDiff)}% higher than the production rate you entered. This indicates that there may be a tubing leak, the production data you entered may be incorrect, the actual plunger size may be smaller than the plunger size you entered, or the pump fillage for steady state conditions may be lower than the downhole pump card shows.`);
      } else if (pctDiff <= -30) {
        inputDataAnalysis.push(`The calculated pump displacement is ${Math.round(Math.abs(pctDiff))}% lower than the production rate you entered. Verify entered gross production, runtime hours, and plunger size.`);
      }
    }
    if (((diag.dnDiag & 7) === DIAG_BITS.GAS_INTERFERENCE && (m.pumpFillage || 1) < 0.60) || diag.svLeakLevel || diag.tvLeakLevel) {
      inputDataAnalysis.push('Due to the condition of the pump, the rod-tubing friction coefficient could not be reliably estimated.');
    }
    if (inputDataAnalysis.length === 0) {
      inputDataAnalysis.push('No input data quality warnings detected.');
    }

    const dynamometerCardProcessingOptions = [
      'Surface positions are shifted so the minimum position is 0 in; GSDyno does not apply a non-kinematic position correction.',
      'No phase-shift correction is applied. If acquisition starts more than 10% of stroke above the minimum position, GSDyno rotates the point sequence to start at the minimum position.',
      `Measured card contains ${surfPtsCount} points (${Number(well.ntstepsUpstroke) || 0} classified on the upstroke).`
    ];

    return {
      surfaceSummary: {
        pprl,
        mprl,
        mprlPprlRatio,
        prhp,
        plhp,
        prhpPlhpRatio,
        systemEffPct,
        maxRodLoadingPct,
        unitStructLoadingPct,
        gbLoadingExistPct,
        gbLoadingOptPct,
        motorLoadingPct,
        motorPowerHp,
        dailyKwh,
        monthlyBill,
        costPerBblFluid,
        costPerBblOil,
        loadShiftLbs,
        surfPtsCount
      },
      rodStress,
      iprPotential,
      sections: {
        downholeEquipmentAnalysis: downholeAnalysis,
        rodStressAnalysis,
        surfaceEquipmentAnalysis,
        inputDataAnalysis,
        dynamometerCardProcessingOptions
      }
    };
  }

  const api = {
    DIAG_BITS,
    PATTERN_POINTS,
    splitPumpCard,
    analyzeLoopGeometry,
    removeTubingStretch,
    computeLineSettingsAndMetrics,
    runDiagnostics,
    computeRodTaperStress,
    buildExpertReport
  };

  XDiag.Diagnostics = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
