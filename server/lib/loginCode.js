// ---------------------------------------------------------------------
// (2026-12-24) IKKI BOSQICHLI KIRISH — admin notanish qurilmadan kirsa,
// paroldan keyin botga kelgan 6 xonali kod ham so'raladi. Parolni bilgan
// odam ham Telegram'siz kira olmaydi.
//
// Bot hali ulanmagan (yangi) do'konda kod so'ralmaydi — egasi kira olmay
// qolmasin. Telegram butunlay ochilmay qolsa: Render → Environment'ga
// LOGIN_KODSIZ=1 yozilsa, kod vaqtincha so'ralmaydi.
// ---------------------------------------------------------------------
import crypto from 'crypto';
import { resetRecipients, sendAny } from './passwordReset.js';
import { allBots } from './telegram.js';
import { fmtDateTime } from './customerBot.js';
import { tooOften } from './loginGuard.js';

const TTL = 5 * 60000;
const TRIES = 5;
const tickets = new Map(); // belgi → { userId, tv, purpose, code, exp, tries }
const hash = (ticket, code) => crypto.createHash('sha256').update(`${ticket}:${code}`).digest();

export const codeNeeded = (user) => user?.role === 'admin' && process.env.LOGIN_KODSIZ !== '1' && allBots().length > 0 && resetRecipients(user).length > 0;

// Kodni yuboradi: { ticket } yoki { error }.
export async function sendLoginCode(user, purpose, where) {
  if (tooOften(`kod|${user.id}`, 10, 3600000)) return { error: "Kod juda ko'p so'raldi. Bir soatdan keyin urinib ko'ring yoki oldin kirgan qurilmangizdan kiring." };
  const now = Date.now();
  for (const [k, t] of tickets) if (t.exp < now) tickets.delete(k);
  const ticket = crypto.randomBytes(24).toString('base64url');
  const code = String(crypto.randomInt(100000, 1000000));
  const text = `🔐 Posway'ga kirish kodi: ${code}\n\nLogin: ${user.username}\nQayerdan: ${where}\nVaqti: ${fmtDateTime(new Date().toISOString())}\n\nKod 5 daqiqa ishlaydi, uni hech kimga aytmang.\n\n⚠️ Bu siz bo'lmasangiz, kimdir parolingizni biladi: botda /parol deb yozib darhol almashtiring.`;
  const sent = await Promise.all(resetRecipients(user).map((id) => sendAny(id, text).then(() => true, (e) => { console.log(`⚠️ Kirish kodi yuborilmadi: ${e.message}`); return false; })));
  if (!sent.includes(true)) return { error: "Kodni botga yuborib bo'lmadi. Birozdan keyin urinib ko'ring yoki oldin kirgan qurilmangizdan kiring." };
  tickets.set(ticket, { userId: user.id, tv: user.token_version || 0, purpose, code: hash(ticket, code), exp: now + TTL, tries: 0 });
  return { ticket };
}

// To'g'ri bo'lsa xodimni qaytaradi (kod bir marta ishlaydi).
export function checkLoginCode(users, ticket, code, purpose) {
  const t = tickets.get(String(ticket || ''));
  if (!t || t.purpose !== purpose) return { error: 'Kod eskirgan. Qaytadan kiring.', restart: true };
  t.tries += 1;
  if (t.exp < Date.now() || t.tries > TRIES) { tickets.delete(ticket); return { error: 'Kod eskirgan. Qaytadan kiring.', restart: true }; }
  if (!crypto.timingSafeEqual(t.code, hash(ticket, String(code || '').trim()))) return { error: "Kod noto'g'ri" };
  tickets.delete(ticket);
  const user = users.find((u) => u.id === t.userId);
  if (!user || user.active === false || user.role !== 'admin' || (user.token_version || 0) !== t.tv) return { error: 'Qaytadan kiring.', restart: true };
  return { user };
}
