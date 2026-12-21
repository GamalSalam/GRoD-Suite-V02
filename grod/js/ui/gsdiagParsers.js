(function (GRoD) {
  "use strict";
  /**
   * Theta XDIAG Field Dynamometer & Project File Parsers + CSV Output Exporter
   * Supports: .DYN, .DAT (Nabla/Lufkin), .TFR (Delta-X), .DNS (Dynostar binary),
   * .DYNX, .XDDX/.RSTX (Theta XML), .XDG/.RDG (Theta binary), .IMP (INI),
   * .CBL/.CBLX/.XBLX/thetaclp_master.xml (Counterbalance), and xdiag-output1.csv.
   */

  function sanitizeNumber(s) {
    if (typeof s === 'number') return Number.isFinite(s) ? s : NaN;
    let t = String(s ?? '').trim();
    if (!t || /^null$/i.test(t) || /^nan$/i.test(t)) return NaN;
    // Normalize European commas ("12,34" -> "12.34") and leading decimals (".5" -> "0.5")
    if (t.includes(',') && !t.includes('.')) t = t.replace(',', '.');
    else if (t.includes(',') && t.includes('.')) t = t.replace(/,/g, '');
    if (t.startsWith('.')) t = '0' + t;
    else if (t.startsWith('-.')) t = '-0.' + t.slice(2);
    const v = parseFloat(t);
    return Number.isFinite(v) ? v : NaN;
  }

  function normalizeSurfaceCard(points, runtime = 0) {
    if (!Array.isArray(points) || points.length < 4) {
      throw new Error('Surface card requires at least 4 (Position, Load) points.');
    }
    let minPos = Infinity, maxPos = -Infinity, minLoad = Infinity, maxLoad = -Infinity;
    for (const p of points) {
      if (!p || !Number.isFinite(p.pos) || !Number.isFinite(p.load)) continue;
      if (p.pos < minPos) minPos = p.pos;
      if (p.pos > maxPos) maxPos = p.pos;
      if (p.load < minLoad) minLoad = p.load;
      if (p.load > maxLoad) maxLoad = p.load;
    }
    if (!Number.isFinite(minPos) || maxPos <= minPos || maxLoad <= minLoad) {
      throw new Error('Degenerate surface card (constant position or load).');
    }
    const clean = points.filter((p) => p && Number.isFinite(p.pos) && Number.isFinite(p.load));
    const shifted = Math.abs(minPos) > 1e-6 ? clean.map((p) => ({ pos: p.pos - minPos, load: p.load })) : clean;
    const rtNum = Number.isFinite(runtime) ? runtime : 0;
    const rtFrac = rtNum < 0 ? 0 : rtNum > 100 ? 1 : rtNum > 1 ? rtNum / 100 : rtNum;
    return {
      pts: shifted,
      stroke: maxPos - minPos,
      runtimeFraction: rtFrac,
      minLoad,
      maxLoad,
    };
  }

  function asciiDecode(bytes, start, len) {
    let out = '';
    const end = Math.min(bytes.length, start + len);
    for (let i = start; i < end; i++) {
      const c = bytes[i];
      if (c === 0) break;
      out += String.fromCharCode(c);
    }
    return out;
  }

  function makeBinaryReader(arrayBuffer) {
    const u8 = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let pos = 0;
    const remaining = () => u8.byteLength - pos;
    const ensure = (n) => {
      if (pos + n > u8.byteLength) throw new Error(`Unexpected EOF at byte ${pos} (needed ${n})`);
    };
    return {
      get pos() { return pos; },
      set pos(v) { pos = v; },
      remaining,
      skip(n) { pos = Math.min(u8.byteLength, pos + n); },
      u8(n) { ensure(n); const s = u8.subarray(pos, pos + n); pos += n; return s; },
      i16() { ensure(2); const v = dv.getInt16(pos, true); pos += 2; return v; },
      i32() { ensure(4); const v = dv.getInt32(pos, true); pos += 4; return v; },
      i64Raw() { ensure(8); const lo = dv.getUint32(pos, true); const hi = dv.getUint32(pos + 4, true); pos += 8; return [lo, hi]; },
      f32() { ensure(4); const v = dv.getFloat32(pos, true); pos += 4; return v; },
      f64() { ensure(8); const v = dv.getFloat64(pos, true); pos += 8; return v; },
      fixedStr(n) {
        ensure(n);
        const s = asciiDecode(u8, pos, n).trimEnd();
        pos += n;
        return s;
      },
      varStr() {
        ensure(2);
        const len = dv.getInt16(pos, true);
        pos += 2;
        if (len <= 0) return '';
        const safeLen = Math.min(len, remaining());
        const s = asciiDecode(u8, pos, safeLen);
        pos += safeLen;
        return s;
      },
    };
  }

  // Convert ArrayBuffer or String to text safely
  function bufferToText(input) {
    if (typeof input === 'string') return input;
    if (input instanceof ArrayBuffer || ArrayBuffer.isView(input)) {
      const u8 = input instanceof Uint8Array ? input : new Uint8Array(input.buffer || input, input.byteOffset || 0, input.byteLength);
      if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8', { fatal: false }).decode(u8);
      return asciiDecode(u8, 0, u8.length);
    }
    return String(input || '');
  }

  function hasMagic(buf, magicBytes) {
    if (!(buf instanceof ArrayBuffer || ArrayBuffer.isView(buf))) return false;
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength);
    if (u8.length < magicBytes.length) return false;
    for (let i = 0; i < magicBytes.length; i++) {
      if (u8[i] !== magicBytes[i]) return false;
    }
    return true;
  }

  /* ==========================================================================
   * 1. Theta ASCII (.DYN)
   * ========================================================================== */
  function parseThetaDyn(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim());
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    const n = parseInt(lines[0], 10);
    if (!Number.isInteger(n) || n < 8 || n > 5000 || lines.length <= n) return null;

    let idx = 1;
    const raw = [];
    for (let i = 0; i < n && idx < lines.length; i++, idx++) {
      const line = lines[idx];
      const parts = line.includes(',') ? line.split(',') : line.split(/\s+/);
      if (parts.length < 2) return null;
      const p = sanitizeNumber(parts[0]);
      const ld = sanitizeNumber(parts[1]);
      if (!Number.isFinite(p) || !Number.isFinite(ld)) return null;
      raw.push({ pos: p, load: ld });
    }
    if (raw.length < 8) return null;

    let cbeFlag = 0, cbEffect = 0, cbePos = 0, spm = null, stroke = null, tvLoad = 0, svLoad = 0, dynoDate = null, rtRaw = 0;
    if (idx < lines.length) {
      const cf = parseInt(lines[idx], 10);
      if (Number.isInteger(cf)) {
        cbeFlag = cf;
        idx++;
        if (cbeFlag !== 0 && idx + 1 < lines.length) {
          cbEffect = sanitizeNumber(lines[idx++]) || 0;
          cbePos = sanitizeNumber(lines[idx++]) || 0;
        }
      }
      if (idx < lines.length) {
        const vSpm = sanitizeNumber(lines[idx++]);
        if (Number.isFinite(vSpm) && vSpm > 0.2 && vSpm < 80) spm = vSpm;
      }
      if (idx < lines.length) {
        const vStrk = sanitizeNumber(lines[idx++]);
        if (Number.isFinite(vStrk) && vStrk > 0) stroke = vStrk;
      }
      if (idx < lines.length) tvLoad = sanitizeNumber(lines[idx++]) || 0;
      if (idx < lines.length) svLoad = sanitizeNumber(lines[idx++]) || 0;
      if (idx < lines.length) {
        const hasDate = parseInt(lines[idx++], 10) > 0;
        if (hasDate && idx < lines.length) dynoDate = lines[idx++];
      }
      if (idx < lines.length && !/^null$/i.test(lines[idx])) {
        const rt = sanitizeNumber(lines[idx]);
        if (Number.isFinite(rt)) rtRaw = rt;
      }
    }
    const norm = normalizeSurfaceCard(raw, rtRaw);
    return {
      format: 'dyn',
      pts: norm.pts,
      stroke: stroke || norm.stroke,
      spm,
      runtimeFraction: norm.runtimeFraction,
      cbeFlag,
      cbeUpstroke: cbeFlag === 1,
      cbEffect,
      cbePos,
      tvLoad,
      svLoad,
      dynoDate,
    };
  }

  /* ==========================================================================
   * 2. Nabla / Lufkin Automation (.DAT)
   * ========================================================================== */
  function parseNablaDat(text) {
    const rawLines = String(text || '').split(/\r?\n/).map((l) => l.trim());
    // Exact XDIAG.exe LoadNablaDynaFile layout (Lufkin Automation / Nabla):
    // 0..2 Headers (Collector, WellName, Comment), 3 Date, 4 Time, 5 Stroke, 6 LoadMult, 7 LoadZero,
    // 8 CyclePeriod_sec (or swapped N), 9 N (or swapped CyclePeriod_sec), 10.. Loads, 10+N.. Positions, Trailer
    const tryLayout = (idxN, idxPeriod) => {
      if (rawLines.length < 25) return null;
      const rawN = sanitizeNumber(rawLines[idxN]);
      const nSteps = Math.round(rawN);
      const cyclePeriod = sanitizeNumber(rawLines[idxPeriod]);
      const measStroke = sanitizeNumber(rawLines[5]);
      const loadMult = sanitizeNumber(rawLines[6]);
      const loadZero = sanitizeNumber(rawLines[7]);
      if (
        !Number.isInteger(rawN) || nSteps < 8 || nSteps > 5000 ||
        !Number.isFinite(measStroke) || measStroke <= 2 ||
        !Number.isFinite(loadMult) || !Number.isFinite(loadZero) ||
        rawLines.length < 10 + 2 * nSteps
      ) {
        return null;
      }
      const rawLoads = [];
      const rawPos = [];
      for (let i = 0; i < nSteps; i++) {
        const v = sanitizeNumber(rawLines[10 + i]);
        if (!Number.isFinite(v)) return null;
        rawLoads.push(v);
      }
      for (let i = 0; i < nSteps; i++) {
        const v = sanitizeNumber(rawLines[10 + nSteps + i]);
        if (!Number.isFinite(v)) return null;
        rawPos.push(v);
      }
      let tIdx = 10 + 2 * nSteps;
      while (tIdx < rawLines.length && rawLines[tIdx] === '') tIdx++;
      const readT = () => (tIdx < rawLines.length ? sanitizeNumber(rawLines[tIdx++]) : 0);
      const v20 = readT(), v21 = readT(), v22 = readT(), v23 = readT(), v24 = readT();
      const v25 = readT(), v26 = readT(), v27 = readT();
      const pMaxFile = (Number.isFinite(v21) && v21 !== 0) ? v21 : Math.max(...rawPos);
      const pMinFile = (Number.isFinite(v22) && v21 !== 0) ? v22 : Math.min(...rawPos);
      const span = Math.max(1e-9, Math.abs(pMinFile - pMaxFile));
      const pts = rawLoads.map((rl, i) => ({
        pos: Math.abs(((pMinFile - rawPos[i]) / span) * measStroke),
        load: (rl - loadZero) * loadMult,
      }));
      const norm = normalizeSurfaceCard(pts, Number.isFinite(v27) ? v27 : 0);
      const spm = (Number.isFinite(cyclePeriod) && cyclePeriod > 0.5) ? (60.0 / cyclePeriod) : null;
      const hasCbe = Number.isFinite(v20) && v20 !== 0 && Number.isFinite(v23) && v23 !== 0 && Number.isFinite(v24) && v24 !== 0;
      const collector = rawLines[0] || '';
      const wellName = rawLines[1] || '';
      const dynoDate = `${rawLines[3] || ''} ${rawLines[4] || ''}`.trim() || null;
      return {
        format: 'dat',
        pts: norm.pts,
        pointCount: nSteps,
        stroke: measStroke,
        spm,
        cyclePeriodSec: Number.isFinite(cyclePeriod) && cyclePeriod > 0 ? cyclePeriod : null,
        collector,
        wellName,
        dynoDate,
        runtimeFraction: norm.runtimeFraction,
        cbeFlag: hasCbe ? (v20 === 1 ? 1 : 2) : 0,
        cbeUpstroke: v20 === 1,
        cbEffect: hasCbe ? v24 : 0,
        cbePos: hasCbe ? Math.abs((pMinFile - v23) / span) : 0,
        tvLoad: Number.isFinite(v25) ? v25 : 0,
        svLoad: Number.isFinite(v26) ? v26 : 0,
      };
    };
    const exactMatch = tryLayout(9, 8) || tryLayout(8, 9);
    if (exactMatch) return exactMatch;

    // Legacy / generic single-column DAT fallback (spm, N, N loads, N positions)
    for (let i = 0; i < Math.min(rawLines.length, 30); i++) {
      const nVal = Number(rawLines[i]);
      if (!Number.isInteger(nVal) || nVal < 16 || nVal > 2000) continue;
      const tail = [];
      for (let j = i + 1; j < rawLines.length && tail.length < 2 * nVal; j++) {
        if (!rawLines[j]) continue;
        const v = sanitizeNumber(rawLines[j]);
        if (Number.isFinite(v) && !rawLines[j].includes(' ')) tail.push(v);
        else break;
      }
      if (tail.length === 2 * nVal) {
        const loads = tail.slice(0, nVal);
        const positions = tail.slice(nVal, 2 * nVal);
        const minLoad = Math.min(...loads), minPos = Math.min(...positions), maxPos = Math.max(...positions);
        if (minPos <= 5 && maxPos > minPos && (minLoad > maxPos * 2 || minPos < minLoad * 0.1)) {
          const spmCand = i >= 1 ? sanitizeNumber(rawLines[i - 1]) : NaN;
          const norm = normalizeSurfaceCard(positions.map((pos, idx) => ({ pos, load: loads[idx] })), 0);
          return {
            format: 'dat',
            pts: norm.pts,
            stroke: norm.stroke,
            spm: Number.isFinite(spmCand) && spmCand > 0.2 && spmCand < 80 ? spmCand : null,
          };
        }
      }
    }
    return null;
  }

  /* ==========================================================================
   * 3. Delta-X Text (.TFR)
   * ========================================================================== */
  function parseDeltaXTfr(text) {
    const tokens = String(text || '')
      .split(/[\r\n,]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0);
    if (tokens.length < 20) return null;
    const spm = sanitizeNumber(tokens[1]);
    const n = parseInt(tokens[2], 10);
    const loadScale = sanitizeNumber(tokens[3]);
    const loadOffset = sanitizeNumber(tokens[4]);
    const cbeAbsent = parseInt(tokens[5], 10);
    if (!Number.isInteger(n) || n < 8 || n > 5000 || !Number.isFinite(loadScale) || !Number.isFinite(loadOffset)) {
      return null;
    }
    let idx = 6;
    let cbeFlag = 0, cbePosRaw = 0, cbEffect = 0;
    if (cbeAbsent !== 1 && idx + 2 < tokens.length) {
      const upFlag = sanitizeNumber(tokens[idx++]);
      cbePosRaw = sanitizeNumber(tokens[idx++]) || 0;
      cbEffect = sanitizeNumber(tokens[idx++]) || 0;
      cbeFlag = upFlag === 1 ? 1 : 2;
    }
    if (tokens.length < idx + 2 * n) return null;
    const rawPts = [];
    let minPos = Infinity, maxPos = -Infinity;
    for (let i = 0; i < n; i++) {
      const p = sanitizeNumber(tokens[idx++]);
      const ld = sanitizeNumber(tokens[idx++]);
      if (!Number.isFinite(p) || !Number.isFinite(ld)) return null;
      if (p < minPos) minPos = p;
      if (p > maxPos) maxPos = p;
      rawPts.push({ pos: p, load: (ld - loadOffset) * loadScale });
    }
    const stroke = Math.max(1e-6, maxPos - minPos);
    const norm = normalizeSurfaceCard(rawPts, 0);
    return {
      format: 'tfr',
      pts: norm.pts,
      stroke,
      spm: Number.isFinite(spm) && spm > 0.2 && spm < 80 ? spm : null,
      cbeFlag,
      cbeUpstroke: cbeFlag === 1,
      cbEffect,
      cbePos: cbeFlag !== 0 ? Math.abs(cbePosRaw - minPos) / stroke : 0,
    };
  }

  /* ==========================================================================
   * 4. Dynostar Binary (.DNS)
   * ========================================================================== */
  const DYNOSTAR_MAGIC = [0x44, 0x59, 0x4E, 0x4F, 0x53, 0x54, 0x41, 0x52, 0x0D, 0x0A, 0x20]; // "DYNOSTAR\r\n "

  function parseDynostarDns(arrayBuffer) {
    if (!hasMagic(arrayBuffer, DYNOSTAR_MAGIC)) return null;
    const r = makeBinaryReader(arrayBuffer);
    r.skip(DYNOSTAR_MAGIC.length);
    const version = r.i16();
    r.varStr();
    r.varStr();
    const currCbeDate = r.i64Raw();
    const currCbePos = r.f32();
    const currCbeLoad = r.f32();
    const currCbeUp = r.i16();
    const mnSessions = r.i16();

    const isNonZeroTime = (pair) => (pair[0] !== 0 || pair[1] !== 0);
    const sessions = [];
    let chosenCard = null;
    let tvCheck = null, svCheck = null;

    for (let s = 0; s < mnSessions && r.remaining() >= 4; s++) {
      const sentinel = r.i16();
      if (sentinel !== -1) break;
      r.i64Raw(); // StartDate
      const desc = r.varStr();
      const notes = r.varStr();
      r.i64Raw(); // CBE MeasDate
      const sCbePos = r.f32();
      const sCbeLoad = r.f32();
      const sCbeUp = r.i16();

      const readValveCheck = () => {
        const dt = r.i64Raw();
        if (!isNonZeroTime(dt)) return null;
        const interval = r.f32();
        const cnt = r.i16();
        const positions = [], loads = [];
        for (let i = 0; i < cnt && r.remaining() >= 4; i++) positions.push(r.f32());
        for (let i = 0; i < cnt && r.remaining() >= 4; i++) loads.push(r.f32());
        return { interval, positions, loads };
      };
      const vc1 = readValveCheck();
      const vc2 = readValveCheck();
      if (vc1 && !tvCheck) tvCheck = vc1;
      if (vc2 && !svCheck) svCheck = vc2;

      const ampDt = r.i64Raw();
      if (isNonZeroTime(ampDt) && r.remaining() >= 2) {
        const cnt = r.i16();
        r.skip(Math.max(0, cnt * 8));
      }

      const traceDt = r.i64Raw();
      let traceCard = null;
      if (isNonZeroTime(traceDt) && r.remaining() >= 10) {
        const calcSpm = r.f32(), calcStroke = r.f32(), cnt = r.i16();
        const pos = [], ld = [];
        for (let i = 0; i < cnt && r.remaining() >= 4; i++) pos.push(r.f32());
        for (let i = 0; i < cnt && r.remaining() >= 4; i++) ld.push(r.f32());
        if (cnt >= 8) traceCard = { spm: calcSpm, stroke: calcStroke, pts: pos.map((p, i) => ({ pos: p, load: ld[i] || 0 })) };
      }

      const nCards = r.remaining() >= 2 ? r.i16() : 0;
      const cards = [];
      for (let c = 0; c < nCards && r.remaining() >= 18; c++) {
        r.i64Raw(); // MeasDate
        const calcSpm = r.f32();
        const calcStroke = r.f32();
        const clampOn = version >= 2 && r.remaining() >= 2 ? r.i16() : 0;
        const nPts = r.remaining() >= 2 ? r.i16() : 0;
        if (nPts > 0 && r.remaining() >= nPts * 8) {
          const pArr = [], lArr = [];
          for (let i = 0; i < nPts; i++) pArr.push(r.f32());
          for (let i = 0; i < nPts; i++) lArr.push(r.f32());
          const card = { spm: calcSpm, stroke: calcStroke, clampOn, pts: pArr.map((p, i) => ({ pos: p, load: lArr[i] })) };
          cards.push(card);
          if (nPts >= 8) chosenCard = card;
        }
      }
      if (!chosenCard && traceCard) chosenCard = traceCard;
      sessions.push({ desc, notes, cbePos: sCbePos, cbeLoad: sCbeLoad, cbeUp: sCbeUp, cardsCount: cards.length });
    }

    if (!chosenCard) throw new Error('Dynostar .DNS file contains no valid surface dynamometer card.');
    const norm = normalizeSurfaceCard(chosenCard.pts, 0);
    return {
      format: 'dns',
      pts: norm.pts,
      stroke: chosenCard.stroke || norm.stroke,
      spm: Number.isFinite(chosenCard.spm) && chosenCard.spm > 0.2 ? chosenCard.spm : null,
      cbeFlag: currCbeLoad > 0 ? (currCbeUp === 1 ? 1 : 2) : 0,
      cbEffect: currCbeLoad || 0,
      cbePos: currCbePos || 0,
      tvLoad: tvCheck?.loads?.[tvCheck.loads.length - 1] || 0,
      svLoad: svCheck?.loads?.[svCheck.loads.length - 1] || 0,
      sessions,
    };
  }

  /* ==========================================================================
   * 5. XML Card Parsers: .DYNX & .XDDX/.RSTX Card Extraction
   * ========================================================================== */
  function extractXmlScalar(xmlText, tagName) {
    const re = new RegExp(`<(?:r:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:r:)?${tagName}>`, 'i');
    const m = re.exec(xmlText);
    return m && !m[1].includes('xsi:nil') ? m[1].trim() : '';
  }

  function extractXmlCardPoints(xmlText, containerTag, pointTag) {
    const blkRe = new RegExp(`<(?:r:)?${containerTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:r:)?${containerTag}>`, 'i');
    const blk = blkRe.exec(xmlText);
    if (!blk) return [];
    const pts = [];
    const ptRe = new RegExp(`<(?:r:)?${pointTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:r:)?${pointTag}>`, 'gi');
    let m;
    while ((m = ptRe.exec(blk[1])) !== null) {
      const ld = sanitizeNumber(extractXmlScalar(m[1], 'surface-load'));
      const ps = sanitizeNumber(extractXmlScalar(m[1], 'surface-position'));
      if (Number.isFinite(ld) && Number.isFinite(ps)) pts.push({ pos: ps, load: ld });
    }
    return pts;
  }

  function parseThetaDynx(xmlText) {
    if (!/<(?:r:)?dyn\b/i.test(xmlText)) return null;
    const raw = extractXmlCardPoints(xmlText, 'dynamometer-card', 'dynamometer-card-point');
    if (raw.length < 8) return null;
    const spm = sanitizeNumber(extractXmlScalar(xmlText, 'measured-spm') || extractXmlScalar(xmlText, 'spm'));
    const stroke = sanitizeNumber(extractXmlScalar(xmlText, 'measured-stroke'));
    const cbeStroke = sanitizeNumber(extractXmlScalar(xmlText, 'cbe-stroke'));
    const cbEffect = sanitizeNumber(extractXmlScalar(xmlText, 'cbe-effect')) || 0;
    const cbePos = sanitizeNumber(extractXmlScalar(xmlText, 'cbe-pos')) || 0;
    const tvLoad = sanitizeNumber(extractXmlScalar(xmlText, 'tv-load')) || 0;
    const svLoad = sanitizeNumber(extractXmlScalar(xmlText, 'sv-load')) || 0;
    const dynoDate = extractXmlScalar(xmlText, 'dyno-date') || extractXmlScalar(xmlText, 'date-entered') || null;
    const norm = normalizeSurfaceCard(raw, 0);
    return {
      format: 'dynx',
      pts: norm.pts,
      stroke: Number.isFinite(stroke) && stroke > 0 ? stroke : norm.stroke,
      spm: Number.isFinite(spm) && spm > 0.2 ? spm : null,
      cbeFlag: cbEffect > 0 ? (cbeStroke === 1 ? 1 : 2) : 0,
      cbEffect,
      cbePos,
      tvLoad,
      svLoad,
      dynoDate,
    };
  }

  function parseXdiagCsvOutput(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 10 || !/number of upstroke points/i.test(lines[0])) return null;
    const pts = [];
    for (let i = 2; i < lines.length; i++) {
      const cols = lines[i].split(',');
      if (cols.length < 4) continue;
      const ld = sanitizeNumber(cols[1]);
      const pos = sanitizeNumber(cols[3]);
      if (Number.isFinite(ld) && Number.isFinite(pos)) pts.push({ pos, load: ld });
    }
    if (pts.length < 8) return null;
    const norm = normalizeSurfaceCard(pts, 0);
    return { format: 'csv', pts: norm.pts, stroke: norm.stroke, spm: null };
  }

  /* ==========================================================================
   * 6. Theta Binary Project Files (.XDG / .RDG) (XDIAG Spec §7)
   * ========================================================================== */
  const XDG_MAGIC = [0x58, 0x44, 0x49, 0x41, 0x47, 0x0D, 0x0A, 0x1A]; // "XDIAG\r\n\x1a"

  function mapXdiagTubingKey(odIn) {
    // SROD TUBING_SIZE_KEY: 1=2-1/16, 2=2-3/8, 3=2-7/8, 4=3-1/2, 5=4, 6=4-1/2, 7=5, 8=5-1/2, 9=1.9
    if (GRoD.tubingKeyFromOD) return GRoD.tubingKeyFromOD(odIn);
    if (odIn >= 5.25) return 8;
    if (odIn >= 4.75) return 7;
    if (odIn >= 4.2) return 6;
    if (odIn >= 3.3) return 4;
    if (odIn <= 2.0) return 9;
    if (odIn <= 2.15) return 1;
    if (odIn <= 2.45) return 2;
    return 3; // 2.875"
  }

  function mapXdiagUnitType(xdiagUt) {
    // XDIAG: 1 Conv, 2 Enhanced/Mark II, 5/6 Air/Low? Actually XDIAG §4.1/4.2: 6=AirBal, 7=Rotaflex, 8=Beam, 9=LowProf, 10/12=Hyd
    if (xdiagUt === 6) return 3;
    if (xdiagUt === 7 || xdiagUt === 10 || xdiagUt === 12) return 6;
    if (xdiagUt === 8) return 4;
    if (xdiagUt === 5) return 2;
    return 1;
  }

  function parseXdgOrRdg(arrayBuffer, filename = '') {
    if (!hasMagic(arrayBuffer, XDG_MAGIC)) return null;
    const isRdg = /\.rdg$/i.test(filename);
    const r = makeBinaryReader(arrayBuffer);
    r.skip(XDG_MAGIC.length);
    const ver = r.i16();
    const company = r.fixedStr(40);
    const wellName = r.fixedStr(40);
    const analyst = r.fixedStr(40);
    const userDate = r.fixedStr(40);
    const pumpDepth = r.f32();
    const fluidLevel = r.f32();
    const spm = r.f32();
    const runtimeHours = r.f32();
    const grossProduction = r.f32();
    const dynaSource = r.i16();
    const dynaFile = r.fixedStr(128);
    const dynoDate = r.varStr();

    r.i16(); r.varStr(); r.i16(); r.f32(); // Leutert fields
    const measStroke = r.f32();
    r.i16(); // PumpType
    const plungerSize = r.f32();
    const waterCut = r.f32();
    const waterSG = r.f32();
    const oilAPI = r.f32();
    const fluidSG = r.f32();
    const friction = r.f32();
    const tubingOD = r.f32();
    r.f32(); // TubingID
    const tubingAnchored = r.i16();
    const tubingAnchorDepth = r.f32();
    const tubingPressure = r.f32();
    const casingPressure = r.f32();

    const numRods = Math.max(0, Math.min(20, r.i16()));
    const tapers = [];
    for (let i = 0; i < numRods; i++) {
      const gradeIdRaw = ver >= 26 ? r.i32() : r.i16();
      const diam = r.f32();
      const length = r.f32();
      r.f32(); // SuckerRodLength
      r.f32(); // RodDensity
      const wpf = r.f32();
      const Epsi = r.f32();
      r.f32(); // Area
      const rodTypeStr = r.fixedStr(20);
      const mts = r.f32();
      const modMpsi = Epsi > 1e5 ? Epsi / 1e6 : (Epsi > 1 ? Epsi : 30.5);
      let gid = GRoD.findRodGrade ? GRoD.findRodGrade(gradeIdRaw)?.id : gradeIdRaw;
      if (!gid || (GRoD.findRodGrade && GRoD.findRodGrade(gid)?.name === 'API K' && /d|97|fiber|flex/i.test(rodTypeStr))) {
        const hit = (GRoD.ROD_GRADES || []).find((g) => g.name.toLowerCase() === rodTypeStr.toLowerCase());
        if (hit) gid = hit.id;
      }
      if (diam > 0 && length > 0) {
        tapers.push({
          diameter: diam,
          length,
          modulus: modMpsi,
          mts: mts || 115000,
          weightPerFt: wpf || (GRoD.defaultWeightPerFt ? GRoD.defaultWeightPerFt(diam, modMpsi > 15, gid) : 0),
          rodTypeId: gid || 3,
          guideType: 'N - NO',
          guideWeight: 0,
          autoLength: false,
        });
      }
    }

    const serviceFactor = r.f32() || 0.9;
    const unitID = r.fixedStr(10) || 'C228-173-100';
    r.i16(); // IDEntered

    // PUDataRec
    const puManuf = r.fixedStr(40);
    const puName = r.fixedStr(40);
    const puApi = r.fixedStr(40);
    const puUnitType = r.i16();
    r.i16(); // RequiredRotation
    const crankRot = r.i16();
    const crankHoleIdx = r.i16();
    r.i16(); // CrankHoles count
    for (let i = 0; i < 5; i++) r.f32(); // CrankRadii[0..4]
    const strokes = [];
    for (let i = 0; i < 5; i++) strokes.push(r.f32());
    const kinStroke = r.f32();
    const R = r.f32(), A = r.f32(), C = r.f32(), I = r.f32(), K = r.f32(), P = r.f32();
    const M = r.f32(), S = r.f32(), V0 = r.f32(), drumRatio = r.f32(), sprockR = r.f32(), sprockD = r.f32();
    const unbalance = r.f32(), crankOffset = r.f32(), structRating = r.f32(), gearboxRating = r.f32(), maxStroke = r.f32(), artInertia = r.f32();
    r.varStr(); // OtherInfo

    const elecCostDollars = r.f32();
    r.i16(); // PowerMeterType
    r.i16(); // CalcMotorSize
    if (ver < 8 && r.remaining() >= 14) { r.f32(); r.f32(); r.f32(); r.varStr(); }

    const cbDataType = r.i16();
    r.f32(); // CBEffect
    r.f32(); // CBAngle
    const cbMoment = r.f32();
    if (r.remaining() >= 2) r.varStr(); // CBDataFile

    const readPairCard = () => {
      if (r.remaining() < 2) return [];
      const n = r.i16();
      if (n <= 0 || n > 5000 || r.remaining() < n * 8) return [];
      const arr = [];
      for (let i = 0; i < n; i++) {
        const px = r.f32(), py = r.f32();
        if (Number.isFinite(px) && Number.isFinite(py)) arr.push({ pos: px, load: py });
      }
      return arr;
    };

    const measCard = readPairCard();
    let corrCard = [];
    if (r.remaining() >= 4) {
      r.i16(); r.i16();
      const skipF = ver >= 18 ? 13 : (ver >= 13 ? 16 : 14);
      if (r.remaining() >= skipF * 4) r.skip(skipF * 4);
      if (ver >= 18 && r.remaining() >= 4) {
        r.i16();
        const n2 = r.i16();
        if (n2 > 0 && n2 <= 5000 && r.remaining() >= n2 * 8) {
          for (let i = 0; i < n2; i++) {
            const px = r.f32(), py = r.f32();
            if (Number.isFinite(px) && Number.isFinite(py)) corrCard.push({ pos: px, load: py });
          }
        }
      }
    }

    let pip = 100;
    if (ver >= 3 && r.remaining() >= 6) {
      r.i16(); // giFluidLevelSource
      const pipRaw = r.f32();
      if (Number.isFinite(pipRaw) && pipRaw >= 0 && pipRaw < 10000) pip = pipRaw;
    }

    const activeCardRaw = corrCard.length >= 8 ? corrCard : measCard;
    let normCard = null;
    if (activeCardRaw.length >= 8) {
      try { normCard = normalizeSurfaceCard(activeCardRaw, runtimeHours / 24); } catch (_) {}
    }

    const mappedUnit = (GRoD.findUnitById && unitID) ? GRoD.findUnitById(unitID) : null;
    const strokeIn = (Number.isFinite(measStroke) && measStroke > 5) ? measStroke : (kinStroke || maxStroke || 100);
    const customGeom = (A > 10 && C > 10 && K > 10 && R > 2) ? {
      id: unitID || puApi || 'XDG_UNIT',
      name: puApi || puName || `${puManuf} ${unitID}`.trim(),
      unitType: mapXdiagUnitType(puUnitType),
      A, C, I, K, P, R,
      S: unbalance || 0,
      M: M || 0,
      phaseAngleDeg: crankOffset || 0,
      structureRating: structRating > 0 ? structRating * 100 : (mappedUnit?.structureRating || 25600),
      reducerRating: gearboxRating > 0 ? gearboxRating : (mappedUnit?.reducerRating || 320),
      artInertia: artInertia || 0,
      stroke: strokeIn,
    } : null;

    const dampEst = Math.max(0.05, Math.min(0.6, (friction || 1.0) / 10));
    const caseData = {
      meta: {
        wellName: wellName || 'Imported XDG Well',
        caseName: isRdg ? 'RDG IMPORT' : 'XDG IMPORT',
        company,
        analyst,
        date: userDate || dynoDate || new Date().toLocaleDateString(),
        comments: `Imported ${isRdg ? '.RDG' : '.XDG'} v${ver} (${dynaFile || 'card'}; gross=${Math.round(grossProduction || 0)} BPD)`,
      },
      well: {
        pumpDepth: pumpDepth || 5000,
        perfTop: pumpDepth || 5000,
        perfBottom: pumpDepth || 5000,
        tubingSizeKey: mapXdiagTubingKey(tubingOD || 2.875),
        tubingAnchorDepth: tubingAnchored !== 0 ? (tubingAnchorDepth || pumpDepth) : 0,
        tubingPressure: tubingPressure || 50,
        casingPressure: casingPressure || 0,
        tubingGradient: (fluidSG > 0.2 ? fluidSG : 0.95) * 0.433,
        pumpIntakePressure: pip,
        trueFluidDepth: fluidLevel > 0 ? fluidLevel : (pumpDepth * 0.8),
        waterCut: waterCut || 0,
        oilGravityAPI: oilAPI > 5 ? oilAPI : 35,
        waterSG: waterSG > 0.8 ? waterSG : 1.02,
        wellDeviationType: 0,
      },
      pump: {
        diameter: plungerSize > 0.5 ? plungerSize : 1.75,
        spm: spm > 0.2 ? spm : 8,
        pumpEfficiencyPct: 85,
        pumpFillageOption: 1,
        incompleteFillageOption: 1,
        percentFillage: 100,
        exactFillage: 0,
        pumpFriction: 200,
        stuffingBoxFriction: 100,
        pumpLoadAdj: 0,
        pumpLoadCoeff: 5,
        buoyantWeightAdj: 0,
        bulkModulus: 290000,
        plungerLengthFt: 4,
        plungerClearanceIn: 0.003,
        gasVentingEff: 0,
        freeGasPercent: 0,
      },
      damping: {
        upstrokeDamping: dampEst,
        downstrokeDamping: dampEst,
        nondimFluidDamping: 1.5,
      },
      unit: {
        unitID: mappedUnit ? mappedUnit.id : (customGeom?.id || 'LC640-305-144'),
        crankHole: String(crankHoleIdx || 1),
        crankID: '',
        strokeOverride: strokeIn,
        rotationKey: crankRot === -1 ? -1 : 1,
        cbalOption: cbMoment > 0 ? 1 : 0,
        actualCBal: cbMoment > 0 ? cbMoment : 0,
        existingUnbalance: unbalance || 0,
        maxAirPressure: 0,
        minAirPressure: 0,
        selectHydraulic: puUnitType === 10 || puUnitType === 12,
        hydraulicStroke: puUnitType === 10 || puUnitType === 12 ? strokeIn : 0,
        hydraulicRating: 0,
        upstrokeTimePct: 50,
        downstrokeTimePct: 50,
        customGeometry: customGeom,
      },
      motor: {
        motorID: 'RM50E',
        isGasEngine: false,
        gasEngineHP: 0,
        gasEngineSpeed: 0,
        considerMotorSlip: true,
        pumpingSpeedOption: 1,
        recommendNemaD: false,
        lineFrequencyHz: 60,
        ratedVolts: 460,
        electricCostCentsPerKwh: (elecCostDollars > 0 ? elecCostDollars : 0.1) * 100,
        runtimeHours: runtimeHours > 0 && runtimeHours <= 24 ? runtimeHours : 24,
        motorSheaveDiam: 0,
        motorSheaveInertia: 0,
        reducerSheaveDiam: 0,
        reducerSheaveInertia: 0,
        nominalBeltSlipPct: 1,
      },
      rods: {
        serviceFactor,
        rodLengthSteel: 25,
        rodLengthFiberglass: 37.5,
        polishedRodDiam: 1.5,
        rodFrictionCoeff: 0.2,
        moldedGuideFrictionRatio: 1.5,
        wheeledGuideFrictionRatio: 0.5,
        maxSideLoadBase: 50,
        maxSideLoadMolded: 40,
        maxSideLoadWheeled: 200,
        moldedGuideType: 'Norris Standard Guide',
        addGuideWeight: false,
        taperDesignOption: 1,
        includeSinkerBar: tapers.some((t) => t.diameter >= 1.25),
        sinkerBarDiameter: 1.5,
        sinkerBarLength: 0,
        sinkerBarType: 'API K',
        minRodDiam: 0.75,
        maxRodDiam: 1.0,
        tapers,
      },
      flowline: { lengthFt: 0, idIn: 2, headerElevFt: 0, separatorPressure: 40, waveSpeedFtS: 4200, dampingFactor: 0.05 },
      survey: [],
      ipr: { mode: 'Vogel', reservoirDepth: pumpDepth || 5000, staticPressure: 2000, bubblePoint: 1500, testOilRate: 150, testWaterRate: 100, testPwf: 1000, gradBelowPump: 0.4 },
    };

    return {
      format: isRdg ? 'rdg' : 'xdg',
      version: ver,
      dynaSource,
      cbDataType,
      caseData,
      surfaceCard: normCard ? normCard.pts : [],
      measuredSpm: spm > 0.2 ? spm : null,
      measuredStroke: strokeIn,
    };
  }

  /* ==========================================================================
   * 7. .XDDX / .RSTX Card Extractor + .IMP INI + .CBL/.CBLX/.XBLX Counterbalance
   * ========================================================================== */
  function extractXddxSurfaceCard(xmlText) {
    if (!/<(?:r:)?(?:xdiag|rodstar)\b/i.test(xmlText)) return null;
    const xCard = extractXmlCardPoints(xmlText, 'xdiag-dynamometer-card', 'xdiag-dynamometer-card-point');
    const mCard = extractXmlCardPoints(xmlText, 'measured-dynamometer-card', 'measured-dynamometer-card-point');
    const raw = xCard.length >= 8 ? xCard : mCard;
    if (raw.length < 8) return null;
    const spm = sanitizeNumber(extractXmlScalar(xmlText, 'pumping-speed'));
    const stroke = sanitizeNumber(extractXmlScalar(xmlText, 'measured-stroke'));
    const rtHours = sanitizeNumber(extractXmlScalar(xmlText, 'runtime'));
    const norm = normalizeSurfaceCard(raw, Number.isFinite(rtHours) ? rtHours / 24 : 1);
    return {
      format: 'xddx',
      pts: norm.pts,
      stroke: Number.isFinite(stroke) && stroke > 0 ? stroke : norm.stroke,
      spm: Number.isFinite(spm) && spm > 0.2 ? spm : null,
    };
  }

  function parseImpIni(text) {
    if (!/\[(?:XDW|RDW)\s+Data\]/i.test(text)) return null;
    const kv = {};
    for (const line of String(text || '').split(/\r?\n/)) {
      const m = /^([^=;\[]+?)=(.*)$/.exec(line.trim());
      if (m) kv[m[1].trim().toLowerCase()] = m[2].trim();
    }
    const gNum = (k, def = 0) => {
      const v = sanitizeNumber(kv[k.toLowerCase()]);
      return Number.isFinite(v) ? v : def;
    };
    const gStr = (k, def = '') => kv[k.toLowerCase()] || def;
    const pumpDepth = gNum('pumpdepth', 5000);
    return {
      format: 'imp',
      caseData: {
        meta: {
          wellName: gStr('wellname', 'Imported IMP Well'),
          company: gStr('companyname', gStr('company', '')),
          analyst: gStr('username', ''),
          date: gStr('userdate', new Date().toLocaleDateString()),
          caseName: 'IMP IMPORT',
          comments: 'Imported from Theta .IMP INI file',
        },
        well: {
          pumpDepth,
          perfTop: pumpDepth,
          perfBottom: pumpDepth,
          tubingSizeKey: mapXdiagTubingKey(gNum('tubingod', 2.875)),
          tubingAnchorDepth: gNum('tubinganchored', 0) !== 0 ? gNum('tubinganchordepth', pumpDepth) : 0,
          tubingPressure: gNum('tubingpressure', 50),
          casingPressure: gNum('casingpressure', 0),
          tubingGradient: gNum('fluidspgr', 1.0) * 0.433,
          pumpIntakePressure: gNum('pumpintake', 100),
          trueFluidDepth: gNum('fluidlevel', pumpDepth * 0.8),
          waterCut: gNum('watercut', 0),
          oilGravityAPI: gNum('oilapi', 35),
          waterSG: gNum('waterspgr', 1.02),
          wellDeviationType: 0,
        },
        pump: {
          diameter: gNum('plungersize', 1.75),
          spm: gNum('spm', 8),
          pumpEfficiencyPct: 85,
          pumpFillageOption: 1,
          incompleteFillageOption: 1,
          percentFillage: 100,
          exactFillage: 0,
          pumpFriction: 200,
          stuffingBoxFriction: 100,
          pumpLoadAdj: 0,
          pumpLoadCoeff: 5,
          buoyantWeightAdj: 0,
          bulkModulus: 290000,
          plungerLengthFt: 4,
          plungerClearanceIn: 0.003,
          gasVentingEff: 0,
          freeGasPercent: 0,
        },
        damping: { upstrokeDamping: 0.1, downstrokeDamping: 0.1, nondimFluidDamping: 1.5 },
        unit: { unitID: gStr('unitid', 'LC640-305-144'), crankHole: '', crankID: '', strokeOverride: gNum('stroke', 0), rotationKey: 1, cbalOption: 0, actualCBal: 0, existingUnbalance: 0, maxAirPressure: 0, minAirPressure: 0, selectHydraulic: false, hydraulicStroke: 0, hydraulicRating: 0, upstrokeTimePct: 50, downstrokeTimePct: 50 },
        motor: { motorID: 'RM50E', isGasEngine: false, gasEngineHP: 0, gasEngineSpeed: 0, considerMotorSlip: true, pumpingSpeedOption: 1, recommendNemaD: false, lineFrequencyHz: 60, ratedVolts: 460, electricCostCentsPerKwh: gNum('electricitycost', 0.1) * 100, runtimeHours: gNum('runtime', 24) || 24, motorSheaveDiam: 0, motorSheaveInertia: 0, reducerSheaveDiam: 0, reducerSheaveInertia: 0, nominalBeltSlipPct: 1 },
        rods: { serviceFactor: gNum('servicefactor', 0.9), rodLengthSteel: 25, rodLengthFiberglass: 37.5, polishedRodDiam: 1.5, rodFrictionCoeff: 0.2, moldedGuideFrictionRatio: 1.5, wheeledGuideFrictionRatio: 0.5, maxSideLoadBase: 50, maxSideLoadMolded: 40, maxSideLoadWheeled: 200, moldedGuideType: 'Norris Standard Guide', addGuideWeight: false, taperDesignOption: 1, includeSinkerBar: false, sinkerBarDiameter: 1.25, sinkerBarLength: 0, sinkerBarType: 'API K', minRodDiam: 0.75, maxRodDiam: 1.0, tapers: [{ diameter: 0.875, length: pumpDepth, modulus: 30.5, mts: 115000, weightPerFt: 2.224, rodTypeId: 3, guideType: 'N - NO', guideWeight: 0 }] },
        flowline: { lengthFt: 0, idIn: 2, headerElevFt: 0, separatorPressure: 40, waveSpeedFtS: 4200, dampingFactor: 0.05 },
        survey: [],
        ipr: { mode: 'Vogel', reservoirDepth: pumpDepth, staticPressure: 2000, bubblePoint: 1500, testOilRate: 150, testWaterRate: 100, testPwf: 1000, gradBelowPump: 0.4 },
      },
      surfaceCard: [],
    };
  }

  function parseCblOrCblx(input, filename = '') {
    if (input instanceof ArrayBuffer || ArrayBuffer.isView(input)) {
      const r = makeBinaryReader(input);
      if (r.remaining() >= 15) {
        const magic = r.fixedStr(11);
        if (/^CB/i.test(magic)) {
          const ver = r.i16();
          const unitKey = r.varStr();
          let moment = 0, existingMoment = 0;
          // Heuristic scan inside .cbl header/tail for finite positive floats representing M (in-lbs)
          while (r.remaining() >= 4) {
            const v = r.f32();
            if (Number.isFinite(v) && v >= 5000 && v <= 5e6) {
              if (!moment) moment = v;
              else existingMoment = v;
            }
          }
          return { format: 'cbl', version: ver, unitKey, targetMomentInLb: moment, existingMomentInLb: existingMoment || moment };
        }
      }
    }
    const text = bufferToText(input);
    if (/<THETA_CLIPXML/i.test(text)) {
      const clipM = sanitizeNumber(extractXmlScalar(text, 'clipboardM'));
      const sngE = sanitizeNumber(extractXmlScalar(text, 'm_sngE'));
      return {
        format: 'clipxml',
        targetMomentInLb: Number.isFinite(clipM) ? clipM : 0,
        existingMomentInLb: Number.isFinite(clipM) ? clipM : 0,
        sngE: Number.isFinite(sngE) ? sngE : 0,
      };
    }
    if (/<CBVersion/i.test(text) || /<m_dMoment/i.test(text)) {
      const mom = sanitizeNumber(extractXmlScalar(text, 'm_dMoment'));
      const unitKey = extractXmlScalar(text, 'm_sUnitTypeKey');
      const company = extractXmlScalar(text, 'm_sCompanyName');
      const wellName = extractXmlScalar(text, 'm_sWellName');
      return {
        format: 'cblx',
        unitKey,
        company,
        wellName,
        targetMomentInLb: Number.isFinite(mom) ? (mom < 10000 ? mom * 1000 : mom) : 0,
        existingMomentInLb: Number.isFinite(mom) ? (mom < 10000 ? mom * 1000 : mom) : 0,
      };
    }
    return null;
  }

  /* ==========================================================================
   * 8. Unified Dispatchers & XDIAG CSV Exporter
   * ========================================================================== */
  function parseDynamometerFile(input, filename = '') {
    if (hasMagic(input, DYNOSTAR_MAGIC)) {
      return parseDynostarDns(input);
    }
    if (hasMagic(input, XDG_MAGIC)) {
      const xdg = parseXdgOrRdg(input, filename);
      return {
        format: xdg.format,
        pts: xdg.surfaceCard,
        spm: xdg.measuredSpm,
        stroke: xdg.measuredStroke,
        caseData: xdg.caseData,
      };
    }
    const text = bufferToText(input);
    if (/^\s*</.test(text)) {
      const dynx = parseThetaDynx(text);
      if (dynx) return dynx;
      const xddxCard = extractXddxSurfaceCard(text);
      if (xddxCard) return xddxCard;
    }
    const xCsv = parseXdiagCsvOutput(text);
    if (xCsv) return xCsv;

    if (/\.tfr$/i.test(filename)) {
      const tfr = parseDeltaXTfr(text);
      if (tfr) return tfr;
    }
    if (/\.dat$/i.test(filename)) {
      const dat = parseNablaDat(text);
      if (dat) return dat;
    }
    if (/\.dyn$/i.test(filename)) {
      const dyn = parseThetaDyn(text);
      if (dyn) return dyn;
    }
    // Auto-detect text formats regardless of extension
    return (
      parseNablaDat(text) ||
      parseThetaDyn(text) ||
      parseDeltaXTfr(text) ||
      (() => {
        const pts = GRoD.parseDynoCsv ? GRoD.parseDynoCsv(text) : [];
        return { format: 'csv', pts, spm: null };
      })()
    );
  }

  function parseProjectFile(input, filename = '') {
    if (hasMagic(input, XDG_MAGIC)) {
      return parseXdgOrRdg(input, filename);
    }
    const text = bufferToText(input);
    const imp = parseImpIni(text);
    if (imp) return imp;

    const caseData = GRoD.parseINP6(text);
    const card = extractXddxSurfaceCard(text);
    return {
      format: /<(?:r:)?xdiag\b/i.test(text) ? 'xddx' : (/<(?:r:)?rodstar\b/i.test(text) ? 'rsdx' : 'inp6'),
      caseData,
      surfaceCard: card ? card.pts : [],
      measuredSpm: card ? card.spm : null,
      measuredStroke: card ? card.stroke : null,
    };
  }

  function exportXdiagOutputCSV(res) {
    const tr = res.torqueResult;
    const ib = tr.inBalance;
    const sc = res.waveResult.surfCard;
    const ser = tr.series || [];
    const nUp = Math.max(1, Math.floor(sc.length / 2));
    const lines = [
      `number of upstroke points: ${nUp}`,
      'index, surface Loads, crank angles, surface positions, permissible loads, torque factors, existing net torques, bal.min.torque net torques',
    ];
    for (let i = 0; i < sc.length; i++) {
      const s = ser[i] || {};
      const perm = s.permLoadUp != null ? s.permLoadUp : (s.permLoadDn != null ? s.permLoadDn : '');
      const tBal = ib?.series?.[i]?.netTorqueM != null ? (ib.series[i].netTorqueM * 1000).toFixed(1) : ((s.netTorqueM || 0) * 1000).toFixed(1);
      lines.push([
        i,
        (sc[i].load ?? 0).toFixed(2),
        (s.deg ?? sc[i].deg ?? 0).toFixed(2),
        (sc[i].posIn ?? 0).toFixed(3),
        perm !== '' ? Number(perm).toFixed(1) : '',
        (s.torqueFactorIn ?? 0).toFixed(4),
        ((s.netTorqueM ?? 0) * 1000).toFixed(1),
        tBal,
      ].join(', '));
    }
    return lines.join('\n');
  }

  Object.assign(GRoD, {
    normalizeSurfaceCard,
    parseThetaDyn,
    parseNablaDat,
    parseDeltaXTfr,
    parseDynostarDns,
    parseThetaDynx,
    parseXdgOrRdg,
    extractXddxSurfaceCard,
    parseImpIni,
    parseCblOrCblx,
    parseDynamometerFile,
    parseProjectFile,
    exportXdiagOutputCSV,
  });
})(window.GRoD = window.GRoD || {});
