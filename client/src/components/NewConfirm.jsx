import React, { useState } from 'react';
import { lookalikes } from '../lib/searchText.js';

// ---------------------------------------------------------------------
// (2026-12-25) «YANGI» BELGILANGAN MAHSULOT — SAQLASHDAN OLDIN ANIQ TASDIQ.
//
// «Yangi» bosib yuborilgani uchun do'kondagi mahsulot ikkita bo'lib ketmasin:
// har bir yangi mahsulot nomi va unga o'xshash borlari ko'rsatiladi. Odam
// «ha, yangi» demaguncha hech narsa saqlanmaydi.
//
//   const [askNew, newAsk] = useNewConfirm();
//   const r = await askNew(items, products); // items: [{ key, name, qty }]
//   r: 'ok' | null (ortga) | { key, product } (boriga qo'shilsin)
// ---------------------------------------------------------------------
const q3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

export function useNewConfirm() {
  const [ask, setAsk] = useState(null);
  const askNew = (items, products, { onlyAlike = false } = {}) => {
    const rows = items.map((it) => ({ ...it, like: lookalikes(products, it.name) }));
    if (!rows.length || (onlyAlike && !rows.some((r) => r.like.length))) return Promise.resolve('ok');
    return new Promise((resolve) => setAsk({ rows: [...rows].sort((a, b) => b.like.length - a.like.length), done: (v) => { setAsk(null); resolve(v); } }));
  };
  const alike = ask ? ask.rows.filter((r) => r.like.length).length : 0;
  const el = ask && (
    <div className="modal-overlay" style={{ zIndex: 300 }}>
      <div className="modal" style={{ maxWidth: 680 }} role="alertdialog" aria-label="Yangi mahsulotni tasdiqlash">
        <h3 style={{ marginTop: 0 }}>🆕 {ask.rows.length === 1 ? 'Yangi mahsulot ochiladi' : `${ask.rows.length} ta yangi mahsulot ochiladi`}</h3>
        <div style={{ marginBottom: 12, fontWeight: 700 }}>
          {alike ? "⚠️ Do'konda o'xshashi bor. Bitta mahsulot ikkita bo'lib ketmasin, tekshiring:" : "Do'konda o'xshashi topilmadi. Rostdan ham yangimi?"}
        </div>
        {ask.rows.map((r) => (
          <div key={r.key} className={`newask-row ${r.like.length ? 'has-like' : ''}`}>
            <b>{r.name}</b>{Number(r.qty) > 0 ? ` — ${q3(r.qty)} ${r.unit || 'dona'}` : ''}
            {r.like.length > 0 && <div>Shu emasmi? Bo'lsa, bosing:</div>}
            {r.like.map((p) => (
              <button key={p.id} type="button" className="btn secondary" onClick={() => ask.done({ key: r.key, product: p })}>
                ✅ Boriga qo'shish: {[p.name, p.brand].filter(Boolean).join(' · ')} (hozir {q3(p.quantity)}{Number(r.qty) > 0 && (p.unit || 'dona') === (r.unit || 'dona') ? ` + ${q3(r.qty)} = ${q3(Number(p.quantity) + Number(r.qty))}` : ''} {p.unit || 'dona'})
              </button>
            ))}
          </div>
        ))}
        <div className="modal-actions" style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => ask.done(null)}>↩️ Ortga</button>
          <button type="button" className="btn" style={{ flex: 1 }} onClick={() => ask.done('ok')}>{ask.rows.length === 1 ? 'Ha, bu yangi mahsulot' : 'Ha, hammasi yangi'}</button>
        </div>
      </div>
    </div>
  );
  return [askNew, el];
}
