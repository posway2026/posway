import React from 'react';

// (2026-12-25) Mahsulot qo'shish — BITTA tugma, uchta usul. Natijasi bir xil:
// qoldiq, tannarx, to'lov va ta'minotchi ro'yxatiga bir xil yoziladi.
export const KIRIM_WAYS = [
  ['royxat', "📋 Ro'yxat", "ko'p mahsulot birdan"],
  ['bitta', '📝 Bittalab', "to'liq ma'lumoti bilan"],
  ['excel', '📊 Excel', 'tayyor fayldan'],
];
const KEY = 'posway.kirimUsul';
export function lastKirimWay(allowed) {
  let v = '';
  try { v = localStorage.getItem(KEY) || ''; } catch { /* xotira yopiq */ }
  return allowed.includes(v) && v !== 'excel' ? v : allowed[0];
}

export default function KirimTabs({ value, allowed, onChange }) {
  if (allowed.length < 2) return null;
  return (
    <div className="kirim-tabs span-all" role="tablist">
      {KIRIM_WAYS.filter(([k]) => allowed.includes(k)).map(([k, name, hint]) => (
        <button key={k} type="button" role="tab" tabIndex={-1} aria-selected={k === value} className={`btn ${k === value ? '' : 'secondary'}`}
          onClick={() => { if (k === value) return; try { localStorage.setItem(KEY, k); } catch { /* xotira yopiq */ } onChange(k); }}>
          <span>{name}</span><small>{hint}</small>
        </button>
      ))}
    </div>
  );
}
