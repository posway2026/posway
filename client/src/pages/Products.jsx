import ScanButton from '../components/ScanCam.jsx';
import { useScanSearch } from '../lib/scanSearch.js';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { printBarcodeLabel, downloadBarcodeLabelPdf, buildBarcodeLabelData, LABEL_SIZE_MM } from '../lib/receipt.js';
import ProductPhotos from '../components/ProductPhotos.jsx';
import MoneyInput from '../components/MoneyInput.jsx';
import WarrantyInput, { warrantyPayload, productWarranty } from '../components/WarrantyInput.jsx';
import CostInput from '../components/CostInput.jsx';
import RateReview from '../components/RateReview.jsx';
import { useLocations, stockAt, defaultKirimLocationId, LocationPicker, StockBreakdown, TransferModal, LocationsModal } from '../components/Locations.jsx';
import { usePartTypes, partTypeMeta as partTypeMetaFrom, defaultPartTypeKey, reloadPartTypes, PartTypeFilter } from '../lib/partTypes.jsx';
import { KitPartsEditor, RazborModal, SidesBox, KitStock, partShort, hasSides, emptyKitRow, kitRowsFromProduct, kitLinesError, saveKitLines } from '../components/KitEditor.jsx';
import OpeningsModal from '../components/OpeningsModal.jsx';
import { saysOpening, OPENING_ASK } from '../lib/opening.js';
import ComboModal from '../components/ComboModal.jsx';
import { useOem } from '../lib/oem.js';
import ProductStats from '../components/ProductStats.jsx';
import { ListExportButtons } from '../lib/listExport.jsx';
import SupplierInput from '../components/SupplierInput.jsx';
import { MovementDocButton, MovementDocModal } from '../components/MovementDoc.jsx';
import KirimLabelsModal from '../components/KirimLabelsModal.jsx';
import KirimProductPicker from '../components/KirimProductPicker.jsx';
import { nameKey } from '../lib/dupMatch.js';
import KirimTabs, { lastKirimWay } from '../components/KirimTabs.jsx';
import { useNewConfirm } from '../components/NewConfirm.jsx';
import PayPicker from '../components/PayPicker.jsx';
import { enterNext } from '../lib/enterNext.js';
import ExistingChoice, { suggestSeparateName, CostLayers, lineDup, dupBlock, isDupOk, joinPatch } from '../components/KirimExistingChoice.jsx';
import GoodsMoneyLink, { useOpenGoods, GOODS_CHANGED } from '../components/GoodsMoneyLink.jsx';
import { TypeSelect, BrandInput, ModelInput, keepNewType } from '../components/ProductFields.jsx';
import { useXlHead } from '../lib/xlHead.js';
import KirimImport from '../components/KirimImport.jsx';
import KirimCostHint, { confirmBigCostChanges } from '../components/KirimCostHint.jsx';
import { loadDraft, clearDraft, useDraftAutosave, DRAFT_BANNER_STYLE } from '../lib/drafts.js';
import { lineFromAi } from '../lib/aiKirim.js';
import { lineWhole, lineFactor, baseCost, baseLine, baseLines, findProd, lineTotal, WholeSwitch } from '../lib/wholeLine.jsx';
import { useMarkup, withMarkup, lineWithMarkup, newPriceForExisting } from '../lib/markup.js';
import MarkupHint from '../components/MarkupHint.jsx';
import { AiCandidatesHint, AiSalePriceRow } from '../components/TezKirimBox.jsx';

// (2026-12-10) Tugallanmagan ish qoralamalari (F2 → kassa → qaytish).
const DRAFT_FORM = 'product_form';
const DRAFT_KIRIM = 'product_kirim';
const DRAFT_BULK = 'bulk_kirim';
import { AdjustStockModal, LossesModal } from '../components/StockLossModals.jsx';
import { som } from '../lib/som.js';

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

// "Kam qolgan" qoidasi — serverdagi lib/lowRule.js bilan bir xil bo'lishi shart.
function isLow(p) {
  return !p.is_deleted && p.kit_parent_id == null && !p.is_combo && (Number(p.quantity) || 0) <= (Number(p.min_quantity) || 0);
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
const qty3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

const MOVEMENT_LABELS = {
  kirim: { label: '📥 Kirim', color: 'green' },
  sotuv: { label: '🛒 Sotuv', color: 'red' },
  qaytarish: { label: '↩️ Qaytarish', color: 'orange' },
  hisobdan_chiqarish: { label: "🗑️ Hisobdan chiqarish", color: 'red' },
  tuzatish: { label: "✏️ Tuzatish", color: 'orange' },
  kirim_bekor: { label: '❌ Kirim bekor qilindi', color: 'red' },
  kochirish: { label: "⇄ Ko'chirish", color: 'blue' },
  filialga: { label: "🚚 Filialga jo'natildi", color: 'blue' },
  filialdan: { label: '📦 Filialdan keldi', color: 'blue' },
  birlashtirish: { label: "🔗 Bittasiga qo'shildi", color: 'blue' },
  razbor: { label: '🔧 Razbor', color: 'blue' },
  yigish: { label: "🧩 Yig'ildi", color: 'blue' },
  taminotchiga: { label: "↩️ Ta'minotchiga", color: 'orange' },
  yaroqsiz: { label: '🗑️ Yaroqsiz (sanashda)', color: 'red' },
  yoqotildi: { label: "🔍 Yo'qolgan", color: 'red' },
  topildi: { label: '✅ Topildi', color: 'green' },
};

// Bugungi sana qurilma (Toshkent) vaqti bo'yicha — UTC emas.
function localTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// (2026-12-24) Tahrirlashda hamma partiya tannarxi: eskisi va hozirgisi.
function EditLayers({ product, factor }) {
  const rows = [];
  for (const l of product?.cost_layers || []) {
    const last = rows[rows.length - 1];
    if (last && Math.round(last.c) === Math.round(l.c)) last.q += l.q; else rows.push({ q: l.q, c: l.c });
  }
  if (rows.length < 2) return null;
  return (
    <div className="span-all edit-layers">
      <b>Tan narx partiyalari:</b>
      {rows.map((l, i) => <span key={i}>{i === rows.length - 1 ? '🆕 Hozirgi' : '🕘 Oldingi'}: {Math.round((l.q / factor) * 1000) / 1000} ta × <b>{som(l.c * factor)}</b></span>)}
      <small>Avval oldingisi sotiladi. Yuqoridagi «Tan narx» faqat hozirgisini o'zgartiradi.</small>
    </div>
  );
}

export default function Products() {
  const [products, setProducts] = useState([]); // ekrandagi ro'yxat: qidiruv yozilsa — faqat topilganlari
  // (2026-12-24) Hamma mahsulot. Oynalar (yangi, kirim, kombo) shundan foydalanadi:
  // qidiruv yozib qo'yilgan bo'lsa ham do'konda bor mahsulot topiladi.
  const [goods, setGoods] = useState([]);
  const [search, setSearch] = useState('');
  const scanRef = useScanSearch((code) => { setSearch(code); load(code, true); });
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
  // (2026-12-15) Foyda foizi jadvali (Sozlamalar → 💰 Foyda foizi).
  const markup = useMarkup();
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
  const [historyDoc, setHistoryDoc] = useState(null);
  // (6) Shtrix-kod / narx yorlig'i chop etish oynasi.
  const [labelProduct, setLabelProduct] = useState(null);
  const [openingsOpen, setOpeningsOpen] = useState(false);
  const [kitOpen, setKitOpen] = useState({}); // komplekt qismlari ochilgan qatorlar
  const [labelCopies, setLabelCopies] = useState(1);
  // Dollar kursi va kurs o'zgargandan keyin narxni ko'rib chiqish.
  const [usdRate, setUsdRate] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);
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
  const xlHeadRef = useXlHead();
  const [labelsItems, setLabelsItems] = useState(null); // (2026-12-18) «do'konda bor yuk» etiketkasi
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
  const openGoods = useOpenGoods();
  const [goodsLink, setGoodsLink] = useState({});
  const oem = useOem();
  const [comboModal, setComboModal] = useState(null); // true — yangi, {..} — tahrirlash
  const partTypeMeta = (key) => partTypeMetaFrom(partTypes, key);
  const validPartType = (key) => keepNewType(partTypes, key, defaultPartTypeKey(partTypes));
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
    if (draftsChecked.current || goods.length === 0) return;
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
      const p = goods.find((x) => String(x.id) === String(k.productId));
      if (p) {
        setKirimProduct(p);
        setKirimForm(k.kirimForm || {});
        if (k.kirimLocationId != null) setKirimLocationId(k.kirimLocationId);
        setRestored((r) => ({ ...r, kirim: true }));
      } else clearDraft(DRAFT_KIRIM);
    }
  }, [goods]);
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
        setBulkDocNote(rec.note || '');
        setBulkKirimLines(rec.items.length ? rec.items.map((it) => lineFromAi(it, emptyBulkKirimLine())) : [emptyBulkKirimLine()]);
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
  }, [bulkKirimModal, locations, bulkLocationId]); // eslint-disable-line react-hooks/exhaustive-deps

  const askDiscard = (dirty) => !dirty || confirm("Yozilganlar o'chib ketadi. Bekor qilinsinmi?");

  const loadNo = useRef(0);
  function load(s, typing = false) {
    // (yangi) O'chirilgan mahsulotlar ham ko'rinsin (xiraroq) — shu bilan
    // xato bosilgan o'chirishni "Tiklash" orqali qaytarish mumkin bo'ladi.
    loadNo.current += 1;
    const no = loadNo.current; // sekin kelgan eski javob yangisining ustiga tushmasin
    const get = (q, set) => api.listProducts(q, true).then((rows) => { if (no === loadNo.current) set(rows.map(normalizeProduct)); }).catch(() => {});
    const all = (rows) => { setGoods(rows); if (!s) setProducts(rows); };
    if (s) get(s, setProducts);
    if (!s || !typing) api.listProducts('', true).then((rows) => { const l = rows.map(normalizeProduct); if (no === loadNo.current) all(l); else setGoods(l); }).catch(() => {});
  }

  useEffect(() => { load(); loadUsdRate(); }, []);
  function loadUsdRate() {
    api.getUsdRate().then((r) => setUsdRate(Number(r.rate) || 0)).catch(() => {});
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
      freshSession();
      const res = await api.stockIn(kirimProduct.id, {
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
      noteKirim(res, kirimProduct.id, Number(kirimForm.quantity || 0) * f, Number(kirimForm.unit_cost || 0) / f);
      closeKirim();
      load(search);
      askLabels();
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
    by_whole: true, // ikki xil rejimda soni/narx komplekt bo'yicha (lib/wholeLine.jsx)
      key: Math.random().toString(36).slice(2),
      isNew: false,
      product_id: '',
      new_product_name: '',
      new_product_brand: '',
      new_product_part_type: 'original',
      new_product_car_models: '',
      new_product_barcode: '',
      new_product_oem: '',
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

  // (2026-12-21) 📊 Excel'dan kirim — shu sahifadan. Bitta kirim
  // bo'lsa tayyor to'lgan kirim oynasi darhol ochiladi.
  const [importOpen, setImportOpen] = useState(false);
  function onImported(r) {
    setImportOpen(false);
    navigate(r.ids.length === 1 ? `/mahsulotlar?kutilayotgan=${r.ids[0]}` : '/kutilayotgan-kirimlar');
  }

  function openBulkKirimModal() {
    setRestored((r) => ({ ...r, bulk: false }));
    setBulkKirimSupplier('');
    setBulkDocDate(localTodayStr());
    setBulkDocNote('');
    setBulkKirimLines([emptyBulkKirimLine()]);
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
    setBulkKirimLines((lines) => lines.map((l) => (l.key === key ? lineWithMarkup(l, patch, markup) : l)));
  }

  function bulkLineUnit(line) {
    const w = lineWhole(line, findProd(line, goods));
    if (w && line.by_whole) return w.label;
    if (line.isNew) return line.new_product_unit || 'dona';
    const p = goods.find((pp) => pp.id == line.product_id);
    return p?.unit || 'dona';
  }

  function bulkKirimDocTotal() {
    return bulkKirimLines.reduce((s, l) => s + lineTotal(l, findProd(l, goods), usdRate), 0);
  }

  function addBulkKirimLine() {
    setBulkKirimLines((lines) => [...lines, emptyBulkKirimLine()]);
  }

  function removeBulkKirimLine(key) {
    setBulkKirimLines((lines) => (lines.length > 1 ? lines.filter((l) => l.key !== key) : lines));
  }

  const [askNew, newAsk] = useNewConfirm();
  const bulkSaving = useRef(false);
  async function handleBulkAddKirim(e) {
    e.preventDefault();
    if (bulkSaving.current) return; // ikki marta bosilsa ikki marta yozilmasin
    bulkSaving.current = true;
    try { await saveBulk(); } finally { bulkSaving.current = false; }
  }
  async function saveBulk() {
    // Ikki xil rejimdagi qatorlar 1 asosiy birlikka (dona, litr) o'tkaziladi.
    const lines = baseLines(bulkKirimLines, goods, usdRate);
    const isOpening = bulkPaymentMode === 'boshlangich';
    if (!isOpening && !bulkKirimSupplier.trim()) {
      alert("Ta'minotchi nomini kiriting");
      return;
    }

    // (2026-12-10) Tan narx eskisidan 2 barobardan ko'p farq qilsa — so'raymiz.
    const dupMsg = dupBlock(bulkKirimLines, goods, (l) => validPartType(l.new_product_part_type));
    if (dupMsg) { alert(dupMsg); return; }
    // «Yangi» belgilanganlari: rostdan yangimi — aniq tasdiq (o'xshashlari bilan).
    const r = await askNew(lines.filter((l) => l.isNew).map((l) => ({ key: l.key, name: l.new_product_name, qty: l.quantity, unit: l.new_product_unit })), goods);
    if (!r) return;
    if (r !== 'ok') { updateBulkKirimLine(r.key, joinPatch(bulkKirimLines.find((l) => l.key === r.key), r.product)); return; }
    if (!confirmBigCostChanges(lines, goods)) return;

    for (const line of lines) {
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

    const kitErr = kitLinesError(lines);
    if (kitErr) { alert(kitErr); return; }
    // (2026-12-14) Aytilgan yangi sotish narxlari (mavjud mahsulotlar) va kutilayotgan kirim.
    const aiPrices = lines.map((l) => (!l.isNew && l.product_id && Number(l.ai_sale_price) > 0 ? Math.round(Number(l.ai_sale_price)) : null));
    const pendingId = bulkPending?.id ?? null;

    // "Oldindan bor edi": ta'minotchi va to'lovsiz — alohida yo'l.
    if (isOpening) {
      try {
        const savedOpening = await api.openingStock({
          location_id: bulkLocationId ?? undefined,
          note: bulkDocNote,
          supplier_name: bulkKirimSupplier.trim() || undefined,
          pending_kirim_id: pendingId ?? undefined,
          items: lines.map((line) => ({
            product_id: line.isNew ? null : line.product_id || null,
            new_product_name: line.isNew ? line.new_product_name : null,
            new_product_brand: line.isNew ? line.new_product_brand : undefined,
            new_product_part_type: line.isNew ? validPartType(line.new_product_part_type) : undefined,
            new_product_car_models: line.isNew ? line.new_product_car_models : undefined,
            new_product_barcode: line.isNew ? (line.new_product_barcode || '').trim() || undefined : undefined, new_product_oem: line.isNew ? line.new_product_oem || undefined : undefined, dup_ok: line.isNew ? isDupOk(line) || undefined : undefined,
          ...(line.isNew ? {} : { add_oem: line.new_product_oem || undefined, add_car_models: line.new_product_car_models || undefined, add_brand: line.new_product_brand || undefined }),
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
        if (lines.some((l) => l.isNew && String(l.new_product_part_type).startsWith('new:'))) reloadPartTypes();
        closeBulk();
        await saveKitLines(lines, savedOpening?.product_ids);
        // Aytilgan yangi sotish narxlari.
        const failed = [];
        for (let i = 0; i < aiPrices.length; i++) {
          const pid = savedOpening && Array.isArray(savedOpening.product_ids) ? savedOpening.product_ids[i] : null;
          if (!aiPrices[i] || pid == null) continue;
          try { await api.markPriceReviewed(pid, { sale_price: aiPrices[i] }); } catch { failed.push(lines[i]); }
        }
        if (failed.length) alert("Qoldiq saqlandi, lekin ba'zi sotish narxlarini o'zgartirib bo'lmadi — Mahsulotlar → Tahrirlash orqali qo'ying.");
        if (pendingId != null) window.dispatchEvent(new Event('posway-pendingkirims-changed'));
        load(search);
        // (2026-12-18) «Do'konda bor yuk»dan keyin ham narx va etiketka oynasi ochiladi.
        if (savedOpening && Array.isArray(savedOpening.product_ids) && savedOpening.product_ids.length) {
          const its = savedOpening.product_ids.map((pid, i) => ({ product_id: pid, quantity: +lines[i]?.quantity || 0, unit_cost: +lines[i]?.unit_cost || 0 }));
          setLabelPrices(null);
          setLabelsItems(its);
        }
      } catch (err) {
        alert(err.message || "Saqlashda xatolik yuz berdi");
      }
      return;
    }

    // Izohda «oldindan bor» deyilgan bo'lsa, to'lov yozilmaydi.
    const paidOk = saysOpening(bulkDocNote);
    if (paidOk && !confirm(OPENING_ASK)) return;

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
        paid_ok: paidOk || undefined, advance_id: goodsLink.advance_id || undefined, trip_id: goodsLink.trip_id || undefined,
        date: can('orqa_sana') ? bulkDocDate : undefined,
        note: bulkDocNote,
        location_id: bulkLocationId ?? undefined,
        payment,
        pending_kirim_id: pendingId ?? undefined,
        items: lines.map((line) => ({
          product_id: line.isNew ? null : line.product_id || null,
          new_product_name: line.isNew ? line.new_product_name : null,
          new_product_brand: line.isNew ? line.new_product_brand : undefined,
          new_product_part_type: line.isNew ? validPartType(line.new_product_part_type) : undefined,
          new_product_car_models: line.isNew ? line.new_product_car_models : undefined,
          new_product_barcode: line.isNew ? (line.new_product_barcode || '').trim() || undefined : undefined, new_product_oem: line.isNew ? line.new_product_oem || undefined : undefined, dup_ok: line.isNew ? isDupOk(line) || undefined : undefined,
          ...(line.isNew ? {} : { add_oem: line.new_product_oem || undefined, add_car_models: line.new_product_car_models || undefined, add_brand: line.new_product_brand || undefined }),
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
      if (lines.some((l) => l.isNew && String(l.new_product_part_type).startsWith('new:'))) reloadPartTypes();
      if (goodsLink.advance_id || goodsLink.trip_id) window.dispatchEvent(new Event(GOODS_CHANGED));
      if (saved?.link_note) alert(saved.link_note);
      setGoodsLink({});
      closeBulk();
      await saveKitLines(lines, saved?.product_ids);
      load(search);
      if (pendingId != null) window.dispatchEvent(new Event('posway-pendingkirims-changed'));
      const overrides = {};
      aiPrices.forEach((said, i) => {
        const pid = saved && Array.isArray(saved.product_ids) ? saved.product_ids[i] : null;
        // Aytilgan narx bo'lmasa va tan narx o'zgargan bo'lsa — foiz jadvalidagi yangi narx.
        const l = lines[i];
        const price = said || (l && !l.isNew ? newPriceForExisting(markup, goods.find((x) => String(x.id) === String(l.product_id)), l.unit_cost) : null);
        if (price && pid != null) overrides[String(pid)] = price;
      });
      setLabelPrices(Object.keys(overrides).length ? overrides : null);
      if (saved && saved.document_id) setLabelsDocId(saved.document_id);
      api.listSupplierDebts().then((rows) => { setSupplierNames(rows.map((r) => r.supplier_name)); setSupplierRows(rows); }).catch(() => {});
    } catch (err) {
      alert(err.message || "Kirim qo'shishda xatolik yuz berdi");
    }
  }

  // Shu oynada ketma-ket kiritilganlar (yangi yoki boriga qo'shilgan).
  const [formDone, setFormDone] = useState([]);
  // Shu oynadagi kirimlar: ta'minotchida bitta ro'yxat bo'lib turadi, etiketkasi oxirida bir yo'la so'raladi.
  const kirimSession = useRef({ opening_id: null, document_id: null, items: [] });
  const freshSession = () => { kirimSession.current = { opening_id: null, document_id: null, items: [] }; };
  const sessionIds = () => ({ opening_id: kirimSession.current.opening_id ?? undefined, document_id: kirimSession.current.document_id ?? undefined });
  function noteKirim(res, product_id, quantity, unit_cost) {
    const k = kirimSession.current;
    if (res?.opening_id) k.opening_id = res.opening_id;
    if (res?.document_id) { if (k.document_id && k.document_id !== res.document_id) k.many = true; k.document_id = res.document_id; }
    if (Number(quantity) > 0) k.items.push({ product_id, quantity: Number(quantity), unit_cost: Number(unit_cost) || 0 });
  }
  function askLabels() {
    const { items, document_id, opening_id, many } = kirimSession.current;
    freshSession();
    if (!items.length || !canEdit) return;
    setLabelPrices(null);
    if (document_id && !opening_id && !many) setLabelsDocId(document_id);
    else setLabelsItems(items);
  }
  const nameRef = useRef(null);
  const dupRef = useRef(null);
  // Mahsulot qo'shish: bitta tugma, ichida uch usul (ro'yxat, bittalab, Excel).
  const kirimWays = [...(canKirim ? ['royxat'] : []), ...(canEdit ? ['bitta'] : []), ...(canKirim ? ['excel'] : [])];
  function openWay(way) {
    if (way === 'bitta') openNew();
    else if (way === 'excel') setImportOpen(true);
    else openBulkKirimModal();
  }
  function switchWay(way) {
    if (modalOpen) { if (!askDiscard(formDirty)) return; closeForm(); }
    if (bulkKirimModal) { if (!askDiscard(bulkDirty)) return; closeBulk(); }
    setImportOpen(false);
    openWay(way);
  }
  function openNew() {
    setFormDone([]);
    freshSession();
    setRestored((r) => ({ ...r, form: false }));
    setForm({ ...empty, part_type: defaultPartTypeKey(partTypes), kit_enabled: false, kit_rows: [emptyKitRow()] });
    setFormLocationId(defaultKirimLocationId(locations, saleLocationId));
    setEditingId(null);
    setModalOpen(true);
  }

  function openEdit(p) {
    setFormDone([]);
    freshSession();
    if (p.is_combo) { setComboModal(p); return; }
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

  // Yangi mahsulot oynasida: do'konda bormi? (nomi, turi, brendi, OEM va shtrix-kodi bo'yicha)
  const joinProd = !editingId && form.join_id ? goods.find((x) => x.id === form.join_id && !x.is_deleted) : null;
  const formDup = modalOpen && !editingId && !joinProd
    ? lineDup({ isNew: true, new_product_name: form.name, new_product_brand: form.brand, new_product_oem: form.oem_text, new_product_barcode: form.barcode, dup_ok: form.dup_ok }, goods, validPartType(form.part_type))
    : null;

  function pickJoin(p) {
    const cost = Number(p.costPrice) || 0;
    const wrote = Number(form.costPrice ?? form.purchase_price ?? 0) > 0;
    setForm({
      ...form, join_id: p.id, dup_ok: '', unit: p.unit || 'dona', dual_mode: false, kit_enabled: false,
      ...(wrote || !(cost > 0) ? {} : { costPrice: cost, purchase_price: cost, cost_currency: 'UZS', cost_usd: '' }),
      ...(Number(form.sale_price) > 0 ? {} : { sale_price: Number(p.sale_price) || 0 }),
    });
  }

  // Do'konda bor mahsulotga shu oynaning o'zidan kirim.
  async function saveJoin() {
    const qty = Number(form.quantity || 0);
    const cost = Number(form.costPrice ?? form.purchase_price ?? 0) || 0;
    if (!(qty > 0)) { alert("Nechta qo'shilishini yozing (Qoldiq soni)"); return false; }
    if (!(cost > 0)) { alert('Tan narxni yozing'); return false; }
    const res = await api.stockIn(joinProd.id, {
      ...sessionIds(),
      quantity: qty,
      unit_cost: cost,
      cost_currency: form.cost_currency === 'USD' ? 'USD' : 'UZS',
      cost_usd: form.cost_currency === 'USD' ? Number(form.cost_usd) || 0 : undefined,
      payment_type: form.payment_type,
      supplier_name: form.supplier_name,
      supplier_phone: form.supplier_phone || undefined,
      location_id: formLocationId ?? undefined,
    });
    noteKirim(res, joinProd.id, qty, form.cost_currency === 'USD' ? Math.round((Number(form.cost_usd) || 0) * usdRate) : cost);
    const price = Number(form.sale_price || 0);
    const old = Number(joinProd.sale_price) || 0;
    if (price > 0 && price !== old && confirm(`Sotish narxi ${money(old)} edi. ${money(price)} qilinsinmi?`)) {
      await api.markPriceReviewed(joinProd.id, { sale_price: price }).catch((err) => alert(`Kirim saqlandi, lekin narx o'zgarmadi: ${err.message}`));
    }
    return true;
  }

  // Saqlangandan keyin: oyna yopiladi yoki keyingi mahsulot uchun tozalanadi.
  // Joyi, to'lov turi, ta'minotchi va turi qoladi — qayta tanlash shart emas.
  function afterSave(again, text) {
    load(search);
    if (!again) { closeForm(); askLabels(); return; }
    clearDraft(DRAFT_FORM);
    setRestored((r) => ({ ...r, form: false }));
    setFormDone((l) => [...l, text]);
    setForm({
      ...empty, part_type: validPartType(form.part_type), kit_enabled: false, kit_rows: [emptyKitRow()],
      payment_type: form.payment_type, supplier_name: form.supplier_name, supplier_phone: form.supplier_phone, cost_currency: form.cost_currency,
    });
    setTimeout(() => { nameRef.current?.focus(); nameRef.current?.closest('.modal')?.scrollTo({ top: 0 }); }, 0);
  }

  const savingRef = useRef(false);
  async function handleSave(e) {
    e.preventDefault();
    if (savingRef.current) return; // ikki marta bosilsa ikki marta yozilmasin
    savingRef.current = true;
    try { await saveForm(e.nativeEvent?.submitter?.value === 'yana'); } finally { savingRef.current = false; }
  }

  async function saveForm(again) {
    if (formDup) {
      dupRef.current?.scrollIntoView({ block: 'center' });
      dupRef.current?.classList.remove('is-shake'); void dupRef.current?.offsetWidth; dupRef.current?.classList.add('is-shake');
      return;
    }
    if (!editingId && !joinProd && !(form.dup_ok && form.dup_ok === nameKey(form.name))) {
      const r = await askNew([{ key: 'form', name: form.name, qty: form.quantity, unit: form.unit }], goods, { onlyAlike: true });
      if (!r) return;
      if (r !== 'ok') { pickJoin(r.product); return; }
    }
    const doneText = `${joinProd ? joinProd.name : form.name} — ${Number(form.quantity || 0)} ${form.unit || 'dona'}${joinProd ? " (boriga qo'shildi)" : ''}`;
    if (joinProd) {
      if (Number(form.sale_price) > 0 && Number(form.sale_price) < Number(form.costPrice) && !confirm(`Diqqat! Sotish narxi (${money(form.sale_price)}) tan narxdan (${money(form.costPrice)}) past. Shunday davom etilsinmi?`)) return;
      try { if (await saveJoin()) afterSave(again, doneText); } catch (err) { alert(err.message || 'Saqlashda xatolik yuz berdi'); }
      return;
    }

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
    delete payload.oem_text;
    payload.oem_codes = form.oem_text ?? form.oem_codes ?? [];
    delete payload.sale_auto;
    delete payload.join_id;
    payload.dup_ok = !!form.dup_ok && form.dup_ok === nameKey(form.name);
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
        const was = String(goods.find((x) => x.id === editingId)?.brand || '').trim();
        const now = String(form.brand || '').trim();
        const others = was && now && was !== now ? goods.filter((x) => x.id !== editingId && String(x.brand || '').trim() === was).length : 0;
        if (others > 0 && confirm(`«${was}» yana ${others} ta mahsulotda bor. Hammasida «${now}» qilinsinmi?`)) payload.rename_brand = true;
        await api.updateProduct(editingId, payload);
      } else {
        const created = await api.createProduct({ ...payload, ...sessionIds() });
        savedId = created?.id;
        noteKirim(created, savedId, payload.quantity, payload.cost_currency === 'USD' ? Math.round((payload.cost_usd || 0) * usdRate) : payload.costPrice);
      }
      if (savedId && (form.kit_enabled || form.had_kit)) {
        await api.saveProductKit(savedId, kitRows.map((r) => ({
          product_id: r.product_id ?? undefined,
          name: String(r.name).trim(),
          qty_per: Number(String(r.qty_per).replace(',', '.')),
          sale_price: Number(r.sale_price || 0),
          cost_share: r.cost_share || null,
        })));
      }
      afterSave(again && !editingId, doneText);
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
  const toReview = activeProducts.filter((p) => p.price_review);
  // Joy filtri tanlangan bo'lsa — statistika va ro'yxat faqat shu joy bo'yicha.
  const scopedProducts = locationFilter ? activeProducts.filter((p) => stockAt(p, locationFilter) > 0) : activeProducts;
  const stats = {
    typeCount: scopedProducts.length,
    totalUnits: Math.round(scopedProducts.reduce((s, p) => s + qtyOf(p), 0) * 1000) / 1000,
    costValue: scopedProducts.reduce((s, p) => s + qtyOf(p) * (Number(p.cost_avg ?? p.costPrice) || 0), 0),
    saleValue: scopedProducts.reduce((s, p) => s + qtyOf(p) * (Number(p.sale_price) || 0), 0),
    lowStockCount: activeProducts.filter(isLow).length,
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
    visibleProducts = visibleProducts.filter(isLow);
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

  // Hali ochilmagan komplekt qismining tannarxi — komplektdagi ulushi.
  const partCostOf = (p) => Number(goods.find((k) => k.id === p.kit_parent?.id)?.kit_parts_info?.find((x) => x.product_id === p.id)?.allocated_unit_cost) || 0;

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
      units += q; sum += q * (Number(p.sale_price) || 0); costSum += q * (Number(p.cost_avg ?? p.costPrice) || 0);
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

  // (2026-12-24) Komplekt bitta qator: qismlari (o'ng/chap) ostida, bosilganda ochiladi.
  const shownIds = new Set(visibleProducts.map((p) => p.id));
  const tableRows = visibleProducts.filter((p) => !(p.kit_parent && shownIds.has(p.kit_parent.id))).flatMap((p) => (
    p.is_kit && kitOpen[p.id] ? [p, ...(p.kit_parts_info || []).map((k) => goods.find((x) => x.id === k.product_id)).filter(Boolean).map((x) => ({ ...x, under_kit: true }))] : [p]));
  let rowNo = 0;

  // Brend ustuni — birorta mahsulotda brend yozilgan bo'lsagina.
  const hasBrand = visibleProducts.some((p) => String(p.brand || '').trim());

  return (
    <div className="xl-page">
      {/* (2026-12-18) Excel ko'rinishi: tepada qotib turadigan ixcham qator —
          sarlavha, qisqa ma'lumot va tugmalar. Hisob-kitob o'zgarmaydi. */}
      <div className="topbar xl-head" ref={xlHeadRef}>
        <h2 style={{ margin: 0 }}>Mahsulotlar</h2>
        <div className="xl-chips">
          <span className="xl-chip">Turi: <b>{stats.typeCount}</b></span>
          <span className="xl-chip">Miqdor: <b>{stats.totalUnits}</b></span>
          <span className="xl-chip">Tan narx: <b>{showCostPrices ? som(stats.costValue) : '••••••'}</b></span>
          <span className="xl-chip">Sotish: <b>{som(stats.saleValue)}</b></span>
          <span className="xl-chip">Foyda: <b style={{ color: 'var(--green)' }}>{showCostPrices ? som(stats.potentialProfit) : '••••••'}</b></span>
          <span className="xl-chip">Kam qolgan: <b style={{ color: stats.lowStockCount > 0 ? 'var(--red)' : undefined }}>{stats.lowStockCount}</b></span>
        </div>
        <div className="xl-head-btns">
          <ListExportButtons getData={exportData} />
          {canMove && locations.length > 1 && <button className="btn secondary" onClick={() => setTransferModal({ product: null })}>⇄ Ko'chirish</button>}
          <button className="btn secondary" onClick={() => setLocationsModal(true)}>🏬 Joylar</button>
          {canKirim && <button className="btn secondary" onClick={() => setOpeningsOpen(true)}>📦 Oldindan bor</button>}
          <button className="btn secondary" onClick={() => setLossesOpen(true)}>📦 Yo'qolganlar{openLossCount > 0 ? ` (${openLossCount})` : ''}</button>
          {canEdit && <button className="btn secondary" onClick={() => setComboModal(true)}>🎁 Kombo</button>}
          {kirimWays.length > 0 && <button className="btn" onClick={() => openWay(lastKirimWay(kirimWays))}>📥 Mahsulot kirim</button>}
        </div>
      {/* Qidiruv, turi, joy, saralash — bitta qatorda. */}
      <div className="xl-filters">
        <input
          ref={scanRef}
          placeholder="🔍 Qidirish: nomi, brend, mashina yoki skaner..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); load(e.target.value, true); }}
          className="xl-search"
        />
        <ScanButton onCode={(code) => { setSearch(code); load(code, true); }} />
        {canSeeCost && (
          <button type="button" className="btn secondary" onClick={() => setShowCostPrices((v) => !v)} title="Tan narxni ko'rsatish / yashirish">
            {showCostPrices ? '🙈 Yashirish' : '👁️ Tan narx'}
          </button>
        )}
        <PartTypeFilter types={partTypes} value={typeFilter} onChange={setTypeFilter} counts={typeCounts} />
        {locations.length > 1 && (
          <select value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)} title="Joy">
            <option value="">Hamma joylar</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        )}
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} title="Saralash">
          <option value="created_desc">Yangi qo'shilganlar avval</option>
          <option value="name">Alfabet (A-Z)</option>
          <option value="created_asc">Eski qo'shilganlar avval</option>
          <option value="qty_asc">Qoldiq: kamdan-ko'pga</option>
          <option value="qty_desc">Qoldiq: ko'pdan-kamga</option>
        </select>
        <button type="button" className={`btn ${showLowStockOnly ? '' : 'secondary'}`} onClick={() => setShowLowStockOnly((v) => !v)}>⚠️ Kam qolganlar</button>
        <button type="button" className={`btn ${showStaleOnly ? '' : 'secondary'}`} onClick={() => setShowStaleOnly((v) => !v)} title="Oxirgi 30 kunda sotilmagan mahsulotlar">🐌 30+ kun sotilmagan</button>
      </div>
      </div>


      {/* Kurs o'zgargach narxi qayta ko'rilishi kerak bo'lgan mahsulotlar.
          Kursning o'zi — Sozlamalar → Dollar kursi (2026-12-18). */}
      {toReview.length > 0 && (
        <button type="button" className="btn danger" style={{ width: '100%', marginBottom: 16, minHeight: 54 }} onClick={() => setReviewOpen(true)}>
          ⚠️ {toReview.length} ta mahsulot tannarxi kurs bo'yicha o'zgardi — narxni qayta ko'ring
        </button>
      )}

      {reviewOpen && (
        <div className="modal-overlay" onClick={() => setReviewOpen(false)}>
          <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>💵 Kurs o'zgardi — narxni qayta ko'rib chiqing</h3>
            <RateReview products={toReview} onChanged={() => load(search)} onLabel={openLabel} />
            <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 12 }} onClick={() => setReviewOpen(false)}>Yopish</button>
          </div>
        </div>
      )}

      <div className="card xl-card">
        <table className="stack-table xl-table">
          <thead>
            <tr>
              <th className="xl-num">№</th><th className="xl-grow">Nomi</th>{hasBrand && <th>Brend</th>}<th>Turi</th><th className="xl-r">Tan narx</th><th className="xl-r">Narx</th><th>Qoldiq</th><th>Amallar</th>
            </tr>
          </thead>
          <tbody>
            {tableRows.map((p) => (
              <tr key={p.id} className={p.under_kit ? 'kit-part-row' : undefined} style={p.is_deleted ? { opacity: 0.5 } : undefined}>
                <td className="xl-num">{p.under_kit ? '↳' : (rowNo += 1)}</td>
                <td className="stack-title">
                  {p.name}
                  {p.is_deleted && <span className="badge" style={{ fontSize: 10, marginLeft: 6 }}>O'chirilgan</span>}
                  {p.is_kit && <button type="button" className="kit-toggle" onClick={() => setKitOpen((o) => ({ ...o, [p.id]: !o[p.id] }))}>{kitOpen[p.id] ? '▾' : '▸'} {(p.kit_parts_info || []).length <= 3 ? (p.kit_parts_info || []).map((k) => partShort(p.name, k.name)).join(' / ') : `${p.kit_parts_info.length} ta qism`}</button>}
                  {p.kit_parent && !p.under_kit && <div style={{ fontSize: 12, color: 'var(--blue)' }}>🔧 «{p.kit_parent.name}» qismi</div>}
                  {p.is_combo && <div style={{ fontSize: 12, color: 'var(--blue)' }}>🎁 kombo: {(p.combo_parts_info || []).map((k) => `${k.name} ×${k.qty_per}${k.missing ? " (o'chirilgan!)" : ''}`).join(', ')}</div>}
                  {oem.enabled && p.oem_codes?.length > 0 && <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>🔩 {p.oem_codes.join(', ')}</div>}
                  {(p.car_models || p.barcode) && (
                    <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>
                      {p.car_models}{p.car_models && p.barcode ? ' · ' : ''}{p.barcode ? `🏷️ ${p.barcode}` : ''}
                    </div>
                  )}
                </td>
                {hasBrand && <td data-label="Brend">{p.brand}</td>}
                <td data-label="Turi">
                  <span className={`badge ${partTypeMeta(p.part_type).color}`}>
                    {partTypeMeta(p.part_type).label}
                  </span>
                </td>
                <td data-label="Tan narx" className="xl-r">
                  {showCostPrices ? som(p.costPrice ?? p.purchase_price ?? 0) : '••••••'}
                  {showCostPrices && p.cost_currency === 'USD' && <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>${p.cost_usd}</div>}
                  {showCostPrices && wholeFactor(p) > 1 && (
                    <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>1 {p.whole_label || 'butun'}: {som((Number(p.costPrice) || 0) * wholeFactor(p))}</div>
                  )}
                  {showCostPrices && <CostLayers product={p} factor={wholeFactor(p)} />}
                  {p.price_review && <div className="badge red" style={{ fontSize: 10, marginTop: 4 }}>narxni ko'ring</div>}
                </td>
                <td data-label="Narx" className="xl-r">
                  {p.dual_mode ? (
                    <>
                      {som(p.whole_price)} / {p.whole_label || 'butun'}
                      <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{som(p.sale_price)} / {p.unit}</div>
                    </>
                  ) : som(p.sale_price)}
                </td>
                <td data-label="Qoldiq">
                  <span className={`badge ${isLow(p) || (p.is_combo && !(p.kit_sellable_qty > 0)) ? 'red' : 'green'}`}>{Math.round((p.is_combo ? p.kit_sellable_qty || 0 : qtyOf(p)) * 1000) / 1000} {p.unit || 'dona'}</span>
                  {p.is_combo ? <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>ichidagilari yetgancha</div> : p.is_kit && !locationFilter ? <KitStock product={p} /> : p.kit_parent && !locationFilter && p.kit_sellable_qty > qtyOf(p) ? <div style={{ fontSize: 13, color: 'var(--blue)' }}>+{Math.round((p.kit_sellable_qty - Math.max(0, Number(p.shop_qty ?? qtyOf(p)))) * 1000) / 1000} komplekt ichida</div> : locationFilter
                    ? <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>jami: {p.quantity}</div>
                    : <StockBreakdown product={p} locations={locations} />}
                </td>
                {(
                  <td className="actions-cell"><div className="actions-wrap">
                    {p.is_deleted ? (
                      canDelete && <button className="btn secondary" onClick={() => api.restoreProduct(p.id).then(() => load(search))}>Tiklash</button>
                    ) : (
                      <>
                        {canKirim && !p.is_combo && <button className="btn secondary" onClick={() => openKirim(p)}>📥 Kirim</button>}
                        {canMove && locations.length > 1 && Number(p.quantity) > 0 && (
                          <button className="btn secondary" onClick={() => setTransferModal({ product: p })} title="Boshqa joyga ko'chirish">⇄</button>
                        )}
                        {canEdit && p.is_kit && Number(p.quantity) > 0 && (
                          <button className="btn secondary" onClick={() => setRazborProduct(p)} title="Komplektni qismlarga ajratish">🔧 Razbor</button>
                        )}
                        <button className="btn secondary" onClick={() => openHistory(p)}>🕘 Tarix</button>
                        {canAdjust && Number(p.quantity) > 0 && <button className="btn secondary" onClick={() => setAdjustProduct(p)} title="Javondagi haqiqiy son kam bo'lsa — yaroqsiz yoki yo'qolgan deb chiqarish">⚖️ Qoldiq</button>}
                        {canEdit && <button className="btn secondary" onClick={() => (p.is_kit ? setLabelsItems([{ product_id: p.id, quantity: Math.max(1, Math.round(Number(p.quantity) || 0)), unit_cost: Number(p.costPrice) || 0, title: p.name }]) : openLabel(p.kit_parent && !(Number(p.costPrice) > 0) ? { ...p, costPrice: partCostOf(p), purchase_price: partCostOf(p) } : p))} title="Narx yorlig'i (shtrix-kod)">🏷️ Etiketka</button>}
                        {canEdit && <button className="btn secondary" onClick={() => openEdit(p)}>Tahrirlash</button>}
                        {canDelete && <button className="btn danger" onClick={() => handleDelete(p)}>O'chirish</button>}
                      </>
                    )}
                  </div></td>
                )}
              </tr>
            ))}
            {visibleProducts.length === 0 && <tr><td colSpan={hasBrand ? 8 : 7} style={{ color: 'var(--text-dim)' }}>Mahsulot topilmadi</td></tr>}
          </tbody>
        </table>
      </div>

      {openingsOpen && <OpeningsModal onClose={() => setOpeningsOpen(false)} />}
      {comboModal && <ComboModal combo={comboModal === true ? null : comboModal} products={goods} showCost={showCostPrices || user.role === 'admin'} onClose={() => setComboModal(null)} onSaved={(saved) => { setComboModal(null); load(search); if (saved?.id) openLabel(saved); }} />}

      {newAsk}
      {modalOpen && (
        // (3/c-fix1) Forma uzun/skroll qilinadigan bo'lgani uchun, tashqariga
        // tasodifan bosilib ketsa kiritilgan hamma ma'lumot yo'qolib
        // qolmasligi kerak — shuning uchun bu yerda ENDI overlay bosilganda
        // yopilmaydi, faqat "Bekor qilish" tugmasi orqali yopiladi.
        <div className="modal-overlay">
          <form className="modal modal--wide form-grid2" onClick={(e) => e.stopPropagation()} onSubmit={handleSave} onKeyDown={enterNext}>
            <h3 style={{ marginTop: 0 }}>{editingId ? 'Mahsulotni tahrirlash' : 'Mahsulot kirim'}</h3>
            {!editingId && formDone.length === 0 && <KirimTabs value="bitta" allowed={kirimWays} onChange={switchWay} />}
            {restored.form && <div className="span-all" style={DRAFT_BANNER_STYLE}>↩ Tugallanmagan ish — yozganlaringiz saqlangan, davom eting.</div>}
            {formDone.length > 0 && (
              <div className="span-all form-done">✅ <b>Saqlandi ({formDone.length} ta):</b> {formDone.slice(-4).reverse().join(' · ')}</div>
            )}
            {/* Do'konda bor bo'lsa: tanlov shu yerning o'zida (oldin faqat ogohlantirish chiqib, saqlab bo'lmas edi). */}
            {formDup && (
              <div className="span-all form-dup" ref={dupRef}>
                <b>{formDup.kind === 'same' ? "⚠️ Bu mahsulot do'konda bor. Nima qilamiz?" : `❓ ${formDup.note}`}</b>
                <div>
                  {(formDup.product ? [formDup.product] : formDup.candidates).map((p) => (
                    <button key={p.id} type="button" className="btn" onClick={() => pickJoin(p)}>
                      ✅ Boriga qo'shish: {p.name}{p.brand ? ` · ${p.brand}` : ''} ({qty3(p.quantity)}{Number(form.quantity) > 0 ? ` + ${qty3(form.quantity)} = ${qty3(Number(p.quantity) + Number(form.quantity))}` : ''} {p.unit || 'dona'})
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => {
                      const match = formDup.product || formDup.candidates[0];
                      const nm = formDup.kind === 'same' || formDup.variant ? suggestSeparateName(match, { products: goods, partTypes, partType: validPartType(form.part_type), brand: form.brand, name: form.name }) : form.name;
                      setForm({ ...form, name: nm, dup_ok: nameKey(nm), ...(formDup.by === 'barcode' ? { barcode: '' } : {}) });
                    }}
                  >➕ Yo'q, alohida mahsulot</button>
                </div>
              </div>
            )}
            {joinProd && (
              <div className="span-all form-dup is-join">
                <b>✅ Boriga qo'shiladi: {joinProd.name}. Hozir {qty3(joinProd.quantity)}{Number(form.quantity) > 0 ? ` → +${qty3(form.quantity)} → bo'ladi ${qty3(Number(joinProd.quantity) + Number(form.quantity))}` : ''} {joinProd.unit || 'dona'}</b>
                <div><button type="button" className="btn secondary" onClick={() => setForm({ ...form, join_id: null })}>↩️ Bekor qilish</button></div>
              </div>
            )}
            {/* (2026-12-24) Ikki ustun: klaviaturada avval chap ustun tepadan pastga, keyin o'ngi. */}
            <div className="span-all pf-cols">
            <div className="pf-col">
            <div className="form-row c-name">
              <label>Nomi *</label>
              <input ref={nameRef} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value, join_id: null })} />
            </div>
            {!joinProd && (
            <div className="form-row c-type">
              <label>Mos mashina modellari</label>
              <ModelInput products={goods} value={form.car_models} onChange={(v) => setForm({ ...form, car_models: v })} placeholder="masalan: Nexia, Cobalt, Malibu" />
            </div>
            )}
            {/* (3/c) O'lchov birligi — qoldiq va sotuv shu birlikda hisoblanadi
                (dona, kg, gramm, metr, litr). */}
            <div className="form-row">
              <label>O'lchov birligi</label>
              <select value={form.unit} disabled={!!joinProd} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                {UNIT_OPTIONS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
              </select>
            </div>
            <div className="c-stock">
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
                  <label>{joinProd ? `Nechta qo'shiladi (${form.unit || 'dona'})` : 'Qoldiq soni'}</label>
                  <input type="number" value={form.quantity} onFocus={(e) => e.target.select()} onChange={(e) => setForm({ ...form, quantity: +e.target.value })} />
                </div>
              )}
            </div>
            <div className="c-money">
              <CostInput
                label={form.dual_mode ? `Tan narx — 1 ${form.whole_label || 'butun'} uchun` : 'Tan narx'}
                currency={form.cost_currency}
                value={form.costPrice ?? form.purchase_price ?? 0}
                usd={form.cost_usd}
                rate={usdRate}
                onChange={({ currency, value, usd }) => setForm(withMarkup(form, { cost_currency: currency, cost_usd: usd, costPrice: value, purchase_price: value }, markup, { cost: 'costPrice', sale: 'sale_price' }, !editingId && !form.dual_mode))}
              />
              <div className="form-row">
                <label>{form.dual_mode ? `1 ${form.unit} narxi (o'lchovga bo'lib sotilganda) *` : 'Sotish narxi *'}</label>
                <MoneyInput required value={form.sale_price} onFocus={(e) => e.target.select()} onChange={(v) => setForm({ ...form, sale_price: v, sale_auto: false })} />
                {!form.dual_mode && <MarkupHint cfg={markup} cost={form.costPrice} value={form.sale_price} onUse={(v) => setForm({ ...form, sale_price: v, sale_auto: false })} />}
              </div>
            </div>
            </div>
            {/* Boriga qo'shilganda brend, kod va boshqalar o'zida bor — so'ralmaydi. */}
            {!joinProd && (
            <div className="pf-col">
            <div className="form-row c-type">
              <label>Brend</label>
              <BrandInput products={goods} value={form.brand} onChange={(v) => setForm({ ...form, brand: v })} placeholder="masalan: Bosch, Chevrolet" />
            </div>
            <div className="form-row c-type">
              <label>Turi</label>
              <TypeSelect types={partTypes} value={validPartType(form.part_type)} onChange={(v) => setForm({ ...form, part_type: v })} />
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
              <div className="card" style={{ background: 'var(--panel-light)', padding: 12, marginBottom: 14 }}>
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
            {oem.enabled && (
              <div className="form-row">
                <label>{oem.label} (ixtiyoriy)</label>
                <input value={form.oem_text ?? (form.oem_codes || []).join(', ')} onChange={(e) => setForm({ ...form, oem_text: e.target.value })} placeholder="bir nechta bo'lsa vergul bilan: 52054251, 96543221" />
              </div>
            )}
            {/* (6) Mahsulotda ishlab chiqaruvchidan kelgan tayyor shtrix-kod
                bo'lsa shuni kiritish mumkin; bo'sh qoldirilsa Posway o'zi
                noyob shtrix-kod yaratib beradi. */}
            <div className="form-row">
              <label>Shtrix-kod (ixtiyoriy)</label>
              <div className="scan-row"><input
                value={form.barcode || ''}
                onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                placeholder="Bo'sh qoldirsangiz avtomatik yaratiladi"
              />
              <ScanButton onCode={(code) => setForm((f) => ({ ...f, barcode: code }))} /></div>
            </div>
            <div className="c-stock">
              <div className="form-row">
                <label>Minimal qoldiq (ogohlantirish)</label>
                <input type="number" value={form.min_quantity} onFocus={(e) => e.target.select()} onChange={(e) => setForm({ ...form, min_quantity: +e.target.value })} />
              </div>
            </div>
            </div>
            )}
            </div>
            {editingId && <EditLayers product={goods.find((x) => x.id === editingId)} factor={form.dual_mode ? Number(form.whole_size) || 1 : 1} />}
            {!joinProd && <div className="span-all">
              <WarrantyInput value={form.warranty_days} fallback={1} onChange={(v) => setForm({ ...form, warranty_days: v })} />
            </div>}
            {!editingId && Number(form.quantity) > 0 && locations.length > 1 && (
              <LocationPicker locations={locations} value={formLocationId} onChange={setFormLocationId} className="c-loc span-all" />
            )}
            {!editingId && Number(form.quantity) > 0 && Number(form.costPrice ?? form.purchase_price ?? 0) > 0 && (
              <>
                <PayPicker className="span-all" value={form.payment_type} onChange={(v) => setForm({ ...form, payment_type: v })} />
                <SupplierInput
                    required={form.payment_type !== 'boshlangich'}
                    name={form.supplier_name}
                    phone={form.supplier_phone || ''}
                    onName={(v) => setForm((f) => ({ ...f, supplier_name: v }))}
                    onPhone={(v) => setForm((f) => ({ ...f, supplier_phone: v }))}
                    suppliers={supplierRows}
                    listId="supplier-list-new-product"
                  />
                <div className="span-all" style={{ fontWeight: 700, marginBottom: 4, color: 'var(--text-dim)', fontSize: 13 }}>
                  {form.payment_type === 'boshlangich' ? "Ombor qiymati (tannarxda, to'lovsiz)" : 'Jami'}: {money(Number(form.quantity || 0) * Number(form.costPrice ?? form.purchase_price ?? 0) / (form.dual_mode && Number(form.whole_size) > 0 ? Number(form.whole_size) : 1))}
                </div>
              </>
            )}
            {editingId && (
              <div className="form-row span-all">
                <label>Rasmlar (onlayn magazin uchun, darrov saqlanadi)</label>
                <ProductPhotos productId={editingId} photos={goods.find((x) => x.id === editingId)?.photos || []} onChange={(photos) => [setProducts, setGoods].forEach((set) => set((l) => l.map((x) => (x.id === editingId ? { ...x, photos } : x))))} />
              </div>
            )}
            {!form.dual_mode && !form.kit_parent && !joinProd && (
              <div className="span-all">
                <SidesBox name={form.name} enabled={!!form.kit_enabled} rows={form.kit_rows} onPatch={(patch) => setForm((f) => ({ ...f, ...patch }))}
                  kitCost={form.cost_currency === 'USD' ? Math.round((Number(form.cost_usd) || 0) * usdRate) : Number(form.costPrice ?? form.purchase_price ?? 0)} kitSalePrice={form.sale_price} showCost={showCostPrices || user.role === 'admin'} />
              </div>
            )}
            {!form.dual_mode && !form.kit_parent && !joinProd && (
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
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => { if (askDiscard(formDirty && editingId == null)) { closeForm(); askLabels(); } }}>{formDone.length > 0 ? 'Yopish' : 'Bekor qilish'}</button>
              {!editingId && <button className="btn secondary form-again" style={{ flex: 1 }} value="yana">➕ Saqlash va yana qo'shish</button>}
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
            <PayPicker value={kirimForm.payment_type} onChange={(v) => setKirimForm({ ...kirimForm, payment_type: v })} />
            <SupplierInput
                    required={kirimForm.payment_type !== 'boshlangich'}
                name={kirimForm.supplier_name}
                phone={kirimForm.supplier_phone || ''}
                onName={(v) => setKirimForm((f) => ({ ...f, supplier_name: v }))}
                onPhone={(v) => setKirimForm((f) => ({ ...f, supplier_phone: v }))}
                suppliers={supplierRows}
                listId="supplier-list-kirim"
              />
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
      {importOpen && <KirimImport tabs={<KirimTabs value="excel" allowed={kirimWays} onChange={switchWay} />} onClose={() => setImportOpen(false)} onDone={onImported} />}
      {bulkKirimModal && (
        <div className="modal-overlay">
          <form className="modal modal--wide kirim-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleBulkAddKirim}>
            <h3 style={{ marginTop: 0 }}>Mahsulot kirim</h3>
            {!bulkPending && <KirimTabs value="royxat" allowed={kirimWays} onChange={switchWay} />}
            {restored.bulk && <div style={DRAFT_BANNER_STYLE}>↩ Tugallanmagan kirim — yozganlaringiz saqlangan, davom eting.</div>}
            <div className="kf-top">
            {locations.length > 1 && <LocationPicker locations={locations} value={bulkLocationId} onChange={setBulkLocationId} label="Qayerga tushadi? *" className="c-loc" />}

            {bulkPaymentMode !== 'boshlangich' ? (
              <div className="form-row c-sup">
                <label>Ta'minotchi nomi *</label>
                <input required list="supplier-names-list" value={bulkKirimSupplier} onChange={(e) => setBulkKirimSupplier(e.target.value)} placeholder="masalan: Mavlon aka, Timsoll" />
              </div>
            ) : (
              <div className="form-row c-sup">
                <label>Ta'minotchi (ixtiyoriy)</label>
                <input list="supplier-names-list" value={bulkKirimSupplier} onChange={(e) => setBulkKirimSupplier(e.target.value)} placeholder="Yozilsa ham qarzga tegmaydi" />
              </div>
            )}

              <div className="form-row c-date">
                <label>Sana</label>
                <input type="date" value={bulkDocDate} disabled={!can('orqa_sana')} onChange={(e) => setBulkDocDate(e.target.value)} />
              </div>
              <div className="form-row c-note">
                <label>Izoh (ixtiyoriy)</label>
                <input value={bulkDocNote} onChange={(e) => setBulkDocNote(e.target.value)} placeholder="masalan: bozordan olingan mahsulot" />
              </div>
            </div>

            {/* (2026-12-19) EXCEL KO'RINISHI: har bir mahsulot — bitta qator
                (№, yangi, nomi, turi, soni, tan narx, sotish narxi, jami).
                Kam ishlatiladiganlari (brend, mashina, birlik, kafolat, ikki
                xil rejim...) qator ostidagi «Qo'shimcha» ichida. Hisob-kitob
                va maydonlar avvalgidek — faqat joylashuvi o'zgardi. */}
            <div className="kl-head" aria-hidden="true">
              <span>№</span><span>Yangi</span><span>Mahsulot</span><span>Turi</span><span>Soni</span><span>Tan narx (1 ta)</span><span>Sotish narxi</span><span>Jami</span><span></span>
            </div>
            {bulkKirimLines.map((line, idx) => {
              const prod = !line.isNew && line.product_id ? goods.find((x) => String(x.id) === String(line.product_id)) : null;
              const dup = lineDup(line, goods, validPartType(line.new_product_part_type));
              return (
              <div key={line.key} className="kirim-line kl-row">
                <div className="kl-main">
                  <span className="kl-num">{idx + 1}</span>
                  <label className="kl-new" title="Yangi mahsulot (ro'yxatda yo'q)">
                    <input type="checkbox" checked={line.isNew} onChange={(e) => updateBulkKirimLine(line.key, { isNew: e.target.checked })} />
                    <span>Yangi</span>
                  </label>
                  <div className="kl-name">
                    {line.isNew ? (
                      <div className="kl-newname">
                        <input required placeholder="Mahsulot nomi *" value={line.new_product_name} onChange={(e) => updateBulkKirimLine(line.key, { new_product_name: e.target.value })} />
                        <div className="scan-row kl-bc"><input placeholder="🏷 Shtrix-kod (bo'sh — avto)" value={line.new_product_barcode || ''} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.select(); } }} onChange={(e) => updateBulkKirimLine(line.key, { new_product_barcode: e.target.value.trim() })} title="Mahsulotda zavod shtrix-kodi bo'lsa — skaner bilan o'qiting. Bo'sh qolsa avtomatik yaratiladi." /><ScanButton onCode={(code) => updateBulkKirimLine(line.key, { new_product_barcode: code })} /></div>
                      </div>
                    ) : (
                      <KirimProductPicker
                        products={goods}
                        value={line.product_id}
                        onSelect={(id) => updateBulkKirimLine(line.key, { product_id: id, new_product_oem: '', new_product_brand: '', new_product_car_models: '' })}
                        onUnknownCode={(code) => updateBulkKirimLine(line.key, { isNew: true, product_id: '', new_product_barcode: code })}
                      />
                    )}
                  </div>
                  <div className="kl-type">
                    {line.isNew ? (
                      <TypeSelect types={partTypes} value={validPartType(line.new_product_part_type)} onChange={(v) => updateBulkKirimLine(line.key, { new_product_part_type: v })} />
                    ) : <span className="kl-dim">{prod ? (partTypes.find((t) => t.key === prod.part_type)?.label || '') : ''}</span>}
                  </div>
                  <div className="kl-qty">
                    <input required type="text" inputMode="decimal" placeholder="0" value={line.quantity} onFocus={(e) => e.target.select()} onChange={(e) => updateBulkKirimLine(line.key, { quantity: e.target.value.replace(',', '.') })} />
                    <small>{bulkLineUnit(line)}</small>
                  </div>
                  <div className="kl-cost">
                    <CostInput
                      required
                      label=""
                      currency={line.cost_currency}
                      value={line.unit_cost}
                      usd={line.cost_usd}
                      rate={usdRate}
                      onChange={({ currency, value, usd }) => updateBulkKirimLine(line.key, { cost_currency: currency, cost_usd: usd, unit_cost: value })}
                    />
                  </div>
                  <div className="kl-sale">
                    {line.isNew ? (
                      <>
                        <MoneyInput required placeholder={line.new_product_dual_mode ? `1 ${line.new_product_unit} narxi` : 'Sotish narxi'} value={line.new_product_sale_price} onFocus={(e) => e.target.select()} onChange={(val) => updateBulkKirimLine(line.key, { new_product_sale_price: val })} />
                        <MarkupHint cfg={markup} cost={baseCost(line, prod, usdRate)} value={line.new_product_sale_price} onUse={(val) => updateBulkKirimLine(line.key, { new_product_sale_price: val })} />
                      </>
                    ) : <span className="kl-dim">{prod ? som(prod.sale_price) : ''}</span>}
                  </div>
                  <div className="kl-sum">{Number(line.quantity) > 0 && Number(line.unit_cost) > 0 ? som(lineTotal(line, prod, usdRate)) : '—'}</div>
                  <div className="kl-del">
                    {bulkKirimLines.length > 1 && (
                      <button type="button" className="btn danger" title="Qatorni o'chirish" onClick={() => removeBulkKirimLine(line.key)}>✕</button>
                    )}
                  </div>
                </div>

                {/* (2026-12-21) Do'konda bor mahsulot — «Boriga qo'shish» yoki «Alohida ochish». */}
                <ExistingChoice line={line} prod={prod} dup={dup} products={goods} partTypes={partTypes} partType={validPartType(line.new_product_part_type)} qty={baseLine(line, prod, usdRate).quantity} supplier={""} onPatch={(patch) => updateBulkKirimLine(line.key, patch)} />
                <WholeSwitch line={line} prod={prod} rate={usdRate} onPatch={(patch) => updateBulkKirimLine(line.key, patch)} />
                <AiCandidatesHint line={dup ? { ...line, ai_candidates: [] } : line} onPatch={(patch) => updateBulkKirimLine(line.key, patch)} />
                {prod && (
                  <KirimCostHint compact product={prod} unitCost={baseCost(line, prod, usdRate)} onUseOld={(patch) => updateBulkKirimLine(line.key, patch)} factor={lineFactor(line, prod)} />
                )}
                <AiSalePriceRow line={line} note={bulkPaymentMode === 'boshlangich' ? 'saqlaganda qo\'yiladi' : "saqlagach narx-etiketka oynasida qo'yiladi"} onPatch={(patch) => updateBulkKirimLine(line.key, patch)} />

                <details className="kl-more">
                  <summary>➕ Qo'shimcha{line.isNew ? ': brend, mashina, birlik, minimal qoldiq, ikki xil rejim, chap/o\'ng' : ''}, kafolat{line.kit_enabled && hasSides(line.kit_rows) ? <b className="kl-on"> ↔️ Chap/o'ng yoqilgan</b> : null}</summary>
                  <div className="kl-more-body">
                    {line.isNew && (
                      <>
                        <div className="kl-grid">
                          <div className="form-row">
                            <label>Brend</label>
                            <BrandInput products={goods} value={line.new_product_brand} onChange={(v) => updateBulkKirimLine(line.key, { new_product_brand: v })} />
                          </div>
                          <div className="form-row">
                            <label>Mos mashina modellari</label>
                            <ModelInput products={goods} value={line.new_product_car_models} onChange={(v) => updateBulkKirimLine(line.key, { new_product_car_models: v })} placeholder="masalan: Nexia, Cobalt, Malibu" />
                          </div>
                          {oem.enabled && (
                            <div className="form-row">
                              <label>{oem.label}</label>
                              <input value={line.new_product_oem || ''} onChange={(e) => updateBulkKirimLine(line.key, { new_product_oem: e.target.value })} placeholder="masalan: 52054251" />
                            </div>
                          )}
                          <div className="form-row">
                            <label>O'lchov birligi</label>
                            <select value={line.new_product_unit} onChange={(e) => updateBulkKirimLine(line.key, { new_product_unit: e.target.value })}>
                              {UNIT_OPTIONS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                            </select>
                          </div>
                          <div className="form-row">
                            <label>Minimal qoldiq</label>
                            <input type="number" value={line.new_product_min_quantity} onFocus={(e) => e.target.select()} onChange={(e) => updateBulkKirimLine(line.key, { new_product_min_quantity: e.target.value })} />
                          </div>
                        </div>
                        <div className="form-row" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <input type="checkbox" id={`bulk_dual_mode_${line.key}`} style={{ width: 'auto' }} checked={!!line.new_product_dual_mode} onChange={(e) => updateBulkKirimLine(line.key, { new_product_dual_mode: e.target.checked })} />
                          <label htmlFor={`bulk_dual_mode_${line.key}`} style={{ marginBottom: 0 }}>Ikki xil rejimda sotish (masalan: butun shisha HAM, litrlab HAM)</label>
                        </div>
                        <div style={{ fontSize: 13, color: 'var(--text-dim)', margin: '-8px 0 12px' }}>Bir xil narsa bo'linib sotilsa (litrlab, 2 ta bir xil dona) — shu. Ichida HAR XIL qismlar bo'lsa (korzinka + disk) — «Qismlarga bo'lib ham sotiladi».</div>
                        {line.new_product_dual_mode && (
                          <div className="card" style={{ background: 'var(--panel)', padding: 12, marginBottom: 14 }}>
                            <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 10 }}>
                              Ikkala rejim ham BITTA umumiy qoldiqdan ({line.new_product_unit}) kamayadi. Yuqoridagi "Sotish narxi" — 1 {line.new_product_unit} narxi.
                            </div>
                            <div className="kl-grid">
                              <div className="form-row">
                                <label>"Butun"ning nomi (shisha, quti...)</label>
                                <input value={line.new_product_whole_label} onChange={(e) => updateBulkKirimLine(line.key, { new_product_whole_label: e.target.value })} placeholder="masalan: shisha" />
                              </div>
                              <div className="form-row">
                                <label>1 {line.new_product_whole_label || 'butun'}ga necha {line.new_product_unit} *</label>
                                <input required type="text" inputMode="decimal" value={line.new_product_whole_size} onFocus={(e) => e.target.select()} onChange={(e) => updateBulkKirimLine(line.key, { new_product_whole_size: e.target.value.replace(',', '.') })} />
                              </div>
                              <div className="form-row">
                                <label>1 {line.new_product_whole_label || 'butun'} narxi *</label>
                                <MoneyInput required value={line.new_product_whole_price} onFocus={(e) => e.target.select()} onChange={(val) => updateBulkKirimLine(line.key, { new_product_whole_price: val })} />
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                    {line.isNew && !line.new_product_dual_mode && (
                      <SidesBox name={line.new_product_name} enabled={!!line.kit_enabled} rows={line.kit_rows} onPatch={(patch) => updateBulkKirimLine(line.key, patch)} kitCost={baseCost(line, prod, usdRate)} kitSalePrice={line.new_product_sale_price} showCost />
                    )}
                    <WarrantyInput
                      value={line.warranty_days}
                      fallback={line.isNew ? 1 : productWarranty(prod)}
                      onChange={(val) => updateBulkKirimLine(line.key, { warranty_days: val })}
                    />
                  </div>
                </details>
              </div>
              );
            })}

            <button type="button" className="btn secondary" style={{ width: '100%', marginBottom: 10 }} onClick={addBulkKirimLine}>+ Yana mahsulot qo'shish</button>

            <div className="kirim-doc-total">
              Hujjat jami: {money(bulkKirimDocTotal())}
            </div>
            {bulkPaymentMode !== 'boshlangich' && <GoodsMoneyLink supplier={bulkKirimSupplier} open={openGoods} value={goodsLink} onChange={setGoodsLink} />}

            <div className="form-row c-pay">
              <label>To'lov turi *</label>
              <div className="kf-pay">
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
              <button
                type="button"
                className={`btn ${bulkPaymentMode === 'boshlangich' ? '' : 'secondary'}`}
                title="To'lovsiz — kassaga va ta'minotchiga ta'sir qilmaydi"
                onClick={() => { setBulkPaymentMode('boshlangich'); setBulkMixedOpen(false); }}
              >📦 Oldindan bor edi</button>
              <button
                type="button"
                className={`btn ${bulkMixedOpen ? '' : 'secondary'}`}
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
              >🔀 Aralash</button>
              </div>
              {bulkPaymentMode === 'boshlangich' && (
                <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 6 }}>
                  Posway'dan oldin do'konda/omborda bor bo'lgan mahsulotlar uchun. Qoldiq va tannarx yoziladi, pul hech qayerdan ayirilmaydi.
                </div>
              )}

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
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 980 }}>
            <h3 style={{ marginTop: 0 }}>{historyProduct.name} — harakatlar tarixi</h3>
            {!historyLoading && <ProductStats product={historyProduct} rows={historyRows} />}
            {historyLoading ? (
              <div style={{ color: 'var(--text-dim)' }}>Yuklanmoqda...</div>
            ) : (
              <table className="xl-table xl-flat">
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
                            <div className="nowrap-lines" style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                              {m.unit_cost ? <div>tan narx: {som(m.unit_cost)}</div> : null}
                              {m.unit_price ? <div>sotuv narx: {som(m.unit_price)}</div> : null}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          {m.type === 'kirim' && m.balance_after != null && m.quantity_delta > 0 ? `${Math.round((m.balance_after - m.quantity_delta) * 1000) / 1000} + ${m.quantity_delta} = ${m.balance_after}` : (m.balance_after ?? '-')}
                          {m.location_balance_after != null && (
                            <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{m.location_name}da: {m.location_balance_after}</div>
                          )}
                        </td>
                        <td>
                          {m.supplier_name || m.customer_name || '-'}
                          {m.payment_type && <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{m.payment_type === 'boshlangich' ? "📦 oldindan bor edi (to'lovsiz)" : m.payment_type}</div>}
                          {m.note && <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{m.note}</div>}
                          <MovementDocButton doc={m.doc} onOpen={setHistoryDoc} />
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

      {historyDoc && <MovementDocModal doc={historyDoc} onClose={() => setHistoryDoc(null)} />}

      {(labelsDocId || labelsItems) && (
        <KirimLabelsModal documentId={labelsDocId} items={labelsItems} title={labelsItems?.[0]?.title} priceOverrides={labelPrices} onClose={() => { setLabelsDocId(null); setLabelsItems(null); setLabelPrices(null); }} onDone={() => load(search)} />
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
          <div className="modal label-modal" onClick={(e) => e.stopPropagation()}>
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
                  <div className="label-copies">
                    {[1, 5, 10].map((n) => (
                      <button key={n} type="button" className={`btn ${Number(labelCopies) === n ? '' : 'secondary'}`} onClick={() => setLabelCopies(n)}>{n}</button>
                    ))}
                    <input type="number" min="1" max="200" value={labelCopies} onFocus={(e) => e.target.select()} onChange={(e) => setLabelCopies(e.target.value)} />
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
          products={goods.filter((p) => !p.is_deleted)}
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
        {goods.filter((p) => !p.is_deleted).map((p) => <option key={p.id} value={p.name} />)}
      </datalist>
    </div>
  );
}
