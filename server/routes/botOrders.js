// ---------------------------------------------------------------------
// (2026-12-13) BOT-MAGAZIN buyurtmalari — Posway ichidan ko'rish,
// kassaga yuklash uchun ma'lumot, bekor qilish va sozlamalar.
// Buyurtmalarning o'zi Telegram bot orqali yaratiladi (lib/shopBot.js).
// ---------------------------------------------------------------------

import { Router } from 'express';
import { readData, writeData } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { getShopSettings, saveShopSettings, cancelFromPosway, STATUS_LABEL } from '../lib/shopBot.js';
import { getStock, saleLocationId } from '../lib/locations.js';

const router = Router();

function enrich(data, o) {
  const c = data.customers.find((x) => Number(x.id) === Number(o.customer_id));
  const loc = saleLocationId(data);
  return {
    id: o.id,
    status: o.status,
    status_label: STATUS_LABEL[o.status] || o.status,
    created_at: o.created_at,
    requested_at: o.requested_at || null,
    priced_at: o.priced_at || null,
    confirmed_at: o.confirmed_at || null,
    customer_id: o.customer_id,
    customer_name: c?.full_name || 'Mijoz',
    customer_phone: c?.phone || '',
    delivery_type: o.delivery_type || null,
    address: o.address || '',
    subtotal: o.subtotal ?? null,
    discount: o.discount ?? 0,
    final_total: o.final_total ?? null,
    decline_reason: o.decline_reason || '',
    cancel_reason: o.cancel_reason || '',
    sale_id: o.sale_id || null,
    lines: (o.lines || []).map((l) => ({ query: l.query, qty: l.qty, picked: (l.picked || []).length })),
    items: (o.items || []).map((it) => {
      const p = data.products.find((x) => Number(x.id) === Number(it.product_id));
      return {
        ...it,
        shop_qty: p ? getStock(p, loc) : 0,
        current_price: p ? Number(p.sale_price) || 0 : null,
        warranty_days: p?.warranty_days ?? 1,
        deleted: !p || !!p.is_deleted,
      };
    }),
  };
}

router.get('/', authRequired, (req, res) => {
  const data = readData();
  const list = (data.bot_orders || [])
    .filter((o) => o.status !== 'draft')
    .sort((a, b) => Date.parse(b.requested_at || b.created_at) - Date.parse(a.requested_at || a.created_at))
    .slice(0, 300)
    .map((o) => enrich(data, o));
  res.json({ orders: list, settings: getShopSettings(data), waiting: list.filter((o) => o.status === 'confirmed').length });
});

router.put('/settings', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  const settings = saveShopSettings(data, req.body || {});
  writeData(data);
  res.json({ success: true, settings });
});

router.post('/:id/cancel', authRequired, async (req, res) => {
  const r = await cancelFromPosway(req.params.id, req.body?.reason, req.user?.full_name);
  if (r.error) return res.status(400).json({ error: r.error });
  res.json({ success: true });
});

export default router;
