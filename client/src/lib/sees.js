// (2026-12-24) Qaysi bo'limni kim ko'radi — server/lib/safety.js bilan bir xil.
export const SEES = {
  cash: ['hisobot', 'kassa_harakat', 'kassa_ochirish', 'kassa_yopish', 'kassa_tuzatish'],
  suppliers: ['hisobot', 'kirim', 'kirim_bekor', 'taminotchi_tolov', 'mahsulot_tahrir'],
  customers: ['hisobot', 'sotuv', 'nasiya', 'qaytarish', 'mijoz_tahrir', 'qarz_tolov', 'eski_qarz', 'qarz_yopish'],
};
