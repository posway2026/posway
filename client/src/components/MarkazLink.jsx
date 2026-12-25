import { useEffect, useState } from 'react';
import { api } from '../api.js';

// (2026-12-25) Do'kon egasi: Posway markaziga ulanish va savdo summasiga rozilik.
export default function MarkazLink() {
  const [d, setD] = useState(null);
  const [code, setCode] = useState('');
  const [sales, setSales] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.markazLink().then(setD).catch((e) => setError(e.message)); }, []);
  async function run(p) {
    setBusy(true);
    setError('');
    try { setD(await p); setCode(''); } catch (e) { setError(e.message); }
    setBusy(false);
  }
  if (!d) return null;
  const consent = (on, change) => (
    <label className="korik-check"><input type="checkbox" checked={on} disabled={busy} onChange={(e) => change(e.target.checked)} />
      <span>Savdo summasini ham ko'rsatishga roziman<small>Bugungi va shu oylik savdo summasi va cheklar soni. Istalgan payt o'chirsangiz bo'ladi.</small></span></label>
  );
  return (
    <div className="card korik">
      <h3>📡 Posway markazi</h3>
      <p>Ulansa, Posway ustasi do'koningiz ishlab turganini, versiyasini va xatolar sonini ko'rib turadi. Tannarx, foyda, mijozlar va qarzlar hech qachon yuborilmaydi.</p>
      <p>Reklamaga «ha» degan mijozlaringizga Posway reklamasi sizning botingiz orqali haftasiga ko'pi bilan 1 marta boradi. Ularning ismi va raqami markazga berilmaydi.</p>
      {d.linked ? (
        <>
          <p className={d.error ? 'korik-err' : 'korik-ok'}>{d.error ? `⚠️ ${d.error}` : `✅ Ulangan${d.at ? `, oxirgi marta ${new Date(d.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} da yuborildi` : ''}`}</p>
          {consent(d.sales, (on) => run(api.markazSales(on)))}
          <button type="button" className="btn secondary" disabled={busy} onClick={() => { if (window.confirm("Markazdan uzilsinmi? Qayta ulash uchun yangi kod kerak bo'ladi.")) run(api.markazUnlink()); }}>Uzish</button>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (/^\d{4}$/.test(code)) setError("Bu usta aytgan ko'rik raqami. Uni tepadagi «Ustaga ruxsat berish» bo'limiga yozing."); else run(api.markazConnect(code, sales)); }}>
          <label htmlFor="mk-kod">Ulanish kodi (ustadan olasiz)</label>
          <input id="mk-kod" value={code} autoComplete="off" onChange={(e) => setCode(e.target.value.trim())} style={{ width: '100%' }} />
          {consent(sales, setSales)}
          <button className="btn" disabled={busy || !code}>{busy ? 'Ulanmoqda...' : 'Ulash'}</button>
        </form>
      )}
      {error && <p className="korik-err">{error}</p>}
    </div>
  );
}
