import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import {
  LABEL_ELEMENTS,
  DEFAULT_LABEL_DESIGN,
  DEFAULT_RECEIPT_DESIGN,
  setPrintDesignCache,
  ensurePrintDesign,
} from '../lib/printDesign.js';
import {
  buildLabelHtml,
  labelBarcodeSvg,
  buildReceiptHtml,
  receiptBarcodeSvg,
  LABEL_SIZE_MM,
  RECEIPT_PAPER_WIDTH_MM,
  printBarcodeLabel,
  printReceipt,
} from '../lib/receipt.js';

// ---------------------------------------------------------------------
// (2026-12-09) SOZLAMALAR → Etiketka dizayni va Chek dizayni.
// O'ng tomonda JONLI ko'rinish — chop etiladigan HTML'ning o'zi, shuning
// uchun ekrandagi bilan qog'ozdagi bir xil chiqadi.
// ---------------------------------------------------------------------

const SAMPLE_LABEL = { name: 'Damas sharavoy', price: "50,000 so'm", barcode: '2000000000534', costCode: '00130XYE' };
const SAMPLE_RECEIPT = {
  kind: 'sale',
  title: 'Chek #125',
  subtitleLines: ['09.12.2026, 21:40:12', 'Mijoz: Ali', 'Sotuvchi: SHERZOD'],
  columns: ['Mahsulot', 'Miqdor', 'Summa'],
  rows: [
    ['Damas sharavoy', '2 dona', "100,000 so'm"],
    ['Moy filtr', '1 dona', "30,000 so'm"],
  ],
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

// Rasmni chek eniga (576 nuqta) kichraytirib, PNG qilib oladi — server
// chegarasi (400 KB) dan oshmasligi uchun.
function readImage(file, maxW = 576) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Rasmni o'qib bo'lmadi"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Rasm formati noto\'g\'ri'));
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

export default function PrintDesignSettings() {
  const [label, setLabel] = useState(DEFAULT_LABEL_DESIGN);
  const [receipt, setReceipt] = useState(DEFAULT_RECEIPT_DESIGN);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [labelHtml, setLabelHtml] = useState('');
  const [receiptHtml, setReceiptHtml] = useState('');
  const [labelOverflow, setLabelOverflow] = useState(false);
  // Saqlangan dizayn — sinov chop etishdan keyin xotiraga qaytariladi
  // (saqlanmagan o'zgarishlar boshqa cheklarga tushib qolmasligi uchun).
  const savedRef = useRef(null);
  async function testPrint(fn) {
    setPrintDesignCache({ label, receipt });
    try {
      await fn();
    } finally {
      setPrintDesignCache(savedRef.current);
    }
  }

  useEffect(() => {
    api
      .getPrintDesign()
      .then((raw) => {
        savedRef.current = raw;
        const d = setPrintDesignCache(raw);
        setLabel(d.label);
        setReceipt(d.receipt);
      })
      .catch(() => ensurePrintDesign().then((d) => { savedRef.current = d; setLabel(d.label); setReceipt(d.receipt); }))
      .finally(() => setLoaded(true));
  }, []);

  // Jonli ko'rinish — har o'zgarishda qayta chiziladi.
  useEffect(() => {
    let alive = true;
    labelBarcodeSvg(SAMPLE_LABEL, label)
      .catch(() => '')
      .then((svg) => { if (alive) setLabelHtml(buildLabelHtml(SAMPLE_LABEL, svg, label, 1)); });
    return () => { alive = false; };
  }, [label]);
  useEffect(() => {
    let alive = true;
    receiptBarcodeSvg(SAMPLE_RECEIPT).then((svg) => {
      if (!alive) return;
      const sample = {
        ...SAMPLE_RECEIPT,
        subtitleLines: SAMPLE_RECEIPT.subtitleLines.filter(
          (l) => !(l.startsWith('Mijoz') && !receipt.showCustomer) && !(l.startsWith('Sotuvchi') && !receipt.showSeller)
        ),
      };
      setReceiptHtml(buildReceiptHtml(sample, svg, receipt));
    });
    return () => { alive = false; };
  }, [receipt]);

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

  async function pickImage(e, field) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      rc({ [field]: await readImage(file) });
    } catch (err) {
      setMsg('❌ ' + err.message);
    }
  }

  async function save() {
    setSaving(true);
    setMsg('');
    try {
      const saved = await api.savePrintDesign({ label, receipt });
      savedRef.current = saved;
      setPrintDesignCache(saved);
      setMsg('✅ Dizayn saqlandi — endi hamma etiketka va cheklar shunday chiqadi');
    } catch (err) {
      setMsg('❌ ' + err.message);
    }
    setSaving(false);
  }

  const labelScale = 3;
  // Yuqoriga yaxlitlaymiz — aks holda 40 mm (151.2 px) ramkaga sig'may, aylantirish chiziqlari chiqardi.
  const labelPx = useMemo(() => ({ w: Math.ceil((LABEL_SIZE_MM.width / 25.4) * 96), h: Math.ceil((LABEL_SIZE_MM.height / 25.4) * 96) }), []);
  const receiptW = Math.round((RECEIPT_PAPER_WIDTH_MM / 25.4) * 96);

  if (!loaded) return <div className="card" style={{ maxWidth: 1100, marginTop: 16 }}>Yuklanmoqda...</div>;

  const saveBar = (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
      <button type="button" className="btn" onClick={save} disabled={saving}>{saving ? 'Saqlanmoqda...' : '💾 Dizaynni saqlash'}</button>
      {msg && <span style={{ fontWeight: 700, color: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</span>}
    </div>
  );

  return (
    <>
      <div className="card" style={{ maxWidth: 1100, marginTop: 16 }}>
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
            <Num label="Shtrix-kod balandligi" value={label.barcodeHeight} min={10} max={60} step={2} onChange={(v) => lb({ barcodeHeight: v })} />
            <Check label="Shtrix-kod ostida raqamlar" checked={label.showBarcodeText} onChange={(v) => lb({ showBarcodeText: v })} />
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
              </>
            )}
            <button type="button" className="btn secondary" onClick={() => setLabel(DEFAULT_LABEL_DESIGN)}>↺ Boshlang'ich holatga qaytarish</button>
          </div>
          <div style={{ flex: `0 0 ${labelPx.w * labelScale + 32}px`, maxWidth: '100%' }}>
            <div style={{ fontWeight: 800, marginBottom: 6 }}>Ko'rinishi (haqiqiy o'lchamdan {labelScale} barobar katta):</div>
            {/* Kulrang fon ustida oq etiketka — chegarasi aniq ko'rinadi. */}
            <div style={{ background: '#9aa3b2', padding: 16, borderRadius: 10, display: 'inline-block' }}>
              <div style={{ width: labelPx.w * labelScale, height: labelPx.h * labelScale, overflow: 'hidden', background: '#fff', borderRadius: 6, boxShadow: '0 0 0 2px #1f2937' }}>
                <iframe
                  title="Etiketka ko'rinishi"
                  srcDoc={labelHtml}
                  scrolling="no"
                  onLoad={(e) => {
                    try {
                      const el = e.currentTarget.contentDocument.querySelector('.label');
                      setLabelOverflow(!!el && el.scrollHeight > el.clientHeight + 1);
                    } catch {
                      setLabelOverflow(false);
                    }
                  }}
                  style={{ width: labelPx.w, height: labelPx.h, border: 0, display: 'block', overflow: 'hidden', transform: `scale(${labelScale})`, transformOrigin: '0 0', pointerEvents: 'none' }}
                />
              </div>
            </div>
            {labelOverflow && (
              <div style={{ color: 'var(--red)', fontWeight: 800, marginTop: 8, maxWidth: labelPx.w * labelScale + 32 }}>
                ⚠️ Hammasi etiketkaga sig'mayapti — nom, narx yoki shtrix-kod kattaligini kichraytiring.
              </div>
            )}
            <button
              type="button"
              className="btn secondary"
              style={{ marginTop: 10, width: '100%' }}
              onClick={() => testPrint(() => printBarcodeLabel(SAMPLE_LABEL, 1))}
            >
              🖨️ Sinov etiketkasini chop etish
            </button>
          </div>
        </div>
        {saveBar}
      </div>

      <div className="card" style={{ maxWidth: 1100, marginTop: 16 }}>
        <h3 style={{ marginTop: 0 }}>🧾 Sotuv cheki dizayni</h3>
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 380px', minWidth: 300 }}>
            <div className="form-row">
              <label>Do'kon nomi (chek tepasida, katta)</label>
              <input value={receipt.shopName} maxLength={60} placeholder="masalan: GM_0064 avto ehtiyot qismlar" onChange={(e) => rc({ shopName: e.target.value })} />
            </div>
            <div className="form-row">
              <label>Logo (oq-qora, oddiy logo yaxshi chiqadi)</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => pickImage(e, 'logo')} />
                {receipt.logo && <button type="button" className="btn danger" onClick={() => rc({ logo: null })}>Logoni olib tashlash</button>}
              </div>
            </div>
            {receipt.logo && <Num label="Logo eni" value={receipt.logoWidth} min={10} max={70} step={2} unit=" mm" onChange={(v) => rc({ logoWidth: v })} />}
            <div className="form-row">
              <label>Do'kon nomi ostidagi qatorlar (manzil, telefon, Telegram...)</label>
              <textarea rows={3} maxLength={300} value={receipt.headerText} placeholder={"Urgut, avto bozor\nTel: +998 90 112 00 78"} onChange={(e) => rc({ headerText: e.target.value })} />
            </div>
            <div className="form-row">
              <label>🎁 Aksiya (ramkada, qalin) — bo'sh qoldirsangiz chiqmaydi</label>
              <textarea rows={2} maxLength={300} value={receipt.promoText} placeholder="masalan: Dekabr oyida moy filtrlarga 10% chegirma!" onChange={(e) => rc({ promoText: e.target.value })} />
            </div>
            <div className="form-row">
              <label>Pastki yozuv</label>
              <textarea rows={2} maxLength={200} value={receipt.footerText} onChange={(e) => rc({ footerText: e.target.value })} />
            </div>
            <div className="form-row">
              <label>📢 Reklama (eng pastda — hamkor firmalar uchun)</label>
              <textarea rows={3} maxLength={400} value={receipt.adText} placeholder="masalan: «Avto Servis» — moy almashtirish, tel: ..." onChange={(e) => rc({ adText: e.target.value })} />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 6 }}>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => pickImage(e, 'adImage')} />
                {receipt.adImage && <button type="button" className="btn danger" onClick={() => rc({ adImage: null })}>Reklama rasmini olib tashlash</button>}
              </div>
            </div>
            {receipt.adImage && <Num label="Reklama rasmi eni" value={receipt.adImageWidth ?? 50} min={10} max={70} step={2} unit=" mm" onChange={(v) => rc({ adImageWidth: v })} />}
            <Num label="Yozuvlar kattaligi" value={receipt.fontScale} min={60} max={160} step={5} unit="%" onChange={(v) => rc({ fontScale: v })} />
            <Check label="Kim sotgani (sotuvchi) chiqsin" checked={receipt.showSeller} onChange={(v) => rc({ showSeller: v })} />
            <Check label="Mijoz ismi chiqsin" checked={receipt.showCustomer} onChange={(v) => rc({ showCustomer: v })} />
            <button type="button" className="btn secondary" onClick={() => setReceipt(DEFAULT_RECEIPT_DESIGN)}>↺ Boshlang'ich holatga qaytarish</button>
          </div>
          <div style={{ flex: `0 0 ${receiptW + 28}px`, maxWidth: '100%' }}>
            <div style={{ fontWeight: 800, marginBottom: 6 }}>Ko'rinishi (namuna chek — butunligicha):</div>
            <div style={{ background: '#9aa3b2', padding: 12, borderRadius: 10, width: receiptW + 24 + 4 }}>
            <div style={{ width: receiptW + 4, boxShadow: '0 0 0 2px #1f2937', borderRadius: 4, overflow: 'hidden', background: '#fff' }}>
              {/* Chek butunligicha ko'rinadi — balandlik mazmunga qarab o'zi o'zgaradi. */}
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
                  // Rasmlar keyinroq yuklansa — yana o'lchaymiz.
                  Array.from(f.contentDocument?.images || []).forEach((im) => { if (!im.complete) im.addEventListener('load', fit); });
                  setTimeout(fit, 300);
                }}
                style={{ width: receiptW, height: 640, border: 0, display: 'block', overflow: 'hidden' }}
              />
            </div>
            </div>
            <button
              type="button"
              className="btn secondary"
              style={{ marginTop: 10, width: '100%' }}
              onClick={() => testPrint(() => printReceipt(SAMPLE_RECEIPT))}
            >
              🖨️ Sinov chekini chop etish
            </button>
          </div>
        </div>
        {saveBar}
      </div>
    </>
  );
}
