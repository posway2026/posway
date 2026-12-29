import React, { useEffect, useState } from 'react';
import { helperOutdated, printerStates, printerStateText, getHelperConfig, setHelperConfig, helperStatus, guessPrinters, downloadHelper } from '../lib/printHelper.js';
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

// Printerlarning hozirgi holati — yoqib-o'chirib tekshirish uchun.
function PrinterLive({ names }) {
  const [r, setR] = useState(null);
  useEffect(() => {
    let dead = false;
    const load = () => printerStates(true).then((x) => { if (!dead) setR(x); });
    load();
    const t = setInterval(load, 3000);
    return () => { dead = true; clearInterval(t); };
  }, []);
  const list = [...new Set(names.filter(Boolean))];
  if (!r?.states || !list.length) return null;
  return (
    <div style={{ marginBottom: 14 }}>
      <b>Hozirgi holati</b> (printerni o'chirib ko'ring, 5 soniyada o'zgarishi kerak):
      {list.map((n) => (
        <div key={n} style={{ marginTop: 6 }}>
          <span style={{ fontWeight: 800, color: r.states[n] ? 'var(--red)' : 'var(--green)' }}>{r.states[n] ? `🔴 ${n}: ${printerStateText(r.states[n])}` : `🟢 ${n}: tayyor`}</span>
          <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>{r.info?.[n]}</div>
        </div>
      ))}
    </div>
  );
}

export default function PrinterHelperSettings() {
  const [cfg, setCfg] = useState(getHelperConfig());
  const [status, setStatus] = useState(undefined); // undefined — tekshirilmoqda, null — topilmadi
  const [msg, setMsg] = useState('');

  // (2026-12-21) O'rnatish: fayl yuklangach dastur ishga tushishini sahifaning
  // o'zi kutadi, printerlarni topib tanlaydi va yoqadi.
  const [waiting, setWaiting] = useState(false);
  const isWindows = /Windows/i.test(navigator.userAgent);

  function autoPick(st, base = getHelperConfig()) {
    const g = guessPrinters(st.printers);
    const next = { ...base, chekPrinter: base.chekPrinter || g.chek, labelPrinter: base.labelPrinter || g.label };
    if (next.chekPrinter || next.labelPrinter) next.enabled = true;
    if (next.enabled) next.remote = false;
    setCfg(next);
    setHelperConfig(next);
    if (g.usable === 0) setMsg("❌ Dastur ishlayapti, lekin kompyuterda chek yoki etiketka printeri topilmadi. Pastdagi «Printer ro'yxatda yo'q» ni o'qing.");
    else if (next.chekPrinter && next.labelPrinter) setMsg("✅ Tayyor! Ikkala printer ham tanlandi. Endi «Sinov cheki» va «Sinov etiketkasi» ni bosib ko'ring.");
    else setMsg(`⚠️ Dastur ishlayapti. ${[!next.chekPrinter && 'Chek', !next.labelPrinter && 'Etiketka'].filter(Boolean).join(' va ')} printerini pastdagi ro'yxatdan o'zingiz tanlang.`);
  }
  async function install() {
    setMsg('');
    try {
      await downloadHelper();
      setWaiting(true);
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
  }
  useEffect(() => {
    if (!waiting) return undefined;
    let stopped = false;
    const t = setInterval(async () => {
      const st = await helperStatus();
      if (stopped || !st || helperOutdated(st.version)) return;
      setStatus(st);
      setWaiting(false);
      autoPick(st);
    }, 2500);
    return () => { stopped = true; clearInterval(t); };
  }, [waiting]);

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
        Dastur ishlamasa, Posway avvalgidek oddiy chop etish oynasini ochadi.
      </div>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <span style={{ fontWeight: 800, color: status === undefined ? 'inherit' : ok ? 'var(--green)' : 'var(--red)' }}>
          {status === undefined ? '⏳ Tekshirilmoqda...' : ok ? `✅ Posway printer ishlayapti (v${status.version})` : '❌ Posway printer topilmadi'}
        </span>
        <button type="button" className="btn secondary" onClick={check}>🔄 Qayta tekshirish</button>
      </div>
      {msg && <div role="status" style={{ marginBottom: 12, fontWeight: 800, fontSize: 17 }}>{msg}</div>}
      {!ok && !isWindows && <div style={{ marginBottom: 12, fontWeight: 700 }}>Dastur faqat Windows kompyuterga o'rnatiladi. Shu sahifani kassa kompyuterida oching.</div>}
      {ok && isWindows && helperOutdated(status.version) && (
        <div className="printer-setup" style={{ marginBottom: 12 }}>
          <div style={{ fontWeight: 800, marginBottom: 8 }}>🆕 Posway printerning yangi versiyasi bor. U printer o'chiqligini biladi va chekni «Navbatdagi cheklar»ga qo'yadi.</div>
          <button type="button" className="btn" onClick={install}>⬇️ Yangilash</button>
          <div style={{ marginTop: 8 }}>Yuklangan faylni oching, qora oynada «TAYYOR» chiqqach yoping va «Qayta tekshirish»ni bosing. Tanlangan printerlar o'zgarmaydi.</div>
        </div>
      )}
      {!ok && isWindows && status !== undefined && (
        <div className="printer-setup">
          <button type="button" className="btn" onClick={install}>⬇️ {waiting ? 'Faylni qayta yuklash' : "Posway printerni o'rnatish"}</button>
          <ol className="bot-steps">
            <li>Printerlarni kompyuterga ulab, yoqib qo'ying.</li>
            <li>Yuqoridagi tugmani bosing. Brauzer faylni saqlash haqida ogohlantirsa, <b>Saqlash</b> (Сохранить) ni tanlang.</li>
            <li>Yuklangan <b>Posway-printer-ornatish.bat</b> faylini oching. Windows so'rasa: <b>Подробнее</b> → <b>Выполнить в любом случае</b> (yoki <b>Запустить</b>).</li>
            <li>Shu sahifaga qayting. Chrome qurilmalarga ulanish haqida so'rasa, <b>Ruxsat berish</b> (Разрешить) ni bosing. Printerlar o'zi tanlanadi.</li>
          </ol>
          {waiting && <div style={{ fontWeight: 800 }}>⏳ Dastur ishga tushishi kutilmoqda, bu sahifani yopmang...</div>}
        </div>
      )}
      {ok && (!cfg.chekPrinter || !cfg.labelPrinter) && (
        <button type="button" className="btn" style={{ marginBottom: 12 }} onClick={async () => { const st = await helperStatus(); if (st) { setStatus(st); autoPick(st); } }}>🔎 Printerlarni o'zi topsin</button>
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
            : "Bu kompyuterda printer yo'q bo'lsa — belgilang: chek va etiketka kassa kompyuteridagi printerga yuboriladi. (Telefon va Telegram ichida bu o'zi yoqiq.)"}
        </div>
        {!cfg.enabled && (
          <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontWeight: 800, cursor: 'pointer' }}>
            <input type="checkbox" checked={!!cfg.remote} onChange={(e) => update({ remote: e.target.checked, remoteSet: true })} style={{ width: 24, height: 24 }} />
            Chek va etiketkani kassa printeriga yuborish
          </label>
        )}
      </div>

      {ok && !helperOutdated(status.version) && <PrinterLive names={[cfg.chekPrinter, cfg.labelPrinter]} />}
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

      <details style={{ marginBottom: 14 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 800 }}>Printer ro'yxatda yo'q</summary>
        <ol className="bot-steps" style={{ marginTop: 8 }}>
          <li>Printer yoqilgan va kabeli ulanganini tekshiring.</li>
          <li>Printer drayverini o'rnating: qutidagi diskdan yoki ishlab chiqaruvchi saytidan (Xprinter uchun <a href="https://www.xprintertech.com/drivers-2" target="_blank" rel="noreferrer">xprintertech.com</a>). Chek va etiketka printerining drayveri alohida.</li>
          <li>«🔄 Qayta tekshirish» ni bosing.</li>
        </ol>
      </details>

      <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontWeight: 700, marginBottom: 14, cursor: 'pointer' }}>
        <input type="checkbox" checked={!!cfg.labelPaper} onChange={(e) => update({ labelPaper: e.target.checked })} style={{ width: 24, height: 24 }} />
        <span>Etiketka o'lchamini Posway bersin (40×30)<span className="dim-line" style={{ display: 'block' }}>Etiketka kesilib yoki bir nechta qog'ozga bo'linib chiqsagina belgilang. To'g'ri chiqayotgan bo'lsa, tegmang.</span></span>
      </label>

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
    </div>
  );
}
