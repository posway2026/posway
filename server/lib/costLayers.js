// ---------------------------------------------------------------------
// (2026-12-23) PARTIYA TANNARXI — eski partiya birinchi sotiladi.
//
// Misol: 10 ta labavoy 200 000 dan bor edi, 15 tasi 180 000 dan keldi.
// Mahsulot bitta (25 dona), lekin birinchi sotilgan 10 tasi 200 000 dan,
// keyingi 15 tasi 180 000 dan hisoblanadi.
//
// product.cost_layers = [{ q, c, at, ref?, usd? }] — eng eskisi birinchi:
//   q — shu partiyadan qolgan son, c — 1 donasining tannarxi (so'm),
//   at — kelgan vaqti ('' = partiya hisobidan oldingi qoldiq),
//   ref — kirim yozuvi (supplier_debts.id), usd — dollardagi tannarx.
//
// QOIDALAR
//  - Partiyalar yig'indisi HAR DOIM product.quantity ga teng (syncLayers).
//  - Qoldiq faqat locations.js orqali o'zgaradi, partiyalar ham o'sha yerda.
//  - product.costPrice — OXIRGI kelgan partiya tannarxi (etiketka, narx
//    qo'yish uchun). Ombor qiymati undan emas, layersValue() dan olinadi.
//  - Joylar orasida ko'chirish partiyaga tegmaydi.
// ---------------------------------------------------------------------

const EPS = 1e-6;
const num = (v) => Number(v) || 0;
const r6 = (n) => Math.round(num(n) * 1e6) / 1e6;
const costOf = (p) => num(p?.costPrice ?? p?.purchase_price);

export const piecesQty = (pieces) => r6((pieces || []).reduce((s, l) => s + num(l.q), 0));
// Summa 0.01 so'mgacha: komplekt qismlarida tannarx kasr bo'lishi mumkin.
export const piecesValue = (pieces) => Math.round((pieces || []).reduce((s, l) => s + num(l.q) * num(l.c), 0) * 100) / 100;
export function piecesUnit(pieces, fallback = 0) {
  const q = piecesQty(pieces);
  return q > EPS ? piecesValue(pieces) / q : fallback;
}

// Partiyalarni jami qoldiqqa tenglaydi. Oddiy holatda hech narsa qilmaydi;
// birinchi marta bor qoldiqni hozirgi tannarx bilan "1-partiya" qiladi.
export function syncLayers(p) {
  const target = Math.max(0, r6(p.quantity));
  if (!Array.isArray(p.cost_layers)) {
    p.cost_layers = target > EPS ? [{ q: target, c: costOf(p), at: '', ...(p.cost_currency === 'USD' && num(p.cost_usd) > 0 ? { usd: num(p.cost_usd) } : {}) }] : [];
    return;
  }
  const diff = r6(target - piecesQty(p.cost_layers));
  if (diff > EPS) putLayers(p, [{ q: diff, c: costOf(p), at: new Date().toISOString() }]);
  else if (diff < -EPS) takeLayers(p, -diff);
}

// Partiyalardan `qty` ni oladi va olingan bo'laklarni qaytaradi.
//   ref   — avval shu kirim partiyasidan (kirim bekor / tahrir);
//   cost  — avval shu tannarxdagi partiyadan (ta'minotchiga qaytarish);
//   pieces — aynan shu bo'laklar (filialdan qaytib yo'qolganga chiqqan mol);
//   newest — yetmagani eng yangisidan (standart — eng eskisidan).
export function takeLayers(p, qty, { ref = null, cost = null, pieces = null, newest = false } = {}) {
  if (!Array.isArray(p.cost_layers)) syncLayers(p);
  let left = r6(qty);
  const out = [];
  const pull = (layer, max) => {
    const q = r6(Math.min(num(layer.q), left, max));
    if (q <= EPS) return;
    out.push(cut(layer, q));
    layer.q = r6(layer.q - q);
    left = r6(left - q);
  };
  const order = newest ? [...p.cost_layers].reverse() : p.cost_layers;
  if (pieces) for (const x of pieces) for (const l of order) if (sameLayer(l, x)) pull(l, num(x.q));
  if (ref != null) for (const l of order) if (l.ref != null && Number(l.ref) === Number(ref)) pull(l, Infinity);
  if (cost != null) for (const l of [...p.cost_layers].reverse()) if (Math.abs(num(l.c) - num(cost)) < 1) pull(l, Infinity);
  for (const l of order) {
    if (left <= EPS) break;
    pull(l, Infinity);
  }
  p.cost_layers = p.cost_layers.filter((l) => l.q > EPS);
  // Internetsiz chekda qoldiqdan ko'p sotilgan bo'lishi mumkin.
  if (left > EPS) out.push({ q: left, c: costOf(p), at: '' });
  return out;
}

const sameLayer = (a, b) => (a.at || '') === (b.at || '') && (a.ref ?? null) === (b.ref ?? null) && Math.abs(num(a.c) - num(b.c)) < 0.005;

// Bo'lakning bir qismi. Kombo bo'lsa, ichidagi mollarning bo'laklari ham.
function cut(piece, q) {
  const out = { ...piece, q: r6(q) };
  if (piece.parts) {
    const share = num(piece.q) > EPS ? q / piece.q : 0;
    out.parts = piece.parts.map((x) => ({ product_id: x.product_id, pieces: headPieces(x.pieces, piecesQty(x.pieces) * share) }));
    piece.parts = piece.parts.map((x) => ({ product_id: x.product_id, pieces: tailPieces(x.pieces, piecesQty(x.pieces) * (1 - share)) }));
    // Har bo'lak tannarxi o'z ichidagi mollardan (o'rtacha emas): 2 kombodan
    // bittasi qaytsa, qaytgan mol qiymati va chekdan ayrilgan tannarx bir xil.
    const inside = (ps) => ps.reduce((s, x) => s + piecesValue(x.pieces), 0);
    const rest = r6(num(piece.q) - num(q));
    const [a, b] = [inside(out.parts), inside(piece.parts)];
    if (rest > EPS && Math.abs(a + b - num(piece.c) * num(piece.q)) < 1) { out.c = a / q; piece.c = b / rest; }
  }
  return out;
}

// Partiyalarni qo'shadi. Qaytgan mol o'zi chiqqan partiyaga, o'z o'rniga tushadi.
export function putLayers(p, pieces) {
  if (!Array.isArray(p.cost_layers)) p.cost_layers = [];
  for (const x of pieces || []) {
    if (!(num(x.q) > EPS)) continue;
    const same = p.cost_layers.find((l) => sameLayer(l, x) && !l.parts && !x.parts);
    if (same) { same.q = r6(same.q + num(x.q)); continue; }
    const i = p.cost_layers.findIndex((l) => (l.at || '') > (x.at || ''));
    const layer = { ...x, q: r6(x.q) };
    if (i < 0) p.cost_layers.push(layer);
    else p.cost_layers.splice(i, 0, layer);
  }
}

export function headPieces(pieces, qty) {
  let left = r6(qty);
  const out = [];
  for (const x of pieces || []) {
    if (left <= EPS) break;
    const q = r6(Math.min(num(x.q), left));
    out.push(q >= num(x.q) - EPS ? { ...x } : cut({ ...x }, q));
    left = r6(left - q);
  }
  return out;
}

// Oxiridan: 12 tadan 3 tasi qaytsa — eng oxirgi chiqqan 3 tasi qaytadi.
export function tailPieces(pieces, qty) {
  let left = r6(qty);
  const out = [];
  for (const x of [...(pieces || [])].reverse()) {
    if (left <= EPS) break;
    const q = r6(Math.min(num(x.q), left));
    if (q >= num(x.q) - EPS) out.unshift({ ...x });
    else { const copy = { ...x }; cut(copy, r6(copy.q - q)); out.unshift({ ...copy, q }); }
    left = r6(left - q);
  }
  return out;
}

// Ombordagi shu molning haqiqiy tannarx qiymati.
export function layersValue(p) {
  const q = num(p?.quantity);
  if (Array.isArray(p?.cost_layers) && Math.abs(piecesQty(p.cost_layers) - Math.max(0, q)) < 1e-3) return q > 0 ? piecesValue(p.cost_layers) : q * costOf(p);
  return q * costOf(p);
}
export const avgCost = (p) => (num(p?.quantity) > EPS ? layersValue(p) / num(p.quantity) : costOf(p));
// Hozir sotilsa, qaysi tannarxdan ketadi (eng eski partiya).
export const nextCost = (p) => (p?.cost_layers?.length ? num(p.cost_layers[0].c) : costOf(p));
// `qty` ta sotilsa tannarxi qancha bo'lishi (hech narsa o'zgarmaydi).
export function quoteCost(p, qty) {
  const pieces = headPieces(p?.cost_layers, qty);
  return piecesValue(pieces) + Math.max(0, num(qty) - piecesQty(pieces)) * costOf(p);
}

// Mahsulot oynasida tannarx tuzatildi: faqat oxirgi partiya to'g'rilanadi,
// eskilari o'z tannarxida qoladi.
export function recostNewest(p, oldCost, newCost, usd = null) {
  if (!Array.isArray(p.cost_layers) || Math.abs(num(oldCost) - num(newCost)) < 0.005) return;
  const last = p.cost_layers[p.cost_layers.length - 1];
  if (last && (p.cost_layers.length === 1 || Math.abs(num(last.c) - num(oldCost)) < 1)) setCost(last, newCost, usd);
}

export function setCost(layer, cost, usd = null) {
  layer.c = num(cost);
  if (num(usd) > 0) layer.usd = num(usd);
  else delete layer.usd;
}

// Dollar kursi o'zgardi: dollardagi har partiya o'z dollar narxidan.
export function rerateLayers(p, rate) {
  for (const l of p.cost_layers || []) if (num(l.usd) > 0) l.c = Math.round(l.usd * rate);
}

// Kirim bekor qilindi: oxirgi tannarx — qolgan eng yangi partiyaniki.
export function costFromNewest(p) {
  const last = p.cost_layers?.[p.cost_layers.length - 1];
  if (!last || Math.abs(num(last.c) - costOf(p)) < 0.005) return;
  p.costPrice = last.c;
  p.purchase_price = last.c;
  p.cost_currency = num(last.usd) > 0 ? 'USD' : 'UZS';
  p.cost_usd = num(last.usd) > 0 ? last.usd : null;
}
