import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { SCRIPTS } from '../lib/alifbo.js';
import { THEMES, FONTS, SIZES, applyTheme } from '../lib/theme.js';

// (2026-12-22) Mavzu, shrift va yozuv kattaligi. Bosilishi bilan ko'rinadi va saqlanadi.
function Swatch({ t, on, onClick, disabled }) {
  const [side, bg, panel, accent, text] = t.c;
  return (
    <button type="button" className={`th-card${on ? ' is-on' : ''}`} aria-pressed={on} disabled={disabled} onClick={onClick}>
      <span className="th-pic" style={{ background: bg }} aria-hidden="true">
        <span style={{ background: side }} />
        <span style={{ background: panel }}><i style={{ background: text }} /><i style={{ background: text, width: '45%' }} /><b style={{ background: accent }} /></span>
      </span>
      <strong>{t.name}{on ? ' ✓' : ''}</strong>
      <small>{t.hint}</small>
    </button>
  );
}

export default function ThemeSettings() {
  const { user, setUi } = useAuth();
  const ui = { theme: 'klassika', font: 'oddiy', size: 'oddiy', til: 'lotin', ...(user.ui || {}) };
  const [error, setError] = useState('');
  const [shop, setShop] = useState(null);
  const admin = user.role === 'admin';
  useEffect(() => { if (admin) api.webShop().then((r) => setShop(r.settings.theme)).catch(() => {}); }, [admin]);

  async function set(patch) {
    const next = { ...ui, ...patch };
    applyTheme(next); // darrov ko'rinadi
    setError('');
    try { setUi(await api.saveUi(next)); } catch (e) { applyTheme(ui); setError(e.message); }
  }
  async function setShopTheme(theme) {
    const old = shop;
    setShop(theme);
    setError('');
    try { await api.saveWebShop({ theme }); } catch (e) { setShop(old); setError(e.message); }
  }
  return (
    <div style={{ maxWidth: 980 }}>
      <p style={{ marginTop: 0, color: 'var(--text-dim)' }}>Faqat sizga ko'rinadi, boshqa xodimlar o'zinikini tanlaydi. Chek va etiketka o'zgarmaydi.</p>
      {error && <div className="badge red" style={{ marginBottom: 12 }}>{error}</div>}
      <h3>Yozuv (alifbo)</h3>
      <div className="th-grid" translate="no">
        {SCRIPTS.map((s) => <button key={s.key} type="button" lang={{ kirill: 'uz-Cyrl', rus: 'ru' }[s.key] || 'uz-Latn'} className={`th-card${ui.til === s.key ? ' is-on' : ''}`} aria-pressed={ui.til === s.key} onClick={() => set({ til: s.key })}><strong>{s.name}{ui.til === s.key ? ' ✓' : ''}</strong><small>{s.hint}</small></button>)}
      </div>
      <p style={{ color: 'var(--text-dim)' }}>Mahsulot va mijoz nomlari qanday yozilgan bo'lsa, shunday qoladi. Qidiruv hamma alifboda ishlaydi.</p>
      <h3>Rang</h3>
      <div className="th-grid">{THEMES.map((t) => <Swatch key={t.key} t={t} on={ui.theme === t.key} onClick={() => set({ theme: t.key })} />)}</div>
      <h3>Shrift</h3>
      <div className="th-grid">
        {FONTS.map((f) => (
          <button key={f.key} type="button" className={`th-card${ui.font === f.key ? ' is-on' : ''}`} aria-pressed={ui.font === f.key} style={{ fontFamily: f.family }} onClick={() => set({ font: f.key })}>
            <strong>{f.name}{ui.font === f.key ? ' ✓' : ''}</strong>
            <span className="th-font">Balon Nexia<br />150 000 so'm</span>
          </button>
        ))}
      </div>
      <h3>Yozuv kattaligi</h3>
      <div className="th-grid">
        {SIZES.map((z) => <button key={z.key} type="button" className={`th-card${ui.size === z.key ? ' is-on' : ''}`} aria-pressed={ui.size === z.key} onClick={() => set({ size: z.key })}><strong style={{ fontSize: 18 * z.zoom }}>{z.name}{ui.size === z.key ? ' ✓' : ''}</strong></button>)}
      </div>
      {admin && shop && (
        <>
          <h3>Onlayn magazin rangi</h3>
          <p style={{ marginTop: 0, color: 'var(--text-dim)' }}>Buni hamma mijozlar ko'radi.</p>
          <div className="th-grid">{THEMES.map((t) => <Swatch key={t.key} t={t} on={shop === t.key} onClick={() => setShopTheme(t.key)} />)}</div>
        </>
      )}
    </div>
  );
}
