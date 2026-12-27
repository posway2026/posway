import { useEffect, useRef } from 'react';

// ---------------------------------------------------------------------
// (2026-12-22) SKANER — qidiruv maydonlari uchun.
//
// Skaner klaviatura kabi juda tez "yozadi". Shu tezlikdan taniladi va:
//   - maydon bosilmagan bo'lsa ham ishlaydi;
//   - eski yozuv O'RNIGA yangi kod qo'yiladi (kodlar ustma-ust yig'ilmaydi).
// Boshqa maydonga (masalan formadagi shtrix-kodga) skanerlansa, aralashmaydi.
// Kassaning o'z skaneri bor (Pos.jsx).
// ---------------------------------------------------------------------
const typing = (el) => el && (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'
  || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'file'].includes(el.type)));

export function useScanSearch(onCode, { modal = false } = {}) {
  const ref = useRef(null);
  const cb = useRef(onCode);
  cb.current = onCode;
  useEffect(() => {
    const touch = window.matchMedia?.('(pointer: coarse)').matches;
    const gap = touch ? 150 : 60;
    const avgMax = touch ? 70 : 35;
    let buf = '';
    let start = 0;
    let last = 0;
    let timer = null;
    const reset = () => { buf = ''; clearTimeout(timer); };
    const isScan = (min) => buf.length >= min && (last - start) / (buf.length - 1) <= avgMax;
    function fire() {
      const code = buf.trim();
      reset();
      cb.current(code);
      const el = ref.current;
      if (el && !touch) setTimeout(() => { el.focus(); el.select?.(); }, 0);
    }
    function onKey(e) {
      if (e.ctrlKey || e.altKey || e.metaKey) { reset(); return; }
      const el = ref.current;
      if (!el || !el.isConnected) return;
      const inside = e.target === el;
      if (!inside && (typing(e.target) || (!modal && document.querySelector('.modal-overlay')))) { reset(); return; }
      if (e.key === 'Enter' || e.code === 'NumpadEnter') {
        if (isScan(6) && performance.now() - last <= 200) {
          e.preventDefault();
          e.stopImmediatePropagation();
          fire();
        } else reset();
        return;
      }
      if (e.key === 'Shift' || e.key === 'CapsLock') return;
      if (!e.key || e.key.length !== 1) { reset(); return; }
      const now = performance.now();
      if (buf && now - last > gap) buf = '';
      if (!buf) start = now;
      buf += e.key;
      last = now;
      // Ba'zi skanerlar oxirida Enter yubormaydi.
      clearTimeout(timer);
      timer = setTimeout(() => { if (isScan(8) && /^\d+$/.test(buf)) fire(); }, 220);
    }
    window.addEventListener('keydown', onKey, true);
    return () => { clearTimeout(timer); window.removeEventListener('keydown', onKey, true); };
  }, [modal]);
  ref.scan = (code) => cb.current(code); // telefon kamerasi ham shu yo'ldan
  return ref;
}

// (2026-12-27) AQSh kodini (UPC) skanerning biri 12 xonali, boshqasi oldiga 0
// qo'yib 13 xonali beradi — ikkalasi bitta kod.
export const plainCode = (c) => { const t = String(c ?? '').trim(); return /^0\d{12}$/.test(t) ? t.slice(1) : t; };
export const hasCode = (codes, code) => { const k = plainCode(code); return !!k && codes.some((c) => plainCode(c) === k); };
