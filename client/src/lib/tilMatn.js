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

// RUSCHA harfma-harf emas, tarjima lug'ati bilan (tilRus.json: "o'zbekcha" → "ruscha").
// Bo'sh joylar {1}, {2} deb yozilgan, ruschada o'rni almashishi mumkin. Lug'atda
// yo'q gap butunligicha o'zbekcha qoladi.
const RUS_WORDS = { "so'm": 'сум', mln: 'млн', ming: 'тыс.', dona: 'шт.', ta: 'шт.', xil: 'видов', kun: 'дн.', soat: 'ч', daqiqa: 'мин.', komplekt: 'компл.', metr: 'м', litr: 'л', naqd: 'наличные', karta: 'карта', nasiya: 'в долг', aralash: 'смешанная', qarz: 'долг', muddat: 'срок', muddati: 'срок', kafolat: 'гарантия', chek: 'чек', jami: 'итого', savdo: 'продажи', kirim: 'приход', qaytgan: 'возврат', qoldiq: 'остаток', qoldi: 'осталось', chegirma: 'скидка', foiz: 'процент', va: 'и', '+': '+', yil: 'г.', oy: 'мес.', hafta: 'нед.' };
// Ruscha son va kun: «1 чек, 3 чека, 5 чеков», «25 декабря».
const FORMS = 'товар,товара,товаров|клиент,клиента,клиентов|чек,чека,чеков|заказ,заказа,заказов|магазин,магазина,магазинов|филиал,филиала,филиалов|сотрудник,сотрудника,сотрудников|поставщик,поставщика,поставщиков|должник,должника,должников|вид,вида,видов|строка,строки,строк|продажа,продажи,продаж|приход,прихода,приходов|запись,записи,записей|день,дня,дней|этикетка,этикетки,этикеток|комплект,комплекта,комплектов|изменение,изменения,изменений|знак,знака,знаков|часть,части,частей|корзина,корзины,корзин'.split('|').map((x) => x.split(','));
const FORM = new Map(FORMS.flatMap((f) => f.map((w) => [w, f])));
const MONTH = { январь: 'января', февраль: 'февраля', март: 'марта', апрель: 'апреля', май: 'мая', июнь: 'июня', июль: 'июля', август: 'августа', сентябрь: 'сентября', октябрь: 'октября', ноябрь: 'ноября', декабрь: 'декабря' };
export const rusForms = (s) => s
  .replace(/(\d)[- ]([А-Яа-я]+)/g, (all, d, m) => (MONTH[m.toLowerCase()] ? `${d} ${MONTH[m.toLowerCase()]}` : all))
  .replace(/(^|[^\d.,№#])((?:[А-Яа-я]+ )?)(\d[\d \u00a0]*)( )([а-я]+)(?![а-я])/g, (all, a, before, num, gap, w) => {
    const f = FORM.get(w);
    if (!f || /^(больше|меньше|менее|более|до|от|у|из|для|в|на|минимум|по) $/i.test(before)) return all;
    const n = Number(num.replace(/\D/g, '')); const t = n % 100; const o = n % 10;
    return a + before + num + gap + f[t > 10 && t < 20 ? 2 : o === 1 ? 0 : o > 1 && o < 5 ? 1 : 2];
  });
const EDGE = /^([^\p{L}\d{«"'(]*)([\s\S]*?)([\s:…]*)$/u;
function rusDict(map) {
  const texts = []; const patterns = [];
  for (const [uz, ru] of Object.entries(map)) {
    if (/\{\d+\}/.test(uz)) { const parts = uz.split(/\{\d+\}/); parts.ru = ru.split(/\{(\d+)\}/); patterns.push(parts); } else texts.push(uz);
  }
  return { texts, patterns };
}

export function makeTil(source, script) {
  const rus = script === 'rus' ? source : null;
  if (!rus && script !== 'kirill' && script !== 'yangi') return (s) => s;
  const dict = rus ? rusDict(rus) : source;
  const texts = new Set(dict.texts);
  const whole = (s) => (rus ? rus[s.replace(/[\s\u00a0]+/g, ' ')] ?? s : convert(s, script));
  const COMMON_OK = (w) => (rus ? w in RUS_WORDS : COMMON.has(w));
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
    return { parts, words: [...words], size, ru: parts.ru };
  });
  const index = new Map();
  const loose = [];
  for (const p of list) {
    const key = p.words.sort((a, b) => freq.get(a) - freq.get(b))[0];
    if (key) index.set(key, [...(index.get(key) || []), p]); else if (p.size > 3 || p.ru) loose.push(p);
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
    if (texts.has(flat)) return whole(s);
    // Chetidagi belgi va raqam: «5 dona», «(3 kun)», «✅ Saqlandi».
    const m = /^([^A-Za-z]*)([\s\S]*?)([^A-Za-z'‘’]*)$/.exec(flat);
    if (m[1] || m[3]) {
      const c = m[2];
      if (texts.has(c) && (/ /.test(c) || (/^[a-z']+$/.test(c) && /\d/.test(m[1])) || !/\d/.test(m[1] + m[3]))) return rus ? m[1] + whole(c) + m[3] : convert(s, script);
    }
    if (rus) {
      const e = EDGE.exec(s);
      if ((e[1] || e[3]) && e[2]) { const c = core(e[2], depth); return c === null ? null : e[1] + c + e[3]; }
    }
    if (depth > 3) return null;
    const tried = new Set();
    let best = null;
    const test = (p) => {
      if (tried.has(p) || (best && p.size <= best.p.size)) return;
      tried.add(p);
      const r = rx(p).exec(s);
      // Ruschada faqat qo'shimchali andaza («…dan …ga») ism ichiga tushib qolmasin: ichidagisi tanish bo'lsagina.
      if (r && p.ru && !p.words.length && r.slice(1).some((h) => /^\s*[A-Za-z]/.test(h) && line(h, 4) === h)) return;
      if (r) best = { p, r };
    };
    for (const w of new Set(wordsOf(s))) for (const p of index.get(w) || []) test(p);
    for (const p of loose) test(p);
    if (best?.p.ru) {
      const holes = best.r.slice(1).map((x) => line(x, depth + 1));
      return best.p.ru.map((x, i) => (i % 2 ? holes[x - 1] ?? '' : x)).join('');
    }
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
    if (/\d/.test(s) && wordsOf(s).every(COMMON_OK)) return rus ? s.replace(/[A-Za-z][A-Za-z'‘’]*/g, (w) => { const v = RUS_WORDS[w.toLowerCase()]; return /^[A-Z]/.test(w) ? v[0].toUpperCase() + v.slice(1) : v; }) : convert(s, script);
    // «3 mahsulot, 2 xodim · Naqd»: bo'laklab. Bitta yolg'iz so'zga tegilmaydi (nom ichida bo'lishi mumkin).
    const bits = s.split(/( · |, | — |\. |: | \| |\s*\/\s*)/);
    if (bits.length > 1) {
      if (bits.every((b, i) => i % 2 || (/^[a-z' ]+$/.test(b) && texts.has(b)))) return bits.map((b, i) => (i % 2 ? b : whole(b))).join('');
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
      const all = s.includes('\n') ? core(s.trim(), 0) : null;
      v = all !== null && texts.has(s.trim().replace(/[\s\u00a0]+/g, ' ')) ? s.replace(s.trim(), () => all) : s.split('\n').map((l) => line(l, 0)).join('\n');
      if (rus && v !== s) v = rusForms(v);
      if (memo.size > 20000) memo.clear();
      memo.set(s, v);
    }
    return v;
  };
}
