import React from 'react';
import { markupPrice } from '../lib/markup.js';

// (2026-12-15) Sotish narxi katagi tagida: foiz jadvali nima deydi.
export default function MarkupHint({ cfg, cost, value, onUse }) {
  if (!cfg || cfg.mode !== 'table' || !(Number(cost) > 0)) return null;
  const m = markupPrice(cfg, cost);
  if (!m) return <div className="markup-hint">💰 Jadvalda bu tan narx uchun foiz yo'q — narxni o'zingiz yozing</div>;
  const text = `${m.price.toLocaleString('uz-UZ')} so'm`;
  if (Math.round(Number(value) || 0) === m.price) return <div className="markup-hint is-ok">💰 Jadval bo'yicha: +{m.percent}%</div>;
  return (
    <button type="button" className="markup-hint markup-hint--btn" onClick={() => onUse(String(m.price))}>
      💰 Jadval bo'yicha +{m.percent}% = <b>{text}</b> — qo'yish
    </button>
  );
}
