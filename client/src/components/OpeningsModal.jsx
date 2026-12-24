import React, { useEffect, useState } from 'react';
import { searchList } from '../lib/searchText.js';
import { api } from '../api.js';
import KirimLabelsModal from './KirimLabelsModal.jsx';
import DocPrint from './DocPrint.jsx';
import { som } from '../lib/som.js';

const q3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
export function OpeningCard({ d }) {
  const [labels, setLabels] = useState(false);
  return (
    <div className="card opening-card">
      <div className="opening-top">
        <div>
          <b>📦 {new Date(d.created_at).toLocaleDateString('uz-UZ')}</b><span className="dim"> • {d.items.length} xil mahsulot • {som(d.total)} so'm</span> <span className="badge blue">oldindan bor edi, to'lovsiz</span>
          <small>{[d.supplier_name && `🏭 ${d.supplier_name}`, d.location_name && `📍 ${d.location_name}`, d.by && `👤 ${d.by}`, `🕒 ${new Date(d.created_at).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' })}`].filter(Boolean).join(' · ')}</small>
        </div>
        <div className="doc-acts"><DocPrint doc={d} /><button type="button" className="btn secondary" onClick={() => setLabels(true)}>🏷 Narx / etiketka</button></div>
      </div>
      <table className="xl-table xl-flat">
        <thead><tr><th>Mahsulot</th><th className="xl-r">Soni</th><th className="xl-r">Tan narx</th><th className="xl-r">Qiymati</th></tr></thead>
        <tbody>{d.items.map((i, k) => <tr key={k}><td>{i.product_name}</td><td className="xl-r">{q3(i.quantity)} {i.unit}</td><td className="xl-r">{som(i.unit_cost)}</td><td className="xl-r">{som(i.amount)}</td></tr>)}</tbody>
      </table>
      {labels && <KirimLabelsModal items={d.items} title={d.supplier_name} onClose={() => setLabels(false)} />}
    </div>
  );
}

// (2026-12-24) Oldindan bor (to'lovsiz) kiritilgan mahsulotlar ro'yxati.
export default function OpeningsModal({ onClose }) {
  const [list, setList] = useState(null);
  const [text, setText] = useState('');
  useEffect(() => { api.openings().then(setList).catch((e) => { alert(e.message); onClose(); }); }, []);
  const shown = searchList(list || [], text, (d) => [d.supplier_name, ...d.items.map((i) => i.product_name)]);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>📦 Oldindan bor mahsulotlar</h3>
        <div style={{ color: 'var(--text-dim)', marginBottom: 10 }}>Kassaga ham, qarzga ham tegmaydi. Jami qiymati: <b>{som(shown.reduce((s, d) => s + d.total, 0))}</b></div>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="🔍 Mahsulot yoki ta'minotchi" style={{ width: '100%', marginBottom: 12 }} />
        {!list && 'Yuklanmoqda...'}
        {list && !shown.length && <div className="card">Hali kiritilmagan</div>}
        {shown.slice(0, 100).map((d) => <OpeningCard key={d.id} d={d} />)}
        <button type="button" className="btn secondary" style={{ width: '100%' }} onClick={onClose}>Yopish</button>
      </div>
    </div>
  );
}
