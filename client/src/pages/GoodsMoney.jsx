import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import MoneyInput from '../components/MoneyInput.jsx';
import { GOODS_CHANGED } from '../components/GoodsMoneyLink.jsx';
import { useXlHead } from '../lib/xlHead.js';
import { som } from '../lib/som.js';

// ---------------------------------------------------------------------
// (2026-12-23) 🚚 YUK PULI.
//  1) Yukka olingan pul — kim qancha olib ketdi va har so'mi qayerga ketdi.
//     Farq naqdda ham, kartada ham 0 bo'lmaguncha yopilmaydi.
//  2) Oldindan to'lovlar — yuk kelmasdan berilgan pul, kelguncha eslatadi.
// Hisob-kitob serverda (lib/goodsMoney.js); bu yerda faqat ko'rsatiladi.
// ---------------------------------------------------------------------

const money = (n) => `${som(n)} so'm`;
const q3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const when = (v) => (v ? new Date(v).toLocaleString('uz-UZ', { dateStyle: 'short', timeStyle: 'short' }) : '');
const nice = (d) => String(d || '').split('-').reverse().join('.');
const KINDS = [
  ['qaytdi', '↩️ Kassaga qaytdi', ''],
  ['xarajat', "🧾 Yo'l, tushlik, xarajat", 'Kassa va foydadan ayriladi'],
  ['qarz', "🏭 Ta'minotchiga eski qarz", 'Kassa va qarz kamayadi, foydaga tegmaydi'],
  ['avans', "⏳ Yangi mahsulotga oldindan to'lov", "Oldindan to'lovlar ro'yxatiga tushadi"],
  ['bor', '📋 Oldin yozilgan xarajat', 'Ikkinchi marta yozilmaydi'],
  ['xodim', "👤 Xodim o'ziga oldi", 'Xodim nomiga yoziladi'],
  ['ozidan', "➕ Xodim o'zidan qo'shdi", 'Pul yetmagan bo\'lsa: xodimga qaytarish kerak'],
  ['topilmadi', '❌ Topilmadi', "Faqat do'kon egasi, sababi bilan"],
];
const kindLabel = (k) => KINDS.find((x) => x[0] === k)?.[1] || k;

function Pay({ value, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 8 }}>
      {[['naqd', '💵 Naqd'], ['karta', '💳 Karta']].map(([k, t]) => <button key={k} type="button" className={`btn ${value === k ? '' : 'secondary'}`} style={{ flex: 1 }} onClick={() => onChange(k)}>{t}</button>)}
    </div>
  );
}

function Diff({ t }) {
  return ['naqd', 'karta'].filter((m) => t[m] > 0 || t.diff[m] !== 0).map((m) => {
    const d = t.diff[m];
    return <div key={m} className={`gm-diff ${d === 0 ? 'is-ok' : 'is-bad'}`}>{m === 'naqd' ? '💵 Naqd' : '💳 Karta'}: {d === 0 ? '✅ farq 0' : d > 0 ? `${money(d)} qayerga ketgani yozilmagan` : `${money(-d)} ortiqcha yozilgan`}</div>;
  });
}

function DocItems({ d }) {
  return (
    <table className="xl-table xl-flat">
      <thead><tr><th>Mahsulot</th><th className="xl-r">Soni</th><th className="xl-r">Tan narx</th><th className="xl-r">Summa</th></tr></thead>
      <tbody>{d.items.map((i, k) => <tr key={k}><td>{i.name}</td><td className="xl-r">{q3(i.quantity)}</td><td className="xl-r">{som(i.unit_cost)}</td><td className="xl-r">{som(i.amount)}</td></tr>)}</tbody>
    </table>
  );
}

function Trip({ t, all, run, isAdmin, canDelete, navigate }) {
  const open = t.status === 'ochiq';
  const [docs, setDocs] = useState({});
  const [pick, setPick] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [line, setLine] = useState(null);
  const [err, setErr] = useState('');
  const base = `/trips/${t.id}`;
  const start = (kind) => {
    const m = t.diff.naqd > 0 || t.diff.karta <= 0 ? 'naqd' : 'karta';
    setErr('');
    setLine({ kind, method: m, amount: kind === 'ozidan' ? Math.max(0, -t.diff[m]) || '' : Math.max(0, t.diff[m]) || '', category: all.expenses[0], note: '', supplier_name: '', employee: t.taken_by, ref: '', expect_date: '' });
  };
  async function save(e) {
    e.preventDefault();
    const er = await run('POST', `${base}/lines`, line, true);
    if (er) setErr(er); else setLine(null);
  }
  const set = (p) => { setErr(''); setLine((l) => ({ ...l, ...p })); };
  return (
    <div className="card gm-trip">
      <div className="gm-top">
        <div>
          <div className="gm-title">🚚 Safar №{t.id} · {t.taken_by}{t.to ? ` · ${t.to}` : ''} <span className={`badge ${open ? 'orange' : t.ok ? 'green' : 'red'}`}>{open ? 'ochiq' : t.ok ? '✅ yopilgan' : "⚠️ farq qayta chiqdi"}</span></div>
          <div className="gm-dim">{when(t.taken_at)}{t.note ? ` · ${t.note}` : ''}{t.closed_at && !open ? ` · yopdi: ${t.closed_by}, ${when(t.closed_at)}` : ''}</div>
        </div>
        <div className="gm-took">Olib ketildi<b>{money(t.naqd + t.karta)}</b><small>naqd {som(t.naqd)} · karta {som(t.karta)}</small></div>
      </div>
      <table className="xl-table xl-flat gm-table">
        <thead><tr><th>Qayerga ketdi</th><th className="xl-r">Naqd</th><th className="xl-r">Karta</th><th></th></tr></thead>
        <tbody>
          {t.kirims.map((d) => (
            <React.Fragment key={d.id}>
              <tr>
                <td><b>📥 {d.supplier_name}</b> <span className="gm-dim">{d.items.length} xil mahsulot{d.nasiya > 0 ? ` · nasiyaga yana ${som(d.nasiya)}` : ''}{d.advance.naqd + d.advance.karta > 0 ? ` · ${som(d.advance.naqd + d.advance.karta)} oldindan to'langan` : ''}</span></td>
                <td className="xl-r">{som(d.pay.naqd)}</td><td className="xl-r">{som(d.pay.karta)}</td>
                <td><div className="gm-act"><button type="button" className="btn secondary" onClick={() => setDocs((x) => ({ ...x, [d.id]: !x[d.id] }))}>{docs[d.id] ? 'Yopish' : "Ro'yxati"}</button>{open && <button type="button" className="btn secondary" title="Bu safardan olish (kirim o'chmaydi)" onClick={() => run('POST', `${base}/kirim`, { doc: d.id, on: false })}>✕</button>}</div></td>
              </tr>
              {docs[d.id] && <tr><td colSpan={4}><DocItems d={d} /></td></tr>}
            </React.Fragment>
          ))}
          {t.lines.map((l) => (
            <tr key={l.id}>
              <td><b>{kindLabel(l.kind)}</b> <span className="gm-dim">{l.text}{l.kind === 'ozidan' ? (l.repaid ? ' · ✅ xodimga qaytarildi' : ' · xodimga qaytarish kerak') : ''}</span></td>
              {['naqd', 'karta'].map((m) => <td key={m} className="xl-r">{l.method === m ? `${l.kind === 'ozidan' ? '+' : ''}${som(l.amount)}` : ''}</td>)}
              <td><div className="gm-act">
                {l.kind === 'ozidan' && <button type="button" className="btn secondary" onClick={() => run('POST', `${base}/lines/${l.id}/repaid`)}>{l.repaid ? 'Qaytarilmagan' : '✅ Qaytardim'}</button>}
                {open && (l.kind !== 'topilmadi' || isAdmin) && <button type="button" className="btn secondary" title="O'chirish" onClick={() => window.confirm(`${kindLabel(l.kind)}: ${money(l.amount)} o'chirilsinmi?${['xarajat', 'xodim', 'qarz', 'topilmadi'].includes(l.kind) ? '\n\nKassadagi yozuvi ham bekor bo\'ladi.' : ''}`) && run('DELETE', `${base}/lines/${l.id}`)}>✕</button>}
              </div></td>
            </tr>
          ))}
          {!t.kirims.length && !t.lines.length && <tr><td colSpan={4} className="gm-dim">Hali hech narsa belgilanmagan</td></tr>}
        </tbody>
      </table>
      <Diff t={t} />
      <div className="gm-buttons">
        {open && <button type="button" className="btn" onClick={() => setPick(true)}>📥 Kelgan mahsulotni belgilash</button>}
        {open && <button type="button" className="btn" onClick={() => start(t.diff.naqd < 0 || t.diff.karta < 0 ? 'ozidan' : 'qaytdi')}>💸 Qolgan pul qayerda?</button>}
        {open && <button type="button" className="btn secondary" onClick={() => navigate('/taminotchilar')}>＋ Yangi kirim qilish</button>}
        {open && <button type="button" className="btn" disabled={!t.ok} onClick={() => run('POST', `${base}/close`)}>🔒 Hisobni yopish</button>}
        {!open && isAdmin && <button type="button" className="btn secondary" onClick={() => run('POST', `${base}/reopen`)}>🔓 Qayta ochish</button>}
        {open && canDelete && !t.kirims.length && !t.lines.length && <button type="button" className="btn danger" onClick={() => window.confirm('Bu safar o\'chirilsinmi?') && run('DELETE', base)}>O'chirish</button>}
        <button type="button" className="btn secondary" onClick={() => setShowLog(!showLog)}>🕘 Tarixi</button>
      </div>
      {showLog && <div className="gm-log">{[...(t.log || [])].reverse().map((x, i) => <div key={i}>{when(x.at)} · <b>{x.by}</b>: {x.text}</div>)}</div>}

      {pick && (
        <div className="modal-overlay"><div className="modal modal--wide">
          <h3 style={{ marginTop: 0 }}>📥 Safar №{t.id}: qaysi mahsulotlar shu puldan?</h3>
          <div className="gm-dim" style={{ marginBottom: 10 }}>Firma o'zi olib kelgan mahsulotni belgilamang. Kirim qilinmagan mahsulot bu yerda chiqmaydi: avval odatdagidek kirim qiling.</div>
          <table className="xl-table xl-flat gm-table"><thead><tr><th>Ta'minotchi</th><th className="xl-r">Naqd</th><th className="xl-r">Karta</th><th className="xl-r">Nasiya</th><th></th></tr></thead>
            <tbody>{all.free_kirims.map((d) => (
              <React.Fragment key={d.id}>
                <tr><td><b>{d.supplier_name}</b> <span className="gm-dim">{when(d.created_at)} · {d.items.length} xil</span></td><td className="xl-r">{som(d.naqd)}</td><td className="xl-r">{som(d.karta)}</td><td className="xl-r">{som(d.nasiya)}</td>
                  <td><div className="gm-act"><button type="button" className="btn secondary" onClick={() => setDocs((x) => ({ ...x, [d.id]: !x[d.id] }))}>Ro'yxati</button><button type="button" className="btn" onClick={() => run('POST', `${base}/kirim`, { doc: d.id })}>✅ Shu puldan</button></div></td></tr>
                {docs[d.id] && <tr><td colSpan={5}><DocItems d={d} /></td></tr>}
              </React.Fragment>))}
              {!all.free_kirims.length && <tr><td colSpan={5} className="gm-dim">Belgilanmagan kirim yo'q</td></tr>}
            </tbody></table>
          <Diff t={t} />
          <button type="button" className="btn" style={{ width: '100%', marginTop: 12 }} onClick={() => setPick(false)}>Tayyor</button>
        </div></div>
      )}

      {line && (
        <div className="modal-overlay"><form className="modal" onSubmit={save}>
          <h3 style={{ marginTop: 0 }}>💸 Pul qayerga ketdi?</h3>
          <Diff t={t} />
          <div className="gm-kinds">{KINDS.filter(([k]) => (k !== 'topilmadi' || isAdmin) && (k !== 'bor' || all.free_expenses.length > 0)).map(([k, l]) => <button key={k} type="button" className={`btn ${line.kind === k ? '' : 'secondary'}`} onClick={() => set({ kind: k })}>{l}</button>)}</div>
          <div className="gm-dim" style={{ marginBottom: 10 }}>{KINDS.find((x) => x[0] === line.kind)[2]}</div>
          {line.kind === 'bor' ? (
            <div className="form-row"><label>Qaysi xarajat *</label><select required value={line.ref} onChange={(e) => set({ ref: e.target.value })}><option value="">— tanlang —</option>{all.free_expenses.map((m) => <option key={m.id} value={m.id}>{when(m.at)} · {m.text} · {som(m.amount)} ({m.method})</option>)}</select></div>
          ) : (
            <>
              <div className="form-row"><label>Summa *</label><MoneyInput autoFocus value={line.amount} onFocus={(e) => e.target.select()} onChange={(v) => set({ amount: v })} /></div>
              <div className="form-row"><label>Qaysi puldan</label><Pay value={line.method} onChange={(m) => set({ method: m })} /></div>
            </>
          )}
          {line.kind === 'xarajat' && <div className="form-row"><label>Nimaga</label><select value={line.category} onChange={(e) => set({ category: e.target.value })}>{all.expenses.map((x) => <option key={x}>{x}</option>)}</select></div>}
          {(line.kind === 'qarz' || line.kind === 'avans') && <div className="form-row"><label>Ta'minotchi *</label><input required list="gm-sup" value={line.supplier_name} onChange={(e) => set({ supplier_name: e.target.value })} /></div>}
          {line.kind === 'avans' && <div className="form-row"><label>Mahsulot qachon keladi</label><input type="date" value={line.expect_date} onChange={(e) => set({ expect_date: e.target.value })} /></div>}
          {line.kind === 'xodim' && <div className="form-row"><label>Kim</label><input list="gm-people" value={line.employee} onChange={(e) => set({ employee: e.target.value })} /></div>}
          {line.kind !== 'bor' && <div className="form-row"><label>{line.kind === 'avans' ? 'Qanday mahsulot' : line.kind === 'topilmadi' || (line.kind === 'xarajat' && line.category === all.expenses[3]) ? 'Sababi *' : 'Izoh'}</label><input value={line.note} onChange={(e) => set({ note: e.target.value })} /></div>}
          {err && <div role="alert" className="gm-err">❌ {err}</div>}
          <div style={{ display: 'flex', gap: 10 }}><button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setLine(null)}>Bekor qilish</button><button className="btn" style={{ flex: 1 }}>💾 Saqlash</button></div>
        </form></div>
      )}
    </div>
  );
}

function Advance({ a, all, run, canDelete }) {
  const [act, setAct] = useState(null);
  const [err, setErr] = useState('');
  const base = `/advances/${a.id}`;
  const open = a.status === 'ochiq';
  const same = (x) => String(x || '').trim().toLowerCase() === a.supplier_name.trim().toLowerCase();
  async function submit(e) {
    e.preventDefault();
    const er = act.kind === 'refund' ? await run('POST', `${base}/refund`, act, true) : await run('PUT', base, act, true);
    if (er) setErr(er); else setAct(null);
  }
  const docs = (all.all_kirims || all.free_kirims).filter((d) => same(d.supplier_name) && d.naqd + d.karta - d.advance.naqd - d.advance.karta > 0 && !a.uses.some((u) => u.doc === d.id));
  return (
    <div className={`card gm-trip ${a.late !== null ? 'is-late' : ''}`}>
      <div className="gm-top">
        <div>
          <div className="gm-title">⏳ {a.supplier_name} <span className={`badge ${open ? (a.late !== null ? 'red' : 'orange') : 'green'}`}>{open ? 'mahsulot kutilyapti' : '✅ yopildi'}</span></div>
          <div className="gm-dim">Berildi: {nice(new Date(Date.parse(a.given_at) + 18e6).toISOString().slice(0, 10))} ({a.days} kun bo'ldi){a.trip_id ? ` · safar №${a.trip_id}` : ''}{a.goods ? ` · ${a.goods}` : ''}</div>
          {a.expect_date && <div className={a.late !== null ? 'gm-err' : 'gm-dim'}>Kelish kuni: {nice(a.expect_date)}{a.late > 0 ? `, ${a.late} kun o'tdi` : a.late === 0 ? ', bugun' : ''}</div>}
        </div>
        <div className="gm-took">{open ? 'Qolgan' : 'Berilgan edi'}<b>{money(open ? a.left_total : a.naqd + a.karta)}</b><small>jami berilgan: naqd {som(a.naqd)} · karta {som(a.karta)}</small></div>
      </div>
      {(a.uses.length > 0 || a.refunds.length > 0) && (
        <table className="xl-table xl-flat gm-table"><tbody>
          {a.uses.map((u) => <tr key={u.doc}><td><b>📥 Mahsulot keldi</b> <span className="gm-dim">{when(u.doc_info.created_at)} · {u.doc_info.items.map((i) => `${i.name} ×${q3(i.quantity)}`).join(', ')}</span></td><td className="xl-r">−{som(u.naqd + u.karta)}</td><td><button type="button" className="btn secondary" title="Ajratish (kirim o'chmaydi)" onClick={() => run('POST', `${base}/unuse`, { doc: u.doc })}>✕</button></td></tr>)}
          {a.refunds.map((r, i) => <tr key={i}><td><b>↩️ Pul qaytdi</b> <span className="gm-dim">{when(r.at)} · {r.by}</span></td><td className="xl-r">−{som(r.naqd + r.karta)}</td><td></td></tr>)}
        </tbody></table>
      )}
      {open && (
        <div className="gm-buttons">
          <button type="button" className="btn" onClick={() => setAct({ kind: 'use' })}>📥 Mahsulot keldi</button>
          <button type="button" className="btn secondary" onClick={() => { setErr(''); setAct({ kind: 'refund', naqd: a.left.naqd || '', karta: a.left.karta || '' }); }}>↩️ Puli qaytdi</button>
          <button type="button" className="btn secondary" onClick={() => { setErr(''); setAct({ kind: 'edit', naqd: a.naqd, karta: a.karta, goods: a.goods, expect_date: a.expect_date }); }}>✏️ Tahrirlash</button>
          {canDelete && !a.trip_id && !a.uses.length && !a.refunds.length && <button type="button" className="btn danger" onClick={() => window.confirm(`${a.supplier_name}: ${money(a.naqd + a.karta)} o'chirilsinmi?`) && run('DELETE', base)}>O'chirish</button>}
        </div>
      )}
      {act?.kind === 'use' && (
        <div className="modal-overlay"><div className="modal modal--wide">
          <h3 style={{ marginTop: 0 }}>📥 {a.supplier_name}: qaysi kirim?</h3>
          <div className="gm-dim" style={{ marginBottom: 10 }}>Avval mahsulotni odatdagidek kirim qiling: oldindan berilgan qismi naqd/karta, qolgani o'z turida. Keyin shu yerda tanlang.</div>
          <table className="xl-table xl-flat gm-table"><tbody>
            {docs.map((d) => <tr key={d.id}><td>{when(d.created_at)} <span className="gm-dim">{d.items.map((i) => `${i.name} ×${q3(i.quantity)}`).join(', ')}</span></td><td className="xl-r">naqd {som(d.naqd)} · karta {som(d.karta)}</td><td><button type="button" className="btn" onClick={async () => { if (!(await run('POST', `${base}/use`, { doc: d.id }))) setAct(null); }}>✅ Shu mahsulot</button></td></tr>)}
            {!docs.length && <tr><td className="gm-dim">Bu ta'minotchidan naqd yoki karta bilan kirim topilmadi</td></tr>}
          </tbody></table>
          <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 12 }} onClick={() => setAct(null)}>Yopish</button>
        </div></div>
      )}
      {act && act.kind !== 'use' && (
        <div className="modal-overlay"><form className="modal" onSubmit={submit}>
          <h3 style={{ marginTop: 0 }}>{act.kind === 'refund' ? '↩️ Pul qaytdi' : '✏️ Tahrirlash'}</h3>
          <div className="form-row"><label>💵 Naqd</label><MoneyInput value={act.naqd} onChange={(v) => setAct({ ...act, naqd: v })} /></div>
          <div className="form-row"><label>💳 Karta</label><MoneyInput value={act.karta} onChange={(v) => setAct({ ...act, karta: v })} /></div>
          {act.kind === 'edit' && <><div className="form-row"><label>Qanday mahsulot</label><input value={act.goods} onChange={(e) => setAct({ ...act, goods: e.target.value })} /></div><div className="form-row"><label>Kelish kuni</label><input type="date" value={act.expect_date} onChange={(e) => setAct({ ...act, expect_date: e.target.value })} /></div></>}
          {err && <div role="alert" className="gm-err">❌ {err}</div>}
          <div style={{ display: 'flex', gap: 10 }}><button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setAct(null)}>Bekor qilish</button><button className="btn" style={{ flex: 1 }}>💾 Saqlash</button></div>
        </form></div>
      )}
    </div>
  );
}

export default function GoodsMoney() {
  const head = useXlHead();
  const navigate = useNavigate();
  const { user, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('bolim') === 'avans' ? 'avans' : 'safar';
  const [all, setAll] = useState(null);
  const [form, setForm] = useState(null);
  const [err, setErr] = useState('');
  const [old, setOld] = useState(false);
  const load = () => api.goodsMoney().then((v) => { setAll(v); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  // Xato matnini qaytaradi (quiet) yoki ko'rsatadi; muvaffaqiyatda null.
  async function run(method, path, body, quiet) {
    try {
      await api.goodsAct(method, path, body);
      window.dispatchEvent(new Event(GOODS_CHANGED));
      await load();
      return null;
    } catch (e) {
      if (!quiet) alert(e.message);
      return e.message || 'Xatolik';
    }
  }
  async function create(e) {
    e.preventDefault();
    const er = await run('POST', form.kind === 'safar' ? '/trips' : '/advances', form, true);
    if (er) setForm((f) => ({ ...f, err: er })); else setForm(null);
  }
  const set = (p) => setForm((f) => ({ ...f, err: '', ...p }));
  if (!all) return <div className="card">{err ? `❌ ${err}` : 'Yuklanmoqda...'}</div>;
  const list = tab === 'safar' ? all.trips : all.advances;
  const active = list.filter((x) => x.status === 'ochiq' || (tab === 'safar' && !x.ok));
  const done = list.filter((x) => !active.includes(x));
  const Card = tab === 'safar' ? Trip : Advance;
  const props = { all, run, isAdmin: user?.role === 'admin', canDelete: can('kassa_ochirish'), navigate };
  const key = tab === 'safar' ? 't' : 'a';
  const awayTotal = all.away.naqd + all.away.karta;
  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={head}>
        <h2 style={{ margin: 0 }}>🚚 Mahsulot puli</h2>
        <div className="xl-filters">
          <button type="button" className={`btn ${tab === 'safar' ? '' : 'secondary'}`} onClick={() => setParams({})}>🚚 Mahsulotga olingan pul ({all.trips.filter((t) => t.status === 'ochiq').length})</button>
          <button type="button" className={`btn ${tab === 'avans' ? '' : 'secondary'}`} onClick={() => setParams({ bolim: 'avans' })}>⏳ Oldindan to'lovlar ({all.advances.filter((a) => a.status === 'ochiq').length})</button>
          <button type="button" className="btn" onClick={() => setForm(tab === 'safar' ? { kind: 'safar', taken_by: user?.full_name || '', naqd: '', karta: '', to: '', note: '' } : { kind: 'avans', supplier_name: '', naqd: '', karta: '', goods: '', expect_date: '' })}>＋ {tab === 'safar' ? 'Pul olib ketildi' : "Oldindan to'ladim"}</button>
        </div>
      </div>
      {awayTotal !== 0 && <div className="card gm-away">Kassadan chiqib, hali kirim qilinmagan: <b>{money(awayTotal)}</b> <span className="gm-dim">naqd {som(all.away.naqd)} · karta {som(all.away.karta)}. Posway kassasida turadi, tortmada yo'q. Kassa yopishda o'zi hisobga olinadi.</span></div>}
      {err && <div className="card gm-err">❌ {err}</div>}
      {active.map((x) => (tab === 'safar' ? <Card key={key + x.id} t={x} {...props} /> : <Card key={key + x.id} a={x} {...props} />))}
      {!active.length && <div className="card gm-dim">{tab === 'safar' ? "Ochiq safar yo'q. Mahsulotga pul olib ketilsa «Pul olib ketildi»ni bosing. Firma mahsulotni o'zi olib kelsa, bu yer kerak emas: odatdagidek kirim qilinadi." : "Kutilayotgan mahsulot yo'q. Mahsulot kelmasdan pul bersangiz «Oldindan to'ladim»ni bosing."}</div>}
      {done.length > 0 && <button type="button" className="btn secondary" style={{ margin: '4px 0 12px' }} onClick={() => setOld(!old)}>{old ? '▲' : '▼'} Yopilganlari ({done.length})</button>}
      {old && done.slice(0, 50).map((x) => (tab === 'safar' ? <Card key={key + x.id} t={x} {...props} /> : <Card key={key + x.id} a={x} {...props} />))}
      <datalist id="gm-sup">{all.suppliers.map((s) => <option key={s} value={s} />)}</datalist>
      <datalist id="gm-people">{all.people.map((s) => <option key={s} value={s} />)}</datalist>
      {form && (
        <div className="modal-overlay"><form className="modal" onSubmit={create}>
          <h3 style={{ marginTop: 0 }}>{form.kind === 'safar' ? '🚚 Mahsulotga pul olib ketildi' : "⏳ Oldindan to'lov"}</h3>
          <div className="gm-dim" style={{ marginBottom: 10 }}>Bu eslatma: kassa, qarz va foydaga tegmaydi. Kassa harakatiga alohida yozmang, ikki marta ayrilib qoladi.</div>
          {form.kind === 'safar'
            ? <div className="form-row"><label>Kim oldi *</label><input required list="gm-people" value={form.taken_by} onChange={(e) => set({ taken_by: e.target.value })} /></div>
            : <div className="form-row"><label>Ta'minotchi *</label><input required autoFocus list="gm-sup" value={form.supplier_name} onChange={(e) => set({ supplier_name: e.target.value })} /></div>}
          <div className="form-row"><label>💵 Naqd</label><MoneyInput value={form.naqd} onChange={(v) => set({ naqd: v })} /></div>
          <div className="form-row"><label>💳 Karta</label><MoneyInput value={form.karta} onChange={(v) => set({ karta: v })} /></div>
          {form.kind === 'safar'
            ? <><div className="form-row"><label>Qayerga</label><input value={form.to} onChange={(e) => set({ to: e.target.value })} placeholder="masalan: Toshkent, Jomiy bozori" /></div><div className="form-row"><label>Izoh</label><input value={form.note} onChange={(e) => set({ note: e.target.value })} /></div></>
            : <><div className="form-row"><label>Qanday mahsulot</label><input value={form.goods} onChange={(e) => set({ goods: e.target.value })} placeholder="masalan: 20 ta balon" /></div><div className="form-row"><label>Qachon keladi</label><input type="date" value={form.expect_date} onChange={(e) => set({ expect_date: e.target.value })} /></div></>}
          {form.err && <div role="alert" className="gm-err">❌ {form.err}</div>}
          <div style={{ display: 'flex', gap: 10 }}><button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setForm(null)}>Bekor qilish</button><button className="btn" style={{ flex: 1 }}>💾 Saqlash</button></div>
        </form></div>
      )}
    </div>
  );
}
