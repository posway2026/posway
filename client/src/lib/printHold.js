// ---------------------------------------------------------------------
// (2026-12-22) PRINTER O'CHIQ — chek «Navbatdagi cheklar»ga qo'yiladi.
// Internet ham bo'lmasa, shu kompyuterda turadi va internet kelganda
// ro'yxatga o'tadi (PrintStation).
// ---------------------------------------------------------------------
import { api } from '../api.js';
import { branchKey } from './branch.js';

const KEY = branchKey('posway_print_local');
const read = () => { try { const x = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(x) ? x : []; } catch { return []; } };
const write = (x) => { if (x.length) localStorage.setItem(KEY, JSON.stringify(x)); else localStorage.removeItem(KEY); };

export function queueChanged() { window.dispatchEvent(new CustomEvent('posway:print-queue')); }

export async function holdPrint(html, { kind, widthMm, copies, title }, reason) {
  const job = { kind, html, widthMm, copies, title, held: reason };
  try {
    await api.createPrintJob(job);
  } catch (e) {
    if (!e.network) return false;
    try { write([...read(), job].slice(-20)); } catch { return false; } // joy qolmagan
  }
  queueChanged();
  return true;
}

let busy = false;
export async function flushLocalPrints() {
  if (busy || !read().length) return;
  busy = true;
  try {
    while (read().length) {
      await api.createPrintJob(read()[0]);
      write(read().slice(1));
    }
    queueChanged();
  } catch { /* internet hali yo'q */ } finally { busy = false; }
}
