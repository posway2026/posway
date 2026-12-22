import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { cacheGet, cachePut } from './offlineCache.js';

// ---------------------------------------------------------------------
// (2026-12-15) FOYDA FOIZI JADVALI (Sozlamalar → 💰 Foyda foizi).
// "O'zim belgilayman" rejimida bu fayl hech narsaga tegmaydi. Jadval
// rejimida tan narx yozilganda sotish narxi o'zi qo'yiladi; qo'lda yozilgan
// narx hech qachon ustidan yozilmaydi. Hisob — server/lib/markup.js bilan bir xil.
// ---------------------------------------------------------------------
// «⚠️ narx past» chegarasi — server/lib/markup.js'dagi LOW_DEFAULT bilan bir xil.
export const LOW_DEFAULT = { on: true, rows: [{ from: 0, to: 100000, percent: 20 }, { from: 100000, to: null, percent: 10 }] };
export const MANUAL = { mode: 'manual', rows: [], round: 1000, low: LOW_DEFAULT };

// Shu tan narx uchun eng kam ustama foizi (null — ogohlantirish yo'q).
export function minMarkupPercent(cfg, cost) {
  const low = cfg?.low || LOW_DEFAULT;
  const c = Number(cost) || 0;
  if (!low.on || !(c > 0)) return null;
  return low.rows.find((r) => c >= r.from && (r.to === null || c < r.to))?.percent ?? null;
}
let cache = null;
let loading = null;
const listeners = new Set();

export function setMarkupCache(cfg) {
  cache = cfg || MANUAL;
  cachePut('markup', cache);
  for (const fn of listeners) fn(cache);
}

// Har oyna ochilganda yangilanadi — egasi jadvalni o'zgartirsa, boshqa
// kompyuterdagi xodim eski foiz bilan narx qo'yib qolmasin.
export function useMarkup() {
  const [cfg, setCfg] = useState(cache || MANUAL);
  useEffect(() => {
    listeners.add(setCfg);
    if (!loading) {
      loading = api.getMarkup().then(setMarkupCache)
        .catch(async () => { if (!cache) setMarkupCache((await cacheGet('markup'))?.value); })
        .finally(() => { loading = null; });
    }
    return () => { listeners.delete(setCfg); };
  }, []);
  return cfg;
}

// { price, percent } yoki null.
export function markupPrice(cfg, cost) {
  const c = Number(cost) || 0;
  if (!cfg || cfg.mode !== 'table' || !(c > 0)) return null;
  const row = cfg.rows.find((r) => c >= r.from && (r.to === null || c < r.to));
  if (!row) return null;
  const step = cfg.round || 1;
  return { price: Math.ceil((c * (1 + row.percent / 100)) / step - 1e-6) * step, percent: row.percent };
}

// Forma o'zgarganda sotish narxini jadvaldan qo'yadi. Maydon nomlari har
// formada boshqacha: cost — tan narx, sale — sotish narxi. `sale_auto` —
// narxni jadval qo'yganini bildiradi (qo'lda yozilsa o'chadi).
export function withMarkup(prev, patch, cfg, { cost, sale }, allowed = true) {
  const next = { ...prev, ...patch };
  if (!cfg || cfg.mode !== 'table' || !allowed) return next;
  if (sale in patch) return { ...next, sale_auto: false };
  if (!(cost in patch) && !('isNew' in patch)) return next;
  if (Number(prev[sale]) > 0 && !prev.sale_auto) return next;
  const m = markupPrice(cfg, next[cost]);
  return { ...next, [sale]: m ? String(m.price) : '', sale_auto: !!m };
}
const LINE = { cost: 'unit_cost', sale: 'new_product_sale_price' };
// Ikki xil rejimda tan narx komplekt bo'yicha yozilsa — jadval 1 dona narxidan hisoblaydi.
export function lineWithMarkup(prev, patch, cfg) {
  const next = { ...prev, ...patch };
  const f = next.by_whole && next.new_product_dual_mode && Number(next.new_product_whole_size) > 0 ? Number(next.new_product_whole_size) : 1;
  const touch = ['new_product_dual_mode', 'new_product_whole_size', 'by_whole'].some((k) => k in patch) && !('new_product_sale_price' in patch);
  const p = touch ? { ...patch, unit_cost: next.unit_cost } : patch;
  if (f === 1 || !('unit_cost' in p)) return withMarkup(prev, p, cfg, LINE, !!next.isNew);
  return { ...withMarkup(prev, { ...p, unit_cost: String(Math.round((Number(p.unit_cost) || 0) / f)) }, cfg, LINE, !!next.isNew), unit_cost: p.unit_cost };
}

// Mavjud mahsulot boshqa tan narxda kelsa — jadvaldagi yangi narx (narx va
// etiketka oynasida oldindan qo'yiladi). Tan narx o'zgarmagan bo'lsa tegmaydi.
export function newPriceForExisting(cfg, product, unitCost) {
  if (!product || product.dual_mode) return null;
  const old = Number(product.costPrice ?? product.purchase_price ?? 0) || 0;
  if (Math.abs(old - (Number(unitCost) || 0)) < 1) return null;
  const m = markupPrice(cfg, unitCost);
  return m && m.price !== Math.round(Number(product.sale_price) || 0) ? m.price : null;
}
