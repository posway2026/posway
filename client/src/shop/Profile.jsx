import { useEffect, useState } from 'react';
import { call, signed, som } from './shopApi.js';
import { Arrow } from './icons.jsx';
import Location from './Location.jsx';

const when = (iso) => new Date(iso).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' });
const ymd = (d) => d.split('-').reverse().join('.');
const Items = ({ list }) => <ul>{list.map((x, i) => <li key={i}>{x.name} — {x.qty} {x.unit}</li>)}</ul>;

export default function Profile({ home, go, likes }) {
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const [part, setPart] = useState('');
  const load = () => call('/profile').then(setP).catch((e) => setError(e.message));
  useEffect(() => { if (signed()) load(); }, []);

  const phone = String(home.phone).replace(/[^\d+]/g, '');
  const contact = home.phone && <a className="menu-a" href={`tel:${phone}`}><span>Do'konga qo'ng'iroq</span><span className="sub">{home.phone}</span></a>;
  if (!signed()) {
    return (
      <main className="narrow">
        <h1>Profil</h1>
        <p>Buyurtmalar, qarz va manzilingiz Telegram bot orqali ochiladi.</p>
        {home.bot && <a className="b" href={`https://t.me/${home.bot}?start=magazin`}>Botda ochish</a>}
        <div className="menu">{contact}</div>
      </main>
    );
  }
  if (!p) return <main className="narrow"><h1>Profil</h1><p>{error || 'Yuklanmoqda…'}</p></main>;
  const back = <button type="button" className="link" onClick={() => { setPart(''); load(); window.scrollTo(0, 0); }}>← Profil</button>;

  if (part === 'orders') return <main className="narrow">{back}<Orders /></main>;
  if (part === 'address') return <main className="narrow">{back}<Address p={p} onSaved={(r) => { setP(r); setPart(''); }} /></main>;
  if (part === 'debt') {
    return (
      <main className="narrow">{back}
        <h1>Qarzim</h1>
        <div className="sum"><span>Jami qarz</span><b>{som(p.debt)}</b></div>
        {p.debts.map((d) => (
          <section className="ord" key={d.id}>
            <div className="ord-h"><b>{d.old ? 'Eski qarz' : `Chek #${d.id}`}</b><b>{som(d.left)}</b></div>
            <p className="sub">{when(d.at)}{d.due && <span className={d.late ? 'err' : ''}> · {d.late ? "muddati o'tgan" : 'muddati'}: {ymd(d.due)}</span>}</p>
          </section>
        ))}
        <h2>To'lovlar tarixi</h2>
        {p.payments.length === 0 && <p>Hali to'lov yo'q.</p>}
        {p.payments.map((x, i) => <div className="line" key={i}><span>{when(x.at)} · {x.how}</span><b>{som(x.amount)}</b></div>)}
      </main>
    );
  }
  if (part === 'buys') {
    return (
      <main className="narrow">{back}
        <h1>Xaridlarim</h1>
        {p.purchases.length === 0 && <p>Hali xarid yo'q.</p>}
        {p.purchases.map((x) => <section className="ord" key={x.id}><div className="ord-h"><b>Chek #{x.id}</b><span className="sub">{when(x.at)}</span></div>{x.items.length ? <Items list={x.items} /> : <p className="sub">Mahsulotlar qaytarilgan</p>}<div className="sum"><span>Jami</span><b>{som(x.total)}</b></div></section>)}
      </main>
    );
  }
  if (part === 'returns') {
    return (
      <main className="narrow">{back}
        <h1>Qaytarganlarim</h1>
        {p.returns.length === 0 && <p>Qaytarilgan mol yo'q.</p>}
        {p.returns.map((x, i) => <section className="ord" key={i}><div className="ord-h"><b>Chek #{x.chek}</b><span className="sub">{when(x.at)}</span></div><Items list={x.items} />{x.from_debt > 0 && <div className="line"><span>Qarzdan ayirildi</span><b>{som(x.from_debt)}</b></div>}{x.money > 0 && <div className="line"><span>Pul qaytarildi</span><b>{som(x.money)}</b></div>}</section>)}
      </main>
    );
  }
  const row = (k, t, side) => <button type="button" onClick={() => { setPart(k); window.scrollTo(0, 0); }}><span>{t}</span>{side && <span className="side">{side}</span>}<Arrow /></button>;
  return (
    <main className="narrow">
      <div className="who"><h1>{p.name || 'Mijoz'}</h1><p>{p.phone || "Telefon raqamingiz birinchi buyurtmada so'raladi"}</p></div>
      <div className="menu">
        {row('orders', 'Buyurtmalarim')}
        {row('buys', 'Xaridlarim')}
        {row('debt', "Qarz va to'lovlar", p.debt > 0 ? som(p.debt) : '')}
        {row('returns', 'Qaytarganlarim')}
      </div>
      <div className="menu">
        <button type="button" onClick={() => go({ name: 'likes' })}><span>Yoqtirganlarim</span>{likes.length > 0 && <span className="side">{likes.length}</span>}<Arrow /></button>
        {row('address', 'Yetkazib berish manzili', p.address || (p.lat != null ? 'Lokatsiya bor' : ''))}
      </div>
      <div className="menu">
        {p.linked && <label className="menu-a"><span>Posway va hamkorlar takliflari</span><input type="checkbox" checked={p.ads} onChange={(e) => { const ads = e.target.checked; setP({ ...p, ads }); call('/profile', { ads }).catch((er) => { setP({ ...p, ads: !ads }); setError(er.message); }); }} /></label>}
        {contact}
      </div>
      {error && <p className="err">{error}</p>}
    </main>
  );
}

function Address({ p, onSaved }) {
  const [address, setAddress] = useState(p.address);
  const [point, setPoint] = useState(p.lat != null ? { lat: p.lat, lng: p.lng } : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true);
    try { onSaved(await call('/profile', { address, lat: point?.lat ?? null, lng: point?.lng ?? null })); } catch (e) { setError(e.message); setBusy(false); }
  }
  return (
    <>
      <h1>Yetkazib berish manzili</h1>
      <label className="lb">Manzil<textarea rows={3} maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Tuman, ko'cha, mo'ljal" /></label>
      <Location point={point} onChange={setPoint} />
      <button type="button" className="b" disabled={busy} onClick={save}>Saqlash</button>
      {error && <p className="err">{error}</p>}
    </>
  );
}

function Orders() {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [ask, setAsk] = useState(null);
  const [why, setWhy] = useState('');
  const load = () => call('/orders').then(setList).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  async function cancel(id) {
    try { await call(`/orders/${id}/cancel`, { reason: why }); setAsk(null); setWhy(''); setError(''); load(); } catch (e) { setError(e.message); }
  }
  return (
    <>
      <h1>Buyurtmalarim</h1>
      {error && <p className="err">{error}</p>}
      {!list && !error && <p>Yuklanmoqda…</p>}
      {list?.length === 0 && <p>Hali buyurtma yo'q.</p>}
      {list?.map((o) => (
        <section className="ord" key={o.id}>
          <div className="ord-h"><b>#{o.id}</b><span className={`st st--${o.status}`}>{o.label}</span></div>
          <ul>{o.items.map((it, i) => <li key={i}>{it.name} — {it.qty} {it.unit}</li>)}</ul>
          {o.delivery && <p className="sub">{o.delivery}</p>}
          {o.total !== null && <div className="sum"><span>Jami</span><b>{som(o.total)}</b></div>}
          {o.can_cancel && (ask === o.id ? (
            <><label className="lb">Nega bekor qilasiz?<input value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} /></label>
              <div className="pick"><button type="button" className="b b--red" onClick={() => cancel(o.id)}>Bekor qilish</button><button type="button" className="b b--plain" onClick={() => setAsk(null)}>Yopish</button></div></>
          ) : <button type="button" className="link link--red" onClick={() => setAsk(o.id)}>Buyurtmani bekor qilish</button>)}
        </section>
      ))}
    </>
  );
}
