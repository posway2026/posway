import { nextId } from '../db/store.js';
import { getStock, locationName, removeStockClamped, addStock } from './locations.js';
import { scheduleLowStockCheck } from './lowStock.js';

// ---------------------------------------------------------------------
// (31/32/42) UMUMIY HARAKATLAR JURNALI
//
// Bu — mahsulot miqdoriga ta'sir qiluvchi (yoki tarixiy ahamiyatga ega)
// HAR BIR voqeani (kirim, sotuv, qaytarish, hisobdan chiqarish, tuzatish)
// bitta umumiy joyda, DOIMIY va O'ZGARMAS holda yozib boradigan jurnal.
//
// Muhim: sotuv yoki kirim yozuvi keyinchalik o'chirilsa/tahrirlansa ham
// (masalan sotuv qaytarilganda sale/sale_items butunlay o'chiriladi),
// shu yerdagi yozuv O'ZGARMAY qoladi — shuning uchun (32) umumiy tarix va
// (42) mahsulot tarixi har doim to'liq va ishonchli bo'ladi, "voqea sodir
// bo'lgan edi" degan izni hech qachon yo'qotmaydi.
//
// Chaqiruvchi funksiya bu yordamchini FAQAT product.quantity allaqachon
// yangilangandan KEYIN chaqirishi kerak — chunki balance_after aynan shu
// mahsulotning JORIY (yangilangan) qoldig'idan olinadi.
// ---------------------------------------------------------------------

export function logStockMovement(data, {
  product_id,
  product_name = null,
  type, // 'kirim' | 'sotuv' | 'qaytarish' | 'hisobdan_chiqarish' | 'tuzatish' | 'kirim_bekor' | 'kochirish' | 'razbor'
  // Joylar (do'kon/ombor): harakat AYNAN qaysi joyda sodir bo'lganini
  // bildiradi. null — joyga bog'liq bo'lmagan yozuv (masalan miqdori 0
  // bo'lgan hisobdan chiqarish izi).
  location_id = null,
  quantity_delta = 0,
  unit_cost = null,
  unit_price = null,
  payment_type = null,
  supplier_name = null,
  customer_name = null,
  source_type = null, // 'supplier_debt' | 'kirim_document' | 'sale' | 'stock_writeoff' | 'manual' | 'product_delete' | 'transfer'
  source_id = null,
  performed_by = "Noma'lum",
  note = '',
  created_at = null,
} = {}) {
  if (!Array.isArray(data.stock_movements)) data.stock_movements = [];
  const product = (data.products || []).find((p) => p.id == product_id);
  const id = nextId(data, 'stock_movements');
  const entry = {
    id,
    product_id: product_id ?? null,
    product_name: product_name || product?.name || null,
    type,
    quantity_delta: Number(quantity_delta) || 0,
    balance_after: product ? Number(product.quantity) || 0 : null,
    location_id: location_id ?? null,
    location_name: location_id != null ? locationName(data, location_id) : null,
    location_balance_after: product && location_id != null ? getStock(product, location_id) : null,
    unit_cost: unit_cost !== null && unit_cost !== undefined ? Number(unit_cost) || 0 : null,
    unit_price: unit_price !== null && unit_price !== undefined ? Number(unit_price) || 0 : null,
    payment_type: payment_type || null,
    supplier_name: supplier_name || null,
    customer_name: customer_name || null,
    source_type: source_type || null,
    source_id: source_id ?? null,
    performed_by: performed_by || "Noma'lum",
    note: note || '',
    created_at: created_at || new Date().toISOString(),
  };
  data.stock_movements.push(entry);
  // Kam qolgan mahsulot bo'lsa — zakas guruhiga xabar (amal tugagach,
  // alohida tekshiriladi; bu yerda hech narsa o'zgartirilmaydi).
  scheduleLowStockCheck();
  return entry;
}

// Joylar: qoldiqni KAMAYTIRISH (kirim bekor / kirim miqdori kamaytirildi /
// kirim bekor qilib mahsulot o'chirildi) — avval `preferredLocationId`
// (kirim tushgan joy) dan, yetmasa boshqa joylardan oladi, manfiyga
// tushirmaydi va qaysi joydan qancha olingan bo'lsa, HAR BIRINI alohida
// harakat sifatida yozadi (shunda har bir joyning tarixi to'liq va aniq
// bo'ladi). Hech narsa olinmagan bo'lsa ham (qoldiq allaqachon 0) — iz
// qolishi uchun 0 miqdorli bitta yozuv qoldiriladi.
// `take` — qaysi partiyadan olinishi (masalan bekor qilinayotgan kirimniki).
export function removeStockAndLog(data, product, preferredLocationId, qty, logFields, take = {}) {
  const portions = removeStockClamped(product, preferredLocationId, qty, take);
  if (portions.length === 0) {
    logStockMovement(data, { ...logFields, product_id: product.id, location_id: preferredLocationId, quantity_delta: 0 });
    return portions;
  }
  // Har bir bo'lakni KETMA-KET qo'llab, har biridan keyin yozamiz — shunda
  // har bir yozuvdagi balance_after o'sha paytdagi haqiqiy qoldiqni
  // ko'rsatadi (umumiy hisobot shu ketma-ketlikni solishtiradi).
  for (const portion of portions) addStock(product, portion.location_id, portion.quantity, { move: true });
  for (const portion of portions) {
    addStock(product, portion.location_id, -portion.quantity, { move: true });
    logStockMovement(data, {
      ...logFields,
      unit_cost: portions.unit_cost ?? logFields.unit_cost,
      product_id: product.id,
      location_id: portion.location_id,
      quantity_delta: -portion.quantity,
    });
  }
  return portions;
}
