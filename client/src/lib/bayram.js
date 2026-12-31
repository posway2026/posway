// ---------------------------------------------------------------------
// (2026-12-31) Bayramlar: kassa tepasidagi bezak va tabrik. Internet kerak emas,
// kun kompyuterning o'z sanasidan olinadi. from/to — oy-kun, ikkalasi ham kiradi.
// Hayitlarning sanasi har yil boshqa, shuning uchun bu ro'yxatda yo'q.
// ---------------------------------------------------------------------
export const HOLIDAYS = [
  { key: 'yangi_yil', from: '12-25', to: '01-03', name: 'Yangi yil', text: "Yangi yilingiz muborak!", art: 'chiroq', colors: ['#e53935', '#fdd835', '#43a047', '#1e88e5', '#fb8c00'] },
  { key: 'vatan', from: '01-14', to: '01-14', name: 'Vatan himoyachilari kuni', text: 'Vatan himoyachilari kuni muborak!', art: 'bayroq', colors: ['#1e88e5', '#ffffff', '#43a047'] },
  { key: 'ayollar', from: '03-07', to: '03-08', name: 'Xotin-qizlar kuni', text: 'Aziz ayollar, bayramingiz muborak!', art: 'gul', icons: ['🌷', '🌸', '🌹'], colors: ['#ec407a', '#f8bbd0', '#ab47bc'] },
  { key: 'navroz', from: '03-20', to: '03-22', name: "Navro'z", text: "Navro'z ayyomingiz muborak!", art: 'gul', icons: ['🌱', '🌷', '🌼'], colors: ['#43a047', '#fdd835', '#ef6c00'] },
  { key: 'xotira', from: '05-09', to: '05-09', name: 'Xotira va qadrlash kuni', text: 'Xotira va qadrlash kuni', art: '', colors: [] },
  { key: 'mustaqillik', from: '08-31', to: '09-01', name: 'Mustaqillik kuni', text: 'Mustaqillik bayrami muborak!', art: 'bayroq', colors: ['#1e88e5', '#ffffff', '#43a047'] },
  { key: 'ustozlar', from: '10-01', to: '10-01', name: "O'qituvchi va murabbiylar kuni", text: 'Aziz ustozlar, bayramingiz muborak!', art: 'gul', icons: ['📚', '🌷', '🌼'], colors: ['#fb8c00', '#fdd835', '#43a047'] },
  { key: 'konstitutsiya', from: '12-08', to: '12-08', name: 'Konstitutsiya kuni', text: 'Konstitutsiya kuni muborak!', art: 'bayroq', colors: ['#1e88e5', '#ffffff', '#43a047'] },
];

export function holidayOn(date = new Date()) {
  const d = `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return HOLIDAYS.find((h) => (h.from <= h.to ? d >= h.from && d <= h.to : d >= h.from || d <= h.to)) || null;
}

const KEY = 'posway_bayram';
export const holidayEnabled = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export function setHolidayEnabled(on) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* shu safargina */ } }
