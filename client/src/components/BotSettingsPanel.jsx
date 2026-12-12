import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

// ---------------------------------------------------------------------
// Telegram bot sozlamalari va hamma ulangan mijozlarga xabar yuborish.
// (2026-12-12) Mijozlar sahifasidagi oynadan Sozlamalar → "🤖 Telegram bot"
// bo'limiga ko'chirildi. Ichidagi hamma narsa avvalgidek.
// ---------------------------------------------------------------------
function fmtWhen(iso) {
  return iso ? new Date(iso).toLocaleString('uz-UZ') : '';
}

export default function BotSettingsPanel() {
  const [info, setInfo] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [newsText, setNewsText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  function loadInfo() {
    api.getBotSettings()
      .then((d) => {
        setInfo(d);
        setForm(d.settings);
        setNewsText((t) => t || d.settings.news_text || '');
      })
      .catch((e) => setError(e.message || "Ma'lumotni olib bo'lmadi"));
  }
  useEffect(loadInfo, []);

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.saveBotSettings(form);
      loadInfo();
      alert('Saqlandi ✅');
    } catch (err) {
      alert(err.message || 'Saqlashda xatolik yuz berdi');
    } finally {
      setSaving(false);
    }
  }

  async function handleBroadcast() {
    const count = info?.stats?.linked || 0;
    if (!newsText.trim()) return;
    if (count === 0) {
      alert('Hali hech bir mijoz botga ulanmagan.');
      return;
    }
    if (!confirm(`Bu xabar botga ulangan ${count} ta mijozning HAMMASIGA yuboriladi. Yuborasizmi?`)) return;
    setSending(true);
    try {
      const r = await api.botBroadcast(newsText);
      alert(`Yuborildi: ${r.sent} ta${r.failed ? `, yetib bormadi: ${r.failed} ta (botni bloklagan)` : ''}`);
      loadInfo();
    } catch (err) {
      alert(err.message || 'Yuborishda xatolik yuz berdi');
    } finally {
      setSending(false);
    }
  }

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  return (
    <div style={{ maxWidth: 980 }}>
      <div>
        <div style={{ fontSize: 15, color: 'var(--text-dim)' }}>Mijozlar uchun bot: ertalabki xabar, qarz eslatmasi, chek va to'lov xabarlari, hammaga yangilik yuborish.</div>

        {error && <div className="badge red" style={{ marginTop: 12 }}>{error}</div>}
        {!info && !error && <div style={{ marginTop: 12 }}>Yuklanmoqda...</div>}

        {info && form && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, margin: '14px 0' }}>
              <div className="stat-card">
                <div className="label">Bot holati</div>
                <div className="value" style={{ fontSize: 22, color: info.configured ? 'var(--green)' : 'var(--red)' }}>{info.configured ? 'Ishlayapti' : "O'chiq"}</div>
              </div>
              <div className="stat-card">
                <div className="label">Ulangan mijozlar</div>
                <div className="value" style={{ fontSize: 22 }}>{info.stats.linked} ta</div>
                <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>Shundan bot orqali yangi qo'shilgan: {info.stats.fromBot}</div>
              </div>
              <div className="stat-card">
                <div className="label">Botni bloklaganlar</div>
                <div className="value" style={{ fontSize: 22 }}>{info.stats.blocked} ta</div>
              </div>
              <div className="stat-card">
                <div className="label">Oxirgi ertalabki xabar</div>
                <div style={{ fontSize: 15, fontWeight: 700 }}>
                  {info.lastDaily ? fmtWhen(info.lastDaily.at) : "Hali yuborilmagan"}
                </div>
                {info.lastDaily?.result && (
                  <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>
                    Salom: {info.lastDaily.result.greetings}, eslatma: {info.lastDaily.result.reminders}
                  </div>
                )}
              </div>
            </div>

            <div className="card" style={{ marginBottom: 14 }}>
              <h4 style={{ marginTop: 0 }}>📢 Hamma ulangan mijozlarga xabar</h4>
              <textarea rows={3} value={newsText} onChange={(e) => setNewsText(e.target.value)} style={{ width: '100%' }} />
              <div style={{ fontSize: 13, color: 'var(--text-dim)', margin: '6px 0 10px' }}>
                {'{kanal}'}, {'{dokon}'}, {'{telefon}'}, {'{telegram}'} — o'z qiymati bilan almashtiriladi.
                {info.lastBroadcast && ` Oxirgi marta: ${fmtWhen(info.lastBroadcast.at)} (${info.lastBroadcast.result?.sent || 0} ta).`}
              </div>
              <button type="button" className="btn" disabled={sending || !newsText.trim()} onClick={handleBroadcast}>
                {sending ? 'Yuborilmoqda...' : `Yuborish (${info.stats.linked} ta mijozga)`}
              </button>
            </div>

            <form className="card" onSubmit={handleSave}>
              <h4 style={{ marginTop: 0 }}>⚙️ Sozlamalar</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', columnGap: 16 }}>
                <div className="form-row"><label>Do'kon nomi (xabarlarda)</label><input value={form.shop_name} onChange={set('shop_name')} /></div>
                <div className="form-row"><label>Telegram kanal havolasi</label><input value={form.channel_url} onChange={set('channel_url')} placeholder="https://t.me/..." /></div>
                <div className="form-row"><label>Aloqa telefoni</label><input value={form.contact_phone} onChange={set('contact_phone')} /></div>
                <div className="form-row"><label>Aloqa Telegram</label><input value={form.contact_telegram} onChange={set('contact_telegram')} placeholder="https://t.me/..." /></div>
              </div>

              <div style={{ display: 'grid', gap: 8, margin: '6px 0 14px' }}>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700 }}>
                  <input type="checkbox" checked={form.greeting_enabled} onChange={set('greeting_enabled')} style={{ width: 20, height: 20 }} />
                  Har kuni ertalab "Xayrli tong" xabari
                </label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700 }}>
                  <input type="checkbox" checked={form.reminders_enabled} onChange={set('reminders_enabled')} style={{ width: 20, height: 20 }} />
                  Qarz muddati eslatmasi (muddatidan 1 kun oldin; o'tgan bo'lsa har 3 kunda)
                </label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700 }}>
                  <input type="checkbox" checked={form.notify_sales} onChange={set('notify_sales')} style={{ width: 20, height: 20 }} />
                  Har bir xariddan keyin mijozga chek xabari
                </label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700 }}>
                  <input type="checkbox" checked={form.notify_payments} onChange={set('notify_payments')} style={{ width: 20, height: 20 }} />
                  Qarz to'langanda mijozga xabar
                </label>
              </div>

              <div className="form-row">
                <label>"Xayrli tong" matni ({'{ism}'} — mijoz ismi)</label>
                <textarea rows={6} value={form.greeting_text} onChange={set('greeting_text')} />
              </div>
              <div className="form-row">
                <label>Yangilik xabarining standart matni (botdagi /yangilik ham shuni yuboradi)</label>
                <textarea rows={2} value={form.news_text} onChange={set('news_text')} />
              </div>
              <button className="btn" disabled={saving}>{saving ? 'Saqlanmoqda...' : 'Saqlash'}</button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
