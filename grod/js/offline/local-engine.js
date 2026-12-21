/* GRoD offline engine adapter.
 * Replaces the online client (gapi.js): the same function names the screens already call,
 * but they run the engine files in js/engine/ right here in the browser. No server, no license, no run counting.
 * Arguments and results go through a JSON round trip, exactly like the old Worker did, so results are identical. */
(function (GRoD) {
  'use strict';
  const RUN_CALLS = ['runFullGRoDAnalysis', 'runDiagnosticGRoDAnalysis', 'performGibbsDownholeDiagnostic'];
  const HELPERS = ['computeFourBarStrokeIn', 'designEmpiricalTaperLengths', 'buildRodStringByOption', 'runApiUnitSearch', 'computeRequiredSinkerBar', 'designGSRoDSinkerBarIterative', 'computeAutoDampingGSRoD', 'lookupGSRoDRecommendedUnitSize', 'calculateFluidProperties', 'calculatePumpCapacityAndEfficiency', 'calculateWellboreFluidPressures', 'calculateIPR', 'runApiRP11L'];

  // NaN / Infinity survive the round trip, typed arrays become plain arrays (same rules as the Worker)
  const enc = (_k, v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) return { $n: String(v) };
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return Array.from(v);
    return v;
  };
  const dec = (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) && '$n' in v && Object.keys(v).length === 1 ? Number(v.$n) : v);
  const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x, enc), dec));

  const original = {};
  function call(name, args) {
    return new Promise((resolve, reject) => {
      // setTimeout lets the screen repaint ("calculating...") before the heavy calculation blocks the page
      setTimeout(() => {
        try {
          const fn = original[name];
          if (typeof fn !== 'function') throw new Error('Unknown function: ' + name);
          const r = fn(...clone(args || []));
          resolve(r === undefined ? null : clone(r));
        } catch (e) { reject(e); }
      }, 0);
    });
  }

  const timers = {}, cache = new Map();
  function debounced(name, args, ms) {
    const key = name + JSON.stringify(args);
    if (cache.has(key)) return Promise.resolve(cache.get(key));
    return new Promise((resolve, reject) => {
      if (timers[name]) { clearTimeout(timers[name].t); timers[name].resolve(undefined); }
      timers[name] = { resolve, t: setTimeout(async () => { try { const v = await call(name, args); cache.set(key, v); if (cache.size > 50) cache.delete(cache.keys().next().value); resolve(v); } catch (e) { reject(e); } }, ms) };
    });
  }

  for (const n of [...RUN_CALLS, ...HELPERS]) if (typeof GRoD[n] === 'function') original[n] = GRoD[n];
  const missing = [...RUN_CALLS, ...HELPERS].filter((n) => !original[n]);
  if (missing.length) console.warn('GRoD offline: engine functions not found:', missing.join(', '));

  // no licensing: these stay so the screens can still call them
  GRoD.api = { call, debounced, ensureRun: async () => 'offline', invalidateRun: () => {} };
  for (const n of Object.keys(original)) GRoD[n] = (...args) => call(n, args);
})(window.GRoD = window.GRoD || {});
