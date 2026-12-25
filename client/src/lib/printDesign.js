// ---------------------------------------------------------------------
// CHOP ETISH DIZAYNI (2026-12-09) — Sozlamalar → "Etiketka dizayni" va
// "Chek dizayni". Server'da saqlanadi (hamma kompyuterda bir xil), bu
// yerda esa bir marta yuklanib, xotirada turadi — chop etish sekinlashmaydi.
//
// Etiketka O'LCHAMI o'zgarmaydi (40×30) — faqat ichidagi narsalarning
// tartibi (tepadan pastga), kattaligi va yashirin kod joyi.
// ---------------------------------------------------------------------
import { loadTil } from './til.js';
import { branchKey } from './branch.js';
import { api } from '../api.js';

export const LABEL_ELEMENTS = [
  { key: 'name', label: 'Mahsulot nomi' },
  { key: 'price', label: 'Narx' },
  { key: 'barcode', label: 'Shtrix-kod / QR kod' },
];

// (2026-12-10) Etiketkadagi kod turi.
export const LABEL_CODE_TYPES = [
  { value: 'barcode', label: '▮▯▮ Shtrix-kod' },
  { value: 'qr', label: '▦ QR kod' },
  { value: 'both', label: 'Ikkalasi' },
];

export const DEFAULT_LABEL_DESIGN = {
  codeType: 'barcode', // barcode | qr | both
  qrSize: 14, // mm (kvadrat)
  order: ['name', 'price', 'barcode'],
  nameSize: 8, // pt
  priceSize: 11, // pt
  barcodeHeight: 24, // shtrix chiziqlari balandligi
  showBarcodeText: true, // shtrix-kod ostidagi raqamlar
  barcodeTextSize: 10,
  showCostCode: true, // yashirin tannarx kodi
  costCodeSize: 5.5, // pt
  costCodePos: 'bottom-right', // bottom-right | bottom-left | top-right | top-left
  // (2026-12-10) Yashirin kod qolipi (so'mda va dollarda olingan tovar uchun).
  costCodeTemplate: '001{N}{HHH}',
  costCodeTemplateUsd: '002{N}{HHH}',
  // (2026-12-09) Har bir narsani ozgina surish (mm): x + o'ngga, y + pastga.
  offsets: { name: { x: 0, y: 0 }, price: { x: 0, y: 0 }, barcode: { x: 0, y: 0 }, qr: { x: 0, y: 0 }, code: { x: 0, y: 0 } },
};

export const LABEL_NUDGE_ELEMENTS = [
  { key: 'name', label: 'Nom' },
  { key: 'price', label: 'Narx' },
  { key: 'barcode', label: 'Shtrix-kod' },
  { key: 'qr', label: 'QR kod' },
  { key: 'code', label: 'Yashirin kod' },
];

// (2026-12-09) Reklama va aksiyalar — 10 tagacha saqlanadi. Har birida
// yoqish/o'chirish va ixtiyoriy jadval (sana oralig'i, hafta kunlari).
// Chek chiqayotganda shu kuni yoqilgan va jadvaliga mos keladiganlardan
// bittasi tanlanadi (bir nechta bo'lsa — tasodifiy).
export const RECEIPT_SIZE_PARTS = [
  { key: 'shop', label: "Do'kon nomi" },
  { key: 'header', label: 'Telefonlar va qatorlar' },
  { key: 'promo', label: 'Aksiya' },
  { key: 'info', label: "Chek ma'lumoti (raqam, sana, mijoz, sotuvchi)" },
  { key: 'items', label: 'Mahsulotlar jadvali' },
  { key: 'totals', label: 'Jami summalar' },
  { key: 'footer', label: 'Pastki yozuv' },
  { key: 'ad', label: 'Reklama matni' },
];

export const MAX_ADS = 10;
export const WEEKDAYS = [
  { d: 1, label: 'Du' },
  { d: 2, label: 'Se' },
  { d: 3, label: 'Chor' },
  { d: 4, label: 'Pay' },
  { d: 5, label: 'Ju' },
  { d: 6, label: 'Sha' },
  { d: 0, label: 'Yak' },
];

export function newAd(kind = 'ad') {
  return {
    id: `${kind}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    text: '',
    image: null,
    imageWidth: 50,
    enabled: true,
    dateFrom: '',
    dateTo: '',
    weekdays: [],
  };
}

function localYmd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Bugun chiqishi mumkinmi (yoqilgan + jadvalga mos + bo'sh emas).
export function isAdActiveOn(ad, date = new Date()) {
  if (!ad || !ad.enabled) return false;
  if (!String(ad.text || '').trim() && !ad.image) return false;
  const day = localYmd(date);
  if (ad.dateFrom && day < ad.dateFrom) return false;
  if (ad.dateTo && day > ad.dateTo) return false;
  if (Array.isArray(ad.weekdays) && ad.weekdays.length > 0 && !ad.weekdays.includes(date.getDay())) return false;
  return true;
}

export function pickAd(list, date = new Date()) {
  const active = (list || []).filter((a) => isAdActiveOn(a, date));
  if (active.length === 0) return null;
  return active[Math.floor(Math.random() * active.length)];
}

// ---------------------------------------------------------------------
// (2026-12-12) REKLAMA QULFI. Posway birinchi ishga tushgan kundan 1 oy
// (yoki ochish kodi kiritilguncha) chek pastidagi reklama joyida FAQAT
// shu Posway reklamasi chiqadi. Aksiyalar qulfga kirmaydi.
// (2026-12-16) Muddat tugagach ham Posway reklamasi O'CHIRILMAYDI: do'kon
// o'z reklamasini qo'shsa — u katta chiqadi, tagida bir qator Posway; o'z
// reklamasi bo'lmasa — Posway reklamasining o'zi to'liq chiqadi.
// ---------------------------------------------------------------------
export const POSWAY_AD = {
  id: 'posway',
  name: 'Posway',
  text: "POSWAY. BIZNES BOSHQARUV TIZIMI.\nMUROJAT UCHUN\n+998 94 547 54 78",
  image: 'data:image/png;base64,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',
  imageWidth: 28,
  enabled: true,
  dateFrom: '',
  dateTo: '',
  weekdays: [],
};

export const POSWAY_LINE = 'Posway — biznes boshqaruv tizimi +998\u00a094\u00a0547\u00a054\u00a078';
// Do'konning reklamasi o'zi Posway haqida bo'lsa — ikki marta yozilmaydi.
const isPosway = (ad) => /posway/i.test(String(ad?.text || ''));

// Chek pastida nima chiqadi: { ad, line }.
export function receiptAds(shopAd, license) {
  const has = shopAd && (String(shopAd.text || '').trim() || shopAd.image);
  if (!has || isAdLocked(license)) return { ad: POSWAY_AD, line: '' };
  return { ad: shopAd, line: isPosway(shopAd) ? '' : POSWAY_LINE };
}

// license — serverdan: { shop_id, lock_until, unlocked, locked }.
// Muddat o'tgan bo'lsa (internet yo'q, eski xotira) ham qulf o'zi ochiladi.
export function isAdLocked(license) {
  if (!license || license.unlocked) return false;
  const until = Date.parse(license.lock_until || '');
  if (!Number.isFinite(until)) return !!license.locked;
  return Date.now() < until;
}

export const DEFAULT_RECEIPT_DESIGN = {
  shopName: '',
  logo: null, // data:image/... (oq-qora, oddiy logo yaxshi chiqadi)
  logoWidth: 40, // mm
  headerText: '', // manzil, telefon va h.k. (bir necha qator)
  footerText: 'Xaridingiz uchun rahmat!',
  ads: [], // reklamalar ro'yxati (newAd)
  promos: [], // aksiyalar ro'yxati (newAd('promo'), rasmsiz)
  fontScale: 100, // % — hamma yozuvlar
  // (2026-12-09) Har bir qism alohida (%): umumiy kattalik ustiga qo'shimcha.
  sizes: { shop: 100, header: 100, promo: 100, info: 100, items: 100, totals: 100, footer: 100, ad: 100 },
  showSeller: true,
  showCustomer: true,
  // (2026-12-10) Chek pastida QR kodlar (masalan Instagram va Telegram sahifasi).
  // Havola bo'sh bo'lsa — o'sha QR chiqmaydi.
  qrLinks: [
    { caption: 'Instagram', url: '' },
    { caption: 'Telegram', url: '' },
  ],
  qrLinkSize: 18, // mm
};

let cache = null;
let loadPromise = null;

function normOffsets(o) {
  const out = {};
  for (const e of LABEL_NUDGE_ELEMENTS) {
    const v = (o && o[e.key]) || {};
    out[e.key] = { x: Number(v.x) || 0, y: Number(v.y) || 0 };
  }
  return out;
}

function normList(list, kind) {
  return (Array.isArray(list) ? list : []).slice(0, MAX_ADS).map((a) => ({ ...newAd(kind), ...a, weekdays: Array.isArray(a?.weekdays) ? a.weekdays : [] }));
}

function merge(raw) {
  const label = { ...DEFAULT_LABEL_DESIGN, ...(raw?.label || {}) };
  label.offsets = normOffsets(label.offsets);
  const order = Array.isArray(label.order) ? label.order.filter((k) => LABEL_ELEMENTS.some((e) => e.key === k)) : [];
  for (const e of LABEL_ELEMENTS) if (!order.includes(e.key)) order.push(e.key);
  label.order = order;
  const rr = raw?.receipt || {};
  const receipt = { ...DEFAULT_RECEIPT_DESIGN, ...rr };
  // Eski (bitta) reklama/aksiya — ro'yxatning birinchi elementiga aylanadi,
  // hech narsa yo'qolmaydi.
  let ads = normList(rr.ads, 'ad');
  if (ads.length === 0 && (String(rr.adText || '').trim() || rr.adImage)) {
    ads = [{ ...newAd('ad'), id: 'ad_old', name: 'Reklama 1', text: rr.adText || '', image: rr.adImage || null, imageWidth: Number(rr.adImageWidth) || 50 }];
  }
  let promos = normList(rr.promos, 'promo');
  if (promos.length === 0 && String(rr.promoText || '').trim()) {
    promos = [{ ...newAd('promo'), id: 'promo_old', name: 'Aksiya 1', text: rr.promoText }];
  }
  receipt.sizes = { ...DEFAULT_RECEIPT_DESIGN.sizes, ...(rr.sizes || {}) };
  receipt.qrLinks = [0, 1].map((i) => ({ ...DEFAULT_RECEIPT_DESIGN.qrLinks[i], ...((Array.isArray(rr.qrLinks) && rr.qrLinks[i]) || {}) }));
  receipt.ads = ads;
  receipt.promos = promos;
  delete receipt.adText;
  delete receipt.adImage;
  delete receipt.adImageWidth;
  delete receipt.promoText;
  // (2026-12-12) Qulf holati: serverdan kelmasa — oldingi ma'lum holat saqlanadi
  // (masalan Sozlamalardagi sinov chop etish faqat label/receipt beradi).
  const license = raw?.license || cache?.license || null;
  return { label, receipt, counts: raw?.counts || {}, license };
}

// Sinxron — hozir xotirada bor dizayn (hali yuklanmagan bo'lsa — standart).
export function getPrintDesign() {
  if (cache) return cache;
  try {
    const saved = JSON.parse(localStorage.getItem(branchKey('posway_print_design')) || 'null');
    if (saved) return merge(saved);
  } catch {
    // localStorage ishlamasa — standart dizayn
  }
  return merge(null);
}

export function setPrintDesignCache(raw) {
  cache = merge(raw);
  try {
    localStorage.setItem(branchKey('posway_print_design'), JSON.stringify(cache));
  } catch {
    // joy yetmasa ham chop etish ishlayveradi
  }
  return cache;
}

// Serverdan bir marta yuklaydi (chop etishdan oldin kutiladi, lekin
// internet bo'lmasa — oxirgi saqlangan yoki standart dizayn bilan davom etadi).
export async function ensurePrintDesign() {
  if (cache) { await loadTil(cache.receipt?.til); return cache; }
  if (!loadPromise) {
    loadPromise = api
      .getPrintDesign()
      .then(async (raw) => { const d = setPrintDesignCache(raw); await loadTil(d.receipt.til); return d; })
      .catch(() => {
        loadPromise = null;
        const d = getPrintDesign();
        return loadTil(d.receipt?.til).then(() => d);
      });
  }
  return loadPromise;
}

// Chek chiqqanda qaysi reklama/aksiya chiqqanini serverga yozib qo'yamiz
// (hisoblagich — "N ta chekda chiqdi"). Xato bo'lsa ham chop etish to'xtamaydi.
export function reportAdShown(adId, promoId) {
  if (!adId && !promoId) return;
  api.reportAdShown({ ad_id: adId || null, promo_id: promoId || null }).catch(() => {});
}
