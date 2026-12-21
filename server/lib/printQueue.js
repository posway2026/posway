// ---------------------------------------------------------------------
// (2026-12-10) UMUMIY PRINTER NAVBATI ("ekotizim").
//
// Telefon / planshet / Telegram Mini App'da printer yo'q. U yerdan chop
// etilgan chek yoki etiketka shu navbatga tushadi; "Posway printer"
// yordamchisi o'rnatilgan KASSA KOMPYUTERI (Posway ochiq turganda) har bir
// necha soniyada navbatni tekshiradi, buyruqni oladi va o'z printeridan
// chiqaradi. Kompyuter o'chiq bo'lsa — buyruq navbatda kutadi va kompyuter
// yoqilgach chiqadi.
//
// Navbat SERVER XOTIRASIDA turadi (bazaga yozilmaydi — chek HTML'i katta,
// bazani shishirmasin). Server qayta ishga tushsa, hali chiqmagan buyruqlar
// yo'qoladi — telefonda "qayta yuboring" deb ko'rinadi. 24 soatdan eski
// buyruqlar o'chiriladi.
// ---------------------------------------------------------------------

import { currentBranchId } from '../db/store.js';

const jobs = []; // eng yangisi oxirida
let seq = 0;
const MAX_JOBS = 300;
const TTL_MS = 24 * 3600 * 1000;
const CLAIM_TIMEOUT_MS = 2 * 60 * 1000; // olingan, lekin javob kelmasa — qayta navbatga

function cleanup() {
  const now = Date.now();
  for (let i = jobs.length - 1; i >= 0; i--) {
    if (now - jobs[i].createdMs > TTL_MS) jobs.splice(i, 1);
  }
  while (jobs.length > MAX_JOBS) jobs.shift();
  for (const j of jobs) {
    if (j.status === 'printing' && now - j.claimedMs > CLAIM_TIMEOUT_MS) {
      j.status = 'pending';
      j.claimedMs = 0;
      j.station = null;
    }
  }
}

function publicJob(j, withHtml = false) {
  const out = {
    id: j.id,
    kind: j.kind,
    title: j.title,
    copies: j.copies,
    widthMm: j.widthMm,
    status: j.status,
    error: j.error || '',
    created_at: new Date(j.createdMs).toISOString(),
    printed_at: j.printedMs ? new Date(j.printedMs).toISOString() : null,
    created_by: j.createdBy,
    station: j.station || null,
  };
  if (withHtml) out.html = j.html;
  return out;
}

export function addJob({ kind, html, widthMm, copies, title, createdBy, userId }) {
  cleanup();
  if (!['chek', 'label'].includes(kind)) return { error: "Noto'g'ri turdagi buyruq" };
  const h = String(html || '');
  if (!h || h.length > 3 * 1024 * 1024) return { error: "Chop etiladigan hujjat bo'sh yoki juda katta" };
  const job = {
    id: ++seq,
    branch: currentBranchId(), // telefondan yuborilgan chek o'z filialining printeridan chiqadi
    kind,
    html: h,
    widthMm: Number(widthMm) || (kind === 'label' ? 40 : 72),
    copies: Math.max(1, Math.min(200, Math.round(Number(copies) || 1))),
    title: String(title || (kind === 'label' ? 'Etiketka' : 'Chek')).slice(0, 80),
    status: 'pending',
    createdMs: Date.now(),
    createdBy: createdBy || '',
    userId: userId ?? null,
    claimedMs: 0,
    printedMs: 0,
    station: null,
  };
  jobs.push(job);
  return { job: publicJob(job) };
}

// Kassa kompyuteri: navbatdagi buyruqlarni oladi (eng eskisi birinchi).
export function claimJobs(station, limit = 5) {
  cleanup();
  const out = [];
  for (const j of jobs) {
    if (out.length >= limit) break;
    if (j.status !== 'pending' || j.branch !== currentBranchId()) continue;
    j.status = 'printing';
    j.claimedMs = Date.now();
    j.station = String(station || 'kassa').slice(0, 60);
    out.push(publicJob(j, true));
  }
  return out;
}

export function finishJob(id, ok, error) {
  const j = jobs.find((x) => x.id === Number(id) && x.branch === currentBranchId());
  if (!j) return { error: 'Buyruq topilmadi' };
  if (ok) {
    j.status = 'done';
    j.printedMs = Date.now();
    j.error = '';
    j.html = ''; // chiqdi — xotirani bo'shatamiz
  } else {
    j.status = 'failed';
    j.error = String(error || 'Printer xatosi').slice(0, 200);
  }
  return { job: publicJob(j) };
}

export function retryJob(id) {
  const j = jobs.find((x) => x.id === Number(id) && x.branch === currentBranchId());
  if (!j) return { error: 'Buyruq topilmadi' };
  if (!j.html) return { error: "Bu buyruq allaqachon chiqqan" };
  j.status = 'pending';
  j.error = '';
  j.claimedMs = 0;
  return { job: publicJob(j) };
}

export function getJob(id) {
  cleanup();
  const j = jobs.find((x) => x.id === Number(id) && x.branch === currentBranchId());
  return j ? publicJob(j) : null;
}

export function listJobs() {
  cleanup();
  return jobs.filter((j) => j.branch === currentBranchId()).slice(-50).reverse().map((j) => publicJob(j));
}

export function pendingCount() {
  cleanup();
  return jobs.filter((j) => j.status === 'pending' && j.branch === currentBranchId()).length;
}
