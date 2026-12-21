/**
 * GSDyno-Suite — Gearbox & Permissible Load Charts (js/gb_charts.js)
 * Renders:
 *  1) Surface Load vs Position with Permissible Load Boundaries (Perm-Up / Perm-Dn)
 *  2) Net Torque vs Crank Angle (GB Current, GB Optimized, CBE-Existing, Well Load, GB Rating)
 * Includes interactive crosshair + hover/touch tooltips.
 */
(function (root) {
  'use strict';

  const GSDyno = (root.GSDyno = root.GSDyno || {});

  let chartLoadPosState = null;
  let chartTorqueState = null;

  function resizeOverlayCanvas(overlayId, rect, dpr) {
    const overlay = document.getElementById(overlayId);
    if (!overlay) return;
    overlay.width = rect.width * dpr;
    overlay.height = rect.height * dpr;
    const octx = overlay.getContext('2d');
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.scale(dpr, dpr);
  }

  function nearestByKey(arr, targetX, keyFn) {
    if (!arr || !arr.length) return null;
    let lo = 0;
    let hi = arr.length - 1;
    if (targetX <= keyFn(arr[0])) return arr[0];
    if (targetX >= keyFn(arr[hi])) return arr[hi];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (keyFn(arr[mid]) < targetX) lo = mid;
      else hi = mid;
    }
    return targetX - keyFn(arr[lo]) <= keyFn(arr[hi]) - targetX ? arr[lo] : arr[hi];
  }

  function drawChartLoadPos(canvasId, overlayId, positions, loads, split, results, structLoad) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !positions.length || !loads.length) return;
    const ctx = canvas.getContext('2d');
    const dpr = root.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    resizeOverlayCanvas(overlayId, rect, dpr);

    const m = { top: 28, right: 112, bottom: 38, left: 62 };
    const cw = w - m.left - m.right;
    const ch = h - m.top - m.bottom;

    const minX = Math.min(...positions);
    const maxX = Math.max(...positions);
    const spanX = maxX - minX || 1;
    const rawMinY = Math.min(...loads);
    const rawMaxY = Math.max(...loads);
    const bucketW = 0.5;

    function buildBoundary(rows) {
      const buckets = new Map();
      rows.forEach((r) => {
        if (structLoad && Math.abs(r.permLoad) > structLoad * 1.5) return;
        const b = Math.round(r.prPos / bucketW);
        const cur = buckets.get(b);
        if (cur === undefined || r.permLoad < cur) buckets.set(b, r.permLoad);
      });
      return Array.from(buckets.entries())
        .map(([b, val]) => ({ pos: b * bucketW, val }))
        .sort((a, b) => a.pos - b.pos);
    }

    const upBoundary = results ? buildBoundary(results.filter((r) => r.isUp)) : [];
    const dnBoundary = results ? buildBoundary(results.filter((r) => !r.isUp)) : [];
    const boundaryVals = [...upBoundary, ...dnBoundary].map((p) => p.val);

    const combinedMax = Math.max(rawMaxY, ...(boundaryVals.length ? boundaryVals : [rawMaxY]));
    const padY = (combinedMax - Math.min(0, rawMinY)) * 0.08;
    const capMax = structLoad ? structLoad * 1.5 : Infinity;
    const minY = 0;
    const maxY = Math.max(100, Math.min(capMax, combinedMax + padY));

    const toX = (pos) => m.left + ((pos - minX) / spanX) * cw;
    const toY = (val) => m.top + ch - ((val - minY) / (maxY - minY)) * ch;

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
      const y = m.top + (ch * i) / 5;
      ctx.beginPath();
      ctx.moveTo(m.left, y);
      ctx.lineTo(m.left + cw, y);
      ctx.stroke();
      const x = m.left + (cw * i) / 5;
      ctx.beginPath();
      ctx.moveTo(x, m.top);
      ctx.lineTo(x, m.top + ch);
      ctx.stroke();
    }

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(m.left, m.top);
    ctx.lineTo(m.left, m.top + ch);
    ctx.lineTo(m.left + cw, m.top + ch);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px ui-monospace, monospace';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 5; i++) {
      const val = minY + (maxY - minY) * (1 - i / 5);
      ctx.fillText(val.toFixed(0), m.left - 6, m.top + (ch * i) / 5 + 4);
    }

    ctx.textAlign = 'center';
    for (let i = 0; i <= 5; i++) {
      const val = minX + (spanX * i) / 5;
      ctx.fillText(val.toFixed(1), m.left + (cw * i) / 5, m.top + ch + 18);
    }

    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('Position (in)', m.left + cw / 2, h - 5);
    ctx.save();
    ctx.translate(14, m.top + ch / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('Load (lb)', 0, 0);
    ctx.restore();

    const upPts = (split.upstroke || []).slice().sort((a, b) => a.position - b.position);
    if (upPts.length) {
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      ctx.beginPath();
      upPts.forEach((p, i) => {
        const x = toX(p.position);
        const y = toY(p.load);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    const dnPts = (split.downstroke || []).slice().sort((a, b) => b.position - a.position);
    if (dnPts.length) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      ctx.beginPath();
      dnPts.forEach((p, i) => {
        const x = toX(p.position);
        const y = toY(p.load);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    const lx = m.left + cw + 8;
    let ly = m.top + 12;
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'left';

    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + 16, ly);
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('Upstroke', lx + 20, ly + 4);
    ly += 16;

    ctx.strokeStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + 16, ly);
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('Downstroke', lx + 20, ly + 4);
    ly += 16;

    if (results) {
      function drawSmoothCurve(pts) {
        if (pts.length < 2) return;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 0; i < pts.length - 1; i++) {
          const p0 = pts[i === 0 ? 0 : i - 1];
          const p1 = pts[i];
          const p2 = pts[i + 1];
          const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];
          const cp1x = p1.x + (p2.x - p0.x) / 6;
          const cp1y = p1.y + (p2.y - p0.y) / 6;
          const cp2x = p2.x - (p3.x - p1.x) / 6;
          const cp2y = p2.y - (p3.y - p1.y) / 6;
          ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
        }
        ctx.stroke();
      }

      const upBoundaryPts = upBoundary.map((p) => ({ x: toX(p.pos), y: toY(Math.max(minY, Math.min(p.val, maxY))) }));
      const dnBoundaryPts = dnBoundary.map((p) => ({ x: toX(p.pos), y: toY(Math.max(minY, Math.min(p.val, maxY))) }));

      ctx.save();
      ctx.beginPath();
      ctx.rect(m.left, m.top, cw, ch);
      ctx.clip();

      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      drawSmoothCurve(upBoundaryPts);

      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 4]);
      drawSmoothCurve(dnBoundaryPts);

      ctx.setLineDash([]);
      ctx.restore();

      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 16, ly);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('Perm-Up', lx + 20, ly + 4);
      ly += 16;

      ctx.strokeStyle = '#fbbf24';
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 16, ly);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('Perm-Dn', lx + 20, ly + 4);
      ctx.setLineDash([]);
    }

    const dnPtsAsc = dnPts.slice().sort((a, b) => a.position - b.position);
    chartLoadPosState = { m, cw, ch, toX, toY, upPts, dnPts: dnPtsAsc };
  }

  function drawChartTorqueAngle(canvasId, overlayId, results, gbRating) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !results || !results.length) return;
    const ctx = canvas.getContext('2d');
    const dpr = root.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    resizeOverlayCanvas(overlayId, rect, dpr);

    const m = { top: 24, right: 24, bottom: 38, left: 68 };
    const cw = w - m.left - m.right;
    const ch = h - m.top - m.bottom;

    const allT = [];
    results.forEach((r) => {
      allT.push(r.gbCurrentTorque, r.gbOptTorque, r.cbeExistTorque, r.wellLoadTorque);
    });
    const minT = Math.min(...allT);
    const maxT = Math.max(...allT);
    const padT = (maxT - minT || 1000) * 0.1;
    const yMin = minT - padT;
    const yMax = maxT + padT;

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
      const y = m.top + (ch * i) / 5;
      ctx.beginPath();
      ctx.moveTo(m.left, y);
      ctx.lineTo(m.left + cw, y);
      ctx.stroke();
    }
    for (let i = 0; i <= 6; i++) {
      const x = m.left + (cw * i) / 6;
      ctx.beginPath();
      ctx.moveTo(x, m.top);
      ctx.lineTo(x, m.top + ch);
      ctx.stroke();
    }

    const zeroY = m.top + ch - ((0 - yMin) / (yMax - yMin)) * ch;
    if (zeroY >= m.top && zeroY <= m.top + ch) {
      ctx.strokeStyle = '#475569';
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(m.left, zeroY);
      ctx.lineTo(m.left + cw, zeroY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(m.left, m.top);
    ctx.lineTo(m.left, m.top + ch);
    ctx.lineTo(m.left + cw, m.top + ch);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px ui-monospace, monospace';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 5; i++) {
      const val = yMin + (yMax - yMin) * (1 - i / 5);
      ctx.fillText((val / 1000).toFixed(0) + 'k', m.left - 8, m.top + (ch * i) / 5 + 4);
    }

    ctx.textAlign = 'center';
    for (let i = 0; i <= 6; i++) {
      const deg = Math.round((360 * i) / 6);
      ctx.fillText(deg + '°', m.left + (cw * i) / 6, m.top + ch + 18);
    }

    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('Crank Angle (deg)', m.left + cw / 2, h - 5);
    ctx.save();
    ctx.translate(16, m.top + ch / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('Net Torque (in-lb)', 0, 0);
    ctx.restore();

    const gbY = m.top + ch - ((gbRating - yMin) / (yMax - yMin)) * ch;
    if (gbY > m.top && gbY < m.top + ch) {
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(m.left, gbY);
      ctx.lineTo(m.left + cw, gbY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#f87171';
      ctx.font = '10px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText('GB Rating', m.left + cw - 6, gbY - 5);
    }

    function plotSeries(key, color, width, dash) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash || []);
      ctx.beginPath();
      for (let i = 0; i < results.length; i++) {
        const x = m.left + (results[i].deg / 360) * cw;
        const y = m.top + ch - ((results[i][key] - yMin) / (yMax - yMin)) * ch;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    plotSeries('gbCurrentTorque', '#4ade80', 2.2, []);
    plotSeries('gbOptTorque', '#38bdf8', 2.2, [6, 3]);
    plotSeries('cbeExistTorque', 'rgba(251, 191, 36, 0.35)', 1.5, [3, 4]);
    plotSeries('wellLoadTorque', 'rgba(251, 146, 60, 0.35)', 1.5, [8, 3]);

    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(m.left + 10, m.top + 8, 14, 3);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('GB Current', m.left + 28, m.top + 12);

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 3]);
    ctx.beginPath();
    ctx.moveTo(m.left + 112, m.top + 10);
    ctx.lineTo(m.left + 126, m.top + 10);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('GB Optimized', m.left + 130, m.top + 12);

    ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(m.left + 225, m.top + 10);
    ctx.lineTo(m.left + 239, m.top + 10);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#64748b';
    ctx.fillText('CBE-Exist', m.left + 243, m.top + 12);

    ctx.strokeStyle = 'rgba(251, 146, 60, 0.45)';
    ctx.setLineDash([8, 3]);
    ctx.beginPath();
    ctx.moveTo(m.left + 315, m.top + 10);
    ctx.lineTo(m.left + 329, m.top + 10);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#64748b';
    ctx.fillText('Well Load', m.left + 333, m.top + 12);

    const resultsByDeg = results.slice().sort((a, b) => a.deg - b.deg);
    chartTorqueState = { m, cw, ch, yMin, yMax, results, resultsByDeg };
  }

  function setupChartHover(mainCanvasId, overlayId, tooltipId, getState, findNearest) {
    const main = document.getElementById(mainCanvasId);
    const overlay = document.getElementById(overlayId);
    const tooltip = document.getElementById(tooltipId);
    if (!main || !overlay || !tooltip) return;
    const octx = overlay.getContext('2d');

    function clearOverlay() {
      octx.save();
      octx.setTransform(1, 0, 0, 1, 0, 0);
      octx.clearRect(0, 0, overlay.width, overlay.height);
      octx.restore();
    }

    function hide() {
      clearOverlay();
      tooltip.style.display = 'none';
    }

    function updateAt(clientX, clientY) {
      const state = getState();
      if (!state) return;
      const rect = main.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      if (x < state.m.left || x > state.m.left + state.cw) {
        hide();
        return;
      }
      const hit = findNearest(state, x, y);
      if (!hit) {
        hide();
        return;
      }

      clearOverlay();
      const dpr = root.devicePixelRatio || 1;
      octx.save();
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.strokeStyle = 'rgba(255,255,255,0.28)';
      octx.lineWidth = 1;
      octx.setLineDash([4, 3]);
      octx.beginPath();
      octx.moveTo(hit.canvasX, state.m.top);
      octx.lineTo(hit.canvasX, state.m.top + state.ch);
      octx.stroke();
      octx.setLineDash([]);

      hit.points.forEach((p) => {
        octx.beginPath();
        octx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
        octx.fillStyle = p.color;
        octx.fill();
        octx.strokeStyle = '#fff';
        octx.lineWidth = 1.5;
        octx.stroke();
      });
      octx.restore();

      tooltip.innerHTML = hit.tooltipHtml;
      tooltip.style.display = 'block';
      const left = Math.min(rect.width - 190, Math.max(8, hit.canvasX + 12));
      const top = Math.max(8, Math.min(rect.height - 80, hit.points[0].y - 14));
      tooltip.style.left = left + 'px';
      tooltip.style.top = top + 'px';
    }

    main.addEventListener('mousemove', (e) => updateAt(e.clientX, e.clientY));
    main.addEventListener('mouseleave', hide);
    main.addEventListener('touchstart', (e) => {
      if (e.touches[0]) updateAt(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    main.addEventListener('touchmove', (e) => {
      if (e.touches[0]) updateAt(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    main.addEventListener('touchend', hide);
  }

  function initChartInteractions() {
    setupChartHover(
      'chartLoadPos',
      'chartLoadPosOverlay',
      'tooltipLoadPos',
      () => chartLoadPosState,
      (state, x) => {
        const upNear = nearestByKey(state.upPts, x, (p) => state.toX(p.position));
        const dnNear = nearestByKey(state.dnPts, x, (p) => state.toX(p.position));
        const candidates = [];
        if (upNear) candidates.push({ src: 'Up', color: '#4ade80', p: upNear });
        if (dnNear) candidates.push({ src: 'Dn', color: '#38bdf8', p: dnNear });
        if (!candidates.length) return null;
        candidates.sort((a, b) => Math.abs(state.toX(a.p.position) - x) - Math.abs(state.toX(b.p.position) - x));
        const best = candidates[0];
        const points = candidates
          .filter((c) => Math.abs(state.toX(c.p.position) - state.toX(best.p.position)) < 2)
          .map((c) => ({ x: state.toX(c.p.position), y: state.toY(c.p.load), color: c.color }));
        const rows = candidates
          .map((c) => `<div><span style="color:${c.color};font-weight:700;">${c.src}:</span> ${c.p.position.toFixed(2)} in, ${c.p.load.toFixed(0)} lb</div>`)
          .join('');
        return { canvasX: state.toX(best.p.position), points, tooltipHtml: rows };
      }
    );

    setupChartHover(
      'chartTorqueAngle',
      'chartTorqueAngleOverlay',
      'tooltipTorqueAngle',
      () => chartTorqueState,
      (state, x) => {
        const targetDeg = ((x - state.m.left) / state.cw) * 360;
        const r = nearestByKey(state.resultsByDeg, targetDeg, (row) => row.deg);
        if (!r) return null;
        const cx = state.m.left + (r.deg / 360) * state.cw;
        const toY = (val) => state.m.top + state.ch - ((val - state.yMin) / (state.yMax - state.yMin)) * state.ch;
        const points = [
          { x: cx, y: toY(r.gbCurrentTorque), color: '#4ade80' },
          { x: cx, y: toY(r.gbOptTorque), color: '#38bdf8' }
        ];
        const tooltipHtml =
          `<div style="font-weight:700;margin-bottom:2px;">Crank ${r.deg}° (PR ${r.prPos.toFixed(1)} in)</div>` +
          `<div><span style="color:#4ade80;">Current:</span> ${Math.round(r.gbCurrentTorque).toLocaleString()} in-lb</div>` +
          `<div><span style="color:#38bdf8;">Optimized:</span> ${Math.round(r.gbOptTorque).toLocaleString()} in-lb</div>` +
          `<div><span style="color:#fbbf24;">Well Load:</span> ${Math.round(r.wellLoadTorque).toLocaleString()} in-lb</div>`;
        return { canvasX: cx, points, tooltipHtml };
      }
    );
  }

  GSDyno.GBCharts = {
    drawChartLoadPos,
    drawChartTorqueAngle,
    initChartInteractions
  };
})(window);
