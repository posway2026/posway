// ---------------------------------------------------------------------
// UMUMIY (TO'LIQ) HISOBOT — MA'LUMOTLARNI YIG'ISH VA TEKSHIRISH.
//
// Posway ishlatila boshlangan kundan BUGUNGACHA hamma narsa: har bir
// mahsulotning to'liq harakat tarixi, qarzdor mijozlarning har bir xaridi va
// har bir to'lovi, ta'minotchilar, kassa. PDF (lib/fullReportPdf.js) faqat
// shu yerdagi tayyor raqamlarni chizadi — o'zi hech narsa hisoblamaydi.
//
// ENG MUHIMI — TEKSHIRUVLAR (checks): har bir asosiy raqam ikki xil yo'l
// bilan hisoblanib, bir-biriga solishtiriladi. Mos kelmasa, hisobotning
// boshida qizil bilan aniq summasi va sababi ko'rsatiladi — hech qanday
// farq jimgina yashirilib qolmaydi.
//
// Bu fayl hech narsani O'ZGARTIRMAYDI — faqat o'qiydi.
// ---------------------------------------------------------------------

import { cardParts, walletBalances, walletName } from './wallets.js';
import { saleSplit } from './returns.js';
import { computeShopSnapshot, TASHKENT_OFFSET_MS } from './snapshot.js';
import { computeCashPosition, refundNetting, isRefundMovement, movementText } from './cashbook.js';
import { getStock } from './locations.js';
import { avgCost, layersValue } from './costLayers.js';
import { computeProfit } from './profit.js';
import { allLosses } from './stockLosses.js';

const EPS = 0.01;
const num = (v) => Number(v || 0) || 0;
const r6 = (v) => Math.round(num(v) * 1e6) / 1e6; // miqdorlar uchun (bo'lakli kirim tiyin kabi yaxlitlanmasin)
const r2 = (v) => Math.round(num(v) * 100) / 100;
const time = (d) => new Date(d || 0).getTime() || 0;
const byDate = (field) => (a, b) => time(a[field]) - time(b[field]) || num(a.id) - num(b.id);

export function localDateTime(iso) {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + TASHKENT_OFFSET_MS);
  if (Number.isNaN(d.getTime())) return '';
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

export const MOVEMENT_LABELS = {
  kirim: 'Kirim',
  sotuv: 'Sotuv',
  qaytarish: 'Qaytarish',
  hisobdan_chiqarish: 'Yaroqsiz (hisobdan chiqarildi)',
  tuzatish: 'Tuzatish',
  kirim_bekor: 'Kirim bekor qilindi',
  kochirish: "Ko'chirish (joydan joyga)",
  filialga: "Boshqa filialga jo'natildi",
  filialdan: 'Boshqa filialdan keldi',
  birlashtirish: "Bittasiga qo'shildi (bir xil mahsulot)",
  razbor: 'Razbor (komplekt qismlarga ajratildi)',
  yigish: "Yig'ildi (qismlardan komplekt / kombo)",
  taminotchiga: "Ta'minotchiga qaytarildi",
  yaroqsiz: 'Yaroqsiz (sanashda chiqarildi)',
  yoqotildi: "Yo'qolgan (sanashda topilmadi)",
  topildi: "Yo'qolgan mahsulot topildi",
};

// Ta'minotchi bo'yicha qarz — routes/supplierDebts.js'dagi summarize() bilan
// AYNAN bir xil qoida (naqd/karta kirim qarz hisoblanmaydi, bekor qilingan
// to'lovlar hisobga olinmaydi).
function supplierSummary(data) {
  const debts = data.supplier_debts || [];
  const allPayments = data.supplier_debt_payments || [];
  const payments = allPayments.filter((p) => !p.cancelled);
  const isDebtBearing = (e) => e.payment_type !== 'naqd' && e.payment_type !== 'karta';
  const names = new Set([...debts.map((d) => d.supplier_name), ...allPayments.map((p) => p.supplier_name)]);
  return [...names].filter(Boolean).sort((a, b) => a.localeCompare(b)).map((name) => {
    const entries = debts.filter((d) => d.supplier_name === name).sort(byDate('created_at'));
    const pays = allPayments.filter((p) => p.supplier_name === name).sort(byDate('created_at'));
    const totalPurchased = entries.reduce((s, d) => s + num(d.amount), 0);
    const totalDebt = entries.filter(isDebtBearing).reduce((s, d) => s + num(d.amount), 0);
    const totalPaid = payments.filter((p) => p.supplier_name === name).reduce((s, p) => s + num(p.amount), 0);
    return { name, entries, payments: pays, totalPurchased, totalDebt, totalPaid, balance: totalDebt - totalPaid };
  });
}

export function buildFullReport(data) {
  const checks = [];
  const addCheck = (title, expected, actual, explainIfBad = '') => {
    const diff = r2(num(actual) - num(expected));
    checks.push({ title, expected: r2(expected), actual: r2(actual), diff, ok: Math.abs(diff) < EPS, note: Math.abs(diff) < EPS ? '' : explainIfBad });
  };

  const products = data.products || [];
  const reportLocations = (data.locations || []).filter((l) => !l.is_archived || products.some((p) => getStock(p, l.id) > 0));
  const sales = data.sales || [];
  const saleItems = data.sale_items || [];
  const customers = data.customers || [];
  const debtPayments = data.debt_payments || [];
  const cashMovements = data.cash_movements || [];
  // Yozilgan tartibda (id): internetsiz chek sanasi oldin, lekin qoldiqqa keyin tushadi.
  const movements = (data.stock_movements || []).slice().sort((a, b) => num(a.id) - num(b.id));
  const writeoffs = data.stock_writeoffs || [];
  const users = data.users || [];

  const snapshot = computeShopSnapshot(data);
  const cash = computeCashPosition(data);

  // Hisobot davri: eng birinchi yozuvdan hozirgacha.
  const allDates = [
    ...sales.map((s) => s.created_at), ...movements.map((m) => m.created_at),
    ...products.map((p) => p.created_at), ...cashMovements.map((m) => m.created_at || m.date_time),
    ...debtPayments.map((p) => p.created_at), ...(data.supplier_debts || []).map((d) => d.created_at),
  ].filter(Boolean).map(time).filter((t) => t > 0);
  const periodStart = allDates.length ? new Date(Math.min(...allDates)).toISOString() : null;

  // ---------------- MAHSULOTLAR ----------------
  const movementsByProduct = new Map();
  for (const m of movements) {
    const key = String(m.product_id);
    if (!movementsByProduct.has(key)) movementsByProduct.set(key, []);
    movementsByProduct.get(key).push(m);
  }

  const productRows = [];
  let stockBreaks = 0;
  for (const p of products.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))) {
    const list = movementsByProduct.get(String(p.id)) || [];
    if (p.is_deleted && list.length === 0 && Math.abs(num(p.quantity)) < EPS) continue;

    const qty = num(p.quantity);
    // Boshlang'ich qoldiq — jurnalning BIRINCHI yozuvi aytgan holat (o'sha
    // yozuvdan oldin qancha bo'lgani). Shunda keyinroq jurnalsiz o'zgarish
    // bo'lsa, u boshlang'ich qoldiqqa "yashirinib" ketmaydi, balki aynan
    // sodir bo'lgan joyida qizil bilan ko'rinadi.
    const first = list[0];
    const opening = first && first.balance_after != null
      ? r6(num(first.balance_after) - num(first.quantity_delta))
      : r6(qty - list.reduce((s, m) => s + num(m.quantity_delta), 0));

    // Har bir qadamda yurgan qoldiq (running) va jurnalga yozilgan qoldiq
    // (balance_after) solishtiriladi. Farq — jurnaldan tashqarida qoldiq
    // o'zgargan joy (masalan jurnal yuritilishidan oldingi davr).
    let running = opening;
    const history = [];
    if (Math.abs(opening) >= EPS) {
      history.push({ kind: 'opening', at: list[0]?.created_at || p.created_at, label: "Boshlang'ich qoldiq (harakatlar jurnali yuritilishidan oldin)", delta: opening, balance: opening });
    }
    let breaks = 0;
    const totals = { kirimQty: 0, kirimSum: 0, sotuvQty: 0, sotuvSum: 0, qaytQty: 0, yaroqsizQty: 0, yaroqsizSum: 0, tuzatishQty: 0, bekorQty: 0, yoqolganQty: 0, yoqolganSum: 0, topildiQty: 0 };
    for (const m of list) {
      const delta = num(m.quantity_delta);
      running = r6(running + delta);
      const recorded = m.balance_after == null ? null : r6(m.balance_after);
      const mismatch = recorded != null && Math.abs(recorded - running) >= EPS;
      if (mismatch) { breaks++; running = recorded; }
      let wQty = 0;
      if (m.type === 'hisobdan_chiqarish') {
        const w = writeoffs.find((x) => String(x.id) === String(m.source_id));
        wQty = w ? num(w.quantity) : 0;
        totals.yaroqsizQty += wQty;
        totals.yaroqsizSum += w ? num(w.total_cost) : 0;
      }
      if (m.type === 'kirim') { totals.kirimQty += delta; totals.kirimSum += delta * num(m.unit_cost); }
      if (m.type === 'sotuv') { totals.sotuvQty += -delta; totals.sotuvSum += -delta * num(m.unit_price); }
      if (m.type === 'qaytarish') totals.qaytQty += delta;
      if (m.type === 'tuzatish') totals.tuzatishQty += delta;
      if (m.type === 'kirim_bekor') totals.bekorQty += delta;
      // (2026-12-10) Qoldiqni tuzatish: yaroqsiz / yo'qolgan / topildi.
      if (m.type === 'yaroqsiz') { totals.yaroqsizQty += -delta; totals.yaroqsizSum += -delta * num(m.unit_cost); }
      if (m.type === 'yoqotildi') { totals.yoqolganQty += -delta; totals.yoqolganSum += -delta * num(m.unit_cost); }
      if (m.type === 'topildi') { totals.topildiQty += delta; totals.yoqolganSum -= delta * num(m.unit_cost); }
      history.push({
        kind: 'move', at: m.created_at, type: m.type, label: MOVEMENT_LABELS[m.type] || m.type,
        delta, writeoffQty: wQty, balance: running, mismatch,
        unit_cost: m.unit_cost, unit_price: m.unit_price,
        who: m.supplier_name || m.customer_name || '', payment: m.payment_type || '',
        location: m.location_name || '',
        by: m.performed_by || '', note: m.note || '', source: m.source_type === 'sale' && m.source_id ? `Chek #${m.source_id}` : '',
      });
    }
    const tail = r2(qty - running);
    if (Math.abs(tail) >= EPS) breaks++;
    stockBreaks += breaks;

    productRows.push({
      id: p.id, name: p.name || '', brand: p.brand || '', part_type: p.part_type || '', unit: p.unit || 'dona',
      deleted: !!p.is_deleted, quantity: qty, cost: Math.round(avgCost(p) * 100) / 100, price: num(p.sale_price),
      stockCostValue: layersValue(p), avgCost: avgCost(p), stockSaleValue: qty * num(p.sale_price),
      opening, history, totals, breaks, tailDiff: tail,
      // Joylar (do'kon/ombor) bo'yicha hozirgi qoldiq.
      byLocation: reportLocations.map((l) => ({ id: l.id, name: l.name, quantity: getStock(p, l.id) })),
    });
  }

  const activeRows = productRows.filter((r) => !r.deleted);
  // Joylar: har bir joydagi jami birlik va qiymat; hamda har bir mahsulotda
  // joylar yig'indisi = jami qoldiq ekanini tekshirish.
  const locationTotals = reportLocations.map((l) => {
    let units = 0; let costValue = 0; let saleValue = 0; let types = 0;
    for (const r of activeRows) {
      const q = r.byLocation.find((b) => b.id === l.id)?.quantity || 0;
      if (q > 0) types++;
      units += q; costValue += q * r.avgCost; saleValue += q * r.price;
    }
    return { id: l.id, name: l.name, type: l.type, productTypes: types, unitCount: r6(units), stockCostValue: costValue, stockSaleValue: saleValue };
  });
  const locationMismatches = productRows.filter((r) => Math.abs(r2(r.byLocation.reduce((a, b) => a + b.quantity, 0)) - r.quantity) >= EPS).length;
  const stockCostValue = activeRows.reduce((s, r) => s + r.stockCostValue, 0);
  const stockSaleValue = activeRows.reduce((s, r) => s + r.stockSaleValue, 0);
  const unitCountFromRows = activeRows.reduce((s, r) => s + r.quantity, 0);
  addCheck("Ombordagi jami birlik soni (Bosh sahifa bilan)", snapshot.productUnitCount, unitCountFromRows);
  addCheck("Joylar bo'yicha qoldiqlar yig'indisi = jami qoldiq", unitCountFromRows, locationTotals.reduce((a, l) => a + l.unitCount, 0));
  checks.push({
    title: "Har bir mahsulot: joylardagi qoldiqlar yig'indisi = jami qoldig'i",
    ok: locationMismatches === 0, expected: 0, actual: locationMismatches, diff: locationMismatches, count: true,
    note: locationMismatches === 0 ? '' : `${locationMismatches} ta mahsulotda joylar yig'indisi jami qoldiqqa teng emas.`,
  });
  checks.push({
    title: "Har bir mahsulot qoldig'i harakatlar jurnaliga mos",
    ok: stockBreaks === 0, expected: 0, actual: stockBreaks, diff: stockBreaks, count: true,
    note: stockBreaks === 0 ? '' : `${stockBreaks} joyda qoldiq jurnaldan tashqarida o'zgargan — mahsulot tarixida "!" belgisi bilan ko'rsatilgan.`,
  });

  // ---------------- SOTUVLAR ----------------
  const customerName = (id) => customers.find((c) => String(c.id) === String(id))?.full_name || '';
  const userName = (id) => users.find((u) => String(u.id) === String(id))?.full_name || '';
  const itemsBySale = new Map();
  for (const it of saleItems) {
    const k = String(it.sale_id);
    if (!itemsBySale.has(k)) itemsBySale.set(k, []);
    itemsBySale.get(k).push(it);
  }

  let badSales = 0;
  const saleRows = sales.slice().sort(byDate('created_at')).map((s) => {
    const items = itemsBySale.get(String(s.id)) || [];
    const total = num(s.total_amount);
    const split = saleSplit(s);
    // Har bir chek: jami = naqd + karta + qarz (+ dastavkada to'lov kutilayotgan summa) bo'lishi kerak.
    const splitOk = split.ok; // qaytarilgan pul hisobga olinadi (lib/returns.js)
    if (!splitOk) badSales++;
    return {
      id: s.id, at: s.created_at, customer: customerName(s.customer_id), customer_id: s.customer_id, seller: userName(s.user_id),
      manual: !!s.is_manual_debt, note: s.note || '',
      subtotal: num(s.subtotal_amount), discount: num(s.discount_amount), total,
      naqd: num(s.paid_naqd), karta: num(s.paid_karta), parts: cardParts(data, s), debt: num(s.debt_amount), debtRemaining: num(s.debt_remaining ?? s.debt_amount),
      pending: num(s.pending_amount), delivery: s.delivery || null, settledAt: s.settled_at || '',
      dueDate: s.due_date || '', closedAt: s.debt_closed_at || '', resolution: s.debt_resolution || '',
      returns: Array.isArray(s.return_history) ? s.return_history : [],
      items: items.map((it) => ({
        name: it.product_name || '', qty: num(it.display_quantity ?? it.quantity), unit: it.display_unit || it.unit || 'dona',
        price: num(it.display_unit_price ?? it.unit_price), total: num(it.total_price),
      })),
      splitOk, refundExtra: split.ok && split.extra >= 1 ? split.extra : 0,
    };
  });
  checks.push({
    title: "Har bir chek: jami = naqd + karta + qarz (+ kutilayotgan)",
    ok: badSales === 0, expected: 0, actual: badSales, diff: badSales, count: true,
    note: badSales === 0 ? '' : `${badSales} ta chekda mos emas — sotuvlar jurnalida "!" bilan belgilangan.`,
  });

  // ---------------- MIJOZLAR / QARZLAR ----------------
  const customerRows = customers.map((c) => {
    const cSales = saleRows.filter((s) => String(s.customer_id) === String(c.id));
    const cPays = debtPayments.filter((p) => String(p.customer_id) === String(c.id)).sort(byDate('created_at'));
    const debtGiven = cSales.reduce((s, x) => s + x.debt, 0);
    const paid = cPays.reduce((s, p) => s + num(p.amount), 0);
    const current = cSales.reduce((s, x) => s + x.debtRemaining, 0);
    // Qarzga berilgan − to'langan − hozirgi qoldiq. Nol bo'lmasa: qarz
    // kechirilgan/yopilgan (manfiy emas) yoki mijoz ortiqcha to'lagan.
    const unexplained = r2(debtGiven - paid - current);
    return {
      id: c.id, name: c.full_name || '', phone: c.phone || '', deleted: !!c.is_deleted,
      sales: cSales, payments: cPays.map((p) => ({ at: p.created_at, amount: num(p.amount), method: p.wallet ? walletName(data, p.wallet) : p.payment_method || 'naqd', note: p.note || '' })),
      totalBought: cSales.reduce((s, x) => s + x.total, 0), debtGiven, paid, current, unexplained,
      closedSales: cSales.filter((s) => s.closedAt),
    };
  }).filter((c) => c.sales.length > 0 || c.payments.length > 0)
    .sort((a, b) => b.current - a.current || a.name.localeCompare(b.name));

  const totalDebtFromCustomers = customerRows.reduce((s, c) => s + c.current, 0);
  const anonymousDebt = saleRows.filter((s) => !s.customer_id).reduce((s, x) => s + x.debtRemaining, 0);
  addCheck("Mijozlar qarzi jami (Bosh sahifa bilan)", snapshot.totalDebt, totalDebtFromCustomers + anonymousDebt,
    'Mijozga bog\'lanmagan qarzli chek bor.');

  // ---------------- KASSA ----------------
  const sumBy = (arr, fn) => arr.reduce((s, x) => s + num(fn(x)), 0);
  const supplierPaysActive = (data.supplier_debt_payments || []).filter((p) => !p.cancelled);
  const method = (x) => x.payment_method || 'naqd';
  // (2026-12-29) `wallet` — QR hisob (Paynet Xolis...): karta qatorlariga kirmaydi.
  const walletKeys = Object.keys(walletBalances(data));
  const qrSum = (s) => Object.values(s.qr || {}).reduce((a, x) => a + num(x), 0);
  const cashLines = (m) => {
    const isK = m === 'karta';
    // 'qaytarish' — ta'minotchiga qaytgan mol: qarz kamayadi, kassaga tegmaydi.
    const pick = (x) => (isK ? method(x) === 'karta' && !x.wallet : method(x) !== 'karta' && method(x) !== 'qaytarish');
    const lines = [
      { label: 'Sotuvlarda olingan', amount: sumBy(sales, (s) => (isK ? num(s.paid_karta) - qrSum(s) : s.paid_naqd)) },
      { label: "Mijozlarning qarz to'lovlari", amount: sumBy(debtPayments.filter(pick), (p) => p.amount) },
    ];
    const cats = {};
    for (const cm of cashMovements.filter(pick)) {
      const net = num(cm.amount) - (isRefundMovement(cm) ? num(refundNetting(cm)[isK ? 'karta' : 'naqd']) : 0);
      if (Math.abs(net) < EPS) continue;
      const cat = cm.category || 'Boshqa';
      cats[cat] = (cats[cat] || 0) + net;
    }
    // Qaytarishda naqd/karta usuli boshqacha bo'lgan holatlar (kam uchraydi).
    for (const cm of cashMovements.filter((x) => !pick(x) && !x.wallet && isRefundMovement(x))) {
      const net = -num(refundNetting(cm)[isK ? 'karta' : 'naqd']);
      if (Math.abs(net) >= EPS) cats[cm.category] = (cats[cm.category] || 0) + net;
    }
    for (const [cat, amt] of Object.entries(cats)) lines.push({ label: cat, amount: -amt });
    lines.push({ label: "Ta'minotchilarga to'lovlar", amount: -sumBy(supplierPaysActive.filter((p) => pick(p) && !p.return_id), (p) => p.amount) });
    lines.push({ label: "Ta'minotchi qaytargan pul (mahsulot qaytarildi)", amount: -sumBy(supplierPaysActive.filter((p) => pick(p) && p.return_id), (p) => p.amount) });
    // Kassa tuzatishlari (boshlang'ich kassa va sanash bo'yicha tenglash).
    // Tuzatish yozuvlarida usul `method` maydonida saqlanadi (`payment_method` emas).
    const adj = (data.cash_adjustments || []).filter((a) => (isK ? a.method === 'karta' && !a.wallet : (a.method || 'naqd') !== 'karta'));
    if (isK) for (const k of walletKeys) lines.push({ label: `${walletName(data, k)} hisobidan o'tkazildi`, amount: sumBy(cashMovements.filter((x) => x.wallet === k), (x) => x.transfer?.net) });
    lines.push({ label: "Boshlang'ich kassa", amount: sumBy(adj.filter((a) => a.kind === 'boshlangich'), (a) => a.amount) });
    lines.push({ label: "Kassa tuzatish (sanash bo'yicha)", amount: sumBy(adj.filter((a) => a.kind !== 'boshlangich'), (a) => a.amount) });
    return lines.filter((l) => Math.abs(l.amount) >= EPS);
  };
  const walletLines = (key) => {
    const mine = cashMovements.filter((x) => x.wallet === key);
    const cats = {};
    for (const x of mine) cats[x.category || 'Boshqa'] = (cats[x.category || 'Boshqa'] || 0) + num(x.amount);
    return [
      { label: 'Sotuvlarda olingan', amount: sumBy(sales, (s) => s.qr?.[key]) },
      { label: "Mijozlarning qarz to'lovlari", amount: sumBy(debtPayments.filter((p) => p.wallet === key), (p) => p.amount) },
      ...Object.entries(cats).map(([label, a]) => ({ label, amount: -a })),
      { label: "Kartaga o'tkazildi", amount: -sumBy(mine, (x) => x.transfer?.net) },
      { label: "Kassa tuzatish (sanash bo'yicha)", amount: sumBy((data.cash_adjustments || []).filter((a) => a.wallet === key), (a) => a.amount) },
    ].filter((l) => Math.abs(l.amount) >= EPS);
  };
  const naqdLines = cashLines('naqd');
  const kartaLines = cashLines('karta');
  // (2026-12-08) Tiyinli (kasr) summa — hamma pul butun so'mda bo'lishi kerak.
  {
    const frac = (v) => Math.abs(num(v) - Math.round(num(v))) > 0.001;
    const fracSales = sales.filter((s) => ['total_amount', 'paid_naqd', 'paid_karta', 'debt_amount', 'debt_remaining', 'pending_amount'].some((k) => frac(s[k])));
    checks.push({
      title: "Tiyinli (kasr) summa bor cheklar",
      ok: fracSales.length === 0, expected: 0, actual: fracSales.length, diff: fracSales.length, count: true,
      note: fracSales.length === 0 ? '' : `Cheklar: ${fracSales.map((s) => '#' + s.id).join(', ')} — eski chegirma/qaytarishdan qolgan tiyinlar.`,
    });
  }
  // (2026-12-08) Foyda: real (butun davr) + kutilayotgan = jami foyda (savdo − tan narx).
  {
    const pr = computeProfit(data);
    addCheck("Foyda: real + kutilayotgan = jami foyda (savdo − tan narx)", Math.round(pr.totalMarginAll), Math.round(pr.totalMarginAll + pr.checkDiff),
      "Qaysidir chekda pul tushishi va qarz qoldig'i bir-biriga mos emas.");
  }
  addCheck('Kassadagi naqd: qatorlar yig\'indisi = Bosh sahifa', snapshot.cashOnHand, naqdLines.reduce((s, l) => s + l.amount, 0));
  addCheck('Kartadagi pul: qatorlar yig\'indisi = Bosh sahifa', snapshot.cardOnHand, kartaLines.reduce((s, l) => s + l.amount, 0));
  const wallets = snapshot.wallets.map((w) => ({ key: w.key, name: w.name, amount: w.amount, lines: walletLines(w.key) }));
  for (const w of wallets) addCheck(`${w.name}: qatorlar yig'indisi = Bosh sahifa`, w.amount, w.lines.reduce((s, l) => s + l.amount, 0));

  // ---------------- YO'QOTISHLAR (2026-12-10) ----------------
  // Yaroqsiz va yo'qolgan tovar — faqat ombor qiymatidan (tan narxda)
  // chiqadi; savdo, kassa va foydaga ta'sir qilmaydi.
  const losses = allLosses(data);
  const lossTotals = {
    yaroqsizQty: 0, yaroqsizSum: 0, yoqolganQty: 0, yoqolganSum: 0, topildiQty: 0, topildiSum: 0, openQty: 0, openSum: 0,
  };
  for (const l of losses) {
    if (l.reason === 'yaroqsiz') { lossTotals.yaroqsizQty += num(l.quantity); lossTotals.yaroqsizSum += l.total_cost; }
    else {
      lossTotals.yoqolganQty += num(l.quantity); lossTotals.yoqolganSum += l.total_cost;
      lossTotals.topildiQty += l.found_quantity; lossTotals.topildiSum += l.found_cost;
      lossTotals.openQty += l.remaining_quantity; lossTotals.openSum += l.remaining_cost;
    }
  }
  {
    // Yo'qotishlar ro'yxati va harakatlar jurnali bir xil miqdorni aytishi kerak.
    const lossMoves = movements.filter((m) => m.source_type === 'stock_loss');
    const fromMoves = lossMoves.reduce((acc, m) => acc + num(m.quantity_delta), 0);
    const fromList = -(lossTotals.yaroqsizQty + lossTotals.yoqolganQty) + lossTotals.topildiQty;
    checks.push({
      title: "Yo'qotishlar ro'yxati = harakatlar jurnali (yaroqsiz + yo'qolgan − topilgan, birlik)",
      ok: Math.abs(r2(fromMoves) - r2(fromList)) < EPS, expected: r2(fromList), actual: r2(fromMoves), diff: r2(fromMoves - fromList), count: true,
      note: Math.abs(r2(fromMoves) - r2(fromList)) < EPS ? '' : "Yo'qotish yozuvlari va qoldiq harakatlari mos emas.",
    });
  }

  // ---------------- TA'MINOTCHILAR ----------------
  const suppliers = supplierSummary(data);
  const supplierBalance = suppliers.reduce((s, x) => s + x.balance, 0);

  return {
    generatedAt: new Date().toISOString(),
    periodStart,
    summary: {
      cashOnHand: snapshot.cashOnHand, cardOnHand: snapshot.cardOnHand, wallets,
      customerDebt: snapshot.totalDebt, supplierDebt: supplierBalance,
      productTypes: activeRows.length, unitCount: unitCountFromRows,
      stockCostValue, stockSaleValue,
      salesCount: saleRows.filter((x) => !x.manual).length, salesTotal: saleRows.filter((x) => !x.manual).reduce((s, x) => s + x.total, 0),
      manualCount: saleRows.filter((x) => x.manual).length, manualTotal: saleRows.filter((x) => x.manual).reduce((s, x) => s + x.total, 0),
      // (Dastavka) Mol jo'natilgan, lekin to'lovi hali belgilanmagan summa.
      pendingTotal: saleRows.reduce((s, x) => s + x.pending, 0), pendingCount: saleRows.filter((x) => x.pending > 0).length,
      lossTotals,
    },
    losses,
    checks,
    locations: locationTotals,
    products: productRows,
    sales: saleRows,
    customers: customerRows,
    suppliers,
    cash: { naqd: naqdLines, karta: kartaLines, position: cash },
    cashAdjustments: (data.cash_adjustments || []).slice().sort(byDate('created_at')).map((a) => ({
      at: a.created_at, kind: a.kind, method: a.wallet ? walletName(data, a.wallet) : a.method || 'naqd', amount: num(a.amount),
      expected: num(a.expected_before), actual: num(a.actual), note: a.note || '', by: a.created_by || '',
    })),
    cashMovements: cashMovements.slice().sort(byDate('created_at')).map((m) => ({
      at: m.created_at || m.date_time, category: m.category || '', amount: num(m.amount), method: m.wallet ? walletName(data, m.wallet) : method(m),
      description: movementText(m), by: m.recorded_by || '',
    })),
  };
}
