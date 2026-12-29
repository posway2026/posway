// ---------------------------------------------------------------------
// Telegram bot — MIJOZLAR tomoni (2-bosqich).
//
//  - Mijoz botga o'z telefon raqamini yuboradi (Telegram'ning "kontakt
//    ulashish" tugmasi orqali — faqat O'Z raqamini yubora oladi) va
//    Posway'dagi shu raqamli mijozga avtomatik ulanadi. Raqam bazada
//    bo'lmasa — yangi mijoz sifatida qo'shiladi.
//  - Ulangan mijoz o'z qarzini, xaridlarini va do'kon aloqalarini ko'ra
//    oladi; xarid va to'lovdan keyin avtomatik xabar oladi.
//  - Har kuni ertalab (tashqi cron orqali): "Xayrli tong" + muddati
//    yaqinlashgan/o'tgan qarz haqida eslatma.
//  - Ega hamma ulangan mijozlarga xabar (yangilik) yubora oladi.
//
// MUHIM: mijozga FAQAT o'ziga tegishli ma'lumot ko'rsatiladi — qaysi
// chat qaysi mijozga ulangani customer.telegram_chat_id orqali aniqlanadi.
// Bot xabari yuborilmay qolsa ham (internet, bloklangan va h.k.) asosiy
// amal (sotuv, to'lov) HECH QACHON buzilmaydi — xabarlar alohida, keyin
// yuboriladi.
// ---------------------------------------------------------------------

import { addNotice } from './notices.js';
import { cardParts, partText, paymentText, payTypeText } from './wallets.js';
import { isScript } from './alifbo.js';
import { readData, writeData, nextId, currentBranchId } from '../db/store.js';
import { webShopOn, shopUrl } from './webShop.js';
import { isConfigured, sendMessage, copyMessage, getOwnerIds, linkedBranchIds } from './telegram.js';
import { TASHKENT_OFFSET_MS } from './snapshot.js';

// ---------- Sozlamalar (ilovadagi "Telegram bot" oynasidan o'zgartiriladi) ----------
export const DEFAULT_BOT_SETTINGS = {
  // (2026-12-15) Do'kon o'zi yozadi: Sozlamalar → 🏪 Do'kon nomi.
  shop_name: '',
  channel_url: '',
  contact_phone: '',
  contact_telegram: '',
  greeting_enabled: true,
  greeting_text:
    "☀️ Xayrli tong, {ism}!\n\n{dokon} do'koni bugun ham ochiq va sizni kutmoqda. Yangi mahsulotlarni kanalimizda kuzatib boring: {kanal}\n\nShikoyat va takliflar: {telefon} yoki {telegram}\n\nKuningiz barakali o'tsin! 🙂",
  reminders_enabled: true,
  notify_sales: true,
  notify_payments: true,
  news_text: "🆕 Yangiliklarimiz keldi! Batafsil kanalimizda: {kanal}",
};

export function getBotSettings(data) {
  const saved = (data.meta && data.meta.bot_settings) || {};
  const s = { ...DEFAULT_BOT_SETTINGS, ...saved };
  const set = String(s.shop_name || '').trim();
  return { ...s, shop_name: set || "Do'konimiz", shop_name_set: !!set };
}

export function saveBotSettings(data, patch) {
  const current = getBotSettings(data);
  const { shop_name_set: wasSet, ...next } = current;
  if (!wasSet) next.shop_name = '';
  for (const key of ['shop_name', 'channel_url', 'contact_phone', 'contact_telegram', 'greeting_text', 'news_text']) {
    if (patch[key] !== undefined) next[key] = String(patch[key] ?? '').trim().slice(0, 2000);
  }
  for (const key of ['greeting_enabled', 'reminders_enabled', 'notify_sales', 'notify_payments']) {
    if (patch[key] !== undefined) next[key] = !!patch[key];
  }
  if (patch.til !== undefined) next.til = isScript(patch.til) ? patch.til : 'lotin';
  if (!data.meta) data.meta = {};
  data.meta.bot_settings = next;
  return next;
}

// (2026-12-15) Kanal yoki aloqa yozilmagan do'konda "… kuzatib boring: " kabi
// chala gap chiqmasin: aloqasi yo'q gap xabardan tushib qoladi.
function dropEmptyContacts(text, s) {
  const has = { '{kanal}': !!s.channel_url, '{telefon}': !!s.contact_phone, '{telegram}': !!s.contact_telegram };
  if (has['{kanal}'] && has['{telefon}'] && has['{telegram}']) return text;
  return text
    .split('\n')
    .map((line) => {
      if (!/\{(kanal|telefon|telegram)\}/.test(line)) return line;
      return line
        .split(/(?<=[.!?])\s+/)
        .filter((part) => {
          const used = Object.keys(has).filter((k) => part.includes(k));
          return used.length === 0 || used.some((k) => has[k]);
        })
        .join(' ')
        .replace(has['{telefon}'] ? / yoki \{telegram\}/g : /\{telefon\} yoki /g, has['{telefon}'] && has['{telegram}'] ? ' yoki {telegram}' : '');
    })
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n');
}

// {ism}, {dokon}, {kanal}, {telefon}, {telegram} o'rniga qiymat qo'yadi.
export function fillTemplate(text, settings, customer) {
  const firstName = customer ? String(customer.full_name || '').trim().split(/\s+/)[0] || '' : '';
  return dropEmptyContacts(String(text || ''), settings)
    .replace(/\{dokon\} do['’‘]koni/g, settings.shop_name_set === false ? "Do'konimiz" : "{dokon} do'koni")
    .replace(/\{ism\}/g, firstName || 'hurmatli mijoz')
    .replace(/\{dokon\}/g, settings.shop_name || '')
    .replace(/\{kanal\}/g, settings.channel_url || '')
    .replace(/\{telefon\}/g, settings.contact_phone || '')
    .replace(/\{telegram\}/g, settings.contact_telegram || '');
}

// ---------- Formatlash ----------
export function money(n) {
  const v = Math.round(Number(n || 0));
  const sign = v < 0 ? '-' : '';
  return sign + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + " so'm";
}

function qtyText(n) {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return String(v);
}

function tashkent(iso) {
  return new Date(new Date(iso).getTime() + TASHKENT_OFFSET_MS);
}

function p2(x) {
  return String(x).padStart(2, '0');
}

export function fmtDateTime(iso) {
  const d = tashkent(iso);
  return `${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
}

function fmtDay(ymd) {
  const [y, m, d] = String(ymd).split('-');
  return `${d}.${m}.${y}`;
}

export function tashkentToday() {
  return new Date(Date.now() + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
}

function addDays(ymd, days) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const METHOD_LABEL = { naqd: 'naqd', karta: 'karta', aralash: 'naqd + karta', qarz: 'nasiya' };

// Telegram bitta xabarga 4096 belgidan ko'p qabul qilmaydi.
function clip(text, max = 3900) {
  if (text.length <= max) return text;
  return text.slice(0, max) + '\n…';
}

// ---------- Telefon raqam ----------
// Faqat oxirgi 9 raqam solishtiriladi: "+998 90 112-00-78", "901120078",
// "998901120078" — hammasi bir xil raqam hisoblanadi.
export function phoneKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : '';
}

function prettyPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('998')) {
    return `+998 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8, 10)} ${digits.slice(10, 12)}`;
  }
  if (digits.length === 9) return `+998 ${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5, 7)} ${digits.slice(7, 9)}`;
  return phone ? (String(phone).startsWith('+') ? phone : '+' + digits) : '';
}

// ---------- Chat ↔ mijoz bog'lanishi ----------
export function customersForChat(data, chatId) {
  return (data.customers || []).filter((c) => !c.is_deleted && c.telegram_chat_id != null && String(c.telegram_chat_id) === String(chatId));
}

// ---------- (2026-12-22) Onlayn magazin: har mijozga alohida ochiq/yopiq ----------
// c.shop_open === true — ochiq; boshqasi — yopiq (yangi ulangan mijoz ham).
// Shu qoida qo'shilguncha botga ulanganlar bir marta «ochiq» qilib belgilanadi.
export function ensureShopAccess(data) {
  if (!data.meta) data.meta = {};
  if (data.meta.shop_access_v) return;
  data.meta.shop_access_v = 1;
  for (const c of data.customers || []) if (c.telegram_chat_id != null && c.shop_open === undefined) c.shop_open = true;
}
export function shopOpenFor(data, customers) {
  ensureShopAccess(data);
  return customers.some((c) => c.shop_open === true);
}
// Bitta Telegram'dagi hamma yozuvi birga o'zgaradi. Ochilganda mijozga
// «🛍 Magazin» tugmasi bilan xabar boradi, yopilganda indamaymiz.
export async function setShopAccess(data, customer, open) {
  ensureShopAccess(data);
  const list = customer.telegram_chat_id != null ? customersForChat(data, customer.telegram_chat_id) : [customer];
  const was = list.some((c) => c.shop_open === true);
  for (const c of list) c.shop_open = !!open;
  let sent = false;
  if (open && !was && webShopOn() && isLinked(customer)) {
    sent = await sendToCustomer(customer, `🛍 Siz uchun ${getBotSettings(data).shop_name} onlayn magazini ochildi. Kirish: pastdagi «🛍 Magazin» tugmasi 👇`, fullMenuFor(list));
  }
  writeData(data);
  return sent;
}

export function isLinked(customer) {
  return !!(customer && !customer.is_deleted && customer.telegram_chat_id != null && !customer.telegram_blocked);
}

// Mijoz o'z kontaktini yubordi. Natija: { customers, created }.
export function linkByPhone(data, { chatId, userId, phone, firstName, lastName, username }) {
  const key = phoneKey(phone);
  if (!key) return { customers: [], created: false, error: "Telefon raqamni o'qib bo'lmadi" };
  ensureShopAccess(data);

  const now = new Date().toISOString();
  let phoneChange = null;
  let matches = data.customers.filter((c) => !c.is_deleted && phoneKey(c.phone) === key);

  // (2026-12-08) Shu Telegram avval BOSHQA raqam bilan ulangan bo'lsa —
  // mijoz raqamini almashtirgan. Yangi raqam bazada hech kimda yo'q bo'lsa,
  // yangi mijoz ochilmaydi: o'sha yozuvning raqami yangilanadi va egasiga
  // "raqamini almashtirdi: eski → yangi" xabari boradi.
  const linkedBefore = data.customers.filter(
    (c) => !c.is_deleted && c.telegram_chat_id != null && String(c.telegram_chat_id) === String(chatId) && phoneKey(c.phone) !== key
  );
  if (linkedBefore.length > 0 && matches.length === 0) {
    const c = linkedBefore[0];
    phoneChange = { customer_id: c.id, name: c.full_name, old: c.phone || '', new: prettyPhone(phone) };
    if (!Array.isArray(c.phone_history)) c.phone_history = [];
    c.phone_history.push({ old: c.phone || '', new: prettyPhone(phone), at: now, via: 'telegram' });
    c.phone = prettyPhone(phone);
    matches = [c];
  } else {
    // Yangi raqam boshqa (mavjud) mijozniki — eski ulanish uziladi.
    for (const c of linkedBefore) {
      c.telegram_chat_id = null;
      c.telegram_user_id = null;
    }
  }

  let created = false;
  if (matches.length === 0) {
    const fullName = [firstName, lastName].filter(Boolean).join(' ').trim() || 'Telegram mijoz';
    const id = nextId(data, 'customers');
    const customer = {
      id,
      full_name: fullName,
      phone: prettyPhone(phone),
      note: "Telegram bot orqali qo'shildi",
      source: 'telegram',
      created_at: now,
    };
    data.customers.push(customer);
    matches = [customer];
    created = true;
  }

  for (const c of matches) {
    c.telegram_chat_id = Number(chatId);
    c.telegram_user_id = userId != null ? Number(userId) : null;
    c.telegram_username = username || null;
    c.telegram_blocked = false;
    c.telegram_blocked_at = null;
    if (!c.telegram_linked_at || created) c.telegram_linked_at = now;
  }
  return { customers: matches, created, phoneChange };
}

export function unlinkChat(data, chatId) {
  let n = 0;
  for (const c of data.customers) {
    if (c.telegram_chat_id != null && String(c.telegram_chat_id) === String(chatId)) {
      c.telegram_chat_id = null;
      c.telegram_user_id = null;
      c.telegram_unlinked_at = new Date().toISOString();
      n++;
    }
  }
  return n;
}

export function unlinkCustomer(customer) {
  customer.telegram_chat_id = null;
  customer.telegram_user_id = null;
  customer.telegram_unlinked_at = new Date().toISOString();
}

// ---------- Mijoz menyusi ----------
export const MENU_DEBT = '🧾 Qarzim';
export const MENU_PURCHASES = '🛒 Xaridlarim';
export const MENU_CONTACT = '📞 Aloqa';
// (2026-12-22) «🛍 Magazin» faqat magazin ochiq va shu mijozga ruxsat bo'lsa.
// `who` — chat raqami yoki shu chatdagi mijozlar ro'yxati.
const WEB_SHOP = '🛍 Magazin';
const shopFor = (who) => {
  const data = readData();
  return webShopOn() && shopOpenFor(data, Array.isArray(who) ? who : customersForChat(data, who));
};
export function customerMenu(who) {
  const shop = shopFor(who) ? [[{ text: WEB_SHOP, web_app: { url: shopUrl() } }]] : [];
  return {
    reply_markup: {
      keyboard: [...shop, [{ text: MENU_DEBT }, { text: MENU_PURCHASES }], [{ text: MENU_CONTACT }]],
      resize_keyboard: true,
      // (2026-12-21) Doim ochiq turmaydi: tugma bosilgach o'zi yig'iladi,
      // kerak bo'lganda yozish joyidagi ⌨️ (to'rt katak) belgisi bilan ochiladi.
      is_persistent: false,
      one_time_keyboard: true,
      input_field_placeholder: 'Menyu — ⌨️ belgisini bosing',
    },
  };
}

// (2026-12-21) Klaviatura har xabarda qayta yuborilmaydi — aks holda mijoz
// yopib qo'ygan tugmalar har xabarda yana ochilib ketadi. Faqat yangi
// (yopiladigan) klaviaturani hali olmagan mijozga BIR MARTA yuboriladi.
const menuVersion = (list) => (shopFor(list) ? 4 : 5);
export function menuFor(customers) {
  const list = (Array.isArray(customers) ? customers : [customers]).filter(Boolean);
  if (list.length > 0 && list.every((c) => c.telegram_menu_v === menuVersion(list))) return {};
  return fullMenuFor(list);
}
// /start va ulanishda — klaviatura albatta yuboriladi (va belgilab qo'yiladi).
export function fullMenuFor(customers) {
  for (const c of customers) c.telegram_menu_v = menuVersion(customers);
  return customerMenu(customers);
}

export function askPhoneKeyboard() {
  return {
    reply_markup: {
      keyboard: [[{ text: '📱 Raqamni yuborish', request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  };
}

// ---------- Mijoz uchun matnlar ----------
function saleDebt(s) {
  return Number(s.debt_remaining ?? s.debt_amount ?? 0);
}

export function customerDebtTotal(data, customerIds) {
  const ids = new Set(customerIds.map(Number));
  return (data.sales || []).filter((s) => ids.has(Number(s.customer_id))).reduce((sum, s) => sum + saleDebt(s), 0);
}

export function buildDebtText(data, customers) {
  const settings = getBotSettings(data);
  const ids = new Set(customers.map((c) => Number(c.id)));
  const today = tashkentToday();
  const debtSales = (data.sales || [])
    .filter((s) => ids.has(Number(s.customer_id)) && saleDebt(s) > 0)
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const total = debtSales.reduce((sum, s) => sum + saleDebt(s), 0);

  const lines = [`🧾 ${settings.shop_name} — qarzingiz`, ''];
  if (total <= 0) {
    lines.push("✅ Sizda hozir qarz yo'q. Rahmat!");
  } else {
    lines.push(`Jami qarz: ${money(total)}`, '');
    for (const s of debtSales) {
      const label = s.is_manual_debt ? 'Eski qarz' : `Chek #${s.id}`;
      let due = '';
      if (s.due_date) {
        if (s.due_date < today) due = `⚠️ muddati o'tgan: ${fmtDay(s.due_date)}`;
        else if (s.due_date === today) due = '⏰ muddati BUGUN';
        else due = `⏰ muddat: ${fmtDay(s.due_date)}`;
      }
      lines.push(`🔹 ${label} — ${money(saleDebt(s))}`, `      ${fmtDateTime(s.created_at).slice(0, 10)}${due ? `, ${due}` : ''}`, '');
    }
    lines.pop();
  }

  const payments = (data.debt_payments || [])
    .filter((p) => ids.has(Number(p.customer_id)))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 5);
  if (payments.length > 0) {
    lines.push('', '━━━━━━━━━━', "✅ Oxirgi to'lovlaringiz:");
    for (const p of payments) {
      lines.push('', `🔹 ${money(p.amount)} (${paymentText(data, p)})`, `      ${fmtDateTime(p.created_at)}`);
    }
  }

  // (2026-12-08) Oxirgi qaytarishlar — qarz nima uchun kamaygani ko'rinsin.
  const returns = [];
  for (const sl of data.sales || []) {
    if (!ids.has(Number(sl.customer_id))) continue;
    for (const r of sl.return_history || []) returns.push({ sale: sl, r });
  }
  returns.sort((a, b) => Date.parse(b.r.at) - Date.parse(a.r.at));
  if (returns.length > 0) {
    lines.push('', '━━━━━━━━━━', '↩️ Oxirgi qaytarishlar:');
    for (const { sale: sl, r } of returns.slice(0, 5)) {
      const how = Number(r.from_debt) > 0 ? `qarzdan −${money(r.from_debt)}` : (Number(r.refund?.naqd) + Number(r.refund?.karta)) > 0 ? `pul qaytarildi ${money(Number(r.refund.naqd) + Number(r.refund.karta))}` : `−${money(r.returnedValue)}`;
      lines.push('', `🔹 Chek #${sl.id} — ${fmtDateTime(r.at)}`);
      for (const i of r.items || []) lines.push(`      ${i.product_name} — ${qtyText(i.display_quantity ?? i.quantity)} ${i.display_unit || 'dona'}`);
      lines.push(`      (${how})`);
    }
  }
  return lines.join('\n');
}

// (2026-12-13) Bot-magazin orqali kelgan sotuv: botdagi xabarlarda mol
// narxlari ko'rsatilmaydi (boshqa do'konlar bilan solishtirmaslik uchun) —
// faqat nomi, soni va jami summa. Narxlar faqat qo'ldagi chekda bo'ladi.
function isBotSale(sale) {
  return !!(sale && sale.bot_order_id);
}

// (2026-12-21) Har mahsulot alohida blok: oldida bo'sh qator, nomi birinchi
// qatorda, soni va narxi — keyingi qatorda. Bitta uzun qatorda aralashib
// ketardi (telefonda qator o'rtasidan sinardi).
function itemBlock(name, qtyLine) {
  return ['', `🔹 ${name}`, `      ${qtyLine}`];
}

function itemLines(it, hidePrice = false) {
  const q = it.display_quantity != null ? it.display_quantity : it.quantity;
  const unit = it.display_unit || it.unit || 'dona';
  if (hidePrice) return itemBlock(it.product_name, `${qtyText(q)} ${unit}`);
  const price = it.display_unit_price != null ? it.display_unit_price : it.unit_price;
  return itemBlock(it.product_name, priceLine(q, unit, price));
}

// "1 dona — 45 000 so'm"; bir nechta bo'lsa "3 dona × 45 000 = 135 000 so'm"
function priceLine(q, unit, price) {
  if (Number(q) === 1) return `1 ${unit} — ${money(price)}`;
  return `${qtyText(q)} ${unit} × ${money(price).replace(/ so'm$/, '')} = ${money(Number(q) * Number(price))}`;
}

export function buildPurchasesText(data, customers, limit = 10) {
  const settings = getBotSettings(data);
  const ids = new Set(customers.map((c) => Number(c.id)));
  const sales = (data.sales || [])
    .filter((s) => ids.has(Number(s.customer_id)) && !s.is_manual_debt)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const lines = [`🛒 ${settings.shop_name} — xaridlaringiz`, ''];
  if (sales.length === 0) {
    lines.push("Hozircha xarid yo'q.");
    return lines.join('\n');
  }
  // Xulosa: shu oy (Toshkent vaqti bo'yicha) va butun davr.
  const thisMonth = tashkentToday().slice(0, 7);
  const monthSales = sales.filter((s) => tashkent(s.created_at).toISOString().slice(0, 7) === thisMonth);
  const sumOf = (list) => list.reduce((sum, s) => sum + Number(s.total_amount || 0), 0);
  lines.push(`📆 Bu oy: ${monthSales.length} ta chek — ${money(sumOf(monthSales))}`);
  lines.push(`🧮 Jami: ${sales.length} ta chek — ${money(sumOf(sales))}`);
  lines.push('', `Oxirgi ${Math.min(limit, sales.length)} ta xarid:`, '');
  for (const s of sales.slice(0, limit)) {
    const items = (data.sale_items || []).filter((it) => Number(it.sale_id) === Number(s.id));
    const method = s.payment_status === 'pending' ? "to'lov kutilmoqda" : payTypeText(data, s, METHOD_LABEL);
    lines.push('━━━━━━━━━━', `📅 Chek #${s.id} — ${fmtDateTime(s.created_at)}`);
    for (const it of items) lines.push(...itemLines(it, isBotSale(s)));
    if (items.length === 0) lines.push('(mahsulotlar qaytarilgan)');
    lines.push('', `💰 Jami: ${money(s.total_amount)}${method ? ` (${method})` : ''}`);
    if (saleDebt(s) > 0) lines.push(`📒 Qarz qoldig'i: ${money(saleDebt(s))}`);
    lines.push('');
  }
  if (sales.length > limit) lines.push(`… va yana ${sales.length - limit} ta oldingi xarid`);
  return lines.join('\n').trim();
}

export function buildContactText(data) {
  const s = getBotSettings(data);
  const lines = [`📞 ${s.shop_name} — aloqa`, ''];
  if (s.contact_phone) lines.push(`Telefon: ${s.contact_phone}`);
  if (s.contact_telegram) lines.push(`Telegram: ${s.contact_telegram}`);
  if (s.channel_url) lines.push('', `📢 Yangiliklar kanali: ${s.channel_url}`);
  lines.push('', "Shikoyat va takliflaringizni yuqoridagi aloqa orqali yuboring — albatta ko'rib chiqamiz.");
  return lines.join('\n');
}

// ---------- Xabar yuborish (bloklanganini aniqlash bilan) ----------
export function isBlockedError(err) {
  const m = String(err && err.message || '').toLowerCase();
  return m.includes('blocked') || m.includes('deactivated') || m.includes('chat not found') || m.includes('forbidden');
}

// Egasiga (TELEGRAM_OWNER_IDS) xabar. Xato bo'lsa — jim o'tamiz.
export async function notifyOwners(text, extra = {}) {
  addNotice(text);
  let sent = 0;
  for (const ownerId of getOwnerIds()) {
    try {
      await sendMessage(ownerId, text, extra);
      sent++;
    } catch (err) {
      console.log(`⚠️ Telegram: egaga (${ownerId}) xabar yuborilmadi: ${err.message}`);
    }
  }
  return sent;
}

function customerLabel(c) {
  return `${c.full_name || 'Mijoz'}${c.phone ? ` (${c.phone})` : ''}`;
}

// Bitta mijozga xabar. Mijoz botni bloklagan/o'chirgan bo'lsa — belgilab
// qo'yamiz (Mijozlarda qizil "📵 Bot o'chirgan" belgisi), keyingi safar
// unga urinmaymiz (u /start bosib qaytsa, qayta ochiladi). `context` berilsa
// (qaysi chek/nasiya xabari edi) — egasiga "xabar yetmadi" ogohlantirishi
// boradi, shunda u mijozga boshqa yo'l bilan (telefon) yetkazadi.
async function sendToCustomer(customer, text, extra = {}, context = '') {
  try {
    await sendMessage(customer.telegram_chat_id, text, extra);
    return true;
  } catch (err) {
    if (extra.reply_markup) delete customer.telegram_menu_v;
    if (isBlockedError(err)) {
      customer.telegram_blocked = true;
      customer.telegram_blocked_at = new Date().toISOString();
      if (context) {
        await notifyOwners(
          `📵 Xabar yetmadi: ${customerLabel(customer)} botni o'chirgan yoki bloklagan.\n\nYetmagan xabar: ${context}\n\nIltimos, mijozga telefon orqali yetkazing. Mijoz /start bossa, bot qayta ulanadi.`
        );
      }
    }
    console.log(`⚠️ Telegram: mijoz #${customer.id} ga xabar yuborilmadi: ${err.message}`);
    return false;
  }
}

export { sendToCustomer };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Bir xil chatga ulangan bir nechta mijoz (bir raqam) bo'lsa, xabar bir
// marta boradi.
function uniqueByChat(customers) {
  const seen = new Set();
  const out = [];
  for (const c of customers) {
    const key = String(c.telegram_chat_id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

export function linkedCustomers(data) {
  return uniqueByChat((data.customers || []).filter(isLinked));
}

// ---------- Avtomatik xabarlar (sotuv / to'lov) ----------
// Asosiy so'rov javobini kutdirmaslik uchun "keyin" ishga tushiriladi.
export function notifyLater(fn) {
  if (!isConfigured()) return;
  setImmediate(() => {
    Promise.resolve()
      .then(fn)
      .catch((err) => console.log(`⚠️ Telegram xabarnoma xatosi: ${err.message}`));
  });
}

export async function notifySale(saleId, { moved = false } = {}) {
  const data = readData();
  const settings = getBotSettings(data);
  if (!settings.notify_sales) return;
  const sale = data.sales.find((s) => Number(s.id) === Number(saleId));
  if (!sale || !sale.customer_id || sale.payment_status === 'pending') return;
  const customer = data.customers.find((c) => Number(c.id) === Number(sale.customer_id));
  if (!isLinked(customer)) return;

  const items = (data.sale_items || []).filter((it) => Number(it.sale_id) === Number(sale.id));
  const lines = [`🛒 ${settings.shop_name} — xaridingiz uchun rahmat!`, '', `Chek #${sale.id}, ${fmtDateTime(sale.created_at)}`];
  if (moved) lines.push("Bu chek sizning xaridlaringizga qo'shildi.");
  for (const it of items) lines.push(...itemLines(it, isBotSale(sale)));
  lines.push('');
  if (Number(sale.discount_amount || 0) > 0) lines.push(`Chegirma: ${money(sale.discount_amount)}`);
  lines.push(`Jami: ${money(sale.total_amount)}`);
  const paidParts = [];
  if (Number(sale.paid_naqd || 0) > 0) paidParts.push(`naqd ${money(sale.paid_naqd)}`);
  for (const p of cardParts(data, sale)) paidParts.push(`${partText(p)} ${money(p.amount)}`);
  if (paidParts.length > 0) lines.push(`To'landi: ${paidParts.join(', ')}`);
  if (Number(sale.debt_amount || 0) > 0) {
    lines.push(`Nasiyaga: ${money(sale.debt_amount)}${sale.due_date ? ` (muddat: ${fmtDay(sale.due_date)})` : ''}`);
  }
  const total = customerDebtTotal(data, [customer.id]);
  if (total > 0) lines.push('', `Umumiy qarzingiz: ${money(total)}`);

  const ctx = `Chek #${sale.id} (${money(sale.total_amount)}${Number(sale.debt_amount || 0) > 0 ? `, nasiya ${money(sale.debt_amount)}` : ''})`;
  const ok = await sendToCustomer(customer, clip(lines.join('\n')), menuFor(customer), ctx);
  if (!ok) writeData(data);
}

// (2026-12-24) Chek adashib shu mijozga yozilgan edi — boshqasiga o'tdi. Kimga o'tgani aytilmaydi.
export async function notifySaleMovedAway(saleId, customerId) {
  const data = readData();
  const settings = getBotSettings(data);
  if (!settings.notify_sales) return;
  const sale = data.sales.find((s) => Number(s.id) === Number(saleId));
  const customer = data.customers.find((c) => Number(c.id) === Number(customerId));
  if (!sale || !isLinked(customer)) return;
  const text = `✏️ ${settings.shop_name} — tuzatish\n\nChek #${sale.id} (${fmtDateTime(sale.created_at)}, ${money(sale.total_amount)}) sizga adashib yozilgan ekan, xaridlaringizdan olib tashlandi. Uzr so'raymiz.`;
  const ok = await sendToCustomer(customer, text, menuFor(customer), `tuzatish — Chek #${sale.id}`);
  if (!ok) writeData(data);
}

// (2026-12-30) Chekning to'lov turi to'g'rilandi: mijoz qarzini to'g'ri bilsin.
export async function notifySalePayment(saleId) {
  const data = readData();
  const settings = getBotSettings(data);
  if (!settings.notify_sales) return;
  const sale = data.sales.find((s) => Number(s.id) === Number(saleId));
  const customer = sale && data.customers.find((c) => Number(c.id) === Number(sale.customer_id));
  if (!isLinked(customer)) return;
  const lines = [`✏️ ${settings.shop_name}: chekingiz to'lovi to'g'rilandi`, '', `Chek #${sale.id}, ${fmtDateTime(sale.created_at)}`, `Jami: ${money(sale.total_amount)}`];
  const paid = [Number(sale.paid_naqd || 0) > 0 ? `naqd ${money(sale.paid_naqd)}` : '', ...cardParts(data, sale).map((p) => `${partText(p)} ${money(p.amount)}`)].filter(Boolean);
  if (paid.length) lines.push(`To'landi: ${paid.join(', ')}`);
  if (Number(sale.debt_amount || 0) > 0) lines.push(`Nasiyaga: ${money(sale.debt_amount)}${sale.due_date ? ` (muddat: ${fmtDay(sale.due_date)})` : ''}`);
  const total = customerDebtTotal(data, [customer.id]);
  lines.push('', total > 0 ? `Umumiy qarzingiz: ${money(total)}` : "Qarzingiz yo'q.");
  const ok = await sendToCustomer(customer, lines.join('\n'), menuFor(customer), `to'lov to'g'rilandi, Chek #${sale.id}`);
  if (!ok) writeData(data);
}

export async function notifyPayment(paymentId) {
  const data = readData();
  const settings = getBotSettings(data);
  if (!settings.notify_payments) return;
  const payment = (data.debt_payments || []).find((p) => Number(p.id) === Number(paymentId));
  if (!payment) return;
  const customer = data.customers.find((c) => Number(c.id) === Number(payment.customer_id));
  if (!isLinked(customer)) return;
  const left = customerDebtTotal(data, [customer.id]);
  const text = [
    `✅ ${settings.shop_name} — to'lovingiz qabul qilindi`,
    '',
    `${money(payment.amount)} (${paymentText(data, payment)}), ${fmtDateTime(payment.created_at)}`,
    left > 0 ? `Qolgan qarzingiz: ${money(left)}` : "🎉 Qarzingiz to'liq yopildi!",
    '',
    'Rahmat!',
  ].join('\n');
  const ok = await sendToCustomer(customer, text, menuFor(customer), `qarz to'lovi qabul qilindi — ${money(payment.amount)}`);
  if (!ok) writeData(data);
}

// (2026-12-08) Eski qarz (Posway'dan oldingi) kiritildi — mijozga xabar.
export async function notifyOldDebt(saleId) {
  const data = readData();
  const settings = getBotSettings(data);
  const sale = data.sales.find((s) => Number(s.id) === Number(saleId));
  if (!sale || !sale.customer_id) return;
  const customer = data.customers.find((c) => Number(c.id) === Number(sale.customer_id));
  if (!isLinked(customer)) return;
  const total = customerDebtTotal(data, [customer.id]);
  const lines = [
    `📒 ${settings.shop_name} — eski qarzingiz yozildi`,
    '',
    `Eski qarz: ${money(sale.total_amount)}${sale.due_date ? ` (muddat: ${fmtDay(sale.due_date)})` : ''}`,
  ];
  if (sale.note && sale.note !== 'Ilovadan oldingi eski qarz') lines.push(`Izoh: ${sale.note}`);
  lines.push('', `Umumiy qarzingiz: ${money(total)}`, '', "Bundan keyingi xaridlar va to'lovlaringiz ham shu yerda ko'rinib boradi («🧾 Qarzim»).");
  if (settings.contact_phone || settings.contact_telegram) {
    lines.push('', `Savol bo'lsa: ${[settings.contact_phone, settings.contact_telegram].filter(Boolean).join(' / ')}`);
  }
  const ok = await sendToCustomer(customer, lines.join('\n'), menuFor(customer), `eski qarz yozildi — ${money(sale.total_amount)}`);
  if (!ok) writeData(data);
}

export async function notifyOldDebtDeleted(record) {
  const data = readData();
  const settings = getBotSettings(data);
  const customer = data.customers.find((c) => Number(c.id) === Number(record.customer_id));
  if (!isLinked(customer)) return;
  const total = customerDebtTotal(data, [customer.id]);
  const text = [
    `✏️ ${settings.shop_name} — tuzatish`,
    '',
    `Xato yozilgan eski qarz (${money(record.total_amount)}) bekor qilindi.`,
    total > 0 ? `Umumiy qarzingiz: ${money(total)}` : "Hozir sizda qarz yo'q.",
  ].join('\n');
  const ok = await sendToCustomer(customer, text, menuFor(customer), `eski qarz bekor qilindi — ${money(record.total_amount)}`);
  if (!ok) writeData(data);
}

// (2026-12-08) Qaytarish (to'liq/qisman) yoki "qarzni yopish" — mijozga
// botda batafsil: qaysi chek, nima qaytdi (narxi bilan), summa qanchadan
// qanchaga tushdi, qarzdan ayirildimi yoki pul qaytarib berildimi.
export function buildReturnLines(sale, r) {
  const lines = [];
  for (const i of r.items || []) {
    const q = i.display_quantity != null ? i.display_quantity : i.quantity;
    const unit = i.display_unit || 'dona';
    const sum = i.line_total != null ? i.line_total : i.unit_price != null ? Number(q) * Number(i.unit_price) : null;
    lines.push(...itemBlock(i.product_name, `${qtyText(q)} ${unit}${sum != null ? ` — ${money(sum)}` : ''}`));
  }
  lines.push('');
  if (Number(r.discountShare) > 0) lines.push(`Chegirma ulushi: −${money(r.discountShare)}`);
  lines.push(`Qaytgan summa: ${money(r.returnedValue)}`);
  if (r.total_before != null) lines.push(`Chek: ${money(r.total_before)} → ${money(r.total_after)}`);
  if (Number(r.from_debt) > 0) lines.push(`📒 Qarzingizdan ayirildi: ${money(r.from_debt)}`);
  if (Number(r.refund?.naqd) > 0) lines.push(`💵 Sizga naqd qaytarildi: ${money(r.refund.naqd)}`);
  if (Number(r.refund?.karta) > 0) lines.push(`💳 Kartangizga qaytarildi: ${money(r.refund.karta)}`);
  return lines;
}

export async function notifyReturn(saleId) {
  const data = readData();
  const settings = getBotSettings(data);
  if (!settings.notify_sales) return;
  const sale = data.sales.find((s) => Number(s.id) === Number(saleId));
  if (!sale || !sale.customer_id) return;
  const r = Array.isArray(sale.return_history) ? sale.return_history[sale.return_history.length - 1] : null;
  if (!r) return;
  const customer = data.customers.find((c) => Number(c.id) === Number(sale.customer_id));
  if (!isLinked(customer)) return;
  const head = r.kind === 'full_return' ? 'chek to\'liq qaytarildi' : r.kind === 'close_debt' ? 'qarz yopildi, mahsulot qaytarib olindi' : 'mahsulot qaytarildi';
  const lines = [`↩️ ${settings.shop_name} — ${head}`, '', `Chek #${sale.id}, ${fmtDateTime(sale.created_at)}`, `Qaytarildi: ${fmtDateTime(r.at)}`];
  lines.push(...buildReturnLines(sale, r));
  const total = customerDebtTotal(data, [customer.id]);
  lines.push('', total > 0 ? `Umumiy qarzingiz: ${money(total)}` : "Hozir sizda qarz yo'q.");
  const ok = await sendToCustomer(customer, clip(lines.join('\n')), menuFor(customer), `qaytarish — Chek #${sale.id}, −${money(r.returnedValue)}`);
  if (!ok) writeData(data);
}

// (2026-12-07) Dastavka: mol yo'lga chiqqanda va to'lov belgilangandan
// keyin botga ulangan mijozga xabar.
// (2026-12-08) "Yo'lga chiqdi" xabari ostida to'lov usuli tugmalari:
// 💵 Naqd / 💳 Karta (QR) / 📒 Nasiya — tanlov lib/deliveryBot.js'da.
// To'lov belgilangach — mijozga YAKUNIY HISOB: nima qaytdi, qaysi narx
// o'zgardi, chegirma, "dastlab → hisoblandi", naqd/karta/nasiya.
export function deliveryPayKeyboard(saleId) {
  return {
    reply_markup: {
      inline_keyboard: [
        [{ text: '💵 Naqd', callback_data: `dp:${saleId}:naqd` }, { text: '💳 Karta (QR)', callback_data: `dp:${saleId}:karta` }],
        [{ text: '📒 Nasiya', callback_data: `dp:${saleId}:nasiya` }],
      ],
    },
  };
}

export function buildSettledText(data, sale) {
  const settings = getBotSettings(data);
  const st = sale.settlement || {};
  const adj = st.adjustment || null;
  const items = (data.sale_items || []).filter((it) => Number(it.sale_id) === Number(sale.id));
  const isPickup = sale.delivery && sale.delivery.type === 'olib_ketish';
  const lines = [`✅ ${settings.shop_name} — ${isPickup ? 'buyurtmangizni olib ketdingiz' : 'buyurtmangiz yetkazildi'}`, '', `Chek #${sale.id} — yakuniy hisob:`];

  if (adj) {
    const beforeById = new Map((adj.before.items || []).map((b) => [Number(b.id), b]));
    for (const a of adj.after.items || []) {
      const b = beforeById.get(Number(a.id)) || {};
      if (Number(a.display_quantity) > 0) {
        lines.push(...itemBlock(a.product_name, isBotSale(sale)
          ? `${qtyText(a.display_quantity)} ${a.display_unit}`
          : priceLine(a.display_quantity, a.display_unit, a.display_unit_price)));
      } else {
        lines.push('', `🔹 ${a.product_name}`);
      }
      if (Number(a.returned_display_quantity) > 0) {
        lines.push(`      ↩️ qaytdi: ${qtyText(a.returned_display_quantity)} ${a.display_unit}${Number(a.display_quantity) <= 0 ? ' (hammasi)' : ''}`);
      }
      if (!isBotSale(sale) && b.display_unit_price != null && Math.abs(Number(b.display_unit_price) - Number(a.display_unit_price)) > 0.5) {
        lines.push(`      ✏️ narx o'zgardi: ${money(b.display_unit_price)} → ${money(a.display_unit_price)}`);
      }
    }
    lines.push('');
    if (Number(adj.after.discount || 0) > 0 || Number(adj.before.discount || 0) > 0) {
      lines.push(`Chegirma: ${Number(adj.before.discount || 0) !== Number(adj.after.discount || 0) ? `${money(adj.before.discount)} → ` : ''}${money(adj.after.discount)}`);
    }
    lines.push(`Dastlab: ${money(adj.before.total)}`, `Hisoblandi: ${money(adj.after.total)}`);
  } else {
    for (const it of items) lines.push(...itemLines(it, isBotSale(sale)));
    lines.push('');
    if (Number(sale.discount_amount || 0) > 0) lines.push(`Chegirma: ${money(sale.discount_amount)}`);
    lines.push(`Jami: ${money(sale.total_amount)}`);
  }

  lines.push('');
  if (Number(st.naqd || 0) > 0) lines.push(`💵 Naqd: ${money(st.naqd)}`);
  for (const p of cardParts(data, { qr: st.qr }, st.karta)) lines.push(`${p.key === 'karta' ? '💳' : '📱'} ${p.name}: ${money(p.amount)}`);
  if (Number(st.nasiya || 0) > 0) {
    lines.push(`📒 Nasiya: ${money(st.nasiya)}${sale.due_date ? ` (muddat: ${fmtDay(sale.due_date)})` : ''}`);
  }
  return lines;
}

export async function notifyDelivery(saleId, stage) {
  const data = readData();
  const settings = getBotSettings(data);
  if (!settings.notify_sales) return;
  const sale = data.sales.find((s) => Number(s.id) === Number(saleId));
  if (!sale || !sale.customer_id) return;
  const customer = data.customers.find((c) => Number(c.id) === Number(sale.customer_id));
  if (!isLinked(customer)) return;
  const d = sale.delivery || {};
  const items = (data.sale_items || []).filter((it) => Number(it.sale_id) === Number(sale.id));

  let lines = [];
  let extra = menuFor(customer);
  let ctx;
  if (stage === 'sent' && d.type === 'olib_ketish') {
    // (2026-12-13) Bot buyurtmasi: mol yig'ib qo'yildi, mijoz o'zi oladi.
    lines.push(`📦 ${settings.shop_name} — buyurtmangiz yig'ib qo'yildi!`, '', `Chek #${sale.id}`);
    for (const it of items) lines.push(...itemLines(it, isBotSale(sale)));
    lines.push('');
    if (Number(sale.discount_amount || 0) > 0) lines.push(`Chegirma: ${money(sale.discount_amount)}`);
    lines.push(`Jami: ${money(sale.total_amount)}`);
    const t = d.ready_at ? new Date(Date.parse(d.ready_at) + TASHKENT_OFFSET_MS) : null;
    if (t) lines.push('', `🏪 Do'konga kelib olib keting: ${p2(t.getUTCDate())}.${p2(t.getUTCMonth() + 1)} soat ${p2(t.getUTCHours())}:${p2(t.getUTCMinutes())}`);
    lines.push("To'lov do'konda: naqd, karta yoki nasiya.");
    ctx = `buyurtma yig'ib qo'yildi — Chek #${sale.id}, ${money(sale.total_amount)}`;
  } else if (stage === 'sent') {
    lines.push(`🚚 ${settings.shop_name} — buyurtmangiz yo'lga chiqdi!`, '', `Chek #${sale.id}, ${fmtDateTime(sale.created_at)}`);
    for (const it of items) lines.push(...itemLines(it, isBotSale(sale)));
    lines.push('');
    if (Number(sale.discount_amount || 0) > 0) lines.push(`Chegirma: ${money(sale.discount_amount)}`);
    lines.push(`Jami: ${money(sale.total_amount)}`);
    if (d.address) lines.push(`📍 Manzil: ${d.address}`);
    if (d.courier_name) lines.push(`🚗 Kuryer: ${d.courier_name}`);
    if (sale.payment_status === 'pending') {
      lines.push('', "💰 Qanday to'laysiz? Pastdagi tugmalardan birini tanlang 👇");
      if (extra.reply_markup) delete customer.telegram_menu_v; // klaviatura bu safar ketmadi
      extra = deliveryPayKeyboard(sale.id);
    }
    ctx = `dastavka yo'lga chiqdi — Chek #${sale.id}, ${money(sale.total_amount)}`;
  } else {
    lines = buildSettledText(data, sale);
    const total = customerDebtTotal(data, [customer.id]);
    if (total > 0) lines.push('', `Umumiy qarzingiz: ${money(total)}`);
    lines.push('', 'Xaridingiz uchun rahmat!');
    ctx = `dastavka yakuniy hisobi — Chek #${sale.id}, ${money(sale.total_amount)}${Number(sale.settlement?.nasiya || 0) > 0 ? `, nasiya ${money(sale.settlement.nasiya)}` : ''}`;
  }
  const ok = await sendToCustomer(customer, clip(lines.join('\n')), extra, ctx);
  if (!ok) writeData(data);
}

// (2026-12-08) Yo'ldagi dastavka bekor qilindi (chek «Qaytarish» orqali
// to'liq qaytarildi) yoki undan mol qaytdi.
export async function notifyDeliveryCancelled(snapshot, partialSummary = null) {
  const data = readData();
  const settings = getBotSettings(data);
  if (!settings.notify_sales) return;
  const customer = data.customers.find((c) => Number(c.id) === Number(snapshot.customer_id));
  if (!isLinked(customer)) return;
  const lines = [];
  if (!partialSummary) {
    lines.push(`❌ ${settings.shop_name} — buyurtmangiz bekor qilindi`, '', `Chek #${snapshot.id} (${money(snapshot.total_amount)}) bekor qilindi. Siz hech narsa to'lamaysiz.`);
  } else {
    lines.push(`↩️ ${settings.shop_name} — buyurtmangizdan mahsulot qaytdi`, '', `Chek #${snapshot.id}:`);
    for (const r of partialSummary) lines.push(...itemBlock(r.product_name, `${qtyText(r.quantity)} dona qaytdi`));
    const sale = data.sales.find((s) => Number(s.id) === Number(snapshot.id));
    if (sale) lines.push('', `Yangi summa: ${money(sale.total_amount)}`);
  }
  if (settings.contact_phone || settings.contact_telegram) {
    lines.push('', `Savol bo'lsa: ${[settings.contact_phone, settings.contact_telegram].filter(Boolean).join(' / ')}`);
  }
  const ok = await sendToCustomer(customer, lines.join('\n'), menuFor(customer), `dastavka bekor qilindi — Chek #${snapshot.id}`);
  if (!ok) writeData(data);
}

// ---------- Hammaga xabar (yangilik) ----------
export async function broadcast(text) {
  const data = readData();
  const targets = linkedCustomers(data);
  let sent = 0;
  let failed = 0;
  for (const c of targets) {
    const ok = await sendToCustomer(c, text, menuFor(c));
    if (ok) sent++;
    else failed++;
    await sleep(60); // Telegram cheklovi: sekundiga ~30 xabardan oshmasin
  }
  if (!data.meta) data.meta = {};
  data.meta.lastBroadcastAt = new Date().toISOString();
  data.meta.lastBroadcastResult = { sent, failed };
  writeData(data);
  return { sent, failed, total: targets.length };
}

// Egasi yozgan xabarni (matn/rasm/video/ovoz/fayl) hamma ulangan mijozga
// nusxalab yuboradi.
export async function broadcastCopy(fromChatId, messageId) {
  const data = readData();
  const targets = linkedCustomers(data);
  let sent = 0;
  let failed = 0;
  for (const c of targets) {
    try {
      await copyMessage(c.telegram_chat_id, fromChatId, messageId, menuFor(c));
      sent++;
    } catch (err) {
      if (isBlockedError(err)) {
        c.telegram_blocked = true;
        c.telegram_blocked_at = new Date().toISOString();
      }
      console.log(`⚠️ Telegram: mijoz #${c.id} ga nusxa yuborilmadi: ${err.message}`);
      failed++;
    }
    await sleep(60);
  }
  if (!data.meta) data.meta = {};
  data.meta.lastBroadcastAt = new Date().toISOString();
  data.meta.lastBroadcastResult = { sent, failed };
  writeData(data);
  return { sent, failed, total: targets.length };
}

// ---------- Tayyor yangilik matnlari (har safar navbatdagisi) ----------
// {dokon}, {kanal}, {telefon}, {telegram} — sozlamalardagi qiymat bilan
// almashtiriladi. Egasi tugmani bosganda navbatdagi matn tanlanadi, shunda
// mijozlar bir xil xabarni qayta-qayta ko'rmaydi.
export const NEWS_TEMPLATES = [
  "🆕 {dokon} do'koniga yangi mahsulotlar keldi!\n\nBatafsil kanalimizda: {kanal}\n\nSavollar bo'lsa: {telefon}",
  "🚗 Avtomobilingiz uchun kerakli ehtiyot qismlar {dokon} da!\n\nYangi kelgan mahsulotlar kanalda: {kanal}\nBuyurtma va savollar: {telegram}",
  "📦 Omborimiz yangilandi — original va sifatli ehtiyot qismlar.\n\nKo'rish uchun kanalimizga kiring: {kanal}\n📞 {telefon}",
  "🔧 Kerakli detalni topolmayapsizmi? Bizga yozing — topib beramiz!\n\n{telegram}\n📞 {telefon}\n\nYangiliklar: {kanal}",
  "✨ {dokon} — ishonchli ehtiyot qismlar va halol narx.\n\nYangi kelganlarni kanalda kuzatib boring: {kanal}",
  "🛠 Mashinangizga g'amxo'rlik — vaqtida almashtirilgan detal.\n\nNimadir kerak bo'lsa, {dokon} xizmatingizda: {telefon}\nKanal: {kanal}",
  "🆕 Yangi partiya keldi! Narxlar va rasmlar kanalimizda: {kanal}\n\nOldindan bron qilish: {telegram}",
  "🤝 Bizni tanlaganingiz uchun rahmat!\n\n{dokon} da yangiliklar ko'p — kanalga qo'shiling: {kanal}\nTaklif va shikoyatlar: {telefon}",
];

export function nextNewsTemplate(data, step = true) {
  if (!data.meta) data.meta = {};
  const idx = Number(data.meta.news_rotation || 0) % NEWS_TEMPLATES.length;
  if (step) data.meta.news_rotation = (idx + 1) % NEWS_TEMPLATES.length;
  return { index: idx, template: NEWS_TEMPLATES[idx] };
}

// ---------- Har kungi ertalabki ish (tashqi cron orqali) ----------
// 1) "Xayrli tong" (yoqilgan bo'lsa) — har bir ulangan mijozga.
// 2) Qarz eslatmasi (yoqilgan bo'lsa):
//    - muddati BUGUN yoki ERTAGA tugaydigan qarz — bir marta;
//    - muddati O'TGAN qarz — har 3 kunda bir marta (bezor qilmaslik uchun).
const OVERDUE_REPEAT_DAYS = 3;

export function buildReminderText(data, customer, debtSales, today) {
  const settings = getBotSettings(data);
  const total = customerDebtTotal(data, [customer.id]);
  const lines = [`🔔 ${settings.shop_name} — qarz eslatmasi`, ''];
  for (const s of debtSales) {
    const label = s.is_manual_debt ? 'Eski qarz' : `Chek #${s.id}`;
    let when;
    if (s.due_date < today) when = `muddati ${fmtDay(s.due_date)} da o'tgan`;
    else if (s.due_date === today) when = 'muddati BUGUN tugaydi';
    else when = `muddati ertaga (${fmtDay(s.due_date)}) tugaydi`;
    lines.push(`🔹 ${label} — ${money(saleDebt(s))}`, `      ${when}`, '');
  }
  lines.push(`Jami qarzingiz: ${money(total)}`, '', "Iltimos, imkon qadar o'z vaqtida to'lang. Savollar bo'lsa:");
  if (settings.contact_phone) lines.push(settings.contact_phone);
  if (settings.contact_telegram) lines.push(settings.contact_telegram);
  return clip(lines.join('\n'));
}

// ---------- (2026-12-22) Botga ulanmagan qarzdorlar — Posway'dagi bildirishnoma ----------
// Bot eslata olmaydigan mijozlar (ulanmagan yoki botni bloklagan): muddati
// ertaga, bugun yoki o'tgan. Eng ko'p kechikkani tepada.
export function unlinkedDueDebts(data) {
  const today = tashkentToday();
  const tomorrow = addDays(today, 1);
  const byId = new Map((data.customers || []).filter((c) => !c.is_deleted && !isLinked(c)).map((c) => [Number(c.id), c]));
  const rows = new Map();
  for (const s of data.sales || []) {
    const c = byId.get(Number(s.customer_id));
    if (!c || !s.due_date || s.due_date > tomorrow || saleDebt(s) <= 0) continue;
    const r = rows.get(c.id) || { customer_id: c.id, name: c.full_name, phone: c.phone || '', blocked: !!c.telegram_blocked, amount: 0, due: s.due_date };
    r.amount += saleDebt(s);
    if (s.due_date < r.due) r.due = s.due_date;
    rows.set(c.id, r);
  }
  return [...rows.values()].map((r) => ({ ...r, late: Math.round((Date.parse(today) - Date.parse(r.due)) / 86400000) }))
    .sort((a, b) => b.late - a.late || b.amount - a.amount);
}

export async function runDaily() {
  const data = readData();
  const settings = getBotSettings(data);
  const today = tashkentToday();
  const tomorrow = addDays(today, 1);
  const result = { greetings: 0, reminders: 0, failed: 0 };

  const targets = linkedCustomers(data);
  for (const c of targets) {
    const chatCustomers = customersForChat(data, c.telegram_chat_id);

    // Eslatiladigan qarzlar (oldindan) — xabar yetmasa egasi bilsin.
    let due = [];
    if (settings.reminders_enabled) {
      const ids = new Set(chatCustomers.map((x) => Number(x.id)));
      const now = Date.now();
      due = (data.sales || []).filter((s) => {
        if (!ids.has(Number(s.customer_id)) || saleDebt(s) <= 0 || !s.due_date) return false;
        if (s.due_date < today) {
          const last = s.tg_overdue_reminder_at ? Date.parse(s.tg_overdue_reminder_at) : 0;
          return (now - last) / 86400000 >= OVERDUE_REPEAT_DAYS - 0.1;
        }
        // Muddat keyin o'zgartirilsa, yangi muddat uchun yana eslatiladi.
        if (s.due_date <= tomorrow) return s.tg_due_reminder_for !== s.due_date;
        return false;
      }).sort((a, b) => (a.due_date < b.due_date ? -1 : 1));
    }
    const dueCtx = due.length > 0
      ? `qarz eslatmasi — ${due.map((s) => `${s.is_manual_debt ? 'Eski qarz' : `Chek #${s.id}`}: ${money(saleDebt(s))}, muddat ${fmtDay(s.due_date)}`).join('; ')}`
      : '';

    // Bir nechta filialda yozilgan mijozga salom bittasidan boradi (qarz eslatmasi — har biridan).
    if (settings.greeting_enabled && settings.greeting_text && linkedBranchIds(c.telegram_chat_id)[0] === currentBranchId()) {
      const ok = await sendToCustomer(c, fillTemplate(settings.greeting_text, settings, c), menuFor(c), dueCtx);
      if (ok) result.greetings++;
      else {
        result.failed++;
        continue; // bloklagan bo'lsa eslatmaga ham urinmaymiz
      }
      await sleep(60);
    }

    if (due.length > 0) {
      const ok = await sendToCustomer(c, buildReminderText(data, c, due, today), menuFor(c), dueCtx);
      if (ok) {
        const stamp = new Date().toISOString();
        for (const s of due) {
          if (s.due_date < today) s.tg_overdue_reminder_at = stamp;
          else {
            s.tg_due_reminder_at = stamp;
            s.tg_due_reminder_for = s.due_date;
          }
        }
        result.reminders++;
      } else result.failed++;
      await sleep(60);
    }
  }

  if (!data.meta) data.meta = {};
  data.meta.lastDailyDay = today;
  data.meta.lastDailyAt = new Date().toISOString();
  data.meta.lastDailyResult = result;
  writeData(data);
  return result;
}

// (2026-12-21) EGASI MIJOZGA BOT ORQALI XABAR — Posway → Mijozlar → «✉️ Botga xabar».
// Tayyor matn: qarz muddati o'tgan mijozga eslatma (o'zgartirish mumkin).
export function overdueDebtTemplate(data, customer) {
  const settings = getBotSettings(data);
  const ids = new Set([Number(customer.id)]);
  const today = tashkentToday();
  const debtSales = (data.sales || []).filter((s) => ids.has(Number(s.customer_id)) && saleDebt(s) > 0);
  const total = debtSales.reduce((sum, s) => sum + saleDebt(s), 0);
  const overdue = debtSales.filter((s) => s.due_date && s.due_date < today);
  const overdueSum = overdue.reduce((sum, s) => sum + saleDebt(s), 0);
  const oldest = overdue.map((s) => s.due_date).sort()[0];
  const firstName = String(customer.full_name || '').trim().split(/\s+/)[0] || 'hurmatli mijoz';
  const lines = [`Assalomu alaykum, ${firstName}!`, ''];
  if (overdueSum > 0) {
    lines.push(`${settings.shop_name}dan eslatma: ${money(overdueSum)} qarzingizning to'lov muddati ${fmtDay(oldest)} da o'tib ketdi.`);
    if (total > overdueSum) lines.push(`Jami qarzingiz: ${money(total)}.`);
    lines.push('', "Iltimos, qarzni imkon qadar tezroq to'lab bering. Qachon to'lay olishingizni bizga aytib qo'ysangiz, xursand bo'lamiz.");
  } else if (total > 0) {
    lines.push(`${settings.shop_name}dan eslatma: jami qarzingiz ${money(total)}.`, '', "Iltimos, to'lov muddatini unutmang.");
  } else {
    lines.push(`${settings.shop_name}dan xabar.`);
  }
  const contact = [settings.contact_phone, settings.contact_telegram].filter(Boolean).join(' yoki ');
  if (contact) lines.push('', `Savollar bo'lsa: ${contact}`);
  lines.push('', 'Hurmat bilan, ' + settings.shop_name);
  return { text: lines.join('\n'), total, overdue: overdueSum, oldest_due: oldest || null };
}

export async function sendOwnerMessage(customer, { text = '', media = null }) {
  if (!isLinked(customer)) throw new Error(customer.telegram_blocked ? "Mijoz botni o'chirgan — xabar bormaydi" : 'Mijoz botga ulanmagan — xabar bormaydi');
  const { sendMediaFile } = await import('./telegram.js');
  try {
    if (media) {
      const caption = text.length <= 1000 ? text : '';
      await sendMediaFile(customer.telegram_chat_id, media.kind, media, caption);
      if (text && !caption) await sendMessage(customer.telegram_chat_id, text);
    } else {
      await sendMessage(customer.telegram_chat_id, text);
    }
    return true;
  } catch (err) {
    if (isBlockedError(err)) {
      customer.telegram_blocked = true;
      customer.telegram_blocked_at = new Date().toISOString();
      throw new Error("Mijoz botni o'chirgan yoki bloklagan — xabar bormadi");
    }
    throw err;
  }
}

// (2026-12-21) Egasi BOTNING O'ZIDAN bitta mijozga xabar: u yozgan narsa
// (matn, rasm, video, ovozli...) xuddi o'zidek nusxalanadi.
export async function sendOwnerCopies(customer, fromChatId, messageIds) {
  if (!isLinked(customer)) throw new Error(customer.telegram_blocked ? "Mijoz botni o'chirgan — xabar bormaydi" : 'Mijoz botga ulanmagan — xabar bormaydi');
  let sent = 0;
  try {
    for (const id of messageIds) {
      await copyMessage(customer.telegram_chat_id, fromChatId, id);
      sent++;
    }
    return sent;
  } catch (err) {
    if (isBlockedError(err)) {
      customer.telegram_blocked = true;
      customer.telegram_blocked_at = new Date().toISOString();
      throw new Error("mijoz botni o'chirgan yoki bloklagan");
    }
    throw new Error(sent > 0 ? `${messageIds.length} tadan ${sent} tasi yuborildi, qolgani xato: ${err.message}` : err.message);
  }
}
