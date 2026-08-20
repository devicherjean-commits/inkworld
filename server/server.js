/**
 * 墨界 InkWorld · 数据服务（多端互通）
 * 提供：注册/登录（Bearer token）、整库数据读写（JSON 快照）、图片上传/删除、管理后台 API。
 */
'use strict';

const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');

const app = express();
// 服务器位于 Nginx 之后，开启后 req.ip 才能拿到真实客户端 IP（用于限流/防爆破）
app.set('trust proxy', true);
const DATA = path.join(__dirname, 'data');
const DB_DIR = path.join(DATA, 'db');
const UP_DIR = path.join(DATA, 'uploads');
const SHARES_DIR = path.join(DATA, 'shares');
const USERS_FILE = path.join(DATA, 'users.json');
const SETTINGS_FILE = path.join(DATA, 'settings.json');
const FEEDBACK_FILE = path.join(DATA, 'feedback.json');
fs.mkdirSync(DB_DIR, { recursive: true });
fs.mkdirSync(UP_DIR, { recursive: true });
fs.mkdirSync(SHARES_DIR, { recursive: true });

app.disable('x-powered-by');
app.use(express.json({ limit: '30mb' }));
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use('/uploads', express.static(UP_DIR));

// ---------- 实时指标采集（在线用户 / 请求速率） ----------
const metrics = { reqTimes: [], online: new Map() };
app.use((req, res, next) => {
  if (req.method === 'OPTIONS') return next();
  const now = Date.now();
  metrics.reqTimes.push(now);
  if (metrics.reqTimes.length > 6000) metrics.reqTimes = metrics.reqTimes.slice(-6000);
  const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  metrics.online.set(auth ? 't:' + auth : 'ip:' + (req.ip || '?'), now);
  if (metrics.online.size % 50 === 0) {
    for (const [k, t] of metrics.online) if (now - t > 6 * 60 * 1000) metrics.online.delete(k);
  }
  next();
});

// ---------- 工具 ----------
function readUsers() {
  try { return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')); } catch { return []; }
}
function writeUsers(u) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(USERS_FILE, JSON.stringify(u, null, 2));
}
function hash(pw, salt) { return crypto.createHash('sha256').update(salt + ':' + pw).digest('hex'); }
function readFeedback() {
  try { return JSON.parse(fs.readFileSync(FEEDBACK_FILE, 'utf8')); } catch { return []; }
}
function writeFeedback(list) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FEEDBACK_FILE, JSON.stringify(list, null, 2));
}
function token() { return crypto.randomBytes(24).toString('hex'); }
// 常量时间比较，避免密码被计时攻击
function safeEqual(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}
function uid() { return 'u_' + crypto.randomBytes(8).toString('hex'); }
function dbFile(id) { return path.join(DB_DIR, id + '.json'); }
function readDb(id) {
  try { return JSON.parse(fs.readFileSync(dbFile(id), 'utf8')); } catch { return null; }
}
function writeDb(id, db) {
  const tmp = dbFile(id) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, dbFile(id));
}
// 版本号（防多标签页/多端并发覆盖）：每次成功保存 +1，客户端须携带当前 rev 才能写入
function revFile(id) { return dbFile(id) + '.rev'; }
function readRev(id) {
  try { return parseInt(fs.readFileSync(revFile(id), 'utf8'), 10) || 0; } catch { return 0; }
}
function writeRev(id, n) {
  fs.mkdirSync(DB_DIR, { recursive: true });
  fs.writeFileSync(revFile(id), String(n));
}
function readSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { return { siteName: '墨界 InkWorld', allowRegister: true, signupMode: 'open', maxUsers: 200 }; }
}
function writeSettings(s) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2));
}
// 邀请码统一为 { code, used, usedBy, usedAt } 对象数组；兼容旧的纯字符串格式
function normalizeInviteCodes(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((c) => (typeof c === 'string' ? { code: c, used: false } : c))
    .filter((c) => c && typeof c.code === 'string' && c.code.trim());
}

// 系统设置规范化：注册方式（open 开放 / invite 邀请码）、注册上限（0 表示不限）
function normalizeSettings(s) {
  const out = { ...s };
  out.signupMode = out.signupMode === 'invite' ? 'invite' : 'open';
  if (out.maxUsers == null) out.maxUsers = 200;
  const mu = Number(out.maxUsers);
  out.maxUsers = Number.isFinite(mu) && mu >= 0 ? Math.floor(mu) : 0;
  out.allowRegister = out.allowRegister !== false;
  delete out.signupCode; // 旧版单一共享邀请码字段已废弃
  out.inviteCodes = normalizeInviteCodes(out.inviteCodes);
  return out;
}

// ---------- 算术验证码（开放注册防机器人） ----------
// 服务端生成/校验，一次性使用，答案只存在内存里，5 分钟过期
const captchaStore = new Map();
function makeCaptcha() {
  const a = 1 + Math.floor(Math.random() * 9);
  const b = 1 + Math.floor(Math.random() * 9);
  const usePlus = Math.random() < 0.5;
  const hi = Math.max(a, b), lo = Math.min(a, b);
  const answer = usePlus ? String(a + b) : String(hi - lo);
  const id = crypto.randomBytes(8).toString('hex');
  captchaStore.set(id, { answer, expires: Date.now() + 5 * 60 * 1000 });
  return { id, q: (usePlus ? `${a} + ${b}` : `${hi} - ${lo}`) + ' = ?' };
}
function verifyCaptcha(id, answer) {
  if (!id || answer == null) return false;
  const c = captchaStore.get(id);
  if (!c) return false;
  captchaStore.delete(id); // 无论对错一次性失效，防止重放
  if (c.expires < Date.now()) return false;
  return safeEqual(c.answer, String(answer).trim());
}
// 定期清理过期的验证码，防止内存膨胀
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of captchaStore) if (v.expires < now) captchaStore.delete(k);
}, 10 * 60 * 1000).unref();

// 开放注册防批量灌号：同一 IP 每天最多成功注册 3 个账号
const regSuccess = new Map();
function checkRegOk(ip) {
  const now = Date.now();
  const r = regSuccess.get(ip);
  if (!r || now - r.start >= 24 * 60 * 60 * 1000) return true;
  return r.count < 3;
}
function recordRegOk(ip) {
  const now = Date.now();
  const r = regSuccess.get(ip);
  if (!r || now - r.start >= 24 * 60 * 60 * 1000) regSuccess.set(ip, { start: now, count: 1 });
  else r.count += 1;
}

// ---------- 公开分享 ----------
function shareFile(id) { return path.join(SHARES_DIR, id + '.json'); }
function readShare(id) {
  try { return JSON.parse(fs.readFileSync(shareFile(id), 'utf8')); } catch { return null; }
}
function writeShare(id, obj) {
  fs.mkdirSync(SHARES_DIR, { recursive: true });
  const tmp = shareFile(id) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, shareFile(id));
}
function deleteShareFile(id) {
  const p = shareFile(id);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}
// 分享归属校验：创建者本人，或管理员，方可操作（防越权删除/撤销/改密）
function ownsShare(req, sh) {
  if (!sh || !req.user) return false;
  return sh.ownerId === req.user.id || req.user.role === 'admin';
}

// ---------- 限流 / 防爆破（单进程内存实现，足够小流量自用） ----------
/**
 * 获取真实客户端 IP。
 * 服务端位于 Nginx 之后，Nginx 用 `$proxy_add_x_forwarded_for` 把真实客户端 IP
 * 追加在 X-Forwarded-For 的**最后一位**。客户端可伪造前置字段，但最后一位始终是
 * Nginx 追加的真实 IP，因此取最后一段（而非第一段）即可防伪造绕过。
 */
function clientIp(req) {
  const xff = req.headers && req.headers['x-forwarded-for'];
  if (xff) {
    const list = String(xff).split(',');
    for (let i = list.length - 1; i >= 0; i--) {
      const ip = list[i].trim();
      if (ip && ip !== 'unknown') return ip;
    }
  }
  return req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
}

// 固定窗口计数器：同一 key 在 windowMs 内最多 max 次
const rlWindows = new Map();
function rateLimitWindow(key, max, windowMs) {
  const now = Date.now();
  let b = rlWindows.get(key);
  if (!b || now - b.start >= windowMs) { b = { start: now, count: 0 }; rlWindows.set(key, b); }
  if (b.count >= max) return false;
  b.count++;
  return true;
}

// 登录防爆破：同一 IP 连续错 5 次锁 15 分钟
const loginFails = new Map();
function checkLoginLock(ip) {
  const r = loginFails.get(ip);
  if (!r) return 0;
  if (r.lockedUntil && r.lockedUntil > Date.now()) return Math.ceil((r.lockedUntil - Date.now()) / 60000);
  if (r.lockedUntil && r.lockedUntil <= Date.now()) loginFails.delete(ip); // 锁已过期才清理，避免误清失败计数
  return 0;
}
function recordLoginFail(ip) {
  const r = loginFails.get(ip) || { fails: 0, lockedUntil: 0 };
  r.fails += 1;
  if (r.fails >= 5) r.lockedUntil = Date.now() + 15 * 60 * 1000;
  loginFails.set(ip, r);
}
function recordLoginOk(ip) { loginFails.delete(ip); }

function auth(req, res, next) {
  const t = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const u = readUsers().find((x) => x.token === t);
  if (!u) return res.status(401).json({ error: '未登录或登录已失效，请重新登录' });
  req.user = u;
  next();
}

function adminAuth(req, res, next) {
  const t = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  // 独立管理员 token
  if (t === ADMIN_TOKEN) return next();
  // 普通用户管理员角色
  auth(req, res, () => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: '需要管理员权限' });
    next();
  });
}

// ---------- 账号 ----------
// 公开：注册配置（邀请码模式返回 signupCodeRequired=true；开放注册模式返回算术验证码题目）
app.get('/api/signup-config', (req, res) => {
  const s = readSettings();
  const invite = s.signupMode === 'invite';
  res.json({ signupCodeRequired: invite, captcha: invite ? null : makeCaptcha() });
});

app.post('/api/register', (req, res) => {
  const ip = clientIp(req);
  const username = String((req.body || {}).username || '').trim();
  const password = String((req.body || {}).password || '');
  if (username.length < 2) return res.status(400).json({ error: '用户名至少 2 个字符' });
  if (password.length < 6) return res.status(400).json({ error: '密码至少 6 位' });
  if (req.body && req.body.agreed !== true) return res.status(400).json({ error: '请先同意隐私协议' });
  const settings = readSettings();
  if (settings.allowRegister === false) return res.status(400).json({ error: '注册通道已关闭' });
  const invite = settings.signupMode === 'invite';
  // 防爆破：同一 IP 每小时最多尝试 10 次注册（开放与邀请码模式都生效）
  if (!rateLimitWindow('register:' + ip, 10, 60 * 60 * 1000)) return res.status(429).json({ error: '注册尝试过于频繁，请稍后再试' });
  // 开放注册模式：必须通过算术验证码（一次性）
  if (!invite && !verifyCaptcha(String((req.body || {}).captchaId || ''), String((req.body || {}).captchaAnswer || ''))) {
    return res.status(400).json({ error: '验证码错误，请重试', captcha: makeCaptcha() });
  }
  const users = readUsers();
  // 注册人数上限（0 表示不限，默认 200）
  let maxUsers = Number(settings.maxUsers);
  if (!Number.isFinite(maxUsers) || maxUsers < 0) maxUsers = 200;
  if (maxUsers > 0 && users.length >= maxUsers) return res.status(400).json({ error: '注册人数已达上限' });
  // 保留字用户名，防止冒充管理员等
  if (['admin', 'administrator', 'root', 'system', 'superuser'].includes(username.toLowerCase())) {
    return res.status(400).json({ error: '该用户名不可用' });
  }
  if (users.some((u) => u.username === username)) return res.status(400).json({ error: '该用户名已被注册' });
  // 邀请码模式：校验一次性邀请码（用后即失效，防止被传播）
  let codeEntry = null;
  let inviteCodes = null;
  if (invite) {
    inviteCodes = normalizeInviteCodes(settings.inviteCodes);
    codeEntry = inviteCodes.find((c) => c.code === String((req.body || {}).signupCode || '').trim() && !c.used);
    if (!codeEntry) return res.status(400).json({ error: '邀请码不正确或已被使用' });
  } else if (!checkRegOk(ip)) {
    return res.status(429).json({ error: '同一 IP 每天最多注册 3 个账号' });
  }
  const rawEmail = String((req.body || {}).email || '').trim();
  const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rawEmail) ? rawEmail.toLowerCase() : '';
  const salt = crypto.randomBytes(16).toString('hex');
  const user = { id: uid(), username, salt, hash: hash(password, salt), token: token(), createdAt: Date.now(), email };
  users.push(user);
  writeUsers(users);
  if (invite) {
    codeEntry.used = true;
    codeEntry.usedBy = username;
    codeEntry.usedAt = Date.now();
    writeSettings({ ...settings, inviteCodes });
  } else {
    recordRegOk(ip);
  }
  res.json({ token: user.token, username: user.username, db: emptyDb(), rev: 0 });
});

app.post('/api/login', (req, res) => {
  const ip = clientIp(req);
  const remain = checkLoginLock(ip);
  if (remain > 0) return res.status(429).json({ error: `密码错误次数过多，请 ${remain} 分钟后再试` });
  const username = String((req.body || {}).username || '').trim();
  const password = String((req.body || {}).password || '');
  const users = readUsers();
  const u = users.find((x) => x.username === username);
  if (!u || u.hash !== hash(password, u.salt)) {
    recordLoginFail(ip);
    return res.status(400).json({ error: '用户名或密码错误' });
  }
  recordLoginOk(ip);
  u.token = token();
  writeUsers(users);
  res.json({ token: u.token, username: u.username, role: u.role || 'user', db: readDb(u.id) || emptyDb(), rev: readRev(u.id) });
});

// 找回密码：凭「用户名 + 注册时填写的邮箱」验证身份后直接设置新密码
app.post('/api/reset-password', (req, res) => {
  const username = String((req.body || {}).username || '').trim();
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  const password = String((req.body || {}).password || '');
  if (password.length < 4) return res.status(400).json({ error: '新密码至少 4 位' });
  const users = readUsers();
  const u = users.find((x) => x.username === username);
  if (!u || !u.email || u.email !== email) {
    return res.status(400).json({ error: '用户名与邮箱不匹配，或该账号未填写邮箱' });
  }
  u.salt = crypto.randomBytes(16).toString('hex');
  u.hash = hash(password, u.salt);
  u.token = token(); // 重置后旧登录态失效
  writeUsers(users);
  res.json({ ok: true });
});

// ---------- 数据 ----------
app.get('/api/db', auth, (req, res) => {
  const db = readDb(req.user.id) || emptyDb();
  res.json({ db, rev: readRev(req.user.id) });
});

app.put('/api/db', auth, (req, res) => {
  const payload = req.body && req.body.db ? req.body : { db: req.body, rev: 0 };
  const db = payload.db;
  const clientRev = Number(payload.rev ?? 0);
  if (!db || typeof db !== 'object' || !db.nodes) return res.status(400).json({ error: '数据格式不正确' });
  const serverRev = readRev(req.user.id);
  // 版本冲突：客户端基于旧版本修改，说明另一标签页/设备已先保存，拒绝覆盖，返回最新数据让其重新合并
  if (clientRev !== serverRev) {
    return res.status(409).json({ error: 'conflict', rev: serverRev, db: readDb(req.user.id) || emptyDb() });
  }
  writeDb(req.user.id, db);
  const newRev = serverRev + 1;
  writeRev(req.user.id, newRev);
  res.json({ ok: true, rev: newRev, savedAt: Date.now() });
});

// ---------- 图片上传（白名单 + 魔数校验，杜绝上传可执行文件 / 挂马） ----------
const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg', 'image/jpg', 'image/png', 'image/x-png', 'image/gif',
  'image/webp', 'image/bmp', 'image/x-ms-bmp', 'image/avif',
]);
const ALLOWED_IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp|avif)$/i;

// 按文件头魔数识别真实类型，防止「改后缀 / 伪造 Content-Type」上传可执行内容
function sniffImageType(buf) {
  if (!buf || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
      buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'png';
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  // GIF: GIF8
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'gif';
  // BMP: BM
  if (buf[0] === 0x42 && buf[1] === 0x4d) return 'bmp';
  // WebP: RIFF....WEBP
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
      buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return 'webp';
  // AVIF/HEIF: ....ftyp + brand(avif/avis)
  if (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
    const brand = buf.slice(8, 12).toString('latin1').toLowerCase();
    if (brand === 'avif' || brand === 'avis') return 'avif';
  }
  return null;
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const d = path.join(UP_DIR, req.user.id);
      fs.mkdirSync(d, { recursive: true });
      cb(null, d);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase().slice(0, 10) || '.png';
      cb(null, Date.now() + '_' + crypto.randomBytes(4).toString('hex') + ext);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_IMAGE_MIME.has(String(file.mimetype || '').toLowerCase())) {
      return cb(new Error('只支持上传图片（JPG/PNG/GIF/WebP/BMP/AVIF）'));
    }
    if (!ALLOWED_IMAGE_EXT.test(file.originalname || '')) {
      return cb(new Error('只支持上传图片（JPG/PNG/GIF/WebP/BMP/AVIF）'));
    }
    cb(null, true);
  },
});

app.post('/api/upload', auth, upload.single('file'), (req, res) => {
  if (!rateLimitWindow('upload:' + clientIp(req), 60, 10 * 60 * 1000)) {
    return res.status(429).json({ error: '上传过于频繁，请稍后再试' });
  }
  if (!req.file) return res.status(400).json({ error: '未收到文件' });
  // 魔数校验：扩展名与 Content-Type 均可伪造，最终以文件头为准
  const head = fs.readFileSync(req.file.path).subarray(0, 16);
  if (!sniffImageType(head)) {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ error: '文件内容不是有效图片' });
  }
  res.json({ src: '/uploads/' + req.user.id + '/' + req.file.filename });
});

app.delete('/api/upload/:name', auth, (req, res) => {
  const name = path.basename(String(req.params.name || ''));
  const p = path.join(UP_DIR, req.user.id, name);
  if (p.startsWith(UP_DIR) && fs.existsSync(p)) fs.unlinkSync(p);
  res.json({ ok: true });
});

// ---------- 管理员独立登录 ----------
// 密码不再硬编码：优先读环境变量 ADMIN_PASSWORD；否则读取/生成并持久化到 data/admin.json，
// 首次启动会打印随机密码。token 同样持久化，避免每次重启后后台需重新登录。
const ADMIN_FILE = path.join(DATA, 'admin.json');
function readAdminFile() {
  try { return JSON.parse(fs.readFileSync(ADMIN_FILE, 'utf8')); } catch { return null; }
}
function writeAdminFile(obj) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(ADMIN_FILE, JSON.stringify(obj, null, 2), { mode: 0o600 });
}
function resolveAdminPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  const saved = readAdminFile();
  if (saved && saved.password) return saved.password;
  // 首次启动：生成随机密码并持久化，同时打印出来（仅这一次）
  const pw = crypto.randomBytes(6).toString('hex');
  writeAdminFile({ ...(readAdminFile() || {}), password: pw, generatedAt: Date.now() });
  console.log('⚠ 未设置 ADMIN_PASSWORD 环境变量，已生成随机管理员密码：' + pw);
  console.log('  已保存到 ' + ADMIN_FILE + '（可用 ADMIN_PASSWORD 环境变量自定义）');
  return pw;
}
function resolveAdminToken() {
  const saved = readAdminFile();
  if (saved && saved.token) return saved.token;
  const t = token();
  writeAdminFile({ ...(readAdminFile() || {}), token: t });
  return t;
}
const ADMIN_SALT = crypto.randomBytes(16).toString('hex');
const ADMIN_HASH = hash(resolveAdminPassword(), ADMIN_SALT);
const ADMIN_TOKEN = resolveAdminToken();

app.post('/api/admin/login', (req, res) => {
  const username = String((req.body || {}).username || '').trim();
  const password = String((req.body || {}).password || '');
  if (username !== 'admin' || hash(password, ADMIN_SALT) !== ADMIN_HASH) {
    return res.status(401).json({ error: '管理员账号或密码错误' });
  }
  res.json({ token: ADMIN_TOKEN, username: 'admin', role: 'admin' });
});

// ---------- 通知系统 ----------
const NOTICES_FILE = path.join(DATA, 'notices.json');
function readNotices() {
  try { return JSON.parse(fs.readFileSync(NOTICES_FILE, 'utf8')); } catch { return []; }
}
function writeNotices(n) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(NOTICES_FILE, JSON.stringify(n, null, 2));
}

// 用户端获取通知列表（只返回全体通知和发给自己的通知）
app.get('/api/notices', auth, (req, res) => {
  const notices = readNotices()
    .filter((n) => !n.target || n.target === 'all' || n.target === req.user.id)
    .map((n) => ({
      id: n.id,
      title: n.title,
      content: n.content,
      type: n.type,
      createdAt: n.createdAt,
    }));
  res.json(notices);
});

// 用户端获取最新弹窗通知（只返回全体通知和发给自己的通知）
app.get('/api/notices/popup', auth, (req, res) => {
  const notices = readNotices();
  const popup = notices
    .filter((n) => n.type === 'popup' && (!n.target || n.target === 'all' || n.target === req.user.id))
    .sort((a, b) => b.createdAt - a.createdAt)[0] || null;
  res.json(popup);
});

// 管理后台发送通知（支持全体或特定用户）
app.post('/api/admin/notices', adminAuth, (req, res) => {
  const { title, content, type, target } = req.body || {};
  if (!title || !content) return res.status(400).json({ error: '标题和内容不能为空' });
  if (!['normal', 'popup'].includes(type)) return res.status(400).json({ error: '类型只能是 normal 或 popup' });
  const noticeTarget = target && target !== 'all' ? String(target) : 'all';
  if (noticeTarget !== 'all') {
    const users = readUsers();
    if (!users.find((u) => u.id === noticeTarget)) return res.status(400).json({ error: '目标用户不存在' });
  }
  const notices = readNotices();
  const notice = {
    id: 'n_' + crypto.randomBytes(8).toString('hex'),
    title: String(title),
    content: String(content),
    type,
    target: noticeTarget,
    createdAt: Date.now(),
  };
  notices.push(notice);
  writeNotices(notices);
  res.json({ ok: true, notice });
});

// 管理后台修改通知
app.put('/api/admin/notices/:id', adminAuth, (req, res) => {
  const id = String(req.params.id);
  const { title, content, type, target } = req.body || {};
  const notices = readNotices();
  const n = notices.find((x) => x.id === id);
  if (!n) return res.status(404).json({ error: '通知不存在' });
  if (title !== undefined) n.title = String(title);
  if (content !== undefined) n.content = String(content);
  if (type !== undefined && ['normal', 'popup'].includes(type)) n.type = type;
  if (target !== undefined) n.target = target === 'all' ? 'all' : String(target);
  writeNotices(notices);
  res.json({ ok: true, notice: n });
});

// 管理后台删除通知
app.delete('/api/admin/notices/:id', adminAuth, (req, res) => {
  const id = String(req.params.id);
  const notices = readNotices();
  const idx = notices.findIndex((x) => x.id === id);
  if (idx === -1) return res.status(404).json({ error: '通知不存在' });
  notices.splice(idx, 1);
  writeNotices(notices);
  res.json({ ok: true });
});

// 管理后台获取所有通知
app.get('/api/admin/notices', adminAuth, (req, res) => {
  res.json(readNotices().sort((a, b) => b.createdAt - a.createdAt));
});

// 管理后台：查看用户提交的反馈
app.get('/api/admin/feedback', adminAuth, (req, res) => {
  res.json(readFeedback().sort((a, b) => b.createdAt - a.createdAt));
});
app.put('/api/admin/feedback/:id', adminAuth, (req, res) => {
  const id = String(req.params.id);
  const list = readFeedback();
  const item = list.find((x) => x.id === id);
  if (!item) return res.status(404).json({ error: '反馈不存在' });
  item.handled = !!req.body.handled;
  writeFeedback(list);
  res.json({ ok: true });
});

// ---------- 管理后台 API ----------
app.get('/api/admin/users', adminAuth, (req, res) => {
  const users = readUsers().map((u) => ({
    id: u.id,
    username: u.username,
    role: u.role || 'user',
    createdAt: u.createdAt,
  }));
  res.json(users);
});

app.get('/api/admin/users/:id/db', adminAuth, (req, res) => {
  const id = String(req.params.id);
  const users = readUsers();
  if (!users.find((u) => u.id === id)) return res.status(404).json({ error: '用户不存在' });
  const db = readDb(id) || emptyDb();
  const entryCount = Object.keys(db.nodes || {}).length;
  const folderCount = Object.values(db.nodes || {}).filter((n) => n.kind === 'folder').length;
  const graphCount = Object.keys(db.graphs || {}).length;
  const timelineCount = Object.keys(db.timelines || {}).length;
  res.json({ id, entryCount, folderCount, graphCount, timelineCount, db });
});

app.get('/api/admin/stats', adminAuth, (req, res) => {
  const users = readUsers();
  let totalEntries = 0, totalFolders = 0, totalGraphs = 0, totalTimelines = 0, totalUploads = 0;
  users.forEach((u) => {
    const db = readDb(u.id);
    if (db) {
      if (db.nodes) {
        totalEntries += Object.keys(db.nodes).length;
        totalFolders += Object.values(db.nodes).filter((n) => n.kind === 'folder').length;
      }
      if (db.graphs) totalGraphs += Object.keys(db.graphs).length;
      if (db.timelines) totalTimelines += Object.keys(db.timelines).length;
    }
    const upDir = path.join(UP_DIR, u.id);
    try { totalUploads += fs.readdirSync(upDir).length; } catch {}
  });
  res.json({
    userCount: users.length,
    totalEntries,
    totalFolders,
    totalGraphs,
    totalTimelines,
    totalUploads,
  });
});

// ---------- 实时负载监控（管理后台可视化用） ----------
const _sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readMemInfo() {
  const txt = fs.readFileSync('/proc/meminfo', 'utf8');
  const map = {};
  txt.split('\n').forEach((l) => {
    const m = l.match(/^(\w+):\s+(\d+)\s*kB/);
    if (m) map[m[1]] = parseInt(m[2], 10) * 1024;
  });
  const total = map.MemTotal || 0;
  const available = map.MemAvailable != null ? map.MemAvailable : (map.MemFree || 0);
  return { total, available, free: map.MemFree || 0 };
}

function cpuSample() {
  const line = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0];
  const n = line.trim().split(/\s+/).slice(1).map(Number);
  const idle = n[3] + (n[4] || 0); // idle + iowait
  const total = n.reduce((a, b) => a + b, 0);
  return { idle, total };
}

function readDisk() {
  try {
    const s = fs.statfsSync('/');
    const total = s.blocks * s.bsize;
    const avail = s.bavail * s.bsize;
    return { total, avail, used: total - avail };
  } catch {
    return { total: 0, avail: 0, used: 0 };
  }
}

function readLoadAvg() {
  try {
    const p = fs.readFileSync('/proc/loadavg', 'utf8').trim().split(/\s+/);
    return { m1: parseFloat(p[0]), m5: parseFloat(p[1]), m15: parseFloat(p[2]) };
  } catch {
    return { m1: 0, m5: 0, m15: 0 };
  }
}

async function collectLoad() {
  const a = cpuSample();
  await _sleep(180);
  const b = cpuSample();
  const dTotal = b.total - a.total;
  const dIdle = b.idle - a.idle;
  const cpu = dTotal > 0 ? Math.max(0, Math.min(100, Math.round((1 - dIdle / dTotal) * 100))) : 0;
  const mem = readMemInfo();
  const memUsed = mem.total - mem.available;
  const disk = readDisk();
  const mu = process.memoryUsage();
  const now = Date.now();
  const rps = metrics.reqTimes.filter((t) => now - t <= 1000).length;
  const rpm = metrics.reqTimes.filter((t) => now - t <= 60000).length;
  metrics.reqTimes = metrics.reqTimes.filter((t) => now - t <= 60000);
  let online = 0;
  for (const [, t] of metrics.online) if (now - t <= 5 * 60 * 1000) online++;
  return {
    cpu,
    mem: { total: mem.total, used: memUsed, percent: mem.total ? Math.round((memUsed / mem.total) * 100) : 0 },
    disk: { total: disk.total, used: disk.used, percent: disk.total ? Math.round((disk.used / disk.total) * 100) : 0 },
    loadavg: readLoadAvg(),
    uptime: Math.round(os.uptime()),
    backendRss: mu.rss,
    online,
    rps,
    rpm,
    time: now,
  };
}

app.get('/api/admin/stats/load', adminAuth, async (req, res) => {
  try {
    res.json(await collectLoad());
  } catch (e) {
    res.status(500).json({ error: String((e && e.message) || e) });
  }
});

app.get('/api/admin/settings', adminAuth, (req, res) => {
  res.json(normalizeSettings(readSettings()));
});

app.put('/api/admin/settings', adminAuth, (req, res) => {
  const s = req.body || {};
  const updated = normalizeSettings({ ...readSettings(), ...s });
  writeSettings(updated);
  res.json({ ok: true, settings: updated });
});

// 手动「刷新」邀请码：生成全新 10 个一次性邀请码（旧的立即全部失效）
app.get('/api/admin/invite-codes', adminAuth, (req, res) => {
  const s = readSettings();
  const codes = [];
  const seen = new Set();
  while (codes.length < 10) {
    const c = crypto.randomBytes(5).toString('hex');
    if (!seen.has(c)) { seen.add(c); codes.push({ code: c, used: false }); }
  }
  s.inviteCodes = codes;
  writeSettings(s);
  res.json({ codes });
});

app.put('/api/admin/users/:id/role', adminAuth, (req, res) => {
  const id = String(req.params.id);
  const role = String((req.body || {}).role || '').trim();
  if (!['admin', 'user'].includes(role)) return res.status(400).json({ error: '角色只能是 admin 或 user' });
  const users = readUsers();
  const u = users.find((x) => x.id === id);
  if (!u) return res.status(404).json({ error: '用户不存在' });
  u.role = role;
  writeUsers(users);
  res.json({ ok: true, id, role });
});

// 管理后台删除用户
app.delete('/api/admin/users/:id', adminAuth, (req, res) => {
  const id = String(req.params.id);
  const users = readUsers();
  const idx = users.findIndex((x) => x.id === id);
  if (idx === -1) return res.status(404).json({ error: '用户不存在' });
  if (users[idx].role === 'admin') return res.status(400).json({ error: '不能删除管理员账号' });
  const username = users[idx].username;
  users.splice(idx, 1);
  writeUsers(users);
  // 删除用户数据文件
  const dbPath = dbFile(id);
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  // 删除用户上传目录
  const upDir = path.join(UP_DIR, id);
  if (fs.existsSync(upDir)) fs.rmSync(upDir, { recursive: true, force: true });
  res.json({ ok: true, deleted: username });
});

app.get('/api/me', auth, (req, res) => {
  res.json({ id: req.user.id, username: req.user.username, role: req.user.role || 'user' });
});

// 用户注销自己的账号（删除账号 + 数据 + 上传文件）
app.delete('/api/account', auth, (req, res) => {
  const id = req.user.id;
  const users = readUsers();
  const idx = users.findIndex((x) => x.id === id);
  if (idx === -1) return res.status(404).json({ error: '用户不存在' });
  users.splice(idx, 1);
  writeUsers(users);
  const dbPath = dbFile(id);
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  const upDir = path.join(UP_DIR, id);
  if (fs.existsSync(upDir)) fs.rmSync(upDir, { recursive: true, force: true });
  // 清理该用户创建的分享
  const sharesDir = path.join(DATA, 'shares');
  if (fs.existsSync(sharesDir)) {
    for (const f of fs.readdirSync(sharesDir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const obj = JSON.parse(fs.readFileSync(path.join(sharesDir, f), 'utf8'));
        if (obj.ownerId === id) fs.unlinkSync(path.join(sharesDir, f));
      } catch {}
    }
  }
  res.json({ ok: true });
});

// 用户提交反馈 / Bug 建议（需登录）
app.post('/api/feedback', auth, (req, res) => {
  const b = req.body || {};
  const type = b.type === 'bug' ? 'bug' : 'suggestion';
  const text = String(b.text || '').trim();
  if (!text) return res.status(400).json({ error: '内容不能为空' });
  if (text.length > 2000) return res.status(400).json({ error: '内容过长（最多 2000 字）' });
  const list = readFeedback();
  const item = {
    id: token(),
    type,
    text,
    username: req.user.username,
    userId: req.user.id,
    createdAt: Date.now(),
    handled: false,
  };
  list.unshift(item);
  writeFeedback(list);
  res.json({ ok: true });
});

// ---------- 公开分享（与用户私有 db 隔离，任何人持链接可读） ----------
// 创建分享（需登录）：前端把分享元数据 + 内容快照一并提交
app.post('/api/share', auth, (req, res) => {
  if (!rateLimitWindow('share:' + clientIp(req), 30, 10 * 60 * 1000)) {
    return res.status(429).json({ error: '创建分享过于频繁，请稍后再试' });
  }
  const b = req.body || {};
  const id = String(b.id || '');
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) return res.status(400).json({ error: '分享 ID 非法' });
  if (!b.nodes || typeof b.nodes !== 'object') return res.status(400).json({ error: '分享内容为空' });
  const obj = {
    id,
    ownerId: req.user.id,
    targetId: String(b.targetId || ''),
    targetKind: ['folder', 'graph', 'timeline'].includes(b.targetKind) ? b.targetKind : 'entry',
    title: String(b.title || '分享'),
    createdAt: Number(b.createdAt) || Date.now(),
    revoked: false,
    expiresAt: Number(b.expiresAt) || 0,
    views: 0,
    password: b.password ? String(b.password) : undefined,
    includeGraphId: b.includeGraphId ? String(b.includeGraphId) : undefined,
    includeTimelineId: b.includeTimelineId ? String(b.includeTimelineId) : undefined,
    nodes: b.nodes,
    graph: b.graph || null,
    timeline: b.timeline || null,
    pageStyle: b.pageStyle || null,
  };
  writeShare(id, obj);
  res.json({ ok: true, id });
});

// 公开读取（无需登录）。密码在服务端校验，绝不随响应返回明文。
app.get('/api/share/:id', (req, res) => {
  const sh = readShare(String(req.params.id));
  if (!sh) return res.status(404).json({ error: 'not_found' });
  if (sh.revoked) return res.status(410).json({ error: 'revoked' });
  if (sh.expiresAt && Date.now() > sh.expiresAt) return res.status(410).json({ error: 'expired' });
  // 有密码：未带密码 → 401 password_required（附标题，不含密码/内容）；
  //          带了但错误 → 401 password_wrong；正确才放行
  if (sh.password) {
    const provided = String(req.query.pwd || '');
    if (!safeEqual(provided, sh.password)) {
      return res.status(401).json({ error: provided ? 'password_wrong' : 'password_required', title: sh.title });
    }
  }
  sh.views = (sh.views || 0) + 1;
  writeShare(sh.id, sh);
  // 返回内容时剔除敏感字段：password（明文口令）与 ownerId（内部用户标识）
  const out = { ...sh };
  delete out.password;
  delete out.ownerId;
  res.json(out);
});

// 更新分享（如修改访问密码），需登录且为创建者/管理员
app.put('/api/share/:id', auth, (req, res) => {
  const sh = readShare(String(req.params.id));
  if (!sh) return res.status(404).json({ error: '分享不存在' });
  if (!ownsShare(req, sh)) return res.status(403).json({ error: '无权操作此分享' });
  const b = req.body || {};
  if (b.password !== undefined) sh.password = b.password ? String(b.password) : undefined;
  if (typeof b.title === 'string') sh.title = b.title;
  if (b.expiresAt !== undefined) sh.expiresAt = Number(b.expiresAt) || 0;
  writeShare(sh.id, sh);
  res.json({ ok: true });
});

// 撤销分享（软失效），需登录且为创建者/管理员
app.put('/api/share/:id/revoke', auth, (req, res) => {
  const sh = readShare(String(req.params.id));
  if (!sh) return res.status(404).json({ error: '分享不存在' });
  if (!ownsShare(req, sh)) return res.status(403).json({ error: '无权操作此分享' });
  sh.revoked = true;
  writeShare(sh.id, sh);
  res.json({ ok: true });
});

// 删除分享（硬删除），需登录且为创建者/管理员
app.delete('/api/share/:id', auth, (req, res) => {
  const sh = readShare(String(req.params.id));
  if (!sh) return res.status(404).json({ error: '分享不存在' });
  if (!ownsShare(req, sh)) return res.status(403).json({ error: '无权操作此分享' });
  deleteShareFile(String(req.params.id));
  res.json({ ok: true });
});

// ---------- 其它 ----------
app.get('/api/health', (req, res) => res.json({ ok: true, name: 'inkworld-server' }));

// 统一错误处理：multer 大小超限 / 类型拒绝等返回 JSON 提示，而不是 Express 默认 HTML 500
app.use((err, req, res, next) => {
  if (err) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: '文件太大：最多 5MB' });
    }
    if (err.name === 'MulterError' || err.message) {
      return res.status(400).json({ error: err.message || '上传失败，请重试' });
    }
    return res.status(500).json({ error: '服务器开小差了，请稍后再试' });
  }
  next();
});

function emptyDb() {
  return { version: 1, rootIds: [], nodes: {}, graphs: {}, timelines: {}, shares: {} };
}

const PORT = process.env.PORT || 4000;
app.listen(PORT, '0.0.0.0', () => {
  console.log('墨界数据服务已启动：端口 ' + PORT);
  console.log('数据目录：' + DATA);
});
