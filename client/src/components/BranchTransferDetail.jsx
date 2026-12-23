import React from 'react';
import { som } from '../lib/som.js';
import { ListExportButtons } from '../lib/listExport.jsx';

// (2026-12-21) Bitta jo'natma to'liq: qachon va kim jo'natdi, qachon va kim
// qabul qildi, har moldan nechta jo'natildi, keldi, kam chiqdi va kami nima bo'ldi.
export const TRANSFER_STATUS = {
  yolda: ["🚚 Yo'lda", 'orange'],
  qabul: ['✅ Qabul qilindi', 'green'],
  qaytdi: ['❌ Hech narsa kelmadi', 'red'],
  bekor: ['❌ Bekor qilindi', 'red'],
};
export const when = (iso) => (iso ? new Date(iso).toLocaleString('uz-UZ') : '');
const round = (n) => Math.round(n * 1000) / 1000;
export const shortOf = (it) => (it.received == null ? 0 : round(it.quantity - it.received));

function shortText(t, it) {
  if (shortOf(it) <= 0) return '';
  const parts = [it.found > 0 && `topildi ${it.found}`, it.lost > 0 && `yo'qolgan ${it.lost}`, it.short_open > 0 && `aniqlanmoqda ${it.short_open}`].filter(Boolean);
  // 21-dekabrdagi birinchi versiyada kam kelgani qoldiqqa o'zi qaytgan.
  return parts.join(', ') || `${t.from} qoldig'iga qaytgan`;
}

export default function BranchTransferDetail({ transfer: t, onClose }) {
  const done = t.status === 'qabul' || t.status === 'qaytdi';
  const cost = t.total_cost != null;
  const shortCost = done && cost ? t.total_cost - (t.received_cost || 0) : 0;
  const steps = [
    ["🚚 Jo'natildi", t.sent_at, t.sent_by, t.note],
    done && ['📦 Qabul qilindi', t.received_at, t.received_by, ''],
    t.status === 'bekor' && ['❌ Bekor qilindi', t.cancelled_at, t.cancelled_by, `Hamma mahsulot ${t.from} qoldig'iga qaytdi`],
    ...t.shortage_log.map((l) => ['🔍 Kam kelgani aniqlandi', l.at, l.by, l.items.map((x) => `${x.name}: ${[x.found > 0 && `topildi ${x.found}`, x.lost > 0 && `yo'qolgan ${x.lost}`].filter(Boolean).join(', ')}`).join('; ')]),
  ].filter(Boolean);
  const columns = [{ label: 'Mahsulot' }, { label: "Jo'natilgan", align: 'right' }, ...(done ? [{ label: 'Kelgan', align: 'right' }, { label: 'Kam', align: 'right' }, { label: "Kami nima bo'ldi" }] : []),
    ...(cost ? [{ label: 'Tannarxi', align: 'right' }, { label: 'Jami', align: 'right' }] : [])];
  const itemCells = (it) => [it.name, `${it.quantity} ${it.unit}`, ...(done ? [`${it.received} ${it.unit}`, shortOf(it) > 0 ? `${shortOf(it)} ${it.unit}` : '', shortText(t, it)] : []),
    ...(cost ? [som(it.unit_cost), som(it.quantity * it.unit_cost)] : [])];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal--wide" style={{ maxWidth: 1000, overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="transfer-row" style={{ borderTop: 0, paddingTop: 0 }}>
          <div>
            <h3 style={{ margin: '0 0 6px' }}>Jo'natma #{t.id}: {t.from} → {t.to}</h3>
            <span className={`badge ${TRANSFER_STATUS[t.status]?.[1] || ''}`}>{TRANSFER_STATUS[t.status]?.[0] || t.status}</span>
            {t.shortage === 'ochiq' && <span className="badge orange" style={{ marginLeft: 6 }}>⚠️ Kam keldi, aniqlanmoqda</span>}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ListExportButtons getData={() => ({
              title: `Jo'natma #${t.id}: ${t.from} → ${t.to}`,
              columns,
              rows: [...t.items.map(itemCells), ...steps.map(([title, at, by, note]) => [[title.replace(/^\S+\s/, ''), when(at), by, note].filter(Boolean).join(', '), ...columns.slice(1).map(() => '')])],
            })} />
            <button type="button" className="btn secondary" onClick={onClose}>Yopish</button>
          </div>
        </div>

        <div className="transfer-steps">
          {steps.map(([title, at, by, note], i) => (
            <div key={i}><b>{title}</b><div>{when(at)}</div><div>{by}</div>{note && <div className="dim-line">{note}</div>}</div>
          ))}
        </div>

        <table className="stack-table xl-table xl-flat">
          <thead><tr>{columns.map((c) => <th key={c.label}>{c.label}</th>)}</tr></thead>
          <tbody>
            {t.items.map((it, i) => (
              <tr key={i}>
                {itemCells(it).map((v, j) => (
                  <td key={j} data-label={columns[j].label} style={columns[j].label === 'Kam' && v ? { color: 'var(--red)', fontWeight: 800 } : undefined}>{v || '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {cost && (
          <div className="transfer-sums">
            <span>Jo'natilgan (tannarxda): <b>{som(t.total_cost)} so'm</b></span>
            {done && <span>Kelgan: <b>{som(t.received_cost || 0)} so'm</b></span>}
            {shortCost > 0 && <span style={{ color: 'var(--red)' }}>Kam: <b>{som(shortCost)} so'm</b></span>}
          </div>
        )}
      </div>
    </div>
  );
}
