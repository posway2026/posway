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
  { key: 'barcode', label: 'Shtrix-kod' },
];

export const DEFAULT_LABEL_DESIGN = {
  order: ['name', 'price', 'barcode'],
  nameSize: 8, // pt
  priceSize: 11, // pt
  barcodeHeight: 24, // shtrix chiziqlari balandligi
  showBarcodeText: true, // shtrix-kod ostidagi raqamlar
  barcodeTextSize: 10,
  showCostCode: true, // yashirin tannarx kodi
  costCodeSize: 5.5, // pt
  costCodePos: 'bottom-right', // bottom-right | bottom-left | top-right | top-left
};

export const DEFAULT_RECEIPT_DESIGN = {
  shopName: '',
  logo: null, // data:image/... (oq-qora, oddiy logo yaxshi chiqadi)
  logoWidth: 40, // mm
  headerText: '', // manzil, telefon va h.k. (bir necha qator)
  promoText: '', // aksiya haqida — ramkada, qalin
  footerText: 'Xaridingiz uchun rahmat!',
  adText: '', // reklama (hamkor firmalar)
  adImage: null,
  adImageWidth: 50, // mm — reklama rasmi eni
  fontScale: 100, // % — hamma yozuvlar
  showSeller: true,
  showCustomer: true,
};

let cache = null;
let loadPromise = null;

function merge(raw) {
  const label = { ...DEFAULT_LABEL_DESIGN, ...(raw?.label || {}) };
  const order = Array.isArray(label.order) ? label.order.filter((k) => LABEL_ELEMENTS.some((e) => e.key === k)) : [];
  for (const e of LABEL_ELEMENTS) if (!order.includes(e.key)) order.push(e.key);
  label.order = order;
  const receipt = { ...DEFAULT_RECEIPT_DESIGN, ...(raw?.receipt || {}) };
  return { label, receipt };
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
