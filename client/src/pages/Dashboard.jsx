import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [lowStock, setLowStock] = useState([]);
  const [error, setError] = useState('');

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
  const Card = ({ to, label, value, color, sub }) => (
    <Link to={`/bosh/${to}`} className="stat-card stat-card--link">
      <div className="label">{label}</div>
      <div className="value" style={color ? { color } : undefined}>{value}</div>
      {sub && <div className="sub">{sub}</div>}
      <div className="more">Batafsil →</div>
    </Link>
  );

  return (
    <div>
      <div className="topbar">
        <h2 style={{ margin: 0 }}>Bosh sahifa</h2>
      </div>

      <div className="stat-grid stat-grid--big">
        <Card to="naqd" label="💰 Kassada naqd" value={money(data.cashOnHand)} color={data.cashOnHand >= 0 ? 'var(--green)' : 'var(--red)'} />
        <Card to="karta" label="💳 Kassada karta" value={money(data.cardOnHand)} color={data.cardOnHand >= 0 ? 'var(--green)' : 'var(--red)'} />
        <Card to="bugun" label="Bugungi savdo" value={money(data.todaySales.total)} sub={`${data.todaySales.count} ta chek`} />
      </div>

      <div className="stat-grid stat-grid--big">
        <Card to="bugun" label="Bugungi naqd" value={money(data.todayBreakdown?.naqd)} color="var(--green)" />
        <Card to="bugun" label="Bugungi karta" value={money(data.todayBreakdown?.karta)} color="var(--green)" />
        <Card to="qarz" label="Bugungi qarzga berilgan" value={money(data.todayBreakdown?.qarz)} color="var(--red)" />
        <Card to="oy" label="Shu oylik savdo" value={money(data.monthSales.total)} sub={`${data.monthSales.count} ta chek`} />
        <Card to="qarz" label="Umumiy qarzdorlik" value={money(data.totalDebt)} color="var(--red)" />
        <Card to="mahsulotlar" label="Mahsulot turi" value={data.productTypeCount} />
        <Card to="mahsulotlar" label="Mahsulotlar soni (dona)" value={data.productUnitCount} />
        <Card to="kam" label="Kam qolgan mahsulot" value={data.lowStockCount} color={data.lowStockCount > 0 ? '#c2410c' : 'var(--green)'} />
      </div>

      <div className="dash-panels">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>🔥 Eng ko'p sotilgan</h3>
          <table>
            <thead><tr><th>Mahsulot</th><th>Soni</th><th>Summa</th></tr></thead>
            <tbody>
              {data.topProducts.map((p, i) => (
                <tr key={i}>
                  <td>{p.product_name}</td>
                  <td>{p.total_qty}</td>
                  <td>{money(p.total_sum)}</td>
                </tr>
              ))}
              {data.topProducts.length === 0 && <tr><td colSpan={3} style={{ color: 'var(--text-dim)' }}>Hali sotuv yo'q</td></tr>}
            </tbody>
          </table>
          {data.topProducts.length > 0 && <Link to="/bosh/top" className="btn" style={{ display: 'block', textAlign: 'center', textDecoration: 'none', marginTop: 12 }}>Hammasini ko'rish</Link>}
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>⚠️ Kam qolgan mahsulotlar</h3>
          <table>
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
