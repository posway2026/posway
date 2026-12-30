// ---------------------------------------------------------------------
// (2026-12-12) CLAUDE VA CHATGPT ULANISHI (MCP).
//
// Do'kon egasi o'z Claude yoki ChatGPT'iga Posway manzilini qo'shadi:
//   https://<server>/mcp
// Ulanayotganda Posway oynasi ochiladi — login va parol (faqat do'kon
// egasi, admin) yozilib «Ruxsat berish» bosiladi (OAuth 2.1 + PKCE).
// Shundan keyin Claude/ChatGPT do'kon ma'lumotlarini FAQAT O'QIY oladi
// (lib/mcpTools.js). Har bir so'rov jurnalga yoziladi; Sozlamalarda
// ulanishni istalgan payt uzish mumkin.
//
// Bu yo'llar /api ostida emas, server ildizida: /.well-known/..., /mcp,
// /oauth/... — MCP va OAuth qoidasi shuni talab qiladi.
// ---------------------------------------------------------------------
import express, { Router } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { readData, writeData, runInBranch, activeBranches, isMultiBranch, branchName, MAIN_BRANCH } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { clientIp, waitMinutes, waitText, failed, passed, tooOften } from '../lib/loginGuard.js';
import { APP_URL } from '../lib/tgLink.js';
import { alarm } from '../lib/passwordReset.js';
import { codeNeeded, sendLoginCode, checkLoginCode } from '../lib/loginCode.js';
import { TOOLS, runTool } from '../lib/mcpTools.js';

const router = Router();
const urlencoded = express.urlencoded({ extended: false });

const ACCESS_TTL_MS = 24 * 3600 * 1000; // 1 kun
const REFRESH_TTL_MS = 180 * 24 * 3600 * 1000; // ~6 oy
const CODE_TTL_MS = 5 * 60 * 1000;
const LOG_MAX = 300;
const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const rand = (n = 32) => crypto.randomBytes(n).toString('base64url');

function baseUrl(req) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  return `${proto}://${req.get('host')}`;
}

function meta(data) {
  if (!data.meta) data.meta = {};
  if (!data.meta.mcp_clients || typeof data.meta.mcp_clients !== 'object') data.meta.mcp_clients = {};
  if (!Array.isArray(data.meta.mcp_tokens)) data.meta.mcp_tokens = [];
  if (!Array.isArray(data.meta.mcp_log)) data.meta.mcp_log = [];
  return data.meta;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Qaysi dastur ulanmoqda — oynada ko'rsatish va ro'yxat uchun.
function clientLabel(client, redirectUri) {
  const name = String(client?.client_name || '').trim();
  let host = '';
  try { host = new URL(redirectUri).hostname; } catch { /* */ }
  if (/claude\.(ai|com)$/i.test(host) || /anthropic/i.test(host) || /claude/i.test(name)) return name || 'Claude';
  if (/(chatgpt\.com|openai\.com)$/i.test(host) || /chatgpt|openai/i.test(name)) return name || 'ChatGPT';
  return name || host || 'Dastur';
}

const TRUSTED_HOSTS = /(^|\.)(claude\.ai|claude\.com|anthropic\.com|chatgpt\.com|openai\.com)$/i;
function redirectAllowed(client, clientId, redirectUri) {
  let u;
  try { u = new URL(redirectUri); } catch { return false; }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return false;
  if (client) return (client.redirect_uris || []).includes(redirectUri);
  // Ro'yxatdan o'tmagan, lekin client_id — https manzil (yangi usul):
  // faqat o'sha sayt yoki Claude/ChatGPT manziliga qaytarish mumkin.
  if (/^https:\/\//i.test(clientId)) {
    try {
      const cu = new URL(clientId);
      return u.hostname === cu.hostname || TRUSTED_HOSTS.test(u.hostname);
    } catch { return false; }
  }
  return false;
}

// ---------------- Kashf qilish (discovery) ----------------
function protectedResource(req, res) {
  const base = baseUrl(req);
  res.json({
    resource: `${base}/mcp`,
    authorization_servers: [base],
    bearer_methods_supported: ['header'],
    resource_name: 'Posway',
  });
}
router.get('/.well-known/oauth-protected-resource', protectedResource);
router.get('/.well-known/oauth-protected-resource/mcp', protectedResource);

function authServer(req, res) {
  const base = baseUrl(req);
  res.json({
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    revocation_endpoint: `${base}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: ['posway.read'],
    client_id_metadata_document_supported: true,
  });
}
router.get('/.well-known/oauth-authorization-server', authServer);
router.get('/.well-known/oauth-authorization-server/mcp', authServer);
router.get('/.well-known/openid-configuration', authServer);

// ---------------- Dasturni ro'yxatdan o'tkazish (DCR) ----------------
router.post('/oauth/register', (req, res) => {
  const body = req.body || {};
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String).filter((x) => x && x.length <= 500).slice(0, 10) : [];
  if (uris.length === 0) return res.status(400).json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris kerak' });
  for (const u of uris) {
    try {
      const x = new URL(u);
      const local = x.hostname === 'localhost' || x.hostname === '127.0.0.1';
      if (x.protocol !== 'https:' && !(local && x.protocol === 'http:')) throw new Error();
    } catch {
      return res.status(400).json({ error: 'invalid_redirect_uri', error_description: `Noto'g'ri manzil: ${u}` });
    }
  }
  if (tooOften(`reg|${clientIp(req)}`, 15, 3600000) || tooOften('reg', 200, 3600000)) return res.status(429).json({ error: 'temporarily_unavailable' });
  const data = readData();
  const m = meta(data);
  // Ulanmay qolgan ortiqcha yozuv yig'ilib qolmasin; ulangan dasturga tegilmaydi.
  const used = new Set(m.mcp_tokens.filter((t) => !t.revoked).map((t) => t.client_id));
  const idle = Object.keys(m.mcp_clients).filter((id) => !used.has(id)).sort((a, b) => String(m.mcp_clients[a].created_at).localeCompare(String(m.mcp_clients[b].created_at)));
  for (const id of idle.slice(0, Math.max(0, idle.length - 60))) delete m.mcp_clients[id];
  const clientId = `pw_${rand(12)}`;
  const client = {
    client_name: String(body.client_name || '').slice(0, 80),
    redirect_uris: uris,
    created_at: new Date().toISOString(),
  };
  m.mcp_clients[clientId] = client;
  writeData(data);
  res.status(201).json({
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: client.client_name,
    redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  });
});

// ---------------- Ruxsat oynasi ----------------
const codes = new Map(); // code → { client_id, redirect_uri, challenge, user_id, label, exp }

function authorizePage({ params, label, error, ticket }) {
  const hidden = ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'scope', 'resource']
    .map((k) => `<input type="hidden" name="${k}" value="${esc(params[k] || '')}">`).join('');
  return `<!DOCTYPE html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Posway — ${esc(label)} ulanishi</title>
<style>
  body{margin:0;font-family:Arial,Helvetica,sans-serif;background:#eef3fb;color:#0f172a;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:16px;box-sizing:border-box}
  .box{background:#fff;border-radius:18px;box-shadow:0 10px 30px rgba(15,35,80,.12);padding:26px;max-width:420px;width:100%}
  .brand{font-size:28px;font-weight:900;color:#1d4ed8;margin-bottom:4px}
  h1{font-size:21px;margin:6px 0 10px}
  .note{background:#f1f5f9;border-radius:12px;padding:10px 12px;font-size:15px;line-height:1.45;margin-bottom:16px}
  label{display:block;font-weight:700;margin:12px 0 6px}
  input[type=text],input[type=password]{width:100%;box-sizing:border-box;font-size:18px;padding:12px;border:2px solid #cbd5e1;border-radius:12px}
  .row{display:flex;gap:10px;margin-top:18px}
  button{flex:1;font-size:17px;font-weight:800;padding:14px;border-radius:12px;border:0;cursor:pointer}
  .ok{background:#1d4ed8;color:#fff}.no{background:#e2e8f0;color:#0f172a}
  .err{color:#b91c1c;font-weight:700;margin-top:10px}
</style></head><body>
<form class="box" method="post" action="/oauth/authorize">
  <div class="brand">Posway</div>
  <h1>🤖 ${esc(label)} ulanishi</h1>
  <div class="note">${esc(label)} do'koningiz ma'lumotlarini <b>faqat o'qiy oladi</b>: savdo, foyda, qarzdorlar, mahsulotlar, cheklar. Hech narsani o'zgartira, o'chira yoki sota olmaydi. Faqat ovozli yuk kirimni <b>«📥 Kutilayotgan kirimlar»</b>ga yubora oladi — u Posway'da siz tekshirib saqlamaguningizcha kirim bo'lmaydi. Ulanishni istalgan payt Posway → Sozlamalar → «Claude va ChatGPT» dan uzasiz.</div>
  ${hidden}
  ${ticket ? `<input type="hidden" name="ticket" value="${esc(ticket)}"><label>Botingizga kelgan kod</label><input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required autofocus>`
    : `<label>Login</label><input type="text" name="username" autocomplete="username" required autofocus>
  <label>Parol</label><input type="password" name="password" autocomplete="current-password" required>`}
  ${error ? `<div class="err">${esc(error)}</div>` : ''}
  <!-- Enter bosilganda birinchi tugma ishlaydi — shuning uchun «Ruxsat berish» kodda birinchi, ekranda o'ngda. -->
  <div class="row" style="flex-direction:row-reverse"><button class="ok" type="submit" name="action" value="allow">Ruxsat berish</button><button class="no" type="submit" name="action" value="deny" formnovalidate>Bekor qilish</button></div>
  <div style="font-size:13px;color:#64748b;margin-top:12px">Faqat do'kon egasi (admin) ruxsat bera oladi.</div>
</form></body></html>`;
}

function readAuthParams(src) {
  const p = {};
  for (const k of ['response_type', 'client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'scope', 'resource']) {
    if (src[k] != null) p[k] = String(src[k]);
  }
  return p;
}

function checkAuthParams(p) {
  const data = readData();
  const client = meta(data).mcp_clients[p.client_id] || null;
  if (!p.client_id) return { error: 'client_id yo\'q' };
  if (!p.redirect_uri || !redirectAllowed(client, p.client_id, p.redirect_uri)) return { error: "Qaytish manzili ruxsat etilmagan (redirect_uri)" };
  if (!p.code_challenge || (p.code_challenge_method && p.code_challenge_method !== 'S256')) return { error: 'PKCE (S256) kerak', redirect: true };
  return { client };
}

function redirectWith(res, uri, params) {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v);
  res.redirect(302, u.toString());
}

router.get('/oauth/authorize', (req, res) => {
  const p = readAuthParams(req.query);
  const chk = checkAuthParams(p);
  if (chk.error && !chk.redirect) return res.status(400).type('html').send(`<p style="font-family:Arial;font-size:18px;padding:20px">❌ ${esc(chk.error)}</p>`);
  if (chk.error) return redirectWith(res, p.redirect_uri, { error: 'invalid_request', error_description: chk.error, state: p.state });
  if (p.response_type && p.response_type !== 'code') return redirectWith(res, p.redirect_uri, { error: 'unsupported_response_type', state: p.state });
  res.type('html').send(authorizePage({ params: p, label: clientLabel(chk.client, p.redirect_uri) }));
});

router.post('/oauth/authorize', urlencoded, async (req, res) => {
  const p = readAuthParams(req.body || {});
  const chk = checkAuthParams(p);
  if (chk.error && !chk.redirect) return res.status(400).type('html').send(`<p style="font-family:Arial;font-size:18px;padding:20px">❌ ${esc(chk.error)}</p>`);
  if (chk.error) return redirectWith(res, p.redirect_uri, { error: 'invalid_request', error_description: chk.error, state: p.state });
  const label = clientLabel(chk.client, p.redirect_uri);
  if (req.body?.action === 'deny') return redirectWith(res, p.redirect_uri, { error: 'access_denied', state: p.state });

  const ip = clientIp(req);
  const data = readData();
  if (req.body?.ticket) {
    const r = tooOften(`kod2|${ip}`, 40, 3600000) ? { error: 'Keyinroq urinib ko\'ring', restart: true } : checkLoginCode(data.users || [], req.body.ticket, req.body.code, 'ai');
    if (r.error) return res.status(400).type('html').send(authorizePage({ params: p, label, error: r.error, ticket: r.restart ? '' : req.body.ticket }));
    return connected(r.user);
  }
  function connected(u) {
    alarm(`🤖 Posway'ga ${label} ulandi (login: ${u.username}).\n\nBu siz bo'lmasangiz: Sozlamalar → «Claude va ChatGPT» dan uzing va parolni almashtiring.`);
    const code = rand(24);
    codes.set(code, { client_id: p.client_id, redirect_uri: p.redirect_uri, challenge: p.code_challenge, user_id: u.id, label, exp: Date.now() + CODE_TTL_MS });
    return redirectWith(res, p.redirect_uri, { code, state: p.state });
  }
  const wait = waitMinutes(ip, req.body?.username);
  if (wait) return res.status(429).type('html').send(authorizePage({ params: p, label, error: waitText(wait) }));
  const username = String(req.body?.username || '').trim().toLowerCase();
  const u = (data.users || []).find((x) => String(x.username || '').toLowerCase() === username);
  const ok = u && u.active !== false && bcrypt.compareSync(String(req.body?.password || ''), u.password_hash || '');
  if (!ok) {
    if (failed(ip, username) && u) alarm(`🚨 Posway: «${u.username}» loginiga kimdir parol teryapti (Claude/ChatGPT ulanish oynasida). Notanish qurilmalar vaqtincha to'xtatildi.`);
    return res.status(400).type('html').send(authorizePage({ params: p, label, error: "Login yoki parol noto'g'ri" }));
  }
  passed(ip, username);
  if (u.role !== 'admin') {
    return res.status(403).type('html').send(authorizePage({ params: p, label, error: "Faqat do'kon egasi (admin) ruxsat bera oladi" }));
  }
  if (codeNeeded(u)) {
    const r = await sendLoginCode(u, 'ai', `${label} ulanish oynasi`);
    return res.status(r.error ? 429 : 200).type('html').send(authorizePage({ params: p, label, error: r.error, ticket: r.ticket }));
  }
  return connected(u);
});

// ---------------- Token ----------------
function tokenError(res, error, desc, status = 400) {
  res.status(status).set('Cache-Control', 'no-store').json({ error, error_description: desc });
}

function issue(data, { user_id, client_id, label, connId }) {
  const m = meta(data);
  const access = `pwa_${rand(32)}`;
  const refresh = `pwr_${rand(32)}`;
  const now = Date.now();
  let conn = connId ? m.mcp_tokens.find((t) => t.id === connId) : null;
  if (!conn) {
    conn = {
      id: `c_${rand(8)}`,
      user_id,
      client_id,
      client_name: label,
      created_at: new Date(now).toISOString(),
      last_used_at: null,
      calls: 0,
      revoked: false,
    };
    m.mcp_tokens.push(conn);
  }
  conn.access_hash = sha(access);
  conn.access_exp = new Date(now + ACCESS_TTL_MS).toISOString();
  conn.refresh_hash = sha(refresh);
  conn.refresh_exp = new Date(now + REFRESH_TTL_MS).toISOString();
  return { access, refresh };
}

router.post('/oauth/token', urlencoded, (req, res) => {
  const b = req.body || {};
  // client_secret_basic — Authorization: Basic base64(id:secret)
  let clientId = b.client_id ? String(b.client_id) : '';
  const basic = /^Basic\s+(.+)$/i.exec(String(req.headers.authorization || ''));
  if (!clientId && basic) {
    try { clientId = decodeURIComponent(Buffer.from(basic[1], 'base64').toString().split(':')[0]); } catch { /* */ }
  }
  const data = readData();
  const m = meta(data);

  if (b.grant_type === 'authorization_code') {
    const c = codes.get(String(b.code || ''));
    codes.delete(String(b.code || ''));
    if (!c || c.exp < Date.now()) return tokenError(res, 'invalid_grant', 'Kod eskirgan yoki noto\'g\'ri');
    if (clientId && clientId !== c.client_id) return tokenError(res, 'invalid_grant', 'client_id mos emas');
    if (b.redirect_uri && String(b.redirect_uri) !== c.redirect_uri) return tokenError(res, 'invalid_grant', 'redirect_uri mos emas');
    const verifier = String(b.code_verifier || '');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    if (!verifier || challenge !== c.challenge) return tokenError(res, 'invalid_grant', 'PKCE tekshiruvi o\'tmadi');
    const { access, refresh } = issue(data, { user_id: c.user_id, client_id: c.client_id, label: c.label });
    writeData(data);
    return res.set('Cache-Control', 'no-store').json({ access_token: access, token_type: 'Bearer', expires_in: Math.floor(ACCESS_TTL_MS / 1000), refresh_token: refresh, scope: 'posway.read' });
  }

  if (b.grant_type === 'refresh_token') {
    const h = sha(String(b.refresh_token || ''));
    const conn = m.mcp_tokens.find((t) => t.refresh_hash === h);
    if (!conn || conn.revoked || Date.parse(conn.refresh_exp) < Date.now()) return tokenError(res, 'invalid_grant', 'Ulanish uzilgan yoki eskirgan — qaytadan ulang');
    const u = (data.users || []).find((x) => x.id == conn.user_id);
    if (!u || u.active === false || u.role !== 'admin') return tokenError(res, 'invalid_grant', "Foydalanuvchi endi ruxsat bera olmaydi");
    const { access, refresh } = issue(data, { connId: conn.id });
    writeData(data);
    return res.set('Cache-Control', 'no-store').json({ access_token: access, token_type: 'Bearer', expires_in: Math.floor(ACCESS_TTL_MS / 1000), refresh_token: refresh, scope: 'posway.read' });
  }

  return tokenError(res, 'unsupported_grant_type', 'Faqat authorization_code va refresh_token');
});

router.post('/oauth/revoke', urlencoded, (req, res) => {
  const h = sha(String(req.body?.token || ''));
  const data = readData();
  const conn = meta(data).mcp_tokens.find((t) => t.access_hash === h || t.refresh_hash === h);
  if (conn) {
    conn.revoked = true;
    conn.revoked_at = new Date().toISOString();
    writeData(data);
  }
  res.status(200).json({});
});

// ---------------- MCP ----------------
function unauthorized(req, res, desc) {
  const base = baseUrl(req);
  res
    .status(401)
    .set('WWW-Authenticate', `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource", error="invalid_token", error_description="${desc}"`)
    .json({ error: 'invalid_token', error_description: desc });
}

function findConn(req) {
  const m = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ''));
  if (!m) return { error: 'Token yo\'q' };
  const data = readData();
  const h = sha(m[1].trim());
  const conn = meta(data).mcp_tokens.find((t) => t.access_hash === h);
  if (!conn || conn.revoked) return { error: 'Ulanish topilmadi yoki uzilgan' };
  if (Date.parse(conn.access_exp) < Date.now()) return { error: 'Token muddati tugagan' };
  const u = (data.users || []).find((x) => x.id == conn.user_id);
  if (!u || u.active === false || u.role !== 'admin') return { error: 'Foydalanuvchi ruxsati yo\'q' };
  return { data, conn, user: u };
}

const INSTRUCTIONS = "Posway — avto ehtiyot qismlar do'konining boshqaruv tizimi. Buyruqlar do'kon ma'lumotlarini FAQAT O'QIYDI; ikkita istisno bor. Birinchisi — eslatma: foydalanuvchi biror ishni eslatib qo'yishni yoki narx va shunga o'xshash narsani o'zgartirish kerakligini aytsa, eslatma_yozish ni chaqiring (u faqat eslatma yozadi, narx yoki qoldiqni o'zgartirmaydi). Ikkinchisi — ovozli yuk kirim: foydalanuvchi ta'minotchidan kelgan yukni yoki do'konda oldindan bor yukni (qoldiqni, tolov: boshlangich — ta'minotchisiz, to'lovsiz) aytib yuborishni so'rasa, to'g'ridan-to'g'ri kirim_yuborish ni chaqiring (jadvalni chatda qayta yozmang — limit tejaladi); aniqlanmagan joy qaytsa, faqat o'shani qisqa so'rang. kirim_yuborish kirim qilmaydi — Posway'da «kutilayotgan kirim» qoldiradi, uni odam tekshirib saqlaydi. Pul so'mda. Sanalar Toshkent vaqti bo'yicha (YYYY-MM-DD). Foydalanuvchi bilan o'zbek tilida gaplashing. Raqamlarni o'zingizdan to'qimang — faqat foydalanuvchi aytgan va buyruqlar qaytargan ma'lumotdan foydalaning.";

// (2026-12-21) Filial bittadan ko'p bo'lsa, har buyruqda qaysi filial ekani tanlanadi.
function withBranch(schema) {
  if (!isMultiBranch()) return schema;
  const names = activeBranches().map((b) => b.name);
  return { ...schema, properties: { filial: { type: 'string', enum: names, description: `Qaysi filial. Aytilmasa — ${names[0]}. Yuk kirimda filial aytilmagan bo'lsa, foydalanuvchidan so'rang.` }, ...schema.properties } };
}
function pickBranch(name) {
  if (!name) return MAIN_BRANCH;
  const b = activeBranches().find((x) => x.name.toLowerCase() === String(name).trim().toLowerCase());
  if (!b) throw new Error(`«${name}» filiali yo'q. Bor filiallar: ${activeBranches().map((x) => x.name).join(', ')}`);
  return b.id;
}

function toolList() {
  return TOOLS.map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: withBranch(t.inputSchema),
    annotations: { title: t.title, readOnlyHint: t.readOnly !== false, destructiveHint: false, idempotentHint: t.readOnly !== false, openWorldHint: false },
  }));
}

function handleRpc(msg, ctx) {
  const { id, method, params } = msg || {};
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600, 'Invalid Request');
  if (id === undefined || id === null) return null; // notification — javob yo'q

  if (method === 'initialize') {
    const want = params?.protocolVersion;
    return reply({
      protocolVersion: PROTOCOL_VERSIONS.includes(want) ? want : PROTOCOL_VERSIONS[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'posway', title: 'Posway', version: '1.0.0' },
      instructions: INSTRUCTIONS,
    });
  }
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: toolList() });
  if (method === 'tools/call') {
    const name = String(params?.name || '');
    const args = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    if (!TOOLS.some((t) => t.name === name)) return fail(-32602, `Bunday buyruq yo'q: ${name}`);
    let text;
    let isError = false;
    try {
      const { filial, ...rest } = args;
      if (!filial && isMultiBranch() && name === 'kirim_yuborish') throw new Error(`Qaysi filialga kirim? Foydalanuvchidan so'rang: ${activeBranches().map((b) => b.name).join(', ')}`);
      const id = pickBranch(filial);
      text = runInBranch(id, () => {
        const data = readData();
        const after = [];
        const out = runTool(name, data, rest, { ...ctx, data, after });
        // Filial daftari shu yerda saqlanadi, xabarlar ham shu filialdan ketadi.
        if (id !== MAIN_BRANCH) writeData(data);
        ctx.after.push(...after.map((fn) => () => runInBranch(id, fn)));
        return out;
      });
      if (isMultiBranch()) text = `Filial: ${branchName(id)}\n${text}`;
    } catch (e) {
      text = `Xato: ${e.message || e}`;
      isError = true;
    }
    ctx.calls.push({ tool: name, args, ok: !isError });
    return reply({ content: [{ type: 'text', text: String(text) }], isError });
  }
  if (method === 'resources/list') return reply({ resources: [] });
  if (method === 'prompts/list') return reply({ prompts: [] });
  return fail(-32601, `Method not found: ${method}`);
}

router.post('/mcp', (req, res) => {
  const found = findConn(req);
  if (found.error) return unauthorized(req, res, found.error);
  const { data, conn, user } = found;
  const ctx = { data, calls: [], after: [], client: conn.client_name || 'AI', userName: user.full_name || user.username || '' };
  const body = req.body;
  let out;
  if (Array.isArray(body)) {
    out = body.map((m) => handleRpc(m, ctx)).filter(Boolean);
    if (out.length === 0) out = null;
  } else {
    out = handleRpc(body, ctx);
  }

  // Foydalanish va jurnal (faqat buyruq chaqirilganda yoziladi).
  if (ctx.calls.length > 0) {
    const m = meta(data);
    const now = new Date().toISOString();
    conn.last_used_at = now;
    conn.calls = (conn.calls || 0) + ctx.calls.length;
    for (const c of ctx.calls) {
      m.mcp_log.push({ at: now, conn_id: conn.id, client: conn.client_name, user: user.full_name || user.username, tool: c.tool, args: JSON.stringify(c.args).slice(0, 200), ok: c.ok });
    }
    if (m.mcp_log.length > LOG_MAX) m.mcp_log.splice(0, m.mcp_log.length - LOG_MAX);
    writeData(data);
    // (2026-12-14) Saqlangandan keyin — masalan egasining botiga xabar.
    for (const fn of ctx.after) {
      try { fn(); } catch { /* xabar yuborilmasa ham javob qaytadi */ }
    }
  }

  if (!out) return res.status(202).end();
  res.json(out);
});

// Odam bu manzilni brauzerda ochib qo'ysa — Posway'ning o'ziga o'tadi.
router.get('/mcp', (req, res) => (String(req.headers.accept || '').includes('text/html') ? res.redirect(APP_URL) : res.status(405).set('Allow', 'POST').json({ error: 'Faqat POST' })));
router.delete('/mcp', (req, res) => res.status(200).json({}));

// ---------------- Sozlamalar (Posway ichidan, admin) ----------------
const TOOL_TITLES = Object.fromEntries(TOOLS.map((t) => [t.name, t.title]));

router.get('/api/mcp-admin', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  const m = meta(data);
  const users = new Map((data.users || []).map((u) => [String(u.id), u.full_name || u.username]));
  res.json({
    url: `${baseUrl(req)}/mcp`,
    connections: m.mcp_tokens
      .filter((t) => !t.revoked && Date.parse(t.refresh_exp || 0) > Date.now())
      .map((t) => ({ id: t.id, client: t.client_name, user: users.get(String(t.user_id)) || '', created_at: t.created_at, last_used_at: t.last_used_at, calls: t.calls || 0 }))
      .sort((a, b) => String(b.last_used_at || b.created_at).localeCompare(String(a.last_used_at || a.created_at))),
    log: m.mcp_log.slice(-60).reverse().map((l) => ({ ...l, tool_title: TOOL_TITLES[l.tool] || l.tool })),
    tools: TOOLS.map((t) => ({ name: t.name, title: t.title })),
  });
});

router.delete('/api/mcp-admin/connections/:id', authRequired, roleRequired('admin'), (req, res) => {
  const data = readData();
  const conn = meta(data).mcp_tokens.find((t) => t.id === req.params.id);
  if (!conn) return res.status(404).json({ error: 'Ulanish topilmadi' });
  conn.revoked = true;
  conn.revoked_at = new Date().toISOString();
  conn.revoked_by = req.user.full_name || '';
  writeData(data);
  res.json({ success: true });
});

export default router;
