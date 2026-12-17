// ---------------------------------------------------------------------
// (2026-12-16) SERVER TO'LOVI — Posway turgan server (Render) uchun to'lov
// va to'lov kartasining muddati. Eslatma ham botga, ham Posway'ga chiqadi.
//
// Render pulni har oyning 1-sanasida (o'tgan oy uchun) kartadan O'ZI yechadi.
// Shuning uchun eslatma — "kartada pul bo'lsin", «✅ To'ladim» esa pul
// yechilganini tekshirib bosiladi va keyingi sana o'zi qo'yiladi.
//
//  To'lov: 3 kun qolganda, 1 kun qolganda, o'sha kuni, keyin har kuni.
//  Karta:  2 oy qolganda boshlanadi, har hafta; muddati o'tsa — har kuni.
// ---------------------------------------------------------------------

import { readData, writeData } from '../db/store.js';
import { isConfigured } from './telegram.js';
import { notifyOwners } from './customerBot.js';
import { TASHKENT_OFFSET_MS } from './snapshot.js';

export const PAY_URL = 'https://dashboard.render.com';
const PAY_DAYS = 3;
const CARD_MONTHS = 2;
const NOTICE_HOUR = 10; // Toshkent vaqti — tunda bezovta qilmaslik uchun
const DAY = 86400000;

const ymd = (d) => d.toISOString().slice(0, 10);
export const today = (ms = Date.now()) => ymd(new Date(ms + TASHKENT_OFFSET_MS));
const between = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const niceDay = (s) => String(s || '').split('-').reverse().join('.');

// Oy qo'shish: 31-yanvar + 1 oy = 28-fevral, keyingisi yana 31-mart.
export function addMonths(day, n, anchor) {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0));
  last.setUTCDate(Math.min(anchor || d, last.getUTCDate()));
  return ymd(last);
}

// "2027-03" → kartaning oxirgi ishlaydigan kuni.
function cardEnd(exp) {
  const [y, m] = exp.split('-').map(Number);
  return ymd(new Date(Date.UTC(y, m, 0)));
}

export function cleanServerPayment(body, old = null) {
  const amount = Number(String(body?.amount ?? '').replace(',', '.'));
  if (!(amount > 0) || amount > 1e9) return { error: "To'lov summasini yozing" };
  const next = String(body?.next_date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next) || Number.isNaN(Date.parse(next)) || ymd(new Date(next)) !== next) return { error: "Keyingi to'lov sanasini tanlang" };
  const exp = String(body?.card_exp || '');
  if (exp && !/^20\d{2}-(0[1-9]|1[0-2])$/.test(exp)) return { error: "Karta muddatini oy va yil bilan yozing, masalan 03/27" };
  return {
    value: {
      period: body.period === 'yillik' ? 'yillik' : 'oylik',
      amount: Math.round(amount * 100) / 100,
      currency: body.currency === "so'm" ? "so'm" : '$',
      next_date: next,
      anchor_day: Number(next.slice(8)),
      card_exp: exp,
      history: Array.isArray(old?.history) ? old.history : [],
      // Sana yoki karta o'zgarsa — eslatma qaytadan boshlanadi.
      pay_notice: old?.next_date === next ? old.pay_notice || null : null,
      card_notice: old?.card_exp === exp ? old.card_notice || null : null,
      card_seen: old?.card_exp === exp ? old.card_seen || null : null,
    },
  };
}

export function serverPaymentState(data, ms = Date.now()) {
  const s = data.meta?.server_payment;
  if (!s) return { settings: null, pay: null, card: null, pay_url: PAY_URL };
  const t = today(ms);
  const payLeft = between(t, s.next_date);
  let card = null;
  if (s.card_exp) {
    const end = cardEnd(s.card_exp);
    const left = between(t, end);
    card = { end, left, due: t >= addMonths(end, -CARD_MONTHS), expired: left < 0 };
    card.show = card.due && (card.expired || !s.card_seen || between(s.card_seen, t) >= 7);
  }
  return {
    settings: { period: s.period, amount: s.amount, currency: s.currency, next_date: s.next_date, card_exp: s.card_exp },
    history: s.history.slice(-12).reverse(),
    pay: { left: payLeft, due: payLeft <= PAY_DAYS },
    card,
    pay_url: PAY_URL,
  };
}

// To'landi: keyingi sana bir oy (yil) oldinga suriladi. `forDate` — qaysi
// to'lov uchun bosilgani: botdagi eski tugma ikkinchi marta surib yubormaydi.
export function markPaid(data, forDate, by) {
  const s = data.meta?.server_payment;
  if (!s) return { error: "Server to'lovi sozlanmagan" };
  if (forDate !== s.next_date) return { error: `${niceDay(forDate)} to'lovi allaqachon belgilangan` };
  s.history.push({ for_date: s.next_date, amount: s.amount, currency: s.currency, paid_at: new Date().toISOString(), by: by || '' });
  s.history = s.history.slice(-60);
  s.next_date = addMonths(s.next_date, s.period === 'yillik' ? 12 : 1, s.anchor_day);
  s.pay_notice = null;
  return { next_date: s.next_date };
}

export function undoPaid(data) {
  const s = data.meta?.server_payment;
  const last = s?.history?.pop();
  if (!last) return { error: "Bekor qiladigan to'lov yo'q" };
  s.next_date = last.for_date;
  s.pay_notice = null;
  return { next_date: s.next_date };
}

// ---------- Bot ----------
const amountText = (s) => (s.currency === '$' ? `$${s.amount}` : `${s.amount.toLocaleString('ru-RU')} so'm`);

export const STEPS = [
  "Render pulni kartadan o'zi yechadi: har oyning 1-sanasida, o'tgan oy uchun. Kartada yetarli pul tursin.",
  `${PAY_URL} ni ochib, hisobingizga kiring.`,
  'Chap menyuning pastida, «Workspace» ostidagi «Billing» ni bosing.',
  "O'ng tomondagi «Invoice History» ni bosing va shu oy to'langanini tekshiring. Hali yechilmagan summa «Unbilled Charges» da turadi.",
  "Posway'da «✅ To'ladim» ni bosing.",
];
export const CARD_STEPS = [
  'Bankdan yangi karta oling (xalqaro: Visa yoki Mastercard).',
  `${PAY_URL} ni ochib, chapdagi «Billing» ni bosing.`,
  "«Payment Method» qismida «Edit payment details» ni bosib, yangi kartani kiriting.",
  "Posway → Sozlamalar → Server to'lovi: yangi kartaning muddatini yozing.",
];
const numbered = (list) => list.map((x, i) => `${i + 1}. ${x}`).join('\n');

function payMessage(s, left) {
  const head = left > 0 ? `${left} kun qoldi` : left === 0 ? 'bugun' : `${-left} kun o'tdi, hali belgilanmagan`;
  return [`💳 Server to'lovi: ${head}`, `${amountText(s)} — ${niceDay(s.next_date)}`, '',
    "To'lanmasa, Posway ishlamay qolishi mumkin.", '', numbered(STEPS)].join('\n');
}
function cardMessage(s, card) {
  return [card.expired ? "💳 Server to'lovi kartasining muddati o'tib ketgan" : `💳 Server to'lovi kartasining muddati tugayapti: ${card.left} kun qoldi`,
    `Karta ${niceDay(card.end)} gacha ishlaydi.`, '',
    "Karta yangilanmasa, server to'lovi o'tmaydi va Posway ishlamay qolishi mumkin.", '', numbered(CARD_STEPS)].join('\n');
}

// Bugun botga nima yuborilishi kerak (yuborilgani qayta yuborilmaydi).
export function dueNotices(data, ms = Date.now()) {
  const s = data.meta?.server_payment;
  if (!s) return {};
  const t = today(ms);
  const { pay, card } = serverPaymentState(data, ms);
  const out = {};
  if ((pay.left === 3 || pay.left === 1 || pay.left <= 0) && s.pay_notice !== t) out.pay = payMessage(s, pay.left);
  // Server 3-kuni ishlamay qolgan bo'lsa ham eslatma tushib qolmasin.
  else if (pay.left === 2 && !s.pay_notice) out.pay = payMessage(s, pay.left);
  if (card?.due && (!s.card_notice || between(s.card_notice, t) >= (card.expired ? 1 : 7))) out.card = cardMessage(s, card);
  return out;
}

export async function runServerPaymentNotices(ms = Date.now()) {
  if (!isConfigured()) return 0;
  if (new Date(ms + TASHKENT_OFFSET_MS).getUTCHours() < NOTICE_HOUR) return 0;
  const { pay, card } = dueNotices(readData(), ms);
  const link = { text: '🌐 Renderni ochish', url: PAY_URL };
  let sent = 0;
  if (pay) {
    const forDate = readData().meta.server_payment.next_date;
    if (await notifyOwners(pay, { reply_markup: { inline_keyboard: [[{ text: "✅ To'ladim", callback_data: `srvpaid:${forDate}` }], [link]] } }) > 0) {
      const s = readData().meta?.server_payment;
      if (s && s.next_date === forDate) s.pay_notice = today(ms);
      sent += 1;
    }
  }
  if (card) {
    if (await notifyOwners(card, { reply_markup: { inline_keyboard: [[link]] } }) > 0) {
      const s = readData().meta?.server_payment;
      if (s) s.card_notice = today(ms);
      sent += 1;
    }
  }
  if (sent > 0) writeData(readData());
  return sent;
}

let running = false;
export function startServerPaymentWatch() {
  const tick = () => {
    if (running) return;
    running = true;
    runServerPaymentNotices()
      .catch((err) => console.log(`⚠️ Server to'lovi eslatmasi: ${err.message}`))
      .finally(() => { running = false; });
  };
  setTimeout(tick, 90 * 1000).unref?.();
  setInterval(tick, 20 * 60 * 1000).unref?.();
}
