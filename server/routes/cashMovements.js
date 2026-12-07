import { Router } from 'express';
import { readData, writeData, nextId } from '../db/store.js';
import { authRequired, roleRequired, permRequired, ensurePerm, ensureDateAllowed } from '../middleware/auth.js';
import { REFUND_CATEGORY } from '../lib/cashbook.js';

const router = Router();

// Mijozga pul qaytarish yozuvlari vozvrat qilinganda AVTOMATIK yoziladi va
// kassa hisobining (lib/cashbook.js) bir qismi — ularni qo'lda tahrirlash yoki
// o'chirish hisobni buzadi, shuning uchun taqiqlanadi.
const REFUND_LOCKED_ERROR =
  "Mijozga pul qaytarish yozuvini o'zgartirib yoki o'chirib bo'lmaydi — u vozvrat qilinganda avtomatik yoziladi va kassa hisobining bir qismi.";

function parseDateTime(value) {
  const date = new Date(value || new Date());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

router.get('/', authRequired, (req, res) => {
  const data = readData();
  const rows = [...(data.cash_movements || [])].sort((a, b) => new Date(b.date_time) - new Date(a.date_time));
  res.json(rows);
});

router.post('/', authRequired, permRequired('kassa_harakat'), (req, res) => {
  const { amount, category, description, date_time, payment_method } = req.body;
  if (!amount || !category) {
    return res.status(400).json({ error: 'Miqdor va kategoriya majburiy' });
  }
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

  const { amount, category, description, recorded_by, date_time, payment_method } = req.body;
  data.cash_movements[idx] = {
    ...data.cash_movements[idx],
    amount: Number(amount) || 0,
    category,
    description: description || '',
    recorded_by: recorded_by || data.cash_movements[idx].recorded_by,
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

  data.cash_movements = data.cash_movements.filter((item) => item.id != req.params.id);
  writeData(data);
  res.json({ success: true });
});

export default router;
