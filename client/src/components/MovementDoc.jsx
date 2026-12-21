import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import SaleDeliveryInfo, { ReturnedRows } from './SaleDeliveryInfo.jsx';
import { printReceipt, downloadReceiptPdf, buildSaleReceiptData, buildKirimReceiptData } from '../lib/receipt.js';
import { som } from '../lib/som.js';

// ---------------------------------------------------------------------
// (2026-12-18) Mahsulotlar tarixi: qatordagi "🧾 Chek #12" yoki
// "📄 Kirim hujjati" tugmasi va u ochadigan oyna. Oyna shu sahifaning
// ustida ochiladi — yopilsa, tarixdagi joyingiz yo'qolmaydi.
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

export function MovementDocButton({ doc, onOpen }) {
  const { can } = useAuth();
  if (!doc) return null;
  // Kirim hujjatida tan narx bor — uni ko'rish huquqi yo'q xodimga chiqmaydi.
  if (doc.kind === 'kirim' && !(can('hisobot') || can('mahsulot_tahrir') || can('kirim'))) return null;
  const name = doc.kind === 'chek' ? `🧾 Chek #${doc.id}` : '📄 Kirim hujjati';
  if (!doc.exists) {
    return <div className="doc-gone">{doc.kind === 'chek' ? `Chek #${doc.id} o'chirilgan` : "Kirim hujjati o'chirilgan"}</div>;
  }
  return <button type="button" className="btn secondary doc-btn" onClick={() => onOpen(doc)}>{name}</button>;
}

export function MovementDocModal({ doc, onClose }) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const isChek = doc.kind === 'chek';

  useEffect(() => {
    let live = true;
    (isChek ? api.getSale(doc.id) : api.getKirimDocument(doc.id))
      .then((r) => { if (live) setD(r); })
      .catch((e) => { if (live) setError(e.message || "Ochib bo'lmadi"); });
    return () => { live = false; };
  }, [doc.kind, doc.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const receipt = () => (isChek
    ? buildSaleReceiptData(d.sale, d.items, { customerName: d.sale.customer_name, sellerName: d.sale.seller_name })
    : buildKirimReceiptData(d));
  const line = (label, value, style) => (
    <div className="doc-line" style={style}><span>{label}</span><span>{value}</span></div>
  );

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>{isChek ? `🧾 Chek #${doc.id}` : '📄 Kirim hujjati'}</h3>
        {error && <div style={{ color: 'var(--red)', fontWeight: 700, marginBottom: 12 }}>{error}</div>}
        {!d && !error && <div style={{ color: 'var(--text-dim)' }}>Yuklanmoqda...</div>}

        {d && isChek && (
          <>
            <div className="doc-head">
              <div>{new Date(d.sale.created_at).toLocaleString('uz-UZ')}</div>
              {d.sale.customer_name && <div>Mijoz: <b>{d.sale.customer_name}</b></div>}
              {d.sale.seller_name && <div>Sotuvchi: <b>{d.sale.seller_name}</b></div>}
            </div>
            <SaleDeliveryInfo sale={d.sale} />
            <table className="xl-table xl-flat">
              <thead><tr><th>Mahsulot</th><th>Miqdor</th><th>Narx</th><th>Summa</th></tr></thead>
              <tbody>
                {d.items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.product_name}</td>
                    <td>{it.display_quantity ?? it.quantity} {it.display_unit || ''}</td>
                    <td>{som(it.display_unit_price ?? it.unit_price)}</td>
                    <td>{som(it.total_price)}</td>
                  </tr>
                ))}
                <ReturnedRows sale={d.sale} />
                {d.items.length === 0 && (!d.sale?.return_history || !d.sale.return_history.length) && <tr><td colSpan={4}>↩️ Barcha mahsulotlar qaytarilgan</td></tr>}
              </tbody>
            </table>
            <div className="card doc-sum">
              {Number(d.sale.discount_amount) > 0 && line('Chegirma', `-${money(d.sale.discount_amount)}`, { color: 'var(--red)' })}
              {line('Jami', money(d.sale.total_amount), { fontWeight: 800, fontSize: 20 })}
              {Number(d.sale.paid_naqd) > 0 && line("💵 Naqd to'langan", money(d.sale.paid_naqd))}
              {Number(d.sale.paid_karta) > 0 && line("💳 Karta to'langan", money(d.sale.paid_karta))}
              {Number(d.sale.debt_remaining ?? d.sale.debt_amount) > 0 && line("📒 Qarz qoldig'i", money(d.sale.debt_remaining ?? d.sale.debt_amount), { color: 'var(--red)' })}
              {Number(d.sale.pending_amount) > 0 && line("🚚 To'lov kutilmoqda", money(d.sale.pending_amount), { color: 'var(--blue)' })}
            </div>
          </>
        )}

        {d && !isChek && (
          <>
            <div className="doc-head">
              <div>{new Date(d.date || d.created_at).toLocaleDateString('uz-UZ')}</div>
              {d.supplier_name && <div>Ta'minotchi: <b>{d.supplier_name}</b></div>}
              {d.note && <div>Izoh: {d.note}</div>}
            </div>
            <table className="xl-table xl-flat">
              <thead><tr><th>Mahsulot</th><th>Soni</th><th>Tan narx</th><th>Summa</th></tr></thead>
              <tbody>
                {d.items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.product_name || 'Eski qarz'}</td>
                    <td>{it.quantity ?? '-'}</td>
                    <td>{som(it.unit_cost)}</td>
                    <td>{som(it.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="card doc-sum">
              {line('Jami', money(d.total), { fontWeight: 800, fontSize: 20 })}
              {Number(d.payment?.naqd) > 0 && line('💵 Naqd', money(d.payment.naqd))}
              {Number(d.payment?.karta) > 0 && line('💳 Karta', money(d.payment.karta))}
              {Number(d.payment?.nasiya) > 0 && line('📒 Nasiya', money(d.payment.nasiya))}
            </div>
          </>
        )}

        {d && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn secondary" style={{ flex: '1 1 200px' }} onClick={() => printReceipt(receipt())}>🖨️ Chop etish</button>
            <button type="button" className="btn secondary" style={{ flex: '1 1 200px' }} onClick={() => downloadReceiptPdf(receipt(), `${isChek ? 'chek' : 'kirim'}-${doc.id}.pdf`)}>⬇️ PDF yuklab olish</button>
          </div>
        )}
        {d && isChek && can('qaytarish') && !d.sale.is_manual_debt && d.items.length > 0 && (
          <button type="button" className="btn danger" style={{ width: '100%', marginTop: 8 }} onClick={() => navigate(`/hisobotlar?chek=${doc.id}`)}>↩️ Qaytarish uchun ochish</button>
        )}
        {d && !isChek && can('kirim') && (
          <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 8 }} onClick={() => navigate(`/taminotchilar?hujjat=${doc.id}`)}>🏭 Ta'minotchilar sahifasida ochish</button>
        )}
        <button type="button" className="btn" style={{ width: '100%', marginTop: 8 }} onClick={onClose}>Yopish</button>
      </div>
    </div>
  );
}
