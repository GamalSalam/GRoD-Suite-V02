/**
 * GRoD Suite - Scoped Hardware Profiles (js/hardware-profiles.js)
 *
 * UI-filter-only profiles shared across GRoD and GSDyno:
 *   {
 *     id,
 *     name,
 *     allowed: {
 *       units: string[],
 *       cranks: string[],
 *       masterWeights: string[],
 *       auxWeights: string[]
 *     },
 *     createdAt,
 *     updatedAt
 *   }
 *
 * Core guarantees:
 *   - NEVER mutates or strips the master catalog.
 *   - NEVER blocks calculations, state hydration, or file imports.
 *   - Default activeId is null ("All Equipment (No Filter)").
 *   - Transient "Show All" toggle temporarily bypasses filtering without editing the profile.
 *   - If a currently selected/imported ID is NOT in the active profile, filterItems()
 *     keeps and injects it with an external tag (" (Not in profile)") so UI values never reset.
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'suite-hardware-profiles-v1';
  const MAX_PROFILES = 200;
  const CATEGORIES = ['units', 'cranks', 'masterWeights', 'auxWeights'];
  const EXTERNAL_TAG = ' (Not in profile)';

  let memory = null;
  let showAll = false;
  let storageWired = false;
  const listeners = new Set();

  function nowMs() {
    return Date.now();
  }

  function genId() {
    return 'hp-' + nowMs().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  function storage() {
    try {
      return root.localStorage || null;
    } catch (_) {
      return null;
    }
  }

  function normUnitKey(raw) {
    return String(raw == null ? '' : raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function normalizeIdList(arr) {
    if (!Array.isArray(arr)) return [];
    const seen = new Set();
    const out = [];
    for (const v of arr) {
      if (v === null || v === undefined) continue;
      const s = String(v).trim();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out;
  }

  function normalizeAllowed(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      units: normalizeIdList(src.units),
      cranks: normalizeIdList(src.cranks),
      masterWeights: normalizeIdList(src.masterWeights),
      auxWeights: normalizeIdList(src.auxWeights)
    };
  }

  function normalizeProfile(raw, forcedId) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const name = String(src.name || '').trim().slice(0, 120) || 'Untitled Profile';
    const created = Number(src.createdAt);
    const updated = Number(src.updatedAt);
    return {
      id: forcedId != null ? String(forcedId) : (src.id ? String(src.id) : genId()),
      name,
      allowed: normalizeAllowed(src.allowed),
      createdAt: Number.isFinite(created) && created > 0 ? created : nowMs(),
      updatedAt: Number.isFinite(updated) && updated > 0 ? updated : nowMs()
    };
  }

  function emptyData() {
    return { activeId: null, profiles: [] };
  }

  function normalizeData(raw) {
    const out = emptyData();
    if (!raw || typeof raw !== 'object') return out;
    if (Array.isArray(raw.profiles)) {
      const seen = new Set();
      out.profiles = raw.profiles
        .filter((p) => p && typeof p === 'object')
        .map((p) => normalizeProfile(p))
        .filter((p) => {
          if (!p.id || seen.has(p.id)) return false;
          seen.add(p.id);
          return true;
        })
        .slice(0, MAX_PROFILES);
    }
    if (raw.activeId && out.profiles.some((p) => p.id === String(raw.activeId))) {
      out.activeId = String(raw.activeId);
    }
    return out;
  }

  function read() {
    ensureStorageListener();
    const s = storage();
    if (s) {
      try {
        const raw = s.getItem(STORAGE_KEY);
        if (raw) {
          const clean = normalizeData(JSON.parse(raw));
          memory = clone(clean);
          return clean;
        }
        return emptyData();
      } catch (_) {
        /* fall through to memory */
      }
    }
    if (!memory) memory = emptyData();
    return clone(memory);
  }

  function emit(reason) {
    const detail = {
      reason: reason || 'update',
      activeId: getActiveId(),
      showAll
    };
    listeners.forEach((fn) => {
      try {
        fn(detail);
      } catch (err) {
        if (root.console && root.console.error) {
          root.console.error('HardwareProfiles listener error:', err);
        }
      }
    });
  }

  function write(data, reason) {
    const clean = normalizeData(data);
    memory = clone(clean);
    let persisted = false;
    const s = storage();
    if (s) {
      try {
        s.setItem(STORAGE_KEY, JSON.stringify(clean));
        persisted = true;
      } catch (_) {
        /* storage blocked or full */
      }
    }
    emit(reason || 'write');
    return persisted;
  }

  function ensureStorageListener() {
    if (storageWired) return;
    if (typeof root.addEventListener !== 'function') return;
    storageWired = true;
    root.addEventListener('storage', (e) => {
      if (!e || !e.key || e.key === STORAGE_KEY) {
        emit('storage');
      }
    });
  }

  /* ---- CRUD ---- */
  function list() {
    return read().profiles;
  }

  function get(id) {
    if (id === null || id === undefined || id === '') return null;
    const key = String(id);
    return read().profiles.find((p) => p.id === key) || null;
  }

  function save(input) {
    const data = read();
    const src = input && typeof input === 'object' ? input : {};
    const requestedId = src.id ? String(src.id) : null;
    const idx = requestedId ? data.profiles.findIndex((p) => p.id === requestedId) : -1;
    const existing = idx >= 0 ? data.profiles[idx] : null;
    const now = nowMs();
    const profile = normalizeProfile({
      ...src,
      id: existing ? existing.id : (requestedId || genId()),
      createdAt: existing ? existing.createdAt : (Number(src.createdAt) || now),
      updatedAt: now
    }, existing ? existing.id : (requestedId || null));
    if (existing) data.profiles[idx] = profile;
    else data.profiles.unshift(profile);
    data.profiles = data.profiles.slice(0, MAX_PROFILES);
    write(data, existing ? 'update' : 'create');
    return clone(profile);
  }

  function remove(id) {
    if (id === null || id === undefined || id === '') return false;
    const key = String(id);
    const data = read();
    const before = data.profiles.length;
    data.profiles = data.profiles.filter((p) => p.id !== key);
    if (data.profiles.length === before) return false;
    if (data.activeId === key) data.activeId = null;
    write(data, 'delete');
    return true;
  }

  function cloneProfile(id, newName) {
    const src = get(id);
    if (!src) return null;
    const copyName = newName ? String(newName).trim() : `${src.name} (Copy)`;
    return save({
      name: copyName.slice(0, 120),
      allowed: clone(src.allowed)
    });
  }

  function getActiveId() {
    return read().activeId || null;
  }

  function getActive() {
    const data = read();
    if (!data.activeId) return null;
    return data.profiles.find((p) => p.id === data.activeId) || null;
  }

  function setActive(id) {
    const data = read();
    const nextId = id ? String(id) : null;
    data.activeId = nextId && data.profiles.some((p) => p.id === nextId) ? nextId : null;
    write(data, 'active');
    return data.activeId;
  }

  /* ---- Transient Show All toggle ---- */
  function getShowAll() {
    return Boolean(showAll);
  }

  function setShowAll(val) {
    const next = Boolean(val);
    if (showAll === next) return showAll;
    showAll = next;
    emit('showAll');
    return showAll;
  }

  function toggleShowAll() {
    return setShowAll(!showAll);
  }

  function isFiltering() {
    return Boolean(getActive() && !showAll);
  }

  /* ---- Offline JSON export / import ---- */
  function exportJSON() {
    const data = read();
    return JSON.stringify({
      format: 'grod-suite-hardware-profiles',
      version: 1,
      exportedAt: new Date().toISOString(),
      activeId: data.activeId,
      profiles: data.profiles
    }, null, 2);
  }

  function importJSON(text, opts = {}) {
    let parsed;
    try {
      parsed = JSON.parse(String(text));
    } catch (_) {
      throw new Error('Invalid JSON file.');
    }
    const incoming = Array.isArray(parsed)
      ? parsed
      : (parsed && Array.isArray(parsed.profiles) ? parsed.profiles : null);
    if (!incoming) {
      throw new Error('No "profiles" list found in this JSON file.');
    }

    const data = read();
    if (opts.replace) {
      data.profiles = [];
      data.activeId = null;
    }

    let added = 0;
    let updated = 0;
    const now = nowMs();
    for (const raw of incoming) {
      if (!raw || typeof raw !== 'object') continue;
      const rawId = raw.id ? String(raw.id).trim() : '';
      const idx = rawId ? data.profiles.findIndex((p) => p.id === rawId) : -1;
      const base = normalizeProfile(raw, idx >= 0 ? rawId : (rawId || null));
      if (idx >= 0) {
        base.createdAt = data.profiles[idx].createdAt || base.createdAt;
        base.updatedAt = now;
        data.profiles[idx] = base;
        updated++;
      } else {
        if (!base.id || data.profiles.some((p) => p.id === base.id)) {
          base.id = genId();
        }
        base.createdAt = now;
        base.updatedAt = now;
        data.profiles.unshift(base);
        added++;
      }
    }
    if (opts.replace && parsed && parsed.activeId && data.profiles.some((p) => p.id === String(parsed.activeId))) {
      data.activeId = String(parsed.activeId);
    }
    data.profiles = data.profiles.slice(0, MAX_PROFILES);
    write(data, 'import');
    return { added, updated, total: data.profiles.length };
  }

  function clearAll() {
    showAll = false;
    memory = emptyData();
    const s = storage();
    if (s) {
      try { s.removeItem(STORAGE_KEY); } catch (_) { /* ignore */ }
    }
    emit('clear');
    return true;
  }

  /* ---- Non-destructive UI filter helpers ---- */
  function buildAllowedMatchers(category, profile) {
    const rawList = profile && profile.allowed && Array.isArray(profile.allowed[category])
      ? profile.allowed[category]
      : [];
    const exact = new Set();
    const lower = new Set();
    const unitNorm = category === 'units' ? new Set() : null;
    for (const entry of rawList) {
      const s = String(entry == null ? '' : entry).trim();
      if (!s) continue;
      exact.add(s);
      lower.add(s.toLowerCase());
      if (unitNorm) {
        const n = normUnitKey(s);
        if (n) unitNorm.add(n);
      }
    }
    return { exact, lower, unitNorm };
  }

  function matchesId(category, id, matchers) {
    const s = String(id == null ? '' : id).trim();
    if (!s) return false;
    if (matchers.exact.has(s) || matchers.lower.has(s.toLowerCase())) return true;
    if (matchers.unitNorm) {
      const n = normUnitKey(s);
      if (n && matchers.unitNorm.has(n)) return true;
    }
    return false;
  }

  /**
   * Returns true if the given ID is allowed under the specified (or active) profile.
   * When no profile is active, or when "Show All" is active (for active-profile checks), returns true.
   */
  function isAllowed(category, id, profileOpt) {
    if (!CATEGORIES.includes(category)) return true;
    const explicit = profileOpt !== undefined;
    const profile = explicit ? profileOpt : (showAll ? null : getActive());
    if (!profile) return true;
    const matchers = buildAllowedMatchers(category, profile);
    return matchesId(category, id, matchers);
  }

  /**
   * Non-destructive dropdown filter helper.
   *
   * NEVER mutates the input array or its items.
   * If `selectedId` is non-empty (and not in `skipValues`) and is absent from the
   * filtered list, injects it at the top tagged with `tag` (default: " (Not in profile)").
   *
   * @param {'units'|'cranks'|'masterWeights'|'auxWeights'} category
   * @param {Array} items
   * @param {object} [options]
   *   - getId(item): string
   *   - getLabel(item): string
   *   - getAltIds?(item): string[]  (optional secondary IDs for matching, e.g. CrankID label)
   *   - selectedId?: string|number
   *   - lookupSelected?(selectedIdStr): item|null
   *   - skipValues?: string[] (default: [] — callers can pass ['0'] for weight None option)
   *   - tag?: string (default: " (Not in profile)")
   *   - externalAlways?: boolean (if true, also check `selectedId` even when item list is a search subset)
   *   - profile?: object|null (override active profile, for testing)
   *   - showAll?: boolean (override transient showAll flag, for testing)
   */
  function filterItems(category, items, options) {
    const src = Array.isArray(items) ? items : [];
    const opt = options && typeof options === 'object' ? options : {};
    const getId = typeof opt.getId === 'function' ? opt.getId : (x) => (x && x.id != null ? String(x.id) : String(x));
    const getLabel = typeof opt.getLabel === 'function' ? opt.getLabel : (x) => (x && x.label != null ? String(x.label) : getId(x));
    const getAltIds = typeof opt.getAltIds === 'function' ? opt.getAltIds : null;
    const skip = new Set(Array.isArray(opt.skipValues) ? opt.skipValues.map((v) => String(v)) : []);
    const tag = typeof opt.tag === 'string' ? opt.tag : EXTERNAL_TAG;

    const profile = opt.profile !== undefined ? opt.profile : getActive();
    const bypass = opt.showAll !== undefined ? Boolean(opt.showAll) : showAll;
    const filtering = Boolean(profile && !bypass && CATEGORIES.includes(category));
    const matchers = filtering ? buildAllowedMatchers(category, profile) : null;

    const itemMatches = (item) => {
      if (!filtering) return true;
      const id = getId(item);
      if (matchesId(category, id, matchers)) return true;
      if (getAltIds) {
        const alts = getAltIds(item);
        if (Array.isArray(alts)) {
          for (const alt of alts) {
            if (matchesId(category, alt, matchers)) return true;
          }
        }
      }
      return false;
    };

    const out = [];
    for (const item of src) {
      const val = String(getId(item) == null ? '' : getId(item));
      if (!filtering || itemMatches(item)) {
        out.push({
          item,
          value: val,
          label: String(getLabel(item) == null ? val : getLabel(item)),
          external: false
        });
      }
    }

    const selRaw = opt.selectedId;
    const selStr = selRaw === null || selRaw === undefined ? '' : String(selRaw).trim();
    let externalInjected = false;

    if (selStr && !skip.has(selStr)) {
      const inOut = out.some((entry) => entry.value === selStr);
      if (!inOut) {
        let foundItem = src.find((it) => String(getId(it)) === selStr) || null;
        if (!foundItem && typeof opt.lookupSelected === 'function') {
          foundItem = opt.lookupSelected(selStr) || null;
        }
        const outsideProfile = filtering
          ? (foundItem ? !itemMatches(foundItem) : !matchesId(category, selStr, matchers))
          : false;
        const baseLabel = foundItem ? String(getLabel(foundItem) == null ? selStr : getLabel(foundItem)) : selStr;
        const suffix = outsideProfile
          ? tag
          : (opt.currentTag != null ? opt.currentTag : (!foundItem ? ' (Current)' : ''));
        out.unshift({
          item: foundItem,
          value: foundItem ? String(getId(foundItem)) : selStr,
          label: suffix && !baseLabel.endsWith(suffix) ? baseLabel + suffix : baseLabel,
          external: outsideProfile
        });
        if (outsideProfile) externalInjected = true;
      }
    }

    return {
      items: out,
      filtered: filtering,
      externalInjected,
      totalCount: src.length,
      shownCount: out.length,
      profile
    };
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function summaryText(profile) {
    if (!profile || !profile.allowed) return 'All equipment';
    const a = profile.allowed;
    return `${(a.units || []).length}u / ${(a.cranks || []).length}c / ${(a.masterWeights || []).length}m / ${(a.auxWeights || []).length}a`;
  }

  root.HardwareProfiles = {
    STORAGE_KEY,
    CATEGORIES,
    EXTERNAL_TAG,
    list,
    get,
    save,
    upsert: save,
    remove,
    delete: remove,
    cloneProfile,
    duplicate: cloneProfile,
    getActiveId,
    getActive,
    setActive,
    getShowAll,
    setShowAll,
    toggleShowAll,
    isFiltering,
    exportJSON,
    importJSON,
    clearAll,
    isAllowed,
    filterItems,
    onChange,
    summaryText,
    normUnitKey
  };
})(typeof window !== 'undefined' ? window : globalThis);
