// (2026-12-25) ✏️ Mahsulotni bot ichida tahrirlash (egasi va ruxsati bor xodim).
import { useEffect, useRef, useState } from 'react';
import { call, photoUrl, som } from './shopApi.js';
import { Arrow } from './icons.jsx';
import { Camera, shrink } from '../lib/photoTools.jsx';

const LABELS = ['Chegirma', 'Aksiya', ''];
const digits = (s) => String(s).replace(/\D/g, '');
const group = (s) => digits(s).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const today = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);

function Photos({ id, photos, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [camera, setCamera] = useState(false);
  const gal = useRef(null);
  const cam = useRef(null);
  async function run(fn) {
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) { setError(e.message); }
    setBusy(false);
  }
  const send = async (pic) => onChange((await call(`/edit/${id}/photo`, pic)).photos);
  const add = (e) => { const files = [...e.target.files].slice(0, 5 - photos.length); e.target.value = ''; run(async () => { for (const f of files) await send(await shrink(f)); }); };
  const save = (next) => run(async () => onChange((await call(`/edit/${id}/photos`, { photos: next })).photos));
  const move = (i, by) => { const n = [...photos]; [n[i], n[i + by]] = [n[i + by], n[i]]; save(n); };
  return (
    <section>
      <h2>Rasmlar ({photos.length}/5)</h2>
      {photos.length > 0 && (
        <div className="ed-pics">
          {photos.map((k, i) => (
            <figure key={k}>
              <img src={photoUrl(k, true)} alt={`${i + 1}-rasm`} />
              {i === 0 && <span className="ed-main">Asosiy</span>}
              <figcaption>
                <button type="button" disabled={busy || i === 0} aria-label="Oldinga" onClick={() => move(i, -1)}>←</button>
                <button type="button" disabled={busy} className="link--red" aria-label={`${i + 1}-rasmni o'chirish`} onClick={() => { if (window.confirm("Rasm o'chirilsinmi?")) save(photos.filter((x) => x !== k)); }}>O'chirish</button>
                <button type="button" disabled={busy || i === photos.length - 1} aria-label="Keyinga" onClick={() => move(i, 1)}>→</button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {photos.length < 5 && (
        <div className="ed-two">
          <button type="button" className="b b--plain" disabled={busy} onClick={() => { setError(''); if (navigator.mediaDevices?.getUserMedia) setCamera(true); else cam.current.click(); }}>📷 Rasmga olish</button>
          <button type="button" className="b b--plain" disabled={busy} onClick={() => gal.current.click()}>🖼 Galereya</button>
        </div>
      )}
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={add} />
      <input ref={gal} type="file" accept="image/*" multiple hidden onChange={add} />
      {camera && <Camera onShot={(pic) => { setCamera(false); run(() => send(pic)); }} onClose={() => setCamera(false)} onFail={(m) => { setCamera(false); setError(m); }} />}
      {busy && <p className="sub">Saqlanmoqda…</p>}
      {error && <p className="err">{error}</p>}
    </section>
  );
}

function Learn({ options, category, onDone }) {
  const [error, setError] = useState('');
  const yes = async (word) => { try { await call('/edit/learn', { word, category }); onDone(); } catch (e) { setError(e.message); } };
  return (
    <main className="narrow">
      <h1>Boshqalari ham «{category}»ga o'tsinmi?</h1>
      <p>Nomida shu so'z bor mahsulotlar. Keyin keladigan yangilari ham o'zi shu yerga tushadi.</p>
      {options.map((o) => <button key={o.word} type="button" className="b b--plain ed-learn" onClick={() => yes(o.word)}><b>«{o.word}»: yana {o.n} ta</b><span>{o.names.join(', ')}</span></button>)}
      <button type="button" className="b" onClick={onDone}>Yo'q, faqat shu mahsulot</button>
      {error && <p className="err">{error}</p>}
    </main>
  );
}

export default function Edit({ id, queue, onSaved, back, swap, refresh }) {
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [learn, setLearn] = useState(null);
  const fill = (r) => {
    setD(r);
    setF({ text: r.text, car_models: r.car_models, category: r.category, price: String(r.price), keep_old: true, label: r.sale ? r.sale.label : 'Chegirma', until: r.sale?.until || '', show_price: r.price_shown, hidden: r.hidden });
  };
  useEffect(() => { call(`/edit/${id}`).then(fill).catch((e) => setError(e.message)); }, [id]);
  const bar = <div className="bar"><button type="button" className="back" aria-label="Orqaga" onClick={back}><Arrow /></button><h1>Tahrirlash</h1></div>;
  if (!f) return <main className="narrow">{bar}<p className={error ? 'err' : 'empty'}>{error || 'Yuklanmoqda…'}</p></main>;

  const v = Number(digits(f.price)) || 0;
  const lower = v > 0 && v < d.base_price;
  const set = (patch) => setF((o) => ({ ...o, ...patch }));
  const rest = queue ? queue.slice(queue.indexOf(id) + 1) : [];
  const priceTouched = v !== d.price || (lower && (!f.keep_old || f.label !== (d.sale?.label || '') || f.until !== (d.sale?.until || '')));
  const leave = (next) => { if (next) swap({ name: 'edit', id: next, queue, onSaved }); else back(); };
  async function save(next, sure) {
    setBusy(true);
    setError('');
    try {
      const r = await call(`/edit/${id}`, {
        text: f.text, car_models: f.car_models, category: f.category, show_price: f.show_price, hidden: f.hidden,
        ...(priceTouched ? { price: v, keep_old: f.keep_old, label: f.label, until: f.until } : {}), ...(sure ? { sure } : {}),
      });
      onSaved?.();
      refresh();
      if (r.learn?.length) setLearn({ options: r.learn, category: f.category, next }); else leave(next);
    } catch (e) {
      if (e.ask && window.confirm(e.message)) { await save(next, true); return; }
      if (!e.ask) setError(e.message);
    }
    setBusy(false);
  }
  if (learn) return <Learn {...learn} onDone={() => { onSaved?.(); refresh(); leave(learn.next); }} />;
  const own = !LABELS.includes(f.label);
  return (
    <main className="narrow ed">
      {bar}
      <h2>{d.name}</h2>
      {d.missing.length > 0 ? <p className="ed-miss">Yetishmaydi: {d.missing.join(', ')}</p> : <p className="have">Ma'lumoti to'liq</p>}
      <Photos id={id} photos={d.photos} onChange={(photos) => { setD((o) => ({ ...o, photos, missing: photos.length ? o.missing.filter((x) => x !== 'rasm') : ['rasm', ...o.missing.filter((x) => x !== 'rasm')] })); onSaved?.(); refresh(); }} />
      <section>
        <h2>Narxi</h2>
        <label className="lb">Onlayn narx<input inputMode="numeric" value={group(f.price)} onChange={(e) => set({ price: digits(e.target.value) })} /></label>
        <p className="sub">Do'kondagi narxi: {som(d.shop_price)}. Kassadagi narx o'zgarmaydi.{v !== d.shop_price && <> <button type="button" className="link" onClick={() => set({ price: String(d.shop_price) })}>Do'kon narxini qo'yish</button></>}</p>
        {lower && (
          <div className="ed-sale">
            <label className="ed-check"><input type="checkbox" checked={f.keep_old} onChange={(e) => set({ keep_old: e.target.checked })} />Eski narx chizilib ko'rinsin: <s>{som(d.base_price)}</s></label>
            {f.keep_old && (
              <>
                <p className="sub">Yozuv</p>
                <div className="chips chips--wrap">{LABELS.map((l) => <button key={l || 'yoq'} type="button" className={f.label === l ? 'on' : ''} onClick={() => set({ label: l })}>{l || 'Yozuvsiz'}</button>)}<button type="button" className={own ? 'on' : ''} onClick={() => { if (!own) set({ label: ' ' }); }}>O'zim yozaman</button></div>
                {own && <label className="lb">O'z yozuvingiz<input maxLength={24} value={f.label.trimStart()} placeholder="Yil oxiri" onChange={(e) => set({ label: e.target.value || ' ' })} /></label>}
                <label className="lb">Qachongacha (yozilmasa, o'zingiz to'xtatguncha)<input type="date" min={today()} value={f.until} onChange={(e) => set({ until: e.target.value })} /></label>
              </>
            )}
          </div>
        )}
        {v > d.base_price && <p className="sub">Narx ko'tarildi: mijoz faqat yangi narxni ko'radi.</p>}
        <label className="ed-check"><input type="checkbox" checked={f.show_price} onChange={(e) => set({ show_price: e.target.checked })} />Narxi mijozga ko'rinsin</label>
      </section>
      <section>
        <h2>Ma'lumoti</h2>
        <label className="lb">Mahsulot haqida<textarea rows={5} maxLength={2000} value={f.text} onChange={(e) => set({ text: e.target.value })} placeholder="Holati, o'lchami, nima uchun kerakligi" /></label>
        <label className="lb">Qaysi mashinalarga mos (vergul bilan)<input value={f.car_models} onChange={(e) => set({ car_models: e.target.value })} placeholder="Nexia, Matiz" /></label>
        <label className="lb">Kategoriya<select value={f.category} onChange={(e) => set({ category: e.target.value })}><option value="">O'zi aniqlagan: {d.auto_category}</option>{d.categories.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
        <label className="ed-check"><input type="checkbox" checked={!f.hidden} onChange={(e) => set({ hidden: !e.target.checked })} />Magazinda ko'rinsin</label>
      </section>
      {error && <p className="err">{error}</p>}
      <div className="buybar"><div className="buybar-in">
        {rest.length > 0 && <button type="button" className="b b--plain" disabled={busy} onClick={() => leave(rest[0])}>O'tkazib yuborish</button>}
        <button type="button" className="b" disabled={busy || !(v > 0)} onClick={() => save(rest[0])}>{busy ? 'Saqlanmoqda…' : rest.length ? `Saqlash, keyingisi (${rest.length})` : 'Saqlash'}</button>
      </div></div>
    </main>
  );
}
