import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';
import { som } from '../lib/som.js';

// (2026-12-22) Ta'minotchiga mol qaytarish: mol tanlanadi → qarzdan ayriladi;
// puli to'langan qismi bo'lsa, pul qaytdimi yoki keyingi yukdan ushlab qolinadimi so'raladi.
const idOf = (r) => `${r.source}-${r.source_id || r.product_id}-${r.location_id || 0}`;
const norm = (s) => String(s || '').toLowerCase().replace(/[ʻʼ'`‘’]/g, "'");
const num = (v) => Number(String(v ?? '').replace(',', '.')) || 0;

export default function SupplierReturnModal({ supplier, balance, onClose, onSaved }) {
  const [rows, setRows] = useState(null);
  const [text, setText] = useState('');
  const [picked, setPicked] = useState([]);
  const [how, setHow] = useState('');
  const [cash, setCash] = useState({ naqd: '', karta: '' });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.supplierReturnable(supplier).then(setRows).catch((e) => { alert(e.message); onClose(); }); }, [supplier]);

  const shown = useMemo(() => {
    const t = norm(text).trim();
    const words = t.split(/\s+/).filter(Boolean);
    const chosen = new Set(picked.map((p) => p.id));
    return (rows || []).filter((r) => !chosen.has(idOf(r)) && (words.length ? r.codes.includes(t) || words.every((w) => norm(`${r.name} ${r.brand}`).includes(w)) : r.from_supplier)).slice(0, 40);
  }, [rows, text, picked]);

  const total = picked.reduce((s, p) => s + Math.round(num(p.quantity) * num(p.unit_cost)), 0);
  const debt = Math.max(0, Math.round(Number(balance) || 0));
  const fromDebt = Math.min(total, debt);
  const over = total - fromDebt;
  const naqd = over && how === 'pul' ? num(cash.naqd) : 0;
  const karta = over && how === 'pul' ? num(cash.karta) : 0;
  const keep = over - naqd - karta;
  const add = (r) => { setPicked((l) => [...l, { id: idOf(r), row: r, quantity: '1', unit_cost: String(r.unit_cost || '') }]); setText(''); };
  const upd = (id, patch) => setPicked((l) => l.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  async function save(e) {
    e.preventDefault();
    if (!picked.length) return alert('Qaytariladigan molni tanlang');
    for (const p of picked) {
      if (!(num(p.quantity) > 0)) return alert(`"${p.row.name}": sonini yozing`);
      if (num(p.quantity) > p.row.available + 1e-6) return alert(`"${p.row.name}": faqat ${p.row.available} ta bor`);
      if (!(num(p.unit_cost) > 0)) return alert(`"${p.row.name}": narxini yozing`);
    }
    if (over > 0 && !how) return alert('Pul qaytdimi yoki keyingi yukdan ushlab qolinadimi, tanlang');
    if (how === 'pul' && over > 0 && (naqd + karta <= 0 || keep < 0)) return alert(`Qaytgan pul 1 dan ${som(over)} so'mgacha bo'lishi kerak`);
    setBusy(true);
    try {
      await api.createSupplierReturn(supplier, {
        items: picked.map((p) => ({ source: p.row.source, source_id: p.row.source_id, product_id: p.row.product_id, location_id: p.row.location_id, quantity: num(p.quantity), unit_cost: num(p.unit_cost) })),
        refund: { naqd, karta, keep: keep > 0 || over === 0 }, note,
      });
      onSaved();
    } catch (err) { alert(err.message); }
    setBusy(false);
    return undefined;
  }

  return (
    <div className="modal-overlay">
      <form className="modal modal--wide sret" onSubmit={save}>
        <h3 style={{ marginTop: 0 }}>↩️ {supplier}ga mol qaytarish</h3>
        {picked.map((p) => (
          <div key={p.id} className="sret-row">
            <div className="sret-name"><b>{p.row.name}</b><small>{where(p.row)}</small></div>
            <label>Soni<input inputMode="decimal" value={p.quantity} onFocus={(e) => e.target.select()} onChange={(e) => upd(p.id, { quantity: e.target.value.replace(',', '.') })} /></label>
            <label>1 ta narxi<MoneyInput value={p.unit_cost} onFocus={(e) => e.target.select()} onChange={(v) => upd(p.id, { unit_cost: v })} /></label>
            <b className="sret-sum">{som(num(p.quantity) * num(p.unit_cost))}</b>
            <button type="button" className="btn secondary" title="Olib tashlash" onClick={() => setPicked((l) => l.filter((x) => x.id !== p.id))}>✕</button>
          </div>
        ))}
        <input autoFocus value={text} placeholder="🔍 Mol nomi yoki skaner" style={{ width: '100%' }} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const hit = shown.find((r) => r.codes.includes(text.trim())) || (shown.length === 1 ? shown[0] : null); if (hit) add(hit); }} />
        <div className="sret-list">
          {!rows && <div className="sret-empty">Yuklanmoqda...</div>}
          {rows && !shown.length && <div className="sret-empty">{text ? 'Topilmadi' : "Shu ta'minotchidan olingan mol qoldiqda yo'q. Boshqa mol bo'lsa, nomini yozing"}</div>}
          {shown.map((r) => (
            <button type="button" key={idOf(r)} onClick={() => add(r)}>
              <span>{r.name}{r.brand ? ` (${r.brand})` : ''}<small>{where(r)}</small></span><b>{som(r.unit_cost)}</b>
            </button>
          ))}
        </div>
        {total > 0 && (
          <div className="card" style={{ background: 'var(--panel-light)', padding: 12, margin: '12px 0', fontSize: 16 }}>
            <div className="sret-line"><span>Qaytariladigan mol</span><b>{som(total)}</b></div>
            {fromDebt > 0 && <div className="sret-line"><span>Qarzimizdan ayriladi ({som(debt)} dan)</span><b>−{som(fromDebt)}</b></div>}
            {over > 0 && (
              <>
                <div className="sret-line"><span>{fromDebt > 0 ? "Qarzdan ortgani" : "Bu mol puli to'langan"}</span><b>{som(over)}</b></div>
                <div style={{ fontWeight: 700, margin: '10px 0 6px' }}>{som(over)} so'm nima bo'ladi?</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className={`btn ${how === 'pul' ? '' : 'secondary'}`} onClick={() => { setHow('pul'); setCash({ naqd: String(over), karta: '' }); }}>💵 Pul qaytarib berdi</button>
                  <button type="button" className={`btn ${how === 'keyin' ? '' : 'secondary'}`} onClick={() => setHow('keyin')}>📦 Keyingi yukdan ushlab qolinadi</button>
                </div>
                {how === 'pul' && (
                  <div className="combo-two" style={{ marginTop: 10 }}>
                    <div className="form-row"><label>Naqd</label><MoneyInput value={cash.naqd} onFocus={(e) => e.target.select()} onChange={(v) => setCash({ ...cash, naqd: v })} /></div>
                    <div className="form-row"><label>Karta</label><MoneyInput value={cash.karta} onFocus={(e) => e.target.select()} onChange={(v) => setCash({ ...cash, karta: v })} /></div>
                  </div>
                )}
                {how === 'pul' && keep > 0 && naqd + karta > 0 && <div>Qolgan {som(keep)} so'm keyingi yukdan ushlab qolinadi.</div>}
              </>
            )}
          </div>
        )}
        <div className="form-row"><label>Izoh (ixtiyoriy)</label><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="masalan: singan, to'g'ri kelmadi" /></div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Ortga</button>
          <button className="btn" style={{ flex: 1 }} disabled={busy || !picked.length}>↩️ Qaytarish</button>
        </div>
      </form>
    </div>
  );
}

function where(r) {
  const have = Math.round(r.available * 1000) / 1000;
  return r.source === 'stock' ? `${r.location_name}: ${have} ${r.unit} bor` : `🗑️ yaroqsiz deb chiqarilgan: ${have} ${r.unit}`;
}
