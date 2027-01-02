import { noteDebtLimit } from '../lib/limits.js';
import { hasPerm } from '../lib/permissions.js';
import { anyPerm, CUSTOMERS, seesTotals } from '../lib/safety.js';
import { archives, fullView } from '../lib/yearArchive.js';
import { Router } from 'express';
import { readData, writeData, nextId, whenSaved } from '../db/store.js';
import { authRequired, permRequired, ensurePerm } from '../middleware/auth.js';
import { logStockMovement } from '../lib/stockMovements.js';
import { saleLocationId, getStock, addStock, activeLocations, roundQty, cleanWarranty, wrongDona } from '../lib/locations.js';
import { batchesBefore, markEndedBatches, batchRow } from '../lib/batchEnd.js';
import { piecesUnit, piecesValue } from '../lib/costLayers.js';
import { TASHKENT_OFFSET_MS } from '../lib/snapshot.js';
import { findOrder as findBotOrder, markSold as markBotOrderSold, markPaid as markBotOrderPaid } from '../lib/shopBot.js';
import { notifyLater, notifySale, notifySaleMovedAway, notifySalePayment, notifyDelivery, notifyDeliveryCancelled, notifyReturn, notifyOwners, fmtDateTime } from '../lib/customerBot.js';
import { searchList } from '../lib/searchText.js';
import { cleanUid, readOffline, findOfflineSale, saleResult } from '../lib/offlineSale.js';
import { liveProduct } from '../lib/productMerge.js';
import { cardParts, cleanQr, recordTax } from '../lib/wallets.js';
import { inArchive } from '../lib/workStart.js';
import { debtPaymentEvents } from '../lib/profit.js';
import { settleSale } from '../lib/settle.js';
import { moveSale, moveBlock } from '../lib/saleMove.js';
import { changePayment, payBlock } from '../lib/salePayment.js';
import { performSaleReturn } from '../lib/saleReturn.js';
import { planSets, runSetPlan, isCombo, comboParts } from '../lib/kits.js';
import { computeItemsValue, processReturnItems, computeReturnFinancials, applyReturnToSale, logRefundMovements, snapshotPaid, computeInflowRemoved, refreshSaleCost, itemUnitCost, saleSplit } from '../lib/returns.js';

const router = Router();
const money = (v) => `${String(Math.round(Number(v) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`;

// (2026-12-15) Internetsiz chek qurilmadan o'chirilishidan oldin u bazaga
// ANIQ yozilgan bo'lishi shart. Yozilmagan bo'lsa — 503: qurilma chekni
// o'zida saqlab turadi va keyinroq qayta yuboradi (ikki marta yozilmaydi).
async function replySaved(res, payload) {
  if (await whenSaved(12000)) return res.json(payload);
  return res.status(503).json({ error: "Baza hozir band — chek birozdan keyin qayta yuboriladi" });
}

router.post('/', authRequired, permRequired('sotuv'), (req, res) => {
  const { customer_id, paid_amount, payment_type, discount_type, discount_value, paid_naqd, paid_karta, due_date, payment_pending, delivery, bot_order_id } = req.body;
  // (Dastavka) Mol kuryer bilan jo'natiladi, to'lov keyin belgilanadi.
  const isPending = !!payment_pending;
  if (!Array.isArray(req.body.items) || req.body.items.length === 0) return res.status(400).json({ error: 'Mahsulot tanlanmagan' });

  const data = readData();

  // (2026-12-15) Shu chek avval yozilganmi (qayta yuborilgan so'rov)?
  const clientUid = cleanUid(req.body.client_uid);
  const offline = readOffline(req.body);
  const already = clientUid ? data.sales.find((s) => s.client_uid === clientUid) : null;
  if (already) {
    if (!offline) return res.json(saleResult(already, { duplicate: true }));
    // Server yozib ulgurgan-u, javobi yetib bormagan: mijoz qo'lida OFF-N
    // raqamli chek bor — o'sha chek ham shu sotuvni ochadigan bo'lsin.
    if (!already.offline) {
      already.offline = { ref: offline.ref, code: offline.code, synced_at: new Date().toISOString(), warnings: [] };
      writeData(data);
    }
    return replySaved(res, saleResult(already, { duplicate: true }));
  }
  // (2026-12-15) "Noldan boshlash"dan OLDIN sotilib, boshqa qurilmada qolib
  // ketgan sinov cheki toza hisobga qo'shilib ketmasin.
  const cleanAt = data.meta?.started_clean_at;
  if (offline && cleanAt && new Date(offline.at) < new Date(cleanAt)) {
    return res.status(400).json({ error: "Bu chek Posway noldan boshlanishidan oldin sotilgan — hisobga qo'shilmadi" });
  }
  if (offline && (isPending || bot_order_id)) {
    return res.status(400).json({ error: "Dastavka va bot buyurtmasi internetsiz sotilmaydi" });
  }
  const soldAt = offline ? offline.at : new Date().toISOString();
  const offlineWarnings = [];
  // Internet yo'qligida mahsulot boshqasiga qo'shilgan bo'lsa — o'shanga yoziladi.
  const items = offline
    ? req.body.items.map((it) => ({ ...it, product_id: liveProduct(data, it.product_id)?.id ?? it.product_id }))
    : req.body.items;

  // Joylar: kassa DO'KON qoldig'idan sotadi. Bir mahsulot savatda ikki
  // qatorda bo'lishi mumkin (ikki xil rejim: butun + o'lchov), shuning
  // uchun tekshiruv mahsulot bo'yicha JAMLANGAN miqdorda qilinadi.
  const locationId = saleLocationId(data);
  const neededByProduct = {};
  for (const it of items) {
    const p = data.products.find((pp) => pp.id == it.product_id);
    if (!p) return res.status(400).json({ error: `Mahsulot topilmadi (ID: ${it.product_id})` });
    if (!(Number(it.quantity) > 0)) return res.status(400).json({ error: `"${p.name}" miqdori noto'g'ri` });
    if (!offline && wrongDona(p.unit, it.quantity)) return res.status(400).json({ error: `"${p.name}": dona butun son bo'lishi kerak` });
    if (!Number.isFinite(Number(it.unit_price)) || Number(it.unit_price) < 0) {
      if (!offline) return res.status(400).json({ error: `"${p.name}" narxi noto'g'ri` });
      it.unit_price = 0;
    }
    neededByProduct[p.id] = roundQty((neededByProduct[p.id] || 0) + Number(it.quantity));
  }
  // Razborka, yig'ish va kombo (lib/kits.js). Avval faqat REJA tuziladi (hech
  // narsa o'zgarmaydi), tekshiruvlar o'tgandan keyin bajariladi.
  const setPlan = planSets(data, neededByProduct, locationId, { force: !!offline });
  if (setPlan.error) {
    if (!offline) return res.status(400).json({ error: setPlan.error });
    offlineWarnings.push(setPlan.error);
    Object.assign(setPlan, { plan: [], adds: {}, uses: {} });
  }

  for (const pid of new Set([...Object.keys(neededByProduct), ...Object.keys(setPlan.uses)])) {
    const p = data.products.find((pp) => pp.id == pid);
    const here = roundQty(getStock(p, locationId) + (setPlan.adds[pid] || 0));
    const needed = roundQty((neededByProduct[pid] || 0) + (setPlan.uses[pid] || 0));
    if (here + 1e-6 < needed) {
      if (offline) {
        offlineWarnings.push(`"${p.name}": do'konda ${here} ta edi, ${needed} ta sotilgan — qoldiq ${roundQty(here - needed)} bo'ldi`);
        continue;
      }
      const elsewhere = activeLocations(data)
        .filter((l) => Number(l.id) !== locationId && getStock(p, l.id) > 0)
        .map((l) => `${l.name}da ${getStock(p, l.id)}`);
      const hint = elsewhere.length > 0 ? ` ${elsewhere.join(', ')} bor — avval "Ko'chirish" qiling.` : '';
      return res.status(400).json({ error: `"${p.name}" do'konda yetarli emas (do'konda: ${here}, kerak: ${needed}).${hint}` });
    }
  }

  // (2) Tovar darajasidagi chegirma allaqachon `unit_price` ichida keladi
  // (frontend savatda narxni to'g'ridan-to'g'ri tahrirlaydi). Bu yerda
  // qo'shimcha ravishda umumiy chek chegirmasini (foiz yoki aniq summa)
  // qo'llaymiz — subtotal_amount dan ayirib, yakuniy total_amount ni
  // hosil qilamiz. Chegirma hech qachon subtotal'dan oshib, manfiy
  // summa hosil qilmasligi uchun cheklanadi.
  // (2026-12-08) Hamma summa BUTUN so'mda (tiyin yo'q): har bir qator
  // jami, chegirma (foizli bo'lsa ham) va chek jami yaxlitlanadi — aks holda
  // ekranda ko'rinmaydigan 0,50 so'mlik "qarz" qolib ketardi.
  const subtotal_amount = items.reduce((sum, it) => sum + Math.round(Number(it.quantity) * Number(it.unit_price)), 0);
  let discount_amount = 0;
  if (discount_type === 'percent') {
    discount_amount = (subtotal_amount * (Number(discount_value) || 0)) / 100;
  } else if (discount_type === 'fixed') {
    discount_amount = Number(discount_value) || 0;
  }
  discount_amount = Math.round(Math.min(subtotal_amount, Math.max(0, discount_amount)));
  const total_amount = subtotal_amount - discount_amount;

  // (34) Aralash to'lov: "hozir to'langan" summa endi naqd va karta
  // o'rtasida bo'linishi mumkin (masalan 100,000 so'mlik chekni 70,000
  // naqd + 30,000 karta qilib to'lash). Yangi frontend buni to'g'ridan-
  // to'g'ri paid_naqd/paid_karta sifatida yuboradi — qarzga sotishda ham
  // (hozir to'langan qismi bo'lsa) xuddi shunday. Agar ikkalasi ham
  // yuborilmagan bo'lsa (eski, hali yangilanmagan frontend so'rovi) —
  // avvalgi xatti-harakatni aynan takrorlaymiz: hammasi bitta turga
  // ('karta' bo'lsa kartaga, aks holda naqdga) tegishli bo'ladi.
  let paidNaqd = Number(paid_naqd) || 0;
  let paidKarta = Number(paid_karta) || 0;
  if (paid_naqd === undefined && paid_karta === undefined) {
    const legacyPaid = Number(paid_amount ?? total_amount) || 0;
    if (payment_type === 'karta') paidKarta = legacyPaid;
    else paidNaqd = legacyPaid;
  }
  paidNaqd = Math.max(0, Math.round(paidNaqd));
  paidKarta = Math.max(0, Math.round(paidKarta));
  if (isPending) {
    // To'lov hali noma'lum: hech narsa to'lanmagan, qarz ham emas — butun
    // summa "to'lov kutilmoqda" (pending_amount) bo'lib turadi. Kassaga ham,
    // qarzga ham, real foydaga ham hali qo'shilmaydi.
    paidNaqd = 0;
    paidKarta = 0;
  }
  // (2026-12-29) Kartadagi summaning qaysi qismi QR hisobga (Paynet Xolis...) tushgani.
  let paid = paidNaqd + paidKarta;
  if (paid > total_amount && paid > 0) {
    // Xato/ortiqcha kiritilgan bo'lsa, nisbatni saqlagan holda umumiy
    // summaga cheklaymiz — manfiy yoki haddan tashqari qiymat chiqmasin.
    paidNaqd = Math.round(paidNaqd * (total_amount / paid));
    paidKarta = total_amount - paidNaqd;
    paid = total_amount;
  }
  const qrIn = cleanQr(data, req.body.paid_qr, paidKarta);
  if (qrIn.error && !offline) return res.status(400).json({ error: qrIn.error });
  const qr = qrIn.qr || null;
  const debt_amount = isPending ? 0 : Math.max(0, total_amount - paid);
  const pending_amount = isPending ? total_amount : 0;
  // (2027-01-01) Qarz kimniki ekani noma'lum qolmasin. Internetsiz chekda mahsulot
  // berib yuborilgan: rad etilmaydi, egasiga ogohlantirish boradi.
  if (debt_amount > 0 && !data.customers.some((c) => c.id == customer_id && (offline || !c.is_deleted))) {
    if (!offline) return res.status(400).json({ error: 'Qarzga sotish uchun mijozni tanlang' });
    offlineWarnings.push('Qarzga sotilgan, lekin mijoz yozilmagan');
  }

  // Sotuvning umumiy "turi" — hisobotlarda va chekda ko'rsatish uchun.
  // Qarz qoldig'i bo'lsa har doim 'qarz' (upfront qismning naqd/karta
  // bo'linishidan qat'iy nazar); to'liq to'langan bo'lsa va ikkala tur
  // ham ishlatilgan bo'lsa — 'aralash'.
  let resolvedPaymentType;
  if (isPending) resolvedPaymentType = 'kutilmoqda';
  else if (debt_amount > 0) resolvedPaymentType = 'qarz';
  else if (paidNaqd > 0 && paidKarta > 0) resolvedPaymentType = 'aralash';
  else if (paidKarta > 0) resolvedPaymentType = 'karta';
  else resolvedPaymentType = 'naqd';

  // (35) Ruxsatlar — hech narsa o'zgartirilishidan OLDIN tekshiriladi.
  // Internetsiz chekda esa mol allaqachon berib yuborilgan: rad etish chekni
  // yo'qotadi. Shuning uchun u yoziladi, egasiga ogohlantirish boradi.
  if (offline && debt_amount > 0 && !req.user.permissions.includes('nasiya')) offlineWarnings.push("Sotuvchida nasiyaga sotish ruxsati yo'q edi");
  if (!offline && debt_amount > 0 && !ensurePerm(req, res, 'nasiya', "Qarzga (nasiya) sotishga ruxsatingiz yo'q — to'liq to'lov oling.")) return;
  // (2026-12-13) Bot buyurtmasi: egasi botda tasdiqlagan narx/chegirma —
  // chegirmaga ruxsati yo'q xodim ham shu chegaragacha sota oladi.
  const botOrder = bot_order_id ? findBotOrder(data, bot_order_id) : null;
  if (bot_order_id && (!botOrder || botOrder.status !== 'confirmed')) {
    return res.status(400).json({ error: `Bot buyurtmasi #${bot_order_id} sotuvga tayyor emas (allaqachon sotilgan yoki bekor qilingan). Savatdagi «bot buyurtmasi» belgisini olib tashlang.` });
  }
  const botAllowedDiscount = botOrder ? Number(botOrder.discount || 0) + 1 : 0;
  if (!req.user.permissions.includes('chegirma')) {
    const cheaper = items.find((it) => {
      const p = data.products.find((pp) => pp.id == it.product_id);
      const prices = [Number(p.sale_price) || 0];
      const fromOrder = botOrder && (botOrder.items || []).find((oi) => Number(oi.product_id) === Number(it.product_id));
      if (fromOrder && Number(fromOrder.unit_price) > 0) prices.push(Number(fromOrder.unit_price));
      if (p.dual_mode && Number(p.whole_size) > 0 && Number(p.whole_price) > 0) prices.push(Number(p.whole_price) / Number(p.whole_size));
      const minList = Math.min(...prices.filter((x) => x > 0));
      return Number.isFinite(minList) && Number(it.unit_price) < minList - 1;
    });
    if ((discount_amount > 0.5 && discount_amount > botAllowedDiscount) || cheaper) {
      const what = cheaper ? `"${data.products.find((pp) => pp.id == cheaper.product_id).name}" narxi pasaytirilgan` : 'chekka chegirma berilgan';
      if (!offline) return res.status(403).json({ error: `Chegirma berishga ruxsatingiz yo'q (${what}). Narxni asl holiga qaytaring.` });
      offlineWarnings.push(`Sotuvchida chegirma ruxsati yo'q: ${what}`);
    }
  }

  // Rejani bajaramiz — tannarx hisoblanishidan OLDIN, chunki qism, komplekt va
  // komboning tannarxi aynan shu paytda aniqlanadi.
  const upcomingSaleId = Number(data.seq?.sales || 0) + 1;
  const batches = batchesBefore(data);
  const ran = runSetPlan(data, setPlan.plan, locationId, {
    performed_by: req.user?.full_name,
    source_type: 'sale',
    source_id: upcomingSaleId,
    force: !!offline,
  });
  if (ran.error) return res.status(400).json({ error: ran.error });

  // (22) Sotuv vaqtida tan narxni "qulflab qo'yamiz" — mahsulotning
  // keyinchalik narxi o'zgarsa ham, shu sotuvning marjasi (foydasi)
  // o'zgarmay qoladi. debt_remaining boshida to'liq qarz summasiga teng,
  // mijoz qarzni to'lagan sari (customers.js/:id/pay) kamayib boradi.
  // Chegirma (tovar yoki chek darajasida) total_amount orqali marjaga
  // avtomatik ta'sir qiladi — tan narx (cost_amount) o'zgarmaydi, faqat
  // foyda kamayadi, bu to'g'ri: chegirma foydadan "yeydi", tan narxdan emas.
  // (2026-12-23) Tannarx partiyalardan: pastda har band qoldiqdan chiqqanda
  // aniqlanadi (eski partiya birinchi) va chekka yoziladi.

  const saleId = nextId(data, 'sales');
  data.sales.push({
    id: saleId,
    ...(clientUid ? { client_uid: clientUid } : {}),
    ...(offline ? { offline: { ref: offline.ref, code: offline.code, synced_at: new Date().toISOString(), warnings: offlineWarnings } } : {}),
    customer_id: customer_id || null,
    // (2026-12-13) Bot-magazin buyurtmasidan sotilgan — botdagi xabarlarda
    // har bir mol narxi ko'rsatilmaydi (faqat jami), narxlar faqat chekda.
    ...(botOrder ? { bot_order_id: botOrder.id } : {}),
    user_id: req.user.id,
    subtotal_amount,
    discount_type: discount_amount > 0 ? (discount_type === 'percent' ? 'percent' : 'fixed') : null,
    discount_value: discount_amount > 0 ? Number(discount_value) || 0 : 0,
    discount_amount,
    total_amount,
    paid_amount: paid,
    paid_naqd: paidNaqd,
    paid_karta: paidKarta,
    ...(qr ? { qr } : {}),
    debt_amount,
    debt_remaining: debt_amount,
    // (1) Qarzga sotishda kassadan to'g'ridan-to'g'ri to'lov muddatini
    // belgilash mumkin (keyinroq Mijozlar → Tarix'dan ham o'zgartirish
    // mumkin) — faqat haqiqatan ham qarz qolganda saqlanadi.
    due_date: debt_amount > 0 && due_date ? String(due_date).slice(0, 10) : null,
    cost_amount: 0,
    margin: 0,
    payment_type: resolvedPaymentType,
    // Joylar: sotuv qaysi joy qoldig'idan bo'lgani — qaytarishda mol
    // aynan shu joyga qaytadi.
    location_id: locationId,
    // (Dastavka) To'lov kutilayotgan summa va yetkazish ma'lumotlari.
    pending_amount,
    payment_status: isPending ? 'pending' : null,
    delivery: isPending || (delivery && typeof delivery === 'object')
      ? {
        courier_name: String(delivery?.courier_name || '').trim(),
        address: String(delivery?.address || '').trim(),
        phone: String(delivery?.phone || '').trim(),
        note: String(delivery?.note || '').trim(),
        // (2026-12-13) Bot buyurtmasi: mijoz o'zi olib ketadi — mol yig'ib
        // qo'yiladi (band), to'lov olib ketganda belgilanadi.
        ...(delivery?.type === 'olib_ketish' ? { type: 'olib_ketish', ready_at: delivery?.ready_at || null } : {}),
      }
      : null,
    created_at: soldAt,
  });

  const customerName = customer_id ? data.customers.find((c) => c.id == customer_id)?.full_name || null : null;

  let costTotal = 0;
  for (const it of items) {
    const itemId = nextId(data, 'sale_items');
    const p = data.products.find((pp) => pp.id == it.product_id);
    const costLayers = addStock(p, locationId, -Number(it.quantity || 0));
    const unitCost = piecesUnit(costLayers, itemUnitCost({}, p));
    costTotal += piecesValue(costLayers);
    // (3/c) `quantity`/`unit_price` HAR DOIM mahsulotning ASOSIY o'lchov
    // birligida (masalan litr) — shu orqali ombor, tan narx va qaytarish
    // hisob-kitoblari (returns.js) o'zgarishsiz, to'g'ri ishlayveradi. Ammo
    // ikki xil rejimda ("butun" holda, masalan shisha) sotilgan bo'lsa,
    // kassachi haqiqatda "necha shisha" sotganini ko'rgani ma'qul — shu
    // uchun frontend ixtiyoriy ravishda display_* maydonlarini yuboradi
    // (masalan 2 ta "shisha", narxi 15000/shisha) — bular FAQAT chek/tarix
    // ko'rsatish uchun, hech qanday summaga ta'sir qilmaydi.
    data.sale_items.push({
      id: itemId,
      sale_id: saleId,
      product_id: it.product_id,
      product_name: it.product_name || p?.name || '',
      brand: p?.brand || '',
      quantity: it.quantity,
      unit_price: it.unit_price,
      total_price: Math.round(Number(it.quantity) * Number(it.unit_price)),
      // Tan narx SOTUV PAYTIDA shu bandga qulflab qo'yiladi — mahsulotning
      // keyingi kirim narxi o'zgarsa ham, bu sotuvning tarixiy tan narxi va
      // foydasi o'zgarmaydi (hisobot va qaytarish shundan foydalanadi).
      unit_cost: unitCost,
      // Qaysi partiyadan nechta — qaytarilganda mol o'sha partiyaga tushadi.
      cost_layers: costLayers,
      // (37) "Kafolat" — savatning shu qatoriga qo'yilgan kafolat kun soni
      // (ixtiyoriy, standart 0 = kafolatsiz). Faqat chekda ko'rsatish uchun —
      // moliyaviy hisob-kitoblarga (foyda, qarz va h.k.) ta'sir qilmaydi.
      // Savatdan kelmasa — mahsulotda belgilangan kafolat (standart 1 kun).
      warranty_days: cleanWarranty(it.warranty_days, cleanWarranty(p?.warranty_days, 1)),
      // Kombo ichida nima borligi — chekda va qaytarishda ko'rinadi.
      ...(isCombo(p) ? { combo: (comboParts(data, p) || []).map((kp) => ({ product_id: kp.product.id, name: kp.product.name, unit: kp.product.unit || 'dona', qty_per: kp.qty_per })) } : {}),
      unit: p?.unit || 'dona',
      display_quantity: it.display_quantity != null ? Number(it.display_quantity) : it.quantity,
      display_unit: it.display_unit || p?.unit || 'dona',
      display_unit_price: it.display_unit_price != null ? Number(it.display_unit_price) : it.unit_price,
    });
    p.sold_count = Number(p.sold_count || 0) + Number(it.quantity || 0);
    p.sales_count = Number(p.sales_count || 0) + Number(it.quantity || 0);
    // (27) "Uzoq vaqt sotilmagan" filtri uchun — har bir mahsulot oxirgi
    // marta qachon sotilganini kuzatib boramiz.
    if (!p.last_sold_at || new Date(p.last_sold_at) < new Date(soldAt)) p.last_sold_at = soldAt;

    // (32/42) Har bir sotilgan band harakatlar jurnaliga yoziladi — bu
    // yozuv sotuv keyinchalik qaytarilib/o'chirilib ketsa ham O'ZGARMAY
    // qoladi, shuning uchun mahsulot va umumiy tarix hech qachon "sotuv
    // bo'lgan edi" izini yo'qotmaydi.
    logStockMovement(data, {
      product_id: it.product_id,
      product_name: it.product_name || p?.name || '',
      type: 'sotuv',
      location_id: locationId,
      quantity_delta: -Number(it.quantity || 0),
      unit_cost: unitCost,
      unit_price: it.unit_price,
      payment_type: resolvedPaymentType,
      customer_name: customerName,
      source_type: 'sale',
      source_id: saleId,
      performed_by: req.user?.full_name,
      // Jurnal tartibi (qoldiq zanjiri) buzilmasligi uchun yozuv vaqti —
      // hozir; haqiqiy sotilgan vaqti izohda.
      ...(offline ? { note: `Internetsiz sotuv (${offline.ref}), sotilgan vaqti: ${fmtDateTime(soldAt)}` } : {}),
    });
  }

  const saved = data.sales.find((s) => s.id === saleId);
  saved.cost_amount = Math.round(costTotal * 100) / 100;
  saved.margin = Math.round((total_amount - saved.cost_amount) * 100) / 100;

  if (debt_amount > 0) noteDebtLimit(data, customer_id, { what: `Chek #${saleId}, nasiya ${money(debt_amount)}`, by: req.user?.full_name });
  recordTax(data, qr, { sale_id: saleId, by: req.user?.full_name, at: soldAt });

  if (botOrder) markBotOrderSold(data, botOrder.id, saleId, isPending && delivery?.type === 'olib_ketish');
  const ended = markEndedBatches(batches, saleId).map(batchRow);
  writeData(data);
  const result = saleResult(data.sales.find((s) => s.id === saleId));
  // (2026-12-25) Eski partiya tugadi: ruxsati bor sotuvchidan chekda, bo'lmasa egasidan botda so'raladi.
  const asksHere = !offline && hasPerm(req.user, 'mahsulot_tahrir');
  if (ended.length && asksHere) result.batches = ended;
  if (ended.length && !asksHere) {
    const m = (n) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`;
    notifyLater(() => notifyOwners(`💰 Eski partiya tugadi. Sotish narxini o'zgartiramizmi?\n\n${ended.map((b) => `• ${b.name}\n   Tannarxi: ${m(b.old_cost)} → ${m(b.new_cost)}\n   Sotish narxi: ${m(b.sale_price)}`).join('\n')}\n\nChek #${saleId}. O'zgartirish: Posway ochilganda tepada so'raydi.`));
  }
  if (offline) replySaved(res, result);
  else res.json(result);
  if (offlineWarnings.length > 0) {
    notifyLater(() => notifyOwners(
      `⚠️ Internetsiz sotilgan chek — tekshiring\n\nChek #${saleId} (${offline.ref}), ${fmtDateTime(soldAt)}\nSotuvchi: ${req.user?.full_name || '—'}\n\n${offlineWarnings.map((w) => `• ${w}`).join('\n')}`
    ));
  }
  // Mijoz Telegram botga ulangan bo'lsa — chek haqida xabar (to'lovi
  // kutilayotgan dastavka uchun emas: unga to'lov belgilanganda boradi).
  if (customer_id && !isPending) notifyLater(() => notifySale(saleId));
  // Dastavka: mijoz tanlangan bo'lsa — "buyurtmangiz yo'lga chiqdi".
  if (customer_id && isPending) notifyLater(() => notifyDelivery(saleId, 'sent'));
});

router.get('/', authRequired, anyPerm(CUSTOMERS), (req, res) => {
  const { from, to, pending } = req.query;
  const data = readData();
  let rows = data.sales;
  // (Dastavka) Hali to'lovi belgilanmagan barcha dastavkalar (sanadan qat'iy nazar).
  if (pending) rows = rows.filter((s) => s.payment_status === 'pending' && Number(s.pending_amount || 0) > 0);
  if (from && to) {
    // Kun chegarasi TOSHKENT vaqti bo'yicha (avval UTC bo'yicha edi — shu
    // sabab tunda 00:00–05:00 oralig'idagi sotuvlar oldingi kunga tushib
    // qolardi).
    rows = rows.filter((s) => {
      const day = new Date(new Date(s.created_at).getTime() + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
      return day >= from && day <= to;
    });
  }
  // Umumiy hisobot ruxsati yo'q xodim — faqat oxirgi 31 kun (qaytarish uchun yetadi).
  if (!seesTotals(req.user) && !pending) rows = rows.filter((s) => Date.now() - Date.parse(s.created_at) < 31 * 86400000);
  rows = [...rows].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  if (!(from && to) && !pending) rows = rows.slice(0, 200);

  const withNames = rows.map((s) => ({
    ...s,
    split: saleSplit(s),
    ...(inArchive(data, 'sales', s) ? { archived: true } : {}),
    card_parts: cardParts(data, s, saleSplit(s).karta),
    can_move: !moveBlock(s),
    customer_name: data.customers.find((c) => c.id == s.customer_id)?.full_name || null,
    seller_name: data.users.find((u) => u.id == s.user_id)?.full_name || '',
  }));
  res.json(withNames);
});

// (2026-12-31) Kassadagi «Qaytarish»: hamma cheklar ichidan topish. Qog'oz chek yo'q,
// kuni ham esda yo'q bo'lsa — mahsulot, mijoz, telefon, summa yoki chek raqami bilan.
router.get('/find', authRequired, anyPerm(['qaytarish', 'hisobot']), (req, res, next) => {
  const first = findSales(readData(), req);
  if (!archives(readData()).length) return res.json(first);
  // Joriy daftarda topilmasa, yillik arxivlardan ham qidiriladi; topilsa — tugma chiqadi.
  if (first.count || !String(req.query.q || '').trim()) return res.json({ ...first, has_archive: true });
  return fullView().then((v) => res.json(findSales(v, req))).catch(next);
});

function findSales(data, req) {
  const { q = '', from = '', to = '' } = req.query;
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50));
  const dayOf = (s) => new Date(Date.parse(s.created_at) + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
  const itemsOf = new Map();
  for (const it of data.sale_items || []) {
    if (!itemsOf.has(Number(it.sale_id))) itemsOf.set(Number(it.sale_id), []);
    itemsOf.get(Number(it.sale_id)).push(it);
  }
  const products = new Map((data.products || []).map((p) => [Number(p.id), p]));
  const customers = new Map((data.customers || []).map((c) => [Number(c.id), c]));
  let rows = (data.sales || []).filter((s) => !s.is_manual_debt);
  // Umumiy hisobot ruxsati yo'q xodim — oxirgi 31 kun (ro'yxatdagi bilan bir xil).
  const all = seesTotals(req.user);
  if (!all) rows = rows.filter((s) => Date.now() - Date.parse(s.created_at) < 31 * 86400000);
  if (from) rows = rows.filter((s) => dayOf(s) >= from);
  if (to) rows = rows.filter((s) => dayOf(s) <= to);
  rows.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);

  const text = String(q).trim().replace(/^#/, '').slice(0, 100);
  const digits = /^[\d\s.,+]+$/.test(text) ? text.replace(/\D/g, '') : '';
  const goods = (s) => [...(itemsOf.get(Number(s.id)) || []), ...(s.return_history || []).flatMap((h) => h.items || [])];
  if (digits) {
    const hit = (s) => String(s.id) === digits || String(Math.round(Number(s.total_amount) || 0)) === digits
      || goods(s).some((i) => String(Math.round(Number(i.unit_price) || 0)) === digits)
      || (digits.length >= 4 && String(customers.get(Number(s.customer_id))?.phone || '').replace(/\D/g, '').includes(digits));
    rows = rows.filter(hit).sort((a, b) => (String(b.id) === digits) - (String(a.id) === digits));
  } else if (text) {
    rows = searchList(rows, text, (s) => [customers.get(Number(s.customer_id))?.full_name, ...goods(s).flatMap((i) => [i.product_name, i.brand ?? products.get(Number(i.product_id))?.brand])]);
  }
  const names = new Map((data.users || []).map((u) => [Number(u.id), u.full_name]));
  return {
    count: rows.length,
    days: all ? null : 31,
    rows: rows.slice(0, limit).map((s) => ({
      id: s.id, created_at: s.created_at, total_amount: s.total_amount, payment_type: s.payment_type, payment_status: s.payment_status,
      card_parts: cardParts(data, s, saleSplit(s).karta), customer_name: customers.get(Number(s.customer_id))?.full_name || null, seller_name: names.get(Number(s.user_id)) || '',
      fully_returned: !!s.fully_returned, returned: (s.return_history || []).reduce((t, h) => t + Number(h.returnedValue || 0), 0),
      items: goods(s).map((i) => ({ name: i.product_name, brand: i.brand ?? products.get(Number(i.product_id))?.brand ?? '', qty: i.display_quantity ?? i.quantity, unit: i.display_unit || i.unit || 'dona', returned: !!i.condition })),
    })),
  };
}

// (2026-12-15) Internetsiz chiqqan chekdagi shtrix-kod (98...) yoki "OFF-3".
router.get('/offline/:code', authRequired, (req, res, next) => {
  const send = (sale) => (sale ? res.json({ id: sale.id }) : res.status(404).json({ error: "Bu chek topilmadi — balki u sotilgan qurilmadan hali yuborilmagandir" }));
  const sale = findOfflineSale(readData(), req.params.code);
  if (sale || !archives(readData()).length) return send(sale);
  return fullView().then((v) => send(findOfflineSale(v, req.params.code))).catch(next);
});

router.get('/:id', authRequired, anyPerm([...CUSTOMERS, 'kirim', 'mahsulot_tahrir', 'kassa_harakat', 'qoldiq_tuzatish']), (req, res) => {
  const data = readData();
  const sale = data.sales.find((s) => s.id == req.params.id);
  if (!sale) return res.status(404).json({ error: 'Topilmadi' });
  // Eski cheklarda brend yozilmagan: mahsulotning o'zidan olinadi.
  const items = data.sale_items.filter((it) => it.sale_id == req.params.id).map((it) => ({ ...it, brand: it.brand ?? data.products.find((p) => p.id == it.product_id)?.brand ?? '' }));
  // Nasiya to'liq to'langan bo'lsa — oxirgi to'lov sanasi (chekda ko'rinadi).
  const debtPaid = Number(sale.debt_amount || 0) > 0 && !(Number(sale.debt_remaining ?? sale.debt_amount) > 0);
  const lastPay = debtPaid ? (debtPaymentEvents(data)[String(sale.id)] || []).map((e) => e.at).sort().pop() : null;
  // (Chek skaneri) Chek shtrix-kodi orqali to'g'ridan-to'g'ri ochilganda ham
  // mijoz va sotuvchi ismi ko'rinishi uchun.
  res.json({
    sale: {
      ...sale,
      card_parts: cardParts(data, sale, saleSplit(sale).karta),
      customer_name: sale.customer_id ? data.customers.find((c) => c.id == sale.customer_id)?.full_name || null : null,
      seller_name: data.users.find((u) => u.id == sale.user_id)?.full_name || '',
      move_block: moveBlock(sale),
      pay_block: payBlock(sale),
      ...(lastPay ? { debt_paid_at: lastPay } : {}),
    },
    items,
  });
});

// (29/33/39) Sotuvni to'liq yoki QISMAN qaytarish. `returnItemIds` orqali
// chekdagi faqat BA'ZI mahsulotlarni tanlab qaytarish mumkin (yuborilmasa —
// eski xatti-harakat: barcha bandlar qaytariladi). Har bir band uchun
// holatini tanlash mumkin — `itemConditions: { [sale_item_id]: 'defective' }`
// ('defective' bo'lsa qoldiqqa qaytarilmay, avtomatik hisobdan chiqariladi).
// Qaytarilgan qismning summasi AVVAL shu chekning qarz qoldig'idan
// yechiladi (bu pul hali yig'ib olinmagan edi); undan ORTIG'I esa
// ALLAQACHON naqd/karta orqali yig'ib olingan hisoblanadi va mijozga
// jismonan qaytarib berilishi SHART — buni qanday (necha so'm naqd / necha
// so'm karta) qaytarganini `refund: { naqd, karta }` orqali ko'rsatish
// kerak, aks holda so'rov 400 xatolik bilan aniq kerakli summani qaytaradi.
// Bu alohida, aniq Kassa harakati sifatida yoziladi (foyda hisobotida ikki
// marta hisoblanmasligi uchun belgilanadi — lib/returns.js'ga qarang).
// Agar tanlangan bandlar chekning BARCHA joriy bandlarini qamrab olsa —
// bu TO'LIQ qaytarish, chek butunlay o'chiriladi (avvalgidek); aks holda
// chek saqlanib qoladi, faqat summalari mos ravishda kamayadi va
// `return_history`ga yozuv qo'shiladi (tarixiy shaffoflik uchun).
router.delete('/:id', authRequired, permRequired('qaytarish'), (req, res) => {
  const data = readData();
  const sale = data.sales.find((s) => s.id == req.params.id);
  if (!sale) return res.status(404).json({ error: 'Sotuv topilmadi' });

  // (2026-12-13) Qaytarish hisobi lib/saleReturn.js'ga ko'chirildi (bot
  // buyurtmasini bekor qilish ham shundan foydalanadi) — o'zgarishsiz.
  const r = performSaleReturn(data, sale, req.body || {}, req.user);
  if (r.error) {
    const payload = { error: r.error };
    if (r.remainderNeedingRefund != null) payload.remainderNeedingRefund = r.remainderNeedingRefund;
    return res.status(r.status || 400).json(payload);
  }
  const { writtenOff, isFullReturn, refunded, returnedSummary, wasPendingDelivery, cancelSnapshot } = r;

  writeData(data);
  res.json({ success: true, writtenOff, partial: !isFullReturn, refunded });
  if (wasPendingDelivery && cancelSnapshot.customer_id) {
    // Yo'ldagi dastavka bekor qilindi / undan mol qaytdi — mijozga xabar.
    notifyLater(() => notifyDeliveryCancelled(cancelSnapshot, isFullReturn ? null : returnedSummary));
  } else if (sale.customer_id) {
    // (2026-12-08) Qaytarish — mijozga botda batafsil xabar.
    notifyLater(() => notifyReturn(sale.id));
  }
});

// (yangi/39) Qarzni yopish — mijoz to'lamay qolgan (masalan mijoz
// o'chirilishidan oldin) sotuvning qarz qoldig'ini yopish uchun.
// Yuqoridagi DELETE /:id (29/33) dan farqli o'laroq, bu chekni YO'Q
// QILMAYDI — sotuv yozuvi tarix uchun saqlanib qoladi, faqat: (1) har bir
// tovar-band uchun holati bo'yicha — 'sellable' bo'lsa qoldiqqa
// qaytariladi, 'defective' bo'lsa hisobdan chiqariladi (stock_writeoffs),
// (2) mahsulotlar chekdan olib tashlanadi (aks holda /profit hisoboti
// ularning tan narxini noto'g'ri hisoblab qolaveradi) va (3) sotuvning
// barcha summalari (subtotal/chegirma/jami/tan narx/marja/qarz) nolga
// tushiriladi. Agar mijoz bu chek uchun OLDINDAN biroz naqd/karta to'lagan
// bo'lsa-yu, endi tovar qaytarib olinayotgan bo'lsa — o'sha to'langan
// qismni ham mijozga jismonan qaytarib berish SHART (DELETE /:id dagi bilan
// bir xil `refund: { naqd, karta }` mexanizmi). Mahsulotsiz (qo'lda
// kiritilgan eski qarz, is_manual_debt) sotuvlarda sale_items bo'lmaydi —
// bunday holda hech qanday tovar/pul harakati yo'q, shunchaki qarz
// kechiriladi.
// (Dastavka) To'lovni belgilash: kuryer pulni olib keldi (yoki mijoz
// nasiyaga oldi). Kutilayotgan summa naqd / karta / nasiya o'rtasida
// bo'linadi (aralash ham mumkin). Nasiya qismi bo'lsa — kimning qarzi
// ekanini (mijoz) ko'rsatish MAJBURIY. Shundan keyin sotuv oddiy sotuvga
// aylanadi: naqd/karta kassaga, nasiya mijoz qarziga qo'shiladi.
router.post('/:id/settle', authRequired, permRequired('sotuv'), (req, res) => {
  const data = readData();
  const sale = data.sales.find((s) => s.id == req.params.id);
  const result = settleSale(data, sale, {
    naqd: req.body?.paid_naqd,
    karta: req.body?.paid_karta,
    qr: req.body?.paid_qr,
    customerId: req.body?.customer_id,
    dueDate: req.body?.due_date,
    adjust: req.body?.adjust,
    byName: req.user?.full_name || "Noma'lum",
    can: (perm) => (req.user?.permissions || []).includes(perm),
  });
  if (result.error) return res.status(result.status || 400).json({ error: result.error });

  // (2026-12-13) Bot buyurtmasi (olib ketish): mijoz keldi, to'ladi — sotildi.
  if (result.sale.debt_amount > 0) noteDebtLimit(data, result.sale.customer_id, { what: `Chek #${result.sale.id}, nasiya ${money(result.sale.debt_amount)}`, by: req.user?.full_name });
  if (result.sale.bot_order_id) markBotOrderPaid(data, result.sale.bot_order_id);
  writeData(data);
  res.json({ success: true, sale: result.sale });
  // Dastavka yetkazildi va to'lov belgilandi — mijozga yakuniy hisob.
  if (result.sale.customer_id) notifyLater(() => notifyDelivery(result.sale.id, 'settled'));
});

// (2026-12-24) Chekni mijozga o'tkazish: sotilganda yozilmagan yoki adashib boshqasiga yozilgan.
router.post('/:id(\\d+)/customer', authRequired, permRequired('sotuv'), (req, res) => {
  const data = readData();
  const r = moveSale(data, req.params.id, req.body?.customer_id, req.user?.full_name || "Noma'lum");
  if (r.error) return res.status(r.status || 400).json({ error: r.error });
  writeData(data);
  res.json({ success: true, customer_name: r.to.full_name });
  notifyLater(() => notifySale(r.sale.id, { moved: true }));
  if (r.from) notifyLater(() => notifySaleMovedAway(r.sale.id, r.from.id));
});

// (2026-12-30) To'lov turini o'zgartirish. Kassadagi pul kamayishi mumkin, shuning uchun
// qaytarish kabi ruxsat so'raladi va egasiga xabar boradi.
router.post('/:id(\\d+)/payment', authRequired, permRequired('qaytarish'), (req, res) => {
  const data = readData();
  const by = req.user?.full_name || "Noma'lum";
  const r = changePayment(data, req.params.id, req.body || {}, { by, can: (p) => (req.user?.permissions || []).includes(p) });
  if (r.error) return res.status(r.status || 400).json({ error: r.error, ...(r.need_confirm ? { need_confirm: true } : {}) });
  if (r.more_debt) noteDebtLimit(data, r.sale.customer_id, { what: `Chek #${r.sale.id}, nasiya ${money(r.sale.debt_amount)}`, by });
  writeData(data);
  res.json({ success: true, before: r.before, after: r.after });
  notifyLater(() => notifyOwners(`✏️ Chek to'lovi o'zgartirildi\n\nChek #${r.sale.id}, ${money(r.sale.total_amount)}\nEdi: ${r.before}\nBo'ldi: ${r.after}${r.customer ? `\nMijoz: ${r.customer.full_name}` : ''}\nO'zgartirdi: ${by}`));
  if (r.sale.customer_id) notifyLater(() => notifySalePayment(r.sale.id));
});

router.post('/:id/close-debt', authRequired, permRequired('qarz_yopish'), (req, res) => {
  const data = readData();
  const sale = data.sales.find((s) => s.id == req.params.id);
  if (!sale) return res.status(404).json({ error: 'Sotuv topilmadi' });

  const remaining = Number(sale.debt_remaining ?? sale.debt_amount ?? 0);
  if (remaining <= 0) return res.status(400).json({ error: "Bu xariddan qarz qoldig'i yo'q" });

  const now = new Date().toISOString();
  const allItems = data.sale_items.filter((item) => item.sale_id == sale.id);

  if (allItems.length === 0) {
    sale.debt_remaining = 0;
    sale.debt_forgiven = remaining;
    sale.debt_closed_at = now;
    sale.debt_closed_by = req.user.id;
    sale.debt_resolution = 'forgiven';
    writeData(data);
    return res.json({ success: true, writtenOff: [], resolution: 'forgiven', refunded: { naqd: 0, karta: 0 } });
  }

  const itemConditions = (req.body && typeof req.body.itemConditions === 'object' && req.body.itemConditions) || {};
  const customerName = sale.customer_id ? data.customers.find((c) => c.id == sale.customer_id)?.full_name || null : null;

  // MUHIM: avval PUL hisob-kitobini (o'zgartirmasdan) tekshiramiz — DELETE
  // /:id dagi bilan bir xil sabab (yuqoridagi izohga qarang).
  const { returnedSubtotal, returnedCost } = computeItemsValue(data, allItems);
  const financials = computeReturnFinancials(sale, returnedSubtotal, returnedCost);
  const paidBefore = snapshotPaid(sale);

  const refundInput = (req.body && typeof req.body.refund === 'object' && req.body.refund) || {};
  const refund = { naqd: Math.max(0, Number(refundInput.naqd) || 0), karta: Math.max(0, Number(refundInput.karta) || 0) };
  const providedRefund = refund.naqd + refund.karta;

  if (financials.remainderNeedingRefund > 0 && Math.abs(providedRefund - financials.remainderNeedingRefund) > 1) {
    return res.status(400).json({
      error: `Mijoz bu xarid uchun allaqachon ${Math.round(financials.remainderNeedingRefund).toLocaleString('uz-UZ')} so'm to'lagan — mahsulot(lar) qaytarib olinayotgani uchun buni naqd/karta bo'yicha qanday qaytarib berganingizni ko'rsating.`,
      remainderNeedingRefund: financials.remainderNeedingRefund,
    });
  }

  const { writtenOff, returnedSummary, restockedCount, writtenOffCount } = processReturnItems(data, {
    saleItems: allItems,
    itemConditions,
    customerName,
    performedBy: req.user?.full_name,
    saleId: sale.id,
    now,
    restockNote: "Qarz yopildi — qoldiqqa qaytarildi",
    writeoffNote: 'Qarz yopildi — mahsulot yaroqsiz, hisobdan chiqarildi',
    writeoffReason: 'qarz_yopish',
  });

  const totalBeforeClose = Number(sale.total_amount || 0);
  const { refundNaqd, refundKarta } = applyReturnToSale(sale, financials, refund);
  // Sotuv yozuvidan (kirim tomonidan) qancha ayrilganini kassa hisobi uchun saqlaymiz.
  const removed = computeInflowRemoved(paidBefore, sale, false);

  data.sale_items = data.sale_items.filter((item) => item.sale_id != sale.id);
  refreshSaleCost(data, sale);

  if (refundNaqd > 0 || refundKarta > 0 || removed.naqd > 0 || removed.karta > 0) {
    const refundNote = `Chek #${sale.id}${customerName ? ' — ' + customerName : ''} qarzi yopildi, oldindan to'langan qism qaytarildi`;
    logRefundMovements(data, { refundNaqd, refundKarta, removed, note: refundNote, user: req.user, sale_id: sale.id });
  }

  sale.debt_remaining = 0;
  sale.debt_closed_at = now;
  sale.debt_closed_by = req.user.id;
  // (2026-12-09) Qarz yopilib, chekdagi HAMMA mol qaytgan bo'lsa — chek
  // "to'liq qaytarilgan" (oddiy qaytarishdagi kabi). Aks holda chekda
  // "qo'lda kiritilgan qarz" deb noto'g'ri ko'rinib, Qaytarish tugmasi qolardi.
  if (!sale.is_manual_debt && returnedSummary.length > 0) {
    sale.fully_returned = true;
    sale.fully_returned_at = now;
  }
  sale.debt_resolution = writtenOffCount > 0 && restockedCount > 0
    ? 'mixed'
    : writtenOffCount > 0
      ? 'writeoff'
      : restockedCount > 0
        ? 'restock'
        : 'forgiven';

  if (!Array.isArray(sale.return_history)) sale.return_history = [];
  sale.return_history.push({
    at: now,
    by: req.user?.full_name || null,
    kind: 'close_debt',
    items: returnedSummary,
    returnedValue: financials.returnedValue,
    discountShare: financials.discountShare,
    refund: { naqd: refundNaqd, karta: refundKarta },
    total_before: totalBeforeClose,
    total_after: Number(sale.total_amount || 0),
    from_debt: financials.amountFromDebt,
    from_pending: financials.amountFromPending,
  });

  writeData(data);
  res.json({ success: true, writtenOff, resolution: sale.debt_resolution, refunded: { naqd: refundNaqd, karta: refundKarta } });
  if (sale.customer_id) notifyLater(() => notifyReturn(sale.id));
});

export default router;
