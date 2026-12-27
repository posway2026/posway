import { loadJsPdf, registerPdfFonts } from './receipt.js';
import { POSWAY_PHONE } from './poswayContact.js';
import { say } from './til.js';

// ---------------------------------------------------------------------
// (2026-12-27) «SERVER VA QONUN» VARAG'I — logotipli bitta A4 sahifa,
// shartnomaga qo'shib beriladi. Matni serverdan keladi (markazLaw.js).
// ---------------------------------------------------------------------
const plain = (v) => say(String(v ?? '')).replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/\s{2,}/g, ' ').trim();

// Logotip foni och kulrang — oq qog'ozda dog' bo'lib ko'rinmasin.
async function logo() {
  const img = new Image();
  img.src = '/logo-wordmark.png';
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) if (Math.min(d.data[i], d.data[i + 1], d.data[i + 2]) > 222) d.data[i] = d.data[i + 1] = d.data[i + 2] = 255;
  g.putImageData(d, 0, 0);
  return { url: c.toDataURL('image/png'), ratio: c.height / c.width };
}

export async function downloadLawPdf(shop) {
  const { law, place } = shop.pass;
  if (!place.ok) throw new Error('Server va baza Frankfurtda ekani hali tasdiqlanmagan. Varaq shundan keyin yuboriladi.');
  const JsPDF = await loadJsPdf();
  const doc = new JsPDF({ unit: 'mm', format: 'a4', compress: true });
  registerPdfFonts(doc);
  const L = 18;
  const W = 210 - L * 2;
  let y = 14;
  const put = (text, { size = 10, bold = false, color = [25, 32, 45], x = L, gap = 0, url = '' } = {}) => {
    doc.setFont('DejaVuSans', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const h = size * 0.47;
    for (const line of doc.splitTextToSize(plain(text), 210 - L - x)) {
      if (y + h > 284) { doc.addPage(); y = 18; }
      y += h;
      if (url) doc.textWithLink(line, x, y, { url }); else doc.text(line, x, y);
    }
    y += gap;
  };
  const pic = await logo().catch(() => null);
  if (pic) { doc.addImage(pic.url, 'PNG', L, y, 52, 52 * pic.ratio); y += 52 * pic.ratio + 3; }
  doc.setDrawColor(0, 87, 217); doc.setLineWidth(0.6); doc.line(L, y, L + W, y); y += 3;
  put('Server va qonun', { size: 17, bold: true, gap: 1.5 });
  put(shop.name, { size: 11.5, bold: true, gap: 0.5 });
  put('📍 Server va baza: Germaniya, Frankfurt', { size: 11.5, bold: true, color: [0, 87, 217], gap: 3 });
  for (const [title, list] of law.groups) {
    put(title, { size: 11.5, bold: true, gap: 1 });
    for (const [text, src, url] of list) {
      doc.setFillColor(0, 87, 217); doc.circle(L + 1.3, y + 3.2, 0.7, 'F');
      put(text, { x: L + 5, gap: src ? 0.2 : 1.2 });
      if (src) put(src, { x: L + 5, size: 8.5, color: [0, 87, 217], gap: 1.3, url });
    }
    y += 1.6;
  }
  put('Rasmiy matnlar:', { size: 8.5, bold: true });
  for (const u of new Set(law.groups.flatMap((g) => g[1]).map((x) => x[2]).filter(Boolean))) {
    y += 4; doc.setFont('DejaVuSans', 'normal'); doc.setTextColor(0, 87, 217); doc.textWithLink(u, L, y, { url: u });
  }
  y += 2;
  put(law.note, { size: 8.5, color: [90, 98, 112] });
  put(`Tekshirilgan sana: ${law.checked}`, { size: 8.5, color: [90, 98, 112] });
  if (y > 268) { doc.addPage(); y = 18; }
  doc.setFontSize(10); doc.setTextColor(25, 32, 45); doc.setDrawColor(120); doc.setLineWidth(0.2);
  for (const [t, x] of [['Berdi:', L], ['Oldi:', L + W / 2 + 4]]) { doc.text(plain(t), x, 278); doc.line(x + 17, 278.5, x + W / 2 - 4, 278.5); }
  doc.setFontSize(8.5); doc.setTextColor(90, 98, 112); doc.text(`Posway  |  ${POSWAY_PHONE}`, 105, 289, { align: 'center' });
  const name = String(shop.name).replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().replace(/\s+/g, '_') || 'dokon';
  doc.save(`Server_va_qonun_${name}.pdf`);
  return doc.getNumberOfPages();
}
