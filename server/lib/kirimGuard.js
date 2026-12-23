// ---------------------------------------------------------------------
// (2026-12-23) KIRIMNI SAQLASHDAGI OXIRGI TEKSHIRUV (hamma kirim uchun bitta).
//
//  - Yangi deb yozilgan mol do'konda bor bo'lsa va odam «boshqa mol» deb
//    tanlamagan bo'lsa (dup_ok) — saqlanmaydi, qaysi qator ekani aytiladi.
//  - Yangi tur ro'yxatga qo'shiladi; brend va model Posway'da qanday yozilgan
//    bo'lsa shunday yoziladi («kobalt» → «Cobalt»).
//  - Bor molga yangi OEM kod / model / brend aytilgan bo'lsa — to'ldiriladi.
// ---------------------------------------------------------------------
import { capFirst } from './textCase.js';
import { findDup, sameWord } from './dupMatch.js';
import { resolvePartType } from '../routes/settings.js';
import { cleanOemCodes } from './oem.js';

const words = (s) => String(s || '').split(/[,;/]+/).map((x) => x.trim()).filter(Boolean);
const live = (data) => (data.products || []).filter((p) => !p.is_deleted);

export function knownBrands(data) {
  return [...new Set(live(data).map((p) => String(p.brand || '').trim()).filter(Boolean))];
}
export function knownModels(data) {
  return [...new Set(live(data).flatMap((p) => words(p.car_models)))];
}
const likeKnown = (list, v) => list.find((x) => x === v) || list.find((x) => sameWord(x, v)) || v;

// Hech narsani o'zgartirmaydi. null yoki { error, duplicates }.
export function duplicateError(data, items) {
  const duplicates = [];
  items.forEach((it, index) => {
    const name = String(it.new_product_name || '').trim();
    if (it.product_id || !name) return;
    const d = findDup(data.products, { name, brand: it.new_product_brand, part_type: String(it.new_product_part_type || ''), oem: it.new_product_oem, barcode: '' });
    if (!d) return;
    // Aynan bir xil nom, tur va brend bilan ikkinchisini ochib bo'lmaydi.
    if (it.dup_ok && !(d.kind === 'same')) return;
    const c = d.kind === 'same' ? [d.product] : d.candidates;
    duplicates.push({ index, name, note: d.note || '', candidates: c.map((p) => ({ id: p.id, name: p.name, quantity: Number(p.quantity) || 0, unit: p.unit || 'dona' })) });
  });
  if (!duplicates.length) return null;
  const lines = duplicates.slice(0, 5).map((d) => `«${d.name}» — do'konda bor: ${d.candidates.slice(0, 2).map((c) => `${c.name} (${Math.round(c.quantity * 1000) / 1000} ${c.unit})`).join(', ')}`);
  return { error: `Bitta mahsulot ikkita bo'lib ketmasin. Shu qatorlarda «Boriga qo'shish» yoki «Alohida»ni tanlang:\n${lines.join('\n')}`, duplicates };
}

// Tekshiruvdan o'tgan qatorni saqlashga tayyorlaydi (data.meta o'zgarishi mumkin).
export function prepareNew(data, it) {
  if (it.product_id) return it;
  return {
    ...it,
    new_product_name: capFirst(it.new_product_name),
    new_product_part_type: resolvePartType(data, it.new_product_part_type) || 'original',
    new_product_brand: likeKnown(knownBrands(data), capFirst(it.new_product_brand)),
    new_product_car_models: words(it.new_product_car_models).map((m) => likeKnown(knownModels(data), capFirst(m))).join(', '),
  };
}

// Bor molga kirimda aytilgan yangi ma'lumot.
export function enrichExisting(data, product, it) {
  if (it.add_oem) {
    const next = cleanOemCodes([...(product.oem_codes || []), ...cleanOemCodes(it.add_oem)]);
    if (next.length) product.oem_codes = next;
  }
  const have = words(product.car_models);
  const add = words(it.add_car_models).map((m) => likeKnown(knownModels(data), m)).filter((m) => !have.some((h) => sameWord(h, m)));
  if (add.length) product.car_models = [...have, ...add].join(', ');
  if (it.add_brand && !String(product.brand || '').trim()) product.brand = likeKnown(knownBrands(data), capFirst(it.add_brand));
}

// Shu hujjatda xuddi shu yangi mol ikki qatorda yozilgan bo'lsa — bitta mahsulot.
export function sameNewIndex(items, i) {
  const a = items[i];
  if (a.product_id) return -1;
  return items.findIndex((b, j) => j < i && !b.product_id && findDup([{ id: 1, name: b.new_product_name, brand: b.new_product_brand, part_type: b.new_product_part_type, oem_codes: cleanOemCodes(b.new_product_oem) }],
    { name: a.new_product_name, brand: a.new_product_brand, part_type: a.new_product_part_type, oem: a.new_product_oem })?.kind === 'same');
}
