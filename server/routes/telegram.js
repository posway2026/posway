// ---------------------------------------------------------------------
// Telegram bot — kelgan xabarlarni qabul qilish (webhook) va buyruqlar.
//
// 1-bosqich: /start, /id, /help va egasi uchun /holat, /hisobot.
// 2-bosqich (mijozlar): telefon raqam orqali ulanish, 🧾 Qarzim,
// 🛒 Xaridlarim, 📞 Aloqa, /stop; egasi uchun /yangilik; har kungi
// "Xayrli tong" + qarz eslatmasi (/daily, tashqi cron orqali).
// 3-bosqich: egaga katta tugmalar (Holat, Qarzdorlar, Kam qolganlar,
// Hisobot, Yangilik), yangilik 2 xil (tayyor aylanma matn / egasining
// o'z matni-rasmi-videosi), zakas guruhi (/guruh) — kam qolgan mahsulot
// xabari va «✅ Zakaz qilindi» tugmasi.
//
// Xavfsizlik:
//  - Webhook faqat Telegram'ning maxfiy sarlavhasi (secret_token) bilan
//    ishlaydi — boshqalar soxta xabar yubora olmaydi.
//  - Do'kon ma'lumotlari (/holat) FAQAT TELEGRAM_OWNER_IDS ro'yxatidagi
//    egasiga beriladi. Boshqa hamma odamga hech narsa ko'rsatilmaydi.
// ---------------------------------------------------------------------

import { original } from '../lib/botTil.js';
import { fullView } from '../lib/yearArchive.js';
import crypto from 'crypto';
import { Router } from 'express';
import {
  readData, writeData, runInBranch, outsideBranch, activeBranches, isMultiBranch, branchData, branchName, findBranch, sharedData, writeShared, MAIN_BRANCH,
} from '../db/store.js';
import { branchesSummary } from '../lib/branches.js';
import { muteReminders, askAdsConsent, setAdsConsent } from '../lib/webCustomers.js';
import { webShopOn } from '../lib/webShop.js';
import { takeBotCode, addOwner } from '../lib/botSetup.js';
import { computeShopSnapshot, TASHKENT_OFFSET_MS } from '../lib/snapshot.js';
import { editMessageReplyMarkup,
  getWebhookSecret, isConfigured, isOwner, getOwnerIds, sendMessage, sendLongMessage, sendDocument,
  editMessageText, answerCallbackQuery, linkedBranchIds, runWithBot, currentBot, servedBranchIds, setOwnerCommands,
} from '../lib/telegram.js';
import { renderFullReportPdf, fullReportFileName } from '../lib/fullReportPdf.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { markPaid, niceDay } from '../lib/serverPayment.js';
import {
  getBotSettings, saveBotSettings, phoneKey, fillTemplate, linkByPhone, unlinkChat, customersForChat,
  customerMenu, shopOpenFor, setShopAccess, menuFor, fullMenuFor, sendOwnerCopies, sendOwnerMessage, overdueDebtTemplate, isLinked, askPhoneKeyboard, buildDebtText, buildPurchasesText, buildContactText,
  customerDebtTotal, broadcast, broadcastCopy, runDaily, linkedCustomers, tashkentToday, money as moneyText,
  MENU_DEBT, MENU_PURCHASES, MENU_CONTACT, NEWS_TEMPLATES, nextNewsTemplate,
} from '../lib/customerBot.js';
import {
  ownerMenu, buildDebtorsList, buildDebtorDetail,
  OWNER_HOLAT, OWNER_DEBTORS, OWNER_LOW, OWNER_REPORT, OWNER_NEWS, OWNER_CANCEL, OWNER_PASSWORD,
  OWNER_SEARCH, OWNER_BACK, OWNER_KOD, OWNER_ORDERS, OWNER_MSG, OWNER_BRANCH, OWNER_ALL, OWNER_BUTTONS, searchKeyboard,
  findMessageCustomers, messageCustomersKeyboard,
} from '../lib/ownerBot.js';
import { checkLowStockNow, markOrdered, buildLowListText, getZakazGroup, lowProducts } from '../lib/lowStock.js';
import { handleCustomerPayCallback, handleCustomerReceipt, handleOwnerPayCallback } from '../lib/deliveryBot.js';
import { notifyOwners } from '../lib/customerBot.js';
import bcrypt from 'bcryptjs';
import { buildSearchText } from '../lib/productSearch.js';
import { shopName } from '../lib/shopInfo.js';
import { consumeLinkCode, webAppButton } from '../lib/tgLink.js';
import { generateTempPassword, applyPassword } from '../lib/passwords.js';
import { isVendor, makeUnlockCode, normalizeId, formatCode } from '../lib/license.js';
import {
  MENU_ORDER, CANCEL_TEXT as SHOP_CANCEL, startOrder, handleCustomerMessage as handleShopMessage,
  handleCallback as handleShopCallback, ownerTypedTotal, clearCustomerState, sendOwnerOrders, hasCustomerState,
} from '../lib/shopBot.js';

const router = Router();

const LEGACY_OWNER_BUTTONS = {
  '🔍 Qidirish': OWNER_SEARCH,
  '⚠️ Kam qolgan': OWNER_LOW,
  '📄 Hisobot': OWNER_REPORT,
  '📢 Yangilik': OWNER_NEWS,
};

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
    `📊 ${shopName(readData()) || 'Posway'} — do'konning hozirgi holati`,
    `🕒 ${tashkentNowText()} (Toshkent vaqti)`,
    '',
    `Bugun: ${s.todaySales.count} ta sotuv, jami ${money(s.todaySales.total)}`,
    `  • Naqd: ${money(s.todayBreakdown.naqd)}`,
    `  • Karta: ${money(s.todayBreakdown.karta)}`,
    ...s.todayBreakdown.qr.filter((w) => w.amount).map((w) => `  • ${w.name}: ${money(w.amount)}`),
    `  • Qarzga: ${money(s.todayBreakdown.qarz)}`,
    '',
    `Shu oy: ${s.monthSales.count} ta sotuv, jami ${money(s.monthSales.total)}`,
    '',
    '💰 Kassada hozir:',
    `  • Naqd: ${money(s.cashOnHand)}`,
    `  • Karta: ${money(s.cardOnHand)}`,
    ...s.wallets.map((w) => `  • ${w.name}: ${money(w.amount)}`),
    '',
    `🧾 Mijozlarning jami qarzi: ${money(s.totalDebt)}`,
    '',
    `📦 Ombor: ${s.productTypeCount} xil mahsulot, jami ${qty(s.productUnitCount)} birlik`,
    `⚠️ Qoldig'i kam (yoki tugagan): ${s.lowStockCount} ta`,
  ];
  return lines.join('\n');
}

// ---------- Ega holati (yangilik yuborish oqimi) ----------
// Server uxlab-uyg'onsa ham yo'qolmasligi uchun bazada saqlanadi.
function getOwnerState(data, chatId) {
  const all = (data.meta && data.meta.owner_bot_state) || {};
  const st = all[String(chatId)];
  if (!st) return null;
  // 1 soatdan eski holat — eskirgan, hisobga olinmaydi.
  if (Date.now() - Date.parse(st.at || 0) > 3600 * 1000) return null;
  return st;
}

function setOwnerState(data, chatId, state) {
  if (!data.meta) data.meta = {};
  if (!data.meta.owner_bot_state) data.meta.owner_bot_state = {};
  if (state) data.meta.owner_bot_state[String(chatId)] = { ...state, at: new Date().toISOString() };
  else delete data.meta.owner_bot_state[String(chatId)];
}

function newsConfirmKeyboard(count, withNext) {
  const row = [{ text: `✅ Yuborish (${count} ta mijoz)`, callback_data: 'news:send' }];
  const rows = [row];
  if (withNext) rows.push([{ text: '🔄 Boshqa matn', callback_data: 'news:tpl_next' }]);
  rows.push([{ text: '❌ Bekor qilish', callback_data: 'news:cancel' }]);
  return { reply_markup: { inline_keyboard: rows } };
}

function templatePreview(data, index) {
  const settings = getBotSettings(data);
  const i = ((Number(index) || 0) % NEWS_TEMPLATES.length + NEWS_TEMPLATES.length) % NEWS_TEMPLATES.length;
  return { index: i, text: fillTemplate(NEWS_TEMPLATES[i], settings, null) };
}

async function startNewsFlow(chatId) {
  const data = readData();
  const count = linkedCustomers(data).length;
  setOwnerState(data, chatId, null);
  writeData(data);
  if (count === 0) {
    await sendMessage(chatId, "Hali hech bir mijoz botga ulanmagan — yuboradigan odam yo'q.", ownerMenu());
    return;
  }
  await sendMessage(chatId, `📢 Yangilik yuborish — botga ${count} ta mijoz ulangan.\n\nQaysi turini tanlaysiz?`, {
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔄 Tayyor matn (har safar boshqasi)', callback_data: 'news:tpl' }],
        [{ text: "✍️ O'zim yozaman (matn, rasm, video...)", callback_data: 'news:own' }],
        [{ text: '❌ Bekor qilish', callback_data: 'news:cancel' }],
      ],
    },
  });
}

// Yuborish uzoq davom etishi mumkin — webhook'ni ushlab turmaslik uchun
// orqa fonda bajariladi, natija egasiga alohida xabar bo'lib keladi.
function runBroadcastInBackground(chatId, job) {
  sendMessage(chatId, '⏳ Yuborilmoqda...').catch(() => {});
  Promise.resolve()
    .then(job)
    .then((r) => sendMessage(chatId, `✅ Yuborildi: ${r.sent} ta${r.failed ? `, yetib bormadi: ${r.failed} ta (botni bloklagan)` : ''}.`, ownerMenu()))
    .catch((err) => sendMessage(chatId, `❌ Yuborishda xato: ${err.message}`, ownerMenu()).catch(() => {}));
}

async function sendOwnerDebtors(chatId) {
  const { text, extra } = buildDebtorsList(readData());
  await sendLongMessage(chatId, text, Object.keys(extra).length ? extra : ownerMenu());
}

async function sendOwnerLow(chatId) {
  // Avval tekshiruvni yangilab olamiz (o'tkazib yuborilgan xabar bo'lsa yuboriladi).
  await checkLowStockNow().catch(() => {});
  const data = readData();
  const group = getZakazGroup(data);
  let text = buildLowListText(data);
  text += group
    ? `\n\n👥 Zakas guruhi: ${group.title || 'ulangan'}`
    : '\n\nℹ️ Zakas guruhi hali ulanmagan. Botni guruhga qo\'shing va guruhda /guruh deb yozing.';
  await sendLongMessage(chatId, text, ownerMenu());
}

async function sendOwnerReport(chatId) {
  await sendMessage(chatId, '⏳ Umumiy hisobot tayyorlanmoqda...');
  try {
    const { buffer, report } = await renderFullReportPdf(await fullView());
    const bad = report.checks.filter((c) => !c.ok).length;
    await sendDocument(chatId, buffer, fullReportFileName(),
      bad === 0 ? "✅ Barcha tekshiruvlar mos keldi." : `⚠️ ${bad} ta tekshiruvda farq bor — PDF'ning 2-bo'limiga qarang.`);
  } catch (err) {
    await sendMessage(chatId, `❌ Hisobotni tayyorlab bo'lmadi: ${err.message}`);
  }
}

// (2026-12-07) /parol — ega parolni unutsa (o'ziniki yoki xodimniki)
// shu yerdan vaqtinchalik parol oladi. Bot FAQAT TELEGRAM_OWNER_IDS
// egasiga javob beradi, shuning uchun bu xavfsiz yo'l.
const ROLE_NAMES = { admin: 'admin', kassir: 'kassir', omborchi: 'omborchi' };
async function sendPasswordMenu(chatId) {
  const users = (readData().users || []);
  if (users.length === 0) {
    await sendMessage(chatId, 'Xodimlar topilmadi.', ownerMenu());
    return;
  }
  const rows = users.map((u) => [{
    text: `🔑 ${u.full_name} (${u.username}, ${ROLE_NAMES[u.role] || u.role}${u.active === false ? ', bloklangan' : ''})`,
    callback_data: `pw:${u.id}`,
  }]);
  rows.push([{ text: '❌ Bekor qilish', callback_data: 'pwno:0' }]);
  await sendMessage(chatId, "Kimning parolini tiklaymiz? Yangi vaqtinchalik parol beriladi, u bilan kirgach o'z parolini o'ylab topadi.", {
    reply_markup: { inline_keyboard: rows },
  });
}

function kodText(id) {
  return `🔑 Do'kon ${formatCode(id)} uchun ochish kodi:\n\n${makeUnlockCode(id)}\n\nBu kod faqat shu do'konda ishlaydi. Kiritish joyi: Sozlamalar → Reklamalar → «Ochish kodi».`;
}

const OWNER_HELP =
  "Pastdagi tugmalar (⌨️ belgisi bilan yashirish / ochish mumkin):\n🔍 Mahsulot qidirish — bosing, keyin nomini yozing (masalan: balon): qoldig'i, narxi va tan narxi chiqadi. Noto'g'ri yozilsa ham yaqinlarini topadi. «⬅️ Orqaga» — menyuga qaytish.\n📊 Holat — do'konning hozirgi holati\n🧾 Qarzdorlar — kimda qancha qarz (bosib batafsil ko'rasiz)\n⚠️ Kam qolganlar — tugayotgan mahsulotlar\n📄 Hisobot — to'liq umumiy hisobot (PDF)\n🛍 Buyurtmalar — botdan kelgan ochiq buyurtmalar (istalganini bekor qilish mumkin)\n📢 Yangilik — mijozlarga xabar (tayyor matn yoki o'zingiz yozgan matn/rasm/video)\n✉️ Mijozga xabar — bitta mijozga alohida xabar (matn, rasm, video yoki tayyor qarz eslatmasi)\n\nParolni unutsangiz (siz yoki xodim): Menyu → /parol\n\nZakas guruhi: botni guruhga qo'shib, guruhda /guruh deb yozing.";

// ---------- (2026-12-21) Bitta mijozga xabar ----------
async function startMessageFlow(chatId) {
  const data = readData();
  const { rows, total } = findMessageCustomers(data);
  if (total === 0) {
    await sendMessage(chatId, "Hali hech bir mijoz botga ulanmagan — yuboradigan odam yo'q.", ownerMenu());
    return;
  }
  setOwnerState(data, chatId, { step: 'msg_find' });
  writeData(data);
  await sendMessage(chatId, "✉️ Kimga yozamiz?\n\nMijozning ismini yoki telefon raqamini yozing — yoki pastdagi ro'yxatdan tanlang.", searchKeyboard('Mijoz ismi yoki telefoni'));
  await sendMessage(chatId, `Botga ulangan mijozlar${total > rows.length ? ` (${total} tadan ${rows.length} tasi)` : ''}:`, messageCustomersKeyboard(rows));
}

function msgConfirmKeyboard(customerId) {
  return {
    reply_markup: {
      inline_keyboard: [[{ text: '✅ Yuborish', callback_data: `mxs:${customerId}` }, { text: '❌ Bekor qilish', callback_data: 'mxno:0' }]],
    },
  };
}

// Mijozga xabar tugmalari: mx — tanlash, mxt — tayyor qarz eslatmasi,
// mxs — yuborish, mxno — bekor.
async function handleMessageCallback(cq, action, arg) {
  const chatId = cq.message?.chat?.id;
  const data = readData();
  if (action === 'mxno') {
    setOwnerState(data, chatId, null);
    writeData(data);
    await answerCallbackQuery(cq.id, 'Bekor qilindi');
    await sendMessage(chatId, '❌ Xabar yuborilmadi.', ownerMenu(true));
    return;
  }
  const c = (data.customers || []).find((x) => String(x.id) === String(arg));
  if (!isLinked(c)) {
    await answerCallbackQuery(cq.id, 'Bu mijoz botga ulanmagan — xabar bormaydi.', true);
    return;
  }
  if (action === 'mx') {
    setOwnerState(data, chatId, { step: 'msg_compose', customer_id: c.id });
    writeData(data);
    await answerCallbackQuery(cq.id);
    const debt = customerDebtTotal(data, [c.id]);
    const buttons = [];
    if (debt > 0) buttons.push([{ text: '📋 Tayyor qarz eslatmasi', callback_data: `mxt:${c.id}` }]);
    buttons.push([{ text: '❌ Bekor qilish', callback_data: 'mxno:0' }]);
    await sendMessage(
      chatId,
      `👤 ${c.full_name}${c.phone ? ` (${c.phone})` : ''}\n${debt > 0 ? `💰 Qarzi: ${moneyText(debt)}` : "Qarzi yo'q"}\n\n✍️ Endi xabarni yuboring: matn, rasm, video yoki ovozli xabar. Yuborishdan oldin yana so'rayman.`,
      { reply_markup: { inline_keyboard: buttons } }
    );
    return;
  }
  if (action === 'mxt') {
    const { text } = overdueDebtTemplate(data, c);
    setOwnerState(data, chatId, { step: 'msg_confirm', customer_id: c.id, text });
    writeData(data);
    await answerCallbackQuery(cq.id);
    await sendMessage(chatId, `${c.full_name} ga shu matn yuboriladi:\n\n━━━━━━━━━━\n${text}\n━━━━━━━━━━`, msgConfirmKeyboard(c.id));
    return;
  }
  // mxs — yuborish
  const st = getOwnerState(data, chatId);
  if (!st || st.step !== 'msg_confirm' || String(st.customer_id) !== String(c.id)) {
    await answerCallbackQuery(cq.id, "Bu so'rov eskirgan. «✉️ Mijozga xabar» ni qaytadan bosing.", true);
    return;
  }
  setOwnerState(data, chatId, null); // ikki marta bosilsa ham bir marta ketadi
  writeData(data);
  await answerCallbackQuery(cq.id, 'Yuborilmoqda...').catch(() => {});
  try {
    if (st.text) await sendOwnerMessage(c, { text: st.text });
    else await sendOwnerCopies(c, chatId, st.message_ids || []);
    await sendMessage(chatId, `✅ Yuborildi: ${c.full_name}`, ownerMenu(true));
  } catch (err) {
    writeData(data);
    await sendMessage(chatId, `❌ ${c.full_name} ga yuborilmadi: ${err.message}`, ownerMenu(true));
  }
}

// ---------- Guruh (zakas guruhi) ----------
async function handleGroupMessage(message) {
  const chatId = message.chat.id;
  const userId = message.from && message.from.id;
  const text = typeof message.text === 'string' ? message.text.trim() : '';
  const match = text.match(/^\/([A-Za-z_]+)(?:@\w+)?/);
  const command = match ? match[1].toLowerCase() : null;

  // Oddiy guruh "supergroup"ga aylanganda ID o'zgaradi — kuzatib boramiz.
  if (message.migrate_to_chat_id) {
    const data = readData();
    const g = getZakazGroup(data);
    if (g && String(g.chat_id) === String(chatId)) {
      g.chat_id = message.migrate_to_chat_id;
      writeData(data);
    }
    return;
  }

  if (command !== 'guruh' && command !== 'guruh_uzish') return;
  if (!isOwner(userId)) {
    await sendMessage(chatId, "Bu buyruq faqat do'kon egasi uchun.");
    return;
  }
  const data = readData();
  if (!data.meta) data.meta = {};
  if (command === 'guruh_uzish') {
    const g = getZakazGroup(data);
    if (!g || String(g.chat_id) !== String(chatId)) {
      await sendMessage(chatId, 'Bu guruh zakas guruhi sifatida ulanmagan edi.');
      return;
    }
    data.meta.zakaz_group = null;
    writeData(data);
    await sendMessage(chatId, "✅ Guruh uzildi — kam qolgan mahsulot xabarlari endi egasiga shaxsiy keladi.");
    return;
  }
  await connectGroup(message.chat);
}

async function connectGroup(chat) {
  const chatId = chat.id;
  const data = readData();
  if (!data.meta) data.meta = {};
  data.meta.zakaz_group = { chat_id: chatId, title: chat.title || '', connected_at: new Date().toISOString() };
  writeData(data);
  // Birinchi marta bo'lsa — hozirgi holat "boshlang'ich" deb belgilanadi.
  await checkLowStockNow().catch(() => {});
  const lowCount = lowProducts(readData()).length;
  await sendMessage(
    chatId,
    `✅ Bu guruh zakas guruhi sifatida ulandi.\n\nBundan buyon mahsulot qoldig'i (do'kon + ombor jami) o'z chegarasiga tushganda shu yerga xabar keladi. Xabar ostidagi «✅ Zakaz qilindi» tugmasini bosing — kim va qachon zakaz qilgani yozib qo'yiladi, ikkinchi marta zakaz qilinmaydi. Mahsulot kelganda xabarga «📦 Keldi» qo'shiladi.` +
      (lowCount > 0 ? `\n\nHozir allaqachon kam qolgan: ${lowCount} ta mahsulot (ro'yxat — botdagi «⚠️ Kam qolganlar» tugmasida).` : '')
  );
}

// ---------- Tugmalar (inline) bosilganda ----------
function personName(from) {
  if (!from) return "Noma'lum";
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
  return name || (from.username ? '@' + from.username : `ID ${from.id}`);
}

async function handleCallback(cq) {
  const data = String(cq.data || '');
  const from = cq.from || {};
  const msg = cq.message || {};
  const chatId = msg.chat && msg.chat.id;
  const [action, arg] = data.split(':');

  // Zakaz tugmasi — guruhdagi istalgan a'zo bosa oladi.
  if (action === 'zakaz' || action === 'zakaz_undo') {
    const r = await markOrdered(arg, personName(from), action === 'zakaz_undo');
    await answerCallbackQuery(cq.id, r.message, !r.ok);
    return;
  }

  if (action === 'noop') {
    await answerCallbackQuery(cq.id);
    return;
  }

  // (2026-12-08) Dastavka: mijoz to'lov usulini tanlaydi (o'z chekiga).
  if (action === 'dp' || action === 'dpd') {
    await handleCustomerPayCallback(cq);
    return;
  }

  // (2026-12-13) Bot-magazin: mijoz tanlovi va egasining narx tugmalari
  // (egalik shopBot ichida tekshiriladi).
  // (2026-12-22) Posway va hamkorlar takliflariga rozilik.
  if (action === 'rk') {
    const ok = String(cq.data).startsWith('rk:1');
    setAdsConsent(readData(), chatId, ok, String(cq.data) === 'rk:1h' ? 'hafta' : undefined);
    await answerCallbackQuery(cq.id, ok ? 'Rahmat!' : 'Tushunarli').catch(() => {});
    await editMessageReplyMarkup(chatId, cq.message.message_id).catch(() => {});
    await sendMessage(chatId, ok ? "Rahmat! Foydali taklif bo'lsa, yozamiz. O'chirish: magazin → Profil." : "Tushunarli, reklama yubormaymiz.");
    return;
  }
  // (2026-12-22) Magazin eslatmasi: «Eslatma kerak emas».
  if (action === 'ws') {
    muteReminders(readData(), chatId, true);
    await answerCallbackQuery(cq.id, 'Endi eslatma yubormaymiz').catch(() => {});
    await sendMessage(chatId, "Xo'p, savat haqida boshqa eslatmaymiz.");
    return;
  }
  // (2026-12-22) Egasi yangi mijozga magazinni ochadi.
  if (action === 'sh') {
    if (!isOwner(cq.from?.id)) { await answerCallbackQuery(cq.id, "Bu tugma faqat do'kon egasi uchun.", true); return; }
    const data = readData();
    const c = data.customers.find((x) => Number(x.id) === Number(String(cq.data).split(':')[1]) && !x.is_deleted);
    if (!c) { await answerCallbackQuery(cq.id, 'Mijoz topilmadi', true); return; }
    await setShopAccess(data, c, true);
    await answerCallbackQuery(cq.id, 'Magazin ochildi').catch(() => {});
    await editMessageReplyMarkup(chatId, cq.message.message_id).catch(() => {});
    await sendMessage(chatId, `✅ ${c.full_name}: magazin ochildi.`);
    return;
  }
  if (action === 'bm') {
    await handleShopCallback(cq);
    return;
  }

  // Qolgan hamma tugmalar — faqat egasi uchun.
  if (!isOwner(from.id)) {
    await answerCallbackQuery(cq.id, "Bu tugma faqat do'kon egasi uchun.", true);
    return;
  }

  // (2026-12-08) Ega: mijoz yuborgan karta chekini tasdiqlash / rad etish.
  if (action === 'dpok' || action === 'dpno') {
    await handleOwnerPayCallback(cq);
    return;
  }

  // (2026-12-16) Server to'lovi eslatmasidagi «✅ To'ladim».
  if (action === 'srvpaid') {
    const store = readData();
    const r = markPaid(store, arg, personName(from));
    if (!r.error) writeData(store);
    await answerCallbackQuery(cq.id, r.error || `✅ Belgilandi. Keyingi to'lov: ${niceDay(r.next_date)}`, true);
    return;
  }

  if (action === 'mx' || action === 'mxt' || action === 'mxs' || action === 'mxno') {
    await handleMessageCallback(cq, action, arg);
    return;
  }

  if (action === 'qarz') {
    await answerCallbackQuery(cq.id);
    await sendLongMessage(chatId, buildDebtorDetail(readData(), arg), ownerMenu());
    return;
  }

  if (action === 'pwno') {
    await answerCallbackQuery(cq.id, 'Bekor qilindi');
    await editMessageText(chatId, msg.message_id, '❌ Parol tiklash bekor qilindi.').catch(() => {});
    return;
  }

  if (action === 'pw' || action === 'pwok') {
    const db = readData();
    const u = (db.users || []).find((x) => String(x.id) === String(arg));
    if (!u) {
      await answerCallbackQuery(cq.id, 'Xodim topilmadi', true);
      return;
    }
    if (action === 'pw') {
      // Tasodifan bosib yuborilmasin — bir marta tasdiq so'raymiz.
      await answerCallbackQuery(cq.id);
      await editMessageText(chatId, msg.message_id, `${u.full_name} (login: ${u.username}) parolini tiklaymizmi?\n\nEski parol ishlamay qoladi, ochiq turgan kirishlari yopiladi.`, {
        reply_markup: { inline_keyboard: [[{ text: '✅ Ha, tiklash', callback_data: `pwok:${u.id}` }, { text: '❌ Bekor qilish', callback_data: 'pwno:0' }]] },
      }).catch(() => {});
      return;
    }
    const temp = generateTempPassword();
    applyPassword(u, temp, bcrypt);
    // Admin (egasining o'zi) vaqtinchalik paroldan keyin o'zinikini qo'yadi;
    // xodim esa shu parol bilan ishlayveradi (egasi uni biladi).
    u.must_change_password = u.role === 'admin';
    u.token_version = (u.token_version || 0) + 1;
    u.devices = []; // tiklangan parol bilan ham har qurilma botdan kod so'raydi
    u.sessions = [];
    u.password_reset_at = new Date().toISOString();
    u.password_reset_by = 'Telegram bot (egasi)';
    writeData(db);
    // Avval parolni egaga yetkazamiz (xabarni tahrirlab, bo'lmasa yangi
    // xabar bilan) — tugma javobi keyin, xatosi muhim emas.
    const resetText = `✅ Parol tiklandi.\n\nXodim: ${u.full_name}\nLogin: ${u.username}\nVaqtinchalik parol: ${temp}\n\n${u.role === 'admin' ? "Shu parol bilan kiring — darhol yangi parol o'ylab topish so'raladi." : "Bu parol Xodimlar sahifasida ham ko'rinadi."}${u.active === false ? "\n\n⚠️ Bu xodim bloklangan — avval Xodimlar sahifasida blokdan chiqaring." : ''}\n\nXavfsizlik uchun kirib bo'lgach bu xabarni o'chirib tashlang.`;
    try {
      await editMessageText(chatId, msg.message_id, resetText);
    } catch {
      await sendMessage(chatId, resetText, ownerMenu());
    }
    await answerCallbackQuery(cq.id, 'Parol tiklandi').catch(() => {});
    return;
  }

  if (action === 'news') {
    const db = readData();
    const count = linkedCustomers(db).length;
    const st = getOwnerState(db, chatId);

    if (arg === 'cancel') {
      setOwnerState(db, chatId, null);
      writeData(db);
      await answerCallbackQuery(cq.id, 'Bekor qilindi');
      await editMessageText(chatId, msg.message_id, '❌ Yangilik yuborish bekor qilindi.').catch(() => {});
      return;
    }

    if (arg === 'tpl' || arg === 'tpl_next') {
      const startIndex = arg === 'tpl_next' && st && st.step === 'confirm_template'
        ? Number(st.index) + 1
        : nextNewsTemplate(db, false).index;
      const p = templatePreview(db, startIndex);
      setOwnerState(db, chatId, { step: 'confirm_template', index: p.index });
      writeData(db);
      await answerCallbackQuery(cq.id);
      await editMessageText(chatId, msg.message_id, `Mijozlarga shu matn yuboriladi:\n\n━━━━━━━━━━\n${p.text}\n━━━━━━━━━━`, newsConfirmKeyboard(count, true));
      return;
    }

    if (arg === 'own') {
      setOwnerState(db, chatId, { step: 'await_custom' });
      writeData(db);
      await answerCallbackQuery(cq.id);
      await editMessageText(
        chatId,
        msg.message_id,
        "✍️ Endi xabaringizni shu yerga yuboring: matn, rasm (izohi bilan), video, ovozli xabar yoki fayl — qanday yuborsangiz, mijozlarga xuddi shunday boradi.\n\nYuborishdan oldin yana bir bor so'rayman.",
        { reply_markup: { inline_keyboard: [[{ text: '❌ Bekor qilish', callback_data: 'news:cancel' }]] } }
      );
      return;
    }

    if (arg === 'send') {
      if (!st || (st.step !== 'confirm_template' && st.step !== 'confirm_copy' && st.step !== 'confirm_text')) {
        await answerCallbackQuery(cq.id, "Bu so'rov eskirgan. «📢 Yangilik yuborish» ni qaytadan bosing.", true);
        return;
      }
      setOwnerState(db, chatId, null);
      let job;
      if (st.step === 'confirm_template') {
        const p = templatePreview(db, st.index);
        db.meta.news_rotation = (p.index + 1) % NEWS_TEMPLATES.length;
        job = () => broadcast(p.text);
      } else if (st.step === 'confirm_text') {
        job = () => broadcast(st.text);
      } else {
        job = () => broadcastCopy(st.from_chat_id, st.message_id);
      }
      writeData(db);
      await answerCallbackQuery(cq.id, 'Yuborilmoqda...');
      await editMessageText(chatId, msg.message_id, `${msg.text || 'Yangilik'}\n\n✅ Yuborishga berildi.`).catch(() => {});
      runBroadcastInBackground(chatId, job);
      return;
    }
  }

  await answerCallbackQuery(cq.id);
}

// ---------- Buyruqlar ----------
async function handleMessage(message) {
  if (!message || !message.chat) return;
  if (message.chat.type === 'group' || message.chat.type === 'supergroup') {
    await handleGroupMessage(message);
    return;
  }
  // Faqat shaxsiy suhbat: kanalda do'kon ma'lumoti chiqib ketmasin.
  if (message.chat.type !== 'private') return;

  const chatId = message.chat.id;
  const userId = message.from && message.from.id;
  let text = typeof message.text === 'string' ? message.text.trim() : '';
  const owner = isOwner(userId);
  // (2026-12-14) Tugmalar qisqartirildi — eski klaviaturadagi matnlar ham ishlayversin.
  if (owner && LEGACY_OWNER_BUTTONS[text]) text = LEGACY_OWNER_BUTTONS[text];

  const match = text.match(/^\/([A-Za-z_]+)(?:@\w+)?/);
  const command = match ? match[1].toLowerCase() : null;

  // ---- (2026-12-10) XODIMNI TELEGRAM'GA BOG'LASH (Mini App uchun) ----
  // Posway'dagi "📱 Telegram'ga ulash" havolasi: /start ulash_123456
  const link = text.match(/^\/(?:start\s+ulash_|ulash\s+)(\d{6})$/i);
  if (link) {
    const posUserId = consumeLinkCode(link[1]);
    const data = readData();
    const u = posUserId != null ? data.users.find((x) => x.id == posUserId) : null;
    if (!u) {
      await sendMessage(chatId, "❌ Kod noto'g'ri yoki eskirgan (10 daqiqa amal qiladi). Posway'da «📱 Telegram'ga ulash» ni qaytadan bosing.");
      return;
    }
    // Bitta Telegram — bitta xodim: boshqasida bo'lsa, o'sha yerdan olinadi.
    for (const other of data.users) if (other !== u && String(other.telegram_id || '') === String(userId)) delete other.telegram_id;
    u.telegram_id = userId;
    u.telegram_name = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(' ') || message.from?.username || '';
    writeData(data);
    const kb = owner ? ownerMenu(true) : { reply_markup: { keyboard: [[webAppButton()]], resize_keyboard: true, is_persistent: true } };
    await sendMessage(chatId, `✅ Ulandi: ${u.full_name}.\n\nEndi pastdagi «📱 Posway» tugmasini bossangiz — Posway telefonda parolsiz ochiladi.`, kb);
    return;
  }

  // ---- Bog'langan XODIM (ega emas): faqat "📱 Posway" tugmasi ----
  if (!owner) {
    const data = readData();
    const staff = data.users.find((x) => String(x.telegram_id || '') === String(userId) && x.active !== false);
    if (staff && (command === 'start' || command === 'menyu' || text === '📱 Posway')) {
      await sendMessage(chatId, `Assalomu alaykum, ${staff.full_name}! Posway'ni ochish uchun pastdagi «📱 Posway» tugmasini bosing.`, {
        reply_markup: { keyboard: [[webAppButton()]], resize_keyboard: true, is_persistent: true },
      });
      return;
    }
  }

  // ---- EGA ----
  if (owner) {
    const isMenuButton = OWNER_BUTTONS.includes(text);
    // Ega "o'zim yozaman" ni tanlagan bo'lsa — keyingi (buyruq/tugma bo'lmagan)
    // xabari yangilik sifatida olinadi.
    if (!command && !isMenuButton) {
      const data = readData();
      const st = getOwnerState(data, chatId);
      // (2026-12-10) Qidiruv rejimi: yozilgan matn — mahsulot nomi.
      if (st && st.step === 'await_search' && text) {
        setOwnerState(data, chatId, { step: 'await_search' }); // rejim davom etadi (1 soat)
        writeData(data);
        await sendLongMessage(chatId, buildSearchText(data, text), {});
        await sendMessage(chatId, "Yana boshqa nom yozsangiz — qidiraman. Menyuga qaytish: «⬅️ Orqaga».", searchKeyboard());
        return;
      }
      // (2026-12-13) Bot-magazin: ega buyurtma uchun yakuniy summani yozdi.
      if (st && st.step === 'await_order_total' && text) {
        const ok = await ownerTypedTotal(chatId, st.order_id, text, personName(message.from));
        if (ok) {
          const fresh = readData();
          setOwnerState(fresh, chatId, null);
          writeData(fresh);
        }
        return;
      }
      // (2026-12-12) Kod berish: yozilgan matn — do'kon ID'si.
      if (st && st.step === 'await_kod' && text && isVendor()) {
        const id = normalizeId(text);
        if (id.length !== 8) {
          await sendMessage(chatId, "❌ Do'kon ID 8 belgidan iborat, masalan: TFAV-9HKK. Qaytadan yozing yoki «⬅️ Orqaga».", searchKeyboard());
          return;
        }
        setOwnerState(data, chatId, null);
        writeData(data);
        await sendMessage(chatId, kodText(id), ownerMenu(true));
        return;
      }
      // (2026-12-21) Bitta mijozga xabar: avval mijoz izlanadi, keyin xabar olinadi.
      if (st && st.step === 'msg_find' && text) {
        const { rows, total } = findMessageCustomers(data, text);
        const linkedRows = rows.filter((r) => r.linked);
        const off = rows.filter((r) => !r.linked);
        const lines = [];
        if (total === 0) lines.push(`«${text}» topilmadi. Ismini boshqacha yoki telefon raqamini yozib ko'ring.`);
        else if (linkedRows.length) lines.push('Kimga yozamiz? 👇');
        if (off.length) lines.push(`${lines.length ? '\n' : ''}📵 Botga ulanmagan (xabar bormaydi): ${off.slice(0, 10).map((r) => r.customer.full_name).join(', ')}`);
        await sendMessage(chatId, lines.join('\n'), linkedRows.length ? messageCustomersKeyboard(linkedRows) : {});
        return;
      }
      if (st && (st.step === 'msg_compose' || (st.step === 'msg_confirm' && !st.text))) {
        const c = (data.customers || []).find((x) => String(x.id) === String(st.customer_id));
        const ids = [...(st.message_ids || []), message.message_id];
        const album = message.media_group_id || '';
        setOwnerState(data, chatId, { step: 'msg_confirm', customer_id: st.customer_id, message_ids: ids, album });
        writeData(data);
        // Albom (bir nechta rasm) bo'lib kelsa — bir marta so'raladi, hammasi ketadi.
        if (album && album === st.album) return;
        await sendMessage(chatId, `☝️ ${ids.length > 1 && !album ? `Shu ${ids.length} ta xabar` : 'Shu xabar'} ${c ? c.full_name : 'mijoz'} ga yuborilsinmi?`, {
          ...msgConfirmKeyboard(st.customer_id),
          reply_to_message_id: message.message_id,
        });
        return;
      }
      if (st && st.step === 'await_custom') {
        const count = linkedCustomers(data).length;
        setOwnerState(data, chatId, { step: 'confirm_copy', from_chat_id: chatId, message_id: message.message_id });
        writeData(data);
        await sendMessage(chatId, `☝️ Shu xabar ${count} ta mijozga yuborilsinmi?`, {
          ...newsConfirmKeyboard(count, false),
          reply_to_message_id: message.message_id,
        });
        return;
      }
    }
    // Boshqa tugma/buyruq bosilsa — chala qolgan yangilik oqimi bekor bo'ladi.
    if (command || isMenuButton) {
      const data = readData();
      if (getOwnerState(data, chatId)) {
        setOwnerState(data, chatId, null);
        writeData(data);
      }
    }

    if (text === OWNER_SEARCH || (command === 'qidir' && !text.replace(/^\/qidir(?:@\w+)?/i, '').trim())) {
      const data = readData();
      setOwnerState(data, chatId, { step: 'await_search' });
      writeData(data);
      await sendMessage(chatId, "🔍 Mahsulot nomini yozing (masalan: balon, fara nexia).\nNoto'g'ri yozsangiz ham yaqinlarini topaman.", searchKeyboard());
      return;
    }
    if (text === OWNER_BACK) {
      await sendMessage(chatId, 'Menyu 👇', ownerMenu(true));
      return;
    }
    if (command === 'start' || command === 'menyu' || command === 'help' || text === OWNER_CANCEL) {
      await sendMessage(chatId, `Salom! Siz do'kon egasi sifatida tanildingiz ✅\nTelegram ID: ${userId}\n\n${OWNER_HELP}${isVendor() ? "\n\n🔑 Kod berish — do'konga reklama qulfini ochish kodi (do'kon ID'si bo'yicha)." : ''}`, ownerMenu(true));
      return;
    }
    if (command === 'id') {
      await sendMessage(chatId, `Sizning Telegram ID raqamingiz: ${userId}`, ownerMenu());
      return;
    }
    // (2026-12-12) «🔑 Kod berish» yoki /kod <Do'kon ID> — reklama qulfini ochish kodi.
    // Faqat Posway egasining serverida (POSWAY_VENDOR=1) ishlaydi.
    if ((command === 'kod' || text === OWNER_KOD) && isVendor()) {
      const arg = command === 'kod' ? normalizeId(text.replace(/^\/kod(?:@\w+)?/i, '')) : '';
      if (arg.length === 8) {
        await sendMessage(chatId, kodText(arg), ownerMenu(true));
        return;
      }
      const data = readData();
      setOwnerState(data, chatId, { step: 'await_kod' });
      writeData(data);
      await sendMessage(chatId, "🔑 Do'kon ID'sini yozing (masalan: TFAV-9HKK).\n\nDo'kon ID — o'sha do'kondagi Posway: Sozlamalar → Reklamalar.", searchKeyboard());
      return;
    }
    if (command === 'xabar' || text === OWNER_MSG) {
      await startMessageFlow(chatId);
      return;
    }
    if (command === 'buyurtmalar' || text === OWNER_ORDERS) {
      await sendOwnerOrders(chatId);
      return;
    }
    if (command === 'parol' || text === OWNER_PASSWORD) {
      await sendPasswordMenu(chatId);
      return;
    }
    if (command === 'holat' || text === OWNER_HOLAT) {
      await sendMessage(chatId, buildHolatText(), ownerMenu());
      return;
    }
    if (command === 'qarzdorlar' || text === OWNER_DEBTORS) {
      await sendOwnerDebtors(chatId);
      return;
    }
    if (command === 'kam' || text === OWNER_LOW) {
      await sendOwnerLow(chatId);
      return;
    }
    if (command === 'hisobot' || text === OWNER_REPORT) {
      await sendOwnerReport(chatId);
      return;
    }
    if (command === 'yangilik' || text === OWNER_NEWS) {
      const custom = command === 'yangilik' ? text.replace(/^\/yangilik(?:@\w+)?/i, '').trim() : '';
      if (custom) {
        // "/yangilik <matn>" — avval ko'rsatib, tasdiq so'raymiz.
        const data = readData();
        const count = linkedCustomers(data).length;
        const body = fillTemplate(custom, getBotSettings(data), null);
        setOwnerState(data, chatId, { step: 'confirm_text', text: body });
        writeData(data);
        await sendMessage(chatId, `Mijozlarga shu matn yuboriladi:\n\n━━━━━━━━━━\n${body}\n━━━━━━━━━━`, newsConfirmKeyboard(count, false));
        return;
      }
      await startNewsFlow(chatId);
      return;
    }
    // (2026-12-10) Oddiy matn — mahsulot qidirish (masalan: "balon").
    if (command === 'qidir') {
      const query = text.replace(/^\/qidir(?:@\w+)?/i, '').trim();
      await sendLongMessage(chatId, buildSearchText(readData(), query), ownerMenu());
      return;
    }
    await sendMessage(chatId, "Pastdagi tugmalardan birini tanlang 👇 (mahsulot qidirish uchun — «🔍 Mahsulot qidirish»)", ownerMenu(true));
    return;
  }

  // ---- MIJOZ ----
  // (2026-12-08) Karta bilan to'lagan mijoz chek rasmini yubordi.
  if (!command && (message.photo || message.document)) {
    if (await handleCustomerReceipt(message)) return;
  }

  // Mijoz o'z raqamini yubordi (kontakt)
  if (message.contact) {
    const contact = message.contact;
    // Faqat O'Z raqami: boshqaning kontaktini yuborib, uning qarzini
    // ko'rib bo'lmasin.
    if (!contact.user_id || String(contact.user_id) !== String(userId)) {
      await sendMessage(chatId, "Iltimos, pastdagi «📱 Raqamni yuborish» tugmasi orqali O'Z raqamingizni yuboring.", askPhoneKeyboard());
      return;
    }
    const data = readData();
    const before = customersForChat(data, chatId).length;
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
    if (result.phoneChange) {
      const pc = result.phoneChange;
      await notifyOwners(`📱 ${pc.name} raqamini almashtirdi: ${pc.old || '—'} → ${pc.new}\n\nMijoz o'sha Telegram'dan yangi raqamini yubordi — yozuvdagi raqam yangilandi, yangi mijoz ochilmadi.`);
    }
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
    await sendMessage(chatId, lines.join('\n'), fullMenuFor(result.customers));
    // (2026-12-08) Qarzi bo'lsa — to'liq ro'yxat (eski qarz + har bir chek).
    if (debt > 0) await sendLongMessage(chatId, buildDebtText(data, result.customers));
    await askAdsConsent(readData(), chatId);
    // Magazin yangi mijozga yopiq turadi — egasi bir bosishda ochadi.
    if (!before && webShopOn() && !shopOpenFor(readData(), result.customers)) {
      await notifyOwners(`🆕 ${name}${result.customers[0].phone ? ` (${result.customers[0].phone})` : ''} botga ulandi.\n\nOnlayn magazin u uchun yopiq. Keyin ham ochsa bo'ladi: Posway → Mijozlar.`,
        { reply_markup: { inline_keyboard: [[{ text: '🛍 Magazinni ochish', callback_data: `sh:${result.customers[0].id}` }]] } });
    }
    return;
  }

  if (command === 'start' || command === 'id') {
    if (getOwnerIds().length === 0) {
      // Birinchi sozlash: ega o'z ID'sini bilib, Render'ga qo'yishi uchun.
      await sendMessage(
        chatId,
        `Salom! Sizning Telegram ID raqamingiz:\n\n${userId}\n\nEga bo'lib ulanish: Posway → Sozlamalar → Telegram bot → «Ega ulash». Yoki uni serverga TELEGRAM_OWNER_IDS nomi bilan qo'ying va qayta ishga tushiring.`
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
      let changed = clearCustomerState(data, chatId);
      for (const c of linked) {
        if (c.telegram_blocked) { c.telegram_blocked = false; changed = true; }
      }
      if (changed) writeData(data);
      await sendMessage(chatId, `Assalomu alaykum, ${linked[0].full_name}! ${settings.shop_name} botiga xush kelibsiz.\nPastdagi tugmalardan foydalaning.`, fullMenuFor(linked));
      await askAdsConsent(readData(), chatId);
      return;
    }
    await sendMessage(
      chatId,
      `Assalomu alaykum! Bu ${settings.shop_name} do'konining rasmiy boti.\n\nQarzingiz va xaridlaringizni ko'rish, xarid/to'lov haqida xabar olish uchun pastdagi «📱 Raqamni yuborish» tugmasini bosing.`,
      askPhoneKeyboard()
    );
    return;
  }

  // ---- (2026-12-13) Bot-magazin ----
  // Buyruq yoki menyu tugmasi bosilsa — chala qolgan buyurtma bosqichi
  // (ro'yxat/manzil/sabab kutish) to'xtaydi, buyurtmaning o'zi saqlanadi.
  if (command || [MENU_DEBT, MENU_PURCHASES, MENU_CONTACT].includes(text)) {
    const d0 = readData();
    if (clearCustomerState(d0, chatId)) writeData(d0);
  }
  if (text === MENU_ORDER || command === 'buyurtma') {
    await startOrder(chatId);
    return;
  }
  if (!command && (await handleShopMessage(message))) return;
  if (text === SHOP_CANCEL) {
    await sendMessage(chatId, 'Menyu 👇', customersForChat(readData(), chatId).length > 0 ? customerMenu(chatId) : askPhoneKeyboard());
    return;
  }

  // ---- Mijoz menyusi ----
  if (command === 'qarz' || command === 'xaridlar' || command === 'aloqa' || text === MENU_DEBT || text === MENU_PURCHASES || text === MENU_CONTACT) {
    const data = readData();
    if (command === 'aloqa' || text === MENU_CONTACT) {
      await sendMessage(chatId, buildContactText(data), customersForChat(data, chatId).length > 0 ? menuFor(customersForChat(data, chatId)) : askPhoneKeyboard());
      return;
    }
    const linked = customersForChat(data, chatId);
    if (linked.length === 0) {
      await sendMessage(chatId, "Avval raqamingizni yuboring — shunda ma'lumotlaringizni ko'rsata olaman.", askPhoneKeyboard());
      return;
    }
    const reply = command === 'qarz' || text === MENU_DEBT ? buildDebtText(data, linked) : buildPurchasesText(data, linked);
    await sendLongMessage(chatId, reply, menuFor(linked));
    return;
  }

  if (command === 'stop') {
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

  if (command === 'holat' || command === 'hisobot' || command === 'yangilik' || command === 'qarzdorlar' || command === 'kam' || command === 'parol') {
    await sendMessage(chatId, "Bu buyruq faqat do'kon egasi uchun.");
    return;
  }

  if (command === 'help') {
    await sendMessage(
      chatId,
      "Buyruqlar:\n/start — boshlash\n/buyurtma — onlayn magazin\n/qarz — qarzim\n/xaridlar — xaridlarim\n/aloqa — do'kon bilan aloqa\n/stop — botdan uzilish",
      customersForChat(readData(), chatId).length > 0 ? customerMenu(chatId) : askPhoneKeyboard()
    );
    return;
  }

  // Noma'lum buyruq yoki oddiy matn
  if (command || text) {
    const linkedNow = customersForChat(readData(), chatId).length > 0;
    await sendMessage(
      chatId,
      linkedNow ? "Pastdagi tugmalardan foydalaning. Savol yoki taklif bo'lsa — «📞 Aloqa»." : "Boshlash uchun pastdagi «📱 Raqamni yuborish» tugmasini bosing.",
      linkedNow ? customerMenu(chatId) : askPhoneKeyboard()
    );
  }
}

// ---------------------------------------------------------------------
// (2026-12-21) FILIALLAR: kelgan xabar QAYSI filialda ishlanadi.
//   Tugma  — qaysi filial xabarining tagida bo'lsa, o'shaniki ("...~2").
//   Egasi  — «🏢 Filial tanlash» da tanlangani; chala qolgan savolga javob
//            (summa, mijoz ismi...) esa savol bergan filialga boradi.
//   Mijoz  — yozilgan filiali; bir nechtasida bo'lsa qarz va xaridlar
//            har biridan alohida keladi.
//   Guruh  — /guruh yozilganda egasi tanlagan filialga ulanadi.
// ---------------------------------------------------------------------
const pendingContacts = new Map(); // bot:chat → { message, at } — yangi mijoz filial tanlaguncha

function ownerBranch(chatId) {
  const id = sharedData().bot[String(chatId)];
  const ids = servedBranchIds();
  return ids.includes(id) ? id : ids[0];
}

function branchButtons(action, ids) {
  return { reply_markup: { inline_keyboard: ids.map((id) => [{ text: `🏢 ${branchName(id)}`, callback_data: `fil:${action}:${id}` }]) } };
}

function summaryText() {
  const { branches, total, in_transit: way, shortage } = branchesSummary();
  const block = (r) => [
    `Bugun: ${money(r.today_total)} (${r.today_count} ta sotuv)`,
    `Shu oy: ${money(r.month_total)}`,
    `Kassa: naqd ${money(r.cash)}, karta ${money(r.card)}${r.qr ? `, QR hisoblarda ${money(r.qr)}` : ''}`,
    `Mijozlar qarzi: ${money(r.customer_debt)}`,
    `Mahsulot (tannarxda): ${money(r.stock_value)}`,
  ].map((x) => `  • ${x}`);
  const lines = [`🧮 Hamma filial birga`, `🕒 ${tashkentNowText()} (Toshkent vaqti)`, '', 'JAMI', ...block(total)];
  if (way.count > 0) lines.push(`  • Yo'ldagi mol: ${way.count} ta jo'natma, ${money(way.value)}`);
  if (shortage.count > 0) lines.push(`  • Kam kelgan, aniqlanmoqda: ${shortage.count} xil, ${money(shortage.value)}`);
  for (const b of branches) lines.push('', `🏢 ${b.name}${b.is_archived ? ' (yopilgan)' : ''}`, ...block(b));
  return lines.join('\n');
}

async function dispatchCallback(cq) {
  const m = /~(\d+)$/.exec(String(cq.data || ''));
  const id = m ? Number(m[1]) : servedBranchIds().includes(MAIN_BRANCH) ? MAIN_BRANCH : servedBranchIds()[0];
  if (m) cq.data = cq.data.slice(0, m.index);
  const chatId = cq.message?.chat?.id;
  const [action, what, arg] = String(cq.data || '').split(':');
  if (action === 'fil') {
    const branch = findBranch(arg);
    if (!branch || !servedBranchIds().includes(branch.id)) {
      await answerCallbackQuery(cq.id, 'Bu filial topilmadi', true);
      return;
    }
    await answerCallbackQuery(cq.id);
    if (what === 'set' && isOwner(cq.from?.id)) {
      sharedData().bot[String(chatId)] = branch.id;
      writeShared();
      await runInBranch(branch.id, () => sendMessage(chatId, '✅ Endi shu filialdasiz. Pastdagi tugmalar shu filial bo\'yicha ishlaydi.', ownerMenu(true)));
    } else if (what === 'buy' && linkedBranchIds(chatId).includes(branch.id)) {
      await runInBranch(branch.id, () => startOrder(chatId));
    } else if (what === 'new') {
      const p = pendingContacts.get(`${currentBot()}:${chatId}`);
      pendingContacts.delete(`${currentBot()}:${chatId}`);
      if (!p || Date.now() - p.at > 3600 * 1000) await sendMessage(chatId, "Raqamingizni qaytadan yuboring 👇", askPhoneKeyboard());
      else await runInBranch(branch.id, () => handleMessage(p.message));
    }
    return;
  }
  if (!servedBranchIds().includes(id)) {
    await answerCallbackQuery(cq.id, "Bu filial endi boshqa botda ishlaydi", true);
    return;
  }
  await runInBranch(id, () => handleCallback(cq));
}

// Mijoz xabari qaysi filial(lar)da ishlanishi. null — savol berildi, ish tugadi.
async function customerBranches(message, text, command) {
  const chatId = message.chat.id;
  const linked = linkedBranchIds(chatId);
  const c = message.contact;
  if (c && c.user_id && String(c.user_id) === String(message.from?.id)) {
    const key = phoneKey(c.phone_number);
    const known = servedBranchIds()
      .filter((id) => linked.includes(id) || (key && (branchData(id).customers || []).some((x) => !x.is_deleted && phoneKey(x.phone) === key)));
    if (known.length > 0) return known;
    if (servedBranchIds().length === 1) return servedBranchIds();
    pendingContacts.set(`${currentBot()}:${chatId}`, { message, at: Date.now() });
    await sendMessage(chatId, "Qaysi filialimizdan xarid qilasiz?", branchButtons('new', servedBranchIds()));
    return null;
  }
  if (linked.length < 2) return [linked[0] ?? servedBranchIds()[0]];

  if (text === MENU_ORDER || command === 'buyurtma') {
    await sendMessage(chatId, 'Qaysi filialdan buyurtma berasiz?', branchButtons('buy', linked));
    return null;
  }
  const isMenu = [MENU_DEBT, MENU_PURCHASES, MENU_CONTACT].includes(text);
  if (isMenu || ['qarz', 'xaridlar', 'aloqa', 'stop'].includes(command)) return linked;
  if (command === 'start') {
    for (const id of linked) {
      const data = branchData(id);
      let changed = clearCustomerState(data, chatId);
      for (const x of customersForChat(data, chatId)) if (x.telegram_blocked) { x.telegram_blocked = false; changed = true; }
      if (changed) writeData(data);
    }
    return [linked[0]];
  }
  if (message.photo || message.document) {
    // Karta to'lovi cheki — to'lovi kutilayotgan (eng oxirgi) filialniki.
    const waiting = linked.map((id) => {
      const data = branchData(id);
      const ids = new Set(customersForChat(data, chatId).map((x) => Number(x.id)));
      const at = Math.max(0, ...(data.sales || []).filter((s) => ids.has(Number(s.customer_id)) && s.payment_status === 'pending' && s.customer_payment?.method === 'karta')
        .map((s) => Date.parse(s.customer_payment.at || 0) || 0));
      return { id, at };
    }).filter((x) => x.at > 0).sort((a, b) => b.at - a.at);
    if (waiting.length > 0) return [waiting[0].id];
  }
  return [linked.find((id) => hasCustomerState(branchData(id), chatId)) ?? linked[0]];
}

// Sozlamalar → Telegram bot'dagi bir martalik havola: egani yoki zakas
// guruhini ulaydi. Kod faqat o'z filialining botida ishlaydi.
async function handleBotCode(message) {
  const code = takeBotCode(message.text);
  if (!code) return false;
  const chatId = message.chat.id;
  const isPrivate = message.chat.type === 'private';
  if (code.expired || !servedBranchIds().includes(code.branch) || (code.kind === 'ega') !== isPrivate || !message.from?.id) {
    await sendMessage(chatId, "❌ Havola eskirgan (10 daqiqa ishlaydi). Posway'da Sozlamalar → Telegram bot bo'limidan yangisini oling.");
    return true;
  }
  code.use();
  if (code.kind === 'ega') {
    addOwner(currentBot(), message.from);
    await setOwnerCommands(chatId).catch(() => {});
    await runInBranch(code.branch, () => sendMessage(chatId, "✅ Siz bu botga do'kon egasi bo'lib ulandingiz.\n\nHisobot, ogohlantirish va zaxira nusxalar shu yerga keladi.", ownerMenu(true)));
  } else {
    await runInBranch(code.branch, () => connectGroup(message.chat));
  }
  return true;
}

// (2026-12-22) «Botda ochish» havolasi: /start magazin (eski havolalarda savat_KOD).
async function handleShopStart(message) {
  if (!/^\/start\s+(?:savat_[0-9a-f]{16}|magazin)$/.test(String(message.text || '').trim()) || message.chat.type !== 'private') return false;
  const chatId = message.chat.id;
  const linked = linkedBranchIds(chatId);
  const branch = linked.find((id) => runInBranch(id, () => webShopOn() && shopOpenFor(branchData(id), customersForChat(branchData(id), chatId)))) ?? linked[0] ?? servedBranchIds()[0];
  await runInBranch(branch, () => startOrder(chatId));
  return true;
}

async function dispatchMessage(message) {
  const served = servedBranchIds();
  if (!message || !message.chat || served.length === 0) return;
  if (await handleBotCode(message)) return;
  if (await handleShopStart(message)) return;
  const summary = /^\/umumiy\b/.test(message.text || '') || message.text === OWNER_ALL;
  if (served.length === 1 && !(summary && currentBot() === MAIN_BRANCH && isMultiBranch())) {
    await runInBranch(served[0], () => handleMessage(message));
    return;
  }
  const chatId = message.chat.id;
  const text = typeof message.text === 'string' ? message.text.trim() : '';
  const command = text.match(/^\/([A-Za-z_]+)(?:@\w+)?/)?.[1].toLowerCase() || null;
  const inAll = async (ids) => { for (const id of ids) await runInBranch(id, () => handleMessage(message)); };

  if (message.chat.type !== 'private') {
    const own = served.filter((id) => String(getZakazGroup(branchData(id))?.chat_id) === String(chatId));
    if ((command === 'guruh_uzish' || message.migrate_to_chat_id) && own.length > 0) await inAll(own);
    else await inAll([ownerBranch(message.from?.id)]);
    return;
  }

  if (!isOwner(message.from?.id)) {
    const ids = await customerBranches(message, text, command);
    if (ids) await inAll(ids);
    return;
  }

  const button = LEGACY_OWNER_BUTTONS[text] || text;
  const states = served.map((id) => ({ id, st: getOwnerState(branchData(id), chatId) })).filter((x) => x.st)
    .sort((a, b) => Date.parse(b.st.at) - Date.parse(a.st.at));
  if (command || OWNER_BUTTONS.includes(button)) {
    // Yangi ish boshlandi — hamma filialdagi chala savollar bekor.
    for (const { id } of states) {
      setOwnerState(branchData(id), chatId, null);
      writeData(branchData(id));
    }
    if (command === 'filial' || button === OWNER_BRANCH) {
      await sendMessage(chatId, `Hozir: 🏢 ${branchName(ownerBranch(chatId))}\n\nQaysi filialga o'tamiz?`, branchButtons('set', served));
      return;
    }
    if ((command === 'umumiy' || button === OWNER_ALL) && currentBot() === MAIN_BRANCH) {
      await sendLongMessage(chatId, summaryText());
      return;
    }
  } else if (states.length > 0) {
    await inAll([states[0].id]);
    return;
  }
  await inAll([ownerBranch(chatId)]);
}

async function dispatch(update) {
  if (update.callback_query) await dispatchCallback(update.callback_query);
  else await dispatchMessage(update.message);
}

// ---------- Webhook ----------
function secretMatches(provided) {
  const expected = getWebhookSecret();
  if (!expected || typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// /webhook — asosiy bot, /webhook/2 — 2-filialning o'z boti.
router.post('/webhook/:bot(\\d+)?', async (req, res) => outsideBranch(() => runWithBot(req.params.bot || MAIN_BRANCH, async () => {
  if (!isConfigured()) return res.status(503).json({ error: "Telegram bot sozlanmagan" });
  if (!secretMatches(req.headers['x-telegram-bot-api-secret-token'])) {
    return res.status(401).json({ error: 'Ruxsat yo\'q' });
  }

  try {
    if (typeof req.body?.message?.text === 'string') req.body.message.text = original(req.body.message.text);
    await dispatch(req.body || {});
  } catch (err) {
    // Xatoga qaramay 200 qaytaramiz — aks holda Telegram bir xil xabarni
    // qayta-qayta yuboraveradi.
    console.log(`❌ Telegram xabarini qayta ishlashda xato: ${err.message}`);
  }
  return res.sendStatus(200);
})));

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

// Ketma-ket: bir filialdagi xato qolganining xabarini to'xtatmaydi.
async function eachBranch(list, fn) {
  const out = [];
  for (const b of list) {
    try {
      out.push(await runInBranch(b.id, fn));
    } catch (err) {
      console.log(`❌ ${b.name}: ${err.message}`);
    }
  }
  return out;
}

async function sendAutoReport() {
  const data = readData();
  const { buffer, report } = await renderFullReportPdf(await fullView(data));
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
  const today = tashkentDay();
  // Har filialga alohida hisobot; bugun yuborilgani qayta yuborilmaydi.
  const due = activeBranches().filter((b) => {
    const last = branchData(b.id).meta?.lastAutoReportDay || null;
    return !last || Math.round((Date.parse(today) - Date.parse(last)) / 86400000) >= every;
  });
  if (due.length === 0) return res.json({ ok: true, sent: false, reason: 'Allaqachon yuborilgan' });
  if (autoReportRunning) return res.json({ ok: true, sent: false, reason: 'Hozir tayyorlanmoqda' });

  // Darhol javob qaytaramiz (cron xizmati uzoq kutib qolmasin), PDF esa
  // orqa fonda tayyorlanib yuboriladi.
  autoReportRunning = true;
  res.json({ ok: true, sent: 'started' });
  eachBranch(due, sendAutoReport)
    .then((list) => list.reduce((x, n) => x + n, 0))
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
  const due = activeBranches().filter((b) => req.query.force === '1' || branchData(b.id).meta?.lastDailyDay !== today);
  if (due.length === 0) return res.json({ ok: true, sent: false, reason: `Bugun (${today}) allaqachon yuborilgan` });
  if (dailyRunning) return res.json({ ok: true, sent: false, reason: 'Hozir yuborilmoqda' });

  dailyRunning = true;
  res.json({ ok: true, sent: 'started' });
  eachBranch(due, async () => {
    const r = await runDaily();
    // Kunda bir marta kam qolganlar ham tekshirib qo'yiladi (o'tkazib
    // yuborilgan xabar bo'lsa).
    await checkLowStockNow().catch(() => {});
    console.log(`✅ Ertalabki xabarlar: salom ${r.greetings}, eslatma ${r.reminders}, xato ${r.failed}`);
  })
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
      adsOk: customers.filter((c) => c.telegram_chat_id != null && !c.telegram_blocked && c.ads?.ok).length,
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
