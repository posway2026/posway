// ---------------------------------------------------------------------
// (2026-12-25) Matn Posway'nikimi yoki do'konning ma'lumotimi — shuni ajratadi.
// Ro'yxatdagi (tilRoyxat.json) yozuvgina o'giriladi; andazadagi bo'sh joylar
// («Chek #… — …») ichidagi ism va nomlar qanday bo'lsa, shunday qoladi.
//
// DIQQAT: aynan nusxasi server/lib da ham bor — test/til.mjs tekshiradi.
// ---------------------------------------------------------------------
import { convert } from './alifbo.js';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
const NUM = '([\\d\\s\\u00a0.,:+\\-−–/%]*?)';
const ANY = '([\\s\\S]*?)';
const wordsOf = (s) => s.toLowerCase().match(/[a-z][a-z'‘’]*/g) || [];

// Raqamli qisqa qatorda faqat shu so'zlar bo'lsa («2 dona × 100 000 = 200 000 so'm»), hammasi o'giriladi.
const COMMON = new Set("so'm mln ming dona ta xil kun soat daqiqa komplekt metr litr naqd karta nasiya aralash qarz muddat muddati kafolat chek jami savdo kirim qaytgan qoldiq qoldi chegirma foiz dan gacha da edi va + yil oy hafta".split(' '));

export function makeTil(dict, script) {
  if (script !== 'kirill' && script !== 'yangi') return (s) => s;
  const texts = new Set(dict.texts);
  const freq = new Map();
  const list = dict.patterns.map((parts) => {
    // Bo'sh joyga yopishgan so'z butun emas: «${n}da» — indeksga olinmaydi.
    const words = new Set(parts.flatMap((p, i) => {
      let s = p;
      if (i > 0) s = s.replace(/^[A-Za-z'‘’]+/, '');
      if (i < parts.length - 1) s = s.replace(/[A-Za-z'‘’]+$/, '');
      return wordsOf(s);
    }));
    for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
    const size = parts.join('').replace(/[^A-Za-z]/g, '').length;
    return { parts, words: [...words], size };
  });
  const index = new Map();
  const loose = [];
  for (const p of list) {
    const key = p.words.sort((a, b) => freq.get(a) - freq.get(b))[0];
    if (key) index.set(key, [...(index.get(key) || []), p]); else if (p.size > 3) loose.push(p);
  }
  const rx = (p) => {
    if (!p.rx) {
      // Qisqa andaza («… ta») faqat raqam bilan: «Fara 2 ta teshik» nomiga tegmasin.
      const hole = p.size < 5 && !/[A-Za-z]/.test(p.parts[0]) ? NUM : ANY;
      p.rx = new RegExp(`^${p.parts.map(esc).join(hole)}$`);
    }
    return p.rx;
  };
  const memo = new Map();

  function line(raw, depth) {
    const s = raw.trim();
    if (!/[A-Za-z]/.test(s)) return raw;
    const head = raw.slice(0, raw.indexOf(s));
    const tail = raw.slice(head.length + s.length);
    const got = core(s, depth);
    return got === null ? raw : head + got + tail;
  }
  function core(s, depth) {
    const flat = s.replace(/[\s\u00a0]+/g, ' ');
    if (texts.has(flat)) return convert(s, script);
    // Chetidagi belgi va raqam: «5 dona», «(3 kun)», «✅ Saqlandi».
    const m = /^([^A-Za-z]*)([\s\S]*?)([^A-Za-z'‘’]*)$/.exec(flat);
    if (m[1] || m[3]) {
      const c = m[2];
      if (texts.has(c) && (/ /.test(c) || (/^[a-z']+$/.test(c) && /\d/.test(m[1])) || !/\d/.test(m[1] + m[3]))) return convert(s, script);
    }
    if (depth > 3) return null;
    const tried = new Set();
    let best = null;
    const test = (p) => {
      if (tried.has(p) || (best && p.size <= best.p.size)) return;
      tried.add(p);
      const r = rx(p).exec(s);
      if (r) best = { p, r };
    };
    for (const w of new Set(wordsOf(s))) for (const p of index.get(w) || []) test(p);
    for (const p of loose) test(p);
    if (best) {
      let out = '';
      best.p.parts.forEach((part, i) => {
        // Bo'laklar alohida o'giriladi, lekin asl yozilishidagi bo'sh joy saqlanadi.
        out += convert(part, script);
        if (i < best.p.parts.length - 1) out += line(best.r[i + 1], depth + 1);
      });
      return out;
    }
    // Oldidagi belgi: «🛡️ Kafolat: 7 kun», «🔹 Chek #1 — …».
    const mark = /^[^\p{L}\d«"'(]+/u.exec(s)?.[0];
    if (mark && mark.length < s.length) { const c = core(s.slice(mark.length), depth + 1); if (c !== null) return mark + c; }
    if (/\d/.test(s) && wordsOf(s).every((w) => COMMON.has(w))) return convert(s, script);
    // «3 mahsulot, 2 xodim · Naqd»: bo'laklab. Bitta yolg'iz so'zga tegilmaydi (nom ichida bo'lishi mumkin).
    const bits = s.split(/( · |, | — |\. |: | \| |\s*\/\s*)/);
    if (bits.length > 1) {
      if (bits.every((b, i) => i % 2 || (/^[a-z' ]+$/.test(b) && texts.has(b)))) return bits.map((b, i) => (i % 2 ? b : convert(b, script))).join('');
      let hit = false;
      const out = bits.map((b, i) => {
        if (i % 2 || !/ /.test(b.trim())) return b;
        const c = core(b.trim(), 4);
        if (c === null) return b;
        hit = true;
        return b.replace(b.trim(), () => c);
      }).join('');
      if (hit) return out;
    }
    return null;
  }
  return (text) => {
    const s = String(text ?? '');
    if (!/[A-Za-z]/.test(s)) return s;
    let v = memo.get(s);
    if (v === undefined) {
      const whole = s.includes('\n') ? core(s.trim(), 0) : null;
      v = whole !== null && texts.has(s.trim().replace(/[\s\u00a0]+/g, ' ')) ? s.replace(s.trim(), () => whole) : s.split('\n').map((l) => line(l, 0)).join('\n');
      if (memo.size > 20000) memo.clear();
      memo.set(s, v);
    }
    return v;
  };
}
