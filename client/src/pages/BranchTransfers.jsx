import ScanButton from '../components/ScanCam.jsx';
import { hasCode, useScanSearch } from '../lib/scanSearch.js';
import { searchList } from '../lib/searchText.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useXlHead } from '../lib/xlHead.js';
import { useLocations, stockAt } from '../components/Locations.jsx';
import { playSound } from '../lib/sound.js';
import BranchTransferDetail, { TRANSFER_STATUS as STATUS, when } from '../components/BranchTransferDetail.jsx';
import { som } from '../lib/som.js';

// (2026-12-21) Filiallar orasida mol jo'natish va «Qabul qildim».
const parse = (v) => (String(v).trim() === '' ? NaN : Number(String(v).replace(',', '.')));

export default function BranchTransfers() {
  const headRef = useXlHead();
  const { can } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [receiving, setReceiving] = useState(null);
  const [closing, setClosing] = useState(null);
  const [detail, setDetail] = useState(null);

  function load() {
    api.branchTransfers().then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message));
    window.dispatchEvent(new Event('posway:branch-transfers'));
  }
  useEffect(() => { load(); }, []);

  async function cancel(t) {
    if (!window.confirm(`Jo'natma #${t.id} bekor qilinsinmi?\n\nHamma mahsulot shu filial qoldig'iga qaytadi.`)) return;
    try { await api.cancelBranchTransfer(t.id); } catch (e) { alert(e.message); }
    load();
  }

  const list = data?.transfers || [];
  const incoming = list.filter((t) => t.incoming && t.status === 'yolda');
  const shortages = list.filter((t) => !t.incoming && t.shortage === 'ochiq');
  const others = list.filter((t) => !(t.incoming && t.status === 'yolda'));

  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={headRef}>
        <h2 style={{ margin: 0 }}>Filialga jo'natish</h2>
        {can('kochirish') && <button type="button" className="btn" disabled={!data?.targets.length} onClick={() => setSending(true)}>+ Mahsulot jo'natish</button>}
        <button type="button" className="btn secondary" onClick={load}>🔄 Yangilash</button>
      </div>
      {error && <div className="card" style={{ color: 'var(--red)', fontWeight: 700 }}>{error}</div>}

      {shortages.length > 0 && (
        <div className="card transfer-short">
          <h3 style={{ marginTop: 0 }}>⚠️ Kam kelgan mahsulot — nima bo'lganini belgilang</h3>
          {shortages.map((t) => (
            <div key={t.id} className="transfer-row">
              <div>
                <b>#{t.id}: {t.from} → {t.to}</b>
                <div className="dim-line">{when(t.received_at)}, qabul qildi: {t.received_by}</div>
                {t.items.filter((it) => it.short_open > 0).map((it, i) => (
                  <div key={i}>{it.name}: jo'natilgan {it.quantity}, kelgan {it.received}, <b style={{ color: 'var(--red)' }}>kam {it.short_open} {it.unit}</b></div>
                ))}
              </div>
              {can('kochirish') && <button type="button" className="btn" onClick={() => setClosing(t)}>Aniqlash</button>}
            </div>
          ))}
        </div>
      )}

      {incoming.length > 0 && (
        <div className="card transfer-incoming">
          <h3 style={{ marginTop: 0 }}>📦 Sizga mahsulot kelyapti</h3>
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
              <tr key={t.id} className="row-open" onClick={() => setDetail(t)}>
                <td data-label="№">#{t.id}</td>
                <td data-label="Yo'nalish"><div>{t.from} → {t.to}{t.note && <div className="dim-line">{t.note}</div>}</div></td>
                <td data-label="Mahsulotlar">
                  <div>
                    {t.items.map((it, i) => (
                      <div key={i}>{it.name} × {it.received != null && it.received !== it.quantity ? <b style={{ color: 'var(--red)' }}>{it.received} / {it.quantity}</b> : it.quantity} {it.unit}</div>
                    ))}
                    {t.items.filter((it) => it.received != null && it.received < it.quantity).map((it, i) => {
                      const parts = [it.found > 0 && `topildi ${it.found}`, it.lost > 0 && `yo'qolgan ${it.lost}`, it.short_open > 0 && `aniqlanmoqda ${it.short_open}`].filter(Boolean);
                      return parts.length > 0 && <div key={`k${i}`} className="dim-line">{it.name}: {parts.join(', ')}</div>;
                    })}
                    {t.total_cost != null && <div className="dim-line">tannarxda {som(t.total_cost)}</div>}
                  </div>
                </td>
                <td data-label="Holati"><span className={`badge ${STATUS[t.status]?.[1] || ''}`}>{STATUS[t.status]?.[0] || t.status}</span>{t.shortage === 'ochiq' && <span className="badge orange">⚠️ Kam keldi</span>}</td>
                <td data-label="Kim">
                  <div>
                    <div>Jo'natdi: {t.sent_by}</div><div className="dim-line">{when(t.sent_at)}</div>
                    {t.received_by && <><div>Qabul qildi: {t.received_by}</div><div className="dim-line">{when(t.received_at)}</div></>}
                    {t.cancelled_by && <><div>Bekor qildi: {t.cancelled_by}</div><div className="dim-line">{when(t.cancelled_at)}</div></>}
                  </div>
                </td>
                <td onClick={(e) => e.stopPropagation()}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="btn secondary" onClick={() => setDetail(t)}>Ko'rish</button>
                    {t.status === 'yolda' && can('kochirish') && <button type="button" className="btn danger" onClick={() => cancel(t)}>Bekor qilish</button>}
                  </div>
                </td>
              </tr>
            ))}
            {data && others.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-dim)' }}>Hali jo'natma yo'q</td></tr>}
          </tbody>
        </table>
      </div>

      {sending && <SendModal targets={data.targets} onClose={() => setSending(false)} onDone={() => { setSending(false); load(); }} />}
      {detail && <BranchTransferDetail transfer={detail} onClose={() => setDetail(null)} />}
      {closing && <ShortageModal transfer={closing} onClose={() => setClosing(null)} onDone={() => { setClosing(null); load(); }} />}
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

  const [scanMsg, setScanMsg] = useState('');
  const searchRef = useScanSearch((code) => takeCode(code));
  const left = (p) => stockAt(p, from);

  const found = useMemo(() => {
    if (!search.trim()) return [];
    return searchList(products.filter((p) => stockAt(p, from) > 0), search, (p) => [p.name, p.brand, p.car_models], (p) => [p.barcode, ...(p.alt_barcodes || []), ...(p.oem_codes || [])]).slice(0, 12);
  }, [search, products, from]);

  // Ro'yxatda bor mol yana qo'shilsa yoki skanerlansa — soni 1 taga oshadi.
  function add(p) {
    setSearch('');
    const line = lines.find((l) => l.product.id === p.id);
    const next = (line ? parse(line.quantity) || 0 : 0) + 1;
    if (left(p) <= 0 || next > left(p)) {
      playSound('xato');
      setScanMsg(left(p) <= 0 ? `❌ «${p.name}» bu joyda qolmagan` : line ? `❌ «${p.name}»: bor-yo'g'i ${left(p)} ${p.unit || 'dona'}` : '');
      if (left(p) <= 0 || line) return;
    } else setScanMsg(`✅ ${p.name}: ${next} ${p.unit || 'dona'}`);
    setLines((all) => (all.some((l) => l.product.id === p.id)
      ? all.map((l) => (l.product.id === p.id ? { ...l, quantity: String((parse(l.quantity) || 0) + 1) } : l))
      : [...all, { product: p, quantity: '1' }]));
    searchRef.current?.focus();
  }
  // Skaner kodni yozib Enter bosadi. Maydon har safar tozalanadi — keyingi
  // kod oldingisining ustiga yozilib qolmaydi.
  function onSearchKey(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    takeCode(e.currentTarget.value.trim());
  }
  function takeCode(code) {
    if (!code) return;
    const p = products.find((x) => !x.is_deleted && hasCode([x.barcode, ...(x.alt_barcodes || [])], code))
      || (found.length === 1 && !/^\d{6,}$/.test(code) ? found[0] : null);
    if (p) add(p);
    else if (/^\d{6,}$/.test(code) || found.length === 0) {
      playSound('xato');
      setSearch('');
      setScanMsg(`❌ Topilmadi: ${code}`);
      return false;
    }
    return !!p;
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
        <h3 style={{ marginTop: 0 }}>🚚 Boshqa filialga mahsulot jo'natish</h3>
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
          <div className="scan-row"><input ref={searchRef} autoFocus placeholder="Nomini yozing yoki skanerlang" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={onSearchKey} /><ScanButton onCode={takeCode} multi note={scanMsg} /></div>
        </div>
        {found.length > 0 && (
          <div className="transfer-found">
            {found.map((p) => <button key={p.id} type="button" onClick={() => add(p)}><span>{p.name}{p.brand ? ` · ${p.brand}` : ''}</span><b>{stockAt(p, from)} {p.unit || 'dona'}</b></button>)}
          </div>
        )}
        {scanMsg && !search && <div className="scan-msg" style={{ color: scanMsg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{scanMsg}</div>}
        {search.trim() && found.length === 0 && <div className="dim-line" style={{ marginBottom: 10 }}>Bu joyda bunday mahsulot yo'q</div>}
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
      ? `Hech narsa kelmadimi? ${t.from} filialiga «kelmadi» deb xabar boradi.`
      : `${short.length} xil mahsulot kam keldi. ${t.from} filialiga xabar boradi, ular topilgan yoki yo'qolganini belgilaydi.\n\nDavom etamizmi?`)) return;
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

// Jo'natgan filialda: kam kelgan har bir mol topildimi yoki yo'qoldimi.
function ShortageModal({ transfer: t, onClose, onDone }) {
  const rows = t.items.map((it, index) => ({ ...it, index })).filter((it) => it.short_open > 0);
  const [vals, setVals] = useState(() => Object.fromEntries(rows.map((it) => [it.index, { found: '', lost: '' }])));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (i, v) => setVals((all) => ({ ...all, [i]: { ...all[i], ...v } }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await api.closeBranchShortage(t.id, rows.map((it) => ({ index: it.index, found: parse(vals[it.index].found) || 0, lost: parse(vals[it.index].lost) || 0 })));
      onDone();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }
  return (
    <div className="modal-overlay">
      <form className="modal modal--wide" style={{ maxWidth: 940 }} onSubmit={submit}>
        <h3 style={{ marginTop: 0 }}>⚠️ Kam kelgan mahsulot #{t.id}: {t.from} → {t.to}</h3>
        <div className="dim-line" style={{ marginBottom: 12 }}>
          Topilgani shu filial qoldig'iga qaytadi. Yo'qolgani «Yo'qolganlar» ro'yxatiga o'tadi, keyin topilsa o'sha yerdan qaytarasiz. Hali bilmasangiz, bo'sh qoldiring.
        </div>
        {error && <div className="transfer-error">{error}</div>}
        <table className="xl-table xl-flat">
          <thead><tr><th>Mahsulot</th><th>Kam</th><th>Topildi</th><th>Yo'qolgan</th><th>Hammasi</th></tr></thead>
          <tbody>
            {rows.map((it) => (
              <tr key={it.index}>
                <td><div>{it.name}<div className="dim-line">jo'natilgan {it.quantity}, kelgan {it.received}</div></div></td>
                <td><b style={{ color: 'var(--red)' }}>{it.short_open} {it.unit}</b></td>
                {['found', 'lost'].map((k) => (
                  <td key={k}><input inputMode="decimal" aria-label={k === 'found' ? 'Topildi' : "Yo'qolgan"} style={{ width: 80 }} value={vals[it.index][k]} onChange={(e) => set(it.index, { [k]: e.target.value })} /></td>
                ))}
                <td>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="btn secondary" onClick={() => set(it.index, { found: String(it.short_open), lost: '' })}>✅ Topildi</button>
                    <button type="button" className="btn secondary" onClick={() => set(it.index, { found: '', lost: String(it.short_open) })}>❌ Yo'qolgan</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="modal-actions" style={{ display: 'flex', gap: 10, marginTop: 14 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Keyinroq</button>
          <button className="btn" style={{ flex: 1 }} disabled={saving}>{saving ? 'Saqlanmoqda...' : 'Saqlash'}</button>
        </div>
      </form>
    </div>
  );
}
