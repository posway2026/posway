import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

// (2026-12-21) Shu filialning boti, egalari va zakas guruhi — hammasi Posway
// ichidan ulanadi. Token kiritilgach sahifaga qaytib chiqmaydi.
export default function BotConnect() {
  const [s, setS] = useState(null);
  const [token, setToken] = useState('');
  const [editing, setEditing] = useState(false);
  const [link, setLink] = useState(null); // { kind, link, command }
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.botStatus().then(setS).catch((e) => setMsg('❌ ' + e.message));
  useEffect(() => { load(); }, []);
  // Havola ochiq turganda ulanganini o'zi ko'rsatadi.
  useEffect(() => {
    if (!link) return undefined;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [link]);

  async function run(fn, done) {
    setBusy(true);
    setMsg('');
    try {
      await fn();
      if (done) setMsg(done);
      await load();
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
    setBusy(false);
  }
  async function save(e) {
    e.preventDefault();
    await run(async () => {
      try {
        await api.saveBotToken(token);
      } catch (err) {
        if (!err.data?.need_force) throw err;
        if (!window.confirm(`${err.message}\n\nBaribir shu yerga ulaymizmi?`)) throw new Error('Ulanmadi');
        await api.saveBotToken(token, true);
      }
      setToken('');
      setEditing(false);
    }, '✅ Bot ulandi. Endi egani va zakas guruhini ulang. Mijoz va xodimlar bu botda bir marta /start bosishi kerak.');
  }
  const getLink = (kind) => run(async () => setLink({ kind, ...(await api.botCode(kind)) }));
  const copy = (text) => navigator.clipboard?.writeText(text).then(() => setMsg('✅ Nusxalandi')).catch(() => {});

  if (!s) return <div className="card">{msg || 'Yuklanmoqda...'}</div>;
  const showForm = editing || !s.configured;
  const linkBox = (kind) => link?.kind === kind && (
    <div className="bot-link">
      <a className="btn" style={{ textDecoration: "none" }} href={link.link} target="_blank" rel="noreferrer">Telegram'da ochish</a>
      <button type="button" className="btn secondary" onClick={() => copy(link.link)}>Havolani nusxalash</button>
      <div className="dim-line">
        {kind === 'ega' ? "Ega bo'ladigan odam havolani o'z Telegram'ida ochib, «Start» bossin." : "Guruhni tanlang, bot o'zi qo'shilib ulanadi."} Havola 10 daqiqa va bir marta ishlaydi.
      </div>
    </div>
  );

  return (
    <div className="card" style={{ maxWidth: 820, marginBottom: 16 }}>
      <h3 style={{ marginTop: 0 }}>🤖 Bot{s.multi ? ` — ${s.branch}` : ''}</h3>
      {msg && <div style={{ marginBottom: 12, fontWeight: 700, color: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</div>}

      {s.configured && (
        <div className="transfer-row" style={{ borderTop: 0 }}>
          <div>
            <b>@{s.username}</b>{' '}
            {s.ok ? <span className="badge green">Ishlayapti</span> : <span className="badge red">Ishlamayapti</span>}
            {s.shared_from && <div className="dim-line">Bu «{s.shared_from}» filialining boti. Xohlasangiz, shu filialga alohida bot ulang.</div>}
            {s.problem && <div style={{ color: 'var(--red)', fontWeight: 700 }}>{s.problem}</div>}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!editing && <button type="button" className="btn secondary" onClick={() => setEditing(true)}>{s.shared_from ? 'Alohida bot ulash' : 'Botni almashtirish'}</button>}
            {s.own && <button type="button" className="btn danger" disabled={busy} onClick={() => window.confirm(s.main ? "Bot uzilsinmi?" : "Bot uzilsinmi?\n\nBu filial asosiy filial botida ishlay boshlaydi.") && run(() => api.removeBot(), '✅ Bot uzildi')}>Uzish</button>}
          </div>
        </div>
      )}

      {showForm && (
        <form onSubmit={save} style={{ marginBottom: 14 }}>
          <ol className="bot-steps">
            <li>Telegram'da <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather</a> ni oching va <b>/newbot</b> deb yozing.</li>
            <li>Bot nomini, keyin <b>bot</b> bilan tugaydigan manzilini yozing.</li>
            <li>BotFather bergan tokenni nusxalab, shu yerga qo'ying. Uni hech kimga bermang.</li>
          </ol>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <input type="password" autoComplete="off" required aria-label="Bot tokeni" placeholder="Token" value={token} onChange={(e) => setToken(e.target.value)} style={{ flex: '1 1 280px' }} />
            <button className="btn" disabled={busy}>{busy ? 'Ulanmoqda...' : 'Botni ulash'}</button>
            {editing && <button type="button" className="btn secondary" onClick={() => { setEditing(false); setToken(''); }}>Bekor qilish</button>}
          </div>
        </form>
      )}

      {s.configured && (
        <>
          <div className="transfer-row">
            <div>
              <b>👤 Bot egalari</b>
              <div className="dim-line">Hisobot, ogohlantirish va zaxira nusxa shularga boradi.</div>
            </div>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => getLink('ega')}>+ Ega ulash</button>
          </div>
          {linkBox('ega')}
          {s.owners.length === 0 && <div style={{ color: 'var(--red)', fontWeight: 700 }}>Hali ega ulanmagan</div>}
          {s.owners.map((o) => (
            <div key={o.id} className="bot-owner">
              <span>{o.name || 'Ega'} <span className="dim-line">ID {o.id}{o.fixed ? ' · birinchi ega (server sozlamasida)' : ''}</span></span>
              {!o.fixed && <button type="button" className="btn danger" disabled={busy} onClick={() => window.confirm(`${o.name || o.id} endi bot egasi bo'lmasinmi?`) && run(() => api.removeBotOwner(o.id), '✅ Olib tashlandi')}>✕</button>}
            </div>
          ))}

          <div className="transfer-row" style={{ marginTop: 12 }}>
            <div>
              <b>📦 Zakas guruhi</b>
              <div className="dim-line">{s.group ? <>Ulangan: <b>{s.group.title}</b></> : "Ulanmagan. Kam qolgan mahsulot xabari egasiga boradi."}</div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn secondary" disabled={busy} onClick={() => getLink('guruh')}>{s.group ? 'Boshqa guruh' : '+ Guruh ulash'}</button>
              {s.group && <button type="button" className="btn danger" disabled={busy} onClick={() => window.confirm('Zakas guruhi uzilsinmi?') && run(() => api.unlinkBotGroup(), '✅ Guruh uzildi')}>Uzish</button>}
            </div>
          </div>
          {linkBox('guruh')}
        </>
      )}
    </div>
  );
}
