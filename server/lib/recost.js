// ---------------------------------------------------------------------
// (2027-01-02) Kirim tuzatildi yoki bekor qilindi, lekin o'sha partiyadan bir
// qismi allaqachon chiqib ketgan (sotilgan, yaroqsiz, yo'qolgan). Shu chiqqan
// donalarning tannarxi ham to'g'rilanadi. Aks holda kassadagi pul o'zgaradi-yu,
// foyda eski tannarxda qolib, boylik bilan foyda bir-biriga mos kelmaydi.
//   recostEntry(data, ref, c) — shu kirimdan chiqqan hamma dona yangi tannarxda;
//   swapEntry(data, product, ref, subs) — kirim kamaydi: uning o'rniga boshqa
//     partiyadan olingan bo'laklar (subs) sotilganga, sotilgani esa o'sha joyga.
// ---------------------------------------------------------------------
import { piecesUnit, piecesValue } from './costLayers.js';
import { liveProduct } from './productMerge.js';

const EPS = 1e-6;
const num = (v) => Number(v) || 0;
const arr = (v) => (Array.isArray(v) ? v : []);
const r2 = (n) => Math.round(num(n) * 100) / 100;
const r6 = (n) => Math.round(num(n) * 1e6) / 1e6;

// Chiqib ketgan mollar yozuvlari, eng yangisidan. Har birida cost_layers va unit_cost bor.
function outgoing(data) {
  const sales = new Map(arr(data.sales).map((s) => [Number(s.id), s]));
  const rows = [];
  for (const it of arr(data.sale_items)) {
    const sale = sales.get(Number(it.sale_id));
    if (sale && Array.isArray(it.cost_layers)) rows.push({ row: it, sale });
  }
  rows.reverse();
  for (const l of [...arr(data.stock_losses)].reverse()) if (Array.isArray(l.cost_layers) && !arr(l.found).length) rows.push({ row: l });
  for (const w of [...arr(data.stock_writeoffs)].reverse()) if (Array.isArray(w.cost_layers)) rows.push({ row: w });
  return rows;
}

// Yozuvdagi bo'laklar ro'yxatlari: mahsulotning o'zi yoki kombo ichidagi mollar.
function lists(row) {
  return [{ product_id: row.product_id, get: () => row.cost_layers, set: (x) => { row.cost_layers = x; } },
    ...row.cost_layers.flatMap((p) => arr(p.parts).map((x) => ({ product_id: x.product_id, get: () => x.pieces, set: (y) => { x.pieces = y; } })))];
}

function refresh({ row, sale }) {
  for (const p of row.cost_layers) if (arr(p.parts).length && num(p.q) > EPS) p.c = p.parts.reduce((s, x) => s + piecesValue(x.pieces), 0) / p.q;
  const before = num(row.unit_cost) * num(row.quantity);
  row.unit_cost = piecesUnit(row.cost_layers, row.unit_cost);
  if (row.total_cost !== undefined) row.total_cost = row.unit_cost * num(row.quantity);
  if (!sale) return;
  sale.cost_amount = Math.max(0, r2(num(sale.cost_amount) + num(row.unit_cost) * num(row.quantity) - before));
  sale.margin = r2(num(sale.total_amount) - sale.cost_amount);
}

const isRef = (x, ref) => x.ref != null && Number(x.ref) === Number(ref);

export function recostEntry(data, ref, cost) {
  for (const o of outgoing(data)) {
    let hit = false;
    for (const l of lists(o.row)) for (const x of l.get()) if (isRef(x, ref) && Math.abs(num(x.c) - cost) >= 0.005) { x.c = cost; delete x.usd; hit = true; }
    if (hit) refresh(o);
  }
}

export function swapEntry(data, product, ref, subs) {
  const pool = subs.filter((x) => !isRef(x, ref) && num(x.q) > EPS).map((x) => ({ ...x }));
  if (!pool.length) return;
  for (const o of outgoing(data)) {
    let hit = false;
    for (const l of lists(o.row)) {
      if (!pool.length || liveProduct(data, l.product_id) !== product) continue;
      const next = [];
      for (const x of l.get()) {
        if (!isRef(x, ref)) { next.push(x); continue; }
        let left = num(x.q);
        while (left > EPS && pool.length) {
          const q = r6(Math.min(left, pool[0].q));
          next.push({ ...pool[0], q });
          pool[0].q = r6(pool[0].q - q);
          if (pool[0].q <= EPS) pool.shift();
          left = r6(left - q);
          hit = true;
        }
        if (left > EPS) next.push({ ...x, q: left });
      }
      if (hit) l.set(next);
    }
    if (hit) refresh(o);
    if (!pool.length) return;
  }
}
