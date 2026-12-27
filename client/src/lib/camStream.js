import { isMiniApp } from './telegramApp.js';

// ---------------------------------------------------------------------
// (2026-12-27) KAMERA RUXSATI HAR SAFAR SO'RALMASIN.
//
// Ayrim telefonlar kamera har yangidan ochilganda ruxsatni qayta so'raydi.
// Shuning uchun yopilgan kamera darrov o'chirilmaydi: 3 daqiqa tayyor turadi
// (tasvir bermaydi), shu orada qayta ochilsa — so'ramasdan ochiladi. Posway'dan
// chiqilsa yoki ekran o'chsa, kamera o'sha zahoti butunlay qo'yib yuboriladi.
//
// Telegram ichida ruxsatni Telegram'ning o'zi HAR ochilishda so'raydi, eslab
// qolmaydi — u yerda 15 daqiqa tayyor turadi. Brauzer esa bir marta so'raydi.
const MIN = 60 * 1000;
const keepFor = () => (isMiniApp() ? 15 : 3) * MIN;
let warm = null;
let timer = null;
const off = (s) => s?.getTracks().forEach((t) => t.stop());
function drop() { clearTimeout(timer); off(warm); warm = null; }

export async function openCam() {
  const s = warm;
  warm = null;
  clearTimeout(timer);
  const t = s?.getVideoTracks()[0];
  if (t) {
    t.enabled = true;
    if (t.readyState === 'live' && !t.muted) return s;
    off(s);
  }
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
}

export function closeCam(s) {
  const t = s?.getVideoTracks()[0];
  if (!t) return;
  if (t.readyState !== 'live' || document.hidden) { off(s); return; }
  if (t.getSettings?.().torch) t.applyConstraints({ advanced: [{ torch: false }] }).catch(() => off(s));
  t.enabled = false;
  if (warm && warm !== s) drop();
  warm = s;
  clearTimeout(timer);
  timer = setTimeout(drop, keepFor());
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); });
  window.addEventListener('pagehide', drop);
}
