import React, { useEffect, useState } from 'react';
import { playSound } from '../lib/sound.js';
import { confirmLeave } from '../lib/unsavedGuard.js';

// ---------------------------------------------------------------------
// (2026-12-18) YANGI VERSIYA. Posway qurilmada nusxa saqlaydi (internetsiz
// ochilishi uchun), shu sabab yangilanishdan keyin birinchi ochilishda eski
// versiya ko'rinib qolardi. Endi:
//  - Posway endigina ochilgan va hali hech narsa bosilmagan bo'lsa —
//    o'zi yangilanadi;
//  - ish ketayotgan bo'lsa — sahifaga tegilmaydi, pastda tugma chiqadi.
// Kassa kun bo'yi ochiq turadi, shuning uchun har 5 daqiqada tekshiriladi.
//  - o'zi yangilangan bo'lsa ham (2026-12-22) qisqa «yangilandi» xabari chiqadi.
// ---------------------------------------------------------------------

const FRESH_MS = 15 * 1000;
const CHECK_MS = 5 * 60 * 1000;

// Oldingi ochilishdagi versiya bilan solishtiriladi.
const BUILD_KEY = 'posway_build';
let updated = false;
try {
  const old = localStorage.getItem(BUILD_KEY);
  updated = !!old && old !== __BUILD__;
  localStorage.setItem(BUILD_KEY, __BUILD__);
} catch { /* e'tiborsiz */ }

let touched = false;
for (const ev of ['pointerdown', 'keydown']) {
  window.addEventListener(ev, () => { touched = true; }, { capture: true, passive: true });
}

// Tinglash ilova yuklanishi bilan boshlanadi (login tekshirilishini kutmaydi) —
// aks holda yangilanish xabari o'tib ketishi mumkin edi.
let ready = false;
let notify = null;
const sw = navigator.serviceWorker;
if (sw) {
  // Birinchi o'rnatilishda ham shu hodisa keladi — u yangilanish emas.
  let had = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (!had) { had = true; return; }
    // Kirish sahifasida hali hech narsa yozilmagan bo'lsa ham o'zi yangilanadi.
    const emptyLogin = window.location.pathname.startsWith('/login') && ![...document.querySelectorAll('#login-pass, #login-2, #login-code, #login-new')].some((x) => x.value);
    if ((!touched && performance.now() < FRESH_MS) || emptyLogin) { window.location.reload(); return; }
    ready = true;
    if (notify) notify();
  });
  const check = () => {
    if (navigator.onLine === false) return;
    sw.getRegistration().then((r) => r && r.update()).catch(() => {});
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  setInterval(check, CHECK_MS);
}

export default function UpdateBar() {
  const [show, setShow] = useState(ready);
  const [fresh, setFresh] = useState(updated);
  useEffect(() => { if (show || fresh) playSound('update'); }, [show, fresh]);
  useEffect(() => {
    if (!fresh) return undefined;
    updated = false;
    const t = setTimeout(() => setFresh(false), 8000);
    return () => clearTimeout(t);
  }, [fresh]);
  useEffect(() => {
    notify = () => setShow(true);
    if (ready) setShow(true);
    return () => { notify = null; };
  }, []);

  if (!show && fresh) return <div className="update-bar" role="status">✅ Posway yangilandi</div>;
  if (!show) return null;
  return (
    <div className="update-bar" role="status">
      <span>🆕 Posway'ning yangi versiyasi tayyor</span>
      <button type="button" className="btn" onClick={async () => { if (await confirmLeave()) window.location.reload(); }}>Yangilash</button>
      <button type="button" className="btn secondary" onClick={() => { ready = false; setShow(false); }}>Keyinroq</button>
    </div>
  );
}
