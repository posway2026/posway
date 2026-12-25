// (2026-12-25) Posway ko'rik — qoidalari lib/korik.js da.
import { Router } from 'express';
import { authRequired, roleRequired, signMaster } from '../middleware/auth.js';
import * as K from '../lib/korik.js';
import { linkState, connect, setSales, disconnect, sendReport } from '../lib/markazLink.js';
import { errors, addError, clearErrors } from '../lib/errorLog.js';
import { healthCheck } from '../lib/healthCheck.js';
import { clientIp, tooOften } from '../lib/loginGuard.js';
import { deviceName } from '../lib/sessions.js';
import { notifyOwners } from '../lib/customerBot.js';
import { runInBranch, MAIN_BRANCH } from '../db/store.js';
import { TASHKENT_OFFSET_MS } from '../lib/snapshot.js';

const router = Router();
const tell = (t) => runInBranch(MAIN_BRANCH, () => notifyOwners(t).catch(() => {}));
const hm = (ms) => new Date(ms + TASHKENT_OFFSET_MS).toISOString().slice(11, 16);
const MODE = { kor: "faqat ko'rish", tuzat: "ko'rish va tuzatish" };
const owner = [authRequired, roleRequired('admin'), (req, res, next) => (req.user.master ? res.status(403).json({ error: "Buni faqat do'kon egasi qiladi" }) : next())];

// ---------- Do'kon egasi ----------
router.get('/', owner, (req, res) => res.json({ ...K.state(), history: K.history() }));
router.get('/state', owner, (req, res) => res.json(K.state()));
router.post('/open', owner, (req, res) => {
  const d = K.openDoor({ hours: req.body?.hours, mode: req.body?.mode, by: req.user.full_name });
  sendReport();
  tell(`🛠 Posway ko'rik uchun ruxsat berildi: ${MODE[d.mode]}, soat ${hm(d.until)} gacha.\nBergan: ${d.by}.\n\nBu siz bo'lmasangiz: Posway → Sozlamalar → «Posway ko'rik» → «Yopish».`);
  res.json({ ...K.state(), history: K.history() });
});
router.post('/close', owner, (req, res) => {
  K.closeDoor("Do'kon egasi yopdi");
  sendReport();
  res.json({ ...K.state(), history: K.history() });
});
router.post('/approve', owner, (req, res) => {
  const r = K.approve(req.body?.num);
  if (r.error) return res.status(400).json(r);
  sendReport();
  tell(`🛠 Posway ustasi kirdi (${MODE[r.session.mode]}), soat ${hm(r.session.until)} gacha.\nQurilma: ${r.from}`);
  return res.json({ ...K.state(), history: K.history() });
});

// ---------- Boshqaruv markaziga ulanish ----------
router.get('/link', owner, (req, res) => res.json(linkState()));
router.post('/link', owner, async (req, res) => { const r = await connect(req.body || {}); return r.linked ? res.json(r) : res.status(400).json(r); });
router.put('/link', owner, async (req, res) => { const r = await setSales(req.body?.sales === true); return r.linked ? res.json(r) : res.status(400).json(r); });
router.delete('/link', owner, (req, res) => res.json(disconnect()));

// ---------- Usta ----------
router.post('/ask', (req, res) => {
  if (tooOften(`korik|${clientIp(req)}`, 10, 10 * 60000)) return res.status(429).json({ error: "Juda ko'p so'raldi. 10 daqiqadan keyin urinib ko'ring." });
  const r = K.ask(deviceName(req));
  return r.error ? res.status(r.status).json(r) : res.json(r);
});
router.post('/wait', (req, res) => {
  const r = K.poll(req.body?.id, req.body?.secret);
  if (r.state !== 'ruxsat') return res.json({ state: r.state });
  return res.json({ state: 'ruxsat', token: signMaster(r.session) });
});
router.post('/leave', authRequired, (req, res) => {
  if (!req.user.master) return res.status(403).json({ error: 'Siz usta emassiz' });
  const row = K.leave();
  sendReport();
  tell(`🛠 Posway ustasi chiqdi. O'zgarishlar: ${row?.log.length || 0} ta. Ro'yxati: Sozlamalar → «Posway ko'rik».`);
  return res.json({ ok: true });
});

// ---------- Tekshiruv: egasi ham, usta ham ko'radi ----------
router.get('/check', authRequired, roleRequired('admin'), (req, res) => res.json({
  errors: errors(), health: healthCheck(),
  server: { version: String(process.env.RENDER_GIT_COMMIT || '').slice(0, 7), up_min: Math.round(process.uptime() / 60), memory_mb: Math.round(process.memoryUsage().rss / 1048576) },
}));
router.delete('/errors', authRequired, roleRequired('admin'), (req, res) => { clearErrors(); res.json({ ok: true }); });
export default router;

// Ekrandagi xato (har qanday xodimdan)
export const errorsRouter = Router();
errorsRouter.post('/', authRequired, (req, res) => {
  if (tooOften(`xato|${req.user.id}`, 20, 60000)) return res.json({ ok: true });
  const s = (v, n) => String(v || '').slice(0, n);
  addError({ kind: 'ekran', text: s(req.body?.text, 600), where: s(req.body?.where, 200), stack: s(req.body?.stack, 3000) });
  return res.json({ ok: true });
});
