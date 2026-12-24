import React from 'react';
import { printReceipt, downloadReceiptPdf, buildKirimReceiptData } from '../lib/receipt.js';

// (2026-12-25) Kirim ro'yxatini (to'lovli yoki «oldindan bor») chop etish va PDF — hamma joyda bir xil.
export default function DocPrint({ doc, style }) {
  const name = `kirim-${String(doc.supplier_name || 'oldindan-bor').replace(/[^\p{L}\p{N}]+/gu, '-')}-${new Date(doc.created_at || doc.date || Date.now()).toLocaleDateString('sv-SE')}.pdf`;
  const run = (fn) => Promise.resolve().then(fn).catch((e) => alert(e.message || "Chiqarib bo'lmadi"));
  return (
    <>
      <button type="button" className="btn secondary" style={style} onClick={() => run(() => printReceipt(buildKirimReceiptData(doc)))}>🖨️ Chop etish</button>
      <button type="button" className="btn secondary" style={style} onClick={() => run(() => downloadReceiptPdf(buildKirimReceiptData(doc), name))}>📄 PDF</button>
    </>
  );
}
