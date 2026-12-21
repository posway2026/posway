import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { queueChanged } from '../lib/printHold.js';
import { isOnline } from '../lib/net.js';

// (2026-12-22) NAVBATDAGI CHEKLAR — vaqtida chiqmay qolgan chek va etiketkalar.
const when = (iso) => new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export default function PrintQueue() {
  const [jobs, setJobs] = useState(null);
  const [off, setOff] = useState(new Set()); // belgisi olinganlar
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState(null);

  const load = () => api.listPrintJobs().then((r) => { setJobs(r.jobs); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const t = setInterval(() => { if (isOnline()) load(); }, 5000);
    window.addEventListener('posway:print-queue', load);
    return () => { clearInterval(t); window.removeEventListener('posway:print-queue', load); };
  }, []);

  async function run(fn, ids, done) {
    setBusy(true);
    setError('');
    try {
      const r = await fn(ids);
      setJobs(r.jobs);
      setNote(done(r.count));
      queueChanged();
    } catch (e) { setError(e.message); }
    setBusy(false);
  }
  const print = (ids) => run(api.releasePrintJobs, ids, (n) => `🖨️ ${n} tasi printerga yuborildi. Printer o'chiq bo'lsa, shu yerga qaytadi.`);
  const remove = (ids) => { if (confirm(`${ids.length} tasi ro'yxatdan olinsinmi? Sotuv o'chmaydi, faqat qog'ozga chiqmaydi.`)) run(api.dismissPrintJobs, ids, (n) => `${n} tasi ro'yxatdan olindi.`); };
  async function open(id) {
    try { setView(await api.getPrintJob(id, true)); } catch (e) { setError(e.message); }
  }
  const toggle = (id) => setOff((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  if (!jobs) return <div>{error || 'Yuklanmoqda...'}</div>;
  return (
    <div className="pq">
      <h2>🖨️ Navbatdagi cheklar</h2>
      <p style={{ marginTop: 0, color: 'var(--text-dim)' }}>Kompyuter yoki printer o'chiqligida chiqmay qolganlari shu yerda turadi. O'zi chiqmaydi, siz tanlaysiz. 7 kundan keyin ro'yxatdan o'chadi.</p>
      {error && <div style={{ color: 'var(--red)', marginBottom: 10 }}>{error}</div>}
      {note && <div role="status" style={{ marginBottom: 10 }}>{note}</div>}
      {jobs.length === 0 && <div className="card">✅ Navbatda hech narsa yo'q.</div>}
      {[['chek', '🧾 Cheklar'], ['label', '🏷️ Etiketkalar']].map(([kind, title]) => {
        const list = jobs.filter((j) => j.kind === kind);
        if (!list.length) return null;
        const ids = list.filter((j) => !off.has(j.id)).map((j) => j.id);
        return (
          <section key={kind}>
            <h3>{title} ({list.length})</h3>
            <div className="pq-bar">
              <button type="button" className="btn" disabled={busy || !ids.length} onClick={() => print(ids)}>🖨️ Belgilanganini chiqarish ({ids.length})</button>
              <button type="button" className="btn secondary" disabled={busy || !ids.length} onClick={() => remove(ids)}>Kerak emas</button>
            </div>
            {list.map((j) => (
              <div className="pq-row" key={j.id}>
                <input type="checkbox" aria-label={j.title} checked={!off.has(j.id)} onChange={() => toggle(j.id)} />
                <div className="pq-t"><b>{j.title}{j.copies > 1 ? ` × ${j.copies}` : ''}</b><span>{[j.created_by, when(j.created_at)].filter(Boolean).join(' · ')}</span><em>{j.error}</em></div>
                <div className="pq-b">
                  <button type="button" className="btn secondary" onClick={() => open(j.id)}>👁️ Ko'rish</button>
                  <button type="button" className="btn" disabled={busy} onClick={() => print([j.id])}>Chiqarish</button>
                </div>
              </div>
            ))}
          </section>
        );
      })}
      {view && (
        <div className="modal-overlay" onClick={() => setView(null)}>
          <div className="modal" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>{view.title}</h3>
            <iframe title={view.title} sandbox="" srcDoc={view.html} style={{ width: '100%', height: '60vh', border: '1px solid var(--border)', borderRadius: 8, background: '#fff' }} />
            <button type="button" className="btn" style={{ width: '100%', marginTop: 12 }} onClick={() => setView(null)}>Yopish</button>
          </div>
        </div>
      )}
    </div>
  );
}
