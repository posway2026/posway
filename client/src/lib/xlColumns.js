import { uiZoom } from './theme.js';
// ---------------------------------------------------------------------
// (2026-12-19) EXCEL'DEK USTUN KENGLIGI — Posway'dagi barcha .xl-table
// jadvallar uchun (sahifalarga alohida kod qo'shish shart emas).
//
//  • Ustun nomining o'ng chegarasini sichqoncha/barmoq bilan tortish —
//    ustun kengayadi yoki torayadi, yonidagi ustun teskari o'zgaradi:
//    jadval hech qachon ekrandan chiqib ketmaydi.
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
  const names = heads(table).map((th) => (th.textContent || '').trim()).join('|');
  return `${window.location.pathname}::${names}`;
}

function growIndex(ths) {
  const i = ths.findIndex((th) => th.classList.contains('xl-grow'));
  return i >= 0 ? i : 1;
}

// (2026-12-19, v2) Kengliklar — joy (konteyner) enining foizida. Jadval eni =
// ustunlar yig'indisi (100% dan oshmaydi): ustun toraysa, jadval ham torayadi
// va o'ngda bo'sh joy qoladi — Excel'dagidek. Eski sozlamalar (yig'indi 100)
// avvalgidek ishlaydi.
function apply(table, pcts) {
  const ths = heads(table);
  if (!pcts || pcts.length !== ths.length) {
    table.classList.remove('xl-fixed');
    table.style.width = '';
    ths.forEach((th) => { th.style.width = ''; });
    return;
  }
  const sum = Math.min(100, pcts.reduce((a, b) => a + b, 0)) || 100;
  const total = pcts.reduce((a, b) => a + b, 0) || 1;
  table.classList.add('xl-fixed');
  table.style.width = `${sum}%`;
  ths.forEach((th, i) => { th.style.width = `${(pcts[i] / total) * 100}%`; });
}

function currentPx(table) { return heads(table).map((th) => th.getBoundingClientRect().width / uiZoom()); }

function savePx(table, px) {
  const W = containerWidth(table);
  const total = px.reduce((a, b) => a + b, 0) || 1;
  const base = Math.max(W, total); // sig'masa — 100% ga mutanosib siqiladi
  const pcts = px.map((w) => Math.round((w / base) * 10000) / 100);
  apply(table, pcts);
  writeOne(keyOf(table), pcts);
}

// Brauzerdan ustunlarning "tabiiy" kengligini so'raymiz: max — hammasi bir
// qatorda, min — eng tor (so'zlar bo'linib) holatda.
function measure(table) {
  const ths = heads(table);
  const saved = { layout: table.className, width: table.style.width, ws: ths.map((th) => th.style.width) };
  table.classList.remove('xl-fixed');
  ths.forEach((th) => { th.style.width = ''; });
  table.classList.add('xl-measure', 'xl-measure-max');
  table.style.width = 'max-content';
  const max = currentPx(table).map((w) => w + 6); // ozgina zaxira — nomlar qisqarmasin
  table.classList.remove('xl-measure-max');
  table.style.width = '1px'; // jadval eng tor holiga tushadi (min-content)
  const min = currentPx(table).map((w) => w + 2);
  table.classList.remove('xl-measure');
  table.style.width = saved.width;
  table.className = saved.layout;
  ths.forEach((th, i) => { th.style.width = saved.ws[i]; });
  return { max, min };
}

function containerWidth(table) {
  const parent = table.parentElement;
  const cs = parent ? getComputedStyle(parent) : null;
  const pad = cs ? parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) : 0;
  return Math.max(200, (parent ? parent.clientWidth : table.clientWidth) - pad);
}

// "Egiluvchan" ustunlar — siqilsa ham o'qiladigan: Nomi (asosiy) va tugmalar
// (ikki qatorga tushadi). Qolganlari (summa, sana, son) bo'linmasligi kerak.
function flexIndexes(table) {
  const ths = heads(table);
  const g = growIndex(ths);
  const row = table.querySelector(':scope > tbody > tr');
  const out = new Set([g]);
  // (2026-12-20) Tugmalar ustuni endi egiluvchan emas — Excel'dagidek bir
  // qatorda turadi (qator balandligi o'zgarmasligi uchun).
  void row;
  return out;
}

// Butun jadvalni yozuvlarga moslash: summa/sana/son ustunlari to'liq (bir
// qatorda) bo'ladi; qolgan joy Nomi va tugmalar ustuniga beriladi. Joy
// yetmasa — Nomi va tugmalar torayadi (ikki qatorga tushadi), lekin jadval
// baribir ekranga sig'adi.
function autoFitAll(table) {
  const { max, min } = measure(table);
  const W = containerWidth(table);
  const ths = heads(table);
  const g = growIndex(ths);
  const flex = flexIndexes(table);
  let px = max.map((m, i) => (flex.has(i) ? min[i] : m));
  let free = W - px.reduce((a, b) => a + b, 0);
  if (free >= 0) {
    // Egiluvchan ustunlarga ehtiyojiga qarab (eng ko'pi bilan to'liq eni).
    const want = Array.from(flex).map((i) => [i, Math.max(0, max[i] - px[i])]);
    const sumWant = want.reduce((a, [, w]) => a + w, 0);
    if (sumWant > 0) {
      const give = Math.min(free, sumWant);
      want.forEach(([i, w]) => { px[i] += (give * w) / sumWant; });
      free -= give;
    }
    // Ortgan joy hech kimga berilmaydi — jadval yozuvlarga mos torayadi
    // (Excel'dagi 2 marta bosish kabi), o'ngda bo'sh joy qoladi.
  } else {
    // Sig'masa: hamma ustun eng tor holidan boshlab mutanosib.
    const sumMin = min.reduce((a, b) => a + b, 0);
    const extra = Math.max(0, W - sumMin);
    const want = max.map((m, i) => Math.max(0, m - min[i]));
    const sumWant = want.reduce((a, b) => a + b, 0) || 1;
    px = min.map((m, i) => m + (extra * want[i]) / sumWant);
  }
  savePx(table, px.map((w) => Math.max(MIN_W, w)));
}

// Bitta ustunni yozuviga moslash (chegarada 2 marta bosish): farq avval eng
// o'ngdagi ustundan, yetmasa — asosiy ustundan (Nomi) olinadi/beriladi.
function autoFitOne(table, i) {
  const { max, min } = measure(table);
  if (!table.classList.contains('xl-fixed')) { autoFitAll(table); return; }
  const ths = heads(table);
  const px = currentPx(table);
  let delta = Math.max(MIN_W, max[i]) - px[i];
  if (delta < 0) { px[i] += delta; savePx(table, px); return; } // torayish — jadval ham torayadi
  const freeRoom = Math.max(0, containerWidth(table) - px.reduce((a, b) => a + b, 0));
  const useFree = Math.min(freeRoom, delta); px[i] += useFree; delta -= useFree;
  const donors = [absorberOf(table, i), growIndex(ths)].filter((k, n, a) => k !== i && a.indexOf(k) === n);
  for (const k of donors) {
    if (delta === 0) break;
    const room = px[k] - Math.max(MIN_W, min[k]);
    const take = delta > 0 ? Math.min(delta, Math.max(0, room)) : delta; // torayganda — hammasi shu ustunga
    px[i] += take; px[k] -= take; delta -= take;
  }
  savePx(table, px);
}

// (2026-12-19) Excel'dagidek: faqat tortilgan ustun o'zgaradi, o'ngdagilari
// butunligicha suriladi. Jadval ekrandan chiqmasligi uchun farq ENG O'NGDAGI
// ustundan olinadi/unga beriladi (Excel'dagi jadvaldan keyingi bo'sh joy
// kabi). U o'zining eng tor holiga (tugmalar sig'adigan) yetsa — to'xtaydi.
// Eng o'ngdagi ustunning o'zi tortilsa — farq asosiy ustunga (Nomi) o'tadi.
function absorberOf(table, i) {
  const ths = heads(table);
  const last = ths.length - 1;
  if (i !== last) return last;
  const g = growIndex(ths);
  return g !== i ? g : Math.max(0, i - 1);
}

function actionIndexes(table) {
  const row = table.querySelector(':scope > tbody > tr');
  const out = [];
  if (row) Array.from(row.children).forEach((td, k) => { if (td.classList.contains('actions-cell') || td.querySelector(':scope > .actions-wrap, :scope > div > .btn')) out.push(k); });
  return out;
}

function startDrag(table, i, startX) {
  const wasFixed = table.classList.contains('xl-fixed');
  const { min, max } = measure(table);
  const px0 = currentPx(table);
  // (2026-12-20) Birinchi marta tortilganda: tugmalar ustuni bir qatorga
  // to'liq sig'adigan qilinadi (joy asosiy ustundan olinadi).
  if (!wasFixed) {
    const Wc = containerWidth(table);
    const gg = growIndex(heads(table));
    for (const k of actionIndexes(table)) {
      if (k === i || !(max[k] > px0[k])) continue;
      const over = px0.reduce((a, b) => a + b, 0) + (max[k] - px0[k]) - Wc;
      const canTake = over > 0 ? Math.max(0, px0[gg] - Math.max(MIN_W, min[gg])) : 0;
      const add = over > 0 ? Math.max(0, (max[k] - px0[k]) - Math.max(0, over - canTake)) : max[k] - px0[k];
      px0[k] += add;
      if (over > 0) px0[gg] -= Math.min(canTake, over);
    }
  }
  const n = px0.length;
  const W = containerWidth(table);
  const total0 = px0.reduce((a, b) => a + b, 0);
  const free0 = Math.max(0, W - total0);
  const setPx = (px) => {
    const tot = px.reduce((a, b) => a + b, 0) || 1;
    table.classList.add('xl-fixed');
    table.style.width = `${Math.min(100, (tot / W) * 100)}%`;
    heads(table).forEach((th, k) => { th.style.width = `${(px[k] / tot) * 100}%`; });
  };
  setPx(px0);
  document.body.classList.add('xl-resizing');
  const activeTh = heads(table)[i]; if (activeTh) activeTh.classList.add('xl-active');
  const floor = (k) => Math.max(MIN_W, min[k] || MIN_W);
  // Kengaytirganda joy beradiganlar: o'ngdagilar (eng o'ngdan boshlab), keyin
  // asosiy ustun, keyin chapdagilar. Toraytirganda bo'shagan joy eng o'ngga.
  const g = growIndex(heads(table));
  const donors = [];
  for (let k = n - 1; k > i; k -= 1) donors.push(k);
  if (g < i) donors.push(g);
  for (let k = i - 1; k >= 0; k -= 1) if (k !== g) donors.push(k);
  const move = (x) => {
    let dx = (x - startX) / uiZoom();
    const px = px0.slice();
    if (dx < 0) {
      // Torayadi — faqat shu ustun; o'ngdagilar chapga suriladi.
      dx = Math.max(MIN_W - px0[i], dx);
      px[i] += dx;
    } else {
      const fromFree = Math.min(free0, dx);
      px[i] += fromFree;
      let need = dx - fromFree;
      for (const k of donors) {
        if (need <= 0) break;
        const room = Math.max(0, px0[k] - floor(k));
        const take = Math.min(room, need);
        px[k] -= take; px[i] += take; need -= take;
      }
    }
    setPx(px);
  };
  const onMove = (e) => { move(e.touches ? e.touches[0].clientX : e.clientX); };
  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    window.removeEventListener('touchmove', onMove);
    window.removeEventListener('touchend', onUp);
    document.body.classList.remove('xl-resizing');
    if (activeTh) activeTh.classList.remove('xl-active');
    savePx(table, currentPx(table));
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  window.addEventListener('touchmove', onMove, { passive: true });
  window.addEventListener('touchend', onUp);
}

function enhance(table) {
  if (!desktop() || document.body.classList.contains('xl-resizing')) return;
  const ths = heads(table);
  if (ths.length < 2) return;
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
