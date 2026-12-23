import { branchKey } from '../lib/branch.js';
import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { listQueue } from '../lib/offlineSales.js';

// ---------------------------------------------------------------------
// (2026-12-15) 🧹 NOLDAN BOSHLASH (Sozlamalar, faqat do'kon egasi).
// Sinov davridagi hamma yozuv o'chadi, haqiqiy savdo #1 chekdan boshlanadi.
// Oldin to'liq nusxa olinadi — «💾 Zaxira nusxa»dan qaytarsa bo'ladi.
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

function Choice({ on, set, title, yes, no }) {
  return (
    <label className="clean-choice">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      <span>
        <b>{title}</b>
        <span style={{ display: 'block', fontSize: 15, color: on ? 'var(--green)' : 'var(--red)', fontWeight: 700 }}>{on ? `✅ ${yes}` : `🗑 ${no}`}</span>
      </span>
    </label>
  );
}

export default function StartCleanSettings() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [products, setProducts] = useState(true);
  const [customers, setCustomers] = useState(true);
  const [suppliers, setSuppliers] = useState(true);
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const waiting = listQueue().length;

  useEffect(() => { api.backupList().then(setData).catch((e) => setErr(e.message)); }, []);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await api.startFromZero({ confirm: word, password, keep_products: products, keep_customers: customers, keep_suppliers: suppliers });
      // Shu qurilmadagi ochiq savatlar ham sinovdan qolgan.
      try { localStorage.removeItem(branchKey('gm0064_pos_carts_v2')); } catch { /* e'tiborsiz */ }
      setDone(r);
      setOpen(false);
    } catch (e2) {
      setErr(e2.message);
    }
    setBusy(false);
  }

  if (done) {
    return (
      <div className="card" style={{ maxWidth: 720, borderColor: 'var(--green)', borderWidth: 2, fontSize: 17 }}>
        <h3 style={{ marginTop: 0 }}>🎉 Tayyor! Posway toza — keyingi chek #1 bo'ladi</h3>
        <p><b>Endi navbat bilan:</b></p>
        <ol style={{ lineHeight: 1.8, fontWeight: 600 }}>
          <li>Boshqa kompyuter va telefonlarda Posway'ni yopib, qayta oching.</li>
          <li>Kassadagi pulni kiriting: <b>Kunlik kassa yopish → Kassani tenglash → Boshlang'ich kassa</b>.</li>
          <li>Do'kondagi mahsulotlarni sanab kiriting: <b>Mahsulotlar → Mahsulot kirim → «Oldindan bor edi (to'lovsiz)»</b>.</li>
          <li>Haqiqiy eski qarzlar bo'lsa: <b>Mijozlar → Eski qarz</b>, <b>Ta'minotchilar → Eski qarz</b>.</li>
        </ol>
        <div style={{ color: 'var(--text-dim)', marginBottom: 14 }}>
          Oldingi holat «💾 Zaxira nusxa» bo'limida turibdi{done.sent_to_bot > 0 ? ' va botingizga ham yuborildi' : ''}.
          {!done.saved && ' ⚠️ Baza sekin javob beryapti — 1 daqiqa kutib davom eting.'}
        </div>
        <button type="button" className="btn" style={{ width: '100%', minHeight: 52 }} onClick={() => { window.location.href = '/'; }}>Posway'ni qayta ochish</button>
      </div>
    );
  }

  const n = data?.now;
  return (
    <div style={{ maxWidth: 820 }}>
      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>🧹 Noldan boshlash</h3>
        <div style={{ fontSize: 17, marginBottom: 12 }}>
          Sinov tugab, haqiqiy savdoni boshlaydigan kuni <b>bir marta</b> bosiladi. Cheklar yana 1-raqamdan boshlanadi.
        </div>
        {data?.started_clean_at && <div style={{ fontWeight: 700, marginBottom: 12 }}>ℹ️ Oxirgi marta noldan boshlangan: {new Date(data.started_clean_at).toLocaleString('uz-UZ')}</div>}
        {err && !open && <div style={{ color: 'var(--red)', fontWeight: 700, marginBottom: 10 }}>❌ {err}</div>}

        <div className="clean-box is-del">
          <b>🗑 O'chadi — hammasi, haqiqiylari ham:</b>
          {n ? (
            <ul>
              <li>{n.sales} ta chek va qaytarishlar</li>
              <li>Mijozlar qarzi: {money(n.debt)}, ta'minotchilarga qarz ham</li>
              <li>Kassa: naqd {money(n.cash)}, karta {money(n.card)} → 0</li>
              <li>Qoldiqlar: {n.units} birlik → 0</li>
              <li>Kirimlar, xarajatlar, harakatlar tarixi, bot buyurtmalari</li>
            </ul>
          ) : <div>Yuklanmoqda...</div>}
        </div>
        <div className="clean-box is-keep">
          <b>✅ Doim qoladi:</b> xodimlar va parollar, chek va etiketka dizayni, aksiya va reklamalar, Telegram bot, mahsulot turlari, dollar kursi.
        </div>

        <h4 style={{ margin: '16px 0 8px' }}>Bular qolsinmi?</h4>
        <Choice on={products} set={setProducts} title={`Mahsulotlar (${n ? n.products : '…'} xil)`} yes="Nomi, narxi, shtrix-kodi qoladi, faqat qoldig'i 0 bo'ladi. Yopishtirilgan etiketkalar ishlaydi" no="Hamma mahsulot o'chadi, qaytadan kiritasiz" />
        <Choice on={customers} set={setCustomers} title={`Mijozlar (${n ? n.customers : '…'} ta)`} yes="Ismi, telefoni, botga ulangani qoladi, qarzi 0 bo'ladi" no="Hamma mijoz o'chadi" />
        <Choice on={suppliers} set={setSuppliers} title="Ta'minotchilar" yes="Ismi va telefoni qoladi, qarzi 0 bo'ladi" no="Hamma ta'minotchi o'chadi" />

        {waiting > 0 && <div style={{ color: 'var(--red)', fontWeight: 700, marginTop: 12 }}>⚠️ Shu qurilmada {waiting} ta internetsiz chek hali yuborilmagan. Avval ular yuborilsin.</div>}
        <button type="button" className="btn danger" style={{ width: '100%', minHeight: 56, fontSize: 18, marginTop: 14 }} disabled={!n || waiting > 0} onClick={() => { setErr(''); setWord(''); setPassword(''); setOpen(true); }}>
          🧹 Noldan boshlash...
        </button>
      </div>

      {open && (
        <div className="modal-overlay" style={{ zIndex: 210 }}>
          <form className="modal" style={{ maxWidth: 560 }} onSubmit={submit}>
            <h3 style={{ marginTop: 0 }}>🧹 Rostdan noldan boshlaysizmi?</h3>
            <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 14 }}>
              {n.sales} ta chek, hamma qarz, kassa va qoldiqlar o'chadi.
              {!products && <div style={{ color: 'var(--red)' }}>Mahsulotlar ham o'chadi!</div>}
              {!customers && <div style={{ color: 'var(--red)' }}>Mijozlar ham o'chadi!</div>}
              {!suppliers && <div style={{ color: 'var(--red)' }}>Ta'minotchilar ham o'chadi!</div>}
              <div style={{ marginTop: 8 }}>Avval to'liq nusxa olinadi. Fikringizdan qaytsangiz: «💾 Zaxira nusxa» → «Noldan boshlashdan oldingi holat» → Tiklash.</div>
            </div>
            <div className="form-row">
              <label>Katta harflar bilan NOLDAN deb yozing</label>
              <input autoFocus autoComplete="off" value={word} onChange={(e) => setWord(e.target.value)} placeholder="NOLDAN" />
            </div>
            <div className="form-row">
              <label>Parolingiz</label>
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            {err && <div style={{ color: 'var(--red)', fontWeight: 700, marginBottom: 10 }}>❌ {err}</div>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={busy} onClick={() => setOpen(false)}>Yo'q, qaytish</button>
              <button className="btn danger" style={{ flex: 1 }} disabled={busy || word.trim().toUpperCase() !== 'NOLDAN' || !password}>{busy ? '⏳ Bajarilmoqda...' : "Ha, noldan boshlash"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
