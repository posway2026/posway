import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { stockAt } from './Locations.jsx';
import { som } from '../lib/som.js';

// ---------------------------------------------------------------------
// (2026-12-10) QOLDIQNI TUZATISH va YO'QOLGANLAR.
//
// Javondagi haqiqiy son Posway'dagidan kam bo'lsa — haqiqiy son yoziladi,
// farq sababi bilan (yaroqsiz yoki yo'qolgan) chiqariladi. Bu FAQAT qoldiq
// va ombor qiymatini (tan narxda) kamaytiradi: savdo, kassa va foyda
// o'zgarmaydi. Yo'qolgan tovar "Yo'qolganlar" ro'yxatida turadi va topilsa
// "✅ Topildi" bilan qoldiqqa qaytadi.
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}
function q(n) {
  return Math.round((Number(n) || 0) * 1000) / 1000;
}

export function AdjustStockModal({ product, locations, defaultLocationId, onClose, onSaved }) {
  const [locationId, setLocationId] = useState(defaultLocationId ?? (locations[0] && locations[0].id));
  const [actual, setActual] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const system = locations.length > 0 ? stockAt(product, locationId) : Number(product.quantity) || 0;
  const unit = product.unit || 'dona';
  const actualNum = actual === '' ? null : Number(String(actual).replace(',', '.'));
  const diff = actualNum === null || !Number.isFinite(actualNum) ? null : q(system - actualNum);
  const cost = Number(product.costPrice ?? product.purchase_price ?? 0) || 0;

  async function save(e) {
    e.preventDefault();
    if (diff === null || diff <= 0) return;
    if (!reason) { alert("Sababni tanlang: yaroqsiz yoki yo'qolgan"); return; }
    setBusy(true);
    try {
      await api.adjustProductStock(product.id, { location_id: locationId, actual_qty: actualNum, reason, note });
      onSaved && onSaved();
      onClose();
    } catch (err) {
      alert(err.message || 'Xatolik yuz berdi');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay">
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={save} style={{ maxWidth: 520 }}>
        <h3 style={{ marginTop: 0 }}>⚖️ Qoldiqni tuzatish — {product.name}</h3>
        {locations.length > 1 && (
          <div className="form-row">
            <label>Qayerda sanadingiz?</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {locations.map((l) => (
                <button key={l.id} type="button" className={`btn ${Number(locationId) === Number(l.id) ? '' : 'secondary'}`} style={{ flex: 1 }} onClick={() => setLocationId(l.id)}>
                  {l.name}: {q(stockAt(product, l.id))}
                </button>
              ))}
            </div>
          </div>
        )}
        <div style={{ fontSize: 18, marginBottom: 10 }}>Posway'da: <b>{q(system)} {unit}</b></div>
        <div className="form-row">
          <label>Haqiqatda nechta bor? (sanab yozing) *</label>
          <input autoFocus inputMode="decimal" value={actual} onChange={(e) => setActual(e.target.value)} placeholder="masalan 5" style={{ fontSize: 22, fontWeight: 800 }} />
        </div>
        {diff !== null && diff > 0 && (
          <>
            <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--red)', margin: '6px 0 10px' }}>
              Farq: {q(diff)} {unit} kam {cost > 0 ? `(tan narxda ${money(diff * cost)})` : ''}
            </div>
            <div className="form-row">
              <label>Sababi *</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className={`btn ${reason === 'yaroqsiz' ? 'danger' : 'secondary'}`} style={{ flex: 1, minHeight: 56 }} onClick={() => setReason('yaroqsiz')}>🗑️ Yaroqsiz<div style={{ fontSize: 12, fontWeight: 600 }}>singan / buzilgan</div></button>
                <button type="button" className={`btn ${reason === 'yoqolgan' ? '' : 'secondary'}`} style={{ flex: 1, minHeight: 56 }} onClick={() => setReason('yoqolgan')}>🔍 Yo'qolgan<div style={{ fontSize: 12, fontWeight: 600 }}>topilsa qaytadi</div></button>
              </div>
            </div>
            <div className="form-row">
              <label>Izoh (ixtiyoriy)</label>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="masalan: inventarizatsiyada topilmadi" />
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 10 }}>
              Faqat qoldiq va ombor qiymati (tan narxda) kamayadi. Savdo, kassa va foyda o'zgarmaydi. Tarixda sababi bilan yoziladi.
            </div>
          </>
        )}
        {diff !== null && diff < 0 && (
          <div style={{ color: 'var(--orange, #c2410c)', fontWeight: 700, marginBottom: 10 }}>
            Sanalgan son Posway'dagidan ko'p. Yo'qolgan tovar topilgan bo'lsa — "📦 Yo'qolganlar"dan "✅ Topildi" ni bosing; yangi kelgan bo'lsa — kirim qiling.
          </div>
        )}
        {diff === 0 && <div style={{ color: 'var(--green)', fontWeight: 700, marginBottom: 10 }}>✅ Farq yo'q — qoldiq to'g'ri.</div>}
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Bekor qilish</button>
          <button className="btn" style={{ flex: 1 }} disabled={busy || diff === null || diff <= 0 || !reason}>Saqlash</button>
        </div>
      </form>
    </div>
  );
}

export function LossesModal({ locations, canAdjust, onClose, onChanged }) {
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('ochiq');
  const [busyId, setBusyId] = useState(null);

  function load() {
    api.listStockLosses().then(setRows).catch(() => setRows([]));
  }
  useEffect(load, []);

  const locName = (id) => (locations.find((l) => Number(l.id) === Number(id)) || {}).name || '';
  const shown = (rows || []).filter((r) => {
    if (filter === 'ochiq') return r.reason === 'yoqolgan' && r.remaining_quantity > 0;
    if (filter === 'yaroqsiz') return r.reason === 'yaroqsiz';
    return true;
  });
  const openSum = (rows || []).filter((r) => r.reason === 'yoqolgan').reduce((s, r) => s + r.remaining_cost, 0);
  const yaroqsizSum = (rows || []).filter((r) => r.reason === 'yaroqsiz').reduce((s, r) => s + r.total_cost, 0);

  async function found(r) {
    let qty = r.remaining_quantity;
    if (r.remaining_quantity > 1) {
      const raw = prompt(`Nechta topildi? (ko'pi bilan ${r.remaining_quantity})`, String(r.remaining_quantity));
      if (raw === null) return;
      qty = Number(String(raw).replace(',', '.'));
      if (!(qty > 0)) return;
    } else if (!confirm(`«${r.product_name}» topildimi? Qoldiqqa ${r.remaining_quantity} ${r.unit || 'dona'} qaytadi.`)) {
      return;
    }
    setBusyId(r.id);
    try {
      await api.markStockLossFound(r.id, { quantity: qty });
      load();
      onChanged && onChanged();
    } catch (e) {
      alert(e.message || 'Xatolik');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>📦 Yo'qolgan va yaroqsiz tovarlar</h3>
        <div className="stat-grid" style={{ marginBottom: 12 }}>
          <div className="stat-card"><div className="label">Yo'qolgan, hali topilmagan</div><div className="value" style={{ color: 'var(--red)' }}>{money(openSum)}</div></div>
          <div className="stat-card"><div className="label">Yaroqsiz chiqarilgan (jami)</div><div className="value">{money(yaroqsizSum)}</div></div>
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 10 }}>Summalar tan narxda. Savdo, kassa va foydaga ta'sir qilmaydi — faqat ombor qiymatidan ayirilgan.</div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          {[['ochiq', "🔍 Topilmaganlar"], ['yaroqsiz', '🗑️ Yaroqsizlar'], ['hammasi', 'Hammasi']].map(([k, l]) => (
            <button key={k} type="button" className={`btn ${filter === k ? '' : 'secondary'}`} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
        {rows === null ? <div>Yuklanmoqda...</div> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="xl-table xl-flat">
              <thead><tr><th>Sana</th><th>Mahsulot</th><th>Sabab</th><th>Soni</th><th>Tan narxda</th><th>Holati</th><th>Kim / izoh</th><th></th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td>{new Date(r.created_at).toLocaleString('uz-UZ')}</td>
                    <td style={{ fontWeight: 700 }}>{r.product_name}{locations.length > 1 && r.location_id != null ? <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>📍 {locName(r.location_id)}</div> : null}</td>
                    <td>{r.reason === 'yaroqsiz' ? <span className="badge red">🗑️ Yaroqsiz</span> : <span className="badge orange">🔍 Yo'qolgan</span>}</td>
                    <td>{q(r.quantity)} {r.unit || 'dona'}</td>
                    <td>{som(r.total_cost)}</td>
                    <td>
                      {r.reason === 'yaroqsiz' ? '—' : r.remaining_quantity > 0
                        ? <span style={{ color: 'var(--red)', fontWeight: 700 }}>Topilmagan: {q(r.remaining_quantity)}{r.found_quantity > 0 ? ` (topildi ${q(r.found_quantity)})` : ''}</span>
                        : <span style={{ color: 'var(--green)', fontWeight: 700 }}>✅ Topildi</span>}
                      {(r.found || []).map((f, i) => (
                        <div key={i} style={{ fontSize: 12, color: 'var(--text-dim)' }}>+{q(f.quantity)} — {new Date(f.created_at).toLocaleString('uz-UZ')}{f.performed_by ? ` (${f.performed_by})` : ''}</div>
                      ))}
                    </td>
                    <td style={{ fontSize: 13 }}>
                      {r.performed_by}
                      <div style={{ color: 'var(--text-dim)' }}>Sanaldi: Posway {q(r.system_qty)} → haqiqatda {q(r.counted_qty)}</div>
                      {r.note && <div style={{ color: 'var(--text-dim)' }}>{r.note}</div>}
                    </td>
                    <td>
                      {canAdjust && r.reason === 'yoqolgan' && r.remaining_quantity > 0 && (
                        <button type="button" className="btn" disabled={busyId === r.id} onClick={() => found(r)}>✅ Topildi</button>
                      )}
                    </td>
                  </tr>
                ))}
                {shown.length === 0 && <tr><td colSpan={8} style={{ color: 'var(--text-dim)' }}>Yozuv yo'q</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 12 }} onClick={onClose}>Yopish</button>
      </div>
    </div>
  );
}
