/**
 * Shared-DB integration checks for the browser apps.
 * Loads the DB + engine files exactly as each app's index.html does (in browser order)
 * and verifies DB-backed catalogs, 4-slot CBal evaluate/solve, and GSDyno's DB adapter.
 *   node tests/apps_db.test.mjs
 */
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const htmlScripts = (p) => [...read(p).matchAll(/<script defer src="([^"]+)"/g)].map((m) => m[1]);

/* ---- GRoD: DB-backed catalogs + demo simulation ---- */
{
  const ctx = {
    console, structuredClone, Float64Array, Math, JSON, performance, setTimeout, clearTimeout
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.localStorage = { getItem: () => null, setItem() {} };
  ctx.document = { getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: {} };
  vm.createContext(ctx);

  const scripts = htmlScripts('grod/index.html').filter((s) =>
    s.startsWith('../db/') || s.startsWith('js/engine/') || s.startsWith('js/offline/'));
  for (const s of scripts) {
    vm.runInContext(read(path.join('grod', s)), ctx, { filename: s });
  }
  const G = ctx.GRoD;
  assert.ok(G, 'GRoD engine must load');
  assert.ok(ctx.SuiteDB && ctx.SuiteCBal, 'shared DB and CBal model must load');

  const dbUnits = G.PUMPING_UNITS.filter((u) => u.dbSource === 'suite-db');
  assert.equal(dbUnits.length, 1992, 'DB-backed conventional pumping units');
  assert.equal(G.CRANK_CATALOG.length, 279);
  assert.equal(G.COUNTERWEIGHT_CATALOG.length, 498);
  assert.equal(G.MOTOR_CATALOG.length, 141);
  assert.ok(G.MOTOR_CATALOG.some((m) => m.id === 'CUSTOM'), 'CUSTOM motor option must be present');

  const u = G.findUnitById('LC912-365-168');
  assert.ok(u, 'LC912-365-168 must be in the GRoD catalog');
  assert.equal(u.crankId, '94110B');
  assert.equal(u.crankCid, 819);
  assert.equal(u.stroke, 169.44);
  assert.deepEqual(Array.from(u.strokes), [169.44, 146.54, 124.24, 102.39]);
  assert.equal(u.crankHoles.length, 4);

  const c1280 = G.findUnitById('C1280D-427-192');
  assert.ok(c1280, 'C1280D-427-192 must be in the GRoD catalog');
  assert.equal(c1280.desc, 'C1280D-427-192 with Crank GRC120D');
  assert.equal(c1280.mfr, 'LUFKIN LLS SLS SERIES');
  assert.equal(c1280.crankId, 'GRC120D');
  assert.equal(G.PUMPING_UNITS.filter((x) => String(x.id).toUpperCase() === 'C1280D-427-192').length, 1,
    'C1280D-427-192 must not be duplicated in the GRoD catalog');

  const c912 = G.findUnitById('C912D-365-168');
  assert.ok(c912, 'C912D-365-168 must be in the GRoD catalog');
  assert.equal(c912.desc, 'C912D-365-168 with Crank GRC120');
  assert.equal(c912.mfr, 'LUFKIN LLS SLS SERIES');
  assert.equal(c912.crankId, 'GRC120');

  const crank = G.CRANK_CATALOG.find((c) => String(c.cid) === '819');
  assert.ok(crank && crank.crankEffect === 463275);
  assert.equal(crank.masterWeights.length, 33);
  assert.ok(crank.masterWeights.some((m) => m.aux.length > 0), 'crank should expose auxiliary weights');
  assert.ok(crank.masterWeights.every((m) => m.maxMove > 0 || m.missingWeight), 'master weights should carry maxMove (except missing-weight rows)');

  let res = await G.runFullGRoDAnalysis(structuredClone(G.DEMO_CASES.vertical.caseData));
  assert.ok(Number.isFinite(res.torqueResult.effectiveCBalK));
  assert.ok(Number.isFinite(res.torqueResult.reducerLoadingPct));
  console.log('  ok GRoD catalogs:', dbUnits.length, 'DB units,', G.CRANK_CATALOG.length, 'cranks,',
    G.COUNTERWEIGHT_CATALOG.length, 'counterweights,', G.MOTOR_CATALOG.length, 'motors');
}

/* ---- GSDyno: DB-backed units/strokes + 4-slot CBal ---- */
{
  const ctx = {
    console, Math, JSON, performance, setTimeout, clearTimeout,
    fetch: () => Promise.reject(new Error('no network in test'))
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of [
    'db/suite-db.js',
    'db/cbal-model.js',
    'gsdyno/js/gb_database.js',
    'gsdyno/js/gb_solver.js'
  ]) {
    vm.runInContext(read(s), ctx, { filename: s });
  }
  const G = ctx.GSDyno;
  const D = G.GBDatabase;
  const S = G.GBSolver;
  const CB = ctx.SuiteCBal;
  await D.initDatabases();

  const summary = D.getSummary();
  assert.equal(summary.source, 'shared DB');
  assert.equal(summary.unitCount, 1992);
  assert.equal(summary.cwCount, 340);
  assert.equal(D.getUnits().length, 1992);
  assert.ok(D.getUnits().every((x) => x.gbRating > 0 && x.structLoad > 0 && x.A > 0 && x.P > 0 && x.C > 0 && x.I > 0 && x.K > 0));
  for (const x of D.getUnits()) {
    assert.ok(D.getStrokes(x.unitKey).length > 0, `${x.unitKey} must have crank-hole strokes`);
  }

  const u = D.getUnit('LC912-365-168');
  assert.ok(u, 'LC912-365-168 must be in GSDyno DB');
  assert.equal(u.gbRating, 912000);
  assert.equal(u.structLoad, 36500);
  assert.equal(u.crankCid, 819);
  assert.equal(u.crankEffect, 463275);
  assert.equal(u.crankType, '94110B');
  assert.equal(u.crankLength, 97.4);
  assert.equal(u.B_Unbal, -1500);
  assert.deepEqual(Array.from(D.getStrokes(u.unitKey), (s) => s.sl), [169.44, 146.54, 124.24, 102.39]);

  const c1280 = D.getUnit('C1280D-427-192');
  assert.ok(c1280, 'C1280D-427-192 must be in the GSDyno DB');
  assert.equal(c1280.unitDesc, 'C1280D-427-192 with Crank GRC120D');
  assert.equal(c1280.mfr, 'LUFKIN LLS SLS SERIES');
  assert.equal(c1280.crankType, 'GRC120D');
  assert.equal(D.getUnits().filter((x) => String(x.unitKey).toUpperCase() === 'C1280D-427-192').length, 1,
    'C1280D-427-192 must not be duplicated in the GSDyno DB');

  const c912 = D.getUnit('C912D-365-168');
  assert.ok(c912, 'C912D-365-168 must be in the GSDyno DB');
  assert.equal(c912.unitDesc, 'C912D-365-168 with Crank GRC120');
  assert.equal(c912.mfr, 'LUFKIN LLS SLS SERIES');
  assert.equal(c912.crankType, 'GRC120');

  const unmatched = D.getUnits().find((x) => x.crankCid == null);
  assert.ok(unmatched, 'expected some units without a matched CBal crank');
  assert.equal(unmatched.crankEffect, 0);

  /* 4-slot master + auxiliary evaluate */
  const cbal = CB.cbalFor(819);
  const withAux = cbal.masters.find((m) => m.weight > 0 && m.aux && m.aux.length > 0);
  assert.ok(withAux);
  const aux = withAux.aux[0];
  const evOne = CB.evaluate(819, [{ masterId: withAux.mid, auxId: aux.aid, move: 0 }]);
  assert.equal(evOne.crankEffect, 463275);
  assert.ok(Math.abs(evOne.rows[0].moment - (withAux.weight * withAux.dcg + aux.weight * aux.dcg)) < 1e-6);
  const evFour = CB.evaluate(819, Array.from({ length: 4 }, () => ({ masterId: withAux.mid, auxId: aux.aid, move: 0 })));
  assert.ok(Math.abs(evFour.existingM - (463275 + 4 * evOne.rows[0].moment)) < 1e-6);
  assert.equal(evFour.rows.length, 4);

  /* Quick CBE: 4 slots, conventional unit, solve for M_ic */
  const h = cbal.masters.find((m) => m.id === '00LH');
  assert.ok(h);
  const slots = Array.from({ length: 4 }, () => ({ masterId: h.mid, auxId: 0, move: null }));
  const q = S.calcQuickCBE({
    pprl: 22000, mprl: 9500, unit: u, stroke: { sl: 169.44, r: 47 },
    crankId: u.crankCid, slots
  });
  assert.equal(q.effCBE, 15750);
  assert.ok(q.tfMax > 0);
  assert.ok(Math.abs(q.mIc - (15750 - u.B_Unbal) * Math.abs(q.tfMax)) < 1e-6);
  assert.ok(q.solved && q.solved.feasible, 'M_ic must be reachable with 4 x 00LH');
  assert.ok(Math.abs(q.solved.existingM - Math.abs(q.mIc)) < 0.5);
  for (const row of q.solved.rows) {
    assert.ok(row.move > 0 && row.move < h.maxMove);
  }

  /* pinned move stays fixed while other slots share travel */
  const pinned = S.calcQuickCBE({
    pprl: 22000, mprl: 9500, unit: u, stroke: { sl: 169.44, r: 47 },
    crankId: u.crankCid,
    slots: slots.map((s, i) => ({ ...s, move: i === 0 ? 10 : null }))
  });
  assert.equal(pinned.solved.rows[0].move, 10);
  assert.ok(pinned.solved.feasible);
  const pMin = pinned.solved.crankEffect + pinned.solved.rows.reduce((s, r) => s + (r.pinned ? r.moment : r.momentAtMax), 0);
  const pMax = pinned.solved.crankEffect + pinned.solved.rows.reduce((s, r) => s + (r.pinned ? r.moment : r.momentAtZero), 0);
  assert.ok(Math.abs(pinned.solved.minM - pMin) < 1e-6, 'pinned solve minM');
  assert.ok(Math.abs(pinned.solved.maxM - pMax) < 1e-6, 'pinned solve maxM');

  /* negative recommended move is returned (not clamped) and flagged */
  const c829 = CB.cbalFor(829);
  const oro = c829.masters.find((m) => m.id === 'ORO');
  assert.ok(oro);
  const fourOro = Array.from({ length: 4 }, () => ({ masterId: oro.mid, auxId: 0 }));
  const highTarget = 1700000;
  const neg = CB.solve(829, fourOro.map((s) => ({ ...s, move: null })), highTarget);
  assert.ok(neg.rows.every((r) => r.move < 0), 'target above outermost moment must produce negative moves');
  assert.ok(neg.feasible && Math.abs(neg.existingM - highTarget) < 0.5);
  assert.ok(neg.negative && neg.outOfRange, 'negative/out-of-range flags');

  /* pin 2 slots, solve the other 2 */
  const twoPinned = fourOro.map((s, i) => ({ ...s, move: i < 2 ? 0 : null }));
  const pin2 = CB.solve(829, twoPinned, 1300205);
  assert.equal(pin2.rows[0].move, 0);
  assert.equal(pin2.rows[1].move, 0);
  assert.ok(pin2.rows[2].move > 0 && Math.abs(pin2.rows[2].move - pin2.rows[3].move) < 1e-9);
  assert.ok(pin2.feasible && Math.abs(pin2.existingM - 1300205) < 0.5);

  /* torque analysis with DB existing moment runs */
  const existingM = CB.evaluate(u.crankCid, slots.map((s) => ({ ...s, move: 0 }))).existingM;
  const analysis = S.runTorqueAnalysis({
    positions: [0, 50, 100, 50, 0],
    loads: [1000, 5000, 8000, 5000, 1000],
    spm: 8, unit: u, stroke: { sl: 169.44, r: 47 }, rotation: -1, existingM
  });
  assert.ok(analysis && Number.isFinite(analysis.summary.gbLoading));
  assert.ok(Number.isFinite(analysis.summary.M_optimized));

  console.log('  ok GSDyno DB:', summary.unitCount, 'units,', summary.cwCount, 'counterweights,',
    'quick CBE solve target', Math.round(Math.abs(q.mIc)), '->', Math.round(q.solved.existingM),
    'move', q.solved.rows[0].move.toFixed(2), 'in');
}

/* ---- GSDyno fallback without SuiteDB ---- */
{
  const ctx = {
    console, Math, JSON, performance, setTimeout, clearTimeout,
    fetch: () => Promise.reject(new Error('no network in test'))
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of ['gsdyno/js/gb_database.js', 'gsdyno/js/gb_solver.js']) {
    vm.runInContext(read(s), ctx, { filename: s });
  }
  const D = ctx.GSDyno.GBDatabase;
  await D.initDatabases();
  const summary = D.getSummary();
  assert.equal(summary.source, 'built-in');
  assert.equal(summary.unitCount, 6);
  assert.equal(summary.cwCount, 13);
  assert.equal(D.getStrokes('C-456').length, 4);
  const q = ctx.GSDyno.GBSolver.calcQuickCBE({
    pprl: 22000, mprl: 9500, unit: D.getUnit('C-456'), stroke: { sl: 120, r: 42 },
    cw1: D.getCounterweight('ORO'), cw2: D.getCounterweight('ORO')
  });
  assert.ok(q && q.mIc > 0 && q.movement, 'legacy fallback should still compute movement');
  console.log('  ok GSDyno fallback:', summary.unitCount, 'built-in units');
}

console.log('apps_db: all checks passed');
