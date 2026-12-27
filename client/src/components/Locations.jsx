import ScanButton from './ScanCam.jsx';
import { hasCode, useScanSearch } from '../lib/scanSearch.js';
import { searchList } from '../lib/searchText.js';
import { branchKey } from '../lib/branch.js';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

// ---------------------------------------------------------------------
// JOYLAR (DO'KON / OMBOR) — umumiy komponentlar
//
// Mahsulotlar va Ta'minotchilar sahifalari shu fayldagi tayyor bo'laklarni
// ishlatadi: joylar ro'yxatini yuklash, "Kirim qayerga?" tanlovi (oxirgi
// tanlov eslab qolinadi), mahsulot qoldig'ini joylar bo'yicha ko'rsatish,
// "Ko'chirish" oynasi va "Joylar" boshqaruv oynasi.
// ---------------------------------------------------------------------

const KIRIM_LOCATION_KEY = branchKey('posway_kirim_location');

export function useLocations() {
  const [locations, setLocations] = useState([]);
  const [saleLocationId, setSaleLocationId] = useState(null);
  function reload() {
    return api.listLocations().then((res) => {
      setLocations(res.locations || []);
      setSaleLocationId(res.sale_location_id ?? null);
      return res;
    }).catch(() => {});
  }
  useEffect(() => { reload(); }, []);
  return { locations, saleLocationId, reload };
}

export function stockAt(product, locationId) {
  return Number(product?.stock?.[String(locationId)] || 0) || 0;
}

function fmtQty(n) {
  return Math.round((Number(n) || 0) * 1000) / 1000;
}

// Oxirgi tanlangan kirim joyi (faol joylar ichida bo'lsa) — aks holda do'kon.
export function defaultKirimLocationId(locations, saleLocationId) {
  let saved = null;
  try { saved = localStorage.getItem(KIRIM_LOCATION_KEY); } catch { /* ignore */ }
  if (saved && locations.some((l) => String(l.id) === String(saved))) return Number(saved);
  return saleLocationId ?? locations[0]?.id ?? null;
}

export function rememberKirimLocation(id) {
  try { localStorage.setItem(KIRIM_LOCATION_KEY, String(id)); } catch { /* ignore */ }
}

// "Qayerga?" tanlovi — katta, bosish oson tugmalar ko'rinishida.
export function LocationPicker({ locations, value, onChange, label = 'Qayerga tushadi? *', className = '' }) {
  if (!locations || locations.length === 0) return null;
  return (
    <div className={`form-row ${className}`}>
      <label>{label}</label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {locations.map((l) => (
          <button
            key={l.id}
            type="button"
            className={`btn ${Number(value) === Number(l.id) ? '' : 'secondary'}`}
            style={{ flex: '1 1 120px', fontWeight: 700 }}
            onClick={() => { onChange(Number(l.id)); rememberKirimLocation(l.id); }}
          >
            {l.type === 'ombor' ? '🏬' : '🏪'} {l.name}
          </button>
        ))}
      </div>
    </div>
  );
}

// Mahsulot qoldig'ini joylar bo'yicha qisqa ko'rsatish: "Do'kon 3 · Ombor 9".
export function StockBreakdown({ product, locations }) {
  if (!locations || locations.length < 2) return null;
  return (
    <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4, whiteSpace: 'nowrap' }}>
      {locations.map((l) => `${l.name} ${fmtQty(stockAt(product, l.id))}`).join(' · ')}
    </div>
  );
}

// ---------------------------------------------------------------------
// KO'CHIRISH OYNASI — bir yoki bir nechta mahsulotni bir joydan boshqasiga.
// ---------------------------------------------------------------------
export function TransferModal({ products, locations, initialProduct, onClose, onDone }) {
  const shop = locations.find((l) => l.type === 'dokon');
  const store = locations.find((l) => l.type === 'ombor');
  // Odatiy yo'nalish: ombordan do'konga (eng ko'p ishlatiladigan holat).
  const [fromId, setFromId] = useState(() => {
    if (initialProduct && store && stockAt(initialProduct, store.id) <= 0 && shop) return shop.id;
    return store?.id ?? locations[0]?.id;
  });
  const [toId, setToId] = useState(() => {
    if (initialProduct && store && stockAt(initialProduct, store.id) <= 0 && shop) return store.id;
    return shop?.id ?? locations[1]?.id;
  });
  const [lines, setLines] = useState(() => (initialProduct ? [{ key: 1, product_id: initialProduct.id, quantity: '' }] : [{ key: 1, product_id: '', quantity: '' }]));
  const [search, setSearch] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const available = useMemo(
    () => products.filter((p) => !p.is_deleted && stockAt(p, fromId) > 0),
    [products, fromId]
  );
  const productById = (id) => products.find((p) => String(p.id) === String(id));

  function swap() {
    setFromId(toId);
    setToId(fromId);
  }

  function addProductLine(p) {
    setLines((ls) => {
      const emptyLine = ls.find((l) => !l.product_id);
      if (ls.some((l) => String(l.product_id) === String(p.id))) return ls;
      if (emptyLine) return ls.map((l) => (l.key === emptyLine.key ? { ...l, product_id: p.id } : l));
      return [...ls, { key: Date.now(), product_id: p.id, quantity: '' }];
    });
    setSearch('');
  }

  // Skaner: mol darrov ro'yxatga tushadi, yana skanerlansa soni 1 taga oshadi.
  const scanRef = useScanSearch((code) => {
    const p = available.find((x) => hasCode([x.barcode, ...(x.alt_barcodes || [])], code));
    if (!p) { setSearch(code); return; }
    setSearch('');
    setLines((ls) => {
      if (ls.some((l) => String(l.product_id) === String(p.id))) return ls.map((l) => (String(l.product_id) === String(p.id) ? { ...l, quantity: String(Math.min(stockAt(p, fromId), (Number(String(l.quantity).replace(',', '.')) || 0) + 1)) } : l));
      const line = { key: Date.now(), product_id: p.id, quantity: String(Math.min(1, stockAt(p, fromId))) };
      const empty = ls.find((l) => !l.product_id);
      return empty ? ls.map((l) => (l === empty ? { ...line, key: l.key } : l)) : [...ls, line];
    });
  }, { modal: true });

  async function handleSubmit(e) {
    e.preventDefault();
    if (String(fromId) === String(toId)) { alert("Qayerdan va qayerga bir xil bo'lishi mumkin emas"); return; }
    const items = lines
      .filter((l) => l.product_id)
      .map((l) => ({ product_id: Number(l.product_id), quantity: Number(String(l.quantity).replace(',', '.')) || 0 }));
    if (items.length === 0) { alert('Kamida bitta mahsulot tanlang'); return; }
    for (const it of items) {
      const p = productById(it.product_id);
      if (!(it.quantity > 0)) { alert(`"${p?.name}" uchun miqdorni kiriting`); return; }
      if (it.quantity > stockAt(p, fromId) + 1e-9) {
        alert(`"${p?.name}": ${locations.find((l) => l.id === fromId)?.name}da faqat ${fmtQty(stockAt(p, fromId))} bor`);
        return;
      }
    }
    setSaving(true);
    try {
      await api.transferStock({ from_location_id: fromId, to_location_id: toId, items, note });
      onDone();
    } catch (err) {
      alert(err.message || "Ko'chirishda xatolik yuz berdi");
    } finally {
      setSaving(false);
    }
  }

  const fromName = locations.find((l) => l.id === fromId)?.name || '';
  const toName = locations.find((l) => l.id === toId)?.name || '';
  const searchResults = search.trim()
    ? searchList(available, search, (p) => [p.name, p.brand, p.car_models], (p) => [p.barcode, ...(p.alt_barcodes || [])]).slice(0, 8)
    : [];

  return (
    <div className="modal-overlay">
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit} style={{ maxWidth: 640 }}>
        <h3 style={{ marginTop: 0 }}>⇄ Mahsulot ko'chirish</h3>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 8, alignItems: 'end' }}>
          <div className="form-row" style={{ marginBottom: 0 }}>
            <label>Qayerdan</label>
            <select value={fromId} onChange={(e) => setFromId(Number(e.target.value))}>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
          <button type="button" className="btn secondary" onClick={swap} title="Almashtirish" style={{ fontWeight: 700 }}>⇄</button>
          <div className="form-row" style={{ marginBottom: 0 }}>
            <label>Qayerga</label>
            <select value={toId} onChange={(e) => setToId(Number(e.target.value))}>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
        </div>

        <div className="form-row" style={{ marginTop: 12 }}>
          <label>Mahsulot qo'shish ({fromName}da bor mahsulotlar)</label>
          <div className="scan-row"><input ref={scanRef} placeholder="Nomini yozing yoki skanerlang" value={search} onChange={(e) => setSearch(e.target.value)} /><ScanButton onCode={(code) => scanRef.scan(code)} /></div>
          {searchResults.length > 0 && (
            <div style={{ border: '1px solid var(--border, #ddd)', borderRadius: 8, marginTop: 4, maxHeight: 220, overflowY: 'auto' }}>
              {searchResults.map((p) => (
                <div
                  key={p.id}
                  onClick={() => addProductLine(p)}
                  style={{ padding: '8px 10px', cursor: 'pointer', borderBottom: '1px solid var(--border, #eee)', display: 'flex', justifyContent: 'space-between', gap: 8 }}
                >
                  <span>{p.name}{p.brand ? ` — ${p.brand}` : ''}</span>
                  <b>{fromName}da: {fmtQty(stockAt(p, fromId))} {p.unit || 'dona'}</b>
                </div>
              ))}
            </div>
          )}
        </div>

        <table className="xl-table xl-flat">
          <thead>
            <tr><th>Mahsulot</th><th>{fromName}da bor</th><th>Ko'chiriladi</th><th></th></tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const p = productById(l.product_id);
              return (
                <tr key={l.key}>
                  <td>
                    {p ? p.name : (
                      <select value="" onChange={(e) => { const pp = productById(e.target.value); if (pp) addProductLine(pp); }}>
                        <option value="">— tanlang —</option>
                        {available.map((ap) => <option key={ap.id} value={ap.id}>{ap.name}</option>)}
                      </select>
                    )}
                  </td>
                  <td>{p ? `${fmtQty(stockAt(p, fromId))} ${p.unit || 'dona'}` : '-'}</td>
                  <td style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      type="text"
                      inputMode="decimal"
                      style={{ width: 90 }}
                      value={l.quantity}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: e.target.value.replace(',', '.') } : x)))}
                    />
                    {p && (
                      <button
                        type="button"
                        className="btn secondary"
                        style={{ fontSize: 11, padding: '2px 8px' }}
                        onClick={() => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: String(fmtQty(stockAt(p, fromId))) } : x)))}
                      >
                        Hammasi
                      </button>
                    )}
                  </td>
                  <td>
                    {lines.length > 1 && (
                      <button type="button" className="btn danger" style={{ fontSize: 11, padding: '2px 8px' }} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>✕</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="form-row" style={{ marginTop: 10 }}>
          <label>Izoh (ixtiyoriy)</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        <div style={{ fontWeight: 700, margin: '6px 0 10px' }}>{fromName} → {toName}</div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Bekor qilish</button>
          <button className="btn" style={{ flex: 1 }} disabled={saving}>{saving ? 'Saqlanmoqda...' : "Ko'chirish"}</button>
        </div>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------
// JOYLAR BOSHQARUVI — ro'yxat, jami qiymat, yangi joy qo'shish,
// nomini o'zgartirish, bo'sh joyni yopish (arxivlash).
// ---------------------------------------------------------------------
export function LocationsModal({ isAdmin, showCostPrices, onClose, onChanged }) {
  const [rows, setRows] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState('ombor');
  const [tab, setTab] = useState('joylar');

  function reload() {
    api.listLocations().then((res) => setRows(res.locations || [])).catch(() => {});
    api.listTransfers().then(setTransfers).catch(() => {});
  }
  useEffect(() => { reload(); }, []);

  async function add(e) {
    e.preventDefault();
    try {
      await api.createLocation({ name: newName, type: newType });
      setNewName('');
      reload();
      onChanged();
    } catch (err) {
      alert(err.message || 'Xatolik yuz berdi');
    }
  }

  async function rename(l) {
    const name = prompt('Yangi nom:', l.name);
    if (!name || name.trim() === l.name) return;
    try {
      await api.updateLocation(l.id, { name: name.trim() });
      reload();
      onChanged();
    } catch (err) {
      alert(err.message || 'Xatolik yuz berdi');
    }
  }

  async function archive(l) {
    if (!confirm(`"${l.name}" yopilsinmi? (Ichida mahsulot qolmagan bo'lishi kerak)`)) return;
    try {
      await api.updateLocation(l.id, { is_archived: true });
      reload();
      onChanged();
    } catch (err) {
      alert(err.message || 'Xatolik yuz berdi');
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720 }}>
        <h3 style={{ marginTop: 0 }}>🏬 Joylar (do'kon / ombor)</h3>
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <button type="button" className={`btn ${tab === 'joylar' ? '' : 'secondary'}`} onClick={() => setTab('joylar')}>Joylar</button>
          <button type="button" className={`btn ${tab === 'tarix' ? '' : 'secondary'}`} onClick={() => setTab('tarix')}>Ko'chirishlar tarixi</button>
        </div>

        {tab === 'joylar' ? (
          <>
            <table className="xl-table xl-flat">
              <thead>
                <tr><th>Joy</th><th>Turi</th><th>Mahsulot turi</th><th>Jami birlik</th><th>Tan narx qiymati</th>{isAdmin && <th></th>}</tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.id}>
                    <td><b>{l.name}</b></td>
                    <td>{l.type === 'ombor' ? 'Ombor' : "Do'kon"}</td>
                    <td>{l.product_count}</td>
                    <td>{fmtQty(l.total_units)}</td>
                    <td>{showCostPrices ? `${Math.round(l.cost_value).toLocaleString('uz-UZ')} so'm` : '••••••'}</td>
                    {isAdmin && (
                      <td style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="btn secondary" style={{ fontSize: 12 }} onClick={() => rename(l)}>Nomi</button>
                        <button type="button" className="btn danger" style={{ fontSize: 12 }} onClick={() => archive(l)}>Yopish</button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {isAdmin && (
              <form onSubmit={add} style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                <input required placeholder="Yangi joy nomi (masalan: 2-do'kon)" value={newName} onChange={(e) => setNewName(e.target.value)} style={{ flex: '2 1 200px' }} />
                <select value={newType} onChange={(e) => setNewType(e.target.value)} style={{ flex: '1 1 120px' }}>
                  <option value="ombor">Ombor</option>
                  <option value="dokon">Do'kon</option>
                </select>
                <button className="btn">+ Qo'shish</button>
              </form>
            )}
          </>
        ) : (
          <table className="xl-table xl-flat">
            <thead>
              <tr><th>Sana</th><th>Yo'nalish</th><th>Mahsulotlar</th><th>Kim</th></tr>
            </thead>
            <tbody>
              {transfers.map((t) => (
                <tr key={t.id}>
                  <td>{new Date(t.created_at).toLocaleString('uz-UZ')}</td>
                  <td>{t.from_location_name} → {t.to_location_name}{t.note && <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{t.note}</div>}</td>
                  <td>{(t.items || []).map((i) => `${i.product_name} × ${fmtQty(i.quantity)} ${i.unit || ''}`).join(', ')}</td>
                  <td>{t.created_by}</td>
                </tr>
              ))}
              {transfers.length === 0 && <tr><td colSpan={4} style={{ color: 'var(--text-dim)' }}>Hali ko'chirish bo'lmagan</td></tr>}
            </tbody>
          </table>
        )}

        <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 14 }} onClick={onClose}>Yopish</button>
      </div>
    </div>
  );
}
