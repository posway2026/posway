import ScanButton from '../components/ScanCam.jsx';
import { useScanSearch } from '../lib/scanSearch.js';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useLocations } from '../components/Locations.jsx';
import { ListExportButtons } from '../lib/listExport.jsx';
import { useAuth } from '../AuthContext.jsx';
import { MovementDocButton, MovementDocModal } from '../components/MovementDoc.jsx';
import { useXlHead } from '../lib/xlHead.js';
import { som } from '../lib/som.js';

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

// (32) Harakat turlari — umumiy tarixda o'qish oson bo'lishi uchun.
const MOVEMENT_LABELS = {
  kirim: { label: '📥 Kirim', color: 'green' },
  sotuv: { label: '🛒 Sotuv', color: 'red' },
  qaytarish: { label: '↩️ Qaytarish', color: 'orange' },
  hisobdan_chiqarish: { label: '🗑️ Hisobdan chiqarish', color: 'red' },
  tuzatish: { label: '✏️ Tuzatish', color: 'orange' },
  kirim_bekor: { label: '❌ Kirim bekor qilindi', color: 'red' },
  kochirish: { label: "⇄ Ko'chirish", color: 'blue' },
  filialga: { label: "🚚 Filialga jo'natildi", color: 'blue' },
  filialdan: { label: '📦 Filialdan keldi', color: 'blue' },
  birlashtirish: { label: "🔗 Bittasiga qo'shildi", color: 'blue' },
  razbor: { label: '🔧 Razbor', color: 'blue' },
  yigish: { label: "🧩 Yig'ildi", color: 'blue' },
  taminotchiga: { label: "↩️ Ta'minotchiga", color: 'orange' },
  yaroqsiz: { label: '🗑️ Yaroqsiz (sanashda)', color: 'red' },
  yoqotildi: { label: "🔍 Yo'qolgan", color: 'red' },
  topildi: { label: '✅ Topildi', color: 'green' },
};

// Mahalliy (Toshkent) kun — tunda ham bugungi sana chiqsin.
function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// (32) Butun do'kon bo'yicha barcha kirim/sotuv/qaytarish/hisobdan
// chiqarish/tuzatish harakatlari — bitta umumiy tarix, bir joydan
// filtrlab ko'rish mumkin. Bu yozuvlar boshqa joydan (sotuv, kirim)
// o'chirilsa/o'zgarsa ham o'zgarmay qoladi, shuning uchun har doim
// to'liq va ishonchli "nima bo'lganini" ko'rsatadi.
export default function StockMovements() {
  const xlHeadRef = useXlHead(); // (2026-12-18) Excel ko'rinishi: qotib turadigan tepa qism
  const { can } = useAuth();
  const navigate = useNavigate();
  const showCost = can('hisobot') || can('mahsulot_tahrir') || can('kirim');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [useDateRange, setUseDateRange] = useState(false);
  const [from, setFrom] = useState(todayStr());
  const [to, setTo] = useState(todayStr());
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  // Joylar (do'kon/ombor) bo'yicha filtr.
  const { locations } = useLocations();
  const [locationId, setLocationId] = useState('');
  const [openDoc, setOpenDoc] = useState(null);
  // Har bir mahsulotning o'lchov birligi (dona/litr/kg...) — miqdor yonida
  // to'g'ri birlik ko'rinishi uchun.
  const [unitById, setUnitById] = useState({});
  useEffect(() => {
    api.listProducts('', true).then((rows) => setUnitById(Object.fromEntries(rows.map((p) => [p.id, p.unit || 'dona'])))).catch(() => {});
  }, []);

  const scanRef = useScanSearch((code) => { setQ(code); load(code); });
  function load(text = q) {
    setLoading(true);
    const params = { type: type || undefined, q: text || undefined, location_id: locationId || undefined };
    if (useDateRange) {
      params.from = from;
      params.to = to;
    }
    api.listStockMovements(params).then(setRows).catch(() => setRows([])).finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, [useDateRange, from, to, type, locationId]);

  function handleSearch(e) {
    e.preventDefault();
    load();
  }

  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={xlHeadRef}>
        <h2 style={{ margin: 0 }}>Mahsulotlar tarixi</h2>
        <ListExportButtons
          getData={() => ({
            title: 'Mahsulotlar tarixi',
            columns: [
              { label: 'Sana' }, { label: 'Harakat' }, { label: 'Mahsulot' }, { label: 'Miqdor', align: 'right' },
              { label: 'Qoldiq', align: 'right' }, { label: 'Kim/Nima' }, { label: 'Kim bajardi' },
            ],
            rows: rows.map((m) => [
              new Date(m.created_at).toLocaleString('uz-UZ'),
              (MOVEMENT_LABELS[m.type]?.label || m.type) + (m.location_name ? ` (${m.location_name})` : ''),
              m.product_name || '-',
              `${m.quantity_delta > 0 ? '+' : ''}${m.quantity_delta} ${unitById[m.product_id] || 'dona'}`,
              String(m.balance_after ?? '-'),
              [m.supplier_name || m.customer_name, m.note, m.doc?.kind === 'chek' ? `Chek #${m.doc.id}` : ''].filter(Boolean).join(' — ') || '-',
              m.performed_by || '-',
            ]),
          })}
        />
      <form className="xl-filters" onSubmit={handleSearch}>
        <input
          ref={scanRef}
          placeholder="Qidirish: mahsulot, skaner, ta'minotchi, mijoz, izoh..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="xl-search"
        />
        <ScanButton onCode={(code) => { setQ(code); load(code); }} />
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Barcha turlar</option>
          <option value="kirim">📥 Kirim</option>
          <option value="sotuv">🛒 Sotuv</option>
          <option value="qaytarish">↩️ Qaytarish</option>
          <option value="hisobdan_chiqarish">🗑️ Hisobdan chiqarish</option>
          <option value="tuzatish">✏️ Tuzatish</option>
          <option value="kirim_bekor">❌ Kirim bekor qilindi</option>
          <option value="kochirish">⇄ Ko'chirish</option>
          <option value="filialga">🚚 Filialga jo'natildi</option>
          <option value="filialdan">📦 Filialdan keldi</option>
          <option value="razbor">🔧 Razbor</option>
          <option value="birlashtirish">🔗 Bittasiga qo'shildi</option>
          <option value="yaroqsiz">🗑️ Yaroqsiz (sanashda)</option>
          <option value="yoqotildi">🔍 Yo'qolgan</option>
          <option value="topildi">✅ Topildi</option>
        </select>
        {locations.length > 1 && (
          <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">Hamma joylar</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
          <input type="checkbox" checked={useDateRange} onChange={(e) => setUseDateRange(e.target.checked)} />
          Sana oralig'i
        </label>
        {useDateRange && (
          <>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </>
        )}
        <button className="btn">Qidirish</button>
      </form>
      </div>

      <div className="card goods-note">
        <div>Bu yerda faqat <b>mahsulotlar</b>: qaysi mahsulot qachon keldi, sotildi, qaytdi yoki ko'chirildi. Bitta mahsulotning tarixi — Mahsulotlar sahifasidagi «🕘 Tarix» tugmasida.</div>
        <button type="button" className="btn" onClick={() => navigate('/kassa-harakatlari')}>💸 Pul harakatlari</button>
      </div>


      <div className="card">
        {loading ? (
          <div style={{ color: 'var(--text-dim)' }}>Yuklanmoqda...</div>
        ) : (
          <table className="stack-table xl-table moves-table">
            <thead>
              <tr><th>Sana</th><th>Harakat</th><th>Mahsulot</th><th>Miqdor</th><th>Qoldiq</th><th>Kim/Nima</th><th>Kim bajardi</th></tr>
            </thead>
            <tbody>
              {rows.map((m) => {
                const meta = MOVEMENT_LABELS[m.type] || { label: m.type, color: '' };
                return (
                  <tr key={m.id}>
                    <td data-label="Sana">{new Date(m.created_at).toLocaleString('uz-UZ')}</td>
                    <td data-label="Harakat">
                      <div>
                      <span className={`badge ${meta.color}`}>{meta.label}</span>
                      {m.location_name && <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 3 }}>📍 {m.location_name}</div>}
                      </div>
                    </td>
                    <td className="stack-title">{m.product_name || '-'}</td>
                    <td data-label="Miqdor" style={{ color: m.quantity_delta < 0 ? 'var(--red)' : m.quantity_delta > 0 ? 'var(--green)' : undefined }}>
                      <div>
                      {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta} {unitById[m.product_id] || 'dona'}
                      {(m.unit_cost || m.unit_price) ? (
                        <div className="nowrap-lines" style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                          {m.unit_cost && showCost ? <div>tan narx: {som(m.unit_cost)}</div> : null}
                          {m.unit_price ? <div>sotuv narx: {som(m.unit_price)}</div> : null}
                        </div>
                      ) : null}
                      </div>
                    </td>
                    <td data-label="Qoldiq">
                      <div>
                      {m.type === 'kirim' && m.balance_after != null && m.quantity_delta > 0 ? `${Math.round((m.balance_after - m.quantity_delta) * 1000) / 1000} + ${m.quantity_delta} = ${m.balance_after}` : (m.balance_after ?? '-')}
                      {m.location_balance_after != null && (
                        <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{m.location_name}da: {m.location_balance_after}</div>
                      )}
                      </div>
                    </td>
                    <td data-label="Kim/Nima">
                      <div>
                      {m.supplier_name || m.customer_name || '-'}
                      {m.payment_type && <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{m.payment_type === 'boshlangich' ? '📦 oldindan bor edi' : m.payment_type}</div>}
                      {m.note && !(m.doc?.kind === 'opening' && /^Boshlang'ich qoldiq/.test(m.note)) && <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{m.note}</div>}
                      <MovementDocButton doc={m.doc} onOpen={setOpenDoc} />
                      </div>
                    </td>
                    <td data-label="Kim bajardi">{m.performed_by || '-'}</td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={7} style={{ color: 'var(--text-dim)' }}>Harakat topilmadi</td></tr>}
            </tbody>
          </table>
        )}
      </div>
      {openDoc && <MovementDocModal doc={openDoc} onClose={() => setOpenDoc(null)} />}
    </div>
  );
}
