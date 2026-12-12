import React, { useEffect, useState } from 'react';
import { getHelperConfig, setHelperConfig, helperStatus } from '../lib/printHelper.js';
import { printReceipt, printBarcodeLabel } from '../lib/receipt.js';

// ---------------------------------------------------------------------
// (2026-12-09) Sozlamalar → "Posway printer" — SHU KOMPYUTER uchun.
// Chek va etiketka qaysi printerga ketishini bir marta tanlaysiz, keyin
// hech qachon printer tanlash oynasi chiqmaydi.
// ---------------------------------------------------------------------

const TEST_CHEK = {
  kind: 'sale',
  title: 'Sinov cheki',
  subtitleLines: [new Date().toLocaleString('uz-UZ')],
  columns: ['Mahsulot', 'Miqdor', 'Summa'],
  rows: [['Sinov mahsulot', '1 dona', "1,000 so'm"]],
  totals: [{ label: 'Jami', value: "1,000 so'm", bold: true }],
  barcode: '990000000000',
};
const TEST_LABEL = { name: 'Sinov etiketka', price: "1,000 so'm", barcode: '2000000000015', costCode: '0011ABC' };

function Nudge({ label, value, onChange }) {
  const v = Number(value) || 0;
  const set = (n) => onChange(Math.max(-8, Math.min(8, Math.round(n * 10) / 10)));
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{ fontWeight: 700, minWidth: 150 }}>{label}</span>
      <button type="button" className="btn secondary" style={{ minWidth: 48 }} onClick={() => set(v - 0.5)}>−</button>
      <b style={{ minWidth: 56, textAlign: 'center' }}>{v > 0 ? '+' : ''}{v} mm</b>
      <button type="button" className="btn secondary" style={{ minWidth: 48 }} onClick={() => set(v + 0.5)}>+</button>
    </div>
  );
}

export default function PrinterHelperSettings() {
  const [cfg, setCfg] = useState(getHelperConfig());
  const [status, setStatus] = useState(undefined); // undefined — tekshirilmoqda, null — topilmadi
  const [msg, setMsg] = useState('');

  async function check() {
    setStatus(undefined);
    setStatus(await helperStatus());
  }
  useEffect(() => { check(); }, []);

  function update(patch) {
    const next = { ...cfg, ...patch };
    setCfg(next);
    setHelperConfig(next);
    setMsg('✅ Saqlandi (shu kompyuter uchun)');
  }

  const printers = status?.printers || [];
  const ok = !!status;

  return (
    <div className="card" style={{ maxWidth: 720, marginTop: 16 }}>
      <h3 style={{ marginTop: 0 }}>🖨️ Posway printer — shu kompyuter uchun</h3>
      <div style={{ fontSize: 14, marginBottom: 12 }}>
        Chek <b>chek printeriga</b>, etiketka <b>etiketka printeriga</b> o'zi ketadi — printer tanlash oynasi chiqmaydi.
        Buning uchun shu kompyuterga bir marta <b>"Posway printer"</b> dasturi o'rnatiladi
        ("Posway printer ornatish.bat" faylini ikki marta bosing). Dastur ishlamasa, Posway avvalgidek oddiy chop etish oynasini ochadi.
      </div>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <span style={{ fontWeight: 800, color: status === undefined ? 'inherit' : ok ? 'var(--green)' : 'var(--red)' }}>
          {status === undefined ? '⏳ Tekshirilmoqda...' : ok ? `✅ Posway printer ishlayapti (v${status.version})` : '❌ Posway printer topilmadi'}
        </span>
        <button type="button" className="btn secondary" onClick={check}>🔄 Qayta tekshirish</button>
      </div>
      {!ok && status !== undefined && (
        <div style={{ fontSize: 13, marginBottom: 12 }}>
          Dastur o'rnatilganmi? O'rnatilgan bo'lsa — kompyuterni qayta yoqing yoki "Posway printer ornatish.bat" ni yana bir marta bosing.
          Chrome "mahalliy tarmoqqa kirish" haqida so'rasa — <b>Ruxsat berish</b> ni bosing.
        </div>
      )}

      <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontWeight: 800, margin: '6px 0 12px', cursor: 'pointer' }}>
        <input type="checkbox" checked={cfg.enabled} onChange={(e) => update({ enabled: e.target.checked })} style={{ width: 24, height: 24 }} />
        Posway printer orqali chop etish (oynasiz)
      </label>

      {/* (2026-12-10) Ekotizim: printeri yo'q qurilma — kassa kompyuteri printeriga yuboradi. */}
      <div style={{ border: '2px solid var(--border, #d6dbe6)', borderRadius: 10, padding: 12, marginBottom: 12 }}>
        <div style={{ fontWeight: 800, marginBottom: 4 }}>🔗 Umumiy printer (bir nechta kompyuter / telefon)</div>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 8 }}>
          {cfg.enabled
            ? "Bu kompyuter — KASSA PRINTERI. Telefon, planshet va boshqa kompyuterlardan yuborilgan chek/etiketkalar shu yerdan chiqadi (Posway ochiq turishi kerak). Pastki chap burchakda «🖨️ Kassa printeri: tayyor» ko'rinadi."
            : "Bu kompyuterda printer yo'q bo'lsa — belgilang: chek va etiketka kassa kompyuteridagi printerga yuboriladi. (Telegram Mini App'da bu o'zi yoqiq.)"}
        </div>
        {!cfg.enabled && (
          <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontWeight: 800, cursor: 'pointer' }}>
            <input type="checkbox" checked={!!cfg.remote} onChange={(e) => update({ remote: e.target.checked })} style={{ width: 24, height: 24 }} />
            Chek va etiketkani kassa printeriga yuborish
          </label>
        )}
      </div>

      <div className="form-row">
        <label>🧾 Chek printeri</label>
        <select value={cfg.chekPrinter} onChange={(e) => update({ chekPrinter: e.target.value })} disabled={!ok}>
          <option value="">— tanlang —</option>
          {cfg.chekPrinter && !printers.includes(cfg.chekPrinter) && <option value={cfg.chekPrinter}>{cfg.chekPrinter}</option>}
          {printers.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>
      <div className="form-row">
        <label>🏷️ Etiketka printeri</label>
        <select value={cfg.labelPrinter} onChange={(e) => update({ labelPrinter: e.target.value })} disabled={!ok}>
          <option value="">— tanlang —</option>
          {cfg.labelPrinter && !printers.includes(cfg.labelPrinter) && <option value={cfg.labelPrinter}>{cfg.labelPrinter}</option>}
          {printers.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>

      <div className="form-row">
        <label>🧾 Chek joyini to'g'rilash (agar chapga yoki o'ngga surilib chiqsa) — mm</label>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
          <Nudge label="Chapga ◀ ▶ O'ngga" value={cfg.chekOffsetX} onChange={(v) => update({ chekOffsetX: v })} />
        </div>
      </div>

      <div className="form-row">
        <label>🏷️ Etiketka joyini to'g'rilash (agar chetga surilib chiqsa) — mm</label>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
          <Nudge label="Chapga ◀ ▶ O'ngga" value={cfg.labelOffsetX} onChange={(v) => update({ labelOffsetX: v })} />
          <Nudge label="Tepaga ▲ ▼ Pastga" value={cfg.labelOffsetY} onChange={(v) => update({ labelOffsetY: v })} />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
        <button type="button" className="btn secondary" onClick={() => printReceipt(TEST_CHEK)}>🧾 Sinov cheki</button>
        <button type="button" className="btn secondary" onClick={() => printBarcodeLabel(TEST_LABEL, 1)}>🏷️ Sinov etiketkasi</button>
      </div>
      {msg && <div style={{ marginTop: 10, fontWeight: 700 }}>{msg}</div>}
    </div>
  );
}
