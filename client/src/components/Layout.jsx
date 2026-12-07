import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext.jsx';

const links = [
  { to: '/', label: '📊 Bosh sahifa', end: true },
  { to: '/sotuv', label: '🛒 Sotuv (kassa)' },
  { to: '/mahsulotlar', label: '📦 Mahsulotlar' },
  { to: '/kassa-harakatlari', label: '💸 Kassa harakati' },
  { to: '/mijozlar', label: '👥 Mijozlar / Qarz' },
  { to: '/taminotchilar', label: "🏭 Ta'minotchilarga qarzim" },
  { to: '/harakatlar-tarixi', label: '🕘 Harakatlar tarixi' },
  { to: '/kassa-yopish', label: '🔒 Kunlik kassa yopish' },
  { to: '/hisobotlar', label: '📈 Hisobotlar' },
  { to: '/xodimlar', label: '🧑‍💼 Xodimlar', adminOnly: true },
  { to: '/sozlamalar', label: '⚙️ Sozlamalar', adminOnly: true },
];

const SIDEBAR_COLLAPSED_KEY = 'gm0064_sidebar_collapsed';

export default function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  // (2026-09-18) Kompyuter/kassa ekranida chap menyuni yig'ib qo'yish
  // imkoniyati — ayniqsa Sotuv (kassa) sahifasida mahsulot ro'yxati va
  // savatga to'liq joy berish uchun. Tanlov saqlanib qoladi (localStorage),
  // shunda har safar sahifa yangilanganda qayta bosish shart bo'lmaydi.
  // Mobil ekrandagi "☰ Menyu" (off-canvas) tugmasidan mustaqil ishlaydi.
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const navigate = useNavigate();
  const sidebarRef = useRef(null);
  const toggleRef = useRef(null);
  const touchStartX = useRef(null);
  // (2026-12-05) To'liq ekran rejimi — sarlavha qatori va Windows
  // vazifalar paneli (taskbar) ham yashiriladi. Brauzer buni faqat
  // foydalanuvchi tugmani bosganda ruxsat beradi. Esc yoki F11 bilan
  // ham chiqish mumkin — holat shu hodisa orqali kuzatiladi.
  const [isFullscreen, setIsFullscreen] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const canFullscreen = typeof document !== 'undefined' && !!document.documentElement.requestFullscreen;
  function toggleFullscreen() {
    setOpen(false);
    try {
      if (document.fullscreenElement) {
        document.exitFullscreen();
      } else {
        document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
      }
    } catch {
      // brauzer qo'llamasa — jim o'tamiz
    }
  }

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0');
    } catch {
      // e'tiborsiz qoldiramiz
    }
  }, [collapsed]);

  // (15) Mobilda sidebar ochiq bo'lganda tashqariga bosilsa yopilishi.
  // Toggle tugmasi alohida tekshiriladi — aks holda tugma bosilganda
  // sidebar bir zumda ochilib, darhol yana yopilib qolardi.
  useEffect(() => {
    function handleOutside(e) {
      if (!open) return;
      if (sidebarRef.current && sidebarRef.current.contains(e.target)) return;
      if (toggleRef.current && toggleRef.current.contains(e.target)) return;
      setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [open]);

  // (15) Sidebar ochiq bo'lganda chapga svayp qilinsa yopilishi.
  function handleTouchStart(e) {
    touchStartX.current = e.touches[0].clientX;
  }
  function handleTouchEnd(e) {
    if (touchStartX.current == null) return;
    const deltaX = e.changedTouches[0].clientX - touchStartX.current;
    if (deltaX < -50) setOpen(false);
    touchStartX.current = null;
  }

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <div className={`app-layout ${collapsed ? 'sidebar-collapsed' : ''}`}>
      {open && <div className="sidebar-overlay" onClick={() => setOpen(false)} />}
      <div
        className={`sidebar ${open ? 'open' : ''}`}
        ref={sidebarRef}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div className="sidebar-brand" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img src="/icon-192.png" alt="" width="36" height="36" style={{ flexShrink: 0 }} />
            <div>
              Posway
              <span>{user?.full_name}</span>
            </div>
          </div>
          <button
            type="button"
            className="sidebar-collapse-btn"
            title="Menyuni yig'ish"
            onClick={() => setCollapsed(true)}
          >
            ⟨⟨
          </button>
        </div>
        {links.map((l) => {
          if (l.adminOnly && user?.role !== 'admin') return null;
          return (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              onClick={() => setOpen(false)}
            >
              {l.label}
            </NavLink>
          );
        })}
        {canFullscreen && (
          <button className="nav-link" style={{ width: '100%', border: 'none', marginTop: 20, background: 'transparent' }} onClick={toggleFullscreen}>
            {isFullscreen ? "↙️ Oynaga qaytish" : "⛶ To'liq ekran"}
          </button>
        )}
        <button className="nav-link" style={{ width: '100%', border: 'none', marginTop: canFullscreen ? 0 : 20, background: 'transparent' }} onClick={handleLogout}>
          🚪 Chiqish
        </button>
      </div>
      <div className="main-content">
        <div className="mobile-toggle" style={{ marginBottom: 16 }} ref={toggleRef}>
          <button className="btn secondary" onClick={() => setOpen(!open)}>☰ Menyu</button>
        </div>
        {collapsed && (
          <button
            type="button"
            className="sidebar-expand-btn"
            title="Menyuni ko'rsatish"
            onClick={() => setCollapsed(false)}
          >
            ☰
          </button>
        )}
        <Outlet />
      </div>
    </div>
  );
}
