// ---------------------------------------------------------------------
// (2026-12-15) INTERNETSIZ KIRISH.
//
// Xodim shu qurilmada internet bor paytda parol bilan kirganda, uning
// sessiyasi PAROLNING O'ZI BILAN SHIFRLANIB saqlab qo'yiladi. Internet
// yo'qligida to'g'ri parol terilsa — shifr ochiladi va kassa ishlaydi;
// noto'g'ri parol bilan ochilmaydi. Parolning o'zi hech qayerda saqlanmaydi.
// Oxirgi marta internet bilan kirganidan 30 kun o'tsa — yaroqsiz.
// ---------------------------------------------------------------------

const PREFIX = 'posway_offlogin_';
const MAX_AGE_MS = 30 * 24 * 3600 * 1000;
const ITERATIONS = 400000;

const keyOf = (username) => PREFIX + String(username || '').trim();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password, salt) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}

function read(username) {
  try {
    const r = JSON.parse(localStorage.getItem(keyOf(username)) || 'null');
    return r && Date.now() - r.at < MAX_AGE_MS ? r : null;
  } catch {
    return null;
  }
}

export function canLoginOffline(username) {
  return !!read(username);
}

export async function rememberLogin(username, password, session) {
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt);
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(session)));
    localStorage.setItem(keyOf(username), JSON.stringify({ at: Date.now(), salt: b64(salt), iv: b64(iv), data: b64(data) }));
  } catch {
    // saqlanmasa — faqat internetsiz kirish ishlamaydi, oddiy kirish ishlaydi
  }
}

// Sessiyani qaytaradi: { token, user }.
export async function loginOffline(username, password) {
  const r = read(username);
  if (!r) throw new Error("Internet yo'q. Bu qurilmada avval internet bor paytda bir marta kirish kerak — keyin internetsiz ham kira olasiz.");
  try {
    const key = await deriveKey(password, unb64(r.salt));
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(r.iv) }, key, unb64(r.data));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error("Parol noto'g'ri (internet yo'q — shu qurilmada oxirgi marta kirgan parolingizni kiriting)");
  }
}
