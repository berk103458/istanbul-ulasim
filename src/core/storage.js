// ---- Kalıcı depolama: IndexedDB (100MB+ destekli) + localStorage ----
import { FAVORITES_KEY, FAVORITE_FIELDS, favoriteFoldersFor } from "./favorites.js";

const DB_NAME = "istanbul-ulasim-v4";
const STORE_NAME = "kv";
const LS_PREFIX = "ulasim.";
const PREF_KEYS = new Set([
  FAVORITES_KEY, ...FAVORITE_FIELDS, "durak", "sonYerler", "sonHatlar", "savedPlaces",
  "tema", "theme", "appearance", "gorunum", "mapStyle", "proxyUrl", "trafik", "ispark", "dolum", "wifi", "kartTipi", "lang", "pilotLayers", "rotaTercih", "sonRota",
]);
const APPEARANCE_KEYS = new Set(["theme", "appearance", "gorunum"]);
const ACCOUNT_KEYS = new Set(["accountToken", "savedPlaces"]);

let dbPromise = null;
let favoriteWrites = Promise.resolve();
const favoriteSaveListeners = new Set();

function openDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function lsGet(key) {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function lsSet(key, val) {
  try {
    localStorage.setItem(LS_PREFIX + key, JSON.stringify(val));
    return true;
  } catch {
    return false;
  }
}

async function dbGet(key) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function dbSet(key, rec) {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(rec, key);
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function getRecord(key) {
  const saved = await dbGet(key);
  if (saved && !APPEARANCE_KEYS.has(key) && !ACCOUNT_KEYS.has(key)) return saved;
  const local = lsGet(key);
  return !saved || (local && local.t > saved.t) ? local : saved;
}

function isFavoriteRecord(record) {
  return Number.isFinite(record?.t) && record.d && FAVORITE_FIELDS.every((key) => Object.hasOwn(record.d, key));
}

async function readFavoriteRecord() {
  const dbRecord = await dbGet(FAVORITES_KEY);
  const backup = lsGet(FAVORITES_KEY);
  // A fallback write can be newer than IndexedDB after a failed transaction.
  if (isFavoriteRecord(dbRecord)) {
    return isFavoriteRecord(backup) && backup.t > dbRecord.t ? backup : dbRecord;
  }
  if (isFavoriteRecord(backup)) return backup;

  // Keep the legacy records as a fallback until the first successful snapshot write.
  const entries = await Promise.all(FAVORITE_FIELDS.map(async (key) => [key, await getRecord(key)]));
  return {
    t: Math.max(0, ...entries.map(([, record]) => Number.isFinite(record?.t) ? record.t : 0)),
    d: Object.fromEntries(entries.map(([key, record]) => [key, record?.d ?? null])),
  };
}

export const KV = {
  async get(key, maxAgeMs) {
    if (FAVORITE_FIELDS.includes(key)) {
      const { t, d } = await readFavoriteRecord();
      return maxAgeMs && Date.now() - t > maxAgeMs ? null : d[key] ?? null;
    }
    const rec = await getRecord(key);
    if (!rec || (maxAgeMs && Date.now() - rec.t > maxAgeMs)) return null;
    return rec.d;
  },

  async getFavorites() {
    return (await readFavoriteRecord()).d;
  },

  onFavoritesSaved(listener) {
    favoriteSaveListeners.add(listener);
    return () => favoriteSaveListeners.delete(listener);
  },

  updateFavorites(update) {
    async function write() {
      const previous = await readFavoriteRecord();
      const d = update(previous.d);
      const rec = { t: Math.max(Date.now(), previous.t + 1), d };
      const savedToDb = await dbSet(FAVORITES_KEY, rec);
      const savedToBackup = lsSet(FAVORITES_KEY, rec);
      if (!savedToDb && !savedToBackup) return null;
      for (const listener of favoriteSaveListeners) {
        try { listener(d); } catch {} // A downstream observer cannot fail a saved transaction.
      }
      return d;
    }

    // Serialize read-modify-write calls here and across tabs with Web Locks.
    const next = favoriteWrites.then(() => {
      const locks = globalThis.navigator?.locks;
      return locks ? locks.request(DB_NAME + ":favorites", write) : write();
    });
    favoriteWrites = next.catch(() => {});
    return next;
  },

  async set(key, d) {
    try {
      if (FAVORITE_FIELDS.includes(key)) {
        // Existing callers can mutate their arrays again before the write starts.
        const value = structuredClone(d);
        return Boolean(await KV.updateFavorites((favorites) => {
          const next = { ...favorites, [key]: value };
          if (key !== "favoriteFolders" && next.favoriteFolders) {
            next.favoriteFolders = favoriteFoldersFor(next);
          }
          return next;
        }));
      }
      if (APPEARANCE_KEYS.has(key)) {
        const rec = { t: Math.max(Date.now(), (lsGet(key)?.t || 0) + 1), d };
        const savedLocally = lsSet(key, rec);
        return (await dbSet(key, rec)) || savedLocally;
      }
      if (ACCOUNT_KEYS.has(key)) {
        const rec = { t: Math.max(Date.now(), (lsGet(key)?.t || 0) + 1), d };
        const savedLocally = lsSet(key, rec);
        return (await dbSet(key, rec)) || savedLocally;
      }
      const rec = { t: Date.now(), d };
      await dbSet(key, rec);
      if (PREF_KEYS.has(key)) lsSet(key, rec);
      return true;
    } catch {
      return false;
    }
  },

  async del(key) {
    try {
      if (FAVORITE_FIELDS.includes(key)) {
        await KV.set(key, null);
        return;
      }
      const db = await openDb();
      if (db) {
        await new Promise((res) => {
          const tx = db.transaction(STORE_NAME, "readwrite");
          tx.objectStore(STORE_NAME).delete(key);
          tx.oncomplete = () => res(true);
          tx.onerror = () => res(false);
        });
      }
      try { localStorage.removeItem(LS_PREFIX + key); } catch {}
    } catch {}
  },

  async clearCache() {
    try {
      const db = await openDb();
      if (db) {
        const keys = await new Promise((res) => {
          const tx = db.transaction(STORE_NAME, "readonly");
          const rq = tx.objectStore(STORE_NAME).getAllKeys();
          rq.onsuccess = () => res(rq.result || []);
          rq.onerror = () => res([]);
        });
        const toDelete = keys.filter((k) => !PREF_KEYS.has(k) && !ACCOUNT_KEYS.has(k));
        if (toDelete.length) {
          await new Promise((res) => {
            const tx = db.transaction(STORE_NAME, "readwrite");
            const st = tx.objectStore(STORE_NAME);
            for (const k of toDelete) st.delete(k);
            tx.oncomplete = () => res(true);
            tx.onerror = () => res(false);
          });
        }
      }
    } catch {}

    try {
      for (const storageKey of Object.keys(localStorage)) {
        if (!storageKey.startsWith(LS_PREFIX)) continue;
        const key = storageKey.slice(LS_PREFIX.length);
        // The i18n module stores its language as a raw localStorage value.
        if (key !== "lang" && !PREF_KEYS.has(key) && !ACCOUNT_KEYS.has(key)) localStorage.removeItem(storageKey);
      }
    } catch {}
  },

  async clear() {
    return KV.clearCache();
  },
};
