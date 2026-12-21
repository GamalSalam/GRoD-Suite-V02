/**
 * Shared database checks.
 *   node tests/suite_db.test.mjs
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

await import(pathToFileURL(path.join(__dirname, '..', 'db', 'suite-db.js')).href);
await import(pathToFileURL(path.join(__dirname, '..', 'db', 'cbal-model.js')).href);

const DB = globalThis.SuiteDB;
const CB = globalThis.SuiteCBal;

assert.ok(DB, 'SuiteDB must be defined');
assert.ok(CB, 'SuiteCBal must be defined');

/* ---- counts ---- */
assert.equal(DB.units.length, 2484);
assert.equal(DB.cranks.length, 279);
assert.equal(DB.masterWeights.length, 305);
assert.equal(DB.auxWeights.length, 184);
assert.equal(DB.rods.length, 130);
assert.equal(DB.tapers.length, 761);
assert.equal(DB.tubing.length, 514);
assert.equal(DB.motors.length, 140);
assert.equal(DB.empiricalTapers.length, 186);
assert.equal(DB.moldedGuides.length, 61);
assert.equal(DB.moldedGuideDiameters.length, 222);
assert.equal(DB.fiberglassRods.length, 8);
assert.equal(DB.mappedRodDesign.length, 429);

/* ---- lookups ---- */
const u = DB.unit(1);
assert.equal(u.unitId, 'AC912-365-168');
assert.equal(u.reducerRating, 912);
assert.equal(u.maxStroke, 168);
assert.equal(DB.unitsByUnitId('AC912-365-168').length, 2);

assert.equal(DB.crank('C-42').cid, 1);
assert.equal(DB.crankByCid(1).id, 'C-42');
assert.equal(DB.crankList().length, 279);

assert.equal(DB.rod(1).name, 'API K');
assert.equal(DB.tapersForRod(1).length, 12);
assert.equal(DB.tubingForRodDiameter(1).length > 0, true);
assert.equal(DB.motor('EPII1HT').powerRating, 7.1);
assert.equal(DB.mappedDesign(2).length, 2);
assert.equal(DB.guide(1).name, 'Norris PPA-Standard');
assert.equal(DB.guideDiameters(1).length, 4);

/* ---- crank-hole stroke lengths (TorqueFactors-Kinematics.xls, Conventional sheet) ---- */
const lc320 = DB.unit(224); // LC320-305-100: A=129 P=132 C=111.07 I=111 K=175.55, R=42/36/30/24
assert.equal(lc320.unitId, 'LC320-305-100');
assert.deepEqual(lc320.crankHoles, [
  { hole: 1, R: 42, stroke: 100.71 },
  { hole: 2, R: 36, stroke: 85.51 },
  { hole: 3, R: 30, stroke: 70.75 },
  { hole: 4, R: 24, stroke: 56.29 }
]);
assert.deepEqual(DB.crankHoles(1), [
  { hole: 1, R: 53, stroke: 168.04 },
  { hole: 2, R: 46, stroke: 143.69 },
  { hole: 3, R: 39, stroke: 120.5 }
]);
assert.equal(DB.strokeFor(224, 36), 85.51);
assert.equal(DB.strokeFor(lc320, 36), 85.51);
assert.equal(DB.crankHoles(1010).length, 0); // no geometry -> skipped
assert.equal(DB.units.filter((x) => x.crankHoles.length > 0).length, 2329);
assert.equal(DB.units.reduce((s, x) => s + x.crankHoles.length, 0), 7344);

/* ---- CBal tree ---- */
const c42 = DB.cbalFor('C-42');
assert.ok(c42 && c42.masters.length === 21);
const withAux = c42.masters.find((m) => m.aux.length > 0);
assert.ok(withAux, 'C-42 must have at least one master with aux weights');
assert.ok(withAux.aux[0].weight > 0);

/* every crank tree is non-empty and every master has a numeric weight or is flagged */
let masters = 0;
let auxLinks = 0;
for (const [crankId, entry] of Object.entries(DB.cbal)) {
  assert.ok(entry.masters.length > 0, `${crankId} has no masters`);
  for (const m of entry.masters) {
    masters++;
    if (m.weight == null) assert.equal(m.missingWeight, true, `${crankId}/${m.mid} has null weight but is not flagged`);
    for (const a of m.aux) {
      auxLinks++;
      assert.ok(a.weight > 0, `${crankId}/${m.mid}/${a.aid} aux weight missing`);
    }
  }
}
assert.equal(masters, 3589);
assert.equal(auxLinks, 5276 - 3); // 3 orphan links are reported, not attached

/* ---- CBal math ---- */
const opts = CB.masterOptions('C-42');
assert.equal(opts[0].id, 'None');
assert.equal(opts.length, 22);

const m = CB.master('C-42', withAux.mid);
const a = CB.aux('C-42', withAux.mid, withAux.aux[0].aid);
const one = CB.slotMoment(m, a, 0);
assert.ok(Math.abs(one.moment - (m.weight * m.dcg + a.weight * a.dcg)) < 1e-6);

const ev = CB.evaluate('C-42', [
  { masterId: withAux.mid, auxId: withAux.aux[0].aid, move: 0 },
  { masterId: 0, auxId: 0, move: 0 },
  { masterId: 0, auxId: 0, move: 0 },
  { masterId: 0, auxId: 0, move: 0 }
]);
assert.equal(ev.existingM, ev.crankEffect + one.moment);
assert.ok(ev.maxM >= ev.minM);

/* solve: pick a crank/master with travel and hit a target between min and max */
let solved = null;
for (const c of DB.crankList()) {
  const entry = DB.cbalFor(c.cid);
  if (!entry) continue;
  const movable = entry.masters.find((x) => x.maxMove > 1 && x.weight > 0);
  if (!movable) continue;
  const slots = [
    { masterId: movable.mid, auxId: 0, move: null },
    { masterId: 0, auxId: 0, move: null },
    { masterId: 0, auxId: 0, move: null },
    { masterId: 0, auxId: 0, move: null }
  ];
  const crankId = c.cid;
  const base = CB.evaluate(crankId, slots);
  const target = (base.maxM + base.minM) / 2;
  const res = CB.solve(crankId, slots, target);
  assert.ok(res.feasible, `solve not feasible for ${crankId}`);
  assert.ok(Math.abs(res.existingM - target) < 1, `solve missed target for ${crankId}`);
  assert.ok(res.rows[0].move > 0 && res.rows[0].move <= movable.maxMove);
  solved = { crankId, target, res };
  break;
}
assert.ok(solved, 'no movable crank found for solve test');

/* pinned slot: fixed move is kept and its moment counted once in solved total */
const heavy = DB.cbalFor(819).masters.find((x) => x.id === '00LH');
assert.ok(heavy, 'crank 819 should have 00LH master');
const pinnedSlots = Array.from({ length: 4 }, (_, i) => ({
  masterId: heavy.mid, auxId: 0, move: i === 0 ? 10 : null
}));
const pinnedTarget = 1512185.511;
const pinned = CB.solve(819, pinnedSlots, pinnedTarget);
assert.equal(pinned.rows[0].move, 10);
assert.ok(pinned.feasible, 'pinned solve should hit target');
assert.ok(Math.abs(pinned.existingM - pinnedTarget) < 0.5);

console.log('suite_db: all checks passed');
console.log('  solve sample:', solved.crankId, 'target', Math.round(solved.target), '->', Math.round(solved.res.existingM),
  'move', solved.res.rows[0].move.toFixed(2), 'in');
