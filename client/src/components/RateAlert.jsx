import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { som } from '../lib/som.js';

// (2026-12-22) Markaziy bank kursi Posway'dagidan farq qilsa — bitta qator.
// O'zi o'zgartirmaydi. Tannarxi dollarda yozilgan mol bo'lmasa chiqmaydi.
export default function RateAlert() {
  const [r, setR] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    const load = () => api.getCbuRate().then(setR).catch(() => {});
    load();
    const t = setInterval(load, 60 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  if (msg) {
    return (
      <div className="pay-alerts" role="status">
        <div className="pay-alert-row"><span>{msg}</span><button type="button" className="btn secondary" onClick={() => setMsg('')}>Yopish</button></div>
      </div>
    );
  }
  if (!r?.offer) return null;

  async function act(fn, done) {
    setBusy(true);
    try {
      const out = await fn();
      setR(null);
      setMsg(done(out));
    } catch (e) { alert(e.message); }
    setBusy(false);
  }
  const apply = () => {
    if (!window.confirm(`Dollar kursi ${som(r.rate)} dan ${som(r.cbu.rate)} ga o'zgarsinmi?\n\nTannarxi dollarda yozilgan ${r.usd_products} ta mahsulotning tannarxi qayta hisoblanadi. Sotish narxi o'zgarmaydi.`)) return;
    act(() => api.setUsdRate(r.cbu.rate), (x) => `✅ Kurs ${som(r.cbu.rate)} bo'ldi. ${(x.changed || []).length} ta mahsulot narxini Sozlamalar → Dollar kursi'da ko'rib chiqing.`);
  };
  return (
    <div className="pay-alerts" role="alert">
      <div className="pay-alert-row">
        <span>🏦 Markaziy bankda 1$ = {som(r.cbu.rate)}, Posway'da {som(r.rate)}. O'zgartiraymi?</span>
        <span style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={apply}>O'zgartirish</button>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => act(() => api.skipCbuRate(r.cbu.rate), () => '')}>Kerak emas</button>
        </span>
      </div>
    </div>
  );
}
