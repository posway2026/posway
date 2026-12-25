import { latinText } from './til.js';
import { uiZoom } from './theme.js';
// ---------------------------------------------------------------------
// (2026-12-19) EXCEL'DEK USTUN KENGLIGI — Posway'dagi barcha .xl-table
// jadvallar uchun (sahifalarga alohida kod qo'shish shart emas).
//
//  • Ustun nomining o'ng chegarasini (eng o'ngdagi ustunniki ham) sichqoncha/
//    barmoq bilan tortish — ustun kengayadi yoki torayadi. Kengayganda joy
//    avval bo'sh joydan, keyin ortiqcha keng ustunlardan olinadi.
//  • (2026-12-24) HECH NARSA YASHIRINMAYDI: ustun ichidagi eng uzun raqam,
//    sana yoki tugmadan torayolmaydi. Uzun nom va tugmalar 2-qatorga tushadi.
//    Baribir sig'masa (kichik ekran) — jadval yon tomonga suriladi.
//  • Chegarada 2 marta bosish — shu ustun yozuviga moslashadi (bo'sh joy
//    yo'qoladi), bo'shagan joy "Nomi" kabi asosiy ustunga o'tadi.
//  • Ustun nomida 2 marta bosish — butun jadval yozuvlarga moslashadi.
//  • Kengliklar SHU KOMPYUTERDA saqlanadi (localStorage) — har kompyuter
//    o'z monitoriga mos. Hisob-kitobga hech qanday ta'siri yo'q.
//  • Telefonda (≤768px) ishlamaydi — u yerda kartochka ko'rinishi.
// ---------------------------------------------------------------------

const STORE = 'posway.xlColumns.v2';
const MIN_W = 44;

function readAll() {
  try { return JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch { return {}; }
}
function writeOne(key, val) {
  try {
    const all = readAll();
    if (val) all[key] = val; else delete all[key];
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch { /* xotira to'lgan/yopiq — jim o'tamiz */ }
}

function desktop() { return window.matchMedia('(min-width: 769px)').matches; }
function heads(table) { return Array.from(table.querySelectorAll(':scope > thead > tr:first-child > th')); }

// Jadval "imzosi": sahifa + ustun nomlari. Ustunlar o'zgarsa (masalan, Brend
// paydo bo'lsa) — boshqa sozlama ishlatiladi, eskisi buzilmaydi.
function keyOf(table) {
  const names = heads(table).map((th) => latinText(th).trim()).join('|');
  return `${window.location.pathname}::${names}`;
}

function growIndex(ths) {
  const i = ths.findIndex((th) => th.classList.contains('xl-grow'));
  return i >= 0 ? i : 1;
}

// Kengliklar — joy (konteyner) enining foizida saqlanadi: ustun toraysa, jadval
// ham torayadi va o'ngda bo'sh joy qoladi. Ekranga chiqarishdan oldin har safar
// eng tor chegaraga (floors) solishtiriladi: saqlangan en yozuvni kesmaydi.
function setPx(table, px) {
  const W = containerWidth(table);
  const tot = px.reduce((a, b) => a + b, 0) || 1;
  const over = tot > W + 1;
  table.classList.add('xl-fixed');
  table.classList.toggle('xl-over', over);
  table.style.maxWidth = over ? 'none' : '';
  table.style.width = `${over ? (tot / W) * 100 : Math.min(100, (tot / W) * 100)}%`;
  heads(table).forEach((th, k) => { th.style.width = `${(px[k] / tot) * 100}%`; });
}

function clear(table) {
  table.classList.remove('xl-fixed', 'xl-over');
  table.style.width = ''; table.style.maxWidth = '';
  heads(table).forEach((th) => { th.style.width = ''; });
  delete table.dataset.xlSig;
}

// Istalgan enni yozuv sig'adigan holga keltirish: tor ustunlar kengayadi,
// joy ortiqcha keng ustunlardan (yetmasa — jadval yon tomonga suriladi).
function fit(table, want, m) {
  const W = containerWidth(table);
  const { floor, max } = m;
  const px = want.map((w, i) => Math.max(w, floor[i]));
  const sum = () => px.reduce((a, b) => a + b, 0);
  for (const base of [px.map((_, i) => Math.max(max[i], floor[i])), floor]) {
    const over = sum() - W;
    if (over <= 0) break;
    const slack = px.map((w, i) => Math.max(0, w - base[i]));
    const all = slack.reduce((a, b) => a + b, 0);
    if (all > 0) slack.forEach((x, i) => { px[i] -= (x * Math.min(all, over)) / all; });
  }
  // Bo'sh joy qolsa — tugmalar bir qatorga sig'adigan bo'ladi.
  for (const k of actionIndexes(table)) {
    const add = Math.min(Math.max(0, W - sum()), Math.max(0, max[k] - px[k]));
    px[k] += add;
  }
  return px;
}

// Yozuvlar yoki ekran o'zgargandagina qayta o'lchanadi (katta jadval sekinlashmasin).
// Hali qo'l tegmagan jadval ham ekranga sig'may qolsa — o'zi joylashtiriladi.
function apply(table, pcts) {
  const W = containerWidth(table);
  const own = pcts && pcts.length === heads(table).length ? pcts : null;
  const sig = [Math.round(W), uiZoom(), document.documentElement.style.getPropertyValue('--font'), own ? own.join() : '-', table.rows.length, table.textContent.length].join('|');
  if (table.dataset.xlSig === sig) return;
  if (table.classList.contains('xl-fixed') && !own) clear(table);
  table.dataset.xlSig = sig;
  if (!own && !tooWide(table, W)) return;
  const m = measure(table);
  setPx(table, fit(table, own ? own.map((p) => (p * W) / 100) : m.max, m));
}

function tooWide(table, W) {
  if (table.getBoundingClientRect().width / uiZoom() > W + 2) return true;
  // Yozuvi o'z katagiga sig'maganlar (birinchi qatorlar bo'yicha).
  return Array.from(table.rows).slice(0, 40).some((r) => Array.from(r.cells).some((c) => c.scrollWidth > c.clientWidth + 2));
}

function currentPx(table) { return heads(table).map((th) => th.getBoundingClientRect().width / uiZoom()); }

function savePx(table, px) {
  const W = containerWidth(table);
  const pcts = px.map((w) => Math.round((w / W) * 10000) / 100);
  writeOne(keyOf(table), pcts);
  delete table.dataset.xlSig;
  apply(table, pcts);
}

// Brauzerdan ustunlarning "tabiiy" kengligini so'raymiz: max — hammasi bir
// qatorda, min — eng tor (so'zlar qatorlarga bo'lingan) holat, floor — ustunni
// shundan toraytirib bo'lmaydi: summa, sana, telefon, son bir qatorda turadi.
const ONE_LINE = 260;
function measure(table) {
  const ths = heads(table);
  const saved = { cls: table.className, width: table.style.width, maxW: table.style.maxWidth, minW: table.style.minWidth, ws: ths.map((th) => th.style.width) };
  table.classList.remove('xl-fixed', 'xl-over');
  ths.forEach((th) => { th.style.width = ''; });
  table.classList.add('xl-measure', 'xl-measure-max');
  table.style.maxWidth = 'none';
  table.style.setProperty('min-width', '0', 'important');
  table.style.width = 'max-content';
  const max = currentPx(table).map((w) => w + 6); // ozgina zaxira — nomlar qisqarmasin
  table.classList.replace('xl-measure-max', 'xl-measure-min');
  table.style.width = '1px'; // jadval eng tor holiga tushadi (min-content)
  const min = currentPx(table).map((w) => w + 2);
  table.className = saved.cls;
  table.style.width = saved.width;
  table.style.maxWidth = saved.maxW;
  table.style.minWidth = saved.minW;
  ths.forEach((th, i) => { th.style.width = saved.ws[i]; });
  const g = growIndex(ths);
  const acts = new Set(actionIndexes(table));
  const row = table.querySelector(':scope > tbody > tr');
  let floor = max.map((mx, i) => {
    const lo = Math.max(MIN_W, min[i]);
    if (acts.has(i)) return Math.max(lo, Math.min(mx, 300)); // tugmalar bitta ustun bo'lib qolmasin
    if (row?.children[i]?.querySelector('input, select')) return Math.max(lo, Math.min(mx, 110));
    if (i === g && ths[i].classList.contains('xl-grow')) return Math.max(lo, Math.min(mx, 160));
    return mx <= ONE_LINE ? Math.max(lo, mx) : Math.max(lo, 180);
  });
  // Kichik ekran: bir qatorda sig'masa, hamma yozuv qatorlarga bo'linadi.
  const fits = () => floor.reduce((a, b) => a + b, 0) <= containerWidth(table);
  if (!fits()) floor = min.map((w, i) => Math.max(MIN_W, w, acts.has(i) ? Math.min(max[i], 240) : 0));
  if (!fits()) floor = min.map((w) => Math.max(MIN_W, w));
  return { max, min, floor };
}

function containerWidth(table) {
  const parent = table.parentElement;
  const cs = parent ? getComputedStyle(parent) : null;
  const pad = cs ? parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) : 0;
  return Math.max(200, (parent ? parent.clientWidth : table.clientWidth) - pad);
}

// Butun jadvalni yozuvlarga moslash: hammasi bir qatorda. Ortgan joy hech kimga
// berilmaydi (o'ngda bo'sh qoladi); yetmasa — Nomi va tugmalar qatorlarga bo'linadi.
function autoFitAll(table) {
  const m = measure(table);
  savePx(table, fit(table, m.max, m));
}

// i-ustun eni `to` bo'ladi. Kengaysa joy tartib bilan olinadi: o'ngdagi bo'sh joy →
// ortiqcha keng ustunlar (eng o'ngdan) → Nomi va tugmalar (qatorlarga bo'linadi).
function resizeTo(px0, i, to, m, W, g) {
  const px = px0.slice();
  const { floor, max } = m;
  to = Math.max(floor[i], to);
  if (to <= px[i]) { px[i] = to; return px; }
  let need = to - px[i];
  const take = (w) => { px[i] += w; need -= w; };
  take(Math.min(need, Math.max(0, W - px.reduce((a, b) => a + b, 0))));
  const donors = [];
  for (let k = px.length - 1; k > i; k -= 1) donors.push(k);
  if (g < i) donors.push(g);
  for (let k = i - 1; k >= 0; k -= 1) if (k !== g) donors.push(k);
  for (const base of [px.map((_, k) => Math.max(max[k], floor[k])), floor]) {
    for (const k of donors) {
      const w = Math.min(Math.max(0, px[k] - base[k]), Math.max(0, need));
      px[k] -= w; take(w);
    }
  }
  return px;
}

// Bitta ustunni yozuviga moslash (chegarada 2 marta bosish).
function autoFitOne(table, i) {
  if (!table.classList.contains('xl-fixed')) { autoFitAll(table); return; }
  const m = measure(table);
  savePx(table, resizeTo(currentPx(table), i, m.max[i], m, containerWidth(table), growIndex(heads(table))));
}

function actionIndexes(table) {
  const row = table.querySelector(':scope > tbody > tr');
  const out = [];
  if (row) Array.from(row.children).forEach((td, k) => { if (td.classList.contains('actions-cell') || td.querySelector(':scope > .actions-wrap, :scope > div > .btn, :scope > .btn')) out.push(k); });
  return out;
}

function startDrag(table, i, startX) {
  const m = measure(table);
  const px0 = fit(table, currentPx(table), m);
  const W = containerWidth(table);
  const g = growIndex(heads(table));
  let last = px0;
  let moved = false;
  document.body.classList.add('xl-resizing');
  const activeTh = heads(table)[i]; if (activeTh) activeTh.classList.add('xl-active');
  const move = (x) => {
    const dx = (x - startX) / uiZoom();
    if (!moved && Math.abs(dx) < 2) return; // shunchaki bosildi
    moved = true;
    last = resizeTo(px0, i, px0[i] + dx, m, W, g);
    setPx(table, last);
  };
  const onMove = (e) => { move(e.touches ? e.touches[0].clientX : e.clientX); };
  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    window.removeEventListener('touchmove', onMove);
    window.removeEventListener('touchend', onUp);
    document.body.classList.remove('xl-resizing');
    if (activeTh) activeTh.classList.remove('xl-active');
    if (moved) savePx(table, last);
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  window.addEventListener('touchmove', onMove, { passive: true });
  window.addEventListener('touchend', onUp);
}

function enhance(table) {
  if (!desktop() || document.body.classList.contains('xl-resizing')) return;
  const ths = heads(table);
  if (ths.length < 2 || !ths[0].offsetWidth) return; // yopiq yoki kartochka ko'rinishida
  ths.forEach((th) => {
    th.dataset.xlLabel = (th.textContent || '').trim();
    if (!th.title) th.title = "2 marta bosing — jadval yozuvlarga moslashadi. Chegarani torting — ustun eni.";
    if (th.querySelector(':scope > .xl-col-grip')) return;
    const grip = document.createElement('span');
    grip.className = 'xl-col-grip';
    grip.title = "Torting — ustun eni. 2 marta bosing — yozuviga moslashadi.";
    // (2026-12-19) Ustun tartibi o'zgarishi mumkin (masalan, Brend ustuni keyin
    // paydo bo'ladi) — shuning uchun qaysi ustun ekanini HAR SAFAR bosilganda
    // aniqlaymiz, oldindan yodlab qo'ymaymiz.
    const idx = () => heads(table).indexOf(th);
    grip.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); startDrag(table, idx(), e.clientX); });
    grip.addEventListener('touchstart', (e) => { e.stopPropagation(); startDrag(table, idx(), e.touches[0].clientX); }, { passive: true });
    grip.addEventListener('dblclick', (e) => { e.preventDefault(); e.stopPropagation(); autoFitOne(table, idx()); });
    th.appendChild(grip);
  });
  if (!table.dataset.xlDbl) {
    table.dataset.xlDbl = '1';
    table.addEventListener('dblclick', (e) => {
      const th = e.target.closest('th');
      if (!th || !th.closest('thead') || e.target.closest('.xl-col-grip') || th.closest('table') !== table) return;
      e.preventDefault();
      autoFitAll(table);
    });
  }
  const saved = readAll()[keyOf(table)];
  apply(table, saved);
}

let started = false;
export function startXlColumns() {
  if (started || typeof window === 'undefined') return;
  started = true;
  let queued = false;
  const run = () => {
    queued = false;
    document.querySelectorAll('table.xl-table').forEach(enhance);
  };
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(run); } };
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', schedule);
  schedule();
}
