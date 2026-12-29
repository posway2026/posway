import WalletLogo from './WalletLogo.jsx';
import React from 'react';

// (2026-12-24) To'lov turi — ochiladigan ro'yxat emas, hammasi ko'rinib turgan katta tugmalar.
export const PAY_WAYS = [
  ['naqd', '💵', 'Naqd', 'kassadan ayiriladi'],
  ['karta', '💳', 'Karta', 'kartadan ayiriladi'],
  ['nasiya', '📒', 'Nasiya', "ta'minotchiga qarz"],
  ['boshlangich', '📦', 'Oldindan bor edi', "to'lovsiz, kassaga tegmaydi"],
];

export default function PayPicker({ value, onChange, label = "Qanday to'landi? *", className = '', only, wallets = [], hints = true }) {
  return (
    <div className={`form-row c-pay ${className}`}>
      <label>{label}</label>
      <div className="pay-pick">
        {[...PAY_WAYS.filter(([k]) => !only || only.includes(k)), ...wallets.map((w) => [w.key, <WalletLogo id={w.key} />, w.name, ''])].map(([k, icon, name, hint]) => (
          <button key={k} type="button" aria-pressed={value === k} className={`btn ${value === k ? '' : 'secondary'}`} onClick={() => onChange(k)}>
            <span>{k === 'naqd' || k === 'karta' ? <WalletLogo id={k} /> : icon} {name}</span>{hints && <small>{hint}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}
