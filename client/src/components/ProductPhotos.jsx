import { useRef, useState } from 'react';
import { api } from '../api.js';
import { BASE } from '../lib/net.js';

// (2026-12-22) Mahsulot rasmlari. Telefon rasmi (5-10 MB) shu yerning o'zida
// kichraytiriladi: kattasi ~100 KB, ro'yxat uchun kichigi ~15 KB.
export const photoUrl = (key, small) => `${BASE}/shop/photo/${key}${small ? '?s=1' : ''}`;

function draw(img, max, quality) {
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { image: draw(img, 1100, 0.78), thumb: draw(img, 360, 0.72) };
  } catch {
    throw new Error("Bu rasm ochilmadi. JPG yoki PNG rasm tanlang.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function ProductPhotos({ productId, photos = [], onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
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
          <button type="button" className="btn secondary" disabled={busy} onClick={() => cam.current.click()}>📷 Rasmga olish</button>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => gal.current.click()}>🖼 Rasm tanlash</button>
        </div>
      )}
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={add} />
      <input ref={gal} type="file" accept="image/*" multiple hidden onChange={add} />
      {busy && <div>Saqlanmoqda...</div>}
      {error && <div style={{ color: 'var(--red)' }}>{error}</div>}
    </div>
  );
}
