// ---------------------------------------------------------------------
// (2026-12-25) MAGAZIN KATEGORIYASI — mahsulot nomidan o'zi aniqlanadi.
//
//  • Kirimda hech narsa so'ralmaydi: «Damas bokovoy oyna» → Oynalar.
//  • Nomdagi OXIRGI tanish so'z hal qiladi: «motor moyi» → Filtr va moylar.
//  • Qo'lda tanlansa (p.web_category), o'sha turadi.
//  • Topilmasa — «Boshqa».
//  • Ro'yxat va so'zlar: data.meta.web_categories = [{ name, words }].
// ---------------------------------------------------------------------
import { skeleton } from './searchText.js';

export const OTHER = 'Boshqa';
const DEFAULTS = [
  ['Oynalar', 'oyna, stekla, steklo, labavoy, labovoy, lobovoy, bakavoy, bokovoy, forchka, fortochka, zerkalo, ko\'zgu, steklopodyomnik'],
  ['Motor', 'motor, dvigatel, porshen, kolso, vkladish, prokladka, klapan, remen, rolik, tasma, zanjir, pompa, pompasi, radiator, termostat, patrubok, golovka, raspredval, kolenval, salnik, karburator, inzhektor, forsunka, drossel, glushitel, kollektor, benzonasos, nasos, maxovik, stsepleniye, sepleniya, korzina, vijimnoy, korobka, uzatma, ventilyator, remen generator'],
  ['Tormoz', 'tormoz, kolodka, support, suport, tormozniy, baraban, kolodkasi, abs'],
  ['Yurish qismi', 'amortizator, amartizator, sharavoy, sharovoy, stupitsa, stupisa, podshipnik, padshipnik, richag, rychag, stabilizator, saylentblok, salentblok, nakonechnik, tyaga, reyka, rulevoy, pruzhina, prujina, stoyka, granat, vnutrenniy, shrus, poluos, disk, balon, shina, g\'ildirak, kolpak, balka, opora, podushka, tirsak'],
  ['Kuzov', 'bamper, kapot, krilo, krila, qanot, eshik, dver, bagaj, bagajnik, reshotka, panjara, porog, lyuk, zamok, qulf, ruchka, dastak, petlya, molding, podkrilnik, usilitel, kuzov, tros, spoyler, shit, brizgovik, dvornik, shyotka, shotka'],
  ['Elektrika va chiroqlar', 'fara, stop, povorotnik, chiroq, lampa, lampochka, led, tumanka, akkumulyator, akumlyator, generator, starter, startyor, datchik, rele, predoxranitel, provod, sim, svecha, svechasi, katushka, signal, knopka, vklyuchatel, pereklyuchatel, magnitola, kamera, antenna, zaryadka'],
  ['Salon', 'salon, chexol, polik, kovrik, rul, sidenye, orindiq, torpeda, panel, potolok, remni, kozirek, kozirok, bardachok, obshivka, parda, chekxol, hid, pechka'],
  ['Filtr va moylar', 'filtr, filter, moy, maslo, yog\', antifriz, tosol, smazka, solidol, prisadka, tormozuha, dot4, nigrol'],
];
export const defaultCategories = () => [...DEFAULTS.map(([name, w]) => ({ name, words: w.split(',').map((x) => x.trim()) })), { name: OTHER, words: [] }];

export function getCategories(data) {
  const own = data.meta?.web_categories;
  const list = Array.isArray(own) && own.length ? own : defaultCategories();
  return list.some((c) => c.name === OTHER) ? list : [...list, { name: OTHER, words: [] }];
}

const ENDS = ['', 'i', 'si', 'ni', 'lar', 'lari', 'a'].map((x) => skeleton(x));
const prepared = new WeakMap();
function prep(list) {
  let m = prepared.get(list);
  if (!m) {
    m = list.flatMap((c, i) => (c.words || []).map((w, n) => ({ c: c.name, i, n, parts: skeleton(w).split(' ').filter(Boolean), learned: (c.learned || []).includes(w) })).filter((x) => x.parts.length));
    prepared.set(list, m);
  }
  return m;
}
const wordFits = (word, key) => (key.length >= 4 ? word.startsWith(key) : word.startsWith(key) && ENDS.includes(word.slice(key.length)));

const std = defaultCategories();
const names = new WeakMap(); // ro'yxat → nom → kategoriya
export function autoCategory(data, name) {
  const own = data.meta?.web_categories;
  const list = Array.isArray(own) && own.length ? own : std;
  let memo = names.get(list);
  if (!memo) names.set(list, memo = new Map());
  const text = String(name || '');
  if (memo.has(text)) return memo.get(text);
  const words = skeleton(text).split(' ').filter(Boolean);
  let best = null;
  for (const k of prep(list)) {
    for (let at = words.length - k.parts.length; at >= 0; at--) {
      if (!k.parts.every((x, j) => wordFits(words[at + j], x))) continue;
      const end = at + k.parts.length;
      const len = k.parts.join('').length;
      // O'zi o'rgatgan so'z ustun, keyin nomda oxirroq turgani, keyin uzunrog'i.
      if (!best || (k.learned - best.learned || end - best.end || len - best.len) > 0) best = { c: k.c, learned: k.learned, end, len };
      break;
    }
  }
  const out = best?.c || OTHER;
  if (memo.size > 20000) memo.clear();
  memo.set(text, out);
  return out;
}
export function categoryOf(data, p) {
  if (p.web_category && getCategories(data).some((c) => c.name === p.web_category)) return p.web_category;
  return autoCategory(data, p.name);
}

const clean = (s, n = 30) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
export function saveCategories(data, raw) {
  const before = getCategories(data);
  const out = [];
  const renamed = new Map();
  for (const c of (Array.isArray(raw) ? raw : []).slice(0, 40)) {
    const name = clean(c?.name);
    if (!name) continue;
    if (out.some((x) => x.name.toLowerCase() === name.toLowerCase())) return { error: `«${name}» ikki marta yozilgan` };
    const was = before.find((x) => x.name === c.old);
    if (was && was.name !== name) renamed.set(was.name, name);
    const words = [...new Set((Array.isArray(c.words) ? c.words : String(c.words || '').split(',')).map((w) => clean(w)).filter((w) => skeleton(w).length > 1))].slice(0, 200);
    const learned = (was?.learned || []).filter((w) => words.includes(w));
    out.push({ name, words, ...(learned.length ? { learned } : {}) });
  }
  if (!out.length) return { error: 'Kamida bitta kategoriya kerak' };
  // «Boshqa» doim bor: topilmagani shunga tushadi.
  if (!out.some((c) => c.name === OTHER)) out.push({ name: OTHER, words: [] });
  for (const p of data.products || []) if (p.web_category) p.web_category = renamed.get(p.web_category) || (out.some((c) => c.name === p.web_category) ? p.web_category : null);
  if (!data.meta) data.meta = {};
  data.meta.web_categories = out;
  return { categories: getCategories(data) };
}

// Qo'lda tanlangandan keyin: «shu so'z bor boshqalari ham o'tsinmi?»
// Nomdagi so'zlardan qaysi biri nechta boshqa mahsulotni ko'chiradi.
export function learnOptions(data, p, category) {
  if (!category || category === OTHER) return [];
  const others = (data.products || []).filter((x) => !x.is_deleted && Number(x.id) !== Number(p.id) && !x.web_category && autoCategory(data, x.name) !== category);
  const carWords = new Set((data.products || []).flatMap((x) => skeleton(x.car_models).split(' ')).concat('neksiya nexia matiz damas labo spark cobalt lacetti gentra jentra tico malibu captiva tracker onix orlando epica chap ong oldi orqa yangi original'.split(' ').map(skeleton)));
  const seen = new Set();
  const out = [];
  for (const w of String(p.name || '').split(/[\s,./()\-]+/)) {
    const k = skeleton(w);
    if (k.length < 3 || /\d/.test(k) || carWords.has(k) || seen.has(k)) continue;
    seen.add(k);
    const hit = others.filter((x) => skeleton(x.name).split(' ').some((y) => wordFits(y, k)));
    if (hit.length) out.push({ word: w, n: hit.length, names: hit.slice(0, 3).map((x) => x.name) });
  }
  return out.sort((a, b) => b.n - a.n).slice(0, 4);
}
export function learnWord(data, word, category) {
  const w = clean(word);
  if (skeleton(w).length < 3) return { error: "So'z juda qisqa" };
  const list = getCategories(data).map((c) => ({ ...c, words: [...(c.words || [])], learned: [...(c.learned || [])] }));
  const c = list.find((x) => x.name === category);
  if (!c || c.name === OTHER) return { error: 'Kategoriya topilmadi' };
  // Bir so'z ikki kategoriyada turmaydi.
  for (const x of list) if (x !== c) { x.words = x.words.filter((y) => skeleton(y) !== skeleton(w)); x.learned = x.learned.filter((y) => skeleton(y) !== skeleton(w)); }
  if (!c.words.includes(w)) c.words.push(w);
  if (!c.learned.includes(w)) c.learned.push(w);
  if (!data.meta) data.meta = {};
  data.meta.web_categories = list;
  return { ok: true };
}
