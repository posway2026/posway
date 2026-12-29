import React, { useState } from 'react';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';

// (2026-12-29) Xodimning bir oylik limiti (oylik + avans). Faqat egasi o'zgartiradi.
export default function StaffLimits({ people, limits, onClose, onSaved }) {
  const low = (s) => s.trim().toLowerCase();
  const names = [...people, ...limits.map((l) => l.name).filter((n) => !people.some((p) => low(p) === low(n)))];
  const [val, setVal] = useState(() => Object.fromEntries(names.map((n) => [n, String(limits.find((l) => low(l.name) === low(n))?.amount || '')])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try { onSaved(await api.saveStaffLimits(names.map((name) => ({ name, amount: Number(val[name]) || 0 })))); } catch (err) { setError(err.message); setSaving(false); }
  }
  return (
    <div className="modal-overlay">
      <form className="modal" style={{ maxWidth: 520 }} onSubmit={save}>
        <h3 style={{ marginTop: 0 }}>👨‍💼 Oylik va avans limiti</h3>
        <p style={{ marginTop: 0, color: 'var(--text-dim)' }}>Har xodim bir oyda jami qancha olishi mumkin. Oshsa ham yozish mumkin, Posway faqat ogohlantiradi. Bo'sh qolsa, limitsiz.</p>
        {names.map((n) => <div className="form-row" key={n}><label>{n}</label><MoneyInput value={val[n]} onFocus={(e) => e.target.select()} onChange={(v) => setVal({ ...val, [n]: v })} placeholder="limitsiz" /></div>)}
        {error && <div role="alert" style={{ color: 'var(--red)', fontWeight: 800, marginBottom: 12 }}>❌ {error}</div>}
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={saving} onClick={onClose}>Bekor qilish</button>
          <button className="btn" style={{ flex: 1 }} disabled={saving}>{saving ? 'Saqlanmoqda...' : '💾 Saqlash'}</button>
        </div>
      </form>
    </div>
  );
}
