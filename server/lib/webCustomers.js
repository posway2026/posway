// ---------------------------------------------------------------------
// (2026-12-22) MAGAZIN MIJOZLARI: savati, yoqtirganlari, manzili.
//
// Savat belgilangan muddat (odatda 24 soat) qolib ketsa:
//   - do'konga: Posway'da va botda «falonchi shularni savatga yig'di»;
//   - mijozga: botdan iliq eslatma — BITTA savatga bir marta, faqat 12:00–20:00,
//     kuniga ko'pi bilan bitta xabar (boshqa magazin xabarlari bilan birga).
// Yoqtirgan moliga aksiya qo'yilsa — mijozga bir marta xabar (kuniga ko'pi bilan bitta).
// ---------------------------------------------------------------------

import { paymentText } from './wallets.js';
import { readData, writeData, forEachBranch } from '../db/store.js';
import { sendMessage } from './telegram.js';
import { notifyOwners, customersForChat, shopOpenFor, tashkentToday, fmtDateTime } from './customerBot.js';
import { getWebShop, listed, saleOf, webPrice, shopUrl, MAX_CART } from './webShop.js';
import { getStock, saleLocationId, roundQty } from './locations.js';

const arr = (x) => (Array.isArray(x) ? x : []);
const HOUR = 3600000;
const EMPTY = { items: [], likes: [], address: '', lat: null, lng: null };

export const webCustomer = (data, chatId) => arr(data.web_customers).find((w) => String(w.chat_id) === String(chatId)) || EMPTY;
function open(data, chatId) {
  if (!Array.isArray(data.web_customers)) data.web_customers = [];
  let w = data.web_customers.find((x) => String(x.chat_id) === String(chatId));
  if (!w) {
    w = { chat_id: Number(chatId), items: [], likes: [], address: '', lat: null, lng: null, created_at: new Date().toISOString() };
    data.web_customers.push(w);
  }
  return w;
}

export function saveState(data, user, body) {
  const w = open(data, user.id);
  const now = new Date().toISOString();
  const exists = new Set(data.products.filter((p) => !p.is_deleted).map((p) => Number(p.id)));
  let changed = false;
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ').slice(0, 80);
  if (name && name !== w.tg_name) { w.tg_name = name; changed = true; }
  if (user.username && user.username !== w.username) { w.username = String(user.username).slice(0, 40); changed = true; }
  if (Array.isArray(body.items)) {
    const by = new Map();
    for (const it of body.items.slice(0, MAX_CART)) {
      const id = Number(it?.id);
      const qty = roundQty(it?.qty);
      if (exists.has(id) && qty > 0) by.set(id, qty);
    }
    const items = [...by].map(([id, qty]) => ({ id, qty }));
    if (JSON.stringify(items) !== JSON.stringify(w.items)) {
      // Yangi mol qo'shilsa — bu yangi savat: eslatma yana bir marta borishi mumkin.
      if (!items.length || items.some((x) => !w.items.some((y) => y.id === x.id))) w.cart_reminded_at = null;
      w.items = items;
      w.cart_at = now;
      changed = true;
    }
  }
  if (Array.isArray(body.likes)) {
    const likes = [...new Set(body.likes.map(Number))].filter((id) => exists.has(id)).slice(0, 200);
    if (JSON.stringify(likes) !== JSON.stringify(w.likes)) {
      if (likes.some((id) => !w.likes.includes(id))) { w.likes_at = now; w.likes_told_at = null; }
      w.likes = likes;
      changed = true;
    }
  }
  if (changed) writeData(data);
}

export function saveProfile(data, user, body) {
  const w = open(data, user.id);
  if (body.address !== undefined) w.address = String(body.address || '').trim().slice(0, 300);
  if (body.lat !== undefined) {
    const ok = body.lat != null && body.lng != null && Math.abs(Number(body.lat)) <= 90 && Math.abs(Number(body.lng)) <= 180;
    w.lat = ok ? Number(body.lat) : null;
    w.lng = ok ? Number(body.lng) : null;
  }
  if (body.remind !== undefined) w.muted = !body.remind;
  if (body.ads !== undefined) setAdsConsent(data, user.id, body.ads, body.ads);
  writeData(data);
}
export function muteReminders(data, chatId, on) {
  open(data, chatId).muted = on;
  writeData(data);
}
// writeData'ni buyurtma saqlagan joy chaqiradi.
export function orderPlaced(data, chatId, place) {
  const w = open(data, chatId);
  w.items = [];
  w.cart_reminded_at = null;
  if (place) Object.assign(w, place);
}

const debtOf = (s) => Number(s.debt_remaining ?? s.debt_amount ?? 0) || 0;
export function profile(data, me) {
  const w = webCustomer(data, me.user.id);
  const ids = new Set(me.customers.map((c) => Number(c.id)));
  const sales = arr(data.sales).filter((s) => ids.has(Number(s.customer_id))).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const debts = sales.filter((s) => debtOf(s) > 0);
  const today = tashkentToday();
  const recent = sales.filter((s) => !s.is_manual_debt).slice(0, 50);
  const want = new Set(recent.map((s) => Number(s.id)));
  const lines = new Map();
  for (const it of arr(data.sale_items)) {
    const id = Number(it.sale_id);
    if (!want.has(id)) continue;
    if (!lines.has(id)) lines.set(id, []);
    lines.get(id).push({ name: it.product_name, qty: it.display_quantity ?? it.quantity, unit: it.display_unit || it.unit || 'dona' });
  }
  const returns = sales.flatMap((s) => arr(s.return_history).map((r) => ({
    chek: s.id, at: r.at, value: Number(r.returnedValue) || 0, from_debt: Number(r.from_debt) || 0,
    money: (Number(r.refund?.naqd) || 0) + (Number(r.refund?.karta) || 0),
    items: arr(r.items).map((i) => ({ name: i.product_name, qty: i.display_quantity ?? i.quantity, unit: i.display_unit || 'dona' })),
  }))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 50);
  return {
    linked: ids.size > 0, ads: !!adsConsent(me.customers)?.ok,
    name: me.customers[0]?.full_name || w.tg_name || '', phone: me.customers[0]?.phone || '',
    address: w.address || '', lat: w.lat ?? null, lng: w.lng ?? null, remind: !w.muted,
    debt: debts.reduce((x, s) => x + debtOf(s), 0),
    debts: debts.map((s) => ({ id: s.id, old: !!s.is_manual_debt, at: s.created_at, left: debtOf(s), due: s.due_date || null, late: !!(s.due_date && s.due_date < today) })),
    payments: arr(data.debt_payments).filter((p) => ids.has(Number(p.customer_id))).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 50)
      .map((p) => ({ at: p.created_at, amount: Number(p.amount) || 0, how: paymentText(data, p) })),
    purchases: recent.map((s) => ({ id: s.id, at: s.created_at, total: Number(s.total_amount) || 0, items: lines.get(Number(s.id)) || [] })),
    returns,
  };
}

// ---------- (2026-12-22) Reklamaga rozilik ----------
// Posway va hamkorlar takliflari FAQAT «Ha» degan mijozga boradi. Javob
// mijoz yozuvida turadi: ads: { ok, at }. Bir marta so'raladi, istalgan
// payt (magazin → Profil yoki «Kerak emas» tugmasi) qaytarib olinadi.
export const adsConsent = (customers) => customers.find((c) => c.ads)?.ads || null;
// `per: 'hafta'` — yangi savolga (haftasiga 1 ta) rozi bo'lgan; belgisi yo'qlarga oyiga 2 ta va'da qilingan.
export function setAdsConsent(data, chatId, ok, per) {
  const list = customersForChat(data, chatId);
  for (const c of list) c.ads = { ok: !!ok, at: new Date().toISOString(), ...(ok && per === 'hafta' ? { per } : {}) };
  if (list.length) writeData(data);
  return list.length > 0;
}
export async function askAdsConsent(data, chatId) {
  const list = customersForChat(data, chatId);
  if (!list.length || list.some((c) => c.ads || c.ads_asked_at)) return;
  for (const c of list) c.ads_asked_at = new Date().toISOString();
  writeData(data);
  await sendMessage(chatId, "🎁 Posway va hamkorlaridan foydali takliflar (reklama) yuborib tursak bo'ladimi?\n\nHaftasiga ko'pi bilan 1 ta. Raqamingiz hech kimga berilmaydi. Fikringiz o'zgarsa, istalgan payt o'chirasiz.", {
    reply_markup: { inline_keyboard: [[{ text: "✅ Ha, bo'ladi", callback_data: 'rk:1h' }, { text: "❌ Yo'q", callback_data: 'rk:0' }]] },
  }).catch((err) => console.log(`⚠️ Reklama roziligi so'ralmadi: ${err.message}`));
}

// ---------- Do'kon tomoni ----------
const product = (data, id) => data.products.find((p) => Number(p.id) === Number(id) && listed(p));
function describe(data, w) {
  const c = customersForChat(data, w.chat_id)[0];
  const items = arr(w.items).map((x) => ({ p: product(data, x.id), qty: x.qty })).filter((x) => x.p)
    .map(({ p, qty }) => ({ id: p.id, name: p.name, qty, unit: p.unit || 'dona', price: webPrice(p), in_stock: getStock(p, saleLocationId(data)) > 0 }));
  return {
    chat_id: w.chat_id, customer_id: c?.id || null, name: c?.full_name || w.tg_name || 'Telegram mijozi', phone: c?.phone || '', username: w.username || '',
    items, total: Math.round(items.reduce((x, it) => x + it.price * it.qty, 0)),
    likes: arr(w.likes).map((id) => product(data, id)).filter(Boolean).map((p) => ({ id: p.id, name: p.name })),
    cart_at: w.cart_at || null, likes_at: w.likes_at || null, reminded_at: w.customer_reminded_at || null, muted: !!w.muted,
  };
}
const last = (x) => Math.max(Date.parse(x.cart_at) || 0, Date.parse(x.likes_at) || 0);
export const listCarts = (data) => arr(data.web_customers).map((w) => describe(data, w)).filter((x) => x.items.length || x.likes.length).sort((a, b) => last(b) - last(a)).slice(0, 200);

export function webShopEvents(data, since) {
  const out = [];
  for (const w of arr(data.web_customers)) {
    for (const [kind, at] of [['cart', w.cart_reminded_at], ['likes', w.likes_told_at]]) {
      if (!at || Date.parse(at) <= since) continue;
      const d = describe(data, w);
      const count = kind === 'cart' ? d.items.length : d.likes.length;
      if (count) out.push({ key: `w${kind}${w.chat_id}:${at}`, id: '', kind, at, customer_name: d.name, phone: d.phone, amount: kind === 'cart' ? d.total : 0, count });
    }
  }
  return out;
}

const shopButton = (text, extra = '') => [{ text, web_app: { url: shopUrl(extra) } }];
async function writeToCustomer(data, w) {
  const d = describe(data, w);
  const items = d.items.filter((x) => x.in_stock);
  if (!items.length) return { error: "Savatidagi mahsulotlar do'konda qolmagan" };
  const list = items.slice(0, 10).map((x) => `🔹 ${x.name} — ${x.qty} ${x.unit}`).join('\n') + (items.length > 10 ? `\n… yana ${items.length - 10} xil` : '');
  try {
    await sendMessage(w.chat_id, `🛒 Savatingizda ${items.length} ta mahsulot kutib turibdi. Buyurtma berasizmi?\n\n${list}`, { reply_markup: { inline_keyboard: [shopButton('🛒 Savatni ochish', 'ochish=savat'), [{ text: '🔕 Eslatma kerak emas', callback_data: 'ws:mute' }]] } });
  } catch (err) {
    return { error: /blocked|deactivated|chat not found/i.test(err.message) ? 'Mijoz botni bloklagan. Telefon qiling.' : 'Xabar yetmadi. Birozdan keyin urinib ko\'ring.' };
  }
  w.customer_reminded_at = new Date().toISOString();
  w.sale_day = tashkentToday();
  writeData(data);
  return { ok: true };
}
export async function remindNow(data, chatId) {
  const w = arr(data.web_customers).find((x) => String(x.chat_id) === String(chatId));
  if (!w) return { error: 'Topilmadi' };
  if (!shopOpenFor(data, customersForChat(data, chatId))) return { error: 'Bu mijozga magazin yopiq. Ochish: Mijozlar bo\'limida' };
  if (w.muted) return { error: "Mijoz eslatmani o'chirib qo'ygan. Telefon qilsangiz bo'ladi." };
  if (w.sale_day === tashkentToday()) return { error: 'Unga bugun magazindan xabar borgan. Ertaga yuborsangiz bo\'ladi.' };
  if (w.customer_reminded_at && Date.now() - Date.parse(w.customer_reminded_at) < 12 * HOUR) return { error: 'Unga yaqinda eslatma yuborilgan (12 soat ichida)' };
  return writeToCustomer(data, w);
}

export async function runWebShopWatch(nowMs = Date.now()) {
  const data = readData();
  const s = getWebShop(data);
  const hour = new Date(nowMs + 5 * HOUR).getUTCHours();
  if (!s.enabled || hour < 12 || hour >= 20) return 0;
  const stamp = new Date(nowMs).toISOString();
  const today = new Date(nowMs + 5 * HOUR).toISOString().slice(0, 10);
  const old = (at) => at && nowMs - Date.parse(at) >= s.remind_hours * HOUR;
  const jobs = [];
  for (const w of arr(data.web_customers)) {
    if (!shopOpenFor(data, customersForChat(data, w.chat_id))) continue; // magazin unga yopiq
    // Bugun boshqa xabar borgan bo'lsa — savat eslatmasi ertaga.
    const cart = w.sale_day !== today && !w.cart_reminded_at && old(w.cart_at) && describe(data, w).items.length > 0;
    const likes = !w.likes_told_at && old(w.likes_at) && describe(data, w).likes.length > 0;
    // Yoqtirgan moliga yangi aksiya qo'yildi.
    if (!w.sale_told) w.sale_told = {};
    const sales = cart || w.muted || w.sale_day === today ? [] : arr(w.likes).map((id) => product(data, id))
      .filter((p) => p && saleOf(p) && getStock(p, saleLocationId(data)) > 0 && w.sale_told[p.id] !== saleOf(p).price);
    if (!cart && !likes && !sales.length) continue;
    // Avval belgilab qo'yiladi: server qayta yonsa ham ikki marta ketmaydi.
    if (cart) { w.cart_reminded_at = stamp; w.sale_day = today; } // bir kunda ikkita xabar ketmasin
    if (likes) w.likes_told_at = stamp;
    if (sales.length) {
      w.sale_day = today;
      for (const p of sales) w.sale_told[p.id] = saleOf(p).price;
    }
    jobs.push({ w, cart, sales });
  }
  if (!jobs.length) return 0;
  writeData(data);
  for (const { w, cart, sales } of jobs) {
    const d = describe(data, w);
    if (cart) {
      const sent = s.remind && !w.muted ? await writeToCustomer(data, w) : null;
      const who = `👤 ${d.name}${d.phone ? ` — ${d.phone}` : d.username ? ` — @${d.username}` : ' (raqamini bermagan)'}`;
      await notifyOwners([
        '🛒 Savatda qolib ketdi', who, `🕒 ${fmtDateTime(w.cart_at)}`, '',
        ...d.items.slice(0, 30).map((x) => `🔹 ${x.name} — ${x.qty} ${x.unit}${x.in_stock ? '' : ' (tugagan)'}`),
        '', `Jami: ${d.total.toLocaleString('ru-RU')} so'm`,
        ...(d.likes.length ? ['', `❤️ Yoqtirgan: ${d.likes.slice(0, 10).map((x) => x.name).join(', ')}`] : []),
        '', sent?.ok ? "Mijozga eslatma yuborildi." : sent?.error ? `Eslatma yuborilmadi: ${sent.error}` : 'Mijozga eslatma yuborilmadi.',
      ].join('\n')).catch(() => {});
    } else if (sales.length) {
      const list = sales.slice(0, 8).map((p) => `🔹 ${p.name} — −${saleOf(p).percent}%`).join('\n');
      await sendMessage(w.chat_id, `🔥 Yoqtirgan mahsulotingiz arzonlashdi!\n\n${list}`, { reply_markup: { inline_keyboard: [shopButton("🛍 Ko'rish", 'ochish=like'), [{ text: '🔕 Eslatma kerak emas', callback_data: 'ws:mute' }]] } }).catch(() => {});
    }
  }
  return jobs.length;
}
let timer = null;
export function startWebShopWatch() {
  if (timer) return;
  timer = setInterval(() => {
    forEachBranch(() => runWebShopWatch()).catch((err) => console.log(`⚠️ Magazin eslatmasi xatosi: ${err.message}`));
  }, 10 * 60 * 1000);
  timer.unref?.();
}
