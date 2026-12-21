import { branchKey } from '../lib/branch.js';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { isAlertSoundOn, playAlertSound } from './BotOrderAlerts.jsx';

// ---------------------------------------------------------------------
// (2026-12-14) KUTILAYOTGAN KIRIM BILDIRISHNOMASI.
//
// Claude/ChatGPT orqali telefondan yuborilgan kirim Posway'ga tushganda —
// qaysi sahifa ochiq bo'lsa ham o'ng yuqorida katta xabar + «ding-dong»
// ovozi, menyudagi «📥 Kutilayotgan kirimlar» yonida qizil raqam.
// 1 kun tasdiqlanmay tursa — har kuni bir marta eslatma xabari.
// Ovoz bot buyurtmalari bilan bir xil sozlama (shu kompyuterda o'chirsa bo'ladi).
// ---------------------------------------------------------------------

const SEEN_KEY = branchKey('posway_pendingkirim_seen');
const POLL_MS = 20000;
const TOAST_MS = 120000;

function money(n) {
  return `${Math.round(Number(n) || 0).toLocaleString('ru-RU').replace(/ /g, ' ')} so'm`;
}

export default function KirimAlerts({ enabled, onCount }) {
  const navigate = useNavigate();
  const [toasts, setToasts] = useState([]);
  const timers = useRef({});

  useEffect(() => {
    if (!enabled) return undefined;
    let stopped = false;

    async function check() {
      let r;
      try {
        r = await api.pendingKirimAlerts();
      } catch {
        return;
      }
      if (stopped) return;
      onCount?.(Number(r.count || 0));
      let seen = null;
      try {
        seen = localStorage.getItem(SEEN_KEY);
      } catch {
        seen = null;
      }
      // Birinchi marta: hozirgacha bo'lganlar "ko'rilgan" — eski xabarlar chiqmaydi
      // (menyudagi raqam baribir ko'rinib turadi).
      if (!seen) {
        try {
          localStorage.setItem(SEEN_KEY, r.server_time);
        } catch {
          // e'tiborsiz
        }
        return;
      }
      const fresh = (r.events || []).filter((e) => Date.parse(e.at) > Date.parse(seen) && !(e.kind !== 'old' && (window.__poswayOwnKirims || []).includes(Number(e.id))));
      if (fresh.length === 0) return;
      try {
        localStorage.setItem(SEEN_KEY, fresh[fresh.length - 1].at);
      } catch {
        // e'tiborsiz
      }
      setToasts((prev) => [...prev.filter((t) => !fresh.some((f) => f.id === t.id)), ...fresh].slice(-3));
      for (const f of fresh) {
        clearTimeout(timers.current[f.key]);
        timers.current[f.key] = setTimeout(() => setToasts((prev) => prev.filter((t) => t.key !== f.key)), TOAST_MS);
      }
      if (isAlertSoundOn()) playAlertSound();
    }

    check();
    const t = setInterval(check, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('posway-pendingkirims-changed', check);
    return () => {
      stopped = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('posway-pendingkirims-changed', check);
    };
  }, [enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  function close(key) {
    clearTimeout(timers.current[key]);
    setToasts((prev) => prev.filter((t) => t.key !== key));
  }

  if (toasts.length === 0) return null;
  return (
    <div className="botorder-toasts kirim-toasts">
      {toasts.map((t) => (
        <div
          key={t.key}
          className={`botorder-toast ${t.kind === 'old' ? 'is-alarm' : 'is-kirim'}`}
          role="button"
          tabIndex={0}
          onClick={() => {
            close(t.key);
            navigate(`/kutilayotgan-kirimlar?ochish=${t.id}`);
          }}
        >
          <div className="botorder-toast-head">
            <span>{t.kind === 'old' ? '⏰ Kirim hali tasdiqlanmagan' : '📥 Yangi kutilayotgan kirim'} #{t.id}</span>
            <button type="button" className="botorder-toast-x" title="Yopish" onClick={(e) => { e.stopPropagation(); close(t.key); }}>✕</button>
          </div>
          <div className="botorder-toast-body">
            🏭 {t.supplier_name} — {t.items} xil mahsulot, {money(t.total)}
          </div>
          <div className="botorder-toast-foot">
            {t.kind === 'old' ? "1 kundan beri kutyapti — tekshirib saqlang yoki bekor qiling" : 'Telefondan (AI orqali) yuborildi — tekshirib saqlang'}
            {' · bosing →'}
          </div>
        </div>
      ))}
    </div>
  );
}
