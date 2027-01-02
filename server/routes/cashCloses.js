import { anyPerm, CASH } from '../lib/safety.js';
import { Router } from 'express';
import { readData, writeData, nextId } from '../db/store.js';
import { authRequired, roleRequired, permRequired, ensurePerm, ensureDateAllowed } from '../middleware/auth.js';
import { computeCashPosition } from '../lib/cashbook.js';
import { daySummary } from '../lib/dayCash.js';
import { moneyAway } from '../lib/goodsMoney.js';
import { findWallet, walletRows } from '../lib/wallets.js';

const router = Router();

// (25) Kunlik kassa yopish/solishtirish — kun oxirida do'kon egasi
// naqt pulni jismonan sanaydi, tizim esa o'z hisob-kitobi bo'yicha
// "bo'lishi kerak bo'lgan" summani ko'rsatadi. Ikkalasi solishtirilib,
// farq bo'lsa — aniq ko'rinadi. Bu yozuv HECH QANDAY avtomatik tuzatish
// qilmaydi (kassa balansiga ta'sir qilmaydi) — faqat farqni "qayd qilib,
// ko'rsatib beradi" (Anthropic emas, do'kon egasi keyin o'zi qaror
// qabul qiladi). Bu shu bandning asl talabiga mos: "aniqlash va
// ko'rsatish", avtomatik tuzatish emas — chunki noto'g'ri avtomatik
// tuzatish haqiqiy pul yo'qolishini yashirib qo'yishi mumkin.
// (tuzatish 2026-12-02) "Bo'lishi kerak" summa endi Bosh sahifadagi "Kassada
// naqt/karta" bilan AYNAN bir xil formuladan olinadi (lib/cashbook.js).
// Avval bu yerda alohida formula bor edi: u aralash to'lovni (naqd+karta)
// umuman hisobga olmasdi, qarzga sotuvda oldindan to'langan kartani ham
// naqd deb olardi va qaytarilgan pulni noto'g'ri hisoblardi — natijada hech
// narsa yo'qolmagan bo'lsa ham "kassa farqi" chiqib qolishi mumkin edi.
export function computeExpected(data) {
  const { cashOnHand, cardOnHand, wallets } = computeCashPosition(data);
  // (2026-12-23) Yukka olingan / oldindan berilgan, hali kirim qilinmagan pul
  // Posway kassasida turadi, lekin tortmada yo'q. Sanash TORTMA bilan solishtiriladi.
  const away = moneyAway(data);
  return { cashOnHand, cardOnHand, away, wallets: walletRows(data), drawer: { naqd: cashOnHand - away.naqd, karta: cardOnHand - away.karta, ...wallets } };
}

// Hozirgi vaqtda "bo'lishi kerak" bo'lgan summa — yopish oynasini
// ochganda oldindan ko'rsatish uchun (hali saqlanmagan holatda).
router.get('/expected', authRequired, anyPerm(CASH), (req, res) => {
  const data = readData();
  res.json(computeExpected(data));
});

router.get('/', authRequired, anyPerm(CASH), (req, res) => {
  const data = readData();
  const rows = [...(data.cash_closes || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  res.json(rows);
});

router.post('/', authRequired, permRequired('kassa_yopish'), (req, res) => {
  const { actual_naqd, note } = req.body;
  if (actual_naqd === undefined || actual_naqd === null || isNaN(Number(actual_naqd))) {
    return res.status(400).json({ error: "Sanalgan naqt summasini to'g'ri kiriting" });
  }

  const data = readData();
  const { cashOnHand, cardOnHand, away, drawer } = computeExpected(data);
  const actual = Number(actual_naqd);
  const difference = actual - drawer.naqd;

  if (!Array.isArray(data.cash_closes)) data.cash_closes = [];
  const id = nextId(data, 'cash_closes');
  const record = {
    id,
    expected_naqd: drawer.naqd,
    ...(away.naqd ? { posway_naqd: cashOnHand, away_naqd: away.naqd } : {}),
    expected_karta: cardOnHand,
    ...(walletRows(data).some((w) => w.amount) ? { expected_wallets: walletRows(data).filter((w) => w.amount).map(({ key, name, amount }) => ({ key, name, amount })) } : {}),
    actual_naqd: actual,
    difference,
    day: daySummary(data),
    note: note || '',
    resolved: false,
    closed_by: req.user?.full_name || "Noma'lum",
    created_at: new Date().toISOString(),
  };
  data.cash_closes.push(record);
  writeData(data);
  res.json(record);
});

// (25) Farqni keyinroq tushuntirish/hal qilingan deb belgilash — masalan,
// ertasi kuni "bu kamunalgaga ketgan pul edi" deb eslansa, izohni
// yangilab, "tushuntirilgan" deb belgilash mumkin. Bu yozuvning o'zi
// (kutilgan/sanalgan/farq) o'zgarmaydi — faqat izoh va holat yangilanadi;
// haqiqiy tuzatish "Kassa harakati"ga tegishli xarajatni qo'shish orqali
// amalga oshiriladi, bu esa keyingi kunlardagi "bo'lishi kerak" hisobini
// avtomatik to'g'irlaydi.
router.put('/:id', authRequired, permRequired('kassa_yopish'), (req, res) => {
  const data = readData();
  const id = Number(req.params.id);
  const record = (data.cash_closes || []).find((c) => Number(c.id) === id);
  if (!record) return res.status(404).json({ error: 'Yozuv topilmadi' });

  const { note, resolved } = req.body;
  if (note !== undefined) record.note = note;
  if (resolved !== undefined) record.resolved = !!resolved;

  writeData(data);
  res.json(record);
});

router.delete('/:id', authRequired, permRequired('kassa_ochirish'), (req, res) => {
  const data = readData();
  const id = Number(req.params.id);
  const exists = (data.cash_closes || []).some((c) => Number(c.id) === id);
  if (!exists) return res.status(404).json({ error: 'Yozuv topilmadi' });

  data.cash_closes = data.cash_closes.filter((c) => Number(c.id) !== id);
  writeData(data);
  res.json({ success: true });
});

// ---------------------------------------------------------------------
// KASSA TUZATISH / BOSHLANG'ICH KASSA
//
// Posway ishga tushirilganda kassada allaqachon pul bo'ladi (boshlang'ich
// kassa), keyin esa sanalgan pul Posway ko'rsatgichidan farq qilishi
// mumkin (masalan tovarlar hali kiritilmay turib savdo qilingan kunlar).
// Foydalanuvchi HAQIQATDA bor summani kiritadi — farq alohida, ishorali
// yozuv bo'lib saqlanadi: qachon, kim, Posway nima ko'rsatgan edi, aslida
// qancha sanaldi va nima uchun. Bu foyda ham, xarajat ham emas; faqat kassa
// qoldig'ini haqiqatga tenglaydi va umumiy hisobotda alohida ko'rinadi.
// ---------------------------------------------------------------------
router.get('/adjustments', authRequired, anyPerm(CASH), (req, res) => {
  const data = readData();
  const rows = (data.cash_adjustments || []).filter((a) => a.kind !== 'arxiv').sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  res.json(rows);
});

// Haqiqatda bor pulga tenglash yozuvi (ish boshlash kuni ham shundan foydalanadi).
export function addAdjustment(data, { method, wallet = null, kind = 'tuzatish', expected, actual, note = '', cash_close_id = null, by }) {
  if (!Array.isArray(data.cash_adjustments)) data.cash_adjustments = [];
  const record = {
    id: nextId(data, 'cash_adjustments'),
    kind,
    method: wallet ? 'karta' : method,
    ...(wallet ? { wallet: wallet.key, wallet_name: wallet.name } : {}),
    amount: Math.round(actual - expected),
    expected_before: Math.round(expected),
    actual,
    note,
    cash_close_id: cash_close_id ? Number(cash_close_id) : null,
    created_by: by || "Noma'lum",
    created_at: new Date().toISOString(),
  };
  data.cash_adjustments.push(record);
  return record;
}

router.post('/adjust', authRequired, permRequired('kassa_tuzatish'), (req, res) => {
  const { method, actual, kind, note, cash_close_id } = req.body || {};
  const wallet = ['naqd', 'karta'].includes(method) ? null : findWallet(readData(), method);
  if (!wallet && !['naqd', 'karta'].includes(method)) return res.status(400).json({ error: "Naqd yoki kartani tanlang" });
  if (actual === undefined || actual === null || actual === '' || isNaN(Number(actual))) {
    return res.status(400).json({ error: "Haqiqatda bor summani to'g'ri kiriting" });
  }
  const resolvedKind = kind === 'boshlangich' ? 'boshlangich' : 'tuzatish';
  const trimmedNote = String(note || '').trim();
  if (resolvedKind === 'tuzatish' && !trimmedNote) {
    return res.status(400).json({ error: "Farq sababini izohga yozing (masalan: \"Posway'ni ishga tushirish davri\")" });
  }

  const data = readData();
  const expected = computeExpected(data).drawer[method];
  const actualNum = Math.round(Number(actual));
  const amount = Math.round(actualNum - expected);
  if (Math.abs(amount) < 1) return res.status(400).json({ error: "Farq yo'q — Posway allaqachon shu summani ko'rsatyapti" });

  const record = addAdjustment(data, { method, wallet, kind: resolvedKind, expected, actual: actualNum, note: trimmedNote, cash_close_id, by: req.user?.full_name });

  // Kunlik kassa yopishdagi farq shu orqali tenglangan bo'lsa — o'sha
  // yozuv "hal qilindi" deb belgilanadi.
  if (record.cash_close_id) {
    const close = (data.cash_closes || []).find((c) => Number(c.id) === record.cash_close_id);
    if (close) {
      close.resolved = true;
      close.adjustment_id = record.id;
    }
  }

  writeData(data);
  res.json(record);
});

export default router;
