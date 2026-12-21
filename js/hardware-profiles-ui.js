/**
 * GRoD Suite - Hardware Profile Selector & Manager UI (js/hardware-profiles-ui.js)
 *
 * Shared UI component used by both GRoD and GSDyno:
 *   - Inline Hardware Profile bar: selector ("All Equipment (No Filter)" default),
 *     "Show All" temporary toggle, and "Manage" button.
 *   - Minimal Profile Manager modal: create, edit, clone, switch, delete profiles
 *     with searchable checklists against the FULL master catalog (Units, Cranks,
 *     Master Weights, Aux Weights) plus offline JSON export/import.
 *
 * UI Filter Only: never strips or mutates catalog data, never auto-selects equipment.
 */
(function (root) {
  'use strict';

  if (!root || !root.document) return;

  const MAX_RENDERED_ROWS = 200;
  const STYLE_ID = 'hwp-shared-styles';
  const MODAL_ID = 'hwpManagerOverlay';

  const mountedBars = new Set();
  let catalogProvider = null;
  let modalEl = null;
  let modalState = {
    selectedId: null, // null = editing new unsaved draft or nothing
    isNew: false,
    name: '',
    tab: 'units',
    search: '',
    selectedOnly: false,
    draft: {
      units: new Set(),
      cranks: new Set(),
      masterWeights: new Set(),
      auxWeights: new Set()
    },
    status: '',
    statusKind: ''
  };
  let wiredHPListener = false;

  const HP = () => root.HardwareProfiles || null;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .hwp-bar {
        --hwp-bg: var(--bg-card, var(--bg-panel, #14202c));
        --hwp-bg-alt: var(--bg-subcard, var(--bg-panel-alt, #101a24));
        --hwp-input: var(--bg-input, #0c141d);
        --hwp-bd: var(--border, #26384b);
        --hwp-tx: var(--text, var(--text-primary, #e6edf3));
        --hwp-mut: var(--text-muted, var(--text-secondary, #8fa3b8));
        --hwp-ac: var(--accent, var(--accent-surface, #38bdf8));
        --hwp-amber: var(--amber, var(--accent-cursor, #f59e0b));
        --hwp-ok: var(--green, var(--accent-pump, #22c55e));
        --hwp-bad: var(--red, #f87171);
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 9px 11px;
        border: 1px solid var(--hwp-bd);
        border-radius: 8px;
        background: var(--hwp-bg-alt);
        margin-bottom: 10px;
      }
      .hwp-bar.hwp-compact {
        padding: 7px 10px;
        margin-bottom: 10px;
      }
      .hwp-bar-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .hwp-bar-label {
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.3px;
        color: var(--hwp-mut);
        white-space: nowrap;
      }
      .hwp-bar-select {
        flex: 1 1 200px;
        min-width: 150px;
        background: var(--hwp-input);
        color: var(--hwp-tx);
        border: 1px solid var(--hwp-bd);
        border-radius: 6px;
        padding: 5px 8px;
        font: inherit;
        font-size: 12px;
        min-height: 30px;
      }
      .hwp-bar-select:focus {
        outline: none;
        border-color: var(--hwp-ac);
      }
      .hwp-toggle {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11.5px;
        font-weight: 600;
        color: var(--hwp-tx);
        background: var(--hwp-bg);
        border: 1px solid var(--hwp-bd);
        border-radius: 6px;
        padding: 4px 8px;
        min-height: 30px;
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
      }
      .hwp-toggle input {
        margin: 0;
        cursor: pointer;
      }
      .hwp-toggle.active {
        border-color: var(--hwp-amber);
        color: var(--hwp-amber);
      }
      .hwp-toggle.disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .hwp-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        background: var(--hwp-bg);
        color: var(--hwp-tx);
        border: 1px solid var(--hwp-bd);
        border-radius: 6px;
        padding: 4px 10px;
        font: inherit;
        font-size: 11.5px;
        font-weight: 600;
        min-height: 30px;
        cursor: pointer;
        white-space: nowrap;
      }
      .hwp-btn:hover:not(:disabled) {
        border-color: var(--hwp-ac);
      }
      .hwp-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .hwp-btn-primary {
        background: var(--hwp-ac-strong);
        border-color: var(--hwp-ac-strong);
        color: #fff;
      }
      .hwp-btn:focus-visible, .hwp-tab:focus-visible, .hwp-pitem:focus-visible,
      .hwp-bar-select:focus-visible, .hwp-input:focus-visible {
        outline: 2px solid var(--hwp-ac);
        outline-offset: 2px;
      }
      .hwp-btn-primary:hover:not(:disabled) {
        filter: brightness(1.08);
      }
      .hwp-btn-danger:hover:not(:disabled) {
        border-color: var(--hwp-bad);
        color: var(--hwp-bad);
      }
      .hwp-bar-status {
        font-size: 11px;
        color: var(--hwp-mut);
        line-height: 1.35;
      }
      .hwp-bar-status strong {
        color: var(--hwp-tx);
      }
      .hwp-bar-status.warn {
        color: var(--hwp-amber);
      }
      .hwp-pill {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 700;
        border: 1px solid var(--hwp-bd);
        color: var(--hwp-mut);
        margin-left: 4px;
      }
      .hwp-pill.filtering {
        border-color: color-mix(in srgb, var(--hwp-ac) 55%, transparent);
        color: var(--hwp-ac);
      }
      .hwp-pill.paused {
        border-color: color-mix(in srgb, var(--hwp-amber) 55%, transparent);
        color: var(--hwp-amber);
      }

      /* Modal */
      .hwp-overlay {
        --hwp-bg: var(--bg-card, var(--bg-panel, #14202c));
        --hwp-bg-alt: var(--bg-subcard, var(--bg-panel-alt, #101a24));
        --hwp-elev: var(--bg-elev, var(--bg-panel-alt, #1a2431));
        --hwp-input: var(--bg-input, #0c141d);
        --hwp-bd: var(--border, #26384b);
        --hwp-tx: var(--text, var(--text-primary, #e6edf3));
        --hwp-mut: var(--text-muted, var(--text-secondary, #8fa3b8));
        --hwp-ac: var(--accent, var(--accent-surface, #4fb3c9));
        --hwp-ac-strong: var(--accent-strong, #155e75);
        --hwp-amber: var(--amber, var(--accent-cursor, #e8a33d));
        --hwp-ok: var(--green, var(--accent-pump, #35c26e));
        --hwp-bad: var(--red, #f26d6d);
        position: fixed;
        inset: 0;
        z-index: 2000;
        background: rgba(4, 9, 16, 0.72);
        backdrop-filter: blur(2px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 18px;
      }
      .hwp-overlay[hidden] {
        display: none;
      }
      .hwp-modal {
        width: min(1020px, 100%);
        max-height: min(88vh, 860px);
        background: var(--hwp-bg);
        color: var(--hwp-tx);
        border: 1px solid var(--hwp-bd);
        border-radius: 12px;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        font-variant-numeric: tabular-nums;
        animation: hwpRise 0.24s cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      .hwp-modal-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 16px;
        border-bottom: 1px solid var(--hwp-bd);
        background: var(--hwp-elev);
      }
      .hwp-modal-hdr h3 {
        margin: 0;
        font-size: 15px;
        color: var(--hwp-ac);
      }
      .hwp-modal-hdr p {
        margin: 2px 0 0;
        font-size: 11.5px;
        color: var(--hwp-mut);
      }
      .hwp-modal-body {
        display: grid;
        grid-template-columns: 260px minmax(0, 1fr);
        flex: 1;
        min-height: 380px;
        overflow: hidden;
      }
      .hwp-sidebar {
        border-right: 1px solid var(--hwp-bd);
        background: var(--hwp-bg-alt);
        display: flex;
        flex-direction: column;
        min-height: 0;
        padding: 10px;
        gap: 8px;
      }
      .hwp-sidebar-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      .hwp-profile-list {
        flex: 1;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding-right: 2px;
      }
      .hwp-pitem {
        border: 1px solid var(--hwp-bd);
        background: var(--hwp-bg);
        border-radius: 7px;
        padding: 7px 9px;
        cursor: pointer;
        text-align: left;
        color: var(--hwp-tx);
        font: inherit;
        width: 100%;
      }
      .hwp-pitem:hover {
        border-color: var(--hwp-ac);
      }
      .hwp-pitem.editing {
        border-color: var(--hwp-ac);
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--hwp-ac) 45%, transparent);
      }
      .hwp-pitem-name {
        font-size: 12.5px;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        word-break: break-word;
      }
      .hwp-pitem-meta {
        font-size: 11px;
        color: var(--hwp-mut);
        margin-top: 2px;
      }
      .hwp-pitem-active {
        font-size: 10px;
        font-weight: 700;
        color: var(--hwp-ok);
        white-space: nowrap;
      }
      .hwp-io-row {
        display: flex;
        gap: 5px;
        border-top: 1px solid var(--hwp-bd);
        padding-top: 8px;
        flex-wrap: wrap;
      }
      .hwp-editor {
        display: flex;
        flex-direction: column;
        min-width: 0;
        min-height: 0;
        padding: 12px 14px;
        gap: 10px;
      }
      .hwp-editor-top {
        display: flex;
        gap: 8px;
        align-items: flex-end;
        flex-wrap: wrap;
      }
      .hwp-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
        flex: 1 1 220px;
        min-width: 0;
      }
      .hwp-field label {
        font-size: 11px;
        font-weight: 700;
        color: var(--hwp-mut);
      }
      .hwp-input {
        width: 100%;
        background: var(--hwp-input);
        color: var(--hwp-tx);
        border: 1px solid var(--hwp-bd);
        border-radius: 6px;
        padding: 6px 9px;
        font: inherit;
        font-size: 12.5px;
        min-height: 32px;
      }
      .hwp-input:focus {
        outline: none;
        border-color: var(--hwp-ac);
      }
      .hwp-tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        border-bottom: 1px solid var(--hwp-bd);
        padding-bottom: 8px;
      }
      .hwp-tab {
        background: var(--hwp-bg-alt);
        color: var(--hwp-tx);
        border: 1px solid var(--hwp-bd);
        border-radius: 6px;
        padding: 5px 10px;
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .hwp-tab.active {
        background: #0284c7;
        border-color: #0284c7;
        color: #fff;
      }
      .hwp-checklist-tools {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .hwp-checklist-tools .hwp-input {
        flex: 1 1 220px;
      }
      .hwp-checklist-wrap {
        flex: 1;
        min-height: 180px;
        overflow-y: auto;
        border: 1px solid var(--hwp-bd);
        border-radius: 7px;
        background: var(--hwp-input);
      }
      .hwp-check-row {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 10px;
        border-bottom: 1px solid color-mix(in srgb, var(--hwp-bd) 55%, transparent);
        font-size: 12px;
        cursor: pointer;
      }
      .hwp-check-row:last-child {
        border-bottom: none;
      }
      .hwp-check-row:hover {
        background: color-mix(in srgb, var(--hwp-ac) 10%, transparent);
      }
      .hwp-check-row input {
        margin: 0;
        flex: none;
      }
      .hwp-check-main {
        min-width: 0;
        flex: 1;
        display: flex;
        flex-direction: column;
      }
      .hwp-check-title {
        font-weight: 600;
        word-break: break-word;
      }
      .hwp-check-sub {
        font-size: 11px;
        color: var(--hwp-mut);
      }
      .hwp-check-units {
        margin-top: 2px;
        font-size: 10.5px;
        line-height: 1.35;
        color: var(--hwp-mut);
        word-break: break-word;
      }
      .hwp-check-units strong {
        color: var(--hwp-tx);
        font-weight: 600;
      }
      .hwp-check-units-empty {
        font-style: italic;
        opacity: .8;
      }
      .hwp-check-note {
        padding: 10px;
        font-size: 11.5px;
        color: var(--hwp-mut);
        text-align: center;
      }
      .hwp-modal-ftr {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
        padding: 10px 16px;
        border-top: 1px solid var(--hwp-bd);
        background: var(--hwp-elev);
      }
      .hwp-modal-status {
        font-size: 12px;
        color: var(--hwp-mut);
        margin-right: auto;
      }
      .hwp-modal-status.ok { color: var(--hwp-ok); }
      .hwp-modal-status.err { color: var(--hwp-bad); }
      .hwp-spacer { flex: 1; }
      @media (max-width: 760px) {
        .hwp-overlay { padding: 0; }
        .hwp-modal { border-radius: 0; max-height: 100vh; height: 100vh; }
        .hwp-modal-body { grid-template-columns: 1fr; overflow-y: auto; }
        .hwp-sidebar { border-right: none; border-bottom: 1px solid var(--hwp-bd); max-height: 220px; }
      }
    `;
    document.head.appendChild(style);
  }

  /* ---- Master catalog retrieval (always full, never filtered) ---- */
  function normCrankLabel(raw) {
    return String(raw || '').toUpperCase().replace(/\s+CRANKS?$/, '').trim();
  }

  function unitCrankKey(raw) {
    if (!raw) return '';
    const v = raw.crankKey !== undefined ? raw.crankKey
      : (raw.crankId !== undefined ? raw.crankId : raw.crankType);
    return normCrankLabel(v);
  }

  function groupCatalogItems(rawItems) {
    const groups = new Map();
    for (const raw of Array.isArray(rawItems) ? rawItems : []) {
      if (!raw || raw.id === undefined || raw.id === null) continue;
      const id = String(raw.id).trim();
      if (!id) continue;
      const item = {
        id,
        label: String(raw.label == null || raw.label === '' ? id : raw.label),
        meta: raw.meta == null ? '' : String(raw.meta),
        groupKey: raw.groupKey == null ? '' : String(raw.groupKey),
        groupLabel: raw.groupLabel == null ? '' : String(raw.groupLabel),
        crankKey: unitCrankKey(raw)
      };
      const key = item.groupKey ? 'g:' + item.groupKey : 'i:' + id;
      if (!groups.has(key)) groups.set(key, { label: item.groupLabel || item.label, groupKey: item.groupKey, items: [] });
      groups.get(key).items.push(item);
    }
    const out = [];
    for (const group of groups.values()) {
      const ids = [];
      const seen = new Set();
      for (const item of group.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        ids.push(item.id);
      }
      const crankKey = group.items[0] ? group.items[0].crankKey : '';
      if (ids.length === 1) {
        const one = group.items[0];
        out.push({ id: one.id, ids, label: one.label, meta: one.meta, groupKey: group.groupKey, crankKey });
        continue;
      }
      const details = [];
      const seenDetails = new Set();
      for (const item of group.items) {
        if (!item.meta || seenDetails.has(item.meta)) continue;
        seenDetails.add(item.meta);
        details.push(item.meta);
      }
      out.push({
        id: ids[0],
        ids,
        label: group.label,
        meta: details.length ? `${ids.length} entries · ${details.join(' / ')}` : `${ids.length} entries`,
        groupKey: group.groupKey,
        crankKey
      });
    }
    return out;
  }

  function catalogItemIds(item) {
    if (item && Array.isArray(item.ids) && item.ids.length) return item.ids.map(String);
    return item && item.id != null ? [String(item.id)] : [];
  }

  function buildCatalogItems(category) {
    const DB = root.SuiteDB;
    const raw = [];
    if (category === 'units') {
      if (!DB || !Array.isArray(DB.units)) return [];
      // Match the app catalogs: conventional units with geometry, one row per
      // normalized UnitID, preferring the authoritative LUFKIN row over
      // SHORES/LEGACY placeholder duplicates.
      const normId = (rawId) => String(rawId || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const mfrOf = (u) => String(u && u.mfr || '').trim();
      const candidates = new Map();
      for (const u of DB.units) {
        if (Number(u.unitType) !== 1) continue;
        if (!Array.isArray(u.crankHoles) || u.crankHoles.length === 0) continue;
        const id = String(u.unitId || '').trim();
        const key = normId(id);
        if (!id || !key) continue;
        const prev = candidates.get(key);
        if (!prev || (/^LUFKIN\b/i.test(mfrOf(u)) && /^(SHORES|LEGACY)\b/i.test(mfrOf(prev)))) {
          candidates.set(key, u);
        }
      }
      for (const u of candidates.values()) {
        const id = String(u.unitId || '').trim();
        const label = [
          `${id} (Conventional)`,
          String(u.desc || '').trim(),
          String(u.mfr || '').trim()
        ].filter(Boolean).join(' — ');
        raw.push({
          id,
          label,
          meta: [
            u.reducerRating ? `${Math.round(Number(u.reducerRating))}k gearbox` : '',
            u.maxStroke ? `${Number(u.maxStroke).toFixed(1)}" stroke` : ''
          ].filter(Boolean).join(' · '),
          groupKey: normId(id),
          groupLabel: label,
          crankKey: normCrankLabel(u.crankId)
        });
      }
    } else if (category === 'cranks') {
      if (!DB) return [];
      for (const c of (DB.crankList ? DB.crankList() : (DB.cranks || []))) {
        const idLabel = String(c.id || '').trim() || `CID ${c.cid}`;
        const mfr = String(c.mfr || '').trim();
        const momentText = c.moment != null ? `${Math.round(Number(c.moment) || 0).toLocaleString()} in-lb bare` : '';
        const groupKey = normCrankLabel(idLabel);
        raw.push({
          id: String(c.cid),
          label: `${idLabel}${mfr ? ' — ' + mfr : ''}${c.moment != null ? ` (M ${Math.round(Number(c.moment) || 0).toLocaleString()})` : ''}`,
          meta: [`CID ${c.cid}`, mfr, momentText].filter(Boolean).join(' · '),
          groupKey,
          groupLabel: idLabel
        });
      }
    } else if (category === 'masterWeights') {
      if (!DB || !Array.isArray(DB.masterWeights)) return [];
      for (const m of DB.masterWeights) {
        const name = String(m.id || '').trim();
        raw.push({
          id: String(m.mid),
          label: `${name} (MID ${m.mid})`,
          meta: m.weight != null ? `${Number(m.weight).toLocaleString()} lb` : 'Weight ?',
          groupKey: name.toUpperCase(),
          groupLabel: name
        });
      }
    } else if (category === 'auxWeights') {
      if (!DB || !Array.isArray(DB.auxWeights)) return [];
      for (const a of DB.auxWeights) {
        const name = String(a.id || '').trim();
        raw.push({
          id: String(a.aid),
          label: `${name} (AID ${a.aid})`,
          meta: a.weight != null ? `${Number(a.weight).toLocaleString()} lb` : 'Weight ?',
          groupKey: name.toUpperCase(),
          groupLabel: name
        });
      }
    }
    return groupCatalogItems(raw);
  }

  function getCatalog(category) {
    let raw = null;
    if (catalogProvider && typeof catalogProvider[category] === 'function') {
      const provided = catalogProvider[category]();
      if (Array.isArray(provided)) raw = provided;
    }
    const items = raw ? groupCatalogItems(raw) : buildCatalogItems(category);
    if (category === 'cranks') {
      const units = getCatalog('units');
      const byCrank = new Map();
      for (const u of units) {
        const key = u.crankKey || '';
        if (!key) continue;
        if (!byCrank.has(key)) byCrank.set(key, []);
        byCrank.get(key).push({ id: u.id, label: u.label });
      }
      for (const item of items) {
        const key = normCrankLabel(item.groupKey || item.label);
        const used = (byCrank.get(key) || []).slice();
        used.sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true, sensitivity: 'base' }));
        item.units = used;
      }
    }
    return items;
  }

  function setCatalogProvider(provider) {
    catalogProvider = provider || null;
  }

  /* ---- Inline Scope Bars ---- */
  function renderBar(bar) {
    const hp = HP();
    if (!bar || !bar.el) return;
    if (!hp) {
      bar.el.innerHTML = '<div class="hwp-bar-status">Hardware Profiles unavailable (js/hardware-profiles.js not loaded).</div>';
      return;
    }
    const profiles = hp.list();
    const activeId = hp.getActiveId() || '';
    const active = hp.getActive();
    const showAll = hp.getShowAll();
    const filtering = hp.isFiltering();
    const selId = bar.selectId;
    const chkId = bar.chkId;
    const compact = Boolean(bar.compact);

    const opts = [
      `<option value=""${!activeId ? ' selected' : ''}>All Equipment (No Filter)</option>`,
      ...profiles.map((p) => {
        const sel = p.id === activeId ? ' selected' : '';
        return `<option value="${esc(p.id)}"${sel}>${esc(p.name)} (${esc(hp.summaryText(p))})</option>`;
      })
    ].join('');

    let badgeHtml = '';
    let statusHtml = '';
    if (!active) {
      statusHtml = 'Showing full master catalog in dropdowns. UI filter only — never restricts calculations or imports.';
    } else if (showAll) {
      badgeHtml = '<span class="hwp-pill paused">Show All</span>';
      statusHtml = `Temporarily browsing full global catalog while <strong>${esc(active.name)}</strong> stays selected. Uncheck <strong>Show All</strong> to resume filtering.`;
    } else {
      badgeHtml = `<span class="hwp-pill filtering">${esc(hp.summaryText(active))}</span>`;
      statusHtml = `Filtering dropdowns to <strong>${esc(active.name)}</strong> (UI only — calculations &amp; imports stay unrestricted).`;
    }

    bar.el.className = 'hwp-bar' + (compact ? ' hwp-compact' : '');
    bar.el.innerHTML = `
      <div class="hwp-bar-row">
        <span class="hwp-bar-label">Hardware Profile${badgeHtml}</span>
        <select class="hwp-bar-select" id="${esc(selId)}" data-hwp-role="select" aria-label="Active Hardware Profile (UI Filter)">${opts}</select>
        <label class="hwp-toggle${showAll ? ' active' : ''}${!active ? ' disabled' : ''}" title="Temporarily browse the full global catalog without editing the active profile">
          <input type="checkbox" id="${esc(chkId)}" data-hwp-role="showAll"${showAll ? ' checked' : ''}${!active ? ' disabled' : ''} />
          <span>Show All</span>
        </label>
        <button type="button" class="hwp-btn" data-hwp-role="manage" title="Create, edit, clone, delete, export or import Hardware Profiles">Manage Profiles</button>
      </div>
      ${compact ? '' : `<div class="hwp-bar-status${filtering && showAll ? ' warn' : ''}">${statusHtml}</div>`}
    `;
  }

  function refreshAllBars() {
    mountedBars.forEach((bar) => renderBar(bar));
  }

  function mountInlineBar(targetEl, opts = {}) {
    const el = typeof targetEl === 'string' ? document.getElementById(targetEl) : targetEl;
    if (!el) return null;
    injectStyles();
    if (opts.catalog) setCatalogProvider(opts.catalog);

    const bar = {
      el,
      selectId: opts.selectId || ('hwpSelect_' + Math.random().toString(36).slice(2, 7)),
      chkId: opts.chkId || ('hwpShowAll_' + Math.random().toString(36).slice(2, 7)),
      compact: Boolean(opts.compact)
    };
    mountedBars.add(bar);
    renderBar(bar);

    if (el.dataset.hwpWired !== '1') {
      el.dataset.hwpWired = '1';
      el.addEventListener('change', (e) => {
        const hp = HP();
        if (!hp) return;
        const role = e.target?.dataset?.hwpRole;
        if (role === 'select') {
          // Switching profile NEVER auto-selects or resets any equipment value.
          hp.setActive(e.target.value || null);
        } else if (role === 'showAll') {
          hp.setShowAll(Boolean(e.target.checked));
        }
      });
      el.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-hwp-role="manage"]');
        if (!btn) return;
        openManager();
      });
    }

    ensureHPListener();
    return bar;
  }

  function ensureHPListener() {
    if (wiredHPListener) return;
    const hp = HP();
    if (!hp) return;
    wiredHPListener = true;
    hp.onChange(() => {
      refreshAllBars();
    });
  }

  /* ---- Profile Manager Modal ---- */
  function loadDraftFromProfile(profile) {
    modalState.isNew = !profile;
    modalState.selectedId = profile ? profile.id : null;
    modalState.name = profile ? profile.name : '';
    modalState.search = '';
    modalState.selectedOnly = false;
    const allowed = profile && profile.allowed ? profile.allowed : {};
    modalState.draft = {
      units: new Set((allowed.units || []).map(String)),
      cranks: new Set((allowed.cranks || []).map(String)),
      masterWeights: new Set((allowed.masterWeights || []).map(String)),
      auxWeights: new Set((allowed.auxWeights || []).map(String))
    };
  }

  function setModalStatus(msg, kind) {
    modalState.status = msg || '';
    modalState.statusKind = kind || '';
    const el = modalEl ? modalEl.querySelector('[data-hwp-modal="status"]') : null;
    if (el) {
      el.textContent = modalState.status;
      el.className = 'hwp-modal-status' + (kind ? ' ' + kind : '');
    }
  }

  function downloadJSON(filename, text) {
    const blob = new Blob([text], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
  }

  function filteredCatalogForTab(tab) {
    const all = getCatalog(tab);
    const q = modalState.search.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const selSet = modalState.draft[tab];
    return all.filter((item) => {
      const ids = catalogItemIds(item);
      if (modalState.selectedOnly && !ids.some((id) => selSet.has(id))) return false;
      if (!tokens.length) return true;
      const hay = `${ids.join(' ')} ${item.id} ${item.label || ''} ${item.meta || ''}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }

  function renderChecklist() {
    if (!modalEl) return;
    const wrap = modalEl.querySelector('[data-hwp-modal="checklist"]');
    if (!wrap) return;
    const tab = modalState.tab;
    const selSet = modalState.draft[tab];
    const items = filteredCatalogForTab(tab);
    const shown = items.slice(0, MAX_RENDERED_ROWS);

    if (!shown.length) {
      wrap.innerHTML = `<div class="hwp-check-note">${modalState.selectedOnly ? 'No items selected in this category.' : 'No matching items in the master catalog.'}</div>`;
      return;
    }
    const rows = shown.map((item) => {
      const ids = catalogItemIds(item);
      const checked = ids.some((id) => selSet.has(id)) ? ' checked' : '';
      const crankUnits = tab === 'cranks' && Array.isArray(item.units) ? item.units : null;
      const crankUnitIds = crankUnits ? crankUnits.map((u) => u && u.id).filter(Boolean) : [];
      const unitsHtml = crankUnits
        ? (crankUnitIds.length
          ? `<span class="hwp-check-units" title="${esc(crankUnits.map((u) => (u && (u.label || u.id)) || '').filter(Boolean).join(' | '))}"><strong>Units using this crank (${crankUnitIds.length}):</strong> ${esc(crankUnitIds.join(', '))}</span>`
          : `<span class="hwp-check-units hwp-check-units-empty">No catalog units reference this crank</span>`)
        : '';
      return `
        <label class="hwp-check-row">
          <input type="checkbox" data-hwp-check="${esc(item.id)}" data-hwp-ids="${esc(JSON.stringify(ids))}"${checked} />
          <span class="hwp-check-main">
            <span class="hwp-check-title">${esc(item.label || item.id)}</span>
            ${item.meta ? `<span class="hwp-check-sub">${esc(item.meta)}</span>` : ''}
            ${unitsHtml}
          </span>
        </label>`;
    }).join('');
    const more = items.length > shown.length
      ? `<div class="hwp-check-note">Showing ${shown.length} of ${items.length} matches. Type in the search box to narrow the list.</div>`
      : '';
    wrap.innerHTML = rows + more;
  }

  function renderTabCounts() {
    if (!modalEl) return;
    const labels = {
      units: 'Units',
      cranks: 'Cranks',
      masterWeights: 'Master Weights',
      auxWeights: 'Aux Weights'
    };
    modalEl.querySelectorAll('[data-hwp-tab]').forEach((btn) => {
      const k = btn.dataset.hwpTab;
      btn.textContent = `${labels[k]} (${modalState.draft[k].size})`;
      btn.classList.toggle('active', k === modalState.tab);
    });
  }

  function renderSidebar() {
    if (!modalEl) return;
    const hp = HP();
    const listWrap = modalEl.querySelector('[data-hwp-modal="profileList"]');
    if (!listWrap || !hp) return;
    const profiles = hp.list();
    const activeId = hp.getActiveId();
    const itemsHtml = [
      `<button type="button" class="hwp-pitem${!activeId ? ' editing' : ''}" data-hwp-switch="">
        <div class="hwp-pitem-name">
          <span>All Equipment (No Filter)</span>
          ${!activeId ? '<span class="hwp-pitem-active">ACTIVE</span>' : ''}
        </div>
        <div class="hwp-pitem-meta">Default global catalog view</div>
      </button>`,
      ...profiles.map((p) => {
        const isEditing = !modalState.isNew && modalState.selectedId === p.id;
        const isActive = activeId === p.id;
        return `<button type="button" class="hwp-pitem${isEditing ? ' editing' : ''}" data-hwp-edit="${esc(p.id)}">
          <div class="hwp-pitem-name">
            <span>${esc(p.name)}</span>
            ${isActive ? '<span class="hwp-pitem-active">ACTIVE</span>' : ''}
          </div>
          <div class="hwp-pitem-meta">${esc(hp.summaryText(p))}</div>
        </button>`;
      })
    ].join('');
    listWrap.innerHTML = itemsHtml;

    const delBtn = modalEl.querySelector('[data-hwp-modal="delete"]');
    const cloneBtn = modalEl.querySelector('[data-hwp-modal="clone"]');
    const useBtn = modalEl.querySelector('[data-hwp-modal="useActive"]');
    const hasSaved = !modalState.isNew && Boolean(modalState.selectedId && hp.get(modalState.selectedId));
    if (delBtn) delBtn.disabled = !hasSaved;
    if (cloneBtn) cloneBtn.disabled = !hasSaved;
    if (useBtn) useBtn.disabled = !hasSaved || activeId === modalState.selectedId;
  }

  function renderModal() {
    if (!modalEl) return;
    renderSidebar();
    const nameInp = modalEl.querySelector('[data-hwp-modal="name"]');
    if (nameInp && nameInp.value !== modalState.name) nameInp.value = modalState.name;
    const searchInp = modalEl.querySelector('[data-hwp-modal="search"]');
    if (searchInp && searchInp.value !== modalState.search) searchInp.value = modalState.search;
    const selOnlyChk = modalEl.querySelector('[data-hwp-modal="selectedOnly"]');
    if (selOnlyChk) selOnlyChk.checked = modalState.selectedOnly;
    const heading = modalEl.querySelector('[data-hwp-modal="editorTitle"]');
    if (heading) heading.textContent = modalState.isNew ? 'New Hardware Profile' : `Edit Profile`;
    renderTabCounts();
    renderChecklist();
    setModalStatus(modalState.status, modalState.statusKind);
  }

  function ensureModal() {
    if (modalEl) return modalEl;
    injectStyles();
    const el = document.createElement('div');
    el.id = MODAL_ID;
    el.className = 'hwp-overlay';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Hardware Profiles Manager');
    el.innerHTML = `
      <div class="hwp-modal">
        <div class="hwp-modal-hdr">
          <div>
            <h3>Hardware Profiles Manager</h3>
            <p>UI filter lists only — full master catalogs remain loaded for calculations, hydration, and file imports.</p>
          </div>
          <button type="button" class="hwp-btn" data-hwp-modal="close" aria-label="Close">&times; Close</button>
        </div>
        <div class="hwp-modal-body">
          <aside class="hwp-sidebar">
            <div class="hwp-sidebar-actions">
              <button type="button" class="hwp-btn hwp-btn-primary" data-hwp-modal="new">+ New</button>
              <button type="button" class="hwp-btn" data-hwp-modal="clone">Clone</button>
              <button type="button" class="hwp-btn hwp-btn-danger" data-hwp-modal="delete">Delete</button>
            </div>
            <div class="hwp-profile-list" data-hwp-modal="profileList"></div>
            <div class="hwp-io-row">
              <button type="button" class="hwp-btn" data-hwp-modal="export">Export JSON</button>
              <label class="hwp-btn" style="cursor:pointer;">
                Import JSON
                <input type="file" accept=".json,application/json" data-hwp-modal="import" hidden />
              </label>
            </div>
          </aside>
          <section class="hwp-editor">
            <div class="hwp-editor-top">
              <div class="hwp-field">
                <label for="hwpNameInput" data-hwp-modal="editorTitle">Profile Name</label>
                <input type="text" id="hwpNameInput" class="hwp-input" data-hwp-modal="name" maxlength="120" placeholder="e.g. North Field Stock, Area B Units..." />
              </div>
              <button type="button" class="hwp-btn" data-hwp-modal="useActive">Set Active</button>
            </div>
            <div class="hwp-tabs">
              <button type="button" class="hwp-tab active" data-hwp-tab="units">Units (0)</button>
              <button type="button" class="hwp-tab" data-hwp-tab="cranks">Cranks (0)</button>
              <button type="button" class="hwp-tab" data-hwp-tab="masterWeights">Master Weights (0)</button>
              <button type="button" class="hwp-tab" data-hwp-tab="auxWeights">Aux Weights (0)</button>
            </div>
            <div class="hwp-checklist-tools">
              <input type="search" class="hwp-input" data-hwp-modal="search" placeholder="Search master catalog..." />
              <label class="hwp-toggle"><input type="checkbox" data-hwp-modal="selectedOnly" /><span>Selected only</span></label>
              <button type="button" class="hwp-btn" data-hwp-modal="selectFiltered">Select Filtered</button>
              <button type="button" class="hwp-btn" data-hwp-modal="clearTab">Clear Tab</button>
            </div>
            <div class="hwp-checklist-wrap" data-hwp-modal="checklist"></div>
          </section>
        </div>
        <div class="hwp-modal-ftr">
          <div class="hwp-modal-status" data-hwp-modal="status"></div>
          <button type="button" class="hwp-btn" data-hwp-modal="close">Cancel</button>
          <button type="button" class="hwp-btn hwp-btn-primary" data-hwp-modal="save">Save Profile</button>
        </div>
      </div>
    `;

    el.addEventListener('click', (e) => {
      if (e.target === el) {
        closeManager();
        return;
      }
      const hp = HP();
      if (!hp) return;

      const closeBtn = e.target.closest('[data-hwp-modal="close"]');
      if (closeBtn) { closeManager(); return; }

      const switchBtn = e.target.closest('[data-hwp-switch]');
      if (switchBtn) {
        hp.setActive(switchBtn.dataset.hwpSwitch || null);
        setModalStatus('Switched to "All Equipment (No Filter)".', 'ok');
        renderSidebar();
        return;
      }

      const editBtn = e.target.closest('[data-hwp-edit]');
      if (editBtn) {
        const p = hp.get(editBtn.dataset.hwpEdit);
        if (p) {
          loadDraftFromProfile(p);
          setModalStatus(`Editing "${p.name}".`, '');
          renderModal();
        }
        return;
      }

      const tabBtn = e.target.closest('[data-hwp-tab]');
      if (tabBtn) {
        modalState.tab = tabBtn.dataset.hwpTab;
        modalState.search = '';
        renderModal();
        return;
      }

      const actionBtn = e.target.closest('[data-hwp-modal]');
      if (!actionBtn) return;
      const act = actionBtn.dataset.hwpModal;

      if (act === 'new') {
        loadDraftFromProfile(null);
        setModalStatus('Pick allowed items from the master catalog, then click Save Profile.', '');
        renderModal();
        el.querySelector('[data-hwp-modal="name"]')?.focus();
      } else if (act === 'clone') {
        if (!modalState.selectedId) return;
        const copy = hp.cloneProfile(modalState.selectedId);
        if (copy) {
          loadDraftFromProfile(copy);
          setModalStatus(`Cloned profile as "${copy.name}".`, 'ok');
          renderModal();
        }
      } else if (act === 'delete') {
        if (!modalState.selectedId) return;
        const target = hp.get(modalState.selectedId);
        if (!target) return;
        if (typeof root.confirm === 'function' && !root.confirm(`Delete Hardware Profile "${target.name}"?`)) return;
        hp.remove(target.id);
        const next = hp.getActive() || hp.list()[0] || null;
        loadDraftFromProfile(next);
        setModalStatus(`Deleted "${target.name}".`, 'ok');
        renderModal();
      } else if (act === 'useActive') {
        if (!modalState.selectedId) return;
        hp.setActive(modalState.selectedId);
        const p = hp.get(modalState.selectedId);
        setModalStatus(p ? `Active filter set to "${p.name}". Existing selections kept intact.` : '', 'ok');
        renderSidebar();
      } else if (act === 'selectFiltered') {
        const items = filteredCatalogForTab(modalState.tab);
        const set = modalState.draft[modalState.tab];
        items.forEach((it) => catalogItemIds(it).forEach((id) => set.add(id)));
        renderTabCounts();
        renderChecklist();
      } else if (act === 'clearTab') {
        modalState.draft[modalState.tab].clear();
        renderTabCounts();
        renderChecklist();
      } else if (act === 'export') {
        downloadJSON('suite-hardware-profiles.json', hp.exportJSON());
        setModalStatus('Exported hardware profiles JSON.', 'ok');
      } else if (act === 'save') {
        const name = String(modalState.name || '').trim();
        if (!name) {
          setModalStatus('Please enter a profile name.', 'err');
          el.querySelector('[data-hwp-modal="name"]')?.focus();
          return;
        }
        const saved = hp.save({
          id: modalState.isNew ? null : modalState.selectedId,
          name,
          allowed: {
            units: Array.from(modalState.draft.units),
            cranks: Array.from(modalState.draft.cranks),
            masterWeights: Array.from(modalState.draft.masterWeights),
            auxWeights: Array.from(modalState.draft.auxWeights)
          }
        });
        loadDraftFromProfile(saved);
        setModalStatus(`Saved "${saved.name}" (${hp.summaryText(saved)}).`, 'ok');
        renderModal();
      }
    });

    el.addEventListener('input', (e) => {
      const role = e.target?.dataset?.hwpModal;
      if (role === 'name') {
        modalState.name = e.target.value;
      } else if (role === 'search') {
        modalState.search = e.target.value;
        renderChecklist();
      }
    });

    el.addEventListener('change', (e) => {
      const t = e.target;
      if (!t) return;
      if (t.dataset?.hwpCheck !== undefined) {
        const id = t.dataset.hwpCheck;
        let ids = [id];
        if (t.dataset.hwpIds) {
          try {
            const parsed = JSON.parse(t.dataset.hwpIds);
            if (Array.isArray(parsed) && parsed.length) ids = parsed.map(String);
          } catch (_) {
            /* fall back to single id */
          }
        }
        const set = modalState.draft[modalState.tab];
        for (const itemId of ids) {
          if (t.checked) set.add(itemId);
          else set.delete(itemId);
        }
        renderTabCounts();
        if (modalState.selectedOnly) renderChecklist();
        return;
      }
      if (t.dataset?.hwpModal === 'selectedOnly') {
        modalState.selectedOnly = Boolean(t.checked);
        renderChecklist();
        return;
      }
      if (t.dataset?.hwpModal === 'import') {
        const file = t.files && t.files[0];
        if (!file) return;
        const hp = HP();
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const res = hp.importJSON(String(reader.result));
            const next = hp.getActive() || hp.list()[0] || null;
            loadDraftFromProfile(next);
            setModalStatus(`Imported JSON: ${res.added} added, ${res.updated} updated (${res.total} total).`, 'ok');
            renderModal();
          } catch (err) {
            setModalStatus(`Import failed: ${err.message || err}`, 'err');
          }
        };
        reader.readAsText(file);
        t.value = '';
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modalEl && !modalEl.hidden) {
        closeManager();
      }
    });

    document.body.appendChild(el);
    modalEl = el;
    return el;
  }

  function openManager(initialProfileId) {
    const hp = HP();
    if (!hp) return;
    ensureModal();
    const target = initialProfileId
      ? hp.get(initialProfileId)
      : (hp.getActive() || hp.list()[0] || null);
    loadDraftFromProfile(target);
    modalState.tab = 'units';
    setModalStatus(target ? `Editing "${target.name}".` : 'Create a new Hardware Profile to filter dropdowns.', '');
    modalEl.hidden = false;
    renderModal();
  }

  function closeManager() {
    if (modalEl) modalEl.hidden = true;
  }

  root.HardwareProfilesUI = {
    setCatalogProvider,
    getCatalog,
    mountInlineBar,
    refreshAllBars,
    openManager,
    closeManager
  };
})(typeof window !== 'undefined' ? window : globalThis);
