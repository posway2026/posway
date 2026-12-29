import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { setStartAtKassa } from '../lib/startUp.js';
import UpdateBar from '../components/UpdateBar.jsx';
import { useAuth } from '../AuthContext.jsx';
import { useShopInfo } from '../lib/shopInfo.js';
import { POSWAY_PHONE, POSWAY_PHONE_NOTE, INSTAGRAM, TELEGRAM } from '../lib/poswayContact.js';
// (2026-12-16) Logotip sahifaning O'ZI bilan birga keladi (alohida yuklanmaydi) —
// oldin yozuvlar chiqib, rasm keyinroq ochilardi. Bu joyda har do'konda Posway turadi.
import loginMark from '../assets/login-mark.webp?inline';
import loginIcon from '../assets/login-icon.webp?inline';

const LOGIN_KEY = 'posway_last_login';
function savedLogin() {
  try { return localStorage.getItem(LOGIN_KEY) || ''; } catch { return ''; }
}
function keepLogin(name) {
  try { if (name) localStorage.setItem(LOGIN_KEY, name); else localStorage.removeItem(LOGIN_KEY); } catch { /* */ }
}

function Qr({ data, label, icon }) {
  return (
    <a className="login-qr" href={data.url} target="_blank" rel="noreferrer" title={data.url}>
      <svg viewBox={`-1 -1 ${data.size + 2} ${data.size + 2}`} shapeRendering="crispEdges" role="img" aria-label={`${label} QR kod`}><path d={data.path} fill="#0b1b4d" /></svg>
      <span>{icon}{label}</span>
    </a>
  );
}
const IgIcon = <svg viewBox="0 0 24 24" fill="none" stroke="#d62976" strokeWidth="2.2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4.2" /><circle cx="17.3" cy="6.7" r="0.9" fill="#d62976" /></svg>;
const TgIcon = <svg viewBox="0 0 24 24" fill="#229ed9" aria-hidden="true"><path d="M21.6 3.4 2.9 10.7c-1 .4-1 1.6 0 1.9l4.6 1.5 1.8 5.5c.2.7 1.1.9 1.6.3l2.5-2.6 4.7 3.5c.6.4 1.4.1 1.6-.6l3.2-15.5c.2-.9-.6-1.6-1.3-1.3ZM9.6 13.6l8.2-6-6.6 7.3-.3 3-1.3-4.3Z" /></svg>;

// Parol maydoni: 👁 bosilsa yozilgan parol ko'rinadi.
function PasswordInput({ show, onToggle, ...props }) {
  return (
    <div className="login-pass">
      <input type={show ? 'text' : 'password'} {...props} />
      <button type="button" onClick={onToggle} title={show ? 'Parolni yashirish' : "Parolni ko'rsatish"} aria-label={show ? 'Parolni yashirish' : "Parolni ko'rsatish"}>{show ? '🙈' : '👁'}</button>
    </div>
  );
}

export default function Login() {
  const [mode, setMode] = useState('login'); // login | code | forgot | reset
  const [ticket, setTicket] = useState('');
  const [username, setUsername] = useState(savedLogin);
  const [remember, setRemember] = useState(true);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const shop = useShopInfo();
  const navigate = useNavigate();

  // (2026-10-01) api.js endi 401 (token muddati tugagan) holatini shu
  // yerga, bitta belgi orqali xabar beradi — shunda foydalanuvchi nega
  // birdan login sahifasiga tushib qolganini tushunadi.
  useEffect(() => {
    const reason = sessionStorage.getItem('posway_session_expired');
    if (reason) {
      setError(reason === '1' || /token/i.test(reason) ? 'Sessiya muddati tugagan — qaytadan tizimga kiring' : reason);
      sessionStorage.removeItem('posway_session_expired');
    }
  }, []);

  function go(next) {
    setMode(next);
    setError('');
    setInfo('');
    setShow(false);
    setCode('');
    setNewPassword('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const r = await login(username, password);
        if (r?.need_code) {
          go('code');
          setTicket(r.ticket);
          setInfo("Bu qurilmadan birinchi marta kiryapsiz. Telegram botingizga 6 xonali kod yuborildi.");
          return;
        }
        keepLogin(remember ? username.trim() : '');
        setStartAtKassa(true); navigate('/');
      } else if (mode === 'code') {
        await login(username, password, { ticket, code: code.trim() });
        keepLogin(remember ? username.trim() : '');
        setStartAtKassa(true); navigate('/');
      } else if (mode === 'forgot') {
        const r = await api.forgotPassword(username.trim());
        go('reset');
        setInfo(r.message);
      } else {
        await api.resetPassword({ username: username.trim(), code: code.trim(), new_password: newPassword });
        const r = await login(username.trim(), newPassword);
        if (r?.need_code) {
          setPassword(newPassword);
          go('code');
          setTicket(r.ticket);
          setInfo("Parol almashdi. Endi Telegram botingizga kelgan yangi 6 xonali kodni yozing.");
          return;
        }
        keepLogin(remember ? username.trim() : '');
        setStartAtKassa(true); navigate('/');
      }
    } catch (err) {
      if (mode === 'code' && err.data?.restart) go('login');
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const button = { login: ['Kirish', 'Kirilmoqda...'], code: ['Tasdiqlash', 'Tekshirilmoqda...'], forgot: ['Kod yuborish', 'Yuborilmoqda...'], reset: ['Parolni almashtirish', 'Saqlanmoqda...'] }[mode];

  return (
    <div className="login-split no-theme">
      <div className="login-panel">
        <div className="login-panel__brand">
          <img src={loginIcon} width="36" height="36" decoding="sync" alt="" />
          Posway
        </div>
        <div className="login-panel__card">
          <img src={loginMark} decoding="sync" alt="" />
          <div className="login-panel__word">Posway<small>BIZNES BOSHQARUVI</small></div>
        </div>
        <div className="login-panel__tagline">
          <h2>Biznesingizni bir joydan boshqaring</h2>
          <p>Sotuv, ombor, mijozlar, qarzlar va hisobotlar bitta tizimda. Telegram bot orqali do'koningizni istalgan joydan kuzating: savdo, qarz va qoldiq doim qo'lingizda.</p>
        </div>
        <div className="login-panel__contact">
          <a className="login-panel__phone" href={`tel:${POSWAY_PHONE.replace(/\s/g, '')}`}>
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.2.4 2.4.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.500c.6 0 1 .4 1 1 0 1.200.2 2.400.6 3.600.1.300 0 .700-.2 1l-2.300 2.200Z" /></svg>
            <span>{POSWAY_PHONE}<small>{POSWAY_PHONE_NOTE}</small></span>
          </a>
          <div className="login-panel__qrs">
            <Qr data={INSTAGRAM} label="Instagram" icon={IgIcon} />
            <Qr data={TELEGRAM} label="Telegram" icon={TgIcon} />
          </div>
        </div>
      </div>
      <div className="login-form-side">
        <form className="login-box" onSubmit={handleSubmit}>
          <div style={{ textAlign: 'center', marginBottom: 24 }}>
            {shop.name && shop.logo && <img className="login-shop-logo" src={shop.logo} alt="" />}
            <div style={{ fontSize: shop.name ? 28 : 22, fontWeight: 800, color: 'var(--accent)', overflowWrap: 'anywhere' }}>{shop.name || 'Posway'}</div>
            <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{shop.name ? 'Posway — do\'kon boshqaruv tizimi' : "Do'kon boshqaruv tizimi"}</div>
          </div>
          {mode !== 'login' && <h3 className="login-title">{mode === 'code' ? '🔐 Yangi qurilma' : '🔑 Parolni tiklash'}</h3>}
          {info && <div className="login-info">{info}</div>}
          {error && <div className="login-error">{error}</div>}

          {(mode === 'login' || mode === 'forgot') && (
            <div className="form-row">
              <label htmlFor="login-name">Login</label>
              <input id="login-name" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Loginingiz" required />
            </div>
          )}
          {mode === 'login' && (
            <>
              <div className="form-row">
                <label htmlFor="login-pass">Parol</label>
                <PasswordInput id="login-pass" show={show} onToggle={() => setShow((v) => !v)} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="Parolingiz" required />
              </div>
              <label className="login-remember"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Loginni eslab qolish</label>
            </>
          )}
          {mode === 'code' && (
            <div className="form-row">
              <label htmlFor="login-2">Telegram botga kelgan kod</label>
              <input id="login-2" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="6 xonali kod" autoFocus required />
            </div>
          )}
          {mode === 'reset' && (
            <>
              <div className="form-row">
                <label htmlFor="login-code">Telegram'ga kelgan kod</label>
                <input id="login-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="6 xonali kod" autoFocus required />
              </div>
              <div className="form-row">
                <label htmlFor="login-new">Yangi parol</label>
                <PasswordInput id="login-new" show={show} onToggle={() => setShow((v) => !v)} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" placeholder="Kamida 6 belgi" required />
              </div>
            </>
          )}
          <button className="btn" style={{ width: '100%' }} disabled={loading}>{loading ? button[1] : button[0]}</button>
          <div className="login-links">
            {mode === 'login' && <button type="button" onClick={() => go('forgot')}>Parolni unutdingizmi?</button>}
            {mode === 'reset' && <button type="button" onClick={() => go('forgot')}>Kod kelmadi — qayta yuborish</button>}
            {mode !== 'login' && <button type="button" onClick={() => go('login')}>‹ Kirishga qaytish</button>}
          </div>
        </form>
      </div>
      <UpdateBar />
    </div>
  );
}
