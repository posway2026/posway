// ---------------------------------------------------------------------
// BOSH SAHIFA KARTALARINING "ICHKI" KO'RINISHI.
//
// Bosh sahifadagi har bir raqam (kassada naqd, shu oylik savdo, qarzdorlik,
// kam qolgan mahsulot...) bosilganda shu raqam NIMADAN tashkil topgani
// ko'rsatiladi. Eng muhim talab: ichkaridagi yig'indi Bosh sahifadagi
// raqamga aynan teng bo'lishi. Shuning uchun kassa uchun hisob
// lib/cashbook.js bilan bir xil qoidalar bo'yicha yuritiladi va oxirida
// `matches` bilan o'zaro tekshiriladi.
// ---------------------------------------------------------------------

import { manualDebtCollections } from './profit.js';
import { computeCashPosition, isRefundMovement, refundNetting, movementText } from './cashbook.js';
import { cardParts, findWallet, realCard, transferNet, walletName, walletRows } from './wallets.js';
import { getPeriodRange } from './snapshot.js';
import { currentView } from './workStart.js';
import { isLow } from './lowRule.js';
import { avgCost, layersValue } from './costLayers.js';

const round = (n) => Math.round(Number(n || 0));
const byDateDesc = (a, b) => new Date(b.date) - new Date(a.date);

function customerNameMap(data) {
  return new Map((data.customers || []).map((c) => [Number(c.id), c.full_name]));
}

// QR hisob (Paynet Xolis, Uzum Bank): tushgan, soliq, xarajat, kartaga o'tkazilgani.
function walletDetail(data, key) {
  const names = customerNameMap(data);
  const who = (id) => (id ? ` · ${names.get(Number(id)) || 'Mijoz'}` : '');
  const mine = (data.cash_movements || []).filter((m) => m.wallet === key);
  const line = (m) => ({ date: m.date_time || m.created_at, text: `${m.category || 'Chiqim'}${movementText(m) ? ' · ' + movementText(m) : ''}`, amount: Number(m.amount || 0) });
  const adj = (data.cash_adjustments || []).filter((a) => a.wallet === key);
  const adjRow = (a) => ({ date: a.created_at, text: `${a.kind === 'arxiv' ? 'Arxiv' : 'Kassa tuzatish'}${a.note ? ' · ' + a.note : ''}${a.created_by ? ' · ' + a.created_by : ''}`, amount: Math.abs(Number(a.amount || 0)) });
  const groups = [
    ['adjust_in', "Boshlang'ich kassa / tuzatish (+)", 'in', adj.filter((a) => Number(a.amount) > 0).map(adjRow)],
    ['sales', 'Sotuvdan tushgan pul', 'in', (data.sales || []).filter((s) => Number(s.qr?.[key]) > 0).map((s) => ({ date: s.settled_at || s.created_at, text: `Chek №${s.id}${who(s.customer_id)}`, amount: Number(s.qr[key]) }))],
    ['debt', "Mijozlarning qarz to'lovlari", 'in', (data.debt_payments || []).filter((p) => p.wallet === key).map((p) => ({ date: p.created_at, text: `Qarz to'lovi${who(p.customer_id)}${p.note ? ' · ' + p.note : ''}`, amount: Number(p.amount || 0) }))],
    ['tax', "Soliq (avtomatik)", 'out', mine.filter((m) => m.auto_tax).map(line)],
    ['transfer', "Kartaga o'tkazildi (kartaga tushgani)", 'out', mine.filter((m) => m.transfer).map((m) => ({ ...line(m), text: m.description, amount: Number(m.transfer.net || 0) }))],
    ['fee', "O'tkazish xizmat haqi", 'out', mine.filter((m) => m.transfer && Number(m.amount) > 0).map(line)],
    ['expense', 'Xarajatlar va boshqa chiqimlar', 'out', mine.filter((m) => !m.auto_tax && !m.transfer).map(line)],
    ['adjust_out', 'Kassa tuzatish (−)', 'out', adj.filter((a) => Number(a.amount) < 0).map(adjRow)],
  ].map(([k, label, direction, rows]) => ({ key: k, label, direction, count: rows.length, total: rows.reduce((s, r) => s + r.amount, 0), rows: rows.sort(byDateDesc) }));
  const sum = (d) => groups.filter((g) => g.direction === d).reduce((s, g) => s + g.total, 0);
  const { image, ...w } = findWallet(data, key) || { key, name: walletName(data, key) };
  const expected = computeCashPosition(data).wallets[key] || 0;
  const total = sum('in') - sum('out');
  return { kind: `hisob-${key}`, title: w.name, type: 'cash', wallet: { ...w, suggest: transferNet(w, Math.max(0, expected)) }, totalIn: sum('in'), totalOut: sum('out'), total, expected, matches: Math.abs(total - expected) < 1, groups };
}

// Kassadagi naqd yoki karta pulining manbalari. method: 'naqd' | 'karta'.
function cashDetail(data, method) {
  const names = customerNameMap(data);
  const paidField = method === 'karta' ? 'paid_karta' : 'paid_naqd';
  const sales = Array.isArray(data.sales) ? data.sales : [];
  const debtPayments = Array.isArray(data.debt_payments) ? data.debt_payments : [];
  const allMoves = Array.isArray(data.cash_movements) ? data.cash_movements : [];
  const movements = allMoves.filter((m) => !m.wallet); // QR hisobniki alohida sahifada
  const supplierPayments = (Array.isArray(data.supplier_debt_payments) ? data.supplier_debt_payments : [])
    .filter((p) => !p.cancelled);

  const group = (key, label, direction, rows) => ({
    key,
    label,
    direction,
    count: rows.length,
    total: rows.reduce((s, r) => s + r.amount, 0),
    rows: rows.sort(byDateDesc),
  });

  // Kartada: chekdagi naqd bo'lmagan puldan QR hisobga tushgani ayriladi.
  const paidHere = (s) => Number(s[paidField] || 0) - (method === 'karta' ? Object.values(s.qr || {}).reduce((a, x) => a + Number(x || 0), 0) : 0);
  const saleRows = sales
    .filter((s) => paidHere(s) > 0)
    .map((s) => ({
      date: s.created_at,
      text: `Chek №${s.id}${s.customer_id ? ' · ' + (names.get(Number(s.customer_id)) || 'Mijoz') : ''}`,
      amount: paidHere(s),
    }));

  const debtRows = debtPayments
    .filter((p) => (p.payment_method || 'naqd') === method && !p.wallet)
    .map((p) => ({
      date: p.created_at,
      text: `Qarz to'lovi · ${names.get(Number(p.customer_id)) || 'Mijoz'}${p.note ? ' · ' + p.note : ''}`,
      amount: Number(p.amount || 0),
    }));

  const expenseRows = [];
  const inventoryRows = [];
  for (const m of movements) {
    if (isRefundMovement(m)) continue;
    if ((m.payment_method || 'naqd') !== method) continue;
    const row = {
      date: m.date_time || m.created_at,
      text: `${m.category || 'Chiqim'}${movementText(m) ? ' · ' + movementText(m) : ''}`,
      amount: Number(m.amount || 0),
    };
    (m.is_inventory ? inventoryRows : expenseRows).push(row);
  }

  const supplierRows = supplierPayments
    .filter((p) => (p.payment_method || 'naqd') === method && !p.return_id)
    .map((p) => ({
      date: p.created_at,
      text: `Ta'minotchiga to'lov · ${p.supplier_name || ''}${p.note ? ' · ' + p.note : ''}`,
      amount: Number(p.amount || 0),
    }));

  const supplierBackRows = supplierPayments
    .filter((p) => p.payment_method === method && p.return_id)
    .map((p) => ({ date: p.created_at, text: `${p.supplier_name || ''} · ${p.note || ''}`, amount: -Number(p.amount || 0) }));

  // Vozvrat: mijozga qaytarilgan pul. Uning bir qismi sotuv yozuvidan
  // (kirimdan) allaqachon ayrilgan bo'ladi — kassaga haqiqiy ta'siri
  // "qaytarilgan − allaqachon ayrilgan" (lib/cashbook.js bilan bir xil).
  // QR bilan to'langan chekning puli mijozga kartadan qaytarilgan.
  const refundRows = sales.filter((s) => paidHere(s) < 0).map((s) => ({ date: s.created_at, text: `Vozvrat · Chek №${s.id} (QR bilan to'langan, kartadan qaytarilgan)`, amount: -paidHere(s) }));
  const fromQr = method === 'karta' ? allMoves.filter((m) => m.transfer).map((m) => ({ date: m.date_time || m.created_at, text: m.description, amount: Number(m.transfer.net || 0) })) : [];
  for (const m of movements) {
    if (!isRefundMovement(m)) continue;
    const paidOut = (m.payment_method || 'naqd') === method ? Number(m.amount || 0) : 0;
    const netted = refundNetting(m)[method];
    const effective = paidOut - netted;
    if (paidOut === 0 && netted === 0) continue;
    refundRows.push({
      date: m.date_time || m.created_at,
      text: `Vozvrat · ${m.description || ''}${netted > 0 ? ` (shundan ${round(netted).toLocaleString('uz-UZ')} so'm chekdan allaqachon ayrilgan)` : ''}`,
      amount: effective,
    });
  }

  // Kassa tuzatishlari: + bo'lsa kirim, − bo'lsa chiqim sifatida.
  const adjustments = (Array.isArray(data.cash_adjustments) ? data.cash_adjustments : [])
    .filter((a) => (a.method || 'naqd') === method && !a.wallet);
  const adjustRow = (a) => ({
    date: a.created_at,
    text: `${a.kind === 'boshlangich' ? "Boshlang'ich kassa" : a.kind === 'arxiv' ? 'Arxiv' : 'Kassa tuzatish'}${a.note ? ' · ' + a.note : ''}${a.created_by ? ' · ' + a.created_by : ''}`,
    amount: Math.abs(Number(a.amount || 0)),
  });
  const adjustInRows = adjustments.filter((a) => Number(a.amount) > 0).map(adjustRow);
  const adjustOutRows = adjustments.filter((a) => Number(a.amount) < 0).map(adjustRow);

  const groups = [
    group('adjust_in', "Boshlang'ich kassa / tuzatish (+)", 'in', adjustInRows),
    group('sales', "Sotuvdan tushgan pul", 'in', saleRows),
    group('debt', "Mijozlarning qarz to'lovlari", 'in', debtRows),
    group('from_qr', "QR hisoblardan kartaga o'tkazilgan", 'in', fromQr),
    group('supplier_back', "Ta'minotchi qaytargan pul (mahsulot qaytarildi)", 'in', supplierBackRows),
    group('expense', 'Xarajatlar va boshqa chiqimlar', 'out', expenseRows),
    group('inventory', 'Mahsulot kirimiga (yukka) ketgan pul', 'out', inventoryRows),
    group('supplier', "Ta'minotchilarga to'lovlar", 'out', supplierRows),
    group('refund', 'Mijozga qaytarilgan pul (vozvrat)', 'out', refundRows),
    group('adjust_out', 'Kassa tuzatish (−)', 'out', adjustOutRows),
  ];

  const totalIn = groups.filter((g) => g.direction === 'in').reduce((s, g) => s + g.total, 0);
  const totalOut = groups.filter((g) => g.direction === 'out').reduce((s, g) => s + g.total, 0);
  const total = totalIn - totalOut;

  const pos = computeCashPosition(data);
  const expected = method === 'karta' ? pos.cardOnHand : pos.cashOnHand;

  return {
    kind: method === 'karta' ? 'karta' : 'naqd',
    title: method === 'karta' ? 'Kassadagi karta pul' : 'Kassadagi naqd pul',
    type: 'cash',
    totalIn,
    totalOut,
    total,
    expected,
    matches: Math.abs(total - expected) < 1,
    groups,
  };
}

function salesList(data, kind) {
  const names = customerNameMap(data);
  const { start, end } = getPeriodRange(kind === 'oy' ? 'monthly' : 'daily');
  // (2026-12-08) Eski qarz kiritilishi savdo emas — uning o'rniga shu davrda
  // to'langan eski qarzlar savdo qatori bo'lib chiqadi.
  const rows = (currentView(data).sales || [])
    .filter((s) => !s.is_manual_debt)
    .filter((s) => {
      const d = new Date(s.created_at);
      return d >= start && d <= end;
    })
    .map((s) => ({
      id: s.id,
      date: s.created_at,
      customer: s.customer_id ? (names.get(Number(s.customer_id)) || 'Mijoz') : '',
      total: Number(s.total_amount || 0),
      naqd: Number(s.paid_naqd || 0),
      karta: realCard(data, s),
      qr: Number(s.paid_karta || 0) - realCard(data, s),
      parts: cardParts(data, s).filter((p) => p.key !== 'karta'),
      debt: Number(s.debt_amount || 0),
    }))
    .concat(manualDebtCollections(data, start, end).map((e, i) => ({
      id: `Eski qarz to'lovi ${i + 1}`,
      date: e.at,
      customer: e.customer_id ? (names.get(Number(e.customer_id)) || 'Mijoz') : '',
      total: e.amount,
      naqd: e.method === 'karta' ? 0 : e.amount,
      karta: e.method === 'karta' && !e.wallet ? e.amount : 0,
      qr: e.wallet ? e.amount : 0,
      parts: e.wallet ? [{ key: e.wallet, name: walletName(data, e.wallet), amount: e.amount }] : [],
      debt: 0,
      old_debt_payment: true,
    })))
    .sort(byDateDesc);
  return {
    kind,
    title: kind === 'oy' ? 'Shu oylik savdo' : 'Bugungi savdo',
    type: 'sales',
    total: rows.reduce((s, r) => s + r.total, 0),
    naqd: rows.reduce((s, r) => s + r.naqd, 0),
    karta: rows.reduce((s, r) => s + r.karta, 0),
    qr: rows.reduce((s, r) => s + r.qr, 0),
    debt: rows.reduce((s, r) => s + r.debt, 0),
    rows,
  };
}

function debtDetail(data) {
  const names = customerNameMap(data);
  const byCustomer = new Map();
  for (const s of data.sales || []) {
    const remaining = Number(s.debt_remaining ?? s.debt_amount ?? 0);
    if (remaining <= 0) continue;
    const key = s.customer_id ? Number(s.customer_id) : 0;
    if (!byCustomer.has(key)) {
      byCustomer.set(key, { customer_id: key, name: key ? (names.get(key) || 'Mijoz') : 'Mijozsiz', debt: 0, sales: [] });
    }
    const c = byCustomer.get(key);
    c.debt += remaining;
    c.sales.push({
      id: s.id,
      date: s.created_at,
      total: Number(s.total_amount || 0),
      remaining,
      due_date: s.due_date || null,
      manual: !!s.is_manual_debt,
    });
  }
  const customers = [...byCustomer.values()].sort((a, b) => b.debt - a.debt);
  customers.forEach((c) => c.sales.sort(byDateDesc));
  return {
    kind: 'qarz',
    title: 'Umumiy qarzdorlik',
    type: 'debt',
    total: customers.reduce((s, c) => s + c.debt, 0),
    customers,
  };
}

// Bosh sahifadagi sanoq (snapshot.js) bilan bir xil: o'chirilgan
// mahsulotlar hisobga olinmaydi.
function activeProducts(data) {
  return (Array.isArray(data.products) ? data.products : []).filter((p) => !p.is_deleted);
}

function productRow(p) {
  const cost = Math.round(avgCost(p));
  const price = Number(p.sale_price ?? p.price ?? 0) || 0;
  const qty = Number(p.quantity || 0);
  return {
    id: p.id,
    name: p.name,
    unit: p.unit || 'dona',
    quantity: qty,
    min_quantity: Number(p.min_quantity || 0),
    cost,
    price,
    cost_value: Math.round(layersValue(p)),
    price_value: Math.round(qty * price),
  };
}

function productsDetail(data, kind) {
  let rows = activeProducts(data);
  if (kind === 'kam') {
    rows = rows.filter(isLow);
  }
  const out = rows.map(productRow).sort((a, b) => (kind === 'kam' ? a.quantity - b.quantity : a.name.localeCompare(b.name)));
  return {
    kind,
    title: kind === 'kam' ? 'Kam qolgan mahsulotlar' : 'Mahsulotlar',
    type: 'products',
    count: out.length,
    totalQuantity: out.reduce((s, r) => s + r.quantity, 0),
    totalCostValue: out.reduce((s, r) => s + r.cost_value, 0),
    totalPriceValue: out.reduce((s, r) => s + r.price_value, 0),
    rows: out,
  };
}


// "Eng ko'p sotilgan": har bir mahsulot bo'yicha jami sotilgani va har bir
// sotuv (chek) alohida. Hisob lib/snapshot.js'dagi bilan bir xil: faqat
// hozir mavjud sotuvlarning bandlari hisoblanadi.
function topProductsDetail(data) {
  const names = customerNameMap(data);
  const salesById = new Map((currentView(data).sales || []).filter((s) => !s.archived).map((s) => [Number(s.id), s]));
  const byProduct = new Map();
  for (const it of data.sale_items || []) {
    const sale = salesById.get(Number(it.sale_id));
    if (!sale) continue;
    const pid = Number(it.product_id);
    if (!byProduct.has(pid)) byProduct.set(pid, { product_id: pid, name: it.product_name, qty: 0, sum: 0, sales: [] });
    const g = byProduct.get(pid);
    const qty = Number(it.quantity || 0);
    const sum = Number(it.total_price || 0);
    g.qty += qty;
    g.sum += sum;
    g.sales.push({
      sale_id: sale.id,
      date: sale.created_at,
      customer: sale.customer_id ? (names.get(Number(sale.customer_id)) || 'Mijoz') : '',
      qty,
      display: it.display_quantity != null ? `${it.display_quantity} ${it.display_unit || ''}`.trim() : String(qty),
      unit_price: Number(it.unit_price || 0),
      sum,
    });
  }
  const rows = [...byProduct.values()].sort((a, b) => b.qty - a.qty);
  rows.forEach((g) => g.sales.sort(byDateDesc));
  return {
    kind: 'top',
    title: "Eng ko'p sotilgan mahsulotlar",
    type: 'top',
    totalSum: rows.reduce((s, g) => s + g.sum, 0),
    rows,
  };
}

export const DETAIL_KINDS = ['naqd', 'karta', 'bugun', 'oy', 'qarz', 'mahsulotlar', 'kam', 'top'];

export function computeDashboardDetail(data, kind) {
  if (String(kind).startsWith('hisob-')) return walletRows(data).some((w) => w.key === kind.slice(6)) ? walletDetail(data, kind.slice(6)) : null;
  switch (kind) {
    case 'naqd': return cashDetail(data, 'naqd');
    case 'karta': return cashDetail(data, 'karta');
    case 'bugun':
    case 'oy': return salesList(data, kind);
    case 'qarz': return debtDetail(data);
    case 'top': return topProductsDetail(data);
    case 'mahsulotlar':
    case 'kam': return productsDetail(data, kind);
    default: return null;
  }
}
