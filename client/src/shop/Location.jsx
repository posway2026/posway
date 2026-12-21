import { useState } from 'react';
import { tg } from './shopApi.js';

// Lokatsiya: avval Telegram'niki (yangi ilovalarda), bo'lmasa telefonning o'ziniki.
function locate() {
  const m = tg()?.LocationManager;
  const phone = () => new Promise((ok, no) => {
    if (!navigator.geolocation) { no(new Error()); return; }
    navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), no, { enableHighAccuracy: true, timeout: 15000 });
  });
  if (!m?.getLocation || !tg().isVersionAtLeast?.('8.0')) return phone();
  return new Promise((ok, no) => {
    const get = () => {
      if (!m.isLocationAvailable) { phone().then(ok, no); return; }
      m.getLocation((l) => (l ? ok({ lat: l.latitude, lng: l.longitude }) : no(new Error())));
    };
    if (m.isInited) get(); else m.init(get);
  });
}

export default function Location({ point, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function take() {
    setBusy(true);
    setError('');
    try { onChange(await locate()); } catch { setError("Lokatsiya olinmadi. Telefonda joylashuvni yoqing va ruxsat bering, yoki manzilni yozing."); }
    setBusy(false);
  }
  return (
    <div className="loc">
      {point && <a className="link" href={`https://maps.google.com/?q=${point.lat},${point.lng}`} target="_blank" rel="noreferrer">Lokatsiya belgilangan</a>}
      <button type="button" className="b b--plain b--s" disabled={busy} onClick={take}>{busy ? 'Aniqlanmoqda…' : point ? 'Yangilash' : 'Lokatsiyamni qo\'shish'}</button>
      {point && <button type="button" className="link link--red" onClick={() => onChange(null)}>Olib tashlash</button>}
      {error && <p className="err">{error}</p>}
    </div>
  );
}
