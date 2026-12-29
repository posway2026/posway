// ---------------------------------------------------------------------
// KAM QOLGAN MAHSULOT — zakas guruhiga avtomatik xabar.
//
//  - Mahsulotning JAMI qoldig'i (do'kon + ombor) o'zining "kam qolgan"
//    chegarasiga (min_quantity) tushganda guruhga BIR MARTA xabar boradi.
//    Qoldiq yana chegaradan oshmaguncha (kirim kelmaguncha) qayta
//    yuborilmaydi — har bir sotuvda bezor qilmaydi.
//  - Xabar ostida «✅ Zakaz qilindi» tugmasi: kim va qachon zakaz
//    qilgani xabarning o'ziga yoziladi — ikkinchi odam qayta zakaz
//    qilib yubormasligi uchun.
//  - Kirim kelib qoldiq chegaradan oshganda, o'sha xabarga «📦 Keldi»
//    qatori qo'shiladi — zakaz yetib kelgani guruhda ko'rinadi.
//
// Guruh egasining /guruh buyrug'i bilan ulanadi (data.meta.zakaz_group).
// Guruh ulanmagan bo'lsa — xabar egasiga shaxsiy yuboriladi.
//
// MUHIM: bu modul hech qachon sotuv/kirim amalini buzmaydi — tekshiruv
// amal tugagandan keyin, alohida ishlaydi; xato bo'lsa faqat logga yoziladi.
// ---------------------------------------------------------------------

import { addNotice } from './notices.js';
import { readData, writeData, nextId, currentBranchId, runInBranch } from '../db/store.js';
import { isConfigured, getOwnerIds, sendMessage, editMessageText } from './telegram.js';
import { locationName } from './locations.js';
import { TASHKENT_OFFSET_MS } from './snapshot.js';
import { isLow } from './lowRule.js';

function p2(x) {
  return String(x).padStart(2, '0');
}

export function fmtNow(iso = new Date().toISOString()) {
  const d = new Date(new Date(iso).getTime() + TASHKENT_OFFSET_MS);
  return `${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
}

function qtyText(n) {
  return String(Math.round(Number(n || 0) * 100) / 100);
}

export function lowProducts(data) {
  return (data.products || []).filter(isLow).sort((a, b) => Number(a.quantity || 0) - Number(b.quantity || 0));
}

function productTitle(p) {
  return [p.name, p.brand].filter(Boolean).join(' — ');
}

// "Do'kon: 2, Ombor: 0" — har bir joydagi qoldiq.
export function stockByLocationText(data, p) {
  const stock = p.stock && typeof p.stock === 'object' ? p.stock : null;
  if (!stock) return '';
  const parts = Object.entries(stock)
    .filter(([, q]) => q != null)
    .map(([locId, q]) => `${locationName(data, locId)}: ${qtyText(q)}`);
  return parts.join(', ');
}

export function getZakazGroup(data) {
  const g = data.meta && data.meta.zakaz_group;
  return g && g.chat_id != null ? g : null;
}

function alertBody(data, p, alert) {
  const unit = p.unit || 'dona';
  const lines = [
    Number(alert.qty_at_alert) <= 0 ? '⛔ TUGADI' : '⚠️ KAM QOLDI',
    '',
    `📦 ${productTitle(p)}`,
    `Qoldiq: ${qtyText(alert.qty_at_alert)} ${unit}${alert.by_location ? ` (${alert.by_location})` : ''}`,
    `Chegara: ${qtyText(alert.min_quantity)} ${unit}`,
    `🕒 ${fmtNow(alert.created_at)}`,
  ];
  if (alert.ordered_at) lines.push('', `✅ Zakaz qilindi: ${alert.ordered_by || "Noma'lum"}, ${fmtNow(alert.ordered_at)}`);
  if (alert.resolved_at) lines.push('', `📦 Keldi: ${fmtNow(alert.resolved_at)}, endi qoldiq ${qtyText(alert.resolved_qty)} ${unit}`);
  return lines.join('\n');
}

function alertKeyboard(alert) {
  if (alert.resolved_at) return { reply_markup: { inline_keyboard: [] } };
  if (alert.ordered_at) {
    return { reply_markup: { inline_keyboard: [[{ text: '↩️ Zakazni bekor qilish', callback_data: `zakaz_undo:${alert.id}` }]] } };
  }
  return { reply_markup: { inline_keyboard: [[{ text: '✅ Zakaz qilindi', callback_data: `zakaz:${alert.id}` }]] } };
}

export function renderAlert(data, alert) {
  const p = (data.products || []).find((x) => Number(x.id) === Number(alert.product_id)) || {
    name: alert.product_name,
    unit: alert.unit,
  };
  return { text: alertBody(data, p, alert), extra: alertKeyboard(alert) };
}

async function sendAlert(data, p) {
  const group = getZakazGroup(data);
  const targets = group ? [group.chat_id] : getOwnerIds();
  if (targets.length === 0) return false;

  if (!Array.isArray(data.low_stock_alerts)) data.low_stock_alerts = [];
  const alert = {
    id: nextId(data, 'low_stock_alerts'),
    product_id: p.id,
    product_name: p.name,
    unit: p.unit || 'dona',
    qty_at_alert: Number(p.quantity || 0),
    min_quantity: Number(p.min_quantity || 0),
    by_location: stockByLocationText(data, p),
    created_at: new Date().toISOString(),
    messages: [],
    ordered_by: null,
    ordered_at: null,
    resolved_at: null,
    resolved_qty: null,
  };
  const { text, extra } = renderAlert(data, alert);
  for (const chatId of targets) {
    try {
      const msg = await sendMessage(chatId, text, extra);
      alert.messages.push({ chat_id: chatId, message_id: msg.message_id });
    } catch (err) {
      console.log(`⚠️ Kam qolgan xabari ${chatId} ga yuborilmadi: ${err.message}`);
    }
  }
  if (alert.messages.length === 0) {
    // Hech qayerga yetmadi — keyingi tekshiruvda qayta urinamiz.
    return false;
  }
  data.low_stock_alerts.push(alert);
  addNotice(text, { kind: 'ombor', save: false });
  p.low_alert_active = true;
  p.low_alert_id = alert.id;
  return true;
}

// (2026-12-09) TUGADI — qoldiq 0 ga tushganda ALOHIDA xabar (kam qoldi
// xabaridan tashqari). Qoldiq yana 0 dan oshmaguncha qayta yuborilmaydi.
function isOut(p) {
  if (!p || p.is_deleted) return false;
  if (p.kit_parent_id != null || p.is_combo) return false;
  return Number(p.quantity || 0) <= 0;
}

async function sendOutAlert(data, p) {
  const group = getZakazGroup(data);
  const targets = group ? [group.chat_id] : getOwnerIds();
  if (targets.length === 0) return false;
  const unit = p.unit || 'dona';
  const low = p.low_alert_id != null ? (data.low_stock_alerts || []).find((a) => Number(a.id) === Number(p.low_alert_id)) : null;
  const lines = [
    '⛔ TUGADI',
    '',
    `📦 ${productTitle(p)}`,
    `Qoldiq: 0 ${unit}`,
    `🕒 ${fmtNow()}`,
  ];
  if (low && low.ordered_at) lines.push('', `✅ Zakaz qilingan: ${low.ordered_by || "Noma'lum"}, ${fmtNow(low.ordered_at)}`);
  else lines.push('', '❗ Hali zakaz qilinmagan');
  addNotice(lines.join('\n'), { kind: 'ombor', save: false });
  let sent = false;
  for (const chatId of targets) {
    try {
      await sendMessage(chatId, lines.join('\n'));
      sent = true;
    } catch (err) {
      console.log(`⚠️ Tugadi xabari ${chatId} ga yuborilmadi: ${err.message}`);
    }
  }
  return sent;
}

// Xabarni hamma joyda (guruh / egalar) yangilaydi.
export async function refreshAlertMessages(data, alert) {
  const { text, extra } = renderAlert(data, alert);
  for (const m of alert.messages || []) {
    try {
      await editMessageText(m.chat_id, m.message_id, text, extra);
    } catch (err) {
      // "message is not modified" va o'chirilgan xabar — muhim emas.
      console.log(`⚠️ Kam qolgan xabarini yangilab bo'lmadi: ${err.message}`);
    }
  }
}

// ---------- Asosiy tekshiruv ----------
const timers = new Map(); // filial → taymer
const running = new Set(); // hozir tekshirilayotgan filiallar
const again = new Set();

export async function checkLowStockNow() {
  if (!isConfigured()) return { sent: 0, resolved: 0 };
  const branch = currentBranchId();
  if (running.has(branch)) {
    again.add(branch);
    return { sent: 0, resolved: 0, busy: true };
  }
  running.add(branch);
  const result = { sent: 0, resolved: 0 };
  try {
    const data = readData();
    if (!data.meta) data.meta = {};
    let changed = false;

    // Birinchi ishga tushishda: HOZIR allaqachon kam bo'lganlarga xabar
    // yog'dirmaymiz (ular ro'yxatini «⚠️ Kam qolganlar» tugmasi ko'rsatadi),
    // faqat bundan keyin chegaraga tushganlar haqida xabar beriladi.
    if (!data.meta.low_stock_baseline_at) {
      for (const p of data.products || []) {
        if (isLow(p)) {
          p.low_alert_active = true;
          p.low_alert_id = null;
        }
      }
      data.meta.low_stock_baseline_at = new Date().toISOString();
      writeData(data);
      return result;
    }

    // (2026-12-09) TUGADI xabari birinchi marta yoqilganda — hozir
    // allaqachon 0 bo'lganlarga xabar yog'dirmaymiz.
    if (!data.meta.out_stock_baseline_at) {
      for (const p of data.products || []) if (isOut(p)) p.out_alert_active = true;
      data.meta.out_stock_baseline_at = new Date().toISOString();
      changed = true;
    }

    for (const p of data.products || []) {
      const low = isLow(p);
      const out = isOut(p);
      if (low && !p.low_alert_active) {
        if (await sendAlert(data, p)) {
          result.sent++;
          changed = true;
          // Kam qoldi xabari 0 da yuborilgan bo'lsa — u o'zi "⛔ TUGADI" deb
          // chiqadi, ikkinchi xabar kerak emas.
          if (out) p.out_alert_active = true;
        }
      }
      if (out && !p.out_alert_active) {
        if (await sendOutAlert(data, p)) {
          p.out_alert_active = true;
          result.sent++;
          changed = true;
        }
      } else if (!out && p.out_alert_active) {
        p.out_alert_active = false;
        changed = true;
      }
      if (low) {
        // kam qolgan — yuqorida ko'rildi
      } else if (!low && p.low_alert_active) {
        p.low_alert_active = false;
        changed = true;
        const alert = p.low_alert_id != null ? (data.low_stock_alerts || []).find((a) => Number(a.id) === Number(p.low_alert_id)) : null;
        p.low_alert_id = null;
        if (alert && !alert.resolved_at) {
          alert.resolved_at = new Date().toISOString();
          alert.resolved_qty = Number(p.quantity || 0);
          result.resolved++;
          await refreshAlertMessages(data, alert);
        }
      }
    }
    if (changed) writeData(data);
  } catch (err) {
    console.log(`⚠️ Kam qolgan tekshiruvi xatosi: ${err.message}`);
  } finally {
    running.delete(branch);
    if (again.delete(branch)) {
      scheduleLowStockCheck();
    }
  }
  return result;
}

// Qoldiq o'zgargan har bir amaldan keyin chaqiriladi. Bitta sotuvda bir
// nechta mahsulot o'zgarsa ham, tekshiruv bir marta (amal yakunlanib, bazaga
// yozilgandan keyin) ishlaydi.
export function scheduleLowStockCheck(delayMs = 2000) {
  if (!isConfigured()) return;
  const branch = currentBranchId();
  clearTimeout(timers.get(branch));
  timers.set(branch, setTimeout(() => {
    timers.delete(branch);
    runInBranch(branch, () => checkLowStockNow()).catch((err) => console.log(`⚠️ Kam qolgan tekshiruvi xatosi: ${err.message}`));
  }, delayMs));
}

// ---------- «Zakaz qilindi» tugmasi ----------
export async function markOrdered(alertId, who, undo = false) {
  const data = readData();
  const alert = (data.low_stock_alerts || []).find((a) => Number(a.id) === Number(alertId));
  if (!alert) return { ok: false, message: 'Xabar topilmadi' };
  if (alert.resolved_at) return { ok: false, message: 'Bu mahsulot allaqachon keldi' };
  if (undo) {
    if (!alert.ordered_at) return { ok: false, message: 'Zakaz belgilanmagan edi' };
    alert.ordered_at = null;
    alert.ordered_by = null;
  } else {
    if (alert.ordered_at) return { ok: false, message: `Allaqachon zakaz qilingan: ${alert.ordered_by}, ${fmtNow(alert.ordered_at)}` };
    alert.ordered_at = new Date().toISOString();
    alert.ordered_by = who || "Noma'lum";
  }
  writeData(data);
  await refreshAlertMessages(data, alert);
  return { ok: true, message: undo ? 'Zakaz belgisi olib tashlandi' : '✅ Belgilandi' };
}

// Ega uchun ro'yxat: hozir kam qolgan barcha mahsulotlar.
export function buildLowListText(data) {
  const list = lowProducts(data);
  if (list.length === 0) return '✅ Hozir kam qolgan mahsulot yo\'q.';
  const alerts = data.low_stock_alerts || [];
  const lines = [`⚠️ Kam qolgan mahsulotlar: ${list.length} ta`, ''];
  list.forEach((p, i) => {
    const unit = p.unit || 'dona';
    const alert = p.low_alert_id != null ? alerts.find((a) => Number(a.id) === Number(p.low_alert_id)) : null;
    const loc = stockByLocationText(data, p);
    lines.push(`${i + 1}. ${productTitle(p)}`);
    lines.push(`   Qoldiq: ${qtyText(p.quantity)} ${unit}${loc ? ` (${loc})` : ''} • chegara ${qtyText(p.min_quantity)}`);
    if (alert && alert.ordered_at) lines.push(`   ✅ Zakaz qilingan: ${alert.ordered_by}, ${fmtNow(alert.ordered_at)}`);
  });
  return lines.join('\n');
}
