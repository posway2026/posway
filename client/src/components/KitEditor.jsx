import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';
import { stockAt, LocationPicker } from './Locations.jsx';
import { som } from '../lib/som.js';

// ---------------------------------------------------------------------
// RAZBORKA — komplekt qismlari (Mahsulot formasi ichida) va qo'lda
// "Razbor qilish" oynasi.
//
// Tannarx qismlarga SOTISH NARXI ulushiga qarab bo'linadi (server bilan
// aynan bir xil formula): qism tannarxi = komplekt tannarxi × (qism narxi ×
// soni) / Σ(narx × soni). Yaxlitlash qoldig'i oxirgi qismga — yig'indi
// komplekt tannarxiga aniq teng.
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

function r2(x) {
  return Math.round((Number(x) || 0) * 100) / 100;
}

export function allocatePreview(rows, kitCost) {
  const parts = rows
    .map((r) => ({ ...r, q: Number(String(r.qty_per ?? '').replace(',', '.')) || 0, price: Number(r.sale_price) || 0 }))
    .filter((r) => String(r.name || '').trim() && r.q > 0);
  if (parts.length === 0) return [];
  const byHand = parts.every((p) => Number(p.cost_share) > 0); // server bilan bir xil (lib/kits.js)
  const weights = parts.map((p) => (byHand ? Number(p.cost_share) : p.price * p.q));
  const totalW = weights.reduce((s, w) => s + w, 0);
  const use = totalW > 0 ? weights : parts.map((p) => p.q);
  const sumW = use.reduce((s, w) => s + w, 0);
  let allocated = 0;
  return parts.map((p, i) => {
    const total = i === parts.length - 1 ? r2(kitCost - allocated) : r2((kitCost * use[i]) / sumW);
    allocated = r2(allocated + total);
    return { key: p.key, name: p.name, qty_per: p.q, sale_price: p.price, total_cost: total, unit_cost: r2(total / p.q) };
  });
}

export function emptyKitRow() {
  return { key: Math.random().toString(36).slice(2), product_id: null, name: '', qty_per: '1', sale_price: '' };
}

// (2026-12-22) O'NG / CHAP — komplekt ikki qismdan: o'ng va chap (fara, amortizator...).
// Alohida rejim emas: o'sha razborka, faqat nomlari o'zi yoziladi.
// Ekranda ham chap — chapda, o'ng — o'ngda (server ham shu tartibda beradi).
const SIDES = [['chap', 'chap', 'Chap'], ['ong', "o'ng", "O'ng"]];
const sideName = (name, side) => `${String(name || '').trim()} ${SIDES.find((x) => x[0] === side)[1]}`.trim();
export const hasSides = (rows) => Array.isArray(rows) && rows.length === 2 && rows.every((r) => r.side);

export function SidesBox({ name, enabled, rows, onPatch, kitCost, kitSalePrice, showCost }) {
  const on = enabled && hasSides(rows);
  const [draft, setDraft] = useState(null);
  const half = Math.round((Number(kitSalePrice) || 0) / 2);
  // Nom yoki komplekt narxi o'zgarsa — o'ng va chapniki ham (qo'lda yozilmagan bo'lsa) o'zgaradi.
  useEffect(() => {
    if (!on) return;
    const next = rows.map((r) => ({ ...r, name: sideName(name, r.side), sale_price: r.auto && half ? half : r.sale_price }));
    if (next.some((r, i) => r.name !== rows[i].name || Number(r.sale_price) !== Number(rows[i].sale_price))) onPatch({ kit_rows: next });
  }, [on, name, half]);
  if (!on) {
    return (
      <button type="button" className="btn secondary" style={{ minHeight: 0, padding: '6px 12px', margin: '6px 0' }} onClick={() => onPatch({ kit_enabled: true, kit_rows: SIDES.map(([side]) => ({ ...emptyKitRow(), side, auto: true, name: sideName(name, side), sale_price: half || '' })) })}>
        ↔️ Chap / o'ng alohida ham sotiladi
      </button>
    );
  }
  const total = Number(kitCost) || 0;
  const alloc = allocatePreview(rows, total);
  const byHand = rows.every((r) => Number(r.cost_share) > 0);
  const shares = (list) => onPatch({ kit_rows: rows.map((x, i) => ({ ...x, cost_share: list ? list[i] : null })) });
  // Bittasi yozilsa, ikkinchisi — qolgani: yig'indi doim komplekt tannarxiga teng.
  const typeCost = (i, v) => {
    setDraft({ i, v });
    const n = Number(v) || 0;
    if (n > 0 && n < total) shares(i === 0 ? [n, total - n] : [total - n, n]);
  };
  return (
    <div className="span-all" style={{ border: '1px dashed var(--border)', borderRadius: 10, padding: 12, margin: '6px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
        <b>↔️ Chap / o'ng</b>
        <button type="button" className="btn secondary" style={{ minHeight: 0, padding: '4px 10px' }} onClick={() => onPatch({ kit_enabled: false, kit_rows: [emptyKitRow()] })}>Kerak emas</button>
      </div>
      <div style={{ fontSize: 13, color: 'var(--text-dim)', marginTop: 4 }}>Soni va tan narxi komplekt (chap + o'ng) uchun yoziladi. Komplekt narxi: <b>{som(kitSalePrice)}</b></div>
      <div className="sides-grid">
        {rows.map((r, i) => {
          const a = alloc.find((x) => x.key === r.key);
          return (
            <div key={r.key} className="form-row" style={{ margin: 0 }}>
              <label>{SIDES.find((x) => x[0] === r.side)[2]}i narxi</label>
              <MoneyInput value={r.sale_price} onFocus={(e) => e.target.select()} onChange={(v) => onPatch({ kit_rows: rows.map((x) => (x.key === r.key ? { ...x, sale_price: v, auto: false } : x)) })} />
              {showCost && a && total > 0 && (
                <div className="side-cost">
                  <span>Tan narxi</span>
                  <MoneyInput value={draft?.i === i ? draft.v : String(Math.round(a.unit_cost))} onFocus={(e) => e.target.select()} onChange={(v) => typeCost(i, v)} onBlur={() => setDraft(null)} />
                  <small>foyda {som((Number(r.sale_price) || 0) - a.unit_cost)}</small>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {showCost && total > 0 && (
        <div className="side-cost-btns">
          <button type="button" className="btn secondary" onClick={() => shares([total / 2, total / 2])}>⚖️ Teng bo'lish</button>
          <button type="button" className={`btn ${byHand ? 'secondary' : ''}`} onClick={() => shares(null)}>💡 Tavsiya (narxiga qarab)</button>
          <span>Komplekt sotilsa foyda: <b>{som((Number(kitSalePrice) || 0) - total)}</b></span>
        </div>
      )}
    </div>
  );
}

// Yuk kirim (ikkala oyna): qismlar to'g'ri yozilganmi va kirimdan keyin saqlash.
const kitLine = (l) => l.isNew && l.kit_enabled && !l.new_product_dual_mode;
const kitFilled = (l) => (l.kit_rows || []).filter((r) => String(r.name || '').trim());
export function kitLinesError(lines) {
  for (const l of lines) {
    if (!kitLine(l)) continue;
    const rows = kitFilled(l);
    if (rows.length === 0) return `"${l.new_product_name || 'mahsulot'}" — kamida bitta qism kiriting yoki «Qismlarga bo'lib ham sotiladi» belgisini olib tashlang`;
    for (const r of rows) {
      if (!(Number(String(r.qty_per).replace(',', '.')) > 0)) return `"${r.name}" — sonini kiriting`;
      if (r.side && !(Number(r.sale_price) > 0)) return `"${r.name}" — narxini kiriting`;
    }
  }
  return '';
}
export async function saveKitLines(lines, productIds) {
  const errors = [];
  for (const [i, l] of lines.entries()) {
    const pid = Array.isArray(productIds) ? productIds[i] : null;
    if (!kitLine(l) || !pid) continue;
    try {
      await api.saveProductKit(pid, kitFilled(l).map((r) => ({ name: String(r.name).trim(), qty_per: Number(String(r.qty_per).replace(',', '.')), sale_price: Number(r.sale_price || 0), cost_share: r.cost_share || null })));
    } catch (err) { errors.push(`${l.new_product_name}: ${err.message || 'xato'}`); }
  }
  if (errors.length) alert(`Kirim saqlandi, lekin qismlarni yozib bo'lmadi:\n${errors.join('\n')}\n\nMahsulotlar → Tahrirlash orqali qismlarni qo'shing.`);
}

export function kitRowsFromProduct(p) {
  const info = p?.kit_parts_info || [];
  const sideOf = (kp) => SIDES.find(([side]) => kp.name === sideName(p.name, side))?.[0];
  const sides = info.length === 2 && info.every((kp) => Number(kp.qty_per) === 1 && sideOf(kp));
  return info.map((kp) => ({
    ...(sides ? { side: sideOf(kp) } : {}),
    key: Math.random().toString(36).slice(2),
    product_id: kp.product_id,
    name: kp.name,
    qty_per: String(kp.qty_per),
    sale_price: kp.sale_price,
    cost_share: kp.cost_share || null,
  }));
}

// Mahsulot formasi ichidagi bo'lim.
export function KitPartsEditor({ enabled, onToggle, rows, onChange, kitCost, kitSalePrice, showCost }) {
  if (enabled && hasSides(rows)) return null; // o'ng/chap — SidesBox'da
  const alloc = allocatePreview(rows, Number(kitCost) || 0);
  const partsTotal = alloc.reduce((s, a) => s + a.sale_price * a.qty_per, 0);
  const update = (key, patch) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  return (
    <div className="span-all" style={{ border: '1px dashed var(--border, #cbd5e1)', borderRadius: 10, padding: 12, marginBottom: 10 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, cursor: 'pointer' }}>
        <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} style={{ width: 'auto', minHeight: 0 }} />
        🔧 Qismlarga bo'lib ham sotiladi (razborka)
      </label>
      {enabled && (
        <>
          <div style={{ fontSize: 13, color: 'var(--text-dim)', margin: '8px 0' }}>
            Bu mahsulot butunligicha ham sotiladi, qismlarga bo'lib ham. Qism kassada sotilganda, do'konda shu qism bo'lmasa —
            1 ta komplekt avtomatik qismlarga ajratiladi. Tannarx qismlarga narxi ulushiga qarab bo'linadi.
          </div>
          {rows.map((r) => {
            const a = alloc.find((x) => x.key === r.key);
            return (
              <div key={r.key} style={{ display: 'grid', gridTemplateColumns: 'minmax(160px,2fr) 90px minmax(130px,1fr) auto', gap: 8, alignItems: 'start', marginBottom: 8 }}>
                <div className="form-row" style={{ margin: 0 }}>
                  <label>Qism nomi</label>
                  <input value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} placeholder="masalan: Pechka qopqog'i" />
                </div>
                <div className="form-row" style={{ margin: 0 }}>
                  <label>Soni</label>
                  <input type="text" inputMode="decimal" value={r.qty_per} onFocus={(e) => e.target.select()} onChange={(e) => update(r.key, { qty_per: e.target.value.replace(',', '.') })} />
                </div>
                <div className="form-row" style={{ margin: 0 }}>
                  <label>1 ta narxi</label>
                  <MoneyInput value={r.sale_price} onFocus={(e) => e.target.select()} onChange={(v) => update(r.key, { sale_price: v })} />
                  {showCost && a && (
                    <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 2 }}>
                      tannarx: {money(a.unit_cost)} • foyda: {money(a.sale_price - a.unit_cost)}
                    </div>
                  )}
                </div>
                <button type="button" className="btn secondary" style={{ marginTop: 24 }} onClick={() => onChange(rows.length > 1 ? rows.filter((x) => x.key !== r.key) : [emptyKitRow()])}>✕</button>
              </div>
            );
          })}
          <button type="button" className="btn secondary" onClick={() => onChange([...rows, emptyKitRow()])}>+ Qism qo'shish</button>
          {alloc.length > 0 && (
            <div style={{ fontSize: 14, marginTop: 10, fontWeight: 700 }}>
              Qismlar jami narxi: {money(partsTotal)}
              {Number(kitSalePrice) > 0 && <span style={{ color: 'var(--text-dim)' }}> (butun holda: {money(kitSalePrice)})</span>}
              {showCost && Number(kitCost) > 0 && (
                <div style={{ color: 'var(--green)' }}>
                  Qismlarga bo'lib sotilsa foyda: {money(partsTotal - Number(kitCost))}
                  {Number(kitSalePrice) > 0 && <span style={{ color: 'var(--text-dim)' }}> • butun sotilsa: {money(Number(kitSalePrice) - Number(kitCost))}</span>}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Qo'lda razbor oynasi.
export function RazborModal({ product, locations, defaultLocationId, showCost, onClose, onDone }) {
  const withStock = locations.filter((l) => stockAt(product, l.id) > 0);
  const [locationId, setLocationId] = useState(
    withStock.some((l) => Number(l.id) === Number(defaultLocationId)) ? defaultLocationId : (withStock[0]?.id ?? defaultLocationId)
  );
  const [count, setCount] = useState('1');
  const [saving, setSaving] = useState(false);
  const available = locations.length > 0 ? stockAt(product, locationId) : Number(product.quantity) || 0;
  const n = Math.round(Number(count) || 0);
  const parts = product.kit_parts_info || [];

  async function submit(e) {
    e.preventDefault();
    if (!(n > 0)) { alert("Sonini to'g'ri kiriting"); return; }
    setSaving(true);
    try {
      await api.disassembleProduct(product.id, { location_id: locationId ?? undefined, count: n });
      onDone();
    } catch (err) {
      alert(err.message || 'Xatolik yuz berdi');
    }
    setSaving(false);
  }

  return (
    <div className="modal-overlay">
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit} style={{ maxWidth: 560 }}>
        <h3 style={{ marginTop: 0 }}>🔧 Razbor: {product.name}</h3>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 10 }}>
          Komplekt qoldiqdan ayiriladi, uning qismlari alohida mahsulot sifatida qoldiqqa qo'shiladi.
        </div>
        {locations.length > 1 && (
          <LocationPicker locations={withStock.length ? withStock : locations} value={locationId} onChange={setLocationId} label="Qayerda razbor qilinadi?" />
        )}
        <div className="form-row">
          <label>Nechta komplekt? (bor: {available})</label>
          <input type="text" inputMode="numeric" value={count} onFocus={(e) => e.target.select()} onChange={(e) => setCount(e.target.value.replace(/[^0-9]/g, ''))} />
        </div>
        <table className="xl-table xl-flat">
          <thead><tr><th>Qism</th><th>Qo'shiladi</th>{showCost && <th>1 ta tannarxi</th>}</tr></thead>
          <tbody>
            {parts.map((p) => (
              <tr key={p.product_id}>
                <td>{p.name}</td>
                <td>+{Math.round(p.qty_per * (n || 0) * 100) / 100}</td>
                {showCost && <td>{som(p.allocated_unit_cost)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="modal-actions" style={{ display: 'flex', gap: 10, marginTop: 12 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Bekor qilish</button>
          <button className="btn" style={{ flex: 1 }} disabled={saving || !(n > 0) || n > available}>Razbor qilish</button>
        </div>
      </form>
    </div>
  );
}

// (2026-12-24) Komplekt qoldig'i bitta qatorda: «3 komplekt + 2 chap» (chap 5, o'ng 3).
const q3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
export const partShort = (kit, name) => { const n = String(name || ''); const k = String(kit || ''); return n.toLowerCase().startsWith(k.toLowerCase()) && n.length > k.length ? n.slice(k.length).trim() : n; };
export function KitStock({ product: p }) {
  const parts = p.kit_parts_info || [];
  const loose = parts.filter((k) => Number(k.quantity) > 0);
  const own = Number(p.quantity) || 0;
  return (
    <div className="kit-stock">
      <div>{[own > 0 && `${q3(own)} komplekt`, ...loose.map((k) => `${q3(k.quantity)} ${partShort(p.name, k.name)}`)].filter(Boolean).join(' + ') || "qolmagan"}</div>
      <small>{parts.map((k) => `${partShort(p.name, k.name)} ${q3(own * k.qty_per + Number(k.quantity))}`).join(', ')}</small>
    </div>
  );
}
