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
import { pendingList, findPending, pendingAlerts } from '../lib/pendingKirim.js';

const router = Router();

router.get('/', authRequired, permRequired('kirim'), (req, res) => {
  const data = readData();
  const list = pendingList(data);
  const open = list.filter((p) => p.status === 'pending').sort((a, b) => Number(b.id) - Number(a.id));
  const closed = list.filter((p) => p.status !== 'pending').sort((a, b) => String(b.done_at || b.cancelled_at || '').localeCompare(String(a.done_at || a.cancelled_at || ''))).slice(0, 20);
  res.json({ open, closed });
});

router.get('/alerts', authRequired, permRequired('kirim'), (req, res) => {
  res.json(pendingAlerts(readData()));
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
