import { cardParts, walletIcon } from './wallets.js';
// (2026-12-22) Chekda to'lov turi: naqd, karta, nasiya. Qarz keyin yopilgan
// bo'lsa ham nasiyaga olingani va qachon to'langani ko'rinib turadi.
// Chop etilgan chek, PDF va «Ko'rish» oynasi — hammasi shu qatorlardan foydalanadi.
const n = (v) => Number(v || 0) || 0;
const day = (iso) => {
  const s = String(iso || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.split('-').reverse().join('.');
  const d = new Date(new Date(s).getTime() + 5 * 3600 * 1000);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10).split('-').reverse().join('.');
};

export function paymentLines(sale, money) {
  const out = [];
  const debt = n(sale.debt_amount);
  const left = n(sale.debt_remaining ?? sale.debt_amount);
  if (n(sale.paid_naqd) > 0) out.push({ icon: '💵', label: "Naqd to'langan", value: money(sale.paid_naqd) });
  for (const p of cardParts(sale)) out.push({ icon: walletIcon(p.key), label: `${p.name} to'langan`, value: money(p.amount) });
  if (debt > 0) {
    out.push({ icon: '📒', label: 'Nasiyaga olingan', value: money(debt) });
    if (left <= 0) {
      out.push(sale.debt_resolution === 'forgiven'
        ? { icon: '✅', label: 'Nasiya yopilgan', value: day(sale.debt_closed_at) }
        : { icon: '✅', label: "Nasiya to'liq to'langan", value: day(sale.debt_paid_at || sale.debt_closed_at) });
    } else {
      if (debt - left > 0) out.push({ icon: '✅', label: "Nasiyadan to'langan", value: money(debt - left) });
      out.push({ icon: '❗', label: "Qarz qoldig'i", value: money(left), danger: true });
      if (sale.due_date) out.push({ icon: '📅', label: "To'lash muddati", value: day(sale.due_date) });
    }
  }
  return out;
}

// Chekdagi brend: nomining o'zida yozilgan bo'lsa takrorlanmaydi.
export function saleBrand(it) {
  const b = String(it?.brand || '').trim();
  return b && !String(it.product_name || '').toLowerCase().includes(b.toLowerCase()) ? b : '';
}

// Kombo nomi yonida ichidagilari: «Moy + filtr (Moy ×1, Filtr ×1)».
export function saleItemName(it) {
  const inside = Array.isArray(it?.combo) ? it.combo.map((c) => `${c.name} ×${c.qty_per}`).join(', ') : '';
  return inside ? `${it.product_name} (${inside})` : it?.product_name;
}
