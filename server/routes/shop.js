// (2026-12-22) Onlayn magazin — mijozlar uchun. FAQAT bot orqali: har so'rovda
// Telegram imzosi (initData yoki bot tugmasidagi kalit) va shu mijozga
// ruxsat (customers[].shop_open) tekshiriladi. Oddiy havola ochilmaydi.
import { Router } from 'express';
import { readData, writeData, runInBranch, activeBranches, branchData, readPhoto, MAIN_BRANCH } from '../db/store.js';
import { shopVisitor, editorOf } from '../lib/shopEditor.js';
import { addPhoto, setPhotos, saveEdit, find } from '../lib/webEdit.js';
import { learnWord } from '../lib/webCategory.js';
import { productPage, editList, editInfo, onSale, listed, publicProduct, getWebShop, shopHome, shopProducts, checkCart } from '../lib/webShop.js';
import { customersForChat, shopOpenFor, getBotSettings } from '../lib/customerBot.js';
import { placeWebOrder, customerOrders, cancelByCustomer, pickupChoices } from '../lib/shopBot.js';
import { webCustomer, saveState, saveProfile, profile } from '../lib/webCustomers.js';
import { botUsername, isConfigured, isOwner } from '../lib/telegram.js';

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

// Shu Telegram'ga filial magazini ochiqmi: mijozga ruxsat berilgan yoki egasining o'zi.
const canOpen = (id, user) => runInBranch(id, () => isOwner(user.id) || shopOpenFor(readData(), customersForChat(readData(), user.id)));

router.use((req, res, next) => {
  const all = shops();
  const wanted = Number(req.query.filial) || MAIN_BRANCH;
  const user = shopVisitor(req);
  // Egasi yopiq magazinni ham ochib, tayyorlab qo'ya oladi.
  const edits = (id) => runInBranch(id, () => editorOf(user));
  const open = user ? activeBranches().filter((x) => edits(x.id) || (all.some((y) => y.id === x.id) && canOpen(x.id, user))) : [];
  if (!all.length && !open.length) return res.status(404).json({ error: 'Magazin hozircha yopiq', closed: true });
  const b = open.find((x) => x.id === wanted) || (req.query.filial ? null : open[0]);
  if (b) {
    return runInBranch(b.id, () => {
      req.shopBranch = b;
      req.shopBranches = open;
      req.me = { user, customers: customersForChat(readData(), user.id), editor: editorOf(user) };
      next();
    });
  }
  // Nega ochilmagani — sahifa shunga qarab nima qilishni aytadi.
  const near = all.find((x) => x.id === wanted) || all[0];
  return runInBranch(near.id, () => {
    const st = getBotSettings(readData());
    const info = { bot: isConfigured() ? botUsername() : '', phone: st.contact_phone || '' };
    if (!user) return res.status(401).json({ ...info, denied: 'bot', error: 'Magazin faqat Telegram botimizda ochiladi.' });
    if (!customersForChat(readData(), user.id).length) return res.status(403).json({ ...info, denied: 'phone', error: 'Avval botda telefon raqamingizni yuboring.' });
    return res.status(403).json({ ...info, denied: 'shut', error: "Magazin siz uchun hozircha ochilmagan. Ochish uchun do'konga murojaat qiling." });
  });
});

// Ochilishda hammasi BITTA so'rovda keladi — sahifa tez chiqadi.
router.get('/home', (req, res) => {
  const { me } = req;
  const data = readData();
  const mine = webCustomer(data, me.user.id);
  res.json({
    ...shopHome(data),
    products: shopProducts(data, {}),
    sales: onSale(data),
    saved: { items: mine.items, likes: mine.likes },
    filial: req.shopBranch.id,
    filiallar: req.shopBranches.map((b) => ({ id: b.id, name: b.name })),
    bot: isConfigured() ? botUsername() : '',
    me: { linked: me.customers.length > 0, name: me.customers[0]?.full_name || '', ...(me.editor ? { edit: true, shut: !getWebShop(data).enabled } : {}) },
  });
});
router.get('/product/:id(\\d+)', (req, res) => {
  const r = productPage(readData(), req.params.id);
  return r ? res.json(r) : res.status(404).json({ error: 'Bu mahsulot magazindan olingan' });
});

// ---------- (2026-12-25) ✏️ Tahrirlash (egasi va ruxsati bor xodim) ----------
router.use('/edit', (req, res, next) => (req.me.editor ? next() : res.status(403).json({ error: "Tahrirlashga ruxsat yo'q" })));
const reply = (res, r) => (r.error ? res.status(r.status || 400).json({ error: r.error, ask: r.ask }) : res.json(r));
const info = (id) => { const data = readData(); const p = find(data, id); return p ? editInfo(data, p) : null; };
router.get('/edit/list', (req, res) => res.json({ items: editList(readData()) }));
router.get('/edit/:id(\\d+)', (req, res) => { const r = info(req.params.id); return r ? res.json(r) : res.status(404).json({ error: 'Mahsulot topilmadi' }); });
router.post('/edit/:id(\\d+)', (req, res) => {
  const r = saveEdit(req.params.id, req.body || {});
  return r.error ? reply(res, r) : res.json({ ...info(req.params.id), learn: r.learn });
});
router.post('/edit/:id(\\d+)/photo', async (req, res) => reply(res, await addPhoto(req.params.id, req.body)));
router.post('/edit/:id(\\d+)/photos', async (req, res) => reply(res, await setPhotos(req.params.id, req.body?.photos)));
router.post('/edit/learn', (req, res) => {
  const data = readData();
  const r = learnWord(data, req.body?.word, req.body?.category);
  if (r.error) return res.status(400).json(r);
  writeData(data);
  return res.json({ ok: true });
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

router.get('/orders', (req, res) => res.json(customerOrders(readData(), req.me.user.id)));

router.post('/orders', async (req, res) => {
  if (req.me.customers.length === 0) return res.status(409).json({ error: "Buyurtma uchun mijoz bo'lib ulaning: botda telefon raqamingizni yuboring." });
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
