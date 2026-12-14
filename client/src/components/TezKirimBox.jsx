import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';

// ---------------------------------------------------------------------
// (2026-12-14) ⚡ TEZ KIRIM — gapirib yoki yozib.
// AI matnni ajratadi, onItems(items, payment) bilan forma qatorlari
// to'ldiriladi; saqlashdan oldin hammasi ko'z oldida turadi.
// ---------------------------------------------------------------------

const SpeechRec = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

export default function TezKirimBox({ supplierName = '', example, onItems, paymentHint = true }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [micOn, setMicOn] = useState(false);
  const recRef = useRef(null);

  function stopMic() {
    try { recRef.current?.stop(); } catch { /* */ }
    recRef.current = null;
    setMicOn(false);
  }
  useEffect(() => () => stopMic(), []);

  function toggleMic() {
    if (micOn) { stopMic(); return; }
    if (!SpeechRec) return;
    const rec = new SpeechRec();
    rec.lang = 'uz-UZ';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e) => {
      let add = '';
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) add += e.results[i][0].transcript;
      if (add.trim()) setText((t) => (t ? `${t.trim()} ${add.trim()}` : add.trim()));
    };
    rec.onerror = (e) => {
      setMsg({ ok: false, text: e.error === 'not-allowed' ? "Mikrofonga ruxsat berilmadi — brauzer sozlamasida ruxsat bering yoki klaviaturadagi 🎤 bilan gapiring." : "Ovozni tanib bo'lmadi — klaviaturadagi 🎤 bilan gapiring yoki yozing." });
      stopMic();
    };
    rec.onend = () => { recRef.current = null; setMicOn(false); };
    try {
      rec.start();
      recRef.current = rec;
      setMicOn(true);
      setMsg(null);
    } catch {
      setMicOn(false);
    }
  }

  async function run() {
    stopMic();
    const t = text.trim();
    if (t.length < 5) { setMsg({ ok: false, text: 'Avval kirimni gapiring yoki yozing.' }); return; }
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.parseKirimText(t, supplierName);
      const items = r.items || [];
      if (items.length === 0) { setMsg({ ok: false, text: 'AI matndan mahsulot topa olmadi — aniqroq ayting.' }); return; }
      onItems(items, r.payment || null);
      const unclear = items.filter((it) => it.status === 'aniqlash').length;
      setMsg({
        ok: true,
        text: `✅ ${items.length} ta mahsulot formaga qo'shildi${paymentHint && !r.payment?.mode ? " — to'lov turini pastda tanlang" : ''}. Tekshirib «Saqlash» ni bosing.${unclear ? ` ${unclear} tasida o'xshash mahsulot bor — sariq yozuvga qarang.` : ''}`,
        problems: r.problems || [],
      });
      setText('');
    } catch (e) {
      setMsg({ ok: false, text: e.message || 'AI xatosi' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card tez-kirim" style={{ background: '#eff6ff', padding: 12, marginBottom: 14, border: '2px solid #bfdbfe' }}>
      <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 6 }}>⚡ Tez kirim — gapiring yoki yozing</div>
      <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 8 }}>
        Masalan: <i>«{example || "10 ta damas chexol qora 6 talik, tan narxi 100 ming, sotilishi 150 ming, kafolat 1 kun, do'konda bor edi. Keyingisi… To'lov nasiya"}»</i>.
        Telefonda klaviaturadagi 🎤 bilan gapirsangiz ham bo'ladi. AI pastdagi qatorlarni to'ldiradi — tekshirib <b>Saqlash</b> ni bosasiz.
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Kirimni shu yerga gapiring yoki yozing..." disabled={busy} />
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        {SpeechRec && (
          <button type="button" className={`btn secondary ${micOn ? 'mic-on' : ''}`} onClick={toggleMic} disabled={busy} style={{ fontSize: 16 }}>
            {micOn ? "⏹ To'xtatish" : '🎤 Gapirish'}
          </button>
        )}
        <button type="button" className="btn" onClick={run} disabled={busy || !text.trim()} style={{ fontSize: 16, flex: '1 1 200px' }}>
          {busy ? '⏳ AI ajratmoqda...' : '⚡ Formaga joylash'}
        </button>
      </div>
      {micOn && <div style={{ marginTop: 6, fontWeight: 700, color: '#dc2626' }}>🔴 Eshityapman — gapiring, tugatgach «To'xtatish».</div>}
      {msg && (
        <div style={{ marginTop: 8, fontWeight: 700, color: msg.ok ? 'var(--green, #16a34a)' : 'var(--red)' }}>
          {msg.text}
          {msg.problems && msg.problems.length > 0 && (
            <ul style={{ margin: '6px 0 0', paddingLeft: 20, color: '#92400e' }}>
              {msg.problems.map((x, i) => <li key={i}>{x}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// AI: «o'xshash mahsulot bor — qaysi biri?» (yangi mahsulot qatorida).
export function AiCandidatesHint({ line, onPatch }) {
  if (!line.isNew || !line.ai_candidates || line.ai_candidates.length === 0) return null;
  return (
    <div className="ai-hint">
      🤖 {line.ai_note || "Posway'da o'xshash mahsulot bor"} — bosib tanlang:
      <div>
        {line.ai_candidates.map((c) => (
          <button key={c.id} type="button" className="btn secondary" onClick={() => onPatch({ isNew: false, product_id: String(c.id), ai_candidates: [], ai_note: '', ai_sale_price: line.new_product_sale_price || '' })}>
            {c.name}{c.brand ? ` (${c.brand})` : ''}
          </button>
        ))}
        <button type="button" className="btn" onClick={() => onPatch({ ai_candidates: [], ai_note: '' })}>🆕 Yo'q, yangi mahsulot</button>
      </div>
    </div>
  );
}

// Mavjud mahsulot: aytilgan yangi sotish narxi.
export function AiSalePriceRow({ line, onPatch, note }) {
  if (line.isNew || !line.product_id || line.ai_sale_price === undefined || line.ai_sale_price === '') return null;
  return (
    <div className="form-row" style={{ marginTop: 8 }}>
      <label>🏷 Yangi sotish narxi (aytilgan){note ? ` — ${note}` : ''}</label>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <MoneyInput value={line.ai_sale_price} onFocus={(e) => e.target.select()} onChange={(v) => onPatch({ ai_sale_price: v })} />
        <button type="button" className="btn secondary" onClick={() => onPatch({ ai_sale_price: '' })} title="Eski sotish narxi qolsin">✕ Eskisi qolsin</button>
      </div>
    </div>
  );
}
