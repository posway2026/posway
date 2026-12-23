import React from 'react';
import { useAuth } from '../AuthContext.jsx';

// ---------------------------------------------------------------------
// MAHSULOT STATISTIKASI VA QAYTA ZAKAZ TAHLILI
//
// Mahsulot tarixi (harakatlar jurnali) asosida: oxirgi 7 / 30 / 90 / 365
// kunda nechta sotilgani (qaytarilganlar ayirilgan holda), qancha tushum va
// foyda keltirgani, qoldiq necha kunga yetishi va qayta zakaz qilish
// arziydimi — shularni avtomatik hisoblab ko'rsatadi.
//
// Zakaz odatda 7–8 kunda yetib keladi — shu sabab qoldiq ~8 kunlik sotuvdan
// kam qolsa "hozir zakaz qiling" deyiladi.
// ---------------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000;
const LEAD_DAYS = 8;

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

function qty(n) {
  return String(Math.round(Number(n || 0) * 100) / 100);
}

function fmtDate(t) {
  const d = new Date(t);
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export function computeProductStats(product, rows, now = Date.now()) {
  const list = (rows || [])
    .map((m) => ({ ...m, t: new Date(m.created_at).getTime() }))
    .filter((m) => Number.isFinite(m.t))
    .sort((a, b) => a.t - b.t || (a.id || 0) - (b.id || 0));
  // Qaytarish yozuvida tannarx bo'lmasligi mumkin — undan oldingi oxirgi
  // sotuv tannarxi olinadi (u sotuvning o'zi qaytgan).
  let lastSaleCost = Number(product.costPrice ?? product.purchase_price ?? 0) || 0;
  for (const m of list) {
    if (m.type === 'sotuv' && m.unit_cost != null) lastSaleCost = Number(m.unit_cost) || 0;
    if (m.type === 'qaytarish' && m.unit_cost == null) m.unit_cost = lastSaleCost;
  }
  const windows = [7, 30, 90, 365];
  const out = {};
  for (const w of windows) {
    const from = now - w * DAY;
    let sold = 0;
    let revenue = 0;
    let profit = 0;
    for (const m of list) {
      if (m.t < from) continue;
      const d = Number(m.quantity_delta) || 0;
      if (m.type === 'sotuv') {
        sold += -d;
        revenue += -d * (Number(m.unit_price) || 0);
        profit += -d * ((Number(m.unit_price) || 0) - (Number(m.unit_cost) || 0));
      } else if (m.type === 'qaytarish') {
        sold -= d;
        revenue -= d * (Number(m.unit_price) || 0);
        profit -= d * ((Number(m.unit_price) || 0) - (Number(m.unit_cost) || 0));
      }
    }
    out[w] = { sold: Math.max(0, sold), revenue, profit };
  }
  // To'liq qaytgan chek sotuv hisoblanmaydi.
  const back = {};
  for (const m of list) if (m.type === 'qaytarish' && m.source_id != null) back[m.source_id] = (back[m.source_id] || 0) + (Number(m.quantity_delta) || 0);
  const sales = list.filter((m) => m.type === 'sotuv' && !(back[m.source_id] >= -(Number(m.quantity_delta) || 0) - 1e-6));
  const lastSale = sales.length ? Math.max(...sales.map((m) => m.t)) : null;
  const firstSeen = list.length ? Math.min(...list.map((m) => m.t)) : new Date(product.created_at || now).getTime();
  const ageDays = Math.max(1, (now - firstSeen) / DAY);
  const allSold = list.reduce((s, m) => {
    const d = Number(m.quantity_delta) || 0;
    if (m.type === 'sotuv') return s - d;
    if (m.type === 'qaytarish') return s - d;
    return s;
  }, 0);

  // Kunlik sotuv tezligi: oxirgi 90 kun (mahsulot yoshroq bo'lsa — uning
  // yoshi bo'yicha), 90 kunda sotuv bo'lmasa — 365 kun bo'yicha.
  // Juda yangi mahsulotda (1-2 kun) bitta sotuv tezlikni sun'iy oshirib
  // yubormasligi uchun kamida 30 kun asos qilib olinadi.
  const basis = Math.min(90, Math.max(30, ageDays));
  let dailyRate = out[90].sold / basis;
  if (dailyRate <= 0 && out[365].sold > 0) dailyRate = out[365].sold / Math.min(365, Math.max(30, ageDays));
  const stock = Math.max(0, Number(product.quantity) || 0);
  const daysLeft = dailyRate > 0 ? stock / dailyRate : null;
  const monthly = dailyRate * 30;

  let verdict;
  if (!lastSale && ageDays < 30) {
    verdict = { tone: 'dim', text: "⏳ Yangi mahsulot — hali sotilmagan, xulosa qilishga erta." };
  } else if (!lastSale || now - lastSale > 365 * DAY) {
    verdict = {
      tone: 'red',
      text: stock > 0
        ? "❌ Bir yildan beri sotilmagan. Qayta zakaz qilmang — borini sotishga harakat qiling (chegirma, boshqa joyga ko'chirish)."
        : "❌ Bir yildan beri sotilmagan. Qayta zakaz qilish arzimaydi.",
    };
  } else if (out[90].sold <= 0) {
    verdict = { tone: 'orange', text: `⚠️ Oxirgi 3 oyda sotilmadi (oxirgi sotuv: ${fmtDate(lastSale)}). Hozircha zakaz shart emas.` };
  } else if (daysLeft !== null && daysLeft <= LEAD_DAYS) {
    const suggest = Math.max(1, Math.ceil(monthly - stock));
    verdict = {
      tone: 'green',
      text: `✅ Yaxshi sotiladi va qoldiq ~${Math.max(0, Math.floor(daysLeft))} kunga yetadi — HOZIR zakaz qiling (yetib kelishi 7–8 kun). 1 oyga yetadigan zakaz ≈ ${qty(suggest)} ${product.unit || 'dona'}.`,
    };
  } else if (daysLeft !== null && daysLeft > 180) {
    verdict = { tone: 'orange', text: `🐌 Sekin sotiladi — qoldiq ~${Math.round(daysLeft / 30)} oyga yetadi. Hozir zakaz qilmang.` };
  } else if (daysLeft !== null) {
    const orderOn = now + Math.max(0, daysLeft - LEAD_DAYS) * DAY;
    verdict = {
      tone: 'green',
      text: `👍 Normal sotiladi — qoldiq ~${Math.floor(daysLeft)} kunga yetadi. Taxminan ${fmtDate(orderOn)} da zakaz qiling (1 oyga ≈ ${qty(Math.max(1, Math.ceil(monthly)))} ${product.unit || 'dona'}).`,
    };
  } else {
    verdict = { tone: 'dim', text: "Ma'lumot yetarli emas." };
  }

  return { windows: out, lastSale, allSold, dailyRate, monthly, daysLeft, verdict };
}

export default function ProductStats({ product, rows }) {
  const s = computeProductStats(product, rows);
  const unit = product.unit || 'dona';
  const { can } = useAuth();
  const color = { green: 'var(--green-fg)', red: 'var(--red-fg)', orange: 'var(--orange-fg)', dim: 'var(--text-dim)' }[s.verdict.tone];
  const cell = (label, w) => (
    <div style={{ background: 'var(--bg, #f6f8fb)', borderRadius: 8, padding: '8px 10px', minWidth: 110 }}>
      <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 700 }}>{qty(s.windows[w].sold)} {unit}</div>
      <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>{money(s.windows[w].revenue)}</div>
    </div>
  );
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        {cell('Oxirgi 7 kun', 7)}
        {cell('Oxirgi 30 kun', 30)}
        {cell('Oxirgi 3 oy', 90)}
        {cell('Oxirgi 1 yil', 365)}
      </div>
      <div style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 6 }}>
        Oxirgi sotuv: <b>{s.lastSale ? fmtDate(s.lastSale) : "hech qachon"}</b>
        {' • '}O'rtacha: <b>{qty(s.monthly)} {unit}/oy</b>
        {' • '}Hozirgi qoldiq: <b>{qty(product.quantity)} {unit}</b>
        {can('hisobot') && <>{' • '}1 yillik foyda: <b>{money(s.windows[365].profit)}</b></>}
      </div>
      <div style={{ fontWeight: 700, color, border: `1px solid ${color}`, borderRadius: 8, padding: '8px 10px' }}>{s.verdict.text}</div>
    </div>
  );
}
