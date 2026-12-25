import { useEffect, useState } from 'react';

// ---------------------------------------------------------------------
// (2026-12-15) INTERNET HOLATI.
//
// Brauzerning o'zi faqat "kabel/Wi-Fi ulangan"ini biladi — Wi-Fi bor, lekin
// internet yo'q bo'lsa ham "ulangan" deydi. Shuning uchun haqiqiy holat
// server javobidan bilinadi: so'rov yetib bormasa — internet yo'q; keyin
// har 5 soniyada server tekshiriladi va javob kelishi bilan qaytamiz.
// ---------------------------------------------------------------------

// (2026-12-20) Server manzili. Render'da — avvalgidek posway-api; o'z serverimizda
// (VPS) yig'ilganda VITE_API_BASE=/api beriladi — sayt va server bitta manzilda.
// (2026-12-25) Sinov serveriga FAQAT sinov sahifasi (va kompyuterdagi ishlab chiqish) ulanadi.
// Yangi do'konda VITE_API_BASE yozilmay qolsa, sahifa begona bazaga emas, o'z manziliga murojaat qiladi.
const TEST_SITE = /^(posway-1\.onrender\.com|localhost|127\.0\.0\.1)$/.test(window.location.hostname);
export const BASE = import.meta.env.VITE_API_BASE || (TEST_SITE ? 'https://posway-api.onrender.com/api' : `${window.location.origin}/api`);
const CHECK_MS = 5000;

let online = typeof navigator === 'undefined' || navigator.onLine !== false;
let timer = null;
let checking = null;
const listeners = new Set();

export function isOnline() {
  return online;
}

function setOnline(v) {
  if (online === v) return;
  online = v;
  if (v) {
    clearInterval(timer);
    timer = null;
  } else if (!timer) {
    timer = setInterval(checkNow, CHECK_MS);
  }
  for (const fn of [...listeners]) fn(v);
}
export const markOnline = () => setOnline(true);
export const markOffline = () => setOnline(false);

// Server javob beryaptimi? Javob bo'lsa — uning ma'lumoti, bo'lmasa null.
export function checkNow() {
  if (checking) return checking;
  checking = (async () => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetch(`${BASE}/health`, { cache: 'no-store', signal: ctl.signal });
      const j = r.ok ? await r.json() : null;
      setOnline(!!j);
      return j;
    } catch {
      setOnline(false);
      return null;
    } finally {
      clearTimeout(t);
      checking = null;
    }
  })();
  return checking;
}

export function onNetChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useOnline() {
  const [v, setV] = useState(online);
  useEffect(() => {
    setV(online);
    return onNetChange(setV);
  }, []);
  return v;
}

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => setOnline(false));
  window.addEventListener('online', () => checkNow());
  if (!online) timer = setInterval(checkNow, CHECK_MS);
}
