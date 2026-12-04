// ---------------------------------------------------------------------
// DOLLAR KURSI VA DOLLARDA KIRITILGAN TANNARX
//
// Ba'zi tovarlar dollarda sotib olinadi. Bunday mahsulotda:
//   cost_currency = 'USD', cost_usd = 1 dona tannarxi dollarda,
//   costPrice     = cost_usd × joriy kurs (so'mda, butun songacha).
// Barcha hisob-kitoblar (foyda, ombor qiymati, kassa) avvalgidek SO'MDAGI
// costPrice bilan ishlaydi — dollar faqat manba. Kurs o'zgarganda dollardagi
// mahsulotlarning costPrice'i qayta hisoblanadi va har biriga "narxni qayta
// ko'rib chiqing" belgisi (price_review) qo'yiladi. O'tgan sotuvlarning
// tannarxi O'ZGARMAYDI — u sotuv paytida qulflab qo'yilgan.
// ---------------------------------------------------------------------

export function getUsdRate(data) {
  return Number(data?.meta?.usd_rate || 0) || 0;
}

// So'rovdan kelgan tannarx maydonlarini mahsulotga qo'llaydi. Dollar
// tanlangan bo'lsa — so'mdagi tannarx kursdan hisoblanadi. Natijada
// { error } yoki { costPrice } qaytadi.
export function resolveCost(data, { cost_currency, cost_usd, costPrice }) {
  if (cost_currency === 'USD') {
    const usd = Number(cost_usd);
    if (!(usd > 0)) return { error: "Dollardagi tannarxni to'g'ri kiriting" };
    const rate = getUsdRate(data);
    if (!(rate > 0)) return { error: "Avval dollar kursini kiriting (Mahsulotlar sahifasida \"1$ = ... so'm\")" };
    return { costPrice: Math.round(usd * rate), cost_currency: 'USD', cost_usd: Math.round(usd * 100) / 100, usd_rate: rate };
  }
  return { costPrice: Number(costPrice) || 0, cost_currency: 'UZS', cost_usd: null, usd_rate: null };
}

export function applyCostFields(product, resolved) {
  product.costPrice = resolved.costPrice;
  product.purchase_price = resolved.costPrice;
  product.cost_currency = resolved.cost_currency;
  product.cost_usd = resolved.cost_usd;
}
