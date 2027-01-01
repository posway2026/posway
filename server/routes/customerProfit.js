// ---------------------------------------------------------------------
// (2026-12-12) MIJOZLAR FOYDASI — faqat admin, alohida PIN-kod bilan.
//
// Har bir mijoz bo'yicha: necha chek, jami xarid (sotilgan summa),
// tannarx, foyda — butun davr yoki tanlangan yil bo'yicha; mijoz ichida
// yil → oy → kun bo'yicha va har bir chekning mahsulotlari.
//
// Hisob-kitob chekning HOZIRGI holatidan olinadi (qaytarilganlar allaqachon
// ayirilgan): total_amount — xarid, cost_amount — tannarx, margin — foyda.
// Eski qarzlar (Posway'dan oldingi, mahsulotsiz) foydaga kirmaydi — alohida
// ko'rsatiladi. To'liq qaytarilgan cheklar hisobga olinmaydi.
//
// Kirish: admin + PIN. PIN to'g'ri bo'lsa 30 daqiqalik ruxsat (token)
// beriladi; har so'rovda X-Vip-Token sarlavhasida yuboriladi.
// ---------------------------------------------------------------------
import { getSecret } from '../lib/secret.js';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { readData, writeData } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { currentView } from '../lib/workStart.js';
import { TASHKENT_OFFSET_MS } from '../lib/snapshot.js';

const router = Router();
const vipSecret = () => `${getSecret()}:vip`;
const TOKEN_MIN = 30;

const num = (v) => Number(v || 0) || 0;
const r2 = (v) => Math.round(v * 100) / 100;

function validPin(pin) {
  return /^\d{4,8}$/.test(String(pin || ''));
}

// Toshkent vaqti bo'yicha YYYY-MM-DD.
function ymd(iso) {
  const t = Date.parse(iso || 0);
  if (!Number.isFinite(t)) return '0000-00-00';
  return new Date(t + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
}

function vipRequired(req, res, next) {
  const tok = req.headers['x-vip-token'];
  if (!tok) return res.status(403).json({ error: 'PIN kiriting', vip_locked: true });
  try {
    const p = jwt.verify(String(tok), vipSecret());
    if (p.uid != req.user.id) throw new Error('boshqa xodim');
    const data = readData();
    // PIN almashtirilsa — eski ruxsatlar bekor.
    if ((data.meta?.vip_pin_version || 0) !== (p.pv || 0)) throw new Error('PIN almashgan');
  } catch {
    return res.status(403).json({ error: "Ruxsat muddati tugadi — PIN'ni qayta kiriting", vip_locked: true });
  }
  next();
}

function issueToken(data, userId) {
  return jwt.sign({ uid: userId, pv: data.meta?.vip_pin_version || 0 }, vipSecret(), { expiresIn: `${TOKEN_MIN}m` });
}

router.use(authRequired, roleRequired('admin'));

router.get('/pin', (req, res) => {
  res.json({ has_pin: !!readData().meta?.vip_pin_hash });
});

// PIN o'rnatish / almashtirish. Birinchi marta — faqat yangi PIN.
// Almashtirishda — eski PIN yoki (unutilgan bo'lsa) o'z login parolingiz.
router.post('/pin', (req, res) => {
  const { new_pin, old_pin, password } = req.body || {};
  if (!validPin(new_pin)) return res.status(400).json({ error: "PIN 4–8 ta raqamdan iborat bo'lsin" });
  const data = readData();
  if (!data.meta) data.meta = {};
  const cur = data.meta.vip_pin_hash;
  if (cur) {
    const okPin = old_pin && bcrypt.compareSync(String(old_pin), cur);
    const me = (data.users || []).find((u) => u.id == req.user.id);
    const okPw = !okPin && password && me && bcrypt.compareSync(String(password), me.password_hash);
    if (!okPin && !okPw) return res.status(400).json({ error: "Eski PIN (yoki login parolingiz) noto'g'ri" });
  }
  data.meta.vip_pin_hash = bcrypt.hashSync(String(new_pin), 10);
  data.meta.vip_pin_version = (data.meta.vip_pin_version || 0) + 1;
  data.meta.vip_pin_set_at = new Date().toISOString();
  data.meta.vip_pin_set_by = req.user.full_name || '';
  writeData(data);
  res.json({ success: true, token: issueToken(data, req.user.id), minutes: TOKEN_MIN });
});

// Noto'g'ri urinishlar: 5 martadan keyin 5 daqiqa kutish.
const fails = new Map(); // userId → { n, until }
router.post('/unlock', (req, res) => {
  const data = readData();
  const hash = data.meta?.vip_pin_hash;
  if (!hash) return res.status(400).json({ error: "Avval PIN o'rnating", no_pin: true });
  const f = fails.get(req.user.id) || { n: 0, until: 0 };
  if (f.until > Date.now()) {
    return res.status(429).json({ error: `Ko'p marta noto'g'ri kiritildi — ${Math.ceil((f.until - Date.now()) / 60000)} daqiqadan keyin urinib ko'ring` });
  }
  if (!bcrypt.compareSync(String(req.body?.pin || ''), hash)) {
    f.n += 1;
    if (f.n >= 5) { f.n = 0; f.until = Date.now() + 5 * 60000; }
    fails.set(req.user.id, f);
    return res.status(400).json({ error: "PIN noto'g'ri" });
  }
  fails.delete(req.user.id);
  res.json({ token: issueToken(data, req.user.id), minutes: TOKEN_MIN });
});

// Hisobga kiradigan cheklar (mahsulotli, to'liq qaytarilmagan).
function productSales(data) {
  return (currentView(data).sales || []).filter((s) => !s.is_manual_debt && !s.fully_returned && num(s.total_amount) > 0);
}

function emptyAgg() {
  return { cheks: 0, revenue: 0, cost: 0, profit: 0 };
}
function add(agg, s) {
  agg.cheks += 1;
  agg.revenue += num(s.total_amount);
  agg.cost += num(s.cost_amount);
  agg.profit += num(s.margin);
}
function fin(agg) {
  return {
    cheks: agg.cheks,
    revenue: r2(agg.revenue),
    cost: r2(agg.cost),
    profit: r2(agg.profit),
    percent: agg.revenue > 0 ? r2((agg.profit / agg.revenue) * 100) : 0,
  };
}

// Ro'yxat: har bir mijoz (va "mijozsiz" cheklar) — butun davr yoki yil.
// (2026-12-12) Claude/ChatGPT ulanishi (MCP) ham shu funksiyadan foydalanadi.
export function customerProfitList(data, yearArg) {
  const year = /^\d{4}$/.test(String(yearArg || '')) ? String(yearArg) : '';
  const years = new Set();
  const byCust = new Map();
  const total = emptyAgg();
  const noCustomer = emptyAgg();
  for (const s of productSales(data)) {
    const day = ymd(s.created_at);
    years.add(day.slice(0, 4));
    if (year && day.slice(0, 4) !== year) continue;
    add(total, s);
    if (!s.customer_id) { add(noCustomer, s); continue; }
    let row = byCust.get(String(s.customer_id));
    if (!row) { row = { agg: emptyAgg(), last: '' }; byCust.set(String(s.customer_id), row); }
    add(row.agg, s);
    if (String(s.created_at || '') > row.last) row.last = String(s.created_at || '');
  }
  // Eski qarzlar (mahsulotsiz) — faqat ma'lumot uchun.
  const oldDebt = new Map();
  for (const s of data.sales || []) {
    if (!s.is_manual_debt || !s.customer_id) continue;
    if (year && ymd(s.created_at).slice(0, 4) !== year) continue;
    oldDebt.set(String(s.customer_id), (oldDebt.get(String(s.customer_id)) || 0) + num(s.total_amount));
  }
  const customers = (data.customers || []).map((c) => {
    const row = byCust.get(String(c.id));
    return {
      id: c.id,
      name: c.full_name || '',
      phone: c.phone || '',
      is_deleted: !!c.is_deleted,
      last_purchase: row?.last || null,
      old_debt_total: r2(oldDebt.get(String(c.id)) || 0),
      ...fin(row ? row.agg : emptyAgg()),
    };
  }).filter((c) => c.cheks > 0 || c.old_debt_total > 0);
  return {
    year,
    years: [...years].sort().reverse(),
    total: fin(total),
    no_customer: fin(noCustomer),
    customers,
  };
}

router.get('/', vipRequired, (req, res) => {
  res.json(customerProfitList(readData(), req.query.year));
});

// Bitta mijoz: yillar, tanlangan yil oylari, kunlar va cheklar (mahsulotlari bilan).
router.get('/:customerId', vipRequired, (req, res) => {
  const data = readData();
  const cid = req.params.customerId;
  const isNone = cid === 'none';
  const customer = isNone ? null : (data.customers || []).find((c) => String(c.id) === String(cid));
  if (!isNone && !customer) return res.status(404).json({ error: 'Mijoz topilmadi' });
  const sales = productSales(data)
    .filter((s) => (isNone ? !s.customer_id : String(s.customer_id) === String(cid)))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));

  const allYears = [...new Set(sales.map((s) => ymd(s.created_at).slice(0, 4)))].sort().reverse();
  const year = /^\d{4}$/.test(String(req.query.year || '')) ? String(req.query.year) : (allYears[0] || '');

  const yearsAgg = new Map();
  const monthsAgg = new Map();
  const daysAgg = new Map();
  const all = emptyAgg();
  for (const s of sales) {
    const day = ymd(s.created_at);
    const y = day.slice(0, 4);
    add(all, s);
    if (!yearsAgg.has(y)) yearsAgg.set(y, emptyAgg());
    add(yearsAgg.get(y), s);
    if (y !== year) continue;
    const m = day.slice(0, 7);
    if (!monthsAgg.has(m)) monthsAgg.set(m, emptyAgg());
    add(monthsAgg.get(m), s);
    if (!daysAgg.has(day)) daysAgg.set(day, emptyAgg());
    add(daysAgg.get(day), s);
  }

  const itemsBySale = new Map();
  for (const it of data.sale_items || []) {
    const k = String(it.sale_id);
    if (!itemsBySale.has(k)) itemsBySale.set(k, []);
    itemsBySale.get(k).push(it);
  }
  const cheks = sales
    .filter((s) => ymd(s.created_at).slice(0, 4) === year)
    .map((s) => {
      const items = (itemsBySale.get(String(s.id)) || []).map((it) => {
        const qty = num(it.quantity);
        const lineTotal = num(it.total_price ?? qty * num(it.unit_price));
        const lineCost = r2(qty * num(it.unit_cost));
        return {
          name: it.product_name || '',
          qty: it.display_quantity != null ? num(it.display_quantity) : qty,
          unit: it.display_unit || it.unit || 'dona',
          total: r2(lineTotal),
          cost: lineCost,
          profit: r2(lineTotal - lineCost),
        };
      });
      return {
        id: s.id,
        at: s.created_at,
        day: ymd(s.created_at),
        subtotal: r2(num(s.subtotal_amount)),
        discount: r2(num(s.discount_amount)),
        revenue: r2(num(s.total_amount)),
        cost: r2(num(s.cost_amount)),
        profit: r2(num(s.margin)),
        seller: (data.users || []).find((u) => u.id == s.user_id)?.full_name || '',
        items,
      };
    });

  const toRows = (m) => [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([k, v]) => ({ key: k, ...fin(v) }));
  res.json({
    customer: customer ? { id: customer.id, name: customer.full_name || '', phone: customer.phone || '', is_deleted: !!customer.is_deleted } : { id: 'none', name: 'Mijoz ko\'rsatilmagan cheklar', phone: '' },
    all_time: fin(all),
    year,
    years: toRows(yearsAgg),
    months: toRows(monthsAgg),
    days: toRows(daysAgg),
    cheks,
  });
});

export default router;
