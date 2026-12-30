import { useEffect, useState } from 'react';
import { api } from '../api.js';

// (2026-12-30) Eslatmalar: shu yerda yoki Claude/ChatGPT orqali ovoz bilan yoziladi,
// bajarilguncha turadi. Hech narsani o'zgartirmaydi.
const when = (v) => new Date(v).toLocaleString('uz-UZ', { dateStyle: 'short', timeStyle: 'short' });

export default function Eslatmalar({ onChange }) {
  const [rows, setRows] = useState(null);
  const [text, setText] = useState('');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const load = () => api.eslatmalar().then(setRows).catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);
  async function run(fn) {
    if (busy) return;
    setBusy(true); setError('');
    try { setRows(await fn()); window.dispatchEvent(new Event('posway:eslatma')); onChange?.(); return true; } catch (e) { setError(e.message); return false; } finally { setBusy(false); }
  }
  return (
    <div className="card esl">
      <h3 style={{ marginTop: 0 }}>📌 Eslatmalar{rows?.length ? ` (${rows.length})` : ''}</h3>
      <form className="esl-add" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.addEslatma({ text, due: due.replace('T', ' ') }))) { setText(''); setDue(''); } }}>
        <input value={text} maxLength={1000} aria-label="Eslatma matni" placeholder="Masalan: Damas oyna narxini 380 000 qilish" onChange={(e) => setText(e.target.value)} />
        <input type="datetime-local" value={due} aria-label="Qachon eslatilsin" title="Qachon eslatilsin (yozmasa ham bo'ladi)" onChange={(e) => setDue(e.target.value)} />
        <button className="btn" disabled={busy || text.trim().length < 2}>➕ Qo'shish</button>
      </form>
      {error && <p role="alert" style={{ color: 'var(--red)', fontWeight: 700 }}>❌ {error}</p>}
      {rows?.length === 0 && <p style={{ color: 'var(--text-dim)', margin: 0 }}>Bajarilmagan eslatma yo'q.</p>}
      {(rows || []).map((r) => (
        <div key={r.id} className={`esl-row${r.late ? ' is-late' : ''}`}>
          <div>
            <b>{r.text}</b>
            {r.due && <span className="esl-due">⏰ {when(r.due)}</span>}
            <small>{when(r.at)}{r.by && ` · ${r.by}`}{r.source && ` · ${r.source}`}</small>
          </div>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => run(() => api.doneEslatma(r.id))}>✅ Bajarildi</button>
        </div>
      ))}
    </div>
  );
}
