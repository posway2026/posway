import { cardParts, payTypeName, walletIcon } from '../lib/wallets.js';
import ScanButton from '../components/ScanCam.jsx';
import { paymentLines, saleItemName } from '../lib/salePayment.js';
import { textScore } from '../lib/searchText.js';
import { useScanSearch } from '../lib/scanSearch.js';
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { printReceipt, downloadReceiptPdf, buildSaleReceiptData, parseSaleBarcode } from '../lib/receipt.js';
import { parseOfflineBarcode } from '../lib/offlineSales.js';
import MoneyInput from '../components/MoneyInput.jsx';
import SaleMoveModal from '../components/SaleMoveModal.jsx';
import SalePayModal from '../components/SalePayModal.jsx';
import SettleDeliveryModal from '../components/SettleDeliveryModal.jsx';
import SaleDeliveryInfo, { ReturnedRows } from '../components/SaleDeliveryInfo.jsx';
import { ListExportButtons } from '../lib/listExport.jsx';
import { useAuth } from '../AuthContext.jsx';
import { useXlHead } from '../lib/xlHead.js';
import { som } from '../lib/som.js';

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

// Bugungi sana — qurilmaning O'Z (Toshkent) vaqti bo'yicha. Avval UTC
// bo'yicha olinardi, shu sabab tunda 00:00–05:00 oralig'ida "bugun" hali
// kechagi kun bo'lib ko'rinardi.
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// (2026-12-08) Tez davr tugmalari: bugun / kecha / shu oy / shu yil.
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function periodRange(kind) {
  const now = new Date();
  if (kind === 'yesterday') { const y = new Date(now); y.setDate(y.getDate() - 1); return [ymd(y), ymd(y)]; }
  if (kind === 'monthly') return [ymd(new Date(now.getFullYear(), now.getMonth(), 1)), ymd(now)];
  if (kind === 'yearly') return [ymd(new Date(now.getFullYear(), 0, 1)), ymd(now)];
  return [ymd(now), ymd(now)];
}
// (2026-12-09) Chekdagi hamma mol qaytganmi — eski cheklarda (qarz yopish
// orqali qaytgan) fully_returned belgisi bo'lmasligi mumkin, shuning uchun
// qaytarish tarixidan ham tekshiramiz.
function isFullyReturned(s) {
  if (!s) return false;
  if (s.fully_returned) return true;
  if (s.is_manual_debt) return false;
  const hist = Array.isArray(s.return_history) ? s.return_history : [];
  return Number(s.total_amount || 0) === 0 && hist.some((h) => Array.isArray(h.items) && h.items.length > 0);
}

function fmtDay(v) {
  const [y, m, d] = String(v).split('-');
  return `${d}.${m}.${y}`;
}

// (2026-12-24) Chekdan sonini tanlab qaytarish (server: lib/saleReturn.js bilan bir xil hisob).
const lineQty = (it) => Number(it.display_quantity ?? it.quantity) || 0;
const returnQty = (modal, it) => { const v = modal.qty?.[it.id]; return v === undefined ? lineQty(it) : Number(v) || 0; };
function returnLineValue(modal, it) {
  const all = Number(it.quantity) || 0;
  const left = Math.max(0, all - returnQty(modal, it) * (lineQty(it) > 0 ? all / lineQty(it) : 1));
  const p = Number(it.unit_price) || 0;
  return Math.round(p * all) - Math.round(p * left);
}

export default function Reports() {
  const xlHeadRef = useXlHead(); // (2026-12-18) Excel ko'rinishi: qotib turadigan tepa qism
  // (35) Foyda va umumiy hisobot — faqat "hisobot" ruxsati borlarga;
  // qaytarish tugmasi — "qaytarish" ruxsati borlarga.
  const { can, user } = useAuth();
  const canProfit = can('hisobot');
  const canMove = can('sotuv');
  const canReturn = can('qaytarish');
  const [from, setFrom] = useState(todayStr());
  const [to, setTo] = useState(todayStr());
  const [sales, setSales] = useState([]);
  const [daily, setDaily] = useState([]);
  const [profitData, setProfitData] = useState(null);
  // "Jami xarajat" bosilganda — qaysi yozuvlardan iboratligi.
  const [showExpenses, setShowExpenses] = useState(false);
  const [showLosses, setShowLosses] = useState(false);
  // Hozir ekranda ko'rsatilayotgan davr (Filtrlash bosilganda yangilanadi).
  const [shownRange, setShownRange] = useState([todayStr(), todayStr()]);

  // (29/33/39) Qaytarish oynasi — sotuvni "qaytarish" bosilganda ochiladi.
  // Endi har bir mahsulotni ALOHIDA qaytarish/qaytarmaslikni (selected) va
  // holatini (sotiladigan/yaroqsiz) tanlash mumkin; agar qaytarilayotgan
  // qism uchun mijoz allaqachon pul to'lagan bo'lsa (qarzdan ortig'i),
  // buni qanday (naqd/karta) qaytarib berilganini kiritish so'raladi.
  const [returnModal, setReturnModal] = useState(null);
  const [returnBusy, setReturnBusy] = useState(false);
  const [refundInput, setRefundInput] = useState({ naqd: '', karta: '' });

  // (29) Chek tafsiloti — faqat ko'rish uchun (hech narsani o'zgartirmaydi).
  const [viewModal, setViewModal] = useState(null);
  // (2026-12-24) Chekni mijozga o'tkazish; ro'yxatni mijozsizlarga va qidiruvga toraytirish.
  const [moveSale, setMoveSale] = useState(null);
  const [paySale, setPaySale] = useState(null); // to'lov turini o'zgartirish
  const [onlyNoCustomer, setOnlyNoCustomer] = useState(false);
  const [listQuery, setListQuery] = useState('');
  // (Dastavka) To'lovni belgilash oynasi.
  const [settleSale, setSettleSale] = useState(null);
  // Umumiy (to'liq) hisobot PDF — Posway ishlatila boshlangan kundan bugungacha.
  const [fullReportBusy, setFullReportBusy] = useState(false);
  async function downloadFullReport() {
    setFullReportBusy(true);
    try {
      await api.downloadFullReport();
    } catch (err) {
      alert(err.message);
    } finally {
      setFullReportBusy(false);
    }
  }

  // (2026-12-09) BITTA davr butun sahifaga: foyda hisoboti, savdo kartalari
  // va cheklar ro'yxati hammasi shu Dan/Gacha bo'yicha.
  function loadRange(f, t) {
    setShownRange([f, t]);
    api.listSales(f, t).then(setSales);
    if (canProfit) api.profitReport(f, t).then(setProfitData).catch(() => setProfitData(null));
  }
  function load() {
    loadRange(from, to);
  }

  // Davrni tanlab, butun sahifani darhol yuklaydi.
  const [activePeriod, setActivePeriod] = useState('daily');
  function showPeriod(kind) {
    const [f, t] = periodRange(kind);
    setFrom(f);
    setTo(t);
    setActivePeriod(kind);
    loadRange(f, t);
  }

  function refreshReports() {
    load();
    if (canProfit) api.dailyReport().then(setDaily).catch(() => {});
  }

  useEffect(() => {
    refreshReports();
  }, []);

  // (Chek skaneri) Sotuv sahifasida chek shtrix-kodi skanerlansa yoki
  // "Ko'rish" bosilsa, shu sahifa ?chek=ID bilan ochiladi — chek darhol
  // ko'rinadi (u yerdan qaytarish ham mumkin).
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const id = Number(searchParams.get('chek'));
    if (id > 0) {
      openViewModal({ id });
      searchParams.delete('chek');
      setSearchParams(searchParams, { replace: true });
    }
    const off = searchParams.get('offchek');
    if (off) {
      openOfflineChek(off);
      searchParams.delete('offchek');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams]);

  // (2026-12-15) Internetsiz chiqqan chek: shtrix-kodi (98...) yoki "OFF-3".
  async function openOfflineChek(code) {
    try {
      const r = await api.findOfflineSale(code);
      openViewModal({ id: r.id });
    } catch (e) {
      alert(e.message || 'Chek topilmadi');
    }
  }

  const [chekCode, setChekCode] = useState('');
  const scanRef = useScanSearch((code) => findChek(code));
  function handleChekCodeKeyDown(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    findChek(chekCode);
  }
  function findChek(text) {
    const raw = text.trim().replace(/^#/, '');
    if (parseOfflineBarcode(raw) || /^off-?\d+$/i.test(raw)) {
      setChekCode('');
      openOfflineChek(parseOfflineBarcode(raw) || `OFF-${raw.replace(/\D/g, '')}`);
      return;
    }
    const id = parseSaleBarcode(raw) || (/^\d{1,9}$/.test(raw) ? Number(raw) : null);
    setChekCode('');
    if (!id) {
      alert("Chek topilmadi — shtrix-kodni qayta skanerlang yoki chek raqamini kiriting");
      return;
    }
    openViewModal({ id });
  }

  async function openReturnModal(sale) {
    try {
      const detail = await api.getSale(sale.id);
      const conditions = {};
      const selected = {};
      (detail.items || []).forEach((it) => {
        conditions[it.id] = 'sellable';
        selected[it.id] = true; // (29) standart bo'yicha hammasi qaytariladi — avvalgi xatti-harakat
      });
      setReturnModal({ sale: detail.sale, items: detail.items || [], conditions, selected, qty: {} });
      setRefundInput({ naqd: '', karta: '' });
    } catch (e) {
      alert(e.message || "Sotuv ma'lumotini olishda xatolik yuz berdi");
    }
  }

  function setReturnQty(it, v) {
    setReturnModal((prev) => prev && { ...prev, qty: { ...prev.qty, [it.id]: v } });
    setRefundInput({ naqd: '', karta: '' });
  }

  function setItemCondition(itemId, condition) {
    setReturnModal((prev) => prev && { ...prev, conditions: { ...prev.conditions, [itemId]: condition } });
  }

  function toggleItemSelected(itemId) {
    setReturnModal((prev) => prev && { ...prev, selected: { ...prev.selected, [itemId]: !prev.selected[itemId] } });
  }

  // (39) Server bilan bir xil formula — mijozga qaytarib berish kerak
  // bo'lgan summani OLDINDAN (so'rov yuborishdan avval) ko'rsatish uchun.
  // Yakuniy hisob-kitob va tekshiruv baribir serverda amalga oshadi.
  function computeReturnPreview(modal) {
    if (!modal) return { returnedValue: 0, amountFromDebt: 0, remainderNeedingRefund: 0, anySelected: false };
    const returnedItems = modal.items.filter((it) => modal.selected[it.id] && returnQty(modal, it) > 0);
    const returnedSubtotal = returnedItems.reduce((s, it) => s + returnLineValue(modal, it), 0);
    const subtotal = Number(modal.sale.subtotal_amount || 0);
    const discount = Number(modal.sale.discount_amount || 0);
    const discountShare = subtotal > 0 ? (returnedSubtotal / subtotal) * discount : 0;
    const returnedValue = Math.max(0, returnedSubtotal - discountShare);
    // (Dastavka) To'lovi hali kutilayotgan summa avval yechiladi — bu pul
    // olinmagan, mijozga qaytariladigan narsa yo'q (server bilan bir xil).
    const pendingAmount = Number(modal.sale.pending_amount || 0);
    const amountFromPending = Math.min(returnedValue, pendingAmount);
    const debtRemaining = Number(modal.sale.debt_remaining ?? modal.sale.debt_amount ?? 0);
    const amountFromDebt = Math.min(returnedValue - amountFromPending, debtRemaining);
    const remainderNeedingRefund = Math.round(Math.max(0, returnedValue - amountFromPending - amountFromDebt));
    return { returnedValue, amountFromPending, amountFromDebt, remainderNeedingRefund, anySelected: returnedItems.length > 0 };
  }

  async function confirmReturn() {
    if (!returnModal) return;
    const preview = computeReturnPreview(returnModal);
    if (!preview.anySelected) {
      alert('Qaytarish uchun kamida bitta mahsulot tanlang');
      return;
    }
    const refundNaqd = Number(refundInput.naqd) || 0;
    const refundKarta = Number(refundInput.karta) || 0;
    if (preview.remainderNeedingRefund > 0 && Math.abs(refundNaqd + refundKarta - preview.remainderNeedingRefund) > 1) {
      alert(`Mijozga qaytarilishi kerak bo'lgan summa (${money(preview.remainderNeedingRefund)}) bilan kiritilgan naqd+karta yig'indisi mos kelmayapti.`);
      return;
    }
    const wrong = returnModal.items.find((it) => returnModal.selected[it.id] && !(returnQty(returnModal, it) > 0 && returnQty(returnModal, it) <= lineQty(it) + 1e-6));
    if (wrong) { alert(`"${wrong.product_name}": qaytarish soni 1 dan ${lineQty(wrong)} gacha bo'lsin`); return; }
    setReturnBusy(true);
    try {
      const returnItemIds = returnModal.items.filter((it) => returnModal.selected[it.id]).map((it) => it.id);
      const result = await api.deleteSale(returnModal.sale.id, {
        returnItemIds,
        itemConditions: returnModal.conditions,
        returnQuantities: Object.fromEntries(returnItemIds.map((id) => [id, returnQty(returnModal, returnModal.items.find((x) => x.id === id))])),
        refund: { naqd: refundNaqd, karta: refundKarta },
      });
      // (2026-12-19) Qaytarilgandan keyin alohida "QAYTARISH" cheki emas —
      // yangilangan TO'LIQ chek chiqadi: qaytgan qator ustidan chizilgan,
      // pastida dastlabki − qaytgan = qolgan summa va pul qanday qaytgani.
      const returnedSaleId = returnModal.sale.id;
      api.getSale(returnedSaleId)
        .then((d) => printReceipt(buildSaleReceiptData(d.sale, d.items, { customerName: d.sale.customer_name, sellerName: d.sale.seller_name })))
        .catch(() => {});
      setReturnModal(null);
      refreshReports();
      if (result.writtenOff && result.writtenOff.length > 0) {
        const lines = result.writtenOff.map((w) => `• ${w.product_name} — ${w.quantity} dona`).join('\n');
        alert(`Qaytarish yakunlandi.\n\nYaroqsiz deb belgilangani uchun qoldiqqa qaytarilmay, hisobdan chiqarildi:\n${lines}`);
      }
    } catch (e) {
      // (39) Server refund summasi mos kelmasa aniq kerakli summani
      // qaytaradi — buni foydalanuvchiga to'g'ridan-to'g'ri ko'rsatamiz.
      alert(e.message || 'Qaytarishda xatolik yuz berdi');
    } finally {
      setReturnBusy(false);
    }
  }

  async function openViewModal(sale) {
    try {
      const detail = await api.getSale(sale.id);
      // (40) `sales` ro'yxatidagi qatorda customer_name/seller_name
      // allaqachon bor (GET /sales join qilib beradi) — chekda ko'rsatish
      // uchun shu yerga qo'shib qo'yamiz (GET /sales/:id ularni bermaydi).
      setViewModal({ ...detail, sale: { ...detail.sale, customer_name: sale.customer_name ?? detail.sale.customer_name, seller_name: sale.seller_name ?? detail.sale.seller_name } });
    } catch (e) {
      alert(e.message || "Sotuv ma'lumotini olishda xatolik yuz berdi");
    }
  }

  // (34) Aralash to'lovda bitta sotuv ham naqd, ham karta ulushiga ega
  // bo'lishi mumkin, shuning uchun payment_type bo'yicha filtrlash o'rniga
  // har bir sotuvning paid_naqd/paid_karta maydonlarini to'g'ridan-to'g'ri
  // yig'amiz — bu qarzga qisman to'langan upfront qismini ham to'g'ri hisoblaydi.
  // (2026-12-08) Qo'lda kiritilgan eski qarz — savdo emas (to'langan kuni savdoga kiradi).
  const total = sales.filter((x) => !x.is_manual_debt).reduce((s, x) => s + x.total_amount, 0);
  // (2026-12-22) split — qaytarilgan pul chiqarib tashlangan (server: saleSplit), yig'indisi jami savdoga teng.
  const cashTotal = sales.reduce((s, x) => s + Number(x.split?.naqd ?? x.paid_naqd ?? 0), 0);
  // Karta va har bir QR hisob alohida.
  const ways = new Map([['karta', { key: 'karta', name: 'Karta', amount: 0 }]]);
  for (const x of sales) for (const p of x.card_parts || cardParts(x)) ways.set(p.key, { ...p, amount: (ways.get(p.key)?.amount || 0) + p.amount });
  const waysText = [...ways.values()].map((w) => `${w.name}: ${money(w.amount)}`).join(' • ');
  const debtTotal = sales.filter((x) => !x.is_manual_debt).reduce((s, x) => s + Number(x.split?.qarz ?? x.debt_amount ?? 0), 0);

  const noCustomer = (s) => !s.customer_name && s.can_move;
  const lq = listQuery.trim().toLowerCase().replace(/^#/, '');
  const lqDigits = lq.replace(/\s/g, '');
  const shownSales = sales.filter((s) => (!onlyNoCustomer || noCustomer(s)) && (!lq
    || (!/^\d+$/.test(lqDigits) && textScore(lq, [s.customer_name, s.seller_name])?.weak === false)
    || (/^\d+$/.test(lqDigits) && (String(s.id) === lqDigits || String(Math.round(s.total_amount)).startsWith(lqDigits)))));

  const maxDaily = Math.max(1, ...daily.map((d) => d.total));

  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={xlHeadRef}>
        <h2 style={{ margin: 0 }}>Hisobotlar</h2>
        <div className="xl-filters">
          <label style={{ fontWeight: 700 }}>Dan</label>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <label style={{ fontWeight: 700 }}>Gacha</label>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          <button className="btn" onClick={() => { setActivePeriod(''); load(); }}>Filtrlash</button>
          {[['daily', 'Bugun'], ['yesterday', 'Kecha'], ['monthly', 'Shu oy'], ['yearly', 'Shu yil']].map(([k, label]) => (
            <button key={k} type="button" className={`btn ${activePeriod === k ? '' : 'secondary'}`} onClick={() => showPeriod(k)}>{label}</button>
          ))}
          <span style={{ fontWeight: 800, color: 'var(--accent)' }}>
            📅 {shownRange[0] === shownRange[1] ? fmtDay(shownRange[0]) : `${fmtDay(shownRange[0])} – ${fmtDay(shownRange[1])}`}
          </span>
        </div>
      </div>

      {canProfit && <div className="card" style={{ marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h4 style={{ margin: 0 }}>📑 Umumiy hisobot (to'liq, PDF)</h4>
          <div style={{ color: 'var(--text-dim)', marginTop: 4 }}>
            Boshidan bugungacha: har bir mahsulot tarixi, qarzdorlar, to'lovlar, ta'minotchilar, kassa — tekshiruvlar bilan. Qog'ozga chiqarish mumkin.
          </div>
        </div>
        <button className="btn" onClick={downloadFullReport} disabled={fullReportBusy}>
          {fullReportBusy ? 'Tayyorlanmoqda...' : 'PDF yuklab olish'}
        </button>
      </div>}

      {canProfit && <div className="card" style={{ marginBottom: 16 }}>
        <h4 style={{ marginTop: 0 }}>Oxirgi 14 kunlik savdo</h4>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 140 }}>
          {daily.map((d) => (
            <div key={d.day} style={{ flex: 1, textAlign: 'center' }}>
              <div
                title={money(d.total)}
                style={{
                  background: 'var(--accent)',
                  height: `${Math.max(4, (d.total / maxDaily) * 110)}px`,
                  borderRadius: 4,
                  marginBottom: 4,
                }}
              />
              <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>{d.day.slice(5)}</div>
            </div>
          ))}
          {daily.length === 0 && <div style={{ color: 'var(--text-dim)' }}>Ma'lumot yo'q</div>}
        </div>
      </div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="form-row" style={{ marginBottom: 0 }}>
          <label>🔎 Chekni topish — shtrix-kodini skanerlang yoki chek raqamini yozib Enter bosing</label>
          <div className="scan-row"><input
            ref={scanRef}
            value={chekCode}
            onChange={(e) => setChekCode(e.target.value)}
            onKeyDown={handleChekCodeKeyDown}
            placeholder="masalan: 125 yoki chekdagi shtrix-kod"
            inputMode="numeric"
          /><ScanButton onCode={findChek} /></div>
        </div>
      </div>


      {canProfit && <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0 }}>Foyda hisoboti</h3>
        </div>

        {profitData && (
          <div>
            <div className="stat-grid" style={{ marginTop: 16 }}>
              <div className="stat-card"><div className="label">Jami savdo</div><div className="value">{money(profitData.totalSales)}</div></div>
              <div className="stat-card"><div className="label">Jami tan narx</div><div className="value">{money(profitData.totalCost)}</div></div>
              <div
                className="stat-card"
                role="button"
                title="Bosing — qaysi xarajatlardan iboratligini ko'rish"
                style={{ cursor: 'pointer' }}
                onClick={() => setShowExpenses(true)}
              >
                <div className="label">Jami xarajat <span style={{ fontSize: 12 }}>({(profitData.expenses || []).length} ta) — 🔍 ko'rish</span></div>
                <div className="value" style={{ color: 'var(--red)' }}>{money(profitData.totalExpenses)}</div>
              </div>
              <div className="stat-card">
                <div className="label">Real (kassa) foyda</div>
                <div className="value" style={{ color: profitData.kassaFoyda >= 0 ? 'var(--green)' : 'var(--red)' }}>{money(profitData.kassaFoyda)}</div>
              </div>
            </div>
            {profitData.realizedMargin !== undefined && (
              <div className="card" style={{ marginTop: 12, padding: '12px 16px' }}>
                <div style={{ fontWeight: 800, marginBottom: 6 }}>Real foyda qanday chiqdi (shu davrda QO'LGA TUSHGAN pul bo'yicha):</div>
                <div style={{ fontSize: 16, lineHeight: 1.8 }}>
                  Tushgan pul <b>{money(profitData.realizedRevenue)}</b>
                  {' '}− shu pulning tan narxi <b>{money(profitData.realizedCost)}</b>
                  {' '}− xarajat <b>{money(profitData.totalExpenses)}</b>
                  {' '}= <b style={{ color: profitData.kassaFoyda >= 0 ? 'var(--green)' : 'var(--red)' }}>{money(profitData.kassaFoyda)}</b>
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-dim)', marginTop: 4 }}>
                  Yuqoridagi "Jami savdo" va "Jami tan narx" — shu davrda yozilgan cheklar (qarzga va dastavkaga ketganlari bilan), pastdagi "Jami savdo" bilan bir xil. Qarz qismi to'langan kuni o'z tan narxi bilan birga o'sha kunning real foydasiga o'tadi.
                  {' '}Shu davr cheklarining to'liq foydasi: <b>{money(profitData.periodMargin)}</b>
                  {Number(profitData.manualDebtInPeriod || 0) > 0 && <> • Shu davrda to'langan eski (Posway'dan oldingi) qarz — savdoga qo'shilmagan, foydasiz: <b>{money(profitData.manualDebtInPeriod)}</b></>}
                </div>
                {profitData.check && (
                  <div style={{ color: profitData.check.ok ? 'var(--green)' : 'var(--red)', fontWeight: 700, marginTop: 4 }}>
                    {profitData.check.ok ? '✅' : '⚠️'} Tekshiruv (butun davr): real {money(profitData.check.realizedAllTime)} + kutilayotgan {money(profitData.check.kutilayotgan)} = jami foyda {money(profitData.check.totalMargin)}
                  </div>
                )}
              </div>
            )}
            <div className="card" style={{ marginTop: 12, background: 'var(--panel-light)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>📒 Kutilayotgan foyda (hali qaytarilmagan qarzlardan)</div>
                  <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 2 }}>Mijoz qarzni to'laganda, to'lagan qismining foyda ulushi o'sha kuni real foydaga o'tadi</div>
                </div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--accent)' }}>{money(profitData.kutilayotganFoyda)}</div>
              </div>
            </div>
            {/* (2026-12-10) Yaroqsiz / yo'qolgan / topilgan tovar — faqat ombor qiymatidan. */}
            {profitData.losses && (
              <div className="card" style={{ marginTop: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontWeight: 800 }}>📦 Yo'qotishlar shu davrda (tan narxda)</div>
                    <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>Savdo, kassa va foydaga ta'sir qilmaydi — faqat ombor qiymatidan ayiriladi</div>
                  </div>
                  {profitData.losses.events.length > 0 && (
                    <button type="button" className="btn secondary" onClick={() => setShowLosses((v) => !v)}>{showLosses ? 'Yashirish' : `🔍 Ro'yxat (${profitData.losses.events.length})`}</button>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 8, fontSize: 16 }}>
                  <span>🗑️ Yaroqsiz: <b>{profitData.losses.yaroqsizQty}</b> ta — <b>{money(profitData.losses.yaroqsizSum)}</b></span>
                  <span>🔍 Yo'qolgan: <b>{profitData.losses.yoqolganQty}</b> ta — <b>{money(profitData.losses.yoqolganSum)}</b></span>
                  <span>✅ Topilgan: <b>{profitData.losses.topildiQty}</b> ta — <b style={{ color: 'var(--green)' }}>{money(profitData.losses.topildiSum)}</b></span>
                  <span>Sof: <b style={{ color: profitData.losses.netSum > 0 ? 'var(--red)' : undefined }}>{money(profitData.losses.netSum)}</b></span>
                </div>
                {profitData.losses.openNowCount > 0 && (
                  <div style={{ fontSize: 13, marginTop: 6, color: 'var(--red)', fontWeight: 700 }}>
                    Hozir topilmagan yo'qolgan mahsulot (butun davr): {profitData.losses.openNowCount} ta yozuv — {money(profitData.losses.openNowSum)}
                  </div>
                )}
                {showLosses && profitData.losses.events.length > 0 && (
                  <table className="xl-table xl-flat" style={{ marginTop: 10 }}>
                    <thead><tr><th>Sana</th><th>Mahsulot</th><th>Nima</th><th>Soni</th><th>Tan narxda</th><th>Kim / izoh</th></tr></thead>
                    <tbody>
                      {profitData.losses.events.map((e, i) => (
                        <tr key={i}>
                          <td>{new Date(e.at).toLocaleString('uz-UZ')}</td>
                          <td>{e.product_name}</td>
                          <td>{e.kind === 'yaroqsiz' ? '🗑️ Yaroqsiz' : e.kind === 'yoqolgan' ? "🔍 Yo'qolgan" : '✅ Topildi'}</td>
                          <td>{e.kind === 'topildi' ? '+' : '−'}{e.quantity} {e.unit || 'dona'}</td>
                          <td>{som(e.amount)}</td>
                          <td style={{ fontSize: 13 }}>{e.by}{e.note ? ` — ${e.note}` : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
            {Array.isArray(profitData.lossDebtSales) && profitData.lossDebtSales.length > 0 && (
              <div className="card" style={{ marginTop: 12, border: '1px solid var(--orange, #f59e0b)' }}>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>⚠️ Tan narxdan arzon (zarar bilan) sotilgan, qarzi yopilmagan savdolar</div>
                <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 8 }}>
                  Kutilayotgan foyda manfiy bo'lishining sababi shu savdolar: ularning tan narxi sotuv summasidan baland. Agar bu xato kiritilgan narx yoki sinov savdosi bo'lsa, shu savdoni tekshiring.
                </div>
                <table className="xl-table xl-flat">
                  <thead><tr><th>№</th><th>Sana</th><th>Mijoz</th><th>Sotuv</th><th>Tan narx</th><th>Foyda</th><th>Qarz qoldig'i</th></tr></thead>
                  <tbody>
                    {profitData.lossDebtSales.map((s) => (
                      <tr key={s.id}>
                        <td>{s.id}</td>
                        <td>{new Date(s.created_at).toLocaleString('uz-UZ')}</td>
                        <td>{s.customer_name || '—'}</td>
                        <td>{som(s.total_amount)}</td>
                        <td>{som(s.cost_amount)}</td>
                        <td style={{ color: 'var(--red)' }}>{som(s.margin)}</td>
                        <td>{som(s.debt_remaining)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>}

      {canProfit && <div className="stat-grid">
        <div className="stat-card"><div className="label">Jami savdo</div><div className="value">{money(total)}</div></div>
        <div className="stat-card"><div className="label">Naqd</div><div className="value">{money(cashTotal)}</div></div>
        {[...ways.values()].map((w) => <div key={w.key} className="stat-card"><div className="label">{w.name}</div><div className="value">{money(w.amount)}</div></div>)}
        <div className="stat-card"><div className="label">Qarzga berilgan</div><div className="value" style={{ color: 'var(--red)' }}>{money(debtTotal)}</div></div>
      </div>}
      {!canProfit && <p style={{ color: 'var(--text-dim)' }}>Sizga oxirgi 31 kunning cheklari ko'rinadi. Eskirog'ini raqami yoki shtrix-kodi bilan toping.</p>}

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>🧾 Cheklar — {from === to ? fmtDay(from) : `${fmtDay(from)} – ${fmtDay(to)}`} ({sales.length} ta)</h3>
          {canProfit && <ListExportButtons
            getData={() => ({
              title: 'Sotuvlar (cheklar)',
              subtitle: `Naqd: ${money(cashTotal)} • ${waysText} • Qarzga: ${money(debtTotal)}`,
              columns: [{ label: 'Chek' }, { label: 'Sana' }, { label: 'Mijoz' }, { label: 'Sotuvchi' }, { label: "To'lov turi" }, { label: 'Chegirma', align: 'right' }, { label: 'Jami', align: 'right' }],
              rows: sales.map((x) => [
                `#${x.id}`, new Date(x.created_at).toLocaleString('uz-UZ'), x.customer_name || '—', x.seller_name || '',
                x.payment_type === 'kutilmoqda' ? "to'lov kutilmoqda" : payTypeName(x),
                Number(x.discount_amount) > 0 ? money(x.discount_amount) : '', money(x.total_amount),
              ]),
              totals: ['Jami', '', '', '', '', '', money(total)],
            })}
          />}
        </div>
        <div className="chek-filter">
          <input type="search" placeholder="🔍 Mijoz, sotuvchi, chek raqami yoki summa" value={listQuery} onChange={(e) => setListQuery(e.target.value)} />
          <button type="button" className={`btn ${onlyNoCustomer ? '' : 'secondary'}`} aria-pressed={onlyNoCustomer} onClick={() => setOnlyNoCustomer((v) => !v)}>👤 Mijozsiz cheklar ({sales.filter(noCustomer).length})</button>
        </div>
        <table className="xl-table">
          <thead><tr><th>Sana</th><th className="xl-grow">Mijoz</th><th>Sotuvchi</th><th>To'lov turi</th><th className="xl-r">Jami</th><th></th></tr></thead>
          <tbody>
            {shownSales.map((s) => (
              <tr key={s.id}>
                <td>{new Date(s.created_at).toLocaleString('uz-UZ')}<div className="chek-no">#{s.id}</div></td>
                <td>{s.customer_name || (canMove && s.can_move ? '' : '—')}{canMove && s.can_move && <button type="button" className={`cust-move${s.customer_name ? ' cust-move--edit' : ''}`} title={s.customer_name ? "Boshqa mijozga o'tkazish" : "Chekni mijozga o'tkazish"} aria-label={s.customer_name ? "Boshqa mijozga o'tkazish" : undefined} onClick={() => setMoveSale(s)}>{s.customer_name ? '✏️' : "👤 Mijozga o'tkazish"}</button>}</td>
                <td>{s.seller_name}</td>
                <td>
                  <span className={`badge ${s.payment_type === 'qarz' ? 'red' : s.payment_type === 'aralash' ? 'orange' : s.payment_type === 'kutilmoqda' ? 'blue' : 'green'}`}>
                    {s.payment_type === 'kutilmoqda' ? "🚚 to'lov kutilmoqda" : payTypeName(s)}
                  </span>
                  {s.delivery && s.payment_type !== 'kutilmoqda' && <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 2 }}>🚚 dastavka</div>}
                  {isFullyReturned(s) && <span className="ret-mark is-full" title="To'liq qaytarilgan">↩</span>}
                  {!isFullyReturned(s) && Array.isArray(s.return_history) && s.return_history.length > 0 && <span className="ret-mark is-part" title="Qisman qaytarilgan">↩ −{som(s.return_history.reduce((t, r) => t + Number(r.returnedValue || 0), 0))}</span>}
                  {/* (34) Aralash yoki qisman to'langan qarz sotuvlarida naqd/karta
                      ulushini ham ko'rsatamiz, shunda tarkibi shaffof bo'ladi. */}
                  {Number(s.paid_karta) > 0 && (Number(s.paid_naqd) > 0 || cardParts(s).length > 1 || (s.qr && s.payment_type === 'qarz')) && (
                    <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 2 }}>
                      {[Number(s.paid_naqd) > 0 && `💵 ${som(s.paid_naqd)}`, ...cardParts(s).map((p) => `${walletIcon(p.key)} ${som(p.amount)}`)].filter(Boolean).join(' + ')}
                    </div>
                  )}
                </td>
                <td className="xl-r">
                  {som(s.total_amount)}
                  {Number(s.discount_amount) > 0 && (
                    <div style={{ fontSize: 11, color: 'var(--red)' }}>Chegirma: -{som(s.discount_amount)}</div>
                  )}
                </td>
                <td style={{ display: 'flex', gap: 6 }}>
                  <button className="btn secondary" onClick={() => openViewModal(s)}>
                    Ko'rish
                  </button>
                  {canReturn && !isFullyReturned(s) && !s.is_manual_debt && <button className="btn danger" onClick={() => openReturnModal(s)}>
                    Qaytarish
                  </button>}
                </td>
              </tr>
            ))}
            {sales.length > 0 && shownSales.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-dim)' }}>{onlyNoCustomer ? "Bu davrda mijozsiz chek yo'q" : 'Bunday chek topilmadi'}</td></tr>}
            {sales.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-dim)' }}>Bu davrda chek yo'q — yuqoridagi «Kecha», «Shu oy» yoki «Shu yil» tugmasini bosing yoki sanani tanlang</td></tr>}
          </tbody>
        </table>
      </div>

      {returnModal && (() => {
        const preview = computeReturnPreview(returnModal);
        return (
          <div className="modal-overlay" onClick={() => !returnBusy && setReturnModal(null)}>
            <div className="modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
              <h3 style={{ marginTop: 0 }}>Sotuvni qaytarish</h3>
              <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 12 }}>
                {new Date(returnModal.sale.created_at).toLocaleString('uz-UZ')} — {money(returnModal.sale.total_amount)}
              </div>
              <div style={{ fontSize: 13, marginBottom: 12 }}>
                Qaytarilayotgan mahsulot(lar)ni belgilang. Har biri uchun holatini ham tanlang: <strong>sotiladigan</strong> bo'lsa — qoldiqqa qaytariladi; <strong>yaroqsiz</strong> bo'lsa — qoldiqqa qaytarilmay, avtomatik hisobdan chiqariladi.
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
                {returnModal.items.map((it) => (
                  <div key={it.id} className="card" style={{ padding: 12, opacity: returnModal.selected[it.id] ? 1 : 0.5 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                        <input type="checkbox" checked={!!returnModal.selected[it.id]} onChange={() => toggleItemSelected(it.id)} />
                        <strong>{it.product_name}</strong>
                      </label>
                      <span style={{ color: 'var(--text-dim)' }}>{it.display_quantity ?? it.quantity} {it.display_unit || 'dona'} — {money(it.total_price)}</span>
                    </div>
                    {returnModal.selected[it.id] && lineQty(it) > 1 && (
                      <div className="ret-qty">
                        <b>Nechtasi qaytdi?</b>
                        <button type="button" className="btn secondary" onClick={() => setReturnQty(it, Math.max(1, returnQty(returnModal, it) - 1))}>−</button>
                        <input inputMode="decimal" value={returnModal.qty[it.id] ?? lineQty(it)} onFocus={(e) => e.target.select()} onChange={(e) => setReturnQty(it, e.target.value.replace(',', '.'))} />
                        <button type="button" className="btn secondary" onClick={() => setReturnQty(it, Math.min(lineQty(it), returnQty(returnModal, it) + 1))}>+</button>
                        <span>{lineQty(it)} {it.display_unit || 'dona'}dan</span>
                      </div>
                    )}
                    {returnModal.selected[it.id] && (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          className={`btn ${returnModal.conditions[it.id] === 'sellable' ? '' : 'secondary'}`}
                          style={{ flex: 1 }}
                          onClick={() => setItemCondition(it.id, 'sellable')}
                        >
                          ✅ Sotiladigan holatda
                        </button>
                        <button
                          type="button"
                          className={`btn ${returnModal.conditions[it.id] === 'defective' ? 'danger' : 'secondary'}`}
                          style={{ flex: 1 }}
                          onClick={() => setItemCondition(it.id, 'defective')}
                        >
                          ⚠️ Yaroqsiz (hisobdan chiqariladi)
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {returnModal.items.length === 0 && (
                  <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>Bu sotuvda mahsulot topilmadi.</div>
                )}
              </div>

              {preview.anySelected && (
                <div className="card" style={{ background: 'var(--panel-light)', padding: 12, marginBottom: 16 }}>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Qaytarilayotgan summa: <strong>{money(preview.returnedValue)}</strong></div>
                  {preview.amountFromPending > 0 && (
                    <div style={{ fontSize: 13, marginBottom: 4 }}>Shundan to'lovi kutilayotgan (dastavka) summadan yechiladi: <strong>{money(preview.amountFromPending)}</strong></div>
                  )}
                  {preview.amountFromDebt > 0 && (
                    <div style={{ fontSize: 13, marginBottom: 4 }}>Shundan qarz qoldig'idan yechiladi: <strong>{money(preview.amountFromDebt)}</strong></div>
                  )}
                  {preview.remainderNeedingRefund > 0 ? (
                    <>
                      <div style={{ fontSize: 13, color: 'var(--red)', marginBottom: 8 }}>
                        Mijoz bu qism uchun allaqachon <strong>{money(preview.remainderNeedingRefund)}</strong> to'lagan — buni qanday qaytarib berganingizni kiriting:
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <div className="form-row" style={{ marginBottom: 0, flex: 1 }}>
                          <label>💵 Naqd</label>
                          <MoneyInput
                            value={refundInput.naqd}
                            onFocus={(e) => e.target.select()}
                            onChange={(v) => setRefundInput({ ...refundInput, naqd: v })}
                          />
                        </div>
                        <div className="form-row" style={{ marginBottom: 0, flex: 1 }}>
                          <label>💳 Karta</label>
                          <MoneyInput
                            value={refundInput.karta}
                            onFocus={(e) => e.target.select()}
                            onChange={(v) => setRefundInput({ ...refundInput, karta: v })}
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn secondary"
                        style={{ marginTop: 8, fontSize: 12, padding: '4px 8px' }}
                        onClick={() => setRefundInput({ naqd: String(preview.remainderNeedingRefund), karta: '0' })}
                      >
                        Hammasini naqd qaytardim
                      </button>
                    </>
                  ) : (
                    <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>Mijozga qaytarib berish shart bo'lgan pul yo'q — hammasi qarz hisobidan yopiladi.</div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={returnBusy} onClick={() => setReturnModal(null)}>
                  Bekor qilish
                </button>
                <button type="button" className="btn danger" style={{ flex: 1 }} disabled={returnBusy} onClick={confirmReturn}>
                  {returnBusy ? 'Yuborilmoqda...' : 'Qaytarishni tasdiqlash'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {showExpenses && profitData && (
        <div className="modal-overlay" onClick={() => setShowExpenses(false)}>
          <div className="modal" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>
              Jami xarajat — {shownRange[0] === shownRange[1] ? fmtDay(shownRange[0]) : `${fmtDay(shownRange[0])} – ${fmtDay(shownRange[1])}`}
            </h3>
            <div style={{ fontSize: 13, marginBottom: 10 }}>
              Bu yerda "Kassa harakati"da qo'lda yozilgan chiqimlar (maosh, ijara, kommunal va h.k.). Mahsulot kirimi uchun to'lovlar xarajat emas — ular tan narx orqali hisoblanadi.
              Ro'yxatda xarajat bo'lmagan yozuv bo'lsa, uni "Kassa harakati" sahifasidan tuzating.
            </div>
            {(profitData.expenses || []).length === 0 ? (
              <div style={{ padding: 12, fontWeight: 700 }}>Bu davrda xarajat yo'q.</div>
            ) : (
              <div style={{ maxHeight: '60vh', overflow: 'auto' }}>
                <table className="xl-table xl-flat">
                  <thead><tr><th>Sana</th><th>Kategoriya</th><th>Izoh</th><th>Usul</th><th>Kim</th><th style={{ textAlign: 'right' }}>Summa</th></tr></thead>
                  <tbody>
                    {profitData.expenses.map((e) => (
                      <tr key={e.id}>
                        <td>{new Date(e.date_time).toLocaleString('uz-UZ')}</td>
                        <td>{e.category}</td>
                        <td>{e.description}</td>
                        <td>{e.payment_method}</td>
                        <td>{e.recorded_by}</td>
                        <td style={{ textAlign: 'right', color: 'var(--red)' }}>{som(e.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, fontWeight: 800 }}>
              <span>Jami:</span><span style={{ color: 'var(--red)' }}>{money(profitData.totalExpenses)}</span>
            </div>
            <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 12 }} onClick={() => setShowExpenses(false)}>Yopish</button>
          </div>
        </div>
      )}

      {viewModal && (
        <div className="modal-overlay" onClick={() => setViewModal(null)}>
          <div className="modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Chek #{viewModal.sale.id}</h3>
            <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 12 }}>
              {new Date(viewModal.sale.created_at).toLocaleString('uz-UZ')}
              {viewModal.sale.customer_name && <> — {viewModal.sale.customer_name}</>}
            </div>
            <SaleDeliveryInfo sale={viewModal.sale} />
            <table className="xl-table xl-flat">
              <thead><tr><th>Mahsulot</th><th>Brend</th><th>Miqdor</th><th>Narx</th><th>Summa</th></tr></thead>
              <tbody>
                {viewModal.items.map((it) => (
                  <tr key={it.id}>
                    <td>{saleItemName(it)}</td>
                    <td>{it.brand || '-'}</td>
                    <td>{it.display_quantity ?? it.quantity} {it.display_unit || ''}</td>
                    <td>{som(it.display_unit_price ?? it.unit_price)}</td>
                    <td>{som(it.total_price)}</td>
                  </tr>
                ))}
                <ReturnedRows sale={viewModal.sale} brand />
                {viewModal.items.length === 0 && (!viewModal.sale?.return_history || !viewModal.sale.return_history.length) && <tr><td colSpan={5} style={{ color: 'var(--text-dim)', fontWeight: 700 }}>{viewModal.sale.is_manual_debt ? "Mahsulot yo'q (qo'lda kiritilgan qarz)" : "↩️ Barcha mahsulotlar qaytarilgan — tafsiloti yuqorida"}</td></tr>}
              </tbody>
            </table>
            <div className="card" style={{ background: 'var(--panel-light)', padding: 12, margin: '12px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                <span>Oraliq summa</span><span>{money(viewModal.sale.subtotal_amount)}</span>
              </div>
              {Number(viewModal.sale.discount_amount) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4, color: 'var(--red)' }}>
                  <span>Chegirma</span><span>-{money(viewModal.sale.discount_amount)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, marginBottom: 8 }}>
                <span>Jami</span><span>{money(viewModal.sale.total_amount)}</span>
              </div>
              {paymentLines(viewModal.sale, money).map((l) => (
                <div key={l.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: l.danger ? 'var(--red)' : undefined }}>
                  <span>{l.icon} {l.label}</span><span>{l.value}</span>
                </div>
              ))}
              {Number(viewModal.sale.pending_amount) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, fontWeight: 700, color: 'var(--blue)' }}>
                  <span>🚚 To'lov kutilmoqda</span><span>{money(viewModal.sale.pending_amount)}</span>
                </div>
              )}
            </div>
            {viewModal.sale.delivery && (
              <div className="card" style={{ padding: 12, marginBottom: 12, fontSize: 14 }}>
                <b>🚚 Dastavka</b>
                {viewModal.sale.delivery.courier_name && <div>Kuryer: {viewModal.sale.delivery.courier_name}</div>}
                {viewModal.sale.delivery.address && <div>Manzil: {viewModal.sale.delivery.address}</div>}
                {viewModal.sale.delivery.phone && <div>Telefon: {viewModal.sale.delivery.phone}</div>}
                {viewModal.sale.delivery.note && <div>Izoh: {viewModal.sale.delivery.note}</div>}
                {viewModal.sale.settled_at && (
                  <div style={{ color: 'var(--text-dim)', marginTop: 4 }}>
                    To'lov belgilangan: {new Date(viewModal.sale.settled_at).toLocaleString('uz-UZ')}{viewModal.sale.settled_by ? ` — ${viewModal.sale.settled_by}` : ''}
                  </div>
                )}
              </div>
            )}
            {Number(viewModal.sale.pending_amount) > 0 && (
              <button
                type="button"
                className="btn"
                style={{ width: '100%', marginBottom: 8, minHeight: 52 }}
                onClick={() => { setSettleSale(viewModal.sale); setViewModal(null); }}
              >
                💰 To'lovni belgilash
              </button>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn secondary"
                style={{ flex: 1 }}
                onClick={() => printReceipt(buildSaleReceiptData(viewModal.sale, viewModal.items, { customerName: viewModal.sale.customer_name, sellerName: viewModal.sale.seller_name }))}
              >
                🖨️ Chop etish
              </button>
              <button
                type="button"
                className="btn secondary"
                style={{ flex: 1 }}
                onClick={() => downloadReceiptPdf(buildSaleReceiptData(viewModal.sale, viewModal.items, { customerName: viewModal.sale.customer_name, sellerName: viewModal.sale.seller_name }), `chek-${viewModal.sale.id}.pdf`)}
              >
                ⬇️ PDF yuklab olish
              </button>
            </div>
            {canReturn && !viewModal.sale.pay_block && (
              <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 8 }} onClick={() => { setPaySale(viewModal.sale); setViewModal(null); }}>
                💱 To'lov turini o'zgartirish
              </button>
            )}
            {canMove && !viewModal.sale.move_block && (
              <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 8 }} onClick={() => { setMoveSale(viewModal.sale); setViewModal(null); }}>
                👤 {viewModal.sale.customer_name ? "Boshqa mijozga o'tkazish" : "Mijozga o'tkazish"}
              </button>
            )}
            {canMove && viewModal.sale.move_block && viewModal.sale.customer_name && Number(viewModal.sale.debt_amount) > 0 && <p className="move-why">👤 Mijozini o'zgartirib bo'lmaydi: {viewModal.sale.move_block}</p>}
            {canReturn && !isFullyReturned(viewModal.sale) && !viewModal.sale.is_manual_debt && viewModal.items.length > 0 && (
              <button
                type="button"
                className="btn danger"
                style={{ width: '100%', marginTop: 8 }}
                onClick={() => { const s = viewModal.sale; setViewModal(null); openReturnModal(s); }}
              >
                ↩️ Qaytarish
              </button>
            )}
            <button className="btn secondary" style={{ width: '100%', marginTop: 8 }} onClick={() => setViewModal(null)}>Yopish</button>
          </div>
        </div>
      )}
      {paySale && <SalePayModal sale={paySale} onClose={() => setPaySale(null)} onDone={() => { const { id } = paySale; setPaySale(null); refreshReports(); openViewModal({ id }); }} />}
      {moveSale && <SaleMoveModal sale={moveSale} onClose={() => setMoveSale(null)} onDone={() => { const id = moveSale.id; setMoveSale(null); refreshReports(); openViewModal({ id }); }} />}
      {settleSale && (
        <SettleDeliveryModal
          sale={settleSale}
          onClose={() => setSettleSale(null)}
          onDone={() => { const id = settleSale.id; setSettleSale(null); refreshReports(); openViewModal({ id }); }}
        />
      )}
    </div>
  );
}
