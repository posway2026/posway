// ---------------------------------------------------------------------
// (2026-12-31) FOYDA VARAG'I: ekrandagi ustun qo'lda qo'shib-ayirilganda ham
// so'migacha to'g'ri chiqadi. Qoida o'zgarmagan (lib/profit.js), bu faqat yoyib
// ko'rsatish:
//   savdo − tan narx − xarajat = foyda
//   foyda − hali olinmagan (qarzda) + oldingi qarzlardan tushgani = qo'lga tekkan foyda
// ---------------------------------------------------------------------
import { debtPaymentEvents, saleCollectionEvents, saleMargin } from './profit.js';
import { currentView } from './workStart.js';
import { itemPieces } from './returns.js';
import { piecesValue } from './costLayers.js';

const n = (v) => Number(v || 0) || 0;

const part = (total, w) => { const all = w.reduce((s, x) => s + x, 0); return w.map((x) => (all > 0 ? (total * x) / all : total / w.length)); };

// Butun sonni ulushlarga bo'ladi: bo'laklar yig'indisi aynan `total`.
function share(total, weights) {
  if (!weights.length) return [];
  const raw = part(total, weights);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left -= 1) out[order[k][1]] += 1;
  return out;
}

export function profitSheet(source, start, end, { realizedMargin, totalExpenses }) {
  const data = currentView(source);
  const from = start.getTime();
  const to = end.getTime();
  const inside = (iso) => { const t = Date.parse(iso || 0); return t >= from && t <= to; };
  const sales = (data.sales || []).filter((s) => !s.is_manual_debt);
  const mine = sales.filter((s) => inside(s.created_at));

  const itemsOf = new Map();
  for (const it of data.sale_items || []) {
    const k = Number(it.sale_id);
    if (!itemsOf.has(k)) itemsOf.set(k, []);
    itemsOf.get(k).push(it);
  }
  const names = new Map((data.products || []).map((p) => [Number(p.id), p]));
  const products = new Map();
  let revenueSum = 0;
  for (const s of mine) {
    const total = n(s.total_amount);
    revenueSum += total;
    const items = itemsOf.get(Number(s.id)) || [];
    if (!items.length && !total && !n(s.cost_amount)) continue;
    // Chegirma va tan narx chekning o'z jamisidan bo'linadi.
    const sums = part(total, items.map((it) => Math.max(0, n(it.total_price))));
    const tans = part(n(s.cost_amount), items.map((it) => { const x = itemPieces(it); return Math.max(0, x ? piecesValue(x) : n(it.unit_cost) * n(it.quantity)); }));
    const rows = items.length ? items.map((it, i) => [it, sums[i], tans[i]]) : [[null, total, n(s.cost_amount)]];
    for (const [it, sum, tan] of rows) {
      const p = it && names.get(Number(it.product_id));
      const key = it ? Number(it.product_id) || it.product_name : 0;
      if (!products.has(key)) products.set(key, { name: it ? p?.name || it.product_name : 'Boshqa', brand: p?.brand || '', unit: p?.unit || it?.unit || 'dona', qty: 0, revenue: 0, cost: 0 });
      const r = products.get(key);
      r.qty += it ? n(it.quantity) : 0;
      r.revenue += sum;
      r.cost += tan;
    }
  }

  // Shu davr cheklarining hali tushmagan, oldingi cheklarning shu davrda tushgan foydasi.
  const pays = debtPaymentEvents(data);
  let waitingSum = 0;
  let earlierSum = 0;
  for (const s of sales) {
    const total = n(s.total_amount);
    if (!(total > 0)) continue;
    const got = saleCollectionEvents(s, pays).filter((e) => inside(e.at)).reduce((x, e) => x + e.amount, 0);
    if (inside(s.created_at)) waitingSum += (saleMargin(s) * (total - got)) / total;
    else earlierSum += (saleMargin(s) * got) / total;
  }

  const revenue = Math.round(revenueSum);
  const expenses = Math.round(totalExpenses);
  const real = Math.round(realizedMargin - totalExpenses);
  const waiting = Math.round(waitingSum) || 0;
  const earlier = Math.round(earlierSum) || 0;
  // Faqat tan narxda tiyin bo'ladi (litr, kg, partiya). Yaxlitlash farqi (1-2 so'm)
  // shu qatorga tushadi: qolgan hamma son boshqa sahifalardagi bilan bir xil.
  const profit = real + waiting - earlier;
  const cost = revenue - expenses - profit;
  const list = [...products.values()];
  const sums = share(revenue, list.map((r) => r.revenue));
  const tans = share(cost, list.map((r) => r.cost));
  return {
    revenue, cost, expenses, profit, waiting, earlier, real,
    products: list.map((r, i) => ({ ...r, qty: Math.round(r.qty * 1000) / 1000, revenue: sums[i], cost: tans[i], profit: sums[i] - tans[i] }))
      .sort((a, b) => b.profit - a.profit || a.name.localeCompare(b.name)),
  };
}
