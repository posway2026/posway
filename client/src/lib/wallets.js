// (2026-12-29) QR to'lov turlari (Paynet Xolis, Uzum Bank...). Ro'yxat serverdan;
// internetsiz ham ko'rinishi uchun qurilmada nusxasi turadi. Hisob: server/lib/wallets.js.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { branchId } from './branch.js';

const n = (v) => Number(v || 0) || 0;
const KEY = () => `posway_wallets_${branchId()}`;
const EVENT = 'posway:wallets';

export function savedWallets() {
  try { const l = JSON.parse(localStorage.getItem(KEY())); return Array.isArray(l) ? l : []; } catch { return []; }
}
export function saveWallets(list) {
  try { localStorage.setItem(KEY(), JSON.stringify(list)); } catch { /* xotira to'lgan: ro'yxat serverdan olinaveradi */ }
  window.dispatchEvent(new Event(EVENT));
}
// Naqd va karta tugmasining rasmi, rangi: { naqd: { image, color }, karta: {...} }.
const LOOKS = () => `posway_tolov_rasm_${branchId()}`;
export function savedLooks() {
  try { return JSON.parse(localStorage.getItem(LOOKS())) || {}; } catch { return {}; }
}
export function saveLooks(looks) {
  try { localStorage.setItem(LOOKS(), JSON.stringify(looks)); } catch { /* xotira to'lgan */ }
  window.dispatchEvent(new Event(EVENT));
}
export const walletIcon = (key) => (key === 'naqd' ? '💵' : key === 'karta' ? '💳' : key === 'uzum' ? '🏦' : '📱');
// Tugma rangi: hammasida oq yozuv yaxshi o'qiladi.
export const WALLET_COLORS = { kok: ['Ko\'k', ''], yashil: ['Yashil', '#15803d'], binafsha: ['Binafsha', '#6d28d9'], moviy: ['Moviy', '#0369a1'], sariq: ['To\'q sariq', '#b45309'], qizil: ['Qizil', '#b91c1c'], qora: ['Qora', '#1f2937'] };
export const walletColor = (w) => w.color || { xolis: 'yashil', uzum: 'binafsha' }[w.key] || 'kok';
export const walletStyle = (w) => { const c = WALLET_COLORS[walletColor(w)]?.[1]; return c ? { background: c, borderColor: c } : undefined; };
export const walletName = (key) => savedWallets().find((w) => w.key === key)?.name || key;

// Ochiq turlar.
export function useWallets() {
  const [list, setList] = useState(savedWallets);
  useEffect(() => {
    const read = () => setList(savedWallets());
    window.addEventListener(EVENT, read);
    api.getWallets().then(saveWallets).catch(() => {});
    api.getPayLooks().then(saveLooks).catch(() => {});
    return () => window.removeEventListener(EVENT, read);
  }, []);
  return list.filter((w) => w.on);
}

export const qrSum = (qr) => Object.values(qr || {}).reduce((a, v) => a + n(v), 0);
// Serverga: faqat summasi borlari.
export function qrPayload(qr) {
  const out = Object.fromEntries(Object.entries(qr || {}).filter(([, v]) => n(v) > 0).map(([k, v]) => [k, Math.round(n(v))]));
  return Object.keys(out).length ? out : undefined;
}

// Chekdagi naqd bo'lmagan pul: karta va har bir QR alohida (server: cardParts).
export function cardParts(sale, karta = sale?.paid_karta) {
  let left = Math.max(0, n(karta));
  const parts = [];
  for (const [key, v] of Object.entries(sale?.qr || {})) {
    const amount = Math.min(left, n(v));
    if (amount > 0) parts.push({ key, name: sale.card_parts?.find((p) => p.key === key)?.name || walletName(key), amount });
    left -= amount;
  }
  if (left > 0) parts.unshift({ key: 'karta', name: 'Karta', amount: left });
  return parts;
}

// To'lov turi: «karta» o'rniga QR nomi, aralashda hammasi.
export function payTypeName(sale, labels = {}) {
  const t = sale.payment_type;
  const parts = sale.qr ? cardParts(sale) : [];
  if (t === 'karta' && parts.length === 1) return `${labels.karta?.startsWith('💳') ? `${walletIcon(parts[0].key)} ` : ''}${parts[0].name}`;
  if (t === 'karta' && parts.length > 1) return labels.aralash || 'aralash';
  return labels[t] || t;
}

// Kartaga qancha tushadi (server: transferNet bilan bir xil).
export function transferNet(w, gross) {
  if (!(n(w?.fee) > 0)) return Math.round(gross);
  return Math.min(Math.round(gross), Math.round((gross * (1 - n(w.fee) / 100)) / 100) * 100);
}
