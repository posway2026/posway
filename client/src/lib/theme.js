// ---------------------------------------------------------------------
// (2026-12-22) MAVZULAR — har xodim o'ziga tanlaydi (rang, shrift, kattalik).
// Tanlov serverda xodimning yozuvida turadi, shuning uchun boshqa
// qurilmada ham o'zi chiqadi. Ranglarni themePlugin.mjs hisoblaydi.
// Chek va etiketkaga ta'sir qilmaydi.
// ---------------------------------------------------------------------
import { setScript } from './til.js';

export const THEMES = [
  { key: 'klassika', name: 'Klassika', hint: "Ko'k va oq", c: ['#0f2557', '#eef3fa', '#ffffff', '#0033a0', '#0b1220'] },
  { key: 'premium', name: 'Premium', hint: 'Qora va oltin', c: ['#0f0c06', '#17140f', '#292520', '#866416', '#f0ede8'] },
  { key: 'diamond', name: 'Diamond', hint: 'Muz va kumush', c: ['#154451', '#eff7f9', '#ffffff', '#127490', '#0b1220'] },
  { key: 'atirgul', name: 'Atirgul', hint: 'Pushti', c: ['#79193c', '#f9eff3', '#ffffff', '#b81450', '#200b13'] },
  { key: 'tungi', name: 'Tungi', hint: "To'q fon, ko'zni charchatmaydi", c: ['#070b14', '#121a28', '#192231', '#1e5fd2', '#e8ebf0'] },
];
export const FONTS = [
  { key: 'oddiy', name: 'Oddiy', family: "'Segoe UI', system-ui, sans-serif" },
  { key: 'yumaloq', name: 'Yumaloq', family: "'Posway Yumaloq', 'Segoe UI', sans-serif" },
  { key: 'qalin', name: 'Qalin', family: "'Posway Qalin', 'Segoe UI', sans-serif" },
  { key: 'ixcham', name: 'Ixcham', family: "'Posway Ixcham', 'Segoe UI', sans-serif" },
  { key: 'kitobiy', name: 'Kitobiy', family: "'Posway Kitobiy', Georgia, serif" },
];
export const SIZES = [{ key: 'oddiy', name: 'Oddiy', zoom: 1 }, { key: 'katta', name: 'Katta', zoom: 1.12 }, { key: 'juda', name: 'Juda katta', zoom: 1.25 }];
const pick = (list, key) => list.find((x) => x.key === key) || list[0];

export const uiZoom = () => Number(document.documentElement.style.zoom) || 1;

export function applyTheme(ui) {
  setScript(ui?.til);
  const el = document.documentElement;
  const t = pick(THEMES, ui?.theme);
  const f = pick(FONTS, ui?.font);
  const z = pick(SIZES, ui?.size).zoom;
  if (t.key === 'klassika') delete el.dataset.theme;
  else el.dataset.theme = t.key;
  if (f.key === 'oddiy') el.style.removeProperty('--font');
  else el.style.setProperty('--font', f.family);
  el.style.zoom = z === 1 ? '' : String(z);
  if (z === 1) el.style.removeProperty('--zoom');
  else el.style.setProperty('--zoom', String(z));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.c[3]);
}

// Sahifa chizilishidan oldin — rang "miltillab" almashmasin.
try { applyTheme(JSON.parse(localStorage.getItem('posway_user') || 'null')?.ui); } catch { /* birinchi ochilish */ }
