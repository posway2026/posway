// ---------------------------------------------------------------------
// (2026-12-15) ZAXIRA NUSXA va TIKLASH.
//
// Nusxa — butun Posway bitta faylda (siqilgan). Ikki joyda turadi:
//   1) bazaning o'zida alohida jadvalda (oxirgi 14 kunlik + 10 ta boshqa),
//   2) har kecha egasining Telegram botida fayl bo'lib (baza butunlay
//      yo'qolsa ham Posway'ni shundan tiklasa bo'ladi).
//
// Tiklashdan OLDIN hozirgi holat doim avtomatik nusxalanadi — xato
// bosilsa, orqaga qaytarish mumkin.
// ---------------------------------------------------------------------

import crypto from 'crypto';
import zlib from 'zlib';
import { readData, writeData, replaceData, saveSnapshot, whenSaved, dataVersion, currentBranchId, branchName, isMultiBranch, allBranches, sharedData, writeShared, createBranchDoc, findBranch, runInBranch, MAIN_BRANCH, forEachBranch, listSnapshots, readSnapshot, deleteSnapshot, markSnapshotSent } from '../db/store.js';
import { archives, packArchives, unpackArchives } from './yearArchive.js';
import { computeCashPosition } from './cashbook.js';
import { TASHKENT_OFFSET_MS } from './snapshot.js';
import { isConfigured, getOwnerIds, sendDocument } from './telegram.js';
import { fmtDateTime } from './customerBot.js';
import { sendPhotosToOwners, PHOTO_FORMAT } from './photoBackup.js';

const FORMAT = 'posway-zaxira';
const VERSION = 1;
const NIGHT_HOUR = 23; // Toshkent vaqti
// Faylga (Telegram'ga) tushmaydigan maxfiy ulanish kalitlari.
const SECRET_META = ['mcp_tokens', 'mcp_clients', 'mcp_log'];

const arr = (x) => (Array.isArray(x) ? x : []);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const tashkentDay = (ms) => new Date(ms + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);

// Nusxada nima borligini odam ko'rib tekshirishi uchun.
export function describeData(data) {
  const products = arr(data.products).filter((p) => !p.is_deleted);
  const cash = computeCashPosition(data);
  const sales = arr(data.sales).filter((s) => !s.is_manual_debt);
  // Yillik arxivga o'tgan cheklar ham shu do'konniki: nusxa bilan birga yuradi.
  const old = archives(data).reduce((s, a) => s + (Number(a.sales) || 0) - arr(a.revived?.sales).length, 0);
  return {
    products: products.length,
    units: Math.round(products.reduce((s, p) => s + (Number(p.quantity) || 0), 0) * 1000) / 1000,
    customers: arr(data.customers).filter((c) => !c.is_deleted).length,
    sales: sales.length + old,
    last_sale_id: sales.reduce((m, s) => Math.max(m, Number(s.id) || 0), archives(data).reduce((m, a) => Math.max(m, Number(a.last_sale) || 0), 0)),
    debt: Math.round(arr(data.sales).reduce((s, x) => s + Number(x.debt_remaining ?? x.debt_amount ?? 0), 0)),
    cash: Math.round(cash.cashOnHand),
    card: Math.round(cash.cardOnHand),
    ...(Object.values(cash.wallets).some(Boolean) ? { qr: Object.values(cash.wallets).reduce((a, x) => a + x, 0) } : {}),
    users: arr(data.users).length,
  };
}

// Fayl uchun nusxa yillik arxivlari bilan: bitta fayldan hammasi tiklanadi.
export async function buildFile(data, created_at) {
  return buildBackup(data, { forFile: true, created_at, packed: await packArchives(data) });
}

function buildBackup(data, { forFile = false, created_at = new Date().toISOString(), packed } = {}) {
  // Xodimlar umumiy ro'yxati filial nusxasiga ham kiradi (tiklashda faqat
  // asosiy filial nusxasidan olinadi).
  let src = { ...data, users: data.users };
  if (forFile) {
    const meta = { ...(data.meta || {}) };
    for (const k of SECRET_META) delete meta[k];
    src = { ...data, meta, users: arr(data.users).map(({ password_vault, ...u }) => u) };
  }
  const payload = JSON.stringify(src);
  const info = describeData(data);
  const id = currentBranchId();
  // Asosiy filial nusxasida filiallar ro'yxati va jo'natmalar ham bor.
  const shared = id === MAIN_BRANCH && allBranches().length > 1 ? { ...sharedData(), bots: undefined, jwt_secret: undefined } : undefined; // bot tokeni nusxaga kirmaydi
  const buffer = zlib.gzipSync(JSON.stringify({ format: FORMAT, version: VERSION, created_at, info, branch: { id, name: branchName(id) }, shared, archives: packed?.length ? packed : undefined, sha256: sha(payload), payload }));
  return { buffer, info, created_at };
}

export function backupFileName(iso) {
  const d = new Date(Date.parse(iso) + TASHKENT_OFFSET_MS).toISOString();
  const branch = isMultiBranch() ? `${branchName().replace(/[^\p{L}\p{N}]+/gu, '-')}-` : '';
  return `Posway-zaxira-${branch}${d.slice(0, 10)}-${d.slice(11, 16).replace(':', '-')}.posway`;
}

// Faylni ochadi va butunligini tekshiradi. Xato bo'lsa { error }.
export function parseBackup(buffer) {
  let box;
  try {
    box = JSON.parse(zlib.gunzipSync(buffer, { maxOutputLength: 400 * 1024 * 1024 }).toString('utf8'));
  } catch {
    return { error: "Bu Posway zaxira fayli emas yoki fayl buzilgan" };
  }
  if (box?.format === PHOTO_FORMAT) return { error: 'Bu rasmlar fayli. Uni «Rasmlarni tiklash» tugmasi bilan yuklang' };
  if (!box || box.format !== FORMAT || typeof box.payload !== 'string') return { error: 'Bu Posway zaxira fayli emas' };
  if (Number(box.version) > VERSION) return { error: "Bu nusxa yangiroq Posway'dan olingan — avval Posway'ni yangilang" };
  if (sha(box.payload) !== box.sha256) return { error: 'Fayl buzilgan (tekshiruv mos kelmadi) — boshqa nusxani tanlang' };
  const data = JSON.parse(box.payload);
  for (const k of ['users', 'products', 'customers', 'sales', 'sale_items', 'cash_movements']) {
    if (!Array.isArray(data[k])) return { error: `Nusxa to'liq emas (${k} yo'q)` };
  }
  // Bir filialning nusxasi boshqasining ustiga tiklanib ketmasin.
  const from = box.branch || { id: MAIN_BRANCH, name: 'asosiy filial' };
  if (Number(from.id) !== currentBranchId()) return { error: `Bu nusxa «${from.name}» filialiniki. Avval o'sha filialga o'tib, keyin tiklang` };
  return { data, created_at: box.created_at, info: describeData(data), shared: box.shared, archives: box.archives };
}

// Hozirgi holatni bazaga nusxalaydi. Nusxa yozilayotganda sotuv bo'lib
// qolsa — yangisi bilan qayta olinadi, hech narsa nusxadan tushib qolmaydi.
async function snapshotNow(reason) {
  for (let i = 0; ; i++) {
    const version = dataVersion();
    const b = buildBackup(readData());
    const id = await saveSnapshot({ reason, info: b.info, buffer: b.buffer });
    if (dataVersion() === version || i >= 4) return { ...b, id };
  }
}

export async function createBackup(reason = "qo'lda") {
  return snapshotNow(reason);
}

export async function sendBackupToOwners(title, prepared = null) {
  if (!isConfigured()) return 0;
  const b = prepared || await buildFile(readData());
  const i = b.info;
  const caption = [
    `💾 ${title} — ${fmtDateTime(b.created_at)}`,
    ...(isMultiBranch() ? [`🏢 ${branchName()}`] : []),
    `📦 ${i.products} mahsulot · 👥 ${i.customers} mijoz · 🧾 ${i.sales} chek`,
    "Posway'ni tiklash uchun kerak bo'ladi: o'chirmang va hech kimga yubormang.",
  ].join('\n');
  let sent = 0;
  for (const id of getOwnerIds()) {
    try {
      await sendDocument(id, b.buffer, backupFileName(b.created_at), caption, 'application/gzip');
      sent += 1;
    } catch (err) {
      console.log(`❌ Zaxira nusxa ${id} ga yuborilmadi: ${err.message}`);
    }
  }
  return sent;
}

// ---------- (2026-12-15) Ro'yxatdagi nusxani o'chirish ----------
// Eng oxirgi kechki nusxa o'chirilmaydi: Telegram ochilmay qolsa, Posway'ni
// shu qutqaradi. Boshqasi botga bormagan bo'lsa — AVVAL fayli botga
// yuboriladi, yetib bormasa o'chirilmaydi.
const deleting = new Set();
export async function removeBackup(id) {
  const list = await listSnapshots();
  const row = list.find((b) => Number(b.id) === Number(id));
  if (!row) return { status: 404, error: 'Bu nusxa allaqachon o\'chirilgan' };
  const lastNightly = list.find((b) => b.reason === 'kunlik');
  if (lastNightly && Number(lastNightly.id) === Number(row.id)) return { status: 400, error: "Oxirgi kechki nusxani o'chirib bo'lmaydi — Posway'ni shu qutqaradi. Ertaga yangisi olingach, buni o'chirsa bo'ladi." };
  if (deleting.has(row.id)) return { status: 409, error: "O'chirilmoqda — kuting" };
  deleting.add(row.id);
  try {
    let sent = false;
    if (!row.info?.sent && isConfigured() && getOwnerIds().length > 0) {
      const parsed = parseBackup(await readSnapshot(row.id));
      if (!parsed.error) {
        const file = await buildFile(parsed.data, parsed.created_at);
        if ((await sendBackupToOwners("Ro'yxatdan o'chirilgan nusxa", file)) === 0) return { status: 400, error: "Nusxani botga yuborib bo'lmadi, shuning uchun o'chirilmadi. Birozdan keyin qayta urinib ko'ring." };
        sent = true;
      }
    }
    await deleteSnapshot(row.id);
    return { success: true, sent_to_bot: sent };
  } finally {
    deleting.delete(row.id);
  }
}

// ---------- Tiklash ----------
export async function restoreBackup(parsed, adminId) {
  const lost = await unpackArchives(parsed.data, parsed.archives);
  if (lost) return { error: lost };
  const before = await snapshotNow('tiklashdan oldin');
  const cur = readData();
  const next = parsed.data;
  const admin = cur.users.find((u) => Number(u.id) === Number(adminId));

  // Tiklayotgan egasi hozirgi login-paroli bilan qoladi — eski nusxadagi
  // unutilgan parol bilan Posway'dan tashqarida qolib ketmasin.
  next.users = arr(next.users).filter((u) => Number(u.id) !== Number(admin.id) && u.username !== admin.username);
  next.users.unshift({ ...admin });
  // Faylda xodim parolining egasiga ko'rinadigan nusxasi yo'q — hozirgisidan.
  for (const u of next.users) {
    if (u.password_vault) continue;
    const same = cur.users.find((x) => Number(x.id) === Number(u.id) && x.password_hash === u.password_hash);
    if (same?.password_vault) u.password_vault = same.password_vault;
  }
  // Raqamlar orqaga qaytmaydi: yo'qolgan davrdagi chek raqami boshqa sotuvga berilmasin.
  next.seq = { ...(next.seq || {}) };
  for (const [k, v] of Object.entries(cur.seq || {})) next.seq[k] = Math.max(Number(next.seq[k]) || 0, Number(v) || 0);
  next.meta = { ...(next.meta || {}) };
  for (const k of [...SECRET_META, 'license', 'backup', 'photos_sent', 'lastDailyDay', 'lastDailyAt', 'lastAutoReportDay', 'lastAutoReportAt']) {
    if (cur.meta?.[k] !== undefined) next.meta[k] = cur.meta[k];
  }
  replaceData(next);
  // Butun server yangidan qurilganda: filiallar ro'yxati asosiy nusxadan
  // tiklanadi, har filialning o'zi esa bo'sh ochiladi — keyin o'z nusxasidan.
  if (parsed.shared && currentBranchId() === MAIN_BRANCH && allBranches().length === 1) {
    for (const b of arr(parsed.shared.branches)) {
      if (Number(b.id) > MAIN_BRANCH && !findBranch(b.id)) createBranchDoc(Number(b.id));
    }
    Object.assign(sharedData(), parsed.shared);
    writeShared();
  }
  const saved = await whenSaved(20000);
  return { saved, info: describeData(readData()), undo_id: before.id };
}

// ---------- Noldan boshlash ----------
// Sinov yozuvlarini o'chirib, haqiqiy savdoni toza daftardan boshlash.
const WIPE = [
  'goods_trips', 'supplier_advances', 'cancelled_kirims', 'opening_docs',
  'sales', 'sale_items', 'debt_payments', 'cash_movements', 'cash_adjustments', 'cash_closes',
  'supplier_debts', 'supplier_debt_payments', 'supplier_returns', 'kirim_documents', 'pending_kirims',
  'stock_movements', 'stock_transfers', 'stock_writeoffs', 'stock_losses', 'stock_counts', 'kit_disassemblies',
  'low_stock_alerts', 'bot_orders', 'staff_days', 'staff_log', 'notices',
];
const WIPE_META = ['owner_bot_state', 'shop_bot_state', 'deleted_old_debts', 'product_merges', 'ad_counts', 'work_start', 'archives'];

// Toza ma'lumotni hisoblab beradi (berilgan obyektni o'zgartirmaydi).
export function cleanStart(source, { keepProducts = true, keepCustomers = true, keepSuppliers = true } = {}) {
  const d = structuredClone(source);
  for (const k of WIPE) {
    d[k] = [];
    if (d.seq) d.seq[k] = 0; // cheklar yana #1 dan boshlanadi
  }
  if (!d.meta) d.meta = {};
  for (const k of WIPE_META) delete d.meta[k];
  // Mahsulot va mijoz sanog'i davom etadi: shtrix-kod mahsulot raqamidan
  // yasaladi — eski etiketka yangi mahsulotga to'g'ri kelib qolmasin.
  if (keepProducts) {
    d.products = arr(d.products).filter((p) => !p.is_deleted);
    const live = new Set(d.products.map((p) => Number(p.id)));
    for (const p of d.products) {
      p.quantity = 0;
      p.stock = {};
      p.sold_count = 0;
      p.sales_count = 0;
      delete p.last_sold_at;
      delete p.merged_from;
      // Hammasi birdan 0 bo'ladi — zakas guruhiga "TUGADI" yog'ilmasin.
      p.low_alert_active = true;
      p.low_alert_id = null;
      p.out_alert_active = true;
      if (p.kit_parent_id != null && !live.has(Number(p.kit_parent_id))) {
        delete p.kit_parent_id;
        delete p.kit_qty_per;
      }
      if (Array.isArray(p.kit_parts)) p.kit_parts = p.kit_parts.filter((k) => live.has(Number(k.product_id)));
    }
  } else {
    d.products = [];
    delete d.meta.product_pairs_dismissed;
  }
  d.customers = keepCustomers ? arr(d.customers).filter((c) => !c.is_deleted) : [];
  if (keepSuppliers) {
    // Telefoni yozilmagan, faqat kirimda uchragan ta'minotchilar ham qolsin.
    const profiles = { ...(d.meta.supplier_profiles || {}) };
    for (const s of [...arr(source.supplier_debts), ...arr(source.supplier_debt_payments)]) {
      if (s.supplier_name && !profiles[s.supplier_name]) profiles[s.supplier_name] = { phone: '' };
    }
    d.meta.supplier_profiles = profiles;
  } else {
    delete d.meta.supplier_profiles;
  }
  return d;
}

export async function startFromZero(options, byName) {
  // Nusxa bazaga yozilmasa — xato chiqadi va hech narsa o'chirilmaydi.
  const before = await snapshotNow('noldan boshlashdan oldin');
  const file = await buildFile(readData());
  const next = cleanStart(readData(), options);
  next.meta.started_clean_at = new Date().toISOString();
  next.meta.started_clean_by = byName || '';
  replaceData(next);
  const saved = await whenSaved(20000);
  const sent = await sendBackupToOwners("Noldan boshlashdan OLDINGI to'liq nusxa", file).catch(() => 0);
  if (sent > 0) await markSnapshotSent(before.id).catch(() => {});
  return { saved, sent_to_bot: sent, undo_id: before.id, info: describeData(readData()) };
}

// ---------- Har kecha ----------
let running = false;
export async function runNightlyBackup(nowMs = Date.now()) {
  if (running) return { skipped: true };
  const hour = new Date(nowMs + TASHKENT_OFFSET_MS).getUTCHours();
  // 23:00 dan keyin — bugungi nusxa; undan oldin — kechagisi olinganmi.
  const due = hour >= NIGHT_HOUR ? tashkentDay(nowMs) : tashkentDay(nowMs - 86400000);
  const st = readData().meta?.backup || {};
  const needDb = !st.db_day || st.db_day < due;
  const needBot = isConfigured() && getOwnerIds().length > 0 && (!st.bot_day || st.bot_day < due);
  if (!needDb && !needBot) return { skipped: true };
  running = true;
  const patch = {};
  try {
    let snapId = null;
    if (needDb) {
      snapId = (await snapshotNow('kunlik')).id;
      patch.db_day = due;
      patch.db_at = new Date().toISOString();
    }
    if (needBot) {
      const sent = await sendBackupToOwners('Kunlik zaxira nusxa');
      if (sent > 0) {
        if (snapId != null) await markSnapshotSent(snapId).catch(() => {});
        patch.bot_day = due;
        patch.bot_at = new Date().toISOString();
        // Rasmlar alohida fayllarda: faqat hali botga bormagan yangilari.
        await sendPhotosToOwners().catch((err) => console.log(`⚠️ Rasmlar zaxirasi: ${err.message}`));
      }
    }
  } finally {
    running = false;
    if (Object.keys(patch).length > 0) {
      const data = readData();
      if (!data.meta) data.meta = {};
      data.meta.backup = { ...(data.meta.backup || {}), ...patch };
      writeData(data);
    }
  }
  return patch;
}

export function startBackupWatch() {
  const tick = () => forEachBranch(() => runNightlyBackup()).catch((err) => console.log(`⚠️ Zaxira nusxa xatosi: ${err.message}`));
  const first = setTimeout(tick, 60 * 1000);
  const t = setInterval(tick, 10 * 60 * 1000);
  first.unref?.();
  t.unref?.();
}
