import React, { useEffect, useState } from 'react';
import { searchList } from '../lib/searchText.js';
import { api } from '../api.js';
import { som } from '../lib/som.js';
import { ListExportButtons } from '../lib/listExport.jsx';
import BranchTransferDetail, { when, shortOf } from './BranchTransferDetail.jsx';

// (2026-12-21) Ta'minotchilar → «📦 Filialdan kelganlar»: har jo'natma bitta
// qator, bosilsa to'liq ochiladi. Bu qarz emas — ta'minotchi hisobiga qo'shilmaydi.
const day = (iso) => new Date(new Date(iso).getTime() + 5 * 3600e3).toISOString().slice(0, 10);
const brief = (t) => {
  const got = t.items.filter((it) => it.received > 0).map((it) => it.name);
  return got.slice(0, 3).join(', ') + (got.length > 3 ? ` va yana ${got.length - 3} xil` : '');
};
const shortCount = (t) => t.items.filter((it) => shortOf(it) > 0).length;

export default function BranchReceivedModal({ onClose }) {
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  useEffect(() => { api.branchReceived().then(setRows).catch((e) => setError(e.message)); }, []);

  const list = (/^#?\d+$/.test(q.trim()) && (rows || []).some((t) => String(t.id) === q.trim().replace('#', '')) ? rows.filter((t) => String(t.id) === q.trim().replace('#', '')) : searchList(rows || [], q, (t) => [t.from, ...t.items.map((it) => it.name)])).filter((t) => (!from || day(t.received_at) >= from) && (!to || day(t.received_at) <= to));
  const withCost = list.some((t) => t.received_cost != null);
  const total = list.reduce((x, t) => x + (t.received_cost || 0), 0);
  const columns = ['№', 'Kelgan vaqti', 'Qaysi filialdan', 'Mahsulotlar', 'Kam', ...(withCost ? ['Jami (tannarxda)'] : []), 'Qabul qildi'];
  const cells = (t) => [`#${t.id}`, when(t.received_at), t.from, `${t.items.filter((it) => it.received > 0).length} xil: ${brief(t)}`, shortCount(t) ? `${shortCount(t)} xil` : '', ...(withCost ? [som(t.received_cost)] : []), t.received_by];

  if (open) return <BranchTransferDetail transfer={open} onClose={() => setOpen(null)} />;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal--wide" style={{ maxWidth: 1060, overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="transfer-row" style={{ borderTop: 0, paddingTop: 0 }}>
          <h3 style={{ margin: 0 }}>📦 Filialdan kelganlar</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ListExportButtons getData={() => ({
              title: 'Filialdan kelganlar', columns: columns.map((label) => ({ label })), rows: list.map(cells),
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
          <thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}<th></th></tr></thead>
          <tbody>
            {list.map((t) => (
              <tr key={t.id} className="row-open" onClick={() => setOpen(t)}>
                {cells(t).map((v, j) => <td key={j} data-label={columns[j]} style={columns[j] === 'Kam' && v ? { color: 'var(--red)', fontWeight: 800 } : undefined}>{v || '—'}</td>)}
                <td><button type="button" className="btn secondary" onClick={(e) => { e.stopPropagation(); setOpen(t); }}>Ko'rish</button></td>
              </tr>
            ))}
            {rows && list.length === 0 && <tr><td colSpan={columns.length + 1} style={{ color: 'var(--text-dim)' }}>Filialdan kelgan mahsulot yo'q</td></tr>}
          </tbody>
        </table>
        {withCost && <div className="transfer-sums"><span>Jami (tannarxda): <b>{som(total)} so'm</b></span></div>}
      </div>
    </div>
  );
}
