import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import SupplierInput from '../components/SupplierInput.jsx';
import { downloadReceiptPdf, buildKirimReceiptData, printReceipt } from '../lib/receipt.js';
import { ListExportButtons } from '../lib/listExport.jsx';
import MoneyInput from '../components/MoneyInput.jsx';
import WarrantyInput, { warrantyPayload, productWarranty } from '../components/WarrantyInput.jsx';
import CostInput from '../components/CostInput.jsx';
import { useLocations, defaultKirimLocationId, LocationPicker } from '../components/Locations.jsx';
import { usePartTypes, defaultPartTypeKey } from '../lib/partTypes.jsx';
import { useAuth } from '../AuthContext.jsx';
import KirimLabelsModal from '../components/KirimLabelsModal.jsx';
import { KitPartsEditor, emptyKitRow } from '../components/KitEditor.jsx';
import KirimCostHint, { confirmBigCostChanges } from '../components/KirimCostHint.jsx';
import { loadDraft, clearDraft, useDraftAutosave, DRAFT_BANNER_STYLE } from '../lib/drafts.js';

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

// (2026-12-14) AI (Tez kirim yoki Claude/ChatGPT'dan kelgan kutilayotgan
// kirim) qatorini kirim formasining odatdagi qatoriga aylantirish.
function lineFromAi(it) {
  const base = emptyKirimLine();
  const existing = it.status === 'bor' && it.product_id != null;
  const s = (v) => (v === null || v === undefined || v === '' ? '' : String(v));
  return {
    ...base,
    isNew: !existing,
    product_id: existing ? String(it.product_id) : '',
    new_product_name: existing ? '' : (it.said_name || it.product_name || ''),
    new_product_brand: it.brand || '',
    new_product_part_type: it.part_type || base.new_product_part_type,
    new_product_car_models: it.car_models || '',
    new_product_unit: it.unit || 'dona',
    new_product_sale_price: !existing ? s(it.sale_price) : '',
    quantity: Number(it.quantity) > 0 ? String(it.quantity) : '',
    unit_cost: Number(it.unit_cost) > 0 ? String(it.unit_cost) : '',
    warranty_days: s(it.warranty_days),
    // Mavjud mahsulotning yangi sotish narxi — saqlangach narx-etiketka oynasida qo'yiladi.
    ai_sale_price: existing ? s(it.sale_price) : '',
    ai_candidates: it.status === 'aniqlash' ? (it.candidates || []).map((c) => ({ id: c.id, name: c.name, brand: c.brand || '' })) : [],
    ai_note: it.status === 'aniqlash' ? (it.note || "Posway'da o'xshash mahsulot bor — tekshiring") : '',
  };
}

function lineIsEmpty(l) {
  return !l.product_id && !String(l.new_product_name || '').trim() && !l.quantity && !l.unit_cost;
}

export default function SupplierDebts() {
  // (35) Ruxsatlar.
  const { can } = useAuth();
  const canKirim = can('kirim');
  const canKirimEdit = can('kirim_bekor');
  const canPaySupplier = can('taminotchi_tolov');
  const canBackdate = can('orqa_sana');
  // Mahsulot turlari Sozlamalardan (GM / OEM XITOY / B/U ...).
  const partTypes = usePartTypes();
  const validPartType = (key) => (partTypes.some((t) => t.key === key) ? key : defaultPartTypeKey(partTypes));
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
  // (2026-09-20) AI orqali hisob-faktura/narxlar ro'yxati rasmidan
  // mahsulotlarni avtomatik o'qib, pastdagi qatorlarga joylash.
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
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
  // (2026-12-14) ⚡ Tez kirim — gapirib yoki yozib.
  const [tezText, setTezText] = useState('');
  const [tezBusy, setTezBusy] = useState(false);
  const [tezMsg, setTezMsg] = useState(null); // { ok, text, problems }
  const [micOn, setMicOn] = useState(false);
  const recRef = useRef(null);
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
    stopMic();
  }

  // ---------- (2026-12-14) Kutilayotgan kirimni formaga ochish ----------
  // /taminotchilar?kutilayotgan=ID — «📥 Kutilayotgan kirimlar» sahifasidan.
  useEffect(() => {
    const id = searchParams.get('kutilayotgan');
    if (!id) return;
    navigate('/taminotchilar', { replace: true });
    startPending(id);
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  async function startPending(id) {
    try {
      const rec = await api.getPendingKirim(id);
      if (rec.status !== 'pending') {
        alert(rec.status === 'done' ? `Kutilayotgan kirim #${rec.id} allaqachon kirim qilingan.` : `Kutilayotgan kirim #${rec.id} bekor qilingan.`);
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
    setDocNote(rec.note ? rec.note : `📥 ${rec.source || 'AI'} orqali (kutilayotgan kirim #${rec.id})`);
    setKirimLines(rec.items.length ? rec.items.map(lineFromAi) : [emptyKirimLine()]);
    applyAiPayment(rec.payment);
    setAiError('');
    setAiLoading(false);
    setTezText('');
    setTezMsg(null);
    setDocLocationId(defaultKirimLocationId(locations, saleLocationId));
    setDraftRestored(false);
    setPendingKirim({ id: rec.id, source: rec.source || 'AI', created_by: rec.created_by || '' });
    setKirimModal(true);
  }

  // Sahifa endigina ochilgan bo'lsa joylar ro'yxati keyinroq keladi — shunda tanlab qo'yamiz.
  useEffect(() => {
    if (kirimModal && docLocationId == null && locations.length > 0) setDocLocationId(defaultKirimLocationId(locations, saleLocationId));
  }, [kirimModal, locations]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // ---------- (2026-12-14) ⚡ Tez kirim ----------
  function stopMic() {
    try { recRef.current?.stop(); } catch { /* */ }
    recRef.current = null;
    setMicOn(false);
  }
  const SpeechRec = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  function toggleMic() {
    if (micOn) { stopMic(); return; }
    if (!SpeechRec) return;
    const rec = new SpeechRec();
    rec.lang = 'uz-UZ';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e) => {
      let add = '';
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) add += e.results[i][0].transcript;
      if (add.trim()) setTezText((t) => (t ? `${t.trim()} ${add.trim()}` : add.trim()));
    };
    rec.onerror = (e) => {
      setTezMsg({ ok: false, text: e.error === 'not-allowed' ? "Mikrofonga ruxsat berilmadi — brauzer sozlamasida ruxsat bering yoki klaviaturadagi 🎤 bilan gapiring." : "Ovozni tanib bo'lmadi — klaviaturadagi 🎤 bilan gapiring yoki yozing." });
      stopMic();
    };
    rec.onend = () => { recRef.current = null; setMicOn(false); };
    try {
      rec.start();
      recRef.current = rec;
      setMicOn(true);
      setTezMsg(null);
    } catch {
      setMicOn(false);
    }
  }

  async function runTezKirim() {
    stopMic();
    const text = tezText.trim();
    if (text.length < 5) { setTezMsg({ ok: false, text: 'Avval kirimni gapiring yoki yozing.' }); return; }
    setTezBusy(true);
    setTezMsg(null);
    try {
      const r = await api.parseKirimText(text, detail?.supplier_name);
      const items = r.items || [];
      if (items.length === 0) { setTezMsg({ ok: false, text: "AI matndan mahsulot topa olmadi — aniqroq ayting." }); return; }
      setKirimLines((lines) => {
        const base = lines.filter((l) => !lineIsEmpty(l));
        return [...base, ...items.map(lineFromAi)];
      });
      if (r.payment && r.payment.mode) applyAiPayment(r.payment);
      const unclear = items.filter((it) => it.status === 'aniqlash').length;
      setTezMsg({
        ok: true,
        text: `✅ ${items.length} ta mahsulot formaga qo'shildi${r.payment?.mode ? '' : " — to'lov turini pastda tanlang"}. Tekshirib «Saqlash» ni bosing.${unclear ? ` ${unclear} tasida o'xshash mahsulot bor — sariq yozuvga qarang.` : ''}`,
        problems: r.problems || [],
      });
      setTezText('');
    } catch (e) {
      setTezMsg({ ok: false, text: e.message || 'AI xatosi' });
    } finally {
      setTezBusy(false);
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
    await api.paySupplierDebt({ supplier_name: payModal.supplier_name, amount: +payAmount, payment_method: payMethod });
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
    setAiError('');
    setAiLoading(false);
    setDocPaymentMode('naqd');
    setDocMixedOpen(false);
    setDocMixedNaqd('');
    setDocMixedKarta('');
    setDocMixedNasiya('');
    setDocLocationId(defaultKirimLocationId(locations, saleLocationId));
    setDraftRestored(false);
    setPendingKirim(null);
    setTezText('');
    setTezMsg(null);
    setKirimModal(true);
  }

  // (2026-09-23) Hujjat jamisi — to'lov taqsimotini shu summaga nisbatan
  // tekshirish/avtomatik to'ldirish uchun.
  function kirimDocTotal() {
    return kirimLines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.unit_cost || 0), 0);
  }

  function updateKirimLine(key, patch) {
    setKirimLines((lines) => lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  // (3/c-fix3) Bitta qatorning "hozirgi o'lchov birligi"ni topish — yangi
  // mahsulot bo'lsa tanlangan birlik, mavjud mahsulot bo'lsa o'sha
  // mahsulotning birligi (Soni/Tan narx maydonlari shu birlikda ekanini
  // ko'rsatish uchun, masalan "Soni (litr)").
  function lineUnit(line) {
    if (line.isNew) return line.new_product_unit || 'dona';
    const p = products.find((pp) => pp.id == line.product_id);
    return p?.unit || 'dona';
  }

  // (2026-09-20) Rasmni serverga yuborishdan oldin kichraytirib olamiz —
  // shunda ham yuklash tezroq, ham AI xarajati (token) kamroq bo'ladi.
  function resizeImageFile(file, maxDim = 1600, quality = 0.82) {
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

  async function handleAiImagesSelected(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = ''; // xuddi shu faylni qayta tanlasa ham ishga tushishi uchun
    if (files.length === 0) return;
    if (files.length > 5) {
      setAiError("Bir vaqtda ko'pi bilan 5 ta rasm yuborish mumkin");
      return;
    }
    setAiError('');
    setAiLoading(true);
    try {
      const images = await Promise.all(files.map((f) => resizeImageFile(f)));
      const res = await api.extractInvoiceImages(images);
      const items = res.items || [];
      if (items.length === 0) {
        setAiError("AI rasmda mahsulot topa olmadi. Aniqroq/yorug'roq rasm bilan urinib ko'ring yoki qo'lda kiriting.");
        return;
      }
      setKirimLines((lines) => {
        // Agar hozircha ro'yxatda faqat bitta to'ldirilmagan qator bo'lsa,
        // shuni AI natijalariga almashtiramiz; aks holda oxiriga qo'shamiz.
        const isSingleEmpty = lines.length === 1 && !lines[0].new_product_name && !lines[0].product_id && !lines[0].quantity;
        const base = isSingleEmpty ? [] : lines;
        const newLines = items.map((it) => ({
          ...emptyKirimLine(),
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
      setAiError(err.message || "AI bilan bog'lanishda xatolik yuz berdi");
    } finally {
      setAiLoading(false);
    }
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
  async function handleAddKirim(e) {
    e.preventDefault();

    // (2026-12-10) Tan narx eskisidan 2 barobardan ko'p farq qilsa — so'raymiz
    // (masalan 10 000 o'rniga 100 000 yozib qo'yilgan bo'lsa).
    if (!confirmBigCostChanges(kirimLines, products)) return;
    // Razborka qismlari to'g'ri kiritilganmi.
    for (const line of kirimLines) {
      if (!line.isNew || !line.kit_enabled || line.new_product_dual_mode) continue;
      const rows = (line.kit_rows || []).filter((r) => String(r.name || '').trim());
      if (rows.length === 0) { alert(`"${line.new_product_name || 'mahsulot'}" — kamida bitta qism kiriting yoki «Qismlarga bo'lib ham sotiladi» belgisini olib tashlang`); return; }
      for (const r of rows) {
        if (!(Number(String(r.qty_per).replace(',', '.')) > 0)) { alert(`"${r.name}" — sonini kiriting`); return; }
      }
    }

    for (const line of kirimLines) {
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

    // (2026-12-14) AI aytgan, mavjud mahsulotlarning yangi sotish narxlari.
    const aiPrices = kirimLines.map((l) => (!l.isNew && l.product_id && Number(l.ai_sale_price) > 0 ? Math.round(Number(l.ai_sale_price)) : null));
    const pendingId = pendingKirim?.id ?? null;
    try {
      const saved = await api.addSupplierKirim(detail.supplier_name, {
        date: canBackdate ? docDate : undefined,
        note: docNote,
        location_id: docLocationId ?? undefined,
        payment,
        pending_kirim_id: pendingId ?? undefined,
        items: kirimLines.map((line) => ({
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
      closeKirimModal();
      setKirimLines([emptyKirimLine()]);
      setDocNote('');
      await refreshDetail();
      load();
      api.listProducts().then(setProducts).catch(() => {});
      // (2026-12-10) Razborka qismlari — yangi yaratilgan mahsulotga yoziladi.
      const kitErrors = [];
      for (let i = 0; i < kirimLines.length; i++) {
        const line = kirimLines[i];
        const pid = saved && Array.isArray(saved.product_ids) ? saved.product_ids[i] : null;
        if (!line.isNew || !line.kit_enabled || line.new_product_dual_mode || !pid) continue;
        const rows = (line.kit_rows || []).filter((r) => String(r.name || '').trim());
        try {
          await api.saveProductKit(pid, rows.map((r) => ({
            name: String(r.name).trim(),
            qty_per: Number(String(r.qty_per).replace(',', '.')),
            sale_price: Number(r.sale_price || 0),
          })));
        } catch (err) {
          kitErrors.push(`${line.new_product_name}: ${err.message || 'xato'}`);
        }
      }
      if (kitErrors.length > 0) alert(`Kirim saqlandi, lekin qismlarni yozib bo'lmadi:\n${kitErrors.join('\n')}\n\nMahsulotlar → Tahrirlash orqali qismlarni qo'shing.`);
      api.listProducts().then(setProducts).catch(() => {});
      // (2026-12-10) Saqlangan zahoti — narx va etiketka oynasi.
      if (pendingId != null) window.dispatchEvent(new Event('posway-pendingkirims-changed'));
      const overrides = {};
      aiPrices.forEach((price, i) => {
        const pid = saved && Array.isArray(saved.product_ids) ? saved.product_ids[i] : null;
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

  // Bitta satr o'chirilgandan keyin hujjat ko'rinishini yangilaydi — agar
  // shu o'chirilgan satr hujjatdagi OXIRGI mahsulot bo'lgan bo'lsa, hujjat
  // ham avtomatik o'chib ketadi (backend tomonidan), shunda modal
  // shunchaki yopiladi (xato ko'rsatilmaydi).
  async function refreshDocView(docId) {
    try {
      const full = await api.getKirimDocument(docId);
      setDocView(full);
    } catch (err) {
      setDocView(null);
    }
  }

  async function handleDeleteDocument(docId) {
    if (String(docId).startsWith('legacy-')) {
      // Eski, hujjatsiz yozuv — bitta satrni o'chirish bilan bir xil.
      const legacyEntryId = Number(String(docId).replace('legacy-', ''));
      await handleDeleteEntry(legacyEntryId);
      setDocView(null);
      return;
    }
    if (!confirm("Bu KIRIM HUJJATINI (undagi barcha mahsulotlar bilan) butunlay o'chirishni xohlaysizmi? Mahsulot qoldig'i va kassa balansi avtomatik to'g'irlanadi.")) return;
    try {
      await api.deleteKirimDocument(docId);
      setDocView(null);
      await refreshDetail();
      load();
      api.listProducts().then(setProducts).catch(() => {});
    } catch (err) {
      alert(err.message || "Hujjatni o'chirishda xatolik yuz berdi");
    }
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

  async function handleDeleteEntry(id) {
    if (!confirm("Bu kirim yozuvini o'chirishni xohlaysizmi? Mahsulot qoldig'i va kassa balansi avtomatik to'g'irlanadi.")) return;
    try {
      await api.deleteSupplierDebtEntry(id);
      await refreshDetail();
      load();
      api.listProducts().then(setProducts).catch(() => {});
    } catch (err) {
      alert(err.message || "O'chirishda xatolik yuz berdi");
    }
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
    <div>
      <div className="topbar">
        <h2 style={{ margin: 0 }}>Ta'minotchilar</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ListExportButtons
            getData={() => {
              const sum = (k) => suppliers.reduce((t, x) => t + Number(x[k] || 0), 0);
              return {
                title: "Ta'minotchilarga qarzim",
                columns: [{ label: "Ta'minotchi" }, { label: 'Jami olingan', align: 'right' }, { label: 'Qarz', align: 'right' }, { label: "To'langan", align: 'right' }, { label: 'Qoldiq qarz', align: 'right' }],
                rows: suppliers.map((x) => [x.supplier_name, money(x.total_purchased), money(x.total_debt), money(x.total_paid), money(x.balance)]),
                totals: ['Jami', money(sum('total_purchased')), money(sum('total_debt')), money(sum('total_paid')), money(sum('balance'))],
              };
            }}
          />
          {canKirim && <button className="btn secondary" onClick={() => setOldDebtModal(true)}>+ Eski qarz qo'shish</button>}
          {canKirim && <button className="btn" onClick={() => setNewSupplier({ name: '', phone: '' })}>+ Yangi ta'minotchi</button>}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16, color: 'var(--text-dim)', fontSize: 13 }}>
        Yuk kirim qilish: ta'minotchini tanlang (yoki "+ Yangi ta'minotchi") → <b>Ochish</b> → <b>+ Yangi kirim</b>. Kirim saqlangach narx va etiketka oynasi o'zi ochiladi. Ta'minotchi ichida — qaysi kuni nima, nechta, nech puldan kelgani.
      </div>

      <div className="card">
        <input value={supplierSearch} onChange={(e) => setSupplierSearch(e.target.value)} placeholder="🔍 Ta'minotchi ismi yoki telefoni..." style={{ marginBottom: 10, maxWidth: 420 }} />
        <table className="stack-table">
          <thead><tr><th>Ta'minotchi</th><th>Telefon</th><th>Jami olingan</th><th>Qarz</th><th>To'langan</th><th>Qoldiq qarz</th><th></th></tr></thead>
          <tbody>
            {suppliers.filter((s) => {
              const q = supplierSearch.trim().toLowerCase();
              if (!q) return true;
              return s.supplier_name.toLowerCase().includes(q) || String(s.phone || '').replace(/\D/g, '').includes(q.replace(/\D/g, '') || '§');
            }).map((s) => (
              <tr key={s.supplier_name} className="row-click" style={{ cursor: 'pointer' }} onClick={() => openDetail(s)} title="Bosing — ichkariga kirish">
                <td className="stack-title" style={{ fontWeight: 800, fontSize: 17, color: 'var(--accent)' }}>{s.supplier_name} <span style={{ fontSize: 20 }}>›</span></td>
                <td data-label="Telefon">{s.phone || <span style={{ color: 'var(--text-dim)' }}>—</span>}</td>
                <td data-label="Jami olingan">{money(s.total_purchased)}</td>
                <td data-label="Qarz">{money(s.total_debt)}</td>
                <td data-label="To'langan">{money(s.total_paid)}</td>
                <td data-label="Qoldiq qarz">
                  <span className={`badge ${s.balance > 0 ? 'red' : 'green'}`}>{money(s.balance)}</span>
                </td>
                <td className="actions-cell"><div className="actions-wrap">
                  <button className="btn" onClick={(e) => { e.stopPropagation(); openDetail(s); }}>Ochish ›</button>
                  {canPaySupplier && s.balance > 0 && <button className="btn secondary" onClick={(e) => { e.stopPropagation(); setPayModal(s); }}>To'lov qilish</button>}
                </div></td>
              </tr>
            ))}
            {suppliers.length === 0 && <tr><td colSpan={7} style={{ color: 'var(--text-dim)' }}>Ta'minotchi yo'q — "+ Yangi ta'minotchi" ni bosing</td></tr>}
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
            <div className="form-row">
              <label>Qanday to'landi?</label>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                <option value="naqd">💵 Naqd (kassadan ayiriladi)</option>
                <option value="karta">💳 Karta (kassadan ayiriladi)</option>
              </select>
            </div>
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
        return (
        <div className="modal-overlay" onClick={() => setDetail(null)}>
          <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
            {/* (2026-12-10) Ta'minotchi sahifasi: kim, telefoni, qaysi kuni nima kelgan — batafsil. */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: 24 }}>🏭 {detail.supplier_name}</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {canPaySupplier && Number(sum.balance) > 0 && <button className="btn secondary" onClick={() => { setDetail(null); setPayModal(sum); }}>To'lov qilish</button>}
                {canKirim && <button className="btn" style={{ minHeight: 52, fontSize: 17 }} onClick={openKirimModal}>📥 + Yangi kirim</button>}
              </div>
            </div>
            {/* (2026-12-08) Ta'minotchi telefoni — ikki marta yozilib qolmasligi uchun. */}
            <SupplierPhoneRow name={detail.supplier_name} initial={sum.phone || ''} canEdit={canKirim} onSaved={load} />

            <div className="stat-grid" style={{ marginBottom: 14 }}>
              <div className="stat-card"><div className="label">Kirimlar soni</div><div className="value">{docs.length} ta</div></div>
              <div className="stat-card"><div className="label">Jami olingan</div><div className="value">{money(detail.debts.reduce((s, d) => s + Number(d.amount || 0), 0))}</div></div>
              <div className="stat-card"><div className="label">To'langan (qarzdan)</div><div className="value">{money(sum.total_paid)}</div></div>
              <div className="stat-card"><div className="label">Qoldiq qarzim</div><div className="value" style={{ color: Number(sum.balance) > 0 ? 'var(--red)' : 'var(--green)' }}>{money(sum.balance)}</div></div>
            </div>

            <h4 style={{ marginBottom: 6 }}>📦 Kelgan yuklar (sana bo'yicha)</h4>
            {docs.length === 0 && <div style={{ color: 'var(--text-dim)', marginBottom: 12 }}>Hali kirim yo'q — "+ Yangi kirim" ni bosing.</div>}
            {docs.map((doc) => {
              const items = mergeDocItems(doc.items);
              return (
                <div key={doc.id} className="card" style={{ padding: '10px 12px', marginBottom: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                    <div style={{ fontWeight: 800, fontSize: 17 }}>
                      📅 {new Date(doc.date).toLocaleDateString('uz-UZ')}
                      <span style={{ fontWeight: 600, color: 'var(--text-dim)', fontSize: 14 }}> • {items.length} xil mahsulot • {money(doc.total)}</span>
                      {doc.labels_printed === false && <span className="badge orange" style={{ marginLeft: 8 }}>🏷 etiketka chiqmagan</span>}
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {!doc.is_legacy && <button className="btn secondary" style={{ padding: '6px 10px' }} onClick={() => setLabelsDocId(doc.id)}>🏷 Narx / etiketka</button>}
                      <button className="btn secondary" style={{ padding: '6px 10px' }} onClick={() => openDocView(doc)}>Ko'rish</button>
                    </div>
                  </div>
                  {doc.note && <div style={{ color: 'var(--text-dim)', fontSize: 13, marginBottom: 4 }}>Izoh: {doc.note}</div>}
                  <table>
                    <thead><tr><th>Mahsulot</th><th>Soni</th><th>Narxi (tan)</th><th>Summa</th></tr></thead>
                    <tbody>
                      {items.map((it) => (
                        <tr key={it.id}>
                          <td>{it.product_name || <span style={{ color: 'var(--text-dim)' }}>Eski qarz</span>}</td>
                          <td>{it.quantity != null ? Math.round(Number(it.quantity) * 1000) / 1000 : '-'}</td>
                          <td>{it.product_id ? money(it.unit_cost || 0) : '-'}</td>
                          <td>{money(it.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}

            <h4>💸 To'lovlar</h4>
            <table>
              <thead><tr><th>Sana</th><th>Summa</th><th>Turi</th><th>Holati</th><th></th></tr></thead>
              <tbody>
                {detail.payments.map((p) => (
                  <tr key={p.id} style={p.cancelled ? { opacity: 0.5, textDecoration: 'line-through' } : undefined}>
                    <td>{new Date(p.created_at).toLocaleDateString('uz-UZ')}</td>
                    <td>{money(p.amount)}</td>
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
                {detail.payments.length === 0 && <tr><td colSpan={5} style={{ color: 'var(--text-dim)' }}>To'lovlar yo'q</td></tr>}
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
      {kirimModal && detail && (
        // (3/c-fix1) Bu — bir nechta mahsulotli, uzun/skroll qilinadigan
        // forma ("yuk kirim qilish"); aynan shu yerda tashqariga bosilib
        // hammasi yo'qolib qolishi eng ko'p shikoyat qilingan holat edi.
        <div className="modal-overlay">
          <form className="modal modal--wide" onClick={(e) => e.stopPropagation()} onSubmit={handleAddKirim}>
            <h3 style={{ marginTop: 0 }}>{detail.supplier_name} — yangi kirim hujjati</h3>
            {draftRestored && <div style={DRAFT_BANNER_STYLE}>↩ Tugallanmagan kirim — yozganlaringiz saqlangan, davom eting.</div>}
            {pendingKirim && (
              <div style={{ background: '#eff6ff', border: '2px solid #2563eb', borderRadius: 12, padding: '10px 14px', marginBottom: 12, fontSize: 16, fontWeight: 700 }}>
                📥 Kutilayotgan kirim #{pendingKirim.id} — {pendingKirim.source}{pendingKirim.created_by ? ` (${pendingKirim.created_by})` : ''} orqali telefondan yuborilgan.
                <div style={{ fontWeight: 600, fontSize: 15, marginTop: 4 }}>Hammasini tekshiring, xato bo'lsa tuzating. <b>Saqlash</b> bosilgandagina kirim bo'ladi (to'lov odatdagidek: naqd/karta — kassadan, nasiya — ta'minotchiga qarz).</div>
              </div>
            )}
            {locations.length > 1 && <LocationPicker locations={locations} value={docLocationId} onChange={setDocLocationId} label="Yuk qayerga tushadi? *" />}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10, marginBottom: 8 }}>
              <div className="form-row">
                <label>Yetkazib berish sanasi</label>
                <input type="date" value={docDate} disabled={!canBackdate} onChange={(e) => setDocDate(e.target.value)} />
              </div>
              <div className="form-row">
                <label>Hujjat izohi (ixtiyoriy)</label>
                <input value={docNote} onChange={(e) => setDocNote(e.target.value)} placeholder="masalan: bozordan olingan yuk" />
              </div>
            </div>

            {/* (2026-09-20) AI yordamida tez kiritish — hisob-faktura yoki
                narxlar ro'yxati rasmi(lari) yuklansa, AI mahsulotlarni o'qib
                pastga avtomatik qator qilib qo'shadi. Bu FAQAT qo'shimcha
                imkoniyat — hech narsa qo'lda kiritishni almashtirmaydi, va
                AI natijalari saqlashdan oldin albatta tekshirilishi/
                to'ldirilishi kerak (masalan sotish narxi AI'ga ko'rinmaydi). */}
            {/* (2026-12-14) ⚡ Tez kirim — gapirib yoki yozib. AI matnni ajratib
                pastdagi qatorlarni to'ldiradi; saqlashdan oldin hammasi ko'rinib turadi. */}
            <div className="card tez-kirim" style={{ background: '#eff6ff', padding: 12, marginBottom: 14, border: '2px solid #bfdbfe' }}>
              <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 6 }}>⚡ Tez kirim — gapiring yoki yozing</div>
              <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 8 }}>
                Masalan: <i>«10 ta damas chexol qora 6 talik, tan narxi 100 ming, sotilishi 150 ming, kafolat 1 kun, do'konda bor edi. Keyingisi… To'lov nasiya»</i>.
                Telefonda klaviaturadagi 🎤 bilan gapirsangiz ham bo'ladi. AI pastdagi qatorlarni to'ldiradi — tekshirib <b>Saqlash</b> ni bosasiz.
              </div>
              <textarea value={tezText} onChange={(e) => setTezText(e.target.value)} placeholder="Kirimni shu yerga gapiring yoki yozing..." disabled={tezBusy} />
              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                {SpeechRec && (
                  <button type="button" className={`btn secondary ${micOn ? 'mic-on' : ''}`} onClick={toggleMic} disabled={tezBusy} style={{ fontSize: 16 }}>
                    {micOn ? '⏹ To\'xtatish' : '🎤 Gapirish'}
                  </button>
                )}
                <button type="button" className="btn" onClick={runTezKirim} disabled={tezBusy || !tezText.trim()} style={{ fontSize: 16, flex: '1 1 200px' }}>
                  {tezBusy ? '⏳ AI ajratmoqda...' : '⚡ Formaga joylash'}
                </button>
              </div>
              {micOn && <div style={{ marginTop: 6, fontWeight: 700, color: '#dc2626' }}>🔴 Eshityapman — gapiring, tugatgach «To'xtatish».</div>}
              {tezMsg && (
                <div style={{ marginTop: 8, fontWeight: 700, color: tezMsg.ok ? 'var(--green, #16a34a)' : 'var(--red)' }}>
                  {tezMsg.text}
                  {tezMsg.problems && tezMsg.problems.length > 0 && (
                    <ul style={{ margin: '6px 0 0', paddingLeft: 20, color: '#92400e' }}>
                      {tezMsg.problems.map((x, i) => <li key={i}>{x}</li>)}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <div className="card" style={{ background: 'var(--panel-light)', padding: 12, marginBottom: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>🤖 AI yordamida tez kiritish (ixtiyoriy)</div>
              <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 8 }}>
                Hisob-faktura yoki narxlar ro'yxatining rasmini (bir nechtasini ham) yuklang — AI mahsulotlarni o'qib, pastga avtomatik qator qilib qo'shadi. Qo'shilgandan keyin albatta tekshirib, sotish narxini kiritib saqlang.
              </div>
              <input type="file" accept="image/*" multiple onChange={handleAiImagesSelected} disabled={aiLoading} />
              {aiLoading && <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 6 }}>⏳ AI rasmni o'qimoqda, biroz kuting...</div>}
              {aiError && <div style={{ fontSize: 12, color: 'var(--red)', marginTop: 6 }}>{aiError}</div>}
            </div>

            {kirimLines.map((line, idx) => (
              // (2026-09-23) Har bir mahsulot alohida, aniq ko'rinishli karta
              // sifatida — chapda katta, qalin raqam bilan ("1", "2", "3"...),
              // shunda uzun ro'yxatda qaysi mahsulot nechinchi ekani darrov
              // ko'rinib turadi.
              <div key={line.key} className="kirim-line" style={{ border: '2px solid var(--border, #333)', borderLeft: '5px solid var(--accent, #4a7dff)', borderRadius: 10, padding: 16, marginBottom: 16, background: 'var(--panel)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      width: 30, height: 30, borderRadius: '50%', background: 'var(--accent, #4a7dff)',
                      color: '#fff', fontWeight: 700, fontSize: 15, flexShrink: 0,
                    }}>{idx + 1}</span>
                    <b style={{ fontSize: 16 }}>{idx + 1}-mahsulot</b>
                  </div>
                  {kirimLines.length > 1 && (
                    <button type="button" className="btn danger" style={{ fontSize: 11, padding: '2px 8px' }} onClick={() => removeKirimLine(line.key)}>O'chirish</button>
                  )}
                </div>

                <div className="form-row">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                    <input type="checkbox" checked={line.isNew} onChange={(e) => updateKirimLine(line.key, { isNew: e.target.checked })} style={{ width: 22, height: 22, margin: 0, flex: '0 0 auto' }} />
                    Yangi mahsulot (ro'yxatda yo'q)
                  </label>
                </div>

                {/* (2026-12-14) AI: o'xshash mahsulot bor — qaysi biri? */}
                {line.isNew && line.ai_candidates && line.ai_candidates.length > 0 && (
                  <div className="ai-hint">
                    🤖 {line.ai_note || "Posway'da o'xshash mahsulot bor"} — bosib tanlang:
                    <div>
                      {line.ai_candidates.map((c) => (
                        <button key={c.id} type="button" className="btn secondary" onClick={() => updateKirimLine(line.key, { isNew: false, product_id: String(c.id), ai_candidates: [], ai_note: '', ai_sale_price: line.new_product_sale_price || '' })}>
                          {c.name}{c.brand ? ` (${c.brand})` : ''}
                        </button>
                      ))}
                      <button type="button" className="btn" onClick={() => updateKirimLine(line.key, { ai_candidates: [], ai_note: '' })}>🆕 Yo'q, yangi mahsulot</button>
                    </div>
                  </div>
                )}

                {line.isNew ? (
                  <>
                    <div className="form-row">
                      <label>Mahsulot nomi *</label>
                      {/* (14b) Mavjud mahsulotlar nomidan tavsiya — tasodifan
                          takroriy nom bilan yangi yozuv ochib yubormaslik uchun. */}
                      <input required list="existing-product-names-list-supplier" value={line.new_product_name} onChange={(e) => updateKirimLine(line.key, { new_product_name: e.target.value })} />
                      {/* (3/c-fix2) Endi shunchaki ogohlantirish emas —
                          bosilsa shu qatorni darhol "mavjud mahsulot"ga
                          almashtirib, o'sha mahsulotni tanlab qo'yadigan
                          tugma ham bor. */}
                      {line.new_product_name && products.some((p) => p.name.toLowerCase() === line.new_product_name.trim().toLowerCase()) && (
                        <div style={{ fontSize: 12, color: 'var(--orange, #b8860b)', marginTop: 4 }}>
                          ⚠️ Bu nomdagi mahsulot ro'yxatda allaqachon bor.
                          <button
                            type="button"
                            className="btn secondary"
                            style={{ marginLeft: 8, fontSize: 11, padding: '2px 8px' }}
                            onClick={() => {
                              const match = products.find((p) => p.name.toLowerCase() === line.new_product_name.trim().toLowerCase());
                              if (match) updateKirimLine(line.key, { isNew: false, product_id: String(match.id) });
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
                        <input value={line.new_product_brand} onChange={(e) => updateKirimLine(line.key, { new_product_brand: e.target.value })} />
                      </div>
                      <div className="form-row">
                        <label>Turi</label>
                        <select value={validPartType(line.new_product_part_type)} onChange={(e) => updateKirimLine(line.key, { new_product_part_type: e.target.value })}>
                          {partTypes.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                        </select>
                      </div>
                    </div>
                    <div className="form-row">
                      <label>Mos mashina modellari</label>
                      <input value={line.new_product_car_models} onChange={(e) => updateKirimLine(line.key, { new_product_car_models: e.target.value })} placeholder="masalan: Nexia, Cobalt, Malibu" />
                    </div>
                    {/* (3/c-fix3) Mahsulotlar sahifasidagi bilan bir xil —
                        o'lchov birligi va ikki xil rejim (dual_mode). */}
                    <div className="form-row">
                      <label>O'lchov birligi</label>
                      <select value={line.new_product_unit} onChange={(e) => updateKirimLine(line.key, { new_product_unit: e.target.value })}>
                        {UNIT_OPTIONS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                      </select>
                    </div>
                    <div className="form-row" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="checkbox"
                        id={`dual_mode_${line.key}`}
                        style={{ width: 'auto' }}
                        checked={!!line.new_product_dual_mode}
                        onChange={(e) => updateKirimLine(line.key, { new_product_dual_mode: e.target.checked })}
                      />
                      <label htmlFor={`dual_mode_${line.key}`} style={{ marginBottom: 0 }}>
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
                          <input value={line.new_product_whole_label} onChange={(e) => updateKirimLine(line.key, { new_product_whole_label: e.target.value })} placeholder="masalan: shisha" />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                          <div className="form-row">
                            <label>1 {line.new_product_whole_label || 'butun'}ga necha {line.new_product_unit} *</label>
                            {/* (2026-09-21) type="text" + inputMode — ba'zi
                                kompyuterlarda type="number" nuqtani (".")
                                rad etib, faqat vergulni (",") qabul qilar
                                edi. Endi ikkalasi ham ishlaydi. */}
                            <input required type="text" inputMode="decimal" value={line.new_product_whole_size} onFocus={(e) => e.target.select()} onChange={(e) => updateKirimLine(line.key, { new_product_whole_size: e.target.value.replace(',', '.') })} />
                          </div>
                          <div className="form-row">
                            <label>1 {line.new_product_whole_label || 'butun'} narxi *</label>
                            <MoneyInput required value={line.new_product_whole_price} onFocus={(e) => e.target.select()} onChange={(v) => updateKirimLine(line.key, { new_product_whole_price: v })} />
                          </div>
                        </div>
                      </div>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div className="form-row">
                        <label>{line.new_product_dual_mode ? `1 ${line.new_product_unit} narxi (o'lchovga bo'lib sotilganda) *` : 'Sotish narxi *'}</label>
                        <MoneyInput required value={line.new_product_sale_price} onFocus={(e) => e.target.select()} onChange={(v) => updateKirimLine(line.key, { new_product_sale_price: v })} />
                      </div>
                      <div className="form-row">
                        <label>Minimal qoldiq</label>
                        <input type="number" value={line.new_product_min_quantity} onFocus={(e) => e.target.select()} onChange={(e) => updateKirimLine(line.key, { new_product_min_quantity: e.target.value })} />
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="form-row">
                    <label>Mahsulot *</label>
                    <select required value={line.product_id} onChange={(e) => updateKirimLine(line.key, { product_id: e.target.value })}>
                      <option value="">— tanlang —</option>
                      {products.map((p) => <option key={p.id} value={p.id}>{p.name} {p.brand ? `(${p.brand})` : ''}</option>)}
                    </select>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div className="form-row">
                    <label>Soni ({lineUnit(line)}) *</label>
                    <input required type="text" inputMode="decimal" value={line.quantity} onFocus={(e) => e.target.select()} onChange={(e) => updateKirimLine(line.key, { quantity: e.target.value.replace(',', '.') })} />
                  </div>
                  <CostInput
                    required
                    label={`1 ${lineUnit(line)} tan narxi *`}
                    currency={line.cost_currency}
                    value={line.unit_cost}
                    usd={line.cost_usd}
                    rate={usdRate}
                    onChange={({ currency, value, usd }) => updateKirimLine(line.key, { cost_currency: currency, cost_usd: usd, unit_cost: value })}
                  />
                </div>
                {line.quantity > 0 && line.unit_cost > 0 && (
                  <div style={{ fontWeight: 800, fontSize: 16 }}>Shu mahsulot jami: {Number(line.quantity)} × {money(line.unit_cost)} = {money(Number(line.quantity) * Number(line.unit_cost))}</div>
                )}
                {/* (2026-12-10) Mavjud mahsulot: hozirgi tan narx, sotish narxi, qoldiq. */}
                {!line.isNew && line.product_id && (
                  <KirimCostHint
                    product={products.find((x) => String(x.id) === String(line.product_id))}
                    unitCost={line.unit_cost}
                    onUseOld={(patch) => updateKirimLine(line.key, patch)}
                  />
                )}
                {!line.isNew && line.product_id && line.ai_sale_price !== undefined && line.ai_sale_price !== '' && (
                  <div className="form-row" style={{ marginTop: 8 }}>
                    <label>🏷 Yangi sotish narxi (aytilgan) — saqlagach narx-etiketka oynasida qo'yiladi</label>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <MoneyInput value={line.ai_sale_price} onFocus={(e) => e.target.select()} onChange={(v) => updateKirimLine(line.key, { ai_sale_price: v })} />
                      <button type="button" className="btn secondary" onClick={() => updateKirimLine(line.key, { ai_sale_price: '' })} title="Eski sotish narxi qolsin">✕ Eskisi qolsin</button>
                    </div>
                  </div>
                )}
                {line.isNew && !line.new_product_dual_mode && (
                  <KitPartsEditor
                    enabled={!!line.kit_enabled}
                    onToggle={(v) => updateKirimLine(line.key, { kit_enabled: v })}
                    rows={line.kit_rows || [emptyKitRow()]}
                    onChange={(rows) => updateKirimLine(line.key, { kit_rows: rows })}
                    kitCost={Number(line.unit_cost) || 0}
                    kitSalePrice={line.new_product_sale_price}
                    showCost
                  />
                )}
                <WarrantyInput
                  value={line.warranty_days}
                  fallback={line.isNew ? 1 : productWarranty(products.find((p) => String(p.id) === String(line.product_id)))}
                  onChange={(v) => updateKirimLine(line.key, { warranty_days: v })}
                />
              </div>
            ))}

            <button type="button" className="btn secondary" style={{ width: '100%', marginBottom: 10 }} onClick={addKirimLine}>+ Yana mahsulot qo'shish</button>

            <div style={{ fontWeight: 700, marginBottom: 14, fontSize: 15 }}>
              Hujjat jami: {money(kirimDocTotal())}
            </div>

            {/* (2026-09-23) To'lov turi endi bitta joyda, ro'yxat oxirida —
                Sotuv (kassa) sahifasidagi kabi naqd/karta/nasiya yoki
                ularning aralashmasi butun hujjat uchun bir marta tanlanadi. */}
            <div className="form-row">
              <label>To'lov turi *</label>
              <div style={{ display: 'flex', gap: 8 }}>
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
              </div>
              <button
                type="button"
                className={`btn secondary`}
                style={{ width: '100%', marginTop: 8, ...(docMixedOpen ? { background: 'var(--accent)', color: '#fff' } : {}) }}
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
              >🔀 Aralash to'lov (naqd + karta + nasiya)</button>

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
            <table>
              <thead><tr><th>Mahsulot</th><th>Soni</th><th>Narx</th><th>Summa</th><th>Turi</th><th></th></tr></thead>
              <tbody>
                {docView.items.map((d) => (
                  <tr key={d.id}>
                    <td>{d.product_name || <span style={{ color: 'var(--text-dim)' }}>Eski qarz</span>}</td>
                    <td>{d.quantity ?? '-'}</td>
                    <td>{money(d.unit_cost || 0)}</td>
                    <td>{money(d.amount)}</td>
                    <td>{paymentBadge(d.payment_type)}</td>
                    <td style={{ display: 'flex', gap: 4 }}>
                      {canKirimEdit && <button className="btn secondary" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => { setDocView(null); openEditEntry(d); }}>Tahrirlash</button>}
                      {canKirimEdit && <button className="btn danger" style={{ fontSize: 12, padding: '4px 8px' }} onClick={async () => { await handleDeleteEntry(d.id); refreshDocView(docView.id); }}>O'chirish</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ fontWeight: 700, textAlign: 'right', marginTop: 8 }}>Jami: {money(docView.total)}</div>
            <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
              {canKirimEdit && <button type="button" className="btn danger" style={{ flex: 1 }} onClick={() => handleDeleteDocument(docView.id)}>Hujjatni butunlay o'chirish</button>}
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
                  <input required type="number" value={editForm.quantity} onFocus={(e) => e.target.select()} onChange={(e) => setEditForm({ ...editForm, quantity: e.target.value })} />
                </div>
                <div className="form-row">
                  <label>Tan narx (dona uchun)</label>
                  <MoneyInput required value={editForm.unit_cost} onFocus={(e) => e.target.select()} onChange={(v) => setEditForm({ ...editForm, unit_cost: v })} />
                  {String(editForm.unit_cost) !== String(editForm.orig_cost) && (
                    <div style={{ fontSize: 13, color: 'var(--text-dim)', marginTop: 4 }}>Avval: {money(editForm.orig_cost)} — yangi tan narx hozirgi qoldiqqa yoziladi, oldin sotilganlar o'zgarmaydi.</div>
                  )}
                </div>
                <div className="form-row">
                  <label>Sotish narxi</label>
                  <MoneyInput value={editForm.sale_price} onFocus={(e) => e.target.select()} onChange={(v) => setEditForm({ ...editForm, sale_price: v })} />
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
                📥 Kutilayotgan kirim #{newSupplier.pending.id}: {newSupplier.exists ? "bu ta'minotchining telefoni yozilmagan" : "bu ta'minotchi Posway'da hali yo'q"} — kirim qilish uchun telefon raqami kerak.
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
