import React from 'react';

// (2026-12-07) Kafolat (kun) — yuk kirimida va mahsulot formasida.
// Mahsulotga bir marta belgilanadi va eslab qolinadi: keyingi kirimlarda
// va sotuvda shu qiymat avtomatik qo'yiladi (sotuvda o'zgartirish mumkin).
// Belgilanmagan mahsulotlar uchun standart — 1 kun.
//
// value === '' — "o'zgartirilmadi": fallback (mahsulotning hozirgi
// kafolati yoki yangi mahsulot uchun 1) ko'rsatiladi.
const QUICK = [0, 1, 7, 15, 30, 90];

export default function WarrantyInput({ value, fallback = 1, onChange, label = '🛡️ Kafolat (kun)' }) {
  const shown = value === '' || value === undefined || value === null ? fallback : value;
  return (
    <div className="form-row">
      <label>{label}</label>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="number"
          min="0"
          inputMode="numeric"
          style={{ width: 90 }}
          value={shown}
          onFocus={(e) => e.target.select()}
          onChange={(e) => onChange(e.target.value === '' ? '0' : String(Math.max(0, Math.round(Number(e.target.value) || 0))))}
        />
        {QUICK.map((d) => (
          <button
            key={d}
            type="button"
            className={`btn ${Number(shown) === d ? '' : 'secondary'}`}
            style={{ padding: '6px 10px', fontSize: 13 }}
            onClick={() => onChange(String(d))}
          >
            {d === 0 ? "Yo'q" : `${d} kun`}
          </button>
        ))}
      </div>
    </div>
  );
}

// Serverga yuborish: '' bo'lsa — yubormaymiz (server mahsulotdagini saqlaydi).
export function warrantyPayload(value) {
  return value === '' || value === undefined || value === null ? undefined : Math.max(0, Math.round(Number(value) || 0));
}

export function productWarranty(p) {
  const w = p && p.warranty_days;
  return w === undefined || w === null || w === '' ? 1 : Math.max(0, Math.round(Number(w) || 0));
}
