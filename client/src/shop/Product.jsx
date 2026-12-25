// (2026-12-25) Mahsulotning to'liq sahifasi.
import { useEffect, useRef, useState } from 'react';
import { call, photoUrl } from './shopApi.js';
import { HeartIcon, Arrow, PenIcon } from './icons.jsx';
import { NO_PHOTO } from '../lib/brand.js';
import { Card, Price, Qty } from './Shop.jsx';

const ymd = (d) => d.split('-').reverse().join('.');

function Gallery({ photos, name }) {
  const box = useRef(null);
  const [i, setI] = useState(0);
  const [big, setBig] = useState(false);
  if (!photos.length) return <div className="gal"><div className="gal-in"><img className="gal-none" src={NO_PHOTO} alt="Rasm hali qo'yilmagan" /></div></div>;
  const to = (n) => box.current.scrollTo({ left: n * box.current.clientWidth, behavior: 'smooth' });
  return (
    <div className={`gal${big ? ' gal--big' : ''}`}>
      <div className="gal-in" ref={box} onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {photos.map((k, n) => <button type="button" key={k} aria-label={`${n + 1}-rasmni ${big ? 'kichraytirish' : 'kattalashtirish'}`} onClick={() => { setBig(!big); requestAnimationFrame(() => { box.current.scrollLeft = n * box.current.clientWidth; }); }}><img src={photoUrl(k)} alt={`${name}, ${n + 1}-rasm`} loading={n ? 'lazy' : 'eager'} /></button>)}
      </div>
      {photos.length > 1 && <div className="thumbs">{photos.map((k, n) => <button type="button" key={k} className={n === i ? 'on' : ''} aria-label={`${n + 1}-rasm`} onClick={() => to(n)}><img src={photoUrl(k, true)} alt="" /></button>)}</div>}
      {big && <button type="button" className="x" aria-label="Yopish" onClick={() => setBig(false)}>×</button>}
    </div>
  );
}

const Row = ({ title, items, ctx }) => items?.length > 0 && <section><h2>{title}</h2><div className="row-x">{items.map((x) => <Card key={x.id} p={x} {...ctx} />)}</div></section>;

export default function ProductPage({ p: first, shown, ...ctx }) {
  const { home, cart, likes, setQty, like, back, tab, go } = ctx;
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  // Tahrirlashdan qaytganda ham yangisi ko'rinadi.
  useEffect(() => { if (shown) call(`/product/${first.id}`).then((r) => { setD(r); setError(''); }).catch((e) => setError(e.message)); }, [shown]);
  const p = d?.item || first;
  const qty = cart.find((x) => x.id === p.id)?.qty || 0;
  const on = likes.includes(p.id);
  const cars = String(p.cars || '').split(/[,;/]+/).map((x) => x.trim()).filter(Boolean);
  const facts = [['Turi', p.type], ['Brend', p.brand], ['Kategoriya', d?.category], [home.oem?.label || 'OEM kodi', p.oem?.join(', ')]].filter((x) => x[1]);
  return (
    <main className="prod">
      <div className="prod-top">
        <button type="button" className="round" aria-label="Orqaga" onClick={back}><span className="back-i"><Arrow /></span></button>
        <span />
        {home.me?.edit && <button type="button" className="round round--pen" aria-label="Tahrirlash" onClick={() => go({ name: 'edit', id: p.id })}><PenIcon /></button>}
        <button type="button" className="round" aria-pressed={on} aria-label={on ? 'Yoqtirganlardan olish' : "Yoqtirganlarga qo'shish"} onClick={() => like(p.id)}><HeartIcon on={on} /></button>
      </div>
      <Gallery photos={p.photos} name={p.name} />
      <div className="prod-in">
        <div className="prod-main">
          {p.sale > 0 && <span className="pct pct--in">{p.sale_label && <span>{p.sale_label}</span>}<b>−{p.sale}%</b></span>}
          <h1>{p.name}</h1>
          <Price p={p} />
          {d?.sale_until && <p className="sub">{ymd(d.sale_until)} gacha</p>}
          <p className={p.in_stock ? 'have' : 'sub'}>{p.in_stock ? "Do'konda bor" : 'Hozir tugagan'}</p>
        </div>
        {error && <p className="err">{error}</p>}
        {cars.length > 0 && <section><h2>Mos keladigan mashinalar</h2><div className="tags">{cars.map((c) => <span key={c}>{c}</span>)}</div></section>}
        {d?.text && <section><h2>Mahsulot haqida</h2><p className="about">{d.text}</p></section>}
        {facts.length > 0 && <section><h2>Xususiyatlari</h2><dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>}
        {d && (d.warranty_days > 0 || d.return_text) && (
          <section><h2>Kafolat va qaytarish</h2>
            {d.warranty_days > 0 && <p className="about">Kafolat: {d.warranty_days} kun</p>}
            {d.return_text && <p className="about">{d.return_text}</p>}
          </section>
        )}
        <Row title="Birga olishadi" items={d?.together} ctx={ctx} />
        <Row title="O'xshash mahsulotlar" items={d?.similar} ctx={ctx} />
      </div>
      {shown && (
        <div className="buybar">
          <div className="buybar-in">
            {!p.in_stock ? <b>Hozir tugagan</b> : qty > 0
              ? <><Qty item={p} qty={qty} onChange={(n) => setQty(p.id, n)} /><button type="button" className="b" onClick={() => tab('cart')}>Savatni ochish</button></>
              : <><Price p={p} /><button type="button" className="b" onClick={() => setQty(p.id, 1)}>Savatga</button></>}
          </div>
        </div>
      )}
    </main>
  );
}
