import React from 'react';
import MoneyInput from './MoneyInput.jsx';

// ---------------------------------------------------------------------
// TANNARX MAYDONI — so'mda yoki dollarda.
//
// Dollar tanlansa: foydalanuvchi $ summani yozadi, so'mdagi qiymat joriy
// kursdan hisoblanib ko'rsatiladi (server ham aynan shu kurs bilan qayta
// hisoblaydi). Kurs kiritilmagan bo'lsa — ogohlantirish chiqadi.
// onChange({ currency: 'UZS' | 'USD', value: so'mdagi qiymat, usd })
// ---------------------------------------------------------------------
export default function CostInput({ label, currency = 'UZS', value, usd, rate, onChange, required }) {
  const isUsd = currency === 'USD';
  const rateOk = Number(rate) > 0;

  function setCurrency(next) {
    if (next === currency) return;
    if (next === 'USD') onChange({ currency: 'USD', usd: '', value: '' });
    else onChange({ currency: 'UZS', usd: '', value: '' });
  }

  function onUsd(raw) {
    const clean = String(raw).replace(',', '.').replace(/[^0-9.]/g, '');
    const n = Number(clean);
    onChange({ currency: 'USD', usd: clean, value: rateOk && n > 0 ? String(Math.round(n * Number(rate))) : '' });
  }

  return (
    <div className="form-row">
      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span>{label}</span>
        <span style={{ display: 'inline-flex', gap: 4 }}>
          <button type="button" tabIndex={-1} className={`btn ${!isUsd ? '' : 'secondary'}`} style={{ minHeight: 0, padding: '2px 10px', fontSize: 13 }} onClick={() => setCurrency('UZS')}>so'm</button>
          <button type="button" tabIndex={-1} className={`btn ${isUsd ? '' : 'secondary'}`} style={{ minHeight: 0, padding: '2px 10px', fontSize: 13 }} onClick={() => setCurrency('USD')}>$</button>
        </span>
      </label>
      {isUsd ? (
        <>
          <input
            required={required}
            type="text"
            inputMode="decimal"
            placeholder="masalan: 25"
            value={usd ?? ''}
            onFocus={(e) => e.target.select()}
            onChange={(e) => onUsd(e.target.value)}
          />
          <div style={{ fontSize: 12, marginTop: 4, color: rateOk ? 'var(--text-dim)' : 'var(--red)' }}>
            {rateOk
              ? `≈ ${Math.round((Number(usd) || 0) * Number(rate)).toLocaleString('uz-UZ')} so'm (1$ = ${Number(rate).toLocaleString('uz-UZ')})`
              : "Avval dollar kursini kiriting: Sozlamalar → Dollar kursi"}
          </div>
        </>
      ) : (
        <MoneyInput required={required} value={value} onFocus={(e) => e.target.select()} onChange={(v) => onChange({ currency: 'UZS', value: v, usd: '' })} />
      )}
    </div>
  );
}
