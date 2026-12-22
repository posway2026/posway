// (2026-12-22) Ehtiyot qism kodi (OEM). Majburiy emas: bitta mahsulotda bir
// nechta kod bo'lishi mumkin. Boshqa bizneslarda o'chirib qo'yiladi yoki
// nomi o'zgartiriladi (Sozlamalar → Mahsulot kodi).

export function getOemSettings(data) {
  const s = data.meta?.oem || {};
  return { enabled: s.enabled !== false, label: String(s.label || '').trim() || 'OEM kodi' };
}

export function cleanOemCodes(input) {
  const list = Array.isArray(input) ? input : String(input ?? '').split(/[,;\n]+/);
  const out = [];
  for (const x of list) {
    const code = String(x ?? '').trim().toUpperCase().slice(0, 40);
    if (code && !out.some((c) => oemKey(c) === oemKey(code))) out.push(code);
  }
  return out.filter((c) => oemKey(c)).slice(0, 10);
}

export const oemKey = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// «52054251-tim» deb izlansa «52054251» ham topiladi (va aksincha).
export function oemMatch(codes, query) {
  if (!Array.isArray(codes) || codes.length === 0) return false;
  const q = oemKey(query);
  if (q.length < 4 || !/\d/.test(q)) return false;
  const main = String(query).toUpperCase().split(/[^A-Z0-9]+/).sort((a, b) => b.length - a.length)[0] || '';
  return codes.some((c) => {
    const k = oemKey(c);
    return k.includes(q) || (main.length >= 6 && /\d/.test(main) && k.includes(main));
  });
}
