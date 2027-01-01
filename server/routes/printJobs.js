import { Router } from 'express';
import { authRequired } from '../middleware/auth.js';
import { addJob, stationReady, claimJobs, finishJob, releaseJobs, dismissJobs, getJob, listWaiting } from '../lib/printQueue.js';

// (2026-12-10) Umumiy printer navbati — lib/printQueue.js'ga qarang.
const router = Router();
router.use(authRequired);

// Chek yoki etiketkani kassa printeriga yuborish. held — printer o'chiq (sababi).
router.post('/', (req, res) => {
  const { kind, html, widthMm, copies, title, held } = req.body || {};
  const r = addJob({ kind, html, widthMm, copies, title, held, createdBy: req.user?.full_name, userId: req.user?.id });
  if (r.error) return res.status(400).json({ error: r.error });
  return res.json(r.job);
});

// Kassa kompyuteri (Posway printer o'rnatilgan): navbatdagilarni olish.
router.post('/claim', (req, res) => {
  const list = claimJobs(req.body?.station || req.user?.full_name, req.body?.kinds);
  // Eski versiyadagi ochiq sahifa oddiy ro'yxat kutadi.
  res.json(req.body?.kinds ? { jobs: list, waiting: listWaiting().map(({ id, kind, title }) => ({ id, kind, title })) } : list);
});

router.post('/release', (req, res) => { const count = releaseJobs(req.body?.ids); res.json({ count, jobs: listWaiting() }); });
router.post('/dismiss', (req, res) => { const count = dismissJobs(req.body?.ids); res.json({ count, jobs: listWaiting() }); });

router.post('/:id/done', (req, res) => {
  const r = finishJob(req.params.id, req.body?.ok !== false, req.body?.error);
  if (r.error) return res.status(404).json({ error: r.error });
  return res.json(r.job);
});

router.get('/', (req, res) => res.json({ jobs: listWaiting() }));

router.get('/station', (req, res) => res.json({ chek: stationReady('chek'), label: stationReady('label') }));

router.get('/:id', (req, res) => {
  const j = getJob(req.params.id, req.query.html === '1');
  if (!j) return res.status(404).json({ error: "Buyruq topilmadi, qaytadan yuboring" });
  return res.json(j);
});

export default router;
