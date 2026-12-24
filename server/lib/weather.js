// ---------------------------------------------------------------------
// (2026-12-24) OB-HAVO — kassa tepasidagi bezak uchun. Ma'lumot: MET Norway
// (CC BY 4.0, manbasi ko'rsatiladi). Javobdagi muddat tugamaguncha qayta
// so'ralmaydi. Ochilmasa — bezak chiqmaydi, kassa odatdagidek ishlaydi.
// ---------------------------------------------------------------------
const API = process.env.WEATHER_URL || 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
const AGENT = 'Posway/1.0 github.com/posway2026/posway';
export const CITIES = [
  ['toshkent', 'Toshkent', 41.31, 69.28], ['nurafshon', 'Nurafshon', 41.04, 69.36], ['chirchiq', 'Chirchiq', 41.47, 69.58], ['angren', 'Angren', 41.02, 70.14],
  ['olmaliq', 'Olmaliq', 40.84, 69.6], ['bekobod', 'Bekobod', 40.22, 69.27], ['yangiyol', "Yangiyo'l", 41.11, 69.05], ['andijon', 'Andijon', 40.78, 72.34], ['asaka', 'Asaka', 40.64, 72.24],
  ['fargona', "Farg'ona", 40.38, 71.78], ['qoqon', "Qo'qon", 40.53, 70.94], ['margilon', "Marg'ilon", 40.47, 71.72], ['namangan', 'Namangan', 41.0, 71.67], ['chust', 'Chust', 41.0, 71.24],
  ['samarqand', 'Samarqand', 39.65, 66.96], ['kattaqorgon', "Kattaqo'rg'on", 39.9, 66.26], ['urgut', 'Urgut', 39.4, 67.24], ['buxoro', 'Buxoro', 39.77, 64.42], ['gijduvon', "G'ijduvon", 40.1, 64.68],
  ['navoiy', 'Navoiy', 40.1, 65.38], ['zarafshon', 'Zarafshon', 41.57, 64.2], ['qarshi', 'Qarshi', 38.86, 65.8], ['shahrisabz', 'Shahrisabz', 39.06, 66.83], ['termiz', 'Termiz', 37.22, 67.28], ['denov', 'Denov', 38.27, 67.9],
  ['jizzax', 'Jizzax', 40.12, 67.84], ['guliston', 'Guliston', 40.49, 68.78], ['urganch', 'Urganch', 41.55, 60.63], ['xiva', 'Xiva', 41.38, 60.36], ['nukus', 'Nukus', 42.46, 59.6],
].map(([key, name, lat, lon]) => ({ key, name, lat, lon }));

export const getCity = (data) => CITIES.find((c) => c.key === data.meta?.weather_city) || CITIES[0];
export function saveCity(data, key) {
  if (!CITIES.some((c) => c.key === key)) return false;
  if (!data.meta) data.meta = {};
  data.meta.weather_city = key;
  return true;
}

// Quyosh ufqdan pastdami (kecha) — belgida kun/tun ko'rsatilmaganda.
export function isNight({ lat, lon }, ms) {
  const d = new Date(ms);
  const day = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000;
  const rad = Math.PI / 180;
  const dec = -23.44 * Math.cos((2 * Math.PI * (day + 10)) / 365) * rad;
  const hour = d.getUTCHours() + d.getUTCMinutes() / 60 + lon / 15;
  const up = Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos((hour - 12) * 15 * rad);
  return up < -0.0145;
}

export function readForecast(json, city, nowMs = Date.now()) {
  const rows = Array.isArray(json?.properties?.timeseries) ? json.properties.timeseries : [];
  const row = [...rows].sort((a, b) => Math.abs(Date.parse(a.time) - nowMs) - Math.abs(Date.parse(b.time) - nowMs))[0];
  const temp = Number(row?.data?.instant?.details?.air_temperature);
  if (!row || !Number.isFinite(temp) || Math.abs(Date.parse(row.time) - nowMs) > 4 * 3600000) return null;
  const next = row.data.next_1_hours || row.data.next_6_hours || {};
  const code = String(next.summary?.symbol_code || '');
  const kind = /snow/.test(code) ? 'qor' : /sleet/.test(code) ? 'qor_yomgir' : /rain/.test(code) ? 'yomgir' : /fog/.test(code) ? 'tuman'
    : /^cloudy/.test(code) ? 'bulut' : /partlycloudy/.test(code) ? 'yarim_bulut' : 'ochiq';
  return {
    temp: Math.round(temp) || 0, kind, power: /heavy/.test(code) ? 3 : /light/.test(code) ? 1 : 2, thunder: /thunder/.test(code),
    night: /_night/.test(code) || (!/_day/.test(code) && isNight(city, nowMs)), wind: Math.round(Number(row.data.instant.details.wind_speed) || 0),
  };
}

const cache = new Map(); // shahar → { json, until, mod, at }
const pending = new Map();
async function load(city) {
  const old = cache.get(city.key);
  try {
    const r = await fetch(`${API}?lat=${city.lat}&lon=${city.lon}`, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json', 'user-agent': AGENT, ...(old?.mod ? { 'if-modified-since': old.mod } : {}) } });
    if (!r.ok && r.status !== 304) throw new Error(`HTTP ${r.status}`);
    const until = Math.max(Date.now() + 20 * 60000, Math.min(Date.parse(r.headers.get('expires') || '') || 0, Date.now() + 2 * 3600000));
    if (r.status === 304 && old) cache.set(city.key, { ...old, until });
    else cache.set(city.key, { json: await r.json(), mod: r.headers.get('last-modified') || '', until });
  } catch (e) {
    console.log(`Ob-havo olinmadi (${city.name}): ${e.message}`);
    cache.set(city.key, { ...(old || {}), until: Date.now() + 15 * 60000 });
  }
}
export async function getWeather(data) {
  const city = getCity(data);
  if (!(cache.get(city.key)?.until > Date.now())) {
    if (!pending.has(city.key)) pending.set(city.key, load(city).finally(() => pending.delete(city.key)));
    await pending.get(city.key);
  }
  return { city: city.key, name: city.name, now: readForecast(cache.get(city.key)?.json, city) };
}
