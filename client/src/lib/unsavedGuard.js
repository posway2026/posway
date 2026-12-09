// ---------------------------------------------------------------------
// (2026-12-09) SAQLANMAGAN O'ZGARISHLAR — Sozlamalarda biror narsa
// o'zgartirilib, "Saqlash" bosilmasdan chiqib ketilsa (Orqaga, chap menyu,
// F2 / Kassa tugmasi), so'raladi: "Saqlansinmi?" — Ha / Yo'q / Qolish.
//
// Ochiq bo'lim o'zini setGuard({ isDirty, save }) bilan ro'yxatdan
// o'tkazadi; chiqish joylari confirmLeave() ni kutadi (true — chiqish mumkin).
// ---------------------------------------------------------------------

let guard = null;
let listener = null; // Layout'dagi so'rov oynasi

export function setGuard(g) {
  guard = g;
}

export function clearGuard(g) {
  if (!g || guard === g) guard = null;
}

export function hasUnsaved() {
  try {
    return !!(guard && guard.isDirty());
  } catch {
    return false;
  }
}

// Layout so'rov oynasini shu yerga ulaydi: ask() → Promise<'save'|'discard'|'stay'>
export function setAskHandler(fn) {
  listener = fn;
}

export async function confirmLeave() {
  if (!hasUnsaved()) return true;
  const answer = listener ? await listener() : window.confirm("Saqlanmagan o'zgarishlar bor. Saqlansinmi?") ? 'save' : 'discard';
  if (answer === 'stay') return false;
  if (answer === 'discard') {
    guard = null;
    return true;
  }
  // 'save'
  try {
    const ok = await guard.save();
    if (ok === false) return false;
    guard = null;
    return true;
  } catch {
    return false;
  }
}
