import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { payTypeName } from '../lib/wallets.js';
import { parseSaleBarcode } from '../lib/receipt.js';
import { som } from '../lib/som.js';

// (2026-12-31) Kassadagi «Qaytarish»: hamma cheklar. Chek yo'qolgan bo'lsa,
// mahsulot nomi, mijoz, telefon yoki summa bilan topiladi.
const day = (back) => new Date(Date.now() + 5 * 3600000 - back * 86400000).toISOString().slice(0, 10);
const RANGES = [['', 'Hammasi'], ['bugun', 'Bugun'], ['kecha', 'Kecha'], ['hafta', '7 kun'], ['oy', '30 kun']];
const rangeOf = (k) => ({ bugun: [day(0), day(0)], kecha: [day(1), day(1)], hafta: [day(6), day(0)], oy: [day(29), day(0)] }[k] || ['', '']);
const STEP = 50;

export default function AllCheks({ canReturn, onOpen, onClose }) {
  const [q, setQ] = useState('');
  const [range, setRange] = useState('');
  const [date, setDate] = useState('');
  const [limit, setLimit] = useState(STEP);
  const [old, setOld] = useState(false); // yillik arxivdagilar ham
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const box = useRef(null);
  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => {
    let alive = true;
    const [from, to] = date ? [date, date] : rangeOf(range);
    const t = setTimeout(() => {
      api.findSales({ q, from, to, limit }, old).then((r) => { if (alive) { setData(r); setError(''); } }).catch((e) => { if (alive) setError(e.message); });
    }, q ? 250 : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [q, range, date, limit, old]);
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onClose]);
  function pick(fn) { fn(); setLimit(STEP); }
  function onKey(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const id = parseSaleBarcode(q.trim());
    if (id) onOpen(id, false);
    else if (data?.rows.length === 1) onOpen(data.rows[0].id, false);
  }
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal--wide today-sales all-cheks" role="dialog" aria-label="Hamma cheklar" onClick={(e) => e.stopPropagation()}>
        <div className="today-head">
          <h3>↩️ Hamma cheklar{data ? ` (${data.count} ta)` : ''}</h3>
          <button type="button" className="btn secondary" onClick={onClose}>✕ Yopish</button>
        </div>
        <input ref={box} type="search" value={q} onChange={(e) => pick(() => setQ(e.target.value))} onKeyDown={onKey} placeholder="Mahsulot, mijoz, telefon, summa yoki chek raqami" aria-label="Chek qidirish" />
        <div className="ac-range">
          {RANGES.map(([k, t]) => <button key={k} type="button" className={`btn ${!date && range === k ? '' : 'secondary'}`} onClick={() => pick(() => { setRange(k); setDate(''); })}>{t}</button>)}
          <input type="date" value={date} max={day(0)} aria-label="Kunini tanlash" onChange={(e) => pick(() => setDate(e.target.value))} />
        </div>
        {data?.days && <p className="ac-note">Oxirgi {data.days} kunlik cheklar.</p>}
        {data?.has_archive && !old && <button type="button" className="btn secondary ac-old" onClick={() => setOld(true)}>📚 O'tgan yillar arxividan ham qidirish</button>}
        {error && <p role="alert" style={{ color: 'var(--red)', fontWeight: 700 }}>❌ {error}</p>}
        <div className="ac-list">
          {(data?.rows || []).map((s) => (
            <div key={s.id} className="ac-row">
              <div className="ac-main">
                <div className="ac-top"><b>#{s.id}</b><span>{new Date(s.created_at).toLocaleString('uz-UZ', { dateStyle: 'short', timeStyle: 'short' })}</span><span>{s.customer_name || 'Mijozsiz'}</span><span>{s.payment_type === 'kutilmoqda' ? '🚚 Kutilmoqda' : payTypeName(s)}</span></div>
                <div className="ac-goods">{s.items.map((i, k) => <span key={k} className={i.returned ? 'is-back' : ''}>{i.name}{i.brand ? ` (${i.brand})` : ''} × {i.qty} {i.unit}{k < s.items.length - 1 ? ', ' : ''}</span>)}</div>
                {s.returned > 0 && <span className={`badge ${s.fully_returned ? 'red' : 'orange'}`}>↩ {s.fully_returned ? "to'liq qaytgan" : `qaytgan −${som(s.returned)}`}</span>}
              </div>
              <b className="ac-sum">{som(s.total_amount)}</b>
              <div className="ac-act">
                <button type="button" className="btn secondary" onClick={() => onOpen(s.id, false)}>Ko'rish</button>
                {canReturn && !s.fully_returned && <button type="button" className="btn danger" onClick={() => onOpen(s.id, true)}>Qaytarish</button>}
              </div>
            </div>
          ))}
          {data && data.rows.length === 0 && <p className="ac-note">Bunday chek topilmadi. Nomini qisqaroq yozing yoki «Hammasi» ni bosing.</p>}
          {!data && !error && <p className="ac-note">Yuklanmoqda...</p>}
          {data && data.count > data.rows.length && <button type="button" className="btn secondary" onClick={() => setLimit(limit + STEP)}>Yana ko'rsatish ({data.count - data.rows.length} ta qoldi)</button>}
        </div>
      </div>
    </div>
  );
}
