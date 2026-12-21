import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import MoneyInput from './MoneyInput.jsx';
import { markupPrice, setMarkupCache, LOW_DEFAULT } from '../lib/markup.js';
import { setGuard, clearGuard } from '../lib/unsavedGuard.js';

// (2026-12-15) 💰 FOYDA FOIZI (Sozlamalar, faqat do'kon egasi).
const uid = () => Math.random().toString(36).slice(2);
const START_ROWS = [[0, 10000], [10000, 30000], [30000, '']];
const ROUNDS = [[0, 'Yaxlitlanmasin'], [100, '100'], [500, '500'], [1000, '1 000'], [5000, '5 000']];
const money = (n) => `${Math.round(Number(n) || 0).toLocaleString('uz-UZ')} so'm`;
const pct = (v) => Number(String(v).replace(',', '.'));
const rowsOut = (rows) => rows.map((r) => ({ from: Number(r.from) || 0, to: r.to === '' ? null : Number(r.to), percent: r.percent === '' ? null : pct(r.percent) }));
const rowsIn = (rows) => rows.map((r) => ({ id: uid(), from: String(r.from), to: r.to === null ? '' : String(r.to), percent: String(r.percent ?? '') }));
const payload = (f) => ({
  mode: f.mode,
  round: f.round,
  low: { on: f.low.on, rows: rowsOut(f.low.rows.filter((r) => f.low.on || String(r.percent) !== '')) },
  rows: rowsOut(f.rows.filter((r) => f.mode === 'table' || String(r.percent) !== '')),
});
export default function MarkupSettings() {
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState('');
  const snap = useRef('');
  const put = (cfg) => {
    const rows = cfg.rows.length ? cfg.rows : START_ROWS.map(([from, to]) => ({ from, to, percent: '' }));
    const next = { mode: cfg.mode, round: cfg.round, rows: rowsIn(rows), low: { on: cfg.low.on, rows: rowsIn(cfg.low.rows.length ? cfg.low.rows : LOW_DEFAULT.rows) } };
    snap.current = JSON.stringify(payload(next));
    setF(next);
  };
  useEffect(() => { api.getMarkup().then(put).catch((e) => setMsg('❌ ' + e.message)); }, []);

  async function save() {
    setSaving(true);
    setMsg('');
    let ok = false;
    try {
      const saved = await api.saveMarkup(payload(f));
      setMarkupCache(saved);
      put(saved);
      setMsg('✅ Saqlandi');
      ok = true;
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
    setSaving(false);
    return ok;
  }
  const ref = useRef({});
  ref.current = { f, save };
  useEffect(() => {
    const g = { isDirty: () => !!ref.current.f && JSON.stringify(payload(ref.current.f)) !== snap.current, save: () => ref.current.save() };
    setGuard(g);
    return () => clearGuard(g);
  }, []);

  if (!f) return <div className="card">{msg || 'Yuklanmoqda...'}</div>;
  const row = (id, p) => setF({ ...f, rows: f.rows.map((r) => (r.id === id ? { ...r, ...p } : r)) });
  const cfg = { ...payload(f), rows: payload(f).rows.filter((r) => r.percent !== null && Number.isFinite(r.percent)) };
  const tested = markupPrice(cfg, test);
  const setLow = (p) => setF({ ...f, low: { ...f.low, ...p } });
  const lowRow = (id, p) => setLow({ rows: f.low.rows.map((r) => (r.id === id ? { ...r, ...p } : r)) });

  return (
    <div style={{ maxWidth: 860 }}>
      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>Sotish narxi qanday qo'yiladi?</h3>
        {[['manual', "✋ O'zim belgilayman", "Har mahsulotning sotish narxini o'zingiz yozasiz"],
          ['table', "📊 Jadval bo'yicha", "Tan narxni yozasiz — Posway foizni qo'shib, sotish narxini o'zi qo'yadi. Xohlasangiz o'zgartirasiz"]].map(([k, t, h]) => (
          <label key={k} className="clean-choice" style={f.mode === k ? { borderColor: 'var(--accent)', background: '#e0ecff' } : undefined}>
            <input type="radio" name="markup-mode" checked={f.mode === k} onChange={() => setF({ ...f, mode: k })} />
            <span><b>{t}</b><br />{h}</span>
          </label>
        ))}
      </div>

      {f.mode === 'table' && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h3 style={{ marginTop: 0 }}>Foiz jadvali</h3>
          <div className="markup-grid markup-grid--head"><span>Tan narx: dan</span><span>gacha</span><span>Foyda, %</span><span /></div>
          {f.rows.map((r) => {
            const from = Number(r.from) || 0;
            const ex = from > 0 ? from : Math.round((Number(r.to) || 2000) / 2);
            const p = markupPrice({ ...cfg, rows: [{ from: 0, to: null, percent: pct(r.percent) || 0 }] }, ex);
            return (
              <div key={r.id} className="markup-row">
                <div className="markup-grid">
                  <MoneyInput value={r.from} aria-label="dan" onFocus={(e) => e.target.select()} onChange={(v) => row(r.id, { from: v })} />
                  <MoneyInput value={r.to} aria-label="gacha" placeholder="cheksiz" onFocus={(e) => e.target.select()} onChange={(v) => row(r.id, { to: v })} />
                  <input type="text" inputMode="decimal" aria-label="foiz" placeholder="%" value={r.percent} onFocus={(e) => e.target.select()} onChange={(e) => row(r.id, { percent: e.target.value.replace(/[^0-9.,]/g, '').slice(0, 6) })} />
                  <button type="button" className="btn secondary" title="Qatorni o'chirish" disabled={f.rows.length <= 1} onClick={() => setF({ ...f, rows: f.rows.filter((x) => x.id !== r.id) })}>✕</button>
                </div>
                {r.percent !== '' && p && <div className="markup-example">Masalan: {money(ex)} → <b>{money(p.price)}</b></div>}
              </div>
            );
          })}
          <button type="button" className="btn secondary" style={{ marginTop: 6 }} onClick={() => setF({ ...f, rows: [...f.rows, { id: uid(), from: f.rows[f.rows.length - 1].to || '', to: '', percent: '' }] })}>+ Yana qator</button>

          <div className="form-row" style={{ marginTop: 18 }}>
            <label>Narx nechaga yaxlitlansin (doim yuqoriga)</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {ROUNDS.map(([v, t]) => <button key={v} type="button" className={`btn ${f.round === v ? '' : 'secondary'}`} onClick={() => setF({ ...f, round: v })}>{t}</button>)}
            </div>
          </div>
          <div className="form-row">
            <label>Sinab ko'ring: tan narx yozing</label>
            <MoneyInput value={test} placeholder="masalan: 20 000" onFocus={(e) => e.target.select()} onChange={setTest} />
            {Number(test) > 0 && <div className="markup-example">{tested ? <>Sotish narxi: <b>{money(tested.price)}</b> (+{tested.percent}%)</> : "Jadvalda bu narx uchun foiz yo'q — kirimda o'zingiz yozasiz"}</div>}
          </div>
        </div>
      )}

      {/* (2026-12-21) Kassadagi «narx past» ogohlantirishi — eng kam foyda. */}
      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>⚠️ «Narx past» ogohlantirishi</h3>
        <label className="clean-choice" style={f.low.on ? { borderColor: 'var(--accent)', background: '#e0ecff' } : undefined}>
          <input type="checkbox" checked={f.low.on} onChange={(e) => setLow({ on: e.target.checked })} />
          <span><b>Kassada ogohlantirsin</b><br />Foyda shu foizdan kam qolsa, savatda «narx past» chiqadi. Chegirma ham hisobga olinadi. Sotish to'xtamaydi</span>
        </label>
        {f.low.on && (
          <>
            <div className="markup-grid markup-grid--head" style={{ marginTop: 12 }}><span>Tan narx: dan</span><span>gacha</span><span>Eng kam foyda, %</span><span /></div>
            {f.low.rows.map((r) => {
              const from = Number(r.from) || 0;
              const ex = from > 0 ? from : Math.round((Number(r.to) || 20000) / 2);
              const p = pct(r.percent);
              return (
                <div key={r.id} className="markup-row">
                  <div className="markup-grid">
                    <MoneyInput value={r.from} aria-label="dan" onFocus={(e) => e.target.select()} onChange={(v) => lowRow(r.id, { from: v })} />
                    <MoneyInput value={r.to} aria-label="gacha" placeholder="cheksiz" onFocus={(e) => e.target.select()} onChange={(v) => lowRow(r.id, { to: v })} />
                    <input type="text" inputMode="decimal" aria-label="eng kam foyda foizi" placeholder="%" value={r.percent} onFocus={(e) => e.target.select()} onChange={(e) => lowRow(r.id, { percent: e.target.value.replace(/[^0-9.,]/g, '').slice(0, 6) })} />
                    <button type="button" className="btn secondary" title="Qatorni o'chirish" disabled={f.low.rows.length <= 1} onClick={() => setLow({ rows: f.low.rows.filter((x) => x.id !== r.id) })}>✕</button>
                  </div>
                  {r.percent !== '' && Number.isFinite(p) && <div className="markup-example">Masalan: tan narxi {money(ex)} bo'lsa, <b>{money(ex * (1 + p / 100))}</b> dan arzonga sotilganda ogohlantiradi</div>}
                </div>
              );
            })}
            <button type="button" className="btn secondary" style={{ marginTop: 6 }} onClick={() => setLow({ rows: [...f.low.rows, { id: uid(), from: f.low.rows[f.low.rows.length - 1].to || '', to: '', percent: '' }] })}>+ Yana qator</button>
          </>
        )}
      </div>

      {msg && <div style={{ margin: '0 0 12px', fontSize: 17, fontWeight: 800, color: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</div>}
      <button type="button" className="btn" style={{ minHeight: 54, minWidth: 220 }} disabled={saving} onClick={save}>{saving ? 'Saqlanmoqda...' : '💾 Saqlash'}</button>
      <div style={{ fontSize: 15, color: 'var(--text-dim)', marginTop: 10 }}>Sotish narxi jadvali: eski mahsulotlarning narxi o'z-o'zidan o'zgarmaydi — faqat yangi kirimda.</div>
    </div>
  );
}
