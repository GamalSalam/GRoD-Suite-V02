(function (GRoD) {
  "use strict";
  const { evaluateReducerTorque, findRodGrade, estimateSheaveInertia, TUBING_CATALOG, getTVDAtMD, getNemaGenericMotorPerformance } = GRoD;
/**
 * GRoD Forward Wave-Equation Simulator, Motor-Slip Crank Solver,
 * Flowline Fluid-Hammer Model, 3-Phase Electrical Analyzer & Inverse Gibbs Diagnostic Card
 *
 * Sign convention matching GRoDCalculationSolver (YHWH / NewWaveEquationSolverForDeviatedWell):
 * - u(x, t) is downward-positive dynamic displacement relative to static buoyant equilibrium (ft).
 * - Surface displacement at node 0: u[0] = strokeFt - posFt(t) (so u[0] decreases during upstroke).
 * - Tension-positive dynamic force: F_dyn = E * A * du/dx (lbf).
 * - Total surface load W1 = W_buoy + sgn(vel)*F_sb + F_dyn(0)
 */





const TWO_PI = 2 * Math.PI;
// SROD 24.74 wave-speed constant: 1000 * sqrt(24.74 * E_Mpsi * d^2 / w) === sqrt(WAVE_G * EA / w)
// where A = 0.7853982 * d^2 and EA = E_Mpsi * 1e6 * A.
const WAVE_SPEED_CONST = 24.74;
const WAVE_G = WAVE_SPEED_CONST / 0.7853982;

/**
 * Exact Unanchored Tubing Stretch from GRoDCalculationSolver::CalculateTubingStrech
 * Returns tubing stretch in inches.
 */
function calculateTubingStretchIn(fluidLoadW, pumpDepth, anchorDepth, tubingSizeKey = 3) {
  // SROD PreCalculate (10507-10523) + CalculateTubingStrech (17050-17088)
  const key = Number(tubingSizeKey);
  if (!key || key === 0) return 0;
  const ald = Number(pumpDepth);
  if (!(ald > 0)) return 0;
  const anchor = Number(anchorDepth) || 0;
  let num4;
  if (anchor > 0.96 * ald && anchor < ald) {
    num4 = 0.96 * ald; // near-anchor clamp: TSADJ = 0.04 (SROD 10514-10516)
  } else if (anchor > ald) {
    num4 = ald;
  } else {
    num4 = anchor;
  }
  const tsadj = Math.abs(1 - num4 / ald);
  if (tsadj === 0) return 0;
  const tub = TUBING_CATALOG.find((t) => t.key === key);
  if (!tub || !tub.ea) return 0;
  return (12 * Math.max(0, fluidLoadW) * ald * tsadj) / tub.ea;
}

/**
 * Exact Static Rod Stretch from GRoDCalculationSolver::CalculateRodStrechDueToFluid (in inches)
 */
function calculateStaticRodStretchIn(fluidLoadW, tapers) {
  let invK = 0;
  for (const t of tapers) {
    const area = 0.7853982 * t.diameter * t.diameter;
    const Epsi = (t.modulus || 30.5) * 1e6 * 1.007;
    invK += (12 * t.length) / Math.max(1e-3, area * Epsi);
  }
  return Math.max(0, fluidLoadW) * invK;
}

/**
 * Computes acoustic velocities, buoyant weight, and taper stiffnesses matching
 * SROD ConfigulateRodStringForSimulation (Lufkin.SROD.SRODSolver:17272-17330).
 *
 * - SPSD_i = 1000 * sqrt(24.74 * E_Mpsi * d_i^2 / w_i)   (ft/s, w = air weight lb/ft)
 * - BouantRodWeight = sum(w_i*L_i) - num11 + buoyantAdj, with the hydrostatic
 *   shoulder/end force  num11 = sum_i (A_i - A_i+1)*(FLP + GRAD*depth_i) + A_bot*(FLP + GRAD*ald)
 *   (depth_i = bottom of taper i).  No 1.07 empirical buoyancy multiplier.
 */
function buildRodPhysics(tapers, tubingGradient = 0.433, buoyantAdj = 0, addGuideWeight = false, guideWeightLb = 0.333, rodLenSteel = 25, opts = {}) {
  let totalLen = 0;
  let totalAirWeight = 0;
  let totalDisplacedBuoyLb = 0;
  let vAvgWeighted = 0;
  const fluidDensLbFt3 = 144 * Math.max(0.1, tubingGradient);
  const surfPressure = Math.max(0, Number(opts.tubingPressure ?? opts.flowlinePressure ?? 0));
  const tvdAtDepth = typeof opts.tvdAtDepth === 'function' ? opts.tvdAtDepth : null;

  const sections = tapers.map((t) => {
    const grade = findRodGrade(t.rodTypeId);
    const area = 0.7853982 * t.diameter * t.diameter;
    const E = t.modulus || grade.modulus || 30.5; // Mpsi
    const Epsi = E * 1e6;
    const dens = grade.density || (grade.isSteel === false ? (grade.isCF ? 100 : 130) : 491);
    const buoyMult = grade.buoyancyFactor ?? (grade.isCorod ? 1.0 : 1.07);
    const wBase = t.weightPerFt > 0 ? t.weightPerFt : area * (dens / 144) * buoyMult;
    const gPerFt = addGuideWeight && (t.guideWeight || 0) > 0 ? t.guideWeight : (addGuideWeight && (t.guideType || '').startsWith('M') ? guideWeightLb / rodLenSteel : 0);
    const w = wBase + gPerFt;
    // SROD ConfigulateRodStringForSimulation: SPSD += RPCTL * sqrt(24.74*E*d^2/WPFL)
    let v = grade.waveSpeedOverride
      || (1000 * Math.sqrt((WAVE_SPEED_CONST * E * t.diameter * t.diameter) / Math.max(0.05, w)));
    const EA = Epsi * area;
    const dispBuoyPerFt = buoyMult * ((fluidDensLbFt3 * area) / 144);
    totalLen += t.length;
    totalAirWeight += w * t.length;
    totalDisplacedBuoyLb += dispBuoyPerFt * t.length;
    return {
      ...t,
      grade,
      area,
      E,
      Epsi,
      EA,
      density: dens,
      buoyancyFactor: buoyMult,
      poissonsRatio: grade.poissonsRatio ?? (grade.isSteel === false && !grade.isCF ? 0.27 : 0.30),
      weightPerFt: w,
      v,
    };
  });

  if (totalLen <= 0) totalLen = 5000;
  for (const s of sections) {
    vAvgWeighted += (s.length / totalLen) * s.v;
  }

  // SROD hydrostatic step model (ConfigulateRodStringForSimulation:17302-17330)
  const tvdOf = (md) => (tvdAtDepth ? tvdAtDepth(md) : md);
  let shoulderForce = 0;
  let depth = 0;
  for (let i = 0; i < sections.length; i++) {
    depth += sections[i].length;
    if (i < sections.length - 1) {
      const aUpper = sections[i].area;
      const aLower = sections[i + 1].area;
      shoulderForce += (aUpper - aLower) * (surfPressure + tubingGradient * tvdOf(depth));
    }
  }
  const aBot = sections.length > 0 ? sections[sections.length - 1].area : 0;
  shoulderForce += aBot * (surfPressure + tubingGradient * tvdOf(totalLen));

  const rawBuoyWeight = Math.max(100, totalAirWeight - shoulderForce);
  const totalBuoyWeight = Math.max(100, rawBuoyWeight + (buoyantAdj || 0));
  const buoyFactor = totalAirWeight > 0 ? totalBuoyWeight / totalAirWeight : 0.87;
  // Empirical (catalogue 1.07 displaced-volume) buoyancy kept for reference/back-compat
  const empiricalBuoyWeight = Math.max(100, totalAirWeight - totalDisplacedBuoyLb);

  return {
    sections,
    totalLen,
    totalAirWeight,
    rawBuoyWeight,
    totalBuoyWeight,
    empiricalBuoyWeight,
    shoulderForce,
    buoyFactor,
    vAvg: vAvgWeighted,
  };
}

/**
 * Theta GSRoD Auto-Damping Calculator (cJPred.CalcDamping from GSROD_FORMULAS.md §1.4)
 */
function computeAutoDampingGSRoD({ tapers = [], spm = 8, strokeIn = 144, pumpDepth = 5000 }) {
  const L = Math.max(200, pumpDepth || 5000);
  const phys = buildRodPhysics(tapers);
  const V2 = (spm * strokeIn) / 360;
  let hasFG = false, hasVector = false, fgLen = 0, steelWeightLen = 0, maxSteelDiam = 0;
  for (const s of phys.sections) {
    if (s.grade?.isCF) hasVector = true;
    else if (!s.grade?.isSteel || s.grade?.isFG) { hasFG = true; fgLen += s.length; }
    else { steelWeightLen += s.length; maxSteelDiam = Math.max(maxSteelDiam, s.diameter); }
  }
  let V4;
  if (hasFG && spm >= 10 && L >= 6000) {
    V4 = V2 < 1.274 ? 0.5 : Math.min(0.3447 + 0.12187 * V2, 0.85);
  } else {
    V4 = V2 > 2.5 ? 0.15 : Math.max(0.05, 0.17789 * Math.pow(Math.max(0.15, V2), -0.89166));
  }
  let cDamp = (Math.PI * phys.vAvg * V4) / (2 * L);
  if (L < 1500) cDamp /= 2.0;
  else if (L < 2500) cDamp /= 1.75;
  else if (L < 3500) cDamp /= 1.25;
  else if (L < 4500) cDamp /= 1.125;

  const cMax = hasVector ? 1.35 : 2.0;
  cDamp = Math.max(0.5, Math.min(cMax, cDamp));
  const dimlessD = (2 * L * cDamp) / (Math.PI * Math.max(1000, phys.vAvg));
  let upDamp = Math.max(0.03, Math.min(0.45, dimlessD));
  let dnDamp = Math.max(0.05, Math.min(0.55, dimlessD));

  // Hybrid FG + Heavy Steel Bottom split (§1.4)
  if (hasFG && fgLen > 0 && steelWeightLen > 1000 && maxSteelDiam > 1.62) {
    upDamp *= 0.5;
    dnDamp *= 1.5;
  }
  return {
    upstrokeDamping: Math.round(upDamp * 1000) / 1000,
    downstrokeDamping: Math.round(dnDamp * 1000) / 1000,
    cDamp,
    V2,
    V4,
  };
}

/**
 * GRoD PumpRoutine + GoSub5395 Gas Interference Polytropic Newton Solver
 * Solves bottom node displacement u_{N+1}^{n+1} and bottom pump load W2.
 */
function solveGasInterferenceNode({
  uTrialFree,
  uPrevBottom,
  uN,
  uNm1,
  dx,
  EA_bot,
  W_fluid,
  A_p,
  pip,
  tspuIn,
  isAnchored,
  pumpDiam,
  plungerClearanceIn,
  plungerLenFt,
  H9,
  Q4gas,
  pumpFriction,
}) {
  // Bottom compliance factor W3 = EA_bot / dx, H9 = gas reference stroke position
  const W3 = (EA_bot / dx);
  const sigma1 = A_p * pip;
  const Ktbg = isAnchored ? (W_fluid / 0.0416) : ((12 * W_fluid) / Math.max(0.05, tspuIn));
  const beta1 = Math.max(0, (4 * sigma1 * Math.max(1e-5, Q4gas)) / Math.max(100, Ktbg));
  const gamma1 = Q4gas - sigma1 / Math.max(100, Ktbg);

  // Target axial force at pump for GoSub5395 Newton-Raphson: f(u) = 0
  let u = uTrialFree;
  const AI1 = -pumpFriction * Math.sign(u - uPrevBottom || 0.001);
  for (let it = 0; it < 12; it++) {
    const arg = H9 + gamma1 - u;
    const rad = Math.sqrt(arg * arg + beta1);
    const f = W3 * (1.5 * u - 2 * uN + 0.5 * uNm1) - AI1 - sigma1 - 0.5 * Ktbg * (arg - rad);
    const df = 1.5 * W3 + 0.5 * Ktbg * (1 - arg / Math.max(1e-9, rad));
    if (Math.abs(f) < 0.05 || Math.abs(df) < 1e-6) break;
    u -= f / df;
  }
  const W2 = W3 * (1.5 * u - 2 * uN + 0.5 * uNm1);
  return { u, W2 };
}

/**
 * Forward 1D Damped Rod-String Wave Equation Simulator (YHWH + NewWaveEquationSolverForDeviatedWell + Flowline Hammer)
 */
function runWaveEquation({
  caseData,
  unit,
  cycle,
  devAnalysis = null,
  customStepDtRatio = null,
  nCycles = 3,
}) {
  const { well, pump, damping, rods, flowline } = caseData;
  const L = Math.max(200, well.pumpDepth || 5000);
  const tapers = (rods.tapers && rods.tapers.length > 0)
    ? rods.tapers
    : [{ diameter: 0.875, length: L, modulus: 30.5, mts: 115000, weightPerFt: 2.224, rodTypeId: 3 }];

  // SROD reconciles a small explicit taper-length mismatch by adjusting the
  // top taper and preserving the remaining section lengths. Scaling every
  // section changes the rod-string profile and therefore the wave solution.
  const rawSum = tapers.reduce((s, t) => s + t.length, 0) || L;
  const lengthDelta = L - rawSum;
  const canAdjustTopTaper = tapers.length > 0 && tapers.every((t) => t.length > 0)
    && tapers[0].length + lengthDelta > 0;
  const normTapers = canAdjustTopTaper
    ? tapers.map((t, i) => ({ ...t, length: i === 0 ? t.length + lengthDelta : t.length }))
    : tapers.map((t) => ({ ...t, length: (t.length / rawSum) * L }));

  // SROD CROOKED==1 (input WellDeviationType=1) uses Axial[1] from the
  // deviation pass as BouantRodWeight and TVD from the survey for W/Wf.
  const isCrooked = !!(devAnalysis && devAnalysis.isDeviated && devAnalysis.trajectory);
  const Ap = 0.7853982 * pump.diameter * pump.diameter;
  const tvdPump = isCrooked ? getTVDAtMD(devAnalysis.trajectory, L) : L;
  const grad = well.tubingGradient || 0.433;
  const pSurf = well.tubingPressure || 50;
  const pip = well.pumpIntakePressure || 100;
  const Wf = Math.max(0, Ap * (pSurf + grad * tvdPump - pip));
  const W_total = Math.max(0, Wf + (pump.pumpLoadAdj || 0));

  const phys = buildRodPhysics(
    normTapers,
    grad,
    pump.buoyantWeightAdj || 0,
    rods.addGuideWeight,
    0.333,
    rods.rodLengthSteel || 25,
    {
      tubingPressure: pSurf,
      tvdAtDepth: isCrooked ? (md) => getTVDAtMD(devAnalysis.trajectory, md) : null,
    }
  );

  // SROD BouantRodWeight: Axial[1] when crooked, straight hydrostatic profile otherwise.
  const buoyantRodWeight = isCrooked && Number.isFinite(devAnalysis.axialAtTop)
    ? devAnalysis.axialAtTop
    : phys.totalBuoyWeight;

  // Unanchored tubing stretch (inches) - SROD ita=0 when anchor >= pump depth (11085-11094)
  const isAnchored = (well.tubingAnchorDepth || 0) >= L;
  const tspuIn = calculateTubingStretchIn(W_total, L, well.tubingAnchorDepth || 0, well.tubingSizeKey ?? 3);
  const tspuFt = tspuIn / 12;

  // Discretize into M cells (target ~50-90 cells for accuracy & speed)
  const Ncells = Math.max(40, Math.min(90, Math.round(L / 80)));
  const dx = L / Ncells;
  const Nnodes = Ncells + 1;

  // Assign per-node & per-cell physical properties via exact series compliance integration
  const cellEA = new Float64Array(Ncells);
  const cellK = new Float64Array(Ncells);
  const cellW = new Float64Array(Ncells);
  const nodeW = new Float64Array(Nnodes);
  const nodeV = new Float64Array(Nnodes);
  const nodeEA = new Float64Array(Nnodes);
  const nodeAxStatic = new Float64Array(Nnodes);
  const nodeSideCoef1 = new Float64Array(Nnodes);
  const nodeSideCoef2 = new Float64Array(Nnodes);
  const nodeMuEff = new Float64Array(Nnodes);

  // Build cumulative taper boundaries
  const secBounds = [];
  let acc = 0;
  for (let s = 0; s < phys.sections.length; s++) {
    acc += phys.sections[s].length;
    secBounds.push({ ...phys.sections[s], top: acc - phys.sections[s].length, bottom: acc, idx: s });
  }
  const secAt = (md) => secBounds.find((b) => md <= b.bottom + 1e-4) || secBounds[secBounds.length - 1];

  for (let i = 0; i < Ncells; i++) {
    const md0 = i * dx;
    const md1 = (i + 1) * dx;
    let sumComp = 0;
    let sumWt = 0;
    for (const b of secBounds) {
      const ov0 = Math.max(md0, b.top);
      const ov1 = Math.min(md1, b.bottom);
      if (ov1 > ov0 + 1e-9) {
        const seg = ov1 - ov0;
        sumComp += seg / b.EA;
        sumWt += seg * b.weightPerFt;
      }
    }
    if (sumComp <= 0) {
      const sFallback = secAt(0.5 * (md0 + md1));
      cellK[i] = sFallback.EA / dx;
      cellEA[i] = sFallback.EA;
      cellW[i] = sFallback.weightPerFt;
    } else {
      cellK[i] = 1 / sumComp;
      cellEA[i] = cellK[i] * dx;
      cellW[i] = sumWt / dx;
    }
  }

  for (let i = 0; i < Nnodes; i++) {
    const sec = secAt(i * dx);
    nodeEA[i] = sec.EA;
    if (i === 0) nodeW[i] = cellW[0];
    else if (i === Nnodes - 1) nodeW[i] = cellW[Ncells - 1];
    else nodeW[i] = 0.5 * (cellW[i - 1] + cellW[i]);
    const localMaxEA = i === 0 ? cellEA[0] : (i === Nnodes - 1 ? cellEA[Ncells - 1] : Math.max(cellEA[i - 1], cellEA[i]));
    nodeV[i] = Math.sqrt((WAVE_G * localMaxEA) / Math.max(0.05, nodeW[i]));
  }

  // Populate static buoyant tension at each node (SROD Axial[]):
  //  - straight: ConfigulateRodStringForSimulation FORCE profile (air weight minus
  //    shoulder/bottom hydrostatic forces; WBADJ distributed as extra weight);
  //  - deviated: frictionless pass Loc_Force (CalculateDeviatedFrictionFunction)
  //    linearly interpolated at node MDs.
  const isDeviated = !!(devAnalysis && devAnalysis.isDeviated && devAnalysis.stations.length > 0);
  if (isDeviated && devAnalysis.stationLoads && devAnalysis.stationLoads.length >= 2 && devAnalysis.trajectory) {
    const traj = devAnalysis.trajectory;
    const loads = devAnalysis.stationLoads;
    for (let i = 0; i < Nnodes; i++) {
      const md = Math.min(L, i * dx);
      if (md <= traj[0].md) { nodeAxStatic[i] = loads[0]; continue; }
      let j = 0;
      while (j < traj.length - 2 && md > traj[j + 1].md + 1e-9) j++;
      const a = traj[j], b2 = traj[j + 1];
      const f = Math.abs(b2.md - a.md) > 1e-12 ? Math.min(1, Math.max(0, (md - a.md) / (b2.md - a.md))) : 0;
      nodeAxStatic[i] = loads[j] + f * (loads[j + 1] - loads[j]);
    }
  } else {
    const secs = phys.sections;
    const adj = pump.buoyantWeightAdj || 0;
    const boundaries = [];
    let mdAcc = 0;
    for (let s = 0; s < secs.length - 1; s++) {
      mdAcc += secs[s].length;
      boundaries.push({
        md: mdAcc,
        shoulder: (secs[s].area - secs[s + 1].area) * (pSurf + grad * mdAcc),
      });
    }
    const aBotStatic = secs.length > 0 ? secs[secs.length - 1].area : 0;
    const bottomLoad = -aBotStatic * (pSurf + grad * L);
    for (let i = 0; i < Nnodes; i++) {
      const md = Math.min(L, i * dx);
      let airBelow = 0;
      let mdTop = 0;
      for (const s of secs) {
        const mdBot = mdTop + s.length;
        const lo = Math.max(md, mdTop);
        if (mdBot > lo + 1e-9) airBelow += (mdBot - lo) * s.weightPerFt;
        mdTop = mdBot;
      }
      let shoulderBelow = 0;
      for (const b2 of boundaries) {
        if (b2.md >= md - 1e-9) shoulderBelow += b2.shoulder;
      }
      const adjShare = adj * ((L - md) / L);
      nodeAxStatic[i] = bottomLoad + airBelow - shoulderBelow + adjShare;
    }
  }

  if (isDeviated) {
    for (let i = 0; i < Nnodes; i++) {
      const md = i * dx;
      const st = devAnalysis.stations.find((s) => md >= s.mdTop - 1e-3 && md <= s.mdBottom + 1e-3)
        || devAnalysis.stations[devAnalysis.stations.length - 1];
      nodeSideCoef1[i] = st.sideCoef1 || 0;
      nodeSideCoef2[i] = st.sideCoef2 || 0;
      nodeMuEff[i] = st.muEff ?? (rods.rodFrictionCoeff ?? 0.2);
    }
  }

  // CFL time step: must satisfy dt <= 0.88 * min(dx / v_i) across ALL tapers (and peak slowed dt when motor slip is coupled)
  let maxDtRatio = 1.0;
  if (customStepDtRatio && customStepDtRatio.length >= 4) {
    let sumR = 0;
    for (let k = 0; k < customStepDtRatio.length; k++) sumR += customStepDtRatio[k];
    const meanR = sumR > 0 ? sumR / customStepDtRatio.length : 1;
    for (let k = 0; k < customStepDtRatio.length; k++) {
      const r = customStepDtRatio[k] / meanR;
      if (r > maxDtRatio) maxDtRatio = r;
    }
  }
  let vMax = phys.vAvg;
  for (let i = 0; i < Nnodes; i++) if (nodeV[i] > vMax) vMax = nodeV[i];
  const dtCFL = (0.85 * dx) / (Math.max(1000, vMax) * Math.max(1.0, maxDtRatio));
  const periodSec = cycle.periodSec;
  const substepsPerCycle = Math.max(240, Math.ceil(periodSec / dtCFL));
  const dt = periodSec / substepsPerCycle;

  // GRoD / GSRoD Viscous Damping: c = (pi / 2) * v_avg * D / L
  const autoDamp = damping.autoDamping
    ? computeAutoDampingGSRoD({ tapers: normTapers, spm: pump.spm || 8, strokeIn: cycle.strokeIn, pumpDepth: L })
    : null;
  const effUpDamp = autoDamp ? autoDamp.upstrokeDamping : (damping.upstrokeDamping || 0.05);
  const effDnDamp = autoDamp ? autoDamp.downstrokeDamping : (damping.downstrokeDamping || 0.15);
  const cUp = (1.5707963 * phys.vAvg * effUpDamp) / L;
  const cDn = (1.5707963 * phys.vAvg * effDnDamp) / L;

  // 1D Compressible Fluid Inertia Wave Coupling (GSRoD cJPred.AddFluidInertiaLoad)
  // Eligible when PumpDepth < 4250 ft, PlungerSize >= 2.0 in, Full Pump (or shallowBigBore / includeFluidInertia)
  const fiEligible = L < 4250 && (pump.diameter || 1.75) >= 2.0 && (pump.pumpFillageOption || 1) === 1;
  const useFluidInertia = Boolean((pump.includeFluidInertia || well.shallowBigBore) && fiEligible);
  let fiVfld = null, fiPfld = null, fiPfldStatic = null, fiAreaBot = 0, fiAreaTbg = 1, fiCf = 4500, fiComp = 3e-6 / 144, fiRhoF = 62.4;
  if (useFluidInertia) {
    const tubFi = TUBING_CATALOG.find((t) => t.key === Number(well.tubingSizeKey || 3)) || TUBING_CATALOG[2];
    const botArea = phys.sections[phys.sections.length - 1]?.area || 0.6;
    fiAreaTbg = Math.max(0.5, 0.7853982 * tubFi.id * tubFi.id - botArea);
    fiAreaBot = botArea;
    const compIdx = Math.max(1, Math.min(7, pump.compressibilityIndex || 3));
    fiComp = (1e-6 * compIdx) / 144;
    fiRhoF = 144 * Math.max(0.2, grad);
    fiCf = Math.sqrt((144 * 32.17405) / (fiComp * fiRhoF));
    fiVfld = new Float64Array(Nnodes);
    fiPfld = new Float64Array(Nnodes);
    fiPfldStatic = new Float64Array(Nnodes);
    for (let k = 0; k < Nnodes; k++) {
      fiPfldStatic[k] = (pSurf + 14.7 + grad * (k * dx) * (tvdPump / L)) * 144;
      fiPfld[k] = fiPfldStatic[k];
    }
  }

  // Optional Flowline & Tubing Fluid Hammer (WaveTubingFlowline)
  const useHammer = (flowline?.lengthFt || 0) > 10;
  let TA = null, TAm = null, TAp = null, FA = null, FAm = null, FAp = null;
  let hammerDtRatio = 0, hammerDamp = 0, vFldPrev = 0, vRatio = 1, aog = 0;
  let nTbgH = 20, nFlH = 20;
  if (useHammer) {
    const af = flowline.waveSpeedFtS || 4200;
    const tub = TUBING_CATALOG.find((t) => t.key === Number(well.tubingSizeKey || 3)) || TUBING_CATALOG[2];
    const tubArea = 0.7853982 * tub.id * tub.id;
    vRatio = Ap / Math.max(0.2, tubArea);
    aog = 32.174 / af;
    nTbgH = Math.max(10, Math.min(40, Math.round(L / (af * dt))));
    nFlH = Math.max(10, Math.min(40, Math.round(flowline.lengthFt / (af * dt))));
    const cFl = (1.5707963 * af * (flowline.dampingFactor || 0.05)) / (L + flowline.lengthFt);
    hammerDtRatio = (af * dt) / Math.max(1, flowline.lengthFt / nFlH);
    hammerDamp = cFl * dt;
    TA = new Float64Array(nTbgH);
    TAm = new Float64Array(nTbgH);
    TAp = new Float64Array(nTbgH);
    FA = new Float64Array(nFlH);
    FAm = new Float64Array(nFlH);
    FAp = new Float64Array(nFlH);
  }

  // Helper to sample surface position u0(t): prefer the full 720-point linkage table
  // to avoid 5-deg piecewise-linear velocity kinks; fall back to periodic Catmull-Rom
  // cubic interpolation over cycle.points when finePosFt is not provided.
  const surfPts = cycle.points;
  const nSurf = surfPts.length;
  const finePosFt = cycle.finePosFt && cycle.finePosFt.length >= nSurf ? cycle.finePosFt : null;
  const nFine = finePosFt ? finePosFt.length : 0;
  const strokeFt = cycle.strokeFt;
  const sampleSurfPosFt = (phaseFrac) => {
    const f = ((phaseFrac % 1) + 1) % 1;
    if (finePosFt) {
      const x = f * nFine;
      const i0 = Math.floor(x) % nFine;
      const i1 = (i0 + 1) % nFine;
      const rem = x - Math.floor(x);
      return finePosFt[i0] * (1 - rem) + finePosFt[i1] * rem;
    }
    const x = f * nSurf;
    const i0 = Math.floor(x) % nSurf;
    const im = (i0 - 1 + nSurf) % nSurf;
    const i1 = (i0 + 1) % nSurf;
    const i2 = (i0 + 2) % nSurf;
    const rem = x - Math.floor(x);
    const y0 = surfPts[im].posFt;
    const y1 = surfPts[i0].posFt;
    const y2 = surfPts[i1].posFt;
    const y3 = surfPts[i2].posFt;
    const a0 = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3;
    const a1 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
    const a2 = -0.5 * y0 + 0.5 * y2;
    const pos = ((a0 * rem + a1) * rem + a2) * rem + y1;
    return Math.max(0, Math.min(strokeFt, pos));
  };

  // Preallocate wave displacement arrays: uPrev, uCur, uNext
  const uPrev = new Float64Array(Nnodes);
  const uCur = new Float64Array(Nnodes);
  const uNext = new Float64Array(Nnodes);

  // Initialize from BDC position
  const u0Init = strokeFt - sampleSurfPosFt(0);
  uPrev.fill(u0Init);
  uCur.fill(u0Init);

  // Pump state tracking (Bottom Dead Center, valve state, fluid pound)
  const fillOpt = pump.pumpFillageOption || 1;
  const targetFillFrac = fillOpt === 1 ? 1.0 : Math.max(0.15, Math.min(0.995, (pump.percentFillage || 75) / 100));
  const useGasInterference = fillOpt === 3 || (pump.freeGasPercent || 0) > 1.0;

  let bdcU = u0Init;
  let tdcU = u0Init;
  let pumpLoad = 0;
  let pumpStrokeEst = strokeFt * 0.9;
  let strokeTopBottomDiff = strokeFt;

  // Pump valve state hysteresis
  let isUpstrokePump = false;
  let armedForPound = false;

  const pumpFriction = pump.pumpFriction ?? 200;
  // SROD PumpRoutine (§3.6): loaded upstroke applies W + G2*v^2 (no PFRIC),
  // unloaded/floating downstroke applies -PFRIC.
  const upPumpFric = 0;
  const dnPumpFric = pumpFriction;
  const sbFriction = pump.stuffingBoxFriction ?? 100;
  const fA_dn = useHammer ? 0.70 : 0.87;

  // Stiffness of unanchored tubing (lbf/ft): W_dynTarget / tspuFt (huge when anchored -> plunger stays seated)
  const kTubing = tspuFt > 0.005 ? (Math.max(100, W_total) / tspuFt) : 1e9;
  let bdcPrev = u0Init;
  let tdcPrev = 0;
  let uBdcSeat = u0Init;
  let uTdcSeat = 0;

  // Record every final-cycle wave substep so peak loads, work integration, and
  // phase-synchronized torque resampling never clip narrow load spikes.
  const allFrac = new Float64Array(substepsPerCycle);
  const allSurfPosIn = new Float64Array(substepsPerCycle);
  const allSurfLoad = new Float64Array(substepsPerCycle);
  const allPumpRawU = new Float64Array(substepsPerCycle);
  const allPumpLoad = new Float64Array(substepsPerCycle);
  const surfCardOut = [];
  const pumpCardOut = [];
  // nodeMinLoad / nodeMaxLoad track true axial force (F_true);
  // nodeEffMin / nodeEffMax track Lubinski effective axial force (F_eff = F_true + P_hydro * A),
  // which is continuous across taper shoulders.
  const nodeMinLoad = new Float64Array(Nnodes).fill(Infinity);
  const nodeMaxLoad = new Float64Array(Nnodes).fill(-Infinity);
  const nodeEffMin = new Float64Array(Nnodes).fill(Infinity);
  const nodeEffMax = new Float64Array(Nnodes).fill(-Infinity);
  const nodePHydroA = new Float64Array(Nnodes);
  for (let i = 0; i < Nnodes; i++) {
    const mdNode = Math.min(L, i * dx);
    const secNode = secAt(mdNode);
    const tvdNode = devAnalysis?.trajectory ? getTVDAtMD(devAnalysis.trajectory, mdNode) : mdNode;
    nodePHydroA[i] = (pSurf + grad * tvdNode) * secNode.area;
  }

  // Optional custom dt schedule from Motor Slip solver (accepts any length >= 4 and resamples to substepsPerCycle)
  let stepDtRatio = null;
  if (customStepDtRatio && customStepDtRatio.length >= 4) {
    const nIn = customStepDtRatio.length;
    stepDtRatio = new Float64Array(substepsPerCycle);
    if (nIn === substepsPerCycle) {
      stepDtRatio.set(customStepDtRatio);
    } else {
      for (let s = 0; s < substepsPerCycle; s++) {
        const x = (s / substepsPerCycle) * nIn;
        const i0 = Math.floor(x) % nIn;
        const i1 = (i0 + 1) % nIn;
        const rem = x - Math.floor(x);
        stepDtRatio[s] = customStepDtRatio[i0] * (1 - rem) + customStepDtRatio[i1] * rem;
      }
    }
    let sumR = 0;
    for (let s = 0; s < substepsPerCycle; s++) sumR += stepDtRatio[s];
    const meanR = sumR > 0 ? sumR / substepsPerCycle : 1;
    for (let s = 0; s < substepsPerCycle; s++) stepDtRatio[s] /= meanR;
  }
  const useCustomTimes = stepDtRatio !== null;
  const runCycles = Math.max(4, nCycles);

  for (let cyc = 0; cyc < runCycles; cyc++) {
    const isFinal = cyc === runCycles - 1;
    let cycMaxU = -Infinity;
    let cycMinU = Infinity;

    for (let step = 0; step < substepsPerCycle; step++) {
      const frac = step / substepsPerCycle;
      const dtLocal = useCustomTimes ? stepDtRatio[step] * dt : dt;
      const prevIdx = (step - 1 + substepsPerCycle) % substepsPerCycle;
      const dtPrev = useCustomTimes ? stepDtRatio[prevIdx] * dt : dt;
      const dtAvg = 0.5 * (dtLocal + dtPrev);
      const dtRatioNP = dtLocal / Math.max(1e-9, dtPrev);

      // Top kinematic boundary (downward positive u = strokeFt - posFt)
      const posFt = sampleSurfPosFt(frac);
      const uSurfNext = strokeFt - posFt;
      uNext[0] = uSurfNext;

      const isSurfUp = uSurfNext <= uCur[0];
      const cVal = isSurfUp ? cUp : cDn;
      // Exact 3-point non-uniform second time derivative with backward-Euler viscous damping;
      // reduces identically to ((2 + c*dt)*uCur - uPrev + FFCTR*fNet/dx) / (1 + c*dt) when dtLocal === dtPrev.
      const cDt = cVal * dtLocal;
      const invDamp = 1 / (1 + cDt);

      // Update interior nodes i = 1 .. Ncells - 1 (exact force-conserving finite-volume balance)
      for (let i = 1; i < Ncells; i++) {
        const FFCTR = (WAVE_G * dtLocal * dtAvg) / Math.max(0.05, nodeW[i]);
        const fNet = cellK[i] * (uCur[i + 1] - uCur[i]) - cellK[i - 1] * (uCur[i] - uCur[i - 1]);
        const trial = invDamp * ((1 + dtRatioNP + cDt) * uCur[i] - dtRatioNP * uPrev[i] + (FFCTR * fNet) / dx);

        // Deviated-well Coulomb stick-slip clamping (NewWaveEquationSolverForDeviatedWell)
        if (isDeviated) {
          const dynTens = cellK[i - 1] * (uCur[i] - uCur[i - 1]);
          const totTens = Math.max(0, nodeAxStatic[i] + dynTens);
          const normPerFt = nodeSideCoef1[i] + nodeSideCoef2[i] * totTens;
          const fFricAbs = Math.abs(nodeMuEff[i] * normPerFt) * FFCTR;
          const fricStep = invDamp * fFricAbs;
          const velSign = trial - uCur[i];
          if (Math.abs(velSign) <= fricStep) {
            uNext[i] = uCur[i]; // static Coulomb stick
          } else {
            uNext[i] = trial - Math.sign(velSign) * fricStep;
          }
        } else {
          uNext[i] = trial;
        }
      }

      // Bottom pump boundary (node Ncells) using compliance-averaged bottom cell stiffness k_last = cellK[nLast - 1]
      const nLast = Ncells;
      const eaBot = cellEA[nLast - 1];
      const kBot = cellK[nLast - 1];

      // Dynamic pump pressure modulation from Flowline Hammer and/or 1D Fluid Inertia
      let W_dynTarget = W_total;
      if (useHammer) {
        W_dynTarget = Math.max(0, W_total + Ap * grad * (TA[0] || 0));
      }
      if (useFluidInertia && fiPfld) {
        const dpFiPsi = (fiPfld[nLast] - fiPfldStatic[nLast]) / 144;
        W_dynTarget = Math.max(0, W_dynTarget + Ap * dpFiPsi);
      }
      // Standing-valve leakage unloading (GSRoD TEImpred §1.6)
      if ((pump.svLeakRate || 0) > 0 && isUpstrokePump) {
        const dpSv = Math.max(0, (pSurf + grad * tvdPump) - pip);
        W_dynTarget = Math.max(0, W_dynTarget - (pump.svLeakRate * 50) * Math.sqrt(dpSv));
      }

      // Extrapolate bottom velocity from current step
      const uBotPrev = uCur[nLast];
      // SROD PumpRoutine quadratic fluid drag (G2 = |pumpLoadCoeff|, NEXP = 2) on loaded upstroke
      const vPumpUp = Math.max(0, (uPrev[nLast] - uBotPrev) / Math.max(1e-5, dtLocal));
      W_dynTarget += Math.abs(pump.pumpLoadCoeff || 0) * vPumpUp * vPumpUp;
      // SROD PumpRoutine 2nd-order one-sided bottom gradient:
      // W_p = kBot * (1.5*u_N - 2*u_{N-1} + 0.5*u_{N-2}) = kBotEff * (u_N - uBotRef).
      // Only valid when the bottom two cells share the same taper EA; extrapolating across
      // a short sinker-bar stiffness jump causes a 2-cell checkerboard lock-up.
      const use2ndBot = Math.abs(cellEA[nLast - 1] - cellEA[nLast - 2]) < 1e-3 * cellEA[nLast - 1];
      const uBotRef = use2ndBot ? (4 * uNext[nLast - 1] - uNext[nLast - 2]) / 3 : uNext[nLast - 1];
      const uBotRefPrev = use2ndBot ? (4 * uCur[nLast - 1] - uCur[nLast - 2]) / 3 : uCur[nLast - 1];
      const kBotEff = use2ndBot ? 1.5 * kBot : kBot;
      const uTargetWithLoad = (loadVal) => uBotRef + loadVal / kBotEff;

      // Test whether plunger tries to move up or down relative to previous step
      const uFreeZero = uTargetWithLoad(-dnPumpFric);
      const uLoaded = uTargetWithLoad(W_dynTarget + upPumpFric);

      const spSpan = Math.max(0.2, bdcPrev - tdcPrev);
      if (cyc > 0) pumpStrokeEst = 0.85 * pumpStrokeEst + 0.15 * spSpan;
      const uFluidHit = bdcPrev - targetFillFrac * spSpan;

      let nextUBot;
      if (targetFillFrac >= 0.995 && !useGasInterference) {
        // Exact unilateral valve law for a full pump (with coupled elastic tubing stretch when unanchored):
        // when both valves are closed, delta(u_N) = (kBotEff / (kTubing + kBotEff)) * delta(uBotRef) and
        // delta(F) = -kSeries * delta(uBotRef); anchored wells use kTubing = 1e9 so delta(u_N) ~ 0.
        const fPrev = kBotEff * (uBotPrev - uBotRefPrev);
        const duRef = uBotRef - uBotRefPrev;
        const kSeries = (kTubing * kBotEff) / (kTubing + kBotEff);
        const fStick = fPrev - kSeries * duRef;
        if (fStick > W_dynTarget + upPumpFric) {
          nextUBot = uLoaded;
          pumpLoad = W_dynTarget + upPumpFric;
        } else if (fStick < -dnPumpFric) {
          nextUBot = uFreeZero;
          pumpLoad = -dnPumpFric;
        } else {
          nextUBot = uBotPrev + (kBotEff / (kTubing + kBotEff)) * duRef;
          pumpLoad = kBotEff * (nextUBot - uBotRef);
        }
      } else if (useGasInterference && targetFillFrac < 0.99) {
        // Compressible gas + liquid fillage (GoSub5395)
        const clearanceLenFt = Math.max(0.1, (pump.freeGasPercent / 100 || (1 - targetFillFrac)) * spSpan);
        const solved = solveGasInterferenceNode({
          uTrialFree: uCur[nLast],
          uPrevBottom: uBotPrev,
          uN: uNext[nLast - 1],
          uNm1: uNext[nLast - 2],
          dx,
          EA_bot: eaBot,
          W_fluid: W_dynTarget,
          A_p: Ap,
          pip,
          tspuIn: tspuIn || 1,
          isAnchored,
          pumpDiam: pump.diameter,
          plungerClearanceIn: pump.plungerClearanceIn,
          plungerLenFt: pump.plungerLengthFt,
          H9: bdcPrev,
          Q4gas: clearanceLenFt,
          pumpFriction: 0.5 * pumpFriction,
        });
        nextUBot = solved.u;
        pumpLoad = solved.W2;
      } else {
        // Coupled Rod-Tubing Elastic Series Pump Valve Boundary with half-stroke travel gate
        // Preserves full inertial overtravel at TDC & BDC (no premature rodAboveUp cut-off or wave-ripple freeze)
        const pastBdcGate = (uBdcSeat - uBotPrev) > 0.55 * spSpan;
        const pastTdcGate = (uBotPrev - uTdcSeat) > 0.55 * spSpan;
        const fHoldBot = kBotEff * (uBotPrev - uBotRef);
        const tdcUnloadThresh = targetFillFrac < 0.995 ? 0.85 * W_dynTarget : 0.25 * W_dynTarget;

        if (!isUpstrokePump && pastTdcGate && uFreeZero < uBotPrev) {
          isUpstrokePump = true;
          uBdcSeat = uBotPrev;
          armedForPound = true;
        } else if (isUpstrokePump && pastBdcGate && uLoaded > uBotPrev && fHoldBot <= tdcUnloadThresh) {
          isUpstrokePump = false;
          uTdcSeat = uBotPrev;
        }

        if (isUpstrokePump) {
          // Coupled series spring: F = kTubing * (uBdcSeat - u_N) = kBotEff * (u_N - uBotRef)
          const uCoupled = (kTubing * uBdcSeat + kBotEff * uBotRef) / (kTubing + kBotEff);
          const fCoupled = kBotEff * (uCoupled - uBotRef);
          if (!pastBdcGate && fCoupled < -dnPumpFric) {
            // Reversed downward past BDC seat before loading: TV re-opens instead of hitting a rigid wall.
            nextUBot = uFreeZero;
            uBdcSeat = uFreeZero;
          } else if (!pastBdcGate && fCoupled < W_dynTarget + upPumpFric) {
            nextUBot = Math.min(uBdcSeat, uCoupled);
          } else if (uLoaded <= uBotPrev || !pastBdcGate) {
            nextUBot = uLoaded;
          } else if (fHoldBot < -dnPumpFric) {
            // Compressive wave at TDC seat opens the traveling valve instead of clamping below -dnPumpFric.
            nextUBot = uFreeZero;
            isUpstrokePump = false;
            uTdcSeat = uBotPrev;
          } else {
            // Transient wave slowdown before TDC: SV momentarily seats while -dnPumpFric <= fHoldBot <= W_dynTarget + upPumpFric
            nextUBot = uBotPrev;
          }
          pumpLoad = kBotEff * (nextUBot - uBotRef);
        } else {
          // Downstroke: unload along tubing elasticity from TDC seat, then hold fluid pound or open TV
          const uUnloadTbg = (kTubing * (uTdcSeat + W_dynTarget / kTubing) + kBotEff * uBotRef) / (kTubing + kBotEff);
          const fUnload = kBotEff * (uUnloadTbg - uBotRef);

          if (targetFillFrac < 0.995 && armedForPound) {
            if (uFreeZero < uFluidHit) {
              // Void above fluid: traveling valve stays closed, gentle gas compression drop
              const voidLen = Math.max(0.05, uFluidHit - uTdcSeat);
              const desc = Math.max(0, uFreeZero - uTdcSeat);
              const cosEase = 0.5 * (1 - Math.cos(Math.PI * Math.min(1, desc / voidLen)));
              const holdL = (1 - 0.12 * cosEase) * W_dynTarget - dnPumpFric;
              nextUBot = uTargetWithLoad(holdL);
            } else {
              // Fluid pound transition using smooth cosine ramp over unload band
              const unloadDist = Math.max(0.12, tspuFt + 0.06 * spSpan);
              const fracInto = Math.min(1, Math.max(0, (uFreeZero - uFluidHit) / unloadDist));
              const easeOut = 0.5 * (1 + Math.cos(Math.PI * fracInto));
              const targetL = easeOut * W_dynTarget - dnPumpFric;
              nextUBot = uTargetWithLoad(targetL);
              if (fracInto >= 0.999) armedForPound = false;
            }
          } else if (fUnload > -dnPumpFric && tspuFt > 0.005) {
            nextUBot = Math.max(uTdcSeat, uUnloadTbg);
          } else {
            nextUBot = uTargetWithLoad(-dnPumpFric);
          }
          pumpLoad = kBotEff * (nextUBot - uBotRef);
        }
      }

      uNext[nLast] = nextUBot;
      if (nextUBot > cycMaxU) cycMaxU = nextUBot;
      if (nextUBot < cycMinU) cycMinU = nextUBot;
      if (nextUBot > bdcU) bdcU = nextUBot;
      if (nextUBot < tdcU) tdcU = nextUBot;

      // Update Flowline Hammer wave if enabled
      if (useHammer) {
        const vFld = -vRatio * ((nextUBot - uBotPrev) / dtLocal);
        const r2 = hammerDtRatio * hammerDtRatio;
        const denomH = 1 + hammerDamp;
        for (let k = 1; k < nTbgH - 1; k++) {
          TAp[k] = (1 / denomH) * ((hammerDamp + 2 - 2 * r2) * TA[k] + r2 * (TA[k + 1] + TA[k - 1]) - TAm[k]);
        }
        TAp[0] = TA[1] + aog * (vFld - vFldPrev);
        // Flowline interface pressure continuity at surface
        TAp[nTbgH - 1] = 0.5 * (TA[nTbgH - 2] + FA[1]);
        FAp[0] = TAp[nTbgH - 1];
        for (let k = 1; k < nFlH - 1; k++) {
          FAp[k] = (1 / denomH) * ((hammerDamp + 2 - 2 * r2) * FA[k] + r2 * (FA[k + 1] + FA[k - 1]) - FAm[k]);
        }
        FAp[nFlH - 1] = 0; // constant separator pressure boundary
        vFldPrev = vFld;
        TAm.set(TA); TA.set(TAp);
        FAm.set(FA); FA.set(FAp);
      }

      // Update 1D Fluid Inertia wave along tubing if active
      if (useFluidInertia && fiVfld && fiPfld) {
        const vPlunger = -(nextUBot - uBotPrev) / Math.max(1e-5, dtLocal);
        fiVfld[nLast] = vPlunger > 0
          ? -((Ap - fiAreaBot) / fiAreaTbg) * vPlunger
          : (fiAreaBot / fiAreaTbg) * vPlunger;
        const nSubFi = Math.max(1, Math.ceil((fiCf * dtLocal) / (0.75 * dx)));
        const dtFi = dtLocal / nSubFi;
        const dampFi = 0.5 * dtFi;
        for (let sf = 0; sf < nSubFi; sf++) {
          for (let k = 1; k < nLast; k++) {
            const dP = (fiPfld[k + 1] - fiPfld[k - 1]) / (2 * dx);
            const dV = (fiVfld[k + 1] - fiVfld[k - 1]) / (2 * dx);
            const rhoLocal = fiRhoF * (1 + fiComp * (fiPfld[k] - fiPfldStatic[k]));
            fiVfld[k] = (fiVfld[k] - (32.174 / Math.max(10, rhoLocal)) * dP * dtFi) / (1 + dampFi);
            fiPfld[k] = (fiPfld[k] - (dV / Math.max(1e-12, fiComp)) * dtFi) / (1 + 0.25 * dampFi);
          }
          fiVfld[0] = fiVfld[1];
          fiPfld[0] = fiPfldStatic[0];
          fiPfld[nLast] = Math.max(0, fiPfld[nLast] - ((fiVfld[nLast] - fiVfld[nLast - 1]) / (dx * fiComp)) * dtFi);
        }
      }

      // Compute polished rod load W1 = Wbuoy +- Fsb + (EA_1 / dx)*(u_1 - u_0)*fA
      const duSurf = uNext[1] - uNext[0];
      const fA = duSurf > 0 ? 1.0 : fA_dn;
      const wDynSurf = (cellEA[0] / dx) * duSurf * fA;
      const W1 = buoyantRodWeight + (isSurfUp ? sbFriction : -sbFriction) + wDynSurf;

      // Record min/max true and effective axial loads along string and dyno cards during final cycle
      if (isFinal) {
        for (let i = 0; i < Ncells; i++) {
          const cellTrue = nodeAxStatic[i] + cellK[i] * (uNext[i + 1] - uNext[i]);
          const cellEff = cellTrue + nodePHydroA[i];
          if (cellTrue < nodeMinLoad[i]) nodeMinLoad[i] = cellTrue;
          if (cellTrue > nodeMaxLoad[i]) nodeMaxLoad[i] = cellTrue;
          if (cellEff < nodeEffMin[i]) nodeEffMin[i] = cellEff;
          if (cellEff > nodeEffMax[i]) nodeEffMax[i] = cellEff;
        }
        const pumpTrue = pumpLoad - nodePHydroA[nLast];
        if (pumpTrue < nodeMinLoad[nLast]) nodeMinLoad[nLast] = pumpTrue;
        if (pumpTrue > nodeMaxLoad[nLast]) nodeMaxLoad[nLast] = pumpTrue;
        if (pumpLoad < nodeEffMin[nLast]) nodeEffMin[nLast] = pumpLoad;
        if (pumpLoad > nodeEffMax[nLast]) nodeEffMax[nLast] = pumpLoad;

        allFrac[step] = frac;
        allSurfPosIn[step] = posFt * 12;
        allSurfLoad[step] = W1;
        allPumpRawU[step] = nextUBot;
        allPumpLoad[step] = pumpLoad;
      }

      // Shift time layers
      uPrev.set(uCur);
      uCur.set(uNext);
    }
    if (cycMaxU > cycMinU) {
      bdcPrev = cycMaxU;
      tdcPrev = cycMinU;
    }
  }

  // Compute exact extrema across all final-cycle wave substeps (normalizing pump min(posIn) == 0)
  let maxPumpU = -Infinity, minPumpU = Infinity;
  let minPumpLoad = Infinity, maxPumpLoad = -Infinity;
  let pprl = -Infinity, mprl = Infinity;
  let pprlIdx = 0, mprlIdx = 0;
  let minPumpPosIdx = 0, maxPumpPosIdx = 0;
  let minPumpLoadIdx = 0, maxPumpLoadIdx = 0;
  for (let s = 0; s < substepsPerCycle; s++) {
    const sl = allSurfLoad[s];
    if (sl > pprl) { pprl = sl; pprlIdx = s; }
    if (sl < mprl) { mprl = sl; mprlIdx = s; }
    const pu = allPumpRawU[s];
    if (pu > maxPumpU) { maxPumpU = pu; minPumpPosIdx = s; }
    if (pu < minPumpU) { minPumpU = pu; maxPumpPosIdx = s; }
    const pl = allPumpLoad[s];
    if (pl < minPumpLoad) { minPumpLoad = pl; minPumpLoadIdx = s; }
    if (pl > maxPumpLoad) { maxPumpLoad = pl; maxPumpLoadIdx = s; }
  }
  const minPumpPos = 0;
  const maxPumpPos = Math.max(0, (maxPumpU - minPumpU) * 12);

  // Downsample recorded dyno cards for plotting while always retaining exact global extrema
  const targetCardPts = Math.min(substepsPerCycle, Math.max(180, nSurf));
  const keepIdxSet = new Set([pprlIdx, mprlIdx, minPumpPosIdx, maxPumpPosIdx, minPumpLoadIdx, maxPumpLoadIdx]);
  for (let k = 0; k < targetCardPts; k++) {
    keepIdxSet.add(Math.min(substepsPerCycle - 1, Math.round((k * substepsPerCycle) / targetCardPts)));
  }
  const keepIndices = Array.from(keepIdxSet).sort((a, b) => a - b);
  for (const s of keepIndices) {
    surfCardOut.push({
      frac: allFrac[s],
      deg: allFrac[s] * 360,
      posIn: allSurfPosIn[s],
      load: allSurfLoad[s],
    });
    pumpCardOut.push({
      frac: allFrac[s],
      deg: allFrac[s] * 360,
      posIn: (maxPumpU - allPumpRawU[s]) * 12,
      rawU: allPumpRawU[s],
      load: allPumpLoad[s],
    });
  }

  // Compute Polished Rod HP and Pump HP by exact closed-loop work integration across all substeps: oint F dX
  let surfWorkFtLbf = 0;
  let pumpWorkFtLbf = 0;
  for (let i = 0; i < substepsPerCycle; i++) {
    const j = (i + 1) % substepsPerCycle;
    const avgSurfLoad = 0.5 * (allSurfLoad[i] + allSurfLoad[j]);
    const dXsurf = (allSurfPosIn[j] - allSurfPosIn[i]) / 12;
    surfWorkFtLbf += avgSurfLoad * dXsurf;

    const avgPumpLoad = 0.5 * (allPumpLoad[i] + allPumpLoad[j]);
    const dXpump = allPumpRawU[i] - allPumpRawU[j];
    pumpWorkFtLbf += avgPumpLoad * dXpump;
  }
  const prhp = Math.abs(surfWorkFtLbf) / (550 * periodSec);
  const pumpHP = Math.abs(pumpWorkFtLbf) / (550 * periodSec);

  const grossPumpStrokeIn = Math.max(0, maxPumpPos - minPumpPos);
  const netPumpStrokeIn = Math.max(0, grossPumpStrokeIn - tspuIn) * targetFillFrac;
  const plungerOvertravelIn = grossPumpStrokeIn - cycle.strokeIn;

  // Pump Displacement (0.1166 * Sp * N * dp^2)
  const spm = pump.spm || 8;
  const dp = pump.diameter || 1.75;
  const grossCapacityBPD = 0.1166 * grossPumpStrokeIn * spm * dp * dp;
  const totalLiquidBPD = 0.1166 * netPumpStrokeIn * spm * dp * dp;
  const wcFrac = Math.max(0, Math.min(1, (well.waterCut || 0) / 100));
  const bwpd = totalLiquidBPD * wcFrac;
  const bopd = totalLiquidBPD * (1 - wcFrac);

  // Resample surface card onto exact cycle.points grid by exact phase fraction (periodic wrap)
  let ptr = 0;
  const lastStep = substepsPerCycle - 1;
  const surfLoadsAtCycle = cycle.points.map((pt) => {
    const targetFrac = pt.idx / cycle.points.length;
    while (ptr < lastStep && allFrac[ptr + 1] <= targetFrac) ptr++;
    if (ptr < lastStep) {
      const f0 = allFrac[ptr];
      const f1 = allFrac[ptr + 1];
      const r = f1 > f0 ? (targetFrac - f0) / (f1 - f0) : 0;
      return allSurfLoad[ptr] * (1 - r) + allSurfLoad[ptr + 1] * r;
    }
    const f0 = allFrac[lastStep];
    const span = Math.max(1e-9, 1 - f0);
    const r = Math.max(0, Math.min(1, (targetFrac - f0) / span));
    return allSurfLoad[lastStep] * (1 - r) + allSurfLoad[0] * r;
  });

  // Extract taper-top axial loads, interval bottom stresses, and Effective Load + Neutral Point + Buckling
  // Interpolate the continuous effective load (F_eff = F_true + P_hydro * A) so taper
  // boundaries never jump across a shoulder due to grid rounding, then convert back to F_true
  // using the target taper's own cross-sectional area.
  const interpNode = (arr, md) => {
    const pos = Math.max(0, Math.min(Ncells, md / dx));
    const i0 = Math.min(Ncells, Math.floor(pos));
    const i1 = Math.min(Ncells, i0 + 1);
    const f = pos - i0;
    return arr[i0] * (1 - f) + arr[i1] * f;
  };
  const taperLoads = [];
  let mdStart = 0;
  for (let s = 0; s < phys.sections.length; s++) {
    const sec = phys.sections[s];
    const tvdTop = devAnalysis?.trajectory ? getTVDAtMD(devAnalysis.trajectory, mdStart) : mdStart;
    const pHydroTop = pSurf + grad * tvdTop;
    const effMaxTop = s === 0 ? pprl : interpNode(nodeEffMax, mdStart);
    const effMinTop = s === 0 ? mprl : interpNode(nodeEffMin, mdStart);
    const effMinBot = s === phys.sections.length - 1 ? minPumpLoad : interpNode(nodeEffMin, mdStart + sec.length);
    const tvdBottom = devAnalysis?.trajectory ? getTVDAtMD(devAnalysis.trajectory, mdStart + sec.length) : mdStart + sec.length;
    const pHydroBottom = pSurf + grad * tvdBottom;
    const trueMinBottom = effMinBot - pHydroBottom * sec.area;
    const minStressBottomPsi = trueMinBottom / Math.max(1e-4, sec.area);
    taperLoads.push({
      taperIndex: s + 1,
      mdTop: mdStart,
      mdBottom: mdStart + sec.length,
      diameter: sec.diameter,
      length: sec.length,
      area: sec.area,
      weightPerFt: sec.weightPerFt,
      mts: sec.mts,
      modulus: sec.E,
      rodTypeId: sec.rodTypeId,
      gradeName: sec.grade.name,
      isSteel: sec.grade.isSteel,
      maxLoad: effMaxTop,
      minLoad: effMinTop,
      // Surface load includes stuffing-box drag; rod-body fatigue excludes it.
      trueMaxLoad: mdStart === 0 ? pprl - sbFriction : effMaxTop - pHydroTop * sec.area,
      trueMinLoad: mdStart === 0 ? mprl + sbFriction : effMinTop - pHydroTop * sec.area,
      effMaxLoad: effMaxTop,
      effMinLoad: effMinTop,
      minStressBottomPsi,
    });
    mdStart += sec.length;
  }

  // Full axial profile along wellbore:
  // nodeMinLoad / nodeMaxLoad / nodeAxStatic are True Axial (F_true).
  // nodeEffMin / nodeEffMax are Lubinski Effective Axial (F_eff = F_true + P_hydro * A).
  const axialProfile = [];
  let maxBucklingLb = 0;
  let maxBucklingMD = L;
  let bucklingStartMD = null;

  for (let i = 0; i <= Ncells; i++) {
    const md = i * dx;
    const sec = secAt(md);
    const trueMax = i === 0 ? pprl : nodeMaxLoad[i];
    const trueMin = i === 0 ? mprl : nodeMinLoad[i];
    const effMax = i === 0 ? pprl : nodeEffMax[i];
    const effMin = i === 0 ? mprl : nodeEffMin[i];
    const lubinskiBuckEff = effMin;
    const buck = lubinskiBuckEff < -1 ? Math.abs(lubinskiBuckEff) : 0;
    if (buck > maxBucklingLb) {
      maxBucklingLb = buck;
      maxBucklingMD = md;
    }
    if (buck > 0 && bucklingStartMD === null) bucklingStartMD = md;
    axialProfile.push({
      md,
      diam: sec.diameter,
      maxLoad: trueMax,
      minLoad: trueMin,
      effMax,
      effMin,
      lubinskiBuckEff,
      buckStressPsi: lubinskiBuckEff / Math.max(1e-4, sec.area),
      buckling: buck,
      staticTrue: nodeAxStatic[i],
    });
  }

  // Lubinski Neutral Point (Buoyancy Considered): highest depth where static buoyant tension <= hydrostatic compression
  let neutralPoint = null;
  for (let i = Ncells; i >= 1; i--) {
    if (axialProfile[i].staticTrue <= 0 && axialProfile[i - 1].staticTrue > 0) {
      neutralPoint = { md: axialProfile[i].md, diam: axialProfile[i].diam, maxLoad: axialProfile[i].maxLoad, minLoad: axialProfile[i].minLoad };
      break;
    }
  }

  const lostDisplacementBPD = 0.1166 * tspuIn * spm * dp * dp;
  const lossAlongRodStringHP = Math.max(0, prhp - pumpHP);
  const rodEfficiencyPct = prhp > 0 ? Math.min(100, (100 * pumpHP) / prhp) : 0;
  // SROD SV/TV loads (PreCalculate:10539-10540)
  const svLoad = buoyantRodWeight - sbFriction + (pump.buoyantWeightAdj || 0) - pumpFriction;
  const tvLoad = buoyantRodWeight + Wf + sbFriction + (pump.pumpLoadAdj || 0) + pumpFriction;
  const spacingGuideIn = Math.max(1, Math.round(tspuIn + 0.5));

  return {
    physics: phys,
    surfCard: surfCardOut,
    pumpCard: pumpCardOut,
    surfLoadsAtCycle,
    taperLoads,
    axialProfile,
    bucklingSummary: {
      maxBucklingLb,
      maxBucklingMD,
      bucklingStartMD,
      neutralPoint,
    },
    summary: {
      pprl,
      mprl,
      buoyantRodWeight,
      airRodWeight: phys.totalAirWeight,
      fluidLoadW: W_total,
      fluidLoadWf: Wf,
      svLoad,
      tvLoad,
      surfaceStrokeIn: cycle.strokeIn,
      grossPumpStrokeIn,
      netPumpStrokeIn,
      plungerOvertravelIn,
      tubingStretchIn: tspuIn,
      lostDisplacementBPD,
      spacingGuideIn,
      staticRodStretchIn: calculateStaticRodStretchIn(Wf, normTapers),
      prhp,
      pumpHP,
      lossAlongRodStringHP,
      rodEfficiencyPct,
      grossCapacityBPD,
      totalLiquidBPD,
      bopd,
      bwpd,
      fillagePct: targetFillFrac * 100,
      pumpMaxLoad: maxPumpLoad,
      pumpMinLoad: minPumpLoad,
      autoDampingApplied: Boolean(autoDamp),
      effUpDamp,
      effDnDamp,
      fluidInertiaActive: useFluidInertia,
    },
  };
}

/**
 * Motor Slip Crank Angle Solver & 3-Phase Electrical Analyzer
 * Implements CalculateInstanousCrankbyMotorSlipAndAllDataOfSurf + GetElectricData
 */
function runMotorAndElectricalAnalysis({
  caseData,
  unit,
  cycle,
  waveResult,
  torqueResult,
}) {
  const { motor } = caseData;
  const spmNominal = caseData.pump.spm || 8;
  const estMotorHP = Math.max(
    10,
    Math.ceil((waveResult.summary.prhp || 20) * 1.45),
    Number.isFinite(torqueResult?.motorPowerHp) && torqueResult.motorPowerHp > 0
      ? Math.ceil(torqueResult.motorPowerHp)
      : 0
  );
  const stdSizes = [10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200];
  const recHP = stdSizes.find((s) => s >= estMotorHP) || estMotorHP;
  const effMotorInput = motor.recommendNemaD
    ? { ...motor, motorID: `RM${recHP}E`, powerRatingHP: recHP, slipMode: 'nemaD', lineFrequencyHz: motor.lineFrequencyHz || 60 }
    : motor;
  const motorData = getNemaMotorForCase(effMotorInput, recHP);

  const gearRatio = unit.gearRatio || 29.88;
  const sBelt = 1 - Math.max(0, Math.min(0.15, (motor.nominalBeltSlipPct || 1) / 100));
  const avgRPM = motorData.avgRPM || 1175;
  const defaultUnitSheave = unit.reducerRating >= 912 ? 44 : 36;
  const dUnitSheave = motor.reducerSheaveDiam > 0 ? motor.reducerSheaveDiam : defaultUnitSheave;
  const drumRevsPerCycle = unit.unitType === 4 ? (cycle.drumRevsPerCycle || 1) : 1;
  const drumRpmNominal = spmNominal * drumRevsPerCycle;
  const dMotorSheave = motor.motorSheaveDiam > 0
    ? motor.motorSheaveDiam
    : Math.max(5, Math.min(24, (drumRpmNominal * gearRatio * dUnitSheave) / (avgRPM * sBelt)));
  const osr = gearRatio * (dUnitSheave / Math.max(2, dMotorSheave));

  const jUnitSheave = motor.reducerSheaveInertia > 0 ? motor.reducerSheaveInertia : estimateSheaveInertia(dUnitSheave, unit.reducerRating);
  const jMotorSheave = motor.motorSheaveInertia > 0 ? motor.motorSheaveInertia : estimateSheaveInertia(dMotorSheave, 100);
  const jRotor = motorData.rotorInertia || 29;
  const jCrank = unit.crankInertia || 4000; // lb-ft2
  const jSlow = unit.slowSpeedInertia || 800; // lb-ft2 (bull gear)
  // Exact GRoD PreCalculate inertia in slug-ft2:
  const I_slowSide = (jCrank + jSlow) / 32.174;
  const I_total = (jCrank + jSlow + gearRatio * gearRatio * jUnitSheave + osr * osr * (jMotorSheave + jRotor)) / 32.174;

  // Interpolate Motor curve (Torque, Amps, PF) at motor RPM
  const interpMotor = (rpm) => {
    const c = motorData.curve;
    if (rpm <= c[0].rpm) return c[0];
    if (rpm >= c[c.length - 1].rpm) return c[c.length - 1];
    for (let i = 0; i < c.length - 1; i++) {
      if (rpm >= c[i].rpm && rpm <= c[i + 1].rpm) {
        const f = (rpm - c[i].rpm) / Math.max(1e-6, c[i + 1].rpm - c[i].rpm);
        return {
          rpm,
          torque: c[i].torque + f * (c[i + 1].torque - c[i].torque),
          amps: c[i].amps + f * (c[i + 1].amps - c[i].amps),
          pf: c[i].pf + f * (c[i + 1].pf - c[i].pf),
        };
      }
    }
    return c[0];
  };

  // Solve quasi-steady / dynamic crank speed per angle using motor slip balance
  // T_net(theta) = T_motor(omega_m) * OSR * driveEff
  const driveEff = 0.90;
  const pts = torqueResult.series;
  const N = pts.length;
  const electricalSeries = [];

  let sumKw = 0, sumKwDetent = 0, sumKvar = 0, sumAmps = 0, sumSqAmps = 0;
  let peakKw = -Infinity, peakRegenKw = 0, peakAmps = 0, peakUpAmps = 0, peakDnAmps = 0;
  let maxRPM = -Infinity, minRPM = Infinity, maxMotorRPM = -Infinity, minMotorRPM = Infinity;
  let maxPF = 0, minPF = 1, kwAtMaxPF = 0;
  const volts = motorData.ratedVolts || 460;

  for (let i = 0; i < N; i++) {
    const netT_inLbf = pts[i].netTorqueM * 1000;
    // GSRoD regenerating efficiency polarity: forward motoring divides by eff; regeneration multiplies by eff (eff -> 1/eff)
    const effStep = netT_inLbf >= 0 ? driveEff : (1 / driveEff);
    const reqMotorT = netT_inLbf / (osr * effStep);

    // Electrical operating point on the motor torque-speed curve (determines kW/amps/PF)
    const rpmElec = motorData.synchSpeed - (reqMotorT / Math.max(10, motorData.fullLoadTorque)) * (motorData.synchSpeed - motorData.ratedRPM);
    let rpmSol = motorData.avgRPM;
    let mPt;
    if (motor.considerMotorSlip) {
      let a = motorData.synchSpeed - 250;
      let b = motorData.synchSpeed + 250;
      for (let it = 0; it < 20; it++) {
        const mid = 0.5 * (a + b);
        const tm = interpMotor(mid).torque;
        if (tm > reqMotorT) a = mid;
        else b = mid;
      }
      rpmSol = 0.5 * (a + b);
      mPt = interpMotor(rpmSol);
    } else {
      // Constant-speed simulation: keep mechanical speed fixed (0% speed variation)
      // while still evaluating electrical draw at the required shaft torque.
      rpmSol = motorData.avgRPM;
      mPt = interpMotor(rpmElec);
    }
    const spmInst = (rpmSol * sBelt) / (osr * drumRevsPerCycle);
    if (spmInst > maxRPM) maxRPM = spmInst;
    if (spmInst < minRPM) minRPM = spmInst;
    if (rpmSol > maxMotorRPM) maxMotorRPM = rpmSol;
    if (rpmSol < minMotorRPM) minMotorRPM = rpmSol;

    const signP = reqMotorT >= 0 ? 1 : -1;
    const signedPF = signP * mPt.pf;
    const kw = signP * 0.001 * Math.sqrt(3) * volts * mPt.amps * mPt.pf;
    const kvar = 0.001 * Math.sqrt(3) * volts * mPt.amps * Math.sqrt(Math.max(0, 1 - mPt.pf * mPt.pf));

    sumKw += kw;
    sumKwDetent += Math.max(0, kw);
    sumKvar += kvar;
    sumAmps += mPt.amps;
    sumSqAmps += mPt.amps * mPt.amps;
    if (kw > peakKw) peakKw = kw;
    if (kw < peakRegenKw) peakRegenKw = kw;
    if (mPt.amps > peakAmps) peakAmps = mPt.amps;
    if ((pts[i].torqueFactorIn || 0) >= 0) peakUpAmps = Math.max(peakUpAmps, mPt.amps);
    else peakDnAmps = Math.max(peakDnAmps, mPt.amps);
    if (signedPF > maxPF) { maxPF = signedPF; kwAtMaxPF = Math.abs(kw); }
    if (signedPF < minPF) minPF = signedPF;

    electricalSeries.push({
      deg: pts[i].deg,
      posIn: pts[i].posIn,
      rpm: rpmSol,
      spmInst,
      motorTorqueInLbf: mPt.torque,
      amps: mPt.amps,
      pf: signedPF,
      kw,
      kvar,
    });
  }

  const avgKw = sumKw / N;
  const avgKwDetent = sumKwDetent / N;
  const avgKvar = sumKvar / N;
  const avgAmps = sumAmps / N;
  const rmsAmps = Math.sqrt(sumSqAmps / N);
  const elecCLF = avgAmps > 0.1 ? rmsAmps / avgAmps : 1.0;
  const kva = Math.hypot(Math.max(0.01, avgKw), avgKvar);
  const avgPF = avgKw / Math.max(1e-4, kva);
  const targetPF = 0.95;
  const kvarRequired = Math.max(0, (Math.sqrt(Math.max(0, 1 - avgPF * avgPF)) / Math.max(0.1, avgPF) - Math.sqrt(1 - targetPF * targetPF) / targetPF) * Math.max(1, avgKw));

  // Stepped Fixed Capacitors for PF Correction matching GRoD report (4 steps from maxPF up to 0.95)
  const capTargets = [
    Math.min(0.95, Math.max(0.5, maxPF)),
    Math.min(0.95, maxPF + (0.95 - maxPF) / 3),
    Math.min(0.95, maxPF + (2 * (0.95 - maxPF)) / 3),
    0.95,
  ];
  const capacitorTable = capTargets.map((tPF) => {
    const req = tPF <= maxPF + 1e-4
      ? 0
      : Math.max(0, (Math.sqrt(Math.max(0, 1 - maxPF * maxPF)) / Math.max(0.1, maxPF) - Math.sqrt(Math.max(0, 1 - tPF * tPF)) / tPF) * Math.max(1, kwAtMaxPF));
    const remKvar = Math.max(0, avgKvar - req);
    const resAvgPF = Math.max(0, avgKw) / Math.max(1e-4, Math.hypot(Math.max(0.01, avgKw), remKvar));
    return { maxPfDesired: tPF, kvarRequired: req, resultingAvgPF: Math.min(0.99, resAvgPF) };
  });

  const runtimeHr = Math.max(1, Math.min(24, motor.runtimeHours || 24));
  const kwhPerDay = Math.max(0, avgKw) * runtimeHr;
  const elecCostPerKwh = (motor.electricCostCentsPerKwh || 10) / 100;
  const dailyCostUSD = kwhPerDay * elecCostPerKwh;
  const monthlyBillUSD = Math.max(0, avgKw) * 729.6 * elecCostPerKwh * (runtimeHr / 24);
  const speedVariationPct = maxRPM > 0 ? (100 * (maxRPM - minRPM)) / maxRPM : 0;

  const avgInHP = Math.max(0.1, avgKw / 0.746);
  const inputHpDetent = Math.max(0.1, avgKwDetent / 0.746);
  const prhp = waveResult.summary.prhp;
  const unitDriveTrainLossHP = Math.max(0, prhp * (1 / driveEff - 1));
  const primeMoverOutputHP = prhp + unitDriveTrainLossHP;
  const motorEffPct = avgInHP > 0 ? Math.min(96, (100 * primeMoverOutputHP) / avgInHP) : 0;
  const surfaceEquipEffPct = avgInHP > 0 ? Math.min(95, (100 * prhp) / avgInHP) : 0;
  const overallSystemEffPct = avgInHP > 0 ? Math.min(95, (100 * waveResult.summary.pumpHP) / avgInHP) : 0;
  const motorLoadPct = (100 * rmsAmps) / Math.max(1, motorData.ampsRated);

  // Cost Matrix ($0.01 .. $0.10 / kWh) for Non-Detent & Detent + $/bbl/1000ft
  const depthKft = Math.max(0.1, (caseData.well.pumpDepth || 5000) / 1000);
  const bpdForCost = Math.max(1, waveResult.summary.grossCapacityBPD * (waveResult.summary.fillagePct / 100));
  const costMatrix = [0.01, 0.02, 0.04, 0.06, 0.08, 0.10].map((rate) => {
    const moNon = Math.max(0, avgKw) * 729.6 * rate * (runtimeHr / 24);
    const moDet = Math.max(0, avgKwDetent) * 729.6 * rate * (runtimeHr / 24);
    const cBblNon = (moNon / 30.4) / (bpdForCost * depthKft);
    const cBblDet = (moDet / 30.4) / (bpdForCost * depthKft);
    return { rate, moNon, moDet, cBblNon, cBblDet };
  });

  return {
    motorSpec: motorData,
    osr,
    sheaveRatio: dUnitSheave / Math.max(1, dMotorSheave),
    inertToSlowSpeed: I_slowSide,
    slowSpeedTotalInertia: I_total,
    motorSheaveDiam: dMotorSheave,
    unitSheaveDiam: dUnitSheave,
    vfdReqHz: ((caseData.pump.spm || 8) * (motor.lineFrequencyHz || 60) * osr) / Math.max(100, motorData.ratedRPM * sBelt),
    series: electricalSeries,
    costMatrix,
    capacitorTable,
    summary: {
      avgKw,
      avgKwDetent,
      inputHpNonDetent: avgInHP,
      inputHpDetent,
      primeMoverOutputHP,
      unitDriveTrainLossHP,
      peakKw,
      peakRegenKw: Math.abs(peakRegenKw),
      peakRegenHP: Math.abs(peakRegenKw) / 0.746,
      rmsAmps,
      peakAmps,
      peakUpAmps,
      peakDnAmps,
      avgPF,
      maxPF,
      minPF,
      kva,
      elecCLF,
      kvarRequired,
      kwhPerDay,
      dailyCostUSD,
      monthlyBillUSD,
      speedVariationPct,
      maxMotorRPM,
      minMotorRPM,
      motorLoadPct,
      motorEffPct,
      surfaceEquipEffPct,
      overallSystemEffPct,
      motorRPM: motorData.ratedRPM,
    },
  };
}

function getNemaMotorForCase(motorInput, fallbackHP) {
  const hpMatch = /(\d+)\s*HP/i.exec(motorInput.motorID || '');
  const hp = motorInput.isGasEngine
    ? (motorInput.gasEngineHP || fallbackHP || 50)
    : (motorInput.powerRatingHP || (hpMatch ? parseFloat(hpMatch[1]) : fallbackHP || 50));
  return import_getNema(hp, motorInput);
}

// Inline helper avoiding circular runtime lookup issues

function import_getNema(hp, motorInput) {
  return getNemaGenericMotorPerformance({
    motorID: motorInput.motorID || '',
    powerRatingHP: hp,
    isGasEngine: !!motorInput.isGasEngine,
    gasEngineSpeed: motorInput.gasEngineSpeed || 0,
    ratedVolts: motorInput.ratedVolts || 0,
    ratedAmpsOverride: motorInput.ratedAmps || 0,
    lineFrequencyHz: motorInput.lineFrequencyHz || 60,
    slipMode: motorInput.slipMode || 'nemaD',
  });
}

/**
 * Inverse Gibbs Fourier-Series Downhole Diagnostic Wave-Equation Solver + Theta XDIAG Expert System
 * Transforms a measured Surface Dyno Card (Position, Load) -> Downhole Pump Card,
 * extracts Valve-Event Cursor Box (V1, V2, H3, H4), Tubing Movement, Tagging, & 32-bit Expert Advisories.
 */
function performGibbsDownholeDiagnostic({
  surfaceCard, // array of { pos, load } (pos in inches)
  spm = 8,
  tapers = [{ diameter: 0.875, length: 5000, modulus: 30.5, weightPerFt: 2.224, rodTypeId: 3 }],
  upDamping = 0.15,
  downDamping = 0.15,
  buoyantRodWeight = null,
  nHarmonics = 12,
  tubingGradient = 0.433,
  stuffingBoxFriction = 0,
  pumpDepth = null,
  tvdDepth = null,
  pumpDiameter = 0,
  tubingSizeKey = 3,
  tubingAnchorDepth = 0,
  tubingPressure = 50,
  casingPressure = 0,
  oilAPI = 35,
  runtimeHours = 24,
  grossProductionBPD = 0,
  predictedGrossPumpStrokeIn = 0,
  predictedPRHP = 0,
  isDeviated = false,
}) {
  if (!surfaceCard || surfaceCard.length < 8) {
    throw new Error('Surface card requires at least 8 (Position, Load) points.');
  }

  // Resample closed surface loop onto M uniform crank samples
  const M = 128;
  const len = surfaceCard.length;
  const posArr = new Float64Array(M);
  const loadArr = new Float64Array(M);
  let maxSurfPos = -Infinity, minSurfPos = Infinity;
  let maxSurfLoad = -Infinity, minSurfLoad = Infinity;

  for (let i = 0; i < M; i++) {
    const f = (i / M) * len;
    const i0 = Math.floor(f) % len;
    const i1 = (i0 + 1) % len;
    const r = f - Math.floor(f);
    posArr[i] = surfaceCard[i0].pos * (1 - r) + surfaceCard[i1].pos * r;
    loadArr[i] = surfaceCard[i0].load * (1 - r) + surfaceCard[i1].load * r;
    if (posArr[i] > maxSurfPos) maxSurfPos = posArr[i];
    if (posArr[i] < minSurfPos) minSurfPos = posArr[i];
    if (loadArr[i] > maxSurfLoad) maxSurfLoad = loadArr[i];
    if (loadArr[i] < minSurfLoad) minSurfLoad = loadArr[i];
  }

  // Find BDC & TDC indices to orient upstroke vs downstroke accurately for Stuffing Box correction
  let iSurfBDC = 0, iSurfTDC = 0;
  for (let i = 1; i < M; i++) {
    if (posArr[i] < posArr[iSurfBDC]) iSurfBDC = i;
    if (posArr[i] > posArr[iSurfTDC]) iSurfTDC = i;
  }
  const fSb = Math.max(0, stuffingBoxFriction || 0);
  const phys = buildRodPhysics(tapers, tubingGradient);
  const totalDepth = pumpDepth > 0 ? pumpDepth : phys.totalLen;
  const tvd = tvdDepth > 0 ? tvdDepth : (getTVDAtMD ? getTVDAtMD(null, totalDepth) : totalDepth);
  const wBuoy = buoyantRodWeight > 0 ? buoyantRodWeight : phys.totalBuoyWeight;
  const omega = (TWO_PI * Math.max(0.5, spm)) / 60; // rad/s

  // XDIAG MWDown::DownWave damping bounds (prevent exponential hyper-amplification when XML stores dimensional c_eff > 0.6)
  const hasFG = phys.sections.some((s) => s.grade && !s.grade.isSteel);
  const upRawD = upDamping > 0.65 ? Math.min(0.55, upDamping * 0.25) : (upDamping || 0.15);
  const dnRawD = downDamping > 0.65 ? Math.min(0.55, downDamping * 0.25) : (downDamping || 0.15);
  const upF = hasFG ? Math.max(0.25, Math.min(0.55, upRawD)) : Math.max(0.03, Math.min(0.55, upRawD));
  const dnF = hasFG ? Math.max(0.25, Math.min(0.55, dnRawD)) : Math.max(0.03, Math.min(0.55, dnRawD));
  const avgDamp = 0.5 * (upF + dnF);
  const cEff = (Math.PI * phys.vAvg * avgDamp) / (2 * phys.totalLen);

  // Determine whether index advances through upstroke (higher mean load) between iSurfBDC -> iSurfTDC
  const upForwardSet = new Set();
  {
    const arcF = [], arcB = [];
    for (let k = 0; k < M; k++) { const idx = (iSurfBDC + k) % M; arcF.push(idx); if (idx === iSurfTDC) break; }
    for (let k = 0; k < M; k++) { const idx = (iSurfBDC - k + M) % M; arcB.push(idx); if (idx === iSurfTDC) break; }
    const meanF = arcF.reduce((s, idx) => s + loadArr[idx], 0) / Math.max(1, arcF.length);
    const meanB = arcB.reduce((s, idx) => s + loadArr[idx], 0) / Math.max(1, arcB.length);
    (meanF >= meanB ? arcF : arcB).forEach((idx) => upForwardSet.add(idx));
  }

  // Convert surface position (upward positive in -> downward positive ft u = -posIn/12)
  // and dynamic force with XDIAG Stuffing Box Friction adjustment (+/- F_SB)
  const u0 = new Float64Array(M);
  const f0 = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    const isUp = upForwardSet.has(i);
    const adjLoad = loadArr[i] + (isUp ? -fSb : fSb);
    u0[i] = -(posArr[i] - minSurfPos) / 12;
    f0[i] = adjLoad - wBuoy;
  }

  // Complex DFT for Fourier coefficients k = 0 .. H
  const H = Math.min(nHarmonics, Math.floor(M / 4));
  const U_re = new Float64Array(H + 1);
  const U_im = new Float64Array(H + 1);
  const F_re = new Float64Array(H + 1);
  const F_im = new Float64Array(H + 1);

  for (let k = 0; k <= H; k++) {
    let ur = 0, ui = 0, fr = 0, fi = 0;
    for (let n = 0; n < M; n++) {
      const ang = (TWO_PI * k * n) / M;
      const cs = Math.cos(ang);
      const sn = Math.sin(ang);
      ur += u0[n] * cs;
      ui -= u0[n] * sn;
      fr += f0[n] * cs;
      fi -= f0[n] * sn;
    }
    const norm = k === 0 ? 1 / M : 2 / M;
    U_re[k] = ur * norm;
    U_im[k] = ui * norm;
    F_re[k] = fr * norm;
    F_im[k] = fi * norm;
  }

  // Complex arithmetic helpers
  const cMul = (ar, ai, br, bi) => [ar * br - ai * bi, ar * bi + ai * br];
  const cDiv = (ar, ai, br, bi) => {
    const d = br * br + bi * bi || 1e-18;
    return [(ar * br + ai * bi) / d, (ai * br - ar * bi) / d];
  };
  const cSqrt = (r, i) => {
    const mag = Math.hypot(r, i);
    const re = Math.sqrt(0.5 * (mag + r));
    const im = Math.sign(i || 1) * Math.sqrt(0.5 * Math.max(0, mag - r));
    return [re, im];
  };
  const cCosh = (x, y) => {
    const xc = Math.max(-15, Math.min(15, x));
    return [Math.cosh(xc) * Math.cos(y), Math.sinh(xc) * Math.sin(y)];
  };
  const cSinh = (x, y) => {
    const xc = Math.max(-15, Math.min(15, x));
    return [Math.sinh(xc) * Math.cos(y), Math.cosh(xc) * Math.sin(y)];
  };

  // Propagate each harmonic n = 0..H through all rod tapers (including XDIAG special grade overrides 4161 & 16399)
  const UB_re = new Float64Array(H + 1);
  const UB_im = new Float64Array(H + 1);
  const FB_re = new Float64Array(H + 1);
  const FB_im = new Float64Array(H + 1);

  let totalFlex = 0;
  const effSecProps = phys.sections.map((s) => {
    const gid = Number(s.rodTypeId);
    let areaUse = s.area;
    if (gid === 4161) areaUse = 0.7853982 * 1.322 * 1.322;
    else if (gid === 16399) areaUse = 0.618;
    const EA = s.Epsi * areaUse;
    totalFlex += s.length / Math.max(1e3, EA);
    return { ...s, areaUse, EA };
  });
  UB_re[0] = U_re[0] + totalFlex * F_re[0];
  UB_im[0] = 0;
  FB_re[0] = F_re[0];
  FB_im[0] = 0;

  for (let k = 1; k <= H; k++) {
    const w_k = k * omega;
    let ur = U_re[k], ui = U_im[k];
    let fr = F_re[k], fi = F_im[k];

    for (const s of effSecProps) {
      const g2r = -(w_k * w_k) / (s.v * s.v);
      const g2i = (w_k * cEff) / (s.v * s.v);
      const [gr, gi] = cSqrt(g2r, g2i);
      const [EAgR, EAgI] = [s.EA * gr, s.EA * gi];
      const [gLr, gLi] = [gr * s.length, gi * s.length];
      const [chR, chI] = cCosh(gLr, gLi);
      const [shR, shI] = cSinh(gLr, gLi);

      const [u1r, u1i] = cMul(ur, ui, chR, chI);
      const [fDivR, fDivI] = cDiv(fr, fi, EAgR, EAgI);
      const [u2r, u2i] = cMul(fDivR, fDivI, shR, shI);

      const [eaguR, eaguI] = cMul(EAgR, EAgI, ur, ui);
      const [f1r, f1i] = cMul(eaguR, eaguI, shR, shI);
      const [f2r, f2i] = cMul(fr, fi, chR, chI);

      ur = u1r + u2r;
      ui = u1i + u2i;
      fr = f1r + f2r;
      fi = f1i + f2i;
    }
    UB_re[k] = ur;
    UB_im[k] = ui;
    FB_re[k] = fr;
    FB_im[k] = fi;
  }

  // Inverse Fourier synthesis
  const pumpCard = [];
  let minPPos = Infinity, maxPPos = -Infinity;
  let minPLoad = Infinity, maxPLoad = -Infinity;
  let iPBot = 0, iPTop = 0;

  for (let n = 0; n < M; n++) {
    let uBot = UB_re[0];
    let fBot = FB_re[0];
    for (let k = 1; k <= H; k++) {
      const ang = (TWO_PI * k * n) / M;
      const cs = Math.cos(ang);
      const sn = Math.sin(ang);
      uBot += UB_re[k] * cs - UB_im[k] * sn;
      fBot += FB_re[k] * cs - FB_im[k] * sn;
    }
    const posIn = -uBot * 12;
    pumpCard.push({ posIn, load: fBot, surfPosIn: posArr[n], surfLoad: loadArr[n] });
    if (posIn < minPPos) { minPPos = posIn; iPBot = n; }
    if (posIn > maxPPos) { maxPPos = posIn; iPTop = n; }
    if (fBot < minPLoad) minPLoad = fBot;
    if (fBot > maxPLoad) maxPLoad = fBot;
  }
  for (const pt of pumpCard) pt.posIn -= minPPos;

  const grossPumpStrokeIn = Math.max(0.01, maxPPos - minPPos);
  const rawLoadSpan = Math.max(1, maxPLoad - minPLoad);

  // Surface Roughness Metric (smoothed oscillation vs plateau)
  let sumSurfAbsY = 0, sumSurfDiffY = 0;
  let botMinY = Infinity, botMaxY = -Infinity, topMinY = Infinity, topMaxY = -Infinity;
  const spanBand = Math.max(1, 0.08 * (maxSurfPos - minSurfPos));
  for (let i = 0; i < M; i++) {
    sumSurfAbsY += Math.abs(loadArr[i]);
    sumSurfDiffY += Math.abs(loadArr[i] - loadArr[(i - 1 + M) % M]);
    if (posArr[i] <= minSurfPos + spanBand) {
      botMinY = Math.min(botMinY, loadArr[i]);
      botMaxY = Math.max(botMaxY, loadArr[i]);
    }
    if (posArr[i] >= maxSurfPos - spanBand) {
      topMinY = Math.min(topMinY, loadArr[i]);
      topMaxY = Math.max(topMaxY, loadArr[i]);
    }
  }
  const botSpan = Math.max(0, botMaxY - botMinY);
  const topSpan = Math.max(0, topMaxY - topMinY);
  const cardRoughness = sumSurfAbsY > 1 ? sumSurfDiffY / sumSurfAbsY : 0;

  // =========================================================================
  // XDIAG SplitPumpCard: Isolate Upstroke (BDC->TDC) & Downstroke (TDC->BDC)
  // =========================================================================
  const extractHalf = (startIdx, endIdx, step) => {
    const pts = [];
    for (let k = 0; k <= M; k++) {
      const idx = (startIdx + k * step + M) % M;
      pts.push({ idx, posIn: pumpCard[idx].posIn, load: pumpCard[idx].load });
      if (idx === endIdx && k > 0) break;
    }
    return pts;
  };
  const hFwd = extractHalf(iPBot, iPTop, 1);
  const hBwd = extractHalf(iPBot, iPTop, -1);
  const meanOf = (arr) => arr.reduce((s, p) => s + p.load, 0) / Math.max(1, arr.length);
  const upStrokePts = meanOf(hFwd) >= meanOf(hBwd) ? hFwd : hBwd;
  const dnStrokePts = meanOf(hFwd) >= meanOf(hBwd) ? extractHalf(iPTop, iPBot, 1) : extractHalf(iPTop, iPBot, -1);

  // Interpolate load at normalized position u in [0, 1] along half-stroke
  const sampleHalfAt = (halfPts, u) => {
    const targetX = u * grossPumpStrokeIn;
    let best = halfPts[0].load;
    let bestDist = Infinity;
    for (let i = 0; i < halfPts.length - 1; i++) {
      const a = halfPts[i], b = halfPts[i + 1];
      if ((a.posIn <= targetX && b.posIn >= targetX) || (a.posIn >= targetX && b.posIn <= targetX)) {
        const dx = b.posIn - a.posIn;
        const t = Math.abs(dx) > 1e-6 ? (targetX - a.posIn) / dx : 0;
        return a.load + t * (b.load - a.load);
      }
      const d = Math.abs(a.posIn - targetX);
      if (d < bestDist) { bestDist = d; best = a.load; }
    }
    return best;
  };

  // Resample 41 uniform x stations [0..1] along upstroke & downstroke for crisp XDIAG line detection
  const KS = 41;
  const upU = [], dnU = [];
  for (let i = 0; i < KS; i++) {
    const u = i / (KS - 1);
    upU.push({ u, posIn: u * grossPumpStrokeIn, load: sampleHalfAt(upStrokePts, u) });
    dnU.push({ u, posIn: u * grossPumpStrokeIn, load: sampleHalfAt(dnStrokePts, u) });
  }

  // Compute Horizontal Lines H3 (upper plateau) & H4 (lower plateau)
  const upPlateauLoads = upU.slice(8, 36).map((p) => p.load).sort((a, b) => a - b);
  const dnPlateauLoads = dnU.slice(2, 24).map((p) => p.load).sort((a, b) => a - b);
  let H3 = upPlateauLoads[Math.floor(upPlateauLoads.length * 0.65)] ?? (minPLoad + 0.88 * rawLoadSpan);
  let H4 = dnPlateauLoads[Math.floor(dnPlateauLoads.length * 0.28)] ?? (minPLoad + 0.10 * rawLoadSpan);

  // Geometric Bottom/Top Tagging Checks (XDIAG ExtraCheckForHittingUp / ExtraCheckForHittingDown §3.2D)
  let hittingUp = false, hittingDown = false;
  const hitTopThresh = grossPumpStrokeIn * 0.95;
  for (let i = 1; i < pumpCard.length; i++) {
    const p = pumpCard[i], prev = pumpCard[i - 1];
    if (p.posIn >= hitTopThresh) {
      const jump = p.load - prev.load;
      if (jump > Math.max(300, 0.14 * rawLoadSpan) && jump >= 0.08 * Math.max(800, Math.abs(prev.load))) {
        hittingUp = true;
        break;
      }
    }
  }
  const hitBotThresh = grossPumpStrokeIn * 0.05;
  let preDropBaseline = null;
  for (let i = 1; i < pumpCard.length; i++) {
    const p = pumpCard[i], prev = pumpCard[i - 1];
    if (p.posIn <= hitBotThresh) {
      const drop = prev.load - p.load;
      if (drop > Math.max(300, 0.15 * rawLoadSpan) && prev.load > 400 && drop >= 0.45 * Math.abs(prev.load)) {
        hittingDown = true;
        if (preDropBaseline === null) preDropBaseline = prev.load;
      }
    }
  }
  // XDIAG SetLines::ResetBottomLine(v10) when hitting down shifts minimum spike below plateau
  if (hittingDown && preDropBaseline != null && preDropBaseline > H4 && preDropBaseline < H3 - 0.15 * rawLoadSpan) {
    H4 = preDropBaseline;
  }

  // Clamp H3, H4 smoothly within XDIAG [0.07*span] & theoretical Fo bounds
  H4 = Math.max(minPLoad, Math.min(H4, minPLoad + 0.35 * rawLoadSpan));
  H3 = Math.min(maxPLoad, Math.max(H3, maxPLoad - 0.35 * rawLoadSpan));
  let foFromLines = Math.max(0, H3 - H4);

  const Ap = pumpDiameter > 0 ? 0.7853982 * pumpDiameter * pumpDiameter : 0;
  let foMaxTheory = null, foMinTheory = null, pAbovePump = null;
  if (Ap > 0) {
    const gammaOil = 141.5 / (Math.max(5, oilAPI || 35) + 131.5);
    pAbovePump = Math.max(0, tubingGradient * tvd + (tubingPressure || 0));
    foMaxTheory = Math.max(100, Ap * Math.max(0, pAbovePump - (casingPressure || 0)));
    foMinTheory = Math.max(0, Ap * Math.max(0, pAbovePump - (casingPressure || 0) - 0.433 * gammaOil * tvd));
    // Clamp only mildly when lines are cleanly within physically feasible envelope
    if (foFromLines > foMaxTheory * 1.15 && foMaxTheory > 300) {
      foFromLines = Math.min(foFromLines, foMaxTheory);
    }
  }

  const midLine = H4 + 0.45 * Math.max(100, H3 - H4);

  // Vertical Lines V1 (effective liquid pickup start) & V2 (TV open / dropoff completion)
  let uPickup = 0.01;
  for (let i = 1; i < KS; i++) {
    if (upU[i].load >= midLine) {
      const f = (midLine - upU[i - 1].load) / Math.max(1e-4, upU[i].load - upU[i - 1].load);
      uPickup = upU[i - 1].u + Math.max(0, Math.min(1, f)) * (upU[i].u - upU[i - 1].u);
      break;
    }
  }
  // Change-point detector (XDIAG SetVLines): find optimal transition uDrop splitting upper H3 plateau (u > uDrop) from lower H4 plateau (u < uDrop)
  let bestSplitK = KS - 1;
  let bestScore = -1;
  let seenHighOnDn = false;
  for (let i = 0; i < KS; i++) {
    if (dnU[i].load >= midLine) seenHighOnDn = true;
  }
  if (seenHighOnDn) {
    for (let k = 2; k <= KS - 1; k++) {
      let sc = 0;
      for (let i = 0; i < k; i++) if (dnU[i].load < midLine) sc++;
      for (let i = k; i < KS; i++) if (dnU[i].load >= midLine) sc++;
      if (sc > bestScore) {
        bestScore = sc;
        bestSplitK = k;
      }
    }
  }
  let uDrop = 0.985;
  if (seenHighOnDn && bestSplitK < KS - 1) {
    const a = dnU[bestSplitK - 1], b = dnU[bestSplitK];
    if (b.load >= midLine && a.load < midLine) {
      const f = (b.load - midLine) / Math.max(1e-4, b.load - a.load);
      uDrop = b.u - Math.max(0, Math.min(1, f)) * (b.u - a.u);
    } else {
      uDrop = b.u;
    }
  }
  const epsV = grossPumpStrokeIn < 100 ? 0.01 : 0.005;
  const maxDownDropRatio = bestSplitK >= KS - 2 ? 0.985 : Math.max(0.05, Math.min(0.985, uDrop + epsV));

  // Unanchored Tubing Stretch Estimation & Removal (XDIAG DetectTubingMovement §3.2C)
  const theoTubStretchIn = calculateTubingStretchIn(foFromLines, totalDepth, tubingAnchorDepth || 0, tubingSizeKey);
  const upTransferRampIn = Math.max(0, uPickup * grossPumpStrokeIn);
  // Measure downstroke core drop slope width around the change point (65% -> 25% of Fo avoids top-corner rounding)
  let iDnHigh = Math.min(KS - 1, bestSplitK + 2);
  let uDnHigh = maxDownDropRatio, uDnLow = maxDownDropRatio;
  const hiThr = H4 + 0.65 * Math.max(100, H3 - H4);
  const loThr = H4 + 0.25 * Math.max(100, H3 - H4);
  for (let i = Math.min(KS - 1, bestSplitK + 12); i >= 0; i--) {
    if (dnU[i].load >= hiThr) { uDnHigh = dnU[i].u; iDnHigh = i; break; }
  }
  for (let i = iDnHigh; i >= 0; i--) {
    if (dnU[i].load <= loThr) {
      const iPrev = Math.min(KS - 1, i + 1);
      const f = (dnU[iPrev].load - loThr) / Math.max(1e-4, dnU[iPrev].load - dnU[i].load);
      uDnLow = dnU[i].u + (1 - Math.max(0, Math.min(1, f))) * (dnU[iPrev].u - dnU[i].u);
      break;
    }
  }
  const dnSlopeIn = Math.max(0, (uDnHigh - uDnLow) * grossPumpStrokeIn);
  const apparentStretchRawIn = (theoTubStretchIn > 1.5 && dnSlopeIn > 1.0 && Math.abs(upTransferRampIn - dnSlopeIn) < Math.max(3, 0.35 * theoTubStretchIn))
    ? Math.min(theoTubStretchIn, 0.5 * (upTransferRampIn + dnSlopeIn))
    : 0;
  const tubingUnanchoredSuspect = theoTubStretchIn > Math.max(1.5, 0.025 * grossPumpStrokeIn);
  const anchorMalfunctioning = (tubingAnchorDepth || 0) > 0 && (totalDepth - tubingAnchorDepth) <= 50 && dnSlopeIn > Math.max(2.5, 0.04 * grossPumpStrokeIn) && upTransferRampIn > Math.max(2.5, 0.04 * grossPumpStrokeIn) && rawLoadSpan > 1000;

  let pumpCardUnstretched = null;
  if ((tubingUnanchoredSuspect || anchorMalfunctioning) && apparentStretchRawIn > 1.0) {
    const kSlope = foFromLines / Math.max(0.5, apparentStretchRawIn);
    let minUP = Infinity;
    pumpCardUnstretched = pumpCard.map((p) => {
      const dx = Math.max(0, Math.min(apparentStretchRawIn, (p.load - H4) / Math.max(50, kSlope)));
      const newX = p.posIn - dx;
      if (newX < minUP) minUP = newX;
      return { ...p, posIn: newX };
    });
    for (const p of pumpCardUnstretched) p.posIn -= minUP;
  }

  // Fluid Pound drops sharply across <18% of stroke between 65%->25% Fo; Gas Interference curves gradually over >=18%
  const gasInterferenceLikely = maxDownDropRatio < 0.94 && (uDnHigh - uDnLow) >= 0.18 && dnSlopeIn >= 0.12 * grossPumpStrokeIn;
  let V1 = grossPumpStrokeIn * 0.01;
  if (upTransferRampIn > 0.06 * grossPumpStrokeIn && !gasInterferenceLikely && (!tubingUnanchoredSuspect || totalDepth > 4000)) {
    V1 = Math.max(V1, Math.min(grossPumpStrokeIn * 0.45, upTransferRampIn * 0.65));
  }
  let V2 = Math.max(V1 + 0.02 * grossPumpStrokeIn, grossPumpStrokeIn * maxDownDropRatio);
  if (maxDownDropRatio >= 0.96 && !gasInterferenceLikely) {
    V2 = grossPumpStrokeIn * 0.985;
  }

  const netPumpStrokeIn = Math.max(0, V2 - V1);
  const fillFrac = Math.max(0.02, Math.min(1, netPumpStrokeIn / grossPumpStrokeIn));
  const apparentFillagePct = fillFrac * 100;
  const xdNetProductionBPD = Ap > 0 ? 0.1166 * pumpDiameter * pumpDiameter * netPumpStrokeIn * Math.max(0.5, spm) * ((runtimeHours || 24) / 24) : 0;
  const xdPipFromLinesPsia = (Ap > 0 && pAbovePump != null) ? Math.max(14.7, pAbovePump - foFromLines / Ap + 14.7) : null;

  // =========================================================================
  // XDIAG 32-Bit Diagnosis Mask & Tiered Expert Advisories (§3.1 & §3.2)
  // =========================================================================
  let diagnosisMask = 0;
  const diagnosisFlags = [];
  const expertMessages = [];

  const partedRodOrPumpedOff = foFromLines < 350 && rawLoadSpan < 600;
  const stuckPlunger = predictedGrossPumpStrokeIn > 5 && grossPumpStrokeIn < 0.5 * predictedGrossPumpStrokeIn;

  if (partedRodOrPumpedOff) {
    diagnosisMask |= 0x40000000; // Parted / No Fluid Load
    const msg = maxPLoad < Math.max(500, 0.25 * wBuoy)
      ? 'Possible rod part or complete loss of plunger load (minimal fluid load on reconstructed downhole card).'
      : 'Minimal plunger load detected (parted rod string, unseated pump, or severely pumped-off well).';
    diagnosisFlags.push('Parted Rod / Unseated Pump / Zero Fluid Load');
    expertMessages.push({ level: 'bad', code: 'PARTED_OR_ZERO_LOAD', msg });
  } else if (stuckPlunger) {
    diagnosisFlags.push('Severe Undertravel / Stuck Plunger');
    expertMessages.push({
      level: 'bad',
      code: 'STUCK_PLUNGER',
      msg: `Pump stroke (${grossPumpStrokeIn.toFixed(1)}") is less than 50% of predicted (${predictedGrossPumpStrokeIn.toFixed(1)}"): check for stuck/sticking plunger or bent barrel.`,
    });
  } else if (apparentFillagePct >= 92) {
    diagnosisMask |= 1; // Full Pump
    diagnosisFlags.push('Full Pump');
    expertMessages.push({
      level: 'ok',
      code: 'FULL_PUMP',
      msg: `Full pumpage observed (${apparentFillagePct.toFixed(1)}% fillage, Fo = ${Math.round(foFromLines).toLocaleString()} lbf).`,
    });
  } else if (apparentFillagePct < 10 && gasInterferenceLikely) {
    diagnosisMask |= (4 | 268435456); // Gas Lock
    diagnosisFlags.push('Gas Lock');
    expertMessages.push({
      level: 'bad',
      code: 'GAS_LOCK',
      msg: 'The pump appears gas locked (<10% fillage with gas expansion curve). Lower intake below perforations, respace pump closer to bottom, or add a gas anchor.',
    });
  } else if (gasInterferenceLikely) {
    diagnosisMask |= 4; // Gas Interference
    const tier = fillFrac >= 0.80
      ? `There is slight gas interference with ${apparentFillagePct.toFixed(0)}% pump fillage.`
      : (fillFrac >= 0.60
        ? `There is gas interference with ${apparentFillagePct.toFixed(0)}% pump fillage.`
        : `There is severe gas interference with only ${apparentFillagePct.toFixed(0)}% pump fillage.`);
    diagnosisFlags.push(`Gas Interference (${apparentFillagePct.toFixed(0)}%)`);
    expertMessages.push({ level: fillFrac < 0.60 ? 'bad' : 'warn', code: 'GAS_INTERFERENCE', msg: tier });
  } else {
    diagnosisMask |= 2; // Fluid Pound
    const tier = fillFrac > 0.85
      ? `There is slight fluid pound with ${apparentFillagePct.toFixed(0)}% pump fillage.`
      : (fillFrac > 0.60
        ? `There is fluid pound with ${apparentFillagePct.toFixed(0)}% pump fillage.`
        : (fillFrac > 0.40
          ? `There is severe fluid pound with only ${apparentFillagePct.toFixed(0)}% pump fillage.`
          : `There is severe fluid pound with only ${apparentFillagePct.toFixed(0)}% pump fillage.`));
    diagnosisFlags.push(`Fluid Pound (${apparentFillagePct.toFixed(0)}%)`);
    expertMessages.push({
      level: fillFrac <= 0.60 ? 'bad' : 'warn',
      code: 'FLUID_POUND',
      msg: `${tier} To match displacement to inflow, reduce pumping speed, run a smaller plunger, or shorten stroke.`,
    });
  }

  if (hittingUp) {
    diagnosisMask |= 536870912;
    diagnosisFlags.push('Hitting Up');
    expertMessages.push({ level: 'bad', code: 'HITTING_UP', msg: 'Downhole card indicates plunger hitting/tagging at top of stroke (load spike in top 5%). Adjust spacing lower.' });
  }
  if (hittingDown) {
    diagnosisMask |= 536870912;
    diagnosisFlags.push('Hitting Down');
    expertMessages.push({ level: 'bad', code: 'HITTING_DOWN', msg: 'Downhole card indicates plunger tagging bottom at bottom of stroke (sharp load drop in bottom 5%). Raise pump spacing.' });
  }
  if (anchorMalfunctioning) {
    diagnosisMask |= 8192;
    diagnosisFlags.push('Malfunctioning Tubing Anchor');
    expertMessages.push({ level: 'warn', code: 'ANCHOR_MALFUNCTION', msg: `Tubing is marked anchored, yet ~${apparentStretchRawIn.toFixed(1)}" of tubing movement slope remains: the tubing anchor may not be holding.` });
  } else if (tubingUnanchoredSuspect && theoTubStretchIn > 1.5) {
    diagnosisFlags.push(`Unanchored Tubing Stretch (~${theoTubStretchIn.toFixed(1)}")`);
    expertMessages.push({ level: 'info', code: 'UNANCHORED_STRETCH', msg: `Unanchored tubing stretch is ~${theoTubStretchIn.toFixed(2)} in; anchoring tubing at pump would recover ~${(0.1166 * (pumpDiameter || 1.75) ** 2 * theoTubStretchIn * spm).toFixed(0)} BPD.` });
  }
  if (cardRoughness > 0.045 || (predictedPRHP > 0 && isDeviated && cardRoughness > 0.035)) {
    diagnosisMask |= 2048;
    diagnosisFlags.push('Elevated Rod-Tubing Friction / Card Oscillation');
    expertMessages.push({ level: 'warn', code: 'FRICTION', msg: `Elevated surface card roughness index (${cardRoughness.toFixed(3)}) indicates rod-tubing drag or dynamic shock.` });
  }
  if (grossProductionBPD > 0 && xdNetProductionBPD > 20 && !partedRodOrPumpedOff) {
    const volRatio = grossProductionBPD / xdNetProductionBPD;
    if (volRatio < 0.70) {
      diagnosisMask |= 16384;
      diagnosisFlags.push('Significant Pump Slippage / Worn Barrel');
      expertMessages.push({ level: 'warn', code: 'WORN_BARREL', msg: `Measured production (${grossProductionBPD.toFixed(0)} BPD) is ${(volRatio * 100).toFixed(0)}% of downhole displacement (${xdNetProductionBPD.toFixed(0)} BPD): check for TV/SV leakage or worn barrel.` });
    }
  }
  if (botSpan < 0.12 * Math.max(500, maxSurfLoad - minSurfLoad) && foFromLines > 500 && !partedRodOrPumpedOff) {
    expertMessages.push({ level: 'info', code: 'VALVE_CHECK', msg: 'Rounded/sluggish bottom corner may indicate slight Traveling or Standing Valve seepage.' });
  }

  let diagnosis = diagnosisFlags[0] === 'Full Pump'
    ? 'Full Pumpage / Normal Operation'
    : diagnosisFlags.join(' · ');

  const valveEvents = partedRodOrPumpedOff ? null : detectPumpValveEvents(pumpCard, H3, H4);

  return {
    pumpCard,
    pumpCardUnstretched,
    surfaceResampled: pumpCard.map((p) => ({ posIn: p.surfPosIn, load: p.surfLoad })),
    lines: {
      V1,
      V2,
      H3,
      H4,
      foMinTheory,
      foMaxTheory,
    },
    valveEvents,
    summary: {
      surfaceStrokeIn: maxSurfPos - minSurfPos,
      grossPumpStrokeIn,
      netPumpStrokeIn,
      pprl: maxSurfLoad,
      mprl: minSurfLoad,
      pumpMaxLoad: maxPLoad,
      pumpMinLoad: minPLoad,
      fluidLoad: foFromLines,
      buoyantWeightUsed: wBuoy,
      apparentFillagePct,
      xdNetProductionBPD,
      xdPipFromLinesPsia,
      theoTubStretchIn,
      apparentStretchRawIn,
      cardRoughness,
      botEndSpanLb: botSpan,
      topEndSpanLb: topSpan,
      hittingUp,
      hittingDown,
      anchorMalfunctioning,
      diagnosisMask,
      diagnosisFlags,
      expertMessages,
      diagnosis,
    },
  };
}

/**
 * Detect the four sucker-rod downhole valve event points on a closed pump card:
 * TVC (Traveling Valve Close), SVO (Standing Valve Open),
 * SVC (Standing Valve Close), and TVO (Traveling Valve Open).
 */
function detectPumpValveEvents(pumpCard, H3, H4) {
  if (!pumpCard || pumpCard.length < 8) return null;
  const M = pumpCard.length;
  let iBot = 0, iTop = 0;
  let minP = Infinity, maxP = -Infinity;
  let minL = Infinity, maxL = -Infinity;
  for (let i = 0; i < M; i++) {
    const p = pumpCard[i];
    if (!p || !Number.isFinite(p.posIn) || !Number.isFinite(p.load)) continue;
    if (p.posIn < minP) { minP = p.posIn; iBot = i; }
    if (p.posIn > maxP) { maxP = p.posIn; iTop = i; }
    if (p.load < minL) minL = p.load;
    if (p.load > maxL) maxL = p.load;
  }
  const rawSpan = maxL - minL;
  if (!Number.isFinite(rawSpan) || rawSpan < 200 || (maxP - minP) < 1) return null;

  const hiLine = Number.isFinite(H3) ? H3 : (minL + 0.85 * rawSpan);
  const loLine = Number.isFinite(H4) ? H4 : (minL + 0.15 * rawSpan);
  const span = Math.max(100, hiLine - loLine);
  const thrLow = loLine + 0.12 * span;
  const thrHigh = loLine + 0.85 * span;

  const extractHalf = (startIdx, endIdx, step) => {
    const pts = [];
    for (let k = 0; k <= M; k++) {
      const idx = (startIdx + k * step + M) % M;
      pts.push(pumpCard[idx]);
      if (idx === endIdx && k > 0) break;
    }
    return pts;
  };
  const meanOf = (arr) => arr.reduce((s, p) => s + p.load, 0) / Math.max(1, arr.length);
  const hFwd = extractHalf(iBot, iTop, 1);
  const hBwd = extractHalf(iBot, iTop, -1);
  const upPts = meanOf(hFwd) >= meanOf(hBwd) ? hFwd : hBwd;
  const dnPts = meanOf(hFwd) >= meanOf(hBwd) ? extractHalf(iTop, iBot, 1) : extractHalf(iTop, iBot, -1);

  // TVC: Traveling Valve Close — start of upstroke at BDC (bottom-left corner)
  let tvcIdx = 0;
  for (let i = 0; i < upPts.length; i++) {
    if (upPts[i].load >= thrLow) { tvcIdx = Math.max(0, i - 1); break; }
  }
  const tvc = { posIn: upPts[tvcIdx].posIn, load: upPts[tvcIdx].load };

  // SVO: Standing Valve Open — upstroke finishes loading onto upper plateau H3 (top-left shoulder)
  let svoIdx = Math.min(upPts.length - 1, tvcIdx + 1);
  let foundSvo = false;
  for (let i = tvcIdx; i < upPts.length; i++) {
    if (upPts[i].load >= thrHigh) { svoIdx = i; foundSvo = true; break; }
  }
  if (!foundSvo) {
    let best = tvcIdx;
    for (let i = tvcIdx; i < upPts.length; i++) {
      if (upPts[i].load > upPts[best].load) best = i;
    }
    svoIdx = best;
  }
  const svo = { posIn: upPts[svoIdx].posIn, load: upPts[svoIdx].load };

  // SVC: Standing Valve Close — plunger reverses at TDC (top-right corner)
  const svc = { posIn: dnPts[0].posIn, load: dnPts[0].load };

  // TVO: Traveling Valve Open — downstroke drops off upper plateau H3 (top of drop corner, near V2)
  let tvoIdx = 0;
  let foundTvo = false;
  for (let i = 0; i < dnPts.length; i++) {
    if (dnPts[i].load <= thrHigh) { tvoIdx = i; foundTvo = true; break; }
  }
  if (!foundTvo) {
    let best = 0;
    for (let i = 0; i < dnPts.length; i++) {
      if (dnPts[i].load < dnPts[best].load) best = i;
    }
    tvoIdx = best;
  }
  const tvo = { posIn: dnPts[tvoIdx].posIn, load: dnPts[tvoIdx].load };

  return { tvc, svo, svc, tvo };
}

  Object.assign(GRoD, { calculateTubingStretchIn, calculateStaticRodStretchIn, buildRodPhysics, computeAutoDampingGSRoD, runWaveEquation, runMotorAndElectricalAnalysis, performGibbsDownholeDiagnostic, detectPumpValveEvents });
})(window.GRoD = window.GRoD || {});
