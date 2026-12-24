import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { som } from '../lib/som.js';

// (2026-12-24) Chekni mijozga o'tkazish — sotilganda yozilmagan yoki adashib
// boshqasiga yozilgan. Hisob o'zgarmaydi, faqat chek kimniki ekani.
export default function SaleMoveModal({ sale, onClose, onDone }) {
  const { can } = useAuth();
  const [customers, setCustomers] = useState(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(null);
  const [adding, setAdding] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.listCustomers().then((l) => setCustomers(l.filter((c) => !c.is_deleted && c.id !== sale.customer_id))).catch((e) => { alert(e.message); onClose(); }); }, []);
  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    const digits = s.replace(/\D/g, '');
    return (customers || []).filter((c) => !s || (c.full_name || '').toLowerCase().includes(s) || (digits.length > 2 && String(c.phone || '').replace(/\D/g, '').includes(digits))).slice(0, 40);
  }, [customers, q]);

  async function run(fn) {
    setBusy(true);
    try { await fn(); } catch (e) { alert(e.message); }
    setBusy(false);
  }
  const save = () => run(async () => { const r = await api.moveSale(sale.id, picked.id); onDone(r); });
  const add = () => run(async () => {
    const r = await api.createCustomer(adding);
    const c = { id: r.id, full_name: adding.full_name, phone: adding.phone, ...(r.customer || {}) };
    setCustomers((l) => [c, ...l.filter((x) => x.id !== c.id)]);
    setPicked(c);
    setAdding(null);
  });
  const linked = picked && picked.telegram_linked && !picked.telegram_blocked;

  return (
    <div className="modal-overlay" style={{ zIndex: 1200 }} onClick={(e) => { e.stopPropagation(); if (!busy) onClose(); }}>
      <div className="modal sale-move" role="dialog" aria-label="Chekni mijozga o'tkazish" onClick={(e) => e.stopPropagation()}>
        <h3>👤 Chek #{sale.id} kimniki?</h3>
        <p className="sm-sub">{new Date(sale.created_at).toLocaleString('uz-UZ')} · <b>{som(sale.total_amount)}</b>{sale.customer_name ? <> · hozir: <b>{sale.customer_name}</b></> : ' · mijozsiz'}</p>
        {adding ? (
          <form onSubmit={(e) => { e.preventDefault(); add(); }}>
            <label>Ismi *<input required autoFocus value={adding.full_name} onChange={(e) => setAdding({ ...adding, full_name: e.target.value })} /></label>
            <label>Telefon *<input required inputMode="tel" placeholder="90 123 45 67" value={adding.phone} onChange={(e) => setAdding({ ...adding, phone: e.target.value })} /></label>
            <div className="sm-foot"><button type="button" className="btn secondary" onClick={() => setAdding(null)}>Orqaga</button><button className="btn" disabled={busy}>Qo'shish</button></div>
          </form>
        ) : (
          <>
            <input autoFocus placeholder="🔍 Ismi yoki telefoni" value={q} onChange={(e) => { setQ(e.target.value); setPicked(null); }} />
            <div className="sm-list">
              {customers === null && <p>Yuklanmoqda...</p>}
              {found.map((c) => (
                <button key={c.id} type="button" className={picked?.id === c.id ? 'is-on' : ''} aria-pressed={picked?.id === c.id} onClick={() => setPicked(c)}>
                  <b>{c.full_name}</b><span>{c.phone}{c.telegram_linked && !c.telegram_blocked ? ' 📱' : ''}</span>
                </button>
              ))}
              {customers !== null && found.length === 0 && <p>Bunday mijoz yo'q</p>}
            </div>
            {can('mijoz_tahrir') && <button type="button" className="btn secondary sm-new" onClick={() => setAdding({ full_name: /\d{3}/.test(q) ? '' : q.trim(), phone: /\d{3}/.test(q) ? q.trim() : '' })}>＋ Yangi mijoz</button>}
            {picked && <p className="sm-note">{linked ? "📱 Unga botda chek boradi: nima olgani, to'lovi va sotilgan vaqti." : "📵 Botga ulanmagan, xabar bormaydi. Xaridi hisobiga baribir qo'shiladi."}{sale.customer_name ? ` ${sale.customer_name} hisobidan chiqadi.` : ''}</p>}
            <div className="sm-foot">
              <button type="button" className="btn secondary" disabled={busy} onClick={onClose}>Yopish</button>
              <button type="button" className="btn" disabled={busy || !picked} onClick={save}>{picked ? `${picked.full_name}ga o'tkazish` : "Mijozni tanlang"}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
