// (2026-12-23) Yuk puli: safar (yukka olingan pul) va oldindan to'lovlar.
import { Router } from 'express';
import { readData, writeData } from '../db/store.js';
import { authRequired, permRequired, roleRequired } from '../middleware/auth.js';
import { existingSupplierNames, resolveSupplierName } from '../lib/suppliers.js';
import * as G from '../lib/goodsMoney.js';

const router = Router();
const mayCash = permRequired('kassa_harakat');
router.use(authRequired);

router.get('/', mayCash, (req, res) => {
  const data = readData();
  res.json({ ...G.overview(data), suppliers: existingSupplierNames(data) });
});

// Kirim oynasi va tepadagi eslatma uchun: faqat ochiqlari.
router.get('/open', (req, res) => {
  const p = req.user.permissions || [];
  if (req.user.role !== 'admin' && !p.includes('kirim') && !p.includes('kassa_harakat')) return res.json({ trips: [], advances: [] });
  const v = G.overview(readData());
  res.json({
    trips: v.trips.filter((t) => t.status === 'ochiq').map(({ id, taken_by, naqd, karta }) => ({ id, taken_by, naqd, karta })),
    advances: v.advances.filter((a) => a.status === 'ochiq').map(({ id, supplier_name, goods, left, left_total, late }) => ({ id, supplier_name, goods, left, left_total, late })),
  });
});

// Hamma o'zgarish: xato bo'lsa hech narsa yozilmaydi.
const act = (fn) => (req, res) => {
  const data = readData();
  const r = fn(data, req);
  if (r.error) return res.status(r.status || 400).json({ error: r.error });
  writeData(data);
  if (r.trip) return res.json(G.tripView(data, r.trip));
  if (r.advance) return res.json({ ...G.advanceView(data, r.advance), use: r.use });
  return res.json({ success: true });
};
const trip = (fn) => act((data, req) => { const t = G.findTrip(data, req.params.id); return t ? fn(data, t, req) : { status: 404, error: 'Safar topilmadi' }; });
const adv = (fn) => act((data, req) => { const a = G.findAdvance(data, req.params.id); return a ? fn(data, a, req) : { status: 404, error: "Oldindan to'lov topilmadi" }; });
const named = (data, b) => ({ ...b, ...(b?.supplier_name ? { supplier_name: resolveSupplierName(data, b.supplier_name) || b.supplier_name } : {}) });

router.post('/trips', mayCash, act((data, req) => G.createTrip(data, req.body || {}, req.user)));
router.put('/trips/:id', mayCash, trip((data, t, req) => G.editTrip(data, t, req.body || {}, req.user)));
router.delete('/trips/:id', permRequired('kassa_ochirish'), trip((data, t, req) => G.cancelTrip(t, req.user)));
router.post('/trips/:id/kirim', mayCash, trip((data, t, req) => G.linkKirim(data, t, req.body?.doc, req.body?.on !== false, req.user)));
router.post('/trips/:id/lines', mayCash, trip((data, t, req) => G.addLine(data, t, named(data, req.body), req.user, (p) => req.user.role === 'admin' || (req.user.permissions || []).includes(p))));
router.delete('/trips/:id/lines/:line', mayCash, trip((data, t, req) => G.removeLine(data, t, req.params.line, req.user)));
router.post('/trips/:id/lines/:line/repaid', mayCash, trip((data, t, req) => G.repayOwn(t, req.params.line, req.user)));
router.post('/trips/:id/close', mayCash, trip((data, t, req) => G.closeTrip(data, t, req.user)));
router.post('/trips/:id/reopen', roleRequired('admin'), trip((data, t, req) => G.reopenTrip(t, req.user)));

router.post('/advances', mayCash, act((data, req) => G.createAdvance(data, named(data, req.body), req.user)));
router.put('/advances/:id', mayCash, adv((data, a, req) => G.editAdvance(data, a, req.body || {})));
router.delete('/advances/:id', permRequired('kassa_ochirish'), adv((data, a) => G.cancelAdvance(a)));
router.post('/advances/:id/use', permRequired('kirim'), adv((data, a, req) => G.useAdvance(data, a, req.body?.doc, req.user)));
router.post('/advances/:id/unuse', permRequired('kirim'), adv((data, a, req) => G.unuseAdvance(a, req.body?.doc)));
router.post('/advances/:id/refund', mayCash, adv((data, a, req) => G.refundAdvance(data, a, req.body || {}, req.user)));

export default router;
