/**
 * GSDyno-Suite - Pumping Unit & Counterweight Database Manager (js/gb_database.js)
 * Uses the shared equipment database (db/suite-db.js: DbExport/LufkinMaintained + CBal)
 * for conventional pumping units, crank-hole strokes and counterweights. Falls back to
 * the embedded demo database when the shared database is not loaded. Supports importing,
 * adding and exporting a database.json override.
 */
(function (root) {
  'use strict';

  const GSDyno = (root.GSDyno = root.GSDyno || {});

  const EMBEDDED_DB = {
    units: [
      { unitKey: 'C-456', unitDesc: 'C-456D-256-120', gbRating: 456000, structLoad: 25600, beam: 146, A: 155, P: 132, C: 111.07, I: 111, K: 175.6, crankType: '8495B', crankEffect: 324456, crankLength: 96, B_Unbal: 55 },
      { unitKey: 'C-640', unitDesc: 'C-640D-305-144', gbRating: 640000, structLoad: 30500, beam: 173, A: 180, P: 144.5, C: 120.08, I: 120, K: 191.3, crankType: '94110B', crankEffect: 470810, crankLength: 110, B_Unbal: -520 },
      { unitKey: 'C-912', unitDesc: 'C-912D-365-168', gbRating: 912000, structLoad: 36500, beam: 221, A: 210, P: 148.5, C: 120.03, I: 120, K: 192.88, crankType: '94110B', crankEffect: 470810, crankLength: 110, B_Unbal: -1500 },
      { unitKey: 'C-1280', unitDesc: 'C-1280D-427-192', gbRating: 1280000, structLoad: 42700, beam: 247, A: 210, P: 172.5, C: 120.03, I: 120, K: 212.19, crankType: '106110C', crankEffect: 511771, crankLength: 110, B_Unbal: -995 },
      { unitKey: 'LLS-1280', unitDesc: 'LLS-1280D-427-192', gbRating: 1280000, structLoad: 42700, beam: 309.127, A: 210.04, P: 172.44, C: 120.31, I: 120, K: 212.2, crankType: 'GRC120D', crankEffect: 511470, crankLength: 110, B_Unbal: -2070 },
      { unitKey: 'SLS-912', unitDesc: 'C912D-365-168', gbRating: 912000, structLoad: 36500, beam: 0, A: 210.04, P: 148.5, C: 120.31, I: 120, K: 192.84, crankType: 'GRC120', crankEffect: 0, crankLength: 110, B_Unbal: -1400 }
    ],
    strokes: [
      { unitKey: 'C-456', strokeLength: 120, R: 42 },
      { unitKey: 'C-456', strokeLength: 102, R: 36 },
      { unitKey: 'C-456', strokeLength: 84, R: 30 },
      { unitKey: 'C-456', strokeLength: 66, R: 24 },
      { unitKey: 'C-640', strokeLength: 144, R: 47 },
      { unitKey: 'C-640', strokeLength: 126, R: 41 },
      { unitKey: 'C-640', strokeLength: 106, R: 35 },
      { unitKey: 'C-640', strokeLength: 88, R: 28.5 },
      { unitKey: 'C-912', strokeLength: 168, R: 47 },
      { unitKey: 'C-912', strokeLength: 144, R: 41 },
      { unitKey: 'C-912', strokeLength: 124, R: 35 },
      { unitKey: 'C-912', strokeLength: 102, R: 28.5 },
      { unitKey: 'C-1280', strokeLength: 192, R: 53 },
      { unitKey: 'C-1280', strokeLength: 168, R: 46 },
      { unitKey: 'C-1280', strokeLength: 144, R: 39 },
      { unitKey: 'C-1280', strokeLength: 126, R: 32 },
      { unitKey: 'LLS-1280', strokeLength: 192, R: 52.95 },
      { unitKey: 'LLS-1280', strokeLength: 160, R: 44.49 },
      { unitKey: 'LLS-1280', strokeLength: 128, R: 36.02 },
      { unitKey: 'LLS-1280', strokeLength: 97, R: 27.56 },
      { unitKey: 'SLS-912', strokeLength: 170, R: 47 },
      { unitKey: 'SLS-912', strokeLength: 141, R: 39 },
      { unitKey: 'SLS-912', strokeLength: 113, R: 31.89 }
    ],
    counterweights: [
      { cwType: '1RO', weight: 2075, armLength: 52 },
      { cwType: '2RO', weight: 1708, armLength: 48 },
      { cwType: 'ORO', weight: 3397, armLength: 64 },
      { cwType: 'OORO', weight: 3894, armLength: 64 },
      { cwType: 'OOROL', weight: 4989, armLength: 66 },
      { cwType: 'WMA30', weight: 6620, armLength: 55.5 },
      { cwType: 'WMA30+WX05', weight: 7740, armLength: 55.5 },
      { cwType: '1RO+S', weight: 2713, armLength: 52 },
      { cwType: '2RO+S', weight: 2320, armLength: 48 },
      { cwType: 'ORO+S', weight: 4525, armLength: 64 },
      { cwType: 'OORO+S', weight: 5022, armLength: 64 },
      { cwType: 'OOROL+S', weight: 6434, armLength: 66 },
      { cwType: 'None', weight: 0, armLength: 0 }
    ]
  };

  let unitsDB = {};
  let strokesDB = {};
  let counterweightsDB = {};
  let dbSource = 'built-in';

  const normKey = (raw) => String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const normCrankLabel = (raw) => String(raw || '').toUpperCase().replace(/\s+CRANKS?$/, '').trim();
  const preferSuiteDBUnit = (candidate, current) => {
    const mfrOf = (u) => String(u && u.mfr || '').trim();
    return /^LUFKIN\b/i.test(mfrOf(candidate)) && /^(SHORES|LEGACY)\b/i.test(mfrOf(current));
  };

  /**
   * Build the GSDyno catalog from the shared SuiteDB (conventional units only).
   * Units map to the GSDyno solver shape: gbRating is in-lb, structLoad is lb.
   */
  function buildFromSuiteDB() {
    const DB = root.SuiteDB;
    if (!DB || !Array.isArray(DB.units)) return false;

    const units = [];
    const strokes = {};
    const cranksById = typeof DB.cranksById === 'function' ? DB.cranksById : null;
    const cbalFor = typeof DB.cbalFor === 'function' ? DB.cbalFor : null;

    // Conventional units only; keep the first-seen ID order but prefer the
    // authoritative LUFKIN LLS/SLS row over SHORES/LEGACY placeholder duplicates.
    const unitCandidates = new Map();
    for (const u of DB.units) {
      if (Number(u.unitType) !== 1) continue; // conventional only (for now)
      if (!Array.isArray(u.crankHoles) || u.crankHoles.length === 0) continue;
      const key = String(u.unitId || '').trim();
      const norm = normKey(key);
      if (!key || !norm) continue;
      const prev = unitCandidates.get(norm);
      if (!prev || preferSuiteDBUnit(u, prev)) unitCandidates.set(norm, u);
    }

    for (const u of unitCandidates.values()) {
      const key = String(u.unitId || '').trim();

      const crankLabel = normCrankLabel(u.crankId);
      const match = crankLabel && cranksById ? cranksById(crankLabel)[0] : null;
      const cbal = match && cbalFor ? cbalFor(match.cid) : null;
      const masters = cbal ? (cbal.masters || []) : [];
      const crankLength = masters.reduce((mx, m) => Math.max(mx, Number(m.dcg) || 0), 0);

      units.push({
        unitKey: key,
        unitId: u.unitId,
        unitDesc: u.desc || key,
        gbRating: (Number(u.reducerRating) || 0) * 1000,
        structLoad: Number(u.structureRating) || 0,
        beam: 0,
        A: Number(u.A) || 0,
        P: Number(u.P) || 0,
        C: Number(u.C) || 0,
        I: Number(u.I) || 0,
        K: Number(u.K) || 0,
        crankType: crankLabel || '',
        crankLabelRaw: u.crankId || '',
        crankCid: match ? match.cid : null,
        crankEffect: match ? (Number(match.moment) || 0) : 0,
        crankLength,
        B_Unbal: Number(u.structureUnbalance) || 0,
        mfr: u.mfr || '',
        dbId: u.id
      });

      strokes[key] = u.crankHoles
        .map((h, i) => ({ sl: Number(h.stroke), r: Number(h.R), hole: Number(h.hole || i + 1) }))
        .filter((h) => h.sl > 0 && h.r > 0);
    }
    if (!units.length) return false;

    unitsDB = {};
    strokesDB = {};
    units.forEach((u) => {
      unitsDB[u.unitKey] = u;
      strokesDB[u.unitKey] = strokes[u.unitKey] || [];
    });

    counterweightsDB = {};
    const addFlat = (type, weight, dcg, extra) => {
      if (!type) return;
      const key = String(type).trim();
      if (!key || counterweightsDB[key]) return;
      counterweightsDB[key] = {
        cwType: key,
        weight: parseFloat(weight) || 0,
        armLength: parseFloat(dcg) || 0,
        ...extra
      };
    };
    (DB.masterWeights || []).forEach((m) => addFlat(m.id, m.weight, m.dcg, { kind: 'master', mid: m.mid }));
    (DB.auxWeights || []).forEach((a) => addFlat(a.id, a.weight, a.dcg, { kind: 'aux', aid: a.aid }));
    if (!Object.keys(counterweightsDB).length) {
      counterweightsDB.None = { cwType: 'None', weight: 0, armLength: 0 };
    }

    dbSource = 'shared DB';
    return true;
  }

  function applyDatabase(json, sourceName) {
    if (!json || typeof json !== 'object') {
      throw new Error('Invalid database JSON object.');
    }

    if (Array.isArray(json.units)) {
      unitsDB = {};
      json.units.forEach((row) => {
        if (!row.unitKey) return;
        unitsDB[row.unitKey] = {
          unitKey: String(row.unitKey).trim(),
          unitDesc: row.unitDesc || String(row.unitKey).trim(),
          gbRating: parseFloat(row.gbRating) || 0,
          structLoad: parseFloat(row.structLoad) || 0,
          beam: parseFloat(row.beam) || 0,
          A: parseFloat(row.A) || 0,
          P: parseFloat(row.P) || 0,
          C: parseFloat(row.C) || 0,
          I: parseFloat(row.I) || 0,
          K: parseFloat(row.K) || 0,
          crankType: row.crankType || '',
          crankCid: row.crankCid != null ? row.crankCid : null,
          crankEffect: parseFloat(row.crankEffect) || 0,
          crankLength: parseFloat(row.crankLength) || 0,
          B_Unbal: parseFloat(row.B_Unbal) || 0
        };
      });
    }

    if (Array.isArray(json.strokes)) {
      strokesDB = {};
      json.strokes.forEach((row) => {
        if (!row.unitKey) return;
        const key = String(row.unitKey).trim();
        if (!strokesDB[key]) strokesDB[key] = [];
        strokesDB[key].push({
          sl: parseFloat(row.strokeLength),
          r: parseFloat(row.R)
        });
      });
    }

    if (Array.isArray(json.counterweights)) {
      counterweightsDB = {};
      json.counterweights.forEach((row) => {
        if (!row.cwType) return;
        const type = String(row.cwType).trim();
        counterweightsDB[type] = {
          cwType: type,
          weight: parseFloat(row.weight) || 0,
          armLength: parseFloat(row.armLength) || 0
        };
      });
    }

    if (sourceName) dbSource = sourceName;
    return getSummary();
  }

  async function initDatabases(onUpdated) {
    if (!buildFromSuiteDB()) {
      applyDatabase(EMBEDDED_DB, 'built-in');
    }
    if (typeof onUpdated === 'function') onUpdated(getSummary());

    try {
      const resp = await fetch('database.json');
      if (resp.ok) {
        const json = await resp.json();
        applyDatabase(json, 'database.json');
        if (typeof onUpdated === 'function') onUpdated(getSummary());
      }
    } catch (_) {
      // Running from file:// or no external database.json - shared/embedded DB remains active.
    }
  }

  function importDatabaseText(text, fileName) {
    const json = JSON.parse(text);
    return applyDatabase(json, fileName || 'imported.json');
  }

  function addUnit(unit) {
    const key = String(unit.unitKey || '').trim();
    if (!key) throw new Error('Unit Key is required.');
    const requiredDims = ['gbRating', 'structLoad', 'A', 'P', 'C', 'I', 'K', 'crankLength'];
    for (const field of requiredDims) {
      if (!Number.isFinite(parseFloat(unit[field]))) {
        throw new Error(`Valid numeric value required for ${field}.`);
      }
    }
    unitsDB[key] = {
      unitKey: key,
      unitDesc: String(unit.unitDesc || key).trim(),
      gbRating: parseFloat(unit.gbRating),
      structLoad: parseFloat(unit.structLoad),
      beam: parseFloat(unit.beam) || 0,
      A: parseFloat(unit.A),
      P: parseFloat(unit.P),
      C: parseFloat(unit.C),
      I: parseFloat(unit.I),
      K: parseFloat(unit.K),
      crankType: String(unit.crankType || '').trim(),
      crankCid: null,
      crankEffect: parseFloat(unit.crankEffect) || 0,
      crankLength: parseFloat(unit.crankLength),
      B_Unbal: parseFloat(unit.B_Unbal) || 0
    };
    return unitsDB[key];
  }

  function addStroke(unitKey, strokeLength, crankRadiusR) {
    const key = String(unitKey || '').trim();
    const sl = parseFloat(strokeLength);
    const r = parseFloat(crankRadiusR);
    if (!key) throw new Error('Unit Key is required.');
    if (!unitsDB[key]) throw new Error(`Unit "${key}" does not exist in database.`);
    if (!Number.isFinite(sl) || sl <= 0 || !Number.isFinite(r) || r <= 0) {
      throw new Error('Stroke Length and Crank Radius R must be positive numbers.');
    }
    if (!strokesDB[key]) strokesDB[key] = [];
    const existing = strokesDB[key].find((s) => Math.abs(s.sl - sl) < 0.01);
    if (existing) {
      existing.r = r;
    } else {
      strokesDB[key].push({ sl, r });
      strokesDB[key].sort((a, b) => b.sl - a.sl);
    }
    return strokesDB[key];
  }

  function addCounterweight(cwType, weight, armLength) {
    const type = String(cwType || '').trim();
    const w = parseFloat(weight);
    const arm = parseFloat(armLength);
    if (!type) throw new Error('Counterweight Type is required.');
    if (!Number.isFinite(w) || w < 0 || !Number.isFinite(arm) || arm < 0) {
      throw new Error('Weight and Arm Length must be non-negative numbers.');
    }
    counterweightsDB[type] = { cwType: type, weight: w, armLength: arm };
    return counterweightsDB[type];
  }

  function exportDatabaseObject() {
    const units = Object.values(unitsDB);
    const strokes = [];
    Object.keys(strokesDB).forEach((unitKey) => {
      (strokesDB[unitKey] || []).forEach((s) => {
        strokes.push({ unitKey, strokeLength: s.sl, R: s.r });
      });
    });
    const counterweights = Object.values(counterweightsDB);
    return { units, strokes, counterweights };
  }

  function downloadDatabaseJSON() {
    const data = exportDatabaseObject();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'database.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function getSummary() {
    return {
      source: dbSource,
      unitCount: Object.keys(unitsDB).length,
      cwCount: Object.keys(counterweightsDB).length
    };
  }

  GSDyno.GBDatabase = {
    EMBEDDED_DB,
    initDatabases,
    applyDatabase,
    importDatabaseText,
    addUnit,
    addStroke,
    addCounterweight,
    exportDatabaseObject,
    downloadDatabaseJSON,
    getSummary,
    getUnits: () => Object.values(unitsDB),
    getUnit: (key) => unitsDB[key] || null,
    getStrokes: (key) => (strokesDB[key] || []).slice(),
    getCounterweights: () => Object.values(counterweightsDB),
    getCounterweight: (type) => counterweightsDB[type] || null
  };
})(window);
