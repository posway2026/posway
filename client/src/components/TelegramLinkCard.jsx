import React, { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';

// (2026-12-10) Xodimni Telegram'ga bog'lash — botdagi "📱 Posway" (Mini App)
// tugmasi shu xodim nomidan parolsiz ochilishi uchun.
export default function TelegramLinkCard() {
  const { user, refreshUser } = useAuth();
  const [code, setCode] = useState(null);
  const [busy, setBusy] = useState(false);

  async function getCode() {
    setBusy(true);
    try {
      setCode(await api.telegramLinkCode());
    } catch (e) {
      alert(e.message || 'Xatolik');
    } finally {
      setBusy(false);
    }
  }

  async function unlink() {
    if (!confirm("Telegram bog'lanishi uzilsinmi? Mini App'dan parolsiz kirib bo'lmaydi.")) return;
    try {
      await api.telegramUnlink();
      await refreshUser();
    } catch (e) {
      alert(e.message || 'Xatolik');
    }
  }

  return (
    <div className="card" style={{ maxWidth: 720 }}>
      <h3 style={{ marginTop: 0 }}>📱 Telegram'ga ulash (Mini App)</h3>
      <div style={{ color: 'var(--text-dim)', marginBottom: 10 }}>
        Ulangandan keyin botdagi «📱 Posway» tugmasi telefonda Posway'ni <b>parolsiz</b> ochadi — sotuv, kirim, mahsulotlar va mijozlar. Chek va etiketka kassa kompyuteridagi printerdan chiqadi.
      </div>
      {user?.telegram_linked ? (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="badge green">✅ Telegram ulangan</span>
          <button type="button" className="btn secondary" onClick={getCode} disabled={busy}>Boshqa telefonga ulash</button>
          <button type="button" className="btn danger" onClick={unlink}>Uzish</button>
        </div>
      ) : (
        <button type="button" className="btn" onClick={getCode} disabled={busy}>📱 Telegram'ga ulash</button>
      )}
      {code && (
        <div style={{ marginTop: 14, padding: 14, border: '2px dashed var(--accent)', borderRadius: 10 }}>
          <div style={{ fontWeight: 800, marginBottom: 6 }}>Telefonda shu havolani oching (10 daqiqa amal qiladi):</div>
          <a href={code.link} target="_blank" rel="noreferrer" style={{ fontSize: 18, fontWeight: 800, wordBreak: 'break-all' }}>{code.link}</a>
          <div style={{ marginTop: 8 }}>yoki botga yozing: <b style={{ fontFamily: 'monospace', fontSize: 20 }}>/ulash {code.code}</b></div>
          <button type="button" className="btn secondary" style={{ marginTop: 10 }} onClick={async () => { await refreshUser(); setCode(null); }}>Uladim — tekshirish</button>
        </div>
      )}
    </div>
  );
}
