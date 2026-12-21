import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

// ---------------------------------------------------------------------
// (2026-12-22) Banner rasmini joylash. Ko'rinib turgani — mijozda
// chiqadiganining AYNAN o'zi: ikkalasi ham shu kanvasdan olinadi.
// crop: z — kattalik (1 = ramkani to'liq yopadi), x/y — surilish (ramka ulushi).
// ---------------------------------------------------------------------
const W = 1200;
const H = 600;
export const NO_CROP = { z: 1, x: 0, y: 0 };
const cover = (img) => Math.max(W / img.naturalWidth, H / img.naturalHeight);
export const minZoom = (img) => Math.min(W / img.naturalWidth, H / img.naturalHeight) / cover(img);

function fit(img, c) {
  const z = Math.min(4, Math.max(minZoom(img), Number(c.z) || 1));
  const w = img.naturalWidth * cover(img) * z;
  const h = img.naturalHeight * cover(img) * z;
  const mx = Math.max(0, (w - W) / 2 / W);
  const my = Math.max(0, (h - H) / 2 / H);
  return { z, x: Math.min(mx, Math.max(-mx, c.x)), y: Math.min(my, Math.max(-my, c.y)), w, h };
}

function paint(canvas, img, crop) {
  const f = fit(img, crop);
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  if (f.w < W - 1 || f.h < H - 1) {
    // Chetida bo'sh joy qolsa — rasmning o'zidan xira fon.
    const s = document.createElement('canvas');
    s.width = 16;
    s.height = 8;
    s.getContext('2d').drawImage(img, 0, 0, 16, 8);
    g.drawImage(s, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1);
  }
  g.drawImage(img, (W - f.w) / 2 + f.x * W, (H - f.h) / 2 + f.y * H, f.w, f.h);
}

export default forwardRef(function BannerCrop({ img, crop, onChange }, out) {
  const ref = useRef(null);
  const drag = useRef(null);
  useEffect(() => { paint(ref.current, img, crop); }, [img, crop]);
  const set = (c) => { const f = fit(img, c); onChange({ z: f.z, x: f.x, y: f.y }); };
  const live = useRef(null);
  live.current = (d) => set({ ...crop, z: crop.z * (d > 0 ? 0.94 : 1.06) });
  useEffect(() => {
    const el = ref.current;
    const wheel = (e) => { e.preventDefault(); live.current(e.deltaY); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  useImperativeHandle(out, () => ({
    get() {
      const small = document.createElement('canvas');
      small.width = 360;
      small.height = 180;
      const g = small.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(ref.current, 0, 0, 360, 180);
      return { image: ref.current.toDataURL('image/jpeg', 0.85), thumb: small.toDataURL('image/jpeg', 0.75) };
    },
  }));
  return (
    <canvas
      ref={ref} width={W} height={H} className="ban-crop" aria-label="Rasmni surib joylang"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { px: e.clientX, py: e.clientY, crop }; }}
      onPointerMove={(e) => {
        const s = drag.current;
        if (!s) return;
        const r = e.currentTarget.getBoundingClientRect();
        set({ z: s.crop.z, x: s.crop.x + (e.clientX - s.px) / r.width, y: s.crop.y + (e.clientY - s.py) / r.height });
      }}
      onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
    />
  );
});
