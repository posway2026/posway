import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { helperOutdated, helperStatus, getHelperConfig, printViaHelperDetail, printToast, printerStates } from '../lib/printHelper.js';
import { flushLocalPrints, queueChanged } from '../lib/printHold.js';
import { isAlertSoundOn, playAlertSound } from './BotOrderAlerts.jsx';

// ---------------------------------------------------------------------
// (2026-12-10) KASSA KOMPYUTERI — UMUMIY PRINTER STANSIYASI.
//
// "Posway printer" o'rnatilgan va printerlar tanlangan kompyuterda Posway
// ochiq turganda har 3 soniyada serverdagi navbat tekshiriladi: telefon /
// planshet / Telegram Mini App'dan kelgan chek va etiketkalar shu
// kompyuter printeridan chiqariladi.
//
// (2026-12-22) Kompyuter yoki printer o'chiqligida qolgan cheklar o'zi
// chiqmaydi: ovoz bilan so'raladi — chiqarilsinmi, ko'riladimi, kerak emasmi.
// ---------------------------------------------------------------------

const POLL_MS = 3000;

export default function PrintStation({ onCount }) {
  const navigate = useNavigate();
  const [active, setActive] = useState(false);
  const [printing, setPrinting] = useState(0);
  const [ask, setAsk] = useState(null); // so'ralayotgan ro'yxat
  const [down, setDown] = useState(false); // chek qolib ketgan va printer hali tayyor emas
  const [old, setOld] = useState(false); // Posway printer dasturi eski
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const asked = useRef(new Set());

  useEffect(() => {
    let stopped = false;
    let n = 0;
    async function askAbout(waiting) {
      onCount?.(waiting.length);
      setAsk((cur) => { // boshqa joyda hal qilingan bo'lsa — xabar ham yopiladi
        const left = cur ? cur.filter((x) => waiting.some((w) => w.id === x.id)) : null;
        return left?.length ? left : null;
      });
      if (!waiting.length) setDown(false);
      if (!waiting.some((w) => !asked.current.has(w.id))) return;
      // Printer hali o'chiq bo'lsa — so'rashga erta.
      const cfg = getHelperConfig();
      const st = await printerStates();
      const ready = waiting.filter((w) => !st || !st[w.kind === 'label' ? cfg.labelPrinter : cfg.chekPrinter]);
      setDown(ready.length < waiting.length);
      if (stopped || !ready.some((w) => !asked.current.has(w.id))) return;
      ready.forEach((w) => asked.current.add(w.id));
      setAsk(ready);
      if (isAlertSoundOn()) playAlertSound();
    }
    const tick = async () => {
      const cfg = getHelperConfig();
      const kinds = [cfg.chekPrinter && 'chek', cfg.labelPrinter && 'label'].filter(Boolean);
      const on = cfg.enabled && kinds.length > 0;
      setActive(on);
      if (busy.current) return;
      busy.current = true;
      try {
        if (on && !stopped && (tick.n % 100 === 0 || (tick.old && tick.n % 2 === 0))) helperStatus().then((st) => { if (st && !stopped) { tick.old = helperOutdated(st.version); setOld(tick.old); } });
        tick.n += 1;
        await flushLocalPrints();
        if (!on) {
          // Printeri yo'q qurilmada faqat menyudagi son yangilanadi.
          if (n % 10 === 0) onCount?.((await api.listPrintJobs()).jobs.length);
          n += 1;
          return;
        }
        const { jobs, waiting } = await api.claimPrintJobs(navigator.platform || 'kassa', kinds);
        for (const j of jobs) {
          if (stopped) break;
          setPrinting((x) => x + 1);
          const r = await printViaHelperDetail(j.html, { kind: j.kind, widthMm: j.widthMm, copies: j.copies, jobId: `q${j.id}` }).catch(() => ({ ok: false }));
          await api.finishPrintJob(j.id, r.ok, r.ok ? '' : r.error || 'Posway printer javob bermadi').catch(() => {});
          setPrinting((x) => Math.max(0, x - 1));
          if (r.ok) printToast(`🖨️ ${j.created_by ? j.created_by + ' yubordi: ' : ''}${j.title} chiqdi`, 'ok', 3000);
        }
        // Endigina chiqmay qolgani keyingi safar, printer tayyor bo'lganda so'raladi.
        await askAbout(waiting);
      } catch {
        // internet yo'q — keyingi safar
      } finally {
        busy.current = false;
      }
    };
    tick.n = 0;
    tick();
    const t = setInterval(tick, POLL_MS);
    const now = () => { n = 0; tick(); };
    window.addEventListener('posway:print-queue', now);
    return () => { stopped = true; clearInterval(t); window.removeEventListener('posway:print-queue', now); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(fn) {
    setWorking(true);
    try {
      await fn(ask.map((x) => x.id));
      // Yana chiqmay qolsa — qaytadan so'ralsin.
      ask.forEach((x) => asked.current.delete(x.id));
      setAsk(null);
      queueChanged();
    } catch (e) { printToast(e.message, 'warn', 4000); }
    setWorking(false);
  }

  const cheks = ask?.filter((x) => x.kind !== 'label').length || 0;
  const labels = (ask?.length || 0) - cheks;
  return (
    <>
      {ask && (
        <div className="print-ask" role="alertdialog" aria-label="Navbatdagi cheklar">
          <div className="print-ask-h">🖨️ {[cheks && `${cheks} ta chek`, labels && `${labels} ta etiketka`].filter(Boolean).join(' va ')} navbatda turibdi</div>
          <div className="print-ask-b">{ask.slice(0, 3).map((x) => <div key={x.id}>{x.title}</div>)}{ask.length > 3 && <div>… yana {ask.length - 3} ta</div>}</div>
          <div className="print-ask-t">Chiqarilsinmi?</div>
          <div className="print-ask-f">
            <button type="button" className="btn" disabled={working} onClick={() => act(api.releasePrintJobs)}>Hammasini chiqarish</button>
            <button type="button" className="btn secondary" disabled={working} onClick={() => { setAsk(null); navigate('/navbatdagi-cheklar'); }}>Ko'rish</button>
            <button type="button" className="btn secondary" disabled={working} onClick={() => act(api.dismissPrintJobs)}>Kerak emas</button>
          </div>
        </div>
      )}
      {active && old && !ask && (
        <button type="button" className="print-old" onClick={() => navigate('/sozlamalar?bolim=printer')}>⬇️ Posway printerni yangilang: eskisi printer o'chiqligini bilmaydi</button>
      )}
      {active && (
        <div title="Telefon va boshqa qurilmalardan kelgan chek/etiketkalar shu kompyuter printeridan chiqadi"
          style={{ position: 'fixed', right: 200, bottom: 26, zIndex: 50, background: printing ? '#1e3a8a' : down ? '#c2410c' : 'rgba(21,128,61,0.92)', color: '#fff', borderRadius: 999, padding: '6px 12px', fontSize: 13, fontWeight: 800, pointerEvents: 'none' }}>
          🖨️ {printing ? `Chiqarilmoqda (${printing})...` : down ? "Kassa printeri: o'chiq" : 'Kassa printeri: tayyor'}
        </div>
      )}
    </>
  );
}
