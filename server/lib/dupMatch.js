// ---------------------------------------------------------------------
// (2026-12-23) BITTA MOL IKKITA BO'LIB KETMASIN.
//
// Hamma kirim (qo'lda, Claude, Excel) va yangi mahsulot oynasi shu bitta
// tekshiruvdan o'tadi. DIQQAT: shu faylning aynan nusxasi client/src/lib da
// ham bor (Render ikkalasini alohida yig'adi). Birini o'zgartirsangiz,
// ikkinchisini ham o'zgartiring — test/takror.mjs buni tekshiradi.
//
// findDup natijasi:
//   { kind: 'same', product }              — aynan o'zi: boriga qo'shiladi;
//   { kind: 'similar', candidates, note }  — shubhali: odam tanlaydi;
//   null                                   — bunday mol yo'q.
// ---------------------------------------------------------------------

const CYR = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '',
  ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
  ö: 'o', ğ: 'g', ş: 'sh', ç: 'ch',
};
const norm = (s) => String(s || '').toLowerCase().replace(/[а-яёўқғҳöğşç]/g, (ch) => CYR[ch] ?? ch).replace(/[‘’ʻʼ`´']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// Talaffuzi yaqin harflar bitta: «ballon» = «balon», «Kobalt» = «Cobalt».
const skelOf = (s) => norm(s).replace(/sh/g, 's').replace(/ch/g, 'j').replace(/ts/g, 's').replace(/[ao]/g, 'a').replace(/[iy]/g, 'i').replace(/[xh]/g, 'h')
  .replace(/[qkc]/g, 'k').replace(/[wv]/g, 'v').replace(/([a-z])\1+/g, '$1');
const seen = new Map(); // minglab mol bilan solishtirilganda tez bo'lishi uchun
const skel = (s) => {
  const k = String(s || '');
  let v = seen.get(k);
  if (v === undefined) { if (seen.size > 20000) seen.clear(); v = skelOf(k); seen.set(k, v); }
  return v;
};
const tight = (s) => s.replace(/ /g, '');
const oemKey = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const codes = (x) => (Array.isArray(x) ? x : String(x ?? '').split(/[,;\n]+/)).map(oemKey).filter((k) => k.length >= 4);

function oneOff(a, b) { // ko'pi bilan 1 harf farq
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const x = a.slice(i); const y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
}

// Yonma-yon harflar almashib yozilgan: «partiya» ↔ «patriya», «filtri» ↔ «fitlri».
// Ustiga bitta harf ortiq/kam bo'lishi ham mumkin. Faqat SO'RASH uchun ishlatiladi.
function swapped(a, b) {
  if (a[0] !== b[0] || a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  const rest = [...b];
  let extra = 0;
  for (const ch of a) { const i = rest.indexOf(ch); if (i < 0) extra += 1; else rest.splice(i, 1); }
  if (extra + rest.length > 1) return false;
  let i = 0; let j = 0; let swaps = 0; let gaps = 0;
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; }
    else if (a[i] !== undefined && a[i] === b[j + 1] && a[i + 1] === b[j]) { swaps += 1; i += 2; j += 2; }
    else if (a.length > b.length) { gaps += 1; i += 1; }
    else if (b.length > a.length) { gaps += 1; j += 1; }
    else return false;
    if (swaps > 1 || gaps > 1) return false;
  }
  return true;
}

export const nameKey = (s) => tight(norm(s));
export const sameWord = (a, b) => !!skel(a) && tight(skel(a)) === tight(skel(b));
// Ro'yxatdagi (brend, model) yozuvga juda yaqin: «Kobalt» ↔ «Cobalt», «Boshc» emas.
export function nearWord(a, b) {
  const x = tight(skel(a)); const y = tight(skel(b));
  if (!x || !y) return false;
  return x === y || (x.length >= 5 && y.length >= 5 && !/\d/.test(x + y) && oneOff(x, y));
}

function sameName(a, b) {
  return nameKey(a) === nameKey(b) || sameWord(a, b);
}
// Har so'z o'z juftiga yaqin (tartibi muhim emas). Raqamlar («2», «10w40») aynan mos bo'lishi shart.
function nearName(a, b) {
  const x = skel(a).split(' ').filter(Boolean); const y = skel(b).split(' ').filter(Boolean);
  if (!x.length || x.length !== y.length) return false;
  const left = [...y];
  for (const w of x) {
    const i = left.findIndex((z) => z === w || (w.length >= 4 && z.length >= 4 && !/\d/.test(w + z) && (oneOff(w, z) || swapped(w, z))));
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return true;
}

export function findDup(products, item) {
  const live = (products || []).filter((p) => p && !p.is_deleted && !p.is_combo && p.merged_into == null);
  const bc = String(item.barcode || '').trim();
  if (bc) {
    const p = live.find((x) => String(x.barcode || '').trim() === bc || (x.alt_barcodes || []).some((c) => String(c).trim() === bc));
    if (p) return { kind: 'same', product: p, by: 'barcode' };
  }
  const name = String(item.name || '').trim();
  const want = codes(item.oem);
  const diff = (p) => {
    if (item.part_type && p.part_type && item.part_type !== p.part_type) return 'turi';
    if (norm(item.brand) && norm(p.brand) && !sameWord(item.brand, p.brand)) return 'brendi';
    const has = codes(p.oem_codes);
    if (want.length && has.length && !want.some((k) => has.includes(k))) return 'kodi';
    return '';
  };
  const exact = name ? live.filter((p) => sameName(p.name, name)) : [];
  const fit = exact.filter((p) => !diff(p));
  if (fit.length === 1) return { kind: 'same', product: fit[0], by: 'name' };
  if (fit.length > 1) return { kind: 'similar', candidates: fit.slice(0, 6), variant: true, note: 'Bu nomli mahsulot bir nechta — qaysi biri?' };
  if (exact.length > 0) {
    return { kind: 'similar', candidates: exact.slice(0, 6), variant: true, note: `Nomi bir xil, lekin ${[...new Set(exact.map(diff))].join(', ')} boshqa — shungami yoki alohidami?` };
  }
  const byCode = want.length ? live.filter((p) => codes(p.oem_codes).some((k) => want.includes(k))) : [];
  if (byCode.length) return { kind: 'similar', candidates: byCode.slice(0, 6), note: 'Shu kodli mahsulot bor — shungami yoki boshqa mahsulotmi?' };
  const near = name ? live.filter((p) => nearName(p.name, name)) : [];
  if (near.length) return { kind: 'similar', candidates: near.slice(0, 6), note: "O'xshash nomli mahsulot bor — shungami yoki boshqa mahsulotmi?" };
  return null;
}
