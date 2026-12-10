// ---------------------------------------------------------------------
// (2026-12-10) KASSA PRINTERIGA YUBORISH ("ekotizim").
//
// Printeri yo'q qurilma (telefon, planshet, Telegram Mini App yoki
// Sozlamalarda "kassa printeriga yuborish" belgilangan kompyuter) chek /
// etiketkani serverdagi navbatga yuboradi. "Posway printer" o'rnatilgan
// kassa kompyuteri (PrintStation) navbatni olib, o'z printeridan chiqaradi.
// Telefonda holati ko'rinadi: yuborildi → chiqdi, yoki "navbatda kutmoqda".
// ---------------------------------------------------------------------

import { api } from '../api.js';
import { getHelperConfig, printToast } from './printHelper.js';
import { isMiniApp } from './telegramApp.js';

export function shouldSendRemote() {
  const cfg = getHelperConfig();
  if (cfg.enabled) return false; // bu kompyuterning o'zida printer bor
  return isMiniApp() || !!cfg.remote;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function watch(job) {
  const started = Date.now();
  let warned = false;
  while (Date.now() - started < 3 * 60 * 1000) {
    await sleep(2000);
    let j;
    try {
      j = await api.getPrintJob(job.id);
    } catch (e) {
      printToast(e.message || "Holatini bilib bo'lmadi", 'warn', 4000);
      return;
    }
    if (j.status === 'done') {
      printToast(`✅ ${j.title} kassa printeridan chiqdi`, 'ok', 3000);
      return;
    }
    if (j.status === 'failed') {
      printToast(`⚠️ Printer xatosi: ${j.error || ''}`, 'warn', 6000);
      return;
    }
    if (!warned && Date.now() - started > 15000) {
      warned = true;
      printToast("⏳ Navbatda — kassa kompyuteri yoqilganda (Posway ochiq bo'lsa) chiqadi", 'warn', 6000);
    }
  }
}

// true — navbatga tushdi.
export async function sendToKassaPrinter(html, { kind = 'chek', widthMm, copies = 1, title } = {}) {
  try {
    printToast('🖨️ Kassa printeriga yuborilmoqda...', 'info', 0);
    const job = await api.createPrintJob({ kind, html, widthMm, copies, title });
    printToast('📨 Kassa printeriga yuborildi', 'info', 0);
    watch(job);
    return true;
  } catch (e) {
    printToast(e.message || "Kassa printeriga yuborib bo'lmadi", 'warn', 5000);
    return false;
  }
}
