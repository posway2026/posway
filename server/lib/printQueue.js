// ---------------------------------------------------------------------
// (2026-12-10) UMUMIY PRINTER NAVBATI ("ekotizim").
//
// Telefon / planshet / Telegram Mini App'da printer yo'q. U yerdan chop
// etilgan chek yoki etiketka shu navbatga tushadi; "Posway printer"
// o'rnatilgan KASSA KOMPYUTERI (Posway ochiq) har 3 soniyada oladi va chiqaradi.
//
// (2026-12-22) Kompyuter yoki printer o'chiq bo'lsa, eski chek keyin O'ZI
// CHIQMAYDI. HOLD_MS ichida olinmagan buyruq «waiting» bo'ladi — «Navbatdagi
// cheklar» bo'limida turadi, odam «Chiqarish» desa chiqadi, «Kerak emas»
// desa ro'yxatdan olinadi. Kompyuter ishlab turib, boshqa chek bilan band
// bo'lsa — kutadi, bu kechikish hisoblanmaydi.
//
// Holatlar: pending → printing → done | waiting.
// Chiqmaganlari bazada ham turadi (server qayta yonsa yo'qolmaydi), 7 kun.
// ---------------------------------------------------------------------

import { currentBranchId, loadPrintJobs, savePrintJob, deletePrintJobs } from '../db/store.js';

const HOLD_MS = Number(process.env.PRINT_HOLD_MS) || 30 * 1000;
const ALIVE_MS = 12 * 1000; // kompyuter shuncha vaqt so'ramasa — o'chiq
const CLAIM_TIMEOUT_MS = 2 * 60 * 1000;
const KEEP_MS = 7 * 24 * 3600 * 1000;
const DONE_MS = 3600 * 1000;
const MAX_JOBS = 500;

const jobs = (await loadPrintJobs().catch((err) => {
  console.log(`⚠️ Chop etish navbati o'qilmadi: ${err.message}`);
  return [];
})).map((j) => (j.status === 'printing' ? { ...j, status: 'waiting', error: 'Server qayta yondi, chiqqan-chiqmagani noma\'lum' } : j));
let seq = jobs.reduce((m, j) => Math.max(m, j.id), Math.floor(Date.now() / 1000)); // raqam takrorlanmasin
const seen = new Map(); // `filial:tur` → kassa kompyuteri oxirgi so'ragan vaqt

const save = (j) => { savePrintJob(j).catch((err) => console.log(`⚠️ Chek navbati saqlanmadi: ${err.message}`)); };
const drop = (ids) => { if (ids.length) deletePrintJobs(ids).catch((err) => console.log(`⚠️ Chek navbati tozalanmadi: ${err.message}`)); };
function hold(j, error) {
  j.status = 'waiting';
  j.error = error;
  j.waitMs = Date.now();
  save(j);
}

function cleanup() {
  const now = Date.now();
  const gone = [];
  for (let i = jobs.length - 1; i >= 0; i--) {
    if (now - jobs[i].createdMs > (jobs[i].status === 'done' ? DONE_MS : KEEP_MS)) gone.push(...jobs.splice(i, 1));
  }
  while (jobs.length > MAX_JOBS) {
    const i = jobs.findIndex((j) => j.status === 'done');
    gone.push(...jobs.splice(Math.max(0, i), 1));
  }
  drop(gone.filter((j) => j.status !== 'done').map((j) => j.id));
  const busy = new Set(jobs.filter((j) => j.status === 'printing').map((j) => j.branch));
  for (const j of jobs) {
    if (j.status === 'printing' && now - j.claimedMs > CLAIM_TIMEOUT_MS) hold(j, "Kompyuter javob bermadi. Chiqqan bo'lishi ham mumkin, qog'ozni tekshiring");
    else if (j.status === 'pending' && now - j.sentMs > HOLD_MS && !busy.has(j.branch) && now - (seen.get(`${j.branch}:${j.kind}`) || 0) > ALIVE_MS) {
      hold(j, "Kassa kompyuteri o'chiq yoki internetsiz edi");
    }
  }
}

const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
function publicJob(j, withHtml = false) {
  const out = {
    id: j.id, kind: j.kind, title: j.title, copies: j.copies, widthMm: j.widthMm, status: j.status, error: j.error || '',
    created_at: iso(j.createdMs), waiting_since: j.status === 'waiting' ? iso(j.waitMs || j.createdMs) : null, printed_at: iso(j.printedMs),
    created_by: j.createdBy, station: j.station || null,
  };
  if (withHtml) out.html = j.html;
  return out;
}
const mine = (id) => jobs.find((x) => x.id === Number(id) && x.branch === currentBranchId());

export function addJob({ kind, html, widthMm, copies, title, createdBy, userId, held }) {
  cleanup();
  if (!['chek', 'label'].includes(kind)) return { error: "Noto'g'ri turdagi buyruq" };
  const h = String(html || '');
  if (!h || h.length > 3 * 1024 * 1024) return { error: "Chop etiladigan hujjat bo'sh yoki juda katta" };
  const now = Date.now();
  const job = {
    id: ++seq,
    branch: currentBranchId(), // chek o'z filialining printeridan chiqadi
    kind, html: h,
    widthMm: Number(widthMm) || (kind === 'label' ? 40 : 72),
    copies: Math.max(1, Math.min(200, Math.round(Number(copies) || 1))),
    title: String(title || (kind === 'label' ? 'Etiketka' : 'Chek')).slice(0, 120),
    status: 'pending', error: '',
    createdMs: now, sentMs: now, waitMs: 0, claimedMs: 0, printedMs: 0,
    createdBy: createdBy || '', userId: userId ?? null, station: null,
  };
  // Printer o'chiqligini kompyuterning o'zi aytdi — darrov ro'yxatga.
  if (held) {
    job.status = 'waiting';
    job.waitMs = now;
    job.error = String(held).slice(0, 200);
  }
  jobs.push(job);
  save(job);
  return { job: publicJob(job) };
}

// Kassa kompyuteri: navbatdagi buyruqlarni oladi (eng eskisi birinchi).
// kinds — shu kompyuterda printeri tanlangan turlar.
export function claimJobs(station, kinds, limit = 5) {
  cleanup(); // avval kechikkanlari ajratiladi, keyin kompyuter «ishlayapti» deb belgilanadi
  const branch = currentBranchId();
  const can = Array.isArray(kinds) && kinds.length ? kinds : ['chek', 'label'];
  for (const k of can) seen.set(`${branch}:${k}`, Date.now());
  const out = [];
  for (const j of jobs) {
    if (out.length >= limit) break;
    if (j.status !== 'pending' || j.branch !== branch || !can.includes(j.kind)) continue;
    j.status = 'printing';
    j.claimedMs = Date.now();
    j.station = String(station || 'kassa').slice(0, 60);
    out.push(publicJob(j, true));
  }
  return out;
}

// Shu filialda kassa kompyuteri hozir ishlab turibdimi (yangi qurilmaga taklif qilish uchun).
export function stationReady(kind) {
  return Date.now() - (seen.get(`${currentBranchId()}:${kind}`) || 0) <= ALIVE_MS;
}

export function finishJob(id, ok, error) {
  const j = mine(id);
  if (!j) return { error: 'Buyruq topilmadi' };
  if (ok) {
    j.status = 'done';
    j.printedMs = Date.now();
    j.error = '';
    j.html = '';
    drop([j.id]);
  } else if (j.status !== 'done') hold(j, String(error || 'Printer xatosi').slice(0, 200));
  return { job: publicJob(j) };
}

// «Chiqarish»: yana navbatga. Kompyuter o'chiq bo'lsa, HOLD_MS dan keyin ro'yxatga qaytadi.
export function releaseJobs(ids) {
  cleanup();
  let n = 0;
  for (const id of Array.isArray(ids) ? ids : []) {
    const j = mine(id);
    if (!j || j.status !== 'waiting') continue;
    j.status = 'pending';
    j.error = '';
    j.sentMs = Date.now();
    save(j);
    n += 1;
  }
  return n;
}
// «Kerak emas»: faqat chop etish bekor bo'ladi, sotuvga tegilmaydi.
export function dismissJobs(ids) {
  const want = new Set((Array.isArray(ids) ? ids : []).map(Number));
  const gone = [];
  for (let i = jobs.length - 1; i >= 0; i--) {
    if (want.has(jobs[i].id) && jobs[i].branch === currentBranchId() && jobs[i].status === 'waiting') gone.push(jobs.splice(i, 1)[0].id);
  }
  drop(gone);
  return gone.length;
}

export function getJob(id, withHtml = false) {
  cleanup();
  const j = mine(id);
  return j ? publicJob(j, withHtml) : null;
}
export function listWaiting() {
  cleanup();
  return jobs.filter((j) => j.branch === currentBranchId() && j.status === 'waiting').map((j) => publicJob(j)).reverse();
}
