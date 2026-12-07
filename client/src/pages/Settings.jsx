import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { setPartTypesCache } from '../lib/partTypes.jsx';

// ---------------------------------------------------------------------
// SOZLAMALAR (faqat admin).
// Hozircha: mahsulot turlari (GM / OEM XITOY / B/U ...). Turning nomini
// o'zgartirsangiz — shu turdagi barcha mahsulotlarda ham yangi nom chiqadi.
// ---------------------------------------------------------------------

const COLOR_OPTIONS = [
  { value: 'green', label: 'Yashil' },
  { value: 'blue', label: "Ko'k" },
  { value: 'orange', label: "To'q sariq" },
  { value: 'red', label: 'Qizil' },
  { value: 'gray', label: 'Kulrang' },
];

export default function Settings() {
  const [types, setTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  async function load() {
    setLoading(true);
    try {
      const list = await api.getPartTypes();
      setTypes(list.map((t) => ({ ...t, uid: t.key })));
    } catch (e) {
      setMessage('❌ ' + e.message);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  function update(uid, patch) {
    setTypes((list) => list.map((t) => (t.uid === uid ? { ...t, ...patch } : t)));
  }

  function addRow() {
    setTypes((list) => [...list, { uid: Math.random().toString(36).slice(2), key: '', label: '', color: 'gray', product_count: 0 }]);
  }

  function removeRow(uid) {
    setTypes((list) => list.filter((t) => t.uid !== uid));
  }

  function move(uid, dir) {
    setTypes((list) => {
      const i = list.findIndex((t) => t.uid === uid);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return list;
      const next = list.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  async function save() {
    setSaving(true);
    setMessage('');
    try {
      const saved = await api.savePartTypes(types.map((t) => ({ key: t.key, label: t.label, color: t.color })));
      setPartTypesCache(saved);
      setMessage('✅ Saqlandi');
      await load();
    } catch (e) {
      setMessage('❌ ' + e.message);
    }
    setSaving(false);
  }

  return (
    <div>
      <div className="topbar">
        <h2 style={{ margin: 0 }}>⚙️ Sozlamalar</h2>
      </div>

      {message && (
        <div className="card" style={{ marginBottom: 12, borderColor: message.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{message}</div>
      )}

      <div className="card" style={{ maxWidth: 720 }}>
        <h3 style={{ marginTop: 0 }}>Mahsulot turlari</h3>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 12 }}>
          Mahsulot va kirim qo'shishda tanlanadigan turlar. Mahsulotlar va Sotuv sahifasida shu turlar bo'yicha saralanadi.
          Birinchi tur — yangi mahsulot uchun standart tanlov. Mahsuloti bor turni o'chirib bo'lmaydi.
        </div>
        {loading ? (
          <div>Yuklanmoqda...</div>
        ) : (
          <>
            {types.map((t, i) => (
              <div key={t.uid} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <button type="button" className="btn secondary" style={{ minHeight: 0, padding: '0 8px' }} disabled={i === 0} onClick={() => move(t.uid, -1)}>▲</button>
                  <button type="button" className="btn secondary" style={{ minHeight: 0, padding: '0 8px' }} disabled={i === types.length - 1} onClick={() => move(t.uid, 1)}>▼</button>
                </div>
                <input
                  style={{ flex: '1 1 180px' }}
                  placeholder="Tur nomi, masalan: GM"
                  value={t.label}
                  onChange={(e) => update(t.uid, { label: e.target.value })}
                />
                <select value={t.color || 'gray'} onChange={(e) => update(t.uid, { color: e.target.value })} style={{ width: 140 }}>
                  {COLOR_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
                <span className={`badge ${t.color === 'gray' ? '' : t.color}`} style={{ minWidth: 70, textAlign: 'center' }}>{t.label || '—'}</span>
                <span style={{ fontSize: 13, color: 'var(--text-dim)', minWidth: 90 }}>{t.product_count || 0} ta mahsulot</span>
                <button
                  type="button"
                  className="btn secondary"
                  disabled={(t.product_count || 0) > 0 || types.length <= 1}
                  title={(t.product_count || 0) > 0 ? "Bu turda mahsulot bor — o'chirib bo'lmaydi" : "O'chirish"}
                  onClick={() => removeRow(t.uid)}
                >
                  ✕
                </button>
              </div>
            ))}
            <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
              <button type="button" className="btn secondary" onClick={addRow}>+ Yangi tur</button>
              <button type="button" className="btn" disabled={saving} onClick={save}>{saving ? 'Saqlanmoqda...' : 'Saqlash'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
