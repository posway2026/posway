import { useEffect, useMemo, useRef, useState } from 'react';
import { call, initTelegram, tg, signed, photoUrl, som, loadCart, storeCart, setFilial, startCart } from './shopApi.js';

const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const fix = (n) => Math.round(n * 1000) / 1000;

function Photo({ keys, small, alt }) {
  const [bad, setBad] = useState(false);
  if (!keys?.length || bad) {
    return (
      <div className="ph ph--none" role="img" aria-label="Rasm yo'q">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="12" cy="12" r="3.2" /><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.2 2.2m8.4 8.4 2.2 2.2m0-12.8-2.2 2.2m-8.4 8.4-2.2 2.2" strokeLinecap="round" /></svg>
      </div>
    );
  }
  return <div className="ph"><img src={photoUrl(keys[0], small)} alt={alt} loading="lazy" onError={() => setBad(true)} /></div>;
}

function Qty({ item, qty, onChange }) {
  const [text, setText] = useState(String(qty));
  useEffect(() => { setText(String(qty)); }, [qty]);
  const commit = () => {
    const n = fix(Number(String(text).replace(',', '.')));
    if (n > 0) onChange(item.unit === 'dona' ? Math.ceil(n) : n);
    else setText(String(qty));
  };
  return (
    <div className="qty">
      <button type="button" aria-label="Kamaytirish" onClick={() => onChange(fix(qty - 1))}>−</button>
      <input aria-label="Soni" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      <button type="button" aria-label="Ko'paytirish" onClick={() => onChange(fix(qty + 1))}>+</button>
    </div>
  );
}

const Price = ({ p }) => (p.price === null ? <span className="price price--ask">Narxi so'raladi</span> : <span className="price">{som(p.price)}</span>);

export default function Shop() {
  const [home, setHome] = useState(null);
  const [fatal, setFatal] = useState('');
  const [cart, setCart] = useState([]);
  const [view, setView] = useState('list'); // list | cart | orders | done
  const [open, setOpen] = useState(null);
  const [done, setDone] = useState(null);

  async function loadHome(first) {
    setFatal('');
    try {
      const h = await call('/home');
      setFilial(h.filial);
      document.title = `${h.name} — onlayn magazin`;
      let c = loadCart(h.filial);
      if (first && startCart) {
        const s = await call(`/cart/${startCart}`).catch(() => null);
        if (s) { c = s.items; setView('cart'); storeCart(h.filial, c); }
      }
      setCart(c);
      setHome(h);
    } catch (e) {
      setFatal(e.message);
    }
  }
  useEffect(() => { initTelegram().then(() => loadHome(true)); }, []);

  function setQty(id, qty) {
    setCart((old) => {
      const next = qty <= 0 ? old.filter((x) => x.id !== id) : old.some((x) => x.id === id) ? old.map((x) => (x.id === id ? { id, qty } : x)) : [...old, { id, qty }];
      storeCart(home.filial, next);
      return next;
    });
  }

  // Telegram'ning «Orqaga» tugmasi.
  const back = open ? () => setOpen(null) : view !== 'list' ? () => setView('list') : null;
  useEffect(() => {
    const b = tg()?.BackButton;
    if (!b || !back) { try { b?.hide(); } catch { /* eski versiya */ } return undefined; }
    b.show();
    b.onClick(back);
    return () => b.offClick(back);
  });

  if (fatal) return <main className="note"><h1>Magazin ochilmadi</h1><p>{fatal}</p><button type="button" className="b" onClick={() => loadHome(true)}>Qaytadan urinish</button></main>;
  if (!home) return <main className="note"><p>Magazin ochilmoqda…</p></main>;

  const phone = String(home.phone).replace(/[^\d+]/g, '');
  return (
    <>
      <header className="top">
        <button type="button" className="brand" onClick={() => { setView('list'); setOpen(null); }}>
          {home.logo && <img src={home.logo} alt="" />}
          <span>{home.name}</span>
        </button>
        {signed() && home.me?.linked && <button type="button" className="link" onClick={() => setView('orders')}>Buyurtmalarim</button>}
        {!signed() && phone && <a className="link" href={`tel:${phone}`}>{home.phone}</a>}
      </header>

      <div hidden={view !== 'list'}>
        <Catalog home={home} cart={cart} setQty={setQty} onOpen={setOpen} key={home.filial}
          onBranch={(id) => { setFilial(id); setHome(null); loadHome(false); }} />
      </div>
      {view === 'cart' && <Cart home={home} cart={cart} setQty={setQty} replace={(c) => { setCart(c); storeCart(home.filial, c); }} onBack={() => setView('list')}
        onDone={(r) => { setDone(r); setCart([]); storeCart(home.filial, []); setHome({ ...home, me: { ...home.me, linked: true } }); setView('done'); }} />}
      {view === 'orders' && <Orders onBack={() => setView('list')} />}
      {view === 'done' && (
        <main className="note">
          <h1>Buyurtma #{done.id} {done.status === 'pricing' ? 'yuborildi' : 'qabul qilindi'}</h1>
          <p>{done.status === 'pricing' ? "Do'kon narxni hisoblab, umumiy summani botga yuboradi. Rozi bo'lsangiz, o'sha yerda tasdiqlaysiz." : "Tafsilotlar botga yuborildi. Do'kon siz bilan bog'lanadi."}</p>
          <button type="button" className="b" onClick={() => setView('orders')}>Buyurtmalarim</button>
          <button type="button" className="b b--plain" onClick={() => setView('list')}>Magazinga qaytish</button>
        </main>
      )}

      {view === 'list' && cart.length > 0 && !open && <button type="button" className="cartbar" onClick={() => setView('cart')}><span>Savatni ochish</span><b>{cart.length} xil</b></button>}
      {open && <Sheet p={open} qty={cart.find((x) => x.id === open.id)?.qty || 0} setQty={setQty} onClose={() => setOpen(null)} onCart={() => { setOpen(null); setView('cart'); }} />}
    </>
  );
}

function Catalog({ home, cart, setQty, onOpen, onBranch }) {
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [car, setCar] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const page = useRef(0);

  async function load(more) {
    const n = ++seq.current;
    page.current = more ? page.current + 1 : 0;
    setBusy(true);
    setError('');
    try {
      const r = await call(`/products?${new URLSearchParams({ q, type, car, page: page.current })}`);
      if (n !== seq.current) return;
      setData((old) => (more && old ? { ...r, items: [...old.items, ...r.items.filter((x) => !old.items.some((y) => y.id === x.id))] } : r));
    } catch (e) {
      if (n === seq.current) { setError(e.message); if (more) page.current -= 1; }
    } finally {
      if (n === seq.current) setBusy(false);
    }
  }
  useEffect(() => { const t = setTimeout(() => load(false), q ? 300 : 0); return () => clearTimeout(t); }, [q, type, car]);

  const inCart = useMemo(() => new Map(cart.map((x) => [x.id, x.qty])), [cart]);
  return (
    <main className="cat">
      <div className="find">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Qism nomi yoki mashina" aria-label="Qidirish" enterKeyHint="search" />
      </div>
      <div className="filters">
        {home.filiallar.length > 1 && <select aria-label="Filial" value={home.filial} onChange={(e) => onBranch(Number(e.target.value))}>{home.filiallar.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>}
        {home.cars.length > 1 && <select aria-label="Mashina" value={car} onChange={(e) => setCar(e.target.value)}><option value="">Hamma mashina</option>{home.cars.map((x) => <option key={x}>{x}</option>)}</select>}
        {home.types.length > 1 && <select aria-label="Turi" value={type} onChange={(e) => setType(e.target.value)}><option value="">Hamma turi</option>{home.types.map((x) => <option key={x}>{x}</option>)}</select>}
      </div>
      {error && <p className="err">{error} <button type="button" className="link" onClick={() => load(false)}>Qaytadan</button></p>}
      {data && data.items.length === 0 && !busy && <p className="empty">{q || type || car ? "Bunday mahsulot topilmadi. Boshqacha yozib ko'ring." : "Hozircha mahsulot qo'yilmagan."}</p>}
      {!data && !error && <p className="empty">Yuklanmoqda…</p>}
      <div className="grid">
        {data?.items.map((p) => (
          <article className={`card${p.in_stock ? '' : ' card--out'}`} key={p.id}>
            <button type="button" className="card-open" onClick={() => onOpen(p)}>
              <Photo keys={p.photos} small alt={p.name} />
              <span className="nm">{p.name}</span>
              <span className="sub">{[p.type, p.brand].filter(Boolean).join(' · ')}</span>
              <Price p={p} />
            </button>
            {!p.in_stock ? <span className="out">Tugagan</span>
              : inCart.has(p.id) ? <Qty item={p} qty={inCart.get(p.id)} onChange={(n) => setQty(p.id, n)} />
                : <button type="button" className="add" onClick={() => setQty(p.id, 1)}>Savatga</button>}
          </article>
        ))}
      </div>
      {data?.more && <button type="button" className="b b--plain more" disabled={busy} onClick={() => load(true)}>{busy ? 'Yuklanmoqda…' : "Yana ko'rsatish"}</button>}
    </main>
  );
}

function Sheet({ p, qty, setQty, onClose, onCart }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, []);
  return (
    <div className="shade" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={p.name} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="x" aria-label="Yopish" onClick={onClose}>×</button>
        <div className="slides">{p.photos.length ? p.photos.map((k) => <Photo key={k} keys={[k]} alt={p.name} />) : <Photo keys={[]} />}</div>
        {p.photos.length > 1 && <p className="sub">{p.photos.length} ta rasm — yon tomonga suring</p>}
        <h2>{p.name}</h2>
        <dl>
          {p.type && <><dt>Turi</dt><dd>{p.type}</dd></>}
          {p.brand && <><dt>Brend</dt><dd>{p.brand}</dd></>}
          {p.cars && <><dt>Mashina</dt><dd>{p.cars}</dd></>}
          <dt>Holati</dt><dd>{p.in_stock ? "Do'konda bor" : 'Tugagan'}</dd>
        </dl>
        <div className="buy">
          <div><Price p={p} />{p.price !== null && <small> / {p.unit}</small>}</div>
          {p.in_stock && (qty > 0 ? <Qty item={p} qty={qty} onChange={(n) => setQty(p.id, n)} /> : <button type="button" className="b" onClick={() => setQty(p.id, 1)}>Savatga</button>)}
        </div>
        {qty > 0 && <button type="button" className="b" onClick={onCart}>Savatni ochish</button>}
      </div>
    </div>
  );
}

function Cart({ home, cart, setQty, replace, onBack, onDone }) {
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [delivery, setDelivery] = useState('');
  const [address, setAddress] = useState('');
  const [day, setDay] = useState('');
  const [hour, setHour] = useState('');
  const [note, setNote] = useState('');
  const [needPhone, setNeedPhone] = useState(false);
  const id = useRef(uid());
  const seq = useRef(0);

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
      const r = await call('/orders', { items: cart, total: c.total, delivery, address, day, hour, note, uid: id.current });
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
  if (!cart.length) return <main className="note"><h1>Savat bo'sh</h1><p>{error || "Kerakli qismlarni tanlab, savatga qo'shing."}</p><button type="button" className="b" onClick={onBack}>Mahsulotlarni ko'rish</button></main>;

  const ready = !bad && !few && (c.hidden || (delivery === 'dastavka' ? address.trim().length >= 5 : delivery === 'olib_ketish' && day !== '' && hour !== ''));
  return (
    <main className="cart">
      <button type="button" className="link" onClick={onBack}>← Yana tanlash</button>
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
              {delivery === 'dastavka' && <><label className="lb">Manzil<textarea rows={2} maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Tuman, ko'cha, mo'ljal" /></label><p className="sub">Dastavka narxini do'kon alohida aytadi.</p></>}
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

function Orders({ onBack }) {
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
    <main className="cart">
      <button type="button" className="link" onClick={onBack}>← Magazin</button>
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
    </main>
  );
}
