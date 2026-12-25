import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';

// (2026-12-25) Sahifa tepasida: ustaga — qancha vaqti qolgani, egasiga — usta ichkarida ekani.
const left = (until) => { const m = Math.max(0, Math.ceil((until - Date.now()) / 60000)); return m >= 60 ? `${Math.floor(m / 60)} soat ${m % 60} daqiqa` : `${m} daqiqa`; };

export default function KorikBar() {
  const { user, logout } = useAuth();
  const [s, setS] = useState(null);
  const [, tick] = useState(0);
  const master = user?.master;
  const watch = user?.role === 'admin' && !master;
  useEffect(() => {
    if (master) { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }
    if (!watch) return undefined;
    const load = () => api.korikState().then(setS).catch(() => {});
    load();
    const t = setInterval(load, 30000);
    window.addEventListener('posway:korik', load);
    return () => { clearInterval(t); window.removeEventListener('posway:korik', load); };
  }, [!!master, watch]);
  if (master) {
    return (
      <div className="korik-bar" role="status">
        <span>🛠 <b>Posway ko'rik</b>: {master.mode === 'tuzat' ? "ko'rish va tuzatish" : "faqat ko'rish"}. Qoldi: {left(master.until)}</span>
        <Link className="btn secondary" to="/sozlamalar?bolim=korik">🩺 Tekshiruv</Link>
        <button type="button" className="btn" onClick={async () => { await api.korikLeave().catch(() => {}); logout(); window.location.href = '/korik'; }}>Chiqish</button>
      </div>
    );
  }
  if (!watch || !s?.open) return null;
  return (
    <div className="korik-bar" role="status">
      <span>🛠 {s.inside ? <><b>Posway ustasi ichkarida</b>. Qoldi: {left(s.inside.until)}</> : s.waiting ? <b>Usta kirmoqchi: ekranidagi raqamni yozing</b> : <>Posway ko'rik ochiq. Qoldi: {left(s.door.until)}</>}</span>
      <Link className="btn" to="/sozlamalar?bolim=korik">{s.inside ? "Ko'rish yoki yopish" : 'Ochish'}</Link>
    </div>
  );
}
