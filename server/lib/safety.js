// ---------------------------------------------------------------------
// (2026-12-24) XAVFSIZLIK: xodim ko'rishi mumkin bo'lmagan raqamlar serverdan
// UMUMAN chiqmaydi (ekranda yashirish yetarli emas), so'rov hajmi va soni cheklanadi.
// ---------------------------------------------------------------------
import { tooOften, clientIp } from './loginGuard.js';
import { addError } from './errorLog.js';
import { tokenUser } from '../middleware/auth.js';

const any = (user, keys) => user?.role === 'admin' || keys.some((k) => (user?.permissions || []).includes(k));
export const seesCost = (u) => any(u, ['hisobot', 'kirim', 'kirim_bekor', 'mahsulot_tahrir']);
export const seesTotals = (u) => any(u, ['hisobot']);
export const CASH = ['hisobot', 'kassa_harakat', 'kassa_ochirish', 'kassa_yopish', 'kassa_tuzatish'];
export const seesCash = (u) => any(u, CASH);
export const SUPPLIERS = ['hisobot', 'kirim', 'kirim_bekor', 'taminotchi_tolov', 'mahsulot_tahrir'];
export const CUSTOMERS = ['hisobot', 'sotuv', 'nasiya', 'qaytarish', 'mijoz_tahrir', 'qarz_tolov', 'eski_qarz', 'qarz_yopish'];
export const DEBTS = ['hisobot', 'qarz_tolov', 'eski_qarz', 'qarz_yopish'];

export const anyPerm = (keys) => (req, res, next) => (any(req.user, keys) ? next() : res.status(403).json({ error: "Bu bo'limni ko'rishga ruxsatingiz yo'q" }));

// Tannarx va foyda: nomida shu so'zlar bor har qanday maydon olib tashlanadi.
const HIDDEN = /cost|margin|profit|foyda|tannarx|purchase_price|pieces/i;
export function withoutCost(v) {
  if (Array.isArray(v)) return v.map(withoutCost);
  if (!v || typeof v !== 'object' || v instanceof Date || typeof v.toJSON === 'function') return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) if (!HIDDEN.test(k)) out[k] = withoutCost(x);
  return out;
}
export function hideCost(req, res, next) {
  const json = res.json.bind(res);
  res.json = (body) => json(req.user && !seesCost(req.user) ? withoutCost(body) : body);
  next();
}

// Bosh sahifa: ruxsati yo'q raqam yuborilmaydi.
export function limitDashboard(d, user) {
  const out = { ...d };
  if (!any(user, CASH)) for (const k of ['cashOnHand', 'cardOnHand', 'wallets', 'todaySales', 'todayBreakdown']) delete out[k];
  if (!any(user, DEBTS)) delete out.totalDebt;
  if (!seesTotals(user)) { delete out.monthSales; out.topProducts = []; }
  return out;
}
export const detailAllowed = (kind, user) => any(user, String(kind).startsWith('hisob-') ? CASH : { naqd: CASH, karta: CASH, bugun: CASH, oy: ['hisobot'], top: ['hisobot'], qarz: DEBTS }[kind] || []) || ['mahsulotlar', 'kam'].includes(kind);

export function headers(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=31536000', 'Content-Security-Policy': "frame-ancestors 'none'",
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });
  if (!req.path.startsWith('/api/shop/photo/')) res.set('Cache-Control', 'no-store');
  next();
}
export function flood(req, res, next) {
  if (req.path.startsWith('/api/shop/photo/') || req.path.startsWith('/api/telegram/webhook')) return next();
  // Kirgan xodim sanalmaydi: bitta do'kondagi hamma qurilma bitta manzildan chiqadi.
  if (req.headers.authorization && tokenUser(req)) return next();
  if (tooOften(`f|${clientIp(req)}`, 1500, 60000)) return res.status(429).json({ error: "So'rov juda ko'p. Bir daqiqadan keyin urinib ko'ring." });
  return next();
}
// Ichki tafsilot (fayl yo'li, kod qatori) tashqariga chiqmaydi.
export function onError(err, req, res, next) {
  const status = Number(err.status || err.statusCode) || 500;
  if (status >= 500) {
    console.error(`❌ ${req.method} ${req.path}:`, err);
    addError({ kind: 'server', text: err.message, where: `${req.method} ${req.path}`, stack: err.stack });
  }
  if (res.headersSent) return next(err);
  return res.status(status).json({ error: status === 413 ? 'Fayl yoki matn juda katta' : status < 500 ? "So'rov noto'g'ri yuborildi" : "Serverda xatolik. Birozdan keyin urinib ko'ring." });
}
