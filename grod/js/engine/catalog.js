(function (GRoD) {
  "use strict";
/**
 * GRoD_V02 / GRoD Engineering Catalogs & Presets
 * Rod grades (Steel + Fiberglass), Tubing EA & sizes, Pumping Unit Geometries,
 * Crank & Counterweight Catalogs (merged with units.json),
 * Generic NEMA D / Gas Engine motor curves, and Built-in Demo Cases.
 */

// Exact tubing OD / ID / EA from SROD:
//   TUBING_SIZE_KEY enum          (Lufkin.SROD.SRODSolver:1483-1494)
//   OutSideTubingSize()           (12604-12609)  -> od
//   GeneralFunctions.TBGInsideD() (5974-6018)    -> id
//   CalculateTubingStrech()       (17056-17085)  -> ea (anchor denominator)
// Keys 1..9 are SROD's, in enum order (1 = 2-1/16", 9 = 1.9").
const TUBING_CATALOG = [
  { key: 1, name: '2.0625" (2-1/16" EUE)', od: 2.0625, id: 1.751, ea: 28.00e6 },
  { key: 2, name: '2.375" (2-3/8" EUE)',   od: 2.375, id: 1.995, ea: 39.12e6 },
  { key: 3, name: '2.875" (2-7/8" EUE)',   od: 2.875, id: 2.441, ea: 54.36e6 },
  { key: 4, name: '3.500" (3-1/2" EUE)',   od: 3.500, id: 2.992, ea: 77.70e6 },
  { key: 5, name: '4.000" (4" OD)',        od: 4.000, id: 3.476, ea: 92.31e6 },
  { key: 6, name: '4.500" (4-1/2" OD)',    od: 4.500, id: 3.958, ea: 108.03e6 },
  { key: 7, name: '5.000" (5" OD)',        od: 5.000, id: 4.408, ea: 131.23e6 },
  { key: 8, name: '5.500" (5-1/2" OD)',    od: 5.500, id: 4.778, ea: 174.86e6 },
  { key: 9, name: '1.900" (1-1/2" EUE)',   od: 1.900, id: 1.610, ea: 23.90e6 },
];

/** SROD TUBING_SIZE_KEY from an outside diameter (nearest catalog OD, ties -> smaller). */
function tubingKeyFromOD(odIn) {
  const od = Number(odIn);
  if (!Number.isFinite(od) || od <= 0) return 3;
  let best = TUBING_CATALOG[2];
  let bestErr = Infinity;
  for (const t of TUBING_CATALOG) {
    const err = Math.abs(t.od - od);
    if (err < bestErr - 1e-9) { bestErr = err; best = t; }
  }
  return best.key;
}

// Standard steel/fiberglass diameters & weights in air (lb/ft)
const ROD_DIAMETERS = [
  { d: 0.500, label: '1/2" (0.500)',  steelWeight: 0.726, fgWeight: 0.24 },
  { d: 0.625, label: '5/8" (0.625)',  steelWeight: 1.135, fgWeight: 0.37 },
  { d: 0.750, label: '3/4" (0.750)',  steelWeight: 1.634, fgWeight: 0.53 },
  { d: 0.875, label: '7/8" (0.875)',  steelWeight: 2.224, fgWeight: 0.72 },
  { d: 1.000, label: '1" (1.000)',    steelWeight: 2.904, fgWeight: 0.94 },
  { d: 1.125, label: '1-1/8" (1.125)',steelWeight: 3.676, fgWeight: 1.19 },
  { d: 1.250, label: '1-1/4" (1.250)',steelWeight: 4.172, fgWeight: 1.48 },
  { d: 1.375, label: '1-3/8" (1.375)',steelWeight: 5.048, fgWeight: 1.80 },
  { d: 1.500, label: '1-1/2" (1.500)',steelWeight: 6.000, fgWeight: 2.15 },
  { d: 1.625, label: '1-5/8" (1.625)',steelWeight: 7.050, fgWeight: 2.52 },
  { d: 1.750, label: '1-3/4" (1.750)',steelWeight: 8.180, fgWeight: 2.92 },
  { d: 2.000, label: '2" (2.000)',    steelWeight: 10.68, fgWeight: 3.80 },
];

// Rod types extracted from RodLoadingPercentRating.htm & CalculateSTRodLoadAtServiceFactor / CalculateFiberglassRodLoading
// Enriched with Theta GSRoD StressMethod IDs (0..25), Poisson's ratio, and Buoyancy multipliers
const ROD_GRADES = [
  { id: 1,  name: 'API K',            isSteel: true,  mts: 85000,  modulus: 30.5, density: 491, cB3: 0.25,     cMin: 0.5625, rule: 'goodman',      stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 2,  name: 'API C',            isSteel: true,  mts: 90000,  modulus: 30.5, density: 491, cB3: 0.25,     cMin: 0.5625, rule: 'goodman',      stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 3,  name: 'API D',            isSteel: true,  mts: 115000, modulus: 30.5, density: 491, cB3: 0.25,     cMin: 0.5625, rule: 'goodman',      stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 4,  name: 'API D Special/HS', isSteel: true,  mts: 130000, modulus: 30.5, density: 491, cB3: 0.25,     cMin: 0.5625, rule: 'goodman',      stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 5,  name: 'NORRIS 90',        isSteel: true,  mts: 120000, modulus: 30.5, density: 491, cB3: 0.25,     cMin: 0.5625, rule: 'goodman',      stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 32, name: 'NORRIS 78',        isSteel: true,  mts: 120000, modulus: 30.5, density: 491, cB3: 0.25,     cMin: 0.5625, rule: 'goodman',      stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 6,  name: 'NORRIS 96',        isSteel: true,  mts: 135000, modulus: 30.5, density: 491, cB3: 1 / 2.8,  cMin: 0.375,  rule: 'norris97',     stressMethodId: 1,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 7,  name: 'NORRIS 97',        isSteel: true,  mts: 140000, modulus: 30.5, density: 491, cB3: 1 / 2.8,  cMin: 0.375,  rule: 'norris97',     stressMethodId: 1,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 8,  name: 'AOT 75',           isSteel: true,  mts: 115000, modulus: 30.5, density: 491, cB3: 0.25,     cMin: 0.5625, rule: 'goodman',      stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 9,  name: 'AOT 78',           isSteel: true,  mts: 125000, modulus: 30.5, density: 491, cB3: 0.25,     cMin: 0.5625, rule: 'goodman',      stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 10, name: 'AOT 97',           isSteel: true,  mts: 140000, modulus: 30.5, density: 491, cB3: 0.25,     cMin: 0.5625, rule: 'goodman',      stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 11, name: 'TENARIS D',        isSteel: true,  mts: 115000, modulus: 30.5, density: 491, cB3: 0.25,     cMin: 0.5625, rule: 'goodman',      stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 12, name: 'TENARIS MMS',      isSteel: true,  mts: 130000, modulus: 30.5, density: 491, cB3: 0.25,     cMin: 0.5625, rule: 'goodman',      stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 13, name: 'TENARIS PLUS',     isSteel: true,  mts: 135000, modulus: 30.5, density: 491, cB3: 1 / 2.8,  cMin: 0.375,  rule: 'tenaris_plus', stressMethodId: 1,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 14, name: 'TENARIS UHS',      isSteel: true,  mts: 145000, modulus: 30.5, density: 491, cB3: 1 / 2.8,  cMin: 0.375,  rule: 'tenaris_uhs',  stressMethodId: 1,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 15, name: 'AXELSON S-87',     isSteel: true,  mts: 130000, modulus: 30.5, density: 491, cB3: 0.25,     cMin: 0.5625, rule: 'goodman',      stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 16, name: 'WEATHERFORD ELECTRA', isSteel: true, mts: 140000, modulus: 30.5, density: 491, cB3: 0.3929, cMin: 0.2143, rule: 'electra',     stressMethodId: 3,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 17, name: 'EXCEED ED',        isSteel: true,  mts: 135000, modulus: 30.5, density: 491, cB3: 1 / 3.22, cMin: 0.200,  rule: 'exceed_ed',    stressMethodId: 18, poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 18, name: 'EXCEED EH',        isSteel: true,  mts: 150000, modulus: 30.5, density: 491, cB3: 1 / 2.62, cMin: 0.218,  rule: 'exceed_eh',    stressMethodId: 18, poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 19, name: 'JOHN CRANE',       isSteel: true,  mts: 140000, modulus: 30.5, density: 491, cB3: 0.320,    cMin: 0.420,  rule: 'john_crane',   stressMethodId: 1,  poissonsRatio: 0.30, buoyancyFactor: 1.07 },
  { id: 20, name: 'FIBERCOM (FG)',    isSteel: false, isFG: true, mts: 70000,  modulus: 6.3,  density: 130, cB3: 0, cMin: 0.7,  rule: 'fiberglass_20', stressMethodId: 15, poissonsRatio: 0.27, buoyancyFactor: 1.07 },
  { id: 21, name: 'FIBERFLEX (FG)',   isSteel: false, isFG: true, mts: 70000,  modulus: 7.2,  density: 130, cB3: 0, cMin: 0.65, rule: 'fiberglass_21', stressMethodId: 5,  poissonsRatio: 0.27, buoyancyFactor: 1.07 },
  { id: 23, name: 'FIBERGLASS TECH',  isSteel: false, isFG: true, mts: 75000,  modulus: 6.5,  density: 130, cB3: 0, cMin: 0.7,  rule: 'fiberglass_23', stressMethodId: 7,  poissonsRatio: 0.27, buoyancyFactor: 1.07 },
  { id: 26, name: 'MMFG EXROD (FG)',  isSteel: false, isFG: true, mts: 70000,  modulus: 6.8,  density: 130, cB3: 0, cMin: 0.65, rule: 'fiberglass_26', stressMethodId: 9,  poissonsRatio: 0.27, buoyancyFactor: 1.07 },
  { id: 27, name: 'DURAROD / PETROROD (FG)', isSteel: false, isFG: true, mts: 72000, modulus: 6.4, density: 130, cB3: 0, cMin: 0.68, rule: 'fiberglass_27', stressMethodId: 7, poissonsRatio: 0.27, buoyancyFactor: 1.07 },
  { id: 30, name: 'COROD D',          isSteel: true,  isCorod: true, mts: 115000, modulus: 30.5, density: 491, cB3: 0.25,    cMin: 0.5625, rule: 'goodman',  stressMethodId: 0,  poissonsRatio: 0.30, buoyancyFactor: 1.00 },
  { id: 31, name: 'COROD SE',         isSteel: true,  isCorod: true, mts: 135000, modulus: 30.5, density: 491, cB3: 1 / 3,   cMin: 0.5625, rule: 'corod_se', stressMethodId: 2,  poissonsRatio: 0.30, buoyancyFactor: 1.00 },
  { id: 73, name: 'METALMECANICA PLUS', isSteel: true, mts: 140000, modulus: 30.5, density: 491, cB3: 0.357,   cMin: 0.0,    rule: 'metal_plus',   stressMethodId: 10, poissonsRatio: 0.30, buoyancyFactor: 1.07 },
];

if (Array.isArray(GRoD.GSROD_ROD_GRADES)) {
  for (const xg of GRoD.GSROD_ROD_GRADES) {
    if (!ROD_GRADES.some((r) => r.id === xg.gsrodId)) {
      ROD_GRADES.push({
        id: xg.gsrodId,
        gsrodId: xg.gsrodId,
        name: `[GSRoD] ${xg.name}`,
        family: xg.family,
        isSteel: xg.isSteel,
        isFG: xg.isFG,
        isCF: xg.isCF,
        isCorod: xg.isCorod,
        isSinkerBar: xg.isSinkerBar,
        mts: xg.mts,
        modulus: xg.modulus,
        density: xg.density,
        poissonsRatio: xg.poissonsRatio,
        buoyancyFactor: xg.buoyancyFactor,
        stressMethodId: xg.stressMethodId,
        effAreaOverride: xg.effAreaOverride || null,
        effDiamOverride: xg.effDiamOverride || null,
        waveSpeedOverride: xg.waveSpeedOverride || null,
        cB3: xg.stressMethodId === 1 ? 1 / 2.8 : (xg.stressMethodId === 2 ? 1 / 3 : 0.25),
        cMin: xg.stressMethodId === 1 ? 0.375 : 0.5625,
        rule: `sm_${xg.stressMethodId}`,
      });
    }
  }
}

function findRodGrade(id) {
  const numId = Number(id);
  return ROD_GRADES.find((g) => g.id === numId || g.gsrodId === numId) || ROD_GRADES[2]; // default API D
}

function defaultWeightPerFt(diameter, isSteel = true, rodTypeId = null) {
  const hw = GRoD.GSROD_HARDCODED_WEIGHTS;
  if (hw && rodTypeId != null) {
    const g = findRodGrade(rodTypeId);
    const gid = g.gsrodId || g.id;
    let tbl = null;
    if (g.isCorod || gid === 30 || gid === 31 || (gid >= 12545 && gid <= 13057)) tbl = hw.Corod_SE_and_R;
    else if (gid === 21 || [16385, 16389, 16390, 16391, 16398].includes(gid)) tbl = hw.Fiberflex_16385_16389_16390_16391_WFTADV_16398;
    else if (gid === 16386) tbl = hw.PetroRod_16386;
    else if (gid === 16387) tbl = hw.NorrisFG_16387;
    else if (gid === 16388) tbl = hw.Durarod_16388;
    else if (gid === 16393) tbl = hw.Fiberod_and_CCR_16393;
    if (tbl) {
      const hit = tbl.find((x) => Math.abs(x.diameter_in - diameter) < 0.02);
      if (hit && hit.weight_lb_per_ft) return hit.weight_lb_per_ft;
    }
    if (g.isCF || gid === 28672 || gid === 28673) {
      const areaCf = 0.7853982 * diameter * diameter;
      return areaCf * ((g.density || 100) / 144);
    }
  }
  const area = 0.7853982 * diameter * diameter;
  if (isSteel) {
    const hit = ROD_DIAMETERS.find((r) => Math.abs(r.d - diameter) < 0.01);
    if (hit) return hit.steelWeight;
    return area * (491 / 144) * 1.07;
  }
  const hit = ROD_DIAMETERS.find((r) => Math.abs(r.d - diameter) < 0.01);
  return hit ? hit.fgWeight : area * (130 / 144) * 1.07;
}

const ROD_GUIDE_CATALOG = Array.isArray(GRoD.GSROD_ROD_GUIDES) && GRoD.GSROD_ROD_GUIDES.length > 0
  ? GRoD.GSROD_ROD_GUIDES
  : [
      { id: 0, enumName: 'NoGuide', name: 'No Guide (Bare Rod)', mu: 0.20, maxSideLb: null },
      { id: 1, enumName: 'MOLDED', name: 'Molded Guide', mu: 0.25, maxSideLb: null },
      { id: 2, enumName: 'WHEELED', name: 'Wheeled Guide', mu: 0.22, maxSideLb: null },
    ];

function findRodGuide(codeOrId) {
  if (codeOrId == null || codeOrId === '') return ROD_GUIDE_CATALOG[0];
  const n = Number(codeOrId);
  if (Number.isFinite(n)) {
    const byId = ROD_GUIDE_CATALOG.find((g) => g.id === n);
    if (byId) return byId;
  }
  const s = String(codeOrId).trim().toUpperCase();
  const exact = ROD_GUIDE_CATALOG.find((g) => g.enumName.toUpperCase() === s || g.name.toUpperCase() === s);
  if (exact) return exact;
  if (s === 'N' || s.startsWith('N -') || s === 'NO' || s === 'NONE' || s === 'BARE') return ROD_GUIDE_CATALOG[0];
  if (s === 'W' || s.startsWith('WHEELED')) return ROD_GUIDE_CATALOG.find((g) => g.id === 2) || ROD_GUIDE_CATALOG[0];
  if (s === 'M' || s === 'G' || s.startsWith('MOLDED')) return ROD_GUIDE_CATALOG.find((g) => g.id === 1) || ROD_GUIDE_CATALOG[0];
  return ROD_GUIDE_CATALOG.find((g) => g.name.toUpperCase().includes(s)) || ROD_GUIDE_CATALOG[0];
}

/**
 * Verified Counterweight Catalog (Replaced with exact units.json data)
 * weightLb / weight in lbs, armLength in inches (max effective arm from crankshaft center)
 */
const COUNTERWEIGHT_CATALOG = [
  { id: 'None',       cwType: 'None',       label: 'None (0 lb)',                weightLb: 0,    weight: 0,    armLength: 0 },
  { id: '1RO',        cwType: '1RO',        label: '1RO (2,075 lb, Arm 52")',    weightLb: 2075, weight: 2075, armLength: 52 },
  { id: '2RO',        cwType: '2RO',        label: '2RO (1,708 lb, Arm 48")',    weightLb: 1708, weight: 1708, armLength: 48 },
  { id: 'ORO',        cwType: 'ORO',        label: 'ORO (3,397 lb, Arm 64")',    weightLb: 3397, weight: 3397, armLength: 64 },
  { id: 'OORO',       cwType: 'OORO',       label: 'OORO (3,894 lb, Arm 64")',   weightLb: 3894, weight: 3894, armLength: 64 },
  { id: 'OOROL',      cwType: 'OOROL',      label: 'OOROL (4,989 lb, Arm 66")',  weightLb: 4989, weight: 4989, armLength: 66 },
  { id: 'WMA30',      cwType: 'WMA30',      label: 'WMA30 (6,620 lb, Arm 55.5")',weightLb: 6620, weight: 6620, armLength: 55.5 },
  { id: 'WMA30+WX05', cwType: 'WMA30+WX05', label: 'WMA30+WX05 (7,740 lb, Arm 55.5")', weightLb: 7740, weight: 7740, armLength: 55.5 },
  { id: '1RO+S',      cwType: '1RO+S',      label: '1RO+S (2,713 lb, Arm 52")',  weightLb: 2713, weight: 2713, armLength: 52 },
  { id: '2RO+S',      cwType: '2RO+S',      label: '2RO+S (2,320 lb, Arm 48")',  weightLb: 2320, weight: 2320, armLength: 48 },
  { id: 'ORO+S',      cwType: 'ORO+S',      label: 'ORO+S (4,525 lb, Arm 64")',  weightLb: 4525, weight: 4525, armLength: 64 },
  { id: 'OORO+S',     cwType: 'OORO+S',     label: 'OORO+S (5,022 lb, Arm 64")', weightLb: 5022, weight: 5022, armLength: 64 },
  { id: 'OOROL+S',    cwType: 'OOROL+S',    label: 'OOROL+S (6,434 lb, Arm 66")',weightLb: 6434, weight: 6434, armLength: 66 },
];

function buildMasterWeights(crankLengthIn) {
  return COUNTERWEIGHT_CATALOG.map((cw) => ({
    id: cw.id,
    cwType: cw.cwType,
    label: cw.label,
    weightLb: cw.weightLb,
    armLength: cw.armLength,
    cgFromEndIn: cw.armLength > 0 ? Math.max(0, +(crankLengthIn - cw.armLength).toFixed(2)) : 0,
  }));
}

const DEFAULT_AUX_WEIGHTS = [
  { id: 'None', label: 'None (Included in +S / +WX05)', weightLb: 0, armLength: 0, cgFromEndIn: 0 },
];

/**
 * Crank Types & Counterweights (Merged with exact units.json cranks & verified counterweights)
 */
const CRANK_CATALOG = [
  {
    id: '64110B',
    name: '64110B (Small Conv)',
    crankMomentM: 48,
    crankEffect: 48000,
    crankLengthIn: 64,
    crankInertia: 42000,
    masterWeights: buildMasterWeights(64),
    auxWeights: DEFAULT_AUX_WEIGHTS,
  },
  {
    id: '74110B',
    name: '74110B (Med Conv 228-320)',
    crankMomentM: 68,
    crankEffect: 68000,
    crankLengthIn: 74,
    crankInertia: 98000,
    masterWeights: buildMasterWeights(74),
    auxWeights: DEFAULT_AUX_WEIGHTS,
  },
  {
    id: '8495B',
    name: '8495B (Conv 320-456)',
    crankMomentM: 324.456,
    crankEffect: 324456,
    crankLengthIn: 96,
    crankInertia: 165000,
    masterWeights: buildMasterWeights(96),
    auxWeights: DEFAULT_AUX_WEIGHTS,
  },
  {
    id: '94110B',
    name: '94110B (Std Conv 640-912)',
    crankMomentM: 470.810,
    crankEffect: 470810,
    crankLengthIn: 110,
    crankInertia: 215000,
    masterWeights: buildMasterWeights(110),
    auxWeights: DEFAULT_AUX_WEIGHTS,
  },
  {
    id: '106110C',
    name: '106110C (Heavy Conv 1280)',
    crankMomentM: 511.771,
    crankEffect: 511771,
    crankLengthIn: 110,
    crankInertia: 480000,
    masterWeights: buildMasterWeights(110),
    auxWeights: DEFAULT_AUX_WEIGHTS,
  },
  {
    id: 'GRC120',
    name: 'GRC120 (SLS 912)',
    crankMomentM: 511.470,
    crankEffect: 511470,
    crankLengthIn: 110,
    crankInertia: 440000,
    masterWeights: buildMasterWeights(110),
    auxWeights: DEFAULT_AUX_WEIGHTS,
  },
  {
    id: 'GRC120D',
    name: 'GRC120D (LLS 1280)',
    crankMomentM: 511.470,
    crankEffect: 511470,
    crankLengthIn: 110,
    crankInertia: 480000,
    masterWeights: buildMasterWeights(110),
    auxWeights: DEFAULT_AUX_WEIGHTS,
  },
  {
    id: '114142',
    name: '114142 (Heavy Conv / Mark II 640)',
    crankMomentM: 145,
    crankEffect: 145000,
    crankLengthIn: 102,
    crankInertia: 360000,
    masterWeights: buildMasterWeights(102),
    auxWeights: DEFAULT_AUX_WEIGHTS,
  },
  {
    id: '144174',
    name: '144174 (Extra Heavy 912-1280)',
    crankMomentM: 215,
    crankEffect: 215000,
    crankLengthIn: 120,
    crankInertia: 520000,
    masterWeights: buildMasterWeights(120),
    auxWeights: DEFAULT_AUX_WEIGHTS,
  },
];

/**
 * UnitType enum matching Lufkin.ReducerTorque / GRoDCalculationSolver:
 * 1 = Conventional, 2 = Mark II, 3 = Air Balanced, 4 = Rotaflex, 5 = Strap Jack, 6 = Hydraulic
 */
const PUMPING_UNITS = [
  {
    id: 'C-114-143-64',
    name: 'Lufkin C-114D-143-64 (Conventional)',
    unitType: 1, crankId: '64110B',
    reducerRating: 114, structureRating: 14300, stroke: 64,
    strokes: [64, 54, 44],
    crankHoles: [{ hole: 1, stroke: 64, R: 28.96 }, { hole: 2, stroke: 54, R: 24.63 }, { hole: 3, stroke: 44, R: 20.19 }],
    A: 84.0, C: 78.0, I: 78.0, P: 92.0, K: 120.0, R: 28.96,
    phaseAngleDeg: 0, SU: -350, beamWeight: 0, artInertia: 95000, crankInertia: 42000, slowSpeedInertia: 3100, gearRatio: 30.12, isHGCurved: false,
  },
  {
    id: 'C-160-173-86',
    name: 'Lufkin C-160D-173-86 (Conventional)',
    unitType: 1, crankId: '74110B',
    reducerRating: 160, structureRating: 17300, stroke: 86,
    strokes: [86, 74, 62],
    crankHoles: [{ hole: 1, stroke: 86, R: 36.57 }, { hole: 2, stroke: 74, R: 31.69 }, { hole: 3, stroke: 62, R: 26.70 }],
    A: 110.0, C: 96.0, I: 96.0, P: 114.0, K: 146.0, R: 36.57,
    phaseAngleDeg: 0, SU: -450, beamWeight: 0, artInertia: 155000, crankInertia: 74000, slowSpeedInertia: 4200, gearRatio: 30.12, isHGCurved: false,
  },
  {
    id: 'C-228-213-86',
    name: 'Lufkin C-228D-213-86 (Conventional)',
    unitType: 1, crankId: '74110B',
    reducerRating: 228,
    structureRating: 21300,
    stroke: 86,
    strokes: [86, 74, 64, 54],
    crankHoles: [
      { hole: 1, stroke: 86, R: 36.59 },
      { hole: 2, stroke: 74, R: 31.70 },
      { hole: 3, stroke: 64, R: 27.55 },
      { hole: 4, stroke: 54, R: 23.34 },
    ],
    A: 110.0, C: 96.05, I: 96.0, P: 114.0, K: 146.15, R: 36.59,
    phaseAngleDeg: 0, SU: -500, beamWeight: 0, artInertia: 185000, crankInertia: 98000, slowSpeedInertia: 5500, gearRatio: 30.12, isHGCurved: false,
  },
  {
    id: 'C-320-256-120',
    name: 'Lufkin C-320D-256-120 (Conventional)',
    unitType: 1, crankId: '94110B',
    reducerRating: 320,
    structureRating: 25600,
    stroke: 120,
    strokes: [120, 102, 86, 74],
    crankHoles: [
      { hole: 1, stroke: 120, R: 45.24 },
      { hole: 2, stroke: 102, R: 38.76 },
      { hole: 3, stroke: 86, R: 32.86 },
      { hole: 4, stroke: 74, R: 28.37 },
    ],
    A: 155.0, C: 120.0, I: 120.0, P: 144.0, K: 186.0, R: 45.24,
    phaseAngleDeg: 0, SU: -800, beamWeight: 0, artInertia: 420000, crankInertia: 165000, slowSpeedInertia: 8900, gearRatio: 30.12, isHGCurved: false,
  },
  {
    id: 'LC320-305-100',
    unitKey: 'LC-320',
    name: 'LC320-305-100 WITH 8495B CRANKS (Conventional)',
    unitType: 1, crankId: '8495B',
    reducerRating: 320,
    structureRating: 30500,
    stroke: 100,
    strokes: [100, 85, 71, 57],
    crankHoles: [
      { hole: 1, stroke: 100, R: 42 },
      { hole: 2, stroke: 85, R: 36 },
      { hole: 3, stroke: 71, R: 30 },
      { hole: 4, stroke: 57, R: 24 },
    ],
    A: 129.0, C: 111.07, I: 111.0, P: 132.0, K: 175.55, R: 42.0,
    crankEffect: 325000, crankLength: 96,
    phaseAngleDeg: 0, SU: 550, beamWeight: 550, artInertia: 420000, crankInertia: 165000, slowSpeedInertia: 8900, gearRatio: 30.12, isHGCurved: false,
  },
  {
    id: 'LC456-256-120',
    name: 'Lufkin C-456D-256-120 (Conventional)',
    unitType: 1, crankId: '94110B',
    reducerRating: 456,
    structureRating: 25600,
    stroke: 120,
    strokes: [120, 104, 88, 74],
    crankHoles: [
      { hole: 1, stroke: 120, R: 45.23 },
      { hole: 2, stroke: 104, R: 39.48 },
      { hole: 3, stroke: 88, R: 33.60 },
      { hole: 4, stroke: 74, R: 28.37 },
    ],
    A: 155.0, C: 120.0, I: 120.0, P: 144.0, K: 186.5, R: 45.23,
    phaseAngleDeg: 0, SU: -900, beamWeight: 0, artInertia: 510000, crankInertia: 210000, slowSpeedInertia: 12500, gearRatio: 29.88, isHGCurved: false,
  },
  {
    id: 'LC-456D-256-120',
    unitKey: 'C-456',
    name: 'LC-456D-256-120 w/ 8495B Cranks (Conventional)',
    unitType: 1, crankId: '8495B',
    reducerRating: 456,
    structureRating: 25600,
    stroke: 120,
    strokes: [120, 102, 84, 67.6],
    crankHoles: [
      { hole: 1, stroke: 120, R: 42 },
      { hole: 2, stroke: 102, R: 36 },
      { hole: 3, stroke: 84, R: 30 },
      { hole: 4, stroke: 67.6, R: 24 },
    ],
    A: 155.0, C: 111.07, I: 111.0, P: 132.0, K: 175.6, R: 42.0,
    crankEffect: 324456, crankLength: 96,
    phaseAngleDeg: 0, SU: 55, beamWeight: 146, artInertia: 510000, crankInertia: 165000, slowSpeedInertia: 12500, gearRatio: 29.88, isHGCurved: false,
  },
  {
    id: 'LC456-256-144',
    name: 'Lufkin C-456D-256-144 (Conventional)',
    unitType: 1, crankId: '94110B',
    reducerRating: 456,
    structureRating: 25600,
    stroke: 145.9,
    strokes: [145.9, 126, 106, 86],
    crankHoles: [
      { hole: 1, stroke: 145.9, R: 47.10 },
      { hole: 2, stroke: 126, R: 41.04 },
      { hole: 3, stroke: 106, R: 34.77 },
      { hole: 4, stroke: 86, R: 28.37 },
    ],
    A: 180.0, C: 120.0, I: 120.0, P: 144.0, K: 189.0, R: 47.10,
    phaseAngleDeg: 0, SU: -950, beamWeight: 0, artInertia: 620000, crankInertia: 215000, slowSpeedInertia: 12500, gearRatio: 29.88, isHGCurved: false,
  },
  {
    id: 'LC-640D-305-144',
    unitKey: 'C-640',
    name: 'LC-640D-305-144 w/ 94110B Cranks (Conventional)',
    unitType: 1, crankId: '94110B',
    reducerRating: 640,
    structureRating: 30500,
    stroke: 144,
    strokes: [144, 126, 106, 88],
    crankHoles: [
      { hole: 1, stroke: 144, R: 47 },
      { hole: 2, stroke: 126, R: 41 },
      { hole: 3, stroke: 106, R: 35 },
      { hole: 4, stroke: 88, R: 28.5 },
    ],
    A: 180.0, C: 120.08, I: 120.0, P: 144.5, K: 191.3, R: 47.0,
    crankEffect: 470810, crankLength: 110,
    phaseAngleDeg: 0, SU: -520, beamWeight: 173, artInertia: 840000, crankInertia: 215000, slowSpeedInertia: 19500, gearRatio: 29.55, isHGCurved: false,
  },
  {
    id: 'C-640-365-144',
    name: 'Lufkin C-640D-365-144 (Conventional)',
    unitType: 1, crankId: '114142',
    reducerRating: 640, structureRating: 36500, stroke: 144,
    strokes: [144, 126, 108, 90],
    crankHoles: [{ hole: 1, stroke: 144, R: 46.53 }, { hole: 2, stroke: 126, R: 41.04 }, { hole: 3, stroke: 108, R: 35.40 }, { hole: 4, stroke: 90, R: 29.66 }],
    A: 180.0, C: 120.0, I: 120.0, P: 144.0, K: 189.0, R: 46.53,
    phaseAngleDeg: 0, SU: -1150, beamWeight: 0, artInertia: 840000, crankInertia: 350000, slowSpeedInertia: 19500, gearRatio: 29.55, isHGCurved: false,
  },
  {
    id: 'LC-912D-365-168',
    unitKey: 'C-912',
    name: 'LC-912D-365-168 w/ 94110B Cranks (Conventional)',
    unitType: 1, crankId: '94110B',
    reducerRating: 912,
    structureRating: 36500,
    stroke: 168,
    strokes: [168, 144, 124, 102],
    crankHoles: [
      { hole: 1, stroke: 168, R: 47 },
      { hole: 2, stroke: 144, R: 41 },
      { hole: 3, stroke: 124, R: 35 },
      { hole: 4, stroke: 102, R: 28.5 },
    ],
    A: 210.0, C: 120.03, I: 120.0, P: 148.5, K: 192.88, R: 47.0,
    crankEffect: 470810, crankLength: 110,
    phaseAngleDeg: 0, SU: -1500, beamWeight: 221, artInertia: 1250000, crankInertia: 380000, slowSpeedInertia: 28000, gearRatio: 29.74, isHGCurved: false,
  },
  {
    id: 'LC912-365-168',
    name: 'Lufkin C-912D-365-168 Benchmark (Conventional)',
    unitType: 1, crankId: '94110B',
    reducerRating: 912,
    structureRating: 36500,
    stroke: 168.0,
    strokes: [168.0, 146.5, 125.0, 105.0],
    crankHoles: [
      { hole: 1, stroke: 168.0, R: 55.90 },
      { hole: 2, stroke: 146.5, R: 49.12 },
      { hole: 3, stroke: 125.0, R: 42.18 },
      { hole: 4, stroke: 105.0, R: 35.62 },
    ],
    A: 210.0, C: 144.0, I: 144.0, P: 171.0, K: 224.0, R: 55.90,
    // SROD ISIS-05 and HAZEM-N01 reports imply 28.69:1 from overall ratio / sheave ratio.
    phaseAngleDeg: 0, SU: -1450, beamWeight: 0, artInertia: 1250000, crankInertia: 380000, slowSpeedInertia: 28000, gearRatio: 28.69, isHGCurved: false,
  },
  {
    id: 'LC912-365-168-144',
    name: 'Lufkin C-912D-365-168 w/ 144174 Cranks (Conventional)',
    unitType: 1, crankId: '144174',
    reducerRating: 912,
    structureRating: 36500,
    stroke: 169.4,
    strokes: [169.4, 144, 120, 100],
    crankHoles: [
      { hole: 1, stroke: 169.4, R: 56.34 },
      { hole: 2, stroke: 144, R: 48.33 },
      { hole: 3, stroke: 120, R: 40.55 },
      { hole: 4, stroke: 100, R: 33.95 },
    ],
    A: 210.0, C: 144.0, I: 144.0, P: 171.0, K: 224.0, R: 56.34,
    phaseAngleDeg: 0, SU: -1450, beamWeight: 0, artInertia: 1250000, crankInertia: 440000, slowSpeedInertia: 28000, gearRatio: 29.74, isHGCurved: false,
  },
  {
    id: 'SLSC912D-365-168',
    unitKey: 'SLS-912',
    name: 'SLSC912D-365-168 w/ GRC120 Cranks (Conventional)',
    unitType: 1, crankId: 'GRC120',
    reducerRating: 912,
    structureRating: 36500,
    stroke: 169.70,
    strokes: [169.70, 140.82, 112.83],
    crankHoles: [
      { hole: 1, stroke: 169.70, R: 47.09 },
      { hole: 2, stroke: 140.82, R: 39.49 },
      { hole: 3, stroke: 112.83, R: 31.89 },
    ],
    A: 210.04, C: 120.31, I: 120.0, P: 148.5, K: 192.84, R: 47.09,
    crankEffect: 511470, crankLength: 110,
    phaseAngleDeg: 0, SU: -1400, beamWeight: 0, artInertia: 1250000, crankInertia: 440000, slowSpeedInertia: 28000, gearRatio: 29.74, isHGCurved: false,
  },
  {
    id: 'LC-1280D-427-192',
    unitKey: 'C-1280',
    name: 'LC-1280D-427-192 w/ 106110C Cranks (Conventional)',
    unitType: 1, crankId: '106110C',
    reducerRating: 1280,
    structureRating: 42700,
    stroke: 192,
    strokes: [192, 166, 139, 113],
    crankHoles: [
      { hole: 1, stroke: 192, R: 53 },
      { hole: 2, stroke: 166, R: 46 },
      { hole: 3, stroke: 139, R: 39 },
      { hole: 4, stroke: 113, R: 32 },
    ],
    A: 210.0, C: 120.03, I: 120.0, P: 172.5, K: 212.19, R: 53.0,
    crankEffect: 511771, crankLength: 110,
    phaseAngleDeg: 0, SU: -995, beamWeight: 247, artInertia: 1850000, crankInertia: 480000, slowSpeedInertia: 38000, gearRatio: 29.50, isHGCurved: false,
  },
  {
    id: 'LLSC-1280D-427-192',
    unitKey: 'LLS-1280',
    name: 'LLSC-1280D-427-192 w/ GRC120D Cranks (Conventional)',
    unitType: 1, crankId: 'GRC120D',
    reducerRating: 1280,
    structureRating: 42700,
    stroke: 192.56,
    strokes: [192.56, 159.59, 127.93, 97.16],
    crankHoles: [
      { hole: 1, stroke: 192.56, R: 52.95 },
      { hole: 2, stroke: 159.59, R: 44.49 },
      { hole: 3, stroke: 127.93, R: 36.02 },
      { hole: 4, stroke: 97.16, R: 27.56 },
    ],
    A: 210.04, C: 120.31, I: 120.0, P: 172.44, K: 212.2, R: 52.95,
    crankEffect: 511470, crankLength: 110,
    phaseAngleDeg: 0, SU: -2070, beamWeight: 309.127, artInertia: 1850000, crankInertia: 480000, slowSpeedInertia: 38000, gearRatio: 29.50, isHGCurved: false,
  },
  {
    id: 'C-1280-365-192',
    name: 'Lufkin C-1280D-365-192 (Conventional)',
    unitType: 1, crankId: '144174',
    reducerRating: 1280, structureRating: 36500, stroke: 192,
    strokes: [192, 168, 144, 120],
    crankHoles: [{ hole: 1, stroke: 192, R: 60.56 }, { hole: 2, stroke: 168, R: 53.39 }, { hole: 3, stroke: 144, R: 46.05 }, { hole: 4, stroke: 120, R: 38.57 }],
    A: 240.0, C: 156.0, I: 156.0, P: 188.0, K: 245.0, R: 60.56,
    phaseAngleDeg: 0, SU: -1750, beamWeight: 0, artInertia: 1850000, crankInertia: 580000, slowSpeedInertia: 38000, gearRatio: 29.50, isHGCurved: false,
  },
  {
    id: 'EG-456-256-144',
    name: 'Enhanced Geometry EG-456-256-144 (HG Curved)',
    unitType: 1, crankId: '94110B',
    reducerRating: 456, structureRating: 25600, stroke: 145.9,
    strokes: [145.9, 126, 106, 86],
    crankHoles: [{ hole: 1, stroke: 145.9, R: 47.10 }, { hole: 2, stroke: 126, R: 41.04 }, { hole: 3, stroke: 106, R: 34.77 }, { hole: 4, stroke: 86, R: 28.37 }],
    A: 180.0, C: 120.0, I: 120.0, P: 144.0, K: 189.0, R: 47.10,
    phaseAngleDeg: -10.0, SU: -800, beamWeight: 1800, artInertia: 620000, crankInertia: 225000, slowSpeedInertia: 12500, gearRatio: 29.88, isHGCurved: true, hgB: 28, hgD: 120,
  },
  {
    id: 'M-456-256-120',
    name: 'Lufkin M-456D-256-120 (Mark II)',
    unitType: 2, crankId: '94110B',
    reducerRating: 456, structureRating: 25600, stroke: 120,
    strokes: [120, 104, 88],
    crankHoles: [{ hole: 1, stroke: 120, R: 40.80 }, { hole: 2, stroke: 104, R: 35.42 }, { hole: 3, stroke: 88, R: 30.01 }],
    A: 224.0, C: 162.0, I: 112.0, P: 168.0, K: 192.0, R: 40.80,
    phaseAngleDeg: -18.0, SU: 1500, beamWeight: 0, artInertia: 920000, crankInertia: 240000, slowSpeedInertia: 12500, gearRatio: 29.88, isHGCurved: false,
  },
  {
    id: 'LM640-305-144',
    name: 'Lufkin M-640D-305-144 (Mark II)',
    unitType: 2, crankId: '114142',
    reducerRating: 640,
    structureRating: 30500,
    stroke: 144.1,
    strokes: [144.1, 125, 106, 88],
    crankHoles: [
      { hole: 1, stroke: 144.1, R: 48.13 },
      { hole: 2, stroke: 125, R: 41.82 },
      { hole: 3, stroke: 106, R: 35.51 },
      { hole: 4, stroke: 88, R: 29.51 },
    ],
    A: 266.0, C: 189.0, I: 120.0, P: 196.0, K: 224.0, R: 48.13,
    phaseAngleDeg: -18.0, SU: 1850, beamWeight: 0, artInertia: 1420000, crankInertia: 360000, slowSpeedInertia: 19500, gearRatio: 29.55, isHGCurved: false,
  },
  {
    id: 'M-912-365-168',
    name: 'Lufkin M-912D-365-168 (Mark II)',
    unitType: 2, crankId: '144174',
    reducerRating: 912, structureRating: 36500, stroke: 168,
    strokes: [168, 144, 120],
    crankHoles: [{ hole: 1, stroke: 168, R: 55.75 }, { hole: 2, stroke: 144, R: 47.87 }, { hole: 3, stroke: 120, R: 39.95 }],
    A: 305.0, C: 216.0, I: 136.0, P: 220.0, K: 252.0, R: 55.75,
    phaseAngleDeg: -18.0, SU: 2400, beamWeight: 0, artInertia: 1950000, crankInertia: 510000, slowSpeedInertia: 28000, gearRatio: 29.74, isHGCurved: false,
  },
  {
    id: 'A-640-365-144',
    name: 'Lufkin A-640D-365-144 (Air Balanced)',
    unitType: 3, crankId: '74110B',
    reducerRating: 640, structureRating: 36500, stroke: 144,
    strokes: [144, 120, 96],
    crankHoles: [{ hole: 1, stroke: 144, R: 49.27 }, { hole: 2, stroke: 120, R: 41.35 }, { hole: 3, stroke: 96, R: 33.26 }],
    A: 182.0, C: 128.0, I: 120.0, P: 162.0, K: 196.0, R: 49.27,
    phaseAngleDeg: 0, SU: 900, beamWeight: 0, artInertia: 820000, crankInertia: 65000, slowSpeedInertia: 19500, gearRatio: 29.55, isHGCurved: false, airAreaIn2: 78.54, airUnbalanceM: 450, pAirMax: 210, pAirMin: 125,
  },
  {
    id: 'AC912-365-144',
    name: 'Lufkin A-912D-365-144 (Air Balanced)',
    unitType: 3,
    reducerRating: 912,
    structureRating: 36500,
    stroke: 144.1,
    strokes: [144.1, 120, 96, 74],
    crankHoles: [
      { hole: 1, stroke: 144.1, R: 49.30 },
      { hole: 2, stroke: 120, R: 41.35 },
      { hole: 3, stroke: 96, R: 33.26 },
      { hole: 4, stroke: 74, R: 25.74 },
    ],
    A: 182.0, C: 128.0, I: 120.0, P: 162.0, K: 196.0, R: 49.30,
    phaseAngleDeg: 0, SU: 950, beamWeight: 0, artInertia: 940000, crankInertia: 80000, slowSpeedInertia: 28000, gearRatio: 29.74, isHGCurved: false,
    airAreaIn2: 78.54, airUnbalanceM: 450, pAirMax: 230, pAirMin: 135,
  },
  {
    id: 'RM900-365-288',
    name: 'Rotaflex M900-365-288 (Long Stroke)',
    unitType: 4,
    reducerRating: 900,
    structureRating: 36500,
    stroke: 288,
    strokes: [288],
    crankHoles: [{ hole: 1, stroke: 288, R: 18.0 }],
    A: 100, C: 100, I: 100, P: 100, K: 100, R: 18,
    phaseAngleDeg: 0, SU: 0, beamWeight: 0, artInertia: 0, crankInertia: 0, slowSpeedInertia: 25000, gearRatio: 30.0,
    sprocketRadiusFt: 1.5, distSprocketCentersFt: 20.858, weightBoxWeight: 18500, beltWeightPerFt: 25.0, chainWeightPerFt: 32.0, drumInertia: 12000, counterweightInertia: 480000,
  },
  {
    id: 'SJ456-256-168',
    name: 'Strap Jack SJ-456-256-168',
    unitType: 5,
    reducerRating: 456,
    structureRating: 25600,
    stroke: 168,
    strokes: [168, 144, 120],
    crankHoles: [
      { hole: 1, stroke: 168, R: 84.0 },
      { hole: 2, stroke: 144, R: 72.0 },
      { hole: 3, stroke: 120, R: 60.0 },
    ],
    A: 180, C: 120, I: 120, P: 144, K: 190, R: 84.0,
    phaseAngleDeg: 0, SU: 0, beamWeight: 0, artInertia: 0, crankInertia: 220000, slowSpeedInertia: 12500, gearRatio: 29.88,
  },
  {
    id: 'HYD-300-240',
    name: 'Hydraulic Unit HYD-300-240',
    unitType: 6,
    reducerRating: 999,
    structureRating: 30000,
    stroke: 240,
    strokes: [240, 180, 144],
    crankHoles: [
      { hole: 1, stroke: 240, R: 120 },
      { hole: 2, stroke: 180, R: 90 },
      { hole: 3, stroke: 144, R: 72 },
    ],
    A: 100, C: 100, I: 100, P: 100, K: 100, R: 120,
    phaseAngleDeg: 0, SU: 0, beamWeight: 0, artInertia: 0, crankInertia: 0, slowSpeedInertia: 0, gearRatio: 1,
  },
];

function _defaultCatalogUnit() {
  return PUMPING_UNITS.find((u) => u.id === 'LC640-305-144' || u.id === 'LC-640D-305-144') || PUMPING_UNITS[0];
}

function _findSuiteDBSpecialUnit(norm) {
  const DB = typeof window !== 'undefined' ? window.SuiteDB : null;
  if (!DB || !Array.isArray(DB.units) || !norm) return null;
  const cleanNorm = (s) => String(s || '').replace(/\*.*$/, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const match = DB.units.find((u) => {
    if (Number(u.unitType) !== 4) return false;
    return cleanNorm(u.unitId) === norm || cleanNorm(u.desc) === norm;
  });
  if (!match) return null;
  const sprocketRadiusFt = Number(match.dimR4) > 0 ? Number(match.dimR4) : 1.5;
  const strokeIn = Number(match.maxStroke) > 0 ? Number(match.maxStroke) : 288;
  const distSprocketCentersFt = Number(match.phaseAngle) > 0
    ? Number(match.phaseAngle)
    : Math.max(4, strokeIn / 12 - 2 * sprocketRadiusFt);
  return {
    id: match.desc || match.unitId,
    unitKey: match.unitId,
    name: match.desc || match.unitId,
    mfr: match.mfr || '',
    unitType: 4,
    reducerRating: Number(match.reducerRating) || 320,
    structureRating: Number(match.structureRating) || 36000,
    stroke: strokeIn,
    strokes: [strokeIn],
    crankHoles: [{ hole: 1, stroke: strokeIn, R: sprocketRadiusFt * 12 }],
    A: Number(match.A) || 100,
    C: Number(match.C) || 100,
    I: Number(match.I) || 100,
    P: Number(match.P) || 100,
    K: Number(match.K) || 100,
    R: sprocketRadiusFt * 12,
    phaseAngleDeg: 0,
    SU: Number(match.structureUnbalance) || 0,
    beamWeight: 0,
    artInertia: Number(match.articulatingInertia) || 0,
    crankInertia: Number(match.crankInertia) || 0,
    slowSpeedInertia: Number(match.slowGearInertia) || 0,
    gearRatio: Number(match.reducerSpeedRatio) || 30.0,
    sprocketRadiusFt,
    distSprocketCentersFt,
    weightBoxWeight: 18500,
    beltWeightPerFt: 25.0,
    chainWeightPerFt: 32.0,
    drumInertia: 12000,
    counterweightInertia: 480000,
    dbRecordId: match.id,
    dbSource: 'suite-db-special',
  };
}

function findUnitById(id) {
  if (!id) return _defaultCatalogUnit();
  const norm = id.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const exact = PUMPING_UNITS.find(
    (u) =>
      u.id.toUpperCase().replace(/[^A-Z0-9]/g, '') === norm ||
      (u.unitKey && u.unitKey.toUpperCase().replace(/[^A-Z0-9]/g, '') === norm)
  );
  if (exact) return exact;
  // Match optional API 'D' gear-reducer suffix when running without SuiteDB (e.g. LC640-305-144 -> LC-640D-305-144)
  const normNoD = norm.replace(/(\d)D(?=\d)/g, '$1');
  const dMatch = PUMPING_UNITS.find(
    (u) => u.id.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(\d)D(?=\d)/g, '$1') === normNoD
  );
  if (dMatch) return dMatch;
  // Resolve non-conventional SuiteDB units (e.g. Rotaflex UnitType=4) without altering PUMPING_UNITS counts
  const specialDbUnit = _findSuiteDBSpecialUnit(norm);
  if (specialDbUnit) return specialDbUnit;
  if (norm.startsWith('M') || norm.startsWith('LM')) return PUMPING_UNITS.find((u) => u.unitType === 2) || _defaultCatalogUnit();
  if (norm.startsWith('A') || norm.startsWith('AC')) return PUMPING_UNITS.find((u) => u.unitType === 3) || _defaultCatalogUnit();
  if (norm.startsWith('R') || norm.startsWith('RM')) return PUMPING_UNITS.find((u) => u.unitType === 4) || _defaultCatalogUnit();
  if (norm.startsWith('SJ')) return PUMPING_UNITS.find((u) => u.unitType === 5) || _defaultCatalogUnit();
  return _defaultCatalogUnit();
}

/**
 * Named Prime Mover Presets (NEMA D 60Hz 460V + Baldor 50Hz 380V + Normal Slip)
 */
const MOTOR_CATALOG = [
  { id: 'CUSTOM', label: 'Generic / Custom HP & Slip', hp: 50, hz: 60, volts: 460, slipMode: 'nemaD' },
  { id: 'RM25E', label: 'RM25E (NEMA D 25 HP · 60Hz 460V)', hp: 25, hz: 60, volts: 460, slipMode: 'nemaD' },
  { id: 'RM40E', label: 'RM40E (NEMA D 40 HP · 60Hz 460V)', hp: 40, hz: 60, volts: 460, slipMode: 'nemaD' },
  { id: 'RM50E', label: 'RM50E (NEMA D 50 HP · 60Hz 460V)', hp: 50, hz: 60, volts: 460, slipMode: 'nemaD' },
  { id: 'RM60E', label: 'RM60E (NEMA D 60 HP · 60Hz 460V)', hp: 60, hz: 60, volts: 460, slipMode: 'nemaD' },
  { id: 'RM75E', label: 'RM75E (NEMA D 75 HP · 60Hz 460V)', hp: 75, hz: 60, volts: 460, slipMode: 'nemaD' },
  { id: 'RM100E', label: 'RM100E (NEMA D 100 HP · 60Hz 460V)', hp: 100, hz: 60, volts: 460, slipMode: 'nemaD' },
  { id: 'RM125E', label: 'RM125E (NEMA D 125 HP · 60Hz 460V)', hp: 125, hz: 60, volts: 460, slipMode: 'nemaD' },
  { id: 'BA40HP', label: 'BALDOR BA40HP (40HP TEFC 50Hz 380V)', hp: 40, hz: 50, volts: 380, ampsRated: 63, slipMode: 'normalSlip', desc: 'BALDOR 40HP TEFC 50HZ 380V' },
  { id: 'BA50HP', label: 'BALDOR BA50HP (50HP TEFC 50Hz 380V)', hp: 50, hz: 50, volts: 380, slipMode: 'normalSlip', desc: 'BALDOR 50HP TEFC 50HZ 380V' },
  { id: 'BA60HP', label: 'BALDOR BA60HP (60HP TEFC 50Hz 380V)', hp: 60, hz: 50, volts: 380, ampsRated: 87, slipMode: 'normalSlip', desc: 'BALDOR 60HP TEFC 50HZ 380V' },
  { id: 'BA75HP', label: 'BALDOR BA75HP (75HP TEFC 50Hz 380V)', hp: 75, hz: 50, volts: 380, slipMode: 'normalSlip', desc: 'BALDOR 75HP TEFC 50HZ 380V' },
  { id: 'BA100HP', label: 'BALDOR BA100HP (100HP TEFC 50Hz 380V FR449T)', hp: 100, hz: 50, volts: 380, ampsRated: 140, slipMode: 'normalSlip', desc: 'BALDOR 100HP TEFC 50HZ 380V FR449T' },
];

/**
 * Exact Generic NEMA D & 50/60Hz Motor / Gas Engine performance curve generator
 */
function getNemaGenericMotorPerformance({
  motorID = '',
  powerRatingHP = 50,
  isGasEngine = false,
  gasEngineSpeed = 0,
  ratedVolts = 460,
  ratedAmpsOverride = 0,
  lineFrequencyHz = 60,
  slipMode = 'nemaD',
}) {
  const preset = MOTOR_CATALOG.find((m) => m.id !== 'CUSTOM' && String(motorID || '').toUpperCase().startsWith(m.id));
  const hp = Math.max(3, powerRatingHP || preset?.hp || 50);
  const hz = lineFrequencyHz === 50 || preset?.hz === 50 ? 50 : 60;
  const volts = ratedVolts > 0 ? ratedVolts : (preset?.volts || (hz === 50 ? 380 : 460));
  const effSlipMode = preset?.slipMode || slipMode;

  let synchSpeed = hz === 50 ? 1000 : 1200;
  let avgRPM = hz === 50 ? 980 : 1175;
  let ratedRPM = hz === 50 ? 955 : 1140;
  let tMaxRed = 2.7;
  const speedRatioSpan = 4.4233;

  if (isGasEngine) {
    tMaxRed = 3.0;
    synchSpeed = 1200;
    if (gasEngineSpeed === 0) {
      ratedRPM = 1104;
      avgRPM = 1170;
    } else {
      ratedRPM = 960;
      avgRPM = 1120;
    }
  } else if (effSlipMode === 'normalSlip') {
    avgRPM = hz === 50 ? 988 : 1185;
    ratedRPM = hz === 50 ? 970 : 1165;
    tMaxRed = 2.4;
  }

  const fullLoadTorque = (63025 * hp) / ratedRPM;

  let rotorInertia = 120;
  if (isGasEngine) {
    rotorInertia = gasEngineSpeed === 0
      ? 0.25 * Math.pow(hp, 1.4453)
      : 0.1668018 * Math.pow(hp, 1.4453);
  } else {
    if (hp <= 7.5) rotorInertia = 1.7;
    else if (hp <= 10) rotorInertia = 3.5;
    else if (hp <= 15) rotorInertia = 7.5;
    else if (hp <= 20) rotorInertia = 11;
    else if (hp <= 25) rotorInertia = 13.5;
    else if (hp <= 30) rotorInertia = 15;
    else if (hp <= 40) rotorInertia = 22;
    else if (hp <= 50) rotorInertia = 29;
    else if (hp <= 60) rotorInertia = 41;
    else if (hp <= 75) rotorInertia = 66;
    else if (hp <= 100) rotorInertia = 70;
    else if (hp <= 125) rotorInertia = 93;
    else if (hp <= 200) rotorInertia = 120;
    else rotorInertia = 0.1194 * Math.pow(hp, 1.4453);
  }

  const numTorques = 20;
  const firstTorqueSpeed = synchSpeed - speedRatioSpan * (synchSpeed - ratedRPM);
  const lastSpeed = synchSpeed + speedRatioSpan * (synchSpeed - ratedRPM);
  const speedIncrement = (lastSpeed - firstTorqueSpeed) / (numTorques - 1);
  const lockedRotorTorque = tMaxRed * fullLoadTorque;
  const refTorque = -1.12 * lockedRotorTorque;

  const curve = [];
  const ampsRatedEstimate = (hp * 746) / (Math.sqrt(3) * volts * 0.88 * 0.91);
  const hasRatedAmpsOverride = Number.isFinite(ratedAmpsOverride) && ratedAmpsOverride > 0;
  const hasCatalogRatedAmps = Number.isFinite(preset?.ampsRated) && preset.ampsRated > 0;
  const ampsRated = hasRatedAmpsOverride
    ? ratedAmpsOverride
    : (hasCatalogRatedAmps ? preset.ampsRated : ampsRatedEstimate);
  for (let i = 0; i < numTorques; i++) {
    const spd = firstTorqueSpeed + i * speedIncrement;
    const sRed = (spd - synchSpeed) / (synchSpeed - ratedRPM);
    const x = sRed / speedRatioSpan + 1;
    let redT = tMaxRed - 1.5 * tMaxRed * x * x + 0.5 * tMaxRed * x * x * x;
    if (sRed > 0) redT *= 1.12;
    const torque = fullLoadTorque * redT;
    const loadFrac = Math.abs(torque) / Math.max(fullLoadTorque, 1);
    // The generic current curve remains an estimate; the optional nameplate
    // value is used as the motor-load rating denominator, not as a curve fit.
    const amps = ampsRatedEstimate * (0.28 + 0.75 * loadFrac + 0.08 * loadFrac * loadFrac);
    const pf = Math.min(0.93, Math.max(0.22, 0.30 + 0.62 * (1 - Math.exp(-2.6 * loadFrac))));
    curve.push({ rpm: spd, torque, amps, pf });
  }

  return {
    id: isGasEngine ? `GAS-${hp}HP` : (preset?.desc || `${effSlipMode === 'normalSlip' ? 'NEMA-B' : 'NEMA-D'}-${hp}HP (${hz}Hz)`),
    motorCode: preset?.id || 'CUSTOM',
    powerRatingHP: hp,
    lineFrequencyHz: hz,
    synchSpeed,
    ratedRPM,
    avgRPM,
    ratedVolts: volts,
    ampsRated,
    ratedAmpsSource: hasRatedAmpsOverride ? 'nameplate' : (hasCatalogRatedAmps ? 'catalog' : 'estimated'),
    rotorInertia,
    lockedRotorTorque,
    refTorque,
    fullLoadTorque,
    curve,
  };
}

/**
 * Sheave inertia estimator from GRoDCalculationSolver::CalculateSheaveInertia & PreCalculate
 */
function estimateSheaveInertia(diameterIn, reducerRating = 456) {
  if (diameterIn > 0) {
    const d = diameterIn;
    return Math.max(0.5, -5e-6 * d ** 4 + 0.003 * d ** 3 - 0.0188 * d ** 2 + 0.0457 * d);
  }
  if (reducerRating >= 912) return 1076;
  if (reducerRating >= 456) return 293;
  if (reducerRating >= 228) return 147;
  return 27;
}

/**
 * Built-in Demo Wells matching Data\DemoVerticalWell.inp6, DemoDeviatedWell.inp6, DemoShallowWell.inp6
 */
const DEMO_CASES = {
  vertical: {
    name: 'Demo Vertical Well (LM640-305-144)',
    caseData: {
      meta: {
        wellName: 'VERTICAL DEMO NO. 1',
        caseName: 'BASE CASE',
        company: 'LUFKIN AUTOMATION',
        analyst: 'GRoD Demo',
        date: '11/1/01',
        comments: '5000 ft Mark II vertical well with 60% fillage and 200 ft sinker bar',
      },
      well: {
        pumpDepth: 5000,
        perfTop: 4500,
        perfBottom: 4800,
        tubingSizeKey: 3,
        tubingAnchorDepth: 5000,
        tubingPressure: 50,
        casingPressure: 0,
        tubingGradient: 0.40,
        pumpIntakePressure: 100,
        trueFluidDepth: 4750,
        waterCut: 30,
        oilGravityAPI: 36,
        waterSG: 1.02,
        wellDeviationType: 0,
      },
      pump: {
        diameter: 1.75,
        spm: 8.0,
        pumpFillageOption: 2,
        incompleteFillageOption: 2,
        percentFillage: 60,
        exactFillage: 0,
        pumpFriction: 200,
        stuffingBoxFriction: 100,
        pumpLoadAdj: 500,
        pumpLoadCoeff: 5,
        buoyantWeightAdj: -251,
        bulkModulus: 290000,
        plungerLengthFt: 4,
        plungerClearanceIn: 0.003,
        gasVentingEff: 50,
        freeGasPercent: 0,
      },
      damping: {
        upstrokeDamping: 0.05,
        downstrokeDamping: 0.15,
        nondimFluidDamping: 1.5,
      },
      unit: {
        unitID: 'LM640-305-144',
        crankHole: '1 - 144.1 (in)',
        strokeOverride: 144.1,
        rotationKey: -1,
        cbalOption: 1,
        actualCBal: 975000,
        existingUnbalance: 0,
        maxAirPressure: 0,
        minAirPressure: 0,
        selectHydraulic: false,
        upstrokeTimePct: 50,
        downstrokeTimePct: 50,
      },
      motor: {
        motorID: 'RM50E (NEMA D 50HP)',
        powerRatingHP: 50,
        isGasEngine: false,
        gasEngineHP: 0,
        gasEngineSpeed: 0,
        considerMotorSlip: true,
        lineFrequencyHz: 60,
        electricCostCentsPerKwh: 5,
        runtimeHours: 24,
        motorSheaveDiam: 0,
        motorSheaveInertia: 0,
        reducerSheaveDiam: 0,
        reducerSheaveInertia: 0,
        nominalBeltSlipPct: 1,
      },
      rods: {
        serviceFactor: 0.9,
        rodLengthSteel: 25,
        rodLengthFiberglass: 25,
        polishedRodDiam: 1.5,
        rodFrictionCoeff: 0.2,
        moldedGuideFrictionRatio: 1.5,
        wheeledGuideFrictionRatio: 0.5,
        maxSideLoadBase: 50,
        maxSideLoadMolded: 40,
        maxSideLoadWheeled: 200,
        moldedGuideType: 'Norris PPA-Standard',
        addGuideWeight: false,
        taperDesignOption: 6,
        tapers: [
          { diameter: 1.000, length: 1450, modulus: 30.5, mts: 140000, weightPerFt: 2.904, rodTypeId: 7, guideType: 'N - NO', guideWeight: 0 },
          { diameter: 0.875, length: 1650, modulus: 30.5, mts: 140000, weightPerFt: 2.224, rodTypeId: 7, guideType: 'N - NO', guideWeight: 0 },
          { diameter: 0.750, length: 1700, modulus: 30.5, mts: 140000, weightPerFt: 1.634, rodTypeId: 7, guideType: 'N - NO', guideWeight: 0 },
          { diameter: 1.250, length: 200,  modulus: 30.5, mts: 90000,  weightPerFt: 4.172, rodTypeId: 1, guideType: 'N - NO', guideWeight: 0 },
        ],
      },
      flowline: { lengthFt: 0, idIn: 0, headerElevFt: 0, separatorPressure: 40, waveSpeedFtS: 4200, dampingFactor: 0.05 },
      survey: [],
      ipr: { mode: 'Vogel', reservoirDepth: 4800, staticPressure: 1850, bubblePoint: 1200, testOilRate: 180, testWaterRate: 70, testPwf: 950, gradBelowPump: 0.40 },
    },
  },
  deviated: {
    name: 'Demo Deviated Well (AC912-365-144, 70 Survey Pts)',
    caseData: {
      meta: {
        wellName: 'DEVIATED DEMO NO. 2',
        caseName: 'BASE CASE',
        company: 'LUFKIN AUTOMATION',
        analyst: 'LUFKIN',
        date: '9/13/01',
        comments: '6120 ft Air Balanced deviated well with 70 survey stations and 8 rod sections',
      },
      well: {
        pumpDepth: 6120,
        perfTop: 6300,
        perfBottom: 6600,
        tubingSizeKey: 3,
        tubingAnchorDepth: 5420,
        tubingPressure: 80,
        casingPressure: 0,
        tubingGradient: 0.435,
        pumpIntakePressure: 100,
        trueFluidDepth: 5890,
        waterCut: 50,
        oilGravityAPI: 34,
        waterSG: 1.02,
        wellDeviationType: 1,
      },
      pump: {
        diameter: 2.0,
        spm: 12.1,
        pumpFillageOption: 1,
        incompleteFillageOption: 1,
        percentFillage: 100,
        exactFillage: 0,
        pumpFriction: 200,
        stuffingBoxFriction: 100,
        pumpLoadAdj: 0,
        pumpLoadCoeff: 5,
        buoyantWeightAdj: 0,
        bulkModulus: 290000,
        plungerLengthFt: 4,
        plungerClearanceIn: 0.003,
        gasVentingEff: 40,
        freeGasPercent: 0,
      },
      damping: { upstrokeDamping: 0.05, downstrokeDamping: 0.15, nondimFluidDamping: 1.5 },
      unit: {
        unitID: 'AC912-365-144',
        crankHole: '1 - 144.1 in',
        strokeOverride: 144.1,
        rotationKey: 1,
        cbalOption: 0,
        actualCBal: 0,
        existingUnbalance: 0,
        maxAirPressure: 240,
        minAirPressure: 115,
        selectHydraulic: false,
        upstrokeTimePct: 50,
        downstrokeTimePct: 50,
      },
      motor: {
        motorID: 'NEMA-D-75HP',
        powerRatingHP: 75,
        isGasEngine: false,
        gasEngineHP: 0,
        gasEngineSpeed: 0,
        considerMotorSlip: false,
        lineFrequencyHz: 60,
        electricCostCentsPerKwh: 5,
        runtimeHours: 24,
        motorSheaveDiam: 0,
        motorSheaveInertia: 0,
        reducerSheaveDiam: 0,
        reducerSheaveInertia: 0,
        nominalBeltSlipPct: 1,
      },
      rods: {
        serviceFactor: 0.9,
        rodLengthSteel: 30,
        rodLengthFiberglass: 37.5,
        polishedRodDiam: 1.5,
        rodFrictionCoeff: 0.2,
        moldedGuideFrictionRatio: 1.5,
        wheeledGuideFrictionRatio: 0.5,
        maxSideLoadBase: 50,
        maxSideLoadMolded: 40,
        maxSideLoadWheeled: 300,
        moldedGuideType: 'Norris PPA-Standard',
        addGuideWeight: false,
        taperDesignOption: 1,
        tapers: [
          { diameter: 1.000, length: 1740, modulus: 30.5, mts: 140000, weightPerFt: 2.904, rodTypeId: 7, guideType: 'M', guideWeight: 0 },
          { diameter: 0.875, length: 360,  modulus: 30.5, mts: 140000, weightPerFt: 2.224, rodTypeId: 7, guideType: 'M', guideWeight: 0 },
          { diameter: 0.875, length: 1140, modulus: 30.5, mts: 140000, weightPerFt: 2.224, rodTypeId: 7, guideType: 'M', guideWeight: 0 },
          { diameter: 0.875, length: 600,  modulus: 30.5, mts: 140000, weightPerFt: 2.224, rodTypeId: 7, guideType: 'M', guideWeight: 0 },
          { diameter: 0.750, length: 100,  modulus: 30.5, mts: 140000, weightPerFt: 1.634, rodTypeId: 7, guideType: 'M', guideWeight: 0 },
          { diameter: 0.750, length: 1290, modulus: 30.5, mts: 140000, weightPerFt: 1.634, rodTypeId: 7, guideType: 'M', guideWeight: 0 },
          { diameter: 0.750, length: 740,  modulus: 30.5, mts: 140000, weightPerFt: 1.634, rodTypeId: 7, guideType: 'N', guideWeight: 0 },
          { diameter: 1.000, length: 150,  modulus: 30.5, mts: 140000, weightPerFt: 2.904, rodTypeId: 7, guideType: 'N', guideWeight: 0 },
        ],
      },
      flowline: { lengthFt: 0, idIn: 0, headerElevFt: 0, separatorPressure: 40, waveSpeedFtS: 4200, dampingFactor: 0.05 },
      survey: [
        [0,0,0],[100,0.8,-14],[200,1,-14],[300,1,-8],[400,1.8,-8],[500,2.3,-11],[600,2.3,-8],[700,3.5,-9],[800,3.8,-8],[900,3.8,-9],
        [1000,4.3,-14],[1100,4.3,-14],[1200,4.3,-17],[1300,4.3,-17],[1400,4.3,-21],[1500,4,-40],[1600,4,-43],[1700,4.3,-49],[1800,3.8,-61],[1900,3.3,-52],
        [2000,2.3,-41],[2100,2.3,-37],[2200,2.5,-35],[2300,2.8,-33],[2400,2.5,-33],[2500,2.5,-35],[2600,3.3,-28],[2700,3.8,-22],[2800,3.8,-18],[2900,3,-29],
        [3000,3.5,-31],[3100,3.3,-33],[3200,3.3,-37],[3300,3.3,-62],[3400,4,250],[3500,6,232],[3600,7.8,231],[3700,7.3,232],[3800,4.5,238],[3900,2.3,-4],
        [4000,5,26],[4100,7.5,32],[4200,9,36],[4300,11.3,36],[4400,13.5,39],[4500,13,42],[4600,11.8,42],[4700,9.5,33],[4800,8.5,18],[4900,9.3,3],
        [5000,8.8,-10],[5100,8.8,-26],[5200,9.5,-34],[5300,9.5,-32],[5400,10.5,-20],[5500,10.8,-16],[5600,12,-14],[5700,11.5,-27],[5800,10.8,-35],[5900,9.8,-31],
        [6000,9.3,-24],[6100,8,-24],[6200,7.8,-28],[6300,7.8,-37],[6400,8.5,-44],[6500,9.5,-46],[6600,10.5,-50],[6700,11.3,-49],[6800,10.8,-44],[6850,10.8,-45],
      ].map(([md, inc, az]) => ({ md, inc, az })),
      ipr: { mode: 'Composite', reservoirDepth: 6450, staticPressure: 2250, bubblePoint: 1450, testOilRate: 320, testWaterRate: 320, testPwf: 1100, gradBelowPump: 0.435 },
    },
  },
  shallow: {
    name: 'Demo Shallow Well + Flowline Hammer (LC456-256-144)',
    caseData: {
      meta: {
        wellName: 'SHALLOW EXAMPLE',
        caseName: 'BASE CASE',
        company: 'LUFKIN AUTOMATION',
        analyst: 'LUFKIN',
        date: '12/20/01',
        comments: '1285 ft shallow high-volume well with 3606 ft flowline fluid-hammer model',
      },
      well: {
        pumpDepth: 1285,
        perfTop: 900,
        perfBottom: 1100,
        tubingSizeKey: 4,
        tubingAnchorDepth: 0,
        tubingPressure: 80,
        casingPressure: 0,
        tubingGradient: 0.433,
        pumpIntakePressure: 325,
        trueFluidDepth: 530,
        waterCut: 85,
        oilGravityAPI: 28,
        waterSG: 1.03,
        wellDeviationType: 0,
      },
      pump: {
        diameter: 3.75,
        spm: 6.8,
        pumpFillageOption: 1,
        incompleteFillageOption: 1,
        percentFillage: 100,
        exactFillage: 0,
        pumpFriction: 200,
        stuffingBoxFriction: 100,
        pumpLoadAdj: 128,
        pumpLoadCoeff: 0,
        buoyantWeightAdj: -65,
        bulkModulus: 290000,
        plungerLengthFt: 5,
        plungerClearanceIn: 0.004,
        gasVentingEff: 60,
        freeGasPercent: 0,
      },
      damping: { upstrokeDamping: 0.05, downstrokeDamping: 0.15, nondimFluidDamping: 1.5 },
      unit: {
        unitID: 'LC456-256-144',
        crankHole: '1 - 145.9 (in)',
        strokeOverride: 145.9,
        rotationKey: 1,
        cbalOption: 1,
        actualCBal: 430800,
        existingUnbalance: 0,
        maxAirPressure: 0,
        minAirPressure: 0,
        selectHydraulic: false,
        upstrokeTimePct: 50,
        downstrokeTimePct: 50,
      },
      motor: {
        motorID: 'EPII5HT (NEMA D 40HP)',
        powerRatingHP: 40,
        isGasEngine: false,
        gasEngineHP: 0,
        gasEngineSpeed: 0,
        considerMotorSlip: false,
        lineFrequencyHz: 60,
        electricCostCentsPerKwh: 5,
        runtimeHours: 24,
        motorSheaveDiam: 0,
        motorSheaveInertia: 0,
        reducerSheaveDiam: 0,
        reducerSheaveInertia: 0,
        nominalBeltSlipPct: 1,
      },
      rods: {
        serviceFactor: 0.9,
        rodLengthSteel: 30,
        rodLengthFiberglass: 37.5,
        polishedRodDiam: 1.5,
        rodFrictionCoeff: 0.2,
        moldedGuideFrictionRatio: 1.5,
        wheeledGuideFrictionRatio: 0.5,
        maxSideLoadBase: 50,
        maxSideLoadMolded: 40,
        maxSideLoadWheeled: 300,
        moldedGuideType: 'Norris PPA-Standard',
        addGuideWeight: false,
        taperDesignOption: 1,
        tapers: [
          { diameter: 1.000, length: 685, modulus: 30.5, mts: 140000, weightPerFt: 2.904, rodTypeId: 7, guideType: '', guideWeight: 0 },
          { diameter: 0.875, length: 500, modulus: 30.5, mts: 140000, weightPerFt: 2.224, rodTypeId: 7, guideType: '', guideWeight: 0 },
          { diameter: 1.500, length: 100, modulus: 30.5, mts: 140000, weightPerFt: 6.000, rodTypeId: 7, guideType: '', guideWeight: 0 },
        ],
      },
      flowline: { lengthFt: 3606, idIn: 6.065, headerElevFt: 30, separatorPressure: 65, waveSpeedFtS: 4200, dampingFactor: 0.05 },
      survey: [],
      ipr: { mode: 'Vogel', reservoirDepth: 1100, staticPressure: 650, bubblePoint: 400, testOilRate: 150, testWaterRate: 850, testPwf: 380, gradBelowPump: 0.433 },
    },
  },
  sethos38: {
    name: 'SETHOS-38 Validation (LC912-365-168, BA100HP 50Hz)',
    caseData: {
      meta: {
        wellName: 'SETHOS-38',
        caseName: 'BASE CASE',
        company: 'ELSALAM',
        analyst: 'MOHAMED FOUAD',
        date: '12/4/2026',
        comments: 'Reference SETHOS-38 benchmark matching GRoD v8.8.2 inputs (50Hz Baldor 100HP, 3.5" unanchored tbg)',
      },
      well: {
        pumpDepth: 6200,
        perfTop: 0,
        perfBottom: 0,
        tubingSizeKey: 4,
        tubingAnchorDepth: 0,
        tubingPressure: 50,
        casingPressure: 0,
        tubingGradient: 0.433,
        pumpIntakePressure: 100,
        trueFluidDepth: 5900,
        waterCut: 0,
        oilGravityAPI: 35,
        waterSG: 1.02,
        wellDeviationType: 0,
      },
      pump: {
        diameter: 2.25,
        spm: 5.5,
        pumpEfficiencyPct: 80,
        pumpFillageOption: 1,
        incompleteFillageOption: 2,
        percentFillage: 100,
        exactFillage: 0,
        pumpFriction: 200,
        stuffingBoxFriction: 100,
        pumpLoadAdj: 620,
        pumpLoadCoeff: 5,
        buoyantWeightAdj: -310,
        bulkModulus: 290000,
        plungerLengthFt: 4,
        plungerClearanceIn: 0.003,
        gasVentingEff: 50,
        freeGasPercent: 0,
      },
      damping: {
        upstrokeDamping: 0.05,
        downstrokeDamping: 0.15,
        nondimFluidDamping: 1.5,
      },
      unit: {
        unitID: 'LC912-365-168',
        crankHole: '2 - 146.5 (in)',
        strokeOverride: 146.5,
        rotationKey: -1,
        cbalOption: 1,
        actualCBal: 1541483,
        existingUnbalance: 0,
        maxAirPressure: 0,
        minAirPressure: 0,
        selectHydraulic: false,
        upstrokeTimePct: 50,
        downstrokeTimePct: 50,
      },
      motor: {
        motorID: 'BA100HP',
        powerRatingHP: 100,
        isGasEngine: false,
        gasEngineHP: 0,
        gasEngineSpeed: 0,
        considerMotorSlip: true,
        recommendNemaD: false,
        pumpingSpeedOption: 1,
        desiredProductionBPD: 340,
        lineFrequencyHz: 50,
        ratedVolts: 380,
        electricCostCentsPerKwh: 10,
        runtimeHours: 24,
        motorSheaveDiam: 0,
        motorSheaveInertia: 0,
        reducerSheaveDiam: 0,
        reducerSheaveInertia: 0,
        nominalBeltSlipPct: 1,
      },
      rods: {
        serviceFactor: 1.0,
        rodLengthSteel: 25,
        rodLengthFiberglass: 25,
        polishedRodDiam: 1.5,
        rodFrictionCoeff: 0.2,
        moldedGuideFrictionRatio: 1.5,
        wheeledGuideFrictionRatio: 0.5,
        maxSideLoadBase: 50,
        maxSideLoadMolded: 40,
        maxSideLoadWheeled: 200,
        moldedGuideType: 'Norris PPA-Standard',
        addGuideWeight: false,
        taperDesignOption: 1,
        tapers: [
          { diameter: 1.000, length: 2050, modulus: 30.5, mts: 115000, weightPerFt: 2.904, rodTypeId: 3, guideType: 'N - NO', guideWeight: 0 },
          { diameter: 0.875, length: 2400, modulus: 30.5, mts: 115000, weightPerFt: 2.224, rodTypeId: 3, guideType: 'N - NO', guideWeight: 0 },
          { diameter: 0.750, length: 1500, modulus: 30.5, mts: 115000, weightPerFt: 1.634, rodTypeId: 3, guideType: 'N - NO', guideWeight: 0 },
          { diameter: 1.500, length: 200,  modulus: 30.5, mts: 115000, weightPerFt: 6.000, rodTypeId: 3, guideType: 'N - NO', guideWeight: 0 },
        ],
      },
      flowline: { lengthFt: 0, idIn: 0, headerElevFt: 0, separatorPressure: 40, waveSpeedFtS: 4200, dampingFactor: 0.05 },
      survey: [],
      ipr: { mode: 'Vogel', reservoirDepth: 6200, staticPressure: 2200, bubblePoint: 1500, testOilRate: 300, testWaterRate: 0, testPwf: 1200, gradBelowPump: 0.433 },
    },
  },
};

const ROD_DESIGN_OPTIONS = [
  { id: 1, name: '1 - SPECIFY ROD DESIGN (Manual Tapers)' },
  { id: 2, name: '2 - API STEEL ROD DESIGN (API Code)' },
  { id: 3, name: '3 - FIBERFLEX ROD DESIGN (Hybrid FG/Steel)' },
  { id: 4, name: '4 - MMFG ROD DESIGN (Hybrid FG/Steel)' },
  { id: 5, name: '5 - PETRO-ROD DESIGN (Hybrid FG/Steel)' },
  { id: 6, name: '6 - GRoD STEEL ROD DESIGN (Auto Balanced Stress)' },
];

const API_ROD_CODES = [
  { code: '44',  label: '44 (1/2")',                 diams: [0.500] },
  { code: '54',  label: '54 (5/8" - 1/2")',          diams: [0.625, 0.500] },
  { code: '55',  label: '55 (5/8")',                 diams: [0.625] },
  { code: '64',  label: '64 (3/4" - 5/8")',          diams: [0.750, 0.625] },
  { code: '65',  label: '65 (3/4" - 5/8")',          diams: [0.750, 0.625] },
  { code: '66',  label: '66 (3/4")',                 diams: [0.750] },
  { code: '75',  label: '75 (7/8" - 3/4" - 5/8")',  diams: [0.875, 0.750, 0.625] },
  { code: '76',  label: '76 (7/8" - 3/4")',          diams: [0.875, 0.750] },
  { code: '77',  label: '77 (7/8")',                 diams: [0.875] },
  { code: '85',  label: '85 (1" - 7/8" - 3/4" - 5/8")', diams: [1.000, 0.875, 0.750, 0.625] },
  { code: '86',  label: '86 (1" - 7/8" - 3/4")',    diams: [1.000, 0.875, 0.750] },
  { code: '87',  label: '87 (1" - 7/8")',            diams: [1.000, 0.875] },
  { code: '88',  label: '88 (1")',                   diams: [1.000] },
  { code: '96',  label: '96 (1-1/8" - 1" - 7/8" - 3/4")', diams: [1.125, 1.000, 0.875, 0.750] },
  { code: '97',  label: '97 (1-1/8" - 1" - 7/8")',   diams: [1.125, 1.000, 0.875] },
  { code: '98',  label: '98 (1-1/8" - 1")',          diams: [1.125, 1.000] },
  { code: '107', label: '107 (1-1/4" - 1-1/8" - 1" - 7/8")', diams: [1.250, 1.125, 1.000, 0.875] },
  { code: '108', label: '108 (1-1/4" - 1-1/8" - 1")', diams: [1.250, 1.125, 1.000] },
];

/* ============================================================================
 * Shared database (db/suite-db.js) -> catalog adapter
 * Conventional pumping units, cranks, counterweights and motors come from the
 * shared database when it is loaded. Non-conventional legacy units (Mark II /
 * Air Balanced / Rotaflex demo geometries) stay embedded until their stroke
 * tables are ported.
 * ========================================================================== */
function _normCatalogId(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function _normCrankLabel(raw) {
  return String(raw || '').toUpperCase().replace(/\s+CRANKS?$/, '').trim();
}

/**
 * Some CSV imports contain a placeholder SHORES/LEGACY duplicate row before the
 * authoritative LUFKIN LLS/SLS row for the same unit ID. Dedupe should keep the
 * LUFKIN record (e.g. C1280D-427-192 / LUFKIN LLS SLS SERIES).
 */
function _shouldPreferSuiteDBUnit(candidate, current) {
  if (!current) return true;
  const mfrOf = (u) => String(u && u.mfr || '').trim();
  return /^LUFKIN\b/i.test(mfrOf(candidate)) && /^(SHORES|LEGACY)\b/i.test(mfrOf(current));
}

function _buildCatalogFromSuiteDB() {
  const DB = typeof window !== 'undefined' ? window.SuiteDB : null;
  if (!DB || !Array.isArray(DB.units)) return;

  /* ---- Pumping units (conventional with crank-hole geometry) ---- */
  const unitCandidates = new Map();
  for (const u of DB.units) {
    if (Number(u.unitType) !== 1) continue;
    if (!Array.isArray(u.crankHoles) || u.crankHoles.length === 0) continue;
    const key = _normCatalogId(u.unitId);
    if (!key) continue;
    const prev = unitCandidates.get(key);
    if (!prev || _shouldPreferSuiteDBUnit(u, prev)) unitCandidates.set(key, u);
  }
  const dbUnitIds = new Set(unitCandidates.keys());
  const dbUnits = [];
  for (const u of unitCandidates.values()) {
    const holes = u.crankHoles.map((h, i) => ({
      hole: Number(h.hole || i + 1),
      stroke: Number(h.stroke),
      R: Number(h.R),
    }));
    const first = holes[0];
    const crankId = _normCrankLabel(u.crankId);
    const crankMatch = crankId && DB.cranksById ? DB.cranksById(crankId)[0] : null;
    dbUnits.push({
      id: u.unitId,
      unitKey: u.unitId,
      name: u.desc || u.unitId,
      desc: u.desc || '',
      mfr: u.mfr || '',
      unitType: 1,
      crankId,
      crankCid: crankMatch ? crankMatch.cid : null,
      reducerRating: Number(u.reducerRating) || 0,
      structureRating: Number(u.structureRating) || 0,
      stroke: first.stroke,
      strokes: holes.map((h) => h.stroke),
      crankHoles: holes,
      A: Number(u.A) || 0,
      C: Number(u.C) || 0,
      I: Number(u.I) || 0,
      P: Number(u.P) || 0,
      K: Number(u.K) || 0,
      R: Number(u.dimR1) || first.R,
      phaseAngleDeg: Number(u.phaseAngle) || 0,
      SU: Number(u.structureUnbalance) || 0,
      beamWeight: 0,
      artInertia: Number(u.articulatingInertia) || 0,
      crankInertia: Number(u.crankInertia) || 0,
      slowSpeedInertia: Number(u.slowGearInertia) || 0,
      gearRatio: Number(u.reducerSpeedRatio) || 30.12,
      isHGCurved: false,
      pAirMax: 0,
      pAirMin: 0,
      dbRecordId: u.id,
      dbSource: 'suite-db',
    });
  }
  const legacyUnits = PUMPING_UNITS.slice();
  for (const u of legacyUnits) {
    if (dbUnitIds.has(_normCatalogId(u.id))) continue;
    dbUnits.push(u);
  }
  PUMPING_UNITS.splice(0, PUMPING_UNITS.length, ...dbUnits);

  /* ---- Cranks + counterweight geometry (CBal) ---- */
  if (typeof DB.crankList === 'function' && typeof DB.cbalFor === 'function') {
    const cranks = DB.crankList().map((c) => {
      const cbal = DB.cbalFor(c.cid) || { masters: [] };
      const masters = (cbal.masters || []).map((m) => {
        const aux = (m.aux || []).map((a) => ({
          aid: a.aid,
          id: a.id,
          cwType: a.id,
          label: `${a.id} (${a.weight == null ? '?' : Number(a.weight).toLocaleString()} lb, DCG ${a.dcg}")`,
          weightLb: a.weight == null ? 0 : Number(a.weight),
          weight: a.weight == null ? 0 : Number(a.weight),
          armLength: Number(a.dcg) || 0,
          dcg: Number(a.dcg) || 0,
          missingWeight: a.weight == null,
        }));
        return {
          mid: m.mid,
          id: m.id,
          cwType: m.id,
          label: `${m.id} (${m.weight == null ? '?' : Number(m.weight).toLocaleString()} lb, DCG ${m.dcg}", max move ${m.maxMove}")`,
          weightLb: m.weight == null ? 0 : Number(m.weight),
          weight: m.weight == null ? 0 : Number(m.weight),
          armLength: Number(m.dcg) || 0,
          dcg: Number(m.dcg) || 0,
          maxMove: Number(m.maxMove) || 0,
          cgFromEndIn: Number(m.dcg) || 0,
          missingWeight: !!m.missingWeight || m.weight == null,
          aux,
        };
      });
      const auxWeights = [];
      for (const m of masters) auxWeights.push(...m.aux);
      return {
        id: String(c.cid),
        cid: c.cid,
        crankId: c.id,
        name: `${c.id} — ${c.mfr || 'Crank'} (M ${Math.round(Number(c.moment) || 0)})`,
        mfr: c.mfr || '',
        desc: c.desc || '',
        scale: c.scale,
        measurementType: c.measurementType,
        crankMomentM: (Number(c.moment) || 0) / 1000,
        crankEffect: Number(c.moment) || 0,
        crankLengthIn: masters.length ? Math.max(...masters.map((m) => m.dcg || 0)) : 0,
        crankInertia: 0,
        masterWeights: masters,
        auxWeights,
      };
    });
    CRANK_CATALOG.splice(0, CRANK_CATALOG.length, ...cranks);

    const cws = [{ id: 'None', cwType: 'None', label: 'None (0 lb)', weightLb: 0, weight: 0, armLength: 0 }];
    const seenMasters = new Set();
    const seenAux = new Set();
    for (const c of cranks) {
      for (const m of c.masterWeights) {
        if (seenMasters.has(m.mid)) continue;
        seenMasters.add(m.mid);
        cws.push({
          id: `M${m.mid}`,
          cwType: m.id,
          label: m.label,
          weightLb: m.weightLb,
          weight: m.weight,
          armLength: m.dcg,
          dcg: m.dcg,
          maxMove: m.maxMove,
          mid: m.mid,
          kind: 'master',
        });
      }
      for (const a of c.auxWeights) {
        if (seenAux.has(a.aid)) continue;
        seenAux.add(a.aid);
        cws.push({
          id: `A${a.aid}`,
          cwType: a.id,
          label: a.label,
          weightLb: a.weightLb,
          weight: a.weight,
          armLength: a.dcg,
          dcg: a.dcg,
          aid: a.aid,
          kind: 'aux',
        });
      }
    }
    COUNTERWEIGHT_CATALOG.splice(0, COUNTERWEIGHT_CATALOG.length, ...cws);
  }

  /* ---- Motors ---- */
  if (Array.isArray(DB.motors) && DB.motors.length > 0) {
    const motors = [];
    const seen = new Set();
    for (const m of DB.motors) {
      const id = String(m.motorId || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const hz = Number(m.syncSpeed) === 1000 ? 50 : 60;
      const hp = Number(m.powerRating) || 0;
      const volts = Number(m.voltsRating) || (hz === 50 ? 380 : 460);
      motors.push({
        id,
        label: `${id} (${hp} HP · ${m.syncSpeed || (hz === 50 ? 1000 : 1200)} RPM${m.desc ? ` · ${m.desc}` : ''})`,
        hp,
        hz,
        volts,
        slipMode: hz === 50 ? 'normalSlip' : 'nemaD',
        desc: m.desc || '',
        ampsRated: Number(m.ampsRating) || 0,
        syncSpeed: Number(m.syncSpeed) || (hz === 50 ? 1000 : 1200),
        rotorInertia: Number(m.rotorInertia) || 0,
        dbId: m.id,
      });
    }
    if (motors.length > 0) {
      motors.unshift({ id: 'CUSTOM', label: 'Generic / Custom HP & Slip', hp: 50, hz: 60, volts: 460, slipMode: 'nemaD' });
      MOTOR_CATALOG.splice(0, MOTOR_CATALOG.length, ...motors);
    }
  }
}

_buildCatalogFromSuiteDB();

const CUSTOM_CATALOG_KEY = 'grod_v02_custom_catalog';
const _cloneCat = (x) => JSON.parse(JSON.stringify(x));
const BASE_CATALOG_SNAPSHOT = {
  units: PUMPING_UNITS.map(_cloneCat),
  cranks: CRANK_CATALOG.map(_cloneCat),
  counterweights: COUNTERWEIGHT_CATALOG.map(_cloneCat),
  rodGrades: ROD_GRADES.map(_cloneCat),
  motors: MOTOR_CATALOG.map(_cloneCat),
};

function emptyCustomStore() {
  return {
    units: [], cranks: [], counterweights: [], rodGrades: [], motors: [],
    overrides: { units: {}, cranks: {}, counterweights: {}, rodGrades: {}, motors: {} },
    deleted: { units: [], cranks: [], counterweights: [], rodGrades: [], motors: [] },
  };
}

function loadCustomCatalog() {
  try {
    const raw = localStorage.getItem(CUSTOM_CATALOG_KEY);
    if (!raw) return emptyCustomStore();
    const parsed = JSON.parse(raw);
    const base = emptyCustomStore();
    for (const k of ['units', 'cranks', 'counterweights', 'rodGrades', 'motors']) {
      if (Array.isArray(parsed[k])) base[k] = parsed[k];
      if (parsed.overrides && parsed.overrides[k]) base.overrides[k] = parsed.overrides[k];
      if (parsed.deleted && Array.isArray(parsed.deleted[k])) base.deleted[k] = parsed.deleted[k];
    }
    return base;
  } catch (_) {
    return emptyCustomStore();
  }
}

function saveCustomCatalog(store) {
  try {
    localStorage.setItem(CUSTOM_CATALOG_KEY, JSON.stringify(store));
  } catch (_) {}
  syncCatalogsFromStore(store);
}

function _idEq(a, b) {
  return String(a) === String(b);
}

function _mergeCategory(catKey, targetArr, postProcessFn) {
  const store = loadCustomCatalog();
  const deletedSet = new Set((store.deleted?.[catKey] || []).map(String));
  const overrides = store.overrides?.[catKey] || {};
  const customs = store[catKey] || [];

  const merged = [];
  for (const baseItem of BASE_CATALOG_SNAPSHOT[catKey]) {
    const idStr = String(baseItem.id);
    if (deletedSet.has(idStr)) continue;
    const item = overrides[idStr] ? { ..._cloneCat(baseItem), ..._cloneCat(overrides[idStr]), isCustomOverride: true } : _cloneCat(baseItem);
    merged.push(postProcessFn ? postProcessFn(item) : item);
  }
  for (const custItem of customs) {
    const idx = merged.findIndex((x) => _idEq(x.id, custItem.id));
    const item = { ..._cloneCat(custItem), isCustom: true };
    const processed = postProcessFn ? postProcessFn(item) : item;
    if (idx >= 0) merged[idx] = processed;
    else merged.push(processed);
  }

  targetArr.splice(0, targetArr.length, ...merged);
}

function syncCatalogsFromStore() {
  // 1. Counterweights first (cranks reference COUNTERWEIGHT_CATALOG via buildMasterWeights)
  _mergeCategory('counterweights', COUNTERWEIGHT_CATALOG, (cw) => {
    const wt = Number(cw.weightLb ?? cw.weight ?? 0);
    const arm = Number(cw.armLength ?? cw.dcg ?? 0);
    return {
      ...cw,
      cwType: cw.cwType || cw.id,
      weightLb: wt,
      weight: wt,
      armLength: arm,
      label: cw.label || `${cw.id} (${wt.toLocaleString()} lb, Arm ${arm}")`,
    };
  });

  // 2. Cranks
  _mergeCategory('cranks', CRANK_CATALOG, (cr) => {
    const len = Number(cr.crankLengthIn || 96);
    const eff = Number(cr.crankEffect ?? ((cr.crankMomentM || 0) * 1000));
    const momM = Number(cr.crankMomentM ?? (eff / 1000));
    return {
      ...cr,
      crankLengthIn: len,
      crankEffect: eff,
      crankMomentM: momM,
      crankInertia: Number(cr.crankInertia || 200000),
      masterWeights: Array.isArray(cr.masterWeights) && cr.masterWeights.length ? cr.masterWeights : buildMasterWeights(len),
      auxWeights: cr.auxWeights && cr.auxWeights.length ? cr.auxWeights : DEFAULT_AUX_WEIGHTS,
    };
  });

  // 3. Pumping Units
  _mergeCategory('units', PUMPING_UNITS, (u) => {
    const holes = (Array.isArray(u.crankHoles) && u.crankHoles.length > 0)
      ? u.crankHoles.map((h, i) => ({ hole: Number(h.hole || i + 1), stroke: Number(h.stroke || u.stroke || 144), R: Number(h.R || u.R || 46) }))
      : [{ hole: 1, stroke: Number(u.stroke || 144), R: Number(u.R || 46) }];
    return {
      ...u,
      unitType: Number(u.unitType || 1),
      reducerRating: Number(u.reducerRating || 640),
      structureRating: Number(u.structureRating || 30500),
      stroke: Number(u.stroke || holes[0].stroke),
      strokes: holes.map((h) => h.stroke),
      crankHoles: holes,
      A: Number(u.A || 155),
      C: Number(u.C || 120),
      I: Number(u.I || 120),
      P: Number(u.P || 144),
      K: Number(u.K || 186),
      R: Number(u.R || holes[0].R),
      phaseAngleDeg: Number(u.phaseAngleDeg || 0),
      SU: Number(u.SU || 0),
      gearRatio: Number(u.gearRatio || 30.12),
    };
  });

  // 4. Rod Grades
  _mergeCategory('rodGrades', ROD_GRADES, (g) => ({
    ...g,
    id: Number(g.id),
    isSteel: g.isSteel !== false,
    mts: Number(g.mts || 115000),
    modulus: Number(g.modulus || 30.5),
    density: Number(g.density || (g.isSteel === false ? 130 : 491)),
    poissonsRatio: Number(g.poissonsRatio ?? (g.isSteel === false && !g.isCF ? 0.27 : 0.30)),
    buoyancyFactor: Number(g.buoyancyFactor ?? (g.isCorod ? 1.0 : 1.07)),
    stressMethodId: g.stressMethodId ?? (g.isSteel === false ? 5 : 0),
    cB3: Number(g.cB3 ?? 0.25),
    cMin: Number(g.cMin ?? 0.5625),
    rule: g.rule || (g.isSteel === false ? 'fiberglass' : 'goodman'),
  }));

  // 5. Motors (keep CUSTOM at the very end)
  _mergeCategory('motors', MOTOR_CATALOG, (m) => ({
    ...m,
    hp: Number(m.hp || 50),
    hz: Number(m.hz || 60),
    volts: Number(m.volts || (Number(m.hz) === 50 ? 380 : 460)),
    slipMode: m.slipMode || 'nemaD',
  }));
  const cIdx = MOTOR_CATALOG.findIndex((m) => m.id === 'CUSTOM');
  if (cIdx >= 0 && cIdx !== MOTOR_CATALOG.length - 1) {
    const [custEntry] = MOTOR_CATALOG.splice(cIdx, 1);
    MOTOR_CATALOG.push(custEntry);
  }
}

const CatalogAdmin = {
  STORAGE_KEY: CUSTOM_CATALOG_KEY,
  loadStore: loadCustomCatalog,
  saveStore: saveCustomCatalog,
  getList(catKey) {
    if (catKey === 'units') return PUMPING_UNITS;
    if (catKey === 'cranks') return CRANK_CATALOG;
    if (catKey === 'counterweights') return COUNTERWEIGHT_CATALOG;
    if (catKey === 'rodGrades') return ROD_GRADES;
    if (catKey === 'motors') return MOTOR_CATALOG;
    return [];
  },
  isBuiltIn(catKey, id) {
    return (BASE_CATALOG_SNAPSHOT[catKey] || []).some((x) => _idEq(x.id, id));
  },
  upsertItem(catKey, item) {
    const store = loadCustomCatalog();
    const idStr = String(item.id);
    store.deleted[catKey] = (store.deleted[catKey] || []).filter((x) => String(x) !== idStr);
    if (this.isBuiltIn(catKey, item.id)) {
      store.overrides[catKey] = store.overrides[catKey] || {};
      store.overrides[catKey][idStr] = _cloneCat(item);
    } else {
      store[catKey] = store[catKey] || [];
      const idx = store[catKey].findIndex((x) => _idEq(x.id, item.id));
      if (idx >= 0) store[catKey][idx] = _cloneCat(item);
      else store[catKey].push(_cloneCat(item));
    }
    saveCustomCatalog(store);
    return this.getList(catKey);
  },
  deleteItem(catKey, id) {
    const store = loadCustomCatalog();
    const idStr = String(id);
    store[catKey] = (store[catKey] || []).filter((x) => !_idEq(x.id, id));
    if (store.overrides?.[catKey]) delete store.overrides[catKey][idStr];
    if (this.isBuiltIn(catKey, id)) {
      store.deleted[catKey] = store.deleted[catKey] || [];
      if (!store.deleted[catKey].includes(idStr)) store.deleted[catKey].push(idStr);
    }
    saveCustomCatalog(store);
    return this.getList(catKey);
  },
  resetAll() {
    const empty = emptyCustomStore();
    saveCustomCatalog(empty);
    return empty;
  },
  exportJson() {
    return JSON.stringify(loadCustomCatalog(), null, 2);
  },
  importJson(jsonText) {
    const parsed = JSON.parse(jsonText);
    const merged = emptyCustomStore();
    for (const k of ['units', 'cranks', 'counterweights', 'rodGrades', 'motors']) {
      if (Array.isArray(parsed[k])) merged[k] = parsed[k];
      if (parsed.overrides && parsed.overrides[k]) merged.overrides[k] = parsed.overrides[k];
      if (parsed.deleted && Array.isArray(parsed.deleted[k])) merged.deleted[k] = parsed.deleted[k];
    }
    saveCustomCatalog(merged);
    return merged;
  },
};

syncCatalogsFromStore();

  Object.assign(GRoD, {
    TUBING_CATALOG,
    tubingKeyFromOD,
    COUNTERWEIGHT_CATALOG,
    CRANK_CATALOG,
    MOTOR_CATALOG,
    ROD_DIAMETERS,
    ROD_GRADES,
    ROD_GUIDE_CATALOG,
    findRodGuide,
    ROD_DESIGN_OPTIONS,
    API_ROD_CODES,
    findRodGrade,
    defaultWeightPerFt,
    PUMPING_UNITS,
    findUnitById,
    getNemaGenericMotorPerformance,
    estimateSheaveInertia,
    DEMO_CASES,
    CatalogAdmin,
  });
})(window.GRoD = window.GRoD || {});
