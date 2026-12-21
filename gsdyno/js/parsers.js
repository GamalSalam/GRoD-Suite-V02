/**
 * XDIAG Field Dynamometer & Project File Parsers (js/parsers.js)
 * Strictly implements file-import specifications from XDIAG_FILE_PARSERS.md:
 *  - LoadThetaDynaFile_New / LoadThetaDynaFile_Old (.DYN, .TFR)
 *  - LoadNablaDynaFile (.DAT)
 *  - LoadDeltaXDynaFile (.TFR)
 *  - clsDynostar_Manage::LoadDNSFile (.DNS)
 *  - MRodstarXML::LoadThetaDYNxFile / LoadXDIAGXML (.DYNX, .XDDX, .RSTX, .XML)
 *  - LoadXDG / LOADRDG::LoadInputData & LoadOutputData (.XDG, .RDG)
 *  - CSV / Generic ASCII card import + xdiag-output1.csv (.CSV)
 *  - DynoUtil::CheckSurfaceCard normalization
 */
(function (root) {
  'use strict';

  const XDiag = (root.XDiag = root.XDiag || {});

  // Reference rod grade properties (XDIAG.RODUTIL / ThetaStdInfo)
  const ROD_GRADES = {
    'api-c':       { code: 4098, label: 'C (API Steel)',        E: 30500000, density: 490.0, tensile: 90000,  material: 'steel' },
    'api-k':       { code: 4097, label: 'K (API Steel)',        E: 30500000, density: 490.0, tensile: 85000,  material: 'steel' },
    'api-d':       { code: 4099, label: 'D (API Steel)',        E: 30500000, density: 490.0, tensile: 115000, material: 'steel' },
    'high-strength': { code: 4102, label: 'High-Strength (KD/HS)', E: 30500000, density: 490.0, tensile: 140000, material: 'steel' },
    'fiberglass':  { code: 16385, label: 'Fiberglass (Fiberod)', E: 6300000,  density: 129.0, tensile: 90000,  material: 'fiberglass' },
    'sb-api-c':    { code: 8193, label: 'Sinker Bar (API C)',   E: 30500000, density: 490.0, tensile: 90000,  material: 'sinkerbar' },
    'sb-api-k':    { code: 8194, label: 'Sinker Bar (API K)',   E: 30500000, density: 490.0, tensile: 85000,  material: 'sinkerbar' }
  };

  function getRodSpec(gradeKey, diameter, customE, customRho) {
    const key = (gradeKey || 'api-d').toLowerCase();
    const g = ROD_GRADES[key] || ROD_GRADES['api-d'];
    const E = customE > 0 ? customE : g.E;
    const density = customRho > 0 ? customRho : g.density;
    const area = (g.code === 16399) ? 0.618 : (Math.PI * diameter * diameter) / 4.0;
    const weightPerFt = (area / 144.0) * density;
    return { ...g, key, E, density, area, weightPerFt };
  }

  function mapGradeCodeToKey(code, rodTypeStr) {
    const t = (rodTypeStr || '').toLowerCase();
    if (code === 16385 || code === 16389 || code === 16390 || code === 16398 || code === 28674 || t.includes('fiber')) return 'fiberglass';
    if (code === 8193 || code === 8194 || t.includes('sb')) return 'sb-api-c';
    if (code === 4097 || t.startsWith('k ')) return 'api-k';
    if (code === 4098 || t.startsWith('c ')) return 'api-c';
    if (code >= 4100 && code < 8000 && code !== 4099) return 'high-strength';
    return 'api-d';
  }

  function sanitizeNumber(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    let s = String(val || '').trim();
    if (!s || s.toLowerCase() === 'null') return NaN;
    // CheckDecimalSeparator / CommaToDecimal: convert comma decimal if no dot present
    if (s.includes(',') && !s.includes('.')) s = s.replace(',', '.');
    if (s.startsWith('.') && !s.includes('e') && !s.includes('E')) s = '0' + s;
    if (s.startsWith('-.') && !s.includes('e') && !s.includes('E')) s = '-0.' + s.slice(2);
    return parseFloat(s);
  }

  /**
   * DynoUtil::CheckSurfaceCard + WellInfo upstroke boundary detection.
   * Shifts minimum position to 0, rotates mid-stroke starting loops to Bottom Dead Center (BDC),
   * validates non-degenerate loop, normalizes runtime fraction, and finds NtstepsUpstroke.
   */
  function normalizeSurfaceCard(rawPoints, runtimeRaw = 0) {
    if (!rawPoints || rawPoints.length < 4) {
      throw new Error('Surface card must contain at least 4 (Position, Load) points.');
    }
    let minPos = Infinity, maxPos = -Infinity, minLoad = Infinity, maxLoad = -Infinity;
    let minPosIdx = 0, maxPosIdx = 0;
    const pts = rawPoints.map(p => ({ pos: Number(p.pos), load: Number(p.load), t: p.t }));
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!Number.isFinite(p.pos) || !Number.isFinite(p.load)) {
        throw new Error(`Invalid numeric sample at index ${i}.`);
      }
      if (p.pos < minPos) { minPos = p.pos; minPosIdx = i; }
      if (p.pos > maxPos) { maxPos = p.pos; maxPosIdx = i; }
      if (p.load < minLoad) minLoad = p.load;
      if (p.load > maxLoad) maxLoad = p.load;
    }
    const stroke = maxPos - minPos;
    if (stroke <= 0 || maxLoad === minLoad) {
      throw new Error('Degenerate surface card (zero stroke or zero load span).');
    }
    // Shift minimum position to 0.0 in (CheckSurfaceCard)
    let shifted = pts.map(p => ({ ...p, pos: p.pos - minPos }));
    // If acquisition started mid-stroke (e.g., Nolen Well Analyzer .DAT starting at 46.1"), rotate to BDC (minPos)
    if (minPosIdx > 0 && shifted[0].pos > 0.1 * stroke) {
      shifted = shifted.slice(minPosIdx).concat(shifted.slice(0, minPosIdx));
      maxPosIdx = 0;
      for (let i = 1; i < shifted.length; i++) {
        if (shifted[i].pos > shifted[maxPosIdx].pos) maxPosIdx = i;
      }
    }
    let rtFrac = Number(runtimeRaw) || 0;
    if (rtFrac < 0) rtFrac = 0;
    else if (rtFrac > 100) rtFrac = 1;
    else if (rtFrac > 1) rtFrac = rtFrac / 100.0;

    return {
      points: shifted,
      stroke,
      minLoad,
      maxLoad,
      ntsteps: shifted.length,
      ntstepsUpstroke: Math.max(1, maxPosIdx),
      runtimeFraction: rtFrac
    };
  }

  function createDefaultCase() {
    return {
      companyName: '',
      wellName: 'Manual Case',
      userName: '',
      date: '',
      dynaFile: '',
      dynoDate: '',
      spm: 8.5,
      runtimeHours: 24,
      grossProduction: 150,
      pumpDepth: 5000,
      fluidLevel: 4500,
      pumpIntakePressure: 0,
      stuffingBoxFriction: 100,
      tubingPressure: 50,
      casingPressure: 20,
      plungerSize: 1.75,
      pumpType: 1,
      tubingOD: 2.875,
      tubingID: 2.441,
      tubingAnchored: true,
      tubingAnchorDepth: 4950,
      waterCut: 50,
      waterSPGR: 1.03,
      oilAPI: 35,
      fluidSPGR: 0.94,
      friction: 0.5,
      upstrokeFrictionMult: 1.0,
      downstrokeFrictionMult: 1.0,
      includeBuoyancy: false,
      surfaceCard: [],
      ntstepsUpstroke: 0,
      measuredStroke: 0,
      measuredTVLoad: 0,
      measuredSVLoad: 0,
      rodTapers: [
        { gradeKey: 'api-d', diameter: 0.875, length: 2500, frictionCoef: 0.2, ...getRodSpec('api-d', 0.875) },
        { gradeKey: 'api-d', diameter: 0.75,  length: 2500, frictionCoef: 0.2, ...getRodSpec('api-d', 0.75) }
      ],
      survey: [],
      pumpingUnit: null,
      groundTruth: null
    };
  }

  // 1. Theta ASCII .DYN / .TFR (LoadThetaDynaFile_New & LoadThetaDynaFile_Old)
  function parseThetaDyn(text, filename = 'card.dyn') {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    const rawLines = clean.split(/\r?\n/).map(l => l.trim());
    while (rawLines.length && rawLines[0] === '') rawLines.shift();
    while (rawLines.length && rawLines[rawLines.length - 1] === '') rawLines.pop();
    const n = parseInt(rawLines[0], 10);
    if (!Number.isFinite(n) || n < 4) throw new Error('Invalid .DYN point count.');
    let idx = 1;
    const pts = [];
    // Parse N (pos, load) samples, supporting tokens split across commas or whitespace
    const tokens = [];
    for (; idx < rawLines.length && pts.length < n; idx++) {
      const line = rawLines[idx];
      if (!line) continue;
      if (line.includes(',')) {
        const p = line.split(',').map(sanitizeNumber);
        if (p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
          pts.push({ pos: p[0], load: p[1] });
          continue;
        }
      }
      const ws = line.split(/\s+/).map(sanitizeNumber).filter(Number.isFinite);
      for (const w of ws) tokens.push(w);
      while (tokens.length >= 2 && pts.length < n) {
        pts.push({ pos: tokens.shift(), load: tokens.shift() });
      }
    }
    if (pts.length !== n) throw new Error(`Expected ${n} points in .DYN, parsed ${pts.length}.`);

    const cbeFlag = idx < rawLines.length ? parseInt(rawLines[idx++], 10) : 0;
    let cbEffect = 0, cbePos = 0;
    if (cbeFlag !== 0 && idx + 1 < rawLines.length) {
      cbEffect = sanitizeNumber(rawLines[idx++]) || 0;
      cbePos = sanitizeNumber(rawLines[idx++]) || 0;
    }
    const spm = idx < rawLines.length ? (sanitizeNumber(rawLines[idx++]) || 0) : 0;
    const measStroke = idx < rawLines.length ? (sanitizeNumber(rawLines[idx++]) || 0) : 0;
    const tvLoad = idx < rawLines.length ? (sanitizeNumber(rawLines[idx++]) || 0) : 0;
    const svLoad = idx < rawLines.length ? (sanitizeNumber(rawLines[idx++]) || 0) : 0;
    const hasDate = idx < rawLines.length ? (parseInt(rawLines[idx++], 10) > 0) : false;
    const dynoDate = hasDate && idx < rawLines.length ? rawLines[idx++] : '';
    const rtRaw = idx < rawLines.length ? sanitizeNumber(rawLines[idx++]) : 0;

    const norm = normalizeSurfaceCard(pts, Number.isFinite(rtRaw) ? rtRaw : 0);
    const base = createDefaultCase();
    return {
      ...base,
      dynaFile: filename,
      dynoDate,
      spm: spm > 0 ? spm : base.spm,
      runtimeHours: norm.runtimeFraction > 0 ? norm.runtimeFraction * 24 : base.runtimeHours,
      measuredStroke: measStroke > 0 ? measStroke : norm.stroke,
      measuredTVLoad: tvLoad,
      measuredSVLoad: svLoad,
      cbe: { hasCbe: cbeFlag !== 0, upstroke: cbeFlag === 1, effect: cbEffect, pos: cbePos },
      surfaceCard: norm.points,
      ntstepsUpstroke: norm.ntstepsUpstroke
    };
  }

  // 2. Nabla / Lufkin Automation / Nolen Well Analyzer .DAT (LoadNablaDynaFile + field variants)
  function parseNablaDat(text, filename = 'card.dat') {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    const lines = clean.split(/\r?\n/);
    if (lines.length < 16) throw new Error('File too short for Nabla .DAT format.');

    // Locate time line (e.g. "5:15:03 PM" or "3:55:28 PM") to adapt automatically to 10-line (Lufkin/Nabla) vs 12-line (Nolen) headers
    let anchor = -1;
    for (let i = 0; i < Math.min(12, lines.length - 6); i++) {
      if (/^\d{1,2}:\d{2}(:\d{2})?(\s*(AM|PM))?$/i.test((lines[i] || '').trim())) {
        anchor = i;
        break;
      }
    }
    if (anchor < 1) anchor = 4;

    const companyCandidate = (anchor >= 4 ? lines[anchor - 4] : lines[0]) || '';
    const wellCandidate = (anchor >= 3 ? lines[anchor - 3] : lines[1]) || '';
    const wellName = wellCandidate.trim() && wellCandidate.trim() !== 'XXXX'
      ? wellCandidate.trim()
      : filename.replace(/\.[^.]+$/, '');
    const dateStr = (lines[anchor - 1] || '').trim();
    const timeStr = (lines[anchor] || '').trim();
    const dynoDate = [dateStr, timeStr].filter(Boolean).join(' ');

    const measStroke = sanitizeNumber(lines[anchor + 1]);
    const loadMult = sanitizeNumber(lines[anchor + 2]) || 1;
    const loadZero = sanitizeNumber(lines[anchor + 3]) || 0;
    const valA = sanitizeNumber(lines[anchor + 4]);
    const valB = sanitizeNumber(lines[anchor + 5]);

    // Distinguish Classic Nabla [N, Period(s)] vs Lufkin Automation / Nolen [Period(s), N]
    let n = 0, spm = 0;
    const isIntB = Number.isFinite(valB) && Math.abs(valB - Math.round(valB)) < 1e-6 && valB >= 16;
    const isIntA = Number.isFinite(valA) && Math.abs(valA - Math.round(valA)) < 1e-6 && valA >= 16;
    if (isIntB && (!isIntA || valA <= 45)) {
      n = Math.round(valB);
      spm = valA > 0 ? 60.0 / valA : 0;
    } else if (isIntA) {
      n = Math.round(valA);
      spm = valB > 0 ? 60.0 / valB : 0;
    } else if (isIntB) {
      n = Math.round(valB);
      spm = valA > 0 ? 60.0 / valA : 0;
    }
    if (!Number.isFinite(n) || n < 4) throw new Error('Invalid Nabla .DAT point count.');

    let cursor = anchor + 6;
    const rawLoads = [], rawPos = [];
    for (let i = 0; i < n && cursor < lines.length; i++) rawLoads.push(sanitizeNumber(lines[cursor++]));
    for (let i = 0; i < n && cursor < lines.length; i++) rawPos.push(sanitizeNumber(lines[cursor++]));
    if (rawLoads.length < 4 || rawPos.length < 4 || rawLoads.some(Number.isNaN) || rawPos.some(Number.isNaN)) {
      throw new Error('Could not parse load/position arrays in .DAT file.');
    }

    const minRawPos = Math.min(...rawPos);
    const maxRawPos = Math.max(...rawPos);
    const spanRaw = Math.abs(maxRawPos - minRawPos) || 1;
    const targetStroke = measStroke > 0 ? measStroke : spanRaw;
    const pts = [];
    for (let i = 0; i < rawLoads.length; i++) {
      const ld = (rawLoads[i] - loadZero) * loadMult;
      const ps = Math.abs(rawPos[i] - minRawPos) * (targetStroke / spanRaw);
      pts.push({ pos: ps, load: ld });
    }
    const norm = normalizeSurfaceCard(pts, 0);
    const base = createDefaultCase();
    const out = {
      ...base,
      companyName: companyCandidate.trim(),
      wellName,
      dynaFile: filename,
      dynoDate,
      spm: spm > 0 ? spm : base.spm,
      measuredStroke: measStroke > 0 ? measStroke : norm.stroke,
      surfaceCard: norm.points,
      ntstepsUpstroke: norm.ntstepsUpstroke
    };

    // Extract optional Nolen Well Analyzer extended metadata if present
    const fullStr = clean.toUpperCase();
    if (fullStr.includes('NOLEN') && lines.length > cursor + 440) {
      const trimLines = lines.map(l => l.trim());
      const pDepth = sanitizeNumber(trimLines[594]); // 1-based line 595
      const plunger = sanitizeNumber(trimLines[593]); // 1-based line 594
      const tubOD = sanitizeNumber(trimLines[trimLines.length - 2]);
      const tubID = sanitizeNumber(trimLines[trimLines.length - 1]);
      if (Number.isFinite(pDepth) && pDepth > 200 && pDepth < 25000) out.pumpDepth = pDepth;
      if (Number.isFinite(plunger) && plunger >= 0.75 && plunger <= 6.0) out.plungerSize = plunger;
      if (Number.isFinite(tubOD) && tubOD >= 1.5 && tubOD <= 7.0) out.tubingOD = tubOD;
      if (Number.isFinite(tubID) && tubID >= 1.0 && tubID < tubOD) out.tubingID = tubID;
      // Check taper diameters (lines 452..455) & lengths (lines 465..467)
      const tLens = [sanitizeNumber(trimLines[464]), sanitizeNumber(trimLines[465]), sanitizeNumber(trimLines[466])].filter(v => Number.isFinite(v) && v > 0);
      const tDiams = [sanitizeNumber(trimLines[452]), sanitizeNumber(trimLines[453]), sanitizeNumber(trimLines[454])].filter(v => Number.isFinite(v) && v >= 0.5 && v <= 2.0);
      if (tLens.length >= 1 && tDiams.length === tLens.length && Math.abs(tLens.reduce((a, b) => a + b, 0) - out.pumpDepth) < 10) {
        out.rodTapers = tLens.map((len, idx) => ({
          gradeKey: 'api-d',
          diameter: tDiams[idx],
          length: len,
          frictionCoef: 0.2,
          ...getRodSpec('api-d', tDiams[idx])
        }));
        out.tubingAnchorDepth = Math.max(0, out.pumpDepth - 50);
      }
    }
    return out;
  }

  // 3. Delta-X Text Card .TFR (LoadDeltaXDynaFile)
  function parseDeltaXTfr(text, filename = 'card.tfr') {
    const tokens = text.split(/[\s,]+/).filter(Boolean);
    if (tokens.length < 14) throw new Error('File too short for Delta-X .TFR format.');
    let k = 0;
    k++; // unused header token
    const spm = sanitizeNumber(tokens[k++]);
    const n = parseInt(tokens[k++], 10);
    const loadScale = sanitizeNumber(tokens[k++]);
    const loadOffset = sanitizeNumber(tokens[k++]);
    const cbeFlag = parseInt(tokens[k++], 10);
    let cbeUp = false, cbePosRaw = 0, cbEffect = 0;
    const hasCbe = cbeFlag !== 1;
    if (hasCbe) {
      cbeUp = parseInt(tokens[k++], 10) === 1;
      cbePosRaw = sanitizeNumber(tokens[k++]);
      cbEffect = sanitizeNumber(tokens[k++]);
    }
    const pts = [];
    for (let i = 0; i < n && k + 1 < tokens.length; i++) {
      const ps = sanitizeNumber(tokens[k++]);
      const ld = (sanitizeNumber(tokens[k++]) - loadOffset) * loadScale;
      pts.push({ pos: ps, load: ld });
    }
    const norm = normalizeSurfaceCard(pts, 0);
    const base = createDefaultCase();
    return {
      ...base,
      dynaFile: filename,
      spm: spm > 0 ? spm : base.spm,
      measuredStroke: norm.stroke,
      cbe: { hasCbe, upstroke: cbeUp, effect: cbEffect, pos: hasCbe ? Math.abs(cbePosRaw) / (norm.stroke || 1) : 0 },
      surfaceCard: norm.points,
      ntstepsUpstroke: norm.ntstepsUpstroke
    };
  }

  // 4. Dynostar Binary .DNS (clsDynostar_Manage::LoadDNSFile)
  function parseDynostarDns(arrayBuffer, filename = 'session.dns') {
    const dv = new DataView(arrayBuffer);
    const u8 = new Uint8Array(arrayBuffer);
    const dec = new TextDecoder('ascii');
    if (u8.length < 15) throw new Error('File too small for .DNS format.');
    const magic = dec.decode(u8.subarray(0, 11));
    if (magic !== 'DYNOSTAR\r\n ') {
      throw new Error('Missing DYNOSTAR magic header.');
    }
    let pos = 11;
    const rI16 = () => { const v = dv.getInt16(pos, true); pos += 2; return v; };
    const rI64 = () => { const lo = dv.getUint32(pos, true), hi = dv.getInt32(pos + 4, true); pos += 8; return hi * 4294967296 + lo; };
    const rF32 = () => { const v = dv.getFloat32(pos, true); pos += 4; return v; };
    const rStr = () => { const n = rI16(); if (n <= 0) return ''; const s = dec.decode(u8.subarray(pos, pos + n)); pos += n; return s; };
    const skipIfDate = () => rI64() !== 0;

    const ver = rI16();
    rStr(); rStr(); // header metadata
    rI64(); rF32(); rF32(); rI16(); // CurrCBE
    const nSess = rI16();
    const cards = [];
    for (let s = 0; s < nSess; s++) {
      const sentinel = rI16();
      if (sentinel !== -1) throw new Error('Invalid .DNS session sentinel.');
      rI64();
      const desc = rStr();
      rStr();
      rI64(); rF32(); rF32(); rI16(); // CBE
      for (let vc = 0; vc < 2; vc++) {
        if (skipIfDate()) {
          rF32();
          const cnt = rI16();
          pos += cnt * 8;
        }
      }
      if (skipIfDate()) {
        const cnt = rI16();
        pos += cnt * 8;
      }
      if (skipIfDate()) {
        const calcSpm = rF32(), calcStrk = rF32(), cnt = rI16();
        const pArr = [], lArr = [];
        for (let i = 0; i < cnt; i++) pArr.push(rF32());
        for (let i = 0; i < cnt; i++) lArr.push(rF32());
        cards.push({ name: `${desc || 'Session ' + (s + 1)} (Trace)`, spm: calcSpm, stroke: calcStrk, pts: pArr.map((p, i) => ({ pos: p, load: lArr[i] })) });
      }
      const nCards = rI16();
      for (let c = 0; c < nCards; c++) {
        rI64();
        const calcSpm = rF32(), calcStrk = rF32();
        if (ver >= 2) rI16(); // ClamponLoadCell
        const nPts = rI16();
        if (nPts > 0) {
          const pArr = [], lArr = [];
          for (let i = 0; i < nPts; i++) pArr.push(rF32());
          for (let i = 0; i < nPts; i++) lArr.push(rF32());
          cards.push({ name: `${desc || 'Session ' + (s + 1)} Card ${c + 1}`, spm: calcSpm, stroke: calcStrk, pts: pArr.map((p, i) => ({ pos: p, load: lArr[i] })) });
        }
      }
    }
    if (!cards.length) throw new Error('No dynamometer cards found in .DNS file.');
    const chosen = cards[cards.length - 1];
    const norm = normalizeSurfaceCard(chosen.pts, 0);
    const base = createDefaultCase();
    return {
      ...base,
      wellName: chosen.name,
      dynaFile: filename,
      spm: chosen.spm > 0 ? chosen.spm : base.spm,
      measuredStroke: chosen.stroke > 0 ? chosen.stroke : norm.stroke,
      surfaceCard: norm.points,
      ntstepsUpstroke: norm.ntstepsUpstroke,
      dnsCardsCount: cards.length
    };
  }

  // 5. Theta XML (.DYNX, .XDDX, .RSTX, .XML)
  function parseThetaXml(text, filename = 'well.xddx') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('Invalid XML document.');
    const rootEl = doc.documentElement;
    const tagLocal = rootEl.localName || rootEl.nodeName.split(':').pop();

    const getVal = (parent, name, fallback = null) => {
      if (!parent) return fallback;
      const els = parent.getElementsByTagName('*');
      for (let i = 0; i < els.length; i++) {
        const ln = els[i].localName || els[i].nodeName.split(':').pop();
        if (ln === name) {
          const t = (els[i].textContent || '').trim();
          return t !== '' ? t : fallback;
        }
      }
      return fallback;
    };
    const getNum = (parent, name, fallback = 0) => {
      const v = getVal(parent, name, null);
      if (v === null) return fallback;
      const n = sanitizeNumber(v);
      return Number.isFinite(n) ? n : fallback;
    };

    const base = createDefaultCase();
    base.dynaFile = filename;

    if (tagLocal === 'dyn') {
      const pts = [];
      const ptNodes = rootEl.getElementsByTagName('*');
      for (let i = 0; i < ptNodes.length; i++) {
        const ln = ptNodes[i].localName || ptNodes[i].nodeName.split(':').pop();
        if (ln === 'dynamometer-card-point') {
          pts.push({ pos: getNum(ptNodes[i], 'surface-position', 0), load: getNum(ptNodes[i], 'surface-load', 0) });
        }
      }
      const norm = normalizeSurfaceCard(pts, 0);
      return {
        ...base,
        dynoDate: getVal(rootEl, 'dyno-date', ''),
        spm: getNum(rootEl, 'measured-spm', 0) || getNum(rootEl, 'spm', base.spm),
        measuredStroke: getNum(rootEl, 'measured-stroke', norm.stroke),
        measuredTVLoad: getNum(rootEl, 'tv-load', 0),
        measuredSVLoad: getNum(rootEl, 'sv-load', 0),
        surfaceCard: norm.points,
        ntstepsUpstroke: norm.ntstepsUpstroke
      };
    }

    // .xddx / .rstx
    const inp = Array.from(rootEl.children).find(c => (c.localName || c.nodeName.split(':').pop()) === 'input') || rootEl;
    base.companyName = getVal(inp, 'company-name', '');
    base.wellName = getVal(inp, 'well-name', filename);
    base.userName = getVal(inp, 'user-name', '');
    base.date = getVal(inp, 'date', '');
    base.pumpDepth = getNum(inp, 'pump-depth', base.pumpDepth);
    base.fluidLevel = getNum(inp, 'fluid-level', base.fluidLevel);
    base.pumpIntakePressure = getNum(inp, 'pump-intake-pressure', 0) || getNum(inp, 'u-pump-intake-pressure', 0);
    base.spm = getNum(inp, 'pumping-speed', base.spm);
    base.runtimeHours = getNum(inp, 'runtime', 24);
    base.grossProduction = getNum(inp, 'gross-production', 0);
    base.dynaFile = getVal(inp, 'dyno-file', filename);
    base.stuffingBoxFriction = getNum(inp, 'stuffing-box-friction', 100);
    base.tubingPressure = getNum(inp, 'tubing-pressure', 0);
    base.casingPressure = getNum(inp, 'casing-pressure', 0);
    base.plungerSize = getNum(inp, 'plunger-size', 1.75);
    base.tubingOD = getNum(inp, 'tubing-od', 2.875);
    base.tubingID = getNum(inp, 'tubing-id', 2.441);
    const taFlag = getNum(inp, 'tubing-anchored', 0);
    base.tubingAnchored = taFlag !== 0;
    base.tubingAnchorDepth = getNum(inp, 'tubing-anchor-depth', 0);
    base.waterCut = getNum(inp, 'water-cut', 50);
    base.waterSPGR = getNum(inp, 'water-spgr', 1.0);
    base.oilAPI = getNum(inp, 'oil-api', 35);
    base.fluidSPGR = getNum(inp, 'fluid-spgr', 0.9);
    base.friction = getNum(inp, 'friction', 0.5);
    base.upstrokeFrictionMult = getNum(inp, 'friction-mult-upstroke', 1.0);
    base.downstrokeFrictionMult = getNum(inp, 'friction-mult-downstroke', 1.0);
    base.includeBuoyancy = getNum(inp, 'include-buoyancy', 0) !== 0;
    base.measuredStroke = getNum(inp, 'measured-stroke', 0);

    // Rod tapers
    const tapers = [];
    const allEls = inp.getElementsByTagName('*');
    for (let i = 0; i < allEls.length; i++) {
      const ln = allEls[i].localName || allEls[i].nodeName.split(':').pop();
      if (ln === 'rod-taper') {
        const diam = getNum(allEls[i], 'taper-size', 0.75);
        const len = getNum(allEls[i], 'taper-length', 0);
        const fcoef = getNum(allEls[i], 'taper-friction-coef', 0.2);
        const tensile = getNum(allEls[i], 'taper-tensile-strength', 0);
        const fg = getVal(allEls[i], 'rodtype-fiberglass', null);
        const st = getVal(allEls[i], 'rodtype-steel', null);
        const sb = getVal(allEls[i], 'rodtype-sinkerbar', null);
        let gradeKey = 'api-d';
        if (fg) gradeKey = 'fiberglass';
        else if (sb) gradeKey = 'sb-api-c';
        else if (st) {
          if (st.includes('k')) gradeKey = 'api-k';
          else if (st.includes('c')) gradeKey = 'api-c';
          else if (st.includes('hs') || st.includes('kd')) gradeKey = 'high-strength';
          else gradeKey = 'api-d';
        }
        const spec = getRodSpec(gradeKey, diam);
        if (tensile > 0) spec.tensile = tensile;
        tapers.push({ ...spec, gradeKey, diameter: diam, length: len, frictionCoef: fcoef });
      }
    }
    if (tapers.length) base.rodTapers = tapers;

    // Deviation survey
    const survey = [];
    for (let i = 0; i < allEls.length; i++) {
      const ln = allEls[i].localName || allEls[i].nodeName.split(':').pop();
      if (ln === 'survey-point') {
        survey.push({
          md: getNum(allEls[i], 'measured-depth', 0),
          inc: getNum(allEls[i], 'inclination', 0),
          azi: getNum(allEls[i], 'azimuth', 0)
        });
      }
    }
    survey.sort((a, b) => a.md - b.md);
    base.survey = survey;

    // Extract surface card: prefer xdiag-dynamometer-card, fall back to measured-dynamometer-card
    const extractCard = (ptTagName) => {
      const arr = [];
      for (let i = 0; i < allEls.length; i++) {
        const ln = allEls[i].localName || allEls[i].nodeName.split(':').pop();
        if (ln === ptTagName) {
          arr.push({
            pos: getNum(allEls[i], 'surface-position', 0),
            load: getNum(allEls[i], 'surface-load', 0)
          });
        }
      }
      return arr;
    };
    let cardPts = extractCard('xdiag-dynamometer-card-point');
    if (cardPts.length < 4) cardPts = extractCard('measured-dynamometer-card-point');
    if (cardPts.length >= 4) {
      const norm = normalizeSurfaceCard(cardPts, base.runtimeHours / 24);
      base.surfaceCard = norm.points;
      base.ntstepsUpstroke = norm.ntstepsUpstroke;
      if (!base.measuredStroke) base.measuredStroke = norm.stroke;
    }

    return base;
  }

  // 6. Theta Binary .XDG / .RDG (LoadXDG::LoadInputData & LoadOutputData)
  function parseXdgOrRdg(arrayBuffer, filename = 'well.xdg') {
    const dv = new DataView(arrayBuffer);
    const u8 = new Uint8Array(arrayBuffer);
    const dec = new TextDecoder('ascii');
    if (u8.length < 200) throw new Error('File too short for .XDG/.RDG format.');
    const magic = dec.decode(u8.subarray(0, 8));
    if (magic !== 'XDIAG\r\n\x1a') throw new Error('Missing XDIAG binary magic header.');

    let pos = 8;
    const rI16 = () => { const v = dv.getInt16(pos, true); pos += 2; return v; };
    const rI32 = () => { const v = dv.getInt32(pos, true); pos += 4; return v; };
    const rF32 = () => { const v = dv.getFloat32(pos, true); pos += 4; return v; };
    const rF64 = () => { const v = dv.getFloat64(pos, true); pos += 8; return v; };
    const rFix = (n) => { const s = dec.decode(u8.subarray(pos, pos + n)).replace(/\0+$/, '').trimEnd(); pos += n; return s; };
    const rVar = () => { const n = rI16(); if (n <= 0) return ''; const s = dec.decode(u8.subarray(pos, pos + n)); pos += n; return s; };

    const ver = rI16();
    // Many .RDG files saved by XDIAG share the exact .XDG layout; detect legacy RODDIAG format vs XDG layout automatically
    const isRdg = filename.toLowerCase().endsWith('.rdg') && (dv.getFloat32(182, true) > 100 || dv.getInt16(190, true) > 10 || dv.getInt16(190, true) < 0);
    const base = createDefaultCase();
    base.dynaFile = filename;
    base.companyName = rFix(40);
    base.wellName = rFix(40);
    base.userName = rFix(40);
    base.date = rFix(40);
    base.pumpDepth = rF32();
    if ((!isRdg && ver <= 2) || (isRdg && ver < 15)) rF32();
    base.fluidLevel = rF32();
    base.spm = rF32();
    if (!isRdg) {
      base.runtimeHours = rF32();
      base.grossProduction = rF32();
    }
    rI16(); // DynaSource
    const diskDynaFile = rFix(128);
    if (diskDynaFile) base.dynaFile = diskDynaFile;
    base.dynoDate = rVar();
    rI16(); rVar(); rI16(); rF32(); // Leutert fields
    base.measuredStroke = rF32();
    base.pumpType = rI16();
    base.plungerSize = rF32();
    if (!isRdg) {
      base.waterCut = rF32();
      base.waterSPGR = rF32();
      base.oilAPI = rF32();
    }
    base.fluidSPGR = rF32();
    base.friction = rF32();
    base.tubingOD = rF32();
    base.tubingID = rF32();
    base.tubingAnchored = rI16() !== 0;
    base.tubingAnchorDepth = rF32();
    base.tubingPressure = rF32();
    base.casingPressure = rF32();

    const numRods = rI16();
    const tapers = [];
    for (let i = 0; i < numRods; i++) {
      const grd = ((!isRdg && ver >= 26) || (isRdg && ver >= 31)) ? rI32() : rI16();
      const diam = rF32(), length = rF32();
      rF32(); // SuckerRodLength
      const rho = rF32(), weight = rF32(), E = rF32(), area = rF32();
      const rtype = rFix(20);
      const tensile = rF32();
      const gradeKey = mapGradeCodeToKey(grd, rtype);
      tapers.push({
        code: grd,
        gradeKey,
        label: rtype || (ROD_GRADES[gradeKey]?.label || 'Steel'),
        diameter: diam,
        length,
        E,
        density: rho,
        weightPerFt: weight,
        area,
        tensile,
        frictionCoef: 0.2
      });
    }
    if (tapers.length) base.rodTapers = tapers;

    const serviceFactor = rF32(); // ServiceFactor
    base.serviceFactor = serviceFactor > 0 ? serviceFactor : 0.9;
    const unitID = rFix(10);
    rI16(); // IDEntered
    const puManuf = rFix(40), puName = rFix(40), puApi = rFix(40);
    const puType = rI16();
    rI16(); // RequiredRotation
    const crankRot = rI16(), crankHole = rI16();
    rI16(); // CrankHoles
    pos += 10 * 4; // CrankRadii[5], Strokes[5]
    const kStroke = rF32(), puR = rF32(), puA = rF32(), puC = rF32(), puI = rF32(), puK = rF32(), puP = rF32();
    const puM = rF32(), puS = rF32(), puV0 = rF32(), puDrumRatio = rF32(), puSprR = rF32(), puSprD = rF32();
    const puUnbalance = rF32(), puCrankOffset = rF32(), puStruct = rF32(), puGearbox = rF32(), puMaxStroke = rF32(), puArtInertia = rF32();
    rVar(); // OtherInfo
    base.pumpingUnit = {
      unitID, manuf: puManuf, name: puName, api: puApi, type: puType, crankRot, crankHole,
      kinematicStroke: kStroke, R: puR, A: puA, C: puC, I: puI, K: puK, P: puP,
      maxCbMoment: puM, S: puS, V0: puV0, drumDiamRatio: puDrumRatio, sprocketRadius: puSprR, sprocketDistance: puSprD,
      unbalance: puUnbalance, crankOffset: puCrankOffset, structRating: puStruct, gearboxRating: puGearbox, maxStroke: puMaxStroke, artInertia: puArtInertia
    };

    const elecCost = rF32();
    const powerMeterType = rI16();
    const calcMotor = rI16();
    base.electricityCost = elecCost > 0 ? elecCost : 0.05;
    base.powerMeterType = powerMeterType;
    base.calcMotor = calcMotor;
    if (ver < 8) { pos += 12; rVar(); }
    const cbEntered = rI16();
    const cbVal1 = rF32(), cbVal2 = rF32(), cbVal3 = rF32();
    const cbStr = rVar();
    base.counterbalance = { entered: cbEntered !== 0, val1: cbVal1, val2: cbVal2, val3: cbVal3, label: cbStr };

    const dNtsteps = rI16();
    const dPts = [];
    for (let i = 0; i < dNtsteps; i++) dPts.push({ pos: rF32(), load: rF32() });

    let surfPts = dPts;
    if (!isRdg) {
      rI16(); rI16();
      let nSingles = 13;
      if (ver < 18) nSingles = ver >= 13 ? 16 : 14;
      pos += nSingles * 4;
      if (ver >= 18) {
        rI16();
        const sn2 = rI16();
        if (sn2 > 0) {
          surfPts = [];
          for (let i = 0; i < sn2; i++) surfPts.push({ pos: rF32(), load: rF32() });
        }
      }
      if (ver >= 3) {
        rI16(); base.pumpIntakePressure = rF32(); rI16(); rI16(); pos += 12;
        const nTest = rI16();
        pos += nTest * 14;
      }
      if (ver >= 4) rI16();
      if (ver >= 5) rVar();
      if (ver >= 6) { rI16(); rF32(); }
      if (ver >= 7) { base.measuredTVLoad = rF32(); base.measuredSVLoad = rF32(); }
      if (ver === 8) rI16();
      if (ver >= 8) {
        const mType = rI16(), mSizeIdx = rI16();
        const mSizeStr = rVar(), mTypeStr = rVar();
        const mHpMatch = String(mSizeStr || '').match(/([\d.]+)/);
        base.motor = {
          typeCode: mType,
          sizeCode: mSizeIdx,
          sizeLabel: mSizeStr,
          typeLabel: mTypeStr,
          hp: mHpMatch ? parseFloat(mHpMatch[1]) : 0
        };
      } // Motor
      if (ver >= 9) base.includeBuoyancy = rI16() !== 0;
      if (ver >= 10) rI16();
      if (ver >= 14) rI16(); else if (ver >= 11) rI16();
      if (ver >= 12) rI16();
      if (ver >= 16) { pos += 12; if (ver >= 19) pos += 4; }
      if (ver >= 17) rF32();
      if (ver >= 20 && puType === 8) rI16();
      if (ver >= 21) base.stuffingBoxFriction = rF32();
      if (puType === 10 && ver > 21) rF32();
      if (ver > 22) rF32();
      if (ver >= 24) rI16();
      if (ver >= 25) rI16();
      if (ver >= 27) rI16();
    }

    const norm = normalizeSurfaceCard(surfPts, base.runtimeHours / 24);
    base.surfaceCard = norm.points;
    base.ntstepsUpstroke = norm.ntstepsUpstroke;

    // Extract saved ground-truth Output block if present (out_ver in {25, 33} and out_saved != 0)
    if (!isRdg && u8.length >= 4) {
      const outVer = dv.getInt16(u8.length - 4, true);
      const outSaved = dv.getInt16(u8.length - 2, true);
      if (outSaved !== 0 && (outVer === 25 || outVer === 33) && pos + 80 < u8.length) {
        try {
          rI32(); rI32();
          const vt = rI16();
          if (vt === 7) rF64();
          const BPDsurface = rF32();
          const UFeetFromSurface = rF32(), UFeetOverPump = rF32(), UFluidLoad = rF32();
          const GrossPumpStroke = rF32();
          pos += 3 * 4; // MaxRodStressL, MinMotorHP, Mprload
          const UNetProduction = rF32(), UNetStroke = rF32();
          const Ntsteps = rI16(), NtstepsUpstroke = rI16();
          pos += 3 * 4; // Prhp, Plhp, Pprload
          const UPintakeFromLines = rF32(), UPumpFillage = rF32();
          pos += 2 * 4; // PumpFriction, StructL
          const USystemEff = rF32();
          pos += 4 + 3 * 2; // TotalTheta, ULinesSetH, ULinesSetV, ULineSettingsChanged
          const XDFeetFromSurface = rF32(), XDFeetOverPump = rF32(), XDFluidLoad = rF32();
          rI16(); rI16();
          const XDNetProduction = rF32(), XDNetStroke = rF32();
          rF32(); // XDNetStrokeApparent
          const XDPintakeFromLines = rF32(), XDPumpFillage = rF32(), XDSystemEff = rF32();
          const WrodsInAir = rF32(), WrodsInFluid = rF32();
          rF32(); // g_FluidPoundFluidLoad (present in both outVer 25 and 33)
          for (let k = 0; k < 3; k++) pos += 11 * 4 + Ntsteps * 4;
          const gtPumpCard = [];
          for (let i = 0; i < Ntsteps; i++) {
            const pp = rF32(), pl = rF32();
            rF32(); rF32(); rF32(); // PermLoad, Thetac, Tf
            gtPumpCard.push({ pos: pp, load: pl });
          }
          base.ntstepsUpstroke = NtstepsUpstroke || base.ntstepsUpstroke;
          base.groundTruth = {
            BPDsurface, GrossPumpStroke,
            XDFeetFromSurface: XDFeetFromSurface || UFeetFromSurface,
            XDFeetOverPump: XDFeetOverPump || UFeetOverPump,
            XDFluidLoad: XDFluidLoad || UFluidLoad,
            XDNetProduction: XDNetProduction || UNetProduction,
            XDNetStroke: XDNetStroke || UNetStroke,
            XDPintakeFromLines: XDPintakeFromLines || UPintakeFromLines,
            XDPumpFillage: XDPumpFillage || UPumpFillage,
            XDSystemEff: XDSystemEff || USystemEff,
            WrodsInAir, WrodsInFluid,
            Ntsteps, NtstepsUpstroke, pumpCard: gtPumpCard
          };
        } catch (_e) {
          // Non-fatal if binary output schema differs across versions
        }
      }
    }
    return base;
  }

  // 7. CSV / Generic Column ASCII Card Parser
  function parseCsvCard(text, filename = 'card.csv') {
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let upCount = 0;
    const rows = [];
    for (const line of lines) {
      const upMatch = line.match(/number of upstroke points\s*:\s*(\d+)/i);
      if (upMatch) { upCount = parseInt(upMatch[1], 10); continue; }
      const parts = line.split(/[,\t;]+/).map(s => s.trim());
      if (parts.length < 2) continue;
      const nums = parts.map(sanitizeNumber);
      if (nums.filter(Number.isFinite).length < 2) continue;
      rows.push(nums);
    }
    if (rows.length < 4) throw new Error('No valid numeric surface card rows found in CSV.');
    let posIdx = 0, loadIdx = 1;
    if (rows[0].length >= 4 && Number.isFinite(rows[0][3])) {
      // xdiag-output1.csv layout: index, surface Loads, crank angles, surface positions, ...
      posIdx = 3; loadIdx = 1;
    } else if (rows[0].length >= 3 && Math.abs(rows[0][0] - 0) < 1e-6 && Math.abs(rows[1][0] - 1) < 1e-6) {
      // index, pos, load
      posIdx = 1; loadIdx = 2;
    } else {
      // Auto-detect: stroke in inches usually has smaller max (< 350) than polished rod load
      const max0 = Math.max(...rows.map(r => Math.abs(r[0])));
      const max1 = Math.max(...rows.map(r => Math.abs(r[1])));
      if (max0 > max1 && max0 > 350 && max1 < 350) {
        posIdx = 1; loadIdx = 0;
      }
    }
    const pts = rows.map(r => ({ pos: r[posIdx], load: r[loadIdx] }));
    const norm = normalizeSurfaceCard(pts, 0);
    const base = createDefaultCase();
    return {
      ...base,
      dynaFile: filename,
      wellName: filename.replace(/\.[^.]+$/, ''),
      measuredStroke: norm.stroke,
      surfaceCard: norm.points,
      ntstepsUpstroke: upCount > 0 ? upCount : norm.ntstepsUpstroke
    };
  }

  function base64ToArrayBuffer(b64) {
    if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') {
      const buf = Buffer.from(b64, 'base64');
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    }
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr.buffer;
  }

  function parseDynoFile(content, filename) {
    // Defensive guard if a caller accidentally swaps (filename, content)
    if (
      typeof content === 'string' &&
      typeof filename === 'string' &&
      content.length < 260 &&
      !content.includes('\n') &&
      /\.(xdg|rdg|dns|dyn|dat|tfr|xddx|dynx|rstx|xml|csv|txt)$/i.test(content) &&
      (filename.includes('\n') || filename.length > 260)
    ) {
      const tmp = content; content = filename; filename = tmp;
    }
    const ext = (filename.split('.').pop() || '').toLowerCase();
    const toText = (c) => (typeof c === 'string') ? c : new TextDecoder('utf-8').decode(new Uint8Array(c));
    const toBuf = (c) => (c instanceof ArrayBuffer) ? c : new TextEncoder().encode(c).buffer;

    if (ext === 'xdg' || ext === 'rdg') return parseXdgOrRdg(toBuf(content), filename);
    if (ext === 'dns') return parseDynostarDns(toBuf(content), filename);
    if (ext === 'dat') return parseNablaDat(toText(content), filename);
    if (ext === 'tfr') {
      const txt = toText(content);
      const firstLine = (txt.split(/\r?\n/)[0] || '').trim();
      return firstLine.includes(',') ? parseDeltaXTfr(txt, filename) : parseThetaDyn(txt, filename);
    }
    if (ext === 'dyn') return parseThetaDyn(toText(content), filename);
    if (ext === 'dynx' || ext === 'xddx' || ext === 'rstx' || ext === 'xml') return parseThetaXml(toText(content), filename);
    if (ext === 'csv' || ext === 'txt') return parseCsvCard(toText(content), filename);

    // Fallback magic inspection
    if (content instanceof ArrayBuffer) {
      const head = new TextDecoder('ascii').decode(new Uint8Array(content, 0, Math.min(12, content.byteLength)));
      if (head.startsWith('XDIAG')) return parseXdgOrRdg(content, filename);
      if (head.startsWith('DYNOSTAR')) return parseDynostarDns(content, filename);
    }
    const txt = toText(content);
    if (txt.trimStart().startsWith('<')) return parseThetaXml(txt, filename);
    if (txt.includes(',')) return parseCsvCard(txt, filename);
    return parseThetaDyn(txt, filename);
  }

  const DEMO_BUNDLES = {"fluid_pound_xdg": {"filename": "demo_fluid_pound.xdg", "type": "b64", "data": "WERJQUcNChoTAE1ham9yIE9uZSAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICBBQkMxMDAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgRGVtbyBVc2VyICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIDI1LU5vdi0wNiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAAYEtFAWBLRXKFA0FmZlZBAADyQgMAMTIzMEVSLkRBVCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKADExLTI1LTE5OTcAAAAAAAAAAAAA/3uTQgEAAAAAQGZmkUI5tIg/MzMZQsx/gD8AAEBAAAA4QFg5HED//wBAPkUAAHBCMzP7QQMAAxAAAGA/AICvRAAAyEEAAPVDRDMOQFCy6Esj8Bk/RCAoQVBJKSAgICAgICAgICAgICAAnOBHAxAAAEA/AADIRAAAyEEAAPVDhPLQP1Cy6EvWMeI+RCAoQVBJKSAgICAgICAgICAgICAAnOBHASAAAMA/AAB6QwAAyEEAAPVDZG/AQFCy6EvWMeI/QyAoQVBJKSAgICAgICAgICAgICAAyK9HZmZmP0NMNTcgICAgICD//0x1ZmtpbiBDb252ZW50aW9uYWwgLSBOZXcgICAgICAgICAgICAgICBDLTIyOEQtMTczLTEwMCAgICAgICAgICAgICAgICAgICAgICAgICAgQy0yMjgtMTczLTEwMCAgICAgICAgICAgICAgICAgICAgICAgICAgIAEAAAD//wMABAAAABRCAAAAQgAA2EEAALBBAEABRAAAzkIAALBCAACUQgAAcEIAAAAA/3uTQgAA2EEAAAFD9ijAQgAAwEIKVxdDAADiQgAAAADNzMy0hXJIQwAAAUMAAJRBAADAQgAAAAAAAAAAAAAtQwAAZEMAAMhCAIVySCgAICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIArXIz0BAAAAAQAAAAAAAAAAAMfirEgAADIAAAAAAGiErEXbbxo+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"}, "fluid_pound_xddx": {"filename": "Demo_Fluid_Pound.xddx", "type": "text", "data": "<?xml version=\"1.0\" encoding=\"us-ascii\" standalone=\"no\"?><r:xdiag xmlns:r=\"urn:schemas-gotheta-com:rodstar\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\"><r:input><r:company-name>Major Oil Company</r:company-name><r:well-name>Fluid Pound</r:well-name><r:user-name>Demo</r:user-name><r:date>Monday, January 16, 2012</r:date><r:pump-depth>6337</r:pump-depth><r:fluid-level>6296.490234375</r:fluid-level><r:pump-intake-pressure>0</r:pump-intake-pressure><r:pumping-speed>8.80000019073486</r:pumping-speed><r:runtime>11.7600002288818</r:runtime><r:gross-production>137</r:gross-production><r:dyno-source>3</r:dyno-source><r:dyno-file>Univ Andrews 133.dyn</r:dyno-file><r:dyno-date /><r:leutert-dynamometer>0</r:leutert-dynamometer><r:leutert-model /><r:leutert-spring>0</r:leutert-spring><r:leutert-scale>0</r:leutert-scale><r:measured-stroke>120</r:measured-stroke><r:pump-type>insert</r:pump-type><r:plunger-size>1.5</r:plunger-size><r:water-cut>72.9926986694336</r:water-cut><r:water-spgr>1</r:water-spgr><r:oil-density>35</r:oil-density><r:fluid-spgr>0.959399998188019</r:fluid-spgr><r:friction>0.5</r:friction><r:tubing-od>2.875</r:tubing-od><r:tubing-id>2.44099998474121</r:tubing-id><r:tubing-anchored>-1</r:tubing-anchored><r:tubing-anchor-depth>5420</r:tubing-anchor-depth><r:tubing-pressure>0</r:tubing-pressure><r:casing-pressure>0</r:casing-pressure><r:rod-tapers><r:rod-taper Order=\"1\"><r:rodtype-fiberglass>fiberod</r:rodtype-fiberglass><r:taper-length>4962</r:taper-length><r:taper-size>0.980000019073486</r:taper-size><r:taper-tensile-strength>90000</r:taper-tensile-strength><r:taper-stress-method>0</r:taper-stress-method><r:taper-guide>1</r:taper-guide><r:taper-num-guides>0</r:taper-num-guides><r:taper-friction-coef>0.200000002980232</r:taper-friction-coef><r:taper-num-guides>0</r:taper-num-guides></r:rod-taper><r:rod-taper Order=\"2\"><r:rodtype-steel>api-d</r:rodtype-steel><r:taper-length>1050</r:taper-length><r:taper-size>0.875</r:taper-size><r:taper-tensile-strength>115000</r:taper-tensile-strength><r:taper-stress-method>0</r:taper-stress-method><r:taper-guide>1</r:taper-guide><r:taper-num-guides>0</r:taper-num-guides><r:taper-friction-coef>0.200000002980232</r:taper-friction-coef><r:taper-num-guides>0</r:taper-num-guides></r:rod-taper><r:rod-taper Order=\"3\"><r:rodtype-sinkerbar>sb-api-c</r:rodtype-sinkerbar><r:taper-length>325</r:taper-length><r:taper-size>1.5</r:taper-size><r:taper-tensile-strength>90000</r:taper-tensile-strength><r:taper-stress-method>0</r:taper-stress-method><r:taper-guide>1</r:taper-guide><r:taper-num-guides>0</r:taper-num-guides><r:taper-friction-coef>0.200000002980232</r:taper-friction-coef><r:taper-num-guides>0</r:taper-num-guides></r:rod-taper></r:rod-tapers><r:service-factor>0.949999988079071</r:service-factor><r:use-number-of-recommended-guides>0</r:use-number-of-recommended-guides><r:pumpingunit><r:pumpingunit-conventional><r:crank-rotation>counterclockwise</r:crank-rotation><r:crank-hole-number>1</r:crank-hole-number><r:pumping-unit-id>CL41</r:pumping-unit-id><r:crank-offset-angle>0</r:crank-offset-angle><r:structural-unbalance>-120</r:structural-unbalance></r:pumpingunit-conventional></r:pumpingunit><r:electricity-cost>0.100000001490116</r:electricity-cost><r:power-meter-type>detent</r:power-meter-type><r:calc-motor-size>0</r:calc-motor-size><r:max-pump-drag-downstroke>200</r:max-pump-drag-downstroke><r:max-pump-drag-upstroke>200</r:max-pump-drag-upstroke><r:measured-dynamometer-card><r:measured-dynamometer-card-point Order=\"0\"><r:surface-load>7292</r:surface-load><r:surface-position>0</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"1\"><r:surface-load>7292</r:surface-load><r:surface-position>0</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"2\"><r:surface-load>6478</r:surface-load><r:surface-position>0.0799999982118607</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"3\"><r:surface-load>6324</r:surface-load><r:surface-position>0.25</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"4\"><r:surface-load>6175</r:surface-load><r:surface-position>0.420000016689301</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"5\"><r:surface-load>5963</r:surface-load><r:surface-position>0.550000011920929</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"6\"><r:surface-load>5804</r:surface-load><r:surface-position>1.05999994277954</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"7\"><r:surface-load>5695</r:surface-load><r:surface-position>1.5699999332428</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"8\"><r:surface-load>5673</r:surface-load><r:surface-position>2.08000016212463</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"9\"><r:surface-load>5576</r:surface-load><r:surface-position>2.58000016212463</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"10\"><r:surface-load>5418</r:surface-load><r:surface-position>3.35000014305115</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"11\"><r:surface-load>5159</r:surface-load><r:surface-position>4.19000005722046</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"12\"><r:surface-load>4862</r:surface-load><r:surface-position>5.03000020980835</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"13\"><r:surface-load>4551</r:surface-load><r:surface-position>5.86999988555908</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"14\"><r:surface-load>4256</r:surface-load><r:surface-position>6.90000009536743</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"15\"><r:surface-load>3971</r:surface-load><r:surface-position>8.05000019073486</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"16\"><r:surface-load>3706</r:surface-load><r:surface-position>9.19000053405762</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"17\"><r:surface-load>3494</r:surface-load><r:surface-position>10.3299999237061</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"18\"><r:surface-load>3372</r:surface-load><r:surface-position>11.6000003814697</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"19\"><r:surface-load>3310</r:surface-load><r:surface-position>13.0100002288818</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"20\"><r:surface-load>3329</r:surface-load><r:surface-position>14.4200000762939</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"21\"><r:surface-load>3388</r:surface-load><r:surface-position>15.8199996948242</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"22\"><r:surface-load>3472</r:surface-load><r:surface-position>17.2900009155273</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"23\"><r:surface-load>3592</r:surface-load><r:surface-position>18.9300003051758</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"24\"><r:surface-load>3650</r:surface-load><r:surface-position>20.5499992370605</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"25\"><r:surface-load>3705</r:surface-load><r:surface-position>22.1700000762939</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"26\"><r:surface-load>3793</r:surface-load><r:surface-position>23.8199996948242</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"27\"><r:surface-load>4001</r:surface-load><r:surface-position>25.6100006103516</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"28\"><r:surface-load>4212</r:surface-load><r:surface-position>27.3899993896484</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"29\"><r:surface-load>4364</r:surface-load><r:surface-position>29.1800003051758</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"30\"><r:surface-load>4516</r:surface-load><r:surface-position>30.9600009918213</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"31\"><r:surface-load>4632</r:surface-load><r:surface-position>32.8499984741211</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"32\"><r:surface-load>4672</r:surface-load><r:surface-position>34.7299995422363</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"33\"><r:surface-load>4665</r:surface-load><r:surface-position>36.6199989318848</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"34\"><r:surface-load>4644</r:surface-load><r:surface-position>38.5</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"35\"><r:surface-load>4612</r:surface-load><r:surface-position>40.4099998474121</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"36\"><r:surface-load>4607</r:surface-load><r:surface-position>42.3299980163574</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"37\"><r:surface-load>4670</r:surface-load><r:surface-position>44.25</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"38\"><r:surface-load>4853</r:surface-load><r:surface-position>46.1799964904785</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"39\"><r:surface-load>5023</r:surface-load><r:surface-position>48.0999984741211</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"40\"><r:surface-load>5220</r:surface-load><r:surface-position>50.0199966430664</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"41\"><r:surface-load>5469</r:surface-load><r:surface-position>51.9299964904785</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"42\"><r:surface-load>5792</r:surface-load><r:surface-position>53.8499984741211</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"43\"><r:surface-load>6143</r:surface-load><r:surface-position>55.75</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"44\"><r:surface-load>6519</r:surface-load><r:surface-position>57.629997253418</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"45\"><r:surface-load>6801</r:surface-load><r:surface-position>59.5099983215332</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"46\"><r:surface-load>7036</r:surface-load><r:surface-position>61.3899993896484</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"47\"><r:surface-load>7219</r:surface-load><r:surface-position>63.2399978637695</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"48\"><r:surface-load>7405</r:surface-load><r:surface-position>65.0400009155273</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"49\"><r:surface-load>7538</r:surface-load><r:surface-position>66.8499984741211</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"50\"><r:surface-load>7598</r:surface-load><r:surface-position>68.6599960327148</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"51\"><r:surface-load>7630</r:surface-load><r:surface-position>70.4499969482422</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"52\"><r:surface-load>7620</r:surface-load><r:surface-position>72.1500015258789</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"53\"><r:surface-load>7561</r:surface-load><r:surface-position>73.8600006103516</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"54\"><r:surface-load>7438</r:surface-load><r:surface-position>75.5599975585938</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"55\"><r:surface-load>7294</r:surface-load><r:surface-position>77.25</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"56\"><r:surface-load>7129</r:surface-load><r:surface-position>78.8399963378906</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"57\"><r:surface-load>6836</r:surface-load><r:surface-position>80.4199981689453</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"58\"><r:surface-load>6642</r:surface-load><r:surface-position>82</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"59\"><r:surface-load>6553</r:surface-load><r:surface-position>83.5800018310547</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"60\"><r:surface-load>6618</r:surface-load><r:surface-position>85.0599975585938</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"61\"><r:surface-load>6789</r:surface-load><r:surface-position>86.5199966430664</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"62\"><r:surface-load>7066</r:surface-load><r:surface-position>87.9899978637695</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"63\"><r:surface-load>7567</r:surface-load><r:surface-position>89.4599990844727</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"64\"><r:surface-load>8169</r:surface-load><r:surface-position>90.8399963378906</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"65\"><r:surface-load>8859</r:surface-load><r:surface-position>92.1999969482422</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"66\"><r:surface-load>9497</r:surface-load><r:surface-position>93.5499954223633</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"67\"><r:surface-load>9928</r:surface-load><r:surface-position>94.9000015258789</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"68\"><r:surface-load>10183</r:surface-load><r:surface-position>96.1800003051758</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"69\"><r:surface-load>10252</r:surface-load><r:surface-position>97.4099960327148</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"70\"><r:surface-load>10295</r:surface-load><r:surface-position>98.6399993896484</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"71\"><r:surface-load>10320</r:surface-load><r:surface-position>99.8699951171875</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"72\"><r:surface-load>10324</r:surface-load><r:surface-position>101.029998779297</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"73\"><r:surface-load>10267</r:surface-load><r:surface-position>102.129997253418</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"74\"><r:surface-load>10172</r:surface-load><r:surface-position>103.229995727539</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"75\"><r:surface-load>10042</r:surface-load><r:surface-position>104.319999694824</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"76\"><r:surface-load>9948</r:surface-load><r:surface-position>105.369995117188</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"77\"><r:surface-load>9859</r:surface-load><r:surface-position>106.330001831055</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"78\"><r:surface-load>9744</r:surface-load><r:surface-position>107.290000915527</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"79\"><r:surface-load>9663</r:surface-load><r:surface-position>108.25</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"80\"><r:surface-load>9617</r:surface-load><r:surface-position>109.180000305176</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"81\"><r:surface-load>9627</r:surface-load><r:surface-position>110.009994506836</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"82\"><r:surface-load>9613</r:surface-load><r:surface-position>110.830001831055</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"83\"><r:surface-load>9581</r:surface-load><r:surface-position>111.659996032715</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"84\"><r:surface-load>9523</r:surface-load><r:surface-position>112.470001220703</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"85\"><r:surface-load>9407</r:surface-load><r:surface-position>113.150001525879</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"86\"><r:surface-load>9315</r:surface-load><r:surface-position>113.839996337891</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"87\"><r:surface-load>9268</r:surface-load><r:surface-position>114.529998779297</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"88\"><r:surface-load>9193</r:surface-load><r:surface-position>115.209999084473</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"89\"><r:surface-load>9029</r:surface-load><r:surface-position>115.73999786377</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"90\"><r:surface-load>8764</r:surface-load><r:surface-position>116.279998779297</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"91\"><r:surface-load>8608</r:surface-load><r:surface-position>116.819999694824</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"92\"><r:surface-load>8502</r:surface-load><r:surface-position>117.349998474121</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"93\"><r:surface-load>8436</r:surface-load><r:surface-position>117.73999786377</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"94\"><r:surface-load>8304</r:surface-load><r:surface-position>118.119995117188</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"95\"><r:surface-load>8123</r:surface-load><r:surface-position>118.48999786377</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"96\"><r:surface-load>7917</r:surface-load><r:surface-position>118.900001525879</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"97\"><r:surface-load>7803</r:surface-load><r:surface-position>119.110000610352</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"98\"><r:surface-load>7721</r:surface-load><r:surface-position>119.309997558594</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"99\"><r:surface-load>7667</r:surface-load><r:surface-position>119.509994506836</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"100\"><r:surface-load>7663</r:surface-load><r:surface-position>119.720001220703</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"101\"><r:surface-load>7830</r:surface-load><r:surface-position>119.790000915527</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"102\"><r:surface-load>8045</r:surface-load><r:surface-position>119.809997558594</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"103\"><r:surface-load>8189</r:surface-load><r:surface-position>119.819999694824</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"104\"><r:surface-load>8244</r:surface-load><r:surface-position>119.839996337891</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"105\"><r:surface-load>8266</r:surface-load><r:surface-position>119.729995727539</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"106\"><r:surface-load>8274</r:surface-load><r:surface-position>119.549995422363</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"107\"><r:surface-load>8256</r:surface-load><r:surface-position>119.360000610352</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"108\"><r:surface-load>8237</r:surface-load><r:surface-position>119.180000305176</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"109\"><r:surface-load>8223</r:surface-load><r:surface-position>118.879997253418</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"110\"><r:surface-load>8222</r:surface-load><r:surface-position>118.479995727539</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"111\"><r:surface-load>8218</r:surface-load><r:surface-position>118.069999694824</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"112\"><r:surface-load>8209</r:surface-load><r:surface-position>117.669998168945</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"113\"><r:surface-load>8203</r:surface-load><r:surface-position>117.169998168945</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"114\"><r:surface-load>8206</r:surface-load><r:surface-position>116.540000915527</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"115\"><r:surface-load>8228</r:surface-load><r:surface-position>115.919998168945</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"116\"><r:surface-load>8386</r:surface-load><r:surface-position>115.290000915527</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"117\"><r:surface-load>8497</r:surface-load><r:surface-position>114.580001831055</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"118\"><r:surface-load>8584</r:surface-load><r:surface-position>113.729995727539</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"119\"><r:surface-load>8692</r:surface-load><r:surface-position>112.869995117188</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"120\"><r:surface-load>8923</r:surface-load><r:surface-position>112.019996643066</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"121\"><r:surface-load>9218</r:surface-load><r:surface-position>111.099998474121</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"122\"><r:surface-load>9543</r:surface-load><r:surface-position>110.029998779297</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"123\"><r:surface-load>9899</r:surface-load><r:surface-position>108.949996948242</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"124\"><r:surface-load>10266</r:surface-load><r:surface-position>107.889999389648</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"125\"><r:surface-load>10636</r:surface-load><r:surface-position>106.779998779297</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"126\"><r:surface-load>10897</r:surface-load><r:surface-position>105.5</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"127\"><r:surface-load>11109</r:surface-load><r:surface-position>104.229995727539</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"128\"><r:surface-load>11277</r:surface-load><r:surface-position>102.949996948242</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"129\"><r:surface-load>11361</r:surface-load><r:surface-position>101.669998168945</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"130\"><r:surface-load>11422</r:surface-load><r:surface-position>100.209999084473</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"131\"><r:surface-load>11469</r:surface-load><r:surface-position>98.75</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"132\"><r:surface-load>11551</r:surface-load><r:surface-position>97.2999954223633</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"133\"><r:surface-load>11639</r:surface-load><r:surface-position>95.8399963378906</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"134\"><r:surface-load>11731</r:surface-load><r:surface-position>94.25</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"135\"><r:surface-load>11847</r:surface-load><r:surface-position>92.6399993896484</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"136\"><r:surface-load>11970</r:surface-load><r:surface-position>91.0299987792969</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"137\"><r:surface-load>12099</r:surface-load><r:surface-position>89.4599990844727</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"138\"><r:surface-load>12251</r:surface-load><r:surface-position>87.7399978637695</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"139\"><r:surface-load>12434</r:surface-load><r:surface-position>86.0099945068359</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"140\"><r:surface-load>12656</r:surface-load><r:surface-position>84.2900009155273</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"141\"><r:surface-load>12853</r:surface-load><r:surface-position>82.5800018310547</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"142\"><r:surface-load>13054</r:surface-load><r:surface-position>80.8099975585938</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"143\"><r:surface-load>13261</r:surface-load><r:surface-position>79</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"144\"><r:surface-load>13435</r:surface-load><r:surface-position>77.1999969482422</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"145\"><r:surface-load>13583</r:surface-load><r:surface-position>75.4000015258789</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"146\"><r:surface-load>13695</r:surface-load><r:surface-position>73.5899963378906</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"147\"><r:surface-load>13715</r:surface-load><r:surface-position>71.7299957275391</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"148\"><r:surface-load>13665</r:surface-load><r:surface-position>69.8600006103516</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"149\"><r:surface-load>13512</r:surface-load><r:surface-position>68</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"150\"><r:surface-load>13264</r:surface-load><r:surface-position>66.1399993896484</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"151\"><r:surface-load>13012</r:surface-load><r:surface-position>64.25</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"152\"><r:surface-load>12787</r:surface-load><r:surface-position>62.3599967956543</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"153\"><r:surface-load>12557</r:surface-load><r:surface-position>60.4599990844727</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"154\"><r:surface-load>12356</r:surface-load><r:surface-position>58.5599975585938</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"155\"><r:surface-load>12222</r:surface-load><r:surface-position>56.6699981689453</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"156\"><r:surface-load>12163</r:surface-load><r:surface-position>54.7799987792969</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"157\"><r:surface-load>12120</r:surface-load><r:surface-position>52.879997253418</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"158\"><r:surface-load>12067</r:surface-load><r:surface-position>50.9899978637695</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"159\"><r:surface-load>12010</r:surface-load><r:surface-position>49.1199989318848</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"160\"><r:surface-load>11967</r:surface-load><r:surface-position>47.2599983215332</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"161\"><r:surface-load>11965</r:surface-load><r:surface-position>45.3999977111816</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"162\"><r:surface-load>11959</r:surface-load><r:surface-position>43.5299987792969</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"163\"><r:surface-load>11947</r:surface-load><r:surface-position>41.6999969482422</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"164\"><r:surface-load>11924</r:surface-load><r:surface-position>39.9099998474121</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"165\"><r:surface-load>11890</r:surface-load><r:surface-position>38.0999984741211</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"166\"><r:surface-load>11837</r:surface-load><r:surface-position>36.3099975585938</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"167\"><r:surface-load>11735</r:surface-load><r:surface-position>34.5399971008301</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"168\"><r:surface-load>11637</r:surface-load><r:surface-position>32.8299980163574</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"169\"><r:surface-load>11485</r:surface-load><r:surface-position>31.1200008392334</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"170\"><r:surface-load>11118</r:surface-load><r:surface-position>29.4099998474121</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"171\"><r:surface-load>10648</r:surface-load><r:surface-position>27.7000007629395</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"172\"><r:surface-load>10173</r:surface-load><r:surface-position>26.1100006103516</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"173\"><r:surface-load>9831</r:surface-load><r:surface-position>24.5200004577637</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"174\"><r:surface-load>9519</r:surface-load><r:surface-position>22.9200000762939</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"175\"><r:surface-load>9289</r:surface-load><r:surface-position>21.3299999237061</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"176\"><r:surface-load>9291</r:surface-load><r:surface-position>19.8700008392334</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"177\"><r:surface-load>9308</r:surface-load><r:surface-position>18.4300003051758</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"178\"><r:surface-load>9327</r:surface-load><r:surface-position>16.9899997711182</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"179\"><r:surface-load>9335</r:surface-load><r:surface-position>15.5600004196167</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"180\"><r:surface-load>9344</r:surface-load><r:surface-position>14.2600002288818</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"181\"><r:surface-load>9353</r:surface-load><r:surface-position>13.0100002288818</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"182\"><r:surface-load>9357</r:surface-load><r:surface-position>11.7700004577637</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"183\"><r:surface-load>9356</r:surface-load><r:surface-position>10.5200004577637</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"184\"><r:surface-load>9353</r:surface-load><r:surface-position>9.39000034332275</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"185\"><r:surface-load>9347</r:surface-load><r:surface-position>8.39000034332275</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"186\"><r:surface-load>9349</r:surface-load><r:surface-position>7.36999988555908</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"187\"><r:surface-load>9358</r:surface-load><r:surface-position>6.34000015258789</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"188\"><r:surface-load>9380</r:surface-load><r:surface-position>5.43000030517578</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"189\"><r:surface-load>9378</r:surface-load><r:surface-position>4.65000009536743</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"190\"><r:surface-load>9361</r:surface-load><r:surface-position>3.90000009536743</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"191\"><r:surface-load>9321</r:surface-load><r:surface-position>3.14000010490417</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"192\"><r:surface-load>9221</r:surface-load><r:surface-position>2.44000005722046</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"193\"><r:surface-load>9094</r:surface-load><r:surface-position>1.96999990940094</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"194\"><r:surface-load>8936</r:surface-load><r:surface-position>1.49000000953674</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"195\"><r:surface-load>8705</r:surface-load><r:surface-position>1.00999999046326</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"196\"><r:surface-load>8446</r:surface-load><r:surface-position>0.569999992847443</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"197\"><r:surface-load>8162</r:surface-load><r:surface-position>0.410000026226044</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"198\"><r:surface-load>7896</r:surface-load><r:surface-position>0.239999994635582</r:surface-position></r:measured-dynamometer-card-point><r:measured-dynamometer-card-point Order=\"199\"><r:surface-load>7607</r:surface-load><r:surface-position>0.0799999982118607</r:surface-position></r:measured-dynamometer-card-point></r:measured-dynamometer-card><r:motor-kind>0</r:motor-kind><r:motor-setting>50 hp</r:motor-setting><r:motor-size>50 hp</r:motor-size><r:motor-speed-variation>0</r:motor-speed-variation><r:max-existing-counterbalance>xsi:nil</r:max-existing-counterbalance><r:cb-effect>xsi:nil</r:cb-effect><r:cb-angle>xsi:nil</r:cb-angle><r:cb-datatype>xsi:nil</r:cb-datatype><r:cbalance-file /><r:predicted-dynamometer-card>xsi:nil</r:predicted-dynamometer-card><r:deviation-survey><r:survey-point Order=\"1\"><r:measured-depth>0</r:measured-depth><r:azimuth>4.03</r:azimuth><r:inclination>0.1</r:inclination></r:survey-point><r:survey-point Order=\"2\"><r:measured-depth>100</r:measured-depth><r:azimuth>197.77</r:azimuth><r:inclination>0.25</r:inclination></r:survey-point><r:survey-point Order=\"3\"><r:measured-depth>200</r:measured-depth><r:azimuth>322.19</r:azimuth><r:inclination>0.36</r:inclination></r:survey-point><r:survey-point Order=\"4\"><r:measured-depth>300</r:measured-depth><r:azimuth>277.49</r:azimuth><r:inclination>0.42</r:inclination></r:survey-point><r:survey-point Order=\"5\"><r:measured-depth>400</r:measured-depth><r:azimuth>275.29</r:azimuth><r:inclination>0.54</r:inclination></r:survey-point><r:survey-point Order=\"6\"><r:measured-depth>500</r:measured-depth><r:azimuth>238.22</r:azimuth><r:inclination>0.92</r:inclination></r:survey-point><r:survey-point Order=\"7\"><r:measured-depth>600</r:measured-depth><r:azimuth>216.81</r:azimuth><r:inclination>1.23</r:inclination></r:survey-point><r:survey-point Order=\"8\"><r:measured-depth>700</r:measured-depth><r:azimuth>201.41</r:azimuth><r:inclination>1.44</r:inclination></r:survey-point><r:survey-point Order=\"9\"><r:measured-depth>800</r:measured-depth><r:azimuth>187.15</r:azimuth><r:inclination>1.44</r:inclination></r:survey-point><r:survey-point Order=\"10\"><r:measured-depth>900</r:measured-depth><r:azimuth>191.54</r:azimuth><r:inclination>1.14</r:inclination></r:survey-point><r:survey-point Order=\"11\"><r:measured-depth>1000</r:measured-depth><r:azimuth>173.38</r:azimuth><r:inclination>1.03</r:inclination></r:survey-point><r:survey-point Order=\"12\"><r:measured-depth>1100</r:measured-depth><r:azimuth>175.9</r:azimuth><r:inclination>0.96</r:inclination></r:survey-point><r:survey-point Order=\"13\"><r:measured-depth>1200</r:measured-depth><r:azimuth>169.88</r:azimuth><r:inclination>0.98</r:inclination></r:survey-point><r:survey-point Order=\"14\"><r:measured-depth>1300</r:measured-depth><r:azimuth>168.66</r:azimuth><r:inclination>0.93</r:inclination></r:survey-point><r:survey-point Order=\"15\"><r:measured-depth>1400</r:measured-depth><r:azimuth>144.67</r:azimuth><r:inclination>0.73</r:inclination></r:survey-point><r:survey-point Order=\"16\"><r:measured-depth>1500</r:measured-depth><r:azimuth>132.18</r:azimuth><r:inclination>0.67</r:inclination></r:survey-point><r:survey-point Order=\"17\"><r:measured-depth>1600</r:measured-depth><r:azimuth>67.88</r:azimuth><r:inclination>0.49</r:inclination></r:survey-point><r:survey-point Order=\"18\"><r:measured-depth>1700</r:measured-depth><r:azimuth>43</r:azimuth><r:inclination>0.38</r:inclination></r:survey-point><r:survey-point Order=\"19\"><r:measured-depth>1800</r:measured-depth><r:azimuth>41.21</r:azimuth><r:inclination>0.36</r:inclination></r:survey-point><r:survey-point Order=\"20\"><r:measured-depth>1900</r:measured-depth><r:azimuth>329.94</r:azimuth><r:inclination>0.18</r:inclination></r:survey-point><r:survey-point Order=\"21\"><r:measured-depth>2000</r:measured-depth><r:azimuth>83.38</r:azimuth><r:inclination>0.15</r:inclination></r:survey-point><r:survey-point Order=\"22\"><r:measured-depth>2100</r:measured-depth><r:azimuth>344.25</r:azimuth><r:inclination>0.18</r:inclination></r:survey-point><r:survey-point Order=\"23\"><r:measured-depth>2200</r:measured-depth><r:azimuth>179.99</r:azimuth><r:inclination>0.19</r:inclination></r:survey-point><r:survey-point Order=\"24\"><r:measured-depth>2300</r:measured-depth><r:azimuth>3.95</r:azimuth><r:inclination>0.19</r:inclination></r:survey-point><r:survey-point Order=\"25\"><r:measured-depth>2400</r:measured-depth><r:azimuth>344.15</r:azimuth><r:inclination>0.18</r:inclination></r:survey-point><r:survey-point Order=\"26\"><r:measured-depth>2500</r:measured-depth><r:azimuth>29.54</r:azimuth><r:inclination>0.28</r:inclination></r:survey-point><r:survey-point Order=\"27\"><r:measured-depth>2600</r:measured-depth><r:azimuth>107.3</r:azimuth><r:inclination>0.26</r:inclination></r:survey-point><r:survey-point Order=\"28\"><r:measured-depth>2700</r:measured-depth><r:azimuth>41.87</r:azimuth><r:inclination>0.36</r:inclination></r:survey-point><r:survey-point Order=\"29\"><r:measured-depth>2800</r:measured-depth><r:azimuth>43.97</r:azimuth><r:inclination>0.42</r:inclination></r:survey-point><r:survey-point Order=\"30\"><r:measured-depth>2900</r:measured-depth><r:azimuth>39.23</r:azimuth><r:inclination>0.38</r:inclination></r:survey-point><r:survey-point Order=\"31\"><r:measured-depth>3000</r:measured-depth><r:azimuth>33.13</r:azimuth><r:inclination>0.4</r:inclination></r:survey-point><r:survey-point Order=\"32\"><r:measured-depth>3100</r:measured-depth><r:azimuth>20.06</r:azimuth><r:inclination>0.37</r:inclination></r:survey-point><r:survey-point Order=\"33\"><r:measured-depth>3200</r:measured-depth><r:azimuth>230.23</r:azimuth><r:inclination>0.34</r:inclination></r:survey-point><r:survey-point Order=\"34\"><r:measured-depth>3300</r:measured-depth><r:azimuth>315.79</r:azimuth><r:inclination>0.34</r:inclination></r:survey-point><r:survey-point Order=\"35\"><r:measured-depth>3400</r:measured-depth><r:azimuth>297.85</r:azimuth><r:inclination>0.36</r:inclination></r:survey-point><r:survey-point Order=\"36\"><r:measured-depth>3500</r:measured-depth><r:azimuth>218.64</r:azimuth><r:inclination>0.35</r:inclination></r:survey-point><r:survey-point Order=\"37\"><r:measured-depth>3600</r:measured-depth><r:azimuth>293.65</r:azimuth><r:inclination>0.38</r:inclination></r:survey-point><r:survey-point Order=\"38\"><r:measured-depth>3700</r:measured-depth><r:azimuth>318.74</r:azimuth><r:inclination>0.31</r:inclination></r:survey-point><r:survey-point Order=\"39\"><r:measured-depth>3800</r:measured-depth><r:azimuth>272.96</r:azimuth><r:inclination>0.24</r:inclination></r:survey-point><r:survey-point Order=\"40\"><r:measured-depth>3900</r:measured-depth><r:azimuth>296.8</r:azimuth><r:inclination>0.14</r:inclination></r:survey-point><r:survey-point Order=\"41\"><r:measured-depth>4000</r:measured-depth><r:azimuth>225.58</r:azimuth><r:inclination>0.11</r:inclination></r:survey-point><r:survey-point Order=\"42\"><r:measured-depth>4100</r:measured-depth><r:azimuth>167.16</r:azimuth><r:inclination>0.13</r:inclination></r:survey-point><r:survey-point Order=\"43\"><r:measured-depth>4200</r:measured-depth><r:azimuth>101.32</r:azimuth><r:inclination>0.25</r:inclination></r:survey-point><r:survey-point Order=\"44\"><r:measured-depth>4300</r:measured-depth><r:azimuth>102.85</r:azimuth><r:inclination>0.27</r:inclination></r:survey-point><r:survey-point Order=\"45\"><r:measured-depth>4400</r:measured-depth><r:azimuth>126.52</r:azimuth><r:inclination>0.33</r:inclination></r:survey-point><r:survey-point Order=\"46\"><r:measured-depth>4500</r:measured-depth><r:azimuth>119.19</r:azimuth><r:inclination>0.7</r:inclination></r:survey-point><r:survey-point Order=\"47\"><r:measured-depth>4600</r:measured-depth><r:azimuth>124.74</r:azimuth><r:inclination>0.92</r:inclination></r:survey-point><r:survey-point Order=\"48\"><r:measured-depth>4700</r:measured-depth><r:azimuth>118.47</r:azimuth><r:inclination>0.99</r:inclination></r:survey-point><r:survey-point Order=\"49\"><r:measured-depth>4800</r:measured-depth><r:azimuth>132.18</r:azimuth><r:inclination>0.92</r:inclination></r:survey-point><r:survey-point Order=\"50\"><r:measured-depth>4900</r:measured-depth><r:azimuth>139.36</r:azimuth><r:inclination>0.53</r:inclination></r:survey-point><r:survey-point Order=\"51\"><r:measured-depth>5000</r:measured-depth><r:azimuth>121.48</r:azimuth><r:inclination>0.72</r:inclination></r:survey-point><r:survey-point Order=\"52\"><r:measured-depth>5100</r:measured-depth><r:azimuth>115.54</r:azimuth><r:inclination>1.57</r:inclination></r:survey-point><r:survey-point Order=\"53\"><r:measured-depth>5200</r:measured-depth><r:azimuth>113.24</r:azimuth><r:inclination>1.7</r:inclination></r:survey-point><r:survey-point Order=\"54\"><r:measured-depth>5300</r:measured-depth><r:azimuth>112.52</r:azimuth><r:inclination>1.04</r:inclination></r:survey-point><r:survey-point Order=\"55\"><r:measured-depth>5400</r:measured-depth><r:azimuth>91.6</r:azimuth><r:inclination>1.05</r:inclination></r:survey-point><r:survey-point Order=\"56\"><r:measured-depth>5500</r:measured-depth><r:azimuth>87.13</r:azimuth><r:inclination>1.05</r:inclination></r:survey-point><r:survey-point Order=\"57\"><r:measured-depth>5600</r:measured-depth><r:azimuth>111.42</r:azimuth><r:inclination>0.85</r:inclination></r:survey-point><r:survey-point Order=\"58\"><r:measured-depth>5700</r:measured-depth><r:azimuth>104.11</r:azimuth><r:inclination>0.72</r:inclination></r:survey-point><r:survey-point Order=\"59\"><r:measured-depth>5800</r:measured-depth><r:azimuth>108.87</r:azimuth><r:inclination>0.6</r:inclination></r:survey-point><r:survey-point Order=\"60\"><r:measured-depth>5900</r:measured-depth><r:azimuth>114.88</r:azimuth><r:inclination>0.59</r:inclination></r:survey-point><r:survey-point Order=\"61\"><r:measured-depth>6000</r:measured-depth><r:azimuth>126.48</r:azimuth><r:inclination>0.66</r:inclination></r:survey-point><r:survey-point Order=\"62\"><r:measured-depth>6100</r:measured-depth><r:azimuth>82.76</r:azimuth><r:inclination>0.69</r:inclination></r:survey-point><r:survey-point Order=\"63\"><r:measured-depth>6200</r:measured-depth><r:azimuth>129.15</r:azimuth><r:inclination>1.24</r:inclination></r:survey-point><r:survey-point Order=\"64\"><r:measured-depth>6338</r:measured-depth><r:azimuth>129.15</r:azimuth><r:inclination>1.24</r:inclination></r:survey-point></r:deviation-survey><r:pump-efficiency>85</r:pump-efficiency><r:motor-speed-variation>0</r:motor-speed-variation><r:rod-tubing-friction-upstroke>1.12999999523163</r:rod-tubing-friction-upstroke><r:rod-tubing-friction-downstroke>1.12999999523163</r:rod-tubing-friction-downstroke><r:compressibility-index>3</r:compressibility-index><r:xdiag-dynamometer-card><r:xdiag-dynamometer-card-point Order=\"0\"><r:surface-load>7292</r:surface-load><r:surface-position>0</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"1\"><r:surface-load>7292</r:surface-load><r:surface-position>0</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"2\"><r:surface-load>7607</r:surface-load><r:surface-position>0.0808063074946404</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"3\"><r:surface-load>7896</r:surface-load><r:surface-position>0.24241891503334</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"4\"><r:surface-load>8162</r:surface-load><r:surface-position>0.414132356643677</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"5\"><r:surface-load>8446</r:surface-load><r:surface-position>0.575744926929474</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"6\"><r:surface-load>8705</r:surface-load><r:surface-position>1.02017962932587</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"7\"><r:surface-load>8936</r:surface-load><r:surface-position>1.50501751899719</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"8\"><r:surface-load>9094</r:surface-load><r:surface-position>1.98985517024994</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"9\"><r:surface-load>9221</r:surface-load><r:surface-position>2.46459245681763</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"10\"><r:surface-load>9321</r:surface-load><r:surface-position>3.17164754867554</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"11\"><r:surface-load>9361</r:surface-load><r:surface-position>3.93930745124817</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"12\"><r:surface-load>9378</r:surface-load><r:surface-position>4.69686651229858</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"13\"><r:surface-load>9380</r:surface-load><r:surface-position>5.48472833633423</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"14\"><r:surface-load>9358</r:surface-load><r:surface-position>6.40390014648438</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"15\"><r:surface-load>9349</r:surface-load><r:surface-position>7.44428110122681</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"16\"><r:surface-load>9347</r:surface-load><r:surface-position>8.47456169128418</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"17\"><r:surface-load>9353</r:surface-load><r:surface-position>9.48464107513428</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"18\"><r:surface-load>9356</r:surface-load><r:surface-position>10.6260299682617</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"19\"><r:surface-load>9357</r:surface-load><r:surface-position>11.8886280059814</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"20\"><r:surface-load>9353</r:surface-load><r:surface-position>13.1411256790161</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"21\"><r:surface-load>9344</r:surface-load><r:surface-position>14.4037246704102</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"22\"><r:surface-load>9335</r:surface-load><r:surface-position>15.7168273925781</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"23\"><r:surface-load>9327</r:surface-load><r:surface-position>17.1612396240234</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"24\"><r:surface-load>9308</r:surface-load><r:surface-position>18.6157531738281</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"25\"><r:surface-load>9291</r:surface-load><r:surface-position>20.0702667236328</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"26\"><r:surface-load>9289</r:surface-load><r:surface-position>21.5449810028076</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"27\"><r:surface-load>9519</r:surface-load><r:surface-position>23.1510066986084</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"28\"><r:surface-load>9831</r:surface-load><r:surface-position>24.7671337127686</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"29\"><r:surface-load>10173</r:surface-load><r:surface-position>26.3731594085693</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"30\"><r:surface-load>10648</r:surface-load><r:surface-position>27.9791851043701</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"31\"><r:surface-load>11118</r:surface-load><r:surface-position>29.7064189910889</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"32\"><r:surface-load>11485</r:surface-load><r:surface-position>31.4336547851563</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"33\"><r:surface-load>11637</r:surface-load><r:surface-position>33.1608848571777</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"34\"><r:surface-load>11735</r:surface-load><r:surface-position>34.8881187438965</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"35\"><r:surface-load>11837</r:surface-load><r:surface-position>36.6759605407715</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"36\"><r:surface-load>11890</r:surface-load><r:surface-position>38.484001159668</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"37\"><r:surface-load>11924</r:surface-load><r:surface-position>40.3122444152832</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"38\"><r:surface-load>11947</r:surface-load><r:surface-position>42.1202850341797</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"39\"><r:surface-load>11959</r:surface-load><r:surface-position>43.9687309265137</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"40\"><r:surface-load>11965</r:surface-load><r:surface-position>45.8575782775879</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"41\"><r:surface-load>11967</r:surface-load><r:surface-position>47.7363243103027</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"42\"><r:surface-load>12010</r:surface-load><r:surface-position>49.6150703430176</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"43\"><r:surface-load>12067</r:surface-load><r:surface-position>51.5039176940918</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"44\"><r:surface-load>12120</r:surface-load><r:surface-position>53.4129676818848</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"45\"><r:surface-load>12163</r:surface-load><r:surface-position>55.3321189880371</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"46\"><r:surface-load>12222</r:surface-load><r:surface-position>57.2411651611328</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"47\"><r:surface-load>12356</r:surface-load><r:surface-position>59.1502151489258</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"48\"><r:surface-load>12557</r:surface-load><r:surface-position>61.0693664550781</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"49\"><r:surface-load>12787</r:surface-load><r:surface-position>62.9885139465332</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"50\"><r:surface-load>13012</r:surface-load><r:surface-position>64.8975677490234</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"51\"><r:surface-load>13264</r:surface-load><r:surface-position>66.8066101074219</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"52\"><r:surface-load>13512</r:surface-load><r:surface-position>68.6853637695313</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"53\"><r:surface-load>13665</r:surface-load><r:surface-position>70.5641098022461</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"54\"><r:surface-load>13715</r:surface-load><r:surface-position>72.4529495239258</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"55\"><r:surface-load>13695</r:surface-load><r:surface-position>74.3316955566406</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"56\"><r:surface-load>13583</r:surface-load><r:surface-position>76.1599426269531</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"57\"><r:surface-load>13435</r:surface-load><r:surface-position>77.9780807495117</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"58\"><r:surface-load>13261</r:surface-load><r:surface-position>79.7962265014648</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"59\"><r:surface-load>13054</r:surface-load><r:surface-position>81.6244659423828</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"60\"><r:surface-load>12853</r:surface-load><r:surface-position>83.4123153686523</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"61\"><r:surface-load>12656</r:surface-load><r:surface-position>85.1395492553711</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"62\"><r:surface-load>12434</r:surface-load><r:surface-position>86.8768768310547</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"63\"><r:surface-load>12251</r:surface-load><r:surface-position>88.6243133544922</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"64\"><r:surface-load>12099</r:surface-load><r:surface-position>90.3616485595703</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"65\"><r:surface-load>11970</r:surface-load><r:surface-position>91.9474716186523</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"66\"><r:surface-load>11847</r:surface-load><r:surface-position>93.5736999511719</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"67\"><r:surface-load>11731</r:surface-load><r:surface-position>95.1999282836914</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"68\"><r:surface-load>11639</r:surface-load><r:surface-position>96.8059539794922</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"69\"><r:surface-load>11551</r:surface-load><r:surface-position>98.2806625366211</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"70\"><r:surface-load>11469</r:surface-load><r:surface-position>99.7452850341797</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"71\"><r:surface-load>11422</r:surface-load><r:surface-position>101.220001220703</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"72\"><r:surface-load>11361</r:surface-load><r:surface-position>102.694709777832</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"73\"><r:surface-load>11277</r:surface-load><r:surface-position>103.987609863281</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"74\"><r:surface-load>11109</r:surface-load><r:surface-position>105.28050994873</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"75\"><r:surface-load>10897</r:surface-load><r:surface-position>106.563316345215</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"76\"><r:surface-load>10636</r:surface-load><r:surface-position>107.856216430664</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"77\"><r:surface-load>10266</r:surface-load><r:surface-position>108.977401733398</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"78\"><r:surface-load>9899</r:surface-load><r:surface-position>110.04808807373</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"79\"><r:surface-load>9543</r:surface-load><r:surface-position>111.138969421387</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"80\"><r:surface-load>9218</r:surface-load><r:surface-position>112.219757080078</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"81\"><r:surface-load>8923</r:surface-load><r:surface-position>113.149024963379</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"82\"><r:surface-load>8692</r:surface-load><r:surface-position>114.007591247559</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"83\"><r:surface-load>8584</r:surface-load><r:surface-position>114.876258850098</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"84\"><r:surface-load>8497</r:surface-load><r:surface-position>115.734832763672</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"85\"><r:surface-load>8386</r:surface-load><r:surface-position>116.451988220215</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"86\"><r:surface-load>8228</r:surface-load><r:surface-position>117.088333129883</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"87\"><r:surface-load>8206</r:surface-load><r:surface-position>117.71459197998</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"88\"><r:surface-load>8203</r:surface-load><r:surface-position>118.350936889648</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"89\"><r:surface-load>8209</r:surface-load><r:surface-position>118.855972290039</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"90\"><r:surface-load>8218</r:surface-load><r:surface-position>119.260009765625</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"91\"><r:surface-load>8222</r:surface-load><r:surface-position>119.674133300781</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"92\"><r:surface-load>8223</r:surface-load><r:surface-position>120.078170776367</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"93\"><r:surface-load>8237</r:surface-load><r:surface-position>120.381195068359</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"94\"><r:surface-load>8256</r:surface-load><r:surface-position>120.563011169434</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"95\"><r:surface-load>8274</r:surface-load><r:surface-position>120.754920959473</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"96\"><r:surface-load>8266</r:surface-load><r:surface-position>120.936737060547</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"97\"><r:surface-load>8244</r:surface-load><r:surface-position>121.047843933105</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"98\"><r:surface-load>8189</r:surface-load><r:surface-position>121.027648925781</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"99\"><r:surface-load>8045</r:surface-load><r:surface-position>121.017539978027</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"100\"><r:surface-load>7830</r:surface-load><r:surface-position>120.997344970703</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"101\"><r:surface-load>7663</r:surface-load><r:surface-position>120.926635742188</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"102\"><r:surface-load>7667</r:surface-load><r:surface-position>120.714515686035</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"103\"><r:surface-load>7721</r:surface-load><r:surface-position>120.512504577637</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"104\"><r:surface-load>7803</r:surface-load><r:surface-position>120.310493469238</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"105\"><r:surface-load>7917</r:surface-load><r:surface-position>120.098373413086</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"106\"><r:surface-load>8123</r:surface-load><r:surface-position>119.684242248535</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"107\"><r:surface-load>8304</r:surface-load><r:surface-position>119.310508728027</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"108\"><r:surface-load>8436</r:surface-load><r:surface-position>118.926681518555</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"109\"><r:surface-load>8502</r:surface-load><r:surface-position>118.532752990723</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"110\"><r:surface-load>8608</r:surface-load><r:surface-position>117.997406005859</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"111\"><r:surface-load>8764</r:surface-load><r:surface-position>117.451965332031</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"112\"><r:surface-load>9029</r:surface-load><r:surface-position>116.906524658203</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"113\"><r:surface-load>9193</r:surface-load><r:surface-position>116.371185302734</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"114\"><r:surface-load>9268</r:surface-load><r:surface-position>115.684326171875</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"115\"><r:surface-load>9315</r:surface-load><r:surface-position>114.987373352051</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"116\"><r:surface-load>9407</r:surface-load><r:surface-position>114.290420532227</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"117\"><r:surface-load>9523</r:surface-load><r:surface-position>113.603569030762</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"118\"><r:surface-load>9581</r:surface-load><r:surface-position>112.785400390625</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"119\"><r:surface-load>9613</r:surface-load><r:surface-position>111.947036743164</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"120\"><r:surface-load>9627</r:surface-load><r:surface-position>111.118766784668</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"121\"><r:surface-load>9617</r:surface-load><r:surface-position>110.280410766602</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"122\"><r:surface-load>9663</r:surface-load><r:surface-position>109.341033935547</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"123\"><r:surface-load>9744</r:surface-load><r:surface-position>108.371360778809</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"124\"><r:surface-load>9859</r:surface-load><r:surface-position>107.40168762207</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"125\"><r:surface-load>9948</r:surface-load><r:surface-position>106.431999206543</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"126\"><r:surface-load>10042</r:surface-load><r:surface-position>105.371421813965</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"127\"><r:surface-load>10172</r:surface-load><r:surface-position>104.270431518555</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"128\"><r:surface-load>10267</r:surface-load><r:surface-position>103.15934753418</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"129\"><r:surface-load>10324</r:surface-load><r:surface-position>102.048263549805</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"130\"><r:surface-load>10320</r:surface-load><r:surface-position>100.876571655273</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"131\"><r:surface-load>10295</r:surface-load><r:surface-position>99.6341781616211</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"132\"><r:surface-load>10252</r:surface-load><r:surface-position>98.3917770385742</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"133\"><r:surface-load>10183</r:surface-load><r:surface-position>97.1493835449219</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"134\"><r:surface-load>9928</r:surface-load><r:surface-position>95.8564834594727</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"135\"><r:surface-load>9497</r:surface-load><r:surface-position>94.4928741455078</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"136\"><r:surface-load>8859</r:surface-load><r:surface-position>93.129264831543</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"137\"><r:surface-load>8169</r:surface-load><r:surface-position>91.7555541992188</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"138\"><r:surface-load>7567</r:surface-load><r:surface-position>90.3616485595703</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"139\"><r:surface-load>7066</r:surface-load><r:surface-position>88.8768310546875</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"140\"><r:surface-load>6789</r:surface-load><r:surface-position>87.3920211791992</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"141\"><r:surface-load>6618</r:surface-load><r:surface-position>85.9173049926758</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"142\"><r:surface-load>6553</r:surface-load><r:surface-position>84.4223937988281</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"143\"><r:surface-load>6642</r:surface-load><r:surface-position>82.8264617919922</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"144\"><r:surface-load>6836</r:surface-load><r:surface-position>81.2305374145508</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"145\"><r:surface-load>7129</r:surface-load><r:surface-position>79.6346130371094</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"146\"><r:surface-load>7294</r:surface-load><r:surface-position>78.0285873413086</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"147\"><r:surface-load>7438</r:surface-load><r:surface-position>76.3215560913086</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"148\"><r:surface-load>7561</r:surface-load><r:surface-position>74.6044235229492</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"149\"><r:surface-load>7620</r:surface-load><r:surface-position>72.8771896362305</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"150\"><r:surface-load>7630</r:surface-load><r:surface-position>71.1600494384766</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"151\"><r:surface-load>7598</r:surface-load><r:surface-position>69.3520126342773</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"152\"><r:surface-load>7538</r:surface-load><r:surface-position>67.5237655639648</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"153\"><r:surface-load>7405</r:surface-load><r:surface-position>65.6955261230469</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"154\"><r:surface-load>7219</r:surface-load><r:surface-position>63.877384185791</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"155\"><r:surface-load>7036</r:surface-load><r:surface-position>62.0087394714355</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"156\"><r:surface-load>6801</r:surface-load><r:surface-position>60.109790802002</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"157\"><r:surface-load>6519</r:surface-load><r:surface-position>58.2108421325684</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"158\"><r:surface-load>6143</r:surface-load><r:surface-position>56.3118934631348</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"159\"><r:surface-load>5792</r:surface-load><r:surface-position>54.3927421569824</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"160\"><r:surface-load>5469</r:surface-load><r:surface-position>52.4533920288086</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"161\"><r:surface-load>5220</r:surface-load><r:surface-position>50.5241394042969</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"162\"><r:surface-load>5023</r:surface-load><r:surface-position>48.584789276123</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"163\"><r:surface-load>4853</r:surface-load><r:surface-position>46.645435333252</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"164\"><r:surface-load>4670</r:surface-load><r:surface-position>44.695987701416</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"165\"><r:surface-load>4607</r:surface-load><r:surface-position>42.7566337585449</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"166\"><r:surface-load>4612</r:surface-load><r:surface-position>40.8172874450684</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"167\"><r:surface-load>4644</r:surface-load><r:surface-position>38.8880348205566</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"168\"><r:surface-load>4665</r:surface-load><r:surface-position>36.989086151123</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"169\"><r:surface-load>4672</r:surface-load><r:surface-position>35.0800361633301</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"170\"><r:surface-load>4632</r:surface-load><r:surface-position>33.1810874938965</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"171\"><r:surface-load>4516</r:surface-load><r:surface-position>31.2720413208008</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"172\"><r:surface-load>4364</r:surface-load><r:surface-position>29.474100112915</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"173\"><r:surface-load>4212</r:surface-load><r:surface-position>27.6660594940186</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"174\"><r:surface-load>4001</r:surface-load><r:surface-position>25.8681201934814</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"175\"><r:surface-load>3793</r:surface-load><r:surface-position>24.0600776672363</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"176\"><r:surface-load>3705</r:surface-load><r:surface-position>22.3934478759766</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"177\"><r:surface-load>3650</r:surface-load><r:surface-position>20.7571201324463</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"178\"><r:surface-load>3592</r:surface-load><r:surface-position>19.120792388916</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"179\"><r:surface-load>3472</r:surface-load><r:surface-position>17.4642639160156</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"180\"><r:surface-load>3388</r:surface-load><r:surface-position>15.9794464111328</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"181\"><r:surface-load>3329</r:surface-load><r:surface-position>14.5653371810913</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"182\"><r:surface-load>3310</r:surface-load><r:surface-position>13.1411256790161</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"183\"><r:surface-load>3372</r:surface-load><r:surface-position>11.7169151306152</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"184\"><r:surface-load>3494</r:surface-load><r:surface-position>10.4341144561768</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"185\"><r:surface-load>3706</r:surface-load><r:surface-position>9.28262519836426</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"186\"><r:surface-load>3971</r:surface-load><r:surface-position>8.13113498687744</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"187\"><r:surface-load>4256</r:surface-load><r:surface-position>6.96954393386841</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"188\"><r:surface-load>4551</r:surface-load><r:surface-position>5.92916250228882</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"189\"><r:surface-load>4862</r:surface-load><r:surface-position>5.08069658279419</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"190\"><r:surface-load>5159</r:surface-load><r:surface-position>4.2322301864624</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"191\"><r:surface-load>5418</r:surface-load><r:surface-position>3.38376426696777</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"192\"><r:surface-load>5576</r:surface-load><r:surface-position>2.60600352287292</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"193\"><r:surface-load>5673</r:surface-load><r:surface-position>2.10096406936646</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"194\"><r:surface-load>5695</r:surface-load><r:surface-position>1.58582365512848</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"195\"><r:surface-load>5804</r:surface-load><r:surface-position>1.07068347930908</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"196\"><r:surface-load>5963</r:surface-load><r:surface-position>0.55554336309433</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"197\"><r:surface-load>6175</r:surface-load><r:surface-position>0.424233138561249</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"198\"><r:surface-load>6324</r:surface-load><r:surface-position>0.252519696950912</r:surface-position></r:xdiag-dynamometer-card-point><r:xdiag-dynamometer-card-point Order=\"199\"><r:surface-load>6478</r:surface-load><r:surface-position>0.0808063074946404</r:surface-position></r:xdiag-dynamometer-card-point></r:xdiag-dynamometer-card><r:fluid-level-source>0</r:fluid-level-source><r:u-pump-intake-pressure>0</r:u-pump-intake-pressure><r:ipr-profile>xsi:nil</r:ipr-profile><r:comment /><r:measured-TV-load>0</r:measured-TV-load><r:measured-SV-load>0</r:measured-SV-load><r:include-buoyancy>0</r:include-buoyancy><r:calc-friction>0</r:calc-friction><r:calc-fluid-spgr>-1</r:calc-fluid-spgr><r:clamp-on>0</r:clamp-on><r:calc-fluid-spgr>-1</r:calc-fluid-spgr><r:dyno-correct-kinematic>0</r:dyno-correct-kinematic><r:dyno-correct-phase>0</r:dyno-correct-phase><r:dyno-phase-adjustment>0</r:dyno-phase-adjustment><r:dyno-TOS-adjustment>0</r:dyno-TOS-adjustment><r:dyno-detect-kinematic>-1</r:dyno-detect-kinematic><r:dyno-detect-phase>-1</r:dyno-detect-phase><r:stuffing-box-friction>100</r:stuffing-box-friction><r:polished-rod-diameter>1.5</r:polished-rod-diameter><r:friction-mult-downstroke>1</r:friction-mult-downstroke><r:friction-mult-upstroke>1</r:friction-mult-upstroke><r:dyno-load-adjustment>0</r:dyno-load-adjustment><r:dyno-correct-phase>0</r:dyno-correct-phase><r:dyno-correct-kinematic>0</r:dyno-correct-kinematic></r:input></r:xdiag>"}, "gas_interference_xdg": {"filename": "demo_gas_interference.xdg", "type": "b64", "data": "WERJQUcNChoTAE1ham9yICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICBBNyAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgRGVtbyBVc2VyICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIDEwLUFwci0wNiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAAqLRFVvlERfYo/EAAAMBBAACYQgMAQU5EUkVXNzEuRFlOICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICARADAxLzA1LzAxIDAyOjIwOjI3AAAAAAAAAAAAAAQTEEMBAAAAAEAAAIA/heuRPwAAiEE4Z3Q/AABAQAAAOEBYORxA//8AjAJGAABIQgAASEICAAUQAABgPwBwLUUAAMhBAAD1Q0QzDkBQsuhLI/AZP05vcnJpcyA5NyAgICAgICAgICAgALgISAUQAABAPwDgO0UAAMhBAAD1Q4Ty0D9QsuhL1jHiPk5vcnJpcyA5NyAgICAgICAgICAgALgISAAAgD9NTDIwICAgICAg//9MdWZraW4gTWFyayBJSSAgICAgICAgICAgICAgICAgICAgICAgICAgTS05MTJELTM2NS0xNDQgICAgICAgICAgICAgICAgICAgICAgICAgIE0tOTEyLTM2NS0xNDQgICAgICAgICAgICAgICAgICAgICAgICAgICAFAP////8BAAMAAABXQgAAP0IAACdCzczMMgAAAAAAABBDAAAAQwAA4EIAAAAAAAAAAAQTEEMAAFdCAACcQwAAgUMAADpDM7N0QwBgNkMAAOhCj8L0QgAAXEIAAAAAAAAAAM3MzLQAQJLFrIfNPgCAtkMAAGREAAAQQ9hL/UkoACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICCuR2E9AQD//wEAAAAAAAAAAAAAAAAAAABhAAAAAABa9hVGAAAAAD3wGkYAAAAA4RoeRgAAAACPRSFG2kNlPs0UI0ZpSg8/e8IjRl+bSD97wiNGFJjzP0jzIUbj8itAzRQjRtxDZUCPSChGed+SQFx8LUZBccFA4V0zRict90CPyzhGiHQWQTO2QEYUsjZBhQtHRgOQUUEUcEpGOsJ6Qa4XUEasL5BBAG1WRgqupUEAMGJGMdy9QT0Ca0ZYCtZBrh1xRscd70HsLG5GZMgGQj0Ca0bXbBJChRFoRuBwI0K43WJGAh0zQq6aYEZOBkVCM/xcRraXVUKaVFdGjEtpQnEIU0Y3wnpCPbxORrYBh0JmxVBGXPaPQs0gUkZG0JlC12NURtIcpEJIv1VGr6KuQgBtVkZWl7dCAG1WRsk7w0JIv1VGDqPMQo8RVUZpXtVC12NURgdT3kIfc1FGs0fnQtdgTUZrkO9CzV1GRtXz9kIUrT5Gm5D+QoVIO0ZoMQJDccI2RogaBUO4FDZGogMIQ0i5NEZ5BwpDcQIyRlYLDEMpsDJG5H8NQ3ECMkYZEQ9DcQIyRrqDD0MpsDJGBBMQQwqnMEa6gw9DFCouRhkRD0NI9ihGzoEOQzNwJEbxfQxD15cgRmUJC0M98BpGL3gJQ5bFF0YWjwZDaHkTRlMzA0O2Cw5G33X/QkqwDEZoEvhCSrAMRmuQ70IAXg1GLH3lQgBeDUaAiNxCbLkORl3J0UI7LQ9GiZfGQvLaD0YHn7tC8toPRtrfsELy2g9GFwKlQjstD0aKtZpCtgsORjK5jULJzgZGHaKBQgS2+UXFHW9CRkLmRYNHWEKcVNdFaq5DQid530U3bTBC+K/rRS1pH0IEtvlFPw0NQn98B0Z8p/tBOy0PRkTk30Fa9hVGTgbFQTNtHUbTXahBFGciRqwvkEFxPyZGkc1xQTNwJEZxMExBFGciRuXyK0GHQhpG8BQRQWh5E0b7bexASrAMRhGytkAEnghGWrWLQEOtBUbcQ2VAzQ4CRqWeHUDNDgJGYZvIP1IwA0Zfm0g/TvAHRmlKDz/y2g9GAAADAAAAAAAAAAAAAAAAANhL/UkAAAAAAAAAAAAAAAAAAAAAAAAAABz5KEW5jQY/AKi0RQAAAAAQAGEAAAAAAFPNH0YAAAAANsckRgAAAADa8SdGAAAAAIgcK0baQ2U+xussRmlKDz90mS1GX5tIP3SZLUYUmPM/QcorRuPyK0DG6yxG3ENlQIgfMkZ535JAVVM3RkFxwUDaND1GJy33QIiiQkaIdBZBLI1KRhSyNkF+4lBGA5BRQQ1HVEY6wnpBp+5ZRqwvkEH5Q2BGCq6lQfkGbEYx3L1BNtl0RlgK1kGn9HpGxx3vQeUDeEZkyAZCNtl0RtdsEkJ+6HFG4HAjQrG0bEYCHTNCp3FqRk4GRUIs02ZGtpdVQpMrYUaMS2lCat9cRjfCekI2k1hGtgGHQl+cWkZc9o9CxvdbRkbQmULQOl5G0hykQkGWX0avoq5C+UNgRlaXt0L5Q2BGyTvDQkGWX0YOo8xCiOheRmle1ULQOl5GB1PeQhhKW0azR+dC0DdXRmuQ70LGNFBG1fP2Qg2ESEabkP5Cfh9FRmgxAkNqmUBGiBoFQ7HrP0aiAwhDQZA+RnkHCkNq2TtGVgsMQyKHPEbkfw1Datk7RhkRD0Nq2TtGuoMPQyKHPEYEExBDA346RrqDD0MNAThGGREPQ0HNMkbOgQ5DLEcuRvF9DEPQbipGZQkLQzbHJEYveAlDj5whRhaPBkNhUB1GUzMDQ6/iF0bfdf9CQ4cWRmgS+EJDhxZGa5DvQvk0F0YsfeVC+TQXRoCI3EJlkBhGXcnRQjQEGUaJl8ZC67EZRgefu0LrsRlG2t+wQuuxGUYXAqVCNAQZRoq1mkKv4hdGMrmNQsKlEEYdooFC+7EGRsUdb0I48PlFg0dYQo4C60VqrkNCGSfzRTdtMELqXf9FLWkfQvuxBkY/DQ1CeFMRRnyn+0E0BBlGROTfQVPNH0ZOBsVBLEQnRtNdqEENPixGrC+QQWoWMEaRzXFBLEcuRnEwTEENPixG5fIrQYAZJEbwFBFBYVAdRvtt7EBDhxZGEbK2QP10EkZatYtAPIQPRtxDZUDG5QtGpZ4dQMblC0Zhm8g/SwcNRl+bSD9HxxFGaUoPP+uxGUYAAACAu0T//wAAAGAGRgAAekUAgLtEAQD//wCAu0RSlSZFAACYQgAAAAD//wAAgD8AAAAAAAAAAAEAAAAFADMwIGhwAAAAAP////8AAAAAAAAAAAAAAAAAAP////8AAAAAAAAAAAAAAAAHAG90z3914+JAguD1QwAAgL8AAIC/AACAv1rNBUPx5ag+m3vEQY4C60UQC0FBQSYxQWEANAB940hBc4inQqf0ekYAAIC/WmQ7PtA81EPbS+E+AACAv9sPyUAAAAAAAAAc+ShF5FZARcjwW0X/////ozuBQyCnjEIgp4xCRs2mRLmNBj+ADpU92QItRplIGEbOn+pFZmFbRi+Y3T9j3H8+ATmBPtjLEESCHro+AADwQQAAyEFZBZBJJ6KsQ5ngoUgenCpIHpwqSB6cKkgenCpI4K4DSH/K10eCQr9Hi/pCRwj0ykZkv+9FDWEFxrjv1cYzrizHIr1Gx43FY8dir3vHANuDx3oudMeuURrHCbOQxjjYT8A2K6XFESIFxsZCM8a4YojGmkRExprEDMbrxFDGop/5xdCygMUx/OJGBONmR2WHvEfAIgFIFjAiSETeO0gK7llIxNlwSCF1gkjC04dIxoGKSLzThkjXHYFITjKCSAEdf0gjUIFI0EeASDNMeEg6OXJIN49mSHjQT0jEIERI1mYYSJqAykfV0KxHw7uRR6tL9kYrm3RGbgqhxHmv0cZY4irHLM2Cx2H/ssdGx+XH+DQHyANaGshFuSXIauIryMULKMjaax7Iq78JyC6o38et7SbHNywyR0HD+UcJF0VIKw5RSLLkU0hXyVFICBtGSKaJREg1W0ZI9vhGSKBhU0inFF9I02B4SLSEhUhh+ZJIhKqbSAiUoUiZ4KFIPB2fSLonnUgHfpRIB+2JSLprdkgSKmhIrstRRtRY4T/k1IM+yimFPjU2FUTMiq0+AADwQQAAyEE1TYtJ1OWxQ0DwlkjuBCVI7gQlSO4EJUjuBCVI8bMBSN0U2EfLrcFHITVXR1/FAUcnMoRGDvYmRbSBVsbDrdvGCy7/xp7XE8dFOiXHiF0ox1CzDceJiDLGeakxRgLO9UZ3ltdG+K/JRl75uUY/FpRGcLnARofh4UYrPMNG+U3vRs/jBkfE44NHQuW9R3bpAkhM9iRIMvNESI2LXUi/8XlIQ6eHSNTekEgWTpVIQPCWSHstkkgkZYtIlD2LSIWLh0huHohIcbqFSGWBgEjFW3hImWhqSNVLUEguMkNIZGgTSIWnuEeZWZhHuIV1RzUwgUYubYPExrSYxp10OcdIHILHxj+zx+nl5sexjg7Ix58kyBceOcgU5kXISFJNyL6KSsj0zEHILfAtyASWFMicDp7HK6jdRVBHrkd3Xx9IgIcrSIW1LkjWDS1IMAsiSGYzIUis1iNIH2slSIgUM0htD0BIC9ZaSHzpbkgIn4VIDv+OSEKzlUgX8JZIUhOVSMK6k0gnHIxIy5uCSIhWakj0Dl1IHADQRQnn5D/Xcgo+w6NOPjts90JvHCI/AACgQAAAQEAAAAAAJjSHQgv/jEcCoe9HAqHvRwKh70cCoe9H1WHjRy9u2kdEPdVHVWO9RzVHs0dlHrNHnze2RwXYvEfJJMdHOtvfR8M6+Uf4dgVIuqUWSOe8K0iRkVJISyR3SP+Yi0gYS49IMCyUSMHnlkjaBJlINwmfSDLXo0jfnqNIfG6nSKV1qUh937hIHvrFSL2e1UhCU+NIPQTvSDPt9ki2Z/5IlWQBSbK0AkmOJAFJdnX7SBD17UiWgd5Ipl7USFgjyEhrJr9IRcexSJC7o0iE+5RIKMSESFkxVEgAqTtICQ7WR3dZoUadJdLFGfb7xq5uzMcH8gTIz0IjyBZSUci3pXXIfr+OyN+josjGI7fIlD7JyKTx2MgLCOXIQNjtyIy88Mjh7+/ICUjpyN7m3shHTb7IK56UyBYKWsiFmhHIDecDyCvr+8fh6/fHk4wByEkP+cdQiebH5srTxxk1pMceEmvHyk6gxlz6N0bvNE1HCDOiR4uf1kfj7flHis4HSHYHD0iiqRBIBuIOSEGjCEjKQQNIyEgtQECc0MIAlA5H2XW3QAAAAADQvcU/IM+CwgCUDkfZdbdAAAAAAGAtMT8AEZRAAJQOR9l1t0AAAAAAAGJCPvAV+EIAlA5H2XW3QAAAAAAAAAAA2N6VQwCUDkeCibpA70SUQAC8yjxbdgJEAJQOR+RWvEAiGulAgJYVPlByP0QAlA5H3j29QF2GCUFAuYk+aZB6RACUDkcBhMBA60RUQcCssj6UaJdEAJQOR1Y/wkAS/3pBQGbJPqIprkQAlA5HbfLDQPc+kEEA4OA+N2bERACUDkfRoMVASY2iQaDDBT/yit5EAJQOR7nEx0B9hblBgDYoP14rAEUAlA5HbUvjPJ6N0EHA9VU/uE4VRQCUDkfbkbY9C/jkQdDohj+VGC1FAJQOR44RID4s8PpBUMirP25OREUAlA5Hzh5VPi7OBUKw2uQ/GD9XRQCUDkeXUZA+mHQRQsg4IkAIPWNFAJQOR7dZsD7KHxtCAAhwQHC2Z0UAlA5H97HSPpdAJUIUm7JA7GRmRVpSDUf3APc+5KkvQra6AUE4fGJFOwgJR1unDD+8MDlCeyw1QdY7X0XdIwVHo5EdPyhCQkLJP3JB8JJeRcn9AEeTHzE/Q0pMQlNom0HqeWBF4k78RuN2Pz+8TlNCrFDAQVxHY0UT1/RG+6BTP9qiXEKf7OZBKshkRUar7kaDf2U/klJkQphLB0Jag2NFREroRgM9eT89HWxCVm8bQqSEX0Un7eJG9nqFP4ZsckJkry9Cnk5aRUwe3UZqvo8/mdh4QiLTQ0JQClZFYmzYRr6jmD/9k31Cyp1XQp5sVEXGr9NGtkaiP0PhgEKM32pChulVRT6pz0ZCHqs/+VWCQj6LfUI6mllFEKLLRibAtD9NYoNCbuGHQnrVXUXK28dGPsO+P1jXg0Lc6JBClhphRQB4xEbI+8g/KZqDQiAKmkKyyWJF7fnBRq630T9DzYJCcWujQhhKY0U+Vr9GDDDdPyPfgEIbHa1CtJdjRdjIvUYQnOY/9QF9QlATt0KciGRFwem8RkyL7z/rJ3dCdinBQoQ/ZkWdvrxGAvb4PzKAb0KfK8tCEh9oReWOvUaeXAFA2OVlQmDh1EJEQGlFMou/RnEVBkC68VpCSxXeQv4caUX6yMJGOIUKQGUfT0IFmOZCcP9nRdNgyEYAZQ9AEGRAQqRA7kIs6mZFpyHPRvZnE0Av4DJC++30Qrb+ZkWQi9lG3MMXQPnAIkKoivpC1rloRVHC6kZrohxA6PgOQlUT/0JMfGtFzLb+RkZ3IECJM/xBqE0BQ8CwbUUAlA5HtOwkQIUV0kGVpQJDNIhtRQCUDkeZ1ShANbKqQbarA0Ok7WlFAJQOR8SNLkB2R1pBeXgEQ54sY0UAlA5HYfMwQFAQJEFjGgVD9uhaRQAAAABx3DdAAAAAAAyRBUPuYlNFAAAAAJOkPkC4VSrBWs0FQwJkTkUAAAAA1u9AQIWGZcEdtwVDDGNMRQAAAAC8J0NAj6ePwXA1BUMlU0xFAAAAAG3aSEAOmNrBSzYEQ083TEUAAAAAEfhLQGrTAcI3sgJDJCtKRQAAAACJ2U5Aq7IUwv2qAEMnUkVFAAAAAHtoU0AxFzLC3U38QhItPkUAAAAA9OFXQLQDTsKHV/ZCYCc2RQAAAAAM9FtAmkFmwnV470Lgmy5FAAAAAB7fX0CGOnzCM7TnQojaJ0UAAAAArAJkQETViML2Ft9CJLsgRQAAAAB7i2hAYliTwmrB1UJlABdFAAAAAH5VbEB0ApvCv+7LQiZiCEUAAAAAEapwQMhkosJB8MFC6H3nRAAAAAC6/nRA0TWowkweuELHvbNEAAAAAOodeUBpOqzC1MKuQgSgdUQAAAAAXhR9QGGsrsK2BKZCjSMIRAAAAACHtIBAW8WvwtDanUJIqzNDAAAAALiUgkD0bq/CvguWQrD5msIAAAAAKPaEQHVhrcLiOo5CkGBdwwAAAADLNodAFOepwnj/hUJkH4jDAAAAACoiiUDn4qXCAAB6QoQqhMMAAAAAr1+LQOAhoMI8FmZCaPFnwwAAAADceI1A79uZwqpPUEIof0fDAAAAANuEj0DLEJPC3DE5QsiTMsMAAAAAz2mRQAZOjMJIpSFCWBkrwwAAAACbkZNAwDCEwrfICkL4By/DAAAAAOF2lUCDknnC3XDrQfjdPMMAAAAAP0yXQODuasKMrcZBANJUwwAAAABmMJlAFKVbwjVKqEFoNnfDAAAAADVdm0AQ+0nCLWyQQXwRkcMAAAAABFydQIzSOcLI7nxBhDeowwAAAAC1dZ9AkPcowhWjYkEcXr3DAAAAAHlSoUAsOBrC92NPQQjjzMMAAAAAfhKjQC2SDMKYw0BB0DzUwwAAAADXq6RAUE0AwtK2NEG4Y9LDAAAAAEJwpkAZ9+XBypMpQZSfx8MAAAAAs2+oQBN9yMHQ8R1BNCu1wwAAAAACRqpA7/2twWSXEEHME53DAAAAAIl8q0CN0ZzBDpUAQVRLgsMAAAAAK36tQDL3gMHwE9tAeOBQwwAAAAB/eq9AhyBMwdjZr0BQiCXDAAAAAK7KsUAZCw/BskuCQGipBMMAAAAAaqmyQDX98MDx5ag+DMPPRpLKRkbjkJtFmYuhPt4Io0aRO8ZFKjRwxP//SkSrP///MVSPQv//+kdWRf//whm1wv//SkSrP///MVSPQv//+kdWRf//whm1wgAAAAAAAAAAAAAAAAAAAAD//wAAAAAAAAAAAAAAAAAAAAD//wAAAAD//wAA//8AAAAAAAAAAAAAAAAAAAAAAAAAAAAA//8AAP//AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAR2MyRQAAAAAAAAAAjW8dxMbXdb0EExBDAAAAAAAAAAAAAOA/uY0GP0bNpkRvAwk+GQD//w=="}, "severe_fluid_pound_xdg": {"filename": "demo_severe_fluid_pound.xdg", "type": "b64", "data": "WERJQUcNChoTAE1ham9yIDEgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICBBQkMyMDAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgRGVtbyBVc2VyICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIEphbnVhcnkgMjMsIDIwMDYgICAgICAgICAgICAgICAgICAgICAgICAAMMBFADDARd5L0kAAAMBBAAAIQgMAUkNVMS0xMi5EQVQgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAAAAAAAAAAAAAAAAAAAABDAQAAAKA/MzPCQgAAgD8AAARCTfN+PwAAgD8AABhAKVz/P///ADDARQAASEIAAEhCAwADEAAAYD8A4N1EAADIQQAA9UNEMw5AULLoSyPwGT9EIChBUEkpICAgICAgICAgICAgIACc4EcDEAAAQD8A6IBFAADIQQAA9UOE8tA/ULLoS9Yx4j5EIChBUEkpICAgICAgICAgICAgIACc4EcDEAAAYD8AAHpDAADIQQAA9UNEMw5AULLoSyPwGT9EIChBUEkpICAgICAgICAgICAgIACc4EdmZmY/TUwzMCAgICAgIP//THVma2luICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgICAgICAgICAgICBNLTQ1Ni0zNjUtMTQ0ACAgICAgICAgICAgICAgICAgICAgICAgICAgBQD/////AgADAAAAV0IAAD9CAAAnQgAAAADD0ThGAAAQQwAAAEMAAOBCAAAAAAAAAABpy/9CAAA/QgAAnEMAAIFDAAA6QzOzdEMAYDZDAECSxQAAuEEDUJpkAACcQwAA10EAADpDAECSxayHzT4AgLZDAADkQwAAEEPYS/1JKAAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgj8J1PQEA//8BADNqMEZKgIdAgO5lSQAAXgAAAAAAm88XRgAAAAAehhlGGCuSPSudGkYYK5I+yYEeRgaGbT/MsSdGo0DbPzQ6J0betTZAgZQkRmnLf0DZyChGK5OtQKEvKkZPid1AHDwuRmh1DEH3JjRGKiYqQSTZOkaZjE1BciZHRrU7c0Ey40pGPeOLQT/6S0b3TJ9BqrJURjFttEHYZFtGwrHKQWb1Y0apGuJBhpBpRuWn+kGOOmdGp+MJQg7BX0awlxdCFWtdRtCUJUKTtFtG8JEzQojaVEZRakJC8p9ORsaLUUKvLElGUvZgQp2oREbzqXBCF7VIRj8KgEIVeE5GEOSHQgC3T0bhvY9CugZQRiZzl0Kdm1NGVt+eQnMZVkYnuaZCa29YRveSrkKNR1hGEra1QkIqVUa3/bxCALdPRkf8w0LliE1GTNbKQrWZTEYnHtFC58VHRgBm10L3GUNGT4ndQqz8P0aJY+NCTB4+Rpir6EI3XT9GBobtQtVBQ0a/qfFCbblDRtZf9UInCURGT6j4QjUgRUYQOvtCciZHRjJe/ULarkZGtBT/QicJREZpy/9CgnpCRmnL/0L06TlGU4L/QjQtNkZd8P1CVwU2RjvM+0L/0DFGw4P4QuxMLUaWhPRCDiUtRrLO70KZhSxGjj3qQgEOLEYq0eNCfBowRprS3ELc+DFGIB3WQukPM0Yksc1CBD41RhL8xEIsgzhGS5C7QhfCOUbltrFCR7E6Rtxvp0LsPzxGSgSdQqEiOUaiT5JCvFA7RpoIiEICATtGEDp7QtIROkbA0GVCLIM4RtzUUUKBhzNGI2s+QnBNGkYWSi1C6M/SRR9yHEJoSdpF/AcLQo5R40W4qPZB+QnsRcxl2EHU9PFFjGu8QfeKAUb5uaJBK6oLRhJRi0Fh+R5GWj1rQd8oO0aP2D9BLIM4RnMpGkGpzDZGuKj2QNz4MUbij71A8bkwRr6ZjUCUGClGQPtIQOOvIEYNdwRAS0URRslNmz8gwxNGenAkP7CQFkajQFs++60ZRgAAAgAAAAAAAAAAAAAAAADYS/1JAAAAAIDuZUkAAAAAAAAAAAAAAAAAMMBFQFfbPgAwwEUAAAAAAABeAAAAAAAehhlGGCuSPSudGkYYK5I+yYEeRgaGbT/MsSdGo0DbPzQ6J0betTZAgZQkRmnLf0DZyChGK5OtQKEvKkZPid1AHDwuRmh1DEH3JjRGKiYqQSTZOkaZjE1BciZHRrU7c0Ey40pGPeOLQT/6S0b3TJ9BqrJURjFttEHYZFtGwrHKQWb1Y0apGuJBhpBpRuWn+kGOOmdGp+MJQg7BX0awlxdCFWtdRtCUJUKTtFtG8JEzQojaVEZRakJC8p9ORsaLUUKvLElGUvZgQp2oREbzqXBCF7VIRj8KgEIVeE5GEOSHQgC3T0bhvY9CugZQRiZzl0Kdm1NGVt+eQnMZVkYnuaZCa29YRveSrkKNR1hGEra1QkIqVUa3/bxCALdPRkf8w0LliE1GTNbKQrWZTEYnHtFC58VHRgBm10L3GUNGT4ndQqz8P0aJY+NCTB4+Rpir6EI3XT9GBobtQtVBQ0a/qfFCbblDRtZf9UInCURGT6j4QjUgRUYQOvtCciZHRjJe/ULarkZGtBT/QicJREZpy/9CgnpCRmnL/0L06TlGU4L/QjQtNkZd8P1CVwU2RjvM+0L/0DFGw4P4QuxMLUaWhPRCDiUtRrLO70KZhSxGjj3qQgEOLEYq0eNCfBowRprS3ELc+DFGIB3WQukPM0Yksc1CBD41RhL8xEIsgzhGS5C7QhfCOUbltrFCR7E6Rtxvp0LsPzxGSgSdQqEiOUaiT5JCvFA7RpoIiEICATtGEDp7QtIROkbA0GVCLIM4RtzUUUKBhzNGI2s+QnBNGkYWSi1C6M/SRR9yHEJoSdpF/AcLQo5R40W4qPZB+QnsRcxl2EHU9PFFjGu8QfeKAUb5uaJBK6oLRhJRi0Fh+R5GWj1rQd8oO0aP2D9BLIM4RnMpGkGpzDZGuKj2QNz4MUbij71A8bkwRr6ZjUCUGClGQPtIQOOvIEYNdwRAS0URRslNmz8gwxNGenAkP7CQFkajQFs++60ZRgAAAACbzxdGAQBmZoFCAAAAAAAAAAAAAAAAAAAAAAEA//8AAAAAAAAAAAAAAAAAAAAA//8AAAAAAAAAAAAAAAABAAAABQAyNSBocAAAAAD/////AAAAAAAAAAAAAAAAAAD/////AAAAAAAAAAAAAAAABwBvdM9/dePiQElNCEMAAIC/AACAvwAAgL/5ruNCkSQ+PyOwnkHoz9JFuDWxQrWyfUJeADIA/X6nQD3MKUKGkGlGAACAvx+FCz9Sdh1E8a7RPgAAgL/bD8lAAAAAAAAAADDARQ2bxTjlaktF/////yORaUJIFENCSBRDQmtmgUJAV9s+sv7lPdaDL0ZulBlG5WpLRYxnVUbIvEZANU/OPulQXkG27dBDRGQgPwAAyEEAAKBBSBZ+SVVWZEM1gItIUigFSDgw4Uf3nbhHo595RxrhCkeW7cVE/MKWxuRgKsf0NGzHKQaQx+8xnMeCW43HQ9GWx+wxpMf0R4jHEcBcx4iFBceKmXrGka2OxnYnCccqBQfH2ZDtxj4XJsdofEjH+6Vcx7qIX8fyhMTGRLFhRurTFkd/JGpH9OG2R3Ry70dAXRRIBJQnSNAbLkgntyxI/q81SOfHQUhzjj9Iwrg9SArLP0gHyUNItfhMSB5lWEgyLlhIZj9USI6eTUiolERI7bMzSMaXGUg9T+5HPU/uR0MOxUdywnpH9xcVR96CLUYlqKDGqF5Fx/fynMfQLPDHZAQayKQyNMjxC1PIc/xxyFAqgsgUt4fIsn+LyHsJgchpNH/IC0pryJLXTsha4ynIUnjnx33a2UYz6YFI7m+ESAlBhkjGvYdINYCLSAKJhUgVIXtInn1TSPlmG0idBzNIbqxCSMNHUki3xFZItW5fSBVAYkjFX2RI+aRQSORJPUgCPSZIUigFSIxnVUbIvEZANU/OPulQXkG27dBDRGQgPwAAyEEAAKBBSBZ+SVVWZEM1gItIUigFSDgw4Uf3nbhHo595RxrhCkeW7cVE/MKWxuRgKsf0NGzHKQaQx+8xnMeCW43HQ9GWx+wxpMf0R4jHEcBcx4iFBceKmXrGka2OxnYnCccqBQfH2ZDtxj4XJsdofEjH+6Vcx7qIX8fyhMTGRLFhRurTFkd/JGpH9OG2R3Ry70dAXRRIBJQnSNAbLkgntyxI/q81SOfHQUhzjj9Iwrg9SArLP0gHyUNItfhMSB5lWEgyLlhIZj9USI6eTUiolERI7bMzSMaXGUg9T+5HPU/uR0MOxUdywnpH9xcVR96CLUYlqKDGqF5Fx/fynMfQLPDHZAQayKQyNMjxC1PIc/xxyFAqgsgUt4fIsn+LyHsJgchpNH/IC0pryJLXTsha4ynIUnjnx33a2UYz6YFI7m+ESAlBhkjGvYdINYCLSAKJhUgVIXtInn1TSPlmG0idBzNIbqxCSMNHUki3xFZItW5fSBVAYkjFX2RI+aRQSORJPUgCPSZIUigFSDQqOka6SFpATSzdPjlVbkEd+99D4EBTPwAAyEEAAKBBgO5lSbPJdEPlvLdIQ//wR0qm0kdJ9rRHLsSKR5Q5Q0c0drtGXxIVRgkY+8UDIZPGCjvIxvrkzMbIQEfG0Z49xt3mX8aZUodFLBGqRjQ9O0ch24dHK5mJR8faW0chWWdHrx1/RyN2VUf8KTdHuEslR0LoIkfjb49HSkjbRyYPBEjmSRdIWTk2SPA7UEgYEWpItAt6SPY/fUh2EHhIF/x8SKlXgkiMBX5IlEx3SNYVdEg2eHJIsv51SKCOe0jwqHVI5dtrSHIXX0hWL1BIb/04SPsyF0hwp9dHcKfXRzFSo0cAuxVHl6W3Rd8R28ZG3IDH1NvGx/YfBsi2GDXIT/hbyBFAesgJyI7Iqj2gyP9Eq8h+e7LI5by3yGeFrsjdH67INPGkyB1Jl8jzJ4XIAFtUyNJBisfgGCRIjTAqSBJkL0jPRjRILCo+SJX5NEgxHihI3t4DSCoWn0fFY9dHDhYASLJYFEiMAR5IKfErSD1QNEg/RTxIUqsuSBTxIEgeaxBIQ//wR4C7Bz8oBLnDAJQORwADuEAAAAAAAFNGPpTVtsMAlA5Hds65QI9yIkAAAG08qG6NwwCUDkdsnLtAS4yhQAAAAADACv/CAJQOR3SHvkDrWxBBALH3PfBUoUIAlA5H9OXAQKrMQkEAOKc+emmfQwCUDkc/h8NAnpp5QWCeDz9rDQ9E7UAJR0KuxUDaxZJBQKdGP2P2UURP0f9G+PzHQIbgqUEgnHA/SmuNRNGv8kY23gY9k8O+QeCFhT98GbZE0ifnRhvd2T04XtVB4BmNP3Dv4kTFkd5GDvowPr1f6UHg5ZQ/EN8IRbqZ1kbeO3s+SrP+QeC8pj+oSR9F1c/PRrcHoj66iAlCODvQP0p9MkXjUcpGN/bCPjR+EkIg9xBAyMRAReRLxUYf5+M+JTIbQmDPVkAsfUlFpYLARjfmAj/z2yNCiPKgQLowTUXrB7xG+9sTP5E0LEKKI+xAU0JNRZfKt0Zz3CQ/Cjg0QnUUJ0FEX0tFYb6zRtPuNT+I4DtCVuViQbr7SEVk769GO7pGP13/QkLr0JNBtghHRckWrEZzZVg/BQJKQuAouUFO60VFpm+oRvPXaT+jZ1BC+K3fQTSeRUWqA6VG88p6PwoUVkKeygJCIt9FRUSZoUacKYY/y1dbQmy1FEIAVkZFN1GeRgzmjj/K7l9CbyolQnq0RkV5KJtG3qGXP/nRY0LXFzRCIdJGRTodmEYoZKA/yPdmQs2+QUKywUZFvUiVRuTjqD9OQmlCtJhOQtzQRkU9jpJG4nmxPzjEakLXM1tCDGVHRbD6j0bGBbo/JmtrQvMSaEKZuUhFW5mNRuhnwj/tMWtC+Jd1QkqeSkXXc4tGPoDKP5shakIq/oFCdGJMRXJZiUbUHtM/WAtoQlipiUI8C01FTXCHRm7W2z+h5GRCc8WRQrbKS0VC5YVGpuLjP2wFYUKqOZpCeIBIRfqMhEYIQuw/3/pbQp/bokIo+ENFvoeDRsaB9D8z+VVCum+rQsyyP0Vz3YJG/tb8P6/UTkLBrbNCjUQ9ReOkgkZIYQJAmQRHQtZLu0LykT1FcPCCRnODBkBfxz1Chg3CQlZVQEUV84NGXsUKQFoWM0JN0sdCfDdERRzuhUb5GA9A4/wmQmydzEJueUdFNhiJRpVOE0DwAxpCopLQQmrZSEVX+o1GXogXQJnNC0LH6NNCsjVIRfTblEYbhxtAHY/6QQnX1kJ6jkZFKzefRjKSH0B9C9tBj4TZQtRhRUWZrK9Gw7sjQL9vuEGbANxCvr1FRbviyEZsqidAZsyVQRZF3kLTk0dF1K/5RurdK0C1oV1B6j/gQrK4SUUAlA5H1vQwQAxF9ECo3OFCgJVKRQAAAAAn5DZAAAAAAF8I40J3JUlFAAAAACfkNkAAAAAAEq7jQgKmRUUAAAAAzJk6QNA5nsD5ruNCUodBRQAAAAAUTEBAyapLwafd4kJKnD5FAAAAAPGlREAcL5bB2wHhQpwAPkUAAAAAemdJQLo8y8Ev5t1CEGM/RQAAAACy401ALOb8wd9q2UILMEFFAAAAAH0/UkD6HhbCUpTTQqeUQUUAAAAAEKdWQIpJLcJEjcxCrcc/RQAAAAB9G1tAAKJDwteZxEKsxzxFAAAAAC50X0BfFFjCXAC8Qh76OkUAAAAAU0djQM27aMJ387JCmrU8RQAAAAAYvWdAblB6wgSJqULPbEJFAAAAADMPbEBOnITCSsSfQoSESUUDDI9Dn35wQEMRi8Lsr5VCIqRMRR1aC0Tn8HRAUD6QwmZ7i0KcmEVFkxxKRPRveUDzGZTC84uBQh4LMEV/P4JEaOZ9QEmKlsKY6HBCqsgLRfKQnkRFN4FAVJyXwmiiYUIg57pEh9K4RLJig0BjWZfCwSlWQrSzNESl79JEIJmFQPTalcLgp05CwHluQiB57URx54dAOxSTwm5RSkKI28TD0wEDRb8aikAAYo/CnXRHQrglGMTsvw5FEk6MQDnJisKE0UNCUnYdxIjRGEV1UI5AwOiFwgQlPUL07QjEsTYiRWdekEAhW4DCybwxQgyM48Pb/CpFfJiSQD+cc8Jw6CBCaD/Nw9N/MUUpt5RAh1NmwscnC0KAJNPDta41RVXilkCSHljC+RbkQWwL5cOIlTZF3gaZQNWlScJEq69BkHzrw2RfM0VDJJtA0Bc7wsnZe0H8m9XDEQ8rRV45nUAwnyzC9CUmQfQVocOw+BtF+1KfQA/+HcJEmMdACNAyw7oQAUWlo6FA0OwNwuj+WkBAJQXC2i+yRMzio0AK8/zB4LPrP4D+pEJ+WA9EcfOlQFrn4MFg850/qLQXQwAAAABfH6hAgtvDwVAcoD9Q8SxDAAAAADI7qkDhJKjBwEXFP9gZGUMAAAAAnlysQCGrjMHYJ+k/YPDGQgAAAAAkha5ARMhiwQBo9T8AT4dBAAAAAOG3sEANYSzBULLiP1BoscIAAAAAHbCyQIk7+cDQILY/OIlMwwAAAABL7bRAAduOwCCieD+U8ZnDAAAAAAADuEAAAAAAwWgoPxZNwUazqzJGqjDHRZEkPj9mnL9GdPUCRuXQPMQ6LIY+58zERdK4CsQr7oLE//+qt5E///8FokdC///2dDdF//94r5/D//+qt5E///8FokdC///2dDdF//94r5/DAAAAAAAAAAAAAAAA//8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD//wAAAAAAAAAAAAAAAAAAAAAAAAAAAAD//wAA//8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMMBF+RR9PwAAAAAAAAAAAAAAAAAAAEMAAAAAAAAAAAAAgL9AV9s+ZmaBQt0l6T0ZAP//"}, "tv_leak_xdg": {"filename": "demo_traveling_valve_leak.xdg", "type": "b64", "data": "WERJQUcNChoTAE1ham9yICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICBTVDEgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgRGVtbyBVc2VyICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIDAyLU9jdC0wNiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAAyL5F3OuWRTMRBUEAAMBBAACoQQMAMTA4NldSLkRBVCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICATADEwLTAyLTIwMDAgMTA6NDg6MzEAAAAAAAAAAAAAAACqQgEAAADAPwAAvkKLbIc/MzP7QT81hj8AAAA/AAA4QFg5HED//wBAtkUAAFJDAAAoQgMAAxAAAGA/AGAkRQAAyEEAAPVDRDMOQFCy6Esj8Bk/RCAoQVBJKSAgICAgICAgICAgICAAJPRHAxAAAEA/ANBPRQAAyEEAAPVDhPLQP1Cy6EvWMeI+RCAoQVBJKSAgICAgICAgICAgICAAJPRHASAAALA/AAAWQwAAyEEAAPVD77KhQFCy6Ev9EL4/QyAoQVBJLCBTaW5rZXIgQmFyKSAAyK9HZmZmP0NBQTc3ICAgICD//0FtZXJpY2FuICgxMDAiLT4xNjgiIHN0cm9rZSkgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgQy0yMjgtMjEzLTEwMCAgICAgICAgICAgICAgICAgICAgICAgICAgIAEAAAD//wIAAwAAABBCAQD4QQAA0EEAgAdCAAAAAAAAyEIAAKpCAACMQgAApEIAAAAAZ/qpQgEA+EEAANxCAMCmQgBAtEJm5gZDAADHQgAAAADNzMy0AAAAAAAAAAAAAAAAzczMtAAAAsMAAAAAAABVQwAAZEMAAMhCABL3RygAV0lUSCBLLTc2IE9SIEtMLTc2IENSQU5LUyAgICAgICAgICAgICAgIArXIz0BAAAAAQAAAAAAAAAAAOc+8UgAAFsAAAAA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"}, "full_pump_rdg": {"filename": "demo_full_pump.rdg", "type": "b64", "data": "WERJQUcNChoTAE1ham9yIDEgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICBCMiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgRGVtbyBVc2VyICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIDEwLUZlYi0yMDA2ICAgICAgICAgICAgICAgICAgICAgICAgICAgICAAZC9GyT+8RahT5EAAAMBBZmbMQgMAQkxUTjI5ODEuRFlOICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICASADIvMTAvOTggOToxNzozNyBBTQAAAAAAAAAAAAAAABFDAQAAAKA/AACSQlyPgj8AACBCh6d3PwAAAD8AADhAWDkcQP//AGQvRgAANEIAADRCBAAEEAAAgD8AUBFFAADIQQAA9UMguzlAULLoS9sPST9FbGVjdHJhICAgICAgICAgICAgIAAAAAAEEAAAYD8AYDhFAADIQQAA9UNEMw5AULLoSyPwGT9FbGVjdHJhICAgICAgICAgICAgIAAAAAAEEAAAQD8AILJFAADIQQAA9UOE8tA/ULLoS9Yx4j5FbGVjdHJhICAgICAgICAgICAgIAAAAAAEIAAAwD8AAHpDAADIQQAA9UNkb8BAULLoS9Yx4j9GbGV4YmFyIEsgICAgICAgICAgIAAEpkdmZmY/TUw3OSAgICAgIP//THVma2luIE1hcmsgSUkgICAgICAgICAgICAgICAgICAgICAgICAgIE0tNjQwRC0zNjUtMTY4ICAgICAgICAgICAgICAgICAgICAgICAgICBNLTY0MC0zNjUtMTY4ICAgICAgICAgICAgICAgICAgICAgICAgICAgBQD/////AgADAINAfkKDQGJCg0BGQs3MzDIAAAAAAAAoQwAAFUMAAAJDAAAAAAAAAABlaxVDg0BiQgAAp0MAAIdDIZBKQ3F9iEMAgEFDAADoQo/C9EIAAFxCAAAAAAAAAADNzMy0AEioxR/JqT4AgLZDAAAgRAAAKEOcPRxKKAAgICAgICAgICAgICAgICAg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"}};

  function loadDemoCase(key = 'fluid_pound_xdg') {
    const entry = DEMO_BUNDLES[key] || DEMO_BUNDLES.fluid_pound_xdg;
    const payload = entry.type === 'b64' ? base64ToArrayBuffer(entry.data) : entry.data;
    return parseDynoFile(payload, entry.filename);
  }

  const api = {
    ROD_GRADES,
    getRodSpec,
    createDefaultCase,
    normalizeSurfaceCard,
    parseThetaDyn,
    parseNablaDat,
    parseDeltaXTfr,
    parseDynostarDns,
    parseThetaXml,
    parseXdgOrRdg,
    parseCsvCard,
    parseDynoFile,
    loadDemoCase,
    DEMO_KEYS: Object.keys(DEMO_BUNDLES)
  };

  XDiag.Parsers = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
