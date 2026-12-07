import type { Sub } from "./subs";

const LS_KEY = "sub.cache.v1";
const IDB_NAME = "smart-sub-cache";
const IDB_STORE = "data";

type CachedPayload = { rows: Sub[]; savedAt: string };

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

async function idbGet(): Promise<CachedPayload | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get("latest");
      req.onsuccess = () => resolve((req.result as CachedPayload) ?? null);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

async function idbSet(payload: CachedPayload) {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(payload, "latest");
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch { resolve(); }
  });
}

/**
 * 만료 기한 없는 브라우저 캐시(localStorage + IndexedDB 이중 보관).
 * 브라우저에 영구 보관 권한(navigator.storage.persist)도 함께 요청한다.
 */
export const localCache = {
  async save(rows: Sub[]): Promise<string> {
    const savedAt = new Date().toISOString();
    const payload: CachedPayload = { rows, savedAt };
    try { localStorage.setItem(LS_KEY, JSON.stringify(payload)); } catch { /* 용량/차단 시 IndexedDB 만 사용 */ }
    await idbSet(payload);
    return savedAt;
  },

  async load(): Promise<CachedPayload | null> {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CachedPayload;
        if (Array.isArray(parsed?.rows)) return parsed;
      }
    } catch { /* fallback to IndexedDB */ }
    const fromIdb = await idbGet();
    if (fromIdb && Array.isArray(fromIdb.rows)) {
      try { localStorage.setItem(LS_KEY, JSON.stringify(fromIdb)); } catch { /* ignore */ }
      return fromIdb;
    }
    return null;
  },

  async requestPersist(): Promise<boolean> {
    try {
      if (!navigator.storage?.persist) return false;
      const already = await navigator.storage.persisted?.();
      return already ? true : await navigator.storage.persist();
    } catch { return false; }
  },

  async isPersisted(): Promise<boolean> {
    try { return (await navigator.storage?.persisted?.()) ?? false; }
    catch { return false; }
  },
};
