/**
 * Report HTML regression checks (backlog: report formatting / branding / semantics).
 *   node tests/report_regression.test.mjs
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', 'grod', 'js');
const suiteRoot = root;
const casePath = 'C:/myGit/GSuite/SROD/report/BRENICE-31.inp6e';

// Load engine like the offline test does
const ctx = { console, structuredClone, Float64Array, Math, JSON, performance, setTimeout, clearTimeout };
ctx.window = ctx; ctx.globalThis = ctx; ctx.localStorage = { getItem: () => null, setItem: () => {} };
ctx.document = { getElementById: () => null, querySelectorAll: () => [], addEventListener: () => {}, documentElement: {} };
vm.createContext(ctx);
for (const f of ['catalog.js','apiTables.js','gsrodData.js','units.js','fluidAndIpr.js','kinematics.js','rodAndApi.js','deviation.js','waveSolver.js','expertSystem.js','engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'engine', f), 'utf8'), ctx, { filename: f });
}
const G = ctx.GRoD;

// Load report.js into the same context (defines GRoD.buildGRoDPdfReportHTML)
vm.runInContext(fs.readFileSync(path.join(suiteRoot, 'ui', 'report.js'), 'utf8'), ctx, { filename: 'report.js' });

// 1) report.js source checks
const reportSrc = fs.readFileSync(path.join(suiteRoot, 'ui', 'report.js'), 'utf8');
assert.ok(!/^\s*\*\* [A-Z]/.test(reportSrc), 'no literal ** headings in report.js');
assert.ok(!/[^\x00-\x7F]/.test(reportSrc), 'report.js must be pure ASCII');
assert.ok(!reportSrc.includes('${d.taperIndex})'), 'no stray ) after taper index');
assert.ok(reportSrc.includes("'SROD Defined'"), 'C\'BAL option label must say SROD Defined');
assert.ok(reportSrc.includes('GRoD 2.0 Expert Design Score'), 'branding GRoD 2.0');
assert.ok(!/GSOD|GSROD|GSRoD/.test(reportSrc), 'no legacy brand spellings');

// 2) mirror check: report copy under SROD\report\GRoD_js\ui\report.js must be byte-identical
const mirror = 'C:/myGit/GSuite/SROD/report/GRoD_js/ui/report.js';
if (fs.existsSync(mirror)) assert.equal(fs.readFileSync(mirror, 'utf8'), reportSrc, 'report.js mirror identical');

// 3) render report HTML across all built-in demo cases and verify invariants
const build = G.buildGRoDPdfReportHTML;
assert.ok(typeof build === 'function', 'buildGRoDPdfReportHTML available');

const checkHtml = (label, res, html) => {
  assert.ok(!/^\s*\*\* [A-Z]/m.test(html), `${label}: no ** headings in rendered HTML`);
  assert.ok(!/[^\x00-\x7F]/.test(html), `${label}: rendered HTML must be pure ASCII`);
  assert.ok(!/<td>\d+\)<\/td>/.test(html), `${label}: no stray ) in taper index cells`);
  assert.ok(!/0-0/.test(html) && !/0&ndash;0/.test(html), `${label}: no perf 0-0 placeholders`);
  assert.ok(!/\(OK\)|\(WATCH\)|\(OVER\)/.test(html), `${label}: no badge parentheses`);
  assert.ok(!/Auto Balance/.test(html), `${label}: C'BAL label must not say Auto Balance`);
  assert.ok(html.includes('Motor Load (% of Rating)'), `${label}: prime mover power load label present`);
  assert.ok(html.includes('Motor Load (% Rated Amps)'), `${label}: KPI motor load label`);
  assert.ok(html.includes('GRoD 2.0'), `${label}: GRoD 2.0 branding`);
  assert.ok(html.includes('GRoD 2.0 Expert Design Score'), `${label}: GRoD 2.0 expert heading`);

  const es = res.electricalResult.summary;
  assert.ok(es.primeMoverOutputHP > 0, `${label}: prime mover output positive`);
  assert.ok(es.inputHpNonDetent > 0, `${label}: power required positive`);
  assert.ok(es.inputHpDetent > 0, `${label}: detent input positive`);
  assert.ok(res.torqueResult.motorPowerHp > 0, `${label}: motorPowerHp positive`);
};

for (const [key, demo] of Object.entries(G.DEMO_CASES)) {
  const res = G.runFullGRoDAnalysis(structuredClone(demo.caseData));
  const html = build(res, 'english');
  checkHtml(key, res, html);
  if (res.unit.unitType === 3) {
    assert.ok(html.includes('Air Cylinder Load'), `${key}: air-balanced C'BAL must display force, not moment`);
  }
  if (key === 'sethos38') {
    assert.ok(html.includes('2 - 146.5 (in) / 49.12'), 'sethos38: Dim R resolves active crank hole 2 (49.12 in)');
  }
}

// 4) verify Min-Energy Balance label for cbalOption === 2
{
  const c2 = structuredClone(G.DEMO_CASES.vertical.caseData);
  c2.unit.cbalOption = 2;
  const r2 = G.runFullGRoDAnalysis(c2);
  const h2 = build(r2, 'english');
  assert.ok(h2.includes('Min-Energy Balance'), 'cbalOption=2 must display Min-Energy Balance');
}

// 5) verify wave axial consistency (no double-subtracted hydrostatic pHydro*A)
{
  const c0 = structuredClone(G.DEMO_CASES.vertical.caseData);
  const r0 = G.runFullGRoDAnalysis(c0);
  const ap = r0.waveResult.axialProfile;
  const last = ap[ap.length - 1];
  const penult = ap[ap.length - 2];
  const pPen = c0.well.tubingPressure + c0.well.tubingGradient * penult.md;
  const aPen = 0.7853982 * penult.diam * penult.diam;
  assert.ok(Math.abs((penult.effMin - penult.minLoad) - pPen * aPen) < 1, 'axialProfile effMin - minLoad == pHydro*A at interior node');
  const pLast = c0.well.tubingPressure + c0.well.tubingGradient * last.md;
  const aLast = 0.7853982 * last.diam * last.diam;
  assert.ok(Math.abs((last.effMin - last.minLoad) - pLast * aLast) < 1, 'axialProfile effMin - minLoad == pHydro*A at pump node');
  const rDev = G.runFullGRoDAnalysis(structuredClone(G.DEMO_CASES.deviated.caseData));
  assert.ok(rDev.devAnalysis.summary.minEffectiveAxial >= -1, 'static frictionless deviated pass-0 effective axial not double-subtracted');
  const cMu0 = structuredClone(G.DEMO_CASES.deviated.caseData);
  cMu0.rods.rodFrictionCoeff = 0;
  const rMu0 = G.runFullGRoDAnalysis(cMu0);
  assert.ok(rMu0.waveResult.summary.lossAlongRodStringHP < rDev.waveResult.summary.lossAlongRodStringHP - 10, 'explicit mu=0 must not fall back to 0.2');
}

// 6) optional local Windows SROD reference case checks
if (fs.existsSync(casePath)) {
  const c = G.parseINP6(fs.readFileSync(casePath, 'utf8'));
  const res = G.runFullGRoDAnalysis(c);
  const html = build(res, 'english');
  checkHtml('BRENICE-31', res, html);
  assert.ok(html.includes('SROD Defined'), 'BRENICE-31: C\'BAL option label says SROD Defined');
  const motorHP = res.electricalResult.motorSpec.powerRatingHP || res.electricalResult.motorSpec.hp || 1;
  const expectedPct = ((100 * res.torqueResult.motorPowerHp) / motorHP).toFixed(1);
  assert.ok(html.includes(`Motor Load (% of Rating):</td><td class="num">${expectedPct}`), `Motor Load (% of Rating) matches power-based formula (${expectedPct}%)`);
} else {
  console.log('report_regression: skipped optional BRENICE-31.inp6e check (file not present)');
}

console.log('report_regression: all checks passed');
