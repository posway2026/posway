// (2026-12-29) Qarz limiti: oshsa ham sotish mumkin, Posway faqat ogohlantiradi. Server: server/lib/limits.js.
const n = (v) => Number(v || 0) || 0;
const som = (v) => `${Math.round(n(v)).toLocaleString('uz-UZ')} so'm`;

// Limiti yo'q mijozda null. add — hozir qo'shilayotgan qarz.
export function debtLimit(c, add = 0) {
  const limit = n(c?.debt_limit);
  if (!(limit > 0)) return null;
  const debt = n(c.current_debt);
  return { limit, debt, left: limit - debt, over: Math.max(0, debt + n(add) - limit) };
}
// true — davom etadi.
export function confirmDebt(c, add) {
  const l = add > 0 ? debtLimit(c, add) : null;
  if (!l || !l.over) return true;
  return window.confirm(`⚠️ QARZ LIMITIDAN OSHADI\n\n${c.full_name}\nLimiti: ${som(l.limit)}\nHozirgi qarzi: ${som(l.debt)}\nYangi qarz: ${som(add)}\nLimitdan oshadi: ${som(l.over)}\n\nBaribir qarzga yozilsinmi?`);
}
