import { confirmDebt, debtLimit } from '../lib/limits.js';
import { qrPayload, qrSum, savedLooks, useWallets, walletIcon, walletStyle, payTypeName } from '../lib/wallets.js';
import ScanButton from '../components/ScanCam.jsx';
import { BatchAsk } from '../components/BatchEnded.jsx';
import { branchKey } from '../lib/branch.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { findPeople } from '../lib/personSearch.js';
import { printReceipt, downloadReceiptPdf, buildDraftData, buildSaleReceiptData, parseSaleBarcode, buildCostCode } from '../lib/receipt.js';
import MoneyInput from '../components/MoneyInput.jsx';
import { useLocations, stockAt } from '../components/Locations.jsx';
import AllCheks from '../components/AllCheks.jsx';
import HolidayStrip, { useHoliday } from '../components/HolidayStrip.jsx';
import WeatherStrip from '../components/WeatherStrip.jsx';
import SaleMoveModal from '../components/SaleMoveModal.jsx';
import SettleDeliveryModal from '../components/SettleDeliveryModal.jsx';
import { usePartTypes, PartTypeFilter } from '../lib/partTypes.jsx';
import { saleItemName, saleBrand } from '../lib/salePayment.js';
import { useOem } from '../lib/oem.js';
import { useAuth } from '../AuthContext.jsx';
import { productWarranty } from '../components/WarrantyInput.jsx';
import { BigClock } from '../components/Clock.jsx';
import { uiZoom } from '../lib/theme.js';
import WalletLogo from '../components/WalletLogo.jsx';
import QuickLogout from '../components/QuickLogout.jsx';
import { useShopInfo } from '../lib/shopInfo.js';
import { PayChoiceBadge } from '../components/PaymentAlerts.jsx';
import { playSound } from '../lib/sound.js';
import { isOnline, onNetChange } from '../lib/net.js';
import { COPY_FRESH, copyAge, createOfflineSale, newUid, parseOfflineBarcode, findLocalOffline, quickByBarcode } from '../lib/offlineSales.js';
import { useOfflineQueue } from '../components/OfflineBar.jsx';
import { som } from '../lib/som.js';
import { useMarkup, minMarkupPercent } from '../lib/markup.js';

// Qurilmaning o'z (Toshkent) vaqti bo'yicha YYYY-MM-DD.
function localDayStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const PAYMENT_LABELS = { naqd: '💵 Naqd', karta: '💳 Karta', aralash: '🔀 Aralash', qarz: '📒 Qarz' };

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

// (1) Qo'lda sana kiritish (kalendar) noqulay/xatoga moyil bo'lgani uchun
// eng ko'p ishlatiladigan muddatlarni bitta bosish bilan tanlash imkonini
// beramiz — aniq sana kerak bo'lsa, pastdagi kalendar ham qoladi.
function daysFromToday(days) {
  // (2026-12-20) Mahalliy (Toshkent) sana — tun yarmidan keyin UTC bir kun orqada edi.
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// (3/c) Kasr miqdorda sotilishi mumkin bo'lgan birliklar (masalan 1.5 kg) —
// "dona" va "butun" (dual_mode'dagi whole rejimi) har doim butun son.
const DECIMAL_UNITS = ['kg', 'gramm', 'metr', 'litr'];
function isDecimalLine(it) {
  return it.mode !== 'whole' && DECIMAL_UNITS.includes(it.unit);
}

// (3/c) Eski saqlangan savatlarda (localStorage) yangi maydonlar
// (line_id/mode/unit) umuman bo'lmasligi mumkin — shuning uchun har bir
// qatorni yuklashda to'ldirib olamiz, aks holda React key va +/- tugmalari
// ishlamay qoladi.
function normalizeCartItem(it) {
  return {
    ...it,
    line_id: it.line_id || Math.random().toString(36).slice(2),
    mode: it.mode || null,
    unit: it.unit || 'dona',
    whole_size: it.whole_size || null,
  };
}
function normalizeCarts(state) {
  if (!state || !Array.isArray(state.carts)) return state;
  return { ...state, carts: state.carts.map((c) => ({ ...c, cart: (c.cart || []).map(normalizeCartItem) })) };
}

const CARTS_STORAGE_KEY = branchKey('gm0064_pos_carts_v2');
const LEGACY_CART_STORAGE_KEY = branchKey('gm0064_pos_cart_v1');
// (36) Bir vaqtda ochiq bo'lishi mumkin bo'lgan savatlar soni chegarasi.
const MAX_CARTS = 5;

function makeEmptyCart(label) {
  return {
    uid: Math.random().toString(36).slice(2),
    label,
    cart: [],
    customerId: '',
    customerSearch: '',
    discountType: 'none',
    discountValue: '',
    debtPaidNaqd: '',
    debtPaidKarta: '',
    // (1) Qarzga sotishda to'lov muddati (ixtiyoriy, "YYYY-MM-DD").
    debtDueDate: '',
    mixedOpen: false,
    mixedNaqd: '',
    mixedKarta: '',
  };
}

// (36) Avval saqlangan ko'p-savat holatini tiklaymiz; agar hali eski
// (bitta savat) formatida saqlangan bo'lsa, o'shani birinchi savat
// sifatida o'qib olamiz — hech qanday joriy savat mazmuni yo'qolmasin.
function loadSavedCarts() {
  try {
    const raw = localStorage.getItem(CARTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.carts) && parsed.carts.length > 0) return parsed;
    }
  } catch {
    // e'tiborsiz qoldiramiz
  }
  try {
    const legacyRaw = localStorage.getItem(LEGACY_CART_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      const migrated = {
        ...makeEmptyCart('Savat 1'),
        cart: legacy.cart || [],
        customerId: legacy.customerId || '',
        customerSearch: legacy.customerSearch || '',
        discountType: legacy.discountType || 'none',
        discountValue: legacy.discountValue || '',
        debtPaidNaqd: legacy.debtPaidNaqd || '',
        debtPaidKarta: legacy.debtPaidKarta || '',
        debtDueDate: legacy.debtDueDate || '',
        mixedOpen: legacy.mixedOpen || false,
        mixedNaqd: legacy.mixedNaqd || '',
        mixedKarta: legacy.mixedKarta || '',
      };
      return { carts: [migrated], activeIndex: 0 };
    }
  } catch {
    // e'tiborsiz qoldiramiz
  }
  return null;
}

function saveCarts(state) {
  try {
    localStorage.setItem(CARTS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // localStorage ishlamasa ham, ilova ishlashda davom etaveradi
  }
}

// (2026-12-24) Savat qatorida do'konda nechta borligi.
const CartLeft = ({ it }) => (Number(it.max) >= 0 ? <span className="cart-left">Qoldiq: {Math.round(Number(it.max) * 1000) / 1000}</span> : null);

export default function Pos() {
  const saved = useMemo(() => normalizeCarts(loadSavedCarts()), []);
  const navigate = useNavigate();
  const shop = useShopInfo(); // (2026-12-18) kassa tepasida do'kon nomi
  // (35) Xodim ruxsatlari: chegirma, nasiya, yangi mijoz, qaytarish.
  const { can, user } = useAuth();
  const shopTitle = [shop.name, user?.multi_branch && user?.filial?.name].filter(Boolean).join(' · ');
  const canDiscount = can('chegirma');
  const canNasiya = can('nasiya');
  const canAddCustomer = can('mijoz_tahrir');
  const [bayram, tabrik] = useHoliday();
  const canOpenSale = can('qaytarish') || can('hisobot');
  // Joylar: kassa FAQAT do'kon qoldig'idan sotadi — ro'yxatda ham shu
  // qoldiq ko'rsatiladi (omborda bori alohida eslatiladi).
  const { locations, saleLocationId } = useLocations();
  const shopQty = (p) => (saleLocationId != null && p?.stock ? stockAt(p, saleLocationId) : Number(p?.quantity || 0));
  // Razborka: komplekt qismini do'konda o'zi bo'lmasa ham sotsa bo'ladi —
  // sotuvda komplekt avtomatik ochiladi (server kit_sellable_qty beradi).
  // Komplekt — qolgan o'ng+chapdan ham yig'iladi; kombo — ichidagi mollar yetgancha.
  const sellQty = (p) => (p?.kit_sellable_qty != null ? Number(p.kit_sellable_qty) : shopQty(p));
  const otherStockText = (p) => locations
    .filter((l) => Number(l.id) !== Number(saleLocationId) && stockAt(p, l.id) > 0)
    .map((l) => `${l.name}da ${Math.round(stockAt(p, l.id) * 1000) / 1000}`)
    .join(', ');
  // Bugungi cheklar — kassa qidiruv ostidagi tugma bilan oynada ochiladi (qaytarish uchun tez topish).
  const [todaySales, setTodaySales] = useState([]);
  const [showTodaySales, setShowTodaySales] = useState(false);
  const [allCheks, setAllCheks] = useState(false); // «Qaytarish»: hamma cheklar
  const [moveSale, setMoveSale] = useState(null); // (2026-12-24) chekni mijozga o'tkazish
  function loadTodaySales() {
    const day = localDayStr();
    api.listSales(day, day).then(setTodaySales).catch(() => {});
    api.listPendingSales().then(setPendingSales).catch(() => {});
  }
  // (Dastavka) Jo'natilgan, lekin to'lovi hali belgilanmagan sotuvlar.
  const [pendingSales, setPendingSales] = useState([]);
  const [settleSale, setSettleSale] = useState(null);
  // (2026-12-15) Offline rejim: yuborilmagan cheklar "Bugungi cheklar"da ham turadi.
  const { queue: offlineQueue } = useOfflineQueue();
  // Chek yozilayotgan payt — tugmalar va skaner kutib turadi.
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  // Savatning shu holati uchun chek belgisi: javob kelmay qayta bosilsa ham
  // server bitta chek yozadi. Savat o'zgarsa — belgi ham yangilanadi.
  const saleUidRef = useRef({ key: '', uid: '' });

  const [search, setSearch] = useState('');
  const [products, setProducts] = useState([]);
  const brandById = (id) => products.find((p) => p.id == id)?.brand || '';
  // O'ng/chap komplekt qatoridagi tugmada bor — alohida qator qilib takrorlanmaydi.
  const smallKits = new Set(products.filter((p) => p.is_kit && (p.kit_parts_info || []).length <= 3).map((p) => p.id));
  // (2026-12-21) Savatdagi har qator yonida tan narx yashirin kodda (etiketkadagidek,
  // masalan 00130JAD). Kod bir marta yasalib eslab qolinadi — har chizilishda harflar
  // o'zgarib turmasin.
  const costCodeCache = useRef(new Map());
  function cartCostCode(productId) {
    const key = String(productId);
    if (costCodeCache.current.has(key)) return costCodeCache.current.get(key);
    const p = products.find((x) => String(x.id) === key);
    if (!p) return '';
    const code = p.tn_kod ?? buildCostCode(p); // tannarxni ko'rmaydigan xodimga tayyor kod serverdan keladi
    costCodeCache.current.set(key, code);
    return code;
  }
  // (2026-12-21) Arzonga sotilayotgan qator: ustama (tan narx ustiga) Sozlamalar →
  // Foyda foizi'dagi «narx past» chegarasidan kam bo'lsa — faqat ogohlantirish, sotish to'xtamaydi. Umumiy chegirma ham
  // hisobga olinadi. Foizi yozilmaydi — ekranni mijoz ham ko'rishi mumkin.
  const markupCfg = useMarkup();
  function isLowPrice(it) {
    if (!seesCost) return !!flagOf(it)?.low;
    const p = products.find((x) => String(x.id) === String(it.product_id));
    const base = Math.round(Number(p?.cost_next ?? p?.costPrice ?? 0) || 0);
    if (!(base > 0)) return false;
    const min = minMarkupPercent(markupCfg, base); // oraliq 1 birlik tan narxi bo'yicha
    if (min === null) return false;
    const cost = base * (it.mode === 'whole' ? Number(it.whole_size) || 1 : 1);
    const net = Number(it.unit_price) * (subtotal > 0 ? 1 - discountAmount / subtotal : 1);
    return net < cost * (1 + min / 100) - 0.5;
  }
  // (2026-12-22) Tan narxidan ham past (masalan 130 000 o'rniga 130 yozilgan) —
  // sotishdan oldin so'raladi. Tan narxning o'zi aytilmaydi.
  function isBelowCost(it) {
    if (!seesCost) return !!flagOf(it)?.below;
    const p = products.find((x) => String(x.id) === String(it.product_id));
    const base = Number(p?.cost_next ?? p?.costPrice ?? 0) || 0;
    if (!(base > 0)) return false;
    const cost = base * (it.mode === 'whole' ? Number(it.whole_size) || 1 : 1);
    return Number(it.unit_price) * (subtotal > 0 ? 1 - discountAmount / subtotal : 1) < cost - 0.5;
  }
  // Turi bo'yicha filtr (GM / OEM XITOY / B/U).
  const partTypes = usePartTypes();
  const oem = useOem();
  const [typeFilter, setTypeFilter] = useState('');
  const [carts, setCarts] = useState(saved?.carts?.length ? saved.carts : [makeEmptyCart('Savat 1')]);
  const [activeIndex, setActiveIndex] = useState(
    saved && Number.isInteger(saved.activeIndex) && saved.activeIndex < (saved.carts || []).length ? saved.activeIndex : 0
  );
  const [customers, setCustomers] = useState([]);
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddForm, setQuickAddForm] = useState({ full_name: '', phone: '' });
  const [message, setMessage] = useState('');
  // { id, field: 'price' | 'warranty' } | null
  const [editingField, setEditingField] = useState(null);
  // (2026-09-21) Kasr miqdor (masalan 0.2 litr) yozayotganda maydon
  // qiymati har bosilgan tugmadan keyin darhol "yaxlitlangan" songa
  // aylanib qolsa, "0" -> "0." -> "0.2" deb yozish imkonsiz bo'lib
  // qoladi (chunki har safar "0.01"ga tekislanib, keyingi belgi
  // shunga qo'shilib ketaveradi). Shuning uchun yozayotganda FAQAT
  // shu qatorning "qoralama" matnini ko'rsatamiz, haqiqiy miqdor esa
  // faqat maydondan chiqilganda (blur) yakuniy hisoblanadi.
  const [qtyDrafts, setQtyDrafts] = useState({});

  function handleQtyDraftChange(lineId, raw) {
    const normalized = raw.replace(',', '.');
    setQtyDrafts((d) => ({ ...d, [lineId]: normalized }));
    // Yozish jarayonida ham savat jami darhol yangilanib tursin —
    // lekin bu yerda ELCHIQTAN kam bo'lsa ham majburiy ko'tarilmaydi
    // (faqat blur bo'lganda minimal qiymatga tekislanadi).
    const val = Number(normalized);
    if (Number.isFinite(val) && val >= 0) {
      updateActiveCart((c) => ({
        cart: c.cart.map((it) => (it.line_id === lineId ? { ...it, quantity: val } : it)),
      }));
    }
  }

  function commitQtyDraft(lineId) {
    setQtyDrafts((d) => {
      if (!(lineId in d)) return d;
      const rest = { ...d };
      delete rest[lineId];
      return rest;
    });
    // Blur bo'lganda haqiqiy minimal qiymatga tekislaymiz.
    updateQty(lineId, cart.find((it) => it.line_id === lineId)?.quantity);
  }
  const customerBoxRef = useRef(null);
  const searchRef = useRef(null);
  // (2026-12-16) Telefon/planshetda (Telegram ilovasi ichida ham) skaner
  // raqamlari faqat kursor biror yozuv maydonida turganda keladi. Shuning
  // uchun ko'rinmas "skaner maydoni" bor: hech narsa yozilmayotgan payt
  // kursor o'zi shu yerda turadi (ekran klaviaturasi ochilmaydi).
  const scanFieldRef = useRef(null);
  const [touchScan] = useState(() => {
    try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; }
  });
  function focusForScan() {
    const el = touchScan ? scanFieldRef.current : searchRef.current;
    el?.focus(touchScan ? { preventScroll: true } : undefined);
  }
  // (29/40) Har bir tugallangan sotuvdan keyin chek — mijozga chop etib
  // berish yoki PDF qilib yuklab olish uchun.
  const [lastReceipt, setLastReceipt] = useState(null);

  // (Chek oynasi) Klaviatura va sensorli ekran bilan tez ishlash:
  //   "+" (raqamli klaviaturadagi yoki oddiy) — chekni chop etadi va oynani yopadi;
  //   Enter yoki Esc — chop etmasdan yopadi.
  // Chrome "--kiosk-printing" bilan ochilgan bo'lsa, chek hech qanday
  // oynasiz to'g'ridan-to'g'ri printerga ketadi.
  const wallets = useWallets();
  const looks = savedLooks(); // naqd va karta tugmasining rasmi; useWallets yangilanganda qayta o'qiladi
  const payPics = !!(looks.naqd?.image || looks.karta?.image || wallets.some((w) => w.image)); // Paynet Xolis, Uzum Bank...
  function lastReceiptData(r) {
    // (2026-12-09) Yangi chekda ham kim sotgani yoziladi.
    return buildSaleReceiptData(r.sale, r.items, { customerName: r.customerName, sellerName: r.sellerName || user?.full_name });
  }
  function printLastReceiptAndClose() {
    if (!lastReceipt) return;
    printReceipt(lastReceiptData(lastReceipt));
    setLastReceipt(null);
    setTimeout(focusForScan, 50);
  }
  // Bugungi cheklardan birini qayta chop etish (xaridor yana so'rasa).
  async function reprintSale(s) {
    try {
      const d = await api.getSale(s.id);
      printReceipt(buildSaleReceiptData(d.sale, d.items, { customerName: s.customer_name || d.sale?.customer_name, sellerName: d.sale?.seller_name || s.seller_name }));
    } catch (e) {
      setMessage('❌ ' + (e.message || "Chekni ochib bo'lmadi"));
    }
  }
  function closeLastReceipt() {
    setLastReceipt(null);
    setTimeout(focusForScan, 50);
  }
  // (2026-12-20) OfflineBar'ga kassa sahifasi ochilgani/yopilgani haqida xabar.
  useEffect(() => {
    window.dispatchEvent(new Event('posway-netslot'));
    return () => { setTimeout(() => window.dispatchEvent(new Event('posway-netslot')), 0); };
  }, []);
  useEffect(() => {
    if (!lastReceipt) return undefined;
    // Oyna ochilishi bilan fokusni har qanday maydondan olib qo'yamiz —
    // aks holda "+" belgisi biror input ichiga yozilib qolishi mumkin.
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    function onKey(e) {
      if (e.target.closest?.('.batch-ask') && e.key !== 'Escape') return; // narx yozilmoqda
      if (e.code === 'NumpadAdd' || e.key === '+') {
        e.preventDefault();
        e.stopPropagation();
        printLastReceiptAndClose();
      } else if (e.key === 'Enter' || e.code === 'NumpadEnter' || e.key === 'Escape') {
        // Telefonda keyingi mol skanerlandi — Enter skanerniki, chekni
        // skaner maydonining o'zi yopadi va molni savatga qo'shadi.
        if (e.key !== 'Escape' && e.target === scanFieldRef.current && e.target.value.trim()) return;
        e.preventDefault();
        e.stopPropagation();
        closeLastReceipt();
      }
    }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [lastReceipt]);
  // (20) Mobilda savat pastdagi tugma bosilganda ochiladigan "drawer";
  // katta ekranda bu holat e'tiborga olinmaydi, savat doim ko'rinadi.
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  // (20) Kiosk rejimi — barmoq bilan bosish uchun katta +/-/tartib
  // tugmalarini yoqib/o'chirish mumkin.
  const [kioskMode, setKioskMode] = useState(true);

  // (2026-09-20) Mahsulotlar ro'yxati va savat panelini o'rtasidagi
  // chegarani sudrab, ikkalasining kengligini o'zgartirish (faqat
  // kompyuterda — mobilda .pos-grid CSS orqali bitta ustunga aylanadi).
  // Tanlangan nisbat localStorage'da saqlanadi, shunda har safar sahifa
  // ochilganda qayta sozlash shart bo'lmaydi.
  const POS_SPLIT_KEY = 'posway_kassa_kenglik';
  const [splitPct, setSplitPct] = useState(() => {
    try {
      const v = parseFloat(localStorage.getItem(POS_SPLIT_KEY));
      return Number.isFinite(v) && v >= 40 && v <= 75 ? v : 66;
    } catch {
      return 66;
    }
  });
  const posGridRef = useRef(null);
  const draggingSplitRef = useRef(false);

  useEffect(() => {
    try {
      localStorage.setItem(POS_SPLIT_KEY, String(splitPct));
    } catch {
      // e'tiborsiz qoldiramiz
    }
  }, [splitPct]);

  function handleSplitPointerDown(e) {
    draggingSplitRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ba'zi brauzerlarda setPointerCapture ishlamasligi mumkin — muammo emas
    }
  }
  function handleSplitPointerMove(e) {
    if (!draggingSplitRef.current || !posGridRef.current) return;
    const rect = posGridRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((e.clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.min(75, Math.max(40, Math.round(pct))));
  }
  function handleSplitPointerUp(e) {
    draggingSplitRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // e'tiborsiz qoldiramiz
    }
  }

  const activeIdx = activeIndex < carts.length ? activeIndex : 0;
  const activeCart = carts[activeIdx];
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 901px)').matches);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 901px)');
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  // Topilganlar ro'yxati: qo'shilgandan keyin ham ochiq turadi (yana qo'shish uchun).
  // Boshqa joy bosilsa yashirinadi, qidiruv maydoni bosilsa yana chiqadi.
  const [findOpen, setFindOpen] = useState(true);
  function closeFind() { search_(''); setTimeout(focusForScan, 0); }
  function pickFound(p, mode) {
    addToCart(p, mode);
    if (wide) setTimeout(() => { searchRef.current?.focus(); searchRef.current?.select(); }, 0); // keyingi nom eskisining ustiga yoziladi
  }
  useEffect(() => {
    const out = (e) => { if (!e.target.closest?.('.pos-find, .scan-row')) setFindOpen(false); };
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, []);
  // Savatda shu mahsulotdan nechta turibdi.
  const inCart = (p, mode) => {
    const m = p.dual_mode ? (mode === 'whole' ? 'whole' : 'measure') : null;
    return cart.filter((it) => it.product_id === p.id && (it.mode || null) === m).reduce((a, it) => a + Number(it.quantity || 0), 0);
  };
  const InCart = ({ p, mode, unit }) => {
    const q = inCart(p, mode);
    return q > 0 ? <span key={q} className="in-cart">🛒 Savatda {Math.round(q * 1000) / 1000} {unit || p.unit || 'dona'}</span> : null;
  };
  // (2026-12-29) Kassadagi yozuvlar kattaligi: shu qurilmaning o'zida eslab qolinadi.
  const [posZoom, setPosZoom] = useState(() => { const z = Number(localStorage.getItem('posway_kassa_yozuv')); return z >= 70 && z <= 150 ? z : 100; });
  function changeZoom(z) {
    const next = Math.min(150, Math.max(70, z));
    setPosZoom(next);
    try { localStorage.setItem('posway_kassa_yozuv', String(next)); } catch { /* xotira to'lgan */ }
  }
  const zoomBox = (
    <div className="pos-zoom" role="group" aria-label="Yozuvlar kattaligi">
      <button type="button" title="Kichiklashtirish" aria-label="Kichiklashtirish" disabled={posZoom <= 70} onClick={() => changeZoom(posZoom - 5)}>A−</button>
      <button type="button" className="pos-zoom__val" title="100% ga qaytarish" onClick={() => changeZoom(100)}>{posZoom}%</button>
      <button type="button" title="Kattalashtirish" aria-label="Kattalashtirish" disabled={posZoom >= 150} onClick={() => changeZoom(posZoom + 5)}>A+</button>
    </div>
  );
  const cart = activeCart.cart;

  useEffect(() => {
    loadProducts();
    api.listCustomers().then(setCustomers).catch(() => {});
    loadTodaySales();
    // (2026-12-15) Internet ketganda/kelganda va saqlangan chek yuborilganda
    // qoldiqlar yangilanadi.
    const reloadLists = () => {
      loadProducts(searchTextRef.current);
      api.listCustomers().then(setCustomers).catch(() => {});
    };
    const offNet = onNetChange((v) => { reloadLists(); if (v) loadTodaySales(); });
    window.addEventListener('posway:offline-synced', reloadLists);
    // (2026-12-08) Dastavka to'lovi boshqa joyda (sariq ogohlantirish, botdagi
    // «✅ Pul tushdi») belgilansa — "Yo'ldagi dastavkalar" darhol yangilanadi,
    // aks holda har 30 soniyada.
    const refreshPending = () => api.listPendingSales().then(setPendingSales).catch(() => {});
    window.addEventListener('posway:sales-changed', loadTodaySales);
    window.addEventListener('focus', refreshPending);
    const pendingTimer = setInterval(refreshPending, 30000);
    return () => {
      offNet();
      window.removeEventListener('posway:offline-synced', reloadLists);
      window.removeEventListener('posway:sales-changed', loadTodaySales);
      window.removeEventListener('focus', refreshPending);
      clearInterval(pendingTimer);
    };
  }, []);

  // Har bir savat to'plami o'zgarishida saqlab boramiz — sahifadan chiqib
  // qaytilsa ham hech qanday savat mazmuni yo'qolmasin.
  useEffect(() => {
    saveCarts({ carts, activeIndex: activeIdx });
  }, [carts, activeIdx]);

  // Mijoz tanlash oynasidan tashqariga bosilsa, ro'yxat yopiladi.
  useEffect(() => {
    function onClickOutside(e) {
      if (customerBoxRef.current && !customerBoxRef.current.contains(e.target)) {
        setCustomerDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  // (2026-12-09) Skaner har bir raqamni alohida "harf" qilib yozadi — har
  // biri uchun serverga so'rov ketadi va javoblar aralash tartibda kelishi
  // mumkin. Faqat ENG OXIRGI so'rovning javobi ro'yxatga yoziladi, aks
  // holda tozalangandan keyin ham eski (yarim kod bo'yicha) ro'yxat qolardi.
  const productReqSeq = useRef(0);
  const searchTextRef = useRef('');
  searchTextRef.current = search;
  function loadProducts(s = '') {
    const seq = ++productReqSeq.current;
    return api.listProducts(s).then((list) => {
      if (seq === productReqSeq.current) setProducts(list);
    }).catch(() => {});
  }
  function search_(s) {
    setSearch(s);
    loadProducts(s);
  }

  // (36) Faqat FAOL savatning bir qismini yangilash uchun umumiy
  // yordamchi — boshqa ochiq savatlarga hech qanday ta'sir qilmaydi.
  function updateActiveCart(patch) {
    setCarts((prev) => prev.map((c, i) => (i === activeIdx ? { ...c, ...(typeof patch === 'function' ? patch(c) : patch) } : c)));
  }

  function addNewCart() {
    if (carts.length >= MAX_CARTS) return;
    setCarts((prev) => [...prev, makeEmptyCart(`Savat ${prev.length + 1}`)]);
    setActiveIndex(carts.length);
  }

  function closeCart(idx) {
    const target = carts[idx];
    if (target.cart.length > 0 && !confirm(`"${target.label}" savatida ${target.cart.length} ta mahsulot bor — baribir yopilsinmi?`)) return;
    setCarts((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      return next.length > 0 ? next : [makeEmptyCart('Savat 1')];
    });
    setActiveIndex((prevActive) => {
      if (idx < prevActive) return prevActive - 1;
      if (idx === prevActive) return Math.max(0, prevActive - 1);
      return prevActive - 1 < 0 ? 0 : prevActive;
    });
  }

  // (3/c) `mode` faqat dual_mode mahsulotlar uchun mazmunli: 'whole' —
  // "butun" holda (masalan 1 shisha, whole_price bo'yicha, ombordan
  // whole_size dona asosiy birlik ayiriladi); aks holda (mode berilmasa,
  // yoki mahsulot dual_mode bo'lmasa) — asosiy birlik bo'yicha (sale_price,
  // ombordan to'g'ridan-to'g'ri kiritilgan miqdor ayiriladi). Bitta mahsulot
  // ikkala rejimda ham savatga qo'shilgan bo'lishi mumkin (masalan 1 shisha
  // + 0.5 litr alohida-alohida) — shuning uchun qatorlar product_id emas,
  // alohida line_id bilan ajratiladi.
  // Komplekt qatoridan qismni (o'ng/chap) to'g'ridan-to'g'ri qo'shish. Qidiruvda qismning
  // o'zi ham chiqqan bo'lsa — o'sha, bo'lmasa komplekt ma'lumotidan yasaladi.
  function partOf(kit, k) {
    return products.find((x) => x.id === k.product_id) || {
      id: k.product_id, name: k.name, sale_price: k.sale_price, unit: 'dona', warranty_days: kit.warranty_days,
      kit_sellable_qty: Math.max(0, (Number(k.shop_qty) || 0) + shopQty(kit) * k.qty_per),
    };
  }
  const shortPart = (kitName, name) => (name.startsWith(`${kitName} `) ? name.slice(kitName.length + 1) : name).replace(/^./, (c) => c.toUpperCase());
  function addToCart(p, mode) {
    const isWhole = p.dual_mode && mode === 'whole';
    const normalizedMode = p.dual_mode ? (isWhole ? 'whole' : 'measure') : null;
    const unitPrice = isWhole ? Number(p.whole_price || 0) : Number(p.sale_price || 0);
    const unitLabel = isWhole ? (p.whole_label || 'butun') : (p.unit || 'dona');
    const maxQty = isWhole ? Math.floor(shopQty(p) / Number(p.whole_size || 1)) : sellQty(p);
    updateActiveCart((c) => {
      const existing = c.cart.find((it) => it.product_id === p.id && (it.mode || null) === normalizedMode);
      if (existing) {
        return {
          cart: c.cart.map((it) =>
            it.line_id === existing.line_id ? { ...it, quantity: it.quantity + (isDecimalLine(it) ? 0.5 : 1) } : it
          ),
        };
      }
      return {
        cart: [
          ...c.cart,
          {
            line_id: Math.random().toString(36).slice(2),
            product_id: p.id,
            product_name: p.name,
            unit_price: unitPrice,
            original_price: unitPrice,
            quantity: 1,
            max: maxQty,
            // (37) Kafolat — mahsulotda belgilangan (yuk kirimida), bo'lmasa
            // 1 kun. Savatda o'zgartirish mumkin (faqat shu sotuv uchun).
            warranty_days: String(productWarranty(p)),
            mode: normalizedMode,
            unit: unitLabel,
            ...(p.is_combo ? { combo: p.combo_parts_info } : {}),
            whole_size: isWhole ? Number(p.whole_size || 1) : null,
          },
        ],
      };
    });
  }

  // (6) Shtrix-kod skaneri odatda klaviaturaga juda tez raqam terib, oxirida
  // Enter yuboradi. Skanerlangan (yoki qidiruvga qo'lda yozilib Enter
  // bosilgan) kodni shu funksiya ishlaydi.
  //   fromScanner=true — skaner: natija qanday bo'lishidan qat'iy nazar
  //     (qo'shildi / qolmagan / topilmadi) qidiruv maydoni TOZALANADI, keyingi
  //     skan oldingisiga qo'shilib ketmaydi.
  //   fromScanner=false — qo'lda yozilgan matn: aniq kod topilmasa, bu oddiy
  //     matn qidiruvi, shuning uchun yozilgan narsa o'z joyida qoladi.
  function clearSearchForNextScan() {
    setSearch('');
    loadProducts('');
  }
  const [camStop, setCamStop] = useState(false); // chek skanerlansa kamera yopiladi
  useEffect(() => { if (camStop) setCamStop(false); }, [camStop]);
  const scanCartRef = useRef([]);
  scanCartRef.current = activeCart?.cart || [];
  // (2026-12-29) Darhol savatga tushgan mahsulot serverdagisi bilan solishtiriladi:
  // narxi o'zgargan bo'lsa savatda ham to'g'rilanadi, o'chirilgan bo'lsa olinadi.
  // Sotish shu tekshiruv tugashini kutadi (handleCheckout).
  const checksRef = useRef(new Set());
  const fixedRef = useRef(0);
  function checkScanned(quick, asking) {
    const plain = (it) => it.product_id === quick.id && it.mode !== 'whole';
    const old = Number(quick.sale_price || 0);
    const everyCart = (fn) => setCarts((prev) => prev.map((c) => (c.cart.some(plain) ? { ...c, cart: fn(c.cart) } : c)));
    const job = asking.then((now) => {
      if (now.id !== quick.id) throw Object.assign(new Error('boshqa'), { gone: true });
      const price = Number(now.sale_price || 0);
      if (price !== old) {
        fixedRef.current += 1;
        everyCart((cart) => cart.map((it) => (plain(it) && Number(it.unit_price) === old && Number(it.original_price) === old ? { ...it, unit_price: price, original_price: price } : it)));
        playSound('xato');
        setMessage(`ℹ️ "${now.name}" narxi yangilandi: ${som(price)}`);
      }
      const have = sellQty(now);
      if (have !== sellQty(quick)) everyCart((cart) => cart.map((it) => (plain(it) ? { ...it, max: have } : it)));
      const line = (scanCartRef.current || []).find(plain);
      if (line && Number(line.quantity) > have + 1e-6) {
        fixedRef.current += 1;
        playSound('xato');
        setMessage(`❌ "${now.name}" do'konda faqat ${have} ${now.unit || 'dona'} bor — savatda ${line.quantity} turibdi`);
      }
    }).catch((err) => {
      if (err?.network || (err?.status && err.status !== 404)) return;
      if (!err?.gone && err?.status !== 404) return;
      fixedRef.current += 1;
      everyCart((cart) => cart.filter((it) => !plain(it)));
      playSound('xato');
      setMessage(`❌ "${quick.name}" — bu shtrix-kodli mahsulot topilmadi, savatdan olindi`);
    }).finally(() => checksRef.current.delete(job));
    checksRef.current.add(job);
  }
  async function processScannedCode(rawCode, fromScanner, fromCamera) {
    const code = String(rawCode || '').trim();
    if (!code) return;
    // Oldingi chek yozilib bo'lguncha kutamiz — mol keyingi savatga tushsin.
    while (savingRef.current) await new Promise((r) => setTimeout(r, 80));
    const offCode = parseOfflineBarcode(code);
    if (offCode) {
      setCamStop(true);
      setSearch('');
      const local = findLocalOffline(offCode);
      if (local && !local.id) setMessage(`⏳ Bu chek (${local.ref}) hali yuborilmagan — internet kelib yuborilgach ochiladi`);
      else if (!isOnline()) setMessage("❌ Internet yo'q — chek internet kelganda ochiladi");
      else navigate(local?.id ? `/hisobotlar?chek=${local.id}` : `/hisobotlar?offchek=${offCode}`);
      return;
    }
    // (Chek skaneri) Chekdagi shtrix-kod skanerlansa — o'sha chek darhol
    // ochiladi (Hisobotlar sahifasida, u yerdan qaytarish mumkin). Savat
    // saqlanib qoladi, qaytib kelinganda o'z joyida turadi.
    const saleId = parseSaleBarcode(code);
    if (saleId) {
      setCamStop(true);
      setSearch('');
      if (!isOnline()) { setMessage(`❌ Internet yo'q — chek #${saleId} internet kelganda ochiladi`); return; }
      navigate(`/hisobotlar?chek=${saleId}`);
      return;
    }
    if (fromScanner && !(fromCamera && !searchTextRef.current)) clearSearchForNextScan();
    let product;
    const asking = api.getProductByBarcode(code);
    asking.catch(() => {});
    const quick = fromScanner && isOnline() ? await quickByBarcode(code).catch(() => null) : null;
    const held = quick ? (scanCartRef.current || []).filter((it) => it.product_id === quick.id).reduce((a, it) => a + Number(it.quantity), 0) : 0;
    try {
      // Nusxada qoldiq aniq yetsa — kutmaymiz, aks holda server aytadi.
      if (quick && sellQty(quick) >= held + 1) { product = quick; checkScanned(quick, asking); } else product = await asking;
    } catch (err) {
      if (fromScanner) {
        playSound('xato');
        setMessage(err.network && isOnline() ? '❌ Internet uzilib qoldi — qayta skanerlang' : `❌ "${code}" — bu shtrix-kodli mahsulot topilmadi`);
      }
      // Qo'lda yozilganda — oddiy matn qidiruvi, hech qanday xatolik yo'q.
      return false;
    }
    if (!fromScanner) clearSearchForNextScan();
    if (sellQty(product) <= 0) {
      const elsewhere = otherStockText(product);
      playSound('xato');
      setMessage(`❌ "${product.name}" do'konda qolmagan${elsewhere ? ` (${elsewhere} bor — avval ko'chiring)` : ''}`);
      return false;
    }
    // (2026-12-18) Do'kondagi hammasi allaqachon savatda — yana qo'shilmaydi
    // (avval savatga tushib, xato faqat to'lovda chiqardi).
    const inCart = (scanCartRef.current || []).find((it) => it.product_id === product.id && !it.mode);
    const step = inCart && isDecimalLine(inCart) ? 0.5 : 1;
    if (inCart && Number(inCart.quantity) + step > sellQty(product) + 1e-6) {
      playSound('xato');
      setMessage(`❌ "${product.name}" do'konda faqat ${sellQty(product)} ${product.unit || 'dona'} bor — savatda ${inCart.quantity} turibdi`);
      return false;
    }
    addToCart(product);
    setMessage(`✅ "${product.name}" savatga qo'shildi (shtrix-kod)`);
    return true;
  }
  async function handleSearchKeyDown(e) {
    if (e.key === 'Escape' && search) { e.preventDefault(); search_(''); return; }
    if (e.key !== 'Enter') return;
    processScannedCode(search, false);
  }

  // (2026-12-09) Skaner butun sahifada ishlaydi: kursor qidiruv maydonida
  // bo'lmasa ham (boshqa maydonda, tugmada yoki hech qayerda) skanerlangan
  // mahsulot savatga tushadi. Skanerni odam yozishidan TEZLIGI bilan
  // ajratamiz: kamida 6 ta belgi, har biri oldingisidan juda tez (o'rtacha
  // 35 ms dan kam) va oxirida Enter. Agar skan boshqa maydonga (masalan
  // narx yoki miqdor) yozilib qolgan bo'lsa, o'sha maydonning avvalgi
  // qiymati qaytariladi va Enter u yerda hech narsa qilmaydi.
  // (2026-12-09) Faqat "shtrix-kodli mahsulot topilmadi" xabari 10 soniyadan
  // keyin o'zi yo'qoladi (boshqa xabarlar avvalgidek turadi).
  useEffect(() => {
    if (!String(message || '').includes('shtrix-kodli mahsulot topilmadi')) return undefined;
    const shown = message;
    const t = setTimeout(() => setMessage((m) => (m === shown ? '' : m)), 10000);
    return () => clearTimeout(t);
  }, [message]);

  const scanHandlerRef = useRef(processScannedCode);
  scanHandlerRef.current = processScannedCode;
  const closeReceiptRef = useRef(null);
  closeReceiptRef.current = lastReceipt ? () => setLastReceipt(null) : null;
  useEffect(() => {
    const SCAN_MIN_LEN = 6;
    // Telefonda skaner harflari sekinroq yetib keladi — chegara kengroq.
    const SCAN_MAX_GAP = touchScan ? 150 : 60; // ms — ikki belgi orasidagi eng katta oraliq
    const SCAN_MAX_AVG = touchScan ? 70 : 35; // ms — o'rtacha oraliq
    const st = { buf: '', start: 0, last: 0, target: null, before: null };
    const reset = () => { st.buf = ''; st.target = null; st.before = null; };
    const isTextField = (el) =>
      el && ((el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(el.type)) || el.tagName === 'TEXTAREA');
    function restoreField(el, value) {
      if (!el || !el.isConnected) return;
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (!setter) return;
      setter.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    function onKey(e) {
      if (e.ctrlKey || e.altKey || e.metaKey) { reset(); return; }
      const now = performance.now();
      if (e.key === 'Enter' || e.code === 'NumpadEnter') {
        const len = st.buf.length;
        const avg = len > 1 ? (st.last - st.start) / (len - 1) : Infinity;
        const isScan = len >= SCAN_MIN_LEN && avg <= SCAN_MAX_AVG && now - st.last <= 150;
        if (isScan) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          const code = st.buf;
          const target = st.target;
          const before = st.before;
          reset();
          if (target && target !== searchRef.current && before !== null) restoreField(target, before);
          // Chek oynasi ochiq bo'lsa — kassir keyingi xaridorga o'tdi, yopamiz.
          if (closeReceiptRef.current) closeReceiptRef.current();
          const active = document.activeElement;
          if (!active || active === document.body || active.tagName === 'BUTTON') {
            setTimeout(focusForScan, 0);
          }
          scanHandlerRef.current(code, true);
        } else {
          reset();
        }
        return;
      }
      if (e.key === 'Shift' || e.key === 'CapsLock') return; // skaner katta harf uchun Shift yuborishi mumkin
      if (!e.key || e.key.length !== 1) { reset(); return; }
      if (st.buf && now - st.last > SCAN_MAX_GAP) reset();
      if (!st.buf) {
        st.start = now;
        st.target = e.target;
        st.before = isTextField(e.target) ? e.target.value : null;
      }
      st.buf += e.key;
      st.last = now;
    }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // (2026-12-16) Skaner maydoniga kelgan kod: Enter kelganda savatga tushadi.
  function handleScanFieldKeyDown(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = e.currentTarget.value.trim();
    e.currentTarget.value = '';
    if (!code) return;
    if (closeReceiptRef.current) closeReceiptRef.current();
    processScannedCode(code, true);
  }
  // Telefonda kursor boshqa yozuv maydonida bo'lmasa — uni skaner maydoniga
  // qaytaramiz (tugma bosilgach, ro'yxat surilgach, ilovaga qaytilgach...).
  // Odam qidiruv, narx yoki miqdor yozayotgan bo'lsa — tegmaymiz.
  useEffect(() => {
    if (!touchScan) return undefined;
    const back = () => {
      if (document.visibilityState === 'hidden') return;
      const a = document.activeElement;
      if (a === scanFieldRef.current) return;
      if (a && (a.isContentEditable || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.tagName === 'IFRAME'
        || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(a.type)))) return;
      scanFieldRef.current?.focus({ preventScroll: true });
    };
    const soon = () => setTimeout(back, 120);
    document.addEventListener('click', soon);
    document.addEventListener('focusout', soon);
    document.addEventListener('visibilitychange', soon);
    window.addEventListener('focus', soon);
    const iv = setInterval(back, 1000);
    return () => {
      document.removeEventListener('click', soon);
      document.removeEventListener('focusout', soon);
      document.removeEventListener('visibilitychange', soon);
      window.removeEventListener('focus', soon);
      clearInterval(iv);
    };
  }, [touchScan]);

  // Kassa ochilishi bilan kursor qidiruv/skaner maydonida turadi.
  // (2026-12-09) Kassada F2 bosilsa ham kursor shu maydonga qaytadi.
  useEffect(() => {
    const t = setTimeout(focusForScan, 100);
    const focusScan = () => focusForScan();
    window.addEventListener('posway:focus-scan', focusScan);
    return () => { clearTimeout(t); window.removeEventListener('posway:focus-scan', focusScan); };
  }, []);

  // (2026-09-21) Miqdorni to'g'ridan-to'g'ri (masalan tashqi hodisadan)
  // o'rnatish uchun — endi asosiy qo'lda kiritish maydoni buni ChAQIRMAYDI
  // (qtyDrafts/commitQtyDraft orqali ishlaydi, yuqorida), lekin stepQty va
  // boshqa joylar uchun umumiy "yakuniy tekislash" mantig'i shu yerda.
  function updateQty(lineId, qty) {
    updateActiveCart((c) => ({
      cart: c.cart.map((it) => {
        if (it.line_id !== lineId) return it;
        const decimal = isDecimalLine(it);
        const minQty = decimal ? 0.01 : 1;
        const normalized = typeof qty === 'string' ? qty.replace(',', '.') : qty;
        const val = Number(normalized);
        return { ...it, quantity: Number.isFinite(val) ? Math.max(minQty, val) : minQty };
      }),
    }));
  }

  // (20) Kiosk rejimidagi katta +/- tugmalari uchun.
  function stepQty(lineId, delta) {
    updateActiveCart((c) => ({
      cart: c.cart.map((it) => {
        if (it.line_id !== lineId) return it;
        const decimal = isDecimalLine(it);
        const stepSize = decimal ? 0.5 : 1;
        const minQty = decimal ? 0.01 : 1;
        const next = Math.round((it.quantity + delta * stepSize) * 100) / 100;
        return { ...it, quantity: Math.max(minQty, next) };
      }),
    }));
  }

  // (20) Kiosk rejimida qatorlarni yuqori/pastga surish (kassachi uchun
  // qulay tartibda joylashtirish imkoni).
  function moveItem(lineId, dir) {
    updateActiveCart((c) => {
      const idx = c.cart.findIndex((it) => it.line_id === lineId);
      const swapWith = idx + dir;
      if (idx === -1 || swapWith < 0 || swapWith >= c.cart.length) return {};
      const next = [...c.cart];
      [next[idx], next[swapWith]] = [next[swapWith], next[idx]];
      return { cart: next };
    });
  }

  // (2) Tovar darajasidagi chegirma — savatdagi bitta qatorning narxini
  // to'g'ridan-to'g'ri tahrirlash imkoniyati.
  function updateItemPrice(lineId, price) {
    const clean = Math.max(0, Number(price) || 0);
    updateActiveCart((c) => ({ cart: c.cart.map((it) => (it.line_id === lineId ? { ...it, unit_price: clean } : it)) }));
  }

  function resetItemPrice(lineId) {
    updateActiveCart((c) => ({ cart: c.cart.map((it) => (it.line_id === lineId ? { ...it, unit_price: it.original_price } : it)) }));
  }

  // (37) Kafolat kun soni — bo'sh yoki 0 = kafolatsiz (chekda hech narsa
  // ko'rsatilmaydi, faqat kafolat belgilangan qatorlarga izoh qo'shiladi).
  function updateItemWarranty(lineId, days) {
    const clean = Math.max(0, Math.round(Number(days) || 0));
    updateActiveCart((c) => ({ cart: c.cart.map((it) => (it.line_id === lineId ? { ...it, warranty_days: clean || '' } : it)) }));
  }

  function removeItem(lineId) {
    updateActiveCart((c) => ({ cart: c.cart.filter((it) => it.line_id !== lineId) }));
  }

  const subtotal = cart.reduce((s, it) => s + it.quantity * it.unit_price, 0);

  // (2) Umumiy chek chegirmasi — foiz yoki aniq summa, ikkalasi ham
  // subtotal'dan oshib ketmasligi uchun cheklanadi.
  const discountAmount = Math.min(
    subtotal,
    Math.max(
      0,
      activeCart.discountType === 'percent'
        ? (subtotal * (Number(activeCart.discountValue) || 0)) / 100
        : activeCart.discountType === 'fixed'
        ? Number(activeCart.discountValue) || 0
        : 0
    )
  );
  // (2026-12-24) Tannarxni ko'rishga ruxsati yo'q kassirga tannarx serverdan kelmaydi:
  // narx pastmi — server o'zi aytadi.
  const seesCost = can('hisobot') || can('kirim') || can('kirim_bekor') || can('mahsulot_tahrir');
  const [priceFlags, setPriceFlags] = useState({});
  const netOf = (it) => (Number(it.unit_price) * (subtotal > 0 ? 1 - discountAmount / subtotal : 1)) / (it.mode === 'whole' ? Number(it.whole_size) || 1 : 1);
  const checkKey = seesCost ? '' : JSON.stringify(cart.map((it) => [it.product_id, Math.round(netOf(it) * 100) / 100]));
  useEffect(() => {
    if (!checkKey || checkKey === '[]') return undefined;
    const t = setTimeout(() => {
      const items = JSON.parse(checkKey);
      api.priceCheck(items.map(([product_id, net]) => ({ product_id, net }))).then((r) => setPriceFlags(Object.fromEntries(items.map((x, i) => [x.join(), r[i]])))).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [checkKey]);
  const flagOf = (it) => priceFlags[[it.product_id, Math.round(netOf(it) * 100) / 100].join()];
  const total = subtotal - discountAmount;

  const filteredCustomers = useMemo(() => {
    return findPeople(customers, activeCart.customerSearch);
  }, [customers, activeCart.customerSearch]);

  function selectCustomer(c) {
    updateActiveCart({ customerId: c.id, customerSearch: c.full_name });
    setCustomerDropdownOpen(false);
  }

  function clearCustomer() {
    updateActiveCart({ customerId: '', customerSearch: '' });
  }

  function openQuickAdd() {
    if (!isOnline()) { alert("Internet yo'q — yangi mijoz internet kelganda qo'shiladi. Hozir ro'yxatdagi mijozni tanlang."); return; }
    setQuickAddForm({ full_name: activeCart.customerSearch && !activeCart.customerId ? activeCart.customerSearch : '', phone: '' });
    setQuickAddOpen(true);
    setCustomerDropdownOpen(false);
  }

  async function handleQuickAddSave(e) {
    e.preventDefault();
    if (!quickAddForm.full_name.trim()) return;
    try {
      const res = await api.createCustomer({ full_name: quickAddForm.full_name.trim(), phone: quickAddForm.phone, note: '' });
      const newCustomer = { id: res.id, full_name: quickAddForm.full_name.trim(), phone: quickAddForm.phone, current_debt: 0 };
      // Botdan kelgan mijoz bo'lsa — yangisi ochilmaydi, o'sha yozuv olinadi.
      if (res.taken_over) alert(`Bu raqam bilan mijoz botdan kelgan edi («${res.previous_name}») — yangi mijoz ochilmadi, o'sha yozuv «${newCustomer.full_name}» deb qayta nomlandi.`);
      api.listCustomers().then(setCustomers).catch(() => setCustomers((prev) => [...prev.filter((c) => c.id !== res.id), newCustomer]));
      updateActiveCart({ customerId: res.id, customerSearch: newCustomer.full_name });
      setQuickAddOpen(false);
    } catch (err) {
      alert(err.message || "Mijoz qo'shishda xatolik yuz berdi");
    }
  }

  // (34) `mode` — 'naqd' | 'karta' | 'aralash' | 'qarz' | QR tur kaliti ('hisob:xolis').
  function blacklistInfo(customerId) {
    const c = customerId ? customers.find((x) => x.id == customerId) : null; // eslint-disable-line eqeqeq
    if (!c || !c.overdue_debt) return null;
    return {
      name: c.full_name,
      debt: Math.round(Number(c.current_debt || 0)).toLocaleString('uz-UZ') + " so'm",
      due: c.nearest_due_date ? String(c.nearest_due_date).slice(0, 10).split('-').reverse().join('.') : '—',
    };
  }

  // (2026-12-29) Tezkor tugmalar (kompyuter): F8 naqd, F9 karta, F10 qarzga. Darrov
  // sotilmaydi: avval summa so'raladi, Enter — sotish, Esc — qaytish.
  const [payAsk, setPayAsk] = useState(null); // 'naqd' | 'karta' | 'qarz'
  const askCustomer = customers.find((c) => c.id == activeCart.customerId) || null; // eslint-disable-line eqeqeq
  const askPaid = (Number(activeCart.debtPaidNaqd) || 0) + (Number(activeCart.debtPaidKarta) || 0) + qrSum(activeCart.debtPaidQr);
  const payKeysRef = useRef(null);
  payKeysRef.current = {
    ask(mode) {
      if (savingRef.current || lastReceipt || document.querySelector('.modal-overlay')) return;
      if (cart.length === 0) { setMessage("❌ Savat bo'sh"); return; }
      if (mode === 'qarz' && !canNasiya) { setMessage("❌ Qarzga sotishga ruxsatingiz yo'q"); return; }
      if (mode === 'qarz' && !askCustomer) { setMessage('❌ Qarzga sotish uchun mijoz tanlang'); return; }
      setMessage('');
      document.activeElement?.blur?.();
      setPayAsk(mode);
    },
    open: !!payAsk,
    yes() { const mode = payAsk; setPayAsk(null); handleCheckout(mode); },
    no() { setPayAsk(null); setTimeout(focusForScan, 50); },
  };
  useEffect(() => {
    const MODES = { F8: 'naqd', F9: 'karta', F10: 'qarz' };
    let typed = 0; // skaner yozayotgan bo'lsa, uning Enter'i sotib yubormasin
    function onKey(e) {
      const k = payKeysRef.current;
      if (MODES[e.key] && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        if (!e.repeat && !k.open) k.ask(MODES[e.key]);
        return;
      }
      if (!k.open) return;
      if (e.key === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat && performance.now() - typed > 300) k.yes();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        k.no();
      } else if (e.key?.length === 1) typed = performance.now();
    }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  // Savat o'zgarsa (skanerdan mahsulot tushsa) eski summa tasdiqlanmasin.
  useEffect(() => { setPayAsk(null); }, [total, cart.length, activeIdx]);

  const mixedSum = (Number(activeCart.mixedNaqd) || 0) + (Number(activeCart.mixedKarta) || 0) + qrSum(activeCart.mixedQr);

  async function handleCheckout(mode) {
    if (cart.length === 0 || savingRef.current) return;
    // (2026-12-21) QORA RO'YXAT: qarzining to'lov muddati o'tgan mijozga qarzga
    // sotishdan oldin ogohlantiramiz (qarzini to'lagach — o'zi ro'yxatdan chiqadi).
    if (mode === 'qarz') {
      const bc = blacklistInfo(activeCart.customerId);
      if (bc && !window.confirm(`⛔ ${bc.name} — QORA RO'YXATDA!\n\nQarzining to'lov muddati o'tgan: ${bc.debt} (muddat: ${bc.due}).\n\nBaribir qarzga sotilsinmi?`)) return;
    }
    if (mode === 'qarz') {
      const paid = (Number(activeCart.debtPaidNaqd) || 0) + (Number(activeCart.debtPaidKarta) || 0) + qrSum(activeCart.debtPaidQr);
      if (!confirmDebt(customers.find((c) => c.id == activeCart.customerId), Math.max(0, total - paid))) return; // eslint-disable-line eqeqeq
    }
    const tooLow = cart.filter(isBelowCost);
    if (tooLow.length > 0) {
      const rows = tooLow.map((it) => `• ${it.product_name}: ${som(it.unit_price)}`).join('\n');
      if (!window.confirm(`⚠️ NARX JUDA PAST\n\n${rows}${discountAmount > 0 ? '\n(chegirma ham hisobga olingan)' : ''}\n\nNol kam yozilmaganmi? Shu narxda sotilsinmi?`)) return;
    }
    setMessage('');
    savingRef.current = true;
    setSaving(true);
    if (checksRef.current.size) {
      const before = fixedRef.current;
      await Promise.race([Promise.allSettled([...checksRef.current]), new Promise((done) => setTimeout(done, 5000))]);
      if (fixedRef.current !== before) { savingRef.current = false; setSaving(false); return; } // xabarda sababi yozilgan
    }
    try {
      let paidNaqd = 0;
      let paidKarta = 0; // karta va QR birga
      let paidQr = {};
      if (mode === 'naqd') {
        paidNaqd = total;
      } else if (mode === 'karta') {
        paidKarta = total;
      } else if (mode.startsWith('hisob:')) {
        paidKarta = total;
        paidQr = { [mode.slice(6)]: total };
      } else if (mode === 'aralash') {
        paidNaqd = Number(activeCart.mixedNaqd) || 0;
        paidQr = activeCart.mixedQr || {};
        paidKarta = (Number(activeCart.mixedKarta) || 0) + qrSum(paidQr);
      } else if (mode === 'qarz') {
        paidNaqd = activeCart.debtPaidNaqd === '' ? 0 : Number(activeCart.debtPaidNaqd) || 0;
        paidQr = activeCart.debtPaidQr || {};
        paidKarta = (Number(activeCart.debtPaidKarta) || 0) + qrSum(paidQr);
      }
      // (Dastavka) Mol kuryer bilan ketadi, to'lov keyin belgilanadi.
      const isDelivery = mode === 'dastavka';
      const delivery = isDelivery
        ? {
          courier_name: activeCart.deliveryCourier || '',
          address: activeCart.deliveryAddress || '',
          phone: activeCart.deliveryPhone || '',
          note: activeCart.deliveryNote || '',
          // (2026-12-13) Bot buyurtmasi: mijoz o'zi olib ketadi — mol yig'ib qo'yiladi.
          ...(activeCart.pickupAt ? { type: 'olib_ketish', ready_at: activeCart.pickupAt } : {}),
        }
        : null;
      const payload = {
        customer_id: activeCart.customerId || null,
        // (3/c) `quantity`/`unit_price` serverga HAR DOIM asosiy o'lchov
        // birligida (masalan litr) yuboriladi — ombor/tan narx hisob-
        // kitoblari shu orqali ishlaydi. "Butun" rejimida (masalan 2
        // shisha) savatdagi quantity/unit_price "butun" bo'yicha bo'lgani
        // uchun bu yerda asosiy birlikka aylantiramiz (2 shisha x 1.5 litr
        // = 3 litr ombordan ayiriladi). display_* maydonlari esa faqat
        // chek/tarixda "2 shisha" deb to'g'ri ko'rsatish uchun — moliyaviy
        // hisobga ta'sir qilmaydi.
        items: cart.map(({ product_id, product_name, quantity, unit_price, warranty_days, mode, unit, whole_size }) => {
          const isWhole = mode === 'whole';
          const stockQty = isWhole ? quantity * (whole_size || 1) : quantity;
          const baseUnitPrice = isWhole && whole_size ? unit_price / whole_size : unit_price;
          return {
            product_id,
            product_name,
            quantity: stockQty,
            unit_price: baseUnitPrice,
            warranty_days: Number(warranty_days) || 0,
            display_quantity: quantity,
            display_unit: unit || 'dona',
            display_unit_price: unit_price,
          };
        }),
        paid_naqd: paidNaqd,
        paid_karta: paidKarta,
        paid_qr: qrPayload(paidQr),
        discount_type: activeCart.discountType === 'none' ? null : activeCart.discountType,
        discount_value: activeCart.discountType === 'none' ? 0 : Number(activeCart.discountValue) || 0,
        due_date: mode === 'qarz' ? (activeCart.debtDueDate || null) : null,
        payment_pending: isDelivery || undefined,
        delivery: delivery || undefined,
        // (2026-12-13) Bot-magazin buyurtmasidan yuklangan savat.
        bot_order_id: activeCart.botOrderId || undefined,
      };
      const customerName = activeCart.customerId ? customers.find((c) => c.id == activeCart.customerId)?.full_name || null : null;
      const displayItems = cart.map((it) => ({
        product_name: it.product_name,
        brand: brandById(it.product_id),
        combo: it.combo,
        quantity: it.quantity,
        unit_price: it.unit_price,
        total_price: it.quantity * it.unit_price,
        warranty_days: Number(it.warranty_days) || 0,
        display_quantity: it.quantity,
        display_unit: it.unit || 'dona',
      }));
      const key = activeCart.uid + JSON.stringify(payload);
      if (saleUidRef.current.key !== key) saleUidRef.current = { key, uid: newUid() };
      const uid = saleUidRef.current.uid;
      let result = null;
      let offlineReceipt = null;
      try {
        if (!isOnline()) throw Object.assign(new Error("Internet yo'q"), { network: true });
        result = await api.createSale({ ...payload, client_uid: uid });
      } catch (err) {
        // (2026-12-15) Server rad etgan bo'lsa — odatdagi xato. Javob umuman
        // kelmagan bo'lsa — chek qurilmada saqlanadi, keyin o'zi yuboriladi.
        if (!err.network) throw err;
        if (isDelivery || payload.bot_order_id) {
          throw new Error(`Internet yo'q — ${payload.bot_order_id ? 'bot buyurtmasi' : 'dastavka'} internet kelganda yoziladi. Savat saqlanib turibdi.`);
        }
        offlineReceipt = await createOfflineSale({ uid, payload, displayItems, customerName, user });
      }
      saleUidRef.current = { key: '', uid: '' };
      setMessage(offlineReceipt
        ? `✅ Chek ${offlineReceipt.sale.offline.ref} shu qurilmada saqlandi (internet yo'q). Internet kelganda o'zi yuboriladi.`
        : '✅ Sotuv muvaffaqiyatli amalga oshirildi!');
      // (29/40) Chek ma'lumotini savat tozalanishidan OLDIN saqlab qolamiz.
      setLastReceipt(offlineReceipt || {
        sale: {
          id: result.id,
          created_at: new Date().toISOString(),
          subtotal_amount: result.subtotal_amount,
          discount_amount: result.discount_amount,
          total_amount: result.total_amount,
          paid_naqd: result.paid_naqd,
          paid_karta: result.paid_karta,
          qr: result.qr,
          debt_amount: result.debt_amount,
          pending_amount: result.pending_amount,
          delivery,
        },
        items: displayItems,
        customerName,
        batches: result.batches,
      });
      if (result?.batches) window.dispatchEvent(new Event('posway:batch-ended'));
      // (36) Faqat shu savat tozalanadi — boshqa ochiq savatlar (masalan
      // navbatda kutayotgan boshqa mijoz uchun) tegilmay qoladi.
      updateActiveCart(() => ({
        cart: [],
        customerId: '',
        customerSearch: '',
        debtPaidNaqd: '',
        debtPaidKarta: '',
        debtPaidQr: {},
        debtDueDate: '',
        mixedOpen: false,
        mixedNaqd: '',
        mixedKarta: '',
        mixedQr: {},
        discountType: 'none',
        discountValue: '',
        deliveryOpen: false,
        deliveryCourier: '',
        deliveryAddress: '',
        deliveryPhone: '',
        deliveryNote: '',
        botOrderId: null,
        pickupAt: null,
      }));
      setCartDrawerOpen(false);
      // Qarz limiti keyingi savatda ham to'g'ri hisoblansin.
      const newDebt = Number((offlineReceipt ? offlineReceipt.sale : result).debt_amount) || 0;
      if (newDebt > 0) setCustomers((l) => l.map((c) => (Number(c.id) === Number(payload.customer_id) ? { ...c, current_debt: Number(c.current_debt || 0) + newDebt } : c)));
      loadProducts(search);
      // Qidiruv yozilgan bo'lsa ham qurilmadagi to'liq nusxa yangi qoldiq bilan tursin.
      if (search && !offlineReceipt) api.listProducts().catch(() => {});
      loadTodaySales();
    } catch (e) {
      setMessage('❌ ' + e.message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  // (2026-12-29) Keng ekran: chapda qidiruv va savat, o'ngda mijoz va to'lov.
  // Mahsulotlar ro'yxati faqat qidiruvga yozilganda ochiladi.
  const productBlock = (
          <div className="pos-product-scroll">
            <table className="pos-product-row xl-table pos-xl">
              <thead><tr><th>Nomi</th><th>Narx</th><th>Qoldiq</th><th></th></tr></thead>
              <tbody>
                {products.filter((p) => (!typeFilter || p.part_type === typeFilter) && !(p.kit_parent && smallKits.has(p.kit_parent.id))).map((p) => (
                  <tr key={p.id} className={cart.some((it) => it.product_id === p.id) ? 'is-in-cart' : undefined}>
                    <td>
                      {p.name}
                      {p.dual_mode ? <><InCart p={p} mode="whole" unit={p.whole_label || 'butun'} /><InCart p={p} mode="measure" /></> : <InCart p={p} />}
                      {p.kit_parent && <div style={{ fontSize: 11, color: 'var(--blue)' }}>🔧 «{p.kit_parent.name}» qismi</div>}
                      {p.is_kit && <div style={{ fontSize: 11, color: 'var(--blue)' }}>🔧 komplekt (qismlarga ham sotiladi)</div>}
                      {p.is_combo && <div style={{ fontSize: 12, color: 'var(--blue)' }}>🎁 {(p.combo_parts_info || []).map((k) => `${k.name} ×${k.qty_per}`).join(', ')}</div>}
                      {oem.enabled && p.oem_codes?.length > 0 && <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>🔩 {p.oem_codes.join(', ')}</div>}
                      {p.is_kit && (p.kit_parts_info || []).length <= 3 && (
                        <div className="side-adds">
                          {(p.kit_parts_info || []).map((k) => { const part = partOf(p, k); return <button key={k.product_id} type="button" className="btn secondary" disabled={sellQty(part) <= 0} onClick={() => pickFound(part)}>+ {shortPart(p.name, k.name)} {som(k.sale_price)} <small>({Math.round(sellQty(part) * 1000) / 1000} ta)</small>{inCart(part) > 0 && <b> 🛒 {inCart(part)}</b>}</button>; })}
                        </div>
                      )}
                    </td>
                    <td>
                      {p.dual_mode ? (
                        <>
                          {som(p.whole_price)}/{p.whole_label || 'butun'}
                          <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{som(p.sale_price)}/{p.unit}</div>
                        </>
                      ) : som(p.sale_price)}
                    </td>
                    <td>
                      {Math.round((p.is_combo ? sellQty(p) : shopQty(p)) * 1000) / 1000} {p.unit && p.unit !== 'dona' ? p.unit : ''}
                      {p.kit_parent && sellQty(p) > shopQty(p) && (
                        <div style={{ fontSize: 11, color: 'var(--blue)' }}>+{Math.round((sellQty(p) - shopQty(p)) * 1000) / 1000} komplektdan</div>
                      )}
                      {p.is_kit && sellQty(p) > shopQty(p) && (
                        <div style={{ fontSize: 11, color: 'var(--blue)' }}>+{sellQty(p) - shopQty(p)} qismlardan yig'iladi</div>
                      )}
                      {otherStockText(p) && (
                        <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{otherStockText(p)}</div>
                      )}
                    </td>
                    <td>
                      {/* (3/c) Ikki xil rejimda sotiladigan mahsulot uchun —
                          "butun" (masalan shisha) yoki o'lchov (masalan
                          litr) bo'yicha qo'shish, alohida tugmalar bilan. */}
                      {p.dual_mode ? (
                        <div className="dual-add">
                          <button className="btn secondary" disabled={shopQty(p) < p.whole_size} onClick={() => pickFound(p, 'whole')}>+ {p.whole_label || 'Butun'}</button>
                          <button className="btn secondary" disabled={shopQty(p) <= 0} onClick={() => pickFound(p, 'measure')}>+ {p.unit}</button>
                        </div>
                      ) : (
                        <button className="btn secondary" disabled={sellQty(p) <= 0 || inCart(p) >= sellQty(p)} onClick={() => pickFound(p)}>+ Qo'shish</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
  );
  const cartBlock = (
    <div className="pos-cart-list">
          {/* (36) Bir nechta savat — tablar orqali almashtiriladi, "+"
              bilan yangisi ochiladi (eng ko'pi bilan 5 ta). */}
          <div className="pos-cart-head" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
            {carts.map((c, i) => (
              <div key={c.uid} style={{ display: 'flex', alignItems: 'stretch' }}>
                <button
                  type="button"
                  className={`btn ${i === activeIdx ? '' : 'secondary'}`}
                  style={{ padding: '6px 12px', fontSize: 13, borderRadius: carts.length > 1 ? '8px 0 0 8px' : 8 }}
                  onClick={() => setActiveIndex(i)}
                >
                  {c.label}{c.cart.length > 0 ? ` (${c.cart.length})` : ''}
                </button>
                {carts.length > 1 && (
                  <button
                    type="button"
                    className={`btn ${i === activeIdx ? '' : 'secondary'}`}
                    style={{ padding: '6px 8px', fontSize: 11, borderRadius: '0 8px 8px 0' }}
                    title="Savatni yopish"
                    onClick={() => closeCart(i)}
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
            {carts.length < MAX_CARTS && (
              <button type="button" className="btn secondary" style={{ padding: '6px 12px', fontSize: 13 }} onClick={addNewCart}>+ Yangi</button>
            )}
            {wide && <button type="button" className="btn secondary today-btn" style={{ marginLeft: 'auto' }} onClick={() => { loadTodaySales(); setShowTodaySales(true); }}>🧾 Bugungi cheklar ({todaySales.length + offlineQueue.length})</button>}
            {wide && canOpenSale && <button type="button" className="btn secondary all-cheks-btn" title="Hamma cheklar: topish, ko'rish, qaytarish" onClick={() => setAllCheks(true)}>↩️ Qaytarish</button>}
            {wide && zoomBox}
            <button
              type="button"
              className="btn secondary pos-kiosk-btn"
              style={{ padding: '6px 10px', fontSize: 12, marginLeft: 'auto' }}
              title="Kiosk boshqaruvi — katta +/-/tartib tugmalarini yoqish/o'chirish"
              onClick={() => setKioskMode((v) => !v)}
            >
              🎛️ Katta<span className="pos-kiosk-long"> tugmalar</span>: {kioskMode ? 'YONIQ' : "O'CHIQ"}
            </button>
          </div>

          {wide && cart.length === 0 && <div className="pos-empty-big"><span>🛒</span><b>Savat bo'sh</b>Mahsulot nomini yozing yoki shtrix-kodini skanerlang</div>}
          {wide && cart.length > 0 && <div className="pos-cart-line pos-cart-cols"><span>№</span><span>Mahsulot</span><span>Soni</span><span>Narxi</span><span>Summa</span><span /></div>}
          {!wide && cart.length === 0 && <div className="pos-cart-empty" style={{ color: 'var(--text-dim)' }}>Savat bo'sh</div>}
          {cart.map((it, idx) => {
            const isDiscounted = it.unit_price !== it.original_price;
            const isEditingPrice = editingField?.id === it.line_id && editingField?.field === 'price';
            const isEditingWarranty = editingField?.id === it.line_id && editingField?.field === 'warranty';
            const hasWarranty = Number(it.warranty_days) > 0;
            const decimal = isDecimalLine(it);
            return (
              <div key={it.line_id} className="pos-cart-item" style={{ marginBottom: 10, paddingBottom: 10, borderBottom: '1px dashed var(--border)' }}>
                <div className="pos-cart-line" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {wide && <span className="pos-line-no">{idx + 1}</span>}
                  <div className="pos-cart-name" style={{ flex: '1 1 140px', fontSize: 14, fontWeight: 700, minWidth: 100 }}>
                    {it.product_name}
                    {/* (3/c) Bitta mahsulot ikki xil rejimda savatda bo'lishi
                        mumkin bo'lgani uchun, qaysi birlik/rejimda
                        qo'shilganini har doim ko'rsatamiz. */}
                    {(it.mode || (it.unit && it.unit !== 'dona')) && <span style={{ fontWeight: 500, color: 'var(--text-dim)' }}> ({it.unit})</span>}
                    {cartCostCode(it.product_id) && <span className="pos-cost-code" title="Tan narx kodi">{cartCostCode(it.product_id)}</span>}
                    {isLowPrice(it) && <span className="pos-low-price" title="Foydasi belgilangan foizdan kam — sotish mumkin">⚠️ narx past</span>}
                    {hasWarranty && !isEditingWarranty && (
                      <div style={{ fontSize: 11, color: 'var(--accent)', fontWeight: 500 }}>🛡️ {it.warranty_days} kun<CartLeft it={it} /></div>
                    )}
                    {/* (2026-12-10) Kafolat "Yo'q" — sotuvchi ko'rsin, chekda ham ogohlantirish chiqadi. */}
                    {!hasWarranty && !isEditingWarranty && (
                      <div style={{ fontSize: 12, color: 'var(--red)', fontWeight: 800 }}>⚠️ kafolatsiz<CartLeft it={it} /></div>
                    )}
                    {Array.isArray(it.combo) && <div className="cart-combo">{it.combo.map((c) => <div key={c.product_id}>• {c.name} × {Math.round(c.qty_per * it.quantity * 1000) / 1000}</div>)}</div>}
                  </div>

                  {/* (20) Kiosk rejimida katta +/- tugmalari, aks holda
                      oddiy raqam maydoni. (3/c) Kasr birliklar (kg/gramm/
                      metr/litr) uchun 0.5 qadam bilan, aks holda 1 dona. */}
                  {kioskMode ? (
                    <div className="pos-cart-qty" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <button type="button" className="btn secondary" style={{ padding: '4px 10px', fontSize: 16, fontWeight: 700 }} onClick={() => stepQty(it.line_id, -1)}>−</button>
                      {/* (2026-09-21) type="text" + inputMode — ba'zi
                          kompyuter/brauzer sozlamalarida type="number"
                          faqat vergulni ("," ) qabul qilib, nuqtani (".")
                          butunlay rad etar edi. Endi ikkalasi ham ishlaydi. */}
                      <input
                        type="text"
                        inputMode="decimal"
                        style={{ width: 46, textAlign: 'center', padding: '6px 4px' }}
                        value={qtyDrafts[it.line_id] ?? it.quantity}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => handleQtyDraftChange(it.line_id, e.target.value)}
                        onBlur={() => commitQtyDraft(it.line_id)}
                      />
                      <button type="button" className="btn secondary" style={{ padding: '4px 10px', fontSize: 16, fontWeight: 700 }} onClick={() => stepQty(it.line_id, 1)}>+</button>
                    </div>
                  ) : (
                    <input
                      className="pos-cart-qty"
                      type="text"
                      inputMode="decimal"
                      style={{ width: 60 }}
                      value={qtyDrafts[it.line_id] ?? it.quantity}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => handleQtyDraftChange(it.line_id, e.target.value)}
                      onBlur={() => commitQtyDraft(it.line_id)}
                    />
                  )}

                  {wide && <div className="pos-line-one">{isDiscounted && <s>{som(it.original_price)}</s>}{som(it.unit_price)}</div>}
                  {(
                    <div className="pos-cart-price" style={{ width: 90, fontSize: 13, textAlign: 'right' }}>
                      {isDiscounted && !wide && (
                        <div style={{ textDecoration: 'line-through', color: 'var(--text-dim)', fontSize: 11 }}>
                          {som(it.quantity * it.original_price)}
                        </div>
                      )}
                      <div style={{ color: isDiscounted ? 'var(--accent)' : undefined, fontWeight: isDiscounted ? 700 : undefined }}>
                        {som(it.quantity * it.unit_price)}
                      </div>
                      {!wide && Number(it.quantity) !== 1 && <div className="cart-one">1 tasi {som(it.unit_price)}</div>}
                    </div>
                  )}

                  {canDiscount && (
                    <button
                      type="button"
                      className="btn secondary"
                      style={{ padding: '6px 8px', fontSize: 12 }}
                      title="Narxni o'zgartirish (chegirma)"
                      onClick={() => setEditingField(isEditingPrice ? null : { id: it.line_id, field: 'price' })}
                    >
                      ✏️
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn secondary"
                    style={{ padding: '6px 8px', fontSize: 12 }}
                    title="Kafolat kunini belgilash"
                    onClick={() => setEditingField(isEditingWarranty ? null : { id: it.line_id, field: 'warranty' })}
                  >
                    🛡️
                  </button>

                  <button className="btn danger" style={{ padding: '6px 10px' }} onClick={() => removeItem(it.line_id)}>✕</button>
                </div>
                {/* (2026-12-11) Narx va kafolat ALOHIDA, nomi yozilgan qatorda
                    tahrirlanadi — bitta katakda almashib chalkashtirmasin. */}
                {isEditingPrice && (
                  <div className="cart-edit-row">
                    <label>✏️ Narx (1 {it.display_unit || it.unit || 'dona'}), so'm:</label>
                    <MoneyInput
                      autoFocus
                      defaultValue={it.unit_price}
                      onFocus={(e) => e.target.select()}
                      onBlur={(digits) => { updateItemPrice(it.line_id, digits); setEditingField(null); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                    />
                  </div>
                )}
                {isEditingWarranty && (
                  <div className="cart-edit-row cart-edit-row--warranty">
                    <label>🛡️ Kafolat, kun:</label>
                    <input
                      type="number"
                      inputMode="numeric"
                      autoFocus
                      placeholder="0 = kafolatsiz"
                      defaultValue={it.warranty_days ?? ''}
                      onFocus={(e) => e.target.select()}
                      onBlur={(e) => { updateItemWarranty(it.line_id, e.target.value); setEditingField(null); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                    />
                  </div>
                )}
                {isDiscounted && !isEditingPrice && (
                  <div style={{ textAlign: 'right', marginTop: 2 }}>
                    <button type="button" className="btn secondary" style={{ fontSize: 11, padding: '2px 8px' }} onClick={() => resetItemPrice(it.line_id)}>
                      Asl narxga qaytarish
                    </button>
                  </div>
                )}
              </div>
            );
          })}
    </div>
  );

  return (
    <div className="pos-page">
      {touchScan && (
        <input
          ref={scanFieldRef}
          type="text"
          inputMode="none"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          tabIndex={-1}
          aria-label="Skaner maydoni"
          onKeyDown={handleScanFieldKeyDown}
          style={{ position: 'fixed', top: 0, left: 0, width: 1, height: 1, minHeight: 0, padding: 0, margin: 0, border: 0, opacity: 0, pointerEvents: 'none', fontSize: 16 }}
        />
      )}
      {/* (2026-12-08) Kassa doim ochiq turadi — Bosh sahifadagidek katta soat. */}
      {/* (2026-12-18) Pastga aylantirilganda ham sarlavha, do'kon nomi va soat
          tepada qotib turadi. */}
      <div className="topbar pos-topbar">
        <h2 style={{ margin: 0 }}>Sotuv (kassa)</h2>
        <WeatherStrip busy={cart.length > 0} />
        {bayram && <HolidayStrip day={bayram} busy={cart.length > 0} />}
        {/* (2026-12-20) «Internet yo'q» belgisi shu yerga chiqadi (OfflineBar). */}
        <div id="pos-net-slot" className="pos-net-slot" />
        {bayram && tabrik && !cart.length ? <div className={`pos-tabrik${bayram.art ? '' : ' is-sokin'}`} style={{ '--n': bayram.text.length }}><b>{bayram.text}</b></div> : shopTitle ? <div className="pos-shop-name" title={shopTitle}>{shopTitle}</div> : <div className="pos-shop-name-gap" />}
        <div className="pos-top-right"><QuickLogout busy={saving} /><BigClock /></div>
      </div>

      {message && (
        <div className="card" style={{ marginBottom: 14, borderColor: message.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>
          {message}
        </div>
      )}

      {/* (2026-09-18) Savat oldin juda tor bo'lib qolayotgan edi (1.3fr/1fr)
          — standart nisbat endi savatga ko'proq joy beradi (44%/56%).
          (2026-09-20) Bu nisbatni endi o'rtadagi chegarani (divider)
          sudrab o'zgartirish ham mumkin — tanlov localStorage'da saqlanadi. */}
      <div
        className={`pos-grid${wide ? ' is-wide' : ''}`}
        ref={posGridRef}
        style={{ display: 'grid', gridTemplateColumns: `${splitPct}% 8px 1fr`, gap: 0, '--kassa': posZoom / 100, ...(wide ? { '--zoom': uiZoom() * (posZoom / 100) } : {}) }}
      >
        <div className="card" style={{ marginRight: 8 }}>
          {/* (6) Shu maydon ham oddiy matn qidiruvi, ham shtrix-kod skaneri
              kirishi sifatida ishlaydi — skaner Enter yuborganda aniq
              moslikni tekshiramiz. */}
          <div className="scan-row" style={{ marginBottom: 8 }}>
            <input
              ref={searchRef}
              placeholder="Mahsulot qidirish yoki shtrix-kodni skanerlash..."
              value={search}
              onChange={(e) => { setFindOpen(true); search_(e.target.value); }}
              onFocus={() => setFindOpen(true)}
              onClick={() => setFindOpen(true)}
              onKeyDown={handleSearchKeyDown}
            />
            <ScanButton multi text="Skaner" stop={camStop} note={message} foot={(activeCart?.cart || []).length ? `Tayyor · ${Math.round(total).toLocaleString('uz-UZ')} so'm` : 'Tayyor'} onOpen={() => copyAge().then((a) => { if (a > COPY_FRESH / 2) loadProducts(searchTextRef.current); })} onCode={(code) => processScannedCode(code, true, true)} />
          </div>
          {wide && findOpen && search.trim() && (
            <div className="pos-find" role="listbox" aria-label="Topilgan mahsulotlar">
              <div className="pos-find__head"><PartTypeFilter types={partTypes} value={typeFilter} onChange={setTypeFilter} />{cart.length > 0 && <b className="pos-find__sum">🛒 {cart.length} xil, {money(total)}</b>}<button type="button" className="btn secondary" onClick={closeFind}>✕ Yopish <span className="key-hint">Esc</span></button></div>
              {productBlock}
            </div>
          )}
          {!wide && <div style={{ marginBottom: 10, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <PartTypeFilter types={partTypes} value={typeFilter} onChange={setTypeFilter} />
            <button type="button" className="btn secondary today-btn" onClick={() => { loadTodaySales(); setShowTodaySales(true); }}>🧾 Bugungi cheklar ({todaySales.length + offlineQueue.length})</button>
            {canOpenSale && <button type="button" className="btn secondary all-cheks-btn" onClick={() => setAllCheks(true)}>↩️ Qaytarish</button>}
            {zoomBox}
          </div>}
          {/* (2026-12-07) Ro'yxat endi ekran balandligiga qarab cho'ziladi —
              avval 420px bilan cheklangani uchun pastda bo'sh joy qolardi. */}
          {wide ? cartBlock : productBlock}
        </div>

        {/* (2026-09-20) Sudrab kengligini o'zgartirish uchun chegara —
            faqat kompyuterda ko'rinadi (mobilda index.css orqali
            yashiriladi, chunki u yerda .pos-grid bitta ustunga aylanadi). */}
        <div
          className="pos-resize-handle"
          onPointerDown={handleSplitPointerDown}
          onPointerMove={handleSplitPointerMove}
          onPointerUp={handleSplitPointerUp}
          title="Sudrab kenglikni o'zgartiring"
        />

        {/* (20) Mobilda savat "drawer" sifatida ochiladi — tashqarisiga
            (shu qoraytirilgan qatlamga) bosilsa yopiladi. Katta ekranda bu
            qatlam ko'rinmaydi va savat doim ochiq turadi. */}
        {cartDrawerOpen && <div className="pos-cart-overlay" onClick={() => setCartDrawerOpen(false)} />}

        <div className={`card pos-cart-panel${cartDrawerOpen ? ' open' : ''}`}>
          {/* (2026-12-12) Telefonda savat butun ekranni egallaydi — yopish tugmasi
              tepada (kompyuterda ko'rinmaydi). */}
          <button type="button" className="pos-cart-close" onClick={() => setCartDrawerOpen(false)}>
            ⬇️ Savatni yopish
          </button>
          {!wide && cartBlock}

          {!wide && <hr style={{ borderColor: 'var(--border)' }} />}

          {/* (2026-12-22) Umumiy chegirma — belgi bosish shart emas:
              1–2 xonali son — foiz (4 → 4%), 3 va undan ko'p xonali — summa
              (5 000 → 5 000 so'm). Bo'sh yoki 0 — chegirma yo'q. */}
          {canDiscount && (() => {
            const n = Number(activeCart.discountValue) || 0;
            const setValue = (v) => {
              const x = Number(v) || 0;
              updateActiveCart({ discountValue: v, discountType: x <= 0 ? 'none' : x < 100 ? 'percent' : 'fixed' });
            };
            return (
              <div className="pos-discount-row">
                <span className="pos-discount-label">Chegirma</span>
                <MoneyInput
                  style={{ flex: 1, minWidth: 0 }}
                  placeholder="10 — foiz, 10 000 — so'm"
                  value={activeCart.discountValue}
                  onFocus={(e) => e.target.select()}
                  onChange={setValue}
                />
                {n > 0 && <span className="pos-discount-kind">{activeCart.discountType === 'percent' ? '%' : "so'm"}</span>}
                {n > 0 && <button type="button" className="btn secondary pos-discount-pct" title="Chegirmani olib tashlash" onClick={() => setValue('')}>✕</button>}
              </div>
            );
          })()}

          {discountAmount > 0 && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: 'var(--text-dim)' }}>
                <span>Mahsulotlar jami:</span><span>{som(subtotal)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: 'var(--red)' }}>
                <span>Chegirma{activeCart.discountType === 'percent' ? ` (${Number(activeCart.discountValue)}%)` : ''}:</span><span>-{som(discountAmount)}</span>
              </div>
            </>
          )}
          <div className="pos-grand-total">
            <span>Jami to'lov:</span><b>{money(total)}</b>
          </div>
          {cart.some(isLowPrice) && (
            <div className="pos-low-note">⚠️ Narx past: {cart.filter(isLowPrice).map((it) => it.product_name).join(', ')}</div>
          )}

          {activeCart.botOrderId && (
            <div className="bot-warn" style={{ background: '#eef6ff', color: 'var(--accent)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <span>🛍 Bot buyurtmasi #{activeCart.botOrderId} — sotilgach buyurtma «sotildi» bo'ladi</span>
              <button type="button" className="btn secondary" style={{ padding: '2px 8px', fontSize: 12 }} title="Bog'lanishni olib tashlash (savat qoladi)" onClick={() => updateActiveCart({ botOrderId: null })}>✕</button>
            </div>
          )}
          <div className="form-row" ref={customerBoxRef} style={{ position: 'relative' }}>
            <label>Mijoz (ixtiyoriy)</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                style={{ flex: 1 }}
                placeholder="Ism yoki telefon bo'yicha qidirish..."
                value={activeCart.customerSearch}
                onChange={(e) => {
                  updateActiveCart({ customerSearch: e.target.value, customerId: '' });
                  setCustomerDropdownOpen(true);
                }}
                onFocus={() => setCustomerDropdownOpen(true)}
              />
              {activeCart.customerId && (
                <button type="button" className="btn secondary" style={{ padding: '6px 10px' }} onClick={clearCustomer} title="Mijozni bekor qilish">✕</button>
              )}
            </div>

            {customerDropdownOpen && (
              <div
                className="card"
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  zIndex: 20,
                  marginTop: 4,
                  maxHeight: 220,
                  overflowY: 'auto',
                  padding: 6,
                }}
              >
                {canAddCustomer && (
                  <button
                    type="button"
                    className="btn"
                    style={{ width: '100%', marginBottom: 6 }}
                    onClick={openQuickAdd}
                  >
                    + Yangi mijoz qo'shish
                  </button>
                )}
                {filteredCustomers.map((c) => (
                  <div
                    key={c.id}
                    onClick={() => selectCustomer(c)}
                    style={{
                      padding: '8px 10px',
                      cursor: 'pointer',
                      borderRadius: 6,
                      display: 'flex',
                      justifyContent: 'space-between',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--border)')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    <span>{c.full_name}{c.telegram_blocked ? ' 📵' : c.telegram_linked ? ' 📱' : ''}{c.overdue_debt ? <b style={{ color: 'var(--red)' }}> ⛔ qora ro'yxat</b> : null}</span>
                    <span style={{ color: 'var(--text-dim)', fontSize: 12 }}>{c.phone}</span>
                  </div>
                ))}
                {filteredCustomers.length === 0 && (
                  <div style={{ padding: '8px 10px', color: 'var(--text-dim)', fontSize: 13 }}>Mijoz topilmadi</div>
                )}
              </div>
            )}
            {/* (2026-12-08) Tanlangan mijozga bot xabari bormasligini oldindan aytamiz. */}
            {(() => {
              const sc = activeCart.customerId ? customers.find((c) => c.id == activeCart.customerId) : null;
              if (!sc) return null;
              let limBox = null;
              const lim = debtLimit(sc);
              if (lim) limBox = <div className={`limit-note${lim.left < 0 ? ' is-over' : ''}`}>📒 Qarz limiti {money(lim.limit)}, qarzi {money(lim.debt)}. {lim.left > 0 ? `Yana ${money(lim.left)} mumkin` : lim.left < 0 ? `Limitdan ${money(-lim.left)} oshgan` : "Limit to'ldi"}</div>;
              const bl = blacklistInfo(sc.id);
              const blBox = bl ? <div className="blacklist-warn">⛔ <b>Qora ro'yxatda</b> — qarz muddati o'tgan: {bl.debt} (muddat: {bl.due}). Qarzga sotishdan oldin o'ylab ko'ring.</div> : null;
              if (blBox) return <>{limBox}{blBox}{sc.telegram_blocked ? <div className="bot-warn">📵 Mijoz botni o'chirgan — xabar bormaydi</div> : !sc.telegram_linked ? <div className="bot-warn">📵 Botga ulanmagan — xabar bormaydi</div> : null}</>;
              if (sc.telegram_blocked) return <>{limBox}<div className="bot-warn">📵 Mijoz botni o'chirgan — xabar bormaydi</div></>;
              if (!sc.telegram_linked) return <>{limBox}<div className="bot-warn">📵 Botga ulanmagan — xabar bormaydi</div></>;
              return <>{limBox}<div style={{ fontSize: 13, color: 'var(--green)', fontWeight: 700, marginTop: 4 }}>📱 Botga ulangan — chek xabari boradi</div></>;
            })()}
          </div>

          {/* (2026-12-20) Naqd · Karta · Aralash — bitta qatorda, katta (sensorli ekran). */}
          <div className={`pos-pay-sq${payPics ? ' has-pics' : ''}`} style={{ '--ustun': !wide && posZoom > 130 ? 2 : 2 + wallets.length > 4 ? 3 : 2 + wallets.length }}>
            <button className="btn" style={walletStyle({ ...looks.naqd, key: 'naqd' })} onClick={() => handleCheckout('naqd')} disabled={cart.length === 0}><i><WalletLogo id="naqd" image={looks.naqd?.image || ''} size={80} /></i>Naqd<span className="key-hint pay-key">F8</span></button>
            <button className="btn" style={walletStyle({ ...looks.karta, key: 'karta' })} onClick={() => handleCheckout('karta')} disabled={cart.length === 0}><i><WalletLogo id="karta" image={looks.karta?.image || ''} size={80} /></i>Karta<span className="key-hint pay-key">F9</span></button>
            {wallets.map((w) => <button key={w.key} className="btn" style={walletStyle(w)} onClick={() => handleCheckout(`hisob:${w.key}`)} disabled={cart.length === 0}><i><WalletLogo id={w.key} image={w.image || ''} size={80} /></i>{w.name}</button>)}
          </div>
          <div className="pos-pay-row is-one">
            <button
              type="button"
              className={`btn ${activeCart.mixedOpen ? '' : 'secondary'}`}
              disabled={cart.length === 0}
              onClick={() => {
                if (!activeCart.mixedOpen && !activeCart.mixedNaqd && !activeCart.mixedKarta) {
                  updateActiveCart({ mixedNaqd: String(total), mixedKarta: '0', mixedQr: {}, mixedOpen: true });
                } else {
                  updateActiveCart((c) => ({ mixedOpen: !c.mixedOpen }));
                }
              }}
            >
              🔀 Aralash
            </button>
            {/* (2026-12-30) Yuk yig'ish uchun qog'oz: sotuv yozilmaydi, savat joyida qoladi. */}
            <button type="button" className="btn secondary" disabled={cart.length === 0} title="Sotmasdan ro'yxatni chiqarish: yuk yig'ish uchun" onClick={() => printReceipt(buildDraftData(cart.map((it) => ({ ...it, brand: brandById(it.product_id) })), { sellerName: user?.full_name, discount: discountAmount }))}>📝 Qoralama</button>
          </div>
          {/* (34) Aralash to'lov — chekni naqd va karta o'rtasida bo'lib to'lash. */}
          <div>
            {activeCart.mixedOpen && (
              <div className="card" style={{ marginTop: 8, background: 'var(--panel-light)' }}>
                <div className="pay-fields">
                  <div className="form-row">
                    <label><WalletLogo id="naqd" size={28} /> Naqd</label>
                    <MoneyInput
                      value={activeCart.mixedNaqd}
                      onFocus={(e) => e.target.select()}
                      onChange={(v) => {
                        updateActiveCart({ mixedNaqd: v, mixedKarta: String(Math.max(0, total - (Number(v) || 0) - qrSum(activeCart.mixedQr))) });
                      }}
                    />
                  </div>
                  <div className="form-row">
                    <label><WalletLogo id="karta" size={28} /> Karta</label>
                    <MoneyInput
                      value={activeCart.mixedKarta}
                      onFocus={(e) => e.target.select()}
                      onChange={(v) => {
                        updateActiveCart({ mixedKarta: v, mixedNaqd: String(Math.max(0, total - (Number(v) || 0) - qrSum(activeCart.mixedQr))) });
                      }}
                    />
                  </div>
                  {wallets.map((w) => (
                    <div className="form-row" key={w.key}>
                      <label><WalletLogo id={w.key} size={28} /> {w.name}</label>
                      <MoneyInput
                        value={activeCart.mixedQr?.[w.key] || ''}
                        onFocus={(e) => e.target.select()}
                        onChange={(v) => {
                          const mixedQr = { ...(activeCart.mixedQr || {}), [w.key]: v };
                          updateActiveCart({ mixedQr, mixedNaqd: String(Math.max(0, total - (Number(activeCart.mixedKarta) || 0) - qrSum(mixedQr))) });
                        }}
                      />
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 12, color: mixedSum === total ? 'var(--text-dim)' : 'var(--red)', marginBottom: 8 }}>
                  Jami: {som(mixedSum)} / {som(total)}
                  {mixedSum !== total && ' — summalar mos kelmayapti'}
                </div>
                <button
                  className="btn"
                  style={{ width: '100%' }}
                  disabled={cart.length === 0 || mixedSum !== total}
                  onClick={() => handleCheckout('aralash')}
                >
                  Aralash to'lovni tasdiqlash
                </button>
              </div>
            )}
          </div>

          {/* (34) Qarzga sotishda "hozir to'langan" qismini ham naqd/karta
              bo'yicha aniqlashtirish mumkin. */}
          <div className="form-row" style={{ marginTop: 12 }}>
            {canNasiya && (<>
            <label>Qarzga sotish — hozir to'langan summa</label>
            <div className="pay-fields">
              <MoneyInput
                placeholder="💵 Naqd"
                value={activeCart.debtPaidNaqd}
                onFocus={(e) => e.target.select()}
                onChange={(v) => updateActiveCart({ debtPaidNaqd: v })}
                style={{ flex: 1 }}
              />
              <MoneyInput
                placeholder="💳 Karta"
                value={activeCart.debtPaidKarta}
                onFocus={(e) => e.target.select()}
                onChange={(v) => updateActiveCart({ debtPaidKarta: v })}
                style={{ flex: 1 }}
              />
              {wallets.map((w) => (
                <MoneyInput
                  key={w.key}
                  placeholder={`${walletIcon(w.key)} ${w.name}`}
                  value={activeCart.debtPaidQr?.[w.key] || ''}
                  onFocus={(e) => e.target.select()}
                  onChange={(v) => updateActiveCart({ debtPaidQr: { ...(activeCart.debtPaidQr || {}), [w.key]: v } })}
                />
              ))}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>
              Qarzga qoladi: {money(Math.max(0, total - (Number(activeCart.debtPaidNaqd) || 0) - (Number(activeCart.debtPaidKarta) || 0) - qrSum(activeCart.debtPaidQr)))}
            </div>

            {/* (1) To'lov muddati — tezkor tugmalar asosiy usul (kalendarga
                qo'lda sana kiritish noqulay/xato bo'lib chiqishi mumkin),
                aniq boshqa sana kerak bo'lsa pastdagi kalendar ham bor. */}
            <div className="form-row" style={{ marginTop: 8 }}>
              <label>To'lov muddati (ixtiyoriy)</label>
              {/* (2026-12-20) Bitta qatorda: Ertaga · 3 kun · 7 kun · necha kun (qo'lda). */}
              <div className="pos-due-row">
                {[
                  { label: 'Ertaga', days: 1 },
                  { label: '3 kun', days: 3 },
                  { label: '7 kun', days: 7 },
                ].map((opt) => (
                  <button
                    key={opt.days}
                    type="button"
                    className={`btn ${activeCart.debtDueDate === daysFromToday(opt.days) ? '' : 'secondary'}`}
                    onClick={() => updateActiveCart({ debtDueDate: daysFromToday(opt.days), debtDueDays: '' })}
                  >
                    {opt.label}
                  </button>
                ))}
                <input
                  type="text"
                  inputMode="numeric"
                  className="pos-due-days"
                  placeholder="__ kun"
                  value={activeCart.debtDueDays || ''}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const d = e.target.value.replace(/\D/g, '').slice(0, 3);
                    updateActiveCart({ debtDueDays: d, debtDueDate: Number(d) > 0 ? daysFromToday(Number(d)) : '' });
                  }}
                />
                {activeCart.debtDueDate && (
                  <button type="button" className="btn secondary" onClick={() => updateActiveCart({ debtDueDate: '', debtDueDays: '' })}>✕</button>
                )}
              </div>
              {activeCart.debtDueDate && (
                <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>
                  Muddat: {new Date(activeCart.debtDueDate).toLocaleDateString('uz-UZ')}
                </div>
              )}
            </div>

            <button className="btn secondary" style={{ width: '100%', marginTop: 8 }} onClick={() => handleCheckout('qarz')} disabled={cart.length === 0 || !activeCart.customerId}>
              📒 Qarzga yozish <span className="key-hint pay-key">F10</span>
            </button>
            {!activeCart.customerId && <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>Qarzga sotish uchun mijoz tanlang</div>}
            </>)}

            {/* (2026-12-13) Bot buyurtmasi — mijoz o'zi olib ketadi: mol yig'ib
                qo'yiladi (do'kon qoldig'idan band), to'lov olib ketganda
                Sotuv → «To'lovni belgilash» orqali (naqd/karta/aralash/nasiya). */}
            {activeCart.pickupAt && (
              <div className="card" style={{ padding: 12, marginTop: 12, background: '#ecfdf5', borderColor: 'var(--green)' }}>
                <div style={{ fontSize: 16, fontWeight: 800 }}>
                  🏪 Mijoz o'zi olib ketadi: {new Date(activeCart.pickupAt).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </div>
                <div style={{ fontSize: 14, color: 'var(--text-dim)', margin: '4px 0 10px' }}>
                  Mahsulot hozir yig'ib qo'yiladi va band bo'ladi. Mijoz kelganda: Sotuv pastidagi «To'lovi kutilayotganlar» → «To'lovni belgilash».
                </div>
                <button type="button" className="btn" style={{ width: '100%', minHeight: 56, fontSize: 18 }} onClick={() => handleCheckout('dastavka')} disabled={cart.length === 0}>
                  📦 Yig'ib qo'yish — to'lov olib ketganda ({money(total)})
                </button>
              </div>
            )}

            {/* (Dastavka) Mol kuryer bilan jo'natiladi, to'lov qanday bo'lishi
                hali noma'lum — "To'lov kutilmoqda" bo'lib turadi; pul kelgach
                "To'lovni belgilash" orqali naqd/karta/nasiya qilinadi. */}
            <button
              type="button"
              className="btn secondary"
              style={{ width: '100%', marginTop: 12 }}
              onClick={() => updateActiveCart((c) => ({ deliveryOpen: !c.deliveryOpen }))}
              disabled={cart.length === 0}
            >
              🚚 Dastavka (to'lov keyin) {activeCart.deliveryOpen ? '▲' : '▼'}
            </button>
            {activeCart.deliveryOpen && (
              <div className="card" style={{ padding: 12, marginTop: 8, background: 'var(--panel-light)' }}>
                <div className="form-row">
                  <label>Manzil</label>
                  <input value={activeCart.deliveryAddress || ''} onChange={(e) => updateActiveCart({ deliveryAddress: e.target.value })} placeholder="masalan: Chilonzor 5-kvartal, 12-uy" />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div className="form-row">
                    <label>Telefon</label>
                    <input value={activeCart.deliveryPhone || ''} onChange={(e) => updateActiveCart({ deliveryPhone: e.target.value })} inputMode="tel" />
                  </div>
                  <div className="form-row">
                    <label>Kuryer (ixtiyoriy)</label>
                    <input value={activeCart.deliveryCourier || ''} onChange={(e) => updateActiveCart({ deliveryCourier: e.target.value })} />
                  </div>
                </div>
                <div className="form-row">
                  <label>Izoh (ixtiyoriy)</label>
                  <input value={activeCart.deliveryNote || ''} onChange={(e) => updateActiveCart({ deliveryNote: e.target.value })} />
                </div>
                <button type="button" className="btn" style={{ width: '100%', minHeight: 56, fontSize: 18 }} onClick={() => handleCheckout('dastavka')} disabled={cart.length === 0}>
                  🚚 Jo'natish — to'lov kutilmoqda ({money(total)})
                </button>
                <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 6 }}>
                  Mahsulot hozir qoldiqdan ayiriladi. Pul hali kassaga ham, qarzga ham yozilmaydi. Pul kelganda pastdagi "Yo'ldagi dastavkalar"dan to'lovni belgilang.
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* (Dastavka) Yo'ldagi dastavkalar — to'lovi hali belgilanmagan
          barcha jo'natmalar (sanadan qat'iy nazar). */}
      {pendingSales.length > 0 && (
        <div className="card" style={{ marginTop: 16, borderColor: 'var(--blue)', borderWidth: 2 }}>
          <h3 style={{ marginTop: 0 }}>🚚 Yo'ldagi dastavkalar — to'lov kutilmoqda ({pendingSales.length} ta)</h3>
          <table className="xl-table xl-flat">
            <thead><tr><th>Chek</th><th>Sana</th><th>Kimga</th><th>Kuryer</th><th>Summa</th><th></th></tr></thead>
            <tbody>
              {pendingSales.map((s) => (
                <tr key={s.id}>
                  <td><b>#{s.id}</b></td>
                  <td>{new Date(s.created_at).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                  <td>
                    {s.customer_name || '—'}
                    {s.delivery?.address && <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>📍 {s.delivery.address}</div>}
                    {s.delivery?.phone && <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>📞 {s.delivery.phone}</div>}
                  </td>
                  <td>{s.delivery?.courier_name || '—'}</td>
                  <td>
                    <b>{som(s.pending_amount)}</b>
                    {s.customer_payment && <div><PayChoiceBadge cp={s.customer_payment} /></div>}
                  </td>
                  <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="btn" onClick={() => setSettleSale(s)}>💰 To'lovni belgilash</button>
                    <button type="button" className="btn secondary" onClick={() => navigate(`/hisobotlar?chek=${s.id}`)}>Ko'rish</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {settleSale && (
        <SettleDeliveryModal
          sale={settleSale}
          onClose={() => setSettleSale(null)}
          onDone={() => { setSettleSale(null); loadTodaySales(); setMessage("✅ To'lov belgilandi"); }}
        />
      )}

      {/* Bugungi cheklar — mijoz o'sha kuni tovar qaytarsa, chekni shu
          yerning o'zidan tez topib ochish uchun (Hisobotlar sahifasiga
          izlab borish shart emas). */}
      {payAsk && (
        <div className="modal-overlay">
          <div className="modal pay-ask" role="alertdialog" aria-label="Sotishni tasdiqlash">
            <div className="pay-ask__way">{payAsk === 'naqd' ? <><WalletLogo id="naqd" size={48} /> Naqd</> : payAsk === 'karta' ? <><WalletLogo id="karta" size={48} /> Karta</> : '📒 Qarzga'}</div>
            <div className="pay-ask__sum">{money(payAsk === 'qarz' ? Math.max(0, total - askPaid) : total)}</div>
            {payAsk === 'qarz' && <div className="pay-ask__who">{askCustomer?.full_name}{askPaid > 0 ? <small>Hozir to'landi: {money(askPaid)}</small> : null}</div>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => payKeysRef.current.no()}>Yo'q <span className="key-hint">Esc</span></button>
              <button type="button" className="btn" style={{ flex: 2 }} onClick={() => payKeysRef.current.yes()}>Sotish <span className="key-hint">Enter</span></button>
            </div>
          </div>
        </div>
      )}
      {showTodaySales && (
        <div className="modal-overlay" onClick={() => setShowTodaySales(false)}>
          <div className="modal modal--wide today-sales" role="dialog" aria-label="Bugungi cheklar" onClick={(e) => e.stopPropagation()}>
            <div className="today-head">
              <h3>🧾 Bugungi cheklar ({todaySales.length + offlineQueue.length} ta)</h3>
              <button type="button" className="btn secondary" onClick={() => setShowTodaySales(false)}>✕ Yopish</button>
            </div>
          <table className="xl-table xl-flat" style={{ marginTop: 10 }}>
            <thead><tr><th>Chek</th><th>Vaqt</th><th>Mijoz</th><th>To'lov</th><th>Jami</th><th></th></tr></thead>
            <tbody>
              {[...offlineQueue].reverse().map((e) => (
                <tr key={e.uid} style={{ background: '#fff7ed' }}>
                  <td><b>⏳ {e.ref}</b></td>
                  <td>{new Date(e.at).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' })}</td>
                  <td>{e.receipt.customerName || '—'}</td>
                  <td>Hali yuborilmagan</td>
                  <td><b>{som(e.receipt.sale.total_amount)}</b></td>
                  <td>
                    <button type="button" className="btn secondary" onClick={() => printReceipt(lastReceiptData(e.receipt))}>🖨️ Chek</button>
                  </td>
                </tr>
              ))}
              {todaySales.map((s) => (
                <tr key={s.id}>
                  <td><b>#{s.id}</b></td>
                  <td>{new Date(s.created_at).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' })}</td>
                  <td>{s.customer_name || '—'}</td>
                  <td>{s.payment_type === 'kutilmoqda' ? "🚚 Kutilmoqda" : payTypeName(s, PAYMENT_LABELS)}</td>
                  <td>
                    <b>{som(s.total_amount)}</b>
                    {/* (2026-12-19) Qaytarish bo'lgan chek — kassada ham ko'rinadi. */}
                    {Array.isArray(s.return_history) && s.return_history.length > 0 && (
                      <span className={`badge ${s.fully_returned ? 'red' : 'orange'}`} style={{ marginLeft: 6 }}>
                        ↩ {s.fully_returned ? "to'liq qaytgan" : `qaytgan −${som(s.return_history.reduce((t, r) => t + Number(r.returnedValue || 0), 0))}`}
                      </span>
                    )}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button type="button" className="btn secondary" style={{ marginRight: 6 }} onClick={() => reprintSale(s)} title="Chekni qayta chop etish">
                      🖨️ Chek
                    </button>
                    {s.can_move && <button type="button" className="btn secondary" style={{ marginRight: 6 }} title="Chekni mijozga o'tkazish" onClick={() => setMoveSale(s)}>👤 {s.customer_name ? 'Boshqa mijozga' : 'Mijozga'}</button>}
                    {canOpenSale && (
                      <button type="button" className="btn secondary" onClick={() => navigate(`/hisobotlar?chek=${s.id}`)}>
                        Ko'rish / qaytarish
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {todaySales.length === 0 && offlineQueue.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-dim)' }}>Bugun hali sotuv yo'q</td></tr>}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {allCheks && <AllCheks canReturn={can('qaytarish')} onClose={() => setAllCheks(false)} onOpen={(id, back) => navigate(`/hisobotlar?${new URLSearchParams(back ? { chek: id, qaytar: 1 } : { chek: id })}`)} />}
      {moveSale && <SaleMoveModal sale={moveSale} onClose={() => setMoveSale(null)} onDone={() => { setMoveSale(null); loadTodaySales(); }} />}

      {/* (20) Mobilda savatni ochish uchun pastda suzuvchi tugma. Katta
          ekranda CSS orqali yashiriladi (savat allaqachon ko'rinib turadi). */}
      <button type="button" className="pos-cart-toggle" onClick={() => setCartDrawerOpen(true)}>
        <span>🛒 {activeCart.label}: {cart.length} ta</span>
        <strong>{money(total)}</strong>
      </button>

      {quickAddOpen && (
        <div className="modal-overlay" onClick={() => setQuickAddOpen(false)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleQuickAddSave}>
            <h3 style={{ marginTop: 0 }}>Yangi mijoz</h3>
            <div className="form-row">
              <label>Ism familiya *</label>
              <input
                required
                autoFocus
                value={quickAddForm.full_name}
                onChange={(e) => setQuickAddForm({ ...quickAddForm, full_name: e.target.value })}
              />
            </div>
            <div className="form-row">
              <label>Telefon</label>
              <input
                value={quickAddForm.phone}
                onChange={(e) => setQuickAddForm({ ...quickAddForm, phone: e.target.value })}
                placeholder="+998 90 123 45 67"
              />
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setQuickAddOpen(false)}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }}>Saqlash va tanlash</button>
            </div>
          </form>
        </div>
      )}

      {saving && (
        <div className="modal-overlay sale-saving" style={{ zIndex: 220 }}>
          <div className="modal" style={{ maxWidth: 340, textAlign: 'center', fontSize: 20, fontWeight: 800 }}>⏳ Chek yozilmoqda...</div>
        </div>
      )}

      {lastReceipt && (
        <div className="modal-overlay" onClick={closeLastReceipt}>
          <div className="modal receipt-modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>✅ Chek {lastReceipt.sale.id ? `#${lastReceipt.sale.id}` : lastReceipt.sale.offline?.ref}</h3>
            {!lastReceipt.sale.id && (
              <div className="card" style={{ padding: 10, marginBottom: 10, borderColor: '#c2410c', fontWeight: 700 }}>
                📴 Internet yo'q — chek qurilmada saqlandi, o'zi yuboriladi
              </div>
            )}
            <table className="xl-table xl-flat">
              <thead><tr><th>Mahsulot</th><th>Miqdor</th><th>Summa</th></tr></thead>
              <tbody>
                {lastReceipt.items.map((it, i) => (
                  <tr key={i}>
                    <td>
                      {saleItemName(it)}
                      {saleBrand(it) && <div style={{ fontWeight: 800 }}>{saleBrand(it)}</div>}
                      {Number(it.warranty_days) > 0 && (
                        <div style={{ fontSize: 11, color: 'var(--accent)' }}>🛡️ {it.warranty_days} kun kafolat</div>
                      )}
                    </td>
                    <td>{it.quantity} {it.display_unit && it.display_unit !== 'dona' ? it.display_unit : ''}</td>
                    <td>{som(it.total_price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: 18, margin: '10px 0' }}>
              <span>Jami</span><span>{money(lastReceipt.sale.total_amount)}</span>
            </div>
            {Number(lastReceipt.sale.pending_amount) > 0 && (
              <div className="card" style={{ padding: 10, marginBottom: 10, borderColor: 'var(--blue)', fontWeight: 700 }}>
                🚚 Dastavka — to'lov kutilmoqda: {money(lastReceipt.sale.pending_amount)}
              </div>
            )}
            {lastReceipt.batches && <BatchAsk rows={lastReceipt.batches} />}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn receipt-big-btn" style={{ flex: 2 }} onClick={printLastReceiptAndClose}>
                🖨️ Chop etish
                <div className="receipt-key-hint">klaviaturada: +</div>
              </button>
              <button type="button" className="btn secondary receipt-big-btn" style={{ flex: 1 }} onClick={closeLastReceipt}>
                Yopish
                <div className="receipt-key-hint">Enter</div>
              </button>
            </div>
            <button
              type="button"
              className="btn secondary"
              style={{ width: '100%', marginTop: 10 }}
              onClick={() => downloadReceiptPdf(lastReceiptData(lastReceipt), `chek-${lastReceipt.sale.id || lastReceipt.sale.offline?.ref}.pdf`)}
            >
              ⬇️ PDF yuklab olish
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
