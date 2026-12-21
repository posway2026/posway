import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import ProductPhotos, { photoUrl } from '../components/ProductPhotos.jsx';
import { som } from '../lib/som.js';

// (2026-12-22) ONLAYN MAGAZIN boshqaruvi: yoqish, narx, yashirish, rasm.
const FILTERS = [['all', 'Hammasi'], ['nophoto', 'Rasmi yo\'q'], ['visible', "Ko'rinyapti"], ['hidden', "Ko'rinmayapti"], ['noprice', 'Narxi yashirin']];

export default function WebShop() {
  const { user } = useAuth();
  const admin = user.role === 'admin';
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(60);
  const [photoId, setPhotoId] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => { api.webShop().then(setD).catch((e) => setError(e.message)); }, []);
  async function run(p) {
    setError('');
    try { const r = await p; setD((o) => ({ ...o, ...r })); } catch (e) { setError(e.message); }
  }
  const set = (patch) => run(api.saveWebShop(patch));
  const change = (ids, patch) => run(api.webShopProducts({ ids, ...patch }));

  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (d?.products || []).filter((p) => {
      if (filter === 'nophoto' && p.photos.length) return false;
      if (filter === 'visible' && !p.visible) return false;
      if (filter === 'hidden' && p.visible) return false;
      if (filter === 'noprice' && p.price_shown) return false;
      const t = `${p.name} ${p.brand} ${p.barcode}`.toLowerCase();
      return words.every((w) => t.includes(w));
    });
  }, [d, q, filter]);

  if (!d) return <div>{error || 'Yuklanmoqda...'}</div>;
  const s = d.settings;
  const photoProduct = d.products.find((p) => p.id === photoId);
  const shown = d.products.filter((p) => p.visible);
  return (
    <div className="webshop">
      <h2>🛍 Onlayn magazin</h2>
      {error && <div style={{ color: 'var(--red)', marginBottom: 10 }}>{error}</div>}
      <div className="card" style={{ marginBottom: 16 }}>
        <label className="ws-check"><input type="checkbox" disabled={!admin} checked={s.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Magazin ochiq</label>
        <p>{s.enabled ? "Mijoz botdagi «🛍 Magazin» tugmasi yoki quyidagi havola orqali kiradi." : "Hozir yopiq: mijozlar ko'rmaydi, botda eski «Buyurtma berish» ishlaydi."} Ko'rinadigan mahsulot: {shown.length} ta, rasmlisi: {shown.filter((p) => p.photos.length).length} ta.</p>
        {s.enabled && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
            <a href={d.url} target="_blank" rel="noreferrer" style={{ overflowWrap: 'anywhere' }}>{d.url}</a>
            <button type="button" className="btn secondary" onClick={() => { navigator.clipboard?.writeText(d.url).then(() => setCopied(true)).catch(() => {}); }}>{copied ? 'Nusxalandi' : 'Nusxalash'}</button>
          </div>
        )}
        {s.enabled && !d.bot && <p style={{ color: 'var(--red)' }}>Bot ulanmagan: mijoz ko'ra oladi, lekin buyurtma bera olmaydi. Sozlamalar bo'limida botni ulang.</p>}
        <div className="ws-opts">
          <label>Narxlar
            <select disabled={!admin} value={s.price} onChange={(e) => set({ price: e.target.value })}>
              <option value="show">Ko'rsatilsin</option>
              <option value="hide">Yashirilsin (mijoz narxini so'raydi)</option>
            </select>
          </label>
          <label>Tugagan mahsulot
            <select disabled={!admin} value={s.show_out ? '1' : ''} onChange={(e) => set({ show_out: !!e.target.value })}>
              <option value="">Ko'rinmasin</option>
              <option value="1">«Tugagan» deb ko'rinsin</option>
            </select>
          </label>
        </div>
        <p style={{ color: 'var(--text-dim)', fontSize: 14, marginBottom: 0 }}>Tannarx va aniq qoldiq soni mijozga hech qachon ko'rinmaydi. Narxi yashirin mol olinsa, avval siz narx aytasiz (kamida {s.min_items} xil mahsulot).</p>
      </div>

      <div className="ws-find">
        <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(60); }} placeholder="Nomi yoki shtrix-kod" />
        <select value={filter} onChange={(e) => { setFilter(e.target.value); setLimit(60); }}>{FILTERS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      </div>
      {(q || filter !== 'all') && list.length > 0 && (
        <div className="ws-bulk">
          <span>Topilgan {list.length} tasiga:</span>
          <button type="button" className="btn secondary" onClick={() => { if (confirm(`${list.length} ta mahsulot magazindan yashirilsinmi?`)) change(list.map((p) => p.id), { hidden: true }); }}>Yashirish</button>
          <button type="button" className="btn secondary" onClick={() => change(list.map((p) => p.id), { hidden: false })}>Ko'rsatish</button>
          <button type="button" className="btn secondary" onClick={() => { if (confirm(`${list.length} ta mahsulotning narxi yashirilsinmi?`)) change(list.map((p) => p.id), { price_mode: 'hide' }); }}>Narxini yashirish</button>
          <button type="button" className="btn secondary" onClick={() => { if (confirm(`${list.length} ta mahsulotning narxi ko'rsatilsinmi?`)) change(list.map((p) => p.id), { price_mode: 'show' }); }}>Narxini ko'rsatish</button>
        </div>
      )}
      {list.length === 0 && <p>Mahsulot topilmadi.</p>}
      {list.slice(0, limit).map((p) => (
        <div className={`ws-row${p.visible ? '' : ' ws-row--off'}`} key={p.id}>
          <button type="button" className="ws-pic" onClick={() => setPhotoId(p.id)} title="Rasmlar">{p.photos.length ? <img src={photoUrl(p.photos[0], true)} alt="" loading="lazy" /> : '📷 +'}</button>
          <div className="ws-name"><b>{p.name}</b><span>{[p.brand, som(p.sale_price), `${p.qty} ${p.unit}`].filter(Boolean).join(' · ')}{p.why && <em> — {p.why}</em>}</span></div>
          <label className="ws-check"><input type="checkbox" checked={!p.hidden} onChange={(e) => change([p.id], { hidden: !e.target.checked })} /> Ko'rinsin</label>
          <select aria-label="Narx" value={p.price_mode} onChange={(e) => change([p.id], { price_mode: e.target.value })}>
            <option value="">Narx: umumiy</option>
            <option value="show">Narx: ko'rinsin</option>
            <option value="hide">Narx: yashirin</option>
          </select>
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
    </div>
  );
}
