// ---------------------------------------------------------------------
// (2027-01-02) YILLIK ARXIV. Server to'lib, sekinlashib ketmasin: o'tgan yilning
// YOPILGAN yozuvlari (to'langan chek, xarajat, sotuv harakati) asosiy daftardan
// alohida arxivga ko'chadi. HECH NARSA O'CHMAYDI.
//
//  Joyida qoladi: mahsulot, tan narx, pul, mijoz va ta'minotchi qarzlari, kirimlar,
//  to'lanmagan cheklar (qachongi bo'lishidan qat'iy nazar) va ularga tegishli hammasi.
//
//  Pul: kassadagi son tarixdan yig'iladi, shuning uchun ko'chgan yozuvlarning
//  yig'indisi bitta «arxiv» tuzatish qatori bo'lib qoladi. Ko'chirishdan oldingi va
//  keyingi hamma son solishtiriladi: bir so'm farq chiqsa, hech narsa ko'chmaydi.
//
//  Ko'rish: fullView() daftar + arxivni birlashtiradi, xuddi ko'chmagandek.
//  Eski chek qaytarilsa yoki o'zgartirilsa, u o'zi asosiy daftarga qaytadi (reviveSale).
// ---------------------------------------------------------------------
import crypto from 'crypto';
import zlib from 'zlib';
import { currentBranchId, dataVersion, nextId, readArchive, readData, runWithView, saveArchive, writeData } from '../db/store.js';
import { tokenUser } from '../middleware/auth.js';
import { computeCashPosition } from './cashbook.js';
import { layersValue } from './costLayers.js';
import { computeProfit, debtPaymentEvents } from './profit.js';
import { TASHKENT_OFFSET_MS } from './snapshot.js';
import { statement, supplierBalances } from './workStart.js';

const n = (v) => Number(v || 0) || 0;
const r = (v) => Math.round(n(v)) || 0;
const arr = (x) => (Array.isArray(x) ? x : []);
const ms = (v) => { const t = Date.parse(v || 0); return Number.isFinite(t) ? t : 0; };
export const KINDS = ['sales', 'sale_items', 'debt_payments', 'cash_movements', 'cash_adjustments', 'stock_movements'];

export const archives = (data) => arr(data?.meta?.archives);
export const lastCutoff = (data) => archives(data).reduce((m, a) => (a.cutoff > m ? a.cutoff : m), '');
// Shu yil boshi (Toshkent): arxivga faqat undan oldingisi o'tadi.
export const yearStart = (now = Date.now()) => new Date(Date.UTC(new Date(now + TASHKENT_OFFSET_MS).getUTCFullYear(), 0, 1) - TASHKENT_OFFSET_MS);
const yearOf = (iso) => new Date(ms(iso) + TASHKENT_OFFSET_MS).getUTCFullYear();
const dayOf = (iso) => new Date(ms(iso) + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);

// ---------- Nimalar ko'chadi ----------
function plan(data, cutoff) {
  const end = ms(cutoff);
  const old = (v) => !v || ms(v) < end;
  const keepSales = new Set();
  const touched = new Map(); // to'lov → cheklari
  for (const [sid, list] of Object.entries(debtPaymentEvents(data))) for (const e of list) {
    if (!touched.has(n(e.payment_id))) touched.set(n(e.payment_id), new Set());
    touched.get(n(e.payment_id)).add(n(sid));
  }
  for (const p of arr(data.debt_payments)) {
    for (const a of arr(p.allocations)) { if (!touched.has(n(p.id))) touched.set(n(p.id), new Set()); touched.get(n(p.id)).add(n(a.sale_id)); }
    // Yangi to'lov tushgan yoki taqsimoti yozilmagan (juda eski) to'lovli chek joyida qoladi.
    if (!old(p.created_at) || !Array.isArray(p.allocations)) for (const s of touched.get(n(p.id)) || []) keepSales.add(s);
  }
  // Yakunlanmagan buyurtma cheki ham joyida.
  for (const o of arr(data.bot_orders)) if (o.sale_id && !old(o.updated_at || o.created_at)) keepSales.add(n(o.sale_id));
  const closed = (s) => !keepSales.has(n(s.id)) && old(s.created_at) && old(s.settled_at) && old(s.debt_closed_at) && old(s.fully_returned_at)
    && n(s.debt_remaining ?? s.debt_amount) <= 0 && n(s.pending_amount) <= 0 && s.payment_status !== 'pending'
    && arr(s.return_history).every((h) => old(h.at)) && arr(s.payment_changes).every((h) => old(h.at));
  const sales = new Set(arr(data.sales).filter(closed).map((s) => n(s.id)));
  const live = new Set(arr(data.sales).filter((s) => !sales.has(n(s.id))).map((s) => n(s.id)));
  const pays = new Set(arr(data.debt_payments).filter((p) => old(p.created_at) && touched.get(n(p.id))?.size && [...touched.get(n(p.id))].every((s) => !live.has(s))).map((p) => n(p.id)));
  const trip = new Set(arr(data.goods_trips).flatMap((t) => arr(t.lines).filter((l) => ['bor', 'xarajat', 'xodim'].includes(l.kind)).map((l) => n(l.ref))));
  const livePays = new Set(arr(data.debt_payments).filter((p) => !pays.has(n(p.id))).map((p) => n(p.id)));
  const pick = {
    sales: (s) => sales.has(n(s.id)),
    sale_items: (i) => sales.has(n(i.sale_id)),
    debt_payments: (p) => pays.has(n(p.id)),
    // Kirim puli kirim bilan birga qoladi: u bekor qilinsa, pul ham qaytishi kerak.
    cash_movements: (m) => old(m.date_time) && old(m.created_at) && !m.is_inventory && !m.supplier_debt_id && !m.trip_id && !trip.has(n(m.id))
      && !live.has(n(m.sale_id)) && !live.has(n(m.auto_tax?.sale_id)) && !livePays.has(n(m.auto_tax?.payment_id)),
    cash_adjustments: (a) => old(a.created_at) && a.kind !== 'arxiv' && !a.trip_id,
    stock_movements: (m) => old(m.created_at) && m.type !== 'kirim' && !(m.source_type === 'sale' && live.has(n(m.source_id))),
  };
  const out = {};
  const stay = {};
  for (const k of KINDS) {
    out[k] = []; stay[k] = [];
    for (const row of arr(data[k])) (pick[k](row) ? out : stay)[k].push(row);
  }
  return { out, stay };
}

// ---------- Ikki holat bir xilmi ----------
// Bugungi hamma son + joriy yil foydasi. Farq bo'lsa, qaysi biri ekani qaytadi.
function numbers(data, cutoff) {
  const pos = computeCashPosition(data);
  const debts = {};
  for (const s of arr(data.sales)) { const d = n(s.debt_remaining ?? s.debt_amount); if (d) debts[n(s.customer_id)] = r(n(debts[n(s.customer_id)]) + d); }
  const p = computeProfit(data, new Date(cutoff), new Date('2999-01-01'));
  const t = totals(data);
  return {
    naqd: r(pos.cashOnHand), karta: r(pos.cardOnHand), hisoblar: Object.entries(pos.wallets).filter(([, v]) => v).sort(), mijozlar: Object.entries(debts).sort(),
    taminotchilar: supplierBalances(data), mahsulot: r(arr(data.products).reduce((s, x) => s + layersValue(x), 0)),
    foyda: [p.realizedMargin, p.realizedRevenue, p.manualCollected, p.kutilayotganFoyda].map(r), xaridlar: Object.keys(t).sort().map((k) => [k, r(t[k].total), t[k].count, t[k].last]),
  };
}
// Foyda kasr sonlardan yig'iladi: qo'shish tartibi o'zgarsa, yaxlitlashda 1 so'm farq bo'lishi mumkin.
function difference(a, b) {
  return Object.keys(a).find((k) => (k === 'foyda' ? a[k].some((v, i) => Math.abs(v - b[k][i]) > 1) : JSON.stringify(a[k]) !== JSON.stringify(b[k]))) || null;
}

// Mijozning butun davrdagi xaridi: arxivga o'tgani alohida yig'ilib turadi.
const counts = (s) => s.customer_id && !s.is_manual_debt && s.payment_status !== 'pending';
function addTotals(out, sales) {
  for (const s of sales) {
    if (!counts(s)) continue;
    const x = out[s.customer_id] || (out[s.customer_id] = { total: 0, count: 0, last: '' });
    x.total += n(s.total_amount); x.count += 1;
    if (String(s.created_at) > x.last) x.last = String(s.created_at);
  }
  return out;
}
function totals(data) {
  const out = addTotals({}, arr(data.sales));
  for (const a of archives(data)) for (const [id, t] of Object.entries(a.customers || {})) {
    if (!t.count) continue;
    const x = out[id] || (out[id] = { total: 0, count: 0, last: '' });
    x.total += n(t.total); x.count += n(t.count); if (t.last > x.last) x.last = t.last;
  }
  return out;
}
export function archivedTotals(data, customerId) {
  const out = { total: 0, count: 0, last: null };
  for (const a of archives(data)) { const t = a.customers?.[customerId]; if (t?.count) { out.total += n(t.total); out.count += n(t.count); if (!out.last || t.last > out.last) out.last = t.last; } }
  return out;
}

// ---------- Pul qoldig'i qatori ----------
// Ko'chgan yozuvlar bilan birga ketgan pul: `was` holatiga tenglab beradi.
function carry(data, key, was, { cutoff, note }) {
  const now = computeCashPosition(data);
  const rows = [['naqd', null, was.cashOnHand - now.cashOnHand], ...Object.keys({ ...was.wallets, ...now.wallets }).map((w) => ['karta', w, n(was.wallets[w]) - n(now.wallets[w])]), ['karta', null, was.cardOnHand - now.cardOnHand]];
  for (const [method, wallet, diff] of rows) {
    const amount = r(diff);
    if (!amount) continue;
    const mine = data.cash_adjustments.find((a) => a.kind === 'arxiv' && a.archive === key && a.method === method && (a.wallet || null) === wallet);
    if (mine) { mine.amount += amount; mine.actual = mine.amount; } else data.cash_adjustments.push({ id: nextId(data, 'cash_adjustments'), kind: 'arxiv', archive: key, method, ...(wallet ? { wallet } : {}), amount, expected_before: 0, actual: amount, note, cash_close_id: null, created_by: 'Posway', created_at: new Date(ms(cutoff) - 1000).toISOString() });
  }
  data.cash_adjustments = data.cash_adjustments.filter((a) => a.kind !== 'arxiv' || a.amount);
}

// ---------- Arxiv mazmuni (xotirada 10 daqiqa turadi) ----------
const cache = new Map();
export async function loadArchive(key) {
  const hit = cache.get(key);
  if (hit) { clearTimeout(hit.timer); hit.timer = drop(key); return hit.rows; }
  const buf = await readArchive(key);
  if (!buf) throw new Error(`Arxiv topilmadi (${key})`);
  const rows = JSON.parse(zlib.gunzipSync(buf).toString('utf8'));
  cache.set(key, { rows, timer: drop(key) });
  return rows;
}
function drop(key) { const t = setTimeout(() => cache.delete(key), 10 * 60000); t.unref?.(); return t; }

// Arxivdagi yozuvlar: keyin asosiy daftarga qaytgani (revived) bundan mustasno.
async function rowsOf(entry) {
  const all = await loadArchive(entry.key);
  const out = {};
  for (const k of KINDS) { const back = new Set(arr(entry.revived?.[k])); out[k] = back.size ? arr(all[k]).filter((x) => !back.has(n(x.id))) : arr(all[k]); }
  return out;
}
const byId = (a, b) => n(a.id) - n(b.id);

// Daftar + arxiv. Yozuvlar ko'chirilmaydi, faqat ko'rinish yasaladi.
async function joined(data, list) {
  const parts = await Promise.all(list.map(rowsOf));
  const keys = new Set(list.map((a) => a.key));
  const over = {};
  for (const k of KINDS) over[k] = [...parts.flatMap((p) => p[k]), ...arr(data[k]).filter((x) => !(x.kind === 'arxiv' && keys.has(x.archive)))].sort(byId);
  return { over, left: archives(data).filter((a) => !keys.has(a.key)) };
}
export async function fullView(data = readData()) {
  if (!archives(data).length) return data;
  const { over, left } = await joined(data, archives(data));
  const meta = new Proxy(data.meta, { get: (t, k) => (k === 'archives' ? left : t[k]) });
  return new Proxy(data, { get: (t, k) => (k === 'meta' ? meta : Object.hasOwn(over, k) ? over[k] : t[k]) });
}

// ---------- Ko'chirish ----------
export function preview(data, now = Date.now()) {
  const cutoff = yearStart(now).toISOString();
  const { out, stay } = plan(data, cutoff);
  const size = (o) => KINDS.reduce((s, k) => s + JSON.stringify(o[k]).length, 0);
  const first = [...out.sales, ...out.cash_movements].reduce((m, x) => (!m || x.created_at < m ? x.created_at : m), '');
  const open = stay.sales.filter((s) => ms(s.created_at) < ms(cutoff)).length;
  const moved = size(out);
  return { cutoff, year: yearOf(new Date(ms(cutoff) - 1).toISOString()), first, sales: out.sales.length, rows: KINDS.reduce((s, k) => s + out[k].length, 0), open, bytes: JSON.stringify(data).length, moved, days: Math.floor((now - ms(cutoff)) / 864e5) };
}

function check(before, after, what) {
  const bad = difference(before, after);
  if (bad) throw Object.assign(new Error(`${what}: «${bad}» mos kelmadi`), { mismatch: bad });
}

export async function makeArchive(by) {
  for (let i = 0; i < 5; i += 1) {
    const data = readData();
    const version = dataVersion();
    const p = preview(data);
    if (!p.rows) return { error: "Arxivga o'tadigan eski yozuv yo'q" };
    const { out, stay } = plan(data, p.cutoff);
    const key = `f${currentBranchId()}-${p.year}-${crypto.randomBytes(4).toString('hex')}`;
    const buffer = zlib.gzipSync(JSON.stringify(out));
    await saveArchive(key, buffer);
    // Yozilguncha savdo bo'lib qolgan bo'lsa, boshidan: hech narsa oradan tushib qolmasin.
    if (dataVersion() !== version || readData() !== data) continue;
    const entry = {
      key, year: p.year, cutoff: p.cutoff, first: p.first, at: new Date().toISOString(), by: by || '', sales: p.sales, rows: p.rows, bytes: p.moved, file: buffer.length,
      last_sale: out.sales.reduce((m, s) => Math.max(m, n(s.id)), 0), customers: addTotals({}, out.sales), statement: statement(data), revived: {},
    };
    const next = { ...data, ...stay, users: data.users, seq: { ...data.seq }, meta: { ...data.meta, archives: [...archives(data), entry] } };
    carry(next, key, computeCashPosition(data), { cutoff: p.cutoff, note: `${p.year} yil arxivi` });
    check(numbers(data, p.cutoff), numbers(next, p.cutoff), 'Arxivlash');
    // Arxiv fayli haqiqatan o'qiladimi va undan hammasi qaytadimi.
    cache.delete(key);
    const back = await joined(next, [entry]);
    for (const k of KINDS) if (JSON.stringify(back.over[k]) !== JSON.stringify([...arr(data[k])].sort(byId))) throw new Error(`Arxivlash: ${k} to'liq qaytmadi`);
    if (dataVersion() !== version) continue;
    for (const k of KINDS) data[k] = next[k];
    data.seq = next.seq;
    data.meta.archives = next.meta.archives;
    writeData(data);
    return { entry };
  }
  return { error: "Savdo to'xtamayapti. Do'kon yopilgan paytda qayta bosing." };
}

// Oxirgi arxivni to'liq qaytarish: daftar xuddi oldingidek bo'ladi.
export async function undoArchive(key) {
  for (let i = 0; i < 5; i += 1) {
    const data = readData();
    const entry = archives(data).at(-1);
    if (!entry || entry.key !== key) return { error: 'Avval oxirgi arxiv qaytariladi' };
    const version = dataVersion();
    const { over, left } = await joined(data, [entry]);
    if (dataVersion() !== version) continue;
    const next = { ...data, ...over, users: data.users, meta: { ...data.meta, archives: left } };
    check(numbers(data, entry.cutoff), numbers(next, entry.cutoff), 'Arxivni qaytarish');
    Object.assign(data, over);
    data.meta.archives = left;
    writeData(data);
    return { entry };
  }
  return { error: "Savdo to'xtamayapti. Birozdan keyin qayta bosing." };
}

// Arxivdagi bitta chek (va unga tegishli hammasi) asosiy daftarga qaytadi.
export async function reviveSale(id) {
  const data = readData();
  if (arr(data.sales).some((s) => n(s.id) === n(id))) return false;
  for (const entry of archives(data)) {
    if (n(id) > n(entry.last_sale)) continue;
    const rows = await rowsOf(entry);
    const sale = rows.sales.find((s) => n(s.id) === n(id));
    if (!sale) continue;
    if (arr(data.sales).some((s) => n(s.id) === n(id))) return false; // shu orada qaytib bo'ldi
    const pays = rows.debt_payments.filter((p) => arr(p.allocations).some((a) => n(a.sale_id) === n(id)));
    const payIds = new Set(pays.map((p) => n(p.id)));
    const add = {
      sales: [sale], sale_items: rows.sale_items.filter((x) => n(x.sale_id) === n(id)), debt_payments: pays,
      cash_movements: rows.cash_movements.filter((m) => n(m.sale_id) === n(id) || n(m.auto_tax?.sale_id) === n(id) || payIds.has(n(m.auto_tax?.payment_id))),
      stock_movements: rows.stock_movements.filter((m) => m.source_type === 'sale' && n(m.source_id) === n(id)),
    };
    const was = computeCashPosition(data);
    const before = numbers(data, entry.cutoff);
    const old = { adjustments: data.cash_adjustments.map((a) => ({ ...a })), customers: structuredClone(entry.customers), revived: structuredClone(entry.revived || {}) };
    const undo = {};
    for (const [k, list] of Object.entries(add)) {
      undo[k] = data[k];
      data[k] = [...data[k], ...structuredClone(list)].sort(byId);
      entry.revived = { ...(entry.revived || {}), [k]: [...arr(entry.revived?.[k]), ...list.map((x) => n(x.id))] };
    }
    const t = counts(sale) ? entry.customers?.[sale.customer_id] : null;
    if (t) { t.total -= n(sale.total_amount); t.count -= 1; }
    carry(data, entry.key, was, { cutoff: entry.cutoff, note: `${entry.year} yil arxivi` });
    const bad = difference(before, numbers(data, entry.cutoff));
    if (bad) {
      Object.assign(data, undo); data.cash_adjustments = old.adjustments; entry.customers = old.customers; entry.revived = old.revived;
      throw new Error(`Arxivdagi chek #${id}: «${bad}» mos kelmadi`);
    }
    writeData(data);
    return true;
  }
  return false;
}

// ---------- So'rovlar ----------
const KIRIM_LOCKED = (year) => `Bu kirim ${year} yil arxiviga tegishli. O'zgartirish uchun avval arxivni qaytaring: Sozlamalar → Yillik hisobot va arxiv.`;
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

// Eski davr so'ralsa, arxiv o'zi ochiladi; `X-Arxiv: 1` — hamma sahifa arxiv bilan.
function wantsOld(req, data) {
  const cut = dayOf(lastCutoff(data));
  const q = req.query;
  if (req.headers['x-arxiv'] === '1') return true;
  if (isDay(q.from) && q.from < cut) return true;
  if (req.path === '/reports/full-pdf' || /^\/customer-profit(\/|$)/.test(req.path)) return true;
  if (req.path === '/reports/profit' && q.arxiv === '1') return true;
  if (req.path === '/reports/daily') return Date.now() - ms(lastCutoff(data)) < 15 * 864e5;
  const one = /^\/sales\/(\d+)$/.exec(req.path);
  if (one) return archives(data).some((a) => n(one[1]) <= n(a.last_sale)) && !data.sales.some((s) => n(s.id) === n(one[1]));
  return false;
}

export function archiveAccess(req, res, next) {
  const data = readData();
  if (!archives(data).length || !tokenUser(req)) return next();
  if (req.method === 'GET') {
    if (!wantsOld(req, data)) return next();
    return fullView(data).then((v) => runWithView(data, v, next)).catch(next);
  }
  const sale = /^\/sales\/(\d+)(\/|$)/.exec(req.path) || /^\/customers\/\d+\/(?:sales|old-debt)\/(\d+)(\/|$)/.exec(req.path);
  if (sale) return reviveSale(sale[1]).then(() => next()).catch(next);
  const cut = lastCutoff(data);
  const year = archives(data).at(-1).year;
  const debt = /^\/supplier-debts\/debt\/(\d+)$/.exec(req.path);
  const doc = /^\/supplier-debts\/kirim-document\/([\w-]+)$/.exec(req.path);
  if (debt || (doc && req.method === 'DELETE')) {
    const mine = arr(data.supplier_debts).filter((d) => (debt ? n(d.id) === n(debt[1]) : String(d.kirim_document_id || `legacy-${d.id}`) === doc[1]));
    if (mine.some((d) => d.product_id && ms(d.created_at) < ms(cut))) return res.status(400).json({ error: KIRIM_LOCKED(year) });
  }
  const cash = /^\/cash-movements\/(\d+)$/.exec(req.path);
  if (cash && !arr(data.cash_movements).some((m) => n(m.id) === n(cash[1]))) return res.status(400).json({ error: `Bu yozuv ${year} yil arxivida, o'zgartirib bo'lmaydi` });
  return next();
}

// ---------- Zaxira nusxa bilan birga ----------
export async function packArchives(data) {
  const out = [];
  for (const a of archives(data)) {
    const buf = await readArchive(a.key);
    if (!buf) throw new Error(`Arxiv topilmadi (${a.key})`);
    out.push({ key: a.key, content: buf.toString('base64') });
  }
  return out;
}
export async function unpackArchives(data, list) {
  for (const a of arr(list)) if (archives(data).some((x) => x.key === a.key)) await saveArchive(String(a.key), Buffer.from(String(a.content || ''), 'base64'));
  for (const a of archives(data)) if (!(await readArchive(a.key))) return `${a.year} yil arxivi bu nusxada yo'q`;
  return null;
}
export const firstArchived = (data) => archives(data).reduce((m, a) => (a.first && (!m || a.first < m) ? a.first : m), '');
