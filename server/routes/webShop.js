// (2026-12-22) Onlayn magazinni boshqarish: sozlama, ko'rinish, narx, rasm.
import { Router } from 'express';
import crypto from 'crypto';
import { authRequired, roleRequired, permRequired } from '../middleware/auth.js';
import { readData, writeData, savePhoto, deletePhoto, allBranches, branchData } from '../db/store.js';
import { getWebShop, saveWebShop, adminProducts, shopUrl, photoUsedIn, MAX_PHOTOS } from '../lib/webShop.js';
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

// Bir yoki bir nechta mahsulot: { ids, hidden?, price_mode? }
router.put('/products', canEdit, (req, res) => {
  const ids = new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number));
  const { hidden, price_mode } = req.body || {};
  if (price_mode !== undefined && !['', 'show', 'hide'].includes(price_mode)) return res.status(400).json({ error: "Noto'g'ri tanlov" });
  const data = readData();
  for (const p of data.products) {
    if (!ids.has(Number(p.id))) continue;
    if (hidden !== undefined) p.web_hidden = !!hidden;
    if (price_mode !== undefined) p.web_price = price_mode || null;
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
