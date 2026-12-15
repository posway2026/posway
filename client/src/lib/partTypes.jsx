import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { cacheGet, cachePut } from './offlineCache.js';

// ---------------------------------------------------------------------
// MAHSULOT TURLARI (GM / OEM XITOY / B/U ...) — Sozlamalarda o'zgartiriladi.
// Bir marta yuklanadi va barcha sahifalar shu ro'yxatdan foydalanadi.
// Mahsulotda turning ichki kaliti (key) saqlanadi, ekranda — nomi (label).
// ---------------------------------------------------------------------

export const DEFAULT_PART_TYPES = [
  { key: 'original', label: 'GM', color: 'green' },
  { key: 'oem', label: 'OEM XITOY', color: 'blue' },
  { key: 'ishlatilgan', label: 'B/U', color: 'orange' },
];

let cache = null;
let loading = null;
const listeners = new Set();

function notify() {
  for (const fn of listeners) fn(cache);
}

export function reloadPartTypes() {
  loading = api
    .getPartTypes()
    .then((list) => {
      cache = Array.isArray(list) && list.length > 0 ? list : DEFAULT_PART_TYPES;
      cachePut('part_types', cache);
      notify();
      return cache;
    })
    .catch(async () => {
      if (!cache) cache = (await cacheGet('part_types'))?.value || DEFAULT_PART_TYPES;
      notify();
      return cache;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export function setPartTypesCache(list) {
  cache = list;
  notify();
}

export function usePartTypes() {
  const [types, setTypes] = useState(cache || DEFAULT_PART_TYPES);
  useEffect(() => {
    listeners.add(setTypes);
    if (!cache && !loading) reloadPartTypes();
    else if (cache) setTypes(cache);
    return () => listeners.delete(setTypes);
  }, []);
  return types;
}

export function partTypeMeta(types, key) {
  const t = (types || DEFAULT_PART_TYPES).find((x) => x.key === key);
  if (t) return { label: t.label, color: t.color === 'gray' ? '' : t.color };
  return { label: key || '-', color: '' };
}

export function defaultPartTypeKey(types) {
  return (types && types[0] && types[0].key) || 'original';
}

// Turlar bo'yicha filtr tugmalari (Mahsulotlar va Sotuv sahifalarida).
export function PartTypeFilter({ types, value, onChange, counts }) {
  const btn = (key, label) => (
    <button
      key={key || 'all'}
      type="button"
      className={`btn ${value === key ? '' : 'secondary'}`}
      style={{ minHeight: 0, padding: '6px 14px' }}
      onClick={() => onChange(key)}
    >
      {label}
      {counts && key && counts[key] != null ? ` (${counts[key]})` : ''}
    </button>
  );
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {btn('', 'Hammasi')}
      {(types || []).map((t) => btn(t.key, t.label))}
    </div>
  );
}
