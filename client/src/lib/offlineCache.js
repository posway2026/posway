// ---------------------------------------------------------------------
// (2026-12-15) QURILMADAGI NUSXA: mahsulotlar, mijozlar, joylar.
//
// Internet bor paytda oxirgi ro'yxatlar shu qurilmada (IndexedDB) saqlab
// boriladi; internet o'chsa kassa shulardan ishlaydi. Bu faqat NUSXA —
// haqiqiy ma'lumot har doim serverda.
// ---------------------------------------------------------------------

import { branchKey } from './branch.js';

const DB = 'posway-offline';
const STORE = 'kv';
const mem = new Map();
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

// { at, value } — `at`: so'rov YUBORILGAN vaqt (shundan keyingi sotuvlar
// nusxaga kirmagan bo'lishi mumkin).
export const isMaster = () => { try { return !!JSON.parse(localStorage.getItem('posway_user'))?.master; } catch { return false; } };
export async function cacheGet(name) {
  const key = branchKey(name);
  if (mem.has(key)) return mem.get(key);
  try {
    const db = await openDb();
    const rec = await new Promise((resolve, reject) => {
      const rq = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      rq.onsuccess = () => resolve(rq.result || null);
      rq.onerror = () => reject(rq.error);
    });
    if (rec && !mem.has(key)) mem.set(key, rec);
    return mem.get(key) || null;
  } catch {
    return null;
  }
}

export async function cachePut(name, value, at = Date.now()) {
  // Posway ustasining qurilmasida do'kon ma'lumoti saqlanmaydi.
  if (isMaster()) return;
  const key = branchKey(name);
  const cur = mem.get(key);
  if (cur && cur.at > at) return; // kechikib kelgan eski javob yangisini bosmasin
  const rec = { at, value };
  mem.set(key, rec);
  try {
    const db = await openDb();
    db.transaction(STORE, 'readwrite').objectStore(STORE).put(rec, key);
  } catch {
    // joy yo'q yoki brauzer ruxsat bermadi — xotiradagi nusxa ishlayveradi
  }
}
