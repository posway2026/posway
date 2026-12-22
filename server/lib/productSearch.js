// ---------------------------------------------------------------------
// (2026-12-10) BOTDA MAHSULOT QIDIRISH (faqat do'kon egasi uchun).
//
// Ega bozorda turib botga mahsulot nomini yozadi ("balon") — shu nomli va
// shunga YAQIN nomli hamma mahsulot chiqadi: qoldig'i (joylar bo'yicha),
// sotish narxi, tan narxi (batafsil: oxirgi kirimlar — qachon, kimdan,
// nechtadan, necha puldan).
//
// Noto'g'ri yozilgan nom ham topiladi: kirill/lotin ("балон" = "balon"),
// o'/g' belgilari, a↔o, u↔o', i↔y, x↔h, q↔k almashinuvi, ikkilangan
// harflar ("ballon"), 1–2 ta harf xatosi.
// ---------------------------------------------------------------------

import { oemMatch } from './oem.js';
import { activeLocations, getStock, locationName, roundQty } from './locations.js';

const CYR = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '',
  ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
};

// 1-qadam: kichik harf, kirill → lotin, belgilar olib tashlanadi.
export function normalizeText(s) {
  let t = String(s || '').toLowerCase();
  t = t.replace(/[а-яёўқғҳ]/g, (ch) => CYR[ch] ?? ch);
  t = t.replace(/[‘’ʻʼ`´']/g, '');
  t = t.replace(/[^a-z0-9]+/g, ' ').trim();
  return t;
}

// 2-qadam: "skelet" — talaffuzi yaqin harflar bitta qilinadi, ikkilangan
// harflar bittaga tushadi. "ballon", "bolon", "balon" → bir xil.
export function skeleton(s) {
  let t = normalizeText(s);
  t = t.replace(/sh/g, 's').replace(/ch/g, 'c').replace(/ts/g, 's');
  t = t.replace(/[ao]/g, 'a').replace(/[iy]/g, 'i').replace(/[xh]/g, 'h').replace(/[qk]/g, 'k').replace(/[wv]/g, 'v');
  t = t.replace(/([a-z0-9])\1+/g, '$1');
  return t;
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// Bitta so'zning matndagi eng yaxshi mosligi: 0 — aniq, 1 — skelet bo'yicha,
// 2 — 1-2 harf xato, null — mos emas.
function wordMatch(qWord, text) {
  const n = normalizeText(text);
  if (!n) return null;
  if (n.includes(qWord)) return 0;
  const qs = skeleton(qWord);
  const sk = skeleton(n);
  if (qs && sk.includes(qs)) return 1;
  const allowed = qs.length >= 7 ? 2 : qs.length >= 4 ? 1 : 0;
  if (allowed === 0) return null;
  for (const w of sk.split(' ')) {
    if (!w) continue;
    // So'zning boshi bilan ham solishtiramiz ("balonlar" ↔ "balon").
    const head = w.slice(0, qs.length);
    if (levenshtein(qs, w) <= allowed || levenshtein(qs, head) <= allowed) return 2;
  }
  return null;
}

// Mahsulot uchun ball: kichik — yaxshiroq. null — chiqmaydi.
function scoreProduct(p, words, rawQuery) {
  const barcodeHit = rawQuery && (String(p.barcode || '') === rawQuery || (p.alt_barcodes || []).some((b) => String(b) === rawQuery));
  if (barcodeHit) return -1;
  if (rawQuery && oemMatch(p.oem_codes, rawQuery)) return -0.5;
  const fields = [p.name, p.brand, p.car_models, p.part_type];
  let total = 0;
  for (const w of words) {
    let best = null;
    for (let i = 0; i < fields.length; i++) {
      const m = wordMatch(w, fields[i]);
      if (m === null) continue;
      const s = m + (i === 0 ? 0 : 0.5); // nomdagi moslik — ustun
      if (best === null || s < best) best = s;
    }
    if (best === null) return null;
    total += best;
  }
  return total;
}

export function searchProducts(data, query, limit = 15) {
  const raw = String(query || '').trim();
  const words = normalizeText(raw).split(' ').filter((w) => w.length >= 2);
  if (words.length === 0 && !/^\d{4,}$/.test(raw)) return { results: [], total: 0 };
  const scored = [];
  for (const p of data.products || []) {
    if (p.is_deleted) continue;
    const s = scoreProduct(p, words, raw);
    if (s === null) continue;
    scored.push({ p, s });
  }
  scored.sort((a, b) => a.s - b.s || (Number(b.p.quantity) || 0) - (Number(a.p.quantity) || 0) || String(a.p.name).localeCompare(String(b.p.name)));
  return { results: scored.slice(0, limit), total: scored.length };
}

function money(n) {
  const v = Math.round(Number(n || 0));
  return (v < 0 ? '-' : '') + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + " so'm";
}
function q(n) {
  return String(roundQty(Number(n) || 0));
}
function dateUz(iso) {
  const d = new Date(new Date(iso).getTime() + 5 * 3600 * 1000); // Toshkent
  return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
}

// Oxirgi kirimlar (harakatlar jurnalidan) — eng yangisi birinchi.
function lastKirims(data, productId, n = 3) {
  return (data.stock_movements || [])
    .filter((m) => Number(m.product_id) === Number(productId) && m.type === 'kirim' && Number(m.quantity_delta) > 0)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, n);
}

function productBlock(data, p) {
  const unit = p.unit || 'dona';
  const qtyAll = Number(p.quantity) || 0;
  const cost = Number(p.costPrice ?? p.purchase_price ?? 0) || 0;
  const sale = Number(p.sale_price) || 0;
  const lines = [];
  lines.push(`📦 ${p.name}${p.brand ? ` (${p.brand})` : ''}${p.part_type ? ` • ${p.part_type}` : ''}`);
  if (qtyAll <= 0) lines.push(`   ⛔ Qolmagan (0 ${unit})`);
  else {
    const locs = activeLocations(data);
    const per = locs.length > 1 ? ' — ' + locs.map((l) => `${l.name} ${q(getStock(p, l.id))}`).join(', ') : '';
    lines.push(`   ✅ Qoldiq: ${q(qtyAll)} ${unit}${per}`);
  }
  lines.push(`   💰 Sotish narxi: ${money(sale)}`);
  if (p.dual_mode && Number(p.whole_size) > 0) lines.push(`   💰 Butun ${p.whole_label || 'butun'} (${q(p.whole_size)} ${unit}): ${money(p.whole_price)}`);
  const usd = p.cost_currency === 'USD' && Number(p.cost_usd) > 0 ? ` ($${p.cost_usd})` : '';
  const margin = cost > 0 && sale > 0 ? ` • ustama ${sale >= cost ? '+' : ''}${Math.round(((sale - cost) / cost) * 100)}%` : '';
  lines.push(`   🏷 Tan narx: ${cost > 0 ? money(cost) : '—'}${usd}${margin}`);
  if (cost > 0 && qtyAll > 0) lines.push(`   📊 Qoldiq tan narxda: ${money(cost * qtyAll)}, sotuvda: ${money(sale * qtyAll)}`);
  const ks = lastKirims(data, p.id);
  if (ks.length > 0) {
    lines.push('   📥 Oxirgi kirimlar:');
    for (const k of ks) {
      lines.push(`      • ${dateUz(k.created_at)} — ${q(k.quantity_delta)} ${unit} × ${money(k.unit_cost)}${k.supplier_name ? ` — ${k.supplier_name}` : ''}`);
    }
  }
  if (p.kit_parent_id != null) {
    const kit = (data.products || []).find((x) => Number(x.id) === Number(p.kit_parent_id) && !x.is_deleted);
    if (kit) lines.push(`   🔧 «${kit.name}» komplekti qismi (komplektdan yana ${q(kit.quantity)} ta)`);
  }
  if (Array.isArray(p.kit_parts) && p.kit_parts.length > 0) lines.push(`   🔧 Komplekt — ${p.kit_parts.length} ta qismga bo'linadi`);
  if (p.oem_codes?.length) lines.push(`   🔩 ${p.oem_codes.join(', ')}`);
  if (p.barcode) lines.push(`   🔢 Kod: ${p.barcode}`);
  return lines.join('\n');
}

export function buildSearchText(data, query) {
  const { results, total } = searchProducts(data, query);
  if (results.length === 0) {
    return `🔍 «${query}» — hech narsa topilmadi.\n\nBoshqacha yozib ko'ring (masalan nomining bir qismi yoki mashina modeli).`;
  }
  const exact = results.filter((r) => r.s < 1).length;
  const head = `🔍 «${query}» bo'yicha ${total} ta mahsulot topildi${total > results.length ? ` (birinchi ${results.length} tasi)` : ''}${exact < results.length ? ' — yaqin nomlar ham' : ''}:`;
  return [head, ...results.map((r) => productBlock(data, r.p))].join('\n\n');
}
