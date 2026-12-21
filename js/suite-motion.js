/*
 * GRoD Suite — subtle motion helpers (progressive enhancement only).
 *
 * Loaded with `defer` by grod/ and gsdyno/. It never touches engineering
 * logic, IDs or bindings — it only:
 *   1. adds a gentle staggered fade-up entrance to the first visible
 *      cards/panels (skipped entirely under prefers-reduced-motion),
 *   2. briefly pulses KPI strips when fresh results are written into them,
 *   3. syncs <meta name="theme-color"> with the active theme.
 *
 * Without JS (or if anything here fails) the pages are fully visible and
 * fully functional — every animation is an additive CSS class.
 */
(function () {
  'use strict';
  try {
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    var motionOK = !reduced || !reduced.matches;

    function init() {
      /* 1 — staggered entrance for the first visible surfaces */
      if (motionOK) {
        var els = document.querySelectorAll(
          '.app-header, .topbar, .stepper, .stepper-bar, .live-rail, .card, .panel, .kpi-card, .kpi-pill, .start-option-card'
        );
        var n = 0;
        Array.prototype.forEach.call(els, function (el) {
          if (n >= 12) return;
          if (el.closest && el.closest('.stage:not(.active)')) return; // parked off-screen stage
          if (el.offsetParent === null && !el.classList.contains('app-header') && !el.classList.contains('topbar')) return;
          el.classList.add('suite-enter');
          el.style.animationDelay = (n * 45) + 'ms';
          n++;
        });
      }


      /* 3 — theme-color follows the active theme (GRoD toggles the
             data-theme attribute; GSDyno already updates the meta too). */
      var meta = document.querySelector('meta[name="theme-color"]');
      function syncThemeColor() {
        if (!meta) return;
        var cs = window.getComputedStyle(document.documentElement);
        var v = (cs.getPropertyValue('--bg-app') || cs.getPropertyValue('--bg') || '').trim();
        if (v) meta.setAttribute('content', v);
      }
      syncThemeColor();
      if (window.MutationObserver) {
        new MutationObserver(syncThemeColor).observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-theme']
        });
      }

      /* 2 — soft pulse on KPI strips when new results land in them.
             Debounced, scoped to the KPI containers only, and a no-op for
             reduced-motion users (the guard above already covers CSS). */
      if (motionOK && window.MutationObserver) {
        document.querySelectorAll('.kpi-strip, .kpi-grid').forEach(function (target) {
          var timer = null;
          new MutationObserver(function () {
            if (timer) clearTimeout(timer);
            timer = setTimeout(function () {
              target.classList.remove('suite-updated');
              void target.offsetWidth; // restart the animation cleanly
              target.classList.add('suite-updated');
            }, 180);
          }).observe(target, { childList: true, characterData: true, subtree: true });
        });
      }
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  } catch (e) { /* motion is decorative — never break the app for it */ }
})();
