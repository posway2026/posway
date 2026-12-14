import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { printBarcodeLabel, downloadBarcodeLabelPdf, buildBarcodeLabelData, LABEL_SIZE_MM } from '../lib/receipt.js';
import MoneyInput from '../components/MoneyInput.jsx';
import WarrantyInput, { warrantyPayload, productWarranty } from '../components/WarrantyInput.jsx';
import CostInput from '../components/CostInput.jsx';
import { useLocations, stockAt, defaultKirimLocationId, LocationPicker, StockBreakdown, TransferModal, LocationsModal } from '../components/Locations.jsx';
import { usePartTypes, partTypeMeta as partTypeMetaFrom, defaultPartTypeKey, PartTypeFilter } from '../lib/partTypes.jsx';
import { KitPartsEditor, RazborModal, emptyKitRow, kitRowsFromProduct } from '../components/KitEditor.jsx';
import ProductStats from '../components/ProductStats.jsx';
import { ListExportButtons } from '../lib/listExport.jsx';
import SupplierInput from '../components/SupplierInput.jsx';
import KirimLabelsModal from '../components/KirimLabelsModal.jsx';
import KirimCostHint, { confirmBigCostChanges } from '../components/KirimCostHint.jsx';
import { loadDraft, clearDraft, useDraftAutosave, DRAFT_BANNER_STYLE } from '../lib/drafts.js';
import { lineFromAi, lineIsEmpty } from '../lib/aiKirim.js';
import TezKirimBox, { AiCandidatesHint, AiSalePriceRow } from '../components/TezKirimBox.jsx';

// (2026-12-10) Tugallanmagan ish qoralamalari (F2 → kassa → qaytish).
const DRAFT_FORM = 'product_form';
const DRAFT_KIRIM = 'product_kirim';
const DRAFT_BULK = 'bulk_kirim';
import { AdjustStockModal, LossesModal } from '../components/StockLossModals.jsx';

// (3/c) O'lchov birliklari — "dona" standart. Ikki xil rejim (dual_mode)
// yoqilganda mahsulot HAM "butun" holda (whole_label/whole_size/whole_price),
// HAM shu asosiy birlik bo'yicha (unit/sale_price) sotilishi mumkin —
// ikkalasi ham bitta umumiy qoldiqdan (asosiy birlikda) kamayadi.
const UNIT_OPTIONS = [
  { value: 'dona', label: 'Dona' },
  { value: 'kg', label: 'Kilogramm (kg)' },
  { value: 'gramm', label: 'Gramm' },
  { value: 'metr', label: 'Metr' },
  { value: 'litr', label: 'Litr' },
];

const empty = {
  name: '', brand: '', category: '', part_type: 'original', costPrice: 0, purchase_price: 0, sale_price: 0,
  quantity: 0, min_quantity: 2, car_models: '', payment_type: 'naqd', supplier_name: '', barcode: '',
  warranty_days: '1',
  cost_currency: 'UZS', cost_usd: '',
  unit: 'dona', dual_mode: false, whole_label: '', whole_size: '', whole_price: '',
};

function normalizeProduct(p = {}) {
  const costPrice = Number(p.costPrice ?? p.purchase_price ?? 0) || 0;
  return {
    ...p,
    costPrice,
    purchase_price: costPrice,
    cost_currency: p.cost_currency === 'USD' ? 'USD' : 'UZS',
    cost_usd: p.cost_usd ?? '',
    unit: p.unit || 'dona',
    dual_mode: !!p.dual_mode,
    whole_label: p.whole_label || '',
    whole_size: p.whole_size || '',
    whole_price: p.whole_price || '',
  };
}

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

// Mahsulot turlari (GM / OEM XITOY / B/U ...) endi Sozlamalardan keladi —
// pastda usePartTypes() orqali.

// Ikki xil rejimdagi mahsulot (masalan Korzinka: 1 komplekt = 2 dona)
// tannarxi KOMPLEKT bo'yicha kiritiladi va ko'rsatiladi; bazada esa doim
// 1 asosiy birlik (dona) tannarxi saqlanadi = komplekt tannarxi / soni.
function wholeFactor(p) {
  return p && p.dual_mode && Number(p.whole_size) > 0 ? Number(p.whole_size) : 1;
}
function round2(x) {
  return Math.round((Number(x) || 0) * 100) / 100;
}

// (42) Harakat turlari — mahsulot tarixida o'qish oson bo'lishi uchun.
// Kirim to'lov turlari. "Oldindan bor edi" — Posway'dan oldin do'konda
// bor bo'lgan tovar: kassaga ham, ta'minotchiga ham ta'sir qilmaydi.
const KIRIM_PAYMENT_OPTIONS = [
  { value: 'naqd', label: "💵 Naqd (kassadan ayiriladi)" },
  { value: 'karta', label: "💳 Karta (kassadan ayiriladi)" },
  { value: 'nasiya', label: "📒 Nasiya (ta'minotchiga qarz yoziladi)" },
  { value: 'boshlangich', label: "📦 Oldindan bor edi (to'lovsiz — kassaga ta'sir qilmaydi)" },
];

const MOVEMENT_LABELS = {
  kirim: { label: '📥 Kirim', color: 'green' },
  sotuv: { label: '🛒 Sotuv', color: 'red' },
  qaytarish: { label: '↩️ Qaytarish', color: 'orange' },
  hisobdan_chiqarish: { label: "🗑️ Hisobdan chiqarish", color: 'red' },
  tuzatish: { label: "✏️ Tuzatish", color: 'orange' },
  kirim_bekor: { label: '❌ Kirim bekor qilindi', color: 'red' },
  kochirish: { label: "⇄ Ko'chirish", color: 'blue' },
  birlashtirish: { label: "🔗 Bittasiga qo'shildi", color: 'blue' },
  razbor: { label: '🔧 Razbor', color: 'blue' },
  yaroqsiz: { label: '🗑️ Yaroqsiz (sanashda)', color: 'red' },
  yoqotildi: { label: "🔍 Yo'qolgan", color: 'red' },
  topildi: { label: '✅ Topildi', color: 'green' },
};

// Bugungi sana qurilma (Toshkent) vaqti bo'yicha — UTC emas.
function localTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function Products() {
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [editingId, setEditingId] = useState(null);
  const [showCostPrices, setShowCostPrices] = useState(false);
  const [kirimProduct, setKirimProduct] = useState(null);
  const [kirimForm, setKirimForm] = useState({ quantity: '', unit_cost: '', payment_type: 'naqd', supplier_name: '', note: '' });
  const [supplierNames, setSupplierNames] = useState([]);
  const [supplierRows, setSupplierRows] = useState([]);
  // (2026-09-23) "Yuk kirim qilish (AI)" — Ta'minotchilarga qarzim
  // sahifasidagi bilan bir xil, bir nechta mahsulotli va AI-yordamli kirim
  // hujjati, endi Mahsulotlar sahifasidan ham to'g'ridan-to'g'ri ochiladi
  // (ta'minotchi tanlash shart, chunki bu ham supplier-debts tarixiga yoziladi).
  const [bulkKirimModal, setBulkKirimModal] = useState(false);
  const [bulkKirimSupplier, setBulkKirimSupplier] = useState('');
  const [bulkDocDate, setBulkDocDate] = useState(() => localTodayStr());
  const [bulkDocNote, setBulkDocNote] = useState('');
  const [bulkKirimLines, setBulkKirimLines] = useState([]);
  const [bulkAiLoading, setBulkAiLoading] = useState(false);
  const [bulkAiError, setBulkAiError] = useState('');
  const [bulkPaymentMode, setBulkPaymentMode] = useState('naqd');
  const [bulkMixedOpen, setBulkMixedOpen] = useState(false);
  const [bulkMixedNaqd, setBulkMixedNaqd] = useState('');
  const [bulkMixedKarta, setBulkMixedKarta] = useState('');
  const [bulkMixedNasiya, setBulkMixedNasiya] = useState('');
  const [sortBy, setSortBy] = useState('created_desc');
  const [showLowStockOnly, setShowLowStockOnly] = useState(false);
  const [showStaleOnly, setShowStaleOnly] = useState(false);
  const [deleteModal, setDeleteModal] = useState(null);
  const [historyProduct, setHistoryProduct] = useState(null);
  const [historyRows, setHistoryRows] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  // (6) Shtrix-kod / narx yorlig'i chop etish oynasi.
  const [labelProduct, setLabelProduct] = useState(null);
  const [labelCopies, setLabelCopies] = useState(1);
  // Dollar kursi va kurs o'zgargandan keyin narxni ko'rib chiqish.
  const [usdRate, setUsdRate] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewPrices, setReviewPrices] = useState({});
  const [generatingBarcode, setGeneratingBarcode] = useState(false);
  const { user, can } = useAuth();
  // (35) Har bir tugma o'z ruxsati bilan ko'rinadi.
  const canEdit = can('mahsulot_tahrir');
  const canKirim = can('kirim');
  const canMove = can('kochirish');
  const canDelete = can('mahsulot_ochirish');
  const canSeeCost = can('hisobot') || canEdit;
  // Joylar (do'kon / ombor): kirim qayerga tushishi, ko'chirish, joy filtri.
  const { locations, saleLocationId, reload: reloadLocations } = useLocations();
  const [kirimLocationId, setKirimLocationId] = useState(null);
  const [bulkLocationId, setBulkLocationId] = useState(null);
  const [formLocationId, setFormLocationId] = useState(null);
  const [transferModal, setTransferModal] = useState(null); // { product } | null
  const [locationsModal, setLocationsModal] = useState(false);
  const [locationFilter, setLocationFilter] = useState('');
  // Turi bo'yicha filtr (GM / OEM XITOY / B/U) va razbor oynasi.
  const [typeFilter, setTypeFilter] = useState('');
  const [razborProduct, setRazborProduct] = useState(null);
  // (2026-12-10) Kirimdan keyin narx/etiketka; qoldiqni tuzatish; yo'qolganlar.
  const canAdjust = can('qoldiq_tuzatish');
  const [labelsDocId, setLabelsDocId] = useState(null);
  // (2026-12-14) Telefondan kelgan «do'konda bor yuk» (kutilayotgan kirim) va aytilgan sotish narxlari.
  const [bulkPending, setBulkPending] = useState(null);
  const [labelPrices, setLabelPrices] = useState(null);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [adjustProduct, setAdjustProduct] = useState(null);
  const [lossesOpen, setLossesOpen] = useState(false);
  const [openLossCount, setOpenLossCount] = useState(0);
  function loadLossCount() {
    api.listStockLosses().then((rows) => setOpenLossCount(rows.filter((r) => r.reason === 'yoqolgan' && r.remaining_quantity > 0).length)).catch(() => {});
  }
  useEffect(loadLossCount, []);
  const partTypes = usePartTypes();
  const partTypeMeta = (key) => partTypeMetaFrom(partTypes, key);
  const validPartType = (key) => (partTypes.some((t) => t.key === key) ? key : defaultPartTypeKey(partTypes));
  const qtyOf = (p) => (locationFilter ? stockAt(p, locationFilter) : Number(p.quantity) || 0);

  // ---- (2026-12-10) Qoralamalar ----
  const [restored, setRestored] = useState({}); // { form, kirim, bulk }
  const formDirty = modalOpen && (editingId != null || !!String(form.name || '').trim() || !!form.sale_price);
  useDraftAutosave(DRAFT_FORM, formDirty, { form, editingId, formLocationId });
  const kirimDirty = !!kirimProduct && (!!kirimForm.quantity || !!String(kirimForm.note || '').trim() || !!String(kirimForm.supplier_name || '').trim());
  useDraftAutosave(DRAFT_KIRIM, kirimDirty, { productId: kirimProduct?.id, kirimForm, kirimLocationId });
  const bulkDirty = bulkKirimModal && (bulkKirimLines.some((l) => l.product_id || String(l.new_product_name || '').trim() || l.quantity || l.unit_cost) || !!String(bulkKirimSupplier || '').trim());
  useDraftAutosave(DRAFT_BULK, bulkDirty, {
    bulkKirimSupplier, bulkDocDate, bulkDocNote, bulkKirimLines, bulkPaymentMode, bulkMixedOpen, bulkMixedNaqd, bulkMixedKarta, bulkMixedNasiya, bulkLocationId, bulkPending,
  });
  const draftsChecked = useRef(false);
  useEffect(() => {
    if (draftsChecked.current || products.length === 0) return;
    draftsChecked.current = true;
    const f = loadDraft(DRAFT_FORM);
    if (f && f.form) {
      setForm(f.form);
      setEditingId(f.editingId ?? null);
      if (f.formLocationId != null) setFormLocationId(f.formLocationId);
      setRestored((r) => ({ ...r, form: true }));
      setModalOpen(true);
      return; // bir vaqtda bitta oyna
    }
    const b = loadDraft(DRAFT_BULK);
    if (b && Array.isArray(b.bulkKirimLines)) {
      setBulkKirimSupplier(b.bulkKirimSupplier || '');
      setBulkDocDate(b.bulkDocDate || localTodayStr());
      setBulkDocNote(b.bulkDocNote || '');
      setBulkKirimLines(b.bulkKirimLines);
      setBulkPaymentMode(b.bulkPaymentMode || 'naqd');
      setBulkMixedOpen(!!b.bulkMixedOpen);
      setBulkMixedNaqd(b.bulkMixedNaqd || '');
      setBulkMixedKarta(b.bulkMixedKarta || '');
      setBulkMixedNasiya(b.bulkMixedNasiya || '');
      if (b.bulkLocationId != null) setBulkLocationId(b.bulkLocationId);
      if (b.bulkPending && b.bulkPending.id) setBulkPending(b.bulkPending);
      setRestored((r) => ({ ...r, bulk: true }));
      setBulkKirimModal(true);
      return;
    }
    const k = loadDraft(DRAFT_KIRIM);
    if (k && k.productId != null) {
      const p = products.find((x) => String(x.id) === String(k.productId));
      if (p) {
        setKirimProduct(p);
        setKirimForm(k.kirimForm || {});
        if (k.kirimLocationId != null) setKirimLocationId(k.kirimLocationId);
        setRestored((r) => ({ ...r, kirim: true }));
      } else clearDraft(DRAFT_KIRIM);
    }
  }, [products]);
  function closeForm() { clearDraft(DRAFT_FORM); setRestored((r) => ({ ...r, form: false })); setModalOpen(false); }
  function closeKirim() { clearDraft(DRAFT_KIRIM); setRestored((r) => ({ ...r, kirim: false })); setKirimProduct(null); }
  function closeBulk() { clearDraft(DRAFT_BULK); setRestored((r) => ({ ...r, bulk: false })); setBulkKirimModal(false); setBulkPending(null); }

  // ---------- (2026-12-14) Kutilayotgan kirim: «📦 do'konda bor yuk» ----------
  // /mahsulotlar?kutilayotgan=ID — kirim oynasi «Oldindan bor edi» bilan to'lgan holda ochiladi.
  useEffect(() => {
    const id = searchParams.get('kutilayotgan');
    if (!id) return;
    navigate('/mahsulotlar', { replace: true });
    (async () => {
      try {
        const rec = await api.getPendingKirim(id);
        if (rec.status !== 'pending') {
          alert(rec.status === 'done' ? `Kutilayotgan kirim #${rec.id} allaqachon kirim qilingan.` : `Kutilayotgan kirim #${rec.id} bekor qilingan.`);
          return;
        }
        if (rec.payment?.mode !== 'boshlangich') { navigate(`/taminotchilar?kutilayotgan=${rec.id}`); return; }
        setRestored((r) => ({ ...r, bulk: false }));
        setBulkKirimSupplier('');
        setBulkDocDate(localTodayStr());
        setBulkDocNote(rec.note || `📥 ${rec.source || 'AI'} orqali (kutilayotgan kirim #${rec.id}) — do'konda bor yuk`);
        setBulkKirimLines(rec.items.length ? rec.items.map((it) => lineFromAi(it, emptyBulkKirimLine())) : [emptyBulkKirimLine()]);
        setBulkAiError('');
        setBulkAiLoading(false);
        setBulkPaymentMode('boshlangich');
        setBulkMixedOpen(false);
        setBulkLocationId(defaultKirimLocationId(locations, saleLocationId));
        setBulkPending({ id: rec.id, source: rec.source || 'AI', created_by: rec.created_by || '' });
        // Eski «tugallanmagan ish» oynasi buning ustidan ochilmasin.
        draftsChecked.current = true;
        setBulkKirimModal(true);
      } catch (e) {
        alert(e.message || "Kutilayotgan kirimni ochib bo'lmadi");
      }
    })();
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (bulkKirimModal && bulkLocationId == null && locations.length > 0) setBulkLocationId(defaultKirimLocationId(locations, saleLocationId));
  }, [bulkKirimModal, locations]); // eslint-disable-line react-hooks/exhaustive-deps

  function addBulkAiItems(items, payment) {
    setBulkKirimLines((lines) => [...lines.filter((l) => !lineIsEmpty(l)), ...items.map((it) => lineFromAi(it, emptyBulkKirimLine()))]);
    if (payment && payment.mode) {
      if (payment.mode === 'aralash') {
        setBulkPaymentMode('aralash');
        setBulkMixedOpen(true);
        setBulkMixedNaqd(String(Math.round(Number(payment.naqd) || 0)));
        setBulkMixedKarta(String(Math.round(Number(payment.karta) || 0)));
        setBulkMixedNasiya(String(Math.round(Number(payment.nasiya) || 0)));
      } else {
        setBulkPaymentMode(payment.mode);
        setBulkMixedOpen(false);
      }
    }
  }
  const askDiscard = (dirty) => !dirty || confirm("Yozilganlar o'chib ketadi. Bekor qilinsinmi?");

  function load(s) {
    // (yangi) O'chirilgan mahsulotlar ham ko'rinsin (xiraroq) — shu bilan
    // xato bosilgan o'chirishni "Tiklash" orqali qaytarish mumkin bo'ladi.
    api.listProducts(s, true).then((rows) => setProducts(rows.map(normalizeProduct))).catch(() => {});
  }

  useEffect(() => { load(); loadUsdRate(); }, []);
  function loadUsdRate() {
    api.getUsdRate().then((r) => setUsdRate(Number(r.rate) || 0)).catch(() => {});
  }

  async function handleChangeRate() {
    const raw = prompt("1 dollar necha so'm? (masalan 12800)", usdRate ? String(usdRate) : '');
    if (raw === null) return;
    const rate = Math.round(Number(String(raw).replace(/[\s,]/g, '')) || 0);
    if (!(rate > 0)) { alert("Kursni to'g'ri kiriting"); return; }
    try {
      const res = await api.setUsdRate(rate);
      setUsdRate(res.rate);
      load(search);
      if ((res.changed || []).length > 0) {
        alert(`Kurs yangilandi. ${res.changed.length} ta mahsulotning tannarxi o'zgardi — narxini qayta ko'rib chiqing.`);
        setReviewOpen(true);
      }
    } catch (e) {
      alert(e.message || 'Xatolik yuz berdi');
    }
  }

  async function handleReviewSave(p) {
    try {
      const raw = reviewPrices[p.id];
      await api.markPriceReviewed(p.id, raw !== undefined && raw !== '' ? { sale_price: Number(raw) } : {});
      load(search);
    } catch (e) {
      alert(e.message || 'Xatolik yuz berdi');
    }
  }
  useEffect(() => {
    // (31) Ta'minotchi nomi kiritilganda mavjud nomlardan avtomatik
    // taklif (autocomplete) chiqishi uchun.
    api.listSupplierDebts().then((rows) => { setSupplierNames(rows.map((r) => r.supplier_name)); setSupplierRows(rows); }).catch(() => {});
  }, []);

  function openKirim(p) {
    setRestored((r) => ({ ...r, kirim: false }));
    setKirimProduct(p);
    // Ikki xil rejimdagi mahsulotda kirim standart holda BUTUN (komplekt)
    // bo'yicha kiritiladi: miqdor ham, tannarx ham.
    const f = wholeFactor(p);
    const baseCost = Number(p.costPrice ?? p.purchase_price ?? 0) || 0;
    setKirimForm({
      quantity: '', unit_cost: baseCost ? round2(baseCost * f) : '', payment_type: 'naqd', supplier_name: '', note: '',
      warranty_days: '',
      cost_currency: p.cost_currency === 'USD' ? 'USD' : 'UZS',
      cost_usd: p.cost_currency === 'USD' ? String(round2((Number(p.cost_usd) || 0) * f)) : '',
      by_whole: f > 1,
    });
    setKirimLocationId(defaultKirimLocationId(locations, saleLocationId));
  }

  async function handleKirimSave(e) {
    e.preventDefault();
    try {
      // Butun (komplekt) bo'yicha kiritilgan bo'lsa — asosiy birlikka o'giramiz.
      const f = kirimForm.by_whole ? wholeFactor(kirimProduct) : 1;
      await api.stockIn(kirimProduct.id, {
        quantity: Number(kirimForm.quantity || 0) * f,
        unit_cost: Number(kirimForm.unit_cost || 0) / f,
        cost_currency: kirimForm.cost_currency || 'UZS',
        cost_usd: kirimForm.cost_currency === 'USD' ? (Number(kirimForm.cost_usd) || 0) / f : undefined,
        payment_type: kirimForm.payment_type,
        supplier_name: kirimForm.supplier_name,
        supplier_phone: kirimForm.supplier_phone || undefined,
        note: kirimForm.note,
        warranty_days: warrantyPayload(kirimForm.warranty_days),
        location_id: kirimLocationId ?? undefined,
      });
      closeKirim();
      load(search);
    } catch (err) {
      alert(err.message || 'Kirim qilishda xatolik yuz berdi');
    }
  }

  // (2026-09-23) "Yuk kirim qilish (AI)" — bir nechta mahsulotli kirim
  // hujjati, Ta'minotchilarga qarzim sahifasidagi bilan bir xil mantiqda
  // (bir xil server endpointi — /supplier-debts/:name/kirim — ishlatiladi),
  // faqat bu yerda ta'minotchi nomini ham shu modalning o'zida tanlaymiz.
  function emptyBulkKirimLine() {
    return {
      key: Math.random().toString(36).slice(2),
      isNew: false,
      product_id: '',
      new_product_name: '',
      new_product_brand: '',
      new_product_part_type: 'original',
      new_product_car_models: '',
      new_product_sale_price: '',
      new_product_min_quantity: 2,
      warranty_days: '',
      new_product_unit: 'dona',
      new_product_dual_mode: false,
      new_product_whole_label: '',
      new_product_whole_size: '',
      new_product_whole_price: '',
      quantity: '',
      unit_cost: '',
      cost_currency: 'UZS',
      cost_usd: '',
      note: '',
    };
  }

  function openBulkKirimModal() {
    setRestored((r) => ({ ...r, bulk: false }));
    setBulkKirimSupplier('');
    setBulkDocDate(localTodayStr());
    setBulkDocNote('');
    setBulkKirimLines([emptyBulkKirimLine()]);
    setBulkAiError('');
    setBulkAiLoading(false);
    setBulkPaymentMode('naqd');
    setBulkMixedOpen(false);
    setBulkMixedNaqd('');
    setBulkMixedKarta('');
    setBulkMixedNasiya('');
    setBulkLocationId(defaultKirimLocationId(locations, saleLocationId));
    setBulkPending(null);
    setBulkKirimModal(true);
  }

  function updateBulkKirimLine(key, patch) {
    setBulkKirimLines((lines) => lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function bulkLineUnit(line) {
    if (line.isNew) return line.new_product_unit || 'dona';
    const p = products.find((pp) => pp.id == line.product_id);
    return p?.unit || 'dona';
  }

  function bulkKirimDocTotal() {
    return bulkKirimLines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.unit_cost || 0), 0);
  }

  // (2026-09-20) Rasmni serverga yuborishdan oldin kichraytirib olamiz.
  function resizeBulkImageFile(file, maxDim = 1600, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const scale = maxDim / Math.max(width, height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function handleBulkAiImagesSelected(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    if (files.length > 5) {
      setBulkAiError("Bir vaqtda ko'pi bilan 5 ta rasm yuborish mumkin");
      return;
    }
    setBulkAiError('');
    setBulkAiLoading(true);
    try {
      const images = await Promise.all(files.map((f) => resizeBulkImageFile(f)));
      const res = await api.extractInvoiceImages(images);
      const items = res.items || [];
      if (items.length === 0) {
        setBulkAiError("AI rasmda mahsulot topa olmadi. Aniqroq/yorug'roq rasm bilan urinib ko'ring yoki qo'lda kiriting.");
        return;
      }
      setBulkKirimLines((lines) => {
        const isSingleEmpty = lines.length === 1 && !lines[0].new_product_name && !lines[0].product_id && !lines[0].quantity;
        const base = isSingleEmpty ? [] : lines;
        const newLines = items.map((it) => ({
          ...emptyBulkKirimLine(),
          isNew: true,
          new_product_name: it.name || '',
          new_product_brand: it.brand || '',
          new_product_unit: it.unit || 'dona',
          quantity: it.quantity || '',
          unit_cost: it.unit_cost || '',
        }));
        return [...base, ...newLines];
      });
    } catch (err) {
      setBulkAiError(err.message || "AI bilan bog'lanishda xatolik yuz berdi");
    } finally {
      setBulkAiLoading(false);
    }
  }

  function addBulkKirimLine() {
    setBulkKirimLines((lines) => [...lines, emptyBulkKirimLine()]);
  }

  function removeBulkKirimLine(key) {
    setBulkKirimLines((lines) => (lines.length > 1 ? lines.filter((l) => l.key !== key) : lines));
  }

  async function handleBulkAddKirim(e) {
    e.preventDefault();
    const isOpening = bulkPaymentMode === 'boshlangich';
    if (!isOpening && !bulkKirimSupplier.trim()) {
      alert("Ta'minotchi nomini kiriting");
      return;
    }

    // (2026-12-10) Tan narx eskisidan 2 barobardan ko'p farq qilsa — so'raymiz.
    if (!confirmBigCostChanges(bulkKirimLines, products)) return;

    for (const line of bulkKirimLines) {
      const salePrice = Number(line.new_product_sale_price) || 0;
      const costPrice = Number(line.unit_cost) || 0;
      if (line.isNew && salePrice > 0 && costPrice > 0 && salePrice < costPrice) {
        const productLabel = line.new_product_name || 'mahsulot';
        const ok = confirm(
          `Diqqat! "${productLabel}" uchun sotish narxi (${money(salePrice)}) tan narxdan (${money(costPrice)}) past.\n\n` +
          `Shunday davom etishga ishonchingiz komilmi?`
        );
        if (!ok) return;
      }
      if (line.isNew && line.new_product_dual_mode && (Number(line.new_product_whole_size || 0) <= 0 || Number(line.new_product_whole_price || 0) <= 0)) {
        alert(`"${line.new_product_name || 'mahsulot'}" uchun "1 butunga necha ${line.new_product_unit}" va "1 butun narxi" maydonlarini to'g'ri kiriting`);
        return;
      }
    }

    // (2026-12-14) Aytilgan yangi sotish narxlari (mavjud mahsulotlar) va kutilayotgan kirim.
    const aiPrices = bulkKirimLines.map((l) => (!l.isNew && l.product_id && Number(l.ai_sale_price) > 0 ? Math.round(Number(l.ai_sale_price)) : null));
    const pendingId = bulkPending?.id ?? null;

    // "Oldindan bor edi": ta'minotchi va to'lovsiz — alohida yo'l.
    if (isOpening) {
      try {
        const savedOpening = await api.openingStock({
          location_id: bulkLocationId ?? undefined,
          note: bulkDocNote,
          pending_kirim_id: pendingId ?? undefined,
          items: bulkKirimLines.map((line) => ({
            product_id: line.isNew ? null : line.product_id || null,
            new_product_name: line.isNew ? line.new_product_name : null,
            new_product_brand: line.isNew ? line.new_product_brand : undefined,
            new_product_part_type: line.isNew ? validPartType(line.new_product_part_type) : undefined,
            new_product_car_models: line.isNew ? line.new_product_car_models : undefined,
            new_product_sale_price: line.isNew ? +line.new_product_sale_price : undefined,
            new_product_min_quantity: line.isNew ? +line.new_product_min_quantity : undefined,
            new_product_unit: line.isNew ? (line.new_product_unit || 'dona') : undefined,
            new_product_dual_mode: line.isNew ? !!line.new_product_dual_mode : undefined,
            new_product_whole_label: line.isNew && line.new_product_dual_mode ? (line.new_product_whole_label || '').trim() || 'butun' : undefined,
            new_product_whole_size: line.isNew && line.new_product_dual_mode ? Number(line.new_product_whole_size || 0) : undefined,
            new_product_whole_price: line.isNew && line.new_product_dual_mode ? Number(line.new_product_whole_price || 0) : undefined,
            quantity: +line.quantity,
            unit_cost: +line.unit_cost,
            cost_currency: line.cost_currency || 'UZS',
            cost_usd: line.cost_currency === 'USD' ? Number(line.cost_usd) || 0 : undefined,
            warranty_days: warrantyPayload(line.warranty_days),
            note: line.note,
          })),
        });
        closeBulk();
        // Aytilgan yangi sotish narxlari.
        const failed = [];
        for (let i = 0; i < aiPrices.length; i++) {
          const pid = savedOpening && Array.isArray(savedOpening.product_ids) ? savedOpening.product_ids[i] : null;
          if (!aiPrices[i] || pid == null) continue;
          try { await api.markPriceReviewed(pid, { sale_price: aiPrices[i] }); } catch { failed.push(bulkKirimLines[i]); }
        }
        if (failed.length) alert("Qoldiq saqlandi, lekin ba'zi sotish narxlarini o'zgartirib bo'lmadi — Mahsulotlar → Tahrirlash orqali qo'ying.");
        if (pendingId != null) window.dispatchEvent(new Event('posway-pendingkirims-changed'));
        load(search);
      } catch (err) {
        alert(err.message || "Saqlashda xatolik yuz berdi");
      }
      return;
    }

    const total = bulkKirimDocTotal();
    let payment;
    if (bulkPaymentMode === 'aralash') {
      payment = {
        naqd: Number(bulkMixedNaqd) || 0,
        karta: Number(bulkMixedKarta) || 0,
        nasiya: Number(bulkMixedNasiya) || 0,
      };
      const sum = payment.naqd + payment.karta + payment.nasiya;
      if (Math.round(sum) !== Math.round(total)) {
        alert(`To'lov summalari (${money(sum)}) hujjat jamisiga (${money(total)}) teng emas`);
        return;
      }
    } else {
      payment = {
        naqd: bulkPaymentMode === 'naqd' ? total : 0,
        karta: bulkPaymentMode === 'karta' ? total : 0,
        nasiya: bulkPaymentMode === 'nasiya' ? total : 0,
      };
    }

    try {
      const saved = await api.addSupplierKirim(bulkKirimSupplier.trim(), {
        date: can('orqa_sana') ? bulkDocDate : undefined,
        note: bulkDocNote,
        location_id: bulkLocationId ?? undefined,
        payment,
        pending_kirim_id: pendingId ?? undefined,
        items: bulkKirimLines.map((line) => ({
          product_id: line.isNew ? null : line.product_id || null,
          new_product_name: line.isNew ? line.new_product_name : null,
          new_product_brand: line.isNew ? line.new_product_brand : undefined,
          new_product_part_type: line.isNew ? validPartType(line.new_product_part_type) : undefined,
          new_product_car_models: line.isNew ? line.new_product_car_models : undefined,
          new_product_sale_price: line.isNew ? +line.new_product_sale_price : undefined,
          new_product_min_quantity: line.isNew ? +line.new_product_min_quantity : undefined,
          new_product_unit: line.isNew ? (line.new_product_unit || 'dona') : undefined,
          new_product_dual_mode: line.isNew ? !!line.new_product_dual_mode : undefined,
          new_product_whole_label: line.isNew && line.new_product_dual_mode ? (line.new_product_whole_label || '').trim() || 'butun' : undefined,
          new_product_whole_size: line.isNew && line.new_product_dual_mode ? Number(line.new_product_whole_size || 0) : undefined,
          new_product_whole_price: line.isNew && line.new_product_dual_mode ? Number(line.new_product_whole_price || 0) : undefined,
          quantity: +line.quantity,
          unit_cost: +line.unit_cost,
          cost_currency: line.cost_currency || 'UZS',
          cost_usd: line.cost_currency === 'USD' ? Number(line.cost_usd) || 0 : undefined,
          warranty_days: warrantyPayload(line.warranty_days),
          note: line.note,
        })),
      });
      closeBulk();
      load(search);
      if (pendingId != null) window.dispatchEvent(new Event('posway-pendingkirims-changed'));
      const overrides = {};
      aiPrices.forEach((price, i) => {
        const pid = saved && Array.isArray(saved.product_ids) ? saved.product_ids[i] : null;
        if (price && pid != null) overrides[String(pid)] = price;
      });
      setLabelPrices(Object.keys(overrides).length ? overrides : null);
      if (saved && saved.document_id) setLabelsDocId(saved.document_id);
      api.listSupplierDebts().then((rows) => { setSupplierNames(rows.map((r) => r.supplier_name)); setSupplierRows(rows); }).catch(() => {});
    } catch (err) {
      alert(err.message || "Kirim qo'shishda xatolik yuz berdi");
    }
  }

  function openNew() {
    setRestored((r) => ({ ...r, form: false }));
    setForm({ ...empty, part_type: defaultPartTypeKey(partTypes), kit_enabled: false, kit_rows: [emptyKitRow()] });
    setFormLocationId(defaultKirimLocationId(locations, saleLocationId));
    setEditingId(null);
    setModalOpen(true);
  }

  function openEdit(p) {
    // Joylar: tahrirlashda qoldiq har bir joy uchun alohida ko'rsatiladi.
    const stockEdit = {};
    for (const l of locations) stockEdit[String(l.id)] = stockAt(p, l.id);
    // Ikki xil rejimda tannarx BUTUN (komplekt) bo'yicha ko'rsatiladi.
    const f = wholeFactor(p);
    const base = normalizeProduct(p);
    const costWhole = f > 1 ? round2((Number(base.costPrice) || 0) * f) : base.costPrice;
    const usdWhole = f > 1 && base.cost_currency === 'USD' ? String(round2((Number(base.cost_usd) || 0) * f)) : base.cost_usd;
    const kitRows = kitRowsFromProduct(p);
    setForm({
      ...base,
      warranty_days: String(productWarranty(p)),
      costPrice: costWhole,
      purchase_price: costWhole,
      cost_usd: usdWhole,
      stockEdit,
      kit_enabled: kitRows.length > 0,
      kit_rows: kitRows.length > 0 ? kitRows : [emptyKitRow()],
      had_kit: kitRows.length > 0,
    });
    setEditingId(p.id);
    setRestored((r) => ({ ...r, form: false }));
    setModalOpen(true);
  }

  async function handleSave(e) {
    e.preventDefault();

    // (3/c) Ikki xil rejim yoqilgan bo'lsa, "1 butunga necha X" va "1 butun
    // narxi" majburiy — aks holda ombordan qancha ayirishni bilib bo'lmaydi
    // (server ham xuddi shuni tekshiradi, lekin bu yerda oldindan aniq
    // ogohlantirish berish qulayroq).
    if (form.dual_mode && (Number(form.whole_size || 0) <= 0 || Number(form.whole_price || 0) <= 0)) {
      alert(`"1 butunga necha ${form.unit}" va "1 butun narxi" maydonlarini to'g'ri kiriting`);
      return;
    }

    // Ikki xil rejimda forma tannarxni BUTUN (komplekt) uchun oladi —
    // serverga 1 asosiy birlik (dona) tannarxi yuboriladi.
    const costFactor = form.dual_mode && Number(form.whole_size) > 0 ? Number(form.whole_size) : 1;
    const baseCost = (Number(form.costPrice ?? form.purchase_price ?? 0) || 0) / costFactor;
    const payload = {
      ...form,
      part_type: validPartType(form.part_type),
      costPrice: baseCost,
      purchase_price: baseCost,
      cost_currency: form.cost_currency === 'USD' ? 'USD' : 'UZS',
      cost_usd: form.cost_currency === 'USD' ? (Number(form.cost_usd) || 0) / costFactor : null,
      sale_price: Number(form.sale_price || 0),
      quantity: Number(form.quantity || 0),
      min_quantity: Number(form.min_quantity ?? 2),
      warranty_days: warrantyPayload(form.warranty_days) ?? 1,
      unit: form.unit || 'dona',
      dual_mode: !!form.dual_mode,
      whole_label: form.dual_mode ? (form.whole_label || '').trim() || 'butun' : '',
      whole_size: form.dual_mode ? Number(form.whole_size || 0) : 0,
      whole_price: form.dual_mode ? Number(form.whole_price || 0) : 0,
    };
    delete payload.stockEdit;
    delete payload.kit_rows;
    delete payload.kit_enabled;
    delete payload.had_kit;
    delete payload.kit_parts_info;
    delete payload.kit_parent;
    delete payload.is_kit;
    delete payload.kit_sellable_qty;
    // Razborka: qismlar to'g'ri kiritilganini oldindan tekshiramiz.
    const kitRows = form.kit_enabled ? (form.kit_rows || []).filter((r) => String(r.name || '').trim()) : [];
    if (form.kit_enabled) {
      if (kitRows.length === 0) { alert("Kamida bitta qism kiriting yoki «Qismlarga bo'lib ham sotiladi» belgisini olib tashlang"); return; }
      for (const r of kitRows) {
        if (!(Number(String(r.qty_per).replace(',', '.')) > 0)) { alert(`"${r.name}" — sonini kiriting`); return; }
      }
    }
    if (editingId && form.stockEdit && locations.length > 0) {
      // Joylar: har bir joydagi yangi miqdor alohida yuboriladi.
      payload.stock = {};
      for (const [k, v] of Object.entries(form.stockEdit)) {
        const n = Number(String(v).replace(',', '.'));
        if (!Number.isFinite(n) || n < 0) { alert("Qoldiq miqdori noto'g'ri"); return; }
        payload.stock[k] = n;
      }
      payload.quantity = Object.values(payload.stock).reduce((a, b) => a + b, 0);
    } else if (!editingId && formLocationId) {
      payload.location_id = formLocationId;
    }

    // (23) Tan narx va sotish narxi tasodifan almashtirilib qo'yilishining
    // oldini olish uchun ogohlantirish — bu haqiqatda amalda sodir bo'lgan
    // (foyda hisobotida noto'g'ri katta zarar ko'rsatilgan edi).
    if (payload.costPrice > 0 && payload.sale_price > 0 && payload.sale_price < payload.costPrice) {
      const ok = confirm(
        `Diqqat! Sotish narxi (${money(payload.sale_price)}) tan narxdan (${money(payload.costPrice)}) past.\n\n` +
        `Ehtimol tan narx va sotish narxi joylari almashtirilib qo'yilgan bo'lishi mumkin. ` +
        `Shunday davom etishga ishonchingiz komilmi?`
      );
      if (!ok) return;
    }

    try {
      let savedId = editingId;
      if (editingId) {
        await api.updateProduct(editingId, payload);
      } else {
        const created = await api.createProduct(payload);
        savedId = created?.id;
      }
      if (savedId && (form.kit_enabled || form.had_kit)) {
        await api.saveProductKit(savedId, kitRows.map((r) => ({
          product_id: r.product_id ?? undefined,
          name: String(r.name).trim(),
          qty_per: Number(String(r.qty_per).replace(',', '.')),
          sale_price: Number(r.sale_price || 0),
        })));
      }
      closeForm();
      load(search);
    } catch (err) {
      alert(err.message || 'Saqlashda xatolik yuz berdi');
    }
  }

  // (yangi) O'chirishdan oldin — agar mahsulotga bog'liq kirim tarixi
  // (naqt/karta yoki nasiya) bo'lsa, avval buni ko'rsatib, kassa/qarzga
  // qanday ta'sir qilishini so'raymiz (oddiy o'chirish o'rniga) — shunda
  // pul "shunchaki yo'q bo'lib qolmaydi".
  async function handleDelete(product) {
    let summary;
    try {
      summary = await api.productKirimSummary(product.id);
    } catch (e) {
      summary = { count: 0 };
    }
    if (!summary.count) {
      if (!confirm(`"${product.name}" mahsulotni o'chirishga ishonchingiz komilmi?`)) return;
      try {
        await api.deleteProduct(product.id);
        load(search);
      } catch (e) {
        alert(e.message || "O'chirishda xatolik yuz berdi");
      }
      return;
    }
    setDeleteModal({ product, summary });
  }

  async function confirmDelete(action) {
    try {
      await api.deleteProduct(deleteModal.product.id, action);
      setDeleteModal(null);
      load(search);
    } catch (e) {
      alert(e.message || "O'chirishda xatolik yuz berdi");
    }
  }

  // (42) Mahsulotning to'liq harakatlar tarixi — qachon, nima bo'lgan
  // (kirim/sotuv/qaytarish/hisobdan chiqarish/tuzatish), kimdan/kimga,
  // qanday to'lov bilan, va o'sha vaqtdagi qoldiq.
  async function openHistory(product) {
    setHistoryProduct(product);
    setHistoryLoading(true);
    try {
      const rows = await api.productMovements(product.id);
      setHistoryRows(rows);
    } catch (e) {
      setHistoryRows([]);
    } finally {
      setHistoryLoading(false);
    }
  }

  // (6) Narx yorlig'i oynasi — shtrix-kodi yo'q eski mahsulot uchun avval
  // "Yaratish" tugmasi ko'rsatiladi, bo'lsa to'g'ridan-to'g'ri chop
  // etish/PDF tugmalari ishlaydi.
  function openLabel(product) {
    setLabelCopies(1);
    setLabelProduct(product);
  }

  async function handleGenerateBarcode() {
    if (!labelProduct) return;
    setGeneratingBarcode(true);
    try {
      const res = await api.generateProductBarcode(labelProduct.id);
      setLabelProduct({ ...labelProduct, barcode: res.barcode });
      load(search);
    } catch (err) {
      alert(err.message || "Shtrix-kod yaratishda xatolik yuz berdi");
    } finally {
      setGeneratingBarcode(false);
    }
  }

  const activeProducts = products.filter((p) => !p.is_deleted);
  // Joy filtri tanlangan bo'lsa — statistika va ro'yxat faqat shu joy bo'yicha.
  const scopedProducts = locationFilter ? activeProducts.filter((p) => stockAt(p, locationFilter) > 0) : activeProducts;
  const stats = {
    typeCount: scopedProducts.length,
    totalUnits: Math.round(scopedProducts.reduce((s, p) => s + qtyOf(p), 0) * 1000) / 1000,
    costValue: scopedProducts.reduce((s, p) => s + qtyOf(p) * (Number(p.costPrice ?? p.purchase_price) || 0), 0),
    saleValue: scopedProducts.reduce((s, p) => s + qtyOf(p) * (Number(p.sale_price) || 0), 0),
    lowStockCount: activeProducts.filter((p) => !p.kit_parent && (Number(p.quantity) || 0) <= (Number(p.min_quantity) || 0)).length,
  };
  stats.potentialProfit = stats.saleValue - stats.costValue;

  // (27) Saralash va filtrlash — hammasi mijoz tomonida (client-side)
  // amalga oshiriladi, chunki mahsulotlar ro'yxati kichik va bu qo'shimcha
  // server so'rovlarini talab qilmaydi.
  const STALE_DAYS = 30;
  const staleThreshold = Date.now() - STALE_DAYS * 24 * 60 * 60 * 1000;

  // (yangi) O'chirilgan mahsulotlar "kam qolgan"/"uzoq sotilmagan"
  // filtrlariga kirmaydi (bular faol ombor haqida savol), lekin filtr
  // yoqilmagan holatda ro'yxat oxirida xiraroq ko'rinib turadi.
  let visibleProducts = (showLowStockOnly || showStaleOnly || locationFilter) ? [...scopedProducts] : [...products];
  if (typeFilter) visibleProducts = visibleProducts.filter((p) => p.part_type === typeFilter);
  const typeCounts = {};
  for (const p of activeProducts) typeCounts[p.part_type] = (typeCounts[p.part_type] || 0) + 1;
  if (showLowStockOnly) {
    visibleProducts = visibleProducts.filter((p) => !p.kit_parent && (Number(p.quantity) || 0) <= (Number(p.min_quantity) || 0));
  }
  if (showStaleOnly) {
    visibleProducts = visibleProducts.filter((p) => {
      if (!p.last_sold_at) return true; // hech qachon sotilmagan — eng "eski"
      return new Date(p.last_sold_at).getTime() < staleThreshold;
    });
  }
  visibleProducts.sort((a, b) => {
    if (!!a.is_deleted !== !!b.is_deleted) return a.is_deleted ? 1 : -1;
    if (sortBy === 'name') return a.name.localeCompare(b.name);
    if (sortBy === 'created_desc') return new Date(b.created_at) - new Date(a.created_at);
    if (sortBy === 'created_asc') return new Date(a.created_at) - new Date(b.created_at);
    if (sortBy === 'qty_asc') return qtyOf(a) - qtyOf(b);
    if (sortBy === 'qty_desc') return qtyOf(b) - qtyOf(a);
    return 0;
  });

  // (40) Ekrandagi (filtrlangan) ro'yxatni chop etish / PDF.
  function exportData() {
    const list = visibleProducts.filter((p) => !p.is_deleted);
    const withCost = showCostPrices;
    const columns = [
      { label: 'Nomi' }, { label: 'Brend' }, { label: 'Turi' },
      ...(withCost ? [{ label: 'Tan narx', align: 'right' }] : []),
      { label: 'Narx', align: 'right' }, { label: 'Qoldiq', align: 'right' }, { label: 'Summa (narx × qoldiq)', align: 'right' },
    ];
    let units = 0; let sum = 0; let costSum = 0;
    const rows = list.map((p) => {
      const q = qtyOf(p);
      units += q; sum += q * (Number(p.sale_price) || 0); costSum += q * (Number(p.costPrice) || 0);
      return [
        p.name, p.brand || '', partTypeMeta(p.part_type).label,
        ...(withCost ? [money(p.costPrice)] : []),
        money(p.sale_price), `${Math.round(q * 1000) / 1000} ${p.unit || 'dona'}`, money(q * (Number(p.sale_price) || 0)),
      ];
    });
    const totals = ['Jami', '', '', ...(withCost ? [money(costSum)] : []), '', String(Math.round(units * 1000) / 1000), money(sum)];
    const parts = [];
    if (typeFilter) parts.push(`Turi: ${partTypeMeta(typeFilter).label}`);
    if (locationFilter) parts.push(`Joy: ${locations.find((l) => String(l.id) === String(locationFilter))?.name || ''}`);
    if (showLowStockOnly) parts.push('Faqat kam qolganlar');
    if (showStaleOnly) parts.push('Uzoq sotilmaganlar');
    if (search) parts.push(`Qidiruv: "${search}"`);
    return { title: 'Mahsulotlar', subtitle: parts.join(' • '), columns, rows, totals };
  }

  return (
    <div>
      <div className="topbar">
        <h2 style={{ margin: 0 }}>Mahsulotlar</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ListExportButtons getData={exportData} />
          {canMove && locations.length > 1 && <button className="btn secondary" onClick={() => setTransferModal({ product: null })}>⇄ Ko'chirish</button>}
          <button className="btn secondary" onClick={() => setLocationsModal(true)}>🏬 Joylar</button>
          <button className="btn secondary" onClick={() => setLossesOpen(true)}>📦 Yo'qolganlar{openLossCount > 0 ? ` (${openLossCount})` : ''}</button>
          {canKirim && <button className="btn secondary" onClick={openBulkKirimModal}>🤖 Yuk kirim qilish</button>}
          {canEdit && <button className="btn" onClick={openNew}>+ Yangi mahsulot</button>}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, alignItems: 'center' }}>
        <input
          placeholder="Qidirish: nomi, brend, mashina modeli..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); load(e.target.value); }}
          style={{ flex: 1 }}
        />
        {canSeeCost && (
          <button type="button" className="btn secondary" onClick={() => setShowCostPrices((v) => !v)}>
            {showCostPrices ? '🙈' : '👁️'} {showCostPrices ? 'Yashirish' : 'Ko\'rsatish'}
          </button>
        )}
      </div>

      {/* (27) Saralash va filtrlash */}
      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexBasis: '100%', flexWrap: 'wrap' }}>
          <label style={{ fontSize: 13, color: 'var(--text-dim)' }}>Turi:</label>
          <PartTypeFilter types={partTypes} value={typeFilter} onChange={setTypeFilter} counts={typeCounts} />
        </div>
        {locations.length > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label style={{ fontSize: 13, color: 'var(--text-dim)' }}>Joy:</label>
            <select value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)}>
              <option value="">Hamma joylar</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <label style={{ fontSize: 13, color: 'var(--text-dim)' }}>Saralash:</label>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="created_desc">Yangi qo'shilganlar avval</option>
            <option value="name">Alfabet (A-Z)</option>
            <option value="created_asc">Eski qo'shilganlar avval</option>
            <option value="qty_asc">Qoldiq: kamdan-ko'pga</option>
            <option value="qty_desc">Qoldiq: ko'pdan-kamga</option>
          </select>
        </div>
        <button
          type="button"
          className={`btn ${showLowStockOnly ? '' : 'secondary'}`}
          onClick={() => setShowLowStockOnly((v) => !v)}
        >
          ⚠️ Faqat kam qolganlar
        </button>
        <button
          type="button"
          className={`btn ${showStaleOnly ? '' : 'secondary'}`}
          onClick={() => setShowStaleOnly((v) => !v)}
          title="Oxirgi 30 kunda sotilmagan mahsulotlar"
        >
          🐌 Uzoq sotilmaganlar (30+ kun)
        </button>
      </div>

      {/* Dollar kursi va kurs o'zgargach narxi qayta ko'rilishi kerak bo'lgan mahsulotlar. */}
      {(() => {
        const toReview = activeProducts.filter((p) => p.price_review);
        return (
          <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ fontWeight: 700, fontSize: 17 }}>💵 1$ = {usdRate ? `${usdRate.toLocaleString('uz-UZ')} so'm` : 'kiritilmagan'}</div>
            {canEdit && <button type="button" className="btn secondary" onClick={handleChangeRate}>Kursni o'zgartirish</button>}
            {toReview.length > 0 && (
              <button type="button" className="btn danger" style={{ marginLeft: 'auto' }} onClick={() => setReviewOpen(true)}>
                ⚠️ {toReview.length} ta mahsulot tannarxi kurs bo'yicha o'zgardi — narxni qayta ko'ring
              </button>
            )}
          </div>
        );
      })()}

      {reviewOpen && (() => {
        const toReview = activeProducts.filter((p) => p.price_review);
        return (
          <div className="modal-overlay" onClick={() => setReviewOpen(false)}>
            <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
              <h3 style={{ marginTop: 0 }}>💵 Kurs o'zgardi — narxni qayta ko'rib chiqing</h3>
              <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 10 }}>
                Dollarda olingan mahsulotlarning so'mdagi tannarxi yangi kurs bo'yicha qayta hisoblandi. Kerak bo'lsa sotish narxini o'zgartiring,
                yangi narx yorlig'ini chiqaring va "Ko'rib chiqildi"ni bosing. O'tgan sotuvlarning foydasi o'zgarmaydi.
              </div>
              <table>
                <thead><tr><th>Mahsulot</th><th>Tannarx ($)</th><th>Tannarx (so'm): eski → yangi</th><th>Sotish narxi</th><th>Foyda</th><th></th></tr></thead>
                <tbody>
                  {toReview.map((p) => {
                    const draft = reviewPrices[p.id] ?? String(p.sale_price ?? '');
                    const margin = Number(draft || 0) - Number(p.costPrice || 0);
                    return (
                      <tr key={p.id}>
                        <td><b>{p.name}</b><div style={{ fontSize: 12, color: 'var(--text-dim)' }}>qoldiq: {p.quantity} {p.unit || 'dona'}</div></td>
                        <td>${p.cost_usd}</td>
                        <td>
                          {money(p.price_review.old_cost)} → <b>{money(p.price_review.new_cost)}</b>
                          <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>kurs: {Number(p.price_review.old_rate || 0).toLocaleString('uz-UZ')} → {Number(p.price_review.new_rate || 0).toLocaleString('uz-UZ')}</div>
                        </td>
                        <td style={{ minWidth: 150 }}>
                          <MoneyInput value={draft} onFocus={(e) => e.target.select()} onChange={(v) => setReviewPrices((m) => ({ ...m, [p.id]: v }))} />
                        </td>
                        <td style={{ color: margin < 0 ? 'var(--red)' : 'var(--green)', fontWeight: 700 }}>{money(margin)}</td>
                        <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" className="btn secondary" onClick={() => openLabel({ ...p, sale_price: Number(draft) || p.sale_price })} title="Yangi narx yorlig'i">🏷️</button>
                          <button type="button" className="btn" onClick={() => handleReviewSave(p)}>✅ Ko'rib chiqildi</button>
                        </td>
                      </tr>
                    );
                  })}
                  {toReview.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--green)' }}>✅ Hammasi ko'rib chiqildi</td></tr>}
                </tbody>
              </table>
              <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 12 }} onClick={() => setReviewOpen(false)}>Yopish</button>
            </div>
          </div>
        );
      })()}

      {/* (26) Mahsulotlar sahifasi uchun umumiy statistika paneli — tan
          narxga bog'liq ko'rsatkichlar (tan narx qiymati, potensial
          foyda) xuddi jadvaldagi "Tan narx" ustuni kabi showCostPrices
          orqasida yashiriladi, chunki bular ham nozik moliyaviy ma'lumot. */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12 }}>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>Mahsulot turi</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>{stats.typeCount}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>Jami miqdor</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>{stats.totalUnits}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>Tan narx qiymati</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>{showCostPrices ? money(stats.costValue) : '••••••'}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>Sotish qiymati</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>{money(stats.saleValue)}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>Potensial foyda</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--green)' }}>{showCostPrices ? money(stats.potentialProfit) : '••••••'}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>Kam qolgan</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: stats.lowStockCount > 0 ? 'var(--red)' : undefined }}>{stats.lowStockCount} ta</div>
          </div>
        </div>
      </div>

      <div className="card">
        <table className="stack-table">
          <thead>
            <tr>
              <th>Nomi</th><th>Brend</th><th>Turi</th><th>Tan narx</th><th>Narx</th><th>Qoldiq</th><th></th>
            </tr>
          </thead>
          <tbody>
            {visibleProducts.map((p) => (
              <tr key={p.id} style={p.is_deleted ? { opacity: 0.5 } : undefined}>
                <td className="stack-title">
                  {p.name}
                  {p.is_deleted && <span className="badge" style={{ fontSize: 10, marginLeft: 6 }}>O'chirilgan</span>}
                  {p.is_kit && <span className="badge blue" style={{ fontSize: 11, marginLeft: 6 }} title={(p.kit_parts_info || []).map((k) => `${k.name} ×${k.qty_per}`).join(', ')}>🔧 komplekt · {(p.kit_parts_info || []).length} qism</span>}
                  {p.kit_parent && <div style={{ fontSize: 12, color: 'var(--blue)' }}>🔧 «{p.kit_parent.name}» qismi</div>}
                  <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>{p.car_models}</div>
                  {p.barcode && <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>🏷️ {p.barcode}</div>}
                </td>
                <td data-label="Brend">{p.brand}</td>
                <td data-label="Turi">
                  <span className={`badge ${partTypeMeta(p.part_type).color}`}>
                    {partTypeMeta(p.part_type).label}
                  </span>
                </td>
                <td data-label="Tan narx">
                  {showCostPrices ? money(p.costPrice ?? p.purchase_price ?? 0) : '••••••'}
                  {showCostPrices && p.cost_currency === 'USD' && <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>${p.cost_usd}</div>}
                  {showCostPrices && wholeFactor(p) > 1 && (
                    <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>1 {p.whole_label || 'butun'}: {money((Number(p.costPrice) || 0) * wholeFactor(p))}</div>
                  )}
                  {p.price_review && <div className="badge red" style={{ fontSize: 10, marginTop: 4 }}>narxni ko'ring</div>}
                </td>
                <td data-label="Narx">
                  {p.dual_mode ? (
                    <>
                      {money(p.whole_price)} / {p.whole_label || 'butun'}
                      <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{money(p.sale_price)} / {p.unit}</div>
                    </>
                  ) : money(p.sale_price)}
                </td>
                <td data-label="Qoldiq">
                  <span className={`badge ${!p.kit_parent && p.quantity <= p.min_quantity ? 'red' : 'green'}`}>{Math.round(qtyOf(p) * 1000) / 1000} {p.unit || 'dona'}</span>
                  {locationFilter
                    ? <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>jami: {p.quantity}</div>
                    : <StockBreakdown product={p} locations={locations} />}
                </td>
                {(
                  <td className="actions-cell"><div className="actions-wrap">
                    {p.is_deleted ? (
                      canDelete && <button className="btn secondary" onClick={() => api.restoreProduct(p.id).then(() => load(search))}>Tiklash</button>
                    ) : (
                      <>
                        {canKirim && <button className="btn secondary" onClick={() => openKirim(p)}>📥 Kirim</button>}
                        {canMove && locations.length > 1 && Number(p.quantity) > 0 && (
                          <button className="btn secondary" onClick={() => setTransferModal({ product: p })} title="Boshqa joyga ko'chirish">⇄</button>
                        )}
                        {canEdit && p.is_kit && Number(p.quantity) > 0 && (
                          <button className="btn secondary" onClick={() => setRazborProduct(p)} title="Komplektni qismlarga ajratish">🔧 Razbor</button>
                        )}
                        <button className="btn secondary" onClick={() => openHistory(p)}>🕘 Tarix</button>
                        {canAdjust && Number(p.quantity) > 0 && <button className="btn secondary" onClick={() => setAdjustProduct(p)} title="Javondagi haqiqiy son kam bo'lsa — yaroqsiz yoki yo'qolgan deb chiqarish">⚖️ Qoldiq</button>}
                        {canEdit && <button className="btn secondary" onClick={() => openLabel(p)} title="Narx yorlig'i (shtrix-kod)">🏷️</button>}
                        {canEdit && <button className="btn secondary" onClick={() => openEdit(p)}>Tahrirlash</button>}
                        {canDelete && <button className="btn danger" onClick={() => handleDelete(p)}>O'chirish</button>}
                      </>
                    )}
                  </div></td>
                )}
              </tr>
            ))}
            {visibleProducts.length === 0 && <tr><td colSpan={7} style={{ color: 'var(--text-dim)' }}>Mahsulot topilmadi</td></tr>}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        // (3/c-fix1) Forma uzun/skroll qilinadigan bo'lgani uchun, tashqariga
        // tasodifan bosilib ketsa kiritilgan hamma ma'lumot yo'qolib
        // qolmasligi kerak — shuning uchun bu yerda ENDI overlay bosilganda
        // yopilmaydi, faqat "Bekor qilish" tugmasi orqali yopiladi.
        <div className="modal-overlay">
          <form className="modal modal--wide form-grid2" onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
            <h3 style={{ marginTop: 0 }}>{editingId ? 'Mahsulotni tahrirlash' : 'Yangi mahsulot'}</h3>
            {restored.form && <div className="span-all" style={DRAFT_BANNER_STYLE}>↩ Tugallanmagan ish — yozganlaringiz saqlangan, davom eting.</div>}
            <div className="form-row">
              <label>Nomi *</label>
              {/* (14b) Mavjud mahsulotlar nomidan tavsiya — xuddi shunga o'xshash
                  nomli mahsulot allaqachon bor bo'lsa (masalan qoldig'i oz qolgan),
                  tasodifan takroriy nom bilan yangi yozuv ochib yubormaslik uchun. */}
              <input required list="existing-product-names-list" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              {/* (3/c-fix2) Endi shunchaki ogohlantirish emas — bosilsa
                  darhol shu mahsulotga Kirim oynasini ochib beradigan
                  tugma ham bor (avval bu yerda hech qanday amal yo'q edi,
                  foydalanuvchi qo'lda "Mahsulotlar" ro'yxatidan qidirib
                  topishga majbur edi). */}
              {!editingId && form.name && (() => {
                const match = activeProducts.find((p) => p.name.toLowerCase() === form.name.trim().toLowerCase());
                if (!match) return null;
                return (
                  <div style={{ fontSize: 12, color: 'var(--orange, #b8860b)', marginTop: 4 }}>
                    ⚠️ Bu nomdagi mahsulot ro'yxatda allaqachon bor — yangisini yaratish o'rniga shu mahsulotga kirim qiling.
                    <div style={{ marginTop: 6 }}>
                      <button
                        type="button"
                        className="btn secondary"
                        style={{ fontSize: 12, padding: '4px 10px' }}
                        onClick={() => { closeForm(); openKirim(match); }}
                      >
                        📥 "{match.name}"ga Kirim qilish
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
            <div className="form-row">
              <label>Brend</label>
              <input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} placeholder="masalan: Bosch, Chevrolet" />
            </div>
            <div className="form-row">
              <label>Mos mashina modellari</label>
              <input value={form.car_models} onChange={(e) => setForm({ ...form, car_models: e.target.value })} placeholder="masalan: Nexia, Cobalt, Malibu" />
            </div>
            <div className="form-row">
              <label>Turi</label>
              <select value={validPartType(form.part_type)} onChange={(e) => setForm({ ...form, part_type: e.target.value })}>
                {partTypes.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            </div>
            {/* (3/c) O'lchov birligi — qoldiq va sotuv shu birlikda hisoblanadi
                (dona, kg, gramm, metr, litr). */}
            <div className="form-row">
              <label>O'lchov birligi</label>
              <select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                {UNIT_OPTIONS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
              </select>
            </div>
            <div className="form-row" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                id="dual_mode_checkbox"
                style={{ width: 'auto' }}
                checked={!!form.dual_mode}
                onChange={(e) => setForm({ ...form, dual_mode: e.target.checked })}
              />
              <label htmlFor="dual_mode_checkbox" style={{ marginBottom: 0 }}>
                Ikki xil rejimda sotish (masalan: butun shisha HAM, litrlab HAM)
              </label>
            </div>
            {form.dual_mode && (
              <div className="card span-all" style={{ background: 'var(--panel-light)', padding: 12, marginBottom: 14 }}>
                <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 10 }}>
                  Ikkala rejim ham BITTA umumiy qoldiqdan ({form.unit}) kamayadi.
                </div>
                <div className="form-row">
                  <label>"Butun"ning nomi (masalan: shisha, quti, rulon)</label>
                  <input value={form.whole_label} onChange={(e) => setForm({ ...form, whole_label: e.target.value })} placeholder="masalan: shisha" />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div className="form-row">
                    <label>1 {form.whole_label || 'butun'}ga necha {form.unit} *</label>
                    {/* (2026-09-21) type="text" + inputMode — ba'zi
                        kompyuterlarda type="number" faqat vergul (",")
                        orqali kasr son kiritishga ruxsat berib, nuqtani
                        (".") rad etar edi. Endi ikkalasi ham qabul qilinadi. */}
                    <input required type="text" inputMode="decimal" value={form.whole_size} onFocus={(e) => e.target.select()} onChange={(e) => setForm({ ...form, whole_size: e.target.value.replace(',', '.') })} />
                  </div>
                  <div className="form-row">
                    <label>1 {form.whole_label || 'butun'} narxi *</label>
                    <MoneyInput required value={form.whole_price} onFocus={(e) => e.target.select()} onChange={(v) => setForm({ ...form, whole_price: v })} />
                  </div>
                </div>
              </div>
            )}
            {/* (6) Mahsulotda ishlab chiqaruvchidan kelgan tayyor shtrix-kod
                bo'lsa shuni kiritish mumkin; bo'sh qoldirilsa Posway o'zi
                noyob shtrix-kod yaratib beradi. */}
            <div className="form-row">
              <label>Shtrix-kod (ixtiyoriy)</label>
              <input
                value={form.barcode || ''}
                onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                placeholder="Bo'sh qoldirsangiz avtomatik yaratiladi"
              />
            </div>
            <div className="span-all" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <CostInput
                label={form.dual_mode ? `Tan narx — 1 ${form.whole_label || 'butun'} uchun` : 'Tan narx'}
                currency={form.cost_currency}
                value={form.costPrice ?? form.purchase_price ?? 0}
                usd={form.cost_usd}
                rate={usdRate}
                onChange={({ currency, value, usd }) => setForm({ ...form, cost_currency: currency, cost_usd: usd, costPrice: value, purchase_price: value })}
              />
              <div className="form-row">
                <label>{form.dual_mode ? `1 ${form.unit} narxi (o'lchovga bo'lib sotilganda) *` : 'Sotish narxi *'}</label>
                <MoneyInput required value={form.sale_price} onFocus={(e) => e.target.select()} onChange={(v) => setForm({ ...form, sale_price: v })} />
              </div>
            </div>
            <div className="span-all" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {editingId && form.stockEdit && locations.length > 0 ? (
                <div className="form-row">
                  <label>Qoldiq ({form.unit || 'dona'}) — joylar bo'yicha</label>
                  {locations.map((l) => (
                    <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <span style={{ minWidth: 70, fontSize: 13, fontWeight: 700 }}>{l.name}</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={form.stockEdit[String(l.id)] ?? 0}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => setForm({ ...form, stockEdit: { ...form.stockEdit, [String(l.id)]: e.target.value.replace(',', '.') } })}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="form-row">
                  <label>Qoldiq soni</label>
                  <input type="number" value={form.quantity} onFocus={(e) => e.target.select()} onChange={(e) => setForm({ ...form, quantity: +e.target.value })} />
                </div>
              )}
              <div className="form-row">
                <label>Minimal qoldiq (ogohlantirish)</label>
                <input type="number" value={form.min_quantity} onFocus={(e) => e.target.select()} onChange={(e) => setForm({ ...form, min_quantity: +e.target.value })} />
              </div>
            </div>
            <div className="span-all">
              <WarrantyInput value={form.warranty_days} fallback={1} onChange={(v) => setForm({ ...form, warranty_days: v })} />
            </div>
            {!editingId && Number(form.quantity) > 0 && locations.length > 1 && (
              <LocationPicker locations={locations} value={formLocationId} onChange={setFormLocationId} label="Boshlang'ich qoldiq qayerda? *" />
            )}
            {!editingId && Number(form.quantity) > 0 && Number(form.costPrice ?? form.purchase_price ?? 0) > 0 && (
              <>
                <div className="form-row">
                  <label>Boshlang'ich zaxira qanday to'landi? *</label>
                  <select value={form.payment_type} onChange={(e) => setForm({ ...form, payment_type: e.target.value })}>
                    {KIRIM_PAYMENT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                {form.payment_type !== 'boshlangich' && (
                  <SupplierInput
                    name={form.supplier_name}
                    phone={form.supplier_phone || ''}
                    onName={(v) => setForm((f) => ({ ...f, supplier_name: v }))}
                    onPhone={(v) => setForm((f) => ({ ...f, supplier_phone: v }))}
                    suppliers={supplierRows}
                    listId="supplier-list-new-product"
                  />
                )}
                <div className="span-all" style={{ fontWeight: 700, marginBottom: 4, color: 'var(--text-dim)', fontSize: 13 }}>
                  {form.payment_type === 'boshlangich' ? "Ombor qiymati (tannarxda, to'lovsiz)" : 'Jami'}: {money(Number(form.quantity || 0) * Number(form.costPrice ?? form.purchase_price ?? 0) / (form.dual_mode && Number(form.whole_size) > 0 ? Number(form.whole_size) : 1))}
                </div>
              </>
            )}
            {!form.dual_mode && !form.kit_parent && (
              <KitPartsEditor
                enabled={!!form.kit_enabled}
                onToggle={(v) => setForm({ ...form, kit_enabled: v })}
                rows={form.kit_rows || [emptyKitRow()]}
                onChange={(rows) => setForm({ ...form, kit_rows: rows })}
                kitCost={form.cost_currency === 'USD' ? Math.round((Number(form.cost_usd) || 0) * usdRate) : Number(form.costPrice ?? form.purchase_price ?? 0)}
                kitSalePrice={form.sale_price}
                showCost={showCostPrices || user.role === 'admin'}
              />
            )}
            <div className="span-all modal-actions" style={{ display: 'flex', gap: 10, marginTop: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => { if (askDiscard(formDirty && editingId == null)) closeForm(); }}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }}>Saqlash</button>
            </div>
          </form>
        </div>
      )}
      {kirimProduct && (
        // (3/c-fix1) Xuddi shu sabab bilan — kirim summasi/ta'minotchi kabi
        // ma'lumotlar tasodifan yo'qolib qolmasligi uchun.
        <div className="modal-overlay">
          <form className="modal modal--wide kirim-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleKirimSave} style={{ maxWidth: 760 }}>
            <h3 style={{ marginTop: 0 }}>Kirim: {kirimProduct.name}</h3>
            {restored.kirim && <div style={DRAFT_BANNER_STYLE}>↩ Tugallanmagan kirim — yozganlaringiz saqlangan, davom eting.</div>}
            <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 10 }}>
              Hozirgi qoldiq: {kirimProduct.quantity} {kirimProduct.unit || 'dona'}
              <StockBreakdown product={kirimProduct} locations={locations} />
            </div>
            {locations.length > 1 && <LocationPicker locations={locations} value={kirimLocationId} onChange={setKirimLocationId} />}
            {wholeFactor(kirimProduct) > 1 && (
              <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: 13, color: 'var(--text-dim)' }}>Qanday kiritasiz:</span>
                <button type="button" className={`btn ${kirimForm.by_whole ? '' : 'secondary'}`} style={{ minHeight: 0, padding: '4px 12px' }}
                  onClick={() => !kirimForm.by_whole && setKirimForm({ ...kirimForm, by_whole: true, quantity: '', unit_cost: round2((Number(kirimForm.unit_cost) || 0) * wholeFactor(kirimProduct)) || '', cost_usd: kirimForm.cost_usd ? String(round2(Number(kirimForm.cost_usd) * wholeFactor(kirimProduct))) : '' })}>
                  {kirimProduct.whole_label || 'butun'} bo'yicha
                </button>
                <button type="button" className={`btn ${!kirimForm.by_whole ? '' : 'secondary'}`} style={{ minHeight: 0, padding: '4px 12px' }}
                  onClick={() => kirimForm.by_whole && setKirimForm({ ...kirimForm, by_whole: false, quantity: '', unit_cost: round2((Number(kirimForm.unit_cost) || 0) / wholeFactor(kirimProduct)) || '', cost_usd: kirimForm.cost_usd ? String(round2(Number(kirimForm.cost_usd) / wholeFactor(kirimProduct))) : '' })}>
                  {kirimProduct.unit || 'dona'} bo'yicha
                </button>
                <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>1 {kirimProduct.whole_label || 'butun'} = {kirimProduct.whole_size} {kirimProduct.unit || 'dona'}</span>
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="form-row">
                <label>Qo'shiladigan miqdor ({kirimForm.by_whole ? (kirimProduct.whole_label || 'butun') : (kirimProduct.unit || 'dona')}) *</label>
                <input required type="text" inputMode="decimal" value={kirimForm.quantity} onFocus={(e) => e.target.select()} onChange={(e) => setKirimForm({ ...kirimForm, quantity: e.target.value.replace(',', '.') })} />
              </div>
              <CostInput
                required
                label={`1 ${kirimForm.by_whole ? (kirimProduct.whole_label || 'butun') : (kirimProduct.unit || 'dona')} tan narxi *`}
                currency={kirimForm.cost_currency}
                value={kirimForm.unit_cost}
                usd={kirimForm.cost_usd}
                rate={usdRate}
                onChange={({ currency, value, usd }) => setKirimForm({ ...kirimForm, cost_currency: currency, cost_usd: usd, unit_cost: value })}
              />
            </div>
            <div className="form-row">
              <label>Qanday to'landi? *</label>
              <select value={kirimForm.payment_type} onChange={(e) => setKirimForm({ ...kirimForm, payment_type: e.target.value })}>
                {KIRIM_PAYMENT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            {kirimForm.payment_type !== 'boshlangich' && (
              <SupplierInput
                name={kirimForm.supplier_name}
                phone={kirimForm.supplier_phone || ''}
                onName={(v) => setKirimForm((f) => ({ ...f, supplier_name: v }))}
                onPhone={(v) => setKirimForm((f) => ({ ...f, supplier_phone: v }))}
                suppliers={supplierRows}
                listId="supplier-list-kirim"
              />
            )}
            <WarrantyInput
              value={kirimForm.warranty_days}
              fallback={productWarranty(kirimProduct)}
              onChange={(v) => setKirimForm({ ...kirimForm, warranty_days: v })}
            />
            <div className="form-row">
              <label>Izoh</label>
              <input value={kirimForm.note} onChange={(e) => setKirimForm({ ...kirimForm, note: e.target.value })} />
            </div>
            <div style={{ fontWeight: 700, marginBottom: 10 }}>
              {kirimForm.payment_type === 'boshlangich' ? "Ombor qiymati (tannarxda, to'lovsiz)" : 'Jami'}: {money(Number(kirimForm.quantity || 0) * Number(kirimForm.unit_cost || 0))}
            </div>
            <div className="modal-actions" style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => { if (askDiscard(kirimDirty)) closeKirim(); }}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }}>Saqlash</button>
            </div>
          </form>
        </div>
      )}

      {/* (2026-09-23) "Yuk kirim qilish (AI)" — Ta'minotchilarga qarzim
          sahifasidagi ko'p-mahsulotli, AI-yordamli kirim hujjati, endi
          Mahsulotlar sahifasidan ham ochiladi (ta'minotchi shu yerda
          tanlanadi). Tashqariga bosilganda yopilmaydi — ma'lumot yo'qolib
          qolmasligi uchun. */}
      {bulkKirimModal && (
        <div className="modal-overlay">
          <form className="modal modal--wide kirim-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleBulkAddKirim}>
            <h3 style={{ marginTop: 0 }}>Yuk kirim qilish</h3>
            {restored.bulk && <div style={DRAFT_BANNER_STYLE}>↩ Tugallanmagan kirim — yozganlaringiz saqlangan, davom eting.</div>}
            {bulkPending && (
              <div style={{ background: '#eff6ff', border: '2px solid #2563eb', borderRadius: 12, padding: '10px 14px', marginBottom: 12, fontSize: 16, fontWeight: 700 }}>
                📥 Kutilayotgan kirim #{bulkPending.id} — {bulkPending.source}{bulkPending.created_by ? ` (${bulkPending.created_by})` : ''} orqali telefondan yuborilgan.
                <div style={{ fontWeight: 600, fontSize: 15, marginTop: 4 }}>Hammasini tekshiring, xato bo'lsa tuzating. <b>Saqlash</b> bosilgandagina qoldiq qo'shiladi.</div>
              </div>
            )}

            {locations.length > 1 && <LocationPicker locations={locations} value={bulkLocationId} onChange={setBulkLocationId} label="Yuk qayerga tushadi? *" />}

            {bulkPaymentMode !== 'boshlangich' ? (
              <div className="form-row">
                <label>Ta'minotchi nomi *</label>
                <input required list="supplier-names-list" value={bulkKirimSupplier} onChange={(e) => setBulkKirimSupplier(e.target.value)} placeholder="masalan: Mavlon aka, Timsoll" />
              </div>
            ) : (
              <div className="card" style={{ padding: 10, marginBottom: 12, background: 'var(--panel-light)', fontWeight: 700 }}>
                📦 Oldindan bor tovarlarni kiritish — ta'minotchi kerak emas
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10, marginBottom: 8 }}>
              <div className="form-row">
                <label>Yetkazib berish sanasi</label>
                <input type="date" value={bulkDocDate} disabled={!can('orqa_sana')} onChange={(e) => setBulkDocDate(e.target.value)} />
              </div>
              <div className="form-row">
                <label>Hujjat izohi (ixtiyoriy)</label>
                <input value={bulkDocNote} onChange={(e) => setBulkDocNote(e.target.value)} placeholder="masalan: bozordan olingan yuk" />
              </div>
            </div>

            {/* (2026-12-14) ⚡ Tez kirim — gapirib yoki yozib (do'konda bor yuk ham). */}
            <TezKirimBox
              supplierName={bulkPaymentMode === 'boshlangich' ? '' : bulkKirimSupplier}
              example={bulkPaymentMode === 'boshlangich' ? "do'konda bor yuk: antifriz qizil 5 litr 10 ta, tan narxi 130 ming, sotilishi 170 ming. Keyingisi…" : undefined}
              onItems={addBulkAiItems}
            />

            <div className="card" style={{ background: 'var(--panel-light)', padding: 12, marginBottom: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>🤖 AI yordamida tez kiritish (ixtiyoriy)</div>
              <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 8 }}>
                Hisob-faktura yoki narxlar ro'yxatining rasmini (bir nechtasini ham) yuklang — AI mahsulotlarni o'qib, pastga avtomatik qator qilib qo'shadi. Qo'shilgandan keyin albatta tekshirib, sotish narxini kiritib saqlang.
              </div>
              <input type="file" accept="image/*" multiple onChange={handleBulkAiImagesSelected} disabled={bulkAiLoading} />
              {bulkAiLoading && <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 6 }}>⏳ AI rasmni o'qimoqda, biroz kuting...</div>}
              {bulkAiError && <div style={{ fontSize: 12, color: 'var(--red)', marginTop: 6 }}>{bulkAiError}</div>}
            </div>

            {bulkKirimLines.map((line, idx) => (
              <div key={line.key} className="kirim-line" style={{ border: '2px solid var(--border, #333)', borderLeft: '5px solid var(--accent, #4a7dff)', borderRadius: 10, padding: 16, marginBottom: 16, background: 'var(--panel)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      width: 30, height: 30, borderRadius: '50%', background: 'var(--accent, #4a7dff)',
                      color: '#fff', fontWeight: 700, fontSize: 15, flexShrink: 0,
                    }}>{idx + 1}</span>
                    <b className="kirim-line-title">{idx + 1}-mahsulot</b>
                  </div>
                  {bulkKirimLines.length > 1 && (
                    <button type="button" className="btn danger" style={{ fontSize: 11, padding: '2px 8px' }} onClick={() => removeBulkKirimLine(line.key)}>O'chirish</button>
                  )}
                </div>

                <div className="form-row">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                    <input type="checkbox" checked={line.isNew} onChange={(e) => updateBulkKirimLine(line.key, { isNew: e.target.checked })} style={{ width: 22, height: 22, margin: 0, flex: '0 0 auto' }} />
                    Yangi mahsulot (ro'yxatda yo'q)
                  </label>
                </div>
                <AiCandidatesHint line={line} onPatch={(patch) => updateBulkKirimLine(line.key, patch)} />

                {line.isNew ? (
                  <>
                    <div className="form-row">
                      <label>Mahsulot nomi *</label>
                      <input required list="existing-product-names-list" value={line.new_product_name} onChange={(e) => updateBulkKirimLine(line.key, { new_product_name: e.target.value })} />
                      {line.new_product_name && products.some((p) => p.name.toLowerCase() === line.new_product_name.trim().toLowerCase()) && (
                        <div style={{ fontSize: 12, color: 'var(--orange, #b8860b)', marginTop: 4 }}>
                          ⚠️ Bu nomdagi mahsulot ro'yxatda allaqachon bor.
                          <button
                            type="button"
                            className="btn secondary"
                            style={{ marginLeft: 8, fontSize: 11, padding: '2px 8px' }}
                            onClick={() => {
                              const match = products.find((p) => p.name.toLowerCase() === line.new_product_name.trim().toLowerCase());
                              if (match) updateBulkKirimLine(line.key, { isNew: false, product_id: String(match.id) });
                            }}
                          >
                            Shu mahsulotni tanlash
                          </button>
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div className="form-row">
                        <label>Brend</label>
                        <input value={line.new_product_brand} onChange={(e) => updateBulkKirimLine(line.key, { new_product_brand: e.target.value })} />
                      </div>
                      <div className="form-row">
                        <label>Turi</label>
                        <select value={validPartType(line.new_product_part_type)} onChange={(e) => updateBulkKirimLine(line.key, { new_product_part_type: e.target.value })}>
                          {partTypes.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                        </select>
                      </div>
                    </div>
                    <div className="form-row">
                      <label>Mos mashina modellari</label>
                      <input value={line.new_product_car_models} onChange={(e) => updateBulkKirimLine(line.key, { new_product_car_models: e.target.value })} placeholder="masalan: Nexia, Cobalt, Malibu" />
                    </div>
                    <div className="form-row">
                      <label>O'lchov birligi</label>
                      <select value={line.new_product_unit} onChange={(e) => updateBulkKirimLine(line.key, { new_product_unit: e.target.value })}>
                        {UNIT_OPTIONS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                      </select>
                    </div>
                    <div className="form-row" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="checkbox"
                        id={`bulk_dual_mode_${line.key}`}
                        style={{ width: 'auto' }}
                        checked={!!line.new_product_dual_mode}
                        onChange={(e) => updateBulkKirimLine(line.key, { new_product_dual_mode: e.target.checked })}
                      />
                      <label htmlFor={`bulk_dual_mode_${line.key}`} style={{ marginBottom: 0 }}>
                        Ikki xil rejimda sotish (masalan: butun shisha HAM, litrlab HAM)
                      </label>
                    </div>
                    {line.new_product_dual_mode && (
                      <div className="card" style={{ background: 'var(--panel)', padding: 12, marginBottom: 14 }}>
                        <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 10 }}>
                          Ikkala rejim ham BITTA umumiy qoldiqdan ({line.new_product_unit}) kamayadi.
                        </div>
                        <div className="form-row">
                          <label>"Butun"ning nomi (masalan: shisha, quti, rulon)</label>
                          <input value={line.new_product_whole_label} onChange={(e) => updateBulkKirimLine(line.key, { new_product_whole_label: e.target.value })} placeholder="masalan: shisha" />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                          <div className="form-row">
                            <label>1 {line.new_product_whole_label || 'butun'}ga necha {line.new_product_unit} *</label>
                            <input required type="text" inputMode="decimal" value={line.new_product_whole_size} onFocus={(e) => e.target.select()} onChange={(e) => updateBulkKirimLine(line.key, { new_product_whole_size: e.target.value.replace(',', '.') })} />
                          </div>
                          <div className="form-row">
                            <label>1 {line.new_product_whole_label || 'butun'} narxi *</label>
                            <MoneyInput required value={line.new_product_whole_price} onFocus={(e) => e.target.select()} onChange={(v) => updateBulkKirimLine(line.key, { new_product_whole_price: v })} />
                          </div>
                        </div>
                      </div>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div className="form-row">
                        <label>{line.new_product_dual_mode ? `1 ${line.new_product_unit} narxi (o'lchovga bo'lib sotilganda) *` : 'Sotish narxi *'}</label>
                        <MoneyInput required value={line.new_product_sale_price} onFocus={(e) => e.target.select()} onChange={(v) => updateBulkKirimLine(line.key, { new_product_sale_price: v })} />
                      </div>
                      <div className="form-row">
                        <label>Minimal qoldiq</label>
                        <input type="number" value={line.new_product_min_quantity} onFocus={(e) => e.target.select()} onChange={(e) => updateBulkKirimLine(line.key, { new_product_min_quantity: e.target.value })} />
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="form-row">
                    <label>Mahsulot *</label>
                    <select required value={line.product_id} onChange={(e) => updateBulkKirimLine(line.key, { product_id: e.target.value })}>
                      <option value="">— tanlang —</option>
                      {products.map((p) => <option key={p.id} value={p.id}>{p.name} {p.brand ? `(${p.brand})` : ''}</option>)}
                    </select>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div className="form-row">
                    <label>Soni ({bulkLineUnit(line)}) *</label>
                    <input required type="text" inputMode="decimal" value={line.quantity} onFocus={(e) => e.target.select()} onChange={(e) => updateBulkKirimLine(line.key, { quantity: e.target.value.replace(',', '.') })} />
                  </div>
                  <CostInput
                    required
                    label={`1 ${bulkLineUnit(line)} tan narxi *`}
                    currency={line.cost_currency}
                    value={line.unit_cost}
                    usd={line.cost_usd}
                    rate={usdRate}
                    onChange={({ currency, value, usd }) => updateBulkKirimLine(line.key, { cost_currency: currency, cost_usd: usd, unit_cost: value })}
                  />
                </div>
                {line.quantity > 0 && line.unit_cost > 0 && (
                  <div className="kirim-line-total">Shu mahsulot jami: {Number(line.quantity)} × {money(line.unit_cost)} = {money(Number(line.quantity) * Number(line.unit_cost))}</div>
                )}
                {!line.isNew && line.product_id && (
                  <KirimCostHint
                    product={products.find((x) => String(x.id) === String(line.product_id))}
                    unitCost={line.unit_cost}
                    onUseOld={(patch) => updateBulkKirimLine(line.key, patch)}
                  />
                )}
                <AiSalePriceRow line={line} note={bulkPaymentMode === 'boshlangich' ? 'saqlaganda qo\'yiladi' : "saqlagach narx-etiketka oynasida qo'yiladi"} onPatch={(patch) => updateBulkKirimLine(line.key, patch)} />
                <WarrantyInput
                  value={line.warranty_days}
                  fallback={line.isNew ? 1 : productWarranty(products.find((p) => String(p.id) === String(line.product_id)))}
                  onChange={(v) => updateBulkKirimLine(line.key, { warranty_days: v })}
                />
              </div>
            ))}

            <button type="button" className="btn secondary" style={{ width: '100%', marginBottom: 10 }} onClick={addBulkKirimLine}>+ Yana mahsulot qo'shish</button>

            <div className="kirim-doc-total">
              Hujjat jami: {money(bulkKirimDocTotal())}
            </div>

            <div className="form-row">
              <label>To'lov turi *</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className={`btn ${bulkPaymentMode === 'naqd' && !bulkMixedOpen ? '' : 'secondary'}`}
                  style={{ flex: 1 }}
                  onClick={() => { setBulkPaymentMode('naqd'); setBulkMixedOpen(false); }}
                >💵 Naqd</button>
                <button
                  type="button"
                  className={`btn ${bulkPaymentMode === 'karta' && !bulkMixedOpen ? '' : 'secondary'}`}
                  style={{ flex: 1 }}
                  onClick={() => { setBulkPaymentMode('karta'); setBulkMixedOpen(false); }}
                >💳 Karta</button>
                <button
                  type="button"
                  className={`btn ${bulkPaymentMode === 'nasiya' && !bulkMixedOpen ? '' : 'secondary'}`}
                  style={{ flex: 1 }}
                  onClick={() => { setBulkPaymentMode('nasiya'); setBulkMixedOpen(false); }}
                >📒 Nasiya</button>
              </div>
              <button
                type="button"
                className={`btn ${bulkPaymentMode === 'boshlangich' ? '' : 'secondary'}`}
                style={{ width: '100%', marginTop: 8 }}
                onClick={() => { setBulkPaymentMode('boshlangich'); setBulkMixedOpen(false); }}
              >📦 Oldindan bor edi (to'lovsiz — kassaga va ta'minotchiga ta'sir qilmaydi)</button>
              {bulkPaymentMode === 'boshlangich' && (
                <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 6 }}>
                  Posway'dan oldin do'konda/omborda bor bo'lgan tovarlar uchun. Qoldiq va tannarx yoziladi, pul hech qayerdan ayirilmaydi.
                </div>
              )}
              <button
                type="button"
                className="btn secondary"
                style={{ width: '100%', marginTop: 8, ...(bulkMixedOpen ? { background: 'var(--accent)', color: '#fff' } : {}) }}
                onClick={() => {
                  if (!bulkMixedOpen) {
                    const total = bulkKirimDocTotal();
                    setBulkMixedNaqd(String(total));
                    setBulkMixedKarta('0');
                    setBulkMixedNasiya('0');
                  }
                  setBulkMixedOpen((v) => !v);
                  setBulkPaymentMode('aralash');
                }}
              >🔀 Aralash to'lov (naqd + karta + nasiya)</button>

              {bulkMixedOpen && (
                <div className="card" style={{ marginTop: 8, background: 'var(--panel-light)' }}>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <div className="form-row" style={{ flex: 1, marginBottom: 8 }}>
                      <label>💵 Naqd</label>
                      <MoneyInput value={bulkMixedNaqd} onFocus={(e) => e.target.select()} onChange={(v) => setBulkMixedNaqd(v)} />
                    </div>
                    <div className="form-row" style={{ flex: 1, marginBottom: 8 }}>
                      <label>💳 Karta</label>
                      <MoneyInput value={bulkMixedKarta} onFocus={(e) => e.target.select()} onChange={(v) => setBulkMixedKarta(v)} />
                    </div>
                    <div className="form-row" style={{ flex: 1, marginBottom: 8 }}>
                      <label>📒 Nasiya</label>
                      <MoneyInput value={bulkMixedNasiya} onFocus={(e) => e.target.select()} onChange={(v) => setBulkMixedNasiya(v)} />
                    </div>
                  </div>
                  <div style={{
                    fontSize: 12,
                    color: Math.round((Number(bulkMixedNaqd) || 0) + (Number(bulkMixedKarta) || 0) + (Number(bulkMixedNasiya) || 0)) === Math.round(bulkKirimDocTotal()) ? 'var(--text-dim)' : 'var(--red)',
                  }}>
                    Jami: {money((Number(bulkMixedNaqd) || 0) + (Number(bulkMixedKarta) || 0) + (Number(bulkMixedNasiya) || 0))} / {money(bulkKirimDocTotal())}
                    {Math.round((Number(bulkMixedNaqd) || 0) + (Number(bulkMixedKarta) || 0) + (Number(bulkMixedNasiya) || 0)) !== Math.round(bulkKirimDocTotal()) && ' — summalar mos kelmayapti'}
                  </div>
                </div>
              )}
            </div>

            <div className="modal-actions" style={{ display: 'flex', gap: 10, marginTop: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => { if (askDiscard(bulkDirty)) closeBulk(); }}>Bekor qilish</button>
              <button
                className="btn"
                style={{ flex: 1 }}
                disabled={bulkMixedOpen && Math.round((Number(bulkMixedNaqd) || 0) + (Number(bulkMixedKarta) || 0) + (Number(bulkMixedNasiya) || 0)) !== Math.round(bulkKirimDocTotal())}
              >Saqlash</button>
            </div>
          </form>
        </div>
      )}

      {deleteModal && (
        <div className="modal-overlay" onClick={() => setDeleteModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>"{deleteModal.product.name}"ni o'chirish</h3>
            <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 14 }}>
              Bu mahsulot uchun kirim tarixi bor:
              {deleteModal.summary.naqdKartaTotal > 0 && (
                <div>💵 Naqt/karta orqali kassadan sarflangan: <b>{money(deleteModal.summary.naqdKartaTotal)}</b></div>
              )}
              {deleteModal.summary.nasiyaTotal > 0 && (
                <div>📒 Ta'minotchiga nasiya (qarz): <b>{money(deleteModal.summary.nasiyaTotal)}</b></div>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button className="btn danger" onClick={() => confirmDelete('cancel_kirim')}>
                Xato kiritilgan edi — kirim, kassa harakati va qarz to'liq bekor qilinsin
              </button>
              <button className="btn secondary" onClick={() => confirmDelete('keep_history')}>
                Yo'q, pul/qarz haqiqiy sarflangan — tarix saqlansin, faqat ro'yxatdan chiqarilsin
              </button>
              <button className="btn secondary" onClick={() => setDeleteModal(null)}>Bekor qilish</button>
            </div>
          </div>
        </div>
      )}

      {razborProduct && (
        <RazborModal
          product={razborProduct}
          locations={locations}
          defaultLocationId={saleLocationId}
          showCost={showCostPrices || user.role === 'admin'}
          onClose={() => setRazborProduct(null)}
          onDone={() => { setRazborProduct(null); load(search); }}
        />
      )}

      {historyProduct && (
        <div className="modal-overlay" onClick={() => setHistoryProduct(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720 }}>
            <h3 style={{ marginTop: 0 }}>{historyProduct.name} — harakatlar tarixi</h3>
            {!historyLoading && <ProductStats product={historyProduct} rows={historyRows} />}
            {historyLoading ? (
              <div style={{ color: 'var(--text-dim)' }}>Yuklanmoqda...</div>
            ) : (
              <table>
                <thead>
                  <tr><th>Sana</th><th>Harakat</th><th>Miqdor</th><th>Qoldiq</th><th>Kim/Nima</th><th>Kim bajardi</th></tr>
                </thead>
                <tbody>
                  {historyRows.map((m) => {
                    const meta = MOVEMENT_LABELS[m.type] || { label: m.type, color: '' };
                    return (
                      <tr key={m.id}>
                        <td>{new Date(m.created_at).toLocaleString('uz-UZ')}</td>
                        <td>
                          <span className={`badge ${meta.color}`}>{meta.label}</span>
                          {m.location_name && <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 3 }}>📍 {m.location_name}</div>}
                        </td>
                        <td style={{ color: m.quantity_delta < 0 ? 'var(--red)' : m.quantity_delta > 0 ? 'var(--green)' : undefined }}>
                          {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta} {historyProduct.unit || 'dona'}
                          {(m.unit_cost || m.unit_price) ? (
                            <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                              {m.unit_cost ? <div>tan narx: {money(m.unit_cost)}</div> : null}
                              {m.unit_price ? <div>sotuv narx: {money(m.unit_price)}</div> : null}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          {m.balance_after ?? '-'}
                          {m.location_balance_after != null && (
                            <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{m.location_name}da: {m.location_balance_after}</div>
                          )}
                        </td>
                        <td>
                          {m.supplier_name || m.customer_name || '-'}
                          {m.payment_type && <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{m.payment_type === 'boshlangich' ? "📦 oldindan bor edi (to'lovsiz)" : m.payment_type}</div>}
                          {m.note && <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{m.note}</div>}
                        </td>
                        <td>{m.performed_by || '-'}</td>
                      </tr>
                    );
                  })}
                  {historyRows.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-dim)' }}>Hali hech qanday harakat yo'q</td></tr>}
                </tbody>
              </table>
            )}
            <button className="btn secondary" style={{ width: '100%', marginTop: 10 }} onClick={() => setHistoryProduct(null)}>Yopish</button>
          </div>
        </div>
      )}

      {labelsDocId && (
        <KirimLabelsModal documentId={labelsDocId} priceOverrides={labelPrices} onClose={() => { setLabelsDocId(null); setLabelPrices(null); }} onDone={() => load(search)} />
      )}
      {adjustProduct && (
        <AdjustStockModal
          product={adjustProduct}
          locations={locations}
          defaultLocationId={locationFilter || saleLocationId}
          onClose={() => setAdjustProduct(null)}
          onSaved={() => { load(search); loadLossCount(); }}
        />
      )}
      {lossesOpen && (
        <LossesModal locations={locations} canAdjust={canAdjust} onClose={() => setLossesOpen(false)} onChanged={() => { load(search); loadLossCount(); }} />
      )}

      {labelProduct && (
        <div className="modal-overlay" onClick={() => setLabelProduct(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 380 }}>
            <h3 style={{ marginTop: 0 }}>🏷️ Narx yorlig'i — {labelProduct.name}</h3>
            <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 10 }}>
              Narx: {money(labelProduct.sale_price)}
              <div>Shtrix-kod: {labelProduct.barcode || <span style={{ color: 'var(--red)' }}>yo'q</span>}</div>
            </div>
            {!labelProduct.barcode ? (
              <button className="btn" style={{ width: '100%' }} disabled={generatingBarcode} onClick={handleGenerateBarcode}>
                {generatingBarcode ? 'Yaratilmoqda...' : '🔀 Shtrix-kod yaratish'}
              </button>
            ) : (
              <>
                <div className="form-row">
                  <label>Nechta yorliq? ({LABEL_SIZE_MM.width}×{LABEL_SIZE_MM.height} mm)</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {[1, 5, 10].map((n) => (
                      <button key={n} type="button" className={`btn ${Number(labelCopies) === n ? '' : 'secondary'}`} style={{ flex: 1 }} onClick={() => setLabelCopies(n)}>{n}</button>
                    ))}
                    <input type="number" min="1" max="200" value={labelCopies} onFocus={(e) => e.target.select()} onChange={(e) => setLabelCopies(e.target.value)} style={{ width: 80 }} />
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 10 }}>
                  Burchakda yashirin tannarx kodi chiqadi ({labelProduct.cost_currency === 'USD' ? '002 + dollar' : "001 + ming so'm"} + 3 harf).
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ flex: 1, minHeight: 52 }}
                    onClick={() => printBarcodeLabel(buildBarcodeLabelData(labelProduct), labelCopies)}
                  >
                    🖨️ Chop etish
                  </button>
                  <button
                    type="button"
                    className="btn secondary"
                    style={{ flex: 1 }}
                    onClick={() => downloadBarcodeLabelPdf(buildBarcodeLabelData(labelProduct), `yorliq-${labelProduct.id}.pdf`, labelCopies)}
                  >
                    ⬇️ PDF
                  </button>
                </div>
              </>
            )}
            <button className="btn secondary" style={{ width: '100%', marginTop: 10 }} onClick={() => setLabelProduct(null)}>Yopish</button>
          </div>
        </div>
      )}

      {transferModal && (
        <TransferModal
          products={activeProducts}
          locations={locations}
          initialProduct={transferModal.product}
          onClose={() => setTransferModal(null)}
          onDone={() => { setTransferModal(null); load(search); }}
        />
      )}

      {locationsModal && (
        <LocationsModal
          isAdmin={user.role === 'admin'}
          showCostPrices={showCostPrices}
          onClose={() => setLocationsModal(false)}
          onChanged={() => { reloadLocations(); load(search); }}
        />
      )}

      <datalist id="supplier-names-list">
        {supplierNames.map((name) => <option key={name} value={name} />)}
      </datalist>
      <datalist id="existing-product-names-list">
        {activeProducts.map((p) => <option key={p.id} value={p.name} />)}
      </datalist>
    </div>
  );
}
