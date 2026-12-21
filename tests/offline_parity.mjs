// Offline check: loads js/engine/*.js + js/offline/local-engine.js exactly as the browser does (in order),
// runs every demo well through the adapter and compares with calling the raw engine directly.
// Run: node tests/offline_parity.mjs
import vm from 'vm'; import fs from 'fs'; import assert from 'node:assert/strict'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'grod', 'js');
const html = fs.readFileSync(path.join(root, '..', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script defer src="(js\/(?:engine|offline)\/[^"]+)"/g)].map((m) => m[1]);
const ctx = { console, structuredClone, Float64Array, Math, JSON, performance, setTimeout, clearTimeout };
ctx.window = ctx; ctx.globalThis = ctx; ctx.localStorage = { getItem: () => null, setItem() {} };
ctx.document = { getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: {} };
vm.createContext(ctx);
let raw;
for (const s of scripts) {
  if (s.includes('local-engine')) raw = { ...ctx.GRoD }; // engine functions before the adapter wraps them
  vm.runInContext(fs.readFileSync(path.join(root, '..', s), 'utf8'), ctx, { filename: s });
}
const G = ctx.GRoD; let n = 0;
const enc = (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? { $n: String(v) } : ArrayBuffer.isView(v) ? Array.from(v) : v);
for (const k of Object.keys(G.DEMO_CASES)) {
  const c = G.DEMO_CASES[k].caseData;
  const exp = JSON.stringify(raw.runFullGRoDAnalysis(structuredClone(c)), enc);
  const got = JSON.stringify(await G.runFullGRoDAnalysis(c), enc);
  assert.equal(got, exp); n++; console.log('  ok runFullGRoDAnalysis', k, (got.length / 1024).toFixed(0) + ' KB');
}
const r = await G.calculateFluidProperties({ oilAPI: 35, waterCutPct: 50, waterSG: 1.02, gasSG: 0.7, pumpDepth: 5000, pip: 200, temperatureF: 160, glr: 100 });
assert.ok(r && typeof r === 'object'); n++; console.log('  ok helper calculateFluidProperties');
console.log(n + ' checks passed');
