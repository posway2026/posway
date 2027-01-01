// ---------------------------------------------------------------------
// POSWAY PRINTER (2026-12-09) — do'kon kompyuteridagi kichik yordamchi
// dastur (printer/PoswayPrinter.ps1) bilan aloqa.
//
// Yordamchi ishlayotgan va Sozlamalarda printerlar tanlangan bo'lsa:
//   chek     → chek printeriga,
//   etiketka → etiketka printeriga
// HECH QANDAY OYNASIZ ketadi. Yordamchi bo'lmasa (yoki xato bersa) —
// avvalgidek Chrome'ning chop etish oynasi ochiladi, ya'ni chop etish
// hech qachon to'xtab qolmaydi.
//
// Printer tanlovi SHU KOMPYUTERGA tegishli (har kompyuterda printer har xil),
// shuning uchun brauzer xotirasida (localStorage) saqlanadi.
// ---------------------------------------------------------------------

import { libText } from './localLib.js';
import { holdPrint } from './printHold.js';

// (2026-12-22) Printer o'chiqligini aniqlaydigan versiya.
export const HELPER_VERSION = '1.3.1';
export const helperOutdated = (v) => { const n = (x) => String(x || '0').split('.').reduce((a, b) => a * 1000 + Number(b), 0); return n(v) < n(HELPER_VERSION); };
// Printer holati (PoswayPrinter.ps1 beradi) — odamga tushunarli qilib.
const STATE_TEXT = { offline: "Printer o'chiq yoki ulanmagan", paper: "Printerda qog'oz tugagan", door: 'Printer qopqog\'i ochiq', paused: "Printer to'xtatib qo'yilgan (Windows)", stuck: 'Printer javob bermadi' };

export const HELPER_URL = 'http://localhost:17890';
const CFG_KEY = 'posway_printer_helper';
// Termoprinterlar aniqligi: 203 nuqta/dyuym. Rasmni aynan shu aniqlikda
// chizamiz — shunda shtrix-kod chiziqlari xiralashmaydi.
const PRINTER_DPI = 203;

// (2026-12-29) Telefon va planshetda printer yo'q: chek o'zi kassa printeriga ketadi.
export function isHandheld() {
  try {
    const ua = navigator.userAgent;
    // Katta planshetda Chrome o'zini kompyuter deb tanitadi (Macintosh yoki X11; Linux): sensorli ekrandan bilinadi.
    return /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh|X11; Linux/.test(ua) && navigator.maxTouchPoints > 1);
  } catch { return false; }
}

export function getHelperConfig() {
  try {
    const c = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
    if (c && typeof c === 'object') {
      return {
        enabled: !!c.enabled && !isHandheld(), // dastur faqat Windows'da ishlaydi
        chekPrinter: c.chekPrinter || '',
        labelPrinter: c.labelPrinter || '',
        // Etiketkani qo'lda nozik siljitish (mm): + o'ngga / pastga, − chapga / tepaga.
        labelOffsetX: Number(c.labelOffsetX) || 0,
        labelOffsetY: Number(c.labelOffsetY) || 0,
        // (2026-12-12) Chekni qo'lda chapga/o'ngga siljitish (mm).
        chekOffsetX: Number(c.chekOffsetX) || 0,
        // (2026-12-10) Bu qurilmada printer yo'q — kassa printeriga yuborish.
        // Odam o'zi tanlamagan bo'lsa (remoteSet) — telefonda yoqiq, kompyuterda o'chiq.
        remote: c.remoteSet ? !!c.remote : !!c.remote || isHandheld(),
        remoteSet: !!c.remoteSet,
        // (2026-12-21) Etiketka qog'ozi (40×30) o'lchamini Posway beradi — drayverda sozlanmagan bo'lsa.
        labelPaper: !!c.labelPaper,
      };
    }
  } catch {
    // localStorage ishlamasa — yordamchisiz
  }
  return { enabled: false, chekPrinter: '', labelPrinter: '', labelOffsetX: 0, labelOffsetY: 0, chekOffsetX: 0, remote: isHandheld(), remoteSet: false, labelPaper: false };
}

export function setHelperConfig(cfg) {
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
  } catch {
    // saqlab bo'lmasa — oddiy chop etish ishlayveradi
  }
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

export async function helperStatus() {
  try {
    const r = await withTimeout(fetch(`${HELPER_URL}/status`, { cache: 'no-store' }), 2500);
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.ok ? j : null;
  } catch {
    return null;
  }
}

// Tayyor bo'lmagan printerlar: { nomi: 'offline' | 'paper' ... }. null — bilib
// bo'lmadi (eski yordamchi): tayyor deb hisoblanadi.
export const printerStateText = (s) => STATE_TEXT[s] || '';
export async function printerStates(full = false) {
  try {
    const r = await withTimeout(fetch(`${HELPER_URL}/state`, { cache: 'no-store' }), 6000);
    if (!r.ok) return null;
    const j = await r.json();
    return full ? j : j.states || null;
  } catch {
    return null;
  }
}

// (2026-12-21) Printer nomidan qaysi biri chek, qaysi biri etiketka uchun
// ekanini topadi. Ishonchi komil bo'lmasa — bo'sh qoldiradi (odam tanlaydi).
const NOT_THERMAL = /pdf|xps|onenote|fax|laserjet|deskjet|officejet|inkjet|pixma|ecotank|canon|brother (hl|dcp|mfc)/i;
const LABEL_NAME = /etiket|label|barcode|zebra|\bZD\d|\bTSC\b|\bTTP|\bTDP|\bXP-?[A-Z]{0,2}\d{3}B|\b(2[03]|3[1-9]|4[0-9])\dB|godex|argox/i;
const CHEK_NAME = /chek|receipt|\bPOS|thermal|termo|\bTM-|rongta|\bRP-?\d|\bXP-?[A-Z]{0,2}\d{2,3}(?!\d*B)|\b(58|80)\s?(mm|c|series)?\b|gprinter|sunmi/i;
export function guessPrinters(names) {
  const list = (names || []).filter((n) => !NOT_THERMAL.test(n));
  const labels = list.filter((n) => LABEL_NAME.test(n));
  const cheks = list.filter((n) => !labels.includes(n) && CHEK_NAME.test(n));
  return { chek: cheks.length === 1 ? cheks[0] : '', label: labels.length === 1 ? labels[0] : '', usable: list.length };
}

// O'rnatuvchi faylni yuklab beradi (hammasi bitta faylda).
export async function downloadHelper() {
  const r = await fetch('/Posway-printer-ornatish.bat', { cache: 'no-store' });
  const text = r.ok ? await r.text() : '';
  if (!text.startsWith('@echo off')) throw new Error("Faylni yuklab bo'lmadi. Internetni tekshirib, qaytadan bosing.");
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  a.download = 'Posway-printer-ornatish.bat';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const H2C_URL = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';

async function loadScriptInto(win, src) {
  const code = await libText('html2canvas.js');
  return new Promise((resolve, reject) => {
    if (win.html2canvas) return resolve(win.html2canvas);
    const s = win.document.createElement('script');
    // (2026-12-15) Posway'ning o'zidagi nusxa — internetsiz ham ishlaydi.
    if (code) {
      s.textContent = code;
      win.document.head.appendChild(s);
      if (win.html2canvas) return resolve(win.html2canvas);
    }
    s.src = src;
    s.onload = () => (win.html2canvas ? resolve(win.html2canvas) : reject(new Error('html2canvas yuklanmadi')));
    s.onerror = () => reject(new Error('html2canvas yuklanmadi'));
    win.document.head.appendChild(s);
  });
}

// HTML'ni ko'rinmas ramkada chizib, PNG qiladi.
// (2026-12-12) Rasm eni printer nuqtalariga AYNAN teng qilib chiziladi
// (72 mm = 576 nuqta) — printer rasmni qayta kattalashtirib/kichraytirib
// "bo'yamaydi". Chek uchun (mono: true) har bir nuqta sof QORA yoki sof OQ
// qilinadi: harf chetidagi kulrang soyalar printerda qalinlashib, harflarni
// "shishirib" va shtrix-kod chiziqlarini bir-biriga yopishtirib yuborardi.
const MONO_THRESHOLD = 118; // 0..255 — shundan to'qroq nuqta qora bo'ladi
async function renderHtmlToPng(html, { widthMm, selector, mono = false }) {
  const dots = Math.round((widthMm / 25.4) * PRINTER_DPI);
  const cssW = (dots * 96) / PRINTER_DPI;
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${cssW}px;height:200px;border:0;visibility:hidden;`;
  document.body.appendChild(iframe);
  try {
    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    // Rasm (logo) va SVG chizilib bo'lishini kutamiz.
    await new Promise((r) => setTimeout(r, 150));
    const imgs = Array.from(doc.images || []);
    await Promise.all(imgs.map((im) => (im.complete ? null : new Promise((r) => { im.onload = r; im.onerror = r; }))));
    const h2c = await withTimeout(loadScriptInto(iframe.contentWindow, H2C_URL), 8000);
    const el = (selector && doc.querySelector(selector)) || doc.body;
    // Juda uzun ro'yxat (3 metrdan ortiq) rasmga sig'maydi — oddiy usulga.
    if ((el.scrollHeight * 25.4) / 96 > 3000) throw new Error('juda uzun');
    const scale = PRINTER_DPI / 96;
    const canvas = await withTimeout(
      h2c(el, { scale, backgroundColor: '#ffffff', logging: false, useCORS: true, windowWidth: el.scrollWidth }),
      10000
    );
    // (2026-12-12) Ba'zi kompyuterlarda (ekran masshtabi / brauzer zoom) rasm
    // kutilgandan kamroq yoki ko'proq piksel bo'lib chiqadi — chek qog'ozda
    // kichrayib, chapga siqilib qolardi. Endi rasm har doim AYNAN printer
    // eniga (72 mm = 575 nuqta) keltiriladi va shu enda chop etiladi.
    let out = canvas;
    if (canvas.width !== dots && canvas.width > 0) {
      out = document.createElement('canvas');
      out.width = dots;
      out.height = Math.max(1, Math.round((canvas.height * dots) / canvas.width));
      const ctx = out.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, 0, 0, out.width, out.height);
    }
    if (mono) toMono(out);
    const mmPerPx = 25.4 / PRINTER_DPI;
    return { dataUrl: out.toDataURL('image/png'), heightMm: out.height * mmPerPx, widthMm: dots * mmPerPx };
  } finally {
    iframe.remove();
  }
}

function toMono(canvas) {
  try {
    const ctx = canvas.getContext('2d');
    const im = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      // Shaffof joy — oq.
      const a = d[i + 3] / 255;
      const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) * a + 255 * (1 - a);
      const v = lum < MONO_THRESHOLD ? 0 : 255;
      d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
    }
    ctx.putImageData(im, 0, 0);
  } catch {
    // o'qib bo'lmasa — rasm o'zgarishsiz ketadi
  }
}

// ---------------------------------------------------------------------
// (2026-12-10) IKKI MARTA CHOP ETILMASLIGI UCHUN.
//
// Printer javob berguncha (5-10 soniya) tugma qayta bosilsa, ilgari ikkinchi
// buyruq ham ketib, 10 o'rniga 20 ta etiketka chiqardi. Endi har bir buyruq
// o'z raqamini (job_id) oladi va bajarilayotgan paytda XUDDI SHU buyruq
// (bir xil turi, nusxasi va mazmuni) yana kelsa — ikkinchisi yuborilmaydi.
// Mazmun bo'yicha solishtirishda etiketkadagi tasodifiy yashirin kod
// harflari hisobga olinmaydi. Har xil buyruqlar (masalan kirimdan keyin
// 10 xil mahsulot etiketkasi) bunga tegmaydi — hammasi ketma-ket, kutmasdan
// chiqadi. Birinchisi tugagach ataylab yana bosilsa — yangi buyruq, chiqadi.
// ---------------------------------------------------------------------
const inFlight = new Map(); // key → Promise<boolean>
const GRACE_MS = 1500; // tugagandan keyin ham qisqa vaqt (ikki marta bosish "sakrashi")

function jobKey(kind, copies, html) {
  const text = String(html || '').replace(/<div class="code"[^>]*>[^<]*<\/div>/g, '');
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return `${kind}|${copies}|${text.length}|${h}`;
}

function newJobId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// Kichik xabar (pastki burchakda) — "printerga yuborilmoqda / yuborildi".
let toastEl = null;
let toastTimer = null;
export function printToast(text, tone = 'info', ms = 2500) {
  try {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.setAttribute('role', 'status');
      toastEl.style.cssText = 'position:fixed;left:50%;bottom:' + (window.innerWidth < 900 ? '96px' : '24px') + ';transform:translateX(-50%);z-index:99999;padding:12px 20px;border-radius:12px;font-weight:800;font-size:17px;box-shadow:0 6px 24px rgba(0,0,0,.25);pointer-events:none;transition:opacity .2s;';
      document.body.appendChild(toastEl);
    }
    const colors = { info: ['#1e3a8a', '#fff'], ok: ['#15803d', '#fff'], warn: ['#c2410c', '#fff'] };
    const [bg, fg] = colors[tone] || colors.info;
    toastEl.style.background = bg;
    toastEl.style.color = fg;
    toastEl.textContent = text;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    if (ms > 0) toastTimer = setTimeout(() => { if (toastEl) toastEl.style.opacity = '0'; }, ms);
  } catch {
    // xabar chiqmasa ham chop etish davom etadi
  }
}

// true — yordamchi orqali chop etildi; false — oddiy usulga o'tish kerak.
export async function printViaHelper(html, opts = {}) {
  const { kind = 'chek', copies = 1 } = opts;
  const key = jobKey(kind, copies, html);
  if (inFlight.has(key)) {
    printToast("⏳ Bu buyruq hali bajarilmoqda — qayta bosmang", 'warn');
    return inFlight.get(key);
  }
  printToast(kind === 'label' ? '🖨️ Etiketka printerga yuborilmoqda...' : '🖨️ Printerga yuborilmoqda...', 'info', 0);
  const p = printViaHelperDetail(html, { ...opts, jobId: newJobId() }).then(async (r) => {
    let ok = r.ok;
    if (ok) printToast('✅ Printerga yuborildi', 'ok');
    // (2026-12-22) Printer o'chiq: oyna ochilmaydi, chek ro'yxatda kutadi.
    else if (r.state && await holdPrint(html, { ...opts, kind, copies }, r.error)) {
      ok = true;
      printToast(`⏳ ${r.error}. ${kind === 'label' ? 'Etiketka' : 'Chek'} «Navbatdagi cheklar»da turibdi`, 'warn', 7000);
    } else printToast("Posway printer javob bermadi — oddiy oyna ochiladi", 'warn', 3500);
    setTimeout(() => inFlight.delete(key), GRACE_MS);
    return ok;
  });
  inFlight.set(key, p);
  return p;
}

// { ok } yoki { ok: false, state, error } — state bo'lsa printerning o'zi tayyor emas.
export async function printViaHelperDetail(html, { kind = 'chek', widthMm, copies = 1, jobId } = {}) {
  const cfg = getHelperConfig();
  if (!cfg.enabled) return { ok: false };
  const printer = kind === 'label' ? cfg.labelPrinter : cfg.chekPrinter;
  if (!printer) return { ok: false, error: `Bu kompyuterda ${kind === 'label' ? 'etiketka' : 'chek'} printeri tanlanmagan` };
  try {
    const isLabel = kind === 'label';
    const img = await renderHtmlToPng(html, { widthMm, selector: isLabel ? '.label' : null, mono: !isLabel });
    const job = {
      kind,
      printer,
      image: img.dataUrl,
      // (2026-12-12) Chek: rasm eni printer nuqtalariga aynan teng (1 piksel = 1 nuqta).
      widthMm: isLabel ? widthMm : img.widthMm,
      // Etiketka — drayverdagi qog'oz (40×30); chek — mazmuniga qarab uzunlik.
      // +15 mm zaxira: printerning tepa/past chekka bo'shliqlari oxirgi qatorlarni yeb qo'ymasligi uchun.
      heightMm: isLabel ? (cfg.labelPaper ? 30 : 0) : Math.max(widthMm + 10, Math.ceil(img.heightMm) + 15),
      copies: Math.max(1, Math.min(200, Math.round(Number(copies) || 1))),
      offsetXMm: isLabel ? cfg.labelOffsetX : cfg.chekOffsetX,
      offsetYMm: isLabel ? cfg.labelOffsetY : 0,
      // (2026-12-10) Buyruq raqami — har bosish o'zinikini oladi.
      jobId,
    };
    const r = await withTimeout(
      fetch(`${HELPER_URL}/print`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(job) }),
      30000
    );
    const j = await r.json().catch(() => null);
    if (r.ok && j && j.ok) return { ok: true };
    if (j && STATE_TEXT[j.state]) return { ok: false, state: j.state, error: STATE_TEXT[j.state] };
    console.warn('Posway printer xatosi:', j && j.error);
    return { ok: false, error: `Printer xatosi: ${(j && j.error) || ''}`.trim() };
  } catch (e) {
    console.warn('Posway printer bilan bog\'lanib bo\'lmadi:', e && e.message);
    return { ok: false, error: 'Posway printer javob bermadi' };
  }
}
