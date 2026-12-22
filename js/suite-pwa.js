/* GRoD Suite PWA Registration, In-App Install Prompt & Offline Indicator */
(function () {
  'use strict';

  // Register Service Worker
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {});
    });
  }

  var deferredPrompt = null;
  var isStandalone =
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;
  var isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent || '');

  function injectStyles() {
    if (document.getElementById('suite-pwa-styles')) return;
    var style = document.createElement('style');
    style.id = 'suite-pwa-styles';
    style.textContent = [
      '.suite-install-fab{display:inline-flex;align-items:center;gap:8px;padding:9px 15px;border-radius:10px;border:1px solid color-mix(in srgb,var(--ac,var(--accent,#4fb3c9)) 55%,transparent);background:linear-gradient(135deg,#0e7490,#155e75);color:#f8fafc;font:600 13px/1.1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;box-shadow:0 6px 20px rgba(2,6,12,.28);transition:transform .16s ease,box-shadow .16s ease,filter .16s ease;white-space:nowrap;min-height:38px;}',
      '.suite-install-fab:hover{transform:translateY(-1px);filter:brightness(1.08);box-shadow:0 10px 24px rgba(14,116,144,.36);}',
      '.suite-install-fab:focus-visible{outline:2px solid #4fb3c9;outline-offset:2px;}',
      '.suite-install-fab svg{width:16px;height:16px;flex:none;}',
      '.suite-install-floating{position:fixed;right:18px;bottom:calc(18px + env(safe-area-inset-bottom,0px));z-index:9990;}',
      '.suite-pwa-modal-backdrop{position:fixed;inset:0;z-index:10050;background:rgba(4,9,16,.66);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px;}',
      '.suite-pwa-modal{width:100%;max-width:380px;background:#141e2a;color:#e9eff6;border:1px solid #27384d;border-radius:16px;padding:22px;box-shadow:0 24px 60px rgba(0,0,0,.48);font:14px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;}',
      '.suite-pwa-modal h3{margin:0 0 8px;font-size:17px;font-weight:700;color:#e9eff6;}',
      '.suite-pwa-modal p{margin:0 0 14px;color:#a9bacd;font-size:13.5px;}',
      '.suite-pwa-modal ol{margin:0 0 16px;padding-left:20px;color:#e9eff6;font-size:13.5px;}',
      '.suite-pwa-modal li{margin-bottom:6px;}',
      '.suite-pwa-modal-close{width:100%;padding:10px 14px;border-radius:9px;border:1px solid #33465e;background:#1a2635;color:#e9eff6;font:600 13.5px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;min-height:42px;}',
      '.suite-pwa-modal-close:hover{border-color:#4fb3c9;}',
      'html[data-theme="light"] .suite-pwa-modal{background:#ffffff;color:#122232;border-color:#d3dee9;}',
      'html[data-theme="light"] .suite-pwa-modal h3,html[data-theme="light"] .suite-pwa-modal ol{color:#122232;}',
      'html[data-theme="light"] .suite-pwa-modal p{color:#43586e;}',
      'html[data-theme="light"] .suite-pwa-modal-close{background:#f5f8fb;color:#122232;border-color:#c6d4e3;}',
      '.suite-offline-banner{position:fixed;left:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:9991;display:inline-flex;align-items:center;gap:8px;padding:8px 13px;border-radius:9px;background:#b45309;color:#fff;font:600 12.5px/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.32);}',
      '@media (max-width:760px){.suite-install-fab{min-height:44px;}}',
      '@media print{.suite-install-fab,.suite-install-floating,.suite-pwa-modal-backdrop,.suite-offline-banner{display:none!important;}}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function showIOSGuide() {
    if (document.getElementById('suitePwaIosModal')) return;
    var backdrop = document.createElement('div');
    backdrop.id = 'suitePwaIosModal';
    backdrop.className = 'suite-pwa-modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.innerHTML =
      '<div class="suite-pwa-modal">' +
      '<h3>Install GRoD Suite</h3>' +
      '<p>Add GRoD Suite to your Home Screen for full-screen offline access:</p>' +
      '<ol>' +
      '<li>Tap the <strong>Share</strong> icon in Safari&rsquo;s toolbar.</li>' +
      '<li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>' +
      '<li>Tap <strong>Add</strong> in the top-right corner.</li>' +
      '</ol>' +
      '<button type="button" class="suite-pwa-modal-close">Close</button>' +
      '</div>';
    backdrop.addEventListener('click', function (e) {
      if (e.target === backdrop || e.target.classList.contains('suite-pwa-modal-close')) {
        backdrop.remove();
      }
    });
    document.body.appendChild(backdrop);
  }

  function triggerInstall() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(function (choice) {
        if (choice && choice.outcome === 'accepted') {
          isStandalone = true;
        }
        deferredPrompt = null;
        renderInstallControls();
      }).catch(function () {
        deferredPrompt = null;
        renderInstallControls();
      });
    } else if (isIOS) {
      showIOSGuide();
    }
  }

  function renderInstallControls() {
    var inlineBtn = document.getElementById('suiteInstallBtn');
    var floatingBtn = document.getElementById('suiteInstallFloatingBtn');
    var canShow = !isStandalone && (!!deferredPrompt || isIOS);

    if (inlineBtn) {
      inlineBtn.hidden = !canShow;
      if (!inlineBtn.dataset.pwaBound) {
        inlineBtn.dataset.pwaBound = '1';
        inlineBtn.addEventListener('click', triggerInstall);
      }
      if (canShow && !deferredPrompt && isIOS) {
        inlineBtn.setAttribute('title', 'Install GRoD Suite on iPhone / iPad');
      }
      return;
    }

    if (canShow) {
      if (!floatingBtn) {
        floatingBtn = document.createElement('button');
        floatingBtn.type = 'button';
        floatingBtn.id = 'suiteInstallFloatingBtn';
        floatingBtn.className = 'suite-install-fab suite-install-floating';
        floatingBtn.innerHTML =
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>' +
          '</svg>' +
          '<span>' + (isIOS && !deferredPrompt ? 'Install on iOS' : 'Install App') + '</span>';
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

  document.addEventListener('DOMContentLoaded', function () {
    injectStyles();
    renderInstallControls();
    updateOfflineBanner();
  });
})();
