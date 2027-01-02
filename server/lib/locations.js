// ---------------------------------------------------------------------
// JOYLAR (DO'KON / OMBOR) BO'YICHA QOLDIQ
//
// Har bir mahsulotda `stock` obyekti bor: { [location_id]: miqdor }.
// `product.quantity` esa HAR DOIM barcha joylardagi miqdorlar YIG'INDISI
// bo'lib qoladi — shuning uchun hisobotlar, Bosh sahifa, umumiy PDF va
// boshqa barcha "jami qoldiq"ni o'qiydigan joylar o'zgarishsiz, to'g'ri
// ishlayveradi. Qoldiqni o'zgartiruvchi har bir amal (kirim, sotuv,
// qaytarish, ko'chirish, tuzatish, kirim bekor) shu fayldagi yordamchilar
// orqali AYNAN QAYSI JOYDA o'zgarganini yozadi.
//
// Joylar ro'yxati `data.locations` da saqlanadi — yangi do'kon yoki ombor
// qo'shish kodni o'zgartirmasdan, faqat ro'yxatga yangi yozuv qo'shish
// orqali bo'ladi.
// ---------------------------------------------------------------------

export const DEFAULT_LOCATIONS = [
  { id: 1, name: "Do'kon", type: 'dokon', is_archived: false },
  { id: 2, name: 'Ombor', type: 'ombor', is_archived: false },
];

import { piecesUnit, putLayers, syncLayers, takeLayers } from './costLayers.js';

const EPS = 1e-6;

// Kasr miqdorlar (litr, kg) qo'shilib-ayirilganda 0.30000000000000004
// kabi suzuvchi nuqta "chiqindilari" to'planib qolmasligi uchun.
// Dona mahsulot butun son bo'ladi (litr, metr, kg emas).
export const wrongDona = (unit, q) => (unit || 'dona') === 'dona' && Math.abs(Number(q) - Math.round(Number(q))) > 1e-6;

export function roundQty(n) {
  return Math.round((Number(n) || 0) * 1e6) / 1e6;
}

export function activeLocations(data) {
  return (data.locations || []).filter((l) => !l.is_archived);
}

export function findLocation(data, id) {
  return (data.locations || []).find((l) => Number(l.id) === Number(id)) || null;
}

// Kassa (Sotuv) qaysi joydan sotadi — birinchi faol "do'kon" turidagi joy.
export function saleLocationId(data) {
  const locs = activeLocations(data);
  const shop = locs.find((l) => l.type === 'dokon') || locs[0] || (data.locations || [])[0];
  return shop ? Number(shop.id) : 1;
}

// So'rovda kelgan location_id ni tekshiradi: faol joy bo'lsa — o'sha,
// berilmagan bo'lsa (eski, yangilanmagan sahifa) — kassa joyi.
// Noto'g'ri/arxivlangan joy berilsa null qaytaradi (chaqiruvchi 400 beradi).
export function resolveLocationId(data, id) {
  if (id === undefined || id === null || id === '') return saleLocationId(data);
  const loc = findLocation(data, id);
  if (!loc || loc.is_archived) return null;
  return Number(loc.id);
}

// Joylar: kirim yozuvi qaysi joyga tushgan edi. Joylardan oldingi eski
// yozuvlar — do'konga (migratsiyada butun qoldiq do'konga yozilgani uchun).
export function kirimLocationId(data, entry) {
  const loc = entry?.location_id != null ? findLocation(data, entry.location_id) : null;
  return loc ? Number(loc.id) : saleLocationId(data);
}

export function locationName(data, id) {
  return findLocation(data, id)?.name || `Joy #${id}`;
}

export function getStock(product, locationId) {
  return roundQty(product?.stock?.[String(locationId)] || 0);
}

export function syncTotal(product) {
  if (!product.stock || typeof product.stock !== 'object') product.stock = {};
  let total = 0;
  for (const key of Object.keys(product.stock)) {
    product.stock[key] = roundQty(product.stock[key]);
    // (2026-12-22) Dona mol butun son: yig'ilgan mayda qoldiq (13.999999) tekislanadi.
    const whole = Math.round(product.stock[key]);
    if ((product.unit || 'dona') === 'dona' && Math.abs(product.stock[key] - whole) < 1e-4) product.stock[key] = whole;
    total += product.stock[key];
  }
  product.quantity = roundQty(total);
  return product.quantity;
}

// Partiya tannarxi (costLayers.js): chiqqanda olingan bo'laklar qaytadi.
//   opts.layers — kirayotgan bo'laklar (qaytgan mol o'z partiyasiga);
//   opts.cost / usd / ref — yangi partiya (kirim); berilmasa hozirgi tannarx;
//   opts.take — qaysi partiyadan olinishi (takeLayers opsiyalari);
//   opts.move — joylararo ko'chirish: partiyaga tegilmaydi.
export function addStock(product, locationId, qty, opts = {}) {
  if (!product.stock || typeof product.stock !== 'object') product.stock = {};
  if (!Array.isArray(product.cost_layers)) syncLayers(product);
  const key = String(locationId);
  const n = roundQty(qty);
  product.stock[key] = roundQty((Number(product.stock[key]) || 0) + n);
  syncTotal(product);
  if (opts.move || n === 0) return [];
  let out = [];
  if (n < 0) out = takeLayers(product, -n, opts.take);
  else {
    putLayers(product, opts.layers || [{
      q: n, c: Number(opts.cost ?? product.costPrice ?? product.purchase_price) || 0, at: opts.at || new Date().toISOString(),
      ...(opts.ref != null ? { ref: opts.ref } : {}), ...(Number(opts.usd) > 0 ? { usd: Number(opts.usd) } : {}),
    }]);
  }
  syncLayers(product);
  return out;
}

// Kirim bekor qilinganda / kamaytirilganda: avval kirim tushgan joydan
// olinadi; u yerda yetmasa (masalan mol allaqachon do'konga ko'chirilgan
// bo'lsa) — qolgani boshqa joylardan. Hech qachon manfiyga tushmaydi
// (avvalgi `Math.max(0, ...)` xatti-harakati bilan bir xil). Qaysi joydan
// qancha olinganini qaytaradi — har biri harakatlar jurnaliga alohida yoziladi.
export function removeStockClamped(product, preferredLocationId, qty, take = {}) {
  if (!product.stock || typeof product.stock !== 'object') product.stock = {};
  if (!Array.isArray(product.cost_layers)) syncLayers(product);
  let remaining = roundQty(qty);
  const portions = [];
  const order = [String(preferredLocationId), ...Object.keys(product.stock)
    .filter((k) => k !== String(preferredLocationId))
    .sort((a, b) => (Number(product.stock[b]) || 0) - (Number(product.stock[a]) || 0))];
  for (const key of order) {
    if (remaining <= EPS) break;
    const have = roundQty(product.stock[key] || 0);
    if (have <= EPS) continue;
    const got = Math.min(have, remaining);
    product.stock[key] = roundQty(have - got);
    remaining = roundQty(remaining - got);
    portions.push({ location_id: Number(key), quantity: got });
  }
  syncTotal(product);
  const total = roundQty(portions.reduce((s, x) => s + x.quantity, 0));
  // Haqiqatda qaysi tannarxdagi mol chiqqani — jurnal uchun.
  if (total > 0) { portions.pieces = takeLayers(product, total, take); portions.unit_cost = piecesUnit(portions.pieces); }
  syncLayers(product);
  return portions;
}

// Bir martalik migratsiya + xavfsizlik to'ri. `product.stock` yo'q bo'lsa
// (joylar qo'shilishidan oldingi mahsulot) — butun qoldiq kassa joyiga
// (do'konga) yoziladi. `stock` yig'indisi `quantity` bilan mos kelmasa
// (masalan yangilanmagan eski sahifa faqat `quantity` ni o'zgartirgan
// bo'lsa) — farq do'kon qoldig'iga qo'shiladi, shunda jami qoldiq hech
// qachon o'zgarib ketmaydi.
export function reconcileProductStock(data, product) {
  const shopKey = String(saleLocationId(data));
  const qty = roundQty(product.quantity);
  if (!product.stock || typeof product.stock !== 'object') {
    product.stock = { [shopKey]: qty };
    product.quantity = qty;
    return;
  }
  let sum = 0;
  for (const key of Object.keys(product.stock)) sum += Number(product.stock[key]) || 0;
  const diff = roundQty(qty - sum);
  if (diff > EPS) {
    product.stock[shopKey] = roundQty((Number(product.stock[shopKey]) || 0) + diff);
    syncTotal(product);
  } else if (diff < -EPS) {
    removeStockClamped(product, shopKey, -diff);
  } else {
    syncTotal(product);
  }
}

export function ensureLocations(data) {
  if (!Array.isArray(data.locations) || data.locations.length === 0) {
    data.locations = DEFAULT_LOCATIONS.map((l) => ({ ...l, created_at: new Date().toISOString() }));
    data.seq = data.seq || {};
    data.seq.locations = Math.max(Number(data.seq.locations) || 0, DEFAULT_LOCATIONS.length);
  }
  if (!Array.isArray(data.stock_transfers)) data.stock_transfers = [];
  for (const p of data.products || []) {
    reconcileProductStock(data, p);
    syncLayers(p);
  }
}

// (2026-12-07) Kafolat (kun): mahsulotda saqlanadi, belgilanmagan bo'lsa 1 kun.
export function cleanWarranty(value, fallback = 1) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 3650) : fallback;
}
