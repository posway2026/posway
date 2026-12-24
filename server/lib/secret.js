// (2026-12-24) Kirish kalitlarini imzolaydigan maxfiy so'z. Render'da JWT_SECRET
// qo'yilgan bo'lsa — o'sha; qo'yilmagan (yoki koddagi eski ochiq so'z) bo'lsa —
// har do'kon o'ziga tasodifiy yasab, bazasida saqlaydi. Zaxira nusxaga kirmaydi.
import crypto from 'crypto';
import { sharedData, writeShared } from '../db/store.js';

export const OLD_PUBLIC = 'posway-maxfiy-kalit-buni-ozgartiring';
const fromEnv = () => { const s = String(process.env.JWT_SECRET || ''); return s.length >= 16 && s !== OLD_PUBLIC ? s : ''; };

export function getSecret() {
  const env = fromEnv();
  if (env) return env;
  const shared = sharedData();
  if (!shared.jwt_secret) {
    shared.jwt_secret = crypto.randomBytes(48).toString('base64url');
    writeShared();
  }
  return shared.jwt_secret;
}
