import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import { niceDay } from './PeriodPicker.jsx';

// (2026-12-16) Server to'lovi yaqin (3 kun) yoki karta muddati tugayapti
// (2 oy) — har sahifaning tepasida, faqat do'kon egasiga.
export const CHANGED = 'posway:server-payment';

export default function ServerPaymentAlert() {
  const navigate = useNavigate();
  const location = useLocation();
  const [st, setSt] = useState(null);

  useEffect(() => {
    const load = () => api.serverPayment().then(setSt).catch(() => {});
    load();
    const t = setInterval(load, 30 * 60 * 1000);
    window.addEventListener(CHANGED, load);
    return () => { clearInterval(t); window.removeEventListener(CHANGED, load); };
  }, []);

  // Bo'limning o'zida turganda takrorlanmaydi.
  if (!st?.settings || (location.pathname === '/sozlamalar' && location.search.includes('bolim=server'))) return null;
  const { pay, card, settings: s } = st;
  if (!pay.due && !card?.show) return null;
  const open = () => navigate('/sozlamalar?bolim=server');
  return (
    <div className="pay-alerts" role="alert">
      {pay.due && (
        <div className="pay-alert-row">
          <span>🌐 Server to'lovi {pay.left > 0 ? `${pay.left} kundan keyin` : pay.left === 0 ? 'bugun' : `${-pay.left} kun oldin bo'lishi kerak edi`}: {s.currency === '$' ? `$${s.amount}` : `${s.amount.toLocaleString('uz-UZ')} so'm`}, {niceDay(s.next_date)}</span>
          <button type="button" className="btn" onClick={open}>Ochish</button>
        </div>
      )}
      {card?.show && (
        <div className="pay-alert-row">
          <span>💳 Server to'lovi kartasi: {card.expired ? "muddati o'tib ketgan" : `muddati ${card.left} kundan keyin tugaydi`} ({niceDay(card.end)})</span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={open}>Ochish</button>
            {!card.expired && <button type="button" className="btn secondary" onClick={() => api.serverCardSeen().then(setSt).catch(() => {})}>Bir haftadan keyin eslat</button>}
          </span>
        </div>
      )}
    </div>
  );
}
