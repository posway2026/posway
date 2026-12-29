import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useXlHead } from '../lib/xlHead.js';
import { ListExportButtons } from '../lib/listExport.jsx';
import { som } from '../lib/som.js';
import { branchId, switchBranch } from '../lib/branch.js';

// (2026-12-21) Egasi uchun: hamma filial yonma-yon va JAMI. Har ustundagi
// raqam o'sha filialning Bosh sahifasidagi bilan bir xil.
const ROWS = [
  { title: 'Bugun' },
  { key: 'today_total', label: 'Savdo', strong: true },
  { key: 'today_count', label: 'Cheklar soni' },
  { key: 'today_naqd', label: 'Naqd' },
  { key: 'today_karta', label: 'Karta' },
  { key: 'today_qr', label: 'QR (Paynet, Uzum)' },
  { key: 'today_qarz', label: 'Qarzga' },
  { title: 'Shu oy' },
  { key: 'month_total', label: 'Savdo', strong: true },
  { key: 'month_count', label: 'Cheklar soni' },
  { key: 'month_profit', label: 'Real foyda (xarajat ayirilgan)' },
  { title: 'Hozir' },
  { key: 'cash', label: 'Kassada naqd', strong: true },
  { key: 'card', label: 'Kartada', strong: true },
  { key: 'qr', label: 'QR hisoblarda', strong: true },
  { key: 'customer_debt', label: 'Mijozlar qarzi' },
  { key: 'supplier_debt', label: "Ta'minotchilarga qarzim" },
  { key: 'stock_value', label: 'Mahsulot (tannarxda)' },
  { key: 'units', label: 'Mahsulot soni' },
  { key: 'low', label: 'Kam qolgan mahsulot' },
];
const show = (r, key) => (key === 'units' ? Number(r[key]).toLocaleString('uz-UZ') : som(r[key]));

export default function BranchTotals() {
  const headRef = useXlHead();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.branchesSummary().then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const rows = data?.branches || [];
  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={headRef}>
        <h2 style={{ margin: 0 }}>Hamma filial birga</h2>
        <button type="button" className="btn secondary" onClick={load}>🔄 Yangilash</button>
        {data && (
          <ListExportButtons
            getData={() => ({
              title: 'Hamma filial birga',
              columns: [{ label: 'Ko\'rsatkich' }, { label: 'JAMI', align: 'right' }, ...rows.map((b) => ({ label: b.name, align: 'right' }))],
              rows: ROWS.map((r) => (r.title ? [r.title, '', ...rows.map(() => '')] : [r.label, show(data.total, r.key), ...rows.map((b) => show(b, r.key))])),
            })}
          />
        )}
      </div>
      {error && <div className="card" style={{ color: 'var(--red)', fontWeight: 700 }}>{error}</div>}
      {!data && !error && <div className="card">Yuklanmoqda...</div>}
      {data?.shortage?.count > 0 && (
        <div className="card" style={{ fontWeight: 700 }}>
          ⚠️ Kam kelgan, hali aniqlanmagan: {data.shortage.count} xil, {som(data.shortage.value)} so'm. Jo'natgan filial belgilashi kerak: topildi yoki yo'qolgan.
        </div>
      )}
      {data && data.in_transit.count > 0 && (
        <div className="card" style={{ fontWeight: 700 }}>
          🚚 Yo'ldagi mahsulot: {data.in_transit.count} ta jo'natma, {som(data.in_transit.value)} so'm. Qabul qilinguncha hech bir filial hisobida emas.
        </div>
      )}
      {data && (
        <div className="card table-wrap">
          <table className="xl-table branch-totals">
            <thead>
              <tr>
                <th></th>
                <th className="num">JAMI</th>
                {rows.map((b) => (
                  <th key={b.id} className="num">
                    🏢 {b.name}{b.is_archived ? ' (yopilgan)' : ''}
                    {!b.is_archived && b.id !== branchId() && (
                      <button type="button" className="btn secondary branch-enter" onClick={() => switchBranch(b.id)}>Kirish</button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (r.title ? (
                <tr key={r.title} className="branch-group"><td colSpan={rows.length + 2}>{r.title}</td></tr>
              ) : (
                <tr key={r.key} className={r.strong ? 'is-strong' : ''}>
                  <td>{r.label}</td>
                  <td className="num total">{show(data.total, r.key)}</td>
                  {rows.map((b) => <td key={b.id} className="num">{show(b, r.key)}</td>)}
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
