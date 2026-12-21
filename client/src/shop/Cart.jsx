import { useEffect, useRef, useState } from 'react';
import { call, tg, signed, som } from './shopApi.js';
import { Photo, Qty, Price } from './Shop.jsx';
import Location from './Location.jsx';

const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export default function Cart({ home, cart, setQty, replace, tab, onDone }) {
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [delivery, setDelivery] = useState('');
  const [address, setAddress] = useState('');
  const [day, setDay] = useState('');
  const [hour, setHour] = useState('');
  const [point, setPoint] = useState(null);
  const [note, setNote] = useState('');
  const [needPhone, setNeedPhone] = useState(false);
  const id = useRef(uid());
  const seq = useRef(0);

  // Profilda saqlangan manzil o'zi yozilib turadi.
  useEffect(() => {
    if (!signed()) return;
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

  async function toBot() {
    setBusy(true); setError('');
    try {
      const { link } = await call('/cart', { items: cart });
      if (tg()?.openTelegramLink) tg().openTelegramLink(link);
      else window.location.href = link;
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  async function send() {
    setBusy(true); setError('');
    try {
      const r = await call('/orders', { items: cart, total: c.total, delivery, address, ...(delivery === 'dastavka' ? point || {} : {}), day, hour, note, uid: id.current });
      onDone(r);
    } catch (e) {
      if (e.need_phone) setNeedPhone(true);
      else setError(e.message);
      if (e.cart) setC((o) => ({ ...o, ...e.cart }));
    }
    setBusy(false);
  }

  function sharePhone() {
    const w = tg();
    setError('');
    if (!w?.requestContact) { setError("Telegram ilovangiz eski. Botga qaytib, «📱 Raqamni yuborish» tugmasini bosing, keyin buyurtma bering."); return; }
    w.requestContact(async (ok, resp) => {
      if (!ok) { setError("Raqam yuborilmadi. Buyurtma uchun telefon raqamingiz kerak."); return; }
      setBusy(true);
      let linked = false;
      if (resp?.response) linked = await call('/link', { contact: resp.response }).then((r) => r.linked).catch(() => false);
      // Raqam botga ham boradi — bot uni o'zi yozib qo'yishini kutamiz.
      for (let i = 0; i < 8 && !linked; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        linked = await call('/me').then((r) => r.linked).catch(() => false);
      }
      setBusy(false);
      if (linked) { setNeedPhone(false); send(); } else setError("Raqam hali yetib kelmadi. Birozdan keyin yana bosing.");
    });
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
      {few && <p className="err">Narxi so'raladigan mol bo'lsa, kamida {c.min_items} xil mahsulot tanlang. Hozir {c.items.length} xil.</p>}

      {!signed() ? (
        <>
          <p>Buyurtma Telegram botda tasdiqlanadi. Savatingiz o'sha yerda tayyor turadi.</p>
          {home.bot ? <button type="button" className="b" disabled={busy || bad || few} onClick={toBot}>Telegramda tasdiqlash</button> : <p className="err">Bot hali ulanmagan. Do'konga qo'ng'iroq qiling: {home.phone}</p>}
        </>
      ) : (
        <>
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
          {needPhone ? (
            <div className="phone"><p>Do'kon siz bilan bog'lanishi uchun telefon raqamingiz kerak.</p><button type="button" className="b" disabled={busy} onClick={sharePhone}>{busy ? 'Kuting…' : 'Raqamni yuborish'}</button></div>
          ) : <button type="button" className="b" disabled={busy || !ready} onClick={send}>{busy ? 'Yuborilmoqda…' : c.hidden ? "Narxini so'rash" : 'Buyurtma berish'}</button>}
        </>
      )}
      {error && <p className="err" role="alert">{error}</p>}
    </main>
  );
}

