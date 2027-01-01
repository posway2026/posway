// ---------------------------------------------------------------------
// (2026-12-31) KASSA CHEKI: kassa yopilgan paytdagi kun yakuni.
// Naqd pul tenglama bo'lib chiqadi: kun boshida + kirdi − chiqdi = bo'lishi kerak.
// Oxirgi son lib/cashbook.js dagi qoldiqning o'zi, kun boshi shundan orqaga hisoblanadi.
// ---------------------------------------------------------------------
import { computeCashPosition, isRefundMovement, refundNetting } from './cashbook.js';
import { computeShopSnapshot, getPeriodRange } from './snapshot.js';
import { manualDebtCollections } from './profit.js';
import { workStart } from './workStart.js';
import { moneyAway } from './goodsMoney.js';

const n = (v) => Number(v || 0) || 0;
const sum = (list, fn) => Math.round(list.reduce((s, x) => s + n(fn(x)), 0));

export function daySummary(data) {
  const { start, end } = getPeriodRange('daily');
  const today = (v) => { const t = Date.parse(v); return t >= start.getTime() && t <= end.getTime(); };
  const sales = data.sales || [];
  const paidDay = (s) => s.settled_at || s.created_at;
  const isNaqd = (x) => (x.payment_method || 'naqd') === 'naqd' && !x.wallet;
  const old = sales.filter((s) => !today(paidDay(s)));
  const oldIds = new Set(old.map((s) => Number(s.id)));

  // Dastavka: yetkazilganda to'langani o'sha kunniki, oldindan to'langani sotilgan kunniki.
  const naqdToday = (s) => {
    const late = s.settled_at ? Math.min(n(s.settlement?.naqd), n(s.paid_naqd)) : 0;
    return (today(s.created_at) ? n(s.paid_naqd) - late : 0) + (today(s.settled_at) ? late : 0);
  };

  const moves = (data.cash_movements || []).filter((m) => today(m.date_time || m.created_at));
  const spent = moves.filter((m) => !isRefundMovement(m) && isNaqd(m));
  // Bugungi chekning qaytgani savdodan ayrilib bo'lgan; eski chekniki to'liq chiqim.
  const refund = sum(moves.filter(isRefundMovement), (m) => (isNaqd(m) ? n(m.amount) : 0) - (oldIds.has(Number(m.sale_id)) ? 0 : refundNetting(m).naqd));
  const changed = sum(old.flatMap((s) => (s.payment_changes || []).filter((c) => today(c.at))), (c) => c.naqd);
  const supplier = (data.supplier_debt_payments || []).filter((p) => !p.cancelled && isNaqd(p) && today(p.created_at));
  const adjust = (data.cash_adjustments || []).filter((a) => isNaqd({ payment_method: a.method, wallet: a.wallet }) && today(a.created_at));

  const rows = [
    ['Savdodan', sum(sales, naqdToday)],
    ["Qarz to'lovlari", sum((data.debt_payments || []).filter((p) => isNaqd(p) && today(p.created_at)), (p) => p.amount)],
    ["Ta'minotchi qaytardi", sum(supplier.filter((p) => p.return_id), (p) => -p.amount)],
    ["Eski chek to'lovi o'zgardi", changed],
    ['Xarajatlar', -sum(spent.filter((m) => !m.is_inventory), (m) => m.amount)],
    ['Mahsulot kirimiga', -sum(spent.filter((m) => m.is_inventory), (m) => m.amount)],
    ["Ta'minotchiga to'lov", -sum(supplier.filter((p) => !p.return_id), (p) => p.amount)],
    ['Mijozga qaytarildi', -refund],
    ['Kassa tuzatish', sum(adjust, (a) => a.amount)],
  ].filter(([, v]) => v).map(([label, amount]) => ({ label, amount }));

  const pos = computeCashPosition(data);
  const onHand = Math.round(pos.cashOnHand);
  // Ish boshlangan kuni chekda kunning hamma savdosi turadi (kassa ham shunday).
  const snap = computeShopSnapshot(data, { whole: today(workStart(data)?.at) });
  const oldDebt = (w) => sum(manualDebtCollections(data, start, end).filter((e) => (e.method === 'karta' ? e.wallet || 'karta' : 'naqd') === w), (e) => e.amount);
  const b = snap.todayBreakdown;
  return {
    sales: {
      count: snap.todaySales.count, total: Math.round(snap.todaySales.total), naqd: Math.round(b.naqd - oldDebt('naqd')), karta: Math.round(b.karta - oldDebt('karta')),
      qr: b.qr.map((w) => ({ name: w.name, amount: Math.round(w.amount - oldDebt(w.key)) })).filter((w) => w.amount), qarz: Math.round(b.qarz), old: Math.round(snap.todaySales.oldDebtCollected),
    },
    cash: { start: onHand - sum(rows, (r) => r.amount), rows, end: onHand, away: Math.round(moneyAway(data).naqd) },
  };
}
