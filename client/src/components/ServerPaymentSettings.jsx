import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { localDay, niceDay } from './PeriodPicker.jsx';
import { CHANGED } from './ServerPaymentAlert.jsx';

// (2026-12-16) Sozlamalar → 🌐 Server to'lovi. Hisobi: server/lib/serverPayment.js

const amountText = (x) => (x.currency === '$' ? `$${x.amount}` : `${Number(x.amount).toLocaleString('uz-UZ')} so'm`);

// Render oyning 1-sanasida yechadi — yangi sozlashda shu taklif qilinadi.
function nextFirst() {
  const n = new Date();
  return localDay(new Date(n.getFullYear(), n.getMonth() + 1, 1));
}
function toForm(s) {
  if (!s) return { period: 'oylik', amount: '7', currency: '$', next_date: nextFirst(), exp: '' };
  return { period: s.period, amount: String(s.amount), currency: s.currency, next_date: s.next_date, exp: s.card_exp ? `${s.card_exp.slice(5)}/${s.card_exp.slice(2, 4)}` : '' };
}

function Steps({ list, url }) {
  return (
    <ol className="steps">
      {list.map((x) => (
        <li key={x}>{x.includes(url)
          ? <>{x.split(url)[0]}<a href={url} target="_blank" rel="noreferrer">{url.replace('https://', '')}</a>{x.split(url)[1]}</>
          : x}</li>
      ))}
    </ol>
  );
}

export default function ServerPaymentSettings() {
  const [st, setSt] = useState(null);
  const [form, setForm] = useState(null); // null — tahrirlanmayapti
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  function show(r) {
    setSt(r);
    if (!r.settings) setForm((f) => f || toForm(null));
  }
  useEffect(() => { api.serverPayment().then(show).catch((e) => setMsg(`❌ ${e.message}`)); }, []);

  async function run(fn, ok) {
    setBusy(true);
    setMsg('');
    try {
      const r = await fn();
      show(r);
      setMsg(ok(r));
      window.dispatchEvent(new Event(CHANGED));
      setBusy(false);
      return true;
    } catch (e) {
      setMsg(`❌ ${e.message}`);
      setBusy(false);
      return false;
    }
  }

  async function save(e) {
    e.preventDefault();
    const m = /^(\d{1,2})\s*[/.-]?\s*(?:20)?(\d{2})$/.exec(form.exp.trim());
    if (form.exp.trim() && !m) { setMsg('❌ Karta muddatini oy/yil qilib yozing, masalan 03/27'); return; }
    const card_exp = m ? `20${m[2]}-${m[1].padStart(2, '0')}` : '';
    if (await run(() => api.saveServerPayment({ ...form, card_exp }), () => '✅ Saqlandi')) setForm(null);
  }

  if (!st) return <div className="card">{msg || 'Yuklanmoqda...'}</div>;
  const { settings: s, pay, card } = st;
  const tone = !s ? '' : pay.left < 0 ? 'is-red' : pay.due ? 'is-orange' : 'is-green';

  return (
    <div style={{ maxWidth: 820 }}>
      {msg && <div className="card" role="status" style={{ marginBottom: 12, fontWeight: 800, borderColor: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</div>}

      {s && !form && (
        <div className={`card srv ${tone}`}>
          <div className="srv-label">Keyingi to'lov</div>
          <div className="srv-main">{amountText(s)} — {niceDay(s.next_date)}</div>
          <div className="srv-sub">{pay.left > 0 ? `${pay.left} kun qoldi` : pay.left === 0 ? "Bugun to'lanadi" : `${-pay.left} kun o'tib ketdi`} · {s.period === 'yillik' ? 'har yili' : 'har oy'}</div>
          <div className={`srv-card${card?.due ? ' is-warn' : ''}`}>
            💳 {card ? card.expired ? `Karta muddati ${niceDay(card.end)} da tugagan — yangilang` : `Karta ${niceDay(card.end)} gacha ishlaydi (${card.left} kun)` : 'Karta muddati yozilmagan — eslatma kelmaydi'}
          </div>
          <div className="srv-act">
            <button type="button" className="btn" disabled={busy} onClick={() => run(() => api.serverPaid(s.next_date), (r) => `✅ To'landi. Keyingisi: ${niceDay(r.settings.next_date)}`)}>✅ To'ladim</button>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => { setMsg(''); setForm(toForm(s)); }}>✏️ O'zgartirish</button>
          </div>
        </div>
      )}

      {form && (
        <form className="card" onSubmit={save}>
          <div className="form-row">
            <label>Qancha vaqtda to'lanadi?</label>
            <div style={{ display: 'flex', gap: 8 }}>
              {[['oylik', 'Har oy'], ['yillik', 'Har yili']].map(([k, t]) => <button key={k} type="button" aria-pressed={form.period === k} className={`btn ${form.period === k ? '' : 'secondary'}`} style={{ flex: 1 }} onClick={() => setForm({ ...form, period: k })}>{t}</button>)}
            </div>
          </div>
          <div className="srv-grid">
            <div className="form-row">
              <label htmlFor="srv-amount">Summa</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input id="srv-amount" inputMode="decimal" style={{ flex: 1, minWidth: 0 }} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
                <select aria-label="Valyuta" style={{ width: 100 }} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}><option value="$">$</option><option value="so'm">so'm</option></select>
              </div>
            </div>
            <div className="form-row"><label htmlFor="srv-date">Keyingi to'lov sanasi</label><input id="srv-date" type="date" value={form.next_date} onChange={(e) => setForm({ ...form, next_date: e.target.value })} /></div>
            <div className="form-row"><label htmlFor="srv-exp">Karta muddati (oy/yil)</label><input id="srv-exp" inputMode="numeric" placeholder="03/27" maxLength={7} value={form.exp} onChange={(e) => setForm({ ...form, exp: e.target.value })} /></div>
          </div>
          <div className="srv-note">Kartaning raqamini yozmang — faqat muddati kerak.</div>
          <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
            {s && <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={busy} onClick={() => { setMsg(''); setForm(null); }}>Bekor qilish</button>}
            <button className="btn" style={{ flex: 1 }} disabled={busy}>{busy ? 'Saqlanmoqda...' : '💾 Saqlash'}</button>
          </div>
        </form>
      )}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Qanday to'lanadi</h3>
        <Steps list={st.steps} url={st.pay_url} />
        <h3>Karta almashsa</h3>
        <Steps list={st.card_steps} url={st.pay_url} />
        <div className="srv-note">Eslatma botga ham keladi: to'lovga 3 kun va 1 kun qolganda, o'sha kuni, keyin belgilanmaguncha har kuni. Karta muddatiga 2 oy qolganda boshlanib, har hafta.</div>
      </div>

      {st.history?.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>To'langanlar</h3>
          {st.history.map((h, i) => (
            <div key={h.paid_at} className="cash-row">
              <div className="cash-row-text"><b>{niceDay(h.for_date)} uchun</b><span>Belgilangan: {niceDay(localDay(h.paid_at))}{h.by ? ` · ${h.by}` : ''}</span></div>
              <b>{amountText(h)}</b>
              {i === 0 && <button type="button" className="btn secondary" disabled={busy} onClick={() => run(() => api.serverPaidUndo(), () => "✅ Bekor qilindi, to'lov yana kutilmoqda")}>Xato bosdim</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
