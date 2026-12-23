import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { branchId, switchBranch } from '../lib/branch.js';

// (2026-12-21) Sozlamalar → 🏢 Filiallar (faqat egasi).
export default function BranchSettings() {
  const { refreshUser } = useAuth();
  const [rows, setRows] = useState([]);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.listBranches().then(setRows).catch((e) => setMsg('❌ ' + e.message));
  useEffect(() => { load(); }, []);

  async function run(fn, done) {
    setBusy(true);
    setMsg('');
    try {
      await fn();
      setMsg(done);
      await Promise.all([load(), refreshUser()]);
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
    setBusy(false);
  }
  function add(e) {
    e.preventDefault();
    const n = name.trim();
    run(async () => { await api.createBranch(n); setName(''); }, `✅ «${n}» filiali ochildi. Endi Xodimlar bo'limida unga kimlar kirishini belgilang.`);
  }
  function rename(b) {
    const n = window.prompt('Filialning yangi nomi:', b.name);
    if (n && n.trim() && n.trim() !== b.name) run(() => api.updateBranch(b.id, { name: n.trim() }), '✅ Nomi o\'zgardi');
  }
  function toggle(b) {
    if (!b.is_archived && !window.confirm(`«${b.name}» yopilsinmi?\n\nUnga hech kim kira olmaydi. Yozuvlari o'chmaydi, istalgan payt qayta ochsa bo'ladi.`)) return;
    run(() => api.updateBranch(b.id, { is_archived: !b.is_archived }), b.is_archived ? '✅ Qayta ochildi' : '✅ Yopildi');
  }

  return (
    <div className="card" style={{ maxWidth: 820 }}>
      <div style={{ marginBottom: 14 }}>
        Har filialning mahsuloti, kassasi, mijozi va qarzi alohida. Yangi filial bo'sh ochiladi: unga faqat sozlamalar
        (do'kon nomi, chek dizayni, dollar kursi) ko'chadi.
      </div>
      {msg && <div style={{ marginBottom: 12, fontWeight: 700, color: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</div>}
      <table className="xl-table xl-flat">
        <thead><tr><th>Filial</th><th>Holati</th><th></th></tr></thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id} style={{ opacity: b.is_archived ? 0.6 : 1 }}>
              <td><b>🏢 {b.name}</b>{b.main && <span className="badge blue" style={{ marginLeft: 8 }}>asosiy</span>}</td>
              <td>{b.is_archived ? <span className="badge red">Yopilgan</span> : b.id === branchId() ? <span className="badge green">Hozir shu yerdasiz</span> : <span className="badge green">Ochiq</span>}</td>
              <td>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {!b.is_archived && b.id !== branchId() && <button type="button" className="btn" onClick={() => switchBranch(b.id)}>Kirish</button>}
                  <button type="button" className="btn secondary" disabled={busy} onClick={() => rename(b)}>Nomini o'zgartirish</button>
                  {!b.main && b.id !== branchId() && <button type="button" className={`btn ${b.is_archived ? 'secondary' : 'danger'}`} disabled={busy} onClick={() => toggle(b)}>{b.is_archived ? 'Qayta ochish' : 'Yopish'}</button>}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form onSubmit={add} style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
        <input required maxLength={40} placeholder="Yangi filial nomi, masalan: Buxoro" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: '1 1 240px' }} />
        <button className="btn" disabled={busy}>+ Filial ochish</button>
      </form>
    </div>
  );
}
