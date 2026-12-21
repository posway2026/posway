import { branchKey } from '../lib/branch.js';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';

// ---------------------------------------------------------------------
// (2026-12-13) BOT BUYURTMASI BILDIRISHNOMASI.
//
// Posway'ning qaysi sahifasi ochiq bo'lsa ham, har 20 soniyada server
// so'raladi. Yangi hodisa bo'lsa (mijoz narx so'radi / mijoz «Ha» dedi):
//  - o'ng pastda katta xabar chiqadi (bosilsa — Bot buyurtmalari sahifasi);
//  - «ding-dong» ovozi chaladi (shu kompyuterda o'chirib qo'yish mumkin);
//  - menyudagi «🛍 Bot buyurtmalari» yonida qizil raqam — nechta kutyapti.
//
// Qaysi hodisa ko'rsatilgani shu kompyuterda eslab qolinadi — sahifa
// yangilansa, eski xabarlar qayta chiqmaydi.
// ---------------------------------------------------------------------

const SEEN_KEY = branchKey('posway_botorder_seen');
const SOUND_KEY = 'posway_botorder_sound';
const POLL_MS = 20000;
const TOAST_MS = 90000;

export function isAlertSoundOn() {
  try {
    return localStorage.getItem(SOUND_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setAlertSoundOn(on) {
  try {
    localStorage.setItem(SOUND_KEY, on ? '1' : '0');
  } catch {
    // e'tiborsiz
  }
}

let audioCtx = null;
function getCtx() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  return audioCtx;
}

// Brauzer ovozni faqat foydalanuvchi biror marta bosgandan keyin ruxsat
// beradi — birinchi bosishda ovoz tizimini "uyg'otib" qo'yamiz.
function unlockAudio() {
  const ctx = getCtx();
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}

// "Ding-dong" — ikki marta takrorlanadi.
export function playAlertSound() {
  const ctx = getCtx();
  if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  const now = ctx.currentTime + 0.05;
  const notes = [
    [880, 0], [660, 0.28],
    [880, 0.75], [660, 1.03],
  ];
  for (const [freq, t] of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + t);
    gain.gain.exponentialRampToValueAtTime(0.5, now + t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.45);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now + t);
    osc.stop(now + t + 0.5);
  }
}

// (2026-12-22) Posway yangilandi — bitta yumshoq, qisqa ovoz (buyurtma va xato
// ovozlaridan farq qiladi). Brauzer hali ruxsat bermagan bo'lsa — jim turadi.
export function playUpdateSound() {
  const ctx = getCtx();
  if (!ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime + 0.03;
  for (const [freq, t] of [[523, 0], [784, 0.14]]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + t);
    gain.gain.exponentialRampToValueAtTime(0.22, now + t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.5);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now + t);
    osc.stop(now + t + 0.55);
  }
}

// (2026-12-18) Kassada skanerlangan mol sotilmaydi (qolmagan / topilmadi) —
// yo'g'on, qattiq "bip-bip": bot buyurtmasi "ding-dong"idan aniq farq qiladi.
export function playErrorSound() {
  const ctx = getCtx();
  if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  const now = ctx.currentTime + 0.02;
  for (const t of [0, 0.3]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = 330;
    gain.gain.setValueAtTime(0.0001, now + t);
    gain.gain.exponentialRampToValueAtTime(0.4, now + t + 0.01);
    gain.gain.setValueAtTime(0.4, now + t + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.22);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now + t);
    osc.stop(now + t + 0.24);
  }
}

const TITLES = {
  confirmed: '✅ Yangi buyurtma',
  pricing: "💰 Narx so'ralmoqda",
  overdue: '⏰ Mijoz kelmadi',
  cancel_requested: '🛑 Mijoz bekor qilmoqchi',
  cart: '🛒 Savatda qolib ketdi',
  likes: '❤️ Mijoz yoqtirib qo\'ydi',
};

function pickupText(iso) {
  return iso ? new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
}

function money(n) {
  return `${Math.round(Number(n) || 0).toLocaleString('ru-RU').replace(/ /g, ' ')} so'm`;
}

export default function BotOrderAlerts({ enabled, onCount }) {
  const navigate = useNavigate();
  const [toasts, setToasts] = useState([]);
  const timers = useRef({});

  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    let stopped = false;

    async function check() {
      let r;
      try {
        r = await api.botOrderAlerts();
      } catch {
        return;
      }
      if (stopped) return;
      onCount?.(Number(r.pricing || 0) + Number(r.confirmed || 0));
      let seen = null;
      try {
        seen = localStorage.getItem(SEEN_KEY);
      } catch {
        seen = null;
      }
      // Birinchi marta: hozirgacha bo'lganlar "ko'rilgan" — eski xabarlar chiqmaydi.
      if (!seen) {
        try {
          localStorage.setItem(SEEN_KEY, r.server_time);
        } catch {
          // e'tiborsiz
        }
        return;
      }
      const fresh = (r.events || []).filter((e) => Date.parse(e.at) > Date.parse(seen));
      if (fresh.length === 0) return;
      try {
        localStorage.setItem(SEEN_KEY, fresh[fresh.length - 1].at);
      } catch {
        // e'tiborsiz
      }
      setToasts((prev) => [...prev.filter((t) => !fresh.some((f) => f.key === t.key)), ...fresh].slice(-4));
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
    window.addEventListener('posway-botorders-changed', check);
    return () => {
      stopped = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('posway-botorders-changed', check);
    };
  }, [enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  function close(key) {
    clearTimeout(timers.current[key]);
    setToasts((prev) => prev.filter((t) => t.key !== key));
  }

  if (toasts.length === 0) return null;
  return (
    <div className="botorder-toasts">
      {toasts.map((t) => (
        <div
          key={t.key}
          className={`botorder-toast ${t.kind === 'confirmed' ? 'is-ready' : t.kind === 'pricing' ? 'is-pricing' : 'is-alarm'}`}
          role="button"
          tabIndex={0}
          onClick={() => {
            // Shu buyurtmaning hamma xabarlari yopiladi.
            if (!t.id) { close(t.key); navigate('/onlayn-magazin?bolim=savat'); return; }
            toasts.filter((x) => x.id === t.id).forEach((x) => close(x.key));
            navigate(`/bot-buyurtmalar?ochish=${t.id}`);
          }}
        >
          <div className="botorder-toast-head">
            <span>{TITLES[t.kind] || 'Buyurtma'}{t.id ? ` #${t.id}` : ''}</span>
            <button type="button" className="botorder-toast-x" title="Yopish" onClick={(e) => { e.stopPropagation(); close(t.key); }}>✕</button>
          </div>
          <div className="botorder-toast-body">
            👤 {t.customer_name}{t.phone ? ` (${t.phone})` : ''} — {t.count} ta mahsulot{t.kind === 'likes' ? '' : `, ${money(t.amount)}`}
          </div>
          <div className="botorder-toast-foot">
            {t.kind === 'confirmed'
              ? (t.delivery_type === 'dastavka' ? '🚚 Dastavka — kassaga yuklab soting' : `🏪 O'zi olib ketadi${t.pickup_at ? ` (${pickupText(t.pickup_at)})` : ''} — yig'ib qo'ying`)
              : t.kind === 'overdue'
                ? `⏰ ${pickupText(t.pickup_at)} da olib ketishi kerak edi — mijozdan botda so'raldi`
                : t.kind === 'cancel_requested'
                  ? `🛑 Sabab: ${t.reason || '—'} — bekor qilishni tasdiqlang`
                  : 'Narxni shu yerda (Posway) yoki Telegram botda tasdiqlang'}
            {' · bosing →'}
          </div>
        </div>
      ))}
    </div>
  );
}
