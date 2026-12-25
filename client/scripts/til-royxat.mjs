// ---------------------------------------------------------------------
// (2026-12-25) Posway'ning O'Z yozuvlari ro'yxatini koddan yig'adi:
//   node client/scripts/til-royxat.mjs   → client/src/lib/tilRoyxat.json (va server nusxasi)
// Faqat shu ro'yxatdagi yozuv o'giriladi. Ro'yxatda yo'q matn (mahsulot,
// mijoz nomi, izoh) qanday yozilgan bo'lsa, shunday qoladi.
// Yangi yozuv qo'shilsa, qayta ishga tushiring — test/til.mjs eslatadi.
// ---------------------------------------------------------------------
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { parse } = createRequire(path.join(root, 'client/package.json'))('@babel/parser');
// Bu fayllardagi so'zlar yozuv emas, qidiruv lug'ati yoki maxfiy kod.
const SKIP_FILE = /(webCategory|searchText|dupMatch|textCase|alifbo|tilRoyxat|localLib|xlsxLite|costCode|mcpTools|mcp|aiExtract|botTil|store)\.js$|\/test\//;
const SKIP_PROP = new Set(['className', 'key', 'id', 'type', 'href', 'src', 'd', 'viewBox', 'style', 'to', 'name', 'htmlFor', 'inputMode', 'autoComplete', 'method', 'role', 'fill', 'stroke', 'width', 'height', 'rel', 'target', 'accept', 'loading', 'perm', 'path', 'family', 'fontFamily', 'mode', 'state', 'callback_data', 'url', 'headers']);
const LABEL_PROP = new Set(['label', 'name', 'title', 'text', 'hint', 'error', 'message', 'unit', 'sub', 'note', 'why', 'head', 't', 'x']);
const letters = (s) => (s.match(/[A-Za-z]/g) || []).length;
const code = (s) => /[{}<>]|\[[\w-]+[\]=]|=>|;\s*$|^\s*[.#][\w-]|var\(|^\w+\(|px\b|rgba?\(|^[a-z]+[A-Z]\w*$|^[a-z0-9]+([-_][a-z0-9]+)+$|\bSELECT\b|\bINSERT\b|\bWHERE\b|^\/|^https?:|^data:|^application\/|^image\/|\\/.test(s);

const texts = new Set();
const patterns = new Map();
const tidy = (s) => s.replace(/\s+/g, ' ').trim();
function addText(raw, loose) {
  // Ko'p qatorli xabar qator-qator ham o'giriladi.
  for (const part of new Set([raw, ...raw.split('\n')])) {
    const s = tidy(part);
    if (letters(s) < 2 || s.length > 1500 || code(s)) continue;
    if (!loose && /^[a-z0-9]+$/.test(s)) continue; // 'naqd', 'karta' — koddagi belgi bo'lishi mumkin
    texts.add(s);
  }
}
const SIDES = /^(chap|o'ng|oldi|orqa)$/i;
function addPattern(parts) {
  // Chek kabi HTML andaza: teglar olib tashlanadi, orasidagi har yozuv alohida.
  if (parts.some((x) => /<\/?[a-z]/i.test(x))) {
    const flatHtml = parts.join('\u0002').replace(/<style[\s\S]*?<\/style>/gi, '<x>').replace(/<[^<>]*>/g, '\u0003');
    for (const seg of flatHtml.split('\u0003')) { const p = seg.split('\u0002'); if (letters(p.join('')) > 1) { if (p.length === 1) addText(p[0], true); else addPattern(p); } }
    return;
  }
  for (const row of splitLines(parts)) {
    const p = row.map((x) => x.replace(/\s+/g, ' '));
    p[0] = p[0].trimStart();
    p[p.length - 1] = p[p.length - 1].trimEnd();
    if (p.length === 1) { addText(p[0], true); continue; }
    const words = p.join(' ').match(/[A-Za-z'‘’]{2,}/g) || [];
    if (!words.length || words.every((w) => SIDES.test(w)) || p.some(code) || p.length > 12) continue;
    patterns.set(p.join('\u0001'), p);
  }
}
function splitLines(parts) {
  const rows = [[]];
  parts.forEach((x, i) => {
    const seg = x.split('\n');
    seg.forEach((s, j) => { if (j) rows.push([s]); else if (i) rows.at(-1).push(s); else rows.at(-1).push(s); });
  });
  return rows;
}
const cooked = (q) => q.value.cooked ?? q.value.raw;
// 'a' + b + `c` → bitta andaza
function flat(n) {
  if (n.type === 'BinaryExpression' && n.operator === '+') { const a = flat(n.left); const b = flat(n.right); if (!a && !b) return null; return join(a || ['', ''], b || ['', '']); }
  if (n.type === 'StringLiteral') return [n.value];
  if (n.type === 'TemplateLiteral') return n.quasis.map(cooked);
  if (n.type === 'ParenthesizedExpression') return flat(n.expression);
  return null;
}
const join = (a, b) => [...a.slice(0, -1), a.at(-1) + b[0], ...b.slice(1)];

function walk(n, ctx) {
  if (!n || typeof n.type !== 'string') return;
  switch (n.type) {
    case 'CallExpression': if (n.callee.object?.name === 'console') return; inner(n); return;
    case 'ImportDeclaration': case 'ExportAllDeclaration': case 'RegExpLiteral': return;
    case 'JSXText': addText(n.value.split('\n').map((l) => l.trim()).filter(Boolean).join(' '), true); return;
    case 'JSXAttribute': {
      const k = String(n.name.name);
      if (SKIP_PROP.has(k)) { if (n.value?.type === 'JSXExpressionContainer') inner(n.value.expression); return; }
      walk(n.value, { loose: false });
      return;
    }
    case 'JSXExpressionContainer': walk(n.expression, { loose: ctx?.jsx !== false }); return;
    case 'StringLiteral': addText(n.value, ctx?.loose); return;
    case 'TemplateLiteral': addPattern(n.quasis.map(cooked)); n.expressions.forEach((e) => walk(e, { loose: true })); return;
    case 'BinaryExpression': {
      if (n.operator === '+') { const p = flat(n); if (p) { addPattern(p); } walk(n.left, { loose: true }); walk(n.right, { loose: true }); return; }
      // a === 'naqd' — solishtirish, yozuv emas
      for (const s of [n.left, n.right]) if (s.type !== 'StringLiteral') walk(s, {});
      return;
    }
    case 'ConditionalExpression': walk(n.test, {}); walk(n.consequent, ctx); walk(n.alternate, ctx); return;
    case 'LogicalExpression': walk(n.left, n.operator === '&&' ? {} : ctx); walk(n.right, ctx); return;
    case 'SwitchCase': n.consequent.forEach((x) => walk(x, {})); return;
    case 'ObjectProperty': {
      const k = n.key.name ?? n.key.value;
      if (n.computed) walk(n.key, {});
      if (SKIP_PROP.has(k) && !LABEL_PROP.has(k)) { if (n.value.type !== 'StringLiteral') inner(n.value); return; }
      walk(n.value, { loose: LABEL_PROP.has(k) });
      return;
    }
    case 'MemberExpression': case 'OptionalMemberExpression': walk(n.object, {}); if (n.computed && n.property.type !== 'StringLiteral') walk(n.property, {}); return;
    default: inner(n);
  }
}
function inner(n) {
  for (const k of Object.keys(n)) {
    if (k === 'loc' || k === 'leadingComments' || k === 'trailingComments' || k === 'extra') continue;
    const v = n[k];
    if (Array.isArray(v)) v.forEach((x) => walk(x, {})); else if (v && typeof v === 'object') walk(v, {});
  }
}
const files = [];
const dir = (d) => { for (const f of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const p = `${d}/${f.name}`; if (f.isDirectory()) { if (!/node_modules|dist/.test(f.name)) dir(p); } else if (/\.jsx?$/.test(f.name) && !SKIP_FILE.test(p)) files.push(p); } };
['client/src', 'server/lib', 'server/routes', 'server/middleware', 'server/db'].forEach(dir);
for (const f of files.sort()) walk(parse(fs.readFileSync(path.join(root, f), 'utf8'), { sourceType: 'module', plugins: ['jsx'] }).program, {});
["Savdo va foyda (davr bo'yicha)", "Cheklar ro'yxati", "Mijoz ma'lumoti", "Ta'minotchilar va kirimlar", "Ovozli yuk kirim — ro'yxatni tekshirish", "Ovozli yuk kirim — Posway'ga yuborish", 'Kutilayotgan kirimlar holati', 'dona', 'komplekt', 'metr', 'litr', 'naqd', 'karta', 'aralash', 'nasiya', 'qarz', 'ta', 'kun', 'soat', 'yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba', 'hozir', 'boshqa', 'jami', 'rasm', 'tavsif', 'mashina', 'kategoriya', 'Oynalar', 'Motor', 'Tormoz', 'Yurish qismi', 'Kuzov', 'Elektrika va chiroqlar', 'Salon', 'Filtr va moylar', 'Boshqa', 'cheksiz'].forEach((x) => texts.add(x));

for (const d of ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba']) addPattern([`${d}, `, '']);
addPattern(["Do'kon ", ' · Ombor ', '']);
// Mashina nomlari misol sifatida turgan yozuvlar ham qoladi, ularni alifbo.js o'zi himoya qiladi.
const rows = (list) => `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
const out = `{"texts":${rows([...texts].sort())},"patterns":${rows([...patterns.values()].sort((a, b) => (a.join() < b.join() ? -1 : 1)))}}\n`;
const targets = ['client/src/lib/tilRoyxat.json', 'server/lib/tilRoyxat.json'].map((p) => path.join(root, p));
if (process.argv.includes('--tekshir')) {
  const bad = targets.filter((t) => !fs.existsSync(t) || fs.readFileSync(t, 'utf8') !== out);
  if (bad.length) { console.log(`Eskirgan: ${bad.join(', ')}. Ishga tushiring: node client/scripts/til-royxat.mjs`); process.exit(1); }
  console.log('Yangi');
} else { for (const t of targets) fs.writeFileSync(t, out); console.log(`${texts.size} yozuv, ${patterns.size} andaza, ${Math.round(out.length / 1024)} KB`); }
