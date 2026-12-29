// ---------------------------------------------------------------------
// (2026-12-29) QR HISOBLAR: Paynet Xolis, Uzum Bank (va do'kon qo'shgan boshqasi).
//
//  Har biri kassadagi naqd va karta kabi ALOHIDA balans. Hisob shunday turadi:
//   - chekda paid_karta = naqd bo'lmagan HAMMA pul (karta + QR), shuning uchun
//     savdo, qarz va foyda hisobi o'zgarmaydi;
//   - sale.qr = { xolis: 100000 } — shundan qanchasi qaysi QR hisobga tushgani.
//     Bu yozuv keyin O'ZGARMAYDI: qaytarishda pul mijozga naqd yoki kartadan
//     beriladi, QR hisobga tushgan pul esa o'z joyida qoladi;
//   - qarz to'lovi: debt_payments.wallet;
//   - kassa harakati: cash_movements.wallet (soliq, xizmat haqi, xarajat);
//   - kartaga o'tkazma: harakatning `transfer` maydoni (net — kartaga tushgani),
//     harakat summasi esa xizmat haqi (xarajat).
//  Karta balansi = naqd bo'lmagan pul − QR hisoblar (lib/cashbook.js).
// ---------------------------------------------------------------------
import { nextId } from '../db/store.js';

export const TAX_CATEGORY = 'Soliq (QR to\'lov)';
export const TRANSFER_CATEGORY = "Kartaga o'tkazma (xizmat haqi)";

const n = (v) => Number(v || 0) || 0;
const arr = (x) => (Array.isArray(x) ? x : []);
const COLORS = ['kok', 'yashil', 'binafsha', 'moviy', 'sariq', 'qizil', 'qora'];
const IMAGE = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]{20,45000}$/;
const KEY = /^[a-z][a-z0-9]{1,19}$/;

export const DEFAULT_WALLETS = [
  // only_card: undan faqat kartaga o'tkazish mumkin.
  { key: 'xolis', name: 'Paynet Xolis', on: true, tax: 1, fee: 1, only_card: true },
  { key: 'uzum', name: 'Uzum Bank', on: true, tax: 0, fee: 0, only_card: false },
];

export function getWallets(data) {
  const list = data?.meta?.wallets;
  return Array.isArray(list) ? list : DEFAULT_WALLETS;
}
export const findWallet = (data, key) => getWallets(data).find((w) => w.key === key) || null;
export const walletName = (data, key) => findWallet(data, key)?.name || key;

// Sozlamadan kelgan ro'yxat. Pul turgan hisob o'chirilmaydi — faqat yopiladi.
export function cleanWallets(data, input) {
  const old = getWallets(data);
  const used = walletBalances(data);
  const out = [];
  for (const w of arr(input).slice(0, 6)) {
    const name = String(w?.name || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    if (!name) return { error: "To'lov turining nomini yozing" };
    if (out.some((x) => x.name.toLowerCase() === name.toLowerCase()) || ['naqd', 'karta', 'aralash', 'qarz'].includes(name.toLowerCase())) return { error: `«${name}» nomi band` };
    const pct = (v) => Math.round(Math.min(20, Math.max(0, Number(String(v ?? 0).replace(',', '.')) || 0)) * 100) / 100;
    let key = old.some((x) => x.key === w.key) ? w.key : '';
    for (let i = 1; !key; i++) if (![...old, ...out].some((x) => x.key === `qr${i}`) && !used[`qr${i}`]) key = `qr${i}`;
    // Tugmadagi rasm (do'kon o'zi yuklaydi) va rang. So'rovda yo'q bo'lsa — eskisi qoladi.
    const was = old.find((x) => x.key === key);
    const image = w.image === undefined ? was?.image : w.image;
    if (image && !IMAGE.test(image)) return { error: `«${name}» rasmi noto'g'ri yoki juda katta. Boshqa rasm tanlang.` };
    const color = COLORS.includes(w.color) ? w.color : was?.color;
    out.push({ key, name, on: w.on !== false, tax: pct(w.tax), fee: pct(w.fee), only_card: w.only_card === true, ...(color ? { color } : {}), ...(image ? { image } : {}) });
  }
  for (const w of old) {
    if (out.some((x) => x.key === w.key)) continue;
    if (hasHistory(data, w.key)) return { error: `«${w.name}» bilan savdo bo'lgan, o'chirib bo'lmaydi. Kerak bo'lmasa, yopib qo'ying.` };
  }
  return { wallets: out };
}

// Naqd va karta tugmasining rasmi va rangi (nomi va hisobi o'zgarmaydi): { naqd: { image, color }, karta: {} }.
export function getPayLooks(data) {
  const l = data?.meta?.pay_looks || {};
  return { naqd: l.naqd || {}, karta: l.karta || {} };
}
export function cleanPayLooks(data, input) {
  const old = getPayLooks(data);
  const out = {};
  for (const [key, name] of [['naqd', 'Naqd'], ['karta', 'Karta']]) {
    const w = input?.[key];
    if (!w) { out[key] = old[key]; continue; }
    const image = w.image === undefined ? old[key].image : w.image;
    if (image && !IMAGE.test(image)) return { error: `«${name}» rasmi noto'g'ri yoki juda katta. Boshqa rasm tanlang.` };
    const color = COLORS.includes(w.color) ? w.color : old[key].color;
    out[key] = { ...(color ? { color } : {}), ...(image ? { image } : {}) };
  }
  return { looks: out };
}

function hasHistory(data, key) {
  return arr(data.sales).some((s) => n(s.qr?.[key])) || arr(data.debt_payments).some((p) => p.wallet === key)
    || arr(data.cash_movements).some((m) => m.wallet === key) || arr(data.cash_adjustments).some((a) => a.wallet === key);
}

// { xolis: 99000, uzum: 0 } — har hisobda hozir turgan pul.
export function walletBalances(data) {
  const out = {};
  for (const w of getWallets(data)) out[w.key] = 0;
  const add = (k, v) => { if (KEY.test(k || '')) out[k] = Math.round(n(out[k]) + v); };
  for (const s of arr(data.sales)) for (const [k, v] of Object.entries(s.qr || {})) add(k, n(v));
  for (const p of arr(data.debt_payments)) if (p.wallet) add(p.wallet, n(p.amount));
  for (const m of arr(data.cash_movements)) if (m.wallet) add(m.wallet, -n(m.amount) - n(m.transfer?.net));
  for (const a of arr(data.cash_adjustments)) if (a.wallet) add(a.wallet, n(a.amount));
  return out;
}
export const walletsTotal = (data) => Object.values(walletBalances(data)).reduce((a, x) => a + x, 0);

// Ko'rsatish uchun: pul turgan yoki ochiq hisoblar.
export function walletRows(data) {
  const b = walletBalances(data);
  const list = getWallets(data);
  return [
    ...list.filter((w) => w.on || b[w.key]).map(({ image, ...w }) => ({ ...w, amount: b[w.key] })), // rasm alohida keladi (/settings/wallets)
    ...Object.keys(b).filter((k) => b[k] && !list.some((w) => w.key === k)).map((k) => ({ key: k, name: k, on: false, tax: 0, fee: 0, only_card: false, amount: b[k] })),
  ];
}

// So'rovdan kelgan bo'linish: { xolis: 100000 }. Jami kartadagi summadan oshmaydi.
export function cleanQr(data, input, limit) {
  const qr = {};
  let left = Math.max(0, Math.round(n(limit)));
  if (!input || typeof input !== 'object') return { qr: null };
  for (const [key, v] of Object.entries(input)) {
    const amount = Math.round(n(v));
    if (!(amount > 0)) continue;
    const w = findWallet(data, key);
    if (!w) return { error: "Bunday to'lov turi yo'q. Sahifani yangilang." };
    const take = Math.min(left, amount);
    if (take > 0) qr[key] = take;
    left -= take;
  }
  return { qr: Object.keys(qr).length ? qr : null };
}

// QR to'lov tushdi: foizi bo'lsa soliq shu zahoti xarajatga yoziladi.
export function recordTax(data, qr, { sale_id = null, payment_id = null, by, at }) {
  for (const [key, amount] of Object.entries(qr || {})) {
    const w = findWallet(data, key);
    const tax = Math.round((amount * n(w?.tax)) / 100);
    if (!(tax > 0)) continue;
    const now = new Date().toISOString();
    if (!Array.isArray(data.cash_movements)) data.cash_movements = [];
    data.cash_movements.push({
      id: nextId(data, 'cash_movements'),
      amount: tax,
      category: TAX_CATEGORY,
      employee: '',
      description: `${w.name} ${w.tax}%, ${sale_id ? `Chek #${sale_id}` : "qarz to'lovi"}`,
      recorded_by: by || "Noma'lum",
      date_time: at || now,
      created_at: now,
      updated_at: now,
      payment_method: 'karta',
      is_inventory: false,
      wallet: key,
      auto_tax: { sale_id, payment_id, base: amount },
    });
  }
}

// Kartaga qancha tushadi: xizmat haqi ayrilib, 100 so'mgacha yaxlitlanadi.
export function transferNet(w, gross) {
  if (!(n(w?.fee) > 0)) return Math.round(gross);
  return Math.min(Math.round(gross), Math.round((gross * (1 - n(w.fee) / 100)) / 100) * 100);
}

export function transferToCard(data, key, { gross, net, by }) {
  const w = findWallet(data, key);
  if (!w) return { error: 'Bunday hisob topilmadi' };
  const have = walletBalances(data)[key];
  const g = Math.round(gross === undefined || gross === null || gross === '' ? have : n(gross));
  if (!(g > 0)) return { error: `${w.name} hisobida pul yo'q` };
  if (g > have) return { error: `${w.name} hisobida ${have.toLocaleString('ru-RU')} so'm bor. Undan ko'p o'tkazib bo'lmaydi` };
  const got = net === undefined || net === null || net === '' ? transferNet(w, g) : Math.round(n(net));
  if (!(got > 0) || got > g) return { error: "Kartaga tushgan summa 0 dan katta va o'tkazilgandan ko'p bo'lmasin" };
  const now = new Date().toISOString();
  if (!Array.isArray(data.cash_movements)) data.cash_movements = [];
  const row = {
    id: nextId(data, 'cash_movements'),
    amount: g - got,
    category: TRANSFER_CATEGORY,
    employee: '',
    description: `${w.name} → Karta`,
    recorded_by: by || "Noma'lum",
    date_time: now,
    created_at: now,
    updated_at: now,
    payment_method: 'karta',
    is_inventory: false,
    wallet: key,
    transfer: { gross: g, net: got },
  };
  data.cash_movements.push(row);
  return { row };
}

// Kassa harakati usuli: 'naqd' | 'karta' | QR hisob kaliti.
export function resolveMethod(data, value) {
  if (value === 'karta') return { payment_method: 'karta' };
  const w = value && value !== 'naqd' ? findWallet(data, value) : null;
  if (!w) return { payment_method: 'naqd' };
  if (w.only_card) return { error: `${w.name} hisobidan faqat kartaga o'tkazish mumkin` };
  return { payment_method: 'karta', wallet: w.key };
}

// Chekdagi naqd bo'lmagan pul qaysi turda to'langani (ko'rsatish uchun). `karta` —
// shu paytdagi karta qismi: qaytarishdan keyin QR ulushi undan oshmaydi.
export function cardParts(data, sale, karta = sale?.paid_karta) {
  let left = Math.max(0, n(karta));
  const parts = [];
  for (const [key, v] of Object.entries(sale?.qr || {})) {
    const amount = Math.min(left, n(v));
    if (amount > 0) parts.push({ key, name: walletName(data, key), amount });
    left -= amount;
  }
  if (left > 0) parts.unshift({ key: 'karta', name: 'Karta', amount: left });
  return parts;
}
export const realCard = (data, sale, karta) => cardParts(data, sale, karta).find((p) => p.key === 'karta')?.amount || 0;

// «karta 50 000, Paynet Xolis 100 000» / to'lov turi nomi.
export const partText = (p) => (p.key === 'karta' ? 'karta' : p.name);
export function payTypeText(data, sale, labels) {
  const t = sale.payment_type;
  const parts = cardParts(data, sale);
  if (!sale.qr || !parts.length) return labels[t] || t || '';
  if (t === 'karta' || t === 'aralash') return [n(sale.paid_naqd) > 0 ? 'naqd' : '', ...parts.map(partText)].filter(Boolean).join(' + ');
  return labels[t] || t || '';
}
export const paymentText = (data, p) => (p?.wallet ? walletName(data, p.wallet) : p?.payment_method === 'karta' ? 'karta' : p?.payment_method === 'aralash' ? 'naqd + karta' : 'naqd');
