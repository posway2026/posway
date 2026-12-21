import React from 'react';

// ---------------------------------------------------------------------
// (2026-12-21) KIRIMDA «BORIGA QO'SHISH» yoki «ALOHIDA OCHISH».
// Kirim qayerdan kelishidan qat'i nazar (qo'lda, Claude, 🎤 Gapirib kirim,
// 📊 Excel) mahsulot do'konda bor bo'lsa — avval o'sha ko'rsatiladi va
// tanlanadi:
//   ✅ Boriga qo'shish — soni eskisiga qo'shiladi;
//   ➕ Alohida ochish — yangi mahsulot ochiladi, nomiga FARQI qo'shiladi:
//      turi (· GM / · OEM XITOY / · B/U), brend, ta'minotchi; hech farq
//      bo'lmasa — [2], [3]... Taklif qilingan nomni o'zgartirish mumkin.
// ---------------------------------------------------------------------

const low = (x) => String(x || '').trim().toLowerCase();

export function suggestSeparateName(prod, ctx = {}) {
  const { products = [], partTypes = [], partType, brand, supplier } = ctx;
  const base = String(prod?.name || ctx.name || '').trim();
  const taken = (nm) => products.some((p) => low(p.name) === low(nm));
  const label = (key) => partTypes.find((t) => t.key === key)?.label || key;
  const tries = [];
  if (partType && prod && partType !== prod.part_type) tries.push(`${base} · ${label(partType)}`);
  if (brand && low(brand) !== low(prod?.brand)) tries.push(`${base} · ${String(brand).trim()}`);
  if (supplier) tries.push(`${base} · ${String(supplier).trim()}`);
  for (const t of tries) if (!taken(t)) return t;
  for (let n = 2; n < 100; n += 1) {
    const t = `${base} [${n}]`;
    if (!taken(t)) return t;
  }
  return `${base} [${Date.now() % 1000}]`;
}

// Mavjud mahsulot tanlangan qatorda: «✅ Boriga qo'shiladi · ➕ Alohida ochish».
// Yangi nom bilan yozilgan, lekin shu nomli mahsulot bor qatorda: ikkala tugma.
export default function ExistingChoice({ line, prod, dup, products, partTypes, supplier, onPatch }) {
  if (prod && !line.isNew) {
    return (
      <div className="kl-note kl-choice is-add">
        <span>✅ <b>Boriga qo'shiladi:</b> {prod.name} — hozir {Number(prod.quantity || 0)} {prod.unit || 'dona'}</span>
        <button
          type="button"
          className="btn secondary"
          onClick={() => onPatch({
            isNew: true,
            product_id: '',
            new_product_name: suggestSeparateName(prod, { products, partTypes, partType: prod.part_type, brand: '', supplier }),
            new_product_part_type: prod.part_type,
            new_product_brand: prod.brand || '',
            new_product_car_models: prod.car_models || '',
            new_product_unit: prod.unit || 'dona',
            new_product_sale_price: prod.sale_price ? String(prod.sale_price) : '',
            separate_from: String(prod.id),
          })}
        >➕ Alohida ochish</button>
      </div>
    );
  }
  if (line.isNew && dup) {
    const name = suggestSeparateName(dup, { products, partTypes, partType: line.new_product_part_type, brand: line.new_product_brand, supplier });
    return (
      <div className="kl-note kl-choice is-dup">
        <span>⚠️ <b>Do'konda bor:</b> {dup.name} — hozir {Number(dup.quantity || 0)} {dup.unit || 'dona'}. Nima qilamiz?</span>
        <button type="button" className="btn" onClick={() => onPatch({ isNew: false, product_id: String(dup.id), separate_from: '' })}>✅ Boriga qo'shish</button>
        <button type="button" className="btn secondary" onClick={() => onPatch({ new_product_name: name, separate_from: String(dup.id) })}>➕ Alohida: «{name}»</button>
      </div>
    );
  }
  if (line.isNew && line.separate_from) {
    return <div className="kl-note kl-choice is-sep">➕ Alohida mahsulot ochiladi. Nomini o'zgartirsangiz bo'ladi.</div>;
  }
  return null;
}
