import { Router } from 'express';
import { readData, writeData, nextId } from '../db/store.js';
import { authRequired, roleRequired, permRequired, ensurePerm, ensureDateAllowed } from '../middleware/auth.js';
import { logStockMovement } from '../lib/stockMovements.js';
import { avgCost } from '../lib/costLayers.js';
import { activeLocations, findLocation, getStock, addStock, roundQty, saleLocationId, wrongDona } from '../lib/locations.js';

// ---------------------------------------------------------------------
// JOYLAR (DO'KON / OMBOR) VA ULAR ORASIDA KO'CHIRISH
//
// Ko'chirish jami qoldiqni O'ZGARTIRMAYDI — mol bir joydan ayirilib,
// boshqasiga qo'shiladi. Har bir ko'chirish bitta hujjat
// (stock_transfers) sifatida saqlanadi va har bir mahsulot uchun
// harakatlar jurnaliga IKKI yozuv tushadi: "qayerdan" (−) va "qayerga" (+),
// shunda har bir joyning tarixi o'zi alohida to'liq bo'ladi.
// ---------------------------------------------------------------------

const router = Router();

const VALID_TYPES = ['dokon', 'ombor'];

function locationSummary(data, loc) {
  let productCount = 0;
  let units = 0;
  let costValue = 0;
  for (const p of data.products || []) {
    if (p.is_deleted) continue;
    const q = getStock(p, loc.id);
    if (q <= 0) continue;
    productCount += 1;
    units += q;
    costValue += q * avgCost(p);
  }
  return { ...loc, product_count: productCount, total_units: roundQty(units), cost_value: Math.round(costValue) };
}

router.get('/', authRequired, (req, res) => {
  const data = readData();
  const includeArchived = !!req.query.includeArchived;
  const rows = (data.locations || []).filter((l) => includeArchived || !l.is_archived);
  res.json({
    sale_location_id: saleLocationId(data),
    locations: rows.map((l) => locationSummary(data, l)),
  });
});

router.post('/', authRequired, roleRequired('admin'), (req, res) => {
  const name = String(req.body?.name || '').trim();
  const type = VALID_TYPES.includes(req.body?.type) ? req.body.type : 'ombor';
  if (!name) return res.status(400).json({ error: 'Joy nomini kiriting' });
  const data = readData();
  if ((data.locations || []).some((l) => !l.is_archived && l.name.toLowerCase() === name.toLowerCase())) {
    return res.status(400).json({ error: 'Bu nomli joy allaqachon bor' });
  }
  const id = nextId(data, 'locations');
  data.locations.push({ id, name, type, is_archived: false, created_at: new Date().toISOString() });
  writeData(data);
  res.json({ success: true, id });
});

router.put('/:id', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  const loc = findLocation(data, req.params.id);
  if (!loc) return res.status(404).json({ error: 'Joy topilmadi' });

  if (req.body?.name !== undefined) {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Joy nomini kiriting' });
    if ((data.locations || []).some((l) => l.id !== loc.id && !l.is_archived && l.name.toLowerCase() === name.toLowerCase())) {
      return res.status(400).json({ error: 'Bu nomli joy allaqachon bor' });
    }
    loc.name = name;
  }

  if (req.body?.is_archived !== undefined) {
    const archive = !!req.body.is_archived;
    if (archive) {
      // Ichida mol turgan joyni yopib bo'lmaydi — aks holda o'sha qoldiq
      // "ko'rinmas" bo'lib qoladi. Avval hammasini boshqa joyga ko'chirish kerak.
      const withStock = (data.products || []).filter((p) => !p.is_deleted && getStock(p, loc.id) > 0);
      if (withStock.length > 0) {
        return res.status(400).json({ error: `"${loc.name}"da hali ${withStock.length} xil mahsulot bor — avval ularni boshqa joyga ko'chiring` });
      }
      const shopsLeft = activeLocations(data).filter((l) => l.id !== loc.id && l.type === 'dokon');
      if (loc.type === 'dokon' && shopsLeft.length === 0) {
        return res.status(400).json({ error: "Kamida bitta faol do'kon qolishi kerak (kassa shundan sotadi)" });
      }
    }
    loc.is_archived = archive;
  }

  writeData(data);
  res.json({ success: true });
});

// Ko'chirish: { from_location_id, to_location_id, items: [{ product_id, quantity }], note }
router.post('/transfer', authRequired, permRequired('kochirish'), (req, res) => {
  const data = readData();
  const { from_location_id, to_location_id, items, note } = req.body || {};
  const from = findLocation(data, from_location_id);
  const to = findLocation(data, to_location_id);
  if (!from || from.is_archived) return res.status(400).json({ error: "Qayerdan — joy noto'g'ri tanlangan" });
  if (!to || to.is_archived) return res.status(400).json({ error: "Qayerga — joy noto'g'ri tanlangan" });
  if (from.id === to.id) return res.status(400).json({ error: "Qayerdan va qayerga bir xil bo'lishi mumkin emas" });
  if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'Kamida bitta mahsulot tanlang' });

  // Avval HAMMASINI tekshiramiz (hech narsa o'zgartirmasdan); bir mahsulot
  // ikki qatorda kelsa — jamlab tekshiriladi.
  const needed = {};
  for (const it of items) {
    const p = (data.products || []).find((pp) => pp.id == it.product_id && !pp.is_deleted);
    if (!p) return res.status(400).json({ error: `Mahsulot topilmadi (ID: ${it.product_id})` });
    const q = roundQty(it.quantity);
    if (!(q > 0)) return res.status(400).json({ error: `"${p.name}" miqdori noto'g'ri` });
    if (wrongDona(p.unit, q)) return res.status(400).json({ error: `"${p.name}": dona butun son bo'lishi kerak` });
    needed[p.id] = roundQty((needed[p.id] || 0) + q);
  }
  for (const [pid, q] of Object.entries(needed)) {
    const p = data.products.find((pp) => pp.id == pid);
    const have = getStock(p, from.id);
    if (have + 1e-6 < q) {
      return res.status(400).json({ error: `"${p.name}": ${from.name}da faqat ${have} bor, ${q} ko'chirib bo'lmaydi` });
    }
  }

  const now = new Date().toISOString();
  const transferId = nextId(data, 'stock_transfers');
  const lines = [];
  for (const [pid, q] of Object.entries(needed)) {
    const p = data.products.find((pp) => pp.id == pid);
    addStock(p, from.id, -q, { move: true });
    logStockMovement(data, {
      product_id: p.id,
      product_name: p.name,
      type: 'kochirish',
      location_id: from.id,
      quantity_delta: -q,
      source_type: 'transfer',
      source_id: transferId,
      performed_by: req.user?.full_name,
      note: `${from.name}dan ${to.name}ga${note ? ` (${note})` : ''}`,
      created_at: now,
    });
    addStock(p, to.id, q, { move: true });
    logStockMovement(data, {
      product_id: p.id,
      product_name: p.name,
      type: 'kochirish',
      location_id: to.id,
      quantity_delta: q,
      source_type: 'transfer',
      source_id: transferId,
      performed_by: req.user?.full_name,
      note: `${from.name}dan ${to.name}ga${note ? ` (${note})` : ''}`,
      created_at: now,
    });
    p.updated_at = now;
    lines.push({ product_id: p.id, product_name: p.name, unit: p.unit || 'dona', quantity: q });
  }

  data.stock_transfers.push({
    id: transferId,
    from_location_id: from.id,
    from_location_name: from.name,
    to_location_id: to.id,
    to_location_name: to.name,
    items: lines,
    note: note || '',
    created_by: req.user?.full_name || "Noma'lum",
    created_at: now,
  });

  writeData(data);
  res.json({ success: true, id: transferId });
});

router.get('/transfers', authRequired, (req, res) => {
  const data = readData();
  const rows = [...(data.stock_transfers || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  res.json(rows.slice(0, 300));
});

export default router;
