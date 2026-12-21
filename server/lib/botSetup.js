// ---------------------------------------------------------------------
// (2026-12-21) BOTNI POSWAY ICHIDAN ULASH (Sozlamalar → 🤖 Telegram bot).
//
// Har filialning o'z boti bo'lishi mumkin; bo'lmasa — asosiy filial botida
// ishlayveradi. Token bazada (umumiy qismda) turadi: sahifaga, jurnalga va
// zaxira nusxaga hech qachon chiqmaydi.
// Egasi va zakas guruhi bir martalik havola bilan ulanadi — Telegram ID
// yozish yoki server sozlamasiga kirish kerak emas.
// ---------------------------------------------------------------------

import crypto from 'crypto';
import {
  sharedData, mainData, writeShared, readData, writeData, branchData, activeBranches, currentBranchId, branchName, isMultiBranch, MAIN_BRANCH,
} from '../db/store.js';
import {
  botOf, ownBot, botToken, botUsername, servedBranchIds, getOwnerIds, envOwnerIds, runWithBot, setupBot, webhookBase, askTelegram,
} from './telegram.js';

const TTL_MS = 10 * 60 * 1000;
const codes = new Map(); // kod → { kind, branch, expires }

const botNumber = (token) => String(token || '').split(':')[0];

// Bot almashgach eski botga tegishli narsalar yaramaydi: guruhga yangi bot
// qo'shilishi, QR rasm qaytadan yuklanishi kerak.
function forgetBotLinks(ids) {
  for (const id of ids) {
    const data = branchData(id);
    if (!data?.meta) continue;
    if (data.meta.zakaz_group) data.meta.zakaz_group = null;
    if (data.meta.payment_qr) data.meta.payment_qr.tg_file_id = null;
    writeData(data);
  }
}

// Server sozlamasidagi ega faqat ID bilan yozilgan — ismini Telegram'dan olamiz.
const names = new Map(); // ID → ism
async function ownerName(id, token) {
  if (names.has(id)) return names.get(id);
  for (const tk of new Set([token, botToken(MAIN_BRANCH)])) {
    if (!tk) continue;
    try {
      const c = await askTelegram(tk, 'getChat', { chat_id: id });
      const name = [c.first_name, c.last_name].filter(Boolean).join(' ') || (c.username ? `@${c.username}` : '');
      if (name) {
        names.set(id, name);
        return name;
      }
    } catch { /* bu botda hali /start bosmagan */ }
  }
  const u = (mainData().users || []).find((x) => String(x.telegram_id || '') === id);
  return u ? u.telegram_name || u.full_name : '';
}

export async function botStatus() {
  const branch = currentBranchId();
  const bot = botOf(branch);
  const token = botToken(bot);
  const own = ownBot(branch);
  const env = envOwnerIds();
  const saved = sharedData().bots[bot]?.owners || [];
  const g = readData().meta?.zakaz_group || null;
  const out = {
    branch: branchName(branch), multi: isMultiBranch(), main: branch === MAIN_BRANCH,
    configured: !!token, own: !!own, shared_from: !own && branch !== MAIN_BRANCH && token ? branchName(MAIN_BRANCH) : null,
    from_server: bot === MAIN_BRANCH && !own && !!token,
    username: token ? botUsername(bot) : '', ok: false, problem: '',
    owners: [
      ...env.map((id) => ({ id, name: '', fixed: true })),
      ...saved.filter((o) => !env.includes(String(o.id))).map((o) => ({ id: String(o.id), name: o.name || '', fixed: false })),
    ],
    group: g ? { title: g.title || 'Guruh', connected_at: g.connected_at } : null,
  };
  if (!token) return out;
  for (const o of out.owners) if (!o.name) o.name = await ownerName(o.id, token);
  try {
    const me = await askTelegram(token, 'getMe');
    out.username = me.username || out.username;
    const hook = await askTelegram(token, 'getWebhookInfo');
    const mine = webhookBase();
    if (!hook.url) out.problem = "Bot serverga ulanmagan. Tokenni qaytadan saqlang.";
    else if (mine && !hook.url.startsWith(`${mine}/`)) out.problem = 'Bu bot hozir boshqa serverga ulangan. Bitta bot bir vaqtda faqat bitta Posway\'da ishlaydi.';
    else out.ok = true;
  } catch (err) {
    out.problem = /unauthorized|not found/i.test(err.message) ? "Token ishlamayapti (BotFather'da almashtirilgan bo'lishi mumkin). Yangisini qo'ying." : err.message;
  }
  return out;
}

export async function saveBotToken(rawToken, { force = false } = {}) {
  const branch = currentBranchId();
  const token = String(rawToken || '').trim();
  if (!/^\d{5,}:[\w-]{30,}$/.test(token)) return { error: "Token noto'g'ri. BotFather bergan yozuvni to'liq nusxalang (masalan 123456:ABC...)" };
  if (!webhookBase()) return { error: "Server manzili (HTTPS) sozlanmagan, botni ulab bo'lmaydi" };
  const before = botToken(botOf(branch));
  // Bitta bot ikki filialga ikki marta ulanmasin (umumiy bot kerak bo'lsa — o'z botisiz qoldiriladi).
  for (const b of activeBranches()) {
    if (b.id !== branch && (ownBot(b.id) || b.id === MAIN_BRANCH) && botNumber(botToken(b.id)) === botNumber(token)) return { error: `Bu bot «${b.name}» filialiniki. Boshqa bot yarating` };
  }
  let me;
  let hook;
  try {
    me = await askTelegram(token, 'getMe');
    hook = await askTelegram(token, 'getWebhookInfo');
  } catch (err) {
    return { error: /unauthorized|not found/i.test(err.message) ? "Telegram bu tokenni tanimadi. BotFather'dan qaytadan nusxalang" : err.message };
  }
  if (hook.url && !hook.url.startsWith(`${webhookBase()}/`) && !force) {
    return { error: `@${me.username} hozir boshqa serverda ishlayapti. Bu yerga ulansa, u yerda ishlamay qoladi.`, need_force: true };
  }
  const old = sharedData().bots[branch];
  const same = botNumber(before) === botNumber(token);
  const affected = servedBranchIds(branch).length && ownBot(branch) ? servedBranchIds(branch) : branch === MAIN_BRANCH ? servedBranchIds(MAIN_BRANCH) : [branch];
  sharedData().bots[branch] = { token, username: me.username || '', name: me.first_name || '', owners: old?.owners || [], connected_at: new Date().toISOString() };
  writeShared();
  if (!same) forgetBotLinks(affected);
  if (old?.token && botNumber(old.token) !== botNumber(token)) await askTelegram(old.token, 'deleteWebhook').catch(() => {});
  const problem = await runWithBot(branch, () => setupBot());
  if (problem) return { error: problem };
  return { ok: true };
}

export async function removeBot() {
  const branch = currentBranchId();
  const old = sharedData().bots[branch];
  if (!old?.token) return { error: "Bu filialning o'z boti yo'q" };
  const affected = servedBranchIds(branch);
  const { token, ...rest } = old;
  // Asosiy botda egalar ro'yxati qoladi (server sozlamasidagi botga qaytadi).
  if (branch === MAIN_BRANCH) sharedData().bots[branch] = { owners: rest.owners || [] };
  else delete sharedData().bots[branch];
  writeShared();
  forgetBotLinks(affected);
  await askTelegram(token, 'deleteWebhook').catch(() => {});
  if (branch === MAIN_BRANCH) await runWithBot(MAIN_BRANCH, () => setupBot());
  return { ok: true };
}

export function createBotCode(kind) {
  const branch = currentBranchId();
  const bot = botOf(branch);
  if (!botToken(bot)) return { error: 'Avval botni ulang' };
  const now = Date.now();
  for (const [c, v] of codes) if (v.expires < now) codes.delete(c);
  const code = crypto.randomBytes(8).toString('hex');
  codes.set(code, { kind, branch, expires: now + TTL_MS });
  const param = `${kind}_${code}`;
  return { link: `https://t.me/${botUsername(bot)}?${kind === 'guruh' ? 'startgroup' : 'start'}=${param}`, command: `/start ${param}`, expires_in: TTL_MS / 1000 };
}

// Botga kelgan "/start ega_KOD" yoki guruhdagi "/start guruh_KOD".
export function takeBotCode(text) {
  const m = /^\/start(?:@\w+)?\s+(ega|guruh)_([0-9a-f]{16})$/.exec(String(text || '').trim());
  if (!m) return null;
  const v = codes.get(m[2]);
  if (!v || v.kind !== m[1] || v.expires < Date.now()) return { kind: m[1], expired: true };
  return { ...v, use: () => codes.delete(m[2]) };
}

export function addOwner(bot, from) {
  const cfg = sharedData().bots[bot] || (sharedData().bots[bot] = {});
  cfg.owners = (cfg.owners || []).filter((o) => String(o.id) !== String(from.id));
  cfg.owners.push({ id: String(from.id), name: [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || '', at: new Date().toISOString() });
  writeShared();
}

export function removeOwner(id) {
  const bot = botOf(currentBranchId());
  const cfg = sharedData().bots[bot];
  if (!cfg?.owners?.some((o) => String(o.id) === String(id))) return { error: 'Topilmadi' };
  cfg.owners = cfg.owners.filter((o) => String(o.id) !== String(id));
  writeShared();
  return { ok: true, left: getOwnerIds().length };
}

export function unlinkGroup() {
  const data = readData();
  if (data.meta?.zakaz_group) {
    data.meta.zakaz_group = null;
    writeData(data);
  }
  return { ok: true };
}
