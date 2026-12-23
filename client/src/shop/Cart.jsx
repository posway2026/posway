import { useEffect, useRef, useState } from 'react';
import { call, som } from './shopApi.js';
import { Photo, Qty, Price } from './Shop.jsx';
import Location from './Location.jsx';

const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export default function Cart({ cart, setQty, replace, tab, onDone }) {
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [delivery, setDelivery] = useState('');
  const [address, setAddress] = useState('');
  const [day, setDay] = useState('');
  const [hour, setHour] = useState('');
  const [point, setPoint] = useState(null);
  const [note, setNote] = useState('');
  const id = useRef(uid());
  const seq = useRef(0);

  // Profilda saqlangan manzil o'zi yozilib turadi.
  useEffect(() => {
    call('/profile').then((p) => { setAddress((a) => a || p.address); if (p.lat != null) setPoint((x) => x || { lat: p.lat, lng: p.lng }); }).catch(() => {});
  }, []);

  async function check() {
    const n = ++seq.current;
    if (!cart.length) { setC({ items: [], total: 0 }); return; }
    try {
      const r = await call('/check', { items: cart });
      if (n !== seq.current) return;
      setC(r);
      if (r.removed.length) {
        replace(cart.filter((x) => !r.removed.includes(x.id)));
        setError("Savatdagi ba'zi mahsulotlar endi sotuvda yo'q — olib tashlandi.");
      }
    } catch (e) { if (n === seq.current) setError(e.message); }
  }
  useEffect(() => { const t = setTimeout(check, c ? 250 : 0); return () => clearTimeout(t); }, [cart]);

  const few = c?.hidden && c.items.length < c.min_items;
  const bad = c?.items.some((x) => x.problem);
  const days = c?.pickup || [];
  const hours = days.find((d) => String(d.off) === day)?.hours || [];

  async function send() {
    setBusy(true); setError('');
    try {
      const r = await call('/orders', { items: cart, total: c.total, delivery, address, ...(delivery === 'dastavka' ? point || {} : {}), day, hour, note, uid: id.current });
      onDone(r);
    } catch (e) {
      setError(e.message);
      if (e.cart) setC((o) => ({ ...o, ...e.cart }));
    }
    setBusy(false);
  }

  if (!c) return <main className="note"><p>{error || 'Savat tekshirilmoqda…'}</p></main>;
  if (!cart.length) return <main className="note"><h1>Savat bo'sh</h1><p>{error || "Kerakli qismlarni tanlab, savatga qo'shing."}</p><button type="button" className="b" onClick={() => tab('home')}>Mahsulotlarni ko'rish</button></main>;

  const ready = !bad && !few && (c.hidden || (delivery === 'dastavka' ? address.trim().length >= 5 || point : delivery === 'olib_ketish' && day !== '' && hour !== ''));
  return (
    <main className="cart">
      <h1>Savat</h1>
      {c.items.map((p) => (
        <div className="row" key={p.id}>
          <Photo keys={p.photos} small alt={p.name} />
          <div className="row-t"><span className="nm">{p.name}</span><Price p={p} />{p.problem && <span className="err">{p.problem}</span>}</div>
          <Qty item={p} qty={cart.find((x) => x.id === p.id)?.qty ?? p.qty} onChange={(n) => setQty(p.id, n)} />
        </div>
      ))}
      <div className="sum"><span>Jami</span><b>{c.hidden ? "Do'kon hisoblab beradi" : som(c.total)}</b></div>
      {few && <p className="err">Narxi so'raladigan mahsulot bo'lsa, kamida {c.min_items} xil mahsulot tanlang. Hozir {c.items.length} xil.</p>}

      {c.hidden ? <p>Buyurtmani yuboring: umumiy summa botga keladi. Rozi bo'lsangiz, yetkazib berish yoki olib ketishni o'sha yerda tanlaysiz.</p> : (
        <fieldset>
          <legend>Qanday olasiz?</legend>
          <div className="pick">
            <label className={delivery === 'dastavka' ? 'on' : ''}><input type="radio" name="d" checked={delivery === 'dastavka'} onChange={() => setDelivery('dastavka')} />Dastavka</label>
            <label className={delivery === 'olib_ketish' ? 'on' : ''}><input type="radio" name="d" checked={delivery === 'olib_ketish'} onChange={() => setDelivery('olib_ketish')} />O'zim olib ketaman</label>
          </div>
          {delivery === 'dastavka' && <><label className="lb">Manzil<textarea rows={2} maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Tuman, ko'cha, mo'ljal" /></label><Location point={point} onChange={setPoint} /><p className="sub">Dastavka narxini do'kon alohida aytadi.</p></>}
          {delivery === 'olib_ketish' && (
            <div className="when">
              <label className="lb">Kun<select value={day} onChange={(e) => { setDay(e.target.value); setHour(''); }}><option value="">Tanlang</option>{days.map((d) => <option key={d.off} value={d.off}>{d.day} ({d.date})</option>)}</select></label>
              <label className="lb">Soat<select value={hour} disabled={!day} onChange={(e) => setHour(e.target.value)}><option value="">Tanlang</option>{hours.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select></label>
            </div>
          )}
        </fieldset>
      )}
      <label className="lb">Izoh (shart emas)<textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <button type="button" className="b" disabled={busy || !ready} onClick={send}>{busy ? 'Yuborilmoqda…' : c.hidden ? "Narxini so'rash" : 'Buyurtma berish'}</button>
      {error && <p className="err" role="alert">{error}</p>}
    </main>
  );
}

