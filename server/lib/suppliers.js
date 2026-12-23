// ---------------------------------------------------------------------
// (2026-12-08) TA'MINOTCHILAR — bitta odam ikki marta yozilib qolmasin.
//
// Ta'minotchi yozuvlarda NOMI bilan saqlanadi. Avval "Farxod" va "Farxod "
// (oxirida bo'sh joy) ikki xil ta'minotchi bo'lib qolgan edi. Endi:
//  - nom tozalanadi (boshi/oxiridagi va ortiqcha bo'sh joylar);
//  - katta-kichik harf farqi e'tiborga olinmaydi ("farxod" = "Farxod");
//  - har bir ta'minotchiga telefon raqam qo'yish mumkin — shu raqam bilan
//    boshqa nom yozilsa, yozuv raqam egasining nomiga tushadi.
// Telefonlar data.meta.supplier_profiles = { [nom]: { phone } } da.
// ---------------------------------------------------------------------

import { capFirst } from './textCase.js';

export function cleanSupplierName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim();
}

function key(name) {
  return cleanSupplierName(name).toLocaleLowerCase('uz');
}

export function supplierPhoneKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : '';
}

export function existingSupplierNames(data) {
  const names = new Set();
  for (const d of data.supplier_debts || []) if (d.supplier_name) names.add(d.supplier_name);
  for (const p of data.supplier_debt_payments || []) if (p.supplier_name) names.add(p.supplier_name);
  for (const d of [...(data.opening_docs || []), ...(data.cancelled_kirims || [])]) if (d.supplier_name) names.add(d.supplier_name);
  for (const n of Object.keys((data.meta && data.meta.supplier_profiles) || {})) names.add(n);
  return [...names];
}

export function getSupplierProfiles(data) {
  if (!data.meta) data.meta = {};
  if (!data.meta.supplier_profiles || typeof data.meta.supplier_profiles !== 'object') data.meta.supplier_profiles = {};
  return data.meta.supplier_profiles;
}

// Kiritilgan nom (va ixtiyoriy telefon) → bazadagi haqiqiy nom.
// Telefon boshqa ta'minotchiniki bo'lsa — o'sha ta'minotchi.
export function resolveSupplierName(data, name, phone = '') {
  const pk = supplierPhoneKey(phone);
  if (pk) {
    const profiles = getSupplierProfiles(data);
    const byPhone = Object.entries(profiles).find(([, p]) => supplierPhoneKey(p && p.phone) === pk);
    if (byPhone) return byPhone[0];
  }
  const clean = cleanSupplierName(name);
  if (!clean) return '';
  const k = key(clean);
  const found = existingSupplierNames(data).find((n) => key(n) === k);
  return found ? cleanSupplierName(found) : capFirst(clean);
}

// Ta'minotchiga telefon yozib qo'yish (bo'sh bo'lsa — yozilmaydi).
// Boshqa ta'minotchida shu raqam bo'lsa — xato matni qaytaradi.
export function setSupplierPhone(data, name, phone) {
  const profiles = getSupplierProfiles(data);
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) {
    if (profiles[name]) profiles[name].phone = '';
    return { ok: true };
  }
  if (digits.length < 9) return { error: "Telefon raqam to'liq emas — kamida 9 ta raqam" };
  const pk = supplierPhoneKey(phone);
  const other = Object.entries(profiles).find(([n, p]) => n !== name && supplierPhoneKey(p && p.phone) === pk);
  if (other) return { error: `Bu raqam allaqachon «${other[0]}» ta'minotchida bor` };
  profiles[name] = { ...(profiles[name] || {}), phone: String(phone).trim() };
  return { ok: true };
}

// BIR MARTALIK (har ishga tushganda xavfsiz) tozalash: bir xil odamning
// turlicha yozilgan nomlari (bo'sh joy / katta-kichik harf) bitta nomga
// keltiriladi. Birinchi uchragan yozilish saqlanadi (bo'sh joylarsiz).
export function normalizeSupplierNames(data) {
  const canonical = new Map();
  const pick = (name) => {
    if (!name) return name;
    const k = key(name);
    if (!canonical.has(k)) canonical.set(k, cleanSupplierName(name));
    return canonical.get(k);
  };
  let changed = 0;
  const fix = (list) => {
    for (const r of list || []) {
      if (!r || !r.supplier_name) continue;
      const next = pick(r.supplier_name);
      if (next !== r.supplier_name) {
        r.supplier_name = next;
        changed++;
      }
    }
  };
  // Tartib: avval eng eski yozuvlar (birinchi yozilish saqlansin).
  const byDate = (list) => (list || []).slice().sort((a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0));
  fix(byDate(data.supplier_debts));
  fix(byDate(data.supplier_debt_payments));
  fix(data.kirim_documents);
  fix(data.opening_docs);
  fix(data.cancelled_kirims);
  fix(data.stock_movements);
  return changed;
}
