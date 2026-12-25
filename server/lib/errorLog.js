// ---------------------------------------------------------------------
// (2026-12-25) XATOLAR RO'YXATI. Posway'da nimadir ishlamasa, o'zi yozib
// qo'yadi: server xatosi ham, ekrandagi xato ham. Usta ko'rikda shundan
// boshlaydi. Mijoz ismi, summa va so'rov matni YOZILMAYDI — faqat xato joyi.
// ---------------------------------------------------------------------
import { mainData, runInBranch, writeData, MAIN_BRANCH } from '../db/store.js';

const MAX = 100;
let timer = null;
const tidy = (s, n) => String(s || '').replace(/https?:\/\/[^\s)]+?\/(assets\/)?/g, '').replace(/\d{5,}/g, '#').replace(/[A-Za-z0-9_-]{32,}/g, '#').slice(0, n);

export function addError({ kind, text, where, stack }) {
  try {
    const d = mainData();
    if (!d.meta) d.meta = {};
    const list = Array.isArray(d.meta.error_log) ? d.meta.error_log : (d.meta.error_log = []);
    const e = { kind, text: tidy(text, 300) || "Noma'lum xato", where: tidy(where, 120), stack: tidy(String(stack || '').split('\n').slice(0, 6).join('\n'), 900) };
    const at = new Date().toISOString();
    const old = list.find((x) => x.kind === e.kind && x.text === e.text && x.where === e.where);
    if (old) { old.n += 1; old.last = at; if (e.stack) old.stack = e.stack; } else list.push({ id: (list.at(-1)?.id || 0) + 1, n: 1, first: at, last: at, ...e });
    if (list.length > MAX) list.splice(0, list.length - MAX);
    if (!timer) timer = setTimeout(() => { timer = null; runInBranch(MAIN_BRANCH, () => writeData(mainData())); }, 3000);
  } catch (err) { console.error('⚠️ Xato yozilmadi:', err.message); }
}
export const errors = () => [...(mainData().meta?.error_log || [])].sort((a, b) => (a.last < b.last ? 1 : -1));
export function clearErrors() { const d = mainData(); if (d.meta) d.meta.error_log = []; runInBranch(MAIN_BRANCH, () => writeData(d)); }
