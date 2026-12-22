// ---------------------------------------------------------------------
// (2026-12-22) MARKAZIY BANK DOLLAR KURSI — faqat taklif uchun.
// Kursni o'zi hech qachon o'zgartirmaydi: bozor kursi boshqacha bo'ladi va
// kurs o'zgarsa dollardagi mollarning tannarxi qayta hisoblanadi.
// Bank sayti ochilmasa — taklif chiqmaydi, Posway odatdagidek ishlaydi.
// ---------------------------------------------------------------------
const URL = process.env.CBU_RATE_URL || 'https://cbu.uz/uz/arkhiv-kursov-valyut/json/USD/';
const OK_MS = 2 * 60 * 60 * 1000;
const FAIL_MS = 15 * 60 * 1000;

let cache = { at: 0, value: null };
let pending = null;

async function load() {
  let value = null;
  try {
    const r = await fetch(URL, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (Posway)' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const row = Array.isArray(j) ? j.find((x) => x.Ccy === 'USD') : null;
    const rate = Number(String(row?.Rate ?? '').replace(',', '.')) / (Number(row?.Nominal) || 1);
    if (!(rate > 1000 && rate < 1000000)) throw new Error("kurs o'qilmadi");
    value = { rate: Math.round(rate), exact: rate, date: String(row.Date || '') };
  } catch (e) {
    console.error('Markaziy bank kursi olinmadi:', e.message);
  }
  cache = { at: Date.now(), value: value || cache.value, ok: !!value };
  return cache.value;
}

export const lastCbuRate = () => cache.value;

export function getCbuRate() {
  if (Date.now() - cache.at < (cache.ok ? OK_MS : FAIL_MS)) return Promise.resolve(cache.value);
  if (!pending) pending = load().finally(() => { pending = null; });
  return pending;
}
