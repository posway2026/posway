import React, { useMemo } from 'react';

// ---------------------------------------------------------------------
// (2026-12-08) TA'MINOTCHI MAYDONI — nom + telefon.
//
// Bitta odam ikki marta yozilib qolmasligi uchun ("Farxod" / "Farxod " /
// "Farhod"):
//  - ro'yxatdan tanlash mumkin (yozayotganda takliflar chiqadi);
//  - yozilgan nom mavjudiga o'xshasa — "Shumi?" deb so'raladi;
//  - telefon yozilsa va u boshqa ta'minotchiniki bo'lsa — yozuv o'shanga
//    tushishi oldindan aytiladi (server ham shunday qiladi).
// `suppliers` = [{ supplier_name, phone }]
// ---------------------------------------------------------------------

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[ʻʼ'`‘’]/g, '')
    .replace(/h/g, 'x')
    .replace(/[^a-zа-яё0-9]/gi, '');
}

function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

const digits9 = (p) => {
  const d = String(p || '').replace(/\D/g, '');
  return d.length >= 9 ? d.slice(-9) : '';
};

export default function SupplierInput({ name, phone, onName, onPhone, suppliers = [], required = true, listId = 'supplier-input-list' }) {
  const info = useMemo(() => {
    const clean = String(name || '').replace(/\s+/g, ' ').trim();
    const exact = suppliers.find((s) => s.supplier_name.replace(/\s+/g, ' ').trim().toLowerCase() === clean.toLowerCase());
    const pk = digits9(phone);
    const byPhone = pk ? suppliers.find((s) => digits9(s.phone) === pk) : null;
    let similar = [];
    if (clean && !exact) {
      const n = norm(clean);
      similar = suppliers.filter((s) => {
        const m = norm(s.supplier_name);
        return n && m && (m === n || (n.length >= 3 && lev(n, m) <= (n.length > 6 ? 2 : 1)) || (n.length >= 4 && (m.startsWith(n) || n.startsWith(m))));
      }).slice(0, 3);
    }
    return { clean, exact, byPhone, similar, phoneShort: phone && String(phone).replace(/\D/g, '').length > 0 && String(phone).replace(/\D/g, '').length < 9 };
  }, [name, phone, suppliers]);

  return (
    <div className="form-row">
      <label>Ta'minotchi {required ? '*' : '(ixtiyoriy)'}</label>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', gap: 8 }}>
        <input
          required={required}
          list={listId}
          value={name}
          onChange={(e) => onName(e.target.value)}
          onBlur={() => {
            // Mavjud ta'minotchi tanlansa — telefoni ham qo'yiladi.
            const ex = suppliers.find((s) => s.supplier_name.trim().toLowerCase() === String(name || '').trim().toLowerCase());
            if (ex && ex.phone && !phone && onPhone) onPhone(ex.phone);
          }}
          placeholder="Nomi (masalan: Farxod aka)"
        />
        {onPhone && (
          <input value={phone || ''} onChange={(e) => onPhone(e.target.value)} placeholder="Telefon (ixtiyoriy)" inputMode="tel" />
        )}
      </div>
      <datalist id={listId}>
        {suppliers.map((s) => <option key={s.supplier_name} value={s.supplier_name}>{s.phone || ''}</option>)}
      </datalist>
      {info.byPhone && info.byPhone.supplier_name.trim().toLowerCase() !== info.clean.toLowerCase() && (
        <div className="supplier-hint warn">
          📞 Bu raqam «{info.byPhone.supplier_name}» ta'minotchiniki — yozuv o'shanga tushadi.
          <button type="button" className="btn secondary" onClick={() => onName(info.byPhone.supplier_name)}>«{info.byPhone.supplier_name}» ni tanlash</button>
        </div>
      )}
      {!info.byPhone && info.similar.length > 0 && (
        <div className="supplier-hint warn">
          ⚠️ O'xshash ta'minotchi bor — shumi?
          {info.similar.map((s) => (
            <button key={s.supplier_name} type="button" className="btn secondary" onClick={() => { onName(s.supplier_name); if (onPhone && s.phone && !phone) onPhone(s.phone); }}>
              {s.supplier_name}{s.phone ? ` · ${s.phone}` : ''}
            </button>
          ))}
          <span style={{ fontSize: 13 }}>Yo'q bo'lsa — yangi ta'minotchi bo'lib yoziladi.</span>
        </div>
      )}
      {info.exact && <div className="supplier-hint ok">✅ Mavjud ta'minotchi{info.exact.phone ? ` · ${info.exact.phone}` : ''}</div>}
      {!info.exact && info.clean && info.similar.length === 0 && !info.byPhone && <div className="supplier-hint">🆕 Yangi ta'minotchi bo'lib yoziladi</div>}
      {info.phoneShort && <div className="supplier-hint warn">⚠️ Telefon to'liq emas — kamida 9 ta raqam</div>}
    </div>
  );
}
