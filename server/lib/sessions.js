// ---------------------------------------------------------------------
// (2026-12-24) ULANGAN QURILMALAR — Telegram'dagidek. Har kirish alohida
// yozuv (user.sessions), kalitda uning raqami (`s`) turadi. Yozuv o'chirilsa,
// o'sha qurilma keyingi so'rovidayoq chiqib ketadi.
// ---------------------------------------------------------------------
import crypto from 'crypto';
import { clientIp } from './loginGuard.js';

const DAY = 86400000;
export const LIFE_DAYS = 7; // kirish kaliti shuncha yashaydi (middleware/auth.js)
const SEEN_GAP = 10 * 60000;

export function deviceName(req) {
  const ua = String(req.headers['user-agent'] || '');
  const os = /Android/i.test(ua) ? 'Android telefon' : /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad' : /Windows/i.test(ua) ? 'Windows kompyuter' : /Mac/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : "Noma'lum qurilma";
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /YaBrowser\//.test(ua) ? 'Yandex' : /Chrome\/|CriOS\//.test(ua) ? 'Chrome' : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return br ? `${os}, ${br}` : os;
}

const live = (user, now = Date.now()) => (user?.sessions || []).filter((s) => s.exp > now && s.tv === (user.token_version || 0));

// Yangi kirish. O'sha qurilma (yoki o'sha Telegram) qayta kirsa — yangi qator emas, eskisi yangilanadi.
export function openSession(user, req, { dev = '', kind = 'web' } = {}) {
  const now = Date.now();
  const name = deviceName(req);
  const list = live(user, now);
  const old = list.find((s) => s.kind === kind && (dev ? s.h === dev : kind === 'tg' && s.name === name));
  const country = String(req.headers['cf-ipcountry'] || '');
  const s = {
    id: old?.id || crypto.randomBytes(9).toString('base64url'),
    ...(dev ? { h: dev } : {}),
    kind,
    name,
    ip: clientIp(req),
    ...(/^[A-Z]{2}$/.test(country) && country !== 'XX' ? { country } : {}),
    tv: user.token_version || 0,
    at: old?.at || new Date(now).toISOString(),
    seen: new Date(now).toISOString(),
    exp: now + LIFE_DAYS * DAY,
  };
  user.sessions = [s, ...list.filter((x) => x !== old)].slice(0, 40);
  return s.id;
}

// `s` belgisi bor kalit faqat ro'yxatda turgan bo'lsa ishlaydi.
export const sessionOk = (user, sid) => !sid || live(user).some((s) => s.id === sid);

// Oxirgi faol vaqti — 10 daqiqada bir marta yoziladi (true qaytsa — saqlash kerak).
export function touch(user, sid, req) {
  const s = sid && (user.sessions || []).find((x) => x.id === sid);
  if (!s || Date.now() - Date.parse(s.seen) < SEEN_GAP) return false;
  s.seen = new Date().toISOString();
  s.ip = clientIp(req);
  return true;
}

export const listSessions = (user, current) => live(user)
  .map((s) => ({ id: s.id, name: s.name, kind: s.kind, ip: s.ip || '', country: s.country || '', at: s.at, seen: s.seen, current: s.id === current }))
  .sort((a, b) => Number(b.current) - Number(a.current) || String(b.seen).localeCompare(String(a.seen)));

// Chiqarish: qurilma «tanish»lar ro'yxatidan ham o'chadi — admin qayta kirsa, botdan kod so'raladi.
export function closeSession(user, sid) {
  const s = (user.sessions || []).find((x) => x.id === sid);
  if (!s) return null;
  user.sessions = user.sessions.filter((x) => x !== s);
  if (s.h) user.devices = (user.devices || []).filter((d) => d.h !== s.h);
  return s;
}

// Shu qurilmadan boshqa hammasi. token_version oshadi: ro'yxatga tushmagan eski kalitlar ham o'chadi.
export function closeOthers(user, keep) {
  const me = live(user).find((s) => s.id === keep);
  const n = live(user).length - (me ? 1 : 0);
  user.token_version = (user.token_version || 0) + 1;
  if (me) me.tv = user.token_version;
  user.sessions = me ? [me] : [];
  user.devices = (user.devices || []).filter((d) => me?.h && d.h === me.h);
  return n;
}
