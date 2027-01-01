import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';
import { som } from '../lib/som.js';
import { listQueue } from '../lib/offlineSales.js';
import { ListExportButtons } from '../lib/listExport.jsx';

// (2027-01-01) 🚀 ISH BOSHLASH KUNI (server/lib/workStart.js). Hamma yuk, qarz va pul
// kiritib bo'lingach bir marta bosiladi: foyda 0 dan, qolgan hamma narsa joyida.
const two = (v) => String(v).padStart(2, '0');
export const when = (iso) => { const d = new Date(iso); return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`; };

const MINUS = "Ta'minotchilarga qarzim";

// Varaq qatorlari: [nomi, summa, belgisi, izoh]
function rowsOf(s) {
  return [
    ["Do'kondagi mahsulot (tan narxda)", s.stock, '', `${s.types} xil`],
    ...s.cash.map((c) => [c.name, c.amount, '+', c.amount !== c.drawer ? `${som(c.amount - c.drawer)} mahsulotga berilgan` : '']),
    ['Mijozlar qarzi', s.customer_debt, '+', `${s.customers.length} ta mijoz`],
    ...(s.delivery ? [["Dastavkada kutilayotgan pul", s.delivery, '+', '']] : []),
    ...(s.prepaid_total ? [["Ta'minotchida turgan pulim", s.prepaid_total, '+', `${s.prepaid.length} ta ta'minotchi`]] : []),
    [MINUS, s.supplier_debt, '−', `${s.suppliers.length} ta ta'minotchi`],
  ];
}

function sheetList(started) {
  const s = started.statement;
  const line = (group) => (x) => [group, x.name, som(x.amount)];
  return {
    title: "Boshlanish varag'i",
    subtitle: `Ish boshlangan: ${when(started.at)}`,
    columns: [{ label: "Bo'lim" }, { label: 'Nomi' }, { label: "Summa, so'm", align: 'right' }],
    rows: [
      ['Mahsulot', `${s.types} xil, tan narxda`, som(s.stock)],
      ...s.cash.map(line('Pul')),
      ...s.customers.map(line('Mijoz qarzi')),
      ...(s.delivery ? [['Dastavka', "To'lovi kutilmoqda", som(s.delivery)]] : []),
      ...s.prepaid.map(line("Ta'minotchida pulim")),
      ...s.suppliers.map((x) => ["Ta'minotchiga qarzim", x.name, `-${som(x.amount)}`]),
    ],
    totals: ['Sof boyligim', '', som(s.net)],
  };
}

export default function WorkStartSettings() {
  const [data, setData] = useState(null);
  const [actual, setActual] = useState({});
  const [ask, setAsk] = useState(null); // 'start' | 'cancel'
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const waiting = listQueue().length;

  async function load() {
    try {
      const d = await api.workStart();
      setData(d);
      setActual(Object.fromEntries(d.now.cash.map((c) => [c.key, c.drawer >= 0 ? String(c.drawer) : ''])));
    } catch (e) { setErr(e.message); }
  }
  useEffect(() => { load(); }, []);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      if (ask === 'start') await api.workStartSet({ password, actual, seen: data.seen });
      else await api.workStartCancel(password);
      setAsk(null);
      await load();
    } catch (e2) {
      if (/qayta ko'rib chiqing/.test(e2.message)) { setAsk(null); await load(); }
      setErr(e2.message);
    }
    setPassword('');
    setBusy(false);
  }

  const modal = ask && (
    <div className="modal-overlay" style={{ zIndex: 210 }}>
      <form className="modal" style={{ maxWidth: 520 }} onSubmit={submit}>
        <h3 style={{ marginTop: 0 }}>{ask === 'start' ? '🚀 Ish boshlansinmi?' : '↩️ Bekor qilinsinmi?'}</h3>
        <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 14 }}>
          {ask === 'start'
            ? "Foyda, savdo va xarajat shu paytdan 0 dan hisoblanadi. Mahsulot, pul va qarzlar joyida qoladi, oldingi cheklar arxivga o'tadi."
            : "Oldingi savdo va foyda yana umumiy hisobga qo'shiladi. Boshlanish varag'i o'chadi, kerak bo'lsa avval chop eting."}
        </div>
        <div className="form-row">
          <label>Parolingiz</label>
          <input autoFocus type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {err && <div style={{ color: 'var(--red)', fontWeight: 700, marginBottom: 10 }}>❌ {err}</div>}
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={busy} onClick={() => { setAsk(null); setErr(''); setPassword(''); }}>Yo'q, qaytish</button>
          <button className={`btn${ask === 'cancel' ? ' danger' : ''}`} style={{ flex: 1 }} disabled={busy || !password}>{busy ? '⏳ Bajarilmoqda...' : ask === 'start' ? 'Ha, boshlash' : 'Ha, bekor qilish'}</button>
        </div>
      </form>
    </div>
  );

  if (!data) return <div className="card" style={{ maxWidth: 820 }}>{err ? `❌ ${err}` : 'Yuklanmoqda...'}</div>;

  if (data.started) {
    const a = rowsOf(data.started.statement);
    const b = new Map(rowsOf(data.now).map((r) => [r[0], r[1]]));
    const names = [...new Set([...a.map((r) => r[0]), ...b.keys()])];
    const signed = (x, v) => `${v && x === MINUS ? '− ' : ''}${som(v || 0)}`;
    const was = new Map(a.map((r) => [r[0], r[1]]));
    return (
      <div className="card" style={{ maxWidth: 820 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>Ish boshlangan: {when(data.started.at)}</h3>
          <ListExportButtons getData={() => sheetList(data.started)} />
        </div>
        <table className="xl-table xl-flat ws-table">
          <thead><tr><th className="xl-grow">Nima</th><th className="xl-r">Boshlaganda</th><th className="xl-r">Hozir</th></tr></thead>
          <tbody>
            {names.map((x) => <tr key={x}><td>{x}</td><td className="xl-r">{signed(x, was.get(x))}</td><td className="xl-r">{signed(x, b.get(x))}</td></tr>)}
            <tr className="ps-total"><td>Sof boyligim</td><td className="xl-r">{som(data.started.statement.net)}</td><td className="xl-r">{som(data.now.net)}</td></tr>
          </tbody>
        </table>
        <p style={{ fontSize: 16, color: 'var(--text-dim)' }}>Oldingi cheklar: <Link to="/hisobotlar">Hisobotlar</Link> → «Arxiv». Chekni raqami yoki shtrix-kodi bilan topib, qaytarsa ham bo'ladi.</p>
        {data.started.undo_until && (
          <>
            <button type="button" className="btn secondary" onClick={() => { setErr(''); setAsk('cancel'); }}>Adashib bosilgan bo'lsa, bekor qilish</button>
            <p style={{ fontSize: 15, color: 'var(--text-dim)', margin: '8px 0 0' }}>{`Bekor qilish ${when(data.started.undo_until)} gacha ishlaydi, keyin yopiladi.`}</p>
          </>
        )}
        {modal}
      </div>
    );
  }

  const s = data.now;
  const cashNow = s.cash.reduce((x, c) => x + (Number(actual[c.key]) || 0) + (c.amount - c.drawer), 0);
  const empty = s.cash.some((c) => actual[c.key] === '' || actual[c.key] === undefined);
  return (
    <div className="card" style={{ maxWidth: 820 }}>
      <p style={{ marginTop: 0, fontSize: 17 }}>Hamma mahsulot, qarz va pul kiritib bo'lingach, do'kon yopilgan paytda <b>bir marta</b> bosiladi. Raqamlarni haqiqiy hisob bilan solishtiring.</p>
      {data.warnings.length > 0 && (
        <div className="clean-box is-del">
          <b>⚠️ Avval shularni ko'rib chiqing:</b>
          <ul>{data.warnings.map((w) => <li key={w.text}><Link to={w.to}>{w.text}</Link>{w.sample && <span style={{ display: 'block', fontSize: 15, color: 'var(--text-dim)' }}>{w.sample}</span>}</li>)}</ul>
        </div>
      )}
      <div className="ps-row"><span>Do'kondagi mahsulot (tan narxda)<small>{s.types} xil</small></span><b>{som(s.stock)}</b></div>
      <h3 style={{ margin: '18px 0 4px' }}>Pulni sanab yozing</h3>
      {s.cash.map((c) => (
        <div className="ps-row ws-cash" key={c.key}>
          <label htmlFor={`ws-${c.key}`}>{c.name}<small>Posway'da {som(c.drawer)}</small></label>
          <MoneyInput id={`ws-${c.key}`} value={actual[c.key] ?? ''} onChange={(v) => setActual({ ...actual, [c.key]: v })} />
        </div>
      ))}
      <h3 style={{ margin: '18px 0 4px' }}>Qarzlar</h3>
      <div className="ps-row"><span>Mijozlar qarzi<small><Link to="/mijozlar">{s.customers.length} ta mijoz</Link></small></span><b>+ {som(s.customer_debt)}</b></div>
      {s.delivery > 0 && <div className="ps-row"><span>Dastavkada kutilayotgan pul</span><b>+ {som(s.delivery)}</b></div>}
      {s.prepaid_total > 0 && <div className="ps-row"><span>Ta'minotchida turgan pulim</span><b>+ {som(s.prepaid_total)}</b></div>}
      <div className="ps-row"><span>Ta'minotchilarga qarzim<small><Link to="/taminotchilar">{s.suppliers.length} ta ta'minotchi</Link></small></span><b>− {som(s.supplier_debt)}</b></div>
      <div className="ps-row ps-real"><span>Sof boyligim</span><b>{som(s.net - s.cash_total + cashNow)}</b></div>
      <div className="clean-box is-keep" style={{ marginTop: 14 }}><b>✅ Joyida qoladi:</b> mahsulot, tan narx, pul, qarzlar, cheklar.</div>
      <div className="clean-box ws-zero"><b>0 dan boshlanadi:</b> foyda, savdo, xarajat.</div>
      {waiting > 0 && <div style={{ color: 'var(--red)', fontWeight: 700, margin: '12px 0' }}>⚠️ Shu qurilmada {waiting} ta internetsiz chek hali yuborilmagan. Avval ular yuborilsin.</div>}
      {err && !ask && <div style={{ color: 'var(--red)', fontWeight: 700, margin: '12px 0' }}>❌ {err}</div>}
      <button type="button" className="btn" style={{ width: '100%', minHeight: 56, fontSize: 18, marginTop: 8 }} disabled={empty || waiting > 0} onClick={() => { setErr(''); setAsk('start'); }}>🚀 Ish boshlash</button>
      {modal}
    </div>
  );
}
