// ---------------------------------------------------------------------
// (2026-12-14) KUTILAYOTGAN KIRIMLAR VA «⚡ TEZ KIRIM».
//
//   GET  /api/pending-kirims            — ro'yxat (kutilayotganlar + oxirgilari)
//   GET  /api/pending-kirims/alerts     — bildirishnoma (har 20 soniyada)
//   GET  /api/pending-kirims/:id        — bittasi (formani to'ldirish uchun)
//   POST /api/pending-kirims/:id/cancel — bekor qilish (hech narsa o'zgarmaydi)
//   POST /api/pending-kirims/parse-text — Tez kirim: gapirilgan/yozilgan
//        matnni AI ajratadi → kirim formasi qatorlari (saqlanmaydi).
//
// Kutilayotgan kirimni KIRIM QILISH — odatdagi kirim yo'li orqali
// (/api/supplier-debts/:nom/kirim, pending_kirim_id bilan). Ruxsat:
// admin va «kirim» huquqi bor xodim.
// ---------------------------------------------------------------------
import { Router } from 'express';
import { readData, writeData } from '../db/store.js';
import { authRequired, permRequired } from '../middleware/auth.js';
import { pendingList, findPending, pendingAlerts, buildKirimDraft } from '../lib/pendingKirim.js';

const router = Router();

router.get('/', authRequired, permRequired('kirim'), (req, res) => {
  const data = readData();
  const list = pendingList(data);
  const open = list.filter((p) => p.status === 'pending').sort((a, b) => Number(b.id) - Number(a.id));
  const closed = list.filter((p) => p.status !== 'pending').sort((a, b) => String(b.done_at || b.cancelled_at || '').localeCompare(String(a.done_at || a.cancelled_at || ''))).slice(0, 20);
  res.json({ open, closed });
});

router.get('/alerts', authRequired, permRequired('kirim'), (req, res) => {
  res.json(pendingAlerts(readData()));
});

// ---------- Tez kirim (Posway ichida) ----------
const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';

const PARSE_PROMPT = `Sen avtozapchast do'konining yuk kirimi yordamchisisan. Foydalanuvchi ta'minotchidan kelgan yukni o'zbek tilida gapirib yoki yozib aytdi (ovozdan matnga aylantirilgan bo'lishi mumkin — xatolar, tinish belgisiz, raqamlar so'z bilan: "yuz ming" = 100000, "bir yarim million" = 1500000, "150 ming" = 150000, "o'n besh" = 15).

Matndan FAQAT quyidagi JSON obyektni qaytar, boshqa hech narsa yozma:
{
  "tolov": "naqd" | "karta" | "nasiya" | "aralash" | "boshlangich" | "",
  "naqd_summa": son yoki null, "karta_summa": son yoki null, "nasiya_summa": son yoki null,
  "izoh": "",
  "mahsulotlar": [
    {"nomi": "mahsulot nomi (rangi, o'lchami, nechtalik ekani bilan)", "holat": "bor" | "yangi" | "", "soni": son, "tan_narx": son, "sotish_narxi": son yoki null, "kafolat_kun": son yoki null, "brend": "", "turi": "", "mashina": "", "birlik": "dona"}
  ]
}

Qoidalar:
- Har bir mahsulot alohida element. "va davom ettirsam", "keyingisi", "yana" — yangi mahsulot boshlanishi.
- "tan narxi" / "kelish narxi" / "olingan narxi" → tan_narx (1 donasi). "sotilishi" / "sotish narxi" / "sotaman" → sotish_narxi.
- "do'konda bor edi" / "bor" / "eskisi" → holat "bor"; "yangi mahsulot" / "yangi" → holat "yangi"; aytilmasa "".
- "kafolat bir kun" → kafolat_kun 1; "kafolat yo'q" / "kafolatsiz" → 0; aytilmasa null.
- To'lov: "naqd" / "karta" / "nasiya" (qarzga) / bir nechtasi summalar bilan bo'lsa "aralash".
- Yuk hozir sotib olinmagan, do'konda OLDINDAN bor bo'lsa ("oldindan bor yuk", "do'kondagi qoldiq", "boshlang'ich qoldiq", "sanab kiritaman", "to'lovsiz") → "boshlangich".
- "turi": GM / original, OEM / xitoy, B/U / ishlatilgan — aytilsa yoz, aks holda "".
- "birlik": dona, kg, gramm, metr, litr — aytilmasa "dona".
- Matnda yo'q narsani TO'QIMA: aytilmagan narx — null, aytilmagan son — null.
- Ta'minotchi ismi aytilsa ham uni yozma (ta'minotchi allaqachon tanlangan).`;

function extractJsonObject(text) {
  if (!text) return null;
  const cleaned = String(text).trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
  try {
    const v = JSON.parse(cleaned);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const v = JSON.parse(m[0]);
        if (v && typeof v === 'object') return v;
      } catch { /* pastda null */ }
    }
  }
  return null;
}

router.post('/parse-text', authRequired, permRequired('kirim'), async (req, res) => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return res.status(400).json({ error: "AI hali sozlanmagan — serverga ANTHROPIC_API_KEY kaliti qo'shilishi kerak (Render → Environment)." });
  }
  const text = String(req.body?.text || '').trim();
  if (text.length < 5) return res.status(400).json({ error: 'Kirimni gapiring yoki yozing' });
  if (text.length > 6000) return res.status(400).json({ error: 'Matn juda uzun — bo\'lib kiriting' });

  let response;
  let body;
  try {
    response = await fetch(ANTHROPIC_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 4096,
        system: PARSE_PROMPT,
        messages: [{ role: 'user', content: text }],
      }),
    });
    body = await response.json();
  } catch (err) {
    return res.status(502).json({ error: err.message || "AI bilan bog'lanib bo'lmadi" });
  }
  if (!response.ok) return res.status(502).json({ error: body?.error?.message || `AI xatosi (${response.status})` });
  const out = (body.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  const parsed = extractJsonObject(out);
  if (!parsed || !Array.isArray(parsed.mahsulotlar)) {
    return res.status(502).json({ error: "AI javobini tushunib bo'lmadi — qayta urinib ko'ring yoki aniqroq ayting." });
  }
  const data = readData();
  const draft = buildKirimDraft(data, { ...parsed, taminotchi: req.body?.supplier_name || '' }, { needSupplier: false });
  // Tez kirimda to'lov aytilmagan bo'lsa — formada odatdagidek tanlanadi.
  const problems = draft.problems.filter((p) => !/^To'lov turi aytilmadi/.test(p) && !/^Ta'minotchi/.test(p));
  res.json({ items: draft.items, payment: draft.payment, total: draft.total, problems });
});

router.get('/:id', authRequired, permRequired('kirim'), (req, res) => {
  const p = findPending(readData(), req.params.id);
  if (!p) return res.status(404).json({ error: 'Kutilayotgan kirim topilmadi' });
  res.json(p);
});

router.post('/:id/cancel', authRequired, permRequired('kirim'), (req, res) => {
  const data = readData();
  const p = findPending(data, req.params.id);
  if (!p) return res.status(404).json({ error: 'Kutilayotgan kirim topilmadi' });
  if (p.status !== 'pending') return res.status(400).json({ error: p.status === 'done' ? 'Bu allaqachon kirim qilingan' : 'Bu allaqachon bekor qilingan' });
  p.status = 'cancelled';
  p.cancelled_at = new Date().toISOString();
  p.cancelled_by = req.user?.full_name || '';
  p.cancel_reason = String(req.body?.reason || '').slice(0, 200);
  writeData(data);
  res.json({ success: true });
});

export default router;
