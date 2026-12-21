// (2026-12-22) Onlayn magazin — MIJOZLAR uchun ochiq manzil (login yo'q).
// Buyurtma va «Buyurtmalarim» — faqat Telegram imzosi (initData) bilan.
import { Router } from 'express';
import { readData, writeData, runInBranch, activeBranches, branchData, readPhoto, MAIN_BRANCH } from '../db/store.js';
import { onSale, listed, publicProduct, getWebShop, shopHome, shopProducts, checkCart, keepCart, savedCart } from '../lib/webShop.js';
import { customersForChat, linkByPhone } from '../lib/customerBot.js';
import { placeWebOrder, customerOrders, cancelByCustomer, pickupChoices } from '../lib/shopBot.js';
import { verifyInitData, verifyContact } from '../lib/tgLink.js';
import { webCustomer, saveState, saveProfile, profile } from '../lib/webCustomers.js';
import { botUsername, isConfigured, readShopKey } from '../lib/telegram.js';

const router = Router();

router.get('/photo/:key([0-9a-f]{20})', async (req, res) => {
  try {
    const img = await readPhoto(req.params.key, req.query.s === '1');
    if (!img) return res.status(404).end();
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.end(img);
  } catch {
    return res.status(500).end();
  }
});

// Bitta manzildan juda ko'p buyurtma/savat yuborilmasin.
const hits = new Map();
function tooMany(key, max, ms) {
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const list = (hits.get(key) || []).filter((t) => now - t < ms);
  if (list.length >= max) return true;
  hits.set(key, [...list, now]);
  return false;
}

const shops = () => activeBranches().filter((b) => getWebShop(branchData(b.id)).enabled);

router.use((req, res, next) => {
  const open = shops();
  const wanted = Number(req.query.filial) || MAIN_BRANCH;
  const b = open.find((x) => x.id === wanted) || (req.query.filial ? null : open[0]);
  if (!b) return res.status(404).json({ error: 'Magazin hozircha yopiq', closed: true });
  return runInBranch(b.id, () => { req.shopBranch = b; next(); });
});

function who(req) {
  const user = verifyInitData(req.headers['x-tg-init']) || readShopKey(req.headers['x-shop-key']);
  return user ? { user, customers: customersForChat(readData(), user.id) } : null;
}

// Ochilishda hammasi BITTA so'rovda keladi — sahifa tez chiqadi.
router.get('/home', (req, res) => {
  const me = who(req);
  const data = readData();
  const mine = me ? webCustomer(data, me.user.id) : null;
  res.json({
    ...shopHome(data),
    products: shopProducts(data, {}),
    sales: onSale(data),
    saved: mine ? { items: mine.items, likes: mine.likes } : null,
    filial: req.shopBranch.id,
    filiallar: shops().map((b) => ({ id: b.id, name: b.name })),
    bot: isConfigured() ? botUsername() : '',
    me: me ? { linked: me.customers.length > 0, name: me.customers[0]?.full_name || '' } : null,
  });
});
router.get('/products', (req, res) => res.json(shopProducts(readData(), req.query)));
// Yoqtirganlar ro'yxati (tugaganlari ham ko'rinadi).
router.post('/list', (req, res) => {
  const data = readData();
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).slice(0, 200).map(Number);
  const by = new Map(data.products.map((p) => [Number(p.id), p]));
  res.json({ items: ids.map((id) => by.get(id)).filter((p) => p && listed(p)).map((p) => publicProduct(data, p)) });
});
router.post('/check', (req, res) => res.json({ ...checkCart(readData(), req.body?.items), pickup: pickupChoices() }));

router.post('/cart', (req, res) => {
  if (tooMany(`c${String(req.headers['x-forwarded-for'] || req.ip).split(',')[0]}`, 30, 600000)) return res.status(429).json({ error: "Biroz kutib, qaytadan urinib ko'ring" });
  const code = keepCart(req.body?.items);
  if (!code) return res.status(400).json({ error: "Savat bo'sh" });
  if (!isConfigured()) return res.status(400).json({ error: 'Bot ulanmagan' });
  return res.json({ link: `https://t.me/${botUsername()}?start=savat_${code}` });
});
router.get('/cart/:code', (req, res) => {
  const c = savedCart(req.params.code);
  if (!c || c.branch !== req.shopBranch.id) return res.status(404).json({ error: 'Savat topilmadi' });
  return res.json({ items: c.items });
});

// ---------- Faqat Telegram ichidan ----------
router.use((req, res, next) => {
  req.me = who(req);
  if (!req.me) return res.status(401).json({ error: 'Magazinni botdagi tugma orqali oching', need_telegram: true });
  return next();
});

// Savat va yoqtirganlar serverda ham turadi: boshqa telefonda ham chiqadi,
// qolib ketsa eslatma boradi.
router.post('/state', (req, res) => {
  saveState(readData(), req.me.user, req.body || {});
  res.json({ ok: true });
});
router.get('/profile', (req, res) => res.json(profile(readData(), req.me)));
router.post('/profile', (req, res) => {
  saveProfile(readData(), req.me.user, req.body || {});
  res.json(profile(readData(), req.me));
});

router.get('/me', (req, res) => res.json({ linked: req.me.customers.length > 0 }));

// Raqamini Mini App ichida yubordi (Telegram imzolagan kontakt).
router.post('/link', (req, res) => {
  const c = verifyContact(req.body?.contact);
  if (!c || String(c.user_id) !== String(req.me.user.id)) return res.status(400).json({ error: "Raqamni o'qib bo'lmadi" });
  const data = readData();
  const u = req.me.user;
  const r = linkByPhone(data, { chatId: u.id, userId: u.id, phone: c.phone_number, firstName: c.first_name || u.first_name, lastName: c.last_name || u.last_name, username: u.username });
  if (r.customers.length === 0) return res.status(400).json({ error: r.error || "Raqamni o'qib bo'lmadi" });
  writeData(data);
  return res.json({ linked: true });
});

router.get('/orders', (req, res) => res.json(customerOrders(readData(), req.me.user.id)));

router.post('/orders', async (req, res) => {
  if (req.me.customers.length === 0) return res.status(409).json({ error: 'Avval telefon raqamingizni yuboring', need_phone: true });
  // Xato tuzatib qayta bosish hisobga olinmaydi — faqat berilgan buyurtmalar.
  const lately = customerOrders(readData(), req.me.user.id).filter((o) => Date.now() - Date.parse(o.at) < 3600000).length;
  if (lately >= 10 || tooMany(`o${req.me.user.id}`, 60, 3600000)) return res.status(429).json({ error: "Juda ko'p buyurtma. Birozdan keyin urinib ko'ring yoki do'konga yozing." });
  const r = await placeWebOrder({ chatId: req.me.user.id, customer: req.me.customers[0], body: req.body || {} });
  return r.error ? res.status(409).json(r) : res.json(r);
});

router.post('/orders/:id(\\d+)/cancel', async (req, res) => {
  const r = await cancelByCustomer(req.me.user.id, req.params.id, req.body?.reason);
  return r.error ? res.status(400).json(r) : res.json(r);
});

export default router;
