// (2026-12-18) "Kam qolgan" qoidasi — BITTA joyda. Bosh sahifa, bot, hisobot,
// Mahsulotlar va zakas guruhi hammasi shu qoida bilan sanaydi, shunda son
// hamma joyda bir xil chiqadi (avval Bosh sahifada 15, Mahsulotlarda 11 edi).
export function isLow(p) {
  if (!p || p.is_deleted) return false;
  // Komplekt qismi — komplektdan chiqadi, alohida zakaz qilinmaydi.
  if (p.kit_parent_id != null) return false;
  if (p.is_combo) return false; // komboning o'z qoldig'i yo'q
  return Number(p.quantity || 0) <= Number(p.min_quantity || 0);
}
