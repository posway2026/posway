import ScanButton from './ScanCam.jsx';
import { hasCode } from '../lib/scanSearch.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { oemMatch } from '../lib/oem.js';
import { searchList } from '../lib/searchText.js';

// ---------------------------------------------------------------------
// (2026-12-19) YUK KIRIMDA MAHSULOT TANLASH — uzun ro'yxat o'rniga qidiruv.
//
// • Skaner bilan shtrix-kodni o'qitsa — mahsulot darhol tanlanadi.
// • Nomi / brendi / mashinasi / kodi bo'yicha yozsa — mos keladiganlar
//   chiqadi, ↑↓ va Enter (yoki bosish) bilan tanlanadi.
// • Skanerlangan kod hech bir mahsulotda bo'lmasa — onUnknownCode(kod)
//   chaqiriladi (qator «Yangi mahsulot»ga o'tib, kod shu yerga yoziladi).
// ---------------------------------------------------------------------

function codesOf(p) {
  return [p.barcode, ...(p.alt_barcodes || [])].map((c) => String(c || '').trim()).filter(Boolean);
}

export default function KirimProductPicker({ products: all, value, onSelect, onUnknownCode, autoFocus = false, optional = false }) {
  const products = useMemo(() => all.filter((p) => !p.is_combo), [all]); // komboga kirim qilinmaydi
  const selected = useMemo(() => (value ? products.find((p) => String(p.id) === String(value)) : null), [products, value]);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [msg, setMsg] = useState('');
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => { if (autoFocus) inputRef.current?.focus(); }, [autoFocus]);

  const matches = useMemo(() => {
    if (!text.trim()) return products.slice(0, 40);
    const exact = products.filter((p) => codesOf(p).includes(text.trim()) || oemMatch(p.oem_codes, text));
    const rest = searchList(products, text, (p) => [p.name, p.brand, p.car_models], codesOf);
    return [...new Set([...exact, ...rest])].slice(0, 60);
  }, [products, text]);

  useEffect(() => { setHi(0); }, [text]);
  useEffect(() => {
    const el = listRef.current?.children?.[hi];
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [hi]);

  function pick(p) {
    onSelect(String(p.id));
    setText('');
    setOpen(false);
    setMsg('');
  }

  // Skaner yoki kamera: kod topilsa true.
  function takeCode(code) {
    const exact = products.find((p) => hasCode(codesOf(p), code));
    if (exact) { pick(exact); return true; }
    const byOem = products.filter((p) => oemMatch(p.oem_codes, code));
    if (byOem.length === 1) { pick(byOem[0]); return true; }
    if (!byOem.length && /^\d{6,}$/.test(code) && onUnknownCode) {
      setText('');
      setOpen(false);
      onUnknownCode(code);
      return true;
    }
    return false;
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, Math.max(0, matches.length - 1))); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); return; }
    if (e.key === 'Escape') { setOpen(false); return; }
    if (e.key === 'Enter') {
      // Skaner oxirida Enter yuboradi — forma saqlanib ketmasin.
      e.preventDefault();
      const code = text.trim();
      if (!code) return;
      if (takeCode(code)) return;
      if (matches[hi]) pick(matches[hi]);
      else { setMsg('Topilmadi'); e.currentTarget.select(); }
    }
  }

  const shown = open ? text : (selected ? `${selected.name}${selected.brand ? ` (${selected.brand})` : ''}` : text);

  return (
    <div className="kpp">
      <div className="scan-row">
      <input
        ref={inputRef}
        className={selected && !open ? 'kpp-input kpp-input--chosen' : 'kpp-input'}
        placeholder="🔍 Nomi yoki skaner bilan shtrix-kod"
        value={shown}
        onFocus={(e) => { setOpen(true); setText(''); setMsg(''); setTimeout(() => e.target.select(), 0); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setText(e.target.value); setOpen(true); setMsg(''); }}
        onKeyDown={onKeyDown}
        autoComplete="off"
      />
      <ScanButton onCode={(code) => { if (!takeCode(code)) { setText(code); setOpen(true); setMsg('Topilmadi'); inputRef.current?.focus(); } }} />
      </div>
      {/* Forma «required» tekshiruvi uchun yashirin maydon */}
      <input className="kpp-req" tabIndex={-1} required={!optional} value={value || ''} onChange={() => {}} aria-hidden="true" />
      {msg && <div className="kpp-msg">{msg}</div>}
      {open && (
        <div className="kpp-list" ref={listRef}>
          {matches.length === 0 && <div className="kpp-empty">Topilmadi. Yangi mahsulot bo'lsa, «Yangi» belgisini bosing.</div>}
          {matches.map((p, i) => (
            <div
              key={p.id}
              className={i === hi ? 'kpp-item kpp-item--hi' : 'kpp-item'}
              onMouseDown={(e) => { e.preventDefault(); pick(p); }}
              onMouseEnter={() => setHi(i)}
            >
              <span className="kpp-name">{p.name}{p.brand ? <small> ({p.brand})</small> : null}</span>
              <span className="kpp-meta">{p.car_models ? `${p.car_models} · ` : ''}{Math.round((Number(p.quantity) || 0) * 1000) / 1000} {p.unit || 'dona'}{p.barcode ? ` · ${p.barcode}` : ''}{p.oem_codes?.length ? ` · 🔩 ${p.oem_codes.join(', ')}` : ''}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
