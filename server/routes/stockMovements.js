import { Router } from 'express';
import { readData } from '../db/store.js';
import { authRequired } from '../middleware/auth.js';
import { dayOf } from '../lib/staffLog.js';
import { attachMovementDocs } from '../lib/movementDocs.js';

const router = Router();

// (32) Butun do'kon bo'yicha barcha kirim/sotuv/qaytarish/hisobdan
// chiqarish/tuzatish harakatlari — bitta umumiy tarix. Filtrlash uchun
// sana oralig'i, harakat turi, mahsulot va ta'minotchi/mijoz bo'yicha
// so'rov parametrlari qabul qilinadi. Sana oralig'i berilmasa, eng
// so'nggi 300 tasi qaytariladi (sales.js'dagi bilan bir xil pattern).
router.get('/', authRequired, (req, res) => {
  const { from, to, type, product_id, location_id } = req.query;
  const q = String(req.query.q || '');
  const data = readData();
  let rows = [...(data.stock_movements || [])].sort((a, b) => (new Date(b.created_at) - new Date(a.created_at)) || ((b.id || 0) - (a.id || 0)));

  if (from && to) {
    rows = rows.filter((m) => {
      // Toshkent kuni bo'yicha (tungi harakatlar kechagi kunga tushib qolmasin).
      const day = dayOf(Date.parse(m.created_at));
      return day >= from && day <= to;
    });
  }
  if (type) rows = rows.filter((m) => m.type === type);
  if (product_id) rows = rows.filter((m) => m.product_id == product_id);
  // Joylar: faqat tanlangan joydagi harakatlar.
  if (location_id) rows = rows.filter((m) => m.location_id == location_id);
  if (q) {
    const s = q.toLowerCase();
    // Skanerlangan shtrix-kod — shu mahsulotning tarixi.
    const byCode = new Set((data.products || []).filter((p) => String(p.barcode || '') === q.trim() || (p.alt_barcodes || []).some((b) => String(b) === q.trim())).map((p) => Number(p.id)));
    rows = rows.filter(
      (m) =>
        (m.product_name || '').toLowerCase().includes(s) ||
        (m.supplier_name || '').toLowerCase().includes(s) ||
        (m.customer_name || '').toLowerCase().includes(s) ||
        (m.note || '').toLowerCase().includes(s) ||
        byCode.has(Number(m.product_id))
    );
  }
  if (!(from && to)) rows = rows.slice(0, 300);

  res.json(attachMovementDocs(data, rows));
});

export default router;
