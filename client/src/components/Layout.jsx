import { toggleFullscreen } from '../lib/startUp.js';
import { SEES } from '../lib/sees.js';
import React, { useEffect, useRef, useState, useLayoutEffect } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext.jsx';
import { MiniClock, CompactClock } from './Clock.jsx';
import ChangePasswordModal from './ChangePasswordModal.jsx';
import PaymentAlerts from './PaymentAlerts.jsx';
import { ensurePrintDesign } from '../lib/printDesign.js';
import { confirmLeave, hasUnsaved, setAskHandler } from '../lib/unsavedGuard.js';
import PrintStation from './PrintStation.jsx';
import BotOrderAlerts from './BotOrderAlerts.jsx';
import KirimAlerts from './KirimAlerts.jsx';
import OfflineBar from './OfflineBar.jsx';
import UpdateBar from './UpdateBar.jsx';
import { archiveOpen, setArchiveOpen } from '../lib/archiveMode.js';
import { GoodsMoneyAlert, ExchangeAlert } from './GoodsMoneyLink.jsx';
import DebtAlerts from './DebtAlerts.jsx';
import { BatchAlert } from './BatchEnded.jsx';
import KorikBar from './KorikBar.jsx';
import ErrorScreen from './ErrorScreen.jsx';
import RateAlert from './RateAlert.jsx';
import ServerPaymentAlert from './ServerPaymentAlert.jsx';
import { api } from '../api.js';
import { branchId, switchBranch } from '../lib/branch.js';
import { useOnline, isOnline, checkNow } from '../lib/net.js';
import { listQueue } from '../lib/offlineSales.js';
import { canLoginOffline } from '../lib/offlineLogin.js';
import { isMiniApp, MINI_APP_PATHS } from '../lib/telegramApp.js';
import { useShopInfo } from '../lib/shopInfo.js';
import { startXlColumns } from '../lib/xlColumns.js';

// (2026-12-19) Excel'dek ustun kengligi (tortish / 2 marta bosish) — barcha jadvallarda.
if (typeof window !== 'undefined') startXlColumns();

// (2026-12-07) Menyu bo'limlarga ajratildi — ko'zga yoqimli, qorong'i
// chap panel, faol bo'lim yorqin ko'k "tabletka" bilan ajralib turadi.
const sections = [
  {
    title: 'Savdo',
    links: [
      { to: '/', icon: '📊', label: 'Bosh sahifa', end: true },
      { to: '/sotuv', icon: '🛒', label: 'Sotuv (kassa)' },
      // (2026-12-13) Bot-magazin: Telegram bot orqali kelgan buyurtmalar.
      { to: '/bot-buyurtmalar', icon: '🛍', label: 'Bot buyurtmalari', perm: 'sotuv' },
      { to: '/navbatdagi-cheklar', icon: '🖨️', label: 'Navbatdagi cheklar' },
      { to: '/onlayn-magazin', icon: '🌐', label: 'Onlayn magazin', perm: 'mahsulot_tahrir' },
      { to: '/mijozlar', icon: '👥', label: 'Mijozlar / Qarz', perm: SEES.customers },
    ],
  },
  {
    title: 'Ombor',
    links: [
      { to: '/mahsulotlar', icon: '📦', label: 'Mahsulotlar' },
      { to: '/taminotchilar', icon: '🏭', label: "Ta'minotchilar", perm: SEES.suppliers },
      // (2026-12-14) Telefondan Claude/ChatGPT orqali yuborilgan kirimlar.
      { to: '/kutilayotgan-kirimlar', icon: '📥', label: 'Kutilayotgan kirimlar', perm: 'kirim' },
      { to: '/harakatlar-tarixi', icon: '🕘', label: 'Mahsulotlar tarixi' },
      { to: '/inventarizatsiya', icon: '📋', label: 'Inventarizatsiya', perm: ['qoldiq_tuzatish', 'kirim', 'mahsulot_tahrir'] },
      { to: '/oxshash-mahsulotlar', icon: '🔍', label: "O'xshash mahsulotlar" },
    ],
  },
  {
    // (2026-12-21) Faqat filial bittadan ko'p bo'lsa chiqadi.
    title: 'Filiallar',
    multi: true,
    links: [
      { to: '/filiallar', icon: '🏢', label: 'Hamma filial birga', adminOnly: true },
      { to: '/filialga-jonatish', icon: '🚚', label: "Filialga jo'natish", perm: ['kochirish', 'kirim'] },
    ],
  },
  {
    title: 'Moliya',
    links: [
      { to: '/kassa-harakatlari', icon: '💸', label: 'Kassa harakati', perm: SEES.cash },
      // (2026-12-23) Yukka olingan pul va oldindan to'lovlar.
      { to: '/yuk-puli', icon: '💼', label: 'Mahsulot puli', perm: 'kassa_harakat' },
      { to: '/kassa-yopish', icon: '🔒', label: 'Kunlik kassa yopish', perm: 'kassa_yopish' },
      { to: '/hisobotlar', icon: '📈', label: 'Hisobotlar', perm: ['hisobot', 'qaytarish'] },
      // (2026-12-12) Faqat do'kon egasi, alohida PIN bilan.
      { to: '/mijozlar-foydasi', icon: '💎', label: 'Mijozlar foydasi', adminOnly: true },
    ],
  },
  {
    // (2026-12-08) Sozlamalar hammaga ochiq: xodim u yerda faqat o'z
    // parolini o'zgartiradi, qolgan bo'limlar faqat do'kon egasiga.
    // (2026-12-15) Xodimlar ham endi Sozlamalar ichida.
    title: 'Boshqaruv',
    links: [
      // (2026-12-25) Faqat Posway egasining serverida (POSWAY_VENDOR=1).
      { to: '/markaz', icon: '🖥️', label: 'Boshqaruv markazi', adminOnly: true, vendor: true },
      { to: '/bildirishnomalar', icon: '🔔', label: 'Bildirishnomalar', adminOnly: true },
      { to: '/sozlamalar', icon: '⚙️', label: 'Sozlamalar' },
    ],
  },
];

const ROLE_LABELS = { admin: "Do'kon egasi", kassir: 'Kassir', omborchi: 'Omborchi' };

// (2026-12-15) Internetsiz ham (qurilmadagi nusxadan) ochiladigan sahifalar.
const OFFLINE_PAGES = ['/sotuv', '/mahsulotlar', '/mijozlar'];

const SIDEBAR_COLLAPSED_KEY = 'gm0064_sidebar_collapsed';

// (2026-12-08) Telefonda oynadagi jadvallar kartochka ko'rinishida chiqadi —
// har bir katakka ustun nomi (data-label) avtomatik qo'yiladi.
function labelModalTables() {
  document.querySelectorAll('.modal table').forEach((table) => {
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    if (heads.length === 0) return;
    table.querySelectorAll('tbody tr').forEach((tr) => {
      [...tr.children].forEach((td, i) => {
        const label = heads[i] || '';
        if (label && td.getAttribute('data-label') !== label) td.setAttribute('data-label', label);
      });
    });
  });
}

export default function Layout() {
  const { user, logout, can } = useAuth();
  const shop = useShopInfo();
  const shopTitle = [shop.name, user?.multi_branch && user?.filial?.name].filter(Boolean).join(' · ');
  useEffect(() => {
    let t = null;
    const obs = new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(labelModalTables, 50);
    });
    obs.observe(document.body, { childList: true, subtree: true });
    return () => { obs.disconnect(); clearTimeout(t); };
  }, []);
  const [open, setOpen] = useState(false);
  // (2026-12-13) Bot buyurtmalari: kutayotganlar soni (menyuda qizil raqam).
  const [botOrderCount, setBotOrderCount] = useState(0);
  const [printCount, setPrintCount] = useState(0);
  const [pendingKirimCount, setPendingKirimCount] = useState(0);
  const [eslatmaCount, setEslatmaCount] = useState(0); // bajarilmagan eslatmalar
  const watchEslatma = user?.role === 'admin' && !user?.must_change_password;
  useEffect(() => {
    if (!watchEslatma) return undefined;
    const check = () => { if (isOnline()) api.eslatmalar().then((r) => setEslatmaCount(r.length)).catch(() => {}); };
    check();
    const t = setInterval(check, 60000);
    window.addEventListener('posway:eslatma', check);
    return () => { clearInterval(t); window.removeEventListener('posway:eslatma', check); };
  }, [watchEslatma]);
  // (2026-12-21) Qabul qilinishi kutilayotgan jo'natmalar (menyuda qizil raqam).
  const [transferInfo, setTransferInfo] = useState({ count: 0 });
  const transferCount = transferInfo.count;
  const watchTransfers = !!user?.multi_branch && !user?.must_change_password && (can('kochirish') || can('kirim'));
  useEffect(() => {
    if (!watchTransfers) return undefined;
    const check = () => { if (isOnline()) api.branchTransfersWaiting().then((r) => setTransferInfo(r)).catch(() => {}); };
    check();
    const t = setInterval(check, 60000);
    window.addEventListener('posway:branch-transfers', check);
    return () => { clearInterval(t); window.removeEventListener('posway:branch-transfers', check); };
  }, [watchTransfers]);
  async function chooseBranch(id) {
    if (Number(id) === branchId() || !(await confirmLeave())) return;
    switchBranch(id);
  }
  const [pwOpen, setPwOpen] = useState(false);
  // (2026-09-18) Kompyuter/kassa ekranida chap menyuni yig'ib qo'yish
  // imkoniyati — ayniqsa Sotuv (kassa) sahifasida mahsulot ro'yxati va
  // savatga to'liq joy berish uchun. Tanlov saqlanib qoladi (localStorage),
  // shunda har safar sahifa yangilanganda qayta bosish shart bo'lmaydi.
  // Mobil ekrandagi "☰ Menyu" (off-canvas) tugmasidan mustaqil ishlaydi.
  const readCollapsedPref = () => {
    // (2026-12-20) Planshet / yotqizilgan telefon (tor yoki past ekran) —
    // menyu har doim ixcham (faqat belgilar) bilan ochiladi; joy ro'yxatga.
    try {
      if (window.matchMedia('(min-width: 769px) and (max-width: 1280px), (min-width: 769px) and (max-height: 620px)').matches) return true;
    } catch { /* eski brauzer */ }
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  };
  const navigate = useNavigate();
  const location = useLocation();
  const onKassa = location.pathname === '/sotuv';
  // (2026-12-21) Kassaga kirganda (F2, «Kassa» tugmasi yoki menyudan) chap menyu
  // o'zi yig'iladi — kassa to'liq ochiladi. Kassadan chiqqanda boshqa
  // bo'limlardagi oxirgi tanlov qaytadi. Kassadagi holat eslab qolinmaydi.
  const [collapsed, setCollapsed] = useState(() => onKassa || readCollapsedPref());
  const wasKassa = useRef(onKassa);
  useLayoutEffect(() => {
    if (wasKassa.current === onKassa) return;
    wasKassa.current = onKassa;
    setCollapsed(onKassa || readCollapsedPref());
  }, [onKassa]); // eslint-disable-line react-hooks/exhaustive-deps
  function chooseCollapsed(v) {
    setCollapsed(v);
    if (onKassa) return;
    try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, v ? '1' : '0'); } catch { /* e'tiborsiz */ }
  }
  // Qotib turadigan tepa qismning pastki chegarasi — jadval ustun nomlari
  // (Mahsulot, Qoldiq, Narx...) hamma sahifada aynan shuning tagida to'xtaydi.
  useEffect(() => {
    const main = document.querySelector('.main-content');
    if (!main) return undefined;
    let raf = 0;
    const measure = () => {
      raf = 0;
      let h = 0;
      for (const el of main.querySelectorAll(':scope > .mobile-toggle, .topbar')) {
        if (el.closest('.modal')) continue;
        const cs = getComputedStyle(el);
        if (cs.position !== 'sticky' || cs.display === 'none') continue;
        h = Math.max(h, (parseFloat(cs.top) || 0) + el.offsetHeight);
      }
      const v = `${Math.max(0, Math.round(h) - 1)}px`;
      const root = document.documentElement.style;
      if (root.getPropertyValue('--stick-top') !== v) root.setProperty('--stick-top', v);
    };
    const plan = () => { if (!raf) raf = requestAnimationFrame(measure); };
    plan();
    const mo = new MutationObserver(plan);
    mo.observe(main, { childList: true, subtree: true });
    const ro = new ResizeObserver(plan);
    ro.observe(main);
    return () => { cancelAnimationFrame(raf); mo.disconnect(); ro.disconnect(); };
  }, [location.pathname, collapsed]);
  // (2026-12-20) Telefonda menyu yonida ko'rsatiladigan bo'lim nomi — sahifa
  // sarlavhasidan (h2) o'qiladi.
  const [mobileTitle, setMobileTitle] = useState('');
  useEffect(() => {
    const read = () => {
      const h = document.querySelector('.main-content .topbar > h2, .main-content .topbar h2, .main-content > div h2');
      setMobileTitle(h ? h.textContent.trim() : '');
    };
    read();
    const main = document.querySelector('.main-content');
    if (!main) return undefined;
    const mo = new MutationObserver(read);
    mo.observe(main, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [location.pathname]);
  const online = useOnline();
  // (2026-12-09) Istalgan sahifadan BITTA bosish bilan kassaga qaytish:
  // pastki o'ng burchakdagi "🛒 Kassa" tugmasi yoki klaviaturada F2.
  // Kassada turganda F2 — kursorni skaner/qidiruv maydoniga qaytaradi.
  // (2026-12-09) Saqlanmagan sozlamalar bo'lsa — chiqishdan oldin so'raymiz.
  const [askLeave, setAskLeave] = useState(null); // resolve funksiyasi
  useEffect(() => {
    setAskHandler(() => new Promise((resolve) => setAskLeave(() => resolve)));
    const onUnload = (e) => {
      if (hasUnsaved()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => { setAskHandler(null); window.removeEventListener('beforeunload', onUnload); };
  }, []);
  function answerLeave(a) {
    const r = askLeave;
    setAskLeave(null);
    if (r) r(a);
  }

  async function goKassa() {
    if (!(await confirmLeave())) return;
    setCollapsed(true);
    if (location.pathname !== '/sotuv') navigate('/sotuv');
    // (2026-12-09) Kassa doim ENG TEPADAN ochiladi (qidiruv, savat ko'rinib
    // turadi) — avval oldingi sahifaning pastki holati qolib ketardi.
    const toTop = () => {
      window.scrollTo(0, 0);
      document.scrollingElement?.scrollTo?.(0, 0);
      document.querySelector('.main-content')?.scrollTo?.(0, 0);
    };
    toTop();
    setTimeout(() => { toTop(); window.dispatchEvent(new Event('posway:focus-scan')); }, 60);
    setTimeout(toTop, 250);
  }
  // (2026-12-09) Chek/etiketka dizaynini oldindan yuklab qo'yamiz — birinchi
  // chop etish kutib qolmasligi uchun.
  useEffect(() => { ensurePrintDesign(); }, []);
  const goKassaRef = useRef(goKassa);
  goKassaRef.current = goKassa;
  // F4 — menyuni yig'ish / ochish (hamma bo'limda, kompyuterda).
  const toggleMenuRef = useRef(null);
  toggleMenuRef.current = () => chooseCollapsed(!collapsed);
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'F2' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        goKassaRef.current();
      }
      if (e.key === 'F4' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        if (!e.repeat) toggleMenuRef.current();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // (2026-12-16) Ish vaqti: odam Posway'ga tekkanda (bosdi, yozdi, skanerladi)
  // serverga belgi boradi — ko'pi bilan 5 daqiqada bir. Ekran o'zi yoniq
  // tursa hech narsa yuborilmaydi.
  useEffect(() => {
    if (!user?.id || user?.must_change_password) return undefined;
    let last = 0;
    const touch = () => {
      if (Date.now() - last < 5 * 60 * 1000 || !isOnline()) return;
      last = Date.now();
      api.staffPing().catch(() => { last = 0; });
    };
    if (document.visibilityState === 'visible') touch();
    window.addEventListener('pointerdown', touch, true);
    window.addEventListener('keydown', touch, true);
    return () => {
      window.removeEventListener('pointerdown', touch, true);
      window.removeEventListener('keydown', touch, true);
    };
  }, [user?.id, user?.must_change_password]);

  // (2026-12-17) Yig'ilgan menyu — ingichka chiziqda faqat logotiplar. Bo'lim
  // logotipi bosilsa — o'sha bo'limga KIRADI, menyu yig'ilgancha qoladi. Menyu
  // ☰, Posway logotipi yoki bo'sh joy bosilganda ochiladi. Telefonda ishlamaydi.
  function railClick(e) {
    if (!collapsed || !window.matchMedia('(min-width: 769px)').matches) return;
    if (e.target.closest?.('.nav-link')) return;
    e.preventDefault();
    e.stopPropagation();
    chooseCollapsed(false);
  }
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

  async function handleLogout() {
    if (!(await confirmLeave())) return;
    await checkNow(); // internet hozirgina uzilgan bo'lsa ham ogohlantirish chiqsin
    const waiting = listQueue().length;
    if (!isOnline() && !window.confirm(canLoginOffline(user?.username)
      ? "Internet yo'q. Chiqsangiz, shu qurilmada o'z parolingiz bilan qayta kira olasiz.\n\nChiqasizmi?"
      : "Internet yo'q. Chiqsangiz, internet kelguncha Posway'ga qayta KIRA OLMAYSIZ va sotuv to'xtaydi.\n\nBaribir chiqasizmi?")) return;
    if (isOnline() && waiting > 0 && !window.confirm(`${waiting} ta internetsiz chek hali yuborilmagan. Ular shu qurilmada saqlanib turadi va keyingi kirishda yuboriladi.\n\nBaribir chiqasizmi?`)) return;
    // Ketgan vaqti yozilsin (Xodimlar → Ish vaqti). Kutib turilmaydi.
    if (isOnline()) api.staffPing(true).catch(() => {});
    logout();
    navigate('/login');
  }
  // Kassadagi katta «Chiqish» tugmasi va F12.
  const logoutRef = useRef(null);
  logoutRef.current = handleLogout;
  useEffect(() => {
    const out = () => logoutRef.current();
    window.addEventListener('posway:logout', out);
    return () => window.removeEventListener('posway:logout', out);
  }, []);

  return (
    <div className={`app-layout ${collapsed ? 'sidebar-collapsed' : ''}`}>
      {open && <div className="sidebar-overlay" onClick={() => setOpen(false)} />}
      <div
        className={`sidebar ${open ? 'open' : ''}`}
        ref={sidebarRef}
        onClickCapture={railClick}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <button type="button" className="sidebar-rail-open" title="Menyuni ochish (F4)" aria-label="Menyuni ochish">☰</button>
        <div className="sidebar-brand">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img src={(shop.name && shop.logo) || '/icon-192.png'} alt="" width="42" height="42" className="sidebar-logo" />
            <div className="sidebar-shop">
              {shop.name || 'Posway'}
              {shop.name ? <span className="powered-by"><img src="/icon-192.png" alt="" /> Posway</span> : <span>Do'kon boshqaruvi</span>}
            </div>
          </div>
        </div>
        {user?.multi_branch && user?.filial && (
          <div className="sidebar-branch">
            {user.filiallar?.length > 1 ? (
              <select aria-label="Filial" value={user.filial.id} onChange={(e) => chooseBranch(e.target.value)}>
                {user.filiallar.map((b) => <option key={b.id} value={b.id}>🏢 {b.name}</option>)}
              </select>
            ) : <div className="sidebar-branch-name">🏢 {user.filial.name}</div>}
          </div>
        )}
        <MiniClock />
        <button type="button" className="sidebar-collapse-btn" title="Menyuni yig'ish (F4)" onClick={() => chooseCollapsed(true)}>
          « Yig'ish <span className="key-hint">F4</span>
        </button>
        <nav className="sidebar-nav">
          {sections.map((sec) => {
            if (sec.adminOnly && user?.role !== 'admin') return null;
            if (sec.multi && (!user?.multi_branch || !sec.links.some((l) => (l.adminOnly ? user?.role === 'admin' : [].concat(l.perm).some((k) => can(k)))))) return null;
            if (!sec.links.some((l) => (l.adminOnly ? user?.role === 'admin' : !l.perm || [].concat(l.perm).some((k) => can(k))))) return null; // ichi bo'sh sarlavha chiqmasin
            // (2026-12-10) Telegram Mini App — faqat telefon uchun bo'limlar.
            if (isMiniApp() && !sec.links.some((l) => MINI_APP_PATHS.includes(l.to))) return null;
            return (
              <div key={sec.title} className="nav-section">
                <div className="nav-section-title">{sec.title}</div>
                {sec.links.map((l) => {
                  if (l.adminOnly && user?.role !== 'admin') return null;
                  if (l.vendor && !user?.vendor) return null;
                  if (l.perm && ![].concat(l.perm).some((k) => can(k))) return null;
                  if (isMiniApp() && !MINI_APP_PATHS.includes(l.to)) return null;
                  return (
                    <NavLink
                      key={l.to}
                      to={l.to}
                      end={l.end}
                      title={collapsed ? l.label : undefined}
                      className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                      onClick={async (e) => {
                        setOpen(false);
                        if (l.to === '/sotuv' && onKassa) setCollapsed(true);
                        if (!hasUnsaved()) return;
                        e.preventDefault();
                        if (await confirmLeave()) navigate(l.to);
                      }}
                    >
                      <span className="nav-icon">{l.icon}</span>
                      <span>{l.label}</span>
                      {l.to === '/bot-buyurtmalar' && botOrderCount > 0 && <span className="nav-badge">{botOrderCount}</span>}
                      {l.to === '/filialga-jonatish' && transferCount > 0 && <span className="nav-badge">{transferCount}</span>}
                      {l.to === '/navbatdagi-cheklar' && printCount > 0 && <span className="nav-badge">{printCount}</span>}
                      {l.to === '/bildirishnomalar' && eslatmaCount > 0 && <span className="nav-badge">{eslatmaCount}</span>}
                      {l.to === '/kutilayotgan-kirimlar' && pendingKirimCount > 0 && <span className="nav-badge">{pendingKirimCount}</span>}
                    </NavLink>
                  );
                })}
              </div>
            );
          })}
          {canFullscreen && (
            <button type="button" className="nav-link nav-link--button" title={collapsed ? (isFullscreen ? 'Oynaga qaytish' : "To'liq ekran") : undefined} onClick={() => { setOpen(false); toggleFullscreen()?.catch?.(() => {}); }}>
              <span className="nav-icon">{isFullscreen ? '↙️' : '⛶'}</span>
              <span>{isFullscreen ? 'Oynaga qaytish' : "To'liq ekran"}</span>
            </button>
          )}
        </nav>
        <div className="sidebar-user">
          <div className="sidebar-avatar">{String(user?.full_name || '?').trim().charAt(0).toUpperCase()}</div>
          <div className="sidebar-user-info">
            <div className="sidebar-user-name">{user?.full_name}</div>
            <div className="sidebar-user-role">{ROLE_LABELS[user?.role] || user?.role}</div>
          </div>
          <button type="button" className="sidebar-logout" title="Chiqish" onClick={handleLogout}>🚪</button>
        </div>
      </div>
      <div className="main-content">
        {archiveOpen() && <div className="arxiv-bar" role="status"><span>📚 Arxiv ochiq: o'tgan yillar yozuvlari ham ko'rinyapti</span><button type="button" className="btn" onClick={() => setArchiveOpen(false)}>Yopish</button></div>}
        <div className="mobile-toggle" style={{ marginBottom: 16 }} ref={toggleRef}>
          <button className="btn secondary" onClick={() => setOpen(!open)}>☰ Menyu</button>
          {/* (2026-12-20) Telefonda: bo'lim nomi menyu yonida kichik — sahifaning katta sarlavhasi yashiriladi. */}
          <span className="mobile-page-title">{onKassa ? <><span className="mpt-kassa">Sotuv (kassa){shopTitle ? ' · ' : ''}</span>{shopTitle || <span className="mpt-kassa-only">Kassa</span>}</> : mobileTitle}</span>
          {/* (2026-12-20) Kichik ekranli kompyuterda (noutbuk) — soat shu qatorda, ixcham. */}
          {onKassa && <span className="kassa-bar-clock"><CompactClock /></span>}
        </div>
        {user?.is_default_password && !user?.must_change_password && (
          <div className="card" style={{ background: 'rgba(239,68,68,0.12)', color: 'var(--red)', fontWeight: 700, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            ⚠️ Siz hali boshlang'ich parol (admin123) bilan kiryapsiz — buni hamma biladi. Iltimos, parolni o'zgartiring.
            <button type="button" className="btn" onClick={() => setPwOpen(true)}>🔑 Parolni o'zgartirish</button>
          </div>
        )}
        {/* Vaqtinchalik parol bilan kirilgan — yangi parol qo'yilmaguncha
            sahifalar ochilmaydi (server ham boshqa so'rovlarni bajarmaydi). */}
        {/* (2026-12-08) Mijoz botda dastavka to'lovini tanlagan — to'lov belgilanguncha turadi. */}
        {!user?.must_change_password && <KorikBar />}
        {!user?.must_change_password && can('sotuv') && <PaymentAlerts />}
        {/* (2026-12-16) Server to'lovi yoki karta muddati yaqin — faqat egasiga. */}
        {!user?.must_change_password && can('qarz_tolov') && <DebtAlerts />}
        {!user?.must_change_password && can('kassa_harakat') && <GoodsMoneyAlert />}
        {!user?.must_change_password && can('kirim') && <ExchangeAlert />}
        {!user?.must_change_password && can('mahsulot_tahrir') && <BatchAlert />}
        {!user?.must_change_password && can('mahsulot_tahrir') && <RateAlert />}
        {!user?.must_change_password && user?.role === 'admin' && !user.master && <ServerPaymentAlert />}
        {!online && !user?.must_change_password && !OFFLINE_PAGES.includes(location.pathname) && (
          <div className="card offline-page-note">
            🔴 Internet yo'q — bu sahifa internet kelganda ishlaydi.
            {can('sotuv') && <button type="button" className="btn" style={{ marginLeft: 12 }} onClick={goKassa}>🛒 Kassaga o'tish</button>}
          </div>
        )}
        {/* Kassada va shu bo'limning o'zida chiqmaydi — joy olmasin. */}
        {watchTransfers && transferCount > 0 && !['/sotuv', '/filialga-jonatish'].includes(location.pathname) && (
          <Link to="/filialga-jonatish" className="transfer-notice">
            {transferInfo.shortage > 0 && <span>⚠️ Filialga jo'natilgan mahsulot kam keldi ({transferInfo.shortage})</span>}
            {transferInfo.incoming > 0 && <span>📦 Sizga mahsulot kelyapti ({transferInfo.incoming})</span>}
            <b>Ko'rish ›</b>
          </Link>
        )}
        {user?.must_change_password ? null : <ErrorScreen page={location.pathname}><Outlet /></ErrorScreen>}
      </div>
      {!user?.must_change_password && can('sotuv') && !onKassa && (
        <button type="button" className="kassa-fab" onClick={goKassa} title="Kassaga qaytish (F2)">
          🛒 Kassa <span className="kassa-fab-key">F2</span>
        </button>
      )}
      {/* (2026-12-10) Kassa kompyuteri: telefondan kelgan chek/etiketkalarni chiqaradi. */}
      {!user?.must_change_password && <PrintStation onCount={setPrintCount} />}
      {/* (2026-12-13) Botdan buyurtma kelsa — xabar + ovoz, qaysi sahifada bo'lmasin. */}
      {!user?.must_change_password && can('sotuv') && <BotOrderAlerts enabled onCount={setBotOrderCount} />}
      {/* (2026-12-14) Telefondan (AI orqali) kirim kelsa — xabar + ovoz. */}
      {!user?.must_change_password && can('kirim') && <KirimAlerts enabled onCount={setPendingKirimCount} />}
      {/* (2026-12-15) Offline rejim: internet holati va yuborilmagan cheklar. */}
      {!user?.must_change_password && can('sotuv') && <OfflineBar />}
      <UpdateBar />
      {askLeave && (
        <div className="modal-overlay" style={{ zIndex: 200 }}>
          <div className="modal" style={{ maxWidth: 440 }}>
            <h3 style={{ marginTop: 0 }}>💾 Saqlanmagan o'zgarishlar bor</h3>
            <div style={{ marginBottom: 16, fontWeight: 600 }}>Sozlamalar saqlansinmi?</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button type="button" className="btn" onClick={() => answerLeave('save')}>✅ Ha, saqlash</button>
              <button type="button" className="btn danger" onClick={() => answerLeave('discard')}>❌ Yo'q, saqlamasdan chiqish</button>
              <button type="button" className="btn secondary" onClick={() => answerLeave('stay')}>↩ Qolish (davom etish)</button>
            </div>
          </div>
        </div>
      )}
      {user?.must_change_password && <ChangePasswordModal forced onClose={() => {}} />}
      {pwOpen && !user?.must_change_password && <ChangePasswordModal onClose={() => setPwOpen(false)} />}
    </div>
  );
}
