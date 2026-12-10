// ---------------------------------------------------------------------
// CHOP ETISH DIZAYNI (2026-12-09) — Sozlamalar → "Etiketka dizayni" va
// "Chek dizayni". Server'da saqlanadi (hamma kompyuterda bir xil), bu
// yerda esa bir marta yuklanib, xotirada turadi — chop etish sekinlashmaydi.
//
// Etiketka O'LCHAMI o'zgarmaydi (40×30) — faqat ichidagi narsalarning
// tartibi (tepadan pastga), kattaligi va yashirin kod joyi.
// ---------------------------------------------------------------------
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
  return { label, receipt, counts: raw?.counts || {} };
}

// Sinxron — hozir xotirada bor dizayn (hali yuklanmagan bo'lsa — standart).
export function getPrintDesign() {
  if (cache) return cache;
  try {
    const saved = JSON.parse(localStorage.getItem('posway_print_design') || 'null');
    if (saved) return merge(saved);
  } catch {
    // localStorage ishlamasa — standart dizayn
  }
  return merge(null);
}

export function setPrintDesignCache(raw) {
  cache = merge(raw);
  try {
    localStorage.setItem('posway_print_design', JSON.stringify(cache));
  } catch {
    // joy yetmasa ham chop etish ishlayveradi
  }
  return cache;
}

// Serverdan bir marta yuklaydi (chop etishdan oldin kutiladi, lekin
// internet bo'lmasa — oxirgi saqlangan yoki standart dizayn bilan davom etadi).
export async function ensurePrintDesign() {
  if (cache) return cache;
  if (!loadPromise) {
    loadPromise = api
      .getPrintDesign()
      .then((raw) => setPrintDesignCache(raw))
      .catch(() => {
        loadPromise = null;
        return getPrintDesign();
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
