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

import { readData, writeData, nextId, forEachBranch } from '../db/store.js';
import { sendMessage, editMessageText, editMessageReplyMarkup, answerCallbackQuery, isOwner } from './telegram.js';
import {
  getBotSettings, customersForChat, customerMenu, askPhoneKeyboard, notifyOwners, money, fmtDateTime,
} from './customerBot.js';
import { searchProducts } from './productSearch.js';
import { getStock, saleLocationId, roundQty } from './locations.js';
import { webShopOn, shopUrl, checkCart, webPrice } from './webShop.js';
import { orderPlaced } from './webCustomers.js';
import { performSaleReturn } from './saleReturn.js';
import { TASHKENT_OFFSET_MS } from './snapshot.js';

export const MENU_ORDER = '🛍 Buyurtma berish';

const MAX_LINES = 30;
const MAX_OPTIONS = 6;
const STATE_TTL_MS = 24 * 3600 * 1000;

// ---------- Sozlamalar ----------
// pickup_grace_minutes — mijoz belgilangan vaqtdan necha daqiqa kechiksa
// "kelmadi" xabari boradi (Posway → Bot buyurtmalari → Sozlamalar).
export const DEFAULT_SHOP_SETTINGS = { enabled: true, min_items: 5, pickup_grace_minutes: 60 };

export function getShopSettings(data) {
  const s = { ...DEFAULT_SHOP_SETTINGS, ...((data.meta && data.meta.shop_bot) || {}) };
  s.min_items = Math.max(1, Math.min(100, Math.round(Number(s.min_items) || DEFAULT_SHOP_SETTINGS.min_items)));
  s.enabled = s.enabled !== false;
  s.pickup_grace_minutes = Math.max(5, Math.min(1440, Math.round(Number(s.pickup_grace_minutes) || DEFAULT_SHOP_SETTINGS.pickup_grace_minutes)));
  return s;
}

export function saveShopSettings(data, patch) {
  const next = getShopSettings(data);
  if (patch.enabled !== undefined) next.enabled = !!patch.enabled;
  if (patch.min_items !== undefined) next.min_items = Math.max(1, Math.min(100, Math.round(Number(patch.min_items) || 1)));
  if (patch.pickup_grace_minutes !== undefined) next.pickup_grace_minutes = Math.max(5, Math.min(1440, Math.round(Number(patch.pickup_grace_minutes) || 60)));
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
  reserved: "yig'ib qo'yilgan — olib ketishni kutmoqda",
  cancel_requested: 'mijoz bekor qilmoqchi — tasdiqlang',
};

// ---------- (2026-12-13) Olib ketish vaqti ----------
function tkNow() {
  return new Date(Date.now() + TASHKENT_OFFSET_MS);
}
function dayYmd(offset) {
  const d = tkNow();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
export function fmtPickup(iso) {
  if (!iso) return '—';
  const d = new Date(Date.parse(iso) + TASHKENT_OFFSET_MS);
  const today = dayYmd(0);
  const ymd = d.toISOString().slice(0, 10);
  const hm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  const label = ymd === today ? 'bugun' : ymd === dayYmd(1) ? 'ertaga' : `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}`;
  return `${label} ${hm}`;
}
const PICKUP_HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
const DAY_NAMES = ['Bugun', 'Ertaga', 'Indinga'];

function dayKeyboard(orderId) {
  const nowH = tkNow().getUTCHours();
  const row = [];
  for (let off = 0; off < 3; off++) {
    if (off === 0 && !PICKUP_HOURS.some((h) => h > nowH)) continue;
    const ymd = dayYmd(off);
    row.push({ text: `${DAY_NAMES[off]} (${ymd.slice(8, 10)}.${ymd.slice(5, 7)})`, callback_data: `bm:pd:${orderId}:${off}` });
  }
  return { reply_markup: { inline_keyboard: [row] } };
}

function hourKeyboard(orderId, off) {
  const nowH = tkNow().getUTCHours();
  const hours = PICKUP_HOURS.filter((h) => off > 0 || h > nowH);
  const rows = [];
  for (let i = 0; i < hours.length; i += 4) {
    rows.push(hours.slice(i, i + 4).map((h) => ({ text: `${String(h).padStart(2, '0')}:00`, callback_data: `bm:ph:${orderId}:${off}:${h}` })));
  }
  rows.push([{ text: '⬅️ Boshqa kun', callback_data: `bm:pb:${orderId}` }]);
  return { reply_markup: { inline_keyboard: rows } };
}

function pickupIso(off, hour) {
  return `${dayYmd(off)}T${String(hour).padStart(2, '0')}:00:00+05:00`;
}
export { STATUS_LABEL };

// ---------- 1) Boshlash ----------
// Magazinni ochadigan tugmali xabar.
export async function sendShopLink(chatId, text = "🛍 Magazinimiz: rasmlar, qidiruv va savat — pastdagi tugmada.", extra = '') {
  await sendMessage(chatId, text, { reply_markup: { inline_keyboard: [[{ text: '🛍 Magazinni ochish', web_app: { url: shopUrl(extra) } }]] } });
}

export async function startOrder(chatId) {
  if (webShopOn()) {
    await sendShopLink(chatId);
    return;
  }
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
    { reply_markup: { keyboard: [[{ text: '❌ Buyurtmani bekor qilish' }]], resize_keyboard: true, is_persistent: false, input_field_placeholder: "Mahsulotlar ro'yxati" } }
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
    const price = order.source === 'magazin' ? webPrice(p) : Number(p.sale_price) || 0;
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
  for (const it of order.items) lines.push('', `🔹 ${it.product_name} — ${q(it.qty)} ${it.unit}`);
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
  const r = cancelOrderFull(data, order, reason, byName);
  if (r.error) return { error: r.error };
  writeData(data);
  notifyOwners(`ℹ️ Buyurtma #${order.id} Posway'dan bekor qilindi (${byName || 'xodim'})${r.restocked ? " — yig'ilgan mol qoldiqqa qaytdi" : ''}.`).catch(() => {});
  const lines = [`❌ Buyurtma #${order.id} bekor qilindi.`];
  if (order.cancel_reason) lines.push(`Sabab: ${order.cancel_reason}`);
  const cl = contactLine(data);
  if (cl) lines.push('', cl);
  sendMessage(order.chat_id, lines.join('\n'), customerMenu()).catch(() => {});
  return { ok: true, restocked: r.restocked };
}

// Kassada sotildi — buyurtma yopiladi (sales.js chaqiradi, writeData'dan oldin).
// reserve=true — olib ketiladigan buyurtma kassada «yig'ib qo'yildi»:
// mol band (to'lovi kutilayotgan chek), mijoz kelib to'laganda «sotildi».
export function markSold(data, orderId, saleId, reserve = false) {
  const order = findOrder(data, orderId);
  if (!order || order.status !== 'confirmed') return null;
  order.sale_id = saleId;
  if (reserve) {
    order.status = 'reserved';
    order.reserved_at = new Date().toISOString();
  } else {
    order.status = 'sold';
    order.sold_at = new Date().toISOString();
  }
  return order;
}

// Yig'ib qo'yilgan chekning to'lovi belgilandi (mijoz kelib oldi).
export function markPaid(data, orderId) {
  const order = findOrder(data, orderId);
  if (!order || !['reserved', 'cancel_requested'].includes(order.status)) return null;
  order.status = 'sold';
  order.sold_at = new Date().toISOString();
  return order;
}

// ---------- (2026-12-13) Buyurtmani to'liq bekor qilish ----------
// Posway'dan ham, egasining botidan ham shu ishlatiladi. Mol yig'ib
// qo'yilgan bo'lsa (to'lovi kutilayotgan chek) — chek to'liq qaytariladi,
// mol do'kon qoldig'iga qaytadi (pul olinmagan, kassaga tegmaydi).
const CLOSED = ['sold', 'cancelled', 'declined', 'rejected'];
export function cancelOrderFull(data, order, reason, byName) {
  if (!order) return { error: 'Buyurtma topilmadi' };
  if (CLOSED.includes(order.status)) return { error: `Bu buyurtma allaqachon yopilgan (${STATUS_LABEL[order.status] || order.status})` };
  let restocked = false;
  if (order.sale_id) {
    const sale = data.sales.find((x) => Number(x.id) === Number(order.sale_id));
    if (sale && sale.payment_status === 'pending' && !sale.fully_returned) {
      const r = performSaleReturn(data, sale, {}, { full_name: `${byName || ''} (bot buyurtmasi bekor)`.trim() });
      if (r.error) return { error: `Chek #${sale.id} qaytarilmadi: ${r.error}` };
      restocked = true;
    } else if (sale && sale.payment_status !== 'cancelled' && !sale.fully_returned) {
      return { error: `Chek #${sale.id} to'langan — bekor qilish uchun Hisobotlar → «Qaytarish» dan foydalaning.` };
    }
  }
  order.status = 'cancelled';
  order.cancel_reason = String(reason || order.cancel_request_reason || '').slice(0, 500);
  order.cancelled_at = new Date().toISOString();
  order.cancelled_by = byName || '';
  order.restocked = restocked;
  setState(data, order.chat_id, null);
  return { ok: true, restocked };
}

// ---------- Tasdiqlangan buyurtma — egaga ----------
async function notifyConfirmed(data, order) {
  const c = data.customers.find((x) => Number(x.id) === Number(order.customer_id));
  const lines = [`✅ YANGI BUYURTMA #${order.id}`, `👤 ${customerLine(c)}`, ''];
  order.items.forEach((it, i) => lines.push(`${i + 1}. ${it.product_name} — ${q(it.qty)} ${it.unit}`));
  lines.push('', `Summa: ${money(order.final_total)}${order.discount > 0 ? ` (chegirma ${money(order.discount)})` : ''}`);
  lines.push(order.delivery_type === 'dastavka' ? `🚚 Dastavka: ${order.address || '—'}` : `🏪 O'zi olib ketadi — ${fmtPickup(order.pickup_at)} da tayyor tursin`);
  for (const n of order.notes || []) lines.push(`ℹ️ ${n}`);
  lines.push('', order.delivery_type === 'dastavka'
    ? "Posway → «🛍 Bot buyurtmalari» → «Kassaga yuklash»."
    : "Posway → «🛍 Bot buyurtmalari» → «📦 Yig'ib qo'yish» (mol band bo'ladi, to'lov olib ketganda).");
  await notifyOwners(lines.join('\n'));
}

async function confirmOrder(data, order, chatId) {
  order.status = 'confirmed';
  order.confirmed_at = new Date().toISOString();
  setState(data, chatId, null);
  writeData(data);
  const msg = order.delivery_type === 'dastavka'
    ? `✅ Buyurtma #${order.id} qabul qilindi!\n\n🚚 Manzil: ${order.address}\nYo'lga chiqqanda shu yerga xabar keladi va to'lov usulini tanlaysiz.`
    : `✅ Buyurtma #${order.id} qabul qilindi!\n\n🏪 ${fmtPickup(order.pickup_at)} da tayyor bo'ladi — do'konga kelib olib keting. To'lov do'konda: naqd, karta yoki nasiya.`;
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

  if (st.step === 'await_cancel_reason' && ['confirmed', 'reserved'].includes(order.status)) {
    const reason = text || (message.voice ? '(ovozli xabar)' : '');
    if (!reason) {
      await sendMessage(chatId, "Sababini matn bilan yozing yoki «⏭ Yozmasdan o'tkazib yuborish» ni bosing.");
      return true;
    }
    await requestCancel(data, order, chatId, `Boshqa: ${reason}`);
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

  // (2026-12-13) Ega: buyurtmani istalgan paytda bekor qilish (botdan).
  if (action === 'ox' || action === 'oxy' || action === 'oxn') {
    if (!isOwner(from.id)) {
      await answerCallbackQuery(cq.id, "Bu tugma faqat do'kon egasi uchun.", true);
      return;
    }
    if (action === 'oxn') {
      await answerCallbackQuery(cq.id, 'Bekor qilinmadi');
      await editMessageReplyMarkup(chatId, msgId).catch(() => {});
      return;
    }
    if (CLOSED.includes(order.status)) {
      await answerCallbackQuery(cq.id, `Buyurtma allaqachon yopilgan (${STATUS_LABEL[order.status] || order.status}).`, true);
      return;
    }
    if (action === 'ox') {
      await answerCallbackQuery(cq.id);
      await sendMessage(chatId, `❓ Buyurtma #${order.id} bekor qilinsinmi?${order.sale_id ? `\n\nYig'ib qo'yilgan mol (Chek #${order.sale_id}) do'kon qoldig'iga qaytadi.` : ''}${order.cancel_request_reason ? `\nMijoz sababi: ${order.cancel_request_reason}` : ''}`, {
        reply_markup: { inline_keyboard: [[{ text: '✅ Ha, bekor qilish', callback_data: `bm:oxy:${order.id}` }, { text: "Yo'q", callback_data: `bm:oxn:${order.id}` }]] },
      });
      return;
    }
    const byName = [from.first_name, from.last_name].filter(Boolean).join(' ') || 'Ega';
    const r = cancelOrderFull(data, order, order.cancel_request_reason || '', `${byName} (bot)`);
    if (r.error) {
      await answerCallbackQuery(cq.id, r.error, true);
      return;
    }
    writeData(data);
    await answerCallbackQuery(cq.id, 'Bekor qilindi');
    await editMessageReplyMarkup(chatId, msgId).catch(() => {});
    await sendMessage(chatId, `✅ Buyurtma #${order.id} bekor qilindi${r.restocked ? " — yig'ilgan mol do'kon qoldig'iga qaytdi" : ''}.`);
    const cl = contactLine(data);
    sendMessage(order.chat_id, `❌ Buyurtma #${order.id} bekor qilindi.${order.cancel_reason ? `\nSabab: ${order.cancel_reason}` : ''}${cl ? `\n\n${cl}` : ''}`, customerMenu()).catch(() => {});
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
      await sendMessage(chatId, "🏪 Qachon olib ketasiz? Kunni tanlang — buyurtma shu vaqtga tayyor turadi:", dayKeyboard(order.id));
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

  // (2026-12-13) Olib ketish kuni / soati (birinchi marta yoki qayta belgilash).
  const canPickTime = (order.status === 'offered') || (['confirmed', 'reserved', 'cancel_requested'].includes(order.status) && order.delivery_type === 'olib_ketish');
  if (action === 'pd' || action === 'pb' || action === 'ph') {
    if (!canPickTime) {
      await answerCallbackQuery(cq.id, `Bu buyurtma endi amal qilmaydi (${STATUS_LABEL[order.status] || order.status}).`, true);
      return;
    }
    await answerCallbackQuery(cq.id);
    if (action === 'pb') {
      await editMessageText(chatId, msgId, "🏪 Qachon olib ketasiz? Kunni tanlang:", dayKeyboard(order.id)).catch(() => {});
      return;
    }
    const off = Math.max(0, Math.min(2, Number(parts[3]) || 0));
    if (action === 'pd') {
      await editMessageText(chatId, msgId, `🕒 ${DAY_NAMES[off]} soat nechada? (buyurtma shu vaqtga tayyor turadi)`, hourKeyboard(order.id, off)).catch(() => {});
      return;
    }
    const hour = Number(parts[4]);
    if (!PICKUP_HOURS.includes(hour)) return;
    const at = pickupIso(off, hour);
    await editMessageText(chatId, msgId, `🏪 Olib ketish vaqti: ${fmtPickup(at)}`).catch(() => {});
    const first = order.status === 'offered';
    order.pickup_at = new Date(at).toISOString();
    if (first) {
      order.delivery_type = 'olib_ketish';
      await confirmOrder(data, order, chatId);
      return;
    }
    // Qayta belgilash (kelmagan, «Olib ketaman» dedi) — yana kutamiz.
    if (order.status === 'cancel_requested') order.status = order.status_before_cancel || (order.sale_id ? 'reserved' : 'confirmed');
    order.overdue_for = null;
    order.rescheduled_at = new Date().toISOString();
    order.reschedule_count = (Number(order.reschedule_count) || 0) + 1;
    if (order.sale_id) {
      const sale = data.sales.find((x) => Number(x.id) === Number(order.sale_id));
      if (sale && sale.delivery) sale.delivery.ready_at = order.pickup_at;
    }
    setState(data, chatId, null);
    writeData(data);
    await sendMessage(chatId, `✅ Yaxshi, buyurtma #${order.id} ${fmtPickup(order.pickup_at)} gacha sizni kutadi.`, customerMenu());
    const c = data.customers.find((x) => Number(x.id) === Number(order.customer_id));
    await notifyOwners(`🔁 ${customerLine(c)}: buyurtma #${order.id} ni olib ketish vaqtini o'zgartirdi → ${fmtPickup(order.pickup_at)}.`);
    return;
  }

  // (2026-12-13) Kelmagan mijoz: «Ha, olib ketaman» → yangi vaqt; «Bekor qilaman» → sabab.
  if (action === 'rs') {
    if (!canPickTime || order.status === 'offered') {
      await answerCallbackQuery(cq.id, 'Bu buyurtma endi amal qilmaydi.', true);
      return;
    }
    await answerCallbackQuery(cq.id);
    await editMessageReplyMarkup(chatId, msgId).catch(() => {});
    await sendMessage(chatId, "🏪 Qachon olib ketasiz? Kunni tanlang:", dayKeyboard(order.id));
    return;
  }
  if (action === 'cq') {
    if (!['confirmed', 'reserved'].includes(order.status)) {
      await answerCallbackQuery(cq.id, `Bu buyurtma endi amal qilmaydi (${STATUS_LABEL[order.status] || order.status}).`, true);
      return;
    }
    await answerCallbackQuery(cq.id);
    await editMessageReplyMarkup(chatId, msgId).catch(() => {});
    await sendMessage(chatId, 'Nima sababdan bekor qilyapsiz?', {
      reply_markup: {
        inline_keyboard: [
          [{ text: '💸 Qimmatlik qildi', callback_data: `bm:cr:${order.id}:qimmat` }],
          [{ text: '🛒 Boshqa joydan oldim', callback_data: `bm:cr:${order.id}:boshqa_joy` }],
          [{ text: '✍️ Boshqa sabab', callback_data: `bm:cr:${order.id}:boshqa` }],
        ],
      },
    });
    return;
  }
  if (action === 'cr') {
    const kind = parts[3];
    if (!['confirmed', 'reserved'].includes(order.status)) {
      await answerCallbackQuery(cq.id, 'Sabab allaqachon yuborilgan.', true);
      return;
    }
    await answerCallbackQuery(cq.id);
    await editMessageReplyMarkup(chatId, msgId).catch(() => {});
    if (kind === 'boshqa') {
      setState(data, chatId, { step: 'await_cancel_reason', order_id: order.id });
      writeData(data);
      await sendMessage(chatId, "Sababini qisqacha yozing (ixtiyoriy). Yozishni xohlamasangiz — pastdagi tugmani bosing.", {
        reply_markup: { inline_keyboard: [[{ text: "⏭ Yozmasdan o'tkazib yuborish", callback_data: `bm:cr:${order.id}:skip` }]] },
      });
      return;
    }
    await requestCancel(data, order, chatId, CANCEL_REASONS[kind] || CANCEL_REASONS.skip);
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

const CANCEL_REASONS = {
  qimmat: 'Qimmatlik qildi',
  boshqa_joy: 'Boshqa joydan oldi',
  skip: 'Boshqa sabab (izoh yozmadi)',
};

// Mijoz bekor qilmoqchi — mol yig'ilgan bo'lishi mumkin, shuning uchun
// AVTOMATIK qaytarilmaydi: egasi Posway'da yoki botda tasdiqlaydi.
// ---------- (2026-12-22) Onlayn magazindan buyurtma ----------
export function pickupChoices() {
  const nowH = tkNow().getUTCHours();
  return [0, 1, 2].map((off) => ({ off, day: DAY_NAMES[off], date: `${dayYmd(off).slice(8, 10)}.${dayYmd(off).slice(5, 7)}`, hours: PICKUP_HOURS.filter((h) => off > 0 || h > nowH) })).filter((d) => d.hours.length);
}

export async function placeWebOrder({ chatId, customer, body }) {
  const data = readData();
  const cart = checkCart(data, body.items);
  if (cart.items.length === 0) return { error: "Savat bo'sh", cart };
  if (cart.removed.length || cart.items.some((x) => x.problem)) return { error: "Savatdagi ba'zi mollar o'zgardi. Tekshirib, qaytadan bosing.", cart };
  // Mijoz ko'rgan summa bilan hozirgi narx bir xil bo'lishi shart.
  if (!cart.hidden && Number(body.total) !== cart.total) return { error: "Narx o'zgardi. Yangi summani ko'rib, qaytadan bosing.", cart };
  if (cart.hidden && cart.items.length < cart.min_items) return { error: `Narxi so'raladigan mol bo'lsa, kamida ${cart.min_items} xil mahsulot tanlang (hozir ${cart.items.length}).`, cart };

  let pickup_at = null;
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  const hasPoint = body.lat != null && body.lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const typed = String(body.address || '').trim().slice(0, 300);
  const address = [typed, hasPoint ? `📍 https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}` : ''].filter(Boolean).join('\n');
  if (!cart.hidden) {
    if (body.delivery === 'olib_ketish') {
      const day = pickupChoices().find((d) => d.off === Number(body.day));
      if (!day || !day.hours.includes(Number(body.hour))) return { error: 'Olib ketish kuni va soatini tanlang', cart };
      pickup_at = new Date(pickupIso(day.off, Number(body.hour))).toISOString();
    } else if (body.delivery === 'dastavka') {
      if (typed.length < 5 && !hasPoint) return { error: "Manzilni to'liqroq yozing", cart };
    } else return { error: 'Qanday olishingizni tanlang', cart };
  }

  // Tugma ikki marta bosilsa ham buyurtma bitta bo'ladi.
  const uid = String(body.uid || '').slice(0, 40);
  const same = uid && orders(data).find((o) => o.web_uid === uid && String(o.chat_id) === String(chatId));
  if (same) return { ok: true, id: same.id, status: same.status };

  const now = new Date().toISOString();
  const { items, subtotal } = computeItems(data, { source: 'magazin', lines: cart.items.map((x) => ({ picked: [x.id], qty: x.qty })) });
  const order = {
    id: nextId(data, 'bot_orders'), customer_id: Number(customer.id), chat_id: Number(chatId), source: 'magazin', web_uid: uid,
    status: 'pricing', lines: [], items, subtotal, notes: [], created_at: now, requested_at: now,
  };
  const note = String(body.note || '').trim().slice(0, 300);
  if (note) order.notes.push(`Mijoz izohi: ${note}`);
  orders(data).push(order);
  setState(data, chatId, null);
  orderPlaced(data, chatId, !cart.hidden && !pickup_at ? { address: typed, lat: hasPoint ? lat : null, lng: hasPoint ? lng : null } : null);
  if (cart.hidden) {
    writeData(data);
    sendMessage(chatId, `🛍 Buyurtma #${order.id} — ${items.length} xil mahsulot.\n\n⏳ Narx so'raldi. Tez orada shu yerga umumiy summa keladi.`, customerMenu()).catch(() => {});
    notifyOwners(ownerPricingText(data, order), ownerPricingKeyboard(order.id)).catch(() => {});
    return { ok: true, id: order.id, status: order.status };
  }
  order.requested_at = null; // narx so'ralmagan — ochiq narxda
  order.final_total = subtotal;
  order.discount = 0;
  order.delivery_type = body.delivery;
  if (pickup_at) order.pickup_at = pickup_at;
  else order.address = address;
  await confirmOrder(data, order, chatId).catch((err) => console.log(`⚠️ Magazin buyurtmasi #${order.id}: xabar yuborilmadi: ${err.message}`));
  return { ok: true, id: order.id, status: order.status };
}

export function customerOrders(data, chatId) {
  return orders(data).filter((o) => String(o.chat_id) === String(chatId) && o.status !== 'draft').sort((a, b) => b.id - a.id).slice(0, 50).map((o) => ({
    id: o.id, status: o.status, at: o.created_at,
    label: { pricing: 'Narx kutilmoqda', offered: 'Narx botga yuborildi', confirmed: 'Qabul qilindi', reserved: "Yig'ib qo'yildi", sold: 'Topshirildi', cancel_requested: "Bekor qilish so'raldi", declined: 'Voz kechilgan', rejected: 'Bajarilmadi', cancelled: 'Bekor qilindi' }[o.status] || o.status,
    items: (o.items || []).map((it) => ({ name: it.product_name, qty: it.qty, unit: it.unit })),
    total: o.final_total ?? null,
    delivery: o.delivery_type === 'dastavka' ? `Dastavka: ${String(o.address || '').replace(/\s*📍 https?:\S+/, ' (lokatsiya bor)').trim()}` : o.delivery_type === 'olib_ketish' ? `Olib ketish: ${fmtPickup(o.pickup_at)}` : '',
    can_cancel: ['pricing', 'confirmed', 'reserved'].includes(o.status),
  }));
}

export async function cancelByCustomer(chatId, id, reason) {
  const data = readData();
  const order = findOrder(data, id);
  if (!order || String(order.chat_id) !== String(chatId)) return { error: 'Buyurtma topilmadi' };
  const why = String(reason || '').trim().slice(0, 300) || 'magazinda bekor qildi';
  if (order.status === 'pricing') {
    order.status = 'cancelled';
    order.cancelled_at = new Date().toISOString();
    order.cancelled_by = 'mijoz';
    order.cancel_reason = why;
    writeData(data);
    notifyOwners(`❌ Mijoz buyurtma #${order.id} ni bekor qildi (narx kutayotgan edi).\nSabab: ${why}`).catch(() => {});
    return { ok: true };
  }
  if (!['confirmed', 'reserved'].includes(order.status)) return { error: "Bu buyurtmani endi bekor qilib bo'lmaydi" };
  await requestCancel(data, order, chatId, why).catch(() => {});
  return { ok: true };
}

async function requestCancel(data, order, chatId, reason) {
  order.status_before_cancel = order.status;
  order.status = 'cancel_requested';
  order.cancel_request_reason = String(reason).slice(0, 500);
  order.cancel_requested_at = new Date().toISOString();
  setState(data, chatId, null);
  writeData(data);
  await sendMessage(chatId, "So'rovingiz do'konga yuborildi. Tasdiqlangach shu yerga xabar keladi. Rahmat! 🙂", customerMenu());
  const c = data.customers.find((x) => Number(x.id) === Number(order.customer_id));
  await notifyOwners(
    `🛑 ${customerLine(c)} buyurtma #${order.id} (${money(order.final_total)}) ni bekor qilmoqchi.\nSabab: ${order.cancel_request_reason}${order.sale_id ? `\n\nMol yig'ib qo'yilgan (Chek #${order.sale_id}) — tasdiqlasangiz qoldiqqa qaytadi.` : ''}\n\nPosway → «🛍 Bot buyurtmalari» yoki shu yerda tasdiqlang:`,
    { reply_markup: { inline_keyboard: [[{ text: '✅ Bekor qilishni tasdiqlash', callback_data: `bm:oxy:${order.id}` }]] } }
  );
}

async function finishDecline(data, order, chatId, reason) {
  order.decline_reason = String(reason).slice(0, 500);
  setState(data, chatId, null);
  writeData(data);
  await sendMessage(chatId, 'Rahmat, fikringizni yetkazdik. Keyingi safar albatta kutamiz! 🙂', customerMenu());
  const c = data.customers.find((x) => Number(x.id) === Number(order.customer_id));
  await notifyOwners(`❌ ${customerLine(c)} buyurtma #${order.id} dan (${money(order.final_total)}) voz kechdi.\n\nSabab: ${order.decline_reason}`);
}

// ---------- (2026-12-13) Olib ketishga kelmagan mijoz — nazorat ----------
// Har 5 daqiqada: belgilangan vaqt + sozlamadagi kechikish (odatda 1 soat)
// o'tgan, hali olib ketilmagan buyurtma → egasiga (bot + Posway) va mijozga
// bir marta xabar. Mijoz «Olib ketaman» desa — yangi vaqt, yana kutiladi.
export async function runPickupWatch(nowMs = Date.now()) {
  const data = readData();
  const s = getShopSettings(data);
  const graceMs = s.pickup_grace_minutes * 60000;
  const due = orders(data).filter((o) => o.delivery_type === 'olib_ketish' && ['confirmed', 'reserved'].includes(o.status)
    && o.pickup_at && nowMs > Date.parse(o.pickup_at) + graceMs && o.overdue_for !== o.pickup_at);
  if (due.length === 0) return 0;
  const stamp = new Date(nowMs).toISOString();
  for (const o of due) {
    o.overdue_for = o.pickup_at;
    o.overdue_at = stamp;
  }
  writeData(data);
  for (const o of due) {
    const c = data.customers.find((x) => Number(x.id) === Number(o.customer_id));
    await notifyOwners(
      `⏰ ${customerLine(c)} buyurtma #${o.id} (${money(o.final_total)}) ni ${fmtPickup(o.pickup_at)} da olib ketishi kerak edi — hali kelmadi.${o.sale_id ? `\nMol yig'ib qo'yilgan (Chek #${o.sale_id}).` : ''}\n\nMijozdan botda so'raldi: olib ketadimi yoki bekor qiladimi.`,
      { reply_markup: { inline_keyboard: [[{ text: '❌ Bekor qilish', callback_data: `bm:ox:${o.id}` }]] } }
    ).catch(() => {});
    await sendMessage(
      o.chat_id,
      `⏰ Buyurtma #${o.id} ${fmtPickup(o.pickup_at)} da tayyor edi, lekin siz hali kelmadingiz.\n\nOlib ketasizmi yoki bekor qilamizmi?`,
      { reply_markup: { inline_keyboard: [[{ text: '🏪 Ha, olib ketaman (yangi vaqt)', callback_data: `bm:rs:${o.id}` }], [{ text: '❌ Bekor qilaman', callback_data: `bm:cq:${o.id}` }]] } }
    ).catch(() => {});
  }
  return due.length;
}

let pickupTimer = null;
export function startPickupWatch() {
  if (pickupTimer) return;
  pickupTimer = setInterval(() => {
    forEachBranch(() => runPickupWatch()).catch((err) => console.log(`⚠️ Olib ketish nazorati xatosi: ${err.message}`));
  }, 5 * 60 * 1000);
  if (pickupTimer.unref) pickupTimer.unref();
}

// ---------- (2026-12-13) Egasining botida «🛍 Buyurtmalar» ro'yxati ----------
export async function sendOwnerOrders(chatId) {
  const data = readData();
  const open = orders(data).filter((o) => ['pricing', 'offered', 'confirmed', 'reserved', 'cancel_requested'].includes(o.status))
    .sort((a, b) => Number(a.id) - Number(b.id));
  if (open.length === 0) {
    await sendMessage(chatId, "🛍 Hozir ochiq bot buyurtmasi yo'q.");
    return;
  }
  await sendMessage(chatId, `🛍 Ochiq bot buyurtmalari: ${open.length} ta. Har birining tagida «❌ Bekor qilish» tugmasi bor.`);
  for (const o of open.slice(0, 20)) {
    const c = data.customers.find((x) => Number(x.id) === Number(o.customer_id));
    const lines = [`#${o.id} — ${STATUS_LABEL[o.status] || o.status}`, `👤 ${customerLine(c)}`];
    if (o.final_total != null) lines.push(`💰 ${money(o.final_total)}`);
    else if (o.subtotal != null) lines.push(`💰 narx bo'yicha ${money(o.subtotal)}`);
    if (o.delivery_type === 'olib_ketish') lines.push(`🏪 Olib ketadi: ${fmtPickup(o.pickup_at)}${o.overdue_for && o.overdue_for === o.pickup_at ? ' ⏰ kelmadi' : ''}`);
    if (o.delivery_type === 'dastavka') lines.push(`🚚 ${o.address || ''}`);
    if (o.sale_id) lines.push(`🧾 Chek #${o.sale_id}`);
    if (o.cancel_request_reason && o.status === 'cancel_requested') lines.push(`🛑 Mijoz sababi: ${o.cancel_request_reason}`);
    lines.push(...(o.items || []).slice(0, 10).map((it) => `  • ${it.product_name} — ${q(it.qty)} ${it.unit}`));
    await sendMessage(chatId, lines.join('\n'), {
      reply_markup: { inline_keyboard: [[{ text: `❌ #${o.id} ni bekor qilish`, callback_data: `bm:ox:${o.id}` }]] },
    }).catch(() => {});
  }
}
