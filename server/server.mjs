/* ============================================================
   LifeTree OS 同步版 · 服务端
   一个进程提供：网页文件（../public）、登录、数据同步、AI 代理。

   启动：  cd server && npm install && node server.mjs
   重设密码：node server.mjs passwd <用户名>      （改完重启服务）

   安全默认值
   - 只监听 127.0.0.1；公网访问由 nginx / Caddy 反向代理提供 HTTPS。
   - 来自远程的非 HTTPS 请求一律拒绝（allowInsecureHttp 可关，不建议）。
   - 所有数据接口都要求有效登录；首个账户需要启动日志里的一次性注册码，之后注册关闭。
   - 会话：cookie-session 签名 cookie（HttpOnly、SameSite=Lax、HTTPS 下 Secure）；
     限流：express-rate-limit；安全头：helmet；密码：Node 内置 scrypt。
   ============================================================ */
import express from 'express';
import cookieSession from 'cookie-session';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const scrypt = promisify(crypto.scrypt);
const AI_PRESETS = {
  openai: { url: 'https://api.openai.com/v1', model: 'gpt-4o-mini', env: 'OPENAI_API_KEY' },
  anthropic: { url: 'https://api.anthropic.com/v1', model: 'claude-3-5-haiku-latest', env: 'ANTHROPIC_API_KEY' },
};

/* ---------- 配置：默认值 ← server/config.json ← 环境变量 ← 调用参数（测试用） ---------- */
export function loadConfig(overrides = {}) {
  const file = path.join(DIR, 'config.json');
  const fromFile = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const c = {
    host: '127.0.0.1', port: 8787,
    dataDir: path.join(DIR, 'data'), publicDir: path.join(DIR, '..', 'public'),
    trustProxy: 'loopback',      // 只信任本机反向代理发来的 X-Forwarded-* 头
    allowInsecureHttp: false,    // true = 允许远程通过明文 HTTP 登录（密码与数据会被窃听，不建议）
    sessionDays: 365, backupDays: 30, maxBodyMB: 16,
    loginFailsPerIp: 10,         // 每个 IP 15 分钟内允许的失败次数
    loginFailsPerUser: 30,       // 每个用户名 1 小时内允许的失败次数
    kdf: { N: 32768, r: 8, p: 3 },
    ...fromFile, ...overrides,
  };
  if (!overrides.host && process.env.HOST) c.host = process.env.HOST;
  if (!overrides.port && process.env.PORT) c.port = Number(process.env.PORT);
  c.dataDir = path.resolve(DIR, c.dataDir); c.publicDir = path.resolve(DIR, c.publicDir);
  c.ai = { provider: 'openai', model: '', apiKey: '', baseUrl: '', about: '', maxTokens: 1500, ...(fromFile.ai || {}), ...(overrides.ai || {}) };
  if (!AI_PRESETS[c.ai.provider]) c.ai.provider = 'openai';
  if (!c.ai.apiKey) c.ai.apiKey = process.env[AI_PRESETS[c.ai.provider].env] || '';
  return c;
}

/* ---------- 存储：data/ 下的 JSON 文件（同步写 + 原子替换；单进程使用） ---------- */
function createStore(dataDir) {
  fs.mkdirSync(path.join(dataDir, 'docs'), { recursive: true, mode: 0o700 });
  const file = n => path.join(dataDir, n);
  const read = (n, def) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return def; throw e; } }; // 文件损坏时抛错，不当作「没有数据」
  const write = (n, v) => { const f = file(n); fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 }); fs.writeFileSync(f + '.tmp', JSON.stringify(v), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); };
  const text = (n, make) => { try { return fs.readFileSync(file(n), 'utf8').trim(); } catch (e) { if (e.code !== 'ENOENT') throw e; const v = make(); fs.writeFileSync(file(n), v + '\n', { mode: 0o600 }); return v; } };
  return { file, read, write, text, remove: n => fs.rmSync(file(n), { force: true }) };
}

const str = v => (typeof v === 'string' ? v : '');
const nameKey = s => str(s).trim().normalize('NFKC').toLowerCase();
const normCode = s => str(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
const safeEqual = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());
const isLocal = ip => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
const makeCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = crypto.randomBytes(8); let s = ''; for (const x of b) s += A[x % 32]; return s.slice(0, 4) + '-' + s.slice(4); };

export async function createApp(overrides = {}) {
  const config = loadConfig(overrides), store = createStore(config.dataDir), ai = config.ai;
  const users = store.read('users.json', { users: [] }).users;
  const saveUsers = () => store.write('users.json', { users });
  const secret = store.text('secret.key', () => crypto.randomBytes(48).toString('hex'));
  let setupCode = users.length ? '' : normCode(store.text('setup-code.txt', makeCode));

  /* 密码：scrypt + 随机盐，参数随哈希一起保存 */
  const hash = async pw => { const salt = crypto.randomBytes(16), k = config.kdf; return { ...k, salt: salt.toString('base64'), hash: (await scrypt(pw, salt, 32, { ...k, maxmem: 256 * 1024 * 1024 })).toString('base64') }; };
  const verify = async (pw, rec) => crypto.timingSafeEqual(await scrypt(pw, Buffer.from(rec.salt, 'base64'), 32, { N: rec.N, r: rec.r, p: rec.p, maxmem: 256 * 1024 * 1024 }), Buffer.from(rec.hash, 'base64'));
  const dummy = await hash(crypto.randomBytes(16).toString('hex')); // 用户名不存在时也做等量计算，避免通过耗时探测用户名
  const checkPassword = pw => (pw && pw.length <= 200 ? null : '密码需为 1–200 个字符');

  /* 每个用户一份文档 + 版本号；每天第一次被覆盖前留一份备份 */
  const docs = new Map();
  const getDoc = uid => { if (!docs.has(uid)) docs.set(uid, store.read(`docs/${uid}.json`, { rev: 0, doc: null })); return docs.get(uid); };
  function backup(uid, cur) {
    if (!cur.doc) return;
    const dir = `backups/${uid}`, day = new Date().toISOString().slice(0, 10);
    if (fs.existsSync(store.file(`${dir}/${day}.json`))) return;
    store.write(`${dir}/${day}.json`, cur);
    const old = fs.readdirSync(store.file(dir)).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(0, -config.backupDays);
    for (const f of old) store.remove(`${dir}/${f}`);
  }

  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(helmet({
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null, imgSrc: ["'self'", 'data:', 'blob:'] } }, // 页面用了内联 style 属性（默认策略已允许），脚本只允许同源文件
    hsts: { maxAge: 15552000, includeSubDomains: false },
  }));
  app.use(cookieSession({ name: 'lt_session', keys: [secret], maxAge: config.sessionDays * 864e5, httpOnly: true, sameSite: 'lax' })); // HTTPS（含受信任代理转发的 https）下自动加 Secure
  app.use(express.json({ limit: config.maxBodyMB + 'mb' }));

  /* 所有 /api：拒绝远程明文 HTTP；写操作必须同源 */
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!config.allowInsecureHttp && !req.secure && !isLocal(req.ip)) return res.status(403).json({ error: 'https_required', message: '服务器拒绝了来自远程的非 HTTPS 请求，请通过 https:// 访问' });
    if (req.method !== 'GET') {
      const site = req.get('sec-fetch-site'), origin = req.get('origin');
      let originHost = ''; try { originHost = origin ? new URL(origin).host : ''; } catch { originHost = '(invalid)'; }
      if ((site && site !== 'same-origin' && site !== 'none') || (origin && originHost !== req.get('host'))) return res.status(403).json({ error: 'cross_site', message: '跨站请求被拒绝。如果你是通过反向代理访问，请确认代理传递了原始 Host 头' });
    }
    next();
  });

  const pub = u => ({ id: u.id, name: u.name });
  const aiInfo = () => ({ enabled: !!ai.apiKey, provider: ai.provider, model: ai.model || AI_PRESETS[ai.provider].model, about: str(ai.about).slice(0, 1000) });
  const userOf = req => { const s = req.session, u = s && s.uid ? users.find(x => x.id === s.uid) : null; return u && u.sv === s.sv ? u : null; }; // sv：改密码后递增，旧 cookie 立即失效
  const auth = (req, res, next) => {
    const u = userOf(req); if (!u) return res.status(401).json({ error: 'unauthorized', message: '未登录或登录已过期' });
    const d = Math.floor(Date.now() / 864e5); if (req.session.d !== d) req.session.d = d; // 每天续期一次：重新下发 cookie，有效期重新计
    req.user = u; next();
  };
  const limit = { windowMs: 15 * 60e3, standardHeaders: 'draft-8', legacyHeaders: false, skipSuccessfulRequests: true, message: { error: 'rate_limited', message: '尝试次数过多，请稍后再试' } };
  const ipLimiter = rateLimit({ ...limit, limit: config.loginFailsPerIp });
  const userLimiter = rateLimit({ ...limit, windowMs: 60 * 60e3, limit: config.loginFailsPerUser, keyGenerator: req => 'user:' + nameKey(req.body?.name) });

  /* ---------- 账户 ---------- */
  app.get('/api/me', (req, res) => { const u = userOf(req); res.json({ user: u ? pub(u) : null, setup: !users.length, ai: u ? aiInfo() : null }); });

  app.post('/api/register', ipLimiter, async (req, res) => {
    const name = str(req.body?.name).trim(), password = str(req.body?.password);
    if (users.length) return res.status(403).json({ message: '注册已关闭：此服务器已有账户' });
    if (!setupCode || !safeEqual(normCode(req.body?.code), setupCode)) return res.status(403).json({ message: '注册码不正确。注册码在服务器启动日志和 data/setup-code.txt 里' });
    if (!name || name.length > 24 || /[\u0000-\u001f]/.test(name)) return res.status(400).json({ message: '用户名需为 1–24 个字符' });
    const bad = checkPassword(password); if (bad) return res.status(400).json({ message: bad });
    const pw = await hash(password);
    if (users.length) return res.status(403).json({ message: '注册已关闭：此服务器已有账户' }); // 计算哈希期间可能已有并发注册
    const u = { id: crypto.randomUUID(), name, key: nameKey(name), created: new Date().toISOString().slice(0, 10), pw, sv: 1 };
    users.push(u); saveUsers(); setupCode = ''; store.remove('setup-code.txt');
    req.session = { uid: u.id, sv: u.sv };
    res.json({ user: pub(u), ai: aiInfo() });
  });

  app.post('/api/login', ipLimiter, userLimiter, async (req, res) => {
    const u = users.find(x => x.key === nameKey(req.body?.name)), password = str(req.body?.password).slice(0, 200);
    const ok = await verify(password, u ? u.pw : dummy);
    if (!u || !ok) return res.status(401).json({ error: 'bad_credentials', message: '用户名或密码不正确' });
    req.session = { uid: u.id, sv: u.sv };
    res.json({ user: pub(u), ai: aiInfo() });
  });

  app.post('/api/logout', (req, res) => { req.session = null; res.json({ ok: true }); });

  app.post('/api/password', auth, ipLimiter, async (req, res) => {
    const next = str(req.body?.next), bad = checkPassword(next);
    if (!(await verify(str(req.body?.current).slice(0, 200), req.user.pw))) return res.status(403).json({ message: '当前密码不正确' });
    if (bad) return res.status(400).json({ message: bad });
    req.user.pw = await hash(next); req.user.sv++; saveUsers();
    req.session.sv = req.user.sv; // 当前设备保持登录，其他设备全部退出
    res.json({ ok: true });
  });

  /* ---------- 数据同步：整份文档 + 版本号（乐观并发） ---------- */
  app.get('/api/data', auth, (req, res) => {
    const d = getDoc(req.user.id);
    res.json(Number(req.query.rev) === d.rev ? { rev: d.rev, unchanged: true } : { rev: d.rev, doc: d.doc });
  });

  app.put('/api/data', auth, (req, res) => {
    const { baseRev, doc } = req.body || {};
    if (!doc || typeof doc !== 'object' || doc.version !== 2 || !['nodes', 'habits', 'tasks'].every(k => Array.isArray(doc[k]))) return res.status(400).json({ message: '数据格式不正确' });
    const cur = getDoc(req.user.id);
    if (baseRev !== cur.rev) return res.status(409).json({ rev: cur.rev, doc: cur.doc }); // 版本不一致：客户端合并后重试
    backup(req.user.id, cur);
    const next = { rev: cur.rev + 1, savedAt: new Date().toISOString(), doc };
    store.write(`docs/${req.user.id}.json`, next); docs.set(req.user.id, next);
    res.json({ rev: next.rev });
  });

  /* ---------- AI 代理：密钥只在服务器上，请求由服务器组装并流式回传 ---------- */
  app.post('/api/ai', auth, async (req, res) => {
    if (!ai.apiKey) return res.status(503).json({ message: '服务器未配置 AI（见 server/config.json）' });
    const system = str(req.body?.system).slice(0, 20000), messages = req.body?.messages;
    if (!Array.isArray(messages) || !messages.length || messages.length > 40 || !messages.every(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string')) return res.status(400).json({ message: 'messages 格式不正确' });
    const msgs = messages.map(m => ({ role: m.role, content: m.content })), model = ai.model || AI_PRESETS[ai.provider].model, max = Math.min(8000, Math.max(200, Number(ai.maxTokens) || 1500));
    const base = (str(ai.baseUrl).replace(/\/+$/, '')) || AI_PRESETS[ai.provider].url;
    let url, headers, body;
    if (ai.provider === 'anthropic') {
      url = base + '/messages'; headers = { 'x-api-key': ai.apiKey, 'anthropic-version': '2023-06-01' };
      body = { model, system, messages: msgs, max_tokens: max, stream: true };
    } else {
      const reasoning = /^(o\d|gpt-5)/i.test(model); // 推理模型不接受 temperature，且用 max_completion_tokens
      url = base + '/chat/completions'; headers = { Authorization: 'Bearer ' + ai.apiKey };
      body = { model, messages: [{ role: 'system', content: system }, ...msgs], stream: true, [reasoning ? 'max_completion_tokens' : 'max_tokens']: max, ...(reasoning ? {} : { temperature: 0.4 }) };
    }
    const ctrl = new AbortController(); res.on('close', () => ctrl.abort());
    let up;
    try { up = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctrl.signal }); }
    catch (e) { if (!res.headersSent && !ctrl.signal.aborted) res.status(502).json({ message: '无法连接 AI 服务：' + e.message }); return; }
    res.status(up.status).set({ 'Content-Type': up.headers.get('content-type') || 'application/json', 'X-Accel-Buffering': 'no' });
    if (!up.body) return res.end();
    Readable.fromWeb(up.body).on('error', () => res.end()).pipe(res);
  });

  app.use('/api', (req, res) => res.status(404).json({ message: '接口不存在' }));

  /* ---------- 网页文件（公开内容，不含任何用户数据） ---------- */
  app.use(express.static(config.publicDir, { dotfiles: 'ignore', setHeaders: res => res.set('Cache-Control', 'no-cache') }));
  app.use((req, res) => res.status(404).type('text').send('Not found'));
  app.use((err, req, res, _next) => {
    const status = err.status || 500; if (status >= 500) console.error(err);
    res.status(status).json({ message: status === 413 ? '数据过大' : status === 400 ? '请求格式不正确' : status < 500 ? '请求被拒绝' : '服务器内部错误' });
  });

  return { app, config, setupCode: () => setupCode, users };
}

/* ---------- 命令行 ---------- */
function promptHidden(q) {
  return new Promise(resolve => {
    const stdin = process.stdin; let s = ''; process.stdout.write(q);
    stdin.setRawMode?.(true); stdin.resume(); stdin.setEncoding('utf8');
    const on = chunk => { for (const c of chunk) {
      if (c === '\r' || c === '\n' || c === '\u0004') { stdin.setRawMode?.(false); stdin.pause(); stdin.off('data', on); process.stdout.write('\n'); return resolve(s); }
      if (c === '\u0003') process.exit(1);
      if (c === '\u007f' || c === '\b') s = s.slice(0, -1); else s += c;
    } };
    stdin.on('data', on);
  });
}
async function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'passwd') {
    const config = loadConfig(), store = createStore(config.dataDir), data = store.read('users.json', { users: [] }), u = data.users.find(x => x.key === nameKey(arg));
    if (!u) { console.error(arg ? `没有用户「${arg}」` : '用法：node server.mjs passwd <用户名>'); process.exit(1); }
    const a = await promptHidden('新密码：'), b = await promptHidden('再输入一次：');
    if (!a || a.length > 200 || a !== b) { console.error('两次输入不一致，或密码为空 / 超过 200 个字符'); process.exit(1); }
    const salt = crypto.randomBytes(16), k = config.kdf;
    u.pw = { ...k, salt: salt.toString('base64'), hash: (await scrypt(a, salt, 32, { ...k, maxmem: 256 * 1024 * 1024 })).toString('base64') };
    u.sv = (u.sv || 1) + 1; store.write('users.json', data);
    console.log(`已重设「${u.name}」的密码，所有设备需要重新登录。请重启服务使其生效。`);
    return;
  }
  const { app, config, setupCode } = await createApp();
  app.listen(config.port, config.host, () => {
    console.log(`LifeTree 同步版已启动：http://${config.host}:${config.port}   数据目录：${config.dataDir}`);
    if (!isLocal(config.host) && config.host !== 'localhost') console.warn('⚠️  正在监听非本机地址。请确认前面有 HTTPS 反向代理或防火墙，不要把这个端口直接暴露到公网。');
    if (config.allowInsecureHttp) console.warn('⚠️  allowInsecureHttp 已开启：远程明文 HTTP 登录不会被拒绝，密码和数据可能被窃听。');
    if (setupCode()) console.log(`尚无账户。打开网页创建第一个账户时需要注册码：${setupCode().slice(0, 4)}-${setupCode().slice(4)}（也保存在 data/setup-code.txt）`);
    console.log(config.ai.apiKey ? `AI：${config.ai.provider} · ${config.ai.model || AI_PRESETS[config.ai.provider].model}` : 'AI：未配置（可在 server/config.json 填写）');
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error('启动失败：' + e.message); process.exit(1); });
