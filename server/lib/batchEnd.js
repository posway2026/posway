// ---------------------------------------------------------------------
// (2026-12-25) ESKI PARTIYA TUGADI — sotish narxini o'zgartirish eslatmasi.
//
// Savdo to'xtamaydi: chek yozilgandan KEYIN, har partiya uchun bir marta
// so'raladi. «Yo'q» deyilsa, o'sha partiya uchun qayta so'ralmaydi.
//   p.batch_notice = { old_key, new_key, old_cost, new_cost, price, at, sale_id }
//   p.batch_asked  = oxirgi javob berilgan partiya kaliti
// ---------------------------------------------------------------------
import { nextCost } from './costLayers.js';

const first = (p) => p.cost_layers?.[0] || null;
const key = (l) => `${l.at || ''}|${l.ref ?? ''}|${Math.round((Number(l.c) || 0) * 100)}`;

// Chekdan oldin: har mahsulotning birinchi partiyasi.
export function batchesBefore(data) {
  const m = new Map();
  for (const p of data.products || []) if (!p.is_deleted && p.cost_layers?.length > 1) m.set(p, { ...first(p) });
  return m;
}

export function markEndedBatches(before, saleId) {
  const out = [];
  for (const [p, old] of before) {
    const now = first(p);
    if (!now || !(Number(p.sale_price) > 0) || !(Number(p.quantity) > 0)) continue;
    const old_key = key(old);
    // Tannarxi bir xil bo'lsa, narx haqida so'rash shart emas.
    if (p.cost_layers.some((l) => key(l) === old_key) || Math.abs(Number(now.c) - Number(old.c)) < 1 || p.batch_asked === old_key) continue;
    const waiting = openNotice(p);
    p.batch_notice = { old_key, new_key: key(now), old_cost: waiting ? waiting.old_cost : Number(old.c), new_cost: Number(now.c), price: Math.round(Number(p.sale_price)), at: new Date().toISOString(), sale_id: saleId };
    out.push(p);
  }
  return out;
}

// Mol qaytib eski partiya tiklansa yoki narx boshqa joyda o'zgartirilsa, eslatma kerak emas.
export function openNotice(p) {
  const n = p.batch_notice;
  if (!n || p.is_deleted || !(Number(p.quantity) > 0) || n.price !== Math.round(Number(p.sale_price) || 0)) return null;
  return !(p.cost_layers || []).some((l) => key(l) === n.old_key) && Math.abs(nextCost(p) - n.old_cost) >= 1 ? n : null;
}
export const batchRow = (p) => {
  const n = p.batch_notice;
  return { id: p.id, name: p.name, brand: p.brand || '', unit: p.unit || 'dona', qty: Number(p.quantity) || 0, sale_price: Number(p.sale_price) || 0, old_cost: Math.round(n.old_cost), new_cost: Math.round(nextCost(p)), at: n.at };
};
export const openNotices = (data) => (data.products || []).filter(openNotice).map(batchRow);

export function answerNotice(p) {
  if (p.batch_notice) p.batch_asked = p.batch_notice.old_key;
  p.batch_notice = null;
}
