import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { readData, listSnapshots, readSnapshot, currentBranchId } from '../db/store.js';
import { openTransfersOf } from '../lib/branches.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { isConfigured } from '../lib/telegram.js';
import { buildFile, backupFileName, parseBackup, describeData, createBackup, sendBackupToOwners, restoreBackup, startFromZero, removeBackup } from '../lib/backup.js';
import { clientIp, waitMinutes, waitText, failed, passed } from '../lib/loginGuard.js';
import { alarm } from '../lib/passwordReset.js';
import { photoState, photoPart, sendPhotosToOwners, restorePhotos } from '../lib/photoBackup.js';

// (2026-12-15) Zaxira nusxa — faqat do'kon egasi (admin). Tiklash uchun
// parol qayta so'raladi: ochiq qolgan kassadan hech kim bosib yubormasin.
const router = Router();
router.use(authRequired, roleRequired('admin'));

const wrap = (fn) => (req, res) => fn(req, res).catch((err) => {
  console.error('❌ Zaxira nusxa:', err);
  if (!res.headersSent) res.status(500).json({ error: "Bajarib bo'lmadi — hech narsa o'chirilmadi. Birozdan keyin qayta urinib ko'ring." });
});

export function passwordOk(req, res) {
  const u = readData().users.find((x) => Number(x.id) === Number(req.user.id));
  const ip = clientIp(req);
  const wait = waitMinutes(ip, u?.username, true);
  if (wait) { res.status(429).json({ error: waitText(wait) }); return false; }
  if (u && bcrypt.compareSync(String(req.body?.password || ''), u.password_hash)) { passed(ip, u.username); return true; }
  failed(ip, u?.username);
  res.status(400).json({ error: "Parol noto'g'ri" });
  return false;
}

// Tanlangan nusxa: bazadagi (id) yoki yuklangan fayl (base64).
async function pick(req, res) {
  let buffer = null;
  if (req.body?.id) buffer = await readSnapshot(req.body.id);
  else if (typeof req.body?.file === 'string') buffer = Buffer.from(req.body.file, 'base64');
  if (!buffer || buffer.length === 0) {
    res.status(404).json({ error: 'Nusxa topilmadi' });
    return null;
  }
  const parsed = parseBackup(buffer);
  if (parsed.error) {
    res.status(400).json({ error: parsed.error });
    return null;
  }
  return parsed;
}

router.get('/', wrap(async (req, res) => {
  const data = readData();
  res.json({
    now: describeData(data),
    nightly: data.meta?.backup || {},
    bot: isConfigured(),
    started_clean_at: data.meta?.started_clean_at || null,
    items: await listSnapshots(),
    photos: await photoState(data),
  });
}));

router.post('/', wrap(async (req, res) => {
  const b = await createBackup();
  res.json({ success: true, id: b.id });
}));

router.post('/send', wrap(async (req, res) => {
  const sent = await sendBackupToOwners('Zaxira nusxa');
  if (sent === 0) return res.status(400).json({ error: "Botga yuborib bo'lmadi — Telegram bot sozlanganini tekshiring" });
  res.json({ success: true, sent });
}));

// ---------- Rasmlar (alohida fayllarda) ----------
router.post('/photos/send', wrap(async (req, res) => {
  const r = await sendPhotosToOwners({ all: true });
  if (r.error) return res.status(r.status || 400).json({ error: r.error });
  res.json(r);
}));
router.get('/photos/file/:n(\\d+)', wrap(async (req, res) => {
  const p = await photoPart(Number(req.params.n));
  if (!p) return res.status(404).json({ error: "Rasm yo'q" });
  res.json({ name: p.name, parts: p.parts, file: p.buffer.toString('base64') });
}));
// Faqat yetishmayotgan rasmni qo'shadi, hech narsani o'chirmaydi.
router.post('/photos/restore', wrap(async (req, res) => {
  const r = await restorePhotos(Buffer.from(String(req.body?.file || ''), 'base64'));
  if (r.error) return res.status(400).json(r);
  res.json({ ...r, photos: await photoState(readData()) });
}));

router.delete('/:id', wrap(async (req, res) => {
  const { status, ...r } = await removeBackup(req.params.id);
  res.status(status || 200).json(r);
}));

// (2026-12-24) Butun do'kon bitta faylda — parolsiz berilmaydi va egasiga xabar boradi.
router.post('/file', wrap(async (req, res) => {
  if (!passwordOk(req, res)) return;
  alarm(`💾 Posway zaxira nusxasi yuklab olindi (${req.user.full_name}).\n\nBu siz bo'lmasangiz, parolni darhol almashtiring: botda /parol.`);
  const b = await buildFile(readData());
  res.json({ name: backupFileName(b.created_at), file: b.buffer.toString('base64') });
}));

router.post('/check', wrap(async (req, res) => {
  const p = await pick(req, res);
  if (p) res.json({ created_at: p.created_at, info: p.info, now: describeData(readData()) });
}));

router.post('/restore', wrap(async (req, res) => {
  if (!passwordOk(req, res) || !transfersClosed(res)) return;
  const p = await pick(req, res);
  if (!p) return;
  const r = await restoreBackup(p, req.user.id);
  if (r.error) return res.status(400).json({ error: r.error });
  res.json({ success: true, ...r });
  alarm(`↩️ Posway nusxadan tiklandi (${req.user.full_name}). Oldingi holat ham saqlab qo'yildi.`);
}));

// (2026-12-15) Noldan boshlash: parol + "NOLDAN" so'zi.
// Yo'lda mol turganda daftar orqaga qaytarilsa yoki tozalansa, o'sha mol ikki
// marta sanalib ketadi — avval jo'natmalar yakunlansin.
function transfersClosed(res) {
  if (openTransfersOf(currentBranchId()).length === 0) return true;
  res.status(400).json({ error: "Bu filialda yo'ldagi yoki kam kelib, hali aniqlanmagan mahsulot bor. Avval «Filialga jo'natish» bo'limida yakunlang." });
  return false;
}

let resetting = false;
router.post('/reset', wrap(async (req, res) => {
  if (String(req.body?.confirm || '').trim().toUpperCase() !== 'NOLDAN') return res.status(400).json({ error: 'Tasdiqlash uchun NOLDAN deb yozing' });
  if (!passwordOk(req, res) || !transfersClosed(res)) return;
  if (resetting) return res.status(409).json({ error: 'Hozir bajarilmoqda — kuting' });
  resetting = true;
  try {
    const r = await startFromZero({
      keepProducts: req.body?.keep_products !== false,
      keepCustomers: req.body?.keep_customers !== false,
      keepSuppliers: req.body?.keep_suppliers !== false,
    }, req.user.full_name);
    res.json({ success: true, ...r });
  } finally {
    resetting = false;
  }
}));

export default router;
