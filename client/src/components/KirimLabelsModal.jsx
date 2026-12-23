import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';
import MarkupHint from './MarkupHint.jsx';
import { useMarkup } from '../lib/markup.js';
import { buildBarcodeLabelData, printLabelsBatch, LABEL_SIZE_MM } from '../lib/receipt.js';
import { som } from '../lib/som.js';
import { kitRowsFromProduct } from './KitEditor.jsx';

// ---------------------------------------------------------------------
// (2026-12-10) KIRIMDAN KEYIN NARX VA ETIKETKA.
//
// Yuk kirim qilib saqlangan zahoti shu oyna ochiladi: shu kirimdagi har bir
// mahsulot — kelgan soni, yangi tan narxi, sotish narxi (shu yerda
// o'zgartirish mumkin) va nechta etiketka (odatda kelgan soni). Bitta
// "Saqlash va chop etish" tugmasi: o'zgargan narxlar saqlanadi, kodi yo'q
// mahsulotga shtrix-kod yaratiladi va hammasi bir yo'la printerga ketadi.
// Keyin ham ta'minotchi → kirim hujjati → "🏷 Etiketka" orqali qayta ochsa bo'ladi.
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

function defaultCopies(product, qty) {
  const q = Number(qty) || 0;
  if (product?.dual_mode && Number(product.whole_size) > 0) return Math.max(1, Math.round(q / Number(product.whole_size)));
  if ((product?.unit || 'dona') !== 'dona') return 1;
  return Math.max(1, Math.round(q));
}

// (2026-12-14) priceOverrides — { [mahsulot_id]: yangi sotish narxi }: ovozli/tez
// kirimda aytilgan narx shu yerda oldindan qo'yiladi (saqlansa — o'zgaradi).
// (2026-12-18) items — kirim hujjati bo'lmagan «do'konda bor yuk» uchun:
// [{ product_id, quantity, unit_cost }] to'g'ridan-to'g'ri beriladi.
export default function KirimLabelsModal({ documentId, items = null, onClose, onDone, priceOverrides = null, title = '' }) {
  const [doc, setDoc] = useState(null);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const markup = useMarkup();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [d, products] = await Promise.all([
          items
            ? Promise.resolve({ id: 'opening', supplier_name: title || "Oldindan bor mahsulot", date: new Date().toISOString(), items: items.map((it) => ({ ...it, product_name: '' })) })
            : api.getKirimDocument(documentId),
          api.listProducts(),
        ]);
        if (!alive) return;
        // Bitta mahsulot to'lov bo'yicha 2 satrga bo'lingan bo'lishi mumkin — qo'shamiz.
        const byProduct = new Map();
        for (const it of d.items || []) {
          if (!it.product_id) continue;
          const key = String(it.product_id);
          const prev = byProduct.get(key);
          if (prev) prev.qty += Number(it.quantity) || 0;
          else byProduct.set(key, { product_id: it.product_id, name: it.product_name, qty: Number(it.quantity) || 0, unit_cost: Number(it.unit_cost) || 0 });
        }
        // (2026-12-24) Komplekt qismlari ham alohida qator: o'ng va chapning o'z etiketkasi.
        const source = [];
        for (const r of byProduct.values()) {
          const p = products.find((x) => String(x.id) === String(r.product_id));
          const parts = p?.kit_parts_info || [];
          const sides = kitRowsFromProduct(p).some((k) => k.side);
          source.push({ ...r, whole: parts.length > 0, no_auto: sides });
          for (const k of parts) source.push({ product_id: k.product_id, name: k.name, qty: r.qty * k.qty_per, unit_cost: Number(k.allocated_unit_cost) || 0, part: true, no_auto: !sides });
        }
        const list = source.map((r) => {
          const p = products.find((x) => String(x.id) === String(r.product_id));
          return {
            ...r,
            product: p || null,
            name: p?.name || r.name,
            unit: p?.unit || 'dona',
            sale_price: p
              ? String(priceOverrides && Number(priceOverrides[String(r.product_id)]) > 0 ? Math.round(Number(priceOverrides[String(r.product_id)])) : Math.round(Number(p.sale_price) || 0))
              : '',
            original_price: p ? Math.round(Number(p.sale_price) || 0) : 0,
            copies: p && !r.no_auto ? defaultCopies(p, r.qty) : 0,
            checked: !!p && !r.no_auto,
          };
        });
        setDoc(d);
        setRows(list);
      } catch (e) {
        if (alive) setError(e.message || 'Kirim hujjatini ochib bo\'lmadi');
      }
    })();
    return () => { alive = false; };
  }, [documentId]);

  // (2026-12-19) Tez tanlash: hammasi soniga qarab / bittadan / hech biri.
  // Keyin istalgan qatorni qo'lda +/− bilan tuzatsa bo'ladi.
  const [mode, setMode] = useState('soni');
  function setAll(m) {
    setMode(m);
    setRows((rs) => rs.map((r) => (r.product ? r.no_auto ? { ...r, checked: false, copies: 0 } : { ...r, checked: m !== 'none', copies: m === 'soni' ? defaultCopies(r.product, r.qty) : m === 'bitta' ? 1 : 0 } : r)));
  }

  function patch(i, p) {
    if ('copies' in p) setMode('qolda');
    setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...p, ...(p.checked && !(Number(r.copies) > 0) ? { copies: defaultCopies(r.product, r.qty) } : {}), ...(Number(p.copies) > 0 ? { checked: true } : {}) } : r)));
  }

  const chosen = rows.filter((r) => r.checked && r.product && Number(r.copies) > 0);
  const totalLabels = chosen.reduce((s, r) => s + Math.round(Number(r.copies) || 0), 0);

  async function saveAndPrint(print = true) {
    // Narx tan narxdan past bo'lsa — so'raymiz.
    const low = rows.filter((r) => r.product && Number(r.sale_price) > 0 && Number(r.sale_price) < r.unit_cost);
    if (low.length > 0 && !confirm(`Diqqat! Sotish narxi tan narxdan past:\n${low.map((r) => `• ${r.name}: ${money(r.sale_price)} < ${money(r.unit_cost)}`).join('\n')}\n\nShunday davom etilsinmi?`)) return;
    const noPrice = (print ? chosen : rows.filter((r) => r.product)).filter((r) => !(Number(r.sale_price) > 0));
    if (noPrice.length > 0) {
      alert(`Sotish narxini kiriting:\n${noPrice.map((r) => '• ' + r.name).join('\n')}`);
      return;
    }
    setBusy(true);
    try {
      // 1) O'zgargan narxlar.
      for (const r of rows) {
        if (!r.product) continue;
        const sp = Math.round(Number(r.sale_price) || 0);
        if (sp > 0 && sp !== r.original_price) {
          await api.markPriceReviewed(r.product.id, { sale_price: sp });
          r.product = { ...r.product, sale_price: sp };
          r.original_price = sp;
        }
      }
      if (print) {
        // 2) Shtrix-kodi yo'q (eski) mahsulotlarga kod yaratamiz.
        for (const r of chosen) {
          if (!r.product.barcode) {
            const res = await api.generateProductBarcode(r.product.id);
            r.product = { ...r.product, barcode: res.barcode };
          }
        }
        // 3) Hammasi bir yo'la.
        await printLabelsBatch(chosen.map((r) => ({ data: buildBarcodeLabelData({ ...r.product, ...(r.part && !(Number(r.product.costPrice) > 0) ? { costPrice: r.unit_cost, purchase_price: r.unit_cost } : {}), sale_price: Math.round(Number(r.sale_price) || 0) }), copies: Math.round(Number(r.copies) || 0) })));
        if (doc && doc.id !== 'opening' && !String(doc.id).startsWith('legacy-')) await api.markKirimLabelsPrinted(doc.id).catch(() => {});
      }
      onDone && onDone();
      onClose();
    } catch (e) {
      alert(e.message || 'Xatolik yuz berdi');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>🏷 Narx va etiketka{doc ? ` — ${doc.supplier_name}, ${new Date(doc.date).toLocaleDateString('uz-UZ')}` : ''}</h3>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 12 }}>
          Sotish narxini tekshiring, kerak bo'lsa o'zgartiring. Etiketka soni — kelgan soniga teng (o'zgartirsa bo'ladi, 0 — chiqmaydi). Etiketka {LABEL_SIZE_MM.width}×{LABEL_SIZE_MM.height} mm.
        </div>
        {error && <div style={{ color: 'var(--red)', fontWeight: 700 }}>{error}</div>}
        {!doc && !error && <div>Yuklanmoqda...</div>}
        {doc && rows.length > 0 && (
          <div className="lbl-quick">
            <b>Etiketka soni:</b>
            <button type="button" className={`btn secondary${mode === 'soni' ? ' on' : ''}`} onClick={() => setAll('soni')}>📦 Kelgan soniga qarab</button>
            <button type="button" className={`btn secondary${mode === 'bitta' ? ' on' : ''}`} onClick={() => setAll('bitta')}>1️⃣ Har biriga bittadan</button>
            <button type="button" className={`btn secondary${mode === 'none' ? ' on' : ''}`} onClick={() => setAll('none')}>🚫 Hech biri</button>
            {mode === 'qolda' && <span style={{ fontWeight: 700, color: 'var(--text-dim)' }}>✍️ qo'lda tuzatilgan</span>}
          </div>
        )}
        {doc && (
          <div className="x-scroll">
            <table className="xl-table xl-flat">
              <thead>
                <tr>
                  <th style={{ width: 40 }}></th>
                  <th>Mahsulot</th>
                  <th>Kelgan</th>
                  <th>Tan narx</th>
                  <th>Sotish narxi</th>
                  <th>Etiketka soni</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const sp = Number(r.sale_price) || 0;
                  const margin = sp > 0 && r.unit_cost > 0 ? Math.round(((sp - r.unit_cost) / r.unit_cost) * 100) : null;
                  return (
                    <tr key={r.product_id} style={!r.checked ? { opacity: 0.55 } : undefined}>
                      <td>
                        <input type="checkbox" className="big-check" checked={r.checked} disabled={!r.product} onChange={(e) => patch(i, { checked: e.target.checked })} style={{ width: 26, height: 26 }} />
                      </td>
                      <td style={{ fontWeight: 700 }}>
                        {r.part ? '↳ ' : ''}{r.name}
                        {r.whole && <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>butun komplekt</div>}
                        {!r.product && <div style={{ color: 'var(--red)', fontSize: 12 }}>mahsulot o'chirilgan</div>}
                      </td>
                      <td>{Math.round(r.qty * 1000) / 1000} {r.unit}</td>
                      <td>{som(r.unit_cost)}</td>
                      <td style={{ minWidth: 170 }}>
                        <MoneyInput value={r.sale_price} disabled={!r.product} onFocus={(e) => e.target.select()} onChange={(v) => patch(i, { sale_price: v })} />
                        {margin !== null && (
                          <div style={{ fontSize: 12, fontWeight: 700, color: margin < 0 ? 'var(--red)' : 'var(--green)' }}>
                            {margin < 0 ? `⚠️ tan narxdan past (${margin}%)` : `ustama +${margin}%`}
                          </div>
                        )}
                        {r.product && Number(r.sale_price) !== r.original_price && r.original_price > 0 && (
                          <button type="button" className="markup-hint markup-hint--btn" onClick={() => patch(i, { sale_price: String(r.original_price) })}>↩ avvalgisi {som(r.original_price)} qolsin</button>
                        )}
                        {r.product && !r.product.dual_mode && <MarkupHint cfg={markup} cost={r.unit_cost} value={r.sale_price} onUse={(v) => patch(i, { sale_price: v })} />}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <button type="button" className="btn secondary" style={{ minWidth: 44 }} disabled={!r.product} onClick={() => patch(i, { copies: Math.max(0, (Number(r.copies) || 0) - 1) })}>−</button>
                          <input type="number" min="0" max="200" value={r.copies} disabled={!r.product} onFocus={(e) => e.target.select()} onChange={(e) => patch(i, { copies: e.target.value })} style={{ width: 70, textAlign: 'center', fontWeight: 800 }} />
                          <button type="button" className="btn secondary" style={{ minWidth: 44 }} disabled={!r.product} onClick={() => patch(i, { copies: Math.min(200, (Number(r.copies) || 0) + 1) })}>+</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-dim)' }}>Bu hujjatda mahsulot yo'q</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        <div className="modal-actions" style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={busy} onClick={onClose}>Keyinroq</button>
          <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={busy || !doc} onClick={() => saveAndPrint(false)}>💾 Faqat narxni saqlash</button>
          <button type="button" className="btn" style={{ flex: 2, minHeight: 56, fontSize: 17 }} disabled={busy || !doc || totalLabels === 0} onClick={() => saveAndPrint(true)}>
            {busy ? 'Chiqarilmoqda...' : `🖨️ Saqlash va hammasini chop etish (${totalLabels} ta)`}
          </button>
        </div>
      </div>
    </div>
  );
}
