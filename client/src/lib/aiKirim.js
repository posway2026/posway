// ---------------------------------------------------------------------
// (2026-12-14) AI KIRIM QATORLARI —
// telefondan (Claude/ChatGPT) kelgan kutilayotgan kirim qatorlarini
// kirim formasining odatdagi qatoriga aylantirish. Ta'minotchi sahifasi
// va Mahsulotlar sahifasidagi kirim oynalari ikkalasi ham shundan foydalanadi.
// ---------------------------------------------------------------------

import { nameKey } from './dupMatch.js';

export function lineFromAi(it, base) {
  const existing = it.status === 'bor' && it.product_id != null;
  const s = (v) => (v === null || v === undefined || v === '' ? '' : String(v));
  return {
    ...base,
    by_whole: false, // aytilgan son va narx 1 asosiy birlik (dona, litr) uchun
    isNew: !existing,
    product_id: existing ? String(it.product_id) : '',
    new_product_name: existing ? '' : (it.said_name || it.product_name || ''),
    new_product_brand: it.brand || '',
    new_product_part_type: it.part_type || base.new_product_part_type,
    new_product_car_models: it.car_models || '',
    new_product_oem: (it.oem_codes || []).join(', '),
    // Claude'da «alohida ochilsin» deb aytilgan.
    ...(it.separate ? { dup_ok: nameKey(it.said_name) } : {}),
    new_product_unit: it.unit || 'dona',
    new_product_sale_price: !existing ? s(it.sale_price) : '',
    sale_auto: !existing && it.sale_price_auto != null,
    quantity: Number(it.quantity) > 0 ? String(it.quantity) : '',
    unit_cost: Number(it.unit_cost) > 0 ? String(it.unit_cost) : '',
    warranty_days: s(it.warranty_days),
    // (2026-12-21) "N dona qolganda ogohlantir" — yangi mahsulotning kam qolgan chegarasi.
    ...(it.min_quantity != null && !existing ? { new_product_min_quantity: String(it.min_quantity) } : {}),
    // Mavjud mahsulotning yangi sotish narxi (aytilgan bo'lsa).
    ai_sale_price: existing ? s(it.sale_price) : '',
    ai_candidates: it.status === 'aniqlash' ? (it.candidates || []).map((c) => ({ id: c.id, name: c.name, brand: c.brand || '' })) : [],
    ai_note: it.status === 'aniqlash' ? (it.note || "Posway'da o'xshash mahsulot bor — tekshiring") : '',
  };
}
