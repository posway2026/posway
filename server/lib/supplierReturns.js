// ---------------------------------------------------------------------
// (2026-12-22) TA'MINOTCHIGA MOL QAYTARISH
//
// Mol ikki joydan qaytishi mumkin:
//   stock    — do'kon/ombor qoldig'idan (ortiqcha yoki yaroqsiz mol);
//   writeoff — mijoz yaroqsiz deb qaytargan, qoldiqdan allaqachon chiqqan;
//   loss     — sanashda yaroqsiz deb chiqarilgan. Bu ikkisida qoldiq o'zgarmaydi.
//
// PUL: qaytgan molning hammasi ta'minotchi hisobidan ayriladi (T). Shundan
// naqd/karta qaytarib bergan bo'lsa — kassaga kiradi. Qolgani qarzimizni
// kamaytiradi; qarz bo'lmasa keyingi yukdan ushlab qolinadi (balans manfiy).
// Buning uchun supplier_debt_payments'ga ikki xil yozuv tushadi:
//   { amount: T, payment_method: 'qaytarish' }  — kassaga tegmaydi;
//   { amount: -naqd, payment_method: 'naqd' }   — kassaga pul KIRDI.
// Shunda qarz va kassa hamma joyda bitta qoida bilan chiqadi.
// Savdo va foyda o'zgarmaydi.
// ---------------------------------------------------------------------

import { nextId } from '../db/store.js';
import { logStockMovement } from './stockMovements.js';
import { addStock, getStock, roundQty, resolveLocationId, activeLocations, locationName } from './locations.js';
import { liveProduct } from './productMerge.js';

const EPS = 1e-6;
const num = (v) => Number(v) || 0;
const arr = (v) => (Array.isArray(v) ? v : []);

export function supplierBalance(data, name) {
  const debt = arr(data.supplier_debts).filter((d) => d.supplier_name === name && d.payment_type !== 'naqd' && d.payment_type !== 'karta').reduce((s, d) => s + num(d.amount), 0);
  const paid = arr(data.supplier_debt_payments).filter((p) => p.supplier_name === name && !p.cancelled).reduce((s, p) => s + num(p.amount), 0);
  return debt - paid;
}

const defectiveList = (data, source) => (source === 'writeoff' ? arr(data.stock_writeoffs) : arr(data.stock_losses).filter((l) => l.reason === 'yaroqsiz'));
const leftOf = (rec) => roundQty(num(rec.quantity) - num(rec.supplier_returned));

// Shu ta'minotchidan oxirgi marta necha puldan olingani.
function lastCosts(data, name) {
  const map = new Map();
  for (const d of arr(data.supplier_debts)) {
    if (d.supplier_name !== name || !d.product_id) continue;
    const p = liveProduct(data, d.product_id);
    if (!p) continue;
    const old = map.get(Number(p.id));
    if (!old || d.created_at >= old.at) map.set(Number(p.id), { cost: num(d.unit_cost), at: d.created_at });
  }
  return map;
}

// Oyna uchun ro'yxat: shu ta'minotchidan olingan mollar tepada.
export function returnable(data, name) {
  const costs = lastCosts(data, name);
  const base = (p) => ({
    product_id: p.id, name: p.name, brand: p.brand || '', unit: p.unit || 'dona', from_supplier: costs.has(Number(p.id)),
    unit_cost: Math.round(costs.get(Number(p.id))?.cost ?? num(p.costPrice ?? p.purchase_price)),
    codes: [p.barcode, ...arr(p.alt_barcodes)].map((x) => String(x || '').trim()).filter(Boolean),
  });
  const rows = [];
  for (const p of arr(data.products)) {
    if (p.is_deleted || p.is_combo) continue;
    for (const l of activeLocations(data)) {
      const have = getStock(p, l.id);
      if (have > EPS) rows.push({ ...base(p), source: 'stock', location_id: l.id, location_name: l.name, available: have });
    }
  }
  for (const source of ['writeoff', 'loss']) {
    for (const r of defectiveList(data, source)) {
      const p = liveProduct(data, r.product_id);
      if (!p || p.is_combo || leftOf(r) <= EPS) continue;
      rows.push({ ...base(p), name: r.product_name || p.name, source, source_id: r.id, available: leftOf(r), at: r.created_at });
    }
  }
  return rows.sort((a, b) => (b.from_supplier - a.from_supplier) || a.name.localeCompare(b.name));
}

// exchange — almashtirishga berildi: o'rniga mahsulot kelguncha eslatib turiladi.
export function createReturn(data, { supplier_name, items, refund, note, by, exchange = false }) {
  if (!arr(items).length) return { error: 'Qaytariladigan mahsulotni tanlang' };
  const lines = [];
  const used = {};
  for (const it of items) {
    const source = ['stock', 'writeoff', 'loss'].includes(it?.source) ? it.source : 'stock';
    const q = roundQty(num(it.quantity));
    const cost = Math.round(num(it.unit_cost));
    let product;
    let rec = null;
    let loc = null;
    let have;
    if (source === 'stock') {
      product = arr(data.products).find((p) => p.id == it.product_id && !p.is_deleted && !p.is_combo);
      if (!product) return { error: 'Mahsulot topilmadi' };
      loc = resolveLocationId(data, it.location_id);
      if (loc === null) return { error: "Joy (do'kon/ombor) noto'g'ri" };
      have = getStock(product, loc);
    } else {
      rec = defectiveList(data, source).find((r) => r.id == it.source_id);
      product = rec && liveProduct(data, rec.product_id);
      if (!product) return { error: 'Yaroqsiz mahsulot yozuvi topilmadi' };
      have = leftOf(rec);
    }
    if (!(q > 0)) return { error: `"${product.name}": sonini kiriting` };
    if (!(cost > 0)) return { error: `"${product.name}": qaytarish narxini kiriting` };
    if ((product.unit || 'dona') === 'dona' && Math.abs(q - Math.round(q)) > EPS) return { error: `"${product.name}": dona butun son bo'lishi kerak` };
    const key = source === 'stock' ? `s${product.id}-${loc}` : `${source}${rec.id}`;
    used[key] = roundQty((used[key] || 0) + q);
    if (used[key] > have + EPS) return { error: `"${product.name}" yetarli emas (bor: ${have}, qaytarilyapti: ${used[key]})` };
    lines.push({ product, rec, loc, source, q, cost, amount: Math.round(q * cost) });
  }
  const total = lines.reduce((s, l) => s + l.amount, 0);
  if (exchange) refund = { naqd: 0, karta: 0, keep: true };
  const naqd = Math.max(0, Math.round(num(refund?.naqd)));
  const karta = Math.max(0, Math.round(num(refund?.karta)));
  if (naqd + karta > total) return { error: `Qaytgan pul (${naqd + karta}) mahsulot summasidan (${total}) ko'p` };
  const debtBefore = supplierBalance(data, supplier_name);
  const over = Math.max(0, Math.round(total - Math.max(0, debtBefore)));
  // Puli to'langan mol: pul qaytdimi yoki keyingi yukdan ushlab qolinadimi — aytilishi shart.
  if (over > 0 && naqd + karta === 0 && refund?.keep !== true) return { error: "Puli to'langan qismi bor: pul qaytdimi yoki keyingi mahsulotdan ushlab qolinadimi, tanlang", need_choice: over };

  const now = new Date().toISOString();
  if (!Array.isArray(data.supplier_returns)) data.supplier_returns = [];
  const id = nextId(data, 'supplier_returns');
  for (const l of lines) {
    const p = l.product;
    // Shu narxda kelgan partiyadan chiqadi, bo'lmasa eng eskisidan.
    if (l.source === 'stock') l.pieces = addStock(p, l.loc, -l.q, { take: { cost: l.cost } });
    else l.rec.supplier_returned = roundQty(num(l.rec.supplier_returned) + l.q);
    p.updated_at = now;
    logStockMovement(data, {
      product_id: p.id, product_name: p.name, type: 'taminotchiga', location_id: l.loc, quantity_delta: l.source === 'stock' ? -l.q : 0,
      unit_cost: l.cost, supplier_name, source_type: 'supplier_return', source_id: id, performed_by: by,
      note: l.source === 'stock' ? String(note || '') : `Yaroqsiz mahsulot qaytarildi: ${l.q} ${p.unit || 'dona'} (qoldiqdan avval chiqqan)`, created_at: now,
    });
  }
  if (!Array.isArray(data.supplier_debt_payments)) data.supplier_debt_payments = [];
  const pay = (amount, payment_method, text) => data.supplier_debt_payments.push({
    id: nextId(data, 'supplier_debt_payments'), supplier_name, amount, payment_method, note: text, return_id: id, cancelled: false, created_at: now,
  });
  pay(total, 'qaytarish', `Mahsulot qaytarildi (№${id})`);
  if (naqd > 0) pay(-naqd, 'naqd', `Qaytarilgan mahsulot puli (№${id})`);
  if (karta > 0) pay(-karta, 'karta', `Qaytarilgan mahsulot puli (№${id})`);
  const rec = {
    id, supplier_name, total, naqd, karta, note: String(note || '').trim().slice(0, 300), by: by || '', created_at: now, cancelled: false,
    debt_before: Math.round(debtBefore), debt_after: Math.round(debtBefore - total + naqd + karta),
    items: lines.map((l) => ({
      product_id: l.product.id, product_name: l.product.name, unit: l.product.unit || 'dona', quantity: l.q, unit_cost: l.cost, amount: l.amount,
      source: l.source, ...(l.pieces ? { cost_layers: l.pieces } : {}), source_id: l.rec?.id ?? null, location_id: l.loc, location_name: l.loc != null ? locationName(data, l.loc) : '',
    })),
  };
  if (exchange) rec.exchange = { status: 'kutilmoqda' };
  data.supplier_returns.push(rec);
  return { record: rec };
}

// Xato yozilgan qaytarish: mol joyiga, qarz va kassa avvalgi holiga qaytadi.
export function cancelReturn(data, id, by) {
  const rec = arr(data.supplier_returns).find((r) => r.id == id);
  if (!rec) return { error: 'Qaytarish topilmadi' };
  if (rec.cancelled) return { error: 'Bu qaytarish allaqachon bekor qilingan' };
  if (rec.exchange?.status === 'keldi') return { error: "O'rniga kelgan mahsulot kirim qilingan. Avval o'sha kirimni bekor qiling" };
  const now = new Date().toISOString();
  for (const it of rec.items) {
    const p = liveProduct(data, it.product_id);
    if (it.source !== 'stock') {
      const d = defectiveList(data, it.source).find((r) => r.id == it.source_id);
      if (d) d.supplier_returned = Math.max(0, roundQty(num(d.supplier_returned) - it.quantity));
    }
    if (!p) continue;
    const loc = it.source === 'stock' ? resolveLocationId(data, it.location_id) ?? resolveLocationId(data, null) : null;
    if (loc !== null) addStock(p, loc, it.quantity, { layers: it.cost_layers || [{ q: it.quantity, c: it.unit_cost, at: '' }] });
    p.updated_at = now;
    logStockMovement(data, {
      product_id: p.id, product_name: p.name, type: 'taminotchiga', location_id: loc, quantity_delta: loc !== null ? it.quantity : 0, unit_cost: it.unit_cost,
      supplier_name: rec.supplier_name, source_type: 'supplier_return', source_id: rec.id, performed_by: by, note: `Qaytarish №${rec.id} bekor qilindi`, created_at: now,
    });
  }
  for (const p of arr(data.supplier_debt_payments)) if (p.return_id === rec.id) { p.cancelled = true; p.cancelled_at = now; }
  rec.cancelled = true;
  rec.cancelled_at = now;
  rec.cancelled_by = by || '';
  return { record: rec };
}

// ---------- (2026-12-24) ALMASHTIRISH ----------
// Mahsulot almashtirishga berilganda uning summasi qarzdan ayriladi; o'rniga
// kelgani nasiyaga kirim bo'ladi — ikkalasi bir-birini yopadi, kassa tegmaydi.
const waiting = (r) => !r.cancelled && r.exchange?.status === 'kutilmoqda';

export function waitingExchanges(data) {
  return arr(data.supplier_returns).filter(waiting).map((r) => ({ id: r.id, supplier_name: r.supplier_name, total: r.total, created_at: r.created_at, note: r.note, items: r.items.map((i) => ({ product_id: i.product_id, product_name: i.product_name, unit: i.unit, quantity: i.quantity, unit_cost: i.unit_cost })) }));
}

export function arriveExchange(data, id, docId, supplier, by) {
  const rec = arr(data.supplier_returns).find((r) => r.id == id);
  if (!rec || !waiting(rec)) return { error: 'kutilayotgan almashtirish topilmadi' };
  if (rec.supplier_name !== supplier) return { error: "boshqa ta'minotchiniki" };
  rec.exchange = { status: 'keldi', doc_id: docId, at: new Date().toISOString(), by: by || '' };
  return { record: rec };
}

// O'rniga kelgan kirim bekor qilindi — yana kutilyapti.
export function reopenExchange(data, docId) {
  for (const r of arr(data.supplier_returns)) if (r.exchange?.doc_id === docId) r.exchange = { status: 'kutilmoqda' };
}

// Almashtirib bermadi: puli qaytdi yoki qarzdan ayrildi.
export function settleExchange(data, id, how, by) {
  const rec = arr(data.supplier_returns).find((r) => r.id == id);
  if (!rec || !waiting(rec)) return { error: 'Kutilayotgan almashtirish topilmadi' };
  if (!['qarz', 'naqd', 'karta'].includes(how)) return { error: "Puli nima bo'lganini tanlang" };
  const now = new Date().toISOString();
  if (how !== 'qarz') {
    data.supplier_debt_payments.push({ id: nextId(data, 'supplier_debt_payments'), supplier_name: rec.supplier_name, amount: -rec.total, payment_method: how, note: `Almashtirilmadi, puli qaytdi (№${rec.id})`, return_id: rec.id, cancelled: false, created_at: now });
    rec[how] = rec.total;
  }
  rec.exchange = { status: how, at: now, by: by || '' };
  return { record: rec };
}
