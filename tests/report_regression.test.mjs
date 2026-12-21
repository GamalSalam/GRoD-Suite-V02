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
const suiteRoot = 'C:/myGit/GSuite/GRoD-Suite_02/grod/js';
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

// 3) render BRNICE-31 report HTML and check semantics
const c = G.parseINP6(fs.readFileSync(casePath, 'utf8'));
const res = G.runFullGRoDAnalysis(c);
const build = G.buildGRoDPdfReportHTML;
assert.ok(typeof build === 'function', 'buildGRoDPdfReportHTML available');
const html = build(res, 'english');
assert.ok(!/^\s*\*\* [A-Z]/.test(html), 'no ** headings in rendered HTML');
assert.ok(!/[^\x00-\x7F]/.test(html), 'rendered HTML must be pure ASCII');
assert.ok(!/<td>\d+\)<\/td>/.test(html), 'no stray ) in taper index cells');
assert.ok(!/0-0/.test(html) && !/0&ndash;0/.test(html), 'no perf 0-0 placeholders');
assert.ok(!/\(OK\)|\(WATCH\)|\(OVER\)/.test(html), 'no badge parentheses');
assert.ok(!/Auto Balance/.test(html), 'C\'BAL label must not say Auto Balance');
assert.ok(html.includes('SROD Defined'), 'C\'BAL option label says SROD Defined');
assert.ok(html.includes('Motor Load (% of Rating)'), 'prime mover power load label present');
assert.ok(html.includes('Motor Load (% of Rating):</td><td class="num">62.7'), 'Motor Load (% of Rating) shows 62.7 (62.71/100, power-based)');
assert.ok(html.includes('Motor Load (% Rated Amps)'), 'KPI motor load label');
assert.ok(html.includes('GRoD 2.0'), 'GRoD 2.0 branding');
assert.ok(html.includes('GRoD 2.0 EXPERT DESIGN SCORE'), 'GRoD 2.0 expert heading');

// semantic sanity checks (engine parity values for PRHP/pumpHP/buckling are tracked separately)
const es = res.electricalResult.summary;
assert.ok(es.primeMoverOutputHP > 0, 'prime mover output positive');
assert.ok(es.inputHpNonDetent > 0, 'power required positive');
assert.ok(es.inputHpDetent > 0, 'detent input positive');
const tr = res.torqueResult;
assert.ok(tr.motorPowerHp > 0, 'motorPowerHp positive');

console.log('report_regression: all checks passed');
