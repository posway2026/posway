import { anyPerm, SUPPLIERS } from '../lib/safety.js';
import { Router } from 'express';
import { readData, writeData, nextId, isMultiBranch, branchName } from '../db/store.js';
import { authRequired, roleRequired, permRequired, ensurePerm, ensureDateAllowed } from '../middleware/auth.js';
import { logStockMovement, removeStockAndLog } from '../lib/stockMovements.js';
import { resolveLocationId, addStock, kirimLocationId, cleanWarranty, roundQty, locationName, wrongDona } from '../lib/locations.js';
import { resolveCost } from '../lib/currency.js';
// (3/c-fix3) Yangi mahsulot shu yerning o'zida yaratilganda ham
// Mahsulotlar sahifasidagi bilan BIR XIL o'lchov birligi/ikki xil rejim
// tekshiruvidan foydalanish uchun — ikki joyda mantiq takrorlanmasin.
import { validateUnitFields, generateBarcode, barcodeTaken } from './products.js';

import { resolveSupplierName, setSupplierPhone, cleanSupplierName, existingSupplierNames, getSupplierProfiles } from '../lib/suppliers.js';
import { liveProduct } from '../lib/productMerge.js';
import { findPending } from '../lib/pendingKirim.js';
import { cleanOemCodes } from '../lib/oem.js';
import { duplicateError, enrichExisting, prepareNew, sameNewIndex } from '../lib/kirimGuard.js';
import { findAdvance, findTrip, linkKirim, useAdvance } from '../lib/goodsMoney.js';
import { costFromNewest, putLayers, setCost } from '../lib/costLayers.js';
import { recostEntry, swapEntry } from '../lib/recost.js';
import { returnable, createReturn, cancelReturn, arriveExchange, settleExchange, waitingExchanges } from '../lib/supplierReturns.js';
import { capFirst } from '../lib/textCase.js';
import { cancelKirim, cancelNotice, openings, saysOpening } from '../lib/kirimCancel.js';
import { notifyOwners } from '../lib/customerBot.js';

const router = Router();

// Ta'minotchilarga qarzim — do'kon ularga to'lashi kerak bo'lgan pul
// (mijozlar qarzidan farqli, bu yerda yo'nalish teskari).

function isDebtBearing(entry) {
  // Naqd/karta bilan olingan kirim darhol to'langan hisoblanadi (qarz
  // hosil qilmaydi). Nasiya, yoki eski (payment_type yozilmagan) yozuvlar
  // — hammasi qarz sifatida hisoblanadi.
  return entry.payment_type !== 'naqd' && entry.payment_type !== 'karta';
}

export function summarize(data) {
  const debts = data.supplier_debts || [];
  const payments = (data.supplier_debt_payments || []).filter((p) => !p.cancelled);
  const names = new Set(existingSupplierNames(data));

  return [...names].map((name) => {
    const supplierDebts = debts.filter((d) => d.supplier_name === name);
    const totalPurchased = supplierDebts.reduce((s, d) => s + Number(d.amount || 0), 0);
    const totalDebt = supplierDebts.filter(isDebtBearing).reduce((s, d) => s + Number(d.amount || 0), 0);
    const mine = payments.filter((p) => p.supplier_name === name);
    const totalPaid = mine.filter((p) => !p.return_id).reduce((s, p) => s + Number(p.amount || 0), 0);
    // Qaytarilgan mol hisobidan ayrilgani (naqd/karta qaytgani chegirilgan).
    const totalReturned = mine.filter((p) => p.return_id).reduce((s, p) => s + Number(p.amount || 0), 0);
    // Qaytarilgan mahsulotlarning o'z summasi (puli qaytgan bo'lsa ham).
    const goodsBack = mine.filter((p) => p.return_id && p.payment_method === 'qaytarish').reduce((s, p) => s + Number(p.amount || 0), 0);
    return {
      supplier_name: name,
      total_net: totalPurchased - goodsBack,
      total_goods_back: goodsBack,
      phone: (data.meta?.supplier_profiles?.[name]?.phone) || '',
      total_purchased: totalPurchased,
      // Olinganda darhol to'langani. Tekshiruv: total_purchased = total_cash + total_debt.
      total_cash: totalPurchased - totalDebt,
      total_debt: totalDebt,
      total_paid: totalPaid,
      total_returned: totalReturned,
      balance: totalDebt - totalPaid - totalReturned,
    };
  }).sort((a, b) => a.supplier_name.localeCompare(b.supplier_name));
}

router.get('/', authRequired, anyPerm(SUPPLIERS), (req, res) => {
  const data = readData();
  res.json(summarize(data));
});

// (14) Ta'minotchidan kelgan kirim yozuvlarini HUJJAT bo'yicha
// guruhlab qaytaradi — bir yetkazib berishda bir nechta mahsulot bo'lsa,
// ularning barchasi bitta "documents" elementida (sana, izoh, satrlar,
// jami summa) ko'rinadi. Hujjatga bog'lanmagan eski yozuvlar (agar
// migratsiyadan oldingi ma'lumot qolgan bo'lsa) alohida "hujjatsiz"
// qatorlar sifatida qo'shiladi, hech narsa yo'qolmasligi uchun.
function groupIntoDocuments(data, debts) {
  const docsById = {};
  const unitOf = new Map((data.products || []).map((p) => [Number(p.id), p.unit || 'dona']));
  for (const d of debts) {
    const docId = d.kirim_document_id || `legacy-${d.id}`;
    if (!docsById[docId]) {
      const doc = d.kirim_document_id
        ? (data.kirim_documents || []).find((k) => k.id === d.kirim_document_id)
        : null;
      docsById[docId] = {
        id: docId,
        is_legacy: !d.kirim_document_id,
        supplier_name: d.supplier_name,
        date: doc?.date || d.created_at,
        note: doc?.note || '',
        // (2026-12-10) false — etiketkasi hali chiqarilmagan (faqat yangi hujjatlarda).
        labels_printed: doc ? doc.labels_printed : undefined,
        writeoff: doc?.writeoff,
        created_at: doc?.created_at || d.created_at,
        items: [],
        total: 0,
      };
    }
    docsById[docId].items.push({ ...d, unit: unitOf.get(Number(d.product_id)) || 'dona' });
    docsById[docId].total += Number(d.amount || 0);
  }
  return Object.values(docsById).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

// (2026-12-10) Yangi ta'minotchi — ismi va telefoni bilan (ikkalasi majburiy).
// Shu nom yoki shu raqam bilan ta'minotchi bor bo'lsa — yangisi ochilmaydi.
router.post('/supplier', authRequired, permRequired('kirim'), (req, res) => {
  const data = readData();
  const name = capFirst(cleanSupplierName(req.body?.name));
  const phone = String(req.body?.phone || '').trim();
  if (!name) return res.status(400).json({ error: "Ta'minotchi ismini kiriting" });
  if (String(phone).replace(/\D/g, '').length < 9) return res.status(400).json({ error: "Telefon raqamni to'liq kiriting (kamida 9 ta raqam)" });
  const byPhone = resolveSupplierName(data, '', phone);
  if (byPhone) return res.status(400).json({ error: `Bu raqam «${byPhone}» ta'minotchida bor`, supplier_name: byPhone });
  const existing = resolveSupplierName(data, name);
  if (existingSupplierNames(data).includes(existing)) return res.status(400).json({ error: `«${existing}» nomli ta'minotchi allaqachon bor`, supplier_name: existing });
  const r = setSupplierPhone(data, name, phone);
  if (r.error) return res.status(400).json({ error: r.error });
  getSupplierProfiles(data)[name].created_at = new Date().toISOString();
  writeData(data);
  res.json({ success: true, supplier_name: name });
});

// (2026-12-10) Kirim hujjatining etiketkalari chiqarildi — "🏷 chiqmagan" belgisi yo'qoladi.
router.post('/kirim-document/:id/labels-printed', authRequired, (req, res) => {
  const data = readData();
  const doc = (data.kirim_documents || []).find((d) => d.id === Number(req.params.id));
  if (!doc) return res.status(404).json({ error: 'Hujjat topilmadi' });
  doc.labels_printed = true;
  doc.labels_printed_at = new Date().toISOString();
  writeData(data);
  res.json({ success: true });
});

// (2026-12-08) Ta'minotchi telefoni.
router.put('/:supplier_name/profile', authRequired, permRequired('kirim'), (req, res) => {
  const data = readData();
  const name = resolveSupplierName(data, decodeURIComponent(req.params.supplier_name));
  if (!name) return res.status(400).json({ error: "Ta'minotchi topilmadi" });
  const r = setSupplierPhone(data, name, req.body?.phone);
  if (r.error) return res.status(400).json({ error: r.error });
  writeData(data);
  res.json({ success: true, supplier_name: name });
});

router.get('/:supplier_name/entries', authRequired, anyPerm(SUPPLIERS), (req, res) => {
  const data = readData();
  const name = decodeURIComponent(req.params.supplier_name);
  const debts = (data.supplier_debts || [])
    .filter((d) => d.supplier_name === name)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const payments = (data.supplier_debt_payments || [])
    .filter((p) => p.supplier_name === name)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  res.json({ supplier_name: name, debts, payments, documents: groupIntoDocuments(data, debts),
    cancelled: (data.cancelled_kirims || []).filter((c) => c.supplier_name === name).sort((a, b) => b.id - a.id),
    openings: openings(data).filter((o) => o.supplier_name === name),
    returns: (data.supplier_returns || []).filter((r) => r.supplier_name === name).sort((a, b) => b.id - a.id) });
});

// (2026-12-22) Ta'minotchiga mol qaytarish (lib/supplierReturns.js).
router.get('/:supplier_name/returnable', authRequired, permRequired('kirim'), (req, res) => {
  res.json(returnable(readData(), decodeURIComponent(req.params.supplier_name)));
});
router.post('/:supplier_name/return', authRequired, permRequired('kirim'), (req, res) => {
  const data = readData();
  const name = resolveSupplierName(data, decodeURIComponent(req.params.supplier_name));
  if (!name || !existingSupplierNames(data).includes(name)) return res.status(404).json({ error: "Ta'minotchi topilmadi" });
  const r = createReturn(data, { supplier_name: name, items: req.body?.items, refund: req.body?.refund, exchange: !!req.body?.exchange, note: req.body?.note, by: req.user?.full_name });
  if (r.error) return res.status(400).json(r);
  writeData(data);
  res.json(r.record);
});
// (2026-12-24) Almashtirishga ketgan, hali kelmagan mahsulotlar.
router.get('/exchanges', authRequired, anyPerm(SUPPLIERS), (req, res) => res.json(waitingExchanges(readData())));
router.post('/returns/:id/settle', authRequired, permRequired('kirim'), (req, res) => {
  const data = readData();
  const r = settleExchange(data, req.params.id, req.body?.how, req.user?.full_name);
  if (r.error) return res.status(400).json(r);
  writeData(data);
  res.json(r.record);
});
// Oldindan bor (to'lovsiz) kiritilgan mahsulotlar ro'yxati.
router.get('/openings', authRequired, permRequired('kirim'), (req, res) => res.json(openings(readData())));
// Bitta «oldindan bor» kirim batafsil. «t123» — eski yozuv, tarixdagi 123-qator orqali.
router.get('/openings/:id', authRequired, anyPerm([...SUPPLIERS, 'kirim', 'mahsulot_tahrir']), (req, res) => {
  const id = String(req.params.id);
  const d = openings(readData()).find((o) => (id[0] === 't' ? (o.moves || []).includes(Number(id.slice(1))) : String(o.id) === id));
  if (!d) return res.status(404).json({ error: 'Kirim topilmadi' });
  res.json(d);
});
router.post('/returns/:id/cancel', authRequired, permRequired('kirim_bekor'), (req, res) => {
  const data = readData();
  const r = cancelReturn(data, req.params.id, req.user?.full_name);
  if (r.error) return res.status(400).json(r);
  writeData(data);
  res.json(r.record);
});

// (14) Bitta kirim hujjatini (barcha satrlari bilan) chek/invoys
// ko'rinishida ko'rsatish/chop etish uchun.
router.get('/kirim-document/:id', authRequired, anyPerm([...SUPPLIERS, 'kassa_harakat']), (req, res) => {
  const data = readData();
  const idParam = req.params.id;
  const isLegacy = idParam.startsWith('legacy-');
  const debts = data.supplier_debts || [];
  let items;
  let doc;
  if (isLegacy) {
    const legacyId = Number(idParam.replace('legacy-', ''));
    items = debts.filter((d) => d.id === legacyId && !d.kirim_document_id);
    if (items.length === 0) return res.status(404).json({ error: 'Hujjat topilmadi' });
    doc = { id: idParam, supplier_name: items[0].supplier_name, date: items[0].created_at, note: '', location_id: items[0].location_id ?? null, created_at: items[0].created_at };
  } else {
    const docId = Number(idParam);
    doc = (data.kirim_documents || []).find((d) => d.id === docId);
    if (!doc) return res.status(404).json({ error: 'Hujjat topilmadi' });
    items = debts.filter((d) => d.kirim_document_id === docId);
  }
  const total = items.reduce((s, d) => s + Number(d.amount || 0), 0);
  const unitOf = new Map((data.products || []).map((p) => [Number(p.id), p.unit || 'dona']));
  res.json({ ...doc, location_name: doc.location_id != null ? locationName(data, doc.location_id) : '', items: items.map((d) => ({ ...d, unit: unitOf.get(Number(d.product_id)) || 'dona' })), total });
});

// (14/31) Ta'minotchi sahifasidan to'g'ridan-to'g'ri kirim qo'shish —
// mavjud mahsulotni tanlash yoki yangi mahsulot nomini kiritish mumkin.
// Bu kirim avtomatik ravishda umumiy Mahsulotlar ro'yxatiga qo'shiladi
// (yoki mavjud mahsulot miqdorini oshiradi), va to'lov turidan qat'iy
// nazar (naqd, karta yoki nasiya) shu ta'minotchi tarixida saqlanadi.
//
// (14) Bir yetkazib berishda bir nechdan ortiq mahsulot bo'lishi mumkin
// (masalan bitta kunda Mavlon akadan 8 xil mahsulot kelishi) — shuning
// uchun so'rov ikki shaklda qabul qilinadi: eski, yagona-mahsulot shakli
// (orqaga moslik uchun, o'zgarishsiz ishlayveradi) VA yangi
// `{ date, note, items: [...] }` shakli, bunda BARCHA satrlar bitta
// "kirim hujjati" (kirim_documents) ostida guruhlanadi — har biri alohida
// ta'minotchiga qarz (supplier_debts) yozuvi va kassa harakati sifatida
// saqlanishda davom etadi (hisob-kitob mantig'i o'zgarmaydi), faqat endi
// bittasi "bitta hujjat" ekanini bilib turadi.
// Mahsulot/kassa holatiga TEGMASDAN — faqat kirim satri to'g'ri
// kiritilganini tekshiradi. Barcha satrlar shu tekshiruvdan o'tgandan
// KEYINGINA haqiqiy o'zgarish (processKirimItem) boshlanadi — aks holda
// masalan 3 ta satrdan 2-chisi xato bo'lsa, 1-chisi allaqachon qo'llanib
// bo'lgan (lekin saqlanmagan) holatda qolib, keyingi so'rovlarda
// hisobni chalkashtirib yuborishi mumkin edi.
// Bitta mahsulot ikki xil to'langan bo'lsa (naqd + nasiya), yozuvi ham ikkita: o'shalar yoki null.
function splitKirim(data, entry) {
  if (!entry.product_id || !entry.kirim_document_id) return null;
  const rows = (data.supplier_debts || []).filter((d) => d.kirim_document_id === entry.kirim_document_id && Number(d.product_id) === Number(entry.product_id) && Math.abs(Number(d.unit_cost) - Number(entry.unit_cost)) < 0.005);
  return rows.length > 1 && rows.some((d) => Math.abs(Number(d.quantity) - Math.round(Number(d.quantity))) > 1e-6) ? rows : null;
}

function validateKirimItem(item, data) {
  const { product_id, new_product_name, quantity, unit_cost } = item;
  const qty = Number(quantity) || 0;
  const cost = Number(unit_cost) || 0;
  if (qty <= 0) return "Miqdorni to'g'ri kiriting";
  if (wrongDona(product_id ? data.products.find((p) => p.id == product_id)?.unit : item.new_product_unit, qty)) return "Dona butun son bo'lishi kerak";
  if (cost <= 0) return "Tan narxni to'g'ri kiriting";
  // (2026-09-23) To'lov turi endi har bir qatorda emas, BUTUN hujjat
  // darajasida (pastdagi validatePaymentSplit orqali) tekshiriladi.
  if (!product_id && !new_product_name) return "Mahsulotni tanlang yoki yangi nom kiriting";
  // (3/c-fix3) Yangi mahsulot ikki xil rejimda yaratilayotgan bo'lsa, shu
  // yerda OLDINDAN tekshiramiz (Mahsulotlar sahifasidagi kabi) — bu barcha
  // satrlar tekshirilib bo'lgunga qadar hech narsa o'zgartirilmasligi
  // kerak degan yuqoridagi qoidaga rioya qilish uchun muhim: agar bu
  // tekshiruv processKirimItem ICHIDA (mahsulot allaqachon yaratilgandan
  // keyin) bo'lganida, undan oldingi satrlar allaqachon qo'llanib
  // bo'lgan holda xato qaytarilishi mumkin edi.
  if (!product_id && new_product_name && item.new_product_dual_mode) {
    const unitFields = validateUnitFields({
      unit: item.new_product_unit,
      dual_mode: true,
      whole_size: item.new_product_whole_size,
      whole_price: item.new_product_whole_price,
      whole_label: item.new_product_whole_label,
    });
    if (unitFields.error) return `"${new_product_name}" uchun: ${unitFields.error}`;
  }
  // (2026-12-19) Yangi mahsulotning zavod shtrix-kodi boshqasida bo'lmasin.
  const bc = String(item.new_product_barcode || '').trim();
  if (!product_id && bc && data && barcodeTaken(data, bc)) return `"${new_product_name}": ${bc} shtrix-kodi boshqa mahsulotda bor`;
  return null;
}

// (2026-09-23) Hujjat darajasidagi to'lov taqsimoti — endi foydalanuvchi
// har bir mahsulot-qatorida emas, BUTUN hujjat oxirida BIR MARTA
// naqd/karta/nasiya (yoki ularning aralashmasi, summalar bo'yicha)
// tanlaydi. naqd+karta+nasiya yig'indisi hujjat umumiy summasiga (kichik
// yaxlitlash xatosidan tashqari) teng bo'lishi kerak.
function validatePaymentSplit(payment, total) {
  if (!payment || typeof payment !== 'object') return "To'lov turini tanlang";
  const naqd = Number(payment.naqd) || 0;
  const karta = Number(payment.karta) || 0;
  const nasiya = Number(payment.nasiya) || 0;
  if (naqd < 0 || karta < 0 || nasiya < 0) return "To'lov summalari manfiy bo'lishi mumkin emas";
  const sum = naqd + karta + nasiya;
  if (sum <= 0) return "To'lov summasini kiriting";
  if (Math.abs(sum - total) > 1) {
    return `To'lov summalari (${Math.round(sum)}) hujjat jamisiga (${Math.round(total)}) teng emas`;
  }
  return null;
}

function processKirimItem(data, { supplier_name, item, now, performed_by, document_id, location_id }) {
  const {
    product_id, new_product_name, new_product_brand, new_product_part_type, new_product_car_models,
    new_product_sale_price, new_product_min_quantity,
    // (3/c-fix3) Mahsulotlar sahifasidagi "Yangi mahsulot" formasi bilan
    // bir xil o'lchov birligi / ikki xil rejim maydonlari — endi shu
    // yerning o'zida ham to'liq kiritiladi.
    new_product_unit, new_product_dual_mode, new_product_whole_label, new_product_whole_size, new_product_whole_price,
    quantity, unit_cost, payment_type, note,
  } = item;
  const qty = Number(quantity) || 0;
  const cost = Number(unit_cost) || 0;

  const debtId = nextId(data, 'supplier_debts');
  const usd = item.cost_currency === 'USD' ? Number(item.cost_usd) || null : null;
  let product;
  let stockBefore = null; // yangi mol
  if (product_id) {
    product = data.products.find((p) => p.id == product_id);
    if (!product) return { error: 'Mahsulot topilmadi' };
    stockBefore = roundQty(product.quantity);
    enrichExisting(data, product, item);
    // Yangi partiya: eskisi o'z tannarxida qoladi va birinchi sotiladi.
    addStock(product, location_id, qty, { cost, usd, ref: debtId, at: now });
    // Kafolat — kirimda belgilansa, mahsulot uchun eslab qolinadi.
    product.warranty_days = cleanWarranty(item.warranty_days, cleanWarranty(product.warranty_days, 1));
    product.costPrice = cost;
    product.purchase_price = cost;
    // Dollar: mahsulot tannarxi dollarda yuritiladi (kurs o'zgarsa qayta hisoblanadi).
    product.cost_currency = item.cost_currency === 'USD' ? 'USD' : 'UZS';
    product.cost_usd = item.cost_currency === 'USD' ? Number(item.cost_usd) || null : null;
    product.updated_at = now;
  } else {
    // (31) Yangi mahsulot shu yerning o'zida TO'LIQ ma'lumot bilan
    // yaratiladi (Mahsulotlar sahifasidagi "Yangi mahsulot" formasi bilan
    // bir xil maydonlar) — shunda keyinchalik alohida tahrirlashga hojat
    // qolmaydi va sotish narxi 0 bo'lib qolib, sotib bo'lmay qolish xatosi
    // oldini oladi.
    const id = nextId(data, 'products');
    // (3/c-fix3) validateKirimItem'da allaqachon tekshirilgan, shuning
    // uchun bu yerda xato qaytmasligi kerak — baribir ehtiyot chorasi
    // sifatida xato bo'lsa ham "dona" bo'yicha oddiy rejimga tushib
    // qoladi (mahsulot yaratilishning o'zi to'xtab qolmasligi uchun).
    const unitFields = validateUnitFields({
      unit: new_product_unit,
      dual_mode: !!new_product_dual_mode,
      whole_size: new_product_whole_size,
      whole_price: new_product_whole_price,
      whole_label: new_product_whole_label,
    });
    product = {
      id,
      name: capFirst(new_product_name),
      brand: capFirst(new_product_brand),
      category: '',
      part_type: new_product_part_type || 'original',
      costPrice: cost,
      purchase_price: cost,
      cost_currency: item.cost_currency === 'USD' ? 'USD' : 'UZS',
      cost_usd: item.cost_currency === 'USD' ? Number(item.cost_usd) || null : null,
      sold_count: 0,
      sales_count: 0,
      sale_price: Number(new_product_sale_price) || 0,
      quantity: qty,
      stock: { [String(location_id)]: qty },
      min_quantity: Number(new_product_min_quantity ?? 2) || 2,
      warranty_days: cleanWarranty(item.warranty_days, 1),
      car_models: capFirst(new_product_car_models),
      // (2026-12-10) Ta'minotchidan kelgan yangi mahsulotga ham darhol
      // shtrix-kod — kirimdan keyin etiketka shu zahoti chiqarilishi uchun.
      barcode: String(item.new_product_barcode || '').trim() || generateBarcode(id),
      oem_codes: cleanOemCodes(item.new_product_oem),
      unit: unitFields.error ? 'dona' : unitFields.unit,
      dual_mode: unitFields.error ? false : unitFields.dual_mode,
      whole_label: unitFields.error ? '' : unitFields.whole_label,
      whole_size: unitFields.error ? 0 : unitFields.whole_size,
      whole_price: unitFields.error ? 0 : unitFields.whole_price,
      created_at: now,
      updated_at: now,
    };
    putLayers(product, [{ q: qty, c: cost, at: now, ref: debtId, ...(usd ? { usd } : {}) }]);
    data.products.push(product);
  }

  const totalAmount = item.line_amount ?? qty * cost;
  if (!Array.isArray(data.supplier_debts)) data.supplier_debts = [];
  const entry = {
    id: debtId,
    supplier_name,
    amount: totalAmount,
    product_id: product.id,
    product_name: product.name,
    quantity: qty,
    unit_cost: cost,
    unit_cost_usd: item.cost_currency === 'USD' ? Number(item.cost_usd) || null : null,
    usd_rate: item.cost_currency === 'USD' ? Number(item.usd_rate) || null : null,
    payment_type,
    note: note || '',
    cash_movement_id: null,
    kirim_document_id: document_id || null,
    // «7 + 10 = 17»: kirimdan oldin do'konda nechta bor edi (null — yangi mol).
    stock_before: stockBefore,
    // Joylar: kirim qaysi joyga (do'kon/ombor) tushgani — bekor qilish yoki
    // tahrirlashda qoldiq aynan shu joydan to'g'irlanadi.
    location_id,
    created_at: now,
  };

  if (payment_type !== 'nasiya') {
    if (!Array.isArray(data.cash_movements)) data.cash_movements = [];
    const cmId = nextId(data, 'cash_movements');
    data.cash_movements.push({
      id: cmId,
      amount: totalAmount,
      category: 'Mahsulot kirim (yuk)',
      description: `${product.name} — ${qty} dona (${supplier_name})`,
      recorded_by: performed_by || "Noma'lum",
      date_time: now,
      created_at: now,
      updated_at: now,
      payment_method: payment_type,
      is_inventory: true,
      supplier_debt_id: debtId,
    });
    entry.cash_movement_id = cmId;
  }

  data.supplier_debts.push(entry);
  logStockMovement(data, {
    product_id: product.id,
    product_name: product.name,
    type: 'kirim',
    location_id,
    quantity_delta: qty,
    unit_cost: cost,
    payment_type,
    supplier_name,
    source_type: 'supplier_debt',
    source_id: debtId,
    performed_by,
    note: note || '',
  });

  return { id: debtId, product };
}

router.post('/:supplier_name/kirim', authRequired, permRequired('kirim'), (req, res) => {
  if (!ensureDateAllowed(req, res, req.body?.date)) return;
  const data = readData();
  const supplier_name = resolveSupplierName(data, decodeURIComponent(req.params.supplier_name));
  if (!supplier_name) return res.status(400).json({ error: "Ta'minotchi nomini kiriting" });
  const now = new Date().toISOString();
  const performed_by = req.user?.full_name;

  // Joylar: butun hujjat bitta joyga (do'kon yoki ombor) tushadi.
  const location_id = resolveLocationId(data, req.body.location_id);
  if (location_id === null) return res.status(400).json({ error: "Kirim joyi (do'kon/ombor) noto'g'ri tanlangan" });

  const isMultiItem = Array.isArray(req.body.items);
  let items = isMultiItem ? req.body.items : [req.body];
  if (items.length === 0) return res.status(400).json({ error: "Kamida bitta mahsulot kiriting" });

  // Dollar: dollarda kiritilgan satrlarning so'mdagi tannarxi JORIY kursdan
  // hisoblanadi (to'lov summasi ham shunga tekshiriladi).
  for (const item of items) {
    if (item.cost_currency !== 'USD') continue;
    const resolved = resolveCost(data, { cost_currency: 'USD', cost_usd: item.cost_usd });
    if (resolved.error) return res.status(400).json({ error: resolved.error });
    item.unit_cost = resolved.costPrice;
    item.cost_usd = resolved.cost_usd;
    item.usd_rate = resolved.usd_rate;
  }

  // Avval BARCHA satrlarni tekshiramiz (hech narsani o'zgartirmasdan) —
  // shundagina birinchi satr xatoga uchraganda ham hech qanday yarim-
  // qo'llangan o'zgarish qolib ketmaydi.
  const seenBarcodes = new Set();
  for (const item of items) {
    const bcx = !item.product_id ? String(item.new_product_barcode || '').trim() : '';
    if (bcx) {
      if (seenBarcodes.has(bcx)) return res.status(400).json({ error: `${bcx} shtrix-kodi ikki qatorda yozilgan` });
      seenBarcodes.add(bcx);
    }
    const err = validateKirimItem(item, data);
    if (err) return res.status(400).json({ error: err });
    if (item.product_id && data.products.find((p) => p.id == item.product_id)?.is_combo) return res.status(400).json({ error: 'Komboga kirim qilinmaydi, ichidagi mahsulotlarga kirim qiling' });
    if (item.product_id && !data.products.find((p) => p.id == item.product_id)) {
      return res.status(400).json({ error: 'Mahsulot topilmadi' });
    }
  }

  // (2026-09-23) To'lov turi endi har bir mahsulot-qatoriga emas, BUTUN
  // hujjatga BIR MARTA (naqd/karta/nasiya yoki ularning aralashmasi
  // sifatida summalar bo'yicha) tanlanadi. Ichki hisob-kitob (har bir
  // supplier_debts yozuvi, kassa harakati, qarz) baribir ESKICHA — ITEM
  // darajasida — yuritiladi (hisobotlar/tahrirlash/o'chirish o'zgarmasin
  // uchun), shuning uchun har bir mahsulot-qatori hujjat umumiy to'lov
  // taqsimotiga qarab kerak bo'lsa 2 ga bo'linib, mos payment_type bilan
  // alohida yozuv sifatida saqlanadi (masalan 12 mln.dan 8 mln. naqd bo'lib,
  // chegaraga to'g'ri kelib qolgan bitta mahsulot naqd+nasiya ga bo'linadi).
  // (2026-12-14) Claude/ChatGPT'dan kelgan kutilayotgan kirim tekshirilib
  // saqlanmoqda — u hali ochiq ekanini O'ZGARISHDAN OLDIN tekshiramiz
  // (ikki marta kirim qilinib qolmasin).
  const dupErr = duplicateError(data, items);
  if (dupErr) return res.status(400).json(dupErr);

  let pending = null;
  if (req.body.pending_kirim_id != null && req.body.pending_kirim_id !== '') {
    pending = findPending(data, req.body.pending_kirim_id);
    if (!pending) return res.status(400).json({ error: 'Kutilayotgan kirim topilmadi' });
    if (pending.status !== 'pending') {
      return res.status(400).json({ error: pending.status === 'done' ? `Kutilayotgan kirim #${pending.id} allaqachon kirim qilingan` : `Kutilayotgan kirim #${pending.id} bekor qilingan` });
    }
  }

  const total = items.reduce((s, it) => s + (Number(it.quantity) || 0) * (Number(it.unit_cost) || 0), 0);
  const payment = req.body.payment || {};
  // (2026-12-24) Izohda «oldindan bor» deyilgan, lekin to'lov yozilyapti — so'raymiz.
  if (!req.body.paid_ok && saysOpening(req.body.note)) return res.status(400).json({ error: "Izohda «oldindan bor» deyilgan, lekin to'lov tanlangan. Oldindan bor mahsulotga to'lov yozilmaydi", opening_conflict: true });
  const paymentErr = validatePaymentSplit(payment, total);
  if (paymentErr) return res.status(400).json({ error: paymentErr });
  items = items.map((it) => prepareNew(data, it));

  const buckets = [
    { type: 'naqd', remaining: Number(payment.naqd) || 0 },
    { type: 'karta', remaining: Number(payment.karta) || 0 },
    { type: 'nasiya', remaining: Number(payment.nasiya) || 0 },
  ].filter((b) => b.remaining > 0);
  // Yaxlitlash farqini (masalan 1 so'm) oxirgi "chelak"ka qo'shib yuboramiz
  // — shunda taqsimlash paytida hech narsa taqsimlanmay qolib ketmaydi.
  const bucketsSum = buckets.reduce((s, b) => s + b.remaining, 0);
  if (buckets.length > 0) buckets[buckets.length - 1].remaining += total - bucketsSum;

  let bucketIdx = 0;
  function takeFromBuckets(amount) {
    const pieces = [];
    let remaining = amount;
    while (remaining > 0.005 && bucketIdx < buckets.length) {
      const b = buckets[bucketIdx];
      const take = Math.min(remaining, b.remaining);
      if (take > 0) {
        pieces.push({ type: b.type, amount: take });
        b.remaining -= take;
        remaining -= take;
      }
      if (b.remaining <= 0.005) bucketIdx += 1;
    }
    // Ehtiyot chorasi — yaxlitlash sabab bir tiyin taqsimlanmay qolsa, oxirgi
    // ishlatilgan turga qo'shib yuboramiz (hech qachon yo'qolib ketmasin).
    if (remaining > 0.005) {
      const fallbackType = pieces.length > 0 ? pieces[pieces.length - 1].type : (buckets[buckets.length - 1]?.type || 'nasiya');
      pieces.push({ type: fallbackType, amount: remaining });
    }
    return pieces;
  }

  // (14) Har doim BITTA kirim hujjati yaratiladi (bitta mahsulot bo'lsa
  // ham) — shunda barcha kirimlar bir xil tarzda guruhlanadi va chek
  // qilib chiqarish mumkin bo'ladi.
  if (!Array.isArray(data.kirim_documents)) data.kirim_documents = [];
  const documentId = nextId(data, 'kirim_documents');

  const results = [];
  // (2026-12-10) Har bir satr qaysi mahsulotga tushgani (yangi yaratilganlar
  // ham) — sahifa razborka qismlarini shu mahsulotga yozishi uchun.
  const productIds = [];
  for (const [index, item] of items.entries()) {
    const qty = Number(item.quantity) || 0;
    const cost = Number(item.unit_cost) || 0;
    const itemTotal = qty * cost;
    const pieces = takeFromBuckets(itemTotal);

    const twin = sameNewIndex(items, index);
    let resolvedProductId = item.product_id || (twin >= 0 ? productIds[twin] : null);
    // (2026-12-22) Aralash to'lovda mol to'lovlarga bo'linadi: bo'laklar yig'indisi
    // aynan kelgan son bo'lishi uchun oxirgi bo'lak — qolgani. Summa bo'lakning o'zidan.
    let qtyLeft = qty;
    for (const [n, piece] of pieces.entries()) {
      const pieceQty = n === pieces.length - 1 ? roundQty(qtyLeft) : roundQty(qty * (piece.amount / itemTotal));
      qtyLeft -= pieceQty;
      const pieceItem = { ...item, line_amount: piece.amount, product_id: resolvedProductId, quantity: pieceQty, payment_type: piece.type };
      const result = processKirimItem(data, { supplier_name, item: pieceItem, now, performed_by, document_id: documentId, location_id });
      if (result.error) return res.status(400).json({ error: result.error });
      results.push(result);
      if (!item.product_id && !resolvedProductId) resolvedProductId = result.product.id;
    }
    productIds.push(resolvedProductId != null ? Number(resolvedProductId) : null);
  }

  data.kirim_documents.push({
    id: documentId,
    supplier_name,
    date: req.body.date ? new Date(req.body.date).toISOString() : now,
    note: req.body.note || '',
    location_id,
    // (2026-09-23) Hujjat darajasidagi to'lov taqsimoti — chek/hujjat
    // ko'rinishida "Jami qanday to'landi" qatorini ko'rsatish uchun.
    payment: {
      naqd: Number(payment.naqd) || 0,
      karta: Number(payment.karta) || 0,
      nasiya: Number(payment.nasiya) || 0,
    },
    created_by: performed_by,
    labels_printed: false,
    pending_kirim_id: pending ? pending.id : undefined,
    created_at: now,
  });

  if (pending) {
    pending.status = 'done';
    pending.done_at = now;
    pending.done_by = performed_by || '';
    pending.document_id = documentId;
    pending.final_supplier_name = supplier_name;
  }

  // (2026-12-23) Oldindan to'lov / yukka olingan pulga ulash — faqat belgi,
  // kirim hisobiga tegmaydi. Ulanmasa, kirim baribir saqlanadi va sababi aytiladi.
  const linkNotes = [];
  if (req.body.advance_id) {
    const a = findAdvance(data, req.body.advance_id);
    const r = a ? useAdvance(data, a, documentId, req.user) : { error: 'topilmadi' };
    if (r.error) linkNotes.push(`Oldindan to'lovga ulanmadi: ${r.error}`);
  }
  if (req.body.trip_id) {
    const t = findTrip(data, req.body.trip_id);
    const r = t ? linkKirim(data, t, documentId, true, req.user) : { error: 'topilmadi' };
    if (r.error) linkNotes.push(`Safarga yozilmadi: ${r.error}`);
  }

  if (req.body.exchange_return_id) {
    const r = arriveExchange(data, req.body.exchange_return_id, documentId, supplier_name, req.user?.full_name);
    if (r.error) linkNotes.push(`Almashtirishga ulanmadi: ${r.error}`);
  }

  writeData(data);
  res.json({ success: true, ...(linkNotes.length ? { link_note: `Kirim saqlandi. ${linkNotes.join('. ')}` } : {}), document_id: documentId, ids: results.map((r) => r.id), product_ids: productIds });
});

// (31) Kirim yozuvini tahrirlash — miqdor yoki narx o'zgarsa, bog'liq
// mahsulot qoldig'i farqga qarab to'g'irlanadi; to'lov turi/summasi
// o'zgarsa, bog'liq kassa harakati ham mos ravishda yangilanadi yoki
// yaratiladi/o'chiriladi.
router.put('/debt/:id', authRequired, permRequired('kirim_bekor'), (req, res) => {
  const data = readData();
  const id = Number(req.params.id);
  const entry = (data.supplier_debts || []).find((d) => Number(d.id) === id);
  if (!entry) return res.status(404).json({ error: 'Yozuv topilmadi' });

  const { quantity, unit_cost, payment_type, note } = req.body;

  // (2027-01-02) Hammasi OLDIN tekshiriladi: xato bo'lsa hech narsa o'zgarmaydi.
  if (payment_type !== undefined && !['naqd', 'karta', 'nasiya'].includes(payment_type)) return res.status(400).json({ error: "To'lov turi noto'g'ri" });
  if (entry.product_id) {
    const p = liveProduct(data, entry.product_id);
    const q = quantity !== undefined ? Number(quantity) : Number(entry.quantity);
    const c = unit_cost !== undefined ? Number(unit_cost) : Number(entry.unit_cost);
    const sameQty = Math.abs(q - Number(entry.quantity)) < 1e-6;
    const changed = !sameQty || Math.abs(c - Number(entry.unit_cost)) >= 0.005 || (payment_type !== undefined && payment_type !== entry.payment_type);
    if (changed && splitKirim(data, entry)) return res.status(400).json({ error: "Bu kirim ikki xil to'langan (aralash). Sonini, narxini yoki to'lovini o'zgartirish uchun kirimni bekor qilib, qaytadan kiriting." });
    if (!sameQty && (!(q > 0) || wrongDona(p?.unit, q))) return res.status(400).json({ error: wrongDona(p?.unit, q) ? "Dona butun son bo'lishi kerak" : "Sonini to'g'ri kiriting. Kirim kerak bo'lmasa, uni bekor qiling." });
    if (!(c > 0)) return res.status(400).json({ error: "Tan narxni to'g'ri kiriting" });
    const have = p ? Object.values(p.stock || {}).reduce((s, x) => s + Math.max(0, Number(x) || 0), 0) : Infinity;
    const less = Number(entry.quantity) - q;
    if (less > have + 1e-6) return res.status(400).json({ error: `Bu mahsulotdan ${roundQty(have)} ${p.unit || 'dona'} qolgan, qolgani sotilgan. Kirimni ${roundQty(Number(entry.quantity) - have)} dan kam qilib bo'lmaydi.` });
  }

  // Mahsulotga bog'liq yozuv bo'lsa — miqdor/narx farqini qoldiqqa qo'llaymiz.
  if (entry.product_id) {
    const product = liveProduct(data, entry.product_id); // qo'shilgan bo'lsa — asosiysi
    const newQty = quantity !== undefined ? Number(quantity) || 0 : entry.quantity;
    const newCost = unit_cost !== undefined ? Number(unit_cost) || 0 : entry.unit_cost;
    if (product) {
      const oldQty = Number(entry.quantity) || 0;
      // Faqat SHU kirim partiyasi tuzatiladi, boshqalari o'z tannarxida qoladi.
      // Partiya hisobidan oldingi kirim (ref yo'q) — tannarxi mos kelganidan.
      const old = Number(entry.unit_cost) || 0;
      const own = (product.cost_layers || []).filter((l) => Number(l.ref) === Number(entry.id));
      const same = [...(product.cost_layers || [])].reverse().find((l) => l.ref == null && Math.abs(l.c - old) < 1);
      const layers = own.length ? own : same ? [same] : [];
      if (Math.abs(newCost - old) >= 0.005) {
        for (const l of layers) setCost(l, newCost);
        recostEntry(data, entry.id, newCost); // shu kirimdan sotilganlari ham
        costFromNewest(product);
      }
      product.updated_at = new Date().toISOString();
      const delta = roundQty(newQty - oldQty);
      const entryLocationId = kirimLocationId(data, entry);
      const logFields = {
        product_name: product.name,
        type: 'tuzatish',
        unit_cost: newCost,
        supplier_name: entry.supplier_name,
        source_type: 'supplier_debt',
        source_id: entry.id,
        performed_by: req.user?.full_name,
        note: 'Kirim yozuvi tahrirlandi',
      };
      if (delta > 0) {
        addStock(product, entryLocationId, delta, { cost: newCost, ref: entry.id, at: layers[0]?.at || entry.created_at });
        logStockMovement(data, { ...logFields, product_id: product.id, location_id: entryLocationId, quantity_delta: delta });
      } else if (delta < 0) {
        const out = removeStockAndLog(data, product, entryLocationId, -delta, logFields, { ref: entry.id, cost: newCost, newest: true });
        if (out.pieces) swapEntry(data, product, entry.id, out.pieces);
      }
      costFromNewest(product);
    }
    entry.quantity = newQty;
    entry.unit_cost = newCost;
    entry.amount = Math.round(newQty * newCost);
  }

  const newPaymentType = payment_type || entry.payment_type;
  const cashMovements = Array.isArray(data.cash_movements) ? data.cash_movements : [];
  const linkedCash = entry.cash_movement_id ? cashMovements.find((m) => m.id === entry.cash_movement_id) : null;

  if (newPaymentType === 'nasiya') {
    // Endi nasiyaga o'tdi — bog'liq kassa harakati bo'lsa, o'chiramiz.
    if (linkedCash) {
      data.cash_movements = cashMovements.filter((m) => m.id !== linkedCash.id);
      entry.cash_movement_id = null;
    }
  } else if (linkedCash) {
    // Naqd/karta bo'lib qoldi — mavjud kassa harakatini yangilaymiz.
    linkedCash.amount = entry.amount;
    linkedCash.payment_method = newPaymentType;
    linkedCash.description = `${entry.product_name} — ${entry.quantity} dona (${entry.supplier_name})`;
    linkedCash.updated_at = new Date().toISOString();
  } else {
    // Avval nasiya edi, endi naqd/karta bo'ldi — yangi kassa harakati yaratamiz.
    if (!Array.isArray(data.cash_movements)) data.cash_movements = [];
    const cmId = nextId(data, 'cash_movements');
    data.cash_movements.push({
      id: cmId,
      amount: entry.amount,
      category: 'Mahsulot kirim (yuk)',
      description: `${entry.product_name} — ${entry.quantity} dona (${entry.supplier_name})`,
      recorded_by: req.user?.full_name || "Noma'lum",
      date_time: new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      payment_method: newPaymentType,
      is_inventory: true,
      supplier_debt_id: entry.id,
    });
    entry.cash_movement_id = cmId;
  }

  entry.payment_type = newPaymentType;
  if (note !== undefined) entry.note = note;

  writeData(data);
  res.json({ success: true });
});

// (31) Kirim yozuvini o'chirish — bog'liq mahsulot qoldig'i va kassa
// harakati ham mos ravishda qaytariladi (audit uchun emas, chunki bu
// haqiqatda xato kiritilgan yozuvni to'liq bekor qilish talabi).
router.delete('/debt/:id', authRequired, permRequired('kirim_bekor'), (req, res) => {
  const data = readData();
  const id = Number(req.params.id);
  const entry = (data.supplier_debts || []).find((d) => Number(d.id) === id);
  if (!entry) return res.status(404).json({ error: 'Yozuv topilmadi' });

  // Aralash to'langan bitta mahsulotning yarmi alohida bekor bo'lmaydi (1,43 dona bo'lib qolardi).
  const all = splitKirim(data, entry);
  return sendCancel(req, res, data, all || [entry]);
});

// (14) Butun kirim hujjatini (barcha satrlari bilan) bir yo'la o'chirish —
// har bir satr uchun xuddi yuqoridagi bitta-satrni-o'chirish bilan bir xil
// qaytarish mantig'i qo'llaniladi (mahsulot qoldig'i va kassa balansi
// avtomatik to'g'irlanadi, harakat tarixiga "kirim_bekor" yoziladi).
router.delete('/kirim-document/:id', authRequired, permRequired('kirim_bekor'), (req, res) => {
  const data = readData();
  const docId = Number(req.params.id);
  if (!(data.kirim_documents || []).some((d) => d.id === docId)) return res.status(404).json({ error: 'Hujjat topilmadi' });
  return sendCancel(req, res, data, (data.supplier_debts || []).filter((d) => d.kirim_document_id === docId));
});

// (2026-12-24) Sababi bilan bekor qilish (lib/kirimCancel.js) va egasining botiga xabar.
function sendCancel(req, res, data, entries) {
  const { reason = 'xato', note, force } = req.body || {};
  const r = cancelKirim(data, entries, { reason, note, force: !!force, by: req.user?.full_name });
  if (r.error) return res.status(400).json(r);
  writeData(data);
  res.json({ success: true, ...r });
  const text = cancelNotice(r, isMultiBranch() ? ` (${branchName()})` : '');
  notifyOwners(text).catch(() => {});
  return undefined;
}

// (30) Ilovadan oldingi eski ta'minotchi qarzlarini qo'lda kiritish —
// mahsulot xaridiga bog'liq bo'lmagan, alohida qarz yozuvi sifatida.
router.post('/debt', authRequired, permRequired('kirim'), (req, res) => {
  const { amount, note, date } = req.body;
  if (!ensureDateAllowed(req, res, date)) return;
  const data = readData();
  const supplier_name = resolveSupplierName(data, req.body.supplier_name, req.body.supplier_phone);
  if (!supplier_name || !amount || amount <= 0) {
    return res.status(400).json({ error: "Ta'minotchi va summani to'g'ri kiriting" });
  }
  if (req.body.supplier_phone) {
    const ph = setSupplierPhone(data, supplier_name, req.body.supplier_phone);
    if (ph.error) return res.status(400).json({ error: ph.error });
  }
  if (!Array.isArray(data.supplier_debts)) data.supplier_debts = [];
  const id = nextId(data, 'supplier_debts');
  data.supplier_debts.push({
    id,
    supplier_name,
    amount: Number(amount) || 0,
    product_id: null,
    product_name: null,
    quantity: null,
    payment_type: 'nasiya',
    note: note || "Ilovadan oldingi eski qarz",
    created_at: date ? new Date(date).toISOString() : new Date().toISOString(),
  });
  writeData(data);
  res.json({ success: true, id });
});

router.post('/pay', authRequired, permRequired('taminotchi_tolov'), (req, res) => {
  const { amount, note, payment_method } = req.body;
  const data = readData();
  const supplier_name = resolveSupplierName(data, req.body.supplier_name);
  if (!supplier_name || !amount || amount <= 0) {
    return res.status(400).json({ error: "Ta'minotchi va summani to'g'ri kiriting" });
  }
  if (!Array.isArray(data.supplier_debt_payments)) data.supplier_debt_payments = [];
  const id = nextId(data, 'supplier_debt_payments');
  data.supplier_debt_payments.push({
    id,
    supplier_name,
    amount: Number(amount) || 0,
    note: note || '',
    payment_method: payment_method === 'karta' ? 'karta' : 'naqd',
    cancelled: false,
    created_at: new Date().toISOString(),
  });
  writeData(data);
  res.json({ success: true });
});

// (28) To'lovni bekor qilish — tugma bir necha marta bosilib, xato to'lov
// yuborilgan holatlar uchun (masalan bitta to'lov 6 marta yuborilib,
// hisob manfiy bo'lib qolgan voqea sodir bo'lgan edi). Yozuvni O'CHIRMAYMIZ
// — audit izi saqlanishi uchun faqat "cancelled: true" deb belgilaymiz.
// Bekor qilingan to'lov summarize() da hisobga olinmaydi, ya'ni qarz
// avtomatik tiklanadi.
router.post('/payments/:id/cancel', authRequired, permRequired('kirim_bekor'), (req, res) => {
  const data = readData();
  const id = Number(req.params.id);
  const payment = (data.supplier_debt_payments || []).find((p) => Number(p.id) === id);
  if (!payment) return res.status(404).json({ error: "To'lov topilmadi" });
  if (payment.return_id) return res.status(400).json({ error: "Bu mahsulot qaytarish yozuvi. Uni «Qaytarilgan mahsulotlar»dan bekor qiling" });
  if (payment.trip_id) return res.status(400).json({ error: "Bu yozuv mahsulot safaridan. «Mahsulot puli»da o'sha safarni ochib tuzating." });
  if (payment.cancelled) return res.status(400).json({ error: 'Bu to\'lov allaqachon bekor qilingan' });
  payment.cancelled = true;
  payment.cancelled_at = new Date().toISOString();
  writeData(data);
  res.json({ success: true });
});

export default router;
