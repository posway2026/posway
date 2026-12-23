// ---------------------------------------------------------------------
// (2026-12-14) KUTILAYOTGAN KIRIM — egasining Telegram botiga xabar.
//
// Bot faqat XABAR beradi (kirim qilmaydi, tasdiqlamaydi): to'liq
// tekshirish va tuzatish Posway'dagi kirim formasida bo'ladi.
//  - yangi kutilayotgan kirim kelganda — darhol;
//  - 1 kun tasdiqlanmay tursa — eslatma, keyin har kuni bir marta
//    (kirim qilinmaguncha yoki bekor qilinmaguncha).
// ---------------------------------------------------------------------
import { readData, writeData, forEachBranch } from '../db/store.js';
import { isConfigured } from './telegram.js';
import { notifyOwners } from './customerBot.js';
import { APP_URL } from './tgLink.js';
import { pendingList, pendingSummaryText, REMIND_AFTER_MS } from './pendingKirim.js';

function openButton(id) {
  return {
    reply_markup: {
      inline_keyboard: [[{ text: "📱 Posway'da ochish", web_app: { url: `${APP_URL}/?tg=1&goto=${encodeURIComponent(`/kutilayotgan-kirimlar?ochish=${id}`)}` } }]],
    },
  };
}

async function send(text, id) {
  if (!isConfigured()) return 0;
  // web_app tugma ishlamasa (masalan APP_URL https emas) — tugmasiz yuboramiz.
  const n = await notifyOwners(text, openButton(id));
  if (n > 0) return n;
  return notifyOwners(text);
}

export function notifyNewPendingKirim(rec) {
  send(pendingSummaryText(rec), rec.id).catch((e) => console.log(`⚠️ Kutilayotgan kirim xabari: ${e.message}`));
}

// (2026-12-20) Excel / «Gapirib kirim» — katta ro'yxat bir nechta kutilayotgan
// kirimga bo'linadi; botga har biri uchun emas, BITTA xabar ketadi.
export function notifyPendingBatch(recs) {
  if (!recs.length) return;
  if (recs.length === 1) { notifyNewPendingKirim(recs[0]); return; }
  const money = (n) => String(Math.round(Number(n || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + " so'm";
  const items = recs.reduce((s, r) => s + r.items.length, 0);
  const total = recs.reduce((s, r) => s + Number(r.total || 0), 0);
  const text = [
    `📥 ${recs.length} ta yangi kutilayotgan kirim (#${recs[0].id}–#${recs[recs.length - 1].id})`,
    `${recs[0].payment?.mode === 'boshlangich' ? "📦 Do'konda oldindan bor mahsulot" : `Ta'minotchi: ${recs[0].supplier_name}`}`,
    `${items} xil mahsulot, jami ${money(total)}`,
    `Yubordi: ${recs[0].source || ''}${recs[0].created_by ? ` (${recs[0].created_by})` : ''}`,
    '',
    "Posway'da tekshirib «Saqlash» bosilgandagina kirim bo'ladi.",
  ].join('\n');
  send(text, recs[0].id).catch((e) => console.log(`⚠️ Kutilayotgan kirim xabari: ${e.message}`));
}

export async function runPendingKirimReminders() {
  const data = readData();
  const now = Date.now();
  const due = pendingList(data).filter((p) => {
    if (p.status !== 'pending') return false;
    if (now - Date.parse(p.created_at) < REMIND_AFTER_MS) return false;
    return !p.last_reminded_at || now - Date.parse(p.last_reminded_at) >= REMIND_AFTER_MS;
  });
  if (due.length === 0) return 0;
  for (const p of due) p.last_reminded_at = new Date(now).toISOString();
  writeData(data);
  for (const p of due) await send(pendingSummaryText(p, { reminder: true }), p.id).catch(() => {});
  return due.length;
}

let timer = null;
export function startPendingKirimWatch() {
  if (timer) return;
  timer = setInterval(() => {
    forEachBranch(() => runPendingKirimReminders()).catch((err) => console.log(`⚠️ Kirim eslatmasi xatosi: ${err.message}`));
  }, 15 * 60 * 1000);
  if (timer.unref) timer.unref();
}
