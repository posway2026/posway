import { cardParts } from '../lib/wallets.js';
import React from 'react';
import { som } from '../lib/som.js';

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
  if (d && d.type === 'olib_ketish') {
    // (2026-12-13) Bot buyurtmasi: mol yig'ib qo'yilgan, mijoz o'zi oladi.
    lines.push("🏪 Bot buyurtmasi — mijoz o'zi olib ketadi");
    if (d.ready_at) lines.push(`🕒 Olib ketish vaqti: ${when(d.ready_at)}`);
    if (d.phone) lines.push(`📞 Tel: ${d.phone}`);
  } else if (d || sale.payment_status === 'pending' || sale.payment_status === 'settled') {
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
    for (const p of cardParts({ qr: st.qr, card_parts: sale.card_parts }, st.karta)) parts.push(`${p.key === 'karta' ? 'karta' : p.name} ${money(p.amount)}`);
    if (Number(st.nasiya) > 0) parts.push(`nasiya ${money(st.nasiya)}`);
    lines.push(`✅ To'lov belgilandi: ${when(st.at || sale.settled_at)}${st.by ? ` (${st.by})` : ''}`);
    if (parts.length) lines.push(`   ${parts.join(', ')}`);
    if (st.adjustment) lines.push(`✏️ Chek tuzatilgan: dastlab ${money(st.adjustment.before.total)} → ${money(st.adjustment.after.total)}`);
  }
  return lines;
}

// (2026-12-08) Qaytarishlar: chekda dastlab nima bor edi, nima qaytdi
// (narxi bilan), summa qanchadan qanchaga tushdi va qaytgan pul qayerdan
// yopildi — nasiyadan ayirildi, mijozga naqd/karta qaytarildi yoki
// dastavkada kutilayotgan summadan ayirildi.
const fmtQty = (n) => String(Math.round(Number(n || 0) * 1000) / 1000);

export function returnInfoLines(sale) {
  const hist = Array.isArray(sale && sale.return_history) ? sale.return_history : [];
  if (hist.length === 0) return [];
  const lines = [];
  // Dastlabki chek summasi: eng birinchi qaytarishdan oldingi.
  const first = hist[0];
  const original = first.total_before != null
    ? Number(first.total_before)
    : Number(sale.total_amount || 0) + hist.reduce((s, r) => s + Number(r.returnedValue || 0), 0);
  lines.push(`🧾 Dastlabki chek: ${money(original)}`);
  for (const r of hist) {
    lines.push(`↩️ ${r.kind === 'close_debt' ? 'Qarz yopildi, mahsulot qaytdi' : r.kind === 'full_return' ? 'To\'liq qaytarildi' : 'Qaytarildi'}: ${when(r.at)}${r.by ? ` (${r.by})` : ''}`);
    for (const i of r.items || []) {
      const q = i.display_quantity != null ? i.display_quantity : i.quantity;
      const unit = i.display_unit || 'dona';
      const price = i.unit_price != null ? ` × ${money(i.unit_price)}` : '';
      const total = i.line_total != null ? ` = −${money(i.line_total)}` : '';
      const cond = i.condition === 'defective' ? ' (yaroqsiz — hisobdan chiqarildi)' : ' (do\'konga qaytdi)';
      lines.push(`   − ${i.product_name} ${fmtQty(q)} ${unit}${price}${total}${cond}`);
    }
    if (Number(r.discountShare) > 0) lines.push(`   chegirma ulushi: +${money(r.discountShare)}`);
    lines.push(`   Qaytgan summa: −${money(r.returnedValue)}${r.total_after != null ? ` → chek: ${money(r.total_before)} → ${money(r.total_after)}` : ''}`);
    const refN = Number(r.refund?.naqd || 0);
    const refK = Number(r.refund?.karta || 0);
    if (Number(r.from_pending) > 0) lines.push(`   🚚 To'lov kutilayotgan summadan ayirildi: ${money(r.from_pending)}`);
    if (r.from_debt != null) {
      if (Number(r.from_debt) > 0) lines.push(`   📒 Nasiyadan (qarzdan) ayirildi: ${money(r.from_debt)}`);
    } else {
      const rest = Number(r.returnedValue || 0) - refN - refK;
      if (rest > 0) lines.push(`   📒 Qarzdan / kutilayotgan summadan ayirildi: ${money(rest)}`);
    }
    if (refN > 0) lines.push(`   💵 Mijozga naqd qaytarib berildi: ${money(refN)}`);
    if (refK > 0) lines.push(`   💳 Mijozga kartaga qaytarib berildi: ${money(refK)}`);
  }
  lines.push(`🧾 Hozirgi chek: ${money(sale.total_amount)}`);
  return lines;
}

export function saleInfoLines(sale) {
  const offline = sale?.offline?.ref ? [`📴 Internetsiz sotilgan (${sale.offline.ref})`] : [];
  return [...offline, ...deliveryInfoLines(sale), ...returnInfoLines(sale)];
}

// (2026-12-19) Chek oynalarida: qaytgan tovarlar jadvalda QOLADI — ustidan
// chizilgan, "↩ qaytgan" belgisi bilan. cols — jadvaldagi ustunlar soni (4).
export function ReturnedRows({ sale, cols = 4, brand = false }) {
  const hist = Array.isArray(sale && sale.return_history) ? sale.return_history : [];
  const rows = [];
  hist.forEach((r, ri) => (r.items || []).forEach((i, ii) => {
    const q = i.display_quantity != null ? i.display_quantity : i.quantity;
    rows.push(
      <tr key={`ret-${ri}-${ii}`} className="ret-row">
        <td>
          <s>{i.product_name}</s>{' '}
          <span className="badge red" style={{ textDecoration: 'none' }}>↩ qaytgan {r.at ? new Date(r.at).toLocaleDateString('uz-UZ') : ''}{i.condition === 'defective' ? ' · yaroqsiz' : ''}</span>
        </td>
        {brand && <td><s>{i.brand || '-'}</s></td>}
        <td><s>{fmtQty(q)} {i.display_unit || 'dona'}</s></td>
        {cols >= 4 && <td><s>{i.unit_price != null ? som(i.unit_price) : ''}</s></td>}
        <td><s>{som(i.line_total != null ? i.line_total : Number(i.unit_price || 0) * Number(i.quantity || 0))}</s></td>
      </tr>
    );
  }));
  return rows;
}

// Qisqa hisob: dastlabki − qaytgan = hozirgi; pul qanday qaytgani.
export function ReturnSummary({ sale }) {
  const hist = Array.isArray(sale && sale.return_history) ? sale.return_history : [];
  if (!hist.length) return null;
  const returned = hist.reduce((t, r) => t + Number(r.returnedValue || 0), 0);
  const original = hist[0].total_before != null ? Number(hist[0].total_before) : Number(sale.total_amount || 0) + returned;
  const sum = (f) => hist.reduce((t, r) => t + Number(f(r) || 0), 0);
  const refN = sum((r) => r.refund?.naqd);
  const refK = sum((r) => r.refund?.karta);
  const fromDebt = sum((r) => r.from_debt);
  const fromPend = sum((r) => r.from_pending);
  return (
    <div className="card" style={{ margin: '0 0 12px', padding: '10px 14px', borderColor: 'var(--red)', borderWidth: 2, fontSize: 16, fontWeight: 700, lineHeight: 1.6 }}>
      <div>↩️ {money(original)} − {money(returned)} qaytgan = <span style={{ color: 'var(--accent)' }}>{money(sale.total_amount)}</span></div>
      {refN > 0 && <div>💵 Naqd qaytarib berildi: {money(refN)}</div>}
      {refK > 0 && <div>💳 Kartaga qaytarildi: {money(refK)}</div>}
      {fromDebt > 0 && <div>📒 Qarzdan ayirildi: {money(fromDebt)}</div>}
      {fromPend > 0 && <div>🚚 Kutilgan to'lovdan ayirildi: {money(fromPend)}</div>}
    </div>
  );
}

export default function SaleDeliveryInfo({ sale }) {
  // (2026-12-19) Qaytarish tafsiloti endi uzun matn emas — ReturnSummary
  // (qisqa hisob) + jadvalda chizilgan qatorlar (ReturnedRows).
  const offline = sale?.offline?.ref ? [`📴 Internetsiz sotilgan (${sale.offline.ref})`] : [];
  const moves = (sale?.customer_moves || []).map((m) => `👤 ${m.from_name || 'Mijozsiz'} → ${m.to_name}: ${when(m.at)} (${m.by})`);
  const pays = (sale?.payment_changes || []).map((m) => `💱 To'lovi o'zgartirildi: ${m.before} → ${m.after}, ${when(m.at)} (${m.by})`);
  const lines = [...offline, ...deliveryInfoLines(sale), ...moves, ...pays];
  return (
    <>
      {lines.length > 0 && (
        <div className="card" style={{ margin: '0 0 12px', padding: '10px 14px', borderColor: 'var(--blue)', borderWidth: 2, fontSize: 16, fontWeight: 700, lineHeight: 1.7 }}>
          {lines.map((l, i) => <div key={i}>{l}</div>)}
        </div>
      )}
      <ReturnSummary sale={sale} />
    </>
  );
}
