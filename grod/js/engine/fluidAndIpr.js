(function (GRoD) {
  "use strict";
  const { apiToSG } = GRoD;
/**
 * GRoD PVT Fluid Properties, Redlich-Kwong Z-Factor, Gradients, PIP, Pump Capacity,
 * Time-Weighted Pump Efficiency & Reservoir IPR (Vogel, Composite PI+Vogel, Fetkovich).
 */



/**
 * Exact Redlich-Kwong Equation of State Gas Z-Factor (GRoDCalculation::ZFactor_Gas + GoSub1506)
 */
function zFactorGas(pressurePsig, tempF, gasSG = 0.7) {
  const pAbsPsi = Math.max(14.7, (pressurePsig || 0) + 14.65);
  const pAtm = pAbsPsi / 14.696;
  const tK = ((tempF - 32) / 1.8) + 273.15;

  // Pseudocritical properties from GoSub1506 / GRoDCalculation
  const tpcF = 169.38 + 313.85 * gasSG - 460;
  const tpcK = ((tpcF - 32) / 1.8) + 273.15;
  // Standard natural gas pseudocritical pressure (Standing/Sutton matched)
  const ppcPsia = 756.8 - 131.0 * gasSG - 3.6 * gasSG * gasSG;
  const ppcAtm = ppcPsia / 14.696;

  const R = 82.06; // atm cm3 / (mol K)
  const a = (0.4278 * R * R * Math.pow(tpcK, 2.5)) / Math.max(1, ppcAtm);
  const b = (0.0867 * R * tpcK) / Math.max(1, ppcAtm);

  let z = 0.95;
  for (let i = 0; i < 30; i++) {
    const vb = Math.max(b * 1.05, (z * R * tK) / pAtm);
    const zNew = (pAtm * vb) / ((pAtm + a / (Math.sqrt(tK) * vb * (vb + b))) * (vb - b));
    if (!Number.isFinite(zNew)) break;
    const clamped = Math.max(0.2, Math.min(1.5, zNew));
    if (Math.abs(clamped - z) < 1e-4) {
      z = clamped;
      break;
    }
    z = 0.5 * z + 0.5 * clamped;
  }
  return z;
}

/**
 * Vazquez-Beggs Oil PVT & Below-Pb Shrinkage / Dissolved Gas (GRoDCalculation)
 */
function calculateFluidProperties({
  oilAPI = 35,
  gasSG = 0.7,
  tempF = 140,
  sepPressure = 40,
  sepTempF = 60,
  producingGOR = 300,
  pip = 150,
  knownPb = 0, // if > 0, compute Rs at known Pb else compute Pb from producingGOR
}) {
  const api = Math.max(5, oilAPI);
  const gSG = Math.max(0.5, gasSG);
  const T = Math.max(40, tempF);
  const pSep = Math.max(14.7, sepPressure);
  const tSep = Math.max(32, sepTempF);

  const gammaGs = gSG * (1 + 0.5912e-4 * api * tSep * Math.log10(pSep / 114.7));
  const C1 = api > 30 ? 56.06 : 27.64;
  const C2 = api > 30 ? 1.187 : 1.0937;
  const C3 = api > 30 ? 10.393 : 11.172;
  const A1 = api > 30 ? 0.11 : 0.1751;
  const A2 = api > 30 ? 0.1337 : -1.8106;

  const expo = Math.pow(10, (C3 * api) / (T + 460));
  let pb, rsb;
  if (knownPb > 0) {
    pb = knownPb;
    rsb = (gammaGs * Math.pow(pb, C2) * expo) / C1;
  } else {
    rsb = Math.max(1, producingGOR);
    pb = Math.pow((C1 * rsb) / (gammaGs * expo), 1 / C2);
  }

  const termT = (T - 60) / (api * gammaGs);
  const bob = 1 + 4.67e-4 * rsb + A1 * 1e-4 * termT + A2 * 1e-8 * rsb * termT;

  // Below Bubble Point Shrinkage & Dissolved Gas (CalculateOilShrinkage_GasDisoved)
  const r = Math.max(0, pip / Math.max(1, pb));
  let fBo = 1;
  if (r <= 0) fBo = 0;
  else if (r <= 0.075) fBo = 5.33 * r;
  else if (r <= 0.19) fBo = 0.3215 + 1.044 * r;
  else if (r < 1) fBo = 0.4075 + 0.593 * r;

  const boAtPip = 1 + fBo * (bob - 1);

  let fGas = 0;
  if (r <= 0.065) fGas = 1 - 3.33 * r;
  else if (r <= 0.17) fGas = 0.9 - 1.5 * r;
  else if (r < 1) fGas = 0.778 * (1 - r);
  const rsAtPip = rsb * (1 - Math.max(0, Math.min(1, fGas)));

  const zPip = zFactorGas(pip, T, gSG);
  const zStd = zFactorGas(0, 60, gSG);
  const bg = (zPip / Math.max(0.1, zStd)) * ((T + 460) / 520) * (14.65 / (Math.max(0, pip) + 14.65));

  return {
    gammaGs,
    bubblePointPsi: pb,
    solutionGORAtPb: rsb,
    bob,
    boAtPip,
    rsAtPip,
    freeGasSCFperSTB: Math.max(0, producingGOR - rsAtPip),
    zPip,
    bg,
    oilSG: apiToSG(api),
  };
}

/**
 * Tubing Gradient & Pump Intake Pressure from Fluid Level (GeneralFunctions + frmReservoirInflow)
 */
function calculateWellboreFluidPressures({
  oilAPI = 35,
  waterCutPct = 30,
  waterSG = 1.02,
  pumpDepth = 5000,
  fluidLevelFromSurf = 4200,
  casingPressure = 20,
}) {
  const oilSG = apiToSG(oilAPI);
  const fw = Math.max(0, Math.min(1, waterCutPct / 100));
  const mixSG = (1 - fw) * oilSG + fw * waterSG;
  const tubingGradient = (mixSG * 62.4) / 144;
  const oilGrad = (oilSG * 62.4) / 144;

  // Annulus gas column correction (CalculatePIPFmCasing)
  const gasColFactor = 1 + 0.01 * Math.pow(0.001 * Math.max(0, fluidLevelFromSurf), 1.5);
  const pAboveFluid = casingPressure * gasColFactor;
  const submergence = Math.max(0, pumpDepth - fluidLevelFromSurf);
  const pipFromFluidLevel = pAboveFluid + submergence * oilGrad;

  return {
    oilSG,
    mixSG,
    tubingGradient,
    submergence,
    gasColFactor,
    pipFromFluidLevel,
  };
}

/**
 * Exact Pump Capacity, Plunger Slippage, Free Gas & Time-Weighted Pump Efficiency
 * Implements frmPumpCapacity::CalculatePumpC & CalculateFreeGasVolAndOilVol & frmEvaluatePumpEfficiency
 */
function calculatePumpCapacityAndEfficiency({
  oilRateBPD = 150,
  waterRateBPD = 50,
  oilAPI = 35,
  gasSG = 0.7,
  producingGOR = 300,
  pumpTempF = 140,
  viscosityCp = 5,
  pip = 150,
  tubingPressure = 50,
  tubingGradient = 0.433,
  pumpDepth = 5000,
  pumpDiameter = 1.75,
  plungerClearanceIn = 0.003,
  plungerLengthFt = 4,
  gasVentingEffPct = 50,
  actualPumpDisplacementBPD = 300,
  runtimeHours = 24,
  fillStartupPct = 100,
  timeStartupPct = 20,
  fillPumpdownPct = 70,
  timePumpdownPct = 80,
}) {
  const pvt = calculateFluidProperties({ oilAPI, gasSG, tempF: pumpTempF, producingGOR, pip });
  const deltaP = Math.max(0, (tubingPressure + tubingGradient * pumpDepth) - pip);
  // Patterson/GRoD slippage formula: 870 * C^1.52 * D * dP / (mu * L_plunger)
  const slippageBPD = (870 * Math.pow(Math.max(0.0005, plungerClearanceIn), 1.52) * pumpDiameter * deltaP) /
    (Math.max(0.2, viscosityCp) * Math.max(0.5, plungerLengthFt));

  const oilDownholeBPD = pvt.boAtPip * oilRateBPD;
  const freeGasBPD = (0.01 * (100 - Math.min(100, Math.max(0, gasVentingEffPct))) * oilRateBPD * pvt.freeGasSCFperSTB * pvt.bg) / 5.6149733;
  const requiredPumpCapacityBPD = oilDownholeBPD + waterRateBPD + freeGasBPD + slippageBPD;
  const stockTankTotalBPD = oilRateBPD + waterRateBPD;
  const apparentEffPct = (100 * stockTankTotalBPD) / Math.max(1, requiredPumpCapacityBPD);

  const avgFillFrac = (fillStartupPct / 100) * (timeStartupPct / 100) + (fillPumpdownPct / 100) * (timePumpdownPct / 100);
  const pumpEffPct = (100 * ((24 * stockTankTotalBPD) / Math.max(1, runtimeHours))) / Math.max(1, actualPumpDisplacementBPD * Math.max(0.05, avgFillFrac));

  return {
    pvt,
    deltaP,
    slippageBPD,
    oilDownholeBPD,
    freeGasBPD,
    requiredPumpCapacityBPD,
    apparentEffPct,
    avgFillagePct: avgFillFrac * 100,
    pumpEffPct: Math.min(120, Math.max(0, pumpEffPct)),
  };
}

/**
 * Reservoir Inflow Performance Relationship (GRoD.IPRCalculation)
 * Supports: 'Vogel', 'Composite' (Constant PI + Vogel above/below Pb), 'Fetkovich' (Multipoint OLS)
 */
function calculateIPR({
  mode = 'Vogel', // 'Vogel' | 'Composite' | 'Fetkovich'
  staticPressure = 2000,
  bubblePoint = 1400,
  testPwf = 1100,
  testOilRate = 200,
  testWaterRate = 100,
  fetkovichPoints = [], // [{ pwf, q }]
  pumpDepth = 5000,
  reservoirDepth = 5200,
  gradBelowPump = 0.42,
  targetPumpCapacityBPD = 350,
}) {
  const Pr = Math.max(50, staticPressure);
  const Pb = Math.max(10, bubblePoint);
  const Qt = Math.max(1, (testOilRate || 0) + (testWaterRate || 0));
  const P4 = Math.max(0, Math.min(Pr - 1, testPwf));

  let aof = 0;
  let pi = 0;
  let fetkC = 0, fetkN = 1;
  let evalRate;

  if (mode === 'Fetkovich' && fetkovichPoints.length >= 2) {
    // Ordinary least squares: ln(1000*q) = ln(1000*C) + n * ln(Pr^2 - P^2)
    const pts = fetkovichPoints
      .filter((p) => p.q > 0 && p.pwf >= 0 && p.pwf < Pr)
      .map((p) => ({ x: Math.log(Pr * Pr - p.pwf * p.pwf), y: Math.log(1000 * p.q) }));
    if (pts.length >= 2) {
      const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
      const my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      let num = 0, den = 0;
      for (const p of pts) {
        num += (p.x - mx) * (p.y - my);
        den += (p.x - mx) ** 2;
      }
      fetkN = Math.max(0.3, Math.min(1.5, num / Math.max(1e-9, den)));
      fetkC = Math.exp(my - fetkN * mx) / 1000;
      aof = fetkC * Math.pow(Pr * Pr, fetkN);
      evalRate = (P) => P >= Pr ? 0 : fetkC * Math.pow(Math.max(0, Pr * Pr - P * P), fetkN);
    }
  }

  if (!evalRate) {
    if (mode === 'Composite' && Pb < Pr) {
      // GRoD CalculatePiVogel Composite model
      const K1 = (1.8 * Pr) / Pb;
      let K2, K3;
      if (P4 > Pb) {
        pi = Qt / Math.max(1, Pr - P4);
        K3 = pi * (Pr - Pb);
        K2 = (K3 * Pb) / (1.8 * (Pr - Pb));
      } else {
        const denom = K1 - 0.8 - 0.2 * (P4 / Pb) - 0.8 * (P4 / Pb) ** 2;
        K2 = Qt / Math.max(0.05, denom);
        K3 = (1.8 * K2 * (Pr - Pb)) / Pb;
        pi = K3 / Math.max(1, Pr - Pb);
      }
      evalRate = (P) => {
        if (P >= Pr) return 0;
        if (P >= Pb) return pi * (Pr - P);
        return K2 * (K1 - 0.8 - 0.2 * (P / Pb) - 0.8 * (P / Pb) ** 2);
      };
      aof = evalRate(0);
    } else {
      // Standard Vogel
      const r4 = P4 / Pr;
      const vogelDenom = Math.max(0.05, 1 - 0.2 * r4 - 0.8 * r4 * r4);
      aof = Qt / vogelDenom;
      pi = (1.8 * aof) / Pr;
      evalRate = (P) => {
        if (P >= Pr) return 0;
        const rp = Math.max(0, P / Pr);
        return aof * (1 - 0.2 * rp - 0.8 * rp * rp);
      };
    }
  }

  // Generate 41 curve points from Pwf = Pr down to 0
  const curve = [];
  for (let k = 0; k <= 40; k++) {
    const pwf = (Pr * (40 - k)) / 40;
    const pipAtPwf = Math.max(0, pwf - gradBelowPump * Math.max(0, reservoirDepth - pumpDepth));
    curve.push({ pwf, pip: pipAtPwf, q: evalRate(pwf) });
  }

  // Operating point Pwf corresponding to targetPumpCapacityBPD (bisection)
  let pLo = 0, pHi = Pr;
  for (let it = 0; it < 28; it++) {
    const mid = 0.5 * (pLo + pHi);
    if (evalRate(mid) > targetPumpCapacityBPD) pLo = mid;
    else pHi = mid;
  }
  const opPwf = targetPumpCapacityBPD >= aof ? 0 : 0.5 * (pLo + pHi);
  const opPip = Math.max(0, opPwf - gradBelowPump * Math.max(0, reservoirDepth - pumpDepth));

  return {
    mode,
    staticPressure: Pr,
    bubblePoint: Pb,
    aof,
    pi,
    fetkovichC: fetkC,
    fetkovichN: fetkN,
    operatingPwf: opPwf,
    operatingPip: opPip,
    operatingRate: evalRate(opPwf),
    curve,
  };
}

  Object.assign(GRoD, { zFactorGas, calculateFluidProperties, calculateWellboreFluidPressures, calculatePumpCapacityAndEfficiency, calculateIPR });
})(window.GRoD = window.GRoD || {});
