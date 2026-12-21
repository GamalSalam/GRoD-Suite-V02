// Loads the shared DB + GSDyno app scripts exactly in index.html order (root js/*.js, no DOM-dependent UI/charts),
// runs every demo well through the wave solver + diagnostics + gearbox analysis.
// Run: node tests/gsdyno_offline.mjs
import vm from 'vm'; import fs from 'fs'; import assert from 'node:assert/strict'; import path from 'path'; import { fileURLToPath } from 'url';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'gsdyno');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const files = [...html.matchAll(/<script defer src="([^"]+)"/g)].map((m) => m[1])
  .filter((s) => !s.endsWith('gb_charts.js') && !s.endsWith('js/ui.js'));
const ctx = {
  console, Math, JSON, performance, setTimeout, clearTimeout, TextDecoder, TextEncoder,
  atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  Uint8Array, Float64Array, ArrayBuffer, DataView,
  fetch: () => Promise.reject(new Error('no network in test')),
};
ctx.window = ctx; ctx.globalThis = ctx;
ctx.localStorage = { getItem: () => null, setItem() {} };
vm.createContext(ctx);
for (const f of files) vm.runInContext(fs.readFileSync(path.resolve(dir, f), 'utf8'), ctx, { filename: f });

const P = ctx.XDiag.Parsers, W = ctx.XDiag.WaveSolver, D = ctx.XDiag.Diagnostics;
const { GBDatabase, GBSolver } = ctx.GSDyno;
const CB = ctx.SuiteCBal;
await GBDatabase.initDatabases();
assert.equal(GBDatabase.getSummary().source, 'shared DB');
let n = 0;

const unit = GBDatabase.getUnit('LC912-365-168');
assert.ok(unit && unit.crankCid === 819, 'DB unit LC912-365-168 must match crank 819');
assert.equal(GBDatabase.getStrokes(unit.unitKey).length, 4);
n++;

for (const key of P.DEMO_KEYS) {
  let demo;
  try { demo = P.loadDemoCase(key); } catch (e) {
    if (/DOMParser/.test(e.message)) { console.log('  skip', key, '(needs a browser DOMParser)'); continue; }
    throw e;
  }
  const solver = W.solveInverseWave(demo, { totalStations: 28 });
  const diag = D.runDiagnostics(solver, demo);
  assert.ok(Number.isFinite(diag.matchScore10000) && diag.metrics && Number.isFinite(diag.metrics.grossStroke));
  n++;
  const stroke = { sl: GBDatabase.getStrokes(unit.unitKey)[0].sl, r: GBDatabase.getStrokes(unit.unitKey)[0].r };
  const c = demo.surfaceCard;
  const slots = Array.from({ length: 4 }, () => ({ masterId: 0, auxId: 0, move: 0 }));
  const existingM = CB.evaluate(unit.crankCid, slots).existingM;
  const g = GBSolver.runTorqueAnalysis({
    positions: c.map((p) => p.pos), loads: c.map((p) => p.load),
    spm: Number(demo.spm) || 5, unit, stroke, rotation: -1, existingM
  });
  assert.ok(g && Number.isFinite(g.summary.gbLoading) && Number.isFinite(g.summary.M_optimized));
  n++;
  console.log('  ok', key, diag.severity, 'GB load', (g.summary.gbLoading * 100).toFixed(1) + '%');
}
console.log('  ok demo cases + 4-slot CBal:', n, 'checks');

// Quick Access: recent assets + saved profiles (memory fallback when localStorage is empty/unavailable)
const QA = ctx.GSDyno.QuickAccess;
assert.ok(QA, 'QuickAccess module must be loaded');
QA.clearAll();
const profile = QA.saveProfile('Unit A setup', {
  unitKey: 'LC640-305-144', strokeSl: 145.9, crankCid: 829, rotation: '1',
  slots: [
    { masterId: 805, auxId: 0, move: -5 },
    { masterId: 0, auxId: 0, move: null },
    { masterId: 0, auxId: 0, move: null },
    { masterId: 0, auxId: 0, move: null }
  ]
});
assert.equal(profile.name, 'Unit A setup');
assert.equal(QA.listProfiles().length, 1);
assert.equal(QA.listProfiles()[0].slots[0].move, -5, 'profile keeps negative moves');
QA.addRecent('units', { unitKey: 'LC640-305-144', desc: 'LUFKIN C640-305-144' });
QA.addRecent('units', { unitKey: 'LC640-305-144', desc: 'updated desc' });
assert.equal(QA.listRecent('units').length, 1, 'recent units dedupe by unitKey');
assert.equal(QA.listRecent('units')[0].desc, 'updated desc');
QA.addRecent('cranks', { cid: 829, label: '94110CA/106110CA (CID 829)' });
assert.equal(QA.listRecent('cranks')[0].cid, 829);
QA.addRecent('cws', { crankCid: 829, slots: profile.slots, label: '94110CA/106110CA - ORO' });
assert.equal(QA.listRecent('cws').length, 1);
assert.equal(QA.listRecent('cws')[0].slots[0].masterId, 805);
assert.equal(QA.listRecent('cws')[0].slots[0].move, -5);
assert.equal(QA.deleteProfile(profile.id), true);
assert.equal(QA.listProfiles().length, 0);
QA.clearAll();
console.log('  ok Quick Access profiles + recents (memory fallback)');

console.log('  all GSDyno offline checks passed');
