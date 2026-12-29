import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { readData, writeData, nextId, isMultiBranch, currentBranchId } from '../db/store.js';
import { branchesFor, cleanBranchIds, resolveBranch, userBranchIds, listBranches } from '../lib/branches.js';
import { signToken, authRequired, roleRequired } from '../middleware/auth.js';
import { userPermissions, cleanPermissions, PERMISSION_GROUPS, ROLE_PRESETS } from '../lib/permissions.js';
import { passwordProblem, MIN_PASSWORD_LENGTH, applyPassword, openPassword } from '../lib/passwords.js';
import { createLinkCode, verifyInitData } from '../lib/tgLink.js';
import { requestReset, checkReset, consumeReset, notifyResetDone, alarm } from '../lib/passwordReset.js';
import { codeNeeded, sendLoginCode, checkLoginCode } from '../lib/loginCode.js';
import { clientIp, deviceHash, knownDevice, waitMinutes, waitText, failed, passed, forgive, tooOften } from '../lib/loginGuard.js';
import { deviceName, openSession, listSessions, closeSession, closeOthers } from '../lib/sessions.js';
import { fmtDateTime } from '../lib/customerBot.js';

const isVendor = () => String(process.env.POSWAY_VENDOR || '').trim() === '1';
const NOBODY = bcrypt.hashSync('hech-kim', 10); // yo'q loginga ham bir xil vaqtda javob beriladi

const router = Router();
const ROLES = ['admin', 'kassir', 'omborchi'];

function publicUser(u) {
  return {
    id: u.id,
    full_name: u.full_name,
    username: u.username,
    role: u.role,
    active: u.active !== false,
    permissions: userPermissions(u),
    must_change_password: !!u.must_change_password,
    // Egasi xodim parolini ko'ra oladimi (eski yozuvlarda nusxa yo'q).
    password_known: u.role !== 'admin' && !!u.password_vault,
    // (2026-12-10) Telegram Mini App'ga bog'langanmi.
    telegram_linked: !!u.telegram_id,
    created_at: u.created_at,
    ui: u.ui || null,
    // (2026-12-21) Kira oladigan filiallari.
    branches: userBranchIds(u),
  };
}

// Kirgan odamning o'zi uchun: hozir qaysi filialda va qaysilariga o'ta oladi.
function sessionUser(u, wanted) {
  const list = branchesFor(u);
  const id = resolveBranch(u, wanted) ?? list[0]?.id ?? null;
  return { ...publicUser(u), filial: list.find((b) => b.id === id) || null, filiallar: list, multi_branch: isMultiBranch(), ...(isVendor() && u.role === 'admin' && u.id !== -1 ? { vendor: true } : {}) };
}

function activeAdmins(data) {
  return data.users.filter((u) => u.role === 'admin' && u.active !== false);
}

// (2026-12-29) Qurilma belgisini yubormaydigan — 24-dekabrdan eski nusxa. Unda kod
// yozadigan joy yo'q: kod yuborilsa ham kira olmaydi. Shuning uchun yangilash so'raladi.
const OLD_COPY = "Bu kompyuterda Posway'ning eski nusxasi ochilgan. Klaviaturada Ctrl va F5 ni birga bosing (telefonda Posway'ni yopib, qayta oching), keyin yana kiring.";

const addDevice = (user, dev) => { if (dev && !knownDevice(user, dev)) user.devices = [...(user.devices || []), { h: dev, at: new Date().toISOString() }].slice(-30); };

router.post('/login', async (req, res) => {
  if (req.body?.ticket) return finishLogin(req, res);
  const { username, password, device } = req.body;
  const data = readData();
  const user = data.users.find((u) => u.username === String(username || '').trim());
  const ip = clientIp(req);
  const dev = deviceHash(device);
  const known = knownDevice(user, dev);
  const wait = waitMinutes(ip, username, known);
  if (wait) return res.status(429).json({ error: waitText(wait) });

  const ok = bcrypt.compareSync(String(password || ''), user?.password_hash || NOBODY) && !!user;
  if (!ok) {
    if (failed(ip, username) && user) alarm(`🚨 Posway: «${user.username}» loginiga kimdir parol teryapti.\n\nNotanish qurilmalar vaqtincha to'xtatildi, oldin kirgan qurilmalar ishlayveradi. Parolingiz oddiy bo'lsa, almashtiring.`);
    return res.status(400).json({ error: 'Login yoki parol xato' });
  }
  passed(ip, username);
  if (user.active === false) return res.status(403).json({ error: "Bu xodim bloklangan. Do'kon egasiga murojaat qiling." });

  // (2026-12-24) Admin notanish qurilmadan: paroldan keyin botga kelgan kod ham kerak.
  if (!known && codeNeeded(user)) {
    if (!dev) return res.status(400).json({ error: OLD_COPY });
    const r = await sendLoginCode(user, 'login', deviceName(req));
    return r.error ? res.status(429).json(r) : res.json({ need_code: true, ticket: r.ticket });
  }
  // Bot kod yubora olmaydigan holat — yangi qurilma haqida hech bo'lmasa xabar.
  if (dev && !known) {
    if (user.role === 'admin' && user.devices?.length) alarm(`🔐 Posway'ga yangi qurilmadan kirildi.\n\nLogin: ${user.username}\nVaqti: ${fmtDateTime(new Date().toISOString())}\nQurilma: ${deviceName(req)}\n\nBu siz bo'lmasangiz, botda /parol deb yozib parolni darhol almashtiring.`);
    addDevice(user, dev);
  }
  const token = signToken(user, openSession(user, req, { dev }));
  writeData(data);
  const is_default_password = user.username === 'admin' && String(password) === 'admin123';
  res.json({ token, user: { ...sessionUser(user, req.headers['x-filial']), is_default_password } });
});

function finishLogin(req, res) {
  if (tooOften(`kod2|${clientIp(req)}`, 40, 3600000)) return res.status(429).json({ error: "Juda ko'p urinildi. Bir soatdan keyin urinib ko'ring." });
  const data = readData();
  const r = checkLoginCode(data.users, req.body.ticket, req.body.code, 'login');
  if (r.error) return res.status(400).json(r);
  const dev = deviceHash(req.body.device);
  addDevice(r.user, dev);
  const sid = openSession(r.user, req, { dev });
  writeData(data);
  return res.json({ token: signToken(r.user, sid), user: { ...sessionUser(r.user, req.headers['x-filial']), is_default_password: r.user.username === 'admin' && bcrypt.compareSync('admin123', r.user.password_hash) } });
}

// (2026-12-21) Parolni unutdingizmi: kod Telegram'ga boradi (lib/passwordReset.js).
router.post('/forgot', (req, res) => {
  const username = String(req.body?.username || '').trim();
  if (!username) return res.status(400).json({ error: 'Loginingizni yozing' });
  if (tooOften(`forgot|${clientIp(req)}`, 10, 3600000)) return res.status(429).json({ error: "Juda ko'p so'raldi. Bir soatdan keyin urinib ko'ring." });
  requestReset(readData().users.find((u) => u.username === username));
  res.json({ message: "Bu login Telegram'ga ulangan bo'lsa, kod botga yuborildi. Kod kelmasa: do'kon egasi botda /parol deb yozsin, xodim esa egasidan so'rasin." });
});

router.post('/reset', (req, res) => {
  const { username, code, new_password } = req.body || {};
  if (tooOften(`reset|${clientIp(req)}`, 30, 3600000)) return res.status(429).json({ error: "Juda ko'p urinildi. Bir soatdan keyin urinib ko'ring." });
  // Eski nusxa: parol almashib qolib, baribir kira olmay qolmasin — hech narsa o'zgarmaydi.
  if (!deviceHash(req.body?.device)) return res.status(400).json({ error: OLD_COPY });
  const data = readData();
  const u = data.users.find((x) => x.username === String(username || '').trim());
  // Avval parol tekshiriladi — oddiy parol yozilgani uchun kod urinishi kuymasin.
  const problem = passwordProblem(new_password, username);
  if (problem) return res.status(400).json({ error: problem });
  if (!u || u.active === false || !checkReset(u, code)) {
    return res.status(400).json({ error: "Kod noto'g'ri yoki eskirgan. Tekshirib yozing yoki yangi kod so'rang." });
  }
  consumeReset(u);
  forgive(u.username);
  passed(clientIp(req), u.username);
  u.devices = []; // parol tiklandi — hamma qurilma qaytadan taniladi
  addDevice(u, deviceHash(req.body?.device)); // shu qurilma kodni hozirgina kiritdi
  applyPassword(u, new_password, bcrypt);
  u.token_version = (u.token_version || 0) + 1;
  u.must_change_password = false;
  u.password_reset_at = new Date().toISOString();
  u.password_reset_by = 'Login sahifasi (Telegram kodi)';
  writeData(data);
  notifyResetDone(u);
  res.json({ success: true });
});

// (2026-12-10) Telegram Mini App'dan parolsiz kirish (lib/tgLink.js).
router.post('/telegram', (req, res) => {
  const tg = verifyInitData(req.body?.initData);
  if (!tg) return res.status(401).json({ error: "Telegram tasdig'i noto'g'ri yoki eskirgan — Mini App'ni qayta oching" });
  const data = readData();
  const user = data.users.find((u) => String(u.telegram_id || '') === String(tg.id));
  if (!user) return res.status(403).json({ error: "Bu Telegram akkaunt Posway'ga ulanmagan", need_link: true });
  if (user.active === false) return res.status(403).json({ error: "Bu xodim bloklangan. Do'kon egasiga murojaat qiling." });
  const sid = openSession(user, req, { kind: 'tg' });
  writeData(data);
  res.json({ token: signToken(user, sid), user: sessionUser(user, req.headers['x-filial']) });
});

// Bog'lash kodi — kompyuterdagi Posway'da olinadi, botga yuboriladi.
router.post('/me/telegram-code', authRequired, (req, res) => {
  res.json(createLinkCode(req.user.id));
});

// Telegram bog'lanishini uzish.
router.delete('/me/telegram', authRequired, (req, res) => {
  const data = readData();
  const u = data.users.find((x) => x.id == req.user.id);
  if (!u) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
  delete u.telegram_id;
  delete u.telegram_name;
  writeData(data);
  res.json({ success: true });
});

// Har safar ilova ochilganda — hozirgi rol va ruxsatlar shu yerdan olinadi.
router.get('/me', authRequired, (req, res) => {
  const data = readData();
  if (req.user.master) return res.json({ ...sessionUser({ ...req.user, active: true }, req.headers['x-filial']), master: req.user.master, is_default_password: false });
  const u = data.users.find((x) => x.id == req.user.id);
  // Bir martalik o'tish: shu yangilanishdan OLDIN kirgan qurilma tanish deb olinadi
  // (eski kalitda `d` belgisi yo'q va u 7 kunda tugaydi).
  const dev = deviceHash(req.headers['x-qurilma']);
  if (dev && !req.tokenNew && !knownDevice(u, dev)) { addDevice(u, dev); writeData(data); }
  // Ro'yxatga tushmagan eski kirish — yozib, yangi kalit beriladi.
  let token;
  if (!req.sessionId && dev) { token = signToken(u, openSession(u, req, { dev })); writeData(data); }
  return res.json({ ...(token ? { token } : {}), ...sessionUser(u, req.headers['x-filial']),  is_default_password: u.username === 'admin' && bcrypt.compareSync('admin123', u.password_hash) });
});

// (2026-12-22) Xodimning o'z mavzusi: rang, shrift, yozuv kattaligi.
const UI = { theme: ['klassika', 'premium', 'diamond', 'atirgul', 'tungi'], font: ['oddiy', 'yumaloq', 'qalin', 'ixcham', 'kitobiy'], size: ['oddiy', 'katta', 'juda'], til: ['lotin', 'kirill', 'yangi', 'rus'] };
router.put('/me/ui', authRequired, (req, res) => {
  const data = readData();
  const u = data.users.find((x) => x.id == req.user.id);
  if (!u) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
  u.ui = Object.fromEntries(Object.entries(UI).map(([k, list]) => [k, list.includes(req.body?.[k]) ? req.body[k] : list[0]]));
  writeData(data);
  return res.json(u.ui);
});

// O'z parolini o'zgartirish (har qanday xodim).
router.post('/me/password', authRequired, (req, res) => {
  const { old_password, new_password } = req.body || {};
  const data = readData();
  const u = data.users.find((x) => x.id == req.user.id);
  const problem = passwordProblem(new_password, u.username);
  if (problem) return res.status(400).json({ error: problem });
  if (!bcrypt.compareSync(String(old_password || ''), u.password_hash)) {
    return res.status(400).json({ error: 'Hozirgi parol xato' });
  }
  if (String(old_password) === String(new_password)) {
    return res.status(400).json({ error: "Yangi parol eskisidan farq qilsin" });
  }
  // Xodim o'zi almashtirsa ham — egasi yangi parolni Xodimlar sahifasida ko'radi.
  applyPassword(u, new_password, bcrypt);
  u.token_version = (u.token_version || 0) + 1;
  u.must_change_password = false;
  u.devices = []; // boshqa qurilmalar qaytadan kod so'raydi
  const dev = deviceHash(req.body?.device);
  addDevice(u, dev);
  const sid = openSession(u, req, { dev });
  writeData(data);
  res.json({ token: signToken(u, sid), user: sessionUser(u, currentBranchId()) });
});

// (2026-12-24) Ulangan qurilmalar: har kim o'zinikini, admin hammanikini ko'radi va chiqaradi.
router.get('/devices', authRequired, (req, res) => {
  const users = readData().users.filter((u) => u.id === req.user.id || req.user.role === 'admin');
  res.json(users.map((u) => ({ id: u.id, full_name: u.full_name, username: u.username, devices: listSessions(u, u.id === req.user.id ? req.sessionId : null) }))
    .sort((a, b) => Number(b.id === req.user.id) - Number(a.id === req.user.id) || b.devices.length - a.devices.length));
});
router.delete('/devices/:userId(\\d+)/:sid', authRequired, (req, res) => {
  const data = readData();
  const u = data.users.find((x) => Number(x.id) === Number(req.params.userId));
  if (!u || (u.id !== req.user.id && req.user.role !== 'admin')) return res.status(403).json({ error: 'Ruxsat yo\'q' });
  if (!closeSession(u, req.params.sid)) return res.status(404).json({ error: 'Bu qurilma allaqachon chiqarilgan' });
  writeData(data);
  res.json({ success: true });
});
router.post('/devices/close-others', authRequired, (req, res) => {
  const data = readData();
  const u = data.users.find((x) => x.id === req.user.id);
  const sid = req.sessionId || openSession(u, req, { dev: deviceHash(req.headers['x-qurilma']) });
  const closed = closeOthers(u, sid);
  writeData(data);
  res.json({ closed, token: signToken(u, sid), user: sessionUser(u, req.headers['x-filial']) });
});

router.get('/permissions', authRequired, roleRequired('admin'), (req, res) => {
  res.json({ groups: PERMISSION_GROUPS, presets: ROLE_PRESETS, min_password_length: MIN_PASSWORD_LENGTH, branches: listBranches() });
});

router.post('/users', authRequired, roleRequired('admin'), (req, res) => {
  const { full_name, password, role, permissions } = req.body;
  const username = String(req.body.username || '').trim();
  if (!full_name || !username || !password || !role) {
    return res.status(400).json({ error: "Barcha maydonlarni to'ldiring" });
  }
  if (!ROLES.includes(role)) return res.status(400).json({ error: "Rol noto'g'ri" });
  const problem = passwordProblem(password, username);
  if (problem) return res.status(400).json({ error: problem });
  const branches = role === 'admin' ? undefined : cleanBranchIds(req.body.branches ?? [currentBranchId()]);
  if (branches && branches.length === 0) return res.status(400).json({ error: 'Kamida bitta filialni belgilang' });
  const data = readData();
  if (data.users.find((u) => u.username === username)) {
    return res.status(400).json({ error: 'Bu login band, boshqasini tanlang' });
  }
  const id = nextId(data, 'users');
  const user = {
    id,
    full_name: String(full_name).trim(),
    username,
    role,
    permissions: role === 'admin' ? undefined : cleanPermissions(Array.isArray(permissions) ? permissions : ROLE_PRESETS[role]),
    branches,
    active: true,
    created_at: new Date().toISOString(),
    created_by: req.user.full_name,
  };
  applyPassword(user, password, bcrypt);
  data.users.push(user);
  writeData(data);
  res.json(publicUser(user));
});

// Egasi xodimning hozirgi parolini ko'radi (faqat admin bo'lmaganlar).
router.get('/users/:id/password', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  const u = data.users.find((x) => x.id == req.params.id);
  if (!u) return res.status(404).json({ error: 'Xodim topilmadi' });
  if (u.role === 'admin') return res.status(400).json({ error: "Adminning paroli ko'rsatilmaydi" });
  const password = u.password_vault ? openPassword(u.password_vault) : null;
  res.json({ password });
});

router.get('/users', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  res.json(data.users.map(publicUser));
});

// Tahrirlash: ism, login, rol, ruxsatlar, bloklash, yangi parol.
router.put('/users/:id', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  const u = data.users.find((x) => x.id == req.params.id);
  if (!u) return res.status(404).json({ error: 'Xodim topilmadi' });
  const { full_name, role, permissions, active, password } = req.body || {};
  const isSelf = u.id == req.user.id;

  const nextRole = role !== undefined ? role : u.role;
  const nextActive = active !== undefined ? !!active : u.active !== false;
  if (!ROLES.includes(nextRole)) return res.status(400).json({ error: "Rol noto'g'ri" });

  // O'zini bloklash yoki o'zini admindan tushirish mumkin emas — aks holda
  // do'kon egasi o'z dasturiga kira olmay qolishi mumkin.
  if (isSelf && (!nextActive || nextRole !== 'admin')) {
    return res.status(400).json({ error: "O'zingizni bloklab yoki admin huquqidan tushira olmaysiz" });
  }
  if (u.role === 'admin' && (nextRole !== 'admin' || !nextActive) && activeAdmins(data).length <= 1) {
    return res.status(400).json({ error: 'Kamida bitta faol admin qolishi shart' });
  }

  // Avval HAMMA tekshiruv — readData() jonli obyekt qaytaradi, shuning
  // uchun xato chiqsa hech narsa yarim o'zgarib qolmasligi kerak.
  let username;
  if (req.body.username !== undefined) {
    username = String(req.body.username).trim();
    if (!username) return res.status(400).json({ error: "Login bo'sh bo'lmasin" });
    if (data.users.some((x) => x.id != u.id && x.username === username)) {
      return res.status(400).json({ error: 'Bu login band, boshqasini tanlang' });
    }
  }
  if (full_name !== undefined && !String(full_name).trim()) {
    return res.status(400).json({ error: "Ism bo'sh bo'lmasin" });
  }
  let nextBranches;
  if (nextRole !== 'admin' && req.body.branches !== undefined) {
    nextBranches = cleanBranchIds(req.body.branches);
    if (nextBranches.length === 0) return res.status(400).json({ error: 'Kamida bitta filialni belgilang' });
  }
  if (password) {
    const problem = passwordProblem(password, username !== undefined ? username : u.username);
    if (problem) return res.status(400).json({ error: problem });
  }

  if (username !== undefined) u.username = username;
  if (full_name !== undefined) u.full_name = String(full_name).trim();
  u.role = nextRole;
  // Adminning paroli hech kimga ko'rsatilmaydi.
  if (nextRole === 'admin') delete u.password_vault;
  if (nextRole === 'admin') delete u.branches;
  else if (nextBranches) u.branches = nextBranches;
  if (nextRole === 'admin') delete u.permissions;
  else if (permissions !== undefined) u.permissions = cleanPermissions(permissions);
  else if (!Array.isArray(u.permissions)) u.permissions = [...(ROLE_PRESETS[nextRole] || [])];

  const wasActive = u.active !== false;
  u.active = nextActive;
  let bump = wasActive && !nextActive;
  if (password) {
    // Parolni egasi o'zi berdi — demak biladi, almashtirish majburiy emas.
    applyPassword(u, password, bcrypt);
    u.must_change_password = false;
    bump = true;
  }
  if (bump) u.token_version = (u.token_version || 0) + 1;
  u.updated_at = new Date().toISOString();
  u.updated_by = req.user.full_name;
  const token = isSelf && bump ? signToken(u, openSession(u, req, { dev: deviceHash(req.headers['x-qurilma']) })) : undefined;
  writeData(data);
  // O'z parolini shu yerdan almashtirgan admin chiqib ketmasligi uchun.
  res.json({ ...(isSelf ? sessionUser(u, currentBranchId()) : publicUser(u)), token });
});

export default router;
