// ---------------------------------------------------------------------
// Telegram bot — kelgan xabarlarni qabul qilish (webhook) va buyruqlar.
//
// 1-bosqich (hozir): /start, /id, /help va egasi uchun /holat.
// Keyingi bosqichlar: mijozni telefon raqami orqali ulash, qarz/xarid
// tarixi, avtomatik eslatmalar, davriy PDF hisobot.
//
// Xavfsizlik:
//  - Webhook faqat Telegram'ning maxfiy sarlavhasi (secret_token) bilan
//    ishlaydi — boshqalar soxta xabar yubora olmaydi.
//  - Do'kon ma'lumotlari (/holat) FAQAT TELEGRAM_OWNER_IDS ro'yxatidagi
//    egasiga beriladi. Boshqa hamma odamga hech narsa ko'rsatilmaydi.
// ---------------------------------------------------------------------

import crypto from 'crypto';
import { Router } from 'express';
import { readData, writeData } from '../db/store.js';
import { computeShopSnapshot, TASHKENT_OFFSET_MS } from '../lib/snapshot.js';
import { getWebhookSecret, isConfigured, isOwner, getOwnerIds, sendMessage, sendDocument } from '../lib/telegram.js';
import { renderFullReportPdf, fullReportFileName } from '../lib/fullReportPdf.js';

const router = Router();

// ---------- Formatlash yordamchilari ----------
function money(n) {
  const v = Math.round(Number(n || 0));
  const sign = v < 0 ? '-' : '';
  return sign + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + " so'm";
}

function qty(n) {
  const v = Number(n || 0);
  const rounded = Math.round(v * 100) / 100;
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function tashkentNowText() {
  const d = new Date(Date.now() + TASHKENT_OFFSET_MS);
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

// ---------- Hisobot matni ----------
function buildHolatText() {
  // Raqamlar ilovadagi Bosh sahifa bilan AYNAN bir xil funksiyadan olinadi
  // (lib/snapshot.js) — ikki joyda ikki xil hisob bo'lib qolmasligi uchun.
  const s = computeShopSnapshot(readData());
  const lines = [
    "📊 Posway — do'konning hozirgi holati",
    `🕒 ${tashkentNowText()} (Toshkent vaqti)`,
    '',
    `Bugun: ${s.todaySales.count} ta sotuv, jami ${money(s.todaySales.total)}`,
    `  • Naqd: ${money(s.todayBreakdown.naqd)}`,
    `  • Karta: ${money(s.todayBreakdown.karta)}`,
    `  • Qarzga: ${money(s.todayBreakdown.qarz)}`,
    '',
    `Shu oy: ${s.monthSales.count} ta sotuv, jami ${money(s.monthSales.total)}`,
    '',
    '💰 Kassada hozir:',
    `  • Naqd: ${money(s.cashOnHand)}`,
    `  • Karta: ${money(s.cardOnHand)}`,
    '',
    `🧾 Mijozlarning jami qarzi: ${money(s.totalDebt)}`,
    '',
    `📦 Ombor: ${s.productTypeCount} xil mahsulot, jami ${qty(s.productUnitCount)} birlik`,
    `⚠️ Qoldig'i kam (yoki tugagan): ${s.lowStockCount} ta`,
  ];
  return lines.join('\n');
}

// ---------- Buyruqlar ----------
async function handleMessage(message) {
  // Faqat shaxsiy suhbat: guruh/kanalda do'kon ma'lumoti chiqib ketmasin.
  if (!message || !message.chat || message.chat.type !== 'private') return;

  const chatId = message.chat.id;
  const userId = message.from && message.from.id;
  const text = typeof message.text === 'string' ? message.text.trim() : '';
  const owner = isOwner(userId);

  const match = text.match(/^\/([A-Za-z_]+)(?:@\w+)?/);
  const command = match ? match[1].toLowerCase() : null;

  if (command === 'start' || command === 'id') {
    if (owner) {
      await sendMessage(
        chatId,
        `Salom! Siz do'kon egasi sifatida tanildingiz ✅\n\nTelegram ID: ${userId}\n\nBuyruqlar:\n/holat — do'konning hozirgi holati\n/hisobot — to'liq umumiy hisobot (PDF)`
      );
      return;
    }
    if (getOwnerIds().length === 0) {
      // Birinchi sozlash: ega o'z ID'sini bilib, Render'ga qo'yishi uchun.
      await sendMessage(
        chatId,
        `Salom! Sizning Telegram ID raqamingiz:\n\n${userId}\n\nUni Render → posway-api → Environment bo'limiga TELEGRAM_OWNER_IDS nomi bilan qo'ying va serverni qayta ishga tushiring.`
      );
      return;
    }
    await sendMessage(chatId, `Salom! Bu Posway do'koni boti.\nSizning Telegram ID raqamingiz: ${userId}\n\nMijozlar uchun imkoniyatlar tez orada qo'shiladi.`);
    return;
  }

  if (command === 'holat') {
    if (!owner) {
      await sendMessage(chatId, "Bu buyruq faqat do'kon egasi uchun.");
      return;
    }
    await sendMessage(chatId, buildHolatText());
    return;
  }

  if (command === 'hisobot') {
    if (!owner) {
      await sendMessage(chatId, "Bu buyruq faqat do'kon egasi uchun.");
      return;
    }
    await sendMessage(chatId, '⏳ Umumiy hisobot tayyorlanmoqda...');
    try {
      const { buffer, report } = await renderFullReportPdf(readData());
      const bad = report.checks.filter((c) => !c.ok).length;
      await sendDocument(chatId, buffer, fullReportFileName(),
        bad === 0 ? "✅ Barcha tekshiruvlar mos keldi." : `⚠️ ${bad} ta tekshiruvda farq bor — PDF'ning 2-bo'limiga qarang.`);
    } catch (err) {
      await sendMessage(chatId, `❌ Hisobotni tayyorlab bo'lmadi: ${err.message}`);
    }
    return;
  }

  if (command === 'help') {
    await sendMessage(
      chatId,
      owner ? "Buyruqlar:\n/holat — do'konning hozirgi holati\n/hisobot — to'liq umumiy hisobot (PDF)\n/id — Telegram ID raqamim" : "Buyruqlar:\n/start — boshlash\n/id — Telegram ID raqamim"
    );
    return;
  }

  // Noma'lum buyruq yoki oddiy matn
  if (command || text) {
    await sendMessage(chatId, owner ? "Tushunmadim. Buyruqlar ro'yxati: /help" : 'Buyruqlar ro\'yxati: /help');
  }
}

// ---------- Webhook ----------
function secretMatches(provided) {
  const expected = getWebhookSecret();
  if (!expected || typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

router.post('/webhook', async (req, res) => {
  if (!isConfigured()) return res.status(503).json({ error: "Telegram bot sozlanmagan" });
  if (!secretMatches(req.headers['x-telegram-bot-api-secret-token'])) {
    return res.status(401).json({ error: 'Ruxsat yo\'q' });
  }

  try {
    await handleMessage(req.body && req.body.message);
  } catch (err) {
    // Xatoga qaramay 200 qaytaramiz — aks holda Telegram bir xil xabarni
    // qayta-qayta yuboraveradi.
    console.log(`❌ Telegram xabarini qayta ishlashda xato: ${err.message}`);
  }
  res.sendStatus(200);
});

// ---------- Avtomatik hisobot (tashqi cron orqali) ----------
// Render bepul tarifida server uxlab qoladi, shuning uchun ichki taymer
// ishonchli emas. Buning o'rniga tashqi xizmat (masalan cron-job.org)
// belgilangan vaqtda shu manzilni chaqiradi:
//   GET /api/telegram/auto-report?key=<REPORT_CRON_KEY>&every=1
// `every` — necha kunda bir marta yuborilsin (1 = har kuni, 3 = har 3 kunda).
// Bir kunda bir martadan ko'p yuborilmaydi — shuning uchun cron'ni ketma-ket
// 2 marta (masalan 21:00 va 21:10) qo'yish xavfsiz: birinchisi uxlab
// yotgan serverni uyg'otadi, ikkinchisi albatta yuboradi.
function tashkentDay(date = new Date()) {
  return new Date(date.getTime() + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
}

function cronKeyMatches(provided) {
  const expected = process.env.REPORT_CRON_KEY || '';
  if (expected.length < 16 || typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

let autoReportRunning = false;

async function sendAutoReport() {
  const data = readData();
  const { buffer, report } = await renderFullReportPdf(data);
  const bad = report.checks.filter((c) => !c.ok).length;
  const caption = `🗓 Avtomatik umumiy hisobot\n${bad === 0 ? '✅ Barcha tekshiruvlar mos keldi.' : `⚠️ ${bad} ta tekshiruvda farq bor — PDF'ning 2-bo'limiga qarang.`}`;
  let sent = 0;
  for (const ownerId of getOwnerIds()) {
    try {
      await sendDocument(ownerId, buffer, fullReportFileName(), caption);
      sent++;
    } catch (err) {
      console.log(`❌ Avto-hisobot ${ownerId} ga yuborilmadi: ${err.message}`);
    }
  }
  if (sent > 0) {
    if (!data.meta) data.meta = {};
    data.meta.lastAutoReportDay = tashkentDay();
    data.meta.lastAutoReportAt = new Date().toISOString();
    writeData(data);
  }
  return sent;
}

router.get('/auto-report', (req, res) => {
  if (!isConfigured()) return res.status(503).json({ error: 'Telegram bot sozlanmagan' });
  if (!process.env.REPORT_CRON_KEY) return res.status(503).json({ error: 'REPORT_CRON_KEY sozlanmagan' });
  if (!cronKeyMatches(req.query.key)) return res.status(401).json({ error: "Ruxsat yo'q" });

  const every = Math.min(30, Math.max(1, Math.round(Number(req.query.every) || 1)));
  const last = readData().meta?.lastAutoReportDay || null;
  const today = tashkentDay();
  if (last) {
    const daysSince = Math.round((Date.parse(today) - Date.parse(last)) / 86400000);
    if (daysSince < every) {
      return res.json({ ok: true, sent: false, reason: `Oxirgi marta ${last} da yuborilgan` });
    }
  }
  if (autoReportRunning) return res.json({ ok: true, sent: false, reason: 'Hozir tayyorlanmoqda' });

  // Darhol javob qaytaramiz (cron xizmati uzoq kutib qolmasin), PDF esa
  // orqa fonda tayyorlanib yuboriladi.
  autoReportRunning = true;
  res.json({ ok: true, sent: 'started' });
  sendAutoReport()
    .then((n) => console.log(`✅ Avto-hisobot yuborildi (${n} ta egaga)`))
    .catch((err) => console.log(`❌ Avto-hisobot xatosi: ${err.message}`))
    .finally(() => { autoReportRunning = false; });
});

export default router;
