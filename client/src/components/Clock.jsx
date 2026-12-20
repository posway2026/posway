import React, { useEffect, useState } from 'react';

// ---------------------------------------------------------------------
// SOAT — Toshkent vaqti bo'yicha, har soniyada yangilanadi, internetsiz
// ham ishlaydi. To'liq ekran rejimida Windows soati yashirinib qolgani
// uchun kassada vaqt shu yerdan ko'rinib turadi.
//   <BigClock />  — Bosh sahifa, o'ng tepada katta soat + sana
//   <MiniClock /> — chap menyuda, har sahifada kichik soat
// ---------------------------------------------------------------------

const TZ = 'Asia/Tashkent';
const WEEKDAYS = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

function partsOf(d) {
  try {
    const f = new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit',
      year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour12: false,
    }).formatToParts(d);
    const get = (t) => f.find((p) => p.type === t)?.value;
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
    return {
      hh: get('hour') === '24' ? '00' : get('hour'),
      mm: get('minute'),
      ss: get('second'),
      day: Number(get('day')),
      month: Number(get('month')) - 1,
      year: Number(get('year')),
      weekday: wd >= 0 ? wd : d.getDay(),
    };
  } catch {
    const p = (x) => String(x).padStart(2, '0');
    return { hh: p(d.getHours()), mm: p(d.getMinutes()), ss: p(d.getSeconds()), day: d.getDate(), month: d.getMonth(), year: d.getFullYear(), weekday: d.getDay() };
  }
}

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // Soniya chegarasiga moslab yangilaymiz — raqamlar "sakrab" ketmasin.
    let timer;
    const tick = () => {
      setNow(new Date());
      timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
    };
    timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
    return () => clearTimeout(timer);
  }, []);
  return now;
}

export function BigClock() {
  const t = partsOf(useNow());
  return (
    <div className="big-clock" aria-label={`Soat ${t.hh}:${t.mm}`}>
      <div className="big-clock-time">
        <span>{t.hh}</span>
        <span className={`big-clock-colon ${Number(t.ss) % 2 ? 'dim' : ''}`}>:</span>
        <span>{t.mm}</span>
        <span className="big-clock-sec">{t.ss}</span>
      </div>
      <div className="big-clock-date">
        {WEEKDAYS[t.weekday]}, {t.day} {MONTHS[t.month]} {t.year}
      </div>
    </div>
  );
}

export function MiniClock() {
  const t = partsOf(useNow());
  return (
    <div className="mini-clock" title={`${WEEKDAYS[t.weekday]}, ${t.day} ${MONTHS[t.month]} ${t.year}`}>
      <span className="mini-clock-icon">🕒</span>
      <span className="mini-clock-time">{t.hh}:{t.mm}</span>
      <span className="mini-clock-date">{t.day} {MONTHS[t.month]}</span>
    </div>
  );
}

// (2026-12-20) Kassa, kichik ekranli kompyuter: menyu qatorida ixcham soat.
export function CompactClock() {
  const t = partsOf(useNow());
  return (
    <span className="compact-clock" title={`${WEEKDAYS[t.weekday]}, ${t.day} ${MONTHS[t.month]} ${t.year}`}>
      <span className="compact-clock-time">{t.hh}:{t.mm}</span>
      <span className="compact-clock-sec">{t.ss}</span>
      <span className="compact-clock-date">{WEEKDAYS[t.weekday].slice(0, 3)}, {t.day} {MONTHS[t.month].slice(0, 3)}</span>
    </span>
  );
}
