import ScanButton from './ScanCam.jsx';
import React, { useMemo, useState } from 'react';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';
import KirimProductPicker from './KirimProductPicker.jsx';
import WarrantyInput, { warrantyPayload } from './WarrantyInput.jsx';
import { som } from '../lib/som.js';

// (2026-12-22) KOMBO — bir nechta har xil mol bitta narxda (moy + filtr).
// O'z qoldig'i yo'q: sotilganda ichidagi mollar qoldiqdan ketadi.
const row = (product_id = '', qty_per = '1') => ({ key: Math.random().toString(36).slice(2), product_id: String(product_id), qty_per: String(qty_per) });

export default function ComboModal({ combo, products, showCost, onClose, onSaved }) {
  const [name, setName] = useState(combo?.name || '');
  const [price, setPrice] = useState(combo ? String(combo.sale_price) : '');
  const [barcode, setBarcode] = useState(combo?.barcode || '');
  const [warranty, setWarranty] = useState(combo ? String(combo.warranty_days ?? '') : '');
  const [rows, setRows] = useState(() => (combo?.combo_parts_info?.length ? combo.combo_parts_info.map((x) => row(x.product_id, x.qty_per)) : [row()]));
  const [focusKey, setFocusKey] = useState(null);
  // Tanlangan zahoti keyingi bo'sh qator ochiladi: skaner to'xtamasdan davom etadi.
  // Shu mahsulot yana skanerlansa, soni bittaga oshadi.
  function pick(key, id) {
    const twin = rows.find((r) => r.key !== key && r.product_id === String(id));
    if (twin) {
      setRows((l) => l.map((r) => (r.key === twin.key ? { ...r, qty_per: String((Number(r.qty_per) || 0) + 1) } : r)));
      const next = row();
      setRows((l) => l.map((r) => (r.key === key ? next : r)));
      setFocusKey(next.key);
      return;
    }
    let list = rows.map((r) => (r.key === key ? { ...r, product_id: String(id) } : r));
    let empty = list.find((r) => !r.product_id);
    if (!empty) { empty = row(); list = [...list, empty]; }
    setRows(list);
    setFocusKey(empty.key);
  }
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => products.filter((p) => !p.is_deleted && !p.is_combo), [products]);
  const upd = (key, patch) => setRows((l) => l.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const filled = rows.map((r) => ({ p: list.find((x) => String(x.id) === r.product_id), q: Number(String(r.qty_per).replace(',', '.')) || 0 })).filter((x) => x.p);
  const apart = filled.reduce((s, x) => s + (Number(x.p.sale_price) || 0) * x.q, 0);
  // Ochilmagan komplekt qismi (o'ng/chap): tannarxi komplektnikidan bo'lib olinadi.
  const costOf = (p) => Number(p.costPrice ?? p.purchase_price) || Number(list.find((k) => k.id === p.kit_parent?.id)?.kit_parts_info?.find((x) => x.product_id === p.id)?.allocated_unit_cost) || 0;
  const cost = filled.reduce((s, x) => s + costOf(x.p) * x.q, 0);
  const now = Number(price) || 0;

  async function save(e) {
    e.preventDefault();
    if (filled.length === 0) return alert("Komboga mahsulot qo'shing");
    if (now > 0 && cost > 0 && now < cost && !confirm('Kombo narxi ichidagi mahsulotlar tan narxidan past. Baribir saqlansinmi?')) return undefined;
    setBusy(true);
    try {
      const saved = await api.saveCombo(combo?.id, {
        name, sale_price: now, barcode, warranty_days: warrantyPayload(warranty),
        parts: rows.filter((r) => r.product_id).map((r) => ({ product_id: Number(r.product_id), qty_per: r.qty_per })),
      });
      onSaved(saved);
    } catch (err) { alert(err.message); }
    setBusy(false);
    return undefined;
  }

  return (
    <div className="modal-overlay">
      <form className="modal combo-modal" style={{ maxWidth: 720 }} onSubmit={save}>
        <h3 style={{ marginTop: 0 }}>🎁 {combo ? 'Komboni tahrirlash' : 'Yangi kombo'}</h3>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 12 }}>Bir nechta mahsulot bitta narxda. Sotilganda ichidagi mahsulotlar qoldiqdan o'zi ketadi.</div>
        <div className="form-row"><label>Kombo nomi *</label><input required value={name} onChange={(e) => setName(e.target.value)} placeholder="masalan: Moy almashtirish to'plami" /></div>
        <div className="form-row" style={{ marginBottom: 4 }}><label>Ichidagi mahsulotlar *</label></div>
        {rows.map((r) => {
          const p = list.find((x) => String(x.id) === r.product_id);
          return (
            <div key={r.key} className="combo-row">
              <KirimProductPicker key={r.key + (focusKey === r.key ? 'f' : '')} optional autoFocus={focusKey === r.key} products={list} value={r.product_id} onSelect={(id) => pick(r.key, id)} />
              <input aria-label="Soni" inputMode="decimal" value={r.qty_per} onFocus={(e) => e.target.select()} onChange={(e) => upd(r.key, { qty_per: e.target.value.replace(',', '.') })} />
              <span className="combo-price">{p ? som((Number(p.sale_price) || 0) * (Number(r.qty_per) || 0)) : ''}</span>
              <button type="button" className="btn secondary" title="Olib tashlash" disabled={rows.length < 2} onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))}>✕</button>
            </div>
          );
        })}
        <button type="button" className="btn secondary" style={{ marginBottom: 14 }} onClick={() => { const n = row(); setRows((l) => [...l, n]); setFocusKey(n.key); }}>+ Yana mahsulot</button>
        <div className="combo-two">
          <div className="form-row">
            <label>Kombo narxi *</label>
            <MoneyInput required value={price} onFocus={(e) => e.target.select()} onChange={setPrice} />
          </div>
          <div className="form-row"><label>Shtrix-kod (bo'sh qolsa avtomatik)</label><div className="scan-row"><input value={barcode} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} onChange={(e) => setBarcode(e.target.value.trim())} /><ScanButton onCode={setBarcode} /></div></div>
        </div>
        {apart > 0 && (
          <div style={{ fontWeight: 700, marginBottom: 12 }}>
            Alohida olinsa: {som(apart)} so'm
            {now > 0 && now < apart && <span style={{ color: 'var(--green)' }}> · mijozga {som(apart - now)} arzon</span>}
            {now > apart && <span style={{ color: 'var(--red)' }}> · ⚠️ alohidasidan qimmat</span>}
            {showCost && now > 0 && <div style={{ color: now < cost ? 'var(--red)' : 'var(--text-dim)' }}>Tan narxi {som(cost)}, foyda {som(now - cost)}</div>}
          </div>
        )}
        <WarrantyInput value={warranty} fallback={1} onChange={setWarranty} />
        <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Bekor qilish</button>
          <button className="btn" style={{ flex: 1 }} disabled={busy}>Saqlash</button>
        </div>
      </form>
    </div>
  );
}
