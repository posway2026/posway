// ---------------------------------------------------------------------
// (2026-12-24) KIRIMNI BEKOR QILISH VA «OLDINDAN BOR» MAHSULOT
//
// Kirim sababsiz o'chirilmaydi:
//   xato     — xato kiritilgan: qoldiq ayriladi, pul yoki qarz joyiga qaytadi;
//   bor_edi  — aslida do'konda oldindan bor edi: qoldiq va tannarx qoladi,
//              to'lov bekor bo'ladi (pul qaytadi yoki qarz yopiladi);
//   yaroqsiz — mahsulot yaroqsiz: qoldiqdan zararga chiqadi, kirim va
//              to'langan pul o'z joyida qoladi.
// (Ta'minotchiga qaytarish alohida — lib/supplierReturns.js.)
//
// Bekor qilingani supplier_debts'dan olinadi (hech bir hisobga kirmasin) va
// data.cancelled_kirims'da to'liq saqlanadi: nima edi, kim, qachon, nega.
// ---------------------------------------------------------------------

import { nextId } from '../db/store.js';
import { liveProduct } from './productMerge.js';
import { kirimLocationId, getStock, roundQty, locationName } from './locations.js';
import { removeStockAndLog, logStockMovement } from './stockMovements.js';
import { costFromNewest } from './costLayers.js';
import { swapEntry } from './recost.js';
import { adjustStock } from './stockLosses.js';
import { reopenExchange } from './supplierReturns.js';

const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => Number(v) || 0;

export const CANCEL_REASONS = {
  xato: 'Xato kiritilgan',
  bor_edi: "Do'konda oldindan bor edi",
  yaroqsiz: 'Yaroqsiz mahsulot',
};

// Izohda «oldindan bor» deyilgan bo'lsa — to'lov yozilmasligi kerak.
export const saysOpening = (text) => /(oldindan|avvaldan|do'?konda|omborda)[^.,;]{0,20}\bbor\b/i.test(String(text || '').replace(/[‘’ʻʼ`]/g, "'"));

const onlyIn = (product) => Object.values(product.stock || {}).reduce((s, q) => s + Math.max(0, num(q)), 0);

// entries — supplier_debts yozuvlari (bitta hujjatniki yoki bitta satr).
export function cancelKirim(data, entries, { reason, note, by, force = false }) {
  if (!CANCEL_REASONS[reason]) return { error: 'Sababini tanlang' };
  if (!entries.length) return { error: 'Hujjat topilmadi' };
  const text = String(note || '').trim().slice(0, 300);
  const now = new Date().toISOString();
  const first = entries[0];
  const doc = first.kirim_document_id ? arr(data.kirim_documents).find((d) => d.id === first.kirim_document_id) : null;
  const goods = entries.filter((e) => e.product_id);
  if (reason !== 'xato' && !goods.length) return { error: "Bu eski qarz yozuvi, mahsuloti yo'q. Sababi «Xato kiritilgan» bo'ladi" };

  // Mahsulot bo'yicha jami: bir mahsulot to'lovga qarab ikki satr bo'lishi mumkin.
  const need = new Map();
  for (const e of goods) {
    const p = liveProduct(data, e.product_id);
    if (p) need.set(p, roundQty((need.get(p) || 0) + num(e.quantity)));
  }
  if (reason === 'yaroqsiz') {
    const done = [];
    // Aralash to'langan mahsulot ikki satrda turadi (1,43 + 3,57 dona): bitta qilib hisoblanadi.
    const whole = [];
    for (const e of goods) {
      const same = whole.find((x) => Number(x.product_id) === Number(e.product_id) && Math.abs(num(x.unit_cost) - num(e.unit_cost)) < 0.005);
      if (same) same.quantity = roundQty(num(same.quantity) + num(e.quantity));
      else whole.push({ ...e });
    }
    for (const e of whole) {
      const p = liveProduct(data, e.product_id);
      const loc = kirimLocationId(data, e);
      const have = p ? Math.max(0, getStock(p, loc)) : 0;
      const q = Math.min(have, num(e.quantity));
      if (!(q > 0)) continue;
      const r = adjustStock(data, { productId: p.id, locationId: loc, actualQty: roundQty(have - q), reason: 'yaroqsiz', note: `Kirim ${doc ? `№${doc.id}` : ''} (${e.supplier_name})${text ? `: ${text}` : ''}`.trim(), performedBy: by, take: { ref: e.id, cost: e.unit_cost } });
      if (r.error) return r;
      done.push({ product_name: p.name, quantity: q, unit: p.unit || 'dona', cost: Math.round(num(r.loss.total_cost)) });
    }
    if (!done.length) return { error: "Bu mahsulotdan do'konda qolmagan" };
    if (doc) doc.writeoff = { at: now, by: by || '', note: text, items: done };
    return { written_off: done, supplier_name: first.supplier_name };
  }

  if (reason === 'xato' && !force) {
    const short = [...need].filter(([p, q]) => onlyIn(p) + 1e-6 < q).map(([p, q]) => ({ name: p.name, need: q, have: onlyIn(p), unit: p.unit || 'dona' }));
    if (short.length) return { error: `Bir qismi sotilib ketgan: ${short.map((s) => `${s.name} — ${s.need} ta kelgan, ${s.have} ta qolgan`).join('; ')}`, short };
  }

  const opening = reason === 'bor_edi' ? nextId(data, 'opening_docs') : null;
  const money = { naqd: 0, karta: 0, qarz: 0 };
  for (const e of entries) money[e.payment_type === 'naqd' || e.payment_type === 'karta' ? e.payment_type : 'qarz'] += num(e.amount);
  for (const k of Object.keys(money)) money[k] = Math.round(money[k]);

  for (const e of goods) {
    const p = liveProduct(data, e.product_id);
    if (!p) continue;
    p.updated_at = now;
    if (opening) {
      for (const m of arr(data.stock_movements)) {
        if (m.type === 'kirim' && m.source_type === 'supplier_debt' && Number(m.source_id) === Number(e.id)) Object.assign(m, { payment_type: 'boshlangich', source_type: 'opening_stock', source_id: opening, note: [m.note, `Kirim to'lovi bekor qilindi: oldindan bor edi (${by || ''})`].filter(Boolean).join(' · ') });
      }
      for (const l of arr(p.cost_layers)) if (Number(l.ref) === Number(e.id)) delete l.ref;
      continue;
    }
    const out = removeStockAndLog(data, p, kirimLocationId(data, e), num(e.quantity), {
      product_name: p.name, type: 'kirim_bekor', unit_cost: e.unit_cost, payment_type: e.payment_type, supplier_name: e.supplier_name,
      source_type: 'kirim_document', source_id: doc?.id ?? e.id, performed_by: by, note: `Kirim bekor qilindi: ${CANCEL_REASONS[reason]}${text ? ` (${text})` : ''}`,
    }, { ref: e.id, cost: e.unit_cost, newest: true });
    if (out.pieces) swapEntry(data, p, e.id, out.pieces);
    costFromNewest(p);
  }
  const cashIds = new Set(entries.map((e) => e.cash_movement_id).filter(Boolean));
  if (cashIds.size) data.cash_movements = arr(data.cash_movements).filter((m) => !cashIds.has(m.id));
  const ids = new Set(entries.map((e) => e.id));
  data.supplier_debts = arr(data.supplier_debts).filter((d) => !ids.has(d.id));
  if (doc && !data.supplier_debts.some((d) => d.kirim_document_id === doc.id)) {
    data.kirim_documents = data.kirim_documents.filter((d) => d.id !== doc.id);
    reopenExchange(data, doc.id);
  }

  if (!Array.isArray(data.cancelled_kirims)) data.cancelled_kirims = [];
  const rec = {
    id: nextId(data, 'cancelled_kirims'), document_id: doc?.id ?? null, supplier_name: first.supplier_name, date: doc?.date || first.created_at, note: doc?.note || first.note || '',
    created_at: doc?.created_at || first.created_at, created_by: doc?.created_by || '', location_id: doc?.location_id ?? first.location_id ?? null,
    reason, reason_label: CANCEL_REASONS[reason], reason_note: text, cancelled_at: now, cancelled_by: by || '', money, total: money.naqd + money.karta + money.qarz, opening_id: opening,
    items: entries.map((e) => ({ product_id: e.product_id, product_name: e.product_name, quantity: e.quantity, unit_cost: e.unit_cost, amount: e.amount, payment_type: e.payment_type })),
  };
  data.cancelled_kirims.push(rec);
  if (opening) saveOpening(data, { id: opening, supplier_name: first.supplier_name, items: goods, location_id: rec.location_id, note: rec.note, by, at: rec.created_at });
  return { record: rec };
}

// ---------- Oldindan bor mahsulotlar ro'yxati ----------
export function saveOpening(data, { id, supplier_name = '', items, location_id, note, by, at }) {
  if (!Array.isArray(data.opening_docs)) data.opening_docs = [];
  const rows = new Map();
  for (const x of items) {
    const key = `${x.product_id}-${x.unit_cost}`;
    const r = rows.get(key) || { product_id: x.product_id, product_name: x.product_name, quantity: 0, unit_cost: num(x.unit_cost) };
    r.quantity = roundQty(r.quantity + num(x.quantity));
    rows.set(key, r);
  }
  const list = [...rows.values()].map((r) => ({ ...r, amount: Math.round(r.quantity * r.unit_cost) }));
  const rec = { id: id ?? nextId(data, 'opening_docs'), supplier_name, items: list, total: list.reduce((s, r) => s + r.amount, 0), location_id: location_id ?? null, note: note || '', by: by || '', created_at: at || new Date().toISOString() };
  data.opening_docs.push(rec);
  return rec;
}

// Hujjat yuritilmagan paytdagi (yoki bitta mahsulot oynasidan) kiritilganlari — tarixdan.
export function openings(data) {
  const docs = arr(data.opening_docs);
  const known = new Set(docs.map((d) => d.id));
  const old = new Map();
  for (const m of arr(data.stock_movements)) {
    if (m.type !== 'kirim' || m.payment_type !== 'boshlangich' || (m.source_type === 'opening_stock' && known.has(m.source_id))) continue;
    const key = `${String(m.created_at).slice(0, 19)}|${m.performed_by || ''}`;
    if (!old.has(key)) old.set(key, { id: `t${m.id}`, supplier_name: m.supplier_name || '', items: [], total: 0, moves: [], location_id: m.location_id ?? null, note: m.note || '', by: m.performed_by || '', created_at: m.created_at });
    const d = old.get(key);
    const amount = Math.round(num(m.quantity_delta) * num(m.unit_cost));
    d.items.push({ product_id: m.product_id, product_name: m.product_name, quantity: num(m.quantity_delta), unit_cost: num(m.unit_cost), amount });
    d.total += amount;
    d.moves.push(m.id);
  }
  const unitOf = new Map(arr(data.products).map((p) => [Number(p.id), p.unit || 'dona']));
  return [...docs, ...old.values()].map((d) => ({ ...d, items: d.items.map((i) => ({ ...i, unit: unitOf.get(Number(i.product_id)) || 'dona' })), location_name: d.location_id != null ? locationName(data, d.location_id) : '' })).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

const som = (n) => `${Math.round(num(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`;
export function cancelNotice(r, branch = '') {
  if (r.written_off) return [`🗑 Kirimdan yaroqsizga chiqarildi${branch}`, `🏭 ${r.supplier_name}`, ...r.written_off.map((x) => `🔹 ${x.product_name} — ${x.quantity} ${x.unit}, ${som(x.cost)}`)].join('\n');
  const c = r.record;
  const back = c.reason === 'bor_edi' ? "To'lov bekor bo'ldi, mahsulot do'konda qoldi" : 'Mahsulot qoldiqdan ayrildi';
  return [`🛑 Kirim bekor qilindi${branch}`, `🏭 ${c.supplier_name}, jami ${som(c.total)}`, ...c.items.slice(0, 15).map((x) => `🔹 ${x.product_name || 'Eski qarz'}${x.quantity != null ? ` — ${x.quantity} × ${som(x.unit_cost)}` : ''}`), '',
    `Sababi: ${c.reason_label}${c.reason_note ? ` (${c.reason_note})` : ''}`, back,
    c.money.naqd > 0 && `💵 Kassaga qaytdi (naqd): ${som(c.money.naqd)}`, c.money.karta > 0 && `💳 Kartaga qaytdi: ${som(c.money.karta)}`, c.money.qarz > 0 && `📒 Qarzimiz kamaydi: ${som(c.money.qarz)}`,
    `👤 ${c.cancelled_by}`].filter((x) => x !== false).join('\n');
}
