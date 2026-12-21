import { useEffect, useRef } from 'react';
import { uiZoom } from './theme.js';

// (2026-12-18) Excel ko'rinishi: tepada qotib turadigan qatorning haqiqiy
// balandligini o'lchab, jadval ustun nomlarini aynan uning ostiga qo'yadi
// (qator ikki qatorga tushsa ham ustun nomlari yopilib qolmaydi).
export function useXlHead() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const set = () => document.documentElement.style.setProperty('--xl-head-h', `${Math.round(el.getBoundingClientRect().height / uiZoom())}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return ref;
}
