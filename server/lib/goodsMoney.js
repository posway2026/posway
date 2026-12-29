// ---------------------------------------------------------------------
// (2026-12-23) YUK PULI: ikkita daftar.
//
// 1) SAFAR — yukka olib ketilgan pul. O'zi kassadan hech narsa AYIRMAYDI:
//    qaysi kirimlarga ketgani belgilanadi (kirim odatdagidek yozilgan va
//    kassadan bir marta ayrilgan). Qolgani qayerga ketgani aytilishi shart:
//      qaytdi    — kassaga qaytdi, yozuv yo'q;
//      xarajat   — yo'l, tushlik... → kassa harakati (kassa va foydadan);
//      qarz      — ta'minotchining eski qarzi → to'lov (kassa va qarzdan);
//      avans     — oldindan to'lov daftariga;
//      xodim     — xodim o'ziga oldi → kassa harakati (xodim nomida);
//      topilmadi — sababi bilan, faqat egasi → kassa tuzatish;
//      bor       — oldin yozilgan kassa harakati (ikkinchi marta yozilmaydi);
//      ozidan    — xodim o'z cho'ntagidan qo'shgan, unga qaytarish kerak.
//    Naqd va karta alohida: ikkalasida ham farq 0 bo'lmaguncha yopilmaydi.
//
// 2) OLDINDAN TO'LOV — yuk kelmasdan berilgan pul. Eslatma: kassa, qarz va
//    foydaga tegmaydi. Yuk naqd/karta bilan kirim qilinganda kassadan
//    ayriladi va shu to'lovga ulanadi.
//
// Shu sabab kassadan chiqib, hali kirim qilinmagan pul Posway kassasida
// turadi: moneyAway() uni tortma hisobidan (kassa yopish) chiqarib ko'rsatadi.
// ---------------------------------------------------------------------
import { noteStaffLimit } from './limits.js';
import { nextId } from '../db/store.js';
import { STAFF_CATEGORY } from './cashbook.js';
import { supplierBalance } from './supplierReturns.js';

const num = (v) => Math.max(0, Math.round(Number(v) || 0));
const arr = (v) => (Array.isArray(v) ? v : []);
const ref = (v) => String(v ?? '');
const M = ['naqd', 'karta'];
const som = (n) => `${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`;

export const EXPENSES = ["Yo'l xarajati", 'Yuk tashish', 'Tushlik', 'Boshqa kunlik xarajat'];

const trips = (data) => { if (!Array.isArray(data.goods_trips)) data.goods_trips = []; return data.goods_trips; };
const advances = (data) => { if (!Array.isArray(data.supplier_advances)) data.supplier_advances = []; return data.supplier_advances; };

// ---------- Kirim hujjati (jonli: tahrirlansa ham to'g'ri) ----------
export function kirimDocs(data) {
  const map = new Map();
  for (const d of arr(data.supplier_debts)) {
    if (!d.product_id) continue; // eski qarz yozuvi — yuk emas
    const id = ref(d.kirim_document_id || `legacy-${d.id}`);
    if (!map.has(id)) map.set(id, { id, supplier_name: d.supplier_name, created_at: d.created_at, naqd: 0, karta: 0, nasiya: 0, items: [] });
    const x = map.get(id);
    x[M.includes(d.payment_type) ? d.payment_type : 'nasiya'] += Number(d.amount) || 0;
    const same = x.items.find((i) => i.product_id === d.product_id && i.unit_cost === d.unit_cost);
    if (same) { same.quantity += Number(d.quantity) || 0; same.amount += Number(d.amount) || 0; } else x.items.push({ product_id: d.product_id, name: d.product_name, quantity: Number(d.quantity) || 0, unit_cost: Number(d.unit_cost) || 0, amount: Number(d.amount) || 0 });
  }
  for (const x of map.values()) for (const k of ['naqd', 'karta', 'nasiya']) x[k] = Math.round(x[k]);
  return map;
}

// ---------- Oldindan to'lov ----------
// Kirim o'chirilgan yoki kamaytirilgan bo'lsa — ulangan summa ham shuncha.
function advanceUses(a, docs) {
  return arr(a.uses).map((u) => {
    const d = docs.get(ref(u.doc));
    return d ? { ...u, naqd: Math.min(num(u.naqd), d.naqd), karta: Math.min(num(u.karta), d.karta), doc_info: d } : null;
  }).filter(Boolean);
}
export function advanceLeft(a, docs) {
  const uses = advanceUses(a, docs);
  const out = {};
  for (const m of M) out[m] = Math.max(0, num(a[m]) - uses.reduce((s, u) => s + u[m], 0) - arr(a.refunds).reduce((s, r) => s + num(r[m]), 0));
  return out;
}
const usedByAdvances = (data, docs, docId) => advances(data).filter((a) => !a.cancelled).reduce((s, a) => {
  for (const u of advanceUses(a, docs)) if (ref(u.doc) === ref(docId)) { s.naqd += u.naqd; s.karta += u.karta; }
  return s;
}, { naqd: 0, karta: 0 });

// ---------- Safar ----------
function lineAmount(data, l) {
  if (l.kind === 'xarajat' || l.kind === 'xodim' || l.kind === 'bor') {
    const m = arr(data.cash_movements).find((x) => x.id === l.ref);
    return m ? { method: m.payment_method === 'karta' ? 'karta' : 'naqd', amount: num(m.amount), text: [m.category, m.employee, m.description].filter(Boolean).join(' — ') } : null;
  }
  if (l.kind === 'qarz') {
    const p = arr(data.supplier_debt_payments).find((x) => x.id === l.ref && !x.cancelled);
    return p ? { method: p.payment_method, amount: num(p.amount), text: p.supplier_name } : null;
  }
  if (l.kind === 'avans') {
    const a = advances(data).find((x) => x.id === l.ref && !x.cancelled);
    return a ? { method: l.method, amount: num(a[l.method]), text: a.supplier_name } : null;
  }
  return { method: l.method, amount: num(l.amount), text: l.note || '' };
}

export function tripView(data, t, docs = kirimDocs(data)) {
  const spent = { naqd: 0, karta: 0 };
  const kirims = [];
  for (const id of arr(t.kirims)) {
    const d = docs.get(ref(id));
    if (!d) continue; // kirim o'chirilgan
    const adv = usedByAdvances(data, docs, id);
    const own = { naqd: Math.max(0, d.naqd - adv.naqd), karta: Math.max(0, d.karta - adv.karta) };
    for (const m of M) spent[m] += own[m];
    kirims.push({ ...d, pay: own, advance: adv });
  }
  const own = { naqd: 0, karta: 0 };
  const lines = [];
  for (const l of arr(t.lines)) {
    const x = lineAmount(data, l);
    if (!x) continue; // bog'langan yozuv o'chirilgan
    if (l.kind === 'ozidan') own[x.method] += x.amount;
    else spent[x.method] += x.amount;
    lines.push({ ...l, ...x });
  }
  const diff = {};
  for (const m of M) diff[m] = num(t[m]) + own[m] - spent[m];
  return { ...t, kirims, lines, spent, own, diff, ok: diff.naqd === 0 && diff.karta === 0 };
}

// Kassadan chiqqan, lekin Posway'da hali kassada turgan pul.
export function moneyAway(data) {
  const docs = kirimDocs(data);
  const away = { naqd: 0, karta: 0, trips: { naqd: 0, karta: 0 }, advances: { naqd: 0, karta: 0 } };
  for (const t of trips(data)) {
    if (t.cancelled) continue;
    const v = tripView(data, t, docs);
    // Xodim o'zidan qo'shgan va hali qaytarilmagan pul tortmada turadi.
    for (const m of M) away.trips[m] += v.diff[m] - v.lines.filter((l) => l.kind === 'ozidan' && !l.repaid && l.method === m).reduce((s, l) => s + l.amount, 0);
  }
  for (const a of advances(data)) if (!a.cancelled) { const left = advanceLeft(a, docs); for (const m of M) away.advances[m] += left[m]; }
  for (const m of M) away[m] = away.trips[m] + away.advances[m];
  return away;
}

const names = (data) => [...new Set([...arr(data.users).filter((u) => u.active !== false).map((u) => u.full_name), ...arr(data.cash_movements).map((m) => m.employee)].map((x) => String(x || '').trim()).filter(Boolean))];
const taken = (data, docId, not) => trips(data).find((t) => !t.cancelled && t !== not && arr(t.kirims).some((k) => ref(k) === ref(docId)));
const log = (t, by, text) => { t.log = [...arr(t.log), { at: new Date().toISOString(), by: by || "Noma'lum", text }]; };

export function advanceView(data, a, docs = kirimDocs(data)) {
  const left = advanceLeft(a, docs);
  const total = left.naqd + left.karta;
  const today = new Date(Date.now() + 5 * 36e5).toISOString().slice(0, 10);
  const day = new Date(Date.parse(a.given_at) + 5 * 36e5).toISOString().slice(0, 10);
  return {
    ...a, uses: advanceUses(a, docs), left, left_total: total,
    status: a.cancelled ? 'bekor' : total === 0 ? 'yopildi' : 'ochiq',
    days: Math.round((Date.parse(today) - Date.parse(day)) / 864e5),
    late: !a.cancelled && total > 0 && a.expect_date && a.expect_date <= today ? Math.round((Date.parse(today) - Date.parse(a.expect_date)) / 864e5) : null,
  };
}

export function overview(data) {
  const docs = kirimDocs(data);
  const byNew = (a, b) => b.id - a.id;
  const since = Date.now() - 45 * 864e5;
  return {
    trips: trips(data).filter((t) => !t.cancelled).sort(byNew).map((t) => tripView(data, t, docs)),
    advances: advances(data).filter((a) => !a.cancelled).sort(byNew).map((a) => advanceView(data, a, docs)),
    // Belgilash uchun: oxirgi 45 kundagi, hali safarga yozilmagan kirimlar.
    free_kirims: [...docs.values()].filter((d) => Date.parse(d.created_at) >= since && !taken(data, d.id)).map((d) => ({ ...d, advance: usedByAdvances(data, docs, d.id) })).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)),
    // Oldindan to'lovga ulash uchun: safarga yozilgani ham bo'lishi mumkin.
    all_kirims: [...docs.values()].filter((d) => Date.parse(d.created_at) >= since).map((d) => ({ ...d, advance: usedByAdvances(data, docs, d.id) })).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)),
    // Safar pulidan bo'lishi mumkin, oldin yozilgan xarajatlar.
    free_expenses: arr(data.cash_movements).filter((m) => !m.is_inventory && !m.trip_id && !m.wallet && m.category !== 'Mijozga pul qaytarish' && Date.parse(m.created_at) >= since && !trips(data).some((t) => !t.cancelled && arr(t.lines).some((l) => l.kind === 'bor' && l.ref === m.id)))
      .map((m) => ({ id: m.id, amount: num(m.amount), method: m.payment_method === 'karta' ? 'karta' : 'naqd', text: [m.category, m.employee, m.description].filter(Boolean).join(' — '), at: m.date_time })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
    people: names(data), expenses: EXPENSES, away: moneyAway(data),
  };
}

export function createTrip(data, b, user) {
  const naqd = num(b.naqd); const karta = num(b.karta);
  const who = String(b.taken_by || '').trim().slice(0, 60);
  if (!who) return { error: 'Pulni kim olganini yozing' };
  if (naqd + karta <= 0) return { error: 'Qancha pul olinganini yozing' };
  const now = new Date().toISOString();
  const t = { id: nextId(data, 'goods_trips'), taken_by: who, naqd, karta, to: String(b.to || '').trim().slice(0, 100), note: String(b.note || '').trim().slice(0, 300), taken_at: now, created_by: user?.full_name || '', status: 'ochiq', kirims: [], lines: [], log: [] };
  log(t, user?.full_name, `Olib ketildi: naqd ${som(naqd)}, karta ${som(karta)}`);
  trips(data).push(t);
  return { trip: t };
}

export const findTrip = (data, id) => trips(data).find((t) => t.id === Number(id) && !t.cancelled) || null;
export const findAdvance = (data, id) => advances(data).find((a) => a.id === Number(id) && !a.cancelled) || null;
const OPEN = "Bu hisob yopilgan. O'zgartirish uchun do'kon egasi qayta ochadi";

export function editTrip(data, t, b, user) {
  if (t.status !== 'ochiq') return { error: OPEN };
  const naqd = num(b.naqd); const karta = num(b.karta);
  if (naqd + karta <= 0) return { error: 'Qancha pul olinganini yozing' };
  if (naqd !== t.naqd || karta !== t.karta) log(t, user?.full_name, `Summa o'zgardi: naqd ${som(t.naqd)} → ${som(naqd)}, karta ${som(t.karta)} → ${som(karta)}`);
  Object.assign(t, { naqd, karta, taken_by: String(b.taken_by || '').trim().slice(0, 60) || t.taken_by, to: String(b.to ?? t.to).trim().slice(0, 100), note: String(b.note ?? t.note).trim().slice(0, 300) });
  return { trip: t };
}

export function linkKirim(data, t, docId, on, user) {
  if (t.status !== 'ochiq') return { error: OPEN };
  const docs = kirimDocs(data);
  if (!on) { t.kirims = t.kirims.filter((k) => ref(k) !== ref(docId)); log(t, user?.full_name, 'Kirim belgisi olindi'); return { trip: t }; }
  const d = docs.get(ref(docId));
  if (!d) return { error: 'Kirim topilmadi' };
  const other = taken(data, docId, t);
  if (other) return { error: `Bu kirim №${other.id} safarga yozilgan` };
  if (!t.kirims.some((k) => ref(k) === ref(docId))) { t.kirims.push(ref(docId)); log(t, user?.full_name, `Kirim: ${d.supplier_name}, naqd ${som(d.naqd)}, karta ${som(d.karta)}`); }
  return { trip: t };
}

export function addLine(data, t, b, user, can) {
  if (t.status !== 'ochiq') return { error: OPEN };
  const kind = String(b.kind || '');
  const method = b.method === 'karta' ? 'karta' : 'naqd';
  let amount = num(b.amount);
  const note = String(b.note || '').trim().slice(0, 300);
  const by = user?.full_name || "Noma'lum";
  const now = new Date().toISOString();
  const line = { id: (Math.max(0, ...t.lines.map((l) => l.id)) || 0) + 1, kind, method, note, by, at: now };
  const tag = `🚚 Safar №${t.id}`;
  if (kind === 'bor') {
    const m = arr(data.cash_movements).find((x) => x.id === Number(b.ref) && !x.is_inventory && !x.trip_id);
    if (!m) return { error: 'Xarajat topilmadi' };
    if (trips(data).some((x) => !x.cancelled && x.lines.some((l) => l.kind === 'bor' && l.ref === m.id))) return { error: 'Bu xarajat boshqa safarga yozilgan' };
    line.ref = m.id; line.method = m.payment_method === 'karta' ? 'karta' : 'naqd'; amount = num(m.amount);
  } else {
    if (amount <= 0) return { error: 'Summani yozing' };
    const cash = (category, employee) => {
      const id = nextId(data, 'cash_movements');
      if (!Array.isArray(data.cash_movements)) data.cash_movements = [];
      data.cash_movements.push({ id, amount, category, employee, description: [tag, note].filter(Boolean).join(': '), recorded_by: by, date_time: now, created_at: now, updated_at: now, payment_method: method, is_inventory: false, trip_id: t.id });
      noteStaffLimit(data, data.cash_movements.at(-1), by);
      return id;
    };
    if (kind === 'xarajat') {
      const category = EXPENSES.includes(b.category) ? b.category : EXPENSES[3];
      if (category === EXPENSES[3] && !note) return { error: 'Nimaga ishlatilganini yozing' };
      line.ref = cash(category, '');
    } else if (kind === 'xodim') {
      const who = String(b.employee || t.taken_by).trim().slice(0, 60);
      line.ref = cash(STAFF_CATEGORY, names(data).find((n) => n.toLowerCase() === who.toLowerCase()) || who);
    } else if (kind === 'qarz') {
      if (!can('taminotchi_tolov')) return { error: "Ta'minotchiga to'lashga ruxsatingiz yo'q" };
      const name = String(b.supplier_name || '').trim();
      const debt = Math.round(supplierBalance(data, name));
      if (!(debt > 0)) return { error: `«${name}»ga qarzimiz yo'q. Yangi mahsulot uchun bo'lsa — «Oldindan to'lov»ni tanlang` };
      if (amount > debt) return { error: `«${name}»ga qarzimiz ${som(debt)}. Ortig'ini «Oldindan to'lov» qilib yozing` };
      if (!Array.isArray(data.supplier_debt_payments)) data.supplier_debt_payments = [];
      line.ref = nextId(data, 'supplier_debt_payments');
      data.supplier_debt_payments.push({ id: line.ref, supplier_name: name, amount, note: [tag, note].filter(Boolean).join(': '), payment_method: method, cancelled: false, trip_id: t.id, created_at: now });
    } else if (kind === 'avans') {
      const r = createAdvance(data, { supplier_name: b.supplier_name, [method]: amount, goods: note, expect_date: b.expect_date }, user, t.id);
      if (r.error) return r;
      line.ref = r.advance.id;
    } else if (kind === 'topilmadi') {
      if (user?.role !== 'admin') return { error: "«Topilmadi»ni faqat do'kon egasi yozadi" };
      if (!note) return { error: 'Sababini yozing' };
      if (!Array.isArray(data.cash_adjustments)) data.cash_adjustments = [];
      line.ref = nextId(data, 'cash_adjustments');
      data.cash_adjustments.push({ id: line.ref, kind: 'tuzatish', method, amount: -amount, expected_before: amount, actual: 0, note: `${tag}: topilmadi — ${note}`, cash_close_id: null, trip_id: t.id, created_by: by, created_at: now });
      line.amount = amount;
    } else if (kind === 'qaytdi') line.amount = amount;
    else if (kind === 'ozidan') { line.amount = amount; line.repaid = false; } else return { error: 'Qayerga ketganini tanlang' };
  }
  t.lines.push(line);
  log(t, by, `${KIND[kind]}: ${som(amount)} (${line.method})${note ? ` — ${note}` : ''}`);
  return { trip: t };
}
const KIND = { qaytdi: 'Kassaga qaytdi', xarajat: 'Xarajat', qarz: "Ta'minotchi qarzi", avans: "Oldindan to'lov", xodim: "Xodim o'ziga oldi", topilmadi: 'Topilmadi', bor: 'Oldin yozilgan xarajat', ozidan: "Xodim o'zidan qo'shdi" };

// Xato yozilgan qator: u yaratgan yozuv ham birga olib tashlanadi.
export function removeLine(data, t, lineId, user) {
  if (t.status !== 'ochiq') return { error: OPEN };
  const l = t.lines.find((x) => x.id === Number(lineId));
  if (!l) return { error: 'Yozuv topilmadi' };
  if (l.kind === 'topilmadi' && user?.role !== 'admin') return { error: "«Topilmadi»ni faqat do'kon egasi o'chiradi" };
  if (l.kind === 'xarajat' || l.kind === 'xodim') data.cash_movements = arr(data.cash_movements).filter((m) => m.id !== l.ref);
  if (l.kind === 'topilmadi') data.cash_adjustments = arr(data.cash_adjustments).filter((m) => m.id !== l.ref);
  if (l.kind === 'qarz') { const p = arr(data.supplier_debt_payments).find((x) => x.id === l.ref); if (p) { p.cancelled = true; p.cancelled_at = new Date().toISOString(); } }
  if (l.kind === 'avans') {
    const a = findAdvance(data, l.ref);
    if (a && (arr(a.uses).length || arr(a.refunds).length)) return { error: "Bu oldindan to'lovga mahsulot ulangan. Avval uni ajrating" };
    if (a) a.cancelled = true;
  }
  t.lines = t.lines.filter((x) => x !== l);
  log(t, user?.full_name, `O'chirildi: ${KIND[l.kind]}`);
  return { trip: t };
}

export function repayOwn(t, lineId, user) {
  const l = t.lines.find((x) => x.id === Number(lineId) && x.kind === 'ozidan');
  if (!l) return { error: 'Yozuv topilmadi' };
  l.repaid = !l.repaid;
  log(t, user?.full_name, l.repaid ? `Xodimga qaytarildi: ${som(l.amount)}` : 'Qaytarildi belgisi olindi');
  return { trip: t };
}

export function closeTrip(data, t, user) {
  if (t.status !== 'ochiq') return { error: OPEN };
  const v = tripView(data, t);
  if (!v.ok) {
    const say = M.filter((m) => v.diff[m] !== 0).map((m) => `${m}da ${som(Math.abs(v.diff[m]))} ${v.diff[m] > 0 ? "qayerga ketgani yozilmagan" : 'ortiqcha yozilgan'}`);
    return { error: `Hali yopilmaydi: ${say.join(', ')}` };
  }
  t.status = 'yopildi'; t.closed_at = new Date().toISOString(); t.closed_by = user?.full_name || '';
  log(t, user?.full_name, 'Hisob yopildi, farq 0');
  return { trip: t };
}
export function reopenTrip(t, user) {
  t.status = 'ochiq'; log(t, user?.full_name, 'Qayta ochildi');
  return { trip: t };
}
export function cancelTrip(t, user) {
  if (t.lines.length || t.kirims.length) return { error: 'Avval ichidagi yozuvlarni olib tashlang' };
  t.cancelled = true; log(t, user?.full_name, "O'chirildi");
  return { ok: true };
}

export function createAdvance(data, b, user, tripId = null) {
  const supplier_name = String(b.supplier_name || '').trim().slice(0, 80);
  const naqd = num(b.naqd); const karta = num(b.karta);
  if (!supplier_name) return { error: "Kimga to'langanini yozing" };
  if (naqd + karta <= 0) return { error: 'Summani yozing' };
  if (b.expect_date && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.expect_date))) return { error: "Kelish kuni noto'g'ri" };
  const a = {
    id: nextId(data, 'supplier_advances'), supplier_name, naqd, karta, goods: String(b.goods || '').trim().slice(0, 300), expect_date: b.expect_date || '',
    given_at: b.given_at && /^\d{4}-\d{2}-\d{2}$/.test(String(b.given_at)) ? new Date(`${b.given_at}T12:00:00+05:00`).toISOString() : new Date().toISOString(),
    created_by: user?.full_name || '', created_at: new Date().toISOString(), uses: [], refunds: [], trip_id: tripId,
  };
  advances(data).push(a);
  return { advance: a };
}

export function editAdvance(data, a, b) {
  const docs = kirimDocs(data);
  const gone = advanceUses(a, docs).concat(arr(a.refunds)).reduce((s, u) => ({ naqd: s.naqd + num(u.naqd), karta: s.karta + num(u.karta) }), { naqd: 0, karta: 0 });
  const naqd = b.naqd === undefined ? a.naqd : num(b.naqd); const karta = b.karta === undefined ? a.karta : num(b.karta);
  if (naqd + karta <= 0) return { error: 'Summani yozing' };
  if (naqd < gone.naqd || karta < gone.karta) return { error: `Shu to'lovdan ${som(gone.naqd + gone.karta)} allaqachon ishlatilgan` };
  if (a.trip_id && (naqd !== a.naqd || karta !== a.karta)) return { error: `Bu to'lov №${a.trip_id} safardan yozilgan, summasi o'sha yerda o'zgaradi` };
  if (b.expect_date && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.expect_date))) return { error: "Kelish kuni noto'g'ri" };
  if (b.expect_date !== undefined && b.expect_date !== a.expect_date) a.noticed = '';
  Object.assign(a, { naqd, karta, expect_date: b.expect_date ?? a.expect_date, goods: String(b.goods ?? a.goods).trim().slice(0, 300) });
  return { advance: a };
}

// Yuk keldi: kirimdagi naqd/karta qismi shu to'lovdan yopiladi.
export function useAdvance(data, a, docId, user) {
  const docs = kirimDocs(data);
  const d = docs.get(ref(docId));
  if (!d) return { error: 'Kirim topilmadi' };
  if (arr(a.uses).some((u) => ref(u.doc) === ref(docId))) return { error: 'Bu kirim allaqachon ulangan' };
  const t = taken(data, docId);
  const left = advanceLeft(a, docs); const other = usedByAdvances(data, docs, docId);
  const use = {};
  for (const m of M) use[m] = Math.min(left[m], Math.max(0, d[m] - other[m]));
  if (use.naqd + use.karta <= 0) return { error: d.naqd + d.karta > 0 ? "To'lov turi mos kelmadi: oldindan naqd berilgan bo'lsa, kirim ham naqd bo'lishi kerak" : "Bu kirim nasiyaga yozilgan. Oldindan to'langan qismini naqd/karta qilib yozing" };
  if (t && t.status !== 'ochiq') return { error: `Bu kirim yopilgan №${t.id} safarda. Avval uni qayta oching` };
  a.uses.push({ doc: ref(docId), ...use, at: new Date().toISOString(), by: user?.full_name || '' });
  return { advance: a, use };
}
export function unuseAdvance(a, docId) { a.uses = arr(a.uses).filter((u) => ref(u.doc) !== ref(docId)); return { advance: a }; }
export function refundAdvance(data, a, b, user) {
  const left = advanceLeft(a, kirimDocs(data));
  const naqd = num(b.naqd); const karta = num(b.karta);
  if (naqd + karta <= 0) return { error: 'Qancha qaytganini yozing' };
  if (naqd > left.naqd || karta > left.karta) return { error: `Ko'pi bilan naqd ${som(left.naqd)}, karta ${som(left.karta)}` };
  a.refunds.push({ naqd, karta, at: new Date().toISOString(), by: user?.full_name || '' });
  return { advance: a };
}
export function cancelAdvance(a) {
  if (a.trip_id) return { error: `Bu to'lov №${a.trip_id} safardan yozilgan, o'sha yerdan o'chiring` };
  if (arr(a.uses).length || arr(a.refunds).length) return { error: "Bu to'lov ishlatilgan. Avval ulangan mahsulotni ajrating" };
  a.cancelled = true;
  return { ok: true };
}

// Bot eslatmasi: kelish kuni yetgan (keyin har 2 kunda) yoki kuni aytilmagan,
// lekin 7 kundan oshgan (har 7 kunda). Ochiq safar — 1 kundan keyin, har kuni.
export function goodsNotices(data, today) {
  const docs = kirimDocs(data);
  const gap = (d) => (d ? Math.round((Date.parse(today) - Date.parse(d)) / 864e5) : 999);
  const out = [];
  for (const a of advances(data)) {
    const v = advanceView(data, a, docs);
    if (v.status !== 'ochiq') continue;
    if (v.late !== null ? gap(a.noticed) < 2 : a.expect_date || v.days < 7 || gap(a.noticed) < 7) continue;
    out.push({ rec: a, text: `⏳ ${a.supplier_name}: oldindan to'langan ${som(v.left_total)}\n${a.goods ? `Yuk: ${a.goods}\n` : ''}Berilganiga ${v.days} kun bo'ldi${v.late > 0 ? `, kelish kunidan ${v.late} kun o'tdi` : v.late === 0 ? ', bugun kelishi kerak edi' : ''}.` });
  }
  for (const t of trips(data)) {
    if (t.cancelled || t.status !== 'ochiq' || Date.now() - Date.parse(t.taken_at) < 864e5 || gap(t.noticed) < 1) continue;
    const v = tripView(data, t, docs);
    out.push({ rec: t, text: `🚚 Safar №${t.id} hali yopilmagan: ${t.taken_by}, ${som(t.naqd + t.karta)}\nQayerga ketgani yozilmagan: ${som(Math.max(0, v.diff.naqd) + Math.max(0, v.diff.karta))}` });
  }
  return out;
}
