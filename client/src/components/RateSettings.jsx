import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';
import RateReview from './RateReview.jsx';
import { printBarcodeLabel, buildBarcodeLabelData } from '../lib/receipt.js';
import { setGuard, clearGuard } from '../lib/unsavedGuard.js';

// ---------------------------------------------------------------------
// (2026-12-18) 💵 DOLLAR KURSI — avval Mahsulotlar sahifasida turardi.
// Kurs saqlangach, tannarxi o'zgargan mahsulotlar shu yerning o'zida chiqadi.
// ---------------------------------------------------------------------

const som = (n) => Number(n || 0).toLocaleString('uz-UZ');
const when = (iso) => new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function RateSettings() {
  const [info, setInfo] = useState(null);
  const [value, setValue] = useState('');
  const [review, setReview] = useState([]);
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [cbu, setCbu] = useState(undefined); // Markaziy bank kursi (faqat taklif)

  const loadReview = () => api.listProducts().then((rows) => setReview(rows.filter((p) => !p.is_deleted && p.price_review)));
  async function load() {
    const r = await api.getUsdRate();
    setInfo(r);
    setValue(r.rate ? String(r.rate) : '');
    await loadReview();
  }
  useEffect(() => { api.getCbuRate().then((r) => setCbu(r.cbu)).catch(() => setCbu(null)); }, []);
  useEffect(() => { load().catch((e) => setMsg('❌ ' + e.message)); }, []);

  async function save() {
    const rate = Number(value) || 0;
    if (!(rate > 0)) { setMsg("❌ Kursni yozing, masalan 12 800"); return false; }
    // Nol tushib qolsa yoki ortiqcha yozilsa hamma tannarx buzilardi.
    const old = Number(info?.rate) || 0;
    if (old > 0 && (rate > old * 1.5 || rate < old / 1.5)
      && !confirm(`Kurs ${som(old)} dan ${som(rate)} ga o'zgaryapti — farq juda katta. To'g'rimi?`)) return false;
    setSaving(true);
    setMsg('');
    let ok = false;
    try {
      const r = await api.setUsdRate(rate);
      await load();
      const n = (r.changed || []).length;
      setMsg(n > 0 ? `✅ Kurs saqlandi. ${n} ta mahsulotning tannarxi o'zgardi — narxini pastda ko'rib chiqing.` : '✅ Kurs saqlandi');
      ok = true;
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
    setSaving(false);
    return ok;
  }

  async function label(p) {
    try {
      const barcode = p.barcode || (await api.generateProductBarcode(p.id)).barcode;
      await printBarcodeLabel(buildBarcodeLabelData({ ...p, barcode }), 1);
    } catch (e) {
      alert(e.message || "Yorliqni chiqarib bo'lmadi");
    }
  }

  const ref = useRef({});
  ref.current = { info, value, save };
  useEffect(() => {
    const g = {
      isDirty: () => !!ref.current.info && (Number(ref.current.value) || 0) !== (Number(ref.current.info.rate) || 0),
      save: () => ref.current.save(),
    };
    setGuard(g);
    return () => clearGuard(g);
  }, []);

  if (!info) return <div className="card">{msg || 'Yuklanmoqda...'}</div>;
  return (
    <div style={{ maxWidth: 1100 }}>
      <div className="card" style={{ marginBottom: 14 }}>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <b style={{ fontSize: 24 }}>1$ =</b>
          <div style={{ width: 190 }}><MoneyInput value={value} onFocus={(e) => e.target.select()} onChange={setValue} /></div>
          <b style={{ fontSize: 20 }}>so'm</b>
          <button className="btn" disabled={saving}>{saving ? 'Saqlanmoqda...' : 'Saqlash'}</button>
        </form>
        {cbu && (
          <div style={{ marginTop: 12, fontSize: 17, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>🏦 Markaziy bank{cbu.date ? ` (${cbu.date})` : ''}: <b>{som(cbu.rate)}</b></span>
            {Number(value) !== cbu.rate && <button type="button" className="btn secondary" onClick={() => setValue(String(cbu.rate))}>Shu kursni yozish</button>}
          </div>
        )}
        {cbu === null && <div style={{ marginTop: 12, fontSize: 16, color: 'var(--text-dim)' }}>🏦 Markaziy bank kursi hozir olinmadi. Kursni o'zingiz yozing.</div>}
        {info.updated_at && <div style={{ marginTop: 10, fontSize: 16 }}>Oxirgi marta o'zgargan: <b>{when(info.updated_at)}</b></div>}
        <div style={{ marginTop: 6, fontSize: 16, color: 'var(--text-dim)' }}>Kurs faqat tannarxi dollarda yozilgan mahsulotlarga ta'sir qiladi. Sotish narxi o'zi o'zgarmaydi.</div>
        {msg && <div style={{ marginTop: 10, fontWeight: 800, fontSize: 17, color: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</div>}
      </div>

      {review.length > 0 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h3 style={{ marginTop: 0 }}>⚠️ Narxini qayta ko'ring: {review.length} ta mahsulot</h3>
          <RateReview products={review} onChanged={loadReview} onLabel={label} />
        </div>
      )}

      {info.history?.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Kurs tarixi</h3>
          <table className="xl-table xl-flat">
            <thead><tr><th>Sana</th><th>Kurs</th><th>O'zgargan mahsulotlar</th><th>Kim</th></tr></thead>
            <tbody>
              {info.history.slice(0, 10).map((h) => (
                <tr key={h.at}>
                  <td>{when(h.at)}</td>
                  <td>{h.old_rate ? `${som(h.old_rate)} → ` : ''}<b>{som(h.rate)}</b></td>
                  <td>{h.changed_count || 0} ta</td>
                  <td>{h.by}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
