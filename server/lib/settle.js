// ---------------------------------------------------------------------
// (Dastavka) TO'LOVNI BELGILASH — bitta umumiy joy.
//
// Ilovadagi "To'lovni belgilash" oynasi ham, Telegram botdagi egasining
// «✅ Pul tushdi» tugmasi ham aynan shu funksiyadan foydalanadi — ikki joyda
// ikki xil hisob bo'lib qolmasin.
//
// To'lov belgilanishidan OLDIN chekni tuzatish mumkin (2026-12-08):
//  - mol qaytdi (to'liq yoki qisman) — do'konga (sotilgan joyga) qaytadi;
//  - narx o'zgardi;
//  - chek chegirmasi o'zgardi.
// Bu paytda mijoz hali hech narsa to'lamagan (butun summa "kutilmoqda"),
// shuning uchun pul qaytarish kerak emas — faqat summa qayta hisoblanadi.
// Mijozga botda "dastlab → hisoblandi" ko'rinishidagi yakuniy hisob boradi.
// ---------------------------------------------------------------------

import { processReturnItems, refreshSaleCost } from './returns.js';
import { roundQty } from './locations.js';
import { cleanQr, recordTax } from './wallets.js';
import { headPieces, piecesUnit } from './costLayers.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v) => Number(v || 0) || 0;

function lineSnapshot(it) {
  return {
    id: it.id,
    product_name: it.product_name || '',
    quantity: num(it.quantity),
    unit_price: num(it.unit_price),
    display_quantity: it.display_quantity != null ? num(it.display_quantity) : num(it.quantity),
    display_unit: it.display_unit || it.unit || 'dona',
    display_unit_price: it.display_unit_price != null ? num(it.display_unit_price) : num(it.unit_price),
  };
}

// Tuzatishlarni tekshiradi (HECH NARSANI O'ZGARTIRMAYDI). Natija:
// { error } yoki { plan } — plan keyin applyAdjustment() ga beriladi.
// `adjust` = { items: [{ id, display_quantity, display_unit_price }], discount_amount }
export function planAdjustment(data, sale, adjust) {
  if (!adjust || typeof adjust !== 'object') return { plan: null };
  const items = (data.sale_items || []).filter((it) => Number(it.sale_id) === Number(sale.id));
  const byId = new Map(items.map((it) => [Number(it.id), it]));
  const lines = [];
  let anyChange = false;
  let priceDown = false;
  let anyReturn = false;

  const incoming = Array.isArray(adjust.items) ? adjust.items : [];
  const incomingById = new Map(incoming.map((x) => [Number(x.id), x]));
  for (const it of items) {
    const before = lineSnapshot(it);
    const inc = incomingById.get(Number(it.id));
    // Asosiy birlik ↔ ko'rsatiladigan birlik nisbati (masalan 1 shisha = 4 litr).
    const factor = before.display_quantity > 0 ? before.quantity / before.display_quantity : 1;
    let dq = before.display_quantity;
    let dp = before.display_unit_price;
    if (inc) {
      if (inc.display_quantity !== undefined) dq = Number(inc.display_quantity);
      if (inc.display_unit_price !== undefined) dp = Number(inc.display_unit_price);
    }
    if (!Number.isFinite(dq) || dq < 0) return { error: `"${before.product_name}" miqdori noto'g'ri` };
    if (dq > before.display_quantity + 1e-9) return { error: `"${before.product_name}" — chekdagidan ko'p bo'lishi mumkin emas (${before.display_quantity})` };
    if (!Number.isFinite(dp) || dp < 0) return { error: `"${before.product_name}" narxi noto'g'ri` };
    const quantity = roundQty(dq * factor);
    const unitPrice = factor > 0 ? dp / factor : dp;
    const returnedQty = roundQty(before.quantity - quantity);
    if (returnedQty > 0) anyReturn = true;
    if (dp < before.display_unit_price - 0.5) priceDown = true;
    if (returnedQty > 0 || Math.abs(dp - before.display_unit_price) > 0.5) anyChange = true;
    lines.push({ item: it, before, quantity, unitPrice, displayQuantity: roundQty(dq), displayUnitPrice: r2(dp), returnedQty });
  }

  // Pul summalari butun so'mda.
  const subtotal = Math.round(lines.reduce((s, l) => s + Math.round(l.quantity * l.unitPrice), 0));
  let discount = adjust.discount_amount !== undefined ? Number(adjust.discount_amount) : num(sale.discount_amount);
  if (!Number.isFinite(discount) || discount < 0) return { error: "Chegirma noto'g'ri" };
  discount = Math.min(subtotal, Math.round(discount));
  if (Math.abs(discount - num(sale.discount_amount)) > 0.5) anyChange = true;
  if (discount > num(sale.discount_amount) + 0.5) priceDown = true;
  if (!anyChange) return { plan: null };

  const total = r2(subtotal - discount);
  if (total <= 0) {
    return { error: "Hamma mahsulot qaytgan (summa 0) — buyurtmani bekor qilish uchun chekni «Qaytarish» orqali to'liq qaytaring." };
  }
  return { plan: { lines, subtotal, discount, total, anyReturn, priceDown } };
}

// Rejani qo'llaydi (omborga qaytaradi, bandlar va chek summasini yangilaydi).
export function applyAdjustment(data, sale, plan, { by, customerName, now }) {
  const before = {
    items: plan.lines.map((l) => l.before),
    subtotal: num(sale.subtotal_amount),
    discount: num(sale.discount_amount),
    total: num(sale.total_amount),
  };

  // 1) Qaytgan mol — sotilgan joyga, "sotiladigan" holatda.
  const returning = plan.lines.filter((l) => l.returnedQty > 0).map((l) => ({ ...l.item, quantity: l.returnedQty, display_quantity: roundQty(l.before.display_quantity - l.displayQuantity) }));
  if (returning.length > 0) {
    processReturnItems(data, {
      saleItems: returning,
      itemConditions: {},
      customerName,
      performedBy: by,
      saleId: sale.id,
      now,
      restockNote: "Dastavka: mahsulot qaytdi (to'lovni belgilashda) — qoldiqqa qaytarildi",
      writeoffNote: '',
      writeoffReason: 'dastavka_qaytdi',
    });
  }

  // 2) Bandlarni yangilaymiz (0 bo'lib qolgani chekdan olinadi).
  const removeIds = new Set();
  for (const l of plan.lines) {
    if (l.quantity <= 0) {
      removeIds.add(Number(l.item.id));
      continue;
    }
    if (Array.isArray(l.item.cost_layers) && l.returnedQty > 0) {
      l.item.cost_layers = headPieces(l.item.cost_layers, l.quantity);
      l.item.unit_cost = piecesUnit(l.item.cost_layers, l.item.unit_cost);
    }
    l.item.quantity = l.quantity;
    l.item.unit_price = l.unitPrice;
    l.item.total_price = Math.round(l.quantity * l.unitPrice);
    l.item.display_quantity = l.displayQuantity;
    l.item.display_unit_price = l.displayUnitPrice;
  }
  if (removeIds.size > 0) {
    data.sale_items = data.sale_items.filter((it) => !(Number(it.sale_id) === Number(sale.id) && removeIds.has(Number(it.id))));
  }

  // 3) Chek summalari. Hali hech narsa to'lanmagan — butun summa kutilmoqda.
  sale.subtotal_amount = plan.subtotal;
  sale.discount_amount = plan.discount;
  if (plan.discount > 0) {
    sale.discount_type = 'fixed';
    sale.discount_value = plan.discount;
  } else {
    sale.discount_type = null;
    sale.discount_value = 0;
  }
  sale.total_amount = plan.total;
  sale.pending_amount = Math.round(plan.total - num(sale.paid_amount) - num(sale.debt_amount));
  refreshSaleCost(data, sale);

  const after = {
    items: plan.lines.map((l) => ({
      id: l.item.id,
      product_name: l.before.product_name,
      display_quantity: l.displayQuantity,
      display_unit: l.before.display_unit,
      display_unit_price: l.displayUnitPrice,
      returned_display_quantity: roundQty(l.before.display_quantity - l.displayQuantity),
    })),
    subtotal: plan.subtotal,
    discount: plan.discount,
    total: plan.total,
  };
  const record = { at: now, by, before, after };
  if (!Array.isArray(sale.adjustment_history)) sale.adjustment_history = [];
  sale.adjustment_history.push(record);
  return record;
}

// To'lovni belgilash. `user` — { full_name, permissions } (ilovadan) yoki
// null (botdan, egasi). Xato bo'lsa { status, error } qaytaradi, hech
// narsa o'zgarmaydi.
export function settleSale(data, sale, { naqd = 0, karta = 0, qr: qrIn, customerId, dueDate, adjust, byName, can = () => true }) {
  if (!sale) return { status: 404, error: 'Sotuv topilmadi' };
  if (sale.payment_status !== 'pending' || num(sale.pending_amount) <= 0) {
    return { status: 400, error: "Bu chekda to'lov kutilmayapti (allaqachon belgilangan)" };
  }

  const { plan, error } = planAdjustment(data, sale, adjust);
  if (error) return { status: 400, error };
  if (plan && plan.anyReturn && !can('qaytarish')) return { status: 403, error: "Mahsulot qaytarishga ruxsatingiz yo'q" };
  if (plan && plan.priceDown && !can('chegirma')) return { status: 403, error: "Narxni tushirish / chegirma berishga ruxsatingiz yo'q" };

  const pendingAmount = plan ? r2(plan.total - num(sale.paid_amount) - num(sale.debt_amount)) : num(sale.pending_amount);
  naqd = Math.max(0, Math.round(Number(naqd) || 0));
  karta = Math.max(0, Math.round(Number(karta) || 0));
  if (naqd + karta > pendingAmount + 1) {
    return { status: 400, error: `To'langan summa kutilayotgan summadan (${Math.round(pendingAmount).toLocaleString('uz-UZ')} so'm) ko'p` };
  }
  const nasiya = Math.max(0, Math.round(pendingAmount - naqd - karta));
  if (nasiya > 0 && !can('nasiya')) return { status: 403, error: "Qarzga (nasiya) qoldirishga ruxsatingiz yo'q." };

  const { qr, error: qrError } = cleanQr(data, qrIn, karta);
  if (qrError) return { status: 400, error: qrError };

  let resolvedCustomerId = sale.customer_id || null;
  if (customerId) {
    const c = (data.customers || []).find((x) => x.id == customerId && !x.is_deleted);
    if (!c) return { status: 400, error: 'Mijoz topilmadi' };
    resolvedCustomerId = c.id;
  }
  if (nasiya > 0 && !resolvedCustomerId) {
    return { status: 400, error: `${nasiya.toLocaleString('uz-UZ')} so'm nasiyaga qolmoqda — kimning qarzi ekanini (mijozni) tanlang` };
  }

  // ---- Shu yerdan boshlab o'zgartiramiz ----
  const now = new Date().toISOString();
  const by = byName || "Noma'lum";
  const customerName = resolvedCustomerId ? (data.customers || []).find((c) => c.id == resolvedCustomerId)?.full_name || null : null;
  const adjustment = plan ? applyAdjustment(data, sale, plan, { by, customerName, now }) : null;

  sale.customer_id = resolvedCustomerId;
  sale.paid_naqd = Math.round(num(sale.paid_naqd) + naqd);
  sale.paid_karta = Math.round(num(sale.paid_karta) + karta);
  sale.paid_amount = Math.round(num(sale.paid_amount) + naqd + karta);
  if (qr) {
    sale.qr = { ...(sale.qr || {}) };
    for (const [k, v] of Object.entries(qr)) sale.qr[k] = num(sale.qr[k]) + v;
    recordTax(data, qr, { sale_id: sale.id, by });
  }
  sale.debt_amount = Math.round(num(sale.debt_amount) + nasiya);
  sale.debt_remaining = Math.round(num(sale.debt_remaining) + nasiya);
  if (nasiya > 0 && dueDate) sale.due_date = String(dueDate).slice(0, 10);
  sale.pending_amount = 0;
  sale.payment_status = 'settled';
  if (sale.debt_amount > 0) sale.payment_type = 'qarz';
  else if (sale.paid_naqd > 0 && sale.paid_karta > 0) sale.payment_type = 'aralash';
  else if (sale.paid_karta > 0) sale.payment_type = 'karta';
  else sale.payment_type = 'naqd';
  sale.settled_at = now;
  sale.settled_by = by;
  sale.settlement = { naqd, karta, ...(qr ? { qr } : {}), nasiya, at: now, by, adjustment };
  if (sale.customer_payment) {
    sale.customer_payment.status = 'settled';
    sale.customer_payment.settled_at = now;
  }
  return { ok: true, sale };
}
