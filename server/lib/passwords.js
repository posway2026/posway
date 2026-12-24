// (2026-12-07) Parol qoidalari va vaqtinchalik parol.
//
// Qoida: kamida 6 belgi, juda oddiy parollar (123456, 111111, qwerty,
// admin123, loginning o'zi...) qabul qilinmaydi.
//
// Vaqtinchalik parol — admin xodimga parol bergan yoki egasi Telegram
// bot orqali parolni tiklagan holat. Bunday parol bilan kirgan odam
// YANGI parol o'ylab topmaguncha ilovadan foydalana olmaydi
// (user.must_change_password, middleware/auth.js tekshiradi).

import crypto from 'crypto';
import { getSecret, OLD_PUBLIC } from './secret.js';

export const MIN_PASSWORD_LENGTH = 6;

const TOO_SIMPLE = new Set([
  'qwerty', 'qwerty1', 'qwerty12', 'qwerty123', 'asdfgh', 'zxcvbn', 'password', 'password1',
  'parol', 'parol1', 'parol123', 'admin', 'admin1', 'admin12', 'admin123', 'posway', 'posway1',
  'posway123', 'gm0064', 'abcdef', 'abc123', '123abc', '123qwe', 'qwe123', '1q2w3e', '1q2w3e4r',
  '123123', '112233', '121212', '123321', '654321', '666666', '696969', '777777', '888888',
]);

function isSequence(s) {
  if (s.length < 3) return false;
  const codes = [...s].map((ch) => ch.charCodeAt(0));
  const up = codes.every((c, i) => i === 0 || c === codes[i - 1] + 1);
  const down = codes.every((c, i) => i === 0 || c === codes[i - 1] - 1);
  return up || down;
}

// Xato matnini qaytaradi yoki null (hammasi joyida).
export function passwordProblem(password, username) {
  const pw = String(password || '');
  if (pw.length < MIN_PASSWORD_LENGTH) return `Parol kamida ${MIN_PASSWORD_LENGTH} belgidan iborat bo'lsin`;
  const low = pw.toLowerCase();
  if (/^(.)\1+$/.test(low)) return "Parol juda oddiy (bir xil belgilar) — boshqasini o'ylab toping";
  if (isSequence(low)) return "Parol juda oddiy (123456 kabi ketma-ketlik) — boshqasini o'ylab toping";
  if (TOO_SIMPLE.has(low)) return "Bu parol juda oddiy va hammaga ma'lum — boshqasini o'ylab toping";
  if (username && low === String(username).toLowerCase()) return "Parol login bilan bir xil bo'lmasin";
  return null;
}

// 6 xonali, eslab qolish oson, lekin oddiy bo'lmagan vaqtinchalik parol.
export function generateTempPassword() {
  for (;;) {
    const pw = String(crypto.randomInt(100000, 1000000));
    if (!passwordProblem(pw)) return pw;
  }
}

// (2026-12-07) Egasi xodimlarning parolini HAR DOIM bilishi kerak
// (xodim o'zi almashtirsa ham). Parol tekshiruv uchun bcrypt bilan,
// qo'shimcha ravishda egasi ko'rishi uchun shifrlangan holda saqlanadi
// (AES-256-GCM, kalit — serverdagi JWT_SECRET'dan). Bazani o'g'irlagan
// odam kalitsiz o'qiy olmaydi. Faqat admin bo'lmagan xodimlar uchun.
function vaultKey(secret = getSecret()) {
  return crypto.createHash('sha256').update('posway-pw-vault:' + secret).digest();
}

export function sealPassword(password) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', vaultKey(), iv);
  const enc = Buffer.concat([cipher.update(String(password), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}

// (2026-12-24) Eski ochiq kalit bilan yopilganlar yangi kalitga o'tkaziladi.
export function resealVaults(users) {
  let n = 0;
  for (const u of users || []) {
    if (!u.password_vault || openPassword(u.password_vault) !== null) continue;
    const pw = openPassword(u.password_vault, OLD_PUBLIC);
    if (pw !== null) { u.password_vault = sealPassword(pw); n += 1; }
  }
  return n;
}

export function openPassword(sealed, secret) {
  try {
    const [iv, tag, enc] = String(sealed || '').split('.').map((s) => Buffer.from(s, 'base64'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', vaultKey(secret), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

// Parolni o'rnatishning yagona joyi: hash + (xodim bo'lsa) egasi uchun nusxa.
export function applyPassword(u, password, bcrypt) {
  u.password_hash = bcrypt.hashSync(String(password), 10);
  if (u.role === 'admin') delete u.password_vault;
  else u.password_vault = sealPassword(password);
  u.password_changed_at = new Date().toISOString();
}
