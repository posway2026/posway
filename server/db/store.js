import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { AsyncLocalStorage } from 'async_hooks';
import { ensureLocations, DEFAULT_LOCATIONS, cleanWarranty } from '../lib/locations.js';
import { normalizeSupplierNames } from '../lib/suppliers.js';
import { capExisting } from '../lib/textCase.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function emptyData() {
  return {
    users: [],
    products: [],
    customers: [],
    sales: [],
    sale_items: [],
    debt_payments: [],
    cash_movements: [],
    supplier_debts: [],
    supplier_debt_payments: [],
    cash_closes: [],
    stock_writeoffs: [],
    stock_movements: [],
    kirim_documents: [],
    // Joylar (do'kon/ombor) va ular orasidagi ko'chirish hujjatlari.
    locations: DEFAULT_LOCATIONS.map((l) => ({ ...l })),
    stock_transfers: [],
    // Kassa tuzatishlari (boshlang'ich kassa, sanash bo'yicha tenglash).
    cash_adjustments: [],
    // (2026-12-15) Yangi baza — eski ma'lumotni moslash (normalize) kerak emas.
    // Bu belgilarsiz server birinchi qayta yonganda mijozning qarz to'lovi
    // ikkinchi marta ayirilib ketardi.
    meta: { salesMarginMigratedV1: true, paidSplitMigratedV1: true, wholeSomMigratedV1: true, shopInfoMigratedV1: true },
    seq: { users: 0, products: 0, customers: 0, sales: 0, sale_items: 0, debt_payments: 0, cash_movements: 0, supplier_debts: 0, supplier_debt_payments: 0, cash_closes: 0, stock_writeoffs: 0, stock_movements: 0, kirim_documents: 0, locations: 2, stock_transfers: 0, cash_adjustments: 0 },
  };
}

function normalize(data) {
  const normalized = { ...emptyData(), ...data };

  normalized.products = Array.isArray(normalized.products) ? normalized.products : [];
  normalized.customers = Array.isArray(normalized.customers) ? normalized.customers : [];
  normalized.sales = Array.isArray(normalized.sales) ? normalized.sales : [];
  normalized.sale_items = Array.isArray(normalized.sale_items) ? normalized.sale_items : [];
  normalized.debt_payments = Array.isArray(normalized.debt_payments) ? normalized.debt_payments : [];
  normalized.cash_movements = Array.isArray(normalized.cash_movements) ? normalized.cash_movements : [];
  normalized.supplier_debts = Array.isArray(normalized.supplier_debts) ? normalized.supplier_debts : [];
  normalized.supplier_debt_payments = Array.isArray(normalized.supplier_debt_payments) ? normalized.supplier_debt_payments : [];
  normalized.cash_closes = Array.isArray(normalized.cash_closes) ? normalized.cash_closes : [];
  // (33) Yaroqsiz/nosozligi sababli qoldiqqa qaytarilmay, o'sha zahoti
  // hisobdan chiqarilgan mahsulotlar tarixi (qaytarish amali ichida).
  normalized.stock_writeoffs = Array.isArray(normalized.stock_writeoffs) ? normalized.stock_writeoffs : [];
  // (14/31/32/42) Kirim hujjatlari (bir yetkazib berish = bitta hujjat,
  // bir nechta mahsulot-band bilan) va umumiy harakatlar jurnali
  // (kirim/sotuv/qaytarish/hisobdan chiqarish/tuzatish — har biri bitta
  // umumiy joyda, doimiy va o'zgarmas holda).
  normalized.kirim_documents = Array.isArray(normalized.kirim_documents) ? normalized.kirim_documents : [];
  normalized.stock_movements = Array.isArray(normalized.stock_movements) ? normalized.stock_movements : [];
  normalized.seq = { ...emptyData().seq, ...(data.seq || {}) };
  normalized.seq.cash_movements = normalized.seq.cash_movements || 0;
  normalized.seq.supplier_debts = normalized.seq.supplier_debts || 0;
  normalized.seq.supplier_debt_payments = normalized.seq.supplier_debt_payments || 0;
  normalized.seq.cash_closes = normalized.seq.cash_closes || 0;
  normalized.seq.stock_writeoffs = normalized.seq.stock_writeoffs || 0;
  normalized.seq.kirim_documents = normalized.seq.kirim_documents || 0;
  normalized.seq.stock_movements = normalized.seq.stock_movements || 0;

  normalized.products = normalized.products.map((product) => ({
    ...product,
    sold_count: Number(product.sold_count ?? product.sales_count ?? 0) || 0,
    sales_count: Number(product.sales_count ?? product.sold_count ?? 0) || 0,
    // Kafolat belgilanmagan mahsulotlar — 1 kun.
    warranty_days: cleanWarranty(product.warranty_days, 1),
  }));

  normalized.meta = { ...(data.meta || {}) };

  // ---------------------------------------------------------------------
  // (22) BIR MARTALIK MIGRATSIYA: har bir sotuvga "margin" (sof foyda:
  // sotuv summasi − tan narx) va "debt_remaining" (hali to'lanmagan qarz
  // qoldig'i, sotuv darajasida) maydonlarini qo'shamiz. Bular "kutilayotgan
  // foyda"ni to'g'ri (faqat marja qismini) hisoblash uchun kerak — avval bu
  // hisob noto'g'ri ravishda to'liq qarz summasini ko'rsatardi.
  //
  // Eski (bu maydonlarsiz) sotuvlar uchun: tan narxni mahsulotning joriy
  // narxidan hisoblaymiz (tarixiy narx saqlanmagani uchun eng yaqin
  // taxmin), so'ngra mavjud qarz to'lovlarini har bir mijoz bo'yicha FIFO
  // tartibida (eng eski sotuvdan boshlab) taqsimlab, debt_remaining
  // qoldig'ini aniqlaymiz. Bu migratsiya `meta.salesMarginMigratedV1`
  // bayrog'i orqali faqat BIR MARTA ishga tushadi — aks holda keyingi
  // qayta ishga tushirishlarda to'lovlar qayta-qayta ayirilib, hisobni
  // buzib qo'yardi.
  if (!normalized.meta.salesMarginMigratedV1) {
    const productById = {};
    for (const p of normalized.products) productById[p.id] = p;

    for (const sale of normalized.sales) {
      if (sale.margin === undefined || sale.cost_amount === undefined) {
        const items = normalized.sale_items.filter((it) => it.sale_id === sale.id);
        const costAmount = items.reduce((sum, it) => {
          const product = productById[it.product_id];
          const unitCost = Number(product?.costPrice ?? product?.purchase_price ?? 0) || 0;
          return sum + unitCost * Number(it.quantity || 0);
        }, 0);
        sale.cost_amount = costAmount;
        sale.margin = Number(sale.total_amount || 0) - costAmount;
      }
      if (sale.debt_remaining === undefined) {
        sale.debt_remaining = Number(sale.debt_amount || 0);
      }
    }

    const salesByCustomer = {};
    for (const sale of normalized.sales) {
      if (!sale.customer_id) continue;
      if (!salesByCustomer[sale.customer_id]) salesByCustomer[sale.customer_id] = [];
      salesByCustomer[sale.customer_id].push(sale);
    }

    const paidByCustomer = {};
    for (const payment of normalized.debt_payments) {
      const cid = payment.customer_id;
      paidByCustomer[cid] = (paidByCustomer[cid] || 0) + Number(payment.amount || 0);
    }

    for (const [customerId, totalPaid] of Object.entries(paidByCustomer)) {
      const customerSales = (salesByCustomer[customerId] || [])
        .filter((s) => Number(s.debt_amount || 0) > 0)
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      let remaining = totalPaid;
      for (const sale of customerSales) {
        if (remaining <= 0) break;
        const applied = Math.min(remaining, Number(sale.debt_remaining || 0));
        sale.debt_remaining = Number(sale.debt_remaining || 0) - applied;
        remaining -= applied;
      }
    }

    normalized.meta.salesMarginMigratedV1 = true;
  }

  // ---------------------------------------------------------------------
  // (34) BIR MARTALIK MIGRATSIYA: aralash to'lov (naqd+karta bo'linishi)
  // qo'shilishidan oldingi sotuvlarga paid_naqd/paid_karta maydonlarini
  // qo'shamiz — bular "hozir to'langan" summaning naqd va karta o'rtasida
  // qanday bo'linganini bildiradi. Eski yozuvlarda bunday bo'linish
  // bo'lmagan (har bir sotuv yagona turga tegishli edi), shuning uchun
  // AVVALGI kassa-hisobot mantig'iga mos taxmin qilamiz: 'karta' bo'lsa —
  // hammasi kartaga, aks holda (jumladan 'qarz') hammasi naqdga (chunki
  // eski dashboard hisobi qarz to'lovini ham naqd deb hisoblardi) — shu
  // orqali tarixiy naqt/karta balanslari birdaniga o'zgarib qolmaydi.
  if (!normalized.meta.paidSplitMigratedV1) {
    for (const sale of normalized.sales) {
      if (sale.paid_naqd === undefined || sale.paid_karta === undefined) {
        const paidAmount = Number(sale.paid_amount || 0);
        if (sale.payment_type === 'karta') {
          sale.paid_naqd = 0;
          sale.paid_karta = paidAmount;
        } else {
          sale.paid_naqd = paidAmount;
          sale.paid_karta = 0;
        }
      }
    }
    normalized.meta.paidSplitMigratedV1 = true;
  }

  // Joylar (do'kon/ombor): ro'yxat bo'lmasa yaratiladi; har bir
  // mahsulotning `stock` (joylar bo'yicha qoldiq) obyekti bo'lmasa — butun
  // mavjud qoldiq do'konga yoziladi (foydalanuvchi bilan kelishilgan:
  // keyin omborda turganini "Ko'chirish" orqali o'tkazadi).
  ensureLocations(normalized);

  // (2026-12-08) BIR MARTALIK: eski cheklardagi tiyinlar (masalan foizli
  // chegirmadan qolgan 427 488,6) butun so'mga yaxlitlanadi. Yangi cheklar
  // allaqachon butun so'mda yoziladi.
  if (!normalized.meta.wholeSomMigratedV1) {
    for (const sale of normalized.sales) {
      for (const k of ['subtotal_amount', 'discount_amount', 'total_amount', 'paid_amount', 'paid_naqd', 'paid_karta', 'debt_amount', 'debt_remaining', 'pending_amount']) {
        if (sale[k] != null && Number.isFinite(Number(sale[k]))) sale[k] = Math.round(Number(sale[k]));
      }
      // Yaxlitlashdan keyin ham jami = naqd + karta + qarz + kutilayotgan bo'lsin.
      const split = Number(sale.paid_naqd || 0) + Number(sale.paid_karta || 0) + Number(sale.debt_amount || 0) + Number(sale.pending_amount || 0);
      const diff = Number(sale.total_amount || 0) - split;
      if (diff !== 0 && Math.abs(diff) <= 1) {
        if (Number(sale.paid_naqd || 0) + diff >= 0 && Number(sale.paid_naqd || 0) > 0) { sale.paid_naqd += diff; sale.paid_amount = Number(sale.paid_amount || 0) + diff; }
        else if (Number(sale.paid_karta || 0) + diff >= 0 && Number(sale.paid_karta || 0) > 0) { sale.paid_karta += diff; sale.paid_amount = Number(sale.paid_amount || 0) + diff; }
      }
      if (sale.cost_amount != null) sale.margin = Math.round((Number(sale.total_amount || 0) - Number(sale.cost_amount || 0)) * 100) / 100;
    }
    normalized.meta.wholeSomMigratedV1 = true;
  }

  // (2026-12-15) BIR MARTALIK: do'kon nomi va aloqasi endi kodda emas, har
  // do'konning o'z sozlamasida. Ishlab turgan do'konda bot sozlamasi hech
  // saqlanmagan bo'lsa, shu paytgacha ishlatilgan qiymatlar yozib qo'yiladi —
  // mijozlarga xabarlar o'zgarmaydi. (Yangi do'konda bu ishlamaydi.)
  if (!normalized.meta.shopInfoMigratedV1) {
    if (normalized.products.length > 0 || normalized.sales.length > 0) {
      normalized.meta.bot_settings = {
        shop_name: 'GM_0064',
        channel_url: 'https://t.me/GM_0064',
        contact_phone: '+998901120078',
        contact_telegram: 'https://t.me/GM_0064_BOSS',
        ...(normalized.meta.bot_settings || {}),
      };
    }
    normalized.meta.shopInfoMigratedV1 = true;
  }

  // (2026-12-08) Ta'minotchi nomlari: "Farxod" va "Farxod " bitta bo'ladi.
  normalizeSupplierNames(normalized);
  if (!normalized.meta?.names_cap) { capExisting(normalized); normalized.meta = { ...(normalized.meta || {}), names_cap: true }; }
  return normalized;
}

// ---------------------------------------------------------------------
// SAQLASH USULI: DATABASE_URL muhit o'zgaruvchisi berilgan bo'lsa
// (masalan Supabase Postgres manzili), ma'lumotlar Postgres bazasida
// doimiy saqlanadi (server qayta ishga tushsa ham o'chib qolmaydi).
//
// Agar DATABASE_URL berilmagan bo'lsa, avvalgidek oddiy JSON fayl
// ishlatiladi (bu Render'ning bepul tarifida server qayta ishga
// tushganda o'chib qoladi — faqat lokal/test uchun mos).
// ---------------------------------------------------------------------

const DATABASE_URL = process.env.DATABASE_URL;

// ---------------------------------------------------------------------
// (2026-12-21) FILIALLAR — har filialning O'Z daftari bor.
//
// Bazada har filial alohida qator: id = 1 — asosiy filial (avvalgi yagona
// daftar, o'zgarmagan), 2, 3, ... — boshqa filiallar, id = 0 — umumiy qism
// (filiallar ro'yxati va filiallararo jo'natmalar).
//
// Har so'rov o'z filiali ichida ishlaydi (runInBranch): shu paytda readData()
// faqat o'sha filialning daftarini beradi, shuning uchun qolgan hamma kod
// (kassa, qarz, hisobot, bot) filiallar haqida bilishi shart emas.
// Xodimlar (users) hammaga bitta — asosiy filialda saqlanadi.
// ---------------------------------------------------------------------
export const MAIN_BRANCH = 1;
const SHARED = 0;
const docs = new Map(); // id → daftar (0 — umumiy qism)
const context = new AsyncLocalStorage();
let pool = null;

const emptyShared = () => ({ branches: [{ id: MAIN_BRANCH, name: 'Asosiy filial', is_archived: false }], transfers: [], seq: { transfers: 0 }, bot: {}, bots: {} });
function normalizeShared(d) {
  const e = emptyShared();
  const out = { ...e, ...(d || {}) };
  if (!Array.isArray(out.branches) || !out.branches.some((b) => b.id === MAIN_BRANCH)) out.branches = [...e.branches, ...(Array.isArray(out.branches) ? out.branches : [])];
  if (!Array.isArray(out.transfers)) out.transfers = [];
  out.seq = { ...e.seq, ...(out.seq || {}) };
  out.bot = out.bot || {};
  out.bots = out.bots || {}; // filial → { token, username, owners }
  return out;
}

// Filial daftaridagi `users` — asosiy filialdagi yagona ro'yxatning o'zi
// (bazaga ikkinchi nusxa yozilmaydi).
function attachUsers(data) {
  delete data.users;
  Object.defineProperty(data, 'users', {
    configurable: true,
    enumerable: false,
    get: () => docs.get(MAIN_BRANCH).users,
    set: (v) => { docs.get(MAIN_BRANCH).users = v; },
  });
  return data;
}
function loadDoc(id, raw) {
  if (id === SHARED) docs.set(id, normalizeShared(raw));
  else if (id === MAIN_BRANCH) docs.set(id, normalize(raw));
  else docs.set(id, attachUsers(normalize(raw)));
}

export function currentBranchId() {
  return context.getStore() ?? MAIN_BRANCH;
}
// null — filialga bog'liq bo'lmagan ish (masalan server to'lovi eslatmasi).
export const explicitBranchId = () => context.getStore() ?? null;
export const outsideBranch = (fn) => context.exit(fn);
export function runInBranch(id, fn) {
  const n = Number(id);
  if (n === SHARED || !docs.has(n)) throw new Error('Filial topilmadi');
  return context.run(n, fn);
}
export const sharedData = () => docs.get(SHARED);
export const mainData = () => docs.get(MAIN_BRANCH);
export const branchData = (id) => (Number(id) === SHARED ? null : docs.get(Number(id)) || null);
export const allBranches = () => sharedData().branches;
export const activeBranches = () => allBranches().filter((b) => !b.is_archived);
export const findBranch = (id) => allBranches().find((b) => b.id === Number(id)) || null;
export const isMultiBranch = () => activeBranches().length > 1;
export const branchName = (id = currentBranchId()) => findBranch(id)?.name || `Filial #${id}`;

// Har faol filial ichida ketma-ket bajaradi; bittasidagi xato qolganini to'xtatmaydi.
export async function forEachBranch(fn) {
  const out = [];
  if (retired) return out; // eslatma va xabarlarni yangi server yuboradi
  for (const b of activeBranches()) {
    try {
      out.push(await runInBranch(b.id, () => fn(b)));
    } catch (err) {
      console.log(`⚠️ ${b.name}: ${err.message}`);
    }
  }
  return out;
}

// ---------- POSTGRES REJIMI ----------
async function initPostgres() {
  pool = new pg.Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  // (2026-12-15) Baza bo'sh turgan ulanishni uzsa, bu hodisa ushlanmagani uchun
  // butun server yiqilib tushardi. Endi ulanish keyingi so'rovda yangilanadi.
  pool.on('error', (err) => console.error('⚠️ Postgres ulanishi uzildi:', err.message));

  await pool.query(`
    CREATE TABLE IF NOT EXISTS shop_data (
      id INTEGER PRIMARY KEY DEFAULT 1,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT single_row CHECK (id = 1)
    );
  `);
  // (2026-12-21) Filiallar uchun qatorlar bir nechta bo'ladi.
  await pool.query('ALTER TABLE shop_data DROP CONSTRAINT IF EXISTS single_row');

  // (2026-12-15) Zaxira nusxalar (lib/backup.js) — asosiy ma'lumotdan alohida.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS shop_backups (
      id SERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      reason TEXT NOT NULL,
      info JSONB NOT NULL,
      content BYTEA NOT NULL
    );
  `);
  // (2026-12-22) Mahsulot rasmlari — asosiy daftardan ALOHIDA: kassa har
  // saqlaganda rasmlar qayta yozilmaydi, dastur sekinlashmaydi.
  // (2026-12-22) Chiqmay qolgan chek va etiketkalar (lib/printQueue.js).
  await pool.query('CREATE TABLE IF NOT EXISTS print_jobs (id BIGINT PRIMARY KEY, body JSONB NOT NULL)');
  await pool.query('CREATE TABLE IF NOT EXISTS product_photos (key TEXT PRIMARY KEY, full_img BYTEA NOT NULL, small_img BYTEA NOT NULL, created_at TIMESTAMPTZ DEFAULT now())');
  await pool.query('ALTER TABLE shop_backups ADD COLUMN IF NOT EXISTS branch_id INTEGER NOT NULL DEFAULT 1');

  // (2027-01-02) Yillik arxiv (lib/yearArchive.js): yopilgan yillar, asosiy daftardan alohida.
  await pool.query('CREATE TABLE IF NOT EXISTS shop_archives (key TEXT PRIMARY KEY, branch_id INTEGER NOT NULL, content BYTEA NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  await pool.query('CREATE TABLE IF NOT EXISTS shop_lease (id INTEGER PRIMARY KEY, epoch BIGINT NOT NULL DEFAULT 0, beat TIMESTAMPTZ NOT NULL DEFAULT now())');
  await takeOver();
  setInterval(() => { heartbeat().catch(() => {}); }, BEAT_MS).unref();

  console.log('✅ Ma\'lumotlar bazasi: Postgres (Supabase) ga ulandi — ma\'lumotlar doimiy saqlanadi');
}

// ---------------------------------------------------------------------
// (2027-01-02) YANGILANISH PAYTIDA SAVDO YO'QOLMASIN. Render yangi serverni
// yoqib, eskisini biroz keyin o'chiradi: ikkalasi bir bazada ishlab, biri
// ikkinchisining cheki ustiga yozib yuborardi. Endi daftar BITTA serverniki:
//  - yangi server yonganda daftarni o'ziga oladi (epoch oshadi) va shu lahzadagi
//    eng oxirgi holatni o'qiydi;
//  - eski server har yozishdan oldin epoch'ni tekshiradi; o'zgargan bo'lsa yozmaydi
//    va amallarga 503 qaytaradi: kassa chekni qurilmada saqlab, o'zi qayta yuboradi;
//  - yangi server ishga tushmay qolsa (45 soniya belgisi yo'q), eskisi daftarni
//    bazadan qayta o'qib, ishni davom ettiradi.
// ---------------------------------------------------------------------
const BEAT_MS = Number(process.env.LEASE_BEAT_MS) || 10000;
const LEASE_LOST_MS = Number(process.env.LEASE_LOST_MS) || 45000;
let epoch = 0;
let retired = false;
export const isRetired = () => retired;

function retire() {
  if (retired) return;
  retired = true;
  dirty.clear();
  savedVersion = wantedVersion;
  for (const w of saveWaiters) w.done(false);
  saveWaiters = [];
  console.log('ℹ️ Daftar yangi serverga o\'tdi, bu server endi yozmaydi');
}

async function heartbeat() {
  if (!retired) {
    const r = await pool.query('UPDATE shop_lease SET beat = now() WHERE id = 1 AND epoch = $1', [epoch]);
    if (r.rowCount === 0) retire();
    return;
  }
  const r = await pool.query("SELECT beat < now() - ($1::int * interval '1 millisecond') AS lost FROM shop_lease WHERE id = 1", [LEASE_LOST_MS]);
  if (!r.rows[0]?.lost || writerRunning) return;
  await takeOver();
  retired = false;
  console.log('✅ Daftar qaytib olindi: yangi server ishga tushmagan');
}

// Daftarni o'ziga oladi va bazadagi eng oxirgi holatni o'qiydi (bitta tranzaksiyada).
async function takeOver() {
  const client = await pool.connect();
  let rows;
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO shop_lease (id) VALUES (1) ON CONFLICT (id) DO NOTHING');
    epoch = (await client.query('UPDATE shop_lease SET epoch = epoch + 1, beat = now() WHERE id = 1 RETURNING epoch')).rows[0].epoch;
    rows = await readRows(client);
    await client.query('COMMIT');
    client.release();
  } catch (err) {
    client.release(true);
    throw err;
  }
  docs.clear();
  loadDoc(MAIN_BRANCH, rows.get(MAIN_BRANCH));
  loadDoc(SHARED, rows.get(SHARED));
  for (const [id, raw] of rows) if (id > MAIN_BRANCH) loadDoc(id, raw);
}

async function readRows(client) {
  const res = await client.query('SELECT id, data FROM shop_data ORDER BY id');
  const rows = new Map(res.rows.map((r) => [Number(r.id), r.data]));
  if (!rows.has(MAIN_BRANCH)) {
    // Asosiy daftar yo'q, lekin filiallar bor — bu yangi baza emas. Bo'sh
    // daftar ochib, ustidan yozib yubormaymiz.
    if (rows.size > 0) throw new Error("Bazada asosiy filial daftari topilmadi");
    const initialData = emptyData();
    await client.query('INSERT INTO shop_data (id, data) VALUES (1, $1)', [JSON.stringify(initialData)]);
    rows.set(MAIN_BRANCH, initialData);
  }
  return rows;
}

// (2026-12-15) Yozishlar endi NAVBAT bilan, bittadan boradi. Avval har bir
// saqlash alohida so'rov edi: ketma-ket kelgan bir nechta chekda (internet
// kelib, saqlangan cheklar birdan yuborilganda) eski holat yangisining
// ustiga yozilib qolishi mumkin edi. Yozish paytida yangi o'zgarish bo'lsa —
// tugagach eng oxirgi holat yoziladi. Baza javob bermasa — qayta uriniladi.
let wantedVersion = 0;
let savedVersion = 0;
let writerRunning = false;
let saveWaiters = []; // { version, done }
const dirty = new Set(); // o'zgargan daftarlar

async function runWriter() {
  if (writerRunning) return;
  writerRunning = true;
  while (savedVersion < wantedVersion) {
    const version = wantedVersion;
    const ids = [...dirty];
    dirty.clear();
    let client = null;
    try {
      // Matnlar bir lahzada olinadi: filiallararo jo'natmada ikki daftar va
      // umumiy qism bazaga BIRGA (bitta tranzaksiyada) yoziladi.
      const rows = ids.map((id) => [id, JSON.stringify(docs.get(id))]);
      client = await pool.connect();
      await client.query('BEGIN');
      const mine = (await client.query('SELECT epoch FROM shop_lease WHERE id = 1 FOR SHARE')).rows[0]?.epoch;
      if (mine !== epoch) {
        await client.query('ROLLBACK');
        client.release();
        retire();
        break;
      }
      for (const row of rows) {
        await client.query('INSERT INTO shop_data (id, data) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()', row);
      }
      await client.query('COMMIT');
      client.release();
      client = null;
      savedVersion = version;
      saveWaiters = saveWaiters.filter((w) => {
        if (w.version > savedVersion) return true;
        w.done(true);
        return false;
      });
    } catch (err) {
      for (const id of ids) dirty.add(id);
      if (client) client.release(true); // chala tranzaksiya ulanish bilan yopiladi
      console.error('❌ Postgres bazasiga yozishda xato (qayta uriniladi):', err.message);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  writerRunning = false;
}

function persistToPostgres() {
  if (!pool || retired) return;
  wantedVersion += 1;
  runWriter();
}

// Shu paytgacha qilingan hamma o'zgarish bazaga yozilganda true; berilgan
// vaqtda yozilmasa — false.
export function whenSaved(timeoutMs = 10000) {
  if (!pool || savedVersion >= wantedVersion) return Promise.resolve(true);
  return new Promise((resolve) => {
    const waiter = { version: wantedVersion, done: resolve };
    saveWaiters.push(waiter);
    setTimeout(() => {
      saveWaiters = saveWaiters.filter((w) => w !== waiter);
      resolve(false);
    }, timeoutMs);
  });
}

// Render serverni yangilashda avval SIGTERM yuboradi — oxirgi yozuv tugasin.
process.once('SIGTERM', () => {
  whenSaved(8000).then(() => process.exit(0));
});

// ---------- JSON FAYL REJIMI (zaxira/lokal rejim) ----------
const DATA_DIR = process.env.DATA_DIR || __dirname;
const DB_FILE = path.join(DATA_DIR, 'shop-data.json');
const fileOf = (id) => (id === MAIN_BRANCH ? DB_FILE : path.join(DATA_DIR, `shop-data-f${id}.json`));

function initFileMode() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    docs.set(MAIN_BRANCH, emptyData());
    persistToFile(MAIN_BRANCH);
  } else {
    loadDoc(MAIN_BRANCH, JSON.parse(fs.readFileSync(DB_FILE, 'utf-8')));
  }
  loadDoc(SHARED, fs.existsSync(fileOf(SHARED)) ? JSON.parse(fs.readFileSync(fileOf(SHARED), 'utf-8')) : null);
  for (const f of fs.readdirSync(DATA_DIR)) {
    const m = /^shop-data-f(\d+)\.json$/.exec(f);
    if (m && Number(m[1]) > MAIN_BRANCH) loadDoc(Number(m[1]), JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf-8')));
  }
  console.log('⚠️  Ma\'lumotlar bazasi: oddiy JSON fayl (DATABASE_URL berilmagan). ' +
    'Bepul Render tarifida bu server qayta ishga tushganda ma\'lumot o\'chishi mumkin.');
}

function persistToFile(id) {
  fs.writeFileSync(fileOf(id), JSON.stringify(docs.get(id), null, 2));
}

// ---------- INITSIALIZATSIYA ----------
if (DATABASE_URL) {
  await initPostgres();
} else {
  initFileMode();
}

// ---------- OMMAVIY (PUBLIC) FUNKSIYALAR — avvalgi API bilan bir xil ----------
export function readData() {
  const v = view.getStore();
  if (v && v.id === currentBranchId()) return v.data;
  return docs.get(currentBranchId());
}

// (2027-01-02) Arxiv ochiq ko'rinish: shu so'rov ichida readData() joriy daftar + arxivni
// beradi. Yozilsa, arxiv emas, joriy daftarning o'zi yoziladi.
const view = new AsyncLocalStorage();
const liveOf = new WeakMap();
export function runWithView(live, data, fn) {
  liveOf.set(data, live);
  return view.run({ id: currentBranchId(), data }, fn);
}

function save(id) {
  changeCount += 1;
  if (DATABASE_URL) {
    dirty.add(id);
    persistToPostgres();
  } else {
    persistToFile(id);
  }
}

let usersSig = null;
export function writeData(given) {
  const data = liveOf.get(given) || given;
  // Xavfsizlik to'ri: har saqlashdan oldin har bir mahsulotning joylar
  // bo'yicha qoldig'i yig'indisi jami qoldiq bilan mosligini tekshiradi.
  ensureLocations(data);
  // Daftar qaysi filialniki ekani o'zidan bilinadi — boshqa filialning
  // ustiga hech qachon yozilmaydi.
  let id = null;
  for (const [k, d] of docs) if (d === data && k !== SHARED) id = k;
  if (id === null) throw new Error("Noma'lum daftar yozilmoqchi bo'ldi");
  save(id);
  // Xodimlar asosiy daftarda turadi: filial ichida o'zgarsa, u ham yoziladi.
  const sig = JSON.stringify(docs.get(MAIN_BRANCH).users);
  if (id !== MAIN_BRANCH && sig !== usersSig) save(MAIN_BRANCH);
  usersSig = sig;
}

export function writeShared() {
  save(SHARED);
}

// ---------- Chop etish navbati ----------
const PRINT_DIR = () => path.join(DATA_DIR, 'print-jobs');
export async function loadPrintJobs() {
  if (DATABASE_URL) return (await pool.query('SELECT body FROM print_jobs ORDER BY id')).rows.map((r) => r.body);
  if (!fs.existsSync(PRINT_DIR())) return [];
  return fs.readdirSync(PRINT_DIR()).filter((f) => /^\d+\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(PRINT_DIR(), f), 'utf8'))).sort((a, b) => a.id - b.id);
}
// Bir buyruqning yozuvlari ketma-ket bajariladi: «o'chir» «saqla»dan oldin yetib bormasin.
let printChain = Promise.resolve();
const inOrder = (fn) => { const p = printChain.then(fn); printChain = p.catch(() => {}); return p; };
export function savePrintJob(job) {
  const body = JSON.stringify(job);
  return inOrder(async () => {
    if (DATABASE_URL) await pool.query('INSERT INTO print_jobs (id, body) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body', [job.id, body]);
    else {
      fs.mkdirSync(PRINT_DIR(), { recursive: true });
      fs.writeFileSync(path.join(PRINT_DIR(), `${job.id}.json`), body);
    }
  });
}
export function deletePrintJobs(ids) {
  return inOrder(async () => {
    if (DATABASE_URL) await pool.query('DELETE FROM print_jobs WHERE id = ANY($1::bigint[])', [ids]);
    else for (const id of ids) fs.rmSync(path.join(PRINT_DIR(), `${id}.json`), { force: true });
  });
}

// ---------- Mahsulot rasmlari ----------
const PHOTO_DIR = () => path.join(DATA_DIR, 'photos');
export async function savePhoto(key, full, small) {
  if (DATABASE_URL) {
    await pool.query('INSERT INTO product_photos (key, full_img, small_img) VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING', [key, full, small]);
    return;
  }
  fs.mkdirSync(PHOTO_DIR(), { recursive: true });
  fs.writeFileSync(path.join(PHOTO_DIR(), `${key}.jpg`), full);
  fs.writeFileSync(path.join(PHOTO_DIR(), `${key}-s.jpg`), small);
}
export async function readPhoto(key, small) {
  if (DATABASE_URL) {
    const r = await pool.query(`SELECT ${small ? 'small_img' : 'full_img'} AS img FROM product_photos WHERE key = $1`, [key]);
    return r.rows[0]?.img || null;
  }
  const f = path.join(PHOTO_DIR(), `${key}${small ? '-s' : ''}.jpg`);
  return fs.existsSync(f) ? fs.readFileSync(f) : null;
}
// Shu kalitlardan qaysi biri bazada bor va hajmi: Map(kalit → bayt).
export async function photoSizes(keys) {
  if (keys.length === 0) return new Map();
  if (DATABASE_URL) {
    const r = await pool.query('SELECT key, octet_length(full_img) + octet_length(small_img) AS n FROM product_photos WHERE key = ANY($1::text[])', [keys]);
    return new Map(r.rows.map((x) => [x.key, Number(x.n)]));
  }
  const out = new Map();
  for (const k of keys) {
    const [f, s] = ['', '-s'].map((x) => path.join(PHOTO_DIR(), `${k}${x}.jpg`));
    if (fs.existsSync(f) && fs.existsSync(s)) out.set(k, fs.statSync(f).size + fs.statSync(s).size);
  }
  return out;
}
export async function deletePhoto(key) {
  if (DATABASE_URL) {
    await pool.query('DELETE FROM product_photos WHERE key = $1', [key]);
    return;
  }
  for (const s of ['', '-s']) fs.rmSync(path.join(PHOTO_DIR(), `${key}${s}.jpg`), { force: true });
}

// Yangi filial daftarini ochadi (`setup(data)` — boshlang'ich sozlamalari).
export function createBranchDoc(id, setup) {
  if (docs.has(id)) throw new Error('Bu filial allaqachon bor');
  const d = attachUsers(emptyData());
  // Mahsulot raqamlari filiallarda ustma-ust tushmasin: shtrix-kod shu
  // raqamdan yasaladi — bir filialning etiketkasi boshqasida o'zga molni ochmasin.
  d.seq.products = id * 1000000;
  setup?.(d);
  docs.set(id, d);
  writeData(d);
  return d;
}

// (2026-12-15) Butun ma'lumotni almashtirish (zaxira nusxadan tiklash).
// Obyektning O'ZI saqlanib, ichi almashadi: shu paytda ishlayotgan boshqa
// amal (masalan bot xabari) eski ma'lumotni ustiga yozib yubormaydi.
export function replaceData(next) {
  const target = readData();
  const clean = normalize(next);
  // Xodimlar umumiy — filial nusxasi ularni o'zgartirmaydi.
  if (currentBranchId() !== MAIN_BRANCH) delete clean.users;
  for (const k of Object.keys(target)) delete target[k];
  Object.assign(target, clean);
  writeData(target);
}

let changeCount = 0;
export function dataVersion() {
  return changeCount;
}

// ---------- Zaxira nusxalar ombori ----------
const KEEP_DAILY = 14;
const KEEP_OTHER = 10;
// "Noldan boshlash"dan oldingi nusxa uzoq turadi — qo'lda olingan nusxalar uni siqib chiqarmasin.
const KEEP_RESET = 3;
const BACKUP_DIR = path.join(DATA_DIR, 'shop-backups');

export async function saveSnapshot({ reason, info, buffer }) {
  if (pool) {
    const branch = currentBranchId();
    const r = await pool.query('INSERT INTO shop_backups (reason, info, content, branch_id) VALUES ($1, $2, $3, $4) RETURNING id', [reason, JSON.stringify(info), buffer, branch]);
    await pool.query(
      `DELETE FROM shop_backups WHERE id IN (
         SELECT id FROM (
           SELECT id, kind, row_number() OVER (PARTITION BY kind ORDER BY id DESC) AS n FROM (
             SELECT id, CASE reason WHEN 'kunlik' THEN 1 WHEN 'noldan boshlashdan oldin' THEN 2 ELSE 3 END AS kind FROM shop_backups WHERE branch_id = $4::int
           ) k
         ) t WHERE n > CASE kind WHEN 1 THEN $1::int WHEN 2 THEN $2::int ELSE $3::int END
       )`,
      [KEEP_DAILY, KEEP_RESET, KEEP_OTHER, branch]
    ).catch((err) => console.error('⚠️ Eski nusxalarni tozalab bo\'lmadi:', err.message));
    return r.rows[0].id;
  }
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const id = Math.max(0, ...fs.readdirSync(BACKUP_DIR).map((f) => parseInt(f, 10) || 0)) + 1;
  fs.writeFileSync(path.join(BACKUP_DIR, `${id}.posway`), buffer);
  fs.writeFileSync(path.join(BACKUP_DIR, `${id}.json`), JSON.stringify({ id, branch_id: currentBranchId(), created_at: new Date().toISOString(), reason, info, bytes: buffer.length }));
  return id;
}

export async function listSnapshots() {
  if (pool) {
    const r = await pool.query('SELECT id, created_at, reason, info, octet_length(content) AS bytes FROM shop_backups WHERE branch_id = $1 ORDER BY id DESC', [currentBranchId()]);
    return r.rows;
  }
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, f), 'utf-8'))).filter((b) => (b.branch_id || MAIN_BRANCH) === currentBranchId()).sort((a, b) => b.id - a.id);
}

export async function readSnapshot(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return null;
  if (pool) {
    const r = await pool.query('SELECT content FROM shop_backups WHERE id = $1 AND branch_id = $2', [n, currentBranchId()]);
    return r.rows[0]?.content || null;
  }
  if (!(await listSnapshots()).some((b) => Number(b.id) === n)) return null;
  const f = path.join(BACKUP_DIR, `${n}.posway`);
  return fs.existsSync(f) ? fs.readFileSync(f) : null;
}

// (2026-12-15) Ro'yxatdagi bitta nusxani butunlay o'chirish.
export async function deleteSnapshot(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return false;
  if (pool) return (await pool.query('DELETE FROM shop_backups WHERE id = $1 AND branch_id = $2', [n, currentBranchId()])).rowCount > 0;
  const had = fs.existsSync(path.join(BACKUP_DIR, `${n}.posway`));
  for (const ext of ['posway', 'json']) fs.rmSync(path.join(BACKUP_DIR, `${n}.${ext}`), { force: true });
  return had;
}

// Shu nusxaning fayli egasining botiga yetib borgani belgilanadi.
export async function markSnapshotSent(id) {
  if (pool) {
    await pool.query(`UPDATE shop_backups SET info = info || '{"sent":true}'::jsonb WHERE id = $1`, [id]);
    return;
  }
  const f = path.join(BACKUP_DIR, `${id}.json`);
  if (!fs.existsSync(f)) return;
  const j = JSON.parse(fs.readFileSync(f, 'utf-8'));
  fs.writeFileSync(f, JSON.stringify({ ...j, info: { ...j.info, sent: true } }));
}

// ---------- Yillik arxivlar (o'chirilmaydi: eski zaxira nusxa ham ulardan foydalanadi) ----------
const ARCHIVE_DIR = path.join(DATA_DIR, 'shop-archives');
const ARCHIVE_KEY = /^[a-z0-9-]{3,60}$/;
export async function saveArchive(key, buffer) {
  if (!ARCHIVE_KEY.test(key)) throw new Error("Arxiv nomi noto'g'ri");
  if (pool) {
    await pool.query('INSERT INTO shop_archives (key, branch_id, content) VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING', [key, currentBranchId(), buffer]);
    return;
  }
  fs.mkdirSync(ARCHIVE_DIR, { recursive: true });
  const f = path.join(ARCHIVE_DIR, `${key}.gz`);
  if (!fs.existsSync(f)) fs.writeFileSync(f, buffer);
}
export async function readArchive(key) {
  if (!ARCHIVE_KEY.test(key)) return null;
  if (pool) return (await pool.query('SELECT content FROM shop_archives WHERE key = $1', [key])).rows[0]?.content || null;
  const f = path.join(ARCHIVE_DIR, `${key}.gz`);
  return fs.existsSync(f) ? fs.readFileSync(f) : null;
}

export function nextId(data, table) {
  if (table === 'users') data = docs.get(MAIN_BRANCH); // xodimlar hamma filialga bitta
  data.seq[table] = (data.seq[table] || 0) + 1;
  return data.seq[table];
}

// ---------- BOSHLANG'ICH ADMIN ----------
const initial = readData();
if (!initial.users.find((u) => u.role === 'admin')) {
  const id = nextId(initial, 'users');
  initial.users.push({
    id,
    full_name: "Do'kon egasi",
    username: 'admin',
    password_hash: bcrypt.hashSync('admin123', 10),
    role: 'admin',
    created_at: new Date().toISOString(),
  });
  writeData(initial);
  console.log("✅ Boshlang'ich admin yaratildi -> login: admin, parol: admin123");
}
