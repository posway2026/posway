import { anyPerm, CASH } from '../lib/safety.js';
import { Router } from 'express';
import { readData, writeData, nextId, currentBranchId } from '../db/store.js';
import { canEnter } from '../lib/branches.js';
import { authRequired, permRequired, ensurePerm, ensureDateAllowed } from '../middleware/auth.js';
import { REFUND_CATEGORY, STAFF_CATEGORY } from '../lib/cashbook.js';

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
  res.json(rows.map((m) => {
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

router.get('/people', authRequired, anyPerm(CASH), (req, res) => res.json(peopleNames(readData())));

router.post('/', authRequired, permRequired('kassa_harakat'), (req, res) => {
  const { amount, category, description, date_time, payment_method } = req.body;
  if (!(Number(amount) > 0) || !category) {
    return res.status(400).json({ error: 'Miqdor va kategoriya majburiy' });
  }
  if (category === REFUND_CATEGORY) return res.status(400).json({ error: REFUND_LOCKED_ERROR });
  if (!ensureDateAllowed(req, res, date_time)) return;
  // Kim yozgani — admin boshqa ismni yoza oladi, xodim esa faqat o'zini.
  const recorded_by = req.user.role === 'admin' ? req.body.recorded_by : req.user.full_name;

  const data = readData();
  if (!Array.isArray(data.cash_movements)) {
    data.cash_movements = [];
  }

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
    payment_method: payment_method === 'karta' ? 'karta' : 'naqd',
    is_inventory: false,
  });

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
  if (data.cash_movements[idx].trip_id) return res.status(400).json({ error: "Bu yozuv mahsulot safaridan. «Mahsulot puli»da o'sha safarni ochib tuzating." });
  if (data.cash_movements[idx].is_inventory) return res.status(400).json({ error: KIRIM_LOCKED_ERROR });

  const { amount, category, description, date_time, payment_method } = req.body;
  if (!(Number(amount) > 0) || !category || category === REFUND_CATEGORY) {
    return res.status(400).json({ error: "Miqdorni yozing. Bu yozuv kerak bo'lmasa — O'chirish ni bosing." });
  }
  const recorded_by = req.user.role === 'admin' ? req.body.recorded_by : '';
  const old = data.cash_movements[idx];
  data.cash_movements[idx] = {
    ...data.cash_movements[idx],
    amount: Number(amount) || 0,
    category,
    employee: cleanEmployee(data, category, req.body.employee === undefined ? old.employee : req.body.employee),
    description: description || '',
    recorded_by: recorded_by || old.recorded_by,
    date_time: parseDateTime(date_time),
    updated_at: new Date().toISOString(),
    payment_method: payment_method === 'karta' ? 'karta' : (payment_method === 'naqd' ? 'naqd' : data.cash_movements[idx].payment_method || 'naqd'),
  };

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

  if (target?.trip_id) return res.status(400).json({ error: "Bu yozuv mahsulot safaridan. «Mahsulot puli»da o'sha safarni ochib tuzating." });
  if (linkedKirim(data, target)) return res.status(400).json({ error: KIRIM_LOCKED_ERROR });

  data.cash_movements = data.cash_movements.filter((item) => item.id != req.params.id);
  writeData(data);
  res.json({ success: true });
});

export default router;
