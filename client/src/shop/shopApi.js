// (2026-12-22) Onlayn magazin — mijoz tomoni. Posway'ning o'zidan alohida
// yengil sahifa: login yo'q, xodimlar ma'lumoti bu yerga umuman kelmaydi.
import { BASE } from '../lib/net.js';
import { loadTelegram } from '../lib/telegramApp.js';

const params = new URLSearchParams(window.location.search);
let filial = params.get('filial') || '';
export const startCart = params.get('savat') || '';
export const setFilial = (id) => { filial = String(id); };

// Telegram skripti faqat Telegram ichida yuklanadi (oddiy saytda kerak emas).
const insideTelegram = /tgWebAppData|tgWebAppPlatform/.test(window.location.hash);
let wa = null;
export async function initTelegram() {
  if (!insideTelegram) return null;
  wa = await loadTelegram().catch(() => null);
  try { wa?.ready(); wa?.expand(); } catch { /* eski versiya */ }
  return wa;
}
export const tg = () => wa;
export const signed = () => wa?.initData || '';

export async function call(path, body) {
  const [p, q] = path.split('?');
  const qs = new URLSearchParams(q || '');
  if (filial) qs.set('filial', filial);
  let res;
  try {
    res = await fetch(`${BASE}/shop${p}?${qs}`, {
      method: body ? 'POST' : 'GET',
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(signed() ? { 'X-Tg-Init': signed() } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Internet yo'q. Ulanishni tekshirib, qaytadan urinib ko'ring.");
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.error || "Magazin javob bermadi. Birozdan keyin urinib ko'ring."), j, { message: j.error || 'Xatolik' });
  return j;
}

export const photoUrl = (key, small) => `${BASE}/shop/photo/${key}${small ? '?s=1' : ''}`;
export const som = (n) => `${Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`;

// Savat shu telefonda, har filial uchun alohida saqlanadi.
const key = (id) => `posway_savat_${id}`;
export function loadCart(id) {
  try {
    const c = JSON.parse(localStorage.getItem(key(id)) || '[]');
    return Array.isArray(c) ? c.filter((x) => x?.id && x.qty > 0) : [];
  } catch { return []; }
}
export function storeCart(id, cart) {
  try { localStorage.setItem(key(id), JSON.stringify(cart)); } catch { /* saqlanmasa ham ishlayveradi */ }
}
