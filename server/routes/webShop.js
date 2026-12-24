// (2026-12-22) Onlayn magazinni boshqarish: sozlama, ko'rinish, narx, rasm.
import { Router } from 'express';
import crypto from 'crypto';
import { authRequired, roleRequired, permRequired } from '../middleware/auth.js';
import { readData, writeData, savePhoto, deletePhoto, allBranches, branchData } from '../db/store.js';
import { onlinePrice, getWebShop, saveWebShop, adminProducts, shopUrl, photoUsedIn, MAX_PHOTOS } from '../lib/webShop.js';
import { tashkentToday } from '../lib/customerBot.js';
import { listCarts, remindNow } from '../lib/webCustomers.js';
import { getShopSettings } from '../lib/shopBot.js';
import { botUsername, isConfigured } from '../lib/telegram.js';

const router = Router();
const canEdit = [authRequired, permRequired('mahsulot_tahrir')];

const state = (data) => ({ settings: { ...getWebShop(data), min_items: getShopSettings(data).min_items }, url: shopUrl(), bot: isConfigured() ? botUsername() : '' });

router.get('/', canEdit, (req, res) => {
  const data = readData();
  res.json({ ...state(data), products: adminProducts(data) });
});
router.put('/settings', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  saveWebShop(data, req.body || {});
  writeData(data);
  res.json({ ...state(data), products: adminProducts(data) });
});

// ---------- Reklama bannerlari ----------
const KINDS = ['none', 'sale', 'product', 'car', 'type', 'brand', 'search', 'url'];
function cleanBanner(b, data) {
  const kind = KINDS.includes(b.kind) ? b.kind : 'none';
  const value = String(b.value ?? '').trim().slice(0, 500);
  const title = String(b.title || '').trim().slice(0, 80);
  const text = String(b.text || '').trim().slice(0, 140);
  if (!['none', 'sale'].includes(kind) && !value) return { error: 'Banner bosilganda nima ochilishini tanlang' };
  if (kind === 'url' && !/^https?:\/\/[^\s]+$/i.test(value)) return { error: "Havola https:// bilan boshlanishi kerak" };
  if (kind === 'product' && !find(data, value)) return { error: 'Mahsulot topilmadi' };
  return { title, text, kind, value: ['none', 'sale'].includes(kind) ? '' : value };
}
async function bannerPhoto(body) {
  if (!body.image) return { photo: null, orig: null };
  const full = jpeg(body.image, 1500 * 1024);
  const small = jpeg(body.thumb, 200 * 1024);
  if (!full || !small) return { error: "Rasm o'qilmadi. Boshqa rasm tanlang" };
  const photo = crypto.randomBytes(10).toString('hex');
  // Asl rasm ham turadi: keyin qayta joylashtirilganda sifati buzilmaydi.
  let orig = null;
  try {
    await savePhoto(photo, full, small);
    const source = body.source ? jpeg(body.source, 3 * 1024 * 1024) : null;
    if (source) {
      orig = crypto.randomBytes(10).toString('hex');
      await savePhoto(orig, source, small);
    }
  } catch { return { error: "Rasm saqlanmadi, qaytadan urinib ko'ring" }; }
  const c = body.crop || {};
  const n = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  return { photo, orig, crop: { z: n(c.z, 1), x: n(c.x, 0), y: n(c.y, 0) } };
}
// (2026-12-22) Bannerni tahrirlash. Yangi rasm yuborilmasa, eskisi qoladi.
router.put('/banners/:id([0-9a-f]{8})', canEdit, async (req, res) => {
  const old = getWebShop(readData()).banners.find((x) => x.id === req.params.id);
  if (!old) return res.status(404).json({ error: 'Banner topilmadi' });
  const b = cleanBanner(req.body || {}, readData());
  if (b.error) return res.status(400).json(b);
  const drop = req.body.no_photo === true && !req.body.image;
  if (!req.body.image && (drop || !old.photo) && !b.title) return res.status(400).json({ error: 'Rasm yoki sarlavha kiriting' });
  const pic = await bannerPhoto(req.body);
  if (pic.error) return res.status(400).json(pic);
  const photo = pic.photo || (drop ? null : old.photo);
  const orig = pic.orig || (drop ? null : old.orig || null);
  const crop = pic.crop || old.crop || null;
  const data = readData();
  saveWebShop(data, { banners: getWebShop(data).banners.map((x) => (x.id === old.id ? { ...x, ...b, photo, orig, crop } : x)) });
  writeData(data);
  if (old.photo && old.photo !== photo) await deletePhoto(old.photo).catch(() => {});
  if (old.orig && old.orig !== orig) await deletePhoto(old.orig).catch(() => {});
  return res.json(state(data));
});
router.post('/banners', canEdit, async (req, res) => {
  const b = cleanBanner(req.body || {}, readData());
  if (b.error) return res.status(400).json(b);
  if (!req.body.image && !b.title) return res.status(400).json({ error: 'Rasm yoki sarlavha kiriting' });
  if (getWebShop(readData()).banners.length >= 10) return res.status(400).json({ error: "Ko'pi bilan 10 ta banner" });
  const pic = await bannerPhoto(req.body);
  if (pic.error) return res.status(400).json(pic);
  const data = readData();
  const list = getWebShop(data).banners;
  saveWebShop(data, { banners: [...list, { ...b, photo: pic.photo, orig: pic.orig, crop: pic.crop || null, id: crypto.randomBytes(4).toString('hex'), active: true }] });
  writeData(data);
  return res.json(state(data));
});
// Tartibi, yoqilgani, o'chirilgani: { banners: [{ id, active }] }
router.put('/banners', canEdit, async (req, res) => {
  const data = readData();
  const old = getWebShop(data).banners;
  const next = (Array.isArray(req.body?.banners) ? req.body.banners : []).map((x) => {
    const b = old.find((y) => y.id === x?.id);
    return b ? { ...b, active: x.active !== false } : null;
  }).filter(Boolean);
  saveWebShop(data, { banners: next });
  writeData(data);
  for (const b of old) if (!next.some((x) => x.id === b.id)) for (const k of [b.photo, b.orig]) if (k) await deletePhoto(k).catch(() => {});
  return res.json(state(data));
});

// ---------- (2026-12-24) Onlayn narx (kassadagi narx o'zgarmaydi) ----------
router.put('/products/:id(\\d+)/price', canEdit, (req, res) => {
  const data = readData();
  const p = find(data, req.params.id);
  if (!p) return res.status(404).json({ error: 'Mahsulot topilmadi' });
  const v = Math.round(Number(req.body?.price) || 0);
  if (v < 0) return res.status(400).json({ error: "Narx noto'g'ri" });
  if (v && v !== Math.round(Number(p.sale_price) || 0)) p.web_own_price = v; else delete p.web_own_price;
  writeData(data);
  return res.json({ products: adminProducts(data) });
});

// ---------- Aksiya narxi ----------
router.put('/products/:id(\\d+)/sale', canEdit, (req, res) => {
  const data = readData();
  const p = find(data, req.params.id);
  if (!p) return res.status(404).json({ error: 'Mahsulot topilmadi' });
  const v = Math.round(Number(req.body?.price) || 0);
  const until = String(req.body?.until || '');
  if (!v) p.web_sale = null;
  else {
    if (v >= (onlinePrice(p) ?? Number(p.sale_price))) return res.status(400).json({ error: "Aksiya narxi hozirgi narxdan past bo'lishi kerak" });
    if (until && (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until < tashkentToday())) return res.status(400).json({ error: "Tugash sanasi o'tib ketgan" });
    p.web_sale = { price: v, until: until || null };
  }
  writeData(data);
  return res.json({ products: adminProducts(data) });
});

// ---------- Savatda qolgan va yoqtirilgan mollar ----------
router.get('/carts', authRequired, permRequired('sotuv'), (req, res) => res.json({ carts: listCarts(readData()) }));
router.post('/carts/:chat(\\d+)/remind', authRequired, permRequired('sotuv'), async (req, res) => {
  const r = await remindNow(readData(), req.params.chat);
  return r.error ? res.status(400).json(r) : res.json({ carts: listCarts(readData()) });
});

// Bir yoki bir nechta mahsulot: { ids, hidden?, show_price? }
router.put('/products', canEdit, (req, res) => {
  const ids = new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number));
  const { hidden, show_price } = req.body || {};
  const data = readData();
  for (const p of data.products) {
    if (!ids.has(Number(p.id))) continue;
    if (hidden !== undefined) p.web_hidden = !!hidden;
    if (show_price !== undefined) p.web_price = show_price ? 'show' : null;
  }
  writeData(data);
  return res.json({ products: adminProducts(data) });
});

const jpeg = (s, max) => {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(s || ''));
  if (!m) return null;
  const b = Buffer.from(m[1], 'base64');
  return b.length > 100 && b.length <= max && b[0] === 0xff && b[1] === 0xd8 ? b : null;
};
const find = (data, id) => data.products.find((p) => Number(p.id) === Number(id) && !p.is_deleted);

router.post('/products/:id(\\d+)/photos', canEdit, async (req, res) => {
  const full = jpeg(req.body?.image, 1500 * 1024);
  const small = jpeg(req.body?.thumb, 200 * 1024);
  if (!full || !small) return res.status(400).json({ error: "Rasm o'qilmadi. Boshqa rasm tanlang" });
  if (!find(readData(), req.params.id)) return res.status(404).json({ error: 'Mahsulot topilmadi' });
  if ((find(readData(), req.params.id).photos || []).length >= MAX_PHOTOS) return res.status(400).json({ error: `Bitta mahsulotga ko'pi bilan ${MAX_PHOTOS} ta rasm` });
  const key = crypto.randomBytes(10).toString('hex');
  try {
    await savePhoto(key, full, small);
  } catch (err) {
    console.log(`❌ Rasm saqlanmadi: ${err.message}`);
    return res.status(500).json({ error: "Rasm saqlanmadi, qaytadan urinib ko'ring" });
  }
  const data = readData();
  const p = find(data, req.params.id);
  if (!p) return res.status(404).json({ error: 'Mahsulot topilmadi' });
  p.photos = [...(p.photos || []), key].slice(0, MAX_PHOTOS);
  writeData(data);
  return res.json({ photos: p.photos });
});

// Tartib (birinchisi — asosiy) yoki o'chirish: { photos: [qolgan kalitlar] }
router.put('/products/:id(\\d+)/photos', canEdit, async (req, res) => {
  const data = readData();
  const p = find(data, req.params.id);
  if (!p) return res.status(404).json({ error: 'Mahsulot topilmadi' });
  const old = p.photos || [];
  const next = [...new Set(Array.isArray(req.body?.photos) ? req.body.photos : old)].filter((k) => old.includes(k));
  p.photos = next;
  writeData(data);
  const datas = allBranches().map((b) => branchData(b.id));
  for (const k of old) if (!next.includes(k) && !photoUsedIn(datas, k)) await deletePhoto(k).catch(() => {});
  return res.json({ photos: next });
});

export default router;
