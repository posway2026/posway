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
import { holdPrint, queueChanged } from './printHold.js';
import { getHelperConfig, printToast, setHelperConfig } from './printHelper.js';
import { isMiniApp } from './telegramApp.js';

export function shouldSendRemote() {
  const cfg = getHelperConfig();
  if (cfg.enabled) return false; // bu kompyuterning o'zida printer bor
  return isMiniApp() || !!cfg.remote;
}

// (2027-01-01) Yangi kompyuter: printeri tanlanmagan, kassa kompyuteri esa ishlab turibdi.
// PDF oynasi ochilib qolmasin: birinchi chekda bir marta so'raladi, javob shu qurilmada
// saqlanadi (Sozlamalar → Posway printer da o'zgaradi). true — kassa printeriga.
let asking = null;
export function askWhereToPrint(kind) {
  const cfg = getHelperConfig();
  if (cfg.enabled || cfg.remote || cfg.remoteSet) return Promise.resolve(shouldSendRemote());
  if (!asking) asking = ask(kind).catch(() => false).finally(() => { asking = null; });
  return asking;
}
async function ask(kind) {
  const st = await Promise.race([api.printStation(), new Promise((r) => setTimeout(() => r(null), 3000))]);
  if (!st?.[kind]) return false;
  return new Promise((done) => {
    const el = document.createElement('div');
    el.className = 'modal-overlay';
    el.style.zIndex = 400;
    el.innerHTML = `<div class="modal where-print" role="alertdialog" aria-labelledby="where-print-h">
      <h3 id="where-print-h">🖨️ Chek qayerdan chiqsin?</h3>
      <p>Bir marta tanlaysiz, shu qurilma eslab qoladi.</p>
      <button type="button" class="btn" data-v="1">Kassa printeridan</button>
      <button type="button" class="btn secondary" data-v="0">Shu qurilmaga ulangan printerdan</button>
    </div>`;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const remote = b.dataset.v === '1';
      setHelperConfig({ ...getHelperConfig(), remote, remoteSet: true });
      el.remove();
      done(remote);
    });
    document.body.appendChild(el);
    el.querySelector('button').focus();
  });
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
    if (j.status === 'waiting') {
      printToast(`⏳ ${j.title} chiqmadi: ${j.error}. «Navbatdagi cheklar»da turibdi`, 'warn', 8000);
      queueChanged();
      return;
    }
    if (!warned && Date.now() - started > 15000) {
      warned = true;
      printToast('⏳ Kassa printeridan javob kutilmoqda...', 'warn', 0);
    }
  }
}

// Tugma ikki marta bosilsa, ikkita chek chiqmasin.
let last = { html: '', at: 0 };

// true — navbatga tushdi.
export async function sendToKassaPrinter(html, { kind = 'chek', widthMm, copies = 1, title } = {}) {
  if (last.html === html && Date.now() - last.at < 4000) return true;
  last = { html, at: Date.now() };
  try {
    printToast('🖨️ Kassa printeriga yuborilmoqda...', 'info', 0);
    const job = await api.createPrintJob({ kind, html, widthMm, copies, title });
    printToast('📨 Kassa printeriga yuborildi', 'info', 0);
    watch(job);
    return true;
  } catch (e) {
    // Internet yo'q: PDF oynasi ochilmaydi, internet kelganda ro'yxatga o'tadi.
    if (e.network && await holdPrint(html, { kind, widthMm, copies, title }, "Yuborilganda internet yo'q edi")) {
      printToast("⏳ Internet yo'q. Internet kelganda «Navbatdagi cheklar»ga o'tadi", 'warn', 7000);
      return true;
    }
    last = { html: '', at: 0 };
    printToast(e.message || "Kassa printeriga yuborib bo'lmadi", 'warn', 5000);
    return false;
  }
}
