// ---------------------------------------------------------------------
// (2026-12-25) TIL (alifbo) — ekranda. Sahifa har doimgidek lotinda chiziladi,
// brauzer ko'rsatishidan oldin yozuvlar tanlangan alifboga o'giriladi.
// Kod, hisob va saqlanadigan ma'lumot o'zgarmaydi; yoziladigan maydonlarga
// umuman tegilmaydi. translate="no" qo'yilgan joy ham o'zicha qoladi.
// ---------------------------------------------------------------------
import { isScript } from './alifbo.js';
import { makeTil } from './tilMatn.js';

const dictOf = async (key) => (key === 'rus' ? await import('./tilRus.json') : await import('./tilRoyxat.json')).default;
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'data-label'];
const SKIP = 'script,style,textarea,pre,code,[translate="no"],[contenteditable]';
const nodes = new WeakMap(); // matn tuguni → { src, out }
const attrs = new WeakMap(); // element → { nomi: { src, out } }
let tr = null;
let now = 'lotin';
let want = 'lotin';
let watch = null;

function doText(n) {
  const v = n.nodeValue;
  const old = nodes.get(n);
  if (old && old.out === v) return;
  if (!/[A-Za-z]/.test(v)) return;
  const el = n.parentElement;
  if (!el || el.closest(SKIP)) return;
  const out = tr(v);
  if (out === v) { if (old) nodes.delete(n); return; }
  // Qiymati yozilmagan <option>ning qiymati — matnining o'zi. O'zgarib ketmasin.
  if (el.tagName === 'OPTION' && !el.hasAttribute('value')) el.setAttribute('value', el.value);
  nodes.set(n, { src: v, out });
  n.nodeValue = out;
}
function doAttrs(el) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (!v) continue;
    const box = attrs.get(el) || {};
    if (box[a]?.out === v) continue;
    if (el.closest('[translate="no"]')) return;
    const out = tr(v);
    if (out === v) continue;
    box[a] = { src: v, out };
    attrs.set(el, box);
    el.setAttribute(a, out);
  }
}
function each(root, onText, onEl) {
  if (root.nodeType === 3) { onText(root); return; }
  if (root.nodeType !== 1) return;
  onEl(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (w.nextNode()) { if (w.currentNode.nodeType === 3) onText(w.currentNode); else onEl(w.currentNode); }
}
function restore() {
  each(document.body, (n) => { const x = nodes.get(n); if (x) { if (x.out === n.nodeValue) n.nodeValue = x.src; nodes.delete(n); } },
    (el) => { const b = attrs.get(el); if (b) { for (const [a, x] of Object.entries(b)) if (el.getAttribute(a) === x.out) el.setAttribute(a, x.src); attrs.delete(el); } });
}
const native = { alert: window.alert, confirm: window.confirm, prompt: window.prompt };
window.alert = (m) => native.alert.call(window, say(m));
window.confirm = (m) => native.confirm.call(window, say(m));
window.prompt = (m, d) => native.prompt.call(window, say(m), d);

// Chek uchun: lug'at oldindan yuklab qo'yiladi (loadTil), keyin darhol ishlaydi.
const ready = new Map();
export async function loadTil(key) {
  if (key === 'lotin' || !isScript(key) || ready.has(key)) return;
  try { ready.set(key, makeTil(await dictOf(key), key)); } catch { /* internet yo'q: lotinda chiqadi */ }
}
export const tilOf = (key) => ready.get(key) || null;

export const say = (s) => (tr ? tr(s) : s);
export const script = () => now;
// Sarlavha matni asl (lotin) holida: ustun kengliklari shu nom bilan eslab qolinadi.
export function latinText(el) {
  let s = '';
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const x = nodes.get(w.currentNode); s += x && x.out === w.currentNode.nodeValue ? x.src : w.currentNode.nodeValue; }
  return s;
}

export async function setScript(key) {
  want = isScript(key) ? key : 'lotin';
  if (want === now) return;
  let next = null;
  if (want !== 'lotin') {
    const target = want;
    try { next = makeTil(await dictOf(target), target); } catch { return; } // internet yo'q: lotinda qoladi
    if (want !== target || now === target) return;
  }
  watch?.disconnect();
  if (tr) restore();
  tr = next;
  now = want;
  document.documentElement.lang = { kirill: 'uz-Cyrl', rus: 'ru' }[now] || 'uz-Latn';
  if (!tr) return;
  const start = () => {
    each(document.body, doText, doAttrs);
    watch = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doAttrs(m.target);
        else m.addedNodes.forEach((n) => each(n, doText, doAttrs));
      }
    });
    watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
}
