/**
 * GRoD Professional Multi-Page Print / PDF Engineering Report Generator
 * Reproduces GRoD v8.8.2 Performance Report sections, Existing vs In-Balance reducer table,
 * multi-SF matrices, electrical cost & PF tables, and white-paper vector SVG plots.
 */
(function (GRoD) {
  "use strict";
  const { UNIT_SYSTEMS, fromEnglish, TUBING_CATALOG } = GRoD;

  function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Non-ASCII text (em dash, en dash, middot, mu, degree, ellipsis) -> ASCII equivalents
  function cleanTxt(s) {
    return String(s ?? '')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/\u00b7/g, '|')
      .replace(/\u03bc/g, 'u')
      .replace(/\u00b0/g, 'deg')
      .replace(/\u2026/g, '...');
  }

  function f(v, kind, unitSys, dec = 1) {
    if (v == null || !Number.isFinite(v)) return '-';
    const x = kind ? fromEnglish(v, kind, unitSys) : v;
    return x.toFixed(dec);
  }

  let clipSeq = 1;

  /**
   * Generates crisp light-mode SVG plot matching GRoD PDF report style
   * Supports multi-segment paths (null breaks / clip bounds) and clean zero-clamped axes.
   */
  function svgPlot({
    title, xLabel, yLabel,
    series = [], // [{ pts:[{x,y}|null], stroke:'#0f172a', dash:'', width:1.6, close:false }]
    hLines = [], // [{ y, color:'#dc2626', dash:'' }]
    invertY = false,
    xMinClamp = null,
    yMinClamp = null,
    yBoundsOverride = null,
    width = 520, height = 245,
  }) {
    const pad = { l: 58, r: 16, t: 26, b: 34 };
    const pw = width - pad.l - pad.r;
    const ph = height - pad.t - pad.b;

    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (const s of series) {
      for (const p of s.pts || []) {
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        if (p.x < xMin) xMin = p.x;
        if (p.x > xMax) xMax = p.x;
        if (p.y < yMin) yMin = p.y;
        if (p.y > yMax) yMax = p.y;
      }
    }
    for (const h of hLines) {
      if (h.y < yMin) yMin = h.y;
      if (h.y > yMax) yMax = h.y;
    }
    if (!Number.isFinite(xMin) || xMax <= xMin) { xMin = 0; xMax = 100; }
    if (!Number.isFinite(yMin) || yMax <= yMin) { yMin = 0; yMax = 100; }

    if (yBoundsOverride) {
      yMin = yBoundsOverride[0];
      yMax = yBoundsOverride[1];
    } else {
      const ySpan = yMax - yMin || 1;
      yMin -= 0.04 * ySpan;
      yMax += 0.05 * ySpan;
    }
    if (xMinClamp != null) xMin = Math.max(xMinClamp, xMin);
    if (yMinClamp != null) yMin = Math.max(yMinClamp, yMin);

    const xSpan = xMax - xMin || 1;
    if (xMinClamp == null) xMin -= 0.01 * xSpan;
    xMax += 0.02 * xSpan;

    const xM = (x) => pad.l + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * pw;
    const yM = (y) => {
      const t = (y - yMin) / Math.max(1e-9, yMax - yMin);
      return invertY ? pad.t + t * ph : pad.t + (1 - t) * ph;
    };

    const fmtTick = (val, span) => {
      if (Math.abs(val) < 1e-6) return '0';
      if (span >= 40) return val.toFixed(0);
      if (span >= 4) return val.toFixed(1);
      return val.toFixed(2);
    };

    let grid = '';
    for (let i = 0; i <= 5; i++) {
      const fx = i / 5;
      const xp = (pad.l + fx * pw).toFixed(1);
      const xv = xMin + fx * (xMax - xMin);
      grid += `<line x1="${xp}" y1="${pad.t}" x2="${xp}" y2="${pad.t + ph}" stroke="#cbd5e1" stroke-width="0.7"/>`;
      grid += `<text x="${xp}" y="${pad.t + ph + 12}" font-size="8.8" fill="#334155" text-anchor="middle">${fmtTick(xv, Math.abs(xMax - xMin))}</text>`;

      const fy = i / 5;
      const yp = (pad.t + fy * ph).toFixed(1);
      const yv = invertY ? (yMin + fy * (yMax - yMin)) : (yMax - fy * (yMax - yMin));
      grid += `<line x1="${pad.l}" y1="${yp}" x2="${pad.l + pw}" y2="${yp}" stroke="#cbd5e1" stroke-width="0.7"/>`;
      grid += `<text x="${pad.l - 5}" y="${Number(yp) + 3}" font-size="8.8" fill="#334155" text-anchor="end">${fmtTick(yv, Math.abs(yMax - yMin))}</text>`;
    }

    if (yMin < 0 && yMax > 0) {
      const zy = yM(0).toFixed(1);
      grid += `<line x1="${pad.l}" y1="${zy}" x2="${pad.l + pw}" y2="${zy}" stroke="#0f172a" stroke-width="0.85" stroke-dasharray="3 2"/>`;
    }

    let hl = '';
    for (const h of hLines) {
      const yy = yM(h.y).toFixed(1);
      hl += `<line x1="${pad.l}" y1="${yy}" x2="${pad.l + pw}" y2="${yy}" stroke="${h.color || '#dc2626'}" stroke-width="1.3" ${h.dash ? `stroke-dasharray="${h.dash}"` : ''}/>`;
    }

    const cid = `rpClip_${clipSeq++}`;
    let paths = '';
    for (const s of series) {
      const rawPts = s.pts || [];
      let d = '';
      let penDown = false;
      for (let i = 0; i < rawPts.length; i++) {
        const p = rawPts[i];
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
          penDown = false;
          continue;
        }
        const cmd = penDown ? 'L' : 'M';
        d += `${cmd} ${xM(p.x).toFixed(1)} ${yM(p.y).toFixed(1)} `;
        penDown = true;
      }
      if (!d) continue;
      if (s.close) d += 'Z';
      paths += `<path d="${d.trim()}" fill="none" stroke="${s.stroke || '#1e1b4b'}" stroke-width="${s.width || 1.5}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''}/>`;
    }

    return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;background:#fff;border:1px solid #94a3b8">
      <defs><clipPath id="${cid}"><rect x="${pad.l}" y="${pad.t}" width="${pw}" height="${ph}"/></clipPath></defs>
      <text x="${width / 2}" y="15" font-size="10.8" font-weight="700" fill="#0f172a" text-anchor="middle">${esc(title)}</text>
      ${grid}
      <rect x="${pad.l}" y="${pad.t}" width="${pw}" height="${ph}" fill="none" stroke="#475569" stroke-width="1"/>
      <g clip-path="url(#${cid})">${hl}${paths}</g>
      <text x="${pad.l + pw / 2}" y="${height - 4}" font-size="9.2" font-style="italic" fill="#1e293b" text-anchor="middle">${esc(xLabel)}</text>
      <text x="13" y="${pad.t + ph / 2}" font-size="9.2" font-style="italic" fill="#1e293b" text-anchor="middle" transform="rotate(-90 13 ${pad.t + ph / 2})">${esc(yLabel)}</text>
    </svg>`;
  }

  /** Split a 72-point cycle series into Upstroke (torqueFactor >= 0) and Downstroke (torqueFactor < 0) curves vs posIn */
  function splitUpDownByPos(cyclePts, getY) {
    if (!cyclePts || cyclePts.length === 0) return { up: [], dn: [] };
    let iPeak = 0;
    for (let i = 1; i < cyclePts.length; i++) {
      if (cyclePts[i].posIn > cyclePts[iPeak].posIn) iPeak = i;
    }
    const up = [];
    for (let i = 0; i <= iPeak; i++) up.push({ x: cyclePts[i].posIn, y: getY(i) });
    const dn = [];
    for (let i = iPeak; i < cyclePts.length; i++) dn.push({ x: cyclePts[i].posIn, y: getY(i) });
    dn.push({ x: cyclePts[0].posIn, y: getY(0) });
    return { up, dn };
  }

  /**
   * Generates a crisp vector Surface Unit + Wellbore Completion Schematic SVG for Page 1
   * showing Surface Unit (type silhouette, SL, Rotation, SPM), Rod String tapers (size, grade, loading),
   * TAC (depth), and Downhole Pump (size, depth).
   */
  function buildWellboreSchematicSVG({
    cs, unitObj, tubObj, ws, tr, er, rl, np, unitSys, rotStr, structPct, bpdAtEff, isDeviated,
  }) {
    const u = UNIT_SYSTEMS[unitSys];
    const { well, pump, motor, rods } = cs;
    const W = 740;
    const H = 768;
    const cx = 180; // Wellhead / wellbore centerline
    const glY = 166; // Ground level datum Y
    const pumpDepth = Math.max(200, well.pumpDepth || 5000);
    const perfIntervalText = ((well.perfTop || 0) > 0 && (well.perfBottom || 0) > 0) ? (f(well.perfTop, 'depth', unitSys, 0) + '-' + f(well.perfBottom, 'depth', unitSys, 0) + ' ' + esc(u.depth)) : 'Not specified';
    const maxVisDepth = Math.max(pumpDepth * 1.07, (well.perfBottom || 0) + 120, pumpDepth + 150);
    const topWellY = glY + 12;
    const botWellY = H - 22;
    const depthToY = (md) => topWellY + (Math.max(0, Math.min(maxVisDepth, md)) / maxVisDepth) * (botWellY - topWellY);

    const pumpY = depthToY(pumpDepth);
    const hasTac = (well.tubingAnchorDepth || 0) > 0;
    const rawTacY = hasTac ? depthToY(well.tubingAnchorDepth) : 0;
    // Keep TAC visibly distinct above the pump seating nipple if placed right at pump depth
    const tacY = hasTac ? Math.min(rawTacY, pumpY - 18) : (topWellY + (pumpY - topWellY) * 0.65);

    // 1. Surface Pumping Unit Silhouette (drawn above ground datum glY, centered around wellhead cx=180)
    const uType = Number(unitObj.unitType || 1);
    const isCW = cs.unit.rotationKey !== -1;
    let unitSvg = '';
    const rotArrow = (rx, ry, r = 13) => {
      // Curved arrow showing CW or CCW rotation on crank
      const startA = isCW ? -2.3 : -0.8;
      const endA = isCW ? 0.6 : -3.7;
      const x1 = rx + r * Math.cos(startA);
      const y1 = ry + r * Math.sin(startA);
      const x2 = rx + r * Math.cos(endA);
      const y2 = ry + r * Math.sin(endA);
      const sweep = isCW ? 1 : 0;
      const tx = x2 + (isCW ? -4 : 4);
      const ty = y2 + (isCW ? -4 : 4);
      return `
        <path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 1 ${sweep} ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="#dc2626" stroke-width="1.8"/>
        <polygon points="${x2.toFixed(1)},${y2.toFixed(1)} ${(x2 + (isCW ? -2 : 5)).toFixed(1)},${(y2 - 5).toFixed(1)} ${(tx + 4).toFixed(1)},${(ty + 1).toFixed(1)}" fill="#dc2626"/>
        <rect x="${rx - 13}" y="${ry - 6}" width="26" height="11" rx="3" fill="rgba(255,255,255,0.92)" stroke="#dc2626" stroke-width="0.7"/>
        <text x="${rx}" y="${ry + 2.5}" font-size="7.2" font-weight="800" fill="#dc2626" text-anchor="middle">${isCW ? 'CW' : 'CCW'}</text>`;
    };

    if (uType === 4 || uType === 5) {
      // Rotaflex / Strap Jack tall linear tower
      unitSvg = `
        <rect x="64" y="${glY - 6}" width="150" height="6" fill="#475569"/>
        <rect x="${cx - 18}" y="28" width="36" height="${glY - 34}" fill="#e2e8f0" stroke="#1e293b" stroke-width="1.8"/>
        <line x1="${cx - 18}" y1="48" x2="${cx + 18}" y2="78" stroke="#64748b" stroke-width="1.1"/>
        <line x1="${cx + 18}" y1="48" x2="${cx - 18}" y2="78" stroke="#64748b" stroke-width="1.1"/>
        <line x1="${cx - 18}" y1="98" x2="${cx + 18}" y2="128" stroke="#64748b" stroke-width="1.1"/>
        <line x1="${cx + 18}" y1="98" x2="${cx - 18}" y2="128" stroke="#64748b" stroke-width="1.1"/>
        <circle cx="${cx}" cy="34" r="10" fill="#94a3b8" stroke="#0f172a" stroke-width="1.5"/>
        <rect x="${cx - 12}" y="76" width="24" height="28" rx="2" fill="#0369a1" stroke="#0f172a" stroke-width="1.4"/>
        <line x1="${cx}" y1="34" x2="${cx}" y2="${glY}" stroke="#0f172a" stroke-width="2.2"/>
        <rect x="76" y="${glY - 26}" width="28" height="20" rx="2" fill="#334155"/>
        <text x="90" y="${glY - 13}" font-size="7" fill="#fff" text-anchor="middle">DRIVE</text>`;
    } else if (uType === 6) {
      // Hydraulic jack frame
      unitSvg = `
        <rect x="110" y="${glY - 6}" width="110" height="6" fill="#475569"/>
        <rect x="${cx - 12}" y="42" width="24" height="${glY - 48}" rx="3" fill="#cbd5e1" stroke="#0f172a" stroke-width="1.8"/>
        <rect x="${cx - 6}" y="22" width="12" height="44" fill="#64748b" stroke="#0f172a" stroke-width="1.3"/>
        <rect x="78" y="${glY - 28}" width="32" height="22" rx="2" fill="#1e293b"/>
        <text x="94" y="${glY - 14}" font-size="7" fill="#fff" text-anchor="middle">HYD</text>`;
    } else if (uType === 2) {
      // Mark II (front-mounted crank, samson post at rear)
      const crankX = 114, crankY = glY - 34;
      unitSvg = `
        <rect x="44" y="${glY - 6}" width="166" height="6" fill="#475569"/>
        <!-- Rear Samson Post -->
        <polygon points="62,${glY - 6} 76,66 90,${glY - 6}" fill="none" stroke="#1e293b" stroke-width="2.4"/>
        <line x1="68" y1="114" x2="84" y2="114" stroke="#475569" stroke-width="1.5"/>
        <!-- Reducer Pedestal & Crank -->
        <rect x="${crankX - 12}" y="${crankY}" width="24" height="${glY - 6 - crankY}" fill="#64748b" stroke="#0f172a" stroke-width="1.4"/>
        <circle cx="${crankX}" cy="${crankY}" r="22" fill="rgba(51,65,85,0.12)" stroke="#334155" stroke-width="1.5"/>
        <path d="M ${crankX} ${crankY} L ${crankX + 14} ${crankY + 14} A 20 20 0 0 1 ${crankX - 12} ${crankY + 16} Z" fill="#1e293b"/>
        <!-- Walking Beam & Horsehead -->
        <line x1="72" y1="66" x2="174" y2="48" stroke="#0f172a" stroke-width="5.5" stroke-linecap="round"/>
        <path d="M 168 42 Q 186 44 184 82 L 174 82 Q 174 58 166 54 Z" fill="#1e293b" stroke="#0f172a" stroke-width="1.2"/>
        <!-- Pitman Arm (crank to mid-beam) -->
        <line x1="${crankX + 10}" y1="${crankY - 12}" x2="122" y2="57" stroke="#0369a1" stroke-width="2.6"/>
        <!-- Bridle & Polished Rod -->
        <line x1="${cx}" y1="54" x2="${cx}" y2="${glY}" stroke="#0f172a" stroke-width="2.2"/>
        <!-- Motor -->
        <rect x="136" y="${glY - 24}" width="24" height="18" rx="2" fill="#0f766e" stroke="#0f172a" stroke-width="1.1"/>
        <circle cx="${crankX}" cy="${crankY}" r="3" fill="#fff" stroke="#0f172a"/>
        ${rotArrow(crankX, crankY, 13)}`;
    } else if (uType === 3) {
      // Air Balanced (air cylinder at front, crank at rear)
      const crankX = 82, crankY = glY - 34;
      unitSvg = `
        <rect x="44" y="${glY - 6}" width="166" height="6" fill="#475569"/>
        <!-- Samson Post -->
        <polygon points="104,${glY - 6} 118,64 132,${glY - 6}" fill="none" stroke="#1e293b" stroke-width="2.4"/>
        <!-- Air Cylinder -->
        <rect x="136" y="76" width="16" height="${glY - 82}" rx="2" fill="#bae6fd" stroke="#0369a1" stroke-width="1.6"/>
        <line x1="144" y1="56" x2="144" y2="76" stroke="#0f172a" stroke-width="2.2"/>
        <!-- Crank at Rear -->
        <rect x="${crankX - 10}" y="${crankY}" width="20" height="${glY - 6 - crankY}" fill="#64748b" stroke="#0f172a" stroke-width="1.4"/>
        <circle cx="${crankX}" cy="${crankY}" r="20" fill="rgba(51,65,85,0.12)" stroke="#334155" stroke-width="1.5"/>
        <!-- Walking Beam & Horsehead -->
        <line x1="76" y1="74" x2="174" y2="48" stroke="#0f172a" stroke-width="5.5" stroke-linecap="round"/>
        <path d="M 168 42 Q 186 44 184 82 L 174 82 Q 174 58 166 54 Z" fill="#1e293b" stroke="#0f172a" stroke-width="1.2"/>
        <line x1="${crankX}" y1="${crankY - 14}" x2="80" y2="74" stroke="#0369a1" stroke-width="2.6"/>
        <line x1="${cx}" y1="54" x2="${cx}" y2="${glY}" stroke="#0f172a" stroke-width="2.2"/>
        <rect x="46" y="${glY - 22}" width="22" height="16" rx="2" fill="#0f766e" stroke="#0f172a" stroke-width="1.1"/>
        ${rotArrow(crankX, crankY, 12)}`;
    } else {
      // Conventional Pumping Unit (default uType === 1)
      const crankX = 82, crankY = glY - 34;
      unitSvg = `
        <rect x="40" y="${glY - 6}" width="170" height="6" fill="#475569"/>
        <!-- Samson Post -->
        <polygon points="110,${glY - 6} 126,60 142,${glY - 6}" fill="none" stroke="#1e293b" stroke-width="2.5"/>
        <line x1="118" y1="110" x2="134" y2="110" stroke="#475569" stroke-width="1.5"/>
        <!-- Reducer Pedestal & Counterweight Crank -->
        <rect x="${crankX - 12}" y="${crankY}" width="24" height="${glY - 6 - crankY}" fill="#64748b" stroke="#0f172a" stroke-width="1.4"/>
        <circle cx="${crankX}" cy="${crankY}" r="22" fill="rgba(51,65,85,0.10)" stroke="#334155" stroke-width="1.5"/>
        <path d="M ${crankX} ${crankY} L ${crankX - 15} ${crankY + 13} A 20 20 0 0 0 ${crankX + 14} ${crankY + 15} Z" fill="#1e293b"/>
        <!-- Walking Beam & Horsehead -->
        <line x1="76" y1="70" x2="174" y2="48" stroke="#0f172a" stroke-width="5.5" stroke-linecap="round"/>
        <path d="M 168 42 Q 186 44 184 84 L 174 84 Q 174 58 166 54 Z" fill="#1e293b" stroke="#0f172a" stroke-width="1.2"/>
        <!-- Pitman Arm & Equalizer -->
        <line x1="${crankX + 12}" y1="${crankY - 12}" x2="80" y2="70" stroke="#0369a1" stroke-width="2.6"/>
        <!-- Bridle & Polished Rod -->
        <line x1="${cx}" y1="54" x2="${cx}" y2="${glY}" stroke="#0f172a" stroke-width="2.2"/>
        <!-- Prime Mover -->
        <rect x="44" y="${glY - 24}" width="22" height="18" rx="2" fill="#0f766e" stroke="#0f172a" stroke-width="1.1"/>
        <circle cx="${crankX}" cy="${crankY}" r="3" fill="#fff" stroke="#0f172a"/>
        ${rotArrow(crankX, crankY, 13)}`;
    }

    // Wellhead / Stuffing box at ground line
    const wellheadSvg = `
      <line x1="18" y1="${glY}" x2="275" y2="${glY}" stroke="#334155" stroke-width="1.5"/>
      <rect x="${cx - 10}" y="${glY - 14}" width="20" height="14" fill="#334155" stroke="#0f172a" stroke-width="1.2"/>
      <rect x="${cx - 16}" y="${glY - 7}" width="32" height="4" fill="#475569"/>
      <text x="18" y="${glY + 12}" font-size="8.2" font-weight="700" fill="#475569">GL (0 ${esc(u.depth)})</text>`;

    // 2. Casing, Tubing, Fluid Level & Perforations (collect left depth labels for collision-free placement)
    const casL = cx - 42, casR = cx + 42;
    const tubL = cx - 19, tubR = cx + 19;
    const fluidDepth = Math.min(pumpDepth, Math.max(0, well.trueFluidDepth || 0));
    const fluidY = depthToY(fluidDepth);
    const leftLabels = [];

    let fluidSvg = '';
    if (fluidDepth > 50) {
      fluidSvg = `
        <rect x="${casL + 2}" y="${fluidY.toFixed(1)}" width="${tubL - casL - 2}" height="${(botWellY - fluidY).toFixed(1)}" fill="rgba(56, 189, 248, 0.16)"/>
        <rect x="${tubR}" y="${fluidY.toFixed(1)}" width="${casR - tubR - 2}" height="${(botWellY - fluidY).toFixed(1)}" fill="rgba(56, 189, 248, 0.16)"/>
        <line x1="${casL + 2}" y1="${fluidY.toFixed(1)}" x2="${tubL}" y2="${fluidY.toFixed(1)}" stroke="#0284c7" stroke-width="1.6" stroke-dasharray="3 2"/>
        <line x1="${tubR}" y1="${fluidY.toFixed(1)}" x2="${casR - 2}" y2="${fluidY.toFixed(1)}" stroke="#0284c7" stroke-width="1.6" stroke-dasharray="3 2"/>`;
      leftLabels.push({ y: fluidY, text: `FL: ${f(fluidDepth, 'depth', unitSys, 0)} ${u.depth}`, color: '#0369a1', bold: false });
    }

    let perfSvg = '';
    if ((well.perfTop || 0) > 0 || (well.perfBottom || 0) > 0) {
      const pTop = well.perfTop || pumpDepth;
      const pBot = Math.max(pTop + 40, well.perfBottom || pTop + 100);
      const y1 = depthToY(pTop);
      const y2 = Math.min(botWellY - 4, depthToY(pBot));
      const count = Math.max(3, Math.min(8, Math.round((y2 - y1) / 8)));
      for (let k = 0; k < count; k++) {
        const py = y1 + (k / Math.max(1, count - 1)) * (y2 - y1);
        perfSvg += `<polygon points="${casL - 8},${py.toFixed(1)} ${casL},${(py - 2.5).toFixed(1)} ${casL},${(py + 2.5).toFixed(1)}" fill="#b45309"/>`;
        perfSvg += `<polygon points="${casR + 8},${py.toFixed(1)} ${casR},${(py - 2.5).toFixed(1)} ${casR},${(py + 2.5).toFixed(1)}" fill="#b45309"/>`;
      }
      leftLabels.push({ y: (y1 + y2) / 2, text: `Perfs: ${f(pTop, 'depth', unitSys, 0)}-${f(pBot, 'depth', unitSys, 0)}`, color: '#92400e', bold: false });
    }

    // 3. Tubing Anchor Catcher (TAC) symbol
    let tacSymbolSvg = '';
    if (hasTac) {
      tacSymbolSvg = `
        <polygon points="${tubL - 1},${(tacY - 9).toFixed(1)} ${casL + 2},${(tacY - 4).toFixed(1)} ${casL + 2},${(tacY + 4).toFixed(1)} ${tubL - 1},${(tacY + 9).toFixed(1)}" fill="#f59e0b" stroke="#78350f" stroke-width="1.2"/>
        <polygon points="${tubR + 1},${(tacY - 9).toFixed(1)} ${casR - 2},${(tacY - 4).toFixed(1)} ${casR - 2},${(tacY + 4).toFixed(1)} ${tubR + 1},${(tacY + 9).toFixed(1)}" fill="#f59e0b" stroke="#78350f" stroke-width="1.2"/>`;
      leftLabels.push({ y: tacY, text: `TAC ${f(well.tubingAnchorDepth, 'depth', unitSys, 0)} ${u.depth}`, color: '#b45309', bold: true });
    }

    // 4. Rod String Tapers inside Tubing + Stepped Callout Cards
    const taperColors = ['#dc2626', '#0369a1', '#15803d', '#7c3aed', '#d97706', '#0f766e'];
    const details = rl.details || [];
    let rodsSvg = '';
    let taperCardsSvg = '';

    const cardX = 318;
    const cardW = 406;
    const listTopY = 166;
    const listBotY = 542;
    const nTap = Math.max(1, details.length);
    const slotGap = 6;
    const maxCardH = Math.min(62, Math.floor((listBotY - listTopY - (nTap - 1) * slotGap) / nTap));
    const cardH = Math.max(40, maxCardH);

    details.forEach((d, idx) => {
      const col = taperColors[idx % taperColors.length];
      // Standard sucker-rod joints are 25 ft; convert the taper length to an
      // approximate joint count for the schematic, independent of display units.
      const rodCount = Math.max(1, Math.round((d.length || 0) / 25));
      const yTop = depthToY(d.mdTop);
      const yBot = depthToY(d.mdBottom);
      const yMid = (yTop + yBot) / 2;
      const rodW = Math.max(3, Math.min(11, 2 + (d.diameter || 0.75) * 6.5));
      rodsSvg += `<rect x="${(cx - rodW / 2).toFixed(1)}" y="${yTop.toFixed(1)}" width="${rodW.toFixed(1)}" height="${Math.max(3, yBot - yTop).toFixed(1)}" fill="${col}" stroke="#0f172a" stroke-width="0.6"/>`;

      const cy = listTopY + idx * (cardH + slotGap);
      const cMidY = cy + cardH / 2;
      const laneX = 278 + idx * 6;
      const loadColor = d.loadingPct > 100 ? '#dc2626' : (d.loadingPct > 90 ? '#d97706' : '#15803d');

      // Stepped leader line from rod taper midpoint to its card
      taperCardsSvg += `
        <polyline points="${(cx + rodW / 2 + 2).toFixed(1)},${yMid.toFixed(1)} ${laneX},${yMid.toFixed(1)} ${laneX},${cMidY.toFixed(1)} ${cardX},${cMidY.toFixed(1)}" fill="none" stroke="${col}" stroke-width="1.2" stroke-dasharray="3 1.5"/>
        <circle cx="${(cx + rodW / 2 + 2).toFixed(1)}" cy="${yMid.toFixed(1)}" r="2.5" fill="${col}"/>
        <rect x="${cardX}" y="${cy}" width="${cardW}" height="${cardH}" rx="4" fill="#f8fafc" stroke="${col}" stroke-width="1.3"/>
        <rect x="${cardX}" y="${cy}" width="6" height="${cardH}" rx="2" fill="${col}"/>
        <text x="${cardX + 14}" y="${cy + 15}" font-size="9.5" font-weight="700" fill="#0f172a">Taper ${d.taperIndex}: ${f(d.diameter, 'smallLen', unitSys, 3)} ${esc(u.smallLen)} &mdash; ${esc(d.gradeName)}</text>
        <text x="${cardX + cardW - 10}" y="${cy + 15}" font-size="9.5" font-weight="800" fill="${loadColor}" text-anchor="end">Loading: ${d.loadingPct.toFixed(1)}%</text>
        <text x="${cardX + 14}" y="${cy + 30}" font-size="8.7" fill="#334155">Rod Count: ${rodCount} ${rodCount === 1 ? 'rod' : 'rods'} &bull; Max/Min Stress: ${f(d.smax, 'stress', unitSys, 0)} / ${f(d.smin, 'stress', unitSys, 0)} ${esc(u.stress)}</text>`;
    });

    if (np && Number.isFinite(np.md)) {
      const npY = depthToY(np.md);
      rodsSvg += `<line x1="${tubL}" y1="${npY.toFixed(1)}" x2="${tubR}" y2="${npY.toFixed(1)}" stroke="#7c3aed" stroke-width="1.6" stroke-dasharray="2 1"/>`;
      leftLabels.push({ y: npY, text: `NP: ${f(np.md, 'depth', unitSys, 0)} ${u.depth}`, color: '#6d28d9', bold: true });
    }

    // 5. Downhole Pump Symbol at pumpY
    const pumpSvg = `
      <rect x="${cx - 11}" y="${(pumpY - 14).toFixed(1)}" width="22" height="28" rx="2" fill="#dcfce7" stroke="#15803d" stroke-width="1.8"/>
      <line x1="${cx - 7}" y1="${(pumpY - 4).toFixed(1)}" x2="${cx + 7}" y2="${(pumpY - 4).toFixed(1)}" stroke="#15803d" stroke-width="1.5"/>
      <circle cx="${cx}" cy="${(pumpY - 7).toFixed(1)}" r="2.2" fill="#15803d"/>
      <line x1="${cx - 7}" y1="${(pumpY + 8).toFixed(1)}" x2="${cx + 7}" y2="${(pumpY + 8).toFixed(1)}" stroke="#15803d" stroke-width="1.5"/>
      <circle cx="${cx}" cy="${(pumpY + 5).toFixed(1)}" r="2.2" fill="#15803d"/>`;
    leftLabels.push({ y: pumpY, text: `Pump ${f(pumpDepth, 'depth', unitSys, 0)} ${u.depth}`, color: '#15803d', bold: true });

    // Resolve vertical overlaps among left-side depth markers
    leftLabels.sort((a, b) => a.y - b.y);
    const minLblGap = 13;
    for (let k = 1; k < leftLabels.length; k++) {
      leftLabels[k].dispY = Math.max(leftLabels[k].y, (leftLabels[k - 1].dispY ?? leftLabels[k - 1].y) + minLblGap);
    }
    if (leftLabels.length > 0 && leftLabels[0].dispY == null) leftLabels[0].dispY = leftLabels[0].y;
    const bottomOverflow = leftLabels.length > 0 ? Math.max(0, leftLabels[leftLabels.length - 1].dispY - (H - 10)) : 0;
    if (bottomOverflow > 0) {
      for (let k = leftLabels.length - 1; k >= 0; k--) {
        leftLabels[k].dispY -= bottomOverflow;
        if (k < leftLabels.length - 1 && leftLabels[k].dispY > leftLabels[k + 1].dispY - minLblGap) {
          leftLabels[k].dispY = leftLabels[k + 1].dispY - minLblGap;
        }
      }
    }
    const leftLabelsSvg = leftLabels.map((lb) => `
      <polyline points="${casL - 2},${lb.y.toFixed(1)} ${casL - 8},${lb.y.toFixed(1)} ${casL - 12},${lb.dispY.toFixed(1)}" fill="none" stroke="${lb.color}" stroke-width="0.9"/>
      <text x="${casL - 14}" y="${(lb.dispY + 3).toFixed(1)}" font-size="8.1" font-weight="${lb.bold ? 700 : 600}" fill="${lb.color}" text-anchor="end">${esc(lb.text)}</text>
    `).join('');

    // 6. Right-Side Callout Cards for Surface Unit, TAC, and Downhole Pump
    const surfCardSvg = `
      <polyline points="200,72 285,72 318,72" fill="none" stroke="#1e1b4b" stroke-width="1.3" stroke-dasharray="3 1.5"/>
      <circle cx="200" cy="72" r="2.6" fill="#1e1b4b"/>
      <rect x="${cardX}" y="12" width="${cardW}" height="128" rx="5" fill="#f8fafc" stroke="#1e1b4b" stroke-width="1.5"/>
      <rect x="${cardX}" y="12" width="${cardW}" height="22" rx="4" fill="#1e1b4b"/>
      <text x="${cardX + 10}" y="27" font-size="9.8" font-weight="700" fill="#ffffff">SURFACE PUMPING UNIT &amp; DRIVE</text>
      <text x="${cardX + cardW - 10}" y="27" font-size="9" font-weight="600" fill="#cbd5e1" text-anchor="end">${isDeviated ? 'Deviated Well' : 'Vertical Well'}</text>
      <text x="${cardX + 12}" y="50" font-size="9.5" font-weight="700" fill="#0f172a">Surface Unit: ${esc(unitObj.name)}</text>
      <text x="${cardX + 12}" y="68" font-size="9.2" fill="#1e293b"><tspan font-weight="700">SL (Stroke Length):</tspan> ${f(ws.surfaceStrokeIn, 'smallLen', unitSys, 1)} ${esc(u.smallLen)}   &bull;   <tspan font-weight="700">Rotation:</tspan> ${esc(rotStr)}   &bull;   <tspan font-weight="700">SPM:</tspan> ${cs.pump.spm.toFixed(2)}</text>
      <text x="${cardX + 12}" y="86" font-size="9" fill="#334155"><tspan font-weight="700">Prime Mover:</tspan> ${esc(er.motorSpec.id)} (${er.motorSpec.lineFrequencyHz || 60}Hz, ${er.motorSpec.ratedVolts}V)</text>
      <text x="${cardX + 12}" y="103" font-size="9" fill="#334155"><tspan font-weight="700">Reducer Load:</tspan> ${tr.reducerLoadingPct.toFixed(1)}% (Peak ${f(tr.peakTorqueMInLbf, 'torque', unitSys, 1)} ${esc(u.torque)})  &bull;  <tspan font-weight="700">Struct Load:</tspan> ${structPct.toFixed(1)}%</text>
      <text x="${cardX + 12}" y="120" font-size="9" fill="#334155"><tspan font-weight="700">PPRL / MPRL:</tspan> ${f(ws.pprl, 'load', unitSys, 0)} / ${f(ws.mprl, 'load', unitSys, 0)} ${esc(u.load)}  &bull;  <tspan font-weight="700">Tubing:</tspan> ${esc(tubObj.name)}</text>
      <text x="${cardX + 12}" y="134" font-size="8.5" fill="#475569">Rod String (${details.length} Taper${details.length === 1 ? '' : 's'}): Total Length ${f(pumpDepth, 'depth', unitSys, 0)} ${esc(u.depth)} &bull; Rod Service Factor: ${(rods.serviceFactor ?? 0.9).toFixed(2)}</text>`;

    const tacCardY = 556;
    const tacCardH = 74;
    const tacCardSvg = `
      <polyline points="${(hasTac ? casR + 2 : tubR + 2)},${tacY.toFixed(1)} 288,${tacY.toFixed(1)} 288,${tacCardY + tacCardH / 2} ${cardX},${tacCardY + tacCardH / 2}" fill="none" stroke="#b45309" stroke-width="1.3" stroke-dasharray="3 1.5"/>
      <circle cx="${(hasTac ? casR + 2 : tubR + 2)}" cy="${tacY.toFixed(1)}" r="2.5" fill="#b45309"/>
      <rect x="${cardX}" y="${tacCardY}" width="${cardW}" height="${tacCardH}" rx="5" fill="#fffbeb" stroke="#d97706" stroke-width="1.4"/>
      <rect x="${cardX}" y="${tacCardY}" width="6" height="${tacCardH}" rx="2" fill="#d97706"/>
      <text x="${cardX + 14}" y="${tacCardY + 18}" font-size="9.8" font-weight="700" fill="#92400e">TAC &mdash; TUBING ANCHOR CATCHER</text>
      <text x="${cardX + 14}" y="${tacCardY + 35}" font-size="9.3" fill="#1e293b"><tspan font-weight="700">Status:</tspan> ${hasTac ? 'Anchored Tubing' : 'Unanchored (No TAC)'}   &bull;   <tspan font-weight="700">TAC Depth:</tspan> ${hasTac ? `${f(well.tubingAnchorDepth, 'depth', unitSys, 0)} ${esc(u.depth)}` : 'None (0)'}</text>
      <text x="${cardX + 14}" y="${tacCardY + 52}" font-size="8.8" fill="#475569"><tspan font-weight="700">Tubing Size:</tspan> ${esc(tubObj.name)}   &bull;   <tspan font-weight="700">Tubing Stretch:</tspan> ${f(ws.tubingStretchIn, 'smallLen', unitSys, 2)} ${esc(u.smallLen)}</text>
      <text x="${cardX + 14}" y="${tacCardY + 66}" font-size="8.5" fill="#64748b">Fluid Level: ${f(fluidDepth, 'depth', unitSys, 0)} ${esc(u.depth)} &bull; PIP: ${f(well.pumpIntakePressure ?? 0, 'pressure', unitSys, 0)} ${esc(u.pressure)}</text>`;

    const pumpCardY = 642;
    const pumpCardH = 104;
    const pumpCardSvg = `
      <polyline points="${cx + 12},${pumpY.toFixed(1)} 296,${pumpY.toFixed(1)} 296,${pumpCardY + pumpCardH / 2} ${cardX},${pumpCardY + pumpCardH / 2}" fill="none" stroke="#15803d" stroke-width="1.4" stroke-dasharray="3 1.5"/>
      <circle cx="${cx + 12}" cy="${pumpY.toFixed(1)}" r="2.6" fill="#15803d"/>
      <rect x="${cardX}" y="${pumpCardY}" width="${cardW}" height="${pumpCardH}" rx="5" fill="#f0fdf4" stroke="#15803d" stroke-width="1.5"/>
      <rect x="${cardX}" y="${pumpCardY}" width="6" height="${pumpCardH}" rx="2" fill="#15803d"/>
      <text x="${cardX + 14}" y="${pumpCardY + 18}" font-size="9.8" font-weight="700" fill="#166534">DOWNHOLE PUMP</text>
      <text x="${cardX + 14}" y="${pumpCardY + 36}" font-size="9.5" fill="#0f172a"><tspan font-weight="700">Pump Size (Plunger):</tspan> ${f(pump.diameter, 'smallLen', unitSys, 3)} ${esc(u.smallLen)}   &bull;   <tspan font-weight="700">Pump Depth:</tspan> ${f(well.pumpDepth, 'depth', unitSys, 0)} ${esc(u.depth)}</text>
      <text x="${cardX + 14}" y="${pumpCardY + 54}" font-size="9" fill="#334155"><tspan font-weight="700">Net / Gross Stroke:</tspan> ${f(ws.netPumpStrokeIn, 'smallLen', unitSys, 1)} / ${f(ws.grossPumpStrokeIn, 'smallLen', unitSys, 1)} ${esc(u.smallLen)}   &bull;   <tspan font-weight="700">Fillage:</tspan> ${ws.fillagePct.toFixed(0)}%</text>
      <text x="${cardX + 14}" y="${pumpCardY + 71}" font-size="9" fill="#334155"><tspan font-weight="700">Net Production:</tspan> ${f(bpdAtEff, 'flow', unitSys, 0)} ${esc(u.flow)} (${motor.runtimeHours || 24} h/d)   &bull;   <tspan font-weight="700">Fluid Load:</tspan> ${f(ws.fluidLoadW, 'load', unitSys, 0)} ${esc(u.load)}</text>
      <text x="${cardX + 14}" y="${pumpCardY + 88}" font-size="8.6" fill="#475569"><tspan font-weight="700">SV / TV Load:</tspan> ${f(ws.svLoad, 'load', unitSys, 0)} / ${f(ws.tvLoad, 'load', unitSys, 0)} ${esc(u.load)}   &bull;   <tspan font-weight="700">Perf Interval:</tspan> ${perfIntervalText}</text>`;

    return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;max-height:780px;background:#ffffff;border:1px solid #94a3b8;border-radius:4px;">
      <!-- Surface Pumping Unit & Wellhead -->
      ${unitSvg}
      ${wellheadSvg}

      <!-- Wellbore Casing & Annulus -->
      <rect x="${casL}" y="${glY}" width="${casR - casL}" height="${(botWellY - glY).toFixed(1)}" fill="#f8fafc" stroke="#334155" stroke-width="2"/>
      ${fluidSvg}
      ${perfSvg}

      <!-- Tubing String -->
      <rect x="${tubL}" y="${glY}" width="${tubR - tubL}" height="${(pumpY - glY).toFixed(1)}" fill="#ffffff" stroke="#0f172a" stroke-width="1.5"/>
      ${tacSymbolSvg}

      <!-- Rod String & Downhole Pump -->
      ${rodsSvg}
      ${pumpSvg}
      ${leftLabelsSvg}

      <!-- Casing Shoe -->
      <polygon points="${casL - 5},${botWellY} ${casL},${botWellY - 6} ${casL},${botWellY}" fill="#334155"/>
      <polygon points="${casR + 5},${botWellY} ${casR},${botWellY - 6} ${casR},${botWellY}" fill="#334155"/>

      <!-- Descriptive Callout Panels -->
      <text x="${cardX}" y="158" font-size="9.2" font-weight="700" fill="#1e1b4b">ROD STRING TAPERS (SIZE, GRADE &amp; LOADING)</text>
      ${surfCardSvg}
      ${taperCardsSvg}
      ${tacCardSvg}
      ${pumpCardSvg}
    </svg>`;
  }

  function buildGRoDPdfReportHTML(res, unitSys = 'english') {
    const u = UNIT_SYSTEMS[unitSys];
    const cs = res.effectiveCase;
    const { meta, well, pump, damping, rods, motor } = cs;
    const ws = res.waveResult.summary;
    const tr = res.torqueResult;
    const ib = tr.inBalance || tr;
    const er = res.electricalResult;
    const es = er.summary;
    const rl = res.rodLoadingResult;
    const api = res.apiResult;
    const bs = res.waveResult.bucklingSummary || {};
    const np = bs.neutralPoint;
    const unitObj = res.unit;
    const tubObj = TUBING_CATALOG.find((t) => t.key === Number(well.tubingSizeKey || 4)) || TUBING_CATALOG[2];
    const nowStr = new Date().toLocaleString();
    const wellType = res.devAnalysis.isDeviated ? 'Deviated' : 'Vertical';
    const rotStr = cs.unit.rotationKey === -1 ? "CC'WISE" : "C'WISE";
    const structPct = (100 * ws.pprl) / Math.max(1000, unitObj.structureRating || 30500);
    const perfRangeText = ((well.perfTop || 0) > 0 && (well.perfBottom || 0) > 0) ? (f(well.perfTop, 'depth', unitSys, 0) + '-' + f(well.perfBottom, 'depth', unitSys, 0)) : 'Not specified';
    const primePowerRequiredHP = Number.isFinite(tr.motorPowerHp) ? tr.motorPowerHp : es.primeMoverOutputHP;
    const motorRatingHP = er.motorSpec.powerRatingHP || er.motorSpec.hp || 0;
    const motorPowerLoadPct = motorRatingHP > 0 ? (100 * primePowerRequiredHP) / motorRatingHP : es.motorLoadPct;
    const pumpEffPct = Math.max(10, Math.min(100, pump.pumpEfficiencyPct ?? 80));
    const bpdAt100 = ws.grossCapacityBPD * (ws.fillagePct / 100) * ((motor.runtimeHours || 24) / 24);
    const bpdAtEff = bpdAt100 * (pumpEffPct / 100);
    const dimRVal = cs.unit.customGeometry?.R || unitObj.R || 0;
    const isForceCBal = unitObj.unitType === 3 || unitObj.unitType === 4;
    const cbalMetricLabel = unitObj.unitType === 3
      ? `Air Cylinder Load (${u.load})`
      : (unitObj.unitType === 4 ? `Weight Box Load (${u.load})` : `CounterBalance Moment (${u.torque})`);
    const cbalKVLabel = unitObj.unitType === 3
      ? "C'BAL Option / Air Load:"
      : (unitObj.unitType === 4 ? "C'BAL Option / Weight Box:" : "C'BAL Option / Moment:");
    const cbalOptLabel = cs.unit.cbalOption === 1
      ? 'User Defined'
      : (cs.unit.cbalOption === 2 ? 'Min-Energy Balance' : 'SROD Defined');
    const fmtCBal = (tObj) => (isForceCBal
      ? f(tObj.effectiveCBalM, 'load', unitSys, 0)
      : f(tObj.effectiveCBalK, 'torque', unitSys, 1));
    const cbalUnitLabel = isForceCBal ? u.load : u.torque;

    const brandIcon = (window.Suite && window.Suite.Brand) ? window.Suite.Brand.img('grod', 36, 'rp-brand-icon') : '';
    const headerBanner = (subTitle = '') => `
      <div class="rp-hdr">
        <div class="rp-hdr-top">
          <div class="rp-brand">${brandIcon}<span class="rp-logo-tag">GRoD 2.0</span><span class="rp-brand-sub">Sucker-Rod Pumping Design &amp; Performance</span></div>
          <div class="rp-gen">Generated ${esc(nowStr)} &nbsp;&middot;&nbsp; Units: ${esc(unitSys === 'english' ? 'US Field' : unitSys)}</div>
        </div>
        <div class="rp-title-bar">${esc(subTitle || 'PREDICTION OF ROD PUMPING SYSTEM PERFORMANCE')}</div>
        <table class="rp-meta-tbl">
          <tr>
            <td><b>WELL NAME:</b> ${esc(meta.wellName)}</td>
            <td><b>DATE/TIME:</b> ${esc(meta.date || nowStr)}</td>
            <td><b>WELL TYPE:</b> ${wellType}</td>
          </tr>
          <tr>
            <td><b>ANALYST:</b> ${esc(meta.analyst || '-')}</td>
            <td><b>COMPANY:</b> ${esc(meta.company || '-')}</td>
            <td><b>CASE:</b> ${esc(meta.caseName || 'BASE CASE')}</td>
          </tr>
          ${meta.comments ? `<tr><td colspan="3"><b>COMMENTS:</b> ${esc(meta.comments)}</td></tr>` : ''}
        </table>
      </div>`;

    // Every report page is a table: its header repeats on every printed sheet if a page runs long.
    const pageOpen = (t) => `<div class="rp-page"><table class="rp-sheet"><thead><tr><td>${headerBanner(t)}</td></tr></thead><tfoot><tr><td><div class="rp-foot"><span>GRoD 2.0 &middot; ${esc(meta.wellName || '')} &middot; ${esc(meta.caseName || 'Base case')}</span><span>Comparative engineering evaluation &middot; Confidential</span></div></td></tr></tfoot><tbody><tr><td class="rp-sheet-body">`;
    const pageClose = '</td></tr></tbody></table></div>';

    const sfHeader = `<tr><th>Service Factor</th><th>Class C,K (%)</th><th>Class D (%)</th><th>NORRIS 97 Reference (%)</th></tr>`;
    const renderSfRows = (mat) => (mat || []).map((r) => `
      <tr><td>${r.sf}</td><td class="num">${r.pctCK}</td><td class="num">${r.pctD}</td><td class="num">${r.pctN97}</td></tr>
    `).join('');

    const topMat = rl.details[0]?.sfMatrix || [];

    // Build Plots (White Background) with clean bounds & Permissible Load clipping matching GRoD
    const convDyno = (pt) => ({ x: fromEnglish(pt.posIn, 'smallLen', unitSys), y: fromEnglish(pt.load, 'load', unitSys) });
    const cardValsY = [...res.waveResult.surfCard, ...res.waveResult.pumpCard].map((p) => fromEnglish(p.load, 'load', unitSys));
    const cardMaxY = Math.max(...cardValsY, fromEnglish(ws.pprl, 'load', unitSys));
    const cardMinY = Math.min(...cardValsY, 0);
    const structDisp = fromEnglish(unitObj.structureRating || 30500, 'load', unitSys);
    const dynoYMax = Math.max(cardMaxY * 1.25, structDisp * 1.05);
    const dynoYMin = Math.min(cardMinY - 0.15 * cardMaxY, -0.22 * cardMaxY);
    const clipPerm = (s, val) => (val == null || val > dynoYMax * 1.15 || val < dynoYMin * 1.15)
      ? null
      : { x: fromEnglish(s.posIn, 'smallLen', unitSys), y: fromEnglish(val, 'load', unitSys) };

    const permUpPts = tr.series.map((s) => clipPerm(s, s.permLoadUp));
    const permDnPts = tr.series.map((s) => clipPerm(s, s.permLoadDn));

    const svgDyno = svgPlot({
      title: 'Dyno Surface and Pump Cards and Permissible Loads',
      xLabel: `Position (${u.smallLen})`,
      yLabel: `Load (${u.load})`,
      xMinClamp: 0,
      yBoundsOverride: [dynoYMin, dynoYMax],
      width: 520, height: 240,
      series: [
        { pts: res.waveResult.surfCard.map(convDyno), stroke: '#1e1b4b', width: 1.8, close: true },
        { pts: res.waveResult.pumpCard.map(convDyno), stroke: '#0f172a', width: 1.5, close: true },
        { pts: permUpPts, stroke: '#991b1b', width: 1.2 },
        { pts: permDnPts, stroke: '#991b1b', dash: '3 2', width: 1.2 },
      ],
    });

    const tqSplit = splitUpDownByPos(tr.series, (i) => fromEnglish(tr.series[i].netTorqueM, 'torque', unitSys));
    const ampSplit = splitUpDownByPos(tr.series, (i) => er.series[i].amps);
    const pfSplit = splitUpDownByPos(tr.series, (i) => er.series[i].pf);
    const kwSplit = splitUpDownByPos(tr.series, (i) => er.series[i].kw);

    const posToU = (pts) => pts.map((p) => ({ x: fromEnglish(p.x, 'smallLen', unitSys), y: p.y }));
    const svgTorque = svgPlot({
      title: 'Reducer Torque vs. Rod Position',
      xLabel: `Position (${u.smallLen})`,
      yLabel: `Torque (${u.torque})`,
      xMinClamp: 0,
      width: 520, height: 240,
      series: [
        { pts: posToU(tqSplit.up), stroke: '#1e1b4b', width: 1.7 },
        { pts: posToU(tqSplit.dn), stroke: '#0f172a', dash: '3 2', width: 1.4 },
      ],
      hLines: [{ y: fromEnglish(unitObj.reducerRating || 640, 'torque', unitSys), color: '#dc2626' }],
    });

    const svgAmps = svgPlot({
      title: 'Motor Current vs. Rod Position',
      xLabel: `Position (${u.smallLen})`,
      yLabel: 'Current (amps)',
      xMinClamp: 0,
      yMinClamp: 0,
      width: 260, height: 225,
      series: [
        { pts: posToU(ampSplit.up), stroke: '#1e1b4b', width: 1.7 },
        { pts: posToU(ampSplit.dn), stroke: '#0f172a', dash: '3 2', width: 1.4 },
      ],
    });

    const svgPF = svgPlot({
      title: 'Power Factor vs. Rod Position',
      xLabel: `Position (${u.smallLen})`,
      yLabel: 'Power Factor (Fraction)',
      xMinClamp: 0,
      width: 260, height: 225,
      series: [
        { pts: posToU(pfSplit.up), stroke: '#1e1b4b', width: 1.7 },
        { pts: posToU(pfSplit.dn), stroke: '#0f172a', dash: '3 2', width: 1.4 },
      ],
    });

    const svgKW = svgPlot({
      title: 'kW Input vs. Rod Position',
      xLabel: `Position (${u.smallLen})`,
      yLabel: 'kW Input (kW)',
      xMinClamp: 0,
      width: 520, height: 245,
      series: [
        { pts: posToU(kwSplit.up), stroke: '#1e1b4b', width: 1.7 },
        { pts: posToU(kwSplit.dn), stroke: '#0f172a', dash: '3 2', width: 1.4 },
      ],
    });

    // Multi-colored taper segments on Axial Load vs Measured Depth (solid = True, dashed = Effective)
    const axPts = res.waveResult.axialProfile;
    const taperColors = ['#dc2626', '#15803d', '#0369a1', '#7c3aed', '#d97706', '#0f766e'];
    const axialSeries = [];
    rl.details.forEach((d, idx) => {
      const col = taperColors[idx % taperColors.length];
      const segPts = axPts.filter((a) => a.md >= d.mdTop - 1 && a.md <= d.mdBottom + 1);
      if (segPts.length < 2) return;
      axialSeries.push(
        { pts: segPts.map((a) => ({ x: fromEnglish(a.maxLoad, 'load', unitSys), y: fromEnglish(a.md, 'depth', unitSys) })), stroke: col, width: 1.5 },
        { pts: segPts.map((a) => ({ x: fromEnglish(a.minLoad, 'load', unitSys), y: fromEnglish(a.md, 'depth', unitSys) })), stroke: col, width: 1.5 },
        { pts: segPts.map((a) => ({ x: fromEnglish(a.effMax, 'load', unitSys), y: fromEnglish(a.md, 'depth', unitSys) })), stroke: col, dash: '4 2', width: 1.2 },
        { pts: segPts.map((a) => ({ x: fromEnglish(a.effMin, 'load', unitSys), y: fromEnglish(a.md, 'depth', unitSys) })), stroke: col, dash: '4 2', width: 1.2 }
      );
    });

    const svgAxial = svgPlot({
      title: 'Axial Load vs. Measured Depth',
      xLabel: `Axial Load (${u.load})`,
      yLabel: `Measured Depth (${u.depth})`,
      invertY: true,
      yMinClamp: 0,
      width: 260, height: 260,
      series: axialSeries,
    });

    const buckSeries = [];
    rl.details.forEach((d, idx) => {
      const col = taperColors[idx % taperColors.length];
      const segPts = axPts.filter((a) => a.md >= d.mdTop - 1 && a.md <= d.mdBottom + 1);
      if (segPts.length >= 2) {
        buckSeries.push({ pts: segPts.map((a) => ({ x: fromEnglish(a.buckling, 'load', unitSys), y: fromEnglish(a.md, 'depth', unitSys) })), stroke: col, width: 1.6 });
      }
    });

    const svgBuck = svgPlot({
      title: 'Buckling Tendency vs. Measured Depth',
      xLabel: `Buckling Tendency (${u.load})`,
      yLabel: `Measured Depth (${u.depth})`,
      invertY: true,
      xMinClamp: 0,
      yMinClamp: 0,
      width: 260, height: 260,
      series: buckSeries,
    });

    const cbeExistX100 = fromEnglish(tr.cbeLbs, 'load', unitSys) / 100;
    const cbeBalX100 = fromEnglish(ib.cbeLbs, 'load', unitSys) / 100;
    const svgWellboreSketch = buildWellboreSchematicSVG({
      cs, unitObj, tubObj, ws, tr, er, rl, np, unitSys, rotStr, structPct, bpdAtEff,
      isDeviated: res.devAnalysis.isDeviated,
    });


    // ---- Executive summary (re-uses numbers that are already printed on the following pages) ----
    const maxRodPct = Math.max(0, ...rl.details.map((d) => d.loadingPct || 0));
    const stat = (pct, warn = 90) => (pct > 100 ? ['OVER', 'rp-bad'] : pct >= warn ? ['WATCH', 'rp-warn'] : ['OK', 'rp-ok']);
    const chip = (st) => `<span class="rp-chip ${st[1]}">${st[0]}</span>`;
    const kpi = (label, value, sub, st) => `<div class="rp-kpi ${st ? st[1] : ''}"><div class="rp-kpi-l">${label}</div><div class="rp-kpi-v">${value}</div><div class="rp-kpi-s">${sub || ''}${st ? ' ' + chip(st) : ''}</div></div>`;
    const ex = res.expertScore;
    const stStruct = stat(structPct), stRed = stat(tr.reducerLoadingPct), stRedB = stat(ib.reducerLoadingPct), stRod = stat(maxRodPct), stMot = stat(es.motorLoadPct);
    const findings = [
      ...((ex && ex.verifications) || []).map((v) => `[${esc(v.code)}] ${esc(cleanTxt(v.msg))}`),
      ...((ws.expertMessages || []).map((m) => `[${esc(m.code)}] ${esc(cleanTxt(m.msg))}`)),
      ...(ws.gibbsDiagnosis ? [`Downhole card diagnostic: ${esc(ws.gibbsDiagnosis)}`] : []),
    ];
    const summaryPage = `${pageOpen('EXECUTIVE SUMMARY')}
        <div class="rp-kpi-grid">
          ${kpi('Design Grade', ex ? `${esc(ex.grade)}` : '&mdash;', ex ? `Score ${ex.totalScorePct.toFixed(1)}%` : '')}
          ${kpi('Peak Polished-Rod Load', `${f(ws.pprl, 'load', unitSys, 0)} <small>${u.load}</small>`, `${structPct.toFixed(1)}% of structure rating`, stStruct)}
          ${kpi('Reducer Loading (existing)', `${tr.reducerLoadingPct.toFixed(1)}%`, `in balance: ${ib.reducerLoadingPct.toFixed(1)}%`, stRed)}
          ${kpi('Maximum Rod Loading', `${maxRodPct.toFixed(1)}%`, `${rl.details.length}-section string`, stRod)}
          ${kpi('Motor Load (% Rated Amps)', `${es.motorLoadPct.toFixed(1)}%`, `${es.rmsAmps.toFixed(1)} A thermal / ${(er.motorSpec.ampsRated || 0).toFixed(0)} A rated`, stMot)}
          ${kpi('Net Production', `${f(bpdAtEff, 'flow', unitSys, 0)} <small>${u.flow}</small>`, `at ${pumpEffPct.toFixed(0)}% eff., fillage ${ws.fillagePct.toFixed(0)}%`)}
          ${kpi('Pumping Speed', `${cs.pump.spm.toFixed(2)} <small>SPM</small>`, `stroke ${f(ws.surfaceStrokeIn, 'smallLen', unitSys, 1)} ${u.smallLen}`)}
          ${kpi('Pump', `${f(well.pumpDepth, 'depth', unitSys, 0)} <small>${u.depth}</small>`, `plunger ${f(pump.diameter || 0, 'smallLen', unitSys, 3)} ${u.smallLen}`)}
        </div>

        <div class="rp-sec-hdr">Design Check Summary</div>
        <table class="rp-data-tbl rp-check-tbl">
          <thead><tr><th style="text-align:left">Check</th><th>Value</th><th>Limit / Reference</th><th>Status</th></tr></thead>
          <tbody>
            <tr><td>Structure loading (peak PRL / structural rating)</td><td class="num">${structPct.toFixed(1)}%</td><td class="num">${f(unitObj.structureRating, 'load', unitSys, 0)} ${u.load}</td><td>${chip(stStruct)}</td></tr>
            <tr><td>Reducer loading &mdash; existing counterbalance (${esc(tr.xdiagBalanceTier || tr.balanceStatus || '')})</td><td class="num">${tr.reducerLoadingPct.toFixed(1)}%</td><td class="num">${f(unitObj.reducerRating, 'torque', unitSys, 0)} ${u.torque}</td><td>${chip(stRed)}</td></tr>
            <tr><td>Reducer loading &mdash; in balance</td><td class="num">${ib.reducerLoadingPct.toFixed(1)}%</td><td class="num">${f(unitObj.reducerRating, 'torque', unitSys, 0)} ${u.torque}</td><td>${chip(stRedB)}</td></tr>
            <tr><td>Rod string &mdash; highest section loading</td><td class="num">${maxRodPct.toFixed(1)}%</td><td class="num">Service factor ${esc(String(cs.rods.serviceFactor || 0.9))}</td><td>${chip(stRod)}</td></tr>
            <tr><td>Prime mover load</td><td class="num">${es.motorLoadPct.toFixed(1)}%</td><td class="num">${esc(er.motorSpec.id)}</td><td>${chip(stMot)}</td></tr>
            <tr><td>Cyclic load factor</td><td class="num">${tr.clf.toFixed(3)}</td><td class="num">&mdash;</td><td>&mdash;</td></tr>
          </tbody>
        </table>
        <div class="rp-note">Indicator rule: OK &lt; 90% &nbsp;|&nbsp; WATCH 90&ndash;100% &nbsp;|&nbsp; OVER &gt; 100% of the rating shown.</div>

        ${ex && (ex.categories || []).length ? `
        <div class="rp-sec-hdr">GRoD 2.0 Expert Design Score &mdash; Grade ${esc(ex.grade)} (${ex.totalScorePct.toFixed(1)}%)</div>
        <table class="rp-data-tbl rp-score-tbl">
          <tbody>
            ${(ex.categories || []).map((c) => `<tr><td style="width:34%">${esc(c.label)}</td><td class="num" style="width:9%"><b>${c.score.toFixed(0)}</b></td><td style="width:22%"><span class="rp-bar"><i style="width:${Math.max(0, Math.min(100, c.score))}%"></i></span></td><td>${esc(cleanTxt(c.summary || (typeof c.valPct === 'number' ? `${c.valPct.toFixed(1)}%` : String(c.valPct || ''))))}</td></tr>`).join('')}
          </tbody>
        </table>` : ''}

        <div class="rp-sec-hdr">Key Findings &amp; Alerts</div>
        ${findings.length ? `<ul class="rp-findings">${findings.map((x) => `<li>${x}</li>`).join('')}</ul>` : '<div class="rp-note">No verification alerts were raised for this case.</div>'}

        <div class="rp-sec-hdr">Report Contents</div>
        <div class="rp-toc">Wellbore &amp; surface-unit schematic &middot; System performance &amp; reducer loading &middot; Rod loading at special depths &middot; Electric &amp; power summary &middot; Dynamometer card &amp; reducer torque &middot; Motor current, power factor &amp; kW &middot; Axial load &amp; buckling &middot; Input data summary</div>

        <table class="rp-sign-tbl">
          <tr><td>Prepared by<br/><b>${esc(meta.analyst || '')}</b></td><td>Reviewed by<br/>&nbsp;</td><td>Approved by<br/>&nbsp;</td><td>Date<br/>&nbsp;</td></tr>
        </table>
      ${pageClose}
`;

    return `
      ${summaryPage}
      <!-- PAGE 1: WELLBORE & SURFACE UNIT SYSTEM SCHEMATIC -->
      ${pageOpen('WELLBORE & SURFACE UNIT SYSTEM SCHEMATIC')}
        <div class="rp-plot-wrap" style="margin-top:4px;">${svgWellboreSketch}</div>
      ${pageClose}

      <!-- PAGE 2: SYSTEM PERFORMANCE SUMMARY -->
      ${pageOpen('PREDICTION OF ROD PUMPING SYSTEM PERFORMANCE')}

        ${res.expertScore ? `
        <div class="rp-sec-hdr">GRoD 2.0 EXPERT DESIGN SCORE &amp; VERIFICATION &mdash; <span>Grade ${esc(res.expertScore.grade)} (${res.expertScore.totalScorePct.toFixed(1)}%)</span></div>
        <table class="rp-data-tbl" style="margin-bottom:8px;">
          <thead><tr><th style="text-align:left">Design Criterion</th><th style="text-align:right">Score (/100)</th><th style="text-align:left">Summary / Utilization</th></tr></thead>
          <tbody>
            ${(res.expertScore.categories || []).map((c) => `<tr><td>${esc(c.label)}</td><td class="num"><b>${c.score.toFixed(0)}</b></td><td>${esc(cleanTxt(c.summary || `${c.valPct.toFixed(1)}%`))}</td></tr>`).join('')}
          </tbody>
        </table>
        <div style="font-size:10px;color:#334155;margin-bottom:8px;">
          <b>Max Rec. Speed:</b> ${Number.isFinite(res.expertScore.maxRecSpm) ? res.expertScore.maxRecSpm.toFixed(1) : '-'} SPM &nbsp;|&nbsp;
          <b>Fluid Velocity Past Plunger:</b> ${Number.isFinite(res.expertScore.fluidVelocityFtS) ? res.expertScore.fluidVelocityFtS.toFixed(2) : '-'} ft/s
          ${(res.expertScore.verifications || []).length > 0 ? `<br/><b>Verification Alerts:</b> ${(res.expertScore.verifications || []).map((v) => `[${esc(v.code)}] ${esc(cleanTxt(v.msg))}`).join(' | ')}` : ''}
        </div>
        ` : ''}

        ${ws.gibbsDiagnosis ? `
        <div class="rp-sec-hdr">XDIAG DOWNHOLE CARD DIAGNOSTIC ADVISORY &mdash; <span>${esc(ws.gibbsDiagnosis)}</span></div>
        <div style="font-size:10px;color:#334155;margin-bottom:8px;">
          ${ws.xdPipFromLinesPsia != null ? `<b>Est. PIP from V1/V2/H3/H4 Box:</b> ${f(ws.xdPipFromLinesPsia, 'pressure', unitSys, 0)} psia &nbsp;|&nbsp; ` : ''}
          ${(ws.expertMessages || []).map((m) => `[${esc(m.code)}] ${esc(cleanTxt(m.msg))}`).join(' | ')}
        </div>
        ` : ''}

        <div class="rp-sec-hdr">PRIME MOVER</div>
        <table class="rp-kv-tbl">
          <tr><td><b>Mfgr and Type:</b></td><td colspan="3">${esc(er.motorSpec.id)} (${er.motorSpec.lineFrequencyHz || 60}Hz, ${er.motorSpec.ratedVolts}V, ${er.motorSpec.ampsRated.toFixed(0)}A ${er.motorSpec.ratedAmpsSource || 'estimated'})</td></tr>
          <tr><td>Max Speed (rpm):</td><td class="num">${es.maxMotorRPM.toFixed(0)}</td><td>Speed Variation (%):</td><td class="num">${es.speedVariationPct.toFixed(1)}</td></tr>
          <tr><td>Min Speed (rpm):</td><td class="num">${es.minMotorRPM.toFixed(0)}</td><td>Cyclic Load Factor:</td><td class="num">${tr.clf.toFixed(3)}</td></tr>
          <tr><td>Power Required (${u.power}):</td><td class="num">${f(primePowerRequiredHP, 'power', unitSys, 2)}</td><td>Peak Regenerative Power (${u.power}):</td><td class="num">-${f(es.peakRegenHP, 'power', unitSys, 2)}</td></tr>
          <tr><td>Motor Load (% of Rating):</td><td class="num">${motorPowerLoadPct.toFixed(1)}</td><td>Prime Mover Output (${u.power}):</td><td class="num">${f(es.primeMoverOutputHP, 'power', unitSys, 2)}</td></tr>
          <tr><td>Sheave Ratio (Unit / Prime Mover):</td><td class="num">${er.sheaveRatio.toFixed(3)}</td><td>Overall Speed Ratio:</td><td class="num">${er.osr.toFixed(1)}</td></tr>
        </table>

        <div class="rp-sec-hdr">PUMPING UNIT</div>
        <table class="rp-kv-tbl">
          <tr><td><b>Mfgr and Type:</b></td><td colspan="3">${esc(unitObj.name)} (${rotStr})</td></tr>
          <tr><td>Actual Max Load (${u.load}):</td><td class="num">${f(ws.pprl, 'load', unitSys, 0)}</td><td>Actual Min Load (${u.load}):</td><td class="num">${f(ws.mprl, 'load', unitSys, 0)}</td></tr>
          <tr><td>Average Pumping Speed (SPM):</td><td class="num">${cs.pump.spm.toFixed(2)}</td><td>Max Load (% of Rating):</td><td class="num">${structPct.toFixed(1)}</td></tr>
          <tr><td>Polished Rod Power (${u.power}):</td><td class="num">${f(ws.prhp, 'power', unitSys, 2)}</td><td>Unit &amp; Drive Train Loss (${u.power}):</td><td class="num">${f(es.unitDriveTrainLossHP, 'power', unitSys, 2)}</td></tr>
          <tr><td>Computed Surface Stroke (${u.smallLen}):</td><td class="num">${f(ws.surfaceStrokeIn, 'smallLen', unitSys, 1)}</td><td>Structural Rating (${u.load}):</td><td class="num">${f(unitObj.structureRating, 'load', unitSys, 0)}</td></tr>
        </table>

        <div class="rp-sec-hdr">SUMMARY OF REDUCER LOADING &mdash; <span>${esc(tr.xdiagBalanceTier || tr.balanceStatus)}</span></div>
        <table class="rp-data-tbl">
          <thead>
            <tr><th style="text-align:left">Reducer Metric (${u.torque})</th><th>EXISTING</th><th>IN BALANCE</th></tr>
          </thead>
          <tbody>
            <tr><td>Max Torque (${u.torque})</td><td class="num">${f(tr.peakTorqueMInLbf, 'torque', unitSys, 1)}</td><td class="num">${f(ib.peakTorqueMInLbf, 'torque', unitSys, 1)}</td></tr>
            <tr><td>Min Torque (${u.torque})</td><td class="num">${f(tr.minTorqueM, 'torque', unitSys, 1)}</td><td class="num">${f(ib.minTorqueM, 'torque', unitSys, 1)}</td></tr>
            <tr><td>${cbalMetricLabel}</td><td class="num">${fmtCBal(tr)}</td><td class="num">${fmtCBal(ib)}</td></tr>
            <tr><td>Counterbalance Effect Peak (X100 ${u.load})</td><td class="num">${cbeExistX100.toFixed(2)} (${f(tr.cbeLbs, 'load', unitSys, 0)})</td><td class="num">${cbeBalX100.toFixed(2)} (${f(ib.cbeLbs, 'load', unitSys, 0)})</td></tr>
            <tr><td>CBE90 at 90&deg; Crank (${u.load})</td><td class="num">${f(tr.cbe90ExistLb ?? tr.cbeLbs, 'load', unitSys, 0)}</td><td class="num">${f(tr.cbe90BalLb ?? ib.cbeLbs, 'load', unitSys, 0)}</td></tr>
            <tr><td>Percent of Reducer Rating (%) [Rating: ${f(unitObj.reducerRating, 'torque', unitSys, 0)}]</td><td class="num">${tr.reducerLoadingPct.toFixed(1)}%</td><td class="num">${ib.reducerLoadingPct.toFixed(1)}%</td></tr>
          </tbody>
        </table>

        <div class="rp-sec-hdr">ROD LOADING</div>
        <table class="rp-data-tbl">
          <thead><tr><th>#</th><th>Grade</th><th>Diameter (${u.smallLen})</th><th>Length (${u.depth})</th><th>Modulus (${u.modulus})</th><th>Rod Loading (%)</th></tr></thead>
          <tbody>
            ${rl.details.map((d) => `<tr><td>${d.taperIndex}</td><td>${esc(d.gradeName)}</td><td class="num">${f(d.diameter, 'smallLen', unitSys, 3)}</td><td class="num">${f(d.length, 'depth', unitSys, 0)}</td><td class="num">${f(d.modulus, 'modulus', unitSys, 1)}</td><td class="num">${d.loadingPct.toFixed(1)}%</td></tr>`).join('')}
          </tbody>
        </table>
        <div class="rp-grid-2" style="margin-top:5px;">
          <table class="rp-kv-tbl">
            <tr><td>Max Stress (surf.) (${u.stress}):</td><td class="num">${f(rl.details[0]?.smax || 0, 'stress', unitSys, 0)}</td></tr>
            <tr><td>Min Stress (surf.) (${u.stress}):</td><td class="num">${f(rl.details[0]?.smin || 0, 'stress', unitSys, 0)}</td></tr>
            <tr><td>Allowable Stress (${u.stress}):</td><td class="num">${f(rl.details[0]?.sAllow || 0, 'stress', unitSys, 0)}</td></tr>
          </table>
          <table class="rp-data-tbl">
            <thead><tr><th colspan="4">ROD LOADING AT SURFACE AS % OF RATING</th></tr>${sfHeader}</thead>
            <tbody>${renderSfRows(topMat)}</tbody>
          </table>
        </div>

        <div class="rp-sec-hdr">DOWNHOLE PERFORMANCE &amp; OTHER BASIC DATA</div>
        <table class="rp-data-tbl">
          <thead><tr><th></th><th>Stroke (${u.smallLen})</th><th>${u.flow} at 100% eff.</th><th>${u.flow} at ${pumpEffPct.toFixed(0)}% eff.</th></tr></thead>
          <tbody>
            <tr><td><b>Gross:</b></td><td class="num">${f(ws.grossPumpStrokeIn, 'smallLen', unitSys, 1)}</td><td class="num">${f(ws.grossCapacityBPD * ((motor.runtimeHours || 24) / 24), 'flow', unitSys, 0)} (${motor.runtimeHours || 24}h/d)</td><td class="num">${f(ws.grossCapacityBPD * (pumpEffPct / 100) * ((motor.runtimeHours || 24) / 24), 'flow', unitSys, 0)}</td></tr>
            <tr><td><b>Net:</b></td><td class="num">${f(ws.netPumpStrokeIn, 'smallLen', unitSys, 1)}</td><td class="num">${f(bpdAt100, 'flow', unitSys, 0)} (${motor.runtimeHours || 24}h/d)</td><td class="num">${f(bpdAtEff, 'flow', unitSys, 0)}</td></tr>
          </tbody>
        </table>
        <table class="rp-kv-tbl" style="margin-top:4px;">
          <tr><td>Tubing Stretch (${u.smallLen}):</td><td class="num">${f(ws.tubingStretchIn, 'smallLen', unitSys, 2)}</td><td>Lost Displacement (${u.flow}):</td><td class="num">${f(ws.lostDisplacementBPD, 'flow', unitSys, 1)}</td></tr>
          <tr><td>Loss Along Rod String (${u.power}):</td><td class="num">${f(ws.lossAlongRodStringHP, 'power', unitSys, 2)}</td><td>Pump Power (${u.power}):</td><td class="num">${f(ws.pumpHP, 'power', unitSys, 2)}</td></tr>
          <tr><td>Tubing Size:</td><td class="num">${esc(tubObj.name)}</td><td>Tubing Anchor (${u.depth}):</td><td class="num">${f(well.tubingAnchorDepth, 'depth', unitSys, 0)}</td></tr>
          <tr><td>Pump Spacing Guide (${u.smallLen}):</td><td class="num">${f(ws.spacingGuideIn, 'smallLen', unitSys, 0)}</td><td>Pump Fillage (%):</td><td class="num">${ws.fillagePct.toFixed(0)}%</td></tr>
          <tr><td>Fo/S/Kr (API):</td><td class="num">${api ? api.Fo_Sk.toFixed(3) : '-'}</td><td>N/No' (API):</td><td class="num">${api ? api.N_Nop.toFixed(3) : '-'}</td></tr>
          <tr><td>Buoyant Rod Weight (${u.load}):</td><td class="num">${f(ws.buoyantRodWeight, 'load', unitSys, 0)}</td><td>Fluid Load on Pump (${u.load}):</td><td class="num">${f(ws.fluidLoadW, 'load', unitSys, 0)}</td></tr>
          <tr><td>SV Load (${u.load}):</td><td class="num">${f(ws.svLoad, 'load', unitSys, 0)}</td><td>TV Load (${u.load}):</td><td class="num">${f(ws.tvLoad, 'load', unitSys, 0)}</td></tr>
        </table>
      ${pageClose}

      <!-- PAGE 2: ROD LOADING AT SPECIAL DEPTHS -->
      ${pageOpen('ROD LOADING AT SPECIAL DEPTHS (Top of Each Interval)')}
        ${rl.details.map((d) => `
          <div class="rp-interval-box">
            <div class="rp-sec-hdr">Interval ${d.taperIndex} &mdash; ${esc(d.gradeName)}</div>
            <div class="rp-grid-2">
              <table class="rp-kv-tbl">
                <tr><td>Rod Diameter (${u.smallLen}):</td><td class="num">${f(d.diameter, 'smallLen', unitSys, 3)}</td></tr>
                <tr><td>Depth (${u.depth}):</td><td class="num">${f(d.mdTop, 'depth', unitSys, 0)} &ndash; ${f(d.mdBottom, 'depth', unitSys, 0)}</td></tr>
                <tr><td>Rod Weight (${u.weightPerFt}):</td><td class="num">${f(d.weightPerFt, 'weightPerFt', unitSys, 3)}</td></tr>
                <tr><td>Max Stress (${u.stress}):</td><td class="num">${f(d.smax, 'stress', unitSys, 0)}</td></tr>
                <tr><td>Min Stress (${u.stress}):</td><td class="num">${f(d.smin, 'stress', unitSys, 0)}</td></tr>
                <tr><td>Min Stress at Bottom (${u.stress}):</td><td class="num">${f(d.minStressBottomPsi, 'stress', unitSys, 0)}</td></tr>
              </table>
              <table class="rp-data-tbl">
                <thead><tr><th colspan="4">ROD LOADING AS % OF RATING</th></tr>${sfHeader}</thead>
                <tbody>${renderSfRows(d.sfMatrix)}</tbody>
              </table>
            </div>
          </div>
        `).join('')}
      ${pageClose}

      <!-- PAGE 3: ELECTRIC AND POWER SUMMARY -->
      ${pageOpen('ELECTRIC AND POWER SUMMARY')}
        <table class="rp-kv-tbl">
          <tr><td>Prime Mover Description:</td><td colspan="3">${esc(er.motorSpec.id)} (${er.motorSpec.ampsRated.toFixed(0)} Amps ${er.motorSpec.ratedAmpsSource || 'estimated'}, ${er.motorSpec.ratedVolts}V, ${er.motorSpec.lineFrequencyHz || 60}Hz)</td></tr>
          <tr><td>Output of Motor (${u.power}):</td><td class="num">${f(es.primeMoverOutputHP, 'power', unitSys, 2)}</td><td>Input to Motor True / Non-Detent (${u.power}):</td><td class="num">${f(es.inputHpNonDetent, 'power', unitSys, 2)}</td></tr>
          <tr><td>Input to Motor Detent (${u.power}):</td><td class="num">${f(es.inputHpDetent, 'power', unitSys, 2)}</td><td>Demand kW (Avg / Peak):</td><td class="num">${es.avgKw.toFixed(2)} / ${es.peakKw.toFixed(2)}</td></tr>
          <tr><td>Peak Upstroke Amps:</td><td class="num">${es.peakUpAmps.toFixed(1)}</td><td>Peak Downstroke Amps:</td><td class="num">${es.peakDnAmps.toFixed(1)}</td></tr>
          <tr><td>Thermal Current (amps):</td><td class="num">${es.rmsAmps.toFixed(1)}</td><td>Average Power Factor:</td><td class="num">${es.avgPF.toFixed(3)}</td></tr>
          <tr><td>Max Power Factor:</td><td class="num">${es.maxPF.toFixed(3)}</td><td>Min Power Factor:</td><td class="num">${es.minPF.toFixed(3)}</td></tr>
          <tr><td>Electrical CLF:</td><td class="num">${es.elecCLF.toFixed(4)}</td><td>Motor Load (% of Rated Amps):</td><td class="num">${es.motorLoadPct.toFixed(1)}%</td></tr>
          <tr><td>KVA (kilovolt amps):</td><td class="num">${es.kva.toFixed(1)}</td><td>Rated Voltage / Run Time:</td><td class="num">${er.motorSpec.ratedVolts} V / ${motor.runtimeHours || 24} h/d</td></tr>
        </table>

        <div class="rp-grid-2" style="margin-top:10px;">
          <div>
            <div class="rp-sec-hdr">Monthly Power Bills &amp; Lifting Cost</div>
            <table class="rp-data-tbl">
              <thead><tr><th>Cost ($/kWh)</th><th>Monthly Non-Detent ($)</th><th>Monthly Detent ($)</th><th>$/bbl/1000ft (Non-Det)</th><th>$/bbl/1000ft (Det)</th></tr></thead>
              <tbody>
                ${er.costMatrix.map((c) => `<tr><td class="num">$${c.rate.toFixed(2)}</td><td class="num">$${c.moNon.toFixed(0)}</td><td class="num">$${c.moDet.toFixed(0)}</td><td class="num">${c.cBblNon.toFixed(4)}</td><td class="num">${c.cBblDet.toFixed(4)}</td></tr>`).join('')}
              </tbody>
            </table>
          </div>
          <div>
            <div class="rp-sec-hdr">Fixed Capacitors for PF Correction</div>
            <table class="rp-data-tbl">
              <thead><tr><th>Max PF Desired</th><th>KVAR Required</th><th>Resulting Avg PF</th></tr></thead>
              <tbody>
                ${er.capacitorTable.map((c) => `<tr><td class="num">${c.maxPfDesired.toFixed(3)}</td><td class="num">${c.kvarRequired.toFixed(1)}</td><td class="num">${c.resultingAvgPF.toFixed(3)}</td></tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="rp-sec-hdr" style="margin-top:10px;">System Losses &amp; Efficiency Chain</div>
        <table class="rp-kv-tbl">
          <tr><td>Losses in Surface Unit &amp; Drive Train (${u.power}):</td><td class="num">${f(es.unitDriveTrainLossHP, 'power', unitSys, 2)}</td><td>Overall Surface Equipment Efficiency (%):</td><td class="num">${es.surfaceEquipEffPct.toFixed(1)}%</td></tr>
          <tr><td>Polished Rod Power (${u.power}):</td><td class="num">${f(ws.prhp, 'power', unitSys, 2)}</td><td>Motor Efficiency (%):</td><td class="num">${es.motorEffPct.toFixed(1)}%</td></tr>
          <tr><td>Losses Along Rod String (${u.power}):</td><td class="num">${f(ws.lossAlongRodStringHP, 'power', unitSys, 2)}</td><td>Rod String Efficiency (%):</td><td class="num">${ws.rodEfficiencyPct.toFixed(1)}%</td></tr>
          <tr><td>Useful Downhole Pump Output (${u.power}):</td><td class="num">${f(ws.pumpHP, 'power', unitSys, 2)}</td><td><b>Overall System Efficiency (%):</b></td><td class="num"><b>${es.overallSystemEffPct.toFixed(1)}%</b></td></tr>
        </table>
      ${pageClose}

      <!-- PAGE 4: DYNO & REDUCER TORQUE PLOTS (2 COMPACT PLOTS WITH HEADER) -->
      ${pageOpen('DYNAMOMETER CARD & REDUCER TORQUE')}
        <div class="rp-plot-wrap">${svgDyno}</div>
        <div class="rp-plot-wrap" style="margin-top:8px;">${svgTorque}</div>
      ${pageClose}

      <!-- PAGE 5: MOTOR ELECTRICAL CURVES -->
      ${pageOpen('MOTOR CURRENT, POWER FACTOR & kW INPUT')}
        <div class="rp-grid-2">
          <div class="rp-plot-wrap">${svgAmps}</div>
          <div class="rp-plot-wrap">${svgPF}</div>
        </div>
        <div class="rp-plot-wrap" style="margin-top:10px;">${svgKW}</div>
      ${pageClose}

      <!-- PAGE 6: AXIAL LOAD & BUCKLING TENDENCY -->
      ${pageOpen('AXIAL LOAD & BUCKLING TENDENCY')}
        <div class="rp-grid-2">
          <div>${svgAxial}</div>
          <div>${svgBuck}</div>
        </div>
        <div class="rp-sec-hdr" style="margin-top:6px;">True Load vs. Effective Load by Interval (Solid = True, Dashed = Effective)</div>
        <table class="rp-data-tbl">
          <thead><tr><th>Rod Type / Diam</th><th>True Max</th><th>True Min</th><th>Max Stress</th><th>Min Stress</th><th>Eff. Max</th><th>Eff. Min</th><th>Eff. %</th></tr></thead>
          <tbody>
            ${rl.details.map((d) => `<tr>
              <td>${d.taperIndex}. ${esc(d.gradeName)} (${f(d.diameter, 'smallLen', unitSys, 3)}")</td>
              <td class="num">${f(d.trueMaxLoad ?? d.maxLoad, 'load', unitSys, 0)}</td>
              <td class="num">${f(d.trueMinLoad ?? d.minLoad, 'load', unitSys, 0)}</td>
              <td class="num">${f(d.smax, 'stress', unitSys, 0)}</td>
              <td class="num">${f(d.smin, 'stress', unitSys, 0)}</td>
              <td class="num">${f(d.effMaxLoad, 'load', unitSys, 0)}</td>
              <td class="num">${f(d.effMinLoad, 'load', unitSys, 0)}</td>
              <td class="num">${d.effLoadingPct.toFixed(0)}%</td>
            </tr>`).join('')}
          </tbody>
        </table>
        <table class="rp-kv-tbl" style="margin-top:6px;">
          <tr><td>Max Buckling (${u.load}):</td><td class="num">${f(bs.maxBucklingLb || 0, 'load', unitSys, 0)}</td><td>Location of Max Buckling (${u.depth}):</td><td class="num">${f(bs.maxBucklingMD || 0, 'depth', unitSys, 0)}</td></tr>
          <tr><td>Buckling Starts at (${u.depth}):</td><td class="num">${bs.bucklingStartMD != null ? f(bs.bucklingStartMD, 'depth', unitSys, 0) : 'None'}</td>
              <td><b>Neutral Point (Buoyancy):</b></td><td class="num">${np ? `${f(np.md, 'depth', unitSys, 0)} ${u.depth} (${f(np.diam, 'smallLen', unitSys, 3)}")` : 'Below Pump (All Tension)'}</td></tr>
        </table>
      ${pageClose}

      <!-- PAGE 7: INPUT DATA SUMMARY, ROD SCHEDULE & DEVIATION SUMMARY -->
      ${pageOpen('INPUT DATA SUMMARY & WELLBORE PARAMETERS')}
        <div class="rp-grid-2">
          <div>
            <div class="rp-sec-hdr">Well, Pump &amp; Fluid Data</div>
            <table class="rp-kv-tbl">
              <tr><td>Pump Depth / Perf (${u.depth}):</td><td class="num">${f(well.pumpDepth, 'depth', unitSys, 0)} / ${perfRangeText}</td></tr>
              <tr><td>Plunger Diameter / Eff:</td><td class="num">${f(pump.diameter, 'smallLen', unitSys, 3)} ${u.smallLen} / ${pumpEffPct.toFixed(0)}%</td></tr>
              <tr><td>Design SPM / Fillage:</td><td class="num">${cs.pump.spm.toFixed(2)} SPM / ${ws.fillagePct.toFixed(0)}%</td></tr>
              <tr><td>Oil API / Water Cut:</td><td class="num">${(well.oilGravityAPI ?? 35).toFixed(1)} &deg;API / ${(well.waterCut ?? 0).toFixed(1)}%</td></tr>
              <tr><td>Water SG / Tubing Grad:</td><td class="num">${(well.waterSG ?? 1.02).toFixed(3)} / ${f(well.tubingGradient ?? 0.433, 'gradient', unitSys, 4)}</td></tr>
              <tr><td>Tubing / Casing Press (${u.pressure}):</td><td class="num">${f(well.tubingPressure ?? 50, 'pressure', unitSys, 1)} / ${f(well.casingPressure ?? 0, 'pressure', unitSys, 1)}</td></tr>
              <tr><td>Fluid Depth / PIP (${u.pressure}):</td><td class="num">${f(well.trueFluidDepth ?? well.pumpDepth * 0.8, 'depth', unitSys, 0)} ${u.depth} / ${f(well.pumpIntakePressure ?? 100, 'pressure', unitSys, 0)}</td></tr>
              <tr><td>Damping Factor (Up / Dn):</td><td class="num">${(damping.upstrokeDamping ?? 0.05).toFixed(3)} / ${(damping.downstrokeDamping ?? 0.15).toFixed(3)}</td></tr>
              <tr><td>Pump / Stuffing Box Fric (${u.load}):</td><td class="num">${f(pump.pumpFriction ?? 200, 'load', unitSys, 0)} / ${f(pump.stuffingBoxFriction ?? 100, 'load', unitSys, 0)}</td></tr>
              <tr><td>Pump / Buoy Adj / Coeff:</td><td class="num">${f(pump.pumpLoadAdj || 0, 'load', unitSys, 0)} / ${f(pump.buoyantWeightAdj || 0, 'load', unitSys, 0)} / ${(pump.pumpLoadCoeff ?? 5).toFixed(1)}</td></tr>
            </table>
          </div>
          <div>
            <div class="rp-sec-hdr">Unit Geometry &amp; Drive Data</div>
            <table class="rp-kv-tbl">
              <tr><td>Unit ID / Desc:</td><td class="num">${esc(unitObj.id)} (${esc(rotStr)})</td></tr>
              <tr><td>Crank Hole / Dim R (${u.smallLen}):</td><td class="num">${esc(cs.unit.crankHole || 'Hole 1')} / ${f(dimRVal, 'smallLen', unitSys, 2)}</td></tr>
              <tr><td>${cbalKVLabel}</td><td class="num">${cbalOptLabel} (${fmtCBal(tr)} ${cbalUnitLabel})</td></tr>
              <tr><td>Prime Mover / Speed Var:</td><td class="num">${esc(er.motorSpec.id)} (${motor.considerMotorSlip ? 'Varied' : 'Constant'})</td></tr>
              <tr><td>Motor / Unit Sheave:</td><td class="num">${f(er.motorSheaveDiam, 'smallLen', unitSys, 1)}" / ${f(er.unitSheaveDiam, 'smallLen', unitSys, 1)}"</td></tr>
              <tr><td>Service Factor / Elec Cost:</td><td class="num">${(rods.serviceFactor ?? 0.9).toFixed(1)} / ${(motor.electricCostCentsPerKwh ?? 10).toFixed(1)} &cent;/kWh</td></tr>
              <tr><td>Tubing Size / Anchor (${u.depth}):</td><td class="num">${esc(tubObj.name)} / ${f(well.tubingAnchorDepth || 0, 'depth', unitSys, 0)}</td></tr>
              <tr><td>Rod Coulomb Friction &mu;:</td><td class="num">${res.devAnalysis.isDeviated ? `&mu; = ${(rods.rodFrictionCoeff ?? 0.2).toFixed(2)}` : 'Vertical (0.00)'}</td></tr>
            </table>
          </div>
        </div>

        <div class="rp-sec-hdr" style="margin-top:8px;">Rod String / Taper Schedule</div>
        <table class="rp-data-tbl">
          <thead><tr><th>#</th><th>Grade</th><th>Diam (${u.smallLen})</th><th>Length (${u.depth})</th><th>Tensile (${u.stress})</th><th>Modulus (${u.modulus})</th><th>Weight (${u.weightPerFt})</th><th>Guide</th></tr></thead>
          <tbody>
            ${rl.details.map((d) => `<tr><td>${d.taperIndex}</td><td>${esc(d.gradeName)}</td><td class="num">${f(d.diameter, 'smallLen', unitSys, 3)}</td><td class="num">${f(d.length, 'depth', unitSys, 0)}</td><td class="num">${f(d.mts, 'stress', unitSys, 0)}</td><td class="num">${f(d.modulus, 'modulus', unitSys, 1)}</td><td class="num">${f(d.weightPerFt, 'weightPerFt', unitSys, 3)}</td><td>${esc(cs.rods.tapers[d.taperIndex - 1]?.guideType || 'N - NO')}</td></tr>`).join('')}
          </tbody>
        </table>

        ${res.devAnalysis.isDeviated ? `
          <div class="rp-sec-hdr" style="margin-top:8px;">Deviated Well Side-Load &amp; Rod Guide Recommendations</div>
          <table class="rp-kv-tbl">
            <tr><td>Max Inclination (&deg;):</td><td class="num">${res.devAnalysis.summary.maxInc.toFixed(1)}&deg;</td><td>Max Dogleg Severity (${u.dls}):</td><td class="num">${f(res.devAnalysis.summary.maxDLS, 'dls', unitSys, 2)}</td></tr>
            <tr><td>Max Side Load / Rod (${u.load}):</td><td class="num">${f(res.devAnalysis.summary.maxSideLoadPerRod, 'load', unitSys, 1)}</td><td>Total Coulomb Drag (${u.load}):</td><td class="num">${f(res.devAnalysis.summary.maxDragLb, 'load', unitSys, 0)}</td></tr>
            <tr><td>Survey Intervals Analyzed:</td><td class="num">${res.devAnalysis.stations.length}</td><td>Molded / Wheeled Guides Req.:</td><td class="num">${res.devAnalysis.summary.moldedCount} / ${res.devAnalysis.summary.wheeledCount}</td></tr>
          </table>
        ` : ''}

        <div class="rp-legal-note">
          <b>Engineering Notice:</b> Predictions in this report are generated by the GRoD 2.0 Wave-Equation, API RP 11L, 4-Bar Reducer Kinematics, and NEMA Motor Slip engine for comparative design evaluation. Actual field dynamometer cards and downhole pump conditions depend on downhole gas interference, fluid viscosity, and equipment condition.
        </div>

        <div class="rp-about">
          <img class="rp-about-avatar" src="../newIcon/about-avatar.svg" alt="Gamal Salama" />
          <div class="rp-about-body">
            <div class="rp-about-name">Gamal Salama <span>Petroleum Engineer &middot; Sucker-Rod Pumping</span></div>
            <div class="rp-about-desc">GRoD 2.0 &mdash; sucker-rod pumping design &amp; simulation studio: wave equation, API RP 11L, deviated wellbores, reducer torque &amp; counterbalance, motor slip, PVT/IPR and inverse Gibbs diagnostics.</div>
            <div class="rp-about-links"><a href="mailto:Gamal.Salama86@gmail.com">Gamal.Salama86@gmail.com</a> &nbsp;&middot;&nbsp; <a href="https://wa.me/201289630938">WhatsApp +20 128 963 0938</a></div>
          </div>
        </div>
      ${pageClose}
    `;
  }

  Object.assign(GRoD, { buildGRoDPdfReportHTML });
})(window.GRoD = window.GRoD || {});
