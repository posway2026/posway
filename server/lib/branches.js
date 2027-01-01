// ---------------------------------------------------------------------
// (2026-12-21) FILIALLAR: kim qaysi filialga kira oladi, yangi filial
// ochish va egasi uchun hamma filialning umumiy jami.
//
// Daftarlarning o'zi (har filialga alohida) — db/store.js.
// ---------------------------------------------------------------------

import {
  MAIN_BRANCH, activeBranches, allBranches, findBranch, branchData, mainData, sharedData, writeShared, createBranchDoc,
} from '../db/store.js';
import { computeShopSnapshot, getPeriodRange } from './snapshot.js';
import { computeProfit } from './profit.js';
import { currentView } from './workStart.js';
import { layersValue } from './costLayers.js';

const arr = (x) => (Array.isArray(x) ? x : []);

// Egasi hamma filialga kiradi. Xodimda belgilanmagan bo'lsa (filiallardan
// oldingi xodimlar) — faqat asosiy filial.
export function userBranchIds(user) {
  const active = activeBranches().map((b) => b.id);
  if (!user) return [];
  if (user.role === 'admin') return active;
  const own = Array.isArray(user.branches) ? user.branches.map(Number) : [MAIN_BRANCH];
  return active.filter((id) => own.includes(id));
}
export const canEnter = (user, id) => userBranchIds(user).includes(Number(id));

// So'rovdagi filial. null — bu xodimga ruxsat yo'q.
export function resolveBranch(user, wanted) {
  const ids = userBranchIds(user);
  if (wanted === undefined || wanted === null || wanted === '') return ids[0] ?? null;
  return ids.includes(Number(wanted)) ? Number(wanted) : null;
}

export function cleanBranchIds(list) {
  const known = new Set(allBranches().map((b) => b.id));
  return [...new Set(arr(list).map(Number).filter((id) => known.has(id)))];
}

const publicBranch = (b) => ({ id: b.id, name: b.name, is_archived: !!b.is_archived, main: b.id === MAIN_BRANCH });
export const listBranches = () => allBranches().map(publicBranch);
export const branchesFor = (user) => userBranchIds(user).map((id) => ({ id, name: findBranch(id).name }));

function nameProblem(name, exceptId) {
  if (!name) return 'Filial nomini yozing';
  if (name.length > 40) return "Filial nomi 40 belgidan oshmasin";
  if (allBranches().some((b) => b.id !== exceptId && b.name.toLowerCase() === name.toLowerCase())) return 'Bu nomli filial bor';
  return null;
}

// Yangi filialga asosiy filialdan ko'chadigan SOZLAMALAR (mol, mijoz, pul emas).
const COPY_META = ['shop', 'bot_settings', 'print_design', 'markup', 'part_types', 'usd_rate', 'usd_rate_updated_at', 'payment_qr', 'shop_bot', 'vip_pin_hash', 'vip_pin_version', 'vip_pin_set_at', 'vip_pin_set_by'];

export function openBranch(rawName, byName) {
  const name = String(rawName || '').trim();
  const error = nameProblem(name);
  if (error) return { error };
  const shared = sharedData();
  const id = Math.max(...shared.branches.map((b) => b.id)) + 1;
  createBranchDoc(id, (d) => {
    const from = mainData().meta || {};
    for (const k of COPY_META) if (from[k] !== undefined) d.meta[k] = structuredClone(from[k]);
  });
  shared.branches.push({ id, name, is_archived: false, created_at: new Date().toISOString(), created_by: byName || '' });
  writeShared();
  return { branch: publicBranch(findBranch(id)) };
}

export const openTransfersOf = (id) => sharedData().transfers.filter((t) => (t.status === 'yolda' && (t.from_branch_id === id || t.to_branch_id === id))
  || (t.shortage === 'ochiq' && t.from_branch_id === id));

export function editBranch(id, { name, is_archived }) {
  const b = findBranch(id);
  if (!b) return { error: 'Filial topilmadi' };
  if (name !== undefined) {
    const n = String(name || '').trim();
    const error = nameProblem(n, b.id);
    if (error) return { error };
    name = n;
  }
  if (is_archived) {
    if (b.id === MAIN_BRANCH) return { error: "Asosiy filialni yopib bo'lmaydi" };
    if (openTransfersOf(b.id).length > 0) return { error: "Bu filialda yo'ldagi yoki kam kelib, hali aniqlanmagan mahsulot bor. Avval «Filialga jo'natish» bo'limida yakunlang." };
  }
  if (name !== undefined) b.name = name;
  if (is_archived !== undefined) b.is_archived = !!is_archived;
  writeShared();
  return { branch: publicBranch(b) };
}

// ---------- Umumiy jami (faqat egasi) ----------
// Raqamlar har filialning Bosh sahifasi bilan BIR XIL funksiyadan olinadi.
const SUM_KEYS = ['today_total', 'today_count', 'today_naqd', 'today_karta', 'today_qr', 'today_qarz', 'month_total', 'month_count', 'month_profit', 'cash', 'card', 'qr', 'customer_debt', 'supplier_debt', 'stock_value', 'units', 'low'];

function branchRow(b) {
  const data = branchData(b.id);
  const s = computeShopSnapshot(data);
  const { start, end } = getPeriodRange('monthly');
  // Hisobotlar → Foyda bilan bir xil: tushgan foyda − shu oy xarajatlari.
  const expenses = arr(currentView(data).cash_movements).filter((m) => {
    const d = new Date(m.date_time || m.created_at || 0);
    return d >= start && d <= end && !m.is_inventory;
  }).reduce((x, m) => x + (Number(m.amount) || 0), 0);
  const profit = computeProfit(data, start, end).realizedMargin - expenses;
  const debts = arr(data.supplier_debts).filter((d) => d.payment_type !== 'naqd' && d.payment_type !== 'karta').reduce((x, d) => x + (Number(d.amount) || 0), 0);
  const paid = arr(data.supplier_debt_payments).filter((p) => !p.cancelled).reduce((x, p) => x + (Number(p.amount) || 0), 0);
  const products = arr(data.products).filter((p) => !p.is_deleted);
  return {
    id: b.id, name: b.name, is_archived: !!b.is_archived,
    today_total: s.todaySales.total, today_count: s.todaySales.count,
    today_naqd: s.todayBreakdown.naqd, today_karta: s.todayBreakdown.karta, today_qr: s.todayBreakdown.qr.reduce((x, w) => x + w.amount, 0), today_qarz: s.todayBreakdown.qarz,
    month_total: s.monthSales.total, month_count: s.monthSales.count, month_profit: profit,
    cash: s.cashOnHand, card: s.cardOnHand, qr: s.wallets.reduce((x, w) => x + w.amount, 0),
    customer_debt: s.totalDebt, supplier_debt: debts - paid,
    stock_value: Math.round(products.reduce((x, p) => x + layersValue(p), 0)),
    units: s.productUnitCount, low: s.lowStockCount,
  };
}

export function branchesSummary() {
  const branches = allBranches().map(branchRow);
  const total = {};
  for (const k of SUM_KEYS) total[k] = Math.round(branches.reduce((x, r) => x + (Number(r[k]) || 0), 0) * 100) / 100;
  const onWay = sharedData().transfers.filter((t) => t.status === 'yolda');
  const short = sharedData().transfers.flatMap((t) => t.items).filter((it) => it.short_open > 0);
  return {
    branches, total,
    shortage: { count: short.length, value: Math.round(short.reduce((x, it) => x + it.short_open * it.unit_cost, 0)) },
    // Yo'ldagi mol hech bir filial qoldig'ida emas — alohida ko'rsatiladi.
    in_transit: { count: onWay.length, value: onWay.reduce((x, t) => x + (Number(t.total_cost) || 0), 0) },
  };
}
