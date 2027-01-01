// ---------------------------------------------------------------------
// Real (kassa) foyda va kutilayotgan foyda — BITTA qoida (2026-12-08).
//
// Qoida: har bir chekning foyda ulushi bor (marja ÷ jami). Shu chek uchun
// pul QAYSI KUNI tushsa (sotuv paytida, dastavka to'lovi belgilanganda
// yoki qarz to'langanda) — o'sha kuni "tushgan pul × foyda ulushi" real
// foydaga o'tadi. To'lanmagan qism (qarz qoldig'i + dastavkada kutilayotgan
// summa) faqat "Kutilayotgan foyda"da turadi.
//
// Shunda har doim:  Real foyda (butun davr) + Kutilayotgan = Jami marja.
//
// Avvalgi xato: tan narx sotuv kuni TO'LIQ ayirilardi, pul esa faqat
// to'langan qismdan olinardi — qarzga/dastavkaga sotilgan kuni foyda
// minusga tushardi; qarz to'langanda esa butun summa (tan narxi bilan)
// foydaga qo'shilardi.
//
// Eski qarzlar (Posway'dan oldingi, is_manual_debt) — marjasi 0: kiritilgan
// kuni "Jami savdo"ga qo'shiladi, foydaga hech qachon qo'shilmaydi.
//
// Qarz to'lovlari qaysi chekka tushgani: yangi to'lovlarda debt_payments
// yozuvining o'zida (allocations) saqlanadi; eski to'lovlar uchun xuddi
// to'lov qabul qilingandagidek FIFO (eng eski qarzdan boshlab) qayta
// hisoblanadi.
// ---------------------------------------------------------------------

import { beforeStart, currentView } from './workStart.js';

const num = (v) => Number(v || 0) || 0;
const round2 = (v) => Math.round(v * 100) / 100;
const time = (iso) => {
  const t = Date.parse(iso || 0);
  return Number.isFinite(t) ? t : 0;
};

export function saleUnpaid(sale) {
  return Math.max(0, num(sale.debt_remaining ?? sale.debt_amount) + num(sale.pending_amount));
}

export function saleMargin(sale) {
  if (sale.is_manual_debt) return 0;
  return num(sale.margin);
}

// Qarz to'lovini mijozning qarzli cheklariga FIFO bo'yicha taqsimlash
// (customers.js /pay ham aynan shu funksiyadan foydalanadi).
export function allocateFifo(sales, amount) {
  const ordered = sales
    .filter((s) => num(s.debt_remaining) > 0)
    .sort((a, b) => time(a.created_at) - time(b.created_at) || num(a.id) - num(b.id));
  const allocations = [];
  let left = num(amount);
  for (const sale of ordered) {
    if (left <= 0) break;
    const applied = Math.min(left, num(sale.debt_remaining));
    if (applied <= 0) continue;
    allocations.push({ sale_id: Number(sale.id), amount: round2(applied) });
    left = round2(left - applied);
  }
  return { allocations, unallocated: Math.max(0, left) };
}

// Har bir qarz to'lovi qaysi chekka qancha tushgani: { [saleId]: [{at, amount}] }.
export function debtPaymentEvents(data) {
  const sales = data.sales || [];
  const payments = (data.debt_payments || []).slice()
    .sort((a, b) => time(a.created_at) - time(b.created_at) || num(a.id) - num(b.id));
  const events = {};
  const push = (saleId, at, amount, p) => {
    if (!(amount > 0)) return;
    const k = String(saleId);
    (events[k] || (events[k] = [])).push({ at, amount, method: p.payment_method === 'karta' ? 'karta' : 'naqd', payment_id: p.id, ...(p.wallet ? { wallet: p.wallet } : {}) });
  };

  // Eski (taqsimoti saqlanmagan) to'lovlar uchun: har bir chekka shu
  // paytgacha qancha tushgan — qayta hisoblash uchun.
  const allocatedSoFar = {};
  const bySale = new Map(sales.map((s) => [String(s.id), s]));

  for (const p of payments) {
    const at = p.created_at;
    if (Array.isArray(p.allocations)) {
      for (const a of p.allocations) {
        push(a.sale_id, at, num(a.amount), p);
        allocatedSoFar[String(a.sale_id)] = num(allocatedSoFar[String(a.sale_id)]) + num(a.amount);
      }
      continue;
    }
    const pt = time(at);
    // (2026-12-08) Eski (taqsimoti saqlanmagan) to'lov: qaysi chekka tushgani
    // HAQIQIY qoldiqdan aniqlanadi — har bir chekka qarz to'lovidan jami
    // (qarz − hozirgi qoldiq) tushgan. FIFO tartibida, shu chegaradan
    // oshirmay taqsimlanadi. Shunda keyinroq (eski sana bilan) kiritilgan eski
    // qarz o'zidan oldingi to'lovni "yutib" yubormaydi.
    const target = (s) => (s.debt_closed_at ? 0 : Math.max(0, num(s.debt_amount) - num(s.debt_remaining ?? s.debt_amount)));
    const eligible = sales
      .filter((s) => String(s.customer_id) === String(p.customer_id))
      .filter((s) => {
        const since = s.settlement && num(s.settlement.nasiya) > 0 && s.settled_at ? time(s.settled_at) : time(s.created_at);
        return since <= pt + 1000;
      });
    let left = num(p.amount);
    for (const capOf of [target, (s) => num(s.debt_amount)]) {
      if (left <= 0) break;
      const candidates = eligible.map((s) => ({
        id: s.id,
        created_at: s.created_at,
        debt_remaining: Math.max(0, capOf(s) - num(allocatedSoFar[String(s.id)])),
      }));
      const { allocations } = allocateFifo(candidates, left);
      for (const a of allocations) {
        if (!bySale.has(String(a.sale_id))) continue;
        push(a.sale_id, at, a.amount, p);
        allocatedSoFar[String(a.sale_id)] = num(allocatedSoFar[String(a.sale_id)]) + a.amount;
        left = round2(left - a.amount);
      }
    }
  }
  return events;
}

// Bitta chek uchun pul tushgan voqealar (vaqt tartibida), jami yig'indisi
// aynan (jami − to'lanmagan) ga teng qilib qirqiladi.
export function saleCollectionEvents(sale, payEvents) {
  const total = num(sale.total_amount);
  const collected = Math.max(0, total - saleUnpaid(sale));
  const settle = sale.settlement && sale.settled_at
    ? { at: sale.settled_at, amount: num(sale.settlement.naqd) + num(sale.settlement.karta) }
    : null;
  const debtEvents = payEvents[String(sale.id)] || [];
  const explained = (settle ? settle.amount : 0) + debtEvents.reduce((s, e) => s + e.amount, 0);
  // Sotuv paytida to'langan qism — qolgan hamma narsa (qaytarishlar keyin
  // to'langan summani kamaytirgan bo'lishi mumkin, shuning uchun qoldiq
  // sifatida hisoblanadi).
  const initial = Math.max(0, collected - explained);

  const raw = [];
  if (initial > 0) raw.push({ at: sale.created_at, amount: initial });
  if (settle && settle.amount > 0) raw.push({ at: settle.at, amount: settle.amount });
  for (const e of debtEvents) raw.push(e);
  raw.sort((a, b) => time(a.at) - time(b.at));

  const out = [];
  let left = collected;
  for (const e of raw) {
    if (left <= 0) break;
    const amount = Math.min(left, e.amount);
    out.push({ ...e, amount });
    left -= amount;
  }
  return out;
}

// start/end — Date (yoki null = butun davr). Ish boshlash kuni belgilangan bo'lsa —
// faqat shundan keyingi hisob (lib/workStart.js); arxivi: archiveView(data) beriladi.
export function computeProfit(source, start = null, end = null) {
  const data = currentView(source);
  const inRange = (iso) => {
    const t = time(iso);
    if (start && t < start.getTime()) return false;
    if (end && t > end.getTime()) return false;
    return true;
  };
  const payEvents = debtPaymentEvents(data);

  let realizedMargin = 0;      // davrda tushgan pulning foyda qismi
  let realizedRevenue = 0;     // davrda shu cheklar uchun tushgan pul
  let realizedAllTime = 0;
  let kutilayotganFoyda = 0;
  let totalMarginAll = 0;
  let manualCollected = 0;    // eski qarz to'lovlari (savdoga, foydasiz)

  for (const sale of data.sales || []) {
    const total = num(sale.total_amount);
    const margin = saleMargin(sale);
    if (!sale.is_manual_debt) totalMarginAll += margin;
    if (total <= 0) {
      // Jami 0 (masalan 100% chegirma) — pul tushmaydi, lekin tan narx
      // zarari sotuv kuni real hisoblanadi.
      if (margin !== 0) {
        realizedAllTime += margin;
        if (inRange(sale.created_at)) realizedMargin += margin;
      }
      continue;
    }
    const ratio = margin / total;
    const unpaid = saleUnpaid(sale);
    kutilayotganFoyda += margin * (Math.min(unpaid, total) / total);

    for (const e of saleCollectionEvents(sale, payEvents)) {
      if (beforeStart(data, sale, e)) continue;
      const part = e.amount * ratio;
      realizedAllTime += part;
      if (inRange(e.at)) {
        realizedMargin += part;
        if (!sale.is_manual_debt) realizedRevenue += e.amount;
        else manualCollected += e.amount;
      }
    }
  }

  return {
    realizedMargin: round2(realizedMargin),
    realizedRevenue: round2(realizedRevenue),
    // Davrda tushgan pulning TAN NARX qismi (pul bilan birga, o'sha kuni).
    realizedCost: round2(realizedRevenue - realizedMargin),
    realizedAllTime: round2(realizedAllTime),
    manualCollected: round2(manualCollected),
    kutilayotganFoyda: round2(kutilayotganFoyda),
    totalMarginAll: round2(totalMarginAll),
    // Tekshiruv uchun (yaxlitlashdan oldingi farq): real + kutilayotgan − jami.
    checkDiff: realizedAllTime + kutilayotganFoyda - totalMarginAll,
  };
}

// (2026-12-08) Eski qarz (Posway'dan oldingi) to'lovlari: kiritilgan kuni
// savdo EMAS (mijoz hali pul bermagan). To'langan kuni — o'sha kunning
// savdosiga qo'shiladi, foydaga hech narsa qo'shilmaydi.
// Natija: [{ sale_id, customer_id, at, amount, method }]
export function manualDebtCollections(source, start = null, end = null) {
  const data = currentView(source);
  const payEvents = debtPaymentEvents(data);
  const out = [];
  for (const sale of data.sales || []) {
    if (!sale.is_manual_debt) continue;
    for (const e of saleCollectionEvents(sale, payEvents)) {
      if (beforeStart(data, sale, e)) continue;
      const t = time(e.at);
      if (start && t < start.getTime()) continue;
      if (end && t > end.getTime()) continue;
      out.push({ sale_id: sale.id, customer_id: sale.customer_id, at: e.at, amount: e.amount, method: e.method || 'naqd', ...(e.wallet ? { wallet: e.wallet } : {}) });
    }
  }
  return out;
}
