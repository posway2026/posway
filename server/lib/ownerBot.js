import { webAppButton } from './tgLink.js';
import { isVendor } from './license.js';
import { isMultiBranch, MAIN_BRANCH } from '../db/store.js';
import { currentBot, servedBranchIds } from './telegram.js';
// ---------------------------------------------------------------------
// Telegram bot — EGA tomoni: katta tugmalar, qarzdorlar (batafsil),
// yangilik yuborish oqimi.
//
// Bu ma'lumotlar FAQAT egasiga (TELEGRAM_OWNER_IDS) ko'rsatiladi —
// chaqiruvchi (routes/telegram.js) egalikni oldindan tekshiradi.
// ---------------------------------------------------------------------

import { money, fmtDateTime, tashkentToday, isLinked } from './customerBot.js';
import { normalizeText, skeleton } from './productSearch.js';

export const OWNER_HOLAT = '📊 Holat';
export const OWNER_DEBTORS = '🧾 Qarzdorlar';
export const OWNER_LOW = '⚠️ Kam qolganlar';
export const OWNER_REPORT = '📄 Hisobot (PDF)';
export const OWNER_NEWS = '📢 Yangilik yuborish';
// (2026-12-21) Bitta mijozga alohida xabar (matn, rasm, video).
export const OWNER_MSG = '✉️ Mijozga xabar';
export const OWNER_CANCEL = '❌ Bekor qilish';
export const OWNER_PASSWORD = '🔑 Parol tiklash';
// (2026-12-10) Mahsulot qidirish — tugma bosilgach nom so'raladi.
export const OWNER_SEARCH = '🔍 Mahsulot qidirish';
export const OWNER_BACK = '⬅️ Orqaga (menyu)';
// (2026-12-12) Reklama qulfini ochish kodi — faqat Posway egasining serverida (POSWAY_VENDOR=1).
export const OWNER_KOD = '🔑 Kod berish';
// (2026-12-13) Ochiq bot buyurtmalari (bekor qilish tugmasi bilan).
export const OWNER_ORDERS = '🛍 Buyurtmalar';
// (2026-12-21) Filiallar (bittadan ko'p bo'lsagina chiqadi).
export const OWNER_BRANCH = '🏢 Filial tanlash';
export const OWNER_ALL = '🧮 Umumiy jami';
export const OWNER_BUTTONS = [OWNER_HOLAT, OWNER_DEBTORS, OWNER_LOW, OWNER_REPORT, OWNER_NEWS, OWNER_CANCEL, OWNER_PASSWORD, OWNER_SEARCH, OWNER_BACK, OWNER_KOD, OWNER_ORDERS, OWNER_MSG, OWNER_BRANCH, OWNER_ALL];

// Qidiruv rejimidagi klaviatura: faqat "Orqaga".
export function searchKeyboard(placeholder = 'Mahsulot nomi, masalan: balon') {
  return {
    reply_markup: {
      keyboard: [[{ text: OWNER_BACK }]],
      resize_keyboard: true,
      is_persistent: true,
      input_field_placeholder: placeholder,
    },
  };
}

// (2026-12-14) Katta tugmalar (egasi shuni qulay dedi), lekin YASHIRILADIGAN:
// xabarlarni o'qishga joy kerak bo'lsa ⌨️ belgisi bilan yopiladi/ochiladi.
// Klaviatura faqat full=true bo'lganda yuboriladi (/start, menyu, orqaga) —
// boshqa javoblarda yuborilmaydi, shunda egasi yopib qo'ygan klaviatura
// har javobda qayta ochilib ketmaydi.
// Filial tanlash — shu botda filial bittadan ko'p bo'lsa; umumiy jami — asosiy botda.
function branchRow() {
  const row = [];
  if (servedBranchIds().length > 1) row.push({ text: OWNER_BRANCH });
  if (isMultiBranch() && currentBot() === MAIN_BRANCH) row.push({ text: OWNER_ALL });
  return row.length ? [row] : [];
}

export function ownerMenu(full = false) {
  if (!full) return {};
  return {
    reply_markup: {
      keyboard: [
        ...branchRow(),
        [{ text: OWNER_SEARCH }],
        [{ text: OWNER_HOLAT }, { text: OWNER_DEBTORS }],
        [{ text: OWNER_LOW }, { text: OWNER_REPORT }],
        [{ text: OWNER_ORDERS }, { text: OWNER_NEWS }],
        [{ text: OWNER_MSG }],
        ...(isVendor() ? [[{ text: OWNER_KOD }]] : []),
        // (2026-12-10) Telegram Mini App — Posway telefonda.
        [webAppButton()],
      ],
      resize_keyboard: true,
      is_persistent: false,
      input_field_placeholder: 'Menyu — ⌨️ belgisini bosing',
    },
  };
}

function saleDebt(s) {
  return Number(s.debt_remaining ?? s.debt_amount ?? 0);
}

function fmtDay(ymd) {
  const [y, m, d] = String(ymd).split('-');
  return `${d}.${m}.${y}`;
}

function qtyText(n) {
  return String(Math.round(Number(n || 0) * 100) / 100);
}

const METHOD_LABEL = { naqd: 'naqd', karta: 'karta', aralash: 'naqd + karta', qarz: 'nasiya' };

// Har bir qarzdor mijoz: jami qarz, muddati o'tgan qismi, eng yaqin muddat.
export function debtorRows(data) {
  const today = tashkentToday();
  const byCustomer = new Map();
  for (const s of data.sales || []) {
    const d = saleDebt(s);
    if (d <= 0 || s.customer_id == null) continue;
    const key = Number(s.customer_id);
    if (!byCustomer.has(key)) byCustomer.set(key, { total: 0, overdue: 0, nearestDue: null, count: 0 });
    const row = byCustomer.get(key);
    row.total += d;
    row.count++;
    if (s.due_date) {
      if (s.due_date < today) row.overdue += d;
      else if (!row.nearestDue || s.due_date < row.nearestDue) row.nearestDue = s.due_date;
    }
  }
  const rows = [];
  for (const [id, r] of byCustomer) {
    const c = (data.customers || []).find((x) => Number(x.id) === id);
    rows.push({ customer: c || { id, full_name: `Mijoz #${id}` }, ...r });
  }
  rows.sort((a, b) => b.total - a.total);
  return rows;
}

function shortMoney(n) {
  const v = Number(n || 0);
  if (v >= 1e6) return `${Math.round(v / 1e5) / 10} mln`;
  if (v >= 1e3) return `${Math.round(v / 1e3)} ming`;
  return String(Math.round(v));
}

export function buildDebtorsList(data) {
  const rows = debtorRows(data);
  if (rows.length === 0) return { text: "✅ Hozir hech kimda qarz yo'q.", extra: {} };
  const total = rows.reduce((s, r) => s + r.total, 0);
  const overdueTotal = rows.reduce((s, r) => s + r.overdue, 0);
  const lines = [
    `🧾 Qarzdorlar: ${rows.length} ta mijoz`,
    `Jami qarz: ${money(total)}`,
  ];
  if (overdueTotal > 0) lines.push(`Shundan muddati o'tgan: ${money(overdueTotal)} ⚠️`);
  lines.push('');
  rows.forEach((r, i) => {
    const c = r.customer;
    let tail = '';
    if (r.overdue > 0) tail = " ⚠️ muddati o'tgan";
    else if (r.nearestDue) tail = ` • muddat ${fmtDay(r.nearestDue)}`;
    lines.push(`${i + 1}. ${c.full_name}${c.is_deleted ? " (o'chirilgan)" : ''} — ${money(r.total)}${tail}`);
    if (c.phone) lines.push(`    📞 ${c.phone}`);
  });
  lines.push('', '👇 Batafsil ko\'rish uchun mijozni bosing:');
  // Telegram bitta xabarga 100 tagacha tugma ruxsat beradi.
  const buttons = rows.slice(0, 90).map((r) => [{
    text: `${r.overdue > 0 ? '⚠️ ' : ''}${r.customer.full_name} — ${shortMoney(r.total)}`.slice(0, 60),
    callback_data: `qarz:${r.customer.id}`,
  }]);
  return { text: lines.join('\n'), extra: { reply_markup: { inline_keyboard: buttons } } };
}

// Bitta mijozning to'liq qarz tarixi: har bir qarzli chek (mahsulotlari
// bilan), muddatlar va BARCHA to'lovlari (qachon, qancha, qanday).
export function buildDebtorDetail(data, customerId) {
  const id = Number(customerId);
  const c = (data.customers || []).find((x) => Number(x.id) === id);
  if (!c) return "Mijoz topilmadi.";
  const today = tashkentToday();
  const sales = (data.sales || []).filter((s) => Number(s.customer_id) === id);
  const debtSales = sales.filter((s) => saleDebt(s) > 0).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const totalDebt = debtSales.reduce((s, x) => s + saleDebt(x), 0);
  const overdue = debtSales.filter((s) => s.due_date && s.due_date < today).reduce((s, x) => s + saleDebt(x), 0);
  const realSales = sales.filter((s) => !s.is_manual_debt);
  const purchasedTotal = realSales.reduce((s, x) => s + Number(x.total_amount || 0), 0);

  const lines = [`👤 ${c.full_name}${c.is_deleted ? " (o'chirilgan)" : ''}`];
  if (c.phone) lines.push(`📞 ${c.phone}`);
  const tg = c.telegram_chat_id != null ? (c.telegram_blocked ? 'botni bloklagan' : 'botga ulangan') : 'botga ulanmagan';
  lines.push(`🤖 Telegram: ${tg}`);
  lines.push('', `💰 Jami qarz: ${money(totalDebt)}`);
  if (overdue > 0) lines.push(`⚠️ Muddati o'tgan: ${money(overdue)}`);
  lines.push(`🛒 Umumiy xaridi: ${realSales.length} ta chek — ${money(purchasedTotal)}`);

  if (debtSales.length > 0) {
    lines.push('', '━━ Qarzli cheklar ━━');
    for (const s of debtSales) {
      const label = s.is_manual_debt ? 'Eski qarz (qo\'lda kiritilgan)' : `Chek #${s.id}`;
      lines.push('', `📅 ${fmtDateTime(s.created_at)} — ${label}`);
      if (!s.is_manual_debt) {
        const items = (data.sale_items || []).filter((it) => Number(it.sale_id) === Number(s.id));
        for (const it of items) {
          const q = it.display_quantity != null ? it.display_quantity : it.quantity;
          const unit = it.display_unit || it.unit || 'dona';
          const price = it.display_unit_price != null ? it.display_unit_price : it.unit_price;
          lines.push(`   • ${it.product_name} — ${qtyText(q)} ${unit} × ${money(price)}`);
        }
        lines.push(`   Chek jami: ${money(s.total_amount)} (${s.payment_status === 'pending' ? "to'lov kutilmoqda" : METHOD_LABEL[s.payment_type] || s.payment_type || ''})`);
        const upfront = Number(s.paid_naqd || 0) + Number(s.paid_karta || 0);
        if (upfront > 0) lines.push(`   Sotuvda to'langan: ${money(upfront)}`);
        lines.push(`   Nasiyaga yozilgan: ${money(s.debt_amount)}`);
      } else if (s.note) {
        lines.push(`   Izoh: ${s.note}`);
      }
      lines.push(`   ➡️ Qoldiq qarz: ${money(saleDebt(s))}`);
      if (s.due_date) {
        let flag = '';
        if (s.due_date < today) flag = " ⚠️ o'tgan";
        else if (s.due_date === today) flag = ' — BUGUN';
        lines.push(`   Muddat: ${fmtDay(s.due_date)}${flag}`);
      }
    }
  }

  const payments = (data.debt_payments || [])
    .filter((p) => Number(p.customer_id) === id)
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  if (payments.length > 0) {
    const paidSum = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
    lines.push('', `━━ Qarz to'lovlari: ${payments.length} ta, jami ${money(paidSum)} ━━`);
    for (const p of payments) {
      const method = p.payment_method === 'karta' ? 'karta' : p.payment_method === 'aralash' ? 'naqd + karta' : 'naqd';
      lines.push(`• ${fmtDateTime(p.created_at)} — ${money(p.amount)} (${method})${p.note ? ` — ${p.note}` : ''}`);
    }
  } else {
    lines.push('', "Qarz bo'yicha to'lov hali yo'q.");
  }
  return lines.join('\n');
}

// ---------- (2026-12-21) Bitta mijozga xabar ----------
// So'rov bo'sh bo'lsa — botga ulanganlar (muddati o'tgan qarzdorlar avval).
// So'rov bo'lsa — ism (kirill/lotin, 1-2 harf farqi bilan) yoki telefon.
export function findMessageCustomers(data, query = '', limit = 20) {
  const debts = new Map(debtorRows(data).map((r) => [Number(r.customer.id), r]));
  const all = (data.customers || []).filter((c) => !c.is_deleted);
  let list;
  const q = normalizeText(query);
  if (!q) {
    list = all.filter(isLinked);
  } else {
    const digits = String(query).replace(/\D/g, '');
    const words = q.split(' ').filter(Boolean);
    list = all.filter((c) => {
      if (digits.length >= 3 && String(c.phone || '').replace(/\D/g, '').includes(digits)) return true;
      const n = normalizeText(c.full_name);
      const sk = skeleton(c.full_name);
      return words.every((w) => n.includes(w) || (skeleton(w).length > 1 && sk.includes(skeleton(w))));
    });
  }
  const rank = (c) => {
    const d = debts.get(Number(c.id));
    return (isLinked(c) ? 0 : 10) + (d?.overdue > 0 ? 0 : d ? 1 : 2);
  };
  list = [...list].sort((a, b) => rank(a) - rank(b) || String(a.full_name || '').localeCompare(String(b.full_name || '')));
  return {
    total: list.length,
    rows: list.slice(0, limit).map((c) => ({ customer: c, linked: isLinked(c), debt: debts.get(Number(c.id)) || null })),
  };
}

export function messageCustomersKeyboard(rows) {
  const buttons = rows.filter((r) => r.linked).map((r) => [{
    text: `${r.debt?.overdue > 0 ? '⚠️ ' : ''}${r.customer.full_name}${r.debt ? ` — qarz ${shortMoney(r.debt.total)}` : ''}`.slice(0, 60),
    callback_data: `mx:${r.customer.id}`,
  }]);
  return { reply_markup: { inline_keyboard: buttons } };
}
