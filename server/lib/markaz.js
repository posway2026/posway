// ---------------------------------------------------------------------
// (2026-12-25) BOSHQARUV MARKAZI — Posway sotilgan do'konlar bitta joyda.
// Faqat POSWAY_VENDOR=1 yozilgan serverda ishlaydi (Posway egasiniki).
//
//  • Do'kon bir martalik ulanish kodi bilan qo'shiladi (3 kun yashaydi).
//  • Do'kon o'zi har 15 daqiqada holatini yuboradi; markaz do'konga kirmaydi.
//  • Savdo summasi faqat do'kon egasi yoqqan bo'lsa keladi. Foyda, tannarx,
//    mijozlar va qarzlar hech qachon kelmaydi.
//  mainData().meta.markaz = { shops: [...] }
// ---------------------------------------------------------------------
import crypto from 'crypto';
import { mainData, runInBranch, writeData, MAIN_BRANCH } from '../db/store.js';
import { notifyOwners, tashkentToday } from './customerBot.js';
import { adsView, adsIncome, adsFor, takeStats } from './markazAds.js';
import { passView, looksSecret, SECRET_ERROR } from './markazPass.js';
import { isVendor } from './license.js';

const DAY = 86400000;
export const QUIET_MS = 40 * 60000; // shuncha jim tursa — «aloqa yo'q»
const hash = (s) => crypto.createHash('sha256').update(`posway-markaz:${s}`).digest('hex');
const same = (a, b) => !!a && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const text = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const int = (v) => Math.max(0, Math.min(1e13, Math.round(Number(v) || 0)));
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d));
const save = () => runInBranch(MAIN_BRANCH, () => writeData(mainData()));
const tell = (t) => runInBranch(MAIN_BRANCH, () => notifyOwners(t).catch(() => 0));
const money = (n) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`;

function shops() {
  const d = mainData();
  if (!d.meta) d.meta = {};
  if (!d.meta.markaz) d.meta.markaz = { shops: [] };
  return d.meta.markaz.shops;
}
const byId = (id) => shops().find((s) => s.id === String(id));
const NONE = { status: 404, error: "Do'kon topilmadi" };

const siteUrl = (v) => { try { const u = new URL(String(v)); return ['https:', 'http:'].includes(u.protocol) ? u.origin.slice(0, 200) : ''; } catch { return ''; } };

// ---------- Posway egasi ----------
export function view() {
  const now = Date.now();
  const today = tashkentToday();
  const list = shops().map(({ key, join, pass, ...s }) => ({
    ...s, pass: passView({ ...s, key, pass }), linked: !!key, waiting: !!join && join.until > now,
    online: !!s.last && now - Date.parse(s.last.at) < QUIET_MS,
    door: s.last?.korik && s.last.korik.until > now ? s.last.korik : null,
    // Kechagi raqam bugungi bo'lib ko'rinmasin.
    sales: s.last?.sales ? { ...s.last.sales, today: s.last.sales.day === today ? s.last.sales.today : { total: 0, count: 0 }, month: s.last.sales.day.slice(0, 7) === today.slice(0, 7) ? s.last.sales.month : { total: 0, count: 0 } } : null,
    paid: s.payments.reduce((a, p) => a + p.amount, 0),
    due: s.pay.kind === 'oylik' && s.pay.until ? Math.round((Date.parse(s.pay.until) - Date.parse(today)) / DAY) : null,
  }));
  const pays = list.flatMap((s) => s.payments);
  const ad = adsIncome(today.slice(0, 7));
  return { shops: list, ads: adsView(), today, ad_month: ad.month, income_month: ad.month + pays.filter((p) => p.date.slice(0, 7) === today.slice(0, 7)).reduce((a, p) => a + p.amount, 0), income_all: ad.all + pays.reduce((a, p) => a + p.amount, 0) };
}
function patch(s, b) {
  if (b.name !== undefined) { const n = text(b.name, 60); if (!n) return { error: "Do'kon nomini yozing" }; s.name = n; }
  if (b.owner !== undefined) s.owner = text(b.owner, 60);
  if (b.phone !== undefined) s.phone = text(b.phone, 30);
  if (looksSecret(b.note)) return { error: SECRET_ERROR };
  if (b.note !== undefined) s.note = text(b.note, 300);
  if (b.pay !== undefined) {
    if (b.pay.until && !isDay(b.pay.until)) return { error: "Sana noto'g'ri" };
    s.pay = { kind: b.pay.kind === 'oylik' ? 'oylik' : 'bir', price: int(b.pay.price), until: b.pay.kind === 'oylik' ? b.pay.until || '' : '' };
    s.told_due = null;
  }
  return {};
}
export function addShop(b) {
  if (shops().length >= 500) return { error: "Do'kon ko'p" };
  const s = { id: crypto.randomBytes(6).toString('hex'), name: '', owner: '', phone: '', note: '', pay: { kind: 'bir', price: 0, until: '' }, payments: [], created: new Date().toISOString(), key: null, join: null, last: null };
  const r = patch(s, { ...b, name: b?.name ?? '' });
  if (r.error) return r;
  shops().push(s);
  save();
  return { id: s.id };
}
export function editShop(id, b) {
  const s = byId(id);
  if (!s) return NONE;
  const next = structuredClone(s);
  const r = patch(next, b || {});
  if (r.error) return r;
  Object.assign(s, next);
  save();
  return {};
}
export function removeShop(id) {
  const s = byId(id);
  if (!s) return NONE;
  mainData().meta.markaz.shops = shops().filter((x) => x !== s);
  save();
  return {};
}
export function newCode(id) {
  const s = byId(id);
  if (!s) return NONE;
  const secret = crypto.randomBytes(18).toString('base64url');
  s.join = { hash: hash(secret), until: Date.now() + 3 * DAY };
  save();
  return { code: { i: s.id, s: secret } };
}
export function addPayment(id, { amount, date, note, until }) {
  const s = byId(id);
  if (!s) return NONE;
  if (!int(amount)) return { error: 'Summani yozing' };
  if (!isDay(date) || date > tashkentToday()) return { error: "To'lov sanasi noto'g'ri" };
  if (until && !isDay(until)) return { error: "Muddat sanasi noto'g'ri" };
  s.payments = [{ id: crypto.randomBytes(5).toString('hex'), amount: int(amount), date, note: text(note, 120) }, ...s.payments].sort((a, b) => (a.date < b.date ? 1 : -1));
  if (until && s.pay.kind === 'oylik') { s.pay.until = until; s.told_due = null; }
  save();
  return {};
}
export function removePayment(id, pid) {
  const s = byId(id);
  if (!s || !s.payments.some((p) => p.id === pid)) return NONE;
  s.payments = s.payments.filter((p) => p.id !== pid);
  save();
  return {};
}

// ---------- Do'kon serveri ----------
export function join({ id, secret, url }) {
  const s = byId(id);
  if (!s || !s.join || s.join.until < Date.now() || !same(s.join.hash, hash(String(secret || '')))) return { status: 403, error: "Ulanish kodi noto'g'ri yoki eskirgan. Yangisini so'rang." };
  const key = crypto.randomBytes(32).toString('base64url');
  s.key = hash(key); // eski kalit (bo'lsa) shu zahoti o'ladi
  s.join = null;
  s.url = siteUrl(url);
  s.last = null;
  save();
  tell(`🏪 «${s.name}» boshqaruv markaziga ulandi.`);
  return { id: s.id, key, name: s.name };
}
const pair = (x) => ({ total: int(x?.total), count: int(x?.count) });
export function report(id, key, b) {
  const s = byId(id);
  if (!s || !same(s.key, hash(String(key || '')))) return { status: 401, error: 'Ulanish bekor qilingan' };
  const before = s.last?.korik;
  const k = b?.korik && Number(b.korik.until) > Date.now() ? { until: Math.min(Number(b.korik.until), Date.now() + 25 * 3600000), mode: b.korik.mode === 'tuzat' ? 'tuzat' : 'kor', inside: !!b.korik.inside } : null;
  s.last = {
    at: new Date().toISOString(), shop: text(b?.name, 60), version: text(b?.version, 12),
    setup: { db: b?.setup?.db === true, region: /^[a-z0-9-]{3,20}$/.test(b?.setup?.region || '') ? b.setup.region : null, bot: b?.setup?.bot === true, default_password: b?.setup?.default_password !== false, backup: Number.isNaN(Date.parse(b?.setup?.backup)) ? null : new Date(b.setup.backup).toISOString() }, branches: int(b?.branches), products: int(b?.products), staff: int(b?.staff),
    errors: int(b?.errors), audience: int(b?.ads?.audience), problems: int(b?.problems), korik: k,
    sales: b?.sales && isDay(b.sales.day) ? { day: b.sales.day, today: pair(b.sales.today), month: pair(b.sales.month) } : null,
  };
  takeStats(s.id, b?.ads?.sent);
  const wasQuiet = s.told_quiet;
  s.told_quiet = false;
  save();
  if (k && !k.inside && before?.until !== k.until) tell(`🛠 «${s.name}» Posway ko'rik uchun ruxsat berdi (${k.mode === 'tuzat' ? "ko'rish va tuzatish" : "faqat ko'rish"}).\nKirish: ${s.url || ''}/korik`);
  if (wasQuiet) tell(`✅ «${s.name}» yana ishlayapti.`);
  return { ok: true, ads: adsFor(s.id) };
}
export const shopByKey = (id, key) => { const s = byId(id); return s && same(s.key, hash(String(key || ''))) ? s : null; };

// Jim qolgan do'kon va to'lov muddati — egasining (Posway egasi) botiga, har biri bir marta.
export function checkShops() {
  if (!isVendor()) return;
  let changed = false;
  const today = tashkentToday();
  const daytime = new Date(Date.now() + 5 * 3600000).getUTCHours() >= 9;
  for (const s of shops()) {
    if (s.key && s.last && !s.told_quiet && Date.now() - Date.parse(s.last.at) > 2 * 3600000) { s.told_quiet = true; changed = true; tell(`🔴 «${s.name}» 2 soatdan beri javob bermayapti. Internet yoki serverini tekshiring.`); }
    if (s.pay.kind !== 'oylik' || !s.pay.until || !daytime) continue;
    const left = Math.round((Date.parse(s.pay.until) - Date.parse(today)) / DAY);
    const mark = left < 0 ? 'otdi' : left <= 3 ? 'yaqin' : null;
    if (mark && s.told_due !== `${s.pay.until}|${mark}`) {
      s.told_due = `${s.pay.until}|${mark}`;
      changed = true;
      tell(`💳 «${s.name}» to'lovi: ${mark === 'otdi' ? 'muddati o\'tdi' : left === 0 ? 'bugun oxirgi kun' : `${left} kun qoldi`} (${s.pay.until.split('-').reverse().join('.')})${s.pay.price ? `, ${money(s.pay.price)}` : ''}.`);
    }
  }
  if (changed) save();
}
