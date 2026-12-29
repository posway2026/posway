// ---------------------------------------------------------------------
// (2026-12-29) BILDIRISHNOMALAR TARIXI. Do'kon egasiga borgan har bir xabar
// (bot, xavfsizlik, kam qoldi, qarz muddati, limitdan oshish) shu yerda qoladi.
// Har filialniki alohida. Eng oxirgi 3000 tasi saqlanadi.
// ---------------------------------------------------------------------
import { readData, writeData } from '../db/store.js';

const MAX = 3000;
const DAY = 86400000;

// key berilsa — shu voqea faqat bir marta yoziladi. Berilmasa, bir xil matn
// bir kun ichida takrorlanmaydi (yetib bormagan xabar qayta yuborilganda).
export function addNotice(text, { key = '', kind = 'xabar', at, save = true } = {}) {
  const t = String(text || '').replace(/<[^>]+>/g, '').trim().slice(0, 3000);
  if (!t) return false;
  const data = readData();
  if (!Array.isArray(data.notices)) data.notices = [];
  const now = Date.now();
  if (data.notices.some((n) => (key ? n.key === key : n.text === t && now - Date.parse(n.at) < DAY))) return false;
  const id = data.notices.reduce((m, n) => Math.max(m, n.id), 0) + 1;
  data.notices.push({ id, at: at || new Date().toISOString(), kind, text: t, ...(key ? { key } : {}) });
  if (data.notices.length > MAX) data.notices.splice(0, data.notices.length - MAX);
  if (save) writeData(data);
  return true;
}

export const listNotices = (data) => [...(data.notices || [])].reverse().map(({ id, at, kind, text }) => ({ id, at, kind, text }));
