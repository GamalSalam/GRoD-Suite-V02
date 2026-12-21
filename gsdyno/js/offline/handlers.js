/* GSDyno offline calculation handlers.
 * Same handlers the Worker ran (copied unchanged from gsdyno-worker_PRIVATE/src/index.js), now called locally.
 * Must load AFTER js/engine/*.js and BEFORE js/ui/gb_catalog.js (which replaces GSDyno.GBDatabase with the screen-side catalog). */
(function (root) {
  'use strict';
  const { WaveSolver, DeviatedSolver, Diagnostics } = root.XDiag;
  const { GBDatabase, GBSolver } = root.GSDyno;   // engine versions, captured now
  const EXTRA = root.GSDYNO_EXTRA_DB || {};
  class HttpError extends Error { constructor(status, code, message) { super(message || code); this.status = status; this.code = code; } }
  const fail = (status, code, message) => { throw new HttpError(status, code, message); };

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
function num(v, name) {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  if (!isNum(n)) fail(400, 'bad_input', `Invalid number: ${name}`);
  return n;
}

/* ------------------------------------------------------------------ database (built-in + private extras) */
let dbReady = false;
function ensureDb() {
  if (dbReady) return;
  const base = GBDatabase.EMBEDDED_DB;
  GBDatabase.applyDatabase({
    units: [...base.units, ...(EXTRA.units || [])],
    strokes: [...base.strokes, ...(EXTRA.strokes || [])],
    counterweights: [...base.counterweights, ...(EXTRA.counterweights || [])]
  }, 'built-in');
  dbReady = true;
}
function catalog() {
  ensureDb();
  const strokes = {};
  GBDatabase.getUnits().forEach((u) => { strokes[u.unitKey] = GBDatabase.getStrokes(u.unitKey).map((s) => s.sl); });
  return {
    units: GBDatabase.getUnits().map((u) => ({ unitKey: u.unitKey, unitDesc: u.unitDesc })),
    strokes,
    counterweights: GBDatabase.getCounterweights().map((c) => ({ cwType: c.cwType, weight: c.weight, armLength: c.armLength }))
  };
}
const UNIT_FIELDS = ['gbRating', 'structLoad', 'A', 'P', 'C', 'I', 'K', 'crankLength'];
function resolveUnit(b) {
  ensureDb();
  if (b.customUnit && typeof b.customUnit === 'object') {
    const c = b.customUnit;
    const u = { unitKey: String(c.unitKey || 'custom').slice(0, 40), unitDesc: String(c.unitDesc || '').slice(0, 80), beam: 0, crankType: '' };
    UNIT_FIELDS.forEach((f) => { u[f] = num(c[f], f); });
    u.crankEffect = isNum(parseFloat(c.crankEffect)) ? parseFloat(c.crankEffect) : 0;
    u.B_Unbal = isNum(parseFloat(c.B_Unbal)) ? parseFloat(c.B_Unbal) : 0;
    return u;
  }
  if (typeof b.unitKey !== 'string' || !b.unitKey) return null;
  const u = GBDatabase.getUnit(b.unitKey);
  if (!u) fail(400, 'unknown_unit', 'Unknown pumping unit.');
  return u;
}
function resolveStroke(b, unit) {
  if (b.customStroke && typeof b.customStroke === 'object') {
    const sl = num(b.customStroke.sl, 'stroke length'), r = num(b.customStroke.r, 'crank radius');
    if (sl <= 0 || r <= 0) fail(400, 'bad_input', 'Stroke values must be positive.');
    return { sl, r };
  }
  if (!unit || b.strokeLength === undefined || b.strokeLength === null || b.strokeLength === '') return null;
  const sl = num(b.strokeLength, 'strokeLength');
  const s = GBDatabase.getStrokes(unit.unitKey).find((x) => Math.abs(x.sl - sl) < 0.01);
  if (!s) fail(400, 'unknown_stroke', 'Unknown stroke length for this unit.');
  return s;
}
function cwObj(c) {
  if (!c || typeof c !== 'object') return { weight: 0, armLength: 0 };
  const w = parseFloat(c.weight), a = parseFloat(c.armLength);
  if (!isNum(w) || !isNum(a) || w < 0 || a < 0) fail(400, 'bad_input', 'Invalid counterweight.');
  return { weight: w, armLength: a };
}
function cwOrNull(c) {
  if (c === null || c === undefined) return null;
  return cwObj(c);
}
function manualMv(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = parseFloat(v);
  return isNum(n) ? n : null;
}
function arr(v, name, min, max) {
  if (!Array.isArray(v) || v.length < min || v.length > max) fail(400, 'bad_input', `Invalid ${name}.`);
  for (let i = 0; i < v.length; i++) if (!isNum(v[i])) fail(400, 'bad_input', `Invalid ${name}.`);
  return v;
}

/* ------------------------------------------------------------------ calculation handlers */
function moveOut(m) {
  if (!m) return null;
  return { mv1: m.mv1, mv2: m.mv2, side2active: m.side2active, manualOverride: m.manualOverride };
}

function hDiagnose(b) {
  const well = b.well;
  if (!well || typeof well !== 'object') fail(400, 'bad_input', 'Missing well.');
  if (!Array.isArray(well.surfaceCard) || well.surfaceCard.length < 8 || well.surfaceCard.length > 3000) fail(400, 'bad_input', 'Invalid surface card.');
  const useDeviated = Array.isArray(well.survey) && well.survey.length >= 2;
  const solver = useDeviated
    ? DeviatedSolver.solveDeviatedWave(well, { totalStations: 28 })
    : WaveSolver.solveInverseWave(well, { totalStations: 28 });
  const diag = Diagnostics.runDiagnostics(solver, well);
  const rodStress = Diagnostics.computeRodTaperStress ? Diagnostics.computeRodTaperStress(well, solver) : [];
  const tapers = WaveSolver.normalizeTapers(well);
  return { mode: useDeviated ? 'deviated' : 'vertical', solver, diag, rodStress, tapers };
}

function hGearbox(b) {
  const unit = resolveUnit(b);
  const stroke = resolveStroke(b, unit);
  if (!unit || !stroke) fail(400, 'bad_input', 'Select unit and stroke.');
  const positions = arr(b.positions, 'positions', 8, 5000);
  const loads = arr(b.loads, 'loads', 8, 5000);
  if (positions.length !== loads.length) fail(400, 'bad_input', 'Card arrays differ in length.');
  const ex = b.existing || {};
  const mv1 = parseFloat(ex.mv1) || 0, mv2 = parseFloat(ex.mv2) || 0;
  const existingM = GBSolver.calcCounterBalance(unit, cwObj(ex.cw1), mv1, cwObj(ex.cw2), mv2);
  const rotation = parseInt(b.rotation, 10) === 1 ? 1 : -1;
  const spm = isNum(parseFloat(b.spm)) ? parseFloat(b.spm) : 5;
  const a = GBSolver.runTorqueAnalysis({ positions, loads, spm, unit, stroke, rotation, existingM });
  if (!a) fail(400, 'bad_input', 'Analysis not possible.');

  const s = a.summary;
  const results = a.results.map((r) => ({
    deg: r.deg, prPos: r.prPos, load: r.load, isUp: r.isUp,
    wellLoadTorque: r.wellLoadTorque, cbeOptTorque: r.cbeOptTorque, cbeExistTorque: r.cbeExistTorque,
    gbCurrentTorque: r.gbCurrentTorque, gbOptTorque: r.gbOptTorque, permLoad: r.permLoad,
    netTorque: r.netTorque, cbeTorque: r.cbeTorque
  }));
  const summary = {
    gbLoading: s.gbLoading, gbLoadingOpt: s.gbLoadingOpt, clf: s.clf, prWorkFtLbf: s.prWorkFtLbf,
    prPowerHp: s.prPowerHp, motorPowerHp: s.motorPowerHp, peakCurrentSigned: s.peakCurrentSigned,
    peakOptSigned: s.peakOptSigned, M_optimized: s.M_optimized, M_existing: s.M_existing,
    gbRating: s.gbRating, structLoad: s.structLoad
  };
  const split = { upstroke: a.split.upstroke, downstroke: a.split.downstroke, peakLoad: a.split.peakLoad, minLoad: a.split.minLoad };

  let movement = null;
  if (b.install && typeof b.install === 'object') {
    movement = moveOut(GBSolver.calcCWMovement(s.M_optimized, unit.crankEffect, unit.crankLength,
      cwOrNull(b.install.cw1), cwOrNull(b.install.cw2), manualMv(b.install.manualMv1)));
  }
  return { analysis: { split, results, summary }, movement };
}

function hCwMove(b) {
  const unit = resolveUnit(b);
  if (!unit) fail(400, 'bad_input', 'Select a unit.');
  const mOpt = num(b.mOptimized, 'mOptimized');
  return moveOut(GBSolver.calcCWMovement(mOpt, unit.crankEffect, unit.crankLength,
    cwOrNull(b.cw1), cwOrNull(b.cw2), manualMv(b.manualMv1)));
}

function hQuickCbe(b) {
  const unit = resolveUnit(b);
  const stroke = unit ? resolveStroke(b, unit) : null;
  const pprl = parseFloat(b.pprl), mprl = parseFloat(b.mprl);
  const out = GBSolver.calcQuickCBE({
    pprl, mprl, unit, stroke, cw1: cwOrNull(b.cw1), cw2: cwOrNull(b.cw2), manualMv1: manualMv(b.manualMv1)
  });
  if (!out) return null;
  return { effCBE: out.effCBE, tfMax: out.tfMax, mIc: out.mIc, movement: moveOut(out.movement) };
}

  const HANDLERS = { diagnose: hDiagnose, gearbox: hGearbox, catalog: () => catalog(), cwmove: hCwMove, quickcbe: hQuickCbe };
  root.GSDyno = root.GSDyno || {};
  root.GSDyno.OfflineHandlers = { HANDLERS, HttpError };
})(window);
