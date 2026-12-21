import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { branchKey } from '../lib/branch.js';
import { som } from '../lib/som.js';
import { isAlertSoundOn, playAlertSound } from './BotOrderAlerts.jsx';

// ---------------------------------------------------------------------
// (2026-12-22) QARZ MUDDATI — botga ulanmagan mijozlar.
//
// Botga ulangan mijozga eslatma o'zi boradi. Ulanmagan mijozning muddati
// ertaga, bugun yoki o'tgan bo'lsa — har sahifaning tepasida bitta qator
// (kuniga bir marta ovoz bilan). «Ertaga eslat» bugunga yashiradi, lekin
// yangi mijoz qo'shilsa yana chiqadi.
// ---------------------------------------------------------------------

const KEY = branchKey('posway_qarz_muddat');
const today = () => new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10);
const read = () => {
  try {
    const x = JSON.parse(localStorage.getItem(KEY));
    if (x?.day === today()) return x;
  } catch { /* yangidan boshlanadi */ }
  return { day: today(), rung: [], hidden: [] };
};
const write = (x) => { try { localStorage.setItem(KEY, JSON.stringify(x)); } catch { /* e'tiborsiz */ } };
const when = (r) => (r.late > 0 ? `${r.late} kun o'tdi` : r.late === 0 ? 'Bugun' : 'Ertaga');

export default function DebtAlerts() {
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const load = () => api.dueAlerts().then((r) => {
      const st = read();
      const ids = r.rows.map((x) => `${x.customer_id}:${x.due}`);
      const fresh = ids.filter((id) => !st.rung.includes(id));
      if (fresh.length) {
        write({ ...st, rung: [...st.rung, ...fresh] });
        if (isAlertSoundOn()) playAlertSound();
      }
      setRows(ids.every((id) => st.hidden.includes(id)) ? [] : r.rows);
    }).catch(() => {});
    load();
    const t = setInterval(load, 10 * 60 * 1000);
    window.addEventListener('posway:sales-changed', load);
    return () => { clearInterval(t); window.removeEventListener('posway:sales-changed', load); };
  }, []);

  if (rows.length === 0) return null;
  function later() {
    write({ ...read(), hidden: rows.map((x) => `${x.customer_id}:${x.due}`) });
    setRows([]);
    setOpen(false);
  }
  const late = rows.filter((r) => r.late > 0).length;
  return (
    <>
      <div className="pay-alerts" role="alert">
        <div className="pay-alert-row">
          <span>📞 Qarz muddati: {rows.length} ta mijoz{late > 0 ? `, ${late} tasiniki o'tib ketgan` : ''}. Botga ulanmagan, o'zingiz qo'ng'iroq qiling</span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={() => setOpen(true)}>Ko'rish</button>
            <button type="button" className="btn secondary" onClick={later}>Ertaga eslat</button>
          </span>
        </div>
      </div>
      {open && (
        <div className="modal-overlay" onClick={() => setOpen(false)}>
          <div className="modal" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>📞 Qarz muddati yaqin yoki o'tgan</h3>
            <p style={{ marginTop: 0 }}>Bu mijozlar botga ulanmagan, ularga eslatma o'zi bormaydi.</p>
            <table className="stack-table xl-table">
              <thead><tr><th className="xl-grow">Mijoz</th><th>Telefon</th><th>Qarzi</th><th>Muddati</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.customer_id}>
                    <td className="stack-title">{r.name}{r.blocked && <span className="badge red" style={{ marginLeft: 6, fontSize: 11 }}>📵 Bot o'chirgan</span>}</td>
                    <td data-label="Telefon">{r.phone ? <a href={`tel:${r.phone.replace(/[^\d+]/g, '')}`}>{r.phone}</a> : "yo'q"}</td>
                    <td data-label="Qarzi" style={{ whiteSpace: 'nowrap' }}>{som(r.amount)}</td>
                    <td data-label="Muddati"><span className={`badge ${r.late > 0 ? 'red' : ''}`}>{when(r)}</span> {r.due.split('-').reverse().join('.')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="btn" style={{ marginTop: 14 }} onClick={() => setOpen(false)}>Yopish</button>
          </div>
        </div>
      )}
    </>
  );
}
