import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { confirmDebt } from '../lib/limits.js';
import { findPeople } from '../lib/personSearch.js';
import { som } from '../lib/som.js';
import { cardParts, savedLooks, useWallets, walletStyle } from '../lib/wallets.js';
import MoneyInput from './MoneyInput.jsx';
import WalletLogo from './WalletLogo.jsx';

// (2026-12-30) Chekning to'lov turini o'zgartirish: adashib «Naqd» bosilgan, aslida
// karta yoki qarz. Chek summasi o'zgarmaydi, faqat pul qayerda turgani. Server: lib/salePayment.js.
const n = (v) => Math.max(0, Math.round(Number(v) || 0));

export default function SalePayModal({ sale, onClose, onDone }) {
  const wallets = useWallets();
  const looks = savedLooks();
  const total = n(sale.total_amount);
  const parts = Object.fromEntries(cardParts(sale).map((p) => [p.key, p.amount]));
  const names = [['naqd', 'Naqd'], ['karta', 'Karta'], ...wallets.map((w) => [w.key, w.name]), ...cardParts(sale).filter((p) => p.key !== 'karta' && !wallets.some((w) => w.key === p.key)).map((p) => [p.key, p.name])];
  const old = { naqd: n(sale.paid_naqd), ...parts };
  const [mode, setMode] = useState(''); // 'naqd' | 'karta' | hisob kaliti | 'qarz' | 'aralash'
  const [mix, setMix] = useState(() => Object.fromEntries(names.map(([k]) => [k, old[k] ? String(old[k]) : ''])));
  const [customers, setCustomers] = useState(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(null);
  const [due, setDue] = useState(sale.due_date || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const now = mode === 'aralash' ? Object.fromEntries(names.map(([k]) => [k, n(mix[k])])) : mode && mode !== 'qarz' ? { [mode]: total } : {};
  const paid = Object.values(now).reduce((a, v) => a + v, 0);
  const debt = mode ? total - paid : 0;
  const customer = customers?.find((c) => c.id === sale.customer_id) || picked;
  useEffect(() => { api.listCustomers().then((l) => setCustomers(l.filter((c) => !c.is_deleted))).catch((e) => setError(e.message)); }, []);
  const found = useMemo(() => findPeople(customers || [], q).slice(0, 30), [customers, q]);

  const diff = [...names.map(([k, name]) => [name, n(now[k]) - n(old[k])]), ['Mijoz qarzi', debt - n(sale.debt_amount)]].filter(([, v]) => v);
  const ready = mode && debt >= 0 && diff.length > 0 && (debt === 0 || customer);

  async function save(confirm = false) {
    const more = debt - n(sale.debt_amount);
    if (!confirm && more > 0 && !confirmDebt(customer, more)) return;
    setBusy(true); setError('');
    const { naqd = 0, karta = 0, ...qr } = now;
    try {
      await api.changeSalePayment(sale.id, { paid_naqd: naqd, paid_karta: karta + Object.values(qr).reduce((a, v) => a + v, 0), paid_qr: qr, customer_id: customer?.id, due_date: debt > 0 ? due || null : null, confirm });
      onDone();
    } catch (e) {
      setBusy(false);
      if (e.data?.need_confirm) { if (window.confirm(`⚠️ ${e.message}\n\nDavom etilsinmi?`)) await save(true); return; }
      setError(e.message);
    }
  }
  const days = (d) => new Date(Date.now() + (d * 24 + 5) * 3600000).toISOString().slice(0, 10);

  return (
    <div className="modal-overlay" style={{ zIndex: 1200 }} onClick={(e) => { e.stopPropagation(); if (!busy) onClose(); }}>
      <div className="modal sale-move sale-pay" role="dialog" aria-label="To'lov turini o'zgartirish" onClick={(e) => e.stopPropagation()}>
        <h3>💱 Chek #{sale.id}: aslida qanday to'landi?</h3>
        <p className="sm-sub">Jami <b>{som(total)}</b>{sale.customer_name ? <> · <b>{sale.customer_name}</b></> : ''}</p>
        <div className="sp-types" role="group" aria-label="To'lov turi">
          {names.map(([k, name]) => (
            <button key={k} type="button" className="btn" aria-pressed={mode === k} style={walletStyle({ key: k, color: looks[k]?.color, ...wallets.find((w) => w.key === k) })} onClick={() => setMode(k)}>
              <i><WalletLogo id={k} size={44} /></i><span>{name}</span>
            </button>
          ))}
          <button type="button" className="btn" aria-pressed={mode === 'qarz'} style={{ background: '#b91c1c', borderColor: '#b91c1c' }} onClick={() => setMode('qarz')}><i>📒</i><span>Qarzga</span></button>
          <button type="button" className="btn secondary" aria-pressed={mode === 'aralash'} onClick={() => setMode('aralash')}><i>🔀</i><span>Aralash</span></button>
        </div>
        {mode === 'aralash' && (
          <div className="sp-mix">
            {names.map(([k, name]) => <label key={k}><span><WalletLogo id={k} size={24} /> {name}</span><MoneyInput value={mix[k] || ''} placeholder="0" onFocus={(e) => e.target.select()} onChange={(v) => setMix({ ...mix, [k]: v })} /></label>)}
            {debt < 0 && <p className="sp-err">Chek summasidan oshdi: {som(-debt)}</p>}
          </div>
        )}
        {debt > 0 && (
          <div className="sp-debt">
            <b>📒 Qarzga qoladi: {som(debt)}</b>
            {customer ? <p>Kimga: <b>{customer.full_name}</b>{!sale.customer_id && <button type="button" className="btn secondary" onClick={() => setPicked(null)}>Almashtirish</button>}</p> : (
              <>
                <input autoFocus placeholder="🔍 Kimning qarzi? Ismi yoki telefoni" value={q} onChange={(e) => setQ(e.target.value)} />
                <div className="sm-list sp-list">
                  {found.map((c) => <button key={c.id} type="button" onClick={() => setPicked(c)}><b>{c.full_name}</b><span>{c.phone}</span></button>)}
                  {customers !== null && found.length === 0 && <p>Bunday mijoz yo'q. Avval «Mijozlar» bo'limida qo'shing.</p>}
                </div>
              </>
            )}
            <div className="sp-due">To'lash muddati (ixtiyoriy)<span>{[[1, 'Ertaga'], [3, '3 kun'], [7, '7 kun']].map(([d, t]) => <button key={d} type="button" className={`btn ${due === days(d) ? '' : 'secondary'}`} onClick={() => setDue(days(d))}>{t}</button>)}<input type="date" value={due} aria-label="To'lash muddati" onChange={(e) => setDue(e.target.value)} /></span></div>
          </div>
        )}
        {ready && <div className="sp-diff"><b>Hisobda shunday o'zgaradi:</b>{diff.map(([name, v]) => <div key={name}><span>{name}</span><b>{v > 0 ? '+' : '−'}{som(Math.abs(v))}</b></div>)}</div>}
        {mode && diff.length === 0 && <p className="sm-note">Chek hozir ham shunday yozilgan.</p>}
        {n(sale.debt_amount) > 0 && <p className="sm-note">Mijoz qarzini endi to'layotgan bo'lsa, bu yerdan emas, «Mijozlar»dan qabul qiling.</p>}
        {error && <p className="sp-err" role="alert">❌ {error}</p>}
        <div className="sm-foot">
          <button type="button" className="btn secondary" disabled={busy} onClick={onClose}>Yopish</button>
          <button type="button" className="btn" disabled={busy || !ready} onClick={() => save()}>{busy ? 'Saqlanmoqda...' : '💾 Saqlash'}</button>
        </div>
      </div>
    </div>
  );
}
