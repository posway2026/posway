// (2026-12-29) Posway ochilganda: to'g'ri kassadan boshlanadi va to'liq ekran bo'ladi.
//
// To'liq ekran: brauzer uni faqat odam nimadir bosgandan keyin yoqishga ruxsat
// beradi, shuning uchun BIRINCHI bosishda (sichqoncha, klaviatura yoki skaner)
// yoqiladi. Kompyuterga o'rnatilgan Posway'da odatda yoniq. Menyudagi «Oynaga
// qaytish» o'chirib qo'yadi, «To'liq ekran» yana yoqadi — shu qurilmada eslab qolinadi.
const KEY = 'posway_toliq_ekran';

// F5 bosilsa turgan sahifa qoladi, yangi ochilsa — kassa.
const nav = performance.getEntriesByType?.('navigation')[0]?.type;
let toKassa = (window.location.pathname === '/' && nav !== 'reload') || window.location.pathname.startsWith('/login');
export const startAtKassa = () => toKassa;
export function setStartAtKassa(v) { toKassa = v; }

const el = document.documentElement;
const can = !!el.requestFullscreen;
const pc = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const installed = () => window.matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: window-controls-overlay)').matches;
function wanted() {
  try {
    const v = localStorage.getItem(KEY);
    if (v) return v === '1';
  } catch { /* xotira yopiq */ }
  return pc() && installed();
}
let armed = false;
let leaving = false; // o'zimiz chiqyapmiz

async function enter() {
  if (document.fullscreenElement) return;
  await el.requestFullscreen({ navigationUI: 'hide' });
  // Kassada Esc ko'p ishlatiladi — u to'liq ekrandan chiqarib yubormasin (chiqish: Esc bosib turish).
  navigator.keyboard?.lock?.(['Escape']).catch(() => {});
}
function first(e) {
  if (!armed || (e.type === 'keydown' && ['Escape', 'F11', 'F12', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key))) return;
  armed = false;
  enter().catch(() => { armed = true; }); // ruxsat bo'lmasa keyingi bosishda
}

export function toggleFullscreen() {
  const on = !document.fullscreenElement;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* faqat hozirgisi */ }
  if (on) return enter();
  leaving = true;
  return document.exitFullscreen();
}

if (can) {
  armed = wanted();
  window.addEventListener('click', first, true);
  window.addEventListener('keydown', first, true);
  // Brauzer savol oynasi yoki chop etish oynasi chiqsa, to'liq ekranni o'zi yopadi —
  // ish davom etganda qaytariladi. Odam o'zi chiqqan bo'lsa tegilmaydi.
  let dialogAt = 0;
  for (const name of ['alert', 'confirm', 'prompt', 'print']) {
    const own = window[name]?.bind(window);
    if (own) window[name] = (...a) => { try { return own(...a); } finally { dialogAt = Date.now(); } };
  }
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) return;
    navigator.keyboard?.unlock?.();
    if (leaving) { leaving = false; return; }
    if (wanted() && (Date.now() - dialogAt < 2000 || !document.hasFocus())) armed = true;
  });
}
