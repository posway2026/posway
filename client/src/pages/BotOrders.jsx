import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';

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

const CARTS_STORAGE_KEY = 'gm0064_pos_carts_v2';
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
};

const TABS = [
  { key: 'confirmed', label: '✅ Sotishga tayyor' },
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
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const dirty = enabled !== settings.enabled || Number(minItems) !== Number(settings.min_items);

  async function save() {
    setBusy(true);
    setMsg('');
    try {
      const r = await api.saveBotShopSettings({ enabled, min_items: Number(minItems) || 1 });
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
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <button className="btn" disabled={busy || !dirty} onClick={save}>{busy ? 'Saqlanmoqda...' : 'Saqlash'}</button>
        {msg && <span>{msg}</span>}
      </div>
    </div>
  );
}

export default function BotOrders() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('confirmed');
  const [showSettings, setShowSettings] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  function load() {
    api.listBotOrders().then((r) => { setData(r); setErr(''); }).catch((e) => setErr(e.message));
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);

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
    } catch (e) {
      setNotice('❌ ' + e.message);
    } finally {
      setBusy(false);
    }
  }

  const orders = data?.orders || [];
  const shown = orders.filter((o) =>
    tab === 'all' ? true : tab === 'confirmed' ? o.status === 'confirmed' : o.status === 'pricing' || o.status === 'offered'
  );
  const countOf = (key) => orders.filter((o) => (key === 'confirmed' ? o.status === 'confirmed' : o.status === 'pricing' || o.status === 'offered')).length;

  return (
    <div>
      <div className="topbar" style={{ flexWrap: 'wrap', gap: 10 }}>
        <h2 style={{ margin: 0 }}>🛍 Bot buyurtmalari</h2>
        {isAdmin && data && (
          <button className="btn secondary" onClick={() => setShowSettings((v) => !v)}>⚙️ Sozlamalar</button>
        )}
      </div>

      <p style={{ color: 'var(--text-dim)', marginTop: 0 }}>
        Mijozlar Telegram botda «🛍 Buyurtma berish» orqali ro'yxat yuboradi. Narxni siz botda tasdiqlaysiz, mijoz «Ha» desa — buyurtma shu yerga «Sotishga tayyor» bo'lib tushadi. Mol bron qilinmaydi: qoldiq faqat kassada sotilganda kamayadi.
      </p>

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
          {tab === 'confirmed' ? "Hozir sotishga tayyor buyurtma yo'q." : tab === 'waiting' ? "Jarayondagi buyurtma yo'q." : "Hali bot orqali buyurtma kelmagan."}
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
                <>🚚 Dastavka: {/^📍 https?:/.test(o.address) ? <a href={o.address.replace(/^📍 /, '')} target="_blank" rel="noreferrer">📍 xaritada ochish</a> : o.address || '—'}</>
              ) : (
                <>🏪 O'zi olib ketadi</>
              )}
            </div>
          )}
          {o.decline_reason && <div style={{ marginTop: 4, color: 'var(--red)' }}>Mijoz sababi: {o.decline_reason}</div>}
          {o.cancel_reason && <div style={{ marginTop: 4, color: 'var(--red)' }}>Bekor qilish sababi: {o.cancel_reason}</div>}

          {o.items.length > 0 ? (
            <div style={{ overflowX: 'auto', marginTop: 10 }}>
              <table className="stack-table">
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
                          <div style={{ fontSize: 13, color: '#c2410c' }}>Hozirgi narx: {money(it.current_price)}</div>
                        )}
                      </td>
                      <td data-label="Soni">{q(it.qty)} {it.unit}</td>
                      <td data-label="Narxi">{money(it.unit_price)}</td>
                      <td data-label="Summa">{money(it.qty * it.unit_price)}</td>
                      <td data-label="Do'konda" style={{ color: it.shop_qty < it.qty ? 'var(--red)' : undefined, fontWeight: 700 }}>
                        {q(it.shop_qty)}{it.shop_qty < it.qty ? ' ⚠️' : ''}
                      </td>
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
          {o.status === 'pricing' && (
            <div style={{ marginTop: 8, color: '#c2410c', fontWeight: 700 }}>⏳ Narxni Telegram botda tasdiqlang (egasiga xabar borgan).</div>
          )}
          {o.status === 'offered' && (
            <div style={{ marginTop: 8, color: 'var(--blue)', fontWeight: 700 }}>Narx mijozga yuborilgan — javobini kutyapmiz.</div>
          )}

          {(o.status === 'confirmed' || o.status === 'pricing' || o.status === 'offered') && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
              {o.status === 'confirmed' && (
                <button className="btn" style={{ fontSize: 17, padding: '10px 18px' }} onClick={() => toKassa(o)}>🛒 Kassaga yuklash</button>
              )}
              <button className="btn danger" onClick={() => { setCancelling(o); setReason(''); }}>❌ Bekor qilish</button>
            </div>
          )}
        </div>
      ))}

      {cancelling && (
        <div className="modal-overlay" onClick={() => !busy && setCancelling(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <h3 style={{ marginTop: 0 }}>Buyurtma #{cancelling.id} bekor qilinsinmi?</h3>
            <p>Mijozga botda «buyurtma bekor qilindi» xabari boradi.</p>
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
