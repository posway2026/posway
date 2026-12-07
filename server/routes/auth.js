import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { readData, writeData, nextId } from '../db/store.js';
import { signToken, authRequired, roleRequired } from '../middleware/auth.js';
import { userPermissions, cleanPermissions, PERMISSION_GROUPS, ROLE_PRESETS } from '../lib/permissions.js';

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
    created_at: u.created_at,
  };
}

function activeAdmins(data) {
  return data.users.filter((u) => u.role === 'admin' && u.active !== false);
}

router.post('/login', (req, res) => {
  const { username, password } = req.body;
  const data = readData();
  const user = data.users.find((u) => u.username === String(username || '').trim());
  if (!user) return res.status(400).json({ error: 'Login yoki parol xato' });

  const ok = bcrypt.compareSync(String(password || ''), user.password_hash);
  if (!ok) return res.status(400).json({ error: 'Login yoki parol xato' });
  if (user.active === false) return res.status(403).json({ error: "Bu xodim bloklangan. Do'kon egasiga murojaat qiling." });

  const token = signToken(user);
  const is_default_password = user.username === 'admin' && String(password) === 'admin123';
  res.json({ token, user: { ...publicUser(user), is_default_password } });
});

// Har safar ilova ochilganda — hozirgi rol va ruxsatlar shu yerdan olinadi.
router.get('/me', authRequired, (req, res) => {
  const data = readData();
  const u = data.users.find((x) => x.id == req.user.id);
  res.json({ ...publicUser(u), is_default_password: u.username === 'admin' && bcrypt.compareSync('admin123', u.password_hash) });
});

// O'z parolini o'zgartirish (har qanday xodim).
router.post('/me/password', authRequired, (req, res) => {
  const { old_password, new_password } = req.body || {};
  if (!new_password || String(new_password).length < 4) {
    return res.status(400).json({ error: "Yangi parol kamida 4 belgidan iborat bo'lsin" });
  }
  const data = readData();
  const u = data.users.find((x) => x.id == req.user.id);
  if (!bcrypt.compareSync(String(old_password || ''), u.password_hash)) {
    return res.status(400).json({ error: 'Hozirgi parol xato' });
  }
  u.password_hash = bcrypt.hashSync(String(new_password), 10);
  u.token_version = (u.token_version || 0) + 1;
  writeData(data);
  res.json({ token: signToken(u), user: publicUser(u) });
});

router.get('/permissions', authRequired, roleRequired('admin'), (req, res) => {
  res.json({ groups: PERMISSION_GROUPS, presets: ROLE_PRESETS });
});

router.post('/users', authRequired, roleRequired('admin'), (req, res) => {
  const { full_name, password, role, permissions } = req.body;
  const username = String(req.body.username || '').trim();
  if (!full_name || !username || !password || !role) {
    return res.status(400).json({ error: "Barcha maydonlarni to'ldiring" });
  }
  if (!ROLES.includes(role)) return res.status(400).json({ error: "Rol noto'g'ri" });
  if (String(password).length < 4) return res.status(400).json({ error: "Parol kamida 4 belgidan iborat bo'lsin" });
  const data = readData();
  if (data.users.find((u) => u.username === username)) {
    return res.status(400).json({ error: 'Bu login band, boshqasini tanlang' });
  }
  const id = nextId(data, 'users');
  const hash = bcrypt.hashSync(String(password), 10);
  const user = {
    id,
    full_name: String(full_name).trim(),
    username,
    password_hash: hash,
    role,
    permissions: role === 'admin' ? undefined : cleanPermissions(Array.isArray(permissions) ? permissions : ROLE_PRESETS[role]),
    active: true,
    created_at: new Date().toISOString(),
    created_by: req.user.full_name,
  };
  data.users.push(user);
  writeData(data);
  res.json(publicUser(user));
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
  if (password && String(password).length < 4) {
    return res.status(400).json({ error: "Parol kamida 4 belgidan iborat bo'lsin" });
  }

  if (username !== undefined) u.username = username;
  if (full_name !== undefined) u.full_name = String(full_name).trim();
  u.role = nextRole;
  if (nextRole === 'admin') delete u.permissions;
  else if (permissions !== undefined) u.permissions = cleanPermissions(permissions);
  else if (!Array.isArray(u.permissions)) u.permissions = [...(ROLE_PRESETS[nextRole] || [])];

  const wasActive = u.active !== false;
  u.active = nextActive;
  let bump = wasActive && !nextActive;
  if (password) {
    u.password_hash = bcrypt.hashSync(String(password), 10);
    bump = true;
  }
  if (bump) u.token_version = (u.token_version || 0) + 1;
  u.updated_at = new Date().toISOString();
  u.updated_by = req.user.full_name;
  writeData(data);
  // O'z parolini shu yerdan almashtirgan admin chiqib ketmasligi uchun.
  res.json({ ...publicUser(u), token: isSelf && bump ? signToken(u) : undefined });
});

export default router;
