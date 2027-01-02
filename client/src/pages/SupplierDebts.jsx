import ScanButton from '../components/ScanCam.jsx';
import React, { useEffect, useState, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import PayPicker from '../components/PayPicker.jsx';
import { api } from '../api.js';
import { findPeople } from '../lib/personSearch.js';
import SupplierInput from '../components/SupplierInput.jsx';
import { downloadReceiptPdf, buildKirimReceiptData, printReceipt } from '../lib/receipt.js';
import { ListExportButtons } from '../lib/listExport.jsx';
import MoneyInput from '../components/MoneyInput.jsx';
import WarrantyInput, { warrantyPayload, productWarranty } from '../components/WarrantyInput.jsx';
import CostInput from '../components/CostInput.jsx';
import { useLocations, defaultKirimLocationId, LocationPicker } from '../components/Locations.jsx';
import { usePartTypes, defaultPartTypeKey, reloadPartTypes } from '../lib/partTypes.jsx';
import { useAuth } from '../AuthContext.jsx';
import KirimLabelsModal from '../components/KirimLabelsModal.jsx';
import KirimProductPicker from '../components/KirimProductPicker.jsx';
import ExistingChoice, { lineDup, dupBlock, isDupOk, joinPatch } from '../components/KirimExistingChoice.jsx';
import GoodsMoneyLink, { useOpenGoods, GOODS_CHANGED } from '../components/GoodsMoneyLink.jsx';
import KirimCancelModal from '../components/KirimCancelModal.jsx';
import { useNewConfirm } from '../components/NewConfirm.jsx';
import DocPayBadges from '../components/DocPayBadges.jsx';
import DocPrint from '../components/DocPrint.jsx';
import { OpeningCard } from '../components/OpeningsModal.jsx';
import { saysOpening, OPENING_ASK } from '../lib/opening.js';
import { TypeSelect, BrandInput, ModelInput, keepNewType } from '../components/ProductFields.jsx';
import { KitPartsEditor, SidesBox, hasSides, emptyKitRow, kitLinesError, saveKitLines } from '../components/KitEditor.jsx';
import SupplierReturnModal from '../components/SupplierReturnModal.jsx';
import { useOem } from '../lib/oem.js';
import KirimCostHint, { confirmBigCostChanges } from '../components/KirimCostHint.jsx';
import { loadDraft, clearDraft, useDraftAutosave, DRAFT_BANNER_STYLE } from '../lib/drafts.js';
import { lineFromAi as aiLine } from '../lib/aiKirim.js';
import { lineWhole, lineFactor, baseCost, baseLine, baseLines, findProd, lineTotal, WholeSwitch } from '../lib/wholeLine.jsx';
import { useMarkup, lineWithMarkup, newPriceForExisting } from '../lib/markup.js';
import MarkupHint from '../components/MarkupHint.jsx';
import { AiCandidatesHint, AiSalePriceRow } from '../components/TezKirimBox.jsx';
import { useXlHead } from '../lib/xlHead.js';
import BranchReceivedModal from '../components/BranchReceivedModal.jsx';
import { som } from '../lib/som.js';

const KIRIM_DRAFT = 'supplier_kirim';

// Bugungi sana qurilma (Toshkent) vaqti bo'yicha — UTC emas.
function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

// (3/c-fix3) Mahsulotlar sahifasidagi "Yangi mahsulot" formasi bilan bir
// xil o'lchov birligi ro'yxati — ikkala joyda ham bir xil ko'rinish bo'lishi
// uchun.
const UNIT_OPTIONS = [
  { value: 'dona', label: 'Dona' },
  { value: 'kg', label: 'Kilogramm (kg)' },
  { value: 'gramm', label: 'Gramm' },
  { value: 'metr', label: 'Metr' },
  { value: 'litr', label: 'Litr' },
];

function emptyKirimLine() {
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
    // (3/c-fix3) Mahsulotlar sahifasidagi kabi o'lchov birligi va ikki
    // xil rejim (dual_mode) maydonlari — endi shu yerning o'zida yangi
    // mahsulot yaratganda ham to'liq kiritish mumkin.
    new_product_unit: 'dona',
    new_product_dual_mode: false,
    new_product_whole_label: '',
    new_product_whole_size: '',
    new_product_whole_price: '',
    // (2026-12-10) Razborka — yangi mahsulot qismlarga bo'lib ham sotilsa.
    kit_enabled: false,
    kit_rows: [emptyKitRow()],
    quantity: '',
    unit_cost: '',
    cost_currency: 'UZS',
    cost_usd: '',
    // (2026-09-23) payment_type endi bu yerda emas — butun hujjat uchun
    // BIR MARTA, pastda (docPaymentMode va h.k.) tanlanadi.
    note: '',
  };
}

const lineFromAi = (it) => aiLine(it, emptyKirimLine());

export default function SupplierDebts() {
  const [branchReceived, setBranchReceived] = useState(false);
  const xlHeadRef = useXlHead(); // (2026-12-18) Excel ko'rinishi: qotib turadigan tepa qism
  // (35) Ruxsatlar.
  const { can, user } = useAuth();
  const canKirim = can('kirim');
  const canKirimEdit = can('kirim_bekor');
  const canPaySupplier = can('taminotchi_tolov');
  const canBackdate = can('orqa_sana');
  // Mahsulot turlari Sozlamalardan (GM / OEM XITOY / B/U ...).
  const partTypes = usePartTypes();
  const openGoods = useOpenGoods();
  const [goodsLink, setGoodsLink] = useState({});
  const validPartType = (key) => keepNewType(partTypes, key, defaultPartTypeKey(partTypes));
  // Joylar: yuk qayerga (do'kon/ombor) tushadi.
  const { locations, saleLocationId } = useLocations();
  const [docLocationId, setDocLocationId] = useState(null);
  // Dollar kursi — tannarx dollarda kiritilganda so'mga aylantirish uchun.
  const [usdRate, setUsdRate] = useState(0);
  useEffect(() => { api.getUsdRate().then((r) => setUsdRate(Number(r.rate) || 0)).catch(() => {}); }, []);
  const [suppliers, setSuppliers] = useState([]);
  const [payModal, setPayModal] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('naqd');
  const [detail, setDetail] = useState(null);
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnStart, setReturnStart] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [exchange, setExchange] = useState(null); // almashtirilgan mahsulot kirimi
  const oem = useOem();
  const [oldDebtModal, setOldDebtModal] = useState(false);
  const [oldDebtSupplier, setOldDebtSupplier] = useState('');
  const [oldDebtPhone, setOldDebtPhone] = useState('');
  const [oldDebtAmount, setOldDebtAmount] = useState('');
  const [oldDebtDate, setOldDebtDate] = useState(() => localToday());
  const [oldDebtNote, setOldDebtNote] = useState('');
  const [products, setProducts] = useState([]);
  const [kirimModal, setKirimModal] = useState(false);
  // (14) Endi bitta kirim modali BIR NECHTA mahsulot-qatorini bir vaqtda
  // qo'shishga imkon beradi — bir yetkazib berishda kelgan barcha
  // mahsulotlar bitta "hujjat" sifatida saqlanadi.
  const [docDate, setDocDate] = useState(() => localToday());
  const [docNote, setDocNote] = useState('');
  const [kirimLines, setKirimLines] = useState([emptyKirimLine()]);
  // (2026-12-15) Foyda foizi jadvali (Sozlamalar → 💰 Foyda foizi).
  const markup = useMarkup();
  // (2026-09-23) To'lov turi endi har bir mahsulot-qatorida emas, BUTUN
  // hujjat uchun BIR MARTA — Sotuv (kassa) sahifasidagi kabi naqd/karta/
  // nasiya yoki ularning aralashmasi.
  const [docPaymentMode, setDocPaymentMode] = useState('naqd');
  const [docMixedOpen, setDocMixedOpen] = useState(false);
  const [docMixedNaqd, setDocMixedNaqd] = useState('');
  const [docMixedKarta, setDocMixedKarta] = useState('');
  const [docMixedNasiya, setDocMixedNasiya] = useState('');
  const [editingEntry, setEditingEntry] = useState(null);
  const [editForm, setEditForm] = useState({ quantity: '', unit_cost: '', payment_type: 'naqd', note: '' });
  const [docView, setDocView] = useState(null);
  // (2026-12-10) Yangi ta'minotchi (ism + telefon), kirimdan keyingi narx/etiketka oynasi, qidiruv.
  const [newSupplier, setNewSupplier] = useState(null); // { name, phone } | null
  const [labelsDocId, setLabelsDocId] = useState(null);
  const [supplierSearch, setSupplierSearch] = useState('');
  // (2026-12-14) Telefondan (Claude/ChatGPT) kelgan kutilayotgan kirim — shu formada tekshirilmoqda.
  const [pendingKirim, setPendingKirim] = useState(null);
  const [labelPrices, setLabelPrices] = useState(null);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  function load() {
    api.listSupplierDebts().then(setSuppliers);
  }
  useEffect(load, []);
  useEffect(() => {
    api.listProducts().then(setProducts).catch(() => {});
  }, []);

  async function openDetail(s) {
    const d = await api.supplierDebtEntries(s.supplier_name);
    setDetail(d);
  }

  // (2026-12-10) Tugallanmagan kirim — F2 bilan kassaga chiqib qaytganda
  // oyna yozilgan hamma narsasi bilan qayta ochiladi.
  const [draftRestored, setDraftRestored] = useState(false);
  const kirimDirty = kirimLines.some((l) => l.product_id || String(l.new_product_name || '').trim() || l.quantity || l.unit_cost) || !!docNote.trim();
  useDraftAutosave(KIRIM_DRAFT, kirimModal && !!detail && kirimDirty, {
    supplier_name: detail?.supplier_name,
    docDate, docNote, kirimLines, docPaymentMode, docMixedOpen, docMixedNaqd, docMixedKarta, docMixedNasiya, docLocationId,
    pendingKirim,
  });
  useEffect(() => {
    const d = loadDraft(KIRIM_DRAFT);
    if (!d || !d.supplier_name || !Array.isArray(d.kirimLines)) return;
    (async () => {
      try {
        await openDetail({ supplier_name: d.supplier_name });
        setDocDate(d.docDate || localToday());
        setDocNote(d.docNote || '');
        setKirimLines(d.kirimLines.length ? d.kirimLines : [emptyKirimLine()]);
        setDocPaymentMode(d.docPaymentMode || 'naqd');
        setDocMixedOpen(!!d.docMixedOpen);
        setDocMixedNaqd(d.docMixedNaqd || '');
        setDocMixedKarta(d.docMixedKarta || '');
        setDocMixedNasiya(d.docMixedNasiya || '');
        if (d.docLocationId != null) setDocLocationId(d.docLocationId);
        if (d.pendingKirim && d.pendingKirim.id) setPendingKirim(d.pendingKirim);
        setDraftRestored(true);
        setKirimModal(true);
      } catch {
        clearDraft(KIRIM_DRAFT);
      }
    })();
  }, []);
  function closeKirimModal() {
    clearDraft(KIRIM_DRAFT);
    setDraftRestored(false);
    setKirimModal(false);
    // Kutilayotgan kirim o'z joyida qoladi (bekor qilinmaydi) — keyin yana ochsa bo'ladi.
    setPendingKirim(null);
    setExchange(null);
  }

  // (2026-12-24) Almashtirib kelingan mahsulot: qaytgani bilan to'lgan kirim oynasi.
  async function openExchangeKirim(rec) {
    await openDetail({ supplier_name: rec.supplier_name });
    setDocDate(localToday());
    setDocNote(`Almashtirildi (qaytarish №${rec.id})`);
    setKirimLines(rec.items.map((it) => ({ ...emptyKirimLine(), product_id: String(it.product_id), quantity: String(it.quantity), unit_cost: String(it.unit_cost) })));
    setDocPaymentMode('nasiya');
    setDocMixedOpen(false);
    setDocLocationId(defaultKirimLocationId(locations, saleLocationId));
    setDraftRestored(false);
    setPendingKirim(null);
    setExchange(rec);
    setKirimModal(true);
  }
  async function handleSettle(r, how, text) {
    if (!confirm(`${som(r.total)} so'm: ${text}. To'g'rimi?`)) return;
    try {
      await api.settleExchange(r.id, how);
      window.dispatchEvent(new Event(GOODS_CHANGED));
      await refreshDetail();
      load();
    } catch (err) { alert(err.message); }
  }
  useEffect(() => {
    const id = searchParams.get('almashtirish');
    if (!id) return;
    navigate('/taminotchilar', { replace: true });
    api.exchanges().then((l) => { const r = l.find((x) => String(x.id) === id); if (r) openExchangeKirim(r); }).catch((e) => alert(e.message));
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- (2026-12-14) Kutilayotgan kirimni formaga ochish ----------
  // /taminotchilar?kutilayotgan=ID — «📥 Kutilayotgan kirimlar» sahifasidan.
  useEffect(() => {
    const id = searchParams.get('kutilayotgan');
    if (!id) return;
    navigate('/taminotchilar', { replace: true });
    startPending(id);
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  // (2026-12-16) /taminotchilar?hujjat=ID — «Kassa harakati»dan kirimning o'zini ochish.
  useEffect(() => {
    const id = searchParams.get('hujjat');
    if (!id) return;
    navigate('/taminotchilar', { replace: true });
    openDocView({ id });
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  async function startPending(id) {
    try {
      const rec = await api.getPendingKirim(id);
      if (rec.status !== 'pending') {
        alert(rec.status === 'done' ? `Kutilayotgan kirim #${rec.id} allaqachon kirim qilingan.` : `Kutilayotgan kirim #${rec.id} bekor qilingan.`);
        return;
      }
      // Do'konda oldindan bor yuk — ta'minotchi yo'q va so'ralmaydi: Mahsulotlardagi
      // «Oldindan bor edi (to'lovsiz)» kirim oynasida ochiladi.
      if (rec.payment?.mode === 'boshlangich') {
        navigate(`/mahsulotlar?kutilayotgan=${rec.id}`, { replace: true });
        return;
      }
      const list = await api.listSupplierDebts();
      setSuppliers(list);
      const low = (x) => String(x || '').trim().toLowerCase();
      const sup = list.find((x) => low(x.supplier_name) === low(rec.supplier_name));
      if (!sup || !sup.phone) {
        // Ta'minotchi yangi yoki telefoni yo'q — avval telefon (kirim uchun shart).
        setNewSupplier({ name: sup ? sup.supplier_name : rec.supplier_name, phone: rec.supplier_phone || '', pending: rec, exists: !!sup });
        return;
      }
      await openPendingKirim(rec, sup.supplier_name);
    } catch (e) {
      alert(e.message || "Kutilayotgan kirimni ochib bo'lmadi");
    }
  }

  async function openPendingKirim(rec, supplierName) {
    await openDetail({ supplier_name: supplierName });
    setDocDate(rec.date || localToday());
    setDocNote(rec.note || '');
    setKirimLines(rec.items.length ? rec.items.map(lineFromAi) : [emptyKirimLine()]);
    applyAiPayment(rec.payment);
    setDocLocationId(defaultKirimLocationId(locations, saleLocationId));
    setDraftRestored(false);
    setPendingKirim({ id: rec.id, source: rec.source || 'AI', created_by: rec.created_by || '' });
    setKirimModal(true);
  }

  // Sahifa endigina ochilgan bo'lsa joylar ro'yxati keyinroq keladi — shunda tanlab qo'yamiz.
  useEffect(() => {
    if (kirimModal && docLocationId == null && locations.length > 0) setDocLocationId(defaultKirimLocationId(locations, saleLocationId));
  }, [kirimModal, locations, docLocationId]); // eslint-disable-line react-hooks/exhaustive-deps

  function applyAiPayment(p) {
    if (!p || !p.mode) return;
    if (p.mode === 'aralash') {
      setDocPaymentMode('aralash');
      setDocMixedOpen(true);
      setDocMixedNaqd(String(Math.round(Number(p.naqd) || 0)));
      setDocMixedKarta(String(Math.round(Number(p.karta) || 0)));
      setDocMixedNasiya(String(Math.round(Number(p.nasiya) || 0)));
    } else {
      setDocPaymentMode(p.mode);
      setDocMixedOpen(false);
    }
  }

  async function refreshDetail() {
    if (detail) {
      const d = await api.supplierDebtEntries(detail.supplier_name);
      setDetail(d);
    }
  }

  async function handlePay(e) {
    e.preventDefault();
    try {
      await api.paySupplierDebt({ supplier_name: payModal.supplier_name, amount: +payAmount, payment_method: payMethod });
    } catch (err) {
      if (!err.cancelled) alert(err.message);
      return;
    }
    setPayModal(null);
    setPayAmount('');
    setPayMethod('naqd');
    load();
  }

  // (28) Tugma bir necha marta bosilib, xato to'lov (masalan bir xil
  // to'lov 6 marta) yuborilib qo'yilishining oldini olish uchun — tarixdan
  // xato to'lovni bekor qilish imkoniyati. Yozuv o'chirilmaydi, faqat
  // "bekor qilingan" deb belgilanadi, qarz avtomatik tiklanadi.
  async function handleCancelPayment(paymentId) {
    if (!confirm("Bu to'lovni bekor qilishni xohlaysizmi? Qarz miqdori avtomatik tiklanadi.")) return;
    try {
      await api.cancelSupplierDebtPayment(paymentId);
      await refreshDetail();
      load();
    } catch (err) {
      alert(err.message || 'Bekor qilishda xatolik yuz berdi');
    }
  }

  // (30) Ilovadan oldingi eski ta'minotchi qarzlarini qo'lda qo'shish —
  // mahsulot xaridiga bog'lanmagan, alohida yozuv sifatida.
  async function handleAddOldDebt(e) {
    e.preventDefault();
    try {
      await api.addSupplierOldDebt({ supplier_name: oldDebtSupplier, supplier_phone: oldDebtPhone || undefined, amount: +oldDebtAmount, date: canBackdate ? oldDebtDate : undefined, note: oldDebtNote });
      setOldDebtModal(false);
      setOldDebtSupplier('');
      setOldDebtPhone('');
      setOldDebtAmount('');
      setOldDebtNote('');
      setOldDebtDate(localToday());
      load();
    } catch (err) {
      alert(err.message || "Qarz qo'shishda xatolik yuz berdi");
    }
  }

  function openKirimModal() {
    // (2026-12-10) Ta'minotchining ismi ham, telefoni ham bo'lishi shart.
    const phone = (suppliers.find((x) => x.supplier_name === detail?.supplier_name) || {}).phone;
    if (!phone) {
      alert("Avval shu ta'minotchining telefon raqamini yozing (yuqoridagi «📞 Telefon» qatori).");
      return;
    }
    setDocDate(localToday());
    setDocNote('');
    setKirimLines([emptyKirimLine()]);
    setDocPaymentMode('naqd');
    setDocMixedOpen(false);
    setDocMixedNaqd('');
    setDocMixedKarta('');
    setDocMixedNasiya('');
    setDocLocationId(defaultKirimLocationId(locations, saleLocationId));
    setDraftRestored(false);
    setPendingKirim(null);
    setKirimModal(true);
  }

  // (2026-09-23) Hujjat jamisi — to'lov taqsimotini shu summaga nisbatan
  // tekshirish/avtomatik to'ldirish uchun.
  function kirimDocTotal() {
    return kirimLines.reduce((s, l) => s + lineTotal(l, findProd(l, products), usdRate), 0);
  }

  function updateKirimLine(key, patch) {
    setKirimLines((lines) => lines.map((l) => (l.key === key ? lineWithMarkup(l, patch, markup) : l)));
  }

  // (3/c-fix3) Bitta qatorning "hozirgi o'lchov birligi"ni topish — yangi
  // mahsulot bo'lsa tanlangan birlik, mavjud mahsulot bo'lsa o'sha
  // mahsulotning birligi (Soni/Tan narx maydonlari shu birlikda ekanini
  // ko'rsatish uchun, masalan "Soni (litr)").
  function lineUnit(line) {
    const w = lineWhole(line, findProd(line, products));
    if (w && line.by_whole) return w.label;
    if (line.isNew) return line.new_product_unit || 'dona';
    const p = products.find((pp) => pp.id == line.product_id);
    return p?.unit || 'dona';
  }

  function addKirimLine() {
    setKirimLines((lines) => [...lines, emptyKirimLine()]);
  }

  function removeKirimLine(key) {
    setKirimLines((lines) => (lines.length > 1 ? lines.filter((l) => l.key !== key) : lines));
  }

  // (14) Ta'minotchi sahifasidan to'g'ridan-to'g'ri kirim qo'shish — bu
  // avtomatik ravishda umumiy Mahsulotlar ro'yxatiga qo'shiladi va, to'lov
  // turidan qat'iy nazar, aynan shu ta'minotchi tarixida saqlanadi. Bir
  // nechta mahsulot-qatori bo'lsa, hammasi BITTA kirim hujjati sifatida
  // (bir yetkazib berish) birga saqlanadi.
  const [askNew, newAsk] = useNewConfirm();
  const kirimSaving = useRef(false);
  async function handleAddKirim(e) {
    e.preventDefault();
    if (kirimSaving.current) return;
    kirimSaving.current = true;
    try { await saveKirim(); } finally { kirimSaving.current = false; }
  }
  async function saveKirim() {
    // Ikki xil rejimdagi qatorlar 1 asosiy birlikka (dona, litr) o'tkaziladi.
    const lines = baseLines(kirimLines, products, usdRate);

    // (2026-12-10) Tan narx eskisidan 2 barobardan ko'p farq qilsa — so'raymiz
    // (masalan 10 000 o'rniga 100 000 yozib qo'yilgan bo'lsa).
    const dupMsg = dupBlock(kirimLines, products, (l) => validPartType(l.new_product_part_type));
    if (dupMsg) { alert(dupMsg); return; }
    // «Yangi» belgilanganlari: rostdan yangimi — aniq tasdiq (o'xshashlari bilan).
    const r = await askNew(lines.filter((l) => l.isNew).map((l) => ({ key: l.key, name: l.new_product_name, qty: l.quantity, unit: l.new_product_unit })), products);
    if (!r) return;
    if (r !== 'ok') { updateKirimLine(r.key, joinPatch(kirimLines.find((l) => l.key === r.key), r.product)); return; }
    if (!confirmBigCostChanges(lines, products)) return;
    // Razborka qismlari to'g'ri kiritilganmi.
    const kitErr = kitLinesError(lines);
    if (kitErr) { alert(kitErr); return; }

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
      // (3/c-fix3) Mahsulotlar sahifasidagi kabi — ikki xil rejim
      // yoqilgan bo'lsa, "1 butunga necha X" va "1 butun narxi" majburiy.
      if (line.isNew && line.new_product_dual_mode && (Number(line.new_product_whole_size || 0) <= 0 || Number(line.new_product_whole_price || 0) <= 0)) {
        alert(`"${line.new_product_name || 'mahsulot'}" uchun "1 butunga necha ${line.new_product_unit}" va "1 butun narxi" maydonlarini to'g'ri kiriting`);
        return;
      }
    }

    // (2026-09-23) To'lov taqsimoti — butun hujjat uchun bir marta.
    const total = kirimDocTotal();
    let payment;
    if (docPaymentMode === 'aralash') {
      payment = {
        naqd: Number(docMixedNaqd) || 0,
        karta: Number(docMixedKarta) || 0,
        nasiya: Number(docMixedNasiya) || 0,
      };
      const sum = payment.naqd + payment.karta + payment.nasiya;
      if (Math.round(sum) !== Math.round(total)) {
        alert(`To'lov summalari (${money(sum)}) hujjat jamisiga (${money(total)}) teng emas`);
        return;
      }
    } else {
      payment = {
        naqd: docPaymentMode === 'naqd' ? total : 0,
        karta: docPaymentMode === 'karta' ? total : 0,
        nasiya: docPaymentMode === 'nasiya' ? total : 0,
      };
    }

    const paidOk = saysOpening(docNote);
    if (paidOk && !confirm(OPENING_ASK)) return;
    // (2026-12-14) AI aytgan, mavjud mahsulotlarning yangi sotish narxlari.
    const aiPrices = lines.map((l) => (!l.isNew && l.product_id && Number(l.ai_sale_price) > 0 ? Math.round(Number(l.ai_sale_price)) : null));
    const pendingId = pendingKirim?.id ?? null;
    try {
      const saved = await api.addSupplierKirim(detail.supplier_name, {
        date: canBackdate ? docDate : undefined,
        note: docNote,
        location_id: docLocationId ?? undefined,
        payment,
        pending_kirim_id: pendingId ?? undefined,
        exchange_return_id: exchange?.id, paid_ok: paidOk || undefined,
        advance_id: goodsLink.advance_id || undefined, trip_id: goodsLink.trip_id || undefined,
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
      if (exchange || goodsLink.advance_id || goodsLink.trip_id) window.dispatchEvent(new Event(GOODS_CHANGED));
      if (saved?.link_note) alert(saved.link_note);
      setGoodsLink({});
      closeKirimModal();
      setKirimLines([emptyKirimLine()]);
      setDocNote('');
      await refreshDetail();
      load();
      api.listProducts().then(setProducts).catch(() => {});
      // (2026-12-10) Razborka qismlari — yangi yaratilgan mahsulotga yoziladi.
      await saveKitLines(lines, saved?.product_ids);
      api.listProducts().then(setProducts).catch(() => {});
      // (2026-12-10) Saqlangan zahoti — narx va etiketka oynasi.
      if (pendingId != null) window.dispatchEvent(new Event('posway-pendingkirims-changed'));
      const overrides = {};
      aiPrices.forEach((said, i) => {
        const pid = saved && Array.isArray(saved.product_ids) ? saved.product_ids[i] : null;
        // Aytilgan narx bo'lmasa va tan narx o'zgargan bo'lsa — foiz jadvalidagi yangi narx.
        const l = lines[i];
        const price = said || (l && !l.isNew ? newPriceForExisting(markup, products.find((x) => String(x.id) === String(l.product_id)), l.unit_cost) : null);
        if (price && pid != null) overrides[String(pid)] = price;
      });
      setLabelPrices(Object.keys(overrides).length ? overrides : null);
      if (saved && saved.document_id) setLabelsDocId(saved.document_id);
    } catch (err) {
      alert(err.message || "Kirim qo'shishda xatolik yuz berdi");
    }
  }

  // (14) Kirim hujjatini chek printeriga chop etish — sotuv cheki bilan
  // bir xil usulda (72 mm lenta, qog'oz uzunligi mazmunga qarab, oyna ochilmaydi).
  function printKirimDocument(doc) {
    printReceipt(buildKirimReceiptData(doc));
  }

  async function openDocView(docSummaryRow) {
    try {
      const full = await api.getKirimDocument(docSummaryRow.id);
      setDocView(full);
    } catch (err) {
      alert(err.message || "Hujjatni ochishda xatolik yuz berdi");
    }
  }

  // (2026-12-24) Kirim sababi bilan bekor qilinadi (components/KirimCancelModal.jsx).
  function askCancel(items, { docId, entryId }) {
    const legacy = String(docId || '').startsWith('legacy-');
    setCancelTarget({ items, docId, entryId: entryId ?? (legacy ? Number(String(docId).replace('legacy-', '')) : null), supplier: items[0]?.supplier_name || detail?.supplier_name || '' });
  }
  async function afterCancel() {
    setCancelTarget(null);
    setDocView(null);
    window.dispatchEvent(new Event(GOODS_CHANGED));
    await refreshDetail();
    load();
    api.listProducts().then(setProducts).catch(() => {});
  }

  function openEditEntry(d) {
    setEditingEntry(d);
    const p = d.product_id ? products.find((x) => String(x.id) === String(d.product_id)) : null;
    const sp = p ? String(Math.round(Number(p.sale_price) || 0)) : '';
    setEditForm({ quantity: d.quantity ?? '', unit_cost: d.unit_cost ?? '', payment_type: d.payment_type || 'nasiya', note: d.note || '', sale_price: sp, orig_sale_price: sp, orig_cost: String(d.unit_cost ?? '') });
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    try {
      const sp = Number(editForm.sale_price) || 0;
      const cost = Number(editForm.unit_cost) || 0;
      if (editingEntry.product_id && sp > 0 && cost > 0 && sp < cost && !confirm(`Diqqat! Sotish narxi (${money(sp)}) tan narxdan (${money(cost)}) past. Davom etilsinmi?`)) return;
      await api.updateSupplierDebtEntry(editingEntry.id, {
        quantity: editingEntry.product_id ? +editForm.quantity : undefined,
        unit_cost: editingEntry.product_id ? +editForm.unit_cost : undefined,
        payment_type: editForm.payment_type,
        note: editForm.note,
      });
      // (2026-12-10) Sotish narxi ham shu yerda — Mahsulotlardagi tahrirlash kabi.
      const priceChanged = editingEntry.product_id && sp > 0 && String(Math.round(sp)) !== String(editForm.orig_sale_price);
      if (priceChanged) await api.markPriceReviewed(editingEntry.product_id, { sale_price: Math.round(sp) });
      const docId = editingEntry.kirim_document_id;
      const costChanged = String(editForm.unit_cost) !== String(editForm.orig_cost);
      setEditingEntry(null);
      await refreshDetail();
      load();
      api.listProducts().then(setProducts).catch(() => {});
      if (docId && (priceChanged || costChanged) && confirm("Narx o'zgardi. Etiketkani qayta chiqarasizmi?")) setLabelsDocId(docId);
    } catch (err) {
      alert(err.message || 'Tahrirlashda xatolik yuz berdi');
    }
  }

  async function handleCancelReturn(r) {
    if (!confirm(`${som(r.total)} so'mlik qaytarish bekor qilinsinmi? Mahsulot qoldiqqa, qarz va kassa avvalgi holiga qaytadi.`)) return;
    try {
      await api.cancelSupplierReturn(r.id);
      await refreshDetail();
      load();
      api.listProducts().then(setProducts).catch(() => {});
    } catch (err) { alert(err.message); }
  }

  async function handleCreateSupplier(e) {
    e.preventDefault();
    try {
      // (2026-12-14) Kutilayotgan kirim uchun: ta'minotchi bor-u telefoni yo'q bo'lsa — faqat telefon yoziladi.
      const r = newSupplier.exists
        ? await api.setSupplierPhone(newSupplier.name, newSupplier.phone)
        : await api.createSupplier({ name: newSupplier.name, phone: newSupplier.phone });
      const pending = newSupplier.pending;
      setNewSupplier(null);
      load();
      if (pending) {
        await openPendingKirim(pending, r.supplier_name || newSupplier.name);
        return;
      }
      await openDetail({ supplier_name: r.supplier_name });
    } catch (err) {
      alert(err.message || "Ta'minotchi qo'shishda xatolik");
    }
  }

  // Bitta hujjatdagi satrlar (to'lov bo'yicha bo'lingan bo'laklar) — mahsulot bo'yicha birlashtiriladi.
  function mergeDocItems(items) {
    const map = new Map();
    for (const it of items || []) {
      const key = it.product_id ? `p${it.product_id}` : `e${it.id}`;
      const prev = map.get(key);
      if (prev) { prev.quantity = (Number(prev.quantity) || 0) + (Number(it.quantity) || 0); prev.amount = (Number(prev.amount) || 0) + (Number(it.amount) || 0); }
      else map.set(key, { ...it });
    }
    return [...map.values()];
  }

  function paymentBadge(type) {
    if (type === 'karta') return '💳 Karta';
    if (type === 'naqd') return '💵 Naqd';
    return '📒 Nasiya';
  }

  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={xlHeadRef}>
        <h2 style={{ margin: 0 }}>Ta'minotchilar</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ListExportButtons
            getData={() => {
              const sum = (k) => suppliers.reduce((t, x) => t + Number(x[k] || 0), 0);
              return {
                title: "Ta'minotchilarga qarzim",
                columns: [{ label: "Ta'minotchi" }, ...['Jami olingan', "Darhol to'langan", 'Qarzga olingan', "Qarzdan to'langan", 'Qaytarilgan', 'Qoldiq qarz'].map((label) => ({ label, align: 'right' }))],
                rows: suppliers.map((x) => [x.supplier_name, ...['total_purchased', 'total_cash', 'total_debt', 'total_paid', 'total_returned', 'balance'].map((k) => money(x[k]))]),
                totals: ['Jami', ...['total_purchased', 'total_cash', 'total_debt', 'total_paid', 'total_returned', 'balance'].map((k) => money(sum(k)))],
              };
            }}
          />
          {canKirim && user?.multi_branch && <button className="btn secondary" onClick={() => setBranchReceived(true)}>📦 Filialdan kelganlar</button>}
          {canKirim && <button className="btn secondary" onClick={() => setOldDebtModal(true)}>+ Eski qarz qo'shish</button>}
          {canKirim && <button className="btn" onClick={() => setNewSupplier({ name: '', phone: '' })}>+ Yangi ta'minotchi</button>}
        </div>
        <div className="xl-filters">
          <input className="xl-search" value={supplierSearch} onChange={(e) => setSupplierSearch(e.target.value)} placeholder="🔍 Ta'minotchi ismi yoki telefoni..." />
        </div>
      </div>

      {branchReceived && <BranchReceivedModal onClose={() => setBranchReceived(false)} />}
      <div className="card" style={{ marginBottom: 16, color: 'var(--text-dim)', fontSize: 13 }}>
        Mahsulot kirim qilish: ta'minotchini tanlang (yoki "+ Yangi ta'minotchi") → <b>Ochish</b> → <b>+ Yangi kirim</b>. Kirim saqlangach narx va etiketka oynasi o'zi ochiladi. Ta'minotchi ichida — qaysi kuni nima, nechta, nech puldan kelgani.
      </div>

      <div className="card">
        <table className="stack-table xl-table">
          <thead><tr><th className="xl-grow">Ta'minotchi</th><th>Telefon</th><th>Jami olingan</th><th>Darhol to'langan</th><th>Qarzga olingan</th><th>Qarzdan to'langan</th><th>Qaytarilgan</th><th>Qoldiq qarz</th><th></th></tr></thead>
          <tbody>
            {findPeople(suppliers, supplierSearch, (s) => s.supplier_name).map((s) => (
              <tr key={s.supplier_name} className="row-click" style={{ cursor: 'pointer' }} onClick={() => openDetail(s)} title="Bosing — ichkariga kirish">
                <td className="stack-title" style={{ fontWeight: 800, fontSize: 17, color: 'var(--accent)' }}>{s.supplier_name} <span style={{ fontSize: 20 }}>›</span></td>
                <td data-label="Telefon">{s.phone || <span style={{ color: 'var(--text-dim)' }}>—</span>}</td>
                <td data-label="Jami olingan">{som(s.total_purchased)}</td>
                <td data-label="Darhol to'langan">{som(s.total_cash)}</td>
                <td data-label="Qarzga olingan">{som(s.total_debt)}</td>
                <td data-label="Qarzdan to'langan">{Number(s.total_paid) > 0 ? <>−{som(s.total_paid)}</> : 0}</td>
                <td data-label="Qaytarilgan">
                  {Number(s.total_returned) > 0 ? <>−{som(s.total_returned)}</> : Number(s.total_goods_back) > 0 ? '' : 0}
                  {Number(s.total_goods_back) - Number(s.total_returned) > 0.5 && <div className="dim-line">puli qaytgan: {som(s.total_goods_back - s.total_returned)}</div>}
                </td>
                <td data-label="Qoldiq qarz">
                  <span className={`badge ${s.balance > 0 ? 'red' : 'green'}`}>{som(s.balance)}</span>
                </td>
                <td className="actions-cell"><div className="actions-wrap">
                  <button className="btn" onClick={(e) => { e.stopPropagation(); openDetail(s); }}>Ochish ›</button>
                  {canPaySupplier && s.balance > 0 && <button className="btn secondary" onClick={(e) => { e.stopPropagation(); setPayModal(s); }}>To'lov qilish</button>}
                </div></td>
              </tr>
            ))}
            {suppliers.length === 0 && <tr><td colSpan={9} style={{ color: 'var(--text-dim)' }}>Ta'minotchi yo'q — "+ Yangi ta'minotchi" ni bosing</td></tr>}
          </tbody>
        </table>
      </div>

      {payModal && (
        // (3/c-fix1) To'lov summasi tasodifan yo'qolib qolmasligi uchun
        // tashqariga bosilganda endi yopilmaydi.
        <div className="modal-overlay">
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handlePay}>
            <h3 style={{ marginTop: 0 }}>{payModal.supplier_name} — to'lov qilish</h3>
            <div className="form-row"><label>Qoldiq qarz: {money(payModal.balance)}</label></div>
            <div className="form-row"><label>To'lov summasi</label><MoneyInput required value={payAmount} onFocus={(e) => e.target.select()} onChange={(v) => setPayAmount(v)} /></div>
            <PayPicker label="Qanday to'landi?" value={payMethod} onChange={setPayMethod} only={['naqd', 'karta']} hints={false} />
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setPayModal(null)}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }}>Tasdiqlash</button>
            </div>
          </form>
        </div>
      )}

      {oldDebtModal && (
        <div className="modal-overlay">
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleAddOldDebt}>
            <h3 style={{ marginTop: 0 }}>Eski qarz qo'shish</h3>
            <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 10 }}>
              Bu ilovadan oldingi, mahsulot xaridiga bog'lanmagan qarzlar uchun.
            </div>
            <SupplierInput
              name={oldDebtSupplier}
              phone={oldDebtPhone}
              onName={setOldDebtSupplier}
              onPhone={setOldDebtPhone}
              suppliers={suppliers}
              listId="supplier-list-old-debt"
            />
            <div className="form-row">
              <label>Qarz summasi *</label>
              <MoneyInput required value={oldDebtAmount} onFocus={(e) => e.target.select()} onChange={(v) => setOldDebtAmount(v)} />
            </div>
            <div className="form-row">
              <label>Qarz qachondan boshlangan?</label>
              <input type="date" value={oldDebtDate} disabled={!canBackdate} onChange={(e) => setOldDebtDate(e.target.value)} />
            </div>
            <div className="form-row">
              <label>Izoh (ixtiyoriy)</label>
              <input value={oldDebtNote} onChange={(e) => setOldDebtNote(e.target.value)} placeholder="Masalan: ilovadan oldingi qarz" />
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setOldDebtModal(false)}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }}>Qo'shish</button>
            </div>
          </form>
        </div>
      )}

      {detail && (() => {
        const sum = suppliers.find((x) => x.supplier_name === detail.supplier_name) || {};
        const docs = detail.documents || [];
        const payRows = detail.payments.filter((p) => !p.return_id); // mol qaytarish — alohida jadvalda
        return (
        <div className="modal-overlay" onClick={() => setDetail(null)}>
          <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
            {/* (2026-12-10) Ta'minotchi sahifasi: kim, telefoni, qaysi kuni nima kelgan — batafsil. */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: 24 }}>🏭 {detail.supplier_name}</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {canPaySupplier && Number(sum.balance) > 0 && <button className="btn secondary" onClick={() => { setDetail(null); setPayModal(sum); }}>To'lov qilish</button>}
                {canKirim && <button className="btn secondary" onClick={() => { setReturnStart(null); setReturnOpen(true); }}>↩️ Mahsulot qaytarish</button>}
                {canKirim && <button className="btn" style={{ minHeight: 52, fontSize: 17 }} onClick={openKirimModal}>📥 + Yangi kirim</button>}
              </div>
            </div>
            {/* (2026-12-08) Ta'minotchi telefoni — ikki marta yozilib qolmasligi uchun. */}
            <SupplierPhoneRow name={detail.supplier_name} initial={sum.phone || ''} canEdit={canKirim} onSaved={load} />

            <div className="stat-grid sup-stats" style={{ marginBottom: 14 }}>
              <div className="stat-card"><div className="label">Kirimlar soni</div><div className="value">{docs.length} ta</div></div>
              <div className="stat-card"><div className="label">Jami olingan</div><div className="value">{som(sum.total_purchased)}</div>{Number(sum.total_goods_back) > 0 && <small>qaytarilgani ayrilsa: {som(sum.total_net)}</small>}</div>
              <div className="stat-card"><div className="label">Darhol to'langan (naqd, karta)</div><div className="value">{som(sum.total_cash)}</div></div>
              <div className="stat-card"><div className="label">Qarzga olingan</div><div className="value">{som(sum.total_debt)}</div></div>
              <div className="stat-card"><div className="label">Qarzdan to'langan</div><div className="value">{Number(sum.total_paid) > 0 ? '−' : ''}{som(sum.total_paid)}</div></div>
              {Number(sum.total_goods_back) > 0 && <div className="stat-card"><div className="label">Qaytarilgan mahsulot</div><div className="value">{Number(sum.total_returned) > 0 ? '−' : ''}{som(sum.total_returned > 0 ? sum.total_returned : sum.total_goods_back)}</div>{Number(sum.total_goods_back) - Number(sum.total_returned) > 0.5 && <small>{Number(sum.total_returned) > 0 ? `yana ${som(sum.total_goods_back - sum.total_returned)} puli qaytgan` : 'puli qaytgan, qarzga tegmagan'}</small>}</div>}
              <div className="stat-card"><div className="label">{Number(sum.balance) < 0 ? 'Bizga qarzi (keyingi mahsulotdan ushlanadi)' : 'Qoldiq qarzim'}</div><div className="value" style={{ color: Number(sum.balance) > 0 ? 'var(--red)' : 'var(--green)' }}>{som(Math.abs(Number(sum.balance) || 0))}</div></div>
            </div>

            <h4 style={{ marginBottom: 6 }}>📦 Kelgan mahsulotlar (sana bo'yicha)</h4>
            {docs.length === 0 && !(detail.openings || []).length && <div style={{ color: 'var(--text-dim)', marginBottom: 12 }}>Hali kirim yo'q — "+ Yangi kirim" ni bosing.</div>}
            {[...docs, ...(detail.openings || []).map((o) => ({ ...o, opening: true }))].sort((a, b) => Date.parse(b.created_at || b.date) - Date.parse(a.created_at || a.date)).map((doc) => {
              if (doc.opening) return <OpeningCard key={`o${doc.id}`} d={doc} />;
              const items = mergeDocItems(doc.items);
              return (
                <div key={doc.id} className="card" style={{ padding: '10px 12px', marginBottom: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                    <div style={{ fontWeight: 800, fontSize: 17 }}>
                      📅 {new Date(doc.date).toLocaleDateString('uz-UZ')}
                      <span style={{ fontWeight: 600, color: 'var(--text-dim)', fontSize: 14 }}> • {items.length} xil mahsulot • {money(doc.total)}</span>
                      {' '}<DocPayBadges items={doc.items} />
                      {doc.labels_printed === false && <span className="badge orange" style={{ marginLeft: 8 }}>🏷 etiketka chiqmagan</span>}
                      {doc.writeoff && <span className="badge red" style={{ marginLeft: 8 }}>🗑 {doc.writeoff.items.map((x) => `${x.product_name} ×${x.quantity}`).join(', ')} yaroqsizga chiqarilgan</span>}
                    </div>
                    <div className="doc-acts">
                      <DocPrint doc={doc} />
                      {!doc.is_legacy && <button className="btn secondary" style={{ padding: '6px 10px' }} onClick={() => setLabelsDocId(doc.id)}>🏷 Narx / etiketka</button>}
                      <button className="btn secondary" style={{ padding: '6px 10px' }} onClick={() => openDocView(doc)}>Ko'rish</button>
                    </div>
                  </div>
                  {doc.note && <div style={{ color: 'var(--text-dim)', fontSize: 13, marginBottom: 4 }}>Izoh: {doc.note}</div>}
                  <table className="xl-table xl-flat">
                    <thead><tr><th>Mahsulot</th><th>Soni</th><th>Narxi (tan)</th><th>Summa</th></tr></thead>
                    <tbody>
                      {items.map((it) => (
                        <tr key={it.id}>
                          <td>{it.product_name || <span style={{ color: 'var(--text-dim)' }}>Eski qarz</span>}</td>
                          <td>{it.quantity != null ? <>{Math.round(Number(it.quantity) * 1000) / 1000}{it.stock_before != null && <div className="kirim-math">{Math.round(it.stock_before * 1000) / 1000} + {Math.round(Number(it.quantity) * 1000) / 1000} = {Math.round((it.stock_before + Number(it.quantity)) * 1000) / 1000}</div>}{it.stock_before === null && it.product_id && <div className="kirim-math">🆕 yangi mahsulot</div>}</> : '-'}</td>
                          <td>{it.product_id ? som(it.unit_cost || 0) : '-'}</td>
                          <td>{som(it.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}

            {(detail.cancelled || []).map((c) => (
              <div key={`c${c.id}`} className="card cancelled-doc">
                <div><b>🛑 {new Date(c.date).toLocaleDateString('uz-UZ')} · bekor qilingan kirim, {som(c.total)}</b> <span className="badge red">{c.reason_label}</span></div>
                <div>{c.items.map((i) => `${i.product_name || 'Eski qarz'}${i.quantity != null ? ` ×${Math.round(i.quantity * 1000) / 1000}` : ''} (${som(i.unit_cost || i.amount)})`).join(', ')}</div>
                <small>{[c.money.naqd > 0 && `💵 ${som(c.money.naqd)} kassaga qaytdi`, c.money.karta > 0 && `💳 ${som(c.money.karta)} kartaga qaytdi`, c.money.qarz > 0 && `📒 qarz ${som(c.money.qarz)} kamaydi`, c.reason_note, `${c.cancelled_by}, ${new Date(c.cancelled_at).toLocaleString('uz-UZ')}`].filter(Boolean).join(' · ')}</small>
              </div>
            ))}

            {(detail.returns || []).length > 0 && (
              <>
                <h4>↩️ Qaytarilgan mahsulotlar</h4>
                <table className="xl-table xl-flat">
                  <thead><tr><th>Sana</th><th>Mahsulot</th><th>Summa</th><th>Puli</th><th></th></tr></thead>
                  <tbody>
                    {detail.returns.map((r) => (
                      <tr key={r.id} style={r.cancelled ? { opacity: 0.5, textDecoration: 'line-through' } : undefined}>
                        <td>{new Date(r.created_at).toLocaleDateString('uz-UZ')}</td>
                        <td>{r.items.map((it) => `${it.product_name} ×${it.quantity}`).join(', ')}{r.note ? <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>{r.note}</div> : null}</td>
                        <td>{som(r.total)}</td>
                        <td>{r.exchange && !r.cancelled && ['kutilmoqda', 'keldi'].includes(r.exchange.status) ? (r.exchange.status === 'keldi' ? '🔄 almashtirildi, keldi' : <b style={{ color: 'var(--red)' }}>🔄 almashtirish kutilmoqda</b>) : [r.naqd > 0 && `💵 ${som(r.naqd)} qaytdi`, r.karta > 0 && `💳 ${som(r.karta)} qaytdi`, r.total - r.naqd - r.karta > 0 && `📒 ${som(r.total - r.naqd - r.karta)} hisobdan ayrildi`].filter(Boolean).join(', ')}</td>
                        <td className="ret-acts">
                          {canKirim && !r.cancelled && r.exchange?.status === 'kutilmoqda' && (
                            <>
                              <button className="btn" onClick={() => openExchangeKirim(r)}>📥 Keldi</button>
                              <button className="btn secondary" onClick={() => handleSettle(r, 'naqd', 'almashtirmadi, puli naqd qaytdi')}>💵 Naqd qaytdi</button>
                              <button className="btn secondary" onClick={() => handleSettle(r, 'karta', 'almashtirmadi, puli kartaga qaytdi')}>💳 Karta</button>
                              <button className="btn secondary" onClick={() => handleSettle(r, 'qarz', 'almashtirmadi, qarzdan ayrildi')}>📒 Qarzdan</button>
                            </>
                          )}
                          {canKirimEdit && !r.cancelled && r.exchange?.status !== 'keldi' && <button className="btn danger" onClick={() => handleCancelReturn(r)}>Bekor qilish</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            <h4>💸 To'lovlar</h4>
            <table className="xl-table xl-flat">
              <thead><tr><th>Sana</th><th>Summa</th><th>Turi</th><th>Holati</th><th></th></tr></thead>
              <tbody>
                {payRows.map((p) => (
                  <tr key={p.id} style={p.cancelled ? { opacity: 0.5, textDecoration: 'line-through' } : undefined}>
                    <td>{new Date(p.created_at).toLocaleDateString('uz-UZ')}</td>
                    <td>{som(p.amount)}</td>
                    <td>{p.payment_method === 'karta' ? '💳 Karta' : '💵 Naqd'}</td>
                    <td>{p.cancelled ? 'Bekor qilingan' : 'Faol'}</td>
                    <td>
                      {canKirimEdit && !p.cancelled && (
                        <button className="btn danger" style={{ textDecoration: 'none' }} onClick={() => handleCancelPayment(p.id)}>
                          Bekor qilish
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {payRows.length === 0 && <tr><td colSpan={5} style={{ color: 'var(--text-dim)' }}>To'lovlar yo'q</td></tr>}
              </tbody>
            </table>
            <button className="btn secondary" style={{ width: '100%', marginTop: 10 }} onClick={() => setDetail(null)}>Yopish</button>
          </div>
        </div>
        );
      })()}

      {/* (31) Muhim: bu ikkita modal "Tarix" oynasi (detail) USTIGA ochiladi,
          shuning uchun JSX'da ATAYLAB detail'dan KEYIN joylashtirilgan —
          aks holda "detail" oynasi keyinroq render bo'lganidan (DOM'da
          keyingi) ustiga chiqib, ularning tugmalarini bosib bo'lmay qolar edi. */}
      {/* (14) Bitta yetkazib berishda kelgan BIR NECHTA mahsulotni bitta
          hujjat sifatida qo'shish — har bir mahsulot o'z qatorida, "+ Yana
          mahsulot qo'shish" bilan istalgancha qator qo'shish mumkin. */}
      {newAsk}
      {kirimModal && detail && (
        // (3/c-fix1) Bu — bir nechta mahsulotli, uzun/skroll qilinadigan
        // forma ("yuk kirim qilish"); aynan shu yerda tashqariga bosilib
        // hammasi yo'qolib qolishi eng ko'p shikoyat qilingan holat edi.
        <div className="modal-overlay">
          <form className="modal modal--wide kirim-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleAddKirim}>
            <h3 style={{ marginTop: 0 }}>{detail.supplier_name} — yangi kirim hujjati</h3>
            {draftRestored && <div style={DRAFT_BANNER_STYLE}>↩ Tugallanmagan kirim — yozganlaringiz saqlangan, davom eting.</div>}
            <div className="kf-top">
            {locations.length > 1 && <LocationPicker locations={locations} value={docLocationId} onChange={setDocLocationId} label="Qayerga tushadi? *" className="c-loc" />}

              <div className="form-row c-date">
                <label>Sana</label>
                <input type="date" value={docDate} disabled={!canBackdate} onChange={(e) => setDocDate(e.target.value)} />
              </div>
              <div className="form-row c-note">
                <label>Izoh (ixtiyoriy)</label>
                <input value={docNote} onChange={(e) => setDocNote(e.target.value)} placeholder="masalan: bozordan olingan mahsulot" />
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
            {kirimLines.map((line, idx) => {
              const prod = !line.isNew && line.product_id ? products.find((x) => String(x.id) === String(line.product_id)) : null;
              const dup = lineDup(line, products, validPartType(line.new_product_part_type));
              return (
              <div key={line.key} className="kirim-line kl-row">
                <div className="kl-main">
                  <span className="kl-num">{idx + 1}</span>
                  <label className="kl-new" title="Yangi mahsulot (ro'yxatda yo'q)">
                    <input type="checkbox" checked={line.isNew} onChange={(e) => updateKirimLine(line.key, { isNew: e.target.checked })} />
                    <span>Yangi</span>
                  </label>
                  <div className="kl-name">
                    {line.isNew ? (
                      <div className="kl-newname">
                        <input required placeholder="Mahsulot nomi *" value={line.new_product_name} onChange={(e) => updateKirimLine(line.key, { new_product_name: e.target.value })} />
                        <div className="scan-row kl-bc"><input placeholder="🏷 Shtrix-kod (bo'sh — avto)" value={line.new_product_barcode || ''} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} onChange={(e) => updateKirimLine(line.key, { new_product_barcode: e.target.value.trim() })} title="Mahsulotda zavod shtrix-kodi bo'lsa — skaner bilan o'qiting. Bo'sh qolsa avtomatik yaratiladi." /><ScanButton onCode={(code) => updateKirimLine(line.key, { new_product_barcode: code })} /></div>
                      </div>
                    ) : (
                      <KirimProductPicker
                        products={products}
                        value={line.product_id}
                        onSelect={(id) => updateKirimLine(line.key, { product_id: id, new_product_oem: '', new_product_brand: '', new_product_car_models: '' })}
                        onUnknownCode={(code) => updateKirimLine(line.key, { isNew: true, product_id: '', new_product_barcode: code })}
                      />
                    )}
                  </div>
                  <div className="kl-type">
                    {line.isNew ? (
                      <TypeSelect types={partTypes} value={validPartType(line.new_product_part_type)} onChange={(v) => updateKirimLine(line.key, { new_product_part_type: v })} />
                    ) : <span className="kl-dim">{prod ? (partTypes.find((t) => t.key === prod.part_type)?.label || '') : ''}</span>}
                  </div>
                  <div className="kl-qty">
                    <input required type="text" inputMode="decimal" placeholder="0" value={line.quantity} onFocus={(e) => e.target.select()} onChange={(e) => updateKirimLine(line.key, { quantity: e.target.value.replace(',', '.') })} />
                    <small>{lineUnit(line)}</small>
                  </div>
                  <div className="kl-cost">
                    <CostInput
                      required
                      label=""
                      currency={line.cost_currency}
                      value={line.unit_cost}
                      usd={line.cost_usd}
                      rate={usdRate}
                      onChange={({ currency, value, usd }) => updateKirimLine(line.key, { cost_currency: currency, cost_usd: usd, unit_cost: value })}
                    />
                  </div>
                  <div className="kl-sale">
                    {line.isNew ? (
                      <>
                        <MoneyInput required placeholder={line.new_product_dual_mode ? `1 ${line.new_product_unit} narxi` : 'Sotish narxi'} value={line.new_product_sale_price} onFocus={(e) => e.target.select()} onChange={(val) => updateKirimLine(line.key, { new_product_sale_price: val })} />
                        <MarkupHint cfg={markup} cost={baseCost(line, prod, usdRate)} value={line.new_product_sale_price} onUse={(val) => updateKirimLine(line.key, { new_product_sale_price: val })} />
                      </>
                    ) : <span className="kl-dim">{prod ? som(prod.sale_price) : ''}</span>}
                  </div>
                  <div className="kl-sum">{Number(line.quantity) > 0 && Number(line.unit_cost) > 0 ? som(lineTotal(line, prod, usdRate)) : '—'}</div>
                  <div className="kl-del">
                    {kirimLines.length > 1 && (
                      <button type="button" className="btn danger" title="Qatorni o'chirish" onClick={() => removeKirimLine(line.key)}>✕</button>
                    )}
                  </div>
                </div>

                {/* (2026-12-21) Do'konda bor mahsulot — «Boriga qo'shish» yoki «Alohida ochish». */}
                <ExistingChoice line={line} prod={prod} dup={dup} products={products} partTypes={partTypes} partType={validPartType(line.new_product_part_type)} qty={baseLine(line, prod, usdRate).quantity} supplier={detail?.supplier_name} onPatch={(patch) => updateKirimLine(line.key, patch)} />
                <WholeSwitch line={line} prod={prod} rate={usdRate} onPatch={(patch) => updateKirimLine(line.key, patch)} />
                <AiCandidatesHint line={dup ? { ...line, ai_candidates: [] } : line} onPatch={(patch) => updateKirimLine(line.key, patch)} />
                {prod && (
                  <KirimCostHint compact product={prod} unitCost={baseCost(line, prod, usdRate)} onUseOld={(patch) => updateKirimLine(line.key, patch)} factor={lineFactor(line, prod)} />
                )}
                <AiSalePriceRow line={line} note="saqlagach narx-etiketka oynasida qo'yiladi" onPatch={(patch) => updateKirimLine(line.key, patch)} />

                <details className="kl-more">
                  <summary>➕ Qo'shimcha{line.isNew ? ': brend, mashina, birlik, minimal qoldiq, ikki xil rejim, chap/o\'ng' : ''}, kafolat{line.kit_enabled && hasSides(line.kit_rows) ? <b className="kl-on"> ↔️ Chap/o'ng yoqilgan</b> : null}</summary>
                  <div className="kl-more-body">
                    {line.isNew && (
                      <>
                        <div className="kl-grid">
                          <div className="form-row">
                            <label>Brend</label>
                            <BrandInput products={products} value={line.new_product_brand} onChange={(v) => updateKirimLine(line.key, { new_product_brand: v })} />
                          </div>
                          <div className="form-row">
                            <label>Mos mashina modellari</label>
                            <ModelInput products={products} value={line.new_product_car_models} onChange={(v) => updateKirimLine(line.key, { new_product_car_models: v })} placeholder="masalan: Nexia, Cobalt, Malibu" />
                          </div>
                          {oem.enabled && (
                            <div className="form-row">
                              <label>{oem.label}</label>
                              <input value={line.new_product_oem || ''} onChange={(e) => updateKirimLine(line.key, { new_product_oem: e.target.value })} placeholder="masalan: 52054251" />
                            </div>
                          )}
                          <div className="form-row">
                            <label>O'lchov birligi</label>
                            <select value={line.new_product_unit} onChange={(e) => updateKirimLine(line.key, { new_product_unit: e.target.value })}>
                              {UNIT_OPTIONS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                            </select>
                          </div>
                          <div className="form-row">
                            <label>Minimal qoldiq</label>
                            <input type="number" value={line.new_product_min_quantity} onFocus={(e) => e.target.select()} onChange={(e) => updateKirimLine(line.key, { new_product_min_quantity: e.target.value })} />
                          </div>
                        </div>
                        <div className="form-row" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <input type="checkbox" id={`dual_mode_${line.key}`} style={{ width: 'auto' }} checked={!!line.new_product_dual_mode} onChange={(e) => updateKirimLine(line.key, { new_product_dual_mode: e.target.checked })} />
                          <label htmlFor={`dual_mode_${line.key}`} style={{ marginBottom: 0 }}>Ikki xil rejimda sotish (masalan: butun shisha HAM, litrlab HAM)</label>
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
                                <input value={line.new_product_whole_label} onChange={(e) => updateKirimLine(line.key, { new_product_whole_label: e.target.value })} placeholder="masalan: shisha" />
                              </div>
                              <div className="form-row">
                                <label>1 {line.new_product_whole_label || 'butun'}ga necha {line.new_product_unit} *</label>
                                <input required type="text" inputMode="decimal" value={line.new_product_whole_size} onFocus={(e) => e.target.select()} onChange={(e) => updateKirimLine(line.key, { new_product_whole_size: e.target.value.replace(',', '.') })} />
                              </div>
                              <div className="form-row">
                                <label>1 {line.new_product_whole_label || 'butun'} narxi *</label>
                                <MoneyInput required value={line.new_product_whole_price} onFocus={(e) => e.target.select()} onChange={(val) => updateKirimLine(line.key, { new_product_whole_price: val })} />
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                    {line.isNew && !line.new_product_dual_mode && (
                      <KitPartsEditor
                        enabled={!!line.kit_enabled}
                        onToggle={(val) => updateKirimLine(line.key, { kit_enabled: val })}
                        rows={line.kit_rows || [emptyKitRow()]}
                        onChange={(rows) => updateKirimLine(line.key, { kit_rows: rows })}
                        kitCost={Number(line.unit_cost) || 0}
                        kitSalePrice={line.new_product_sale_price}
                        showCost
                      />
                    )}
                    {line.isNew && !line.new_product_dual_mode && (
                  <SidesBox name={line.new_product_name} enabled={!!line.kit_enabled} rows={line.kit_rows} onPatch={(patch) => updateKirimLine(line.key, patch)} kitCost={baseCost(line, prod, usdRate)} kitSalePrice={line.new_product_sale_price} showCost />
                )}
                    <WarrantyInput
                      value={line.warranty_days}
                      fallback={line.isNew ? 1 : productWarranty(prod)}
                      onChange={(val) => updateKirimLine(line.key, { warranty_days: val })}
                    />
                  </div>
                </details>
              </div>
              );
            })}

            <button type="button" className="btn secondary" style={{ width: '100%', marginBottom: 10 }} onClick={addKirimLine}>+ Yana mahsulot qo'shish</button>

            <div className="kirim-doc-total">
              Hujjat jami: {money(kirimDocTotal())}
            </div>
            <GoodsMoneyLink supplier={detail?.supplier_name} open={openGoods} value={goodsLink} onChange={setGoodsLink} />

            {/* (2026-09-23) To'lov turi endi bitta joyda, ro'yxat oxirida —
                Sotuv (kassa) sahifasidagi kabi naqd/karta/nasiya yoki
                ularning aralashmasi butun hujjat uchun bir marta tanlanadi. */}
            {exchange ? <div className="kc-money">🔄 Almashtirib kelingani uchun pul yozilmaydi: qaytarganda ayrilgan {som(exchange.total)} shu kirim bilan yopiladi. Narxi farq qilsa, farqi qarzga yoziladi.</div> : (
            <div className="form-row c-pay">
              <label>To'lov turi *</label>
              <div className="kf-pay">
                <button
                  type="button"
                  className={`btn ${docPaymentMode === 'naqd' && !docMixedOpen ? '' : 'secondary'}`}
                  style={{ flex: 1 }}
                  onClick={() => { setDocPaymentMode('naqd'); setDocMixedOpen(false); }}
                >💵 Naqd</button>
                <button
                  type="button"
                  className={`btn ${docPaymentMode === 'karta' && !docMixedOpen ? '' : 'secondary'}`}
                  style={{ flex: 1 }}
                  onClick={() => { setDocPaymentMode('karta'); setDocMixedOpen(false); }}
                >💳 Karta</button>
                <button
                  type="button"
                  className={`btn ${docPaymentMode === 'nasiya' && !docMixedOpen ? '' : 'secondary'}`}
                  style={{ flex: 1 }}
                  onClick={() => { setDocPaymentMode('nasiya'); setDocMixedOpen(false); }}
                >📒 Nasiya</button>
              <button
                type="button"
                className={`btn ${docMixedOpen ? '' : 'secondary'}`}
                onClick={() => {
                  if (!docMixedOpen) {
                    const total = kirimDocTotal();
                    setDocMixedNaqd(String(total));
                    setDocMixedKarta('0');
                    setDocMixedNasiya('0');
                  }
                  setDocMixedOpen((v) => !v);
                  setDocPaymentMode('aralash');
                }}
              >🔀 Aralash</button>
              </div>

              {docMixedOpen && (
                <div className="card" style={{ marginTop: 8, background: 'var(--panel-light)' }}>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <div className="form-row" style={{ flex: 1, marginBottom: 8 }}>
                      <label>💵 Naqd</label>
                      <MoneyInput value={docMixedNaqd} onFocus={(e) => e.target.select()} onChange={(v) => setDocMixedNaqd(v)} />
                    </div>
                    <div className="form-row" style={{ flex: 1, marginBottom: 8 }}>
                      <label>💳 Karta</label>
                      <MoneyInput value={docMixedKarta} onFocus={(e) => e.target.select()} onChange={(v) => setDocMixedKarta(v)} />
                    </div>
                    <div className="form-row" style={{ flex: 1, marginBottom: 8 }}>
                      <label>📒 Nasiya</label>
                      <MoneyInput value={docMixedNasiya} onFocus={(e) => e.target.select()} onChange={(v) => setDocMixedNasiya(v)} />
                    </div>
                  </div>
                  <div style={{
                    fontSize: 12,
                    color: Math.round((Number(docMixedNaqd) || 0) + (Number(docMixedKarta) || 0) + (Number(docMixedNasiya) || 0)) === Math.round(kirimDocTotal()) ? 'var(--text-dim)' : 'var(--red)',
                  }}>
                    Jami: {money((Number(docMixedNaqd) || 0) + (Number(docMixedKarta) || 0) + (Number(docMixedNasiya) || 0))} / {money(kirimDocTotal())}
                    {Math.round((Number(docMixedNaqd) || 0) + (Number(docMixedKarta) || 0) + (Number(docMixedNasiya) || 0)) !== Math.round(kirimDocTotal()) && ' — summalar mos kelmayapti'}
                  </div>
                </div>
              )}
            </div>
            )}

            <div className="modal-actions" style={{ display: 'flex', gap: 10, marginTop: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => { if (!kirimDirty || confirm("Yozilganlar o'chib ketadi. Bekor qilinsinmi?")) closeKirimModal(); }}>Bekor qilish</button>
              <button
                className="btn"
                style={{ flex: 1 }}
                disabled={docMixedOpen && Math.round((Number(docMixedNaqd) || 0) + (Number(docMixedKarta) || 0) + (Number(docMixedNasiya) || 0)) !== Math.round(kirimDocTotal())}
              >Saqlash</button>
            </div>
          </form>
        </div>
      )}

      {/* (14) Bitta kirim hujjatini ko'rish — ichidagi mahsulotlarni
          tahrirlash/o'chirish (mavjud, bitta-satrni o'chirish mantig'i
          ishlatiladi), chek qilib chop etish, yoki butun hujjatni bekor
          qilish. */}
      {docView && (
        <div className="modal-overlay" onClick={() => setDocView(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h3 style={{ marginTop: 0 }}>Kirim hujjati — {new Date(docView.date).toLocaleDateString('uz-UZ')}</h3>
              <div style={{ display: 'flex', gap: 8 }}>
                {!String(docView.id).startsWith('legacy-') && <button type="button" className="btn" onClick={() => { const id = docView.id; setDocView(null); setLabelsDocId(id); }}>🏷 Narx / etiketka</button>}
                <button type="button" className="btn secondary" onClick={() => printKirimDocument(docView)}>🖨️ Chek qilib chiqarish</button>
                <button type="button" className="btn secondary" onClick={() => downloadReceiptPdf(buildKirimReceiptData(docView), `kirim-${docView.id}.pdf`)}>⬇️ PDF yuklab olish</button>
              </div>
            </div>
            {docView.note && <div style={{ color: 'var(--text-dim)', fontSize: 13, marginBottom: 8 }}>Izoh: {docView.note}</div>}
            {docView.location_id != null && locations.length > 1 && (
              <div style={{ fontSize: 13, marginBottom: 8 }}>📍 Qayerga tushgan: <b>{locations.find((l) => Number(l.id) === Number(docView.location_id))?.name || '-'}</b></div>
            )}
            {/* (2026-09-23) Hujjat darajasidagi to'lov taqsimoti — endi
                to'lov turi butun hujjat uchun bir marta tanlangani uchun,
                shu yerda yig'ma holda ko'rsatamiz. */}
            {docView.payment && (
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 13, marginBottom: 10 }}>
                {docView.payment.naqd > 0 && <span>💵 Naqd: <b>{money(docView.payment.naqd)}</b></span>}
                {docView.payment.karta > 0 && <span>💳 Karta: <b>{money(docView.payment.karta)}</b></span>}
                {docView.payment.nasiya > 0 && <span>📒 Nasiya: <b>{money(docView.payment.nasiya)}</b></span>}
              </div>
            )}
            <table className="xl-table xl-flat">
              <thead><tr><th>Mahsulot</th><th>Soni</th><th>Narx</th><th>Summa</th><th>Turi</th><th></th></tr></thead>
              <tbody>
                {docView.items.map((d) => (
                  <tr key={d.id}>
                    <td>{d.product_name || <span style={{ color: 'var(--text-dim)' }}>Eski qarz</span>}</td>
                    <td>{d.quantity ?? '-'}</td>
                    <td>{som(d.unit_cost || 0)}</td>
                    <td>{som(d.amount)}</td>
                    <td>{paymentBadge(d.payment_type)}</td>
                    <td style={{ display: 'flex', gap: 4 }}>
                      {canKirimEdit && <button className="btn secondary" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => { setDocView(null); openEditEntry(d); }}>Tahrirlash</button>}
                      {canKirimEdit && <button className="btn danger" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => askCancel([d], { docId: docView.id, entryId: d.id })}>Bekor qilish</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ fontWeight: 700, textAlign: 'right', marginTop: 8 }}>Jami: {money(docView.total)}</div>
            <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
              {canKirimEdit && <button type="button" className="btn danger" style={{ flex: 1 }} onClick={() => askCancel(docView.items, { docId: docView.id })}>🛑 Kirimni bekor qilish</button>}
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setDocView(null)}>Yopish</button>
            </div>
          </div>
        </div>
      )}

      {editingEntry && (
        <div className="modal-overlay">
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSaveEdit}>
            <h3 style={{ marginTop: 0 }}>Kirimni tahrirlash</h3>
            {editingEntry.product_id ? (
              <>
                <div className="form-row"><label>Mahsulot</label><input disabled value={editingEntry.product_name} /></div>
                <div className="form-row">
                  <label>Soni</label>
                  <input required type="number" step="any" min="0" value={editForm.quantity} onFocus={(e) => e.target.select()} onChange={(e) => setEditForm({ ...editForm, quantity: e.target.value })} />
                </div>
                <div className="form-row">
                  <label>Tan narx (dona uchun)</label>
                  <MoneyInput required value={editForm.unit_cost} onFocus={(e) => e.target.select()} onChange={(v) => setEditForm({ ...editForm, unit_cost: v })} />
                  {String(editForm.unit_cost) !== String(editForm.orig_cost) && (
                    <div style={{ fontSize: 13, color: 'var(--text-dim)', marginTop: 4 }}>Avval: {money(editForm.orig_cost)} — yangi tan narx shu kirimning qolganiga ham, sotilganiga ham yoziladi: foyda to'g'ri chiqadi.</div>
                  )}
                </div>
                <div className="form-row">
                  <label>Sotish narxi</label>
                  <MoneyInput value={editForm.sale_price} onFocus={(e) => e.target.select()} onChange={(v) => setEditForm({ ...editForm, sale_price: v })} />
                  {!products.find((x) => String(x.id) === String(editingEntry.product_id))?.dual_mode && <MarkupHint cfg={markup} cost={editForm.unit_cost} value={editForm.sale_price} onUse={(v) => setEditForm({ ...editForm, sale_price: v })} />}
                  {Number(editForm.sale_price) > 0 && Number(editForm.unit_cost) > 0 && (() => {
                    const m = Math.round(((Number(editForm.sale_price) - Number(editForm.unit_cost)) / Number(editForm.unit_cost)) * 100);
                    return <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4, color: m < 0 ? 'var(--red)' : 'var(--green)' }}>{m < 0 ? `⚠️ tan narxdan past (${m}%)` : `ustama +${m}%`}{editForm.sale_price !== editForm.orig_sale_price ? ` • avval ${money(editForm.orig_sale_price)}` : ''}</div>;
                  })()}
                </div>
              </>
            ) : (
              <div className="form-row"><label>Bu — eski qarz yozuvi (mahsulotga bog'lanmagan), faqat izoh o'zgartirilishi mumkin.</label></div>
            )}
            <div className="form-row">
              <label>To'lov turi</label>
              <select value={editForm.payment_type} onChange={(e) => setEditForm({ ...editForm, payment_type: e.target.value })}>
                <option value="naqd">💵 Naqd</option>
                <option value="karta">💳 Karta</option>
                <option value="nasiya">📒 Nasiya</option>
              </select>
            </div>
            <div className="form-row">
              <label>Izoh</label>
              <input value={editForm.note} onChange={(e) => setEditForm({ ...editForm, note: e.target.value })} />
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setEditingEntry(null)}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }}>Saqlash</button>
            </div>
          </form>
        </div>
      )}

      {newSupplier && (
        <div className="modal-overlay">
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleCreateSupplier} style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>{newSupplier.exists ? "📞 Ta'minotchi telefoni" : "+ Yangi ta'minotchi"}</h3>
            {newSupplier.pending && (
              <div style={{ fontSize: 15, marginBottom: 10, fontWeight: 600 }}>
                {newSupplier.exists ? "Telefoni yozilmagan" : "Yangi ta'minotchi"} — kirim uchun telefon raqami kerak.
              </div>
            )}
            <div className="form-row">
              <label>Ismi *</label>
              <input required autoFocus={!newSupplier.pending} readOnly={!!newSupplier.exists} value={newSupplier.name} onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })} placeholder="Masalan: Farhod aka" />
            </div>
            <div className="form-row">
              <label>Telefon raqami *</label>
              <input required autoFocus={!!newSupplier.pending} inputMode="tel" value={newSupplier.phone} onChange={(e) => setNewSupplier({ ...newSupplier, phone: e.target.value })} placeholder="+998 90 123 45 67" />
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setNewSupplier(null)}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }} disabled={!newSupplier.name.trim() || newSupplier.phone.replace(/\D/g, '').length < 9}>{newSupplier.pending ? 'Saqlash va kirimni ochish' : "Qo'shish va ochish"}</button>
            </div>
          </form>
        </div>
      )}

      {returnOpen && detail && (
        <SupplierReturnModal
          supplier={detail.supplier_name}
          balance={suppliers.find((x) => x.supplier_name === detail.supplier_name)?.balance || 0}
          start={returnStart}
          onClose={() => setReturnOpen(false)}
          onSaved={(rec, now) => { setReturnOpen(false); window.dispatchEvent(new Event(GOODS_CHANGED)); if (rec?.exchange && now) { load(); openExchangeKirim(rec); return; } refreshDetail(); load(); api.listProducts().then(setProducts).catch(() => {}); }}
        />
      )}

      {cancelTarget && (
        <KirimCancelModal target={cancelTarget} onClose={() => setCancelTarget(null)} onDone={afterCancel}
          onReturn={async (items) => {
            setCancelTarget(null); setDocView(null);
            if (!detail) await openDetail({ supplier_name: items[0]?.supplier_name });
            setReturnStart(items.filter((i) => i.product_id).map((i) => ({ product_id: i.product_id, quantity: i.quantity, unit_cost: i.unit_cost })));
            setReturnOpen(true);
          }} />
      )}

      {labelsDocId && (
        <KirimLabelsModal
          documentId={labelsDocId}
          priceOverrides={labelPrices}
          onClose={() => { setLabelsDocId(null); setLabelPrices(null); }}
          onDone={() => { refreshDetail(); api.listProducts().then(setProducts).catch(() => {}); }}
        />
      )}

      <datalist id="supplier-names-list-2">
        {suppliers.map((s) => <option key={s.supplier_name} value={s.supplier_name} />)}
      </datalist>
      <datalist id="existing-product-names-list-supplier">
        {products.map((p) => <option key={p.id} value={p.name} />)}
      </datalist>
    </div>
  );
}

function SupplierPhoneRow({ name, initial, canEdit, onSaved }) {
  const [phone, setPhone] = React.useState(initial);
  const [editing, setEditing] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { setPhone(initial); }, [initial, name]);
  async function save() {
    setBusy(true);
    try {
      await api.setSupplierPhone(name, phone);
      setEditing(false);
      onSaved && onSaved();
    } catch (e) {
      alert(e.message || 'Xatolik');
    }
    setBusy(false);
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', margin: '0 0 12px' }}>
      <b>📞 Telefon:</b>
      {editing ? (
        <>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+998 90 123 45 67" inputMode="tel" style={{ maxWidth: 220 }} />
          <button type="button" className="btn" disabled={busy} onClick={save}>Saqlash</button>
          <button type="button" className="btn secondary" onClick={() => { setPhone(initial); setEditing(false); }}>Bekor</button>
        </>
      ) : (
        <>
          <span>{initial || "yozilmagan"}</span>
          {canEdit && <button type="button" className="btn secondary" onClick={() => setEditing(true)}>{initial ? "O'zgartirish" : "Qo'shish"}</button>}
        </>
      )}
    </div>
  );
}
