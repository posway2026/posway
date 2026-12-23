import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { ListExportButtons } from '../lib/listExport.jsx';
import { useXlHead } from '../lib/xlHead.js';
import { som } from '../lib/som.js';

// ---------------------------------------------------------------------
// (2026-12-12) 💎 MIJOZLAR FOYDASI — faqat do'kon egasi, alohida PIN bilan.
//
// Har bir mijoz: necha chek, jami xarid, tannarx, foyda (va foiz) — butun
// davr yoki tanlangan yil. Mijoz bosilsa: yillar, oylar, kunlar va har bir
// chek mahsulotlari bilan (har biridan qancha foyda).
//
// PIN to'g'ri kiritilgach 30 daqiqa ochiq turadi; sahifadan chiqilsa yoki
// Posway yangilansa — qayta so'raladi (PIN faqat xotirada, saqlanmaydi).
// ---------------------------------------------------------------------

function money(n) {
  return `${Math.round(Number(n) || 0).toLocaleString('ru-RU').replace(/ /g, ' ')} so'm`;
}
function pct(n) {
  return `${(Math.round((Number(n) || 0) * 10) / 10).toLocaleString('ru-RU')}%`;
}
const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
function monthName(key) {
  const [y, m] = String(key).split('-');
  return `${MONTHS[Number(m) - 1] || m} ${y}`;
}
function dayName(key) {
  const [y, m, d] = String(key).split('-');
  return `${d}.${m}.${y}`;
}
function dateTime(iso) {
  return iso ? new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
}
function profitColor(v) {
  return Number(v) < 0 ? 'var(--red)' : 'var(--green)';
}

// PIN oynasi: birinchi marta — yangi PIN o'rnatish; keyin — kiritish.
function PinGate({ onToken }) {
  const [hasPin, setHasPin] = useState(null);
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [forgot, setForgot] = useState(false);
  const [password, setPassword] = useState('');

  useEffect(() => {
    api.vipPinStatus().then((r) => setHasPin(!!r.has_pin)).catch((e) => setErr(e.message));
  }, []);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    if (!/^\d{4,8}$/.test(pin)) return setErr("PIN 4–8 ta raqamdan iborat bo'lsin");
    if ((!hasPin || forgot) && pin !== pin2) return setErr('Ikkala PIN bir xil emas');
    setBusy(true);
    try {
      const r = !hasPin
        ? await api.vipSetPin({ new_pin: pin })
        : forgot
          ? await api.vipSetPin({ new_pin: pin, password })
          : await api.vipUnlock(pin);
      onToken(r.token, r.minutes || 30);
    } catch (ex) {
      setErr(ex.message);
    }
    setBusy(false);
  }

  if (hasPin === null) return <div className="card" style={{ maxWidth: 460 }}>{err || 'Yuklanmoqda...'}</div>;
  const creating = !hasPin || forgot;
  return (
    <form className="card" style={{ maxWidth: 460 }} onSubmit={submit}>
      <h3 style={{ marginTop: 0 }}>🔐 {!hasPin ? "Bu bo'lim uchun PIN o'rnating" : forgot ? 'Yangi PIN (login parolingiz bilan)' : 'PIN-kodni kiriting'}</h3>
      <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 12 }}>
        {!hasPin
          ? "Mijozlar foydasi — maxfiy ma'lumot. Faqat siz biladigan 4–8 raqamli PIN o'ylab toping (login parolingizdan boshqa)."
          : forgot
            ? "PIN'ni unutgan bo'lsangiz — Posway'ga kiradigan login parolingizni va yangi PIN'ni yozing."
            : 'Kirgandan keyin 30 daqiqa ochiq turadi.'}
      </div>
      {forgot && (
        <div className="form-row">
          <label>Login parolingiz</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </div>
      )}
      <div className="form-row">
        <label>{creating ? 'Yangi PIN' : 'PIN'}</label>
        <input type="password" inputMode="numeric" autoFocus maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} style={{ fontSize: 24, letterSpacing: 6, maxWidth: 220 }} />
      </div>
      {creating && (
        <div className="form-row">
          <label>PIN'ni takrorlang</label>
          <input type="password" inputMode="numeric" maxLength={8} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} style={{ fontSize: 24, letterSpacing: 6, maxWidth: 220 }} />
        </div>
      )}
      {err && <div style={{ color: 'var(--red)', fontWeight: 700, marginBottom: 10 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn" disabled={busy}>{busy ? '...' : creating ? "💾 Saqlash va kirish" : '🔓 Kirish'}</button>
        {hasPin && (
          <button type="button" className="btn secondary" onClick={() => { setForgot(!forgot); setErr(''); setPin(''); setPin2(''); }}>
            {forgot ? 'Bekor qilish' : "PIN'ni unutdim"}
          </button>
        )}
      </div>
    </form>
  );
}

function SumCards({ t }) {
  return (
    <div className="stat-grid" style={{ marginBottom: 14 }}>
      <div className="stat-card"><div className="label">Cheklar</div><div className="value">{t.cheks} ta</div></div>
      <div className="stat-card"><div className="label">Jami xarid</div><div className="value">{money(t.revenue)}</div></div>
      <div className="stat-card"><div className="label">Tannarx</div><div className="value">{money(t.cost)}</div></div>
      <div className="stat-card"><div className="label">Foyda</div><div className="value" style={{ color: profitColor(t.profit) }}>{money(t.profit)}</div><div style={{ fontSize: 14, fontWeight: 700 }}>{pct(t.percent)}</div></div>
    </div>
  );
}

function AggTable({ rows, keyLabel, fmtKey, onPick, picked }) {
  return (
    <div className="cp-stack">
      <table className="stack-table xl-table">
        <thead>
          <tr><th>{keyLabel}</th><th style={{ textAlign: 'right' }}>Cheklar</th><th style={{ textAlign: 'right' }}>Xarid</th><th style={{ textAlign: 'right' }}>Tannarx</th><th style={{ textAlign: 'right' }}>Foyda</th><th style={{ textAlign: 'right' }}>%</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} onClick={onPick ? () => onPick(r.key) : undefined} style={{ cursor: onPick ? 'pointer' : 'default', background: picked === r.key ? 'rgba(37,99,235,0.10)' : undefined }}>
              <td data-label={keyLabel} className="stack-title" style={{ fontWeight: 800 }}>{fmtKey(r.key)}{picked === r.key ? ' ◀' : ''}</td>
              <td data-label="Cheklar" style={{ textAlign: 'right' }}>{r.cheks}</td>
              <td data-label="Xarid" style={{ textAlign: 'right' }}>{som(r.revenue)}</td>
              <td data-label="Tannarx" style={{ textAlign: 'right' }}>{som(r.cost)}</td>
              <td data-label="Foyda" style={{ textAlign: 'right', fontWeight: 800, color: profitColor(r.profit) }}>{som(r.profit)}</td>
              <td data-label="%" style={{ textAlign: 'right' }}>{pct(r.percent)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CustomerDetail({ id, call, onBack }) {
  const xlHeadRef = useXlHead(); // (2026-12-18) Excel ko'rinishi: qotib turadigan tepa qism
  const [year, setYear] = useState('');
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState('months'); // months | days | cheks
  const [open, setOpen] = useState(() => new Set());

  useEffect(() => {
    setD(null);
    setErr('');
    call((t) => api.vipCustomerProfit(id, year, t)).then(setD).catch((e) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, year]);

  if (err) return <div className="card"><button className="btn secondary" onClick={onBack}>‹ Orqaga</button><div style={{ marginTop: 10, color: 'var(--red)' }}>{err}</div></div>;
  if (!d) return <div className="card">Yuklanmoqda...</div>;
  const y = d.year;
  const yearTotal = d.years.find((r) => r.key === y);

  const exportData = () => ({
    title: `${d.customer.name} — foyda (${y})`,
    subtitle: `Butun davr: ${d.all_time.cheks} chek, xarid ${money(d.all_time.revenue)}, foyda ${money(d.all_time.profit)}`,
    columns: [{ label: 'Sana / chek' }, { label: 'Xarid', align: 'right' }, { label: 'Tannarx', align: 'right' }, { label: 'Foyda', align: 'right' }],
    rows: d.cheks.map((c) => [`${dateTime(c.at)} — #${c.id}: ${c.items.map((i) => `${i.name} ×${i.qty}`).join(', ')}`, money(c.revenue), money(c.cost), money(c.profit)]),
    totals: yearTotal ? [`Jami ${y}`, money(yearTotal.revenue), money(yearTotal.cost), money(yearTotal.profit)] : undefined,
  });

  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={xlHeadRef}>
        <button type="button" className="btn secondary" onClick={onBack}>‹ Orqaga — mijozlar</button>
        <h2 style={{ margin: 0 }}>💎 {d.customer.name}{d.customer.phone ? <span style={{ fontSize: 16, color: 'var(--text-dim)', marginLeft: 8 }}>{d.customer.phone}</span> : null}</h2>
        <ListExportButtons getData={exportData} />
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>Butun davr</h3>
        <SumCards t={d.all_time} />
        <h3>Yillar bo'yicha</h3>
        <AggTable rows={d.years} keyLabel="Yil" fmtKey={(k) => k} onPick={(k) => setYear(k)} picked={y} />
      </div>

      {y && (
        <div className="card">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ margin: 0, marginRight: 8 }}>{y}-yil</h3>
            {[['months', 'Oylar'], ['days', 'Kunlar'], ['cheks', `Cheklar (${d.cheks.length})`]].map(([k, l]) => (
              <button key={k} type="button" className={`btn ${view === k ? '' : 'secondary'}`} onClick={() => setView(k)}>{l}</button>
            ))}
          </div>
          {view === 'months' && <AggTable rows={d.months} keyLabel="Oy" fmtKey={monthName} />}
          {view === 'days' && <AggTable rows={d.days} keyLabel="Kun" fmtKey={dayName} />}
          {view === 'cheks' && (
            <div>
              {d.cheks.map((c) => {
                const isOpen = open.has(c.id);
                return (
                  <div key={c.id} style={{ border: '1px solid var(--border)', borderRadius: 12, marginBottom: 8, overflow: 'clip' }}>
                    <button
                      type="button"
                      onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })}
                      style={{ width: '100%', display: 'flex', flexWrap: 'wrap', gap: '4px 16px', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', background: 'transparent', border: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit', color: 'inherit' }}
                    >
                      <span style={{ fontWeight: 800 }}>{isOpen ? '▼' : '▶'} Chek #{c.id} — {dateTime(c.at)}</span>
                      <span>Xarid: <b>{money(c.revenue)}</b> · Foyda: <b style={{ color: profitColor(c.profit) }}>{money(c.profit)}</b></span>
                    </button>
                    {isOpen && (
                      <div style={{ padding: '0 14px 12px' }}>
                        <div className="cp-stack"><table className="stack-table xl-table">
                          <thead><tr><th>Mahsulot</th><th style={{ textAlign: 'right' }}>Soni</th><th style={{ textAlign: 'right' }}>Summa</th><th style={{ textAlign: 'right' }}>Tannarx</th><th style={{ textAlign: 'right' }}>Foyda</th></tr></thead>
                          <tbody>
                            {c.items.map((it, i) => (
                              <tr key={i}>
                                <td data-label="Mahsulot" className="stack-title" style={{ fontWeight: 700 }}>{it.name}</td>
                                <td data-label="Soni" style={{ textAlign: 'right' }}>{it.qty} {it.unit}</td>
                                <td data-label="Summa" style={{ textAlign: 'right' }}>{som(it.total)}</td>
                                <td data-label="Tannarx" style={{ textAlign: 'right' }}>{som(it.cost)}</td>
                                <td data-label="Foyda" style={{ textAlign: 'right', color: profitColor(it.profit) }}>{som(it.profit)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table></div>
                        {c.discount > 0 && <div style={{ marginTop: 6, fontWeight: 700 }}>Chek chegirmasi: −{money(c.discount)} (foydadan ayirilgan)</div>}
                        {c.seller && <div style={{ marginTop: 4, fontSize: 14, color: 'var(--text-dim)' }}>Sotuvchi: {c.seller}</div>}
                      </div>
                    )}
                  </div>
                );
              })}
              {d.cheks.length === 0 && <div>Bu yilda chek yo'q.</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function CustomerProfit() {
  const [token, setToken] = useState(null);
  const tokenRef = useRef(null);
  const timerRef = useRef(null);
  const [year, setYear] = useState('');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('profit');
  const [picked, setPicked] = useState(null);

  function onToken(t, minutes) {
    tokenRef.current = t;
    setToken(t);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => lock(), minutes * 60000);
  }
  function lock() {
    clearTimeout(timerRef.current);
    tokenRef.current = null;
    setToken(null);
    setData(null);
    setPicked(null);
  }
  useEffect(() => () => clearTimeout(timerRef.current), []);

  // Har so'rov PIN ruxsati bilan; muddati tugagan bo'lsa — qayta PIN.
  async function call(fn) {
    try {
      return await fn(tokenRef.current);
    } catch (e) {
      if (e.data?.vip_locked) lock();
      throw e;
    }
  }

  useEffect(() => {
    if (!token) return;
    setErr('');
    call((t) => api.vipProfitList(year, t)).then(setData).catch((e) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, year]);

  const rows = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    let list = data.customers.filter((c) => !q || c.name.toLowerCase().includes(q) || String(c.phone).replace(/\D/g, '').includes(q.replace(/\D/g, '') || '\u0000'));
    const by = {
      profit: (a, b) => b.profit - a.profit,
      revenue: (a, b) => b.revenue - a.revenue,
      cheks: (a, b) => b.cheks - a.cheks,
      percent: (a, b) => b.percent - a.percent,
      last: (a, b) => String(b.last_purchase || '').localeCompare(String(a.last_purchase || '')),
      name: (a, b) => a.name.localeCompare(b.name),
    }[sort];
    list = [...list].sort(by);
    return list;
  }, [data, search, sort]);

  if (!token) {
    return (
      <div>
        <div className="topbar"><h2 style={{ margin: 0 }}>💎 Mijozlar foydasi</h2></div>
        <PinGate onToken={onToken} />
      </div>
    );
  }

  if (picked != null) {
    return <CustomerDetail id={picked} call={(fn) => call((t) => fn(t))} onBack={() => setPicked(null)} />;
  }

  const exportData = () => ({
    title: `Mijozlar foydasi — ${year || 'butun davr'}`,
    subtitle: data ? `Jami: ${data.total.cheks} chek, xarid ${money(data.total.revenue)}, foyda ${money(data.total.profit)}` : '',
    columns: [{ label: 'Mijoz' }, { label: 'Cheklar', align: 'right' }, { label: 'Xarid', align: 'right' }, { label: 'Tannarx', align: 'right' }, { label: 'Foyda', align: 'right' }, { label: '%', align: 'right' }],
    rows: rows.map((c) => [c.name, String(c.cheks), money(c.revenue), money(c.cost), money(c.profit), pct(c.percent)]),
    totals: data ? ['Jami', String(data.total.cheks), money(data.total.revenue), money(data.total.cost), money(data.total.profit), pct(data.total.percent)] : undefined,
  });

  return (
    <div className="xl-page">
      <div className="topbar xl-head" style={{ flexWrap: 'wrap', gap: 10 }}>
        <h2 style={{ margin: 0 }}>💎 Mijozlar foydasi</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ListExportButtons getData={exportData} />
          <button type="button" className="btn secondary" onClick={lock}>🔒 Yopish</button>
        </div>
      </div>

      {err && <div className="card" style={{ color: 'var(--red)', marginBottom: 12 }}>{err}</div>}
      {!data ? (
        <div className="card">Yuklanmoqda...</div>
      ) : (
        <>
          <div className="card" style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
              <button type="button" className={`btn ${year === '' ? '' : 'secondary'}`} onClick={() => setYear('')}>Butun davr</button>
              {data.years.map((y) => (
                <button key={y} type="button" className={`btn ${year === y ? '' : 'secondary'}`} onClick={() => setYear(y)}>{y}</button>
              ))}
            </div>
            <SumCards t={data.total} />
            <div style={{ fontSize: 14, color: 'var(--text-dim)' }}>
              Qaytarilgan mahsulotlar ayirilgan. Eski qarzlar (Posway'dan oldingi, mahsulotsiz) foydaga kirmaydi.
              {data.no_customer.cheks > 0 && (
                <> Mijoz ko'rsatilmagan cheklar: <b>{data.no_customer.cheks} ta</b>, foyda <b>{money(data.no_customer.profit)}</b>{' '}
                  <button type="button" className="btn secondary" style={{ padding: '2px 10px', minHeight: 0 }} onClick={() => setPicked('none')}>Ko'rish</button>
                </>
              )}
            </div>
          </div>

          <div className="card">
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              <input style={{ flex: '1 1 240px' }} placeholder="Ism yoki telefon bo'yicha qidirish" value={search} onChange={(e) => setSearch(e.target.value)} />
              <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ flex: '0 1 260px' }}>
                <option value="profit">Saralash: Eng ko'p foyda</option>
                <option value="revenue">Eng ko'p xarid</option>
                <option value="cheks">Eng ko'p chek</option>
                <option value="percent">Eng yuqori foyda %</option>
                <option value="last">Oxirgi xarid</option>
                <option value="name">Ism bo'yicha (A–Z)</option>
              </select>
            </div>
            <div className="cp-stack">
              <table className="stack-table xl-table">
                <thead>
                  <tr><th>Mijoz</th><th style={{ textAlign: 'right' }}>Cheklar</th><th style={{ textAlign: 'right' }}>Xarid</th><th style={{ textAlign: 'right' }}>Tannarx</th><th style={{ textAlign: 'right' }}>Foyda</th><th style={{ textAlign: 'right' }}>%</th><th>Oxirgi xarid</th></tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id} onClick={() => setPicked(c.id)} style={{ cursor: 'pointer', opacity: c.is_deleted ? 0.6 : 1 }}>
                      <td data-label="Mijoz" className="stack-title" style={{ fontWeight: 800 }}>
                        {c.name}
                        {c.phone && <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-dim)' }}>{c.phone}</div>}
                        {c.old_debt_total > 0 && <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-dim)' }}>+ eski qarz {som(c.old_debt_total)} (foydasiz)</div>}
                      </td>
                      <td data-label="Cheklar" style={{ textAlign: 'right' }}>{c.cheks}</td>
                      <td data-label="Xarid" style={{ textAlign: 'right' }}>{som(c.revenue)}</td>
                      <td data-label="Tannarx" style={{ textAlign: 'right' }}>{som(c.cost)}</td>
                      <td data-label="Foyda" style={{ textAlign: 'right', fontWeight: 800, color: profitColor(c.profit) }}>{som(c.profit)}</td>
                      <td data-label="%" style={{ textAlign: 'right' }}>{pct(c.percent)}</td>
                      <td data-label="Oxirgi xarid">{c.last_purchase ? dateTime(c.last_purchase) : '—'}</td>
                    </tr>
                  ))}
                  {rows.length === 0 && <tr><td colSpan={7}>Bu davrda mijozli chek yo'q.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
