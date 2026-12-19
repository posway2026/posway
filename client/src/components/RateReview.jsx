import React, { useState } from 'react';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';

// ---------------------------------------------------------------------
// Kurs o'zgargach narxi qayta ko'rilishi kerak bo'lgan mahsulotlar jadvali.
// (2026-12-18) Mahsulotlar sahifasidagi oynada ham, Sozlamalar → Dollar
// kursida ham aynan shu jadval ishlatiladi.
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}
const som = (n) => Number(n || 0).toLocaleString('uz-UZ');

export default function RateReview({ products, onChanged, onLabel }) {
  const [prices, setPrices] = useState({});
  const [busy, setBusy] = useState(null);

  async function done(p) {
    setBusy(p.id);
    try {
      const raw = prices[p.id];
      await api.markPriceReviewed(p.id, raw !== undefined && raw !== '' ? { sale_price: Number(raw) } : {});
      await onChanged();
    } catch (e) {
      alert(e.message || 'Xatolik yuz berdi');
    }
    setBusy(null);
  }

  return (
    <>
      <div style={{ fontSize: 15, color: 'var(--text-dim)', marginBottom: 10 }}>
        Dollarda olingan mahsulotlarning so'mdagi tannarxi yangi kurs bo'yicha qayta hisoblandi. Kerak bo'lsa sotish narxini o'zgartiring,
        yangi narx yorlig'ini chiqaring va "Ko'rib chiqildi"ni bosing. O'tgan sotuvlarning foydasi o'zgarmaydi.
      </div>
      <table className="stack-table xl-table xl-flat">
        <thead><tr><th>Mahsulot</th><th>Tannarx ($)</th><th>Tannarx (so'm): eski → yangi</th><th>Sotish narxi</th><th>Foyda</th><th></th></tr></thead>
        <tbody>
          {products.map((p) => {
            const draft = prices[p.id] ?? String(p.sale_price ?? '');
            const margin = Number(draft || 0) - Number(p.costPrice || 0);
            return (
              <tr key={p.id}>
                <td className="stack-title"><b>{p.name}</b><div style={{ fontSize: 12, color: 'var(--text-dim)' }}>qoldiq: {p.quantity} {p.unit || 'dona'}</div></td>
                <td data-label="Tannarx ($)">${p.cost_usd}</td>
                <td data-label="Tannarx (so'm)">
                  <div>
                    {money(p.price_review.old_cost)} → <b>{money(p.price_review.new_cost)}</b>
                    <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>kurs: {som(p.price_review.old_rate)} → {som(p.price_review.new_rate)}</div>
                  </div>
                </td>
                <td data-label="Sotish narxi" style={{ minWidth: 150 }}>
                  <MoneyInput value={draft} onFocus={(e) => e.target.select()} onChange={(v) => setPrices((m) => ({ ...m, [p.id]: v }))} />
                </td>
                <td data-label="Foyda" style={{ color: margin < 0 ? 'var(--red)' : 'var(--green)', fontWeight: 700 }}>{money(margin)}</td>
                <td className="actions-cell" style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="btn secondary" onClick={() => onLabel({ ...p, sale_price: Number(draft) || p.sale_price })} title="Yangi narx yorlig'i">🏷️</button>
                    <button type="button" className="btn" disabled={busy === p.id} onClick={() => done(p)}>✅ Ko'rib chiqildi</button>
                  </div>
                </td>
              </tr>
            );
          })}
          {products.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--green)' }}>✅ Hammasi ko'rib chiqildi</td></tr>}
        </tbody>
      </table>
    </>
  );
}
