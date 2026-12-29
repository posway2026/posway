import WalletLogo from './WalletLogo.jsx';
import { confirmDebt } from '../lib/limits.js';
import { qrPayload, qrSum, useWallets, walletIcon } from '../lib/wallets.js';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { findPeople } from '../lib/personSearch.js';
import MoneyInput from './MoneyInput.jsx';
import { useAuth } from '../AuthContext.jsx';
import { som } from '../lib/som.js';

// ---------------------------------------------------------------------
// (Dastavka) TO'LOVNI BELGILASH
//
// Kuryer pulni olib keldi (yoki mijoz nasiyaga oldi): kutilayotgan summa
// naqd / karta / nasiya o'rtasida bo'linadi. Nasiyaga qolgan qism bo'lsa —
// kimning qarzi ekanini tanlash MAJBURIY (server ham tekshiradi).
// Sotuv sahifasidagi "Yo'ldagi dastavkalar" va Hisobotlar → Ko'rish
// oynasidan ochiladi.
//
// (2026-12-08) Saqlashdan OLDIN chekni tuzatish mumkin: qaytgan mol (miqdor
// kamayadi, mol do'konga qaytadi), narx, chek chegirmasi. Mijoz botda to'lov
// usulini tanlagan bo'lsa (naqd / karta / nasiya + necha kun) — shu tanlov
// oldindan qo'yiladi. Saqlangach mijozga botda yakuniy hisob boradi.
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

function r2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

const CHOICE_TEXT = {
  naqd: '💵 Naqd to\'lashini tanlagan',
  karta: '💳 Karta (QR) bilan to\'lashini tanlagan',
  nasiya: '📒 Nasiya so\'ragan',
};
const STATUS_TEXT = {
  awaiting_receipt: 'chek rasmi hali kelmadi',
  receipt_sent: "chek rasmini yubordi — botda «✅ Pul tushdi» ni bossangiz ham yopiladi",
  rejected: "«Pul kelmadi» deb belgilangan",
};

function fmtDay(ymd) {
  if (!ymd) return '';
  const [y, m, d] = String(ymd).split('-');
  return `${d}.${m}.${y}`;
}

export default function SettleDeliveryModal({ sale, onClose, onDone }) {
  const { can } = useAuth();
  const choice = sale.customer_payment || null;
  const [naqd, setNaqd] = useState('');
  const [karta, setKarta] = useState('');
  const [customers, setCustomers] = useState([]);
  const [customerId, setCustomerId] = useState(sale.customer_id ? String(sale.customer_id) : '');
  const [customerSearch, setCustomerSearch] = useState('');
  const [dueDate, setDueDate] = useState(choice && choice.method === 'nasiya' && choice.due_date ? choice.due_date : '');
  const [saving, setSaving] = useState(false);
  const wallets = useWallets();
  const [qr, setQr] = useState({}); // { xolis: '100000' }

  // Chek bandlari (tuzatish uchun): { id, name, unit, origQty, origPrice, qty, price }
  const [lines, setLines] = useState(null);
  const [origDiscount, setOrigDiscount] = useState(Number(sale.discount_amount || 0));
  const [discount, setDiscount] = useState(String(Math.round(Number(sale.discount_amount || 0))));
  const [editOpen, setEditOpen] = useState(false);

  useEffect(() => {
    api.listCustomers().then((rows) => setCustomers((rows || []).filter((c) => !c.is_deleted))).catch(() => {});
    api.getSale(sale.id)
      .then(({ sale: fresh, items }) => {
        setOrigDiscount(Number(fresh.discount_amount || 0));
        setDiscount(String(Math.round(Number(fresh.discount_amount || 0))));
        setLines((items || []).map((it) => {
          const q = it.display_quantity != null ? Number(it.display_quantity) : Number(it.quantity);
          const p = it.display_unit_price != null ? Number(it.display_unit_price) : Number(it.unit_price);
          return { id: it.id, name: it.product_name, unit: it.display_unit || it.unit || 'dona', origQty: q, origPrice: p, qty: String(q), price: String(Math.round(p)) };
        }));
      })
      .catch(() => setLines([]));
  }, [sale.id]);

  // Tuzatilgan summa.
  const calc = useMemo(() => {
    if (!lines) return null;
    let subtotal = 0;
    let changed = false;
    let anyReturn = false;
    let priceDown = false;
    let bad = '';
    for (const l of lines) {
      const q = Number(String(l.qty).replace(',', '.'));
      const p = Number(l.price);
      if (!Number.isFinite(q) || q < 0) bad = `"${l.name}" miqdori noto'g'ri`;
      else if (q > l.origQty + 1e-9) bad = `"${l.name}" — chekdagidan (${l.origQty}) ko'p bo'lmaydi`;
      if (!Number.isFinite(p) || p < 0) bad = `"${l.name}" narxi noto'g'ri`;
      if (q < l.origQty - 1e-9) { anyReturn = true; changed = true; }
      if (Math.abs(p - l.origPrice) > 0.5) { changed = true; if (p < l.origPrice) priceDown = true; }
      subtotal += (Number.isFinite(q) ? q : 0) * (Number.isFinite(p) ? p : 0);
    }
    subtotal = r2(subtotal);
    let disc = Math.max(0, Number(discount) || 0);
    disc = Math.min(disc, subtotal);
    if (Math.abs(disc - origDiscount) > 0.5) { changed = true; if (disc > origDiscount) priceDown = true; }
    const total = Math.round(subtotal - disc);
    if (total <= 0 && !bad) bad = "Hamma mahsulot qaytgan — buyurtmani bekor qilish uchun chekni «Qaytarish» orqali to'liq qaytaring";
    return { subtotal, discount: disc, total, changed, anyReturn, priceDown, bad };
  }, [lines, discount, origDiscount]);

  const pending = calc && calc.changed ? calc.total : Math.round(Number(sale.pending_amount || 0));
  const paidNaqd = Math.max(0, Math.round(Number(naqd) || 0));
  const paidKarta = Math.max(0, Math.round(Number(karta) || 0)) + Math.round(qrSum(qr)); // karta va QR birga
  const nasiya = Math.max(0, pending - paidNaqd - paidKarta);
  const over = paidNaqd + paidKarta > pending;
  const selectedCustomer = customers.find((c) => String(c.id) === String(customerId));
  const permProblem = calc && ((calc.anyReturn && !can('qaytarish')) ? "Mahsulot qaytarishga ruxsatingiz yo'q"
    : (calc.priceDown && !can('chegirma')) ? "Narxni tushirish / chegirma berishga ruxsatingiz yo'q" : '');

  // "Hammasi naqd/karta" rejimi — chek summasi tuzatilsa ham ergashadi.
  const [fullMode, setFullMode] = useState(choice && (choice.method === 'naqd' || choice.method === 'karta') ? choice.method : null);
  useEffect(() => {
    if (!fullMode) return;
    setNaqd(fullMode === 'naqd' ? String(pending) : '');
    setKarta(fullMode === 'karta' ? String(pending) : '');
    setQr(['naqd', 'karta'].includes(fullMode) ? {} : { [fullMode]: String(pending) });
  }, [fullMode, pending]);

  const filteredCustomers = useMemo(() => {
    return findPeople(customers, customerSearch).slice(0, 8);
  }, [customers, customerSearch]);

  function setAll(kind) {
    setFullMode(kind === 'nasiya' ? null : kind);
    setNaqd(kind === 'naqd' ? String(pending) : '');
    setKarta(kind === 'karta' ? String(pending) : '');
    setQr(['naqd', 'karta', 'nasiya'].includes(kind) ? {} : { [kind]: String(pending) });
  }

  function updateLine(id, patch) {
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  async function submit() {
    if (calc && calc.bad) { alert(calc.bad); return; }
    if (permProblem) { alert(permProblem); return; }
    if (over) { alert("To'langan summa kutilayotgan summadan ko'p"); return; }
    if (nasiya > 0 && !customerId) { alert(`${money(nasiya)} nasiyaga qolmoqda — kimning qarzi ekanini (mijozni) tanlang`); return; }
    if (!confirmDebt(selectedCustomer, nasiya)) return;
    setSaving(true);
    try {
      await api.settleSale(sale.id, {
        paid_naqd: paidNaqd,
        paid_karta: paidKarta,
        paid_qr: qrPayload(qr),
        customer_id: customerId ? Number(customerId) : undefined,
        due_date: nasiya > 0 && dueDate ? dueDate : undefined,
        adjust: calc && calc.changed
          ? {
            items: lines.map((l) => ({ id: l.id, display_quantity: Number(String(l.qty).replace(',', '.')), display_unit_price: Number(l.price) })),
            discount_amount: calc.discount,
          }
          : undefined,
      });
      // (2026-12-08) Boshqa joylardagi ro'yxatlar (Sotuv → Yo'ldagi dastavkalar,
      // tepadagi sariq ogohlantirish) darhol yangilansin.
      window.dispatchEvent(new Event('posway:sales-changed'));
      onDone();
    } catch (e) {
      // Boshqa oynada (yoki botda «✅ Pul tushdi» orqali) allaqachon
      // belgilangan bo'lsa — xato emas: oynani yopib, ro'yxatni yangilaymiz.
      if (/allaqachon belgilangan|kutilmayapti/i.test(e.message || '')) {
        alert(`✅ Chek #${sale.id} ning to'lovi allaqachon belgilangan — ro'yxat yangilandi.`);
        window.dispatchEvent(new Event('posway:sales-changed'));
        onClose();
        return;
      }
      alert(e.message || 'Xatolik yuz berdi');
    } finally {
      setSaving(false);
    }
  }

  const d = sale.delivery || {};
  const disabled = saving || over || (nasiya > 0 && !customerId) || !lines || (calc && !!calc.bad) || !!permProblem;
  return (
    <div className="modal-overlay">
      <div className="modal modal--wide" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 760, overflowY: 'auto' }}>
        <h3 style={{ marginTop: 0 }}>💰 To'lovni belgilash — Chek #{sale.id}</h3>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 10 }}>
          {sale.customer_name && <div>👤 {sale.customer_name}</div>}
          {d.courier_name && <div>🚚 Kuryer: <b>{d.courier_name}</b></div>}
          {d.address && <div>📍 {d.address}</div>}
          {d.phone && <div>📞 {d.phone}</div>}
        </div>

        {choice && (
          <div className="card" style={{ margin: '0 0 12px', padding: '10px 14px', borderColor: 'var(--blue)', borderWidth: 2 }}>
            <b>🤖 Mijoz botda: {CHOICE_TEXT[choice.method] || choice.method}</b>
            {choice.method === 'nasiya' && choice.days && <> — {choice.days} kunga (muddat {fmtDay(choice.due_date)})</>}
            {STATUS_TEXT[choice.status] && <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>{STATUS_TEXT[choice.status]}</div>}
            <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>Shu tanlov quyida oldindan qo'yildi — kerak bo'lsa o'zgartiring.</div>
          </div>
        )}

        {/* Chekni tuzatish: qaytgan mol, narx, chegirma */}
        <div className="card" style={{ margin: '0 0 12px', padding: '10px 14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <b>🧾 Chek tarkibi{calc && calc.changed ? ' — tuzatildi' : ''}</b>
            <button type="button" className="btn secondary" onClick={() => setEditOpen((v) => !v)}>
              {editOpen ? 'Yopish' : "✏️ Qaytgan mahsulot / narx / chegirma"}
            </button>
          </div>
          {!lines && <div style={{ marginTop: 8 }}>Yuklanmoqda...</div>}
          {lines && (
            <table className="xl-table xl-flat" style={{ marginTop: 8 }}>
              <thead><tr><th>Mahsulot</th><th>Miqdor</th><th>Narx</th><th>Summa</th></tr></thead>
              <tbody>
                {lines.map((l) => {
                  const q = Number(String(l.qty).replace(',', '.')) || 0;
                  const returned = r2(l.origQty - q);
                  return (
                    <tr key={l.id}>
                      <td>
                        {l.name}
                        {returned > 0 && <div style={{ fontSize: 12, color: '#c2410c', fontWeight: 700 }}>↩️ qaytdi: {returned} {l.unit}</div>}
                        {Math.abs(Number(l.price) - l.origPrice) > 0.5 && <div style={{ fontSize: 12, color: '#c2410c', fontWeight: 700 }}>✏️ {som(l.origPrice)} → {som(l.price)}</div>}
                      </td>
                      <td style={{ minWidth: 120 }}>
                        {editOpen ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <input inputMode="decimal" value={l.qty} onFocus={(e) => e.target.select()} onChange={(e) => updateLine(l.id, { qty: e.target.value })} style={{ width: 70 }} />
                            <span style={{ fontSize: 12 }}>/ {l.origQty} {l.unit}</span>
                          </div>
                        ) : `${l.qty} ${l.unit}`}
                      </td>
                      <td style={{ minWidth: 130 }}>
                        {editOpen ? <MoneyInput value={l.price} onFocus={(e) => e.target.select()} onChange={(v) => updateLine(l.id, { price: v })} /> : som(l.price)}
                      </td>
                      <td>{som(q * (Number(l.price) || 0))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {lines && (
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
              <div style={{ fontWeight: 700 }}>Chegirma:</div>
              {editOpen ? (
                <div style={{ width: 160 }}><MoneyInput value={discount} onFocus={(e) => e.target.select()} onChange={(v) => setDiscount(v)} /></div>
              ) : <div>{money(discount)}</div>}
              {calc && calc.changed && (
                <div style={{ marginLeft: 'auto', fontWeight: 700 }}>
                  Dastlab {money(sale.pending_amount)} → <span style={{ color: 'var(--blue)' }}>{money(calc.total)}</span>
                </div>
              )}
            </div>
          )}
          {editOpen && (
            <div style={{ fontSize: 13, color: 'var(--text-dim)', marginTop: 6 }}>
              Qaytgan mahsulot do'konga (sotilgan joyga) qaytariladi. Saqlangach mijozga botda yakuniy hisob boradi: nima qaytdi, qaysi narx o'zgardi, chegirma, dastlab → hisoblandi.
            </div>
          )}
          {calc && calc.bad && <div style={{ color: 'var(--red)', fontWeight: 700, marginTop: 6 }}>⚠️ {calc.bad}</div>}
          {permProblem && <div style={{ color: 'var(--red)', fontWeight: 700, marginTop: 6 }}>⚠️ {permProblem}</div>}
        </div>

        <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 12 }}>Kutilayotgan: {money(pending)}</div>

        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setAll('naqd')}>💵 Hammasi naqd</button>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setAll('karta')}>💳 Hammasi karta</button>
          {wallets.map((w) => <button key={w.key} type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setAll(w.key)}>{walletIcon(w.key)} Hammasi {w.name}</button>)}
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setAll('nasiya')}>📒 Hammasi nasiya</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div className="form-row">
            <label><WalletLogo id="naqd" size={28} /> Naqd olindi</label>
            <MoneyInput value={naqd} onFocus={(e) => e.target.select()} onChange={(v) => { setFullMode(null); setNaqd(v); }} />
          </div>
          <div className="form-row">
            <label><WalletLogo id="karta" size={28} /> Karta olindi</label>
            <MoneyInput value={karta} onFocus={(e) => e.target.select()} onChange={(v) => { setFullMode(null); setKarta(v); }} />
          </div>
          {wallets.map((w) => (
            <div className="form-row" key={w.key}>
              <label><WalletLogo id={w.key} size={28} /> {w.name}</label>
              <MoneyInput value={qr[w.key] || ''} onFocus={(e) => e.target.select()} onChange={(v) => { setFullMode(null); setQr({ ...qr, [w.key]: v }); }} />
            </div>
          ))}
        </div>
        <div style={{ fontWeight: 700, marginBottom: 10, color: over ? 'var(--red)' : nasiya > 0 ? '#c2410c' : 'var(--green)' }}>
          {over ? "⚠️ To'langan summa kutilayotgandan ko'p" : nasiya > 0 ? `📒 Nasiyaga qoladi: ${money(nasiya)}` : "✅ To'liq to'landi"}
        </div>

        <div className="form-row">
          <label>Mijoz {nasiya > 0 ? '* (nasiya kimga yoziladi)' : '(ixtiyoriy)'}</label>
          {selectedCustomer ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div className="card" style={{ flex: 1, padding: '10px 12px', margin: 0 }}>
                <b>{selectedCustomer.full_name}</b>{selectedCustomer.phone ? ` · ${selectedCustomer.phone}` : ''}
              </div>
              <button type="button" className="btn secondary" onClick={() => setCustomerId('')}>✕</button>
            </div>
          ) : (
            <>
              <input placeholder="Ism yoki telefon bo'yicha qidirish..." value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} />
              <div style={{ border: '1px solid var(--border, #ddd)', borderRadius: 8, marginTop: 4, maxHeight: 200, overflowY: 'auto' }}>
                {filteredCustomers.map((c) => (
                  <div
                    key={c.id}
                    onClick={() => { setCustomerId(String(c.id)); setCustomerSearch(''); }}
                    style={{ padding: '9px 12px', cursor: 'pointer', borderBottom: '1px solid var(--border, #eee)' }}
                  >
                    {c.full_name}{c.phone ? ` · ${c.phone}` : ''}
                  </div>
                ))}
                {filteredCustomers.length === 0 && <div style={{ padding: 10, color: 'var(--text-dim)' }}>Topilmadi — avval Mijozlar sahifasida qo'shing</div>}
              </div>
            </>
          )}
        </div>

        {nasiya > 0 && (
          <div className="form-row">
            <label>Nasiya muddati {choice && choice.method === 'nasiya' ? `(mijoz ${choice.days} kun tanlagan)` : '(ixtiyoriy)'}</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Bekor qilish</button>
          <button type="button" className="btn" style={{ flex: 2, minHeight: 56, fontSize: 18 }} disabled={disabled} onClick={submit}>
            {saving ? 'Saqlanmoqda...' : 'Saqlash'}
          </button>
        </div>
      </div>
    </div>
  );
}
