import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useOnline, isOnline, onNetChange } from '../lib/net.js';
import { listQueue, listDone, syncQueue, startOfflineSync, unseenWarnings, markWarningsSeen, removeRejected } from '../lib/offlineSales.js';
import { printReceipt, buildSaleReceiptData } from '../lib/receipt.js';

// ---------------------------------------------------------------------
// (2026-12-15) Tepadagi belgi: "🔴 Internet yo'q · 3 ta chek kutyapti".
// Bosilsa — saqlangan cheklar ro'yxati. Hammasi joyida bo'lsa ko'rinmaydi.
// ---------------------------------------------------------------------

const REFRESH_MS = 10 * 60 * 1000;

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}
function when(iso) {
  return new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// Kassa uchun nusxalar (api.js o'zi qurilmaga saqlab qo'yadi).
function refreshCopies() {
  if (!isOnline()) return;
  api.listProducts().catch(() => {});
  api.listCustomers().catch(() => {});
  api.listLocations().catch(() => {});
}

export function useOfflineQueue() {
  const read = () => ({ queue: listQueue(), done: listDone(), warn: unseenWarnings() });
  const [s, setS] = useState(read);
  useEffect(() => {
    const on = () => setS(read());
    window.addEventListener('posway:offline-changed', on);
    return () => window.removeEventListener('posway:offline-changed', on);
  }, []);
  return s;
}

export default function OfflineBar() {
  const online = useOnline();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { queue, done, warn } = useOfflineQueue();
  const [open, setOpen] = useState(false);
  // (2026-12-20) Kassa sahifasidagi joy (Pos.jsx: #pos-net-slot) — katta ekranda belgi shu yerga.
  const [slot, setSlot] = useState(null);
  useEffect(() => {
    const find = () => {
      const el = document.getElementById('pos-net-slot');
      setSlot(el && window.matchMedia('(min-width: 769px)').matches ? el : null);
    };
    find();
    window.addEventListener('posway-netslot', find);
    window.addEventListener('resize', find);
    return () => { window.removeEventListener('posway-netslot', find); window.removeEventListener('resize', find); };
  }, []);
  const [busy, setBusy] = useState(false);
  const [sentMsg, setSentMsg] = useState('');

  useEffect(() => {
    startOfflineSync();
    refreshCopies();
    const t = setInterval(() => { if (!document.hidden) refreshCopies(); }, REFRESH_MS);
    const offNet = onNetChange((v) => { if (v) refreshCopies(); });
    let msgTimer = null;
    const onSynced = () => {
      refreshCopies();
      window.dispatchEvent(new Event('posway:sales-changed'));
      setSentMsg('✅ Internetsiz cheklar yuborildi');
      clearTimeout(msgTimer);
      msgTimer = setTimeout(() => setSentMsg(''), 6000);
    };
    window.addEventListener('posway:offline-synced', onSynced);
    return () => {
      clearInterval(t);
      clearTimeout(msgTimer);
      offNet();
      window.removeEventListener('posway:offline-synced', onSynced);
    };
  }, []);

  const rejected = queue.filter((e) => e.status === 'rejected').length;
  let text = '';
  let tone = 'red';
  if (!online) text = `🔴 Internet yo'q${queue.length ? ` · ${queue.length} ta chek kutyapti` : ''}`;
  else if (rejected) text = `⚠️ ${rejected} ta chek yozilmadi — ko'ring`;
  else if (queue.length) { text = `⏳ ${queue.length} ta chek yuborilmoqda`; tone = 'blue'; }
  else if (warn.length) { text = `⚠️ ${warn.length} ta chekda qoldiqni tekshiring`; tone = 'orange'; }
  else if (sentMsg) { text = sentMsg; tone = 'green'; }

  function close() {
    setOpen(false);
    if (warn.length) markWarningsSeen();
  }
  async function sendNow() {
    setBusy(true);
    await syncQueue({ force: true }).catch(() => {});
    setBusy(false);
  }
  function reprint(e) {
    const r = e.receipt;
    printReceipt(buildSaleReceiptData(r.sale, r.items, { customerName: r.customerName, sellerName: r.sellerName }));
  }
  function drop(e) {
    if (window.confirm(`${e.ref} (${money(e.receipt.sale.total_amount)}) ro'yxatdan o'chirilsinmi?\n\nBu sotuv Posway'ga YOZILMAYDI. Avval uni Sotuvda qo'lda qayta yozganingizga ishonch hosil qiling.`)) removeRejected(e.uid);
  }

  const pill = text ? <button type="button" className={`offline-pill is-${tone}${slot ? ' in-slot' : ''}`} onClick={() => setOpen(true)}>{text}</button> : null;
  return (
    <>
      {/* (2026-12-20) Kassada belgi shop nomi ustiga emas, sarlavha yonidagi bo'sh joyga chiqadi. */}
      {slot ? createPortal(pill, slot) : pill}
      {open && (
        <div className="modal-overlay" style={{ zIndex: 210 }} onClick={close}>
          <div className="modal" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>{online ? '🟢 Internet bor' : "🔴 Internet yo'q"}</h3>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>
              {online
                ? 'Internetsiz qilingan cheklar shu yerda ko\'rinadi.'
                : "Sotuvni davom ettiring: naqd, karta, aralash va nasiya ishlaydi. Cheklar shu qurilmada saqlanadi va internet kelganda o'zi yuboriladi. Kirim, qaytarish, qarz to'lovi va dastavka — internet kelgach."}
            </div>
            {queue.length > 0 && (
              <>
                <h4 style={{ margin: '8px 0' }}>⏳ Hali yuborilmagan ({queue.length})</h4>
                {queue.map((e) => (
                  <div key={e.uid} className="offline-row">
                    <div>
                      <b>{e.ref}</b> · {when(e.at)}{e.receipt.customerName ? ` · ${e.receipt.customerName}` : ''}
                      <div style={{ fontSize: 14, color: 'var(--text-dim)' }}>{e.receipt.items.map((i) => `${i.product_name} × ${i.quantity}`).join(', ')}</div>
                      {e.error && <div style={{ color: 'var(--red)', fontWeight: 700 }}>⚠️ {e.error}</div>}
                    </div>
                    <div className="offline-row-right">
                      <b>{money(e.receipt.sale.total_amount)}</b>
                      <button type="button" className="btn secondary" onClick={() => reprint(e)}>🖨️ Chek</button>
                      {e.status === 'rejected' && user?.role === 'admin' && <button type="button" className="btn danger" onClick={() => drop(e)}>O'chirish</button>}
                    </div>
                  </div>
                ))}
                <button type="button" className="btn" style={{ width: '100%', marginTop: 10, minHeight: 52 }} disabled={busy || !online} onClick={sendNow}>
                  {busy ? '⏳ Yuborilmoqda...' : online ? '📤 Hozir yuborish' : 'Internet kelganda o\'zi yuboriladi'}
                </button>
              </>
            )}
            {done.length > 0 && (
              <>
                <h4 style={{ margin: '16px 0 8px' }}>✅ Yuborilganlar</h4>
                {done.slice(0, 20).map((d) => (
                  <div key={d.uid} className="offline-row">
                    <div>
                      <b>{d.ref} → Chek #{d.id}</b> · {when(d.at)}
                      {(d.warnings || []).map((w, i) => <div key={i} style={{ color: 'var(--red)', fontWeight: 700 }}>⚠️ {w}</div>)}
                      {d.warnings?.length > 0 && (
                        <div style={{ fontSize: 14, color: 'var(--text-dim)' }}>Qoldiq minusda bo'lsa: mahsulot omborda bo'lsa — Ko'chirish, kirimi yozilmagan bo'lsa — Mahsulot kirim qiling.</div>
                      )}
                    </div>
                    <div className="offline-row-right">
                      <b>{money(d.total)}</b>
                      <button type="button" className="btn secondary" onClick={() => { close(); navigate(`/hisobotlar?chek=${d.id}`); }}>Ko'rish</button>
                    </div>
                  </div>
                ))}
              </>
            )}
            <button type="button" className="btn secondary" style={{ width: '100%', marginTop: 14 }} onClick={close}>Yopish</button>
          </div>
        </div>
      )}
    </>
  );
}
