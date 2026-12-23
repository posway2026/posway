import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import { som } from '../lib/som.js';

export const GOODS_CHANGED = 'posway:goods-money';
export function useOpenGoods() {
  const [v, setV] = useState({ trips: [], advances: [] });
  useEffect(() => {
    const load = () => api.goodsOpen().then(setV).catch(() => {});
    load();
    const t = setInterval(load, 10 * 60 * 1000);
    window.addEventListener(GOODS_CHANGED, load);
    return () => { clearInterval(t); window.removeEventListener(GOODS_CHANGED, load); };
  }, []);
  return v;
}

// Yuk kirim oynasida: oldindan to'lov va yukka olingan pulga ulash (ixtiyoriy).
// Kirimning o'zi, kassa va qarz hisobi bundan o'zgarmaydi.
export default function GoodsMoneyLink({ supplier, open, value, onChange }) {
  const low = (x) => String(x || '').trim().toLowerCase();
  const mine = open.advances.filter((a) => low(a.supplier_name) === low(supplier));
  useEffect(() => {
    if (mine.length && value.advance_id === undefined) onChange({ ...value, advance_id: mine[0].id });
    if (!mine.length && value.advance_id) onChange({ ...value, advance_id: undefined });
  }, [mine.length, supplier]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!mine.length && !open.trips.length) return null;
  return (
    <div className="gm-link">
      {mine.length > 0 && (
        <label>⏳ Oldindan to'langan:
          <select value={value.advance_id || ''} onChange={(e) => onChange({ ...value, advance_id: Number(e.target.value) || null })}>
            {mine.map((a) => <option key={a.id} value={a.id}>{som(a.left_total)}{a.goods ? `, ${a.goods}` : ''} ({a.left.naqd > 0 ? 'naqd' : ''}{a.left.naqd > 0 && a.left.karta > 0 ? ' + ' : ''}{a.left.karta > 0 ? 'karta' : ''})</option>)}
            <option value="">Bu mahsulot unga tegishli emas</option>
          </select>
          {value.advance_id ? <small>To'lov turida shu qismini naqd/karta qilib yozing, nasiya qilmang: qarzga yozilib qolmasin.</small> : null}
        </label>
      )}
      {open.trips.length > 0 && (
        <label>🚚 Mahsulotga olingan puldanmi?
          <select value={value.trip_id || ''} onChange={(e) => onChange({ ...value, trip_id: Number(e.target.value) || null })}>
            <option value="">Yo'q, kassadan</option>
            {open.trips.map((t) => <option key={t.id} value={t.id}>№{t.id} {t.taken_by}: {som(t.naqd + t.karta)} olgan</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

// Har sahifa tepasida: kelish kuni o'tgan oldindan to'lov.
export function GoodsMoneyAlert() {
  const { advances } = useOpenGoods();
  const at = useLocation().pathname;
  const late = advances.filter((a) => a.late !== null);
  if (!late.length || at === '/yuk-puli' || at === '/sotuv') return null;
  return (
    <Link to="/yuk-puli?bolim=avans" className="transfer-notice">
      <span>⏳ Oldindan to'langan mahsulot kelmadi: {late.slice(0, 2).map((a) => `${a.supplier_name} ${som(a.left_total)}${a.late > 0 ? ` (${a.late} kun o'tdi)` : ' (bugun)'}`).join(', ')}{late.length > 2 ? ` va yana ${late.length - 2} ta` : ''}</span>
      <b>Ko'rish ›</b>
    </Link>
  );
}

// (2026-12-24) Almashtirishga ketgan, hali kelmagan mahsulot — kelguncha tepada turadi.
export function ExchangeAlert() {
  const [list, setList] = useState([]);
  const at = useLocation();
  useEffect(() => {
    const load = () => api.exchanges().then(setList).catch(() => {});
    load();
    const t = setInterval(load, 10 * 60 * 1000);
    window.addEventListener(GOODS_CHANGED, load);
    return () => { clearInterval(t); window.removeEventListener(GOODS_CHANGED, load); };
  }, []);
  if (!list.length || at.pathname === '/sotuv') return null;
  const x = list[list.length - 1];
  return (
    <Link to={`/taminotchilar?almashtirish=${x.id}`} className="transfer-notice">
      <span>🔄 Almashtirishga ketgan, hali kelmagan: {x.supplier_name}, {x.items.map((i) => `${i.product_name} ×${i.quantity}`).join(', ')}{list.length > 1 ? ` va yana ${list.length - 1} ta` : ''}</span>
      <b>Keldi ›</b>
    </Link>
  );
}
