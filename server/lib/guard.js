// ---------------------------------------------------------------------
// (2027-01-02) HAR YOZISH AMALI UCHUN UMUMIY HIMOYA
//  1) Javob ma'lumot bazaga yozilgandan keyin ketadi. Daftar yangi serverga
//     o'tgan bo'lsa 503: kassa chekni qurilmada saqlab, qayta yuboradi.
//  2) Bir amal ikki marta yozilmaydi: sahifa har amalga raqam (X-Amal) beradi,
//     shu raqam takror kelsa birinchi javob qaytadi.
//  3) Kassada pul yetmasa yoki kurs keskin o'zgarsa — avval so'raladi (409 +
//     `tasdiq`), «ha» deyilsa X-Tasdiq bilan qayta keladi.
// ---------------------------------------------------------------------
import { currentBranchId, isRetired, readData, whenSaved } from '../db/store.js';
import { tokenUser } from '../middleware/auth.js';
import { computeExpected } from '../routes/cashCloses.js';
import { getUsdRate } from './currency.js';
import { seesCash } from './safety.js';

const KEEP_MS = 15 * 60000;
const MAX = 2000;
const done = new Map(); // raqam → { at, wait }
const n = (v) => Number(v) || 0;
const money = (v) => `${Math.round(v).toLocaleString('ru-RU').replace(/\u00a0/g, ' ')} so'm`;
const UPDATING = { error: 'Posway yangilanyapti. Bir daqiqadan keyin qaytadan bosing.', updating: true };

function clean() {
  const old = Date.now() - KEEP_MS;
  for (const [k, v] of done) if (v.at < old || done.size > MAX) done.delete(k); else break;
}

export function guard(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (isRetired()) return res.status(503).json(UPDATING);
  const send = res.json.bind(res);
  const raw = String(req.headers['x-amal'] || '').slice(0, 60);
  const user = raw ? tokenUser(req) : null;
  const key = user ? `${user.id}|${currentBranchId()}|${raw}` : null;
  if (key) {
    clean();
    const before = done.get(key);
    if (before) {
      before.wait.then((r) => (r ? res.status(r.status) && send(r.body) : res.status(503).json(UPDATING)));
      return undefined;
    }
  }
  let settle = () => {};
  if (key) done.set(key, { at: Date.now(), wait: new Promise((r) => { settle = r; }) });
  const drop = () => { if (key) { done.delete(key); settle(null); } };
  res.json = (body) => {
    whenSaved(8000).then(() => {
      if (isRetired()) { drop(); res.status(503); send(UPDATING); return; }
      // Xato yoki savol javobi eslab qolinmaydi: tuzatib qayta bosish mumkin.
      if (res.statusCode >= 200 && res.statusCode < 300) settle({ status: res.statusCode, body });
      else if (key) { done.delete(key); settle({ status: res.statusCode, body }); }
      send(body);
    });
    return res;
  };
  res.on('close', () => { if (!res.writableFinished) setTimeout(drop, 30000).unref(); });
  return next();
}

// ---------- Savol bilan tasdiqlanadigan amallar ----------
function cashNeed(req) {
  const b = req.body || {};
  if (req.method !== 'POST') return null;
  if (req.path === '/cash-movements') return { [b.payment_method || 'naqd']: n(b.amount) };
  if (req.path === '/supplier-debts/pay') return { [b.payment_method === 'karta' ? 'karta' : 'naqd']: n(b.amount) };
  if (/^\/supplier-debts\/[^/]+\/kirim$/.test(req.path)) return { naqd: n(b.payment?.naqd), karta: n(b.payment?.karta), goods: true };
  return null;
}

export function askFirst(req, res, next) {
  // Eski ochiq sahifa savolni ko'rsata olmaydi — unga avvalgidek ishlaydi.
  if (req.headers['x-tasdiq'] !== 'sora') return next();
  const user = tokenUser(req);
  if (!user) return next();
  const need = cashNeed(req);
  if (need) {
    const pos = computeExpected(readData());
    for (const [k, name] of [['naqd', 'Kassada naqd'], ['karta', 'Kartada']]) {
      // Yukka olib ketilgan pul kirimga ishlatilishi mumkin: u ham hisobda.
      const have = Math.round(need.goods ? (k === 'naqd' ? pos.cashOnHand : pos.cardOnHand) : pos.drawer[k]);
      if (!(need[k] > 0) || need[k] <= have) continue;
      const tasdiq = seesCash(user)
        ? `⚠️ ${name} ${money(have)} bor, siz ${money(need[k])} yozyapsiz.\n\nPosway hisobida ${money(have - need[k])} bo'lib qoladi. Baribir yozilsinmi?`
        : '⚠️ Bu summaga pul yetmaydi. Baribir yozilsinmi?';
      return res.status(409).json({ error: 'Pul yetmaydi', tasdiq });
    }
  }
  if (req.method === 'POST' && req.path === '/sales') {
    const free = (Array.isArray(req.body?.items) ? req.body.items : []).find((it) => n(it.unit_price) === 0);
    if (free) return res.status(409).json({ error: "Narxi 0 so'm", tasdiq: `⚠️ «${String(free.product_name || 'Mahsulot').slice(0, 80)}» narxi 0 so'm. Tekinga berilsinmi?` });
  }
  if (req.method === 'PUT' && req.path === '/products/usd-rate') {
    const old = n(getUsdRate(readData()));
    const now = Math.round(n(req.body?.rate));
    if (old > 0 && now > 0 && Math.abs(now - old) / old > 0.2) {
      return res.status(409).json({ error: 'Kurs keskin o\'zgaryapti', tasdiq: `⚠️ Dollar kursi ${money(old)} edi, siz ${money(now)} yozyapsiz.\n\nDollardagi hamma mahsulot tan narxi o'zgaradi. Kurs to'g'rimi?` });
    }
  }
  return next();
}
