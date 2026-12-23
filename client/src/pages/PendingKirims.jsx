import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useXlHead } from '../lib/xlHead.js';
import { som } from '../lib/som.js';

// ---------------------------------------------------------------------
// (2026-12-14) 📥 KUTILAYOTGAN KIRIMLAR.
//
// Telefondan Claude/ChatGPT orqali ovoz bilan aytilgan va AI'da
// tasdiqlangan kirimlar shu yerga tushadi. Bu hali KIRIM EMAS — qoldiq,
// kassa, qarz o'zgarmagan. «Tekshirish va kirim qilish» — ta'minotchining
// odatdagi kirim formasi hamma narsasi to'lgan holda ochiladi; xato
// tuzatilib «Saqlash» bosilgandagina kirim bo'ladi.
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}
function dt(iso) {
  return iso ? new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}
const PAY = { naqd: '💵 Naqd (kassadan)', karta: '💳 Karta (kassadan)', nasiya: "📒 Nasiya (ta'minotchiga qarz)", boshlangich: "📦 To'lovsiz — do'konda oldindan bor edi (kassa va qarzga tegmaydi)" };
const isOpening = (p) => p?.payment?.mode === 'boshlangich';
function payText(p) {
  if (!p) return '—';
  if (p.mode === 'aralash') return `🔀 Aralash: naqd ${money(p.naqd)}, karta ${money(p.karta)}, nasiya ${money(p.nasiya)}`;
  return PAY[p.mode] || '—';
}
const DAY = 24 * 3600 * 1000;

export default function PendingKirims() {
  const xlHeadRef = useXlHead(); // (2026-12-18) Excel ko'rinishi: qotib turadigan tepa qism
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const highlight = Number(params.get('ochish')) || null;
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [showClosed, setShowClosed] = useState(false);

  async function load() {
    try {
      setData(await api.listPendingKirims());
      setErr('');
    } catch (e) {
      setErr(e.message || 'Yuklab bo\'lmadi');
    }
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    window.addEventListener('posway-pendingkirims-changed', load);
    return () => { clearInterval(t); window.removeEventListener('posway-pendingkirims-changed', load); };
  }, []);
  useEffect(() => {
    if (!highlight || !data) return;
    setTimeout(() => document.getElementById(`pk-${highlight}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
  }, [highlight, data]);

  async function cancel(p) {
    const reason = window.prompt(`Kutilayotgan kirim #${p.id} (${p.supplier_name}, ${money(p.total)}) bekor qilinsinmi?\n\nHech narsa o'zgarmaydi (kirim bo'lmagan edi). Sababini yozing (ixtiyoriy):`, '');
    if (reason === null) return;
    try {
      await api.cancelPendingKirim(p.id, reason);
      window.dispatchEvent(new Event('posway-pendingkirims-changed'));
      load();
    } catch (e) {
      alert(e.message || 'Xatolik');
    }
  }

  const open = data?.open || [];
  const closed = data?.closed || [];

  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={xlHeadRef} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0 }}>📥 Kutilayotgan kirimlar</h2>
      </div>
      <div className="card" style={{ marginBottom: 16, fontSize: 15, color: 'var(--text-dim)' }}>
        Telefondan yuborilgan, hali saqlanmagan mahsulotlar. «Tekshirish va kirim qilish» ni bosing, xatosini tuzating va <b>Saqlash</b> ni bosing — shunda qoldiqqa qo'shiladi.
        Excel'dan kirim — <b>Mahsulotlar</b> bo'limida.
      </div>
      {err && <div className="card" style={{ color: 'var(--red)', fontWeight: 700 }}>{err}</div>}
      {!data && !err && <div className="card">Yuklanmoqda...</div>}
      {data && open.length === 0 && (
        <div className="card" style={{ fontSize: 17, fontWeight: 700 }}>✅ Kutilayotgan kirim yo'q.</div>
      )}
      {open.map((p) => {
        const old = Date.now() - Date.parse(p.created_at) >= DAY;
        return (
          <div key={p.id} id={`pk-${p.id}`} className={`card pk-card ${old ? 'is-old' : ''}`} style={highlight === p.id ? { boxShadow: '0 0 0 4px rgba(37,99,235,0.45)' } : undefined}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'baseline' }}>
              <div style={{ fontSize: 20, fontWeight: 900 }}>#{p.id} · {isOpening(p) ? "📦 Do'konda bor mahsulot (qoldiqni kiritish)" : <>🏭 {p.supplier_name}{p.supplier_status === 'yangi' && <span className="pk-tag yangi">yangi ta'minotchi</span>}</>}</div>
              <div style={{ fontSize: 20, fontWeight: 900 }}>{money(p.total)}</div>
            </div>
            <div style={{ fontSize: 15, color: 'var(--text-dim)', marginTop: 4 }}>
              {dt(p.created_at)} · {p.source || 'AI'}{p.created_by ? ` (${p.created_by})` : ''}{p.date ? ` · yetkazilgan kun: ${p.date}` : ''}
              {old && <b style={{ color: 'var(--red)' }}> · ⏰ 1 kundan beri kutyapti</b>}
            </div>
            <div style={{ fontSize: 16, fontWeight: 700, marginTop: 6 }}>To'lov: {payText(p.payment)}</div>
            <div style={{ fontSize: 15, marginTop: 4 }}>➕ boriga: <b>{p.items.filter((x) => x.status === 'bor').length}</b> · 🆕 yangi: <b>{p.items.filter((x) => x.status === 'yangi').length}</b>{p.items.some((x) => x.status === 'aniqlash') && <> · ❓ aniqlash kerak: <b>{p.items.filter((x) => x.status === 'aniqlash').length}</b></>}</div>
            <ol className="pk-items">
              {p.items.map((it) => (
                <li key={it.n}>
                  <b>{it.product_name || it.said_name}</b>
                  <span className={`pk-tag ${it.status}`}>{it.status === 'bor' ? '➕ boriga' : it.status === 'yangi' ? '🆕 yangi' : '❓ aniqlash kerak'}</span>
                  {' — '}{Number(it.quantity)} {it.unit || 'dona'} × {money(it.unit_cost)} = {money(it.quantity * it.unit_cost)}
                  {it.stock_now != null && <b className="kl-math" style={{ marginLeft: 6 }}>{it.stock_now} + {Number(it.quantity)} = {Math.round((it.stock_now + Number(it.quantity)) * 1000) / 1000}</b>}
                  {it.sale_price ? <span style={{ color: 'var(--text-dim)' }}> · sotish {money(it.sale_price)}</span> : null}
                  {it.warranty_days !== null && it.warranty_days !== undefined ? <span style={{ color: 'var(--text-dim)' }}> · kafolat {Number(it.warranty_days) === 0 ? "yo'q" : `${it.warranty_days} kun`}</span> : null}
                </li>
              ))}
            </ol>
            {p.note && <div style={{ marginTop: 6 }}>Izoh: {p.note}</div>}
            <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
              <button type="button" className="btn" style={{ fontSize: 17, padding: '12px 18px' }} onClick={() => navigate(isOpening(p) ? `/mahsulotlar?kutilayotgan=${p.id}` : `/taminotchilar?kutilayotgan=${p.id}`)}>✅ Tekshirish va kirim qilish</button>
              <button type="button" className="btn danger" onClick={() => cancel(p)}>❌ Bekor qilish</button>
            </div>
          </div>
        );
      })}

      {closed.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <button type="button" className="btn secondary" onClick={() => setShowClosed((v) => !v)}>
            {showClosed ? '▲' : '▼'} Oxirgilari ({closed.length})
          </button>
          {showClosed && (
            <table className="stack-table xl-table" style={{ marginTop: 10 }}>
              <thead><tr><th>#</th><th>Ta'minotchi</th><th>Jami</th><th>Holati</th></tr></thead>
              <tbody>
                {closed.map((p) => (
                  <tr key={p.id}>
                    <td data-label="#">#{p.id}</td>
                    <td data-label="Ta'minotchi">{isOpening(p) ? "📦 Do'konda bor mahsulot" : (p.final_supplier_name || p.supplier_name)}</td>
                    <td data-label="Jami">{som(p.total)}</td>
                    <td data-label="Holati">
                      {p.status === 'done'
                        ? <span className="badge green">✅ Kirim qilindi · {dt(p.done_at)}{p.done_by ? ` · ${p.done_by}` : ''}</span>
                        : <span className="badge red">❌ Bekor · {dt(p.cancelled_at)}{p.cancel_reason ? ` · ${p.cancel_reason}` : ''}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
