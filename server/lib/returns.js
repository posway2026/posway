import { nextId } from '../db/store.js';
import { logStockMovement } from './stockMovements.js';
import { addStock, findLocation, saleLocationId } from './locations.js';
import { liveProduct } from './productMerge.js';
import { releaseCombo } from './kits.js';
import { piecesQty, piecesUnit, piecesValue, tailPieces } from './costLayers.js';

// (2026-12-08) Qaytgan qator chekda qanday ko'rinadi: "1 dona × 700 000".
function lineDisplay(it, quantity) {
  const baseQty = Number(it.quantity) || 0;
  const dq = it.display_quantity != null ? Number(it.display_quantity) : baseQty;
  const factor = dq > 0 && baseQty > 0 ? baseQty / dq : 1;
  return {
    display_quantity: Math.round((quantity / factor) * 1000) / 1000,
    display_unit: it.display_unit || it.unit || 'dona',
    unit_price: it.display_unit_price != null ? Number(it.display_unit_price) : Number(it.unit_price) || 0,
    line_total: it.line_value ?? Math.round((Number(it.unit_price) || 0) * quantity),
  };
}

function round(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

// (29/39) MUHIM: bu funksiya HECH NARSANI o'zgartirmaydi (faqat o'qiydi) —
// qaytarilayotgan bandlarning umumiy summasini va tan narxini (mahsulotning
// HOZIRGI costPrice/purchase_price asosida) oldindan hisoblash uchun.
// `readData()` har doim JONLI (klonlanmagan) obyektni qaytargani sabab,
// moliyaviy tekshiruv (refund summasi to'g'rimi) HALI o'tkazilmasdan turib
// omborni o'zgartiradigan processReturnItems() ni chaqirib yuborish xato:
// agar keyin 400 xatolik bilan to'xtasak ham, o'sha mutatsiya (masalan
// qoldiqqa qaytarish) allaqachon amalga oshgan bo'lib qoladi va yozib
// qo'yilmasa ham keyingi so'rovda qayta ko'rinaveradi. Shuning uchun:
// avval shu funksiya orqali PUL hisob-kitobini tekshiramiz, faqat
// tasdiqlangandan keyin processReturnItems() chaqiriladi.
// Tan narx: sotuv paytida bandga qulflab qo'yilgan `unit_cost` bo'lsa —
// shu (mahsulotning keyingi narxi o'zgarsa ham tarixiy tan narx o'zgarmasin).
// Eski (bu maydonsiz) bandlar uchun — mahsulotning hozirgi narxi (eng yaqin
// taxmin, boshqa ma'lumot yo'q).
export function itemUnitCost(it, product) {
  if (it && it.unit_cost !== undefined && it.unit_cost !== null) return Number(it.unit_cost) || 0;
  return Number(product?.costPrice ?? product?.purchase_price ?? 0) || 0;
}

// `it.quantity` ta mol (qaytayotgan qism bo'lishi mumkin) qaysi partiyalardan
// sotilgan edi: oxirgi chiqqani birinchi qaytadi. Eski cheklarda — yo'q.
export function itemPieces(it) {
  const q = Number(it?.quantity || 0);
  return Array.isArray(it?.cost_layers) && piecesQty(it.cost_layers) >= q - 1e-3 ? tailPieces(it.cost_layers, q) : null;
}

export function computeItemsValue(data, saleItems) {
  let returnedSubtotal = 0;
  let returnedCost = 0;
  for (const it of saleItems) {
    const quantity = Number(it.quantity || 0);
    // Chekdagi kabi har qator alohida yaxlitlanadi (aks holda to'liq qaytganda 1 so'm qolardi).
    returnedSubtotal += it.line_value ?? Math.round(Number(it.unit_price || 0) * quantity);
    // (2026-12-08) Qo'shilgan (birlashtirilgan) mahsulot bo'lsa — asosiysi.
    const product = liveProduct(data, it.product_id);
    const hasLockedCost = it.unit_cost !== undefined && it.unit_cost !== null;
    if (product || hasLockedCost) {
      const pieces = itemPieces(it);
      returnedCost += pieces ? piecesValue(pieces) : itemUnitCost(it, product) * quantity;
    }
  }
  return { returnedSubtotal, returnedCost };
}

// Sotuvdan qaytarilayotgan bir yoki bir nechta bandni (mahsulotni) qayta
// ishlaydi: har birining holatiga qarab ('sellable' -> qoldiqqa,
// 'defective' -> hisobdan chiqarish) omborni to'g'irlaydi va harakatlar
// jurnaliga (stock_movements) yozadi. DIQQAT: bu funksiya OMBORNI
// O'ZGARTIRADI — shuning uchun faqat computeItemsValue() +
// computeReturnFinancials() orqali refund tekshiruvi MUVAFFAQIYATLI
// o'tgandan KEYIN chaqirilishi kerak (yuqoridagi izohga qarang).
export function processReturnItems(data, {
  saleItems,
  itemConditions = {},
  customerName,
  performedBy,
  saleId,
  now,
  restockNote,
  writeoffNote,
  writeoffReason,
}) {
  if (!Array.isArray(data.stock_writeoffs)) data.stock_writeoffs = [];
  let returnedSubtotal = 0;
  let returnedCost = 0;
  const writtenOff = [];
  const returnedSummary = [];
  let restockedCount = 0;
  let writtenOffCount = 0;
  // Joylar: qaytgan mol sotuv qaysi joydan bo'lgan bo'lsa O'SHA joyga
  // qaytadi; eski (joylardan oldingi) sotuvlar yoki o'chirilgan joy uchun —
  // do'konga (kassa joyi).
  const sale = (data.sales || []).find((s) => s.id == saleId);
  const saleLoc = sale?.location_id != null ? findLocation(data, sale.location_id) : null;
  const restockLocationId = saleLoc && !saleLoc.is_archived ? Number(saleLoc.id) : saleLocationId(data);

  for (const it of saleItems) {
    // (2026-12-08) Qo'shilgan mahsulotning eski cheki qaytarilsa — mol asosiy mahsulotga qaytadi.
    const product = liveProduct(data, it.product_id);
    const isDefective = itemConditions[it.id] === 'defective';
    const quantity = Number(it.quantity || 0);
    const lineTotal = Number(it.unit_price || 0) * quantity;
    returnedSubtotal += lineTotal;

    if (!product) {
      returnedSummary.push({ product_name: it.product_name, brand: it.brand ?? '', quantity, condition: isDefective ? 'defective' : 'sellable', ...lineDisplay(it, quantity) });
      continue;
    }

    const pieces = itemPieces(it);
    const unitCost = pieces ? piecesUnit(pieces, itemUnitCost(it, product)) : itemUnitCost(it, product);
    returnedCost += pieces ? piecesValue(pieces) : unitCost * quantity;

    product.sold_count = Math.max(0, Number(product.sold_count || 0) - quantity);
    product.sales_count = Math.max(0, Number(product.sales_count || 0) - quantity);

    if (!isDefective) {
      // Eski chek (partiyasiz) — o'sha paytdagi tannarxda, eng eski partiya bo'lib.
      addStock(product, restockLocationId, quantity, { layers: pieces || [{ q: quantity, c: unitCost, at: '' }] });
      restockedCount++;
      logStockMovement(data, {
        product_id: product.id,
        product_name: it.product_name || product.name,
        type: 'qaytarish',
        location_id: restockLocationId,
        quantity_delta: quantity,
        unit_cost: unitCost,
        unit_price: it.unit_price,
        customer_name: customerName,
        source_type: 'sale',
        source_id: saleId,
        performed_by: performedBy,
        note: restockNote,
      });
      if (product.is_combo) releaseCombo(data, product, restockLocationId, quantity, { performed_by: performedBy, source_id: saleId, unitCost, links: it.combo, pieces });
    } else {
      const writeoffId = nextId(data, 'stock_writeoffs');
      data.stock_writeoffs.push({
        id: writeoffId,
        sale_id: saleId,
        sale_item_id: it.id,
        product_id: product.id,
        product_name: it.product_name || product.name,
        quantity,
        unit_cost: unitCost,
        total_cost: unitCost * quantity,
        ...(pieces ? { cost_layers: pieces } : {}),
        reason: writeoffReason,
        created_at: now,
      });
      writtenOff.push({ product_name: it.product_name || product.name, quantity });
      writtenOffCount++;
      logStockMovement(data, {
        product_id: product.id,
        product_name: it.product_name || product.name,
        type: 'hisobdan_chiqarish',
        quantity_delta: 0,
        unit_cost: unitCost,
        customer_name: customerName,
        source_type: 'stock_writeoff',
        source_id: writeoffId,
        performed_by: performedBy,
        note: writeoffNote,
      });
    }
    returnedSummary.push({ product_name: it.product_name || product.name, brand: it.brand ?? product.brand ?? '', quantity, condition: isDefective ? 'defective' : 'sellable', ...lineDisplay(it, quantity) });
  }

  return { returnedSubtotal, returnedCost, writtenOff, returnedSummary, restockedCount, writtenOffCount };
}

// (39) Qaytarilgan qismning pul ta'sirini hisoblaydi. Chek darajasidagi
// chegirma qaytarilayotgan qismga MUTANOSIB RAVISHDA taqsimlanadi.
// Qaytarilgan summa AVVAL shu sotuvning joriy qarz qoldig'idan (debt_remaining)
// yechiladi — chunki bu pul hali umuman yig'ib olinmagan edi. Qolgan qismi
// esa ALLAQACHON naqd/karta orqali yig'ib olingan hisoblanadi va mijozga
// jismonan qaytarib berilishi kerak (remainderNeedingRefund).
export function computeReturnFinancials(sale, returnedSubtotal, returnedCost) {
  const subtotal = Number(sale.subtotal_amount || 0);
  const discount = Number(sale.discount_amount || 0);
  // (2026-12-08) Pul summalari butun so'mda.
  returnedSubtotal = Math.round(returnedSubtotal);
  const discountShare = subtotal > 0 ? Math.round((returnedSubtotal / subtotal) * discount) : 0;
  const returnedValue = Math.max(0, Math.round(returnedSubtotal - discountShare));
  // (Dastavka) To'lovi hali kutilayotgan summa — bu pul hali olinmagan,
  // shuning uchun qaytarilgan qiymat AVVAL shundan yechiladi (mijozga hech
  // narsa qaytarib berilmaydi).
  const pendingAmount = Number(sale.pending_amount || 0);
  const amountFromPending = Math.min(returnedValue, pendingAmount);
  const debtRemaining = Number(sale.debt_remaining ?? sale.debt_amount ?? 0);
  const amountFromDebt = Math.round(Math.min(returnedValue - amountFromPending, debtRemaining));
  const remainderNeedingRefund = Math.max(0, Math.round(returnedValue - amountFromPending - amountFromDebt));
  return { returnedSubtotal, discountShare, returnedValue, amountFromPending: Math.round(amountFromPending), amountFromDebt, remainderNeedingRefund, returnedCost: round(returnedCost) };
}

// Hisoblangan moliyaviy ta'sirni sotuvning o'zига qo'llaydi: summalarni
// kamaytiradi, qarzni yechadi va (agar mijozga pul qaytarilgan bo'lsa)
// to'langan summalardan ham mos ravishda ayiradi. `refund` — mijozga
// jismonan naqd/karta orqali qaytarib berilgan summa (foydalanuvchi
// tomonidan kiritilgan/tasdiqlangan).
export function applyReturnToSale(sale, financials, refund = { naqd: 0, karta: 0 }) {
  const { returnedSubtotal, discountShare, returnedValue, amountFromDebt, returnedCost, amountFromPending = 0 } = financials;
  if (amountFromPending > 0) sale.pending_amount = Math.max(0, round(Number(sale.pending_amount || 0) - amountFromPending));
  sale.subtotal_amount = Math.max(0, round(Number(sale.subtotal_amount || 0) - returnedSubtotal));
  sale.discount_amount = Math.max(0, round(Number(sale.discount_amount || 0) - discountShare));
  sale.total_amount = Math.max(0, round(Number(sale.total_amount || 0) - returnedValue));
  sale.cost_amount = Math.max(0, round(Number(sale.cost_amount || 0) - returnedCost));
  sale.margin = round(Number(sale.total_amount || 0) - Number(sale.cost_amount || 0));
  sale.debt_remaining = Math.max(0, round(Number(sale.debt_remaining ?? sale.debt_amount ?? 0) - amountFromDebt));
  sale.debt_amount = Math.max(0, round(Number(sale.debt_amount || 0) - amountFromDebt));

  const refundNaqd = Math.max(0, Number(refund.naqd) || 0);
  const refundKarta = Math.max(0, Number(refund.karta) || 0);
  sale.paid_naqd = Math.max(0, round(Number(sale.paid_naqd || 0) - refundNaqd));
  sale.paid_karta = Math.max(0, round(Number(sale.paid_karta || 0) - refundKarta));
  sale.paid_amount = Math.max(0, round(Number(sale.paid_amount || 0) - refundNaqd - refundKarta));

  return { refundNaqd, refundKarta };
}

// Qaytarishdan OLDIN sotuvning to'langan qismini eslab qolamiz ...
// (2026-12-22) Chek summasi qanday to'langani. Pul boshqa turda qaytarilgan bo'lsa
// (karta bilan to'lagan, naqd qaytarildi) yoki keyin to'langan qarzdan qaytarilgan
// bo'lsa, chekdagi naqd+karta+qarz qolgan summadan katta turadi (kassa hisobi
// shunga tayanadi). Bu yerda ortig'i chiqarib tashlanadi: yig'indi = chek summasi.
export function saleSplit(sale) {
  const n = (v) => Number(v || 0) || 0;
  const out = { naqd: n(sale.paid_naqd), karta: n(sale.paid_karta), qarz: n(sale.debt_amount) };
  let over = out.naqd + out.karta + out.qarz + n(sale.pending_amount) - n(sale.total_amount);
  const extra = over;
  const cut = (k, max) => {
    const x = Math.min(Math.max(0, over), Math.max(0, max));
    out[k] -= x;
    over -= x;
  };
  cut('qarz', out.qarz - n(sale.debt_remaining ?? sale.debt_amount));
  cut('karta', out.karta);
  cut('naqd', out.naqd);
  const refunded = (Array.isArray(sale.return_history) ? sale.return_history : []).reduce((s, h) => s + n(h.refund?.naqd) + n(h.refund?.karta), 0);
  return { ...out, extra, ok: Math.abs(extra) < 1 || (extra > 0 && extra <= refunded + 1) };
}

export function snapshotPaid(sale) {
  return { naqd: Number(sale.paid_naqd || 0), karta: Number(sale.paid_karta || 0) };
}

// ... va qaytarishdan KEYIN kirim tomonidan qancha ayrilganini hisoblaymiz:
// sotuv butunlay o'chirilgan bo'lsa — uning to'langan qismi to'liq ketgan;
// aks holda — paid_naqd/paid_karta qanchaga kamaygan bo'lsa shuncha. Bu
// qiymat lib/cashbook.js'da qaytarilgan pul IKKI MARTA ayirilmasligi uchun
// kerak.
export function computeInflowRemoved(before, sale, saleDeleted) {
  const afterNaqd = saleDeleted ? 0 : Number(sale.paid_naqd || 0);
  const afterKarta = saleDeleted ? 0 : Number(sale.paid_karta || 0);
  return {
    naqd: Math.max(0, round(before.naqd - afterNaqd)),
    karta: Math.max(0, round(before.karta - afterKarta)),
  };
}

// Qaytarishdan keyin sotuvning tan narxini qayta tiklaydi: bandlari qolmagan
// bo'lsa — nol; qolgan bandlarning hammasida qulflangan unit_cost bo'lsa —
// aniq yig'indi; aks holda (eski bandlar) avvalgi ayirish natijasi qoladi.
export function refreshSaleCost(data, sale) {
  const remaining = (data.sale_items || []).filter((i) => i.sale_id == sale.id);
  if (remaining.length === 0) {
    sale.cost_amount = 0;
  } else if (remaining.every((i) => i.unit_cost !== undefined && i.unit_cost !== null)) {
    sale.cost_amount = round(remaining.reduce((s, i) => { const x = itemPieces(i); return s + (x ? piecesValue(x) : (Number(i.unit_cost) || 0) * Number(i.quantity || 0)); }, 0));
  }
  sale.margin = round(Number(sale.total_amount || 0) - Number(sale.cost_amount || 0));
}

// (39) Mijozga jismonan qaytarib berilgan pulni alohida, aniq Kassa
// harakati sifatida qayd etadi (naqd va karta uchun alohida-alohida, agar
// ikkalasi ham bo'lsa). `is_inventory: true` bilan belgilanadi — bu pul
// kassadan chiqishini (cashOut/cardOut) TO'G'RI hisoblaydi, lekin GET
// /profit'ning "Jami xarajat"iga IKKI MARTA qo'shilib ketmasligi uchun
// undan chiqarib tashlaydi (chunki bu qaytarishning foydaga ta'siri
// allaqachon sale.total_amount/margin to'g'ridan-to'g'ri kamaytirilishi
// orqali hisobga olingan — bu yangi xarajat emas, oldingi tushumning
// bekor qilinishi).
export function logRefundCashMovement(data, { amount, payment_method, note, user, sale_id, inflow_removed_naqd = 0, inflow_removed_karta = 0 }) {
  if (!Array.isArray(data.cash_movements)) data.cash_movements = [];
  const now = new Date().toISOString();
  const id = nextId(data, 'cash_movements');
  data.cash_movements.push({
    id,
    amount: round(amount),
    category: 'Mijozga pul qaytarish',
    description: note || '',
    recorded_by: user?.full_name || "Noma'lum",
    date_time: now,
    created_at: now,
    updated_at: now,
    payment_method: payment_method === 'karta' ? 'karta' : 'naqd',
    is_inventory: true,
    ...(sale_id ? { sale_id: Number(sale_id) } : {}),
    // Kirim tomonidan (sotuv yozuvidan) allaqachon ayrilgan qism — kassa
    // hisobida qaytarilgan pul ikki marta ayirilmasligi uchun (cashbook.js).
    inflow_removed_naqd: round(inflow_removed_naqd),
    inflow_removed_karta: round(inflow_removed_karta),
  });
  return id;
}

// Bir qaytarish uchun kerakli (naqd va/yoki karta) harakatlarni yozadi.
// "Kirimdan ayrilgan" summalar faqat BIRINCHI yozilgan harakatda saqlanadi
// (ikkinchisida 0) — kassa hisobi barcha harakatlar bo'yicha yig'adi.
export function logRefundMovements(data, { refundNaqd, refundKarta, removed, note, user, sale_id }) {
  const parts = [];
  if (refundNaqd > 0) parts.push({ amount: refundNaqd, payment_method: 'naqd' });
  if (refundKarta > 0) parts.push({ amount: refundKarta, payment_method: 'karta' });
  // Pul qaytarilmagan, lekin kirimdan summa ayrilgan (kamdan-kam holat) —
  // iz yo'qolmasligi uchun 0 so'mlik yozuv.
  if (parts.length === 0 && (removed.naqd > 0 || removed.karta > 0)) {
    parts.push({ amount: 0, payment_method: 'naqd' });
  }
  parts.forEach((part, index) => {
    logRefundCashMovement(data, {
      ...part,
      note,
      user,
      sale_id,
      inflow_removed_naqd: index === 0 ? removed.naqd : 0,
      inflow_removed_karta: index === 0 ? removed.karta : 0,
    });
  });
}
