(function (GRoD) {
  "use strict";
  const { API_TABLES, API_ROD_CODES, findRodGrade, defaultWeightPerFt, PUMPING_UNITS, TUBING_CATALOG } = GRoD;
/**
 * GRoD Rod Fatigue Loading (Steel Goodman / Norris 97 / Exceed / John Crane / Tenaris / Electra + Fiberglass),
 * Empirical Taper Stress Equalizer, Natural Frequency (Fc), and Full API RP 11L Design & Unit Optimizer.
 */




/**
 * Exact Effective Rod Area (PumpCard.EffRodArea from GSROD_FORMULAS.md §4.1)
 */
function effectiveRodArea(diameter, grade) {
  const gid = grade?.gsrodId || grade?.id || 0;
  if (gid === 16399 || (grade?.name || '').toLowerCase().includes('sigma')) {
    return 0.618;
  }
  if (gid === 4161 || (grade?.name || '').toLowerCase().includes('hollorod')) {
    return 0.7853982 * 1.322 * 1.322;
  }
  if (grade?.isSteel !== false && (grade?.isSinkerBar || diameter > 1.24)) {
    if (diameter > 1.374) return 0.7853982 * 1.0 * 1.0;
    if (diameter > 1.25) return 0.7853982 * 0.875 * 0.875;
  }
  return 0.7853982 * diameter * diameter;
}

// SROD calculates steel taper stress with the nominal rod body area. Keep the
// GSRoD effective area for API frequency calculations and non-steel grades.
function rodStressArea(diameter, grade) {
  if (grade?.isSteel !== false) return 0.7853982 * diameter * diameter;
  return effectiveRodArea(diameter, grade);
}

/**
 * Exact Steel, Fiberglass & Carbon-Fiber Allowable Stress & Rod Loading (%)
 * Implements all 26 Theta GSRoD StressMethod rules (0..25, 100) + legacy GRoD grade rules.
 */
function evaluateRodTaperLoading({
  rodTypeId = 3,
  diameter = 0.875,
  mts = 115000,
  maxLoad = 12000,
  minLoad = 4000,
  serviceFactor = 0.9,
  applyDerating = false,
  customA = 0.25,
  customB = 0.5625,
}) {
  const grade = findRodGrade(rodTypeId);
  const nomArea = 0.7853982 * diameter * diameter;
  const area = rodStressArea(diameter, grade);
  const smax = maxLoad / Math.max(1e-4, area);
  const smin = minLoad / Math.max(1e-4, area);
  const effectiveMTS = mts > 0 ? mts : (grade.mts || 115000);
  const sf = Math.max(0.3, Math.min(1.2, serviceFactor || 0.9));
  const sm = grade.stressMethodId;

  let sAllow = null;
  let directLoadingPct = null;

  if (sm !== undefined && sm !== null) {
    switch (Number(sm)) {
      case 0: // STRESS_API
        sAllow = (0.25 * effectiveMTS + 0.5625 * smin) * sf;
        break;
      case 1: // STRESS_HIGH_STRENGTH (T/2.8)
        sAllow = (effectiveMTS / 2.8 + 0.375 * smin) * sf;
        break;
      case 2: // STRESS_COROD_ENDURA (T/3)
        sAllow = (effectiveMTS / 3.0 + 0.5625 * smin) * sf;
        break;
      case 3: // STRESS_ELECTRA
        sAllow = (55000 + 0.2143 * smin) * sf;
        break;
      case 4: // STRESS_MGS direct
        directLoadingPct = (100 * (smax - 0.5625 * smin)) / Math.max(500, (0.25 * effectiveMTS) * sf);
        sAllow = (0.25 * effectiveMTS) * sf + 0.5625 * smin;
        break;
      case 5: { // STRESS_FIBERFLEX (7th-deg Poly)
        const x = smin / 5000;
        const raw = 13756.4 + 9816.09 * x + 8892.61 * x ** 2 - 11380.1 * x ** 3
          + 4828.34 * x ** 4 - 993.188 * x ** 5 + 100.304 * x ** 6 - 3.98389 * x ** 7;
        sAllow = Math.max(5000, raw);
        break;
      }
      case 6: { // STRESS_NORRISFG (Cubic Poly)
        const x = Math.max(0.3, smin / 5428.6);
        sAllow = 19268 + 6152 * x - 964.2 * x ** 2 + 67.5 * x ** 3;
        break;
      }
      case 7: { // STRESS_DURAROD (Diameter Piecewise)
        const base = diameter < 0.8125 ? (0.7 * smin + 17778)
          : (diameter <= 1.125 ? (0.7 * smin + 20000) : (0.625 * smin + 19400));
        sAllow = Math.min(30000, base);
        break;
      }
      case 8: // STRESS_RibbonRod
        sAllow = 58000;
        directLoadingPct = (100 * smax) / 58000;
        break;
      case 9: // STRESS_FIBEROD (2-seg Linear)
        sAllow = smin <= 5000 ? (smin + 22500) : (0.25 * smin + 26250);
        break;
      case 10: // STRESS_Tenaris
        sAllow = 50000 * sf;
        directLoadingPct = (100 * smax) / Math.max(500, sAllow);
        break;
      case 11: // STRESS_FIBEROD_CCR
        sAllow = 12500 + 0.5 * smin;
        break;
      case 12: // STRESS_TENARIS_PC
        sAllow = (effectiveMTS / 2.3 + 0.375 * smin) * sf;
        break;
      case 13: // STRESS_FlexRod (4-seg Linear)
        if (smin <= 5000) sAllow = 2.2 * smin + 14000;
        else if (smin <= 7000) sAllow = 1.25 * smin + 18750;
        else if (smin <= 12000) sAllow = 0.5 * smin + 24000;
        else sAllow = 0.21739 * smin + 27391.3;
        break;
      case 14: // STRESS_FinalRod (Superod)
        sAllow = 0.3125 * smin + 27500;
        break;
      case 15: // STRESS_Fiberco (3-seg Linear)
        if (smin <= 5000) sAllow = 2.1875 * smin + 14062.5;
        else if (smin < 10000) sAllow = 0.9332 * smin + 20334;
        else sAllow = 0.21336 * smin + 27532.4;
        break;
      case 16: // STRESS_TENARIS_BRKD
        sAllow = (effectiveMTS / 2.116 + 0.375 * smin) * sf;
        break;
      case 17: // Stress_VectorRod
        sAllow = 144962;
        directLoadingPct = (100 * smax) / 144962;
        break;
      case 18: // Stress_Exceed
        sAllow = (effectiveMTS / 2.61 + 0.218 * smin) * sf;
        break;
      case 19: // Stress_Megalex
        sAllow = 0.148 * smin + 119898;
        break;
      case 20: // Stress_JCFSR200
        sAllow = 0.35 * smin + 32500;
        break;
      case 21: // STRESS_AlphaRod_CS
        sAllow = (effectiveMTS / 2.576 + 0.375 * smin) * sf;
        break;
      case 22: // STRESS_AlphaRod_BLUE
        sAllow = (effectiveMTS / 2.208 + 0.375 * smin) * sf;
        break;
      case 23: // STRESS_AlphaRod_HS
        sAllow = (effectiveMTS / 2.7095 + 0.375 * smin) * sf;
        break;
      case 24: // STRESS_Hollorod
        sAllow = (effectiveMTS / 4.89 + 0.375 * smin) * sf;
        break;
      case 25: // STRESS_Sigma
        sAllow = (0.26 * effectiveMTS + 0.35 * smin) * sf;
        break;
      case 100: // Custom Straight Line
        sAllow = (customA * effectiveMTS + customB * smin) * sf;
        break;
      default:
        break;
    }
  }

  // Legacy GRoD rule overrides (if stressMethodId was custom or legacy)
  if (sAllow === null) {
    if (!grade.isSteel) {
      const sMinClip = Math.max(-2000, Math.min(35000, smin));
      sAllow = (20500 + 0.66 * sMinClip) * Math.min(1, Math.max(0.5, sf));
    } else if (grade.rule === 'john_crane') {
      sAllow = (0.32 * effectiveMTS + 0.42 * smin) * sf;
    } else if (grade.rule === 'exceed_ed') {
      sAllow = (effectiveMTS / 3.22 + 0.200 * smin) * sf;
    } else {
      sAllow = (0.25 * effectiveMTS + 0.5625 * smin) * sf;
    }
  }

  let loadingPct = directLoadingPct !== null
    ? directLoadingPct
    : (100 * (smax - smin)) / Math.max(500, sAllow - smin);

  if (applyDerating && grade.isSteel && diameter > 1.0) {
    const derate = 1 + 0.04 * ((diameter - 1.0) / 0.125);
    loadingPct *= derate;
  }

  return {
    area: nomArea,
    effArea: area,
    smax,
    smin,
    sAllow,
    loadingPct: Math.max(0, loadingPct),
    rule: grade.name,
    stressMethodId: sm,
  };
}

/**
 * Multi-Service Factor Matrix (1.0, 0.9, 0.8, 0.7, 0.6, 0.5) comparing API Class C/K, API Class D, and NORRIS 97
 * Matching GRoD PDF Report "ROD LOADING AS % OF RATING".
 */
function computeRodServiceFactorMatrix(maxLoad, minLoad, diameter) {
  const sfs = [1.0, 0.9, 0.8, 0.7, 0.6, 0.5];
  return sfs.map((sf) => ({
    sf,
    pctCK: Math.round(evaluateRodTaperLoading({ rodTypeId: 2, diameter, mts: 90000, maxLoad, minLoad, serviceFactor: sf }).loadingPct),
    pctD: Math.round(evaluateRodTaperLoading({ rodTypeId: 3, diameter, mts: 115000, maxLoad, minLoad, serviceFactor: sf }).loadingPct),
    pctN97: Math.round(evaluateRodTaperLoading({ rodTypeId: 7, diameter, mts: 140000, maxLoad, minLoad, serviceFactor: sf }).loadingPct),
  }));
}

/**
 * Evaluates all tapers in a wave run and adds fatigue loading %, stress, and multi-SF comparison matrix.
 */
function evaluateRodStringLoading({ taperLoads, serviceFactor = 0.9, applyDerating = false }) {
  const details = taperLoads.map((tl) => {
    const trueMaxLoad = tl.trueMaxLoad ?? tl.maxLoad;
    const trueMinLoad = tl.trueMinLoad ?? tl.minLoad;
    const res = evaluateRodTaperLoading({
      rodTypeId: tl.rodTypeId,
      diameter: tl.diameter,
      mts: tl.mts,
      maxLoad: trueMaxLoad,
      minLoad: trueMinLoad,
      serviceFactor,
      applyDerating,
    });
    const effRes = evaluateRodTaperLoading({
      rodTypeId: tl.rodTypeId,
      diameter: tl.diameter,
      mts: tl.mts,
      maxLoad: tl.effMaxLoad ?? tl.maxLoad,
      minLoad: tl.effMinLoad ?? tl.minLoad,
      serviceFactor,
      applyDerating,
    });
    return {
      ...tl,
      ...res,
      effSmax: effRes.smax,
      effSmin: effRes.smin,
      effLoadingPct: effRes.loadingPct,
      sfMatrix: computeRodServiceFactorMatrix(trueMaxLoad, trueMinLoad, tl.diameter),
      overloaded: res.loadingPct > 100,
    };
  });
  const maxLoadingPct = details.reduce((m, d) => Math.max(m, d.loadingPct), 0);
  return { details, maxLoadingPct };
}

/**
 * Empirical Equal-Percentage-Stress Rod Taper Designer (TaperRodDesign_Emperical)
 * Sizes lengths of steel tapers (plus optional bottom sinker bar) so Goodman % loading is equalized across tapers.
 */
function designEmpiricalTaperLengths({
  pumpDepth = 5000,
  pumpDiameter = 1.75,
  fluidGradient = 0.433,
  tubingPressure = 50,
  pip = 100,
  diameters = [1.0, 0.875, 0.75],
  rodTypeIds = [7, 7, 7],
  sinkerBarLength = 0,
  sinkerBarDiameter = 1.25,
  sinkerBarTypeId = 1,
  serviceFactor = 0.9,
  spm = 8,
  strokeIn = 144,
}) {
  const activeCount = diameters.filter((d) => d > 0).length;
  const sinkLen = sinkerBarLength > 0 && sinkerBarDiameter > 0 ? Math.min(pumpDepth * 0.4, sinkerBarLength) : 0;
  const netSteelLen = Math.max(100, pumpDepth - sinkLen);

  if (activeCount === 0) return [];
  const Ap = 0.7853982 * pumpDiameter * pumpDiameter;
  const Fo = Math.max(200, Ap * (tubingPressure + fluidGradient * pumpDepth - pip));
  const accelAlpha = (strokeIn * spm * spm) / 70500;
  const buoyFactor = 1 - (fluidGradient * 144) / 490;

  let lengths = new Array(activeCount).fill(netSteelLen / activeCount);
  const sinkGrade = findRodGrade(sinkerBarTypeId);
  const sinkW = defaultWeightPerFt(sinkerBarDiameter, sinkGrade.isSteel);

  for (let iter = 0; iter < 15; iter++) {
    const pcts = new Array(activeCount).fill(0);
    let maxLoadBelow = Fo + sinkLen * sinkW * (buoyFactor + accelAlpha);
    let minLoadBelow = sinkLen * sinkW * (buoyFactor - accelAlpha);

    // Walk bottom-up through active steel tapers
    for (let k = activeCount - 1; k >= 0; k--) {
      const d = diameters[k];
      const grade = findRodGrade(rodTypeIds[k] || 3);
      const w = defaultWeightPerFt(d, grade.isSteel);
      const secMax = maxLoadBelow + lengths[k] * w * (buoyFactor + accelAlpha);
      const secMin = minLoadBelow + lengths[k] * w * (buoyFactor - accelAlpha);
      const res = evaluateRodTaperLoading({
        rodTypeId: grade.id,
        diameter: d,
        mts: grade.mts,
        maxLoad: secMax,
        minLoad: secMin,
        serviceFactor,
      });
      pcts[k] = res.loadingPct;
      maxLoadBelow = secMax;
      minLoadBelow = secMin;
    }

    const meanPct = pcts.reduce((a, b) => a + b, 0) / activeCount;
    if (meanPct <= 1e-3) break;
    let maxErr = 0;
    for (let k = 0; k < activeCount; k++) {
      maxErr = Math.max(maxErr, Math.abs(1 - pcts[k] / meanPct));
      // Adjust length proportionally toward equal stress loading
      const adj = Math.max(0.6, Math.min(1.4, (2 * meanPct) / Math.max(1, pcts[k]) - 1));
      lengths[k] = Math.max(25, lengths[k] * (0.5 + 0.5 * adj));
    }
    const tot = lengths.reduce((a, b) => a + b, 0);
    lengths = lengths.map((l) => (l / tot) * netSteelLen);
    if (maxErr < 0.002) break;
  }

  // Round to nearest 25 ft rod joint preserving total length
  const joint = 25;
  let rounded = lengths.map((l) => Math.max(joint, Math.round(l / joint) * joint));
  const diff = netSteelLen - rounded.reduce((a, b) => a + b, 0);
  rounded[rounded.length - 1] = Math.max(joint, rounded[rounded.length - 1] + diff);

  const out = rounded.map((len, i) => {
    const grade = findRodGrade(rodTypeIds[i] || 3);
    const d = diameters[i];
    return {
      diameter: d,
      length: len,
      modulus: grade.modulus,
      mts: grade.mts,
      weightPerFt: defaultWeightPerFt(d, grade.isSteel),
      rodTypeId: grade.id,
      guideType: 'N - NO',
      guideWeight: 0,
    };
  });

  if (sinkLen > 0) {
    out.push({
      diameter: sinkerBarDiameter,
      length: sinkLen,
      modulus: sinkGrade.modulus,
      mts: sinkGrade.mts,
      weightPerFt: sinkW,
      rodTypeId: sinkGrade.id,
      guideType: 'N - NO',
      guideWeight: 0,
    });
  }
  return out;
}

/**
 * Builds a complete rod string according to GRoD's 6 Rod String Design Options:
 * 1 = SPECIFY ROD DESIGN (returns existing tapers untouched)
 * 2 = API STEEL ROD DESIGN (by API Code 44..108 + grade + optional sinker bar)
 * 3 = FIBERFLEX ROD DESIGN (Hybrid Fiberglass + Steel/Sinker)
 * 4 = MMFG ROD DESIGN (Hybrid MMFG Exrod + Steel/Sinker)
 * 5 = PETRO-ROD DESIGN (Hybrid Petro-Rod/Durarod + Steel/Sinker)
 * 6 = GRoD STEEL ROD DESIGN (Auto Balanced-Stress Steel Min..Max Diam + Sinker Bar)
 */
function buildRodStringByOption({
  option = 6,
  pumpDepth = 5000,
  pumpDiameter = 1.75,
  fluidGradient = 0.433,
  tubingPressure = 50,
  pip = 100,
  serviceFactor = 0.9,
  spm = 8,
  strokeIn = 144,
  steelGradeId = 7, // e.g. Norris 97 or API D
  apiRodCode = '86',
  maxRodDiam = 1.0,
  minRodDiam = 0.75,
  fgDiameter = 1.0,
  fgPctOfDepth = 65,
  includeSinkerBar = false,
  sinkerBarDiam = 1.25,
  sinkerBarLen = 200,
  sinkerBarGradeId = 1, // API K
  existingTapers = [],
}) {
  const opt = Number(option) || 1;
  if (opt === 1 && existingTapers && existingTapers.length > 0) {
    return existingTapers;
  }

  const sinkLen = includeSinkerBar && sinkerBarLen > 0 ? Math.min(pumpDepth * 0.4, sinkerBarLen) : 0;

  if (opt === 2) {
    const codeObj = (API_ROD_CODES || []).find((c) => c.code === String(apiRodCode)) || { diams: [1.0, 0.875, 0.75] };
    return designEmpiricalTaperLengths({
      pumpDepth,
      pumpDiameter,
      fluidGradient,
      tubingPressure,
      pip,
      diameters: codeObj.diams,
      rodTypeIds: codeObj.diams.map(() => Number(steelGradeId) || 3),
      sinkerBarLength: sinkLen,
      sinkerBarDiameter: sinkerBarDiam,
      sinkerBarTypeId: sinkerBarGradeId,
      serviceFactor,
      spm,
      strokeIn,
    });
  }

  if (opt === 3 || opt === 4 || opt === 5) {
    // Hybrid Fiberglass (top) + Steel weight/sinker (bottom)
    const fgGradeId = opt === 3 ? 21 : (opt === 4 ? 26 : 27);
    const fgGrade = findRodGrade(fgGradeId);
    const stGrade = findRodGrade(Number(steelGradeId) || 3);
    const fgLen = Math.round(((pumpDepth - sinkLen) * Math.max(0.3, Math.min(0.85, fgPctOfDepth / 100))) / 37.5) * 37.5;
    const remLen = Math.max(25, pumpDepth - fgLen - sinkLen);
    const steelBotDiam = Math.min(1.0, Math.max(0.75, fgDiameter - 0.125));
    const tapers = [
      {
        diameter: fgDiameter,
        length: Math.max(37.5, fgLen),
        modulus: fgGrade.modulus,
        mts: fgGrade.mts,
        weightPerFt: defaultWeightPerFt(fgDiameter, false),
        rodTypeId: fgGrade.id,
        guideType: 'N - NO',
        guideWeight: 0,
      },
      {
        diameter: steelBotDiam,
        length: remLen,
        modulus: stGrade.modulus,
        mts: stGrade.mts,
        weightPerFt: defaultWeightPerFt(steelBotDiam, true),
        rodTypeId: stGrade.id,
        guideType: 'N - NO',
        guideWeight: 0,
      },
    ];
    if (sinkLen > 0) {
      const sg = findRodGrade(sinkerBarGradeId);
      tapers.push({
        diameter: sinkerBarDiam,
        length: sinkLen,
        modulus: sg.modulus,
        mts: sg.mts,
        weightPerFt: defaultWeightPerFt(sinkerBarDiam, sg.isSteel),
        rodTypeId: sg.id,
        guideType: 'N - NO',
        guideWeight: 0,
      });
    }
    return tapers;
  }

  // Option 6: GRoD STEEL ROD DESIGN — descending 1/8" tapers from maxRodDiam down to minRodDiam
  const maxD = Math.max(minRodDiam, maxRodDiam);
  const minD = Math.min(minRodDiam, maxRodDiam);
  const diams = [];
  for (let d = maxD; d >= minD - 0.005; d -= 0.125) {
    diams.push(Math.round(d * 1000) / 1000);
    if (diams.length >= 6) break;
  }
  if (diams.length === 0) diams.push(0.875, 0.75);
  return designEmpiricalTaperLengths({
    pumpDepth,
    pumpDiameter,
    fluidGradient,
    tubingPressure,
    pip,
    diameters: diams,
    rodTypeIds: diams.map(() => Number(steelGradeId) || 7),
    sinkerBarLength: sinkLen,
    sinkerBarDiameter: sinkerBarDiam,
    sinkerBarTypeId: sinkerBarGradeId,
    serviceFactor,
    spm,
    strokeIn,
  });
}

/* ============================================================================
 * API RP 11L Engine (Exact APIBEAM::API_Fc, FcEqn, Interp, API_RP11L)
 * ============================================================================ */

const Z2 = [0, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5];
const Z3 = [0, 0.1, 0.2, 0.3, 0.4, 0.5];
const Z6 = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6];

/**
 * Bilinear interpolation on GRoD's API RP 11L tables.
 * Row col[1] contains x-axis (N/No or N/No'), header Z contains y-axis (Fo/Sk).
 */
function interpApiTable(xVal, yVal, table, zVec) {
  const nRows = table.length - 1;
  const nCols = zVec.length; // table col index j corresponds to zVec[j-1], i.e. table[r][j] -> zVec[j-2]? Wait: z2 has index 1..7 stored in IL z2[1]=0 .. z2[7]=0.5 -> in 0-based JS Z2[0]=0 .. Z2[6]=0.5 -> table col j=2..7!
  // Let's verify: table[r][1] is X (0 .. 0.5), table[r][2] is for Z=0.05 or 0.1, ... table[r][7] is for Z=0.5 or 0.6!
  // When Z=0 (col 1?), wait: at Fo/Sk = 0 (Z[0]=0), col 1 holds X, so y=0 boundary extrapolates or uses table[r][2]?
  // Wait in APIBEAM: z[1]=0 (unused col 1 holds X!), z[2]=0.05 or 0.1 (col 2), ..., z[nCols]=0.5 or 0.6 (col nCols).
  // Clamp x between table[1][1] and table[nRows][1]
  const xMin = table[1][1];
  const xMax = table[nRows][1];
  const xc = Math.max(xMin, Math.min(xMax, xVal));

  let r0 = 1, r1 = nRows;
  for (let r = 1; r < nRows; r++) {
    if (xc >= table[r][1] && xc <= table[r + 1][1]) {
      r0 = r;
      r1 = r + 1;
      break;
    }
  }
  const rx = (table[r1][1] === table[r0][1]) ? 0 : (xc - table[r0][1]) / (table[r1][1] - table[r0][1]);

  // Column interpolation for yVal across Z[1 .. nCols-1] (which map to table cols 2 .. nCols)
  const yMin = zVec[1];
  const yMax = zVec[nCols - 1];
  // Allow linear extrapolation below zVec[1] down toward 0 if needed
  let c0 = 2, c1 = 2;
  let ry = 0;
  if (yVal <= yMin) {
    c0 = 2; c1 = 3;
    ry = (yVal - zVec[1]) / (zVec[2] - zVec[1]);
  } else if (yVal >= yMax) {
    c0 = nCols; c1 = nCols;
    ry = 0;
  } else {
    for (let j = 1; j < nCols - 1; j++) {
      if (yVal >= zVec[j] && yVal <= zVec[j + 1]) {
        c0 = j + 1;
        c1 = j + 2;
        ry = (yVal - zVec[j]) / (zVec[j + 1] - zVec[j]);
        break;
      }
    }
  }

  const v00 = table[r0][c0];
  const v10 = table[r1][c0];
  const v01 = table[r0][c1];
  const v11 = table[r1][c1];

  const vx0 = v00 + rx * (v10 - v00);
  const vx1 = v01 + rx * (v11 - v01);
  return vx0 + ry * (vx1 - vx0);
}

/**
 * Exact API RP 11L Multi-Taper Frequency Factor Characteristic Equation (APIBEAM::FcEqn)
 */
function fcEqn(G, n, b, C) {
  const t = new Array(n);
  let res = 0;
  if (n > 1) {
    t[0] = Math.tan(G * b[0]);
    t[1] = Math.tan(G * b[1]);
    res = (C[0] / C[1]) * t[0] * t[1];
  }
  if (n > 2) {
    t[2] = Math.tan(G * b[2]);
    res += (C[0] / C[2]) * t[0] * t[2] + (C[1] / C[2]) * t[1] * t[2];
  }
  if (n > 3) {
    t[3] = Math.tan(G * b[3]);
    res += (C[0] / C[3]) * t[0] * t[3] + (C[1] / C[3]) * t[1] * t[3] + (C[2] / C[3]) * t[2] * t[3]
         - ((C[0] * C[2]) / (C[1] * C[3])) * t[0] * t[1] * t[2] * t[3];
  }
  if (n > 4) {
    t[4] = Math.tan(G * b[4]);
    res += (C[0] / C[4]) * t[0] * t[4] + (C[1] / C[4]) * t[1] * t[4] + (C[2] / C[4]) * t[2] * t[4] + (C[3] / C[4]) * t[3] * t[4]
         - ((C[0] * C[2]) / (C[1] * C[4])) * t[0] * t[1] * t[2] * t[4]
         - ((C[0] * C[3]) / (C[1] * C[4])) * t[0] * t[1] * t[3] * t[4]
         - ((C[0] * C[3]) / (C[2] * C[4])) * t[0] * t[2] * t[3] * t[4]
         - ((C[1] * C[3]) / (C[2] * C[4])) * t[1] * t[2] * t[3] * t[4];
  }
  return res - 1;
}

/**
 * Exact Newton-Raphson solver for Tapered Rod String Frequency Factor Fc (APIBEAM::API_Fc)
 */
function computeApiFc(taperSections, Ltotal, v0) {
  const n = Math.min(5, taperSections.length);
  if (n <= 1 || Ltotal <= 0 || v0 <= 0) return 1.0;

  const b = new Array(n);
  const C = new Array(n);
  let initMult = 1.25;
  for (let i = 0; i < n; i++) {
    C[i] = taperSections[i].Eri * taperSections[i].vsi;
    b[i] = taperSections[i].length / taperSections[i].vsi;
    if (taperSections[i].vsi < 15000) initMult = 0.95;
  }

  let G = (initMult * 0.5 * Math.PI * v0) / Ltotal;
  for (let it = 0; it < 25; it++) {
    const f0 = fcEqn(G, n, b, C);
    const dG = 0.0005 * G;
    const f1 = fcEqn(G + dG, n, b, C);
    const deriv = (f1 - f0) / dG;
    if (Math.abs(deriv) < 1e-12) break;
    const Gnext = G - f0 / deriv;
    if (!Number.isFinite(Gnext) || Gnext <= 0) break;
    const rel = Math.abs(1 - Gnext / G);
    G = Gnext;
    if (rel <= 0.0005) break;
  }
  const fc = (2 * Ltotal * G) / (Math.PI * v0);
  return (Number.isFinite(fc) && fc > 0.5 && fc < 1.8) ? fc : 1.0;
}

/**
 * Full API RP 11L Calculation Engine (GRoD.APIBEAM::API_RP11L)
 */
function runApiRP11L({
  tapers,
  pumpDepth,
  pumpDiameter = 1.75,
  strokeIn = 144,
  spm = 8,
  tubingSizeKey = 3,
  anchored = true,
  fluidSG = 0.92,
  tubingPressure = 50,
  fluidLevelFt = null,
  pip = 100,
  unitType = 1, // 1=Conventional, 2=Mark II, 3=Air Balanced
  serviceFactor = 0.9,
}) {
  const tub = TUBING_CATALOG.find((t) => t.key === Number(tubingSizeKey)) || TUBING_CATALOG[2];
  const Et = anchored ? 0 : (12 / tub.ea);

  let L = 0, ErWeighted = 0, WrWeighted = 0, volRods = 0, topArea = 0, topMTS = 115000;
  let hasFG = false, hasCF = false;
  const secs = [];
  for (let i = 0; i < tapers.length; i++) {
    const t = tapers[i];
    if (t.length <= 0 || t.diameter <= 0) continue;
    const grade = findRodGrade(t.rodTypeId);
    if (grade.isCF) hasCF = true;
    else if (!grade.isSteel || grade.isFG) hasFG = true;
    const area = 0.7853982 * t.diameter * t.diameter;
    const rmod = t.modulus || grade.modulus || 30.5;
    const dens = grade.density || 491;
    const ppf = t.weightPerFt > 0 ? t.weightPerFt : (area * dens) / 144;
    const Eri = 12 / (1e6 * rmod * area);
    const vsi = Math.sqrt(386.4 / (Eri * ppf));
    if (secs.length === 0) {
      topArea = effectiveRodArea(t.diameter, grade);
      topMTS = t.mts || grade.mts || 115000;
    }
    secs.push({ length: t.length, Eri, ppf, vsi, diameter: t.diameter, area });
    L += t.length;
    ErWeighted += t.length * Eri;
    WrWeighted += t.length * ppf;
    volRods += (ppf * t.length) / dens;
  }
  if (L <= 0 || secs.length === 0) return null;

  const Wr = WrWeighted / L;
  const Er = ErWeighted / L;
  const vs = Math.sqrt(386.4 / (Er * Wr));
  const Fc = computeApiFc(secs, L, vs);

  const N_No = (spm * L) / (15 * vs);
  const N_Nop = N_No / Fc;
  const EtL = Et * L;
  const ErL = Er * L;
  const Sk = strokeIn / ErL;

  const hEff = fluidLevelFt !== null && fluidLevelFt > 0
    ? Math.min(L, fluidLevelFt)
    : Math.max(0, L - pip / Math.max(0.1, 0.433 * fluidSG));

  const Fo = tubingPressure * (0.7853982 * pumpDiameter * pumpDiameter) + 0.34 * fluidSG * pumpDiameter * pumpDiameter * hEff;
  const Fo_Sk = Fo / Math.max(1, Sk);

  // Use Theta GSRoD 2D quintic/quartic SpOverS polynomials for Fiberglass & Carbon Fiber (Theta.Shared.VB.XDR.APIRod.SpOverS)
  let spOverS;
  if (hasFG) {
    const x1 = Math.max(0.01, Math.min(0.6, N_Nop));
    const x2 = Math.max(0.02, Math.min(0.55, Fo_Sk));
    const p0 = 4.053 - 52.91 * x2 + 283.18 * x2 ** 2 - 659.24 * x2 ** 3 + 682.7 * x2 ** 4 - 260.903 * x2 ** 5;
    const p1 = -25.36 + 409.64 * x2 - 2210 * x2 ** 2 + 5110 * x2 ** 3 - 5250 * x2 ** 4 + 1990 * x2 ** 5;
    const p2 = 67.93 - 968.727 * x2 + 5104 * x2 ** 2 - 11657 * x2 ** 3 + 11870 * x2 ** 4 - 4475 * x2 ** 5;
    const p3 = -67.012 + 771.397 * x2 - 3745 * x2 ** 2 + 8266 * x2 ** 3 - 8240 * x2 ** 4 + 3059 * x2 ** 5;
    const p4 = 23.4 - 124.6 * x2 + 312.55 * x2 ** 2 - 417.07 * x2 ** 3 + 233.3 * x2 ** 4 - 27.515 * x2 ** 5;
    spOverS = Math.max(0.10, p0 + p1 * x1 + p2 * x1 ** 2 + p3 * x1 ** 3 + p4 * x1 ** 4);
  } else if (hasCF) {
    const x1 = Math.max(0.01, Math.min(0.6, N_Nop));
    const x2 = Math.max(0.02, Math.min(0.55, Fo_Sk));
    const p0 = 0.8022 + 6.1324 * x2 - 63.405 * x2 ** 2 + 198.857 * x2 ** 3 - 250.33 * x2 ** 4 + 108.6 * x2 ** 5;
    const p1 = -0.6027 + 9.57 * x2 + 59.458 * x2 ** 2 - 296.7 * x2 ** 3 + 448.8 * x2 ** 4 - 215.7647 * x2 ** 5;
    const p2 = 5.5309 - 62.72 * x2 - 474.94 * x2 ** 2 + 2213.76 * x2 ** 3 - 3196.75 * x2 ** 4 + 1483.09 * x2 ** 5;
    const p3 = -10.92111 + 141.418 * x2 + 1366.4 * x2 ** 2 - 5863.1 * x2 ** 3 + 8102.2 * x2 ** 4 - 3649.4 * x2 ** 5;
    const p4 = 9.3575 - 100.4 * x2 - 1253.8 * x2 ** 2 + 5022.8 * x2 ** 3 - 6709.95 * x2 ** 4 + 2951.9 * x2 ** 5;
    spOverS = Math.max(0.10, p0 + p1 * x1 + p2 * x1 ** 2 + p3 * x1 ** 3 + p4 * x1 ** 4);
  } else {
    spOverS = interpApiTable(N_Nop, Fo_Sk, API_TABLES.F2, Z2);
  }
  const sp = Math.max(0, spOverS * strokeIn - Fo * EtL);
  const pd = 0.1166 * sp * spm * pumpDiameter * pumpDiameter;

  const Wair = Wr * L;
  const Wrf = Wair - 62.35 * fluidSG * volRods;
  const Wrf_Sk = Wrf / Math.max(1, Sk);

  const f1_Sk = interpApiTable(N_No, Fo_Sk, API_TABLES.f3, Z3);
  const f2_Sk = interpApiTable(N_No, Fo_Sk, API_TABLES.f4, Z3);
  const t2_SSk = interpApiTable(N_No, Fo_Sk, API_TABLES.f5, Z3);
  const f3_Sk = interpApiTable(N_No, Fo_Sk, API_TABLES.f6, Z6);
  const f7 = interpApiTable(N_Nop, Fo_Sk, API_TABLES.f7, Z3);
  const Ta = 1 + ((Wrf_Sk - 0.3) / 0.1) * f7;

  // Unit geometry multiplier (0=Conv -> 1.0, 1=Mark II -> 0.75, 2=Air Bal -> 0.9)
  const markIdx = unitType === 2 ? 1 : (unitType === 3 ? 2 : 0);
  const cUnit = markIdx === 1 ? 0.75 : (markIdx === 2 ? 0.9 : 1.0);

  const pprl = Wrf + Fo + cUnit * (f1_Sk * Sk - Fo);
  let mprl, cbe;
  if (markIdx === 0) {
    mprl = Wrf - f2_Sk * Sk;
    cbe = 1.06 * (Wrf + 0.5 * Fo);
  } else if (markIdx === 1) {
    mprl = pprl - (f1_Sk + f2_Sk) * Sk;
    cbe = 0.52 * (pprl + 1.25 * mprl);
  } else {
    mprl = pprl - (f1_Sk + f2_Sk) * Sk;
    cbe = 0.53 * (pprl + mprl);
  }

  let pt = t2_SSk * Sk * 0.5 * strokeIn * Ta;
  if (markIdx === 2) {
    pt *= 0.96;
  } else if (markIdx === 1) {
    const ptBase = pt * 0.96;
    const ptAlt = (strokeIn / 4) * (0.93 * pprl - 1.2 * mprl);
    pt = ptAlt < 0.7 * ptBase ? ptBase : ptAlt;
  }

  const prhp = 2.53e-6 * f3_Sk * Sk * strokeIn * spm;
  // Exact 5th-order API gearbox efficiency polynomial from API_RP11L
  const pctLoad = Math.min(100, Math.max(5, (100 * prhp) / Math.max(0.5, (pt * spm) / 98910)));
  const effGb = Math.max(45, Math.min(96,
    35.7593 + 3.884862 * pctLoad - 0.1366571 * pctLoad ** 2 + 0.002427683 * pctLoad ** 3
    - 2.078651e-5 * pctLoad ** 4 + 6.816106e-8 * pctLoad ** 5
  ));
  const bhp = prhp / (effGb / 100);
  const topStressMax = pprl / topArea;
  const topStressMin = mprl / topArea;
  const sAllow = (0.25 * topMTS + 0.5625 * topStressMin) * serviceFactor;
  const rodLoadingPct = (100 * (topStressMax - topStressMin)) / Math.max(100, sAllow - topStressMin);

  const warnings = [];
  if (mprl < 1500) warnings.push('Low MPRL (< 1500 lbf) — check buckling / compression.');
  if (N_Nop > 0.35) warnings.push(`N/No' = ${N_Nop.toFixed(3)} exceeds 0.35 API RP 11L chart limit.`);
  if (rodLoadingPct > 100) warnings.push(`Top rod Goodman loading ${rodLoadingPct.toFixed(1)}% exceeds 100%.`);

  return {
    sp,
    pd,
    pprl,
    mprl,
    ptInLbf: pt,
    ptMInLbf: pt / 1000,
    cbe,
    prhp,
    bhp,
    nemaD_HP: bhp / 0.65,
    effGb,
    Fc,
    N_No,
    N_Nop,
    Fo_Sk,
    Wrf,
    Fo,
    Sk,
    rodLoadingPct,
    warnings,
  };
}

/**
 * Automated API Unit, Stroke, SPM & Rod String Search (APIBEAM::API_Optimize)
 */
function runApiUnitSearch({
  targetRateBPD = 250,
  pumpDepth = 5000,
  pumpDiameter = 1.75,
  fluidSG = 0.92,
  tubingPressure = 50,
  pip = 100,
  anchored = true,
  tubingSizeKey = 3,
  serviceFactor = 0.9,
  rodTypeId = 3,
}) {
  const spms = [4, 5, 6, 7, 8, 9, 10, 11, 12];
  const candidateStrings = [
    { label: '76 (7/8 - 3/4)', diams: [0.875, 0.75] },
    { label: '86 (1 - 7/8 - 3/4)', diams: [1.0, 0.875, 0.75] },
    { label: '75 (7/8 - 3/4 - 5/8)', diams: [0.875, 0.75, 0.625] },
    { label: '64 (3/4 - 5/8)', diams: [0.75, 0.625] },
  ];

  const results = [];
  for (const unit of PUMPING_UNITS) {
    if (unit.unitType > 3) continue; // API RP 11L beam units
    for (const strokeIn of (unit.strokes || [unit.stroke])) {
      for (const str of candidateStrings) {
        const tapers = designEmpiricalTaperLengths({
          pumpDepth,
          pumpDiameter,
          fluidGradient: 0.433 * fluidSG,
          tubingPressure,
          pip,
          diameters: str.diams,
          rodTypeIds: str.diams.map(() => rodTypeId),
          serviceFactor,
          spm: 8,
          strokeIn,
        });
        for (const spm of spms) {
          const res = runApiRP11L({
            tapers,
            pumpDepth,
            pumpDiameter,
            strokeIn,
            spm,
            tubingSizeKey,
            anchored,
            fluidSG,
            tubingPressure,
            pip,
            unitType: unit.unitType,
            serviceFactor,
          });
          if (!res) continue;
          if (res.pd < targetRateBPD * 0.95 || res.pd > targetRateBPD * 1.45) continue;
          if (res.ptMInLbf > unit.reducerRating * 1.05) continue;
          if (res.pprl > unit.structureRating * 1.05) continue;
          if (res.rodLoadingPct > 105) continue;
          results.push({
            unitId: unit.id,
            unitType: unit.unitType === 2 ? 'Mark II' : (unit.unitType === 3 ? 'Air Bal' : 'Conventional'),
            strokeIn,
            spm,
            rodCode: str.label,
            rateBPD: res.pd,
            pprl: res.pprl,
            mprl: res.mprl,
            ptMInLbf: res.ptMInLbf,
            reducerRating: unit.reducerRating,
            reducerPct: (100 * res.ptMInLbf) / unit.reducerRating,
            rodLoadPct: res.rodLoadingPct,
            bhp: res.bhp,
            nemaD_HP: res.nemaD_HP,
            tapers,
          });
        }
      }
    }
  }

  results.sort((a, b) => a.bhp - b.bhp);
  return results.slice(0, 25);
}

const SINKER_BAR_WEIGHTS = { 0.875: 2.224, 1.0: 2.904, 1.125: 3.676, 1.25: 4.538, 1.5: 6.262 };
const SINKER_BAR_PLUNGER_FACTORS = [
  [1.25, 0.350275],
  [1.50, 0.41465],
  [1.75, 0.479025],
  [2.00, (0.479025 + 0.58695) / 2],
  [2.25, 0.58695],
  [2.50, 0.6563],
];

/**
 * Plunger-size factor f for sinker bar weight calculation (from GRod Suite SBT / SBF).
 */
function getSinkerBarPlungerFactor(plungerDiamIn) {
  const d = Number(plungerDiamIn);
  if (!Number.isFinite(d) || d <= 0) return { factor: 0, interpolated: false };
  const exact = SINKER_BAR_PLUNGER_FACTORS.find(([p]) => Math.abs(p - d) < 0.005);
  if (exact) return { factor: exact[1], interpolated: false };

  const tbl = SINKER_BAR_PLUNGER_FACTORS;
  if (d <= tbl[0][0]) {
    const slope = (tbl[1][1] - tbl[0][1]) / (tbl[1][0] - tbl[0][0]);
    return { factor: Math.max(0.1, tbl[0][1] + (d - tbl[0][0]) * slope), interpolated: true };
  }
  const last = tbl.length - 1;
  if (d >= tbl[last][0]) {
    const slope = (tbl[last][1] - tbl[last - 1][1]) / (tbl[last][0] - tbl[last - 1][0]);
    return { factor: Math.max(0.1, tbl[last][1] + (d - tbl[last][0]) * slope), interpolated: true };
  }
  for (let i = 0; i < last; i++) {
    if (d >= tbl[i][0] && d <= tbl[i + 1][0]) {
      const r = (d - tbl[i][0]) / (tbl[i + 1][0] - tbl[i][0]);
      return { factor: tbl[i][1] + r * (tbl[i + 1][1] - tbl[i][1]), interpolated: true };
    }
  }
  return { factor: 0, interpolated: false };
}

/**
 * Computes required sinker bar weight, bar count, and total length from GRod Suite equation:
 *   W_sb = (0.433 * G * L * f) / 0.978
 *   qty  = ceil(W_sb / (wpf * barLenFt))
 *   len  = qty * barLenFt
 */
function computeRequiredSinkerBar({
  pumpDepth = 5000,
  pumpDiameter = 1.75,
  fluidGradient = 0.433,
  fluidSG = 1.0,
  sinkerDiam = 1.25,
  rodLengthFt = 25,
}) {
  const L = Math.max(0, Number(pumpDepth) || 0);
  const grad = Number(fluidGradient) > 0 ? Number(fluidGradient) : 0.433 * (Number(fluidSG) || 1.0);
  const effectiveSG = grad / 0.433;
  const { factor, interpolated } = getSinkerBarPlungerFactor(pumpDiameter);
  const d = Number(sinkerDiam) || 1.25;
  const wpf = SINKER_BAR_WEIGHTS[d] || defaultWeightPerFt(d, true);
  const rl = Math.max(1, Number(rodLengthFt) || 25);
  const requiredWeightLb = factor > 0 && L > 0 ? (0.433 * effectiveSG * L * factor) / 0.978 : 0;
  const barCount = requiredWeightLb > 0 ? Math.ceil(requiredWeightLb / Math.max(0.1, wpf * rl)) : 0;
  const totalLengthFt = barCount * rl;
  return {
    sinkerDiam: d,
    wpf,
    plungerFactor: factor,
    interpolated,
    effectiveSG,
    fluidGradient: grad,
    requiredWeightLb,
    barCount,
    rodLengthFt: rl,
    totalLengthFt,
  };
}

/**
 * GSRoD Iterative Sinker Bar Sizing (DESIGN.DesignSinkerbar from GSROD_FORMULAS.md §4.3)
 * Converges sinker bar length against bottom minimum stress targets:
 *   - Steel above SB: 300..650 psi (target 475 psi), max SB length = 850 ft
 *   - Fiberglass above SB: > 1000 psi (target 1150 psi), max SB length = 1225 ft
 *   - Respects wellbore inclination ceiling if survey is provided
 */
function designGSRoDSinkerBarIterative({
  pumpDepth = 5000,
  pumpDiameter = 1.75,
  fluidGradient = 0.433,
  tubingPressure = 50,
  sinkerDiam = 1.25,
  rodLengthFt = 25,
  aboveRodDiam = 0.75,
  hasFiberglass = false,
  pumpFriction = 200,
  spm = 8,
  strokeIn = 144,
  trajectory = null,
  maxInclinationDeg = 15,
}) {
  const maxAllowedLen = hasFiberglass ? 1225 : 850;
  let surveyCapLen = maxAllowedLen;
  if (Array.isArray(trajectory) && trajectory.length > 1) {
    const firstHigh = trajectory.find((s) => s.inc > maxInclinationDeg && s.md < pumpDepth);
    if (firstHigh) {
      surveyCapLen = Math.min(maxAllowedLen, Math.max(0, pumpDepth - firstHigh.md));
    }
  }

  const wpf = SINKER_BAR_WEIGHTS[sinkerDiam] || defaultWeightPerFt(sinkerDiam, true);
  const aboveArea = 0.7853982 * aboveRodDiam * aboveRodDiam;
  const buoy = 1 - (fluidGradient * 144) / 491;
  const accelAlpha = (strokeIn * spm * spm) / 70500;
  const targetBotStressPsi = hasFiberglass ? 1150 : 475; // midpoint of GSRoD 300-650 psi steel sweet spot
  const pHydroPump = tubingPressure + fluidGradient * pumpDepth;
  const sbArea = 0.7853982 * sinkerDiam * sinkerDiam;
  const poissonTerm = 2 * (hasFiberglass ? 0.27 : 0.30) * pHydroPump * aboveArea;

  // Dynamic minimum tension at top of sinker bar on downstroke = sbLen * wpf * (buoy - accelAlpha) - 0.5 * pumpFriction + poissonTerm
  const netWeightPerFt = Math.max(0.5, wpf * (buoy - accelAlpha));
  const reqForceAboveSB = targetBotStressPsi * aboveArea;
  const rawLen = Math.max(0, (reqForceAboveSB + 0.5 * pumpFriction - 0.5 * poissonTerm) / netWeightPerFt);
  const barLen = Math.max(1, Number(rodLengthFt) || 25);
  const clampedLen = Math.min(surveyCapLen, Math.max(barLen, rawLen));
  const barCount = Math.ceil(clampedLen / barLen);
  const totalLengthFt = Math.min(surveyCapLen, barCount * barLen);
  const estBotStressPsi = (totalLengthFt * netWeightPerFt - 0.5 * pumpFriction + 0.5 * poissonTerm) / Math.max(1e-4, aboveArea);

  return {
    sinkerDiam,
    wpf,
    barCount: Math.round(totalLengthFt / barLen),
    rodLengthFt: barLen,
    totalLengthFt,
    targetStressBand: hasFiberglass ? '> 1,000 psi' : '300 – 650 psi',
    estimatedBotStressPsi: estBotStressPsi,
    maxAllowedLen: surveyCapLen,
    sbArea,
  };
}

  Object.assign(GRoD, {
    effectiveRodArea,
    evaluateRodTaperLoading,
    computeRodServiceFactorMatrix,
    evaluateRodStringLoading,
    designEmpiricalTaperLengths,
    buildRodStringByOption,
    computeApiFc,
    runApiRP11L,
    runApiUnitSearch,
    SINKER_BAR_WEIGHTS,
    getSinkerBarPlungerFactor,
    computeRequiredSinkerBar,
    designGSRoDSinkerBarIterative,
  });
})(window.GRoD = window.GRoD || {});
