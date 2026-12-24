// (2026-12-24) Kassa tepasidagi ob-havo bezagi — shu kompyuterda yoqiladi yoki o'chiriladi
// (eski kompyuterda kerak bo'lmasligi mumkin).
const KEY = 'posway_obhavo';
export const weatherOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export function setWeatherOn(on) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* shu safargina */ } }

export const KIND_TEXT = { ochiq: 'Ochiq havo', yarim_bulut: 'Biroz bulutli', bulut: 'Bulutli', tuman: 'Tuman', yomgir: "Yomg'ir", qor_yomgir: "Qor aralash yomg'ir", qor: 'Qor' };
export const kindText = (w) => (w.thunder ? 'Momaqaldiroq' : w.kind === 'qor' && w.power === 3 ? 'Kuchli qor' : w.kind === 'yomgir' && w.power === 3 ? "Kuchli yomg'ir" : KIND_TEXT[w.kind] || '');
export const kindIcon = (w) => (w.thunder ? '⛈' : { ochiq: w.night ? '🌙' : '☀️', yarim_bulut: w.night ? '🌙' : '🌤', bulut: '☁️', tuman: '🌫', yomgir: '🌧', qor_yomgir: '🌨', qor: '❄️' }[w.kind] || '');
export const tempText = (t) => `${t > 0 ? '+' : t < 0 ? '−' : ''}${Math.abs(t)}°`;

// ---------------------------------------------------------------------
// Tuvalga chizish: qor (yog'adi, to'planadi, sichqoncha tegsa uchadi),
// yomg'ir, bulut, quyosh/oy. Sekundiga ko'pi bilan 30 kadr.
// ---------------------------------------------------------------------
const rnd = (a, b) => a + Math.random() * (b - a);
const COL = 4; // to'plangan qor ustunchasi, px

export function createSky(canvas, w, dark) {
  const g = canvas.getContext('2d');
  let W = 0;
  let H = 0;
  let pile = [];
  let clouds = [];
  let flakes = [];
  let drops = [];
  let stars = [];
  let t = 0;
  let flash = 0;
  let mouse = null;
  const snow = w.kind === 'qor' || w.kind === 'qor_yomgir';
  const rain = w.kind === 'yomgir' || w.kind === 'qor_yomgir';
  const wind = Math.min(12, w.wind || 0);
  const deep = dark || w.night;

  function resize() {
    const r = canvas.getBoundingClientRect();
    const zoom = r.width / (canvas.offsetWidth || r.width) || 1;
    const nw = Math.round(canvas.offsetWidth);
    const nh = Math.round(canvas.offsetHeight);
    if (!nw || !nh || (nw === W && nh === H)) return;
    const k = Math.min(2, (window.devicePixelRatio || 1) * zoom);
    canvas.width = Math.round(nw * k);
    canvas.height = Math.round(nh * k);
    g.setTransform(k, 0, 0, k, 0, 0);
    const old = pile;
    W = nw;
    H = nh;
    // Ochilganda biroz qor allaqachon to'plangan bo'ladi.
    pile = Array.from({ length: Math.ceil(W / COL) + 1 }, (_, i) => old[i] ?? (snow ? rnd(2, 4) + Math.sin(i / 9) * 1.2 : 0));
    const n = Math.round((W / 100) * (snow ? [0, 4, 7, 11][w.power] * (rain ? 0.6 : 1) : 0));
    flakes = Array.from({ length: n }, () => flake(true));
    drops = Array.from({ length: Math.round((W / 100) * (rain ? [0, 5, 9, 15][w.power] * (snow ? 0.5 : 1) : 0)) }, () => drop(true));
    const c = { bulut: 9, yarim_bulut: 4, yomgir: 8, qor_yomgir: 8, qor: 6, tuman: 10, ochiq: 0 }[w.kind] || 0;
    clouds = Array.from({ length: c }, (_, i) => ({ x: ((i + rnd(0.1, 0.9)) / c) * (W + 300) - 150, y: rnd(-6, H * (w.kind === 'tuman' ? 0.8 : 0.34)), s: rnd(0.7, 1.35), v: rnd(2, 5) + wind * 0.6, o: rnd(0.55, 0.95) }));
    stars = w.night && (w.kind === 'ochiq' || w.kind === 'yarim_bulut') ? Array.from({ length: Math.round(W / 34) }, () => ({ x: rnd(0, W), y: rnd(2, H * 0.8), r: rnd(0.6, 1.5), p: rnd(0, 6) })) : [];
  }
  const flake = (any) => ({ x: rnd(-40, W + 20), y: any ? rnd(-H, H) : rnd(-20, -4), r: rnd(1.3, 3.1), v: rnd(16, 34), p: rnd(0, 6), vx: 0, vy: 0 });
  const drop = (any) => ({ x: rnd(-30, W + 30), y: any ? rnd(-H, H) : rnd(-40, -8), l: rnd(9, 17), v: rnd(320, 470) });

  function land(f) {
    const i = Math.max(0, Math.min(pile.length - 1, Math.round(f.x / COL)));
    const max = Math.min(16, H * 0.17);
    for (let d = -2; d <= 2; d++) if (pile[i + d] !== undefined && pile[i + d] < max) pile[i + d] += (f.r * 0.32) / (1 + Math.abs(d));
  }
  // Qor uyumi tekislanib turadi — tik ustun bo'lib qolmaydi.
  function settle() {
    for (let i = 1; i < pile.length; i++) {
      const d = pile[i] - pile[i - 1];
      if (Math.abs(d) > 1.6) { const m = d * 0.12; pile[i] -= m; pile[i - 1] += m; }
    }
  }
  function cloud(c) {
    const p = (x, y, r) => { g.moveTo(c.x + (x + r) * c.s, c.y + y * c.s); g.arc(c.x + x * c.s, c.y + y * c.s, r * c.s, 0, 7); };
    g.globalAlpha = c.o * (w.kind === 'tuman' ? 0.35 : 0.8);
    g.fillStyle = deep ? '#8c9cbd' : rain || w.kind === 'bulut' ? '#b6c3d6' : '#ffffff';
    g.beginPath(); p(0, 8, 17); p(22, 0, 23); p(48, 5, 19); p(68, 11, 13); g.fill();
    g.globalAlpha = 1;
  }
  function draw() {
    g.clearRect(0, 0, W, H);
    if (w.kind === 'ochiq' || w.kind === 'yarim_bulut') {
      const chip = canvas.nextElementSibling; // quyosh va oy harorat yozuvining o'ng yonida
      const x = chip ? chip.offsetLeft + chip.offsetWidth + 52 : W * 0.3;
      const y = H * 0.42;
      if (w.night) {
        for (const s of stars) { g.globalAlpha = 0.35 + 0.45 * Math.abs(Math.sin(t * 0.7 + s.p)); g.fillStyle = dark ? '#e8eeff' : '#ffffff'; g.beginPath(); g.arc(s.x, s.y, s.r, 0, 7); g.fill(); }
        g.globalAlpha = 1;
        const glow = g.createRadialGradient(x, y, 6, x, y, 46);
        glow.addColorStop(0, 'rgba(255,246,214,0.6)'); glow.addColorStop(1, 'rgba(255,246,214,0)');
        g.fillStyle = glow; g.fillRect(x - 46, y - 46, 92, 92);
        g.fillStyle = '#fff3c9'; g.beginPath(); g.arc(x, y, 15, 0.9, 5.4); g.quadraticCurveTo(x - 7, y, x + Math.cos(0.9) * 15, y + Math.sin(0.9) * 15); g.fill();
      } else {
        const glow = g.createRadialGradient(x, y, 8, x, y, 90);
        glow.addColorStop(0, 'rgba(255,196,46,0.55)'); glow.addColorStop(1, 'rgba(255,206,84,0)');
        g.fillStyle = glow; g.fillRect(x - 90, y - 90, 180, 180);
        g.strokeStyle = 'rgba(247,170,20,0.75)'; g.lineWidth = 3; g.lineCap = 'round';
        for (let i = 0; i < 12; i++) { const a = t * 0.12 + (i * Math.PI) / 6; const r = 23 + 2 * Math.sin(t * 1.4 + i); g.beginPath(); g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.lineTo(x + Math.cos(a) * (r + 7), y + Math.sin(a) * (r + 7)); g.stroke(); }
        g.fillStyle = '#ffc12e'; g.beginPath(); g.arc(x, y, 16, 0, 7); g.fill();
      }
    }
    for (const c of clouds) cloud(c);
    if (drops.length) {
      g.strokeStyle = deep ? 'rgba(170,200,255,0.65)' : 'rgba(40,98,190,0.45)'; g.lineWidth = 1.6; g.beginPath();
      const k = 0.05 + wind * 0.02;
      for (const d of drops) { g.moveTo(d.x, d.y); g.lineTo(d.x - d.l * k, d.y - d.l); }
      g.stroke();
    }
    if (snow) {
      if (!deep) { g.shadowColor = 'rgba(52,90,150,0.55)'; g.shadowBlur = 2.5; }
      g.fillStyle = '#ffffff'; g.beginPath();
      for (const f of flakes) { g.moveTo(f.x + f.r, f.y); g.arc(f.x, f.y, f.r, 0, 7); }
      g.fill();
      g.beginPath(); g.moveTo(0, H + 4);
      pile.forEach((h, i) => g.lineTo(i * COL, H - h));
      g.lineTo(W, H + 4); g.fill();
      g.shadowBlur = 0;
    }
    if (flash > 0) { g.fillStyle = `rgba(255,255,255,${flash * 0.7})`; g.fillRect(0, 0, W, H); }
  }
  function step(dt) {
    t += dt;
    for (const c of clouds) { c.x += c.v * dt; if (c.x > W + 60) c.x = -150; }
    for (const d of drops) { d.y += d.v * dt; d.x += wind * 6 * dt; if (d.y > H + d.l) Object.assign(d, drop(false)); }
    if (w.thunder) { flash = Math.max(0, flash - dt * 3); if (Math.random() < dt / 9) flash = 1; }
    for (let i = flakes.length - 1; i >= 0; i--) {
      const f = flakes[i];
      f.vx *= 1 - 1.6 * dt; f.vy *= 1 - 1.6 * dt;
      if (f.extra) f.vy += 130 * dt;
      f.x += (Math.sin(t * 1.3 + f.p) * 9 + wind * 2.4 + f.vx) * dt;
      f.y += (f.v + f.vy) * dt;
      const floor = H - (pile[Math.max(0, Math.round(f.x / COL))] || 0);
      if (f.y > floor || f.x > W + 60 || f.x < -80) {
        if (f.y > floor) land(f);
        if (f.extra) flakes.splice(i, 1); else Object.assign(f, flake(false));
      }
    }
    if (snow) settle();
    if (snow && mouse && mouse.moved) blow();
  }
  // Sichqoncha qorni sochadi: uyumdan ko'tariladi, yonidagi uchqunlar qochadi.
  function blow() {
    const { x, y, dx, dy } = mouse;
    mouse.moved = false;
    for (const f of flakes) {
      const ax = f.x - x;
      const ay = f.y - y;
      const d = Math.hypot(ax, ay) || 1;
      if (d < 46) { const k = (46 - d) * 5; f.vx += (ax / d) * k + dx * 3; f.vy += (ay / d) * k; }
    }
    if (y < H - 34) return;
    const c = Math.round(x / COL);
    for (let i = c - 7; i <= c + 7; i++) {
      if (!(pile[i] > 1)) continue;
      const take = pile[i] * 0.55 * (1 - Math.abs(i - c) / 9);
      pile[i] -= take;
      if (flakes.length < 500 && Math.random() < take * 0.4) flakes.push({ x: i * COL, y: H - pile[i] - 3, r: rnd(1.2, 2.8), v: 14, p: rnd(0, 6), vx: dx * rnd(2, 7) + rnd(-50, 50), vy: -rnd(70, 190) + Math.min(0, dy * 2), extra: true });
    }
  }
  resize();
  return {
    resize,
    step,
    draw,
    move(x, y) { const m = mouse || { x, y }; mouse = { x, y, dx: Math.max(-30, Math.min(30, x - m.x)), dy: Math.max(-30, Math.min(30, y - m.y)), moved: true }; },
    out() { mouse = null; },
    state: () => ({ W, H, flakes: flakes.length, extra: flakes.filter((f) => f.extra).length, pile: pile.reduce((a, b) => a + b, 0) / (pile.length || 1), drops: drops.length }),
  };
}
