import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { ensureLocations, DEFAULT_LOCATIONS, cleanWarranty } from '../lib/locations.js';
import { normalizeSupplierNames } from '../lib/suppliers.js';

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

let cachedData = null;
let pool = null;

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

  const res = await pool.query('SELECT data FROM shop_data WHERE id = 1');
  if (res.rows.length === 0) {
    const initialData = emptyData();
    await pool.query('INSERT INTO shop_data (id, data) VALUES (1, $1)', [JSON.stringify(initialData)]);
    cachedData = initialData;
  } else {
    cachedData = normalize(res.rows[0].data);
  }

  console.log('✅ Ma\'lumotlar bazasi: Postgres (Supabase) ga ulandi — ma\'lumotlar doimiy saqlanadi');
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

async function runWriter() {
  if (writerRunning) return;
  writerRunning = true;
  while (savedVersion < wantedVersion) {
    const version = wantedVersion;
    try {
      await pool.query('UPDATE shop_data SET data = $1, updated_at = now() WHERE id = 1', [JSON.stringify(cachedData)]);
      savedVersion = version;
      saveWaiters = saveWaiters.filter((w) => {
        if (w.version > savedVersion) return true;
        w.done(true);
        return false;
      });
    } catch (err) {
      console.error('❌ Postgres bazasiga yozishda xato (qayta uriniladi):', err.message);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  writerRunning = false;
}

function persistToPostgres() {
  if (!pool) return;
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

function initFileMode() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    cachedData = emptyData();
    fs.writeFileSync(DB_FILE, JSON.stringify(cachedData, null, 2));
  } else {
    cachedData = normalize(JSON.parse(fs.readFileSync(DB_FILE, 'utf-8')));
  }
  console.log('⚠️  Ma\'lumotlar bazasi: oddiy JSON fayl (DATABASE_URL berilmagan). ' +
    'Bepul Render tarifida bu server qayta ishga tushganda ma\'lumot o\'chishi mumkin.');
}

function persistToFile(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

// ---------- INITSIALIZATSIYA ----------
if (DATABASE_URL) {
  await initPostgres();
} else {
  initFileMode();
}

// ---------- OMMAVIY (PUBLIC) FUNKSIYALAR — avvalgi API bilan bir xil ----------
export function readData() {
  return cachedData;
}

export function writeData(data) {
  // Xavfsizlik to'ri: har saqlashdan oldin har bir mahsulotning joylar
  // bo'yicha qoldig'i yig'indisi jami qoldiq bilan mosligini tekshiradi.
  ensureLocations(data);
  cachedData = data;
  changeCount += 1;
  if (DATABASE_URL) {
    persistToPostgres();
  } else {
    persistToFile(data);
  }
}

// (2026-12-15) Butun ma'lumotni almashtirish (zaxira nusxadan tiklash).
// Obyektning O'ZI saqlanib, ichi almashadi: shu paytda ishlayotgan boshqa
// amal (masalan bot xabari) eski ma'lumotni ustiga yozib yubormaydi.
export function replaceData(next) {
  const clean = normalize(next);
  for (const k of Object.keys(cachedData)) delete cachedData[k];
  Object.assign(cachedData, clean);
  writeData(cachedData);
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
    const r = await pool.query('INSERT INTO shop_backups (reason, info, content) VALUES ($1, $2, $3) RETURNING id', [reason, JSON.stringify(info), buffer]);
    await pool.query(
      `DELETE FROM shop_backups WHERE id IN (
         SELECT id FROM (
           SELECT id, kind, row_number() OVER (PARTITION BY kind ORDER BY id DESC) AS n FROM (
             SELECT id, CASE reason WHEN 'kunlik' THEN 1 WHEN 'noldan boshlashdan oldin' THEN 2 ELSE 3 END AS kind FROM shop_backups
           ) k
         ) t WHERE n > CASE kind WHEN 1 THEN $1::int WHEN 2 THEN $2::int ELSE $3::int END
       )`,
      [KEEP_DAILY, KEEP_RESET, KEEP_OTHER]
    ).catch((err) => console.error('⚠️ Eski nusxalarni tozalab bo\'lmadi:', err.message));
    return r.rows[0].id;
  }
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const id = Math.max(0, ...fs.readdirSync(BACKUP_DIR).map((f) => parseInt(f, 10) || 0)) + 1;
  fs.writeFileSync(path.join(BACKUP_DIR, `${id}.posway`), buffer);
  fs.writeFileSync(path.join(BACKUP_DIR, `${id}.json`), JSON.stringify({ id, created_at: new Date().toISOString(), reason, info, bytes: buffer.length }));
  return id;
}

export async function listSnapshots() {
  if (pool) {
    const r = await pool.query('SELECT id, created_at, reason, info, octet_length(content) AS bytes FROM shop_backups ORDER BY id DESC');
    return r.rows;
  }
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, f), 'utf-8'))).sort((a, b) => b.id - a.id);
}

export async function readSnapshot(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return null;
  if (pool) {
    const r = await pool.query('SELECT content FROM shop_backups WHERE id = $1', [n]);
    return r.rows[0]?.content || null;
  }
  const f = path.join(BACKUP_DIR, `${n}.posway`);
  return fs.existsSync(f) ? fs.readFileSync(f) : null;
}

// (2026-12-15) Ro'yxatdagi bitta nusxani butunlay o'chirish.
export async function deleteSnapshot(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return false;
  if (pool) return (await pool.query('DELETE FROM shop_backups WHERE id = $1', [n])).rowCount > 0;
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

export function nextId(data, table) {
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
