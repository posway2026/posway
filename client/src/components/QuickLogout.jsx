import React, { useEffect, useRef, useState } from 'react';

// (2026-12-29) Kassada tez chiqish: tugma yoki F12 ikki marta bosilsa chiqadi.
// Birinchi bosishda qizarib turadi, 2 soniyada qayta bosilmasa o'z holiga qaytadi.
const WAIT = 2000;
export default function QuickLogout({ busy }) {
  const [armed, setArmed] = useState(false);
  const last = useRef(0);
  const press = useRef(null);
  press.current = () => {
    if (busy) return; // chek yozilmoqda
    if (last.current && performance.now() - last.current < WAIT) {
      last.current = 0;
      setArmed(false);
      window.dispatchEvent(new Event('posway:logout'));
      return;
    }
    last.current = performance.now();
    setArmed(true);
  };
  useEffect(() => {
    if (!armed) return undefined;
    const t = setTimeout(() => { last.current = 0; setArmed(false); }, WAIT);
    return () => clearTimeout(t);
  }, [armed]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'F12' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      e.preventDefault(); // brauzerning o'z oynasi ochilmasin
      if (!e.repeat) press.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  return (
    <button type="button" className={`quick-out${armed ? ' is-armed' : ''}`} onClick={() => press.current()}>
      <span className="quick-out__icon">🚪</span>
      <span>{armed ? 'Yana bosing' : 'Chiqish'}<small>F12 × 2</small></span>
    </button>
  );
}
