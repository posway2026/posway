import React from 'react';

// ---------------------------------------------------------------------
// (2026-12-08) Chekni ko'rish oynalarida (Mijozlar → Tarix → Ko'rish,
// Hisobotlar → Ko'rish) dastavka va to'lov haqida TO'LIQ ma'lumot:
// dastavka qilingani, manzil/kuryer, mijoz botda nima tanlagani, to'lov
// qachon va kim tomonidan belgilangani, naqd/karta/nasiya, chek tuzatilgani.
// Chop etiladigan chekka ham xuddi shu ma'lumot tushadi (lib/receipt.js).
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

function when(iso) {
  return iso ? new Date(iso).toLocaleString('uz-UZ') : '';
}

const CHOICE = { naqd: '💵 naqd', karta: '💳 karta (QR)', nasiya: '📒 nasiya' };

export function deliveryInfoLines(sale) {
  const lines = [];
  if (!sale) return lines;
  const d = sale.delivery;
  if (d || sale.payment_status === 'pending' || sale.payment_status === 'settled') {
    lines.push('🚚 Dastavka qilingan');
    if (d && d.address) lines.push(`📍 Manzil: ${d.address}`);
    if (d && d.phone) lines.push(`📞 Tel: ${d.phone}`);
    if (d && d.courier_name) lines.push(`🚗 Kuryer: ${d.courier_name}`);
  }
  const cp = sale.customer_payment;
  if (cp && cp.method) {
    lines.push(`🤖 Mijoz botda tanlagan: ${CHOICE[cp.method] || cp.method}${cp.method === 'nasiya' && cp.days ? ` (${cp.days} kun)` : ''}${cp.at ? ` — ${when(cp.at)}` : ''}`);
  }
  if (sale.payment_status === 'pending') {
    lines.push(`⏳ To'lov hali belgilanmagan: ${money(sale.pending_amount)}`);
  }
  const st = sale.settlement;
  if (st) {
    const parts = [];
    if (Number(st.naqd) > 0) parts.push(`naqd ${money(st.naqd)}`);
    if (Number(st.karta) > 0) parts.push(`karta ${money(st.karta)}`);
    if (Number(st.nasiya) > 0) parts.push(`nasiya ${money(st.nasiya)}`);
    lines.push(`✅ To'lov belgilandi: ${when(st.at || sale.settled_at)}${st.by ? ` (${st.by})` : ''}`);
    if (parts.length) lines.push(`   ${parts.join(', ')}`);
    if (st.adjustment) lines.push(`✏️ Chek tuzatilgan: dastlab ${money(st.adjustment.before.total)} → ${money(st.adjustment.after.total)}`);
  }
  return lines;
}

export default function SaleDeliveryInfo({ sale }) {
  const lines = deliveryInfoLines(sale);
  if (lines.length === 0) return null;
  return (
    <div className="card" style={{ margin: '0 0 12px', padding: '10px 14px', borderColor: 'var(--blue)', borderWidth: 2, fontSize: 16, fontWeight: 700, lineHeight: 1.7 }}>
      {lines.map((l, i) => <div key={i}>{l}</div>)}
    </div>
  );
}
