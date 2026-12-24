import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';

// (2026-12-24) Ulangan qurilmalar — Telegram'dagidek: kim qayerdan kirgan, begonasini chiqarib yuborish.
function ago(iso) {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 12) return 'hozir faol';
  if (m < 60) return `${m} daqiqa oldin`;
  if (m < 1440) return `${Math.floor(m / 60)} soat oldin`;
  return `${Math.floor(m / 1440)} kun oldin`;
}
const icon = (d) => (d.kind === 'tg' ? '✈️' : /telefon|iPhone|iPad/.test(d.name) ? '📱' : '💻');

export default function DevicesSettings() {
  const { user, saveSession } = useAuth();
  const [people, setPeople] = useState(null);
  const [error, setError] = useState('');
  const [ask, setAsk] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.devices().then((r) => { setPeople(r); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function confirm() {
    setBusy(true);
    try {
      if (ask.others) { const r = await api.closeOtherDevices(); saveSession(r.token, r.user); } else await api.closeDevice(ask.person.id, ask.d.id);
      setAsk(null);
      await load();
    } catch (e) { setError(e.message); setAsk(null); }
    setBusy(false);
  }
  const mine = people?.find((p) => p.id === user.id);
  const others = (mine?.devices || []).filter((d) => !d.current).length;

  return (
    <div className="devices">
      {error && <p style={{ color: 'var(--red)', fontWeight: 700 }}>❌ {error}</p>}
      {!people && !error && <p>Yuklanmoqda...</p>}
      {(people || []).map((p) => (
        <div key={p.id} className="card">
          <h3>{p.id === user.id ? 'Mening qurilmalarim' : p.full_name}{p.id !== user.id && <small> login: {p.username}</small>}</h3>
          {p.devices.length === 0 && <p className="dev-dim">Hozir hech qayerdan kirmagan</p>}
          {p.devices.map((d) => (
            <div key={d.id} className="dev-row">
              <span className="dev-ic" aria-hidden="true">{icon(d)}</span>
              <div>
                <b>{d.name}{d.kind === 'tg' ? ' (Telegram ichida)' : ''}</b>
                {d.current ? <span className="dev-now">Shu qurilma</span> : <span className="dev-dim"> · {ago(d.seen)}</span>}
                <div className="dev-dim">Kirgan: {new Date(d.at).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}{d.ip ? ` · IP ${d.ip}` : ''}{d.country ? ` · ${d.country}` : ''}</div>
              </div>
              {!d.current && <button type="button" className="btn danger" onClick={() => setAsk({ person: p, d })}>Chiqarish</button>}
            </div>
          ))}
          {p.id === user.id && others > 0 && <button type="button" className="btn danger dev-all" onClick={() => setAsk({ others: true })}>Boshqa hamma qurilmadan chiqarish ({others})</button>}
        </div>
      ))}
      <p className="dev-dim">Begona qurilma ko'rsangiz: avval chiqaring, keyin parolingizni almashtiring (Sozlamalar → Parolim va Telegram). Kirish 7 kundan keyin o'zi tugaydi.</p>
      {ask && (
        <div className="modal-overlay" onClick={() => !busy && setAsk(null)}>
          <div className="modal" role="dialog" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>{ask.others ? 'Boshqa hamma qurilma chiqarilsinmi?' : `«${ask.d.name}» chiqarilsinmi?`}</h3>
            <p>{ask.others ? 'Faqat shu qurilma qoladi. Boshqalarida qaytadan kirish kerak bo\'ladi.' : 'U qurilma darhol chiqadi. Qayta kirish uchun login-parol kerak bo\'ladi.'}</p>
            {ask.d?.kind === 'tg' && <p style={{ fontWeight: 700 }}>⚠️ Bu Telegram orqali kirgan: o'sha Telegram'dan qayta ochsa, yana kiradi. Butunlay yopish uchun Telegram bog'lanishini uzing yoki xodimni bloklang.</p>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={busy} onClick={() => setAsk(null)}>Yopish</button>
              <button type="button" className="btn danger" style={{ flex: 1 }} disabled={busy} onClick={confirm}>Ha, chiqarilsin</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
