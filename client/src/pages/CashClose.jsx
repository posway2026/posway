import { walletIcon } from '../lib/wallets.js';
import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import MoneyInput from '../components/MoneyInput.jsx';
import { useAuth } from '../AuthContext.jsx';
import { useXlHead } from '../lib/xlHead.js';
import { buildCashCloseReceiptData, printReceipt } from '../lib/receipt.js';
import { som } from '../lib/som.js';

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

function formatDateTime(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('uz-UZ', { dateStyle: 'short', timeStyle: 'short' });
}

export default function CashClose() {
  const xlHeadRef = useXlHead(); // (2026-12-18) Excel ko'rinishi: qotib turadigan tepa qism
  const [expected, setExpected] = useState(null);
  const [history, setHistory] = useState([]);
  const [actualNaqd, setActualNaqd] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editNote, setEditNote] = useState('');
  // Kassa tuzatish / boshlang'ich kassa (faqat admin).
  const { can } = useAuth();
  // (35) "isAdmin" endi "kassani tenglash" ruxsatini bildiradi.
  const isAdmin = can('kassa_tuzatish');
  const canDeleteClose = can('kassa_ochirish');
  const [adjustments, setAdjustments] = useState([]);
  const [adjMethod, setAdjMethod] = useState('naqd');
  const [adjKind, setAdjKind] = useState('tuzatish');
  const [adjActual, setAdjActual] = useState('');
  const [adjNote, setAdjNote] = useState('');
  const [adjSaving, setAdjSaving] = useState(false);

  function load() {
    api.expectedCashClose().then(setExpected).catch(() => {});
    api.listCashCloses().then(setHistory).catch(() => {});
    api.listCashAdjustments().then(setAdjustments).catch(() => {});
  }

  // Yukka olingan / oldindan berilgan pul tortmada yo'q: sanash tortma bilan solishtiriladi.
  const drawer = expected?.drawer || (expected ? { naqd: expected.cashOnHand, karta: expected.cardOnHand } : null);
  const wallets = expected?.wallets || [];
  const methodName = (m) => (m === 'naqd' ? 'naqd' : m === 'karta' ? 'karta' : wallets.find((w) => w.key === m)?.name || m);
  const adjExpected = drawer ? drawer[adjMethod] ?? 0 : null;
  const adjDiff = adjExpected !== null && adjActual !== '' ? Math.round(Number(adjActual) - adjExpected) : null;

  async function submitAdjust({ method, actual, kind, note: n, cashCloseId }) {
    setAdjSaving(true);
    try {
      await api.adjustCash({ method, actual, kind, note: n, cash_close_id: cashCloseId });
      setAdjActual('');
      setAdjNote('');
      setResult(null);
      load();
      alert("✅ Posway kassasi haqiqiy summaga tenglandi");
    } catch (err) {
      alert(err.message || 'Xatolik yuz berdi');
    } finally {
      setAdjSaving(false);
    }
  }

  function handleAdjustSubmit(e) {
    e.preventDefault();
    if (adjDiff === null) return;
    const label = adjKind === 'boshlangich' ? "Boshlang'ich kassa" : 'Tuzatish';
    if (!confirm(`${label}: ${methodName(adjMethod)} kassasi ${money(adjExpected)} dan ${money(Number(adjActual))} ga o'zgaradi (farq ${adjDiff > 0 ? '+' : ''}${money(adjDiff)}). Davom etilsinmi?`)) return;
    submitAdjust({ method: adjMethod, actual: Number(adjActual), kind: adjKind, note: adjNote });
  }

  useEffect(load, []);

  const difference = expected && actualNaqd !== '' ? Number(actualNaqd) - drawer.naqd : null;

  async function handleClose(e) {
    e.preventDefault();
    setSaving(true);
    setResult(null);
    try {
      const record = await api.createCashClose({ actual_naqd: +actualNaqd, note });
      setResult(record);
      setActualNaqd('');
      setNote('');
      load();
    } catch (err) {
      alert(err.message || 'Saqlashda xatolik yuz berdi');
    } finally {
      setSaving(false);
    }
  }

  function openEdit(h) {
    setEditingId(h.id);
    setEditNote(h.note || '');
  }

  // (25) Farq keyinroq tushuntirilsa (masalan "kamunalgaga ketgan ekan,
  // Kassa harakatiga yozib qo'ydim") — izohni yangilab, "tushuntirilgan"
  // deb belgilaymiz. Bu yozuvning o'zidagi raqamlar o'zgarmaydi, faqat
  // holati va izohi yangilanadi.
  async function handleSaveNote(id) {
    try {
      await api.updateCashClose(id, { note: editNote, resolved: true });
      setEditingId(null);
      load();
    } catch (err) {
      alert(err.message || 'Saqlashda xatolik yuz berdi');
    }
  }

  async function handleDelete(id) {
    if (!confirm("Bu kassa yopish yozuvini o'chirishni xohlaysizmi?")) return;
    try {
      await api.deleteCashClose(id);
      load();
    } catch (err) {
      alert(err.message || "O'chirishda xatolik yuz berdi");
    }
  }

  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={xlHeadRef}>
        <h2 style={{ margin: 0 }}>Kunlik kassa yopish</h2>
      </div>

      <div className="card" style={{ marginBottom: 16, color: 'var(--text-dim)', fontSize: 13 }}>
        Kun oxirida qo'lingizdagi naqt pulni sanab, shu yerga kiriting. Tizim
        o'z hisob-kitobi bo'yicha "bo'lishi kerak bo'lgan" summa bilan
        solishtirib, farqni ko'rsatadi. Kassa hisobi o'z-o'zidan o'zgarmaydi —
        farqni tenglash kerak bo'lsa, buni pastdagi "Kassani tenglash" orqali
        alohida, izoh bilan qilasiz (umumiy hisobotda ko'rinib turadi).
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>Bugungi solishtirish</h3>
        {/* (2026-12-19) Ixcham: kutilgan summalar, sanalgan pul, izoh va tugma bitta qatorda. */}
        <form onSubmit={handleClose}>
          <div className={`cc-row${wallets.length ? ' has-qr' : ''}`}>
            <div className="cc-num">
              <div className="cc-label">Bo'lishi kerak (naqd)</div>
              <div className="cc-value">{drawer ? money(drawer.naqd) : '...'}</div>
            </div>
            <div className="cc-num">
              <div className="cc-label">Bo'lishi kerak (karta)</div>
              <div className="cc-value">{drawer ? money(drawer.karta) : '...'}</div>
            </div>
            {wallets.map((w) => (
              <div className="cc-num" key={w.key}>
                <div className="cc-label">Bo'lishi kerak ({w.name})</div>
                <div className="cc-value">{money(w.amount)}</div>
              </div>
            ))}
            <div className="form-row">
              <label>Sanalgan naqd *</label>
              <MoneyInput required value={actualNaqd} onFocus={(e) => e.target.select()} onChange={(v) => setActualNaqd(v)} />
            </div>
            <div className="form-row">
              <label>Izoh (ixtiyoriy)</label>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="farq sababi, agar bilsangiz" />
            </div>
            <button className="btn" disabled={saving}>{saving ? 'Saqlanmoqda...' : 'Yopish va saqlash'}</button>
          </div>

          {expected?.away && (expected.away.naqd !== 0 || expected.away.karta !== 0) && (
            <div className="gm-drawer">
              <b>Tortmada shuncha bo'lishi kerak:</b>
              {['naqd', 'karta'].filter((m) => expected.away[m] !== 0).map((m) => (
                <div key={m}>{m === 'naqd' ? '💵' : '💳'} Posway bo'yicha {som(m === 'naqd' ? expected.cashOnHand : expected.cardOnHand)}
                  {expected.away.trips[m] !== 0 && <> − mahsulotga olingan {som(expected.away.trips[m])}</>}
                  {expected.away.advances[m] !== 0 && <> − oldindan to'langan {som(expected.away.advances[m])}</>}
                  {' '}= <b>{som(drawer[m])}</b></div>
              ))}
            </div>
          )}
          {difference !== null && (
            <div style={{ marginTop: 8, fontWeight: 700, color: difference === 0 ? 'var(--green)' : 'var(--red)' }}>
              {difference === 0
                ? "✅ Farq yo'q — hammasi to'g'ri"
                : difference > 0
                ? `⚠️ ${money(difference)} ORTIQCHA (tizim kutganidan ko'proq bor)`
                : `⚠️ ${money(Math.abs(difference))} KAMOMAD (tizim kutganidan kam)`}
            </div>
          )}
        </form>

        {result && (
          <div style={{ marginTop: 16, padding: 12, borderRadius: 10, background: 'var(--panel-light)', border: '1px solid var(--border)' }}>
            ✅ Saqlandi — {formatDateTime(result.created_at)}: kutilgan {money(result.expected_naqd)}, sanalgan {money(result.actual_naqd)}, farq{' '}
            <b style={{ color: result.difference === 0 ? 'var(--green)' : 'var(--red)' }}>{money(result.difference)}</b>
            <div style={{ marginTop: 10 }}><button type="button" className="btn" onClick={() => printReceipt(buildCashCloseReceiptData(result))}>🖨️ Chek chiqarish</button></div>
            {isAdmin && result.difference !== 0 && (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="btn"
                  disabled={adjSaving}
                  onClick={() => {
                    const n = result.note || prompt("Farq sababi (majburiy):", '') || '';
                    if (!n.trim()) { alert('Sababni yozing'); return; }
                    submitAdjust({ method: 'naqd', actual: result.actual_naqd, kind: 'tuzatish', note: n, cashCloseId: result.id });
                  }}
                >
                  ⚖️ Posway'ni sanalgan summaga ({money(result.actual_naqd)}) tenglash
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {isAdmin && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>⚖️ Kassani tenglash / boshlang'ich kassa</h3>
          <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 12 }}>
            Posway'ni endi ishga tushirayotgan bo'lsangiz — kassadagi pulni sanab "Boshlang'ich kassa" qilib kiriting.
            Keyinchalik sanalgan pul Posway ko'rsatgichidan farq qilsa — "Tuzatish" qiling (sababi bilan).
            Bu foyda ham, xarajat ham emas; faqat kassa qoldig'ini haqiqatga tenglaydi.
          </div>
          <form onSubmit={handleAdjustSubmit}>
            {/* (2026-12-19) Ixcham: kassa turi va amal bitta qatorda, summa/izoh/tugma keyingi qatorda. */}
            <div className="cc-toggles">
              <button type="button" className={`btn ${adjMethod === 'naqd' ? '' : 'secondary'}`} onClick={() => setAdjMethod('naqd')}>💵 Naqd</button>
              <button type="button" className={`btn ${adjMethod === 'karta' ? '' : 'secondary'}`} onClick={() => setAdjMethod('karta')}>💳 Karta</button>
              {wallets.map((w) => <button key={w.key} type="button" className={`btn ${adjMethod === w.key ? '' : 'secondary'}`} onClick={() => setAdjMethod(w.key)}>{walletIcon(w.key)} {w.name}</button>)}
              <span className="cc-sep" />
              <button type="button" className={`btn ${adjKind === 'boshlangich' ? '' : 'secondary'}`} onClick={() => setAdjKind('boshlangich')}>🏁 Boshlang'ich kassa</button>
              <button type="button" className={`btn ${adjKind === 'tuzatish' ? '' : 'secondary'}`} onClick={() => setAdjKind('tuzatish')}>✏️ Tuzatish (sanashda farq)</button>
            </div>
            <div className="cc-row" style={{ marginBottom: 8 }}>
              <div className="cc-num">
                <div className="cc-label">Posway ko'rsatyapti</div>
                <div className="cc-value">{adjExpected !== null ? money(adjExpected) : '...'}</div>
              </div>
              <div />
              <div className="form-row">
                <label>Haqiqatda bor (sanalgan) *</label>
                <MoneyInput required value={adjActual} onFocus={(e) => e.target.select()} onChange={(v) => setAdjActual(v)} />
              </div>
              <div className="form-row">
                <label>Izoh {adjKind === 'tuzatish' ? '* (farq sababi)' : '(ixtiyoriy)'}</label>
                <input value={adjNote} onChange={(e) => setAdjNote(e.target.value)} placeholder={adjKind === 'tuzatish' ? "masalan: Posway'ni ishga tushirish davri" : "masalan: Posway ishga tushirilgan kun"} />
              </div>
              <button className="btn" disabled={adjSaving || adjDiff === null || adjDiff === 0 || (adjKind === 'tuzatish' && !adjNote.trim())}>
                {adjSaving ? 'Saqlanmoqda...' : 'Tenglash'}
              </button>
            </div>
            {adjDiff !== null && (
              <div style={{ marginBottom: 12, fontWeight: 700, color: adjDiff === 0 ? 'var(--green)' : 'var(--red)' }}>
                {adjDiff === 0 ? "✅ Farq yo'q" : `Farq: ${adjDiff > 0 ? '+' : ''}${money(adjDiff)}`}
              </div>
            )}
          </form>

          {adjustments.length > 0 && (
            <>
              <h4 style={{ marginBottom: 6 }}>Tenglashlar tarixi</h4>
              <table className="xl-table xl-flat">
                <thead><tr><th>Sana</th><th>Turi</th><th>Kassa</th><th>Posway → sanaldi</th><th className="xl-r">Farq</th><th className="xl-grow">Izoh</th><th>Kim</th></tr></thead>
                <tbody>
                  {adjustments.map((a) => (
                    <tr key={a.id}>
                      <td>{formatDateTime(a.created_at)}</td>
                      <td>{a.kind === 'boshlangich' ? "🏁 Boshlang'ich" : '✏️ Tuzatish'}</td>
                      <td>{a.wallet ? `${walletIcon(a.wallet)} ${a.wallet_name || a.wallet}` : a.method === 'karta' ? '💳 Karta' : '💵 Naqd'}</td>
                      <td>{som(a.expected_before)} → {som(a.actual)}</td>
                      <td className="xl-r" style={{ color: a.amount >= 0 ? 'var(--green)' : 'var(--red)', fontWeight: 700 }}>{a.amount > 0 ? '+' : ''}{som(a.amount)}</td>
                      <td className="xl-grow">{a.note || '-'}</td>
                      <td>{a.created_by}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Tarix</h3>
        <table className="xl-table xl-flat">
          <thead>
            <tr>
              <th>Sana</th>
              <th className="xl-r">Kutilgan (naqd)</th>
              <th className="xl-r">Sanalgan (naqd)</th>
              <th className="xl-r">Farq</th>
              <th>Holati</th>
              <th className="xl-grow">Izoh</th>
              <th>Kim yopdi</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td>{formatDateTime(h.created_at)}</td>
                <td className="xl-r">{som(h.expected_naqd)}</td>
                <td className="xl-r">{som(h.actual_naqd)}</td>
                <td className="xl-r" style={{ color: h.difference === 0 ? 'var(--green)' : 'var(--red)', fontWeight: 700 }}>{som(h.difference)}</td>
                <td>
                  {h.difference === 0 ? (
                    <span style={{ color: 'var(--green)' }}>✅ Farqsiz</span>
                  ) : h.resolved ? (
                    <span style={{ color: 'var(--green)' }}>✅ Tushuntirilgan</span>
                  ) : (
                    <span style={{ color: 'var(--red)' }}>⚠️ Hal qilinmagan</span>
                  )}
                </td>
                <td>
                  {editingId === h.id ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        style={{ minWidth: 160 }}
                        value={editNote}
                        onChange={(e) => setEditNote(e.target.value)}
                        placeholder="Farq sababi"
                        autoFocus
                      />
                      <button type="button" className="btn" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => handleSaveNote(h.id)}>Saqlash</button>
                      <button type="button" className="btn secondary" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => setEditingId(null)}>Bekor</button>
                    </div>
                  ) : (
                    h.note || '-'
                  )}
                </td>
                <td>{h.closed_by || '-'}</td>
                <td style={{ display: 'flex', gap: 4 }}>
                  <button type="button" className="btn secondary" style={{ fontSize: 12, padding: '4px 8px' }} title="Kassa chekini chiqarish" onClick={() => printReceipt(buildCashCloseReceiptData(h))}>🖨️ Chek</button>
                  {editingId !== h.id && (
                    <button type="button" className="btn secondary" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => openEdit(h)}>Tahrirlash</button>
                  )}
                  {canDeleteClose && <button type="button" className="btn danger" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => handleDelete(h.id)}>O'chirish</button>}
                </td>
              </tr>
            ))}
            {history.length === 0 && <tr><td colSpan={8} style={{ color: 'var(--text-dim)' }}>Hali kassa yopilmagan</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
