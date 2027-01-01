// ---------------------------------------------------------------------
// (2027-01-01) ISH BOSHLASH KUNI. Do'kon hamma yuk, qarz va pulni kiritib
// bo'lgach bir marta bosiladi: foyda, savdo va xarajat shu paytdan 0 dan
// hisoblanadi. HECH NARSA O'CHMAYDI: qoldiq, tan narx, kassa, qarzlar
// joyida, oldingi cheklar arxivda turadi (qaytarish ham ishlaydi).
//
//  Chegara VAQT emas, RAQAM: shu paytgacha yozilgan oxirgi chek, xarajat va
//  qarz to'lovining raqami. Shuning uchun keyin orqa sana bilan kiritilgan
//  xarajat ham, kech yetib kelgan internetsiz chek ham yangi hisobga tushadi.
//  Arxiv chekining qarzi "eski qarz" kabi: to'lansa pul kiradi, foyda emas.
// ---------------------------------------------------------------------
import { computeCashPosition } from './cashbook.js';
import { layersValue } from './costLayers.js';
import { walletRows } from './wallets.js';
import { moneyAway } from './goodsMoney.js';

const n = (v) => Number(v || 0) || 0;
const r = (v) => Math.round(n(v)) || 0;
const arr = (x) => (Array.isArray(x) ? x : []);
const KINDS = ['sales', 'cash_movements', 'debt_payments'];

export const workStart = (data) => data?.meta?.work_start || null;
// Adashib bosilgan bo'lsa bekor qilish faqat bir kun ochiq: keyin haqiqiy savdo hisobi aralashib ketmasin.
export const UNDO_MS = 24 * 3600 * 1000;
export const undoUntil = (w) => new Date(Date.parse(w.at) + UNDO_MS).toISOString();
export const canUndo = (w, now = Date.now()) => !!w && now < Date.parse(w.at) + UNDO_MS;
export const inArchive = (data, kind, row) => { const w = workStart(data); return !!w && n(row?.id) <= n(w.last?.[kind]); };

// Yangi hisob: arxiv cheklari "eski qarz"ga aylanadi, arxiv xarajatlari tushib qoladi.
export function currentView(data) {
  if (!workStart(data)) return data;
  return {
    ...data,
    users: data.users, // filiallarda ro'yxat yashirin turadi, nusxaga o'zi o'tmaydi
    sales: arr(data.sales).map((s) => (inArchive(data, 'sales', s) ? { ...s, is_manual_debt: true, archived: true, margin: 0, cost_amount: 0 } : s)),
    cash_movements: arr(data.cash_movements).filter((m) => !inArchive(data, 'cash_movements', m)),
  };
}
// Arxiv: faqat tayyorgarlik davri, o'sha paytdagi hisob bilan.
export function archiveView(data) {
  return {
    ...data,
    users: data.users,
    meta: { ...data.meta, work_start: null },
    sales: arr(data.sales).filter((s) => inArchive(data, 'sales', s)),
    cash_movements: arr(data.cash_movements).filter((m) => inArchive(data, 'cash_movements', m)),
  };
}
// Shu pul ish boshlanishidan OLDIN tushganmi (yangi hisobga kirmaydi).
export function beforeStart(data, sale, event) {
  const w = workStart(data);
  if (!w || !inArchive(data, 'sales', sale)) return false;
  return event.payment_id != null ? n(event.payment_id) <= n(w.last.debt_payments) : Date.parse(event.at || 0) <= Date.parse(w.at);
}

// ---------- Boshlanish varag'i ----------
export function supplierBalances(data) {
  const by = new Map();
  const add = (name, v) => { if (name) by.set(name, n(by.get(name)) + v); };
  for (const d of arr(data.supplier_debts)) if (d.payment_type !== 'naqd' && d.payment_type !== 'karta') add(d.supplier_name, n(d.amount));
  for (const p of arr(data.supplier_debt_payments)) if (!p.cancelled) add(p.supplier_name, -n(p.amount));
  return [...by].map(([name, amount]) => ({ name, amount: r(amount) })).filter((x) => x.amount).sort((a, b) => b.amount - a.amount);
}

export function statement(data) {
  const pos = computeCashPosition(data);
  const away = moneyAway(data);
  const products = arr(data.products).filter((p) => !p.is_deleted);
  const names = new Map(arr(data.customers).map((c) => [n(c.id), c.full_name]));
  const debts = new Map();
  let delivery = 0;
  for (const s of arr(data.sales)) {
    const left = n(s.debt_remaining ?? s.debt_amount);
    if (left > 0) debts.set(n(s.customer_id), n(debts.get(n(s.customer_id))) + left);
    delivery += Math.max(0, n(s.pending_amount));
  }
  const customers = [...debts].map(([id, amount]) => ({ id, name: names.get(id) || 'Mijozsiz chek', amount: r(amount) })).filter((x) => x.amount).sort((a, b) => b.amount - a.amount);
  const all = supplierBalances(data);
  const suppliers = all.filter((x) => x.amount > 0);
  const prepaid = all.filter((x) => x.amount < 0).map((x) => ({ ...x, amount: -x.amount }));
  const sum = (list) => list.reduce((s, x) => s + x.amount, 0);
  // `drawer` — sanab solishtiriladigan pul, `amount` — Posway kassasidagi (yukka berilgani bilan).
  const cash = [
    { key: 'naqd', name: 'Naqd', amount: r(pos.cashOnHand), drawer: r(pos.cashOnHand - away.naqd) },
    { key: 'karta', name: 'Karta', amount: r(pos.cardOnHand), drawer: r(pos.cardOnHand - away.karta) },
    ...walletRows(data).map((w) => ({ key: w.key, name: w.name, amount: r(w.amount), drawer: r(w.amount) })),
  ];
  const st = {
    stock: r(products.reduce((s, p) => s + layersValue(p), 0)),
    types: products.filter((p) => n(p.quantity) > 0).length,
    units: Math.round(products.reduce((s, p) => s + n(p.quantity), 0) * 1000) / 1000,
    cash, cash_total: sum(cash),
    customers, customer_debt: sum(customers),
    delivery: r(delivery),
    suppliers, supplier_debt: sum(suppliers),
    prepaid, prepaid_total: sum(prepaid),
  };
  st.net = st.stock + st.cash_total + st.customer_debt + st.delivery + st.prepaid_total - st.supplier_debt;
  return st;
}

// Boshlashdan oldin ko'rib chiqiladigan narsalar (to'xtatmaydi, eslatadi).
export function startWarnings(data) {
  const products = arr(data.products).filter((p) => !p.is_deleted);
  const sample = (list) => `${list.slice(0, 3).map((p) => p.name).join(', ')}${list.length > 3 ? '...' : ''}`;
  const out = [];
  const noCost = products.filter((p) => n(p.quantity) > 0 && !(layersValue(p) > 0));
  const minus = products.filter((p) => n(p.quantity) < 0);
  const kirims = arr(data.pending_kirims).filter((k) => k.status === 'pending');
  const away = moneyAway(data);
  const onWay = arr(data.sales).filter((s) => n(s.pending_amount) > 0);
  if (noCost.length) out.push({ text: `${noCost.length} ta mahsulotda tan narx yo'q. Sotilsa, foydasi noto'g'ri chiqadi.`, sample: sample(noCost), to: '/mahsulotlar' });
  if (minus.length) out.push({ text: `${minus.length} ta mahsulot qoldig'i noldan past.`, sample: sample(minus), to: '/mahsulotlar' });
  if (kirims.length) out.push({ text: `${kirims.length} ta kirim hali tasdiqlanmagan. U hali qoldiqqa kirmagan.`, to: '/kutilayotgan-kirimlar' });
  if (away.naqd || away.karta) out.push({ text: "Mahsulotga berilgan, hali hisobi yopilmagan pul bor.", to: '/yuk-puli' });
  if (onWay.length) out.push({ text: `${onWay.length} ta dastavkaning to'lovi kutilmoqda.`, to: '/hisobotlar' });
  return out;
}

export function markStart(data, by) {
  const last = {};
  for (const k of KINDS) last[k] = arr(data[k]).reduce((m, x) => Math.max(m, n(x.id)), n(data.seq?.[k]));
  if (!data.meta) data.meta = {};
  data.meta.work_start = { at: new Date().toISOString(), by: by || '', last, statement: statement(data) };
  return data.meta.work_start;
}
