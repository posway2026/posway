import { Router } from 'express';
import { readData, writeData } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { addEslatma, finishEslatma, openEslatma, tellNew } from '../lib/eslatma.js';

// Eslatmalar — faqat do'kon egasiga.
const router = Router();
router.use(authRequired, roleRequired('admin'));
router.get('/', (req, res) => res.json(openEslatma(readData())));
router.post('/', (req, res) => {
  const data = readData();
  const r = addEslatma(data, { text: req.body?.text, due: req.body?.due, by: req.user?.full_name || '' });
  if (r.error) return res.status(400).json({ error: r.error });
  if (!r.dup) { writeData(data); tellNew(r.row).catch(() => {}); }
  res.json(openEslatma(readData()));
});
router.post('/:id/done', (req, res) => {
  const data = readData();
  const r = finishEslatma(data, req.params.id, req.user?.full_name);
  if (r.error) return res.status(404).json({ error: r.error });
  writeData(data);
  res.json(openEslatma(data));
});
export default router;
