// ---------------------------------------------------------------------
// (2026-12-15) Chek chiqarish kutubxonalari (shtrix-kod, QR, rasm, PDF)
// endi Posway'ning o'zida (public/lib) — internetsiz ham chek to'liq,
// shtrix-kodi bilan chiqadi. Fayl topilmasa — avvalgidek CDN'dan.
// ---------------------------------------------------------------------

function inject(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('yuklanmadi'));
    document.head.appendChild(s);
  });
}

export async function loadLib(file, cdnUrl, getGlobal, errorText) {
  if (getGlobal()) return getGlobal();
  for (const src of [`/lib/${file}`, cdnUrl]) {
    try {
      await inject(src);
      if (getGlobal()) return getGlobal();
    } catch {
      // keyingi manba
    }
  }
  throw new Error(errorText);
}

// Kutubxona matni (ko'rinmas ramka ichiga qo'yish uchun). Fayl topilmasa null.
const texts = new Map();
export async function libText(file) {
  if (texts.has(file)) return texts.get(file);
  try {
    const r = await fetch(`/lib/${file}`);
    const t = r.ok ? await r.text() : '';
    if (!t || /^\s*</.test(t)) return null; // fayl o'rniga sahifa qaytgan
    texts.set(file, t);
    return t;
  } catch {
    return null;
  }
}
