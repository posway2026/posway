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

export const APP_URL = (process.env.APP_URL || 'https://posway-1.onrender.com').replace(/\/+$/, '');
export const BOT_USERNAME = process.env.TELEGRAM_BOT_USERNAME || 'poswaybot';

const codes = new Map(); // code → { userId, expires }
const CODE_TTL_MS = 10 * 60 * 1000;

export function createLinkCode(userId) {
  const now = Date.now();
  for (const [c, v] of codes) if (v.expires < now || v.userId === userId) codes.delete(c);
  let code;
  do code = String(crypto.randomInt(100000, 1000000)); while (codes.has(code));
  codes.set(code, { userId, expires: now + CODE_TTL_MS });
  return { code, expires_in: CODE_TTL_MS / 1000, link: `https://t.me/${BOT_USERNAME}?start=ulash_${code}` };
}

export function consumeLinkCode(code) {
  const v = codes.get(String(code));
  if (!v) return null;
  codes.delete(String(code));
  if (v.expires < Date.now()) return null;
  return v.userId;
}

// Telegram WebApp initData imzosini tekshirish. To'g'ri bo'lsa — user obyekti.
export function verifyInitData(initData, maxAgeSec = 24 * 3600) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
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
    const user = JSON.parse(params.get('user') || 'null');
    return user && user.id ? user : null;
  } catch {
    return null;
  }
}

// "📱 Posway" — Mini App'ni ochadigan klaviatura tugmasi.
export function webAppButton() {
  return { text: '📱 Posway', web_app: { url: `${APP_URL}/?tg=1` } };
}
