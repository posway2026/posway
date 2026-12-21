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

import crypto from 'crypto';
import { readData, currentBranchId, allBranches } from '../db/store.js';
import { getStock, saleLocationId, roundQty } from './locations.js';
import { searchProducts } from './productSearch.js';
import { getShopSettings } from './shopBot.js';
import { shopName } from './shopInfo.js';
import { getBotSettings } from './customerBot.js';
import { APP_URL } from './tgLink.js';

const arr = (x) => (Array.isArray(x) ? x : []);
export const MAX_PHOTOS = 5;
export const MAX_CART = 50;

export function getWebShop(data) {
  const s = data.meta?.web_shop || {};
  return { enabled: s.enabled === true, price: s.price === 'hide' ? 'hide' : 'show', show_out: s.show_out === true };
}
export function saveWebShop(data, patch) {
  const s = getWebShop(data);
  if (patch.enabled !== undefined) s.enabled = !!patch.enabled;
  if (patch.price !== undefined) s.price = patch.price === 'hide' ? 'hide' : 'show';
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

export const priceShown = (s, p) => (p.web_price === 'show' ? true : p.web_price === 'hide' ? false : s.price === 'show');
const price = (p) => Math.round(Number(p.sale_price) || 0);
const shopQty = (data, p) => getStock(p, saleLocationId(data));
export const listed = (p) => !p.is_deleted && !p.web_hidden && price(p) > 0;

function typeLabel(data, key) {
  const t = arr(data.meta?.part_types).find((x) => x.key === key);
  return t ? t.label : { original: 'GM', oem: 'OEM XITOY', oem_xitoy: 'OEM XITOY', ishlatilgan: 'B/U' }[key] || '';
}
const cars = (p) => String(p.car_models || '').split(/[,;/]+/).map((x) => x.trim()).filter((x) => x.length > 1 && x.length <= 30);

function publicProduct(data, s, p) {
  return {
    id: p.id, name: p.name, brand: p.brand || '', cars: p.car_models || '', type: typeLabel(data, p.part_type), unit: p.unit || 'dona',
    price: priceShown(s, p) ? price(p) : null,
    in_stock: shopQty(data, p) > 0,
    photos: arr(p.photos),
  };
}

const visible = (data, s) => arr(data.products).filter((p) => listed(p) && (s.show_out || shopQty(data, p) > 0));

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
  return {
    name: shopName(data) || b.shop_name || "Do'kon", logo: data.meta?.shop?.logo || null,
    phone: b.contact_phone || '', telegram: b.contact_telegram || '',
    min_items: getShopSettings(data).min_items,
    types: count(list.map((p) => typeLabel(data, p.part_type)).filter(Boolean)).map((x) => x.name),
    cars: count(list.flatMap(cars)).slice(0, 24).map((x) => x.name),
    total: list.length,
  };
}

const PAGE = 24;
export function shopProducts(data, { q, type, car, page }) {
  const s = getWebShop(data);
  const query = String(q || '').trim().slice(0, 80);
  let list = visible(data, s);
  if (query) {
    const ok = new Set(list);
    const found = searchProducts(data, query, 400).results.map((r) => r.p).filter((p) => ok.has(p));
    list = found;
  }
  if (type) list = list.filter((p) => typeLabel(data, p.part_type) === type);
  if (car) list = list.filter((p) => cars(p).some((c) => c.toLowerCase() === String(car).toLowerCase()));
  // Bori oldin, keyin rasmi borlari, keyin ko'p sotilgani (qidiruvda — mosligi).
  if (!query) {
    const rank = (p) => (shopQty(data, p) > 0 ? 0 : 2) + (arr(p.photos).length ? 0 : 1);
    list = [...list].sort((a, b) => rank(a) - rank(b) || (Number(b.sold_count) || 0) - (Number(a.sold_count) || 0) || String(a.name).localeCompare(String(b.name)));
  }
  const n = Math.max(0, Math.floor(Number(page) || 0));
  return { total: list.length, items: list.slice(n * PAGE, (n + 1) * PAGE).map((p) => publicProduct(data, s, p)), more: list.length > (n + 1) * PAGE };
}

// Savatni tekshiradi: narx va borligi HOZIRGI holatdan olinadi.
export function checkCart(data, rawItems) {
  const s = getWebShop(data);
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
    items.push({ ...publicProduct(data, s, p), qty, problem });
  }
  const hidden = items.some((x) => x.price === null);
  return {
    items, removed, hidden,
    total: hidden ? null : Math.round(items.reduce((x, it) => x + it.price * it.qty, 0)),
    min_items: getShopSettings(data).min_items,
  };
}

// ---------- Saytdan botga o'tish: savat 24 soat eslab turiladi ----------
const carts = new Map(); // kod → { branch, items, at }
export function keepCart(rawItems) {
  const items = arr(rawItems).slice(0, MAX_CART).map((x) => ({ id: Number(x?.id), qty: roundQty(x?.qty) })).filter((x) => x.id && x.qty > 0);
  if (items.length === 0) return null;
  const now = Date.now();
  for (const [k, v] of carts) if (now - v.at > 86400000 || carts.size > 5000) carts.delete(k);
  const code = crypto.randomBytes(8).toString('hex');
  carts.set(code, { branch: currentBranchId(), items, at: now });
  return code;
}
export const savedCart = (code) => carts.get(String(code)) || null;

// Rasm boshqa filialdagi nusxada ham ishlatilayotgan bo'lsa, o'chirilmaydi.
export function photoUsedIn(datas, key) {
  return datas.some((d) => arr(d?.products).some((p) => arr(p.photos).includes(key)));
}

// Boshqaruv sahifasi uchun ro'yxat.
export function adminProducts(data) {
  const s = getWebShop(data);
  return arr(data.products).filter((p) => !p.is_deleted).map((p) => ({
    id: p.id, name: p.name, brand: p.brand || '', barcode: p.barcode || '', sale_price: price(p), qty: shopQty(data, p), unit: p.unit || 'dona',
    photos: arr(p.photos), hidden: !!p.web_hidden, price_mode: p.web_price || '', price_shown: priceShown(s, p),
    // Nega ko'rinmayotgani.
    visible: listed(p) && (s.show_out || shopQty(data, p) > 0),
    why: p.web_hidden ? 'yashirilgan' : price(p) <= 0 ? "narxi yo'q" : !s.show_out && shopQty(data, p) <= 0 ? 'tugagan' : '',
  })).sort((a, b) => a.name.localeCompare(b.name));
}

export const webShopOn = () => getWebShop(readData()).enabled;
