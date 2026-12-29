// ---------------------------------------------------------------------
// KASSADAGI NAQD/KARTA PULNING YAGONA HISOB-KITOBI.
//
// Avval bu formula ikki joyda alohida-alohida yozilgan edi (Bosh sahifa va
// "Kunlik kassa yopish") va ular bir-biridan farq qilardi. Endi ikkalasi
// ham, keyinchalik Telegram bot va PDF hisobot ham, FAQAT shu funksiyadan
// foydalanadi — shunda bir joyda raqam bitta, boshqa joyda boshqa chiqib
// qolmaydi.
//
// Kirim (pul kassaga kelishi):
//   - sotuvlarning paid_naqd / paid_karta maydonlari (sotuv paytida
//     to'langan qism — aralash to'lov ham, qarzga qisman to'langani ham),
//   - mijozlarning qarz to'lovlari (debt_payments).
// Chiqim (pul kassadan chiqishi):
//   - kassa harakatlari (xarajat, kirimga ketgan pul, mijozga qaytarilgan
//     pul),
//   - ta'minotchilarga to'lovlar (bekor qilinganlari hisobga olinmaydi).
//
// MIJOZGA PUL QAYTARISH (vozvrat) haqida MUHIM:
// Qaytarishda sotuv yozuvi o'zgaradi: to'liq qaytarilsa sotuv butunlay
// o'chadi, qisman qaytarilsa yoki qarz yopilsa sotuvning paid_naqd /
// paid_karta qiymati kamayadi. Ya'ni qaytarilgan pul KIRIM tomonidan
// allaqachon ayrilib bo'lgan. Uni yana bir marta chiqim sifatida ayirsak,
// kassa o'sha summaga kam ko'rinib qolardi (ikki marta hisoblash xatosi).
// Shuning uchun qaytarish harakati yozilganda "kirimdan qancha ayrilgani"
// (inflow_removed_naqd / inflow_removed_karta) ham saqlanadi va chiqimdan
// faqat HALI ayrilmagan qismi hisoblanadi.
// ---------------------------------------------------------------------

import { walletBalances } from './wallets.js';

export const REFUND_CATEGORY = 'Mijozga pul qaytarish';

// (2026-12-16) Xodim olgan pul: kim olgani `employee` da turadi.
export const STAFF_CATEGORY = 'Xodim maoshi/pul olish';
export function movementText(m) {
  return [m?.employee, m?.description].map((x) => String(x || '').trim()).filter(Boolean).join(' — ');
}

export function isRefundMovement(m) {
  return Boolean(m) && m.category === REFUND_CATEGORY;
}

// Bitta qaytarish harakatining summasidan qancha qismi kirim tomonidan
// allaqachon ayrilganini qaytaradi (naqd va karta bo'yicha alohida).
export function refundNetting(m) {
  if (!isRefundMovement(m)) return { naqd: 0, karta: 0 };

  // Yangi yozuvlarda aniq saqlangan.
  if (m.inflow_removed_naqd !== undefined || m.inflow_removed_karta !== undefined) {
    return { naqd: Number(m.inflow_removed_naqd || 0), karta: Number(m.inflow_removed_karta || 0) };
  }

  // ESKI yozuvlar (bu tuzatishdan oldin yozilgan): qancha ayrilgani saqlanmagan
  // edi. Odatdagi holat — mijoz qanday usulda (naqd yoki karta) to'lagan
  // bo'lsa, shu usulda qaytarib olgan — shu holda qaytarilgan summaning
  // hammasi sotuvdan allaqachon ayrilgan. Shuning uchun eski yozuvlar uchun
  // shuni taxmin qilamiz (kam uchraydigan boshqacha holatlar bundan mustasno).
  const amount = Number(m.amount || 0);
  return (m.payment_method === 'karta') ? { naqd: 0, karta: amount } : { naqd: amount, karta: 0 };
}

export function computeCashPosition(data) {
  const sales = Array.isArray(data.sales) ? data.sales : [];
  const cashMovements = Array.isArray(data.cash_movements) ? data.cash_movements : [];
  const debtPayments = Array.isArray(data.debt_payments) ? data.debt_payments : [];
  const supplierPayments = (Array.isArray(data.supplier_debt_payments) ? data.supplier_debt_payments : [])
    .filter((p) => !p.cancelled);

  const sum = (arr, fn) => arr.reduce((s, x) => s + Number(fn(x) || 0), 0);

  const cashIn = sum(sales, (s) => s.paid_naqd)
    + sum(debtPayments.filter((p) => (p.payment_method || 'naqd') === 'naqd'), (p) => p.amount);
  const cardIn = sum(sales, (s) => s.paid_karta)
    + sum(debtPayments.filter((p) => p.payment_method === 'karta'), (p) => p.amount);

  const nettedNaqd = sum(cashMovements, (m) => refundNetting(m).naqd);
  const nettedKarta = sum(cashMovements, (m) => refundNetting(m).karta);

  const cashOut = sum(cashMovements.filter((m) => (m.payment_method || 'naqd') === 'naqd'), (m) => m.amount)
    + sum(supplierPayments.filter((p) => (p.payment_method || 'naqd') === 'naqd'), (p) => p.amount)
    - nettedNaqd;
  const cardOut = sum(cashMovements.filter((m) => m.payment_method === 'karta'), (m) => m.amount)
    + sum(supplierPayments.filter((p) => p.payment_method === 'karta'), (p) => p.amount)
    - nettedKarta;

  // Kassa tuzatishlari (boshlang'ich kassa va sanash bo'yicha tenglash) —
  // ishorali summa: + kassaga qo'shadi, − kassadan ayiradi. Foyda yoki
  // xarajatga kirmaydi, faqat kassadagi pul qoldig'ini haqiqatga tenglaydi.
  const adjustments = Array.isArray(data.cash_adjustments) ? data.cash_adjustments : [];
  const adjustNaqd = sum(adjustments.filter((a) => (a.method || 'naqd') === 'naqd'), (a) => a.amount);
  const adjustKarta = sum(adjustments.filter((a) => a.method === 'karta'), (a) => a.amount);

  // (2026-12-29) Naqd bo'lmagan pulning bir qismi QR hisoblarda turadi
  // (Paynet Xolis, Uzum Bank) — karta balansi shularsiz.
  const wallets = walletBalances(data);
  const allCard = cardIn - cardOut + adjustKarta;

  return {
    cashIn,
    cashOut,
    adjustNaqd,
    cashOnHand: cashIn - cashOut + adjustNaqd,
    cardIn,
    cardOut,
    adjustKarta,
    wallets,
    cardOnHand: allCard - Object.values(wallets).reduce((a, x) => a + x, 0),
  };
}
