// ---------------------------------------------------------------------
// (2026-12-25) DO'KON PASPORTI — bitta do'konning hamma havolasi va uni
// ochish ro'yxati (faqat Posway egasining markazida).
//
//  MAXFIY NARSA BU YERGA YOZILMAYDI: parol, bot tokeni, DATABASE_URL va
//  boshqa kalitlar Bitwarden'da turadi. Shunga o'xshagan matn saqlanmaydi.
//  `auto` qadamlarni odam belgilamaydi — do'konning o'zi yuborgan holatdan.
// ---------------------------------------------------------------------
import { mainData, runInBranch, writeData, MAIN_BRANCH } from '../db/store.js';
import { notifyOwners } from './customerBot.js';
import { LAW, LAW_CHECKED, LAW_NOTE, placeOf } from './markazLaw.js';

export const LINKS = [
  ['site', '🖥 Posway manzili', 'https://dokon.onrender.com'],
  ['api', '⚙️ Server manzili', 'https://dokon-api.onrender.com'],
  ['bot', '🤖 Mijozlar boti', 'https://t.me/dokon_bot'],
  ['group', '👥 Zakas guruhi', 'https://t.me/+...'],
  ['render', '🚀 Render', 'https://dashboard.render.com/...'],
  ['github', '📦 GitHub', 'https://github.com/dokon/posway'],
  ['supabase', '🗄 Supabase', 'https://supabase.com/dashboard/project/...'],
  ['vault', '🔐 Bitwarden papkasi', 'https://vault.bitwarden.com/...'],
  ['mail', '✉️ Gmail', 'dokon@gmail.com'],
];
export const STEPS = [
  ['Hisoblar', [
    ['gmail', "Do'kon uchun yangi Gmail ochildi"],
    ['vault', "Bitwarden'da do'kon papkasi ochildi. Parol va kodlar faqat shu yerga yoziladi"],
    ['github', 'GitHub: kod nusxasi alohida, Private'],
    ['supabase', 'Supabase: yangi baza, Frankfurt'],
    ['render', 'Render: Frankfurt, karta ulandi'],
  ]],
  ['Server', [
    ['env', 'Render, server: DATABASE_URL va APP_URL (sahifa manzili) yozildi'],
    ['base', "Render, sahifa: VITE_API_BASE ga SHU do'kon serveri yozildi. Yozilmasa, Posway ochilmaydi"],
    ['db', 'Haqiqiy bazaga ulangan', 'auto'],
    ['linked', 'Boshqaruv markaziga ulangan', 'auto'],
  ]],
  ['Posway', [
    ['password', 'admin123 paroli almashtirilgan', 'auto'],
    ['bot', 'Telegram bot ulangan', 'auto'],
    ['shop', "Do'kon nomi, logotipi, telefoni va chek ko'rinishi qo'yildi"],
    ['printer', 'Chek va etiketka printeri sinab chiqarildi'],
    ['staff', "Xodimlar qo'shildi, ruxsatlari berildi"],
  ]],
  ['Sinov va mahsulotlar', [
    ['trial', "Sinov: kirim, sotuv, qaytarish, kassa yopish to'g'ri chiqdi"],
    ['zero', '«Noldan boshlash» bilan sinov yozuvlari tozalandi'],
    ['stock', 'Mahsulotlar kiritildi, qoldiq sanab solishtirildi'],
    ['backup', 'Zaxira nusxa olingan (oxirgi 2 kunda)', 'auto'],
  ]],
  ['Topshirish', [
    ['contract', 'Shartnoma imzolandi'],
    ['serverpay', "Server to'lovi sanasi va karta muddati yozildi"],
    ['guide', "Qo'llanma berildi, egasiga ko'rsatildi"],
    ['handover', "Hisoblar va Bitwarden papkasi egasiga topshirildi"],
  ]],
];
const HAND = STEPS.flatMap((g) => g[1]).filter((s) => !s[2]).map((s) => s[0]);

const SECRET = [/\d{6,}:[A-Za-z0-9_-]{30,}/, /postgres(ql)?:\/\//i, /\b(parol|password|пароль|token|secret|kalit)\b\s*[:=]/i, /[?&#](key|token|secret|password|access_token)=/i, /\/\/[^/\s]*:[^/\s]*@/, /\beyJ[A-Za-z0-9_-]{20,}/, /\b(ghp|gho|github_pat|sk|rnd|sbp)_[A-Za-z0-9_]{16,}/];
export const looksSecret = (v) => SECRET.some((r) => r.test(String(v || '')));
export const SECRET_ERROR = "Bu maxfiy kodga o'xshaydi, bu yerda saqlanmaydi. Uni Bitwarden'ga yozing.";

const shop = (id) => mainData().meta?.markaz?.shops?.find((s) => s.id === String(id));
const NONE = { status: 404, error: "Do'kon topilmadi" };

function autoSteps(s) {
  const l = s.key ? s.last : null;
  return { linked: !!l, db: !!l?.setup?.db, password: !!l && l.setup?.default_password === false, bot: !!l?.setup?.bot, backup: !!l?.setup?.backup && Date.now() - Date.parse(l.setup.backup) < 2 * 86400000 };
}
export function passView(s) {
  const auto = autoSteps(s);
  const done = s.pass?.steps || {};
  const links = { ...(s.pass?.links || {}) };
  if (!links.site && s.url) links.site = s.url;
  const groups = STEPS.map(([title, list]) => ({ title, steps: list.map(([key, text, kind]) => ({ key, text, auto: !!kind, done: kind ? !!auto[key] : !!done[key], at: kind ? null : done[key] || null })) }));
  const all = groups.flatMap((g) => g.steps);
  return { links, groups, place: placeOf(s.key ? s.last?.setup?.region : null, done), law: { checked: LAW_CHECKED, note: LAW_NOTE, groups: LAW }, done: all.filter((x) => x.done).length, total: all.length };
}
export function savePass(id, b) {
  const s = shop(id);
  if (!s) return NONE;
  const links = { ...(s.pass?.links || {}) };
  for (const [k, label] of LINKS) {
    if (b?.links?.[k] === undefined) continue;
    const v = String(b.links[k] || '').trim().slice(0, 300);
    if (!v) { delete links[k]; continue; }
    if (looksSecret(v)) return { error: SECRET_ERROR };
    if (k === 'mail') { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { error: "Gmail noto'g'ri yozilgan" }; links[k] = v; continue; }
    try { const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`); if (u.protocol !== 'https:' || !u.hostname.includes('.')) throw new Error(); links[k] = u.href.replace(/\/$/, ''); } catch { return { error: `${label}: havola noto'g'ri` }; }
  }
  const steps = { ...(s.pass?.steps || {}) };
  for (const [k, on] of Object.entries(b?.steps || {})) if (HAND.includes(k)) { if (on) steps[k] = steps[k] || new Date().toISOString().slice(0, 10); else delete steps[k]; }
  s.pass = { links, steps };
  runInBranch(MAIN_BRANCH, () => writeData(mainData()));
  return {};
}
// Botiga boradi — yopiq kanalga o'tkazib, qadab qo'yadi. Faqat havolalar.
export async function sendPass(id) {
  const s = shop(id);
  if (!s) return NONE;
  const v = passView(s);
  const day = (d) => String(d).split('-').reverse().join('.');
  const text = [
    `📇 DO'KON PASPORTI: ${s.name}`, '',
    ...[s.owner && `👤 Egasi: ${s.owner}`, s.phone && `📞 ${s.phone}`].filter(Boolean), '',
    ...LINKS.filter(([k]) => v.links[k]).map(([k, label]) => `${label}: ${v.links[k]}`), '',
    `💳 To'lov: ${s.pay.kind === 'oylik' ? `muddatli${s.pay.until ? `, ${day(s.pay.until)} gacha` : ''}` : 'bir martalik'}`,
    v.place.ok ? '📍 Server va baza: Germaniya, Frankfurt' : '📍 Server joyi hali tasdiqlanmagan',
    `✅ Tayyorligi: ${v.done}/${v.total}`,
    '', "🔐 Parol va kodlar bu yerda yozilmaydi, ular Bitwarden'da.",
  ].join('\n').replace(/\n{3,}/g, '\n\n');
  const sent = await runInBranch(MAIN_BRANCH, () => notifyOwners(text, { link_preview_options: { is_disabled: true } }));
  return sent ? { sent } : { error: 'Botingizga yuborilmadi. Avval botda /start bosing.' };
}

// Mijozga beriladigan varaq: ichki havolalar yo'q. Joyi tasdiqlanmagan bo'lsa chiqmaydi.
export async function sendLaw(id) {
  const s = shop(id);
  if (!s) return NONE;
  if (!passView(s).place.ok) return { error: 'Server va baza Frankfurtda ekani hali tasdiqlanmagan. Varaq shundan keyin yuboriladi.' };
  const text = [
    `🛡 SERVER VA QONUN: ${s.name}`, '',
    '📍 Server va baza: Germaniya, Frankfurt', '',
    ...LAW.flatMap(([title, list]) => [title, ...list.flatMap(([t, src]) => [`• ${t}`, src && `   ${src}`].filter(Boolean)), '']),
    '🔗 Rasmiy matnlar:', ...new Set(LAW.flatMap((g) => g[1]).map((x) => x[2]).filter(Boolean)), '',
    `📅 Tekshirilgan sana: ${LAW_CHECKED}`, LAW_NOTE,
  ].join('\n');
  const sent = await runInBranch(MAIN_BRANCH, () => notifyOwners(text, { link_preview_options: { is_disabled: true } }));
  return sent ? { sent } : { error: 'Botingizga yuborilmadi. Avval botda /start bosing.' };
}
