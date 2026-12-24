import React from 'react';
import { findDup, nameKey } from '../lib/dupMatch.js';
import { som } from '../lib/som.js';

// ---------------------------------------------------------------------
// (2026-12-21) KIRIMDA «BORIGA QO'SHISH» yoki «ALOHIDA OCHISH».
// (2026-12-23) Tekshiruv hamma joyda bitta (lib/dupMatch.js): shtrix-kod, OEM
// kod, nom (xato yozilgani ham), tur va brend. Boriga qo'shilayotgani har doim
// ko'rinadi: «Hozir 7 → +10 → bo'ladi 17 dona». Shubhali qator tanlanmaguncha
// kirim saqlanmaydi (server ham tekshiradi).
// Alohida ochilsa nomiga FARQI qo'shiladi: turi, brend, ta'minotchi yoki [2].
// ---------------------------------------------------------------------

const low = (x) => String(x || '').trim().toLowerCase();
const q3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

export function suggestSeparateName(prod, ctx = {}) {
  const { products = [], partTypes = [], partType, brand, supplier } = ctx;
  const base = String(ctx.name || prod?.name || '').trim();
  const taken = (nm) => products.some((p) => !p.is_deleted && low(p.name) === low(nm));
  const label = (key) => (String(key).startsWith('new:') ? String(key).slice(4) : partTypes.find((t) => t.key === key)?.label || key);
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

// Yozilayotganda har safar hamma mahsulotni qayta solishtirmaslik uchun.
const memo = new WeakMap();
export function lineDup(line, products, partType) {
  if (!line.isNew || !Array.isArray(products)) return null;
  const name = String(line.new_product_name || '').trim();
  const barcode = String(line.new_product_barcode || '').trim();
  if (!name && !barcode) return null;
  const item = { name, brand: line.new_product_brand, part_type: partType, oem: line.new_product_oem, barcode };
  const key = JSON.stringify(item);
  if (!memo.has(products)) memo.set(products, new Map());
  const m = memo.get(products);
  if (!m.has(key)) { if (m.size > 2000) m.clear(); m.set(key, findDup(products, item)); }
  const d = m.get(key);
  return d && d.kind === 'similar' && line.dup_ok && line.dup_ok === nameKey(name) ? null : d;
}

export const isDupOk = (line) => !!line.dup_ok && line.dup_ok === nameKey(line.new_product_name);

// Saqlashdan oldin: tanlanmagan qatorlar. null — hammasi joyida.
export function dupBlock(lines, products, typeOf) {
  const open = lines.map((l, i) => ({ l, i, d: lineDup(l, products, typeOf(l)) }))
    .filter(({ l, d }) => d || (l.isNew && l.ai_candidates?.length > 0 && !isDupOk(l)));
  if (!open.length) return null;
  return `Bitta mahsulot ikkita bo'lib ketmasin. Shu qatorlarda «Boriga qo'shish» yoki «Alohida»ni tanlang:\n${open.slice(0, 6).map(({ l, i }) => `${i + 1}) ${l.new_product_name}`).join('\n')}`;
}

// «Yangi» qator do'konda bor mahsulotga aylanadi. Yozilgan yangi narx yo'qolmaydi.
export function joinPatch(line, p) {
  const price = Number(line.new_product_sale_price);
  return {
    isNew: false, product_id: String(p.id), separate_from: '', ai_candidates: [], ai_note: '',
    ...(price > 0 && !line.sale_auto && price !== Number(p.sale_price) ? { ai_sale_price: String(line.new_product_sale_price) } : {}),
  };
}

export default function ExistingChoice({ line, prod, dup, products, partTypes, partType, supplier, qty = 0, onPatch }) {
  const typeLabel = (p) => partTypes.find((t) => t.key === p.part_type)?.label || '';
  const full = (p) => [p.name, typeLabel(p), p.brand].filter(Boolean).join(' · ');
  if (prod && !line.isNew) {
    const unit = prod.unit || 'dona';
    return (
      <div className="kl-note kl-choice is-add">
        <span>✅ <b>Boriga qo'shiladi:</b> {full(prod)}</span>
        <span className="kl-math">Hozir <b>{q3(prod.quantity)}</b>{Number(qty) > 0 ? <> → <b>+{q3(qty)}</b> → bo'ladi <b>{q3(Number(prod.quantity || 0) + Number(qty))}</b></> : null} {unit}</span>
        <button
          type="button"
          className="btn secondary"
          onClick={() => {
            const name = suggestSeparateName(prod, { products, partTypes, partType: prod.part_type, brand: '', supplier });
            onPatch({
              isNew: true,
              product_id: '',
              new_product_name: name,
              new_product_part_type: prod.part_type,
              new_product_brand: prod.brand || '',
              new_product_car_models: prod.car_models || '',
              new_product_unit: prod.unit || 'dona',
              new_product_sale_price: prod.sale_price ? String(prod.sale_price) : '',
              separate_from: String(prod.id),
              dup_ok: nameKey(name),
              ai_candidates: [],
            });
          }}
        >➕ Alohida ochish</button>
      </div>
    );
  }
  if (line.isNew && dup) {
    const same = dup.kind === 'same';
    const list = same ? [dup.product] : dup.candidates;
    const variant = same || dup.variant;
    const name = variant ? suggestSeparateName(list[0], { products, partTypes, partType, brand: line.new_product_brand, supplier }) : line.new_product_name;
    const join = (p) => onPatch(joinPatch(line, p));
    return (
      <div className="kl-note kl-choice is-dup">
        <span>{same ? <>⚠️ <b>Do'konda bor.</b> Nima qilamiz?</> : <>❓ <b>{dup.note}</b></>}</span>
        {list.map((p) => (
          <button key={p.id} type="button" className="btn" onClick={() => join(p)}>
            ✅ Boriga: {full(p)} ({q3(p.quantity)}{Number(qty) > 0 ? ` + ${q3(qty)} = ${q3(Number(p.quantity || 0) + Number(qty))}` : ''} {p.unit || 'dona'})
          </button>
        ))}
        <button type="button" className="btn secondary" onClick={() => onPatch({ new_product_name: name, separate_from: String(list[0].id), dup_ok: nameKey(name), ai_candidates: [], ai_note: '' })}>
          {variant ? <>➕ Alohida: «{name}»</> : "🆕 Yo'q, boshqa mahsulot"}
        </button>
      </div>
    );
  }
  if (line.isNew && line.separate_from) {
    return <div className="kl-note kl-choice is-sep">➕ Alohida mahsulot ochiladi. Nomini o'zgartirsangiz bo'ladi.</div>;
  }
  return null;
}

// Mahsulotdagi partiyalar: «10 × 200 000 · 15 × 180 000» (eskisi birinchi sotiladi).
export function CostLayers({ product, factor = 1 }) {
  const l = product?.cost_layers;
  if (!Array.isArray(l) || new Set(l.map((x) => Math.round(x.c))).size < 2) return null;
  const rows = [];
  for (const x of l) {
    const last = rows[rows.length - 1];
    if (last && Math.round(last.c) === Math.round(x.c)) last.q += x.q;
    else rows.push({ q: x.q, c: x.c });
  }
  return (
    <div className="cost-layers" title="Eski partiya birinchi sotiladi">
      {rows.map((x, i) => <div key={i}>{q3(x.q / factor)} ta × {som(x.c * factor)}</div>)}
    </div>
  );
}
