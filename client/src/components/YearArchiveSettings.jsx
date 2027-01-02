import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { archiveOpen, setArchiveOpen } from '../lib/archiveMode.js';
import { listQueue } from '../lib/offlineSales.js';
import { som } from '../lib/som.js';
import { when } from './WorkStartSettings.jsx';

// (2027-01-02) 📚 YILLIK HISOBOT VA ARXIV (server/lib/yearArchive.js).
// Yopilgan eski yozuvlar arxivga o'tadi: qarz, pul, mahsulot joyida, hech narsa o'chmaydi.
const day = (iso) => when(iso).slice(0, 10);
const mb = (b) => (b / 1048576).toLocaleString('ru-RU', { maximumFractionDigits: b < 10485760 ? 1 : 0 });

export default function YearArchiveSettings() {
  const [data, setData] = useState(null);
  const [ask, setAsk] = useState(null); // 'make' | arxiv
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const waiting = listQueue().length;
  const load = () => api.yearArchive().then(setData).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  async function pdf(year) {
    setBusy(`pdf${year}`);
    setErr('');
    try { await api.yearReport(year); } catch (e) { setErr(e.message); }
    setBusy('');
  }
  async function submit(e) {
    e.preventDefault();
    setBusy('save');
    setErr('');
    try {
      if (ask === 'make') {
        const r = await api.yearArchiveMake(password);
        setMsg(`✅ ${r.archive.year} yil arxivga o'tdi: ${som(r.archive.sales)} ta chek.${data.bot ? " Yillik hisobot va to'liq nusxa botingizga boradi." : ''}`);
      } else {
        await api.yearArchiveUndo(ask.key, password);
        setMsg(`✅ ${ask.year} yil yozuvlari joyiga qaytdi`);
      }
      setAsk(null);
      await load();
    } catch (e2) { setErr(e2.message); }
    setPassword('');
    setBusy('');
  }

  if (!data) return <div className="card" style={{ maxWidth: 820 }}>{err ? `❌ ${err}` : 'Yuklanmoqda...'}</div>;
  const r = data.ready;
  const error = err && !ask && <div role="alert" style={{ color: 'var(--red)', fontWeight: 700, margin: '12px 0' }}>❌ {err}</div>;
  return (
    <>
      <div className="card" style={{ maxWidth: 820, marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>Yillik hisobot</h3>
        <p style={{ fontSize: 17, marginTop: 0 }}>Savdo, foyda, xarajat, oylar, mahsulotlar va qarzdorlar bitta PDF'da.</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {data.years.map((y) => <button key={y} type="button" className="btn secondary" style={{ minHeight: 52, fontSize: 18 }} disabled={!!busy} onClick={() => pdf(y)}>{busy === `pdf${y}` ? '⏳ Tayyorlanmoqda...' : `📄 ${y} yil`}</button>)}
        </div>
      </div>

      <div className="card" style={{ maxWidth: 820, marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>{`${r.year} yilni arxivga o'tkazish`}</h3>
        {msg && <div role="status" style={{ color: 'var(--green)', fontWeight: 700, marginBottom: 12, fontSize: 17 }}>{msg}</div>}
        {error}
        {r.rows === 0 ? <p style={{ fontSize: 17, margin: 0 }}>{`Arxivga o'tadigan eski yozuv yo'q. Keyingisi ${r.year + 2}-yil boshida.`}</p> : (
          <>
            <div className="ps-row"><span>Arxivga o'tadi<small>{day(r.first)} dan {day(new Date(Date.parse(r.cutoff) - 1).toISOString())} gacha</small></span><b>{som(r.sales)} ta chek</b></div>
            <div className="ps-row"><span>To'lanmagan, joyida qoladi</span><b>{som(r.open)} ta chek</b></div>
            <div className="ps-row"><span>Posway yengillashadi</span><b>{mb(r.bytes)} → {mb(r.bytes - r.moved)} MB</b></div>
            <div className="clean-box is-keep" style={{ marginTop: 14 }}><b>✅ Joyida qoladi:</b> mahsulot, pul, mijozlar qarzi, ta'minotchilar tarixi va qarzi.</div>
            <div className="clean-box ws-zero"><b>📚 Arxivga o'tadi:</b> to'langan cheklar, xarajatlar va sotuv tarixi. O'chmaydi: istagan payt ko'riladi, eski chekni qaytarsa ham bo'ladi.</div>
            {r.days < 60 && <div className="clean-box is-del"><b>⚠️ Shoshilmang:</b> {`${r.year} yil tugaganiga ${r.days} kun bo'ldi. Mart oyida qilgan ma'qul: shungacha o'tgan yil kirimlarida xato chiqsa, tuzatish oson.`}</div>}
            {waiting > 0 && <div style={{ color: 'var(--red)', fontWeight: 700, margin: '12px 0' }}>⚠️ Shu qurilmada {waiting} ta internetsiz chek hali yuborilmagan. Avval ular yuborilsin.</div>}
            <button type="button" className="btn" style={{ width: '100%', minHeight: 56, fontSize: 18, marginTop: 8 }} disabled={!!busy || waiting > 0} onClick={() => { setErr(''); setMsg(''); setAsk('make'); }}>{`📚 ${r.year} yilni arxivga o'tkazish`}</button>
          </>
        )}
      </div>

      {data.list.length > 0 && (
        <div className="card" style={{ maxWidth: 820, marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>Arxivlar</h3>
          {data.list.map((a, i) => (
            <div key={a.key} className="ps-row" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <span><b>{a.year} yil</b><small>{som(a.sales - a.back)} ta chek, {when(a.at)}</small></span>
              {i === 0 && <button type="button" className="btn secondary" disabled={!!busy} onClick={() => { setErr(''); setMsg(''); setAsk(a); }}>↩️ Joyiga qaytarish</button>}
            </div>
          ))}
          <button type="button" className="btn secondary" style={{ width: '100%', minHeight: 52, fontSize: 17, marginTop: 12 }} onClick={() => setArchiveOpen(!archiveOpen(), archiveOpen() ? undefined : '/hisobotlar')}>{archiveOpen() ? 'Arxivni yopish' : '👁 Arxivni ochib ko\'rish'}</button>
          <p style={{ fontSize: 15, color: 'var(--text-dim)', margin: '8px 0 0' }}>Hisobotlarda eski sana tanlansa, arxiv o'zi ochiladi. Eski chek raqami yoki shtrix-kodi bilan ham topiladi.</p>
        </div>
      )}

      {ask && (
        <div className="modal-overlay" style={{ zIndex: 210 }}>
          <form className="modal" style={{ maxWidth: 520 }} onSubmit={submit}>
            <h3 style={{ marginTop: 0 }}>{ask === 'make' ? `📚 ${r.year} yil arxivga o'tsinmi?` : `↩️ ${ask.year} yil joyiga qaytsinmi?`}</h3>
            <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 14 }}>
              {ask === 'make' ? "Avval to'liq nusxa olinadi. Keyin hamma hisob solishtiriladi: bir so'm farq chiqsa, hech narsa o'zgarmaydi." : "Arxivdagi hamma yozuv asosiy ro'yxatga qaytadi, xuddi arxiv qilinmagandek."}
            </div>
            <div className="form-row">
              <label htmlFor="ya-pass">Parolingiz</label>
              <input id="ya-pass" autoFocus type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            {err && <div role="alert" style={{ color: 'var(--red)', fontWeight: 700, marginBottom: 10 }}>❌ {err}</div>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={!!busy} onClick={() => { setAsk(null); setErr(''); setPassword(''); }}>Yo'q, qaytish</button>
              <button className="btn" style={{ flex: 1 }} disabled={!!busy || !password}>{busy ? '⏳ Bajarilmoqda...' : ask === 'make' ? "Ha, arxivga o'tkazish" : 'Ha, qaytarish'}</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
