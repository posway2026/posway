// ---------------------------------------------------------------------
// (2026-12-22) INVENTARIZATSIYA — do'kon yoki omborni to'liq sanash.
//
// Sanash davomida savdo to'xtamaydi: har mol sanalgan PAYTDAGI Posway soni
// yozib qolinadi (line.system), farq = sanalgan − o'sha payt. Keyin sotilgani
// farqni buzmaydi. Mol bo'lib-bo'lib sanalayotganda (+1, +1) orada sotilsa —
// line.moved: qaysi biri sotilgani noma'lum, qaytadan sanash so'raladi.
//
// Qoldiq faqat "Yakunlash"da o'zgaradi:
//   kam    → Yo'qolganlar (yoki yaroqsiz) — tan narxda, foydaga tegmaydi;
//   ortiq  → avval ochiq yo'qolganlar "topildi", qolgani tuzatish bilan qo'shiladi;
//   sanalmagan mol o'zgarmaydi.
// ---------------------------------------------------------------------
import { piecesUnit } from './costLayers.js';
import { nextId } from '../db/store.js';
import { logStockMovement } from './stockMovements.js';
import { addStock, getStock, roundQty, resolveLocationId, locationName } from './locations.js';
import { liveProduct } from './productMerge.js';
import { writeOffLost, markFound, remainingLost } from './stockLosses.js';

const EPS = 1e-6;
const costOf = (p) => Number(p?.costPrice ?? p?.purchase_price ?? 0) || 0;
const live = (data) => (data.products || []).filter((p) => !p.is_deleted && !p.is_combo);

function list(data) {
  if (!Array.isArray(data.stock_counts)) data.stock_counts = [];
  return data.stock_counts;
}
export const findCount = (data, id) => list(data).find((c) => Number(c.id) === Number(id)) || null;
const linesOf = (c) => Object.values(c.lines || {});

export function startCount(data, { locationId, by }) {
  const loc = resolveLocationId(data, locationId);
  if (loc === null) return { error: "Qayerni sanaysiz (do'kon yoki ombor) — tanlang" };
  const open = list(data).find((c) => c.status === 'ochiq' && c.location_id === loc);
  if (open) return { error: `${locationName(data, loc)}da sanash boshlangan. O'shani davom ettiring` };
  const c = { id: nextId(data, 'stock_counts'), location_id: loc, status: 'ochiq', started_at: new Date().toISOString(), started_by: by || "Noma'lum", lines: {} };
  data.stock_counts.push(c);
  return { count: c };
}

export function setLine(data, c, { productId, qty, add = false, by }) {
  if (c.status !== 'ochiq') return { error: 'Bu sanash yakunlangan. Sahifani yangilang' };
  const p = live(data).find((x) => Number(x.id) === Number(productId));
  if (!p) return { error: 'Mahsulot topilmadi' };
  const key = String(p.id);
  if (qty === null || qty === '' || qty === undefined) {
    delete c.lines[key];
    return { product: p, line: null };
  }
  const n = roundQty(Number(qty));
  if (!Number.isFinite(Number(qty)) || n < 0 || n > 1e6) return { error: "Sonni to'g'ri yozing (0 yoki undan katta)" };
  if ((p.unit || 'dona') === 'dona' && Math.abs(n - Math.round(n)) > EPS) return { error: "Dona butun son bo'lishi kerak" };
  const system = getStock(p, c.location_id);
  const old = c.lines[key];
  const now = new Date().toISOString();
  const rev = (old?.rev || 0) + 1;
  c.rev = (c.rev || 0) + 1;
  c.lines[key] = add && old
    ? { ...old, qty: roundQty(old.qty + n), at: now, first_at: old.first_at || old.at, by, rev, moved: old.moved || Math.abs(old.system - system) > EPS }
    : { product_id: p.id, qty: n, system, at: now, first_at: old?.first_at || old?.at || now, by, rev };
  return { product: p, line: c.lines[key] };
}

// Sanash oynasi: joydagi hamma mahsulot, sanalgani bilan.
export function countView(data, c, { full = false, cost = false } = {}) {
  const rows = live(data).map((p) => {
    const l = c.lines?.[String(p.id)];
    const stock = getStock(p, c.location_id);
    return {
      id: p.id, name: p.name, brand: p.brand || '', part_type: p.part_type || '', unit: p.unit || 'dona',
      codes: [p.barcode, ...(p.alt_barcodes || [])].map((x) => String(x || '').trim()).filter(Boolean),
      has_stock: stock > EPS,
      ...lineView(p, l, { full, cost }),
    };
  });
  return { ...head(data, c), rows };
}

export function lineView(p, l, { full = false, cost = false } = {}) {
  if (!l) return { counted: null };
  return {
    counted: l.qty, moved: !!l.moved, rev: l.rev || 0, at: l.at, first_at: l.first_at || l.at, by: l.by,
    // Farqni faqat tasdiqlaydigan odam ko'radi: sanovchi Posway soniga moslab yozib qo'ymasin.
    ...(full ? { system: l.system, diff: roundQty(l.qty - l.system), ...(cost ? { cost: costOf(p) } : {}) } : {}),
  };
}

function head(data, c) {
  return {
    id: c.id, status: c.status, location_id: c.location_id, location: locationName(data, c.location_id),
    started_at: c.started_at, started_by: c.started_by, finished_at: c.finished_at || null, finished_by: c.finished_by || '',
    counted: c.result ? c.result.counted : linesOf(c).length,
  };
}

const tagOf = (c) => `Inventarizatsiya #${c.id}`;
const moneySum = (a) => Math.round(a.reduce((s, i) => s + Math.abs(i.applied || 0) * i.cost, 0));

// Bitta molning farqini qoldiqqa qo'llaydi va qator yozuvini qaytaradi.
function applyRow(data, c, p, row, by) {
  const loc = c.location_id;
  const tag = tagOf(c);
  const diff = roundQty(row.counted - row.system);
  const out = { ...row, diff, applied: 0, found: 0, reason: diff < 0 ? (row.reason === 'yaroqsiz' ? 'yaroqsiz' : 'yoqolgan') : undefined };
  if (diff < -EPS) {
    // Sanalgandan keyin sotilib ketgan bo'lsa — manfiyga tushmaydi.
    const lost = Math.min(-diff, Math.max(0, getStock(p, loc)));
    out.applied = -lost;
    if (lost > EPS) out.cost = writeOffLost(data, { product: p, locationId: loc, quantity: lost, unitCost: row.cost, reason: out.reason, performedBy: by, note: `${tag}: Posway ${row.system}, sanaldi ${row.counted}` });
  } else if (diff > EPS) {
    let left = diff;
    for (const loss of data.stock_losses || []) {
      if (left <= EPS) break;
      if (Number(loss.product_id) !== Number(p.id) || Number(loss.location_id) !== loc) continue;
      const take = Math.min(left, remainingLost(loss));
      if (take <= EPS) continue;
      const r = markFound(data, { lossId: loss.id, quantity: take, locationId: loc, note: tag, performedBy: by });
      if (r.error) continue;
      left = roundQty(left - take);
      out.found = roundQty(out.found + take);
    }
    if (left > EPS) move(data, c, p, left, { cost: row.cost, by, note: `${tag}: ortiqcha chiqdi (Posway ${row.system}, sanaldi ${row.counted})` });
    out.applied = diff;
  }
  return out;
}

function move(data, c, p, qty, { cost, by, note, source = 'stock_count' }) {
  const out = addStock(p, c.location_id, qty, qty > 0 ? { layers: [{ q: qty, c: cost, at: '' }] } : { take: { cost } });
  p.updated_at = new Date().toISOString();
  logStockMovement(data, {
    product_id: p.id, product_name: p.name, type: 'tuzatish', location_id: c.location_id, quantity_delta: qty, unit_cost: qty > 0 ? cost : piecesUnit(out, cost),
    source_type: source, source_id: c.id, performed_by: by, note,
  });
}

function sumUp(c, items) {
  const short = items.filter((i) => i.diff < 0);
  const extra = items.filter((i) => i.diff > 0);
  c.result = { counted: items.length, same: items.length - short.length - extra.length, short: short.length, short_sum: moneySum(short), extra: extra.length, extra_sum: moneySum(extra), items };
}

export function finishCount(data, c, { reasons = {}, by }) {
  if (c.status !== 'ochiq') return { error: 'Bu sanash yakunlangan. Sahifani yangilang' };
  const byId = new Map(live(data).map((p) => [Number(p.id), p]));
  const lines = linesOf(c).filter((l) => byId.has(Number(l.product_id))); // sanash paytida o'chirilgan/qo'shilgan mol o'tkazib yuboriladi
  if (lines.length === 0) return { error: 'Hali hech narsa sanalmagan' };
  const moved = lines.filter((l) => l.moved);
  if (moved.length > 0) return { error: `Sanash paytida qoldig'i o'zgargan, qaytadan sanang: ${moved.slice(0, 5).map((l) => byId.get(Number(l.product_id)).name).join(', ')}` };
  // Hamma sanalgan mol saqlanadi (faqat farqi borlari emas) — keyin ko'rish va tahrirlash uchun.
  const items = lines.map((l) => {
    const p = byId.get(Number(l.product_id));
    return applyRow(data, c, p, { product_id: p.id, name: p.name, unit: p.unit || 'dona', system: l.system, counted: l.qty, cost: costOf(p), by: l.by, at: l.at, reason: reasons?.[String(p.id)] }, by);
  });
  sumUp(c, items);
  c.status = 'tugadi';
  c.finished_at = new Date().toISOString();
  c.finished_by = by || "Noma'lum";
  delete c.lines;
  return { count: c };
}

// ---------- Yakunlangan sanashni tuzatish / o'chirish ----------
// Sanash qoldiqqa nima qilgani yozuvlardagi "Inventarizatsiya #N" izohidan topiladi.
function effectOf(data, c, row) {
  const tag = tagOf(c);
  const losses = (data.stock_losses || []).filter((l) => Number(l.product_id) === Number(row.product_id) && String(l.note || '').startsWith(`${tag}:`));
  // Yo'qolgan deb yozilganining bir qismi keyin topilgan bo'lsa — u allaqachon qoldiqda.
  const back = roundQty(losses.reduce((s, l) => s + (l.reason === 'yoqolgan' ? remainingLost(l) : Number(l.quantity) || 0), 0));
  const founds = (data.stock_losses || []).filter((l) => Number(l.product_id) === Number(row.product_id))
    .flatMap((l) => (l.found || []).filter((x) => x.note === tag).map((entry) => ({ loss: l, entry })));
  const found = roundQty(founds.reduce((s, x) => s + (Number(x.entry.quantity) || 0), 0));
  const added = row.diff > EPS ? roundQty(row.diff - found) : 0;
  return { losses, back, founds, found, added, undo: roundQty(back - found - added) };
}

function undoRow(data, c, p, row, e, by, why) {
  const note = `${tagOf(c)} ${why}`;
  if (e.losses.length) data.stock_losses = data.stock_losses.filter((l) => !e.losses.includes(l));
  for (const { loss, entry } of e.founds) loss.found = loss.found.filter((x) => x !== entry);
  if (e.back > EPS) move(data, c, p, e.back, { cost: row.cost, by, note, source: 'stock_loss' });
  if (e.found > EPS) move(data, c, p, -e.found, { cost: row.cost, by, note, source: 'stock_loss' });
  if (e.added > EPS) move(data, c, p, -e.added, { cost: row.cost, by, note });
}

export function editCount(data, c, { productId, qty, reason, by }) {
  if (c.status !== 'tugadi') return { error: "Bu sanashni tahrirlab bo'lmaydi" };
  const i = (c.result?.items || []).findIndex((x) => Number(x.product_id) === Number(productId));
  if (i < 0) return { error: "Bu mahsulot sanashda yo'q" };
  const row = c.result.items[i];
  const p = liveProduct(data, row.product_id);
  if (!p || p.is_deleted) return { error: `"${row.name}" o'chirilgan. Avval mahsulotni tiklang` };
  const n = roundQty(Number(qty));
  if (qty === '' || qty == null || !Number.isFinite(Number(qty)) || n < 0 || n > 1e6) return { error: "Sonni to'g'ri yozing (0 yoki undan katta)" };
  if (row.unit === 'dona' && Math.abs(n - Math.round(n)) > EPS) return { error: "Dona butun son bo'lishi kerak" };
  const e = effectOf(data, c, row);
  const after = roundQty(getStock(p, c.location_id) + e.undo + (n - row.system));
  if (after < -EPS) return { error: `"${row.name}": shundan keyin sotilgan, bunday yozilsa qoldiq ${after} bo'lib qoladi. Hozirgi qoldiqni qaytadan sanang` };
  undoRow(data, c, p, row, e, by, 'tahrirlandi');
  const next = applyRow(data, c, p, { ...row, counted: n, reason: reason || row.reason }, by);
  const items = [...c.result.items];
  items[i] = { ...next, product_id: row.product_id, edited_by: by, edited_at: new Date().toISOString(), counted_first: row.counted_first ?? row.counted };
  sumUp(c, items);
  return { count: c };
}

export function deleteCount(data, c, by) {
  if (c.status === 'ochiq') return { error: 'Sanash hali tugamagan. Avval bekor qiling' };
  const plan = [];
  for (const row of c.result?.items || []) {
    const e = effectOf(data, c, row);
    if (Math.abs(e.undo) <= EPS && !e.losses.length && !e.founds.length) continue;
    const p = liveProduct(data, row.product_id);
    if (!p || p.is_deleted) return { error: `"${row.name}" o'chirilgan. Avval mahsulotni tiklang` };
    if (getStock(p, c.location_id) + e.undo < -EPS) return { error: `"${row.name}": ortiqcha chiqqani sotilib ketgan, shuning uchun bu sanashni o'chirib bo'lmaydi` };
    plan.push([p, row, e]);
  }
  for (const [p, row, e] of plan) undoRow(data, c, p, row, e, by, "o'chirildi");
  c.status = 'ochirilgan'; // ro'yxatda ko'rinmaydi, izi qoladi
  c.deleted_at = new Date().toISOString();
  c.deleted_by = by || "Noma'lum";
  return { count: c };
}

export function cancelCount(c, by) {
  if (c.status !== 'ochiq') return { error: 'Bu sanash yakunlangan. Sahifani yangilang' };
  c.result = { counted: linesOf(c).length, same: 0, short: 0, short_sum: 0, extra: 0, extra_sum: 0, items: [] };
  c.status = 'bekor';
  c.finished_at = new Date().toISOString();
  c.finished_by = by || "Noma'lum";
  delete c.lines;
  return { count: c };
}

export function listCounts(data, { full = false, cost = false } = {}) {
  const rows = [...list(data)].sort((a, b) => b.id - a.id);
  return {
    open: rows.filter((c) => c.status === 'ochiq').map((c) => head(data, c)),
    done: full ? rows.filter((c) => !['ochiq', 'ochirilgan'].includes(c.status)).slice(0, 50).map((c) => {
      const { items, short_sum: s, extra_sum: e, ...r } = c.result || { items: [] };
      return { ...head(data, c), ...r, ...(cost ? { short_sum: s, extra_sum: e } : {}), items: cost ? items : items.map(({ cost: _c, ...x }) => x) };
    }) : [],
  };
}
