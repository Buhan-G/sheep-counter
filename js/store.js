// Storage: projects, patterns and settings in localStorage; photos in IndexedDB.
// Everything stays on this device.
const Store = (function () {
  const KEY = 'sheep-counter/v1';
  const PATTERN_KEY = 'sheep-counter/pattern/';
  let state = null;

  function load() {
    if (state) return state;
    try { state = JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { state = null; }
    if (!state) state = { projects: [], settings: { sound: true } };
    if (!state.settings) state.settings = { sound: true };
    return state;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('save failed', e); }
  }
  function getPattern(id) {
    try { return JSON.parse(localStorage.getItem(PATTERN_KEY + id)); } catch (e) { return null; }
  }
  function putPattern(p) {
    localStorage.setItem(PATTERN_KEY + p.id, JSON.stringify(p));
  }
  function deletePattern(id) { localStorage.removeItem(PATTERN_KEY + id); }

  // ---- images (IndexedDB) ----
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      const req = indexedDB.open('sheep-counter', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('images'); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbp;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        const t = d.transaction('images', mode);
        const r = fn(t.objectStore('images'));
        t.oncomplete = function () { resolve(r && r.result); };
        t.onerror = function () { reject(t.error); };
      });
    });
  }
  function putImage(key, blob) { return tx('readwrite', function (s) { return s.put(blob, key); }); }
  function getImage(key) { return tx('readonly', function (s) { return s.get(key); }); }
  function deleteImage(key) { return tx('readwrite', function (s) { return s.delete(key); }); }
  function allImageKeys() { return tx('readonly', function (s) { return s.getAllKeys(); }); }

  // ask the browser to keep our data (helps on iPhone/iPad)
  if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(function () {}); }

  return { load, save, getPattern, putPattern, deletePattern, putImage, getImage, deleteImage, allImageKeys };
})();
