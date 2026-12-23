// (2026-12-24) Yozuvlarning birinchi harfi katta: "timsol" → "Timsol".
// Faqat matn boshida, har so'zda emas; qolgan harflarga tegilmaydi.
export const capFirst = (s) => {
  const t = String(s ?? '').trim();
  return t ? t[0].toLocaleUpperCase('en') + t.slice(1) : t;
};

// Bir martalik: oldin kichik harf bilan saqlangan nom va brendlar.
export function capExisting(data) {
  let n = 0;
  for (const p of data.products || []) {
    for (const k of ['name', 'brand', 'car_models']) {
      if (typeof p[k] !== 'string' || !p[k]) continue;
      const v = capFirst(p[k]);
      if (v !== p[k]) { p[k] = v; n += 1; }
    }
  }
  return n;
}
