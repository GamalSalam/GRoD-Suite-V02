/* GRoD Suite PWA Registration, In-App Install Prompt & Offline Indicator */
(function () {
  'use strict';

  var swState = 'unsupported';
  var deferredPrompt = null;
  var isStandalone =
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;
  var isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch (_) {
    isInIframe = true;
  }

  var ua = window.navigator.userAgent || '';
  var isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isAndroid = /android/i.test(ua);
  var isEdge = /edg\//i.test(ua);
  var isFirefox = /firefox/i.test(ua);

  function registerSW() {
    if (!('serviceWorker' in navigator)) {
      swState = 'unsupported';
      return;
    }
    var okOrigin =
      location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1';
    if (!okOrigin) {
      swState = 'insecure';
      return;
    }
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then(function () {
        swState = 'registered';
      })
      .catch(function () {
        swState = 'failed';
      });
  }

  if (document.readyState === 'complete') {
    registerSW();
  } else {
    window.addEventListener('load', registerSW);
  }

  function injectStyles() {
    if (document.getElementById('suite-pwa-styles')) return;
    var style = document.createElement('style');
    style.id = 'suite-pwa-styles';
    style.textContent = [
      '.suite-install-fab{display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:999px;border:1px solid color-mix(in srgb,var(--ac,var(--accent,#4fb3c9)) 55%,transparent);background:linear-gradient(135deg,#0e7490,#155e75);color:#f8fafc;font:600 12.5px/1.1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;box-shadow:0 6px 18px rgba(2,6,12,.26);transition:transform .16s ease,box-shadow .16s ease,filter .16s ease;white-space:nowrap;min-height:34px;}',
      '.suite-install-fab[hidden]{display:none!important;}',
      '.suite-install-fab:hover{transform:translateY(-1px);filter:brightness(1.08);box-shadow:0 10px 24px rgba(14,116,144,.36);}',
      '.suite-install-fab:focus-visible{outline:2px solid #4fb3c9;outline-offset:2px;}',
      '.suite-install-fab svg{width:15px;height:15px;flex:none;}',
      '.suite-install-floating{position:fixed;right:18px;bottom:calc(18px + env(safe-area-inset-bottom,0px));z-index:9990;}',
      '.suite-pwa-modal-backdrop{position:fixed;inset:0;z-index:10050;background:rgba(4,9,16,.68);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px;}',
      '.suite-pwa-modal{width:100%;max-width:420px;background:#141e2a;color:#e9eff6;border:1px solid #27384d;border-radius:16px;padding:22px;box-shadow:0 24px 60px rgba(0,0,0,.48);font:14px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;}',
      '.suite-pwa-modal h3{margin:0 0 8px;font-size:17px;font-weight:700;color:#e9eff6;}',
      '.suite-pwa-modal p{margin:0 0 12px;color:#a9bacd;font-size:13.5px;}',
      '.suite-pwa-modal ol{margin:0 0 14px;padding-left:20px;color:#e9eff6;font-size:13.5px;}',
      '.suite-pwa-modal li{margin-bottom:6px;}',
      '.suite-pwa-note{margin:0 0 14px;padding:10px 12px;border-radius:10px;background:rgba(232,163,61,.14);border:1px solid rgba(232,163,61,.38);color:#f5c978;font-size:12.5px;line-height:1.45;}',
      '.suite-pwa-actions{display:flex;gap:8px;flex-wrap:wrap;}',
      '.suite-pwa-modal-btn{flex:1;padding:10px 14px;border-radius:9px;border:1px solid #33465e;background:#1a2635;color:#e9eff6;font:600 13.5px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;min-height:42px;text-align:center;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;}',
      '.suite-pwa-modal-btn:hover{border-color:#4fb3c9;}',
      '.suite-pwa-modal-btn-primary{background:#0e7490;border-color:#0e7490;color:#fff;}',
      '.suite-pwa-modal-btn-primary:hover{background:#1287a6;border-color:#1287a6;}',
      'html[data-theme="light"] .suite-pwa-modal{background:#ffffff;color:#122232;border-color:#d3dee9;}',
      'html[data-theme="light"] .suite-pwa-modal h3,html[data-theme="light"] .suite-pwa-modal ol{color:#122232;}',
      'html[data-theme="light"] .suite-pwa-modal p{color:#43586e;}',
      'html[data-theme="light"] .suite-pwa-note{background:rgba(180,83,9,.09);border-color:rgba(180,83,9,.32);color:#92400e;}',
      'html[data-theme="light"] .suite-pwa-modal-btn{background:#f5f8fb;color:#122232;border-color:#c6d4e3;}',
      'html[data-theme="light"] .suite-pwa-modal-btn-primary{background:#0e7490;border-color:#0e7490;color:#fff;}',
      '.suite-offline-banner{position:fixed;left:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:9991;display:inline-flex;align-items:center;gap:8px;padding:8px 13px;border-radius:9px;background:#b45309;color:#fff;font:600 12.5px/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.32);}',
      '@media (max-width:760px){.suite-install-fab{min-height:40px;}}',
      '@media print{.suite-install-fab,.suite-install-floating,.suite-pwa-modal-backdrop,.suite-offline-banner{display:none!important;}}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function showInstallGuide() {
    var existing = document.getElementById('suitePwaInstallModal');
    if (existing) existing.remove();

    var bodyHtml = '';
    if (isInIframe) {
      bodyHtml +=
        '<div class="suite-pwa-note">' +
        'You are viewing GRoD Suite inside an embedded preview frame. Browsers only allow app installation when opened directly in its own browser tab.' +
        '</div>';
    } else if (swState === 'insecure') {
      bodyHtml +=
        '<div class="suite-pwa-note">' +
        'App installation requires HTTPS or localhost.' +
        '</div>';
    } else if (swState === 'failed') {
      bodyHtml +=
        '<div class="suite-pwa-note">' +
        'The offline service worker could not register in this session. Refresh the page once signed in, or install from a public HTTPS deployment.' +
        '</div>';
    }

    if (isIOS) {
      bodyHtml +=
        '<p>Add GRoD Suite to your iPhone or iPad Home Screen:</p>' +
        '<ol>' +
        '<li>Open this page in <strong>Safari</strong>.</li>' +
        '<li>Tap the <strong>Share</strong> button in the toolbar.</li>' +
        '<li>Select <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>' +
        '</ol>';
    } else if (isAndroid) {
      bodyHtml +=
        '<p>Install GRoD Suite on your Android phone:</p>' +
        '<ol>' +
        '<li>Open this page in <strong>Chrome</strong> (not an embedded preview).</li>' +
        '<li>Tap the <strong>&#8942; menu</strong> in the top-right corner.</li>' +
        '<li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>' +
        '</ol>';
    } else if (isEdge) {
      bodyHtml +=
        '<p>Install GRoD Suite on your PC with Microsoft Edge:</p>' +
        '<ol>' +
        '<li>Open this page directly in a browser tab.</li>' +
        '<li>Click the <strong>Install GRoD Suite</strong> icon in the address bar, or open <strong>&#8943; &rarr; Apps &rarr; Install this site as an app</strong>.</li>' +
        '</ol>';
    } else if (isFirefox) {
      bodyHtml +=
        '<p>Firefox desktop does not support automatic PWA installation.</p>' +
        '<ol>' +
        '<li>Open this URL in <strong>Chrome</strong> or <strong>Microsoft Edge</strong> to install GRoD Suite as a standalone app.</li>' +
        '</ol>';
    } else {
      bodyHtml +=
        '<p>Install GRoD Suite on your PC with Chrome:</p>' +
        '<ol>' +
        '<li>Open this page directly in a standalone Chrome tab (not inside a preview frame).</li>' +
        '<li>Click the <strong>Install</strong> icon on the right side of the address bar, or open <strong>&#8942; &rarr; Cast, save, and share &rarr; Install GRoD Suite</strong>.</li>' +
        '</ol>';
    }

    var backdrop = document.createElement('div');
    backdrop.id = 'suitePwaInstallModal';
    backdrop.className = 'suite-pwa-modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.innerHTML =
      '<div class="suite-pwa-modal">' +
      '<h3>Install GRoD Suite</h3>' +
      bodyHtml +
      '<div class="suite-pwa-actions">' +
      (isInIframe
        ? '<button type="button" class="suite-pwa-modal-btn suite-pwa-modal-btn-primary" id="suitePwaCopyUrl">Copy App URL</button>'
        : '') +
      '<button type="button" class="suite-pwa-modal-btn suite-pwa-modal-close">Close</button>' +
      '</div>' +
      '</div>';

    backdrop.addEventListener('click', function (e) {
      if (e.target === backdrop || e.target.classList.contains('suite-pwa-modal-close')) {
        backdrop.remove();
        return;
      }
      if (e.target.id === 'suitePwaCopyUrl') {
        var btn = e.target;
        var url = window.location.href;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(function () {
            btn.textContent = 'Copied! Paste in a new tab';
          }).catch(function () {
            btn.textContent = url;
          });
        } else {
          btn.textContent = url;
        }
      }
    });
    document.body.appendChild(backdrop);
  }

  function triggerInstall() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice
        .then(function (choice) {
          if (choice && choice.outcome === 'accepted') {
            isStandalone = true;
          }
          deferredPrompt = null;
          renderInstallControls();
        })
        .catch(function () {
          deferredPrompt = null;
          renderInstallControls();
        });
    } else {
      showInstallGuide();
    }
  }

  function renderInstallControls() {
    var inlineBtn = document.getElementById('suiteInstallBtn');
    var floatingBtn = document.getElementById('suiteInstallFloatingBtn');

    if (inlineBtn) {
      // Always show inline Install App button on the home page until installed as standalone.
      inlineBtn.hidden = isStandalone;
      if (!inlineBtn.dataset.pwaBound) {
        inlineBtn.dataset.pwaBound = '1';
        inlineBtn.addEventListener('click', triggerInstall);
      }
      return;
    }

    // On sub-apps (GRoD / GSDyno), show a floating button only when the native prompt is ready or on iOS.
    var canShowFloat = !isStandalone && (!!deferredPrompt || isIOS);
    if (canShowFloat) {
      if (!floatingBtn) {
        floatingBtn = document.createElement('button');
        floatingBtn.type = 'button';
        floatingBtn.id = 'suiteInstallFloatingBtn';
        floatingBtn.className = 'suite-install-fab suite-install-floating';
        floatingBtn.innerHTML =
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>' +
          '</svg>' +
          '<span>Install App</span>';
        floatingBtn.addEventListener('click', triggerInstall);
        document.body.appendChild(floatingBtn);
      }
    } else if (floatingBtn) {
      floatingBtn.remove();
    }
  }

  function updateOfflineBanner() {
    var existing = document.getElementById('suiteOfflineBanner');
    if (navigator.onLine) {
      if (existing) existing.remove();
      return;
    }
    if (!existing) {
      var banner = document.createElement('div');
      banner.id = 'suiteOfflineBanner';
      banner.className = 'suite-offline-banner';
      banner.setAttribute('role', 'status');
      banner.textContent = 'Offline mode — running from cached files';
      document.body.appendChild(banner);
    }
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    renderInstallControls();
  });

  window.addEventListener('appinstalled', function () {
    isStandalone = true;
    deferredPrompt = null;
    renderInstallControls();
  });

  window.addEventListener('online', updateOfflineBanner);
  window.addEventListener('offline', updateOfflineBanner);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      injectStyles();
      renderInstallControls();
      updateOfflineBanner();
    });
  } else {
    injectStyles();
    renderInstallControls();
    updateOfflineBanner();
  }
})();
