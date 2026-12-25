// ---------------------------------------------------------------------
// (2026-12-24) POSWAY QIDIRUVI — hamma joyda bitta qoida.
//
// DIQQAT: shu faylning aynan nusxasi client/src/lib da ham bor. Birini
// o'zgartirsangiz, ikkinchisini ham — test/qidiruv.mjs buni tekshiradi.
//
//  • so'zlar tartibi va oradagi bo'sh joy muhim emas: «butilka nexia»;
//  • qisqartirib yozilgan: «nex btlka» → «Nexia labovoy butilka»;
//  • kirill/lotin, o'/g', a↔o, i↔y, x↔h, q↔k, ikkilangan harf: bir xil;
//  • 1-2 harf xato — faqat aniqrog'i topilmagandagina.
// ---------------------------------------------------------------------

const CYR = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '',
  ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
  ö: 'o', ğ: 'g', ş: 'sh', ç: 'ch', // yangi alifbo (O'RQ-1184)
};
const cached = (fn) => {
  const m = new Map();
  return (s) => {
    const k = String(s ?? '');
    let v = m.get(k);
    if (v === undefined) { if (m.size > 30000) m.clear(); v = fn(k); m.set(k, v); }
    return v;
  };
};
export const normalizeText = cached((s) => s.toLowerCase().replace(/[а-яёўқғҳöğşç]/g, (ch) => CYR[ch] ?? ch).replace(/[‘’ʻʼ`´']/g, '').replace(/[^a-z0-9]+/g, ' ').trim());
// "Skelet" — talaffuzi yaqin harflar bitta: "ballon", "bolon", "balon" → bir xil.
export const skeleton = cached((s) => normalizeText(s).replace(/sh/g, 's').replace(/ch/g, 'c').replace(/ts/g, 's')
  .replace(/[ao]/g, 'a').replace(/[iy]/g, 'i').replace(/[xh]/g, 'h').replace(/[qk]/g, 'k').replace(/[wv]/g, 'v').replace(/([a-z0-9])\1+/g, '$1'));

// Harf farqi; yonma-yon ikki harf almashib ketgani ham bitta xato («nexai»).
export function levenshtein(a, b) {
  if (a === b) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// «btlka» → «butilka», «lbvy» → «labovoy»: boshi bir xil, tushib qolgani faqat unlilar.
// Kamida 3 harf va 2 undosh bo'lsin, aks holda hamma narsa chiqib ketadi.
function shortOf(q, w) {
  if (q.length < 3 || q[0] !== w[0] || /\d/.test(q) || q.length >= w.length) return false;
  if (q.replace(/[aeiu]/g, '').length < 2) return false;
  let i = 0;
  for (const ch of w) {
    if (i === q.length) return true;
    if (ch === q[i]) i += 1;
    else if (!/[aeiu]/.test(ch)) return false;
  }
  return i === q.length;
}

// Bitta so'z: 0 — aniq, 1 — o'qilishi bir xil, 1.5 — qisqartma, 2 — xato yozilgan, null — mos emas.
export function wordMatch(word, text) {
  const n = normalizeText(text);
  if (!n) return null;
  if (n.includes(word)) return 0;
  if (/^\d+$/.test(word)) return null; // raqam taxmin qilinmaydi
  const qs = skeleton(word);
  const sk = skeleton(n);
  if (qs.length >= 2 && sk.includes(qs)) return 1;
  const parts = sk.split(' ');
  if (parts.some((w) => shortOf(qs, w))) return 1.5;
  const allowed = qs.length >= 7 ? 2 : qs.length >= 4 ? 1 : 0;
  if (allowed && parts.some((w) => w && (levenshtein(qs, w) <= allowed || levenshtein(qs, w.slice(0, qs.length)) <= allowed))) return 2;
  return null;
}

export const queryWords = (query) => normalizeText(query).split(' ').filter(Boolean);

// Hamma so'z qaysidir maydonda bo'lishi shart. Kichik ball — yaxshiroq; null — mos emas.
export function textScore(query, fields) {
  const words = queryWords(query);
  let total = 0; let worst = 0;
  for (const w of words) {
    let best = null;
    fields.forEach((f, i) => {
      const m = f ? wordMatch(w, f) : null;
      if (m !== null && (best === null || m + (i ? 0.25 : 0) < best.s)) best = { s: m + (i ? 0.25 : 0), m };
    });
    if (!best) return null;
    total += best.s; worst = Math.max(worst, best.m);
  }
  return { total, weak: worst >= 2 };
}

// Ro'yxatni qidiruvga qisqartiradi (tartibi o'zgarmaydi). fieldsOf(x) — [nomi, brendi, ...];
// codesOf(x) — shtrix-kod va boshqa kodlar. Xato yozilgani faqat aniqrog'i bo'lmasa chiqadi.
export function searchList(list, query, fieldsOf, codesOf = null) {
  const raw = String(query ?? '').trim().toLowerCase();
  if (!raw) return list;
  const words = queryWords(raw);
  const code = raw.replace(/\s+/g, '');
  const strong = []; const weak = [];
  for (const x of list) {
    if (codesOf && code.length >= 3 && codesOf(x).some((c) => c && String(c).toLowerCase().includes(code))) { strong.push(x); continue; }
    if (!words.length) continue;
    const r = textScore(raw, fieldsOf(x));
    if (r) (r.weak ? weak : strong).push(x);
  }
  return strong.length ? strong : weak;
}

// «Nexia labavoy» ↔ «Nexia labovoy butilka»: biri ikkinchisining ichidami yoki kamida ikki
// so'zi bir xilmi. Bloklamaydi — faqat yangi mahsulot ochishdan oldin odamga ko'rsatiladi.
export function lookalikes(products, name, limit = 3) {
  const split = (s) => skeleton(s).split(' ').filter((w) => w.length > 1);
  const near = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && !/\d/.test(a + b) && levenshtein(a, b) <= 1);
  const mine = split(name);
  if (!mine.length) return [];
  const out = [];
  for (const p of products || []) {
    if (!p || p.is_deleted || p.is_combo || p.merged_into != null || p.kit_parent || p.kit_parent_id != null) continue;
    const left = split(p.name);
    const all = left.length;
    let hit = 0;
    for (const w of mine) {
      const i = left.findIndex((x) => near(w, x));
      if (i >= 0) { left.splice(i, 1); hit += 1; }
    }
    if (!hit || (hit < 2 && hit < Math.min(mine.length, all))) continue;
    out.push({ p, s: hit / (mine.length + all - hit) });
  }
  return out.sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.p);
}
