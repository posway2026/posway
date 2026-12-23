import React from 'react';
import { som } from '../lib/som.js';

// ---------------------------------------------------------------------
// (2026-12-10) KIRIMDA MAVJUD MAHSULOTNING HOZIRGI TAN NARXI.
//
// Mavjud mahsulotga kirim qilinayotganda tan narx katagi tagida hozirgi
// tan narx, sotish narxi va qoldiq ko'rinadi. "Eski narxni qo'yish" — bir
// bosishda eski narx yoziladi. (2026-12-23) Yangi narx boshqacha bo'lsa — alohida
// partiya bo'ladi: eskisi o'z tannarxida qoladi va birinchi sotiladi. 2 barobardan ko'p farq — qizil.
// Ta'minotchilar va Mahsulotlar → "Yuk kirim qilish" — ikkalasida bir xil.
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

export function productCost(p) {
  return Math.round(Number(p?.costPrice ?? p?.purchase_price ?? 0) || 0);
}

export function costRatio(oldCost, newCost) {
  if (!(oldCost > 0) || !(newCost > 0)) return 1;
  return newCost > oldCost ? newCost / oldCost : oldCost / newCost;
}

// Saqlashdan oldin: tan narxi 2 barobardan ko'p farq qilgan satrlar uchun so'rov.
// true — davom etish mumkin.
export function confirmBigCostChanges(lines, products) {
  const big = (lines || [])
    .filter((l) => !l.isNew && l.product_id)
    .map((l) => ({ l, p: (products || []).find((x) => String(x.id) === String(l.product_id)) }))
    .filter(({ l, p }) => p && costRatio(productCost(p), Number(l.unit_cost) || 0) >= 2);
  if (big.length === 0) return true;
  const msg = big.map(({ l, p }) => `• ${p.name}: eski ${money(productCost(p))} → yangi ${money(l.unit_cost)}`).join('\n');
  return confirm(`Diqqat! Tan narx eskisidan 2 barobardan ko'p farq qiladi:\n${msg}\n\nNol ortiqcha/kam yozilmaganmi? To'g'ri bo'lsa — OK.`);
}

export default function KirimCostHint({ product, unitCost, onUseOld, compact = false, factor = 1 }) {
  if (!product) return null;
  const oldCost = productCost(product);
  const newCost = Math.round(Number(unitCost) || 0);
  const changed = newCost > 0 && oldCost > 0 && newCost !== oldCost;
  const ratio = costRatio(oldCost, newCost);
  const isUsd = product.cost_currency === 'USD' && Number(product.cost_usd) > 0;
  const useOld = () => onUseOld(isUsd
    ? { cost_currency: 'USD', cost_usd: String(Math.round(product.cost_usd * factor * 100) / 100), unit_cost: String(oldCost * factor) }
    : { cost_currency: 'UZS', cost_usd: '', unit_cost: String(oldCost * factor) });
  // (2026-12-21) Yuk kirim jadvalida — bitta qisqa qator.
  if (compact) {
    return (
      <div className={`kl-note kl-cost-note ${changed ? (ratio >= 2 ? 'is-bad' : 'is-changed') : ''}`}>
        {changed ? (
          <span>
            {ratio >= 2 && <b>⚠️ {ratio.toFixed(1)} barobar farq, nolini tekshiring. </b>}
            Tan narx{product.dual_mode ? ` (1 ${product.unit || 'dona'})` : ''}: {som(oldCost)} → <b>{som(newCost)}</b> {Number(product.quantity) > 0 ? ` (eski ${Math.round(product.quantity * 1000) / 1000} ${product.unit || 'dona'} o'z tannarxida qoladi va birinchi sotiladi)` : ''}
          </span>
        ) : <span>Hozir{product.dual_mode ? ` (1 ${product.unit || 'dona'})` : ''}: tan narx <b>{oldCost > 0 ? som(oldCost) : '—'}</b>{isUsd ? ` ($${product.cost_usd})` : ''} · sotish <b>{som(product.sale_price)}</b></span>}
        {oldCost > 0 && newCost !== oldCost && <button type="button" className="btn secondary" onClick={useOld}>⤵ Eski narx</button>}
        {changed && !product.dual_mode && <button type="button" className="btn secondary" onClick={() => onUseOld({ ai_sale_price: String(Math.round(Number(product.sale_price) || 0)) })}>🏷 Sotish narxi {som(product.sale_price)}: o'zgartirish</button>}
      </div>
    );
  }
  return (
    <div className="card" style={{ background: 'var(--panel-light)', padding: '10px 12px', margin: '6px 0 10px' }}>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 15 }}>
        <span>Hozirgi tan narx: <b>{oldCost > 0 ? money(oldCost) : '—'}</b>{isUsd ? ` ($${product.cost_usd})` : ''}</span>
        <span>Sotish narxi: <b>{money(product.sale_price)}</b></span>
        <span>Qoldiq: <b>{Math.round((Number(product.quantity) || 0) * 1000) / 1000} {product.unit || 'dona'}</b></span>
        {oldCost > 0 && newCost !== oldCost && (
          <button
            type="button"
            className="btn secondary"
            style={{ padding: '4px 10px', minHeight: 0 }}
            onClick={() => onUseOld(isUsd
              ? { cost_currency: 'USD', cost_usd: String(Math.round(product.cost_usd * factor * 100) / 100), unit_cost: String(oldCost * factor) }
              : { cost_currency: 'UZS', cost_usd: '', unit_cost: String(oldCost * factor) })}
          >⤵ Eski narxni qo'yish</button>
        )}
      </div>
      {changed && (
        <div style={{ marginTop: 6, fontSize: 14, fontWeight: 700, color: ratio >= 2 ? 'var(--red)' : '#c2410c' }}>
          {ratio >= 2 ? `⚠️ Eski narxdan ${ratio.toFixed(1)} barobar farq — nol to'g'ri yozilganini tekshiring. ` : ''}
          Yangi tan narx ({money(newCost)}) faqat yangi kelganiga yoziladi. Eskisi o'z tannarxida qoladi va birinchi sotiladi.
        </div>
      )}
    </div>
  );
}
