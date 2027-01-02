import { cleanLimit, noteDebtLimit } from '../lib/limits.js';
import { addNotice } from '../lib/notices.js';
import { findWallet, recordTax } from '../lib/wallets.js';
import { anyPerm, CUSTOMERS } from '../lib/safety.js';
import { Router } from 'express';
import { readData, writeData, nextId } from '../db/store.js';
import { capFirst } from '../lib/textCase.js';
import { authRequired, roleRequired, permRequired, ensurePerm, ensureDateAllowed } from '../middleware/auth.js';
import { notifyLater, notifyPayment, notifyOldDebt, notifyOldDebtDeleted, unlinkCustomer, phoneKey, overdueDebtTemplate, sendOwnerMessage, isLinked, ensureShopAccess, setShopAccess, unlinkedDueDebts } from '../lib/customerBot.js';
import { allocateFifo } from '../lib/profit.js';
import { archivedTotals } from '../lib/yearArchive.js';

const router = Router();

// (yangi) Mijozning joriy qarzini endi har bir sotuvning debt_remaining
// (FIFO to'lovlar orqali yangilanib boruvchi, joriy qoldiq) maydonlari
// yig'indisi sifatida hisoblaymiz. Avvalgi usul (debt_amount yig'indisi
// minus debt_payments yig'indisi) "Qarzni yopish" (hisobdan chiqarish
// yoki mahsulotni qaytarib olish) orqali yopilgan qarzni hisobga
// olmasdi — chunki bunday yopilish debt_payments jadvaliga yozuv
// qo'shmaydi, faqat tegishli sotuvning debt_remaining'ini to'g'ridan-
// to'g'ri nolga tushiradi (sales.js /:id/close-debt).
function currentDebtFor(data, customerId) {
  return data.sales
    .filter((s) => s.customer_id == customerId)
    .reduce((sum, s) => sum + Number(s.debt_remaining ?? s.debt_amount ?? 0), 0);
}

// (1) Qarzning to'lov muddati — har bir qarzli sotuv (yoki qo'lda
// kiritilgan eski qarz) o'zining ixtiyoriy due_date maydoniga ega
// bo'lishi mumkin. Mijozlar ro'yxatida eng yaqin muddatni va
// "muddati o'tganmi" belgisini ko'rsatish uchun bu yerda hisoblaymiz —
// haqiqiy tekshiruv har doim sana-string solishtirish orqali (soat
// mintaqasi muammosidan qochish uchun sanalar doim "YYYY-MM-DD" holida
// saqlanadi).
function debtDueSummary(data, customerId) {
  const todayISO = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
  const dueSales = data.sales.filter(
    (s) => s.customer_id == customerId && Number(s.debt_remaining ?? s.debt_amount ?? 0) > 0 && s.due_date
  );
  if (dueSales.length === 0) return { nearest_due_date: null, overdue_debt: false };
  const sorted = dueSales.slice().sort((a, b) => (a.due_date < b.due_date ? -1 : 1));
  return { nearest_due_date: sorted[0].due_date, overdue_debt: sorted.some((s) => s.due_date < todayISO) };
}

// Mijozning umumiy xaridi (butun davr): haqiqiy sotuvlarning yakuniy
// summasi. Qaytarishlar sotuvning total_amount'ini allaqachon kamaytiradi,
// shuning uchun bu raqam qaytarilgan mol bilan birga to'g'ri kamayadi.
// Qo'lda kiritilgan eski qarz (mahsulotsiz) va to'lovi hali belgilanmagan
// dastavka bu yerga kirmaydi.
function totalPurchasesFor(data, customerId) {
  return data.sales
    .filter((s) => s.customer_id == customerId && !s.is_manual_debt && s.payment_status !== 'pending')
    .reduce((sum, s) => sum + Number(s.total_amount || 0), archivedTotals(data, customerId).total);
}

// Saralash uchun: oxirgi xarid sanasi, xaridlar soni va eng eski
// to'lanmagan qarz sanasi.
function purchaseDates(data, customerId) {
  let { last, count } = archivedTotals(data, customerId);
  let oldestDebt = null;
  for (const s of data.sales) {
    if (s.customer_id != customerId) continue;
    if (!s.is_manual_debt && s.payment_status !== 'pending') {
      count++;
      if (!last || s.created_at > last) last = s.created_at;
    }
    if (Number(s.debt_remaining ?? s.debt_amount ?? 0) > 0) {
      if (!oldestDebt || s.created_at < oldestDebt) oldestDebt = s.created_at;
    }
  }
  return { last_purchase_at: last, purchase_count: count, oldest_debt_at: oldestDebt };
}

function withDebt(data, c) {
  return {
    ...c,
    current_debt: currentDebtFor(data, c.id),
    total_purchases: totalPurchasesFor(data, c.id),
    ...purchaseDates(data, c.id),
    shop_open: c.shop_open === true,
    telegram_linked: c.telegram_chat_id != null && !c.telegram_blocked,
    ...debtDueSummary(data, c.id),
  };
}

router.get('/', authRequired, anyPerm(CUSTOMERS), (req, res) => {
  const data = readData();
  ensureShopAccess(data);
  // (yangi) "O'chirilgan" (is_deleted) mijozlar ham ro'yxatda ko'rsatiladi
  // (frontend ularni xiraroq va "O'chirilgan" belgisi bilan chizadi) —
  // shunda ularning avvalgi mavjudligi va tarixi ko'zdan yo'qolmaydi,
  // faqat ular bilan yangi ish (to'lov qabul qilish, eski qarz qo'shish)
  // qilib bo'lmaydi. Bazadan esa hech qachon fizik o'chirilmaydi.
  const rows = data.customers
    .map((c) => withDebt(data, c))
    .sort((a, b) => {
      if (!!a.is_deleted !== !!b.is_deleted) return a.is_deleted ? 1 : -1;
      return a.full_name.localeCompare(b.full_name);
    });
  res.json(rows);
});

// (2026-12-22) Botga ulanmagan, qarz muddati ertaga/bugun/o'tgan mijozlar.
router.get('/due-alerts', authRequired, permRequired('qarz_tolov'), (req, res) => {
  const rows = unlinkedDueDebts(readData());
  for (const r of rows) {
    addNotice(`📞 Qarz muddati ${r.late > 0 ? "o'tdi" : r.late === 0 ? 'bugun' : 'ertaga'}: ${r.name}${r.phone ? ` (${r.phone})` : ''}\nQarzi: ${Math.round(r.amount).toLocaleString('ru-RU')} so'm, muddati: ${r.due.split('-').reverse().join('.')}. Botga ulanmagan.`, { kind: 'qarz', key: `muddat:${r.customer_id}:${r.due}:${Math.sign(r.late)}` });
  }
  res.json({ rows });
});

// Onlayn magazin shu mijozga ochiq/yopiq.
router.put('/:id/shop', authRequired, permRequired('mijoz_tahrir'), async (req, res) => {
  const data = readData();
  const c = data.customers.find((x) => Number(x.id) === Number(req.params.id) && !x.is_deleted);
  if (!c) return res.status(404).json({ error: 'Mijoz topilmadi' });
  const sent = await setShopAccess(data, c, req.body?.open === true);
  return res.json({ success: true, open: c.shop_open, sent });
});

router.get('/:id', authRequired, anyPerm(CUSTOMERS), (req, res) => {
  const data = readData();
  const customer = data.customers.find((c) => c.id == req.params.id);
  if (!customer) return res.status(404).json({ error: 'Topilmadi' });
  const sales = data.sales
    .filter((s) => s.customer_id == req.params.id)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const payments = data.debt_payments
    .filter((p) => p.customer_id == req.params.id)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  res.json({ customer, sales, payments, archived: archivedTotals(data, req.params.id).count });
});

// (2026-12-08) Telefon qoidalari (birlashtirish YO'Q):
//  - raqam yozilsa, to'liq bo'lishi shart (kamida 9 raqam);
//  - bir raqam faqat bitta mijozda — Posway'da ikkinchi marta kiritib bo'lmaydi;
//  - mijoz avval BOTDAN kelgan bo'lsa (🤖 botdan) va siz Posway'da xuddi shu
//    raqam bilan "Yangi mijoz" qo'shsangiz — ikkinchi yozuv ochilmaydi: o'sha
//    yozuv olinadi va siz yozgan ism bilan qayta nomlanadi (bot ulanishi,
//    xaridlar, qarzlar saqlanadi).
function phoneDigits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function phoneProblem(data, phone, selfId = null) {
  const digits = phoneDigits(phone);
  if (!digits) return { key: '' };
  if (digits.length < 9) return { error: "Telefon raqam to'liq emas — kamida 9 ta raqam bo'lishi kerak (masalan 90 123 45 67)" };
  const key = phoneKey(phone);
  const owner = data.customers.find((c) => !c.is_deleted && c.id != selfId && phoneKey(c.phone) === key);
  return { key, owner: owner || null };
}

router.post('/', authRequired, permRequired('mijoz_tahrir'), (req, res) => {
  const { full_name, phone, note } = req.body;
  const limit = cleanLimit(req.body.debt_limit);
  if (!full_name || !String(full_name).trim()) return res.status(400).json({ error: 'Ism majburiy' });
  const data = readData();
  const check = phoneProblem(data, phone);
  if (check.error) return res.status(400).json({ error: check.error });
  if (check.owner) {
    const o = check.owner;
    if (o.source === 'telegram') {
      const previousName = o.full_name;
      o.full_name = capFirst(full_name);
      o.phone = String(phone).trim();
      if (note) o.note = note;
      if (limit) o.debt_limit = limit;
      o.source = 'posway';
      o.taken_over_from_bot_at = new Date().toISOString();
      o.bot_name = previousName;
      writeData(data);
      return res.json({ id: o.id, taken_over: true, previous_name: previousName });
    }
    return res.status(400).json({ error: `Bu raqam allaqachon «${o.full_name}» mijozida bor — ikkinchi marta qo'shib bo'lmaydi.` });
  }
  const id = nextId(data, 'customers');
  data.customers.push({ id, full_name: capFirst(full_name), phone: phone ? String(phone).trim() : '', note: note || '', ...(limit ? { debt_limit: limit } : {}), source: 'posway', created_at: new Date().toISOString() });
  writeData(data);
  res.json({ id });
});

router.put('/:id', authRequired, permRequired('mijoz_tahrir'), (req, res) => {
  const data = readData();
  const idx = data.customers.findIndex((c) => c.id == req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Topilmadi' });
  const { full_name, phone, note } = req.body;
  const limit = cleanLimit(req.body.debt_limit);
  if (!full_name || !String(full_name).trim()) return res.status(400).json({ error: 'Ism majburiy' });
  const check = phoneProblem(data, phone, data.customers[idx].id);
  if (check.error) return res.status(400).json({ error: check.error });
  if (check.owner) {
    return res.status(400).json({ error: `Bu raqam allaqachon «${check.owner.full_name}»${check.owner.source === 'telegram' ? ' (🤖 botdan)' : ''} mijozida bor — bitta raqam ikki mijozda bo'lishi mumkin emas.` });
  }
  const current = data.customers[idx];
  const newPhone = phone ? String(phone).trim() : '';
  if (phoneKey(newPhone) !== phoneKey(current.phone)) {
    if (!Array.isArray(current.phone_history)) current.phone_history = [];
    current.phone_history.push({ old: current.phone || '', new: newPhone, at: new Date().toISOString(), via: 'posway', by: req.user?.full_name || '' });
  }
  // Telefonni tahrirlash bot ulanishini UZMAYDI (telegram_* maydonlari o'zgarmaydi).
  data.customers[idx] = {
    ...current,
    full_name: capFirst(full_name),
    phone: newPhone,
    note: note || '',
    ...(limit === undefined ? {} : { debt_limit: limit }),
  };
  writeData(data);
  res.json({ success: true });
});

router.post('/:id/pay', authRequired, permRequired('qarz_tolov'), (req, res) => {
  const { note } = req.body;
  // (2026-12-08) Butun so'mda.
  const amount = Math.round(Number(req.body.amount) || 0);
  if (!amount || amount <= 0) return res.status(400).json({ error: "Summani to'g'ri kiriting" });
  const data = readData();
  const customerId = +req.params.id;
  // (2026-12-22) Qarzidan ko'p yozilsa, ortig'i kassaga tushib, hech qayerda
  // ko'rinmay qolardi (masalan bitta nol ortiqcha yozilsa).
  const debt = Math.round(currentDebtFor(data, customerId));
  if (amount > debt) return res.status(400).json({ error: debt > 0 ? `Mijozning qarzi ${debt.toLocaleString('ru-RU')} so'm. Undan ko'p yozib bo'lmaydi` : "Bu mijozning qarzi yo'q" });

  // (22) To'lovni mijozning eng eski qarzli sotuvidan boshlab (FIFO)
  // taqsimlaymiz, har bir sotuvning debt_remaining qoldig'ini kamaytirib —
  // shunda "kutilayotgan foyda" har doim aniq (faqat to'lanmagan marja
  // qismini) ko'rsatadi. (2026-12-08) Qaysi chekka qancha tushgani to'lov
  // yozuvining o'zida (allocations) saqlanadi — real foyda shu orqali aynan
  // o'sha chekning foyda ulushi bilan hisoblanadi (lib/profit.js).
  // (2026-12-29) Qarzni QR bilan to'ladi: payment_method = hisob kaliti ('xolis').
  const wallet = findWallet(data, req.body.payment_method)?.key || null;
  if (!wallet && !['naqd', 'karta', undefined, null, ''].includes(req.body.payment_method)) return res.status(400).json({ error: "Bunday to'lov turi yo'q. Sahifani yangilang." });
  const customerSales = data.sales.filter((s) => s.customer_id == customerId && Number(s.debt_remaining || 0) > 0);
  const { allocations, unallocated } = allocateFifo(customerSales, Number(amount));
  for (const a of allocations) {
    const sale = data.sales.find((s) => Number(s.id) === a.sale_id);
    sale.debt_remaining = Math.round((Number(sale.debt_remaining || 0) - a.amount) * 100) / 100;
  }

  const id = nextId(data, 'debt_payments');
  data.debt_payments.push({
    id,
    customer_id: customerId,
    amount,
    note: note || '',
    payment_method: wallet || req.body.payment_method === 'karta' ? 'karta' : 'naqd',
    ...(wallet ? { wallet } : {}),
    allocations,
    unallocated,
    created_at: new Date().toISOString(),
  });
  if (wallet) recordTax(data, { [wallet]: amount }, { payment_id: id, by: req.user?.full_name });

  writeData(data);
  res.json({ success: true });
  // Mijoz Telegram botga ulangan bo'lsa — to'lov haqida xabar.
  notifyLater(() => notifyPayment(id));
});

// Mijozni Telegram botdan uzish (masalan, raqam boshqa odamga o'tgan bo'lsa).
// (2026-12-21) Mijozga bot orqali xabar: tayyor matn (qarz muddati o'tgan) yoki
// o'z matningiz, rasm yoki video bilan. Fayl data URL (base64) bo'lib keladi.
router.get('/:id/telegram-message', authRequired, permRequired('mijoz_tahrir'), (req, res) => {
  const data = readData();
  const c = (data.customers || []).find((x) => x.id === Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Mijoz topilmadi' });
  res.json({ linked: isLinked(c), blocked: !!c.telegram_blocked, ...overdueDebtTemplate(data, c) });
});

router.post('/:id/telegram-message', authRequired, permRequired('mijoz_tahrir'), async (req, res) => {
  const data = readData();
  const c = (data.customers || []).find((x) => x.id === Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Mijoz topilmadi' });
  const text = String(req.body?.text || '').trim().slice(0, 4000);
  let media = null;
  const m = req.body?.media;
  if (m && m.data_url) {
    const match = String(m.data_url).match(/^data:([\w/+.-]+);base64,(.+)$/);
    if (!match) return res.status(400).json({ error: "Fayl noto'g'ri" });
    const mime = match[1];
    const kind = mime.startsWith('video/') ? 'video' : mime.startsWith('image/') ? 'photo' : null;
    if (!kind) return res.status(400).json({ error: 'Faqat rasm yoki video yuborish mumkin' });
    media = { kind, mime, buffer: Buffer.from(match[2], 'base64'), fileName: String(m.file_name || '').slice(0, 80) || undefined };
  }
  if (!text && !media) return res.status(400).json({ error: 'Matn yoki fayl kerak' });
  try {
    await sendOwnerMessage(c, { text, media });
    if (!Array.isArray(c.bot_messages)) c.bot_messages = [];
    c.bot_messages.push({ at: new Date().toISOString(), by: req.user?.full_name || '', text: text.slice(0, 300), media: media ? media.kind : null });
    if (c.bot_messages.length > 50) c.bot_messages = c.bot_messages.slice(-50);
    writeData(data);
    res.json({ success: true });
  } catch (err) {
    writeData(data); // bloklangan bo'lsa belgisi saqlansin
    res.status(400).json({ error: err.message || 'Xabar yuborilmadi' });
  }
});

router.post('/:id/telegram-unlink', authRequired, permRequired('mijoz_tahrir'), (req, res) => {
  const data = readData();
  const customer = data.customers.find((c) => c.id == req.params.id);
  if (!customer) return res.status(404).json({ error: 'Mijoz topilmadi' });
  unlinkCustomer(customer);
  writeData(data);
  res.json({ success: true });
});

// (30) Ilovadan oldingi eski qarzlarni qo'lda kiritish. Bu haqiqiy sotuv
// emas, shuning uchun "sintetik" (mahsulotsiz) sotuv yozuvi sifatida
// yaratiladi: margin=0 va cost_amount=0 — ya'ni bu qarz hech qachon
// "kutilayotgan foyda"ga qo'shilmaydi (chunki tan narxi noma'lum, uni
// taxmin qilish xato hisobotga olib kelishi mumkin). Faqat qarz sifatida
// kuzatiladi, to'langanda esa oddiy naqt/karta tushumi hisoblanadi.
// `date` maydoni orqali eski sana tanlanishi mumkin, shunda bu "Jami
// savdo" statistikasida noto'g'ri ravishda "bugungi savdo" bo'lib
// ko'rinmaydi.
router.post('/:id/old-debt', authRequired, permRequired('eski_qarz'), (req, res) => {
  const { note, date, due_date } = req.body;
  const amount = Math.round(Number(req.body.amount) || 0);
  if (!amount || amount <= 0) return res.status(400).json({ error: "Summani to'g'ri kiriting" });
  // (2026-12-08) Sana tekshiruvi — 31.12.1999 kabi xato sana yozilib qolmasin.
  if (date) {
    const t = Date.parse(date);
    if (!Number.isFinite(t) || t < Date.parse('2015-01-01') || t > Date.now() + 86400000) {
      return res.status(400).json({ error: "Qarz sanasi noto'g'ri — 2015-yildan bugungacha bo'lgan sana tanlang" });
    }
  }
  if (due_date) {
    const t = Date.parse(due_date);
    if (!Number.isFinite(t) || t < Date.parse('2015-01-01') || t > Date.now() + 3 * 365 * 86400000) {
      return res.status(400).json({ error: "To'lov muddati noto'g'ri — 3 yildan uzoq bo'lmasin" });
    }
  }
  if (!ensureDateAllowed(req, res, date)) return;
  const data = readData();
  const customerId = +req.params.id;
  const customer = data.customers.find((c) => c.id === customerId);
  if (!customer) return res.status(404).json({ error: 'Mijoz topilmadi' });

  const created_at = date ? new Date(date).toISOString() : new Date().toISOString();
  const saleId = nextId(data, 'sales');
  data.sales.push({
    id: saleId,
    customer_id: customerId,
    user_id: req.user.id,
    subtotal_amount: Number(amount),
    discount_type: null,
    discount_value: 0,
    discount_amount: 0,
    total_amount: Number(amount),
    paid_amount: 0,
    debt_amount: Number(amount),
    debt_remaining: Number(amount),
    cost_amount: 0,
    margin: 0,
    is_manual_debt: true,
    note: note || "Ilovadan oldingi eski qarz",
    payment_type: 'qarz',
    // (1) Qarz to'lov muddati — ixtiyoriy, "YYYY-MM-DD" ko'rinishida saqlanadi.
    due_date: due_date ? String(due_date).slice(0, 10) : null,
    created_at,
  });
  noteDebtLimit(data, customerId, { what: "Eski qarz qo'shildi", by: req.user?.full_name });
  writeData(data);
  res.json({ success: true, id: saleId });
  // (2026-12-08) Mijoz botga ulangan bo'lsa — eski qarzi yozilgani haqida xabar.
  notifyLater(() => notifyOldDebt(saleId));
});

// (2026-12-08) Xato kiritilgan eski qarzni o'chirish — faqat undan HECH
// NARSA to'lanmagan bo'lsa. Iz qoladi (meta.deleted_old_debts) — umumiy
// hisobotda ko'rinadi. Botga ulangan mijozga xabar boradi.
router.delete('/:id/old-debt/:saleId', authRequired, permRequired('eski_qarz'), (req, res) => {
  const data = readData();
  const sale = data.sales.find((s) => s.id == req.params.saleId && s.customer_id == req.params.id);
  if (!sale || !sale.is_manual_debt) return res.status(404).json({ error: 'Eski qarz yozuvi topilmadi' });
  const remaining = Number(sale.debt_remaining ?? sale.debt_amount ?? 0);
  const paidIntoIt = (data.debt_payments || []).some((p) => Array.isArray(p.allocations) && p.allocations.some((a) => Number(a.sale_id) === Number(sale.id)));
  if (sale.debt_closed_at || remaining < Number(sale.total_amount || 0) - 0.5 || paidIntoIt) {
    return res.status(400).json({ error: "Bu eski qarzdan to'lov qilingan — o'chirib bo'lmaydi. Kerak bo'lsa «Qarzni yopish» qiling." });
  }
  data.sales = data.sales.filter((s) => s !== sale);
  if (!data.meta) data.meta = {};
  if (!Array.isArray(data.meta.deleted_old_debts)) data.meta.deleted_old_debts = [];
  const record = { ...sale, deleted_at: new Date().toISOString(), deleted_by: req.user?.full_name || '' };
  data.meta.deleted_old_debts.push(record);
  writeData(data);
  res.json({ success: true });
  notifyLater(() => notifyOldDebtDeleted(record));
});

// (1) Har qanday qarzli sotuv (oddiy xarid ham, qo'lda kiritilgan eski
// qarz ham) uchun to'lov muddatini keyinroq belgilash/o'zgartirish/
// tozalash. Faqat shu mijozga tegishli sotuvga ta'sir qilishini
// tekshiramiz (boshqa mijozning sotuvini tasodifan o'zgartirmaslik uchun).
router.put('/:id/sales/:saleId/due-date', authRequired, permRequired('mijoz_tahrir'), (req, res) => {
  const data = readData();
  const customerId = +req.params.id;
  const saleId = +req.params.saleId;
  const sale = data.sales.find((s) => s.id == saleId && s.customer_id == customerId);
  if (!sale) return res.status(404).json({ error: 'Qarz yozuvi topilmadi' });
  const { due_date } = req.body;
  sale.due_date = due_date ? String(due_date).slice(0, 10) : null;
  writeData(data);
  res.json({ success: true });
});

// (yangi) Mijozni o'chirish endi haqiqiy sotuv tarixini hech qachon
// yo'q qilmaydi. Agar qarzi bo'lsa — o'chirish taqiqlanadi (avval qarz
// to'liq yopilishi yoki hisobdan chiqarilishi kerak). Qarzi yo'q bo'lsa —
// yozuv bazadan o'chirilmaydi, faqat is_deleted=true qilib "yashiriladi":
// shu orqali barcha eski sotuvlari, chek tafsilotlari va Hisobotlar/foyda
// hisob-kitoblari o'zgarmay qoladi, faqat mijoz faol ro'yxatdan chiqib
// ketadi (avval bu yerda hammasi — hatto to'liq to'langan eski xaridlar
// ham — butunlay va qaytarib bo'lmaydigan tarzda o'chirilardi).
router.delete('/:id', authRequired, permRequired('qarz_yopish'), (req, res) => {
  const data = readData();
  const customerId = Number(req.params.id);
  const customer = data.customers.find((c) => c.id === customerId);
  if (!customer) return res.status(404).json({ error: 'Mijoz topilmadi' });

  const debt = currentDebtFor(data, customerId);
  if (debt > 0) {
    return res.status(400).json({
      error: `Bu mijozning ${Math.round(debt).toLocaleString('uz-UZ')} so'm qarzi bor — avval to'liq to'lov qabul qiling yoki "Tarix" oynasida har bir qarzli xarid uchun "Qarzni yopish" orqali (mahsulotni qoldiqqa qaytarish yoki hisobdan chiqarish) qarzni yoping, keyin o'chirishingiz mumkin.`,
    });
  }

  customer.is_deleted = true;
  customer.deleted_at = new Date().toISOString();

  writeData(data);
  res.json({ success: true });
});

// (yangi) Xato bosilgan yoki fikr o'zgargan "o'chirish"ni bekor qilish —
// mijozni qayta faollashtiradi, hech qanday tarix o'zgarmagan edi.
router.post('/:id/restore', authRequired, permRequired('qarz_yopish'), (req, res) => {
  const data = readData();
  const customer = data.customers.find((c) => c.id == req.params.id);
  if (!customer) return res.status(404).json({ error: 'Mijoz topilmadi' });
  customer.is_deleted = false;
  customer.deleted_at = null;
  writeData(data);
  res.json({ success: true });
});

export default router;
