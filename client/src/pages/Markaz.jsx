import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { BASE } from '../lib/net.js';
import ShopPass from '../components/ShopPass.jsx';
import MarkazAds from '../components/MarkazAds.jsx';
import MoneyInput from '../components/MoneyInput.jsx';

// (2026-12-25) Boshqaruv markazi — Posway sotilgan do'konlar (faqat Posway egasi).
const money = (n) => `${Math.round(Number(n || 0)).toLocaleString('uz-UZ')} so'm`;
const day = (d) => String(d || '').split('-').reverse().join('.');
const ago = (at) => { const m = Math.round((Date.now() - Date.parse(at)) / 60000); return m < 2 ? 'hozir' : m < 60 ? `${m} daqiqa oldin` : m < 1440 ? `${Math.floor(m / 60)} soat oldin` : `${Math.floor(m / 1440)} kun oldin`; };
const status = (s) => (!s.linked ? ['kutmoqda', s.waiting ? 'Ulanish kutilmoqda' : 'Ulanmagan'] : !s.last ? ['kutmoqda', "Hali xabar kelmadi"] : s.online ? ['bor', 'Ishlayapti'] : ['yoq', `Aloqa yo'q, oxirgisi ${ago(s.last.at)}`]);
const dueText = (s) => (s.pay.kind === 'bir' ? 'Bir martalik' : s.due === null ? 'Oylik, muddati yozilmagan' : s.due < 0 ? `Muddati ${-s.due} kun oldin o'tgan` : s.due === 0 ? "To'lovning oxirgi kuni" : `${day(s.pay.until)} gacha (${s.due} kun)`);

function ShopForm({ shop, onSave, onClose }) {
  const [f, setF] = useState({ name: shop?.name || '', owner: shop?.owner || '', phone: shop?.phone || '', note: shop?.note || '', kind: shop?.pay.kind || 'bir', price: String(shop?.pay.price || ''), until: shop?.pay.until || '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault();
    try { await onSave({ name: f.name, owner: f.owner, phone: f.phone, note: f.note, pay: { kind: f.kind, price: Number(f.price) || 0, until: f.until } }); onClose(); } catch (err) { setError(err.message); }
  }
  return (
    <div className="modal-overlay">
      <form className="modal" onSubmit={save}>
        <h3 style={{ marginTop: 0 }}>{shop ? "Do'konni tahrirlash" : "Yangi do'kon"}</h3>
        <div className="form-row"><label>Do'kon nomi</label><input autoFocus value={f.name} maxLength={60} onChange={set('name')} /></div>
        <div className="form-row"><label>Egasi</label><input value={f.owner} maxLength={60} onChange={set('owner')} /></div>
        <div className="form-row"><label>Telefoni</label><input value={f.phone} maxLength={30} inputMode="tel" onChange={set('phone')} /></div>
        <div className="form-row"><label>To'lov turi</label><div className="korik-pick">{[['bir', 'Bir martalik'], ['oylik', 'Muddatli (oylik, yillik)']].map(([k, t]) => <button key={k} type="button" className={`btn ${f.kind === k ? '' : 'secondary'}`} aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{t}</button>)}</div></div>
        <div className="form-row"><label>Narxi</label><MoneyInput value={f.price} onChange={(v) => setF({ ...f, price: v })} /></div>
        {f.kind === 'oylik' && <div className="form-row"><label>Qachongacha to'langan</label><input type="date" value={f.until} onChange={set('until')} /></div>}
        <div className="form-row"><label>Izoh</label><input value={f.note} maxLength={300} onChange={set('note')} /></div>
        {error && <p className="korik-err">{error}</p>}
        <div className="modal-actions" style={{ display: 'flex', gap: 10 }}><button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Yopish</button><button className="btn" style={{ flex: 1 }}>Saqlash</button></div>
      </form>
    </div>
  );
}

function PayForm({ shop, today, onSave, onClose }) {
  const [amount, setAmount] = useState(String(shop.pay.price || ''));
  const [date, setDate] = useState(today);
  const [until, setUntil] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault();
    try { await onSave({ amount: Number(amount) || 0, date, until, note }); onClose(); } catch (err) { setError(err.message); }
  }
  return (
    <div className="modal-overlay">
      <form className="modal" onSubmit={save}>
        <h3 style={{ marginTop: 0 }}>💳 {shop.name}: to'lov oldim</h3>
        <div className="form-row"><label>Summa</label><MoneyInput value={amount} onChange={setAmount} /></div>
        <div className="form-row"><label>Qachon</label><input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></div>
        {shop.pay.kind === 'oylik' && <div className="form-row"><label>Yangi muddat (qachongacha to'landi)</label><input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></div>}
        <div className="form-row"><label>Izoh</label><input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} /></div>
        {error && <p className="korik-err">{error}</p>}
        <div className="modal-actions" style={{ display: 'flex', gap: 10 }}><button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Yopish</button><button className="btn" style={{ flex: 1 }}>Saqlash</button></div>
      </form>
    </div>
  );
}

function CodeBox({ name, code, onClose }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="modal-overlay">
      <div className="modal korik">
        <h3 style={{ marginTop: 0 }}>🔑 {name}: ulanish kodi</h3>
        <ol>
          <li>Kodni nusxa oling.</li>
          <li>Do'konning Posway'ida egasi bo'lib kiring: Sozlamalar → «Posway ko'rik» → «Posway markazi».</li>
          <li>Kodni qo'yib, «Ulash»ni bosing.</li>
        </ol>
        <textarea readOnly rows={4} aria-label="Ulanish kodi" value={code} style={{ width: '100%', wordBreak: 'break-all' }} onFocus={(e) => e.target.select()} />
        <p className="korik-dim">Kod bir marta ishlaydi, 3 kundan keyin eskiradi.</p>
        <div className="korik-pick"><button type="button" className="btn" onClick={() => navigator.clipboard?.writeText(code).then(() => setOk(true)).catch(() => {})}>{ok ? '✅ Nusxa olindi' : '📋 Nusxa olish'}</button><button type="button" className="btn secondary" onClick={onClose}>Yopish</button></div>
      </div>
    </div>
  );
}

export default function Markaz() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [win, setWin] = useState(null); // { t: 'form'|'pay'|'code', s }
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('dokon');
  useEffect(() => {
    const load = () => api.markaz().then(setD).catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);
  const act = async (p) => { const r = await p; setD(r); return r; };
  const click = (p) => act(p).then((r) => { setError(''); return r; }).catch((e) => setError(e.message));
  const code = async (s) => { const r = await click(api.markazCode(s.id)); if (r?.code) setWin({ t: 'code', s, code: btoa(JSON.stringify({ u: new URL(BASE, window.location.origin).href, ...r.code })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }); };
  if (!d) return <div className="card">{error || 'Yuklanmoqda...'}</div>;
  const list = d.shops.filter((s) => `${s.name} ${s.owner} ${s.phone}`.toLowerCase().includes(q.trim().toLowerCase()));
  const open = d.shops.filter((s) => s.sales);
  const bad = d.shops.filter((s) => s.linked && s.last && (!s.online || s.last.problems || s.last.errors)).length;
  const facts = [["Do'konlar", d.shops.length], ['Ishlayapti', d.shops.filter((s) => s.online).length], ["E'tibor kerak", bad], ['Shu oy tushgan pul', money(d.income_month)], ['Jami tushgan pul', money(d.income_all)], ...(open.length ? [[`Bugungi savdo (${open.length} do'kon)`, money(open.reduce((a, s) => a + s.sales.today.total, 0))]] : [])];
  return (
    <div>
      <div className="topbar"><h2 style={{ margin: 0 }}>🖥 Boshqaruv markazi</h2>{tab === 'dokon' && <button type="button" className="btn" onClick={() => setWin({ t: 'form' })}>+ Do'kon</button>}</div>
      <div className="korik-pick">{[['dokon', "🏪 Do'konlar"], ['reklama', '📢 Reklama']].map(([k, t]) => <button key={k} type="button" className={`btn ${tab === k ? '' : 'secondary'}`} aria-pressed={tab === k} onClick={() => setTab(k)}>{t}</button>)}</div>
      <div className="mk-facts">{facts.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
      {error && <p className="korik-err">{error}</p>}
      {tab === 'reklama' && <MarkazAds d={d} act={act} click={click} />}
      {tab === 'dokon' && <>
      {d.shops.length > 5 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Do'kon qidirish" aria-label="Do'kon qidirish" style={{ width: '100%', marginBottom: 12 }} />}
      {d.shops.length === 0 && <div className="card">Hali do'kon yo'q. «+ Do'kon»ni bosib qo'shing, keyin ulanish kodini o'sha do'konga kiriting.</div>}
      <div className="mk-list">
        {list.map((s) => {
          const [st, stText] = status(s);
          return (
            <article className="card mk" key={s.id}>
              <header><h3>{s.name}</h3><span className={`mk-st mk-st--${st}`}>{stText}</span></header>
              {(s.owner || s.phone) && <p>{s.owner} {s.phone && <a href={`tel:${s.phone.replace(/[^\d+]/g, '')}`}>{s.phone}</a>}</p>}
              {s.door && <p className="mk-door">🛠 Ko'rikka ruxsat berilgan {s.url && <a className="btn" href={`${s.url}/korik`} target="_blank" rel="noreferrer">Kirish</a>}</p>}
              {s.last && <p>{s.last.products} mahsulot, {s.last.staff} xodim{s.last.branches > 1 ? `, ${s.last.branches} filial` : ''}. Versiya {s.last.version || 'sinov'}</p>}
              {s.last && (s.last.errors > 0 || s.last.problems > 0) && <p className="korik-err">⚠️ {[s.last.errors > 0 && `bugun ${s.last.errors} xil xato`, s.last.problems > 0 && `hisobda ${s.last.problems} ta belgi`].filter(Boolean).join(', ')}</p>}
              {s.linked && s.last && (s.sales ? <p>Savdo: bugun <b>{money(s.sales.today.total)}</b> ({s.sales.today.count} chek), shu oy <b>{money(s.sales.month.total)}</b></p> : <p className="korik-dim">Savdo summasi yopiq: egasi rozilik bermagan</p>)}
              <p className={s.due !== null && s.due <= 3 ? 'korik-err' : ''}>💳 {dueText(s)}{s.pay.price ? `, narxi ${money(s.pay.price)}` : ''}. To'lagani: <b>{money(s.paid)}</b></p>
              {s.note && <p className="korik-dim">{s.note}</p>}
              {s.payments.length > 0 && <details><summary>To'lovlar ({s.payments.length})</summary><ul>{s.payments.map((p) => <li key={p.id}>{day(p.date)}: {money(p.amount)}{p.note ? `, ${p.note}` : ''} <button type="button" className="mk-x" aria-label={`${day(p.date)} to'lovini o'chirish`} onClick={() => { if (window.confirm(`${day(p.date)} dagi ${money(p.amount)} o'chirilsinmi?`)) click(api.markazPayDelete(s.id, p.id)); }}>O'chirish</button></li>)}</ul></details>}
              <div className="korik-pick">
                <button type="button" className="btn" onClick={() => setWin({ t: 'pay', s })}>💳 To'lov oldim</button>
                <button type="button" className="btn secondary" onClick={() => setWin({ t: 'pass', id: s.id })}>📇 Pasport {s.pass.done}/{s.pass.total}</button>
                <button type="button" className="btn secondary" onClick={() => setWin({ t: 'form', s })}>✏️ Tahrirlash</button>
                <button type="button" className="btn secondary" onClick={() => { if (!s.linked || window.confirm("Bu do'kon ulangan. Yangi kod ishlatilsa, eski ulanish uziladi. Davom etamizmi?")) code(s); }}>🔑 Ulanish kodi</button>
                <button type="button" className="btn danger" onClick={() => { if (window.confirm(`«${s.name}» markazdan o'chirilsinmi? To'lovlar tarixi ham o'chadi. Do'konning o'z Posway'i ishlayveradi.`)) click(api.markazDelete(s.id)); }}>O'chirish</button>
              </div>
            </article>
          );
        })}
      </div>
      </>}
      {win?.t === 'pass' && d.shops.some((s) => s.id === win.id) && <ShopPass shop={d.shops.find((s) => s.id === win.id)} act={act} onClose={() => setWin(null)} />}
      {win?.t === 'form' && <ShopForm shop={win.s} onSave={(b) => act(win.s ? api.markazEdit(win.s.id, b) : api.markazAdd(b))} onClose={() => setWin(null)} />}
      {win?.t === 'pay' && <PayForm shop={win.s} today={d.today} onSave={(b) => act(api.markazPay(win.s.id, b))} onClose={() => setWin(null)} />}
      {win?.t === 'code' && <CodeBox name={win.s.name} code={win.code} onClose={() => setWin(null)} />}
    </div>
  );
}
