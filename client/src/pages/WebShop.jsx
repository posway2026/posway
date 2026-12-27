import ScanButton from '../components/ScanCam.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { searchList } from '../lib/searchText.js';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { WebInfo, Categories } from '../components/WebInfo.jsx';
import MoneyInput from '../components/MoneyInput.jsx';
import ProductPhotos, { photoUrl, draw } from '../components/ProductPhotos.jsx';
import BannerCrop, { NO_CROP, minZoom } from '../components/BannerCrop.jsx';
import { NO_PHOTO, POSWAY_BANNER } from '../lib/brand.js';
import { useScanSearch } from '../lib/scanSearch.js';
import { som } from '../lib/som.js';

// (2026-12-22) ONLAYN MAGAZIN boshqaruvi.
const FILTERS = [['all', 'Hammasi'], ['nophoto', "Rasmi yo'q"], ['todo', "Ma'lumoti to'liq emas"], ['done', "To'liq"], ['visible', "Ko'rinyapti"], ['hidden', "Ko'rinmayapti"], ['price', 'Narxi ochiq'], ['online', 'Onlayn narxli'], ['sale', 'Aksiyada']];
const day = (iso) => (iso ? new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

export default function WebShop() {
  const { user, can } = useAuth();
  const admin = user.role === 'admin';
  const [params, setParams] = useSearchParams();
  const tab = params.get('bolim') || 'mahsulot';
  const [d, setD] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => { api.webShop().then(setD).catch((e) => setError(e.message)); }, []);
  async function run(p) {
    setError('');
    try { const r = await p; setD((o) => ({ ...o, ...r })); return true; } catch (e) { setError(e.message); return false; }
  }
  if (!d) return <div>{error || 'Yuklanmoqda...'}</div>;
  const tabs = [['mahsulot', '📦 Mahsulotlar'], ['kategoriya', '🗂 Kategoriyalar'], ['reklama', '🖼 Bannerlar'], ...(can('sotuv') ? [['savat', '🛒 Mijozlar savati']] : []), ['sozlama', '⚙️ Sozlama']];
  return (
    <div className="webshop">
      <h2>🌐 Onlayn magazin</h2>
      <div className="ws-tabs">{tabs.map(([k, t]) => <button key={k} type="button" className={`btn ${tab === k ? '' : 'secondary'}`} onClick={() => setParams({ bolim: k }, { replace: true })}>{t}</button>)}</div>
      {!d.settings.enabled && tab !== 'sozlama' && <p className="ws-warn">Magazin yopiq, mijozlar ko'rmaydi. Ochish: ⚙️ Sozlama.</p>}
      {error && <div style={{ color: 'var(--red)', marginBottom: 10 }}>{error}</div>}
      {tab === 'mahsulot' && <Goods d={d} setD={setD} run={run} />}
      {tab === 'kategoriya' && <Categories products={d.products} run={run} />}
      {tab === 'reklama' && <Banners d={d} run={run} />}
      {tab === 'savat' && <Carts settings={d.settings} />}
      {tab === 'sozlama' && <ShopSettings d={d} admin={admin} run={run} />}
    </div>
  );
}

function ShopSettings({ d, admin, run }) {
  const s = d.settings;
  const link = `https://t.me/${d.bot}?start=magazin`;
  const [copied, setCopied] = useState(false);
  const [hours, setHours] = useState(String(s.remind_hours));
  const set = (patch) => run(api.saveWebShop(patch));
  const [ret, setRet] = useState(s.return_text || '');
  return (
    <div className="card">
      <label className="ws-check"><input type="checkbox" disabled={!admin} checked={s.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Magazin ochiq</label>
      <p>{s.enabled ? "Magazin faqat bot orqali ochiladi: mijoz botdagi «🛍 Magazin» tugmasini bosadi. Har bir mijozga alohida ochish yoki yopish: Mijozlar bo'limida." : 'Hozir hammaga yopiq: botda «🛍 Magazin» tugmasi chiqmaydi.'}</p>
      {s.enabled && d.bot && (
        <>
          <p style={{ marginBottom: 6 }}>Botga taklif havolasi (Instagram, kanal uchun). O'zingiz ham magazinni shundan ko'rasiz:</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
            <a href={link} target="_blank" rel="noreferrer" style={{ overflowWrap: 'anywhere' }}>{link}</a>
            <button type="button" className="btn secondary" onClick={() => { navigator.clipboard?.writeText(link).then(() => setCopied(true)).catch(() => {}); }}>{copied ? 'Nusxalandi' : 'Nusxalash'}</button>
          </div>
        </>
      )}
      {s.enabled && !d.bot && <p style={{ color: 'var(--red)' }}>Bot ulanmagan, shuning uchun magazin ochilmaydi. Sozlamalar bo'limida botni ulang.</p>}
      <label className="ws-check"><input type="checkbox" disabled={!admin} checked={s.show_out} onChange={(e) => set({ show_out: e.target.checked })} /> Tugagan mahsulot ham ko'rinsin</label>
      <h3>Qaytarish sharti</h3>
      <textarea rows={3} maxLength={600} disabled={!admin} value={ret} onChange={(e) => setRet(e.target.value)} onBlur={() => { if (ret.trim() !== (s.return_text || '')) set({ return_text: ret }); }} placeholder="Mahsulot sahifasida kafolat ostida chiqadi. Bo'sh qolsa, chiqmaydi." style={{ width: '100%' }} />
      <h3>Savatda qolgan mahsulotlar</h3>
      <div className="ws-opts">
        <label>Necha soatdan keyin xabar berilsin?
          <input type="number" min="1" max="720" disabled={!admin} value={hours} onChange={(e) => setHours(e.target.value)} onBlur={async () => { if (Number(hours) !== s.remind_hours) { const h = Math.min(720, Math.max(1, Math.round(Number(hours)) || 24)); setHours(String(h)); await set({ remind_hours: h }); } }} />
        </label>
      </div>
      <label className="ws-check"><input type="checkbox" disabled={!admin} checked={s.remind} onChange={(e) => set({ remind: e.target.checked })} /> Mijozga ham botdan eslatma borsin</label>
      <p style={{ color: 'var(--text-dim)', fontSize: 14, marginBottom: 0 }}>Eslatma bitta savatga bir marta, kunduzi 12:00–20:00 orasida boradi. Bitta mijozga magazindan kuniga bittadan ortiq xabar bormaydi. Sizga Posway'da va botda mijoz ismi, raqami va mahsulotlari chiqadi.</p>
    </div>
  );
}

function Goods({ d, setD, run }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(60);
  const [photoId, setPhotoId] = useState(null);
  const [saleId, setSaleId] = useState(null);
  const [infoId, setInfoId] = useState(null);
  const [priceId, setPriceId] = useState(null);
  const scanRef = useScanSearch((code) => { setFilter('all'); setQ(code); });
  const change = (ids, patch) => run(api.webShopProducts({ ids, ...patch }));
  const list = useMemo(() => {
    return searchList(d.products.filter((p) => {
      if (filter === 'nophoto' && p.photos.length) return false;
      if (filter === 'todo' && !p.missing.length) return false;
      if (filter === 'done' && p.missing.length) return false;
      if (filter === 'visible' && !p.visible) return false;
      if (filter === 'hidden' && p.visible) return false;
      if (filter === 'price' && !p.price_shown) return false;
      if (filter === 'sale' && !p.sale) return false;
      if (filter === 'online' && !p.online_price) return false;
      return true;
    }), q, (p) => [p.name, p.brand, p.cars], (p) => [p.barcode, ...p.alt]);
  }, [d.products, q, filter]);
  const photoProduct = d.products.find((p) => p.id === photoId);
  const saleProduct = d.products.find((p) => p.id === saleId);
  const infoProduct = d.products.find((p) => p.id === infoId);
  const priceProduct = d.products.find((p) => p.id === priceId);
  const all = !q && filter === 'all';
  const ids = list.map((p) => p.id);
  const sure = (t) => confirm(`${all ? 'HAMMA' : `Topilgan ${list.length} ta`} mahsulot: ${t}?`);
  const shown = d.products.filter((p) => p.visible);
  return (
    <>
      <div className="ws-find">
        <div className="scan-row"><input ref={scanRef} value={q} onChange={(e) => { setQ(e.target.value); setLimit(60); }} placeholder="Nomini yozing yoki skanerlang" />
        <ScanButton onCode={(code) => { setFilter('all'); setQ(code); }} /></div>
        <select value={filter} onChange={(e) => { setFilter(e.target.value); setLimit(60); }}>{FILTERS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      </div>
      <p className="ws-sum">Magazinda {shown.length} ta mahsulot ko'rinadi, {shown.filter((p) => p.photos.length).length} tasi rasmli, {shown.filter((p) => p.price_shown).length} tasining narxi ochiq. Narx belgi qo'yilmaguncha mijozga chiqmaydi.</p>
      {list.length > 0 && (
        <div className="ws-bulk">
          <span>{all ? 'Hammasiga' : `Topilgan ${list.length} tasiga`}:</span>
          <button type="button" className="btn secondary" onClick={() => sure("narxi yashirilsinmi") && change(ids, { show_price: false })}>Narxini yashirish</button>
          <button type="button" className="btn secondary" onClick={() => sure("narxi mijozga ko'rsatilsinmi") && change(ids, { show_price: true })}>Narxini ko'rsatish</button>
          <button type="button" className="btn secondary" onClick={() => sure('magazindan yashirilsinmi') && change(ids, { hidden: true })}>Magazindan yashirish</button>
          <button type="button" className="btn secondary" onClick={() => sure("magazinda ko'rsatilsinmi") && change(ids, { hidden: false })}>Magazinda ko'rsatish</button>
        </div>
      )}
      {list.length === 0 && <p>Mahsulot topilmadi.</p>}
      {list.slice(0, limit).map((p) => (
        <div className={`ws-row${p.visible ? '' : ' ws-row--off'}`} key={p.id}>
          <button type="button" className="ws-pic" onClick={() => setPhotoId(p.id)} title="Rasmlar"><img src={p.photos.length ? photoUrl(p.photos[0], true) : NO_PHOTO} alt="" loading="lazy" />{!p.photos.length && <i>📷 +</i>}</button>
          <div className="ws-name"><b>{p.name}</b><span>{[p.brand, som(p.sale_price), `${p.qty} ${p.unit}`].filter(Boolean).join(' · ')}{p.why && <em> — {p.why}</em>}</span><span>{p.cat}{p.missing.length > 0 && <em> · yetishmaydi: {p.missing.join(', ')}</em>}</span>{p.online_price && <span className="ws-online">🌐 onlayn: {som(p.online_price)}</span>}</div>
          <label className="ws-check"><input type="checkbox" checked={!p.hidden} onChange={(e) => change([p.id], { hidden: !e.target.checked })} /> Magazinda</label>
          <label className="ws-check"><input type="checkbox" checked={p.price_shown} onChange={(e) => change([p.id], { show_price: e.target.checked })} /> Narxi</label>
          <button type="button" className="btn secondary" onClick={() => setInfoId(p.id)}>✏️ Ma'lumoti</button>
          <button type="button" className="btn secondary" onClick={() => setPriceId(p.id)}>🌐 Onlayn narx</button>
          <button type="button" className={`btn ${p.sale ? '' : 'secondary'}`} onClick={() => setSaleId(p.id)}>{p.sale ? `🔥 −${p.sale.percent}%` : 'Aksiya'}</button>
        </div>
      ))}
      {list.length > limit && <button type="button" className="btn secondary" style={{ width: '100%' }} onClick={() => setLimit(limit + 100)}>Yana ko'rsatish ({list.length - limit})</button>}
      {photoProduct && (
        <div className="modal-overlay" onClick={() => setPhotoId(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>{photoProduct.name}</h3>
            <ProductPhotos productId={photoProduct.id} photos={photoProduct.photos} onChange={(photos) => setD((o) => ({ ...o, products: o.products.map((p) => (p.id === photoProduct.id ? { ...p, photos } : p)) }))} />
            <button type="button" className="btn" style={{ width: '100%', marginTop: 14 }} onClick={() => setPhotoId(null)}>Tayyor</button>
          </div>
        </div>
      )}
      {infoProduct && <WebInfo p={infoProduct} onClose={() => setInfoId(null)} run={run} />}
      {priceProduct && <PriceModal p={priceProduct} onClose={() => setPriceId(null)} run={run} />}
      {saleProduct && <SaleModal p={saleProduct} onClose={() => setSaleId(null)} run={run} />}
    </>
  );
}

// (2026-12-24) Onlayn narx: faqat magazinda, kassadagi narxga tegmaydi.
function PriceModal({ p, onClose, run }) {
  const [price, setPrice] = useState(p.online_price ? String(p.online_price) : '');
  const [busy, setBusy] = useState(false);
  const v = Number(price) || 0;
  const diff = v - p.sale_price;
  async function save(n) {
    setBusy(true);
    if (await run(api.saveOnlinePrice(p.id, n))) onClose();
    setBusy(false);
  }
  return (
    <div className="modal-overlay">
      <form className="modal" onSubmit={(e) => { e.preventDefault(); save(v); }}>
        <h3 style={{ marginTop: 0 }}>🌐 Onlayn narx: {p.name}</h3>
        <p>Do'kondagi narxi: <b>{som(p.sale_price)}</b></p>
        <div className="form-row"><label>Onlayn narxi</label><MoneyInput required value={price} onChange={setPrice} /></div>
        {v > 0 && diff !== 0 && <p><b>Do'kondagidan {som(Math.abs(diff))} {diff < 0 ? 'arzon' : 'qimmat'}</b></p>}
        {v > 0 && v < p.cost && <p style={{ color: 'var(--red)' }}>⚠️ Bu tannarxdan past: zarar qilasiz.</p>}
        {p.sale && v > 0 && <p>🔥 Aksiya narxi {som(p.sale.price)}: {p.sale.price < v ? 'aksiya tugaguncha mijoz shuni oladi.' : 'onlayn narxdan past bo\'lmagani uchun aksiya ishlamaydi.'}</p>}
        <p style={{ color: 'var(--text-dim)', fontSize: 14 }}>Faqat onlayn magazinda ishlaydi. Kassadagi narx o'zgarmaydi. Do'kondagi narxni keyin o'zgartirsangiz, onlayn narx shundayligicha turadi.{p.price_shown ? '' : " Hozir narxi mijozga yashirin."}</p>
        <div className="modal-actions" style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Yopish</button>
          {p.online_price && <button type="button" className="btn danger" style={{ flex: 1 }} disabled={busy} onClick={() => save(0)}>Olib tashlash</button>}
          <button className="btn" style={{ flex: 1 }} disabled={busy || !(v > 0)}>Saqlash</button>
        </div>
      </form>
    </div>
  );
}

function SaleModal({ p, onClose, run }) {
  const base = p.online_price || p.sale_price;
  const [price, setPrice] = useState(p.sale ? String(p.sale.price) : '');
  const [until, setUntil] = useState(p.sale?.until || '');
  const [label, setLabel] = useState(p.sale ? p.sale.label : 'Aksiya');
  const [busy, setBusy] = useState(false);
  const v = Number(price) || 0;
  async function save(payload) {
    setBusy(true);
    if (await run(api.saveProductSale(p.id, payload))) onClose();
    setBusy(false);
  }
  return (
    <div className="modal-overlay">
      <form className="modal" onSubmit={(e) => { e.preventDefault(); save({ price: v, until, label }); }}>
        <h3 style={{ marginTop: 0 }}>🔥 Aksiya: {p.name}</h3>
        <p>{p.online_price ? 'Onlayn' : 'Hozirgi'} narxi: <b>{som(base)}</b></p>
        <div className="form-row"><label>Aksiya narxi</label><MoneyInput required value={price} onChange={setPrice} /></div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>{[5, 10, 15, 20].map((n) => <button key={n} type="button" className="btn secondary" onClick={() => setPrice(String(Math.round((base * (100 - n)) / 100 / 1000) * 1000 || Math.round((base * (100 - n)) / 100)))}>−{n}%</button>)}</div>
        <div className="form-row"><label>Yozuvi (bo'sh qolsa, faqat foizi chiqadi)</label><input maxLength={24} list="ws-yozuv" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Chegirma" /><datalist id="ws-yozuv"><option value="Chegirma" /><option value="Aksiya" /></datalist></div>
        <div className="form-row"><label>Qachongacha (bo'sh qolsa, o'zingiz to'xtatguncha)</label><input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></div>
        {v > 0 && v < p.cost && <p style={{ color: 'var(--red)' }}>⚠️ Bu tannarxdan past: zarar qilasiz.</p>}
        <p style={{ color: 'var(--text-dim)', fontSize: 14 }}>{p.price_shown ? 'Mijoz eski va yangi narxni ko\'radi.' : "Narxi yashirin, mijoz faqat foizini ko'radi (masalan −10%)."} Aksiya narxi onlayn magazin uchun, kassadagi narx o'zgarmaydi.</p>
        <div className="modal-actions" style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Yopish</button>
          {p.sale && <button type="button" className="btn danger" style={{ flex: 1 }} disabled={busy} onClick={() => save({ price: 0 })}>To'xtatish</button>}
          <button className="btn" style={{ flex: 1 }} disabled={busy || !(v > 0)}>Saqlash</button>
        </div>
      </form>
    </div>
  );
}

const KINDS = [['none', 'Hech narsa'], ['sale', "Chegirmadagi mahsulotlar"], ['product', 'Bitta mahsulot'], ['car', 'Model bo\'yicha mahsulotlar'], ['brand', "Brend bo'yicha mahsulotlar"], ['search', 'Qidiruv natijasi'], ['url', 'Havola (sayt, Telegram kanal...)']];
const kindText = (b, products) => {
  const t = KINDS.find(([k]) => k === b.kind)?.[1] || '';
  const v = b.kind === 'product' ? products.find((p) => String(p.id) === String(b.value))?.name || 'mahsulot topilmadi' : b.value;
  return v ? `${t}: ${v}` : t;
};
function Banners({ d, run }) {
  const list = d.settings.banners;
  const EMPTY = { title: '', text: '', kind: 'sale', value: '' };
  const [f, setF] = useState(EMPTY);
  const [edit, setEdit] = useState(null); // tahrirlanayotgan banner
  const [pic, setPic] = useState(null); // { img, fresh } — joylashtirilayotgan rasm
  const [crop, setCrop] = useState(NO_CROP);
  const [touched, setTouched] = useState(false); // rasm yoki joylashuvi o'zgardi
  const canvas = useRef(null);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState('');
  const save = (next) => run(api.saveBanners(next.map((b) => ({ id: b.id, active: b.active !== false }))));
  const move = (i, by) => { const n = [...list]; [n[i], n[i + by]] = [n[i + by], n[i]]; save(n); };
  const found = f.kind === 'product' && f.q ? searchList(d.products, f.q, (p) => [p.name, p.brand], (p) => [p.barcode]).slice(0, 6) : [];
  function reset() { setF(EMPTY); setPic(null); setCrop(NO_CROP); setTouched(false); setEdit(null); setBad(''); }
  async function openImage(blob, start, fresh) {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      setCrop(start || NO_CROP);
      setPic({ img, fresh });
      setTouched(fresh);
    } catch { setBad('Bu rasm ochilmadi. JPG yoki PNG rasm tanlang.'); }
  }
  function startEdit(b) {
    reset();
    setEdit(b);
    if (b.photo) fetch(photoUrl(b.orig || b.photo)).then((x) => (x.ok ? x.blob() : Promise.reject(new Error()))).then((x) => openImage(x, b.orig ? b.crop : null, false)).catch(() => setBad('Rasm yuklanmadi. Internetni tekshiring.'));
    setF({ title: b.title || '', text: b.text || '', kind: b.kind, value: b.value, q: b.kind === 'product' ? d.products.find((p) => String(p.id) === String(b.value))?.name || '' : '' });
    document.querySelector('.ws-banner-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  async function add(e) {
    e.preventDefault();
    setBusy(true);
    const body = { title: f.title, text: f.text, kind: f.kind, value: f.value, ...(pic && touched ? { ...canvas.current.get(), crop, ...(pic.fresh || !edit?.orig ? { source: draw(pic.img, 1600, 0.82) } : {}) } : {}), no_photo: !pic && touched };
    if (await run(edit ? api.editBanner(edit.id, body) : api.addBanner(body))) reset();
    setBusy(false);
  }
  return (
    <>
      <form className="card" onSubmit={add} style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>{edit ? '✏️ Bannerni tahrirlash' : 'Yangi banner'}</h3>
        <div className="ws-banner-form">
          <div>
            <div className={`ban-view${pic ? '' : ' ban-view--text'}`}>
              {pic && <BannerCrop ref={canvas} img={pic.img} crop={crop} onChange={(c) => { setCrop(c); setTouched(true); }} />}
              {(f.title || f.text) && <span className={pic ? 'ban-cap' : 'ban-cap ban-cap--big'}>{f.title && <b>{f.title}</b>}{f.text && <span>{f.text}</span>}</span>}
              {!pic && !f.title && !f.text && <span className="ban-empty">Banner shu yerda ko'rinadi</span>}
            </div>
            <div className="ban-hint">{bad ? <span style={{ color: 'var(--red)' }}>{bad}</span> : pic ? "Mijozda aynan shunday chiqadi. Rasmni ushlab suring, chizg'ich bilan kattalashtiring." : "Mijozda aynan shunday chiqadi. Rasmsiz ham bo'ladi."}</div>
            {pic && (
              <>
                <label className="ban-zoom">−<input type="range" aria-label="Rasm kattaligi" min={minZoom(pic.img)} max="3" step="any" value={crop.z} onChange={(e) => { setCrop((c) => ({ ...c, z: Number(e.target.value) })); setTouched(true); }} />+</label>
                <div className="ban-btns">
                  <button type="button" className="btn secondary" onClick={() => { setCrop({ z: minZoom(pic.img), x: 0, y: 0 }); setTouched(true); }}>Rasm to'liq</button>
                  <button type="button" className="btn secondary" onClick={() => { setCrop(NO_CROP); setTouched(true); }}>Ramkani to'ldirish</button>
                </div>
              </>
            )}
            <div className="ban-btns">
              <label className="btn secondary">🖼 {pic ? 'Boshqa rasm' : 'Rasm tanlash'}
                <input type="file" accept="image/*" hidden onChange={(e) => { const file = e.target.files[0]; e.target.value = ''; setBad(''); if (file) openImage(file, null, true); }} />
              </label>
              {pic && <button type="button" className="btn secondary" onClick={() => { setPic(null); setTouched(true); }}>Rasmni olib tashlash</button>}
            </div>
          </div>
          <div>
            <div className="form-row"><label>Sarlavha</label><input maxLength={80} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Yangi yil chegirmalari" /></div>
            <div className="form-row"><label>Qisqa matn</label><input maxLength={140} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} placeholder="31-dekabrgacha" /></div>
            <div className="form-row"><label>Bosilganda nima ochilsin?</label><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value, value: '', q: '' })}>{KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
            {f.kind === 'product' && (
              <div className="form-row"><label>Mahsulot</label><input value={f.q || ''} onChange={(e) => setF({ ...f, q: e.target.value, value: '' })} placeholder="Nomini yozing" />
                {!f.value && found.map((p) => <button key={p.id} type="button" className="btn secondary" style={{ display: 'block', width: '100%', marginTop: 4, textAlign: 'left' }} onClick={() => setF({ ...f, value: p.id, q: p.name })}>{p.name}</button>)}</div>
            )}
            {['car', 'brand', 'search', 'url'].includes(f.kind) && <div className="form-row"><label>{{ car: 'Model nomi', brand: 'Brend nomi', search: "Qidiruv so'zi", url: 'Havola' }[f.kind]}</label><input required value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} placeholder={{ car: 'Nexia', brand: 'Bosch', search: 'balon', url: 'https://t.me/...' }[f.kind]} /></div>}
            {edit && <button type="button" className="btn secondary" style={{ marginRight: 8 }} onClick={reset}>Bekor qilish</button>}
            <button className="btn" disabled={busy || (!pic && !f.title.trim()) || (f.kind === 'product' && !f.value)}>{busy ? 'Saqlanmoqda...' : edit ? 'Saqlash' : "Banner qo'shish"}</button>
          </div>
        </div>
      </form>
      {POSWAY_BANNER && (
        <div className="ws-row ws-row--banner">
          <div className="ws-pic"><img src={POSWAY_BANNER.src} alt="" /></div>
          <div className="ws-name"><b>Posway</b><span>Doim birinchi turadi</span></div>
        </div>
      )}
      {list.map((b, i) => (
        <div className="ws-row ws-row--banner" key={b.id}>
          <div className="ws-pic">{b.photo ? <img src={photoUrl(b.photo, true)} alt="" /> : '🖼'}</div>
          <div className="ws-name"><b>{b.title || 'Rasmli banner'}</b><span>{kindText(b, d.products)}</span></div>
          <label className="ws-check"><input type="checkbox" checked={b.active !== false} onChange={(e) => save(list.map((x) => (x.id === b.id ? { ...x, active: e.target.checked } : x)))} /> Ko'rinsin</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn secondary" aria-label="Yuqoriga" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button type="button" className="btn secondary" aria-label="Pastga" disabled={i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button type="button" className="btn secondary" onClick={() => startEdit(b)}>✏️ Tahrirlash</button>
            <button type="button" className="btn danger" onClick={() => { if (edit?.id === b.id) reset(); if (confirm("Banner o'chirilsinmi?")) save(list.filter((x) => x.id !== b.id)); }}>O'chirish</button>
          </div>
        </div>
      ))}
    </>
  );
}

function Carts({ settings }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const load = () => api.webShopCarts().then((r) => setList(r.carts)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  async function remind(c) {
    setBusy(c.chat_id);
    setError('');
    try { setList((await api.remindCart(c.chat_id)).carts); } catch (e) { setError(`${c.name}: ${e.message}`); }
    setBusy(null);
  }
  if (!list) return <p>{error || 'Yuklanmoqda...'}</p>;
  return (
    <>
      {error && <div style={{ color: 'var(--red)', marginBottom: 10 }}>{error}</div>}
      <p className="ws-sum">Mijozlar savatga yig'ib, hali buyurtma bermagan mahsulotlar. {settings.remind_hours} soatdan keyin o'zi xabar beradi.</p>
      {list.length === 0 && <p>Hozircha hech kimning savatida mahsulot yo'q.</p>}
      {list.map((c) => (
        <div className="card ws-cart" key={c.chat_id}>
          <div className="ws-cart-h">
            <b>{c.name}</b>
            {c.phone ? <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a> : c.username ? <a href={`https://t.me/${c.username}`} target="_blank" rel="noreferrer">@{c.username}</a> : <span>raqamini bermagan</span>}
            {c.items.length > 0 && <button type="button" className="btn secondary" disabled={busy === c.chat_id || c.muted} onClick={() => remind(c)}>{c.muted ? "Eslatmani o'chirgan" : '✉️ Eslatma yuborish'}</button>}
          </div>
          {c.items.length > 0 && <><div className="ws-cart-t">🛒 Savatda ({day(c.cart_at)}), jami {som(c.total)}</div><ul>{c.items.map((x) => <li key={x.id}>{x.name} — {x.qty} {x.unit}{x.in_stock ? '' : ' (tugagan)'}</li>)}</ul></>}
          {c.likes.length > 0 && <div className="ws-cart-t">❤️ Yoqtirgan: {c.likes.map((x) => x.name).join(', ')}</div>}
          {c.reminded_at && <div style={{ fontSize: 14, color: 'var(--text-dim)' }}>Eslatma yuborilgan: {day(c.reminded_at)}</div>}
        </div>
      ))}
    </>
  );
}
