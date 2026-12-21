import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { som } from '../lib/som.js';
import { ListExportButtons } from '../lib/listExport.jsx';

// (2026-12-21) Ta'minotchilar → «📦 Filialdan kelganlar»: boshqa filialdan
// kelgan mollar tarixi. Bu qarz emas — ta'minotchi hisobiga qo'shilmaydi.
const day = (iso) => new Date(new Date(iso).getTime() + 5 * 3600e3).toISOString().slice(0, 10);

export default function BranchReceivedModal({ onClose }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  useEffect(() => { api.branchReceived().then(setRows).catch((e) => setError(e.message)); }, []);

  const s = q.trim().toLowerCase();
  const list = (rows || []).filter((r) => (!s || r.name.toLowerCase().includes(s) || r.from.toLowerCase().includes(s))
    && (!from || day(r.at) >= from) && (!to || day(r.at) <= to));
  const withCost = list.some((r) => r.total != null);
  const total = list.reduce((x, r) => x + (r.total || 0), 0);
  const columns = [{ label: 'Sana' }, { label: 'Qaysi filialdan' }, { label: 'Mahsulot' }, { label: 'Nechta', align: 'right' },
    ...(withCost ? [{ label: 'Tannarxi', align: 'right' }, { label: 'Jami', align: 'right' }] : []), { label: 'Qabul qildi' }];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal--wide" style={{ maxWidth: 1000, overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="transfer-row" style={{ borderTop: 0, paddingTop: 0 }}>
          <h3 style={{ margin: 0 }}>📦 Filialdan kelganlar</h3>
          <div style={{ display: 'flex', gap: 8 }}>
            <ListExportButtons getData={() => ({
              title: 'Filialdan kelganlar', columns,
              rows: list.map((r) => [new Date(r.at).toLocaleString('uz-UZ'), `${r.from} (#${r.transfer_id})`, r.name, `${r.quantity} ${r.unit}`, ...(withCost ? [som(r.unit_cost), som(r.total)] : []), r.received_by]),
              ...(withCost ? { totals: ['Jami', '', '', '', '', som(total), ''] } : {}),
            })} />
            <button type="button" className="btn secondary" onClick={onClose}>Yopish</button>
          </div>
        </div>
        <div className="xl-filters">
          <input className="xl-search" placeholder="🔍 Mahsulot yoki filial..." value={q} onChange={(e) => setQ(e.target.value)} />
          <input type="date" aria-label="Sanadan" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" aria-label="Sanagacha" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        {error && <div className="transfer-error">{error}</div>}
        <table className="stack-table xl-table xl-flat">
          <thead><tr>{columns.map((c) => <th key={c.label}>{c.label}</th>)}</tr></thead>
          <tbody>
            {list.map((r, i) => (
              <tr key={i}>
                <td data-label="Sana">{new Date(r.at).toLocaleString('uz-UZ')}</td>
                <td data-label="Qaysi filialdan">{r.from} (#{r.transfer_id})</td>
                <td data-label="Mahsulot">{r.name}</td>
                <td data-label="Nechta">{r.quantity} {r.unit}</td>
                {withCost && <td data-label="Tannarxi">{som(r.unit_cost)}</td>}
                {withCost && <td data-label="Jami">{som(r.total)}</td>}
                <td data-label="Qabul qildi">{r.received_by}</td>
              </tr>
            ))}
            {rows && list.length === 0 && <tr><td colSpan={columns.length} style={{ color: 'var(--text-dim)' }}>Filialdan kelgan mol yo'q</td></tr>}
          </tbody>
          {withCost && list.length > 0 && <tfoot><tr><td colSpan={5}><b>Jami (tannarxda)</b></td><td><b>{som(total)}</b></td><td></td></tr></tfoot>}
        </table>
      </div>
    </div>
  );
}
