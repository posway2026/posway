// PDF hisobotlar uchun umumiy chizish: shrift, sarlavha, jadval, sahifa raqami.
// (2027-01-02) lib/fullReportPdf.js dan ajratildi: yillik hisobot ham shundan chiqadi.
import PDFDocument from 'pdfkit';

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

export const money = (n) => {
  const v = Math.round(Number(n || 0));
  return (v < 0 ? '-' : '') + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
};
export const qty = (n) => {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
};
export const signed = (n) => (Number(n) > 0 ? '+' : '') + qty(n);
export const methodLabel = (m) => ({ naqd: 'Naqd', karta: 'Karta', qarz: 'Qarz', nasiya: 'Nasiya', aralash: 'Aralash', kutilmoqda: "To'lov kutilmoqda", qaytarish: 'Mol qaytarildi', boshlangich: "Boshlang'ich qoldiq (to'lovsiz)" }[m] || m || '');

export const MARGIN = 36;
export const RED = '#b91c1c';
export const GREEN = '#15803d';
export const GRAY = '#555555';

export async function openPdf(title) {
  const fonts = await loadFonts();

  const doc = new PDFDocument({ size: 'A4', margin: MARGIN, bufferPages: true, info: { Title: title } });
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

  const h1 = (t) => { ensure(95); doc.moveDown(0.6).font('B').fontSize(15).fillColor('black').text(t, MARGIN, doc.y, { width: W }); doc.moveDown(0.3); };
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

  async function finish(footer) {
    // Sahifa raqamlari
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0;
      doc.font('R').fontSize(7).fillColor(GRAY).text(
        `${footer} • ${i + 1} / ${range.count}`,
        MARGIN, doc.page.height - MARGIN + 6, { width: W, align: 'center', lineBreak: false }
      );
    }
    doc.end();
    return done;
  }
  return { doc, fonts, W, h1, h2, para, table, finish };
}
