// ---------------------------------------------------------------------
// (2026-12-30) ESLATMALAR. Do'kon egasi Posway'da yozadi yoki Claude/ChatGPT'ga
// ovoz bilan aytadi. Hech narsani o'zgartirmaydi: narx, qoldiq, kassa o'z joyida.
// data.eslatmalar = [{ id, text, at, due, by, source, told, done_at, done_by }]
//   due — qachon eslatish (ISO); null — vaqtsiz, bajarilguncha ro'yxatda turadi.
// ---------------------------------------------------------------------
import { readData, writeData, nextId, activeBranches, runInBranch } from '../db/store.js';
import { notifyOwners, tashkentToday } from './customerBot.js';
import { addNotice } from './notices.js';

const MAX_OPEN = 300;
const KEEP_DONE = 300;
const TZ = 5 * 3600000;
const rows = (data) => (Array.isArray(data.eslatmalar) ? data.eslatmalar : (data.eslatmalar = []));

// "2026-12-31" (soat 09:00) yoki "2026-12-31 15:30" / "2026-12-31T15:30" — Toshkent vaqti.
export function parseDue(v) {
  const s = String(v || '').trim();
  if (!s) return { due: null };
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(s);
  if (!m) return { error: "Vaqt YYYY-MM-DD yoki YYYY-MM-DD HH:MM ko'rinishida bo'lsin (Toshkent vaqti)" };
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4] ?? 9, m[5] ?? 0].map(Number);
  const t = Date.UTC(y, mo - 1, d, h, mi);
  const back = new Date(t);
  if (back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d || h > 23 || mi > 59) return { error: "Bunday sana yoki soat yo'q" };
  let due = t - TZ;
  if (due < Date.now() - 60000) {
    // Bugun, soati aytilmagan: hozir eslatiladi. Boshqa o'tgan vaqt — xato.
    if (m[4] === undefined && s.slice(0, 10) === tashkentToday()) due = Date.now();
    else return { error: "Bu vaqt o'tib ketgan. Keyingi vaqtni yozing" };
  }
  return { due: new Date(due).toISOString() };
}
export function dueText(iso) {
  if (!iso) return '';
  const s = new Date(Date.parse(iso) + TZ).toISOString();
  return `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)} ${s.slice(11, 16)}`;
}

export function addEslatma(data, { text, due, by = '', source = '' }) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length < 2) return { error: 'Eslatma matnini yozing' };
  if (t.length > 1000) return { error: "Eslatma juda uzun, 1000 belgidan oshmasin" };
  const when = parseDue(due);
  if (when.error) return when;
  const all = rows(data);
  const same = all.find((x) => !x.done_at && x.text === t && x.due === when.due);
  if (same) return { row: same, dup: true };
  if (all.filter((x) => !x.done_at).length >= MAX_OPEN) return { error: "Bajarilmagan eslatma juda ko'p. Avval eskilarini yoping" };
  // Vaqti hozir bo'lsa, darhol boradigan xabarning o'zi eslatma.
  const row = { id: nextId(data, 'eslatmalar'), text: t, at: new Date().toISOString(), due: when.due, by, source, told: !when.due || Date.parse(when.due) <= Date.now(), done_at: null, done_by: null };
  all.push(row);
  return { row };
}
export function finishEslatma(data, id, by) {
  const r = rows(data).find((x) => x.id === Number(id));
  if (!r) return { error: 'Eslatma topilmadi' };
  if (!r.done_at) { r.done_at = new Date().toISOString(); r.done_by = by || ''; }
  const done = rows(data).filter((x) => x.done_at);
  if (done.length > KEEP_DONE) {
    const old = new Set(done.sort((a, b) => a.done_at.localeCompare(b.done_at)).slice(0, done.length - KEEP_DONE).map((x) => x.id));
    data.eslatmalar = data.eslatmalar.filter((x) => !old.has(x.id));
  }
  return { row: r };
}
export function openEslatma(data) {
  return (data.eslatmalar || []).filter((x) => !x.done_at)
    .sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || b.id - a.id)
    .map(({ told, ...x }) => ({ ...x, late: !!x.due && Date.parse(x.due) <= Date.now() }));
}

const HEAD = (r) => (r.source ? `📌 Yangi eslatma (${r.source})` : '📌 Yangi eslatma');
// Tarixga yoziladi va egasining botiga boradi. Kalit har xabarni bir martalik qiladi.
async function tell(r, head, key) {
  const text = `${head}\n${r.text}${r.due ? `\n⏰ ${dueText(r.due)}` : ''}`;
  addNotice(text, { kind: 'eslatma', key });
  await notifyOwners(text);
}
export const tellNew = (r) => tell(r, HEAD(r), `eslatma-${r.id}`);

export async function runEslatma(now = Date.now()) {
  let sent = 0;
  for (const b of activeBranches()) {
    await runInBranch(b.id, async () => {
      const data = readData();
      const list = (data.eslatmalar || []).filter((x) => !x.done_at && !x.told && x.due && Date.parse(x.due) <= now);
      if (!list.length) return;
      for (const r of list) r.told = true; // avval belgilanadi: server qayta yonsa ham ikki marta bormasin
      writeData(data);
      for (const r of list) { await tell(r, '⏰ Eslatma vaqti keldi', `eslatma-${r.id}-vaqt`); sent += 1; }
    });
  }
  return sent;
}
export function startEslatmaWatch() {
  let busy = false;
  setInterval(() => { if (busy) return; busy = true; runEslatma().catch((e) => console.log(`⚠️ Eslatma: ${e.message}`)).finally(() => { busy = false; }); }, 30000);
}
