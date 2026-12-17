import { Router } from 'express';
import { readData, writeData } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { cleanServerPayment, serverPaymentState, markPaid, undoPaid, today, STEPS, CARD_STEPS } from '../lib/serverPayment.js';

// (2026-12-16) Server to'lovi — faqat do'kon egasi.
const router = Router();
router.use(authRequired, roleRequired('admin'));

const state = () => ({ ...serverPaymentState(readData()), steps: STEPS, card_steps: CARD_STEPS });

router.get('/', (req, res) => res.json(state()));

router.put('/', (req, res) => {
  const data = readData();
  const r = cleanServerPayment(req.body, data.meta?.server_payment);
  if (r.error) return res.status(400).json({ error: r.error });
  if (!data.meta) data.meta = {};
  data.meta.server_payment = r.value;
  writeData(data);
  res.json(state());
});

router.post('/paid', (req, res) => {
  const data = readData();
  const r = markPaid(data, String(req.body?.for_date || ''), req.user.full_name);
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(data);
  res.json(state());
});

router.post('/undo', (req, res) => {
  const data = readData();
  const r = undoPaid(data);
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(data);
  res.json(state());
});

// Karta ogohlantirishi: «Ko'rdim» — Posway'da bir hafta yashirinadi.
router.post('/card-seen', (req, res) => {
  const data = readData();
  if (data.meta?.server_payment) {
    data.meta.server_payment.card_seen = today();
    writeData(data);
  }
  res.json(state());
});

export default router;
