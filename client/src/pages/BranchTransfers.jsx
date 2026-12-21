import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useXlHead } from '../lib/xlHead.js';
import { useLocations, stockAt } from '../components/Locations.jsx';
import { som } from '../lib/som.js';

// (2026-12-21) Filiallar orasida mol jo'natish va «Qabul qildim».
const STATUS = {
  yolda: ["🚚 Yo'lda", 'orange'],
  qabul: ['✅ Qabul qilindi', 'green'],
  qaytdi: ['↩️ Qaytarildi', 'red'],
  bekor: ['❌ Bekor qilindi', 'red'],
};
const when = (iso) => (iso ? new Date(iso).toLocaleString('uz-UZ') : '');
const parse = (v) => (String(v).trim() === '' ? NaN : Number(String(v).replace(',', '.')));

export default function BranchTransfers() {
  const headRef = useXlHead();
  const { can } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [receiving, setReceiving] = useState(null);

  function load() {
    api.branchTransfers().then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message));
    window.dispatchEvent(new Event('posway:branch-transfers'));
  }
  useEffect(() => { load(); }, []);

  async function cancel(t) {
    if (!window.confirm(`Jo'natma #${t.id} bekor qilinsinmi?\n\nHamma mol shu filial qoldig'iga qaytadi.`)) return;
    try { await api.cancelBranchTransfer(t.id); } catch (e) { alert(e.message); }
    load();
  }

  const list = data?.transfers || [];
  const incoming = list.filter((t) => t.incoming && t.status === 'yolda');
  const others = list.filter((t) => !(t.incoming && t.status === 'yolda'));

  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={headRef}>
        <h2 style={{ margin: 0 }}>Filialga jo'natish</h2>
        {can('kochirish') && <button type="button" className="btn" disabled={!data?.targets.length} onClick={() => setSending(true)}>+ Mol jo'natish</button>}
        <button type="button" className="btn secondary" onClick={load}>🔄 Yangilash</button>
      </div>
      {error && <div className="card" style={{ color: 'var(--red)', fontWeight: 700 }}>{error}</div>}

      {incoming.length > 0 && (
        <div className="card transfer-incoming">
          <h3 style={{ marginTop: 0 }}>📦 Sizga mol kelyapti</h3>
          {incoming.map((t) => (
            <div key={t.id} className="transfer-row">
              <div>
                <b>#{t.id}: {t.from} → {t.to}</b>, {t.items.length} xil
                <div style={{ color: 'var(--text-dim)' }}>{when(t.sent_at)}, jo'natdi: {t.sent_by}{t.note ? ` — ${t.note}` : ''}</div>
              </div>
              <button type="button" className="btn" onClick={() => setReceiving(t)}>Qabul qilish</button>
            </div>
          ))}
        </div>
      )}

      <div className="card table-wrap">
        <table className="stack-table xl-table">
          <thead><tr><th>№</th><th>Yo'nalish</th><th>Mahsulotlar</th><th>Holati</th><th>Kim</th><th></th></tr></thead>
          <tbody>
            {others.map((t) => (
              <tr key={t.id}>
                <td data-label="№">#{t.id}</td>
                <td data-label="Yo'nalish"><div>{t.from} → {t.to}{t.note && <div className="dim-line">{t.note}</div>}</div></td>
                <td data-label="Mahsulotlar">
                  <div>
                    {t.items.map((it, i) => (
                      <div key={i}>{it.name} × {it.received != null && it.received !== it.quantity ? <b style={{ color: 'var(--red)' }}>{it.received} / {it.quantity}</b> : it.quantity} {it.unit}</div>
                    ))}
                    {t.total_cost != null && <div className="dim-line">tannarxda {som(t.total_cost)}</div>}
                  </div>
                </td>
                <td data-label="Holati"><span className={`badge ${STATUS[t.status]?.[1] || ''}`}>{STATUS[t.status]?.[0] || t.status}</span></td>
                <td data-label="Kim">
                  <div>
                    <div>Jo'natdi: {t.sent_by}</div><div className="dim-line">{when(t.sent_at)}</div>
                    {t.received_by && <><div>Qabul qildi: {t.received_by}</div><div className="dim-line">{when(t.received_at)}</div></>}
                    {t.cancelled_by && <><div>Bekor qildi: {t.cancelled_by}</div><div className="dim-line">{when(t.cancelled_at)}</div></>}
                  </div>
                </td>
                <td>{t.status === 'yolda' && can('kochirish') && <button type="button" className="btn danger" onClick={() => cancel(t)}>Bekor qilish</button>}</td>
              </tr>
            ))}
            {data && others.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-dim)' }}>Hali jo'natma yo'q</td></tr>}
          </tbody>
        </table>
      </div>

      {sending && <SendModal targets={data.targets} onClose={() => setSending(false)} onDone={() => { setSending(false); load(); }} />}
      {receiving && <ReceiveModal transfer={receiving} onClose={() => setReceiving(null)} onDone={() => { setReceiving(null); load(); }} />}
    </div>
  );
}

function LocationSelect({ label, locations, value, onChange }) {
  if (locations.length < 2) return null;
  return (
    <div className="form-row">
      <label>{label}</label>
      <select value={value ?? ''} onChange={(e) => onChange(Number(e.target.value))}>
        {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
    </div>
  );
}

function SendModal({ targets, onClose, onDone }) {
  const { locations, saleLocationId } = useLocations();
  const [products, setProducts] = useState([]);
  const [to, setTo] = useState(targets.length === 1 ? targets[0].id : '');
  const [loc, setLoc] = useState(null);
  const [lines, setLines] = useState([]);
  const [search, setSearch] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { api.listProducts('').then(setProducts).catch((e) => setError(e.message)); }, []);
  const from = loc ?? saleLocationId;

  const found = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return [];
    const has = (v) => String(v || '').toLowerCase().includes(s);
    return products.filter((p) => stockAt(p, from) > 0 && !lines.some((l) => l.product.id === p.id)
      && (has(p.name) || has(p.brand) || has(p.car_models) || has(p.barcode) || (p.alt_barcodes || []).some(has))).slice(0, 12);
  }, [search, products, from, lines]);

  function add(p) {
    setLines((l) => [...l, { product: p, quantity: '1' }]);
    setSearch('');
  }
  // Skaner kodni yozib Enter bosadi — aniq mos kelgan mahsulot qo'shiladi.
  function onSearchKey(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = search.trim();
    const p = found.find((x) => x.barcode === code || (x.alt_barcodes || []).includes(code)) || (found.length === 1 ? found[0] : null);
    if (p) add(p);
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!to) return setError('Qaysi filialga jo\'natilishini tanlang');
    if (lines.length === 0) return setError("Kamida bitta mahsulot qo'shing");
    setSaving(true);
    try {
      await api.sendBranchTransfer({ to_branch_id: Number(to), location_id: from, note, items: lines.map((l) => ({ product_id: l.product.id, quantity: parse(l.quantity) || 0 })) });
      onDone();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
    return undefined;
  }

  return (
    <div className="modal-overlay">
      <form className="modal modal--wide" style={{ maxWidth: 860 }} onSubmit={submit}>
        <h3 style={{ marginTop: 0 }}>🚚 Boshqa filialga mol jo'natish</h3>
        {error && <div className="transfer-error">{error}</div>}
        <div className="transfer-fields">
          <div className="form-row">
            <label>Qaysi filialga *</label>
            <select value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Tanlang</option>
              {targets.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <LocationSelect label="Qayerdan" locations={locations} value={from} onChange={(v) => { setLoc(v); setLines([]); }} />
        </div>
        <div className="form-row">
          <label>Mahsulot qo'shish</label>
          <input autoFocus placeholder="Nomini yozing yoki skanerlang" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={onSearchKey} />
        </div>
        {found.length > 0 && (
          <div className="transfer-found">
            {found.map((p) => <button key={p.id} type="button" onClick={() => add(p)}><span>{p.name}{p.brand ? ` · ${p.brand}` : ''}</span><b>{stockAt(p, from)} {p.unit || 'dona'}</b></button>)}
          </div>
        )}
        {search.trim() && found.length === 0 && <div className="dim-line" style={{ marginBottom: 10 }}>Bu joyda bunday mol yo'q</div>}
        {lines.length > 0 && (
          <table className="xl-table xl-flat">
            <thead><tr><th>Mahsulot</th><th>Qoldiq</th><th>Nechta</th><th></th></tr></thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.product.id}>
                  <td>{l.product.name}</td>
                  <td>{stockAt(l.product, from)} {l.product.unit || 'dona'}</td>
                  <td><input inputMode="decimal" style={{ width: 100 }} value={l.quantity} onFocus={(e) => e.target.select()} onChange={(e) => setLines((all) => all.map((x) => (x === l ? { ...x, quantity: e.target.value } : x)))} /></td>
                  <td><button type="button" className="btn danger" aria-label="Olib tashlash" onClick={() => setLines((all) => all.filter((x) => x !== l))}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="form-row" style={{ marginTop: 12 }}><label>Izoh (ixtiyoriy)</label><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="modal-actions" style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Bekor qilish</button>
          <button className="btn" style={{ flex: 1 }} disabled={saving}>{saving ? "Jo'natilmoqda..." : "Jo'natish"}</button>
        </div>
      </form>
    </div>
  );
}

function ReceiveModal({ transfer: t, onClose, onDone }) {
  const { locations, saleLocationId } = useLocations();
  const [loc, setLoc] = useState(null);
  const [lines, setLines] = useState(() => t.items.map((it) => ({ received: String(it.quantity), product_id: it.suggested_id || '' })));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (i, patch) => setLines((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const short = t.items.filter((it, i) => parse(lines[i].received) < it.quantity);
  const nothing = lines.every((l) => parse(l.received) === 0);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (short.length > 0 && !window.confirm(nothing
      ? `Hech narsa kelmadimi? Hamma mol ${t.from} qoldig'iga qaytariladi.`
      : `${short.length} xil mol kam keldi. Yetmagani ${t.from} qoldig'iga qaytariladi.\n\nDavom etamizmi?`)) return;
    setSaving(true);
    try {
      await api.receiveBranchTransfer(t.id, {
        location_id: loc ?? saleLocationId,
        lines: lines.map((l) => ({ received: Number.isNaN(parse(l.received)) ? null : parse(l.received), product_id: l.product_id || null })),
      });
      onDone();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <div className="modal-overlay">
      <form className="modal modal--wide" style={{ maxWidth: 900 }} onSubmit={submit}>
        <h3 style={{ marginTop: 0 }}>📦 Qabul qilish #{t.id}: {t.from} → {t.to}</h3>
        <div className="dim-line" style={{ marginBottom: 12 }}>Sanab, haqiqatda kelgan sonini yozing.</div>
        {error && <div className="transfer-error">{error}</div>}
        <LocationSelect label="Qayerga qo'yiladi" locations={locations} value={loc ?? saleLocationId} onChange={setLoc} />
        <table className="xl-table xl-flat receive-table">
          <thead><tr><th>Mahsulot</th><th>Jo'natilgan</th><th>Keldi</th><th>Bu filialda</th></tr></thead>
          <tbody>
            {t.items.map((it, i) => (
              <tr key={i}>
                <td><div>{it.name}{it.unit_cost != null && <div className="dim-line">tannarx {som(it.unit_cost)}</div>}</div></td>
                <td>{it.quantity} {it.unit}</td>
                <td><input inputMode="decimal" style={{ width: 100 }} value={lines[i].received} onFocus={(e) => e.target.select()} onChange={(e) => set(i, { received: e.target.value })} /></td>
                <td>
                  <select value={lines[i].product_id} onChange={(e) => set(i, { product_id: Number(e.target.value) || '' })}>
                    <option value="">➕ Yangi mahsulot</option>
                    {(it.options || []).map((o) => <option key={o.id} value={o.id}>Boriga: {o.name}{o.brand ? ` · ${o.brand}` : ''} ({o.quantity} {o.unit})</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="modal-actions" style={{ display: 'flex', gap: 10, marginTop: 14 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Keyinroq</button>
          <button className="btn" style={{ flex: 1 }} disabled={saving}>{saving ? 'Saqlanmoqda...' : '✅ Qabul qildim'}</button>
        </div>
      </form>
    </div>
  );
}
