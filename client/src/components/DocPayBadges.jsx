import React from 'react';
import { som } from '../lib/som.js';

// (2026-12-25) Kirim qanday to'langani: bitta tur — belgi, aralash — har birining summasi.
const KINDS = [['naqd', '💵 Naqd', 'green'], ['karta', '💳 Karta', 'blue'], ['nasiya', '📒 Nasiya (qarz)', 'red']];
export default function DocPayBadges({ items }) {
  // Turi yozilmagan eski yozuv ham qarz hisoblanadi (server bilan bir xil).
  const kind = (t) => (t === 'naqd' || t === 'karta' ? t : 'nasiya');
  const sums = KINDS.map(([k, name, color]) => ({ k, name, color, sum: (items || []).reduce((s, i) => s + (kind(i.payment_type) === k ? Number(i.amount) || 0 : 0), 0) })).filter((x) => x.sum > 0);
  if (!sums.length) return null;
  if (sums.length === 1) return <span className={`badge ${sums[0].color}`}>{sums[0].name}</span>;
  return <span className="pay-mix"><span className="badge">🔀 Aralash</span>{sums.map((x) => <span key={x.k} className={`badge ${x.color}`}>{x.name}: {som(x.sum)}</span>)}</span>;
}
