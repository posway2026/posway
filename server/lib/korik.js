// ---------------------------------------------------------------------
// (2026-12-25) POSWAY KO'RIK — usta (Posway egasi) do'konga faqat do'kon
// egasi ruxsat berganda kiradi.
//
//  1) Do'kon egasi eshikni ochadi: necha soatga, «faqat ko'rish» yoki «tuzatish».
//  2) Usta do'kon sahifasidagi /korik ni ochadi — ekranida 4 xonali raqam chiqadi.
//  3) Usta raqamni telefonda aytadi, egasi uni Posway'ga YOZADI. Shundagina kiradi.
//     Havolaning o'zi hech narsa bermaydi: raqam faqat ustaning ekranida.
//  4) Vaqti tugasa yoki egasi yopsa — keyingi so'rovdayoq chiqib ketadi.
//
//  Usta uchun doim yopiq: parollar, xodimlar, zaxira nusxa, bot kaliti, noldan
//  boshlash, mijozlarga xabar. Har o'zgarishi yozib boriladi, egasi ko'radi.
//  Hammasi asosiy filial hujjatida: data.meta.korik
// ---------------------------------------------------------------------
import crypto from 'crypto';
import { mainData, runInBranch, writeData, MAIN_BRANCH } from '../db/store.js';

export const MASTER_ID = -1;
export const MASTER_NAME = 'Posway ustasi';
const HOURS = [1, 3, 24];
const ASK_MS = 10 * 60000;
const MAX_ASK = 5;
const now = () => Date.now();
const hash = (s) => crypto.createHash('sha256').update(`posway-korik:${s}`).digest('hex');
const save = () => runInBranch(MAIN_BRANCH, () => writeData(mainData()));

function box() {
  const d = mainData();
  if (!d.meta) d.meta = {};
  if (!d.meta.korik) d.meta.korik = { door: null, session: null, history: [] };
  return d.meta.korik;
}
// So'rovlar xotirada turadi (10 daqiqa yashaydi) — bazaga har kim yoza olmaydi.
const asks = new Map(); // id → { num, secret, at, state, sid, from }
const freshAsks = () => { for (const [k, a] of asks) if (now() - a.at > ASK_MS) asks.delete(k); return [...asks.values()].filter((a) => a.state === 'kutmoqda'); };

export const doorOpen = () => { const k = mainData().meta?.korik; return !!k?.door && k.door.until > now(); };
export function liveSession(sid) {
  const s = mainData().meta?.korik?.session;
  return s && doorOpen() && s.until > now() && (sid === undefined || s.id === sid) ? s : null;
}

// Kalitdagi raqam (id = -1) — bazadagi xodim emas, shu yerdagi vaqtincha odam.
export function masterUser(payload) {
  const s = payload?.id === MASTER_ID && payload.s ? liveSession(payload.s) : null;
  return s ? { id: MASTER_ID, username: 'usta', full_name: MASTER_NAME, role: 'admin', active: true, token_version: 0, master: { mode: s.mode, until: s.until }, ui: null } : null;
}

export function openDoor({ hours, mode, by }) {
  const h = HOURS.includes(Number(hours)) ? Number(hours) : 1;
  const k = box();
  end(k, "Yangi ruxsat berildi");
  asks.clear();
  k.door = { until: now() + h * 3600000, mode: mode === 'tuzat' ? 'tuzat' : 'kor', by, at: new Date().toISOString() };
  save();
  return k.door;
}
function end(k, why) {
  const s = k.session;
  k.session = null;
  if (!s) return null;
  const row = (k.history || []).find((x) => x.id === s.id);
  if (row && !row.out) { row.out = new Date(Math.min(now(), s.until)).toISOString(); row.why = why; }
  return row;
}
export function closeDoor(why) {
  const k = box();
  const row = end(k, why);
  k.door = null;
  asks.clear();
  save();
  return row;
}
// Faqat usta chiqdi: eshik vaqti tugaguncha qayta so'rashi mumkin.
export function leave() { const k = box(); const row = end(k, 'Usta o\'zi chiqdi'); save(); return row; }

export function ask(from) {
  if (!doorOpen()) return { status: 403, error: "Eshik yopiq. Do'kon egasi Posway'da Sozlamalar → «Posway ko'rik»ni ochib, ruxsat bersin.", closed: true };
  const waiting = freshAsks();
  if (waiting.length >= MAX_ASK) return { status: 429, error: "So'rov ko'p. 10 daqiqadan keyin urinib ko'ring." };
  let num;
  do { num = String(crypto.randomInt(1000, 10000)); } while (waiting.some((a) => a.num === num));
  const id = crypto.randomBytes(9).toString('base64url');
  const secret = crypto.randomBytes(24).toString('base64url');
  asks.set(id, { id, num, secret: hash(secret), at: now(), state: 'kutmoqda', from });
  return { id, secret, num };
}
let wrong = [];
export function approve(num) {
  if (!doorOpen()) return { error: "Ruxsat vaqti tugagan. Qaytadan bering." };
  wrong = wrong.filter((t) => now() - t < 5 * 60000);
  if (wrong.length >= 10) return { error: "Ko'p marta noto'g'ri yozildi. 5 daqiqadan keyin urinib ko'ring." };
  const a = freshAsks().find((x) => x.num === String(num || '').trim());
  if (!a) { wrong.push(now()); return { error: "Bunday raqam yo'q. Ustadan ekranidagi raqamni qayta so'rang." }; }
  const k = box();
  end(k, 'Usta qayta kirdi');
  const sid = crypto.randomBytes(12).toString('base64url');
  k.session = { id: sid, mode: k.door.mode, until: k.door.until };
  k.history = [{ id: sid, in: new Date().toISOString(), out: null, why: '', mode: k.door.mode, by: k.door.by, from: a.from, log: [] }, ...(k.history || [])].slice(0, 20);
  a.state = 'ruxsat';
  a.sid = sid;
  for (const x of asks.values()) if (x !== a) asks.delete(x.id);
  save();
  return { session: k.session, from: a.from };
}
export function poll(id, secret) {
  freshAsks();
  const a = asks.get(String(id || ''));
  const h = hash(String(secret || ''));
  if (!a || !crypto.timingSafeEqual(Buffer.from(a.secret), Buffer.from(h))) return { state: 'tugadi' };
  if (a.state !== 'ruxsat') return { state: doorOpen() ? 'kutmoqda' : 'tugadi' };
  asks.delete(a.id); // kalit bir marta beriladi
  const s = liveSession(a.sid);
  return s ? { state: 'ruxsat', session: s } : { state: 'tugadi' };
}

export function log(text, amount) {
  const k = box();
  const row = k.session && k.history?.find((x) => x.id === k.session.id);
  if (!row) return;
  row.log.push({ t: new Date().toISOString(), x: String(text || '').slice(0, 220), ...(amount ? { a: amount } : {}) });
  if (row.log.length > 500) row.log = row.log.slice(-500);
  save();
}

export function state() {
  const k = mainData().meta?.korik || {};
  const s = liveSession();
  // Vaqti o'zi tugagan bo'lsa — tarixda ham yopiladi.
  if (k.session && !s) { end(k, 'Vaqti tugadi'); save(); }
  return { open: doorOpen(), door: doorOpen() ? k.door : null, inside: s ? { until: s.until, mode: s.mode } : null, waiting: doorOpen() ? freshAsks().length : 0 };
}
export const history = () => (mainData().meta?.korik?.history || []).map(({ id, ...x }) => x);

// ---------- Ustaga nima ochiq ----------
// `p` — /api dan keyingi yo'l. null qaytsa — mumkin.
const OPEN = /^\/(products|customers|sales|reports|cash-movements|supplier-debts|cash-closes|goods-money|stock-movements|locations|print-jobs|bot-orders|pending-kirims|stock-counts|web-shop|settings|branches|staff|korik|errors)(\/|$)/;
const SHUT = [/^\/settings\/(bot|license|payment-qr)(\/|$)/, /^\/reports\/full-pdf/, /^\/web-shop\/carts\/\d+\/remind/, /^\/customers\/\d+\/telegram/];
const SHUT_WRITE = [/^\/branches(\/\d+)?$/, /^\/staff/];
export function blocked(method, path, mode) {
  const p = path.toLowerCase().replace(/\/{2,}/g, '/'); // Express katta-kichik harfni ajratmaydi
  const read = method === 'GET' || method === 'HEAD';
  if (p === '/auth/me' && read) return null;
  if (p === '/settings/payment-qr' && read) return null;
  if (p === '/settings/license' && read) return null;
  if (!OPEN.test(p) || SHUT.some((r) => r.test(p)) || (!read && SHUT_WRITE.some((r) => r.test(p)))) return "Bu bo'lim ustaga yopiq: uni faqat do'kon egasi ochadi";
  if (!read && mode !== 'tuzat' && p !== '/korik/leave' && p !== '/errors') return "Sizga faqat ko'rish ruxsati berilgan";
  return null;
}
