import { Router } from 'express';
import { readData, whenSaved } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { createBackup, sendBackupToOwners } from '../lib/backup.js';
import { alarm } from '../lib/passwordReset.js';
import { getOwnerIds, isConfigured, sendDocument } from '../lib/telegram.js';
import { archives, fullView, makeArchive, preview, undoArchive } from '../lib/yearArchive.js';
import { renderYearPdf, yearFileName } from '../lib/yearReport.js';
import { TASHKENT_OFFSET_MS } from '../lib/snapshot.js';
import { passwordOk } from './backup.js';

// (2027-01-02) Yillik arxiv va yillik hisobot — faqat do'kon egasi.
const router = Router();
router.use(authRequired, roleRequired('admin'));

const thisYear = () => new Date(Date.now() + TASHKENT_OFFSET_MS).getUTCFullYear();
const view = (a) => ({ key: a.key, year: a.year, at: a.at, by: a.by, first: a.first, cutoff: a.cutoff, sales: a.sales, rows: a.rows, bytes: a.bytes, file: a.file, back: (a.revived?.sales || []).length });

router.get('/', (req, res) => {
  const data = readData();
  const list = archives(data);
  const ready = preview(data);
  const first = [...(data.sales || []), ...list.map((a) => ({ created_at: a.first }))].reduce((m, s) => (s.created_at && (!m || s.created_at < m) ? s.created_at : m), '');
  const from = first ? new Date(Date.parse(first) + TASHKENT_OFFSET_MS).getUTCFullYear() : thisYear();
  const years = [];
  for (let y = thisYear(); y >= from; y -= 1) years.push(y);
  res.json({ ready, list: list.map(view).reverse(), years, bot: isConfigured() && getOwnerIds().length > 0 });
});

// Yopilgan yilning oxirgi holati (qarzlar, pul) arxivlangan kundan olinadi.
async function yearData() {
  const data = readData();
  const all = await fullView(data);
  const meta = { ...data.meta, archives: [], year_closed: archives(data).map((a) => ({ year: a.year, at: a.at, statement: a.statement })) };
  return new Proxy(all, { get: (t, k) => (k === 'meta' ? meta : t[k]) });
}

router.get('/pdf/:year(\\d{4})', async (req, res) => {
  const year = Number(req.params.year);
  if (year < 2020 || year > thisYear()) return res.status(400).json({ error: "Yil noto'g'ri" });
  try {
    const { buffer } = await renderYearPdf(await yearData(), year);
    res.setHeader('Content-Type', 'application/pdf');
    return res.send(buffer);
  } catch (err) {
    console.error('❌ Yillik hisobot:', err);
    return res.status(500).json({ error: 'Hisobotni tayyorlashda xato' });
  }
});

let busy = false;
const locked = (fn) => async (req, res) => {
  if (!passwordOk(req, res)) return undefined;
  if (busy) return res.status(409).json({ error: 'Hozir bajarilmoqda, kuting' });
  busy = true;
  try { await fn(req, res); } catch (err) {
    console.error('❌ Yillik arxiv:', err);
    if (!res.headersSent) res.status(500).json({ error: err.mismatch ? "Hisob tekshiruvda mos kelmadi, shuning uchun hech narsa o'zgartirilmadi. Posway xizmatiga ayting." : "Bajarib bo'lmadi, hech narsa o'zgarmadi. Birozdan keyin qayta urinib ko'ring." });
  } finally { busy = false; }
  return undefined;
};

router.post('/', locked(async (req, res) => {
  if (!preview(readData()).rows) return res.status(400).json({ error: "Arxivga o'tadigan eski yozuv yo'q" });
  await createBackup('yillik arxivdan oldin');
  const r = await makeArchive(req.user.full_name);
  if (r.error) return res.status(409).json({ error: r.error });
  const saved = await whenSaved(30000);
  res.json({ success: true, saved, archive: view(r.entry) });
  // Yillik hisobot va to'liq nusxa (arxivi bilan) egasining botiga.
  (async () => {
    if (!isConfigured()) return;
    const { buffer } = await renderYearPdf(await yearData(), r.entry.year);
    for (const id of getOwnerIds()) await sendDocument(id, buffer, yearFileName(r.entry.year), `📚 ${r.entry.year} yil hisoboti. ${r.entry.sales} ta chek arxivga o'tdi, hech narsa o'chmadi.`);
    await sendBackupToOwners(`${r.entry.year} yil arxivi bilan to'liq nusxa`);
  })().catch((err) => console.log(`⚠️ Yillik hisobot botga bormadi: ${err.message}`));
  return undefined;
}));

router.post('/undo', locked(async (req, res) => {
  const r = await undoArchive(String(req.body?.key || ''));
  if (r.error) return res.status(400).json({ error: r.error });
  res.json({ success: true, saved: await whenSaved(30000) });
  alarm(`↩️ Posway'da ${r.entry.year} yil arxivi qaytarildi (${req.user.full_name}).`);
  return undefined;
}));

export default router;
