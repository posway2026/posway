import { limitDashboard, detailAllowed } from '../lib/safety.js';
import { Router } from 'express';
import { readData } from '../db/store.js';
import { authRequired, roleRequired, permRequired, ensurePerm, ensureDateAllowed } from '../middleware/auth.js';
import { computeShopSnapshot, getPeriodRange, TASHKENT_OFFSET_MS } from '../lib/snapshot.js';
import { walletName } from '../lib/wallets.js';
import { computeDashboardDetail } from '../lib/dashboardDetail.js';
import { profitSheet } from '../lib/profitSheet.js';
import { lossRange, lossSheet } from '../lib/lossSheet.js';
import { archiveView, currentView, workStart } from '../lib/workStart.js';
import { firstArchived } from '../lib/yearArchive.js';
import { computeProfit } from '../lib/profit.js';
import { movementText } from '../lib/cashbook.js';
import { lossSummary } from '../lib/stockLosses.js';
import { renderFullReportPdf, fullReportFileName } from '../lib/fullReportPdf.js';

const router = Router();

// (Telegram bot bilan umumiy) Hisob-kitob lib/snapshot.js'ga ko'chirildi —
// bot ham, bu sahifa ham aynan bir xil funksiyadan foydalanadi.
router.get('/dashboard', authRequired, (req, res) => {
  res.json(limitDashboard(computeShopSnapshot(readData()), req.user));
});

// Bosh sahifa kartalari bosilganda — raqam nimadan tashkil topgani.
router.get('/dashboard-detail/:kind', authRequired, (req, res) => {
  if (!detailAllowed(req.params.kind, req.user)) return res.status(403).json({ error: "Bu bo'limni ko'rishga ruxsatingiz yo'q" });
  const detail = computeDashboardDetail(readData(), req.params.kind);
  if (!detail) return res.status(404).json({ error: "Bunday bo'lim yo'q" });
  res.json(detail);
});

// Umumiy (to'liq) hisobot — Posway ishlatila boshlangan kundan bugungacha
// hamma narsa, tekshiruvlar bilan, PDF ko'rinishida (lib/fullReport.js).
// Faqat do'kon egasi (admin) uchun.
router.get('/full-pdf', authRequired, permRequired('hisobot'), async (req, res) => {
  try {
    const { buffer } = await renderFullReportPdf(readData());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fullReportFileName().replace(/[^\x20-\x7e]/g, '')}"`);
    res.send(buffer);
  } catch (err) {
    console.log(`❌ Umumiy hisobot PDF xatosi: ${err.message}`);
    res.status(500).json({ error: "Hisobotni tayyorlashda xato: " + err.message });
  }
});

router.get('/daily', authRequired, permRequired('hisobot'), (req, res) => {
  const data = currentView(readData());
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 14);
  const recent = data.sales.filter((s) => !s.is_manual_debt && new Date(s.created_at) >= cutoff);
  const byDay = {};
  for (const s of recent) {
    const day = new Date(Date.parse(s.created_at) + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
    byDay[day] = (byDay[day] || 0) + s.total_amount;
  }
  const rows = Object.entries(byDay)
    .map(([day, total]) => ({ day, total }))
    .sort((a, b) => a.day.localeCompare(b.day));
  res.json(rows);
});

router.get('/profit', authRequired, permRequired('hisobot'), (req, res) => {
  const { period = 'daily', from, to } = req.query;
  // (2027-01-01) Ish boshlash kunidan keyingi hisob; arxiv=1 — tayyorgarlik davri.
  const begun = workStart(readData());
  const archive = !!begun && req.query.arxiv === '1';
  const data = archive ? archiveView(readData()) : currentView(readData());
  // (2026-12-09) Hisobotlar sahifasidagi BITTA sana filtri (Dan/Gacha) endi
  // foyda hisobotiga ham ta'sir qiladi: from/to — Toshkent kunlari
  // (YYYY-MM-DD). Berilmasa — eski period (daily/monthly/yearly) ishlaydi.
  let range;
  const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (isDay(from) && isDay(to)) {
    const [a, b] = from <= to ? [from, to] : [to, from];
    range = {
      start: new Date(new Date(`${a}T00:00:00.000Z`).getTime() - TASHKENT_OFFSET_MS),
      end: new Date(new Date(`${b}T23:59:59.999Z`).getTime() - TASHKENT_OFFSET_MS),
    };
  } else {
    range = getPeriodRange(period);
  }
  const { start, end } = range;

  const salesInPeriod = (data.sales || []).filter((sale) => {
    const saleDate = new Date(sale.created_at);
    return saleDate >= start && saleDate <= end;
  });

  // (2026-12-08) Eski qarz kiritilgan kuni savdo emas — to'langan kuni
  // savdoga qo'shiladi (foydasiz). Pastda profit.manualCollected qo'shiladi.
  const totalSalesReal = salesInPeriod.filter((s) => !s.is_manual_debt).reduce((sum, sale) => sum + Number(sale.total_amount || 0), 0);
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

  // (2026-12-08) Real foyda endi BITTA qoida bilan (lib/profit.js): pul
  // qaysi kuni tushsa, o'sha kuni "tushgan pul × chekning foyda ulushi"
  // real foydaga o'tadi. Qarzga/dastavkaga sotilgan kun minusga tushmaydi,
  // qarz to'langanda esa butun summa emas, faqat foyda qismi qo'shiladi.
  // Real (butun davr) + Kutilayotgan = Jami marja — har doim.
  const profit = computeProfit(data, start, end);
  const realizedMargin = profit.realizedMargin;
  const kassaFoyda = Math.round((realizedMargin - totalExpenses) * 100) / 100;
  // "Kutilayotgan foyda" — TANLANGAN DAVRGA BOG'LIQ EMAS, har doim joriy holat.
  const kutilayotganFoyda = profit.kutilayotganFoyda;
  // Shu davr cheklarining to'liq foydasi (savdo − tan narx), eski qarzlarsiz.
  const periodMargin = salesInPeriod.filter((s) => !s.is_manual_debt).reduce((sum, s) => sum + Number(s.margin || 0), 0);
  // Shu davrda to'langan eski qarzlar — Jami savdoga qo'shiladi, foydaga emas.
  const manualDebtInPeriod = profit.manualCollected;
  // (2026-12-09) "Jami savdo" endi sahifaning boshqa joylaridagi bilan BIR
  // XIL: faqat shu davrda yozilgan cheklar. To'langan eski qarz alohida
  // (manualDebtInPeriod) ko'rsatiladi — avval Jami savdoga qo'shilib,
  // pastdagi "Jami savdo" bilan farq qilib chalg'itardi.
  const totalSales = Math.round(totalSalesReal * 100) / 100;
  const totalSalesWithOldDebt = Math.round((totalSalesReal + manualDebtInPeriod) * 100) / 100;
  // "Jami xarajat" qaysi yozuvlardan iboratligi — bosilganda ro'yxat ochiladi.
  const expenses = expensesInPeriod
    .map((m) => ({
      id: m.id,
      date_time: m.date_time || m.created_at,
      category: m.category || '',
      description: movementText(m),
      payment_method: m.wallet ? walletName(data, m.wallet) : m.payment_method || 'naqd',
      recorded_by: m.recorded_by || '',
      amount: Number(m.amount || 0),
    }))
    .sort((x, y) => new Date(y.date_time) - new Date(x.date_time));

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

  const sheet = profitSheet(data, start, end, { realizedMargin, totalExpenses });
  const lossIn = lossRange(begun, archive, start, end);
  sheet.loss = lossSheet(data, lossIn, sheet.profit);

  res.json({
    work_start: begun ? { at: begun.at, archive, first: archiveView(readData()).sales.filter((s) => !s.is_manual_debt).reduce((m, s) => (s.created_at < m ? s.created_at : m), firstArchived(readData()) || begun.at) } : null,
    period,
    start: start.toISOString(),
    end: end.toISOString(),
    totalSales,
    totalCost,
    totalExpenses,
    netProfit,
    kassaFoyda,
    kutilayotganFoyda,
    realizedMargin,
    realizedRevenue: profit.realizedRevenue,
    realizedCost: profit.realizedCost,
    periodMargin,
    manualDebtInPeriod,
    // (2026-12-10) Yaroqsiz / yo'qolgan / topilgan tovar shu davrda — faqat
    // ombor qiymatiga ta'sir qiladi (savdo, kassa, foyda o'zgarmaydi).
    losses: lossSummary(data, lossIn.start, lossIn.end),
    check: {
      realizedAllTime: profit.realizedAllTime,
      kutilayotgan: profit.kutilayotganFoyda,
      totalMargin: profit.totalMarginAll,
      ok: Math.abs(profit.checkDiff) < 1,
    },
    lossDebtSales,
    salesCount: salesInPeriod.filter((s) => !s.is_manual_debt).length,
    expenseCount: expensesInPeriod.length,
    expenses,
    totalSalesWithOldDebt,
    sheet,
  });
});

export default router;
