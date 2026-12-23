(function (GRoD) {
  "use strict";
  const { findUnitById, findRodGrade, defaultWeightPerFt, calculateWellDeviationForSurvey, analyzeDeviationAndGuides, computeUnitCycle, computeFourBarStrokeIn, evaluateReducerTorque, balanceCounterweights, runWaveEquation, runMotorAndElectricalAnalysis, performGibbsDownholeDiagnostic, evaluateRodStringLoading, designEmpiricalTaperLengths, buildRodStringByOption, runApiRP11L, runApiUnitSearch, calculateFluidProperties, calculateWellboreFluidPressures, calculatePumpCapacityAndEfficiency, calculateIPR, buildRodPhysics, calculateTubingStretchIn, calculateStaticRodStretchIn } = GRoD;
/**
 * GRoD Unified Simulation Orchestrator
 * Runs the complete end-to-end GRoD physics pipeline on a normalized English-unit caseData object.
 */








function resolveUnitForCase(caseData) {
  const base = findUnitById(caseData.unit.unitID);
  if (caseData.unit.selectHydraulic) {
    return {
      ...base,
      unitType: 6,
      stroke: caseData.unit.hydraulicStroke || 180,
      structureRating: caseData.unit.hydraulicRating || 30000,
    };
  }
  const custom = caseData.unit.customGeometry;
  const resolved = custom ? { ...base, ...custom } : { ...base };
  // Resolve crank radius R from the active crank hole when no custom R override is given
  if (!(custom && custom.R > 0) && Array.isArray(base.crankHoles) && base.crankHoles.length > 0) {
    const holeMatch = String(caseData.unit.crankHole || '').match(/(?:^|\bhole\s*)(\d+)/i);
    const holeNum = holeMatch ? Number(holeMatch[1]) : null;
    const targetStroke = Number(caseData.unit.strokeOverride) || 0;
    let matched = holeNum ? base.crankHoles.find((h) => Number(h.hole) === holeNum && h.R > 0) : null;
    if (matched && targetStroke > 0 && Math.abs(matched.stroke - targetStroke) > 3) {
      matched = null;
    }
    if (!matched && targetStroke > 0) {
      const closest = base.crankHoles
        .filter((h) => h.R > 0 && h.stroke > 0)
        .reduce((best, h) => (!best || Math.abs(h.stroke - targetStroke) < Math.abs(best.stroke - targetStroke) ? h : best), null);
      if (closest && Math.abs(closest.stroke - targetStroke) <= 1.5) matched = closest;
    }
    if (matched) resolved.R = matched.R;
  }
  return resolved;
}

function ensureValidTapers(caseData) {
  const { well, pump, rods } = caseData;
  const L = Math.max(200, well.pumpDepth || 5000);
  const raw = rods.tapers || [];
  const hasAuto = raw.length === 0 || raw.some((t) => t.autoLength || t.length <= 0);

  if (!hasAuto) {
    return raw.map((t) => {
      const g = findRodGrade(t.rodTypeId);
      return {
        ...t,
        modulus: t.modulus || g.modulus,
        mts: t.mts || g.mts,
        weightPerFt: t.weightPerFt > 0 ? t.weightPerFt : defaultWeightPerFt(t.diameter, g.isSteel),
      };
    });
  }

  // Empirical stress-equalized auto taper lengths (matches GRoD TaperDesignOption != 1)
  const nonSinker = raw.filter((t) => !(rods.includeSinkerBar && Math.abs(t.diameter - (rods.sinkerBarDiameter || 0)) < 0.02 && t.length > 0));
  const sinker = raw.find((t) => rods.includeSinkerBar && Math.abs(t.diameter - (rods.sinkerBarDiameter || 0)) < 0.02 && t.length > 0);
  const diams = nonSinker.length > 0 ? nonSinker.map((t) => t.diameter) : [1.0, 0.875, 0.75];
  const rtypes = nonSinker.length > 0 ? nonSinker.map((t) => t.rodTypeId || 7) : [7, 7, 7];

  return designEmpiricalTaperLengths({
    pumpDepth: L,
    pumpDiameter: pump.diameter || 1.75,
    fluidGradient: well.tubingGradient || 0.433,
    tubingPressure: well.tubingPressure || 50,
    pip: well.pumpIntakePressure || 100,
    diameters: diams,
    rodTypeIds: rtypes,
    sinkerBarLength: rods.includeSinkerBar ? (rods.sinkerBarLength || (sinker ? sinker.length : 200)) : 0,
    sinkerBarDiameter: rods.sinkerBarDiameter || (sinker ? sinker.diameter : 1.25),
    sinkerBarTypeId: sinker ? sinker.rodTypeId : 1,
    serviceFactor: rods.serviceFactor || 0.9,
    spm: pump.spm || 8,
    strokeIn: caseData.unit.strokeOverride || 144,
  });
}

function runFullGRoDAnalysis(caseData) {
  const normalizedTapers = ensureValidTapers(caseData);
  const effectiveCase = {
    ...caseData,
    pump: { ...caseData.pump },
    rods: { ...caseData.rods, tapers: normalizedTapers },
  };

  const unit = resolveUnitForCase(effectiveCase);
  // Resolve Pumping Speed Option (1 = Input SPM, 2 = Desired BPD, 3 = Calculate by Sheaves)
  const spdOpt = effectiveCase.motor?.pumpingSpeedOption || 1;
  if (spdOpt === 2 && (effectiveCase.motor?.desiredProductionBPD || 0) > 0) {
    const dp = effectiveCase.pump.diameter || 1.75;
    const strokeEst = (effectiveCase.unit.strokeOverride > 0 ? effectiveCase.unit.strokeOverride : unit.stroke) * 0.9;
    const fillF = effectiveCase.pump.pumpFillageOption === 1 ? 1.0 : Math.max(0.25, (effectiveCase.pump.percentFillage || 80) / 100);
    const estSpm = effectiveCase.motor.desiredProductionBPD / Math.max(1e-3, 0.1166 * strokeEst * dp * dp * fillF);
    effectiveCase.pump.spm = Math.max(1.5, Math.min(20, Math.round(estSpm * 100) / 100));
  } else if (spdOpt === 3 && (effectiveCase.motor?.motorSheaveDiam || 0) > 0) {
    const mSpec = GRoD.getNemaGenericMotorPerformance ? GRoD.getNemaGenericMotorPerformance({
      motorID: effectiveCase.motor.motorID,
      powerRatingHP: effectiveCase.motor.powerRatingHP,
      lineFrequencyHz: effectiveCase.motor.lineFrequencyHz || 60,
      ratedVolts: effectiveCase.motor.ratedVolts || 0,
      slipMode: effectiveCase.motor.slipMode || 'nemaD',
    }) : { avgRPM: 1175 };
    const uSh = effectiveCase.motor.reducerSheaveDiam > 0 ? effectiveCase.motor.reducerSheaveDiam : (unit.reducerRating >= 912 ? 44 : 36);
    const sBelt = 1 - Math.max(0, Math.min(0.15, (effectiveCase.motor.nominalBeltSlipPct || 1) / 100));
    const calcSpm = (mSpec.avgRPM * effectiveCase.motor.motorSheaveDiam * sBelt) / ((unit.gearRatio || 29.88) * uSh);
    effectiveCase.pump.spm = Math.max(1.5, Math.min(20, Math.round(calcSpm * 100) / 100));
  }

  const cycle = computeUnitCycle({
    unit,
    strokeOverride: effectiveCase.unit.strokeOverride || 0,
    rotationKey: effectiveCase.unit.rotationKey || 1,
    spm: effectiveCase.pump.spm || 8,
    upstrokeTimePct: effectiveCase.unit.upstrokeTimePct || 50,
    downstrokeTimePct: effectiveCase.unit.downstrokeTimePct || 50,
  });

  // 1. 3D Wellbore Deviation Trajectory
  const trajectory = calculateWellDeviationForSurvey(effectiveCase.survey, effectiveCase.well.pumpDepth);

  // Preliminary fluid load for deviation side-load analysis
  const Ap = 0.7853982 * (effectiveCase.pump.diameter || 1.75) ** 2;
  const estFluidLoad = Math.max(200, Ap * ((effectiveCase.well.tubingPressure || 50) + (effectiveCase.well.tubingGradient || 0.433) * (effectiveCase.well.pumpDepth || 5000) - (effectiveCase.well.pumpIntakePressure || 100)) + (effectiveCase.pump.pumpLoadAdj || 0));
  const avgRho = normalizedTapers[0]?.modulus < 15 ? 125 : 490;
  const buoyFactor = 1 - ((effectiveCase.well.tubingGradient || 0.433) * 144) / avgRho;

  const devAnalysis = analyzeDeviationAndGuides({
    trajectory,
    pumpDepth: effectiveCase.well.pumpDepth,
    tapers: normalizedTapers,
    buoyancyFactor: buoyFactor,
    fluidLoadOnPump: estFluidLoad,
    pumpDiameter: effectiveCase.pump.diameter || 1.75,
    wellDeviationType: effectiveCase.well.wellDeviationType,
    fluidGradient: effectiveCase.well.tubingGradient || 0.433,
    tubingPressure: effectiveCase.well.tubingPressure || 50,
    rodLengthSteel: effectiveCase.rods.rodLengthSteel || 25,
    rodLengthFiberglass: effectiveCase.rods.rodLengthFiberglass || 37.5,
    rodFrictionCoeff: effectiveCase.rods.rodFrictionCoeff ?? 0.2,
    moldedRatio: effectiveCase.rods.moldedGuideFrictionRatio || 1.5,
    wheeledRatio: effectiveCase.rods.wheeledGuideFrictionRatio || 0.5,
    maxSideBase: effectiveCase.rods.maxSideLoadBase || 50,
    maxSideMolded: effectiveCase.rods.maxSideLoadMolded || 40,
    maxSideWheeled: effectiveCase.rods.maxSideLoadWheeled || 200,
    addGuideWeight: effectiveCase.rods.addGuideWeight,
    isPolyLined: !!effectiveCase.well.polyLinedTubing,
  });

  // 2. Forward Wave Equation (initial constant-speed pass)
  let waveResult = runWaveEquation({
    caseData: effectiveCase,
    unit,
    cycle,
    devAnalysis,
    nCycles: 4,
  });

  // 3. Gearbox Reducer Torque & Counterbalance
  let torqueResult = evaluateReducerTorque({
    unit,
    cycle,
    surfLoads: waveResult.surfLoadsAtCycle,
    cbalOption: effectiveCase.unit.cbalOption || 0,
    actualCBal: effectiveCase.unit.actualCBal || 0,
    existingUnbalance: effectiveCase.unit.existingUnbalance ?? null,
    airPmax: effectiveCase.unit.maxAirPressure || null,
    airPmin: effectiveCase.unit.minAirPressure || null,
    spm: effectiveCase.pump.spm,
  });

  // 4. Motor Slip & 3-Phase Electrical Power
  let electricalResult = runMotorAndElectricalAnalysis({
    caseData: effectiveCase,
    unit,
    cycle,
    waveResult,
    torqueResult,
  });

  // Coupled Motor-Slip 2nd Wave Pass: feed instantaneous crank speed back into the
  // wave equation via customStepDtRatio (dt_i proportional to 1 / spm_i) so surface
  // excitation reflects motor slowdown on peak torque strokes.
  if (effectiveCase.motor.considerMotorSlip && electricalResult.series && electricalResult.series.length >= 4) {
    const spms = electricalResult.series.map((s) => s.spmInst);
    let minSpm = Infinity;
    let maxSpm = -Infinity;
    for (let i = 0; i < spms.length; i++) {
      if (Number.isFinite(spms[i]) && spms[i] > 0) {
        if (spms[i] < minSpm) minSpm = spms[i];
        if (spms[i] > maxSpm) maxSpm = spms[i];
      }
    }
    if (maxSpm > minSpm + 1e-3 && minSpm > 0) {
      const dtRatios = spms.map((s) => 1 / Math.max(0.2 * maxSpm, s));
      waveResult = runWaveEquation({
        caseData: effectiveCase,
        unit,
        cycle,
        devAnalysis,
        customStepDtRatio: dtRatios,
        nCycles: 4,
      });
      torqueResult = evaluateReducerTorque({
        unit,
        cycle,
        surfLoads: waveResult.surfLoadsAtCycle,
        cbalOption: effectiveCase.unit.cbalOption || 0,
        actualCBal: effectiveCase.unit.actualCBal || 0,
        existingUnbalance: effectiveCase.unit.existingUnbalance ?? null,
        airPmax: effectiveCase.unit.maxAirPressure || null,
        airPmin: effectiveCase.unit.minAirPressure || null,
        spm: effectiveCase.pump.spm,
      });
      electricalResult = runMotorAndElectricalAnalysis({
        caseData: effectiveCase,
        unit,
        cycle,
        waveResult,
        torqueResult,
      });
    }
  }

  // Update Gearbox Torque with rotary inertia term if motor slip is enabled
  const finalTorqueResult = effectiveCase.motor.considerMotorSlip
    ? evaluateReducerTorque({
        unit,
        cycle,
        surfLoads: waveResult.surfLoadsAtCycle,
        cbalOption: effectiveCase.unit.cbalOption || 0,
        actualCBal: effectiveCase.unit.actualCBal || 0,
        existingUnbalance: effectiveCase.unit.existingUnbalance ?? null,
        airPmax: effectiveCase.unit.maxAirPressure || null,
        airPmin: effectiveCase.unit.minAirPressure || null,
        crankSpeedsSPM: electricalResult.series.map((s) => s.spmInst),
        slowSpeedInertiaSlugFt2: electricalResult.inertToSlowSpeed,
        spm: effectiveCase.pump.spm,
      })
    : torqueResult;

  // Compute IN BALANCE comparison benchmark (auto-optimized CBal, Report Column 2)
  const inBalanceTorqueResult = evaluateReducerTorque({
    unit,
    cycle,
    surfLoads: waveResult.surfLoadsAtCycle,
    cbalOption: 0,
    actualCBal: 0,
    existingUnbalance: effectiveCase.unit.existingUnbalance ?? null,
    airPmax: effectiveCase.unit.maxAirPressure || null,
    airPmin: effectiveCase.unit.minAirPressure || null,
    crankSpeedsSPM: effectiveCase.motor.considerMotorSlip ? electricalResult.series.map((s) => s.spmInst) : null,
    slowSpeedInertiaSlugFt2: electricalResult.inertToSlowSpeed,
    spm: effectiveCase.pump.spm,
  });
  finalTorqueResult.inBalance = inBalanceTorqueResult;

  // 5. Rod Fatigue Loading (Goodman / Manufacturer Curves)
  const rodLoadingResult = evaluateRodStringLoading({
    taperLoads: waveResult.taperLoads,
    serviceFactor: effectiveCase.rods.serviceFactor || 0.9,
    applyDerating: !!effectiveCase.rods.applyDerating,
  });

  // 6. API RP 11L Side-by-Side Comparison
  const apiResult = runApiRP11L({
    tapers: normalizedTapers,
    pumpDepth: effectiveCase.well.pumpDepth,
    pumpDiameter: effectiveCase.pump.diameter,
    strokeIn: cycle.strokeIn,
    spm: effectiveCase.pump.spm,
    tubingSizeKey: effectiveCase.well.tubingSizeKey || 3,
    anchored: (effectiveCase.well.tubingAnchorDepth || 0) >= effectiveCase.well.pumpDepth - 10,
    fluidSG: (effectiveCase.well.tubingGradient || 0.433) / 0.433,
    tubingPressure: effectiveCase.well.tubingPressure || 50,
    pip: effectiveCase.well.pumpIntakePressure || 100,
    unitType: unit.unitType <= 3 ? unit.unitType : 1,
    serviceFactor: effectiveCase.rods.serviceFactor || 0.9,
  });

  // 7. Fluid PVT, PIP & Reservoir IPR
  const fluidPressures = calculateWellboreFluidPressures({
    oilAPI: effectiveCase.well.oilGravityAPI || 35,
    waterCutPct: effectiveCase.well.waterCut || 0,
    waterSG: effectiveCase.well.waterSG || 1.02,
    pumpDepth: effectiveCase.well.pumpDepth,
    fluidLevelFromSurf: effectiveCase.well.trueFluidDepth || (effectiveCase.well.pumpDepth * 0.8),
    casingPressure: effectiveCase.well.casingPressure || 0,
  });

  const iprResult = calculateIPR({
    mode: effectiveCase.ipr?.mode || 'Vogel',
    staticPressure: effectiveCase.ipr?.staticPressure || 2000,
    bubblePoint: effectiveCase.ipr?.bubblePoint || 1400,
    testPwf: effectiveCase.ipr?.testPwf || 1000,
    testOilRate: effectiveCase.ipr?.testOilRate || 150,
    testWaterRate: effectiveCase.ipr?.testWaterRate || 100,
    pumpDepth: effectiveCase.well.pumpDepth,
    reservoirDepth: effectiveCase.ipr?.reservoirDepth || effectiveCase.well.pumpDepth,
    gradBelowPump: effectiveCase.ipr?.gradBelowPump || effectiveCase.well.tubingGradient || 0.433,
    targetPumpCapacityBPD: waveResult.summary.totalLiquidBPD,
  });

  const pumpCapResult = calculatePumpCapacityAndEfficiency({
    oilRateBPD: waveResult.summary.bopd,
    waterRateBPD: waveResult.summary.bwpd,
    oilAPI: effectiveCase.well.oilGravityAPI || 35,
    pip: effectiveCase.well.pumpIntakePressure || 100,
    tubingPressure: effectiveCase.well.tubingPressure || 50,
    tubingGradient: effectiveCase.well.tubingGradient || 0.433,
    pumpDepth: effectiveCase.well.pumpDepth,
    pumpDiameter: effectiveCase.pump.diameter || 1.75,
    plungerClearanceIn: effectiveCase.pump.plungerClearanceIn || 0.003,
    plungerLengthFt: effectiveCase.pump.plungerLengthFt || 4,
    gasVentingEffPct: effectiveCase.pump.gasVentingEff || 50,
    actualPumpDisplacementBPD: waveResult.summary.grossCapacityBPD,
    runtimeHours: effectiveCase.motor.runtimeHours || 24,
  });

  // 8. SPM Sweep (2..14 SPM) using API RP 11L for quick sensitivity chart
  const spmSweep = [];
  for (let s = 2; s <= 14; s += 2) {
    const r = runApiRP11L({
      tapers: normalizedTapers,
      pumpDepth: effectiveCase.well.pumpDepth,
      pumpDiameter: effectiveCase.pump.diameter,
      strokeIn: cycle.strokeIn,
      spm: s,
      tubingSizeKey: effectiveCase.well.tubingSizeKey || 3,
      anchored: (effectiveCase.well.tubingAnchorDepth || 0) >= effectiveCase.well.pumpDepth - 10,
      fluidSG: (effectiveCase.well.tubingGradient || 0.433) / 0.433,
      tubingPressure: effectiveCase.well.tubingPressure || 50,
      pip: effectiveCase.well.pumpIntakePressure || 100,
      unitType: unit.unitType <= 3 ? unit.unitType : 1,
      serviceFactor: effectiveCase.rods.serviceFactor || 0.9,
    });
    if (r) spmSweep.push({ spm: s, pd: r.pd, pprl: r.pprl, ptM: r.ptMInLbf, prhp: r.prhp, rodPct: r.rodLoadingPct });
  }

  const resultObj = {
    effectiveCase,
    unit,
    cycle,
    trajectory,
    devAnalysis,
    waveResult,
    torqueResult: finalTorqueResult,
    electricalResult,
    rodLoadingResult,
    apiResult,
    fluidPressures,
    iprResult,
    pumpCapResult,
    spmSweep,
  };
  if (GRoD.evaluateGSRoDExpertScore) {
    resultObj.expertScore = GRoD.evaluateGSRoDExpertScore(resultObj);
  }
  return resultObj;
}

/**
 * Maps a closed-loop measured surface dyno card [{ pos, load }, ...] onto the 72-step kinematic cycle.
 * Splits the loop at BDC (min pos) and TDC (max pos), identifies upstroke (higher mean load) vs downstroke,
 * and interpolates load at each cycle step's normalized position.
 */
function mapMeasuredSurfaceCardToCycle(surfaceCardPts, cycle) {
  const nRaw = surfaceCardPts.length;
  let minPos = Infinity, maxPos = -Infinity;
  let iBDC = 0, iTDC = 0;
  let pprl = -Infinity, mprl = Infinity;
  for (let i = 0; i < nRaw; i++) {
    const p = surfaceCardPts[i].pos;
    const ld = surfaceCardPts[i].load;
    if (p < minPos) { minPos = p; iBDC = i; }
    if (p > maxPos) { maxPos = p; iTDC = i; }
    if (ld > pprl) pprl = ld;
    if (ld < mprl) mprl = ld;
  }
  const strokeIn = Math.max(1e-3, maxPos - minPos);

  const arcForward = [];
  for (let k = 0; k < nRaw; k++) {
    const idx = (iBDC + k) % nRaw;
    arcForward.push({ x: (surfaceCardPts[idx].pos - minPos) / strokeIn, y: surfaceCardPts[idx].load });
    if (idx === iTDC) break;
  }
  const arcBackward = [];
  for (let k = 0; k < nRaw; k++) {
    const idx = (iBDC - k + nRaw) % nRaw;
    arcBackward.push({ x: (surfaceCardPts[idx].pos - minPos) / strokeIn, y: surfaceCardPts[idx].load });
    if (idx === iTDC) break;
  }
  const meanY = (arr) => arr.reduce((s, p) => s + p.y, 0) / Math.max(1, arr.length);
  const upArc = (meanY(arcForward) >= meanY(arcBackward) ? arcForward : arcBackward)
    .slice().sort((a, b) => a.x - b.x);
  const dnArc = (meanY(arcForward) >= meanY(arcBackward) ? arcBackward : arcForward)
    .slice().sort((a, b) => a.x - b.x);

  const interpArc = (arc, xNorm) => {
    if (arc.length === 0) return 0;
    if (xNorm <= arc[0].x) return arc[0].y;
    if (xNorm >= arc[arc.length - 1].x) return arc[arc.length - 1].y;
    for (let i = 0; i < arc.length - 1; i++) {
      if (xNorm >= arc[i].x && xNorm <= arc[i + 1].x) {
        const dx = arc[i + 1].x - arc[i].x;
        const r = dx > 1e-9 ? (xNorm - arc[i].x) / dx : 0;
        return arc[i].y + r * (arc[i + 1].y - arc[i].y);
      }
    }
    return arc[arc.length - 1].y;
  };

  const cPts = cycle.points;
  let iPeak = 0;
  for (let i = 1; i < cPts.length; i++) {
    if (cPts[i].posNorm > cPts[iPeak].posNorm) iPeak = i;
  }
  const surfLoadsAtCycle = cPts.map((pt, i) => interpArc(i <= iPeak ? upArc : dnArc, pt.posNorm));
  return { surfLoadsAtCycle, surfaceStrokeIn: strokeIn, pprl, mprl };
}

/**
 * Full Diagnostic Simulation Driven by a Real Measured Surface Card (.dat / .dyn / CSV).
 * Computes actual structural loading, gearbox torque, needed counterbalance, rod loading,
 * motor electrical performance, and Inverse Gibbs downhole card.
 */
function runDiagnosticGRoDAnalysis(caseData, surfaceCardPts, measuredSpm = null) {
  if (!surfaceCardPts || surfaceCardPts.length < 8) {
    throw new Error('Diagnostic simulation requires at least 8 (Position, Load) surface card points.');
  }
  const normalizedTapers = ensureValidTapers(caseData);
  const spmUse = (measuredSpm && measuredSpm > 0) ? measuredSpm : (caseData.pump.spm || 8);

  let minPos = Infinity, maxPos = -Infinity;
  for (const pt of surfaceCardPts) {
    if (pt.pos < minPos) minPos = pt.pos;
    if (pt.pos > maxPos) maxPos = pt.pos;
  }
  const measuredStrokeIn = Math.max(10, maxPos - minPos);

  const effectiveCase = {
    ...caseData,
    pump: { ...caseData.pump, spm: spmUse },
    unit: { ...caseData.unit, strokeOverride: measuredStrokeIn },
    rods: { ...caseData.rods, tapers: normalizedTapers },
  };
  const unit = resolveUnitForCase(effectiveCase);
  const cycle = computeUnitCycle({
    unit,
    strokeOverride: measuredStrokeIn,
    rotationKey: effectiveCase.unit.rotationKey || 1,
    spm: spmUse,
    upstrokeTimePct: effectiveCase.unit.upstrokeTimePct || 50,
    downstrokeTimePct: effectiveCase.unit.downstrokeTimePct || 50,
  });

  const mapped = mapMeasuredSurfaceCardToCycle(surfaceCardPts, cycle);
  const surfLoadsAtCycle = mapped.surfLoadsAtCycle;
  const pprl = mapped.pprl;
  const mprl = mapped.mprl;

  const trajectory = calculateWellDeviationForSurvey(effectiveCase.survey, effectiveCase.well.pumpDepth);
  const phys = buildRodPhysics(normalizedTapers, effectiveCase.well.tubingGradient || 0.433);
  const gibbsRes = performGibbsDownholeDiagnostic({
    surfaceCard: surfaceCardPts,
    spm: spmUse,
    tapers: normalizedTapers,
    upDamping: effectiveCase.damping.upstrokeDamping,
    downDamping: effectiveCase.damping.downstrokeDamping,
    tubingGradient: effectiveCase.well.tubingGradient,
    stuffingBoxFriction: effectiveCase.pump.stuffingBoxFriction || 0,
    pumpDepth: effectiveCase.well.pumpDepth,
    pumpDiameter: effectiveCase.pump.diameter || 0,
    tubingSizeKey: effectiveCase.well.tubingSizeKey || 3,
    tubingAnchorDepth: effectiveCase.well.tubingAnchorDepth || 0,
    tubingPressure: effectiveCase.well.tubingPressure || 50,
    casingPressure: effectiveCase.well.casingPressure || 0,
    oilAPI: effectiveCase.well.oilGravityAPI || 35,
    runtimeHours: effectiveCase.motor?.runtimeHours || 24,
    isDeviated: trajectory.length > 2,
  });

  const gs = gibbsRes.summary;
  const fluidLoadW = gs.fluidLoad;
  const avgRho = normalizedTapers[0]?.modulus < 15 ? 125 : 490;
  const buoyFactor = 1 - ((effectiveCase.well.tubingGradient || 0.433) * 144) / avgRho;
  const devAnalysis = analyzeDeviationAndGuides({
    trajectory,
    pumpDepth: effectiveCase.well.pumpDepth,
    tapers: normalizedTapers,
    buoyancyFactor: buoyFactor,
    fluidLoadOnPump: fluidLoadW,
    pumpDiameter: effectiveCase.pump.diameter || 1.75,
    wellDeviationType: effectiveCase.well.wellDeviationType,
    fluidGradient: effectiveCase.well.tubingGradient || 0.433,
    tubingPressure: effectiveCase.well.tubingPressure || 50,
    rodLengthSteel: effectiveCase.rods.rodLengthSteel || 25,
    rodLengthFiberglass: effectiveCase.rods.rodLengthFiberglass || 37.5,
    rodFrictionCoeff: effectiveCase.rods.rodFrictionCoeff ?? 0.2,
    moldedRatio: effectiveCase.rods.moldedGuideFrictionRatio || 1.5,
    wheeledRatio: effectiveCase.rods.wheeledGuideFrictionRatio || 0.5,
    maxSideBase: effectiveCase.rods.maxSideLoadBase || 50,
    maxSideMolded: effectiveCase.rods.maxSideLoadMolded || 40,
    maxSideWheeled: effectiveCase.rods.maxSideLoadWheeled || 200,
    addGuideWeight: effectiveCase.rods.addGuideWeight,
    isPolyLined: !!effectiveCase.well.polyLinedTubing,
  });

  // Polished Rod HP by trapezoidal integration around measured cycle
  let workFtLbf = 0;
  const cPts = cycle.points;
  for (let i = 0; i < cPts.length; i++) {
    const j = (i + 1) % cPts.length;
    workFtLbf += 0.5 * (surfLoadsAtCycle[i] + surfLoadsAtCycle[j]) * (cPts[j].posFt - cPts[i].posFt);
  }
  const prhp = Math.abs(workFtLbf * spmUse) / 33000;

  // Pump HP from downhole pump card area
  let pumpWorkFtLbf = 0;
  const pCard = gibbsRes.pumpCard;
  for (let i = 0; i < pCard.length; i++) {
    const j = (i + 1) % pCard.length;
    pumpWorkFtLbf += 0.5 * (pCard[i].load + pCard[j].load) * ((pCard[j].posIn - pCard[i].posIn) / 12);
  }
  const pumpHP = Math.abs(pumpWorkFtLbf * spmUse) / 33000;

  // Build taperLoads & axialProfile from measured surface (pprl/mprl) down to Gibbs downhole (pumpMaxLoad/pumpMinLoad)
  const totalBuoyW = Math.max(1, phys.totalBuoyWeight);
  let cumW = 0;
  let cumMD = 0;
  const taperLoads = [];
  const axialProfile = [];
  phys.sections.forEach((s, idx) => {
    const mdTop = cumMD;
    const mdBottom = cumMD + s.length;
    const secBuoyW = s.buoyWeight ?? (s.weightPerFt * s.length * phys.buoyFactor);
    const fracTop = cumW / totalBuoyW;
    const fracBot = Math.min(1, (cumW + secBuoyW) / totalBuoyW);
    const maxTop = pprl + fracTop * (gs.pumpMaxLoad - pprl);
    const minTop = mprl + fracTop * (gs.pumpMinLoad - mprl);
    const maxBot = pprl + fracBot * (gs.pumpMaxLoad - pprl);
    const minBot = mprl + fracBot * (gs.pumpMinLoad - mprl);
    taperLoads.push({
      taperIndex: idx + 1,
      diameter: s.diameter,
      length: s.length,
      mdTop,
      mdBottom,
      rodTypeId: s.rodTypeId,
      gradeName: s.grade.name,
      mts: s.mts,
      modulus: s.modulus,
      weightPerFt: s.weightPerFt,
      maxLoad: maxTop,
      minLoad: minTop,
      trueMaxLoad: maxTop,
      trueMinLoad: minTop,
      effMaxLoad: maxTop,
      effMinLoad: minTop,
      minStressBottomPsi: minBot / Math.max(1e-4, 0.7853982 * s.diameter * s.diameter),
    });
    axialProfile.push(
      { md: mdTop, maxLoad: maxTop, minLoad: minTop, effMax: maxTop, effMin: minTop, buckling: Math.max(0, -minTop) },
      { md: mdBottom, maxLoad: maxBot, minLoad: minBot, effMax: maxBot, effMin: minBot, buckling: Math.max(0, -minBot) }
    );
    cumW += secBuoyW;
    cumMD = mdBottom;
  });

  const fillFrac = Math.max(0.05, Math.min(1, gs.apparentFillagePct / 100));
  const netPumpStrokeIn = gs.netPumpStrokeIn != null ? gs.netPumpStrokeIn : gs.grossPumpStrokeIn * fillFrac;
  const dp = effectiveCase.pump.diameter || 1.75;
  const grossCapacityBPD = 0.1166 * gs.grossPumpStrokeIn * spmUse * dp * dp;
  const totalLiquidBPD = 0.1166 * netPumpStrokeIn * spmUse * dp * dp;
  const wcFrac = Math.max(0, Math.min(1, (effectiveCase.well.waterCut || 0) / 100));
  const bopd = totalLiquidBPD * (1 - wcFrac);
  const bwpd = totalLiquidBPD * wcFrac;
  const tspuIn = calculateTubingStretchIn(
    fluidLoadW,
    effectiveCase.well.pumpDepth,
    effectiveCase.well.tubingAnchorDepth || 0,
    effectiveCase.well.tubingSizeKey || 3
  );
  // SROD crooked (WellDeviationType=1) reports Axial[1] as BouantRodWeight
  const buoyantRodWeight = devAnalysis?.isDeviated && Number.isFinite(devAnalysis.axialAtTop)
    ? devAnalysis.axialAtTop
    : phys.totalBuoyWeight;
  const fPump = effectiveCase.pump.pumpFriction ?? 200;
  const fSb = effectiveCase.pump.stuffingBoxFriction ?? 100;

  const waveResult = {
    physics: phys,
    surfCard: cPts.map((p, i) => ({ deg: p.deg, posIn: p.posNorm * cycle.strokeIn, load: surfLoadsAtCycle[i] })),
    pumpCard: pCard.map((p, i) => ({ deg: (i * 360) / pCard.length, posIn: p.posIn, load: p.load })),
    surfLoadsAtCycle,
    taperLoads,
    axialProfile,
    bucklingSummary: { maxBucklingLb: Math.max(0, -mprl), maxBucklingMD: effectiveCase.well.pumpDepth, bucklingStartMD: null, neutralPoint: null },
    summary: {
      pprl,
      mprl,
      buoyantRodWeight,
      airRodWeight: phys.totalAirWeight,
      fluidLoadW,
      fluidLoadWf: fluidLoadW,
      svLoad: buoyantRodWeight - fPump - fSb + (effectiveCase.pump.buoyantWeightAdj || 0),
      tvLoad: buoyantRodWeight + fluidLoadW + fPump + fSb,
      surfaceStrokeIn: cycle.strokeIn,
      grossPumpStrokeIn: gs.grossPumpStrokeIn,
      netPumpStrokeIn,
      plungerOvertravelIn: Math.max(0, gs.grossPumpStrokeIn - cycle.strokeIn),
      tubingStretchIn: tspuIn,
      lostDisplacementBPD: Math.max(0, grossCapacityBPD - totalLiquidBPD),
      spacingGuideIn: Math.max(1, Math.round(tspuIn + 0.5)),
      staticRodStretchIn: calculateStaticRodStretchIn(fluidLoadW, normalizedTapers),
      prhp,
      pumpHP,
      lossAlongRodStringHP: Math.max(0, prhp - pumpHP),
      rodEfficiencyPct: prhp > 0 ? Math.min(100, (100 * pumpHP) / prhp) : 0,
      grossCapacityBPD,
      totalLiquidBPD,
      bopd,
      bwpd,
      fillagePct: gs.apparentFillagePct,
      pumpMaxLoad: gs.pumpMaxLoad,
      pumpMinLoad: gs.pumpMinLoad,
      gibbsDiagnosis: gs.diagnosis,
      expertMessages: gs.expertMessages,
      lines: gibbsRes.lines,
      xdPipFromLinesPsia: gs.xdPipFromLinesPsia,
    },
  };

  const torqueResult = evaluateReducerTorque({
    unit,
    cycle,
    surfLoads: surfLoadsAtCycle,
    cbalOption: effectiveCase.unit.cbalOption || 0,
    actualCBal: effectiveCase.unit.actualCBal || 0,
    existingUnbalance: effectiveCase.unit.existingUnbalance ?? null,
    airPmax: effectiveCase.unit.maxAirPressure || null,
    airPmin: effectiveCase.unit.minAirPressure || null,
    spm: spmUse,
  });

  const electricalResult = runMotorAndElectricalAnalysis({
    caseData: effectiveCase,
    unit,
    cycle,
    waveResult,
    torqueResult,
  });

  const finalTorqueResult = effectiveCase.motor.considerMotorSlip
    ? evaluateReducerTorque({
        unit,
        cycle,
        surfLoads: surfLoadsAtCycle,
        cbalOption: effectiveCase.unit.cbalOption || 0,
        actualCBal: effectiveCase.unit.actualCBal || 0,
        existingUnbalance: effectiveCase.unit.existingUnbalance ?? null,
        airPmax: effectiveCase.unit.maxAirPressure || null,
        airPmin: effectiveCase.unit.minAirPressure || null,
        crankSpeedsSPM: electricalResult.series.map((s) => s.spmInst),
        slowSpeedInertiaSlugFt2: electricalResult.inertToSlowSpeed,
        spm: spmUse,
      })
    : torqueResult;

  finalTorqueResult.inBalance = evaluateReducerTorque({
    unit,
    cycle,
    surfLoads: surfLoadsAtCycle,
    cbalOption: 0,
    actualCBal: 0,
    existingUnbalance: effectiveCase.unit.existingUnbalance ?? null,
    airPmax: effectiveCase.unit.maxAirPressure || null,
    airPmin: effectiveCase.unit.minAirPressure || null,
    crankSpeedsSPM: effectiveCase.motor.considerMotorSlip ? electricalResult.series.map((s) => s.spmInst) : null,
    slowSpeedInertiaSlugFt2: electricalResult.inertToSlowSpeed,
    spm: spmUse,
  });

  const rodLoadingResult = evaluateRodStringLoading({
    taperLoads: waveResult.taperLoads,
    serviceFactor: effectiveCase.rods.serviceFactor || 0.9,
    applyDerating: !!effectiveCase.rods.applyDerating,
  });

  const apiResult = runApiRP11L({
    tapers: normalizedTapers,
    pumpDepth: effectiveCase.well.pumpDepth,
    pumpDiameter: effectiveCase.pump.diameter,
    strokeIn: cycle.strokeIn,
    spm: spmUse,
    tubingSizeKey: effectiveCase.well.tubingSizeKey || 3,
    anchored: (effectiveCase.well.tubingAnchorDepth || 0) >= effectiveCase.well.pumpDepth - 10,
    fluidSG: (effectiveCase.well.tubingGradient || 0.433) / 0.433,
    tubingPressure: effectiveCase.well.tubingPressure || 50,
    pip: effectiveCase.well.pumpIntakePressure || 100,
    unitType: unit.unitType <= 3 ? unit.unitType : 1,
    serviceFactor: effectiveCase.rods.serviceFactor || 0.9,
  });

  const fluidPressures = calculateWellboreFluidPressures({
    oilAPI: effectiveCase.well.oilGravityAPI || 35,
    waterCutPct: effectiveCase.well.waterCut || 0,
    waterSG: effectiveCase.well.waterSG || 1.02,
    pumpDepth: effectiveCase.well.pumpDepth,
    fluidLevelFromSurf: effectiveCase.well.trueFluidDepth || (effectiveCase.well.pumpDepth * 0.8),
    casingPressure: effectiveCase.well.casingPressure || 0,
  });

  const iprResult = calculateIPR({
    mode: effectiveCase.ipr?.mode || 'Vogel',
    staticPressure: effectiveCase.ipr?.staticPressure || 2000,
    bubblePoint: effectiveCase.ipr?.bubblePoint || 1400,
    testPwf: effectiveCase.ipr?.testPwf || 1000,
    testOilRate: effectiveCase.ipr?.testOilRate || 150,
    testWaterRate: effectiveCase.ipr?.testWaterRate || 100,
    pumpDepth: effectiveCase.well.pumpDepth,
    reservoirDepth: effectiveCase.ipr?.reservoirDepth || effectiveCase.well.pumpDepth,
    gradBelowPump: effectiveCase.ipr?.gradBelowPump || effectiveCase.well.tubingGradient || 0.433,
    targetPumpCapacityBPD: waveResult.summary.totalLiquidBPD,
  });

  const pumpCapResult = calculatePumpCapacityAndEfficiency({
    oilRateBPD: bopd,
    waterRateBPD: bwpd,
    oilAPI: effectiveCase.well.oilGravityAPI || 35,
    pip: effectiveCase.well.pumpIntakePressure || 100,
    tubingPressure: effectiveCase.well.tubingPressure || 50,
    tubingGradient: effectiveCase.well.tubingGradient || 0.433,
    pumpDepth: effectiveCase.well.pumpDepth,
    pumpDiameter: effectiveCase.pump.diameter || 1.75,
    plungerClearanceIn: effectiveCase.pump.plungerClearanceIn || 0.003,
    plungerLengthFt: effectiveCase.pump.plungerLengthFt || 4,
    gasVentingEffPct: effectiveCase.pump.gasVentingEff || 50,
    actualPumpDisplacementBPD: grossCapacityBPD,
    runtimeHours: effectiveCase.motor.runtimeHours || 24,
  });

  const spmSweep = [];
  for (let s = 2; s <= 14; s += 2) {
    const r = runApiRP11L({
      tapers: normalizedTapers,
      pumpDepth: effectiveCase.well.pumpDepth,
      pumpDiameter: effectiveCase.pump.diameter,
      strokeIn: cycle.strokeIn,
      spm: s,
      tubingSizeKey: effectiveCase.well.tubingSizeKey || 3,
      anchored: (effectiveCase.well.tubingAnchorDepth || 0) >= effectiveCase.well.pumpDepth - 10,
      fluidSG: (effectiveCase.well.tubingGradient || 0.433) / 0.433,
      tubingPressure: effectiveCase.well.tubingPressure || 50,
      pip: effectiveCase.well.pumpIntakePressure || 100,
      unitType: unit.unitType <= 3 ? unit.unitType : 1,
      serviceFactor: effectiveCase.rods.serviceFactor || 0.9,
    });
    if (r) spmSweep.push({ spm: s, pd: r.pd, pprl: r.pprl, ptM: r.ptMInLbf, prhp: r.prhp, rodPct: r.rodLoadingPct });
  }

  const diagOut = {
    isDiagnosticMode: true,
    gibbsDiagnostic: gibbsRes,
    effectiveCase,
    unit,
    cycle,
    trajectory,
    devAnalysis,
    waveResult,
    torqueResult: finalTorqueResult,
    electricalResult,
    rodLoadingResult,
    apiResult,
    fluidPressures,
    iprResult,
    pumpCapResult,
    spmSweep,
  };
  if (GRoD.evaluateGSRoDExpertScore) {
    diagOut.expertScore = GRoD.evaluateGSRoDExpertScore(diagOut);
  }
  return diagOut;
}



  Object.assign(GRoD, { resolveUnitForCase, ensureValidTapers, runFullGRoDAnalysis, runDiagnosticGRoDAnalysis, computeFourBarStrokeIn, balanceCounterweights, performGibbsDownholeDiagnostic, designEmpiricalTaperLengths, buildRodStringByOption, runApiUnitSearch, calculateFluidProperties, calculatePumpCapacityAndEfficiency, calculateWellboreFluidPressures, calculateIPR });
})(window.GRoD = window.GRoD || {});
