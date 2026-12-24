// ---------------------------------------------------------------------
// (2026-12-25) Son maydoni o'zidan o'zi o'zgarmasin. Brauzerda type="number"
// maydon tanlangan paytda sichqoncha g'ildiragi yoki ↑↓ sonni 1 taga
// o'zgartiradi: 10 000 yozilgani sezilmay 9 997 bo'lib saqlanishi mumkin edi.
// Endi g'ildirak faqat sahifani suradi, ↑↓ esa sonni o'zgartirmaydi.
// ---------------------------------------------------------------------
const isNumber = (el) => el?.tagName === 'INPUT' && el.type === 'number';

export function startNumberGuard() {
  document.addEventListener('wheel', () => { if (isNumber(document.activeElement)) document.activeElement.blur(); }, { capture: true, passive: true });
  document.addEventListener('keydown', (e) => { if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && isNumber(e.target)) e.preventDefault(); }, true);
}
