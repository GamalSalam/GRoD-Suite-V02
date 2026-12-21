/**
 * GSDyno-Suite - Quick Access storage (js/quick_access.js)
 *
 * Keeps a tiny local history of the equipment the user has selected:
 *   - recent pumping units
 *   - recent cranks (by CID)
 *   - recent counterweight sets (crank + 4 slots)
 *   - named profiles (unit + stroke + crank + rotation + 4 counterweight slots)
 *
 * Stored in localStorage when available (works on file:// in Chrome/Edge);
 * falls back to in-memory storage when localStorage is blocked.
 * No server, no network, no dependencies.
 */
(function (root) {
  'use strict';

  const GSDyno = (root.GSDyno = root.GSDyno || {});
  const STORAGE_KEY = 'gsdyno-quick-access-v1';
  const MAX_PROFILES = 30;
  const MAX_RECENT = 8;
  const RECENT_KINDS = ['units', 'cranks', 'cws'];

  let memory = null;

  function emptyData() {
    return {
      profiles: [],
      recent: { units: [], cranks: [], cws: [] }
    };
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

  function normalizeSlots(slots) {
    const arr = Array.isArray(slots) ? slots : [];
    return Array.from({ length: 4 }, (_, i) => {
      const s = arr[i] || {};
      const moveNum = s.move === null || s.move === undefined || s.move === '' ? null : Number(s.move);
      return {
        masterId: Number(s.masterId) || 0,
        auxId: Number(s.auxId) || 0,
        move: Number.isFinite(moveNum) ? moveNum : null
      };
    });
  }

  function normalizeSnapshot(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const strokeNum = src.strokeSl === null || src.strokeSl === undefined || src.strokeSl === ''
      ? null : Number(src.strokeSl);
    const rot = String(src.rotation === undefined || src.rotation === null ? '-1' : src.rotation);
    return {
      unitKey: String(src.unitKey || ''),
      strokeSl: Number.isFinite(strokeNum) ? strokeNum : null,
      crankCid: src.crankCid === null || src.crankCid === undefined || src.crankCid === ''
        ? null : (Number.isFinite(Number(src.crankCid)) ? Number(src.crankCid) : null),
      rotation: rot === '1' ? '1' : '-1',
      slots: normalizeSlots(src.slots)
    };
  }

  function normalizeData(raw) {
    const out = emptyData();
    if (!raw || typeof raw !== 'object') return out;
    if (Array.isArray(raw.profiles)) {
      out.profiles = raw.profiles
        .filter((p) => p && typeof p === 'object')
        .map((p) => ({
          id: String(p.id || p.name || ''),
          name: String(p.name || p.unitKey || 'Profile'),
          savedAt: Number(p.savedAt) || 0,
          ...normalizeSnapshot(p)
        }))
        .slice(0, MAX_PROFILES);
    }
    if (raw.recent && typeof raw.recent === 'object') {
      for (const kind of RECENT_KINDS) {
        if (Array.isArray(raw.recent[kind])) {
          out.recent[kind] = raw.recent[kind]
            .filter((it) => it && typeof it === 'object')
            .slice(0, MAX_RECENT);
        }
      }
      out.recent.cws = out.recent.cws.map((it) => ({
        ...it,
        crankCid: Number.isFinite(Number(it.crankCid)) ? Number(it.crankCid) : it.crankCid,
        slots: normalizeSlots(it.slots)
      }));
    }
    return out;
  }

  function read() {
    const s = storage();
    if (s) {
      try {
        const raw = s.getItem(STORAGE_KEY);
        if (raw) return normalizeData(JSON.parse(raw));
      } catch (_) { /* fall through to memory */ }
    }
    if (!memory) memory = emptyData();
    return clone(memory);
  }

  function write(data) {
    const clean = normalizeData(data);
    memory = clone(clean);
    const s = storage();
    if (s) {
      try {
        s.setItem(STORAGE_KEY, JSON.stringify(clean));
        return true;
      } catch (_) { /* storage full or blocked */ }
    }
    return false;
  }

  function makeId() {
    return 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function dedupeKey(kind, item) {
    if (kind === 'units') return String(item.unitKey || '');
    if (kind === 'cranks') return String(item.cid == null ? '' : item.cid);
    if (kind === 'cws') {
      const slots = normalizeSlots(item.slots);
      const slotKey = slots.map((s) => `${s.masterId}:${s.auxId}`).join(',');
      return `${item.crankCid == null ? '' : item.crankCid}|${slotKey}`;
    }
    return '';
  }

  function cleanRecentItem(kind, item, ts) {
    const src = item && typeof item === 'object' ? item : {};
    if (kind === 'units') {
      return {
        unitKey: String(src.unitKey || ''),
        desc: String(src.desc || ''),
        ts
      };
    }
    if (kind === 'cranks') {
      return {
        cid: src.cid == null ? null : Number(src.cid),
        label: String(src.label || ''),
        ts
      };
    }
    return {
      crankCid: Number(src.crankCid),
      slots: normalizeSlots(src.slots),
      label: String(src.label || ''),
      ts
    };
  }

  function listProfiles() {
    return read().profiles;
  }

  function saveProfile(name, snapshot) {
    const data = read();
    const snap = normalizeSnapshot(snapshot);
    const cleanName = String(name || '').trim() || snap.unitKey || 'Profile';
    const now = Date.now();
    const existing = data.profiles.find((p) => p.name.toLowerCase() === cleanName.toLowerCase());
    let profile;
    if (existing) {
      const others = data.profiles.filter((p) => p.id !== existing.id);
      profile = { id: existing.id, name: cleanName, savedAt: now, ...snap };
      data.profiles = [profile, ...others];
    } else {
      profile = { id: makeId(), name: cleanName, savedAt: now, ...snap };
      data.profiles.unshift(profile);
    }
    data.profiles = data.profiles.slice(0, MAX_PROFILES);
    write(data);
    return clone(profile);
  }

  function deleteProfile(id) {
    const data = read();
    const key = String(id);
    const before = data.profiles.length;
    data.profiles = data.profiles.filter((p) => p.id !== key);
    if (data.profiles.length === before) return false;
    write(data);
    return true;
  }

  /** Add or move an asset to the front of the recent list for `kind`. */
  function addRecent(kind, item) {
    if (!RECENT_KINDS.includes(kind) || !item) return false;
    const data = read();
    const key = dedupeKey(kind, item);
    if (!key || key === '|' || key === '||') return false;
    const now = Date.now();
    const clean = cleanRecentItem(kind, item, now);
    const list = data.recent[kind].filter((it) => dedupeKey(kind, it) !== key);
    list.unshift(clean);
    data.recent[kind] = list.slice(0, MAX_RECENT);
    write(data);
    return true;
  }

  function listRecent(kind) {
    if (!RECENT_KINDS.includes(kind)) return [];
    return read().recent[kind];
  }

  function clearRecent(kind) {
    const data = read();
    if (kind && RECENT_KINDS.includes(kind)) data.recent[kind] = [];
    else data.recent = { units: [], cranks: [], cws: [] };
    return write(data);
  }

  function clearAll() {
    const data = emptyData();
    return write(data);
  }

  GSDyno.QuickAccess = {
    STORAGE_KEY,
    listProfiles,
    saveProfile,
    deleteProfile,
    addRecent,
    listRecent,
    clearRecent,
    clearAll
  };
})(typeof window !== 'undefined' ? window : globalThis);
