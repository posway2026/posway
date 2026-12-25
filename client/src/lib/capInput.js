// (2026-12-24) Yozilganda birinchi harf o'zi katta bo'ladi (faqat matn boshida).
// Qidiruv, raqam, kod, login, parol va Sozlamalar (kalit, manzillar) tegilmaydi.
const SKIP = /🔍|qidir|kod|login|parol|http|@|token|telefon|қидир|код|логин|парол|телефон/i;
export function shouldCap(el, path = '') {
  if (!el || (el.tagName !== 'TEXTAREA' && !(el.tagName === 'INPUT' && el.type === 'text'))) return false;
  if (/^\/(sozlamalar|login|kirish)/.test(path) || el.readOnly || el.inputMode || el.dataset.nocap !== undefined) return false;
  if (/username|password|off/.test(el.autocomplete || '') || el.classList.contains('xl-search')) return false;
  const label = el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
  const text = `${el.placeholder} ${el.getAttribute('aria-label') || ''} ${label?.textContent || el.closest('.form-row')?.querySelector('label')?.textContent || ''}`;
  return !SKIP.test(text);
}
export function installCapInput() {
  // React o'qishidan oldin (window, capture) qiymat to'g'rilanadi.
  window.addEventListener('input', (e) => {
    const el = e.target;
    const v = el?.value;
    if (e.isComposing || typeof v !== 'string' || !/^\p{Ll}/u.test(v) || !shouldCap(el, window.location.pathname)) return;
    const next = v[0].toLocaleUpperCase('en') + v.slice(1);
    if (next === v) return;
    const pos = el.selectionStart;
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, next);
    try { el.setSelectionRange(pos, pos); } catch { /* kursor muhim emas */ }
  }, true);
}
