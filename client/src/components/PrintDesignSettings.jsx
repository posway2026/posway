import ScriptPicker from './ScriptPicker.jsx';
import { loadTil } from '../lib/til.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import {
  LABEL_ELEMENTS,
  LABEL_NUDGE_ELEMENTS,
  LABEL_CODE_TYPES,
  DEFAULT_LABEL_DESIGN,
  DEFAULT_RECEIPT_DESIGN,
  MAX_ADS,
  RECEIPT_SIZE_PARTS,
  WEEKDAYS,
  newAd,
  isAdActiveOn,
  setPrintDesignCache,
  ensurePrintDesign,
  isAdLocked,
} from '../lib/printDesign.js';
import {
  buildLabelHtml,
  labelBarcodeSvg,
  buildReceiptHtml,
  receiptBarcodeSvg,
  preloadReceiptQrs,
  LABEL_SIZE_MM,
  RECEIPT_PAPER_WIDTH_MM,
  printLabelsBatch,
  makeCostCode,
  printReceipt,
} from '../lib/receipt.js';
import { setGuard, clearGuard } from '../lib/unsavedGuard.js';

// ---------------------------------------------------------------------
// (2026-12-09) SOZLAMALAR → Etiketka dizayni / Chek dizayni / Reklamalar /
// Aksiyalar. `section` — qaysi bo'lim ko'rsatiladi. O'ng tomonda JONLI
// ko'rinish — chop etiladigan HTML'ning o'zi.
// ---------------------------------------------------------------------

// (2026-12-18) Ikkinchi namuna — nomi ikki qatorga tushadigan mahsulot: dizayn
// uzun nomda qanday chiqishi ham shu yerda ko'rinib tursin.
const SAMPLE_LABEL_LONG = { name: "Vertex antifriz ko'k 5 kg", price: "130,000 so'm", barcode: '2000000000732', costCode: '001100FHC', costBase: { usd: false, value: 100 } };
const SAMPLE_LABEL = { name: 'Damas sharavoy', price: "50,000 so'm", barcode: '2000000000534', costCode: '00130XYE', costBase: { usd: false, value: 30 } };

// (2026-12-10) Yashirin kod qolipi uchun belgilar (tugma bosilsa qolipga qo'shiladi).
const COST_TOKENS = [
  { tok: '{N}', hint: 'tannarx (20 000 → 20)' },
  { tok: '{NT}', hint: 'teskari (20 → 02)' },
  { tok: '{NH}', hint: 'raqamlar orasida harf (2K0)' },
  { tok: '{H}', hint: '1 ta harf' },
  { tok: '{HHH}', hint: '3 ta harf' },
];

function CostTemplateInput({ label, value, onChange, base }) {
  const example = makeCostCode(base, { costCodeTemplate: value, costCodeTemplateUsd: value });
  const valid = /\{(N|NT|NH)\}/.test(String(value || '').toUpperCase());
  return (
    <div className="form-row">
      <label>{label}</label>
      <input value={value} maxLength={30} onChange={(e) => onChange(e.target.value.toUpperCase())} style={{ fontFamily: 'monospace', fontSize: 20, letterSpacing: 1 }} />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
        {COST_TOKENS.map((t) => (
          <button key={t.tok} type="button" className="btn secondary" style={{ padding: '4px 10px', minHeight: 0 }} title={t.hint} onClick={() => onChange(`${value || ''}${t.tok}`)}>+ {t.tok}</button>
        ))}
        <button type="button" className="btn secondary" style={{ padding: '4px 10px', minHeight: 0 }} onClick={() => onChange('')}>✕ Tozalash</button>
      </div>
      <div style={{ marginTop: 6, fontWeight: 800, color: valid ? 'var(--green)' : 'var(--red)' }}>
        {valid ? <>Misol: <span style={{ fontFamily: 'monospace', fontSize: 18 }}>{example}</span> (har chop etishda harflar yangidan)</> : "⚠️ Qolipda tannarx belgisi ({N}, {NT} yoki {NH}) bo'lishi shart"}
      </div>
    </div>
  );
}
const SAMPLE_RECEIPT = {
  kind: 'sale',
  isSample: true,
  title: 'Chek #125',
  titleDate: '09.12.2026, 21:40:12',
  subtitleLines: ['Mijoz: Ali', 'Sotuvchi: SHERZOD'],
  columns: ['Mahsulot', 'Miqdor', 'Summa'],
  rows: [
    ['Damas sharavoy', '2 dona', "100,000 so'm"],
    ['Moy filtr', '1 dona', "30,000 so'm"],
  ],
  rowBrands: ['Premium Glass', ''],
  rowNotes: ['Kafolat: 7 kun / Гарантия: 7 дней', null],
  totals: [
    { label: 'Oraliq summa', value: "130,000 so'm" },
    { label: 'Jami', value: "130,000 so'm", bold: true },
    { label: "Naqd to'langan", value: "130,000 so'm" },
  ],
  barcode: '990000000125',
};

const POS_OPTIONS = [
  { value: 'bottom-right', label: "Pastda o'ngda" },
  { value: 'bottom-left', label: 'Pastda chapda' },
  { value: 'top-right', label: "Tepada o'ngda" },
  { value: 'top-left', label: 'Tepada chapda' },
];

// Rasmni chek eniga (576 nuqta) kichraytirib, PNG qilib oladi.
function readImage(file, maxW = 576) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Rasmni o'qib bo'lmadi"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Rasm formati noto'g'ri"));
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/png'));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function Num({ label, value, onChange, min, max, step = 1, unit = '' }) {
  return (
    <div className="form-row" style={{ marginBottom: 10 }}>
      <label>
        {label}: <b>{value}{unit}</b>
      </label>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button type="button" className="btn secondary" style={{ minWidth: 48 }} onClick={() => onChange(Math.max(min, Math.round((value - step) * 10) / 10))}>−</button>
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ flex: 1 }} />
        <button type="button" className="btn secondary" style={{ minWidth: 48 }} onClick={() => onChange(Math.min(max, Math.round((value + step) * 10) / 10))}>+</button>
      </div>
    </div>
  );
}

function Check({ label, checked, onChange }) {
  return (
    <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontWeight: 700, margin: '6px 0 10px', cursor: 'pointer' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ width: 24, height: 24 }} />
      {label}
    </label>
  );
}

function fmtDay(v) {
  if (!v) return '';
  const [y, m, d] = v.split('-');
  return `${d}.${m}.${y}`;
}

function scheduleText(a) {
  const parts = [];
  if (a.dateFrom || a.dateTo) parts.push(`${a.dateFrom ? fmtDay(a.dateFrom) : '…'} – ${a.dateTo ? fmtDay(a.dateTo) : '…'}`);
  if (a.weekdays?.length) parts.push(WEEKDAYS.filter((w) => a.weekdays.includes(w.d)).map((w) => w.label).join(', '));
  return parts.length ? parts.join(' • ') : 'Har kuni';
}

// Bitta reklama/aksiya — yopiq satr, bosilsa tahrirlash ochiladi.
function AdItem({ ad, kind, count, open, onToggle, onChange, onRemove, onImage }) {
  const today = isAdActiveOn(ad);
  const set = (patch) => onChange({ ...ad, ...patch });
  const toggleDay = (d) => set({ weekdays: ad.weekdays.includes(d) ? ad.weekdays.filter((x) => x !== d) : [...ad.weekdays, d] });
  return (
    <div style={{ border: '2px solid var(--border, #d6dbe6)', borderRadius: 10, marginBottom: 10, background: open ? 'rgba(0,51,160,0.04)' : 'transparent' }}>
      <div onClick={onToggle} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', cursor: 'pointer', flexWrap: 'wrap' }}>
        <input
          type="checkbox"
          checked={ad.enabled}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => set({ enabled: e.target.checked })}
          style={{ width: 26, height: 26 }}
          title="Yoqish / o'chirish"
        />
        <div style={{ flex: 1, minWidth: 160 }}>
          <div style={{ fontWeight: 800 }}>{ad.name || (kind === 'promo' ? 'Nomsiz aksiya' : 'Nomsiz reklama')}</div>
          <div style={{ fontSize: 12 }}>{scheduleText(ad)}</div>
        </div>
        <span className={`badge ${today ? 'green' : ad.enabled ? 'orange' : 'red'}`}>{today ? '✅ Bugun chiqadi' : ad.enabled ? '⏸ Bugun chiqmaydi' : "O'chirilgan"}</span>
        <span style={{ fontSize: 13, fontWeight: 700, minWidth: 110, textAlign: 'right' }}>🧾 {count || 0} ta chekda</span>
        <span style={{ fontSize: 20 }}>{open ? '▾' : '›'}</span>
      </div>
      {open && (
        <div style={{ padding: '0 12px 12px' }}>
          <div className="form-row">
            <label>Nomi (o'zingiz uchun)</label>
            <input value={ad.name} maxLength={40} placeholder={kind === 'promo' ? 'masalan: Dekabr chegirmasi' : 'masalan: Posway, Avto Servis'} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="form-row">
            <label>Matn</label>
            <textarea rows={3} maxLength={400} value={ad.text} onChange={(e) => set({ text: e.target.value })}
              placeholder={kind === 'promo' ? 'masalan: Dekabrda moy filtrlarga 10% chegirma!' : "masalan: «Avto Servis» — moy almashtirish, tel: ..."} />
          </div>
          {kind !== 'promo' && (
            <>
              <div className="form-row">
                <label>Rasm (logo)</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={onImage} />
                  {ad.image && <button type="button" className="btn danger" onClick={() => set({ image: null })}>Rasmni olib tashlash</button>}
                </div>
              </div>
              {ad.image && <Num label="Rasm eni" value={ad.imageWidth ?? 50} min={10} max={70} step={2} unit=" mm" onChange={(v) => set({ imageWidth: v })} />}
            </>
          )}
          <div style={{ fontWeight: 800, margin: '8px 0 4px' }}>📅 Jadval (bo'sh qoldirsangiz — har kuni)</div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <div className="form-row" style={{ flex: '1 1 160px' }}>
              <label>Qaysi kundan</label>
              <input type="date" value={ad.dateFrom} onChange={(e) => set({ dateFrom: e.target.value })} />
            </div>
            <div className="form-row" style={{ flex: '1 1 160px' }}>
              <label>Qaysi kungacha</label>
              <input type="date" value={ad.dateTo} onChange={(e) => set({ dateTo: e.target.value })} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            {WEEKDAYS.map((w) => (
              <button key={w.d} type="button" className={`btn ${ad.weekdays.includes(w.d) ? '' : 'secondary'}`} style={{ minWidth: 64 }} onClick={() => toggleDay(w.d)}>
                {w.label}
              </button>
            ))}
            {ad.weekdays.length > 0 && <button type="button" className="btn secondary" onClick={() => set({ weekdays: [] })}>Har kuni</button>}
          </div>
          <button type="button" className="btn danger" onClick={onRemove}>🗑 {kind === 'promo' ? "Aksiyani o'chirish" : "Reklamani o'chirish"}</button>
        </div>
      )}
    </div>
  );
}

export default function PrintDesignSettings({ section = 'label' }) {
  const [label, setLabel] = useState(DEFAULT_LABEL_DESIGN);
  const [receipt, setReceipt] = useState(DEFAULT_RECEIPT_DESIGN);
  const [counts, setCounts] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [labelHtml, setLabelHtml] = useState('');
  const [labelHtmlLong, setLabelHtmlLong] = useState('');
  const [receiptHtml, setReceiptHtml] = useState('');
  const [labelOverflow, setLabelOverflow] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [license, setLicense] = useState(null);
  // Saqlangan dizayn — sinov chop etishdan keyin xotiraga qaytariladi.
  const savedRef = useRef(null);
  async function testPrint(fn) {
    setPrintDesignCache({ label, receipt });
    try {
      await fn();
    } finally {
      setPrintDesignCache(savedRef.current);
    }
  }

  // Oxirgi saqlangan holat (taqqoslash uchun) — farq bo'lsa, chiqishda so'raladi.
  const snapshotRef = useRef('');
  function apply(raw) {
    savedRef.current = raw;
    const d = setPrintDesignCache(raw);
    setLabel(d.label);
    setReceipt(d.receipt);
    setCounts(d.counts || {});
    setLicense(d.license || null);
    snapshotRef.current = JSON.stringify({ label: d.label, receipt: d.receipt });
  }
  const latest = useRef({ label, receipt });
  latest.current = { label, receipt };
  const saveRef = useRef(null);
  useEffect(() => {
    const g = {
      isDirty: () => !!snapshotRef.current && JSON.stringify(latest.current) !== snapshotRef.current,
      save: () => saveRef.current(),
    };
    setGuard(g);
    return () => clearGuard(g);
  }, []);

  useEffect(() => {
    api
      .getPrintDesign()
      .then(apply)
      .catch(() => ensurePrintDesign().then(apply))
      .finally(() => setLoaded(true));
  }, []);

  const listKey = section === 'promos' ? 'promos' : 'ads';
  const list = receipt[listKey] || [];
  // Ko'rinishda qaysi reklama/aksiya chiqadi: ochiq turgani, bo'lmasa bugungi
  // faollardan birinchisi.
  const firstActive = (arr) => (arr || []).find((a) => isAdActiveOn(a)) || null;
  const previewPicks = useMemo(() => {
    const openAd = (receipt.ads || []).find((a) => a.id === openId);
    const openPromo = (receipt.promos || []).find((a) => a.id === openId);
    return { ad: openAd || firstActive(receipt.ads), promo: openPromo || firstActive(receipt.promos) };
  }, [receipt, openId]);

  useEffect(() => {
    let alive = true;
    labelBarcodeSvg(SAMPLE_LABEL, label)
      .catch(() => '')
      .then((svg) => { if (alive) setLabelHtml(buildLabelHtml(SAMPLE_LABEL, svg, label, 1)); });
    labelBarcodeSvg(SAMPLE_LABEL_LONG, label)
      .catch(() => '')
      .then((svg) => { if (alive) setLabelHtmlLong(buildLabelHtml(SAMPLE_LABEL_LONG, svg, label, 1)); });
    return () => { alive = false; };
  }, [label]);
  useEffect(() => {
    let alive = true;
    receiptBarcodeSvg(SAMPLE_RECEIPT).then(async (svg) => {
      await preloadReceiptQrs(receipt).catch(() => {});
      if (!alive) return;
      const sample = {
        ...SAMPLE_RECEIPT,
        subtitleLines: (() => {
          // Mijoz va Sotuvchi — haqiqiy chekdagidek bitta qatorda.
          const who = SAMPLE_RECEIPT.subtitleLines.filter(
            (l) => !(l.startsWith('Mijoz') && !receipt.showCustomer) && !(l.startsWith('Sotuvchi') && !receipt.showSeller)
          );
          return who.length === 2 ? [who] : who;
        })(),
      };
      setReceiptHtml(buildReceiptHtml(sample, svg, receipt, previewPicks));
    });
    return () => { alive = false; };
  }, [receipt, previewPicks, license]);

  // (2026-12-12) Reklama qulfini ochish kodi kiritildi.
  function onUnlocked(state) {
    savedRef.current = { ...(savedRef.current || {}), license: state };
    setPrintDesignCache({ ...latest.current, counts, license: state });
    setLicense(state);
  }

  const lb = (patch) => setLabel((d) => ({ ...d, ...patch }));
  const rc = (patch) => setReceipt((d) => ({ ...d, ...patch }));

  function moveEl(key, dir) {
    setLabel((d) => {
      const order = [...d.order];
      const i = order.indexOf(key);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= order.length) return d;
      [order[i], order[j]] = [order[j], order[i]];
      return { ...d, order };
    });
  }

  function nudge(key, dx, dy) {
    setLabel((d) => {
      const cur = d.offsets?.[key] || { x: 0, y: 0 };
      const clamp = (v) => Math.max(-10, Math.min(10, Math.round(v * 10) / 10));
      return { ...d, offsets: { ...d.offsets, [key]: { x: clamp(cur.x + dx), y: clamp(cur.y + dy) } } };
    });
  }

  async function pickLogo(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      rc({ logo: await readImage(file) });
    } catch (err) {
      setMsg('❌ ' + err.message);
    }
  }

  function setItem(item) {
    rc({ [listKey]: list.map((a) => (a.id === item.id ? item : a)) });
  }
  function addItem() {
    if (list.length >= MAX_ADS) return;
    const item = { ...newAd(section === 'promos' ? 'promo' : 'ad'), name: `${section === 'promos' ? 'Aksiya' : 'Reklama'} ${list.length + 1}` };
    rc({ [listKey]: [...list, item] });
    setOpenId(item.id);
  }
  function removeItem(id) {
    if (!window.confirm("O'chirilsinmi? (Saqlash bosilgandan keyin butunlay o'chadi)")) return;
    rc({ [listKey]: list.filter((a) => a.id !== id) });
  }
  async function itemImage(e, item) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setItem({ ...item, image: await readImage(file) });
    } catch (err) {
      setMsg('❌ ' + err.message);
    }
  }

  async function save() {
    setSaving(true);
    setMsg('');
    let ok = true;
    try {
      const saved = await api.savePrintDesign(latest.current);
      apply(saved);
      setMsg('✅ Saqlandi — endi hamma etiketka va cheklar shunday chiqadi');
    } catch (err) {
      setMsg('❌ ' + err.message);
      alert('Saqlab bo\'lmadi: ' + err.message);
      ok = false;
    }
    setSaving(false);
    return ok;
  }
  saveRef.current = save;

  const labelScale = 3;
  const labelPx = useMemo(() => ({ w: Math.ceil((LABEL_SIZE_MM.width / 25.4) * 96), h: Math.ceil((LABEL_SIZE_MM.height / 25.4) * 96) }), []);
  const receiptW = Math.round((RECEIPT_PAPER_WIDTH_MM / 25.4) * 96);

  if (!loaded) return <div className="card" style={{ maxWidth: 1100 }}>Yuklanmoqda...</div>;

  const saveBar = (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
      <button type="button" className="btn" onClick={save} disabled={saving}>{saving ? 'Saqlanmoqda...' : '💾 Saqlash'}</button>
      {msg && <span style={{ fontWeight: 700, color: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</span>}
    </div>
  );

  // O'ng tomondagi chek ko'rinishi — butunligicha, kulrang fonda.
  const receiptPreview = (
    // (2026-12-11) Etiketka kabi — chek o'ng tomonda qotib turadi, sozlamalar
    // aylanadi. Chek ekrandan uzun bo'lsa, o'zi ichida aylanadi.
    <div className="receipt-preview-sticky" style={{ flex: `0 0 ${receiptW + 44}px`, maxWidth: '100%', position: 'sticky', top: 10, alignSelf: 'flex-start', maxHeight: 'calc(100vh - 20px)', overflowY: 'auto', overscrollBehavior: 'contain', paddingRight: 6 }}>
      <div style={{ fontWeight: 800, marginBottom: 6 }}>Ko'rinishi (namuna chek — butunligicha):</div>
      <div style={{ background: '#9aa3b2', padding: 12, borderRadius: 10, width: receiptW + 28 }}>
        <div style={{ width: receiptW + 4, boxShadow: '0 0 0 2px #1f2937', borderRadius: 4, overflow: 'hidden', background: '#fff' }}>
          <iframe
            title="Chek ko'rinishi"
            srcDoc={receiptHtml}
            scrolling="no"
            onLoad={(e) => {
              const f = e.currentTarget;
              const fit = () => {
                try {
                  const h = f.contentDocument.documentElement.scrollHeight;
                  if (h > 0) f.style.height = `${h}px`;
                } catch {
                  // o'lchab bo'lmasa — oldingi balandlik qoladi
                }
              };
              fit();
              Array.from(f.contentDocument?.images || []).forEach((im) => { if (!im.complete) im.addEventListener('load', fit); });
              setTimeout(fit, 300);
            }}
            style={{ width: receiptW, height: 640, border: 0, display: 'block', overflow: 'hidden' }}
          />
        </div>
      </div>
      <button type="button" className="btn secondary" style={{ marginTop: 10, width: '100%' }} onClick={() => testPrint(() => printReceipt(SAMPLE_RECEIPT, previewPicks))}>
        🖨️ Sinov chekini chop etish
      </button>
    </div>
  );

  if (section === 'label') {
    return (
      <div className="card" style={{ maxWidth: 1100 }}>
        <h3 style={{ marginTop: 0 }}>🏷️ Etiketka dizayni ({LABEL_SIZE_MM.width}×{LABEL_SIZE_MM.height} mm)</h3>
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 340px', minWidth: 280 }}>
            <div style={{ fontWeight: 800, marginBottom: 6 }}>Tartib (tepadan pastga):</div>
            {label.order.map((key, i) => (
              <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span style={{ flex: 1, fontWeight: 700 }}>{i + 1}. {LABEL_ELEMENTS.find((e) => e.key === key)?.label}</span>
                <button type="button" className="btn secondary" disabled={i === 0} onClick={() => moveEl(key, -1)}>▲ Tepaga</button>
                <button type="button" className="btn secondary" disabled={i === label.order.length - 1} onClick={() => moveEl(key, 1)}>▼ Pastga</button>
              </div>
            ))}
            <Num label="Nom kattaligi" value={label.nameSize} min={5} max={20} step={0.5} unit=" pt" onChange={(v) => lb({ nameSize: v })} />
            <Num label="Narx kattaligi" value={label.priceSize} min={6} max={28} step={0.5} unit=" pt" onChange={(v) => lb({ priceSize: v })} />
            {/* (2026-12-10) Kod turi: shtrix-kod / QR / ikkalasi */}
            <div className="form-row">
              <label>Kod turi</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {LABEL_CODE_TYPES.map((t) => (
                  <button key={t.value} type="button" className={`btn ${(label.codeType || 'barcode') === t.value ? '' : 'secondary'}`} style={{ flex: 1, minWidth: 110 }} onClick={() => lb({ codeType: t.value })}>{t.label}</button>
                ))}
              </div>
              <div style={{ fontSize: 14, color: 'var(--text-dim)', marginTop: 4 }}>Skaner ikkalasini ham o'qiydi. QR — telefon kamerasi bilan ham o'qiladi.</div>
            </div>
            {(label.codeType || 'barcode') !== 'qr' && <Num label="Shtrix-kod balandligi" value={label.barcodeHeight} min={10} max={60} step={2} onChange={(v) => lb({ barcodeHeight: v })} />}
            {(label.codeType || 'barcode') !== 'barcode' && <Num label="QR kod o'lchami" value={label.qrSize ?? 14} min={8} max={26} step={1} unit=" mm" onChange={(v) => lb({ qrSize: v })} />}
            <Check label={(label.codeType || 'barcode') === 'qr' ? 'QR ostida raqamlar' : 'Shtrix-kod ostida raqamlar'} checked={label.showBarcodeText} onChange={(v) => lb({ showBarcodeText: v })} />
            {label.showBarcodeText && <Num label="Raqamlar kattaligi" value={label.barcodeTextSize} min={6} max={16} onChange={(v) => lb({ barcodeTextSize: v })} />}
            <Check label="Yashirin tannarx kodi" checked={label.showCostCode} onChange={(v) => lb({ showCostCode: v })} />
            {label.showCostCode && (
              <>
                <Num label="Kod kattaligi" value={label.costCodeSize} min={4} max={12} step={0.5} unit=" pt" onChange={(v) => lb({ costCodeSize: v })} />
                <div className="form-row">
                  <label>Kod joyi</label>
                  <select value={label.costCodePos} onChange={(e) => lb({ costCodePos: e.target.value })}>
                    {POS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                {/* (2026-12-10) Kod qolipi — do'kon o'zicha yozadi. */}
                <div style={{ border: '2px solid var(--border, #d6dbe6)', borderRadius: 10, padding: 12, marginBottom: 12 }}>
                  <div style={{ fontWeight: 800, marginBottom: 4 }}>🔐 Yashirin kod qolipi</div>
                  <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 8 }}>
                    {'{N}'} — tannarx (ming so'mda), {'{NT}'} — teskari, {'{NH}'} — raqamlar orasida harf, {'{H}'} — tasodifiy harf. Qolgan belgilar (001, 002...) o'zgarmay yoziladi. "O" harfi ishlatilmaydi.
                  </div>
                  <CostTemplateInput label="So'mda olingan mahsulot (misol: 20 000 so'm)" value={label.costCodeTemplate ?? '001{N}{HHH}'} base={{ usd: false, value: 20 }} onChange={(v) => lb({ costCodeTemplate: v })} />
                  <CostTemplateInput label="Dollarda olingan mahsulot (misol: $25)" value={label.costCodeTemplateUsd ?? '002{N}{HHH}'} base={{ usd: true, value: 25 }} onChange={(v) => lb({ costCodeTemplateUsd: v })} />
                </div>
              </>
            )}

            <button type="button" className="btn secondary" style={{ marginTop: 8 }} onClick={() => setLabel(DEFAULT_LABEL_DESIGN)}>↺ Boshlang'ich holatga qaytarish</button>
          </div>
          <div className="label-preview-sticky" style={{ flex: `0 0 ${labelPx.w * labelScale + 32}px`, maxWidth: '100%', position: 'sticky', top: 10, alignSelf: 'flex-start' }}>
            <div style={{ fontWeight: 800, marginBottom: 6 }}>Ko'rinishi (haqiqiy o'lchamdan {labelScale} barobar katta):</div>
            <div style={{ background: '#9aa3b2', padding: 16, borderRadius: 10, display: 'inline-flex', flexDirection: 'column', gap: 12 }}>
              {[{ key: 'short', html: labelHtml }, { key: 'long', html: labelHtmlLong }].map((v) => (
                <div key={v.key} style={{ width: labelPx.w * labelScale, height: labelPx.h * labelScale, overflow: 'hidden', background: '#fff', borderRadius: 6, boxShadow: '0 0 0 2px #1f2937' }}>
                  <iframe
                    title={v.key === 'long' ? "Etiketka ko'rinishi (uzun nom)" : "Etiketka ko'rinishi"}
                    srcDoc={v.html}
                    scrolling="no"
                    onLoad={(e) => {
                      if (v.key !== 'long') return;
                      try {
                        setLabelOverflow(!!e.currentTarget.contentDocument.querySelector('.label[data-overflow]'));
                      } catch {
                        setLabelOverflow(false);
                      }
                    }}
                    style={{ width: labelPx.w, height: labelPx.h, border: 0, display: 'block', overflow: 'hidden', transform: `scale(${labelScale})`, transformOrigin: '0 0', pointerEvents: 'none' }}
                  />
                </div>
              ))}
            </div>
            {labelOverflow && (
              <div style={{ color: 'var(--red)', fontWeight: 800, marginTop: 8 }}>
                ⚠️ Hammasi etiketkaga sig'mayapti — nom, narx yoki shtrix-kod kattaligini kichraytiring.
              </div>
            )}
            <button type="button" className="btn secondary" style={{ marginTop: 10, width: '100%' }} onClick={() => testPrint(() => printLabelsBatch([{ data: SAMPLE_LABEL, copies: 1 }, { data: SAMPLE_LABEL_LONG, copies: 1 }]))}>
              🖨️ Sinov etiketkasini chop etish (2 ta)
            </button>
            {/* (2026-12-09) Surish tugmalari ko'rinishning tagida — surganda natija darrov ko'rinadi. */}
            <div style={{ fontWeight: 800, margin: '16px 0 6px' }}>↔ Ozgina surish (har bosishda 0.5 mm):</div>
            {LABEL_NUDGE_ELEMENTS.filter((e) => (e.key !== 'code' || label.showCostCode)
              && (e.key !== 'qr' || (label.codeType || 'barcode') !== 'barcode')
              && (e.key !== 'barcode' || (label.codeType || 'barcode') !== 'qr')).map((e) => {
              const o = label.offsets?.[e.key] || { x: 0, y: 0 };
              return (
                <div key={e.key} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, minWidth: 100 }}>{e.label}</span>
                  <button type="button" className="btn secondary" style={{ minWidth: 48 }} title="Chapga" onClick={() => nudge(e.key, -0.5, 0)}>◀</button>
                  <button type="button" className="btn secondary" style={{ minWidth: 48 }} title="O'ngga" onClick={() => nudge(e.key, 0.5, 0)}>▶</button>
                  <button type="button" className="btn secondary" style={{ minWidth: 48 }} title="Tepaga" onClick={() => nudge(e.key, 0, -0.5)}>▲</button>
                  <button type="button" className="btn secondary" style={{ minWidth: 48 }} title="Pastga" onClick={() => nudge(e.key, 0, 0.5)}>▼</button>
                  <span style={{ fontSize: 13, minWidth: 110 }}>{o.x || o.y ? `${o.x > 0 ? '+' : ''}${o.x} / ${o.y > 0 ? '+' : ''}${o.y} mm` : 'joyida'}</span>
                  {(o.x || o.y) ? <button type="button" className="btn secondary" onClick={() => nudge(e.key, -o.x, -o.y)}>↺</button> : null}
                </div>
              );
            })}
          </div>
        </div>
        {saveBar}
      </div>
    );
  }

  if (section === 'receipt') {
    return (
      <div className="card" style={{ maxWidth: 1100 }}>
        <h3 style={{ marginTop: 0 }}>🧾 Sotuv cheki dizayni</h3>
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 340px', minWidth: 280 }}>
            <div className="form-row">
              <label>Do'kon nomi (chek tepasida, katta)</label>
              <input value={receipt.shopName} maxLength={60} placeholder="masalan: Baraka avto qismlar" onChange={(e) => rc({ shopName: e.target.value })} />
            </div>
            <div className="form-row">
              <label>Logo (oq-qora, oddiy logo yaxshi chiqadi)</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pickLogo} />
                {receipt.logo && <button type="button" className="btn danger" onClick={() => rc({ logo: null })}>Logoni olib tashlash</button>}
              </div>
            </div>
            {receipt.logo && <Num label="Logo eni" value={receipt.logoWidth} min={10} max={70} step={2} unit=" mm" onChange={(v) => rc({ logoWidth: v })} />}
            <div className="form-row">
              <label>Do'kon nomi ostidagi qatorlar (manzil, telefon, Telegram...)</label>
              <textarea rows={3} maxLength={300} value={receipt.headerText} placeholder={"Urgut, avto bozor\nTel: +998 90 123 45 67"} onChange={(e) => rc({ headerText: e.target.value })} />
            </div>
            <div className="form-row">
              <label>Pastki yozuv</label>
              <textarea rows={2} maxLength={200} value={receipt.footerText} onChange={(e) => rc({ footerText: e.target.value })} />
            </div>
            {/* (2026-12-10) Chek pastida QR kodlar — Instagram, Telegram va h.k. */}
            <div style={{ border: '2px solid var(--border, #d6dbe6)', borderRadius: 10, padding: 12, marginBottom: 12 }}>
              <div style={{ fontWeight: 800, marginBottom: 6 }}>📱 Chek pastida QR kodlar</div>
              <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 8 }}>Havolani yozing (masalan https://instagram.com/... yoki https://t.me/...). Bo'sh qoldirilsa — chiqmaydi.</div>
              {(receipt.qrLinks || []).map((q, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                  <input style={{ flex: '0 0 150px' }} maxLength={30} value={q.caption} placeholder="Yozuv (Instagram)" onChange={(e) => rc({ qrLinks: receipt.qrLinks.map((x, k) => (k === i ? { ...x, caption: e.target.value } : x)) })} />
                  <input style={{ flex: '1 1 220px' }} maxLength={200} value={q.url} placeholder={i === 0 ? 'https://instagram.com/...' : 'https://t.me/...'} onChange={(e) => rc({ qrLinks: receipt.qrLinks.map((x, k) => (k === i ? { ...x, url: e.target.value } : x)) })} />
                </div>
              ))}
              <Num label="QR o'lchami" value={receipt.qrLinkSize ?? 18} min={12} max={30} step={1} unit=" mm" onChange={(v) => rc({ qrLinkSize: v })} />
            </div>
            <div style={{ fontWeight: 800, margin: '10px 0 0' }}>🔤 Chek yozuvi (alifbo):</div>
            <ScriptPicker value={receipt.til} onChange={async (til) => { await loadTil(til); rc({ til }); }} />
            <Num label="Hamma yozuvlar (umumiy)" value={receipt.fontScale} min={60} max={160} step={5} unit="%" onChange={(v) => rc({ fontScale: v })} />
            <div style={{ fontWeight: 800, margin: '10px 0 6px' }}>🔠 Har bir qism alohida:</div>
            {/* Ixcham satrlar — o'zgartirayotganda o'ngdagi chek ko'rinib turadi. */}
            <div style={{ border: '2px solid var(--border, #d6dbe6)', borderRadius: 10, overflow: 'hidden', marginBottom: 10 }}>
              {RECEIPT_SIZE_PARTS.map((p, i) => {
                const v = receipt.sizes?.[p.key] ?? 100;
                const setV = (n) => rc({ sizes: { ...(receipt.sizes || {}), [p.key]: Math.max(50, Math.min(250, n)) } });
                return (
                  <div key={p.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderTop: i ? '1px solid var(--border, #e3e7ef)' : 'none' }}>
                    <span style={{ flex: 1, fontWeight: 700, fontSize: 14 }}>{p.label}</span>
                    <button type="button" className="btn secondary" style={{ minWidth: 44, padding: '4px 0' }} onClick={() => setV(v - 10)}>−</button>
                    <b style={{ minWidth: 52, textAlign: 'center', color: v === 100 ? 'inherit' : 'var(--accent)' }}>{v}%</b>
                    <button type="button" className="btn secondary" style={{ minWidth: 44, padding: '4px 0' }} onClick={() => setV(v + 10)}>+</button>
                  </div>
                );
              })}
            </div>
            <Check label="Kim sotgani (sotuvchi) chiqsin" checked={receipt.showSeller} onChange={(v) => rc({ showSeller: v })} />
            <Check label="Mijoz ismi chiqsin" checked={receipt.showCustomer} onChange={(v) => rc({ showCustomer: v })} />
            <div style={{ fontSize: 13, margin: '8px 0' }}>
              🎁 Aksiyalar va 📢 reklamalar — Sozlamalardagi alohida bo'limlarda. Ko'rinishda bugun chiqadiganlaridan biri ko'rsatilgan.
            </div>
            <button type="button" className="btn secondary" onClick={() => setReceipt((r) => ({ ...DEFAULT_RECEIPT_DESIGN, ads: r.ads, promos: r.promos }))}>↺ Boshlang'ich holatga qaytarish</button>
          </div>
          {receiptPreview}
        </div>
        {saveBar}
      </div>
    );
  }

  // Reklamalar yoki aksiyalar ro'yxati
  const isPromo = section === 'promos';
  const activeToday = list.filter((a) => isAdActiveOn(a)).length;
  return (
    <div className="card" style={{ maxWidth: 1100 }}>
      <h3 style={{ marginTop: 0 }}>{isPromo ? '🎁 Aksiyalar' : '📢 Reklamalar'} ({list.length} / {MAX_ADS})</h3>
      <div style={{ fontSize: 14, marginBottom: 12 }}>
        {isPromo ? 'Aksiya chek tepasida ramkada chiqadi.' : 'Reklama chekning eng pastida chiqadi.'}{' '}
        Har chekda <b>yoqilgan va jadvali bugunga mos</b> bo'lganlardan bittasi chiqadi: bittasi bo'lsa — o'sha, bir nechta bo'lsa — tasodifiy.
        Kerak bo'lmaganini o'chirib qo'ying (✔ belgisini olib tashlang) — matni va rasmi saqlanib turadi.
        <div style={{ marginTop: 6, fontWeight: 800 }}>Bugun chiqadigan: {activeToday} ta{activeToday > 1 ? ' (tasodifiy almashib turadi)' : ''}</div>
      </div>
      {!isPromo && license && <AdLockBox license={license} onUnlocked={onUnlocked} />}
      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 340px', minWidth: 280 }}>
          {list.length === 0 && <div style={{ padding: 12, fontWeight: 700 }}>Hali {isPromo ? 'aksiya' : 'reklama'} yo'q.</div>}
          {list.map((a) => (
            <AdItem
              key={a.id}
              ad={a}
              kind={isPromo ? 'promo' : 'ad'}
              count={counts[a.id]}
              open={openId === a.id}
              onToggle={() => setOpenId(openId === a.id ? null : a.id)}
              onChange={setItem}
              onRemove={() => removeItem(a.id)}
              onImage={(e) => itemImage(e, a)}
            />
          ))}
          <button type="button" className="btn secondary" disabled={list.length >= MAX_ADS} onClick={addItem}>
            + Yangi {isPromo ? 'aksiya' : 'reklama'}
          </button>
        </div>
        {receiptPreview}
      </div>
      {saveBar}
    </div>
  );
}

// ---------------------------------------------------------------------
// (2026-12-12) Reklama qulfi qutisi — Reklamalar bo'limi tepasida.
// Do'kon ID ko'rinadi; Posway egasidan olingan kod kiritilsa — qulf
// butunlay ochiladi.
// ---------------------------------------------------------------------
function AdLockBox({ license, onUnlocked }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const locked = isAdLocked(license);
  const until = license.lock_until ? new Date(license.lock_until).toLocaleDateString('uz-UZ') : '';

  async function unlock(e) {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setErr('');
    try {
      const st = await api.unlockLicense(code.trim());
      onUnlocked(st);
      setCode('');
    } catch (ex) {
      setErr(ex.message || "Kod noto'g'ri");
    }
    setBusy(false);
  }

  if (!locked) {
    return (
      <div style={{ border: '2px solid var(--green)', borderRadius: 12, padding: '10px 14px', marginBottom: 14, fontWeight: 700 }}>
        🔓 Reklamalar ochiq — chekda o'zingizning reklamangiz chiqadi, tagida bir qator Posway turadi. Posway reklamasi o'chirilmaydi; o'z reklamangiz bo'lmasa, uning o'zi chiqadi.
        <span style={{ fontWeight: 600, color: 'var(--text-dim)', marginLeft: 8 }}>Do'kon ID: {license.shop_id}</span>
      </div>
    );
  }
  return (
    <div style={{ border: '2px solid var(--orange, #c2410c)', borderRadius: 12, padding: '12px 14px', marginBottom: 14 }}>
      <div style={{ fontWeight: 800, fontSize: 17 }}>🔒 Reklama joyi hozircha Posway'niki — {until} gacha</div>
      <div style={{ fontSize: 14, margin: '6px 0 10px' }}>
        Shu kungacha chek pastida faqat Posway reklamasi chiqadi (aksiyalar erkin ishlaydi). Muddat tugagach yoki ochish kodi kiritilsa — quyidagi
        o'zingizning reklamalaringiz chiqa boshlaydi, tagida bir qator Posway qoladi. Reklamalarni hozirdan tayyorlab qo'yishingiz mumkin.
      </div>
      <div style={{ fontSize: 15, marginBottom: 8 }}>
        Do'kon ID: <b style={{ fontSize: 18, letterSpacing: 1 }}>{license.shop_id}</b>
        <span style={{ color: 'var(--text-dim)', marginLeft: 8 }}>(kod olish uchun shu raqamni Posway'ga ayting)</span>
      </div>
      <form onSubmit={unlock} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Ochish kodi: XXXX-XXXX" maxLength={12} style={{ width: 220, letterSpacing: 1, fontWeight: 700 }} />
        <button type="submit" className="btn" disabled={busy || !code.trim()}>{busy ? 'Tekshirilmoqda...' : '🔓 Ochish'}</button>
        {err && <span style={{ color: 'var(--red)', fontWeight: 700 }}>{err}</span>}
      </form>
    </div>
  );
}
