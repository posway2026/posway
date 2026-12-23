import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import PeriodPicker, { makePeriod, niceDay, localDay } from './PeriodPicker.jsx';

// ---------------------------------------------------------------------
// (2026-12-16) XODIMLAR — ISH VAQTI: kim qachon keldi, qachon ketdi va
// nima qildi. Faqat do'kon egasi ko'radi. Hisobi: server/lib/staffLog.js
// ---------------------------------------------------------------------

// Tur → [belgi, nomi, summasi jamlanadimi].
const KINDS = {
  sotuv: ['🛒', 'Sotuv', true],
  qaytarish: ['↩️', 'Qaytarish', true],
  tolov: ['🚚', "Dastavka to'lovi"],
  qarz_olindi: ['💵', 'Qarz olindi', true],
  eski_qarz: ['📒', 'Eski qarz yozdi', true],
  qarz_yopish: ['📕', 'Qarzni yopdi', true],
  kirim: ['📥', 'Mahsulot kirimi', true],
  kirim_tuzatish: ['✏️', 'Kirimni tuzatdi'],
  taminotchi: ['🏭', "Ta'minotchiga to'lov", true],
  kassa: ['💸', 'Kassa yozuvi', true],
  kassa_yopish: ['🔒', 'Kassani yopdi'],
  mahsulot: ['📦', 'Mahsulot'],
  qoldiq: ['⚖️', 'Qoldiqni tuzatdi'],
  kochirish: ['⇄', "Ko'chirdi"],
  filial: ['🚚', 'Filiallararo mahsulot'],
  mijoz: ['👥', 'Mijoz'],
  ochirish: ['🗑️', "O'chirdi"],
};
const meta = (k) => KINDS[k] || ['•', k];
const money = (n) => `${Math.round(Number(n || 0)).toLocaleString('uz-UZ')} so'm`;
const time = (iso) => new Date(iso).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', hour12: false });
const WEEK = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];

function DayRow({ userId, d }) {
  const [log, setLog] = useState(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const counts = Object.entries(d.counts);

  async function toggle() {
    if (open) { setOpen(false); return; }
    setOpen(true);
    setError('');
    try {
      setLog(await api.staffDay(userId, d.day));
    } catch (e) {
      setError(e.message);
    }
  }

  const weekday = WEEK[new Date(`${d.day}T12:00:00`).getDay()];
  return (
    <div className={`shift${open ? ' is-open' : ''}`}>
      <div className="shift-top">
        <div className="shift-day">{d.day === localDay() ? 'Bugun' : niceDay(d.day)}<small>{weekday}</small></div>
        <div className="shift-time"><small>Keldi</small><b>{time(d.first)}</b></div>
        <div className="shift-time">
          {d.here ? <><small>Hozir</small><b className="is-here">Ishda</b></>
            : d.out ? <><small>Ketdi</small><b>{time(d.out)}</b></>
              : <><small>Oxirgi harakati</small><b>{time(d.last)}</b></>}
        </div>
        {counts.length > 0
          ? <button type="button" className="btn secondary" aria-expanded={open} onClick={toggle}>{open ? 'Yopish' : 'Nima qildi?'}</button>
          : <span className="shift-none">Hech narsa yozmagan</span>}
      </div>
      {counts.length > 0 && (
        <div className="shift-chips">
          {counts.map(([k, c]) => <span key={k} className={k === 'ochirish' ? 'is-red' : ''}>{meta(k)[0]} {meta(k)[1]}: <b>{c.n} ta</b>{meta(k)[2] && c.sum > 0 ? ` · ${money(c.sum)}` : ''}</span>)}
        </div>
      )}
      {open && (
        <div className="shift-log">
          {error ? <div style={{ color: 'var(--red)' }}>❌ {error}</div> : !log ? 'Yuklanmoqda...' : log.map((e, i) => (
            <div key={`${e.at}-${i}`} className={e.kind === 'ochirish' ? 'is-red' : ''}>
              <time>{time(e.at)}</time>
              <span><b>{meta(e.kind)[0]} {meta(e.kind)[1]}</b>{e.text ? ` — ${e.text}` : ''}</span>
              {e.amount > 0 && <b className="shift-sum">{money(e.amount)}</b>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function StaffActivity() {
  const [period, setPeriod] = useState(() => makePeriod('today'));
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    const load = () => api.staffReport(period.from, period.to)
      .then((r) => { if (alive) { setRows(r); setError(''); } })
      .catch((e) => { if (alive) setError(e.message); });
    load();
    const t = setInterval(load, 60000);
    return () => { alive = false; clearInterval(t); };
  }, [period.from, period.to]);

  return (
    <div>
      <PeriodPicker value={period} onChange={setPeriod} />
      {error && <div className="card" style={{ color: 'var(--red)', fontWeight: 800 }}>❌ {error}</div>}
      {!rows && !error && <div className="card">Yuklanmoqda...</div>}
      {rows?.map((u) => (
        <div key={u.id} className="card shift-card">
          <h3>👤 {u.full_name}{!u.active && <span className="badge red" style={{ marginLeft: 8 }}>Bloklangan</span>}</h3>
          {u.days.length === 0
            ? <div className="shift-none">Bu kunlarda Posway'ga kirmagan</div>
            : u.days.map((d) => <DayRow key={d.day} userId={u.id} d={d} />)}
        </div>
      ))}
      <div className="card shift-help">
        «Keldi» — o'sha kuni Posway'ga birinchi tekkan vaqti. «Ketdi» — 🚪 Chiqish bosilgan vaqt; bosilmasa, oxirgi harakati ko'rinadi.
        Har kim o'z logini bilan kirsin: ikki kishi bitta logindan foydalansa, vaqt va ishlar bitta odamga yoziladi.
      </div>
    </div>
  );
}
