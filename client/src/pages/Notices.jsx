import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import PeriodPicker, { makePeriod, inPeriod } from '../components/PeriodPicker.jsx';
import Eslatmalar from '../components/Eslatmalar.jsx';
import { useXlHead } from '../lib/xlHead.js';

// (2026-12-29) Bildirishnomalar tarixi: egasiga borgan hamma xabar shu yerda qoladi.
const PAGE = 50;
const KINDS = [['', '🔔 Hamma turdagi'], ['eslatma', '📌 Eslatmalar'], ['limit', '⚠️ Limitlar'], ['ombor', '📦 Kam qolgan'], ['qarz', '📞 Qarz muddati'], ['xavfsizlik', '🔐 Xavfsizlik'], ['xabar', '🔔 Boshqa']];

export default function Notices() {
  const headRef = useXlHead();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [period, setPeriod] = useState(() => makePeriod('month'));
  const [limit, setLimit] = useState(PAGE);
  const load = () => api.notices().then((r) => { setRows(r); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useEffect(() => setLimit(PAGE), [q, kind, period]);
  const words = q.trim().toLowerCase();
  const list = (rows || []).filter((r) => (!kind || r.kind === kind) && inPeriod(period, r.at) && (!words || r.text.toLowerCase().includes(words)));
  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={headRef}>
        <h2 style={{ margin: 0 }}>Bildirishnomalar</h2>
        <button type="button" className="btn secondary" onClick={load}>🔄 Yangilash</button>
        <div className="xl-filters">
          <input className="xl-search" type="search" placeholder="🔍 Xabar ichidan qidirish" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={kind} aria-label="Xabar turi" onChange={(e) => setKind(e.target.value)}>{KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
          <PeriodPicker value={period} onChange={setPeriod} options={['today', 'month', 'all', 'range']} />
        </div>
      </div>
      <Eslatmalar onChange={load} />
      {error && <div className="card" role="alert" style={{ color: 'var(--red)', fontWeight: 700 }}>❌ {error}</div>}
      {!rows && !error && <div className="card">Yuklanmoqda...</div>}
      {rows && (
        <div className="card notice-list">
          {list.length === 0 && <p style={{ color: 'var(--text-dim)', margin: 0 }}>{rows.length ? "Bunday xabar yo'q" : "Hali xabar yo'q. Yangi xabarlar shu yerda qoladi."}</p>}
          {list.slice(0, limit).map((r) => (
            <div key={r.id} className={`notice-row${r.kind === 'limit' ? ' is-limit' : ''}`}>
              <time>{new Date(r.at).toLocaleString('uz-UZ', { dateStyle: 'short', timeStyle: 'short' })}</time>
              <div>{r.text}</div>
            </div>
          ))}
          {list.length > limit && <button type="button" className="btn secondary" style={{ marginTop: 12 }} onClick={() => setLimit(limit + PAGE)}>Yana ko'rsatish ({list.length - limit} ta qoldi)</button>}
        </div>
      )}
    </div>
  );
}
