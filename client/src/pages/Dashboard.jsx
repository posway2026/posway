import WalletLogo from '../components/WalletLogo.jsx';
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { BigClock } from '../components/Clock.jsx';
import { som } from '../lib/som.js';

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

function greeting(d = new Date()) {
  const h = d.getHours();
  if (h < 5) return 'Xayrli tun';
  if (h < 11) return 'Xayrli tong';
  if (h < 18) return 'Xayrli kun';
  return 'Xayrli kech';
}


export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [lowStock, setLowStock] = useState([]);
  const [error, setError] = useState('');
  // (2026-12-16) Raqamlar har safar YASHIRIN ochiladi: Posway ochilganda ham,
  // boshqa bo'limdan qaytganda ham. «Ko'rsatish» bosilgandagina ko'rinadi.
  const [shown, setShown] = useState(false);
  const hide = (v) => (shown ? v : '••••••');

  // (2026-10-01) Ilgari bu yerdagi xato jimgina yutib yuborilardi
  // (`.catch(() => {})`), shuning uchun biror muammo bo'lsa (internet
  // uzilishi, server vaqtincha javob bermasligi va h.k.) sahifa
  // "Yuklanmoqda..." holatida abadiy osilib qolardi. Token muddati tugashi
  // holati endi api.js'da markazlashtirilgan (avtomatik login sahifasiga
  // qaytaradi) — bu yerda esa QOLGAN xatolar uchun aniq xabar + "Qayta
  // urinish" tugmasi ko'rsatiladi.
  function loadDashboard() {
    setError('');
    api.dashboard().then(setData).catch((err) => setError(err.message || "Ma'lumotlarni yuklab bo'lmadi"));
    api.lowStock().then(setLowStock).catch(() => {});
  }

  useEffect(() => {
    loadDashboard();
    const onFocus = () => loadDashboard();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  if (error) {
    return (
      <div style={{ padding: 24 }}>
        <div style={{ background: 'rgba(239,68,68,0.15)', color: 'var(--red)', padding: 14, borderRadius: 10, marginBottom: 14, fontWeight: 600 }}>
          ⚠️ {error}
        </div>
        <button className="btn" onClick={loadDashboard}>Qayta urinish</button>
      </div>
    );
  }

  if (!data) return <div>Yuklanmoqda...</div>;

  // Bosh sahifadagi har bir karta bosiladi: ichiga kirsa shu raqam
  // nimadan tashkil topgani ko'rinadi.
  const Card = ({ to, label, value, color, sub, icon, tint, open }) => (
    <Link to={`/bosh/${to}`} className="stat-card stat-card--link">
      {icon && <div className={`stat-icon ${tint || 'blue'}`}>{icon}</div>}
      <div className="label">{label}</div>
      <div className="value" style={color && (shown || open) ? { color } : undefined}>{open ? value : hide(value)}</div>
      {sub && <div className="sub">{shown ? sub : '•••'}</div>}
      <div className="more">Batafsil →</div>
    </Link>
  );

  return (
    <div>
      <div className="dash-hero">
        <div className="dash-hero-text">
          <div className="pill">Real vaqtdagi hisobot</div>
          <h2>{greeting()}, {user?.full_name || "do'kon egasi"}!</h2>
        </div>
        <div className="dash-hero-right">
          <button type="button" className={`eye-btn${shown ? ' is-on' : ''}`} aria-pressed={shown} onClick={() => setShown(!shown)}>
            <span>{shown ? '🙈' : '👁️'}</span> {shown ? 'Yashirish' : "Ko'rsatish"}
          </button>
          <BigClock />
        </div>
      </div>

      {data.todaySales && <div className="dash-section-title">💵 Kassa va bugungi savdo</div>}
      <div className="stat-grid stat-grid--big">
        {data.cashOnHand !== undefined && <Card to="naqd" icon={<WalletLogo id="naqd" size={44} icon="💰" />} tint="green" label="Kassada naqd" value={money(data.cashOnHand)} color={data.cashOnHand >= 0 ? 'var(--green)' : 'var(--red)'} />}
        {data.cardOnHand !== undefined && <Card to="karta" icon={<WalletLogo id="karta" size={44} />} tint="blue" label="Kassada karta" value={money(data.cardOnHand)} color={data.cardOnHand >= 0 ? 'var(--green)' : 'var(--red)'} />}
        {(data.wallets || []).map((w) => <Card key={w.key} to={`hisob-${w.key}`} icon={<WalletLogo id={w.key} size={44} />} tint="blue" label={w.name} value={money(w.amount)} color={w.amount >= 0 ? 'var(--green)' : 'var(--red)'} />)}
        {data.todaySales && <Card to="bugun" icon="🧾" tint="violet" label="Bugungi savdo" value={money(data.todaySales.total)} sub={`${data.todaySales.count} ta chek`} />}
      </div>

      <div className="dash-section-title">📈 Tahlil</div>
      <div className="stat-grid stat-grid--big">
        {data.todayBreakdown && <>
        <Card to="bugun" icon={<WalletLogo id="naqd" size={44} />} tint="green" label="Bugungi naqd" value={money(data.todayBreakdown?.naqd)} color="var(--green)" />
        <Card to="bugun" icon={<WalletLogo id="karta" size={44} />} tint="green" label="Bugungi karta" value={money(data.todayBreakdown?.karta)} color="var(--green)" />
        {(data.todayBreakdown.qr || []).filter((w) => w.amount > 0).map((w) => <Card key={w.key} to={'bugun'} icon={<WalletLogo id={w.key} size={44} />} tint="green" label={`Bugun ${w.name}`} value={money(w.amount)} color={'var(--green)'} />)}
        <Card to="qarz" icon="📒" tint="red" label="Bugun qarzga" value={money(data.todayBreakdown?.qarz)} color="var(--red)" />
        </>}
        {data.monthSales && <Card to="oy" icon="📅" tint="blue" label="Shu oylik savdo" value={money(data.monthSales.total)} sub={`${data.monthSales.count} ta chek`} />}
        {data.totalDebt !== undefined && <Card to="qarz" icon="👥" tint="red" label="Umumiy qarzdorlik" value={money(data.totalDebt)} color="var(--red)" />}
        <Card to="mahsulotlar" icon="📦" tint="blue" label="Mahsulot turi" value={data.productTypeCount} />
        <Card to="mahsulotlar" icon="🔢" tint="violet" label="Mahsulotlar soni" value={data.productUnitCount} />
        <Card to="kam" icon="⚠️" tint="orange" label="Kam qolgan" open value={data.lowStockCount} color={data.lowStockCount > 0 ? '#c2410c' : 'var(--green)'} />
      </div>

      <div className="dash-panels">
        {data.monthSales && <div className="card">
          <h3 style={{ marginTop: 0 }}>🔥 Eng ko'p sotilgan</h3>
          <table className="xl-table xl-flat">
            <thead><tr><th>Mahsulot</th><th>Soni</th><th>Summa</th></tr></thead>
            <tbody>
              {data.topProducts.map((p, i) => (
                <tr key={i}>
                  <td>{p.product_name}</td>
                  <td>{hide(p.total_qty)}</td>
                  <td>{hide(som(p.total_sum))}</td>
                </tr>
              ))}
              {data.topProducts.length === 0 && <tr><td colSpan={3} style={{ color: 'var(--text-dim)' }}>Hali sotuv yo'q</td></tr>}
            </tbody>
          </table>
          {data.topProducts.length > 0 && <Link to="/bosh/top" className="btn" style={{ display: 'block', textAlign: 'center', textDecoration: 'none', marginTop: 12 }}>Hammasini ko'rish</Link>}
        </div>}

        <div className="card">
          <h3 style={{ marginTop: 0 }}>⚠️ Kam qolgan mahsulotlar</h3>
          <table className="xl-table xl-flat">
            <thead><tr><th>Mahsulot</th><th>Qoldiq</th></tr></thead>
            <tbody>
              {lowStock.slice(0, 8).map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td><span className="badge orange">{p.quantity} dona</span></td>
                </tr>
              ))}
              {lowStock.length === 0 && <tr><td colSpan={2} style={{ color: 'var(--text-dim)' }}>Hammasi yetarli ✅</td></tr>}
            </tbody>
          </table>
          {lowStock.length > 0 && <Link to="/bosh/kam" className="btn" style={{ display: 'block', textAlign: 'center', textDecoration: 'none', marginTop: 12 }}>Hammasini ko'rish ({lowStock.length})</Link>}
        </div>
      </div>
    </div>
  );
}
