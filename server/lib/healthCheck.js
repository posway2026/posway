// (2026-12-25) Hisob o'zaro mos keladimi: FAQAT tekshiradi, hech narsani o'zgartirmaydi.
import { allBranches, branchData } from '../db/store.js';

const num = (v) => Number(v) || 0;
const near = (a, b) => Math.abs(a - b) < 0.01;
export function healthCheck() {
  return allBranches().map((b) => {
    const d = branchData(b.id);
    const products = (d.products || []).filter((p) => !p.is_deleted && !p.merged_into);
    const sales = d.sales || [];
    const ids = new Set(sales.map((s) => Number(s.id)));
    const problems = [];
    const add = (text, list, name) => { if (list.length) problems.push({ text, n: list.length, sample: list.slice(0, 5).map(name) }); };
    const pn = (p) => p.name;
    add("Qoldig'i noldan past mahsulot", products.filter((p) => num(p.quantity) < -0.001), pn);
    add("Joylardagi soni umumiy qoldiqqa teng emas", products.filter((p) => p.stock && typeof p.stock === 'object' && !near(Object.values(p.stock).reduce((s, x) => s + num(x), 0), num(p.quantity))), pn);
    add("Partiyalardagi soni qoldiqqa teng emas", products.filter((p) => num(p.quantity) > 0 && p.cost_layers?.length && !near(p.cost_layers.reduce((s, l) => s + num(l.q), 0), num(p.quantity))), pn);
    add("Sotish narxi tannarxdan past", products.filter((p) => num(p.quantity) > 0 && num(p.sale_price) > 0 && num(p.sale_price) < num(p.costPrice)), pn);
    add("Qarzi chek summasidan katta yoki noldan past", sales.filter((s) => num(s.debt_remaining) < -0.5 || num(s.debt_remaining) > num(s.total_amount) + 0.5), (s) => `Chek #${s.id}`);
    add("Cheki yo'q sotuv qatori", (d.sale_items || []).filter((i) => !ids.has(Number(i.sale_id))), (i) => `Chek #${i.sale_id}`);
    return { branch: b.name, products: products.length, sales: sales.length, customers: (d.customers || []).filter((c) => !c.is_deleted).length, problems };
  });
}
