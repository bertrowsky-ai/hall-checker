(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RAUMFINDER = Object.assign(root.RAUMFINDER || {}, api);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const IMPORT_PREFIX = 'rf.import.';
  const PREFS_KEY = 'rf.preferences.v1';

  function memoryStorage() {
    const data = new Map();
    return {
      getItem: k => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: k => data.delete(k),
      keys: () => [...data.keys()]
    };
  }

  function browserStorage() {
    try {
      const s = window.localStorage;
      const probe = 'rf.probe';
      s.setItem(probe, '1');
      s.removeItem(probe);
      return s;
    } catch (e) {
      return memoryStorage();
    }
  }

  function createCache(storage) {
    const store = storage || browserStorage();

    function keys() {
      if (typeof store.keys === 'function') return store.keys();
      const out = [];
      for (let i = 0; i < store.length; i++) out.push(store.key(i));
      return out;
    }

    function saveImport(imp) {
      const stamp = Date.parse(imp.retrievedAt) || Date.now();
      const suffix = Math.random().toString(36).slice(2, 8);
      const key = `${IMPORT_PREFIX}${stamp}.${suffix}`;
      store.setItem(key, JSON.stringify(imp));
      return key;
    }

    function loadImports() {
      const out = [];
      for (const key of keys()) {
        if (key.indexOf(IMPORT_PREFIX) !== 0) continue;
        try {
          const value = JSON.parse(store.getItem(key));
          if (value && Array.isArray(value.slots)) out.push(value);
        } catch (e) {
          // Corrupt cache entries are ignored; the source HTML can be reimported.
        }
      }
      return out;
    }

    function prune(maxImports) {
      const limit = Math.max(1, maxImports || 24);
      const entries = keys().filter(k => k.indexOf(IMPORT_PREFIX) === 0);
      if (entries.length <= limit) return 0;
      const sorted = entries.map(k => {
        let time = 0;
        try { time = Date.parse(JSON.parse(store.getItem(k)).retrievedAt) || 0; } catch (e) { /* ignore */ }
        return { key: k, time };
      }).sort((a, b) => b.time - a.time);
      let removed = 0;
      for (const e of sorted.slice(limit)) {
        store.removeItem(e.key);
        removed++;
      }
      return removed;
    }

    function clearImports() {
      let removed = 0;
      for (const key of keys()) {
        if (key.indexOf(IMPORT_PREFIX) === 0) {
          store.removeItem(key);
          removed++;
        }
      }
      return removed;
    }

    function savePreferences(prefs) {
      store.setItem(PREFS_KEY, JSON.stringify(prefs));
    }

    function loadPreferences() {
      try {
        return JSON.parse(store.getItem(PREFS_KEY)) || {};
      } catch (e) {
        return {};
      }
    }

    return {
      storage: store,
      saveImport,
      loadImports,
      prune,
      clearImports,
      savePreferences,
      loadPreferences
    };
  }

  return { createCache, memoryStorage, browserStorage, IMPORT_PREFIX, PREFS_KEY };
});
