import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

// ---------------------------------------------------------------------
// (2026-12-21) MIJOZGA BOT ORQALI XABAR.
//  - «📋 Qarz eslatmasi» — tayyor matn (qarz summasi va o'tgan muddat bilan),
//    yuborishdan oldin o'zgartirish mumkin;
//  - o'z matningiz;
//  - rasm yoki video (telefondan/kompyuterdan tanlanadi).
// Faqat botga ulangan mijozga boradi.
// ---------------------------------------------------------------------

const MAX_MB = 14; // Posway serveri qabul qiladigan chegara (base64 bilan ~20 MB)

export default function BotMessageModal({ customer, onClose }) {
  const [info, setInfo] = useState(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState(null); // { data_url, file_name, kind, size }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    api.customerBotTemplate(customer.id).then((d) => {
      setInfo(d);
      if (d.overdue > 0) setText(d.text);
    }).catch((e) => setErr(e.message || 'Xatolik'));
  }, [customer.id]);

  function pickFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const kind = f.type.startsWith('video/') ? 'video' : f.type.startsWith('image/') ? 'photo' : null;
    if (!kind) { setErr('Faqat rasm yoki video tanlang'); return; }
    if (f.size > MAX_MB * 1024 * 1024) { setErr(`Fayl juda katta (${(f.size / 1048576).toFixed(1)} MB). Ko'pi bilan ${MAX_MB} MB.`); return; }
    const r = new FileReader();
    r.onload = () => { setFile({ data_url: r.result, file_name: f.name, kind, size: f.size }); setErr(''); };
    r.onerror = () => setErr("Faylni o'qib bo'lmadi");
    r.readAsDataURL(f);
  }

  async function send() {
    if (!text.trim() && !file) { setErr('Matn yozing yoki rasm/video tanlang'); return; }
    setBusy(true);
    setErr('');
    try {
      await api.sendCustomerBotMessage(customer.id, { text: text.trim(), media: file ? { data_url: file.data_url, file_name: file.file_name } : null });
      setDone(true);
    } catch (e) {
      setErr(e.message || 'Xabar yuborilmadi');
    } finally {
      setBusy(false);
    }
  }

  const money = (n) => Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";

  return (
    <div className="modal-overlay" onClick={() => !busy && onClose()}>
      <div className="modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>✉️ Botga xabar — {customer.full_name}</h3>
        {done ? (
          <>
            <div className="card" style={{ borderColor: 'var(--green)', fontWeight: 800, fontSize: 18 }}>✅ Xabar yuborildi.</div>
            <div className="modal-actions"><button type="button" className="btn" onClick={onClose}>Yopish</button></div>
          </>
        ) : (
          <>
            {info && !info.linked && <div className="kimp-err">📵 {info.blocked ? "Mijoz botni o'chirgan" : 'Mijoz botga ulanmagan'} — xabar bormaydi.</div>}
            {info && info.total > 0 && (
              <div style={{ marginBottom: 8, fontWeight: 700 }}>
                Qarzi: <b>{money(info.total)}</b>{info.overdue > 0 ? <span style={{ color: 'var(--red)' }}> · muddati o'tgani: {money(info.overdue)}</span> : null}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <button type="button" className="btn secondary" disabled={!info} onClick={() => setText(info.text)}>📋 Qarz eslatmasi (tayyor matn)</button>
              <button type="button" className="btn secondary" onClick={() => setText('')}>🗑 Matnni tozalash</button>
            </div>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} placeholder="Xabar matni..." style={{ width: '100%', boxSizing: 'border-box', fontSize: 16 }} />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '8px 0' }}>
              <button type="button" className="btn secondary" onClick={() => fileRef.current?.click()}>📎 Rasm yoki video</button>
              {file && (
                <span style={{ fontWeight: 700 }}>
                  {file.kind === 'video' ? '🎬' : '🖼'} {file.file_name} ({(file.size / 1048576).toFixed(1)} MB)
                  <button type="button" className="btn secondary" style={{ marginLeft: 6, padding: '2px 8px' }} onClick={() => setFile(null)}>✕</button>
                </span>
              )}
              <input ref={fileRef} type="file" accept="image/*,video/*" style={{ display: 'none' }} onChange={pickFile} />
            </div>
            {file && file.kind === 'photo' && <img src={file.data_url} alt="" style={{ maxWidth: '100%', maxHeight: 220, borderRadius: 10, display: 'block', marginBottom: 8 }} />}
            {err && <div className="kimp-err">⚠️ {err}</div>}
            <div className="modal-actions" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn secondary" disabled={busy} onClick={onClose}>Bekor qilish</button>
              <button type="button" className="btn" disabled={busy || (info && !info.linked)} onClick={send}>{busy ? '⏳ Yuborilmoqda...' : '📤 Yuborish'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
