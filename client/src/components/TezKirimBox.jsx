import React from 'react';
import MoneyInput from './MoneyInput.jsx';
import { nameKey } from '../lib/dupMatch.js';

// ---------------------------------------------------------------------
// Claude/ChatGPT orqali kelgan kirim qatorlari uchun yordamchi bo'laklar.
// (2026-12-15) Posway ichidagi pullik AI («Tez kirim» va rasmdan o'qish)
// olib tashlandi: ovoz va rasm bilan kirim Claude/ChatGPT orqali qilinadi.
// ---------------------------------------------------------------------

// AI: «o'xshash mahsulot bor — qaysi biri?» (yangi mahsulot qatorida).
export function AiCandidatesHint({ line, onPatch }) {
  if (!line.isNew || !line.ai_candidates || line.ai_candidates.length === 0) return null;
  return (
    <div className="ai-hint">
      🤖 {line.ai_note || "Posway'da o'xshash mahsulot bor"} — bosib tanlang:
      <div>
        {line.ai_candidates.map((c) => (
          <button key={c.id} type="button" className="btn secondary" onClick={() => onPatch({ isNew: false, product_id: String(c.id), ai_candidates: [], ai_note: '', ai_sale_price: line.new_product_sale_price || '' })}>
            {c.name}{c.brand ? ` (${c.brand})` : ''}{c.qty != null ? ` — hozir ${c.qty}` : ''}
          </button>
        ))}
        <button type="button" className="btn" onClick={() => onPatch({ ai_candidates: [], ai_note: '', dup_ok: nameKey(line.new_product_name) })}>🆕 Yo'q, yangi mahsulot</button>
      </div>
    </div>
  );
}

// Mavjud mahsulot: aytilgan yangi sotish narxi.
export function AiSalePriceRow({ line, onPatch, note }) {
  if (line.isNew || !line.product_id || line.ai_sale_price === undefined || line.ai_sale_price === '') return null;
  return (
    <div className="form-row" style={{ marginTop: 8 }}>
      <label>🏷 Yangi sotish narxi{note ? ` — ${note}` : ''}</label>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <MoneyInput value={line.ai_sale_price} onFocus={(e) => e.target.select()} onChange={(v) => onPatch({ ai_sale_price: v })} />
        <button type="button" className="btn secondary" onClick={() => onPatch({ ai_sale_price: '' })} title="Eski sotish narxi qolsin">✕ Eskisi qolsin</button>
      </div>
    </div>
  );
}
