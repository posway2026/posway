import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { parseGapKirimFull } from '../lib/gapKirim.js';
import { readTable, makeXlsx } from '../lib/xlsxLite.js';

// ---------------------------------------------------------------------
// (2026-12-20) 🎤 GAPIRIB KIRIM va 📊 EXCEL'DAN KIRIM — Posway ichida,
// Claude/ChatGPT'siz (limit ketmaydi, bepul).
//
//  - Gapirib: telefon klaviaturasidagi 🎤 bilan butun ro'yxat bir yo'la
//    aytiladi, Posway o'zi qatorlarga bo'ladi (lib/gapKirim.js).
//  - Excel: shablon yuklab olinadi yoki do'konning o'z Excel fayli
//    (.xlsx / .csv) yuklanadi — ustunlar sarlavhasidan taniladi.
// Ikkalasida ham avval ro'yxat ko'rsatiladi; «Yuborish» — kutilayotgan
// kirim(lar) bo'lib tushadi (100 tadan bo'linadi). Bu hali kirim EMAS:
// har biri odatdagidek «Tekshirish va kirim qilish» → «Saqlash».
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

const TEXT_KEY = 'posway_gapkirim_text';
const PAYS = [
  ['boshlangich', "📦 Do'konda bor yuk"],
  ['naqd', '💵 Naqd'],
  ['karta', '💳 Karta'],
  ['nasiya', '📒 Nasiya'],
  ['aralash', '🔀 Aralash'],
];
const EXAMPLE = "Moy filtri Nexia 10 dona kelish narxi 25 ming sotish narxi 35 ming kafolat 30 kun keyingi Havo filtri Cobalt 8 dona kelish narxi 40 ming sotish narxi 55 ming";

// ---------- Excel ustunlari ----------
const HEADERS = {
  nomi: ['nomi', 'nom', 'mahsulot', 'mahsulotnomi', 'nomlanishi', 'tovar', 'tovarnomi', 'наименование', 'название', 'товар', 'name'],
  mashina: ['mashina', 'mashinasi', 'model', 'avto', 'avtomobil', 'машина', 'модель'],
  turi: ['turi', 'tip', 'тип', 'type'],
  soni: ['soni', 'son', 'miqdor', 'miqdori', 'qoldiq', 'kol', 'количество', 'кол-во', 'колво', 'qty'],
  birlik: ['birlik', 'birligi', 'ed', 'единица', 'unit'],
  tan_narx: ['tannarx', 'tannarxi', 'tan', 'kelishnarxi', 'olishnarxi', 'olingannarx', 'себестоимость', 'закуп', 'закупка', 'cost'],
  sotish_narxi: ['sotishnarxi', 'sotish', 'sotuvnarxi', 'narx', 'narxi', 'цена', 'price'],
  kafolat_kun: ['kafolat', 'kafolatkun', 'гарантия'],
  brend: ['brend', 'brand', 'firma', 'бренд', 'фирма'],
  kam_qolganda: ['kamqolganda', 'kamqolgan', 'minimal', 'minimum', 'min', 'минимум'],
};
const TEMPLATE_HEAD = ['Nomi', 'Mashina', 'Turi (GM/OEM/B/U)', 'Soni', 'Birlik (dona/litr/kg/metr)', 'Tan narx', 'Sotish narxi', 'Kafolat (kun)', 'Brend', 'Kam qolganda'];
const TEMPLATE_KEYS = ['nomi', 'mashina', 'turi', 'soni', 'birlik', 'tan_narx', 'sotish_narxi', 'kafolat_kun', 'brend', 'kam_qolganda'];

function hkey(s) {
  return String(s || '').toLowerCase().replace(/[ʻʼ'`‘’]/g, '').replace(/\(.*?\)/g, '').replace(/[^a-zа-яё0-9-]/gi, '');
}
function headerMap(row) {
  const map = {};
  row.forEach((cell, i) => {
    const k = hkey(cell);
    if (!k) return;
    for (const [field, list] of Object.entries(HEADERS)) {
      if (map[field] !== undefined) continue;
      if (list.includes(k)) { map[field] = i; return; }
    }
  });
  return map;
}
function parseNum(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/so'?m|сум|sum|uzs/gi, '').replace(/[\s\u00a0]/g, '');
  if (!s) return NaN;
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
  else if (/^\d{1,3}(\.\d{3}){2,}$/.test(s)) s = s.replace(/\./g, '');
  else s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}
const UNITS = { dona: 'dona', ta: 'dona', шт: 'dona', sht: 'dona', kg: 'kg', кг: 'kg', gramm: 'gramm', gr: 'gramm', metr: 'metr', m: 'metr', м: 'metr', litr: 'litr', l: 'litr', л: 'litr' };

function rowsFromTable(table) {
  let hi = table.findIndex((r) => { const m = headerMap(r); return m.nomi !== undefined && (m.soni !== undefined || m.tan_narx !== undefined); });
  let map;
  if (hi >= 0) map = headerMap(table[hi]);
  else { hi = -1; map = Object.fromEntries(TEMPLATE_KEYS.map((k, i) => [k, i])); }
  const out = [];
  for (let r = hi + 1; r < table.length; r += 1) {
    const row = table[r] || [];
    const get = (f) => (map[f] === undefined ? '' : String(row[map[f]] ?? '').trim());
    const nomi = get('nomi');
    if (!nomi && !get('soni') && !get('tan_narx')) continue; // bo'sh qator
    const it = { nomi, soni: parseNum(get('soni')) || 0, tan_narx: parseNum(get('tan_narx')) || 0, _n: out.length + 1, _src: `Excel ${r + 1}-qator`, _errors: [] };
    const sale = parseNum(get('sotish_narxi'));
    if (sale > 0) it.sotish_narxi = sale;
    const unit = UNITS[get('birlik').toLowerCase()];
    if (unit) it.birlik = unit;
    if (get('mashina')) it.mashina = get('mashina');
    if (get('turi')) it.turi = get('turi');
    if (get('brend')) it.brend = get('brend');
    const kaf = parseNum(get('kafolat_kun'));
    if (Number.isFinite(kaf) && get('kafolat_kun') !== '') it.kafolat_kun = Math.round(kaf);
    const minq = parseNum(get('kam_qolganda'));
    if (Number.isFinite(minq) && get('kam_qolganda') !== '') it.kam_qolganda = minq;
    out.push(it);
  }
  return { rows: out, headerFound: hi >= 0 };
}

function downloadTemplate() {
  const blob = makeXlsx([
    TEMPLATE_HEAD,
    ['Moy filtri Nexia', 'Nexia', 'GM', 10, 'dona', 25000, 35000, 30, '', 2],
    ['Antifriz qizil', '', 'OEM XITOY', 5, 'litr', 20000, '', '', '', 1],
  ], [34, 14, 14, 8, 12, 12, 13, 12, 12, 13]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'Posway kirim shabloni.xlsx';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// (2026-12-21) Jadvalda tahrirlanadigan qator — hamma maydon matn ko'rinishida.
let KEY = 0;
const EDIT_FIELDS = ['nomi', 'mashina', 'turi', 'soni', 'birlik', 'tan_narx', 'sotish_narxi', 'kafolat_kun', 'kam_qolganda', 'brend'];
function toEdit(r) {
  const e = { _key: (KEY += 1), _src: r._src || '', _errors: r._errors || [], _warns: r._warns || [] };
  for (const f of EDIT_FIELDS) e[f] = r[f] === undefined || r[f] === null || (typeof r[f] === 'number' && r[f] === 0 && f !== 'kafolat_kun') ? '' : String(r[f]);
  if (!e.birlik) e.birlik = 'dona';
  return e;
}
function emptyRow() { return toEdit({ birlik: 'dona' }); }

function apiRow(r) {
  const out = { nomi: r.nomi.trim(), soni: parseNum(r.soni) || 0, tan_narx: parseNum(r.tan_narx) || 0, birlik: r.birlik || 'dona' };
  const sale = parseNum(r.sotish_narxi);
  if (sale > 0) out.sotish_narxi = sale;
  if (r.mashina.trim()) out.mashina = r.mashina.trim();
  if (r.turi.trim()) out.turi = r.turi.trim();
  if (r.brend.trim()) out.brend = r.brend.trim();
  const kaf = parseNum(r.kafolat_kun);
  if (r.kafolat_kun !== '' && Number.isFinite(kaf)) out.kafolat_kun = Math.round(kaf);
  const min = parseNum(r.kam_qolganda);
  if (r.kam_qolganda !== '' && Number.isFinite(min)) out.kam_qolganda = min;
  return out;
}
const isBlank = (r) => !r.nomi.trim() && !r.soni && !r.tan_narx;


export default function KirimImport({ mode, onClose, onDone }) {
  const [pay, setPay] = useState('boshlangich');
  const [supplier, setSupplier] = useState('');
  const [phone, setPhone] = useState('');
  const [mix, setMix] = useState({ naqd: '', karta: '', nasiya: '' });
  const [suppliers, setSuppliers] = useState([]);
  const [text, setText] = useState(() => { try { return localStorage.getItem(TEXT_KEY) || ''; } catch { return ''; } });
  const [rows, setRows] = useState(null); // tahrirlanadigan jadval
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const fileRef = useRef(null);
  const seq = useRef(0);

  useEffect(() => {
    api.listSupplierDebts().then((d) => {
      const list = Array.isArray(d) ? d : (d?.suppliers || d?.rows || []);
      setSuppliers(list.map((x) => x.supplier_name).filter(Boolean));
    }).catch(() => {});
  }, []);
  useEffect(() => { if (mode === 'gap') { try { localStorage.setItem(TEXT_KEY, text); } catch { /* */ } } }, [text, mode]);

  const head = () => ({
    tolov: pay,
    taminotchi: pay === 'boshlangich' ? '' : supplier.trim(),
    taminotchi_telefon: pay === 'boshlangich' ? '' : phone.trim(),
    ...(pay === 'aralash' ? { naqd_summa: mix.naqd, karta_summa: mix.karta, nasiya_summa: mix.nasiya } : {}),
  });
  const liveRows = (rows || []).filter((r) => !isBlank(r));

  // Jadval yoki sozlama o'zgarsa — Posway bilan qayta solishtiriladi (biroz kutib).
  useEffect(() => {
    if (!rows) { setPreview(null); return undefined; }
    const list = liveRows;
    if (!list.length) { setPreview(null); return undefined; }
    const my = (seq.current += 1);
    setChecking(true);
    const t = setTimeout(async () => {
      try {
        const pv = await api.previewImportKirim({ ...head(), mahsulotlar: list.map(apiRow) });
        if (my === seq.current) { setPreview(pv); setErr(''); }
      } catch (e) {
        if (my === seq.current) setErr(e.message || 'Xatolik');
      } finally {
        if (my === seq.current) setChecking(false);
      }
    }, 450);
    return () => clearTimeout(t);
  }, [rows, pay, supplier, phone, mix]); // eslint-disable-line react-hooks/exhaustive-deps

  function applyHead(h) {
    const bits = [];
    if (h.tolov) { setPay(h.tolov); bits.push(PAYS.find((p) => p[0] === h.tolov)?.[1] || h.tolov); }
    if (h.taminotchi) { setSupplier(h.taminotchi); bits.push(`ta'minotchi: ${h.taminotchi}`); }
    setNote(bits.length ? `Gapingizdan olindi: ${bits.join(', ')} — kerak bo'lsa tepada o'zgartiring.` : '');
  }

  function showFromText() {
    const { head: h, rows: list } = parseGapKirimFull(text);
    applyHead(h);
    if (!list.length) { setErr("Matndan mahsulot topilmadi"); setRows(null); return; }
    setErr('');
    setRows(list.map(toEdit));
  }

  async function onFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setErr('');
    setFileName(f.name);
    try {
      const table = await readTable(await f.arrayBuffer(), f.name);
      const { rows: list, headerFound } = rowsFromTable(table);
      setRows(list.map(toEdit));
      setNote(headerFound ? '' : "Sarlavha qatori topilmadi — ustunlar shablon tartibida deb olindi (Nomi, Mashina, Turi, Soni, Birlik, Tan narx, Sotish narxi...)");
    } catch (ex) {
      setRows(null);
      setErr(ex.message || "Faylni o'qib bo'lmadi");
    }
  }

  function setCell(key, field, value) {
    setRows((rs) => rs.map((r) => (r._key === key ? { ...r, [field]: value, _errors: [], ...(field === 'soni' ? { _warns: [] } : {}) } : r)));
  }
  function delRow(key) { setRows((rs) => rs.filter((r) => r._key !== key)); }
  function addRow() { setRows((rs) => [...(rs || []), emptyRow()]); }

  async function send() {
    if (!liveRows.length || !preview) return;
    setBusy(true);
    setErr('');
    try {
      const r = await api.importKirim({ ...head(), manba: mode === 'gap' ? '🎤 Gapirib kirim' : `📊 Excel${fileName ? ` (${fileName})` : ''}`, mahsulotlar: liveRows.map(apiRow) });
      setText('');
      if (mode === 'gap') { try { localStorage.removeItem(TEXT_KEY); } catch { /* */ } }
      // Shu qurilmaning o'zi yubordi — «yangi kirim» xabari formani to'sib chiqmasin.
      window.__poswayOwnKirims = [...(window.__poswayOwnKirims || []), ...(r.ids || []).map(Number)];
      window.dispatchEvent(new Event('posway-pendingkirims-changed'));
      onDone?.(r);
    } catch (e) {
      setErr(e.message || 'Xatolik');
      if (e.data?.preview) setPreview(e.data.preview);
    } finally {
      setBusy(false);
    }
  }

  // Ko'rinish: preview qatorlari liveRows bilan bir xil tartibda.
  const pvByKey = useMemo(() => {
    const m = new Map();
    if (preview) liveRows.forEach((r, i) => { if (preview.items[i]) m.set(r._key, preview.items[i]); });
    return m;
  }, [preview, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const localErr = (r) => r._errors || [];
  const badCount = preview ? liveRows.filter((r) => localErr(r).length || (pvByKey.get(r._key)?.errors || []).length).length : 0;
  const blocked = !preview || checking || preview.general.length > 0 || badCount > 0;
  const sup = preview?.supplier;
  const mixTotal = preview ? preview.total : 0;

  const numCell = (r, f, ph) => (
    <input className="kimp-in num" inputMode="decimal" value={r[f]} placeholder={ph} onFocus={(e) => e.target.select()} onChange={(e) => setCell(r._key, f, e.target.value)} />
  );

  return (
    <div className="modal-overlay" onClick={() => !busy && onClose()}>
      <div className="modal modal--wide kimp-modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>{mode === 'gap' ? '🎤 Gapirib kirim' : "📊 Excel'dan kirim"}</h3>

        <div className="kimp-pay">
          {PAYS.map(([k, label]) => (
            <button key={k} type="button" className={`btn ${pay === k ? '' : 'secondary'}`} onClick={() => setPay(k)}>{label}</button>
          ))}
        </div>
        {pay !== 'boshlangich' && (
          <div className="kimp-sup">
            <input list="kimp-suppliers" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Ta'minotchi (kimdan)" />
            <datalist id="kimp-suppliers">{suppliers.map((x) => <option key={x} value={x} />)}</datalist>
            <input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Telefoni (yangi bo'lsa)" />
          </div>
        )}
        {pay === 'aralash' && (
          <div className="kimp-mix">
            {[['naqd', '💵 Naqd'], ['karta', '💳 Karta'], ['nasiya', '📒 Nasiya']].map(([k, l]) => (
              <label key={k}>{l}<input inputMode="decimal" value={mix[k]} onChange={(e) => setMix((m) => ({ ...m, [k]: e.target.value }))} placeholder="0" /></label>
            ))}
            <div className="kimp-dim">Jami: <b>{money(mixTotal)}</b>. Bittasini bo'sh qoldirsangiz — qolgani o'zi hisoblanadi.{preview?.payment ? ` Hozir: naqd ${money(preview.payment.naqd)}, karta ${money(preview.payment.karta)}, nasiya ${money(preview.payment.nasiya)}.` : ''}</div>
          </div>
        )}

        {mode === 'gap' ? (
          <>
            {/* (2026-12-21) Aytish tartibi — har mahsulot bir xil ketma-ketlikda. */}
            <div className="kimp-order">
              <b>Shu tartibda ayting:</b>
              <ol>
                <li>Nomi, mashinasi</li><li>Soni</li><li>Kelish narxi</li><li>Sotish narxi</li><li>Kafolat</li><li>«Keyingi»</li>
              </ol>
              <div className="kimp-ex">«Moy filtri Nexia, 10 dona, kelish narxi 25 ming, sotish narxi 35 ming, kafolat 30 kun, keyingi...»</div>
            </div>
            <textarea className={`kimp-text ${rows ? 'is-small' : ''}`} value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} rows={rows ? 3 : 7} />
            <div className="kimp-actions">
              <button type="button" className="btn" disabled={busy || !text.trim()} onClick={() => { if (!rows || window.confirm("Jadvaldagi tuzatishlar o'chib, matndan qaytadan tuzilsinmi?")) showFromText(); }}>{rows ? "🔁 Matndan qayta tuzish" : "🔍 Jadvalga o'tkazish"}</button>
              {text && <button type="button" className="btn secondary" onClick={() => { if (window.confirm('Yozilgan matn o\'chirilsinmi?')) { setText(''); setRows(null); setNote(''); } }}>🗑 Tozalash</button>}
            </div>
          </>
        ) : (
          <>
            <div className="kimp-hint">
              Do'koningizdagi Excel faylini (.xlsx yoki .csv) yuklang — <b>Nomi, Soni, Tan narx</b> ustunlari bo'lsa yetadi
              (Mashina, Turi, Birlik, Sotish narxi, Kafolat, Brend — ixtiyoriy). Fayl yo'q bo'lsa — shablonni yuklab, to'ldiring. Keyin jadvalda tuzatish mumkin.
            </div>
            <div className="kimp-actions">
              <button type="button" className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>📂 Faylni tanlash</button>
              <button type="button" className="btn secondary" onClick={downloadTemplate}>⬇️ Shablon (.xlsx)</button>
              {fileName && <span style={{ alignSelf: 'center', fontWeight: 700 }}>📄 {fileName}</span>}
              <input ref={fileRef} type="file" accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" style={{ display: 'none' }} onChange={onFile} />
            </div>
          </>
        )}

        {note && <div className="kimp-note-box">ℹ️ {note}</div>}
        {err && <div className="kimp-err">⚠️ {err}</div>}

        {rows && (
          <>
            <div className="kimp-sum">
              <b>{liveRows.length}</b> xil{preview ? <> · jami <b>{money(preview.total)}</b></> : null}
              {checking && <span className="kimp-dim"> · ⏳ tekshirilmoqda...</span>}
              {preview && preview.parts > 1 && <> · <b>{preview.parts}</b> ta kutilayotgan kirimga bo'linadi (100 tadan)</>}
              {pay !== 'boshlangich' && sup && sup.name && (
                <> · ta'minotchi: {sup.status === 'bor' ? `✅ ${sup.name}` : sup.status === 'yangi' ? `🆕 ${sup.name} (yangi)` : sup.status === 'aniqlash' ? `❓ ${sup.name} — o'xshashi: ${sup.candidates.map((c) => c.name).join(', ')}` : '—'}</>
              )}
              {badCount > 0 && <span className="kimp-bad"> · ❌ {badCount} ta qatorda xato (qizil)</span>}
              {preview && preview.unresolved_count > 0 && <span className="kimp-warn"> · ❓ {preview.unresolved_count} tasi o'xshash mahsulot (kirim formasida tanlanadi)</span>}
            </div>
            {preview && preview.general.map((g) => <div key={g} className="kimp-err">⚠️ {g}</div>)}

            <div className="kimp-grid">
              <div className="kimp-r kimp-head">
                <span>#</span><span>Nomi</span><span>Mashina</span><span>Turi</span><span>Soni</span><span>Birlik</span><span>Tan narx</span><span>Sotish narxi</span><span>Kafolat, kun</span><span>Kam qolganda</span><span />
              </div>
              {rows.map((r, idx) => {
                const pv = pvByKey.get(r._key);
                const errs = [...localErr(r), ...(pv?.errors || [])];
                const warns = [...(r._warns || []), ...(pv?.warnings || [])];
                return (
                  <div key={r._key} className={`kimp-r ${errs.length ? 'is-bad' : (warns.length || pv?.status === 'aniqlash') ? 'is-warn' : ''}`}>
                    <span className="kimp-no">{idx + 1}</span>
                    <label className="kimp-c kimp-name"><i>Nomi</i><input className="kimp-in" value={r.nomi} placeholder="Mahsulot nomi" onChange={(e) => setCell(r._key, 'nomi', e.target.value)} /></label>
                    <label className="kimp-c"><i>Mashina</i><input className="kimp-in" value={r.mashina} placeholder="—" onChange={(e) => setCell(r._key, 'mashina', e.target.value)} /></label>
                    <label className="kimp-c"><i>Turi</i>
                      <select className="kimp-in" value={r.turi} onChange={(e) => setCell(r._key, 'turi', e.target.value)}>
                        <option value="">—</option><option value="GM">GM</option><option value="OEM XITOY">OEM XITOY</option><option value="B/U">B/U</option>
                        {r.turi && !['GM', 'OEM XITOY', 'B/U'].includes(r.turi) && <option value={r.turi}>{r.turi}</option>}
                      </select>
                    </label>
                    <label className="kimp-c"><i>Soni</i>{numCell(r, 'soni', '0')}</label>
                    <label className="kimp-c"><i>Birlik</i>
                      <select className="kimp-in" value={r.birlik} onChange={(e) => setCell(r._key, 'birlik', e.target.value)}>
                        {['dona', 'litr', 'kg', 'gramm', 'metr'].map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
                    </label>
                    <label className="kimp-c"><i>Tan narx</i>{numCell(r, 'tan_narx', '0')}</label>
                    <label className="kimp-c"><i>Sotish narxi</i>{numCell(r, 'sotish_narxi', pv?.sale_price_auto != null ? `${Math.round(pv.sale_price).toLocaleString('uz-UZ')} (+${pv.sale_price_auto}%)` : 'jadvaldan')}</label>
                    <label className="kimp-c"><i>Kafolat, kun</i>{numCell(r, 'kafolat_kun', '1')}</label>
                    <label className="kimp-c"><i>Kam qolganda</i>{numCell(r, 'kam_qolganda', '2')}</label>
                    <button type="button" className="kimp-del" title="Qatorni o'chirish" onClick={() => delRow(r._key)}>✕</button>
                    <div className="kimp-info">
                      {pv ? (pv.status === 'bor' ? <span className="pk-tag bor">Posway'da bor: {pv.product_name}</span>
                        : pv.status === 'yangi' ? <span className="pk-tag yangi">yangi mahsulot</span>
                          : <span className="pk-tag aniqlash">o'xshashi bor: {pv.candidates.slice(0, 3).join(', ')}</span>) : null}
                      {errs.map((x) => <span key={x} className="kimp-bad"> ❌ {x}</span>)}
                      {warns.map((x) => <span key={x} className="kimp-warn"> ⚠️ {x}</span>)}
                      {mode === 'gap' && r._src ? <span className="kimp-dim kimp-src"> «{r._src}»</span> : null}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="kimp-actions"><button type="button" className="btn secondary" onClick={addRow}>➕ Qator qo'shish</button></div>
          </>
        )}

        <div className="modal-actions kimp-footer">
          <button type="button" className="btn secondary" disabled={busy} onClick={onClose}>Yopish</button>
          {rows && (
            <button type="button" className="btn" disabled={busy || blocked} onClick={send}>
              {busy ? '⏳ Yuborilmoqda...' : checking ? '⏳ Tekshirilmoqda...' : blocked ? "❌ Avval qizil joylarni to'g'rilang" : `➡️ Kirim oynasiga o'tish${preview.parts > 1 ? ` (${preview.parts} qism)` : ''}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
