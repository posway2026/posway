import { useState } from 'react';
import { api } from '../api.js';
import { downloadLawPdf } from '../lib/lawPdf.js';

// (2026-12-25) Do'kon pasporti: havolalar va ochish ro'yxati. Maxfiy kod bu yerga yozilmaydi.
const LINKS = [
  ['site', '🖥 Posway manzili', 'https://dokon.onrender.com'], ['api', '⚙️ Server manzili', 'https://dokon-api.onrender.com'],
  ['bot', '🤖 Mijozlar boti', 'https://t.me/dokon_bot'], ['group', '👥 Zakas guruhi', 'https://t.me/+...'],
  ['render', '🚀 Render', 'https://dashboard.render.com/...'], ['github', '📦 GitHub', 'https://github.com/dokon/posway'],
  ['supabase', '🗄 Supabase', 'https://supabase.com/dashboard/project/...'], ['vault', '🔐 Bitwarden papkasi', 'https://vault.bitwarden.com/...'],
  ['mail', '✉️ Gmail', 'dokon@gmail.com'],
];
const day = (d) => String(d || '').split('-').reverse().join('.');

export default function ShopPass({ shop, act, onClose }) {
  const p = shop.pass;
  const [edit, setEdit] = useState(Object.keys(p.links).length < 2);
  const [f, setF] = useState(p.links);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [going, setGoing] = useState({}); // bosilgani darhol ko'rinsin, javob kelguncha
  async function run(fn) { setError(''); setOk(''); try { await fn(); return true; } catch (e) { setError(e.message); return false; } }
  return (
    <div className="modal-overlay">
      <div className="modal korik">
        <h3 style={{ marginTop: 0 }}>📇 {shop.name}: pasport</h3>
        <div className="mk-ready"><b>{p.done}/{p.total} tayyor</b><progress max={p.total} value={p.done} /></div>
        {error && <p className="korik-err">{error}</p>}
        {ok && <p className="korik-ok">{ok}</p>}
        <h3>Havolalar</h3>
        {edit ? (
          <form onSubmit={async (e) => { e.preventDefault(); if (await run(() => act(api.markazPass(shop.id, { links: Object.fromEntries(LINKS.map(([k]) => [k, f[k] || ''])) })))) setEdit(false); }}>
            {LINKS.map(([k, t, ph]) => <div className="form-row" key={k}><label>{t}</label><input value={f[k] || ''} maxLength={300} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>)}
            <p className="korik-dim">Parol, bot tokeni va boshqa maxfiy kodlar bu yerga yozilmaydi, ularni Bitwarden'da saqlang.</p>
            <button className="btn">Saqlash</button>
          </form>
        ) : (
          <>
            <ul className="mk-links">{LINKS.filter(([k]) => p.links[k]).map(([k, t]) => <li key={k}><a href={k === 'mail' ? `mailto:${p.links[k]}` : p.links[k]} target="_blank" rel="noreferrer">{t}</a></li>)}</ul>
            <div className="korik-pick">
              <button type="button" className="btn secondary" onClick={() => { setF(p.links); setEdit(true); }}>✏️ O'zgartirish</button>
              <button type="button" className="btn secondary" onClick={() => run(async () => { await api.markazPassSend(shop.id); setOk('✅ Botingizga yuborildi. Yopiq kanalingizga o\'tkazib, qadab qo\'ying.'); })}>✈️ Botimga yuborish</button>
            </div>
          </>
        )}
        {p.groups.map((g) => (
          <div key={g.title}>
            <h3>{g.title}</h3>
            {g.steps.map((x) => (
              <label key={x.key} className="mk-step"><input type="checkbox" checked={going[x.key] ?? x.done} disabled={x.auto || x.key in going} onChange={async (e) => { const on = e.target.checked; setGoing((o) => ({ ...o, [x.key]: on })); await run(() => act(api.markazPass(shop.id, { steps: { [x.key]: on } }))); setGoing(({ [x.key]: _, ...rest }) => rest); }} />
                <span>{x.text}{x.auto && <small>{x.done ? "O'zi tekshirdi" : "Tayyor bo'lsa, o'zi belgilanadi"}</small>}{x.at && <small>{day(x.at)}</small>}</span></label>
            ))}
          </div>
        ))}
        <h3>🛡 Server va qonun</h3>
        <p className={p.place.ok ? 'korik-ok' : 'korik-err'}>{p.place.ok ? '📍 Server va baza: Germaniya, Frankfurt' : p.place.db === 'other' ? `Baza Frankfurtda emas: ${p.place.region}` : "Joyi tasdiqlanmagan. Yuqoridagi Supabase va Render qadamlarini bajarib, belgilang"}</p>
        {p.law.groups.map(([title, list]) => (
          <details key={title} className="mk-law"><summary>{title}</summary>
            <ul>{list.map(([t, src, url]) => <li key={t}>{t}{src && <a href={url} target="_blank" rel="noreferrer">{src}</a>}</li>)}</ul></details>
        ))}
        <p className="korik-dim">{p.law.note} Birinchi sotuvdan oldin yuristga ko'rsating. Tekshirilgan sana: {p.law.checked}</p>
        <button type="button" className="btn" style={{ marginBottom: 8 }} disabled={!p.place.ok} onClick={() => run(async () => { await downloadLawPdf(shop); setOk('✅ PDF tayyor. Chop etib, shartnomaga qo\'shib bering.'); })}>📄 Mijozga varaqni PDF qilish</button>
        <button type="button" className="btn secondary" disabled={!p.place.ok} onClick={() => run(async () => { await api.markazLawSend(shop.id); setOk("✅ Varaq botingizga yuborildi. Uni do'kon egasiga o'tkazsangiz bo'ladi."); })}>✈️ Mijozga varaqni botimga yuborish</button>
        <div className="modal-actions"><button type="button" className="btn secondary" style={{ width: '100%', marginTop: 12 }} onClick={onClose}>Yopish</button></div>
      </div>
    </div>
  );
}
