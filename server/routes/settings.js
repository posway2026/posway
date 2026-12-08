// ---------------------------------------------------------------------
// SOZLAMALAR — do'konga qarab o'zgaradigan ro'yxatlar.
//
// Mahsulot turlari (part_type): standart holda GM / OEM XITOY / B/U.
// Boshqa do'kon o'z turlarini yozishi mumkin. Mahsulotda turning ICHKI
// kaliti (key) saqlanadi — nomini o'zgartirish eski mahsulotlarga ham
// avtomatik qo'llanadi, hech narsa ko'chirilmaydi.
// ---------------------------------------------------------------------

import { Router } from 'express';
import { readData, writeData } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';

const router = Router();

export const DEFAULT_PART_TYPES = [
  { key: 'original', label: 'GM', color: 'green' },
  { key: 'oem', label: 'OEM XITOY', color: 'blue' },
  { key: 'ishlatilgan', label: 'B/U', color: 'orange' },
];

const COLORS = ['green', 'blue', 'orange', 'red', 'gray'];

export function getPartTypes(data) {
  const list = data?.meta?.part_types;
  return Array.isArray(list) && list.length > 0 ? list : DEFAULT_PART_TYPES;
}

function slugKey(label, taken) {
  const base = String(label || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24) || 'tur';
  let key = base;
  let i = 2;
  while (taken.has(key)) key = `${base}_${i++}`;
  return key;
}

router.get('/part-types', authRequired, (req, res) => {
  const data = readData();
  const types = getPartTypes(data);
  const counts = {};
  for (const p of data.products || []) {
    if (p.is_deleted) continue;
    counts[p.part_type] = (counts[p.part_type] || 0) + 1;
  }
  res.json(types.map((t) => ({ ...t, product_count: counts[t.key] || 0 })));
});

router.put('/part-types', authRequired, roleRequired('admin'), (req, res) => {
  const incoming = Array.isArray(req.body?.types) ? req.body.types : null;
  if (!incoming || incoming.length === 0) return res.status(400).json({ error: "Kamida bitta tur bo'lishi kerak" });
  const data = readData();
  const current = getPartTypes(data);

  const taken = new Set();
  const labels = new Set();
  const result = [];
  for (const t of incoming) {
    const label = String(t?.label || '').trim();
    if (!label) return res.status(400).json({ error: 'Tur nomini kiriting' });
    if (label.length > 30) return res.status(400).json({ error: `"${label}" — nom juda uzun` });
    const low = label.toLowerCase();
    if (labels.has(low)) return res.status(400).json({ error: `"${label}" ikki marta yozilgan` });
    labels.add(low);
    let key = String(t?.key || '').trim();
    if (!key || taken.has(key)) key = slugKey(label, taken);
    taken.add(key);
    result.push({ key, label, color: COLORS.includes(t?.color) ? t.color : 'gray' });
  }

  // Mahsulotlari bor turni o'chirib bo'lmaydi — aks holda ular "turi yo'q"
  // bo'lib qoladi.
  for (const old of current) {
    if (taken.has(old.key)) continue;
    const used = (data.products || []).filter((p) => !p.is_deleted && p.part_type === old.key).length;
    if (used > 0) {
      return res.status(400).json({ error: `"${old.label}" turida ${used} ta mahsulot bor — avval ularning turini o'zgartiring` });
    }
  }

  if (!data.meta) data.meta = {};
  data.meta.part_types = result;
  writeData(data);
  res.json(result);
});

// (2026-12-08) To'lov QR kodi (masalan HOLIS Paynet "Yagona QR") — dastavkada
// mijoz botda «💳 Karta» ni tanlasa, shu rasm unga yuboriladi.
const QR_MAX_BYTES = 900 * 1024;

router.get('/payment-qr', authRequired, (req, res) => {
  const qr = readData().meta?.payment_qr || null;
  res.json(qr && qr.data_url ? { data_url: qr.data_url, note: qr.note || '', uploaded_at: qr.uploaded_at, uploaded_by: qr.uploaded_by || '' } : null);
});

router.put('/payment-qr', authRequired, roleRequired('admin'), (req, res) => {
  const dataUrl = String(req.body?.data_url || '');
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return res.status(400).json({ error: 'Rasm formati PNG, JPG yoki WEBP bo\'lishi kerak' });
  const bytes = Math.floor((m[2].length * 3) / 4);
  if (bytes > QR_MAX_BYTES) return res.status(400).json({ error: `Rasm juda katta (${Math.round(bytes / 1024)} KB) — 900 KB dan oshmasin` });
  const data = readData();
  if (!data.meta) data.meta = {};
  data.meta.payment_qr = {
    data_url: dataUrl,
    note: String(req.body?.note || '').trim().slice(0, 200),
    uploaded_at: new Date().toISOString(),
    uploaded_by: req.user?.full_name || '',
    tg_file_id: null,
  };
  writeData(data);
  res.json({ success: true });
});

router.delete('/payment-qr', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  if (data.meta) data.meta.payment_qr = null;
  writeData(data);
  res.json({ success: true });
});

export default router;
