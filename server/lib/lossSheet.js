// ---------------------------------------------------------------------
// (2027-01-01) ZARAR: «Foyda» raqamiga TEGMAYDI, uning tagida alohida turadi.
// Yaroqsiz va yo'qolgan mahsulot qoldiqdan allaqachon ayrilgan, shuning uchun
// bu yerda hech narsa qayta ayrilmaydi, faqat ko'rsatiladi:
//   foyda − zarar = zarardan keyin qolgani.
// Zarar yozilgan kuniga tushadi. Keyin topilsa yoki ta'minotchi qabul qilsa,
// o'sha kuni qaytadi (minus bilan). Yozuv bo'lmasa, qator ham bo'lmaydi.
// ---------------------------------------------------------------------
const n = (v) => Number(v || 0) || 0;
const arr = (x) => (Array.isArray(x) ? x : []);

const NAMES = {
  yaroqsiz: 'Yaroqsiz mahsulot',
  qaytgan: 'Mijozdan yaroqsiz qaytgan',
  yoqolgan: "Yo'qolgan mahsulot",
  topildi: "Yo'qolgani topildi",
  taminotchi: "Yaroqsizi ta'minotchiga qaytdi",
  kassa: 'Kassadagi farq',
  kechilgan: 'Kechilgan eski qarz',
};

// Ish boshlash kuni belgilangan bo'lsa: yangi hisob o'sha paytdan keyin, arxiv undan oldin.
export function lossRange(begun, archive, start, end) {
  if (!begun) return { start, end };
  const at = Date.parse(begun.at);
  return archive ? { start, end: new Date(Math.min(end, at)) } : { start: new Date(Math.max(start, at + 1)), end };
}

export function lossSheet(data, { start, end }, profit) {
  const from = start.getTime();
  const to = end.getTime();
  const sums = {};
  const add = (key, at, amount) => { const t = Date.parse(at || 0); if (t >= from && t <= to) sums[key] = n(sums[key]) + amount; };

  for (const l of arr(data.stock_losses)) {
    add(l.reason === 'yaroqsiz' ? 'yaroqsiz' : 'yoqolgan', l.created_at, n(l.quantity) * n(l.unit_cost));
    for (const f of arr(l.found)) add('topildi', f.created_at, -n(f.quantity) * n(l.unit_cost));
  }
  for (const w of arr(data.stock_writeoffs)) add('qaytgan', w.created_at, n(w.quantity) * n(w.unit_cost));
  for (const r of arr(data.supplier_returns)) {
    if (r.cancelled) continue;
    for (const it of arr(r.items)) if (it.source === 'writeoff' || it.source === 'loss') add('taminotchi', r.created_at, -n(it.amount));
  }
  // Boshlang'ich pul zarar ham, foyda ham emas: faqat sanashdagi farq.
  for (const a of arr(data.cash_adjustments)) if (a.kind === 'tuzatish') add('kassa', a.created_at, -n(a.amount));
  for (const s of arr(data.sales)) if (s.debt_resolution === 'forgiven') add('kechilgan', s.debt_closed_at, n(s.debt_forgiven));

  const rows = Object.keys(NAMES).map((key) => ({ key, name: NAMES[key], amount: Math.round(n(sums[key])) || 0 })).filter((x) => x.amount);
  const total = rows.reduce((s, x) => s + x.amount, 0);
  return { rows, total, left: profit - total };
}
