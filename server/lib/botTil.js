// ---------------------------------------------------------------------
// (2026-12-25) MIJOZLAR BOTI TILI (alifbo). Xabar doimgidek lotinda yoziladi,
// jo'natishdan oldin o'giriladi. Egasi va guruhga boradigan xabar o'zgarmaydi.
// Mijoz o'girilgan tugmani bossa, matn asliga qaytariladi — qolgan kod bilmaydi.
// ---------------------------------------------------------------------
import fs from 'fs';
import { isScript } from './alifbo.js';
import { makeTil } from './tilMatn.js';

let dict = null;
const ready = new Map();
const read = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));
const load = () => (dict ||= read('./tilRoyxat.json'));
export function tilOf(key) {
  if (key === 'lotin' || !isScript(key)) return null;
  if (!ready.has(key)) ready.set(key, makeTil(key === 'rus' ? read('./tilRus.json') : load(), key));
  return ready.get(key);
}
export function sayExtra(tr, extra) {
  const m = extra?.reply_markup;
  if (!tr || !m) return extra;
  const rows = (list) => list.map((r) => r.map((b) => (typeof b === 'string' ? tr(b) : { ...b, text: tr(b.text) })));
  return { ...extra, reply_markup: { ...m, ...(Array.isArray(m.inline_keyboard) ? { inline_keyboard: rows(m.inline_keyboard) } : {}), ...(Array.isArray(m.keyboard) ? { keyboard: rows(m.keyboard) } : {}), ...(m.input_field_placeholder ? { input_field_placeholder: tr(m.input_field_placeholder) } : {}) } };
}
// Pastdagi tugmalar belgi bilan boshlanadi («🧾 Qarzim»): faqat shular qaytariladi.
let back = null;
export function original(text) {
  const s = String(text || '');
  if (!s || /^[\p{L}\d/]/u.test(s)) return s;
  if (!back) {
    back = new Map();
    for (const t of load().texts) if (t.length <= 60 && !/^[\p{L}\d/]/u.test(t)) for (const k of ['kirill', 'yangi', 'rus']) { const c = tilOf(k)(t); if (c !== t) back.set(c, t); }
  }
  return back.get(s) || s;
}
