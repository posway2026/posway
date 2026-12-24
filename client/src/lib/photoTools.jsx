import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// Telefon rasmini kichraytirish va kamera: Posway ham, bot magazini ham ishlatadi.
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
export function Camera({ onShot, onClose, onFail }) {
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

