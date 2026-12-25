// (2026-12-25) Boshqaruv markazi — qoidalari lib/markaz.js da.
import { Router } from 'express';
import { authRequired, roleRequired } from '../middleware/auth.js';
import * as M from '../lib/markaz.js';
import { isVendor } from '../lib/license.js';
import { clientIp, tooOften } from '../lib/loginGuard.js';

const router = Router();
// Boshqa do'konlarning serverida bu bo'lim umuman yo'q.
router.use((req, res, next) => (isVendor() ? next() : res.status(404).json({ error: 'Topilmadi' })));
const slow = (name, max) => (req, res, next) => (tooOften(`${name}|${clientIp(req)}`, max, 60000) ? res.status(429).json({ error: "So'rov juda ko'p" }) : next());
const out = (res, r) => (r.error ? res.status(r.status || 400).json({ error: r.error }) : res.json(r));

router.post('/join', slow('markaz-join', 10), (req, res) => out(res, M.join(req.body || {})));
router.post('/report', slow('markaz-report', 120), (req, res) => out(res, M.report(req.headers['x-dokon'], req.headers['x-kalit'], req.body)));

router.use(authRequired, roleRequired('admin'));
const all = (res, r) => (r.error ? out(res, r) : res.json({ ...M.view(), ...r }));
router.get('/', (req, res) => res.json(M.view()));
router.post('/shops', (req, res) => all(res, M.addShop(req.body)));
router.put('/shops/:id', (req, res) => all(res, M.editShop(req.params.id, req.body)));
router.delete('/shops/:id', (req, res) => all(res, M.removeShop(req.params.id)));
router.post('/shops/:id/code', (req, res) => all(res, M.newCode(req.params.id)));
router.post('/shops/:id/payments', (req, res) => all(res, M.addPayment(req.params.id, req.body || {})));
router.delete('/shops/:id/payments/:pid', (req, res) => all(res, M.removePayment(req.params.id, req.params.pid)));
export default router;
