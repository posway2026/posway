// ---------------------------------------------------------------------
// (2026-12-10) TELEGRAM MINI APP.
//
// Posway Telegram ichida (botdagi "📱 Posway" tugmasi) ochilganda:
//   - Telegram skripti yuklanadi, oyna to'liq ochiladi;
//   - parol so'ralmaydi: Telegram imzolagan initData serverga yuboriladi,
//     server bog'langan xodimni topib, kirish kalitini beradi;
//   - menyuda faqat telefon uchun bo'limlar qoladi (sotuv, kirim,
//     mahsulotlar, mijozlar); hisobot va sozlamalar — kompyuterda;
//   - chek va etiketka kassa kompyuteridagi printerga yuboriladi.
// ---------------------------------------------------------------------

const FLAG = 'posway_tg_mini';

function hashHasTg() {
  try {
    return /tgWebApp(Data|Version|Platform)/.test(window.location.hash || '') || /[?&]tg=1\b/.test(window.location.search || '');
  } catch {
    return false;
  }
}

// Bir marta Telegram ichida ochilgan bo'lsa — sahifa ichida yurganda ham eslab qolamiz.
export function isMiniApp() {
  try {
    if (window.Telegram?.WebApp?.initData) return true;
    if (hashHasTg()) {
      sessionStorage.setItem(FLAG, '1');
      return true;
    }
    return sessionStorage.getItem(FLAG) === '1';
  } catch {
    return false;
  }
}

let loadPromise = null;
export function loadTelegram() {
  if (window.Telegram?.WebApp) return Promise.resolve(window.Telegram.WebApp);
  if (loadPromise) return loadPromise;
  loadPromise = new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-web-app.js';
    s.onload = () => resolve(window.Telegram?.WebApp || null);
    s.onerror = () => resolve(null);
    document.head.appendChild(s);
  });
  return loadPromise;
}

export async function initMiniApp() {
  const wa = await loadTelegram();
  if (!wa) return null;
  try {
    wa.ready();
    wa.expand();
    if (wa.disableVerticalSwipes) wa.disableVerticalSwipes();
  } catch {
    // eski Telegram versiyasi
  }
  return wa;
}

export function getInitData() {
  return window.Telegram?.WebApp?.initData || '';
}

// Mini App'da ko'rinadigan bo'limlar.
export const MINI_APP_PATHS = ['/navbatdagi-cheklar', '/onlayn-magazin', '/sotuv', '/bot-buyurtmalar', '/mahsulotlar', '/taminotchilar', '/kutilayotgan-kirimlar', '/mijozlar', '/filialga-jonatish', '/filiallar'];
