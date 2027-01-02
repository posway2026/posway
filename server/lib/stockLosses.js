// ---------------------------------------------------------------------
// (2026-12-10) QOLDIQNI TUZATISH — YAROQSIZ VA YO'QOLGAN TOVAR.
//
// Misol: 10 ta keldi, 3 tasi sotildi — Posway 7 ta deydi, javonda esa 5 ta.
// Farq (2 ta) sababi bilan qoldiqdan chiqariladi:
//   - 'yaroqsiz'  — singan/buzilgan; butunlay chiqib ketadi.
//   - 'yoqolgan'  — topilmayapti; "Yo'qolganlar" ro'yxatida eslab qolinadi,
//                   topilsa "Topildi" bilan qoldiqqa qaytadi.
//
// HISOB QOIDASI (egasi bilan kelishilgan): yo'qotish FAQAT ombordagi tovar
// qiymatidan (tan narxda) ayiriladi — chunki qoldiq kamayadi. Savdo, kassa
// va foyda O'ZGARMAYDI: hech qanday kassa harakati, chek yoki foyda yozuvi
// yaratilmaydi. Hech kim aybdor qilinmaydi — faqat kim kiritgani yoziladi.
//
// Har bir amal harakatlar jurnaliga (stock_movements) ham yoziladi:
//   'yaroqsiz' (−), 'yoqotildi' (−), 'topildi' (+)
// shuning uchun mahsulot tarixida va umumiy hisobotda kelgan − sotilgan −
// yo'qolgan = qoldiq aniq ko'rinadi.
// ---------------------------------------------------------------------

import { nextId } from '../db/store.js';
import { logStockMovement } from './stockMovements.js';
import { addStock, getStock, roundQty, resolveLocationId } from './locations.js';
import { liveProduct } from './productMerge.js';
import { piecesUnit } from './costLayers.js';

export const LOSS_REASONS = {
  yaroqsiz: 'Yaroqsiz (singan/buzilgan)',
  yoqolgan: "Yo'qolgan",
};

const EPS = 1e-6;

function list(data) {
  if (!Array.isArray(data.stock_losses)) data.stock_losses = [];
  return data.stock_losses;
}

function productCost(p) {
  return Number(p?.costPrice ?? p?.purchase_price ?? 0) || 0;
}

export function foundQty(loss) {
  return roundQty((loss.found || []).reduce((s, f) => s + (Number(f.quantity) || 0), 0));
}

export function remainingLost(loss) {
  if (loss.reason !== 'yoqolgan') return 0;
  return Math.max(0, roundQty((Number(loss.quantity) || 0) - foundQty(loss)));
}

export function lossView(loss) {
  const found = foundQty(loss);
  const remaining = remainingLost(loss);
  const unitCost = Number(loss.unit_cost) || 0;
  return {
    ...loss,
    reason_label: LOSS_REASONS[loss.reason] || loss.reason,
    found_quantity: found,
    remaining_quantity: remaining,
    total_cost: roundQty((Number(loss.quantity) || 0) * unitCost),
    found_cost: roundQty(found * unitCost),
    remaining_cost: roundQty(remaining * unitCost),
    status: loss.reason === 'yaroqsiz' ? 'yaroqsiz' : remaining <= EPS ? 'topildi' : found > EPS ? 'qisman' : 'yoqolgan',
  };
}

// Haqiqiy sanalgan son kiritiladi → farq sababi bilan qoldiqdan chiqariladi.
export function adjustStock(data, { productId, locationId, actualQty, reason, note, performedBy, take }) {
  const product = (data.products || []).find((p) => p.id == productId && !p.is_deleted);
  if (!product) return { error: 'Mahsulot topilmadi' };
  if (!LOSS_REASONS[reason]) return { error: "Sababni tanlang: yaroqsiz yoki yo'qolgan" };
  const loc = resolveLocationId(data, locationId);
  if (loc === null) return { error: "Joy noto'g'ri tanlangan" };
  const actual = Number(actualQty);
  if (!Number.isFinite(actual) || actual < 0) return { error: "Haqiqiy sonni to'g'ri kiriting (0 yoki undan katta)" };
  if ((product.unit || 'dona') === 'dona' && Math.abs(actual - Math.round(actual)) > EPS) return { error: 'Dona butun son bo\'lishi kerak' };
  const system = getStock(product, loc);
  const diff = roundQty(system - actual);
  if (diff <= EPS) {
    if (diff < -EPS) return { error: `Sanalgan son (${actual}) Posway'dagidan (${system}) ko'p. Ortiqcha mahsulot bo'lsa — kirim qiling yoki "Yo'qolganlar"dan "Topildi" ni bosing.` };
    return { error: "Farq yo'q — qoldiq to'g'ri" };
  }
  const trimmedNote = String(note || '').trim().slice(0, 300);
  const now = new Date().toISOString();
  const pieces = addStock(product, loc, -diff, { take });
  const unitCost = piecesUnit(pieces, productCost(product));
  const id = nextId(data, 'stock_losses');
  const loss = {
    id,
    product_id: product.id,
    product_name: product.name,
    unit: product.unit || 'dona',
    location_id: loc,
    reason,
    quantity: diff,
    unit_cost: unitCost,
    cost_layers: pieces,
    system_qty: system,
    counted_qty: actual,
    note: trimmedNote,
    performed_by: performedBy || "Noma'lum",
    created_at: now,
    found: [],
  };
  list(data).push(loss);
  product.updated_at = now;
  logStockMovement(data, {
    product_id: product.id,
    product_name: product.name,
    type: reason === 'yaroqsiz' ? 'yaroqsiz' : 'yoqotildi',
    location_id: loc,
    quantity_delta: -diff,
    unit_cost: unitCost,
    source_type: 'stock_loss',
    source_id: id,
    performed_by: performedBy,
    note: `Sanaldi: Posway ${system} ta, haqiqatda ${actual} ta${trimmedNote ? ' — ' + trimmedNote : ''}`,
    created_at: now,
  });
  return { loss: lossView(loss), product };
}

// (2026-12-21) Filialga jo'natilganda kam kelib, topilmagan mol — shu
// ro'yxatga yoziladi (keyin topilsa «Topildi» bilan qaytadi).
export function writeOffLost(data, { product, locationId, quantity, unitCost, note, performedBy, reason = 'yoqolgan', pieces = null }) {
  const now = new Date().toISOString();
  const id = nextId(data, 'stock_losses');
  const system = getStock(product, locationId);
  // Qaysi partiyadan chiqqan bo'lsa — o'sha tannarx (eski partiya birinchi).
  const out = addStock(product, locationId, -quantity, { take: { pieces } });
  unitCost = piecesUnit(out, unitCost);
  list(data).push({
    id, product_id: product.id, product_name: product.name, unit: product.unit || 'dona', location_id: locationId,
    reason, quantity, unit_cost: unitCost, cost_layers: out, system_qty: system, counted_qty: roundQty(system - quantity),
    note, performed_by: performedBy || "Noma'lum", created_at: now, found: [],
  });
  product.updated_at = now;
  logStockMovement(data, {
    product_id: product.id, product_name: product.name, type: reason === 'yaroqsiz' ? 'yaroqsiz' : 'yoqotildi', location_id: locationId, quantity_delta: -quantity, unit_cost: unitCost,
    source_type: 'stock_loss', source_id: id, performed_by: performedBy, note, created_at: now,
  });
  return unitCost;
}

// Yo'qolgan tovar topildi — (bir qismi yoki hammasi) qoldiqqa qaytadi.
export function markFound(data, { lossId, quantity, locationId, note, performedBy }) {
  const loss = list(data).find((l) => l.id == lossId);
  if (!loss) return { error: 'Yozuv topilmadi' };
  if (loss.reason !== 'yoqolgan') return { error: "Faqat yo'qolgan mahsulot topilishi mumkin" };
  const remaining = remainingLost(loss);
  if (remaining <= EPS) return { error: 'Bu mahsulot allaqachon to\'liq topilgan' };
  const qty = quantity === undefined || quantity === null || quantity === '' ? remaining : roundQty(Number(quantity));
  if (!(qty > EPS)) return { error: "Nechta topilganini kiriting" };
  if (qty - remaining > EPS) return { error: `Ko'pi bilan ${remaining} ta topilishi mumkin` };
  if ((loss.unit || 'dona') === 'dona' && Math.abs(qty - Math.round(qty)) > EPS) return { error: 'Dona butun son bo\'lishi kerak' };
  // Mahsulot keyinchalik boshqasiga qo'shilgan (birlashtirilgan) bo'lsa — o'shanga.
  const product = liveProduct(data, loss.product_id);
  if (!product || product.is_deleted) return { error: "Mahsulot o'chirilgan — avval uni tiklang" };
  const loc = resolveLocationId(data, locationId ?? loss.location_id);
  if (loc === null) return { error: "Joy noto'g'ri tanlangan" };
  const now = new Date().toISOString();
  const trimmedNote = String(note || '').trim().slice(0, 300);
  loss.found = loss.found || [];
  loss.found.push({ quantity: qty, location_id: loc, product_id: product.id, note: trimmedNote, performed_by: performedBy || "Noma'lum", created_at: now });
  // Yo'qolgandagi tannarxi bilan, eski partiya bo'lib qaytadi.
  addStock(product, loc, qty, { layers: [{ q: qty, c: Number(loss.unit_cost) || 0, at: '' }] });
  product.updated_at = now;
  logStockMovement(data, {
    product_id: product.id,
    product_name: product.name,
    type: 'topildi',
    location_id: loc,
    quantity_delta: qty,
    unit_cost: Number(loss.unit_cost) || 0,
    source_type: 'stock_loss',
    source_id: loss.id,
    performed_by: performedBy,
    note: `Yo'qolgan mahsulot topildi (${new Date(loss.created_at).toISOString().slice(0, 10)} da yo'qolgan edi)${trimmedNote ? ' — ' + trimmedNote : ''}`,
    created_at: now,
  });
  return { loss: lossView(loss), product };
}

// Davr bo'yicha yig'ma (Hisobotlar sahifasi). start/end — Date.
export function lossSummary(data, start, end) {
  const inRange = (iso) => {
    const t = new Date(iso || 0);
    return (!start || t >= start) && (!end || t <= end);
  };
  const all = list(data).map(lossView);
  const events = [];
  let yaroqsizSum = 0;
  let yaroqsizQty = 0;
  let yoqolganSum = 0;
  let yoqolganQty = 0;
  let topildiSum = 0;
  let topildiQty = 0;
  for (const l of all) {
    if (inRange(l.created_at)) {
      const sum = l.total_cost;
      if (l.reason === 'yaroqsiz') { yaroqsizSum += sum; yaroqsizQty += Number(l.quantity) || 0; } else { yoqolganSum += sum; yoqolganQty += Number(l.quantity) || 0; }
      events.push({ kind: l.reason, at: l.created_at, loss_id: l.id, product_id: l.product_id, product_name: l.product_name, unit: l.unit, quantity: Number(l.quantity) || 0, unit_cost: Number(l.unit_cost) || 0, amount: sum, note: l.note, by: l.performed_by, location_id: l.location_id });
    }
    for (const f of l.found || []) {
      if (!inRange(f.created_at)) continue;
      const amount = roundQty((Number(f.quantity) || 0) * (Number(l.unit_cost) || 0));
      topildiSum += amount;
      topildiQty += Number(f.quantity) || 0;
      events.push({ kind: 'topildi', at: f.created_at, loss_id: l.id, product_id: l.product_id, product_name: l.product_name, unit: l.unit, quantity: Number(f.quantity) || 0, unit_cost: Number(l.unit_cost) || 0, amount, note: f.note, by: f.performed_by, location_id: f.location_id });
    }
  }
  events.sort((a, b) => new Date(b.at) - new Date(a.at));
  const r = (v) => Math.round(v * 100) / 100;
  // Hozir ham topilmagan (davrga bog'liq emas — joriy holat).
  const openNow = all.filter((l) => l.reason === 'yoqolgan' && l.remaining_quantity > EPS);
  return {
    yaroqsizSum: r(yaroqsizSum), yaroqsizQty: roundQty(yaroqsizQty),
    yoqolganSum: r(yoqolganSum), yoqolganQty: roundQty(yoqolganQty),
    topildiSum: r(topildiSum), topildiQty: roundQty(topildiQty),
    netSum: r(yaroqsizSum + yoqolganSum - topildiSum),
    events,
    openNowCount: openNow.length,
    openNowSum: r(openNow.reduce((s, l) => s + l.remaining_cost, 0)),
  };
}

export function allLosses(data) {
  return list(data).map(lossView).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}
