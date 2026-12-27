import { hasCode } from '../lib/scanSearch.js';
import ScanButton from './ScanCam.jsx';
import React, { useEffect, useMemo, useState } from 'react';
import { searchList } from '../lib/searchText.js';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';
import { som } from '../lib/som.js';

// (2026-12-22) Ta'minotchiga mol qaytarish: mol tanlanadi → qarzdan ayriladi;
// puli to'langan qismi bo'lsa, pul qaytdimi yoki keyingi yukdan ushlab qolinadimi so'raladi.
const idOf = (r) => `${r.source}-${r.source_id || r.product_id}-${r.location_id || 0}`;
const num = (v) => Number(String(v ?? '').replace(',', '.')) || 0;

export default function SupplierReturnModal({ supplier, balance, start = null, onClose, onSaved }) {
  const [rows, setRows] = useState(null);
  const [text, setText] = useState('');
  const [picked, setPicked] = useState([]);
  const [how, setHow] = useState('');
  const [cash, setCash] = useState({ naqd: '', karta: '' });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.supplierReturnable(supplier).then((list) => {
    setRows(list);
    // Kirim hujjatidan ochilgan: shu mahsulotlar tayyor turadi.
    const ready = [];
    for (const x of start || []) {
      const row = list.find((r) => r.source === 'stock' && r.product_id === x.product_id);
      if (row && !ready.some((p) => p.id === idOf(row))) ready.push({ id: idOf(row), row, quantity: String(Math.min(row.available, Number(x.quantity) || 1)), unit_cost: String(Math.round(x.unit_cost) || row.unit_cost) });
    }
    if (ready.length) setPicked(ready);
  }).catch((e) => { alert(e.message); onClose(); }); }, [supplier]);

  const shown = useMemo(() => {
    const chosen = new Set(picked.map((p) => p.id));
    return (text.trim() ? searchList(rows || [], text, (r) => [r.name, r.brand], (r) => r.codes) : (rows || []).filter((r) => r.from_supplier)).filter((r) => !chosen.has(idOf(r))).slice(0, 40);
  }, [rows, text, picked]);

  const total = picked.reduce((s, p) => s + Math.round(num(p.quantity) * num(p.unit_cost)), 0);
  const debt = Math.max(0, Math.round(Number(balance) || 0));
  const naqd = how === 'naqd' ? total : how === 'aralash' ? num(cash.naqd) : 0;
  const karta = how === 'karta' ? total : how === 'aralash' ? num(cash.karta) : 0;
  const keep = total - naqd - karta;
  const over = Math.max(0, keep - debt); // qarzdan ortgani — keyingi mahsulotdan ushlanadi
  const exchange = how === 'hozir' || how === 'keyin';
  const add = (r) => { setPicked((l) => [...l, { id: idOf(r), row: r, quantity: '1', unit_cost: String(r.unit_cost || '') }]); setText(''); };
  const upd = (id, patch) => setPicked((l) => l.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  async function save(e) {
    e.preventDefault();
    if (!picked.length) return alert('Qaytariladigan mahsulotni tanlang');
    for (const p of picked) {
      if (!(num(p.quantity) > 0)) return alert(`"${p.row.name}": sonini yozing`);
      if (num(p.quantity) > p.row.available + 1e-6) return alert(`"${p.row.name}": faqat ${p.row.available} ta bor`);
      if (!(num(p.unit_cost) > 0)) return alert(`"${p.row.name}": narxini yozing`);
    }
    if (!how) return alert("Puli nima bo'ldi? Tanlang");
    if (how === 'aralash' && (naqd + karta <= 0 || keep < 0)) return alert(`Qaytgan pul 1 dan ${som(total)} so'mgacha bo'lishi kerak`);
    setBusy(true);
    try {
      const rec = await api.createSupplierReturn(supplier, {
        items: picked.map((p) => ({ source: p.row.source, source_id: p.row.source_id, product_id: p.row.product_id, location_id: p.row.location_id, quantity: num(p.quantity), unit_cost: num(p.unit_cost) })),
        refund: { naqd, karta, keep: true }, exchange, note,
      });
      onSaved(rec, how === 'hozir');
    } catch (err) { alert(err.message); }
    setBusy(false);
    return undefined;
  }

  return (
    <div className="modal-overlay">
      <form className="modal modal--wide sret" onSubmit={save}>
        <h3 style={{ marginTop: 0 }}>↩️ {supplier}ga mahsulot qaytarish</h3>
        {picked.map((p) => (
          <div key={p.id} className="sret-row">
            <div className="sret-name"><b>{p.row.name}</b><small>{where(p.row)}</small></div>
            <label>Soni<input inputMode="decimal" value={p.quantity} onFocus={(e) => e.target.select()} onChange={(e) => upd(p.id, { quantity: e.target.value.replace(',', '.') })} /></label>
            <label>1 ta narxi<MoneyInput value={p.unit_cost} onFocus={(e) => e.target.select()} onChange={(v) => upd(p.id, { unit_cost: v })} /></label>
            <b className="sret-sum">{som(num(p.quantity) * num(p.unit_cost))}</b>
            <button type="button" className="btn secondary" title="Olib tashlash" onClick={() => setPicked((l) => l.filter((x) => x.id !== p.id))}>✕</button>
          </div>
        ))}
        <div className="scan-row"><input autoFocus value={text} placeholder="🔍 Mahsulot nomi yoki skaner" style={{ width: '100%' }} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const hit = shown.find((r) => r.codes.includes(text.trim())) || (shown.length === 1 ? shown[0] : null); if (hit) add(hit); }} /><ScanButton onCode={(code) => { const hit = shown.find((r) => hasCode(r.codes, code)) || (rows || []).find((r) => hasCode(r.codes, code)); if (hit) add(hit); else setText(code); }} /></div>
        <div className="sret-list">
          {!rows && <div className="sret-empty">Yuklanmoqda...</div>}
          {rows && !shown.length && <div className="sret-empty">{text ? 'Topilmadi' : "Shu ta'minotchidan olingan mahsulot qoldiqda yo'q. Boshqa mahsulot bo'lsa, nomini yozing"}</div>}
          {shown.map((r) => (
            <button type="button" key={idOf(r)} onClick={() => add(r)}>
              <span>{r.name}{r.brand ? ` (${r.brand})` : ''}<small>{where(r)}</small></span><b>{som(r.unit_cost)}</b>
            </button>
          ))}
        </div>
        {total > 0 && (
          <div className="card" style={{ background: 'var(--panel-light)', padding: 12, margin: '12px 0', fontSize: 16 }}>
            <div className="sret-line"><span>Qaytariladigan mahsulot</span><b>{som(total)}</b></div>
            <div style={{ fontWeight: 800, margin: '10px 0 6px' }}>Puli nima bo'ldi? *</div>
            <div className="sret-how">
              {[['qarz', '📒 Qarzdan ayrildi'], ['naqd', '💵 Naqd qaytdi'], ['karta', '💳 Kartaga qaytdi'], ['aralash', '🔀 Aralash'], ['hozir', '🔄 Almashtirildi, hozir keldi'], ['keyin', '🔄 Almashtirishga ketdi, keyin keladi']].map(([k, t]) => (
                <button key={k} type="button" className={`btn ${how === k ? '' : 'secondary'}`} onClick={() => setHow(k)}>{t}</button>
              ))}
            </div>
            {how === 'aralash' && (
              <div className="combo-two" style={{ marginTop: 10 }}>
                <div className="form-row"><label>Naqd</label><MoneyInput value={cash.naqd} onFocus={(e) => e.target.select()} onChange={(v) => setCash({ ...cash, naqd: v })} /></div>
                <div className="form-row"><label>Karta</label><MoneyInput value={cash.karta} onFocus={(e) => e.target.select()} onChange={(v) => setCash({ ...cash, karta: v })} /></div>
              </div>
            )}
            {how && !exchange && keep > 0 && <div style={{ marginTop: 8 }}>Qarzimizdan ayriladi: <b>{som(keep - over)}</b>{over > 0 && <> · qarzdan ortgan <b>{som(over)}</b> keyingi mahsulotdan ushlab qolinadi</>}</div>}
            {how === 'hozir' && <div style={{ marginTop: 8 }}>Saqlangach, kirim oynasi shu mahsulot bilan ochiladi.</div>}
            {how === 'keyin' && <div style={{ marginTop: 8 }}>Kelguncha Posway'da ko'rinib turadi, botga kuniga 4 marta eslatma boradi.</div>}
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
