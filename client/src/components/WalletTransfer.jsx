import WalletLogo from './WalletLogo.jsx';
import React, { useState } from 'react';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';
import { som } from '../lib/som.js';
import { transferNet } from '../lib/wallets.js';

// (2026-12-29) QR hisobdagi pulni kartaga o'tkazish. Xizmat haqi o'zi hisoblanadi.
export default function WalletTransfer({ wallet, onClose, onDone }) {
  const [gross, setGross] = useState(String(wallet.amount));
  const [net, setNet] = useState(null); // null — hisoblangani
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const g = Number(gross) || 0;
  const got = net === null ? transferNet(wallet, g) : Number(net) || 0;
  const bad = g > wallet.amount ? `Hisobda ${som(wallet.amount)} so'm bor` : got > g ? "Kartaga o'tkazilgandan ko'p tushmaydi" : '';

  async function submit(e) {
    e.preventDefault();
    if (saving || bad || !(got > 0)) return;
    setSaving(true);
    setError('');
    try {
      await api.walletTransfer(wallet.key, { gross: g, net: got });
      onDone(`✅ ${wallet.name}: kartaga ${som(got)} so'm o'tdi`);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }
  return (
    <div className="modal-overlay">
      <form className="modal" style={{ maxWidth: 520 }} onSubmit={submit}>
        <h3 style={{ marginTop: 0 }}><WalletLogo id={wallet.key} size={30} /> {wallet.name} pulini kartaga o'tkazish</h3>
        <div className="form-row"><label>Qancha o'tkaziladi</label><MoneyInput required value={gross} onFocus={(e) => e.target.select()} onChange={(v) => { setGross(v); setNet(null); }} /></div>
        <div className="form-row"><label>Kartaga tushadigan summa</label><MoneyInput required value={String(got || '')} onFocus={(e) => e.target.select()} onChange={setNet} /></div>
        <div className="wal-sum">
          <div><span>Xizmat haqi{Number(wallet.fee) > 0 ? ` (${wallet.fee}%)` : ''}</span><b>{som(Math.max(0, g - got))}</b></div>
          <div><span>Hisobda qoladi</span><b>{som(Math.max(0, wallet.amount - g))}</b></div>
        </div>
        <p style={{ color: 'var(--text-dim)', margin: '0 0 12px' }}>Bankda boshqacha tushgan bo'lsa, tushgan summani yozing.</p>
        {(bad || error) && <div role="alert" style={{ color: 'var(--red)', fontWeight: 800, marginBottom: 12 }}>❌ {bad || error}</div>}
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={saving} onClick={onClose}>Bekor qilish</button>
          <button className="btn" style={{ flex: 1 }} disabled={saving || !!bad || !(got > 0)}>{saving ? 'Saqlanmoqda...' : "Kartaga o'tkazish"}</button>
        </div>
      </form>
    </div>
  );
}
