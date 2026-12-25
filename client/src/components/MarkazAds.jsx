import { useRef, useState } from 'react';
import { api } from '../api.js';
import { shrink } from '../lib/photoTools.jsx';
import MoneyInput from './MoneyInput.jsx';

// (2026-12-25) Reklama markazi: hamma do'konning boti orqali, faqat rozi mijozga.
const money = (n) => `${Math.round(Number(n || 0)).toLocaleString('uz-UZ')} so'm`;
const day = (d) => String(d || '').split('-').reverse().join('.');

function AdForm({ shops, act, onClose }) {
  const [f, setF] = useState({ client: '', price: '', text: '', url: '', button: '', days: 7 });
  const [pic, setPic] = useState(null);
  const [all, setAll] = useState(true);
  const [ids, setIds] = useState([]);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef(null);
  const set = (k) => (e) => { setOk(''); setF({ ...f, [k]: e.target.value }); };
  const body = () => ({ ...f, price: Number(f.price) || 0, shops: all ? null : ids, ...(pic || {}) });
  const people = shops.filter((s) => all || ids.includes(s.id)).reduce((a, s) => a + (s.last?.audience || 0), 0);
  async function run(fn) { setBusy(true); setError(''); setOk(''); try { await fn(); } catch (e) { setError(e.message); } setBusy(false); }
  const send = (e) => {
    e.preventDefault();
    if (!window.confirm(`Reklama ${all ? `${shops.length} ta` : `${ids.length} ta`} do'konning boti orqali ketadi, ko'pi bilan ${people} kishiga. Yuborilgani qaytarib olinmaydi. Boshlaymizmi?`)) return;
    run(async () => { await act(api.markazAdAdd(body())); onClose(); });
  };
  return (
    <div className="modal-overlay">
      <form className="modal" onSubmit={send}>
        <h3 style={{ marginTop: 0 }}>📢 Yangi reklama</h3>
        <div className="form-row"><label>Reklama beruvchi</label><input value={f.client} maxLength={60} onChange={set('client')} placeholder="Kimdan" /></div>
        <div className="form-row"><label>Olgan pulingiz</label><MoneyInput value={f.price} onChange={(v) => setF({ ...f, price: v })} /></div>
        <div className="form-row"><label>Matni</label><textarea rows={5} maxLength={800} value={f.text} onChange={set('text')} /></div>
        <div className="form-row"><label>Rasmi</label><div className="korik-pick">
          {pic && <img src={pic.thumb} alt="Tanlangan rasm" style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 8 }} />}
          <button type="button" className="btn secondary" disabled={busy} onClick={() => file.current.click()}>{pic ? 'Almashtirish' : '🖼 Tanlash'}</button>
          {pic && <button type="button" className="btn secondary" onClick={() => setPic(null)}>Olib tashlash</button>}
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const x = e.target.files[0]; e.target.value = ''; if (x) run(async () => setPic(await shrink(x))); }} />
        </div></div>
        <div className="form-row"><label>Tugma havolasi</label><input value={f.url} maxLength={300} onChange={set('url')} placeholder="https://t.me/kanal" inputMode="url" /></div>
        {f.url && <div className="form-row"><label>Tugma yozuvi</label><input value={f.button} maxLength={40} onChange={set('button')} placeholder="Batafsil" /></div>}
        <div className="form-row"><label>Necha kun turadi</label><div className="korik-pick">{[3, 7, 14].map((n) => <button key={n} type="button" className={`btn ${f.days === n ? '' : 'secondary'}`} aria-pressed={f.days === n} onClick={() => setF({ ...f, days: n })}>{n} kun</button>)}</div></div>
        <div className="form-row"><label>Qaysi do'konlar</label><div>
          <div className="korik-pick"><button type="button" className={`btn ${all ? '' : 'secondary'}`} aria-pressed={all} onClick={() => setAll(true)}>Hammasi</button><button type="button" className={`btn ${all ? 'secondary' : ''}`} aria-pressed={!all} onClick={() => setAll(false)}>Tanlab</button></div>
          {!all && shops.map((s) => <label key={s.id} className="mk-pick"><input type="checkbox" checked={ids.includes(s.id)} onChange={(e) => setIds(e.target.checked ? [...ids, s.id] : ids.filter((x) => x !== s.id))} /><span>{s.name} ({s.last?.audience || 0} kishi)</span></label>)}
        </div></div>
        <p>Rozi bo'lgan mijozlar: <b>{people} kishi</b>. Bir odamga haftasiga ko'pi bilan 1 ta reklama boradi, faqat 10:00 dan 20:00 gacha.</p>
        {error && <p className="korik-err">{error}</p>}
        {ok && <p className="korik-ok">{ok}</p>}
        <div className="modal-actions" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn secondary" style={{ flex: '1 1 120px' }} onClick={onClose}>Yopish</button>
          <button type="button" className="btn secondary" style={{ flex: '1 1 160px' }} disabled={busy || !f.text.trim()} onClick={() => run(async () => { await api.markazAdTest(body()); setOk("✅ Botingizga yuborildi, ko'rib chiqing"); })}>👁️ Avval o'zimga</button>
          <button className="btn" style={{ flex: '1 1 160px' }} disabled={busy || !f.text.trim() || (!all && !ids.length)}>Tarqatish</button>
        </div>
      </form>
    </div>
  );
}

export default function MarkazAds({ d, act, click }) {
  const [open, setOpen] = useState(false);
  const shops = d.shops.filter((s) => s.linked);
  return (
    <>
      <div className="korik-pick"><button type="button" className="btn" disabled={!shops.length} onClick={() => setOpen(true)}>+ Reklama</button><span>Rozi bo'lgan mijozlar: <b>{shops.reduce((a, s) => a + (s.last?.audience || 0), 0)}</b> kishi. Shu oy reklamadan: <b>{money(d.ad_month)}</b></span></div>
      {!shops.length && <div className="card">Avval kamida bitta do'kon ulansin.</div>}
      {shops.length > 0 && d.ads.length === 0 && <div className="card">Hali reklama yo'q.</div>}
      <div className="mk-list">
        {d.ads.map((a) => (
          <article className="card mk" key={a.id}>
            <header><h3>{a.client || 'Reklama'}</h3><span className={`mk-st mk-st--${a.live ? 'bor' : 'kutmoqda'}`}>{a.live ? 'Ketyapti' : a.stopped ? "To'xtatilgan" : 'Tugagan'}</span></header>
            <p className="korik-dim">{day(a.created)} dan {new Date(a.until).toLocaleDateString('ru-RU')} gacha. {a.shops ? `${a.shops.length} ta do'kon` : "Hamma do'kon"}{a.price ? `. ${money(a.price)}` : ''}</p>
            <p style={{ whiteSpace: 'pre-line' }}>{a.photo ? '🖼 ' : ''}{a.text}</p>
            {a.button && <p><a href={a.button.url} target="_blank" rel="noreferrer">{a.button.text}</a></p>}
            <p>Yetib bordi: <b>{a.sent} kishi</b>{a.failed ? `, bormadi: ${a.failed}` : ''}</p>
            {a.rows.length > 1 && <details><summary>Do'konlar bo'yicha</summary><ul>{a.rows.map((r) => <li key={r.shop}>{r.shop}: {r.sent}</li>)}</ul></details>}
            <div className="korik-pick">
              {a.live && <button type="button" className="btn secondary" onClick={() => { if (window.confirm("Reklama to'xtatilsinmi? Hali bormagan odamlarga endi bormaydi.")) click(api.markazAdStop(a.id)); }}>To'xtatish</button>}
              {!a.live && <button type="button" className="btn danger" onClick={() => { if (window.confirm("Reklama ro'yxatdan o'chirilsinmi? Undan tushgan pul ham hisobdan chiqadi.")) click(api.markazAdDelete(a.id)); }}>O'chirish</button>}
            </div>
          </article>
        ))}
      </div>
      {open && <AdForm shops={shops} act={act} onClose={() => setOpen(false)} />}
    </>
  );
}
