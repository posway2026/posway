// ---------------------------------------------------------------------
// (2026-12-13) BOT-MAGAZIN buyurtmalari — Posway ichidan ko'rish,
// kassaga yuklash uchun ma'lumot, bekor qilish va sozlamalar.
// Buyurtmalarning o'zi Telegram bot orqali yaratiladi (lib/shopBot.js).
// ---------------------------------------------------------------------

import { webPrice } from '../lib/webShop.js';
import { webShopEvents } from '../lib/webCustomers.js';
import { Router } from 'express';
import { readData, writeData } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { getShopSettings, saveShopSettings, cancelFromPosway, offerFromPosway, rejectFromPosway, STATUS_LABEL } from '../lib/shopBot.js';
import { getStock, saleLocationId } from '../lib/locations.js';

const router = Router();

function enrich(data, o, canCost = false) {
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
    // (2026-12-13) Batafsil ko'rish uchun — buyurtmaning to'liq tarixi.
    priced_by: o.priced_by || '',
    pickup_at: o.pickup_at || null,
    overdue: !!(o.overdue_for && o.overdue_for === o.pickup_at && ['confirmed', 'reserved'].includes(o.status)),
    overdue_at: o.overdue_at || null,
    reserved_at: o.reserved_at || null,
    rescheduled_at: o.rescheduled_at || null,
    reschedule_count: o.reschedule_count || 0,
    cancel_request_reason: o.cancel_request_reason || '',
    cancel_requested_at: o.cancel_requested_at || null,
    restocked: !!o.restocked,
    rejected_by: o.rejected_by || '',
    declined_at: o.declined_at || null,
    rejected_at: o.rejected_at || null,
    cancelled_at: o.cancelled_at || null,
    cancelled_by: o.cancelled_by || '',
    sold_at: o.sold_at || null,
    notes: o.notes || [],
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
      const { unit_cost, ...rest } = it;
      return {
        ...rest,
        // Tan narx faqat ruxsati borlarga (egasi / hisobot ko'ruvchi).
        ...(canCost ? { unit_cost } : {}),
        shop_qty: p ? getStock(p, loc) : 0,
        current_price: p ? (o.source === 'magazin' ? webPrice(p) : Number(p.sale_price) || 0) : null,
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
    .map((o) => enrich(data, o, req.user?.role === 'admin' || (req.user?.permissions || []).includes('hisobot')));
  res.json({ orders: list, settings: getShopSettings(data), waiting: list.filter((o) => o.status === 'confirmed').length, server_time: new Date().toISOString() });
});

// (2026-12-13) Posway'dagi bildirishnoma: har 20 soniyada so'raladi.
// Oxirgi 3 kundagi «narx so'raldi» va «mijoz Ha dedi» hodisalari +
// hozir kutayotganlar soni (menyudagi qizil raqam uchun).
router.get('/alerts', authRequired, (req, res) => {
  const data = readData();
  const since = Date.now() - 3 * 86400000;
  const events = [];
  let pricing = 0;
  let confirmed = 0;
  for (const o of data.bot_orders || []) {
    if (o.status === 'pricing') pricing++;
    if (o.status === 'confirmed' || o.status === 'cancel_requested') confirmed++;
    else if (o.status === 'reserved' && o.overdue_for && o.overdue_for === o.pickup_at) confirmed++;
    const c = data.customers.find((x) => Number(x.id) === Number(o.customer_id));
    const name = c?.full_name || 'Mijoz';
    if (o.requested_at && Date.parse(o.requested_at) > since) {
      events.push({ key: `p${o.id}`, id: o.id, kind: 'pricing', at: o.requested_at, customer_name: name, amount: o.subtotal || 0, count: (o.items || []).length });
    }
    if (o.confirmed_at && Date.parse(o.confirmed_at) > since) {
      events.push({ key: `c${o.id}`, id: o.id, kind: 'confirmed', at: o.confirmed_at, customer_name: name, amount: o.final_total || 0, count: (o.items || []).length, delivery_type: o.delivery_type || null, pickup_at: o.pickup_at || null });
    }
    // (2026-12-13) Olib ketishga kelmadi / mijoz bekor qilmoqchi.
    if (o.overdue_at && Date.parse(o.overdue_at) > since) {
      events.push({ key: `o${o.id}:${o.overdue_at}`, id: o.id, kind: 'overdue', at: o.overdue_at, customer_name: name, amount: o.final_total || 0, count: (o.items || []).length, pickup_at: o.overdue_for || null });
    }
    if (o.cancel_requested_at && Date.parse(o.cancel_requested_at) > since) {
      events.push({ key: `x${o.id}:${o.cancel_requested_at}`, id: o.id, kind: 'cancel_requested', at: o.cancel_requested_at, customer_name: name, amount: o.final_total || 0, count: (o.items || []).length, reason: o.cancel_request_reason || '' });
    }
  }
  events.push(...webShopEvents(data, since));
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  res.json({ pricing, confirmed, events, server_time: new Date().toISOString() });
});

router.put('/settings', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  const settings = saveShopSettings(data, req.body || {});
  writeData(data);
  res.json({ success: true, settings });
});

// (2026-12-13) Narxni Posway'dan yuborish / rad etish. Chegirma berish
// huquqi borlar (egasi yoki «chegirma» ruxsati) qila oladi.
function canPrice(req) {
  return req.user?.role === 'admin' || (req.user?.permissions || []).includes('chegirma');
}

router.post('/:id/offer', authRequired, async (req, res) => {
  if (!canPrice(req)) return res.status(403).json({ error: "Narx berishga ruxsatingiz yo'q (chegirma ruxsati kerak)" });
  const r = await offerFromPosway(req.params.id, Number(req.body?.final_total), req.user?.full_name);
  if (!r.ok) return res.status(400).json({ error: r.message });
  res.json({ success: true, message: r.message });
});

router.post('/:id/reject', authRequired, async (req, res) => {
  if (!canPrice(req)) return res.status(403).json({ error: "Rad etishga ruxsatingiz yo'q (chegirma ruxsati kerak)" });
  const r = await rejectFromPosway(req.params.id, req.user?.full_name);
  if (!r.ok) return res.status(400).json({ error: r.message });
  res.json({ success: true });
});

router.post('/:id/cancel', authRequired, async (req, res) => {
  const r = await cancelFromPosway(req.params.id, req.body?.reason, req.user?.full_name);
  if (r.error) return res.status(400).json({ error: r.error });
  res.json({ success: true });
});

export default router;
