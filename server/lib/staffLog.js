// ---------------------------------------------------------------------
// (2026-12-16) XODIMLAR: kim qachon keldi, qachon ketdi va nima qildi.
//
//  staff_days — har xodimning har kuni: birinchi va oxirgi harakati,
//               «Chiqish» bosilgan vaqti.
//  staff_log  — qilingan ishlar: sotuv, qaytarish, kirim, kassa, narx...
//               Keyin chek yoki yozuv o'chirilsa ham bu iz qoladi.
//
// Vaqt odam Posway'ga tekkanda yangilanadi (sahifa ochdi, tugma bosdi,
// tovar skanerladi). Ekran shunchaki yoniq tursa — vaqt YURMAYDI.
// ---------------------------------------------------------------------

import { readData, writeData, currentBranchId, runInBranch } from '../db/store.js';
import { log as masterLog } from './korik.js';
import { userBranchIds } from './branches.js';
import { TASHKENT_OFFSET_MS } from './snapshot.js';
import { readOffline } from './offlineSale.js';

const KEEP_LOG_DAYS = 62;
const KEEP_DAYS = 400;
const MAX_LOG = 8000;
const SAVE_EVERY_MS = 10 * 60 * 1000;

export const dayOf = (ms) => new Date(ms + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
const arr = (x) => (Array.isArray(x) ? x : []);
const num = (v) => Math.round(Number(v) || 0);

const lastSaved = new Map(); // filial:userId → oxirgi marta bazaga yozilgan vaqt

// Har chekda bazaga ikki marta yozilmasin: jurnal 3 soniyada bir yo'la ketadi
// (shu orada boshqa saqlash bo'lsa — o'sha bilan birga yoziladi).
const savedKey = (userId) => `${currentBranchId()}:${Number(userId)}`;
const saveTimers = new Map(); // filial → taymer
function saveSoon() {
  const branch = currentBranchId();
  if (saveTimers.has(branch)) return;
  saveTimers.set(branch, setTimeout(() => { saveTimers.delete(branch); runInBranch(branch, () => writeData(readData())); }, 3000));
}

// Xodim shu vaqtda Posway'da edi. true — yangi kun boshlandi.
export function touchStaff(data, userId, ms = Date.now(), { out = false } = {}) {
  if (!Array.isArray(data.staff_days)) data.staff_days = [];
  const day = dayOf(ms);
  const iso = new Date(ms).toISOString();
  let row = null;
  for (let i = data.staff_days.length - 1; i >= 0 && !row; i--) {
    const r = data.staff_days[i];
    if (r.day === day && Number(r.user_id) === Number(userId)) row = r;
  }
  const isNew = !row;
  if (isNew) {
    // Ishga kelmagan odam "chiqdi" bo'lib yozilmasin.
    if (out) return false;
    row = { user_id: Number(userId), day, first: iso, last: iso, out: null };
    data.staff_days.push(row);
    const oldest = dayOf(Date.now() - KEEP_DAYS * 86400000);
    if (data.staff_days.some((r) => r.day < oldest)) data.staff_days = data.staff_days.filter((r) => r.day >= oldest);
  }
  if (iso < row.first) row.first = iso;
  if (iso >= row.last) {
    row.last = iso;
    row.out = out ? iso : null;
  }
  return isNew;
}

// Sahifadan kelgan "shu yerdaman" belgisi. Bazaga har safar emas, ko'pi bilan
// 10 daqiqada bir yoziladi (xotirada esa doim aniq turadi).
export function pingStaff(userId, { out = false } = {}) {
  const now = Date.now();
  const data = readData();
  const isNew = touchStaff(data, userId, now, { out });
  if (isNew || out || now - (lastSaved.get(savedKey(userId)) || 0) > SAVE_EVERY_MS) {
    lastSaved.set(savedKey(userId), now);
    writeData(data);
  }
}

// ---------- Nima qilgani ----------
const find = (data, key, id) => arr(data[key]).find((x) => String(x.id) === String(id));
const productName = (data, id) => find(data, 'products', id)?.name || '';
const customerName = (data, id) => find(data, 'customers', id)?.full_name || '';
const itemsText = (items, name = (it) => it.product_name) => {
  const list = arr(items);
  const first = list.slice(0, 3).map((it) => `${name(it) || 'mahsulot'} × ${it.display_quantity ?? it.quantity}`).join(', ');
  return list.length > 3 ? `${first} va yana ${list.length - 3} xil` : first;
};
const saleText = (s) => [`Chek #${s.id}`, s.customer_id ? s.customer_name : ''].filter(Boolean).join(' — ');
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

// [usul, manzil, tur, tafsilot(m, body, data) → { x: matn, a: summa }].
// Tafsilot amaldan OLDIN olinadi: o'chirilgan narsaning nomi ham qolsin.
// `after(javob, oldingi)` — amaldan keyin ma'lum bo'ladigan narsa uchun.
const RULES = [
  ['POST', /^\/sales$/, 'sotuv', (m, b, d) => ({ x: itemsText(b.items, (it) => it.product_name || productName(d, it.product_id)), c: customerName(d, b.customer_id) }),
    (r, p) => (r.duplicate ? null : { x: [`Chek #${r.id}`, p.c, p.x].filter(Boolean).join(' — '), a: num(r.total_amount) })],
  ['DELETE', /^\/sales\/(\d+)$/, 'qaytarish', (m, b, d) => {
    const s = find(d, 'sales', m[1]);
    if (!s) return {};
    const all = arr(d.sale_items).filter((it) => String(it.sale_id) === m[1]);
    const ids = Array.isArray(b.returnItemIds) ? b.returnItemIds.map(String) : null;
    const back = ids ? all.filter((it) => ids.includes(String(it.id))) : all;
    const full = num(s.total_amount);
    return { x: `${saleText({ ...s, customer_name: customerName(d, s.customer_id) })}: ${itemsText(back)}`, a: full, id: s.id };
  }, (r, p, d) => {
    // Qisman qaytarilsa — faqat kamaygan summa.
    const left = find(d, 'sales', p.id);
    return { x: p.x, a: left ? Math.max(0, p.a - num(left.total_amount)) : p.a };
  }],
  ['POST', /^\/sales\/(\d+)\/settle$/, 'tolov', (m) => ({ x: `Chek #${m[1]} — dastavka to'lovi` })],
  ['POST', /^\/sales\/(\d+)\/payment$/, 'tolov', (m) => ({ x: `Chek #${m[1]}: to'lov turi o'zgartirildi` })],
  ['POST', /^\/sales\/(\d+)\/customer$/, 'mijoz', (m, b, d) => {
    const s = find(d, 'sales', m[1]);
    return { x: `Chek #${m[1]} mijozga o'tkazildi: ${customerName(d, s?.customer_id) || 'mijozsiz'} → ${customerName(d, b.customer_id)}`, a: num(s?.total_amount) };
  }],
  ['POST', /^\/sales\/(\d+)\/close-debt$/, 'qarz_yopish', (m, b, d) => ({ x: `Chek #${m[1]} ${customerName(d, find(d, 'sales', m[1])?.customer_id)}`.trim(), a: num(find(d, 'sales', m[1])?.debt_remaining) })],
  ['POST', /^\/customers\/(\d+)\/pay$/, 'qarz_olindi', (m, b, d) => ({ x: customerName(d, m[1]), a: num(b.amount) })],
  ['POST', /^\/customers\/(\d+)\/old-debt$/, 'eski_qarz', (m, b, d) => ({ x: customerName(d, m[1]), a: num(b.amount) })],
  ['DELETE', /^\/customers\/(\d+)\/old-debt\/(\d+)$/, 'ochirish', (m, b, d) => ({ x: `Eski qarz: ${customerName(d, m[1])}`, a: num(find(d, 'sales', m[2])?.total_amount) })],
  ['POST', /^\/customers$/, 'mijoz', (m, b) => ({ x: `Yangi mijoz: ${b.full_name || ''}` })],
  ['PUT', /^\/customers\/(\d+)$/, 'mijoz', (m, b, d) => ({ x: `O'zgartirdi: ${customerName(d, m[1])}` })],
  ['DELETE', /^\/customers\/(\d+)$/, 'ochirish', (m, b, d) => ({ x: `Mijoz: ${customerName(d, m[1])}` })],
  ['POST', /^\/supplier-debts\/([^/]+)\/kirim$/, 'kirim', (m, b) => ({ x: `${decode(m[1])}: ${arr(b.items).length || 1} xil mahsulot` }),
    (r, p, d, b) => ({ x: p.x, a: num((Array.isArray(b.items) ? b.items : [b]).reduce((s, it) => s + (Number(it.quantity) || 0) * (Number(it.unit_cost) || 0), 0)) })],
  ['PUT', /^\/supplier-debts\/debt\/(\d+)$/, 'kirim_tuzatish', (m, b, d) => ({ x: debtText(d, m[1]) })],
  ['DELETE', /^\/supplier-debts\/debt\/(\d+)$/, 'ochirish', (m, b, d) => ({ x: `Kirim: ${debtText(d, m[1])}` })],
  ['DELETE', /^\/supplier-debts\/kirim-document\/([^/]+)$/, 'ochirish', (m, b, d) => ({ x: `Kirim hujjati: ${find(d, 'kirim_documents', m[1])?.supplier_name || `#${m[1]}`}` })],
  ['POST', /^\/supplier-debts\/pay$/, 'taminotchi', (m, b) => ({ x: b.supplier_name || '', a: num(b.amount) })],
  ['POST', /^\/supplier-debts\/payments\/(\d+)\/cancel$/, 'ochirish', (m, b, d) => ({ x: `Ta'minotchi to'lovi: ${find(d, 'supplier_debt_payments', m[1])?.supplier_name || ''}`, a: num(find(d, 'supplier_debt_payments', m[1])?.amount) })],
  ['POST', /^\/products\/(\d+)\/kirim$/, 'kirim', (m, b, d) => ({ x: `${productName(d, m[1])} × ${b.quantity ?? ''}` })],
  ['POST', /^\/products\/opening-stock$/, 'kirim', () => ({ x: "Do'konda oldindan bor mahsulot" })],
  ['POST', /^\/supplier-debts\/([^/]+)\/return$/, 'taminotchi', (m) => ({ x: `${decode(m[1])}: mahsulot qaytardi` }), (r, p) => ({ x: p.x, a: num(r.total) })],
  ['POST', /^\/supplier-debts\/returns\/(\d+)\/cancel$/, 'ochirish', (m, b, d) => ({ x: `Ta'minotchiga qaytarish №${m[1]}: ${find(d, 'supplier_returns', m[1])?.supplier_name || ''}` })],
  ['POST', /^\/products\/combo$/, 'mahsulot', (m, b) => ({ x: `Yangi kombo: ${b.name || ''}` })],
  ['PUT', /^\/products\/combo\/(\d+)$/, 'mahsulot', (m, b) => ({ x: `Kombo o'zgartirildi: ${b.name || ''}` })],
  ['POST', /^\/products$/, 'mahsulot', (m, b) => ({ x: `Yangi: ${b.name || ''}` })],
  ['PUT', /^\/products\/(\d+)$/, 'mahsulot', (m, b, d) => {
    const p = find(d, 'products', m[1]);
    const before = num(p?.sale_price);
    const after = b.sale_price === undefined ? before : num(b.sale_price);
    const text = (n) => n.toLocaleString('ru-RU').replace(/\s/g, ' ');
    return { x: `${p?.name || ''}${before !== after ? ` — narx ${text(before)} → ${text(after)}` : " — o'zgartirdi"}` };
  }],
  ['DELETE', /^\/products\/(\d+)$/, 'ochirish', (m, b, d) => ({ x: `Mahsulot: ${productName(d, m[1])}` })],
  ['POST', /^\/products\/(\d+)\/adjust-stock$/, 'qoldiq', (m, b, d) => ({ x: productName(d, m[1]) })],
  ['POST', /^\/products\/(\d+)\/disassemble$/, 'qoldiq', (m, b, d) => ({ x: `Razbor: ${productName(d, m[1])}` })],
  ['POST', /^\/products\/merge$/, 'mahsulot', () => ({ x: "Ikki mahsulotni bittasiga qo'shdi" })],
  ['POST', /^\/stock-counts\/(\d+)\/finish$/, 'qoldiq', (m) => ({ x: `Inventarizatsiya #${m[1]} yakunlandi` })],
  ['PUT', /^\/stock-counts\/(\d+)\/item$/, 'qoldiq', (m, b, d) => ({ x: `Inventarizatsiya #${m[1]} tahrirlandi: ${productName(d, b.product_id)}` })],
  ['DELETE', /^\/stock-counts\/(\d+)$/, 'qoldiq', (m) => ({ x: `Inventarizatsiya #${m[1]} o'chirildi` })],
  ['POST', /^\/locations\/transfer$/, 'kochirish', (m, b, d) => ({ x: itemsText(b.items || [b], (it) => productName(d, it.product_id)) })],
  ['POST', /^\/branches\/transfers$/, 'filial', (m, b, d) => ({ x: itemsText(b.items || [], (it) => productName(d, it.product_id)) }),
    (r, p) => ({ x: `Filialga jo'natdi #${r.id}: ${p.x}` })],
  ['POST', /^\/branches\/transfers\/(\d+)\/receive$/, 'filial', (m) => ({ x: `Jo'natma #${m[1]}` }),
    (r, p) => ({ x: `${p.x}: ${r.status === 'qaytdi' ? 'hech narsa kelmadi' : 'qabul qildi'}` })],
  ['POST', /^\/branches\/transfers\/(\d+)\/shortage$/, 'filial', (m) => ({ x: `Jo'natma #${m[1]}: kam kelgan mahsulotni yopdi` })],
  ['POST', /^\/branches\/transfers\/(\d+)\/cancel$/, 'filial', (m) => ({ x: `Jo'natma #${m[1]}ni bekor qildi` })],
  ['POST', /^\/web-shop\/products\/(\d+)\/photos$/, 'mahsulot', (m, b, d) => ({ x: `Rasm qo'shdi: ${productName(d, m[1])}` })],
  ['POST', /^\/cash-movements$/, 'kassa', (m, b) => ({ x: [b.category, b.employee, b.description].filter(Boolean).join(' — '), a: num(b.amount) })],
  ['PUT', /^\/cash-movements\/(\d+)$/, 'kassa', (m, b) => ({ x: `Tuzatdi: ${[b.category, b.employee, b.description].filter(Boolean).join(' — ')}`, a: num(b.amount) })],
  ['DELETE', /^\/cash-movements\/(\d+)$/, 'ochirish', (m, b, d) => ({ x: `Kassa yozuvi: ${[find(d, 'cash_movements', m[1])?.category, find(d, 'cash_movements', m[1])?.description].filter(Boolean).join(' — ')}`, a: num(find(d, 'cash_movements', m[1])?.amount) })],
  ['POST', /^\/cash-closes$/, 'kassa_yopish', () => ({ x: 'Kunlik kassani yopdi' })],
  ['DELETE', /^\/cash-closes\/(\d+)$/, 'ochirish', () => ({ x: 'Kunlik kassa yopish yozuvi' })],
  ['POST', /^\/cash-closes\/adjust$/, 'kassa', () => ({ x: 'Kassani tengladi' })],
];

function debtText(d, id) {
  const r = find(d, 'supplier_debts', id);
  return [r?.supplier_name, r?.product_name || productName(d, r?.product_id)].filter(Boolean).join(' — ');
}

// Hamma so'rovdan oldin turadi; amal muvaffaqiyatli tugagandagina yozadi.
// Bu yerdagi xato hech qachon sotuvga yoki boshqa ishga xalaqit bermaydi.
export function staffLogger(req, res, next) {
  if (req.method === 'GET' || req.method === 'OPTIONS') return next();
  let hit = null;
  let before = {};
  try {
    for (const rule of RULES) {
      if (rule[0] !== req.method) continue;
      const m = rule[1].exec(req.path);
      if (!m) continue;
      hit = rule;
      before = rule[3](m, req.body || {}, readData()) || {};
      break;
    }
  } catch (err) {
    console.log(`⚠️ Xodim jurnali: ${err.message}`);
  }
  if (!hit) return next();

  let reply = null;
  const json = res.json.bind(res);
  res.json = (body) => { reply = body; return json(body); };
  // Javob tugagan payt qaysi filialda edik — aniq shu filialga yoziladi.
  const branch = currentBranchId();
  res.on('finish', () => runInBranch(branch, () => {
    if (res.statusCode >= 400 || !req.user) return;
    try {
      const data = readData();
      const done = hit[4] ? hit[4](reply || {}, before, data, req.body || {}) : before;
      if (!done) return;
      // Usta — xodim emas: ishi «Posway ko'rik» tarixiga yoziladi.
      if (req.user.master) { req.masterDone = true; masterLog(done.x, done.a); return; }
      const off = hit[2] === 'sotuv' ? readOffline(req.body) : null;
      const ms = off ? Date.parse(off.at) : Date.now();
      touchStaff(data, req.user.id, ms);
      if (!Array.isArray(data.staff_log)) data.staff_log = [];
      const entry = { t: new Date(ms).toISOString(), u: Number(req.user.id), k: hit[2], x: String(done.x || '').slice(0, 220) };
      if (done.a) entry.a = done.a;
      data.staff_log.push(entry);
      const cut = new Date(Date.now() - KEEP_LOG_DAYS * 86400000).toISOString();
      if (data.staff_log.length > MAX_LOG || data.staff_log[0].t < cut) {
        data.staff_log = data.staff_log.filter((e) => e.t >= cut).slice(-MAX_LOG);
      }
      lastSaved.set(savedKey(req.user.id), Date.now());
      saveSoon();
    } catch (err) {
      console.log(`⚠️ Xodim jurnali: ${err.message}`);
    }
  }));
  return next();
}

// ---------- Ko'rish (faqat egasi) ----------
export function staffReport(data, from, to) {
  const days = arr(data.staff_days).filter((r) => r.day >= from && r.day <= to);
  const acts = new Map(); // "xodim|kun" → { tur: { n, sum } }
  for (const e of arr(data.staff_log)) {
    const day = dayOf(Date.parse(e.t));
    if (day < from || day > to) continue;
    const key = `${e.u}|${day}`;
    const c = acts.get(key) || {};
    c[e.k] = { n: (c[e.k]?.n || 0) + 1, sum: (c[e.k]?.sum || 0) + num(e.a) };
    acts.set(key, c);
  }
  const today = dayOf(Date.now());
  return arr(data.users)
    .map((u) => ({
      id: u.id,
      full_name: u.full_name,
      role: u.role,
      active: u.active !== false,
      here_ok: userBranchIds(u).includes(currentBranchId()),
      days: days.filter((r) => Number(r.user_id) === Number(u.id))
        .sort((a, b) => (a.day < b.day ? 1 : -1))
        .map((r) => ({
          day: r.day, first: r.first, last: r.last, out: r.out,
          here: r.day === today && !r.out && Date.now() - Date.parse(r.last) < 15 * 60 * 1000,
          counts: acts.get(`${Number(u.id)}|${r.day}`) || {},
        })),
    }))
    // Boshqa filial xodimi bu yerda faqat ishlagan kuni bo'lsa ko'rinadi.
    .filter((u) => (u.active && u.here_ok) || u.days.length > 0)
    .map(({ here_ok, ...u }) => u);
}

export function staffDayLog(data, userId, day) {
  return arr(data.staff_log)
    .filter((e) => Number(e.u) === Number(userId) && dayOf(Date.parse(e.t)) === day)
    .sort((a, b) => (a.t < b.t ? 1 : -1))
    .map((e) => ({ at: e.t, kind: e.k, text: e.x, amount: e.a || 0 }));
}
