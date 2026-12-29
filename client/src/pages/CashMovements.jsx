import WalletLogo from '../components/WalletLogo.jsx';
import StaffLimits from '../components/StaffLimits.jsx';
import { walletIcon } from '../lib/wallets.js';
import WalletTransfer from '../components/WalletTransfer.jsx';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { ListExportButtons } from '../lib/listExport.jsx';
import { useAuth } from '../AuthContext.jsx';
import MoneyInput from '../components/MoneyInput.jsx';
import { MovementDocButton, MovementDocModal } from '../components/MovementDoc.jsx';
import PeriodPicker, { makePeriod, inPeriod, periodText } from '../components/PeriodPicker.jsx';
import { useXlHead } from '../lib/xlHead.js';
import { som } from '../lib/som.js';

// ---------------------------------------------------------------------
// KASSA HARAKATI — kassadan chiqqan pul.
// (2026-12-16) Ixcham ko'rinish: 4 ta yopiq bo'lim (xodimlar olgan pul, boshqa
// xarajatlar, mijozga qaytarilgan, mahsulot kirimi), bosilsa ochiladi. Odatda
// shu oy ko'rsatiladi. Yozish va tahrirlash — alohida oynada.
// ---------------------------------------------------------------------

// server/lib/cashbook.js dagi STAFF_CATEGORY / REFUND_CATEGORY bilan bir xil bo'lishi SHART.
const STAFF_CATEGORY = 'Xodim maoshi/pul olish';
const REFUND_CATEGORY = 'Mijozga pul qaytarish';
const OTHER_CATEGORIES = ['Kommunalka (suv, chiroq)', 'Musr/tozalash', 'Pensiya fondi', 'Boshqa kunlik xarajat'];
const NO_NAME = 'Ismi yozilmagan';
const OTHER_PERSON = '__boshqa__';
const PAGE = 30;

// datetime-local maydoni uchun mahalliy (Toshkent) vaqt.
function localInput(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const money = (v) => `${Math.round(Number(v || 0)).toLocaleString('uz-UZ')} so'm`;
const sumOf = (list) => list.reduce((s, m) => s + Number(m.amount || 0), 0);
const payLabel = (m) => (m.wallet ? `${walletIcon(m.wallet)} ${m.wallet_name || m.wallet}` : m.payment_method === 'karta' ? '💳 Karta' : '💵 Naqd');
function when(value) {
  const d = new Date(value || NaN);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString('uz-UZ', { dateStyle: 'short', timeStyle: 'short' });
}

// Yopilib-ochiladigan bo'lim. Har birining o'z rangi bor; ochig'ining sarlavhasi
// shu rangga to'ladi, atrofi ham shu rangda — qaysi biri ochiqligi darrov ko'rinadi.
// Bir vaqtda bittasi ochiq turadi (openKey / onOpen — tashqaridan boshqariladi).
function Fold({ id, openKey, onOpen, tone, icon, title, list, children, small }) {
  const open = openKey === id;
  return (
    <div className={`fold${tone ? ` fold--${tone}` : ''}${open ? ' is-open' : openKey ? ' is-rest' : ''}${small ? ' fold--small' : ''}`}>
      <button type="button" className="fold-head" aria-expanded={open} onClick={() => onOpen(open ? '' : id)}>
        <span className="fold-icon">{icon}</span>
        <span className="fold-title">{title}<small>{list.length} ta yozuv</small></span>
        <b className="fold-sum">{money(sumOf(list))}</b>
        {open && <span className="fold-state">Yopish</span>}
        <span className="fold-arrow">▾</span>
      </button>
      {open && <div className="fold-body">{list.length === 0 ? <div className="fold-empty">Yozuv yo'q</div> : children}</div>}
    </div>
  );
}

// (2026-12-19) Excel ko'rinishi: har bo'lim ichidagi yozuvlar jadval —
// №, sana, nima/kim, to'lov, yozgan, summa va amallar alohida ustunlarda.
function Rows({ list, title, actions }) {
  const [limit, setLimit] = useState(PAGE);
  if (!list.length) return null;
  return (
    <>
      <table className="xl-table xl-flat cash-table">
        <thead>
          <tr>
            <th className="xl-num">№</th><th>Sana</th><th className="xl-grow">Nima / kim</th><th>To'lov</th><th>Yozgan</th><th className="xl-r">Summa</th>{actions && <th></th>}
          </tr>
        </thead>
        <tbody>
          {list.slice(0, limit).map((m, i) => (
            <tr key={m.id}>
              <td className="xl-num">{i + 1}</td>
              <td>{when(m.date_time)}</td>
              <td className="xl-grow"><b>{title(m)}</b></td>
              <td>{payLabel(m)}</td>
              <td>{m.recorded_by || '—'}</td>
              <td className="xl-r" style={{ color: 'var(--red)', fontWeight: 800 }}>{som(m.amount)}</td>
              {actions && <td><div className="cash-row-act">{actions(m)}</div></td>}
            </tr>
          ))}
        </tbody>
      </table>
      {list.length > limit && <button type="button" className="btn secondary" style={{ marginTop: 10 }} onClick={() => setLimit(limit + PAGE)}>Yana ko'rsatish ({list.length - limit} ta qoldi)</button>}
    </>
  );
}

export default function CashMovements() {
  const xlHeadRef = useXlHead(); // (2026-12-18) Excel ko'rinishi: qotib turadigan tepa qism
  const navigate = useNavigate();
  const { user, can } = useAuth();
  // (35) Ruxsatlar.
  const canAdd = can('kassa_harakat');
  const canChange = can('kassa_ochirish');
  const canBackdate = can('orqa_sana');
  const isAdmin = user?.role === 'admin';
  const [entries, setEntries] = useState([]);
  const [people, setPeople] = useState([]);
  const [breakdown, setBreakdown] = useState(null);
  const [period, setPeriod] = useState(() => makePeriod('month'));
  const [openKey, setOpenKey] = useState('');
  const [openPerson, setOpenPerson] = useState('');
  const [openDoc, setOpenDoc] = useState(null); // qaytarilgan pul qatoridan ochilgan chek
  const [form, setForm] = useState(null); // ochiq oyna; id bo'lsa — tahrirlash
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [wallets, setWallets] = useState([]); // QR hisoblar va ulardagi pul
  const [moving, setMoving] = useState(null);
  const [limits, setLimits] = useState([]); // xodimlarning oylik limiti
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [msg, setMsg] = useState('');

  function load() {
    api.listCashMovements().then(setEntries).catch((e) => setMsg('❌ ' + e.message));
    api.walletBalances().then(setWallets).catch(() => {});
    api.staffLimits().then(setLimits).catch(() => {});
    api.cashPeople().then(setPeople).catch(() => {});
    api.dashboard().then((d) => setBreakdown(d.todayBreakdown)).catch(() => {});
  }
  useEffect(load, []);

  const list = entries.filter((m) => inPeriod(period, m.date_time));
  const refunds = list.filter((m) => m.category === REFUND_CATEGORY);
  const kirims = list.filter((m) => m.is_inventory && m.category !== REFUND_CATEGORY);
  const manual = list.filter((m) => !m.is_inventory && m.category !== REFUND_CATEGORY);
  const staff = manual.filter((m) => m.category === STAFF_CATEGORY);
  const isQr = (m) => !!(m.auto_tax || m.transfer);
  const qrRows = manual.filter(isQr);
  const others = manual.filter((m) => m.category !== STAFF_CATEGORY && !isQr(m));
  const byPerson = [...staff.reduce((map, m) => {
    const name = String(m.employee || '').trim() || NO_NAME;
    return map.set(name, [...(map.get(name) || []), m]);
  }, new Map())].sort(([a, x], [b, y]) => (a === NO_NAME) - (b === NO_NAME) || sumOf(y) - sumOf(x));

  // Xodim shu oyda (yozuv sanasidagi oyda) jami qancha oldi; tahrirdagi yozuvning o'zi hisobga kirmaydi.
  const low = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  function staffLimit(name, at, exceptId) {
    const limit = limits.find((l) => low(l.name) === low(name))?.amount;
    if (!name || !limit) return null;
    const ym = localInput(new Date(at || Date.now())).slice(0, 7);
    const taken = sumOf(entries.filter((m) => m.category === STAFF_CATEGORY && low(m.employee) === low(name) && m.id !== exceptId && localInput(new Date(m.date_time)).slice(0, 7) === ym));
    return { limit, taken };
  }
  const formWho = form?.category === STAFF_CATEGORY ? (form.person === OTHER_PERSON ? form.otherPerson : form.person) : '';
  const formLimit = form ? staffLimit(formWho, form.date_time, form.id) : null;
  const formOver = formLimit ? formLimit.taken + (Number(form.amount) || 0) - formLimit.limit : 0;

  function openNew(category) {
    setError('');
    setMsg('');
    setForm({ id: null, amount: '', category, person: '', otherPerson: '', description: '', method: 'naqd', recorded_by: user?.full_name || '', date_time: localInput(new Date()) });
  }
  function openEdit(m) {
    setError('');
    setMsg('');
    const known = people.includes(m.employee);
    setForm({
      id: m.id, amount: String(Math.round(Number(m.amount) || 0)), category: m.category,
      person: known ? m.employee : m.employee ? OTHER_PERSON : '', otherPerson: known ? '' : m.employee || '',
      description: m.description || '', method: m.wallet || (m.payment_method === 'karta' ? 'karta' : 'naqd'),
      recorded_by: m.recorded_by || '', date_time: localInput(new Date(m.date_time || Date.now())), orig_time: m.date_time,
    });
  }

  async function submit(e) {
    e.preventDefault();
    const employee = form.category !== STAFF_CATEGORY ? '' : form.person === OTHER_PERSON ? form.otherPerson.trim() : form.person;
    if (!(Number(form.amount) > 0)) { setError(form.id ? "Summani yozing. Bu yozuv kerak bo'lmasa — ro'yxatdan O'chirish ni bosing." : 'Summani yozing'); return; }
    if (form.category === STAFF_CATEGORY && !employee) { setError('Pulni kim olganini tanlang'); return; }
    if (formOver > 0 && !window.confirm(`⚠️ OYLIK LIMITIDAN OSHADI\n\n${employee}\nLimiti: ${money(formLimit.limit)}\nShu oy olgani: ${money(formLimit.taken)}\nHozir: ${money(form.amount)}\nLimitdan oshadi: ${money(formOver)}\n\nBaribir yozilsinmi?`)) return;
    // Sana tegilmagan bo'lsa — asl vaqti (soniyasi bilan) qoladi.
    const sameTime = form.orig_time && localInput(new Date(form.orig_time)) === form.date_time;
    const payload = {
      amount: Number(form.amount), category: form.category, employee, description: form.description.trim(),
      payment_method: form.method, recorded_by: form.recorded_by || user?.full_name,
      date_time: sameTime ? form.orig_time : new Date(form.date_time || Date.now()).toISOString(),
    };
    setSaving(true);
    setError('');
    try {
      if (form.id) await api.updateCashMovement(form.id, payload);
      else await api.createCashMovement(payload);
      setMsg(`✅ Saqlandi: ${employee ? `${employee} — ` : ''}${money(payload.amount)}`);
      setForm(null);
      load();
    } catch (err) {
      setError(err.message || "Saqlab bo'lmadi");
    }
    setSaving(false);
  }

  async function remove(m) {
    const what = [m.employee, m.description || m.category].filter(Boolean).join(' — ');
    if (!window.confirm(`${money(m.amount)} (${what}) o'chirilsinmi?\n\nShu pul kassaga qaytadi (${m.wallet_name || (m.payment_method === 'karta' ? 'karta' : 'naqd')}). Pul kassadan rostdan olingan bo'lsa — o'chirmang.`)) return;
    try {
      await api.deleteCashMovement(m.id);
      setMsg(`✅ O'chirildi, ${money(m.amount)} kassaga qaytdi`);
    } catch (err) {
      setMsg('❌ ' + (err.message || "O'chirib bo'lmadi"));
    }
    load();
  }

  async function undoTransfer(m) {
    if (!window.confirm(`${m.description}: ${money(m.transfer.gross)} o'tkazma bekor qilinsinmi?\n\nPul ${m.wallet_name} hisobiga qaytadi, kartadan ${money(m.transfer.net)} ayriladi.`)) return;
    try {
      await api.deleteCashMovement(m.id);
      setMsg("✅ O'tkazma bekor qilindi");
    } catch (err) { setMsg('❌ ' + err.message); }
    load();
  }

  const editButtons = canChange ? (m) => (
    <>
      <button type="button" className="btn secondary" onClick={() => openEdit(m)}>✏️ Tahrirlash</button>
      <button type="button" className="btn danger" onClick={() => remove(m)}>O'chirish</button>
    </>
  ) : null;
  // Kirimga ketgan pul faqat kirimning o'zidan tuzatiladi — pul ham, mol ham birga.
  const kirimButtons = (m) => (m.kirim_document_id
    ? <button type="button" className="btn secondary" onClick={() => navigate(`/taminotchilar?hujjat=${encodeURIComponent(m.kirim_document_id)}`)}>📄 Kirimni ochish</button>
    : canChange && <button type="button" className="btn danger" onClick={() => remove(m)}>O'chirish</button>);

  const set = (patch) => { setError(''); setForm((f) => ({ ...f, ...patch })); };
  const personOptions = form?.person && form.person !== OTHER_PERSON && !people.includes(form.person) ? [form.person, ...people] : people;

  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={xlHeadRef}>
        <h2 style={{ margin: 0 }}>Kassa harakati</h2>
        <ListExportButtons
          getData={() => {
            const part = (m) => (m.category === REFUND_CATEGORY ? 'Mijozga qaytarilgan' : m.is_inventory ? 'Mahsulot kirimi' : m.category === STAFF_CATEGORY ? 'Xodim olgan pul' : m.category);
            const rows = [...list].sort((a, b) => new Date(b.date_time) - new Date(a.date_time));
            return {
              title: `Kassa harakati — ${periodText(period)}`,
              subtitle: `Xodimlar: ${money(sumOf(staff))} • Boshqa xarajat: ${money(sumOf(others))} • Qaytarilgan: ${money(sumOf(refunds))} • Kirim: ${money(sumOf(kirims))}`,
              columns: [{ label: 'Sana' }, { label: "Bo'lim" }, { label: 'Summa', align: 'right' }, { label: 'Usul' }, { label: 'Kim / nima uchun' }, { label: 'Yozgan' }],
              rows: rows.map((m) => [when(m.date_time), part(m), money(m.amount), m.wallet_name || (m.payment_method === 'karta' ? 'Karta' : 'Naqd'), [m.employee, m.description].filter(Boolean).join(' — ') || '-', m.recorded_by || '-']),
              totals: ['Jami', '', money(sumOf(list)), '', '', ''],
            };
          }}
        />
        <div className="xl-filters">
  {canAdd && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={() => openNew(STAFF_CATEGORY)}>👨‍💼 Xodim pul oldi</button>
            <button type="button" className="btn" onClick={() => openNew(OTHER_CATEGORIES[0])}>🧾 Boshqa xarajat yozish</button>
            {isAdmin && <button type="button" className="btn secondary" onClick={() => setLimitsOpen(true)}>👨‍💼 Oylik limiti</button>}
          </div>
        )}
          <PeriodPicker value={period} onChange={setPeriod} options={['today', 'month', 'all', 'range']} />
        </div>
      </div>

      {msg && <div className="card" role="status" style={{ marginBottom: 14, fontWeight: 800, fontSize: 17, borderColor: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</div>}
      {wallets.length > 0 && (
        <div className="wal-cards">
          {wallets.map((w) => (
            <div className="wal-card" key={w.key}>
              <span><WalletLogo id={w.key} /> {w.name} hisobida</span>
              <b>{money(w.amount)}</b>
              {canAdd && <button type="button" className="btn" disabled={!(w.amount > 0)} onClick={() => { setMsg(''); setMoving(w); }}>💳 Kartaga o'tkazish</button>}
            </div>
          ))}
        </div>
      )}
      {breakdown && (
        <div className="stat-grid" style={{ marginBottom: 16 }}>
          <div className="stat-card"><div className="label">Bugungi naqd</div><div className="value" style={{ color: 'var(--green)' }}>{money(breakdown.naqd)}</div></div>
          <div className="stat-card"><div className="label">Bugungi karta</div><div className="value" style={{ color: 'var(--green)' }}>{money(breakdown.karta)}</div></div>
          {(breakdown.qr || []).filter((w) => w.amount > 0).map((w) => <div className="stat-card" key={w.key}><div className="label">Bugun {w.name}</div><div className="value" style={{ color: 'var(--green)' }}>{money(w.amount)}</div></div>)}
          <div className="stat-card"><div className="label">Bugungi qarzga berilgan</div><div className="value" style={{ color: 'var(--red)' }}>{money(breakdown.qarz)}</div></div>
        </div>
      )}



      {limitsOpen && <StaffLimits people={people} limits={limits} onClose={() => setLimitsOpen(false)} onSaved={(l) => { setLimits(l); setLimitsOpen(false); setMsg('✅ Limitlar saqlandi'); }} />}
      {moving && <WalletTransfer wallet={moving} onClose={() => setMoving(null)} onDone={(t) => { setMoving(null); setMsg(t); load(); }} />}

      <Fold id="staff" tone="blue" openKey={openKey} onOpen={setOpenKey} icon="👨‍💼" title="Xodimlar olgan pul" list={staff}>
        {byPerson.map(([name, rows]) => (
          <Fold key={name} id={name} openKey={openPerson} onOpen={setOpenPerson} tone="blue" small icon={name === NO_NAME ? '❔' : '👤'} title={name} list={rows}>
            {(() => { const l = staffLimit(name); return l && <div className={`limit-note${l.taken > l.limit ? ' is-over' : ''}`}>Shu oy oldi: {money(l.taken)}, limiti {money(l.limit)}</div>; })()}
            <Rows list={rows} title={(m) => m.description || 'Pul oldi'} actions={editButtons} />
          </Fold>
        ))}
      </Fold>
      <Fold id="other" tone="orange" openKey={openKey} onOpen={setOpenKey} icon="🧾" title="Boshqa xarajatlar" list={others}>
        <Rows list={others} title={(m) => [m.category, m.description].filter(Boolean).join(' — ')} actions={editButtons} />
      </Fold>
      {qrRows.length > 0 && (
        <Fold id="qr" tone="violet" openKey={openKey} onOpen={setOpenKey} icon="📱" title="QR soliq va o'tkazish haqi" list={qrRows}>
          <div className="fold-note">Posway o'zi hisoblaydi. O'tkazma xato bo'lsa, bekor qilib, qaytadan o'tkazing.</div>
          <Rows list={qrRows} title={(m) => (m.transfer ? `${m.description}: ${som(m.transfer.gross)} dan kartaga ${som(m.transfer.net)} tushdi` : `Soliq: ${m.description}`)} actions={(m) => (m.transfer && canChange ? <button type="button" className="btn danger" onClick={() => undoTransfer(m)}>Bekor qilish</button> : null)} />
        </Fold>
      )}
      <Fold id="refund" tone="violet" openKey={openKey} onOpen={setOpenKey} icon="↩️" title="Mijozga qaytarilgan pul" list={refunds}>
        <div className="fold-note">Mijozga pul qaytarilganda o'zi yoziladi. O'zgartirib yoki o'chirib bo'lmaydi.</div>
        <Rows list={refunds} title={(m) => m.description || 'Qaytarildi'} actions={(m) => <MovementDocButton doc={m.doc} onOpen={setOpenDoc} />} />
      </Fold>
      <Fold id="kirim" tone="green" openKey={openKey} onOpen={setOpenKey} icon="📥" title="Mahsulot kirimlari" list={kirims}>
        <div className="fold-note">Xato bo'lsa, kirimning o'zini ochib tuzating — pul ham, mahsulot ham birga to'g'rilanadi.</div>
        <Rows list={kirims} title={(m) => m.description || 'Mahsulot kirimi'} actions={kirimButtons} />
      </Fold>

      {openDoc && <MovementDocModal doc={openDoc} onClose={() => setOpenDoc(null)} />}

      {form && (
        <div className="modal-overlay">
          <form className="modal" onSubmit={submit}>
            <h3 style={{ marginTop: 0 }}>{form.id ? '✏️ Harakatni tahrirlash' : form.category === STAFF_CATEGORY ? '👨‍💼 Xodim pul oldi' : '🧾 Xarajat yozish'}</h3>
            <div className="form-row">
              <label>Summa *</label>
              <MoneyInput autoFocus value={form.amount} onFocus={(e) => e.target.select()} onChange={(v) => set({ amount: v })} />
            </div>
            {(form.id || form.category !== STAFF_CATEGORY) && (
              <div className="form-row">
                <label>Nimaga</label>
                <select value={form.category} onChange={(e) => set({ category: e.target.value })}>
                  {[...new Set([...(form.id ? [STAFF_CATEGORY] : []), ...OTHER_CATEGORIES, form.category])].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            )}
            {form.category === STAFF_CATEGORY && (
              <div className="form-row">
                <label>Kim oldi? *</label>
                <select value={form.person} onChange={(e) => set({ person: e.target.value })}>
                  <option value="">— tanlang —</option>
                  {personOptions.map((n) => <option key={n} value={n}>{n}</option>)}
                  <option value={OTHER_PERSON}>✍️ Boshqa odam — ismini yozaman</option>
                </select>
                {form.person === OTHER_PERSON && <input style={{ marginTop: 8 }} maxLength={60} placeholder="Ismi" aria-label="Ismi" value={form.otherPerson} onChange={(e) => set({ otherPerson: e.target.value })} />}
                {formLimit && <div className={`limit-note${formOver > 0 ? ' is-over' : ''}`}>Shu oy oldi: {money(formLimit.taken)}, limiti {money(formLimit.limit)}. {formOver > 0 ? `Limitdan ${money(formOver)} oshadi` : `Yana ${money(-formOver)} qoladi`}</div>}
              </div>
            )}
            <div className="form-row">
              <label>Qaysi puldan?</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {[['naqd', <><WalletLogo id="naqd" /> Naqd</>], ['karta', <><WalletLogo id="karta" /> Karta</>], ...wallets.filter((w) => !w.only_card).map((w) => [w.key, <><WalletLogo id={w.key} /> {w.name}</>])].map(([k, t]) => <button key={k} type="button" className={`btn ${form.method === k ? '' : 'secondary'}`} style={{ flex: 1 }} onClick={() => set({ method: k })}>{t}</button>)}
              </div>
            </div>
            <div className="form-row">
              <label>Izoh</label>
              <input value={form.description} placeholder={form.category === STAFF_CATEGORY ? 'masalan: oylik, kiyimga' : "masalan: suv to'lovi"} onChange={(e) => set({ description: e.target.value })} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', columnGap: 12 }}>
              <div className="form-row"><label>Sana va vaqt</label><input type="datetime-local" disabled={!canBackdate} value={form.date_time} onChange={(e) => set({ date_time: e.target.value })} /></div>
              <div className="form-row"><label>Kim yozdi</label><input value={form.recorded_by} readOnly={!isAdmin} onChange={(e) => set({ recorded_by: e.target.value })} /></div>
            </div>
            {error && <div role="alert" style={{ color: 'var(--red)', fontWeight: 800, margin: '0 0 12px' }}>❌ {error}</div>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={saving} onClick={() => setForm(null)}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }} disabled={saving}>{saving ? 'Saqlanmoqda...' : '💾 Saqlash'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
