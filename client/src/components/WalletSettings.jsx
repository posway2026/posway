import React, { useEffect, useRef, useState } from 'react';
import WalletLogo from './WalletLogo.jsx';
import BannerCrop, { NO_CROP, minZoom } from './BannerCrop.jsx';
import { api } from '../api.js';
import { WALLET_COLORS, saveLooks, saveWallets, walletColor, walletStyle } from '../lib/wallets.js';

// Tugma qanday ko'rinadi: rasm va rang.
function PayLook({ w, onPick, onSet }) {
  return (
    <div className="wal-look">
      <span className={`wal-look__btn${w.image ? ' has-pic' : ''}`} style={{ background: 'var(--accent)', ...walletStyle(w) }}><i><WalletLogo id={w.key} image={w.image || ''} size={72} /></i>{w.name || '...'}</span>
      <div className="wal-look__set">
        <div className="wal-look__row">
          <label className="btn secondary">🖼 {w.image ? 'Rasmni almashtirish' : "Rasm qo'yish"}<input type="file" accept="image/*" hidden onChange={(e) => { onPick(e.target.files[0]); e.target.value = ''; }} /></label>
          {w.image && <button type="button" className="btn secondary" onClick={() => onSet({ image: '' })}>Rasmni olish</button>}
        </div>
        <div className="wal-look__row" role="group" aria-label="Tugma rangi">
          {Object.entries(WALLET_COLORS).map(([k, [name, c]]) => <button key={k} type="button" title={name} aria-label={name} aria-pressed={walletColor(w) === k} className="wal-color" style={{ background: c || '#0033a0' }} onClick={() => onSet({ color: k })} />)}
        </div>
      </div>
    </div>
  );
}

// (2026-12-29) Kassadagi QR to'lov turlari: nomi, foizi, ochiq yoki yopiq.
export default function WalletSettings() {
  const [list, setList] = useState(null);
  const [looks, setLooks] = useState({});
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { Promise.all([api.getWallets(), api.getPayLooks()]).then(([l, k]) => { setLooks(k); setList(l); }).catch((e) => setMsg('❌ ' + e.message)); }, []);
  const set = (i, patch) => {
    setMsg('');
    if (typeof i === 'string') { setLooks((l) => ({ ...l, [i]: { ...l[i], ...patch } })); return; } // naqd, karta
    setList((l) => l.map((w, j) => (j === i ? { ...w, ...patch } : w)));
  };
  async function save() {
    setSaving(true);
    try {
      const saved = await api.saveWallets(list, looks);
      setList(saved);
      saveWallets(saved);
      saveLooks(await api.getPayLooks());
      setMsg('✅ Saqlandi');
    } catch (e) { setMsg('❌ ' + e.message); }
    setSaving(false);
  }
  // Rasm: fayldan tanlanadi, kerakli joyi kesiladi, kichik belgi bo'lib saqlanadi.
  const [pic, setPic] = useState(null); // { i, img }
  const [crop, setCrop] = useState(NO_CROP);
  const canvas = useRef(null);
  function choose(i, file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { setCrop(NO_CROP); setPic({ i, img }); setMsg(''); };
    img.onerror = () => setMsg("❌ Bu rasm ochilmadi, boshqasini tanlang");
    img.src = url;
  }
  if (!list) return <div className="card">{msg || 'Yuklanmoqda...'}</div>;
  return (
    <div className="card" style={{ maxWidth: 760 }}>
      <p style={{ marginTop: 0 }}>Naqd va karta doim bor. Bu yerdagilar kassada alohida tugma bo'lib chiqadi va har birining puli alohida hisoblanadi.</p>
      {[['naqd', 'Naqd'], ['karta', 'Karta']].map(([key, name]) => (
        <div key={key} className="wal-row">
          <b style={{ gridColumn: '1 / -1' }}>{name}</b>
          <PayLook w={{ ...looks[key], key, name }} onPick={(file) => choose(key, file)} onSet={(patch) => set(key, patch)} />
        </div>
      ))}
      {list.map((w, i) => (
        <div key={w.key || `yangi${i}`} className="wal-row">
          <div className="form-row"><label>Nomi</label><input maxLength={24} value={w.name} onChange={(e) => set(i, { name: e.target.value })} /></div>
          <div className="form-row"><label>Soliq, %</label><input inputMode="decimal" value={String(w.tax)} onFocus={(e) => e.target.select()} onChange={(e) => set(i, { tax: e.target.value })} /></div>
          <div className="form-row"><label>Kartaga o'tkazish haqi, %</label><input inputMode="decimal" value={String(w.fee)} onFocus={(e) => e.target.select()} onChange={(e) => set(i, { fee: e.target.value })} /></div>
          <PayLook w={w} onPick={(file) => choose(i, file)} onSet={(patch) => set(i, patch)} />
          <label className="ws-check"><input type="checkbox" checked={w.on} onChange={(e) => set(i, { on: e.target.checked })} /> Kassada ko'rinsin</label>
          <label className="ws-check"><input type="checkbox" checked={w.only_card} onChange={(e) => set(i, { only_card: e.target.checked })} /> Puli faqat kartaga o'tsin (xarajatga ishlatilmaydi)</label>
          {!w.key && <button type="button" className="btn danger" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>O'chirish</button>}
        </div>
      ))}
      {pic && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: 440 }} role="dialog" aria-label="Rasmni joylash">
            <h3 style={{ marginTop: 0 }}>Rasmni joylash</h3>
            <p style={{ color: 'var(--text-dim)', marginTop: 0 }}>Barmoq yoki sichqoncha bilan suring, pastdagi chiziq bilan kattalashtiring. Ramkada ko'ringani tugmaga tushadi.</p>
            <div className="wal-crop"><BannerCrop ref={canvas} img={pic.img} crop={crop} onChange={setCrop} square /></div>
            <input type="range" aria-label="Kattaligi" min={minZoom(pic.img, 480, 480)} max="4" step="any" value={crop.z} onChange={(e) => setCrop({ ...crop, z: Number(e.target.value) })} style={{ width: '100%', margin: '14px 0' }} />
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setPic(null)}>Bekor qilish</button>
              <button type="button" className="btn" style={{ flex: 1 }} onClick={() => { set(pic.i, { image: canvas.current.icon() }); setPic(null); }}>Tayyor</button>
            </div>
          </div>
        </div>
      )}
      <p style={{ color: 'var(--text-dim)' }}>Soliq to'lov tushganda o'zi ayriladi va xarajatga yoziladi. Foiz o'zgarsa, oldingi savdolarga tegmaydi.</p>
      {msg && <div role="status" style={{ fontWeight: 800, marginBottom: 12, color: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</div>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {list.length < 6 && <button type="button" className="btn secondary" onClick={() => setList((l) => [...l, { name: '', on: true, tax: 0, fee: 0, only_card: false }])}>+ Yangi to'lov turi</button>}
        <button type="button" className="btn" disabled={saving} onClick={save}>{saving ? 'Saqlanmoqda...' : '💾 Saqlash'}</button>
      </div>
    </div>
  );
}
