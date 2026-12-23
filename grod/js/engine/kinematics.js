(function (GRoD) {
  "use strict";
/**
 * GRoD Pumping Unit Kinematics, Reducer Torque, Permissible Load & Counterbalance
 * Implements Lufkin.ReducerTorque (Beam, Strap Jack, Rotaflex, Hydraulic) and GRoD.CbalCalc.
 */

const TWO_PI = 2 * Math.PI;
const DEG2RAD = Math.PI / 180;

/**
 * Exact 4-bar linkage step based on Lufkin.ReducerTorque::GetSurfPosForBeamUnit
 * Returns position in radians of front beam angle, normalized position, torque factor (in), and WBF.
 * Supports Conventional (unitType=1), Mark II (unitType=2), Air Balanced (unitType=3).
 */
function evaluateFourBarAtTheta(thetaRad, geom, rotSign = 1) {
  // Standard API 11E Lufkin 4-bar linkage dimensions:
  // L1 = R (crank radius), L2 = K (crankshaft-to-saddle), L3 = C (rear beam), L4 = P (pitman), L5 = A (front beam)
  const L1 = Math.max(5, geom.R || 47.0);
  const L2 = Math.max(10, geom.K || 186.0);
  const L3 = Math.max(10, geom.C || 120.0);
  const L4 = Math.max(10, geom.P || 144.0);
  const L5 = Math.max(10, geom.A || 155.0);
  const unitType = geom.unitType || 1;
  const phaseRad = (geom.phaseAngleDeg || 0) * DEG2RAD;

  // Map API dimensions to 4-bar triangle:
  // Conventional (Class I): C & K between crankshaft and rear of beam; Mark II / Air Bal (Class III): push-up geometry
  const isFrontMounted = unitType === 2 || unitType === 3;
  const beta = thetaRad * rotSign + (isFrontMounted ? phaseRad : 0);

  // Law of cosines for crank-to-saddle diagonal V0
  const cosB = Math.cos(beta);
  const sinB = Math.sin(beta);
  const V0sq = Math.max(1e-4, L1 * L1 + L2 * L2 + (isFrontMounted ? -2 : 2) * L1 * L2 * cosB);
  const V0 = Math.sqrt(V0sq);

  // Rear beam angle V2 opposite pitman L4
  const cosV2Raw = (V0sq + L3 * L3 - L4 * L4) / (2 * L3 * V0);
  const cosV2 = Math.max(-0.99999, Math.min(0.99999, cosV2Raw));
  const V2 = Math.acos(cosV2);

  // Angle of diagonal V0 relative to line of centers
  const sinV4 = Math.max(-0.99999, Math.min(0.99999, (L1 * sinB) / V0));
  const cosV4 = ((isFrontMounted ? L2 - L1 * cosB : L2 + L1 * cosB)) / V0;
  const V4 = Math.atan2(sinV4, cosV4);

  // Transmission angle V5 inside (L3, L4, V0) triangle
  const sinV5 = Math.max(-0.99999, Math.min(0.99999, (L3 * Math.sin(V2)) / L4));
  const V5 = Math.asin(sinV5);

  // Beam inclination psi (Conventional: rear-beam angle V2+V4 decreases as horsehead rises to TDC)
  const psiRaw = isFrontMounted ? (V2 - V4) : (V2 + V4);
  const psi = isFrontMounted ? psiRaw : -psiRaw;
  const posIn = L5 * psi; // arc along horsehead in inches

  // Walking Beam Factor (WBF) including optional HG Curved Beam geometry
  let wbf = Math.cos(psiRaw);
  if (geom.isHGCurved && geom.hgB > 0 && geom.hgD > 0) {
    const E = Math.PI - psiRaw;
    wbf = Math.cos(psiRaw) + (Math.sin(psiRaw) * geom.hgB * Math.sin(E)) / Math.max(1e-4, geom.hgB * Math.cos(E) + geom.hgD);
  }

  return {
    posIn,
    psi,
    wbf,
    V0,
    V2,
    V4,
    V5,
  };
}

/**
 * Exact Strap Jack kinematics from Lufkin.ReducerTorque::GetSurfPosForStrapJackUnit
 */
function evaluateStrapJackAtTheta(thetaRad, geom) {
  const L1 = Math.max(5, geom.R || 54.0);
  const L4 = Math.max(10, geom.K || 190.0);
  const R2 = Math.sqrt(Math.max(1e-4, L1 * L1 + L4 * L4 - 2 * L1 * L4 * Math.cos(thetaRad)));
  const posIn = L1 + L4 - R2;
  const lambdaU = Math.atan2(L1 * Math.sin(thetaRad), Math.max(1e-4, L4 - L1 * Math.cos(thetaRad)));
  const tfIn = L4 * Math.sin(lambdaU); // in inches before rotation sign
  return { posIn, tfIn, psi: 0, wbf: 1 };
}

/**
 * Computes full closed-loop surface kinematics over Nsteps (default 180 = every 2 deg crank angle)
 * Synchronized so index 0 is Bottom Dead Center (posFt = 0, moving into Upstroke).
 */
function computeUnitCycle({
  unit,
  strokeOverride = 0,
  rotationKey = 1,
  spm = 8,
  upstrokeTimePct = 50,
  downstrokeTimePct = 50,
  nSteps = 180,
}) {
  const uType = unit?.unitType || 1;
  const rotSign = rotationKey === -1 ? -1 : 1;
  const omega = (TWO_PI * Math.max(0.5, spm)) / 60; // rad/s
  const periodSec = 60 / Math.max(0.5, spm);
  const dTheta = TWO_PI / nSteps;
  const dt = periodSec / nSteps;

  // Hydraulic / Pneumatic Constant Velocity unit (UnitType = 6)
  if (uType === 6) {
    const strokeIn = strokeOverride > 0 ? strokeOverride : (unit.stroke || 144);
    const strokeFt = strokeIn / 12;
    const upFrac = Math.max(0.2, Math.min(0.8, (upstrokeTimePct || 50) / 100));
    const dnFrac = 1 - upFrac;
    const evalHyd = (f) => {
      let posNorm = 0;
      let velNorm = 0;
      let accNorm = 0;
      // Smooth cosine blend at reversals (8% turnaround zone)
      const ramp = 0.08;
      if (f < upFrac) {
        const s = f / upFrac;
        if (s < ramp) {
          const x = s / ramp;
          posNorm = 0.5 * ramp * (x * x) / (1 - ramp);
          velNorm = (x / (upFrac * (1 - ramp)));
          accNorm = 1 / (upFrac * upFrac * ramp * (1 - ramp));
        } else if (s > 1 - ramp) {
          const x = (1 - s) / ramp;
          posNorm = 1 - (0.5 * ramp * x * x) / (1 - ramp);
          velNorm = (x / (upFrac * (1 - ramp)));
          accNorm = -1 / (upFrac * upFrac * ramp * (1 - ramp));
        } else {
          posNorm = (s - 0.5 * ramp) / (1 - ramp);
          velNorm = 1 / (upFrac * (1 - ramp));
          accNorm = 0;
        }
      } else {
        const s = (f - upFrac) / dnFrac;
        if (s < ramp) {
          const x = s / ramp;
          posNorm = 1 - (0.5 * ramp * x * x) / (1 - ramp);
          velNorm = -(x / (dnFrac * (1 - ramp)));
          accNorm = -1 / (dnFrac * dnFrac * ramp * (1 - ramp));
        } else if (s > 1 - ramp) {
          const x = (1 - s) / ramp;
          posNorm = (0.5 * ramp * x * x) / (1 - ramp);
          velNorm = -(x / (dnFrac * (1 - ramp)));
          accNorm = 1 / (dnFrac * dnFrac * ramp * (1 - ramp));
        } else {
          posNorm = 1 - (s - 0.5 * ramp) / (1 - ramp);
          velNorm = -1 / (dnFrac * (1 - ramp));
          accNorm = 0;
        }
      }
      posNorm = Math.max(0, Math.min(1, posNorm));
      return { posNorm, velNorm, accNorm };
    };
    const fineCount = 720;
    const finePosFt = new Float64Array(fineCount);
    for (let k = 0; k < fineCount; k++) {
      finePosFt[k] = evalHyd(k / fineCount).posNorm * strokeFt;
    }
    const points = [];
    for (let i = 0; i < nSteps; i++) {
      const { posNorm, velNorm, accNorm } = evalHyd(i / nSteps);
      const posFt = posNorm * strokeFt;
      const velFtS = (velNorm * strokeFt) / periodSec;
      const accFtS2 = (accNorm * strokeFt) / (periodSec * periodSec);
      const tfIn = (velNorm * strokeIn) / TWO_PI; // effective dX(in)/dTheta
      points.push({
        idx: i,
        deg: (i * 360) / nSteps,
        thetaRad: i * dTheta,
        posFt,
        posNorm,
        velFtS,
        accFtS2,
        torqueFactorIn: tfIn,
        wbf: 1,
        beamAngleRad: 0,
        beamAccRadS2: 0,
      });
    }
    return {
      unitType: uType,
      strokeIn,
      strokeFt,
      omega,
      periodSec,
      dt,
      points,
      finePosFt,
    };
  }

  // Rotaflex Long-Stroke Belt Unit (UnitType = 4)
  if (uType === 4) {
    const Rs = (unit.sprocketRadiusFt || 1.5); // ft
    const Hvar = strokeOverride > 0 ? Math.max(4, strokeOverride / 12 - 2 * Rs) : (unit.distSprocketCentersFt || 21);
    const strokeFt = Hvar + 2 * Rs;
    const strokeIn = strokeFt * 12;
    const circ = TWO_PI * Rs;
    const totalPath = 2 * Hvar + circ; // chain loop path length for 1 cycle
    const vChain = totalPath / periodSec;
    const evalRota = (f) => {
      const sLoop = f * totalPath;
      let posFt = 0;
      let velRatio = 0; // dx/ds
      let accTerm = 0;  // v_chain^2 * d2x/ds2
      if (sLoop < 0.5 * Math.PI * Rs) {
        // Bottom arc coming into upstroke (theta from -pi/2 to 0 relative to horizontal)
        const ang = sLoop / Rs;
        posFt = Rs * (1 - Math.cos(ang));
        velRatio = Math.sin(ang);
        accTerm = (vChain * vChain / Rs) * Math.cos(ang);
      } else if (sLoop < 0.5 * Math.PI * Rs + Hvar) {
        // Vertical upstroke straight run
        posFt = Rs + (sLoop - 0.5 * Math.PI * Rs);
        velRatio = 1;
        accTerm = 0;
      } else if (sLoop < 1.5 * Math.PI * Rs + Hvar) {
        // Top semicircular reversal around top sprocket
        const ang = (sLoop - (0.5 * Math.PI * Rs + Hvar)) / Rs;
        posFt = Rs + Hvar + Rs * Math.sin(ang);
        velRatio = Math.cos(ang);
        accTerm = -(vChain * vChain / Rs) * Math.sin(ang);
      } else if (sLoop < 1.5 * Math.PI * Rs + 2 * Hvar) {
        // Vertical downstroke straight run
        posFt = Rs + Hvar - (sLoop - (1.5 * Math.PI * Rs + Hvar));
        velRatio = -1;
        accTerm = 0;
      } else {
        // Bottom arc entering BDC
        const ang = (sLoop - (1.5 * Math.PI * Rs + 2 * Hvar)) / Rs;
        posFt = Rs * (1 - Math.sin(ang));
        velRatio = -Math.cos(ang);
        accTerm = (vChain * vChain / Rs) * Math.sin(ang);
      }
      posFt = Math.max(0, Math.min(strokeFt, posFt));
      return { posFt, velRatio, accTerm };
    };
    const fineCount = 720;
    const finePosFt = new Float64Array(fineCount);
    for (let k = 0; k < fineCount; k++) {
      finePosFt[k] = evalRota(k / fineCount).posFt;
    }

    const points = [];
    for (let i = 0; i < nSteps; i++) {
      const { posFt, velRatio, accTerm } = evalRota(i / nSteps);
      // Effective torque factor at drum: dPos(in)/dTheta_drum
      const drumRsIn = Rs * 12;
      const tfIn = velRatio * drumRsIn;
      points.push({
        idx: i,
        deg: (i * 360) / nSteps,
        thetaRad: i * dTheta,
        posFt,
        posNorm: posFt / Math.max(1e-6, strokeFt),
        velFtS: velRatio * vChain,
        accFtS2: accTerm,
        torqueFactorIn: tfIn,
        wbf: 1,
        beamAngleRad: 0,
        beamAccRadS2: 0,
      });
    }
    const drumRevsPerCycle = totalPath / Math.max(1e-6, circ);
    return { unitType: uType, strokeIn, strokeFt, omega, periodSec, dt, points, finePosFt, drumRevsPerCycle };
  }

  // Beam Units (1=Conventional, 2=Mark II, 3=Air Balanced) & Strap Jack (5)
  const sampleCount = 720;
  const raw = [];
  let minPos = Infinity, maxPos = -Infinity, bdcIdx = 0;
  for (let k = 0; k < sampleCount; k++) {
    const th = (k * TWO_PI) / sampleCount;
    const res = uType === 5
      ? evaluateStrapJackAtTheta(th, unit)
      : evaluateFourBarAtTheta(th, unit, rotSign);
    raw.push({ th, ...res });
    if (res.posIn < minPos) {
      minPos = res.posIn;
      bdcIdx = k;
    }
    if (res.posIn > maxPos) maxPos = res.posIn;
  }

  const rawStrokeIn = Math.max(1e-4, maxPos - minPos);
  const targetStrokeIn = strokeOverride > 0 ? strokeOverride : (unit.stroke || rawStrokeIn);
  const scale = targetStrokeIn / rawStrokeIn;

  // Resample starting from BDC going forward into Upstroke
  // Check direction immediately after bdcIdx; if pos decreases, traverse reverse or re-orient
  const nextRaw = raw[(bdcIdx + 1) % sampleCount];
  const prevRaw = raw[(bdcIdx - 1 + sampleCount) % sampleCount];
  // Force index 0 = BDC, index 1..nSteps/2 roughly = upstroke
  const dirStep = nextRaw.posIn >= prevRaw.posIn ? 1 : 1; // standard forward crank sweep

  const points = [];
  const stride = sampleCount / nSteps;
  for (let i = 0; i < nSteps; i++) {
    const kRaw = (bdcIdx + Math.round(i * stride * dirStep) + sampleCount) % sampleCount;
    const kPrev = (kRaw - 1 + sampleCount) % sampleCount;
    const kNext = (kRaw + 1) % sampleCount;
    const dThFine = (2 * TWO_PI) / sampleCount;

    const p0 = (raw[kRaw].posIn - minPos) * scale;
    const dPos_dTh_in = ((raw[kNext].posIn - raw[kPrev].posIn) * scale) / dThFine;
    const d2Pos_dTh2_in = ((raw[kNext].posIn - 2 * raw[kRaw].posIn + raw[kPrev].posIn) * scale) / Math.pow(TWO_PI / sampleCount, 2);
    const d2Psi_dTh2 = (raw[kNext].psi - 2 * raw[kRaw].psi + raw[kPrev].psi) / Math.pow(TWO_PI / sampleCount, 2);

    const posFt = p0 / 12;
    const velFtS = (dPos_dTh_in * omega) / 12;
    const accFtS2 = (d2Pos_dTh2_in * omega * omega) / 12;

    points.push({
      idx: i,
      deg: (i * 360) / nSteps,
      thetaRad: (i * TWO_PI) / nSteps,
      rawThetaRad: raw[kRaw].th,
      posFt,
      posNorm: p0 / Math.max(1e-6, targetStrokeIn),
      velFtS,
      accFtS2,
      torqueFactorIn: uType === 5 ? (Math.sign(dPos_dTh_in) * Math.abs(raw[kRaw].tfIn) * scale) : dPos_dTh_in,
      wbf: raw[kRaw].wbf,
      beamAngleRad: raw[kRaw].psi,
      beamAccRadS2: d2Psi_dTh2 * omega * omega,
    });
  }

  // Preserve the full 720-point linkage position table (BDC at index 0) for smooth wave excitation
  const finePosFt = new Float64Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const kRaw = (bdcIdx + i * dirStep + sampleCount) % sampleCount;
    finePosFt[i] = ((raw[kRaw].posIn - minPos) * scale) / 12;
  }

  return {
    unitType: uType,
    rotationKey: rotSign,
    spm: Math.max(0.5, spm),
    strokeIn: targetStrokeIn,
    strokeFt: targetStrokeIn / 12,
    omega,
    periodSec,
    dt,
    points,
    finePosFt,
  };
}

/**
 * Computes Net Reducer Torque, Permissible Load Diagram, Effective CBal, CLF & Speed Variation
 * Aligned with GRoD_V02 trusted worker.js Torque, Permissible Load, CLF & Unit Loading equations
 */
function evaluateReducerTorque({
  unit,
  cycle,
  surfLoads, // array matching cycle.points.length (lbf)
  cbalOption = 0, // 0 = auto balance, 1 = use actualCBal
  actualCBal = 0, // in-lbs (or air pressure / weight box override)
  existingUnbalance = null,
  phaseAngleDeg = null,
  airPmax = null,
  airPmin = null,
  crankSpeedsSPM = null,
  slowSpeedInertiaSlugFt2 = 0,
  spm = null,
}) {
  const pts = cycle.points;
  const N = pts.length;
  const uType = unit?.unitType || 1;
  const SU = existingUnbalance !== null && existingUnbalance !== undefined ? existingUnbalance : (unit.SU || 0);
  const beamW = unit.beamWeight || 0;
  const phaseRad = ((phaseAngleDeg !== null && phaseAngleDeg !== undefined) ? phaseAngleDeg : (unit.phaseAngleDeg || 0)) * DEG2RAD;
  const L5_ft = Math.max(1, (unit.A || 155) / 12);
  const IartSlugFt2 = (unit.artInertia || 0) / 32.174;
  const IslowSlugFt2 = slowSpeedInertiaSlugFt2 > 0
    ? slowSpeedInertiaSlugFt2
    : ((unit.crankInertia || 4000) + (unit.slowSpeedInertia || 800)) / 32.174;
  const gbRating = (unit.reducerRating || 640) * 1000; // in-lbs
  const structLoad = unit.structureRating || 30500; // lbs
  const B_unbal = SU;
  const rotation = cycle.rotationKey === -1 ? -1 : 1;
  const spmVal = Math.max(0.5, spm || cycle.spm || 8);
  const phiK = Math.asin(Math.max(-1, Math.min(1, (unit.I || 0) / Math.max(1e-4, unit.K || 1))));

  const getCrankSin = (i) => {
    const p = pts[i];
    if (uType === 1) {
      const crankCW = Math.PI + phiK + rotation * (p.rawThetaRad || 0) + phaseRad;
      return rotation * Math.sin(crankCW);
    }
    return Math.sin(p.thetaRad + phaseRad);
  };

  // Base Rod Load Torque + Articulating Inertia Torque (T_rod + T_art)
  const rodTorqueArr = new Array(N);
  const artTorqueArr = new Array(N);
  const rotTorqueArr = new Array(N);

  for (let i = 0; i < N; i++) {
    const p = pts[i];
    const W1 = surfLoads[i] ?? 0;
    rodTorqueArr[i] = (W1 - B_unbal - beamW * p.wbf) * p.torqueFactorIn;
    artTorqueArr[i] = uType <= 3 ? (p.torqueFactorIn * IartSlugFt2 * p.beamAccRadS2) / (L5_ft * L5_ft) : 0;

    let d2Theta = 0;
    if (crankSpeedsSPM && crankSpeedsSPM.length === N) {
      const iPrev = (i - 1 + N) % N;
      const iNext = (i + 1) % N;
      const wPrev = (crankSpeedsSPM[iPrev] * TWO_PI) / 60;
      const wNext = (crankSpeedsSPM[iNext] * TWO_PI) / 60;
      d2Theta = (wNext - wPrev) / (2 * cycle.dt);
    }
    rotTorqueArr[i] = 12 * IslowSlugFt2 * d2Theta;
  }

  // Analytical Seed + XDIAG Torquebal::Balance(1) Golden-Section Peak-Torque Optimizer
  let M_seed = 0;
  if (uType === 3 || uType === 4 || uType === 6) {
    const loadMean = surfLoads.reduce((a, b) => a + b, 0) / Math.max(1, N);
    M_seed = uType === 4 ? Math.max(1000, loadMean - B_unbal) : Math.max(1000, loadMean);
  } else {
    let peakIdx = 0;
    let minIdx = 0;
    for (let i = 1; i < N; i++) {
      if ((surfLoads[i] ?? 0) > (surfLoads[peakIdx] ?? 0)) peakIdx = i;
      if ((surfLoads[i] ?? 0) < (surfLoads[minIdx] ?? 0)) minIdx = i;
    }
    const sinDiff = getCrankSin(peakIdx) - getCrankSin(minIdx);
    const numOpt = pts[peakIdx].torqueFactorIn * ((surfLoads[peakIdx] ?? 0) - B_unbal) - pts[minIdx].torqueFactorIn * ((surfLoads[minIdx] ?? 0) - B_unbal);
    M_seed = Math.abs(sinDiff) > 1e-10 ? Math.abs(numOpt / sinDiff) : 250000;
  }

  // CBal Torque profile (depending on unitType) returning positive assisting cbal magnitude (-cbeExistTorque)
  const computeSpecialCBalAt = (cbalVal, i) => {
    const p = pts[i];
    if (uType === 3) {
      // Adiabatic air-balanced cylinder compression (GSRoD §2.3: gamma = 1.33, Patm = 14.696 psia)
      const Patm = 14.696;
      const area = unit.airAreaIn2 || 78.54;
      const sAir = unit.airUnbalanceM || 450;
      const pMax = airPmax > 0 ? airPmax : (cbalOption === 0 || (!airPmax && cbalVal > 0) ? Math.max(40, (cbalVal + sAir) / area) : (unit.pAirMax || 230));
      const pMin = airPmin > 0 ? airPmin : Math.max(25, pMax * 0.58);
      const volRatioEnd = Math.pow(Math.max(1.05, (pMax + Patm) / Math.max(20, pMin + Patm)), 1 / 1.33);
      const pAir = (pMax + Patm) / Math.pow(1 + (volRatioEnd - 1) * p.posNorm, 1.33) - Patm;
      if (cbalOption === 0 || (airPmax <= 0 && (!cbalVal || cbalVal <= 0))) {
        const fAir = cbalVal * ((pAir + Patm) / Math.max(25, 0.5 * (pMax + pMin) + Patm));
        return fAir * p.torqueFactorIn;
      }
      const fAir = area * pAir - sAir;
      return fAir * p.torqueFactorIn;
    }
    if (uType === 4) {
      const wBox = cbalVal > 0 ? cbalVal : (unit.weightBoxWeight || 18000);
      return p.torqueFactorIn * wBox * (1 - p.accFtS2 / 32.174);
    }
    if (uType === 6) {
      return cbalVal > 0 ? cbalVal * Math.sign(p.torqueFactorIn) : 0;
    }
    return 0;
  };

  // Evaluate full-cycle peak torque & RMS energy for a candidate CBal magnitude
  const evalPeakTorque = (cbalMag) => {
    let pk = 0;
    for (let i = 0; i < N; i++) {
      const baseTq = rodTorqueArr[i] + artTorqueArr[i] + rotTorqueArr[i];
      const cwtT = (uType === 3 || uType === 4 || uType === 6)
        ? -computeSpecialCBalAt(cbalMag, i)
        : (-Math.abs(cbalMag) * getCrankSin(i));
      const absT = Math.abs(baseTq + cwtT);
      if (absT > pk) pk = absT;
    }
    return pk;
  };

  // Golden Section Search (XDIAG Torquebal::Balance(1), lambda = 0.38196601125) for exact Minimum Peak Torque
  let M_optMag = Math.max(100, M_seed);
  if (M_seed > 10) {
    let lo = (uType === 4 || uType === 6) ? 500 : Math.max(1000, 0.15 * M_seed);
    let hi = (uType === 4 || uType === 6) ? 100000 : Math.max(lo * 3, 2.5 * M_seed);
    const phi = 0.38196601125;
    let x1 = lo + phi * (hi - lo);
    let x2 = hi - phi * (hi - lo);
    let f1 = evalPeakTorque(x1);
    let f2 = evalPeakTorque(x2);
    for (let it = 0; it < 24; it++) {
      if (f1 < f2) {
        hi = x2; x2 = x1; f2 = f1;
        x1 = lo + phi * (hi - lo);
        f1 = evalPeakTorque(x1);
      } else {
        lo = x1; x1 = x2; f1 = f2;
        x2 = hi - phi * (hi - lo);
        f2 = evalPeakTorque(x2);
      }
    }
    M_optMag = 0.5 * (lo + hi);
  }
  const M_optimized = -Math.abs(M_optMag);

  // GSRoD Minimum-Energy Counterbalance Optimizer (TEImpred.calc_cwt_min_ener / Torquebal::Balance(0))
  // Minimizes cycle RMS normalized NEMA-D motor current with regenerating efficiency inversion
  const evalMinEnergyObj = (cbalMag) => {
    const motA = 0.53977238190458;
    const motB = 0.023247167337514;
    const motC = 0.39841952575377;
    const effPu = 0.96, effDrive = 0.90;
    const tScale = Math.max(1000, gbRating * 0.45);
    let sumI2 = 0;
    let pkT = 0;
    for (let i = 0; i < N; i++) {
      const baseTq = rodTorqueArr[i] + artTorqueArr[i] + rotTorqueArr[i];
      const tpr = rodTorqueArr[i];
      const effPuFunc = tpr < 0 ? (1 / effPu) : effPu;
      const cwtT = (uType === 3 || uType === 4 || uType === 6)
        ? -computeSpecialCBalAt(cbalMag, i)
        : (-Math.abs(cbalMag) * getCrankSin(i));
      const tRaw = (tpr / effPuFunc) + (artTorqueArr[i] + rotTorqueArr[i]) + cwtT;
      const effDrvFunc = tRaw < 0 ? (1 / effDrive) : effDrive;
      const tMotNorm = (tRaw / effDrvFunc) / tScale;
      const iNorm = motA * tMotNorm * tMotNorm + motB * tMotNorm + motC;
      sumI2 += iNorm * iNorm;
      const tNetAbs = Math.abs(baseTq + cwtT);
      if (tNetAbs > pkT) pkT = tNetAbs;
    }
    return { rmsI: Math.sqrt(sumI2 / Math.max(1, N)), peakTorque: pkT };
  };

  let M_minEnergyMag = Math.abs(M_optimized);
  let minEnergyPeakTorque = 0;
  if (Math.abs(M_optimized) > 10) {
    let lo = 0.25 * Math.abs(M_optimized);
    let hi = 1.75 * Math.abs(M_optimized);
    const phi = 0.38196601125;
    let x1 = lo + phi * (hi - lo);
    let x2 = hi - phi * (hi - lo);
    let f1 = evalMinEnergyObj(x1).rmsI;
    let f2 = evalMinEnergyObj(x2).rmsI;
    for (let it = 0; it < 22; it++) {
      if (f1 < f2) {
        hi = x2; x2 = x1; f2 = f1;
        x1 = lo + phi * (hi - lo);
        f1 = evalMinEnergyObj(x1).rmsI;
      } else {
        lo = x1; x1 = x2; f1 = f2;
        x2 = hi - phi * (hi - lo);
        f2 = evalMinEnergyObj(x2).rmsI;
      }
    }
    M_minEnergyMag = 0.5 * (lo + hi);
    minEnergyPeakTorque = evalMinEnergyObj(M_minEnergyMag).peakTorque;
  }

  let effCBal = actualCBal || 0;
  if (cbalOption === 2 && M_minEnergyMag > 0) {
    effCBal = M_minEnergyMag;
  } else if (cbalOption === 0 || effCBal <= 0) {
    effCBal = Math.abs(M_optimized);
  }
  const M_existing = -Math.abs(effCBal);

  const netTorqueArr = new Array(N);
  const cbalTorqueArr = new Array(N);
  const optTorqueArr = new Array(N);
  const permLoadUpArr = new Array(N);
  const permLoadDnArr = new Array(N);

  let peakPos = -Infinity, peakNeg = Infinity, sumR = 0, sumSq = 0;
  let peakUp = 0, peakDn = 0, peakOptTorque = 0;

  for (let i = 0; i < N; i++) {
    const p = pts[i];
    let cbeExistTorque;
    let cbeOptTorque;
    if (uType === 3 || uType === 4 || uType === 6) {
      cbeExistTorque = -computeSpecialCBalAt(effCBal, i);
      cbeOptTorque = -computeSpecialCBalAt(Math.abs(M_optimized), i);
    } else {
      const sinB = getCrankSin(i);
      cbeExistTorque = M_existing * sinB;
      cbeOptTorque = M_optimized * sinB;
    }

    const baseTq = rodTorqueArr[i] + artTorqueArr[i] + rotTorqueArr[i];
    const Tnet = baseTq + cbeExistTorque;
    const Topt = baseTq + cbeOptTorque;

    cbalTorqueArr[i] = -cbeExistTorque;
    netTorqueArr[i] = Tnet;
    optTorqueArr[i] = Topt;

    if (Tnet > peakPos) peakPos = Tnet;
    if (Tnet < peakNeg) peakNeg = Tnet;
    if (Math.abs(Topt) > peakOptTorque) peakOptTorque = Math.abs(Topt);
    sumR += Tnet;
    sumSq += Tnet * Tnet;

    if (p.torqueFactorIn >= 0) peakUp = Math.max(peakUp, Tnet);
    else peakDn = Math.max(peakDn, Tnet);

    // Permissible Load per Crank Angle (capped at structLoad)
    if (Math.abs(p.torqueFactorIn) > 3.0) {
      const calcPerm = (gbRating - cbeExistTorque - artTorqueArr[i] - rotTorqueArr[i]) / p.torqueFactorIn + B_unbal + beamW * p.wbf;
      const permClamped = calcPerm < structLoad ? calcPerm : structLoad;
      permLoadUpArr[i] = p.torqueFactorIn > 0 ? permClamped : null;
      permLoadDnArr[i] = p.torqueFactorIn < 0 ? permClamped : null;
    } else {
      permLoadUpArr[i] = null;
      permLoadDnArr[i] = null;
    }
  }

  const peakTorque = Math.max(Math.abs(peakPos), Math.abs(peakNeg));
  const rmsTorque = Math.sqrt(sumSq / N);
  const clf = Math.abs(sumR) < 1e-10 ? 0 : Math.abs((rmsTorque / sumR) * N);
  const drumRevsPerCycle = uType === 4 ? (cycle.drumRevsPerCycle || 1) : 1;
  const dThetaCycle = (TWO_PI * drumRevsPerCycle) / Math.max(1, N);
  let totalWork = 0;
  for (let i = 0; i < N; i++) {
    totalWork += 0.5 * (netTorqueArr[i] + netTorqueArr[(i + 1) % N]) * dThetaCycle;
  }
  const prWorkFtLbf = Math.abs(totalWork) / 12;
  const prPowerHp = (prWorkFtLbf * spmVal) / 33000;
  const motorPowerHp = (clf * prPowerHp) / (0.9 * 0.9);
  const gbLoading = peakTorque / Math.max(1, gbRating);
  const gbLoadingOpt = peakOptTorque / Math.max(1, gbRating);

  const maxAbsTF = pts.reduce((m, p) => Math.max(m, Math.abs(p.torqueFactorIn)), 1);
  const peakCbalTorque = cbalTorqueArr.reduce((m, t) => Math.max(m, Math.abs(t)), 0);
  const cbeLbs = peakCbalTorque / maxAbsTF;

  // XDIAG CBE90 at 90 deg crank angle (theta_90 = pi/2 - phaseRad or 3pi/2 - phaseRad for Conv CCW)
  const theta90Target = (uType === 1 && rotation === -1) ? (1.5 * Math.PI - phaseRad) : (0.5 * Math.PI - phaseRad);
  let i90 = 0, bestDiff90 = Infinity;
  for (let i = 0; i < N; i++) {
    const th = pts[i].thetaRad ?? (pts[i].deg * DEG2RAD);
    const diff = Math.abs(Math.atan2(Math.sin(th - theta90Target), Math.cos(th - theta90Target)));
    if (diff < bestDiff90) { bestDiff90 = diff; i90 = i; }
  }
  const tf90Abs = Math.max(1, Math.abs(pts[i90]?.torqueFactorIn || maxAbsTF));
  const cbe90ExistLb = (uType === 3 || uType === 4 || uType === 6) ? cbeLbs : (Math.abs(effCBal) / tf90Abs + B_unbal);
  const cbe90BalLb = (uType === 3 || uType === 4 || uType === 6) ? (Math.abs(M_optimized) / maxAbsTF) : (Math.abs(M_optimized) / tf90Abs + B_unbal);

  // XDIAG Tiered Balance / Gearbox / Structure Assessments (§4.3)
  const balImbalanceRatio = Math.abs(M_optimized) > 10 ? Math.abs(effCBal - Math.abs(M_optimized)) / Math.abs(M_optimized) : 0;
  const balDiffRatio = Math.abs(peakUp - peakDn) / Math.max(1, peakUp, peakDn);
  const xdiagBalanceTier = balImbalanceRatio <= 0.02
    ? 'In Good Balance'
    : (balImbalanceRatio <= 0.06
      ? 'Slightly Out of Balance'
      : (balImbalanceRatio <= 0.20 ? 'Out of Balance' : 'Severely Out of Balance'));
  const xdiagGearboxTier = gbLoading > 1.05
    ? 'Gearbox Overloaded (>105%)'
    : (gbLoading > 1.00 ? 'Gearbox Slightly Overloaded (100–105%)' : 'Gearbox Not Overloaded');
  const peakSurfLoadLb = surfLoads.reduce((m, w) => Math.max(m, w || 0), 0);
  const structLoadRatio = peakSurfLoadLb / Math.max(1000, structLoad);
  const xdiagStructureTier = structLoadRatio >= 1.005
    ? `Structure ${(structLoadRatio * 100 - 100).toFixed(1)}% Overloaded`
    : (structLoadRatio > 0.90 ? `Structure ${(structLoadRatio * 100).toFixed(1)}% Loaded` : 'Structure Not Overloaded');

  const balanceStatus = balDiffRatio <= 0.15
    ? 'IN BALANCE'
    : (peakUp > peakDn ? 'OUT OF BALANCE (Well Heavy)' : 'OUT OF BALANCE (Crank Heavy)');

  return {
    effectiveCBalM: effCBal,
    effectiveCBalK: effCBal / 1000,
    optimizedCBalM: Math.abs(M_optimized),
    minEnergyCBalM: M_minEnergyMag,
    minEnergyCBalK: M_minEnergyMag / 1000,
    minEnergyPeakTorqueM: minEnergyPeakTorque / 1000,
    cbeLbs,
    cbe90ExistLb,
    cbe90BalLb,
    balanceImbalancePct: balImbalanceRatio * 100,
    xdiagBalanceTier,
    xdiagGearboxTier,
    xdiagStructureTier,
    balanceStatus,
    peakTorqueInLbf: peakTorque,
    peakTorqueMInLbf: peakTorque / 1000,
    minTorqueM: peakNeg / 1000,
    peakPosTorqueM: peakPos / 1000,
    peakNegTorqueM: peakNeg / 1000,
    peakUpstrokeM: peakUp / 1000,
    peakDownstrokeM: peakDn / 1000,
    gbLoading,
    reducerLoadingPct: gbLoading * 100,
    gbLoadingOpt,
    gbLoadingOptPct: gbLoadingOpt * 100,
    rmsTorqueM: rmsTorque / 1000,
    clf,
    prWorkFtLbf,
    prPowerHp,
    motorPowerHp,
    series: pts.map((p, i) => ({
      deg: p.deg,
      posIn: p.posFt * 12,
      posNorm: p.posNorm,
      torqueFactorIn: p.torqueFactorIn,
      rodTorqueM: rodTorqueArr[i] / 1000,
      cbalTorqueM: cbalTorqueArr[i] / 1000,
      netTorqueM: netTorqueArr[i] / 1000,
      permLoadUp: permLoadUpArr[i],
      permLoadDn: permLoadDnArr[i],
      surfLoad: surfLoads[i],
    })),
  };
}

/**
 * 4-Crank Counterweight Moment Optimizer from GRoD.CbalCalc
 * Computes existing moment and optimal Master/Auxiliary weight position along the crank arm.
 */
function balanceCounterweights({
  crankMomentM = 95, // bare crank moment M in-lbf
  crankLengthIn = 84, // distance from center to end of crank
  masterWeightLb = 2500, // per crank arm
  auxWeightLb = 850,     // per crank arm
  numMasterPerCrank = 2, // 4 cranks total -> total master = 2*numMasterPerCrank * masterWeightLb (standard 2-crank unit = 2 pairs)
  numAuxPerCrank = 1,
  masterCgFromPinIn = 22,
  auxCgFromPinIn = 14,
  crankPositions = [30, 30, 30, 30], // current X distance from crank end (0 = max moment at tip, higher = inward)
  targetMomentM = 650, // target M in-lbf
}) {
  const crankM = crankMomentM * 1000;
  // Total moment per GRoD CbalCalc::CalculateTotalExistingMoment:
  // M = M_crank + sum_{k=1..4}( W_m*(D_cg_m - x_k) + W_a*(D_cg_a - x_k) )
  let existingM = crankM;
  const maxCG = crankLengthIn - masterCgFromPinIn;
  const minCG = 0;

  let minMoment = crankM;
  let maxMoment = crankM;

  for (let k = 0; k < 4; k++) {
    const xk = Math.max(0, Math.min(crankLengthIn - 10, crankPositions[k] ?? 30));
    const armMaster = Math.max(0, crankLengthIn - masterCgFromPinIn - xk);
    const armAux = Math.max(0, crankLengthIn - auxCgFromPinIn - xk);
    existingM += (masterWeightLb * (numMasterPerCrank / 2)) * armMaster + (auxWeightLb * numAuxPerCrank) * armAux;

    minMoment += (masterWeightLb * (numMasterPerCrank / 2)) * minCG;
    maxMoment += (masterWeightLb * (numMasterPerCrank / 2)) * (crankLengthIn - masterCgFromPinIn) +
                 (auxWeightLb * numAuxPerCrank) * (crankLengthIn - auxCgFromPinIn);
  }

  // Solve uniform optimal x_opt from end of crank to hit targetMomentM * 1000
  const targetRaw = targetMomentM * 1000;
  const clampedTarget = Math.max(minMoment, Math.min(maxMoment, targetRaw));
  const mPerInchPerCrank = (masterWeightLb * (numMasterPerCrank / 2)) + (auxWeightLb * numAuxPerCrank);
  const fullMomentAtX0 = crankM + 4 * ((masterWeightLb * (numMasterPerCrank / 2)) * (crankLengthIn - masterCgFromPinIn) + (auxWeightLb * numAuxPerCrank) * (crankLengthIn - auxCgFromPinIn));
  const xOpt = mPerInchPerCrank > 0 ? Math.max(0, (fullMomentAtX0 - clampedTarget) / (4 * mPerInchPerCrank)) : 0;

  return {
    existingMomentM: existingM / 1000,
    minMomentM: minMoment / 1000,
    maxMomentM: maxMoment / 1000,
    targetMomentM,
    feasible: targetRaw >= minMoment && targetRaw <= maxMoment,
    recommendedPosFromEndIn: Math.round(xOpt * 100) / 100,
    recommendedPosFromShaftIn: Math.round((crankLengthIn - masterCgFromPinIn - xOpt) * 100) / 100,
  };
}

/**
 * Computes exact 4-bar or Strap Jack geometric stroke length (inches) from (A, C, P, K, R).
 */
function computeFourBarStrokeIn(geom) {
  const uType = geom?.unitType || 1;
  if (uType === 5) return 2 * (geom.R || 54);
  if (uType === 4) return ((geom.distSprocketCentersFt || 21) + 2 * (geom.sprocketRadiusFt || 1.5)) * 12;
  if (uType === 6) return geom.stroke || 180;
  let minP = Infinity, maxP = -Infinity;
  for (let k = 0; k < 360; k++) {
    const res = evaluateFourBarAtTheta((k * TWO_PI) / 360, geom, 1);
    if (res.posIn < minP) minP = res.posIn;
    if (res.posIn > maxP) maxP = res.posIn;
  }
  return Math.max(10, maxP - minP);
}

/**
 * GSRoD Rotating Inertia Estimator (MImpred.EstimateRotatingInertia from GSROD_FORMULAS.md §5.2)
 * Returns estimated crank rotating inertia in lb-in^2 rounded to 10,000.
 */
function estimateRotatingInertiaGSRoD({ unitType = 1, strokeIn = 144, drumRadiusIn = 18, buoyantRodWeightLb = 8000, fluidLoadLb = 4000 }) {
  const isLong = unitType === 4 || unitType === 6; // Rotaflex / Hydraulic
  const iBase = isLong
    ? 0.5 * drumRadiusIn * (2 * buoyantRodWeightLb + fluidLoadLb)
    : 0.5 * strokeIn * (0.5 * fluidLoadLb + buoyantRodWeightLb);
  const fUnit = unitType === 2 ? 0.75 : (unitType === 3 || isLong ? 1.0 : 1.25);
  return Math.round((fUnit * iBase) / 10000) * 10000;
}

  Object.assign(GRoD, { evaluateFourBarAtTheta, evaluateStrapJackAtTheta, computeFourBarStrokeIn, computeUnitCycle, evaluateReducerTorque, balanceCounterweights, estimateRotatingInertiaGSRoD });
})(window.GRoD = window.GRoD || {});
