import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { parseGapKirim } from '../lib/gapKirim.js';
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
];
const EXAMPLE = "Moy filtri Nexia 10 dona 25 ming 35 ming\nHavo filtri Cobalt 8 ta 40 ming 55 ming\nAkkumulyator 60Ah 2 dona 700 ming 900 ming kafolat 6 oy";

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
};
const TEMPLATE_HEAD = ['Nomi', 'Mashina', 'Turi (GM/OEM/B/U)', 'Soni', 'Birlik (dona/litr/kg/metr)', 'Tan narx', 'Sotish narxi', 'Kafolat (kun)', 'Brend'];
const TEMPLATE_KEYS = ['nomi', 'mashina', 'turi', 'soni', 'birlik', 'tan_narx', 'sotish_narxi', 'kafolat_kun', 'brend'];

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
    out.push(it);
  }
  return { rows: out, headerFound: hi >= 0 };
}

function downloadTemplate() {
  const blob = makeXlsx([
    TEMPLATE_HEAD,
    ['Moy filtri Nexia', 'Nexia', 'GM', 10, 'dona', 25000, 35000, 30, ''],
    ['Antifriz qizil', '', 'OEM', 5, 'litr', 20000, '', '', ''],
  ], [34, 14, 14, 8, 12, 12, 13, 12, 12]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'Posway kirim shabloni.xlsx';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function apiRow(r) {
  const { _n, _src, _errors, ...rest } = r;
  return rest;
}

export default function KirimImport({ mode, onClose, onDone }) {
  const [pay, setPay] = useState('boshlangich');
  const [supplier, setSupplier] = useState('');
  const [phone, setPhone] = useState('');
  const [suppliers, setSuppliers] = useState([]);
  const [text, setText] = useState(() => { try { return localStorage.getItem(TEXT_KEY) || ''; } catch { return ''; } });
  const [rows, setRows] = useState(null); // parse natijasi
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    api.listSupplierDebts().then((d) => {
      const list = Array.isArray(d) ? d : (d?.suppliers || d?.rows || []);
      setSuppliers(list.map((x) => x.supplier_name).filter(Boolean));
    }).catch(() => {});
  }, []);
  useEffect(() => { if (mode === 'gap') { try { localStorage.setItem(TEXT_KEY, text); } catch { /* */ } } }, [text, mode]);
  // Sozlama o'zgarsa — eski ko'rinish eskiradi.
  useEffect(() => { setPreview(null); }, [pay, supplier, phone, text]);

  const head = () => ({ tolov: pay, taminotchi: pay === 'boshlangich' ? '' : supplier.trim(), taminotchi_telefon: pay === 'boshlangich' ? '' : phone.trim() });

  async function runPreview(list) {
    setErr('');
    if (!list.length) { setErr("Ro'yxat bo'sh — hech narsa topilmadi"); return; }
    if (pay !== 'boshlangich' && !supplier.trim()) { setErr("Ta'minotchini yozing (kimdan keldi)"); return; }
    setBusy(true);
    try {
      setPreview(await api.previewImportKirim({ ...head(), mahsulotlar: list.map(apiRow) }));
    } catch (e) {
      setErr(e.message || 'Xatolik');
    } finally {
      setBusy(false);
    }
  }

  function showFromText() {
    const list = parseGapKirim(text);
    setRows(list);
    runPreview(list);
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
      setRows(list);
      if (!headerFound) setErr("Sarlavha qatori topilmadi — ustunlar shablon tartibida deb olindi (Nomi, Mashina, Turi, Soni, Birlik, Tan narx, Sotish narxi...)");
      runPreview(list);
    } catch (ex) {
      setRows(null);
      setErr(ex.message || "Faylni o'qib bo'lmadi");
    }
  }

  async function send() {
    if (!rows || !preview) return;
    setBusy(true);
    setErr('');
    try {
      const r = await api.importKirim({ ...head(), manba: mode === 'gap' ? '🎤 Gapirib kirim' : `📊 Excel${fileName ? ` (${fileName})` : ''}`, mahsulotlar: rows.map(apiRow) });
      if (mode === 'gap') { try { localStorage.removeItem(TEXT_KEY); } catch { /* */ } }
      window.dispatchEvent(new Event('posway-pendingkirims-changed'));
      onDone?.(r);
    } catch (e) {
      setErr(e.message || 'Xatolik');
      if (e.data?.preview) setPreview(e.data.preview);
    } finally {
      setBusy(false);
    }
  }

  const srcByN = useMemo(() => new Map((rows || []).map((r) => [r._n, r])), [rows]);
  const blocked = !preview || preview.general.length > 0 || preview.error_count > 0;
  const sup = preview?.supplier;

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
            <input list="kimp-suppliers" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Ta'minotchi — kimdan keldi (masalan: Aziz aka)" />
            <datalist id="kimp-suppliers">{suppliers.map((s) => <option key={s} value={s} />)}</datalist>
            <input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Telefoni (yangi bo'lsa)" />
          </div>
        )}

        {mode === 'gap' ? (
          <>
            <div className="kimp-hint">
              Klaviaturadagi <b>🎤</b> ni bosib gapiring. Har bir mahsulot: <b>nomi (mashina) → soni dona → tan narx → sotish narxi</b>.
              Mahsulotlar orasida <b>«keyingi»</b> deng yoki yangi qatorga o'ting. Sotish narxi aytilmasa — foiz jadvalidan hisoblanadi.
              Ixtiyoriy: <b>GM / OEM / xitoy / ishlatilgan</b>, <b>kafolat 3 oy</b>.
            </div>
            <textarea className={`kimp-text ${preview ? 'is-small' : ''}`} value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} rows={8} />
            <div className="kimp-actions">
              <button type="button" className="btn" disabled={busy || !text.trim()} onClick={showFromText}>{busy ? '⏳...' : "🔍 Ro'yxatni ko'rish"}</button>
              {text && <button type="button" className="btn secondary" onClick={() => { if (window.confirm('Yozilgan matn o\'chirilsinmi?')) { setText(''); setRows(null); } }}>🗑 Tozalash</button>}
            </div>
          </>
        ) : (
          <>
            <div className="kimp-hint">
              Do'koningizdagi Excel faylini (.xlsx yoki .csv) yuklang — <b>Nomi, Soni, Tan narx</b> ustunlari bo'lsa yetadi
              (Mashina, Turi, Birlik, Sotish narxi, Kafolat, Brend — ixtiyoriy). Fayl yo'q bo'lsa — shablonni yuklab, to'ldiring.
            </div>
            <div className="kimp-actions">
              <button type="button" className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>📂 Faylni tanlash</button>
              <button type="button" className="btn secondary" onClick={downloadTemplate}>⬇️ Shablon (.xlsx)</button>
              {fileName && <span style={{ alignSelf: 'center', fontWeight: 700 }}>📄 {fileName}</span>}
              <input ref={fileRef} type="file" accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" style={{ display: 'none' }} onChange={onFile} />
            </div>
          </>
        )}

        {err && <div className="kimp-err">⚠️ {err}</div>}

        {preview && (
          <>
            <div className="kimp-sum">
              <b>{preview.items.length}</b> xil · jami <b>{money(preview.total)}</b>
              {preview.parts > 1 && <> · <b>{preview.parts}</b> ta kutilayotgan kirimga bo'linadi (100 tadan)</>}
              {pay !== 'boshlangich' && sup && (
                <> · ta'minotchi: {sup.status === 'bor' ? `✅ ${sup.name}` : sup.status === 'yangi' ? `🆕 ${sup.name} (yangi)` : sup.status === 'aniqlash' ? `❓ ${sup.name} — o'xshashi: ${sup.candidates.map((c) => c.name).join(', ')}` : '—'}</>
              )}
              {preview.error_count > 0 && <span className="kimp-bad"> · ❌ {preview.error_count} ta qatorda xato</span>}
              {preview.unresolved_count > 0 && <span className="kimp-warn"> · ❓ {preview.unresolved_count} tasi o'xshash mahsulot (kirim formasida tanlanadi)</span>}
              {preview.warning_count > 0 && <span className="kimp-warn"> · ⚠️ {preview.warning_count} tasini tekshiring</span>}
            </div>
            {preview.general.map((g) => <div key={g} className="kimp-err">⚠️ {g}</div>)}
            <div className="kimp-table-wrap">
              <table className="xl-table kimp-table">
                <thead>
                  <tr><th>#</th><th>Mahsulot</th><th>Posway'da</th><th>Soni</th><th>Tan narx</th><th>Sotish</th><th>Izoh</th></tr>
                </thead>
                <tbody>
                  {preview.items.map((it) => {
                    const src = srcByN.get(it.n);
                    const errs = [...(src?._errors || []), ...it.errors];
                    return (
                      <tr key={it.n} className={errs.length ? 'is-bad' : (it.warnings.length || it.status === 'aniqlash') ? 'is-warn' : ''}>
                        <td data-label="#">{it.n}</td>
                        <td data-label="Mahsulot">
                          <b>{it.said_name || '—'}</b>
                          {it.car_models && !String(it.said_name).toLowerCase().includes(String(it.car_models).toLowerCase()) ? <span className="kimp-dim"> · {it.car_models}</span> : null}
                          {mode === 'gap' && src?._src ? <span className="kimp-dim kimp-src" title={src._src}>«{src._src}»</span> : null}
                        </td>
                        <td data-label="Posway'da">
                          {it.status === 'bor' ? <span className="pk-tag bor">bor: {it.product_name}</span>
                            : it.status === 'yangi' ? <span className="pk-tag yangi">yangi</span>
                              : <span className="pk-tag aniqlash" title={it.candidates.join(', ')}>o'xshashi bor: {it.candidates.slice(0, 2).join(', ')}{it.candidates.length > 2 ? '…' : ''}</span>}
                        </td>
                        <td data-label="Soni">{it.quantity || '—'} {it.unit}</td>
                        <td data-label="Tan narx">{it.unit_cost ? money(it.unit_cost) : '—'}</td>
                        <td data-label="Sotish">{it.sale_price ? money(it.sale_price) : '—'}{it.sale_price_auto != null ? <span className="kimp-dim"> (+{it.sale_price_auto}%)</span> : null}</td>
                        <td data-label="Izoh" className="kimp-note">{[...errs.map((x) => `❌ ${x}`), ...it.warnings.map((x) => `⚠️ ${x}`)].join(' · ')}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="modal-actions kimp-footer">
          <button type="button" className="btn secondary" disabled={busy} onClick={onClose}>Yopish</button>
          {preview && (
            <button type="button" className="btn" disabled={busy || blocked} onClick={send}>
              {busy ? '⏳ Yuborilmoqda...' : blocked ? (mode === 'gap' ? "❌ Avval xatolarni to'g'rilang (matnda)" : "❌ Avval xatolarni to'g'rilang (Excel'da)") : `📥 Kutilayotgan kirimga yuborish${preview.parts > 1 ? ` (${preview.parts} qism)` : ''}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
