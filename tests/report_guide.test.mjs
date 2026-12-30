/* Checks that the report-reading handbook stays navigable and aligned with the printed report. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'grod/report-guide.html'), 'utf8');
const md = fs.readFileSync(path.join(root, 'GRoD_REPORT_USER_GUIDE.md'), 'utf8');
const report = fs.readFileSync(path.join(root, 'grod/js/ui/report.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'grod/index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

const titles = [
  'EXECUTIVE SUMMARY', 'WELLBORE & SURFACE UNIT SYSTEM SCHEMATIC',
  'PREDICTION OF ROD PUMPING SYSTEM PERFORMANCE',
  'ROD LOADING AT SPECIAL DEPTHS', 'ELECTRIC AND POWER SUMMARY',
  'DYNAMOMETER CARD & REDUCER TORQUE', 'MOTOR CURRENT, POWER FACTOR & kW INPUT',
  'AXIAL LOAD & BUCKLING TENDENCY', 'INPUT DATA SUMMARY & WELLBORE PARAMETERS',
];
// Titles may be HTML-escaped in the report template, so count the pageOpen calls instead.
assert.equal((report.match(/\$\{pageOpen\(/g) || []).length, titles.length, 'report has nine logical sections');
for (const title of titles) {
  assert.ok(report.includes(title), `report contains section ${title}`);
}
for (const id of ['before-interpreting', 'read-in-order', 'output-parameters', 'worked-example', 'troubleshooting', 'calculation-notes']) {
  assert.ok(md.includes(`id="${id}"`), `Markdown section ${id}`);
  assert.ok(html.includes(`id="${id}"`), `HTML section ${id}`);
  assert.ok(html.includes(`href="#${id}"`), `HTML navigation ${id}`);
}
for (const text of ['29,464 lbf', '96.5%', '86.8%', '64.0%', '−1,313 psi', '83.5 A', '377 BPD']) {
  assert.ok(md.includes(text), `worked example includes ${text}`);
  assert.ok(html.includes(text), `HTML worked example includes ${text}`);
}
for (const target of [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1])) {
  if (target.startsWith('#')) {
    assert.ok(html.includes(`id="${target.slice(1)}"`), `in-page link ${target}`);
  } else if (!/^[a-z]+:/i.test(target)) {
    const resolved = path.resolve(root, 'grod', decodeURIComponent(target));
    assert.ok(fs.existsSync(resolved), `local link resolves: ${target}`);
  }
}
assert.equal((app.match(/href="report-guide.html"[^>]*>Report Help<\/a>/g) || []).length, 2,
  'header and results action bar offer Report Help buttons');
assert.ok(sw.includes("'/grod/report-guide.html'"), 'guide is cached offline');
console.log('report_guide: all checks passed');
