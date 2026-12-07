import React, { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';

// (35) Har bir xodim o'z parolini o'zi almashtira oladi.
// forced — vaqtinchalik parol bilan kirilgan: yangi parol qo'yilmaguncha
// oynani yopib bo'lmaydi (ilovaning qolgan qismi ham ochilmaydi).
const MIN = 6;

export default function ChangePasswordModal({ onClose, forced = false }) {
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
    if (newPw.length < MIN) return setError(`Yangi parol kamida ${MIN} belgidan iborat bo'lsin`);
    if (newPw !== newPw2) return setError('Yangi parollar bir xil emas');
    setSaving(true);
    try {
      const res = await api.changeMyPassword(oldPw, newPw);
      if (forced) {
        // Bayroq olib tashlandi — Layout bu oynani o'zi yopadi.
        saveSession(res.token, res.user);
        return;
      }
      saveSession(res.token, res.user);
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={forced ? undefined : onClose}>
      <form className="modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h3 style={{ marginTop: 0 }}>🔑 {forced ? "Yangi parol o'ylab toping" : "Parolni o'zgartirish"}</h3>
        {forced && !done && (
          <div style={{ background: 'rgba(37,99,235,0.1)', padding: 10, borderRadius: 8, marginBottom: 14, fontWeight: 600 }}>
            Siz vaqtinchalik parol bilan kirdingiz. Davom etish uchun faqat o'zingiz biladigan yangi parol qo'ying.
          </div>
        )}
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
            <div className="form-row"><label>{forced ? 'Vaqtinchalik parol (hozir kiritganingiz)' : 'Hozirgi parol'}</label><input type="password" required autoComplete="current-password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} /></div>
            <div className="form-row">
              <label>Yangi parol</label>
              <input type="password" required minLength={MIN} autoComplete="new-password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
              <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>Kamida {MIN} belgi. 123456, 111111, qwerty kabi oddiy parollar qabul qilinmaydi.</div>
            </div>
            <div className="form-row"><label>Yangi parol (yana bir bor)</label><input type="password" required autoComplete="new-password" value={newPw2} onChange={(e) => setNewPw2(e.target.value)} /></div>
            <div style={{ display: 'flex', gap: 10 }}>
              {!forced && <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Bekor qilish</button>}
              <button className="btn" style={{ flex: 1 }} disabled={saving}>{saving ? 'Saqlanmoqda…' : 'Saqlash'}</button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
