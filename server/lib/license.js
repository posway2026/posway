// ---------------------------------------------------------------------
// (2026-12-12) REKLAMA QULFI — Posway sotilgan do'konlar uchun.
//
// Posway birinchi ishga tushgan kundan 1 oy davomida chek pastidagi
// reklama joyida FAQAT Posway reklamasi chiqadi. 1 oy o'tgach yoki
// undan oldin ochish kodi kiritilsa — do'konning o'z reklamalari ishlaydi.
// Aksiyalar qulfga kirmaydi (birinchi kundan erkin).
//
// Har do'konning o'z "Do'kon ID"si bor (Sozlamalar → Reklamalar).
// Ochish kodi shu ID'dan yasaladi va FAQAT shu do'konda ishlaydi.
// Kodni Posway egasi o'z botida beradi: /kod <ID> (faqat POSWAY_VENDOR=1
// yozilgan serverda ishlaydi). Kod bir marta kiritilsa — qulf butunlay ochiladi.
// ---------------------------------------------------------------------
import crypto from 'crypto';

export const LOCK_DAYS = 30;
// Chalkashmaydigan harflar (0/O, 1/I yo'q).
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SECRET = process.env.POSWAY_LICENSE_SECRET || 'posway-reklama-qulfi-2026';

export function isVendor() {
  return String(process.env.POSWAY_VENDOR || '').trim() === '1';
}

function randomId(n = 8) {
  const bytes = crypto.randomBytes(n);
  let s = '';
  for (let i = 0; i < n; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return s;
}

export function normalizeId(v) {
  return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatCode(raw) {
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

// Shu do'kon ID'si uchun ochish kodi (8 belgi, XXXX-XXXX).
export function makeUnlockCode(shopId) {
  const id = normalizeId(shopId);
  const mac = crypto.createHmac('sha256', SECRET).update(`posway-unlock:${id}`).digest();
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[mac[i] % ALPHABET.length];
  return formatCode(s);
}

export function checkUnlockCode(shopId, code) {
  const want = normalizeId(makeUnlockCode(shopId));
  const got = normalizeId(code);
  if (got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

// Do'konda litsenziya yozuvi bo'lmasa — yaratadi (birinchi ishga tushish).
// true qaytarsa — data o'zgardi, yozish kerak.
export function ensureLicense(data) {
  if (!data.meta) data.meta = {};
  const lic = data.meta.license;
  if (lic && lic.shop_id && lic.installed_at) return false;
  data.meta.license = {
    shop_id: (lic && lic.shop_id) || randomId(8),
    installed_at: (lic && lic.installed_at) || new Date().toISOString(),
    unlocked_at: (lic && lic.unlocked_at) || null,
    unlocked_by: (lic && lic.unlocked_by) || '',
  };
  return true;
}

export function licenseState(data) {
  const lic = data?.meta?.license;
  if (!lic) return null;
  const until = new Date(new Date(lic.installed_at).getTime() + LOCK_DAYS * 86400000);
  const unlocked = !!lic.unlocked_at;
  return {
    shop_id: formatCode(lic.shop_id),
    installed_at: lic.installed_at,
    lock_until: until.toISOString(),
    unlocked,
    unlocked_at: lic.unlocked_at || null,
    locked: !unlocked && Date.now() < until.getTime(),
  };
}
