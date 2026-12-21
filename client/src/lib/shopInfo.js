import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { branchKey } from './branch.js';

// ---------------------------------------------------------------------
// (2026-12-15) DO'KON NOMI VA LOGOTIPI (Sozlamalar → 🏪 Do'kon nomi).
// Menyu, kirish sahifasi, hisobot va ro'yxatlarda do'konning nomi chiqadi,
// tagida kichik "Posway". Nom yozilmagan bo'lsa — hammasi avvalgidek Posway.
// Oxirgisi qurilmada saqlanadi: internetsiz ham ko'rinadi.
// ---------------------------------------------------------------------
const KEY = branchKey('posway_shop_info');
const EMPTY = { name: '', logo: null };
let cache = null;
let loaded = false;
const listeners = new Set();

export function getShopInfo() {
  if (!cache) {
    try { cache = JSON.parse(localStorage.getItem(KEY) || 'null') || EMPTY; } catch { cache = EMPTY; }
  }
  return cache;
}

export function setShopInfo(v) {
  cache = { name: String(v?.name || ''), logo: v?.logo || null };
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* joy yo'q — keyingi safar serverdan */ }
  applyTitle();
  for (const fn of listeners) fn(cache);
}

function applyTitle() {
  const n = getShopInfo().name;
  document.title = n ? `${n} — Posway` : "Posway — Do'kon Boshqaruvi";
}

export function useShopInfo() {
  const [info, setInfo] = useState(getShopInfo());
  useEffect(() => {
    listeners.add(setInfo);
    applyTitle();
    if (!loaded) {
      loaded = true;
      api.getShop().then(setShopInfo).catch(() => { loaded = false; });
    }
    return () => { listeners.delete(setInfo); };
  }, []);
  return info;
}
