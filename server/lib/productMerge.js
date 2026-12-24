// ---------------------------------------------------------------------
// (2026-12-08) O'XSHASH MAHSULOTLAR va "BITTASIGA QO'SHISH".
//
// Adashib bitta tovar ikki marta (ikki nom bilan) kiritilgan bo'lsa —
// ularni topish va bittasiga qo'shish. Hisob-kitob buzilmasligi uchun:
//  - PUL hech qayerda o'zgarmaydi (kassa, ta'minotchi qarzi, sotuvlar).
//  - Qoldiq har bir JOY (do'kon/ombor) bo'yicha qo'shiladi; harakatlar
//    jurnaliga ikkala mahsulot uchun ham "birlashtirish" yozuvi tushadi
//    (ikkinchisida −N, asosiysida +N) — umumiy hisobot tekshiruvlari mos
//    qolaveradi.
//  - Tannarx — O'RTACHA OLINMAYDI (foydalanuvchi bilan kelishilgan):
//    tannarxlar bir xil bo'lsa o'zgarmaydi; har xil bo'lsa egasi o'zi
//    tanlaydi — chapdagi/o'ngdagi (oldin kelgan yoki keyin kelgan yuk).
//    Tanlov ombor qiymatini qanchaga o'zgartirishi oldindan ko'rsatiladi.
//  - Eski sotuvlar, kirimlar o'z joyida qoladi (tarixi ikkinchi mahsulot
//    nomi bilan ko'rinadi). Ikkinchi mahsulot o'chirilgan + "qo'shilgan"
//    deb belgilanadi. Undan keyin eski chekni qaytarish yoki eski kirimni
//    bekor qilish — avtomatik ASOSIY mahsulot qoldig'iga ta'sir qiladi.
//  - Ikkinchisining shtrix-kodi asosiysiga qo'shimcha kod bo'lib o'tadi —
//    eski etiketka skanerlansa ham topiladi.
// Komplekt/razborka, ikki rejimli va o'lchov birligi har xil mahsulotlar
// qo'shilmaydi (xato chiqmasligi uchun).
// ---------------------------------------------------------------------

import { cleanOemCodes } from './oem.js';
import { addStock, getStock, activeLocations, roundQty } from './locations.js';
import { logStockMovement } from './stockMovements.js';
import { layersValue, piecesUnit } from './costLayers.js';

const num = (v) => Number(v || 0) || 0;

// Qo'shilgan (merged) mahsulot bo'lsa — uning o'rniga asosiy mahsulot.
export function liveProduct(data, productId) {
  let p = (data.products || []).find((x) => x.id == productId);
  let guard = 0;
  while (p && p.merged_into != null && guard++ < 10) {
    const next = (data.products || []).find((x) => x.id == p.merged_into);
    if (!next) break;
    p = next;
  }
  return p || null;
}

// ---------- O'xshashlikni aniqlash ----------
function normName(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[ʻʼ'`‘’]/g, '')
    .replace(/h/g, 'x')
    .replace(/[^a-zа-яё0-9]+/gi, ' ')
    .trim();
}

function tokens(s) {
  return normName(s).split(' ').filter((t) => t.length >= 2 || /\d/.test(t));
}

function lev(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 99;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

// Ikki so'z "bir xil" (kichik xato bilan): korzinka ≈ karzinka.
function tokenMatch(a, b) {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4) return lev(a, b) <= (Math.max(a.length, b.length) >= 7 ? 2 : 1);
  return false;
}

function nameScore(a, b) {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  let matched = 0;
  const used = new Set();
  for (const x of ta) {
    const j = tb.findIndex((y, i) => !used.has(i) && tokenMatch(x, y));
    if (j >= 0) { used.add(j); matched++; }
  }
  // Qisqa nomdagi so'zlarning qanchasi uzunida bor (tartib muhim emas).
  return matched / Math.min(ta.length, tb.length);
}

function pairKey(a, b) {
  return [Number(a), Number(b)].sort((x, y) => x - y).join('-');
}

function mergeBlocker(a, b) {
  if (!a || !b || a.id === b.id) return "Mahsulot topilmadi";
  if (a.is_deleted || b.is_deleted) return "O'chirilgan mahsulotni qo'shib bo'lmaydi";
  if ((a.unit || 'dona') !== (b.unit || 'dona')) return `O'lchov birligi har xil (${a.unit || 'dona'} / ${b.unit || 'dona'}) — qo'shib bo'lmaydi`;
  if (!!a.dual_mode !== !!b.dual_mode) return "Biri ikki rejimli, biri oddiy — qo'shib bo'lmaydi";
  const kit = (p) => (Array.isArray(p.kit_parts) && p.kit_parts.length > 0) || p.kit_parent_id != null;
  if (a.is_combo || b.is_combo) return "Komboni boshqa mahsulotga qo'shib bo'lmaydi";
  if (kit(a) || kit(b)) return "Komplekt (razborka) mahsulotlarini qo'shib bo'lmaydi — avval komplektdan ajrating";
  return null;
}

export function findSimilarProducts(data) {
  const dismissed = new Set(((data.meta && data.meta.product_pairs_dismissed) || []).map(String));
  const list = (data.products || []).filter((p) => !p.is_deleted);
  const pairs = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      const key = pairKey(a.id, b.id);
      if (dismissed.has(key)) continue;
      const score = nameScore(a.name, b.name);
      const sameBarcode = a.barcode && b.barcode && String(a.barcode).trim() === String(b.barcode).trim();
      if (score < 0.99 && !sameBarcode) continue;
      const sameCost = Math.abs(num(a.costPrice ?? a.purchase_price) - num(b.costPrice ?? b.purchase_price)) < 1;
      const samePrice = Math.abs(num(a.sale_price) - num(b.sale_price)) < 1;
      pairs.push({
        key,
        same_cost: sameCost,
        same_price: samePrice,
        same_brand: String(a.brand || '').trim().toLowerCase() === String(b.brand || '').trim().toLowerCase(),
        blocker: mergeBlocker(a, b),
        products: [a, b].map((p) => ({
          id: p.id, name: p.name, brand: p.brand || '', part_type: p.part_type || '', unit: p.unit || 'dona',
          cost: num(p.costPrice ?? p.purchase_price), sale_price: num(p.sale_price), quantity: num(p.quantity),
          stock: activeLocations(data).map((l) => ({ id: l.id, name: l.name, qty: getStock(p, l.id) })),
          barcode: p.barcode || '', sold_count: num(p.sold_count), created_at: p.created_at || null,
        })),
      });
    }
  }
  // Avval narxi ham bir xillari (ehtimol aynan bitta tovar).
  return pairs.sort((x, y) => (y.same_cost + y.same_price) - (x.same_cost + x.same_price));
}

export function dismissPair(data, aId, bId) {
  if (!data.meta) data.meta = {};
  if (!Array.isArray(data.meta.product_pairs_dismissed)) data.meta.product_pairs_dismissed = [];
  const key = pairKey(aId, bId);
  if (!data.meta.product_pairs_dismissed.includes(key)) data.meta.product_pairs_dismissed.push(key);
}

// Hisob-kitobni OLDINDAN ko'rsatish (hech narsa o'zgarmaydi).
export function planMerge(data, keepId, mergeId, { salePriceFrom = 'keep', costFrom = null } = {}) {
  const keep = (data.products || []).find((p) => p.id == keepId);
  const other = (data.products || []).find((p) => p.id == mergeId);
  const blocker = mergeBlocker(keep, other);
  if (blocker) return { error: blocker };
  const cK = num(keep.costPrice ?? keep.purchase_price);
  const cO = num(other.costPrice ?? other.purchase_price);
  const sameCost = Math.abs(cK - cO) < 1;
  // (2026-12-23) Har partiya o'z tannarxida qoladi. «Oxirgi tannarx» (etiketka
  // va narx uchun) — keyinroq kelgan yuknikidan, xohlasa tanlaydi.
  if (!sameCost && costFrom !== 'keep' && costFrom !== 'other') {
    costFrom = String(lastKirimAt(data, other.id) || '') > String(lastKirimAt(data, keep.id) || '') ? 'other' : 'keep';
  }
  const newCost = sameCost ? cK : costFrom === 'other' ? cO : cK;
  return { plan: { ...basePlan(data, keep, other, salePriceFrom, newCost), cost_from: sameCost ? 'same' : costFrom } };
}

// Oxirgi kirim sanasi — qaysi yuk oldin, qaysi keyin kelganini ko'rsatish uchun.
function lastKirimAt(data, productId) {
  let last = null;
  for (const m of data.stock_movements || []) {
    if (m.product_id == productId && m.type === 'kirim' && (!last || m.created_at > last)) last = m.created_at;
  }
  return last;
}

function basePlan(data, keep, other, salePriceFrom, newCost) {
  const qK = num(keep.quantity);
  const qO = num(other.quantity);
  const cK = num(keep.costPrice ?? keep.purchase_price);
  const cO = num(other.costPrice ?? other.purchase_price);
  const totalQty = roundQty(qK + qO);
  const valueBefore = layersValue(keep) + layersValue(other);
  const newSale = salePriceFrom === 'other' ? num(other.sale_price) : num(keep.sale_price);
  const byLocation = activeLocations(data).map((l) => ({
    id: l.id, name: l.name, keep: getStock(keep, l.id), other: getStock(other, l.id), total: roundQty(getStock(keep, l.id) + getStock(other, l.id)),
  }));
  return {
    same_cost: Math.abs(cK - cO) < 1,
    keep_last_kirim_at: lastKirimAt(data, keep.id),
    other_last_kirim_at: lastKirimAt(data, other.id),
    ...{
      keep: { id: keep.id, name: keep.name, quantity: qK, cost: cK, sale_price: num(keep.sale_price) },
      other: { id: other.id, name: other.name, quantity: qO, cost: cO, sale_price: num(other.sale_price) },
      total_quantity: totalQty,
      new_cost: newCost,
      new_sale_price: newSale,
      stock_value_before: Math.round(valueBefore),
      stock_value_after: Math.round(valueBefore),
      by_location: byLocation,
    },
  };
}

export function applyMerge(data, keepId, mergeId, { salePriceFrom = 'keep', costFrom = null, by = "Noma'lum" } = {}) {
  const { plan, error, needCostChoice } = planMerge(data, keepId, mergeId, { salePriceFrom, costFrom });
  if (error) return { error };
  if (needCostChoice) return { error: "Tannarxlar har xil — qaysi tannarx qolishini tanlang" };
  const keep = data.products.find((p) => p.id == keepId);
  const other = data.products.find((p) => p.id == mergeId);
  const now = new Date().toISOString();
  const note = `«${other.name}» → «${keep.name}» ga qo'shildi (bitta mahsulot ikki marta kiritilgan edi)`;

  // 1) Qoldiq — har bir joy bo'yicha, ikkala tomonda ham jurnalga yoziladi.
  for (const loc of plan.by_location) {
    if (loc.other > 0) {
      const pieces = addStock(other, loc.id, -loc.other);
      logStockMovement(data, {
        product_id: other.id, product_name: other.name, type: 'birlashtirish', location_id: loc.id,
        quantity_delta: -loc.other, unit_cost: piecesUnit(pieces, plan.other.cost), source_type: 'product_merge', source_id: keep.id,
        performed_by: by, note, created_at: now,
      });
      addStock(keep, loc.id, loc.other, { layers: pieces });
      logStockMovement(data, {
        product_id: keep.id, product_name: keep.name, type: 'birlashtirish', location_id: loc.id,
        quantity_delta: loc.other, unit_cost: piecesUnit(pieces, plan.other.cost), source_type: 'product_merge', source_id: other.id,
        performed_by: by, note, created_at: now,
      });
    }
  }

  // 2) Narxlar va hisoblagichlar.
  keep.costPrice = plan.new_cost;
  keep.purchase_price = plan.new_cost;
  if (plan.cost_from === 'other' && other.cost_currency === 'USD') {
    keep.cost_currency = 'USD';
    keep.cost_usd = other.cost_usd;
  } else if (plan.cost_from === 'other' && keep.cost_currency === 'USD') {
    // Ikkinchisining (so'mdagi) tannarxi tanlandi — dollar bog'lanishi olib tashlanadi.
    keep.cost_currency = 'UZS';
    keep.cost_usd = null;
  }
  keep.sale_price = plan.new_sale_price;
  keep.sold_count = num(keep.sold_count) + num(other.sold_count);
  keep.sales_count = num(keep.sales_count) + num(other.sales_count);
  if (other.last_sold_at && (!keep.last_sold_at || other.last_sold_at > keep.last_sold_at)) keep.last_sold_at = other.last_sold_at;
  const alt = new Set([...(keep.alt_barcodes || []), ...(other.alt_barcodes || [])]);
  if (other.barcode) alt.add(String(other.barcode).trim());
  alt.delete(String(keep.barcode || '').trim());
  keep.alt_barcodes = [...alt].filter(Boolean);
  if (!Array.isArray(keep.merged_from)) keep.merged_from = [];
  keep.merged_from.push({ id: other.id, name: other.name, at: now, by, plan });

  const oem = cleanOemCodes([...(keep.oem_codes || []), ...(other.oem_codes || [])]);
  if (oem.length) keep.oem_codes = oem;
  if (!keep.photos?.length && other.photos?.length) keep.photos = [...other.photos];
  if (!keep.web_text && other.web_text) keep.web_text = other.web_text;
  if (!keep.web_category && other.web_category) keep.web_category = other.web_category;

  // Kombo ichida ikkinchisi bo'lsa — o'rniga asosiysi turadi.
  for (const c of data.products) {
    if (!c.is_combo || !(c.combo_parts || []).some((kp) => Number(kp.product_id) === Number(other.id))) continue;
    const m = new Map();
    for (const kp of c.combo_parts) {
      const id = Number(kp.product_id) === Number(other.id) ? Number(keep.id) : Number(kp.product_id);
      m.set(id, (m.get(id) || 0) + num(kp.qty_per));
    }
    c.combo_parts = [...m].map(([product_id, qty_per]) => ({ product_id, qty_per }));
  }

  // 3) Ikkinchisi — o'chirilgan va "qo'shilgan" deb belgilanadi.
  other.is_deleted = true;
  other.deleted_at = now;
  other.merged_into = keep.id;
  other.merged_at = now;
  other.merged_by = by;

  if (!data.meta) data.meta = {};
  if (!Array.isArray(data.meta.product_merges)) data.meta.product_merges = [];
  data.meta.product_merges.push({ keep_id: keep.id, merged_id: other.id, at: now, by, plan });
  return { ok: true, plan };
}
