import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api.js';
import { BASE } from '../lib/net.js';

// (2026-12-22) Mahsulot rasmlari. Telefon rasmi (5-10 MB) shu yerning o'zida
// kichraytiriladi: kattasi ~100 KB, ro'yxat uchun kichigi ~15 KB.
export const photoUrl = (key, small) => `${BASE}/shop/photo/${key}${small ? '?s=1' : ''}`;

export function draw(img, max, quality) {
  const w = img.naturalWidth || img.videoWidth;
  const h = img.naturalHeight || img.videoHeight;
  const k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}
// (2026-12-22) Telegram ichida «Rasmga olish» ham galereyani ochib yuborardi —
// shuning uchun kamera shu yerning o'zida ochiladi.
function Camera({ onShot, onClose, onFail }) {
  const video = useRef(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let stream = null;
    let dead = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (dead) { stream.getTracks().forEach((t) => t.stop()); return; }
        video.current.srcObject = stream;
        await video.current.play();
        setReady(true);
      } catch (err) {
        if (!dead) onFail(err?.name === 'NotAllowedError' ? "Kameraga ruxsat berilmadi. Telefon sozlamasidan ruxsat bering yoki rasm tanlang." : "Kamera ochilmadi. Rasm tanlang.");
      }
    })();
    return () => { dead = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return createPortal(
    <div className="cam">
      <video ref={video} playsInline muted />
      <div className="cam-bar">
        <button type="button" className="btn secondary" onClick={onClose}>Yopish</button>
        <button type="button" className="cam-shot" disabled={!ready} aria-label="Rasmga olish" onClick={() => {
          const v = video.current;
          onShot({ image: draw(v, 1100, 0.78), thumb: draw(v, 360, 0.72) });
        }} />
        <span />
      </div>
    </div>,
    document.body,
  );
}

export async function shrink(file) {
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
