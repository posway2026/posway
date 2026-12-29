// ---------------------------------------------------------------------
// (2026-12-15) OFFLINE REJIM — internetsiz qilingan sotuvlar.
//
// Internet o'chganda kassa chekni qurilmaning o'zida saqlaydi va internet
// kelganda shu yerga yuboradi. Uchta qoida:
//   1) Har bir chekning o'z noyob belgisi bor (client_uid). Bir chek ikki
//      marta kelsa ham (javob yo'lda yo'qolib, qayta yuborilsa) — ikkinchi
//      sotuv YOZILMAYDI, birinchisining javobi qaytadi.
//   2) Sotuv vaqti — mol haqiqatda sotilgan vaqt (internet kelgan vaqt emas).
//   3) Mol allaqachon xaridorda, shuning uchun qoldiq yetmasa ham chek
//      RAD ETILMAYDI: yoziladi va egasiga ogohlantirish chiqadi.
// ---------------------------------------------------------------------

const MAX_AGE_MS = 60 * 24 * 3600 * 1000;

export function cleanUid(value) {
  const s = String(value || '').trim();
  return /^[A-Za-z0-9_-]{8,64}$/.test(s) ? s : null;
}

// Qurilma soati noto'g'ri bo'lishi mumkin — shuning uchun uning sanasiga
// emas, "sotuvdan yuborishgacha qancha vaqt o'tdi"siga ishonamiz.
export function readOffline(body, nowMs = Date.now()) {
  const o = body?.offline;
  if (!o || typeof o !== 'object') return null;
  const age = Date.parse(o.sent_at) - Date.parse(o.at);
  const safeAge = Number.isFinite(age) ? Math.min(MAX_AGE_MS, Math.max(0, age)) : 0;
  return {
    at: new Date(nowMs - safeAge).toISOString(),
    ref: /^OFF-\d{1,9}$/.test(String(o.ref || '')) ? String(o.ref) : 'OFF',
    code: /^\d{10}$/.test(String(o.code || '')) ? String(o.code) : null,
  };
}

// Chekdagi vaqtinchalik shtrix-kod (98 + 10 raqam) yoki "OFF-3" bo'yicha.
export function findOfflineSale(data, key) {
  const k = String(key || '').trim().toUpperCase();
  const m = k.match(/^(?:98)?(\d{10})$/);
  const match = m ? (s) => s.offline?.code === m[1] : (s) => s.offline?.ref === k;
  // Bir xil "OFF-3" ikki qurilmada bo'lishi mumkin — eng oxirgisi.
  return (data.sales || []).filter(match).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0] || null;
}

export function saleResult(sale, extra = {}) {
  return {
    id: sale.id,
    created_at: sale.created_at,
    subtotal_amount: sale.subtotal_amount,
    discount_amount: sale.discount_amount,
    total_amount: sale.total_amount,
    paid_amount: sale.paid_amount,
    paid_naqd: sale.paid_naqd,
    paid_karta: sale.paid_karta,
    ...(sale.qr ? { qr: sale.qr } : {}),
    debt_amount: sale.debt_amount,
    pending_amount: sale.pending_amount,
    payment_type: sale.payment_type,
    ...(sale.offline ? { warnings: sale.offline.warnings || [] } : {}),
    ...extra,
  };
}
