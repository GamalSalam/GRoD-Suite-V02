#!/usr/bin/env node
/**
 * build-suite-db.mjs
 * Converts the DbExport CSV export (LufkinMaintained + CBal, with optional
 * UserMaintained / UserCBal overrides) into one fast, shared database file
 * used by both GRoD and GSDyno.
 *
 * Usage:
 *   node tools/build-suite-db.mjs
 *
 * Outputs:
 *   db/suite-db.js    window.SuiteDB  (load with <script src="../db/suite-db.js">)
 *   db/suite-db.json  same data, plain JSON (for tooling / other consumers)
 *
 * No dependencies. Node 18+.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DB_DIR = path.join(ROOT, 'DbExport');
const OUT_DIR = path.join(ROOT, 'db');

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

/** RFC-4180 style parser: quotes, "" escapes, embedded commas/newlines, BOM. */
function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\r') {
      // handled by \n
    } else if (ch === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const headers = rows.shift().map((h) => h.trim());
  return rows
    .filter((r) => r.some((v) => String(v).trim() !== ''))
    .map((r) => {
      const o = {};
      for (let i = 0; i < headers.length; i++) o[headers[i]] = r[i] !== undefined ? r[i].trim() : '';
      return o;
    });
}

function readCsv(...parts) {
  const p = path.join(DB_DIR, ...parts);
  if (!fs.existsSync(p)) return null;
  return parseCsv(fs.readFileSync(p, 'utf8'));
}

/* ------------------------------------------------------------------ */
/* Coercion                                                            */
/* ------------------------------------------------------------------ */

const num = (v) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const int = (v) => {
  const n = num(v);
  return n === null ? null : Math.trunc(n);
};
const bool = (v) => {
  const s = String(v ?? '').trim().toLowerCase();
  if (s === '1' || s === 'true' || s === 'yes') return true;
  if (s === '0' || s === 'false' || s === 'no') return false;
  return null;
};
const str = (v) => {
  const s = String(v ?? '').trim();
  return s === '' ? null : s;
};
const numList = (v) => {
  const s = String(v ?? '').trim();
  if (!s) return [];
  return s.split(',').map((x) => num(x)).filter((x) => x !== null);
};

/* ------------------------------------------------------------------ */
/* Datasets                                                            */
/* ------------------------------------------------------------------ */

function mapUnits(rows, source) {
  return rows.map((r) => ({
    id: int(r.ID),
    recordId: int(r.RecordID),
    unitId: str(r.UnitID),
    desc: str(r.UnitDescription),
    unitType: int(r.UnitType),
    mfr: str(r.ManufactureCode),
    phaseAngle: num(r.CBalPhaseAngle_OR_DistSprocketCenters),
    numCrankHoles: int(r.NumCrankHoles),
    cbalTorque: num(r.CBalTorque),
    M: num(r.M), S: num(r.S), K: num(r.K),
    C: num(r.C_OR_DrumDiameter), P: num(r.P_OR_DrumInertia),
    A: num(r.A_OR_ChainWeight), I: num(r.I_OR_WeightBoxWeight),
    dimR1: num(r.DimR1_OR_TransMechWeight),
    dimR2: num(r.DimR2_OR_BeltingStretch),
    dimR3: num(r.DimR3_OR_BeltWeight),
    dimR4: num(r.DimR4_OR_SprocketRadius),
    dimR5: num(r.DimR5_OR_SprocketInertia),
    reducerSpeedRatio: num(r.ReducerSpeedRatio),
    crankInertia: num(r.CrankInertia),
    slowGearInertia: num(r.SlowGearInertia),
    totalReducerInertia: num(r.TotalReducerInertia),
    articulatingInertia: num(r.ArticulatingInertia),
    structureUnbalance: num(r.StructureUnbalance),
    reducerRating: num(r.ReducerRating),
    structureRating: num(r.StructureRating),
    dbType: int(r.DBType),
    official: bool(r.Official),
    maxStroke: num(r.MaximumStroke),
    crankId: str(r.CrankID),
    Lcb: num(r.Lcb), B: num(r.B), D: num(r.D), E: num(r.E),
    maxBeamWeights: num(r.MaxBeamWeights),
    estInertia: bool(r.isEstimatedInertia),
    source
  }));
}

/* ------------------------------------------------------------------ */
/* Kinematics: stroke length per crank hole                            */
/* ------------------------------------------------------------------ */

/**
 * Conventional-unit polished-rod position as in TorqueFactors-Kinematics.xls
 * (sheet "Conventional", yellow inputs A, P, C, I, K, R):
 *
 *   Phi   = ASIN(I / K)
 *   Cb    = ACOS((C^2 + K^2 - (P + R)^2) / (2 C K))
 *   F(th) = SQRT(R^2 + K^2 - 2 R K COS(th - Phi))
 *   G(th) = ACOS((C^2 + F^2 - P^2) / (2 C F)) - ASIN(R SIN(th - Phi) / F)
 *   J(th) = A (Cb - G(th))                  polished-rod position (in)
 *
 * Stroke length for that crank hole = max of J(th) over a full revolution.
 */
function conventionalStroke(A, P, C, I, K, R, stepDeg = 0.25) {
  if (!(A > 0 && P > 0 && C > 0 && I > 0 && K > 0 && R > 0)) return null;
  const Phi = Math.asin(I / K);
  const cosCb = (C * C + K * K - (P + R) * (P + R)) / (2 * C * K);
  if (cosCb < -1 || cosCb > 1) return null;
  const Cb = Math.acos(cosCb);
  let maxJ = 0;
  for (let deg = 0; deg <= 360 + 1e-9; deg += stepDeg) {
    const d = (deg * Math.PI) / 180 - Phi;
    const F = Math.sqrt(R * R + K * K - 2 * R * K * Math.cos(d));
    if (F <= 1e-12) continue;
    const cosG = (C * C + F * F - P * P) / (2 * C * F);
    const sinG = (R * Math.sin(d)) / F;
    if (cosG < -1 || cosG > 1 || sinG < -1 || sinG > 1) continue;
    const G = Math.acos(cosG) - Math.asin(sinG);
    const J = A * (Cb - G);
    if (J > maxJ) maxJ = J;
  }
  return maxJ > 0 ? maxJ : null;
}

/** Adds `crankHoles: [{ hole, R, stroke }]` to every conventional unit. */
function attachCrankHoles(units) {
  let unitsWithHoles = 0;
  let holes = 0;
  let skipped = 0;
  for (const u of units) {
    u.crankHoles = [];
    if (u.unitType !== 1) continue; // other unit types use different kinematics sheets
    const Rs = [u.dimR1, u.dimR2, u.dimR3, u.dimR4, u.dimR5].filter((r) => r > 0);
    if (!Rs.length) { skipped++; continue; }
    Rs.forEach((R, i) => {
      const s = conventionalStroke(u.A, u.P, u.C, u.I, u.K, R);
      if (s !== null) u.crankHoles.push({ hole: i + 1, R, stroke: Math.round(s * 100) / 100 });
    });
    if (u.crankHoles.length) { unitsWithHoles++; holes += u.crankHoles.length; }
    else skipped++;
  }
  return { unitsWithHoles, holes, skipped };
}

function mapCranks(rows, source) {
  return rows.map((r) => ({
    cid: int(r.CID),
    id: str(r.CrankID),
    mfr: str(r.ManufactureID),
    desc: str(r.CrankDescription),
    moment: num(r.CrankMoment),
    scale: num(r.CrankScale),
    measurementType: str(r.MeasurementType),
    source
  }));
}

function mapMasterWeights(rows, source) {
  return rows.map((r) => ({ mid: int(r.MID), id: str(r.MasterWeightID), weight: num(r.MasterWeight), source }));
}

function mapAuxWeights(rows, source) {
  return rows.map((r) => ({ aid: int(r.AID), id: str(r.AuxiliaryWeightID), weight: num(r.AuxiliaryWeight), source }));
}

function mapCmw(rows, source) {
  return rows.map((r) => ({
    rid: int(r.RID), cid: int(r.CID), mid: int(r.MID),
    dcg: num(r.MasterWeightDCG), maxMove: num(r.MaxPossibleMovingDistance), source
  }));
}

function mapCma(rows, source) {
  return rows.map((r) => ({ frid: int(r.FRID), rid: int(r.RID), aid: int(r.AID), dcg: num(r.AuxiliaryWeightDCG), source }));
}

function mapRods(rows, source) {
  return rows.map((r) => ({
    rodId: int(r.RodID), name: str(r.RodName),
    tensile: num(r.Tensile), modulus: num(r.Modulus),
    isSteel: bool(r.isSteel), rodEnum: int(r.RodEnum),
    B3: num(r.B3), coeffB3: num(r.CoeffForB3), coeffRodMinStress: num(r.CoeffForRodMinStress),
    B4: num(r.B4), rodGroup: int(r.RodGroup),
    taperForMoldedGuides: bool(r.IsTaperForAddingMoldedGuides),
    fiberCalcTypeId: int(r.FiberCalcTypeID), source
  }));
}

function mapTapers(rows, source) {
  return rows.map((r) => ({
    taperId: int(r.TaperID), rodId: int(r.RodID), size: num(r.TaperSize), weight: num(r.TaperWeight),
    discontinued: bool(r.isDiscontinued), steelTypeOption: str(r.SteelTypeOption),
    isSinkerBar: bool(r.isSinkerBar), isRegularRod: bool(r.isRegularRod), source
  }));
}

function mapTubing(rows, source) {
  return rows.map((r) => ({
    id: int(r.PK_TubingODID), rodDiameterId: int(r.FK_RodDiameterID),
    od: num(r.TubingOD), op: str(r.ConditionalOperator), weight: num(r.Weight),
    isDefault: bool(r.IsDefaultWeight), source
  }));
}

function mapMotors(rows, source) {
  return rows.map((r) => {
    const torques = [];
    for (let i = 1; i <= 21; i++) torques.push(num(r['Torque' + i]));
    return {
      id: int(r.ID), desc: str(r.MotorDescription), motorId: str(r.MotorID),
      torqueMode: int(r.TorqueMode), syncSpeed: num(r.SynchSpeed), rotorInertia: num(r.RotorInertia),
      numTorques: int(r.NumTorques), avgSpeed: num(r.AvgSpeed), speedIncrement: num(r.SpeedIncrement),
      firstTorqueSpeed: num(r.FirstTorqueSpeed), lockedRotorTorque: num(r.LockedRotorTorque),
      refTorque: num(r.RefTorque), powerRating: num(r.PowerRating), mfr: str(r.ManufactureCode),
      torques, dbType: int(r.DBType), hasElectricData: bool(r.HasElectricData),
      ampsRating: num(r.MotorAMPSRating), voltsRating: num(r.MotorVoltsRating),
      ampsCount: int(r.AMPSCount), rpm: num(r.MotorRPM), amps: num(r.MotorAMPS),
      powerFactor: num(r.MotorPowerFactor), source
    };
  });
}

function mapEmpiricalTapers(rows, source) {
  return rows.map((r) => {
    const o = { id: int(r.ID), rodNumber: int(r.RodNumber), pumpDiameter: str(r.PumpDiameter), rodType: str(r.RodType), rodCount: int(r.RodCount), source };
    for (let i = 1; i <= 6; i++) {
      o['diameter' + i] = num(r['RodDiameter' + i]);
      o['weight' + i] = num(r['RodWeight' + i]);
      o['length' + i] = num(r['RodLength' + i]);
      o['modulus' + i] = num(r['RodModulus' + i]);
      o['lumps' + i] = int(r['NumLumps' + i]);
    }
    return o;
  });
}

function mapMoldedGuides(rows, source) {
  return rows.map((r) => ({ id: int(r.PK_MoldedGuideID), guideId: int(r.MoldedGuideID), name: str(r.MoldedGuideName), source }));
}

function mapMoldedGuideDiameters(rows, source) {
  return rows.map((r) => ({
    id: int(r.PK_RodDiameterID), guideId: int(r.FK_MoldedGuideID), rodDiameterId: int(r.RodDiameterID),
    diameter: num(r.RodDiameter), comparisonNormal: bool(r.IsComparisonNormal), source
  }));
}

function mapFiberglass(rows, source) {
  return rows.map((r) => ({
    id: int(r.ID), fiberGlassRodTypeId: int(r.FiberGlassRodTypeID),
    minStressLimit: num(r.MinStressLimit), stressRange: num(r.StressRange),
    stressCalcFactor: numList(r.StressCalcFactor), stressFactor: numList(r.StressFactor),
    stressMultiplyFactor: num(r.StressMultiplyFactor), source
  }));
}

function mapMappedRodDesign(rows, source) {
  return rows.map((r) => ({ id: int(r.ID), mappedId: int(r.MappedID), diamNumber: int(r.DiamNumber), percent: num(r.PercentRodLength), source }));
}

/* ------------------------------------------------------------------ */
/* Overlay helpers                                                     */
/* ------------------------------------------------------------------ */

/** Merge base + user rows; a user row with the same key replaces the base row. */
function mergeByKey(base, user, keyFn, sourceName) {
  if (!user || !user.length) return base;
  const out = base.slice();
  const index = new Map();
  out.forEach((r, i) => { const k = keyFn(r); if (k != null) index.set(k, i); });
  for (const row of user) {
    const r = { ...row, source: sourceName };
    const k = keyFn(r);
    if (k != null && index.has(k)) out[index.get(k)] = r;
    else { if (k != null) index.set(k, out.length); out.push(r); }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Build                                                               */
/* ------------------------------------------------------------------ */

function must(rows, name) {
  if (!rows) throw new Error(`Missing CSV: ${name}`);
  return rows;
}

console.log('Reading DbExport ...');

const versionRows = readCsv('LufkinMaintained', 'VersionInfo.csv') || [];
const version = versionRows[0]
  ? { major: int(versionRows[0].Major), minor: int(versionRows[0].Minor), revision: int(versionRows[0].Revision), build: int(versionRows[0].Build) }
  : null;

// Base: LufkinMaintained + CBal
let units = mapUnits(must(readCsv('LufkinMaintained', 'PumpingUnits.csv'), 'LufkinMaintained/PumpingUnits.csv'), 'lufkin');
let cranks = mapCranks(must(readCsv('CBal', 'Cranks.csv'), 'CBal/Cranks.csv'), 'cbal');
let masterWeights = mapMasterWeights(must(readCsv('CBal', 'MasterWeights.csv'), 'CBal/MasterWeights.csv'), 'cbal');
let auxWeights = mapAuxWeights(must(readCsv('CBal', 'AuxiliaryWeights.csv'), 'CBal/AuxiliaryWeights.csv'), 'cbal');
let cmw = mapCmw(must(readCsv('CBal', 'CranksMasterWeights.csv'), 'CBal/CranksMasterWeights.csv'), 'cbal');
let cma = mapCma(must(readCsv('CBal', 'CranksMasterAuxiliaryWeights.csv'), 'CBal/CranksMasterAuxiliaryWeights.csv'), 'cbal');
let rods = mapRods(must(readCsv('LufkinMaintained', 'LufkinRods.csv'), 'LufkinMaintained/LufkinRods.csv'), 'lufkin');
let tapers = mapTapers(must(readCsv('LufkinMaintained', 'LufkinTapers.csv'), 'LufkinMaintained/LufkinTapers.csv'), 'lufkin');
let tubing = mapTubing(must(readCsv('LufkinMaintained', 'TubingODWeight.csv'), 'LufkinMaintained/TubingODWeight.csv'), 'lufkin');
let motors = mapMotors(must(readCsv('LufkinMaintained', 'Motors.csv'), 'LufkinMaintained/Motors.csv'), 'lufkin');
let empiricalTapers = mapEmpiricalTapers(must(readCsv('LufkinMaintained', 'EmpiricalTaperDesignInfo.csv'), 'LufkinMaintained/EmpiricalTaperDesignInfo.csv'), 'lufkin');
let moldedGuides = mapMoldedGuides(must(readCsv('LufkinMaintained', 'MoldedGuide.csv'), 'LufkinMaintained/MoldedGuide.csv'), 'lufkin');
let moldedGuideDiameters = mapMoldedGuideDiameters(must(readCsv('LufkinMaintained', 'MoldedGuideRodDiameter.csv'), 'LufkinMaintained/MoldedGuideRodDiameter.csv'), 'lufkin');
let fiberglassRods = mapFiberglass(must(readCsv('LufkinMaintained', 'FiberGlassRod.csv'), 'LufkinMaintained/FiberGlassRod.csv'), 'lufkin');
let mappedRodDesign = mapMappedRodDesign(must(readCsv('LufkinMaintained', 'MappedRodDesignValues.csv'), 'LufkinMaintained/MappedRodDesignValues.csv'), 'lufkin');

// User overlays (headers only today; ready for future additions)
const userUnits = readCsv('UserMaintained', 'PumpingUnits.csv');
const userMotors = readCsv('UserMaintained', 'Motors.csv');
const userCranks = readCsv('UserCBal', 'Cranks.csv');
const userMaster = readCsv('UserCBal', 'MasterWeights.csv');
const userAux = readCsv('UserCBal', 'AuxiliaryWeights.csv');
const userCmw = readCsv('UserCBal', 'CranksMasterWeights.csv');
const userCma = readCsv('UserCBal', 'CranksMasterAuxiliaryWeights.csv');

if (userUnits && userUnits.length) units = mergeByKey(units, mapUnits(userUnits, 'user'), (u) => u.id, 'user');
if (userMotors && userMotors.length) motors = mergeByKey(motors, mapMotors(userMotors, 'user'), (m) => m.id, 'user');
if (userCranks && userCranks.length) cranks = mergeByKey(cranks, mapCranks(userCranks, 'user'), (c) => c.cid, 'user');
if (userMaster && userMaster.length) masterWeights = mergeByKey(masterWeights, mapMasterWeights(userMaster, 'user'), (m) => m.mid, 'user');
if (userAux && userAux.length) auxWeights = mergeByKey(auxWeights, mapAuxWeights(userAux, 'user'), (a) => a.aid, 'user');
if (userCmw && userCmw.length) cmw = mergeByKey(cmw, mapCmw(userCmw, 'user'), (r) => r.rid, 'user');
if (userCma && userCma.length) cma = mergeByKey(cma, mapCma(userCma, 'user'), (r) => r.frid, 'user');

// Stroke length for each crank hole (conventional sheet formula) — done after the user overlay.
const holeStats = attachCrankHoles(units);

/* ------------------------------------------------------------------ */
/* Build the nested CBal model: crank -> masters -> aux                */
/* ------------------------------------------------------------------ */

const crankById = new Map(cranks.filter((c) => c.id).map((c) => [c.id.toUpperCase(), c]));
const masterByMid = new Map(masterWeights.map((m) => [m.mid, m]));
const auxByAid = new Map(auxWeights.map((a) => [a.aid, a]));
const cmwByCid = new Map();
for (const row of cmw) {
  if (!cmwByCid.has(row.cid)) cmwByCid.set(row.cid, []);
  cmwByCid.get(row.cid).push(row);
}
const cmaByRid = new Map();
for (const row of cma) {
  if (!cmaByRid.has(row.rid)) cmaByRid.set(row.rid, []);
  cmaByRid.get(row.rid).push(row);
}

const cbal = {};
const missing = { masters: new Set(), aux: new Set(), cranks: new Set(), cmwWithoutCrank: 0, cmaOrphans: 0 };
const crankCids = new Set(cranks.map((c) => c.cid));
for (const row of cmw) if (!crankCids.has(row.cid)) missing.cmwWithoutCrank++;
for (const crank of cranks) {
  if (!crank.id) continue;
  const masters = [];
  for (const row of cmwByCid.get(crank.cid) || []) {
    const mw = masterByMid.get(row.mid);
    if (!mw) missing.masters.add(row.mid);
    const aux = [];
    for (const link of cmaByRid.get(row.rid) || []) {
      const aw = auxByAid.get(link.aid);
      if (!aw) { missing.aux.add(link.aid); continue; }
      aux.push({ aid: link.aid, id: aw.id, weight: aw.weight, dcg: link.dcg, source: link.source });
    }
    aux.sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
    masters.push({
      mid: row.mid,
      id: mw ? mw.id : 'MID-' + row.mid,
      weight: mw ? mw.weight : null,
      dcg: row.dcg,
      maxMove: row.maxMove,
      aux,
      missingWeight: !mw,
      source: row.source
    });
  }
  masters.sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
  cbal[crank.cid] = { crank: crank.cid, crankId: crank.id, masters };
}
// Orphan aux links (CMA rows whose RID is not in CMW) are reported, not silently dropped.
const cmwRids = new Set(cmw.map((r) => r.rid));
for (const row of cma) if (!cmwRids.has(row.rid)) missing.cmaOrphans++;

/* ------------------------------------------------------------------ */
/* Assemble                                                            */
/* ------------------------------------------------------------------ */

const data = {
  meta: {
    generator: 'tools/build-suite-db.mjs',
    generatedAt: new Date().toISOString(),
    source: 'DbExport (LufkinMaintained + CBal, User* overlay)',
    version,
    counts: {
      units: units.length,
      uniqueUnitIds: new Set(units.map((u) => u.unitId)).size,
      cranks: cranks.length,
      masterWeights: masterWeights.length,
      auxiliaryWeights: auxWeights.length,
      crankMasterLinks: cmw.length,
      crankMasterAuxLinks: cma.length,
      rods: rods.length,
      tapers: tapers.length,
      tubing: tubing.length,
      motors: motors.length,
      empiricalTapers: empiricalTapers.length,
      moldedGuides: moldedGuides.length,
      moldedGuideDiameters: moldedGuideDiameters.length,
      fiberglassRods: fiberglassRods.length,
      mappedRodDesign: mappedRodDesign.length,
      unitsWithCrankHoles: holeStats.unitsWithHoles,
      crankHoles: holeStats.holes
    },
    warnings: {
      masterWeightsMissing: [...missing.masters],
      auxWeightsMissing: [...missing.aux],
      cmwWithoutCrank: missing.cmwWithoutCrank,
      cmaOrphanLinks: missing.cmaOrphans,
      unitsWithoutCrankHoles: holeStats.skipped
    }
  },
  units, cranks, masterWeights, auxWeights, cbal,
  rods, tapers, tubing, motors, empiricalTapers,
  moldedGuides, moldedGuideDiameters, fiberglassRods, mappedRodDesign
};

/* ------------------------------------------------------------------ */
/* Write                                                               */
/* ------------------------------------------------------------------ */

fs.mkdirSync(OUT_DIR, { recursive: true });

/* Readable full dump (tooling / inspection). */
const json = JSON.stringify(data);
fs.writeFileSync(path.join(OUT_DIR, 'suite-db.json'), json, 'utf8');

/* Compact runtime encoding: columnar rows for the big tables, arrays for CBal. */
function columnar(arr) {
  const cols = [];
  const seen = new Set();
  for (const o of arr) for (const k of Object.keys(o)) if (!seen.has(k)) { seen.add(k); cols.push(k); }
  return { cols, rows: arr.map((o) => cols.map((c) => (o[c] === undefined ? null : o[c]))) };
}
const unitsC = columnar(units);
const motorsC = columnar(motors);
const cbalC = {};
for (const [crankId, entry] of Object.entries(cbal)) {
  cbalC[crankId] = entry.masters.map((m) => [
    m.mid, m.weight, m.dcg, m.maxMove,
    m.missingWeight ? 1 : 0, m.source === 'user' ? 1 : 0,
    m.aux.map((a) => [a.aid, a.weight, a.dcg, a.source === 'user' ? 1 : 0])
  ]);
}

const payload = {
  meta: data.meta,
  units: unitsC,
  cranks,
  masterWeights,
  auxWeights,
  cbal: cbalC,
  rods, tapers, tubing, motors: motorsC,
  empiricalTapers, moldedGuides, moldedGuideDiameters, fiberglassRods, mappedRodDesign
};

const js = `/* AUTO-GENERATED by tools/build-suite-db.mjs — do not edit by hand.
 * Source: DbExport (LufkinMaintained + CBal + User* overlay)
 * Regenerate: node tools/build-suite-db.mjs
 *
 * Runtime layout:
 *   units / motors are columnar ({ cols, rows }) and are expanded once below.
 *   cbal is [mid, weight, dcg, maxMove, missingWeight, isUser, aux[]] per master.
 * The readable object dump is db/suite-db.json.
 */
(function (root) {
  'use strict';
  const DATA = ${JSON.stringify(payload)};
  const DB = (root.SuiteDB = root.SuiteDB || {});

  /* ---- expand columnar tables once ---- */
  const expand = (t) => t.rows.map((row) => {
    const o = {};
    for (let i = 0; i < t.cols.length; i++) o[t.cols[i]] = row[i];
    return o;
  });
  const units = expand(DATA.units);
  const motors = expand(DATA.motors);

  /* ---- indexes ---- */
  const groupBy = (arr, key) => {
    const m = new Map();
    for (const item of arr) {
      const k = item[key];
      if (k === null || k === undefined) continue;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(item);
    }
    return m;
  };
  const uniqueBy = (arr, key) => {
    const m = new Map();
    for (const item of arr) if (item[key] !== null && item[key] !== undefined && !m.has(item[key])) m.set(item[key], item);
    return m;
  };

  const unitByKey = uniqueBy(units, 'id');
  const unitsByUnitId = groupBy(units, 'unitId');
  const crankByKey = uniqueBy(DATA.cranks, 'id');
  const cranksById = groupBy(DATA.cranks, 'id');
  const crankByCid = uniqueBy(DATA.cranks, 'cid');
  const masterByMid = uniqueBy(DATA.masterWeights, 'mid');
  const auxByAid = uniqueBy(DATA.auxWeights, 'aid');
  const rodByKey = uniqueBy(DATA.rods, 'rodId');
  const tapersByRod = groupBy(DATA.tapers, 'rodId');
  const tubingByRodDiameter = groupBy(DATA.tubing, 'rodDiameterId');
  const motorByKey = uniqueBy(motors, 'motorId');
  const empiricalByRodNumber = groupBy(DATA.empiricalTapers, 'rodNumber');
  const guidesByKey = uniqueBy(DATA.moldedGuides, 'guideId');
  const guideDiametersByGuide = groupBy(DATA.moldedGuideDiameters, 'guideId');
  const mappedDesignById = groupBy(DATA.mappedRodDesign, 'mappedId');

  /* ---- expand the CBal tree: crank -> masters -> aux ---- */
  const cbal = {};
  for (const [crankId, masters] of Object.entries(DATA.cbal)) {
    cbal[crankId] = {
      crank: crankId,
      masters: masters.map((m) => {
        const master = masterByMid.get(m[0]);
        return {
          mid: m[0],
          id: master ? master.id : 'MID-' + m[0],
          weight: m[1],
          dcg: m[2],
          maxMove: m[3],
          missingWeight: !!m[4],
          source: m[5] ? 'user' : 'lufkin',
          aux: m[6].map((a) => {
            const aux = auxByAid.get(a[0]);
            return {
              aid: a[0],
              id: aux ? aux.id : 'AID-' + a[0],
              weight: a[1],
              dcg: a[2],
              source: a[3] ? 'user' : 'lufkin'
            };
          })
        };
      })
    };
  }

  /* ---- public data ---- */
  DB.meta = DATA.meta;
  DB.units = units;
  DB.cranks = DATA.cranks;
  DB.masterWeights = DATA.masterWeights;
  DB.auxWeights = DATA.auxWeights;
  DB.cbal = cbal;
  DB.rods = DATA.rods;
  DB.tapers = DATA.tapers;
  DB.tubing = DATA.tubing;
  DB.motors = motors;
  DB.empiricalTapers = DATA.empiricalTapers;
  DB.moldedGuides = DATA.moldedGuides;
  DB.moldedGuideDiameters = DATA.moldedGuideDiameters;
  DB.fiberglassRods = DATA.fiberglassRods;
  DB.mappedRodDesign = DATA.mappedRodDesign;

  /* ---- lookups ---- */
  DB.unit = (id) => unitByKey.get(Number(id)) || null;
  DB.unitsByUnitId = (unitId) => (unitsByUnitId.get(unitId) || []).slice();
  DB.crank = (crankId) => crankByKey.get(String(crankId || '').toUpperCase()) || null;
  DB.cranksById = (crankId) => (cranksById.get(String(crankId || '').toUpperCase()) || []).slice();
  DB.crankByCid = (cid) => crankByCid.get(Number(cid)) || null;
  DB.cbalFor = (ref) => {
    const s = String(ref == null ? '' : ref);
    if (cbal[s]) return cbal[s];
    const c = crankByKey.get(s.toUpperCase());
    return c ? cbal[String(c.cid)] || null : null;
  };
  DB.crankList = () => DATA.cranks.filter((c) => c.id).slice()
    .sort((a, b) => a.id.localeCompare(b.id) || a.cid - b.cid);
  DB.crankOptions = () => DB.crankList().map((c) => ({
    value: c.cid,
    label: c.id + (c.mfr ? ' — ' + c.mfr : '') + (c.moment != null ? ' (M ' + c.moment + ')' : '')
  }));
  DB.master = (mid) => masterByMid.get(Number(mid)) || null;
  DB.aux = (aid) => auxByAid.get(Number(aid)) || null;
  DB.rod = (rodId) => rodByKey.get(Number(rodId)) || null;
  DB.tapersForRod = (rodId) => (tapersByRod.get(Number(rodId)) || []).slice();
  DB.tubingForRodDiameter = (rodDiameterId) => (tubingByRodDiameter.get(Number(rodDiameterId)) || []).slice();
  DB.motor = (motorId) => motorByKey.get(String(motorId || '').toUpperCase()) || null;
  DB.empiricalTapersForRod = (rodNumber) => (empiricalByRodNumber.get(Number(rodNumber)) || []).slice();
  DB.guide = (guideId) => guidesByKey.get(Number(guideId)) || null;
  DB.guideDiameters = (guideId) => (guideDiametersByGuide.get(Number(guideId)) || []).slice();
  DB.mappedDesign = (mappedId) => (mappedDesignById.get(Number(mappedId)) || []).slice();

  /**
   * Stroke length for an arbitrary crank radius R on a conventional unit,
   * using the TorqueFactors-Kinematics.xls "Conventional" sheet formula:
   * stroke = max J(theta), J = A * (Cb - G).
   */
  DB.strokeFor = (unitOrId, R) => {
    const u = typeof unitOrId === 'object' && unitOrId ? unitOrId : DB.unit(unitOrId);
    if (!u) return null;
    const A = u.A, P = u.P, C = u.C, I = u.I, K = u.K;
    if (!(A > 0 && P > 0 && C > 0 && I > 0 && K > 0 && R > 0)) return null;
    const Phi = Math.asin(I / K);
    const cosCb = (C * C + K * K - (P + R) * (P + R)) / (2 * C * K);
    if (cosCb < -1 || cosCb > 1) return null;
    const Cb = Math.acos(cosCb);
    let maxJ = 0;
    for (let deg = 0; deg <= 360 + 1e-9; deg += 0.25) {
      const d = (deg * Math.PI) / 180 - Phi;
      const F = Math.sqrt(R * R + K * K - 2 * R * K * Math.cos(d));
      if (F <= 1e-12) continue;
      const cosG = (C * C + F * F - P * P) / (2 * C * F);
      const sinG = (R * Math.sin(d)) / F;
      if (cosG < -1 || cosG > 1 || sinG < -1 || sinG > 1) continue;
      const G = Math.acos(cosG) - Math.asin(sinG);
      const J = A * (Cb - G);
      if (J > maxJ) maxJ = J;
    }
    return maxJ > 0 ? Math.round(maxJ * 100) / 100 : null;
  };

  /** Crank-hole stroke table for a unit: [{ hole, R, stroke }]. */
  DB.crankHoles = (unitOrId) => {
    const u = typeof unitOrId === 'object' && unitOrId ? unitOrId : DB.unit(unitOrId);
    return u && Array.isArray(u.crankHoles) ? u.crankHoles : [];
  };

  DB.sourceLabel = (item) => (item && item.source === 'user' ? 'User' : 'Lufkin');
})(typeof window !== 'undefined' ? window : globalThis);
`;

fs.writeFileSync(path.join(OUT_DIR, 'suite-db.js'), js, 'utf8');

const kb = (n) => (n / 1024).toFixed(1) + ' KB';
console.log('Wrote db/suite-db.js  ' + kb(Buffer.byteLength(js)));
console.log('Wrote db/suite-db.json ' + kb(Buffer.byteLength(json)));
console.log('Counts:', JSON.stringify(data.meta.counts));
if (missing.masters.size || missing.aux.size || missing.cmaOrphans) {
  console.log('Warnings:', JSON.stringify(data.meta.warnings));
}
