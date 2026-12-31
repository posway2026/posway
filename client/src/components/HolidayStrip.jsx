import { useEffect, useMemo, useRef, useState } from 'react';
import { holidayEnabled, holidayOn } from '../lib/bayram.js';

// (2026-12-31) Kassa tepasidagi bayram bezagi. Savatda mahsulot bo'lsa qimirlamaydi,
// do'kon nomi o'rnida ham tabrik chiqmaydi: sotuvga xalaqit bermaydi.

// [bayram, hozir tabrik ko'rinsinmi]: do'kon nomi va tabrik navbat bilan turadi.
export function useHoliday() {
  const [day, setDay] = useState(() => (holidayEnabled() ? holidayOn() : null));
  const [greet, setGreet] = useState(true);
  useEffect(() => {
    const t = setInterval(() => { const h = holidayEnabled() ? holidayOn() : null; setDay((d) => (d?.key === h?.key ? d : h)); }, 60000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!day) return undefined;
    const t = setInterval(() => setGreet((g) => !g), 8000);
    return () => clearInterval(t);
  }, [day]);
  return [day, greet];
}

const GAP = 46;
export default function HolidayStrip({ day, busy }) {
  const box = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const fit = () => setW(el.offsetWidth);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Ip to'lqini: har osilgan joy shu egri chiziqning ustida turadi.
  const pts = useMemo(() => {
    const n = Math.max(0, Math.floor(w / GAP));
    return Array.from({ length: n + 1 }, (_, i) => ({ x: i * GAP + (w - n * GAP) / 2, y: 4 + 7 * Math.abs(Math.sin((i * Math.PI) / 5)) }));
  }, [w]);
  if (!day.art) return null;
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join('');
  return (
    <div ref={box} className={`bayram${busy ? ' is-busy' : ''}`} aria-hidden="true">
      <svg width={w} height="36">
        {w > 0 && <path d={`M0 0L${line.slice(1)}L${w} 0`} fill="none" stroke="#2f4a3a" strokeWidth="1.6" />}
        {pts.map((p, i) => {
          const c = day.colors[i % day.colors.length];
          const style = { animationDelay: `${(i % 5) * 0.4}s`, color: c };
          if (day.art === 'chiroq') return <g key={i} className="b-lamp" style={style}><circle cx={p.x} cy={p.y + 11} r="11" fill={c} opacity="0.28" /><rect x={p.x - 2.5} y={p.y - 1} width="5" height="5" rx="1" fill="#2f4a3a" /><ellipse cx={p.x} cy={p.y + 11} rx="5" ry="7" fill={c} /></g>;
          if (day.art === 'bayroq') return <path key={i} d={`M${p.x - 11} ${p.y}h22l-11 20z`} fill={c} stroke="#7b8aa5" strokeWidth="0.8" />;
          return <text key={i} x={p.x} y={p.y + 20} fontSize="20" textAnchor="middle">{day.icons[i % day.icons.length]}</text>;
        })}
      </svg>
    </div>
  );
}
