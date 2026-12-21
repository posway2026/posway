// ---------------------------------------------------------------------
// (2026-12-10) TELEGRAM MINI APP — Posway xodimini Telegram akkauntiga
// bog'lash va Mini App'dan parolsiz kirish.
//
// Bog'lash: Posway'da (kompyuterda) "📱 Telegram'ga ulash" → 6 xonali kod
// (10 daqiqa amal qiladi) → botga /start ulash_KOD (havola orqali bitta
// bosish). Bot foydalanuvchining Telegram ID sini shu xodimga yozadi.
//
// Kirish: Mini App Telegram'dan "initData" oladi — u bot tokeni bilan
// imzolangan (HMAC). Server imzoni tekshiradi va Telegram ID bo'yicha
// bog'langan xodimni topadi — parol so'ralmaydi.
// ---------------------------------------------------------------------

import crypto from 'crypto';
import { allBots, botToken, botUsername, currentBot, servedBranchIds } from './telegram.js';
import { allBranches } from '../db/store.js';

export const APP_URL = (process.env.APP_URL || 'https://posway-1.onrender.com').replace(/\/+$/, '');

const codes = new Map(); // code → { userId, expires }
const CODE_TTL_MS = 10 * 60 * 1000;

export function createLinkCode(userId) {
  const now = Date.now();
  for (const [c, v] of codes) if (v.expires < now || v.userId === userId) codes.delete(c);
  let code;
  do code = String(crypto.randomInt(100000, 1000000)); while (codes.has(code));
  codes.set(code, { userId, expires: now + CODE_TTL_MS });
  return { code, expires_in: CODE_TTL_MS / 1000, link: `https://t.me/${botUsername()}?start=ulash_${code}` };
}

export function consumeLinkCode(code) {
  const v = codes.get(String(code));
  if (!v) return null;
  codes.delete(String(code));
  if (v.expires < Date.now()) return null;
  return v.userId;
}

// Telegram WebApp initData imzosini tekshirish. To'g'ri bo'lsa — user obyekti.
// Mini App qaysi botdan ochilgani oldindan ma'lum emas — hamma bot bilan solishtiriladi.
export function verifyInitData(initData, maxAgeSec) {
  for (const bot of allBots()) {
    const user = verifyWith(botToken(bot), initData, maxAgeSec);
    if (user?.id) return user;
  }
  return null;
}
// (2026-12-22) Magazin ichida yuborilgan telefon raqami — xuddi shunday imzolangan.
export function verifyContact(signed) {
  for (const bot of allBots()) {
    const c = verifyWith(botToken(bot), signed, 3600, 'contact');
    if (c?.user_id && c.phone_number) return c;
  }
  return null;
}
function verifyWith(token, initData, maxAgeSec = 24 * 3600, field = 'user') {
  if (!token || !initData) return null;
  const params = new URLSearchParams(String(initData));
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  params.delete('hash');
  const dataCheck = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const calc = crypto.createHmac('sha256', secret).update(dataCheck).digest('hex');
  const a = Buffer.from(calc, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const authDate = Number(params.get('auth_date') || 0);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSec) return null;
  try {
    return JSON.parse(params.get(field) || 'null');
  } catch {
    return null;
  }
}

// "📱 Posway" — Mini App'ni ochadigan klaviatura tugmasi.
export function webAppButton() {
  // Filialning o'z botidagi tugma — aynan shu filialni ochadi.
  const ids = servedBranchIds(currentBot());
  const filial = allBranches().length > 1 && ids.length === 1 ? `&filial=${ids[0]}` : '';
  return { text: '📱 Posway', web_app: { url: `${APP_URL}/?tg=1${filial}` } };
}
