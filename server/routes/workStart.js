import { Router } from 'express';
import { readData, writeData, whenSaved } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { createBackup } from '../lib/backup.js';
import { alarm } from '../lib/passwordReset.js';
import { findWallet } from '../lib/wallets.js';
import { canUndo, markStart, startWarnings, statement, undoUntil, workStart } from '../lib/workStart.js';
import { addAdjustment } from './cashCloses.js';
import { passwordOk } from './backup.js';

// (2027-01-01) Ish boshlash kuni — faqat do'kon egasi, parol bilan.
const router = Router();
router.use(authRequired, roleRequired('admin'));

// Ko'rib turgan raqamlari bosgan paytda ham o'shami (boshqa kassada savdo bo'lib qolishi mumkin).
const mark = (st) => [st.stock, st.customer_debt, st.supplier_debt, st.prepaid_total, st.delivery, ...st.cash.map((c) => `${c.key}:${c.amount}:${c.drawer}`)].join('|');

router.get('/', (req, res) => {
  const data = readData();
  const now = statement(data);
  const w = workStart(data);
  res.json({ started: w ? { at: w.at, by: w.by, statement: w.statement, undo_until: canUndo(w) ? undoUntil(w) : null } : null, now, seen: mark(now), warnings: w ? [] : startWarnings(data) });
});

let busy = false;
router.post('/', async (req, res) => {
  if (workStart(readData())) return res.status(400).json({ error: 'Ish boshlash kuni allaqachon belgilangan' });
  const actual = {};
  for (const c of statement(readData()).cash) {
    const v = req.body?.actual?.[c.key];
    if (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) || Number(v) < 0) return res.status(400).json({ error: `${c.name}: haqiqatda bor pulni yozing (yo'q bo'lsa 0)` });
    actual[c.key] = Math.round(Number(v));
  }
  if (!passwordOk(req, res)) return undefined;
  if (busy) return res.status(409).json({ error: 'Hozir bajarilmoqda, kuting' });
  busy = true;
  try {
    await createBackup('ish boshlashdan oldin');
    // Nusxa yozilguncha savdo bo'lib qolgan bo'lsa ham shu yerda seziladi; pastda kutish yo'q.
    const data = readData();
    const now = statement(data);
    if (req.body?.seen !== mark(now)) return res.status(409).json({ error: "Shu orada hisob o'zgardi (savdo yoki kirim bo'ldi). Raqamlarni qayta ko'rib chiqing.", changed: true });
    for (const c of now.cash) {
      if (actual[c.key] === c.drawer) continue;
      const wallet = ['naqd', 'karta'].includes(c.key) ? null : findWallet(data, c.key);
      addAdjustment(data, { method: c.key, wallet, expected: c.drawer, actual: actual[c.key], note: 'Ish boshlash kuni: sanab tenglandi', by: req.user.full_name });
    }
    const w = markStart(data, req.user.full_name);
    writeData(data);
    const saved = await whenSaved(20000);
    res.json({ success: true, saved, started: { at: w.at, by: w.by, statement: w.statement } });
    alarm(`🚀 Posway'da ish boshlash kuni belgilandi (${req.user.full_name}). Foyda shu paytdan 0 dan hisoblanadi.`);
  } catch (err) {
    console.error('❌ Ish boshlash kuni:', err);
    if (!res.headersSent) res.status(500).json({ error: "Bajarib bo'lmadi, hech narsa o'zgarmadi. Birozdan keyin qayta urinib ko'ring." });
  } finally {
    busy = false;
  }
  return undefined;
});

// Adashib bosilgan bo'lsa: belgi olinadi, arxiv yana umumiy hisobga qo'shiladi.
router.post('/cancel', (req, res) => {
  const data = readData();
  if (!workStart(data)) return res.status(400).json({ error: 'Ish boshlash kuni belgilanmagan' });
  if (!canUndo(workStart(data))) return res.status(400).json({ error: "Bir kundan oshdi, endi bekor qilib bo'lmaydi" });
  if (!passwordOk(req, res)) return undefined;
  delete data.meta.work_start;
  writeData(data);
  res.json({ success: true });
  alarm(`↩️ Posway'da ish boshlash kuni bekor qilindi (${req.user.full_name}).`);
  return undefined;
});

export default router;
