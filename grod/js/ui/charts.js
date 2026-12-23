(function (GRoD) {
  "use strict";
/**
 * GRoD Interactive Engineering SVG Chart Renderer
 * Draws Dyno Cards, Torque & Permissible Load, Electrical Curves, Axial/Buckling,
 * Side/Drag Load, 3D Wellbore Plan & Section, IPR, and Inverse Gibbs Diagnostic Overlay.
 */

const NS = 'http://www.w3.org/2000/svg';

function getChartTheme() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return {
    title: v('--chart-title', '#e6edf3'),
    grid: v('--chart-grid', '#1f2937'),
    tick: v('--chart-tick', '#8b9bb0'),
    border: v('--chart-border', '#334155'),
    label: v('--chart-label', '#94a3b8'),
    legend: v('--chart-legend', '#cbd5e1'),
    zero: v('--chart-zero', '#475569'),
    bg: v('--bg-input', '#0b0f14'),
  };
}

function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

function niceBounds(minV, maxV, padFrac = 0.08) {
  if (!Number.isFinite(minV) || !Number.isFinite(maxV)) return [0, 100];
  if (Math.abs(maxV - minV) < 1e-6) return [minV - 10, maxV + 10];
  const span = maxV - minV;
  return [minV - span * padFrac, maxV + span * padFrac];
}

function createSVG(container, width = 600, height = 340) {
  clear(container);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  container.appendChild(svg);
  return svg;
}

function addEl(parent, tag, attrs = {}, text = null) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== null) el.textContent = text;
  parent.appendChild(el);
  return el;
}

function drawGridAndAxes(svg, { W, H, pad, xMin, xMax, yMin, yMax, xLabel, yLabel, title, invertY = false }) {
  const th = getChartTheme();
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;
  const xMap = (x) => pad.l + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * pw;
  const yMap = (y) => {
    const f = (y - yMin) / Math.max(1e-9, yMax - yMin);
    return invertY ? (pad.t + f * ph) : (pad.t + (1 - f) * ph);
  };

  if (title) {
    addEl(svg, 'text', { x: W / 2, y: 16, fill: th.title, 'font-size': 12, 'font-weight': 700, 'text-anchor': 'middle' }, title);
  }

  // Gridlines (5 x 5)
  for (let i = 0; i <= 5; i++) {
    const fx = i / 5;
    const xPx = pad.l + fx * pw;
    const xVal = xMin + fx * (xMax - xMin);
    addEl(svg, 'line', { x1: xPx, y1: pad.t, x2: xPx, y2: pad.t + ph, stroke: th.grid, 'stroke-width': 1 });
    addEl(svg, 'text', { x: xPx, y: pad.t + ph + 15, fill: th.tick, 'font-size': 10, 'text-anchor': 'middle' }, xVal.toFixed(Math.abs(xMax - xMin) >= 50 ? 0 : 1));

    const fy = i / 5;
    const yPx = pad.t + fy * ph;
    const yVal = invertY ? (yMin + fy * (yMax - yMin)) : (yMax - fy * (yMax - yMin));
    addEl(svg, 'line', { x1: pad.l, y1: yPx, x2: pad.l + pw, y2: yPx, stroke: th.grid, 'stroke-width': 1 });
    addEl(svg, 'text', { x: pad.l - 6, y: yPx + 3, fill: th.tick, 'font-size': 10, 'text-anchor': 'end' }, yVal.toFixed(Math.abs(yMax - yMin) >= 50 ? 0 : 1));
  }

  // Border
  addEl(svg, 'rect', { x: pad.l, y: pad.t, width: pw, height: ph, fill: 'none', stroke: th.border, 'stroke-width': 1.2 });

  // Labels
  if (xLabel) addEl(svg, 'text', { x: pad.l + pw / 2, y: H - 6, fill: th.label, 'font-size': 10.5, 'text-anchor': 'middle' }, xLabel);
  if (yLabel) addEl(svg, 'text', { x: 13, y: pad.t + ph / 2, fill: th.label, 'font-size': 10.5, 'text-anchor': 'middle', transform: `rotate(-90 13 ${pad.t + ph / 2})` }, yLabel);

  return { xMap, yMap, pw, ph, th };
}

function attachHover(svg, { pad, pw, ph, xMin, xMax, yMin, yMax, invertY = false, tooltipEl, xName, yName }) {
  if (!tooltipEl) return;
  const chX = addEl(svg, 'line', { x1: 0, y1: pad.t, x2: 0, y2: pad.t + ph, stroke: '#64748b', 'stroke-dasharray': '3 3', visibility: 'hidden' });
  const chY = addEl(svg, 'line', { x1: pad.l, y1: 0, x2: pad.l + pw, y2: 0, stroke: '#64748b', 'stroke-dasharray': '3 3', visibility: 'hidden' });

  svg.addEventListener('mousemove', (ev) => {
    const rect = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    const sx = ((ev.clientX - rect.left) / rect.width) * vb.width;
    const sy = ((ev.clientY - rect.top) / rect.height) * vb.height;
    if (sx < pad.l || sx > pad.l + pw || sy < pad.t || sy > pad.t + ph) {
      chX.setAttribute('visibility', 'hidden');
      chY.setAttribute('visibility', 'hidden');
      return;
    }
    chX.setAttribute('x1', sx); chX.setAttribute('x2', sx); chX.setAttribute('visibility', 'visible');
    chY.setAttribute('y1', sy); chY.setAttribute('y2', sy); chY.setAttribute('visibility', 'visible');
    const xv = xMin + ((sx - pad.l) / pw) * (xMax - xMin);
    const fy = (sy - pad.t) / ph;
    const yv = invertY ? (yMin + fy * (yMax - yMin)) : (yMax - fy * (yMax - yMin));
    tooltipEl.textContent = `${xName}: ${xv.toFixed(2)}   |   ${yName}: ${yv.toFixed(1)}`;
  });
  svg.addEventListener('mouseleave', () => {
    chX.setAttribute('visibility', 'hidden');
    chY.setAttribute('visibility', 'hidden');
  });
}

function polylinePath(pts, xMap, yMap, close = false) {
  if (!pts || pts.length === 0) return '';
  let d = '';
  let penDown = false;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      penDown = false;
      continue;
    }
    d += `${penDown ? 'L' : 'M'} ${xMap(p.x).toFixed(1)} ${yMap(p.y).toFixed(1)} `;
    penDown = true;
  }
  if (close && d) d += 'Z';
  return d.trim();
}

/**
 * 1. Combined or Separate Dynamometer Cards (Surface + Downhole Pump + Reference Guides)
 */
let chartClipSeq = 1;

function renderDynoCard(container, tooltipEl, {
  seriesList, // [{ name, color, pts:[{x,y}], dashed }]
  guides = [], // [{ y, label, color }]
  markers = [], // [{ x, y, label, tooltip, color, dx, dy }]
  xLabel = 'Position (in)',
  yLabel = 'Load (lbf)',
  title = 'Dynamometer Card',
  yDomain = null,
}) {
  const W = 600, H = 350;
  const pad = { l: 64, r: 18, t: 28, b: 36 };
  const svg = createSVG(container, W, H);

  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const s of seriesList) {
    for (const p of s.pts) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      if (p.x < xMin) xMin = p.x;
      if (p.x > xMax) xMax = p.x;
      if (p.y < yMin) yMin = p.y;
      if (p.y > yMax) yMax = p.y;
    }
  }
  for (const g of guides) {
    if (g.y != null && Number.isFinite(g.y)) {
      if (g.y < yMin) yMin = g.y;
      if (g.y > yMax) yMax = g.y;
    }
    if (g.x != null && Number.isFinite(g.x)) {
      if (g.x < xMin) xMin = g.x;
      if (g.x > xMax) xMax = g.x;
    }
  }
  [xMin, xMax] = niceBounds(Math.min(0, xMin), xMax, 0.05);
  if (yDomain) {
    yMin = yDomain[0];
    yMax = yDomain[1];
  } else {
    [yMin, yMax] = niceBounds(Math.min(0, yMin), yMax, 0.08);
  }

  const ax = drawGridAndAxes(svg, { W, H, pad, xMin, xMax, yMin, yMax, xLabel, yLabel, title });

  const defs = addEl(svg, 'defs');
  const clipId = `dynoClip_${chartClipSeq++}`;
  const clipEl = addEl(defs, 'clipPath', { id: clipId });
  addEl(clipEl, 'rect', { x: pad.l, y: pad.t, width: ax.pw, height: ax.ph });
  const plotGroup = addEl(svg, 'g', { 'clip-path': `url(#${clipId})` });

  // Reference horizontal & vertical lines (Wrf, Wrf+Fo, Fo, V1, V2, H3, H4)
  for (const g of guides) {
    if (g.y != null && Number.isFinite(g.y)) {
      const yy = ax.yMap(g.y);
      addEl(plotGroup, 'line', { x1: pad.l, y1: yy, x2: pad.l + ax.pw, y2: yy, stroke: g.color || '#64748b', 'stroke-width': 1, 'stroke-dasharray': '5 4' });
      addEl(plotGroup, 'text', { x: pad.l + ax.pw - 4, y: yy - 4, fill: g.color || '#94a3b8', 'font-size': 9.5, 'text-anchor': 'end' }, g.label);
    } else if (g.x != null && Number.isFinite(g.x)) {
      const xx = ax.xMap(g.x);
      addEl(plotGroup, 'line', { x1: xx, y1: pad.t, x2: xx, y2: pad.t + ax.ph, stroke: g.color || '#94a3b8', 'stroke-width': 1, 'stroke-dasharray': '4 3' });
      addEl(plotGroup, 'text', { x: xx + 3, y: pad.t + ax.ph - 6, fill: g.color || '#94a3b8', 'font-size': 9.5, 'text-anchor': 'start' }, g.label);
    }
  }

  // Draw curves + legend
  let legX = pad.l + 8;
  for (const s of seriesList) {
    const hasPts = (s.pts || []).some((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
    if (!hasPts) continue;
    addEl(plotGroup, 'path', {
      d: polylinePath(s.pts, ax.xMap, ax.yMap, s.close !== false),
      fill: s.fill || 'none',
      stroke: s.color,
      'stroke-width': s.width || 2.2,
      'stroke-dasharray': s.dashed ? '6 3' : 'none',
    });
    // Legend item (outside clip so always visible at top)
    addEl(svg, 'rect', { x: legX, y: pad.t + 6, width: 12, height: 3, fill: s.color });
    addEl(svg, 'text', { x: legX + 16, y: pad.t + 11, fill: ax.th.legend, 'font-size': 10 }, s.name);
    legX += 16 + s.name.length * 6.2 + 14;
  }

  // Point markers (e.g., TVC, SVO, SVC, TVO valve event points)
  if (markers && markers.length > 0) {
    const markerLayer = addEl(svg, 'g', { class: 'dyno-markers' });
    for (const m of markers) {
      if (!m || !Number.isFinite(m.x) || !Number.isFinite(m.y)) continue;
      const mx = ax.xMap(m.x);
      const my = ax.yMap(m.y);
      const g = addEl(markerLayer, 'g', {});
      if (m.tooltip) addEl(g, 'title', {}, m.tooltip);
      addEl(g, 'circle', {
        cx: mx.toFixed(1),
        cy: my.toFixed(1),
        r: 6.5,
        fill: ax.th.bg,
        'fill-opacity': 0.85,
      });
      addEl(g, 'circle', {
        cx: mx.toFixed(1),
        cy: my.toFixed(1),
        r: 4.5,
        fill: m.color || '#ffffff',
        stroke: ax.th.bg,
        'stroke-width': 1.4,
      });
      if (m.label) {
        const textW = Math.max(26, m.label.length * 6.4 + 10);
        const pillH = 15;
        let lx = mx + (m.dx || 0) - textW / 2;
        let ly = my + (m.dy != null ? m.dy : -16) - pillH / 2;
        lx = Math.max(pad.l + 3, Math.min(pad.l + ax.pw - textW - 3, lx));
        ly = Math.max(pad.t + 17, Math.min(pad.t + ax.ph - pillH - 3, ly));
        addEl(g, 'line', {
          x1: mx.toFixed(1),
          y1: my.toFixed(1),
          x2: (lx + textW / 2).toFixed(1),
          y2: (ly + pillH / 2).toFixed(1),
          stroke: m.color || '#cbd5e1',
          'stroke-width': 1,
          'stroke-opacity': 0.75,
        });
        addEl(g, 'rect', {
          x: lx.toFixed(1),
          y: ly.toFixed(1),
          width: textW.toFixed(1),
          height: pillH,
          rx: 4,
          fill: ax.th.bg,
          'fill-opacity': 0.92,
          stroke: m.color || '#cbd5e1',
          'stroke-width': 1.1,
        });
        addEl(g, 'text', {
          x: (lx + textW / 2).toFixed(1),
          y: (ly + 11).toFixed(1),
          fill: m.color || '#f8fafc',
          'font-size': 9.5,
          'font-weight': 700,
          'text-anchor': 'middle',
        }, m.label);
      }
    }
  }

  attachHover(svg, { pad, pw: ax.pw, ph: ax.ph, xMin, xMax, yMin, yMax, tooltipEl, xName: xLabel, yName: yLabel });
}

/**
 * 2. Multi-Series X-Y Line Chart (Torque, Electrical, IPR, SPM Sweep)
 */
function renderLineChart(container, tooltipEl, {
  seriesList, // [{ name, color, pts:[{x,y}], dashed }]
  hLines = [],
  vLines = [],
  markers = [], // [{ x, y, label, color }]
  xLabel = '',
  yLabel = '',
  title = '',
  invertY = false,
  xDomain = null,
  yDomain = null,
}) {
  const W = 600, H = 330;
  const pad = { l: 64, r: 18, t: 28, b: 36 };
  const svg = createSVG(container, W, H);

  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const s of seriesList) {
    for (const p of s.pts) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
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
  if (xDomain) { xMin = xDomain[0]; xMax = xDomain[1]; } else [xMin, xMax] = niceBounds(xMin, xMax, 0.03);
  if (yDomain) { yMin = yDomain[0]; yMax = yDomain[1]; } else [yMin, yMax] = niceBounds(yMin, yMax, 0.08);

  const ax = drawGridAndAxes(svg, { W, H, pad, xMin, xMax, yMin, yMax, xLabel, yLabel, title, invertY });

  // Zero axis if in range
  if (yMin < 0 && yMax > 0) {
    const zy = ax.yMap(0);
    addEl(svg, 'line', { x1: pad.l, y1: zy, x2: pad.l + ax.pw, y2: zy, stroke: ax.th.zero, 'stroke-width': 1 });
  }

  for (const h of hLines) {
    const yy = ax.yMap(h.y);
    addEl(svg, 'line', { x1: pad.l, y1: yy, x2: pad.l + ax.pw, y2: yy, stroke: h.color || '#ef4444', 'stroke-width': 1.2, 'stroke-dasharray': '5 4' });
    addEl(svg, 'text', { x: pad.l + 6, y: yy - 4, fill: h.color || '#ef4444', 'font-size': 9.5 }, h.label);
  }
  for (const v of vLines) {
    const xx = ax.xMap(v.x);
    addEl(svg, 'line', { x1: xx, y1: pad.t, x2: xx, y2: pad.t + ax.ph, stroke: v.color || '#f59e0b', 'stroke-width': 1.2, 'stroke-dasharray': '4 3' });
    addEl(svg, 'text', { x: xx + 4, y: pad.t + 14, fill: v.color || '#f59e0b', 'font-size': 9.5 }, v.label);
  }

  let legX = pad.l + 8;
  for (const s of seriesList) {
    const clean = (s.pts || []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    if (clean.length >= 2) {
      addEl(svg, 'path', {
        d: polylinePath(clean, ax.xMap, ax.yMap, false),
        fill: 'none',
        stroke: s.color,
        'stroke-width': s.width || 2,
        'stroke-dasharray': s.dashed ? '5 3' : 'none',
      });
    }
    if (s.name) {
      addEl(svg, 'rect', { x: legX, y: pad.t + 6, width: 12, height: 3, fill: s.color });
      addEl(svg, 'text', { x: legX + 16, y: pad.t + 11, fill: ax.th.legend, 'font-size': 10 }, s.name);
      legX += 16 + s.name.length * 6.0 + 14;
    }
  }

  for (const m of markers) {
    const cx = ax.xMap(m.x), cy = ax.yMap(m.y);
    addEl(svg, 'circle', { cx, cy, r: 5, fill: m.color || '#f59e0b', stroke: ax.th.bg, 'stroke-width': 1.5 });
    addEl(svg, 'text', { x: cx + 8, y: cy - 6, fill: m.color || '#f59e0b', 'font-size': 10, 'font-weight': 700 }, m.label);
  }

  attachHover(svg, { pad, pw: ax.pw, ph: ax.ph, xMin, xMax, yMin, yMax, invertY, tooltipEl, xName: xLabel, yName: yLabel });
}

  Object.assign(GRoD, { renderDynoCard, renderLineChart });
})(window.GRoD = window.GRoD || {});
