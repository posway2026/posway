// ---------------------------------------------------------------------
// (2026-12-15) FOYDA FOIZI — sotish narxi qanday qo'yiladi.
//
//   manual — do'kon egasi o'zi yozadi (odatiy, avvalgidek).
//   table  — tan narx oralig'iga qarab foiz: 5 000–10 000 → 2 %,
//            10 000–30 000 → 4 % ... Narx YUQORIGA yaxlitlanadi.
//
// Oraliq: "dan" kiradi, "gacha" kirmaydi (10 000 so'm — keyingi qatorda).
// Jadval faqat narx TAKLIF qiladi: odam istalgan paytda o'zi o'zgartiradi.
// Xuddi shu hisob client/src/lib/markup.js da ham bor.
// ---------------------------------------------------------------------
export const ROUND_OPTIONS = [0, 100, 500, 1000, 5000];
const MAX_ROWS = 30;

// (2026-12-21) «⚠️ narx past» chegarasi: savatdagi mahsulotning ustamasi shu
// foizdan kam bo'lsa — kassada ogohlantirish (sotish to'xtamaydi).
export const LOW_DEFAULT = { on: true, rows: [{ from: 0, to: 100000, percent: 20 }, { from: 100000, to: null, percent: 10 }] };

export function getMarkup(data) {
  const m = data?.meta?.markup;
  const low = m?.low && Array.isArray(m.low.rows) ? { on: m.low.on !== false, rows: m.low.rows } : LOW_DEFAULT;
  if (!m) return { mode: 'manual', rows: [], round: 1000, low };
  return { low, mode: m.mode === 'table' ? 'table' : 'manual', rows: Array.isArray(m.rows) ? m.rows : [], round: ROUND_OPTIONS.includes(m.round) ? m.round : 1000 };
}

// «Narx past» chegarasi, foizda (client/src/lib/markup.js: minMarkupPercent bilan bir xil).
export function minPercent(cfg, cost) {
  if (!cfg.low.on || !(cost > 0)) return null;
  return cfg.low.rows.find((r) => cost >= r.from && (r.to === null || cost < r.to))?.percent ?? null;
}

function cleanRows(input) {
  const list = Array.isArray(input) ? input : [];
  if (list.length > MAX_ROWS) return { error: `Ko'pi bilan ${MAX_ROWS} ta qator bo'lishi mumkin` };
  const rows = [];
  for (const [i, r] of list.entries()) {
    const from = Math.round(Number(r?.from) || 0);
    const to = r?.to === null || r?.to === undefined || r?.to === '' ? null : Math.round(Number(r.to));
    const percent = r?.percent === '' || r?.percent == null ? NaN : Number(r.percent);
    if (from < 0 || (to !== null && !(to > from))) return { error: `${i + 1}-qator: "gacha" narxi "dan" narxidan katta bo'lishi kerak` };
    if (!Number.isFinite(percent) || percent < 0 || percent > 1000) return { error: `${i + 1}-qator: foizni yozing (0 dan 1000 gacha)` };
    rows.push({ from, to, percent: Math.round(percent * 100) / 100 });
  }
  rows.sort((a, b) => a.from - b.from);
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1];
    if (prev.to === null || prev.to > rows[i].from) return { error: `Oraliqlar ustma-ust tushib qoldi: ${rows[i].from} so'mdan boshlanadigan qatorni tekshiring` };
  }
  return { rows };
}

export function cleanMarkup(body, current = null) {
  const mode = body?.mode === 'table' ? 'table' : 'manual';
  const round = ROUND_OPTIONS.includes(Number(body?.round)) ? Number(body.round) : 1000;
  const main = cleanRows(body?.rows);
  if (main.error) return { error: main.error };
  if (mode === 'table' && main.rows.length === 0) return { error: 'Jadvalga kamida bitta qator yozing' };
  // Eski ochiq sahifa (low'siz) saqlasa — hozirgi chegara o'chib ketmasin.
  let low = current?.low || LOW_DEFAULT;
  if (body?.low) {
    const l = cleanRows(body.low.rows);
    if (l.error) return { error: `«Narx past» jadvali. ${l.error}` };
    if (body.low.on !== false && l.rows.length === 0) return { error: "«Narx past» jadvaliga kamida bitta qator yozing yoki uni o'chirib qo'ying" };
    low = { on: body.low.on !== false, rows: l.rows };
  }
  return { value: { mode, rows: main.rows, round, low } };
}

// { price, percent } yoki null (qo'lda rejim, narx yo'q yoki oraliq topilmadi).
export function markupPrice(cfg, cost) {
  const c = Number(cost) || 0;
  if (!cfg || cfg.mode !== 'table' || !(c > 0)) return null;
  const row = cfg.rows.find((r) => c >= r.from && (r.to === null || c < r.to));
  if (!row) return null;
  const raw = c * (1 + row.percent / 100);
  const step = cfg.round || 1;
  return { price: Math.ceil(raw / step - 1e-6) * step, percent: row.percent };
}
