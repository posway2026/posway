import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useOnline } from '../lib/net.js';
import { weatherOn, createSky, kindText, kindIcon, tempText } from '../lib/weather.js';

// (2026-12-24) Kassa tepasida ob-havo. Savatga mahsulot tushsa — xiralashib
// to'xtaydi, sotuvga xalaqit bermaydi. Internet yo'q yoki ob-havo olinmagan
// bo'lsa — hech narsa chiqmaydi.
export default function WeatherStrip({ busy }) {
  const online = useOnline();
  const [data, setData] = useState(null);
  const canvas = useRef(null);
  const on = weatherOn();
  useEffect(() => {
    if (!on || !online) return undefined;
    let alive = true;
    const load = () => { if (!document.hidden) api.weather().then((r) => { if (alive) setData(r); }).catch(() => {}); };
    load();
    const id = setInterval(load, 15 * 60000);
    return () => { alive = false; clearInterval(id); };
  }, [on, online]);
  const now = on && online ? data?.now : null;
  const key = now ? [now.kind, now.power, now.night, now.thunder, now.wind].join() : '';

  const sky = useRef(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    const bar = el.parentElement;
    const dark = document.documentElement.dataset.theme === 'tungi' || document.documentElement.dataset.theme === 'premium';
    bar.dataset.sky = dark ? 'qora' : now.night ? 'kecha' : now.kind === 'ochiq' || now.kind === 'yarim_bulut' ? 'ochiq' : 'bulut';
    const s = createSky(el, now, dark);
    sky.current = s;
    s.step(0.03);
    s.draw();
    const ro = new ResizeObserver(() => { s.resize(); s.draw(); });
    ro.observe(el);
    const move = (e) => { const r = el.getBoundingClientRect(); const z = r.width / (el.offsetWidth || 1); s.move((e.clientX - r.left) / z, (e.clientY - r.top) / z); };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerleave', s.out);
    return () => { sky.current = null; ro.disconnect(); bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerleave', s.out); delete bar.dataset.sky; };
  }, [key]);

  // Aylanish: savat bo'sh va oyna ochiq paytdagina.
  useEffect(() => {
    if (!key || busy || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let frame = 0;
    let last = performance.now();
    const loop = (t) => {
      frame = requestAnimationFrame(loop);
      const dt = (t - last) / 1000;
      if (dt < 0.032 || !sky.current) return;
      last = t;
      sky.current.step(Math.min(0.06, dt));
      sky.current.draw();
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [key, busy]);

  if (!now) return null;
  return (
    <>
      <canvas ref={canvas} className={`sky${busy ? ' is-busy' : ''}`} aria-hidden="true" />
      <div className="sky-t" title={`${data.name}: ${kindText(now)}. Ma'lumot: MET Norway`}><b>{kindIcon(now)} {tempText(now.temp)}</b><span>{data.name}</span></div>
    </>
  );
}
