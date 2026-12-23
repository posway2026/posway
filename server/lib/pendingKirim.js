// ---------------------------------------------------------------------
// (2026-12-14) KUTILAYOTGAN KIRIM.
//
// Do'kon egasi telefonda Claude yoki ChatGPT'ga ovoz bilan kirimni aytadi
// ("Aziz akadan 10 ta damas chexol, tan narxi 100 ming, sotish 150 ming,
// nasiya..."). Ikki tekshiruv bor:
//   1) AI ro'yxatni ko'rsatadi (kirim_tekshirish) — foydalanuvchi
//      tasdiqlasa, ro'yxat Posway'ga KUTILAYOTGAN KIRIM bo'lib tushadi
//      (kirim_yuborish). Bu hali kirim EMAS: qoldiq, kassa, qarz o'zgarmaydi.
//   2) Posway'da «📥 Kutilayotgan kirimlar» bo'limida ochiladi — oddiy
//      kirim formasi to'lgan holda; xato tuzatiladi va «Saqlash» bosiladi.
//      Faqat shunda haqiqiy kirim bo'ladi (odatdagi kirim qoidalari bilan:
//      naqd/karta — kassadan, nasiya — ta'minotchiga qarz).
// ---------------------------------------------------------------------
import { nextId } from '../db/store.js';
import { searchProducts, normalizeText, skeleton } from './productSearch.js';
import { existingSupplierNames, resolveSupplierName, getSupplierProfiles, cleanSupplierName } from './suppliers.js';
import { cleanWarranty, roundQty } from './locations.js';
import { liveProduct } from './productMerge.js';
import { getPartTypes } from '../routes/settings.js';
import { getMarkup, markupPrice } from './markup.js';
import { findDup } from './dupMatch.js';
import { cleanOemCodes } from './oem.js';

const VALID_UNITS = ['dona', 'kg', 'gramm', 'metr', 'litr'];
export const REMIND_AFTER_MS = 24 * 3600 * 1000;
// (2026-12-20) Bitta kutilayotgan kirimdagi eng ko'p mahsulot (oldin 60).
// Excel / «Gapirib kirim» dan kelgan katta ro'yxat shu bo'yicha bo'linadi.
export const MAX_KIRIM_ITEMS = 100;

const num = (v) => {
  if (v === null || v === undefined || v === '') return NaN;
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

export function money(n) {
  const v = Math.round(Number(n || 0));
  return (v < 0 ? '-' : '') + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + " so'm";
}

export function pendingList(data) {
  if (!Array.isArray(data.pending_kirims)) data.pending_kirims = [];
  return data.pending_kirims;
}

function productCost(p) {
  return Number(p.costPrice ?? p.purchase_price ?? 0) || 0;
}

function productInfo(p) {
  return {
    id: p.id,
    name: p.name,
    brand: p.brand || '',
    part_type: p.part_type || '',
    qty: roundQty(Number(p.quantity) || 0),
    unit: p.unit || 'dona',
    cost: productCost(p),
    sale: Number(p.sale_price) || 0,
    warranty: p.warranty_days ?? 1,
  };
}

// ---------- Mahsulotni topish ----------
// Xavfsizlik qoidasi: nom AYNAN mos kelsa (katta-kichik harf, kirill/lotin,
// "ballon/balon" farqi hisobga olinmaydi) va bunday mahsulot BITTA bo'lsa —
// o'sha. Faqat o'xshash nomlar bo'lsa — hech qachon o'zimiz tanlamaymiz,
// "aniqlash kerak" deb nomzodlarni qaytaramiz.
function candidatesFor(data, name) {
  const { results } = searchProducts(data, name, 6);
  if (results.length > 0) return results.map((r) => r.p);
  // Gapda ortiqcha so'z bo'lsa ("6 talik") to'liq qidiruv hech narsa
  // topmaydi — so'zma-so'z qidirib, ko'p so'zi mos kelganlarni olamiz.
  const words = normalizeText(name).split(' ').filter((w) => w.length >= 3);
  if (words.length < 2) return [];
  const hits = new Map();
  for (const w of words) {
    for (const r of searchProducts(data, w, 60).results) {
      const h = hits.get(r.p.id) || { p: r.p, n: 0 };
      h.n += 1;
      hits.set(r.p.id, h);
    }
  }
  const need = Math.max(2, Math.ceil(words.length / 2));
  return [...hits.values()].filter((h) => h.n >= need).sort((a, b) => b.n - a.n).slice(0, 6).map((h) => h.p);
}

function matchProduct(data, item) {
  const live = (data.products || []).filter((p) => !p.is_deleted && !p.is_combo && p.merged_into == null);
  if (item.product_id !== undefined && item.product_id !== null && item.product_id !== '') {
    const p = liveProduct(data, item.product_id);
    if (p && !p.is_deleted) return { status: 'bor', product: p };
    return { status: 'aniqlash', candidates: [], note: `#${item.product_id} raqamli mahsulot topilmadi` };
  }
  const name = String(item.name || '').trim();
  // (2026-12-23) Hamma kirim uchun bitta tekshiruv (dupMatch.js): nom, tur,
  // brend, kod. Turi boshqa mol eskisiga so'ramasdan qo'shilmaydi.
  const d = findDup(live, { name, brand: item.brand, part_type: item.part_type, oem: item.oem });
  // Odam bor molni ko'rib «baribir alohida» degan.
  if (item.separate) return { status: 'yangi', rename: d && (d.kind === 'same' || d.variant) ? (d.product || d.candidates[0]) : null };
  if (d && d.kind === 'same') {
    if (item.holat !== 'yangi') return { status: 'bor', product: d.product };
    return { status: 'aniqlash', candidates: [d.product], note: "«yangi» deyilgan, lekin xuddi shu mahsulot Posway'da bor — shungami yoki alohida ochilsinmi (alohida: true)?" };
  }
  if (d) return { status: 'aniqlash', candidates: d.candidates, note: `${d.note} Alohida bo'lsa — alohida: true.` };
  if (item.holat === 'yangi') return { status: 'yangi' };
  const cands = candidatesFor(data, name);
  if (cands.length === 0) {
    if (item.holat === 'bor') {
      return { status: 'aniqlash', candidates: [], note: "«do'konda bor edi» deyilgan, lekin Posway'da bunday nomli mahsulot topilmadi — boshqacha nom bilan qidiraymi yoki yangi mahsulot ochilsinmi?" };
    }
    return { status: 'yangi' };
  }
  return { status: 'aniqlash', candidates: cands.slice(0, 6), note: "Posway'da o'xshash mahsulotlar bor — shulardan birimi yoki yangi mahsulotmi (holat: yangi)?" };
}

// Alohida ochiladigan mol nomiga farqi qo'shiladi: «Kolodka · OEM XITOY».
function separateName(data, base, item, other) {
  const label = item.part_type && item.part_type !== other.part_type
    ? (item.part_type.startsWith('new:') ? item.part_type.slice(4) : getPartTypes(data).find((t) => t.key === item.part_type)?.label) : '';
  const taken = (n) => (data.products || []).some((p) => !p.is_deleted && normalizeText(p.name) === normalizeText(n));
  for (const x of [label, item.brand && normalizeText(item.brand) !== normalizeText(other.brand) ? item.brand : '']) if (x && !taken(`${base} · ${x}`)) return `${base} · ${x}`;
  let n = 2;
  while (taken(`${base} [${n}]`)) n += 1;
  return `${base} [${n}]`;
}

// ---------- Ta'minotchi ----------
function matchSupplier(data, said, phone, isNew) {
  const clean = cleanSupplierName(said);
  const names = existingSupplierNames(data).map(cleanSupplierName);
  const profiles = getSupplierProfiles(data);
  if (!clean && !phone) return { status: 'yoq', name: '' };
  const resolved = resolveSupplierName(data, clean, phone);
  if (resolved && names.includes(resolved)) {
    return { status: 'bor', name: resolved, phone: profiles[resolved]?.phone || '' };
  }
  const sk = skeleton(clean);
  const first = sk.split(' ')[0];
  const similar = sk
    ? names.filter((x) => {
      const s = skeleton(x);
      if (!s) return false;
      return s.includes(sk) || sk.includes(s) || (first.length >= 3 && s.split(' ')[0] === first);
    })
    : [];
  if (isNew || similar.length === 0) return { status: 'yangi', name: clean, phone: String(phone || '').trim() };
  return {
    status: 'aniqlash',
    name: clean,
    phone: String(phone || '').trim(),
    candidates: similar.slice(0, 6).map((x) => ({ name: x, phone: profiles[x]?.phone || '' })),
  };
}

function partTypeKey(data, raw) {
  const types = getPartTypes(data);
  const t = normalizeText(raw).replace(/\s/g, '');
  if (!t) return '';
  const byKey = types.find((x) => normalizeText(x.key).replace(/\s/g, '') === t || normalizeText(x.label).replace(/\s/g, '') === t);
  if (byKey) return byKey.key;
  const syn = { original: ['gm', 'orig', 'original', 'asl'], oem: ['oem', 'xitoy', 'kitay', 'oemxitoy'], ishlatilgan: ['bu', 'ishlatilgan', 'razbor', 'eski'] };
  for (const [key, list] of Object.entries(syn)) {
    if (list.some((s) => t === s || (s.length > 2 && t.includes(s))) && types.some((x) => x.key === key)) return key;
  }
  // Ro'yxatda yo'q tur: kirim saqlanganda o'zi qo'shiladi.
  return `new:${String(raw).trim().slice(0, 30)}`;
}

// ---------- Kiritilgan ro'yxatni tartibga solish ----------
// Kirish (Claude/ChatGPT yoki Tez kirim AI'si):
// { taminotchi, taminotchi_telefon, yangi_taminotchi, sana, izoh,
//   tolov: naqd|karta|nasiya|aralash, naqd_summa, karta_summa, nasiya_summa,
//   mahsulotlar: [{ nomi, mahsulot_id, holat: bor|yangi, soni, tan_narx,
//                  sotish_narxi, kafolat_kun, brend, turi, mashina, birlik }] }
export function buildKirimDraft(data, input, { needSupplier = true } = {}) {
  const problems = [];
  const src = input && typeof input === 'object' ? input : {};
  // (2026-12-14) «boshlangich» — do'konda oldindan bor yuk (qoldiqni kiritish):
  // ta'minotchi ham, to'lov ham yo'q; kassa va qarzga tegmaydi.
  const mode = ['naqd', 'karta', 'nasiya', 'aralash', 'boshlangich'].includes(String(src.tolov || '').toLowerCase()) ? String(src.tolov).toLowerCase() : '';
  const opening = mode === 'boshlangich';
  const supplier = opening
    ? { status: 'boshlangich', name: '' }
    : needSupplier
      ? matchSupplier(data, src.taminotchi, src.taminotchi_telefon, !!src.yangi_taminotchi)
      : { status: 'bor', name: cleanSupplierName(src.taminotchi) };
  if (needSupplier && supplier.status === 'yoq') problems.push("Ta'minotchi (kimdan kelgani) aytilmadi");

  const rawItems = Array.isArray(src.mahsulotlar) ? src.mahsulotlar : [];
  if (rawItems.length === 0) problems.push('Mahsulotlar aytilmadi');
  if (rawItems.length > MAX_KIRIM_ITEMS) problems.push(`Bir kirimda ko'pi bilan ${MAX_KIRIM_ITEMS} ta mahsulot — qolganini keyingi kirimda yuboring`);

  const items = rawItems.slice(0, MAX_KIRIM_ITEMS).map((raw, i) => {
    const r = raw && typeof raw === 'object' ? raw : {};
    const said = String(r.nomi ?? r.name ?? '').trim();
    const holat = ['bor', 'yangi'].includes(String(r.holat || '').toLowerCase()) ? String(r.holat).toLowerCase() : '';
    const saidType = partTypeKey(data, r.turi);
    const oem = cleanOemCodes(r.oem_kodi);
    const ask = { name: said, brand: String(r.brend || '').trim(), part_type: saidType, oem, product_id: r.mahsulot_id, holat, separate: r.alohida === true };
    const m = matchProduct(data, ask);
    const qty = num(r.soni);
    const cost = num(r.tan_narx);
    const sale = num(r.sotish_narxi);
    const warranty = r.kafolat_kun === undefined || r.kafolat_kun === null || r.kafolat_kun === '' ? null : cleanWarranty(r.kafolat_kun, 1);
    const unit = VALID_UNITS.includes(String(r.birlik || '').toLowerCase()) ? String(r.birlik).toLowerCase() : 'dona';
    const label = `${i + 1}) ${said || 'nomsiz'}`;
    const it = {
      n: i + 1,
      said_name: m.rename ? separateName(data, m.rename.name, ask, m.rename) : said,
      separate: ask.separate,
      oem_codes: oem,
      status: m.status,
      note: m.note || '',
      product_id: m.product ? m.product.id : null,
      product: m.product ? productInfo(m.product) : null,
      candidates: (m.candidates || []).map(productInfo),
      quantity: Number.isFinite(qty) ? qty : 0,
      unit_cost: Number.isFinite(cost) ? cost : 0,
      sale_price: Number.isFinite(sale) && sale > 0 ? sale : null,
      warranty_days: warranty,
      brand: String(r.brend || '').trim(),
      part_type: saidType || getPartTypes(data)[0]?.key || 'original',
      car_models: String(r.mashina || '').trim(),
      unit: m.product ? (m.product.unit || 'dona') : unit,
      // (2026-12-21) "ikki dona qolganda ogohlantir" — kam qolgan chegarasi (yangi mahsulotda).
      min_quantity: Number.isFinite(num(r.kam_qolganda)) && num(r.kam_qolganda) >= 0 ? num(r.kam_qolganda) : null,
    };
    // (2026-12-15) Yangi mahsulotning sotish narxi aytilmagan, lekin foiz
    // jadvali yoqilgan bo'lsa — jadvaldan hisoblanadi.
    if (it.status === 'yangi' && !(it.sale_price > 0)) {
      const auto = markupPrice(getMarkup(data), it.unit_cost);
      if (auto) { it.sale_price = auto.price; it.sale_price_auto = auto.percent; }
    }
    // (2026-12-20) it.errors — albatta to'g'rilash kerak (nomi/soni/narxi yo'q);
    // it.warnings — tekshirib qo'yish kerak (narx g'alati). Ikkalasi ham
    // `problems` ga qo'shiladi (Claude uchun eski qoida o'zgarmadi).
    it.errors = [];
    it.warnings = [];
    if (!said && !m.product) it.errors.push("mahsulot nomi yo'q");
    if (!(it.quantity > 0)) it.errors.push('soni aytilmadi');
    if (!(it.unit_cost > 0)) it.errors.push('tan narxi aytilmadi');
    if (it.status === 'yangi' && !(it.sale_price > 0)) it.errors.push('yangi mahsulot — sotish narxi aytilmadi');
    if (it.sale_price > 0 && it.unit_cost > 0 && it.sale_price < it.unit_cost) it.warnings.push(`sotish narxi (${money(it.sale_price)}) tan narxdan (${money(it.unit_cost)}) past — to'g'rimi?`);
    if (it.product && it.unit_cost > 0 && it.product.cost > 0) {
      const ratio = it.unit_cost / it.product.cost;
      if (ratio >= 2 || ratio <= 0.5) it.warnings.push(`tan narx eskisidan (${money(it.product.cost)}) juda farq qiladi — ${money(it.unit_cost)} to'g'rimi?`);
    }
    for (const x of [...it.errors, ...it.warnings]) problems.push(`${label}: ${x}`);
    return it;
  });

  const total = items.reduce((s, it) => s + (it.quantity || 0) * (it.unit_cost || 0), 0);

  // To'lov — oddiy kirimdagidek: naqd/karta kassadan ayriladi, nasiya ta'minotchiga qarz.
  const payment = { mode, naqd: 0, karta: 0, nasiya: 0 };
  if (!mode) problems.push("To'lov turi aytilmadi (naqd, karta, nasiya, aralash yoki «do'konda oldindan bor mahsulot»)");
  else if (opening) {
    // to'lov yo'q
  } else if (mode === 'aralash') {
    const parts = { naqd: num(src.naqd_summa), karta: num(src.karta_summa), nasiya: num(src.nasiya_summa) };
    const missing = Object.keys(parts).filter((k) => !Number.isFinite(parts[k]));
    if (missing.length === 1) {
      const known = Object.keys(parts).filter((k) => k !== missing[0]).reduce((s, k) => s + parts[k], 0);
      parts[missing[0]] = Math.max(0, total - known);
    }
    for (const k of Object.keys(parts)) payment[k] = Number.isFinite(parts[k]) ? Math.max(0, parts[k]) : 0;
    const sum = payment.naqd + payment.karta + payment.nasiya;
    if (Math.abs(sum - total) > 1) problems.push(`Aralash to'lov summalari (${money(sum)}) jami summaga (${money(total)}) teng emas`);
  } else {
    payment[mode] = total;
  }

  let date = '';
  if (typeof src.sana === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.sana)) date = src.sana;

  const unresolved = items.filter((it) => it.status === 'aniqlash').length + (supplier.status === 'aniqlash' ? 1 : 0);
  return {
    supplier,
    date,
    note: String(src.izoh || '').trim().slice(0, 300),
    payment,
    items,
    total,
    problems,
    unresolved,
    ready: problems.length === 0 && unresolved === 0,
  };
}

const PAY_TEXT = {
  naqd: "💵 Naqd — kassadan ayriladi",
  karta: "💳 Karta — kassadan (karta) ayriladi",
  nasiya: "📒 Nasiya — ta'minotchiga qarz bo'lib yoziladi",
  aralash: '🔀 Aralash',
  boshlangich: "📦 Do'konda oldindan bor mahsulot — to'lovsiz: kassaga ham, qarzga ham tegmaydi, faqat qoldiq qo'shiladi",
};

function qtyText(q, unit) {
  return `${roundQty(Number(q) || 0)} ${unit || 'dona'}`;
}

// Claude/ChatGPT foydalanuvchiga ko'rsatadigan ro'yxat (Markdown jadval).
export function draftText(draft, { sent = false, id = null } = {}) {
  const L = [];
  L.push(sent ? `✅ Kutilayotgan kirim #${id} Posway'ga yuborildi.` : "📋 KIRIM RO'YXATI — hali hech narsa yuborilmadi.");
  const s = draft.supplier;
  if (s.status === 'boshlangich') L.push("Turi: 📦 DO'KONDA OLDINDAN BOR YUK (qoldiqni kiritish) — ta'minotchi yo'q");
  else if (s.status === 'bor') L.push(`Ta'minotchi: ${s.name} ✅ (Posway'da bor${s.phone ? `, tel ${s.phone}` : ''})`);
  else if (s.status === 'yangi') L.push(`Ta'minotchi: ${s.name} 🆕 (yangi ta'minotchi${s.phone ? `, tel ${s.phone}` : " — telefoni Posway'da tekshirilganda so'raladi"})`);
  else if (s.status === 'aniqlash') L.push(`Ta'minotchi: «${s.name}» ❓ — o'xshashlari bor: ${s.candidates.map((c) => `${c.name}${c.phone ? ` (${c.phone})` : ''}`).join('; ')}. Qaysi biri yoki yangi ta'minotchimi?`);
  L.push(`Sana: ${draft.date || 'bugun'}`);
  L.push('');
  L.push('| # | Mahsulot | Posway\'da | Soni | Tan narx | Jami | Sotish narxi | Kafolat |');
  L.push('|---|---|---|---|---|---|---|---|');
  for (const it of draft.items) {
    let where;
    let sale;
    if (it.status === 'bor') {
      where = `✅ bor (#${it.product.id}${it.product.name !== it.said_name ? ` «${it.product.name}»` : ''}, qoldiq ${qtyText(it.product.qty, it.product.unit)}, eski tan narx ${money(it.product.cost)})`;
      sale = it.sale_price ? (it.sale_price !== it.product.sale ? `${money(it.sale_price)} (hozir ${money(it.product.sale)} → o'zgaradi)` : money(it.sale_price)) : `${money(it.product.sale)} (o'zgarmaydi)`;
    } else if (it.status === 'yangi') {
      where = '🆕 yangi mahsulot ochiladi';
      sale = it.sale_price ? `${money(it.sale_price)}${it.sale_price_auto != null ? ` (jadval bo'yicha +${it.sale_price_auto}%)` : ''}` : '❗ aytilmadi';
    } else {
      where = `❓ aniqlash kerak${it.note ? ` — ${it.note}` : ''}`;
      sale = it.sale_price ? money(it.sale_price) : '—';
    }
    const warranty = it.warranty_days === null ? (it.product ? `${it.product.warranty} kun (eskisi)` : '1 kun') : (it.warranty_days === 0 ? "yo'q" : `${it.warranty_days} kun`);
    L.push(`| ${it.n} | ${it.said_name || it.product?.name || ''} | ${where} | ${qtyText(it.quantity, it.unit)} | ${money(it.unit_cost)} | ${money(it.quantity * it.unit_cost)} | ${sale} | ${warranty} |`);
  }
  L.push('');
  L.push(`JAMI: ${money(draft.total)}`);
  const p = draft.payment;
  if (p.mode === 'aralash') {
    L.push(`To'lov: 🔀 Aralash — naqd ${money(p.naqd)}, karta ${money(p.karta)}, nasiya ${money(p.nasiya)} (naqd/karta kassadan ayriladi, nasiya ta'minotchiga qarz)`);
  } else if (p.mode) {
    L.push(`To'lov: ${PAY_TEXT[p.mode]}`);
  }
  if (draft.note) L.push(`Izoh: ${draft.note}`);

  const cands = draft.items.filter((it) => it.status === 'aniqlash' && it.candidates.length > 0);
  if (cands.length > 0) {
    L.push('');
    L.push("O'xshash mahsulotlar (mahsulot_id bilan aniqlang):");
    for (const it of cands) {
      L.push(`${it.n}) «${it.said_name}»:`);
      for (const c of it.candidates) L.push(`   • mahsulot_id ${c.id}: ${c.name}${c.brand ? ` (${c.brand})` : ''} — qoldiq ${qtyText(c.qty, c.unit)}, tan narx ${money(c.cost)}, sotish ${money(c.sale)}`);
    }
  }
  if (draft.problems.length > 0) {
    L.push('');
    L.push('⚠️ Aniqlash kerak:');
    for (const x of draft.problems) L.push(`- ${x}`);
  }
  if (!sent) {
    L.push('');
    if (draft.ready) {
      L.push("HOLAT: TAYYOR. Shu ro'yxatni foydalanuvchiga to'liq ko'rsating va «tasdiqlaysizmi?» deb so'rang. Foydalanuvchi aniq «ha / tasdiqlayman / yubor» desagina kirim_yuborish ni AYNAN SHU ma'lumotlar bilan chaqiring.");
    } else {
      L.push("HOLAT: HALI TAYYOR EMAS. Yuqoridagi savollarni foydalanuvchidan so'rang (o'zingizdan to'qimang), javobini qo'shib kirim_tekshirish ni qayta chaqiring.");
    }
  } else {
    L.push('');
    L.push("Bu hali kirim EMAS: qoldiq, kassa va qarz o'zgarmadi. Posway → «📥 Kutilayotgan kirimlar» bo'limida tekshirilib «Saqlash» bosilganda kirim bo'ladi. Egasining Telegram botiga ham xabar ketdi.");
  }
  return L.join('\n');
}

// (2026-12-20) QISQA JAVOB — Claude/ChatGPT limitini tejash uchun.
// To'liq jadval qaytarilmaydi: faqat xulosa va muammoli qatorlar.
// To'liq ro'yxat baribir Posway'dagi «Kutilayotgan kirimlar»da tekshiriladi.
export function draftShortText(draft, { sent = false, id = null } = {}) {
  const L = [];
  const units = draft.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
  const nNew = draft.items.filter((it) => it.status === 'yangi').length;
  const nOld = draft.items.filter((it) => it.status === 'bor').length;
  const nAuto = draft.items.filter((it) => it.sale_price_auto != null).length;
  const s = draft.supplier;
  const who = s.status === 'boshlangich' ? "📦 do'konda oldindan bor mahsulot"
    : s.status === 'bor' ? `ta'minotchi ${s.name} (bor)`
      : s.status === 'yangi' ? `ta'minotchi ${s.name} (YANGI)`
        : s.status === 'aniqlash' ? `ta'minotchi «${s.name}» ❓ o'xshashlari: ${s.candidates.map((c) => c.name).join('; ')}`
          : "ta'minotchi aytilmadi";
  const p = draft.payment;
  const pay = p.mode === 'aralash' ? `aralash (naqd ${money(p.naqd)}, karta ${money(p.karta)}, nasiya ${money(p.nasiya)})` : (p.mode || "to'lov aytilmadi");
  L.push(`${sent ? `✅ Kutilayotgan kirim #${id} yuborildi` : (draft.ready ? '✅ TAYYOR (hali yuborilmadi)' : '⚠️ HALI TAYYOR EMAS')}: ${draft.items.length} xil, ${roundQty(units)} birlik, jami ${money(draft.total)}; ${who}; ${pay}${draft.date ? `; sana ${draft.date}` : ''}.`);
  L.push(`Yangi mahsulot: ${nNew}, bor mahsulotga qo'shiladi: ${nOld}${nAuto ? `; sotish narxi foiz jadvalidan: ${nAuto} ta` : ''}.`);
  // Boriga qo'shilayotgani ko'rinib tursin: «Kolodka 7+10=17».
  const adds = draft.items.filter((it) => it.status === 'bor');
  if (adds.length) L.push(`Boriga: ${adds.slice(0, 10).map((it) => `${it.product.name} ${it.product.qty}+${roundQty(it.quantity)}=${roundQty(it.product.qty + it.quantity)}`).join('; ')}${adds.length > 10 ? ` … yana ${adds.length - 10} ta` : ''}.`);
  const bad = draft.items.filter((it) => it.status === 'aniqlash' || it.errors.length || it.warnings.length);
  if (bad.length) {
    L.push('Aniqlash kerak:');
    for (const it of bad) {
      const parts = [...it.errors, ...it.warnings];
      if (it.status === 'aniqlash') parts.unshift(`${it.note || "o'xshash mahsulot bor"}: ${it.candidates.map((c) => `id ${c.id} ${c.name}${c.brand ? ` ${c.brand}` : ''} (qoldiq ${roundQty(c.qty)}, tan ${money(c.cost)})`).join('; ') || 'nomzod yo\'q'}`);
      L.push(`${it.n}) ${it.said_name || 'nomsiz'} — ${parts.join('; ')}`);
    }
  }
  const general = draft.problems.filter((x) => !/^\d+\) /.test(x));
  for (const x of general) L.push(`- ${x}`);
  if (sent) L.push("Bu hali kirim emas. Posway → «📥 Kutilayotgan kirimlar»da tekshirib «Saqlash» bosilganda kirim bo'ladi.");
  else if (draft.ready) L.push('Foydalanuvchi yuborishni so\'ragan bo\'lsa — kirim_yuborish ni aynan shu ma\'lumotlar bilan chaqiring. Jadvalni qayta yozib bermang, qisqa javob bering.');
  else L.push("Faqat yuqoridagi savollarni qisqa so'rang (o'zingizdan to'qimang), javobni qo'shib qayta chaqiring.");
  return L.join('\n');
}

// ---------- Saqlash ----------
export function createPendingKirim(data, draft, { source = '', by = '' } = {}) {
  const list = pendingList(data);
  const id = nextId(data, 'pending_kirims');
  const now = new Date().toISOString();
  const rec = {
    id,
    status: 'pending',
    source,
    created_by: by,
    created_at: now,
    supplier_name: draft.supplier.name,
    supplier_status: draft.supplier.status,
    supplier_phone: draft.supplier.phone || '',
    date: draft.date || '',
    note: draft.note || '',
    payment: draft.payment,
    total: draft.total,
    items: draft.items.map((it) => ({
      n: it.n,
      said_name: it.said_name,
      status: it.status,
      product_id: it.product_id,
      product_name: it.product?.name || '',
      quantity: it.quantity,
      unit_cost: it.unit_cost,
      sale_price: it.sale_price,
      sale_price_auto: it.sale_price_auto,
      warranty_days: it.warranty_days,
      brand: it.brand,
      part_type: it.part_type,
      oem_codes: it.oem_codes || [],
      separate: !!it.separate,
      car_models: it.car_models,
      unit: it.unit,
      min_quantity: it.min_quantity ?? null,
      // (2026-12-20) «aniqlash kerak» qatorda — kirim formasida o'xshashlardan tanlash uchun.
      ...(it.status === 'aniqlash' ? { note: it.note || '', candidates: (it.candidates || []).map((c) => ({ id: c.id, name: c.name, brand: c.brand || '', part_type: c.part_type, qty: c.qty })) } : {}),
    })),
    last_reminded_at: null,
  };
  list.push(rec);
  return rec;
}

export function findPending(data, id) {
  return pendingList(data).find((p) => Number(p.id) === Number(id)) || null;
}

export function pendingSummaryText(rec, { reminder = false } = {}) {
  const count = rec.items.length;
  const units = rec.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
  const p = rec.payment || {};
  const pay = p.mode === 'aralash'
    ? `Aralash (naqd ${money(p.naqd)}, karta ${money(p.karta)}, nasiya ${money(p.nasiya)})`
    : ({ naqd: '💵 Naqd', karta: '💳 Karta', nasiya: '📒 Nasiya', boshlangich: "📦 to'lovsiz (oldindan bor edi)" }[p.mode] || '—');
  const head = reminder
    ? `⏰ Eslatma: kutilayotgan kirim #${rec.id} hali tasdiqlanmagan (${hoursAgo(rec.created_at)})`
    : `📥 Yangi kutilayotgan kirim #${rec.id}`;
  const lines = [
    head,
    p.mode === 'boshlangich' ? "📦 Do'konda oldindan bor mahsulot (qoldiqni kiritish)" : `Ta'minotchi: ${rec.supplier_name}${rec.supplier_status === 'yangi' ? ' (yangi)' : ''}`,
    `${count} xil mahsulot, ${roundQty(units)} dona/birlik`,
    `Jami: ${money(rec.total)} · ${pay}`,
    `Yubordi: ${rec.source || 'AI'}${rec.created_by ? ` (${rec.created_by})` : ''}`,
    '',
    ...rec.items.slice(0, 8).map((it) => `• ${it.product_name || it.said_name} — ${roundQty(it.quantity)} × ${money(it.unit_cost)}`),
  ];
  if (rec.items.length > 8) lines.push(`… yana ${rec.items.length - 8} ta`);
  lines.push('', "Posway'da tekshirib «Saqlash» bosilgandagina kirim bo'ladi.");
  return lines.join('\n');
}

function hoursAgo(iso) {
  const h = Math.floor((Date.now() - Date.parse(iso)) / 3600000);
  if (h >= 48) return `${Math.floor(h / 24)} kundan beri`;
  if (h >= 24) return '1 kundan beri';
  return `${h} soatdan beri`;
}

// Posway bildirishnomalari: yangi kelgan + har 24 soatda eslatma.
export function pendingAlerts(data) {
  const now = Date.now();
  const events = [];
  const open = pendingList(data).filter((p) => p.status === 'pending');
  for (const p of open) {
    const created = Date.parse(p.created_at);
    events.push({ key: `new-${p.id}`, kind: 'new', id: p.id, at: p.created_at });
    const days = Math.floor((now - created) / REMIND_AFTER_MS);
    if (days >= 1) events.push({ key: `old-${p.id}-${days}`, kind: 'old', id: p.id, at: new Date(created + days * REMIND_AFTER_MS).toISOString() });
  }
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const byId = new Map(open.map((p) => [p.id, p]));
  return {
    server_time: new Date(now).toISOString(),
    count: open.length,
    events: events.slice(-20).map((e) => {
      const p = byId.get(e.id);
      return { ...e, supplier_name: p.payment?.mode === 'boshlangich' ? "📦 Do'konda bor mahsulot" : p.supplier_name, opening: p.payment?.mode === 'boshlangich', total: p.total, items: p.items.length, created_at: p.created_at };
    }),
  };
}
