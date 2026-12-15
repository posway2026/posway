import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { setShopInfo } from '../lib/shopInfo.js';
import { setPrintDesignCache } from '../lib/printDesign.js';
import { setGuard, clearGuard } from '../lib/unsavedGuard.js';

// (2026-12-15) 🏪 DO'KON NOMI (Sozlamalar, faqat do'kon egasi).
function readLogo(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Bu fayl rasm emas')); };
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, 384 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/png'));
    };
    img.src = url;
  });
}

export default function ShopInfoSettings() {
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState({ name: '', has_logo: false });
  const [toReceipt, setToReceipt] = useState(false);
  const snap = useRef('');
  const put = (d) => {
    const next = { name: d.name || d.suggested_name || '', logo: d.logo || null, phone: d.phone || '', telegram: d.telegram || '', channel: d.channel || '' };
    snap.current = JSON.stringify(next);
    setReceipt(d.receipt);
    // Chekda hali nom ham, logotip ham yo'q bo'lsa — belgi o'zi qo'yilgan turadi.
    setToReceipt(!d.receipt.name && !d.receipt.has_logo);
    setF(next);
  };
  useEffect(() => { api.getShopFull().then(put).catch((e) => setMsg('❌ ' + e.message)); }, []);

  async function save() {
    setSaving(true);
    setMsg('');
    let ok = false;
    try {
      const d = await api.saveShop({ ...f, apply_to_receipt: toReceipt });
      setShopInfo(d);
      if (toReceipt) api.getPrintDesign().then(setPrintDesignCache).catch(() => {});
      put(d);
      setMsg('✅ Saqlandi');
      ok = true;
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
    setSaving(false);
    return ok;
  }
  const ref = useRef({});
  ref.current = { f, save };
  useEffect(() => {
    const g = { isDirty: () => !!ref.current.f && JSON.stringify(ref.current.f) !== snap.current, save: () => ref.current.save() };
    setGuard(g);
    return () => clearGuard(g);
  }, []);

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { setF({ ...f, logo: await readLogo(file) }); setMsg(''); } catch (err) { setMsg('❌ ' + err.message); }
  }
  if (!f) return <div className="card">{msg || 'Yuklanmoqda...'}</div>;
  const input = (key, label, placeholder) => (
    <div className="form-row"><label>{label}</label><input value={f[key]} placeholder={placeholder} maxLength={key === 'name' ? 40 : 120} onChange={(e) => setF({ ...f, [key]: e.target.value })} /></div>
  );

  return (
    <form className="card" style={{ maxWidth: 760 }} onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="shop-preview">
        <img src={f.logo || '/icon-192.png'} alt="" />
        <div><b>{f.name || "Do'kon nomi"}</b><span><img src="/icon-192.png" alt="" /> Posway</span></div>
      </div>
      {input('name', "Do'kon nomi *", 'masalan: Baraka avto')}
      <div className="form-row">
        <label>Logotip</label>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <label className="btn secondary" style={{ cursor: 'pointer', margin: 0, color: 'inherit' }}>📤 {f.logo ? 'Boshqa rasm tanlash' : 'Rasm tanlash'}<input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={onFile} /></label>
          {f.logo && <button type="button" className="btn secondary" onClick={() => setF({ ...f, logo: null })}>🗑 Olib tashlash</button>}
        </div>
      </div>
      {input('phone', 'Telefon (mijozlarga botda chiqadi)', '+998 90 123 45 67')}
      {input('telegram', 'Aloqa uchun Telegram', 'https://t.me/...')}
      {input('channel', 'Telegram kanal', 'https://t.me/...')}
      <label className="clean-choice">
        <input type="checkbox" checked={toReceipt} onChange={(e) => setToReceipt(e.target.checked)} />
        <span><b>Chekka ham shu nom va logotip qo'yilsin</b><br />{receipt.name || receipt.has_logo ? "Chekda hozir o'z nomi yoki logotipi bor — belgilamasangiz, o'zgarmaydi" : "Chekda hali nom va logotip yo'q"}</span>
      </label>
      {msg && <div style={{ margin: '10px 0', fontSize: 17, fontWeight: 800, color: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</div>}
      <button className="btn" style={{ minHeight: 54, minWidth: 220, marginTop: 8 }} disabled={saving || !f.name.trim()}>{saving ? 'Saqlanmoqda...' : '💾 Saqlash'}</button>
    </form>
  );
}
