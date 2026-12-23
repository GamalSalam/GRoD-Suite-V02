(function (GRoD) {
  "use strict";
/**
 * GRoD Units & .inp6/.inp6e XML Serialization
 * Matches GRoD's internal US Oilfield (English) solver conventions and ConversionClass factors.
 */

const UNIT_SYSTEMS = {
  english: {
    id: 'english',
    label: 'English (US Oilfield)',
    depth: 'ft',
    smallLen: 'in',
    pressure: 'psi',
    load: 'lbf',
    torque: 'M in-lbf',
    torqueRaw: 'in-lbf',
    stress: 'psi',
    power: 'HP',
    flow: 'BPD',
    gor: 'SCF/STB',
    gradient: 'psi/ft',
    weightPerFt: 'lb/ft',
    sideLoad: 'lb/ft',
    modulus: 'Mpsi',
    temp: 'deg F',
    inertia: 'lb-ft2',
    dls: 'deg/100ft',
    velocity: 'ft/s',
    kvar: 'kVAR',
    kw: 'kW',
  },
  metric: {
    id: 'metric',
    label: 'Metric (SI)',
    depth: 'm',
    smallLen: 'mm',
    pressure: 'kPa',
    load: 'kN',
    torque: 'kN-m',
    torqueRaw: 'N-m',
    stress: 'MPa',
    power: 'kW',
    flow: 'm3/d',
    gor: 'm3/m3',
    gradient: 'kPa/m',
    weightPerFt: 'kg/m',
    sideLoad: 'N/m',
    modulus: 'GPa',
    temp: 'deg C',
    inertia: 'kg-m2',
    dls: 'deg/30m',
    velocity: 'm/s',
    kvar: 'kVAR',
    kw: 'kW',
  },
  canadian: {
    id: 'canadian',
    label: 'Canadian',
    depth: 'm',
    smallLen: 'mm',
    pressure: 'kPa',
    load: 'daN',
    torque: 'kN-m',
    torqueRaw: 'N-m',
    stress: 'MPa',
    power: 'kW',
    flow: 'm3/d',
    gor: 'm3/m3',
    gradient: 'kPa/m',
    weightPerFt: 'kg/m',
    sideLoad: 'daN/m',
    modulus: 'GPa',
    temp: 'deg C',
    inertia: 'kg-m2',
    dls: 'deg/30m',
    velocity: 'm/s',
    kvar: 'kVAR',
    kw: 'kW',
  }
};

// Exact factors from GRoD.ConversionClass
const CONV = {
  ft_to_m: 0.3048,
  in_to_mm: 25.4,
  psi_to_kpa: 6.894757,
  psi_to_mpa: 0.006894757,
  mpsi_to_gpa: 6.894757,
  lbf_to_N: 4.448222,
  lbf_to_kN: 0.004448222,
  lbf_to_daN: 0.4448222,
  inlbf_to_Nm: 0.1129848,
  Minlbf_to_kNm: 0.1129848, // 1000 * 0.1129848 / 1000
  hp_to_kw: 0.746,
  bbl_to_m3: 0.1589873,
  scfbbl_to_m3m3: 0.1781076224,
  psift_to_kpam: 22.6205938203,
  lbft_to_kgm: 1.488164206037,
  lbfft_to_Nm: 4.448222 / 0.3048,
  inertia_to_si: 0.04214011,
  dls_100ft_to_30m: 30 / (100 * 0.3048),
};

function fromEnglish(val, kind, sys) {
  if (val == null || Number.isNaN(val)) return 0;
  if (sys === 'english') return val;
  switch (kind) {
    case 'depth': return val * CONV.ft_to_m;
    case 'smallLen': return val * CONV.in_to_mm;
    case 'pressure': return val * CONV.psi_to_kpa;
    case 'stress': return val * CONV.psi_to_mpa;
    case 'modulus': return val * CONV.mpsi_to_gpa;
    case 'load': return sys === 'canadian' ? val * CONV.lbf_to_daN : val * CONV.lbf_to_kN;
    case 'torque': return val * CONV.Minlbf_to_kNm;
    case 'torqueRaw': return val * CONV.inlbf_to_Nm;
    case 'power': return val * CONV.hp_to_kw;
    case 'flow': return val * CONV.bbl_to_m3;
    case 'gor': return val * CONV.scfbbl_to_m3m3;
    case 'gradient': return val * CONV.psift_to_kpam;
    case 'weightPerFt': return val * CONV.lbft_to_kgm;
    case 'sideLoad': return sys === 'canadian' ? (val * CONV.lbf_to_daN / CONV.ft_to_m) : (val * CONV.lbfft_to_Nm);
    case 'temp': return (val - 32) / 1.8;
    case 'inertia': return val * CONV.inertia_to_si;
    case 'dls': return val * CONV.dls_100ft_to_30m;
    case 'velocity': return val * CONV.ft_to_m;
    default: return val;
  }
}

function toEnglish(val, kind, sys) {
  if (val == null || Number.isNaN(val)) return 0;
  if (sys === 'english') return val;
  switch (kind) {
    case 'depth': return val / CONV.ft_to_m;
    case 'smallLen': return val / CONV.in_to_mm;
    case 'pressure': return val / CONV.psi_to_kpa;
    case 'stress': return val / CONV.psi_to_mpa;
    case 'modulus': return val / CONV.mpsi_to_gpa;
    case 'load': return sys === 'canadian' ? val / CONV.lbf_to_daN : val / CONV.lbf_to_kN;
    case 'torque': return val / CONV.Minlbf_to_kNm;
    case 'torqueRaw': return val / CONV.inlbf_to_Nm;
    case 'power': return val / CONV.hp_to_kw;
    case 'flow': return val / CONV.bbl_to_m3;
    case 'gor': return val / CONV.scfbbl_to_m3m3;
    case 'gradient': return val / CONV.psift_to_kpam;
    case 'weightPerFt': return val / CONV.lbft_to_kgm;
    case 'sideLoad': return sys === 'canadian' ? (val * CONV.ft_to_m / CONV.lbf_to_daN) : (val / CONV.lbfft_to_Nm);
    case 'temp': return val * 1.8 + 32;
    case 'inertia': return val / CONV.inertia_to_si;
    case 'dls': return val / CONV.dls_100ft_to_30m;
    case 'velocity': return val / CONV.ft_to_m;
    default: return val;
  }
}

function apiToSG(api) {
  return 141.5 / (Math.max(api, 1) + 131.5);
}

function sgToAPI(sg) {
  return sg > 0 ? (141.5 / sg) - 131.5 : 0;
}

/**
 * Parses Theta GSRoD / RODSTAR .rsdx or .rsvx XML text into a normalized GRoD_V02 caseData object.
 */
function parseRSDX(xmlText) {
  const inputMatch = /<(?:r:)?input>([\s\S]*?)<\/(?:r:)?input>/i.exec(xmlText);
  const body = inputMatch ? inputMatch[1] : xmlText;
  const tagVal = (name, def = '') => {
    const re = new RegExp(`<(?:r:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:r:)?${name}>`, 'i');
    const m = re.exec(body);
    return m && !m[1].includes('xsi:nil') ? m[1].trim() : def;
  };
  const num = (name, def = 0) => {
    const v = parseFloat(tagVal(name, ''));
    return Number.isFinite(v) ? v : def;
  };
  const intVal = (name, def = 0) => {
    const v = parseInt(tagVal(name, ''), 10);
    return Number.isFinite(v) ? v : def;
  };

  const pumpDepth = num('pump-depth', 5000);
  const flSpgr = num('fluid-spgr', 1.0);
  const oilAPI = num('oil-density', 35);
  const waterCut = num('water-cut', 0);
  const waterSG = num('water-spgr', 1.02) || 1.02;

  // Map GSRoD rod type strings to GRoD_V02 grade IDs
  const mapGSRoDRodType = (str) => {
    const s = String(str || '').toLowerCase();
    if (s.includes('fiberflex')) return 21;
    if (s.includes('petrorod')) return 16386;
    if (s.includes('norris') && s.includes('fg')) return 16387;
    if (s.includes('durarod')) return 16388;
    if (s.includes('fiberod-ccr')) return 16393;
    if (s.includes('fiberod')) return 16391;
    if (s.includes('vector')) return 28672;
    if (s.includes('megalex')) return 28674;
    if (s.includes('flexbar-c') || s.includes('flexbar c')) return 8195;
    if (s.includes('flexbar-k') || s.includes('flexbar k')) return 8196;
    if (s.includes('norris-97') || s.includes('norris 97')) return 7;
    if (s.includes('norris-96') || s.includes('norris 96')) return 6;
    if (s.includes('electra') || s.includes('wft-el')) return 16;
    if (s.includes('corod-se') || s.includes('corod se')) return 31;
    if (s.includes('corod-d') || s.includes('corod d')) return 30;
    if (s.includes('api-c') || s.includes('sb-api-c')) return 2;
    if (s.includes('api-k') || s.includes('sb-api-k')) return 1;
    if (s.includes('api-d') || s.includes('sb-api-d') || s.includes('d')) return 3;
    return 3;
  };

  // Parse <r:rod-taper> blocks
  const tapers = [];
  const taperRe = /<(?:r:)?rod-taper\b[^>]*>([\s\S]*?)<\/(?:r:)?rod-taper>/gi;
  let tm;
  while ((tm = taperRe.exec(body)) !== null) {
    const blk = tm[1];
    const sub = (n) => {
      const m = new RegExp(`<(?:r:)?${n}[^>]*>([\\s\\S]*?)<\\/(?:r:)?${n}>`, 'i').exec(blk);
      return m ? m[1].trim() : '';
    };
    const rtName = sub('rodtype-fiberglass') || sub('rodtype-steel') || sub('rodtype-sinkerbar') || sub('rodtype-corod') || 'api-d';
    const gradeId = mapGSRoDRodType(rtName);
    const grade = GRoD.findRodGrade ? GRoD.findRodGrade(gradeId) : { modulus: 30.5, mts: 115000, isSteel: true };
    const diam = parseFloat(sub('taper-size')) || 0.875;
    const len = parseFloat(sub('taper-length')) || 0;
    // RSDX stores tensile strength per taper; preserve it because SROD may use
    // a custom or legacy strength that differs from the mapped grade default.
    const tensileStrength = parseFloat(sub('taper-tensile-strength'));
    const gCode = sub('taper-guide') || '0';
    if (diam > 0 && len > 0) {
      tapers.push({
        diameter: diam,
        length: len,
        modulus: grade.modulus || 30.5,
        mts: Number.isFinite(tensileStrength) && tensileStrength > 0
          ? tensileStrength
          : (grade.mts || 115000),
        weightPerFt: GRoD.defaultWeightPerFt ? GRoD.defaultWeightPerFt(diam, grade.isSteel !== false, gradeId) : 0,
        rodTypeId: gradeId,
        guideType: gCode === '1' ? 'M' : (gCode === '2' ? 'W' : gCode),
        guideWeight: 0,
        autoLength: false,
      });
    }
  }

  // Parse <r:survey-point> blocks
  const survey = [];
  const survRe = /<(?:r:)?survey-point\b[^>]*>([\s\S]*?)<\/(?:r:)?survey-point>/gi;
  let sm;
  while ((sm = survRe.exec(body)) !== null) {
    const blk = sm[1];
    const sub = (n) => {
      const m = new RegExp(`<(?:r:)?${n}[^>]*>([\\s\\S]*?)<\\/(?:r:)?${n}>`, 'i').exec(blk);
      return m ? parseFloat(m[1].trim()) : NaN;
    };
    const md = sub('measured-depth');
    const inc = sub('inclination');
    const az = sub('azimuth');
    if (Number.isFinite(md) && Number.isFinite(inc)) {
      survey.push({ md, inc, az: Number.isFinite(az) ? az : 0 });
    }
  }

  const condStr = tagVal('pump-condition', 'full').toLowerCase();
  const fillOpt = condStr.includes('gas') ? 3 : (condStr.includes('pound') || condStr.includes('incomplete') ? 2 : 1);
  const rotStr = tagVal('crank-rotation', 'clockwise').toLowerCase();
  const unitID = tagVal('pumping-unit-id', 'LC-640D-305-144');
  const spmIn = num('pumping-speed', 0);
  const targetBpd = num('target-production', 0);
  const spdOpt = spmIn <= 0 && targetBpd > 0 ? 2 : 1;
  const motorHpMatch = /([0-9]+(?:\.[0-9]+)?)\s*hp/i.exec(tagVal('motor-setting', ''));

  const genFric = num('friction', 0);
  const rawUpFric = num('rod-tubing-friction-upstroke', 0);
  const rawDnFric = num('rod-tubing-friction-downstroke', 0);
  const clampDamp = (v) => (v > 0.65 ? Math.min(0.55, v * 0.25) : Math.max(0.05, v));
  const upFric = rawUpFric > 0 ? clampDamp(rawUpFric) : (genFric > 0 ? Math.max(0.05, Math.min(0.55, genFric / 10)) : 0.15);
  const dnFric = rawDnFric > 0 ? clampDamp(rawDnFric) : (genFric > 0 ? Math.max(0.05, Math.min(0.55, genFric / 10)) : 0.15);
  const measStrokeXml = num('measured-stroke', 0);

  return {
    meta: {
      wellName: tagVal('well-name', 'Imported GSRoD Well'),
      caseName: /<(?:r:)?xdiag\b/i.test(xmlText) ? 'XDIAG IMPORT' : 'GSRoD IMPORT',
      company: tagVal('company-name', ''),
      analyst: tagVal('user-name', ''),
      date: tagVal('date', new Date().toLocaleDateString()),
      comments: tagVal('comment', ''),
    },
    well: {
      pumpDepth,
      perfTop: pumpDepth,
      perfBottom: pumpDepth,
      tubingSizeKey: (GRoD.tubingKeyFromOD ? GRoD.tubingKeyFromOD(num('tubing-od', 2.875)) : 3),
      tubingAnchorDepth: intVal('tubing-anchored', 0) !== 0 ? num('tubing-anchor-depth', pumpDepth) : 0,
      tubingPressure: num('tubing-pressure', 50),
      casingPressure: num('casing-pressure', 0),
      tubingGradient: flSpgr * 0.433,
      pumpIntakePressure: num('pump-intake-pressure', 100),
      trueFluidDepth: num('fluid-level', pumpDepth * 0.8),
      waterCut,
      oilGravityAPI: oilAPI,
      waterSG,
      wellDeviationType: (intVal('deviated-case', 0) !== 0 || survey.length > 2) ? 1 : 0,
      shallowBigBore: intVal('include-fluid-inertia', 0) !== 0,
    },
    pump: {
      diameter: num('plunger-size', 1.75),
      spm: spmIn > 0 ? spmIn : 8,
      pumpEfficiencyPct: num('pump-efficiency', 85) || 85,
      pumpFillageOption: fillOpt,
      incompleteFillageOption: 1,
      percentFillage: num('pump-fillage', 100) || (fillOpt === 1 ? 100 : 75),
      exactFillage: 0,
      pumpFriction: num('pump-friction', 200),
      stuffingBoxFriction: num('stuffing-box-friction', 100),
      pumpLoadAdj: num('pump-load-adjustment', 0),
      pumpLoadCoeff: 5,
      buoyantWeightAdj: 0,
      bulkModulus: 290000,
      plungerLengthFt: 4,
      plungerClearanceIn: 0.003,
      gasVentingEff: 0,
      freeGasPercent: 0,
      includeFluidInertia: intVal('include-fluid-inertia', 0) !== 0,
      compressibilityIndex: num('compressibility-index', 3) || 3,
    },
    damping: {
      upstrokeDamping: upFric,
      downstrokeDamping: dnFric,
      nondimFluidDamping: 1.5,
      autoDamping: intVal('calc-friction', 0) !== 0,
    },
    unit: {
      unitID,
      crankHole: tagVal('crank-hole-number', '1'),
      crankID: '',
      strokeOverride: measStrokeXml > 5 ? measStrokeXml : 0,
      rotationKey: rotStr.includes('counter') ? -1 : 1,
      cbalOption: num('max-existing-counterbalance', 0) > 0 ? 1 : 0,
      actualCBal: num('max-existing-counterbalance', 0) * 1000,
      existingUnbalance: num('structural-unbalance', 0),
      maxAirPressure: 0,
      minAirPressure: 0,
      selectHydraulic: body.includes('pumpingunit-hydraulic'),
      hydraulicStroke: 0,
      hydraulicRating: 0,
      upstrokeTimePct: 50,
      downstrokeTimePct: 50,
    },
    motor: {
      motorID: motorHpMatch ? `RM${Math.round(parseFloat(motorHpMatch[1]))}E` : 'RM50E',
      powerRatingHP: motorHpMatch ? parseFloat(motorHpMatch[1]) : 50,
      isGasEngine: false,
      gasEngineHP: 0,
      gasEngineSpeed: 0,
      considerMotorSlip: true,
      pumpingSpeedOption: spdOpt,
      desiredProductionBPD: targetBpd,
      recommendNemaD: intVal('calc-motor-size', 0) !== 0,
      lineFrequencyHz: 60,
      ratedVolts: 460,
      electricCostCentsPerKwh: num('electricity-cost', 0.08) * 100,
      runtimeHours: num('runtime', 24) || 24,
      motorSheaveDiam: 0,
      motorSheaveInertia: 0,
      reducerSheaveDiam: 0,
      reducerSheaveInertia: 0,
      nominalBeltSlipPct: 1,
    },
    rods: {
      serviceFactor: num('service-factor', 0.9) || 0.9,
      rodLengthSteel: 25,
      rodLengthFiberglass: 37.5,
      polishedRodDiam: 1.5,
      rodFrictionCoeff: num('sliding-friction-coeff', 0.2) || 0.2,
      moldedGuideFrictionRatio: 1.25,
      wheeledGuideFrictionRatio: 0.5,
      maxSideLoadBase: 50,
      maxSideLoadMolded: 40,
      maxSideLoadWheeled: 200,
      moldedGuideType: 'Norris Standard Guide',
      addGuideWeight: false,
      taperDesignOption: 1,
      includeSinkerBar: tapers.some((t) => GRoD.findRodGrade?.(t.rodTypeId)?.isSinkerBar),
      sinkerBarDiameter: 1.5,
      sinkerBarLength: 0,
      sinkerBarType: 'API K',
      minRodDiam: 0.75,
      maxRodDiam: 1.0,
      tapers,
    },
    flowline: {
      lengthFt: 0,
      idIn: 2,
      headerElevFt: 0,
      separatorPressure: 40,
      waveSpeedFtS: 4200,
      dampingFactor: 0.05,
    },
    survey,
    ipr: {
      mode: 'Vogel',
      reservoirDepth: pumpDepth,
      staticPressure: 2000,
      bubblePoint: 1500,
      testOilRate: 150,
      testWaterRate: 100,
      testPwf: 1000,
      gradBelowPump: 0.4,
    },
  };
}

/**
 * Parses GRoD .inp6 / .inp6e OR Theta GSRoD .rsdx / .rsvx XML text.
 */
function parseINP6(xmlText) {
  if (/<(?:r:)?(?:rodstar|xdiag)\b/i.test(xmlText)) {
    return parseRSDX(xmlText);
  }
  const tags = {};
  const tagRe = /<([A-Za-z0-9_]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g;
  // Extract <Case> content first if present
  const caseMatch = /<Case>([\s\S]*?)<\/Case>/i.exec(xmlText);
  const body = caseMatch ? caseMatch[1] : xmlText;
  let m;
  while ((m = tagRe.exec(body)) !== null) {
    tags[m[1]] = m[2].trim();
  }

  const num = (k, def = 0) => {
    const v = parseFloat((tags[k] || '').replace(',', '.'));
    return Number.isFinite(v) ? v : def;
  };
  const intVal = (k, def = 0) => {
    const v = parseInt(tags[k], 10);
    return Number.isFinite(v) ? v : def;
  };
  const numArr = (k) => {
    const raw = (tags[k] || '').trim();
    if (!raw) return [];
    return raw.split(':').map((s) => {
      const v = parseFloat(s.replace(',', '.'));
      return Number.isFinite(v) ? v : 0;
    });
  };
  const strArr = (k) => {
    const raw = (tags[k] || '').trim();
    if (!raw) return [];
    return raw.split(':').map((s) => s.trim());
  };

  const tCount = intVal('TaperCount', 0);
  const taperDesignOpt = intVal('TaperDesignOption', 1);
  const dArr = numArr('TaperDiameterArray');
  const lArr = numArr('TaperLengthArray');
  const eArr = numArr('TaperModulusArray');
  const mArr = numArr('TaperMTSArray');
  const wArr = numArr('TaperWeightArray');
  const rtArr = numArr('RodTypeArray');
  const gArr = strArr('RodGuideTypeArray');
  const gwArr = numArr('RodGuideWeightArray');

  const isV8 = Boolean(tags.Version);
  const mapV8Grade = (rtId, mtsVal) => {
    const g = GRoD.findRodGrade ? GRoD.findRodGrade(rtId) : null;
    // In GRoD v8 .inp6e, RodTypeArray indices can shift vs older .inp6; cross-check against TaperMTSArray
    if (g && (!isV8 || !mtsVal || Math.abs(g.mts - mtsVal) <= 5000)) return rtId;
    if (mtsVal >= 138000) return 7; // NORRIS 97 (140,000)
    if (mtsVal >= 128000 && mtsVal <= 136000) return 6; // NORRIS 96 / Plus (135,000)
    if (mtsVal >= 118000 && mtsVal <= 125000) return 32; // NORRIS 78 (120,000)
    if (mtsVal >= 110000 && mtsVal <= 117000) return 3; // API D (115,000)
    if (mtsVal >= 88000 && mtsVal <= 95000) return 2; // API C (90,000)
    if (mtsVal >= 80000 && mtsVal < 88000) return 1; // API K (85,000)
    return rtId || 3;
  };

  const tapers = [];
  for (let i = 0; i < Math.max(tCount, dArr.length); i++) {
    const d = dArr[i] || 0;
    const len = lArr[i] || 0;
    if (d > 0 && (len > 0 || taperDesignOpt !== 1)) {
      const mtsVal = mArr[i] || 115000;
      tapers.push({
        diameter: d,
        length: len,
        modulus: eArr[i] || 30.5,
        mts: mtsVal,
        weightPerFt: wArr[i] || 0,
        rodTypeId: mapV8Grade(rtArr[i] || 3, mtsVal),
        guideType: gArr[i] || '',
        guideWeight: gwArr[i] || 0,
        autoLength: len <= 0,
      });
    }
  }

  // Survey arrays
  const mdArr = numArr('MeasuredDepthArray');
  const incArr = numArr('InclinationFromVerticalArray');
  const azArr = numArr('AzimuthFromNorthArray');
  const survey = [];
  const sCount = Math.min(mdArr.length, incArr.length);
  for (let i = 0; i < sCount; i++) {
    survey.push({
      md: mdArr[i],
      inc: incArr[i],
      az: azArr[i] || 0,
    });
  }

  // Determine pump fillage & depth (note .inp6 uses <Pumpdepth> while .inp6e uses <PumpDepth>)
  const pumpDepth = num('PumpDepth', num('Pumpdepth', 5000));
  const fillPct = num('PercentPumpFillage', 0);
  const fillOpt = intVal('PumpFillageOption', 1); // 1 = Complete Fillage, 2 = Partial Fillage / Fluid Pound, 3 = Exact Fillage

  // Extract stroke index from CrankHole string e.g. "1 - 169.4 (in)"
  let crankStroke = num('AdjustedStroke', 0);
  if (!crankStroke && tags.CrankHole) {
    const sm = /-\s*([0-9]+(?:\.[0-9]+)?)/.exec(tags.CrankHole);
    if (sm) crankStroke = parseFloat(sm[1]);
  }

  // SROD stores the pumping-unit model and crank set as separate fields.
  // Resolve a matching GROD catalog variant when the imported crank ID differs
  // from the default crank attached to that model ID.
  const importedUnitId = tags.PumpingUnitID || 'LC912-365-168';
  const importedCrankId = (tags.CrankID || '').trim().toUpperCase();
  let resolvedUnitId = importedUnitId;
  const baseUnit = GRoD.findUnitById?.(importedUnitId);
  if (baseUnit && importedCrankId && String(baseUnit.crankId || '').toUpperCase() !== importedCrankId) {
    const crankMatches = (GRoD.PUMPING_UNITS || []).filter((candidate) =>
      String(candidate.crankId || '').toUpperCase() === importedCrankId &&
      candidate.reducerRating === baseUnit.reducerRating &&
      candidate.structureRating === baseUnit.structureRating
    );
    if (crankMatches.length === 1) resolvedUnitId = crankMatches[0].id;
  }

  return {
    meta: {
      wellName: tags.WellName || 'Imported Well',
      caseName: tags.CaseName || 'BASE CASE',
      company: tags.Company || '',
      analyst: tags.Analyst || '',
      date: tags.DateCreated || new Date().toLocaleDateString(),
      comments: tags.Comments || '',
    },
    well: {
      pumpDepth,
      perfTop: num('PerforationTop', 0),
      perfBottom: num('PerforationBottom', 0),
      tubingSizeKey: intVal('TubingSize', 3), // 1..9
      tubingAnchorDepth: num('TubingAnchorLocation', 0),
      tubingPressure: num('FlowlinePressure', 50),
      casingPressure: num('CasingHeadPressure', 0),
      tubingGradient: num('TubingGradient', 0.433),
      pumpIntakePressure: num('PumpIntakePressure', 100),
      trueFluidDepth: num('TrueFluidDepth', 0),
      waterCut: num('WaterCut', 0),
      oilGravityAPI: num('FluidLevelOilGravity', num('PumpCOilGravity', 35)),
      waterSG: num('WaterSpecGravity', 1.02) || 1.02,
      wellDeviationType: intVal('WellDeviationType', survey.length > 0 ? 1 : 0),
    },
    pump: {
      diameter: num('PumpDiameter', 1.75),
      spm: num('PumpingSpeed', 8),
      pumpEfficiencyPct: num('PumpEfficiency', 80) || 80,
      pumpFillageOption: fillOpt === 0 ? 1 : fillOpt,
      incompleteFillageOption: intVal('IncompleteFillageOption', 1),
      percentFillage: fillPct > 0 ? fillPct : 100,
      exactFillage: num('ExactFillage', 0),
      pumpFriction: num('PumpFriction', 200),
      stuffingBoxFriction: num('StuffingBoxFriction', 100),
      pumpLoadAdj: num('PumpLoadAdjustment', 0),
      pumpLoadCoeff: num('PumpLoadCoefficient', 5),
      buoyantWeightAdj: num('BuoyantWeightAdjustment', 0),
      bulkModulus: num('BulkModulus', 290000),
      plungerLengthFt: num('PumpCPumpPlungerLength', 4) || 4,
      plungerClearanceIn: num('PumpCPumpPlungerClearance', 0.003) || 0.003,
      gasVentingEff: num('PumpCGasVentingEfficiency', 0),
      freeGasPercent: 0,
    },
    damping: {
      upstrokeDamping: num('UpStrokeDampingFactor', 0.05),
      downstrokeDamping: num('DownStrokeDampingFactor', 0.15),
      nondimFluidDamping: num('NonDimensionalFluidDamping', 1.5),
    },
    unit: {
      unitID: resolvedUnitId,
      crankHole: tags.CrankHole || '',
      crankID: tags.CrankID || '',
      strokeOverride: crankStroke,
      rotationKey: intVal('RotationKey', 1) === -1 ? -1 : 1, // 1=CW, -1=CCW
      cbalOption: intVal('CBalOption', 0),
      actualCBal: num('ActualCounterbalance', 0),
      existingUnbalance: num('ExistingStructureUnbalance', 0),
      maxAirPressure: num('MaximumAirPressure', 0),
      minAirPressure: num('MinimumAirPressure', 0),
      selectHydraulic: intVal('SelectHydralicUnit', 0) === 1,
      hydraulicStroke: num('HydralicStroke', 0),
      hydraulicRating: num('HydralicStructureRating', 0),
      upstrokeTimePct: num('PercentageUpstrokeTime', 50),
      downstrokeTimePct: num('PercentageDownstrokeTime', 50),
    },
    motor: (() => {
      const motorIdRaw = tags.MotorID || 'RM50E';
      const motorIdHpMatch = /(\d+(?:\.\d+)?)\s*HP/i.exec(motorIdRaw) || /^RM(\d+(?:\.\d+)?)E$/i.exec(motorIdRaw);
      const motorPreset = (typeof GRoD !== 'undefined' && Array.isArray(GRoD.MOTOR_CATALOG))
        ? GRoD.MOTOR_CATALOG.find((m) => m.id !== 'CUSTOM' && motorIdRaw.toUpperCase().startsWith(String(m.id).toUpperCase()))
        : null;
      return {
        motorID: motorIdRaw,
        powerRatingHP: motorIdHpMatch ? parseFloat(motorIdHpMatch[1]) : (motorPreset?.hp || 50),
        isGasEngine: intVal('GasEngine', 0) === 1,
        gasEngineHP: num('GasEngineHP', 0),
        gasEngineSpeed: intVal('GasEngineSpeed', 0),
        considerMotorSlip: intVal('SpeedVariationKey', 1) === 1,
        pumpingSpeedOption: intVal('PumpingSpeedOption', 1),
        recommendNemaD: intVal('SRODRecommendNemaDMotor', 0) === 1,
        lineFrequencyHz: (num('PowerLineFrequency', 60) === 50 || /^BA/i.test(motorIdRaw)) ? 50 : 60,
        ratedVolts: (num('PowerLineFrequency', 60) === 50 || /^BA/i.test(motorIdRaw)) ? 380 : 460,
        ratedAmps: num('MotorRatedAmps', 0),
        electricCostCentsPerKwh: num('ElectricCost', 10),
        runtimeHours: num('Runtime', 24) || 24,
        motorSheaveDiam: num('MotorSheaveDiameter', 0),
        motorSheaveInertia: num('MotorSheaveInertia', 0),
        reducerSheaveDiam: num('ReducerSheaveDiameter', 0),
        reducerSheaveInertia: num('ReducerSheaveInertia', 0),
        nominalBeltSlipPct: num('NominalBeltSlip', 1),
      };
    })(),
    rods: {
      serviceFactor: num('ServiceFactor', 0.8),
      rodLengthSteel: num('RodLengthForSteel', 25) || 25,
      rodLengthFiberglass: num('RodLengthForFiberglass', 37.5) || 37.5,
      polishedRodDiam: num('PolishedRodDiameter', 1.5) || 1.5,
      rodFrictionCoeff: num('RodFrictionCoefficient', 0.2),
      moldedGuideFrictionRatio: num('MoldedGuideFrictionRatio', 1.5),
      wheeledGuideFrictionRatio: num('WheeledGuideFrictionRatio', 0.1),
      maxSideLoadBase: num('MaxSideLoadForBaseRod', 50),
      maxSideLoadMolded: num('MaxSideLoadForMoldedGuide', 40),
      maxSideLoadWheeled: num('MaxSideLoadForWheeledGuide', 200),
      moldedGuideType: tags.MoldedGuideType || 'Norris PPS-Standard',
      addGuideWeight: intVal('AddMoldedGuideWeightChecked', 0) === 1,
      taperDesignOption: taperDesignOpt,
      includeSinkerBar: intVal('IncludeSinkerBar', 0) === 1,
      sinkerBarDiameter: num('SinkerBarDiameter', 0),
      sinkerBarLength: num('SinkerBarLength', 0),
      sinkerBarType: tags.SinkerBarType || 'API K',
      minRodDiam: num('MinimalRodDiameter', 0.75),
      maxRodDiam: num('MaximumRodDiameter', 1.0),
      tapers,
    },
    flowline: {
      lengthFt: num('FlowlineLength', 0),
      idIn: num('FlowlineInternalDiameter', 0),
      headerElevFt: num('FlowlineHeaderElevation', 0),
      separatorPressure: num('SeparatorPressure', 40),
      waveSpeedFtS: 4200,
      dampingFactor: 0.05,
    },
    survey,
    ipr: {
      mode: tags.IPRInputMode || 'Vogel',
      reservoirDepth: num('ReservoirDepth', pumpDepth),
      staticPressure: num('StaticReservoirPressure', 2000),
      bubblePoint: num('BubblePoint', 1500),
      testOilRate: num('OilProductionRate', 100),
      testWaterRate: num('WaterProductionRate', 100),
      testPwf: num('DesiredResProdPress', 1000),
      gradBelowPump: num('GradientBelowPump', 0.4),
    },
  };
}

/**
 * Generates an GRoD-compatible .inp6 XML string from the internal case state.
 */
function exportINP6(state) {
  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const padArr = (arr, n = 10, fill = 0) => {
    const out = [];
    for (let i = 0; i < n; i++) out.push(arr[i] !== undefined ? arr[i] : fill);
    return out.join(':');
  };
  const t = state.rods.tapers || [];
  const sv = state.survey || [];
  return `<?xml version="1.0"?>
<INPRoot>
  <Case>
    <WellName>${esc(state.meta.wellName)}</WellName>
    <CaseName>${esc(state.meta.caseName)}</CaseName>
    <Company>${esc(state.meta.company)}</Company>
    <Analyst>${esc(state.meta.analyst)}</Analyst>
    <DateCreated>${esc(state.meta.date)}</DateCreated>
    <Comments>${esc(state.meta.comments)}</Comments>
    <UnitsSelection>1</UnitsSelection>
    <PumpDepth>${state.well.pumpDepth}</PumpDepth>
    <Pumpdepth>${state.well.pumpDepth}</Pumpdepth>
    <PerforationTop>${state.well.perfTop}</PerforationTop>
    <PerforationBottom>${state.well.perfBottom}</PerforationBottom>
    <TubingSize>${state.well.tubingSizeKey}</TubingSize>
    <TubingAnchorLocation>${state.well.tubingAnchorDepth}</TubingAnchorLocation>
    <FlowlinePressure>${state.well.tubingPressure}</FlowlinePressure>
    <CasingHeadPressure>${state.well.casingPressure}</CasingHeadPressure>
    <TubingGradient>${state.well.tubingGradient}</TubingGradient>
    <PumpIntakePressure>${state.well.pumpIntakePressure}</PumpIntakePressure>
    <TrueFluidDepth>${state.well.trueFluidDepth}</TrueFluidDepth>
    <WaterCut>${state.well.waterCut}</WaterCut>
    <FluidLevelOilGravity>${state.well.oilGravityAPI}</FluidLevelOilGravity>
    <WaterSpecGravity>${state.well.waterSG}</WaterSpecGravity>
    <WellDeviationType>${sv.length > 0 ? 1 : 0}</WellDeviationType>
    <PumpDiameter>${state.pump.diameter}</PumpDiameter>
    <PumpingSpeed>${state.pump.spm}</PumpingSpeed>
    <PumpFillageOption>${state.pump.pumpFillageOption}</PumpFillageOption>
    <PercentPumpFillage>${state.pump.percentFillage}</PercentPumpFillage>
    <ExactFillage>${state.pump.exactFillage}</ExactFillage>
    <PumpFriction>${state.pump.pumpFriction}</PumpFriction>
    <StuffingBoxFriction>${state.pump.stuffingBoxFriction}</StuffingBoxFriction>
    <PumpLoadAdjustment>${state.pump.pumpLoadAdj}</PumpLoadAdjustment>
    <PumpLoadCoefficient>${state.pump.pumpLoadCoeff}</PumpLoadCoefficient>
    <BuoyantWeightAdjustment>${state.pump.buoyantWeightAdj}</BuoyantWeightAdjustment>
    <BulkModulus>${state.pump.bulkModulus}</BulkModulus>
    <UpStrokeDampingFactor>${state.damping.upstrokeDamping}</UpStrokeDampingFactor>
    <DownStrokeDampingFactor>${state.damping.downstrokeDamping}</DownStrokeDampingFactor>
    <NonDimensionalFluidDamping>${state.damping.nondimFluidDamping}</NonDimensionalFluidDamping>
    <PumpingUnitID>${esc(state.unit.unitID)}</PumpingUnitID>
    <CrankHole>${esc(state.unit.crankHole)}</CrankHole>
    <AdjustedStroke>${state.unit.strokeOverride || 0}</AdjustedStroke>
    <RotationKey>${state.unit.rotationKey}</RotationKey>
    <CBalOption>${state.unit.cbalOption}</CBalOption>
    <ActualCounterbalance>${state.unit.actualCBal}</ActualCounterbalance>
    <ExistingStructureUnbalance>${state.unit.existingUnbalance}</ExistingStructureUnbalance>
    <MaximumAirPressure>${state.unit.maxAirPressure}</MaximumAirPressure>
    <MinimumAirPressure>${state.unit.minAirPressure}</MinimumAirPressure>
    <MotorID>${esc(state.motor.motorID)}</MotorID>
    <MotorRatedAmps>${state.motor.ratedAmps || 0}</MotorRatedAmps>
    <GasEngine>${state.motor.isGasEngine ? 1 : 0}</GasEngine>
    <GasEngineHP>${state.motor.gasEngineHP}</GasEngineHP>
    <ElectricCost>${state.motor.electricCostCentsPerKwh}</ElectricCost>
    <Runtime>${state.motor.runtimeHours}</Runtime>
    <ServiceFactor>${state.rods.serviceFactor}</ServiceFactor>
    <RodLengthForSteel>${state.rods.rodLengthSteel}</RodLengthForSteel>
    <RodLengthForFiberglass>${state.rods.rodLengthFiberglass}</RodLengthForFiberglass>
    <PolishedRodDiameter>${state.rods.polishedRodDiam}</PolishedRodDiameter>
    <RodFrictionCoefficient>${state.rods.rodFrictionCoeff}</RodFrictionCoefficient>
    <MoldedGuideFrictionRatio>${state.rods.moldedGuideFrictionRatio}</MoldedGuideFrictionRatio>
    <WheeledGuideFrictionRatio>${state.rods.wheeledGuideFrictionRatio}</WheeledGuideFrictionRatio>
    <MaxSideLoadForBaseRod>${state.rods.maxSideLoadBase}</MaxSideLoadForBaseRod>
    <MaxSideLoadForMoldedGuide>${state.rods.maxSideLoadMolded}</MaxSideLoadForMoldedGuide>
    <MaxSideLoadForWheeledGuide>${state.rods.maxSideLoadWheeled}</MaxSideLoadForWheeledGuide>
    <TaperCount>${t.length}</TaperCount>
    <TaperDiameterArray>${padArr(t.map((x) => x.diameter))}</TaperDiameterArray>
    <TaperLengthArray>${padArr(t.map((x) => x.length))}</TaperLengthArray>
    <TaperModulusArray>${padArr(t.map((x) => x.modulus))}</TaperModulusArray>
    <TaperMTSArray>${padArr(t.map((x) => x.mts))}</TaperMTSArray>
    <TaperWeightArray>${padArr(t.map((x) => x.weightPerFt))}</TaperWeightArray>
    <RodTypeArray>${padArr(t.map((x) => x.rodTypeId))}</RodTypeArray>
    <RodGuideTypeArray>${padArr(t.map((x) => x.guideType), 10, '')}</RodGuideTypeArray>
    <RodGuideWeightArray>${padArr(t.map((x) => x.guideWeight))}</RodGuideWeightArray>
    <DeviationDataCount>${sv.length}</DeviationDataCount>
    <MeasuredDepthArray>${sv.map((x) => x.md).join(':')}</MeasuredDepthArray>
    <InclinationFromVerticalArray>${sv.map((x) => x.inc).join(':')}</InclinationFromVerticalArray>
    <AzimuthFromNorthArray>${sv.map((x) => x.az).join(':')}</AzimuthFromNorthArray>
  </Case>
</INPRoot>`;
}

/**
 * Parses measured dynamometer card CSV/TXT (Position, Load per line).
 */
function parseDynoCsv(text) {
  const lines = String(text || '').trim().split(/\r?\n/);
  const pts = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cols = trimmed.split(/[,\t;\s]+/);
    if (cols.length < 2) continue;
    const x = parseFloat(cols[0]);
    const y = parseFloat(cols[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      pts.push({ pos: x, load: y });
    }
  }
  return pts;
}

  Object.assign(GRoD, { UNIT_SYSTEMS, fromEnglish, toEnglish, apiToSG, sgToAPI, parseINP6, parseRSDX, exportINP6, parseDynoCsv });
})(window.GRoD = window.GRoD || {});
