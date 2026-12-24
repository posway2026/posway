// ---------------------------------------------------------------------
// (2026-12-21) FILIALLARARO MOL JO'NATISH.
//
//   Jo'natildi  → mol shu filial qoldig'idan chiqadi, holati "yolda".
//   Qabul qilindi → kelgan mol qabul qilgan filial qoldig'iga TANNARXDA
//                   qo'shiladi. Kam kelgani jo'natgan filialga "kam keldi"
//                   bo'lib qaytadi: u yerda har mol «Topildi» (qoldiqqa)
//                   yoki «Yo'qolgan» (yo'qolganlar ro'yxatiga) deb yopiladi.
//   Bekor qilindi → hammasi jo'natgan filialga qaytadi.
//
// Bu savdo emas: chek, foyda, kassa va qarzga tegmaydi. Ikki daftar va
// jo'natma yozuvi bazaga birga (bitta tranzaksiyada) yoziladi.
// ---------------------------------------------------------------------

import {
  branchData, branchName, activeBranches, sharedData, writeData, writeShared, nextId, runInBranch,
} from '../db/store.js';
import { logStockMovement } from './stockMovements.js';
import { findLocation, getStock, addStock, roundQty, resolveLocationId, saleLocationId, cleanWarranty } from './locations.js';
import { applyCostFields } from './currency.js';
import { headPieces, tailPieces, piecesUnit, piecesValue } from './costLayers.js';
import { writeOffLost } from './stockLosses.js';
import { liveProduct } from './productMerge.js';
import { generateBarcode } from '../routes/products.js';
import { normalizeText, searchProducts } from './productSearch.js';

const arr = (x) => (Array.isArray(x) ? x : []);
const EPS = 1e-6;
const wrongDona = (unit, q) => (unit || 'dona') === 'dona' && Math.abs(q - Math.round(q)) > EPS;
const codesOf = (p) => [p.barcode, ...arr(p.alt_barcodes)].map((c) => String(c || '').trim()).filter(Boolean);
const unitOf = (p) => p.unit || 'dona';
const live = (data) => arr(data.products).filter((p) => !p.is_deleted);

// Qabul qilinganda mol qaysi mahsulot bo'lib ochilishi — jo'natilgan paytdagi nusxa.
const COPY = ['name', 'brand', 'category', 'part_type', 'sale_price', 'min_quantity', 'car_models', 'warranty_days', 'unit', 'dual_mode', 'whole_size', 'whole_price', 'whole_label', 'cost_currency', 'cost_usd', 'photos', 'web_text', 'web_category'];

export function sendTransfer({ fromId, toId, locationId, items, note, by }) {
  if (Number(toId) === Number(fromId)) return { error: "Boshqa filialni tanlang" };
  if (!activeBranches().some((b) => b.id === Number(toId))) return { error: 'Qaysi filialga — tanlang' };
  const data = branchData(fromId);
  const loc = resolveLocationId(data, locationId);
  if (loc === null) return { error: "Qayerdan (do'kon yoki ombor) — tanlang" };
  if (!Array.isArray(items) || items.length === 0) return { error: 'Kamida bitta mahsulot tanlang' };

  // Avval hamma tekshiruv: xato chiqsa hech narsa yarim o'zgarmasin.
  const need = new Map();
  for (const it of items) {
    const p = live(data).find((x) => x.id == it.product_id);
    if (!p) return { error: 'Mahsulot topilmadi' };
    const q = roundQty(it.quantity);
    if (!(q > 0) || wrongDona(p.unit, q)) return { error: `"${p.name}" miqdori noto'g'ri` };
    need.set(p, roundQty((need.get(p) || 0) + q));
  }
  for (const [p, q] of need) {
    const have = getStock(p, loc);
    if (have + EPS < q) return { error: `"${p.name}": ${findLocation(data, loc).name}da ${have} ta bor, ${q} ta jo'natib bo'lmaydi` };
  }

  const shared = sharedData();
  shared.seq.transfers = (shared.seq.transfers || 0) + 1;
  const now = new Date().toISOString();
  const t = {
    id: shared.seq.transfers,
    from_branch_id: Number(fromId), to_branch_id: Number(toId),
    from_location_id: loc, status: 'yolda',
    note: String(note || '').trim().slice(0, 300),
    sent_by: by || "Noma'lum", sent_at: now, items: [], total_cost: 0,
  };
  for (const [p, q] of need) {
    const pieces = addStock(p, loc, -q);
    const cost = piecesUnit(pieces, Number(p.costPrice ?? p.purchase_price ?? 0) || 0);
    logStockMovement(data, {
      product_id: p.id, product_name: p.name, type: 'filialga', location_id: loc, quantity_delta: -q, unit_cost: cost,
      source_type: 'branch_transfer', source_id: t.id, performed_by: by, created_at: now,
      note: `Jo'natildi: ${branchName(toId)} (#${t.id})${t.note ? ` — ${t.note}` : ''}`,
    });
    p.updated_at = now;
    const copy = {};
    for (const k of COPY) if (p[k] !== undefined) copy[k] = p[k];
    t.items.push({ product_id: p.id, product_name: p.name, unit: unitOf(p), quantity: q, unit_cost: cost, last_cost: Number(p.costPrice ?? p.purchase_price ?? 0) || 0, cost_layers: pieces, codes: codesOf(p), copy });
  }
  t.total_cost = Math.round(t.items.reduce((s, it) => s + it.quantity * it.unit_cost, 0));
  shared.transfers.push(t);
  writeShared();
  writeData(data);
  return { transfer: t };
}

export const findTransfer = (id) => sharedData().transfers.find((t) => t.id === Number(id)) || null;

// Hali qaytmagan (yo'lda yoki kam kelgan) qismning partiyalari — oxiridan olinadi.
function takeOpen(it, qty) {
  if (!Array.isArray(it.cost_layers)) return [{ q: qty, c: it.unit_cost, at: '' }];
  const out = tailPieces(it.cost_layers, qty);
  it.cost_layers = headPieces(it.cost_layers, it.cost_layers.reduce((s, x) => s + x.q, 0) - qty);
  return out;
}

function giveBack(t, it, qty, by, note, now, then) {
  runInBranch(t.from_branch_id, () => {
    const data = branchData(t.from_branch_id);
    let p = liveProduct(data, it.product_id); // birlashtirilgan bo'lsa — asosiysi
    if (!p) {
      // Jo'natgandan keyin daftar tozalangan bo'lsa ham mol yo'qolmasin.
      p = newProduct(data, it, now);
    } else if (p.is_deleted) {
      p.is_deleted = false;
      p.deleted_at = null;
    }
    const loc = resolveLocationId(data, t.from_location_id) ?? saleLocationId(data);
    const pieces = takeOpen(it, qty);
    addStock(p, loc, qty, { layers: pieces });
    logStockMovement(data, {
      product_id: p.id, product_name: p.name, type: 'filialdan', location_id: loc, quantity_delta: qty, unit_cost: piecesUnit(pieces, it.unit_cost),
      source_type: 'branch_transfer', source_id: t.id, performed_by: by, created_at: now, note,
    });
    p.updated_at = now;
    then?.(data, p, loc, pieces);
  });
}

function newProduct(data, it, now) {
  const id = nextId(data, 'products');
  const taken = new Set(live(data).flatMap(codesOf));
  const free = arr(it.codes).filter((c) => !taken.has(c));
  const p = {
    id, brand: '', category: '', car_models: '', ...structuredClone(it.copy || {}), name: it.product_name,
    warranty_days: cleanWarranty(it.copy?.warranty_days, 1),
    costPrice: it.last_cost ?? it.unit_cost, purchase_price: it.last_cost ?? it.unit_cost,
    sold_count: 0, sales_count: 0, quantity: 0, stock: {},
    // Etiketkasi shu filialda ham skanerlanadi.
    barcode: free[0] || generateBarcode(id), alt_barcodes: free.slice(1),
    created_at: now, updated_at: now,
  };
  data.products.push(p);
  return p;
}

// Kelgan mol qabul qilayotgan filialda bormi? Shtrix-kodi yoki nomi bo'yicha.
function matchFor(data, it) {
  const list = live(data).filter((p) => unitOf(p) === it.unit && !arr(p.kit_parts).length);
  const brief = (p) => ({ id: p.id, name: p.name, brand: p.brand || '', quantity: Number(p.quantity) || 0, unit: unitOf(p) });
  const byCode = list.find((p) => codesOf(p).some((c) => arr(it.codes).includes(c)));
  const key = normalizeText(it.product_name);
  const same = list.filter((p) => normalizeText(p.name) === key);
  const exact = byCode || same.find((p) => (p.part_type || '') === (it.copy?.part_type || '') && normalizeText(p.brand) === normalizeText(it.copy?.brand)) || null;
  const near = searchProducts(data, it.product_name, 6).results.map((r) => r.p).filter((p) => list.includes(p));
  const options = [...new Set([exact, ...same, ...near].filter(Boolean))].slice(0, 8).map(brief);
  return { suggested_id: exact ? exact.id : null, by_code: !!byCode, options };
}

export function receiveTransfer(t, { locationId, lines, by }) {
  if (t.status !== 'yolda') return { error: "Bu jo'natma allaqachon yakunlangan" };
  const data = branchData(t.to_branch_id);
  const loc = resolveLocationId(data, locationId);
  if (loc === null) return { error: "Qayerga (do'kon yoki ombor) — tanlang" };
  if (!Array.isArray(lines) || lines.length !== t.items.length) return { error: "Ro'yxat to'liq emas. Sahifani yangilang" };

  const plan = [];
  for (let i = 0; i < t.items.length; i++) {
    const it = t.items[i];
    const got = roundQty(lines[i]?.received);
    if (lines[i]?.received === '' || lines[i]?.received == null || !(got >= 0) || got > it.quantity + EPS) return { error: `"${it.product_name}": 0 dan ${it.quantity} gacha son yozing` };
    if (wrongDona(it.unit, got)) return { error: `"${it.product_name}": butun son yozing` };
    let target = null;
    const pid = lines[i]?.product_id;
    if (got > 0 && pid) {
      target = live(data).find((p) => p.id == pid);
      if (!target) return { error: `"${it.product_name}": tanlangan mahsulot topilmadi` };
      if (unitOf(target) !== it.unit) return { error: `"${it.product_name}": o'lchov birligi boshqa (${unitOf(target)})` };
      // Komplektning tannarxi qismlariga bog'liq — unga qo'shib bo'lmaydi.
      if (arr(target.kit_parts).length) return { error: `"${target.name}" — komplekt. Yangi mahsulot qilib oching` };
    }
    plan.push({ it, got, target });
  }

  const now = new Date().toISOString();
  const from = branchName(t.from_branch_id);
  let received = 0;
  let receivedCost = 0;
  for (const { it, got, target } of plan) {
    it.received = got;
    const short = roundQty(it.quantity - got);
    if (short > 0) {
      it.short_open = short;
      t.shortage = 'ochiq';
    }
    if (!(got > 0)) continue;
    received += got;
    const p = target || newProduct(data, it, now);
    const pieces = it.cost_layers ? headPieces(it.cost_layers, got) : [{ q: got, c: it.unit_cost }];
    // Kam kelgan qismi jo'natganda qoladi (keyin topiladi yoki yo'qolgan bo'ladi).
    if (it.cost_layers) it.cost_layers = tailPieces(it.cost_layers, short);
    receivedCost += piecesValue(pieces);
    if (target) {
      // Kirimdagi qoida: tannarx oxirgi kelgan molniki bo'ladi.
      applyCostFields(p, { costPrice: it.last_cost ?? it.unit_cost, cost_currency: it.copy?.cost_currency || 'UZS', cost_usd: it.copy?.cost_usd ?? null });
      const taken = new Set(live(data).flatMap(codesOf));
      const extra = arr(it.codes).filter((c) => !taken.has(c));
      if (extra.length) p.alt_barcodes = [...arr(p.alt_barcodes), ...extra];
    }
    addStock(p, loc, got, { layers: pieces.map((x) => ({ q: x.q, c: x.c, at: now, ...(x.usd ? { usd: x.usd } : {}) })) });
    p.updated_at = now;
    it.to_product_id = p.id;
    logStockMovement(data, {
      product_id: p.id, product_name: p.name, type: 'filialdan', location_id: loc, quantity_delta: got, unit_cost: piecesUnit(pieces, it.unit_cost),
      source_type: 'branch_transfer', source_id: t.id, performed_by: by, created_at: now,
      note: `Keldi: ${from} (#${t.id})${t.note ? ` — ${t.note}` : ''}`,
    });
  }
  t.status = received > 0 ? 'qabul' : 'qaytdi';
  t.received_by = by || "Noma'lum";
  t.received_at = now;
  t.to_location_id = loc;
  t.received_cost = Math.round(receivedCost);
  writeShared();
  writeData(data);
  return { transfer: t };
}

export function cancelTransfer(t, by) {
  if (t.status !== 'yolda') return { error: "Bu jo'natma allaqachon yakunlangan" };
  const now = new Date().toISOString();
  for (const it of t.items) giveBack(t, it, it.quantity, by, `Jo'natma bekor qilindi (#${t.id})`, now);
  t.status = 'bekor';
  t.cancelled_by = by || "Noma'lum";
  t.cancelled_at = now;
  writeShared();
  writeData(branchData(t.from_branch_id));
  return { transfer: t };
}

// Kam kelgan mol nima bo'ldi: topildi → qoldiqqa, yo'qolgan → yo'qolganlar
// ro'yxatiga. Bir qismini hozir, qolganini keyin yopsa ham bo'ladi.
export function closeShortage(t, { lines, by }) {
  if (t.shortage !== 'ochiq') return { error: "Bu jo'natmada aniqlanmagan mahsulot yo'q" };
  const plan = [];
  for (const l of arr(lines)) {
    const it = t.items[l?.index];
    if (!it || plan.some((x) => x.it === it)) return { error: "Ro'yxat noto'g'ri. Sahifani yangilang" };
    const found = roundQty(l.found || 0);
    const lost = roundQty(l.lost || 0);
    const open = it.short_open || 0;
    if (!(found >= 0) || !(lost >= 0) || wrongDona(it.unit, found) || wrongDona(it.unit, lost)) return { error: `"${it.product_name}": sonni to'g'ri yozing` };
    if (found + lost > open + EPS) return { error: `"${it.product_name}": jami ${open} ${it.unit} kam kelgan, undan ko'p yozib bo'lmaydi` };
    if (found + lost > 0) plan.push({ it, found, lost });
  }
  if (plan.length === 0) return { error: "Nechta topilgani yoki yo'qolganini yozing" };
  const now = new Date().toISOString();
  for (const { it, found, lost } of plan) {
    if (found > 0) giveBack(t, it, found, by, `Kam kelgan edi, topildi (jo'natma #${t.id})`, now);
    // Avval qoldiqqa qaytadi, keyin yo'qolgan bo'lib chiqadi — jurnalda ikkalasi ham ko'rinadi.
    if (lost > 0) {
      const note = `Filialga jo'natilganda yo'qolgan: ${branchName(t.to_branch_id)} (#${t.id})`;
      giveBack(t, it, lost, by, `Kam kelgan (jo'natma #${t.id})`, now, (d, product, locationId, pieces) => writeOffLost(d, { product, locationId, quantity: lost, unitCost: it.unit_cost, pieces, note, performedBy: by }));
    }
    it.short_open = roundQty(it.short_open - found - lost);
    it.found = roundQty((it.found || 0) + found);
    it.lost = roundQty((it.lost || 0) + lost);
  }
  t.shortage_log = [...arr(t.shortage_log), { at: now, by: by || "Noma'lum", items: plan.map(({ it, found, lost }) => ({ name: it.product_name, found, lost })) }];
  if (t.items.every((it) => !(it.short_open > 0))) {
    t.shortage = 'yopildi';
    t.shortage_closed_by = by || "Noma'lum";
    t.shortage_closed_at = now;
  }
  writeShared();
  writeData(branchData(t.from_branch_id));
  return { transfer: t, changed: plan };
}

// Shu filialga boshqa filiallardan kelgan mollar tarixi (Ta'minotchilar sahifasi).
export function receivedTransfers(branchId, opt) {
  return sharedData().transfers.filter((t) => t.to_branch_id === branchId && t.status === 'qabul')
    .sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at)).map((t) => viewTransfer(t, branchId, opt));
}

// Sahifa uchun: tannarx faqat ruxsati borlarga.
export function viewTransfer(t, branchId, { cost = false, match = false } = {}) {
  const incoming = t.to_branch_id === branchId;
  return {
    id: t.id, status: t.status, incoming, shortage: t.shortage || null, 
    // Jurnal yozilmagan birinchi yozuvlar uchun — yopilgan vaqtidan.
    shortage_log: t.shortage_log || (t.shortage_closed_at ? [{ at: t.shortage_closed_at, by: t.shortage_closed_by, items: t.items.filter((it) => it.found > 0 || it.lost > 0).map((it) => ({ name: it.product_name, found: it.found || 0, lost: it.lost || 0 })) }] : []), note: t.note,
    from: branchName(t.from_branch_id), to: branchName(t.to_branch_id),
    sent_by: t.sent_by, sent_at: t.sent_at, received_by: t.received_by || '', received_at: t.received_at || null,
    cancelled_by: t.cancelled_by || '', cancelled_at: t.cancelled_at || null,
    ...(cost ? { total_cost: t.total_cost, received_cost: t.received_cost ?? null } : {}),
    items: t.items.map((it) => ({
      name: it.product_name, brand: it.copy?.brand || '', unit: it.unit, quantity: it.quantity, received: it.received ?? null,
      short_open: it.short_open || 0, found: it.found || 0, lost: it.lost || 0,
      ...(cost ? { unit_cost: it.unit_cost } : {}),
      ...(match && incoming && t.status === 'yolda' ? matchFor(branchData(branchId), it) : {}),
    })),
  };
}
