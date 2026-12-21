import { useEffect, useRef, useState } from 'react';
import { call, initTelegram, tg, signed, photoUrl, som, loadCart, storeCart, loadLikes, storeLikes, cachedHome, cacheHome, isSynced, markSynced, setFilial, startCart, startAt } from './shopApi.js';
import { HomeIcon, GridIcon, CartIcon, UserIcon, HeartIcon, SearchIcon, Arrow, PartIcon } from './icons.jsx';
import Cart from './Cart.jsx';
import Profile from './Profile.jsx';

const fix = (n) => Math.round(n * 1000) / 1000;
const TABS = [['home', 'Asosiy', HomeIcon], ['catalog', 'Katalog', GridIcon], ['cart', 'Savat', CartIcon], ['profile', 'Profil', UserIcon]];

export function Photo({ keys, small, alt }) {
  const [bad, setBad] = useState(false);
  if (!keys?.length || bad) return <div className="ph ph--none" role="img" aria-label="Rasm yo'q"><PartIcon /></div>;
  return <div className="ph"><img src={photoUrl(keys[0], small)} alt={alt} loading="lazy" onError={() => setBad(true)} /></div>;
}

export function Qty({ item, qty, onChange }) {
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

export const Price = ({ p }) => (p.price === null ? <span className="price price--ask">Narxi so'raladi</span>
  : <span className="price">{som(p.price)}{p.old_price && <s>{som(p.old_price)}</s>}</span>);

function openLink(url) {
  const w = tg();
  if (/^https?:\/\/(t\.me|telegram\.me)\//i.test(url) && w?.openTelegramLink) w.openTelegramLink(url);
  else if (w?.openLink) w.openLink(url);
  else window.open(url, '_blank', 'noopener');
}

export default function Shop() {
  const [home, setHome] = useState(cachedHome);
  const [live, setLive] = useState(false);
  const [fatal, setFatal] = useState('');
  const [cart, setCart] = useState([]);
  const [likes, setLikes] = useState([]);
  const [nav, setNav] = useState([{ name: 'home' }]);
  const [, redraw] = useState(0);
  const ready = useRef(false);
  const early = useRef(false); // server javobidan oldin bosilgan bo'lsa — yo'qolmaydi
  const scroll = useRef([]);
  const top = nav[nav.length - 1];

  async function loadHome(first) {
    setFatal('');
    try {
      const h = await call('/home');
      setFilial(h.filial);
      document.title = `${h.name} — onlayn magazin`;
      let c = loadCart(h.filial);
      let l = loadLikes(h.filial);
      if (h.saved) {
        // Birinchi marta telefondagi va serverdagisi qo'shiladi, keyin server asosiy.
        if (isSynced(h.filial)) { c = h.saved.items; l = h.saved.likes; } else {
          c = [...h.saved.items, ...c.filter((x) => !h.saved.items.some((y) => y.id === x.id))];
          l = [...new Set([...h.saved.likes, ...l])];
          markSynced(h.filial);
        }
      }
      if (first && startCart) {
        const s = await call(`/cart/${startCart}`).catch(() => null);
        if (s) { c = s.items; setNav([{ name: 'cart' }]); }
      } else if (first && startAt === 'savat') setNav([{ name: 'cart' }]);
      else if (first && startAt === 'like') { window.history.pushState({ n: 1 }, ''); setNav([{ name: 'home' }, { name: 'likes' }]); }
      const keep = early.current;
      early.current = false;
      setCart((cur) => (keep ? [...c.filter((x) => !cur.some((y) => y.id === x.id)), ...cur] : c));
      setLikes((cur) => (keep ? [...new Set([...cur, ...l])] : l));
      setHome(h);
      cacheHome(h);
      ready.current = true;
      setLive(true);
    } catch (e) {
      setFatal(e.message);
    }
  }
  useEffect(() => { initTelegram(() => redraw((n) => n + 1)); loadHome(true); }, []);

  // Savat va yoqtirganlar: telefonga darrov, serverga biroz kutib yoziladi.
  const pending = useRef(null);
  useEffect(() => {
    if (!ready.current || !home) return undefined;
    storeCart(home.filial, cart);
    storeLikes(home.filial, likes);
    if (!signed()) return undefined;
    pending.current = { items: cart, likes };
    const t = setTimeout(() => { const body = pending.current; pending.current = null; if (body) call('/state', body).catch(() => {}); }, 900);
    return () => clearTimeout(t);
  }, [cart, likes]);
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden' && pending.current) { call('/state', pending.current, { keepalive: true }).catch(() => {}); pending.current = null; } };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, []);

  function setQty(id, qty) {
    if (!ready.current) early.current = true;
    setCart((old) => (qty <= 0 ? old.filter((x) => x.id !== id) : old.some((x) => x.id === id) ? old.map((x) => (x.id === id ? { id, qty } : x)) : [...old, { id, qty }]));
  }
  const like = (id) => { if (!ready.current) early.current = true; setLikes((old) => (old.includes(id) ? old.filter((x) => x !== id) : [id, ...old])); };

  // Sahifalar ustma-ust ochiladi; «orqaga» (telefon yoki Telegram) bittasini yopadi.
  function go(screen) {
    scroll.current.push(window.scrollY);
    window.history.pushState({ n: nav.length }, '');
    setNav([...nav, screen]);
    if (screen.name !== 'product') window.scrollTo(0, 0);
  }
  const back = () => window.history.back();
  useEffect(() => {
    const pop = () => setNav((n) => {
      if (n.length < 2) return n;
      const y = scroll.current.pop() || 0;
      requestAnimationFrame(() => window.scrollTo(0, y));
      return n.slice(0, -1);
    });
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  const tab = (name) => { scroll.current = []; setNav([{ name }]); window.scrollTo(0, 0); };
  useEffect(() => {
    const b = tg()?.BackButton;
    if (!b) return undefined;
    if (nav.length < 2) { b.hide(); return undefined; }
    b.show();
    b.onClick(back);
    return () => b.offClick(back);
  });

  if (fatal && !home) return <main className="note"><h1>Magazin ochilmadi</h1><p>{fatal}</p><button type="button" className="b" onClick={() => loadHome(true)}>Qaytadan urinish</button></main>;
  if (!home) return <main className="note"><p>Magazin ochilmoqda…</p></main>;

  function openBanner(b) {
    if (b.kind === 'url') openLink(b.value);
    else if (b.kind === 'product') call('/list', { ids: [Number(b.value)] }).then((r) => { if (r.items[0]) go({ name: 'product', p: r.items[0] }); }).catch(() => {});
    else if (b.kind === 'sale') go({ name: 'list', title: 'Chegirmalar', filter: { sale: '1' } });
    else if (b.kind === 'search') go({ name: 'list', title: b.value, filter: { q: b.value } });
    else if (['car', 'brand', 'type'].includes(b.kind)) go({ name: 'list', title: b.value, filter: { [b.kind]: b.value } });
  }
  const ctx = { home, cart, likes, setQty, like, go, back, tab, live, openBanner };
  // Mahsulot oynasi ostida oldingi sahifa ko'rinib turadi.
  const under = nav.filter((x) => x.name !== 'product').pop();
  const root = nav[0].name;
  return (
    <>
      <div hidden={under.name !== 'home'}><Home {...ctx} onBranch={(id) => { ready.current = false; setFilial(id); setLive(false); setHome(null); tab('home'); loadHome(false); }} /></div>
      {under.name === 'catalog' && <Catalog {...ctx} />}
      {under.name === 'list' && <ListPage key={JSON.stringify(under.filter)} {...ctx} title={under.title} filter={under.filter} focus={under.focus} />}
      {under.name === 'likes' && <Likes {...ctx} />}
      {under.name === 'cart' && <Cart {...ctx} replace={setCart} onDone={(r) => { setCart([]); pending.current = null; setHome({ ...home, me: { ...home.me, linked: true } }); setNav([{ name: 'done', r }]); window.scrollTo(0, 0); }} />}
      {under.name === 'profile' && <Profile {...ctx} />}
      {under.name === 'done' && (
        <main className="note">
          <h1>Buyurtma #{under.r.id} {under.r.status === 'pricing' ? 'yuborildi' : 'qabul qilindi'}</h1>
          <p>{under.r.status === 'pricing' ? "Do'kon narxni hisoblab, umumiy summani botga yuboradi. Rozi bo'lsangiz, o'sha yerda tasdiqlaysiz." : "Tafsilotlar botga yuborildi. Do'kon siz bilan bog'lanadi."}</p>
          <button type="button" className="b" onClick={() => tab('profile')}>Buyurtmalarim</button>
          <button type="button" className="b b--plain" onClick={() => tab('home')}>Magazinga qaytish</button>
        </main>
      )}
      {top.name === 'product' && <Sheet p={top.p} {...ctx} />}
      <nav className="tabs" aria-label="Bo'limlar">
        {TABS.map(([k, t, Icon]) => (
          <button key={k} type="button" className={root === k ? 'on' : ''} aria-current={root === k ? 'page' : undefined} onClick={() => tab(k)}>
            <span className="ti"><Icon />{k === 'cart' && cart.length > 0 && <b>{cart.length}</b>}</span>{t}
          </button>
        ))}
      </nav>
    </>
  );
}

function Card({ p, cart, likes, setQty, like, go }) {
  const qty = cart.find((x) => x.id === p.id)?.qty;
  const on = likes.includes(p.id);
  return (
    <article className={`card${p.in_stock ? '' : ' card--out'}`}>
      <button type="button" className="card-open" onClick={() => go({ name: 'product', p })}>
        <Photo keys={p.photos} small alt={p.name} />
        <Price p={p} />
        <span className="nm">{p.name}</span>
        <span className="sub">{[p.type, p.brand].filter(Boolean).join(' · ')}</span>
      </button>
      {p.sale > 0 && <span className="pct">−{p.sale}%</span>}
      <button type="button" className={`heart${on ? ' on' : ''}`} aria-pressed={on} aria-label={on ? 'Yoqtirganlardan olish' : "Yoqtirganlarga qo'shish"} onClick={() => like(p.id)}><HeartIcon on={on} /></button>
      {!p.in_stock ? <span className="out">Tugagan</span>
        : qty ? <Qty item={p} qty={qty} onChange={(n) => setQty(p.id, n)} />
          : <button type="button" className="add" onClick={() => setQty(p.id, 1)}>Savatga</button>}
    </article>
  );
}
const Grid = ({ items, ...ctx }) => <div className="grid">{items.map((p) => <Card key={p.id} p={p} {...ctx} />)}</div>;

function Banners({ list, onOpen }) {
  const box = useRef(null);
  const touched = useRef(false);
  const [i, setI] = useState(0);
  useEffect(() => {
    if (list.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const t = setInterval(() => {
      const el = box.current;
      if (!el || !el.offsetParent || touched.current || document.hidden) return;
      const next = (Math.round(el.scrollLeft / el.clientWidth) + 1) % list.length;
      el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
    }, 5000);
    return () => clearInterval(t);
  }, [list.length]);
  return (
    <section className="banners" aria-label="Aksiyalar">
      <div className="ban-box" ref={box} onPointerDown={() => { touched.current = true; }} onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {list.map((b) => {
          const inside = (
            <>
              {b.photo && <img src={photoUrl(b.photo)} alt={b.title || 'Reklama'} />}
              {(b.title || b.text) && <span className={`ban-t${b.photo ? ' ban-t--pic' : ''}`}>{b.title && <b>{b.title}</b>}{b.text && <span>{b.text}</span>}</span>}
            </>
          );
          return <div className="ban" key={b.id}>{b.kind === 'none' ? <div className="ban-in">{inside}</div> : <button type="button" className="ban-in" onClick={() => onOpen(b)}>{inside}</button>}</div>;
        })}
      </div>
      {list.length > 1 && <div className="dots" aria-hidden="true">{list.map((b, n) => <i key={b.id} className={n === i ? 'on' : ''} />)}</div>}
    </section>
  );
}

function Home(ctx) {
  const { home, likes, go, onBranch, openBanner } = ctx;
  const [more, setMore] = useState({ items: [], page: 0, more: null });
  const [busy, setBusy] = useState(false);
  useEffect(() => { setMore({ items: [], page: 0, more: null }); }, [home.products]);
  async function next() {
    setBusy(true);
    try {
      const page = more.page + 1;
      const r = await call(`/products?page=${page}`);
      setMore((o) => ({ page, more: r.more, items: [...o.items, ...r.items] }));
    } catch { /* tugma qoladi, yana bosadi */ }
    setBusy(false);
  }
  const items = [...home.products.items, ...more.items.filter((x) => !home.products.items.some((y) => y.id === x.id))];
  return (
    <main className="home">
      <header className="hero">
        <div className="brand">
          {home.logo && <img src={home.logo} alt="" />}
          <span>{home.name}</span>
          {home.filiallar.length > 1 && <select aria-label="Filial" value={home.filial} onChange={(e) => onBranch(Number(e.target.value))}>{home.filiallar.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>}
        </div>
        <div className="find">
          <button type="button" className="find-b" onClick={() => go({ name: 'list', title: 'Qidirish', filter: {}, focus: true })}><SearchIcon />Mahsulot qidirish</button>
          <button type="button" className="round" aria-label={`Yoqtirganlar: ${likes.length}`} onClick={() => go({ name: 'likes' })}><HeartIcon on={likes.length > 0} />{likes.length > 0 && <b>{likes.length}</b>}</button>
        </div>
      </header>
      {home.banners.length > 0 && <Banners list={home.banners} onOpen={openBanner} />}
      {home.cars.length > 1 && (
        <section>
          <h2>Mashinangizni tanlang</h2>
          <div className="chips">{home.cars.slice(0, 14).map((c) => <button key={c.name} type="button" onClick={() => go({ name: 'list', title: c.name, filter: { car: c.name } })}>{c.name}</button>)}</div>
        </section>
      )}
      {home.sales.length > 0 && (
        <section>
          <div className="h"><h2>Chegirmalar</h2><button type="button" className="link" onClick={() => go({ name: 'list', title: 'Chegirmalar', filter: { sale: '1' } })}>Hammasi</button></div>
          <div className="row-x">{home.sales.map((p) => <Card key={p.id} p={p} {...ctx} />)}</div>
        </section>
      )}
      <section>
        <h2>Mahsulotlar</h2>
        {items.length === 0 && <p className="empty">Hozircha mahsulot qo'yilmagan.</p>}
        <Grid items={items} {...ctx} />
        {(more.more ?? home.products.more) && <button type="button" className="b b--plain more" disabled={busy} onClick={next}>{busy ? 'Yuklanmoqda…' : "Yana ko'rsatish"}</button>}
      </section>
    </main>
  );
}

function Catalog({ home, go }) {
  const part = (title, list, key) => list.length > 0 && (
    <section><h2>{title}</h2><div className="menu">{list.map((x) => <button key={x.name} type="button" onClick={() => go({ name: 'list', title: x.name, filter: { [key]: x.name } })}><span>{x.name}</span><Arrow /></button>)}</div></section>
  );
  return (
    <main className="narrow">
      <button type="button" className="find-b find-b--page" onClick={() => go({ name: 'list', title: 'Qidirish', filter: {}, focus: true })}><SearchIcon />Mahsulot qidirish</button>
      <div className="menu">
        <button type="button" onClick={() => go({ name: 'list', title: 'Hamma mahsulotlar', filter: {} })}><span>Hamma mahsulotlar</span><Arrow /></button>
        {home.sales.length > 0 && <button type="button" onClick={() => go({ name: 'list', title: 'Chegirmalar', filter: { sale: '1' } })}><span className="hot">Chegirmalar</span><Arrow /></button>}
      </div>
      {part('Mashina', home.cars, 'car')}
      {part('Turi', home.types, 'type')}
      {part('Brend', home.brands, 'brand')}
    </main>
  );
}

function ListPage({ title, filter, focus, ...ctx }) {
  const [q, setQ] = useState(filter.q || '');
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
      const r = await call(`/products?${new URLSearchParams({ ...filter, q, page: page.current })}`);
      if (n !== seq.current) return;
      setData((old) => (more && old ? { ...r, items: [...old.items, ...r.items.filter((x) => !old.items.some((y) => y.id === x.id))] } : r));
    } catch (e) {
      if (n === seq.current) { setError(e.message); if (more) page.current -= 1; }
    } finally {
      if (n === seq.current) setBusy(false);
    }
  }
  useEffect(() => { const t = setTimeout(() => load(false), data ? 300 : 0); return () => clearTimeout(t); }, [q]);
  return (
    <main>
      <div className="bar">
        <button type="button" className="back" aria-label="Orqaga" onClick={ctx.back}><Arrow /></button>
        <input type="search" autoFocus={focus} value={q} onChange={(e) => setQ(e.target.value)} placeholder={title === 'Qidirish' ? 'Qism nomi yoki mashina' : `${title}: qidirish`} aria-label="Qidirish" enterKeyHint="search" onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </div>
      {title !== 'Qidirish' && <h1>{title}</h1>}
      {error && <p className="err">{error} <button type="button" className="link" onClick={() => load(false)}>Qaytadan</button></p>}
      {data && data.items.length === 0 && !busy && <p className="empty">Bunday mahsulot topilmadi. Boshqacha yozib ko'ring.</p>}
      {!data && !error && <p className="empty">Yuklanmoqda…</p>}
      {data && <Grid items={data.items} {...ctx} />}
      {data?.more && <button type="button" className="b b--plain more" disabled={busy} onClick={() => load(true)}>{busy ? 'Yuklanmoqda…' : "Yana ko'rsatish"}</button>}
    </main>
  );
}

function Likes(ctx) {
  const { likes, cart, setQty, back } = ctx;
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { call('/list', { ids: likes }).then((r) => setList(r.items)).catch((e) => setError(e.message)); }, [ctx.live]);
  const items = (list || []).filter((p) => likes.includes(p.id));
  const add = items.filter((p) => p.in_stock && !cart.some((x) => x.id === p.id));
  return (
    <main>
      <div className="bar"><button type="button" className="back" aria-label="Orqaga" onClick={back}><Arrow /></button><h1>Yoqtirganlar</h1></div>
      {error && <p className="err">{error}</p>}
      {!list && !error && <p className="empty">Yuklanmoqda…</p>}
      {list && items.length === 0 && <p className="empty">Hali hech narsa yo'q. Mahsulotdagi yurakchani bossangiz, shu yerda turadi.</p>}
      {add.length > 1 && <button type="button" className="b more" style={{ marginBottom: 14 }} onClick={() => add.forEach((p) => setQty(p.id, 1))}>Hammasini savatga ({add.length})</button>}
      <Grid items={items} {...ctx} />
    </main>
  );
}

function Sheet({ p, cart, likes, setQty, like, back, tab }) {
  const qty = cart.find((x) => x.id === p.id)?.qty || 0;
  const on = likes.includes(p.id);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') back(); };
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, []);
  return (
    <div className="shade" onClick={back}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={p.name} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="x" aria-label="Yopish" onClick={back}>×</button>
        <div className="slides">{p.photos.length ? p.photos.map((k) => <Photo key={k} keys={[k]} alt={p.name} />) : <Photo keys={[]} />}</div>
        {p.photos.length > 1 && <p className="sub">{p.photos.length} ta rasm: yon tomonga suring</p>}
        <div className="sheet-h"><h2>{p.name}</h2><button type="button" className={`heart heart--in${on ? ' on' : ''}`} aria-pressed={on} aria-label={on ? 'Yoqtirganlardan olish' : "Yoqtirganlarga qo'shish"} onClick={() => like(p.id)}><HeartIcon on={on} /></button></div>
        <dl>
          {p.type && <><dt>Turi</dt><dd>{p.type}</dd></>}
          {p.brand && <><dt>Brend</dt><dd>{p.brand}</dd></>}
          {p.cars && <><dt>Mashina</dt><dd>{p.cars}</dd></>}
          <dt>Holati</dt><dd>{p.in_stock ? "Do'konda bor" : 'Tugagan'}</dd>
          {p.sale > 0 && <><dt>Chegirma</dt><dd className="hot">−{p.sale}%</dd></>}
        </dl>
        <div className="buy">
          <Price p={p} />
          {p.in_stock && (qty > 0 ? <Qty item={p} qty={qty} onChange={(n) => setQty(p.id, n)} /> : <button type="button" className="b" onClick={() => setQty(p.id, 1)}>Savatga</button>)}
        </div>
        {qty > 0 && <button type="button" className="b" onClick={() => tab('cart')}>Savatni ochish</button>}
      </div>
    </div>
  );
}
