import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { setOemCache } from '../lib/oem.js';

// (2026-12-22) Mahsulot kodi (OEM / Artikul) — kerak bo'lmagan biznesda o'chiriladi.
export default function OemSettings() {
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { api.getOem().then(setF).catch((e) => setMsg('❌ ' + e.message)); }, []);
  async function save(next) {
    setMsg('');
    try { const r = await api.saveOem(next); setF(r); setOemCache(r); setMsg('✅ Saqlandi'); } catch (e) { setMsg('❌ ' + e.message); }
  }
  return (
    <div className="card" style={{ maxWidth: 720, marginTop: 14 }}>
      <h3 style={{ marginTop: 0 }}>🔩 Mahsulot kodi</h3>
      <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 12 }}>
        Zavod kodi (masalan 52054251). Mahsulotga yozib qo'yilsa, kassada shu kod bilan ham topiladi. Kod ishlatilmaydigan biznesda o'chirib qo'ying.
      </div>
      {f && (
        <form onSubmit={(e) => { e.preventDefault(); save(f); }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, marginBottom: 12 }}>
            <input type="checkbox" style={{ width: 'auto', minHeight: 0 }} checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} />
            Kod ishlatilsin
          </label>
          {f.enabled && (
            <div className="form-row">
              <label>Nomi (OEM kodi, Artikul...)</label>
              <input value={f.label} maxLength={30} onChange={(e) => setF({ ...f, label: e.target.value })} />
            </div>
          )}
          <button className="btn">Saqlash</button>
        </form>
      )}
      {msg && <div style={{ marginTop: 10 }}>{msg}</div>}
    </div>
  );
}
