import { SEES } from './lib/sees.js';
import { setStartAtKassa, startAtKassa } from './lib/startUp.js';
import React, { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { api } from './api.js';
import { isMiniApp, initMiniApp, getInitData } from './lib/telegramApp.js';
import { AuthProvider, useAuth } from './AuthContext.jsx';
import { useOnline } from './lib/net.js';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import DashboardDetail from './pages/DashboardDetail.jsx';
import Products from './pages/Products.jsx';
import Pos from './pages/Pos.jsx';
import CashMovements from './pages/CashMovements.jsx';
import Customers from './pages/Customers.jsx';
import SupplierDebts from './pages/SupplierDebts.jsx';
import StockCount from './pages/StockCount.jsx';
import SimilarProducts from './pages/SimilarProducts.jsx';
import StockMovements from './pages/StockMovements.jsx';
import CashClose from './pages/CashClose.jsx';
import GoodsMoney from './pages/GoodsMoney.jsx';
import Reports from './pages/Reports.jsx';
import Settings from './pages/Settings.jsx';
import CustomerProfit from './pages/CustomerProfit.jsx';
import BotOrders from './pages/BotOrders.jsx';
import PendingKirims from './pages/PendingKirims.jsx';
import BranchTotals from './pages/BranchTotals.jsx';
import Notices from './pages/Notices.jsx';
import PrintQueue from './pages/PrintQueue.jsx';
import Markaz from './pages/Markaz.jsx';
import Korik from './pages/Korik.jsx';
import WebShop from './pages/WebShop.jsx';
import BranchTransfers from './pages/BranchTransfers.jsx';

// (2026-12-15) Posway internetsiz ochilsa — to'g'ri kassadan boshlanadi
// (Bosh sahifadagi raqamlar serversiz chiqmaydi).
const OPENED_AT = Date.now();
function ToKassa() {
  useEffect(() => { setStartAtKassa(false); }, []);
  return <Navigate to="/sotuv" replace />;
}
function Home() {
  const online = useOnline();
  const { can } = useAuth();
  if (isMiniApp() || (!online && can('sotuv') && Date.now() - OPENED_AT < 15000)) return <Navigate to="/sotuv" replace />;
  // (2026-12-29) Posway ochilganda yoki kirilganda — kassa. Bosh sahifa menyudan ochiladi.
  if (startAtKassa() && can('sotuv')) return <ToKassa />;
  return <Dashboard />;
}

function ProtectedRoute({ children }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function PermRoute({ perm, children }) {
  const { can } = useAuth();
  if (![].concat(perm).some((k) => can(k))) return <Navigate to="/" replace />;
  return children;
}

function AdminRoute({ children }) {
  const { user } = useAuth();
  if (!user || user.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}

// (2026-12-10) Telegram Mini App: Telegram imzosi bilan parolsiz kirish.
function TelegramGate({ children }) {
  const mini = isMiniApp();
  const { user, saveSession } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [state, setState] = useState(mini ? 'loading' : 'ok');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!mini) return;
    let alive = true;
    (async () => {
      await initMiniApp();
      const init = getInitData();
      if (!init) {
        if (alive) setState(user ? 'ok' : 'nolink');
        return;
      }
      try {
        const r = await api.telegramLogin(init);
        if (!alive) return;
        saveSession(r.token, r.user);
        setState('ok');
        // (2026-12-14) Botdagi «📱 Posway'da ochish» tugmasi — kerakli sahifaga (?goto=/...).
        const goto = new URLSearchParams(location.search).get('goto');
        if (goto && goto.startsWith('/') && !goto.startsWith('//')) navigate(goto, { replace: true });
        else if (location.pathname === '/' || location.pathname === '/login') navigate('/sotuv', { replace: true });
      } catch (e) {
        if (!alive) return;
        setError(e.message || '');
        setState(user ? 'ok' : 'nolink');
      }
    })();
    return () => { alive = false; };
  }, []);

  if (state === 'loading') {
    return <div style={{ padding: 40, textAlign: 'center', fontSize: 20, fontWeight: 800 }}>📱 Posway ochilmoqda...</div>;
  }
  if (state === 'nolink') {
    return (
      <div style={{ padding: 24, maxWidth: 480, margin: '0 auto', fontSize: 18 }}>
        <h2>📱 Telegram hali ulanmagan</h2>
        {error && <div style={{ color: 'var(--red)', fontWeight: 700, marginBottom: 10 }}>{error}</div>}
        <ol style={{ lineHeight: 1.6 }}>
          <li>Kompyuterda Posway'ga kiring.</li>
          <li><b>Sozlamalar → Parolim → 📱 Telegram'ga ulash</b> ni bosing.</li>
          <li>Chiqqan havolani shu telefonda oching (yoki kodni botga yuboring).</li>
          <li>Keyin botdagi «📱 Posway» tugmasini qayta bosing.</li>
        </ol>
        <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 12 }} onClick={() => setState('ok')}>Login-parol bilan kirish</button>
      </div>
    );
  }
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <TelegramGate>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/korik" element={<Korik />} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Home />} />
          <Route path="bosh/:kind" element={<DashboardDetail />} />
          <Route path="sotuv" element={<Pos />} />
          <Route path="bot-buyurtmalar" element={<PermRoute perm="sotuv"><BotOrders /></PermRoute>} />
          <Route path="onlayn-magazin" element={<PermRoute perm="mahsulot_tahrir"><WebShop /></PermRoute>} />
          <Route path="navbatdagi-cheklar" element={<PrintQueue />} />
          <Route path="mahsulotlar" element={<Products />} />
          <Route path="kassa-harakatlari" element={<PermRoute perm={SEES.cash}><CashMovements /></PermRoute>} />
          <Route path="mijozlar" element={<PermRoute perm={SEES.customers}><Customers /></PermRoute>} />
          <Route path="taminotchilar" element={<PermRoute perm={SEES.suppliers}><SupplierDebts /></PermRoute>} />
          <Route path="kutilayotgan-kirimlar" element={<PermRoute perm="kirim"><PendingKirims /></PermRoute>} />
          <Route path="markaz" element={<AdminRoute><Markaz /></AdminRoute>} />
          <Route path="filiallar" element={<AdminRoute><BranchTotals /></AdminRoute>} />
          <Route path="filialga-jonatish" element={<PermRoute perm={['kochirish', 'kirim']}><BranchTransfers /></PermRoute>} />
          <Route path="harakatlar-tarixi" element={<StockMovements />} />
          <Route path="inventarizatsiya" element={<PermRoute perm={['qoldiq_tuzatish', 'kirim', 'mahsulot_tahrir']}><StockCount /></PermRoute>} />
          <Route path="oxshash-mahsulotlar" element={<SimilarProducts />} />
          <Route path="yuk-puli" element={<PermRoute perm="kassa_harakat"><GoodsMoney /></PermRoute>} />
          <Route path="kassa-yopish" element={<PermRoute perm="kassa_yopish"><CashClose /></PermRoute>} />
          <Route path="hisobotlar" element={<PermRoute perm={['hisobot', 'qaytarish']}><Reports /></PermRoute>} />
          <Route path="sozlamalar" element={<Settings />} />
          <Route path="bildirishnomalar" element={<AdminRoute><Notices /></AdminRoute>} />
          <Route path="mijozlar-foydasi" element={<AdminRoute><CustomerProfit /></AdminRoute>} />
          {/* (2026-12-15) Xodimlar Sozlamalar ichiga ko'chdi — eski havola ham ishlaydi. */}
          <Route path="xodimlar" element={<Navigate to="/sozlamalar?bolim=users" replace />} />
        </Route>
      </Routes>
      </TelegramGate>
    </AuthProvider>
  );
}
