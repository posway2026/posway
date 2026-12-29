import { isScript } from '../lib/alifbo.js';
// ---------------------------------------------------------------------
// SOZLAMALAR — do'konga qarab o'zgaradigan ro'yxatlar.
//
// Mahsulot turlari (part_type): standart holda GM / OEM XITOY / B/U.
// Boshqa do'kon o'z turlarini yozishi mumkin. Mahsulotda turning ICHKI
// kaliti (key) saqlanadi — nomini o'zgartirish eski mahsulotlarga ham
// avtomatik qo'llanadi, hech narsa ko'chirilmaydi.
// ---------------------------------------------------------------------

import { getOemSettings } from '../lib/oem.js';
import { Router } from 'express';
import { cleanPayLooks, cleanWallets, getPayLooks, getWallets } from '../lib/wallets.js';
import { readData, writeData, mainData } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { ensureLicense, licenseState, checkUnlockCode } from '../lib/license.js';
import { getMarkup, cleanMarkup } from '../lib/markup.js';
import { CITIES, getWeather, saveCity } from '../lib/weather.js';
import { publicShop, fullShop, saveShop } from '../lib/shopInfo.js';

import { botStatus, saveBotToken, removeBot, createBotCode, removeOwner, unlinkGroup } from '../lib/botSetup.js';

const router = Router();

// (2026-12-21) Shu filialning boti, egalari va zakas guruhi.
const botAdmin = [authRequired, roleRequired('admin')];
const reply = (fn) => async (req, res) => {
  try {
    const r = await fn(req);
    return r?.error ? res.status(400).json(r) : res.json(r);
  } catch (err) {
    console.log(`❌ Bot sozlamasi: ${err.message}`);
    return res.status(500).json({ error: "Bajarilmadi, qaytadan urinib ko'ring" });
  }
};
router.get('/bot', botAdmin, reply(() => botStatus()));
router.post('/bot', botAdmin, reply((req) => saveBotToken(req.body?.token, { force: req.body?.force === true })));
router.delete('/bot', botAdmin, reply(() => removeBot()));
router.post('/bot/code', botAdmin, reply((req) => createBotCode(req.body?.kind === 'guruh' ? 'guruh' : 'ega')));
router.delete('/bot/owners/:id', botAdmin, reply((req) => removeOwner(req.params.id)));
router.delete('/bot/group', botAdmin, reply(() => unlinkGroup()));

// (2026-12-24) Kassa tepasidagi ob-havo: har filialning shahri alohida.
router.get('/weather', authRequired, async (req, res) => res.json(await getWeather(readData())));
router.get('/weather/cities', authRequired, (req, res) => res.json(CITIES.map(({ key, name }) => ({ key, name }))));
router.put('/weather', botAdmin, async (req, res) => {
  const data = readData();
  if (!saveCity(data, req.body?.city)) return res.status(400).json({ error: "Shaharni ro'yxatdan tanlang" });
  writeData(data);
  return res.json(await getWeather(data));
});

export const DEFAULT_PART_TYPES = [
  { key: 'original', label: 'GM', color: 'green' },
  { key: 'oem', label: 'OEM XITOY', color: 'blue' },
  { key: 'ishlatilgan', label: 'B/U', color: 'orange' },
];

const COLORS = ['green', 'blue', 'orange', 'red', 'gray'];

export function getPartTypes(data) {
  const list = data?.meta?.part_types;
  return Array.isArray(list) && list.length > 0 ? list : DEFAULT_PART_TYPES;
}

function slugKey(label, taken) {
  const base = String(label || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24) || 'tur';
  let key = base;
  let i = 2;
  while (taken.has(key)) key = `${base}_${i++}`;
  return key;
}

// (2026-12-23) Kirimda aytilgan yangi tur («new:Turkiya») ro'yxatga o'zi qo'shiladi.
export function resolvePartType(data, value) {
  const raw = String(value || '').trim();
  if (!raw.startsWith('new:')) return raw;
  const label = raw.slice(4).trim().slice(0, 30);
  const types = getPartTypes(data);
  const same = types.find((t) => t.label.toLowerCase() === label.toLowerCase());
  if (same || !label) return (same || types[0]).key;
  const t = { key: slugKey(label, new Set(types.map((x) => x.key))), label, color: 'gray' };
  if (!data.meta) data.meta = {};
  data.meta.part_types = [...types, t];
  return t.key;
}

// (2026-12-22) Mahsulot kodi (OEM) — yoqish/o'chirish va nomi.
// (2026-12-29) QR to'lov turlari (Paynet Xolis, Uzum Bank...).
router.get('/wallets', authRequired, (req, res) => res.json(getWallets(readData())));
router.get('/pay-looks', authRequired, (req, res) => res.json(getPayLooks(readData())));
router.put('/wallets', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  const r = cleanWallets(data, req.body?.wallets);
  if (r.error) return res.status(400).json({ error: r.error });
  const l = cleanPayLooks(data, req.body?.looks);
  if (l.error) return res.status(400).json({ error: l.error });
  data.meta = { ...(data.meta || {}), wallets: r.wallets, pay_looks: l.looks };
  writeData(data);
  return res.json(r.wallets);
});

router.get('/oem', authRequired, (req, res) => res.json(getOemSettings(readData())));
router.put('/oem', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  if (!data.meta) data.meta = {};
  data.meta.oem = { enabled: req.body?.enabled !== false, label: String(req.body?.label || '').trim().slice(0, 30) };
  writeData(data);
  res.json(getOemSettings(data));
});

router.get('/part-types', authRequired, (req, res) => {
  const data = readData();
  const types = getPartTypes(data);
  const counts = {};
  for (const p of data.products || []) {
    if (p.is_deleted) continue;
    counts[p.part_type] = (counts[p.part_type] || 0) + 1;
  }
  res.json(types.map((t) => ({ ...t, product_count: counts[t.key] || 0 })));
});

router.put('/part-types', authRequired, roleRequired('admin'), (req, res) => {
  const incoming = Array.isArray(req.body?.types) ? req.body.types : null;
  if (!incoming || incoming.length === 0) return res.status(400).json({ error: "Kamida bitta tur bo'lishi kerak" });
  const data = readData();
  const current = getPartTypes(data);

  const taken = new Set();
  const labels = new Set();
  const result = [];
  for (const t of incoming) {
    const label = String(t?.label || '').trim();
    if (!label) return res.status(400).json({ error: 'Tur nomini kiriting' });
    if (label.length > 30) return res.status(400).json({ error: `"${label}" — nom juda uzun` });
    const low = label.toLowerCase();
    if (labels.has(low)) return res.status(400).json({ error: `"${label}" ikki marta yozilgan` });
    labels.add(low);
    let key = String(t?.key || '').trim();
    if (!key || taken.has(key)) key = slugKey(label, taken);
    taken.add(key);
    result.push({ key, label, color: COLORS.includes(t?.color) ? t.color : 'gray' });
  }

  // Mahsulotlari bor turni o'chirib bo'lmaydi — aks holda ular "turi yo'q"
  // bo'lib qoladi.
  for (const old of current) {
    if (taken.has(old.key)) continue;
    const used = (data.products || []).filter((p) => !p.is_deleted && p.part_type === old.key).length;
    if (used > 0) {
      return res.status(400).json({ error: `"${old.label}" turida ${used} ta mahsulot bor — avval ularning turini o'zgartiring` });
    }
  }

  if (!data.meta) data.meta = {};
  data.meta.part_types = result;
  writeData(data);
  res.json(result);
});

// (2026-12-08) To'lov QR kodi (masalan HOLIS Paynet "Yagona QR") — dastavkada
// mijoz botda «💳 Karta» ni tanlasa, shu rasm unga yuboriladi.
const QR_MAX_BYTES = 900 * 1024;

router.get('/payment-qr', authRequired, (req, res) => {
  const qr = readData().meta?.payment_qr || null;
  res.json(qr && qr.data_url ? { data_url: qr.data_url, note: qr.note || '', uploaded_at: qr.uploaded_at, uploaded_by: qr.uploaded_by || '' } : null);
});

router.put('/payment-qr', authRequired, roleRequired('admin'), (req, res) => {
  const dataUrl = String(req.body?.data_url || '');
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return res.status(400).json({ error: 'Rasm formati PNG, JPG yoki WEBP bo\'lishi kerak' });
  const bytes = Math.floor((m[2].length * 3) / 4);
  if (bytes > QR_MAX_BYTES) return res.status(400).json({ error: `Rasm juda katta (${Math.round(bytes / 1024)} KB) — 900 KB dan oshmasin` });
  const data = readData();
  if (!data.meta) data.meta = {};
  data.meta.payment_qr = {
    data_url: dataUrl,
    note: String(req.body?.note || '').trim().slice(0, 200),
    uploaded_at: new Date().toISOString(),
    uploaded_by: req.user?.full_name || '',
    tg_file_id: null,
  };
  writeData(data);
  res.json({ success: true });
});

router.delete('/payment-qr', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  if (data.meta) data.meta.payment_qr = null;
  writeData(data);
  res.json({ success: true });
});

// ---------------------------------------------------------------------
// (2026-12-09) CHOP ETISH DIZAYNI — etiketka va sotuv cheki.
// O'qish — hamma xodimga (chop etish uchun kerak), o'zgartirish — faqat admin.
// ---------------------------------------------------------------------
const IMG_MAX_BYTES = 400 * 1024;
const LABEL_KEYS = ['name', 'price', 'barcode'];
const CODE_POS = ['bottom-right', 'bottom-left', 'top-right', 'top-left'];

function num(v, lo, hi, d) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
}
function text(v, max) {
  return String(v ?? '').slice(0, max);
}
function image(v, what) {
  if (v == null || v === '') return { value: null };
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(v));
  if (!m) return { error: `${what}: rasm PNG, JPG yoki WEBP bo'lishi kerak` };
  const bytes = Math.floor((m[2].length * 3) / 4);
  if (bytes > IMG_MAX_BYTES) return { error: `${what}: rasm juda katta (${Math.round(bytes / 1024)} KB) — 400 KB dan oshmasin` };
  return { value: String(v) };
}

// (2026-12-12) Reklama qulfi holati (birinchi so'rovda litsenziya yozuvi yaratiladi).
// Litsenziya butun Posway'ga bitta — asosiy filial daftarida.
function withLicense() {
  const root = mainData();
  if (ensureLicense(root)) writeData(root);
  return licenseState(root);
}

router.get('/print-design', authRequired, (req, res) => {
  const data = readData();
  const license = withLicense();
  const meta = data.meta || {};
  const d = meta.print_design || null;
  // counts — har reklama/aksiya necha chekda chiqqani.
  res.json(d ? { ...d, counts: meta.ad_counts || {}, license } : { counts: meta.ad_counts || {}, license });
});

router.get('/license', authRequired, (req, res) => {
  res.json(withLicense());
});

// Ochish kodini kiritish — to'g'ri bo'lsa qulf butunlay ochiladi.
router.post('/license/unlock', authRequired, roleRequired('admin'), (req, res) => {
  const data = mainData();
  ensureLicense(data);
  const lic = data.meta.license;
  if (lic.unlocked_at) return res.json(licenseState(data));
  if (!checkUnlockCode(lic.shop_id, req.body?.code)) {
    return res.status(400).json({ error: "Kod noto'g'ri. Do'kon ID'ni tekshirib, Posway'dan to'g'ri kodni oling." });
  }
  lic.unlocked_at = new Date().toISOString();
  lic.unlocked_by = req.user?.full_name || '';
  writeData(data);
  res.json(licenseState(data));
});

// (2026-12-09) Chek chiqqanda qaysi reklama/aksiya chiqqanini sanaymiz.
router.post('/print-design/shown', authRequired, (req, res) => {
  const ids = [req.body?.ad_id, req.body?.promo_id].filter((x) => typeof x === 'string' && x && x.length <= 60);
  if (ids.length === 0) return res.json({ success: true });
  const data = readData();
  if (!data.meta) data.meta = {};
  if (!data.meta.ad_counts || typeof data.meta.ad_counts !== 'object') data.meta.ad_counts = {};
  for (const id of ids) data.meta.ad_counts[id] = (Number(data.meta.ad_counts[id]) || 0) + 1;
  writeData(data);
  res.json({ success: true });
});

// ---------- (2026-12-15) Foyda foizi jadvali ----------
// O'qish — hamma xodimga (kirimda narx taklif qilinadi), o'zgartirish — admin.
router.get('/markup', authRequired, (req, res) => res.json(getMarkup(readData())));

router.put('/markup', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  const r = cleanMarkup(req.body, getMarkup(data));
  if (r.error) return res.status(400).json({ error: r.error });
  if (!data.meta) data.meta = {};
  data.meta.markup = r.value;
  writeData(data);
  res.json(r.value);
});

// ---------- (2026-12-15) Do'kon nomi, logotipi, aloqasi ----------
// Login sahifasi uchun ochiq: faqat nom va logotip.
router.get('/shop', (req, res) => res.json(publicShop(readData())));
router.get('/shop/full', authRequired, roleRequired('admin'), (req, res) => res.json(fullShop(readData())));

router.put('/shop', authRequired, roleRequired('admin'), (req, res) => {
  const b = req.body || {};
  const name = text(b.name, 40).trim();
  if (!name) return res.status(400).json({ error: "Do'kon nomini yozing" });
  let logo;
  if (b.logo !== undefined) {
    const r = image(b.logo, 'Logotip');
    if (r.error) return res.status(400).json({ error: r.error });
    logo = r.value;
  }
  const data = readData();
  const saved = saveShop(data, {
    name, logo,
    phone: text(b.phone, 60).trim(), telegram: text(b.telegram, 120).trim(), channel: text(b.channel, 120).trim(),
    applyToReceipt: !!b.apply_to_receipt,
  });
  writeData(data);
  res.json(saved);
});

const MAX_ADS = 10;
function adList(list, kind) {
  if (!Array.isArray(list)) return { value: [] };
  if (list.length > MAX_ADS) return { error: `${kind === 'promo' ? 'Aksiya' : 'Reklama'} ko'pi bilan ${MAX_ADS} ta bo'lishi mumkin` };
  const out = [];
  const seen = new Set();
  for (const a of list) {
    let id = String(a?.id || '').slice(0, 60);
    if (!id || seen.has(id)) id = `${kind}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    seen.add(id);
    const img = kind === 'promo' ? { value: null } : image(a?.image, `Reklama rasmi (${a?.name || id})`);
    if (img.error) return { error: img.error };
    const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
    out.push({
      id,
      name: text(a?.name, 40),
      text: text(a?.text, 400),
      image: img.value,
      imageWidth: num(a?.imageWidth, 10, 70, 50),
      enabled: a?.enabled !== false,
      dateFrom: day(a?.dateFrom),
      dateTo: day(a?.dateTo),
      weekdays: Array.isArray(a?.weekdays) ? [...new Set(a.weekdays.map(Number).filter((d) => d >= 0 && d <= 6))] : [],
    });
  }
  return { value: out };
}
function costTemplate(v, def) {
  const t = String(v || '').trim().toUpperCase().slice(0, 30);
  if (!/\{(N|NT|NH)\}/.test(t)) return def;
  return t;
}
function offsets(o) {
  const out = {};
  for (const k of ['name', 'price', 'barcode', 'qr', 'code']) {
    const v = (o && o[k]) || {};
    out[k] = { x: num(v.x, -10, 10, 0), y: num(v.y, -10, 10, 0) };
  }
  return out;
}

router.put('/print-design', authRequired, roleRequired('admin'), (req, res) => {
  const lb = req.body?.label || {};
  const rc = req.body?.receipt || {};
  const order = Array.isArray(lb.order) ? lb.order.filter((k) => LABEL_KEYS.includes(k)) : [];
  for (const k of LABEL_KEYS) if (!order.includes(k)) order.push(k);
  const logo = image(rc.logo, 'Logo');
  if (logo.error) return res.status(400).json({ error: logo.error });
  const ads = adList(rc.ads, 'ad');
  if (ads.error) return res.status(400).json({ error: ads.error });
  const promos = adList(rc.promos, 'promo');
  if (promos.error) return res.status(400).json({ error: promos.error });

  const design = {
    label: {
      order,
      // (2026-12-10) Kod turi: shtrix-kod (odatiy) / QR / ikkalasi.
      codeType: ['barcode', 'qr', 'both'].includes(lb.codeType) ? lb.codeType : 'barcode',
      qrSize: num(lb.qrSize, 8, 26, 14),
      nameSize: num(lb.nameSize, 5, 20, 8),
      priceSize: num(lb.priceSize, 6, 28, 11),
      barcodeHeight: num(lb.barcodeHeight, 10, 60, 24),
      showBarcodeText: lb.showBarcodeText !== false,
      barcodeTextSize: num(lb.barcodeTextSize, 6, 16, 10),
      showCostCode: lb.showCostCode !== false,
      costCodeSize: num(lb.costCodeSize, 4, 12, 5.5),
      costCodePos: CODE_POS.includes(lb.costCodePos) ? lb.costCodePos : 'bottom-right',
      // (2026-12-10) Yashirin kod qolipi — tannarx belgisi ({N}/{NT}/{NH}) bo'lishi shart.
      costCodeTemplate: costTemplate(lb.costCodeTemplate, '001{N}{HHH}'),
      costCodeTemplateUsd: costTemplate(lb.costCodeTemplateUsd, '002{N}{HHH}'),
      offsets: offsets(lb.offsets),
    },
    receipt: {
      til: isScript(rc.til) ? rc.til : 'lotin',
      shopName: text(rc.shopName, 60),
      logo: logo.value,
      logoWidth: num(rc.logoWidth, 10, 70, 40),
      headerText: text(rc.headerText, 300),
      footerText: text(rc.footerText, 200),
      ads: ads.value,
      promos: promos.value,
      fontScale: num(rc.fontScale, 60, 160, 100),
      sizes: Object.fromEntries(['shop', 'header', 'promo', 'info', 'items', 'totals', 'footer', 'ad'].map((k) => [k, num(rc.sizes?.[k], 50, 250, 100)])),
      showSeller: rc.showSeller !== false,
      showCustomer: rc.showCustomer !== false,
      // (2026-12-10) Chek pastidagi QR kodlar (2 ta: masalan Instagram, Telegram).
      qrLinks: [0, 1].map((i) => {
        const q = (Array.isArray(rc.qrLinks) && rc.qrLinks[i]) || {};
        return { caption: text(q.caption, 30), url: text(q.url, 200) };
      }),
      qrLinkSize: num(rc.qrLinkSize, 12, 30, 18),
    },
    updated_at: new Date().toISOString(),
    updated_by: req.user?.full_name || '',
  };
  const data = readData();
  if (!data.meta) data.meta = {};
  data.meta.print_design = design;
  writeData(data);
  res.json({ ...design, counts: data.meta.ad_counts || {}, license: withLicense() });
});

export default router;
