// ---------------------------------------------------------------------
// (2026-12-13) Sotuvni qaytarish (to'liq yoki qisman) — bitta umumiy joy.
// Ilgari faqat routes/sales.js'dagi DELETE /sales/:id ichida edi; endi bot
// buyurtmasini bekor qilish (yig'ib qo'yilgan, to'lovi kutilayotgan chek)
// ham AYNAN shu funksiyadan foydalanadi — hisob ikki joyda ikki xil
// bo'lib qolmasin. Kod o'zgartirilmasdan ko'chirildi.
//
// Natija: { error, status } yoki { writtenOff, isFullReturn, refunded,
// returnedSummary, wasPendingDelivery, cancelSnapshot }.
// Chaqiruvchi writeData() va mijozga xabarni o'zi qiladi.
// ---------------------------------------------------------------------

import { processReturnItems, computeItemsValue, computeReturnFinancials, applyReturnToSale, logRefundMovements, snapshotPaid, computeInflowRemoved, refreshSaleCost } from './returns.js';

export function performSaleReturn(data, sale, opts = {}, user = null) {
  const allItems = data.sale_items.filter((item) => item.sale_id == sale.id);
  const requestedIds = Array.isArray(opts.returnItemIds)
    ? opts.returnItemIds.map(Number)
    : allItems.map((i) => i.id);
  const itemsToReturn = allItems.filter((i) => requestedIds.includes(i.id));
  const remainingItems = allItems.filter((i) => !requestedIds.includes(i.id));
  const isFullReturn = remainingItems.length === 0;

  if (sale.fully_returned || allItems.length === 0) {
    return { status: 400, error: sale.is_manual_debt
      ? "Bu eski qarz yozuvi — mahsuloti yo'q. Xato bo'lsa Mijozlar → Tarix → «Xato — o'chirish»."
      : "Bu chekdagi hamma mahsulot allaqachon qaytarilgan" };
  }
  if (itemsToReturn.length === 0) {
    return { status: 400, error: 'Qaytarish uchun kamida bitta mahsulot tanlang' };
  }

  const itemConditions = (opts.itemConditions && typeof opts.itemConditions === 'object' && opts.itemConditions) || {};
  const now = new Date().toISOString();
  const customerName = sale.customer_id ? data.customers.find((c) => c.id == sale.customer_id)?.full_name || null : null;
  const wasPendingDelivery = sale.payment_status === 'pending';
  const cancelSnapshot = { id: sale.id, customer_id: sale.customer_id, total_amount: Number(sale.total_amount || 0) };

  // MUHIM: avval PUL hisob-kitobini (o'zgartirmasdan) tekshiramiz, faqat
  // shundan keyingina omborni o'zgartiruvchi processReturnItems() chaqiriladi
  // — aks holda 400 bilan to'xtasak ham ombor allaqachon o'zgargan bo'lardi
  // (readData() jonli obyekt qaytaradi).
  const { returnedSubtotal, returnedCost } = computeItemsValue(data, itemsToReturn);
  const financials = computeReturnFinancials(sale, returnedSubtotal, returnedCost);
  const paidBefore = snapshotPaid(sale);

  const refundInput = (opts.refund && typeof opts.refund === 'object' && opts.refund) || {};
  const refund = { naqd: Math.max(0, Number(refundInput.naqd) || 0), karta: Math.max(0, Number(refundInput.karta) || 0) };
  const providedRefund = refund.naqd + refund.karta;

  if (financials.remainderNeedingRefund > 0 && Math.abs(providedRefund - financials.remainderNeedingRefund) > 1) {
    return {
      status: 400,
      error: `Mijoz bu mahsulot(lar) uchun allaqachon ${Math.round(financials.remainderNeedingRefund).toLocaleString('uz-UZ')} so'm to'lagan — qaytarishni yakunlash uchun buni naqd/karta bo'yicha qanday qaytarib berganingizni ko'rsating.`,
      remainderNeedingRefund: financials.remainderNeedingRefund,
    };
  }

  const { writtenOff, returnedSummary } = processReturnItems(data, {
    saleItems: itemsToReturn,
    itemConditions,
    customerName,
    performedBy: user?.full_name,
    saleId: sale.id,
    now,
    restockNote: "Sotuv qaytarildi — qoldiqqa qaytarildi",
    writeoffNote: 'Sotuv qaytarildi — mahsulot yaroqsiz, hisobdan chiqarildi',
    writeoffReason: 'qaytarish_yaroqsiz',
  });

  const totalBefore = Number(sale.total_amount || 0);
  const { refundNaqd, refundKarta } = applyReturnToSale(sale, financials, refund);
  // Sotuv yozuvidan (kirim tomonidan) qancha ayrilganini kassa hisobi uchun saqlaymiz.
  // (2026-12-08) Chek endi o'chirilmaydi — to'liq qaytsa ham saqlanadi,
  // shuning uchun "qanchaga kamaydi" har doim chekning o'zidan hisoblanadi.
  const removed = computeInflowRemoved(paidBefore, sale, false);

  if (refundNaqd > 0 || refundKarta > 0 || removed.naqd > 0 || removed.karta > 0) {
    const refundNote = `Chek #${sale.id}${customerName ? ' — ' + customerName : ''} qaytarildi: ${returnedSummary.map((r) => `${r.product_name} x${r.quantity}`).join(', ')}`;
    logRefundMovements(data, { refundNaqd, refundKarta, removed, note: refundNote, user });
  }

  // (2026-12-08) Chek HECH QACHON o'chirilmaydi — mijoz tarixida nima olgani,
  // nima qaytargani to'liq saqlanadi. To'liq qaytarilsa: bandlar chekdan
  // olinadi (qaytgan mol tarixda narxi bilan qoladi), summalar 0 bo'ladi,
  // chek "to'liq qaytarilgan" deb belgilanadi.
  const returnedIds = new Set(itemsToReturn.map((i) => i.id));
  data.sale_items = data.sale_items.filter((item) => !(item.sale_id == sale.id && returnedIds.has(item.id)));
  refreshSaleCost(data, sale);
  if (isFullReturn) {
    sale.fully_returned = true;
    sale.fully_returned_at = now;
    if (sale.payment_status === 'pending') {
      sale.payment_status = 'cancelled';
      sale.pending_amount = 0;
    }
  }
  if (!Array.isArray(sale.return_history)) sale.return_history = [];
  sale.return_history.push({
    at: now,
    by: user?.full_name || null,
    kind: isFullReturn ? 'full_return' : 'partial_return',
    items: returnedSummary,
    returnedValue: financials.returnedValue,
    discountShare: financials.discountShare,
    refund: { naqd: refundNaqd, karta: refundKarta },
    // Chekda to'liq ko'rsatish uchun: summa qanchadan qanchaga tushdi va
    // qaytgan qiymat qayerdan yopildi.
    total_before: totalBefore,
    total_after: Number(sale.total_amount || 0),
    from_debt: financials.amountFromDebt,
    from_pending: financials.amountFromPending,
  });

  return { writtenOff, isFullReturn, refunded: { naqd: refundNaqd, karta: refundKarta }, returnedSummary, wasPendingDelivery, cancelSnapshot };
}
