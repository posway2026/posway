// ---------------------------------------------------------------------
// (2026-12-22) YUK KIRIM JADVALIDA «IKKI XIL REJIM» MAHSULOTLARI.
//
// Korzinka: 1 komplekt = 2 dona. Bazada qoldiq va tan narx doim 1 asosiy
// birlik (dona) uchun saqlanadi. Ilgari jadval ham 1 dona narxini so'rar,
// lekin odam komplekt narxini yozardi — tan narx 2 baravar oshib ketardi.
// Endi qatorda qanday yozilgani (komplekt/dona) aniq tanlanadi va ko'rinadi:
//   line.by_whole = true  → soni va tan narx BUTUN (komplekt) bo'yicha.
// Saqlashdan oldin baseLine() hammasini asosiy birlikka o'tkazadi.
// ---------------------------------------------------------------------
import React from 'react';
import { som } from './som.js';

const num = (v) => Number(v) || 0;
const r6 = (v) => Math.round(num(v) * 1e6) / 1e6;
const clean = (v) => (v > 0 ? String(Math.round(v * 100) / 100) : '');

export function lineWhole(line, prod) {
  if (line.isNew) {
    if (!line.new_product_dual_mode || !(num(line.new_product_whole_size) > 0)) return null;
    return { size: num(line.new_product_whole_size), label: String(line.new_product_whole_label || '').trim() || 'butun', unit: line.new_product_unit || 'dona', price: num(line.new_product_whole_price), one: num(line.new_product_sale_price) };
  }
  if (!prod?.dual_mode || !(num(prod.whole_size) > 0)) return null;
  return { size: num(prod.whole_size), label: prod.whole_label || 'butun', unit: prod.unit || 'dona', price: num(prod.whole_price), one: num(prod.sale_price) };
}

export function lineFactor(line, prod) {
  const w = lineWhole(line, prod);
  return w && line.by_whole ? w.size : 1;
}

// 1 asosiy birlik tan narxi, so'mda. Dollarda — server bilan bir xil yaxlitlash.
export function baseCost(line, prod, rate) {
  const f = lineFactor(line, prod);
  if (f === 1) return num(line.unit_cost);
  if (line.cost_currency === 'USD') return Math.round((num(line.cost_usd) / f) * num(rate));
  return r6(num(line.unit_cost) / f);
}

export function baseLine(line, prod, rate) {
  const f = lineFactor(line, prod);
  if (f === 1) return line;
  return { ...line, by_whole: false, quantity: r6(num(line.quantity) * f), unit_cost: baseCost(line, prod, rate), cost_usd: line.cost_currency === 'USD' ? num(line.cost_usd) / f : line.cost_usd };
}

export const findProd = (line, products) => (!line.isNew && line.product_id ? (products || []).find((x) => String(x.id) === String(line.product_id)) : null);
export const baseLines = (lines, products, rate) => lines.map((l) => baseLine(l, findProd(l, products), rate));

export function lineTotal(line, prod, rate) {
  const b = baseLine(line, prod, rate);
  return Math.round(num(b.quantity) * num(b.unit_cost) * 100) / 100;
}

export function WholeSwitch({ line, prod, rate, onPatch }) {
  const w = lineWhole(line, prod);
  if (!w) return null;
  const set = (whole) => {
    if (!!line.by_whole === whole) return;
    const k = whole ? w.size : 1 / w.size;
    onPatch({
      by_whole: whole,
      quantity: num(line.quantity) > 0 ? String(r6(num(line.quantity) / k)) : line.quantity,
      unit_cost: clean(num(line.unit_cost) * k),
      cost_usd: line.cost_currency === 'USD' ? clean(num(line.cost_usd) * k) : line.cost_usd,
    });
  };
  const one = baseCost(line, prod, rate);
  const low = [
    w.one > 0 && one > w.one + 0.5 ? `1 ${w.unit} sotish narxi ${som(w.one)}` : '',
    w.price > 0 && one * w.size > w.price + 0.5 ? `1 ${w.label} sotish narxi ${som(w.price)}` : '',
  ].filter(Boolean);
  const btn = (on, whole, text) => (
    <button type="button" className={`btn ${on ? '' : 'secondary'}`} onClick={() => set(whole)}>{text}</button>
  );
  return (
    <div className={`kl-note kl-choice ${low.length ? 'is-dup' : 'is-add'}`}>
      <span>Soni va tan narxni yozyapsiz:</span>
      {btn(!!line.by_whole, true, `1 ${w.label}`)}
      {btn(!line.by_whole, false, `1 ${w.unit}`)}
      <span>
        1 {w.label} = {w.size} {w.unit}
        {one > 0 && <> · tan narx: 1 {w.label} <b>{som(one * w.size)}</b>, 1 {w.unit} <b>{som(one)}</b></>}
        {num(line.quantity) > 0 && <> · qoldiqqa <b>{r6(num(line.quantity) * lineFactor(line, prod))} {w.unit}</b> qo'shiladi</>}
        {low.length > 0 && <b style={{ color: 'var(--red)' }}> · ⚠️ {low.join(', ')} — tan narxdan past. Narx {w.label} uchunmi yoki {w.unit} uchunmi, tekshiring</b>}
      </span>
    </div>
  );
}
