// ---------------------------------------------------------------------
// (2026-12-14) KUTILAYOTGAN KIRIMLAR.
//
//   GET  /api/pending-kirims            — ro'yxat (kutilayotganlar + oxirgilari)
//   GET  /api/pending-kirims/alerts     — bildirishnoma (har 20 soniyada)
//   GET  /api/pending-kirims/:id        — bittasi (formani to'ldirish uchun)
//   POST /api/pending-kirims/:id/cancel — bekor qilish (hech narsa o'zgarmaydi)
//
// Kutilayotgan kirimni KIRIM QILISH — odatdagi kirim yo'li orqali
// (/api/supplier-debts/:nom/kirim, pending_kirim_id bilan). Ruxsat:
// admin va «kirim» huquqi bor xodim.
// ---------------------------------------------------------------------
import { Router } from 'express';
import { readData, writeData } from '../db/store.js';
import { authRequired, permRequired } from '../middleware/auth.js';
import { pendingList, findPending, pendingAlerts, buildKirimDraft, createPendingKirim, MAX_KIRIM_ITEMS } from '../lib/pendingKirim.js';
import { liveProduct } from '../lib/productMerge.js';
import { roundQty } from '../lib/locations.js';
import { notifyPendingBatch } from '../lib/pendingKirimNotify.js';

const router = Router();

router.get('/', authRequired, permRequired('kirim'), (req, res) => {
  const data = readData();
  const list = pendingList(data);
  // Hozirgi qoldiq bilan: «7 + 10 = 17» (ro'yxat yuborilgandan keyin sotilgan bo'lishi mumkin).
  const stock = (it) => { const p = it.status === 'bor' ? liveProduct(data, it.product_id) : null; return p ? { ...it, stock_now: roundQty(p.quantity) } : it; };
  const open = list.filter((p) => p.status === 'pending').sort((a, b) => Number(b.id) - Number(a.id)).map((p) => ({ ...p, items: p.items.map(stock) }));
  const closed = list.filter((p) => p.status !== 'pending').sort((a, b) => String(b.done_at || b.cancelled_at || '').localeCompare(String(a.done_at || a.cancelled_at || ''))).slice(0, 20);
  res.json({ open, closed });
});

router.get('/alerts', authRequired, permRequired('kirim'), (req, res) => {
  res.json(pendingAlerts(readData()));
});

// ---------------------------------------------------------------------
// (2026-12-20) POSWAY ICHIDA RO'YXATDAN KIRIM — «🎤 Gapirib kirim» va
// «📊 Excel'dan kirim». Claude/ChatGPT kerak emas (limit ketmaydi).
//   POST /api/pending-kirims/preview — tekshiradi, HECH NARSA YOZMAYDI
//   POST /api/pending-kirims/import  — kutilayotgan kirim(lar) yaratadi
// Katta ro'yxat MAX_KIRIM_ITEMS tadan bo'linadi. Bu ham hali kirim EMAS:
// har biri odatdagidek «Tekshirish va kirim qilish» → «Saqlash».
// ---------------------------------------------------------------------
const MAX_IMPORT_ROWS = 5000;

function buildImport(data, body) {
  const src = body && typeof body === 'object' ? body : {};
  const rows = Array.isArray(src.mahsulotlar) ? src.mahsulotlar.slice(0, MAX_IMPORT_ROWS) : [];
  const head = {
    tolov: String(src.tolov) === 'aralash' ? 'naqd' : src.tolov, // aralash pastda alohida
    taminotchi: src.taminotchi,
    taminotchi_telefon: src.taminotchi_telefon,
    yangi_taminotchi: !!src.yangi_taminotchi,
    sana: src.sana,
    izoh: src.izoh,
  };
  const slices = [];
  for (let i = 0; i < Math.max(1, rows.length); i += MAX_KIRIM_ITEMS) slices.push(rows.slice(i, i + MAX_KIRIM_ITEMS));
  let chunks = slices.map((sl) => buildKirimDraft(data, { ...head, mahsulotlar: sl }));
  // (2026-12-21) ARALASH to'lov — kassadagidek: naqd + karta + nasiya. Summalar
  // butun ro'yxat uchun aytiladi; bir nechta qismga bo'linsa, navbat bilan
  // taqsimlanadi (avval naqd, keyin karta, keyin nasiya) — har qism o'z jamisiga teng.
  const general0 = [];
  if (String(src.tolov) === 'aralash') {
    const grand = chunks.reduce((s, d) => s + d.total, 0);
    const n = (v) => { const x = Number(String(v ?? '').replace(/[\s,]/g, '')); return Number.isFinite(x) && String(v ?? '').trim() !== '' ? Math.max(0, x) : null; };
    const want = { naqd: n(src.naqd_summa), karta: n(src.karta_summa), nasiya: n(src.nasiya_summa) };
    const empty = Object.keys(want).filter((k) => want[k] === null);
    if (empty.length === 1) want[empty[0]] = Math.max(0, grand - Object.keys(want).filter((k) => k !== empty[0]).reduce((s, k) => s + want[k], 0));
    for (const k of Object.keys(want)) if (want[k] === null) want[k] = 0;
    const sum = want.naqd + want.karta + want.nasiya;
    if (Math.abs(sum - grand) > 1) general0.push(`Aralash to'lov: naqd + karta + nasiya (${Math.round(sum).toLocaleString('ru-RU')}) jami summaga (${Math.round(grand).toLocaleString('ru-RU')} so'm) teng emas`);
    const rem = { ...want };
    chunks = slices.map((sl, ci) => {
      let t = chunks[ci].total;
      const part = {};
      for (const k of ['naqd', 'karta', 'nasiya']) { const take = Math.min(rem[k], t); part[k] = take; rem[k] -= take; t -= take; }
      if (t > 0) part.nasiya += t; // yaxlitlash qoldig'i
      return buildKirimDraft(data, { ...head, tolov: 'aralash', naqd_summa: part.naqd, karta_summa: part.karta, nasiya_summa: part.nasiya, mahsulotlar: sl });
    });
  }
  const items = [];
  chunks.forEach((d, ci) => {
    for (const it of d.items) {
      items.push({
        n: ci * MAX_KIRIM_ITEMS + it.n,
        said_name: it.said_name,
        status: it.status,
        note: it.note,
        product_name: it.product?.name || '',
        stock_now: it.product ? it.product.qty : null,
        candidates: it.candidates.map((c) => c.name),
        quantity: it.quantity,
        unit: it.unit,
        unit_cost: it.unit_cost,
        sale_price: it.sale_price,
        sale_price_auto: it.sale_price_auto ?? null,
        car_models: it.car_models,
        part_type: it.part_type,
        warranty_days: it.warranty_days,
        min_quantity: it.min_quantity,
        errors: it.errors,
        warnings: it.warnings,
      });
    }
  });
  const first = chunks[0];
  const general = [...general0];
  if (rows.length === 0) general.push("Ro'yxat bo'sh");
  if (Array.isArray(src.mahsulotlar) && src.mahsulotlar.length > MAX_IMPORT_ROWS) general.push(`Bir martada ko'pi bilan ${MAX_IMPORT_ROWS} qator`);
  if (!first.payment.mode) general.push("To'lov turini tanlang");
  if (first.supplier.status === 'yoq') general.push("Ta'minotchini yozing");
  return {
    chunks,
    preview: {
      supplier: first.supplier,
      payment_mode: first.payment.mode,
      payment: chunks.reduce((a, d) => ({ naqd: a.naqd + d.payment.naqd, karta: a.karta + d.payment.karta, nasiya: a.nasiya + d.payment.nasiya }), { naqd: 0, karta: 0, nasiya: 0 }),
      items,
      total: chunks.reduce((s, d) => s + d.total, 0),
      parts: rows.length ? chunks.length : 0,
      error_count: items.filter((it) => it.errors.length).length,
      warning_count: items.filter((it) => it.warnings.length).length,
      unresolved_count: items.filter((it) => it.status === 'aniqlash').length,
      general,
    },
  };
}

router.post('/preview', authRequired, permRequired('kirim'), (req, res) => {
  res.json(buildImport(readData(), req.body).preview);
});

router.post('/import', authRequired, permRequired('kirim'), (req, res) => {
  const data = readData();
  const { chunks, preview } = buildImport(data, req.body);
  if (preview.general.length || preview.error_count) {
    return res.status(400).json({ error: preview.general[0] || `${preview.error_count} ta qatorda xato bor — avval to'g'rilang`, preview });
  }
  const source = String(req.body?.manba || '').slice(0, 40) || 'Posway';
  const by = req.user?.full_name || '';
  // «Aniqlash kerak» qatorlar ham yuboriladi — kirim formasida tanlanadi.
  const recs = chunks.map((d) => createPendingKirim(data, d, { source, by }));
  writeData(data);
  notifyPendingBatch(recs);
  res.json({ success: true, ids: recs.map((r) => r.id), items: preview.items.length, total: preview.total });
});

router.get('/:id', authRequired, permRequired('kirim'), (req, res) => {
  const p = findPending(readData(), req.params.id);
  if (!p) return res.status(404).json({ error: 'Kutilayotgan kirim topilmadi' });
  res.json(p);
});

router.post('/:id/cancel', authRequired, permRequired('kirim'), (req, res) => {
  const data = readData();
  const p = findPending(data, req.params.id);
  if (!p) return res.status(404).json({ error: 'Kutilayotgan kirim topilmadi' });
  if (p.status !== 'pending') return res.status(400).json({ error: p.status === 'done' ? 'Bu allaqachon kirim qilingan' : 'Bu allaqachon bekor qilingan' });
  p.status = 'cancelled';
  p.cancelled_at = new Date().toISOString();
  p.cancelled_by = req.user?.full_name || '';
  p.cancel_reason = String(req.body?.reason || '').slice(0, 200);
  writeData(data);
  res.json({ success: true });
});

export default router;
