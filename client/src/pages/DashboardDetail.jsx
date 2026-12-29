import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { som } from '../lib/som.js';
import WalletTransfer from '../components/WalletTransfer.jsx';

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function CashView({ d, reload }) {
  const { can } = useAuth();
  const [move, setMove] = useState(false);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState({});
  const groups = d.groups.filter((g) => g.count > 0);
  return (
    <div>
      <div className="big-total">
        <div className="big-total__label">{d.wallet ? 'Hozir hisobda' : 'Hozir kassada'}</div>
        <div className="big-total__value" style={{ color: d.total >= 0 ? 'var(--green)' : 'var(--red)' }}>{money(d.total)}</div>
        <div className="big-total__sub">
          Kirim {money(d.totalIn)} − Chiqim {money(d.totalOut)}
        </div>
        {d.wallet && can('kassa_harakat') && <button type="button" className="btn" style={{ marginTop: 12, minHeight: 52 }} disabled={!(d.total > 0)} onClick={() => setMove(true)}>💳 Kartaga o'tkazish</button>}
        {msg && <div role="status" style={{ marginTop: 10, fontWeight: 800 }}>{msg}</div>}
        {move && <WalletTransfer wallet={{ ...d.wallet, amount: d.total }} onClose={() => setMove(false)} onDone={(t) => { setMove(false); setMsg(t); reload(); }} />}
        {!d.matches && (
          <div className="warn-box">⚠️ Yig'indi Bosh sahifadagi raqamdan ({money(d.expected)}) farq qilyapti. Buni menga ayting.</div>
        )}
      </div>

      {groups.length === 0 && <div className="card">Hali yozuv yo'q</div>}

      {['in', 'out'].map((dir) => (
        <div key={dir}>
          <h3 className="section-title">{dir === 'in' ? '⬇️ Pul qayerdan kelgan' : '⬆️ Pul qayerga ketgan'}</h3>
          {groups.filter((g) => g.direction === dir).map((g) => (
            <div className="card detail-group" key={g.key}>
              <button type="button" className="detail-group__head" onClick={() => setOpen((o) => ({ ...o, [g.key]: !o[g.key] }))}>
                <span>
                  <span className="detail-group__label">{g.label}</span>
                  <span className="detail-group__count">{g.count} ta yozuv</span>
                </span>
                <span className="detail-group__sum" style={{ color: dir === 'in' ? 'var(--green)' : 'var(--red)' }}>
                  {dir === 'in' ? '+' : '−'}{money(g.total)} {open[g.key] ? '▲' : '▼'}
                </span>
              </button>
              {open[g.key] && (
                <div className="table-wrap">
                  <table className="xl-table xl-flat">
                    <thead><tr><th>Sana</th><th>Nima</th><th style={{ textAlign: 'right' }}>Summa</th></tr></thead>
                    <tbody>
                      {g.rows.map((r, i) => (
                        <tr key={i}>
                          <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.date)}</td>
                          <td>{r.text}</td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{som(r.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function SalesView({ d }) {
  return (
    <div>
      <div className="big-total">
        <div className="big-total__label">Jami savdo · {d.rows.length} ta chek</div>
        <div className="big-total__value">{money(d.total)}</div>
        <div className="big-total__sub">
          Naqd {money(d.naqd)} · Karta {money(d.karta)}{d.qr > 0 ? ` · QR ${money(d.qr)}` : ''} · Qarz {money(d.debt)}
        </div>
      </div>
      <div className="card table-wrap">
        <table className="xl-table xl-flat">
          <thead><tr><th>№</th><th>Sana</th><th>Mijoz</th><th>Jami</th><th>Naqd</th><th>Karta</th>{d.qr > 0 && <th>QR</th>}<th>Qarz</th></tr></thead>
          <tbody>
            {d.rows.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.date)}</td>
                <td>{r.customer || '—'}</td>
                <td>{som(r.total)}</td>
                <td>{som(r.naqd)}</td>
                <td>{som(r.karta)}</td>
                {d.qr > 0 && <td>{(r.parts || []).map((p) => <div key={p.key}>{p.name}: {som(p.amount)}</div>)}</td>}
                <td style={{ color: r.debt > 0 ? 'var(--red)' : undefined }}>{som(r.debt)}</td>
              </tr>
            ))}
            {d.rows.length === 0 && <tr><td colSpan={8}>Bu davrda sotuv yo'q</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DebtView({ d }) {
  const [open, setOpen] = useState({});
  return (
    <div>
      <div className="big-total">
        <div className="big-total__label">Jami qarz · {d.customers.length} ta qarzdor</div>
        <div className="big-total__value" style={{ color: 'var(--red)' }}>{money(d.total)}</div>
      </div>
      {d.customers.map((c) => (
        <div className="card detail-group" key={c.customer_id}>
          <button type="button" className="detail-group__head" onClick={() => setOpen((o) => ({ ...o, [c.customer_id]: !o[c.customer_id] }))}>
            <span>
              <span className="detail-group__label">{c.name}</span>
              <span className="detail-group__count">{c.sales.length} ta qarzli yozuv</span>
            </span>
            <span className="detail-group__sum" style={{ color: 'var(--red)' }}>{money(c.debt)} {open[c.customer_id] ? '▲' : '▼'}</span>
          </button>
          {open[c.customer_id] && (
            <div className="table-wrap">
              <div style={{ padding: '4px 14px 12px' }}>
                <Link to="/mijozlar" className="btn" style={{ display: 'inline-block', textDecoration: 'none', minHeight: 48, lineHeight: '24px' }}>
                  💵 To'lov qabul qilish (Mijozlar bo'limida)
                </Link>
              </div>
              <table className="xl-table xl-flat">
                <thead><tr><th>№</th><th>Sana</th><th>Savdo</th><th>Qolgan qarz</th><th>Muddat</th></tr></thead>
                <tbody>
                  {c.sales.map((s) => (
                    <tr key={s.id}>
                      <td>{s.id}{s.manual ? ' (eski qarz)' : ''}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(s.date)}</td>
                      <td>{som(s.total)}</td>
                      <td style={{ color: 'var(--red)' }}>{som(s.remaining)}</td>
                      <td>{s.due_date || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
      {d.customers.length === 0 && <div className="card">Qarz yo'q ✅</div>}
    </div>
  );
}

function ProductsView({ d }) {
  const low = d.kind === 'kam';
  const { can } = useAuth();
  const showCost = can('hisobot') || can('mahsulot_tahrir') || can('kirim');
  return (
    <div>
      <div className="big-total">
        <div className="big-total__label">{d.count} xil mahsulot · jami {Number(d.totalQuantity.toFixed(2))} dona</div>
        {!low && (
          <div className="big-total__sub" style={{ marginTop: 6 }}>
            {showCost && <>Kirim narxida {money(d.totalCostValue)} · </>}Sotuv narxida {money(d.totalPriceValue)}
          </div>
        )}
      </div>
      <div className="card table-wrap">
        <table className="xl-table xl-flat">
          <thead>
            <tr>
              <th>Mahsulot</th><th>Qoldiq</th>{low && <th>Minimum</th>}{showCost && <th>Kirim narxi</th>}<th>Sotuv narxi</th>
            </tr>
          </thead>
          <tbody>
            {d.rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td>
                  <span className={`badge ${r.quantity <= r.min_quantity ? 'orange' : 'green'}`}>{r.quantity} {r.unit}</span>
                </td>
                {low && <td>{r.min_quantity}</td>}
                {showCost && <td>{som(r.cost)}</td>}
                <td>{som(r.price)}</td>
              </tr>
            ))}
            {d.rows.length === 0 && <tr><td colSpan={5}>{low ? 'Hammasi yetarli ✅' : "Mahsulot yo'q"}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TopView({ d }) {
  const [open, setOpen] = useState({});
  return (
    <div>
      <div className="big-total">
        <div className="big-total__label">{d.rows.length} xil mahsulot sotilgan</div>
        <div className="big-total__value">{money(d.totalSum)}</div>
      </div>
      {d.rows.map((g, idx) => (
        <div className="card detail-group" key={g.product_id}>
          <button type="button" className="detail-group__head" onClick={() => setOpen((o) => ({ ...o, [g.product_id]: !o[g.product_id] }))}>
            <span>
              <span className="detail-group__label">{idx + 1}. {g.name}</span>
              <span className="detail-group__count">jami {Number(g.qty.toFixed(2))} dona · {g.sales.length} ta sotuv</span>
            </span>
            <span className="detail-group__sum">{money(g.sum)} {open[g.product_id] ? '▲' : '▼'}</span>
          </button>
          {open[g.product_id] && (
            <div className="table-wrap">
              <table className="xl-table xl-flat">
                <thead><tr><th>Chek №</th><th>Sana</th><th>Mijoz</th><th>Soni</th><th>Narxi</th><th>Summa</th></tr></thead>
                <tbody>
                  {g.sales.map((s, i) => (
                    <tr key={i}>
                      <td>{s.sale_id}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(s.date)}</td>
                      <td>{s.customer || '—'}</td>
                      <td>{s.display}</td>
                      <td>{som(s.unit_price)}</td>
                      <td>{som(s.sum)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
      {d.rows.length === 0 && <div className="card">Hali sotuv yo'q</div>}
    </div>
  );
}

export default function DashboardDetail() {
  const { kind } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = () => api.dashboardDetail(kind).then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    setData(null);
    setError('');
    api.dashboardDetail(kind).then(setData).catch((e) => setError(e.message || "Ma'lumotni yuklab bo'lmadi"));
  }, [kind]);

  return (
    <div className="xl-page">
      <div className="topbar xl-head" style={{ gap: 12, justifyContent: 'flex-start' }}>
        <Link to="/" className="back-btn">← Orqaga</Link>
        <h2 style={{ margin: 0 }}>{data?.title || ''}</h2>
      </div>
      {error && <div className="warn-box">⚠️ {error}</div>}
      {!data && !error && <div>Yuklanmoqda...</div>}
      {data?.type === 'cash' && <CashView d={data} reload={load} />}
      {data?.type === 'sales' && <SalesView d={data} />}
      {data?.type === 'debt' && <DebtView d={data} />}
      {data?.type === 'products' && <ProductsView d={data} />}
      {data?.type === 'top' && <TopView d={data} />}
    </div>
  );
}
