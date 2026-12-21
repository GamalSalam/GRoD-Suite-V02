/**
 * Scoped Hardware Profiles checks (UI filter only).
 *
 * Verifies:
 *   - Profile CRUD, clone, active selection, transient Show All, JSON export/import.
 *   - Non-destructive catalog filtering with out-of-profile current/imported ID injection.
 *   - GRoD .inp6 import of a well whose unit is outside the active profile loads the
 *     unit unchanged and calculates identically (no console errors, no reset selection).
 *   - GSDyno unit/crank/weight filtering follows the same guarantees on DB-backed catalogs.
 *
 * Run: node tests/hardware_profiles.test.mjs
 */
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const htmlScripts = (p) => [...read(p).matchAll(/<script defer src="([^"]+)"/g)].map((m) => m[1]);
const plain = (v) => JSON.parse(JSON.stringify(v));

function makeStorage(initial) {
  const map = new Map(initial ? [[initial.key, initial.value]] : []);
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); }
  };
}

function makeConsole(errors) {
  return {
    log: (...a) => console.log(...a),
    info: (...a) => console.info(...a),
    debug: (...a) => console.debug(...a),
    warn: (...a) => { errors.push(['warn', ...a]); },
    error: (...a) => { errors.push(['error', ...a]); }
  };
}

/* ---------------------------------------------------------------------------
 * 1. HardwareProfiles module: CRUD, clone, Show All, JSON export/import
 * ------------------------------------------------------------------------- */
{
  const errors = [];
  const storage = makeStorage();
  const ctx = {
    console: makeConsole(errors),
    structuredClone,
    Math, JSON, Date, Number, String, Array, Object, Set, Boolean, Error,
    localStorage: storage,
    addEventListener() {}
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('js/hardware-profiles.js'), ctx, { filename: 'js/hardware-profiles.js' });
  const HP = ctx.HardwareProfiles;
  assert.ok(HP, 'HardwareProfiles module must load');
  assert.equal(HP.getActiveId(), null, 'default active profile is All Equipment (No Filter)');
  assert.equal(HP.getActive(), null);
  assert.equal(HP.isFiltering(), false);

  const baseTs = 1700000000000;
  const created = HP.save({
    name: '  North Field Scope  ',
    allowed: {
      units: [' LC912-365-168 ', 'LC912-365-168', 'LC640-305-144'],
      cranks: ['819', 819],
      masterWeights: ['805'],
      auxWeights: []
    },
    createdAt: baseTs,
    updatedAt: baseTs
  });
  assert.ok(/^hp-/.test(created.id), 'profile gets an id');
  assert.equal(created.name, 'North Field Scope');
  assert.deepEqual(plain(created.allowed), {
    units: ['LC912-365-168', 'LC640-305-144'],
    cranks: ['819'],
    masterWeights: ['805'],
    auxWeights: []
  }, 'allowed lists normalized (trim + dedupe)');
  assert.equal(HP.list().length, 1);
  assert.equal(HP.list()[0].createdAt >= baseTs, true);

  const second = HP.save({ name: 'Area B', allowed: { units: ['LM640-305-144'], cranks: [], masterWeights: [], auxWeights: [] } });
  const updated = HP.save({
    id: created.id,
    name: 'North Field Scope v2',
    allowed: { ...created.allowed, auxWeights: ['12'] }
  });
  assert.equal(updated.id, created.id, 'updating keeps the profile id');
  assert.equal(updated.name, 'North Field Scope v2');
  assert.equal(updated.allowed.auxWeights[0], '12');
  assert.equal(HP.list().length, 2, 'update must not duplicate profile');

  const clone = HP.cloneProfile(created.id);
  assert.ok(clone && clone.id !== created.id, 'clone gets a new id');
  assert.equal(clone.name, 'North Field Scope v2 (Copy)');
  assert.deepEqual(plain(clone.allowed), plain(updated.allowed));
  clone.allowed.units.push('MUTATED');
  assert.equal(HP.get(clone.id).allowed.units.includes('MUTATED'), false, 'clone has independent data');
  assert.equal(HP.get(created.id).allowed.units.includes('MUTATED'), false);

  // Active profile + transient Show All (does not edit profile)
  assert.equal(HP.setActive(created.id), created.id);
  assert.equal(HP.getActiveId(), created.id);
  assert.equal(HP.getActive().name, 'North Field Scope v2');
  assert.equal(HP.isFiltering(), true);
  const beforeShowAll = JSON.stringify(HP.list());
  HP.toggleShowAll();
  assert.equal(HP.getShowAll(), true);
  assert.equal(HP.isFiltering(), false, 'Show All temporarily pauses filtering');
  assert.equal(JSON.stringify(HP.list()), beforeShowAll, 'Show All never edits profiles');
  HP.setShowAll(false);
  assert.equal(HP.isFiltering(), true);
  assert.equal(HP.setActive('does-not-exist'), null, 'unknown active id falls back to All Equipment');
  assert.equal(HP.isFiltering(), false);

  // Persistence + JSON export/import
  HP.setActive(second.id);
  const exported = HP.exportJSON();
  const parsedExport = JSON.parse(exported);
  assert.equal(parsedExport.format, 'grod-suite-hardware-profiles');
  assert.equal(parsedExport.profiles.length, 3);
  assert.equal(plain(exported).includes('North Field Scope v2'), true);

  // Fresh context reading the same storage sees persisted profiles
  const ctx2 = {
    console: makeConsole(errors),
    Math, JSON, Date, Number, String, Array, Object, Set, Boolean, Error,
    localStorage: storage,
    addEventListener() {}
  };
  ctx2.window = ctx2; ctx2.globalThis = ctx2;
  vm.createContext(ctx2);
  vm.runInContext(read('js/hardware-profiles.js'), ctx2, { filename: 'js/hardware-profiles.js' });
  const HP2 = ctx2.HardwareProfiles;
  assert.equal(HP2.list().length, 3, 'profiles persist in localStorage');
  assert.equal(HP2.getActiveId(), second.id);

  HP2.clearAll();
  assert.equal(HP2.list().length, 0);
  const imported = HP2.importJSON(exported, { replace: true });
  assert.equal(imported.added, 3);
  assert.equal(HP2.list().length, 3, 'import restores exported profiles');
  assert.equal(HP2.get(created.id).allowed.units.includes('LC912-365-168'), true);
  assert.equal(HP2.getActiveId(), second.id, 'replace import restores exported activeId');
  const importedAgain = HP2.importJSON(exported);
  assert.equal(importedAgain.updated, 3, 're-import updates existing profile ids');
  assert.equal(HP2.list().length, 3);
  assert.throws(() => HP2.importJSON('not json'), /Invalid JSON/);
  assert.throws(() => HP2.importJSON('{"foo":1}'), /profiles/);

  // delete
  assert.equal(HP2.remove(second.id), true);
  assert.equal(HP2.getActiveId(), null, 'deleting active profile resets active to All Equipment');
  assert.equal(HP2.remove('missing-id'), false);
  assert.equal(errors.length, 0, `no console errors expected: ${JSON.stringify(errors)}`);
  console.log('  ok HardwareProfiles CRUD / clone / Show All / JSON export-import');
}

/* ---------------------------------------------------------------------------
 * 2. Non-destructive filterItems + out-of-profile injection (all categories)
 * ------------------------------------------------------------------------- */
{
  const errors = [];
  const storage = makeStorage();
  const ctx = {
    console: makeConsole(errors),
    Math, JSON, Date, Number, String, Array, Object, Set, Boolean, Error,
    localStorage: storage,
    addEventListener() {}
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('js/hardware-profiles.js'), ctx, { filename: 'js/hardware-profiles.js' });
  const HP = ctx.HardwareProfiles;

  const units = [
    { id: 'LC640-305-144', label: 'LC640-305-144 (Conventional)' },
    { id: 'LC912-365-168', label: 'LC912-365-168 (Conventional)' },
    { id: 'C-456', label: 'C-456 (Conventional)' }
  ];
  const snapshot = JSON.stringify(units);
  const refs = units.slice();
  const profile = HP.save({
    name: 'Only LC912',
    allowed: { units: ['LC912-365-168'], cranks: ['819'], masterWeights: ['805'], auxWeights: ['12'] }
  });
  HP.setActive(profile.id);

  const unitOpts = {
    getId: (u) => u.id,
    getLabel: (u) => u.label,
    selectedId: 'LC640-305-144',
    lookupSelected: (id) => units.find((u) => u.id === id) || null
  };
  const res = HP.filterItems('units', units, unitOpts);
  assert.equal(res.filtered, true);
  assert.equal(res.externalInjected, true);
  assert.equal(res.totalCount, 3);
  assert.equal(res.shownCount, 2);
  assert.equal(res.items[0].value, 'LC640-305-144', 'out-of-profile selection injected first');
  assert.equal(res.items[0].external, true);
  assert.match(res.items[0].label, /\(Not in profile\)$/);
  assert.ok(res.items.some((e) => e.value === 'LC912-365-168' && !e.external && !/Not in profile/.test(e.label)));
  assert.equal(res.items.some((e) => e.value === 'C-456'), false, 'other out-of-profile items hidden');
  assert.equal(JSON.stringify(units), snapshot, 'filterItems never mutates the master catalog');
  for (let i = 0; i < units.length; i++) assert.equal(units[i], refs[i]);

  // Allowed selected id: no external injection
  const resAllowed = HP.filterItems('units', units, { ...unitOpts, selectedId: 'LC912-365-168' });
  assert.equal(resAllowed.shownCount, 1);
  assert.equal(resAllowed.externalInjected, false);
  assert.equal(resAllowed.items[0].value, 'LC912-365-168');
  assert.equal(/\(Not in profile\)/.test(resAllowed.items[0].label), false);

  // Show All temporarily shows everything without editing profile
  HP.setShowAll(true);
  const resAll = HP.filterItems('units', units, unitOpts);
  assert.equal(resAll.filtered, false);
  assert.equal(resAll.shownCount, 3);
  assert.equal(resAll.externalInjected, false);
  assert.ok(resAll.items.some((e) => e.value === 'LC640-305-144'));
  assert.equal(HP.get(profile.id).allowed.units.length, 1, 'Show All leaves profile untouched');
  HP.setShowAll(false);

  assert.equal(HP.isAllowed('units', 'LC912-365-168'), true);
  assert.equal(HP.isAllowed('units', 'lc-912-365-168'), true, 'unit IDs match normalized');
  assert.equal(HP.isAllowed('units', 'LC640-305-144'), false);

  // Crank category
  const cranks = [
    { value: '819', label: '94110B — Lufkin (M 463275)' },
    { value: '829', label: '106110C — Lufkin (M 511771)' }
  ];
  const crankOpts = { getId: (o) => String(o.value), getLabel: (o) => o.label, selectedId: '829' };
  const crankRes = HP.filterItems('cranks', cranks, crankOpts);
  assert.equal(crankRes.externalInjected, true);
  assert.equal(crankRes.items[0].value, '829');
  assert.match(crankRes.items[0].label, /\(Not in profile\)$/);
  assert.ok(crankRes.items.some((e) => e.value === '819' && !e.external));

  // Master / aux weights with skipValues ['0'] (None option never injected/tagged)
  const masters = [
    { mid: 805, id: 'ORO', weight: 3397, dcg: 64, maxMove: 40 },
    { mid: 806, id: '1RO', weight: 2075, dcg: 52, maxMove: 35 }
  ];
  const masterLabel = (m) => `${m.id} - ${m.weight} lb`;
  const masterRes = HP.filterItems('masterWeights', masters, {
    getId: (m) => String(m.mid),
    getLabel: masterLabel,
    selectedId: '806',
    skipValues: ['0']
  });
  assert.equal(masterRes.externalInjected, true);
  assert.equal(masterRes.items[0].value, '806');
  assert.match(masterRes.items[0].label, /\(Not in profile\)$/);
  assert.equal(masterRes.items.some((e) => e.value === '0'), false);
  const noneRes = HP.filterItems('masterWeights', masters, {
    getId: (m) => String(m.mid),
    getLabel: masterLabel,
    selectedId: '0',
    skipValues: ['0']
  });
  assert.equal(noneRes.externalInjected, false);
  assert.equal(noneRes.items.length, 1);
  assert.equal(JSON.stringify(masters), JSON.stringify([
    { mid: 805, id: 'ORO', weight: 3397, dcg: 64, maxMove: 40 },
    { mid: 806, id: '1RO', weight: 2075, dcg: 52, maxMove: 35 }
  ]));

  assert.equal(errors.length, 0, `no console errors expected: ${JSON.stringify(errors)}`);
  console.log('  ok filterItems non-destructive + out-of-profile injection + Show All');
}

/* ---------------------------------------------------------------------------
 * 2b. Manager catalog grouping (duplicate master/crank catalog rows)
 * ------------------------------------------------------------------------- */
{
  const ctx = {
    console, Math, JSON, Date, Number, String, Array, Object, Set, Boolean, Error,
    localStorage: makeStorage(),
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      documentElement: {}
    }
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of ['db/suite-db.js', 'js/hardware-profiles.js', 'js/hardware-profiles-ui.js']) {
    vm.runInContext(read(s), ctx, { filename: s });
  }
  const UI = ctx.HardwareProfilesUI;
  assert.ok(UI && typeof UI.getCatalog === 'function', 'HardwareProfilesUI must load');

  const masters = UI.getCatalog('masterWeights');
  assert.equal(masters.length, 231, 'master weights grouped by ID');
  const x = masters.find((m) => m.label === 'X');
  assert.ok(x, 'grouped master weight X exists');
  assert.deepEqual(plain(x.ids), ['2', '111', '1120']);
  assert.match(x.meta, /3 entries/);

  const cranks = UI.getCatalog('cranks');
  assert.equal(cranks.length, 258, 'cranks grouped by CrankID label');
  const c94110 = cranks.find((c) => c.label === '94110B');
  assert.ok(c94110, 'grouped crank 94110B exists');
  assert.deepEqual(plain(c94110.ids), ['819', '1001']);

  const aux = UI.getCatalog('auxWeights');
  assert.equal(aux.length, 112, 'aux weights grouped by ID');
  const units = UI.getCatalog('units');
  assert.equal(units.length, 1992, 'fallback unit catalog matches app catalogs');
  const c912 = units.find((u) => u.id === 'C912D-365-168');
  assert.ok(c912, 'C912D-365-168 exists in fallback unit catalog');
  assert.match(c912.label, /C912D-365-168 with Crank GRC120/);
  assert.match(c912.label, /LUFKIN LLS SLS SERIES/);
  const grc120 = cranks.find((c) => c.groupKey === 'GRC120');
  assert.ok(grc120, 'GRC120 crank exists');
  assert.equal(grc120.units.length, 14, 'GRC120 lists the 14 units that reference it');
  assert.ok(grc120.units.some((u) => u.id === 'C912D-365-168'));
  assert.ok(grc120.units.every((u) => u.id && u.label));
  for (const cat of ['units', 'cranks', 'masterWeights', 'auxWeights']) {
    const list = UI.getCatalog(cat);
    assert.ok(list.every((it) => new Set(it.ids).size === it.ids.length), `${cat} group IDs unique`);
    assert.equal(new Set(list.map((it) => it.id)).size, list.length, `${cat} catalog rows unique`);
  }

  // Provider output uses groupKey/groupLabel (app-side adapters).
  UI.setCatalogProvider({
    masterWeights: () => [
      { id: '2', label: 'X (MID 2)', meta: '3,470 lb', groupKey: 'X', groupLabel: 'X' },
      { id: '111', label: 'X (MID 111)', meta: '3,560 lb', groupKey: 'X', groupLabel: 'X' },
      { id: '805', label: 'ORO (MID 805)', meta: '3,397 lb', groupKey: 'ORO', groupLabel: 'ORO' }
    ]
  });
  const grouped = UI.getCatalog('masterWeights');
  assert.equal(grouped.length, 2);
  const gx = grouped.find((m) => m.label === 'X');
  assert.deepEqual(plain(gx.ids), ['2', '111']);
  assert.equal(gx.id, '2');
  assert.match(gx.meta, /2 entries · 3,470 lb \/ 3,560 lb/);

  // Provider cranks receive the units using each crank from provider units.
  UI.setCatalogProvider({
    units: () => [
      { id: 'U1', label: 'U1 — Desc — MFR', groupKey: 'U1', groupLabel: 'U1', crankKey: 'GRC120' },
      { id: 'U2', label: 'U2 — Desc — MFR', groupKey: 'U2', groupLabel: 'U2', crankKey: 'GRC120' },
      { id: 'U3', label: 'U3 — Desc — MFR', groupKey: 'U3', groupLabel: 'U3', crankKey: 'OTHER' }
    ],
    cranks: () => [
      { id: '1211', label: 'GRC120 — LUFKIN', meta: 'CID 1211', groupKey: 'GRC120', groupLabel: 'GRC120' },
      { id: '999', label: 'OTHER — TEST', meta: 'CID 999', groupKey: 'OTHER', groupLabel: 'OTHER' }
    ]
  });
  const pcranks = UI.getCatalog('cranks');
  const pgrc120 = pcranks.find((c) => c.groupKey === 'GRC120');
  assert.ok(pgrc120 && pgrc120.units);
  assert.deepEqual(plain(pgrc120.units.map((u) => u.id)), ['U1', 'U2']);
  const pother = pcranks.find((c) => c.groupKey === 'OTHER');
  assert.ok(pother && pother.units);
  assert.deepEqual(plain(pother.units.map((u) => u.id)), ['U3']);
  UI.setCatalogProvider(null);
  console.log('  ok HardwareProfilesUI manager catalog grouping + crank unit lists');
}

/* ---------------------------------------------------------------------------
 * 2c. Home page entry to the Hardware Profiles manager
 * ------------------------------------------------------------------------- */
{
  const home = read('index.html');
  assert.match(home, /id="openEquipmentScopes"/);
  assert.match(home, /Equipment Scope Manager/);
  assert.match(home, /HardwareProfilesUI\.openManager\(\)/);
  for (const src of ['db/suite-db.js', 'db/cbal-model.js', 'js/hardware-profiles.js', 'js/hardware-profiles-ui.js']) {
    assert.ok(home.includes(`src="${src}"`), `home page must load ${src}`);
  }
  console.log('  ok home page Equipment Scope Manager entry');
}

/* ---------------------------------------------------------------------------
 * 3. GRoD: importing .inp6 with an out-of-profile unit
 * ------------------------------------------------------------------------- */
{
  const errors = [];
  const storage = makeStorage();
  const ctx = {
    console: makeConsole(errors),
    structuredClone, Float64Array, Uint8Array, ArrayBuffer, DataView,
    Math, JSON, Date, Number, String, Array, Object, Set, Boolean, Error,
    performance, setTimeout, clearTimeout,
    localStorage: storage
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: {} };
  vm.createContext(ctx);

  // Same load order as grod/index.html for DB, profiles, engine + offline adapter.
  const scripts = htmlScripts('grod/index.html').filter((s) =>
    s.startsWith('../db/')
    || s === '../js/hardware-profiles.js'
    || s === '../js/hardware-profiles-ui.js'
    || s.startsWith('js/engine/')
    || s.startsWith('js/offline/')
  );
  for (const s of scripts) {
    vm.runInContext(read(path.join('grod', s)), ctx, { filename: s });
  }
  const G = ctx.GRoD;
  const HP = ctx.HardwareProfiles;
  assert.ok(G && ctx.SuiteDB && ctx.SuiteCBal && HP && ctx.HardwareProfilesUI);

  const catalogBefore = G.PUMPING_UNITS.length;
  const unitBeforeRef = G.PUMPING_UNITS.find((u) => u.id === 'LC912-365-168');
  assert.ok(unitBeforeRef, 'out-of-profile unit exists in full catalog');

  // Active profile allows only a different unit, so LC912-365-168 is outside it.
  const profile = HP.save({
    name: 'Only LC640',
    allowed: { units: ['LC640-305-144'], cranks: ['819'], masterWeights: ['805'], auxWeights: ['12'] }
  });
  HP.setActive(profile.id);
  assert.equal(HP.isFiltering(), true);
  assert.equal(HP.isAllowed('units', 'LC912-365-168'), false);

  // Build a case that uses the out-of-profile unit, export to .inp6, and import it.
  const sourceCase = structuredClone(G.DEMO_CASES.sethos38.caseData);
  sourceCase.meta.wellName = 'HW Profile Import Well';
  sourceCase.unit.unitID = 'LC912-365-168';
  sourceCase.unit.crankHole = '';
  sourceCase.unit.strokeOverride = unitBeforeRef.stroke;
  const xml = G.exportINP6(sourceCase);
  assert.match(xml, /<PumpingUnitID>LC912-365-168<\/PumpingUnitID>/);

  const imported = G.parseINP6(xml);
  assert.equal(imported.unit.unitID, 'LC912-365-168', 'imported unit must not be reset or remapped by profile');
  assert.equal(imported.meta.wellName, 'HW Profile Import Well');

  const enc = (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? { $n: String(v) } : ArrayBuffer.isView(v) ? Array.from(v) : v);
  const withProfile = JSON.stringify(await G.runFullGRoDAnalysis(structuredClone(imported)), enc);

  // Show All and no active profile must calculate identically, unit untouched.
  HP.setShowAll(true);
  const withShowAll = JSON.stringify(await G.runFullGRoDAnalysis(structuredClone(imported)), enc);
  assert.equal(withShowAll, withProfile, 'Show All calculation matches active-profile calculation');

  HP.setShowAll(false);
  HP.setActive(null);
  const withoutProfile = JSON.stringify(await G.runFullGRoDAnalysis(structuredClone(imported)), enc);
  assert.equal(withoutProfile, withProfile, 'out-of-profile unit calculates identically with no filter');
  assert.equal(JSON.stringify(imported), JSON.stringify(G.parseINP6(xml)), 'running analysis never mutates imported state');

  // Filtered dropdown must keep the imported unit selected and tag it (Not in profile).
  HP.setActive(profile.id);
  const drop = HP.filterItems('units', G.PUMPING_UNITS, {
    getId: (u) => u.id,
    getLabel: (u) => `${u.id} (${Number(u.unitType) === 1 ? 'Conventional' : 'Unit'})`,
    getAltIds: (u) => [u.unitKey].filter(Boolean),
    selectedId: imported.unit.unitID,
    lookupSelected: (id) => G.PUMPING_UNITS.find(
      (u) => String(u.id) === String(id) || (u.unitKey && String(u.unitKey) === String(id)) || HP.normUnitKey(u.id) === HP.normUnitKey(id)
    ) || null,
    currentTag: ' (Current)'
  });
  assert.equal(drop.filtered, true);
  assert.equal(drop.externalInjected, true);
  assert.equal(drop.items[0].value, 'LC912-365-168', 'imported unit remains the selected dropdown entry');
  assert.equal(drop.items[0].label, 'LC912-365-168 (Conventional) (Not in profile)');
  assert.ok(drop.items.some((e) => e.value === 'LC640-305-144' && !e.external));
  assert.equal(G.PUMPING_UNITS.length, catalogBefore, 'GRoD master catalog length unchanged after filtering');
  assert.equal(G.PUMPING_UNITS.find((u) => u.id === 'LC912-365-168'), unitBeforeRef, 'catalog entries not mutated');

  assert.equal(errors.length, 0, `no console errors/warnings during GRoD import/run: ${JSON.stringify(errors)}`);
  console.log('  ok GRoD import with out-of-profile unit: loaded + identical calculation + preserved dropdown');
}

/* ---------------------------------------------------------------------------
 * 4. GSDyno: DB-backed units / cranks / counterweights filtering
 * ------------------------------------------------------------------------- */
{
  const errors = [];
  const storage = makeStorage();
  const ctx = {
    console: makeConsole(errors),
    Math, JSON, Date, Number, String, Array, Object, Set, Boolean, Error,
    performance, setTimeout, clearTimeout,
    localStorage: storage,
    fetch: () => Promise.reject(new Error('no network in test'))
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of [
    'db/suite-db.js',
    'db/cbal-model.js',
    'js/hardware-profiles.js',
    'gsdyno/js/gb_database.js'
  ]) {
    vm.runInContext(read(s), ctx, { filename: s });
  }
  const D = ctx.GSDyno.GBDatabase;
  const CB = ctx.SuiteCBal;
  const HP = ctx.HardwareProfiles;
  await D.initDatabases();
  const allUnits = D.getUnits();
  assert.equal(allUnits.length, 1992);
  const unitsSnapshot = JSON.stringify(allUnits);

  const profile = HP.save({
    name: 'GSDyno scope',
    allowed: { units: ['LC640-305-144'], cranks: ['819'], masterWeights: ['805'], auxWeights: [] }
  });
  HP.setActive(profile.id);

  // Unit dropdown: imported/current out-of-profile unit kept as first selected entry
  const unitRes = HP.filterItems('units', allUnits, {
    getId: (u) => String(u.unitKey),
    getLabel: (u) => `${u.unitKey} (${u.unitDesc || ''})`.replace(/ \(\)$/, ''),
    getAltIds: (u) => [u.unitId, u.unitDesc].filter(Boolean),
    selectedId: 'LC912-365-168',
    lookupSelected: (id) => {
      const target = HP.normUnitKey(id);
      return allUnits.find((u) => HP.normUnitKey(u.unitKey) === target
        || HP.normUnitKey(u.unitId) === target
        || HP.normUnitKey(u.unitDesc) === target) || null;
    },
    currentTag: ' (Current)'
  });
  assert.equal(unitRes.externalInjected, true);
  assert.equal(unitRes.items[0].value, 'LC912-365-168');
  assert.match(unitRes.items[0].label, /\(Not in profile\)$/);
  assert.ok(unitRes.items.some((e) => e.value === 'LC640-305-144' && !e.external));
  assert.equal(unitRes.items.some((e) => e.value === 'LM640-305-144'), false);
  assert.equal(JSON.stringify(allUnits), unitsSnapshot, 'GSDyno master units array not mutated');

  // Crank dropdown: out-of-profile crank injected/tagged
  const crankOptions = CB.crankOptions();
  const crankCount = crankOptions.length;
  const crankRes = HP.filterItems('cranks', crankOptions, {
    getId: (o) => String(o.value),
    getLabel: (o) => o.label,
    getAltIds: (o) => { const info = CB.crankInfo(o.value); return info && info.id ? [String(info.id)] : []; },
    selectedId: '829',
    currentTag: ' (Current)'
  });
  assert.equal(crankRes.externalInjected, true);
  assert.equal(crankRes.items[0].value, '829');
  assert.match(crankRes.items[0].label, /\(Not in profile\)$/);
  assert.ok(crankRes.items.some((e) => e.value === '819' && !e.external));
  assert.equal(crankOptions.length, crankCount, 'crank options list not mutated');

  // Master / aux dropdowns for crank 819: out-of-profile selected master injected/tagged
  const masters = CB.cbalFor(819).masters;
  const masterCount = masters.length;
  const other = masters.find((m) => String(m.mid) !== '805');
  assert.ok(other);
  const masterRes = HP.filterItems('masterWeights', masters, {
    getId: (m) => String(m.mid),
    getLabel: (m) => `${m.id} - ${m.weight} lb @ DCG ${m.dcg}" (max ${m.maxMove}")`,
    selectedId: String(other.mid),
    skipValues: ['0'],
    currentTag: ' (Current)'
  });
  assert.equal(masterRes.externalInjected, true);
  assert.equal(masterRes.items[0].value, String(other.mid));
  assert.match(masterRes.items[0].label, /\(Not in profile\)$/);
  assert.ok(masterRes.items.some((e) => e.value === '805' && !e.external));
  assert.equal(masters.length, masterCount, 'crank masters list not mutated');

  // A weight outside the active profile selected as auxiliary
  const withAux = masters.find((m) => m.aux && m.aux.length > 0);
  assert.ok(withAux);
  const auxList = withAux.aux;
  const auxRes = HP.filterItems('auxWeights', auxList, {
    getId: (a) => String(a.aid),
    getLabel: (a) => `${a.id} - ${a.weight} lb @ DCG ${a.dcg}"`,
    selectedId: String(auxList[0].aid),
    skipValues: ['0'],
    currentTag: ' (Current)'
  });
  assert.equal(auxRes.externalInjected, true);
  assert.equal(auxRes.items[0].value, String(auxList[0].aid));
  assert.match(auxRes.items[0].label, /\(Not in profile\)$/);
  assert.equal(auxRes.items.length, 1);

  // Show All bypass
  HP.setShowAll(true);
  const allUnitsRes = HP.filterItems('units', allUnits, { getId: (u) => u.unitKey, getLabel: (u) => u.unitKey, selectedId: 'LC912-365-168' });
  assert.equal(allUnitsRes.filtered, false);
  assert.equal(allUnitsRes.shownCount, 1992);
  HP.setShowAll(false);

  assert.equal(errors.length, 0, `no console errors/warnings during GSDyno filtering: ${JSON.stringify(errors)}`);
  console.log('  ok GSDyno units/cranks/master-weights/aux-weights filtering + injection');
}

console.log('hardware_profiles: all checks passed');
