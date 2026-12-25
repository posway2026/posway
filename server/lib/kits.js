// ---------------------------------------------------------------------
// RAZBORKA (KOMPLEKT → QISMLAR)
//
// Ba'zi tovar ham butunligicha (masalan "Damas pechka korpus" zbor holda),
// ham qismlarga bo'lib sotiladi — har bir qismning o'z narxi bor.
//
// Model:
//   - Komplekt — oddiy mahsulot, unda kit_parts: [{ product_id, qty_per }].
//   - Har bir qism — ALOHIDA oddiy mahsulot (kit_parent_id = komplekt id,
//     kit_qty_per = 1 komplektda nechta). O'z qoldig'i, narxi, tannarxi bor.
//   - "Razbor" — 1 (yoki N) komplekt qoldiqdan ayiriladi va uning qismlari
//     qoldiqqa qo'shiladi. Komplekt TANNARXI qismlarga ularning SOTISH
//     NARXI ulushiga qarab bo'linadi:
//        qism tannarxi = komplekt tannarxi × (qism narxi × soni) / Σ(narx × soni)
//     Yaxlitlashdan qolgan qoldiq oxirgi qismga beriladi — shuning uchun
//     qismlar tannarxi yig'indisi komplekt tannarxiga AYNAN teng: ombor
//     qiymati ham, foyda ham hech qachon "suzib" ketmaydi.
//
// Razbor kassada avtomatik bo'ladi: qism do'konda yo'q bo'lsa-yu, komplekt
// bo'lsa — sotuvda kerakli miqdorda komplekt o'zi ochiladi. Mahsulotlar
// sahifasida qo'lda "🔧 Razbor" ham qilish mumkin.
//
// Har bir razbor harakatlar jurnaliga 'razbor' turi bilan yoziladi va
// data.kit_disassemblies ga to'liq yozuv sifatida saqlanadi.
// ---------------------------------------------------------------------

import { nextId } from '../db/store.js';
import { addStock, getStock, roundQty } from './locations.js';
import { logStockMovement } from './stockMovements.js';
import { piecesUnit, piecesValue, quoteCost, piecesQty, nextCost } from './costLayers.js';

function num(x) {
  return Number(x) || 0;
}

function r2(x) {
  return Math.round(num(x) * 100) / 100;
}

export function productCost(p) {
  return num(p?.costPrice ?? p?.purchase_price);
}

export function findProduct(data, id) {
  return (data.products || []).find((p) => Number(p.id) === Number(id)) || null;
}

// Komplektning faol qismlari (o'chirilmaganlari) — tartibi saqlanadi.
export function kitParts(data, kit) {
  if (!kit || !Array.isArray(kit.kit_parts)) return [];
  return kit.kit_parts
    .map((kp) => ({ ...kp, product: findProduct(data, kp.product_id) }))
    .filter((kp) => kp.product && !kp.product.is_deleted && num(kp.qty_per) > 0);
}

// (2026-12-25) Ko'rsatish tartibi: chap — chapda, o'ng — o'ngda. Hisobga tegmaydi.
const sideRank = (name) => (/(^|\s)chap$/i.test(name) ? 0 : /(^|\s)o['‘’`ʻ]ng$/i.test(name) ? 1 : -1);
export function leftFirst(parts) {
  if (parts.length !== 2 || parts.map((k) => sideRank(String(k.name || '').trim())).sort().join() !== '0,1') return parts;
  return [...parts].sort((a, b) => sideRank(String(a.name).trim()) - sideRank(String(b.name).trim()));
}

export function isKit(p) {
  return !!p && !p.is_deleted && Array.isArray(p.kit_parts) && p.kit_parts.length > 0;
}

// Komplekt tannarxining qismlarga bo'linishi (1 komplekt uchun).
// Natija: [{ product_id, qty_per, total_cost, unit_cost }] — total_cost'lar
// yig'indisi = komplekt tannarxi (aniq, 2 xona aniqlikda).
export function allocateKitCost(data, kit, kitCost = productCost(kit)) {
  const parts = kitParts(data, kit);
  if (parts.length === 0) return [];
  // (2026-12-24) Tannarx qo'lda bo'lingan bo'lsa (masalan teng) — o'sha ulush, bo'lmasa narx ulushi.
  const byHand = parts.every((kp) => num(kp.cost_share) > 0);
  const weights = parts.map((kp) => (byHand ? num(kp.cost_share) : num(kp.product.sale_price) * num(kp.qty_per)));
  const totalWeight = weights.reduce((s, w) => s + w, 0);
  // Narxlar kiritilmagan bo'lsa — dona soniga qarab teng bo'linadi.
  const fallback = parts.map((kp) => num(kp.qty_per));
  const fallbackTotal = fallback.reduce((s, w) => s + w, 0);
  const useWeights = totalWeight > 0 ? weights : fallback;
  const sumW = totalWeight > 0 ? totalWeight : fallbackTotal;

  let allocated = 0;
  return parts.map((kp, i) => {
    let total;
    if (i === parts.length - 1) total = r2(kitCost - allocated);
    else total = r2((kitCost * useWeights[i]) / sumW);
    allocated = r2(allocated + total);
    return {
      product_id: kp.product.id,
      name: kp.product.name,
      qty_per: num(kp.qty_per),
      sale_price: num(kp.product.sale_price),
      total_cost: total,
      unit_cost: r2(total / num(kp.qty_per)),
      unit_cost_exact: total / num(kp.qty_per),
    };
  });
}

// (2026-12-24) Qism HOZIR sotilsa qaysi tannarxdan ketadi: o'zi alohida turgan
// bo'lsa — o'ziniki, bo'lmasa komplekt ulushidan (sotuvda komplekt ochiladi).
export function partCostNow(data, part, locationId) {
  const kit = part?.kit_parent_id != null ? findProduct(data, part.kit_parent_id) : null;
  if (!isKit(kit) || getStock(part, locationId) > 1e-6) return { next: nextCost(part), last: productCost(part) };
  const share = (cost) => allocateKitCost(data, kit, cost).find((a) => Number(a.product_id) === Number(part.id))?.unit_cost_exact || 0;
  return { next: share(nextCost(kit)) || nextCost(part), last: share(productCost(kit)) || productCost(part) };
}

// N ta komplektni shu joyda qismlarga ajratadi. Avval tekshiradi, keyin
// o'zgartiradi (rad etilsa hech narsa o'zgarmaydi).
export function disassembleKit(data, kit, locationId, count, { performed_by = "Noma'lum", source_type = 'manual', source_id = null, note = '' } = {}) {
  const n = Math.round(num(count));
  if (!isKit(kit)) return { error: `"${kit?.name || 'Mahsulot'}" komplekt emas (qismlari kiritilmagan)` };
  if (!(n > 0)) return { error: "Razbor soni noto'g'ri" };
  const here = getStock(kit, locationId);
  if (here + 1e-6 < n) return { error: `"${kit.name}" bu joyda yetarli emas (bor: ${here}, kerak: ${n})` };
  if (kitParts(data, kit).length === 0) return { error: `"${kit.name}" qismlari topilmadi` };

  // Komplekt ham eng eski partiyasidan ochiladi, qiymati qismlarga to'liq o'tadi.
  const kitCost = piecesUnit(addStock(kit, locationId, -n), productCost(kit));
  const alloc = allocateKitCost(data, kit, kitCost);
  logStockMovement(data, {
    product_id: kit.id,
    product_name: kit.name,
    type: 'razbor',
    location_id: locationId,
    quantity_delta: -n,
    unit_cost: kitCost,
    source_type,
    source_id,
    performed_by,
    note: note || `Qismlarga ajratildi: ${alloc.map((a) => `${a.name} ×${roundQty(a.qty_per * n)}`).join(', ')}`,
  });

  const partsOut = [];
  for (const a of alloc) {
    const part = findProduct(data, a.product_id);
    const addQty = roundQty(a.qty_per * n);
    // Qismlar alohida partiya bo'lib qo'shiladi: ombordagi qiymat aynan
    // "eski qiymat + ajratilgan ulush"ga teng.
    const newCost = r2(a.unit_cost_exact);
    addStock(part, locationId, addQty, { cost: a.unit_cost_exact });
    part.costPrice = newCost;
    part.purchase_price = newCost;
    part.cost_currency = 'UZS';
    part.cost_usd = null;
    part.updated_at = new Date().toISOString();
    logStockMovement(data, {
      product_id: part.id,
      product_name: part.name,
      type: 'razbor',
      location_id: locationId,
      quantity_delta: addQty,
      unit_cost: a.unit_cost,
      source_type,
      source_id,
      performed_by,
      note: `«${kit.name}» komplektidan (${n} ta)`,
    });
    partsOut.push({ product_id: part.id, name: part.name, quantity: addQty, unit_cost: a.unit_cost, total_cost: r2(a.total_cost * n) });
  }

  if (!Array.isArray(data.kit_disassemblies)) data.kit_disassemblies = [];
  const rec = {
    id: nextId(data, 'kit_disassemblies'),
    kit_id: kit.id,
    kit_name: kit.name,
    count: n,
    kit_unit_cost: kitCost,
    location_id: locationId,
    parts: partsOut,
    source_type,
    source_id,
    performed_by,
    created_at: new Date().toISOString(),
  };
  data.kit_disassemblies.push(rec);
  kit.updated_at = new Date().toISOString();
  return { ok: true, record: rec };
}

// ---------------------------------------------------------------------
// (2026-12-22) YIG'ISH VA KOMBO
//
// Yig'ish — razborning teskarisi: alohida qolgan o'ng + chap yana komplekt
// narxida sotiladi. Qismlar qoldiqdan chiqadi, komplekt qo'shiladi; komplekt
// tannarxi = ishlatilgan qismlar tannarxi, ombor qiymati o'zgarmaydi.
//
// Kombo — har xil mollar to'plami bitta narxda (moy + filtr). O'z qoldig'i
// YO'Q (doim 0): is_combo, combo_parts: [{ product_id, qty_per }]. Sotilganda
// mollardan o'zi yig'iladi, qaytarilganda yana mollarga ajraladi.
// ---------------------------------------------------------------------

export function isCombo(p) {
  return !!p && !!p.is_combo && !p.is_deleted;
}

// Kombodagi mollar. Bittasi o'chirilgan bo'lsa — null (sotib bo'lmaydi).
export function comboParts(data, combo) {
  const links = Array.isArray(combo?.combo_parts) ? combo.combo_parts : [];
  const parts = links.map((kp) => ({ product_id: Number(kp.product_id), qty_per: num(kp.qty_per), product: findProduct(data, kp.product_id) }));
  if (parts.length === 0 || parts.some((kp) => !kp.product || kp.product.is_deleted || !(kp.qty_per > 0))) return null;
  return parts;
}

const setParts = (data, p) => (isCombo(p) ? comboParts(data, p) || [] : kitParts(data, p));

// Komplekti hali ochilmagan qismning tannarxi 0 turadi — ochilganda bo'ladigani olinadi.
export function partCost(data, p) {
  if (productCost(p) > 0 || p.kit_parent_id == null) return productCost(p);
  const kit = findProduct(data, p.kit_parent_id);
  return (isKit(kit) && allocateKitCost(data, kit).find((a) => Number(a.product_id) === Number(p.id))?.unit_cost) || 0;
}

// Kombo tannarxi — hozirgi mollar tannarxi yig'indisi.
export function comboCost(data, combo) {
  return r2((comboParts(data, combo) || []).reduce((s, kp) => s + (num(kp.product.quantity) > 0 ? quoteCost(kp.product, kp.qty_per) : partCost(data, kp.product) * kp.qty_per), 0));
}

export function assembleSet(data, set, locationId, count, { performed_by = "Noma'lum", source_type = 'manual', source_id = null, force = false } = {}) {
  const n = Math.round(num(count));
  const parts = setParts(data, set);
  if (parts.length === 0) return { error: `"${set?.name || 'Mahsulot'}" ichidagi mahsulotlar topilmadi` };
  if (!(n > 0)) return { error: "Yig'ish soni noto'g'ri" };
  if (!force) {
    for (const kp of parts) {
      const have = getStock(kp.product, locationId);
      const want = roundQty(num(kp.qty_per) * n);
      if (have + 1e-6 < want) return { error: `"${kp.product.name}" yetarli emas (bor: ${have}, kerak: ${want})` };
    }
  }
  let value = 0;
  const out = [];
  const taken = [];
  for (const kp of parts) {
    const q = roundQty(num(kp.qty_per) * n);
    const pieces = addStock(kp.product, locationId, -q);
    const cost = piecesUnit(pieces, productCost(kp.product));
    value += piecesValue(pieces);
    taken.push({ product_id: kp.product.id, pieces });
    kp.product.updated_at = new Date().toISOString();
    logStockMovement(data, {
      product_id: kp.product.id, product_name: kp.product.name, type: 'yigish', location_id: locationId,
      quantity_delta: -q, unit_cost: cost, source_type, source_id, performed_by, note: `«${set.name}» uchun (${n} ta)`,
    });
    out.push({ product_id: kp.product.id, name: kp.product.name, quantity: -q, unit_cost: cost, total_cost: r2(-cost * q) });
  }
  // Kombo qaytarilsa, mollari o'zi chiqqan partiyalarga tushishi uchun — parts.
  addStock(set, locationId, n, { layers: [{ q: n, c: value / n, at: new Date().toISOString(), ...(isCombo(set) ? { parts: taken } : {}) }] });
  const cost = r2(value / n);
  // Tannarx o'zgarmagan bo'lsa tegilmaydi (dollar bog'lanishi ham qoladi).
  if (Math.abs(cost - productCost(set)) > 0.02) {
    set.costPrice = cost;
    set.purchase_price = cost;
    set.cost_currency = 'UZS';
    set.cost_usd = null;
  }
  set.updated_at = new Date().toISOString();
  logStockMovement(data, {
    product_id: set.id, product_name: set.name, type: 'yigish', location_id: locationId,
    quantity_delta: n, unit_cost: r2(value / n), source_type, source_id, performed_by,
    note: `Yig'ildi: ${parts.map((kp) => `${kp.product.name} ×${roundQty(num(kp.qty_per) * n)}`).join(', ')}`,
  });
  if (!Array.isArray(data.kit_disassemblies)) data.kit_disassemblies = [];
  data.kit_disassemblies.push({
    id: nextId(data, 'kit_disassemblies'), kind: 'yigish', kit_id: set.id, kit_name: set.name, count: n, kit_unit_cost: r2(value / n),
    location_id: locationId, parts: out, source_type, source_id, performed_by, created_at: new Date().toISOString(),
  });
  return { ok: true };
}

// Mijoz komboni qaytardi (yoki dastavkada qaytdi): u o'z qoldig'ida turmaydi —
// darrov mollarga ajraladi. Tannarx mollarning hozirgi tannarxi ulushida bo'linadi.
export function releaseCombo(data, combo, locationId, count, { performed_by = "Noma'lum", source_type = 'sale', source_id = null, unitCost = null, links = null, pieces = null } = {}) {
  const n = roundQty(num(count));
  // Sotilgan paytdagi tarkibi bo'yicha: kombo keyin o'zgartirilgan bo'lishi mumkin.
  const follow = (id) => { let p = findProduct(data, id); while (p?.merged_into != null) p = findProduct(data, p.merged_into); return p; };
  const parts = (links || combo.combo_parts || []).map((kp) => ({ qty_per: num(kp.qty_per), product: follow(kp.product_id) })).filter((kp) => kp.product && kp.qty_per > 0);
  if (parts.length === 0 || !(n > 0)) return;
  const cost = unitCost ?? productCost(combo);
  addStock(combo, locationId, -n, { take: { pieces, newest: true } });
  logStockMovement(data, {
    product_id: combo.id, product_name: combo.name, type: 'razbor', location_id: locationId,
    quantity_delta: -n, unit_cost: cost, source_type, source_id, performed_by, note: 'Qaytgan kombo mahsulotlarga ajratildi',
  });
  const layers = (pieces || []).flatMap((x) => (x.parts || []).map((y) => ({ ...y, for: follow(y.product_id)?.id })));
  const exact = layers.length > 0 && parts.every((kp) => Math.abs(piecesQty(layers.filter((x) => Number(x.for) === Number(kp.product.id)).flatMap((x) => x.pieces)) - roundQty(kp.qty_per * n)) < 1e-3);
  const now = parts.reduce((s, kp) => s + productCost(kp.product) * kp.qty_per, 0);
  const perAll = parts.reduce((s, kp) => s + kp.qty_per, 0);
  for (const kp of parts) kp.back = now > 0 ? productCost(kp.product) * (cost / now) : cost / perAll;
  for (const kp of parts) {
    const q = roundQty(kp.qty_per * n);
    // Sotilganda qaysi partiyalardan yig'ilgan bo'lsa — o'shalarga. Eski
    // cheklarda bu yozilmagan: hozirgi tannarx ulushida bo'linadi.
    const own = exact ? layers.filter((x) => Number(x.for) === Number(kp.product.id)).flatMap((x) => x.pieces) : null;
    const back = own ? piecesUnit(own, kp.back) : kp.back;
    addStock(kp.product, locationId, q, own ? { layers: own } : { layers: [{ q, c: kp.back, at: '' }] });
    kp.product.updated_at = new Date().toISOString();
    logStockMovement(data, {
      product_id: kp.product.id, product_name: kp.product.name, type: 'razbor', location_id: locationId,
      quantity_delta: q, unit_cost: r2(back), source_type, source_id, performed_by, note: `Qaytgan «${combo.name}» kombosidan`,
    });
  }
}

// Kassa uchun reja (hech narsani o'zgartirmaydi):
//   1) qism yetmasa — komplekt ochiladi;  2) komplekt yetmasa — alohida
//   qolgan qismlardan yig'iladi;  3) kombo — doim mollaridan yig'iladi.
// neededByProduct: { [product_id]: miqdor }
// Natija: { plan: [{ op: 'ajrat'|'yig', kit, count }], adds, uses } yoki { error }.
// force — internetsiz chek: mol berib bo'lingan, kombo mollari minusga ham tushadi.
export function planSets(data, neededByProduct, locationId, { force = false } = {}) {
  const need = {};
  for (const [pid, q] of Object.entries(neededByProduct)) need[Number(pid)] = num(q);
  const add = (map, id, q) => { map[Number(id)] = roundQty((map[Number(id)] || 0) + q); };
  const adds = {};
  const uses = {};

  const combos = [];
  for (const [pid, q] of Object.entries({ ...need })) {
    const p = findProduct(data, pid);
    if (!isCombo(p)) continue;
    const parts = comboParts(data, p);
    if (!parts) return { error: `"${p.name}" kombosidagi mahsulot o'chirilgan. Komboni tahrirlang` };
    const count = Math.ceil(q - Math.max(0, getStock(p, locationId)) - 1e-9);
    if (count <= 0) continue;
    combos.push({ op: 'yig', kit: p, count });
    for (const kp of parts) add(need, kp.product.id, kp.qty_per * count);
  }

  const kitsNeeded = new Map(); // kitId -> ochiladigan son
  for (const [pid, q] of Object.entries(need)) {
    const p = findProduct(data, pid);
    if (!p || p.kit_parent_id == null) continue;
    const shortage = roundQty(q - getStock(p, locationId));
    if (shortage <= 1e-6) continue;
    const kit = findProduct(data, p.kit_parent_id);
    if (!isKit(kit)) continue;
    const link = kit.kit_parts.find((kp) => Number(kp.product_id) === Number(p.id));
    const per = num(link?.qty_per);
    if (!(per > 0)) continue;
    kitsNeeded.set(kit.id, Math.max(kitsNeeded.get(kit.id) || 0, Math.ceil(shortage / per - 1e-9)));
  }
  const opens = [];
  for (const [kitId, count] of kitsNeeded) {
    const kit = findProduct(data, kitId);
    // Shu komplektning o'zi ham shu savatda butunligicha sotilayotgan bo'lsa.
    const total = count + num(need[kit.id]);
    const here = getStock(kit, locationId);
    if (here + 1e-6 < total) {
      if (force) continue; // qism qoldig'i ogohlantirish bilan minusga tushadi
      return { error: `"${kit.name}" komplekti do'konda yetarli emas — qismga ajratib bo'lmaydi (bor: ${here}, kerak: ${total})` };
    }
    opens.push({ op: 'ajrat', kit, count });
  }

  const builds = [];
  for (const [pid, q] of Object.entries(need)) {
    const kit = findProduct(data, pid);
    if (!isKit(kit) || kitsNeeded.has(kit.id)) continue;
    const count = Math.ceil(q - Math.max(0, getStock(kit, locationId)) - 1e-9);
    if (count <= 0) continue;
    const parts = kitParts(data, kit);
    const enough = parts.length === kit.kit_parts.length
      && parts.every((kp) => getStock(kp.product, locationId) - num(need[kp.product.id]) + 1e-6 >= num(kp.qty_per) * count);
    if (enough) builds.push({ op: 'yig', kit, count });
  }

  const plan = [...opens, ...builds, ...combos];
  for (const { op, kit, count } of plan) {
    add(op === 'yig' ? adds : uses, kit.id, count);
    for (const kp of setParts(data, kit)) add(op === 'yig' ? uses : adds, kp.product.id, num(kp.qty_per) * count);
  }
  return { plan, adds, uses };
}

// Rejani bajaradi (tekshiruvlardan keyin, tannarx hisoblanishidan oldin).
export function runSetPlan(data, plan, locationId, opts) {
  for (const { op, kit, count } of plan) {
    const r = op === 'yig' ? assembleSet(data, kit, locationId, count, opts) : disassembleKit(data, kit, locationId, count, opts);
    if (r.error) return r;
  }
  return { ok: true };
}

// Do'konda nechta sotsa bo'ladi: qism — o'zi + komplektdan ochiladigani;
// komplekt — o'zi + qolgan qismlardan yig'iladigani; kombo — mollari yetgancha.
export function sellableQty(data, p, locationId) {
  const own = getStock(p, locationId);
  if (isCombo(p)) {
    const parts = comboParts(data, p);
    if (!parts) return 0;
    return Math.max(0, own) + Math.max(0, Math.min(...parts.map((kp) => Math.floor(sellableQty(data, kp.product, locationId) / kp.qty_per + 1e-9))));
  }
  if (isKit(p)) {
    const parts = kitParts(data, p);
    if (parts.length !== p.kit_parts.length) return own;
    return roundQty(own + Math.max(0, Math.min(...parts.map((kp) => Math.floor(getStock(kp.product, locationId) / num(kp.qty_per) + 1e-9)))));
  }
  if (p.kit_parent_id == null) return own;
  const kit = findProduct(data, p.kit_parent_id);
  if (!isKit(kit)) return own;
  const link = kit.kit_parts.find((kp) => Number(kp.product_id) === Number(p.id));
  return roundQty(own + getStock(kit, locationId) * num(link?.qty_per));
}
