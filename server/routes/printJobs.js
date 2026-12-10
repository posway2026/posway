import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import { addJob, claimJobs, finishJob, retryJob, getJob, listJobs, pendingCount } from '../lib/printQueue.js';

// (2026-12-10) Umumiy printer navbati — lib/printQueue.js'ga qarang.
const router = Router();

// Telefon/planshet: chek yoki etiketkani kassa printeriga yuborish.
router.post('/', authRequired, (req, res) => {
  const r = addJob({
    kind: req.body?.kind,
    html: req.body?.html,
    widthMm: req.body?.widthMm,
    copies: req.body?.copies,
    title: req.body?.title,
    createdBy: req.user?.full_name,
    userId: req.user?.id,
  });
  if (r.error) return res.status(400).json({ error: r.error });
  res.json(r.job);
});

// Kassa kompyuteri (Posway printer o'rnatilgan): navbatdagilarni olish.
router.post('/claim', authRequired, (req, res) => {
  res.json(claimJobs(req.body?.station || req.user?.full_name));
});

router.post('/:id/done', authRequired, (req, res) => {
  const r = finishJob(req.params.id, req.body?.ok !== false, req.body?.error);
  if (r.error) return res.status(404).json({ error: r.error });
  res.json(r.job);
});

router.post('/:id/retry', authRequired, (req, res) => {
  const r = retryJob(req.params.id);
  if (r.error) return res.status(400).json({ error: r.error });
  res.json(r.job);
});

router.get('/', authRequired, (req, res) => {
  res.json({ jobs: listJobs(), pending: pendingCount() });
});

router.get('/:id', authRequired, (req, res) => {
  const j = getJob(req.params.id);
  if (!j) return res.status(404).json({ error: "Buyruq topilmadi (server qayta ishga tushgan bo'lishi mumkin) — qayta yuboring" });
  res.json(j);
});

export default router;
