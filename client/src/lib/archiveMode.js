// (2027-01-02) ARXIV OCHIQ: shu oynada hamma sahifa o'tgan yillar yozuvlari bilan ko'rinadi
// (server/lib/yearArchive.js). Oyna yopilsa yoki «Yopish» bosilsa, joriy yilga qaytadi.
const KEY = 'posway_arxiv';
const on = (() => { try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; } })();
export const archiveOpen = () => on;
export const archiveHeader = () => (on ? { 'X-Arxiv': '1' } : {});
export function setArchiveOpen(value, to) {
  try { if (value) sessionStorage.setItem(KEY, '1'); else sessionStorage.removeItem(KEY); } catch { /* e'tiborsiz */ }
  if (to) window.location.assign(to); else window.location.reload();
}
