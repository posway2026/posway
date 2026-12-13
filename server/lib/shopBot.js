// ---------------------------------------------------------------------
// (2026-12-13) BOT-MAGAZIN — mijoz Telegram bot orqali buyurtma beradi.
//
// Oqim:
//  1) Mijoz «🛍 Buyurtma berish» → kerakli mahsulotlar ro'yxatini yozadi
//     (har biri yangi qatorda yoki vergul bilan, "2 ta svecha" — miqdor).
//  2) Bot har bir qator uchun DO'KONDA BOR mahsulotlardan mos/yaqinlarini
//     topadi (egasining qidiruvi bilan bir xil — xato yozilsa ham), mijoz
//     tugmani bosib tanlaydi. Narx ko'rsatilmaydi.
//  3) «💰 Narxlatish» — kamida N ta mahsulot (sozlamada o'zgaradi). So'rov
//     egasining botiga boradi: har bir narx, tan narx, jami.
//  4) Ega: «✅ Shu narxda» / −3% / −5% / −10% / «✍️ Summani yozaman» /
//     «❌ Rad etish». Mijoz FAQAT BITTA umumiy summani ko'radi (chegirma
//     bo'lsa: chegirmasiz va chegirma bilan).
//  5) Mijoz «Buyurtma berasizmi?» — Yo'q → sababini so'raydi; Ha →
//     🚚 Dastavka (manzil) yoki 🏪 Olib ketaman. Egasiga xabar boradi.
//  6) Buyurtma Posway'da «🛍 Bot buyurtmalari» bo'limida ko'rinadi, u yerdan
//     «Kassaga yuklash» — savatga tushadi, sotilganda buyurtma «sotildi».
//
// Mol BRON QILINMAYDI — qoldiq faqat kassada sotilganda o'zgaradi.
// Bot xabari yetib bormasa ham Posway'dagi yozuv buzilmaydi.
// ---------------------------------------------------------------------

import { readData, writeData, nextId } from '../db/store.js';
import { sendMessage, editMessageText, editMessageReplyMarkup, answerCallbackQuery, isOwner } from './telegram.js';
import {
  getBotSettings, customersForChat, customerMenu, askPhoneKeyboard, notifyOwners, money, fmtDateTime,
} from './customerBot.js';
import { searchProducts } from './productSearch.js';
import { getStock, saleLocationId, roundQty } from './locations.js';

export const MENU_ORDER = '🛍 Buyurtma berish';

const MAX_LINES = 30;
const MAX_OPTIONS = 6;
const STATE_TTL_MS = 24 * 3600 * 1000;

// ---------- Sozlamalar ----------
export const DEFAULT_SHOP_SETTINGS = { enabled: true, min_items: 5 };

export function getShopSettings(data) {
  const s = { ...DEFAULT_SHOP_SETTINGS, ...((data.meta && data.meta.shop_bot) || {}) };
  s.min_items = Math.max(1, Math.min(100, Math.round(Number(s.min_items) || DEFAULT_SHOP_SETTINGS.min_items)));
  s.enabled = s.enabled !== false;
  return s;
}

export function saveShopSettings(data, patch) {
  const next = getShopSettings(data);
  if (patch.enabled !== undefined) next.enabled = !!patch.enabled;
  if (patch.min_items !== undefined) next.min_items = Math.max(1, Math.min(100, Math.round(Number(patch.min_items) || 1)));
  if (!data.meta) data.meta = {};
  data.meta.shop_bot = next;
  return next;
}

// ---------- Yordamchilar ----------
function orders(data) {
  if (!Array.isArray(data.bot_orders)) data.bot_orders = [];
  return data.bot_orders;
}

export function findOrder(data, id) {
  return orders(data).find((o) => Number(o.id) === Number(id)) || null;
}

function shopQty(data, p) {
  return getStock(p, saleLocationId(data));
}

function getState(data, chatId) {
  const st = data.meta?.shop_bot_state?.[String(chatId)];
  if (!st) return null;
  if (Date.now() - Date.parse(st.at || 0) > STATE_TTL_MS) return null;
  return st;
}

function setState(data, chatId, state) {
  if (!data.meta) data.meta = {};
  if (!data.meta.shop_bot_state) data.meta.shop_bot_state = {};
  if (state) data.meta.shop_bot_state[String(chatId)] = { ...state, at: new Date().toISOString() };
  else delete data.meta.shop_bot_state[String(chatId)];
}

export function hasCustomerState(data, chatId) {
  return !!getState(data, chatId);
}

export function clearCustomerState(data, chatId) {
  if (getState(data, chatId)) {
    setState(data, chatId, null);
    return true;
  }
  return false;
}

function q(n) {
  return String(roundQty(Number(n) || 0));
}

function cut(s, n) {
  const t = String(s || '');
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

// "2 ta svecha", "svecha 2 ta", "svecha x2", "3 svecha" → { name, qty }
export function parseLine(raw) {
  let t = String(raw || '').replace(/^[\s•\-*–—\d]+[.)]\s+/, '').trim(); // "1) ..." / "2. ..." raqamlash
  let qty = 1;
  const pats = [
    /^(\d{1,2})\s*(?:ta|dona|x|шт|та)\b\.?\s*(.+)$/i,
    /^(.+?)\s*[-–—,]?\s*(\d{1,2})\s*(?:ta|dona|шт|та)\.?$/i,
    /^(.+?)\s*[x×*]\s*(\d{1,2})$/i,
    /^[x×*]?\s*(\d{1,2})\s+(.+)$/i,
  ];
  for (const [i, re] of pats.entries()) {
    const m = t.match(re);
    if (!m) continue;
    const num = i === 0 || i === 3 ? m[1] : m[2];
    const name = i === 0 || i === 3 ? m[2] : m[1];
    if (Number(num) >= 1 && Number(num) <= 99 && String(name).trim().length >= 2) {
      qty = Number(num);
      t = String(name).trim();
    }
    break;
  }
  return { name: t, qty };
}

export function splitList(text) {
  return String(text || '')
    .split(/\r?\n|[,;]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, MAX_LINES);
}

function pickedCount(order) {
  const ids = new Set();
  for (const l of order.lines || []) for (const id of l.picked || []) ids.add(Number(id));
  return ids.size;
}

function productLabel(p) {
  const extra = [p.brand, p.part_type].filter(Boolean).join(' · ');
  return cut(`${p.name}${extra ? ` · ${extra}` : ''}`, 52);
}

function lineKeyboard(data, order, idx) {
  const line = order.lines[idx];
  const rows = [];
  for (const pid of line.options) {
    const p = data.products.find((x) => Number(x.id) === Number(pid));
    if (!p) continue;
    const on = (line.picked || []).map(Number).includes(Number(pid));
    rows.push([{ text: `${on ? '✅' : '⬜'} ${productLabel(p)}`, callback_data: `bm:p:${order.id}:${idx}:${pid}` }]);
  }
  return { reply_markup: { inline_keyboard: rows } };
}

function summaryText(data, order) {
  const s = getShopSettings(data);
  const n = pickedCount(order);
  const lines = [`🛍 Buyurtma #${order.id}`, '', `Tanlangan: ${n} ta mahsulot.`];
  if (n < s.min_items) lines.push(`Narxlatish uchun kamida ${s.min_items} ta mahsulot tanlang.`);
  lines.push('', "Yuqoridagi ro'yxatlardan keraklilarini bosib belgilang (✅), so'ng «💰 Narxlatish» ni bosing. Yana mahsulot qo'shish — «➕ Yana yozish».");
  return lines.join('\n');
}

function summaryKeyboard(data, order) {
  const n = pickedCount(order);
  return {
    reply_markup: {
      inline_keyboard: [
        [{ text: `💰 Narxlatish (${n} ta)`, callback_data: `bm:price:${order.id}` }],
        [{ text: '➕ Yana yozish', callback_data: `bm:more:${order.id}` }, { text: '🗑 Bekor qilish', callback_data: `bm:cancel:${order.id}` }],
      ],
    },
  };
}

function customerLine(c) {
  return `${c?.full_name || 'Mijoz'}${c?.phone ? ` (${c.phone})` : ''}`;
}

function contactLine(data) {
  const st = getBotSettings(data);
  const parts = [st.contact_phone, st.contact_telegram].filter(Boolean);
  return parts.length ? `Aloqa: ${parts.join(' / ')}` : '';
}

const STATUS_LABEL = {
  draft: 'tanlanmoqda',
  pricing: 'narx kutilmoqda',
  offered: 'narx yuborildi',
  confirmed: 'tasdiqlandi',
  declined: 'mijoz voz kechdi',
  rejected: 'rad etildi',
  cancelled: 'bekor qilindi',
  sold: 'sotildi',
};
export { STATUS_LABEL };

// ---------- 1) Boshlash ----------
export async function startOrder(chatId) {
  const data = readData();
  const s = getShopSettings(data);
  const linked = customersForChat(data, chatId);
  if (linked.length === 0) {
    await sendMessage(chatId, "Buyurtma berish uchun avval raqamingizni yuboring 👇", askPhoneKeyboard());
    return;
  }
  if (!s.enabled) {
    await sendMessage(chatId, `Bot orqali buyurtma hozircha ishlamayapti. ${contactLine(data)}`, customerMenu());
    return;
  }
  // Chala qolgan (tanlanayotgan) buyurtma bo'lsa — o'shani davom ettiramiz.
  let order = orders(data).find((o) => String(o.chat_id) === String(chatId) && o.status === 'draft');
  if (!order) {
    order = {
      id: nextId(data, 'bot_orders'),
      customer_id: Number(linked[0].id),
      chat_id: Number(chatId),
      status: 'draft',
      lines: [],
      created_at: new Date().toISOString(),
    };
    orders(data).push(order);
  }
  setState(data, chatId, { step: 'await_list', order_id: order.id });
  writeData(data);
  await sendMessage(
    chatId,
    `🛍 Kerakli mahsulotlar ro'yxatini yozing — har birini yangi qatorga (yoki vergul bilan).\n\nMasalan:\nbalon\n2 ta svecha nexia\nfara damas\n\nMen do'konda borlarini topib beraman, siz tanlaysiz. Narxlatish uchun kamida ${s.min_items} ta mahsulot kerak.`,
    { reply_markup: { keyboard: [[{ text: '❌ Buyurtmani bekor qilish' }]], resize_keyboard: true, is_persistent: true, input_field_placeholder: "Mahsulotlar ro'yxati" } }
  );
}

export const CANCEL_TEXT = '❌ Buyurtmani bekor qilish';

// ---------- 2) Ro'yxat keldi ----------
async function handleList(data, chatId, order, text) {
  const items = splitList(text);
  if (items.length === 0) {
    await sendMessage(chatId, "Ro'yxatni tushunmadim. Har bir mahsulot nomini yangi qatorga yozing (masalan: balon).");
    return;
  }
  const room = MAX_LINES - order.lines.length;
  if (room <= 0) {
    await sendMessage(chatId, `Bitta buyurtmada ${MAX_LINES} qatordan ko'p bo'lmaydi. Endi «💰 Narxlatish» ni bosing.`);
    return;
  }
  const loc = saleLocationId(data);
  const newIdx = [];
  for (const raw of items.slice(0, room)) {
    const { name, qty } = parseLine(raw);
    const { results } = searchProducts(data, name, 40);
    const options = results
      .map((r) => r.p)
      .filter((p) => getStock(p, loc) > 0)
      .slice(0, MAX_OPTIONS)
      .map((p) => Number(p.id));
    order.lines.push({ query: name, qty, options, picked: options.length === 1 ? [options[0]] : [] });
    newIdx.push(order.lines.length - 1);
  }
  order.updated_at = new Date().toISOString();
  setState(data, chatId, { step: 'picking', order_id: order.id });
  writeData(data);

  for (const idx of newIdx) {
    const line = order.lines[idx];
    const head = `🔎 «${line.query}»${line.qty > 1 ? ` — ${line.qty} ta` : ''}`;
    if (line.options.length === 0) {
      await sendMessage(chatId, `${head}\nDo'konda topilmadi 😔 (boshqacha yozib ko'ring).`);
    } else {
      const hint = line.options.length === 1 ? 'Topildi va belgilandi. Kerak bo\'lmasa — bosib olib tashlang.' : 'Keraklisini bosib belgilang:';
      await sendMessage(chatId, `${head}\n${hint}`, lineKeyboard(data, order, idx));
    }
  }
  const sent = await sendMessage(chatId, summaryText(data, order), summaryKeyboard(data, order));
  const fresh = readData();
  const o = findOrder(fresh, order.id);
  if (o && sent && sent.message_id) {
    o.summary_msg_id = sent.message_id;
    writeData(fresh);
  }
}

// ---------- Narxlash (egaga) ----------
function computeItems(data, order) {
  const byId = new Map();
  for (const l of order.lines || []) {
    for (const pid of l.picked || []) {
      const key = Number(pid);
      byId.set(key, (byId.get(key) || 0) + (Number(l.qty) || 1));
    }
  }
  const items = [];
  const notes = [];
  for (const [pid, wanted] of byId) {
    const p = data.products.find((x) => Number(x.id) === pid && !x.is_deleted);
    if (!p) continue;
    const have = shopQty(data, p);
    if (have <= 0) {
      notes.push(`«${p.name}» do'konda qolmadi — chiqarildi`);
      continue;
    }
    const qty = Math.min(wanted, have);
    if (qty < wanted) notes.push(`«${p.name}»: ${wanted} ta so'ralgan, do'konda ${q(have)} — ${q(qty)} ta olindi`);
    const price = Number(p.sale_price) || 0;
    const cost = Number(p.costPrice ?? p.purchase_price ?? 0) || 0;
    items.push({ product_id: pid, product_name: p.name, unit: p.unit || 'dona', qty, unit_price: price, unit_cost: cost });
  }
  const subtotal = items.reduce((s, it) => s + it.qty * it.unit_price, 0);
  return { items, subtotal: Math.round(subtotal), notes };
}

function ownerPricingText(data, order) {
  const c = data.customers.find((x) => Number(x.id) === Number(order.customer_id));
  const lines = [`🛍 Narx so'rovi — buyurtma #${order.id}`, `👤 ${customerLine(c)}`, `🕒 ${fmtDateTime(order.requested_at || new Date().toISOString())}`, ''];
  let cost = 0;
  order.items.forEach((it, i) => {
    cost += it.qty * it.unit_cost;
    lines.push(`${i + 1}. ${it.product_name} — ${q(it.qty)} ${it.unit} × ${money(it.unit_price)} = ${money(it.qty * it.unit_price)}`);
  });
  lines.push('', `Jami (narx bo'yicha): ${money(order.subtotal)}`);
  if (cost > 0) lines.push(`Tan narx: ${money(cost)} • foyda: ${money(order.subtotal - cost)}`);
  if (order.notes && order.notes.length) lines.push('', ...order.notes.map((n) => `ℹ️ ${n}`));
  lines.push('', "Mijoz faqat BITTA umumiy summani ko'radi. Qaysi narxda yuboramiz?");
  return lines.join('\n');
}

function ownerPricingKeyboard(id) {
  return {
    reply_markup: {
      inline_keyboard: [
        [{ text: '✅ Shu narxda yuborish', callback_data: `bm:ok:${id}` }],
        [{ text: '−3%', callback_data: `bm:d:${id}:3` }, { text: '−5%', callback_data: `bm:d:${id}:5` }, { text: '−10%', callback_data: `bm:d:${id}:10` }],
        [{ text: '✍️ Summani o\'zim yozaman', callback_data: `bm:dc:${id}` }],
        [{ text: '❌ Rad etish', callback_data: `bm:rej:${id}` }],
      ],
    },
  };
}

async function requestPrice(cq, data, order) {
  const s = getShopSettings(data);
  const n = pickedCount(order);
  if (n < s.min_items) {
    await answerCallbackQuery(cq.id, `Kamida ${s.min_items} ta mahsulot tanlang (hozir ${n} ta).`, true);
    return;
  }
  const { items, subtotal, notes } = computeItems(data, order);
  if (items.length < s.min_items) {
    await answerCallbackQuery(cq.id, `Tanlanganlardan ${items.length} tasi do'konda bor — kamida ${s.min_items} ta kerak.`, true);
    return;
  }
  order.items = items;
  order.subtotal = subtotal;
  order.notes = notes;
  order.status = 'pricing';
  order.requested_at = new Date().toISOString();
  setState(data, order.chat_id, null);
  writeData(data);
  await answerCallbackQuery(cq.id, "Narx so'raldi");
  await editMessageText(cq.message.chat.id, cq.message.message_id, `🛍 Buyurtma #${order.id} — ${items.length} ta mahsulot.\n\n⏳ Narx so'raldi. Tez orada shu yerga umumiy summa keladi.`).catch(() => {});
  await sendMessage(order.chat_id, 'Narx kelishini kuting 🙂', customerMenu());
  await notifyOwners(ownerPricingText(data, order), ownerPricingKeyboard(order.id));
}

// ---------- Mijozga taklif ----------
function offerText(data, order) {
  const st = getBotSettings(data);
  const lines = [`💰 ${st.shop_name} — buyurtma #${order.id} narxi`, '', `${order.items.length} ta mahsulot:`];
  for (const it of order.items) lines.push(`  • ${it.product_name}${it.qty !== 1 ? ` — ${q(it.qty)} ${it.unit}` : ''}`);
  lines.push('');
  if (Number(order.discount) > 0) {
    lines.push(`Chegirmasiz: ${money(order.subtotal)}`, `✅ Chegirma bilan: ${money(order.final_total)}`);
  } else {
    lines.push(`Jami: ${money(order.final_total)}`);
  }
  lines.push('', 'Buyurtma berasizmi?');
  return lines.join('\n');
}

export async function sendOffer(orderId, finalTotal, byName) {
  const data = readData();
  const order = findOrder(data, orderId);
  if (!order || order.status !== 'pricing') return { ok: false, message: "Bu so'rov eskirgan yoki allaqachon javob berilgan" };
  const total = Math.round(Number(finalTotal));
  if (!(total > 0) || total > order.subtotal) return { ok: false, message: `Summa 1 dan ${money(order.subtotal)} gacha bo'lishi kerak` };
  order.final_total = total;
  order.discount = order.subtotal - total;
  order.status = 'offered';
  order.priced_at = new Date().toISOString();
  order.priced_by = byName || 'Ega';
  writeData(data);
  try {
    await sendMessage(order.chat_id, offerText(data, order), {
      reply_markup: {
        inline_keyboard: [[{ text: '✅ Ha, buyurtma beraman', callback_data: `bm:yes:${order.id}` }], [{ text: "❌ Yo'q", callback_data: `bm:no:${order.id}` }]],
      },
    });
  } catch (err) {
    return { ok: true, message: `Narx belgilandi, lekin mijozga yetmadi: ${err.message}` };
  }
  return { ok: true, message: `Mijozga yuborildi: ${money(total)}${order.discount > 0 ? ` (chegirma ${money(order.discount)})` : ''}` };
}

function roundTo1000(n) {
  return Math.max(1000, Math.round(n / 1000) * 1000);
}

// ---------- Ega: matn bilan summa ----------
export async function ownerTypedTotal(chatId, orderId, text, byName) {
  const digits = String(text || '').replace(/[^\d]/g, '');
  if (!digits) {
    await sendMessage(chatId, "Faqat summani raqam bilan yozing, masalan: 950000");
    return false;
  }
  const r = await sendOffer(orderId, Number(digits), byName);
  await sendMessage(chatId, (r.ok ? '✅ ' : '❌ ') + r.message);
  return r.ok;
}

// ---------- (2026-12-13) Narxni Posway'dan tasdiqlash / rad etish ----------
// Telegram botdagi tugmalar bilan bir xil natija. Qaysi biri birinchi
// bosilsa — o'sha ishlaydi, ikkinchisi "allaqachon javob berilgan" deydi.
// Egasining botiga «Posway'dan kim, qancha» xabari boradi (ikki marta
// narx berib yubormaslik uchun).
export async function offerFromPosway(orderId, finalTotal, byName) {
  const r = await sendOffer(orderId, finalTotal, `${byName || 'Xodim'} (Posway)`);
  if (r.ok) {
    const data = readData();
    const order = findOrder(data, orderId);
    notifyOwners(`ℹ️ Buyurtma #${orderId}: narx Posway'dan yuborildi (${byName || 'xodim'}) — ${money(order?.final_total)}${Number(order?.discount) > 0 ? ` (chegirma ${money(order.discount)})` : ''}. Botdagi tugmalarni bosish shart emas.`).catch(() => {});
  }
  return r;
}

export async function rejectFromPosway(orderId, byName) {
  const data = readData();
  const order = findOrder(data, orderId);
  if (!order) return { ok: false, message: 'Buyurtma topilmadi' };
  if (order.status !== 'pricing') return { ok: false, message: `Bu so'rovga allaqachon javob berilgan (${STATUS_LABEL[order.status] || order.status})` };
  order.status = 'rejected';
  order.rejected_at = new Date().toISOString();
  order.rejected_by = byName || '';
  writeData(data);
  const cl = contactLine(data);
  sendMessage(order.chat_id, `😔 Afsuski, buyurtma #${order.id} ni hozir bajara olmaymiz.${cl ? `\n\n${cl}` : ''}`, customerMenu()).catch(() => {});
  notifyOwners(`ℹ️ Buyurtma #${orderId} Posway'dan rad etildi (${byName || 'xodim'}).`).catch(() => {});
  return { ok: true, message: 'Rad etildi' };
}

// ---------- Posway'dan bekor qilish ----------
export async function cancelFromPosway(orderId, reason, byName) {
  const data = readData();
  const order = findOrder(data, orderId);
  if (!order) return { error: 'Buyurtma topilmadi' };
  if (['sold', 'cancelled', 'declined', 'rejected'].includes(order.status)) return { error: 'Bu buyurtma allaqachon yopilgan' };
  order.status = 'cancelled';
  order.cancel_reason = String(reason || '').slice(0, 500);
  order.cancelled_at = new Date().toISOString();
  order.cancelled_by = byName || '';
  setState(data, order.chat_id, null);
  writeData(data);
  const lines = [`❌ Buyurtma #${order.id} bekor qilindi.`];
  if (order.cancel_reason) lines.push(`Sabab: ${order.cancel_reason}`);
  const cl = contactLine(data);
  if (cl) lines.push('', cl);
  sendMessage(order.chat_id, lines.join('\n'), customerMenu()).catch(() => {});
  return { ok: true };
}

// Kassada sotildi — buyurtma yopiladi (sales.js chaqiradi, writeData'dan oldin).
export function markSold(data, orderId, saleId) {
  const order = findOrder(data, orderId);
  if (!order || order.status !== 'confirmed') return null;
  order.status = 'sold';
  order.sale_id = saleId;
  order.sold_at = new Date().toISOString();
  return order;
}

// ---------- Tasdiqlangan buyurtma — egaga ----------
async function notifyConfirmed(data, order) {
  const c = data.customers.find((x) => Number(x.id) === Number(order.customer_id));
  const lines = [`✅ YANGI BUYURTMA #${order.id}`, `👤 ${customerLine(c)}`, ''];
  order.items.forEach((it, i) => lines.push(`${i + 1}. ${it.product_name} — ${q(it.qty)} ${it.unit}`));
  lines.push('', `Summa: ${money(order.final_total)}${order.discount > 0 ? ` (chegirma ${money(order.discount)})` : ''}`);
  lines.push(order.delivery_type === 'dastavka' ? `🚚 Dastavka: ${order.address || '—'}` : '🏪 O\'zi olib ketadi');
  lines.push('', "Posway → «🛍 Bot buyurtmalari» → «Kassaga yuklash».");
  await notifyOwners(lines.join('\n'));
}

async function confirmOrder(data, order, chatId) {
  order.status = 'confirmed';
  order.confirmed_at = new Date().toISOString();
  setState(data, chatId, null);
  writeData(data);
  const msg = order.delivery_type === 'dastavka'
    ? `✅ Buyurtma #${order.id} qabul qilindi!\n\n🚚 Manzil: ${order.address}\nYo'lga chiqqanda shu yerga xabar keladi va to'lov usulini tanlaysiz.`
    : `✅ Buyurtma #${order.id} qabul qilindi!\n\n🏪 Tayyorlab qo'yamiz — do'konga kelib olib ketishingiz mumkin.`;
  const cl = contactLine(data);
  await sendMessage(chatId, msg + (cl ? `\n\n${cl}` : ''), customerMenu());
  await notifyConfirmed(data, order);
}

// ---------- Mijoz matni (holatga qarab) ----------
// true qaytarsa — xabar shu yerda ishlandi.
export async function handleCustomerMessage(message) {
  const chatId = message.chat.id;
  const text = typeof message.text === 'string' ? message.text.trim() : '';
  const data = readData();
  const st = getState(data, chatId);
  if (!st) return false;
  const order = findOrder(data, st.order_id);
  if (!order) {
    setState(data, chatId, null);
    writeData(data);
    return false;
  }

  if (text === CANCEL_TEXT) {
    if (order.status === 'draft' || order.status === 'offered') {
      order.status = 'cancelled';
      order.cancelled_at = new Date().toISOString();
      order.cancelled_by = 'mijoz';
    }
    setState(data, chatId, null);
    writeData(data);
    await sendMessage(chatId, 'Buyurtma bekor qilindi.', customerMenu());
    return true;
  }

  if ((st.step === 'await_list' || st.step === 'picking') && order.status === 'draft') {
    if (!text) {
      await sendMessage(chatId, "Mahsulotlar nomini matn bilan yozing.");
      return true;
    }
    await handleList(data, chatId, order, text);
    return true;
  }

  if (st.step === 'await_reason' && order.status === 'declined' && !order.decline_reason) {
    const reason = text || (message.voice ? '(ovozli xabar)' : '');
    if (!reason) {
      await sendMessage(chatId, "Sababini matn bilan yozing yoki «⏭ Yozmasdan o'tkazib yuborish» ni bosing.");
      return true;
    }
    await finishDecline(data, order, chatId, `Boshqa: ${reason}`);
    return true;
  }

  if (st.step === 'await_address' && order.status === 'offered') {
    let address = text;
    if (message.location) {
      const { latitude, longitude } = message.location;
      address = `📍 https://maps.google.com/?q=${latitude},${longitude}`;
      order.location = { lat: latitude, lon: longitude };
    }
    if (!address || address.length < 3) {
      await sendMessage(chatId, 'Manzilni yozing yoki «📍 Lokatsiyani yuborish» tugmasini bosing.');
      return true;
    }
    order.address = address.slice(0, 500);
    order.delivery_type = 'dastavka';
    await confirmOrder(data, order, chatId);
    return true;
  }

  return false;
}

// ---------- Tugmalar ----------
export async function handleCallback(cq) {
  const parts = String(cq.data || '').split(':');
  const action = parts[1];
  const id = Number(parts[2]);
  const from = cq.from || {};
  const chatId = cq.message?.chat?.id;
  const msgId = cq.message?.message_id;
  const data = readData();
  const order = findOrder(data, id);
  if (!order) {
    await answerCallbackQuery(cq.id, 'Buyurtma topilmadi', true);
    return;
  }

  // --- Ega tugmalari ---
  if (['ok', 'd', 'dc', 'rej'].includes(action)) {
    if (!isOwner(from.id)) {
      await answerCallbackQuery(cq.id, "Bu tugma faqat do'kon egasi uchun.", true);
      return;
    }
    const byName = [from.first_name, from.last_name].filter(Boolean).join(' ') || 'Ega';
    if (order.status !== 'pricing') {
      await answerCallbackQuery(cq.id, `Bu so'rovga allaqachon javob berilgan (${STATUS_LABEL[order.status] || order.status}).`, true);
      return;
    }
    if (action === 'rej') {
      order.status = 'rejected';
      order.rejected_at = new Date().toISOString();
      writeData(data);
      await answerCallbackQuery(cq.id, 'Rad etildi');
      await editMessageReplyMarkup(chatId, msgId).catch(() => {});
      await sendMessage(chatId, `❌ Buyurtma #${order.id} rad etildi.`);
      const cl = contactLine(data);
      sendMessage(order.chat_id, `😔 Afsuski, buyurtma #${order.id} ni hozir bajara olmaymiz.${cl ? `\n\n${cl}` : ''}`, customerMenu()).catch(() => {});
      return;
    }
    if (action === 'dc') {
      // Ega summani matn bilan yozadi — holat routes/telegram.js'da (owner_bot_state).
      if (!data.meta) data.meta = {};
      if (!data.meta.owner_bot_state) data.meta.owner_bot_state = {};
      data.meta.owner_bot_state[String(chatId)] = { step: 'await_order_total', order_id: order.id, at: new Date().toISOString() };
      writeData(data);
      await answerCallbackQuery(cq.id);
      await sendMessage(chatId, `✍️ Buyurtma #${order.id}: mijozga yuboriladigan YAKUNIY summani yozing (narx bo'yicha ${money(order.subtotal)}).\nMasalan: ${roundTo1000(order.subtotal * 0.95)}`);
      return;
    }
    const pct = action === 'd' ? Number(parts[3]) || 0 : 0;
    const total = pct > 0 ? Math.min(order.subtotal, roundTo1000(order.subtotal * (1 - pct / 100))) : order.subtotal;
    const r = await sendOffer(order.id, total, byName);
    await answerCallbackQuery(cq.id, r.message, !r.ok);
    if (r.ok) {
      await editMessageReplyMarkup(chatId, msgId).catch(() => {});
      await sendMessage(chatId, `✅ #${order.id}: ${r.message}`);
    }
    return;
  }

  // --- Mijoz tugmalari: faqat o'z buyurtmasi ---
  if (String(order.chat_id) !== String(chatId)) {
    await answerCallbackQuery(cq.id, 'Bu tugma sizga tegishli emas.', true);
    return;
  }

  if (action === 'p') {
    if (order.status !== 'draft') {
      await answerCallbackQuery(cq.id, "Narx so'ralgan — endi o'zgartirib bo'lmaydi.", true);
      return;
    }
    const idx = Number(parts[3]);
    const pid = Number(parts[4]);
    const line = order.lines[idx];
    if (!line || !line.options.map(Number).includes(pid)) {
      await answerCallbackQuery(cq.id);
      return;
    }
    const picked = (line.picked || []).map(Number);
    line.picked = picked.includes(pid) ? picked.filter((x) => x !== pid) : [...picked, pid];
    order.updated_at = new Date().toISOString();
    writeData(data);
    await answerCallbackQuery(cq.id, line.picked.includes(pid) ? 'Belgilandi ✅' : 'Olib tashlandi');
    await editMessageReplyMarkup(chatId, msgId, lineKeyboard(data, order, idx).reply_markup).catch(() => {});
    if (order.summary_msg_id) {
      await editMessageText(chatId, order.summary_msg_id, summaryText(data, order), summaryKeyboard(data, order)).catch(() => {});
    }
    return;
  }

  if (action === 'price') {
    if (order.status !== 'draft') {
      await answerCallbackQuery(cq.id, "Narx allaqachon so'ralgan.", true);
      return;
    }
    await requestPrice(cq, data, order);
    return;
  }

  if (action === 'more') {
    if (order.status !== 'draft') {
      await answerCallbackQuery(cq.id, "Narx so'ralgan — yangi buyurtma oching.", true);
      return;
    }
    setState(data, chatId, { step: 'await_list', order_id: order.id });
    writeData(data);
    await answerCallbackQuery(cq.id);
    await sendMessage(chatId, "Yana qaysi mahsulotlar kerak? Yozing (har biri yangi qatorga).");
    return;
  }

  if (action === 'cancel') {
    if (order.status !== 'draft') {
      await answerCallbackQuery(cq.id, 'Bu buyurtma endi tanlov bosqichida emas.', true);
      return;
    }
    order.status = 'cancelled';
    order.cancelled_at = new Date().toISOString();
    order.cancelled_by = 'mijoz';
    setState(data, chatId, null);
    writeData(data);
    await answerCallbackQuery(cq.id, 'Bekor qilindi');
    await editMessageText(chatId, msgId, `🗑 Buyurtma #${order.id} bekor qilindi.`).catch(() => {});
    await sendMessage(chatId, 'Menyu 👇', customerMenu());
    return;
  }

  if (action === 'yes' || action === 'no') {
    if (order.status !== 'offered') {
      await answerCallbackQuery(cq.id, `Bu taklif endi amal qilmaydi (${STATUS_LABEL[order.status] || order.status}).`, true);
      return;
    }
    await editMessageReplyMarkup(chatId, msgId).catch(() => {});
    if (action === 'no') {
      order.status = 'declined';
      order.declined_at = new Date().toISOString();
      setState(data, chatId, null);
      writeData(data);
      await answerCallbackQuery(cq.id);
      await sendMessage(chatId, 'Tushunarli. Nima sababdan voz kechdingiz?', {
        reply_markup: {
          inline_keyboard: [
            [{ text: "💬 Narxini bilish uchun so'radim", callback_data: `bm:r:${order.id}:narx` }],
            [{ text: '💸 Qimmatlik qildi', callback_data: `bm:r:${order.id}:qimmat` }],
            [{ text: '✍️ Boshqa sabab', callback_data: `bm:r:${order.id}:boshqa` }],
          ],
        },
      });
      return;
    }
    await answerCallbackQuery(cq.id);
    await sendMessage(chatId, 'Qanday olasiz?', {
      reply_markup: {
        inline_keyboard: [[{ text: '🚚 Dastavka', callback_data: `bm:dv:${order.id}` }, { text: "🏪 O'zim olib ketaman", callback_data: `bm:pk:${order.id}` }]],
      },
    });
    return;
  }

  if (action === 'dv' || action === 'pk') {
    if (order.status !== 'offered') {
      await answerCallbackQuery(cq.id, 'Bu buyurtma allaqachon tasdiqlangan.', true);
      return;
    }
    await editMessageReplyMarkup(chatId, msgId).catch(() => {});
    await answerCallbackQuery(cq.id);
    if (action === 'pk') {
      order.delivery_type = 'olib_ketish';
      await confirmOrder(data, order, chatId);
      return;
    }
    setState(data, chatId, { step: 'await_address', order_id: order.id });
    writeData(data);
    await sendMessage(chatId, "🚚 Manzilingizni yozing (mahalla, ko'cha, uy) yoki pastdagi tugma bilan lokatsiya yuboring.", {
      reply_markup: {
        keyboard: [[{ text: '📍 Lokatsiyani yuborish', request_location: true }], [{ text: CANCEL_TEXT }]],
        resize_keyboard: true,
        one_time_keyboard: true,
      },
    });
    return;
  }

  // (2026-12-13) «Yo'q» sababi: tugmalardan tanlanadi; «Boshqa» — izoh
  // yozish ixtiyoriy («O'tkazib yuborish» bilan yozmasa ham bo'ladi).
  if (action === 'r') {
    const kind = parts[3];
    if (order.status !== 'declined' || order.decline_reason) {
      await answerCallbackQuery(cq.id, 'Sabab allaqachon yuborilgan.', true);
      return;
    }
    await editMessageReplyMarkup(chatId, msgId).catch(() => {});
    await answerCallbackQuery(cq.id);
    if (kind === 'boshqa') {
      setState(data, chatId, { step: 'await_reason', order_id: order.id });
      writeData(data);
      await sendMessage(chatId, "Sababini qisqacha yozing (ixtiyoriy). Yozishni xohlamasangiz — pastdagi tugmani bosing.", {
        reply_markup: { inline_keyboard: [[{ text: "⏭ Yozmasdan o'tkazib yuborish", callback_data: `bm:r:${order.id}:skip` }]] },
      });
      return;
    }
    const reason = DECLINE_REASONS[kind] || DECLINE_REASONS.skip;
    await finishDecline(data, order, chatId, reason);
    return;
  }

  await answerCallbackQuery(cq.id);
}

const DECLINE_REASONS = {
  narx: "Narxini bilish uchun so'radi",
  qimmat: 'Qimmatlik qildi',
  skip: 'Boshqa sabab (izoh yozmadi)',
};

async function finishDecline(data, order, chatId, reason) {
  order.decline_reason = String(reason).slice(0, 500);
  setState(data, chatId, null);
  writeData(data);
  await sendMessage(chatId, 'Rahmat, fikringizni yetkazdik. Keyingi safar albatta kutamiz! 🙂', customerMenu());
  const c = data.customers.find((x) => Number(x.id) === Number(order.customer_id));
  await notifyOwners(`❌ ${customerLine(c)} buyurtma #${order.id} dan (${money(order.final_total)}) voz kechdi.\n\nSabab: ${order.decline_reason}`);
}
