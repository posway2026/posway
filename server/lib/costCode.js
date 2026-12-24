// (2026-12-24) Yashirin tannarx kodi (00130GDG) — savatda hamma kassirga ko'rinadi.
// Tannarx sonining o'zi yuborilmaydi, faqat tayyor kod. Qolip: Sozlamalar →
// Etiketka dizayni (client/src/lib/receipt.js: buildCostCode bilan bir xil).
const ABC = 'ABCDEFGHIJKLMNPQRSTUVWXYZ';
const letters = (n) => Array.from({ length: n }, () => ABC[Math.floor(Math.random() * ABC.length)]).join('');
function num(v) {
  const [a, b] = String(Math.round(Number(v || 0) * 1000) / 1000).split('.');
  const dots = a.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return b ? `${dots},${b}` : dots;
}
export function costCode(product, design) {
  const usd = product?.cost_currency === 'USD' && Number(product.cost_usd) > 0;
  const v = usd ? Number(product.cost_usd) : (Number(product?.costPrice ?? product?.purchase_price ?? 0) || 0) / 1000;
  if (!(v > 0)) return '';
  const text = num(v);
  const tpl = String((usd ? design?.costCodeTemplateUsd : design?.costCodeTemplate) || '').trim() || (usd ? '002{N}{HHH}' : '001{N}{HHH}');
  return tpl.replace(/\{(NT|NH|N|H+)\}/g, (_, k) => {
    if (k === 'N') return text;
    if (k === 'NT') return [...text].reverse().join('');
    if (k === 'NH') return [...text].map((c, i) => (/\d/.test(c) && /\d/.test(text[i + 1] || '') ? c + letters(1) : c)).join('');
    return letters(k.length);
  });
}
