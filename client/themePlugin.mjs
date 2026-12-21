// ---------------------------------------------------------------------
// (2026-12-22) MAVZULAR.
//
// index.css va shop.css odatdagidek (Klassika ranglarida) yoziladi. Yig'ish
// paytida shu plagin har bir rangni o'zgaruvchiga aylantiradi va boshqa
// mavzulardagi mosini o'zi hisoblaydi. Shuning uchun keyin qo'shilgan har
// qanday yangi rang ham hamma mavzuda o'zi to'g'ri chiqadi.
//
//   - qizil, yashil, sariq (ma'no beradigan ranglar) turini saqlaydi;
//   - to'q mavzularda och fon to'qqa, to'q yozuv ochga aylanadi;
//   - qoidaga `/* theme:off */` yozilsa yoki tanlagich SKIP ga tushsa — tegilmaydi;
//   - .no-theme ichida doim Klassika (login sahifasi).
// ---------------------------------------------------------------------
import fs from 'fs';
import path from 'path';

const THEMES = {
  premium: { hue: 43, sat: 0.72, dark: true, accentL: 0.29, inkHue: 40, ink: 0.09, top: 0.12 },
  diamond: { hue: 194, sat: 0.78, dark: false, lift: 0, mid: 0.68 },
  atirgul: { hue: 338, sat: 0.80, dark: false, lift: 0.09 },
  tungi: { hue: 217, sat: 0.75, dark: true, accentL: 0.47, inkHue: 217, ink: 0.32 },
};
const SKIP = /login-|qr\b|\.ban-|\.cam|-logo\b|\bimg\b|\.ph\b|\.bot-photo/;
const HEX = '#[0-9a-fA-F]{8}\\b|#[0-9a-fA-F]{6}\\b|#[0-9a-fA-F]{3}\\b';
const COLOR = new RegExp(`${HEX}|rgba?\\([^)]*\\)`, 'g');
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

function parse(s) {
  if (s[0] === '#') {
    const h = s.length === 4 ? [...s.slice(1)].map((c) => c + c).join('') : s.slice(1);
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).concat(h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1);
  }
  const n = s.replace(/^rgba?\(|\)$/g, '').split(/[\s,/]+/).filter(Boolean).map(Number);
  return [n[0] / 255, n[1] / 255, n[2] / 255, n[3] ?? 1];
}
function toHsl([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const c = max - min;
  const l = (max + min) / 2;
  const h = !c ? 0 : max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return { h: h * 60, s: c ? c / (1 - Math.abs(2 * l - 1)) : 0, l, c };
}
const out = (h, s, l, a) => `hsl(${Math.round(h)} ${Math.round(clamp(s, 0, 1) * 100)}% ${Math.round(clamp(l, 0, 1) * 1000) / 10}%${a < 1 ? ` / ${a}` : ''})`;

function convert(t, role, src) {
  const rgb = parse(src);
  const a = rgb[3];
  const { h, s, l, c } = toHsl(rgb);
  const brand = c < 0.02 ? false : h >= 186 && h <= 250;
  const hue = brand ? t.hue : h;
  if (role === 'sh') return brand && l > 0.2 ? out(hue, 0.7, l, a) : src;
  const grey = c < 0.11;
  if (!t.dark) {
    if (!brand) return src;
    return out(hue, grey ? s * 0.8 : Math.min(s, 0.95) * t.sat, l < 0.45 && !grey ? l + t.lift : t.mid && l < 0.72 && !grey && a > 0.35 ? l * t.mid : l, a);
  }
  const base = c < 0.02 || brand ? t.inkHue : h;
  if (role === 'fg') {
    if (l >= 0.62) return brand && !grey ? out(hue, 0.7, Math.max(l, 0.72), a) : src;
    if (grey) return out(base, 0.14, clamp(0.95 - l * 0.8, 0.7, 0.93), a);
    // To'q ko'k yozuvning juda to'qi — oddiy matn.
    if (l < 0.2) return out(base, 0.14, 0.92, a);
    return out(hue, Math.min(s, brand ? 0.75 : 0.8), 0.68, a);
  }
  if (a < 0.35) return brand ? out(hue, 0.7, 0.6, a) : src; // yengil soya-ranglar
  if (role === 'bd') {
    if (l > 0.6) return grey || brand ? out(base, t.ink, 0.27, a) : out(h, 0.45, 0.36, a);
    return brand ? out(hue, t.sat, 0.56, a) : src;
  }
  // fon
  if (l >= 0.72) {
    if (grey && !(brand && s > 0.75 && l < 0.97)) return out(t.inkHue, t.ink, clamp((t.top || 0.145) - (1 - l) * 0.75, 0.06, 0.145), a);
    return out(brand ? t.hue : h, brand ? Math.max(t.ink, 0.3) : 0.42, 0.17 + (1 - l) * 0.45, a);
  }
  if (!brand) return src;
  if (l < 0.25) return out(t.inkHue, t.ink * 1.2, l * 0.6, a); // chap menyu, soat
  return out(hue, t.sat, t.accentL, a);
}

const roleOf = (prop) => (/^(color|fill|stroke|caret-color|-webkit-text-fill-color)$/.test(prop) ? 'fg' : /^(border|outline)/.test(prop) ? 'bd' : /shadow/.test(prop) ? 'sh' : 'bg');
// O'zgaruvchining nomidan qaysi joyda ishlatilishi bilinadi.
const varRole = (n) => (/text|dim|ink/.test(n) ? 'fg' : /border|line/.test(n) ? 'bd' : 'bg');
const id = (role, c) => `--${role}-${c.toLowerCase().replace(/[^0-9a-f.]+/g, '_').replace(/\./g, 'd')}`;

class Set2 {
  constructor() { this.used = new Map(); this.vars = new Map(); }
  use(role, c) {
    if (/^(#000|#000000|transparent)$/i.test(c) && role === 'bg') return c;
    this.used.set(id(role, c), [role, c]);
    return `var(${id(role, c)})`;
  }
  // Nomli ranglar (--accent, --red...) yozuvda boshqacha och bo'lishi kerak.
  value(role, v) {
    return v.replace(COLOR, (c) => this.use(role, c)).replace(/var\((--[\w-]+)(?=[,)])/g, (m, n) => (role !== 'bg' && role !== 'sh' && this.vars.has(n) && varRole(n) === 'bg' ? `var(${n}-${role}` : m));
  }
  css() {
    const line = (t) => {
      const o = [];
      for (const [n, c] of this.vars) {
        const r = varRole(n);
        o.push(`${n}:${t ? convert(t, r, c) : c}`);
        if (r === 'bg') for (const x of ['fg', 'bd']) o.push(`${n}-${x}:${t ? convert(t, x, c) : c}`);
      }
      for (const [n, [r, c]] of this.used) o.push(`${n}:${t ? convert(t, r, c) : c}`);
      return o.join(';');
    };
    const themes = Object.entries(THEMES).map(([k, t]) => `html[data-theme="${k}"]{${line(t)}${t.dark ? ';color-scheme:dark' : ''}}`).join('\n');
    return `:root,html .no-theme{${line()}}\n@media screen{\n${themes}\nhtml .no-theme{${line()};color-scheme:light}\n}\n.no-theme{color:var(--text)}`;
  }
}

// JSX ichidagi `color: '#c2410c'`, `background: 'var(--accent)'` kabilar.
const JSX = /\b(background|backgroundColor|color|border|borderColor|borderTop|borderBottom|borderLeft|borderRight)(\s*[:=]\s*)(\{?(?:'[^']*'|"[^"]*"|[^,{}'"\n]|\([^()]*\))*)/g;
const jsxRole = (k) => (k === 'color' ? 'fg' : k.startsWith('border') ? 'bd' : 'bg');
const jsxOk = (f) => /\/src\/(pages|components)\/.+\.jsx$/.test(f) && !/PrintDesignSettings|Login\.jsx|ThemeSettings/.test(f);

export default function themePlugin() {
  const root = path.resolve('src');
  let main = null;
  function names(css, set) {
    for (const m of css.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})\s*;/g)) if (!/--(tone|tint)/.test(m[1])) set.vars.set(m[1], m[2]);
  }
  const jsx = (code, set) => code.replace(JSX, (m, k, sep, v) => k + sep + set.value(jsxRole(k), v));
  function readMain() {
    main = new Set2();
    names(fs.readFileSync(path.join(root, 'index.css'), 'utf8'), main);
    for (const d of ['pages', 'components']) for (const f of fs.readdirSync(path.join(root, d))) {
      const p = path.join(root, d, f);
      if (jsxOk(p)) jsx(fs.readFileSync(p, 'utf8'), main);
    }
  }
  return {
    name: 'posway-mavzular',
    enforce: 'pre',
    buildStart: readMain,
    transform(code, file) {
      const f = file.split('?')[0].replace(/\\/g, '/');
      if (jsxOk(f)) return { code: jsx(code, main), map: null };
      return null;
    },
    config: () => ({
      css: { postcss: { plugins: [{
        postcssPlugin: 'posway-mavzular',
        Once(tree, { postcss }) {
          const f = (tree.source.input.file || '').replace(/\\/g, '/');
          const isMain = f.endsWith('/src/index.css');
          if (!isMain && !f.endsWith('/src/shop/shop.css')) return;
          if (isMain && !main) readMain();
          const set = isMain ? main : new Set2();
          if (!isMain) names(tree.toString(), set);
          tree.walkDecls((d) => {
            if (/vh|vw/.test(d.value)) d.value = d.value.replace(/(?<![\w.-])(\d*\.?\d+)(d?v[hw])\b/g, (m, n, u) => `calc(${n}${u} / var(--zoom, 1))`);
            if (set.vars.has(d.prop)) { d.remove(); return; }
            const rule = d.parent;
            if (SKIP.test(rule.selector || '') || rule.nodes?.some((n) => n.type === 'comment' && n.text === 'theme:off')) return;
            if (/^--/.test(d.prop)) { if (/--(tone|tint)/.test(d.prop)) d.value = set.value('bg', d.value); return; }
            const clip = rule.nodes?.some((n) => n.type === 'decl' && n.prop === 'background-clip' && n.value === 'text');
            d.value = set.value(clip ? 'fg' : roleOf(d.prop), d.value);
          });
          tree.prepend(postcss.parse(set.css(), { from: tree.source.input.file }));
        },
      }] } },
    }),
  };
}
