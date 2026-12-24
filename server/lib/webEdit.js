// (2026-12-25) Magazin mahsulotini tahrirlash: rasm, tavsif, mashina, kategoriya,
// onlayn narx va aksiya. Posway'dagi «Onlayn magazin» ham, botdagi ✏️ ham
// SHU yerdan o'tadi. Qoldiq, tannarx va do'kon narxi bu yerda o'zgarmaydi.
import crypto from 'crypto';
import { readData, writeData, savePhoto, deletePhoto, allBranches, branchData } from '../db/store.js';
import { onlinePrice, saleOf, photoUsedIn, MAX_PHOTOS } from './webShop.js';
import { autoCategory, getCategories, learnOptions } from './webCategory.js';
import { tashkentToday } from './customerBot.js';
import { nextCost } from './costLayers.js';

export const jpeg = (s, max) => {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(s || ''));
  if (!m) return null;
  const b = Buffer.from(m[1], 'base64');
  return b.length > 100 && b.length <= max && b[0] === 0xff && b[1] === 0xd8 ? b : null;
};
export const find = (data, id) => data.products.find((p) => Number(p.id) === Number(id) && !p.is_deleted);
const NOT_FOUND = { status: 404, error: 'Mahsulot topilmadi' };
const touched = (p) => { p.web_edited_at = new Date().toISOString(); };
const shopPrice = (p) => Math.round(Number(p.sale_price) || 0);

export async function addPhoto(id, body) {
  const full = jpeg(body?.image, 1500 * 1024);
  const small = jpeg(body?.thumb, 200 * 1024);
  if (!full || !small) return { error: "Rasm o'qilmadi. Boshqa rasm tanlang" };
  const before = find(readData(), id);
  if (!before) return NOT_FOUND;
  if ((before.photos || []).length >= MAX_PHOTOS) return { error: `Bitta mahsulotga ko'pi bilan ${MAX_PHOTOS} ta rasm` };
  const key = crypto.randomBytes(10).toString('hex');
  try {
    await savePhoto(key, full, small);
  } catch (err) {
    console.log(`❌ Rasm saqlanmadi: ${err.message}`);
    return { status: 500, error: "Rasm saqlanmadi, qaytadan urinib ko'ring" };
  }
  const data = readData();
  const p = find(data, id);
  if (!p) return NOT_FOUND;
  p.photos = [...(p.photos || []), key].slice(0, MAX_PHOTOS);
  touched(p);
  writeData(data);
  return { photos: p.photos };
}
export async function setPhotos(id, list) {
  const data = readData();
  const p = find(data, id);
  if (!p) return NOT_FOUND;
  const old = p.photos || [];
  const next = [...new Set(Array.isArray(list) ? list : old)].filter((k) => old.includes(k));
  p.photos = next;
  touched(p);
  writeData(data);
  const datas = allBranches().map((b) => branchData(b.id));
  for (const k of old) if (!next.includes(k) && !photoUsedIn(datas, k)) await deletePhoto(k).catch(() => {});
  return { photos: next };
}

function applyInfo(data, p, { text, car_models, category }) {
  if (category && !getCategories(data).some((c) => c.name === category)) return { error: 'Kategoriya topilmadi' };
  if (text !== undefined) p.web_text = String(text || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000) || null;
  if (car_models !== undefined) p.car_models = String(car_models || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  let learn = [];
  if (category !== undefined) {
    const was = p.web_category || '';
    p.web_category = category || null;
    if (category && category !== was && autoCategory(data, p.name) !== category) learn = learnOptions(data, p, category);
  }
  return { learn };
}
export function saveInfo(id, body) {
  const data = readData();
  const p = find(data, id);
  if (!p) return NOT_FOUND;
  const r = applyInfo(data, p, body);
  if (r.error) return r;
  touched(p);
  writeData(data);
  return r;
}

// Onlayn narx: do'kondagidan farq qilsa — alohida turadi.
export function setBase(p, v) {
  if (v && v !== shopPrice(p)) p.web_own_price = v; else delete p.web_own_price;
}
// Aksiya: { price, until?, label? }. price 0 — to'xtatish.
export function saveSale(p, { price, until, label }) {
  const v = Math.round(Number(price) || 0);
  const day = String(until || '');
  if (!v) { p.web_sale = null; return {}; }
  if (v < 0 || v >= (onlinePrice(p) ?? shopPrice(p))) return { error: "Aksiya narxi hozirgi narxdan past bo'lishi kerak" };
  if (day && (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < tashkentToday())) return { error: "Tugash sanasi o'tib ketgan" };
  const text = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 24);
  p.web_sale = { price: v, until: day || null, ...(text ? { label: text } : {}) };
  return {};
}

// Botdagi ✏️: bitta «Narxi» maydoni. Arzonlashsa va «eskisi ko'rinsin» bo'lsa —
// eski narx chizilib chiqadi; qimmatlashsa — faqat yangi narx.
export function saveEdit(id, body = {}) {
  const data = readData();
  const p = find(data, id);
  if (!p) return NOT_FOUND;
  const patch = { ...p };
  if (body.price !== undefined) {
    const v = Math.round(Number(body.price) || 0);
    if (!(v > 0)) return { error: "Narxni to'g'ri kiriting" };
    const base = onlinePrice(p) ?? shopPrice(p);
    if (v < nextCost(p) && !body.sure) return { status: 409, ask: true, error: 'Bu narx tannarxdan past: zarar qilasiz. Shunday saqlaymi?' };
    if (v < base && body.keep_old !== false) {
      const r = saveSale(patch, { price: v, until: body.until, label: body.label });
      if (r.error) return r;
    } else {
      patch.web_sale = null;
      setBase(patch, v);
    }
  }
  const r = applyInfo(data, patch, body);
  if (r.error) return r;
  if (body.price !== undefined) {
    p.web_sale = patch.web_sale;
    if (patch.web_own_price) p.web_own_price = patch.web_own_price; else delete p.web_own_price;
  }
  for (const k of ['web_text', 'car_models', 'web_category']) p[k] = patch[k];
  if (body.hidden !== undefined) p.web_hidden = !!body.hidden;
  if (body.show_price !== undefined) p.web_price = body.show_price ? 'show' : null;
  touched(p);
  p.updated_at = p.web_edited_at;
  writeData(data);
  return { ...r, sale: saleOf(p) };
}
