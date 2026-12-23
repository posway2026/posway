import React, { useId } from 'react';
import { nearWord } from '../lib/dupMatch.js';

// ---------------------------------------------------------------------
// (2026-12-23) Turi, brend va model kataklari: ro'yxatdan tanlanadi yoki
// yangisi yoziladi — kirim saqlanganda ro'yxatga o'zi qo'shiladi.
// Yaqin yozilgani bo'lsa («Kobalt» ↔ «Cobalt») to'g'risi taklif qilinadi.
// ---------------------------------------------------------------------

const cache = new WeakMap();
const words = (s) => String(s || '').split(/[,;/]+/).map((x) => x.trim()).filter(Boolean);
function known(products) {
  if (!Array.isArray(products)) return { brands: [], models: [] };
  if (!cache.has(products)) {
    const live = products.filter((p) => !p.is_deleted);
    const sort = (l) => [...new Set(l)].sort((a, b) => a.localeCompare(b));
    cache.set(products, { brands: sort(live.map((p) => String(p.brand || '').trim()).filter(Boolean)), models: sort(live.flatMap((p) => words(p.car_models))) });
  }
  return cache.get(products);
}
const closeTo = (list, v) => (v && !list.includes(v) ? list.find((x) => nearWord(x, v)) : null);

export const keepNewType = (types, key, fallback) => (String(key || '').startsWith('new:') || types.some((t) => t.key === key) ? key : fallback);

export function TypeSelect({ types, value, onChange }) {
  const isNew = String(value || '').startsWith('new:');
  function pick(v) {
    if (v !== '__new') return onChange(v);
    const label = (window.prompt("Yangi tur nomi (masalan: Turkiya):", '') || '').trim().slice(0, 30);
    if (!label) return undefined;
    const same = types.find((t) => t.label.toLowerCase() === label.toLowerCase());
    return onChange(same ? same.key : `new:${label}`);
  }
  return (
    <select value={value} onChange={(e) => pick(e.target.value)}>
      {types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
      {isNew && <option value={value}>🆕 {String(value).slice(4)}</option>}
      <option value="__new">＋ Yangi tur…</option>
    </select>
  );
}

function Near({ word, onUse }) {
  if (!word) return null;
  return <button type="button" className="btn secondary near-btn" onClick={onUse}>«{word}» bor — shunday yozish</button>;
}

export function BrandInput({ products, value, onChange, placeholder }) {
  const id = useId();
  const { brands } = known(products);
  const near = closeTo(brands, String(value || '').trim());
  return (
    <>
      <input list={id} value={value || ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <datalist id={id}>{brands.map((b) => <option key={b} value={b} />)}</datalist>
      <Near word={near} onUse={() => onChange(near)} />
    </>
  );
}

// Bir nechta model vergul bilan: takliflar oxirgi yozilayotganiga.
export function ModelInput({ products, value, onChange, placeholder }) {
  const id = useId();
  const { models } = known(products);
  const parts = words(value);
  const at = String(value || '').lastIndexOf(',');
  const head = at >= 0 ? `${String(value).slice(0, at + 1).trimEnd()} ` : '';
  const i = parts.findIndex((m) => closeTo(models, m));
  const near = i >= 0 ? closeTo(models, parts[i]) : null;
  return (
    <>
      <input list={id} value={value || ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <datalist id={id}>{models.filter((m) => !parts.slice(0, -1).includes(m)).map((m) => <option key={m} value={head + m} />)}</datalist>
      <Near word={near} onUse={() => onChange(parts.map((m, k) => (k === i ? near : m)).join(', '))} />
    </>
  );
}
