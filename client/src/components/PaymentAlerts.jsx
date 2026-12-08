import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import SettleDeliveryModal from './SettleDeliveryModal.jsx';

// ---------------------------------------------------------------------
// (2026-12-08) DASTAVKA TO'LOVI — ogohlantirish.
//
// Mijoz botda to'lov usulini tanlagan (naqd / karta + chek rasmi / nasiya),
// lekin Posway'da to'lov hali belgilanmagan bo'lsa — har sahifaning tepasida
// sariq blok turadi. «To'lovni belgilash» bosilib saqlanmaguncha yo'qolmaydi.
// Har 30 soniyada yangilanadi.
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

function fmtDay(ymd) {
  if (!ymd) return '';
  const [y, m, d] = String(ymd).split('-');
  return `${d}.${m}.${y}`;
}

export function payChoiceText(cp) {
  if (!cp) return '';
  if (cp.method === 'naqd') return '💵 Naqd to\'laydi';
  if (cp.method === 'nasiya') return `📒 Nasiya so'radi${cp.days ? ` — ${cp.days} kun (${fmtDay(cp.due_date)})` : ''}`;
  if (cp.method === 'karta') {
    if (cp.status === 'receipt_sent') return '💳 Karta — CHEK RASMI KELDI, tekshiring';
    if (cp.status === 'rejected') return '💳 Karta — «pul kelmadi» deyilgan';
    return '💳 Karta tanladi — chek rasmi kutilmoqda';
  }
  return cp.method;
}

export function PayChoiceBadge({ cp }) {
  if (!cp) return null;
  const cls = cp.status === 'receipt_sent' ? 'urgent' : cp.status === 'rejected' ? 'bad' : '';
  return <span className={`pay-choice ${cls}`}>🤖 {payChoiceText(cp)}</span>;
}

export default function PaymentAlerts() {
  const [rows, setRows] = useState([]);
  const [settle, setSettle] = useState(null);

  function load() {
    api.listPendingSales()
      .then((list) => setRows((list || []).filter((s) => s.customer_payment && s.customer_payment.status !== 'settled')))
      .catch(() => {});
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    window.addEventListener('posway:sales-changed', onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('posway:sales-changed', onFocus);
    };
  }, []);

  if (rows.length === 0 && !settle) return null;
  return (
    <>
      {rows.length > 0 && (
        <div className="pay-alerts" role="alert">
          <div className="pay-alerts-title">🔔 Dastavka to'lovi — mijoz botda tanladi ({rows.length} ta)</div>
          {rows.map((s) => (
            <div key={s.id} className="pay-alert-row">
              <span>
                Chek #{s.id}{s.customer_name ? ` — ${s.customer_name}` : ''} · {money(s.pending_amount)} · <PayChoiceBadge cp={s.customer_payment} />
              </span>
              <button type="button" className="btn" onClick={() => setSettle(s)}>💰 To'lovni belgilash</button>
            </div>
          ))}
        </div>
      )}
      {settle && (
        <SettleDeliveryModal
          sale={settle}
          onClose={() => setSettle(null)}
          onDone={() => { setSettle(null); load(); }}
        />
      )}
    </>
  );
}
