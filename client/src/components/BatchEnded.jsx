import { useEffect, useState } from 'react';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';
import { printBarcodeLabel, buildBarcodeLabelData } from '../lib/receipt.js';

// ---------------------------------------------------------------------
// (2026-12-25) Eski partiya tugadi: sotish narxini o'zgartiramizmi?
// Savdodan keyin chek oynasida chiqadi (BatchAsk). Javob berilmasa yoki
// sotuvchida ruxsat bo'lmasa, sahifa tepasida turadi (BatchAlert).
// ---------------------------------------------------------------------
const money = (n) => `${Math.round(Number(n || 0)).toLocaleString('uz-UZ')} so'm`;
const tell = () => window.dispatchEvent(new Event('posway:batch-ended'));

function Row({ b, onDone }) {
  const [price, setPrice] = useState(String(b.sale_price));
  const [state, setState] = useState(''); // '' | busy | saved | kept
  const [error, setError] = useState('');
  const [cost, setCost] = useState(false); // mijoz oldida tannarx ko'rinib qolmasin
  const v = Number(price) || 0;
  async function answer(next) {
    setState('busy');
    setError('');
    try {
      await api.answerBatch(b.id, next);
      setState(next === undefined ? 'kept' : 'saved');
      tell();
      if (next === undefined) onDone?.();
    } catch (e) { setError(e.message); setState(''); }
  }
  async function label() {
    try {
      const p = await api.getProduct(b.id);
      const barcode = p.barcode || (await api.generateProductBarcode(p.id)).barcode;
      await printBarcodeLabel(buildBarcodeLabelData({ ...p, barcode }), 1);
    } catch (e) { setError(e.message || "Etiketkani chiqarib bo'lmadi"); }
  }
  if (state === 'kept') return <div className="batch-row"><b>{b.name}</b><span>Narx o'zgarmadi: {money(b.sale_price)}</span></div>;
  if (state === 'saved') {
    return (
      <div className="batch-row">
        <b>{b.name}</b><span>✅ Yangi narx: {money(v)}</span>
        <div className="batch-btns"><button type="button" className="btn secondary" onClick={label}>🏷️ Yangi etiketka</button>{onDone && <button type="button" className="btn" onClick={onDone}>Tayyor</button>}</div>
        {error && <span style={{ color: 'var(--red)' }}>{error}</span>}
      </div>
    );
  }
  return (
    <form className="batch-row" onSubmit={(e) => { e.preventDefault(); if (v > 0 && v !== b.sale_price) answer(v); }}>
      <b>{b.name}{b.brand ? ` (${b.brand})` : ''}</b>
      <span>Qoldi: {b.qty} {b.unit}. {cost ? <>Tannarxi: {money(b.old_cost)} → <b>{money(b.new_cost)}</b></> : <button type="button" className="batch-eye" onClick={() => setCost(true)}>👁️ Tannarxi</button>}</span>
      <label>Sotish narxi<MoneyInput value={price} onChange={setPrice} /></label>
      {v > 0 && v < b.new_cost && <span style={{ color: 'var(--red)', fontWeight: 700 }}>⚠️ Yangi tannarxdan past: zarar qilasiz</span>}
      <div className="batch-btns">
        <button className="btn" disabled={state === 'busy' || !(v > 0) || v === b.sale_price}>Narxni o'zgartirish</button>
        <button type="button" className="btn secondary" disabled={state === 'busy'} onClick={() => answer()}>Yo'q, shu tursin</button>
      </div>
      {error && <span style={{ color: 'var(--red)' }}>{error}</span>}
    </form>
  );
}

const Title = () => <div className="pay-alerts-title">💰 Eski partiya tugadi. Sotish narxini o'zgartiramizmi?</div>;

export function BatchAsk({ rows }) {
  return <div className="pay-alerts batch-ask"><Title />{rows.map((b) => <Row key={b.id} b={b} />)}</div>;
}

export function BatchAlert() {
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const load = () => api.batchEnded().then((r) => setRows(r.items || [])).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    const evs = ['focus', 'posway:batch-ended', 'posway:sales-changed'];
    evs.forEach((e) => window.addEventListener(e, load));
    return () => { clearInterval(t); evs.forEach((e) => window.removeEventListener(e, load)); };
  }, []);
  if (rows.length === 0 && !open) return null;
  return (
    <>
      {rows.length > 0 && (
        <div className="pay-alerts" role="alert">
          <div className="pay-alert-row">
            <span>💰 Eski partiya tugadi: {rows[0].name}{rows.length > 1 ? ` va yana ${rows.length - 1} ta` : ''}. Narxini o'zgartiramizmi?</span>
            <button type="button" className="btn" onClick={() => setOpen(true)}>Ko'rish</button>
          </div>
        </div>
      )}
      {open && (
        <div className="modal-overlay" onClick={() => { setOpen(false); tell(); }}>
          <div className="modal batch-ask" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>💰 Eski partiya tugadi</h3>
            <Rows rows={rows} onEmpty={() => { setOpen(false); tell(); }} />
            <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 12 }} onClick={() => { setOpen(false); tell(); }}>Yopish</button>
          </div>
        </div>
      )}
    </>
  );
}
// Oyna ochilgandagi ro'yxat turadi: orqadagi yangilanish yozilayotgan narxni yopib qo'ymasin.
function Rows({ rows, onEmpty }) {
  const [list, setList] = useState(rows);
  const done = (id) => { const next = list.filter((x) => x.id !== id); if (next.length) setList(next); else onEmpty(); };
  return list.map((b) => <Row key={b.id} b={b} onDone={() => done(b.id)} />);
}
