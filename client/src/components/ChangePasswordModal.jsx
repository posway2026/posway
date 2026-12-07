import React, { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';

// (35) Har bir xodim o'z parolini o'zi almashtira oladi.
export default function ChangePasswordModal({ onClose }) {
  const { saveSession } = useAuth();
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (newPw.length < 4) return setError("Yangi parol kamida 4 belgidan iborat bo'lsin");
    if (newPw !== newPw2) return setError('Yangi parollar bir xil emas');
    setSaving(true);
    try {
      const res = await api.changeMyPassword(oldPw, newPw);
      saveSession(res.token, res.user);
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h3 style={{ marginTop: 0 }}>🔑 Parolni o'zgartirish</h3>
        {done ? (
          <>
            <div style={{ background: 'rgba(34,197,94,0.15)', color: 'var(--green)', padding: 12, borderRadius: 8, fontWeight: 700 }}>
              Parol o'zgartirildi. Boshqa qurilmalardagi eski kirishlar endi yopiladi — u yerda yangi parol bilan kiring.
            </div>
            <button type="button" className="btn" style={{ width: '100%', marginTop: 14 }} onClick={onClose}>Yopish</button>
          </>
        ) : (
          <>
            {error && <div style={{ background: 'rgba(239,68,68,0.15)', color: 'var(--red)', padding: 10, borderRadius: 8, marginBottom: 14, fontWeight: 700 }}>{error}</div>}
            <div className="form-row"><label>Hozirgi parol</label><input type="password" required autoComplete="current-password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} /></div>
            <div className="form-row"><label>Yangi parol</label><input type="password" required autoComplete="new-password" value={newPw} onChange={(e) => setNewPw(e.target.value)} /></div>
            <div className="form-row"><label>Yangi parol (yana bir bor)</label><input type="password" required autoComplete="new-password" value={newPw2} onChange={(e) => setNewPw2(e.target.value)} /></div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }} disabled={saving}>{saving ? 'Saqlanmoqda…' : 'Saqlash'}</button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
