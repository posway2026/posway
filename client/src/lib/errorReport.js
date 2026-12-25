// (2026-12-25) Ekrandagi xato o'zi «Tekshiruv»ga yoziladi. Bir xil xato — sahifa ochiq turganda bir marta.
import { api } from '../api.js';

const sent = new Set();
const SKIP = /ResizeObserver|Script error|Load failed|Failed to fetch|NetworkError|dynamically imported module|AbortError|NotAllowedError/i;
export function reportError(err, where) {
  const text = String(err?.message || err || '');
  if (!text || err?.network || err?.status || SKIP.test(text) || !localStorage.getItem('posway_token')) return;
  const key = `${text}|${where || window.location.pathname}`;
  if (sent.has(key) || sent.size > 20) return;
  sent.add(key);
  api.sendError({ text, where: where || window.location.pathname, stack: err?.stack || '' }).catch(() => {});
}
export function startErrorReport() {
  window.addEventListener('error', (e) => reportError(e.error || e.message));
  // Server o'zi aytgan «bunday qilib bo'lmaydi» javobi xato emas: faqat dastur xatosi olinadi.
  window.addEventListener('unhandledrejection', (e) => { if (e.reason instanceof TypeError || e.reason instanceof ReferenceError || e.reason instanceof RangeError) reportError(e.reason); });
}
