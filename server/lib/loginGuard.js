// ---------------------------------------------------------------------
// (2026-12-24) PAROL TERISHDAN HIMOYA. Hamma parol so'raladigan joy (login,
// Claude/ChatGPT ulanishi, nusxa olish/tiklash) shu yerdan o'tadi.
//   - bitta joydan bitta loginga 5 xato  → 5 daqiqa (keyin 10, 20 ... 4 soat);
//   - bitta joydan har xil loginga 40 xato → 15 daqiqa;
//   - bitta loginga har joydan 20 xato   → NOTANISH qurilmalar to'xtaydi va
//     egasiga xabar boradi. Oldin kirgan qurilma ishlayveradi — hujum qilib
//     egasini o'z do'konidan chiqarib qo'yib bo'lmaydi.
// ---------------------------------------------------------------------
import crypto from 'crypto';

const MIN = 60000;
const RULES = { pair: [5, 5 * MIN, 240 * MIN], ip: [40, 15 * MIN, 15 * MIN], user: [20, 15 * MIN, 240 * MIN] };
const WINDOW = 60 * MIN;
const marks = new Map(); // kalit → { n, first, until, step }

// Mijoz o'zi yozib yuborgan manzilga ishonilmaydi: Render'da — Cloudflare
// qo'ygani, o'z serverimizda (Caddy) — oxirgi qo'shilgani.
export function clientIp(req) {
  const cf = process.env.RENDER ? req.headers['cf-connecting-ip'] : '';
  const last = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  return String(cf || last || req.socket?.remoteAddress || '').slice(0, 64);
}
const norm = (u) => String(u || '').trim().toLowerCase().slice(0, 60);
const keys = (ip, u) => ({ pair: `p|${ip}|${norm(u)}`, ip: `i|${ip}`, user: `u|${norm(u)}` });
export const deviceHash = (d) => (/^[A-Za-z0-9_-]{16,80}$/.test(String(d || '')) ? crypto.createHash('sha256').update(`posway-qurilma:${d}`).digest('hex').slice(0, 32) : '');
export const knownDevice = (user, h) => !!h && (user?.devices || []).some((x) => x.h === h);

// 0 — mumkin, aks holda necha daqiqa kutish kerak.
export function waitMinutes(ip, username, known = false) {
  const k = keys(ip, username);
  const until = Math.max(...[k.pair, k.ip, ...(known ? [] : [k.user])].map((x) => marks.get(x)?.until || 0));
  return until > Date.now() ? Math.ceil((until - Date.now()) / MIN) : 0;
}
export const waitText = (m) => `Ko'p marta noto'g'ri kiritildi. ${m >= 60 ? `${Math.ceil(m / 60)} soatdan` : `${m} daqiqadan`} keyin urinib ko'ring.`;

// true qaytsa — shu login endi hujum ostida (egasiga aytish kerak).
export function failed(ip, username) {
  const now = Date.now();
  if (marks.size > 20000) for (const [k, m] of marks) if (m.until < now && now - m.first > WINDOW) marks.delete(k);
  if (marks.size > 20000) for (const k of marks.keys()) { if (k[0] !== 'u') marks.delete(k); if (marks.size < 10000) break; }
  let attack = false;
  for (const [kind, key] of Object.entries(keys(ip, username))) {
    const [max, base, top] = RULES[kind];
    const m = marks.get(key) || { n: 0, first: now, until: 0, step: 0 };
    if (now - m.first > WINDOW && m.until < now - WINDOW) Object.assign(m, { n: 0, step: 0 });
    if (m.n === 0) m.first = now;
    m.n += 1;
    if (m.n >= max) {
      m.until = now + Math.min(top, base * 2 ** m.step);
      m.step += 1;
      m.n = 0;
      if (kind === 'user') attack = true;
    }
    marks.set(key, m);
  }
  return attack;
}
export function passed(ip, username) { marks.delete(keys(ip, username).pair); }
export function forgive(username) { marks.delete(keys('', username).user); }

// Oddiy hisoblagich: `max` martadan ko'p bo'lsa true.
const hits = new Map();
export function tooOften(key, max, ms) {
  const now = Date.now();
  if (hits.size > 50000) hits.clear();
  const h = hits.get(key);
  if (!h || now - h.at > ms) { hits.set(key, { at: now, n: 1 }); return false; }
  h.n += 1;
  return h.n > max;
}
