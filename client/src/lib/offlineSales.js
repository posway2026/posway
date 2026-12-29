import { hasCode } from './scanSearch.js';
import { oemMatch } from './oem.js';
import { searchList } from './searchText.js';
import { BASE, isOnline, checkNow, onNetChange } from './net.js';
import { cacheGet } from './offlineCache.js';
import { branchId } from './branch.js';

// ---------------------------------------------------------------------
// (2026-12-15) INTERNETSIZ SOTUV — cheklar navbati.
//
//   - Har bir chek o'z kaliti bilan localStorage'da turadi. U serverdan
//     "yozildi" javobi kelgandan KEYINGINA navbatdan olinadi.
//   - Har bir chekning noyob belgisi (uid) bor: server uni faqat bir marta
//     yozadi, necha marta yuborilsa ham.
//   - Server rad etgan chek (status: 'rejected') o'chmaydi — sababi bilan
//     ro'yxatda turadi.
// ---------------------------------------------------------------------

const Q = 'posway_offq_';
const DONE = 'posway_offdone';
const SEQ = 'posway_offseq';
const MAX_DONE = 60;
export const OFFLINE_BARCODE_PREFIX = '98';

function changed() {
  window.dispatchEvent(new Event('posway:offline-changed'));
}
function readJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function newUid() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function newCode() {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return String(a[0] % 100000).padStart(5, '0') + String(a[1] % 100000).padStart(5, '0');
}

// Hamma filialning cheklari — yuborish va «yuborilmagan» soni uchun.
// Qoldiq hisobi uchun faqat shu filialniki (ownOnly).
const ownOnly = (list) => list.filter((e) => (e.branch || 1) === branchId());

export function listQueue() {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(Q)) {
      const e = readJson(k, null);
      if (e && e.uid) out.push(e);
    }
  }
  return out.sort((a, b) => a.seq - b.seq);
}
export function listDone() {
  const d = readJson(DONE, []);
  return Array.isArray(d) ? d : [];
}
export function unseenWarnings() {
  return listDone().filter((d) => d.warnings?.length && !d.seen);
}
export function markWarningsSeen() {
  try {
    localStorage.setItem(DONE, JSON.stringify(listDone().map((d) => ({ ...d, seen: true }))));
  } catch {
    // e'tiborsiz
  }
  changed();
}
function saveEntry(e) {
  localStorage.setItem(Q + e.uid, JSON.stringify(e));
}

export function offlineBarcode(code) {
  return OFFLINE_BARCODE_PREFIX + code;
}
export function parseOfflineBarcode(text) {
  const m = String(text || '').trim().match(/^98(\d{10})$/);
  return m ? m[1] : null;
}
export function findLocalOffline(code) {
  return ownOnly(listQueue()).find((e) => e.code === code) || ownOnly(listDone()).find((e) => e.code === code) || null;
}

// ---------- Hisob: serverdagi (routes/sales.js) bilan AYNAN bir xil ----------
export function saleTotals(p) {
  const subtotal = p.items.reduce((s, it) => s + Math.round(Number(it.quantity) * Number(it.unit_price)), 0);
  let disc = 0;
  if (p.discount_type === 'percent') disc = (subtotal * (Number(p.discount_value) || 0)) / 100;
  else if (p.discount_type === 'fixed') disc = Number(p.discount_value) || 0;
  disc = Math.round(Math.min(subtotal, Math.max(0, disc)));
  const total = subtotal - disc;
  let naqd = Math.max(0, Math.round(Number(p.paid_naqd) || 0));
  let karta = Math.max(0, Math.round(Number(p.paid_karta) || 0));
  const paid = naqd + karta;
  if (paid > total && paid > 0) {
    naqd = Math.round(naqd * (total / paid));
    karta = total - naqd;
  }
  return {
    subtotal_amount: subtotal, discount_amount: disc, total_amount: total,
    paid_naqd: naqd, paid_karta: karta, paid_amount: naqd + karta,
    debt_amount: Math.max(0, total - naqd - karta), pending_amount: 0,
  };
}

// ---------- Qurilmadagi mahsulotlar − navbatdagi cheklar ----------
const r6 = (n) => Math.round((Number(n) || 0) * 1e6) / 1e6;

function applySale(byId, items, loc) {
  const own = (p) => Number(p?.stock?.[loc]) || 0;
  const move = (p, q) => {
    if (!p) return;
    p.stock = { ...(p.stock || {}), [loc]: r6(own(p) + q) };
    p.quantity = r6(Number(p.quantity || 0) + q);
  };
  const need = {};
  for (const it of items) need[it.product_id] = r6((need[it.product_id] || 0) + Number(it.quantity));
  // Kombo — ichidagi mollar ketadi; komplekt yetmasa — qolgan qismlardan yig'iladi.
  for (const [id, q] of Object.entries({ ...need })) {
    const p = byId.get(Number(id));
    const parts = p?.combo_parts_info || p?.kit_parts_info;
    const short = r6(q - (p?.is_combo ? 0 : own(p)));
    if (!parts?.length || short <= 1e-6) continue;
    if (!p.is_combo && parts.some((k) => own(byId.get(Number(k.product_id))) + 1e-6 < k.qty_per * short + (need[k.product_id] || 0))) continue;
    for (const k of parts) need[k.product_id] = r6((need[k.product_id] || 0) + k.qty_per * short);
    need[id] = r6(q - short);
  }
  // Razborka: qism yetmasa — komplekt ochiladi (serverda ham shunday).
  const open = {};
  for (const [id, q] of Object.entries(need)) {
    const p = byId.get(Number(id));
    const per = Number(p?.kit_parent?.qty_per) || 0;
    const short = r6(q - own(p));
    if (per > 0 && short > 1e-6) open[p.kit_parent.id] = Math.max(open[p.kit_parent.id] || 0, Math.ceil(short / per - 1e-9));
  }
  for (const [kitId, n] of Object.entries(open)) {
    const kit = byId.get(Number(kitId));
    if (!kit || own(kit) + 1e-6 < n + (need[kitId] || 0)) continue;
    move(kit, -n);
    for (const part of kit.kit_parts_info || []) move(byId.get(Number(part.product_id)), Number(part.qty_per) * n);
  }
  for (const [id, q] of Object.entries(need)) move(byId.get(Number(id)), -q);
}

export async function offlineProducts(search = '') {
  const [rec, locRec] = await Promise.all([cacheGet('products'), cacheGet('locations')]);
  if (!rec) return null;
  const loc = String(locRec?.value?.sale_location_id ?? 1);
  const rows = rec.value.map((p) => ({ ...p }));
  const byId = new Map(rows.map((p) => [Number(p.id), p]));
  // Hali yuborilmagan cheklar va nusxa olingandan keyin yuborilganlari.
  for (const e of ownOnly(listQueue())) applySale(byId, e.payload.items, loc);
  for (const d of ownOnly(listDone())) if (d.synced_at > rec.at && d.items) applySale(byId, d.items, loc);
  for (const p of rows) {
    const own = (x) => Number(x?.stock?.[loc]) || 0;
    const sets = (info) => Math.max(0, Math.min(...info.map((k) => Math.floor(own(byId.get(Number(k.product_id))) / (Number(k.qty_per) || 1) + 1e-9))));
    if (p.kit_parent && p.kit_sellable_qty != null) {
      p.kit_sellable_qty = r6(own(p) + own(byId.get(Number(p.kit_parent.id))) * (Number(p.kit_parent.qty_per) || 0));
    } else if (p.kit_parts_info?.length) p.kit_sellable_qty = r6(own(p) + sets(p.kit_parts_info));
    else if (p.combo_parts_info?.length) p.kit_sellable_qty = sets(p.combo_parts_info);
  }
  if (!String(search || '').trim()) return rows;
  const hit = new Set(searchList(rows, search, (p) => [p.name, p.brand, p.car_models], (p) => [p.barcode, ...(p.alt_barcodes || [])]));
  return rows.filter((p) => hit.has(p) || oemMatch(p.oem_codes, search));
}

export async function offlineByBarcode(code) {
  const rows = await offlineProducts();
  if (!rows) return null;
  const c = String(code || '').trim();
  return rows.find((p) => String(p.barcode || '').trim() === c || (p.alt_barcodes || []).includes(c))
    || rows.find((p) => hasCode([p.barcode, ...(p.alt_barcodes || [])], c)) || null;
}

// (2026-12-29) Skaner kutib qolmasin: yaqinda olingan nusxadan darhol topiladi,
// serverdagisi bilan esa orqadan solishtiriladi (Pos.jsx, checkScanned).
export const COPY_FRESH = 10 * 60 * 1000;
export async function copyAge() {
  const rec = await cacheGet('products');
  return rec ? Date.now() - rec.at : Infinity;
}
export async function quickByBarcode(code) {
  return (await copyAge()) <= COPY_FRESH ? offlineByBarcode(code) : null;
}

// Shu qurilma bilgan qoldiq yetarlimi? Yetmasa — xabar matni.
async function stockProblem(items) {
  const [rows, locRec] = await Promise.all([offlineProducts(), cacheGet('locations')]);
  if (!rows) return null;
  const loc = String(locRec?.value?.sale_location_id ?? 1);
  const need = {};
  for (const it of items) need[it.product_id] = r6((need[it.product_id] || 0) + Number(it.quantity));
  for (const [id, q] of Object.entries(need)) {
    const p = rows.find((x) => Number(x.id) === Number(id));
    if (!p) continue;
    const have = p.kit_sellable_qty != null ? Number(p.kit_sellable_qty) : Number(p.stock?.[loc]) || 0;
    if (have + 1e-6 < q) return `"${p.name}" do'konda yetarli emas (do'konda: ${have}, kerak: ${q}).`;
  }
  return null;
}

// ---------- Internetsiz chek yozish ----------
export async function createOfflineSale({ uid, payload, displayItems, customerName, user }) {
  if (user?.master) throw new Error("Internet yo'q. Usta internetsiz sota olmaydi.");
  const problem = await stockProblem(payload.items);
  if (problem) throw new Error(problem);
  const seq = (Number(localStorage.getItem(SEQ)) || 0) + 1;
  const ref = `OFF-${seq}`;
  const code = newCode();
  const at = new Date().toISOString();
  const entry = {
    uid, seq, ref, code, at, payload,
    branch: branchId(), // qaysi filialda sotilgan — o'shaniki bo'lib yuboriladi
    status: 'pending', error: '',
    // Chek uni SOTGAN xodim nomidan yozilishi uchun.
    token: localStorage.getItem('posway_token'),
    receipt: {
      sale: { id: null, created_at: at, ...saleTotals(payload), ...(payload.paid_qr ? { qr: payload.paid_qr } : {}), offline: { ref, code } },
      items: displayItems,
      customerName: customerName || null,
      sellerName: user?.full_name || '',
    },
  };
  try {
    localStorage.setItem(SEQ, String(seq));
    saveEntry(entry);
    if (!localStorage.getItem(Q + uid)) throw new Error('yozilmadi');
  } catch {
    throw new Error("Chekni qurilmaga saqlab bo'lmadi (xotira to'lgan yoki yopiq). Savat joyida turibdi — mahsulotni bermay turing.");
  }
  try {
    navigator.storage?.persist?.();
  } catch {
    // ixtiyoriy
  }
  changed();
  return entry.receipt;
}

export function removeRejected(uid) {
  const e = readJson(Q + uid, null);
  if (e && e.status === 'rejected') localStorage.removeItem(Q + uid);
  changed();
}

// ---------- Yuborish ----------
async function post(entry, token) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetch(`${BASE}/sales`, {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Filial': String(entry.branch || 1) },
      body: JSON.stringify({
        ...entry.payload,
        client_uid: entry.uid,
        offline: { at: entry.at, ref: entry.ref, code: entry.code, sent_at: new Date().toISOString() },
      }),
    });
    const data = await r.json(); // javob yarmida uzilsa — xato, qayta yuboriladi
    return { status: r.status, data };
  } finally {
    clearTimeout(t);
  }
}

function finish(entry, data) {
  const warnings = [...(data.warnings || [])];
  const expected = entry.receipt.sale.total_amount;
  if (Number(data.total_amount) !== Number(expected)) warnings.push(`Chekda ${expected} so'm, Posway'da ${data.total_amount} so'm — solishtiring`);
  const rec = {
    uid: entry.uid, branch: entry.branch || 1, seq: entry.seq, ref: entry.ref, code: entry.code, at: entry.at,
    id: data.id, synced_at: Date.now(), total: data.total_amount, warnings, items: entry.payload.items,
  };
  const done = [rec, ...listDone().filter((d) => d.uid !== entry.uid)].slice(0, MAX_DONE);
  try {
    localStorage.setItem(DONE, JSON.stringify(done));
  } catch {
    // tarix yozilmasa ham chek serverda bor
  }
  localStorage.removeItem(Q + entry.uid);
}

// Xato sababini chekka yozib qo'yamiz (xotira to'lgan bo'lsa ham chek qoladi).
function noteError(entry, patch) {
  try {
    saveEntry({ ...entry, ...patch });
  } catch {
    // avvalgi yozuv o'z joyida
  }
}

let running = null;
export function syncQueue({ force = false } = {}) {
  if (running) return running;
  running = run(force).finally(() => { running = null; });
  return running;
}

async function run(force) {
  const todo = listQueue().filter((e) => force || e.status !== 'rejected');
  if (todo.length === 0) return { sent: 0 };
  const go = async () => {
    const health = await checkNow();
    if (!health?.offline) return { sent: 0 }; // internet yo'q yoki server hali yangilanmagan
    let sent = 0;
    for (const e of todo) {
      if (!localStorage.getItem(Q + e.uid)) continue; // boshqa oyna yuborib bo'lgan
      const tokens = [...new Set([e.token, localStorage.getItem('posway_token')].filter(Boolean))];
      let res = null;
      try {
        for (const tk of tokens) {
          res = await post(e, tk);
          if (res.status !== 401 && res.status !== 403) break;
        }
      } catch {
        checkNow();
        break;
      }
      if (res && res.status >= 200 && res.status < 300 && res.data?.id) {
        finish(e, res.data);
        sent += 1;
      } else if (!res || res.status === 401) {
        noteError(e, { error: 'Yuborish uchun Posway\'ga qaytadan kiring' });
        break;
      } else if (res.status >= 500) {
        noteError(e, { error: res.data?.error || 'Server vaqtincha javob bermadi' });
        break;
      } else {
        noteError(e, { status: 'rejected', error: res.data?.error || `Xato (${res.status})` });
      }
      changed();
    }
    changed();
    if (sent > 0) window.dispatchEvent(new Event('posway:offline-synced'));
    return { sent };
  };
  // Ikkita oyna ochiq bo'lsa — bittasi yuboradi (server baribir takrorlamaydi).
  if (navigator.locks?.request) {
    return navigator.locks.request('posway-offline-sync', { ifAvailable: true }, (lock) => (lock ? go() : { sent: 0 }));
  }
  return go();
}

let started = false;
export function startOfflineSync() {
  if (started) return;
  started = true;
  const tick = () => { if (isOnline() && listQueue().length > 0) syncQueue(); };
  onNetChange((v) => { if (v) tick(); });
  setInterval(tick, 15000);
  window.addEventListener('storage', (e) => { if (!e.key || e.key.startsWith('posway_off')) changed(); });
  tick();
}

