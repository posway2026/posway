// (2026-12-24) Shu qurilmaning tasodifiy belgisi: server yangi qurilmadan kirilganini
// shundan biladi. Shaxsiy ma'lumot emas.
const KEY = 'posway_qurilma';
export function deviceId() {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch { return ''; }
}
