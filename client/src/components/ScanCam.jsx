import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { plainCode } from '../lib/scanSearch.js';
import { getSound, playTone, unlockAudio } from '../lib/sound.js';

// ---------------------------------------------------------------------
// (2026-12-27) TELEFON KAMERASI — SKANER.
//
// Tugma faqat kamerasi bor telefon va planshetda chiqadi (kompyuterda oddiy
// skaner bor). O'qish telefonning o'zida bo'ladi: rasm hech qayerga ketmaydi.
//
// Ikki marta qo'shilib ketmasligi uchun: ketma-ket bir xil kod O'ZI qayta
// o'tmaydi, «Yana 1 ta» bosiladi. Ramkada ikkita har xil kod bo'lsa — olinmaydi.
// ---------------------------------------------------------------------
export const canScan = () => {
  try { return !!navigator.mediaDevices?.getUserMedia && window.matchMedia('(pointer: coarse)').matches; } catch { return false; }
};
const FORMATS = 'EAN13 EAN8 UPCA UPCE Code128 Code39 ITF QRCode'.split(' ');
const AWAY = 1500; // ms: kod shuncha vaqt ko'rinmasa — qayta tutilgan hisoblanadi
let reader = null;
async function loadReader() {
  reader ||= Promise.all([import('zxing-wasm/reader'), import('zxing-wasm/reader/zxing_reader.wasm?url')]).then(async ([z, w]) => {
    await z.prepareZXingModule({ overrides: { locateFile: () => w.default }, fireImmediately: true });
    return z.readBarcodes;
  }).catch((e) => { reader = null; throw e; });
  return reader;
}

export function ScanCam({ onCode, onClose, multi, note, foot }) {
  const video = useRef(null);
  const track = useRef(null);
  const cb = useRef(onCode);
  cb.current = onCode;
  const busy = useRef(false);
  const [state, setState] = useState('Kamera ochilmoqda...');
  const [fail, setFail] = useState('');
  const [last, setLast] = useState('');
  const [ok, setOk] = useState(false);
  const [two, setTwo] = useState(false);
  const [same, setSame] = useState(false); // hozirgina olingan kod hali ramkada
  const [torch, setTorch] = useState(null); // null — chirog'i yo'q

  async function accept(code) {
    if (busy.current) return false;
    busy.current = true;
    try {
      navigator.vibrate?.(60);
      if (!multi) { playTone('tomchi', getSound().volume); onClose(); await cb.current(code); return true; }
      const res = await cb.current(code);
      const good = res !== false;
      if (good) playTone('tomchi', getSound().volume);
      if (res === 'yop') { onClose(); return true; }
      setLast(code);
      setOk(good);
      return good;
    } finally { busy.current = false; }
  }
  const take = useRef(accept);
  take.current = accept;

  useEffect(() => {
    let stream = null;
    let dead = false;
    let timer = null;
    const seen = new Map(); // kod → oxirgi ko'ringan vaqti
    const tookAt = new Map(); // kod → olingan vaqti
    let prev = '';
    let done = '';
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d', { willReadFrequently: true });
    async function look(read) {
      const v = video.current;
      if (v && v.videoWidth && !busy.current && !document.hidden) {
        // Ekranda ko'rinib turgan ramkaning o'zi o'qiladi (video chetlari kesilgan).
        const k = Math.max(v.clientWidth / v.videoWidth, v.clientHeight / v.videoHeight);
        const sw = Math.min(v.videoWidth, (v.clientWidth / k) * 0.92);
        const sh = Math.min(v.videoHeight, (v.clientHeight / k) * 0.42);
        const s = Math.min(1, 1280 / sw);
        canvas.width = Math.round(sw * s);
        canvas.height = Math.round(sh * s);
        g.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
        const found = await read(g.getImageData(0, 0, canvas.width, canvas.height), { formats: FORMATS, tryHarder: true, maxNumberOfSymbols: 3 });
        if (dead) return;
        const codes = [...new Set(found.filter((r) => r.isValid !== false && r.text.trim().length >= (r.format === 'ITF' ? 8 : 4)).map((r) => plainCode(r.text)))];
        const now = performance.now();
        setTwo(codes.length > 1);
        const code = codes.length === 1 ? codes[0] : '';
        const just = code && (code === done || now - (seen.get(code) ?? -AWAY) < AWAY);
        setSame(!!just && code !== '' && now - (tookAt.get(code) ?? now) > 1200);
        // Ikki kadrda ketma-ket bir xil o'qilsa — ishonchli.
        if (code && !just && code === prev) {
          if (await take.current(code)) done = code;
          if (dead) return;
          seen.set(code, performance.now());
          tookAt.set(code, performance.now());
        } else if (just) seen.set(code, now);
        else if (codes.length > 1) codes.forEach((c) => { if (seen.has(c)) seen.set(c, now); });
        if (codes.length) prev = code;
      }
      timer = setTimeout(() => look(read).catch(oops), 90);
    }
    const oops = () => { if (!dead) setFail("Skaner to'xtab qoldi. Yopib, qayta oching."); };
    (async () => {
      try {
        const reading = loadReader();
        reading.catch(() => {});
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (dead) { stream.getTracks().forEach((t) => t.stop()); return; }
        const [t] = stream.getVideoTracks();
        track.current = t;
        const can = t.getCapabilities?.() || {};
        if (can.focusMode?.includes?.('continuous')) t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        if (can.torch) setTorch(false);
        video.current.srcObject = stream;
        await video.current.play();
        let read;
        try { read = await reading; } catch { if (!dead) setFail("Skaner yuklanmadi. Internetni tekshirib, qayta oching."); return; }
        if (dead) return;
        setState('');
        look(read).catch(oops);
      } catch (err) {
        if (!dead) setFail(err?.name === 'NotAllowedError' ? 'Kameraga ruxsat berilmadi. Telefon sozlamasidan Posway uchun kameraga ruxsat bering.' : 'Kamera ochilmadi. Boshqa ilova band qilgan bo\'lsa, uni yoping.');
      }
    })();
    return () => { dead = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);

  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, []);

  return createPortal(
    <div className="cam scan" role="dialog" aria-label="Kamera skaneri">
      <div className="scan-view">
        <video ref={video} playsInline muted />
        {!fail && <div className={`scan-box${last && ok ? ' is-ok' : ''}`} />}
        <p className="scan-tip">{fail || state || (two ? "Ikkita kod ko'rinyapti. Bittasini ramkaga to'g'rilang" : same && multi ? "Bu olindi. Keyingisini tuting" : "Shtrix-kodni ramkaga to'g'rilang")}</p>
      </div>
      {last && <div className={`scan-note${ok ? '' : ' is-bad'}`} role="status">{note || last}</div>}
      <div className="scan-bar">
        {multi && last && ok && <button type="button" className="btn secondary" onClick={() => accept(last)}>➕ Yana 1 ta</button>}
        {torch !== null && <button type="button" className="btn secondary" aria-pressed={torch} onClick={() => track.current?.applyConstraints({ advanced: [{ torch: !torch }] }).then(() => setTorch(!torch)).catch(() => setTorch(null))}>🔦 Chiroq</button>}
        <button type="button" className="btn" onClick={onClose}>{multi ? (foot || 'Tayyor') : 'Yopish'}</button>
      </div>
    </div>,
    document.body,
  );
}

// stop — sahifa savol berganda (masalan inventarizatsiyada) kamera yopiladi.
export default function ScanButton({ onCode, multi = false, note, foot, stop = false, text = '' }) {
  const [open, setOpen] = useState(false);
  const [can] = useState(canScan);
  useEffect(() => { if (stop) setOpen(false); }, [stop]);
  if (!can) return null;
  return (
    <>
      <button type="button" className="btn secondary scan-btn" aria-label="Kamera bilan skanerlash" onClick={() => { unlockAudio(); setOpen(true); }}>📷{text && ` ${text}`}</button>
      {open && <ScanCam onCode={onCode} multi={multi} note={note} foot={foot} onClose={() => setOpen(false)} />}
    </>
  );
}
