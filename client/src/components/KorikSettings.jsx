import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import MarkazLink from './MarkazLink.jsx';
import { TELEGRAM } from '../lib/poswayContact.js';

// (2026-12-25) Sozlamalar → Posway ko'rik.
const time = (v) => new Date(v).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const money = (n) => `${Math.round(Number(n || 0)).toLocaleString('uz-UZ')} so'm`;
export const MODES = { kor: "Faqat ko'rish", tuzat: "Ko'rish va tuzatish" };
const tell = () => window.dispatchEvent(new Event('posway:korik'));

function Door({ onOpen }) {
  const [d, setD] = useState(null);
  const [hours, setHours] = useState(1);
  const [mode, setMode] = useState('kor');
  const [num, setNum] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/korik`;
  const load = () => api.korik().then(setD).catch((e) => setError(e.message));
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, []);
  useEffect(() => { if (d) onOpen(!!d.open && !d.inside); }, [d]);
  async function run(p) {
    setError('');
    try { setD(await p); tell(); return true; } catch (e) { setError(e.message); return false; }
  }
  if (!d) return <div className="card">{error || 'Yuklanmoqda...'}</div>;
  return (
    <>
      <div className="card korik">
        {!d.open && (
          <>
            <h3>Ustaga ruxsat berish</h3>
            <p>Posway'da biror narsa tushunarsiz yoki xato bo'lsa, Posway ustasi kirib ko'radi. Ruxsatsiz hech kim kira olmaydi, vaqti tugasa o'zi yopiladi.</p>
            <label>Ustaga nima mumkin</label>
            <div className="korik-pick">{Object.entries(MODES).map(([k, t]) => <button key={k} type="button" className={`btn ${mode === k ? '' : 'secondary'}`} aria-pressed={mode === k} onClick={() => setMode(k)}>{k === 'kor' ? '👁️' : '🛠'} {t}</button>)}</div>
            <label>Qancha vaqtga</label>
            <div className="korik-pick">{[[1, '1 soat'], [3, '3 soat'], [24, '1 kun']].map(([h, t]) => <button key={h} type="button" className={`btn ${hours === h ? '' : 'secondary'}`} aria-pressed={hours === h} onClick={() => setHours(h)}>{t}</button>)}</div>
            <p className="korik-dim">Parollar, xodimlar, zaxira nusxa, bot sozlamasi va «Noldan boshlash» ustaga doim yopiq.</p>
            <button type="button" className="btn korik-go" onClick={() => run(api.korikOpen(hours, mode))}>Ruxsat berish</button>
          </>
        )}
        {d.open && (
          <>
            <h3>{d.inside ? '🟢 Usta ichkarida' : '🔓 Ruxsat berildi'}: {MODES[d.door.mode].toLowerCase()}</h3>
            <p>Soat <b>{time(d.door.until)}</b> gacha.</p>
            {!d.inside && (
              <ol>
                <li>Ustaga shu manzilni yuboring: <b>{link}</b>
                  <div className="korik-pick">
                    <button type="button" className="btn secondary" onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true)).catch(() => {})}>{copied ? '✅ Nusxa olindi' : '📋 Nusxa olish'}</button>
                    <a className="btn secondary" href={TELEGRAM.url} target="_blank" rel="noreferrer">✈️ Ustaga yozish</a>
                  </div>
                </li>
                <li>Usta ekranida 4 xonali raqam chiqadi va uni sizga aytadi. Raqamni shu yerga yozing:
                  <form className="korik-pick" onSubmit={async (e) => { e.preventDefault(); if (await run(api.korikApprove(num))) setNum(''); }}>
                    <input inputMode="numeric" autoComplete="off" maxLength={4} aria-label="Usta aytgan raqam" value={num} onChange={(e) => setNum(e.target.value.replace(/\D/g, ''))} placeholder="0000" />
                    <button className="btn" disabled={num.length !== 4}>Kiritish</button>
                  </form>
                  {d.waiting > 0 && <b className="korik-wait">Usta kutyapti</b>}
                </li>
              </ol>
            )}
            <button type="button" className="btn danger korik-go" onClick={() => run(api.korikClose())}>{d.inside ? "Ustani chiqarish va yopish" : 'Yopish'}</button>
          </>
        )}
        {error && <p className="korik-err">{error}</p>}
      </div>
      <div className="card korik">
        <h3>Oldingi ko'riklar</h3>
        {d.history.length === 0 && <p>Hali usta kirmagan.</p>}
        {d.history.map((h) => (
          <details key={h.in}>
            <summary>{time(h.in)}{h.out ? ` dan ${time(h.out)} gacha` : ' dan beri ichkarida'} · {MODES[h.mode]} · {h.log.length} ta o'zgarish</summary>
            <p className="korik-dim">Ruxsat bergan: {h.by}. Qurilma: {h.from}. {h.why}</p>
            {h.log.length === 0 ? <p>Hech narsa o'zgartirmagan.</p> : <ul>{h.log.map((x) => <li key={x.t + x.x}>{time(x.t)}: {x.x}{x.a ? ` (${money(x.a)})` : ''}</li>)}</ul>}
          </details>
        ))}
      </div>
    </>
  );
}

function Check() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = () => { setError(''); api.korikCheck().then(setD).catch((e) => setError(e.message)); };
  useEffect(load, []);
  if (!d) return <div className="card">{error || 'Tekshirilmoqda...'}</div>;
  return (
    <div className="card korik">
      <h3>🩺 Tekshiruv</h3>
      {d.health.map((b) => (
        <div key={b.branch}>
          <p><b>{b.branch}</b>: {b.products} mahsulot, {b.sales} chek, {b.customers} mijoz</p>
          {b.problems.length === 0 ? <p className="korik-ok">✅ Qoldiq, partiya va qarzlar o'zaro mos</p> : <ul>{b.problems.map((p) => <li key={p.text}>⚠️ {p.text}: <b>{p.n} ta</b> ({p.sample.join(', ')}{p.n > p.sample.length ? ' ...' : ''})</li>)}</ul>}
        </div>
      ))}
      <h3>Dasturdagi xatolar</h3>
      {d.errors.length === 0 && <p className="korik-ok">✅ Xato yozilmagan</p>}
      {d.errors.map((e) => (
        <details key={e.id}>
          <summary>{e.kind === 'server' ? '🖥️' : '📱'} {e.text} · {e.n} marta · {time(e.last)}</summary>
          <p className="korik-dim">Joyi: {e.where}. Birinchi marta: {time(e.first)}</p>
          {e.stack && <pre>{e.stack}</pre>}
        </details>
      ))}
      <div className="korik-pick">
        <button type="button" className="btn secondary" onClick={load}>🔄 Qayta tekshirish</button>
        {d.errors.length > 0 && <button type="button" className="btn secondary" onClick={() => api.korikClearErrors().then(load).catch((e) => setError(e.message))}>Xatolarni tozalash</button>}
      </div>
      {error && <p className="korik-err">{error}</p>}
      <p className="korik-dim">Versiya {d.server.version || 'sinov'}. Server {d.server.up_min} daqiqadan beri ishlayapti, xotira {d.server.memory_mb} MB.</p>
    </div>
  );
}

export default function KorikSettings() {
  const { user } = useAuth();
  // Usta raqami kutilayotganda boshqa «kod» katagi ko'rinmasin: adashtiradi.
  const [waiting, setWaiting] = useState(false);
  return <div className="korik-page">{!user?.master && <Door onOpen={setWaiting} />}<Check />{!user?.master && !waiting && <MarkazLink />}</div>;
}
