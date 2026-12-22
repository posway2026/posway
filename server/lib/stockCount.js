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
import { nextId } from '../db/store.js';
import { logStockMovement } from './stockMovements.js';
import { addStock, getStock, roundQty, resolveLocationId, locationName } from './locations.js';
import { writeOffLost, markFound, remainingLost } from './stockLosses.js';

const EPS = 1e-6;
const costOf = (p) => Number(p?.costPrice ?? p?.purchase_price ?? 0) || 0;
const live = (data) => (data.products || []).filter((p) => !p.is_deleted);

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
    ? { ...old, qty: roundQty(old.qty + n), at: now, by, rev, moved: old.moved || Math.abs(old.system - system) > EPS }
    : { product_id: p.id, qty: n, system, at: now, by, rev };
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
    counted: l.qty, moved: !!l.moved, rev: l.rev || 0, at: l.at, by: l.by,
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

export function finishCount(data, c, { reasons = {}, by }) {
  if (c.status !== 'ochiq') return { error: 'Bu sanash yakunlangan. Sahifani yangilang' };
  const byId = new Map(live(data).map((p) => [Number(p.id), p]));
  const lines = linesOf(c).filter((l) => byId.has(Number(l.product_id))); // sanash paytida o'chirilgan/qo'shilgan mol o'tkazib yuboriladi
  if (lines.length === 0) return { error: 'Hali hech narsa sanalmagan' };
  const moved = lines.filter((l) => l.moved);
  if (moved.length > 0) return { error: `Sanash paytida qoldig'i o'zgargan, qaytadan sanang: ${moved.slice(0, 5).map((l) => byId.get(Number(l.product_id)).name).join(', ')}` };

  const loc = c.location_id;
  const tag = `Inventarizatsiya #${c.id}`;
  const items = [];
  for (const l of lines) {
    const p = byId.get(Number(l.product_id));
    const diff = roundQty(l.qty - l.system);
    if (Math.abs(diff) <= EPS) continue;
    const cost = costOf(p);
    const row = { product_id: p.id, name: p.name, unit: p.unit || 'dona', system: l.system, counted: l.qty, diff, cost, by: l.by };
    if (diff < 0) {
      // Sanalgandan keyin sotilib ketgan bo'lsa — manfiyga tushmaydi.
      const lost = Math.min(-diff, getStock(p, loc));
      row.reason = reasons?.[String(p.id)] === 'yaroqsiz' ? 'yaroqsiz' : 'yoqolgan';
      row.applied = -lost;
      if (lost > EPS) writeOffLost(data, { product: p, locationId: loc, quantity: lost, unitCost: cost, reason: row.reason, performedBy: by, note: `${tag}: Posway ${l.system}, sanaldi ${l.qty}` });
    } else {
      let left = diff;
      let found = 0;
      for (const loss of data.stock_losses || []) {
        if (left <= EPS) break;
        if (Number(loss.product_id) !== Number(p.id) || Number(loss.location_id) !== loc) continue;
        const take = Math.min(left, remainingLost(loss));
        if (take <= EPS) continue;
        const r = markFound(data, { lossId: loss.id, quantity: take, locationId: loc, note: tag, performedBy: by });
        if (r.error) continue;
        left = roundQty(left - take);
        found = roundQty(found + take);
      }
      if (left > EPS) {
        addStock(p, loc, left);
        p.updated_at = new Date().toISOString();
        logStockMovement(data, {
          product_id: p.id, product_name: p.name, type: 'tuzatish', location_id: loc, quantity_delta: left, unit_cost: cost,
          source_type: 'stock_count', source_id: c.id, performed_by: by, note: `${tag}: ortiqcha chiqdi (Posway ${l.system}, sanaldi ${l.qty})`,
        });
      }
      row.found = found;
      row.applied = diff;
    }
    items.push(row);
  }
  const short = items.filter((i) => i.diff < 0);
  const extra = items.filter((i) => i.diff > 0);
  const sum = (a) => Math.round(a.reduce((s, i) => s + Math.abs(i.applied) * i.cost, 0));
  c.result = { counted: lines.length, same: lines.length - items.length, short: short.length, short_sum: sum(short), extra: extra.length, extra_sum: sum(extra), items };
  c.status = 'tugadi';
  c.finished_at = new Date().toISOString();
  c.finished_by = by || "Noma'lum";
  delete c.lines;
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
    done: full ? rows.filter((c) => c.status !== 'ochiq').slice(0, 50).map((c) => {
      const { items, short_sum: s, extra_sum: e, ...r } = c.result || { items: [] };
      return { ...head(data, c), ...r, ...(cost ? { short_sum: s, extra_sum: e } : {}), items: cost ? items : items.map(({ cost: _c, ...x }) => x) };
    }) : [],
  };
}
