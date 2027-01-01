// ---------------------------------------------------------------------
// Do'konning joriy holati (kassa, qarz, bugungi sotuv, ombor) hisobi —
// BITTA umumiy joyda.
//
// Avval bu hisob faqat routes/reports.js ichidagi /dashboard'da edi. Endi
// Telegram bot (va keyinchalik PDF hisobot) ham aynan shu funksiyadan
// foydalanadi — shunda ilova ekranidagi va botdagi raqamlar hech qachon
// bir-biridan farq qilib qolmaydi (hisob-kitob aniqligi eng muhim talab).
//
// Kassadagi naqd/karta hisobi endi lib/cashbook.js'da (Kunlik kassa yopish
// bilan umumiy) — u yerda qaytarilgan pul ikki marta ayirilmasligi
// ta'minlangan. Qolgan ko'rsatkichlar avvalgi /dashboard mantig'idan
// so'zma-so'z ko'chirilgan.
// ---------------------------------------------------------------------

import { computeCashPosition } from './cashbook.js';
import { cardParts, walletRows } from './wallets.js';
import { manualDebtCollections } from './profit.js';
import { currentView } from './workStart.js';
import { isLow } from './lowRule.js';
import { saleSplit } from './returns.js';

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

// whole: ish boshlangan kunning kassa chekida o'sha kungi hamma savdo ko'rinsin.
export function computeShopSnapshot(data, { whole = false } = {}) {
  const { start: todayStart, end: todayEnd } = getPeriodRange('daily');
  const { start: monthStart, end: monthEnd } = getPeriodRange('monthly');

  const currentSales = Array.isArray(data.sales) ? data.sales : [];
  const currentSaleItems = Array.isArray(data.sale_items) ? data.sale_items : [];

  // (2026-12-08) Eski qarz kiritilishi savdo emas; uning to'lovi esa
  // to'langan kunning savdosi (naqd/karta bo'yicha).
  // Savdo ish boshlash kunidan sanaladi; kassa va qarzlar esa to'liq hisobdan.
  const newSales = whole ? currentSales : currentView(data).sales;
  const todaySalesArr = newSales.filter((s) => !s.is_manual_debt && !s.fully_returned).filter((s) => {
    const d = new Date(s.created_at);
    return d >= todayStart && d <= todayEnd;
  });
  const monthSalesArr = newSales.filter((s) => !s.is_manual_debt && !s.fully_returned).filter((s) => {
    const d = new Date(s.created_at);
    return d >= monthStart && d <= monthEnd;
  });

  // Umumiy qarzdorlik — har bir sotuvning debt_remaining (joriy, FIFO
  // to'lovlar orqali yangilanib boruvchi qoldiq) yig'indisi.
  const totalDebt = currentSales.reduce((sum, s) => sum + Number(s.debt_remaining ?? s.debt_amount ?? 0), 0);

  // O'chirilgan (is_deleted) mahsulotlar sanoqqa kirmaydi — aks holda
  // "Kam qolgan mahsulot" soni ro'yxatdagidan ko'p chiqib qolardi.
  const activeProducts = (data.products || []).filter((p) => !p.is_deleted);
  const lowStockCount = activeProducts.filter(isLow).length;

  const currentSaleIds = new Set(newSales.filter((s) => !s.archived).map((s) => Number(s.id)));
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
  const todayOld = manualDebtCollections(data, todayStart, todayEnd);
  const monthOld = manualDebtCollections(data, monthStart, monthEnd);
  const sumOld = (list, method) => list.filter((e) => !method || e.method === method).reduce((s, e) => s + e.amount, 0);
  const todaySplit = todaySalesArr.map(saleSplit);
  const todayCash = todaySplit.reduce((s, x) => s + x.naqd, 0) + sumOld(todayOld, 'naqd');
  // Naqd bo'lmagan pul: karta va har bir QR hisob alohida.
  const byWay = {};
  todaySalesArr.forEach((s, i) => { for (const p of cardParts(data, s, todaySplit[i].karta)) byWay[p.key] = (byWay[p.key] || 0) + p.amount; });
  for (const e of todayOld) if (e.method === 'karta') byWay[e.wallet || 'karta'] = (byWay[e.wallet || 'karta'] || 0) + e.amount;
  const todayCard = byWay.karta || 0;
  const wallets = walletRows(data);
  const todayDebt = todaySplit.reduce((s, x) => s + x.qarz, 0);

  // (17/28) Kassada real qancha naqt/karta pul borligi — barcha davr
  // bo'yicha. Hisob lib/cashbook.js'da (Kunlik kassa yopish bilan bir xil).
  const { cashOnHand, cardOnHand } = computeCashPosition(data);

  return {
    todaySales: { total: todaySalesArr.reduce((s, x) => s + Number(x.total_amount || 0), 0) + sumOld(todayOld), count: todaySalesArr.length, oldDebtCollected: sumOld(todayOld) },
    todayBreakdown: { naqd: todayCash, karta: todayCard, qr: wallets.map((w) => ({ key: w.key, name: w.name, amount: byWay[w.key] || 0 })), qarz: todayDebt },
    cashOnHand,
    cardOnHand,
    wallets,
    monthSales: { total: monthSalesArr.reduce((s, x) => s + Number(x.total_amount || 0), 0) + sumOld(monthOld), count: monthSalesArr.length, oldDebtCollected: sumOld(monthOld) },
    totalDebt,
    lowStockCount,
    productTypeCount: activeProducts.length,
    productUnitCount: activeProducts.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0),
    topProducts,
  };
}
