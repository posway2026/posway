// ---------------------------------------------------------------------
// (2026-12-25) DO'KON TOMONI: markazdan kelgan reklamani mijozlarga yuborish.
//
//  • Faqat «Ha, reklama bo'ladi» degan, botni bloklamagan mijozga.
//  • Bir odamga haftasiga ko'pi bilan 1 ta. Eski savolda «oyiga 2 ta» deb
//    va'da qilingan edi: o'shanda rozi bo'lganlarga 30 kunda 2 tadan oshmaydi.
//  • Bitta reklama bir odamga bir marta. Faqat kunduzi, 10:00 dan 20:00 gacha.
//  • Hamma filial va hamma bot bo'yicha odam Telegram raqamidan bitta sanaladi.
//  Markazga faqat SONLAR qaytadi: mijoz ismi ham, raqami ham ketmaydi.
// ---------------------------------------------------------------------
import { mainData, runInBranch, writeData, readData, activeBranches, MAIN_BRANCH } from '../db/store.js';
import { isLinked, isBlockedError } from './customerBot.js';
import { sendMessage, sendPhoto, isConfigured } from './telegram.js';

const DAY = 86400000;
const LABEL = '📢 Reklama';
const OFF = { text: '🔕 Reklama kerak emas', callback_data: 'rk:0' };
const box = () => { const d = mainData(); if (!d.meta) d.meta = {}; if (!d.meta.markaz_ads) d.meta.markaz_ads = {}; return d.meta.markaz_ads; };

// Telegram raqami → { rows: [{ branch, c }], got: [{ id, t }], ok, weekly }
export function audience() {
  const people = new Map();
  for (const b of activeBranches()) {
    runInBranch(b.id, () => {
      for (const c of readData().customers || []) {
        if (!isLinked(c)) continue;
        const key = String(c.telegram_chat_id);
        const p = people.get(key) || { chat: c.telegram_chat_id, rows: [], got: [], no: false, yes: false, monthly: false };
        p.rows.push({ branch: b.id, c });
        for (const g of c.ads_got || []) if (!p.got.some((x) => x.id === g.id)) p.got.push(g);
        if (c.ads) { if (c.ads.ok) { p.yes = true; if (c.ads.per !== 'hafta') p.monthly = true; } else p.no = true; }
        people.set(key, p);
      }
    });
  }
  // Bitta joyda ham «yo'q» degan bo'lsa — yuborilmaydi.
  return [...people.values()].filter((p) => p.yes && !p.no);
}
export function mayGet(p, adId, now) {
  if (p.got.some((g) => g.id === adId)) return false;
  const times = p.got.map((g) => Date.parse(g.t)).filter(Boolean);
  if (times.some((t) => now - t < 7 * DAY)) return false;
  return !p.monthly || times.filter((t) => now - t < 30 * DAY).length < 2;
}
export const adStats = () => ({ audience: audience().length, sent: Object.entries(box()).map(([id, x]) => ({ id, sent: x.sent, failed: x.failed })) });

const openHour = (now) => { if (process.env.REKLAMA_SOAT === '0-24') return true; const h = new Date(now + 5 * 3600000).getUTCHours(); return h >= 10 && h < 20; };
let running = false;
// `photoOf(id)` — markazdan rasmni oladi. Qaytadi: nechta yuborildi.
export async function sendAds(ads, photoOf) {
  if (running || !Array.isArray(ads) || !ads.length || !openHour(Date.now())) return 0;
  running = true;
  let total = 0;
  try {
    const stats = box();
    for (const ad of ads.slice(0, 10)) {
      const text = String(ad?.text || '').slice(0, 900);
      if (!text || !/^[a-f0-9]{8,32}$/.test(String(ad.id))) continue;
      const list = audience().filter((p) => mayGet(p, ad.id, Date.now()));
      if (!list.length) continue;
      let photo = null;
      if (ad.photo) { photo = await photoOf(ad.id).catch(() => null); if (!photo) continue; } // rasmsiz chiqib ketmasin, keyingi safar
      const st = stats[ad.id] || (stats[ad.id] = { sent: 0, failed: 0, at: new Date().toISOString() });
      const buttons = [...(ad.button?.url?.startsWith('https://') ? [[{ text: String(ad.button.text || 'Batafsil').slice(0, 40), url: ad.button.url }]] : []), [OFF]];
      const extra = { reply_markup: { inline_keyboard: buttons } };
      for (const p of list) {
        if (!openHour(Date.now())) break;
        // Yuborish ketayotganda «kerak emas» bosgan bo'lishi mumkin.
        if (p.rows.some((r) => r.c.ads && !r.c.ads.ok)) continue;
        const row = p.rows[0];
        // Avval belgilanadi: server o'rtada o'chsa, odamga ikki marta bormaydi.
        const mark = { id: ad.id, t: new Date().toISOString() };
        for (const r of p.rows) r.c.ads_got = [...(r.c.ads_got || []), mark].slice(-10);
        await runInBranch(row.branch, async () => {
          if (!isConfigured()) return;
          try {
            if (photo) await sendPhoto(p.chat, { buffer: photo, mime: 'image/jpeg', fileName: 'reklama.jpg' }, `${LABEL}\n\n${text}`, extra);
            else await sendMessage(p.chat, `${LABEL}\n\n${text}`, extra);
            st.sent += 1;
            total += 1;
          } catch (err) {
            st.failed += 1;
            if (isBlockedError(err)) { row.c.telegram_blocked = true; row.c.telegram_blocked_at = new Date().toISOString(); }
          }
        });
        if ((st.sent + st.failed) % 20 === 0) saveAll();
        await new Promise((r) => setTimeout(r, 80));
      }
      saveAll();
    }
    // Eski sonlar yig'ilib qolmasin.
    for (const [id, x] of Object.entries(stats)) if (Date.now() - Date.parse(x.at) > 60 * DAY) delete stats[id];
  } finally { running = false; }
  return total;
}
function saveAll() {
  for (const b of activeBranches()) if (b.id !== MAIN_BRANCH) runInBranch(b.id, () => writeData(readData()));
  runInBranch(MAIN_BRANCH, () => writeData(mainData()));
}
