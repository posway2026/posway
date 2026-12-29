import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { saveWallets, walletIcon } from '../lib/wallets.js';

// (2026-12-29) Kassadagi QR to'lov turlari: nomi, foizi, ochiq yoki yopiq.
export default function WalletSettings() {
  const [list, setList] = useState(null);
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { api.getWallets().then(setList).catch((e) => setMsg('❌ ' + e.message)); }, []);
  const set = (i, patch) => { setMsg(''); setList((l) => l.map((w, j) => (j === i ? { ...w, ...patch } : w))); };
  async function save() {
    setSaving(true);
    try {
      const saved = await api.saveWallets(list);
      setList(saved);
      saveWallets(saved);
      setMsg('✅ Saqlandi');
    } catch (e) { setMsg('❌ ' + e.message); }
    setSaving(false);
  }
  if (!list) return <div className="card">{msg || 'Yuklanmoqda...'}</div>;
  return (
    <div className="card" style={{ maxWidth: 760 }}>
      <p style={{ marginTop: 0 }}>Naqd va karta doim bor. Bu yerdagilar kassada alohida tugma bo'lib chiqadi va har birining puli alohida hisoblanadi.</p>
      {list.map((w, i) => (
        <div key={w.key || `yangi${i}`} className="wal-row">
          <div className="form-row"><label>{walletIcon(w.key)} Nomi</label><input maxLength={24} value={w.name} onChange={(e) => set(i, { name: e.target.value })} /></div>
          <div className="form-row"><label>Soliq, %</label><input inputMode="decimal" value={String(w.tax)} onFocus={(e) => e.target.select()} onChange={(e) => set(i, { tax: e.target.value })} /></div>
          <div className="form-row"><label>Kartaga o'tkazish haqi, %</label><input inputMode="decimal" value={String(w.fee)} onFocus={(e) => e.target.select()} onChange={(e) => set(i, { fee: e.target.value })} /></div>
          <label className="ws-check"><input type="checkbox" checked={w.on} onChange={(e) => set(i, { on: e.target.checked })} /> Kassada ko'rinsin</label>
          <label className="ws-check"><input type="checkbox" checked={w.only_card} onChange={(e) => set(i, { only_card: e.target.checked })} /> Puli faqat kartaga o'tsin (xarajatga ishlatilmaydi)</label>
          {!w.key && <button type="button" className="btn danger" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>O'chirish</button>}
        </div>
      ))}
      <p style={{ color: 'var(--text-dim)' }}>Soliq to'lov tushganda o'zi ayriladi va xarajatga yoziladi. Foiz o'zgarsa, oldingi savdolarga tegmaydi.</p>
      {msg && <div role="status" style={{ fontWeight: 800, marginBottom: 12, color: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</div>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {list.length < 6 && <button type="button" className="btn secondary" onClick={() => setList((l) => [...l, { name: '', on: true, tax: 0, fee: 0, only_card: false }])}>+ Yangi to'lov turi</button>}
        <button type="button" className="btn" disabled={saving} onClick={save}>{saving ? 'Saqlanmoqda...' : '💾 Saqlash'}</button>
      </div>
    </div>
  );
}
