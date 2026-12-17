import React from 'react';

// ---------------------------------------------------------------------
// (2026-12-16) DAVR TANLASH: Bugun / Kecha / Shu oy / Hammasi / aniq sana.
// Davr: { key, from, to } — from/to "2026-12-16" ko'rinishida, bo'sh = cheksiz.
// ---------------------------------------------------------------------

const LABELS = { today: 'Bugun', yesterday: 'Kecha', month: '📅 Shu oy', all: 'Hammasi', range: '🗓 Sana tanlash' };

export function localDay(value = new Date()) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const niceDay = (s) => String(s || '').split('-').reverse().join('.');

export function makePeriod(key) {
  const now = new Date();
  const today = localDay(now);
  if (key === 'today') return { key, from: today, to: today };
  if (key === 'yesterday') {
    const y = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
    return { key, from: y, to: y };
  }
  if (key === 'month') return { key, from: `${today.slice(0, 8)}01`, to: localDay(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
  return { key: 'all', from: '', to: '' };
}

export function inPeriod(p, value) {
  if (!p.from && !p.to) return true;
  const day = localDay(value);
  return !!day && (!p.from || day >= p.from) && (!p.to || day <= p.to);
}

export function periodText(p) {
  if (p.key === 'all' || (!p.from && !p.to)) return 'hammasi';
  if (p.from === p.to) return niceDay(p.from);
  return `${p.from ? niceDay(p.from) : 'boshidan'} – ${p.to ? niceDay(p.to) : 'bugungacha'}`;
}

export default function PeriodPicker({ value, onChange, options = ['today', 'yesterday', 'month', 'range'] }) {
  function pick(k) {
    if (k !== 'range') { onChange(makePeriod(k)); return; }
    const today = localDay();
    onChange({ key: 'range', from: value.from || `${today.slice(0, 8)}01`, to: value.to && value.to < today ? value.to : today });
  }
  // "Dan" "Gacha"dan keyin tanlansa — ikkinchisi ham shu kunga suriladi.
  function setFrom(from) {
    if (from) onChange({ key: 'range', from, to: value.to && value.to < from ? from : value.to });
  }
  function setTo(to) {
    if (to) onChange({ key: 'range', to, from: value.from && value.from > to ? to : value.from });
  }
  return (
    <div className="period">
      <div className="period-btns">
        {options.map((k) => <button key={k} type="button" aria-pressed={value.key === k} className={`btn ${value.key === k ? '' : 'secondary'}`} onClick={() => pick(k)}>{LABELS[k]}</button>)}
      </div>
      {value.key === 'range' && (
        <div className="period-range">
          <label>Qaysi kundan<input type="date" value={value.from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>Qaysi kungacha<input type="date" value={value.to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
      )}
    </div>
  );
}
