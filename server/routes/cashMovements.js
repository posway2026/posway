import { noteStaffLimit, saveStaffLimits, staffLimits } from '../lib/limits.js';
import { anyPerm, CASH } from '../lib/safety.js';
import { Router } from 'express';
import { readData, writeData, nextId, currentBranchId } from '../db/store.js';
import { canEnter } from '../lib/branches.js';
import { authRequired, permRequired, roleRequired, ensurePerm, ensureDateAllowed } from '../middleware/auth.js';
import { REFUND_CATEGORY, STAFF_CATEGORY } from '../lib/cashbook.js';
import { TAX_CATEGORY, TRANSFER_CATEGORY, resolveMethod, transferToCard, walletBalances, walletName, walletRows } from '../lib/wallets.js';

const router = Router();

// Mijozga pul qaytarish yozuvlari vozvrat qilinganda AVTOMATIK yoziladi va
// kassa hisobining (lib/cashbook.js) bir qismi — ularni qo'lda tahrirlash yoki
// o'chirish hisobni buzadi, shuning uchun taqiqlanadi.
const REFUND_LOCKED_ERROR =
  "Mijozga pul qaytarish yozuvini o'zgartirib yoki o'chirib bo'lmaydi — u vozvrat qilinganda avtomatik yoziladi va kassa hisobining bir qismi.";

// (2026-12-16) Kirimga ketgan pul shu kirimning o'zidan boshqariladi. Avval bu
// yerdan o'chirilsa pul kassaga qaytib, mol esa qoldiqda qolib ketardi.
const KIRIM_LOCKED_ERROR =
  "Bu pul mahsulot kirimiga ketgan. Kirimning o'zini oching va o'sha yerda tuzating yoki o'chiring — shunda pul ham, mahsulot ham birga to'g'rilanadi.";

const TAX_LOCKED_ERROR = "Bu soliqni Posway QR to'lovdan o'zi hisoblagan, uni o'zgartirib bo'lmaydi.";
const TRANSFER_LOCKED_ERROR = "Kartaga o'tkazma tahrirlanmaydi. Xato bo'lsa o'chiring va qaytadan o'tkazing.";
const own = (c) => c === REFUND_CATEGORY || c === TAX_CATEGORY || c === TRANSFER_CATEGORY;

// Usul (naqd, karta yoki QR hisob). Hisobda bor puldan ko'p yozilmaydi.
function pickMethod(data, value, amount, before = null) {
  const m = resolveMethod(data, value);
  if (m.error || !m.wallet) return m;
  const have = walletBalances(data)[m.wallet] + (before?.wallet === m.wallet ? Number(before.amount) || 0 : 0);
  if (Number(amount) > have) return { error: `${walletName(data, m.wallet)} hisobida ${have.toLocaleString('ru-RU')} so'm bor. Undan ko'p yozib bo'lmaydi` };
  return m;
}

function linkedKirim(data, m) {
  if (!m?.is_inventory) return null;
  return (data.supplier_debts || []).find((d) => Number(d.cash_movement_id) === Number(m.id)
    || (m.supplier_debt_id != null && Number(d.id) === Number(m.supplier_debt_id))) || null;
}

// Pul olishi mumkin bo'lgan odamlar: xodimlar va avval yozilgan ismlar.
function peopleNames(data) {
  const byKey = new Map();
  const add = (n) => {
    const name = String(n || '').trim().replace(/\s+/g, ' ');
    const key = name.toLowerCase();
    if (name && !byKey.has(key)) byKey.set(key, name);
  };
  for (const u of data.users || []) if (u.active !== false && canEnter(u, currentBranchId())) add(u.full_name);
  for (const m of data.cash_movements || []) add(m.employee);
  return [...byKey.values()];
}

// "sherzod" va "Sherzod" ikki odam bo'lib qolmasin.
function cleanEmployee(data, category, value) {
  if (category !== STAFF_CATEGORY) return '';
  const name = String(value || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  return peopleNames(data).find((n) => n.toLowerCase() === name.toLowerCase()) || name;
}

function parseDateTime(value) {
  const date = new Date(value || new Date());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

router.get('/', authRequired, anyPerm(CASH), (req, res) => {
  const data = readData();
  const rows = [...(data.cash_movements || [])].sort((a, b) => new Date(b.date_time) - new Date(a.date_time));
  const saleIds = new Set((data.sales || []).map((s) => String(s.id)));
  res.json(rows.map((m0) => {
    const m = m0.wallet ? { ...m0, wallet_name: walletName(data, m0.wallet) } : m0;
    const k = linkedKirim(data, m);
    if (k) return { ...m, kirim_document_id: k.kirim_document_id || `legacy-${k.id}` };
    // (2026-12-18) Mijozga qaytarilgan pul — qaysi chekdan ekani yozuv
    // matnida ("Chek #103 ...") turadi; eski yozuvlarda ham ishlaydi.
    if (m.category === REFUND_CATEGORY) {
      const hit = String(m.description || '').match(/Chek\s*#\s*(\d+)/i);
      if (hit) return { ...m, doc: { kind: 'chek', id: Number(hit[1]), exists: saleIds.has(hit[1]) } };
    }
    return m;
  }));
});

// (2026-12-29) QR hisoblar: har birida qancha turibdi, kartaga o'tkazish.
router.get('/wallets', authRequired, anyPerm(CASH), (req, res) => res.json(walletRows(readData())));
router.post('/wallets/:key/transfer', authRequired, permRequired('kassa_harakat'), (req, res) => {
  const data = readData();
  const r = transferToCard(data, req.params.key, { gross: req.body?.gross, net: req.body?.net, by: req.user?.full_name });
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(data);
  res.json({ success: true, id: r.row.id, ...r.row.transfer, fee: r.row.amount, wallets: walletRows(data) });
});

// (2026-12-29) Xodimning bir oylik olishi mumkin bo'lgan puli. O'zgartirish faqat egasida.
router.get('/staff-limits', authRequired, anyPerm(CASH), (req, res) => res.json(staffLimits(readData())));
router.put('/staff-limits', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  const saved = saveStaffLimits(data, req.body?.limits);
  writeData(data);
  res.json(saved);
});

router.get('/people', authRequired, anyPerm(CASH), (req, res) => res.json(peopleNames(readData())));

router.post('/', authRequired, permRequired('kassa_harakat'), (req, res) => {
  const { amount, category, description, date_time, payment_method } = req.body;
  if (!(Number(amount) > 0) || !category) {
    return res.status(400).json({ error: 'Miqdor va kategoriya majburiy' });
  }
  if (own(category)) return res.status(400).json({ error: REFUND_LOCKED_ERROR });
  if (!ensureDateAllowed(req, res, date_time)) return;
  // Kim yozgani — admin boshqa ismni yoza oladi, xodim esa faqat o'zini.
  const recorded_by = req.user.role === 'admin' ? req.body.recorded_by : req.user.full_name;

  const data = readData();
  if (!Array.isArray(data.cash_movements)) {
    data.cash_movements = [];
  }

  const how = pickMethod(data, payment_method, amount);
  if (how.error) return res.status(400).json({ error: how.error });

  const id = nextId(data, 'cash_movements');
  const now = new Date().toISOString();

  data.cash_movements.push({
    id,
    amount: Number(amount) || 0,
    category,
    employee: cleanEmployee(data, category, req.body.employee),
    description: description || '',
    recorded_by: recorded_by || req.user?.full_name || 'Noma\'lum',
    date_time: parseDateTime(date_time),
    created_at: now,
    updated_at: now,
    ...how,
    is_inventory: false,
  });
  noteStaffLimit(data, data.cash_movements.at(-1), req.user?.full_name);

  writeData(data);
  res.json({ id });
});

router.put('/:id', authRequired, permRequired('kassa_ochirish'), (req, res) => {
  if (!ensureDateAllowed(req, res, req.body?.date_time)) return;
  const data = readData();
  if (!Array.isArray(data.cash_movements)) {
    data.cash_movements = [];
  }

  const idx = data.cash_movements.findIndex((item) => item.id == req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Kassa harakati topilmadi' });
  if (data.cash_movements[idx].category === REFUND_CATEGORY) {
    return res.status(400).json({ error: REFUND_LOCKED_ERROR });
  }
  if (data.cash_movements[idx].auto_tax) return res.status(400).json({ error: TAX_LOCKED_ERROR });
  if (data.cash_movements[idx].transfer) return res.status(400).json({ error: TRANSFER_LOCKED_ERROR });
  if (data.cash_movements[idx].trip_id) return res.status(400).json({ error: "Bu yozuv mahsulot safaridan. «Mahsulot puli»da o'sha safarni ochib tuzating." });
  if (data.cash_movements[idx].is_inventory) return res.status(400).json({ error: KIRIM_LOCKED_ERROR });

  const { amount, category, description, date_time, payment_method } = req.body;
  if (!(Number(amount) > 0) || !category || own(category)) {
    return res.status(400).json({ error: "Miqdorni yozing. Bu yozuv kerak bo'lmasa — O'chirish ni bosing." });
  }
  const recorded_by = req.user.role === 'admin' ? req.body.recorded_by : '';
  const { wallet: oldWallet, ...old } = data.cash_movements[idx];
  const how = pickMethod(data, payment_method || oldWallet || old.payment_method || 'naqd', amount, data.cash_movements[idx]);
  if (how.error) return res.status(400).json({ error: how.error });
  data.cash_movements[idx] = {
    ...old,
    amount: Number(amount) || 0,
    category,
    employee: cleanEmployee(data, category, req.body.employee === undefined ? old.employee : req.body.employee),
    description: description || '',
    recorded_by: recorded_by || old.recorded_by,
    date_time: parseDateTime(date_time),
    updated_at: new Date().toISOString(),
    ...how,
  };

  noteStaffLimit(data, data.cash_movements[idx], req.user?.full_name);
  writeData(data);
  res.json({ success: true });
});

router.delete('/:id', authRequired, permRequired('kassa_ochirish'), (req, res) => {
  const data = readData();
  if (!Array.isArray(data.cash_movements)) {
    data.cash_movements = [];
  }

  const target = data.cash_movements.find((item) => item.id == req.params.id);
  if (target && target.category === REFUND_CATEGORY) {
    return res.status(400).json({ error: REFUND_LOCKED_ERROR });
  }

  if (target?.auto_tax) return res.status(400).json({ error: TAX_LOCKED_ERROR });
  if (target?.trip_id) return res.status(400).json({ error: "Bu yozuv mahsulot safaridan. «Mahsulot puli»da o'sha safarni ochib tuzating." });
  if (linkedKirim(data, target)) return res.status(400).json({ error: KIRIM_LOCKED_ERROR });

  data.cash_movements = data.cash_movements.filter((item) => item.id != req.params.id);
  writeData(data);
  res.json({ success: true });
});

export default router;
