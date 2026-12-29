// ---------------------------------------------------------------------
// (2026-12-21) PAROLNI UNUTDINGIZMI — login sahifasidan tiklash.
//
// Kod xodimning Posway'ga ulangan Telegram'iga boradi; do'kon egasi (admin)
// Telegram ulamagan bo'lsa — egasining botiga (TELEGRAM_OWNER_IDS).
// Himoya: kod 10 daqiqa yashaydi, 5 marta xato yozilsa kuyadi, bitta loginga
// daqiqada 1 ta, soatiga ko'pi bilan 5 ta kod. Login bor-yo'qligi javobda
// bilinmaydi (begona odam loginlarni terib topa olmasin).
// Kodlar faqat xotirada: server qayta yonsa — yangi kod so'raladi.
// ---------------------------------------------------------------------
import { addNotice } from './notices.js';
import crypto from 'crypto';
import { allBots, runWithBot, sendMessage, getOwnerIds } from './telegram.js';
import { outsideBranch } from '../db/store.js';

// Odam qaysi botga /start bosgani noma'lum — birinchi yetib borgani yetarli.
export async function sendAny(id, text) {
  let last = new Error("bot ulanmagan");
  for (const bot of allBots()) {
    try {
      return await outsideBranch(() => runWithBot(bot, () => sendMessage(id, text)));
    } catch (err) {
      last = err;
    }
  }
  throw last;
}
const isConfigured = () => allBots().length > 0;

const TTL_MS = 10 * 60 * 1000;
const GAP_MS = 60 * 1000;
const HOUR_MS = 3600 * 1000;
const MAX_PER_HOUR = 5;
const MAX_TRIES = 5;

const codes = new Map(); // userId → { hash, expires, tries }
const sentAt = new Map(); // userId → [vaqtlar]

const hash = (userId, code) => crypto.createHash('sha256').update(`${userId}:${code}`).digest();

export function resetRecipients(u) {
  if (u.telegram_id) return [u.telegram_id];
  return u.role === 'admin' ? getOwnerIds() : [];
}

// Kod yaratib, orqa fonda yuboradi. Natija chaqiruvchiga aytilmaydi.
export function requestReset(u) {
  if (!u || u.active === false || !isConfigured()) return;
  const to = resetRecipients(u);
  if (to.length === 0) return;
  const now = Date.now();
  const recent = (sentAt.get(u.id) || []).filter((t) => now - t < HOUR_MS);
  if (recent.length >= MAX_PER_HOUR || (recent.length && now - recent[recent.length - 1] < GAP_MS)) return;
  sentAt.set(u.id, [...recent, now]);
  const code = String(crypto.randomInt(100000, 1000000));
  codes.set(u.id, { hash: hash(u.id, code), expires: now + TTL_MS, tries: 0 });
  const text = `🔑 Posway parolini tiklash\n\nLogin: ${u.username}\nKod: ${code}\n\nKod 10 daqiqa ishlaydi. Uni hech kimga aytmang.\nAgar siz so'ramagan bo'lsangiz — bu xabarga e'tibor bermang, parolingiz o'zgarmaydi.`;
  for (const id of to) sendAny(id, text).catch((e) => console.log(`⚠️ Parol tiklash kodi yuborilmadi: ${e.message}`));
}

// Kod to'g'rimi. To'g'ri bo'lsa ham o'chirilmaydi — parol saqlangach consumeReset.
export function checkReset(u, code) {
  const c = u && codes.get(u.id);
  if (!c) return false;
  if (c.expires < Date.now() || c.tries >= MAX_TRIES) { codes.delete(u.id); return false; }
  c.tries += 1;
  return crypto.timingSafeEqual(c.hash, hash(u.id, String(code || '')));
}

// (2026-12-24) Xavfsizlik xabari — egasining botiga.
export function alarm(text) {
  addNotice(text, { kind: 'xavfsizlik' });
  if (!isConfigured()) return;
  for (const id of getOwnerIds()) sendAny(id, text).catch((e) => console.log(`⚠️ Xavfsizlik xabari yuborilmadi: ${e.message}`));
}

export function consumeReset(u) { codes.delete(u.id); }

export function notifyResetDone(u) {
  if (!isConfigured()) return;
  for (const id of resetRecipients(u)) sendAny(id, `✅ Posway paroli almashtirildi (login: ${u.username}).\n\nBuni siz qilmagan bo'lsangiz — do'kon egasi botda /parol orqali darhol qayta tiklasin.`).catch(() => {});
}
