import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

// ---------------------------------------------------------------------
// (2026-12-15) 💾 ZAXIRA NUSXA (Sozlamalar, faqat do'kon egasi).
// Nusxa har kecha o'zi olinadi va botga keladi. Bu yerda: hozir olish,
// yuklab olish, ro'yxat va nusxadan tiklash (parol bilan).
// ---------------------------------------------------------------------

const REASONS = {
  kunlik: '🌙 Kunlik (avtomatik)',
  "qo'lda": "✋ Qo'lda olingan",
  'tiklashdan oldin': '↩️ Tiklashdan oldingi holat',
  'noldan boshlashdan oldin': '🧹 Noldan boshlashdan oldingi holat',
};

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}
function when(iso) {
  return iso ? new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
}
function short(i) {
  return `${i.products} mahsulot · ${i.customers} mijoz · ${i.sales} chek`;
}
const ROWS = [
  ['Mahsulotlar', (i) => `${i.products} xil`],
  ['Jami qoldiq', (i) => `${i.units} birlik`],
  ['Mijozlar', (i) => `${i.customers} ta`],
  ['Cheklar', (i) => `${i.sales} ta (oxirgisi #${i.last_sale_id})`],
  ['Mijozlar qarzi', (i) => money(i.debt)],
  ['Kassada naqd', (i) => money(i.cash)],
  ['Kartada', (i) => money(i.card)],
  ['QR hisoblarda', (i) => money(i.qr || 0)],
];

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error("Faylni o'qib bo'lmadi"));
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.readAsDataURL(file);
  });
}

export default function BackupSettings() {
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  // Tiklash oynasi: { source, created_at, info, now }
  const [plan, setPlan] = useState(null);
  const [password, setPassword] = useState('');
  const [planErr, setPlanErr] = useState('');
  const [done, setDone] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const load = () => api.backupList().then(setData).catch((e) => setMsg('❌ ' + e.message));
  useEffect(() => { load(); }, []);

  async function run(name, fn, okText) {
    setBusy(name);
    setMsg('');
    try {
      await fn();
      if (okText) setMsg('✅ ' + okText);
      await load();
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
    setBusy('');
  }

  // (2026-12-24) Butun do'kon bitta faylda — parol qayta so'raladi.
  const [ask, setAsk] = useState(null);
  async function download(e) {
    e.preventDefault();
    setBusy('file');
    try { saveFile(await api.backupFile(ask.password)); setAsk(null); } catch (err) { setAsk({ ...ask, error: err.message }); }
    setBusy('');
  }
  function saveFile(r) {
    const bytes = Uint8Array.from(atob(r.file), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/gzip' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = r.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // Avval nusxa tekshiriladi va ichida nima borligi ko'rsatiladi.
  const check = (source) => run('check', async () => {
    const r = await api.backupCheck(source);
    setPassword('');
    setPlanErr('');
    setPlan({ source, ...r });
  });
  async function onFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 14 * 1024 * 1024) { setMsg('❌ Fayl juda katta'); return; }
    let file;
    try {
      file = await toBase64(f);
    } catch (err) {
      setMsg('❌ ' + err.message);
      return;
    }
    check({ file });
  }

  // (2026-12-22) Rasmlar alohida fayllarda turadi, bir nechta bo'lishi mumkin.
  async function photosSend() {
    const r = await api.photosSend();
    setMsg(`✅ ${r.photos} ta rasm ${r.files} ta fayl bo'lib botingizga yuborildi`);
  }
  async function photosDownload() {
    for (let i = 0, parts = 1; i < parts; i++) {
      const r = await api.photosFile(i);
      parts = r.parts;
      saveFile(r);
    }
  }
  async function onPhotoFiles(e) {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (files.length === 0) return;
    run('photos-in', async () => {
      let added = 0;
      let state = null;
      const bad = [];
      for (const [i, f] of files.entries()) {
        setMsg(`⏳ ${i + 1}/${files.length} fayl yuklanmoqda...`);
        try {
          if (f.size > 14 * 1024 * 1024) throw new Error('fayl juda katta');
          const r = await api.photosRestore(await toBase64(f));
          added += r.added;
          state = r.photos;
        } catch (err) {
          bad.push(`${f.name}: ${err.message}`);
        }
      }
      if (bad.length) throw new Error(`${added} ta rasm qaytdi, lekin ba'zi fayl o'qilmadi. ${bad.join('; ')}`);
      setMsg(`✅ ${added} ta rasm qaytdi${state?.missing ? `. Yana ${state.missing} ta rasm yetishmayapti — botdagi boshqa rasm fayllarini ham tanlang` : ". Hamma rasm joyida"}`);
    });
  }

  // (2026-12-15) Nusxani ro'yxatdan butunlay o'chirish.
  async function remove(b) {
    const fate = b.info.sent ? 'Uning fayli botingizda bor.' : data.bot ? 'Avval fayli botingizga yuboriladi, keyin o\'chiriladi.' : "⚠️ Telegram bot sozlanmagan — bu nusxa BUTUNLAY yo'qoladi.";
    if (!window.confirm(`${when(b.created_at)} — ${REASONS[b.reason] || b.reason}\n${short(b.info)}\n\nShu nusxa ro'yxatdan o'chirilsinmi?\n${fate}`)) return;
    setBusy('delete');
    setMsg('');
    try {
      const r = await api.backupDelete(b.id);
      setMsg(`✅ Nusxa o'chirildi${r.sent_to_bot ? ' — fayli botingizga yuborildi' : ''}`);
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
    await load();
    setBusy('');
  }

  async function restore(e) {
    e.preventDefault();
    setBusy('restore');
    setPlanErr('');
    try {
      const r = await api.backupRestore(plan.source, password);
      setPlan(null);
      setDone(true);
      setMsg(r.saved ? '✅ Posway tiklandi' : '✅ Posway tiklandi (baza sekin — 1 daqiqa kutib, sahifani yangilang)');
    } catch (err) {
      setPlanErr(err.message);
    }
    setBusy('');
  }

  if (done) {
    return (
      <div className="card" style={{ maxWidth: 720, borderColor: 'var(--green)', borderWidth: 2 }}>
        <h3 style={{ marginTop: 0 }}>{msg}</h3>
        <div style={{ fontSize: 16, marginBottom: 14 }}>Boshqa kompyuter va telefonlarda ham Posway'ni yopib, qayta oching. Xato tanlagan bo'lsangiz: ro'yxatda «↩️ Tiklashdan oldingi holat» turibdi, shundan qaytarsa bo'ladi.</div>
        <button type="button" className="btn" style={{ width: '100%', minHeight: 52 }} onClick={() => { window.location.href = '/'; }}>Posway'ni qayta ochish</button>
      </div>
    );
  }

  const n = data?.nightly || {};
  const ph = data?.photos;
  const items = data?.items || [];
  const lastNightlyId = items.find((b) => b.reason === 'kunlik')?.id;
  const visible = showAll ? items : items.slice(0, 3);
  return (
    <div style={{ maxWidth: 820 }}>
      {msg && <div className="card" style={{ marginBottom: 12, fontWeight: 700, borderColor: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</div>}
      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>💾 Zaxira nusxa</h3>
        <div style={{ fontSize: 16, marginBottom: 12 }}>
          Bu Posway'dagi hamma narsaning (mahsulot, mijoz, chek, qarz, kassa, sozlamalar) to'liq nusxasi. Har kecha soat 23:00 dan keyin o'zi olinadi va Telegram botingizga fayl bo'lib keladi.
        </div>
        {data && (
          <div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.8, marginBottom: 12 }}>
            <div>{n.db_at ? `✅ Oxirgi avtomatik nusxa: ${when(n.db_at)}` : '⏳ Birinchi avtomatik nusxa tez orada olinadi'}</div>
            <div>{!data.bot ? '⚠️ Telegram bot sozlanmagan — nusxa botga bormaydi' : n.bot_at ? `✅ Botga oxirgi yuborilgan: ${when(n.bot_at)}` : '⏳ Botga hali yuborilmagan'}</div>
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn" disabled={!!busy} onClick={() => run('create', api.backupCreate, 'Nusxa olindi')}>{busy === 'create' ? '⏳ Olinmoqda...' : '💾 Hozir nusxa olish'}</button>
          <button type="button" className="btn secondary" disabled={!!busy || !data?.bot} onClick={() => run('send', api.backupSend, 'Botingizga yuborildi')}>{busy === 'send' ? '⏳ Yuborilmoqda...' : '📨 Botga yuborish'}</button>
          <button type="button" className="btn secondary" disabled={!!busy} onClick={() => setAsk({ password: '' })}>⬇️ Kompyuterga yuklash</button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>🖼 Rasmlar</h3>
        <div style={{ fontSize: 16, marginBottom: 12 }}>
          Mahsulot va banner rasmlari alohida fayllarda saqlanadi. Har kecha botingizga faqat yangi qo'shilgan rasmlar keladi. Botdagi hamma rasm faylini saqlang, birortasini o'chirmang.
        </div>
        {ph && (
          <div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.8, marginBottom: 12 }}>
            {ph.total === 0 ? <div>Hali rasm qo'yilmagan</div> : (
              <>
                <div>🖼 Jami {ph.total} ta rasm ({ph.mb} MB)</div>
                {data.bot && <div>{ph.unsent ? `⏳ ${ph.unsent} ta rasm hali botga bormagan, kechasi o'zi boradi` : '✅ Hammasi botingizda bor'}</div>}
                {ph.missing > 0 && <div style={{ color: 'var(--red)' }}>⚠️ {ph.missing} ta rasm yo'qolgan. «Rasmlarni tiklash» orqali qaytaring</div>}
              </>
            )}
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn" disabled={!!busy || !data?.bot || !ph?.have} onClick={() => run('photos-send', photosSend)}>{busy === 'photos-send' ? '⏳ Yuborilmoqda...' : '📨 Hamma rasmni botga yuborish'}</button>
          <button type="button" className="btn secondary" disabled={!!busy || !ph?.have} onClick={() => run('photos-file', photosDownload)}>{busy === 'photos-file' ? '⏳ Tayyorlanmoqda...' : '⬇️ Kompyuterga yuklash'}</button>
          <label className="btn secondary" style={{ cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
            {busy === 'photos-in' ? '⏳ Yuklanmoqda...' : '♻️ Rasmlarni tiklash'}
            <input type="file" multiple accept=".posway,application/gzip" style={{ display: 'none' }} disabled={!!busy} onChange={onPhotoFiles} />
          </label>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>♻️ Nusxadan tiklash</h3>
        <div style={{ fontSize: 16, marginBottom: 12 }}>Faqat ma'lumot buzilsa yoki yo'qolsa kerak bo'ladi. Posway tanlangan kundagi holatiga qaytadi.</div>
        {!data && <div>Yuklanmoqda...</div>}
        {data?.items.length === 0 && <div style={{ color: 'var(--text-dim)', marginBottom: 10 }}>Hali nusxa yo'q</div>}
        {visible.map((b) => (
          <div key={b.id} className="offline-row">
            <div>
              <b>{when(b.created_at)}</b> · {REASONS[b.reason] || b.reason}
              <div style={{ fontSize: 14, color: 'var(--text-dim)' }}>{short(b.info)}</div>
            </div>
            <div className="offline-row-right"><button type="button" className="btn secondary" disabled={!!busy} onClick={() => check({ id: b.id })}>Tiklash</button>
              {b.id !== lastNightlyId && <button type="button" className="btn secondary" style={{ color: 'var(--red)' }} title="Nusxani o'chirish" disabled={!!busy} onClick={() => remove(b)}>🗑 O'chirish</button>}
            </div>
          </div>
        ))}
        {items.length > 3 && <button type="button" className="btn secondary" style={{ display: 'block', marginTop: 12 }} onClick={() => setShowAll(!showAll)}>{showAll ? 'Yashirish' : `Hammasini ko'rsatish (${items.length} ta)`}</button>}
        {lastNightlyId && <div style={{ fontSize: 15, color: 'var(--text-dim)', marginTop: 10 }}>🔒 Oxirgi kechki nusxa o'chirilmaydi — Posway'ni shu qutqaradi.</div>}
        <label className="btn secondary" style={{ display: 'inline-block', marginTop: 14, cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
          📂 Botdan kelgan fayldan tiklash
          <input type="file" accept=".posway,application/gzip" style={{ display: 'none' }} disabled={!!busy} onChange={onFile} />
        </label>
      </div>

      {plan && (
        <div className="modal-overlay" style={{ zIndex: 210 }}>
          <form className="modal" style={{ maxWidth: 640 }} onSubmit={restore}>
            <h3 style={{ marginTop: 0 }}>♻️ {when(plan.created_at)} dagi holatga qaytarish</h3>
            <table className="xl-table xl-flat">
              <thead><tr><th></th><th>Hozir</th><th>Tiklangach</th></tr></thead>
              <tbody>
                {ROWS.map(([label, f]) => {
                  const a = f(plan.now);
                  const b = f(plan.info);
                  return <tr key={label}><td>{label}</td><td>{a}</td><td style={{ fontWeight: 800, color: a === b ? undefined : 'var(--red)' }}>{b}</td></tr>;
                })}
              </tbody>
            </table>
            <div className="card" style={{ margin: '14px 0', borderColor: 'var(--red)', borderWidth: 2, fontSize: 16, fontWeight: 700 }}>
              ⚠️ {when(plan.created_at)} dan keyin yozilgan sotuv, kirim, qarz va to'lovlar Posway'dan yo'qoladi. Hozirgi holat avval o'zi nusxalanadi, keyin qaytarsa bo'ladi.
            </div>
            <div className="form-row">
              <label>Tasdiqlash uchun parolingiz</label>
              <input type="password" autoFocus autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            {planErr && <div style={{ color: 'var(--red)', fontWeight: 700, marginBottom: 10 }}>❌ {planErr}</div>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={busy === 'restore'} onClick={() => setPlan(null)}>Bekor qilish</button>
              <button className="btn danger" style={{ flex: 1 }} disabled={busy === 'restore' || !password}>{busy === 'restore' ? '⏳ Tiklanmoqda...' : 'Tiklash'}</button>
            </div>
          </form>
        </div>
      )}
      {ask && (
        <div className="modal-overlay">
          <form className="modal" onSubmit={download} style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>⬇️ Nusxani yuklab olish</h3>
            <p>Faylda butun do'kon bor: mijozlar, qarzlar, savdo. Uni hech kimga bermang.</p>
            <div className="form-row"><label>Parolingiz</label><input type="password" autoFocus autoComplete="current-password" required value={ask.password} onChange={(e) => setAsk({ password: e.target.value })} /></div>
            {ask.error && <div style={{ color: 'var(--red)', fontWeight: 700, marginBottom: 10 }}>❌ {ask.error}</div>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setAsk(null)}>Yopish</button>
              <button className="btn" style={{ flex: 1 }} disabled={busy === 'file' || !ask.password}>{busy === 'file' ? 'Tayyorlanmoqda...' : 'Yuklab olish'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
