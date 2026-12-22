// (2026-12-22) Inventarizatsiya. Sanash — ombor bilan ishlaydigan har kim;
// farqni ko'rish va qoldiqni o'zgartirish — faqat «Qoldiqni tuzatish» ruxsati bilan.
import { Router } from 'express';
import { readData, writeData } from '../db/store.js';
import { authRequired, permRequired } from '../middleware/auth.js';
import { hasPerm } from '../lib/permissions.js';
import { startCount, findCount, setLine, countView, lineView, finishCount, cancelCount, editCount, deleteCount, listCounts } from '../lib/stockCount.js';

const router = Router();
const canCount = permRequired('qoldiq_tuzatish', 'kirim', 'mahsulot_tahrir');
const canFinish = permRequired('qoldiq_tuzatish');
const view = (user) => ({ full: hasPerm(user, 'qoldiq_tuzatish'), cost: hasPerm(user, 'hisobot') || hasPerm(user, 'kirim') });

router.use(authRequired);
router.param('id', (req, res, next, id) => {
  req.count = findCount(readData(), id);
  if (!req.count) return res.status(404).json({ error: 'Sanash topilmadi' });
  return next();
});

router.get('/', canCount, (req, res) => res.json(listCounts(readData(), view(req.user))));

router.post('/', canCount, (req, res) => {
  const data = readData();
  const r = startCount(data, { locationId: req.body?.location_id, by: req.user.full_name });
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(data);
  return res.json({ id: r.count.id });
});

router.get('/:id', canCount, (req, res) => {
  if (req.count.status !== 'ochiq') return res.status(400).json({ error: 'Bu sanash yakunlangan' });
  return res.json(countView(readData(), req.count, view(req.user)));
});

router.put('/:id/line', canCount, (req, res) => {
  const data = readData();
  const r = setLine(data, req.count, { productId: req.body?.product_id, qty: req.body?.qty, add: !!req.body?.add, by: req.user.full_name });
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(data);
  return res.json({ id: r.product.id, ...lineView(r.product, r.line, view(req.user)) });
});

router.post('/:id/finish', canFinish, (req, res) => {
  const data = readData();
  const r = finishCount(data, req.count, { reasons: req.body?.reasons, by: req.user.full_name });
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(data);
  return res.json({ id: r.count.id });
});

router.post('/:id/cancel', canFinish, (req, res) => {
  const r = cancelCount(req.count, req.user.full_name);
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(readData());
  return res.json({ id: r.count.id });
});

// Yakunlangan sanash: bitta molning sonini tuzatish yoki sanashni o'chirish (qoldiq ham qaytadi).
router.put('/:id/item', canFinish, (req, res) => {
  const data = readData();
  const r = editCount(data, req.count, { productId: req.body?.product_id, qty: req.body?.qty, reason: req.body?.reason, by: req.user.full_name });
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(data);
  return res.json({ id: r.count.id });
});

router.delete('/:id', canFinish, (req, res) => {
  const data = readData();
  const r = deleteCount(data, req.count, req.user.full_name);
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(data);
  return res.json({ id: r.count.id });
});

export default router;
