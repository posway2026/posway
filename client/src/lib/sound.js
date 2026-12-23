// ---------------------------------------------------------------------
// (2026-12-22) BILDIRISHNOMA OVOZLARI — hammasi shu yerda.
//
// Sozlama SHU KOMPYUTERDA saqlanadi (login emas): do'kondagi kuchaytirgichga
// ulangan notebook bilan uydagi telefonga bitta balandlik to'g'ri kelmaydi.
// ---------------------------------------------------------------------

const KEY = 'posway_ovoz';
const OLD_KEY = 'posway_botorder_sound'; // eski «ovoz chalsin» belgisi

// Notalar: [chastota, boshlanishi, uzunligi, kuchi, to'lqin turi]
const N = (list, dur, peak, type = 'sine') => list.map(([f, t]) => [f, t, dur, peak, type]);
export const TONES = [
  { key: 'qongiroq', name: "Qo'ng'iroq", notes: N([[880, 0], [660, 0.28], [880, 0.75], [660, 1.03]], 0.45, 0.5) },
  { key: 'yumshoq', name: 'Yumshoq', notes: N([[523, 0], [784, 0.14]], 0.5, 0.45) },
  { key: 'tomchi', name: 'Tomchi', notes: N([[1175, 0], [1568, 0.09]], 0.16, 0.45) },
  { key: 'ohang', name: 'Ohang', notes: N([[523, 0], [659, 0.15], [784, 0.3], [1047, 0.45]], 0.4, 0.45, 'triangle') },
  { key: 'chuqur', name: 'Past ovoz', notes: N([[294, 0], [220, 0.25]], 0.5, 0.6, 'triangle') },
  { key: 'bip', name: 'Bip-bip', notes: N([[330, 0], [330, 0.3]], 0.22, 0.35, 'square') },
];

export const KINDS = [
  { key: 'order', name: 'Yangi buyurtma', tone: 'qongiroq' },
  { key: 'kirim', name: 'Kutilayotgan mahsulot kirim', tone: 'qongiroq' },
  { key: 'qarz', name: 'Qarz muddati', tone: 'yumshoq' },
  { key: 'printer', name: 'Navbatdagi cheklar', tone: 'tomchi' },
  { key: 'update', name: 'Posway yangilandi', tone: 'yumshoq' },
  { key: 'xato', name: 'Skanerda mahsulot topilmadi yoki tugagan', tone: 'bip' },
];

export function getSound() {
  let s = null;
  let old = null;
  try {
    s = JSON.parse(localStorage.getItem(KEY));
    old = localStorage.getItem(OLD_KEY);
  } catch { /* odatdagisi */ }
  const tones = {};
  for (const k of KINDS) {
    const v = s?.tones?.[k.key];
    const off = !s && old === '0' && !['update', 'xato'].includes(k.key);
    tones[k.key] = v === 'off' || TONES.some((t) => t.key === v) ? v : off ? 'off' : k.tone;
  }
  const volume = Number.isFinite(s?.volume) ? Math.min(100, Math.max(0, s.volume)) : 40;
  return { volume, tones };
}

export function saveSound(next) {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* e'tiborsiz */ }
}

let ctx = null;
function getCtx() {
  if (!ctx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    ctx = new Ctx();
  }
  return ctx;
}

// Brauzer ovozga faqat foydalanuvchi biror marta bosgandan keyin ruxsat beradi.
export function unlockAudio() {
  const c = getCtx();
  if (c && c.state === 'suspended') c.resume().catch(() => {});
}

export function playTone(toneKey, volume) {
  const tone = TONES.find((t) => t.key === toneKey);
  const c = getCtx();
  if (!tone || !c || !(volume > 0)) return;
  unlockAudio();
  // Quloq balandlikni chiziqli eshitmaydi: 50% — haqiqatan yarmi bo'lib tuyulsin.
  const loud = (volume / 100) ** 2;
  const now = c.currentTime + 0.04;
  for (const [freq, t, dur, peak, type] of tone.notes) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.00001, now + t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.00002, peak * loud), now + t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.00001, now + t + dur);
    osc.connect(gain).connect(c.destination);
    osc.start(now + t);
    osc.stop(now + t + dur + 0.05);
  }
}

// Posway ochilganda bir nechta bildirishnoma birdan chiqadi: ovozlar
// ustma-ust tushib qattiq eshitilmasin — 4 soniyada bittadan ortiq chalinmaydi.
// Skaner xatosi bundan mustasno: kassir uni har safar eshitishi kerak.
let last = 0;
export function playSound(kind) {
  const s = getSound();
  const tone = s.tones[kind];
  if (!tone || tone === 'off' || !s.volume) return;
  // Yangilanish ovozi muhim emas: brauzer ruxsat bermagan bo'lsa, navbatda turmaydi.
  if (kind === 'update' && getCtx()?.state !== 'running') return;
  if (kind !== 'xato') {
    if (Date.now() - last < 4000) return;
    last = Date.now();
  }
  playTone(tone, s.volume);
}
