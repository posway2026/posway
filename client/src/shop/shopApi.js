// (2026-12-22) Onlayn magazin — mijoz tomoni. Posway'ning o'zidan alohida
// yengil sahifa: login yo'q, xodimlar ma'lumoti bu yerga umuman kelmaydi.
import { BASE } from '../lib/net.js';

const params = new URLSearchParams(window.location.search);
let filial = params.get('filial') || '';
export const startAt = params.get('ochish') || '';
export const setFilial = (id) => { filial = String(id); };

// Mijozni tanish: Telegram imzosi (manzil oxirida keladi) yoki bot tugmasidagi
// kalit. Telegram skripti kutilmaydi — magazin tez ochiladi, u orqada yuklanadi.
const hash = new URLSearchParams(window.location.hash.slice(1));
const initData = hash.get('tgWebAppData') || '';
const insideTelegram = !!(initData || hash.get('tgWebAppPlatform') || hash.get('tgWebAppVersion'));
// Kalit faqat Telegram ichida ishlatiladi: ko'chirilgan havola brauzerda ochilmaydi.
const linkKey = params.get('k') || '';
// Sahifa yangilansa ham kalit yo'qolmasin (faqat shu oyna yopilguncha turadi).
const KEEP = 'posway_magazin_kalit';
let shopKey = '';
if (insideTelegram) {
  try {
    if (linkKey) sessionStorage.setItem(KEEP, linkKey);
    shopKey = linkKey || sessionStorage.getItem(KEEP) || '';
  } catch { shopKey = linkKey; }
}
export const signed = () => !!(initData || shopKey);
// Kalit manzil qatorida turmasin (havola nusxalansa, birovga o'tib ketmasin).
if (linkKey) {
  params.delete('k');
  window.history.replaceState(null, '', `${window.location.pathname}?${params}${window.location.hash}`);
}
let wa = null;
export function initTelegram(done) {
  if (!insideTelegram) return;
  const ready = () => {
    wa = window.Telegram?.WebApp || null;
    try { wa?.ready(); wa?.expand(); } catch { /* eski versiya */ }
    done();
  };
  if (window.Telegram?.WebApp) { ready(); return; }
  const s = document.createElement('script');
  s.src = 'https://telegram.org/js/telegram-web-app.js';
  s.onload = ready;
  document.head.appendChild(s);
}
export const tg = () => wa;

export async function call(path, body, extra = {}) {
  const [p, q] = path.split('?');
  const qs = new URLSearchParams(q || '');
  if (filial) qs.set('filial', filial);
  let res;
  try {
    res = await fetch(`${BASE}/shop${p}?${qs}`, {
      ...extra,
      method: body ? 'POST' : 'GET',
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(initData ? { 'X-Tg-Init': initData } : {}), ...(shopKey ? { 'X-Shop-Key': shopKey } : {}) },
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

// Savat, yoqtirganlar va oxirgi ko'rinish shu telefonda ham turadi (har filialga alohida).
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* saqlanmasa ham ishlayveradi */ } };
const list = (x) => (Array.isArray(x) ? x : []);
export const loadCart = (id) => list(read(`posway_savat_${id}`)).filter((x) => x?.id && x.qty > 0);
export const storeCart = (id, v) => write(`posway_savat_${id}`, v);
export const loadLikes = (id) => list(read(`posway_like_${id}`)).filter(Number.isFinite);
export const storeLikes = (id, v) => write(`posway_like_${id}`, v);
// Oldingi safargi bosh sahifa — server javob berguncha shu ko'rinib turadi.
const homeKey = () => `posway_magazin_${filial || 'asosiy'}`;
export const cachedHome = () => read(homeKey(), null);
export const cacheHome = (h) => write(homeKey(), { ...h, me: null, saved: null });
export const dropHome = () => { try { localStorage.removeItem(homeKey()); } catch { /* e'tiborsiz */ } };
export const isSynced = (id) => read(`posway_like_sync_${id}`, false);
export const markSynced = (id) => write(`posway_like_sync_${id}`, true);
