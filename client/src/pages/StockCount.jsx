import ScanButton from '../components/ScanCam.jsx';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { searchList } from '../lib/searchText.js';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { hasCode, useScanSearch } from '../lib/scanSearch.js';
import { useLocations } from '../components/Locations.jsx';
import { playSound } from '../lib/sound.js';
import { som } from '../lib/som.js';

// ---------------------------------------------------------------------
// (2026-12-22) INVENTARIZATSIYA. Har yozilgan son darrov serverga ketadi:
// sahifa yopilsa ham yo'qolmaydi, bir nechta odam birga sanashi mumkin.
// Qoldiq faqat "Yakunlash"dan keyin o'zgaradi (server/lib/stockCount.js).
// ---------------------------------------------------------------------
const q = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const when = (iso) => new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const low = (s) => String(s || '').toLowerCase().replace(/[‘’ʻʼ`]/g, "'");
const SHOW = 150;

export default function StockCount() {
  const [data, setData] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.listStockCounts().then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  if (openId) return <Counting id={openId} onExit={() => { setOpenId(null); load(); }} />;
  return <Start data={data} error={error} onOpen={setOpenId} onReload={load} />;
}

function Start({ data, error, onOpen, onReload }) {
  const { locations } = useLocations();
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(false);
  async function start(id) {
    setBusy(true);
    try { onOpen((await api.startStockCount(id)).id); } catch (e) { alert(e.message); }
    setBusy(false);
  }
  async function remove(c) {
    if (!window.confirm(`Sanash #${c.id} o'chirilsinmi?\n\n${c.short + c.extra > 0 ? `U o'zgartirgan ${c.short + c.extra} xil mahsulotning qoldig'i avvalgi holiga qaytadi.` : "Qoldiq o'zgarmaydi."}`)) return;
    try { await api.deleteStockCount(c.id); } catch (e) { alert(e.message); }
    onReload();
  }
  const shown = detail && data?.done.find((c) => c.id === detail);
  const open = data?.open || [];
  const free = locations.filter((l) => !open.some((c) => c.location_id === l.id));
  return (
    <div>
      <div className="topbar"><h2 style={{ margin: 0 }}>Inventarizatsiya</h2></div>
      {error && <div className="card" style={{ color: 'var(--red)', fontWeight: 700 }}>{error}</div>}
      {data && open.map((c) => (
        <div key={c.id} className="card count-open">
          <div>
            <b style={{ fontSize: 19 }}>{c.location}: sanash davom etyapti</b>
            <div className="dim-line">{c.counted} xil sanaldi. Boshladi: {c.started_by}, {when(c.started_at)}</div>
          </div>
          <button type="button" className="btn" onClick={() => onOpen(c.id)}>Davom ettirish</button>
        </div>
      ))}
      {data && free.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Yangi sanash</h3>
          <p style={{ marginTop: 0 }}>Mahsulotlarni birma-bir sanaysiz, Posway farqni ko'rsatadi. Yakunlamaguningizcha qoldiq o'zgarmaydi. Savdoni to'xtatish shart emas, sanashni ertaga davom ettirsa ham bo'ladi.</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {free.map((l) => <button key={l.id} type="button" className="btn" disabled={busy} onClick={() => start(l.id)}>📋 {l.name}ni sanash</button>)}
          </div>
        </div>
      )}
      {data?.done.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Oldingi sanashlar</h3>
          <table className="stack-table xl-table">
            <thead><tr><th className="xl-grow">Sana</th><th>Joy</th><th>Sanaldi</th><th>Kam</th><th>Ortiqcha</th><th>Kim</th><th></th></tr></thead>
            <tbody>
              {data.done.map((c) => (
                <tr key={c.id}>
                  <td className="stack-title">#{c.id} · {when(c.finished_at)}</td>
                  <td data-label="Joy">{c.location}</td>
                  <td data-label="Sanaldi">{c.status === 'bekor' ? 'Bekor qilingan' : `${c.counted} xil`}</td>
                  <td data-label="Kam" style={{ color: c.short ? 'var(--red)' : undefined }}>{c.short} xil{c.short_sum ? ` · ${som(c.short_sum)}` : ''}</td>
                  <td data-label="Ortiqcha">{c.extra} xil{c.extra_sum ? ` · ${som(c.extra_sum)}` : ''}</td>
                  <td data-label="Kim">{c.finished_by}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{c.status === 'tugadi' && <><button type="button" className="btn secondary" onClick={() => setDetail(c.id)}>Batafsil</button>{' '}</>}<button type="button" className="btn danger" onClick={() => remove(c)}>O'chirish</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shown && <Detail c={shown} onClose={() => setDetail(null)} onChanged={onReload} />}
    </div>
  );
}

// Yakunlangan sanash: nima, nechta sanalgani; sonini tuzatish.
function Detail({ c, onClose, onChanged }) {
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [text, setText] = useState('');
  const [edit, setEdit] = useState(null); // { id, qty, reason }
  const [busy, setBusy] = useState(false);
  const rows = searchList(c.items.filter((i) => !onlyDiff || i.diff), text, (i) => [i.name]);
  const old = c.items.length < c.counted;
  async function save(i) {
    setBusy(true);
    try {
      await api.editStockCountItem(c.id, { product_id: i.product_id, qty: String(edit.qty).trim().replace(',', '.'), reason: edit.reason });
      setEdit(null);
      await onChanged();
    } catch (e) { alert(e.message); }
    setBusy(false);
  }
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 900 }} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>Sanash #{c.id}: {c.location}, {when(c.finished_at)}</h3>
        <div className="count-tabs" style={{ margin: '0 0 12px' }}>
          <button type="button" className={`btn ${onlyDiff ? 'secondary' : ''}`} onClick={() => setOnlyDiff(false)}>Hammasi ({c.items.length})</button>
          <button type="button" className={`btn ${onlyDiff ? '' : 'secondary'}`} onClick={() => setOnlyDiff(true)}>Farqi bor ({c.short + c.extra})</button>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Nomi bo'yicha qidirish" style={{ flex: '1 1 180px' }} />
        </div>
        {old && <p className="dim-line">Bu sanashda {c.counted} xil sanalgan, lekin u paytda faqat farqi borlari saqlanar edi. Yangi sanashlarda hammasi ko'rinadi.</p>}
        <table className="stack-table xl-table">
          <thead><tr><th className="xl-grow">Mahsulot</th><th>Posway'da</th><th>Sanaldi</th><th>Natija</th><th>Kim sanadi</th><th></th></tr></thead>
          <tbody>
            {rows.map((i) => {
              const on = edit?.id === i.product_id;
              const n = on ? Number(String(edit.qty).trim().replace(',', '.')) : 0;
              return (
                <tr key={i.product_id}>
                  <td className="stack-title">{i.name}{i.edited_by && <div className="dim-line">Tahrirlangan ({i.edited_by}), avval {q(i.counted_first)}</div>}</td>
                  <td data-label="Posway'da">{q(i.system)} {i.unit}</td>
                  <td data-label="Sanaldi">
                    {on ? <input autoFocus inputMode="decimal" aria-label="Yangi son" value={edit.qty} onFocus={(e) => e.target.select()} onChange={(e) => setEdit({ ...edit, qty: e.target.value })} style={{ width: 90 }} /> : <b>{q(i.counted)} {i.unit}</b>}
                  </td>
                  <td data-label="Natija">
                    {on && String(edit.qty).trim() !== '' && n < i.system ? (
                      <select value={edit.reason} aria-label="Sababi" onChange={(e) => setEdit({ ...edit, reason: e.target.value })}>
                        <option value="yoqolgan">Yo'qolgan</option><option value="yaroqsiz">Yaroqsiz</option>
                      </select>
                    ) : <><Diff v={i.diff} unit={i.unit} /> {i.diff < 0 && <span className="dim-line">{i.reason === 'yaroqsiz' ? 'yaroqsiz' : "yo'qolgan"}</span>}</>}
                  </td>
                  <td data-label="Kim sanadi">{i.by}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {on ? (
                      <>
                        <button type="button" className="btn" disabled={busy || String(edit.qty).trim() === ''} onClick={() => save(i)}>Saqlash</button>{' '}
                        <button type="button" className="btn secondary" disabled={busy} onClick={() => setEdit(null)}>Bekor</button>
                      </>
                    ) : c.status === 'tugadi' && <button type="button" className="btn secondary" onClick={() => setEdit({ id: i.product_id, qty: String(q(i.counted)), reason: i.reason || 'yoqolgan' })}>Tahrirlash</button>}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={6} className="dim-line">{c.items.length === 0 ? "Farqi bor mahsulot yo'q" : 'Topilmadi'}</td></tr>}
          </tbody>
        </table>
        <p className="dim-line">Sonini tahrirlasangiz, hozirgi qoldiq ham shunga qarab to'g'rilanadi.</p>
        <button type="button" className="btn" onClick={onClose}>Yopish</button>
      </div>
    </div>
  );
}

function Diff({ v, unit }) {
  if (!v) return <span className="badge green">To'g'ri</span>;
  return <span className={`badge ${v < 0 ? 'red' : 'orange'}`}>{v < 0 ? `${q(-v)} ${unit} kam` : `${q(v)} ${unit} ortiqcha`}</span>;
}

function Counting({ id, onExit }) {
  const { can } = useAuth();
  const canFinish = can('qoldiq_tuzatish');
  const [c, setC] = useState(null);
  const [text, setText] = useState('');
  const [tab, setTab] = useState('hammasi');
  const [last, setLast] = useState(null);
  const [notice, setNotice] = useState('');
  const [again, setAgain] = useState(null); // avval sanalgan mol yana skanerlandi — so'raladi
  const lastRef = useRef(null); // hozir sanalayotgan mol: faqat uning skaneri so'ramasdan +1 qiladi
  const [finishing, setFinishing] = useState(false);
  const seq = useRef(0); // har saqlashda oshadi: eski javob yangi sonni bosib ketmasin
  const cRef = useRef(null);
  cRef.current = c;

  const load = () => { const at = seq.current; return api.getStockCount(id).then((d) => { if (seq.current === at) setC(d); }).catch((e) => { if (!cRef.current || e.message.includes('yakunlangan')) { alert(e.message); onExit(); } }); };
  useEffect(() => {
    load();
    // Boshqa odam ham sanayotgan bo'lsa — uning yozganlari ko'rinib tursin.
    const t = setInterval(() => { if (!document.hidden) load(); }, 20000);
    return () => clearInterval(t);
  }, [id]);

  const save = useRef(null);
  save.current = async (row, qty, add) => {
    seq.current += 1;
    try {
      const r = await api.setStockCountLine(id, { product_id: row.id, qty, add });
      setC((old) => ({ ...old, rows: old.rows.map((x) => (x.id !== r.id || (r.counted !== null && (x.rev || 0) > r.rev) ? x : { ...x, system: undefined, diff: undefined, moved: false, rev: 0, ...r })) }));
      lastRef.current = r.counted === null ? null : row.id;
      setAgain(null);
      setLast({ id: row.id, name: row.name, counted: r.counted, unit: row.unit });
      setNotice('');
      return true;
    } catch (e) {
      playSound('xato');
      setNotice(`${row.name}: yozilmadi. ${e.message}`);
      return false;
    } finally { seq.current += 1; }
  };

  const lastScan = useRef({ code: '', at: 0 });
  function scan(code) {
    // Skaner bitta molni bir bosishda ikki marta o'qib yuborsa — bir marta sanaladi.
    const now = performance.now();
    const twice = lastScan.current.code === code && now - lastScan.current.at < 400;
    lastScan.current = { code, at: now };
    if (twice) { setText(''); return; }
    const row = cRef.current?.rows.find((r) => hasCode(r.codes, code));
    if (!row) {
      playSound('xato');
      setText(code);
      setAgain(null);
      setNotice(`${code}: bunday shtrix-kodli mahsulot yo'q`);
      return false;
    }
    setTab((t) => (t === 'sanalgan' ? t : 'hammasi'));
    if (row.unit === 'dona') {
      setText('');
      // Boshqa molga o'tilgandan keyin avvalgisi yana skanerlansa — o'zi qo'shilmaydi.
      if (row.counted !== null && lastRef.current !== row.id) {
        playSound('xato');
        setNotice('');
        setAgain(row.id);
        return false;
      }
      lastRef.current = row.id; // tez ketma-ket skanerda javob kutilmasin
      setAgain(null);
      save.current(row, 1, true);
    } else {
      setText(code);
      setNotice(`${row.name}: necha ${row.unit} ekanini yozing`);
      return 'yop'; // miqdor yoziladi — kamera yopiladi
    }
    return true;
  }
  save.scan = scan;
  const searchRef = useScanSearch(scan);
  // Kompyuterda sahifa ochilishi bilan tayyor turadi (telefonda klaviatura chiqib ketmasin).
  const ready = !!c;
  useEffect(() => { if (ready && !window.matchMedia?.('(pointer: coarse)').matches) searchRef.current?.focus(); }, [ready, searchRef]);

  const rows = c?.rows || [];
  const done = rows.filter((r) => r.counted !== null);
  const left = rows.filter((r) => r.counted === null && r.has_stock);
  const diffs = done.filter((r) => r.diff || r.moved);
  const againRow = again ? done.find((r) => r.id === again) : null;
  const shown = useMemo(() => {
    let base = tab === 'qolgan' ? left : tab === 'farq' ? diffs : tab === 'sanalgan' ? done : rows;
    base = searchList(base, text, (r) => [r.name, r.brand], (r) => r.codes);
    // Sanalganlar tepada, birinchi sanalgan vaqti bo'yicha (soni o'zgarsa ham qator joyida qoladi); sanalmaganlar o'z tartibida pastda.
    if (tab !== 'qolgan') base = [...base].sort((a, b) => (b.counted !== null) - (a.counted !== null) || String(b.first_at || '').localeCompare(String(a.first_at || '')));
    return base;
  }, [c, text, tab]);

  async function cancel() {
    if (!window.confirm(`Sanash bekor qilinsinmi?\n\nYozilgan ${done.length} xil son o'chadi. Qoldiq o'zgarmaydi.`)) return;
    try { await api.cancelStockCount(id); onExit(); } catch (e) { alert(e.message); }
  }
  if (!c) return <div className="card">Yuklanmoqda...</div>;
  const tabs = [['hammasi', `Hammasi (${rows.length})`], ['sanalgan', `✅ Sanalgan (${done.length})`], ['qolgan', `Sanalmagan (${left.length})`], ...(canFinish ? [['farq', `Farqi bor (${diffs.length})`]] : [])];
  return (
    <div>
      <div className="topbar" style={{ flexWrap: 'wrap', gap: 10 }}>
        <h2 style={{ margin: 0 }}>{c.location}ni sanash</h2>
        <button type="button" className="btn secondary" onClick={onExit}>Keyin davom etaman</button>
        {canFinish && <button type="button" className="btn secondary" onClick={cancel}>Bekor qilish</button>}
        {canFinish && <button type="button" className="btn" disabled={done.length === 0} onClick={() => setFinishing(true)}>✅ Yakunlash</button>}
      </div>
      <div className="card count-top">
        <div className="count-bar"><i style={{ width: `${done.length + left.length ? Math.round((done.length / (done.length + left.length)) * 100) : 0}%` }} /></div>
        <div style={{ fontWeight: 700, margin: '6px 0 10px' }}>{done.length} xil sanaldi, {left.length} xil qoldi</div>
        <div className="scan-row"><input ref={searchRef} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && c.rows.some((r) => r.codes.includes(text.trim()))) scan(text.trim()); }} placeholder="Skanerlang yoki nomini yozing" style={{ fontSize: 18 }} /><ScanButton onCode={scan} multi stop={!!again} note={notice || (last ? `✅ ${last.name}: ${q(last.counted)} ${last.unit}` : '')} /></div>
        <div className="count-tabs">
          {tabs.map(([k, label]) => <button key={k} type="button" className={`btn ${tab === k ? '' : 'secondary'}`} onClick={() => setTab(k)}>{label}</button>)}
        </div>
        {againRow ? (
          <div className="count-again" role="alert">
            <span>⚠️ <b>{againRow.name}</b> avval sanalgan: <b>{q(againRow.counted)} {againRow.unit}</b>. Yana qo'shilsinmi?</span>
            <button type="button" className="btn" onClick={(e) => { e.currentTarget.blur(); save.current(againRow, 1, true); }}>+1 qo'shish</button>
            <button type="button" className="btn secondary" onClick={(e) => { e.currentTarget.blur(); setAgain(null); }}>Yo'q, qo'shilmasin</button>
          </div>
        ) : notice ? <div className="count-msg is-bad">⚠️ {notice}</div>
          : last && <div className="count-msg">✅ {last.name}: {last.counted === null ? "o'chirildi" : `${q(last.counted)} ${last.unit}`}</div>}
      </div>
      <div className="card count-list">
        {shown.slice(0, SHOW).map((r) => <Row key={r.id} r={r} save={save} fresh={last?.id === r.id} />)}
        {shown.length === 0 && <div className="dim-line">{tab === 'qolgan' ? 'Hammasi sanaldi' : tab === 'sanalgan' ? 'Hali hech narsa sanalmagan' : tab === 'farq' ? "Farq yo'q" : 'Topilmadi'}</div>}
        {shown.length > SHOW && <div className="dim-line" style={{ paddingTop: 10 }}>Yana {shown.length - SHOW} xil bor. Nomini yozib qidiring.</div>}
      </div>
      {finishing && <Finish id={id} done={done} left={left.length} onClose={() => setFinishing(false)} onDone={onExit} />}
    </div>
  );
}

const Row = memo(function Row({ r, save, fresh }) {
  const [v, setV] = useState(null); // null — yozilmayapti
  const [busy, setBusy] = useState(false);
  const shown = v ?? (r.counted === null ? '' : String(q(r.counted)));
  async function commit() {
    if (v === null) return;
    const s = v.trim().replace(',', '.');
    // Skaner son katagiga o'qib yuborsa — bu son emas, shtrix-kod.
    if (/^\d{7,}$/.test(s)) { setV(null); save.scan(s); return; }
    if (s === (r.counted === null ? '' : String(q(r.counted))) && !r.moved) { setV(null); return; }
    setBusy(true);
    const ok = await save.current(r, s === '' ? null : s, false);
    setBusy(false);
    if (ok) setV(null);
  }
  async function plus(e) {
    e.currentTarget.blur(); // tugma tanlangan qolsa, sekin skanerning Enter'i uni qayta bosib yuborardi
    setBusy(true);
    await save.current(r, 1, true);
    setBusy(false);
  }
  return (
    <div className={`count-row ${r.counted !== null ? 'is-done' : ''} ${fresh ? 'is-fresh' : ''}`}>
      <div className="count-name">
        <b>{r.name}</b>{r.brand && <span className="dim-line"> {r.brand}</span>}
        <div className="dim-line">{r.codes[0]}</div>
      </div>
      <div className="count-state">
        {r.moved ? <span className="badge red">Sanash paytida sotildi, qaytadan sanab yozing</span>
          : r.counted === null ? <span className="dim-line">sanalmagan</span>
            : r.diff === undefined ? <span className="badge green">Sanaldi</span>
              : <><span className="dim-line">Posway'da {q(r.system)}</span> <Diff v={r.diff} unit={r.unit} /></>}
      </div>
      <div className="count-qty">
        <input inputMode={r.unit === 'dona' ? 'numeric' : 'decimal'} aria-label={`${r.name} soni`} placeholder="soni" value={shown} disabled={busy}
          onFocus={(e) => { setV(shown); e.target.select(); }} onChange={(e) => setV(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        <span>{r.unit}</span>
        {r.unit === 'dona' && <button type="button" className="btn secondary" disabled={busy} onClick={plus}>+1</button>}
      </div>
    </div>
  );
}, (a, b) => a.r === b.r && a.fresh === b.fresh);

function Finish({ id, done, left, onClose, onDone }) {
  const [reasons, setReasons] = useState({});
  const [busy, setBusy] = useState(false);
  const moved = done.filter((r) => r.moved);
  const short = done.filter((r) => r.diff < 0);
  const extra = done.filter((r) => r.diff > 0);
  const sum = (a) => a.reduce((s, r) => s + Math.abs(r.diff) * (r.cost || 0), 0);
  const showSum = done.some((r) => r.cost !== undefined);
  async function save() {
    setBusy(true);
    try { await api.finishStockCount(id, reasons); onDone(); } catch (e) { alert(e.message); }
    setBusy(false);
  }
  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: 760 }}>
        <h3 style={{ marginTop: 0 }}>Sanashni yakunlash</h3>
        <div className="count-sum">
          <div><b>{done.length - short.length - extra.length}</b> xil to'g'ri</div>
          <div style={{ color: 'var(--red)' }}><b>{short.length}</b> xil kam{showSum && short.length > 0 ? `, ${som(sum(short))} so'm` : ''}</div>
          <div><b>{extra.length}</b> xil ortiqcha{showSum && extra.length > 0 ? `, ${som(sum(extra))} so'm` : ''}</div>
        </div>
        {left > 0 && <p style={{ fontWeight: 700 }}>⚠️ {left} xil sanalmagan. Ularning qoldig'i o'zgarmaydi. Mahsulot yo'q bo'lsa, sonini 0 deb yozing.</p>}
        {moved.length > 0 && <p style={{ fontWeight: 700, color: 'var(--red)' }}>Avval qaytadan sanang: {moved.map((r) => r.name).join(', ')}</p>}
        {short.length > 0 && (
          <>
            <b>Kam chiqqanlar. Singan yoki buzilgan bo'lsa, «Yaroqsiz»ni bosing:</b>
            <div className="count-short">
              {short.map((r) => (
                <div key={r.id} className="count-row">
                  <div className="count-name"><b>{r.name}</b><div className="dim-line">Posway'da {q(r.system)}, sanaldi {q(r.counted)}</div></div>
                  <Diff v={r.diff} unit={r.unit} />
                  <div style={{ display: 'flex', gap: 6 }}>
                    {[['yoqolgan', "Yo'qolgan"], ['yaroqsiz', 'Yaroqsiz']].map(([k, label]) => (
                      <button key={k} type="button" className={`btn ${(reasons[r.id] || 'yoqolgan') === k ? '' : 'secondary'}`} onClick={() => setReasons((o) => ({ ...o, [r.id]: k }))}>{label}</button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        <p className="dim-line">Qoldiq sanalgan songa tenglashadi. Savdo, kassa va foyda o'zgarmaydi. Yo'qolgan mahsulot keyin topilsa, Mahsulotlar → Yo'qolganlar'da belgilaysiz.</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Ortga</button>
          <button type="button" className="btn" style={{ flex: 1 }} disabled={busy || moved.length > 0} onClick={save}>{busy ? 'Saqlanmoqda...' : 'Qoldiqni tuzatish'}</button>
        </div>
      </div>
    </div>
  );
}
