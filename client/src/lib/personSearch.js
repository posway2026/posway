// (2026-12-24) Mijoz/ta'minotchini ism yoki telefon bo'yicha qidirish — hamma joyda bitta qoida.
// Telefon qanday yozilgan bo'lsa ham («+998 90 111 00 64», «901110064») faqat raqamlari
// solishtiriladi: oxirgi 4 tasi («0064», «00 64»), o'rtasi yoki to'lig'i bilan ham topiladi.
import { textScore } from './searchText.js';

const digits = (v) => String(v || '').replace(/\D/g, '');
const norm = (v) => String(v || '').toLowerCase().replace(/[ʻʼ`‘’]/g, "'").replace(/\s+/g, ' ').trim();
const fullPhone = (v) => { const d = digits(v); return d.length === 9 ? `998${d}` : d; };

// 0 — mos emas; 0.5 — faqat xato yozilgan bo'lsa; 1 — topildi; 2 — telefon aynan shu raqamlar bilan tugaydi (ro'yxatda birinchi).
export function personMatch(query, name, phone) {
  const q = norm(query);
  if (!q) return 1;
  // Harf bor bo'lsa — bu ism («test 2»), telefon emas.
  const d = /^[\d\s+()\-./]+$/.test(q) ? digits(q) : '';
  const p = d ? fullPhone(phone) : '';
  if (d.length >= 3 && p.endsWith(d)) return 2;
  if (norm(name).includes(q) || (d && p.includes(d))) return 1;
  if (d) return 0;
  const r = textScore(q, [name]); // «shuh» → «ШУХРАТ», «prntx» → «Printx»; xato yozilgani — 0.5
  return r ? (r.weak ? 0.5 : 1) : 0;
}

export function findPeople(list, query, nameOf = (x) => x.full_name) {
  if (!norm(query)) return list;
  const hits = list.map((x) => [personMatch(query, nameOf(x), x.phone), x]).filter(([m]) => m);
  const best = hits.some(([m]) => m >= 1) ? hits.filter(([m]) => m >= 1) : hits;
  return [...best.filter(([m]) => m === 2), ...best.filter(([m]) => m < 2)].map(([, x]) => x);
}
