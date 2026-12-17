import { Router } from 'express';
import { readData } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { pingStaff, staffReport, staffDayLog, dayOf } from '../lib/staffLog.js';

// (2026-12-16) Xodimlar: keldi, ketdi, nima qildi (lib/staffLog.js).
const router = Router();
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

router.post('/ping', authRequired, (req, res) => {
  pingStaff(req.user.id, { out: req.body?.out === true });
  res.json({ success: true });
});

router.get('/', authRequired, roleRequired('admin'), (req, res) => {
  const today = dayOf(Date.now());
  const from = isDay(req.query.from) ? req.query.from : today;
  const to = isDay(req.query.to) ? req.query.to : today;
  res.json(staffReport(readData(), from, to));
});

router.get('/:id/kun/:day', authRequired, roleRequired('admin'), (req, res) => {
  if (!isDay(req.params.day)) return res.status(400).json({ error: "Sana noto'g'ri" });
  res.json(staffDayLog(readData(), req.params.id, req.params.day));
});

export default router;
