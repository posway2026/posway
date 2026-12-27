// ---------------------------------------------------------------------
// (2026-12-25) DO'KON TOMONI: boshqaruv markaziga holat yuborish.
// mainData().meta.markaz_link = { api, id, key, url, sales, at, error }
// Savdo summasi `sales` yoqilganda yuboriladi (egasining roziligi), odatda O'CHIQ.
// ---------------------------------------------------------------------
import { dbRegion } from './markazLaw.js';
import bcrypt from 'bcryptjs';
import { isConfigured } from './telegram.js';
import { listSnapshots, mainData, runInBranch, writeData, readData, activeBranches, MAIN_BRANCH } from '../db/store.js';
import { computeShopSnapshot } from './snapshot.js';
import { state as korikState } from './korik.js';
import { errors } from './errorLog.js';
import { healthCheck } from './healthCheck.js';
import { tashkentToday } from './customerBot.js';
import { adStats, sendAds } from './adSend.js';
import { shopName } from './shopInfo.js';

const EVERY = 15 * 60000;
const link = () => mainData().meta?.markaz_link || null;
const save = () => runInBranch(MAIN_BRANCH, () => writeData(mainData()));
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//;

async function post(api, path, body, headers = {}) {
  const r = await fetch(`${api}/markaz/${path}`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000), headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
}

export function linkState() {
  const l = link();
  return l ? { linked: true, sales: !!l.sales, at: l.at || null, error: l.error || '' } : { linked: false };
}

export async function connect({ code, url, sales }) {
  let c;
  try { c = JSON.parse(Buffer.from(String(code || '').trim(), 'base64url').toString()); } catch { c = null; }
  const api = String(c?.u || '').replace(/\/+$/, '');
  if (!c?.i || !c?.s || !(api.startsWith('https://') || (!process.env.RENDER && LOCAL.test(`${api}/`)))) return { error: "Ulanish kodi noto'g'ri. To'liq nusxa oling." };
  let r;
  try { r = await post(api, 'join', { id: c.i, secret: c.s, url }); } catch { return { error: "Markazga ulanib bo'lmadi. Birozdan keyin urinib ko'ring." }; }
  if (r.status !== 200 || !r.j.key) return { error: r.j.error || "Markaz ulamadi" };
  const d = mainData();
  if (!d.meta) d.meta = {};
  d.meta.markaz_link = { api, id: r.j.id, key: r.j.key, sales: !!sales, at: null, error: '' };
  save();
  await sendReport();
  return linkState();
}
export async function setSales(on) {
  const l = link();
  if (!l) return { error: 'Markazga ulanmagan' };
  l.sales = !!on;
  save();
  await sendReport(); // o'chirilsa — markazdagi summa ham shu zahoti o'chadi
  return linkState();
}
export function disconnect() { delete mainData().meta.markaz_link; save(); return linkState(); }

// Do'kon qanchalik tayyor: markazdagi «Pasport» ro'yxati shundan o'zi belgilanadi.
let pw = null; // { hash, bad } — bir xil parolni har safar tekshirmaymiz
async function setup() {
  const admin = (mainData().users || []).find((u) => u.username === 'admin' && u.active !== false);
  if (admin && pw?.hash !== admin.password_hash) pw = { hash: admin.password_hash, bad: await bcrypt.compare('admin123', admin.password_hash) };
  const last = await Promise.resolve(runInBranch(MAIN_BRANCH, () => listSnapshots())).catch(() => []);
  const at = (last || []).map((x) => x.created_at || x.at).filter(Boolean).map((x) => new Date(x).toISOString()).sort().at(-1) || null;
  return { db: !!process.env.DATABASE_URL, region: dbRegion(), bot: runInBranch(MAIN_BRANCH, () => isConfigured()), default_password: admin ? pw.bad : false, backup: at };
}
export function buildReport(withSales) {
  const k = korikState();
  const data = mainData();
  const day = Date.now() - 86400000;
  const out = {
    name: shopName(data) || '', version: String(process.env.RENDER_GIT_COMMIT || '').slice(0, 7),
    branches: activeBranches().length, staff: (data.users || []).filter((u) => u.active !== false).length,
    products: 0, errors: errors().filter((e) => Date.parse(e.last) > day).length, problems: 0, ads: adStats(),
    korik: k.open ? { until: k.door.until, mode: k.door.mode, inside: !!k.inside } : null, sales: null,
  };
  for (const h of healthCheck()) { out.products += h.products; out.problems += h.problems.length; }
  if (withSales) {
    out.sales = { day: tashkentToday(), today: { total: 0, count: 0 }, month: { total: 0, count: 0 } };
    for (const b of activeBranches()) {
      const s = runInBranch(b.id, () => computeShopSnapshot(readData()));
      for (const [to, from] of [['today', s.todaySales], ['month', s.monthSales]]) { out.sales[to].total += from.total; out.sales[to].count += from.count; }
    }
  }
  return out;
}
async function photoOf(l, id) {
  const r = await fetch(`${l.api}/markaz/ad/${id}/photo`, { redirect: 'error', signal: AbortSignal.timeout(20000), headers: { 'x-dokon': l.id, 'x-kalit': l.key } });
  return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
}
// Fonda ketadi; tugagach natija (faqat sonlar) markazga qaytadi.
function deliver(l, ads) {
  sendAds(ads, (id) => photoOf(l, id)).then((n) => { if (n) sendReport(); }).catch((e) => console.log(`⚠️ Reklama: ${e.message}`));
}
let busy = null;
export function sendReport() {
  if (!link()) return Promise.resolve();
  // Ketayotgan hisobot eski holatni olgan bo'lishi mumkin: tugagach yana biri ketadi.
  busy = (busy || Promise.resolve()).then(async () => {
    const l = link();
    if (!l) return;
    let error = '';
    try {
      const r = await post(l.api, 'report', { ...buildReport(l.sales), setup: await setup() }, { 'x-dokon': l.id, 'x-kalit': l.key });
      if (r.status === 200 && r.j.ads?.length) deliver(l, r.j.ads);
      if (r.status === 200) l.at = new Date().toISOString(); else error = r.j.error || `Markaz javobi: ${r.status}`;
    } catch { error = "Markaz bilan aloqa yo'q"; }
    if (l.error !== error || !error) { const was = l.error; l.error = error; if (was !== error || !l.saved || Date.now() - l.saved > 6 * 3600000) { l.saved = Date.now(); save(); } }
  }).catch((e) => console.log(`⚠️ Markaz: ${e.message}`));
  return busy;
}
export function startMarkazLink() {
  setTimeout(sendReport, 20000);
  setInterval(sendReport, EVERY);
}
