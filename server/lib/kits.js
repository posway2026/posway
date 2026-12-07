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

export function isKit(p) {
  return !!p && !p.is_deleted && Array.isArray(p.kit_parts) && p.kit_parts.length > 0;
}

// Komplekt tannarxining qismlarga bo'linishi (1 komplekt uchun).
// Natija: [{ product_id, qty_per, total_cost, unit_cost }] — total_cost'lar
// yig'indisi = komplekt tannarxi (aniq, 2 xona aniqlikda).
export function allocateKitCost(data, kit, kitCost = productCost(kit)) {
  const parts = kitParts(data, kit);
  if (parts.length === 0) return [];
  const weights = parts.map((kp) => num(kp.product.sale_price) * num(kp.qty_per));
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

// N ta komplektni shu joyda qismlarga ajratadi. Avval tekshiradi, keyin
// o'zgartiradi (rad etilsa hech narsa o'zgarmaydi).
export function disassembleKit(data, kit, locationId, count, { performed_by = "Noma'lum", source_type = 'manual', source_id = null, note = '' } = {}) {
  const n = Math.round(num(count));
  if (!isKit(kit)) return { error: `"${kit?.name || 'Mahsulot'}" komplekt emas (qismlari kiritilmagan)` };
  if (!(n > 0)) return { error: "Razbor soni noto'g'ri" };
  const here = getStock(kit, locationId);
  if (here + 1e-6 < n) return { error: `"${kit.name}" bu joyda yetarli emas (bor: ${here}, kerak: ${n})` };
  const alloc = allocateKitCost(data, kit);
  if (alloc.length === 0) return { error: `"${kit.name}" qismlari topilmadi` };

  const kitCost = productCost(kit);
  addStock(kit, locationId, -n);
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
    // Qismning tannarxi — o'rtacha tortilgan (eski qoldiq + yangi kelgan).
    // Shunda ombordagi qism qiymati aynan "eski qiymat + ajratilgan ulush"ga
    // teng bo'ladi.
    const oldQty = Math.max(0, num(part.quantity));
    const oldValue = oldQty * productCost(part);
    const newQty = oldQty + addQty;
    const newCost = newQty > 0 ? r2((oldValue + a.unit_cost_exact * addQty) / newQty) : r2(a.unit_cost_exact);
    part.costPrice = newCost;
    part.purchase_price = newCost;
    part.cost_currency = 'UZS';
    part.cost_usd = null;
    addStock(part, locationId, addQty);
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

// Kassa uchun: savatdagi qismlar do'konda yetmasa, nechta komplekt ochish
// kerakligini hisoblaydi (hech narsani o'zgartirmaydi).
// neededByProduct: { [product_id]: miqdor }
// Natija: { plan: [{ kit, count }] } yoki { error }
export function planAutoDisassembly(data, neededByProduct, locationId) {
  const kitsNeeded = new Map(); // kitId -> count
  for (const [pid, needed] of Object.entries(neededByProduct)) {
    const p = findProduct(data, pid);
    if (!p || p.kit_parent_id == null) continue;
    const here = getStock(p, locationId);
    const shortage = roundQty(num(needed) - here);
    if (shortage <= 1e-6) continue;
    const kit = findProduct(data, p.kit_parent_id);
    if (!isKit(kit)) continue;
    const link = kit.kit_parts.find((kp) => Number(kp.product_id) === Number(p.id));
    const per = num(link?.qty_per);
    if (!(per > 0)) continue;
    const kits = Math.ceil(shortage / per - 1e-9);
    kitsNeeded.set(kit.id, Math.max(kitsNeeded.get(kit.id) || 0, kits));
  }
  const plan = [];
  for (const [kitId, count] of kitsNeeded) {
    const kit = findProduct(data, kitId);
    // Shu komplektning o'zi ham shu savatda butunligicha sotilayotgan
    // bo'lsa — o'sha miqdorni ham hisobga olamiz.
    const wholeNeeded = num(neededByProduct[kit.id]);
    const here = getStock(kit, locationId);
    if (here + 1e-6 < count + wholeNeeded) {
      return { error: `"${kit.name}" komplekti do'konda yetarli emas — qismga ajratib bo'lmaydi (bor: ${here}, kerak: ${count + wholeNeeded})` };
    }
    plan.push({ kit, count });
  }
  return { plan };
}

// Qism do'konda nechta sotilishi mumkin: o'z qoldig'i + komplektdan ochiladigani.
export function partAvailability(data, part, locationId) {
  const own = getStock(part, locationId);
  if (part.kit_parent_id == null) return own;
  const kit = findProduct(data, part.kit_parent_id);
  if (!isKit(kit)) return own;
  const link = kit.kit_parts.find((kp) => Number(kp.product_id) === Number(part.id));
  return roundQty(own + getStock(kit, locationId) * num(link?.qty_per));
}
