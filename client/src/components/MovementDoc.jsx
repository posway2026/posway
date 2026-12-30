import { cardParts, walletIcon } from '../lib/wallets.js';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import SaleDeliveryInfo, { ReturnedRows } from './SaleDeliveryInfo.jsx';
import { printReceipt, downloadReceiptPdf, buildSaleReceiptData } from '../lib/receipt.js';
import KirimLabelsModal from './KirimLabelsModal.jsx';
import DocPrint from './DocPrint.jsx';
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
  if (doc.kind !== 'chek' && !(can('hisobot') || can('mahsulot_tahrir') || can('kirim'))) return null;
  const name = doc.kind === 'chek' ? `🧾 Chek #${doc.id}` : '📄 Batafsil';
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
  const isOpening = doc.kind === 'opening'; // oldindan bor edi, to'lovsiz
  const [labels, setLabels] = useState(false);

  useEffect(() => {
    let live = true;
    (isChek ? api.getSale(doc.id) : isOpening ? api.opening(doc.id) : api.getKirimDocument(doc.id))
      .then((r) => { if (live) setD(r); })
      .catch((e) => { if (live) setError(e.message || "Ochib bo'lmadi"); });
    return () => { live = false; };
  }, [doc.kind, doc.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // To'lov har doim satrlardan yig'iladi: tahrirlangan yoki bir qismi bekor qilingan bo'lsa ham to'g'ri.
  const paid = (type) => (d?.items || []).reduce((sum, it) => sum + (it.payment_type === type ? Number(it.amount) || 0 : 0), 0);
  const who = d?.created_by || d?.by || '';
  const q3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
  const receipt = () => buildSaleReceiptData(d.sale, d.items, { customerName: d.sale.customer_name, sellerName: d.sale.seller_name });
  const line = (label, value, style) => (
    <div className="doc-line" style={style}><span>{label}</span><span>{value}</span></div>
  );

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>{isChek ? `🧾 Chek #${doc.id}` : '📥 Kirim batafsil'}</h3>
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
              <thead><tr><th>Mahsulot</th><th>Brend</th><th>Miqdor</th><th>Narx</th><th>Summa</th></tr></thead>
              <tbody>
                {d.items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.product_name}</td>
                    <td>{it.brand || '-'}</td>
                    <td>{it.display_quantity ?? it.quantity} {it.display_unit || ''}</td>
                    <td>{som(it.display_unit_price ?? it.unit_price)}</td>
                    <td>{som(it.total_price)}</td>
                  </tr>
                ))}
                <ReturnedRows sale={d.sale} brand />
                {d.items.length === 0 && (!d.sale?.return_history || !d.sale.return_history.length) && <tr><td colSpan={5}>↩️ Barcha mahsulotlar qaytarilgan</td></tr>}
              </tbody>
            </table>
            <div className="card doc-sum">
              {Number(d.sale.discount_amount) > 0 && line('Chegirma', `-${money(d.sale.discount_amount)}`, { color: 'var(--red)' })}
              {line('Jami', money(d.sale.total_amount), { fontWeight: 800, fontSize: 20 })}
              {Number(d.sale.paid_naqd) > 0 && line("💵 Naqd to'langan", money(d.sale.paid_naqd))}
              {cardParts(d.sale).map((p) => <React.Fragment key={p.key}>{line(`${walletIcon(p.key)} ${p.name} to'langan`, money(p.amount))}</React.Fragment>)}
              {Number(d.sale.debt_remaining ?? d.sale.debt_amount) > 0 && line("📒 Qarz qoldig'i", money(d.sale.debt_remaining ?? d.sale.debt_amount), { color: 'var(--red)' })}
              {Number(d.sale.pending_amount) > 0 && line("🚚 To'lov kutilmoqda", money(d.sale.pending_amount), { color: 'var(--blue)' })}
            </div>
          </>
        )}

        {d && !isChek && (
          <>
            <div className="doc-head">
              <div>📅 {new Date(d.created_at || d.date).toLocaleString('uz-UZ')}{d.date && new Date(d.date).toDateString() !== new Date(d.created_at || d.date).toDateString() ? ` (hujjat sanasi ${new Date(d.date).toLocaleDateString('uz-UZ')})` : ''}</div>
              <div>🏭 Ta'minotchi: <b>{d.supplier_name || 'yozilmagan'}</b></div>
              {d.location_name && <div>📍 Joyi: <b>{d.location_name}</b></div>}
              {who && <div>👤 Kim kiritdi: <b>{who}</b></div>}
              {d.note && <div>Izoh: {d.note}</div>}
            </div>
            <table className="xl-table xl-flat">
              <thead><tr><th>Mahsulot</th><th>Soni</th><th>Tan narx (1 ta)</th><th>Summa</th></tr></thead>
              <tbody>
                {d.items.map((it, k) => (
                  <tr key={it.id ?? k}>
                    <td>{it.product_name || 'Eski qarz'}</td>
                    <td>{it.quantity == null ? '-' : `${q3(it.quantity)} ${it.unit || ''}`}</td>
                    <td>{it.product_id ? som(it.unit_cost) : '-'}</td>
                    <td>{som(it.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="card doc-sum">
              {line(`Jami (${d.items.length} qator)`, money(d.total), { fontWeight: 800, fontSize: 20 })}
              {isOpening && line('📦 Oldindan bor edi', "to'lovsiz, kassaga tegmagan")}
              {paid('naqd') > 0 && line('💵 Naqd', money(paid('naqd')))}
              {paid('karta') > 0 && line('💳 Karta', money(paid('karta')))}
              {paid('nasiya') > 0 && line('📒 Nasiya', money(paid('nasiya')))}
            </div>
            {can('mahsulot_tahrir') && d.items.some((it) => it.product_id) && <button type="button" className="btn" style={{ width: '100%', marginBottom: 8 }} onClick={() => setLabels(true)}>🏷 Narx va etiketka</button>}
          </>
        )}
        {labels && <KirimLabelsModal documentId={isOpening ? null : doc.id} items={isOpening ? d.items : null} title={d.supplier_name} onClose={() => setLabels(false)} />}

        {d && !isChek && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><DocPrint doc={d} style={{ flex: '1 1 200px' }} /></div>}
        {d && isChek && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn secondary" style={{ flex: '1 1 200px' }} onClick={() => printReceipt(receipt())}>🖨️ Chop etish</button>
            <button type="button" className="btn secondary" style={{ flex: '1 1 200px' }} onClick={() => downloadReceiptPdf(receipt(), `chek-${doc.id}.pdf`)}>⬇️ PDF yuklab olish</button>
          </div>
        )}
        {d && isChek && can('qaytarish') && !d.sale.is_manual_debt && d.items.length > 0 && (
          <button type="button" className="btn danger" style={{ width: '100%', marginTop: 8 }} onClick={() => navigate(`/hisobotlar?chek=${doc.id}`)}>↩️ Qaytarish uchun ochish</button>
        )}
        {d && !isChek && !isOpening && can('kirim') && (
          <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 8 }} onClick={() => navigate(`/taminotchilar?hujjat=${doc.id}`)}>🏭 Ta'minotchilar sahifasida ochish</button>
        )}
        <button type="button" className="btn" style={{ width: '100%', marginTop: 8 }} onClick={onClose}>Yopish</button>
      </div>
    </div>
  );
}
