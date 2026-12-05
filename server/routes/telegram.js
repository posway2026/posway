// ---------------------------------------------------------------------
// Telegram bot — kelgan xabarlarni qabul qilish (webhook) va buyruqlar.
//
// 1-bosqich: /start, /id, /help va egasi uchun /holat, /hisobot.
// 2-bosqich (mijozlar): telefon raqam orqali ulanish, 🧾 Qarzim,
// 🛒 Xaridlarim, 📞 Aloqa, /stop; egasi uchun /yangilik; har kungi
// "Xayrli tong" + qarz eslatmasi (/daily, tashqi cron orqali).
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
import { authRequired, roleRequired } from '../middleware/auth.js';
import {
  getBotSettings, saveBotSettings, fillTemplate, linkByPhone, unlinkChat, customersForChat,
  customerMenu, askPhoneKeyboard, buildDebtText, buildPurchasesText, buildContactText,
  customerDebtTotal, broadcast, runDaily, linkedCustomers, tashkentToday, money as moneyText,
  MENU_DEBT, MENU_PURCHASES, MENU_CONTACT,
} from '../lib/customerBot.js';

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

  // ---- Mijoz o'z raqamini yubordi (kontakt) ----
  if (message.contact && !owner) {
    const contact = message.contact;
    // Faqat O'Z raqami: boshqaning kontaktini yuborib, uning qarzini
    // ko'rib bo'lmasin.
    if (!contact.user_id || String(contact.user_id) !== String(userId)) {
      await sendMessage(chatId, "Iltimos, pastdagi «📱 Raqamni yuborish» tugmasi orqali O'Z raqamingizni yuboring.", askPhoneKeyboard());
      return;
    }
    const data = readData();
    const result = linkByPhone(data, {
      chatId,
      userId,
      phone: contact.phone_number,
      firstName: contact.first_name || message.from?.first_name,
      lastName: contact.last_name || message.from?.last_name,
      username: message.from?.username,
    });
    if (result.customers.length === 0) {
      await sendMessage(chatId, result.error || "Raqamni o'qib bo'lmadi, qayta urinib ko'ring.", askPhoneKeyboard());
      return;
    }
    writeData(data);
    const settings = getBotSettings(data);
    const debt = customerDebtTotal(data, result.customers.map((c) => c.id));
    const name = result.customers[0].full_name;
    const lines = [
      `✅ Rahmat, ${name}! Siz ${settings.shop_name} do'koni botiga ulandingiz.`,
      '',
      debt > 0 ? `Hozirgi qarzingiz: ${moneyText(debt)}` : "Hozir sizda qarz yo'q.",
      '',
      "Pastdagi tugmalar orqali qarzingiz, xaridlaringiz va aloqa ma'lumotlarini ko'rishingiz mumkin. Har bir xarid va to'lovingiz haqida shu yerga xabar keladi.",
    ];
    if (settings.channel_url) lines.push('', `📢 Yangiliklar kanalimiz: ${settings.channel_url}`);
    await sendMessage(chatId, lines.join('\n'), customerMenu());
    return;
  }

  if (command === 'start' || command === 'id') {
    if (owner) {
      await sendMessage(
        chatId,
        `Salom! Siz do'kon egasi sifatida tanildingiz ✅\n\nTelegram ID: ${userId}\n\nBuyruqlar:\n/holat — do'konning hozirgi holati\n/hisobot — to'liq umumiy hisobot (PDF)\n/yangilik — hamma mijozlarga "yangiliklar keldi" xabari\n/yangilik <matn> — o'zingiz yozgan xabar`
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
    if (command === 'id') {
      await sendMessage(chatId, `Sizning Telegram ID raqamingiz: ${userId}`);
      return;
    }
    const data = readData();
    const settings = getBotSettings(data);
    const linked = customersForChat(data, chatId);
    if (linked.length > 0) {
      // Avval botni bloklab, keyin qaytgan bo'lsa — yana ochamiz.
      let changed = false;
      for (const c of linked) {
        if (c.telegram_blocked) { c.telegram_blocked = false; changed = true; }
      }
      if (changed) writeData(data);
      await sendMessage(chatId, `Assalomu alaykum, ${linked[0].full_name}! ${settings.shop_name} botiga xush kelibsiz.\nPastdagi tugmalardan foydalaning.`, customerMenu());
      return;
    }
    await sendMessage(
      chatId,
      `Assalomu alaykum! Bu ${settings.shop_name} do'konining rasmiy boti.\n\nQarzingiz va xaridlaringizni ko'rish, xarid/to'lov haqida xabar olish uchun pastdagi «📱 Raqamni yuborish» tugmasini bosing.`,
      askPhoneKeyboard()
    );
    return;
  }

  // ---- Mijoz menyusi ----
  if (!owner && (command === 'qarz' || command === 'xaridlar' || command === 'aloqa' || text === MENU_DEBT || text === MENU_PURCHASES || text === MENU_CONTACT)) {
    const data = readData();
    if (command === 'aloqa' || text === MENU_CONTACT) {
      await sendMessage(chatId, buildContactText(data), customersForChat(data, chatId).length > 0 ? customerMenu() : askPhoneKeyboard());
      return;
    }
    const linked = customersForChat(data, chatId);
    if (linked.length === 0) {
      await sendMessage(chatId, "Avval raqamingizni yuboring — shunda ma'lumotlaringizni ko'rsata olaman.", askPhoneKeyboard());
      return;
    }
    const reply = command === 'qarz' || text === MENU_DEBT ? buildDebtText(data, linked) : buildPurchasesText(data, linked);
    await sendMessage(chatId, reply, customerMenu());
    return;
  }

  if (command === 'stop' && !owner) {
    const data = readData();
    const n = unlinkChat(data, chatId);
    if (n > 0) writeData(data);
    await sendMessage(
      chatId,
      n > 0 ? "Siz botdan uzildingiz — endi xabar kelmaydi. Qayta ulanish uchun /start bosing." : 'Siz hali ulanmagansiz. Ulanish uchun /start bosing.',
      { reply_markup: { remove_keyboard: true } }
    );
    return;
  }

  if (command === 'yangilik') {
    if (!owner) {
      await sendMessage(chatId, "Bu buyruq faqat do'kon egasi uchun.");
      return;
    }
    const data = readData();
    const settings = getBotSettings(data);
    const custom = text.replace(/^\/yangilik(?:@\w+)?/i, '').trim();
    const body = custom ? fillTemplate(custom, settings, null) : fillTemplate(settings.news_text, settings, null);
    const count = linkedCustomers(data).length;
    if (count === 0) {
      await sendMessage(chatId, "Hali hech bir mijoz botga ulanmagan.");
      return;
    }
    await sendMessage(chatId, `⏳ ${count} ta mijozga yuborilmoqda...`);
    const r = await broadcast(body);
    await sendMessage(chatId, `✅ Yuborildi: ${r.sent} ta${r.failed ? `, yetib bormadi: ${r.failed} ta (botni bloklagan)` : ''}.`);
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
      owner
        ? "Buyruqlar:\n/holat — do'konning hozirgi holati\n/hisobot — to'liq umumiy hisobot (PDF)\n/yangilik — hamma mijozlarga yangilik xabari\n/id — Telegram ID raqamim"
        : "Buyruqlar:\n/start — boshlash\n/qarz — qarzim\n/xaridlar — xaridlarim\n/aloqa — do'kon bilan aloqa\n/stop — botdan uzilish",
      owner ? {} : customersForChat(readData(), chatId).length > 0 ? customerMenu() : askPhoneKeyboard()
    );
    return;
  }

  // Noma'lum buyruq yoki oddiy matn
  if (command || text) {
    if (owner) {
      await sendMessage(chatId, "Tushunmadim. Buyruqlar ro'yxati: /help");
      return;
    }
    const linkedNow = customersForChat(readData(), chatId).length > 0;
    await sendMessage(
      chatId,
      linkedNow ? "Pastdagi tugmalardan foydalaning. Savol yoki taklif bo'lsa — «📞 Aloqa»." : "Boshlash uchun pastdagi «📱 Raqamni yuborish» tugmasini bosing.",
      linkedNow ? customerMenu() : askPhoneKeyboard()
    );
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

// ---------- Har kungi ertalabki xabarlar (tashqi cron orqali) ----------
//   GET /api/telegram/daily?key=<REPORT_CRON_KEY>
// Kuniga bir martadan ko'p ishlamaydi — cron'ni 09:00 va 09:10 ga qo'yish
// xavfsiz (birinchisi uxlab yotgan serverni uyg'otadi).
let dailyRunning = false;

router.get('/daily', (req, res) => {
  if (!isConfigured()) return res.status(503).json({ error: 'Telegram bot sozlanmagan' });
  if (!process.env.REPORT_CRON_KEY) return res.status(503).json({ error: 'REPORT_CRON_KEY sozlanmagan' });
  if (!cronKeyMatches(req.query.key)) return res.status(401).json({ error: "Ruxsat yo'q" });

  const today = tashkentToday();
  const last = readData().meta?.lastDailyDay || null;
  if (last === today && req.query.force !== '1') {
    return res.json({ ok: true, sent: false, reason: `Bugun (${today}) allaqachon yuborilgan` });
  }
  if (dailyRunning) return res.json({ ok: true, sent: false, reason: 'Hozir yuborilmoqda' });

  dailyRunning = true;
  res.json({ ok: true, sent: 'started' });
  runDaily()
    .then((r) => console.log(`✅ Ertalabki xabarlar: salom ${r.greetings}, eslatma ${r.reminders}, xato ${r.failed}`))
    .catch((err) => console.log(`❌ Ertalabki xabarlar xatosi: ${err.message}`))
    .finally(() => { dailyRunning = false; });
});

// ---------- Ilova ichidan: bot sozlamalari va hammaga xabar ----------
router.get('/settings', authRequired, (req, res) => {
  const data = readData();
  const customers = (data.customers || []).filter((c) => !c.is_deleted);
  res.json({
    configured: isConfigured(),
    settings: getBotSettings(data),
    stats: {
      linked: customers.filter((c) => c.telegram_chat_id != null && !c.telegram_blocked).length,
      blocked: customers.filter((c) => c.telegram_chat_id != null && c.telegram_blocked).length,
      fromBot: customers.filter((c) => c.source === 'telegram').length,
    },
    lastDaily: data.meta?.lastDailyAt ? { at: data.meta.lastDailyAt, result: data.meta.lastDailyResult || null } : null,
    lastBroadcast: data.meta?.lastBroadcastAt ? { at: data.meta.lastBroadcastAt, result: data.meta.lastBroadcastResult || null } : null,
  });
});

router.put('/settings', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  const settings = saveBotSettings(data, req.body || {});
  writeData(data);
  res.json({ success: true, settings });
});

let broadcastRunning = false;
router.post('/broadcast', authRequired, roleRequired('admin'), async (req, res) => {
  if (!isConfigured()) return res.status(503).json({ error: 'Telegram bot sozlanmagan' });
  const raw = String(req.body?.text || '').trim();
  if (!raw) return res.status(400).json({ error: 'Xabar matni bo\'sh' });
  if (raw.length > 3500) return res.status(400).json({ error: 'Xabar juda uzun (3500 belgidan oshmasin)' });
  if (broadcastRunning) return res.status(409).json({ error: 'Oldingi xabar hali yuborilmoqda' });
  const data = readData();
  const text = fillTemplate(raw, getBotSettings(data), null);
  broadcastRunning = true;
  try {
    const r = await broadcast(text);
    res.json({ success: true, ...r });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    broadcastRunning = false;
  }
});

export default router;
