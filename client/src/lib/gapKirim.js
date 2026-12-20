// ---------------------------------------------------------------------
// (2026-12-20) 🎤 GAPIRIB KIRIM — matnni kirim qatorlariga ajratish.
//
// Telefon klaviaturasidagi 🎤 (masalan Gboard) bilan gapirilgan matn
// shu yerda AI'siz, bepul va limitsiz bo'linadi. Har bir mahsulot bir xil
// tartibda aytiladi:
//     nomi (mashina bilan) → soni (dona) → tan narx → sotish narxi
// Masalan: "Moy filtri Nexia 10 dona 25 ming 35 ming keyingi
//           Havo filtri Cobalt 8 ta 40 ming 55 ming"
// Sotish narxi aytilmasa — Posway foyda foizi jadvalidan hisoblaydi.
// Qo'shimcha (ixtiyoriy): "GM / OEM / xitoy / ishlatilgan" — turi,
// "kafolat 3 oy" — kafolat.
// Mahsulotlar yangi qator, nuqta, nuqtali vergul yoki «keyingi» so'zi
// bilan ajraladi; ajratilmasa ham ikkita narxdan keyin kelgan so'z yangi
// mahsulot deb olinadi.
// ---------------------------------------------------------------------

const APOS = /[ʻʼ'`‘’ʹ]/g;

function norm(w) {
  return String(w || '').toLowerCase().replace(APOS, "'");
}

const ONES = {
  nol: 0, bir: 1, ikki: 2, uch: 3, "to'rt": 4, tort: 4, besh: 5, olti: 6, yetti: 7, sakkiz: 8, "to'qqiz": 9, toqqiz: 9,
};
const TENS = {
  "o'n": 10, on: 10, yigirma: 20, "o'ttiz": 30, ottiz: 30, qirq: 40, ellik: 50, oltmish: 60, yetmish: 70, sakson: 80, "to'qson": 90, toqson: 90,
};
const MAG = { ming: 1000, million: 1e6, mln: 1e6, milyon: 1e6, mlrd: 1e9, milliard: 1e9 };

const UNIT_WORDS = {
  dona: 'dona', ta: 'dona', shtuk: 'dona', shtuka: 'dona', komplekt: 'dona', kompl: 'dona', juft: 'dona',
  kg: 'kg', kilo: 'kg', kilogramm: 'kg', gramm: 'gramm', gr: 'gramm', metr: 'metr', m: 'metr', litr: 'litr', l: 'litr',
};
// Raqamlar orasida kelsa e'tiborga olinmaydigan so'zlar.
const FILLER = new Set([
  "so'm", 'som', 'sum', "so'mdan", 'somdan', 'sumdan', 'dan', 'tan', 'tannarx', 'tannarxi', 'tannarx', 'narx', 'narxi', 'narxda',
  'sotish', 'sotishi', 'sotiladi', 'sotuv', 'kelish', 'kelgan', 'keldi', 'ga', 'va', 'esa', 'soni', 'sonì', 'tadan', 'donadan',
]);
const TYPE_WORDS = {
  gm: 'GM', original: 'GM', orginal: 'GM', asl: 'GM',
  oem: 'OEM XITOY', xitoy: 'OEM XITOY', kitay: 'OEM XITOY', xitoyniki: 'OEM XITOY',
  ishlatilgan: 'B/U', razbor: 'B/U', 'b/u': 'B/U', bu: null, // «bu» — oddiy so'z ham, faqat «b/u» olinadi
};
const CARS = [
  'nexia', 'neksiya', 'damas', 'labo', 'cobalt', 'kobalt', 'lacetti', 'lasetti', 'gentra', 'spark', 'matiz', 'malibu', 'captiva', 'kaptiva',
  'tracker', 'treker', 'onix', 'oniks', 'epica', 'tico', 'tiko', 'equinox', 'trailblazer', 'orlando', 'monza', 'tahoe', 'kia', 'hyundai',
];
const CAR_NAME = {
  neksiya: 'Nexia', kobalt: 'Cobalt', lasetti: 'Lacetti', kaptiva: 'Captiva', treker: 'Tracker', oniks: 'Onix', tiko: 'Tico',
};
const SEP_WORDS = new Set(['keyingi', 'keyingisi', 'navbatdagi']);

function wordNumber(w) {
  if (w in ONES) return ONES[w];
  if (w in TENS) return TENS[w];
  return null;
}

// "10ta", "beshta", "o'ntadan" → [raqam, birlik]
function splitSuffix(w) {
  const m = w.match(/^(.+?)(tadan|ta|donadan|dona)$/);
  if (!m) return null;
  const base = m[1];
  if (/^\d+([.,]\d+)?$/.test(base)) return [Number(base.replace(',', '.')), 'dona'];
  const n = wordNumber(base);
  if (n !== null) return [n, 'dona'];
  return null;
}

// Matnni bo'laklarga ajratish: {k:'num'|'mag'|'unit'|'word'|'sep'|'yarim'|'yuz', ...}
function lex(text) {
  const out = [];
  const raw = String(text || '')
    .replace(/\r/g, '')
    .replace(/(\d)\s*(?:so'm|som|sum)\b/gi, '$1 ')
    .replace(/[;\n]+/g, ' | ')
    // Nuqta — raqamlar orasida bo'lmasa ajratuvchi
    .replace(/\.(?!\d)/g, ' | ')
    .replace(/,(?!\d)/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  for (let i = 0; i < raw.length; i += 1) {
    const orig = raw[i];
    const w = norm(orig).replace(/^[("«]+|[)"»:!?]+$/g, '');
    if (!w) continue;
    if (w === '|' || SEP_WORDS.has(w)) { out.push({ k: 'sep' }); continue; }
    // Bo'shliq bilan yozilgan minglik: "25 000" → 25000
    if (/^\d{3}$/.test(w) && out.length && out[out.length - 1].k === 'num' && out[out.length - 1].digits && !out[out.length - 1].frac) {
      const prev = out[out.length - 1];
      prev.v = prev.v * 1000 + Number(w);
      prev.orig += ` ${orig}`;
      continue;
    }
    if (/^\d+([.,]\d+)?$/.test(w)) {
      out.push({ k: 'num', v: Number(w.replace(',', '.')), digits: true, frac: /[.,]/.test(w), orig });
      continue;
    }
    // "25.000" / "1.500.000"
    if (/^\d{1,3}(\.\d{3})+$/.test(w)) { out.push({ k: 'num', v: Number(w.replace(/\./g, '')), digits: true, orig }); continue; }
    if (w in MAG) { out.push({ k: 'mag', v: MAG[w], orig }); continue; }
    if (w === 'yuz') { out.push({ k: 'yuz', orig }); continue; }
    if (w === 'yarim') { out.push({ k: 'yarim', orig }); continue; }
    const wn = wordNumber(w);
    if (wn !== null) { out.push({ k: 'num', v: wn, orig }); continue; }
    const suf = splitSuffix(w);
    if (suf) { out.push({ k: 'num', v: suf[0], orig }); out.push({ k: 'unit', v: suf[1], orig: '' }); continue; }
    // Birlik so'zi faqat raqamdan keyin birlik ("10 dona"); aks holda nomning
    // bir qismi ("Sseplenie komplekt").
    const prevK = out.length ? out[out.length - 1].k : '';
    if (w in UNIT_WORDS && (prevK === 'num' || prevK === 'mag' || prevK === 'yuz' || prevK === 'yarim')) { out.push({ k: 'unit', v: UNIT_WORDS[w], orig }); continue; }
    out.push({ k: 'word', w, orig });
  }
  return out;
}

// Ketma-ket raqam bo'laklarini sonlarga yig'ish.
// "yigirma besh ming" → 25000; "1 million 200 ming" → 1200000;
// "25 ming 35 ming" → 25000 va 35000 (ikkita son).
function readNumber(toks, i) {
  const atoms = [];
  let j = i;
  while (j < toks.length) {
    const start = j;
    // --- atom: 0..999 (so'z bilan) yoki bitta raqam, keyin ixtiyoriy yuz/yarim/ming ---
    let small = 0;
    let has = false;
    let half = false;
    let digit = false;
    while (j < toks.length) {
      const u = toks[j];
      if (u.k === 'num' && u.digits) {
        if (has) break;
        small = u.v; has = true; digit = true; j += 1;
      } else if (u.k === 'num') {
        if (digit) break;
        if (u.v >= 10 && small % 100 !== 0) break; // o'nlik allaqachon bor
        if (u.v < 10 && small % 10 !== 0) break; // birlik allaqachon bor
        small += u.v; has = true; j += 1;
      } else if (u.k === 'yuz') {
        if (has && small >= 100) break;
        small = (has ? small : 1) * 100; has = true; j += 1;
      } else if (u.k === 'yarim') {
        if (half) break;
        half = true; has = true; j += 1;
      } else break;
    }
    let mag = 1;
    if (j < toks.length && toks[j].k === 'mag') {
      mag = toks[j].v; j += 1;
      if (!has) { small = 1; has = true; }
    }
    if (!has) { j = start; break; }
    const prev = atoms[atoms.length - 1];
    if (prev && !(prev.mag > 1 && mag < prev.mag)) { j = start; break; }
    atoms.push({ value: (small + (half ? 0.5 : 0)) * mag, mag });
    if (mag === 1) break; // kattaliksiz atomdan keyin son tugaydi
  }
  if (atoms.length === 0) return null;
  const orig = toks.slice(i, j).map((t) => t.orig).filter(Boolean).join(' ');
  return { value: atoms.reduce((x, a) => x + a.value, 0), next: j, orig };
}

function titleCar(w) {
  return CAR_NAME[w] || w.charAt(0).toUpperCase() + w.slice(1);
}

// Bitta mahsulot bo'lagini qatorga aylantirish.
function buildRow(part) {
  const nameWords = [];
  const nums = []; // {value, unit, orig}
  let turi = '';
  let kafolat = null;
  const cars = [];
  for (const p of part) {
    if (p.k === 'word') {
      const w = p.w;
      if (w in TYPE_WORDS && TYPE_WORDS[w]) { turi = TYPE_WORDS[w]; continue; }
      if (CARS.includes(w)) cars.push(titleCar(w));
      nameWords.push(p.orig);
    } else if (p.k === 'kafolat') {
      kafolat = p.days;
    } else if (p.k === 'number') {
      nums.push(p);
    } else if (p.k === 'name-num') {
      nameWords.push(p.orig);
    }
  }
  const errors = [];
  let q = -1;
  for (let i = nums.length - 2; i >= 0; i -= 1) { if (nums[i].unit) { q = i; break; } }
  if (q === -1) q = nums.length >= 3 ? nums.length - 3 : 0;
  const before = nums.slice(0, q);
  const name = [...nameWords, ...before.map((n) => n.orig)].join(' ').replace(/\s+/g, ' ').trim();
  const qty = nums[q];
  const cost = nums[q + 1];
  const sale = nums[q + 2];
  if (!name) errors.push("nomi yo'q");
  if (nums.length < 2) errors.push(nums.length === 0 ? "soni va narxi aytilmadi" : 'tan narxi aytilmadi');
  if (nums.length > q + 3) errors.push(`ortiqcha raqam: ${nums.slice(q + 3).map((n) => n.orig).join(', ')}`);
  const row = {
    nomi: name.charAt(0).toUpperCase() + name.slice(1),
    soni: qty ? qty.value : 0,
    tan_narx: cost ? cost.value : 0,
    birlik: qty?.unit || 'dona',
  };
  if (sale) row.sotish_narxi = sale.value;
  if (turi) row.turi = turi;
  if (cars.length) row.mashina = [...new Set(cars)].join(', ');
  if (kafolat !== null) row.kafolat_kun = kafolat;
  return { row, errors };
}

export function parseGapKirim(text) {
  const toks = lex(text);
  const parts = [];
  let cur = [];
  let numCount = 0;
  let pendingNums = []; // nomdan keyin, lekin hali 2 ta son yig'ilmagan
  const flushPending = () => {
    // Ikki sondan kam bo'lib, keyin yana so'z kelsa — bu sonlar nomning bir qismi ("Dvorniki 50 sm")
    for (const n of pendingNums) cur.push({ k: 'name-num', orig: n.orig });
    cur = cur.filter((x) => !pendingNums.includes(x));
    pendingNums = [];
    numCount = 0;
  };
  const endPart = () => {
    if (cur.some((x) => x.k === 'word' || x.k === 'number' || x.k === 'name-num')) parts.push(cur);
    cur = [];
    numCount = 0;
    pendingNums = [];
  };
  let i = 0;
  while (i < toks.length) {
    const t = toks[i];
    if (t.k === 'sep') { endPart(); i += 1; continue; }
    if (t.k === 'word' && t.w === 'kafolat') {
      const n = readNumber(toks, i + 1);
      if (n) {
        let days = n.value;
        let j = n.next;
        const unitW = toks[j]?.k === 'word' ? toks[j].w : '';
        if (/^oy/.test(unitW)) { days *= 30; j += 1; } else if (/^yil/.test(unitW)) { days *= 365; j += 1; } else if (/^kun/.test(unitW)) j += 1;
        cur.push({ k: 'kafolat', days: Math.round(days) });
        i = j;
        continue;
      }
      if (toks[i + 1]?.k === 'word' && /^(yo'q|yoq|siz)$/.test(toks[i + 1].w)) { cur.push({ k: 'kafolat', days: 0 }); i += 2; continue; }
      i += 1;
      continue;
    }
    if (t.k === 'num' || t.k === 'yuz' || t.k === 'yarim' || t.k === 'mag') {
      const n = readNumber(toks, i);
      if (!n) { i += 1; continue; }
      let unit = '';
      let j = n.next;
      while (toks[j] && (toks[j].k === 'unit' || (toks[j].k === 'word' && FILLER.has(toks[j].w)))) {
        if (toks[j].k === 'unit' && !unit) unit = toks[j].v;
        j += 1;
      }
      const rec = { k: 'number', value: n.value, unit, orig: [n.orig, unit && toks[n.next]?.orig].filter(Boolean).join(' ') };
      cur.push(rec);
      numCount += 1;
      if (numCount < 2) pendingNums.push(rec); else pendingNums = [];
      i = j;
      continue;
    }
    if (t.k === 'unit') { i += 1; continue; }
    if (t.k === 'word') {
      if (FILLER.has(t.w) && numCount > 0) { i += 1; continue; }
      if (t.w in TYPE_WORDS && TYPE_WORDS[t.w] && numCount >= 2) { cur.push(t); i += 1; continue; }
      if (numCount >= 2) endPart();
      else if (numCount === 1) flushPending();
      cur.push(t);
      i += 1;
      continue;
    }
    i += 1;
  }
  endPart();
  return parts.map((p, idx) => {
    const { row, errors } = buildRow(p);
    const src = p.map((x) => x.orig || (x.k === 'kafolat' ? `kafolat ${x.days} kun` : '')).filter(Boolean).join(' ');
    return { ...row, _n: idx + 1, _src: src, _errors: errors };
  });
}
