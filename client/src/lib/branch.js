// ---------------------------------------------------------------------
// (2026-12-21) FILIAL: shu oyna qaysi filialda ishlayapti.
//
// Filial sahifa OCHILGANDA bir marta aniqlanadi va oyna yopilguncha
// o'zgarmaydi: boshqa oynada filial almashtirilsa ham, bu oynadagi savat
// boshqa filialga yozilib ketmaydi. Almashtirilganda sahifa qayta ochiladi.
// Asosiy filial (1) — kalitlar avvalgidek, filiallardan oldingi savat va
// qoralamalar yo'qolmaydi.
// ---------------------------------------------------------------------
const KEY = 'posway_filial';

function read() {
  try {
    // Botdagi tugma kerakli filialni o'zi aytadi (?filial=2).
    const url = new URL(window.location.href);
    const q = Number(url.searchParams.get('filial'));
    if (q > 0) {
      localStorage.setItem(KEY, String(q));
      url.searchParams.delete('filial');
      window.history.replaceState(window.history.state, '', url);
      return q;
    }
    return Number(localStorage.getItem(KEY)) || null;
  } catch {
    return null;
  }
}
const current = typeof window === 'undefined' ? null : read();

export const branchId = () => current || 1;
export const branchHeader = () => (current ? { 'X-Filial': String(current) } : {});
// Shu filialga tegishli xotira kaliti (savat, qoralama, oxirgi nusxa...).
export const branchKey = (key) => (branchId() === 1 ? key : `${key}@f${branchId()}`);

function remember(id) {
  try {
    if (id) localStorage.setItem(KEY, String(id));
    else localStorage.removeItem(KEY);
  } catch { /* xotira yopiq */ }
}
export function switchBranch(id) {
  remember(id);
  window.location.assign('/');
}
// Server boshqa filialni aytdi (birinchi kirish yoki ruxsat o'zgargan) —
// true qaytsa sahifa qayta ochilyapti.
export function followServer(filial) {
  if (!filial || filial.id === branchId()) {
    if (filial && !current) remember(filial.id);
    return false;
  }
  remember(filial.id);
  window.location.reload();
  return true;
}
export function leaveBranch() {
  remember(null);
  window.location.reload();
}
