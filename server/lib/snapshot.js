// ---------------------------------------------------------------------
// Do'konning joriy holati (kassa, qarz, bugungi sotuv, ombor) hisobi —
// BITTA umumiy joyda.
//
// Avval bu hisob faqat routes/reports.js ichidagi /dashboard'da edi. Endi
// Telegram bot (va keyinchalik PDF hisobot) ham aynan shu funksiyadan
// foydalanadi — shunda ilova ekranidagi va botdagi raqamlar hech qachon
// bir-biridan farq qilib qolmaydi (hisob-kitob aniqligi eng muhim talab).
//
// MUHIM: formulalar routes/reports.js'dagi avvalgi /dashboard mantig'idan
// so'zma-so'z ko'chirilgan, o'zgartirilmagan.
// ---------------------------------------------------------------------

// Do'kon Toshkentda joylashgan (UTC+5, yozgi vaqtga o'tish yo'q).
// Render kabi hosting serverlari odatda UTC vaqt zonasida ishlaydi, shuning
// uchun "bugungi kun"ni server vaqtiga qarab hisoblasak, tunning boshlanish
// qismida (00:00-04:59 mahalliy vaqt) yozilgan yozuvlar noto'g'ri kunga
// tushib qolishi mumkin edi. Shu sababli kun chegaralarini doim Toshkent
// vaqtida hisoblaymiz.
export const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;

export function getPeriodRange(period = 'daily') {
  // Hozirgi vaqtni Toshkent vaqtiga "siljitib" olamiz, shunda UTC
  // metodlar (setUTCHours va h.k.) aslida mahalliy kunni hisoblaydi.
  const nowLocal = new Date(Date.now() + TASHKENT_OFFSET_MS);
  const startLocal = new Date(nowLocal);
  const endLocal = new Date(nowLocal);

  if (period === 'monthly') {
    startLocal.setUTCDate(1);
    startLocal.setUTCHours(0, 0, 0, 0);
    endLocal.setUTCMonth(endLocal.getUTCMonth() + 1, 0);
    endLocal.setUTCHours(23, 59, 59, 999);
  } else if (period === 'yearly') {
    startLocal.setUTCMonth(0, 1);
    startLocal.setUTCHours(0, 0, 0, 0);
    endLocal.setUTCMonth(11, 31);
    endLocal.setUTCHours(23, 59, 59, 999);
  } else {
    startLocal.setUTCHours(0, 0, 0, 0);
    endLocal.setUTCHours(23, 59, 59, 999);
  }

  // Mahalliy chegaralarni haqiqiy UTC vaqtiga qaytaramiz (taqqoslash uchun).
  const start = new Date(startLocal.getTime() - TASHKENT_OFFSET_MS);
  const end = new Date(endLocal.getTime() - TASHKENT_OFFSET_MS);

  return { start, end };
}

export function computeShopSnapshot(data) {
  const { start: todayStart, end: todayEnd } = getPeriodRange('daily');
  const { start: monthStart, end: monthEnd } = getPeriodRange('monthly');

  const currentSales = Array.isArray(data.sales) ? data.sales : [];
  const currentSaleItems = Array.isArray(data.sale_items) ? data.sale_items : [];
  const currentSaleIds = new Set(currentSales.map((s) => Number(s.id)));

  const todaySalesArr = currentSales.filter((s) => {
    const d = new Date(s.created_at);
    return d >= todayStart && d <= todayEnd;
  });
  const monthSalesArr = currentSales.filter((s) => {
    const d = new Date(s.created_at);
    return d >= monthStart && d <= monthEnd;
  });

  // Umumiy qarzdorlik — har bir sotuvning debt_remaining (joriy, FIFO
  // to'lovlar orqali yangilanib boruvchi qoldiq) yig'indisi.
  const totalDebt = currentSales.reduce((sum, s) => sum + Number(s.debt_remaining ?? s.debt_amount ?? 0), 0);

  const lowStockCount = (data.products || []).filter((p) => Number(p.quantity || 0) <= Number(p.min_quantity || 0)).length;

  const validSaleItems = currentSaleItems.filter((it) => currentSaleIds.has(Number(it.sale_id)));
  const productAgg = {};
  for (const it of validSaleItems) {
    const productId = Number(it.product_id);
    const quantity = Number(it.quantity || 0);
    const totalPrice = Number(it.total_price || 0);
    if (!productAgg[productId]) productAgg[productId] = { product_name: it.product_name, total_qty: 0, total_sum: 0 };
    productAgg[productId].total_qty += quantity;
    productAgg[productId].total_sum += totalPrice;
  }

  const topProducts = Object.values(productAgg)
    .sort((a, b) => b.total_qty - a.total_qty)
    .slice(0, 5);

  // (34) Aralash to'lov: har bir sotuvning paid_naqd/paid_karta maydonlarini
  // to'g'ridan-to'g'ri yig'amiz.
  const todayCash = todaySalesArr.reduce((s, x) => s + Number(x.paid_naqd || 0), 0);
  const todayCard = todaySalesArr.reduce((s, x) => s + Number(x.paid_karta || 0), 0);
  const todayDebt = todaySalesArr.reduce((s, x) => s + Number(x.debt_amount || 0), 0);

  // (17/28) Kassada real qancha naqt/karta pul borligi — barcha davr
  // bo'yicha: savdodan kelgan pul + qarz to'lovlaridan kelgan pul −
  // xarajatlar (shu jumladan kirimga ketgan pul) − ta'minotchilarga
  // to'lovlar (bekor qilinganlari hisobga olinmaydi).
  const allSales = currentSales;
  const allCashMovements = Array.isArray(data.cash_movements) ? data.cash_movements : [];
  const allDebtPayments = Array.isArray(data.debt_payments) ? data.debt_payments : [];
  const allSupplierPayments = (Array.isArray(data.supplier_debt_payments) ? data.supplier_debt_payments : [])
    .filter((p) => !p.cancelled);

  const cashIn = allSales.reduce((s, x) => s + Number(x.paid_naqd || 0), 0)
    + allDebtPayments.filter((p) => (p.payment_method || 'naqd') === 'naqd').reduce((s, p) => s + Number(p.amount || 0), 0);
  const cashOut = allCashMovements.filter((m) => (m.payment_method || 'naqd') === 'naqd').reduce((s, m) => s + Number(m.amount || 0), 0)
    + allSupplierPayments.filter((p) => (p.payment_method || 'naqd') === 'naqd').reduce((s, p) => s + Number(p.amount || 0), 0);
  const cashOnHand = cashIn - cashOut;

  const cardIn = allSales.reduce((s, x) => s + Number(x.paid_karta || 0), 0)
    + allDebtPayments.filter((p) => p.payment_method === 'karta').reduce((s, p) => s + Number(p.amount || 0), 0);
  const cardOut = allCashMovements.filter((m) => m.payment_method === 'karta').reduce((s, m) => s + Number(m.amount || 0), 0)
    + allSupplierPayments.filter((p) => p.payment_method === 'karta').reduce((s, p) => s + Number(p.amount || 0), 0);
  const cardOnHand = cardIn - cardOut;

  return {
    todaySales: { total: todaySalesArr.reduce((s, x) => s + Number(x.total_amount || 0), 0), count: todaySalesArr.length },
    todayBreakdown: { naqd: todayCash, karta: todayCard, qarz: todayDebt },
    cashOnHand,
    cardOnHand,
    monthSales: { total: monthSalesArr.reduce((s, x) => s + Number(x.total_amount || 0), 0), count: monthSalesArr.length },
    totalDebt,
    lowStockCount,
    productTypeCount: (data.products || []).length,
    productUnitCount: (data.products || []).reduce((sum, p) => sum + (Number(p.quantity) || 0), 0),
    topProducts,
  };
}
