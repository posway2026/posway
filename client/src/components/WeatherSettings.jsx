import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { HOLIDAYS, holidayEnabled, setHolidayEnabled } from '../lib/bayram.js';
import { weatherOn, setWeatherOn, kindText, kindIcon, tempText } from '../lib/weather.js';

export default function WeatherSettings() {
  const { user } = useAuth();
  const [on, setOn] = useState(weatherOn());
  const [fest, setFest] = useState(holidayEnabled());
  const [cities, setCities] = useState([]);
  const [w, setW] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { Promise.all([api.weatherCities(), api.weather()]).then(([c, r]) => { setCities(c); setW(r); }).catch((e) => setError(e.message)); }, []);
  return (
    <div className="card" style={{ maxWidth: 720 }}>
      <label className="ws-check"><input type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); setWeatherOn(e.target.checked); }} /> Kassa tepasida ob-havo ko'rinsin</label>
      <p style={{ color: 'var(--text-dim)' }}>Qor, yomg'ir, quyosh va oy haqiqiy ob-havoga qarab chiqadi. Savatga mahsulot tushsa, to'xtab turadi. Bu belgi faqat shu kompyuterga tegishli.</p>
      <label className="ws-check"><input type="checkbox" checked={fest} onChange={(e) => { setFest(e.target.checked); setHolidayEnabled(e.target.checked); }} /> Bayramlarda bezak va tabrik chiqsin</label>
      <p style={{ color: 'var(--text-dim)' }}>{HOLIDAYS.map((h) => h.name).join(', ')}. Bu belgi ham faqat shu kompyuterga tegishli.</p>
      <div className="form-row"><label htmlFor="wx-city">Do'kon shahri</label>
        <select id="wx-city" disabled={user.role !== 'admin' || !w} value={w?.city || ''} onChange={(e) => { setError(''); api.saveWeatherCity(e.target.value).then(setW).catch((x) => setError(x.message)); }}>{cities.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select>
      </div>
      {user.role !== 'admin' && <p style={{ color: 'var(--text-dim)' }}>Shaharni admin o'zgartiradi.</p>}
      {error && <p style={{ color: 'var(--red)' }}>{error}</p>}
      {w && <p style={{ fontSize: 18, fontWeight: 700 }}>{w.now ? `Hozir: ${kindIcon(w.now)} ${tempText(w.now.temp)}, ${kindText(w.now)}` : "Hozir ob-havo olinmadi, birozdan keyin o'zi qayta urinadi."}</p>}
      <p style={{ color: 'var(--text-dim)', fontSize: 14, marginBottom: 0 }}>Ma'lumot: <a href="https://api.met.no" target="_blank" rel="noreferrer">MET Norway</a> (CC BY 4.0)</p>
    </div>
  );
}
