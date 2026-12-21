// ---------------------------------------------------------------------
// (2026-12-22) RASMLAR ZAXIRASI.
//
// Rasmlar kunlik nusxaga qo'shilmaydi (u har kecha og'irlashib ketardi),
// alohida fayllarda boradi. Rasm kaliti hech qachon qayta ishlatilmaydi va
// rasm o'zgarmaydi — shuning uchun har kecha faqat YANGILARI yuboriladi.
// Tiklashda fayllar tartibi muhim emas: har biri yetishmayotganini qo'shadi.
// ---------------------------------------------------------------------

import zlib from 'zlib';
import { readData, writeData, readPhoto, savePhoto, photoSizes, branchName, isMultiBranch } from '../db/store.js';
import { getWebShop } from './webShop.js';
import { TASHKENT_OFFSET_MS } from './snapshot.js';
import { isConfigured, getOwnerIds, sendDocument } from './telegram.js';

export const PHOTO_FORMAT = 'posway-rasmlar';
// Qayta yuklashda fayl 14 MB dan oshmasin (server chegarasi 20 MB, base64 bilan).
const PART_BYTES = Number(process.env.PHOTO_PART_BYTES) || 9 * 1024 * 1024;
const KEY = /^[0-9a-f]{20}$/;
const mark = (k) => k.slice(0, 10); // daftarda joy tejash uchun qisqa belgi

// Shu filialda ishlatilayotgan hamma rasm.
function usedKeys(data) {
  const keys = new Set();
  for (const p of data.products || []) if (!p.is_deleted) for (const k of p.photos || []) keys.add(k);
  for (const b of getWebShop(data).banners || []) for (const k of [b.photo, b.orig]) if (k) keys.add(k);
  return [...keys].filter((k) => KEY.test(k));
}

export async function photoState(data) {
  const keys = usedKeys(data);
  const sizes = await photoSizes(keys);
  const sent = new Set(data.meta?.photos_sent || []);
  const bytes = [...sizes.values()].reduce((a, b) => a + b, 0);
  return {
    total: keys.length,
    have: sizes.size,
    missing: keys.length - sizes.size,
    unsent: [...sizes.keys()].filter((k) => !sent.has(mark(k))).length,
    mb: Math.round(bytes / 1024 / 102.4) / 10,
  };
}

function split(keys, sizes) {
  const parts = [];
  let cur = [];
  let n = 0;
  for (const k of keys) {
    if (!sizes.has(k)) continue;
    if (cur.length && n + sizes.get(k) > PART_BYTES) {
      parts.push(cur);
      cur = [];
      n = 0;
    }
    cur.push(k);
    n += sizes.get(k);
  }
  if (cur.length) parts.push(cur);
  return parts;
}

// Bir vaqtda faqat bitta bo'lak xotirada turadi.
async function pack(keys, i, total) {
  const photos = [];
  for (const key of keys) {
    const full = await readPhoto(key, false);
    const small = await readPhoto(key, true);
    if (full && small) photos.push({ key, full: full.toString('base64'), small: small.toString('base64') });
  }
  const created_at = new Date().toISOString();
  const buffer = zlib.gzipSync(JSON.stringify({ format: PHOTO_FORMAT, version: 1, created_at, photos }));
  const d = new Date(Date.parse(created_at) + TASHKENT_OFFSET_MS).toISOString();
  const branch = isMultiBranch() ? `${branchName().replace(/[^\p{L}\p{N}]+/gu, '-')}-` : '';
  return { buffer, count: photos.length, name: `Posway-rasmlar-${branch}${d.slice(0, 10)}-${d.slice(11, 16).replace(':', '-')}-${i + 1}.posway`, parts: total };
}

export async function photoPart(i) {
  const keys = usedKeys(readData());
  const parts = split(keys, await photoSizes(keys));
  return parts[i] ? pack(parts[i], i, parts.length) : null;
}

let sending = false;
export async function sendPhotosToOwners({ all = false } = {}) {
  if (!isConfigured() || getOwnerIds().length === 0) return { error: 'Telegram bot sozlanmagan' };
  if (sending) return { status: 409, error: 'Rasmlar hozir yuborilmoqda, kuting' };
  sending = true;
  try {
    const data = readData();
    const sent = new Set(data.meta?.photos_sent || []);
    const used = usedKeys(data);
    const keys = all ? used : used.filter((k) => !sent.has(mark(k)));
    const parts = split(keys, await photoSizes(keys));
    let photos = 0;
    for (const [i, part] of parts.entries()) {
      const f = await pack(part, i, parts.length);
      const caption = [
        `🖼 ${all ? 'Posway rasmlari' : 'Yangi rasmlar'} — ${i + 1}/${parts.length} fayl, ${f.count} ta rasm`,
        ...(isMultiBranch() ? [`🏢 ${branchName()}`] : []),
        "Rasmlarni tiklash uchun kerak bo'ladi: o'chirmang.",
      ].join('\n');
      let ok = 0;
      let last = '';
      for (const id of getOwnerIds()) {
        try {
          await sendDocument(id, f.buffer, f.name, caption, 'application/gzip');
          ok += 1;
        } catch (err) {
          last = err.message;
          console.log(`❌ Rasmlar ${id} ga yuborilmadi: ${err.message}`);
        }
      }
      if (ok === 0) return { error: `Botga yuborib bo'lmadi (${i}/${parts.length} fayl bordi). ${last}` };
      // Har fayldan keyin belgilanadi: uzilib qolsa, qolgani keyin boradi.
      const now = readData();
      if (!now.meta) now.meta = {};
      const live = new Set(usedKeys(now).map(mark));
      now.meta.photos_sent = [...new Set([...(now.meta.photos_sent || []), ...part.map(mark)])].filter((m) => live.has(m));
      writeData(now);
      photos += f.count;
    }
    return { files: parts.length, photos };
  } finally {
    sending = false;
  }
}

const isJpeg = (b) => b.length > 100 && b[0] === 0xff && b[1] === 0xd8;
export async function restorePhotos(buffer) {
  let box;
  try {
    box = JSON.parse(zlib.gunzipSync(buffer, { maxOutputLength: 60 * 1024 * 1024 }).toString('utf8'));
  } catch {
    return { error: 'Bu Posway rasmlar fayli emas yoki fayl buzilgan' };
  }
  if (box?.format === 'posway-zaxira') return { error: 'Bu hisob-kitob nusxasi. Uni «Botdan kelgan fayldan tiklash» tugmasi bilan yuklang' };
  if (box?.format !== PHOTO_FORMAT || !Array.isArray(box.photos)) return { error: 'Bu Posway rasmlar fayli emas' };
  const list = box.photos.filter((p) => KEY.test(String(p?.key)));
  const have = await photoSizes(list.map((p) => p.key));
  let added = 0;
  for (const p of list) {
    if (have.has(p.key)) continue;
    const full = Buffer.from(String(p.full || ''), 'base64');
    const small = Buffer.from(String(p.small || ''), 'base64');
    if (!isJpeg(full) || !isJpeg(small)) continue;
    await savePhoto(p.key, full, small);
    added += 1;
  }
  return { added, in_file: list.length };
}
