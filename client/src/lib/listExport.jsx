import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { getShopInfo } from './shopInfo.js';
import { loadJsPdf, registerPdfFonts, printHtmlSilently, RECEIPT_PAPER_WIDTH_MM } from './receipt.js';

// ---------------------------------------------------------------------
// (40) HAR QANDAY RO'YXATNI CHOP ETISH VA PDF QILIB SAQLASH.
//
// Har bir sahifa o'z ro'yxatini bitta ko'rinishga keltirib beradi:
//   {
//     title: 'Mahsulotlar',
//     subtitle: 'Turi: GM • 120 ta',          // ixtiyoriy
//     columns: [{ label: 'Nomi' }, { label: 'Narx', align: 'right' }, ...],
//     rows: [['Moy filtri', '35 000 so\'m', ...], ...],
//     totals: ['Jami', '', '1 250 000 so\'m'],  // ixtiyoriy, oxirgi qator
//   }
// Ekranda qanday filtr/saralash tanlangan bo'lsa — aynan shu ro'yxat
// chiqadi. PDF kirill harflarini ham to'g'ri chiqaradi (chekdagi shrift).
// ---------------------------------------------------------------------

function nowText() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// PDF shriftida emoji yo'q — ularni olib tashlaymiz (chop etishda qoladi).
function pdfText(v) {
  return String(v ?? '')
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}]/gu, '')
    .replace(/•/g, '|')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function safeFileName(s) {
  return String(s || 'royxat')
    .replace(/[^0-9A-Za-zА-Яа-яЁёЎўҚқҒғҲҳ _.-]+/g, '')
    .trim()
    .replace(/\s+/g, '_') || 'royxat';
}

// Chop etish — 80 mm CHEK PRINTERI uchun (katta varaq PDF orqali).
// Tor qog'ozga jadval sig'maydi, shuning uchun har bir qator alohida blok
// bo'lib chiqadi: birinchi ustun qalin, qolganlari "nomi: qiymati".
export function printList(data) {
  const cols = data.columns || [];
  const block = (r, i) => {
    const first = esc(r[0]);
    const rest = cols
      .slice(1)
      .map((c, j) => {
        const v = r[j + 1];
        if (v === '' || v == null) return '';
        return `<div class="kv"><span>${esc(c.label)}</span><b>${esc(v)}</b></div>`;
      })
      .join('');
    return `<div class="row"><div class="t">${i != null ? `${i}. ` : ''}${first}</div>${rest}</div>`;
  };
  const rowsHtml = (data.rows || []).map((r, i) => block(r, i + 1)).join('');
  const totalsHtml = data.totals ? `<div class="tot">${block(data.totals, null)}</div>` : '';
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(data.title)}</title>
<style>
  /* (2026-12-09) Chek printeri (72 mm) uchun — hamma yozuv qora, chetga sig'adi. */
  @page { margin: 0; }
  html { margin: 0; padding: 0; background: #fff; }
  body { font-family: Arial, sans-serif; margin: 0; padding: 3mm; width: 100%; box-sizing: border-box; font-size: 12px; font-weight: 600; color: #000; background: #fff; }
  h2 { margin: 0 0 3px; font-size: 16px; font-weight: 800; text-align: center; }
  .sub { text-align: center; font-size: 11px; color: #000; margin-bottom: 2px; }
  .row { border-bottom: 1px dashed #000; padding: 4px 0; page-break-inside: avoid; }
  .t { font-weight: 800; font-size: 12.5px; }
  .kv { display: flex; justify-content: space-between; gap: 6px; font-size: 11.5px; }
  .kv span { color: #000; }
  .kv b { text-align: right; }
  .tot { border-top: 2px solid #000; margin-top: 4px; }
  .tot .row { border-bottom: none; }
  .foot { text-align: center; font-size: 10px; color: #000; margin-top: 8px; }
</style></head><body>
<h2>${esc(data.title)}</h2>
${data.subtitle ? `<div class="sub">${esc(data.subtitle)}</div>` : ''}
<div class="sub">${nowText()} • ${(data.rows || []).length} ta</div>
${rowsHtml}
${totalsHtml}
<div class="foot">${esc(getShopInfo().name ? `${getShopInfo().name} · Posway` : 'Posway')}</div>
</body></html>`;
  printHtmlSilently(html, { kind: 'chek', thermalWidthMm: RECEIPT_PAPER_WIDTH_MM, title: data.title });
}

export async function downloadListPdf(data) {
  const JsPDF = await loadJsPdf();
  const cols = data.columns || [];
  const landscape = cols.length > 5;
  const doc = new JsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  registerPdfFonts(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 10;
  const usable = pageW - margin * 2;
  const numW = 9;
  const fontSize = 9;
  const lineH = 4.2;

  // Ustun kengliklari: har bir ustun kamida sarlavhasi sig'adigan kenglikda,
  // qolgan joy matn uzunligiga qarab taqsimlanadi.
  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(fontSize);
  const minW = cols.map((c) => Math.max(12, Math.min(40, ...pdfText(c.label).split(' ').map((w) => doc.getTextWidth(w) + 3.5))));
  const sample = (data.rows || []).slice(0, 200);
  const weights = cols.map((c, j) => {
    const lens = sample.map((r) => pdfText(r[j]).length);
    const avg = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 6;
    return Math.max(2, Math.min(40, avg));
  });
  const free = usable - numW - minW.reduce((a, b) => a + b, 0);
  const sumW = weights.reduce((a, b) => a + b, 0);
  let widths;
  if (free > 0) {
    widths = minW.map((m, j) => m + (free * weights[j]) / sumW);
  } else {
    const k = (usable - numW) / minW.reduce((a, b) => a + b, 0);
    widths = minW.map((m) => m * k);
  }

  let page = 1;
  let y = margin;

  const drawHeader = () => {
    doc.setFont('DejaVuSans', 'bold');
    doc.setFontSize(fontSize);
    // Sarlavha matni ustunga sig'masa — keyingi qatorga o'tadi (kesilmaydi).
    const heads = cols.map((c, j) => doc.splitTextToSize(pdfText(c.label), widths[j] - 3));
    const h = Math.max(1, ...heads.map((x) => x.length)) * lineH + 2.5;
    doc.setFillColor(232, 238, 248);
    doc.rect(margin, y, usable, h, 'F');
    let x = margin;
    doc.text('#', x + numW - 1.5, y + lineH, { align: 'right' });
    x += numW;
    cols.forEach((c, j) => {
      const right = c.align === 'right';
      doc.text(heads[j], right ? x + widths[j] - 1.5 : x + 1.5, y + lineH, { align: right ? 'right' : 'left' });
      x += widths[j];
    });
    y += h;
    doc.setFont('DejaVuSans', 'normal');
  };

  const footer = () => {
    doc.setFont('DejaVuSans', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(110);
    doc.text(`${pdfText(data.title)} | ${nowText()} | ${page}-bet`, pageW / 2, pageH - 5, { align: 'center' });
    doc.setTextColor(0);
  };

  // Sarlavha
  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(15);
  doc.text(pdfText(data.title || "Ro'yxat"), margin, y + 5);
  y += 8;
  doc.setFont('DejaVuSans', 'normal');
  doc.setFontSize(9);
  doc.text(`${data.subtitle ? pdfText(data.subtitle) + ' | ' : ''}Sana: ${nowText()} | ${(data.rows || []).length} ta qator`, margin, y + 3);
  y += 7;
  drawHeader();

  const drawRow = (cells, idx, bold) => {
    doc.setFont('DejaVuSans', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const wrapped = cells.map((v, j) => doc.splitTextToSize(pdfText(v), widths[j] - 3));
    const lines = Math.max(1, ...wrapped.map((w) => w.length));
    const h = lines * lineH + 2;
    if (y + h > pageH - 12) {
      footer();
      doc.addPage();
      page++;
      y = margin;
      drawHeader();
      doc.setFont('DejaVuSans', bold ? 'bold' : 'normal');
    }
    if (bold) {
      doc.setFillColor(243, 243, 243);
      doc.rect(margin, y, usable, h, 'F');
    }
    let x = margin;
    if (idx != null) {
      doc.setTextColor(110);
      doc.text(String(idx), x + numW - 1.5, y + lineH, { align: 'right' });
      doc.setTextColor(0);
    }
    x += numW;
    wrapped.forEach((w, j) => {
      const right = cols[j]?.align === 'right';
      doc.text(w, right ? x + widths[j] - 1.5 : x + 1.5, y + lineH, { align: right ? 'right' : 'left' });
      x += widths[j];
    });
    y += h;
    doc.setDrawColor(200);
    doc.line(margin, y, margin + usable, y);
  };

  (data.rows || []).forEach((r, i) => drawRow(r, i + 1, false));
  if (data.totals) drawRow(data.totals, null, true);
  footer();
  doc.save(`${safeFileName(data.title)}_${nowText().slice(0, 10).replace(/\./g, '-')}.pdf`);
}

// Sahifa tepasiga qo'yiladigan ikki tugma. getData — bosilgan paytdagi
// (filtrlangan) ro'yxatni qaytaradigan funksiya.
// (2026-12-21) Uzun ro'yxat adashib chek qog'oziga chiqib ketmasin: shu qatordan
// ko'p bo'lsa avval so'raladi. Uzunlik — taxminiy (har ustun ~4 mm).
const ASK_ROWS = 20;
function paperMeters(data) {
  const cols = Math.max(1, (data.columns || []).length);
  const mm = 30 + (data.rows || []).length * (cols * 4 + 3);
  return mm >= 1000 ? `${(mm / 1000).toFixed(1).replace('.', ',')} metr` : `${Math.ceil(mm / 100) * 10} sm`;
}

export function ListExportButtons({ getData, style }) {
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null);
  function onPrint() {
    const data = getData();
    if ((data.rows || []).length > ASK_ROWS) setAsk(data);
    else printList(data);
  }
  async function onPdf() {
    setBusy(true);
    try {
      await downloadListPdf(getData());
    } catch (e) {
      alert(e.message || "PDF yaratib bo'lmadi");
    }
    setBusy(false);
  }
  return (
    <div style={{ display: 'inline-flex', gap: 8, ...style }}>
      <button type="button" className="btn secondary" onClick={onPrint} title="Ekrandagi ro'yxatni chek printeriga (80 mm) chop etish">🖨️ Chop etish</button>
      <button type="button" className="btn secondary" disabled={busy} onClick={onPdf} title="Ekrandagi ro'yxatni katta varaq (A4) PDF qilib saqlash">
        {busy ? '⏳ PDF...' : '📄 PDF saqlash'}
      </button>
      {ask && createPortal(
        <div className="modal-overlay" onClick={() => setAsk(null)}>
          <div className="modal" style={{ maxWidth: 520 }} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>🧾 Juda uzun chek chiqadi</h3>
            <p style={{ fontSize: 18, lineHeight: 1.5, margin: '0 0 16px' }}>
              «{ask.title}» ro'yxatida <b>{ask.rows.length} ta qator</b> bor. Chek qog'ozida taxminan <b>{paperMeters(ask)}</b> bo'ladi. Buning o'rniga PDF qilib saqlagan ma'qul.
            </p>
            <div style={{ display: 'grid', gap: 10 }}>
              <button type="button" className="btn" autoFocus onClick={() => { setAsk(null); onPdf(); }}>📄 PDF saqlash</button>
              <button type="button" className="btn secondary" onClick={() => { const d = ask; setAsk(null); printList(d); }}>🖨️ Baribir chop etish</button>
              <button type="button" className="btn secondary" onClick={() => setAsk(null)}>Bekor qilish</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
