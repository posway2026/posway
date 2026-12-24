// (2026-12-24) Formada Enter — keyingi maydonga o'tadi (skaner ham kod oxirida Enter
// yuboradi: forma chala holda saqlanib ketmasin). Oxirgi maydondan keyin — Saqlash tugmasi.
export function enterNext(e) {
  if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey) return;
  const el = e.target;
  if (!/^(INPUT|SELECT)$/.test(el.tagName) || /^(button|submit|file)$/.test(el.type)) return;
  e.preventDefault();
  const list = [...e.currentTarget.querySelectorAll('input:not([type=checkbox]):not([type=file]), select, textarea, button:not([type=button])')]
    .filter((x) => !x.disabled && x.tabIndex >= 0 && x.offsetParent);
  const next = list[list.indexOf(el) + 1];
  if (next) { next.focus(); if (next.select && next.tagName === 'INPUT') next.select(); }
}
