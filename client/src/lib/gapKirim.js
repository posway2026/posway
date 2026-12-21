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
// (2026-12-21) Erkin gap ham tushuniladi:
//   "Aziz akadan yuk naqdga olingan tulpor kabel 10 dona kelish narxi 10000
//    sotish narxi 15 ming bir kun kafolatga ega ikki dona qolganda ogohlantirish"
//   → ta'minotchi: Aziz aka, to'lov: naqd; nomi: Tulpor kabel, 10 dona,
//     tan 10 000, sotish 15 000, kafolat 1 kun, kam qolganda: 2.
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
  "so'm", 'som', 'sum', "so'mdan", 'somdan', 'sumdan', 'dan', 'narx', 'narxi', 'narxda', 'narxdan', 'narxida',
  'kelgan', 'keldi', 'ga', 'va', 'esa', 'tadan', 'donadan', 'ega', 'kerak', 'bilan', 'qilib',
]);
// (2026-12-21) Belgi so'zlar: keyingi son nimaligini aytadi.
const LABELS = {
  kelish: 'cost', tan: 'cost', tannarx: 'cost', tannarxi: 'cost', olish: 'cost', zakup: 'cost',
  kelishi: 'cost', kelishnarxi: 'cost', olishi: 'cost',
  sotilish: 'sale', sotilishi: 'sale', sotiladigan: 'sale', sotishnarxi: 'sale', sotuvi: 'sale',
  sotish: 'sale', sotishi: 'sale', sotiladi: 'sale', sotuv: 'sale', sotilsin: 'sale', sotamiz: 'sale',
  soni: 'qty', sonì: 'qty', miqdori: 'qty', miqdor: 'qty',
};
// Sarlavha (ta'minotchi va to'lov) so'zlari — faqat birinchi mahsulot nomidan oldin.
const PAY_WORDS = {
  naqd: 'naqd', naqdga: 'naqd', naqdda: 'naqd', naqdan: 'naqd', naxt: 'naqd', naxtga: 'naqd', naqt: 'naqd', naqtga: 'naqd',
  karta: 'karta', kartaga: 'karta', kartadan: 'karta', kartada: 'karta', plastik: 'karta', plastikka: 'karta',
  nasiya: 'nasiya', nasiyaga: 'nasiya', nasiyada: 'nasiya', qarzga: 'nasiya', qarz: 'nasiya',
};
const HEAD_FILLER = new Set(['yuk', 'yukni', 'yuklar', 'tovar', 'tovarlar', 'mol', 'mollar', 'olingan', 'olindi', 'oldim', 'oldik', 'olgan', 'olib', 'sotib', 'keldi', 'kelgan', 'kirim', 'kirimi', 'bugun', 'ga', 'va', 'bilan', 'qilindi']);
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
// (2026-12-21) Gap oxiridagi bog'lovchi so'zlar — yangi mahsulot nomi emas.
const TAIL_WORDS = new Set(['bor', "bo'ladi", 'boladi', 'beriladi', 'berilgan', 'ega', 'edi', 'olindi', 'olingan', 'xolos', 'tamom', "bo'ldi", 'boldi', 'deb', 'qilsin', "qo'y"]);
const NARX_RE = /^narx(i|ida|da|dan|idan|lari)?$/;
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
    // Vergul yoki nuqtali minglik: "150,000" / "25.000" / "1.500.000" → butun son.
    // "0,500" va "1,250 kg" — kasr son.
    if (/^[1-9]\d{0,2}([.,]\d{3})+$/.test(w)) {
      const nextW = norm(raw[i + 1]);
      const measured = /^(kg|kilo|kilogramm|litr|l|metr|m)$/.test(nextW) && /^\d+[.,]\d{3}$/.test(w);
      out.push({ k: 'num', v: measured ? Number(w.replace(',', '.')) : Number(w.replace(/[.,]/g, '')), digits: true, frac: true, orig });
      continue;
    }
    // Ovozda yopishib qolgan model va soni: "52/5010 dona" → "52/50" + 10 dona.
    const glued = w.match(/^(\d{1,3}\/\d{2})(\d{1,3})$/);
    if (glued && Number(glued[2]) > 0 && norm(raw[i + 1]) in UNIT_WORDS) {
      out.push({ k: 'word', w: glued[1], orig: glued[1] });
      out.push({ k: 'num', v: Number(glued[2]), digits: true, frac: true, guess: true, orig: glued[2] });
      continue;
    }
    // "kelgan narxi" / "olingan narxi" — tan narx belgisi
    if (/^(kelgan|olingan|olgan)$/.test(w) && NARX_RE.test(norm(raw[i + 1]))) { out.push({ k: 'lab', v: 'cost', w, orig }); continue; }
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
    if (w in LABELS) { out.push({ k: 'lab', v: LABELS[w], w, orig }); continue; }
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
    // (2026-12-21) "900 ming 6 oylik", "115 ming 1 dona qolsa" — kattaliksiz son
    // keyin birlik/kun/oy/qolganda kelsa, bu yangi son (oldingisiga qo'shilmaydi).
    if (prev && mag === 1) {
      const nx = toks[j];
      if (nx && (nx.k === 'unit' || (nx.k === 'word' && /^(kun|kunlik|oy|oylik|yil|yillik|qolganda|qolsa|qolganida|dona|ta)$/.test(nx.w)))) { j = start; break; }
      if (digit) { j = start; break; } // "25 ming 500" emas — raqam bilan yozilsa alohida son
    }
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
  const nums = []; // {value, unit, orig, role}
  let turi = '';
  let kafolat = null;
  let minQty = null;
  const cars = [];
  for (const p of part) {
    if (p.k === 'word') {
      const w = p.w;
      if (w in TYPE_WORDS && TYPE_WORDS[w]) { turi = TYPE_WORDS[w]; continue; }
      if (CARS.includes(w)) cars.push(titleCar(w));
      nameWords.push(p.orig);
    } else if (p.k === 'kafolat') {
      kafolat = p.days;
    } else if (p.k === 'min') {
      minQty = p.value;
    } else if (p.k === 'number') {
      nums.push(p);
    } else if (p.k === 'name-num') {
      nameWords.push(p.orig);
    }
  }
  const errors = [];
  const slot = { qty: null, cost: null, sale: null };
  for (const n of nums) if (n.role && !slot[n.role]) slot[n.role] = n;
  const free = nums.filter((n) => !n.role || slot[n.role] !== n);
  let nameExtra = [];
  if (!nums.some((n) => n.role)) {
    // Belgisiz: eski tartib — nomi → soni → tan → sotish.
    let q = -1;
    for (let i = nums.length - 2; i >= 0; i -= 1) { if (nums[i].unit) { q = i; break; } }
    if (q === -1) q = nums.length >= 3 ? nums.length - 3 : 0;
    nameExtra = nums.slice(0, q).map((n) => n.orig);
    [slot.qty, slot.cost, slot.sale] = [nums[q] || null, nums[q + 1] || null, nums[q + 2] || null];
    if (nums.length > q + 3) errors.push(`ortiqcha raqam: ${nums.slice(q + 3).map((n) => n.orig).join(', ')}`);
  } else {
    // Belgilar bor ("kelish narxi", "sotish narxi"): qolgan sonlar bo'sh joylarga tartib bilan.
    const rest = [...free];
    if (!slot.qty) { const u = rest.findIndex((n) => n.unit); if (u >= 0) slot.qty = rest.splice(u, 1)[0]; }
    for (const k of ['qty', 'cost', 'sale']) if (!slot[k] && rest.length) slot[k] = rest.shift();
    if (rest.length) errors.push(`ortiqcha raqam: ${rest.map((n) => n.orig).join(', ')}`);
  }
  const name = [...nameWords, ...nameExtra].join(' ').replace(/\s+/g, ' ').trim();
  if (!name) errors.push("nomi yo'q");
  if (!slot.qty) errors.push('soni aytilmadi');
  if (!slot.cost) errors.push('tan narxi aytilmadi');
  const row = {
    nomi: name.charAt(0).toUpperCase() + name.slice(1),
    soni: slot.qty ? slot.qty.value : 0,
    tan_narx: slot.cost ? slot.cost.value : 0,
    birlik: slot.qty?.unit || 'dona',
  };
  if (slot.sale) row.sotish_narxi = slot.sale.value;
  if (turi) row.turi = turi;
  if (cars.length) row.mashina = [...new Set(cars)].join(', ');
  if (kafolat !== null) row.kafolat_kun = kafolat;
  if (minQty !== null) row.kam_qolganda = minQty;
  if (slot.qty?.guess) row._warns = [`soni ${slot.qty.value} deb olindi (nomi bilan qo'shilib yozilgan) — tekshiring`];
  return { row, errors };
}

const isWord = (t, re) => t && t.k === 'word' && re.test(t.w);

// Birinchi mahsulot nomidan oldingi sarlavha: "Aziz akadan yuk naqdga olingan ...".
function takeHead(toks) {
  const head = {};
  // Birinchi songacha bo'lgan so'zlar
  let end = toks.findIndex((t) => t.k !== 'word' && t.k !== 'sep');
  if (end < 0) end = toks.length;
  const sepAt = toks.findIndex((t) => t.k === 'sep');
  let last = -1;
  for (let i = 0; i < end; i += 1) {
    const t = toks[i];
    if (t.k === 'sep') break;
    if (t.k !== 'word') continue;
    const w = t.w;
    if (PAY_WORDS[w]) { head.tolov = PAY_WORDS[w]; last = i; continue; }
    if ((w === "do'konda" || w === 'dokonda' || w === 'oldindan') ) { head.tolov = 'boshlangich'; last = i; continue; }
    if (HEAD_FILLER.has(w) && (last >= 0 || head.taminotchi)) { last = i; continue; }
    const m = w.match(/^(.+?)(akadan|opadan|dan)$/);
    if (m && w.length > 4 && !head.taminotchi && !/^(qayer|nima|shu|bu|u|kim)$/.test(m[1])) {
      const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
      let nm;
      if (m[2] === 'akadan' || m[2] === 'opadan') nm = `${cap(m[1])} ${m[2].slice(0, 3)}`;
      else if (/^(aka|opa)$/.test(m[1]) && i > 0 && toks[i - 1].k === 'word') nm = `${cap(toks[i - 1].w)} ${m[1]}`;
      else nm = cap(m[1]);
      head.taminotchi = nm;
      last = i;
    }
  }
  // "bor" (do'konda bor yuk)
  if (head.tolov === 'boshlangich') {
    for (let i = last + 1; i < end && toks[i].k === 'word' && /^(bor|yuk|yukni|qoldiq|edi)$/.test(toks[i].w); i += 1) last = i;
  }
  if (last < 0) return { head, rest: toks };
  // Sarlavhadan keyin alohida qator (sep) bo'lsa — butun birinchi qator sarlavha.
  let cut = last + 1;
  if (sepAt >= 0 && sepAt < end) cut = sepAt + 1;
  return { head, rest: toks.slice(cut) };
}

export function parseGapKirimFull(text) {
  const { head, rest: toks } = takeHead(lex(text));
  const parts = [];
  let cur = [];
  let numCount = 0;
  let role = null; // keyingi son uchun belgi
  let pendingNums = [];
  const flushPending = () => {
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
    role = null;
  };
  let i = 0;
  while (i < toks.length) {
    const t = toks[i];
    if (t.k === 'sep') { endPart(); i += 1; continue; }
    if (t.k === 'lab') {
      // Belgi kelganda, oldingi mahsulot to'la bo'lsa va bu belgi band bo'lsa — yangi mahsulot emas, shunchaki belgi.
      role = t.v;
      i += 1;
      while (isWord(toks[i], NARX_RE)) i += 1;
      continue;
    }
    if (t.k === 'word' && /^kafolat(siz)?$/.test(t.w) && t.w === 'kafolatsiz') { cur.push({ k: 'kafolat', days: 0, orig: t.orig }); i += 1; continue; }
    if (t.k === 'word' && /^kafolat/.test(t.w)) {
      const n = readNumber(toks, i + 1);
      if (n) {
        let days = n.value;
        let j = n.next;
        const unitW = toks[j]?.k === 'word' ? toks[j].w : '';
        if (/^oy/.test(unitW)) { days *= 30; j += 1; } else if (/^yil/.test(unitW)) { days *= 365; j += 1; } else if (/^kun/.test(unitW)) j += 1;
        cur.push({ k: 'kafolat', days: Math.round(days), orig: `kafolat ${n.orig} ${unitW}`.trim() });
        i = j;
        continue;
      }
      if (toks[i + 1]?.k === 'word' && /^(yo'q|yoq|siz)$/.test(toks[i + 1].w)) { cur.push({ k: 'kafolat', days: 0, orig: 'kafolatsiz' }); i += 2; continue; }
      // "kafolati bor" — muddati aytilmagan: odatdagi kafolat qoladi.
      i += 1;
      while (toks[i]?.k === 'word' && TAIL_WORDS.has(toks[i].w)) i += 1;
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
      // "bir kun (kafolat)", "3 oylik kafolat" — kafolat
      if (isWord(toks[j], /^(kun|kunlik|oy|oylik|yil|yillik)$/) && (isWord(toks[j + 1], /^kafolat/) || isWord(toks[j + 2], /^kafolat/))) {
        const u = toks[j].w;
        const days = Math.round(n.value * (/^oy/.test(u) ? 30 : /^yil/.test(u) ? 365 : 1));
        cur.push({ k: 'kafolat', days, orig: `${n.orig} ${toks[j].orig} kafolat` });
        j += isWord(toks[j + 1], /^kafolat/) ? 2 : 3;
        while (toks[j] && toks[j].k === 'word' && FILLER.has(toks[j].w)) j += 1;
        i = j;
        continue;
      }
      // "ikki dona qolganda ogohlantir" — kam qolganda ogohlantirish chegarasi
      if (isWord(toks[j], /^(qolganda|qolsa|qolganida|qolganida|qoganda)$/)) {
        cur.push({ k: 'min', value: n.value, orig: `${n.orig} qolganda` });
        j += 1;
        while (toks[j] && toks[j].k === 'word' && (FILLER.has(toks[j].w) || /^(ogohlantir|xabar|eslat|bildir|ber|qilsin|signal)/.test(toks[j].w))) j += 1;
        i = j;
        continue;
      }
      const rec = { k: 'number', value: n.value, unit, role, guess: !!t.guess, orig: [n.orig, unit && toks[n.next]?.orig].filter(Boolean).join(' ') };
      role = null;
      cur.push(rec);
      numCount += 1;
      if (numCount < 2 && !rec.role) pendingNums.push(rec); else pendingNums = [];
      i = j;
      continue;
    }
    if (t.k === 'unit') { i += 1; continue; }
    if (t.k === 'word') {
      if (NARX_RE.test(t.w)) { i += 1; continue; }
      if ((FILLER.has(t.w) || TAIL_WORDS.has(t.w)) && numCount > 0) { i += 1; continue; }
      if (t.w in TYPE_WORDS && TYPE_WORDS[t.w] && numCount >= 1) { cur.push(t); i += 1; continue; }
      if (numCount >= 2) endPart();
      else if (numCount === 1 && pendingNums.length) flushPending();
      cur.push(t);
      i += 1;
      continue;
    }
    i += 1;
  }
  endPart();
  const rows = parts.map((p, idx) => {
    const { row, errors } = buildRow(p);
    const src = p.map((x) => x.orig || '').filter(Boolean).join(' ');
    return { ...row, _n: idx + 1, _src: src, _errors: errors };
  });
  return { head, rows };
}

export function parseGapKirim(text) {
  return parseGapKirimFull(text).rows;
}
