// ---------------------------------------------------------------------
// (2026-12-10) TUGALLANMAGAN ISH (QORALAMA).
//
// Kirim yoki mahsulot kiritib turganda xaridor keladi: F2 / "🛒 Kassa"
// bosiladi, sahifa almashadi — oyna yopilib, yozilganlar yo'qolardi. Endi
// ochiq oynadagi hamma narsa har o'zgarishda shu kompyuter xotirasiga
// (localStorage) yoziladi. Sahifaga qaytilganda oyna o'zi qayta ochiladi
// va "↩ Tugallanmagan ish" yozuvi chiqadi. Saqlansa yoki "Bekor qilish"
// bosilsa — qoralama o'chadi. 7 kundan eski qoralama hisobga olinmaydi.
// ---------------------------------------------------------------------

import { useEffect } from 'react';
import { branchKey } from './branch.js';

const PREFIX = branchKey('posway_draft:');
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

export function saveDraft(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), value }));
  } catch {
    // xotira to'lgan / ishlamaydi — qoralamasiz davom etamiz
  }
}

export function loadDraft(key) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object' || Date.now() - Number(d.at || 0) > MAX_AGE_MS) {
      localStorage.removeItem(PREFIX + key);
      return null;
    }
    return d.value ?? null;
  } catch {
    return null;
  }
}

export function clearDraft(key) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    // e'tiborsiz
  }
}

// `active` (oyna ochiq VA nimadir yozilgan) bo'lsa — `value` har chizishda
// qoralamaga yoziladi. Oyna yopilganda o'zi o'chirmaydi: saqlash/bekor
// qilish joyida clearDraft chaqiriladi — sahifadan chiqib ketish (F2)
// esa qoralamani saqlab qoladi.
export function useDraftAutosave(key, active, value) {
  const json = active && key ? JSON.stringify(value) : '';
  useEffect(() => {
    if (!json) return;
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), value: JSON.parse(json) }));
    } catch {
      // e'tiborsiz
    }
  }, [key, json]);
}

// Qayta tiklangan oyna tepasidagi yozuv.
export const DRAFT_BANNER_STYLE = {
  background: '#fef3c7',
  border: '2px solid #f59e0b',
  borderRadius: 10,
  padding: '8px 12px',
  fontWeight: 800,
  marginBottom: 10,
  color: '#78350f',
};
