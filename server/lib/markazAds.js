// ---------------------------------------------------------------------
// (2026-12-25) REKLAMA MARKAZI (faqat Posway egasi). Reklama markazda
// turadi, do'konlar hisobot yuborganda uni olib, O'Z boti orqali yuboradi.
// Tushum faqat Posway egasiniki.  meta.markaz.ads = [...]
// ---------------------------------------------------------------------
import crypto from 'crypto';
import { mainData, runInBranch, writeData, MAIN_BRANCH, savePhoto, readPhoto, deletePhoto } from '../db/store.js';
import { notifyOwners, tashkentToday } from './customerBot.js';
import { getOwnerIds, sendPhoto } from './telegram.js';
import { jpeg } from './webEdit.js';

const DAY = 86400000;
const box = () => { const d = mainData(); if (!d.meta) d.meta = {}; if (!d.meta.markaz) d.meta.markaz = { shops: [] }; if (!d.meta.markaz.ads) d.meta.markaz.ads = []; return d.meta.markaz; };
const save = () => runInBranch(MAIN_BRANCH, () => writeData(mainData()));
const line = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const live = (a, now = Date.now()) => !a.stopped && a.until > now;
const find = (id) => box().ads.find((a) => a.id === String(id));
const NONE = { status: 404, error: 'Reklama topilmadi' };

export function adsView() {
  const m = box();
  return m.ads.map(({ stats, photo, ...a }) => {
    const rows = Object.entries(stats || {}).map(([id, x]) => ({ shop: m.shops.find((s) => s.id === id)?.name || "O'chirilgan do'kon", ...x }));
    return { ...a, photo: !!photo, live: live(a), rows, sent: rows.reduce((s, x) => s + x.sent, 0), failed: rows.reduce((s, x) => s + x.failed, 0) };
  });
}
export const adsIncome = (month) => box().ads.reduce((o, a) => ({ month: o.month + (a.created.slice(0, 7) === month ? a.price : 0), all: o.all + a.price }), { month: 0, all: 0 });

function check(b) {
  const text = String(b?.text || '').replace(/\r/g, '').trim();
  if (!text) return { error: 'Reklama matnini yozing' };
  if (text.length > 800) return { error: 'Matn 800 belgidan oshmasin' };
  let button = null;
  const url = String(b.url || '').trim();
  if (url) {
    try { const u = new URL(url.startsWith('http') ? url : `https://${url}`); if (u.protocol !== 'https:' || !u.hostname.includes('.')) throw new Error(); button = { url: u.href.slice(0, 300), text: line(b.button, 40) || 'Batafsil' }; } catch { return { error: "Havola noto'g'ri. Masalan: https://t.me/kanal" }; }
  }
  let full = null;
  let small = null;
  if (b.image) { full = jpeg(b.image, 1500 * 1024); small = jpeg(b.thumb, 200 * 1024); if (!full || !small) return { error: "Rasm o'qilmadi. Boshqa rasm tanlang" }; }
  return { text, button, full, small };
}
export async function addAd(b) {
  const r = check(b);
  if (r.error) return r;
  const m = box();
  const ids = Array.isArray(b.shops) ? b.shops.map(String).filter((id) => m.shops.some((s) => s.id === id)) : null;
  if (ids && !ids.length) return { error: "Kamida bitta do'kon tanlang" };
  if (m.ads.filter((a) => live(a)).length >= 5) return { error: "Bir vaqtda 5 tadan ko'p reklama turmaydi. Avval bittasini to'xtating." };
  let photo = null;
  if (r.full) { photo = crypto.randomBytes(10).toString('hex'); await savePhoto(photo, r.full, r.small); }
  const days = Math.min(14, Math.max(1, Math.round(Number(b.days) || 7)));
  m.ads.unshift({ id: crypto.randomBytes(8).toString('hex'), client: line(b.client, 60), price: Math.max(0, Math.min(1e12, Math.round(Number(b.price) || 0))), text: r.text, button: r.button, photo, shops: ids, created: tashkentToday(), until: Date.now() + days * DAY, stopped: null, stats: {} });
  m.ads = m.ads.slice(0, 200);
  save();
  return {};
}
export function stopAd(id) { const a = find(id); if (!a) return NONE; a.stopped = a.stopped || new Date().toISOString(); save(); return {}; }
export async function removeAd(id) {
  const a = find(id);
  if (!a) return NONE;
  box().ads = box().ads.filter((x) => x !== a);
  save();
  if (a.photo) await deletePhoto(a.photo).catch(() => {});
  return {};
}
// Avval o'zining botiga: mijoz qanday ko'rishini tekshirish uchun.
export async function testAd(b) {
  const r = check(b);
  if (r.error) return r;
  const text = `📢 Reklama\n\n${r.text}`;
  const extra = { reply_markup: { inline_keyboard: [...(r.button ? [[r.button]] : []), [{ text: '🔕 Reklama kerak emas', callback_data: 'sinov' }]] } };
  return runInBranch(MAIN_BRANCH, async () => {
    let sent = 0;
    if (r.full) for (const id of getOwnerIds()) await sendPhoto(id, { buffer: r.full, mime: 'image/jpeg', fileName: 'reklama.jpg' }, text, extra).then(() => { sent += 1; }).catch(() => {});
    else sent = await notifyOwners(text, extra);
    return sent ? { sent } : { error: "Botingizga yuborilmadi. Avval botda /start bosing." };
  });
}

// ---------- Do'kon serveri uchun ----------
const mine = (a, shopId) => live(a) && (!a.shops || a.shops.includes(shopId));
export const adsFor = (shopId) => box().ads.filter((a) => mine(a, shopId)).reverse().map((a) => ({ id: a.id, text: a.text, button: a.button, photo: !!a.photo }));
export function takeStats(shopId, list) {
  for (const x of Array.isArray(list) ? list.slice(0, 50) : []) {
    const a = find(x?.id);
    if (a && (!a.shops || a.shops.includes(shopId))) a.stats[shopId] = { sent: Math.max(0, Math.min(1e6, Math.round(Number(x.sent) || 0))), failed: Math.max(0, Math.min(1e6, Math.round(Number(x.failed) || 0))) };
  }
}
export async function adPhoto(shopId, id) { const a = find(id); return a?.photo && (!shopId || mine(a, shopId)) ? readPhoto(a.photo, !shopId) : null; }
