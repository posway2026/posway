import { confirmDebt, debtLimit } from '../lib/limits.js';
import { useWallets } from '../lib/wallets.js';
import { paymentLines, saleItemName } from '../lib/salePayment.js';
import React, { useEffect, useMemo, useState } from 'react';
import PayPicker from '../components/PayPicker.jsx';
import { api } from '../api.js';
import { personMatch } from '../lib/personSearch.js';
import { ListExportButtons } from '../lib/listExport.jsx';
import { printReceipt, downloadReceiptPdf, buildSaleReceiptData } from '../lib/receipt.js';
import MoneyInput from '../components/MoneyInput.jsx';
import SaleDeliveryInfo, { ReturnedRows } from '../components/SaleDeliveryInfo.jsx';
import { useAuth } from '../AuthContext.jsx';
import { loadDraft, clearDraft, useDraftAutosave, DRAFT_BANNER_STYLE } from '../lib/drafts.js';
import { useXlHead } from '../lib/xlHead.js';
import BotMessageModal from '../components/BotMessageModal.jsx';
import { som } from '../lib/som.js';

function shortDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

// Bugungi sana qurilma (Toshkent) vaqti bo'yicha — UTC emas.
function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

// (1) Qo'lda sana kiritish (kalendar) noqulay/xatoga moyil bo'lgani uchun
// eng ko'p ishlatiladigan muddatlarni bitta bosish bilan tanlash imkonini
// beramiz — aniq boshqa sana kerak bo'lsa pastdagi kalendar ham qoladi.
function daysFromToday(days) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

function DueDatePicker({ value, onChange }) {
  return (
    <div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {[7, 15, 30].map((days) => (
          <button
            key={days}
            type="button"
            className="btn secondary"
            style={{ flex: 1, fontSize: 13, ...(value === daysFromToday(days) ? { background: 'var(--accent)', color: '#fff' } : {}) }}
            onClick={() => onChange(daysFromToday(days))}
          >
            +{days} kun
          </button>
        ))}
        {value && (
          <button
            type="button"
            className="btn secondary"
            style={{ fontSize: 13 }}
            title="Muddatni olib tashlash (qarzning o'zi o'chmaydi)"
            onClick={() => { if (confirm("To'lov MUDDATINI olib tashlaysizmi? (Qarzning o'zi o'chmaydi, faqat muddat bo'sh bo'ladi.)")) onChange(''); }}
          >
            ✕ muddat
          </button>
        )}
      </div>
      <input type="date" value={value} onChange={(e) => onChange(e.target.value)} style={{ marginTop: 6, fontSize: 13 }} />
    </div>
  );
}

const RESOLUTION_LABELS = {
  writeoff: "Hisobdan chiqarildi",
  restock: "Qoldiqqa qaytarildi",
  mixed: "Qisman qaytarildi / hisobdan chiqarildi",
  forgiven: "Qarz kechirildi",
};

export default function Customers() {
  const [botMsgFor, setBotMsgFor] = useState(null); // (2026-12-21) ✉️ Botga xabar
  const xlHeadRef = useXlHead(); // (2026-12-18) Excel ko'rinishi: qotib turadigan tepa qism
  // (35) Har bir tugma o'z ruxsati bilan.
  const { user, can } = useAuth();
  const canEditCustomer = can('mijoz_tahrir');
  const canPay = can('qarz_tolov');
  const canOldDebt = can('eski_qarz');
  const canCloseDebt = can('qarz_yopish');
  const canBackdate = can('orqa_sana');
  const [customers, setCustomers] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ full_name: '', phone: '', note: '' });
  const [payModal, setPayModal] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('naqd');
  const [detail, setDetail] = useState(null);
  const [oldDebtModal, setOldDebtModal] = useState(null);
  const [oldDebtAmount, setOldDebtAmount] = useState('');
  const [oldDebtDate, setOldDebtDate] = useState(() => localToday());
  const [oldDebtNote, setOldDebtNote] = useState('');
  const [oldDebtDueDate, setOldDebtDueDate] = useState('');
  // (38) Mijozlar ro'yxatini ism/telefon/qarz summasi bo'yicha jonli
  // qidirish va saralash — ro'yxat kattalashgani sayin kerakli mijozni
  // tezroq topish uchun.
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('recent');
  const [closeDebtModal, setCloseDebtModal] = useState(null);
  const [closeDebtItems, setCloseDebtItems] = useState([]);
  const [closeDebtConditions, setCloseDebtConditions] = useState({});
  const [closeDebtBusy, setCloseDebtBusy] = useState(false);
  // (39) Agar shu xarid uchun mijoz OLDINDAN biroz naqd/karta to'lagan
  // bo'lsa-yu, endi mahsulot(lar) qaytarib olinayotgan bo'lsa — o'sha
  // to'langan qismni ham qanday qaytarib berilganini kiritish kerak.
  const wallets = useWallets(); // QR to'lov turlari
  const [closeDebtRefund, setCloseDebtRefund] = useState({ naqd: '', karta: '' });
  // (39) Xarid qatoridagi "Ko'rish" — qaysi mahsulot(lar) sotilgani va
  // aniq naqd/karta/qarz bo'linishini ko'rsatadi (faqat ko'rish, o'zgartirmaydi).
  const [viewSaleModal, setViewSaleModal] = useState(null);
  // Mijozni tahrirlash (masalan, botga ulanishi uchun telefon raqam qo'shish).
  const [editing, setEditing] = useState(null);

  function load() {
    api.listCustomers().then(setCustomers);
  }
  useEffect(load, []);

  // (2026-12-10) Tugallanmagan ish (F2 → kassa → qaytish): mijoz formasi va eski qarz.
  const [restored, setRestored] = useState({});
  const formDirty = modalOpen && (!!editing || !!String(form.full_name || '').trim() || !!String(form.phone || '').trim());
  useDraftAutosave('customer_form', formDirty, { form, editing });
  const oldDebtDirty = !!oldDebtModal && (!!oldDebtAmount || !!String(oldDebtNote || '').trim());
  useDraftAutosave('customer_old_debt', oldDebtDirty, { customer: oldDebtModal, oldDebtAmount, oldDebtDate, oldDebtNote, oldDebtDueDate });
  useEffect(() => {
    const f = loadDraft('customer_form');
    if (f && f.form) {
      setEditing(f.editing || null);
      setForm(f.form);
      setRestored({ form: true });
      setModalOpen(true);
      return;
    }
    const d = loadDraft('customer_old_debt');
    if (d && d.customer) {
      setOldDebtAmount(d.oldDebtAmount || '');
      setOldDebtDate(d.oldDebtDate || localToday());
      setOldDebtNote(d.oldDebtNote || '');
      setOldDebtDueDate(d.oldDebtDueDate || '');
      setRestored({ oldDebt: true });
      setOldDebtModal(d.customer);
    }
  }, []);
  function closeCustomerForm() { clearDraft('customer_form'); setRestored({}); setModalOpen(false); }
  function closeOldDebt() { clearDraft('customer_old_debt'); setRestored({}); setOldDebtModal(null); }

  function openCreate() {
    setRestored({});
    setEditing(null);
    setForm({ full_name: '', phone: '', note: '', debt_limit: '' });
    setModalOpen(true);
  }

  function openEdit(c) {
    setRestored({});
    setEditing(c);
    setForm({ full_name: c.full_name || '', phone: c.phone || '', note: c.note || '', debt_limit: c.debt_limit ? String(c.debt_limit) : '' });
    setModalOpen(true);
  }

  // (2026-12-08) Telefon tekshiruvi (server ham tekshiradi): to'liq emas /
  // boshqa mijozda bor / botdan kelgan mijoz — saqlashdan OLDIN ko'rsatiladi.
  const phoneInfo = useMemo(() => {
    const digits = String(form.phone || '').replace(/\D/g, '');
    if (!digits) return null;
    if (digits.length < 9) return { kind: 'error', text: "⚠️ Raqam to'liq emas — kamida 9 ta raqam (masalan 90 123 45 67). Bunday saqlab bo'lmaydi." };
    const key = digits.slice(-9);
    const other = customers.find((c) => !c.is_deleted && (!editing || c.id !== editing.id) && String(c.phone || '').replace(/\D/g, '').slice(-9) === key);
    if (!other) return null;
    if (!editing && other.source === 'telegram') {
      return { kind: 'takeover', text: `🤖 Bu raqam bilan «${other.full_name}» botdan qo'shilgan. Saqlasangiz yangi mijoz OCHILMAYDI — o'sha yozuv siz yozgan ism bilan qayta nomlanadi (bot ulanishi, xarid va qarzlari saqlanadi).` };
    }
    return { kind: 'error', text: `⚠️ Bu raqam allaqachon «${other.full_name}» mijozida bor — ikkinchi marta yozib bo'lmaydi.` };
  }, [form.phone, customers, editing]);

  async function handleSave(e) {
    e.preventDefault();
    if (phoneInfo && phoneInfo.kind === 'error') { alert(phoneInfo.text); return; }
    try {
      if (editing) await api.updateCustomer(editing.id, form);
      else {
        const res = await api.createCustomer(form);
        if (res && res.taken_over) alert(`✅ Botdan kelgan «${res.previous_name}» yozuvi «${form.full_name}» deb qayta nomlandi — ikkinchi mijoz ochilmadi.`);
      }
      closeCustomerForm();
      setEditing(null);
      setForm({ full_name: '', phone: '', note: '', debt_limit: '' });
      load();
    } catch (err) {
      alert(err.message || 'Saqlashda xatolik yuz berdi');
    }
  }

  async function handleUnlinkTelegram() {
    if (!editing) return;
    if (!confirm(`"${editing.full_name}" ni Telegram botdan uzasizmi? Unga endi bot xabarlari bormaydi (o'zi /start bosib qayta ulanishi mumkin).`)) return;
    try {
      await api.unlinkCustomerTelegram(editing.id);
      setEditing({ ...editing, telegram_linked: false, telegram_chat_id: null });
      load();
    } catch (err) {
      alert(err.message || 'Xatolik yuz berdi');
    }
  }

  async function handleDeleteOldDebt(s) {
    if (!confirm(`Eski qarz ${money(s.total_amount)} (${new Date(s.created_at).toLocaleDateString('uz-UZ')}) xato kiritilganmi?\n\nU butunlay o'chiriladi (hisobotda "o'chirilgan eski qarz" deb iz qoladi). Mijoz botga ulangan bo'lsa, unga xabar boradi.`)) return;
    try {
      await api.deleteOldDebt(detail.customer.id, s.id);
      await openDetail(detail.customer);
      load();
    } catch (err) {
      alert(err.message || 'Xatolik yuz berdi');
    }
  }

  async function openDetail(c) {
    const d = await api.getCustomer(c.id);
    setDetail(d);
  }

  async function handlePay(e) {
    e.preventDefault();
    try {
      await api.payDebt(payModal.id, { amount: +payAmount, payment_method: payMethod });
    } catch (err) {
      alert(err.message);
      return;
    }
    setPayModal(null);
    setPayAmount('');
    setPayMethod('naqd');
    load();
  }

  // (30) Ilovadan oldingi eski qarzni qo'lda qo'shish — tan narxi
  // noma'lum bo'lgani uchun bu qarz "kutilayotgan foyda" hisobiga
  // qo'shilmaydi (backend margin=0 qilib yaratadi), faqat qarz sifatida
  // kuzatiladi.
  async function handleAddOldDebt(e) {
    e.preventDefault();
    if (!confirmDebt(customers.find((c) => c.id === oldDebtModal.id), +oldDebtAmount)) return;
    try {
      await api.addOldDebt(oldDebtModal.id, { amount: +oldDebtAmount, date: canBackdate ? oldDebtDate : undefined, note: oldDebtNote, due_date: oldDebtDueDate || null });
      closeOldDebt();
      setOldDebtAmount('');
      setOldDebtNote('');
      setOldDebtDate(localToday());
      setOldDebtDueDate('');
      load();
    } catch (err) {
      alert(err.message || "Qarz qo'shishda xatolik yuz berdi");
    }
  }

  // (2026-12-22) Botdagi onlayn magazin har mijozga alohida ochiladi/yopiladi.
  async function toggleShop(c) {
    if (c.shop_open && !confirm(`${c.full_name}: magazin yopilsinmi? U botda mahsulotlarni ko'rmaydi va buyurtma bera olmaydi.`)) return;
    try {
      await api.setCustomerShop(c.id, !c.shop_open);
      load();
    } catch (e) {
      alert(e.message || "Bo'lmadi, qaytadan urinib ko'ring");
    }
  }

  // (1) Tarix oynasidagi har bir qarz qatori uchun to'lov muddatini
  // belgilash/o'zgartirish — tanlangan sanadan so'ng darhol saqlanadi.
  async function handleSetDueDate(sale, value) {
    try {
      await api.setSaleDueDate(detail.customer.id, sale.id, value || null);
      await openDetail(detail.customer);
      load();
    } catch (e) {
      alert(e.message || "Muddatni saqlashda xatolik yuz berdi");
    }
  }

  function dueDateStatus(sale, remaining) {
    if (!sale.due_date || remaining <= 0) return null;
    const todayISO = new Date().toISOString().slice(0, 10);
    if (sale.due_date < todayISO) return 'overdue';
    const in3DaysISO = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    if (sale.due_date <= in3DaysISO) return 'soon';
    return null;
  }

  // (38) Qidiruv (ism/telefon/qarz summasi) + saralash — mijozlar
  // ro'yxatiga qo'llanadi, o'chirilgan mijozlar har doim oxirida qoladi.
  function visibleCustomers() {
    const q = search.trim().toLowerCase();
    const found = new Map(); // telefoni aynan shu raqam bilan tugagani birinchi chiqadi
    const qDigits = q.replace(/[^0-9]/g, '');
    let list = customers;
    if (q) {
      const sure = customers.some((c) => personMatch(search, c.full_name, c.phone) >= 1); // xato yozilgani faqat aniqrog'i bo'lmasa
      list = list.filter((c) => {
        const m = personMatch(search, c.full_name, c.phone);
        found.set(c.id, m);
        const debtMatch = qDigits.length > 0 && String(Math.round(Number(c.current_debt || 0))).includes(qDigits);
        return m >= 1 || (!sure && m > 0) || debtMatch;
      });
    }
    // Ba'zi tanlovlar ro'yxatni ham toraytiradi: "qarzi yo'qlar" faqat
    // qarzsizlarni, "eng kam qarz" va "eng eski qarz" esa faqat qarzdorlarni.
    const debtOf = (c) => Number(c.current_debt || 0);
    if (sortBy === 'no_debt') list = list.filter((c) => debtOf(c) <= 0);
    if (sortBy === 'debt_asc' || sortBy === 'oldest_debt') list = list.filter((c) => debtOf(c) > 0);
    const time = (v) => (v ? new Date(v).getTime() : 0);
    return [...list].sort((a, b) => {
      if (!!a.is_deleted !== !!b.is_deleted) return a.is_deleted ? 1 : -1;
      if ((found.get(a.id) === 2) !== (found.get(b.id) === 2)) return found.get(a.id) === 2 ? -1 : 1;
      if (sortBy === 'debt_asc') return debtOf(a) - debtOf(b);
      if (sortBy === 'oldest_debt') return time(a.oldest_debt_at) - time(b.oldest_debt_at);
      if (sortBy === 'last_purchase') return time(b.last_purchase_at) - time(a.last_purchase_at);
      if (sortBy === 'most_purchase') return Number(b.total_purchases || 0) - Number(a.total_purchases || 0);
      if (sortBy === 'overdue') {
        if (!!a.overdue_debt !== !!b.overdue_debt) return a.overdue_debt ? -1 : 1;
        if (a.overdue_debt && b.overdue_debt) return new Date(a.nearest_due_date) - new Date(b.nearest_due_date);
        return new Date(b.created_at) - new Date(a.created_at);
      }
      if (sortBy === 'debt') return Number(b.current_debt || 0) - Number(a.current_debt || 0);
      if (sortBy === 'name') return a.full_name.localeCompare(b.full_name);
      // standart: oxirgi qo'shilganlar birinchi
      return new Date(b.created_at) - new Date(a.created_at);
    });
  }

  // (40) Ekrandagi (qidiruv/saralash qo'llangan) ro'yxatni chop etish / PDF.
  const SORT_LABELS = {
    recent: "Oxirgi qo'shilganlar", overdue: "Muddati o'tganlar avval", debt: "Eng ko'p qarz", debt_asc: 'Eng kam qarz',
    oldest_debt: 'Eng eski qarz', last_purchase: 'Eng oxirgi xarid qilganlar', most_purchase: "Eng ko'p xarid qilganlar",
    no_debt: "Faqat qarzi yo'qlar", name: 'Alifbo bo\'yicha',
  };
  function exportData() {
    const list = visibleCustomers().filter((c) => !c.is_deleted);
    let debt = 0; let bought = 0;
    const rows = list.map((c) => {
      debt += Number(c.current_debt || 0); bought += Number(c.total_purchases || 0);
      return [
        c.full_name, c.phone || '', money(c.current_debt) + (c.overdue_debt ? " (muddati o'tgan)" : ''),
        money(c.total_purchases), c.last_purchase_at ? shortDate(c.last_purchase_at) : '',
      ];
    });
    return {
      title: 'Mijozlar / Qarz daftari',
      subtitle: [SORT_LABELS[sortBy], search ? `Qidiruv: "${search}"` : ''].filter(Boolean).join(' • '),
      columns: [{ label: 'Ism' }, { label: 'Telefon' }, { label: 'Qarzi', align: 'right' }, { label: 'Jami xaridi', align: 'right' }, { label: 'Oxirgi xarid' }],
      rows,
      totals: ['Jami', '', money(debt), money(bought), ''],
    };
  }

  async function openViewSale(sale) {
    try {
      const d = await api.getSale(sale.id);
      // (40) Bu oyna mijoz tarixi ichida ochilgani uchun mijoz ismi
      // allaqachon ma'lum — chekda ko'rsatish uchun qo'shib qo'yamiz.
      setViewSaleModal({ ...d, sale: { ...d.sale, customer_name: detail?.customer?.full_name } });
    } catch (e) {
      alert(e.message || "Sotuv ma'lumotini olishda xatolik yuz berdi");
    }
  }

  async function handleRestore(c) {
    if (!confirm(`"${c.full_name}" mijozni qayta faollashtirasizmi?`)) return;
    try {
      await api.restoreCustomer(c.id);
      load();
    } catch (e) {
      alert(e.message || 'Tiklashda xatolik yuz berdi');
    }
  }

  // (yangi) "Qarzni yopish" oynasini ochish — sotuvning mahsulot
  // bandlarini (agar bo'lsa) yuklab olamiz, shunda har biri uchun
  // "qoldiqqa qaytarish" yoki "hisobdan chiqarish" tanlash mumkin.
  async function openCloseDebt(sale) {
    setCloseDebtBusy(false);
    setCloseDebtConditions({});
    setCloseDebtRefund({ naqd: '', karta: '' });
    setCloseDebtModal(sale);
    try {
      const { items } = await api.getSale(sale.id);
      setCloseDebtItems(items || []);
    } catch (e) {
      setCloseDebtItems([]);
    }
  }

  // (39) Server bilan bir xil formula — barcha mahsulot(lar) qaytarib
  // olinganda mijozga qaytarib berish kerak bo'lgan summani OLDINDAN
  // ko'rsatish uchun (chekning to'langan-qarz bo'lmagan qismi).
  function closeDebtRemainderNeedingRefund() {
    if (!closeDebtModal || closeDebtItems.length === 0) return 0;
    const totalAmount = Number(closeDebtModal.total_amount || 0);
    const debtRemaining = Number(closeDebtModal.debt_remaining ?? closeDebtModal.debt_amount ?? 0);
    return Math.round(Math.max(0, totalAmount - debtRemaining));
  }

  async function handleCloseDebt(e) {
    e.preventDefault();
    const remainder = closeDebtRemainderNeedingRefund();
    const refundNaqd = Number(closeDebtRefund.naqd) || 0;
    const refundKarta = Number(closeDebtRefund.karta) || 0;
    if (remainder > 0 && Math.abs(refundNaqd + refundKarta - remainder) > 1) {
      alert(`Mijozga qaytarilishi kerak bo'lgan summa (${money(remainder)}) bilan kiritilgan naqd+karta yig'indisi mos kelmayapti.`);
      return;
    }
    setCloseDebtBusy(true);
    try {
      await api.closeSaleDebt(closeDebtModal.id, { itemConditions: closeDebtConditions, refund: { naqd: refundNaqd, karta: refundKarta } });
      setCloseDebtModal(null);
      setCloseDebtItems([]);
      setCloseDebtConditions({});
      setCloseDebtRefund({ naqd: '', karta: '' });
      if (detail) await openDetail(detail.customer);
      load();
    } catch (err) {
      alert(err.message || "Qarzni yopishda xatolik yuz berdi");
    } finally {
      setCloseDebtBusy(false);
    }
  }

  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={xlHeadRef}>
        <h2 style={{ margin: 0 }}>Mijozlar / Qarz daftari</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ListExportButtons getData={exportData} />
          {canEditCustomer && <button className="btn" onClick={openCreate}>+ Yangi mijoz</button>}
        </div>
      <div className="xl-filters">
        <input
          className="xl-search"
          placeholder="Ism, telefon yoki qarz summasi bo'yicha qidirish..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={{ minWidth: 220 }}>
          <option value="recent">Saralash: Oxirgi qo'shilganlar</option>
          <option value="overdue">Saralash: Muddati o'tganlar avval</option>
          <option value="debt">Saralash: Eng ko'p qarz</option>
          <option value="debt_asc">Saralash: Eng kam qarz (faqat qarzdorlar)</option>
          <option value="oldest_debt">Saralash: Eng eski qarz (faqat qarzdorlar)</option>
          <option value="last_purchase">Saralash: Eng oxirgi xarid qilganlar</option>
          <option value="most_purchase">Saralash: Eng ko'p xarid qilganlar</option>
          <option value="no_debt">Ko'rsatish: Faqat qarzi yo'qlar</option>
          <option value="name">Saralash: Alifbo bo'yicha (A-Z)</option>
        </select>
      </div>
      </div>

      <CustomerTotals customers={customers} />


      <div className="card">
        <table className="stack-table xl-table">
          <thead><tr><th className="xl-grow">Ism</th><th>Telefon</th><th>Qarzi</th><th>Jami xaridi</th><th></th></tr></thead>
          <tbody>
            {visibleCustomers().map((c) => (
              <tr key={c.id} style={c.is_deleted ? { opacity: 0.5 } : undefined}>
                <td className="stack-title" style={{ cursor: 'pointer' }} onClick={() => openDetail(c)} title="Bosing — tarixni ochish">
                  {c.full_name}
                  {c.telegram_linked && <span className="badge blue" style={{ fontSize: 11, marginLeft: 6 }} title="Telegram botga ulangan">📱 Bot</span>}
                  {c.telegram_blocked && c.telegram_chat_id != null && <span className="badge red" style={{ fontSize: 11, marginLeft: 6 }} title="Mijoz botni o'chirgan yoki bloklagan — xabarlar bormaydi. /start bossa qayta ulanadi.">📵 Bot o'chirgan</span>}
                  {c.source === 'telegram' && <span className="badge" style={{ fontSize: 11, marginLeft: 6, background: '#ede9fe', color: '#6d28d9' }} title="Mijoz o'zi botga raqam yuborib qo'shilgan">🤖 botdan</span>}
                  {c.is_deleted && <span className="badge" style={{ fontSize: 10, marginLeft: 6 }}>O'chirilgan</span>}
                </td>
                <td data-label="Telefon">{c.phone}</td>
                <td data-label="Qarzi">
                  <span className={`badge ${c.current_debt > 0 ? 'red' : 'green'}`}>{som(c.current_debt)}</span>
                  {c.overdue_debt && <span className="badge red" style={{ marginLeft: 4 }} title="Qarz muddati o'tgan">⛔ Qora ro'yxat</span>}
                  {debtLimit(c)?.over > 0 && <span className="badge orange" style={{ marginLeft: 4 }}>⚠️ Limitdan oshgan</span>}
                  {c.debt_limit > 0 && <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 2 }}>limiti: {som(c.debt_limit)}</div>}
                  {sortBy === 'oldest_debt' && c.oldest_debt_at && (
                    <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 2 }}>qarz {shortDate(c.oldest_debt_at)} dan beri</div>
                  )}
                </td>
                <td data-label="Jami xaridi" style={{ whiteSpace: 'nowrap' }}>
                  {som(c.total_purchases)}
                  {c.last_purchase_at && (
                    <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 2 }}>oxirgi: {shortDate(c.last_purchase_at)}</div>
                  )}
                </td>
                <td className="actions-cell"><div className="actions-wrap">
                  <button className="btn secondary" onClick={() => openDetail(c)}>Tarix</button>
                  {!c.is_deleted && canEditCustomer && <button className="btn secondary" onClick={() => openEdit(c)}>Tahrirlash</button>}
                  {!c.is_deleted && canEditCustomer && c.telegram_linked && <button className="btn secondary" onClick={() => setBotMsgFor(c)} title="Mijozga bot orqali xabar, rasm yoki video">✉️ Botga xabar</button>}
                  {!c.is_deleted && canEditCustomer && c.telegram_linked && <button className="btn secondary" onClick={() => toggleShop(c)} title={c.shop_open ? 'Bosing: botdagi magazin shu mijozga yopiladi' : 'Bosing: botdagi magazin shu mijozga ochiladi'}>{c.shop_open ? '🛍 Magazin: ochiq' : '🔒 Magazin: yopiq'}</button>}
                  {c.is_deleted ? (
                    canCloseDebt && <button className="btn secondary" onClick={() => handleRestore(c)}>Tiklash</button>
                  ) : (
                    <>
                      {canPay && c.current_debt > 0 && <button className="btn" onClick={() => { setPayModal(c); setPayMethod('naqd'); }}>To'lov qabul qilish</button>}
                      {canOldDebt && <button className="btn secondary" onClick={() => { setRestored({}); setOldDebtModal(c); }}>Eski qarz qo'shish</button>}
                      {canCloseDebt && <button
                        className="btn danger"
                        onClick={async () => {
                          if (!confirm(`"${c.full_name}" mijozni faol ro'yxatdan olib tashlaysizmi? (Qarzi bo'lsa avval yopilishi kerak; sotuv tarixi baribir saqlanib qoladi, ro'yxatda xiraroq ko'rinib turadi)`)) return;
                          try {
                            await api.deleteCustomer(c.id);
                            load();
                          } catch (e) {
                            alert(e.message || 'O\'chirishda xatolik yuz berdi');
                          }
                        }}
                      >
                        O'chirish
                      </button>}
                    </>
                  )}
                </div></td>
              </tr>
            ))}
            {customers.length === 0 && <tr><td colSpan={5} style={{ color: 'var(--text-dim)' }}>Mijozlar yo'q</td></tr>}
            {customers.length > 0 && visibleCustomers().length === 0 && (
              <tr><td colSpan={5} style={{ color: 'var(--text-dim)' }}>Qidiruvga mos mijoz topilmadi</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {botMsgFor && <BotMessageModal customer={botMsgFor} onClose={() => setBotMsgFor(null)} />}

      {modalOpen && (
        <div className="modal-overlay">
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
            <h3 style={{ marginTop: 0 }}>{editing ? 'Mijozni tahrirlash' : 'Yangi mijoz'}</h3>
            {restored.form && <div style={DRAFT_BANNER_STYLE}>↩ Tugallanmagan ish — yozganlaringiz saqlangan, davom eting.</div>}
            <div className="form-row"><label>Ism familiya *</label><input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
            <div className="form-row"><label>Telefon</label><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+998 90 123 45 67" /></div>
            {phoneInfo && (
              <div style={{ marginTop: -4, marginBottom: 10, padding: '8px 10px', borderRadius: 8, fontWeight: 700, fontSize: 14,
                background: phoneInfo.kind === 'error' ? '#fee2e2' : '#ede9fe', color: phoneInfo.kind === 'error' ? '#b91c1c' : '#5b21b6' }}>
                {phoneInfo.text}
              </div>
            )}
            <div className="form-row"><label>Qarz limiti (so'm)</label><MoneyInput value={form.debt_limit || ''} placeholder="bo'sh bo'lsa, limitsiz" onFocus={(e) => e.target.select()} onChange={(v) => setForm({ ...form, debt_limit: v })} /></div>
            <div className="form-row"><label>Izoh</label><textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} rows={3} /></div>
            <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 10 }}>
              Telefon raqam yozilsa, mijoz Telegram botga o'z raqamini yuborganda shu yozuvga avtomatik ulanadi.
            </div>
            {editing && editing.telegram_linked && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
                <span className="badge blue">📱 Telegram botga ulangan</span>
                <button type="button" className="btn secondary" onClick={handleUnlinkTelegram}>Botdan uzish</button>
              </div>
            )}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={closeCustomerForm}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }} disabled={!!(phoneInfo && phoneInfo.kind === 'error')}>Saqlash</button>
            </div>
          </form>
        </div>
      )}

      {payModal && (
        <div className="modal-overlay" onClick={() => setPayModal(null)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handlePay}>
            <h3 style={{ marginTop: 0 }}>{payModal.full_name} — to'lov qabul qilish</h3>
            <div className="form-row"><label>Qarzi: {money(payModal.current_debt)}</label></div>
            <div className="form-row">
              <label>To'lov summasi</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <MoneyInput required style={{ flex: 1 }} value={payAmount} onFocus={(e) => e.target.select()} onChange={(v) => setPayAmount(v)} />
                <button type="button" className="btn secondary" onClick={() => setPayAmount(String(payModal.current_debt))}>Jami (to'liq)</button>
              </div>
            </div>
            <PayPicker label="Qanday to'landi?" value={payMethod} onChange={setPayMethod} only={['naqd', 'karta']} wallets={wallets} hints={false} />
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
            <h3 style={{ marginTop: 0 }}>{oldDebtModal.full_name} — eski qarz qo'shish</h3>
            {restored.oldDebt && <div style={DRAFT_BANNER_STYLE}>↩ Tugallanmagan ish — yozganlaringiz saqlangan, davom eting.</div>}
            <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 10 }}>
              Bu ilovadan oldingi (mahsulot bog'lanmagan) qarzlar uchun. Tan narxi noma'lum bo'lgani uchun bu qarzning foydasi hisobotlarga qo'shilmaydi — faqat qarz sifatida kuzatiladi.
            </div>
            <div className="form-row">
              <label>Qarz summasi *</label>
              <MoneyInput required value={oldDebtAmount} onFocus={(e) => e.target.select()} onChange={(v) => setOldDebtAmount(v)} />
            </div>
            <div className="form-row">
              <label>Qarz qachondan boshlangan?</label>
              <input type="date" value={oldDebtDate} disabled={!canBackdate} onChange={(e) => setOldDebtDate(e.target.value)} />
              {!canBackdate && <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>Boshqa sana tanlashga ruxsatingiz yo'q — bugungi sana bilan yoziladi.</div>}
            </div>
            <div className="form-row">
              <label>To'lov muddati (ixtiyoriy)</label>
              <DueDatePicker value={oldDebtDueDate} onChange={setOldDebtDueDate} />
            </div>
            <div className="form-row">
              <label>Izoh (ixtiyoriy)</label>
              <input value={oldDebtNote} onChange={(e) => setOldDebtNote(e.target.value)} placeholder="Masalan: ilovadan oldingi qarz" />
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={closeOldDebt}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }}>Qo'shish</button>
            </div>
          </form>
        </div>
      )}

      {detail && (
        <div className="modal-overlay" onClick={() => setDetail(null)}>
          <div className="modal hist-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>{detail.customer.full_name} — xaridlar tarixi</h3>
            {detail.archived > 0 && <button type="button" className="btn secondary" style={{ marginBottom: 12 }} onClick={() => api.getCustomer(detail.customer.id, true).then(setDetail).catch((e) => alert(e.message))}>📚 O'tgan yillardagi {detail.archived} ta chekni ham ko'rsatish</button>}
            <table className="xl-table xl-flat hist-table">
              <thead><tr><th>Sana</th><th>Jami</th><th>To'langan</th><th>Qarz qoldig'i</th><th>Muddat</th><th></th></tr></thead>
              <tbody>
                {detail.sales.map((s) => {
                  const remaining = Number(s.debt_remaining ?? s.debt_amount ?? 0);
                  const status = dueDateStatus(s, remaining);
                  return (
                    <tr key={s.id}>
                      <td>
                        <span className="hist-date">{new Date(s.created_at).toLocaleDateString('uz-UZ')}</span>
                        {!s.is_manual_debt && <span className="hist-chek">Chek #{s.id}</span>}
                        {s.fully_returned && <span className="ret-mark is-full" title="To'liq qaytarilgan">↩</span>}
                        {!s.fully_returned && Array.isArray(s.return_history) && s.return_history.length > 0 && <span className="ret-mark is-part" title="Qisman qaytarilgan">↩</span>}
                      </td>
                      <td data-label="Jami" className="xl-r">{som(s.total_amount)}</td>
                      <td data-label="To'langan" className="xl-r">{som(s.paid_amount)}</td>
                      <td data-label="Qarz" className="xl-r">{som(remaining)}</td>
                      <td>
                        {remaining > 0 ? (
                          <div className="hist-due">
                            {canEditCustomer
                              ? <DueDatePicker value={s.due_date ? s.due_date.slice(0, 10) : ''} onChange={(v) => handleSetDueDate(s, v)} />
                              : (s.due_date ? new Date(s.due_date).toLocaleDateString('uz-UZ') : '—')}
                            {status === 'overdue' && <span className="badge red" style={{ fontSize: 10 }}>Muddati o'tgan!</span>}
                            {status === 'soon' && <span className="badge orange" style={{ fontSize: 10 }}>Tez orada</span>}
                          </div>
                        ) : (
                          s.due_date ? new Date(s.due_date).toLocaleDateString('uz-UZ') : '—'
                        )}
                      </td>
                      <td className="hist-acts">
                       <div>
                        {s.is_manual_debt && <span className="badge" style={{ fontSize: 12 }}>Eski qarz</span>}
                        {/* (2026-12-08) Xato kiritilgan eski qarz — hech narsa to'lanmagan bo'lsa o'chirish mumkin. */}
                        {s.is_manual_debt && canOldDebt && Number(s.debt_remaining ?? s.debt_amount ?? 0) >= Number(s.total_amount || 0) - 0.5 && !s.debt_closed_at && (
                          <button className="btn secondary" style={{ fontSize: 12, padding: '4px 8px', color: 'var(--red)' }} onClick={() => handleDeleteOldDebt(s)}>
                            🗑 Xato — o'chirish
                          </button>
                        )}
                        {!s.is_manual_debt && (
                          <button className="btn secondary" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => openViewSale(s)}>
                            Ko'rish
                          </button>
                        )}
                        {canCloseDebt && remaining > 0 && (
                          <button className="btn secondary" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => openCloseDebt(s)}>
                            Qarzni yopish
                          </button>
                        )}
                        {remaining <= 0 && s.debt_resolution && !s.fully_returned && !(s.return_history || []).length && (
                          <span className="badge" style={{ fontSize: 10 }}>{RESOLUTION_LABELS[s.debt_resolution] || s.debt_resolution}</span>
                        )}
                       </div>
                      </td>
                    </tr>
                  );
                })}
                {detail.sales.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-dim)' }}>Xaridlar yo'q</td></tr>}
              </tbody>
            </table>
            <h4>To'lovlar</h4>
            <table className="xl-table xl-flat">
              <thead><tr><th>Sana</th><th>Summa</th></tr></thead>
              <tbody>
                {detail.payments.map((p) => (
                  <tr key={p.id}><td>{new Date(p.created_at).toLocaleDateString('uz-UZ')}</td><td>{som(p.amount)}</td></tr>
                ))}
                {detail.payments.length === 0 && <tr><td colSpan={2} style={{ color: 'var(--text-dim)' }}>To'lovlar yo'q</td></tr>}
              </tbody>
            </table>
            <button className="btn secondary" style={{ width: '100%', marginTop: 10 }} onClick={() => setDetail(null)}>Yopish</button>
          </div>
        </div>
      )}

      {closeDebtModal && (
        <div className="modal-overlay" onClick={() => !closeDebtBusy && setCloseDebtModal(null)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleCloseDebt}>
            <h3 style={{ marginTop: 0 }}>Qarzni yopish</h3>
            <div className="form-row">
              <label>
                {new Date(closeDebtModal.created_at).toLocaleDateString('uz-UZ')} sanadagi xarid — qarz qoldig'i: {money(closeDebtModal.debt_remaining ?? closeDebtModal.debt_amount)}
              </label>
            </div>

            {closeDebtItems.length > 0 ? (
              <>
                <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 8 }}>
                  Mijoz to'lamagan mahsulot(lar) uchun har birini qayerga qo'yishni tanlang: yaroqli bo'lsa qoldiqqa qaytariladi, yaroqsiz/yo'q bo'lsa hisobdan chiqariladi (zarar sifatida qayd etiladi).
                </div>
                {closeDebtItems.map((it) => (
                  <div className="form-row" key={it.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span>{it.product_name} × {it.display_quantity ?? it.quantity} {it.display_unit || ''}</span>
                    <select
                      value={closeDebtConditions[it.id] || 'sellable'}
                      onChange={(e) => setCloseDebtConditions({ ...closeDebtConditions, [it.id]: e.target.value })}
                    >
                      <option value="sellable">Qoldiqqa qaytarish</option>
                      <option value="defective">Hisobdan chiqarish (zarar)</option>
                    </select>
                  </div>
                ))}
                {closeDebtRemainderNeedingRefund() > 0 && (
                  <div className="card" style={{ background: 'var(--panel-light)', padding: 12, marginTop: 10 }}>
                    <div style={{ fontSize: 13, color: 'var(--red)', marginBottom: 8 }}>
                      Mijoz bu xarid uchun allaqachon <strong>{money(closeDebtRemainderNeedingRefund())}</strong> to'lagan — mahsulot(lar) qaytarib olinayotgani uchun buni qanday qaytarib berganingizni kiriting:
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <div className="form-row" style={{ marginBottom: 0, flex: 1 }}>
                        <label>💵 Naqd</label>
                        <MoneyInput
                          value={closeDebtRefund.naqd}
                          onFocus={(e) => e.target.select()}
                          onChange={(v) => setCloseDebtRefund({ ...closeDebtRefund, naqd: v })}
                        />
                      </div>
                      <div className="form-row" style={{ marginBottom: 0, flex: 1 }}>
                        <label>💳 Karta</label>
                        <MoneyInput
                          value={closeDebtRefund.karta}
                          onFocus={(e) => e.target.select()}
                          onChange={(v) => setCloseDebtRefund({ ...closeDebtRefund, karta: v })}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn secondary"
                      style={{ marginTop: 8, fontSize: 12, padding: '4px 8px' }}
                      onClick={() => setCloseDebtRefund({ naqd: String(closeDebtRemainderNeedingRefund()), karta: '0' })}
                    >
                      Hammasini naqd qaytardim
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 10 }}>
                Bu qo'lda kiritilgan eski qarz (mahsulot bog'lanmagan). Uni yopish shu qarzni kechirish (hisobdan chiqarish) degani bo'ladi.
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={closeDebtBusy} onClick={() => setCloseDebtModal(null)}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }} disabled={closeDebtBusy}>Tasdiqlash</button>
            </div>
          </form>
        </div>
      )}

      {viewSaleModal && (
        <div className="modal-overlay" onClick={() => setViewSaleModal(null)}>
          <div className="modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Chek #{viewSaleModal.sale.id}</h3>
            <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 12 }}>
              {new Date(viewSaleModal.sale.created_at).toLocaleString('uz-UZ')}
            </div>
            <SaleDeliveryInfo sale={viewSaleModal.sale} />
            <table className="xl-table xl-flat">
              <thead><tr><th>Mahsulot</th><th>Brend</th><th>Miqdor</th><th>Narx</th><th>Summa</th></tr></thead>
              <tbody>
                {viewSaleModal.items.map((it) => (
                  <tr key={it.id}>
                    <td>{saleItemName(it)}</td>
                    <td>{it.brand || '-'}</td>
                    <td>{it.display_quantity ?? it.quantity} {it.display_unit || ''}</td>
                    <td>{som(it.display_unit_price ?? it.unit_price)}</td>
                    <td>{som(it.total_price)}</td>
                  </tr>
                ))}
                <ReturnedRows sale={viewSaleModal.sale} brand />
                {viewSaleModal.items.length === 0 && (!viewSaleModal.sale?.return_history || !viewSaleModal.sale.return_history.length) && <tr><td colSpan={5} style={{ color: 'var(--text-dim)', fontWeight: 700 }}>{viewSaleModal.sale?.is_manual_debt ? "Mahsulot yo'q (qo'lda kiritilgan qarz)" : "↩️ Barcha mahsulotlar qaytarilgan"}</td></tr>}
              </tbody>
            </table>
            <div className="card" style={{ background: 'var(--panel-light)', padding: 12, margin: '12px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                <span>Oraliq summa</span><span>{money(viewSaleModal.sale.subtotal_amount)}</span>
              </div>
              {Number(viewSaleModal.sale.discount_amount) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4, color: 'var(--red)' }}>
                  <span>Chegirma</span><span>-{money(viewSaleModal.sale.discount_amount)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, marginBottom: 8 }}>
                <span>Jami</span><span>{money(viewSaleModal.sale.total_amount)}</span>
              </div>
              {paymentLines(viewSaleModal.sale, money).map((l) => (
                <div key={l.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: l.danger ? 'var(--red)' : undefined }}>
                  <span>{l.icon} {l.label}</span><span>{l.value}</span>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn secondary"
                style={{ flex: 1 }}
                onClick={() => printReceipt(buildSaleReceiptData(viewSaleModal.sale, viewSaleModal.items, { customerName: viewSaleModal.sale.customer_name }))}
              >
                🖨️ Chop etish
              </button>
              <button
                type="button"
                className="btn secondary"
                style={{ flex: 1 }}
                onClick={() => downloadReceiptPdf(buildSaleReceiptData(viewSaleModal.sale, viewSaleModal.items, { customerName: viewSaleModal.sale.customer_name }), `chek-${viewSaleModal.sale.id}.pdf`)}
              >
                ⬇️ PDF yuklab olish
              </button>
            </div>
            <button className="btn secondary" style={{ width: '100%', marginTop: 8 }} onClick={() => setViewSaleModal(null)}>Yopish</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Sahifa tepasidagi jami ko'rsatkichlar. Raqamlar ro'yxatdagi har bir
// mijozning o'z qarzi va xaridi yig'indisi — shuning uchun to'lov yoki
// qaytarish bo'lganda ular ham avtomatik, aynan shu miqdorda o'zgaradi.
function CustomerTotals({ customers }) {
  const totalDebt = customers.reduce((s, c) => s + Number(c.current_debt || 0), 0);
  const totalPurchases = customers.reduce((s, c) => s + Number(c.total_purchases || 0), 0);
  const debtors = customers.filter((c) => Number(c.current_debt || 0) > 0).length;
  const overdue = customers.filter((c) => c.overdue_debt).length;
  const linked = customers.filter((c) => c.telegram_linked).length;
  const active = customers.filter((c) => !c.is_deleted).length;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 12 }}>
      <div className="stat-card">
        <div className="label">Jami qarz</div>
        <div className="value" style={{ color: totalDebt > 0 ? 'var(--red)' : 'var(--green)' }}>{money(totalDebt)}</div>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginTop: 4 }}>
          {debtors} ta qarzdor{overdue > 0 ? ` · ${overdue} tasining muddati o'tgan` : ''}
        </div>
      </div>
      <div className="stat-card">
        <div className="label">Jami xarid (butun davr)</div>
        <div className="value">{money(totalPurchases)}</div>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginTop: 4 }}>Qaytarilganlar ayirilgan holda</div>
      </div>
      <div className="stat-card">
        <div className="label">Mijozlar</div>
        <div className="value">{active} ta</div>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginTop: 4 }}>📱 Botga ulangan: {linked} ta</div>
      </div>
    </div>
  );
}
