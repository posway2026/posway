// ---------------------------------------------------------------------
// (2026-12-22) ONLAYN MAGAZIN — botdagi Mini App va oddiy sayt.
//
// Mijoz ko'radigani: rasm, nom, brend, mashina, turi, narx (ruxsat bo'lsa)
// va bor/yo'qligi. Tannarx, ta'minotchi, aniq qoldiq soni HECH QACHON
// chiqmaydi. Narxi yashirin mahsulotning narxi serverdan umuman yuborilmaydi.
//
// Buyurtma — mavjud «Bot buyurtmalari» (lib/shopBot.js) ichiga tushadi:
//   hamma narx ochiq  → darrov "tasdiqlandi";
//   yashirin narx bor → "narx kutilmoqda", egasi summani yuboradi.
// ---------------------------------------------------------------------

import { readData, currentBranchId, allBranches } from '../db/store.js';
import { sellableQty } from './kits.js';
import { saleLocationId, roundQty } from './locations.js';
import { searchProducts } from './productSearch.js';
import { getShopSettings } from './shopBot.js';
import { shopName } from './shopInfo.js';
import { getBotSettings, tashkentToday } from './customerBot.js';
import { APP_URL } from './tgLink.js';
import { nextCost } from './costLayers.js';
import { isScript } from './alifbo.js';
import { getOemSettings, oemKey } from './oem.js';
import { autoCategory, categoryOf, getCategories, OTHER } from './webCategory.js';
import { skeleton } from './searchText.js';

const arr = (x) => (Array.isArray(x) ? x : []);
export const MAX_PHOTOS = 5;
export const MAX_CART = 50;

const SHOP_THEMES = ['klassika', 'premium', 'diamond', 'atirgul', 'tungi'];
export function getWebShop(data) {
  const s = data.meta?.web_shop || {};
  const h = Math.round(Number(s.remind_hours));
  return {
    enabled: s.enabled === true, show_out: s.show_out === true,
    remind: s.remind !== false, remind_hours: h >= 1 && h <= 720 ? h : 24,
    banners: arr(s.banners),
    theme: SHOP_THEMES.includes(s.theme) ? s.theme : 'klassika',
    return_text: s.return_text || '',
  };
}
export function saveWebShop(data, patch) {
  const s = getWebShop(data);
  if (patch.enabled !== undefined) s.enabled = !!patch.enabled;
  if (patch.remind !== undefined) s.remind = !!patch.remind;
  if (patch.remind_hours !== undefined) s.remind_hours = Math.min(720, Math.max(1, Math.round(Number(patch.remind_hours)) || 24));
  if (patch.theme !== undefined && SHOP_THEMES.includes(patch.theme)) s.theme = patch.theme;
  if (patch.return_text !== undefined) s.return_text = String(patch.return_text || '').trim().slice(0, 600);
  if (patch.banners !== undefined) s.banners = patch.banners;
  if (patch.show_out !== undefined) s.show_out = !!patch.show_out;
  if (!data.meta) data.meta = {};
  data.meta.web_shop = s;
  return s;
}

// Magazin manzili (shu filialniki).
export function shopUrl(extra = '') {
  const q = [allBranches().length > 1 ? `filial=${currentBranchId()}` : '', extra].filter(Boolean).join('&');
  return `${APP_URL}/magazin.html${q ? `?${q}` : ''}`;
}

// (2026-12-22) Narx faqat belgi qo'yilgan mahsulotda chiqadi; yangi mahsulotda — yashirin.
export const priceShown = (p) => p.web_price === 'show';
// (2026-12-24) Onlayn narx: alohida qo'yilsa — magazinda shu (kassadagidan arzon yoki
// qimmat bo'lishi mumkin), qo'yilmasa — kassadagi narx.
const shopPrice = (p) => Math.round(Number(p.sale_price) || 0);
export const onlinePrice = (p) => Math.round(Number(p.web_own_price) || 0) || null;
const price = (p) => onlinePrice(p) ?? shopPrice(p);
// Buyurtmada: narx kassadagidan nega farq qiladi ('aksiya' | 'onlayn' | null).
export const priceKind = (p) => (webPrice(p) === shopPrice(p) ? null : saleOf(p) ? 'aksiya' : 'onlayn');
// Aksiya: { price, until: 'YYYY-MM-DD' | null }. Muddati o'tsa o'zi tugaydi.
export function saleOf(p) {
  const s = p.web_sale;
  const v = Math.round(Number(s?.price) || 0);
  if (!(v > 0) || v >= price(p) || (s.until && s.until < tashkentToday())) return null;
  return { price: v, until: s.until || null, label: s.label || '', percent: Math.max(1, Math.round((1 - v / price(p)) * 100)) };
}
export const webPrice = (p) => saleOf(p)?.price ?? price(p);
const shopQty = (data, p) => sellableQty(data, p, saleLocationId(data));
export const listed = (p) => !p.is_deleted && !p.web_hidden && price(p) > 0;

function typeLabel(data, key) {
  const t = arr(data.meta?.part_types).find((x) => x.key === key);
  return t ? t.label : { original: 'GM', oem: 'OEM XITOY', oem_xitoy: 'OEM XITOY', ishlatilgan: 'B/U' }[key] || '';
}
const cars = (p) => String(p.car_models || '').split(/[,;/]+/).map((x) => x.trim()).filter((x) => x.length > 1 && x.length <= 30);
// «barcha», «universal» — model emas: hamma modelga mos keladi.
const ANY_CAR = /^(barcha|hamma|universal|все|all)/i;
const nice = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function publicProduct(data, p) {
  const sale = saleOf(p);
  const shown = priceShown(p);
  return {
    id: p.id, name: p.name, brand: p.brand || '', cars: p.car_models || '', type: typeLabel(data, p.part_type), unit: p.unit || 'dona',
    price: shown ? webPrice(p) : null,
    // Narxi yashirin bo'lsa — faqat foizi chiqadi.
    old_price: shown && sale ? price(p) : null, sale: sale ? sale.percent : 0,
    ...(sale?.label ? { sale_label: sale.label } : {}),
    in_stock: shopQty(data, p) > 0,
    photos: arr(p.photos),
    ...(arr(p.oem_codes).length && getOemSettings(data).enabled ? { oem: p.oem_codes } : {}),
  };
}

export const visible = (data, s) => arr(data.products).filter((p) => listed(p) && (s.show_out || shopQty(data, p) > 0));

export function shopHome(data) {
  const s = getWebShop(data);
  const list = visible(data, s);
  const count = (keys) => {
    const m = new Map();
    for (const k of keys) {
      const id = k.toLowerCase();
      const cur = m.get(id) || { name: k, n: 0 };
      cur.n += 1;
      m.set(id, cur);
    }
    return [...m.values()].sort((a, b) => b.n - a.n);
  };
  const b = getBotSettings(data);
  const cats = count(list.map((p) => categoryOf(data, p)));
  const order = getCategories(data).map((c) => c.name);
  return {
    til: isScript(data.meta?.bot_settings?.til) ? data.meta.bot_settings.til : 'lotin',
    categories: cats.length > 1 || (cats[0] && cats[0].name !== OTHER) ? cats.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)) : [],
    name: shopName(data) || b.shop_name || "Do'kon", logo: data.meta?.shop?.logo || null,
    phone: b.contact_phone || '', telegram: b.contact_telegram || '',
    theme: s.theme,
    min_items: getShopSettings(data).min_items,
    types: count(list.map((p) => typeLabel(data, p.part_type)).filter(Boolean)),
    cars: count(list.flatMap(cars).filter((x) => !ANY_CAR.test(x)).map(nice)).slice(0, 60),
    brands: count(list.map((p) => String(p.brand || '').trim()).filter((x) => x.length > 1).map(nice)).slice(0, 60),
    oem: getOemSettings(data).enabled && list.some((p) => arr(p.oem_codes).length) ? { label: getOemSettings(data).label, n: list.filter((p) => arr(p.oem_codes).length).length } : null,
    banners: s.banners.filter((x) => x.active !== false).map(({ id, photo, title, text, kind, value }) => ({ id, photo, title, text, kind, value })),
    total: list.length,
  };
}

const PAGE = 24;
export const onSale = (data, max = 12) => visible(data, getWebShop(data)).filter((p) => saleOf(p) && shopQty(data, p) > 0)
  .sort((a, b) => saleOf(b).percent - saleOf(a).percent).slice(0, max).map((p) => publicProduct(data, p));

// (2026-12-24) «200000», «200 000», «200 ming», «1,5 mln» — taxminiy narx.
export function askedPrice(q) {
  const m = /^\s*(\d[\d\s.,']*)\s*(ming|mln|million|so'?m|sum)?\s*(so'?m|sum)?\s*$/i.exec(String(q || ''));
  if (!m) return null;
  const unit = (m[2] || '').toLowerCase();
  const n = unit === 'ming' || unit.startsWith('m') ? Number(m[1].replace(/[\s']/g, '').replace(',', '.')) * (unit === 'ming' ? 1000 : 1000000) : Number(m[1].replace(/[\s.,']/g, ''));
  return n >= 1000 && n <= 1e9 ? Math.round(n) : null;
}
// Bir xil kodlilar yonma-yon tursin: har mahsulotga eng ko'p uchraydigan kodi olinadi.
function oemGroups(list, q) {
  const key = oemKey(q);
  const n = new Map();
  for (const p of list) for (const k of new Set(p.oem_codes.map(oemKey))) n.set(k, (n.get(k) || 0) + 1);
  const rows = [];
  for (const p of list) {
    const codes = p.oem_codes.filter((c) => !key || oemKey(c).includes(key));
    if (!codes.length) continue;
    const code = codes.reduce((a, b) => (n.get(oemKey(b)) > n.get(oemKey(a)) ? b : a));
    rows.push({ p, code });
  }
  return rows.sort((a, b) => oemKey(a.code).localeCompare(oemKey(b.code), 'en', { numeric: true }) || String(a.p.name).localeCompare(String(b.p.name)));
}

export function shopProducts(data, { q, type, car, brand, sale, oem, cat, page }) {
  const s = getWebShop(data);
  const query = String(q || '').trim().slice(0, 80);
  let list = visible(data, s);
  const n = Math.max(0, Math.floor(Number(page) || 0));
  if (oem === '1' && getOemSettings(data).enabled) {
    const rows = oemGroups(list.filter((p) => arr(p.oem_codes).length), query);
    return { total: rows.length, more: rows.length > (n + 1) * PAGE, items: rows.slice(n * PAGE, (n + 1) * PAGE).map(({ p, code }) => ({ ...publicProduct(data, p), group: code })) };
  }
  let near = null;
  if (query) {
    const ok = new Set(list);
    const { results } = searchProducts(data, query, 400);
    const found = results.filter((r) => ok.has(r.p));
    list = found.map((r) => r.p);
    // Narxi yashirin mahsulot narx bo'yicha chiqmaydi (narxi bilinib qolmasin). Shtrix-kod yoki OEM topilsa — narx qidirilmaydi.
    const ask = found.some((r) => r.s < 0) ? null : askedPrice(query);
    if (ask) {
      const has = new Set(list);
      const far = (p) => Math.abs(webPrice(p) - ask);
      const add = [...ok].filter((p) => !has.has(p) && priceShown(p) && far(p) <= ask * 0.15).sort((a, b) => far(a) - far(b));
      if (add.length) near = ask;
      list = [...list, ...add];
    }
  }
  if (cat) list = list.filter((p) => categoryOf(data, p) === cat);
  if (type) list = list.filter((p) => typeLabel(data, p.part_type) === type);
  if (car) list = list.filter((p) => cars(p).some((c) => ANY_CAR.test(c) || c.toLowerCase() === String(car).toLowerCase()));
  if (brand) list = list.filter((p) => String(p.brand || '').trim().toLowerCase() === String(brand).toLowerCase());
  if (sale === '1') list = list.filter((p) => saleOf(p));
  // Bori oldin, keyin rasmi borlari, keyin ko'p sotilgani (qidiruvda — mosligi).
  if (!query) {
    const rank = (p) => (shopQty(data, p) > 0 ? 0 : 2) + (arr(p.photos).length ? 0 : 1);
    list = [...list].sort((a, b) => rank(a) - rank(b) || (Number(b.sold_count) || 0) - (Number(a.sold_count) || 0) || String(a.name).localeCompare(String(b.name)));
  }
  return { total: list.length, near, items: list.slice(n * PAGE, (n + 1) * PAGE).map((p) => publicProduct(data, p)), more: list.length > (n + 1) * PAGE };
}

// (2026-12-25) Mahsulotning to'liq sahifasi: tavsif, kafolat, o'xshashlari, birga olinadiganlari.
const NOISE = new Set(['chap', 'ong', 'oldi', 'orqa', 'yangi', 'original', 'dona', 'uchun'].map(skeleton));
export function productPage(data, id) {
  const s = getWebShop(data);
  const p = arr(data.products).find((x) => Number(x.id) === Number(id));
  if (!p || !listed(p)) return null;
  const cat = categoryOf(data, p);
  const mine = new Set(cars(p).map((c) => c.toLowerCase()));
  const carWords = new Set(cars(p).flatMap((c) => skeleton(c).split(' ')));
  const words = new Set(skeleton(p.name).split(' ').filter((w) => w.length > 2 && !NOISE.has(w) && !carWords.has(w)));
  const pool = visible(data, s).filter((x) => x !== p && shopQty(data, x) > 0);
  const score = (x) => {
    const same = categoryOf(data, x) === cat && cat !== OTHER;
    const name = skeleton(x.name).split(' ').filter((w) => words.has(w)).length;
    if (!same && !name) return 0;
    return name * 3 + (same ? 2 : 0) + (cars(x).some((c) => mine.has(c.toLowerCase())) ? 2 : 0) + (arr(x.photos).length ? 0.5 : 0);
  };
  const similar = pool.map((x) => [x, score(x)]).filter((x) => x[1] >= 2).sort((a, b) => b[1] - a[1] || (Number(b[0].sold_count) || 0) - (Number(a[0].sold_count) || 0)).slice(0, 10).map((x) => x[0]);
  // Birga olinadi: bitta chekda kamida 2 marta uchragan.
  const cheks = new Set();
  for (const it of arr(data.sale_items)) if (Number(it.product_id) === Number(p.id)) cheks.add(it.sale_id);
  const n = new Map();
  if (cheks.size > 1) for (const it of arr(data.sale_items)) if (cheks.has(it.sale_id)) n.set(Number(it.product_id), (n.get(Number(it.product_id)) || new Set()).add(it.sale_id));
  const together = pool.map((x) => [x, n.get(Number(x.id))?.size || 0]).filter((x) => x[1] > 1).sort((a, b) => b[1] - a[1]).slice(0, 10).map((x) => x[0]);
  return {
    item: publicProduct(data, p), category: cat, text: p.web_text || '',
    warranty_days: Math.max(0, Math.round(Number(p.warranty_days ?? 1)) || 0), return_text: s.return_text,
    sale_until: saleOf(p)?.until || null,
    similar: similar.map((x) => publicProduct(data, x)), together: together.map((x) => publicProduct(data, x)),
  };
}

// Tahrirlovchi uchun: nima yetishmayapti.
export function missingOf(data, p) {
  return [arr(p.photos).length ? '' : 'rasm', p.web_text ? '' : 'tavsif', String(p.car_models || '').trim() ? '' : 'mashina', categoryOf(data, p) === OTHER && p.web_category !== OTHER ? 'kategoriya' : ''].filter(Boolean);
}
export const editRow = (data, p) => ({
  id: p.id, name: p.name, brand: p.brand || '', type: typeLabel(data, p.part_type), cars: cars(p), cat: categoryOf(data, p),
  photo: arr(p.photos)[0] || null, missing: missingOf(data, p), edited: p.web_edited_at || null,
  price: webPrice(p), price_shown: priceShown(p), hidden: !!p.web_hidden, visible: visibleNow(data, p), in_stock: shopQty(data, p) > 0,
});
const visibleNow = (data, p) => listed(p) && (getWebShop(data).show_out || shopQty(data, p) > 0);
export const editList = (data) => arr(data.products).filter((p) => !p.is_deleted).map((p) => editRow(data, p)).sort((a, b) => a.name.localeCompare(b.name));
export function editInfo(data, p) {
  const s = saleOf(p);
  return {
    ...editRow(data, p), photos: arr(p.photos), text: p.web_text || '', car_models: p.car_models || '', category: p.web_category || '', auto_category: autoCategory(data, p.name),
    categories: getCategories(data).map((c) => c.name), shop_price: shopPrice(p), base_price: price(p), sale: s, stale_sale: !s && !!p.web_sale,
  };
}

// Savatni tekshiradi: narx va borligi HOZIRGI holatdan olinadi.
export function checkCart(data, rawItems) {
  const want = new Map();
  for (const it of arr(rawItems).slice(0, MAX_CART)) {
    const id = Number(it?.id);
    const q = roundQty(it?.qty);
    if (id && q > 0) want.set(id, roundQty((want.get(id) || 0) + q));
  }
  const items = [];
  const removed = [];
  for (const [id, qty] of want) {
    const p = arr(data.products).find((x) => Number(x.id) === id);
    if (!p || !listed(p)) {
      removed.push(id);
      continue;
    }
    const unit = p.unit || 'dona';
    const have = shopQty(data, p);
    let problem = '';
    if (have <= 0) problem = 'Tugagan';
    else if (qty > have) problem = "Do'konda buncha yo'q, kamaytiring";
    else if (unit === 'dona' && !Number.isInteger(qty)) problem = "Butun son bo'lishi kerak";
    items.push({ ...publicProduct(data, p), qty, problem });
  }
  const hidden = items.some((x) => x.price === null);
  return {
    items, removed, hidden,
    total: hidden ? null : Math.round(items.reduce((x, it) => x + it.price * it.qty, 0)),
    min_items: getShopSettings(data).min_items,
  };
}

// Rasm boshqa filialdagi nusxada ham ishlatilayotgan bo'lsa, o'chirilmaydi.
export function photoUsedIn(datas, key) {
  return datas.some((d) => arr(d?.products).some((p) => arr(p.photos).includes(key)));
}

// Boshqaruv sahifasi uchun ro'yxat.
export function adminProducts(data) {
  const s = getWebShop(data);
  return arr(data.products).filter((p) => !p.is_deleted).map((p) => ({
    id: p.id, name: p.name, brand: p.brand || '', barcode: p.barcode || '', sale_price: shopPrice(p), online_price: onlinePrice(p), qty: shopQty(data, p), unit: p.unit || 'dona',
    photos: arr(p.photos), hidden: !!p.web_hidden, price_shown: priceShown(p), alt: arr(p.alt_barcodes), cars: p.car_models || '',
    text: p.web_text || '', category: p.web_category || '', cat: categoryOf(data, p), missing: missingOf(data, p),
    sale: saleOf(p), cost: Math.round(nextCost(p)),
    // Nega ko'rinmayotgani.
    visible: listed(p) && (s.show_out || shopQty(data, p) > 0),
    why: p.web_hidden ? 'yashirilgan' : price(p) <= 0 ? "narxi yo'q" : !s.show_out && shopQty(data, p) <= 0 ? 'tugagan' : '',
  })).sort((a, b) => a.name.localeCompare(b.name));
}

export const webShopOn = () => getWebShop(readData()).enabled;
