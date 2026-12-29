// ---------------------------------------------------------------------
// (2026-12-29) LIMITLAR: mijozga qarz limiti va xodimga oylik/avans limiti.
// Limitdan oshsa ham ish to'xtamaydi: Posway ogohlantiradi va tarixga yozadi.
//   - customers[].debt_limit — so'mda; yo'q yoki 0 bo'lsa limitsiz;
//   - meta.staff_limits = [{ name, amount }] — bir kalendar oyda (Toshkent)
//     «Xodim maoshi/pul olish» bo'yicha olinadigan jami pul.
// ---------------------------------------------------------------------
import { STAFF_CATEGORY } from './cashbook.js';
import { addNotice } from './notices.js';

const n = (v) => Number(v || 0) || 0;
const som = (v) => `${String(Math.round(n(v))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`;
const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ');
const same = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();
const month = (at) => new Date(new Date(at).getTime() + 5 * 3600000).toISOString().slice(0, 7);

// undefined — so'rovda yo'q (eskisi qoladi), null — limitsiz.
export function cleanLimit(v) {
  if (v === undefined) return undefined;
  const x = Math.round(n(v));
  return x > 0 ? x : null;
}
export const customerDebt = (data, id) => (data.sales || []).filter((s) => Number(s.customer_id) === Number(id))
  .reduce((a, s) => a + n(s.debt_remaining ?? s.debt_amount), 0);

// Qarz yozilgandan KEYIN chaqiriladi.
export function noteDebtLimit(data, customerId, { what, by }) {
  const c = (data.customers || []).find((x) => Number(x.id) === Number(customerId));
  if (!c || !(n(c.debt_limit) > 0)) return;
  const debt = customerDebt(data, c.id);
  if (debt <= n(c.debt_limit)) return;
  addNotice(`📒 Qarz limitidan oshdi: ${c.full_name}\nQarzi: ${som(debt)}, limiti: ${som(c.debt_limit)}\n${what}${by ? `, yozdi: ${by}` : ''}`, { kind: 'limit', save: false });
}

export const staffLimits = (data) => (Array.isArray(data.meta?.staff_limits) ? data.meta.staff_limits : []);
export function saveStaffLimits(data, input) {
  const out = [];
  for (const x of Array.isArray(input) ? input.slice(0, 200) : []) {
    const name = norm(x?.name).slice(0, 60);
    const amount = cleanLimit(x?.amount);
    if (name && amount && !out.some((o) => same(o.name, name))) out.push({ name, amount });
  }
  data.meta = { ...(data.meta || {}), staff_limits: out };
  return out;
}
export const staffTaken = (data, name, at) => (data.cash_movements || [])
  .filter((m) => m.category === STAFF_CATEGORY && same(m.employee, name) && month(m.date_time || m.created_at) === month(at))
  .reduce((a, m) => a + n(m.amount), 0);

export function noteStaffLimit(data, m, by) {
  if (m?.category !== STAFF_CATEGORY || !m.employee) return;
  const limit = staffLimits(data).find((x) => same(x.name, m.employee));
  if (!limit) return;
  const taken = staffTaken(data, m.employee, m.date_time);
  if (taken <= limit.amount) return;
  addNotice(`👨‍💼 Oylik limitidan oshdi: ${m.employee}\n${month(m.date_time).split('-').reverse().join('.')} oyida oldi: ${som(taken)}, limiti: ${som(limit.amount)}\nOxirgi olgani: ${som(m.amount)}${by ? `, yozdi: ${by}` : ''}`, { kind: 'limit', save: false });
}
