import { branchKey } from '../lib/branch.js';
import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { printReceipt, downloadReceiptPdf } from '../lib/receipt.js';
import { isAlertSoundOn, setAlertSoundOn, playAlertSound } from '../components/BotOrderAlerts.jsx';
import { useXlHead } from '../lib/xlHead.js';
import { som } from '../lib/som.js';

// ---------------------------------------------------------------------
// (2026-12-13) 🛍 BOT BUYURTMALARI (bot-magazin).
//
// Mijoz Telegram botda ro'yxat yuboradi → do'kondagi mollardan tanlaydi →
// narx so'raydi → ega botda tasdiqlaydi (chegirma bilan bo'lishi mumkin) →
// mijoz «Ha» desa (dastavka yoki olib ketish) — buyurtma shu yerda
// «Tasdiqlandi» bo'lib turadi. «🛒 Kassaga yuklash» — yangi savat ochiladi
// (mijoz, mollar, kelishilgan narx va chegirma, dastavka manzili bilan).
// Sotilgach buyurtma o'zi «Sotildi» bo'ladi.
//
// Mol bron qilinmaydi: qoldiq faqat kassada sotilganda kamayadi.
// ---------------------------------------------------------------------

const CARTS_STORAGE_KEY = branchKey('gm0064_pos_carts_v2');
const MAX_CARTS = 5;

function money(n) {
  return `${Math.round(Number(n) || 0).toLocaleString('ru-RU').replace(/ /g, ' ')} so'm`;
}
function q(n) {
  return String(Math.round((Number(n) || 0) * 1000) / 1000);
}
function dateTime(iso) {
  return iso ? new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
}

const STATUS_STYLE = {
  confirmed: 'green',
  pricing: 'orange',
  offered: 'blue',
  sold: '',
  declined: 'red',
  rejected: 'red',
  cancelled: 'red',
  reserved: 'blue',
  cancel_requested: 'red',
};

// (2026-12-13) Bekor qilsa bo'ladigan (hali yopilmagan) buyurtmalar.
const CANCELLABLE = ['pricing', 'offered', 'confirmed', 'reserved', 'cancel_requested'];

function pickupText(iso) {
  return iso ? new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
}

// Buyurtma hali ochiq (sotilmagan/yopilmagan) — do'kondagi qoldiq shu holatda muhim.
const OPEN_STATUSES = ['pricing', 'offered', 'confirmed'];

// (2026-12-13) Buyurtmaning to'liq tarixi — vaqt bo'yicha.
function timeline(o) {
  const t = [];
  t.push({ at: o.created_at, text: 'Mijoz botda buyurtma ochdi' });
  if (o.requested_at) t.push({ at: o.requested_at, text: `Narx so'radi — ${o.items.length} ta mahsulot, narx bo'yicha ${money(o.subtotal)}` });
  if (o.priced_at) t.push({ at: o.priced_at, text: `${o.priced_by || 'Ega'} narx yubordi: ${money(o.final_total)}${Number(o.discount) > 0 ? ` (chegirma ${money(o.discount)})` : ''}` });
  if (o.rejected_at) t.push({ at: o.rejected_at, text: `Buyurtma rad etildi (narx berilmadi)${o.rejected_by ? ` — ${o.rejected_by}` : ''}` });
  if (o.declined_at) t.push({ at: o.declined_at, text: `Mijoz voz kechdi${o.decline_reason ? ` — sabab: ${o.decline_reason}` : ''}` });
  if (o.confirmed_at) t.push({ at: o.confirmed_at, text: `Mijoz «Ha» dedi — ${o.delivery_type === 'dastavka' ? `dastavka: ${o.address || '—'}` : "o'zi olib ketadi"}` });
  if (o.reserved_at) t.push({ at: o.reserved_at, text: `Mol yig'ib qo'yildi (band) — Chek #${o.sale_id}, to'lov olib ketganda` });
  if (o.overdue_at) t.push({ at: o.overdue_at, text: '⏰ Mijoz belgilangan vaqtda kelmadi — botda so\'raldi' });
  if (o.rescheduled_at) t.push({ at: o.rescheduled_at, text: `Mijoz olib ketish vaqtini o'zgartirdi → ${pickupText(o.pickup_at)}${o.reschedule_count > 1 ? ` (${o.reschedule_count}-marta)` : ''}` });
  if (o.cancel_requested_at) t.push({ at: o.cancel_requested_at, text: `🛑 Mijoz bekor qilishni so'radi — sabab: ${o.cancel_request_reason || '—'}` });
  if (o.cancelled_at) t.push({ at: o.cancelled_at, text: `Bekor qilindi${o.cancelled_by ? ` (${o.cancelled_by})` : ''}${o.cancel_reason ? ` — sabab: ${o.cancel_reason}` : ''}` });
  if (o.sold_at) t.push({ at: o.sold_at, text: `Kassada sotildi (to'lov qilindi) — Chek #${o.sale_id}` });
  return t.filter((x) => x.at).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

// Chek printeri (72 mm) va PDF uchun — Posway'dagi kirim hujjati formatida.
function orderReceiptData(o) {
  const subtitleLines = [new Date(o.requested_at || o.created_at).toLocaleString('uz-UZ'), `Mijoz: ${o.customer_name}`];
  if (o.customer_phone) subtitleLines.push(`Tel: ${o.customer_phone}`);
  if (o.delivery_type) subtitleLines.push(o.delivery_type === 'dastavka' ? `Dastavka: ${o.address || '-'}` : "O'zi olib ketadi");
  subtitleLines.push(`Holati: ${o.status_label}${o.sale_id ? ` (Chek #${o.sale_id})` : ''}`);
  const rows = o.items.map((it) => [it.product_name, `${q(it.qty)} ${it.unit}`, money(it.qty * it.unit_price)]);
  const rowNotes = o.items.map((it) => `1 ta: ${money(it.unit_price)}`);
  const totals = [{ label: "Narx bo'yicha", value: money(o.subtotal) }];
  if (Number(o.discount) > 0) totals.push({ label: 'Chegirma', value: '-' + money(o.discount), danger: true });
  if (o.final_total != null) totals.push({ label: 'Kelishilgan summa', value: money(o.final_total), bold: true });
  const footerLines = [];
  if (o.decline_reason) footerLines.push(`Mijoz sababi: ${o.decline_reason}`);
  if (o.cancel_reason) footerLines.push(`Bekor qilish sababi: ${o.cancel_reason}`);
  footerLines.push('Telegram bot orqali buyurtma');
  return {
    title: `Bot buyurtmasi #${o.id}`,
    subtitleLines,
    columns: ['Mahsulot', 'Soni', 'Summa'],
    rows,
    rowNotes,
    rowNoteIcon: '',
    totals,
    footerLines,
  };
}

function roundTo1000(n) {
  return Math.max(1000, Math.round(n / 1000) * 1000);
}

// (2026-12-13) Narxni Posway'dan berish — Telegram botdagi tugmalar bilan bir
// xil: shu narxda / −3% / −5% / −10% / o'zim yozaman / rad etish.
function PricePanel({ order, onDone }) {
  const [total, setTotal] = useState(String(order.subtotal || ''));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const value = Number(String(total).replace(/[^\d]/g, '')) || 0;
  const disc = Math.max(0, (order.subtotal || 0) - value);

  async function send() {
    if (!(value > 0) || value > order.subtotal) {
      setMsg(`❌ Summa 1 dan ${money(order.subtotal)} gacha bo'lishi kerak`);
      return;
    }
    setBusy(true);
    setMsg('');
    try {
      await api.offerBotOrder(order.id, value);
      onDone?.();
    } catch (e) {
      setMsg('❌ ' + e.message);
    } finally {
      setBusy(false);
    }
  }

  async function reject() {
    if (!window.confirm(`Buyurtma #${order.id} rad etilsinmi? Mijozga "bajara olmaymiz" xabari boradi.`)) return;
    setBusy(true);
    setMsg('');
    try {
      await api.rejectBotOrder(order.id);
      onDone?.();
    } catch (e) {
      setMsg('❌ ' + e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ marginTop: 12, padding: 14, borderRadius: 12, background: '#fff7ed', border: '2px solid #fdba74' }}>
      <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 8 }}>💰 Mijozga narx yuborish</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => setTotal(String(order.subtotal))}>Shu narxda</button>
        {[3, 5, 10].map((p) => (
          <button key={p} type="button" className="btn secondary" disabled={busy} onClick={() => setTotal(String(Math.min(order.subtotal, roundTo1000(order.subtotal * (1 - p / 100)))))}>
            −{p}%
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          inputMode="numeric"
          value={total}
          onChange={(e) => setTotal(e.target.value.replace(/[^\d]/g, ''))}
          style={{ maxWidth: 220, fontSize: 20, fontWeight: 800 }}
        />
        <span style={{ fontSize: 16, fontWeight: 700 }}>
          = {money(value)}{disc > 0 ? ` (chegirma ${money(disc)})` : ''}
        </span>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
        <button type="button" className="btn" style={{ fontSize: 17 }} disabled={busy} onClick={send}>
          {busy ? '...' : '✅ Mijozga yuborish'}
        </button>
        <button type="button" className="btn danger" disabled={busy} onClick={reject}>❌ Rad etish</button>
      </div>
      {msg && <div style={{ marginTop: 8, fontWeight: 700 }}>{msg}</div>}
      <div style={{ marginTop: 8, fontSize: 14, color: 'var(--text-dim)' }}>
        Mijoz faqat bitta umumiy summani ko'radi. Telegram botdagi tugmalar ham ishlayveradi — qaysi biri birinchi bosilsa, o'sha.
      </div>
    </div>
  );
}

const TABS = [
  { key: 'confirmed', label: '✅ Sotishga tayyor' },
  { key: 'reserved', label: "📦 Yig'ilgan" },
  { key: 'waiting', label: '⏳ Jarayonda' },
  { key: 'all', label: '📋 Hammasi' },
];

function emptyCart(label) {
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
    debtDueDate: '',
    mixedOpen: false,
    mixedNaqd: '',
    mixedKarta: '',
  };
}

// Buyurtmani kassadagi yangi savatga yozadi (Sotuv sahifasi ochilganda
// localStorage'dan o'qiydi). Shu buyurtma savatda allaqachon bo'lsa — o'sha
// savat faollashtiriladi, ikkinchi marta qo'shilmaydi.
function loadIntoKassa(order) {
  let state = null;
  try {
    state = JSON.parse(localStorage.getItem(CARTS_STORAGE_KEY) || 'null');
  } catch {
    state = null;
  }
  if (!state || !Array.isArray(state.carts) || state.carts.length === 0) state = { carts: [], activeIndex: 0 };

  const existing = state.carts.findIndex((c) => Number(c.botOrderId) === Number(order.id));
  if (existing >= 0) {
    state.activeIndex = existing;
    localStorage.setItem(CARTS_STORAGE_KEY, JSON.stringify(state));
    return { ok: true, reused: true };
  }

  const items = order.items
    .filter((it) => !it.deleted && it.shop_qty > 0)
    .map((it) => ({
      line_id: Math.random().toString(36).slice(2),
      product_id: it.product_id,
      product_name: it.product_name,
      unit_price: Number(it.unit_price) || 0,
      original_price: Number(it.unit_price) || 0,
      quantity: Math.min(Number(it.qty) || 1, Number(it.shop_qty) || 0),
      max: Number(it.shop_qty) || 0,
      warranty_days: String(it.warranty_days ?? 1),
      mode: null,
      unit: it.unit || 'dona',
      whole_size: null,
    }));
  if (items.length === 0) return { ok: false, error: "Buyurtmadagi mollarning hech biri do'konda qolmagan." };

  const cart = {
    ...emptyCart(`🛍 #${order.id}`),
    cart: items,
    customerId: order.customer_id,
    customerSearch: order.customer_name,
    discountType: Number(order.discount) > 0 ? 'fixed' : 'none',
    discountValue: Number(order.discount) > 0 ? String(Math.round(order.discount)) : '',
    botOrderId: order.id,
  };
  if (order.delivery_type === 'olib_ketish') {
    // (2026-12-13) Olib ketadi: savatda «📦 Yig'ib qo'yish» tugmasi chiqadi.
    cart.pickupAt = order.pickup_at || new Date().toISOString();
    cart.deliveryPhone = order.customer_phone || '';
    cart.deliveryNote = `Bot buyurtmasi #${order.id} — o'zi olib ketadi`;
  }
  if (order.delivery_type === 'dastavka') {
    cart.deliveryOpen = true;
    cart.deliveryAddress = order.address || '';
    cart.deliveryPhone = order.customer_phone || '';
    cart.deliveryNote = `Bot buyurtmasi #${order.id}`;
  }

  // Bo'sh savat bo'lsa — o'sha o'rniga yoziladi.
  const emptyIdx = state.carts.findIndex((c) => !c.cart || c.cart.length === 0);
  if (emptyIdx >= 0) {
    state.carts[emptyIdx] = cart;
    state.activeIndex = emptyIdx;
  } else {
    if (state.carts.length >= MAX_CARTS) return { ok: false, error: `Kassada ${MAX_CARTS} ta savat band. Bittasini sotib yoki tozalab, qayta urinib ko'ring.` };
    state.carts.push(cart);
    state.activeIndex = state.carts.length - 1;
  }
  localStorage.setItem(CARTS_STORAGE_KEY, JSON.stringify(state));
  const lost = order.items.length - items.length;
  const short = order.items.filter((it) => !it.deleted && it.shop_qty > 0 && Number(it.qty) > Number(it.shop_qty)).length;
  return { ok: true, lost, short };
}

function SettingsBox({ settings, onSaved }) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const [minItems, setMinItems] = useState(String(settings.min_items));
  const [grace, setGrace] = useState(String(settings.pickup_grace_minutes ?? 60));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const dirty = enabled !== settings.enabled || Number(minItems) !== Number(settings.min_items) || Number(grace) !== Number(settings.pickup_grace_minutes ?? 60);

  async function save() {
    setBusy(true);
    setMsg('');
    try {
      const r = await api.saveBotShopSettings({ enabled, min_items: Number(minItems) || 1, pickup_grace_minutes: Number(grace) || 60 });
      onSaved(r.settings);
      setMsg('✅ Saqlandi');
    } catch (e) {
      setMsg('❌ ' + e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <h3 style={{ marginTop: 0 }}>⚙️ Bot-magazin sozlamalari</h3>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 17, fontWeight: 700, marginBottom: 10 }}>
        <input type="checkbox" style={{ width: 22, height: 22 }} checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Botda «🛍 Buyurtma berish» ishlasin
      </label>
      <div className="form-row" style={{ maxWidth: 360 }}>
        <label>Narxlatish uchun kamida nechta mahsulot</label>
        <input type="number" min="1" max="100" value={minItems} onChange={(e) => setMinItems(e.target.value)} />
      </div>
      <div className="form-row" style={{ maxWidth: 360 }}>
        <label>Olib ketishga kelmasa — necha daqiqadan keyin xabar (odatda 60)</label>
        <input type="number" min="5" max="1440" value={grace} onChange={(e) => setGrace(e.target.value)} />
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <button className="btn" disabled={busy || !dirty} onClick={save}>{busy ? 'Saqlanmoqda...' : 'Saqlash'}</button>
        {msg && <span>{msg}</span>}
      </div>
    </div>
  );
}

// Manzil matni va (bo'lsa) lokatsiya havolasi.
function AddressText({ text }) {
  const m = /📍 (https?:\/\/\S+)/.exec(text || '');
  const rest = String(text || '').replace(m?.[0] || '', '').trim();
  return <>{rest}{m && <>{rest ? ' ' : ''}<a href={m[1]} target="_blank" rel="noreferrer">📍 xaritada ochish</a></>}{!rest && !m && '—'}</>;
}

export default function BotOrders() {
  const xlHeadRef = useXlHead(); // (2026-12-18) Excel ko'rinishi: qotib turadigan tepa qism
  const navigate = useNavigate();
  const { user, can } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canPrice = isAdmin || can('chegirma');
  const refreshAll = () => {
    load();
    window.dispatchEvent(new Event('posway-botorders-changed'));
  };
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('confirmed');
  const [showSettings, setShowSettings] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [detail, setDetail] = useState(null);
  const [soundOn, setSoundOn] = useState(isAlertSoundOn());
  const [searchParams, setSearchParams] = useSearchParams();

  function load() {
    api.listBotOrders().then((r) => { setData(r); setErr(''); }).catch((e) => setErr(e.message));
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    window.addEventListener('posway-botorders-changed', load);
    return () => {
      clearInterval(t);
      window.removeEventListener('posway-botorders-changed', load);
    };
  }, []);

  // Bildirishnoma bosilsa (?ochish=5) — o'sha buyurtma batafsil ochiladi.
  const openId = searchParams.get('ochish');
  useEffect(() => {
    if (!openId || !data) return;
    const o = data.orders.find((x) => String(x.id) === String(openId));
    if (o) setDetail(o);
    setSearchParams({}, { replace: true });
  }, [openId, data]); // eslint-disable-line react-hooks/exhaustive-deps

  // Batafsil oynasi ochiq bo'lsa — yangilangan ma'lumot bilan almashtiramiz.
  const detailFresh = detail && data ? data.orders.find((x) => x.id === detail.id) || detail : detail;

  function toKassa(order) {
    const r = loadIntoKassa(order);
    if (!r.ok) {
      setNotice('❌ ' + r.error);
      return;
    }
    navigate('/sotuv');
  }

  async function doCancel() {
    setBusy(true);
    try {
      await api.cancelBotOrder(cancelling.id, reason.trim());
      setCancelling(null);
      setReason('');
      load();
      window.dispatchEvent(new Event('posway-botorders-changed'));
    } catch (e) {
      setNotice('❌ ' + e.message);
    } finally {
      setBusy(false);
    }
  }

  const orders = data?.orders || [];
  const inTab = (o, key) => (key === 'all' ? true
    : key === 'confirmed' ? o.status === 'confirmed' || o.status === 'cancel_requested'
      : key === 'reserved' ? o.status === 'reserved'
        : o.status === 'pricing' || o.status === 'offered');
  const shown = orders.filter((o) => inTab(o, tab));
  const countOf = (key) => orders.filter((o) => inTab(o, key)).length;

  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={xlHeadRef}>
        <h2 style={{ margin: 0 }}>🛍 Bot buyurtmalari</h2>
        {isAdmin && data && (
          <button className="btn secondary" onClick={() => setShowSettings((v) => !v)}>⚙️ Sozlamalar</button>
        )}
      </div>

      <p style={{ color: 'var(--text-dim)', marginTop: 0 }}>
        Mijozlar Telegram botda «🛍 Buyurtma berish» orqali ro'yxat yuboradi. Narxni shu yerda yoki Telegram botda tasdiqlaysiz, mijoz «Ha» desa — buyurtma shu yerga «Sotishga tayyor» bo'lib tushadi. Dastavka — kassaga yuklab jo'natiladi. O'zi olib ketadigan buyurtma — «📦 Yig'ib qo'yish» (mol band bo'ladi), to'lov mijoz kelganda belgilanadi.
      </p>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>
          <input
            type="checkbox"
            style={{ width: 20, height: 20 }}
            checked={soundOn}
            onChange={(e) => { setAlertSoundOn(e.target.checked); setSoundOn(e.target.checked); }}
          />
          🔔 Yangi buyurtmada ovoz chalsin (shu kompyuterda)
        </label>
        <button type="button" className="btn secondary" style={{ padding: '4px 12px' }} onClick={playAlertSound}>🔊 Sinab ko'rish</button>
      </div>

      {err && <div className="card" style={{ borderColor: 'var(--red)', marginBottom: 12 }}>❌ {err}</div>}
      {notice && (
        <div className="card" style={{ borderColor: 'var(--red)', marginBottom: 12, display: 'flex', justifyContent: 'space-between' }}>
          <span>{notice}</span>
          <button className="btn secondary" style={{ padding: '2px 10px' }} onClick={() => setNotice('')}>✕</button>
        </div>
      )}

      {showSettings && data && <SettingsBox settings={data.settings} onSaved={(s) => setData((d) => ({ ...d, settings: s }))} />}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        {TABS.map((t) => (
          <button key={t.key} className={tab === t.key ? 'btn' : 'btn secondary'} style={{ fontSize: 16 }} onClick={() => setTab(t.key)}>
            {t.label}{t.key !== 'all' ? ` (${countOf(t.key)})` : ''}
          </button>
        ))}
      </div>

      {!data && !err && <div className="card">Yuklanmoqda...</div>}
      {data && shown.length === 0 && (
        <div className="card" style={{ color: 'var(--text-dim)' }}>
          {tab === 'confirmed' ? "Hozir sotishga tayyor buyurtma yo'q." : tab === 'reserved' ? "Yig'ib qo'yilgan buyurtma yo'q." : tab === 'waiting' ? "Jarayondagi buyurtma yo'q." : "Hali bot orqali buyurtma kelmagan."}
        </div>
      )}

      {shown.map((o) => (
        <div key={o.id} className="card" style={{ marginBottom: 14, borderLeft: o.status === 'confirmed' ? '5px solid var(--green)' : undefined }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <div style={{ fontSize: 19, fontWeight: 800 }}>
              Buyurtma #{o.id}{' '}
              <span className={`badge ${STATUS_STYLE[o.status] || ''}`}>{o.status_label}</span>
              {o.sale_id && <span className="badge" style={{ marginLeft: 6 }}>Chek #{o.sale_id}</span>}
            </div>
            <div style={{ color: 'var(--text-dim)' }}>{dateTime(o.confirmed_at || o.requested_at || o.created_at)}</div>
          </div>

          <div style={{ marginTop: 8, fontSize: 16 }}>
            👤 <b>{o.customer_name}</b>{o.customer_phone ? ` — ${o.customer_phone}` : ''}
          </div>
          {o.delivery_type && (
            <div style={{ marginTop: 4, fontSize: 16 }}>
              {o.delivery_type === 'dastavka' ? (
                <>🚚 Dastavka: <AddressText text={o.address} /></>
              ) : (
                <>🏪 O'zi olib ketadi: <b>{pickupText(o.pickup_at)}</b>{o.overdue && <span className="badge red" style={{ marginLeft: 8 }}>⏰ kelmadi</span>}</>
              )}
            </div>
          )}
          {o.status === 'reserved' && (
            <div style={{ marginTop: 6, padding: 10, borderRadius: 10, background: '#eff6ff', fontWeight: 700 }}>
              📦 Mol yig'ib qo'yilgan (band) — Chek #{o.sale_id}. Mijoz kelganda: Sotuv → pastdagi «To'lovi kutilayotganlar» → «To'lovni belgilash».
            </div>
          )}
          {o.status === 'cancel_requested' && (
            <div style={{ marginTop: 6, padding: 10, borderRadius: 10, background: '#fef2f2', color: 'var(--red)', fontWeight: 700 }}>
              🛑 Mijoz bekor qilmoqchi. Sabab: {o.cancel_request_reason || '—'}
              {o.sale_id ? ` — tasdiqlasangiz yig'ilgan mol (Chek #${o.sale_id}) qoldiqqa qaytadi.` : ''}
            </div>
          )}
          {o.decline_reason && <div style={{ marginTop: 4, color: 'var(--red)' }}>Mijoz sababi: {o.decline_reason}</div>}
          {o.cancel_reason && <div style={{ marginTop: 4, color: 'var(--red)' }}>Bekor qilish sababi: {o.cancel_reason}</div>}

          {o.items.length > 0 ? (
            <div className="x-scroll" style={{ marginTop: 10 }}>
              <table className="stack-table xl-table">
                <thead>
                  <tr><th>Mahsulot</th><th>Soni</th><th>Narxi</th><th>Summa</th><th>Do'konda</th></tr>
                </thead>
                <tbody>
                  {o.items.map((it) => (
                    <tr key={it.product_id}>
                      <td data-label="Mahsulot">
                        {it.product_name}
                        {it.deleted && <span className="badge red" style={{ marginLeft: 6 }}>o'chirilgan</span>}
                        {!it.deleted && it.current_price != null && Math.abs(it.current_price - it.unit_price) > 0.5 && (
                          <div style={{ fontSize: 13, color: '#c2410c' }}>Hozirgi narx: {som(it.current_price)}</div>
                        )}
                      </td>
                      <td data-label="Soni">{q(it.qty)} {it.unit}</td>
                      <td data-label="Narxi">{som(it.unit_price)}</td>
                      <td data-label="Summa">{som(it.qty * it.unit_price)}</td>
                      {OPEN_STATUSES.includes(o.status) ? (
                        <td data-label="Do'konda" style={{ color: it.shop_qty < it.qty ? 'var(--red)' : undefined, fontWeight: 700 }}>
                          {q(it.shop_qty)}{it.shop_qty < it.qty ? ' ⚠️' : ''}
                        </td>
                      ) : (
                        <td data-label="Do'konda" style={{ color: 'var(--text-dim)' }}>—</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ marginTop: 8, color: 'var(--text-dim)' }}>
              So'ralgan: {o.lines.map((l) => l.query).join(', ') || '—'}
            </div>
          )}

          {o.subtotal != null && (
            <div style={{ marginTop: 10, fontSize: 17 }}>
              {Number(o.discount) > 0 && <div>Narx bo'yicha: {money(o.subtotal)} • chegirma: −{money(o.discount)}</div>}
              <div style={{ fontWeight: 800, fontSize: 19 }}>
                {o.final_total != null ? `Kelishilgan summa: ${money(o.final_total)}` : `Narx bo'yicha: ${money(o.subtotal)} (narx hali tasdiqlanmagan)`}
              </div>
            </div>
          )}
          {o.status === 'pricing' && (canPrice
            ? <PricePanel key={`pp${o.id}`} order={o} onDone={refreshAll} />
            : <div style={{ marginTop: 8, color: '#c2410c', fontWeight: 700 }}>⏳ Narxni do'kon egasi tasdiqlashi kerak.</div>
          )}
          {o.status === 'offered' && (
            <div style={{ marginTop: 8, color: 'var(--blue)', fontWeight: 700 }}>Narx mijozga yuborilgan — javobini kutyapmiz.</div>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
            {o.status === 'confirmed' && (
              <button className="btn" style={{ fontSize: 17, padding: '10px 18px' }} onClick={() => toKassa(o)}>
                {o.delivery_type === 'olib_ketish' ? "📦 Kassada yig'ib qo'yish" : '🛒 Kassaga yuklash'}
              </button>
            )}
            {o.status === 'reserved' && (
              <button className="btn" style={{ fontSize: 17, padding: '10px 18px' }} onClick={() => navigate('/sotuv')}>💰 Mijoz keldi — to'lovga</button>
            )}
            <button className="btn secondary" onClick={() => setDetail(o)}>👁 Batafsil</button>
            {CANCELLABLE.includes(o.status) && (
              <button className="btn danger" onClick={() => { setCancelling(o); setReason(o.cancel_request_reason || ''); }}>
                {o.status === 'cancel_requested' ? '✅ Bekor qilishni tasdiqlash' : '❌ Bekor qilish'}
              </button>
            )}
          </div>
        </div>
      ))}

      {detailFresh && (
        <div className="modal-overlay" onClick={() => setDetail(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 760 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0 }}>
                🛍 Bot buyurtmasi #{detailFresh.id}{' '}
                <span className={`badge ${STATUS_STYLE[detailFresh.status] || ''}`}>{detailFresh.status_label}</span>
              </h3>
              <button className="btn secondary" onClick={() => setDetail(null)}>✕ Yopish</button>
            </div>

            <div style={{ marginTop: 12, fontSize: 17, lineHeight: 1.6 }}>
              <div>👤 <b>{detailFresh.customer_name}</b>{detailFresh.customer_phone ? ` — ${detailFresh.customer_phone}` : ''}</div>
              {detailFresh.delivery_type === 'dastavka' && (
                <div>
                  🚚 Dastavka:{' '}
                  <AddressText text={detailFresh.address} />
                </div>
              )}
              {detailFresh.delivery_type === 'olib_ketish' && <div>🏪 O'zi olib ketadi: <b>{pickupText(detailFresh.pickup_at)}</b>{detailFresh.overdue && <span className="badge red" style={{ marginLeft: 8 }}>⏰ kelmadi</span>}</div>}
              {detailFresh.sale_id && <div>🧾 Sotilgan: Chek #{detailFresh.sale_id}</div>}
            </div>

            <h4 style={{ marginBottom: 6 }}>🕘 Tarixi</h4>
            <div style={{ borderLeft: '3px solid var(--border)', paddingLeft: 12 }}>
              {timeline(detailFresh).map((ev, i) => (
                <div key={i} style={{ marginBottom: 8 }}>
                  <div style={{ fontSize: 14, color: 'var(--text-dim)', fontWeight: 700 }}>{dateTime(ev.at)}</div>
                  <div style={{ fontSize: 16 }}>{ev.text}</div>
                </div>
              ))}
            </div>

            {detailFresh.lines.length > 0 && (
              <>
                <h4 style={{ marginBottom: 6 }}>✍️ Mijoz yozgan ro'yxat</h4>
                <div style={{ fontSize: 16 }}>
                  {detailFresh.lines.map((l, i) => (
                    <span key={i} className="badge" style={{ marginRight: 6, marginBottom: 6, display: 'inline-block' }}>
                      {l.query}{l.qty > 1 ? ` × ${l.qty}` : ''}{l.picked === 0 ? ' (tanlanmadi)' : ''}
                    </span>
                  ))}
                </div>
              </>
            )}

            {detailFresh.items.length > 0 && (
              <>
                <h4 style={{ marginBottom: 6 }}>📦 Mahsulotlar</h4>
                <table className="stack-table xl-table">
                  <thead><tr><th>Mahsulot</th><th>Soni</th><th>Narxi</th><th>Tan narx</th><th>Summa</th></tr></thead>
                  <tbody>
                    {detailFresh.items.map((it) => (
                      <tr key={it.product_id}>
                        <td data-label="Mahsulot">{it.product_name}</td>
                        <td data-label="Soni">{q(it.qty)} {it.unit}</td>
                        <td data-label="Narxi">{som(it.unit_price)}</td>
                        <td data-label="Tan narx">{isAdmin ? som(it.unit_cost) : '—'}</td>
                        <td data-label="Summa">{som(it.qty * it.unit_price)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ marginTop: 10, fontSize: 17 }}>
                  <div>Narx bo'yicha: {money(detailFresh.subtotal)}</div>
                  {Number(detailFresh.discount) > 0 && <div style={{ color: 'var(--red)' }}>Chegirma: −{money(detailFresh.discount)}</div>}
                  {detailFresh.final_total != null && <div style={{ fontWeight: 800, fontSize: 19 }}>Kelishilgan summa: {money(detailFresh.final_total)}</div>}
                  {isAdmin && (() => {
                    const cost = detailFresh.items.reduce((s2, it) => s2 + it.qty * (Number(it.unit_cost) || 0), 0);
                    const base = detailFresh.final_total ?? detailFresh.subtotal;
                    return cost > 0 ? <div style={{ color: 'var(--text-dim)' }}>Tan narx: {money(cost)} • foyda: {money(base - cost)}</div> : null;
                  })()}
                </div>
                {detailFresh.notes.length > 0 && (
                  <div style={{ marginTop: 8, color: '#c2410c' }}>{detailFresh.notes.map((n, i) => <div key={i}>ℹ️ {n}</div>)}</div>
                )}
              </>
            )}

            {detailFresh.status === 'pricing' && canPrice && (
              <PricePanel key={`pd${detailFresh.id}`} order={detailFresh} onDone={refreshAll} />
            )}

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
              {detailFresh.items.length > 0 && (
                <>
                  <button className="btn" onClick={() => printReceipt(orderReceiptData(detailFresh))}>🖨 Chek chiqarish</button>
                  <button className="btn secondary" onClick={() => downloadReceiptPdf(orderReceiptData(detailFresh), `Bot-buyurtma-${detailFresh.id}.pdf`)}>📄 PDF yuklab olish</button>
                </>
              )}
              {detailFresh.status === 'confirmed' && (
                <button className="btn" onClick={() => { setDetail(null); toKassa(detailFresh); }}>
                  {detailFresh.delivery_type === 'olib_ketish' ? "📦 Kassada yig'ib qo'yish" : '🛒 Kassaga yuklash'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {cancelling && (
        <div className="modal-overlay" onClick={() => !busy && setCancelling(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <h3 style={{ marginTop: 0 }}>Buyurtma #{cancelling.id} bekor qilinsinmi?</h3>
            <p>Mijozga botda «buyurtma bekor qilindi» xabari boradi.</p>
            {cancelling.sale_id && cancelling.status !== 'sold' && (
              <p style={{ fontWeight: 700, color: 'var(--blue)' }}>📦 Yig'ib qo'yilgan mol (Chek #{cancelling.sale_id}) do'kon qoldig'iga qaytadi — molni javonga qaytaring.</p>
            )}
            <div className="form-row">
              <label>Sababi (mijozga ko'rinadi, ixtiyoriy)</label>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="masalan: mol tugab qoldi" />
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn secondary" disabled={busy} onClick={() => setCancelling(null)}>Yo'q</button>
              <button className="btn danger" disabled={busy} onClick={doCancel}>{busy ? '...' : 'Ha, bekor qilish'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
