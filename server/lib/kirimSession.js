// ---------------------------------------------------------------------
// (2026-12-24) Mahsulotlar sahifasidagi «Yangi mahsulot» va «Kirim» oynalari.
// Bitta oynada ketma-ket kiritilganlari ta'minotchi sahifasida BITTA ro'yxat
// bo'lib turadi (kirim formasi, Excel va Claude orqali kirim kabi).
// Hisobga tegmaydi: qoldiq, qarz va kassa yozuvlari avvalgidek.
// ---------------------------------------------------------------------
import { nextId } from '../db/store.js';
import { roundQty } from './locations.js';
import { saveOpening } from './kirimCancel.js';

const DAY = 24 * 3600 * 1000;
const same = (d, x) => d && d.source === 'oyna' && d.supplier_name === (x.supplier_name || '') && Number(d.location_id) === Number(x.location_id)
  && Date.now() - Date.parse(d.created_at) < DAY && (d.created_by ?? d.by ?? '') === (x.by || '');

// entry — hozirgina yozilgan supplier_debts yozuvi (naqd, karta yoki nasiya).
export function joinKirimDoc(data, wantedId, entry, by) {
  if (!Array.isArray(data.kirim_documents)) data.kirim_documents = [];
  const x = { supplier_name: entry.supplier_name, location_id: entry.location_id, by };
  let doc = wantedId != null ? data.kirim_documents.find((d) => Number(d.id) === Number(wantedId)) : null;
  if (!same(doc, x)) {
    doc = {
      id: nextId(data, 'kirim_documents'), source: 'oyna', supplier_name: entry.supplier_name, date: entry.created_at, note: '', location_id: entry.location_id,
      payment: { naqd: 0, karta: 0, nasiya: 0 }, created_by: by || '', labels_printed: false, created_at: entry.created_at,
    };
    data.kirim_documents.push(doc);
  }
  entry.kirim_document_id = doc.id;
  doc.payment[entry.payment_type] = (Number(doc.payment[entry.payment_type]) || 0) + (Number(entry.amount) || 0);
  doc.labels_printed = false;
  return doc.id;
}

// «Oldindan bor edi»: to'lovsiz ro'yxat. movement — tarixdagi qatori.
export function joinOpening(data, wantedId, { item, supplier_name = '', location_id, note, by, at }) {
  const old = wantedId != null ? (data.opening_docs || []).find((d) => Number(d.id) === Number(wantedId)) : null;
  if (same(old, { supplier_name, location_id, by })) {
    const row = old.items.find((r) => Number(r.product_id) === Number(item.product_id) && Number(r.unit_cost) === Number(item.unit_cost));
    if (row) { row.quantity = roundQty(row.quantity + item.quantity); row.amount = Math.round(row.quantity * row.unit_cost); }
    else old.items.push({ ...item, amount: Math.round(item.quantity * item.unit_cost) });
    old.total = old.items.reduce((s, r) => s + r.amount, 0);
    return old.id;
  }
  const rec = saveOpening(data, { supplier_name, items: [item], location_id, note, by, at });
  rec.source = 'oyna';
  return rec.id;
}
