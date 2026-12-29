// ---------------------------------------------------------------------
// UMUMIY HISOBOTNING PDF KO'RINISHI (qog'ozga chiqarish uchun).
//
// Raqamlarning hammasi lib/fullReport.js'dan tayyor holda keladi — bu fayl
// faqat chizadi. O'zbek (o', g', ʻ) va rus harflari to'g'ri chiqishi uchun
// DejaVu shrifti ishlatiladi: birinchi marta internetdan (jsDelivr) yuklab
// olinadi va server xotirasida saqlanadi. Yuklab bo'lmasa — oddiy shrift
// bilan chiqadi (bunday holda ba'zi harflar buzilishi mumkin, hisobot
// boshida bu haqida yoziladi).
// ---------------------------------------------------------------------

import PDFDocument from 'pdfkit';
import { buildFullReport, localDateTime } from './fullReport.js';
import { shopName } from './shopInfo.js';
import { isMultiBranch, branchName } from '../db/store.js';

const FONT_BASE = 'https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/';
let fontCache = null;

async function loadFonts() {
  if (fontCache) return fontCache;
  try {
    const get = async (name) => {
      // Lokal sinov uchun: shrift fayllari papkasini ko'rsatish mumkin.
      if (process.env.POSWAY_FONT_DIR) {
        const fs = await import('fs');
        return fs.readFileSync(`${process.env.POSWAY_FONT_DIR}/${name}`);
      }
      const res = await fetch(FONT_BASE + name);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    };
    const [regular, bold] = await Promise.all([get('DejaVuSansCondensed.ttf'), get('DejaVuSansCondensed-Bold.ttf')]);
    fontCache = { regular, bold };
  } catch (err) {
    console.log(`⚠️  PDF shrifti yuklanmadi (${err.message}) — oddiy shrift ishlatiladi`);
    return null;
  }
  return fontCache;
}

const money = (n) => {
  const v = Math.round(Number(n || 0));
  return (v < 0 ? '-' : '') + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
};
const qty = (n) => {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
};
const signed = (n) => (Number(n) > 0 ? '+' : '') + qty(n);
const methodLabel = (m) => ({ naqd: 'Naqd', karta: 'Karta', qarz: 'Qarz', nasiya: 'Nasiya', aralash: 'Aralash', kutilmoqda: "To'lov kutilmoqda", qaytarish: 'Mol qaytarildi', boshlangich: "Boshlang'ich qoldiq (to'lovsiz)" }[m] || m || '');

const MARGIN = 36;
const RED = '#b91c1c';
const GREEN = '#15803d';
const GRAY = '#555555';

export async function renderFullReportPdf(data) {
  const report = buildFullReport(data);
  const fonts = await loadFonts();

  const doc = new PDFDocument({ size: 'A4', margin: MARGIN, bufferPages: true, info: { Title: 'Posway — umumiy hisobot' } });
  if (fonts) {
    doc.registerFont('R', fonts.regular);
    doc.registerFont('B', fonts.bold);
  } else {
    doc.registerFont('R', 'Helvetica');
    doc.registerFont('B', 'Helvetica-Bold');
  }
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const W = doc.page.width - MARGIN * 2;
  const bottom = () => doc.page.height - MARGIN - 14;
  const ensure = (h) => { if (doc.y + h > bottom()) doc.addPage(); };

  const h1 = (t) => { ensure(40); doc.moveDown(0.6).font('B').fontSize(15).fillColor('black').text(t, MARGIN, doc.y, { width: W }); doc.moveDown(0.3); };
  const h2 = (t, color = 'black') => { ensure(30); doc.moveDown(0.4).font('B').fontSize(11).fillColor(color).text(t, MARGIN, doc.y, { width: W }); doc.fillColor('black').moveDown(0.15); };
  const para = (t, opts = {}) => { doc.font(opts.bold ? 'B' : 'R').fontSize(opts.size || 9).fillColor(opts.color || 'black').text(t, MARGIN, doc.y, { width: W }); doc.fillColor('black'); };

  // Jadval: cols = [{ title, width (ulush), align }], rows = [[...], ...]
  // row qatorining o'zi { cells, bold, color, fill } bo'lishi ham mumkin.
  function table(cols, rows, { size = 8 } = {}) {
    const totalW = cols.reduce((s, c) => s + c.width, 0);
    const widths = cols.map((c) => (c.width / totalW) * W);
    const pad = 3;
    const drawRow = (cells, { bold = false, color = 'black', fill = null } = {}) => {
      doc.font(bold ? 'B' : 'R').fontSize(size);
      const heights = cells.map((cell, i) => doc.heightOfString(String(cell ?? ''), { width: widths[i] - pad * 2 }));
      const h = Math.max(...heights) + pad * 2;
      if (doc.y + h > bottom()) { doc.addPage(); drawHeader(); doc.font(bold ? 'B' : 'R').fontSize(size); }
      const y = doc.y;
      if (fill) doc.save().rect(MARGIN, y, W, h).fill(fill).restore();
      let x = MARGIN;
      cells.forEach((cell, i) => {
        doc.fillColor(color).text(String(cell ?? ''), x + pad, y + pad, { width: widths[i] - pad * 2, align: cols[i].align || 'left' });
        x += widths[i];
      });
      doc.moveTo(MARGIN, y + h).lineTo(MARGIN + W, y + h).lineWidth(0.4).strokeColor('#bbbbbb').stroke();
      doc.fillColor('black');
      doc.y = y + h;
      doc.x = MARGIN;
    };
    const drawHeader = () => drawRow(cols.map((c) => c.title), { bold: true, fill: '#e8eef7' });
    ensure(30);
    drawHeader();
    for (const row of rows) {
      if (Array.isArray(row)) drawRow(row);
      else drawRow(row.cells, row);
    }
    doc.moveDown(0.3);
  }

  // ================= 1. SARLAVHA VA UMUMIY HOLAT =================
  doc.font('B').fontSize(18).text(`${shopName(data) || 'Posway'} — umumiy hisobot`, { width: W });
  if (isMultiBranch()) para(`Filial: ${branchName()}`, { size: 13 });
  para(`Tuzilgan vaqt: ${localDateTime(report.generatedAt)} (Toshkent vaqti)`, { size: 10 });
  para(`Davr: ${report.periodStart ? localDateTime(report.periodStart) : '—'} dan shu kungacha (hamma yozuvlar)`, { size: 10 });
  if (!fonts) para("Diqqat: maxsus shrift yuklanmadi — ba'zi harflar noto'g'ri chiqishi mumkin.", { color: RED });

  const s = report.summary;
  h1('1. Umumiy holat');
  table([{ title: "Ko'rsatkich", width: 3 }, { title: "Summa / son", width: 2, align: 'right' }], [
    ['Kassadagi naqd pul', money(s.cashOnHand) + " so'm"],
    ['Kartadagi pul', money(s.cardOnHand) + " so'm"],
    ...s.wallets.map((w) => [`${w.name} hisobida`, money(w.amount) + " so'm"]),
    ['Mijozlarning jami qarzi (bizga)', money(s.customerDebt) + " so'm"],
    ["Ta'minotchilarga qarzimiz", money(s.supplierDebt) + " so'm"],
    ['Ombordagi mahsulot turlari', String(s.productTypes)],
    ['Ombordagi jami birlik', qty(s.unitCount)],
    ['Ombor qiymati (tan narxda)', money(s.stockCostValue) + " so'm"],
    ['Ombor qiymati (sotuv narxida)', money(s.stockSaleValue) + " so'm"],
    ['Jami savdo cheklari soni / summasi', `${s.salesCount} ta / ${money(s.salesTotal)} so'm`],
    ...(s.manualCount > 0 ? [["Qo'lda yozilgan eski qarzlar (savdo emas)", `${s.manualCount} ta / ${money(s.manualTotal)} so'm`]] : []),
    ...(s.pendingCount > 0 ? [["Dastavka: to'lovi kutilayotgan", `${s.pendingCount} ta / ${money(s.pendingTotal)} so'm`]] : []),
    ...(s.lossTotals && (s.lossTotals.yaroqsizQty > 0 || s.lossTotals.yoqolganQty > 0) ? [
      ['Yaroqsiz chiqarilgan (tan narxda)', `${qty(s.lossTotals.yaroqsizQty)} / ${money(s.lossTotals.yaroqsizSum)} so'm`],
      ["Yo'qolgan, hali topilmagan (tan narxda)", `${qty(s.lossTotals.openQty)} / ${money(s.lossTotals.openSum)} so'm`],
    ] : []),
  ], { size: 10 });

  // ================= 2. TEKSHIRUVLAR =================
  h1('2. Hisob-kitob tekshiruvi');
  para("Har bir raqam ikki xil yo'l bilan hisoblanib solishtirildi. \"Mos\" — ikkalasi bir xil chiqdi.", { color: GRAY });
  doc.moveDown(0.2);
  table([{ title: 'Tekshiruv', width: 5 }, { title: 'Kutilgan', width: 2, align: 'right' }, { title: 'Hisoblangan', width: 2, align: 'right' }, { title: 'Natija', width: 2 }],
    report.checks.map((c) => ({
      cells: [c.title + (c.note ? `\n${c.note}` : ''), c.count ? String(c.expected) : money(c.expected), c.count ? String(c.actual) : money(c.actual), c.ok ? '✓ Mos' : `✗ Farq: ${c.count ? c.diff : money(c.diff)}`],
      color: c.ok ? GREEN : RED, bold: !c.ok,
    })), { size: 9 });

  // ================= 3. KASSA =================
  h1('3. Kassa: pul qayerdan keldi, qayerga ketdi');
  for (const [title, lines, total] of [['Naqd pul', report.cash.naqd, s.cashOnHand], ['Karta', report.cash.karta, s.cardOnHand], ...s.wallets.map((w) => [w.name, w.lines, w.amount])]) {
    h2(title);
    table([{ title: 'Qator', width: 4 }, { title: "So'm", width: 2, align: 'right' }], [
      ...lines.map((l) => [l.label, money(l.amount)]),
      { cells: ['Hozir bor', money(total)], bold: true, fill: '#f3f4f6' },
    ], { size: 9 });
  }

  // ================= 4. MAHSULOTLAR RO'YXATI =================
  h1("4. Mahsulotlar — hozirgi qoldiq va narxlar");
  // Joylar (do'kon/ombor) bo'yicha jami.
  if ((report.locations || []).length > 0) {
    table([
      { title: 'Joy', width: 3 }, { title: 'Mahsulot turi', width: 1.6, align: 'right' }, { title: 'Jami birlik', width: 1.6, align: 'right' },
      { title: 'Qiymat (tan)', width: 2, align: 'right' }, { title: 'Qiymat (sotuv)', width: 2, align: 'right' },
    ], [
      ...report.locations.map((l) => [l.name, l.productTypes, qty(l.unitCount), money(l.stockCostValue), money(l.stockSaleValue)]),
      { cells: ['JAMI', '', qty(report.locations.reduce((a, l) => a + l.unitCount, 0)), money(report.locations.reduce((a, l) => a + l.stockCostValue, 0)), money(report.locations.reduce((a, l) => a + l.stockSaleValue, 0))], bold: true, fill: '#f3f4f6' },
    ], { size: 9 });
  }
  table([
    { title: '#', width: 0.6 }, { title: 'Mahsulot', width: 4 }, { title: 'Qoldiq', width: 1.3, align: 'right' },
    { title: 'Tan narx', width: 1.5, align: 'right' }, { title: 'Sotuv narx', width: 1.5, align: 'right' },
    { title: 'Qiymat (tan)', width: 1.8, align: 'right' }, { title: 'Qiymat (sotuv)', width: 1.8, align: 'right' },
  ], [
    ...report.products.filter((p) => !p.deleted).map((p, i) => [
      i + 1, `${p.name}${p.brand ? ' — ' + p.brand : ''}`,
      `${qty(p.quantity)} ${p.unit}${(p.byLocation || []).length > 1 ? '\n' + p.byLocation.map((b) => `${b.name}: ${qty(b.quantity)}`).join('\n') : ''}`,
      money(p.cost), money(p.price), money(p.stockCostValue), money(p.stockSaleValue),
    ]),
    { cells: ['', 'JAMI', qty(s.unitCount), '', '', money(s.stockCostValue), money(s.stockSaleValue)], bold: true, fill: '#f3f4f6' },
  ]);

  // ================= 4.1 YO'QOTISHLAR (2026-12-10) =================
  if ((report.losses || []).length > 0) {
    const L = s.lossTotals;
    h1("4.1 Yo'qotishlar: yaroqsiz va yo'qolgan mahsulot");
    para("Sanashda Posway'dagidan kam chiqqan mahsulot. Faqat ombor qiymatidan (tan narxda) ayirilgan — savdo, kassa va foydaga ta'sir qilmaydi.", { color: GRAY });
    doc.moveDown(0.2);
    table([{ title: "Ko'rsatkich", width: 3 }, { title: 'Soni', width: 1.3, align: 'right' }, { title: "Tan narxda, so'm", width: 2, align: 'right' }], [
      ['Yaroqsiz chiqarilgan', qty(L.yaroqsizQty), money(L.yaroqsizSum)],
      ["Yo'qolgan (jami)", qty(L.yoqolganQty), money(L.yoqolganSum)],
      ["  shundan topilib qaytgan", qty(L.topildiQty), money(L.topildiSum)],
      { cells: ["  hali topilmagan", qty(L.openQty), money(L.openSum)], bold: true },
      { cells: ['Jami yo\'qotish (yaroqsiz + topilmagan)', qty(L.yaroqsizQty + L.openQty), money(L.yaroqsizSum + L.openSum)], bold: true, fill: '#f3f4f6' },
    ], { size: 9 });
    table([
      { title: 'Sana', width: 1.6 }, { title: 'Mahsulot', width: 3 }, { title: 'Sabab', width: 1.4 }, { title: 'Soni', width: 0.8, align: 'right' },
      { title: 'Tan narx', width: 1.3, align: 'right' }, { title: 'Summa', width: 1.4, align: 'right' }, { title: 'Holat / izoh', width: 3 },
    ], report.losses.slice().reverse().map((l) => {
      const foundText = (l.found || []).map((f) => `topildi ${qty(f.quantity)} — ${localDateTime(f.created_at)}${f.performed_by ? ' (' + f.performed_by + ')' : ''}`).join('\n');
      const status = l.reason === 'yaroqsiz' ? 'Yaroqsiz' : l.remaining_quantity > 0 ? `Topilmagan: ${qty(l.remaining_quantity)}` : "To'liq topildi";
      return {
        cells: [localDateTime(l.created_at), l.product_name || '', l.reason === 'yaroqsiz' ? 'Yaroqsiz' : "Yo'qolgan", qty(l.quantity), money(l.unit_cost), money(l.total_cost),
          [status, `sanaldi: Posway ${qty(l.system_qty)}, haqiqatda ${qty(l.counted_qty)}`, l.note, foundText, l.performed_by ? `kiritdi: ${l.performed_by}` : ''].filter(Boolean).join('\n')],
        color: l.reason === 'yoqolgan' && l.remaining_quantity > 0 ? RED : 'black',
      };
    }), { size: 7.5 });
  }

  // ================= 5. HAR BIR MAHSULOT TARIXI =================
  h1("5. Har bir mahsulotning to'liq tarixi");
  para('Har bir kirim, sotuv, qaytarish, yaroqsizga chiqarish va tuzatish — sanasi, narxi, kim bilan va qoldiq.', { color: GRAY });
  for (const p of report.products) {
    const locText = (p.byLocation || []).length > 1 ? ` (${p.byLocation.map((b) => `${b.name}: ${qty(b.quantity)}`).join(', ')})` : '';
    h2(`${p.name}${p.brand ? ' — ' + p.brand : ''}${p.deleted ? " (o'chirilgan)" : ''}   |   hozir: ${qty(p.quantity)} ${p.unit}${locText}`, p.breaks ? RED : 'black');
    const t = p.totals;
    para(`Kirim: ${qty(t.kirimQty)} (${money(t.kirimSum)} so'm)  •  Sotuv: ${qty(t.sotuvQty)} (${money(t.sotuvSum)} so'm)  •  Qaytgan: ${qty(t.qaytQty)}  •  Yaroqsiz: ${qty(t.yaroqsizQty)} (${money(t.yaroqsizSum)} so'm)  •  Tuzatish: ${signed(t.tuzatishQty)}  •  Kirim bekor: ${signed(t.bekorQty)}${t.yoqolganQty ? `  •  Yo'qolgan: ${qty(t.yoqolganQty)}${t.topildiQty ? ` (topildi ${qty(t.topildiQty)})` : ''}` : ''}`, { size: 8, color: GRAY });
    if (p.history.length === 0) { para("Harakat yo'q.", { size: 8 }); continue; }
    table([
      { title: 'Sana', width: 1.7 }, { title: 'Amal', width: 1.9 }, { title: 'Miqdor', width: 1, align: 'right' },
      { title: 'Narx', width: 1.3, align: 'right' }, { title: 'Kim bilan / izoh', width: 3.2 }, { title: 'Qoldiq', width: 1, align: 'right' },
    ], [
      ...p.history.map((h) => {
        if (h.kind === 'opening') return { cells: [localDateTime(h.at), h.label, signed(h.delta), '', '', qty(h.balance)], color: GRAY };
        const price = ['kirim', 'hisobdan_chiqarish', 'kirim_bekor', 'tuzatish', 'yaroqsiz', 'yoqotildi', 'topildi'].includes(h.type) ? h.unit_cost : h.unit_price;
        const amount = h.type === 'hisobdan_chiqarish' ? `(${qty(h.writeoffQty)})` : signed(h.delta);
        const who = [h.who, h.payment ? methodLabel(h.payment) : '', h.source, h.note, h.by ? `kiritdi: ${h.by}` : ''].filter(Boolean).join(' • ');
        return { cells: [localDateTime(h.at), h.location ? `${h.label}\n${h.location}` : h.label, amount, price != null ? money(price) : '', who, (h.mismatch ? '! ' : '') + qty(h.balance)], color: h.mismatch ? RED : 'black' };
      }),
      ...(Math.abs(p.tailDiff) >= 0.01 ? [{ cells: ['', "Jurnaldan tashqari o'zgarish", signed(p.tailDiff), '', 'Qoldiq jurnalga yozilmasdan o\'zgargan', qty(p.quantity)], color: RED, bold: true }] : []),
    ], { size: 7.5 });
  }

  // ================= 6. QARZDOR MIJOZLAR =================
  h1('6. Mijozlar va qarzlar');
  table([
    { title: 'Mijoz', width: 3 }, { title: 'Jami xarid', width: 1.7, align: 'right' }, { title: 'Qarzga olgan', width: 1.7, align: 'right' },
    { title: "To'lagan", width: 1.7, align: 'right' }, { title: 'Hozirgi qarz', width: 1.7, align: 'right' },
  ], [
    ...report.customers.map((c) => ({ cells: [`${c.name}${c.phone ? ' (' + c.phone + ')' : ''}`, money(c.totalBought), money(c.debtGiven), money(c.paid), money(c.current)], bold: c.current > 0, color: c.current > 0 ? RED : 'black' })),
    { cells: ['JAMI', money(report.customers.reduce((a, c) => a + c.totalBought, 0)), money(report.customers.reduce((a, c) => a + c.debtGiven, 0)), money(report.customers.reduce((a, c) => a + c.paid, 0)), money(report.customers.reduce((a, c) => a + c.current, 0))], bold: true, fill: '#f3f4f6' },
  ]);

  for (const c of report.customers.filter((x) => x.current > 0 || x.debtGiven > 0)) {
    h2(`${c.name}${c.phone ? ' — ' + c.phone : ''}   |   hozirgi qarz: ${money(c.current)} so'm`, c.current > 0 ? RED : 'black');
    if (Math.abs(c.unexplained) >= 0.01) {
      para(c.unexplained > 0
        ? `Izoh: ${money(c.unexplained)} so'm qarz to'lovsiz yopilgan (kechirilgan yoki mahsulot qaytarib olingan).`
        : `Izoh: mijoz ${money(-c.unexplained)} so'm ortiqcha to'lagan.`, { size: 8, color: GRAY });
    }
    para('Xaridlar:', { bold: true, size: 9 });
    table([
      { title: 'Sana / chek', width: 1.8 }, { title: 'Mahsulotlar', width: 4.2 }, { title: 'Jami', width: 1.3, align: 'right' },
      { title: 'Naqd / karta', width: 1.6, align: 'right' }, { title: 'Qarz', width: 1.3, align: 'right' }, { title: 'Qoldiq / muddat', width: 1.6, align: 'right' },
    ], c.sales.map((x) => ({
      cells: [
        `${localDateTime(x.at)}\nChek #${x.id}`,
        x.manual ? `Qo'lda kiritilgan qarz${x.note ? ': ' + x.note : ''}` : (x.items.map((it) => `${it.name} — ${qty(it.qty)} ${it.unit} × ${money(it.price)}`).join('\n') || '(mahsulotlar qaytarilgan)')
          + (x.discount ? `\nChegirma: ${money(x.discount)}` : '')
          + x.returns.map((r) => `\n↩ ${localDateTime(r.at)}: ${(r.items || []).map((i) => `${i.product_name} x${qty(i.quantity)}`).join(', ')} (${money(r.returnedValue)})`).join(''),
        money(x.total), `${money(x.naqd)} / ${money(x.karta)}`, money(x.debt),
        `${money(x.debtRemaining)}${x.dueDate ? '\nmuddat: ' + x.dueDate : ''}${x.closedAt ? '\nyopilgan: ' + localDateTime(x.closedAt) : ''}`,
      ],
      color: x.splitOk ? 'black' : RED,
    })), { size: 7.5 });
    para("To'lovlar:", { bold: true, size: 9 });
    if (c.payments.length === 0) para("To'lov yo'q.", { size: 8 });
    else table([{ title: 'Sana', width: 2 }, { title: 'Usul', width: 1.2 }, { title: 'Summa', width: 1.6, align: 'right' }, { title: 'Izoh', width: 4 }],
      [...c.payments.map((p) => [localDateTime(p.at), methodLabel(p.method), money(p.amount), p.note]),
        { cells: ['', 'JAMI', money(c.paid), ''], bold: true, fill: '#f3f4f6' }], { size: 8 });
  }

  // ================= 7. TA'MINOTCHILAR =================
  h1("7. Ta'minotchilar");
  table([{ title: "Ta'minotchi", width: 3 }, { title: 'Jami kirim', width: 2, align: 'right' }, { title: 'Nasiyaga', width: 2, align: 'right' }, { title: "To'langan", width: 2, align: 'right' }, { title: 'Qarzimiz', width: 2, align: 'right' }],
    report.suppliers.map((x) => ({ cells: [x.name, money(x.totalPurchased), money(x.totalDebt), money(x.totalPaid), money(x.balance)], bold: x.balance > 0 })));
  for (const x of report.suppliers) {
    h2(`${x.name}   |   qarzimiz: ${money(x.balance)} so'm`);
    table([{ title: 'Sana', width: 1.7 }, { title: 'Mahsulot', width: 3.5 }, { title: 'Miqdor × narx', width: 2, align: 'right' }, { title: 'Summa', width: 1.5, align: 'right' }, { title: "To'lov", width: 1.1 }],
      x.entries.map((e) => [localDateTime(e.created_at), e.product_name || e.note || '', e.quantity != null ? `${qty(e.quantity)} × ${money(e.unit_cost)}` : '', money(e.amount), methodLabel(e.payment_type)]), { size: 7.5 });
    if (x.payments.length) {
      table([{ title: "To'lov sanasi", width: 2 }, { title: 'Usul', width: 1.2 }, { title: 'Summa', width: 1.6, align: 'right' }, { title: 'Izoh', width: 4 }],
        x.payments.map((p) => ({ cells: [localDateTime(p.created_at), methodLabel(p.payment_method || 'naqd'), money(p.amount), (p.cancelled ? 'BEKOR QILINGAN. ' : '') + (p.note || '')], color: p.cancelled ? GRAY : 'black' })), { size: 8 });
    }
  }

  // ================= 8. KASSA HARAKATLARI =================
  h1('8. Kassa harakatlari (xarajat, kirimga to\'lov, qaytarilgan pul)');
  table([{ title: 'Sana', width: 1.7 }, { title: 'Turi', width: 2.3 }, { title: 'Usul', width: 0.9 }, { title: 'Summa', width: 1.4, align: 'right' }, { title: 'Izoh', width: 4 }],
    report.cashMovements.map((m) => [localDateTime(m.at), m.category, methodLabel(m.method), money(m.amount), [m.description, m.by ? `kiritdi: ${m.by}` : ''].filter(Boolean).join(' • ')]), { size: 7.5 });

  // Kassa tuzatishlari — har biri: qachon, qaysi kassa, Posway nima
  // ko'rsatgan edi, aslida qancha sanaldi, farq, kim va nima uchun.
  if ((report.cashAdjustments || []).length > 0) {
    h2("Kassa tuzatishlari (boshlang'ich kassa va sanash bo'yicha tenglash)");
    table([{ title: 'Sana', width: 1.7 }, { title: 'Turi', width: 1.8 }, { title: 'Usul', width: 0.9 }, { title: 'Posway / sanaldi', width: 2.2, align: 'right' }, { title: 'Farq', width: 1.4, align: 'right' }, { title: 'Izoh', width: 3 }],
      report.cashAdjustments.map((a) => [localDateTime(a.at), a.kind === 'boshlangich' ? "Boshlang'ich kassa" : 'Tuzatish', methodLabel(a.method),
        `${money(a.expected)} / ${money(a.actual)}`, (a.amount > 0 ? '+' : '') + money(a.amount), [a.note, a.by ? `kiritdi: ${a.by}` : ''].filter(Boolean).join(' • ')]), { size: 7.5 });
  }

  // ================= 9. SOTUVLAR JURNALI =================
  h1('9. Barcha cheklar (sotuvlar jurnali)');
  table([
    { title: 'Chek / sana', width: 1.8 }, { title: 'Mijoz', width: 1.6 }, { title: 'Mahsulotlar', width: 4 },
    { title: 'Jami', width: 1.3, align: 'right' }, { title: 'Naqd/Karta/Qarz', width: 2, align: 'right' },
  ], report.sales.map((x) => {
    // (Dastavka) Yetkazish ma'lumoti va to'lov holati.
    const d = x.delivery;
    const deliveryText = d ? `\nDastavka${d.courier_name ? ' — kuryer: ' + d.courier_name : ''}${d.address ? ', ' + d.address : ''}${d.phone ? ', ' + d.phone : ''}${x.settledAt ? `\nTo'lov belgilangan: ${localDateTime(x.settledAt)}` : ''}` : '';
    return {
    cells: [`#${x.id}\n${localDateTime(x.at)}`, x.customer || '—',
      (x.manual ? `Qo'lda kiritilgan qarz${x.note ? ': ' + x.note : ''}` : (x.items.map((it) => `${it.name} — ${qty(it.qty)} ${it.unit} × ${money(it.price)}`).join('\n') || '(mahsulotlar qaytarilgan)')) + deliveryText,
      money(x.total), `${money(x.naqd)} / ${money(x.karta)} / ${money(x.debt)}${x.parts.some((p) => p.key !== 'karta') ? `\n${x.parts.map((p) => `${p.name}: ${money(p.amount)}`).join('\n')}` : ''}${x.pending > 0 ? `\nKutilmoqda: ${money(x.pending)}` : ''}${x.refundExtra ? `\nQaytarilgan: ${money(x.refundExtra)}` : ''}${x.splitOk ? '' : '\n! mos emas'}`],
    color: x.splitOk ? 'black' : RED,
    };
  }), { size: 7.5 });

  // Sahifa raqamlari
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font('R').fontSize(7).fillColor(GRAY).text(
      `${shopName(data) ? `${shopName(data)} • ` : ''}Posway umumiy hisobot • ${localDateTime(report.generatedAt)} • ${i + 1} / ${range.count}`,
      MARGIN, doc.page.height - MARGIN + 6, { width: W, align: 'center', lineBreak: false }
    );
  }
  doc.end();
  const buffer = await done;
  return { buffer, report };
}

export function fullReportFileName() {
  const d = localDateTime(new Date().toISOString()).replace(/[.: ]/g, '-');
  const branch = isMultiBranch() ? `${branchName().replace(/[^\p{L}\p{N}]+/gu, '-')}-` : '';
  return `Posway-umumiy-hisobot-${branch}${d}.pdf`;
}
