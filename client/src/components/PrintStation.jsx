import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { getHelperConfig, printViaHelperOnce, printToast } from '../lib/printHelper.js';

// ---------------------------------------------------------------------
// (2026-12-10) KASSA KOMPYUTERI — UMUMIY PRINTER STANSIYASI.
//
// "Posway printer" o'rnatilgan va printerlar tanlangan kompyuterda Posway
// ochiq turganda har 3 soniyada serverdagi navbat tekshiriladi: telefon /
// planshet / Telegram Mini App'dan kelgan chek va etiketkalar shu
// kompyuter printeridan chiqariladi. Pastki burchakda kichik belgi:
// "🖨️ Kassa printeri: tayyor" (yoki nechta buyruq chiqarilmoqda).
// ---------------------------------------------------------------------

const POLL_MS = 3000;

export default function PrintStation() {
  const [active, setActive] = useState(false);
  const [printing, setPrinting] = useState(0);
  const busy = useRef(false);

  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      const cfg = getHelperConfig();
      const on = cfg.enabled && !!(cfg.chekPrinter || cfg.labelPrinter);
      setActive(on);
      if (!on || busy.current) return;
      busy.current = true;
      try {
        const jobs = await api.claimPrintJobs(navigator.platform || 'kassa');
        for (const j of jobs) {
          if (stopped) break;
          setPrinting((n) => n + 1);
          const hasPrinter = j.kind === 'label' ? cfg.labelPrinter : cfg.chekPrinter;
          let ok = false;
          if (hasPrinter) {
            ok = await printViaHelperOnce(j.html, { kind: j.kind, widthMm: j.widthMm, copies: j.copies, jobId: `q${j.id}` }).catch(() => false);
          }
          await api.finishPrintJob(j.id, ok, ok ? '' : hasPrinter ? 'Posway printer javob bermadi' : `Bu kompyuterda ${j.kind === 'label' ? 'etiketka' : 'chek'} printeri tanlanmagan`).catch(() => {});
          setPrinting((n) => Math.max(0, n - 1));
          if (ok) printToast(`🖨️ ${j.created_by ? j.created_by + ' yubordi: ' : ''}${j.title} chiqdi`, 'ok', 3000);
        }
      } catch {
        // internet yo'q — keyingi safar
      } finally {
        busy.current = false;
      }
    };
    tick();
    const t = setInterval(tick, POLL_MS);
    return () => { stopped = true; clearInterval(t); };
  }, []);

  if (!active) return null;
  return (
    <div title="Telefon va boshqa qurilmalardan kelgan chek/etiketkalar shu kompyuter printeridan chiqadi"
      style={{ position: 'fixed', right: 200, bottom: 26, zIndex: 50, background: printing ? '#1e3a8a' : 'rgba(21,128,61,0.92)', color: '#fff', borderRadius: 999, padding: '6px 12px', fontSize: 13, fontWeight: 800, pointerEvents: 'none' }}>
      🖨️ {printing ? `Chiqarilmoqda (${printing})...` : 'Kassa printeri: tayyor'}
    </div>
  );
}
