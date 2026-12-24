import jwt from 'jsonwebtoken';
import { readData, writeData, runInBranch, MAIN_BRANCH } from '../db/store.js';
import { resolveBranch, userBranchIds } from '../lib/branches.js';
import { sessionOk, touch, LIFE_DAYS } from '../lib/sessions.js';
import { getSecret } from '../lib/secret.js';
import { userPermissions, hasPerm, isOtherDay, NO_PERM_ERROR } from '../lib/permissions.js';

// Kalit haqiqiymi (hali parol so'ralmagan joylar uchun: katta fayl qabul qilish).
export function tokenUser(req) {
  try {
    const p = jwt.verify(String(req.headers.authorization || '').split(' ')[1] || '', getSecret());
    const u = (readData().users || []).find((x) => x.id == p.id);
    return u && u.active !== false && (u.token_version || 0) === (p.tv || 0) && sessionOk(u, p.s) ? u : null;
  } catch { return null; }
}

// (2026-12-21) Har so'rov o'z filiali ichida ishlaydi. Filial `X-Filial`
// sarlavhasida keladi; u xodimga ruxsat etilganmi — SHU YERDA tekshiriladi.
// Sarlavha bo'lmasa — xodimning birinchi filiali. Kirmagan odam (login
// sahifasi) va xizmat so'rovlari — asosiy filial.
export function branchContext(req, res, next) {
  let id = MAIN_BRANCH;
  const token = String(req.headers.authorization || '').split(' ')[1];
  if (token) {
    let payload = null;
    try { payload = jwt.verify(token, getSecret()); } catch { /* authRequired javob beradi */ }
    const u = payload && (readData().users || []).find((x) => x.id == payload.id);
    if (u) {
      const own = resolveBranch(u, req.headers['x-filial']);
      const fallback = own ?? userBranchIds(u)[0] ?? null;
      req.branchDenied = fallback === null ? 'none' : own === null ? 'other' : null;
      id = fallback ?? MAIN_BRANCH;
    }
  }
  return runInBranch(id, () => next());
}

// (2026-12-07) Token ichidagi ma'lumotga emas, BAZADAGI hozirgi xodim
// yozuviga tayanamiz: admin xodimni bloklasa, rolini yoki ruxsatlarini
// o'zgartirsa — bu darhol (keyingi so'rovdanoq) kuchga kiradi, eski
// token 7 kun ishlab yurmaydi.
export function authRequired(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: 'Tizimga kirilmagan' });
  const token = header.split(' ')[1];
  let payload;
  try {
    payload = jwt.verify(token, getSecret());
  } catch {
    return res.status(401).json({ error: 'Token yaroqsiz yoki muddati tugagan' });
  }
  const data = readData();
  const u = (data.users || []).find((x) => x.id == payload.id);
  if (!u) return res.status(401).json({ error: "Bu xodim o'chirilgan" });
  if (u.active === false) return res.status(401).json({ error: 'Bu xodim bloklangan' });
  // Parol o'zgartirilsa — eski tokenlar yaroqsiz bo'ladi.
  if ((u.token_version || 0) !== (payload.tv || 0)) {
    return res.status(401).json({ error: 'Sessiya tugagan, qaytadan kiring' });
  }
  if (!sessionOk(u, payload.s)) return res.status(401).json({ error: 'Bu qurilma Posway\'dan chiqarilgan. Qaytadan kiring.' });
  if (touch(u, payload.s, req)) writeData(data);
  // Vaqtinchalik parol bilan kirgan — yangi parol o'ylab topmaguncha faqat
  // o'z ma'lumotini ko'rish va parolni almashtirish mumkin.
  if (u.must_change_password && !String(req.originalUrl || '').startsWith('/api/auth/me')) {
    return res.status(403).json({ error: 'Avval yangi parol o\'ylab toping', must_change_password: true });
  }
  // Ruxsati olingan filialda turgan xodim: ma'lumot berilmaydi (o'zi haqidagi
  // /auth/me ochiq — sahifa shundan yangi filialini biladi).
  if (req.branchDenied && !String(req.originalUrl || '').startsWith('/api/auth/me')) {
    return res.status(403).json({
      error: req.branchDenied === 'none' ? "Sizga filial biriktirilmagan. Do'kon egasiga ayting." : "Bu filialga kirishga ruxsatingiz yo'q",
      filial_denied: true,
    });
  }
  req.tokenNew = payload.d === 1;
  req.sessionId = payload.s || null;
  req.user = {
    id: u.id,
    username: u.username,
    role: u.role,
    full_name: u.full_name,
    permissions: userPermissions(u),
    branches: userBranchIds(u),
  };
  next();
}

export function roleRequired(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Bu amal uchun huquqingiz yetarli emas' });
    }
    next();
  };
}

// Kamida bittasi bo'lsa yetarli: permRequired('kirim', 'mahsulot_tahrir').
export function permRequired(...keys) {
  return (req, res, next) => {
    if (keys.some((k) => hasPerm(req.user, k))) return next();
    return res.status(403).json({ error: NO_PERM_ERROR });
  };
}

// Ichki tekshiruv (so'rov tanasiga qarab): false qaytarsa javob yuborilgan.
export function ensurePerm(req, res, key, message) {
  if (hasPerm(req.user, key)) return true;
  res.status(403).json({ error: message || NO_PERM_ERROR });
  return false;
}

// O'tgan / boshqa sana bilan yozish faqat ruxsati borlarga.
export function ensureDateAllowed(req, res, value) {
  if (!isOtherDay(value) || hasPerm(req.user, 'orqa_sana')) return true;
  res.status(403).json({ error: "O'tgan (yoki boshqa) sana bilan yozishga ruxsatingiz yo'q — bugungi sanani qoldiring." });
  return false;
}

export function signToken(user, sessionId) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role, full_name: user.full_name, tv: user.token_version || 0, d: 1, ...(sessionId ? { s: sessionId } : {}) },
    getSecret(),
    { expiresIn: `${LIFE_DAYS}d` }
  );
}
