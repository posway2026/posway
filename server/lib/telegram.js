// ---------------------------------------------------------------------
// Telegram bot bilan ishlash (Bot API ustidan yupqa qatlam).
//
// SMS (Eskiz) o'rniga Telegram bot tanlandi: bepul, hech qanday yuridik
// shaxs/ruxsat talab qilmaydi va faqat matn emas, balki chek, tugma va
// PDF ham yubora oladi.
//
// MUHIM — bot tokeni FAQAT muhit o'zgaruvchisidan (TELEGRAM_BOT_TOKEN)
// o'qiladi va hech qachon kodga, logga yoki xato xabariga yozilmaydi.
// Token berilmagan bo'lsa, bot funksiyasi shunchaki o'chiq turadi va
// ilovaning qolgan qismiga umuman ta'sir qilmaydi.
//
// Bot qanday qabul qiladi: "webhook" usuli — Telegram har bir yangi
// xabarni serverimizga o'zi yuboradi. Render'ning bepul tarifida server
// uxlab qolsa, kelgan xabar uni uyg'otadi.
// ---------------------------------------------------------------------

import crypto from 'crypto';
import { allBranches, activeBranches, isMultiBranch, branchData, branchName, explicitBranchId, MAIN_BRANCH } from '../db/store.js';

// (test uchun) TELEGRAM_API_BASE orqali almashtirish mumkin — odatiy holatda
// Telegram'ning haqiqiy manzili ishlatiladi.
const API = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';

export function getToken() {
  return process.env.TELEGRAM_BOT_TOKEN || '';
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

// Egasining Telegram ID'lari (vergul bilan ajratilgan): TELEGRAM_OWNER_IDS
export function getOwnerIds() {
  return String(process.env.TELEGRAM_OWNER_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isOwner(telegramUserId) {
  return getOwnerIds().includes(String(telegramUserId));
}

// ---------- (2026-12-21) FILIALLAR: bot bitta, daftar har filialda alohida ----------
// Mijoz (Telegram chat) qaysi filiallarda yozilgan.
export function linkedBranchIds(chatId) {
  return activeBranches().map((b) => b.id).filter((id) => (branchData(id).customers || [])
    .some((c) => !c.is_deleted && c.telegram_chat_id != null && String(c.telegram_chat_id) === String(chatId)));
}

// Egasiga, guruhga va bir nechta filialda yozilgan mijozga boradigan xabar
// boshida filial nomi turadi — raqamlar qaysi filialniki ekani bilinsin.
function withBranchName(chatId, text) {
  const id = explicitBranchId();
  if (id === null || !isMultiBranch() || !text) return text;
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

async function callApi(method, body) {
  const token = getToken();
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
  return callApi('sendMessage', { chat_id: chatId, text: withBranchName(chatId, text), ...tagButtons(extra) });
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
  return callApi('editMessageText', { chat_id: chatId, message_id: messageId, text: withBranchName(chatId, text), ...tagButtons(extra) });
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
  caption = withBranchName(chatId, caption);
  extra = tagButtons(extra);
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

export async function setupBot() {
  if (!isConfigured()) {
    console.log("ℹ️  Telegram bot o'chiq (TELEGRAM_BOT_TOKEN berilmagan)");
    return;
  }

  const baseUrl = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
  if (!baseUrl) {
    console.log("⚠️  Telegram bot: server manzili noma'lum (RENDER_EXTERNAL_URL yoki PUBLIC_URL yo'q) — webhook o'rnatilmadi");
    return;
  }

  try {
    await callApi('setWebhook', {
      url: `${baseUrl}/api/telegram/webhook`,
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

    // Egasiga qo'shimcha buyruqlar (faqat uning chatida ko'rinadi).
    for (const ownerId of getOwnerIds()) {
      try {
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
            ...(isMultiBranch() ? [{ command: 'filial', description: 'Filialni almashtirish' }, { command: 'umumiy', description: 'Hamma filial birga' }] : []),
          ],
          scope: { type: 'chat', chat_id: Number(ownerId) },
        });
      } catch (err) {
        console.log(`⚠️  Telegram: ega menyusini o'rnatib bo'lmadi: ${err.message}`);
      }
    }

    console.log(`✅ Telegram bot ulandi (webhook: ${baseUrl}/api/telegram/webhook)`);
  } catch (err) {
    console.log(`❌ Telegram botni ulashda xato: ${err.message}`);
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
