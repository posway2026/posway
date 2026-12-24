import { useRef, useState } from 'react';
import { api } from '../api.js';
import { BASE } from '../lib/net.js';
import { Camera, draw, shrink } from '../lib/photoTools.jsx';

// (2026-12-22) Mahsulot rasmlari. Telefon rasmi (5-10 MB) shu yerning o'zida
// kichraytiriladi: kattasi ~100 KB, ro'yxat uchun kichigi ~15 KB.
export const photoUrl = (key, small) => `${BASE}/shop/photo/${key}${small ? '?s=1' : ''}`;

export { draw, shrink };

export default function ProductPhotos({ productId, photos = [], onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [camera, setCamera] = useState(false);
  const cam = useRef(null);
  const gal = useRef(null);

  async function add(e) {
    const files = [...e.target.files];
    e.target.value = '';
    setBusy(true);
    setError('');
    try {
      for (const f of files) onChange((await api.addProductPhoto(productId, await shrink(f))).photos);
    } catch (err) { setError(err.message); }
    setBusy(false);
  }
  async function shot(pic) {
    setCamera(false);
    setBusy(true);
    setError('');
    try { onChange((await api.addProductPhoto(productId, pic)).photos); } catch (err) { setError(err.message); }
    setBusy(false);
  }
  async function save(next) {
    setBusy(true);
    setError('');
    try { onChange((await api.setProductPhotos(productId, next)).photos); } catch (err) { setError(err.message); }
    setBusy(false);
  }
  return (
    <div className="pphotos">
      <div className="pphotos-list">
        {photos.map((k, i) => (
          <figure key={k}>
            <img src={photoUrl(k, true)} alt={`${i + 1}-rasm`} />
            <figcaption>
              {i === 0 ? <span>Asosiy</span> : <button type="button" disabled={busy} onClick={() => save([k, ...photos.filter((x) => x !== k)])}>Asosiy qilish</button>}
              <button type="button" disabled={busy} style={{ color: 'var(--red)' }} onClick={() => { if (confirm("Rasm o'chirilsinmi?")) save(photos.filter((x) => x !== k)); }}>O'chirish</button>
            </figcaption>
          </figure>
        ))}
      </div>
      {photos.length < 5 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => { setError(''); if (navigator.mediaDevices?.getUserMedia) setCamera(true); else cam.current.click(); }}>📷 Rasmga olish</button>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => gal.current.click()}>🖼 Rasm tanlash</button>
        </div>
      )}
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={add} />
      <input ref={gal} type="file" accept="image/*" multiple hidden onChange={add} />
      {camera && <Camera onShot={shot} onClose={() => setCamera(false)} onFail={(m) => { setCamera(false); setError(m); }} />}
      {busy && <div>Saqlanmoqda...</div>}
      {error && <div style={{ color: 'var(--red)' }}>{error}</div>}
    </div>
  );
}
