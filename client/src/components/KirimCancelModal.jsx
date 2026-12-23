import React, { useState } from 'react';
import { api } from '../api.js';
import { som } from '../lib/som.js';

// (2026-12-24) Kirimni bekor qilish: sababi majburiy, sababiga qarab hisob to'g'rilanadi.
const REASONS = [
  ['xato', '✏️ Xato kiritilgan', 'Mahsulot qoldiqdan ayriladi, pul yoki qarz olingan joyiga qaytadi'],
  ['qaytarish', "↩️ Ta'minotchiga qaytardim", "Qaytarish oynasi ochiladi: puli nima bo'lgani so'raladi. Kirim joyida qoladi"],
  ['yaroqsiz', '🗑 Yaroqsiz mahsulot', "Do'konda qolgani zararga chiqariladi, to'langan pul qaytmaydi"],
  ['bor_edi', "📦 Aslida oldindan bor edi", "Mahsulot do'konda qoladi, faqat to'lov bekor bo'ladi"],
];

export default function KirimCancelModal({ target, onClose, onDone, onReturn }) {
  const { items, entryId, docId, supplier } = target;
  const goods = items.some((i) => i.product_id);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const sum = (types) => items.filter((i) => types.includes(i.payment_type)).reduce((s, i) => s + Number(i.amount || 0), 0);
  const naqd = sum(['naqd']);
  const karta = sum(['karta']);
  const qarz = items.reduce((s, i) => s + Number(i.amount || 0), 0) - naqd - karta;

  async function save(force = false) {
    if (reason === 'qaytarish') { onReturn(items); return; }
    setBusy(true);
    try {
      const body = { reason, note, force };
      const r = entryId ? await api.deleteSupplierDebtEntry(entryId, body) : await api.deleteKirimDocument(docId, body);
      onDone(r);
      return;
    } catch (e) {
      setBusy(false);
      if (e.data?.short && !force) {
        if (confirm(`${e.message}.\n\nFaqat qolgani ayriladi, pul to'liq qaytadi. Shunday bekor qilinsinmi?`)) save(true);
        return;
      }
      alert(e.message);
    }
  }
  return (
    <div className="modal-overlay">
      <form className="modal" style={{ maxWidth: 620 }} onSubmit={(e) => { e.preventDefault(); if (reason) save(); }}>
        <h3 style={{ marginTop: 0 }}>🛑 Kirimni bekor qilish: {supplier}</h3>
        <div className="kc-items">{items.map((i) => <div key={i.id}>{i.product_name || 'Eski qarz'}{i.quantity != null ? ` × ${Math.round(i.quantity * 1000) / 1000}` : ''} — {som(i.amount)}</div>)}</div>
        <b>Nima uchun? *</b>
        <div className="kc-reasons">
          {REASONS.filter(([k]) => goods || k === 'xato').map(([k, t, d]) => (
            <button key={k} type="button" className={`btn ${reason === k ? '' : 'secondary'}`} onClick={() => setReason(k)}><span>{t}</span><small>{d}</small></button>
          ))}
        </div>
        {(reason === 'xato' || reason === 'bor_edi') && (
          <div className="kc-money">
            {naqd > 0 && <div>💵 Kassaga qaytadi: <b>{som(naqd)}</b></div>}
            {karta > 0 && <div>💳 Kartaga qaytadi: <b>{som(karta)}</b></div>}
            {qarz > 0 && <div>📒 Qarzimiz kamayadi: <b>{som(qarz)}</b></div>}
          </div>
        )}
        {reason !== 'qaytarish' && <div className="form-row"><label>Izoh (ixtiyoriy)</label><input value={note} onChange={(e) => setNote(e.target.value)} /></div>}
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Ortga</button>
          <button className="btn danger" style={{ flex: 1 }} disabled={busy || !reason}>{reason === 'qaytarish' ? 'Qaytarish oynasini ochish' : 'Tasdiqlash'}</button>
        </div>
      </form>
    </div>
  );
}
