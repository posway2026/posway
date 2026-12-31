// ---------------------------------------------------------------------
// (2026-12-30) CHEKNING TO'LOV TURINI O'ZGARTIRISH — adashib «Naqd» bosilgan,
// aslida karta, QR yoki qarz bo'lgan (yoki aksincha).
//
// Mahsulot, narx va chek summasi o'zgarmaydi: faqat pul qayerda turgani.
// Kassa, qarz, foyda va hisobotlar shu chekning o'zidan hisoblanadi, shuning
// uchun yangi yozuv qo'shilmaydi — chek to'g'rilanadi, izi payment_changes'da.
// Sana — sotilgan (dastavkada to'langan) kun: to'lov o'sha kuni bo'lgan.
//
// Mijoz qarzini KEYIN to'lasa — bu yerdan emas, Mijozlar → to'lov qabul qilish.
// ---------------------------------------------------------------------
import { cardParts, cleanQr, findWallet, partText, recordTax, walletBalances, walletName } from './wallets.js';

const n = (v) => Number(v || 0) || 0;
const som = (v) => `${String(Math.round(n(v))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`;
const paidAt = (sale) => sale.settled_at || sale.created_at;

export function payBlock(sale) {
  if (!sale) return 'Chek topilmadi';
  if (sale.is_manual_debt) return "Bu qo'lda yozilgan eski qarz";
  if (sale.payment_status === 'pending' || n(sale.pending_amount) > 0) return "To'lovi hali belgilanmagan dastavka. «To'lovni belgilash»ni bosing.";
  if (sale.fully_returned || n(sale.total_amount) <= 0) return "Bu chekda to'lov yo'q";
  if (Array.isArray(sale.return_history) && sale.return_history.length) return "Bu chekdan mahsulot qaytarilgan, to'lovini o'zgartirib bo'lmaydi";
  if (sale.debt_closed_at || n(sale.debt_remaining ?? sale.debt_amount) !== n(sale.debt_amount)) return "Bu chekning qarzidan to'lov qilingan, to'lovini o'zgartirib bo'lmaydi";
  if (Math.abs(n(sale.paid_naqd) + n(sale.paid_karta) + n(sale.debt_amount) - n(sale.total_amount)) >= 1) return "Bu eski chekning to'lovi to'liq yozilmagan, o'zgartirib bo'lmaydi";
  return null;
}

// Naqd sanalib, kassa yopilgandan keyin naqd o'zgarsa — odam bilib qilsin.
export const closedAfter = (data, sale) => (data.cash_closes || []).map((c) => c.created_at).filter((at) => new Date(at) > new Date(paidAt(sale))).sort().pop() || null;

export function payText(data, s) {
  return [
    n(s.paid_naqd) > 0 ? `naqd ${som(s.paid_naqd)}` : '',
    ...cardParts(data, s).map((p) => `${partText(p)} ${som(p.amount)}`),
    n(s.debt_amount) > 0 ? `qarz ${som(s.debt_amount)}` : '',
  ].filter(Boolean).join(', ');
}

export function changePayment(data, saleId, input, { by, can }) {
  const sale = (data.sales || []).find((s) => Number(s.id) === Number(saleId));
  if (!sale) return { status: 404, error: 'Chek topilmadi' };
  const why = payBlock(sale);
  if (why) return { error: why };

  const total = Math.round(n(sale.total_amount));
  const naqd = Math.max(0, Math.round(n(input.paid_naqd)));
  const karta = Math.max(0, Math.round(n(input.paid_karta)));
  if (naqd + karta > total) return { error: `To'lov chek summasidan oshib ketdi: ${som(naqd + karta)}, chek ${som(total)}` };
  const q = cleanQr(data, input.paid_qr, karta);
  if (q.error) return { error: q.error };
  const qr = q.qr || {};
  const debt = total - naqd - karta;

  let customer = sale.customer_id ? (data.customers || []).find((c) => Number(c.id) === Number(sale.customer_id)) : null;
  if (input.customer_id && Number(input.customer_id) !== Number(sale.customer_id)) {
    if (sale.customer_id) return { error: "Chek boshqa mijozga yozilgan. Avval «Boshqa mijozga o'tkazish»ni bosing." };
    customer = (data.customers || []).find((c) => Number(c.id) === Number(input.customer_id) && !c.is_deleted);
    if (!customer) return { error: 'Mijoz topilmadi' };
  }
  if (debt > 0 && (!customer || customer.is_deleted)) return { error: `${som(debt)} qarzga qolmoqda. Kimning qarzi ekanini tanlang.` };
  if (debt > 0 && !can('nasiya')) return { status: 403, error: "Qarzga (nasiya) sotishga ruxsatingiz yo'q" };

  const old = { paid_naqd: n(sale.paid_naqd), paid_karta: n(sale.paid_karta), qr: { ...(sale.qr || {}) }, debt_amount: n(sale.debt_amount) };
  const keys = [...new Set([...Object.keys(old.qr), ...Object.keys(qr)])];
  const changed = keys.filter((k) => n(old.qr[k]) !== n(qr[k]));
  const due = debt > 0 && input.due_date ? String(input.due_date).slice(0, 10) : null;
  if (naqd === old.paid_naqd && karta === old.paid_karta && !changed.length) return { error: "To'lov o'zgarmadi" };

  // QR hisobidagi pul kartaga o'tkazib bo'lingan bo'lsa, u yerdan olib bo'lmaydi.
  const taxOf = (k) => (data.cash_movements || []).filter((m) => m.wallet === k && m.auto_tax && Number(m.auto_tax.sale_id) === Number(sale.id));
  const have = walletBalances(data);
  for (const k of changed) {
    const newTax = Math.round((n(qr[k]) * n(findWallet(data, k)?.tax)) / 100);
    const left = n(have[k]) - n(old.qr[k]) + taxOf(k).reduce((s, m) => s + n(m.amount), 0) + n(qr[k]) - newTax;
    if (n(qr[k]) < n(old.qr[k]) && left < 0) return { error: `${walletName(data, k)} hisobida pul yetmaydi: bu chekning puli kartaga o'tkazilgan yoki ishlatilgan. Avval Kassa harakatida o'sha o'tkazmani o'chiring.` };
  }
  const closed = closedAfter(data, sale);
  if (closed && naqd !== old.paid_naqd && !input.confirm) {
    return { status: 409, need_confirm: true, closed_at: closed, error: `Bu chekdan keyin kassa yopilgan. O'zgartirsangiz, hozirgi naqd ${naqd > old.paid_naqd ? "ko'payadi" : 'kamayadi'}: ${som(Math.abs(naqd - old.paid_naqd))}. Yopilgan kundagi yozuv o'zgarmaydi. Agar o'sha farqni «Kassa tuzatish» bilan tenglagan bo'lsangiz, davom etmang.` };
  }

  // ---- Shu yerdan boshlab o'zgartiramiz ----
  const before = payText(data, sale);
  const now = new Date().toISOString();
  const drop = new Set(changed.flatMap(taxOf).map((m) => m.id));
  if (drop.size) data.cash_movements = data.cash_movements.filter((m) => !drop.has(m.id));
  recordTax(data, Object.fromEntries(changed.filter((k) => n(qr[k]) > 0).map((k) => [k, qr[k]])), { sale_id: sale.id, by, at: paidAt(sale) });

  sale.paid_naqd = naqd;
  sale.paid_karta = karta;
  sale.paid_amount = naqd + karta;
  if (Object.keys(qr).length) sale.qr = qr; else delete sale.qr;
  sale.debt_amount = debt;
  sale.debt_remaining = debt;
  sale.due_date = debt > 0 ? due || sale.due_date || null : null;
  sale.payment_type = debt > 0 ? 'qarz' : naqd > 0 && karta > 0 ? 'aralash' : karta > 0 ? 'karta' : 'naqd';
  const newCustomer = customer && !sale.customer_id;
  if (customer) sale.customer_id = customer.id;
  if (sale.settlement) {
    Object.assign(sale.settlement, { naqd, karta, nasiya: debt });
    if (sale.qr) sale.settlement.qr = { ...qr }; else delete sale.settlement.qr;
  }
  for (const m of data.stock_movements || []) {
    if (m.source_type !== 'sale' || Number(m.source_id) !== Number(sale.id)) continue;
    if (m.type === 'sotuv') m.payment_type = sale.payment_type;
    if (newCustomer) m.customer_name = customer.full_name;
  }
  const after = payText(data, sale);
  if (!Array.isArray(sale.payment_changes)) sale.payment_changes = [];
  sale.payment_changes.push({ at: now, by, before, after, naqd: naqd - old.paid_naqd });
  return { sale, before, after, customer, more_debt: debt > old.debt_amount };
}
