import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';

// ---------------------------------------------------------------------
// (Dastavka) TO'LOVNI BELGILASH
//
// Kuryer pulni olib keldi (yoki mijoz nasiyaga oldi): kutilayotgan summa
// naqd / karta / nasiya o'rtasida bo'linadi. Nasiyaga qolgan qism bo'lsa —
// kimning qarzi ekanini tanlash MAJBURIY (server ham tekshiradi).
// Sotuv sahifasidagi "Yo'ldagi dastavkalar" va Hisobotlar → Ko'rish
// oynasidan ochiladi.
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

export default function SettleDeliveryModal({ sale, onClose, onDone }) {
  const pending = Math.round(Number(sale.pending_amount || 0));
  const [naqd, setNaqd] = useState('');
  const [karta, setKarta] = useState('');
  const [customers, setCustomers] = useState([]);
  const [customerId, setCustomerId] = useState(sale.customer_id ? String(sale.customer_id) : '');
  const [customerSearch, setCustomerSearch] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.listCustomers().then((rows) => setCustomers((rows || []).filter((c) => !c.is_deleted))).catch(() => {});
  }, []);

  const paidNaqd = Math.max(0, Math.round(Number(naqd) || 0));
  const paidKarta = Math.max(0, Math.round(Number(karta) || 0));
  const nasiya = Math.max(0, pending - paidNaqd - paidKarta);
  const over = paidNaqd + paidKarta > pending;
  const selectedCustomer = customers.find((c) => String(c.id) === String(customerId));

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers.slice(0, 8);
    return customers.filter((c) => `${c.full_name} ${c.phone || ''}`.toLowerCase().includes(q)).slice(0, 8);
  }, [customers, customerSearch]);

  function setAll(kind) {
    setNaqd(kind === 'naqd' ? String(pending) : '');
    setKarta(kind === 'karta' ? String(pending) : '');
  }

  async function submit() {
    if (over) { alert("To'langan summa kutilayotgan summadan ko'p"); return; }
    if (nasiya > 0 && !customerId) { alert(`${money(nasiya)} nasiyaga qolmoqda — kimning qarzi ekanini (mijozni) tanlang`); return; }
    setSaving(true);
    try {
      await api.settleSale(sale.id, {
        paid_naqd: paidNaqd,
        paid_karta: paidKarta,
        customer_id: customerId ? Number(customerId) : undefined,
        due_date: nasiya > 0 && dueDate ? dueDate : undefined,
      });
      onDone();
    } catch (e) {
      alert(e.message || 'Xatolik yuz berdi');
    } finally {
      setSaving(false);
    }
  }

  const d = sale.delivery || {};
  return (
    <div className="modal-overlay">
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <h3 style={{ marginTop: 0 }}>💰 To'lovni belgilash — Chek #{sale.id}</h3>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 10 }}>
          {d.courier_name && <div>🚚 Kuryer: <b>{d.courier_name}</b></div>}
          {d.address && <div>📍 {d.address}</div>}
          {d.phone && <div>📞 {d.phone}</div>}
        </div>
        <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 12 }}>Kutilayotgan: {money(pending)}</div>

        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setAll('naqd')}>💵 Hammasi naqd</button>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setAll('karta')}>💳 Hammasi karta</button>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setAll('nasiya')}>📒 Hammasi nasiya</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div className="form-row">
            <label>💵 Naqd olindi</label>
            <MoneyInput value={naqd} onFocus={(e) => e.target.select()} onChange={(v) => setNaqd(v)} />
          </div>
          <div className="form-row">
            <label>💳 Karta olindi</label>
            <MoneyInput value={karta} onFocus={(e) => e.target.select()} onChange={(v) => setKarta(v)} />
          </div>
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
            <label>Nasiya muddati (ixtiyoriy)</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Bekor qilish</button>
          <button type="button" className="btn" style={{ flex: 2, minHeight: 56, fontSize: 18 }} disabled={saving || over || (nasiya > 0 && !customerId)} onClick={submit}>
            {saving ? 'Saqlanmoqda...' : 'Saqlash'}
          </button>
        </div>
      </div>
    </div>
  );
}
