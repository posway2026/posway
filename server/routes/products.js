import { openNotices, answerNotice } from '../lib/batchEnd.js';
import { getCbuRate, lastCbuRate } from '../lib/cbuRate.js';
import { capFirst } from '../lib/textCase.js';
import { saveOpening } from '../lib/kirimCancel.js';
import { joinKirimDoc, joinOpening } from '../lib/kirimSession.js';
import { Router } from 'express';
import { searchList } from '../lib/searchText.js';
import { cleanSupplierName, resolveSupplierName, setSupplierPhone } from '../lib/suppliers.js';
import { findSimilarProducts, dismissPair, planMerge, applyMerge } from '../lib/productMerge.js';
import { readData, writeData, nextId } from '../db/store.js';
import { authRequired, roleRequired, permRequired, ensurePerm, ensureDateAllowed } from '../middleware/auth.js';
import { logStockMovement, removeStockAndLog } from '../lib/stockMovements.js';
import { attachMovementDocs } from '../lib/movementDocs.js';
import { isLow } from '../lib/lowRule.js';
import { resolveLocationId, addStock, getStock, activeLocations, kirimLocationId, roundQty } from '../lib/locations.js';
import { getUsdRate, resolveCost, applyCostFields } from '../lib/currency.js';
import { leftFirst, isKit, kitParts, allocateKitCost, partCostNow, disassembleKit, findProduct, sellableQty, isCombo, comboCost, partCost } from '../lib/kits.js';
import { cleanOemCodes, oemMatch } from '../lib/oem.js';
import { duplicateError, enrichExisting, prepareNew, sameNewIndex } from '../lib/kirimGuard.js';
import { resolvePartType } from './settings.js';
import { getMarkup, minPercent } from '../lib/markup.js';
import { seesCost } from '../lib/safety.js';
import { costCode } from '../lib/costCode.js';
import { avgCost, nextCost, recostNewest, rerateLayers } from '../lib/costLayers.js';
import { saleLocationId, cleanWarranty, wrongDona } from '../lib/locations.js';
import { adjustStock, markFound, allLosses } from '../lib/stockLosses.js';
import { findPending } from '../lib/pendingKirim.js';

const router = Router();

// (2026-12-08) O'xshash mahsulotlar va "Bittasiga qo'shish" (lib/productMerge.js).
// (2026-12-10) Qoldiqni tuzatish: yaroqsiz / yo'qolgan / topildi
// (lib/stockLosses.js). Savdo, kassa va foydaga ta'sir qilmaydi — faqat
// qoldiq (va shu bilan ombor qiymati) kamayadi.
// (2026-12-24) Tannarxni ko'rmaydigan kassir uchun: narx pastmi — server o'zi aytadi, tannarx chiqmaydi.
router.post('/price-check', authRequired, permRequired('sotuv'), (req, res) => {
  const data = readData();
  const cfg = getMarkup(data);
  const out = (Array.isArray(req.body?.items) ? req.body.items : []).slice(0, 200).map((it) => {
    const p = data.products.find((x) => Number(x.id) === Number(it?.product_id));
    const base = p ? Math.round(partCostNow(data, p, saleLocationId(data)).next) : 0;
    const net = Number(it?.net);
    if (!(base > 0) || !Number.isFinite(net)) return { low: false, below: false };
    const min = minPercent(cfg, base);
    return { low: min !== null && net < base * (1 + min / 100) - 0.5, below: net < base - 0.5 };
  });
  res.json(out);
});

router.get('/losses', authRequired, (req, res) => {
  const data = readData();
  res.json(allLosses(data));
});

router.post('/losses/:lossId/found', authRequired, permRequired('qoldiq_tuzatish'), (req, res) => {
  const data = readData();
  const r = markFound(data, {
    lossId: req.params.lossId,
    quantity: req.body?.quantity,
    locationId: req.body?.location_id,
    note: req.body?.note,
    performedBy: req.user?.full_name,
  });
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(data);
  res.json({ success: true, loss: r.loss });
});

router.post('/:id/adjust-stock', authRequired, permRequired('qoldiq_tuzatish'), (req, res) => {
  const data = readData();
  const r = adjustStock(data, {
    productId: req.params.id,
    locationId: req.body?.location_id,
    actualQty: req.body?.actual_qty,
    reason: req.body?.reason,
    note: req.body?.note,
    performedBy: req.user?.full_name,
  });
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(data);
  res.json({ success: true, loss: r.loss });
});

router.get('/similar', authRequired, (req, res) => {
  res.json(findSimilarProducts(readData()));
});

router.post('/similar/dismiss', authRequired, permRequired('mahsulot_tahrir'), (req, res) => {
  const { a, b } = req.body || {};
  if (!a || !b) return res.status(400).json({ error: "Juftlik noto'g'ri" });
  const data = readData();
  dismissPair(data, a, b);
  writeData(data);
  res.json({ success: true });
});

router.post('/merge/preview', authRequired, permRequired('mahsulot_tahrir'), (req, res) => {
  const { keep_id, merge_id, sale_price_from, cost_from } = req.body || {};
  const r = planMerge(readData(), keep_id, merge_id, { salePriceFrom: sale_price_from, costFrom: cost_from });
  if (r.error) return res.status(400).json({ error: r.error });
  res.json({ ...r.plan, need_cost_choice: !!r.needCostChoice });
});

router.post('/merge', authRequired, permRequired('mahsulot_tahrir'), permRequired('mahsulot_ochirish'), (req, res) => {
  const { keep_id, merge_id, sale_price_from, cost_from } = req.body || {};
  const data = readData();
  const r = applyMerge(data, keep_id, merge_id, { salePriceFrom: sale_price_from, costFrom: cost_from, by: req.user?.full_name || "Noma'lum" });
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(data);
  res.json({ success: true, plan: r.plan });
});

// (3/c) Ruxsat etilgan o'lchov birliklari — "dona" standart, qolganlari
// kasr (0.5, 1.25 va h.k.) miqdorda sotilishi mumkin.
export const VALID_UNITS = ['dona', 'kg', 'gramm', 'metr', 'litr'];

function normalizeProduct(product = {}) {
  const costPrice = Number(product.costPrice ?? product.purchase_price ?? 0) || 0;
  return {
    ...product,
    costPrice,
    purchase_price: costPrice,
    // Partiya tannarxi: o'rtacha (ombor qiymati) va hozir sotilsa ketadigani.
    cost_avg: avgCost(product),
    cost_next: nextCost(product),
    // (3/c) Eski mahsulotlarda bu maydonlar umuman bo'lmasligi mumkin —
    // shuning uchun har doim standart qiymat bilan qaytaramiz, frontend
    // formasi va Sotuv sahifasi hech qachon "undefined" bilan ishlamasin.
    unit: VALID_UNITS.includes(product.unit) ? product.unit : 'dona',
    cost_currency: product.cost_currency === 'USD' ? 'USD' : 'UZS',
    dual_mode: !!product.dual_mode,
    whole_size: Number(product.whole_size || 0) || 0,
    whole_price: Number(product.whole_price || 0) || 0,
    whole_label: product.whole_label || '',
  };
}

function parseNumber(value) {
  return Number(value ?? 0) || 0;
}

// (3/c) Bitta mahsulot ikki xil rejimda sotilishi mumkin: "butun" holda
// (masalan bitta shisha, belgilangan qadoq-narxi bilan) yoki o'lchovga
// qarab bo'lib (masalan litrlab). Ikkalasi ham BITTA umumiy ombor
// qoldig'idan (asosiy o'lchov birligida, masalan litr) kamayadi. Shu
// sababli bu rejim yoqilganda whole_size (1 butunga necha baza-birlik
// to'g'ri kelishi) va whole_price (1 butun narxi) MAJBURIY — aks holda
// ombordan qancha ayirishni hisoblab bo'lmaydi.
export function validateUnitFields(body) {
  const unit = VALID_UNITS.includes(body.unit) ? body.unit : 'dona';
  const dual_mode = !!body.dual_mode;
  if (dual_mode) {
    const whole_size = parseNumber(body.whole_size);
    const whole_price = parseNumber(body.whole_price);
    if (whole_size <= 0 || whole_price <= 0) {
      return { error: "Ikki xil rejim uchun \"1 butunga necha " + unit + "\" va \"1 butun narxi\" to'g'ri kiritilishi kerak" };
    }
    return {
      unit,
      dual_mode: true,
      whole_size,
      whole_price,
      whole_label: String(body.whole_label || '').trim() || 'butun',
    };
  }
  return { unit, dual_mode: false, whole_size: 0, whole_price: 0, whole_label: '' };
}

// (6) Mahsulotda tayyor (ishlab chiqaruvchidan kelgan) shtrix-kod bo'lmasa,
// Posway o'zi ICHKI FOYDALANISH uchun ajratilgan EAN-13 prefiksi (20-29)
// asosida noyob shtrix-kod yaratib beradi — bu oraliq hech qachon haqiqiy
// mahsulot kodlari bilan to'qnashmaydi (xalqaro standart shunday belgilagan).
export function generateBarcode(id) {
  const base = '20' + String(id).padStart(10, '0'); // 12 xonali asos
  let sum = 0;
  for (let i = 0; i < base.length; i++) {
    const digit = Number(base[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return base + String(check); // 13 xonali EAN-13
}

export function barcodeTaken(data, code, excludeId) {
  const c = String(code || '').trim();
  if (!c) return false;
  return data.products.some((p) => !p.is_deleted && p.id != excludeId && (String(p.barcode || '').trim() === c || (p.alt_barcodes || []).includes(c)));
}

// (yangi) Bu mahsulotga tegishli barcha kirim/qarz yozuvlari — mahsulotni
// o'chirishda kassa/qarz ta'siri "shunchaki yo'q bo'lib qolmasligi" uchun.
function kirimEntriesFor(data, productId) {
  return (data.supplier_debts || []).filter((d) => d.product_id == productId);
}

function kirimSummaryFor(data, productId) {
  const entries = kirimEntriesFor(data, productId);
  const naqdKartaTotal = entries.filter((e) => e.payment_type !== 'nasiya').reduce((s, e) => s + Number(e.amount || 0), 0);
  const nasiyaTotal = entries.filter((e) => e.payment_type === 'nasiya').reduce((s, e) => s + Number(e.amount || 0), 0);
  return { count: entries.length, naqdKartaTotal, nasiyaTotal };
}

router.get('/', authRequired, (req, res) => {
  const { includeDeleted } = req.query;
  const search = String(req.query.search || '');
  const data = readData();
  let rows = data.products.map(normalizeProduct);
  if (!includeDeleted) rows = rows.filter((p) => !p.is_deleted);
  if (search) {
    // Skaner raqamlari ham shu yerga tushadi: kodlar alohida solishtiriladi.
    const byOem = new Set(rows.filter((p) => oemMatch(p.oem_codes, search)));
    const hit = new Set(searchList(rows, search, (p) => [p.name, p.brand, p.car_models], (p) => [p.barcode, ...(p.alt_barcodes || [])]));
    rows = rows.filter((p) => hit.has(p) || byOem.has(p));
  }
  // Razborka: komplektga qismlari va tannarx bo'linishi, qismga esa
  // komplekti va kassada sotsa bo'ladigan miqdor (o'zi + komplektdan).
  const shopLoc = saleLocationId(data);
  rows = rows.map((p) => {
    const raw = findProduct(data, p.id);
    if (isCombo(raw)) return comboView(data, raw, shopLoc);
    if (isKit(raw)) {
      const alloc = allocateKitCost(data, raw);
      return {
        ...p,
        is_kit: true,
        kit_sellable_qty: sellableQty(data, raw, shopLoc),
        kit_parts_info: leftFirst(kitParts(data, raw).map((kp) => {
          const a = alloc.find((x) => Number(x.product_id) === Number(kp.product.id)) || {};
          return {
            product_id: kp.product.id,
            name: kp.product.name,
            qty_per: Number(kp.qty_per),
            sale_price: Number(kp.product.sale_price || 0),
            quantity: Number(kp.product.quantity || 0),
            shop_qty: getStock(kp.product, shopLoc),
            allocated_unit_cost: a.unit_cost ?? 0,
            allocated_total_cost: a.total_cost ?? 0,
            cost_share: Number(kp.cost_share) || null,
            barcode: kp.product.barcode || '',
            cost_avg: avgCost(kp.product),
          };
        })),
      };
    }
    if (raw && raw.kit_parent_id != null) {
      const kit = findProduct(data, raw.kit_parent_id);
      if (isKit(kit)) {
        const link = kit.kit_parts.find((kp) => Number(kp.product_id) === Number(raw.id));
        const now = partCostNow(data, raw, shopLoc);
        return {
          ...p,
          cost_next: now.next,
          code_cost: now.last,
          kit_parent: { id: kit.id, name: kit.name, quantity: Number(kit.quantity || 0), stock: kit.stock || {}, qty_per: Number(link?.qty_per || 0) },
          kit_sellable_qty: sellableQty(data, raw, shopLoc),
        };
      }
    }
    return p;
  });
  res.json(rows.map((p) => withCode(req, data, p)).sort((a, b) => {
    if (!!a.is_deleted !== !!b.is_deleted) return a.is_deleted ? 1 : -1;
    return a.name.localeCompare(b.name);
  }));
});

// ---------- KOMBO: har xil mollar bitta narxda ----------
// Kassaga va ro'yxatga: ichidagilari, hozirgi tannarxi va nechta sotsa bo'lishi.
function comboView(data, raw, loc) {
  const cost = comboCost(data, raw);
  return {
    ...normalizeProduct(raw), costPrice: cost, purchase_price: cost, cost_avg: cost, cost_next: cost, kit_sellable_qty: sellableQty(data, raw, loc),
    combo_parts_info: (raw.combo_parts || []).map((kp) => {
      const p = findProduct(data, kp.product_id);
      return { product_id: Number(kp.product_id), qty_per: Number(kp.qty_per), name: p?.name || '?', unit: p?.unit || 'dona', sale_price: Number(p?.sale_price) || 0, cost: p ? partCost(data, p) : 0, missing: !p || !!p.is_deleted };
    }),
  };
}

function saveCombo(req, res) {
  const data = readData();
  const old = req.params.id ? findProduct(data, req.params.id) : null;
  if (req.params.id && !isCombo(old)) return res.status(404).json({ error: 'Kombo topilmadi' });
  const name = capFirst(req.body?.name);
  const price = Math.round(Number(req.body?.sale_price) || 0);
  if (!name) return res.status(400).json({ error: 'Kombo nomini yozing' });
  if (!(price > 0)) return res.status(400).json({ error: 'Kombo narxini yozing' });
  const parts = new Map();
  for (const row of Array.isArray(req.body?.parts) ? req.body.parts : []) {
    const p = findProduct(data, row?.product_id);
    if (!p || p.is_deleted) return res.status(400).json({ error: 'Kombodagi mahsulot topilmadi' });
    if (p.is_combo) return res.status(400).json({ error: "Kombo ichiga boshqa kombo qo'shib bo'lmaydi" });
    const q = roundQty(Number(String(row.qty_per ?? '').replace(',', '.')) || 0);
    if (!(q > 0)) return res.status(400).json({ error: `"${p.name}": sonini yozing` });
    if ((p.unit || 'dona') === 'dona' && Math.abs(q - Math.round(q)) > 1e-6) return res.status(400).json({ error: `"${p.name}": dona butun son bo'lishi kerak` });
    parts.set(Number(p.id), roundQty((parts.get(Number(p.id)) || 0) + q));
  }
  if (parts.size === 0 || (parts.size === 1 && [...parts.values()][0] <= 1)) return res.status(400).json({ error: "Komboga kamida ikkita mahsulot qo'shing" });
  const barcode = String(req.body?.barcode || '').trim();
  if (barcode && barcodeTaken(data, barcode, old?.id)) return res.status(400).json({ error: 'Bu shtrix-kod boshqa mahsulotda bor' });
  const now = new Date().toISOString();
  let c = old;
  if (!c) {
    const id = nextId(data, 'products');
    c = {
      id, is_combo: true, brand: '', category: '', part_type: findProduct(data, [...parts.keys()][0]).part_type || 'original', costPrice: 0, purchase_price: 0,
      cost_currency: 'UZS', cost_usd: null, sold_count: 0, sales_count: 0, quantity: 0, stock: {}, min_quantity: 0, car_models: '', barcode: barcode || generateBarcode(id),
      unit: 'dona', dual_mode: false, whole_size: 0, whole_price: 0, whole_label: '', created_at: now,
    };
    data.products.push(c);
  }
  Object.assign(c, { name, sale_price: price, combo_parts: [...parts].map(([product_id, qty_per]) => ({ product_id, qty_per })), warranty_days: cleanWarranty(req.body?.warranty_days, cleanWarranty(c.warranty_days, 1)), updated_at: now });
  if (barcode) c.barcode = barcode;
  c.costPrice = comboCost(data, c);
  c.purchase_price = c.costPrice;
  writeData(data);
  res.json(comboView(data, c, saleLocationId(data)));
}
router.post('/combo', authRequired, permRequired('mahsulot_tahrir'), saveCombo);
router.put('/combo/:id', authRequired, permRequired('mahsulot_tahrir'), saveCombo);

// ---------- RAZBORKA: komplekt qismlari ----------
// Qismlar ro'yxatini saqlaydi: mavjud qismlar yangilanadi, yangilari oddiy
// mahsulot sifatida (qoldig'i 0) yaratiladi, ro'yxatdan olib tashlanganlari
// komplektdan uziladi (qoldig'i yoki tarixi bo'lmasa — yashiriladi).
router.put('/:id/kit', authRequired, permRequired('mahsulot_tahrir'), (req, res) => {
  const data = readData();
  const kit = findProduct(data, req.params.id);
  if (!kit || kit.is_deleted) return res.status(404).json({ error: 'Topilmadi' });
  if (kit.is_combo) return res.status(400).json({ error: "Kombo qismlarga bo'linmaydi" });
  if (kit.kit_parent_id != null) return res.status(400).json({ error: "Qismning o'zi komplekt bo'la olmaydi" });
  const incoming = Array.isArray(req.body?.parts) ? req.body.parts : [];

  // Avval HAMMASINI tekshiramiz.
  const clean = [];
  for (const row of incoming) {
    const name = String(row?.name || '').trim();
    const qty_per = Number(String(row?.qty_per ?? '').replace(',', '.'));
    const sale_price = Number(row?.sale_price) || 0;
    if (!name && !row?.product_id) continue;
    if (!name) return res.status(400).json({ error: 'Qism nomini kiriting' });
    if (!(qty_per > 0)) return res.status(400).json({ error: `"${name}" — 1 komplektda nechta ekanini kiriting` });
    if (sale_price < 0) return res.status(400).json({ error: `"${name}" narxi noto'g'ri` });
    let existing = null;
    if (row.product_id != null && row.product_id !== '') {
      existing = findProduct(data, row.product_id);
      if (!existing || existing.is_deleted) return res.status(400).json({ error: `"${name}" qismi topilmadi` });
      if (existing.kit_parent_id != null && Number(existing.kit_parent_id) !== Number(kit.id)) {
        return res.status(400).json({ error: `"${existing.name}" boshqa komplektning qismi` });
      }
      if (Number(existing.id) === Number(kit.id)) return res.status(400).json({ error: "Komplekt o'ziga qism bo'la olmaydi" });
    }
    const share = Number(row.cost_share);
    clean.push({ name: capFirst(name), qty_per: roundQty(qty_per), sale_price, existing, cost_share: share > 0 ? share : null, keepShare: row.cost_share === undefined });
  }

  const now = new Date().toISOString();
  const keepIds = new Set();
  const newLinks = [];
  for (const row of clean) {
    let part = row.existing;
    if (part) {
      part.name = row.name;
      part.sale_price = row.sale_price;
      part.kit_parent_id = kit.id;
      part.kit_qty_per = row.qty_per;
      part.updated_at = now;
    } else {
      const id = nextId(data, 'products');
      part = {
        id,
        name: row.name,
        brand: kit.brand || '',
        category: kit.category || '',
        part_type: kit.part_type || 'original',
        costPrice: 0,
        purchase_price: 0,
        cost_currency: 'UZS',
        cost_usd: null,
        sold_count: 0,
        sales_count: 0,
        sale_price: row.sale_price,
        quantity: 0,
        stock: {},
        // Qismlar uchun "kam qoldi" xabari kerak emas — ular komplektdan chiqadi.
        min_quantity: 0,
        car_models: kit.car_models || '',
        barcode: generateBarcode(id),
        unit: 'dona',
        dual_mode: false,
        whole_size: 0,
        whole_price: 0,
        whole_label: '',
        kit_parent_id: kit.id,
        kit_qty_per: row.qty_per,
        created_at: now,
        updated_at: now,
      };
      data.products.push(part);
    }
    keepIds.add(Number(part.id));
    const before = (kit.kit_parts || []).find((kp) => Number(kp.product_id) === Number(part.id));
    const share = row.keepShare ? before?.cost_share : row.cost_share;
    newLinks.push({ product_id: part.id, qty_per: row.qty_per, ...(share > 0 ? { cost_share: share } : {}) });
  }

  // Ro'yxatdan olib tashlangan eski qismlar — komplektdan uziladi.
  for (const old of Array.isArray(kit.kit_parts) ? kit.kit_parts : []) {
    if (keepIds.has(Number(old.product_id))) continue;
    const part = findProduct(data, old.product_id);
    if (!part) continue;
    part.kit_parent_id = null;
    part.kit_qty_per = null;
    const hasHistory = (data.stock_movements || []).some((m) => Number(m.product_id) === Number(part.id));
    if (Number(part.quantity || 0) === 0 && !hasHistory) part.is_deleted = true;
    part.updated_at = now;
  }

  kit.kit_parts = newLinks;
  kit.updated_at = now;
  writeData(data);
  const alloc = allocateKitCost(data, kit);
  res.json({ ok: true, parts: newLinks, allocation: alloc.map(({ unit_cost_exact, ...rest }) => rest) });
});

// Qo'lda razbor: N ta komplektni tanlangan joyda qismlarga ajratish.
router.post('/:id/disassemble', authRequired, permRequired('mahsulot_tahrir'), (req, res) => {
  const data = readData();
  const kit = findProduct(data, req.params.id);
  if (!kit || kit.is_deleted) return res.status(404).json({ error: 'Topilmadi' });
  const locationId = resolveLocationId(data, req.body?.location_id);
  if (locationId === null) return res.status(400).json({ error: "Joy (do'kon/ombor) noto'g'ri tanlangan" });
  const result = disassembleKit(data, kit, locationId, req.body?.count, {
    performed_by: req.user?.full_name,
    source_type: 'manual',
    note: String(req.body?.note || '').trim(),
  });
  if (result.error) return res.status(400).json({ error: result.error });
  writeData(data);
  res.json(result.record);
});

// ---------- DOLLAR KURSI ----------
// Kurs o'zgarganda dollardagi mahsulotlarning so'mdagi tannarxi qayta
// hisoblanadi va har biriga "narxni qayta ko'rib chiqing" belgisi
// qo'yiladi (sotish narxi va do'kondagi narx yorlig'ini yangilash uchun).
// Belgi foydalanuvchi "Ko'rib chiqildi" bosmaguncha turadi.
router.get('/usd-rate', authRequired, (req, res) => {
  const data = readData();
  res.json({
    rate: getUsdRate(data),
    updated_at: data.meta?.usd_rate_updated_at || null,
    history: (data.meta?.usd_rate_history || []).slice(-30).reverse(),
  });
});

// (2026-12-22) Markaziy bank kursi — faqat taklif. `offer`: tepada so'raladimi.
router.get('/usd-rate/cbu', authRequired, permRequired('mahsulot_tahrir'), async (req, res) => {
  const cbu = await getCbuRate();
  const data = readData();
  const rate = getUsdRate(data);
  const far = (a, b) => Math.abs(a - b) / b >= 0.01;
  const skip = Number(data.meta?.usd_rate_skip) || 0;
  const usd = data.products.filter((p) => !p.is_deleted && p.cost_currency === 'USD' && Number(p.cost_usd) > 0).length;
  res.json({ cbu, rate, usd_products: usd, offer: !!cbu && rate > 0 && usd > 0 && cbu.rate !== rate && (skip ? far(cbu.rate, skip) : true) });
});

// «Kerak emas»: bank kursi yana 1% dan ko'p o'zgarmaguncha so'ralmaydi.
router.post('/usd-rate/skip', authRequired, permRequired('mahsulot_tahrir'), (req, res) => {
  const data = readData();
  if (!data.meta) data.meta = {};
  data.meta.usd_rate_skip = Math.round(Number(req.body?.rate) || 0);
  writeData(data);
  res.json({ success: true });
});

router.put('/usd-rate', authRequired, permRequired('mahsulot_tahrir'), (req, res) => {
  const rate = Math.round(Number(req.body?.rate) || 0);
  if (!(rate > 0)) return res.status(400).json({ error: "Kursni to'g'ri kiriting (masalan 12 800)" });
  const data = readData();
  if (!data.meta) data.meta = {};
  const oldRate = getUsdRate(data);
  if (oldRate === rate) return res.json({ success: true, rate, changed: [] });
  const now = new Date().toISOString();

  const changed = [];
  for (const p of data.products) {
    rerateLayers(p, rate);
    if (p.is_deleted || p.cost_currency !== 'USD' || !(Number(p.cost_usd) > 0)) continue;
    const oldCost = Number(p.costPrice || 0);
    const newCost = Math.round(Number(p.cost_usd) * rate);
    if (newCost === oldCost) continue;
    p.costPrice = newCost;
    p.purchase_price = newCost;
    p.updated_at = now;
    // Bir necha marta ketma-ket o'zgarsa — eng birinchi (ko'rib chiqilmagan)
    // eski tannarx saqlanib qoladi, shunda umumiy farq ko'rinadi.
    p.price_review = {
      old_cost: p.price_review?.old_cost ?? oldCost,
      new_cost: newCost,
      old_rate: p.price_review?.old_rate ?? oldRate,
      new_rate: rate,
      at: now,
    };
    changed.push({ id: p.id, name: p.name, cost_usd: p.cost_usd, old_cost: oldCost, new_cost: newCost, sale_price: Number(p.sale_price || 0) });
  }

  data.meta.usd_rate = rate;
  // O'zi bozor kursini yozgan bo'lsa — bank kursi darrov qayta taklif qilinmaydi.
  const cbu = lastCbuRate();
  if (cbu && cbu.rate !== rate) data.meta.usd_rate_skip = cbu.rate;
  else delete data.meta.usd_rate_skip;
  data.meta.usd_rate_updated_at = now;
  if (!Array.isArray(data.meta.usd_rate_history)) data.meta.usd_rate_history = [];
  data.meta.usd_rate_history.push({ old_rate: oldRate, rate, at: now, by: req.user?.full_name || "Noma'lum", changed_count: changed.length });

  writeData(data);
  res.json({ success: true, rate, changed });
});

// "Narxni ko'rib chiqdim" — kurs o'zgarishidan keyingi ogohlantirish
// olib tashlanadi (ixtiyoriy ravishda yangi sotish narxi ham saqlanadi).
router.post('/:id/price-reviewed', authRequired, permRequired('mahsulot_tahrir'), (req, res) => {
  const data = readData();
  const p = data.products.find((pp) => pp.id == req.params.id);
  if (!p) return res.status(404).json({ error: 'Topilmadi' });
  if (req.body?.sale_price !== undefined && req.body.sale_price !== '') {
    const sp = Number(req.body.sale_price);
    if (!(sp >= 0)) return res.status(400).json({ error: "Sotish narxi noto'g'ri" });
    p.sale_price = Math.round(sp);
  }
  p.price_review = null;
  p.updated_at = new Date().toISOString();
  writeData(data);
  res.json({ success: true, product: normalizeProduct(p) });
});

// (2026-12-25) Eski partiya tugagan mahsulotlar: narx o'zgaradimi yoki yo'qmi.
router.get('/batch-ended', authRequired, permRequired('mahsulot_tahrir'), (req, res) => res.json({ items: openNotices(readData()) }));
router.post('/:id(\\d+)/batch-ended', authRequired, permRequired('mahsulot_tahrir'), (req, res) => {
  const data = readData();
  const p = data.products.find((x) => x.id == req.params.id && !x.is_deleted);
  if (!p) return res.status(404).json({ error: 'Mahsulot topilmadi' });
  if (req.body?.sale_price !== undefined) {
    const v = Math.round(Number(req.body.sale_price));
    if (!(v > 0)) return res.status(400).json({ error: "Sotish narxini to'g'ri kiriting" });
    p.sale_price = v;
    p.updated_at = new Date().toISOString();
  }
  answerNotice(p);
  writeData(data);
  return res.json({ items: openNotices(data) });
});

router.get('/low-stock', authRequired, (req, res) => {
  const data = readData();
  const rows = data.products.filter(isLow).map(normalizeProduct).sort((a, b) => a.quantity - b.quantity);
  res.json(rows);
});

// (6) Shtrix-kod skaneridan aniq (exact) moslikni topish uchun — skaner
// odatda juda tez klaviatura terish sifatida ishlaydi, shuning uchun
// Pos.jsx qidiruv maydoniga "Enter" bosilganda avval shu yo'l orqali aniq
// moslikni tekshiradi, topilmasa oddiy matn qidiruviga tushadi.
const withCode = (req, data, p) => (seesCost(req.user) ? p : { ...p, tn_kod: costCode(p, data.meta?.print_design?.label) });

router.get('/barcode/:code', authRequired, (req, res) => {
  const data = readData();
  const code = String(req.params.code || '').trim();
  // (2026-12-08) Qo'shilgan mahsulotning eski shtrix-kodi ham (alt_barcodes).
  const byCode = (c) => data.products.find((p) => !p.is_deleted && (String(p.barcode || '').trim() === c || (p.alt_barcodes || []).includes(c)));
  // (2026-12-27) AQSh kodini (UPC) skanerning biri 12 xonali, boshqasi oldiga 0 qo'yib beradi.
  const product = byCode(code) || (/^\d{12}$/.test(code) ? byCode(`0${code}`) : /^0\d{12}$/.test(code) ? byCode(code.slice(1)) : null);
  if (!product) return res.status(404).json({ error: 'Bu shtrix-kod bo\'yicha mahsulot topilmadi' });
  const out = normalizeProduct(product);
  // Qism, komplekt yoki kombo — kassada sotsa bo'ladigan miqdor ham.
  if (isCombo(product)) return res.json(withCode(req, data, comboView(data, product, saleLocationId(data))));
  if (product.kit_parent_id != null || isKit(product)) out.kit_sellable_qty = sellableQty(data, product, saleLocationId(data));
  if (product.kit_parent_id != null) { const now = partCostNow(data, product, saleLocationId(data)); out.cost_next = now.next; out.code_cost = now.last; }
  if (isKit(product)) out.is_kit = true;
  res.json(withCode(req, data, out));
});

// (yangi) Mahsulotni o'chirishdan oldin — unga bog'liq kirim tarixi
// (naqt/karta orqali kassadan ketgan pul, yoki ta'minotchiga nasiya qarz)
// bor-yo'qligini ko'rsatadi, shunda frontend o'chirishdan oldin to'g'ri
// savol berishi mumkin ("bekor qilamizmi yoki tarix saqlansinmi").
router.get('/:id/kirim-summary', authRequired, (req, res) => {
  const data = readData();
  const product = data.products.find((p) => p.id == req.params.id);
  if (!product) return res.status(404).json({ error: 'Topilmadi' });
  const sum = kirimSummaryFor(data, product.id);
  res.json(seesCost(req.user) ? sum : { count: sum.count });
});

router.get('/:id', authRequired, (req, res) => {
  const data = readData();
  const row = data.products.find((p) => p.id == req.params.id);
  if (!row) return res.status(404).json({ error: 'Topilmadi' });
  res.json(normalizeProduct(row));
});

// (42) Shu mahsulotning to'liq harakatlar tarixi — kirim, sotuv,
// qaytarish, hisobdan chiqarish, tuzatish — barchasi bitta umumiy
// jurnaldan (stock_movements) olinadi, eng yangisidan boshlab.
router.get('/:id/movements', authRequired, (req, res) => {
  const data = readData();
  const product = data.products.find((p) => p.id == req.params.id);
  if (!product) return res.status(404).json({ error: 'Topilmadi' });
  const rows = (data.stock_movements || [])
    .filter((m) => m.product_id == product.id)
    .sort((a, b) => (new Date(b.created_at) - new Date(a.created_at)) || ((b.id || 0) - (a.id || 0)));
  res.json(attachMovementDocs(data, rows));
});

// ---------- YANGI MAHSULOT YARATISH ----------
// Bog'liq: (13) — agar boshlang'ich miqdor (quantity) > 0 bo'lsa, bu ham
// "Kirim" bilan bir xil tan narx x miqdor summasini kassadan ayiradi
// (naqt/karta bo'lsa) yoki ta'minotchiga qarz sifatida yozadi (nasiya
// bo'lsa) — xuddi mavjud mahsulotga kirim qilingandagi kabi, chunki bu ham
// aylanma mablag' sarfi.
router.post('/', authRequired, permRequired('mahsulot_tahrir'), (req, res) => {
  const { name, brand, category, part_type, costPrice, purchase_price, sale_price, quantity, min_quantity, car_models, payment_type, supplier_name: rawSupplierName, note, barcode, location_id: rawLocationId, cost_currency, cost_usd } = req.body;
  if (!name || !part_type) return res.status(400).json({ error: 'Nomi va turi majburiy' });
  const qty = parseNumber(quantity);
  let normalizedCostPrice = parseNumber(costPrice ?? purchase_price);
  // "Oldindan bor edi" — do'konda Posway'dan oldin bor bo'lgan tovar:
  // qoldiq va tannarx yoziladi, lekin kassaga ham, ta'minotchiga ham
  // hech qanday ta'sir qilmaydi.
  const isOpening = payment_type === 'boshlangich';

  // (3/c) O'lchov birligi va ikki xil rejim (butun/o'lchovga bo'lib sotish).
  const unitFields = validateUnitFields(req.body);
  if (unitFields.error) return res.status(400).json({ error: unitFields.error });

  // (6) Mahsulot o'zining tayyor shtrix-kodi bilan kelgan bo'lsa, shuni
  // ishlatamiz (boshqa mahsulotda takrorlanmasligi kerak); bo'sh qoldirilsa
  // pastda (id ma'lum bo'lgach) Posway o'zi noyob kod yaratib beradi.
  const trimmedBarcode = String(barcode || '').trim();

  // (31) Endi to'lov turidan qat'iy nazar (naqd, karta yoki nasiya) —
  // har qanday kirim ta'minotchiga bog'lanadi, shunda "qaysi tovar qaysi
  // ta'minotchidan kelgani" har doim aniq bo'ladi (avval bu faqat nasiya
  // uchun talab qilinardi).
  if (qty > 0 && (normalizedCostPrice > 0 || cost_currency === 'USD')) {
    if (!['naqd', 'karta', 'nasiya', 'boshlangich'].includes(payment_type)) {
      return res.status(400).json({ error: "To'lov turini tanlang" });
    }
    if (!cleanSupplierName(rawSupplierName) && !isOpening) {
      return res.status(400).json({ error: "Ta'minotchi nomini kiriting" });
    }
  }

  const data = readData();
  // (2026-12-08) Ta'minotchi nomi tozalanadi / telefon bo'yicha aniqlanadi.
  const supplier_name = resolveSupplierName(data, rawSupplierName, req.body.supplier_phone);
  if (req.body.supplier_phone && supplier_name) {
    const ph = setSupplierPhone(data, supplier_name, req.body.supplier_phone);
    if (ph.error) return res.status(400).json({ error: ph.error });
  }

  // Dollar tanlangan bo'lsa — so'mdagi tannarx joriy kursdan hisoblanadi.
  const resolvedCost = resolveCost(data, { cost_currency, cost_usd, costPrice: normalizedCostPrice });
  if (resolvedCost.error) return res.status(400).json({ error: resolvedCost.error });
  normalizedCostPrice = resolvedCost.costPrice;

  // Joylar: boshlang'ich miqdor qaysi joyga (do'kon/ombor) yoziladi.
  const location_id = resolveLocationId(data, rawLocationId);
  if (location_id === null) return res.status(400).json({ error: "Joy (do'kon/ombor) noto'g'ri tanlangan" });

  if (trimmedBarcode && barcodeTaken(data, trimmedBarcode)) {
    return res.status(400).json({ error: 'Bu shtrix-kod boshqa mahsulotda allaqachon ishlatilgan' });
  }

  const dupErr = duplicateError(data, [{ new_product_name: name, new_product_brand: brand, new_product_part_type: part_type, new_product_oem: req.body.oem_codes, dup_ok: req.body.dup_ok }]);
  if (dupErr) return res.status(400).json(dupErr);
  const ready = prepareNew(data, { new_product_name: name, new_product_brand: brand, new_product_part_type: part_type, new_product_car_models: car_models });

  const id = nextId(data, 'products');
  const now = new Date().toISOString();
  const newProduct = {
    id,
    name: ready.new_product_name,
    brand: ready.new_product_brand,
    category: category || '',
    part_type: ready.new_product_part_type,
    costPrice: normalizedCostPrice,
    purchase_price: normalizedCostPrice,
    cost_currency: resolvedCost.cost_currency,
    cost_usd: resolvedCost.cost_usd,
    sold_count: 0,
    sales_count: 0,
    sale_price: parseNumber(sale_price),
    quantity: qty,
    stock: { [String(location_id)]: qty },
    min_quantity: parseNumber(min_quantity ?? 2),
    car_models: ready.new_product_car_models,
    warranty_days: cleanWarranty(req.body.warranty_days, 1),
    // (6) Tayyor kod bo'lsa o'shani, aks holda o'zimiz yaratgan noyob
    // shtrix-kodni saqlaymiz — hech qanday mahsulot shtrix-kodsiz qolmaydi.
    barcode: trimmedBarcode || generateBarcode(id),
    oem_codes: cleanOemCodes(req.body.oem_codes),
    // (3/c) unit — asosiy o'lchov birligi (qoldiq shu birlikda saqlanadi).
    // dual_mode yoqilsa, sale_price "o'lchovga bo'lib" sotilganda 1 birlik
    // narxi bo'lib qoladi, whole_price esa "butun" holda sotilgandagi narx.
    unit: unitFields.unit,
    dual_mode: unitFields.dual_mode,
    whole_size: unitFields.whole_size,
    whole_price: unitFields.whole_price,
    whole_label: unitFields.whole_label,
    created_at: now,
    updated_at: now,
  };
  data.products.push(newProduct);

  let opening_id = null;
  let document_id = null;
  if (qty > 0 && isOpening) {
    opening_id = joinOpening(data, req.body.opening_id, { item: { product_id: id, product_name: newProduct.name, quantity: qty, unit_cost: normalizedCostPrice }, supplier_name, location_id, note, by: req.user?.full_name, at: now });
    logStockMovement(data, {
      product_id: id,
      product_name: newProduct.name,
      type: 'kirim',
      location_id,
      quantity_delta: qty,
      unit_cost: normalizedCostPrice,
      payment_type: 'boshlangich',
      supplier_name: supplier_name || undefined,
      source_type: 'opening_stock',
      source_id: opening_id,
      performed_by: req.user?.full_name,
      note: note || "Boshlang'ich qoldiq (oldindan bor edi, to'lovsiz)",
    });
  } else if (qty > 0 && normalizedCostPrice > 0) {
    const totalAmount = qty * normalizedCostPrice;
    if (!Array.isArray(data.supplier_debts)) data.supplier_debts = [];
    const debtId = nextId(data, 'supplier_debts');
    const entry = {
      id: debtId,
      supplier_name,
      amount: totalAmount,
      product_id: id,
      product_name: newProduct.name,
      quantity: qty,
      unit_cost: normalizedCostPrice,
      payment_type,
      note: note || '',
      cash_movement_id: null,
      location_id,
      created_at: now,
    };
    if (payment_type !== 'nasiya') {
      if (!Array.isArray(data.cash_movements)) data.cash_movements = [];
      const movementId = nextId(data, 'cash_movements');
      data.cash_movements.push({
        id: movementId,
        amount: totalAmount,
        category: 'Mahsulot kirim (yuk)',
        description: `${newProduct.name} — ${qty} dona (yangi mahsulot, ${supplier_name})`,
        recorded_by: req.user?.full_name || "Noma'lum",
        date_time: now,
        created_at: now,
        updated_at: now,
        payment_method: payment_type,
        is_inventory: true,
        supplier_debt_id: debtId,
      });
      entry.cash_movement_id = movementId;
    }
    data.supplier_debts.push(entry);
    document_id = joinKirimDoc(data, req.body.document_id, entry, req.user?.full_name);
    newProduct.cost_layers = [{ q: roundQty(qty), c: normalizedCostPrice, at: now, ref: debtId, ...(resolvedCost.cost_usd ? { usd: resolvedCost.cost_usd } : {}) }];
    logStockMovement(data, {
      product_id: id,
      product_name: newProduct.name,
      type: 'kirim',
      location_id,
      quantity_delta: qty,
      unit_cost: normalizedCostPrice,
      payment_type,
      supplier_name,
      source_type: 'supplier_debt',
      source_id: debtId,
      performed_by: req.user?.full_name,
      note: note || '',
    });
  }

  writeData(data);
  res.json({ id, barcode: newProduct.barcode, opening_id, document_id });
});

router.put('/:id', authRequired, permRequired('mahsulot_tahrir'), (req, res) => {
  const data = readData();
  const idx = data.products.findIndex((p) => p.id == req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Topilmadi' });
  if (data.products[idx].is_combo) return res.status(400).json({ error: "Bu kombo. Uni kombo oynasida o'zgartiring" });
  const { name, brand, category, part_type, costPrice, purchase_price, sale_price, quantity, min_quantity, car_models, sold_count, sales_count, barcode, stock, cost_currency, cost_usd } = req.body;
  // Dollar tanlangan bo'lsa — so'mdagi tannarx joriy kursdan hisoblanadi.
  const resolvedCost = resolveCost(data, { cost_currency, cost_usd, costPrice: parseNumber(costPrice ?? purchase_price) });
  if (resolvedCost.error) return res.status(400).json({ error: resolvedCost.error });
  const normalizedCostPrice = resolvedCost.costPrice;
  if (!(normalizedCostPrice >= 0) || Number(sale_price) < 0) return res.status(400).json({ error: "Narx manfiy bo'lmaydi" });

  // Joylar: yangi sahifa har bir joy uchun miqdorni alohida yuboradi
  // ({ [location_id]: miqdor }). Avval HAMMASINI tekshiramiz — hech narsa
  // o'zgartirilmasdan oldin.
  let stockTargets = null;
  if (stock && typeof stock === 'object') {
    stockTargets = {};
    for (const [key, value] of Object.entries(stock)) {
      const loc = activeLocations(data).find((l) => String(l.id) === String(key));
      if (!loc) return res.status(400).json({ error: "Joy (do'kon/ombor) noto'g'ri" });
      const v = Number(value);
      if (!Number.isFinite(v) || v < 0) return res.status(400).json({ error: `${loc.name} uchun miqdor noto'g'ri` });
      // Oldindan kasr turgan qoldiq o'zgarmasa, tahrirlashga xalaqit bermaydi.
      if (wrongDona(req.body.unit ?? data.products[idx].unit, v) && Math.abs(v - getStock(data.products[idx], loc.id)) > 1e-6) return res.status(400).json({ error: `${loc.name}: dona butun son bo'lishi kerak` });
      stockTargets[String(loc.id)] = roundQty(v);
    }
  }

  // (3/c) O'lchov birligi va ikki xil rejim — tahrirlashda ham xuddi
  // yaratishdagi kabi tekshiriladi.
  const unitFields = validateUnitFields(req.body);
  if (unitFields.error) return res.status(400).json({ error: unitFields.error });

  // (6) Tahrirlashda shtrix-kod ham o'zgartirilishi mumkin — lekin
  // boshqa faol mahsulotda band qilingan kod bilan to'qnashmasligi kerak.
  // Bo'sh qoldirilsa, mahsulot shtrix-kodsiz qolib ketmasligi uchun avtomatik
  // yaratib beramiz (masalan eski, hali kodsiz mahsulot birinchi marta
  // tahrirlanayotganda).
  const trimmedBarcode = String(barcode ?? '').trim();
  if (trimmedBarcode && barcodeTaken(data, trimmedBarcode, data.products[idx].id)) {
    return res.status(400).json({ error: 'Bu shtrix-kod boshqa mahsulotda allaqachon ishlatilgan' });
  }
  const resolvedBarcode = trimmedBarcode || data.products[idx].barcode || generateBarcode(data.products[idx].id);
  const productSoldCount = Number(sold_count ?? sales_count ?? data.products[idx].sold_count ?? data.products[idx].sales_count ?? 0) || 0;
  const oldQuantity = Number(data.products[idx].quantity) || 0;
  const oldProduct = data.products[idx];
  data.products[idx] = {
    ...data.products[idx],
    name: capFirst(name),
    brand: brand === undefined ? data.products[idx].brand : capFirst(brand),
    category,
    part_type: resolvePartType(data, part_type),
    costPrice: normalizedCostPrice,
    purchase_price: normalizedCostPrice,
    cost_currency: resolvedCost.cost_currency,
    cost_usd: resolvedCost.cost_usd,
    sold_count: productSoldCount,
    sales_count: productSoldCount,
    sale_price: parseNumber(sale_price),
    // Qoldiq quyida (joylar bo'yicha) alohida qo'llanadi.
    quantity: oldQuantity,
    stock: { ...(oldProduct.stock || {}) },
    min_quantity: parseNumber(min_quantity ?? data.products[idx].min_quantity ?? 2),
    warranty_days: cleanWarranty(req.body.warranty_days, cleanWarranty(data.products[idx].warranty_days, 1)),
    car_models: car_models === undefined ? data.products[idx].car_models : capFirst(car_models),
    barcode: resolvedBarcode,
    oem_codes: req.body.oem_codes !== undefined ? cleanOemCodes(req.body.oem_codes) : (oldProduct.oem_codes || []),
    unit: unitFields.unit,
    dual_mode: unitFields.dual_mode,
    whole_size: unitFields.whole_size,
    whole_price: unitFields.whole_price,
    whole_label: unitFields.whole_label,
    updated_at: new Date().toISOString(),
  };

  // (42) Mahsulotni tahrirlashda miqdor qo'lda o'zgartirilsa (kirim yoki
  // sotuv orqali emas) — bu ham tarixga "tuzatish" sifatida yoziladi,
  // shunda mahsulot tarixida qoldiq hech qachon "sababsiz" o'zgarib
  // qolmaydi.
  //
  // Joylar: har bir joy uchun farq ALOHIDA "tuzatish" sifatida yoziladi.
  // Eski sahifa faqat jami `quantity` yuborsa — farq do'konga qo'llanadi.
  const product = data.products[idx];
  recostNewest(product, oldProduct.costPrice ?? oldProduct.purchase_price, normalizedCostPrice, resolvedCost.cost_usd);
  if (!stockTargets && quantity !== undefined) {
    const shopId = resolveLocationId(data, null);
    const diff = roundQty(parseNumber(quantity) - oldQuantity);
    if (diff !== 0) stockTargets = { [String(shopId)]: Math.max(0, roundQty(getStock(product, shopId) + diff)) };
  }
  for (const [key, target] of Object.entries(stockTargets || {})) {
    const delta = roundQty(target - getStock(product, key));
    if (delta === 0) continue;
    addStock(product, key, delta);
    logStockMovement(data, {
      product_id: product.id,
      product_name: product.name,
      type: 'tuzatish',
      location_id: Number(key),
      quantity_delta: delta,
      source_type: 'manual',
      performed_by: req.user?.full_name,
      note: "Mahsulot tahrirlashda miqdor qo'lda o'zgartirildi",
    });
  }

  // (2026-12-24) Brend yozuvi tuzatildi — xuddi shunday yozilgan boshqa mahsulotlarda ham.
  const wasBrand = String(oldProduct.brand || '').trim();
  if (req.body.rename_brand && wasBrand && product.brand) {
    for (const p of data.products) if (p !== product && String(p.brand || '').trim() === wasBrand) { p.brand = product.brand; p.updated_at = product.updated_at; }
  }

  writeData(data);
  res.json({ success: true, barcode: resolvedBarcode });
});

// (6) Eski, hali shtrix-kodsiz mahsulotlar uchun — to'liq tahrirlash
// formasini ochmasdan, ro'yxatdan bittagina tugma bosib noyob shtrix-kod
// yaratib berish. Agar mahsulotda allaqachon kod bo'lsa, o'shani qaytaradi
// (tasodifan qayta-qayta bosilsa ham eskisi almashtirilmaydi).
router.post('/:id/generate-barcode', authRequired, permRequired('mahsulot_tahrir'), (req, res) => {
  const data = readData();
  const idx = data.products.findIndex((p) => p.id == req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Topilmadi' });
  if (!data.products[idx].barcode) {
    data.products[idx].barcode = generateBarcode(data.products[idx].id);
    data.products[idx].updated_at = new Date().toISOString();
    writeData(data);
  }
  res.json({ barcode: data.products[idx].barcode });
});

// (yangi) Mahsulotni o'chirish endi hech qachon uni bog'liq kirim tarixi
// (kassa harakati, ta'minotchiga qarz) bilan birga "shunchaki yo'q qilib
// yubormaydi" — bu avval jiddiy xato edi: naqt/karta orqali kirim qilingan
// mahsulot o'chirilsa, kassadan ketgan pul hech qachon qaytmasdi va
// hisobga hech qanday iz qoldirmasdi. Endi:
//  - Agar mahsulotga bog'liq kirim yozuvi umuman bo'lmasa — to'g'ridan-
//    to'g'ri (is_deleted=true) yashiriladi, savol berilmaydi.
//  - Aks holda, `action` majburiy: 'cancel_kirim' — bu xato kiritilgan
//    degani, shuning uchun BARCHA bog'liq kirim yozuvlari, ularning kassa
//    harakatlari VA mahsulot qoldig'iga qo'shgan miqdori ham to'liq bekor
//    qilinadi (xuddi Ta'minotchilarga qarzim'dagi bitta kirim yozuvini
//    o'chirish kabi, faqat shu mahsulotning barcha yozuvlari uchun); yoki
//    'keep_history' — kirim tarixi, kassa harakati va ta'minotchiga qarz
//    ATIGA O'ZGARISHSIZ qoladi (pul haqiqatda sarflangan/qarz haqiqiy —
//    faqat mahsulot faol ro'yxatdan chiqariladi).
router.delete('/:id', authRequired, permRequired('mahsulot_ochirish'), (req, res) => {
  const data = readData();
  const product = data.products.find((p) => p.id == req.params.id);
  if (!product) return res.status(404).json({ error: 'Topilmadi' });

  const related = kirimEntriesFor(data, product.id);
  const action = req.body && req.body.action;

  if (related.length > 0) {
    if (!['cancel_kirim', 'keep_history'].includes(action)) {
      return res.status(400).json({
        error: 'confirmation_required',
        message: "Bu mahsulot uchun kirim tarixi bor — avval kassaga/qarzga ta'sirini tanlang.",
        ...kirimSummaryFor(data, product.id),
      });
    }
    if (action === 'cancel_kirim') {
      for (const entry of related) {
        if (entry.cash_movement_id) {
          data.cash_movements = (data.cash_movements || []).filter((m) => m.id !== entry.cash_movement_id);
        }
        removeStockAndLog(data, product, kirimLocationId(data, entry), Number(entry.quantity) || 0, {
          product_name: product.name,
          type: 'kirim_bekor',
          unit_cost: entry.unit_cost,
          payment_type: entry.payment_type,
          supplier_name: entry.supplier_name,
          source_type: 'supplier_debt',
          source_id: entry.id,
          performed_by: req.user?.full_name,
          note: "Mahsulot o'chirilganda kirim tarixi bekor qilindi",
        }, { ref: entry.id, cost: entry.unit_cost, newest: true });
      }
      const relatedIds = new Set(related.map((e) => e.id));
      const touchedDocIds = new Set(related.map((e) => e.kirim_document_id).filter(Boolean));
      data.supplier_debts = (data.supplier_debts || []).filter((d) => !relatedIds.has(d.id));
      // Endi bo'shab qolgan (boshqa mahsulot bandi qolmagan) kirim
      // hujjatlarini ham tozalaymiz.
      if (touchedDocIds.size > 0) {
        const stillUsedDocIds = new Set((data.supplier_debts || []).map((d) => d.kirim_document_id).filter(Boolean));
        data.kirim_documents = (data.kirim_documents || []).filter((doc) => !touchedDocIds.has(doc.id) || stillUsedDocIds.has(doc.id));
      }
    }
    // action === 'keep_history': supplier_debts/cash_movements yozuvlariga tegilmaydi.
  }

  product.is_deleted = true;
  product.deleted_at = new Date().toISOString();
  writeData(data);
  res.json({ success: true });
});

// (yangi) Xato bosilgan "o'chirish"ni bekor qilish — mahsulotni qayta
// faollashtiradi. Agar shu bilan birga kirim ham 'cancel_kirim' orqali
// bekor qilingan bo'lsa, o'sha kirim tarixi tiklanmaydi (chunki bu holda
// "kirim hech qachon bo'lmagan" deb hisoblanadi) — faqat mahsulotning
// o'zi qaytadan faol ro'yxatga chiqadi.
router.post('/:id/restore', authRequired, permRequired('mahsulot_ochirish'), (req, res) => {
  const data = readData();
  const product = data.products.find((p) => p.id == req.params.id);
  if (!product) return res.status(404).json({ error: 'Topilmadi' });
  product.is_deleted = false;
  product.deleted_at = null;
  writeData(data);
  res.json({ success: true });
});

// ---------- YUK KIRIM (mahsulot kirim qilish, to'lov turi bilan) ----------
// Bog'liq: (13) — naqt/karta bo'lsa kassa balansidan ayiriladi (aylanma
// mablag' sifatida, alohida "is_inventory" belgisi bilan — foyda hisobidan
// ikki marta ayirilmasligi uchun, chunki tan narx allaqachon har bir
// sotuvda hisoblanadi); nasiya bo'lsa "Ta'minotchilarga qarzim" bo'limiga yoziladi.
router.post('/:id/kirim', authRequired, permRequired('kirim'), (req, res) => {
  const { quantity, unit_cost, payment_type, supplier_name: rawSupplierName, note, location_id: rawLocationId, cost_currency, cost_usd } = req.body;
  const qty = parseNumber(quantity);
  // "Oldindan bor edi" — kassaga ham, ta'minotchiga ham ta'sir qilmaydi.
  const isOpening = payment_type === 'boshlangich';

  if (qty <= 0) return res.status(400).json({ error: "Miqdorni to'g'ri kiriting" });
  if (!['naqd', 'karta', 'nasiya', 'boshlangich'].includes(payment_type)) {
    return res.status(400).json({ error: "To'lov turini tanlang" });
  }
  if (!cleanSupplierName(rawSupplierName) && !isOpening) {
    return res.status(400).json({ error: "Ta'minotchi nomini kiriting" });
  }

  const data = readData();
  // (2026-12-08) Ta'minotchi nomi tozalanadi / telefon bo'yicha aniqlanadi.
  const supplier_name = resolveSupplierName(data, rawSupplierName, req.body.supplier_phone);
  if (req.body.supplier_phone && supplier_name) {
    const ph = setSupplierPhone(data, supplier_name, req.body.supplier_phone);
    if (ph.error) return res.status(400).json({ error: ph.error });
  }
  const idx = data.products.findIndex((p) => p.id == req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Topilmadi' });
  if (data.products[idx].is_combo) return res.status(400).json({ error: "Komboga kirim qilinmaydi, ichidagi mahsulotlarga kirim qiling" });

  // Joylar: kirim qaysi joyga tushadi.
  const location_id = resolveLocationId(data, rawLocationId);
  if (location_id === null) return res.status(400).json({ error: "Kirim joyi (do'kon/ombor) noto'g'ri tanlangan" });

  // Dollar tanlangan bo'lsa — so'mdagi tannarx joriy kursdan.
  const resolvedCost = resolveCost(data, { cost_currency, cost_usd, costPrice: parseNumber(unit_cost) });
  if (resolvedCost.error) return res.status(400).json({ error: resolvedCost.error });
  const cost = resolvedCost.costPrice;

  const totalAmount = qty * cost;
  const now = new Date().toISOString();

  const stockBefore = roundQty(data.products[idx].quantity);
  const debtId = isOpening ? null : nextId(data, 'supplier_debts');
  addStock(data.products[idx], location_id, qty, { cost: cost > 0 ? cost : undefined, usd: resolvedCost.cost_usd, ref: debtId, at: now });
  data.products[idx] = { ...data.products[idx], updated_at: now };
  // Kafolat — kirimda belgilansa, mahsulot uchun eslab qolinadi.
  if (req.body.warranty_days !== undefined) data.products[idx].warranty_days = cleanWarranty(req.body.warranty_days, cleanWarranty(data.products[idx].warranty_days, 1));
  if (cost > 0) applyCostFields(data.products[idx], resolvedCost);

  if (isOpening) {
    const opening_id = joinOpening(data, req.body.opening_id, { item: { product_id: data.products[idx].id, product_name: data.products[idx].name, quantity: qty, unit_cost: cost }, supplier_name, location_id, note, by: req.user?.full_name, at: now });
    logStockMovement(data, {
      product_id: data.products[idx].id,
      product_name: data.products[idx].name,
      type: 'kirim',
      location_id,
      quantity_delta: qty,
      unit_cost: cost,
      payment_type: 'boshlangich',
      supplier_name: supplier_name || undefined,
      source_type: 'opening_stock',
      source_id: opening_id,
      performed_by: req.user?.full_name,
      note: note || "Boshlang'ich qoldiq (oldindan bor edi, to'lovsiz)",
    });
    writeData(data);
    return res.json({ success: true, opening_id, product: normalizeProduct(data.products[idx]) });
  }

  if (!Array.isArray(data.supplier_debts)) data.supplier_debts = [];
  const entry = {
    id: debtId,
    supplier_name,
    amount: totalAmount,
    product_id: data.products[idx].id,
    product_name: data.products[idx].name,
    quantity: qty,
    unit_cost: cost,
    unit_cost_usd: resolvedCost.cost_usd,
    usd_rate: resolvedCost.usd_rate,
    payment_type,
    note: note || '',
    cash_movement_id: null,
    location_id,
    stock_before: stockBefore,
    created_at: now,
  };

  if (payment_type !== 'nasiya') {
    if (!Array.isArray(data.cash_movements)) data.cash_movements = [];
    const movementId = nextId(data, 'cash_movements');
    data.cash_movements.push({
      id: movementId,
      amount: totalAmount,
      category: 'Mahsulot kirim (yuk)',
      description: `${data.products[idx].name} — ${qty} dona (${supplier_name})`,
      recorded_by: req.user?.full_name || "Noma'lum",
      date_time: now,
      created_at: now,
      updated_at: now,
      payment_method: payment_type,
      is_inventory: true,
      supplier_debt_id: debtId,
    });
    entry.cash_movement_id = movementId;
  }
  data.supplier_debts.push(entry);
  const document_id = joinKirimDoc(data, req.body.document_id, entry, req.user?.full_name);
  logStockMovement(data, {
    product_id: data.products[idx].id,
    product_name: data.products[idx].name,
    type: 'kirim',
    location_id,
    quantity_delta: qty,
    unit_cost: cost,
    payment_type,
    supplier_name,
    source_type: 'supplier_debt',
    source_id: debtId,
    performed_by: req.user?.full_name,
    note: note || '',
  });

  writeData(data);
  res.json({ success: true, document_id, product: normalizeProduct(data.products[idx]) });
});

// ---------- BOSHLANG'ICH QOLDIQ: BIR NECHTA MAHSULOTNI BIR YO'LA ----------
// Posway do'konga endi o'rnatilganda: do'konda/omborda allaqachon bor
// tovarlar (mavjud yoki yangi mahsulot sifatida) qoldiq va tannarxi bilan
// kiritiladi. Kassaga ham, ta'minotchi qarziga ham hech qanday ta'sir
// qilmaydi. Avval HAMMA satr tekshiriladi, keyin qo'llanadi.
router.post('/opening-stock', authRequired, permRequired('kirim'), (req, res) => {
  const data = readData();
  let items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length === 0) return res.status(400).json({ error: 'Kamida bitta mahsulot kiriting' });
  const dupErr = duplicateError(data, items);
  if (dupErr) return res.status(400).json(dupErr);
  const location_id = resolveLocationId(data, req.body?.location_id);
  if (location_id === null) return res.status(400).json({ error: "Joy (do'kon/ombor) noto'g'ri tanlangan" });

  const prepared = [];
  for (const it of items) {
    const qty = parseNumber(it.quantity);
    if (!(qty > 0)) return res.status(400).json({ error: "Miqdorni to'g'ri kiriting" });
    const resolvedCost = resolveCost(data, { cost_currency: it.cost_currency, cost_usd: it.cost_usd, costPrice: parseNumber(it.unit_cost) });
    if (resolvedCost.error) return res.status(400).json({ error: resolvedCost.error });
    if (!(resolvedCost.costPrice > 0)) return res.status(400).json({ error: "Tan narxni to'g'ri kiriting" });
    if (it.product_id) {
      const p = data.products.find((pp) => pp.id == it.product_id && !pp.is_deleted);
      if (!p) return res.status(400).json({ error: 'Mahsulot topilmadi' });
      if (p.is_combo) return res.status(400).json({ error: 'Komboga kirim qilinmaydi, ichidagi mahsulotlarga kirim qiling' });
      prepared.push({ it, qty, resolvedCost, product: p });
    } else {
      if (!String(it.new_product_name || '').trim()) return res.status(400).json({ error: 'Mahsulotni tanlang yoki yangi nom kiriting' });
      const unitFields = validateUnitFields({
        unit: it.new_product_unit, dual_mode: !!it.new_product_dual_mode,
        whole_size: it.new_product_whole_size, whole_price: it.new_product_whole_price, whole_label: it.new_product_whole_label,
      });
      if (unitFields.error) return res.status(400).json({ error: `"${it.new_product_name}" uchun: ${unitFields.error}` });
      // (2026-12-19) Zavod shtrix-kodi bo'lsa — shu kod bilan yaratiladi.
      const bc = String(it.new_product_barcode || '').trim();
      if (bc) {
        if (barcodeTaken(data, bc)) return res.status(400).json({ error: `"${it.new_product_name}": ${bc} shtrix-kodi boshqa mahsulotda bor` });
        if (prepared.some((r) => r.barcode === bc)) return res.status(400).json({ error: `${bc} shtrix-kodi ikki qatorda yozilgan` });
      }
      prepared.push({ it, qty, resolvedCost, unitFields, barcode: bc });
    }
  }

  // (2026-12-14) Telefondan (Claude/ChatGPT) kelgan «do'konda bor yuk» —
  // hali ochiq ekanini o'zgarishdan OLDIN tekshiramiz.
  let pending = null;
  if (req.body?.pending_kirim_id != null && req.body.pending_kirim_id !== '') {
    pending = findPending(data, req.body.pending_kirim_id);
    if (!pending) return res.status(400).json({ error: 'Kutilayotgan kirim topilmadi' });
    if (pending.status !== 'pending') return res.status(400).json({ error: pending.status === 'done' ? `Kutilayotgan kirim #${pending.id} allaqachon kirim qilingan` : `Kutilayotgan kirim #${pending.id} bekor qilingan` });
  }

  const now = new Date().toISOString();
  const note = String(req.body?.note || '').trim();
  // Ta'minotchi ixtiyoriy: faqat kimdan olingani yoziladi, qarz ham, to'lov ham yo'q.
  const supplier_name = resolveSupplierName(data, req.body?.supplier_name) || '';
  const openingId = nextId(data, 'opening_docs');
  const productIds = [];
  items = items.map((it) => prepareNew(data, it));
  for (const [index, row] of prepared.entries()) {
    row.it = items[index];
    const twin = sameNewIndex(items, index);
    let product = row.product || (twin >= 0 ? data.products.find((p) => p.id === productIds[twin]) : null);
    if (row.product) enrichExisting(data, product, row.it);
    if (!product) {
      const id = nextId(data, 'products');
      product = {
        id,
        name: capFirst(row.it.new_product_name),
        brand: capFirst(row.it.new_product_brand),
        category: '',
        part_type: row.it.new_product_part_type || 'original',
        sold_count: 0,
        sales_count: 0,
        sale_price: parseNumber(row.it.new_product_sale_price),
        quantity: 0,
        stock: {},
        min_quantity: parseNumber(row.it.new_product_min_quantity ?? 2) || 2,
        car_models: capFirst(row.it.new_product_car_models),
        barcode: row.barcode || generateBarcode(id),
        oem_codes: cleanOemCodes(row.it.new_product_oem),
        unit: row.unitFields.unit,
        dual_mode: row.unitFields.dual_mode,
        whole_size: row.unitFields.whole_size,
        whole_price: row.unitFields.whole_price,
        whole_label: row.unitFields.whole_label,
        created_at: now,
        updated_at: now,
      };
      data.products.push(product);
    }
    addStock(product, location_id, row.qty, { cost: row.resolvedCost.costPrice, usd: row.resolvedCost.cost_usd, at: now });
    applyCostFields(product, row.resolvedCost);
    product.warranty_days = cleanWarranty(row.it.warranty_days, cleanWarranty(product.warranty_days, 1));
    product.updated_at = now;
    logStockMovement(data, {
      product_id: product.id,
      product_name: product.name,
      type: 'kirim',
      location_id,
      quantity_delta: row.qty,
      unit_cost: row.resolvedCost.costPrice,
      payment_type: 'boshlangich',
      supplier_name: supplier_name || undefined,
      source_type: 'opening_stock',
      source_id: openingId,
      performed_by: req.user?.full_name,
      note: row.it.note || note || "Boshlang'ich qoldiq (oldindan bor edi, to'lovsiz)",
    });
    productIds.push(product.id);
  }

  saveOpening(data, {
    id: openingId, supplier_name, location_id, note, by: req.user?.full_name, at: now,
    items: prepared.map((row, i) => ({ product_id: productIds[i], product_name: data.products.find((p) => p.id === productIds[i])?.name, quantity: row.qty, unit_cost: row.resolvedCost.costPrice })),
  });

  if (pending) {
    pending.status = 'done';
    pending.done_at = now;
    pending.done_by = req.user?.full_name || '';
  }

  writeData(data);
  res.json({ success: true, count: prepared.length, product_ids: productIds });
});

export default router;
