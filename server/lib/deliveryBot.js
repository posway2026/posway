// ---------------------------------------------------------------------
// (2026-12-08) Dastavka TO'LOVI — Telegram bot orqali.
//
// "Buyurtmangiz yo'lga chiqdi" xabari ostida mijoz to'lov usulini tanlaydi:
//  💵 Naqd   — "to'lov qabul qilinishi bilan xabar beramiz, 1 soatda kelmasa
//              murojaat qiling" + aloqa. Egasiga xabar.
//  💳 Karta  — Sozlamalardagi to'lov QR kodi yuboriladi; mijoz to'lab, chek
//              rasmini yuboradi → rasm FAQAT egasining botiga ✅ Pul tushdi /
//              ❌ Pul kelmadi tugmalari bilan boradi. ✅ — chek Posway'da
//              karta bilan yopiladi (lib/settle.js), mijozga yakuniy hisob.
//  📒 Nasiya — "necha kunda to'laysiz?" (kun tugmalari). Qarz faqat Posway'da
//              «To'lovni belgilash»da qabul qilinganda yoziladi, muddat
//              mijoz tanlovidan oldindan qo'yiladi.
// Tanlovdan 1 soat o'tib ham to'lov belgilanmasa — mijozga ham, egasiga ham
// "to'lov tasdiqlanishi kutilmoqda" xabari (runPaymentWatch).
// Posway'da (har sahifada) ogohlantirish to'lov belgilanguncha turadi.
// ---------------------------------------------------------------------

import { addNotice } from './notices.js';
import { readData, writeData, forEachBranch } from '../db/store.js';
import { sendMessage, sendPhoto, copyMessage, answerCallbackQuery, editMessageReplyMarkup, getOwnerIds, isConfigured } from './telegram.js';
import {
  getBotSettings, money, fmtDateTime, customersForChat, customerMenu, notifyOwners, notifyDelivery, isLinked,
} from './customerBot.js';
import { settleSale } from './settle.js';

export const NASIYA_DAYS = [3, 7, 10, 15, 30];
export const WATCH_AFTER_MS = 60 * 60 * 1000; // 1 soat

const METHOD_TEXT = { naqd: '💵 naqd', karta: '💳 karta', nasiya: '📒 nasiya' };

function addDaysTashkent(days) {
  const d = new Date(Date.now() + 5 * 3600 * 1000);
  d.setUTCDate(d.getUTCDate() + Number(days));
  return d.toISOString().slice(0, 10);
}

function fmtDay(ymd) {
  const [y, m, d] = String(ymd).split('-');
  return `${d}.${m}.${y}`;
}

function contactLines(settings) {
  const out = [];
  if (settings.contact_phone) out.push(`📞 ${settings.contact_phone}`);
  if (settings.contact_telegram) out.push(`✈️ ${settings.contact_telegram}`);
  return out;
}

// ---------- To'lov QR kodi (Sozlamalar) ----------
export function getPaymentQr(data) {
  const qr = data.meta && data.meta.payment_qr;
  return qr && qr.data_url ? qr : null;
}

function qrPhoto(qr) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(qr.data_url || '');
  if (!m) return null;
  const ext = m[1] === 'image/jpeg' ? 'jpg' : m[1].split('/')[1];
  return { buffer: Buffer.from(m[2], 'base64'), mime: m[1], fileName: `tolov-qr.${ext}` };
}

// Bu chat shu chekning egasimi (mijoz o'z chekini tanlayapti)?
function saleForChat(data, saleId, chatId) {
  const sale = (data.sales || []).find((s) => Number(s.id) === Number(saleId));
  if (!sale) return { error: 'Buyurtma topilmadi' };
  const mine = customersForChat(data, chatId).some((c) => Number(c.id) === Number(sale.customer_id));
  if (!mine) return { error: "Bu buyurtma sizga tegishli emas" };
  if (sale.payment_status !== 'pending' || Number(sale.pending_amount || 0) <= 0) {
    return { error: "Bu buyurtmaning to'lovi allaqachon belgilangan ✅", done: true };
  }
  return { sale };
}

function customerName(data, sale) {
  const c = (data.customers || []).find((x) => Number(x.id) === Number(sale.customer_id));
  return c ? `${c.full_name}${c.phone ? ` (${c.phone})` : ''}` : "Noma'lum mijoz";
}

// ---------- Mijoz tugmalari: dp:<id>:<usul>, dpd:<id>:<kun> ----------
export async function handleCustomerPayCallback(cq) {
  const [action, saleId, arg] = String(cq.data || '').split(':');
  const chatId = cq.message && cq.message.chat && cq.message.chat.id;
  const data = readData();
  const settings = getBotSettings(data);
  const found = saleForChat(data, saleId, chatId);
  if (found.error) {
    await answerCallbackQuery(cq.id, found.error, !found.done);
    return;
  }
  const sale = found.sale;
  const amount = Number(sale.pending_amount || 0);
  const now = new Date().toISOString();
  const who = customerName(data, sale);

  if (action === 'dp' && arg === 'nasiya') {
    await answerCallbackQuery(cq.id);
    const row1 = NASIYA_DAYS.slice(0, 3).map((d) => ({ text: `${d} kun`, callback_data: `dpd:${sale.id}:${d}` }));
    const row2 = NASIYA_DAYS.slice(3).map((d) => ({ text: `${d} kun`, callback_data: `dpd:${sale.id}:${d}` }));
    await sendMessage(chatId, `📒 Chek #${sale.id} — ${money(amount)}\n\nNecha kunda to'laysiz?`, {
      reply_markup: { inline_keyboard: [row1, row2] },
    });
    return;
  }

  if (action === 'dpd') {
    const days = Number(arg);
    if (!NASIYA_DAYS.includes(days)) {
      await answerCallbackQuery(cq.id, "Kun noto'g'ri", true);
      return;
    }
    const due = addDaysTashkent(days);
    sale.customer_payment = { method: 'nasiya', days, due_date: due, status: 'requested', at: now, chat_id: chatId };
    writeData(data);
    await answerCallbackQuery(cq.id, `${days} kun tanlandi`);
    await editMessageReplyMarkup(chatId, cq.message.message_id).catch(() => {});
    await sendMessage(
      chatId,
      [
        `📒 Nasiya so'rovingiz do'konga yuborildi: ${money(amount)}, ${days} kunga (muddat: ${fmtDay(due)}).`,
        '',
        "Do'kon tasdiqlashi bilan yakuniy hisob shu yerga keladi. 1 soat ichida xabar kelmasa, murojaat qiling:",
        ...contactLines(settings),
      ].join('\n'),
      customerMenu(chatId)
    );
    await notifyOwners(
      `📒 Chek #${sale.id} — ${who} NASIYA so'radi: ${money(amount)}, ${days} kunga (muddat ${fmtDay(due)}).\n\nPosway → Sotuv → «To'lovni belgilash»da tasdiqlang (muddat oldindan qo'yilgan).`
    );
    return;
  }

  if (action === 'dp' && arg === 'naqd') {
    sale.customer_payment = { method: 'naqd', status: 'chosen', at: now, chat_id: chatId };
    writeData(data);
    await answerCallbackQuery(cq.id, 'Naqd tanlandi');
    await sendMessage(
      chatId,
      [
        `💵 Naqd to'lov tanlandi — Chek #${sale.id}: ${money(amount)}.`,
        '',
        "Pulni kuryerga berasiz. To'lov qabul qilinishi bilan xabar beramiz. Agar 1 soat ichida xabar kelmasa, murojaat qiling:",
        ...contactLines(settings),
      ].join('\n'),
      customerMenu(chatId)
    );
    await notifyOwners(`💵 Chek #${sale.id} — ${who} NAQD to'lashini tanladi: ${money(amount)}.\n\nPul kelganda Posway'da «To'lovni belgilash» qiling.`);
    return;
  }

  if (action === 'dp' && arg === 'karta') {
    sale.customer_payment = { method: 'karta', status: 'awaiting_receipt', at: now, chat_id: chatId };
    const qr = getPaymentQr(data);
    writeData(data);
    await answerCallbackQuery(cq.id, 'Karta tanlandi');
    const caption = [
      `💳 Chek #${sale.id} — to'lov summasi: ${money(amount)}`,
      '',
      "1) Shu QR kodni Click / Payme / Paynet yoki bank ilovasida skanerlang va summani to'lang.",
      "2) To'lagach, CHEK RASMINI (skrinshot) shu yerga yuboring.",
      '',
      "To'lov qabul qilinishi bilan xabar beramiz. 1 soat ichida xabar kelmasa, murojaat qiling:",
      ...contactLines(settings),
    ].join('\n');
    let sentQr = false;
    if (qr) {
      try {
        const msg = await sendPhoto(chatId, qr.tg_file_id || qrPhoto(qr), caption, customerMenu(chatId));
        sentQr = true;
        // Keyingi safar qayta yuklamaslik uchun Telegram file_id saqlanadi.
        const fileId = msg && Array.isArray(msg.photo) && msg.photo.length ? msg.photo[msg.photo.length - 1].file_id : null;
        if (fileId && !qr.tg_file_id) {
          const fresh = readData();
          if (fresh.meta && fresh.meta.payment_qr && fresh.meta.payment_qr.data_url === qr.data_url) {
            fresh.meta.payment_qr.tg_file_id = fileId;
            writeData(fresh);
          }
        }
      } catch (err) {
        console.log(`⚠️ QR yuborilmadi: ${err.message}`);
      }
    }
    if (!sentQr) {
      await sendMessage(chatId, caption.replace("1) Shu QR kodni Click / Payme / Paynet yoki bank ilovasida skanerlang va summani to'lang.", "1) Karta raqami / QR uchun do'konga murojaat qiling (pastdagi aloqa)."), customerMenu(chatId));
    }
    await notifyOwners(`💳 Chek #${sale.id} — ${who} KARTA bilan to'lashini tanladi: ${money(amount)}. Chek rasmini yuborishi kutilmoqda.${qr ? '' : "\n\n⚠️ Posway Sozlamalarida to'lov QR kodi yuklanmagan — mijozga QR bormadi."}`);
    return;
  }

  await answerCallbackQuery(cq.id);
}

// ---------- Mijoz chek rasmini yubordi ----------
// Mijozning karta tanlagan, to'lovi hali belgilanmagan buyurtmasi bo'lsa —
// rasm/fayl egasiga ✅/❌ tugmalari bilan yuboriladi. Ishlov berilsa true.
export async function handleCustomerReceipt(message) {
  if (!message || !(message.photo || message.document)) return false;
  const chatId = message.chat.id;
  const data = readData();
  const ids = new Set(customersForChat(data, chatId).map((c) => Number(c.id)));
  if (ids.size === 0) return false;
  const candidates = (data.sales || [])
    .filter((s) => ids.has(Number(s.customer_id)) && s.payment_status === 'pending' && s.customer_payment
      && s.customer_payment.method === 'karta' && ['awaiting_receipt', 'receipt_sent', 'rejected'].includes(s.customer_payment.status))
    .sort((a, b) => Date.parse(b.customer_payment.at || 0) - Date.parse(a.customer_payment.at || 0));
  if (candidates.length === 0) return false;
  const sale = candidates[0];
  const amount = Number(sale.pending_amount || 0);
  const who = customerName(data, sale);
  const now = new Date().toISOString();

  sale.customer_payment.status = 'receipt_sent';
  sale.customer_payment.receipt_at = now;
  sale.customer_payment.receipts = (sale.customer_payment.receipts || 0) + 1;
  writeData(data);

  const buttons = {
    reply_markup: {
      inline_keyboard: [[
        { text: '✅ Pul tushdi', callback_data: `dpok:${sale.id}` },
        { text: '❌ Pul kelmadi', callback_data: `dpno:${sale.id}` },
      ]],
    },
  };
  addNotice(`🧾 Chek #${sale.id} — ${who} karta to'lov chekini yubordi.\nSumma: ${money(amount)}`);
  let delivered = 0;
  for (const ownerId of getOwnerIds()) {
    try {
      await sendMessage(ownerId, `🧾 Chek #${sale.id} — ${who} karta to'lov chekini yubordi.\nSumma: ${money(amount)}\n\nPul kartaga tushganini tekshirib, rasm ostidagi tugmani bosing 👇`);
      await copyMessage(ownerId, chatId, message.message_id, buttons);
      delivered++;
    } catch (err) {
      console.log(`⚠️ Chek rasmi egaga yuborilmadi: ${err.message}`);
    }
  }
  await sendMessage(
    chatId,
    delivered > 0
      ? `✅ Chek rasmi qabul qilindi (Chek #${sale.id}). Pul tushgani tekshirilgach, yakuniy hisob shu yerga keladi.`
      : "⚠️ Chekni do'konga yetkaza olmadik. Iltimos, do'kon bilan bog'laning.",
    customerMenu(chatId)
  );
  return true;
}

// ---------- Ega tugmalari: dpok:<id>, dpno:<id> ----------
export async function handleOwnerPayCallback(cq) {
  const [action, saleId] = String(cq.data || '').split(':');
  const chatId = cq.message && cq.message.chat && cq.message.chat.id;
  const messageId = cq.message && cq.message.message_id;
  const data = readData();
  const sale = (data.sales || []).find((s) => Number(s.id) === Number(saleId));
  if (!sale) {
    await answerCallbackQuery(cq.id, 'Chek topilmadi', true);
    return;
  }
  if (sale.payment_status !== 'pending') {
    await answerCallbackQuery(cq.id, "Bu chekning to'lovi allaqachon belgilangan ✅", true);
    await editMessageReplyMarkup(chatId, messageId).catch(() => {});
    return;
  }
  const who = customerName(data, sale);
  const settings = getBotSettings(data);

  if (action === 'dpok') {
    const amount = Number(sale.pending_amount || 0);
    const r = settleSale(data, sale, { naqd: 0, karta: amount, byName: 'Telegram bot (egasi)' });
    if (r.error) {
      await answerCallbackQuery(cq.id, r.error, true);
      return;
    }
    writeData(data);
    await answerCallbackQuery(cq.id, 'Karta bilan yopildi');
    await editMessageReplyMarkup(chatId, messageId, { inline_keyboard: [[{ text: `✅ Pul tushdi — ${money(amount)} karta`, callback_data: 'noop' }]] }).catch(() => {});
    await notifyOwners(`✅ Chek #${sale.id} (${who}) — ${money(amount)} karta bilan yopildi. Mijozga yakuniy hisob yuborildi.`);
    await notifyDelivery(sale.id, 'settled');
    return;
  }

  if (action === 'dpno') {
    if (!sale.customer_payment) sale.customer_payment = { method: 'karta', at: new Date().toISOString() };
    sale.customer_payment.status = 'rejected';
    sale.customer_payment.rejected_at = new Date().toISOString();
    writeData(data);
    await answerCallbackQuery(cq.id, "Mijozga xabar berildi");
    await editMessageReplyMarkup(chatId, messageId, { inline_keyboard: [[{ text: '❌ Pul kelmadi — mijozga aytildi', callback_data: 'noop' }]] }).catch(() => {});
    const customer = (data.customers || []).find((c) => Number(c.id) === Number(sale.customer_id));
    if (isLinked(customer)) {
      await sendMessage(
        customer.telegram_chat_id,
        [
          `❌ Chek #${sale.id}: to'lovingiz hali kartaga tushmadi (${money(sale.pending_amount)}).`,
          '',
          "Iltimos, to'lovni tekshiring va to'g'ri chek rasmini qayta yuboring yoki do'kon bilan bog'laning:",
          ...contactLines(settings),
        ].join('\n'),
        customerMenu(customer.telegram_chat_id)
      ).catch(() => {});
    }
    return;
  }
  await answerCallbackQuery(cq.id);
}

// ---------- 1 soatlik nazorat ----------
// Mijoz to'lov usulini tanlaganiga 1 soat bo'lgan, lekin to'lov hali
// belgilanmagan bo'lsa — mijozga ham, egasiga ham bir marta xabar.
export async function runPaymentWatch(nowMs = Date.now()) {
  if (!isConfigured()) return 0;
  const data = readData();
  const settings = getBotSettings(data);
  const due = (data.sales || []).filter((s) => s.payment_status === 'pending' && s.customer_payment
    && !s.customer_payment.watch_sent_at && nowMs - Date.parse(s.customer_payment.at || 0) >= WATCH_AFTER_MS);
  if (due.length === 0) return 0;
  const stamp = new Date(nowMs).toISOString();
  for (const sale of due) sale.customer_payment.watch_sent_at = stamp;
  writeData(data);

  for (const sale of due) {
    const cp = sale.customer_payment;
    const who = customerName(data, sale);
    const customer = (data.customers || []).find((c) => Number(c.id) === Number(sale.customer_id));
    if (isLinked(customer)) {
      await sendMessage(
        customer.telegram_chat_id,
        [`⏳ Chek #${sale.id}: to'lov tasdiqlanishi kutilmoqda (${METHOD_TEXT[cp.method] || cp.method}, ${money(sale.pending_amount)}).`, '', "Tez orada xabar beramiz. Savol bo'lsa:", ...contactLines(settings)].join('\n'),
        customerMenu(customer.telegram_chat_id)
      ).catch(() => {});
    }
    await notifyOwners(
      `⏳ Chek #${sale.id} — ${who}: mijoz ${fmtDateTime(cp.at)} da ${METHOD_TEXT[cp.method] || cp.method} tanlagan, 1 soatdan beri to'lov tasdiqlanmagan (${money(sale.pending_amount)}).\n\nPosway → Sotuv → «To'lovni belgilash».`
    );
  }
  return due.length;
}

let watchTimer = null;
export function startPaymentWatch() {
  if (watchTimer) return;
  watchTimer = setInterval(() => {
    forEachBranch(() => runPaymentWatch()).catch((err) => console.log(`⚠️ To'lov nazorati xatosi: ${err.message}`));
  }, 5 * 60 * 1000);
  if (watchTimer.unref) watchTimer.unref();
}
