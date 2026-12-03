import { Router } from 'express';
import { readData } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { computeShopSnapshot, getPeriodRange } from '../lib/snapshot.js';
import { computeDashboardDetail } from '../lib/dashboardDetail.js';
import { renderFullReportPdf, fullReportFileName } from '../lib/fullReportPdf.js';

const router = Router();

// (Telegram bot bilan umumiy) Hisob-kitob lib/snapshot.js'ga ko'chirildi —
// bot ham, bu sahifa ham aynan bir xil funksiyadan foydalanadi.
router.get('/dashboard', authRequired, (req, res) => {
  res.json(computeShopSnapshot(readData()));
});

// Bosh sahifa kartalari bosilganda — raqam nimadan tashkil topgani.
router.get('/dashboard-detail/:kind', authRequired, (req, res) => {
  const detail = computeDashboardDetail(readData(), req.params.kind);
  if (!detail) return res.status(404).json({ error: "Bunday bo'lim yo'q" });
  res.json(detail);
});

// Umumiy (to'liq) hisobot — Posway ishlatila boshlangan kundan bugungacha
// hamma narsa, tekshiruvlar bilan, PDF ko'rinishida (lib/fullReport.js).
// Faqat do'kon egasi (admin) uchun.
router.get('/full-pdf', authRequired, roleRequired('admin'), async (req, res) => {
  try {
    const { buffer } = await renderFullReportPdf(readData());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fullReportFileName()}"`);
    res.send(buffer);
  } catch (err) {
    console.log(`❌ Umumiy hisobot PDF xatosi: ${err.message}`);
    res.status(500).json({ error: "Hisobotni tayyorlashda xato: " + err.message });
  }
});

router.get('/daily', authRequired, (req, res) => {
  const data = readData();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 14);
  const recent = data.sales.filter((s) => new Date(s.created_at) >= cutoff);
  const byDay = {};
  for (const s of recent) {
    const day = s.created_at.slice(0, 10);
    byDay[day] = (byDay[day] || 0) + s.total_amount;
  }
  const rows = Object.entries(byDay)
    .map(([day, total]) => ({ day, total }))
    .sort((a, b) => a.day.localeCompare(b.day));
  res.json(rows);
});

router.get('/profit', authRequired, (req, res) => {
  const { period = 'daily' } = req.query;
  const data = readData();
  const { start, end } = getPeriodRange(period);

  const salesInPeriod = (data.sales || []).filter((sale) => {
    const saleDate = new Date(sale.created_at);
    return saleDate >= start && saleDate <= end;
  });

  const totalSales = salesInPeriod.reduce((sum, sale) => sum + Number(sale.total_amount || 0), 0);
  // Tan narx: har bir sotuvning O'ZIGA sotuv paytida qulflab qo'yilgan tan
  // narxidan (sale.cost_amount) olinadi — qaytarishlar bunga allaqachon
  // hisobga olingan. Avval bu yerda mahsulotning HOZIRGI narxi ishlatilardi,
  // shuning uchun kirim narxi o'zgarganda eski kunlarning foydasi ham
  // o'zgarib ketardi.
  const totalCost = salesInPeriod.reduce((sum, sale) => sum + Number(sale.cost_amount || 0), 0);

  // (16) Mahsulot kirimiga (aylanma mablag'ga) ketgan pul xarajat sifatida
  // hisoblanmaydi — chunki tan narx allaqachon yuqorida totalCost orqali
  // har bir sotuvda hisobga olingan. Faqat haqiqiy, qaytmaydigan xarajatlar
  // (maosh, kommunalka va h.k.) "Jami xarajat"ga kiradi.
  const expensesInPeriod = (data.cash_movements || []).filter((item) => {
    const d = new Date(item.date_time || item.created_at || 0);
    return d >= start && d <= end && !item.is_inventory;
  });
  const totalExpenses = expensesInPeriod.reduce((sum, item) => sum + Number(item.amount || 0), 0);

  // (11) Qarzga sotilgan mahsulotning foydasi mijoz qarzni to'lamaguncha
  // "real" hisoblanmaydi. Sotuv vaqtida faqat to'langan qism (paid_amount)
  // real tushum hisoblanadi; qarz to'langan payt (debt_payments) o'sha
  // davrning real foydasiga qo'shiladi, chunki tan narx allaqachon sotuv
  // vaqtida bir marta ayirilgan.
  const naqdKartaRevenue = salesInPeriod
    .filter((s) => s.payment_type !== 'qarz')
    .reduce((sum, s) => sum + Number(s.total_amount || 0), 0);
  const qarzSalesPaidNow = salesInPeriod
    .filter((s) => s.payment_type === 'qarz')
    .reduce((sum, s) => sum + Number(s.paid_amount || 0), 0);
  const debtCollectedInPeriod = (data.debt_payments || [])
    .filter((p) => {
      const d = new Date(p.created_at || 0);
      return d >= start && d <= end;
    })
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const realizedRevenue = naqdKartaRevenue + qarzSalesPaidNow + debtCollectedInPeriod;
  const kassaFoyda = realizedRevenue - totalCost - totalExpenses;

  // (22) "Kutilayotgan foyda" — hali to'lanmagan qarzlar ichida "qulflangan"
  // FOYDA (marja) qismi, qarzning to'liq summasi emas. Har bir sotuv o'z
  // marjasini (margin) va qarz qoldig'ini (debt_remaining) saqlaydi;
  // mijoz qarzni qisman to'lasa ham, mutanosib ravishda marja realizatsiya
  // qilingan hisoblanadi (bu allaqachon debt_remaining orqali /pay
  // endpointida hisobga olingan). Bu ko'rsatkich TANLANGAN DAVRGA
  // BOG'LIQ EMAS — har doim joriy umumiy holatni ko'rsatadi.
  const kutilayotganFoyda = (data.sales || []).reduce((sum, sale) => {
    const debtRemaining = Number(sale.debt_remaining ?? sale.debt_amount ?? 0);
    if (debtRemaining <= 0) return sum;
    const totalAmount = Number(sale.total_amount || 0);
    const margin = Number(sale.margin ?? 0);
    if (totalAmount <= 0) return sum;
    return sum + margin * (debtRemaining / totalAmount);
  }, 0);

  // Diagnostika: qarzi hali yopilmagan va tan narxdan ARZON (zarar bilan)
  // sotilgan savdolar. "Kutilayotgan foyda" manfiy chiqsa, sababi shu
  // ro'yxatdan ko'rinadi — hisob noto'g'ri emas, ma'lumotning o'zi aniq
  // ko'rsatiladi.
  const customersById = new Map((data.customers || []).map((c) => [Number(c.id), c]));
  const lossDebtSales = (data.sales || [])
    .filter((s) => Number(s.debt_remaining ?? s.debt_amount ?? 0) > 0 && Number(s.margin ?? 0) < 0)
    .map((s) => ({
      id: s.id,
      created_at: s.created_at,
      customer_name: customersById.get(Number(s.customer_id))?.full_name || null,
      total_amount: Number(s.total_amount || 0),
      cost_amount: Number(s.cost_amount || 0),
      margin: Number(s.margin || 0),
      debt_remaining: Number(s.debt_remaining ?? s.debt_amount ?? 0),
    }));

  // Eski nom (netProfit) muvofiqlik uchun endi "kassaFoyda" bilan bir xil qiymatni bildiradi.
  const netProfit = kassaFoyda;

  res.json({
    period,
    start: start.toISOString(),
    end: end.toISOString(),
    totalSales,
    totalCost,
    totalExpenses,
    netProfit,
    kassaFoyda,
    kutilayotganFoyda,
    lossDebtSales,
    salesCount: salesInPeriod.length,
    expenseCount: expensesInPeriod.length,
  });
});

export default router;import { Router } from 'express';
import { readData } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { computeShopSnapshot, getPeriodRange } from '../lib/snapshot.js';
import { computeDashboardDetail } from '../lib/dashboardDetail.js';
import { renderFullReportPdf, fullReportFileName } from '../lib/fullReportPdf.js';

const router = Router();

// (Telegram bot bilan umumiy) Hisob-kitob lib/snapshot.js'ga ko'chirildi —
// bot ham, bu sahifa ham aynan bir xil funksiyadan foydalanadi.
router.get('/dashboard', authRequired, (req, res) => {
  res.json(computeShopSnapshot(readData()));
});

// Bosh sahifa kartalari bosilganda — raqam nimadan tashkil topgani.
router.get('/dashboard-detail/:kind', authRequired, (req, res) => {
  const detail = computeDashboardDetail(readData(), req.params.kind);
  if (!detail) return res.status(404).json({ error: "Bunday bo'lim yo'q" });
  res.json(detail);
});

// Umumiy (to'liq) hisobot — Posway ishlatila boshlangan kundan bugungacha
// hamma narsa, tekshiruvlar bilan, PDF ko'rinishida (lib/fullReport.js).
// Faqat do'kon egasi (admin) uchun.
router.get('/full-pdf', authRequired, roleRequired('admin'), async (req, res) => {
  try {
    const { buffer } = await renderFullReportPdf(readData());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fullReportFileName()}"`);
    res.send(buffer);
  } catch (err) {
    console.log(`❌ Umumiy hisobot PDF xatosi: ${err.message}`);
    res.status(500).json({ error: "Hisobotni tayyorlashda xato: " + err.message });
  }
});

router.get('/daily', authRequired, (req, res) => {
  const data = readData();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 14);
  const recent = data.sales.filter((s) => new Date(s.created_at) >= cutoff);
  const byDay = {};
  for (const s of recent) {
    const day = s.created_at.slice(0, 10);
    byDay[day] = (byDay[day] || 0) + s.total_amount;
  }
  const rows = Object.entries(byDay)
    .map(([day, total]) => ({ day, total }))
    .sort((a, b) => a.day.localeCompare(b.day));
  res.json(rows);
});

router.get('/profit', authRequired, (req, res) => {
  const { period = 'daily' } = req.query;
  const data = readData();
  const { start, end } = getPeriodRange(period);

  const salesInPeriod = (data.sales || []).filter((sale) => {
    const saleDate = new Date(sale.created_at);
    return saleDate >= start && saleDate <= end;
  });

  const totalSales = salesInPeriod.reduce((sum, sale) => sum + Number(sale.total_amount || 0), 0);
  // Tan narx: har bir sotuvning O'ZIGA sotuv paytida qulflab qo'yilgan tan
  // narxidan (sale.cost_amount) olinadi — qaytarishlar bunga allaqachon
  // hisobga olingan. Avval bu yerda mahsulotning HOZIRGI narxi ishlatilardi,
  // shuning uchun kirim narxi o'zgarganda eski kunlarning foydasi ham
  // o'zgarib ketardi.
  const totalCost = salesInPeriod.reduce((sum, sale) => sum + Number(sale.cost_amount || 0), 0);

  // (16) Mahsulot kirimiga (aylanma mablag'ga) ketgan pul xarajat sifatida
  // hisoblanmaydi — chunki tan narx allaqachon yuqorida totalCost orqali
  // har bir sotuvda hisobga olingan. Faqat haqiqiy, qaytmaydigan xarajatlar
  // (maosh, kommunalka va h.k.) "Jami xarajat"ga kiradi.
  const expensesInPeriod = (data.cash_movements || []).filter((item) => {
    const d = new Date(item.date_time || item.created_at || 0);
    return d >= start && d <= end && !item.is_inventory;
  });
  const totalExpenses = expensesInPeriod.reduce((sum, item) => sum + Number(item.amount || 0), 0);

  // (11) Qarzga sotilgan mahsulotning foydasi mijoz qarzni to'lamaguncha
  // "real" hisoblanmaydi. Sotuv vaqtida faqat to'langan qism (paid_amount)
  // real tushum hisoblanadi; qarz to'langan payt (debt_payments) o'sha
  // davrning real foydasiga qo'shiladi, chunki tan narx allaqachon sotuv
  // vaqtida bir marta ayirilgan.
  const naqdKartaRevenue = salesInPeriod
    .filter((s) => s.payment_type !== 'qarz')
    .reduce((sum, s) => sum + Number(s.total_amount || 0), 0);
  const qarzSalesPaidNow = salesInPeriod
    .filter((s) => s.payment_type === 'qarz')
    .reduce((sum, s) => sum + Number(s.paid_amount || 0), 0);
  const debtCollectedInPeriod = (data.debt_payments || [])
    .filter((p) => {
      const d = new Date(p.created_at || 0);
      return d >= start && d <= end;
    })
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const realizedRevenue = naqdKartaRevenue + qarzSalesPaidNow + debtCollectedInPeriod;
  const kassaFoyda = realizedRevenue - totalCost - totalExpenses;

  // (22) "Kutilayotgan foyda" — hali to'lanmagan qarzlar ichida "qulflangan"
  // FOYDA (marja) qismi, qarzning to'liq summasi emas. Har bir sotuv o'z
  // marjasini (margin) va qarz qoldig'ini (debt_remaining) saqlaydi;
  // mijoz qarzni qisman to'lasa ham, mutanosib ravishda marja realizatsiya
  // qilingan hisoblanadi (bu allaqachon debt_remaining orqali /pay
  // endpointida hisobga olingan). Bu ko'rsatkich TANLANGAN DAVRGA
  // BOG'LIQ EMAS — har doim joriy umumiy holatni ko'rsatadi.
  const kutilayotganFoyda = (data.sales || []).reduce((sum, sale) => {
    const debtRemaining = Number(sale.debt_remaining ?? sale.debt_amount ?? 0);
    if (debtRemaining <= 0) return sum;
    const totalAmount = Number(sale.total_amount || 0);
    const margin = Number(sale.margin ?? 0);
    if (totalAmount <= 0) return sum;
    return sum + margin * (debtRemaining / totalAmount);
  }, 0);

  // Diagnostika: qarzi hali yopilmagan va tan narxdan ARZON (zarar bilan)
  // sotilgan savdolar. "Kutilayotgan foyda" manfiy chiqsa, sababi shu
  // ro'yxatdan ko'rinadi — hisob noto'g'ri emas, ma'lumotning o'zi aniq
  // ko'rsatiladi.
  const customersById = new Map((data.customers || []).map((c) => [Number(c.id), c]));
  const lossDebtSales = (data.sales || [])
    .filter((s) => Number(s.debt_remaining ?? s.debt_amount ?? 0) > 0 && Number(s.margin ?? 0) < 0)
    .map((s) => ({
      id: s.id,
      created_at: s.created_at,
      customer_name: customersById.get(Number(s.customer_id))?.full_name || null,
      total_amount: Number(s.total_amount || 0),
      cost_amount: Number(s.cost_amount || 0),
      margin: Number(s.margin || 0),
      debt_remaining: Number(s.debt_remaining ?? s.debt_amount ?? 0),
    }));

  // Eski nom (netProfit) muvofiqlik uchun endi "kassaFoyda" bilan bir xil qiymatni bildiradi.
  const netProfit = kassaFoyda;

  res.json({
    period,
    start: start.toISOString(),
    end: end.toISOString(),
    totalSales,
    totalCost,
    totalExpenses,
    netProfit,
    kassaFoyda,
    kutilayotganFoyda,
    lossDebtSales,
    salesCount: salesInPeriod.length,
    expenseCount: expensesInPeriod.length,
  });
});

export default router;
