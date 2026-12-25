import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useShopInfo } from '../lib/shopInfo.js';
import loginMark from '../assets/login-mark.webp?inline';

// (2026-12-25) Usta shu sahifadan kiradi: raqamini do'kon egasiga aytadi.
export default function Korik() {
  const { user, saveSession } = useAuth();
  const shop = useShopInfo();
  const navigate = useNavigate();
  const [a, setA] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!a) return undefined;
    const t = setInterval(async () => {
      try {
        const r = await api.korikWait(a.id, a.secret);
        if (!alive.current || r.state === 'kutmoqda') return;
        clearInterval(t);
        if (r.state !== 'ruxsat') { setA(null); setError("Vaqti tugadi yoki do'kon egasi yopdi. Qaytadan so'rang."); return; }
        localStorage.setItem('posway_token', r.token);
        const me = await api.me();
        saveSession(r.token, me);
        navigate('/', { replace: true });
      } catch { /* internet uzilsa — keyingi safar */ }
    }, 3000);
    return () => clearInterval(t);
  }, [a]);
  // Usta allaqachon ichkarida (sahifa qayta ochilgan) — Posway'ning o'ziga.
  useEffect(() => { if (user?.master) navigate('/', { replace: true }); }, [user]);
  async function ask() {
    setBusy(true);
    setError('');
    try { setA(await api.korikAsk()); } catch (e) { setError(e.message); }
    setBusy(false);
  }
  return (
    <main className="korik-enter">
      <div className="card">
        <img src={loginMark} alt="Posway" />
        <h1>Posway ko'rik</h1>
        {shop.name && <p>Do'kon: <b>{shop.name}</b></p>}
        {user && !user.master ? (
          <p>Siz bu qurilmada {user.full_name} bo'lib kirgansiz. Usta bo'lib kirish uchun avval chiqing yoki boshqa brauzer oching.</p>
        ) : a ? (
          <>
            <p>Shu raqamni do'kon egasiga ayting:</p>
            <div className="korik-num" aria-live="polite">{a.num}</div>
            <p>Egasi uni Posway'ga yozishi bilan o'zi ochiladi. Sahifani yopmang.</p>
          </>
        ) : (
          <>
            <p>Do'kon egasi ruxsat bergan bo'lsa, kirish uchun raqam oling.</p>
            <button type="button" className="btn" disabled={busy} onClick={ask}>Raqam olish</button>
          </>
        )}
        {error && <p className="korik-err">{error}</p>}
      </div>
    </main>
  );
}
