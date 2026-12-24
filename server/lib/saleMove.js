// (2026-12-24) Chekni keyin mijozga o'tkazish (yoki adashib yozilgan mijozni
// to'g'rilash). Faqat to'liq naqd/karta to'langan chek: kassa, qoldiq, savdo,
// foyda va hech kimning qarzi o'zgarmaydi — faqat chek kimniki ekani.
export function moveBlock(sale) {
  if (!sale) return 'Chek topilmadi';
  if (sale.is_manual_debt) return "Bu — qo'lda yozilgan eski qarz, uni o'tkazib bo'lmaydi";
  if (sale.payment_status === 'pending' || Number(sale.pending_amount || 0) > 0) return "To'lovi hali belgilanmagan dastavka. Avval to'lovni belgilang.";
  const hist = Array.isArray(sale.return_history) ? sale.return_history : [];
  const hadDebt = Number(sale.debt_amount || 0) > 0 || Number(sale.debt_remaining || 0) > 0 || sale.debt_closed_at || hist.some((h) => Number(h.from_debt) > 0);
  if (hadDebt) return "Bu chekda nasiya bo'lgan. Avval chekni qaytaring (vozvrat), keyin to'g'ri mijozga qayta soting.";
  if (sale.fully_returned || (Number(sale.total_amount || 0) <= 0 && hist.length > 0)) return "Bu chek to'liq qaytarilgan";
  return null;
}

export function moveSale(data, saleId, customerId, byName) {
  const sale = (data.sales || []).find((s) => Number(s.id) === Number(saleId));
  if (!sale) return { status: 404, error: 'Chek topilmadi' };
  const why = moveBlock(sale);
  if (why) return { error: why };
  const to = (data.customers || []).find((c) => Number(c.id) === Number(customerId) && !c.is_deleted);
  if (!to) return { error: 'Mijozni tanlang' };
  const fromId = sale.customer_id ? Number(sale.customer_id) : null;
  if (fromId === Number(to.id)) return { error: `Bu chek allaqachon ${to.full_name}ga yozilgan` };
  const from = fromId ? data.customers.find((c) => Number(c.id) === fromId) : null;
  if (!Array.isArray(sale.customer_moves)) sale.customer_moves = [];
  sale.customer_moves.push({ from_id: fromId, from_name: from?.full_name || null, to_id: to.id, to_name: to.full_name, by: byName, at: new Date().toISOString() });
  sale.customer_id = to.id;
  // Harakatlar jurnalida mijoz nomi matn bo'lib turadi — shu chekniki yangilanadi.
  for (const m of data.stock_movements || []) if (m.source_type === 'sale' && Number(m.source_id) === Number(sale.id)) m.customer_name = to.full_name;
  return { sale, from, to };
}
