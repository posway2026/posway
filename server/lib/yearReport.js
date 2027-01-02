// ---------------------------------------------------------------------
// (2027-01-02) YILLIK HISOBOT (PDF). Sonlar Hisobotlar sahifasi bilan bir xil
// formuladan: lib/profitSheet.js, lib/lossSheet.js, lib/workStart.js.
// `data` — arxivi bilan birga berilishi kerak (lib/yearArchive.js fullView).
// ---------------------------------------------------------------------
import { branchName, isMultiBranch } from '../db/store.js';
import { localDateTime } from './fullReport.js';
import { lossRange, lossSheet } from './lossSheet.js';
import { GRAY, RED, money, openPdf, qty } from './pdfKit.js';
import { computeProfit } from './profit.js';
import { profitSheet } from './profitSheet.js';
import { shopName } from './shopInfo.js';
import { TASHKENT_OFFSET_MS } from './snapshot.js';
import { archiveView, currentView, statement, workStart } from './workStart.js';

const n = (v) => Number(v || 0) || 0;
const arr = (x) => (Array.isArray(x) ? x : []);
const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
const at = (y, m) => new Date(Date.UTC(y, m, 1) - TASHKENT_OFFSET_MS);
const day = (iso) => localDateTime(iso).slice(0, 10);

// Davr hisobi: Hisobotlar sahifasidagi «Foyda varag'i» bilan bir xil.
function period(source, start, end, archive) {
  const data = archive ? archiveView(source) : currentView(source);
  const inside = (v) => { const t = Date.parse(v || 0); return t >= start.getTime() && t <= end.getTime(); };
  const spent = arr(data.cash_movements).filter((m) => inside(m.date_time || m.created_at) && !m.is_inventory);
  const sheet = profitSheet(data, start, end, { realizedMargin: computeProfit(data, start, end).realizedMargin, totalExpenses: spent.reduce((s, m) => s + n(m.amount), 0) });
  return { ...sheet, loss: lossSheet(data, lossRange(workStart(source), archive, start, end), sheet.profit), spent, sales: arr(data.sales).filter((s) => !s.is_manual_debt && inside(s.created_at)) };
}

export function buildYear(data, year) {
  const begun = workStart(data);
  const start = at(year, 0);
  const end = new Date(at(year + 1, 0) - 1);
  // Yil butunlay ish boshlashdan oldin bo'lsa — tayyorgarlik davri hisobi.
  const archive = !!begun && Date.parse(begun.at) > end.getTime();
  const all = period(data, start, end, archive);
  const months = MONTHS.map((name, i) => {
    const from = at(year, i);
    if (from > new Date()) return null;
    const p = period(data, from, new Date(at(year, i + 1) - 1), archive);
    return p.sales.length || p.revenue || p.expenses || p.profit || p.loss.total ? { name, count: p.sales.length, revenue: p.revenue, cost: p.cost, expenses: p.expenses, profit: p.profit, loss: p.loss.total } : null;
  }).filter(Boolean);
  const spend = new Map();
  for (const m of all.spent) spend.set(m.category || 'Boshqa', n(spend.get(m.category || 'Boshqa')) + n(m.amount));
  const names = new Map(arr(data.customers).map((c) => [n(c.id), c.full_name]));
  const buyers = new Map();
  for (const s of all.sales) { if (!s.customer_id) continue; const b = buyers.get(n(s.customer_id)) || { name: names.get(n(s.customer_id)) || '', count: 0, total: 0 }; b.count += 1; b.total += n(s.total_amount); buyers.set(n(s.customer_id), b); }
  const entry = arr(data.meta?.year_closed).find((a) => n(a.year) === year) || null;
  return {
    year, start, end, archive, begun: begun && !archive && Date.parse(begun.at) > start.getTime() ? begun.at : null, total: all, months,
    spend: [...spend].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount),
    buyers: [...buyers.values()].sort((a, b) => b.total - a.total), closing: entry ? { at: entry.at, ...entry.statement } : { at: new Date().toISOString(), ...statement(data) },
  };
}

export const yearFileName = (year) => `Posway-yillik-hisobot-${isMultiBranch() ? `${branchName().replace(/[^\p{L}\p{N}]+/gu, '-')}-` : ''}${year}.pdf`;

export async function renderYearPdf(data, year) {
  const y = buildYear(data, year);
  const t = y.total;
  const { doc, fonts, W, h1, para, table, finish } = await openPdf(`Posway — ${year} yil hisoboti`);
  const right = (title, width) => ({ title, width, align: 'right' });
  const sum = (label) => ({ bold: true, fill: '#f3f4f6', ...label });

  doc.font('B').fontSize(18).text(`${shopName(data) || 'Posway'} — ${year} yil hisoboti`, { width: W });
  if (isMultiBranch()) para(`Filial: ${branchName()}`, { size: 13 });
  para(`Tuzilgan vaqt: ${localDateTime(new Date().toISOString())}`, { size: 10 });
  if (y.archive) para("Bu yil ish boshlash kunidan oldin: tayyorgarlik davri hisobi.", { size: 10, color: GRAY });
  if (y.begun) para(`Savdo va foyda ish boshlash kunidan (${day(y.begun)}) hisoblangan.`, { size: 10, color: GRAY });
  if (!fonts) para("Diqqat: maxsus shrift yuklanmadi, ba'zi harflar noto'g'ri chiqishi mumkin.", { color: RED });

  h1('1. Yil yakuni');
  table([{ title: "Ko'rsatkich", width: 3 }, right("Summa, so'm", 2)], [
    [`Savdo (${t.sales.length} ta chek)`, money(t.revenue)],
    ['Sotilgan mahsulotning tan narxi', `-${money(t.cost)}`],
    ['Xarajatlar', `-${money(t.expenses)}`],
    sum({ cells: ['FOYDA', money(t.profit)] }),
    ...(t.loss.total ? [...t.loss.rows.map((x) => [`Zarar: ${x.name}`, money(-x.amount)]), sum({ cells: ['Zarardan keyin qolgani', money(t.loss.left)] })] : []),
  ], { size: 11 });
  if (t.waiting || t.earlier) para(`Foydadan ${money(t.waiting)} so'm shu yil cheklari bo'yicha hali olinmagan. Oldingi yil qarzlaridan tushgan foyda: ${money(t.earlier)} so'm. Qo'lga tekkani: ${money(t.real)} so'm.`, { color: GRAY });

  h1('2. Oylar');
  table([{ title: 'Oy', width: 1.6 }, right('Chek', 0.8), right('Savdo', 2), right('Tan narx', 2), right('Xarajat', 1.7), right('Foyda', 1.8), right('Zarar', 1.4)], [
    ...y.months.map((m) => [m.name, m.count, money(m.revenue), money(m.cost), money(m.expenses), money(m.profit), money(m.loss)]),
    sum({ cells: ['JAMI', t.sales.length, money(t.revenue), money(t.cost), money(t.expenses), money(t.profit), money(t.loss.total)] }),
  ], { size: 9 });
  para("Har oy alohida yaxlitlanadi: oylar yig'indisi jamidan bir necha so'mga farq qilishi mumkin.", { size: 8, color: GRAY });

  h1('3. Xarajatlar');
  if (y.spend.length) table([{ title: 'Turi', width: 3 }, right("Summa, so'm", 2)], [...y.spend.map((x) => [x.name, money(x.amount)]), sum({ cells: ['JAMI', money(t.expenses)] })], { size: 10 });
  else para("Xarajat yo'q.");

  h1('4. Mahsulotlar (foydasi bo\'yicha)');
  table([{ title: '#', width: 0.5 }, { title: 'Mahsulot', width: 4 }, right('Soni', 1.2), right('Savdo', 1.8), right('Tan narx', 1.8), right('Foyda', 1.8)], [
    ...t.products.map((p, i) => [i + 1, `${p.name}${p.brand ? ` — ${p.brand}` : ''}`, `${qty(p.qty)} ${p.unit}`, money(p.revenue), money(p.cost), money(p.profit)]),
    sum({ cells: ['', 'JAMI (xarajatdan oldin)', '', money(t.revenue), money(t.cost), money(t.revenue - t.cost)] }),
  ], { size: 8.5 });

  h1('5. Mijozlar (xaridi bo\'yicha)');
  if (y.buyers.length) table([{ title: '#', width: 0.5 }, { title: 'Mijoz', width: 4 }, right('Chek', 1), right("Xaridi, so'm", 2)], y.buyers.map((b, i) => [i + 1, b.name, b.count, money(b.total)]), { size: 9 });
  else para("Mijoz nomiga yozilgan chek yo'q.");

  const c = y.closing;
  h1(`6. Qolganlar (${day(c.at)} holati)`);
  table([{ title: 'Nima', width: 3 }, right("Summa, so'm", 2)], [
    [`Do'kondagi mahsulot, tan narxda (${c.types} xil)`, money(c.stock)],
    ...c.cash.map((x) => [x.name, money(x.amount)]),
    ['Mijozlar qarzi', money(c.customer_debt)],
    ...(c.delivery ? [['Dastavkada kutilayotgan pul', money(c.delivery)]] : []),
    ...(c.prepaid_total ? [["Ta'minotchida turgan pulim", money(c.prepaid_total)]] : []),
    ["Ta'minotchilarga qarzim", `-${money(c.supplier_debt)}`],
    sum({ cells: ['Sof boyligim', money(c.net)] }),
  ], { size: 10 });

  h1('7. Qarzdor mijozlar');
  if (c.customers.length) table([{ title: 'Mijoz', width: 4 }, right("Qarzi, so'm", 2)], [...c.customers.map((x) => [x.name, money(x.amount)]), sum({ cells: ['JAMI', money(c.customer_debt)] })], { size: 10 });
  else para("Qarzdor mijoz yo'q.");

  h1("8. Ta'minotchilarga qarzim");
  if (c.suppliers.length) table([{ title: "Ta'minotchi", width: 4 }, right("Qarzim, so'm", 2)], [...c.suppliers.map((x) => [x.name, money(x.amount)]), sum({ cells: ['JAMI', money(c.supplier_debt)] })], { size: 10 });
  else para("Ta'minotchiga qarz yo'q.");

  return { buffer: await finish(`${shopName(data) ? `${shopName(data)} • ` : ''}Posway ${year} yil hisoboti`), year: y };
}
