// ---------------------------------------------------------------------
// Telegram bot bilan ishlash (Bot API ustidan yupqa qatlam).
//
// SMS (Eskiz) o'rniga Telegram bot tanlandi: bepul, hech qanday yuridik
// shaxs/ruxsat talab qilmaydi va faqat matn emas, balki chek, tugma va
// PDF ham yubora oladi.
//
// MUHIM — bot tokeni muhit o'zgaruvchisidan (TELEGRAM_BOT_TOKEN) yoki
// Sozlamalar → Telegram bot'da saqlanganidan (lib/botSetup.js) o'qiladi va
// hech qachon kodga, logga, xato xabariga yoki sahifaga yozilmaydi.
// Token berilmagan bo'lsa, bot funksiyasi shunchaki o'chiq turadi va
// ilovaning qolgan qismiga umuman ta'sir qilmaydi.
//
// Bot qanday qabul qiladi: "webhook" usuli — Telegram har bir yangi
// xabarni serverimizga o'zi yuboradi. Render'ning bepul tarifida server
// uxlab qolsa, kelgan xabar uni uyg'otadi.
// ---------------------------------------------------------------------

import crypto from 'crypto';
import { tilOf, sayExtra } from './botTil.js';
import { AsyncLocalStorage } from 'async_hooks';
import { allBranches, activeBranches, branchData, branchName, explicitBranchId, sharedData, MAIN_BRANCH } from '../db/store.js';

// (test uchun) TELEGRAM_API_BASE orqali almashtirish mumkin — odatiy holatda
// Telegram'ning haqiqiy manzili ishlatiladi.
const API = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';

// ---------- (2026-12-21) HAR FILIALNING O'Z BOTI ----------
// Bot raqami = u ulangan filial raqami. O'z boti yo'q filial — asosiy botda.
// Filial ichida ishlayotgan kod avtomatik o'sha filialning botidan yozadi;
// xabar hali filialga bog'lanmagan payt (webhook) — xabar kelgan bot.
const botContext = new AsyncLocalStorage();
export const runWithBot = (bot, fn) => botContext.run(Number(bot) || MAIN_BRANCH, fn);

export const ownBot = (id) => (sharedData().bots?.[id]?.token ? sharedData().bots[id] : null);
export const botOf = (branchId) => (ownBot(branchId) ? Number(branchId) : MAIN_BRANCH);
export function currentBot() {
  const b = explicitBranchId();
  return b !== null ? botOf(b) : botContext.getStore() ?? MAIN_BRANCH;
}
export const botToken = (bot) => ownBot(bot)?.token || (Number(bot) === MAIN_BRANCH ? process.env.TELEGRAM_BOT_TOKEN || '' : '');
export const botUsername = (bot = currentBot()) => ownBot(bot)?.username || process.env.TELEGRAM_BOT_USERNAME || 'poswaybot';
// Shu botda ishlaydigan ochiq filiallar.
export const servedBranchIds = (bot = currentBot()) => activeBranches().map((b) => b.id).filter((id) => botOf(id) === Number(bot));
export function allBots() {
  return [MAIN_BRANCH, ...activeBranches().map((b) => b.id).filter((id) => id !== MAIN_BRANCH && ownBot(id))].filter((b) => botToken(b));
}

export function getToken() {
  return botToken(currentBot());
}

export function isConfigured() {
  return Boolean(getToken());
}

// Webhook'ni boshqalar soxta so'rov bilan chaqira olmasligi uchun
// Telegram har bir so'rovga maxfiy "secret_token" qo'shib yuboradi.
// Uni alohida o'zgaruvchi qilib saqlamaymiz — tokendan hosil qilamiz
// (token o'zgarsa, u ham o'zgaradi).
export function getWebhookSecret() {
  const token = getToken();
  if (!token) return '';
  return crypto.createHash('sha256').update('posway-webhook:' + token).digest('hex').slice(0, 48);
}

// Egasining Telegram ID'lari: server sozlamasidagi (TELEGRAM_OWNER_IDS) hamma
// botda ega; Posway ichidan ulanganlar — ulangan botida.
export function envOwnerIds() {
  return String(process.env.TELEGRAM_OWNER_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
export function getOwnerIds() {
  const linked = (sharedData().bots?.[currentBot()]?.owners || []).map((o) => String(o.id));
  return [...new Set([...envOwnerIds(), ...linked])];
}

export function isOwner(telegramUserId) {
  return getOwnerIds().includes(String(telegramUserId));
}

// ---------- (2026-12-21) FILIALLAR ----------
// Mijoz (Telegram chat) shu botdagi qaysi filiallarda yozilgan.
export function linkedBranchIds(chatId) {
  return servedBranchIds().filter((id) => (branchData(id).customers || [])
    .some((c) => !c.is_deleted && c.telegram_chat_id != null && String(c.telegram_chat_id) === String(chatId)));
}

// Egasiga, guruhga va bir nechta filialda yozilgan mijozga boradigan xabar
// boshida filial nomi turadi — raqamlar qaysi filialniki ekani bilinsin.
// Mijozga boradigan xabar tanlangan alifboda. Egasi va guruhga — doim lotinda.
function tilFor(chatId) {
  if (!(Number(chatId) > 0) || isOwner(chatId)) return null;
  try { return tilOf(branchData(explicitBranchId() ?? currentBot())?.meta?.bot_settings?.til); } catch { return null; }
}
function withBranchName(chatId, text) {
  const id = explicitBranchId();
  if (id === null || servedBranchIds().length < 2 || !text) return text;
  if (!isOwner(chatId) && !(Number(chatId) < 0) && linkedBranchIds(chatId).length < 2) return text;
  const head = `🏢 ${branchName(id)}`;
  return String(text).startsWith(head) ? text : `${head}\n${text}`;
}

// Xabar ostidagi tugma qaysi filialdan chiqqanini o'zida olib yuradi
// ("zakaz:5~2") — keyin bosilganda ham o'sha filialda bajariladi.
function tagButtons(extra) {
  const id = explicitBranchId();
  const rows = extra?.reply_markup?.inline_keyboard;
  if (id === null || !Array.isArray(rows) || allBranches().length < 2) return extra;
  const tag = (b) => {
    if (b.callback_data && id !== MAIN_BRANCH && !/~\d+$/.test(b.callback_data)) return { ...b, callback_data: `${b.callback_data}~${id}` };
    if (b.web_app?.url && !/[?&]filial=/.test(b.web_app.url)) return { ...b, web_app: { url: `${b.web_app.url}${b.web_app.url.includes('?') ? '&' : '?'}filial=${id}` } };
    return b;
  };
  return { ...extra, reply_markup: { ...extra.reply_markup, inline_keyboard: rows.map((r) => r.map(tag)) } };
}

// (2026-12-22) Pastdagi klaviaturadan ochilgan Mini App'ga Telegram mijoz kimligini
// bermaydi. Shuning uchun «🛍 Magazin» tugmasi manziliga shu chatning
// imzolangan kaliti qo'shiladi (180 kun; menyu har yangilanganda yangilanadi).
const shopKeyMac = (token, body) => crypto.createHmac('sha256', `posway-shop:${token}`).update(body).digest('hex').slice(0, 40);
export function shopKey(chatId) {
  const body = `${chatId}.${Math.floor(Date.now() / 86400000) + 180}`;
  return `${body}.${shopKeyMac(getToken(), body)}`;
}
export function readShopKey(key) {
  const m = /^(\d{1,20})\.(\d{1,6})\.([0-9a-f]{40})$/.exec(String(key || ''));
  if (!m || Number(m[2]) < Date.now() / 86400000) return null;
  for (const bot of allBots()) {
    const mac = shopKeyMac(botToken(bot), `${m[1]}.${m[2]}`);
    if (crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(m[3]))) return { id: Number(m[1]) };
  }
  return null;
}
function signShopButton(chatId, extra) {
  const rows = extra?.reply_markup?.keyboard;
  if (!Array.isArray(rows) || !(Number(chatId) > 0)) return extra;
  const sign = (b) => (b.web_app?.url?.includes('/magazin.html')
    ? { ...b, web_app: { url: `${b.web_app.url}${b.web_app.url.includes('?') ? '&' : '?'}k=${shopKey(chatId)}` } } : b);
  return { ...extra, reply_markup: { ...extra.reply_markup, keyboard: rows.map((r) => r.map(sign)) } };
}

async function callApi(method, body) {
  return askTelegram(getToken(), method, body);
}

export async function askTelegram(token, method, body) {
  if (!token) throw new Error('Telegram bot sozlanmagan (TELEGRAM_BOT_TOKEN yo\'q)');

  let response;
  try {
    response = await fetch(`${API}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
  } catch (err) {
    // err.message tokenni o'z ichiga olmasligi uchun faqat umumiy matn.
    throw new Error(`Telegram bilan bog'lanib bo'lmadi (${method})`);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // javob JSON bo'lmasa — pastda xato beramiz
  }

  if (!response.ok || !data || data.ok !== true) {
    const desc = data && data.description ? data.description : `HTTP ${response.status}`;
    throw new Error(`Telegram xatosi (${method}): ${desc}`);
  }
  return data.result;
}

export async function sendMessage(chatId, text, extra = {}) {
  const tr = tilFor(chatId);
  const say = tr || ((s) => s);
  return callApi('sendMessage', { chat_id: chatId, text: withBranchName(chatId, say(text)), ...signShopButton(chatId, tagButtons(sayExtra(tr, extra))) });
}

// Uzun matnni (4096 belgi chegarasi) bir nechta xabarga bo'lib yuboradi —
// qatorlar o'rtasidan kesmaydi. Tugmalar (extra) faqat oxirgi bo'lakka qo'yiladi.
export async function sendLongMessage(chatId, text, extra = {}, max = 3900) {
  const parts = [];
  let current = '';
  for (const line of String(text).split('\n')) {
    const piece = line.length > max ? line.slice(0, max) : line;
    if (current && current.length + 1 + piece.length > max) {
      parts.push(current);
      current = piece;
    } else {
      current = current ? current + '\n' + piece : piece;
    }
  }
  if (current || parts.length === 0) parts.push(current || ' ');
  let last = null;
  for (let i = 0; i < parts.length; i++) {
    last = await sendMessage(chatId, parts[i], i === parts.length - 1 ? extra : {});
  }
  return last;
}

export async function editMessageText(chatId, messageId, text, extra = {}) {
  const tr = tilFor(chatId);
  return callApi('editMessageText', { chat_id: chatId, message_id: messageId, text: withBranchName(chatId, tr ? tr(text) : text), ...tagButtons(sayExtra(tr, extra)) });
}

export async function answerCallbackQuery(callbackQueryId, text = '', showAlert = false) {
  return callApi('answerCallbackQuery', { callback_query_id: callbackQueryId, text, show_alert: showAlert });
}

// Egasi yozgan istalgan xabarni (matn, rasm, video, ovozli, fayl...) "kimdan
// kelgani" ko'rsatilmasdan, xuddi bot o'zi yozgandek nusxalab yuboradi.
export async function copyMessage(chatId, fromChatId, messageId, extra = {}) {
  return callApi('copyMessage', { chat_id: chatId, from_chat_id: fromChatId, message_id: messageId, ...tagButtons(extra) });
}

// Server ishga tushganda: webhook manzilini Telegram'ga o'zimiz
// ro'yxatdan o'tkazamiz — qo'lda qilish shart emas. Manzil Render'ning
// avtomatik RENDER_EXTERNAL_URL o'zgaruvchisidan olinadi (kerak bo'lsa
// PUBLIC_URL bilan almashtirish mumkin).
// Fayl (masalan PDF hisobot) yuborish — bu multipart so'rov, shuning uchun
// callApi() (JSON) emas, alohida yoziladi.
export async function sendDocument(chatId, buffer, fileName, caption = '', mime = 'application/pdf') {
  const token = getToken();
  if (!token) throw new Error('Telegram bot sozlanmagan (TELEGRAM_BOT_TOKEN yo\'q)');
  const form = new FormData();
  form.append('chat_id', String(chatId));
  if (caption) form.append('caption', withBranchName(chatId, caption));
  form.append('document', new Blob([buffer], { type: mime }), fileName);

  let response;
  try {
    response = await fetch(`${API}/bot${token}/sendDocument`, { method: 'POST', body: form });
  } catch {
    throw new Error("Telegram bilan bog'lanib bo'lmadi (sendDocument)");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.ok !== true) {
    throw new Error(`Telegram xatosi (sendDocument): ${data && data.description ? data.description : `HTTP ${response.status}`}`);
  }
  return data.result;
}

export async function editMessageReplyMarkup(chatId, messageId, replyMarkup = { inline_keyboard: [] }) {
  return callApi('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, ...tagButtons({ reply_markup: replyMarkup }) });
}

// (2026-12-08) Rasm yuborish — `photo` Telegram file_id (matn) yoki rasm
// baytlari (Buffer). Buffer bo'lsa multipart so'rov ketadi.
export async function sendPhoto(chatId, photo, caption = '', extra = {}) {
  const tr = tilFor(chatId);
  caption = withBranchName(chatId, tr ? tr(caption) : caption);
  extra = tagButtons(sayExtra(tr, extra));
  if (typeof photo === 'string') {
    return callApi('sendPhoto', { chat_id: chatId, photo, caption, ...extra });
  }
  const token = getToken();
  if (!token) throw new Error('Telegram bot sozlanmagan (TELEGRAM_BOT_TOKEN yo\'q)');
  const form = new FormData();
  form.append('chat_id', String(chatId));
  if (caption) form.append('caption', caption);
  for (const [k, v] of Object.entries(extra || {})) {
    form.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  }
  form.append('photo', new Blob([photo.buffer], { type: photo.mime || 'image/png' }), photo.fileName || 'qr.png');
  let response;
  try {
    response = await fetch(`${API}/bot${token}/sendPhoto`, { method: 'POST', body: form });
  } catch {
    throw new Error("Telegram bilan bog'lanib bo'lmadi (sendPhoto)");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.ok !== true) {
    throw new Error(`Telegram xatosi (sendPhoto): ${data && data.description ? data.description : `HTTP ${response.status}`}`);
  }
  return data.result;
}

export const webhookBase = () => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');

export async function setupAllBots() {
  if (allBots().length === 0) console.log("ℹ️  Telegram bot o'chiq (token berilmagan)");
  for (const bot of allBots()) await runWithBot(bot, () => setupBot());
}

// Egasiga qo'shimcha buyruqlar (faqat uning chatida ko'rinadi).
export async function setOwnerCommands(ownerId) {
  const main = currentBot() === MAIN_BRANCH;
  await callApi('setMyCommands', {
    commands: [
      { command: 'start', description: 'Boshlash' },
      { command: 'menyu', description: 'Ega tugmalarini ochish' },
      { command: 'holat', description: "Do'konning hozirgi holati" },
      { command: 'qarzdorlar', description: "Qarzdor mijozlar (batafsil)" },
      { command: 'kam', description: 'Kam qolgan mahsulotlar' },
      { command: 'hisobot', description: "To'liq umumiy hisobot (PDF)" },
      { command: 'yangilik', description: 'Mijozlarga yangilik yuborish' },
      { command: 'xabar', description: 'Bitta mijozga xabar yuborish' },
      { command: 'parol', description: 'Parolni tiklash (ega yoki xodim)' },
      { command: 'id', description: 'Mening Telegram ID raqamim' },
      ...(servedBranchIds().length > 1 ? [{ command: 'filial', description: 'Filialni almashtirish' }] : []),
      ...(main && activeBranches().length > 1 ? [{ command: 'umumiy', description: 'Hamma filial birga' }] : []),
    ],
    scope: { type: 'chat', chat_id: Number(ownerId) },
  });
}

// Joriy botni ulaydi. Xato bo'lsa — matni qaytadi.
export async function setupBot() {
  if (!isConfigured()) return 'Token berilmagan';
  const bot = currentBot();
  const baseUrl = webhookBase();
  if (!baseUrl) {
    console.log("⚠️  Telegram bot: server manzili noma'lum (RENDER_EXTERNAL_URL yoki PUBLIC_URL yo'q) — webhook o'rnatilmadi");
    return "Server manzili noma'lum";
  }

  try {
    await callApi('setWebhook', {
      url: `${baseUrl}/api/telegram/webhook${bot === MAIN_BRANCH ? '' : `/${bot}`}`,
      secret_token: getWebhookSecret(),
      // callback_query — xabar ostidagi tugmalar (Zakaz qilindi, Yuborish va h.k.)
      allowed_updates: ['message', 'callback_query'],
    });

    // Hamma ko'radigan buyruqlar menyusi (mijozlar uchun).
    await callApi('setMyCommands', {
      commands: [
        { command: 'start', description: 'Boshlash' },
        { command: 'qarz', description: 'Qarzim' },
        { command: 'xaridlar', description: 'Xaridlarim' },
        { command: 'aloqa', description: "Do'kon bilan aloqa" },
        { command: 'stop', description: 'Botdan uzilish' },
      ],
    });

    // Guruhlarda mijoz buyruqlari (/qarz, /xaridlar...) ishlamaydi — u
    // yerda faqat zakas guruhini ulash/uzish buyruqlari ko'rinsin.
    try {
      await callApi('setMyCommands', {
        commands: [
          { command: 'guruh', description: 'Shu guruhni zakas guruhi qilish (faqat ega)' },
          { command: 'guruh_uzish', description: 'Zakas guruhini uzish (faqat ega)' },
        ],
        scope: { type: 'all_group_chats' },
      });
    } catch (err) {
      console.log(`⚠️  Telegram: guruh menyusini o'rnatib bo'lmadi: ${err.message}`);
    }

    for (const ownerId of getOwnerIds()) {
      await setOwnerCommands(ownerId).catch((err) => console.log(`⚠️  Telegram: ega menyusini o'rnatib bo'lmadi: ${err.message}`));
    }

    console.log(`✅ Telegram bot ulandi: ${branchName(bot)}`);
    return null;
  } catch (err) {
    console.log(`❌ Telegram botni ulashda xato: ${err.message}`);
    return err.message;
  }
}

// (2026-12-21) Mijozga rasm yoki video (Posway'dan yuklangan fayl) — multipart.
export async function sendMediaFile(chatId, kind, file, caption = '') {
  const method = kind === 'video' ? 'sendVideo' : 'sendPhoto';
  const field = kind === 'video' ? 'video' : 'photo';
  const token = getToken();
  if (!token) throw new Error('Telegram bot sozlanmagan (TELEGRAM_BOT_TOKEN yo\'q)');
  const form = new FormData();
  form.append('chat_id', String(chatId));
  if (caption) form.append('caption', caption.slice(0, 1024));
  form.append(field, new Blob([file.buffer], { type: file.mime || (kind === 'video' ? 'video/mp4' : 'image/jpeg') }), file.fileName || (kind === 'video' ? 'video.mp4' : 'rasm.jpg'));
  let response;
  try {
    response = await fetch(`${API}/bot${token}/${method}`, { method: 'POST', body: form });
  } catch {
    throw new Error(`Telegram bilan bog'lanib bo'lmadi (${method})`);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.ok !== true) {
    throw new Error(`Telegram xatosi (${method}): ${data && data.description ? data.description : `HTTP ${response.status}`}`);
  }
  return data.result;
}
