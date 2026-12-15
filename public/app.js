'use strict';
/* ============================================================
   LifeTree OS · app.js
   分段：工具 → 常量 → 状态 → 数据模型（校验/迁移/加载）→ 领域逻辑
         → 视图 → 表单 → 事件 → 启动
   ============================================================ */

/* ---------- 工具 ---------- */
const $ = s => document.querySelector(s);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => fmt(new Date());
const parse = s => new Date(s + 'T12:00:00');
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fmt(parse(s)) === s;
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
const monday = s => addDays(s, -((parse(s).getDay() + 6) % 7));
const monthEnd = s => { const d = parse(s.slice(0, 7) + '-01'); d.setMonth(d.getMonth() + 1); d.setDate(0); return fmt(d); };
const pct = (a, b) => (b ? Math.min(100, Math.round(a / b * 100)) : 0);
const clamp = v => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
const str = v => (typeof v === 'string' ? v : v == null ? '' : String(v));
const int = (v, min = 0) => Math.max(min, Math.floor(Number(v)) || 0);
const stamp = (d = new Date()) => isNaN(d) ? '' : `${fmt(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; // 本地时间 YYYY-MM-DD HH:MM
const localISO = (d = new Date()) => `${fmt(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; // 本地时间 ISO 风格（不带时区）

/* ---------- 常量 ---------- */
const VERSION = 'V2.0';
/* 本机副本的存储键按服务器账户区分（登录后设置） */
let KEY = '', UIKEY = '', SYNCKEY = '';
const USERKEY = 'lifetree-user'; // 上次登录的账户 {id, name}：连不上服务器时凭它进入本机副本
/* 目标节点只有年 / 月 / 周三个层级；导图的第四个视图「每日」是本周 7 天的任务执行板 */
const NODE_SCOPES = ['year', 'month', 'week'];
const SCOPES = ['year', 'month', 'week', 'day'];
const LABEL = { year: '年度', month: '月度', week: '周度', day: '每日' };
const RANK = { year: 0, month: 1, week: 2, day: 3 };
const COLORS = ['#85baf3', '#82cdb5', '#c4a6ef', '#ebc58e', '#eb9e9b', '#8ccdd9'];
const WD = '日一二三四五六';
const HEX = /^#[0-9a-f]{6}$/i, ID = /^[\w-]{1,64}$/, TIME = /^(\d{2}:\d{2})?$/;
const PAGES = [
  { id: 'map', name: '目标导图', icon: '✳' },
  { id: 'planner', name: '个人日程', icon: '▤' },
  { id: 'habits', name: '21天习惯', icon: '◉' },
  { id: 'growth', name: '成长仪表盘', icon: '▥' },
  { id: 'data', name: '数据中心', icon: '◫' },
  { id: 'review', name: '定期复盘', icon: '✧' },
  { id: 'settings', name: '数据设置', icon: '⚙' },
];

/* 周期：scope + 任意日期 → 该层级的日历周期边界 / 键 / 文案 */
const bounds = (s, d) => s === 'year' ? { start: d.slice(0, 4) + '-01-01', end: d.slice(0, 4) + '-12-31' }
  : s === 'month' ? { start: d.slice(0, 7) + '-01', end: monthEnd(d) }
  : s === 'week' ? { start: monday(d), end: addDays(monday(d), 6) }
  : { start: d, end: d };
const periodKey = (s, d) => s === 'year' ? d.slice(0, 4) : s === 'month' ? d.slice(0, 7) : s === 'week' ? monday(d) : d;
const overlaps = (a, b) => a.start <= b.end && a.end >= b.start;
const inRange = (d, r) => d >= r.start && d <= r.end;
/* 周的归属月份按「周四所在月份」判定（一周多数天所在的月份）；周序号 = 该月第几个周四。
   例：2026-11-30 ~ 12-06 的周四是 12-03 → 「12.1」；12-28 ~ 01-03 的周四是 12-31 → 「12.5」 */
const weekThursday = d => addDays(monday(d), 3);
const weekLabel = d => { const th = weekThursday(d); return `${+th.slice(5, 7)}.${Math.ceil(+th.slice(8) / 7)}`; };
const rangeText = (a, b) => a === b ? a : a.slice(0, 4) === b.slice(0, 4) ? `${a} ~ ${b.slice(5)}` : `${a} ~ ${b}`;
/* 短标签：年 2026 / 月 2026-12 / 周 12.1（跨年时带年份） */
const shortPeriod = (s, d, ref = day) => s === 'year' ? d.slice(0, 4) : s === 'month' ? d.slice(0, 7)
  : (weekThursday(d).slice(0, 4) !== ref.slice(0, 4) ? weekThursday(d).slice(0, 4) + '·' : '') + weekLabel(d);
function periodText(s, d) {
  const b = bounds(s, d);
  return s === 'year' ? d.slice(0, 4) + ' 全年' : s === 'month' ? `${d.slice(0, 4)}年${+d.slice(5, 7)}月`
    : s === 'week' ? `${weekLabel(d)} 周 · ${rangeText(b.start, b.end)}` : `${d} 周${WD[parse(d).getDay()]}`;
}
function shiftPeriod(s, d, n) {
  const x = parse(d);
  if (s === 'year') { x.setMonth(0, 1); x.setFullYear(x.getFullYear() + n); }
  else if (s === 'month') { x.setDate(1); x.setMonth(x.getMonth() + n); }
  else x.setDate(x.getDate() + 7 * n);
  return fmt(x);
}
const prevPeriodDay = (s, d) => shiftPeriod(s, d, -1), nextPeriodDay = (s, d) => shiftPeriod(s, d, 1);

/* ---------- 状态 ---------- */
/* weeks：用户自定义的周期（名称 + 起止日期）。周度目标必须属于某个周期，其日期随周期。年 / 月目标仍按日历周期浏览 */
/* daily：每日记录 {date: {energy 1–10, phone 小时}}；snapshots：每日自动快照 {date: {xp, lv, g:{目标id:进度}, h:{习惯id:累计}}} */
const seed = () => ({ version: 2, nodes: [], weeks: [], habits: [], logs: {}, tasks: [], reviews: {}, dayNotes: {}, daily: {}, snapshots: {}, achievements: {}, aiNotes: {}, stats: { exports: 0 }, sync: { m: {}, d: {} } });
const SNAP_DAYS = 400, LOCAL_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
let db = null, currentUser = null; // 未登录时 db 为 null，所有渲染与事件处理都以此为门
const AI_LEVELS = { full: '完整', data: '仅数据', anon: '匿名' };
/* 界面状态（每个账户各自保存，登录时由 applyUI 载入） */
let page = 'map', scope = 'year', reviewScope = 'week', dataScope = 'month', aiLevelReview = 'full', aiLevelData = 'data';
let showArchived = false, lastExport = '', collapsed = new Set(), weekId = ''; // weekId：当前查看的自定义周期 id（周度 / 每日视图）
let day = today(), selected = null, habitDay = {}, undo = null, toastTimer = 0, noteTimer = 0;
function loadUI() {
  const def = { page: 'map', scope: 'year', reviewScope: 'week', dataScope: 'month', collapsed: [], showArchived: false, lastExport: '' };
  try { return Object.assign(def, JSON.parse(localStorage.getItem(UIKEY)) || {}); } catch { return def; }
}
function applyUI() {
  const ui = loadUI();
  page = PAGES.some(p => p.id === ui.page) ? ui.page : 'map';
  scope = SCOPES.includes(ui.scope) ? ui.scope : 'year';
  reviewScope = ['week', 'month', 'year'].includes(ui.reviewScope) ? ui.reviewScope : 'week';
  dataScope = ['week', 'month', 'year'].includes(ui.dataScope) ? ui.dataScope : 'month';
  aiLevelReview = AI_LEVELS[ui.aiLevelReview] ? ui.aiLevelReview : 'full'; aiLevelData = AI_LEVELS[ui.aiLevelData] ? ui.aiLevelData : 'data';
  showArchived = !!ui.showArchived; lastExport = str(ui.lastExport);
  collapsed = new Set(Array.isArray(ui.collapsed) ? ui.collapsed : []); weekId = str(ui.weekId);
  day = today(); selected = null; habitDay = {}; undo = null; histOpen = false;
}
function saveUI() {
  try { localStorage.setItem(UIKEY, JSON.stringify({ page, scope, reviewScope, dataScope, aiLevelReview, aiLevelData, collapsed: [...collapsed], showArchived, lastExport, weekId })); } catch { /* 忽略 */ }
}
function persist() {
  stampChanges(); // 给这次保存中变化的记录打上修改 / 删除标记
  const json = JSON.stringify(db);
  try { localStorage.setItem(KEY, json); } catch { notify('本机存储已满：修改仍会同步到服务器，但离线时无法保存'); }
  if (json !== lastJson) { lastJson = json; markDirty(); } // 有变化 → 标记待同步并安排上传
}
function debouncePersist() { clearTimeout(noteTimer); noteTimer = setTimeout(persist, 400); }

/* ---------- 数据模型：校验 + v1→v2 迁移 ---------- */
function v1Bounds(scope, period) {
  if (scope === 'year' && /^\d{4}$/.test(period)) return { start: period + '-01-01', end: period + '-12-31' };
  if (scope === 'month' && /^\d{4}-\d{2}$/.test(period) && isDate(period + '-01')) return { start: period + '-01', end: monthEnd(period + '-01') };
  if (scope === 'week' && isDate(period)) return { start: period, end: addDays(period, 6) };
  if (scope === 'day' && isDate(period)) return { start: period, end: period };
  throw Error('目标周期格式不正确：' + period);
}
/* 把任意来源的数据整理成 v2 结构；结构性错误抛出异常，可选字段补默认值 */
function normalize(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('不是有效的数据文件');
  const ver = raw.version;
  if (ver !== 1 && ver !== 2) throw Error('不支持的数据版本 ' + ver);
  for (const k of ['nodes', 'habits', 'tasks']) if (!Array.isArray(raw[k])) throw Error('缺少 ' + k + ' 列表');
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  const out = seed(), ids = new Set();
  const takeId = (v, what) => {
    if (!ID.test(str(v))) throw Error(what + ' 的 id 格式不正确');
    if (ids.has(v)) throw Error('重复 id：' + v);
    ids.add(v); return v;
  };
  out.habits = raw.habits.map(h => {
    const o = {
      id: takeId(h.id, '习惯'), name: str(h.name), note: str(h.note), start: h.start, end: str(h.end),
      target: int(h.target), days: Array.isArray(h.days) ? [...new Set(h.days.map(Number))].filter(d => d >= 0 && d <= 6) : [],
      freq: h.freq === 'weekly' ? 'weekly' : 'days', perWeek: Math.min(7, h.perWeek ? int(h.perWeek, 1) : 3),
      duration: int(h.duration), unit: str(h.unit), color: str(h.color), archived: !!h.archived,
    };
    if (!isDate(o.start)) throw Error(`习惯「${o.name}」开始日期不正确`);
    if (o.end && !isDate(o.end)) throw Error(`习惯「${o.name}」结束日期不正确`);
    if (o.target < 1) throw Error(`习惯「${o.name}」目标天数不正确`);
    if (!o.days.length) o.days = [0, 1, 2, 3, 4, 5, 6];
    if (!HEX.test(o.color)) o.color = COLORS[0];
    return o;
  });
  out.tasks = raw.tasks.map(t => {
    const o = {
      id: takeId(t.id, '任务'), name: str(t.name), date: t.date, time: str(t.time), done: !!t.done, note: str(t.note),
      priority: ['high', 'normal', 'low'].includes(t.priority) ? t.priority : 'normal', goal: str(t.goal), duration: int(t.duration),
      doneAt: t.done && LOCAL_ISO.test(str(t.doneAt)) ? str(t.doneAt).slice(0, 16) : '', actual: int(t.actual), // doneAt：勾选完成的本地时刻；actual：实际用时（分钟）
    };
    if (!isDate(o.date)) throw Error(`任务「${o.name}」日期不正确`);
    if (!TIME.test(o.time)) o.time = '';
    return o;
  });
  out.weeks = (Array.isArray(raw.weeks) ? raw.weeks : []).map(w => {
    const o = { id: takeId(w.id, '周期'), name: str(w.name).trim(), start: w.start, end: w.end };
    if (!isDate(o.start) || !isDate(o.end) || o.start > o.end) throw Error(`周期「${o.name}」日期范围不正确`);
    if (!o.name) o.name = rangeText(o.start, o.end);
    return o;
  });
  out.nodes = raw.nodes.map(n => {
    const o = {
      id: takeId(n.id, '目标'), name: str(n.name), why: str(n.why), note: str(n.note), scope: n.scope,
      parent: n.parent ? str(n.parent) : null, color: str(n.color), type: n.type, progress: clamp(n.progress), link: str(n.link), start: n.start, end: n.end, week: str(n.week),
    };
    if (!SCOPES.includes(o.scope)) throw Error(`目标「${o.name}」层级不正确`);
    if (ver === 1) Object.assign(o, v1Bounds(o.scope, str(n.period)));
    if (!isDate(o.start) || !isDate(o.end) || o.start > o.end) throw Error(`目标「${o.name}」日期范围不正确`);
    if (!HEX.test(o.color)) o.color = COLORS[0];
    if (o.type === 'task') { // v1 的「关联单个任务」改为任务反向挂到目标
      const t = out.tasks.find(x => x.id === o.link);
      if (t && !t.goal) t.goal = o.id;
      o.type = 'group'; o.link = '';
    }
    if (!['group', 'manual', 'habit'].includes(o.type)) o.type = 'group';
    if (o.type === 'habit' && !out.habits.some(h => h.id === o.link)) { o.type = 'manual'; o.link = ''; }
    if (o.type !== 'habit') o.link = '';
    return o;
  });
  /* 旧版的「日级目标」节点改为任务：日期取开始日，挂到原上级目标；进度 100 视为已完成 */
  out.nodes.filter(n => n.scope === 'day').forEach(n => out.tasks.push({
    id: n.id, name: n.name, date: n.start, time: '', done: n.type === 'manual' && n.progress >= 100, note: [n.why, n.note].filter(Boolean).join(' / '),
    priority: 'normal', goal: n.parent || '', duration: 0,
  }));
  out.nodes = out.nodes.filter(n => n.scope !== 'day');
  /* 周度目标归属周期：没有有效周期的旧数据，按其日期范围补建周期（名称用「月.第几周」，可改名）；日期一律随周期 */
  out.nodes.filter(n => n.scope === 'week').forEach(n => {
    let w = out.weeks.find(x => x.id === n.week);
    if (!w) {
      w = out.weeks.find(x => x.start === n.start && x.end === n.end);
      if (!w) { w = { id: uid(), name: weekLabel(n.start), start: n.start, end: n.end }; out.weeks.push(w); }
      n.week = w.id;
    }
    n.start = w.start; n.end = w.end;
  });
  out.nodes.forEach(n => { if (n.scope !== 'week') n.week = ''; });
  const nodeIds = new Set(out.nodes.map(n => n.id));
  out.nodes.forEach(n => { if (n.parent && !nodeIds.has(n.parent)) n.parent = null; });
  for (const n of out.nodes) {
    const seen = new Set([n.id]); let p = n.parent;
    while (p) { if (seen.has(p)) throw Error('目标存在循环的上级关系'); seen.add(p); p = out.nodes.find(a => a.id === p)?.parent || null; }
  }
  out.tasks.forEach(t => { if (t.goal && !nodeIds.has(t.goal)) t.goal = ''; });
  const habitIds = new Set(out.habits.map(h => h.id));
  for (const [k, v] of Object.entries(obj(raw.logs))) {
    if (!v) continue;
    const i = k.indexOf('|'), hid = k.slice(0, i), d = k.slice(i + 1);
    if (!habitIds.has(hid) || !isDate(d)) continue;
    if (typeof v !== 'object') { out.logs[k] = true; continue; }
    const o = { q: Math.max(0, Number(v.q) || 0), n: str(v.n) }; // at：打卡时刻（ISO），用于早起 / 夜间类徽章
    if (typeof v.at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v.at)) o.at = v.at.slice(0, 16);
    out.logs[k] = o.q || o.n || o.at ? o : true;
  }
  for (const [k, v] of Object.entries(obj(raw.reviews))) {
    if (!/^(week|month|year)\|[\w-]{1,64}$/.test(k)) continue; // 周复盘以周期 id 为键，年 / 月以日历键
    const r = typeof v === 'string' ? { text: v } : obj(v), sn = obj(r.snapshot);
    const o = {
      text: str(r.text), savedAt: str(r.savedAt),
      snapshot: r.snapshot ? {
        goals: (Array.isArray(sn.goals) ? sn.goals : []).map(g => ({ id: str(g?.id), name: str(g?.name), progress: clamp(g?.progress) })),
        tasksDone: int(sn.tasksDone), tasksTotal: int(sn.tasksTotal), habitDone: int(sn.habitDone), habitDue: int(sn.habitDue),
      } : null,
    };
    const ai = aiNote(r.ai); if (ai) o.ai = ai;
    if (o.text || o.snapshot || o.ai) out.reviews[k] = o;
  }
  /* 旧版周复盘以周一日期为键；若已有从该日开始的周期，则归入该周期 */
  out.weeks.forEach(w => { const old = 'week|' + w.start, nk = 'week|' + w.id; if (out.reviews[old] && !out.reviews[nk]) { out.reviews[nk] = out.reviews[old]; delete out.reviews[old]; } });
  for (const [k, v] of Object.entries(obj(raw.dayNotes))) if (isDate(k) && str(v).trim()) out.dayNotes[k] = str(v);
  for (const [k, v] of Object.entries(obj(raw.daily))) {
    if (!isDate(k) || !v || typeof v !== 'object') continue;
    const o = {}, e = Number(v.energy), p = Number(v.phone);
    if (Number.isInteger(e) && e >= 1 && e <= 10) o.energy = e;
    if (v.phone !== null && v.phone !== undefined && v.phone !== '' && !isNaN(p) && p >= 0 && p <= 24) o.phone = Math.round(p * 10) / 10;
    if (Object.keys(o).length) out.daily[k] = o;
  }
  const cutoff = addDays(today(), -SNAP_DAYS), numMap = (m, f) => Object.fromEntries(Object.entries(obj(m)).filter(([id]) => ID.test(id)).map(([id, x]) => [id, f(x)]));
  for (const [k, v] of Object.entries(obj(raw.snapshots))) if (isDate(k) && k >= cutoff && v && typeof v === 'object') out.snapshots[k] = { xp: int(v.xp), lv: int(v.lv, 1), g: numMap(v.g, clamp), h: numMap(v.h, int) };
  for (const [k, v] of Object.entries(obj(raw.achievements))) if (BADGES.some(b => b.id === k) && isDate(v)) out.achievements[k] = v;
  for (const [k, v] of Object.entries(obj(raw.aiNotes))) { const ai = aiNote(v); if (ai && /^(week|month|year)\|[\w-]{1,64}$/.test(k)) out.aiNotes[k] = ai; }
  out.stats = { exports: int(obj(raw.stats).exports) };
  for (const f of ['m', 'd']) for (const [k, t] of Object.entries(obj(obj(raw.sync)[f]))) if (k.length <= 120 && Number.isFinite(t) && t > 0) out.sync[f][k] = Math.floor(t);
  return out;
}
/* AI 分析结果（只存文本、模型名与时间；绝不包含密钥） */
const aiNote = v => (v && typeof v === 'object' && str(v.text).trim()) ? { text: str(v.text).slice(0, 20000), model: str(v.model).slice(0, 80), at: str(v.at).slice(0, 16) } : null;
function loadDB() {
  const raw = localStorage.getItem(KEY);
  db = seed();
  if (raw) {
    try { db = normalize(JSON.parse(raw)); }
    catch (e) { try { localStorage.setItem(KEY + '-corrupt-' + Date.now(), raw); } catch { /* 忽略 */ } setTimeout(() => alert('本机副本无法解析（' + e.message + '），已另存为备份项；将从服务器重新获取数据。'), 0); }
  }
  lastJson = JSON.stringify(db); resetShadow();
}

/* ============================================================
   服务器账户、登录与同步（同步版）
   - 账户在服务器上：用户名 + 密码登录，服务器下发长期有效的 HttpOnly cookie。
   - 本机保留一份工作副本（localStorage），离线可用；联网后与服务器同步。
   - 同步单位是整份文档 + 版本号：服务器版本较新时拉取；本机有未同步修改时，
     按「每条记录取最后修改的一方，删除晚于修改则删除」合并后再上传。
   ============================================================ */
let server = { ai: null }; // 登录后由服务器返回：AI 是否可用、提供商、模型
const sync = { rev: 0, dirty: false, at: 0, status: 'idle', error: '', busy: false, again: false, timer: 0 };
let shadow = new Map(), lastJson = ''; // 上次保存时每条记录的 JSON、整份文档的 JSON

async function api(path, body, method) {
  let res;
  try { res = await fetch('api/' + path, { method: method || (body ? 'POST' : 'GET'), credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined }); }
  catch { throw Object.assign(Error('无法连接服务器'), { offline: true }); }
  let data = null; try { data = await res.json(); } catch { /* 非 JSON 响应 */ }
  if (!res.ok) throw Object.assign(Error(data?.message || `请求失败（HTTP ${res.status}）`), { status: res.status, data });
  return data;
}

/* ---------- 修改标记 ----------
   db.sync.m[键] = 最后修改时间，db.sync.d[键] = 删除时间；键为「集合前缀:记录键」。
   不在每个修改点打标记，而是每次保存时把当前数据与上次保存的影子逐条比对，所以不会漏。 */
const TRACKED = [['n', 'nodes', 1], ['w', 'weeks', 1], ['h', 'habits', 1], ['t', 'tasks', 1], ['l', 'logs'], ['r', 'reviews'], ['dn', 'dayNotes'], ['dd', 'daily'], ['ai', 'aiNotes']];
function syncRecords(doc) {
  const m = new Map();
  for (const [p, name, isArr] of TRACKED) { const c = doc[name] || (isArr ? [] : {}); if (isArr) for (const x of c) m.set(p + ':' + x.id, x); else for (const k of Object.keys(c)) m.set(p + ':' + k, c[k]); }
  return m;
}
function resetShadow() {
  shadow = new Map(); for (const [k, v] of syncRecords(db)) shadow.set(k, JSON.stringify(v));
  const cut = Date.now() - 400 * 864e5; for (const k of Object.keys(db.sync.d)) if (db.sync.d[k] < cut) delete db.sync.d[k]; // 删除标记保留 400 天
}
function stampChanges() {
  const s = db.sync, now = Date.now(), cur = new Map(), habitIds = new Set(db.habits.map(h => h.id));
  const bump = k => Math.max(now, (s.m[k] || 0) + 1, (s.d[k] || 0) + 1); // 新标记一定晚于这条记录已有的标记，即使本机时钟偏慢
  for (const [k, v] of syncRecords(db)) { const j = JSON.stringify(v); cur.set(k, j); if (shadow.get(k) !== j) { s.m[k] = bump(k); delete s.d[k]; } }
  for (const k of shadow.keys()) if (!cur.has(k)) { const t = bump(k); delete s.m[k]; if (!(k.startsWith('l:') && !habitIds.has(k.slice(2, k.indexOf('|'))))) s.d[k] = t; } // 习惯被删时，其打卡随习惯消失，不逐条留标记
  shadow = cur;
}
/* 合并两份文档。同一条记录：修改时间晚的一方胜出（相同则以服务器为准）；删除时间不早于最后修改 → 删除 */
function mergeDocs(local, remote) {
  const L = syncRecords(local), R = syncRecords(remote), lm = local.sync, rm = remote.sync, m = {}, d = {}, win = new Map();
  for (const k of new Set([...L.keys(), ...R.keys(), ...Object.keys(lm.d), ...Object.keys(rm.d)])) {
    const lt = L.has(k) ? (lm.m[k] || 0) : -1, rt = R.has(k) ? (rm.m[k] || 0) : -1, dt = Math.max(lm.d[k] || 0, rm.d[k] || 0), t = Math.max(lt, rt);
    if (t < 0 || (dt && dt >= t)) { if (dt) d[k] = dt; continue; }
    win.set(k, lt > rt ? L.get(k) : R.get(k)); if (t) m[k] = t;
  }
  const out = { ...remote, sync: { m, d } };
  for (const [p, name, isArr] of TRACKED) {
    if (isArr) { // 顺序以服务器为准，本机新增的排在后面
      const seen = new Set(), arr = [];
      for (const x of [...(remote[name] || []), ...(local[name] || [])]) { const k = p + ':' + x.id; if (win.has(k) && !seen.has(k)) { seen.add(k); arr.push(win.get(k)); } }
      out[name] = arr;
    } else { const o = {}; for (const key of new Set([...Object.keys(remote[name] || {}), ...Object.keys(local[name] || {})])) if (win.has(p + ':' + key)) o[key] = win.get(p + ':' + key); out[name] = o; }
  }
  out.snapshots = { ...local.snapshots }; for (const [k, v] of Object.entries(remote.snapshots)) if (!out.snapshots[k] || v.xp >= out.snapshots[k].xp) out.snapshots[k] = v; // 派生数据：同一天取经验值较高的一份
  out.achievements = { ...remote.achievements }; for (const [k, v] of Object.entries(local.achievements)) if (!out.achievements[k] || v < out.achievements[k]) out.achievements[k] = v;
  out.stats = { exports: Math.max(local.stats?.exports || 0, remote.stats?.exports || 0) };
  const merged = normalize(JSON.parse(JSON.stringify(out))); // 修复引用，例如任务指向了另一台设备已删除的目标
  const alive = syncRecords(merged); for (const k of Object.keys(merged.sync.m)) if (!alive.has(k)) delete merged.sync.m[k];
  return merged;
}
const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)) ? Object.fromEntries(Object.keys(x).sort().map(key => [key, x[key]])) : x); // 键排序后的 JSON，用于比较内容是否相同

/* ---------- 同步 ---------- */
function loadSyncMeta() {
  let m = null; try { m = JSON.parse(localStorage.getItem(SYNCKEY)); } catch { /* 忽略 */ }
  const hasData = db.nodes.length || db.habits.length || db.tasks.length || Object.keys(db.dayNotes).length || Object.keys(db.daily).length || Object.keys(db.reviews).length;
  Object.assign(sync, { rev: int(m?.rev), dirty: m ? !!m.dirty : !!hasData, at: int(m?.at), status: 'idle', error: '', busy: false, again: false }); // 同步记录丢失但本机有数据时，按「有未同步修改」处理，避免被服务器覆盖
}
const saveSyncMeta = () => { try { localStorage.setItem(SYNCKEY, JSON.stringify({ rev: sync.rev, dirty: sync.dirty, at: sync.at })); } catch { /* 忽略 */ } };
const syncText = () => sync.status === 'syncing' ? '同步中…' : sync.status === 'offline' ? `离线${sync.dirty ? ' · 有修改待同步' : ''}` : sync.status === 'error' ? '同步失败：' + sync.error : sync.dirty ? '有修改待同步' : sync.at ? '已同步 ' + stamp(new Date(sync.at)).slice(11) : '尚未同步';
function setSync(status, error = '') { sync.status = status; sync.error = error; if (!db) return; const f = $('#foot'); if (f) f.innerHTML = footer(); const s = $('#syncinfo'); if (s) s.textContent = syncText(); }
function markDirty() { sync.dirty = true; saveSyncMeta(); schedulePush(); }
function schedulePush(ms = 1500) { clearTimeout(sync.timer); sync.timer = setTimeout(syncNow, ms); }
/* 表单打开或正在输入时不替换数据：表单里持有旧对象的引用，输入框会丢失焦点 */
const uiBusy = () => !!$('#dlg')?.open || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
/* 把服务器文档并入本机：没有未同步修改时直接采用，有则合并 */
function incorporate(doc, rev) {
  const remote = normalize(doc);
  if (sync.dirty) { db = mergeDocs(db, remote); sync.dirty = stable(db) !== stable(remote); } else db = remote;
  sync.rev = rev; lastJson = JSON.stringify(db);
  try { localStorage.setItem(KEY, lastJson); } catch { /* 忽略 */ }
  resetShadow(); undo = null; invalidateStats();
  checkBadges(); takeSnapshot(); persist(); // 与登录时相同的收尾；数据一致时不会产生新的修改
  lastLevel = stats().level.level; render();
}
async function syncNow() {
  if (!currentUser || !db) return;
  if (sync.busy) { sync.again = true; return; }
  const user = currentUser.id, same = () => currentUser?.id === user;
  sync.busy = true; clearTimeout(sync.timer); setSync('syncing');
  try {
    const r = await api('data?rev=' + sync.rev);
    if (!same()) return;
    if (r.doc) { if (uiBusy()) { sync.again = true; setSync('idle'); return; } incorporate(r.doc, r.rev); }
    else if (!r.unchanged) { sync.rev = r.rev; sync.dirty = true; } // 服务器上还没有这份数据：上传本机的
    for (let i = 0; i < 4 && sync.dirty; i++) {
      const sent = lastJson;
      try { const p = await api('data', `{"baseRev":${sync.rev},"doc":${sent}}`, 'PUT'); if (!same()) return; sync.rev = p.rev; if (lastJson === sent) sync.dirty = false; }
      catch (e) { if (e.status !== 409 || !same()) throw e; if (uiBusy()) break; incorporate(e.data.doc, e.data.rev); } // 服务器已有更新的版本：合并后重试
    }
    if (sync.dirty) sync.again = true;
    sync.at = Date.now(); setSync('idle');
  } catch (e) {
    if (!same()) return;
    if (e.status === 401) { lockApp('login', '登录已过期，请重新登录'); return; }
    setSync(e.offline ? 'offline' : 'error', e.message);
  } finally {
    sync.busy = false;
    if (same()) { saveSyncMeta(); if (sync.again) { sync.again = false; schedulePush(3000); } }
  }
}

/* ---------- 登录 / 退出 ---------- */
const cachedUser = () => { try { const u = JSON.parse(localStorage.getItem(USERKEY)); return u && u.id && u.name ? u : null; } catch { return null; } };
function startSession(u) { try { localStorage.setItem(USERKEY, JSON.stringify({ id: u.id, name: u.name })); } catch { /* 忽略 */ } enterApp(u); return syncNow(); }
async function login(name, password) { const r = await api('login', { name, password }); server.ai = r.ai; await startSession(r.user); }
async function register(name, password, code) { const r = await api('register', { name, password, code }); server.ai = r.ai; await startSession(r.user); }
async function logout() {
  if (sync.busy) await new Promise(r => setTimeout(r, 1500));
  await syncNow(); // 退出前尽量把修改推上去
  if (!db) return;
  if (sync.dirty && !confirm('有修改还没有同步到服务器（可能处于离线状态）。现在退出会丢失这些修改，确定退出吗？')) return;
  try { await api('logout', {}); } catch { /* 离线时无法通知服务器，本机副本仍会清除 */ }
  for (const k of [KEY, UIKEY, SYNCKEY, USERKEY]) localStorage.removeItem(k);
  lockApp('login');
}
function enterApp(u) {
  currentUser = { id: u.id, name: u.name };
  KEY = 'lifetree-v2:' + u.id; UIKEY = 'lifetree-ui:' + u.id; SYNCKEY = 'lifetree-sync:' + u.id;
  statsCache = null; for (const k of Object.keys(aiState)) delete aiState[k];
  loadDB(); loadSyncMeta(); applyUI();
  const h = location.hash.slice(1); if (PAGES.some(p => p.id === h)) page = h; else history.replaceState(null, '', '#' + page);
  checkBadges(); takeSnapshot(); persist(); // 记录今日快照、补发徽章
  lastLevel = stats().level.level;
  const box = $('#login'); if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
  document.body.classList.remove('locked');
  render();
}
function lockApp(view, msg) {
  currentUser = null; db = null; clearTimeout(sync.timer);
  document.body.classList.add('locked');
  renderLogin(view || 'login', msg);
}
/* 登录页（全屏覆盖层；有自己的事件绑定，不走全局 data-act） */
function renderLogin(view = 'login', msg = '') {
  const box = $('#login'); if (!box) return;
  box.classList.remove('hidden');
  const last = cachedUser()?.name || '';
  const inp = (name, title, v, type, extra = '') => `<div class="f"><label>${title}</label><input name="${name}" type="${type}" value="${esc(v)}" required ${extra}></div>`;
  const body = view === 'create'
    ? `<h2>创建账户</h2><p class="tip">这台服务器还没有账户。只需用户名和密码，密码没有复杂度要求；但服务器在公网上，建议用一句较长的口令。<br>注册码在服务器的启动日志和 <code>server/data/setup-code.txt</code> 里，只用这一次。</p><form id="lf">${inp('name', '用户名', '', 'text', 'autocomplete="username" maxlength="24" autofocus')}${inp('pw', '密码', '', 'password', 'autocomplete="new-password"')}${inp('pw2', '确认密码', '', 'password', 'autocomplete="new-password"')}${inp('code', '注册码', '', 'text', 'autocomplete="off" placeholder="XXXX-XXXX" style="text-transform:uppercase"')}<div class="err" id="lerr">${esc(msg)}</div><button class="primary" type="submit">创建账户并登录</button></form>`
    : `<h2>登录</h2><form id="lf">${inp('name', '用户名', last, 'text', `autocomplete="username" ${last ? '' : 'autofocus'}`)}${inp('pw', '密码', '', 'password', `autocomplete="current-password" ${last ? 'autofocus' : ''}`)}<div class="err" id="lerr">${esc(msg)}</div><button class="primary" type="submit">登录</button></form><details class="hist" style="margin-top:14px"><summary class="muted">忘记密码？</summary><p class="tip">在服务器上运行 <code>node server.mjs passwd 用户名</code> 重设密码，然后重启服务。</p></details>`;
  box.innerHTML = `<div class="login-card"><div class="login-brand"><div class="ey">PERSONAL GROWTH SYSTEM</div><h1>✳ LifeTree OS</h1><small>规划 · 行动 · 成长</small></div>${body}<p class="tip" style="margin-top:18px">登录后在此浏览器保持 365 天。数据保存在你的服务器上并在设备间同步；本机保留一份副本，离线也能用。</p></div>`;
  const form = box.querySelector('#lf'), err = m => { const e = box.querySelector('#lerr'); if (e) e.textContent = m; };
  form.onsubmit = async e => {
    e.preventDefault(); const v = Object.fromEntries(new FormData(form)), sub = form.querySelector('[type=submit]'); if (sub) sub.disabled = true; err('');
    try { if (view === 'create') { if (v.pw !== v.pw2) throw Error('两次输入的密码不一致'); await register(v.name, v.pw, v.code); } else await login(v.name, v.pw); }
    catch (e2) { err(e2.message); if (sub) sub.disabled = false; }
  };
}
/* 侧栏账户条 + 设置页账户面板 */
const accountChip = () => `<div class="acct"><span>👤</span><b title="${esc(currentUser?.name || '')}">${esc(currentUser?.name || '')}</b>${btn('退出', 'logout', 'class="mini" title="退出登录并清除本浏览器里的副本"')}</div>`;
function accountPanel() {
  return `<div class="panel"><h3>账户与同步</h3><p class="tip">当前账户：<b>${esc(currentUser.name)}</b> · 同步状态：<span id="syncinfo">${esc(syncText())}</span> · 服务器版本 ${sync.rev}</p>
<div class="row">${btn('立即同步', 'syncnow', 'class="primary"')}${btn('修改密码', 'pwchange')}${btn('退出登录', 'logout')}</div>
<p class="tip">数据保存在你的服务器上，本浏览器保留一份副本用于离线。修改后约 1.5 秒自动上传；打开页面、切回标签页时以及每分钟会检查服务器上的更新。两台设备离线时改了同一条记录，以后修改的为准。<br>修改密码会让其他设备全部退出。退出登录会清除本浏览器里的副本。忘记密码：在服务器上运行 <code>node server.mjs passwd 用户名</code>。</p></div>`;
}
function changePasswordForm() {
  modal('修改密码', field('cur', '当前密码', '', 'password', true, 'autocomplete="current-password"') + field('nw', '新密码', '', 'password', true, 'autocomplete="new-password"') + field('nw2', '确认新密码', '', 'password', true, 'autocomplete="new-password"'), f => {
    const v = Object.fromEntries(f); if (v.nw !== v.nw2) { alert('两次输入的新密码不一致'); return false; }
    api('password', { current: v.cur, next: v.nw }).then(() => { $('#dlg').close(); notify('密码已修改，其他设备需要重新登录'); }).catch(e => alert(e.message)); return false;
  });
}

/* ---------- 领域逻辑：习惯 ---------- */
const logKey = (hid, d) => hid + '|' + d;
const logged = (hid, d) => !!db.logs[logKey(hid, d)];
const habitActive = (h, d) => d >= h.start && (!h.end || d <= h.end);
const due = (h, d) => habitActive(h, d) && (h.freq === 'weekly' || h.days.includes(parse(d).getDay()));
const logsFor = h => Object.keys(db.logs).filter(k => k.startsWith(h.id + '|') && db.logs[k]).map(k => k.slice(h.id.length + 1)).filter(d => habitActive(h, d)).sort();
const count = h => logsFor(h).length;
function weekCount(h, d) { const m = monday(d); let n = 0; for (let i = 0; i < 7; i++) if (logged(h.id, addDays(m, i))) n++; return n; }
function streak(h) {
  const t = today();
  if (h.freq === 'weekly') {
    let m = monday(t), n = 0;
    if (weekCount(h, m) < h.perWeek) m = addDays(m, -7);
    for (let i = 0; i < 600 && addDays(m, 6) >= h.start; i++, m = addDays(m, -7)) { if (weekCount(h, m) >= h.perWeek) n++; else break; }
    return n;
  }
  let d = h.end && h.end < t ? h.end : t, n = 0;
  if (due(h, d) && !logged(h.id, d)) d = addDays(d, -1);
  for (let i = 0; i < 4000 && d >= h.start; i++, d = addDays(d, -1)) { if (!due(h, d)) continue; if (!logged(h.id, d)) break; n++; }
  return n;
}
/* 周期内应打卡 / 已打卡（只算到今天） */
function dueStats(h, r) {
  const t = today(), end = [r.end, t, h.end || '9999-12-31'].sort()[0], start = r.start > h.start ? r.start : h.start;
  if (start > end) return { due: 0, done: 0 };
  let dueN = 0, done = 0;
  if (h.freq === 'weekly') {
    const weeks = new Map();
    for (let d = start; d <= end; d = addDays(d, 1)) { const m = monday(d); weeks.set(m, (weeks.get(m) || 0) + (logged(h.id, d) ? 1 : 0)); }
    for (const n of weeks.values()) { dueN += h.perWeek; done += Math.min(h.perWeek, n); }
  } else {
    for (let d = start; d <= end; d = addDays(d, 1)) if (due(h, d)) { dueN++; if (logged(h.id, d)) done++; }
  }
  return { due: dueN, done };
}

/* ---------- 领域逻辑：目标 ---------- */
const kidsOf = id => db.nodes.filter(x => x.parent === id);
const tasksOf = id => db.tasks.filter(t => t.goal === id);
function progress(n, seen = new Set()) {
  if (seen.has(n.id)) return 0;
  seen.add(n.id);
  if (n.type === 'habit') { const h = db.habits.find(x => x.id === n.link); return h ? pct(count(h), h.target) : 0; }
  if (n.type === 'manual') return clamp(n.progress);
  const parts = kidsOf(n.id).map(x => progress(x, seen));
  tasksOf(n.id).forEach(t => parts.push(t.done ? 100 : 0));
  return parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) : clamp(n.progress);
}
function descendants(id) {
  const ids = new Set([id]); let grew = true;
  while (grew) { grew = false; db.nodes.forEach(x => { if (ids.has(x.parent) && !ids.has(x.id)) { ids.add(x.id); grew = true; } }); }
  ids.delete(id); return ids;
}
function orphanHint(n) {
  if (n.type !== 'group' || n.progress > 0) return '';
  if (kidsOf(n.id).length || tasksOf(n.id).length) return '';
  return RANK[n.scope] <= 1 ? '待拆解' : '无行动';
}

/* ---------- 领域逻辑：自定义周期 ---------- */
const weeksSorted = () => [...db.weeks].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
const weekById = id => db.weeks.find(w => w.id === id) || null;
/* 包含某一天的周期；多个重叠时取开始最晚的 */
const weekOf = d => db.weeks.filter(w => inRange(d, w)).sort((a, b) => b.start.localeCompare(a.start))[0] || null;
/* 周度 / 每日视图当前周期：优先记住的 weekId，其次包含 day 的周期，再次 day 之前最近的一个 */
function currentWeek() {
  let w = weekById(weekId) || weekOf(day);
  if (!w && db.weeks.length) { const list = weeksSorted(); w = list.filter(x => x.start <= day).pop() || list[0]; }
  if (w && w.id !== weekId) weekId = w.id;
  return w;
}
function setWeek(w) { if (!w) return; weekId = w.id; if (!inRange(day, w)) day = inRange(today(), w) ? today() : w.start; selected = null; saveUI(); }
const weekGoals = w => (w ? db.nodes.filter(n => n.scope === 'week' && n.week === w.id) : []);
const syncWeekDates = w => db.nodes.forEach(n => { if (n.week === w.id) { n.start = w.start; n.end = w.end; } });
function adjacentWeek(w, dir) { const list = weeksSorted(), i = list.findIndex(x => x.id === w?.id); return i < 0 ? null : list[i + dir] || null; }
const weekTitle = w => `${w.name} · ${rangeText(w.start, w.end)}`;
const weekDays = w => { const n = Math.min(31, Math.round((parse(w.end) - parse(w.start)) / 864e5) + 1); return Array.from({ length: n }, (_, i) => addDays(w.start, i)); };

/* ---------- 领域逻辑：统计与徽章 ---------- */
const actionsOn = d => db.habits.filter(h => logged(h.id, d)).length + db.tasks.filter(t => t.date === d && t.done).length;
const PRI = { high: 0, normal: 1, low: 2 };
function dayItems(d) {
  const tasks = db.tasks.filter(t => t.date === d).sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99') || PRI[a.priority] - PRI[b.priority]);
  const habits = db.habits.filter(h => due(h, d));
  const done = tasks.filter(t => t.done).length + habits.filter(h => logged(h.id, d)).length;
  return { tasks, habits, total: tasks.length + habits.length, done };
}
function monthStats(d) {
  const b = bounds('month', d), t = today(); let items = 0, done = 0, days = 0, full = 0;
  for (let x = b.start; x <= b.end && x <= t; x = addDays(x, 1)) {
    const s = dayItems(x); items += s.total; done += s.done;
    if (s.total) { days++; if (s.done === s.total) full++; }
  }
  return { items, done, days, full, pct: pct(done, items) };
}
/* ---------- 成长系统：统计 → 经验值 → 等级 / 阶段 → 徽章 ----------
   所有数值都由记录推导（撤销打卡会相应扣回），每次渲染只算一遍（stats 缓存，save() 时失效）。 */
const XP_RULES = [
  ['习惯打卡', '+10 / 次'], ['连续打卡加成', '从第 2 个连续计划日起每天 +1，上限 +10'], ['每周 N 次习惯达标', '+10 / 周'],
  ['完成任务', '+5；高优先级 +3；每 30 分钟时长 +1（上限 +6）'], ['完整的一天', '当天 ≥3 项行动且全部完成 +15'], ['每日记录', '今日策略 / 精力 / 手机任一 +2 / 天'],
  ['目标达成 100%', '周度 +30 · 月度 +80 · 年度 +300'], ['保存复盘（含文字）', '周 +20 · 月 +50 · 年 +120'], ['规划', '每创建一个周期 +5'],
];
let statsCache = null;
const invalidateStats = () => { statsCache = null; };
function stats() {
  if (statsCache) return statsCache;
  const t = today(), xp = { habits: 0, streaks: 0, tasks: 0, fullDays: 0, notes: 0, goals: 0, reviews: 0, planning: 0 };
  const perDay = new Map(), addDay = (d, v) => perDay.set(d, (perDay.get(d) || 0) + v);
  let bestStreak = 0, maxCount = 0, early = 0, late = 0, weeklyHits = 0;
  for (const h of db.habits) {
    const end = h.end && h.end < t ? h.end : t; let run = 0, c = 0;
    if (h.freq === 'weekly') {
      for (let m = monday(h.start); m <= end; m = addDays(m, 7)) { const n = weekCount(h, m); if (n >= h.perWeek) { weeklyHits++; xp.streaks += 10; addDay(addDays(m, 6) > end ? end : addDays(m, 6), 10); run++; bestStreak = Math.max(bestStreak, run); } else run = 0; }
      for (let d = h.start; d <= end; d = addDays(d, 1)) if (logged(h.id, d)) { c++; xp.habits += 10; addDay(d, 10); }
    } else {
      for (let d = h.start; d <= end; d = addDays(d, 1)) {
        if (!due(h, d)) continue;
        if (logged(h.id, d)) { c++; run++; const bonus = Math.min(run - 1, 10); xp.habits += 10; xp.streaks += bonus; addDay(d, 10 + bonus); bestStreak = Math.max(bestStreak, run); } else run = 0;
      }
    }
    maxCount = Math.max(maxCount, c);
  }
  for (const v of Object.values(db.logs)) { const at = v && typeof v === 'object' && typeof v.at === 'string' ? +v.at.slice(11, 13) : NaN; if (at >= 0 && at < 8) early++; if (at >= 22) late++; }
  let tasksDone = 0, highDone = 0;
  for (const x of db.tasks) if (x.done) { tasksDone++; if (x.priority === 'high') highDone++; const v = 5 + (x.priority === 'high' ? 3 : 0) + Math.min(6, Math.floor((x.duration || 0) / 30)); xp.tasks += v; addDay(x.date, v); }
  /* 完整的一天 / 活跃天：只看有记录的日期 */
  const activeDays = new Set([...perDay.keys()]), fullDaysList = [];
  for (const d of activeDays) { const s = dayItems(d); if (s.total >= 3 && s.done === s.total) { fullDaysList.push(d); xp.fullDays += 15; addDay(d, 15); } }
  const recDays = new Set(Object.keys(db.daily)); for (const [d, v] of Object.entries(db.dayNotes)) if (v.trim()) recDays.add(d); // 每日记录：策略 / 精力 / 手机任一
  for (const d of recDays) { xp.notes += 2; addDay(d, 2); activeDays.add(d); }
  const done100 = { week: 0, month: 0, year: 0 }, reward = { week: 30, month: 80, year: 300 };
  for (const n of db.nodes) if (progress(n) >= 100 && (kidsOf(n.id).length || tasksOf(n.id).length || n.type !== 'group')) { done100[n.scope]++; xp.goals += reward[n.scope]; }
  const reviewsN = { week: 0, month: 0, year: 0 }, rr = { week: 20, month: 50, year: 120 };
  for (const [k, r] of Object.entries(db.reviews)) if (r.text && r.text.trim()) { const s = k.slice(0, k.indexOf('|')); if (reviewsN[s] !== undefined) { reviewsN[s]++; xp.reviews += rr[s]; } }
  xp.planning = db.weeks.length * 5;
  const total = Object.values(xp).reduce((a, b) => a + b, 0);
  /* 活跃连续天数：今天没动也不算断（从昨天起算） */
  let active = 0; { let d = t; if (!activeDays.has(d)) d = addDays(d, -1); while (activeDays.has(d) && active < 5000) { active++; d = addDays(d, -1); } }
  const chain = db.tasks.some(x => { const w = x.goal && db.nodes.find(n => n.id === x.goal); const m = w && w.scope === 'week' && db.nodes.find(n => n.id === w.parent); const y = m && m.scope === 'month' && db.nodes.find(n => n.id === m.parent); return !!(y && y.scope === 'year'); });
  const fullPeriods = db.weeks.filter(w => w.end <= t && weekDays(w).every(d => { const s = dayItems(d); return s.total && s.done === s.total; })).length;
  const weekendFull = fullDaysList.filter(d => parse(d).getDay() % 6 === 0).length;
  return (statsCache = { xp, total, perDay, level: levelInfo(total), bestStreak, maxCount, early, late, weeklyHits, tasksDone, highDone, fullDays: fullDaysList.length, activeDays: activeDays.size, active, done100, reviewsN, chain, fullPeriods, weekendFull, totalLogs: Object.values(db.logs).filter(Boolean).length });
}
const xp = () => stats().total;
/* 等级：升到下一级所需 XP = 100 + (当前等级 - 1) × 50，越往后越慢；阶段称号呼应「生命树」 */
const STAGES = [[1, '种子', '🌰'], [3, '萌芽', '🌱'], [6, '幼苗', '🌿'], [10, '小树', '🪴'], [15, '成树', '🌳'], [20, '大树', '🌲'], [30, '古树', '🏔'], [40, '生命之树', '✨']];
const needFor = l => 100 + (l - 1) * 50;
function levelInfo(total) {
  let level = 1, rest = total;
  while (rest >= needFor(level) && level < 99) { rest -= needFor(level); level++; }
  const si = STAGES.reduce((a, s, i) => (level >= s[0] ? i : a), 0), stage = STAGES[si], next = STAGES[si + 1];
  return { level, into: rest, need: needFor(level), pct: pct(rest, needFor(level)), stage: stage[1], icon: stage[2], stageIndex: si, nextStage: next ? { level: next[0], name: next[1], icon: next[2] } : null };
}
const level = total => levelInfo(total).level;
/* 徽章：按组分级；metric 达到 need 即获得；hidden 的在获得前只显示「？」 */
const BG = { start: '起步', habit: '习惯积累', streak: '连续打卡', task: '任务执行', day: '完整的一天', goal: '目标达成', review: '复盘', plan: '规划', active: '持续活跃', level: '等级', hidden: '隐藏' };
const BADGES = [
  { id: 'first', g: 'start', icon: '✦', name: '初次行动', desc: '完成第一次打卡或任务', need: 1, metric: s => (s.totalLogs || s.tasksDone ? 1 : 0) },
  { id: 'h7', g: 'habit', icon: '7', name: '七日积累', desc: '任一习惯累计 7 天', need: 7, metric: s => s.maxCount },
  { id: 'h21', g: 'habit', icon: '21', name: '习惯萌芽', desc: '任一习惯累计 21 天', need: 21, metric: s => s.maxCount },
  { id: 'h50', g: 'habit', icon: '50', name: '五十日', desc: '任一习惯累计 50 天', need: 50, metric: s => s.maxCount },
  { id: 'h100', g: 'habit', icon: '100', name: '百日修行', desc: '任一习惯累计 100 天', need: 100, metric: s => s.maxCount },
  { id: 'h365', g: 'habit', icon: '365', name: '一年之约', desc: '任一习惯累计 365 天', need: 365, metric: s => s.maxCount },
  { id: 's3', g: 'streak', icon: '⚡', name: '三日连击', desc: '连续 3 个计划日打卡', need: 3, metric: s => s.bestStreak },
  { id: 's7', g: 'streak', icon: '🔥', name: '连续七日', desc: '连续 7 个计划日打卡', need: 7, metric: s => s.bestStreak },
  { id: 's14', g: 'streak', icon: '🔥', name: '两周不断', desc: '连续 14 个计划日打卡', need: 14, metric: s => s.bestStreak },
  { id: 's30', g: 'streak', icon: '☄', name: '连续三十日', desc: '连续 30 个计划日打卡', need: 30, metric: s => s.bestStreak },
  { id: 's100', g: 'streak', icon: '💫', name: '百日连击', desc: '连续 100 个计划日打卡', need: 100, metric: s => s.bestStreak },
  { id: 't10', g: 'task', icon: '▢', name: '任务新手', desc: '完成 10 项任务', need: 10, metric: s => s.tasksDone },
  { id: 't50', g: 'task', icon: '▣', name: '执行者', desc: '完成 50 项任务', need: 50, metric: s => s.tasksDone },
  { id: 't200', g: 'task', icon: '◆', name: '任务大师', desc: '完成 200 项任务', need: 200, metric: s => s.tasksDone },
  { id: 't500', g: 'task', icon: '♛', name: '千锤百炼', desc: '完成 500 项任务', need: 500, metric: s => s.tasksDone },
  { id: 'hi20', g: 'task', icon: '!', name: '要事优先', desc: '完成 20 项高优先级任务', need: 20, metric: s => s.highDone },
  { id: 'full', g: 'day', icon: '☀', name: '完整的一天', desc: '一天内 3 项以上行动全部完成', need: 1, metric: s => s.fullDays },
  { id: 'full7', g: 'day', icon: '☀', name: '七个完整日', desc: '累计 7 个完整的一天', need: 7, metric: s => s.fullDays },
  { id: 'full30', g: 'day', icon: '🌞', name: '三十个完整日', desc: '累计 30 个完整的一天', need: 30, metric: s => s.fullDays },
  { id: 'week', g: 'goal', icon: '◎', name: '周目标达成', desc: '1 个周度目标进度 100%', need: 1, metric: s => s.done100.week },
  { id: 'week10', g: 'goal', icon: '◎', name: '十周有成', desc: '10 个周度目标进度 100%', need: 10, metric: s => s.done100.week },
  { id: 'week30', g: 'goal', icon: '◉', name: '三十周有成', desc: '30 个周度目标进度 100%', need: 30, metric: s => s.done100.week },
  { id: 'month', g: 'goal', icon: '◈', name: '月目标达成', desc: '1 个月度目标进度 100%', need: 1, metric: s => s.done100.month },
  { id: 'month6', g: 'goal', icon: '◈', name: '半年之功', desc: '6 个月度目标进度 100%', need: 6, metric: s => s.done100.month },
  { id: 'year', g: 'goal', icon: '★', name: '年度目标达成', desc: '1 个年度目标进度 100%', need: 1, metric: s => s.done100.year },
  { id: 'review', g: 'review', icon: '✎', name: '首次复盘', desc: '写下第一篇复盘反思', need: 1, metric: s => s.reviewsN.week + s.reviewsN.month + s.reviewsN.year },
  { id: 'rw4', g: 'review', icon: '✎', name: '四周回望', desc: '写下 4 篇周复盘', need: 4, metric: s => s.reviewsN.week },
  { id: 'rw12', g: 'review', icon: '✒', name: '十二周回望', desc: '写下 12 篇周复盘', need: 12, metric: s => s.reviewsN.week },
  { id: 'rm3', g: 'review', icon: '✒', name: '季度沉思', desc: '写下 3 篇月复盘', need: 3, metric: s => s.reviewsN.month },
  { id: 'ry1', g: 'review', icon: '📜', name: '年度回望', desc: '写下 1 篇年复盘', need: 1, metric: s => s.reviewsN.year },
  { id: 'plan1', g: 'plan', icon: '▤', name: '第一个周期', desc: '创建第一个自定义周期', need: 1, metric: () => db.weeks.length },
  { id: 'plan10', g: 'plan', icon: '▤', name: '十个周期', desc: '创建 10 个周期', need: 10, metric: () => db.weeks.length },
  { id: 'chain', g: 'plan', icon: '⛓', name: '完整拆解链', desc: '一条任务向上连到周、月、年目标', need: 1, metric: s => (s.chain ? 1 : 0) },
  { id: 'a7', g: 'active', icon: '◐', name: '活跃一周', desc: '连续 7 天有行动记录', need: 7, metric: s => s.active },
  { id: 'a30', g: 'active', icon: '◑', name: '活跃一月', desc: '连续 30 天有行动记录', need: 30, metric: s => s.active },
  { id: 'a100', g: 'active', icon: '●', name: '活跃百日', desc: '连续 100 天有行动记录', need: 100, metric: s => s.active },
  { id: 'lv5', g: 'level', icon: '🌱', name: '破土', desc: '达到 Lv.5', need: 5, metric: s => s.level.level },
  { id: 'lv10', g: 'level', icon: '🌿', name: '抽枝', desc: '达到 Lv.10', need: 10, metric: s => s.level.level },
  { id: 'lv20', g: 'level', icon: '🌳', name: '成荫', desc: '达到 Lv.20', need: 20, metric: s => s.level.level },
  { id: 'lv30', g: 'level', icon: '🌲', name: '参天', desc: '达到 Lv.30', need: 30, metric: s => s.level.level },
  { id: 'early', g: 'hidden', icon: '🌅', name: '早起鸟', desc: '10 次在 8 点前打卡', need: 10, metric: s => s.early, hidden: true },
  { id: 'late', g: 'hidden', icon: '🌙', name: '夜读人', desc: '10 次在 22 点后打卡', need: 10, metric: s => s.late, hidden: true },
  { id: 'weekend', g: 'hidden', icon: '🏖', name: '周末战士', desc: '10 个周末日做到完整的一天', need: 10, metric: s => s.weekendFull, hidden: true },
  { id: 'perfect', g: 'hidden', icon: '💎', name: '全勤周期', desc: '一个已结束的周期里每天都完整完成', need: 1, metric: s => s.fullPeriods, hidden: true },
  { id: 'backup', g: 'hidden', icon: '🛡', name: '备份达人', desc: '导出备份 3 次', need: 3, metric: () => db.stats.exports || 0, hidden: true },
];
const badgeState = b => { const cur = b.metric(stats()), at = db.achievements[b.id]; return { cur, at, earned: !!at, pct: pct(Math.min(cur, b.need), b.need) }; };
function checkBadges() {
  const fresh = []; invalidateStats();
  for (const b of BADGES) if (!db.achievements[b.id] && b.metric(stats()) >= b.need) { db.achievements[b.id] = today(); fresh.push(b); }
  return fresh;
}
/* 今日挑战：把今天能拿到的 XP 用清单呈现（全部由记录推导） */
function dailyQuests(d = today()) {
  const s = dayItems(d), hDone = s.habits.filter(h => logged(h.id, d)).length, tDone = s.tasks.filter(t => t.done).length, st = stats();
  return [
    { name: '打卡今天的全部习惯', cur: hDone, need: s.habits.length, xp: `+${s.habits.length * 10}`, done: s.habits.length > 0 && hDone === s.habits.length, na: !s.habits.length },
    { name: '完成今天的全部任务', cur: tDone, need: s.tasks.length, xp: `+${s.tasks.length * 5}起`, done: s.tasks.length > 0 && tDone === s.tasks.length, na: !s.tasks.length },
    { name: '完整的一天（≥3 项全部完成）', cur: s.done, need: Math.max(3, s.total), xp: '+15', done: s.total >= 3 && s.done === s.total },
    { name: '填写每日记录（策略 / 精力 / 手机）', cur: hasRecord(d) ? 1 : 0, need: 1, xp: '+2', done: hasRecord(d) },
    { name: `保持活跃连续 ${st.active + (st.perDay.has(d) ? 0 : 1)} 天`, cur: st.perDay.has(d) ? 1 : 0, need: 1, xp: '🔥', done: st.perDay.has(d) },
  ];
}
const hasRecord = d => !!(db.dayNotes[d]?.trim() || db.daily[d]);
const dailyOf = d => db.daily[d] || {};
function setDaily(d, patch) {
  const o = { ...dailyOf(d), ...patch };
  for (const k of Object.keys(o)) if (o[k] === null || o[k] === undefined || o[k] === '') delete o[k];
  if (Object.keys(o).length) db.daily[d] = o; else delete db.daily[d];
}
const energyText = e => e >= 9 ? '充沛' : e >= 7 ? '良好' : e >= 4 ? '一般' : '低落';
/* 每日快照：记录当天结束时的 XP、等级、当天有效目标的进度、未归档习惯的累计；只保留 SNAP_DAYS 天 */
function takeSnapshot() {
  const t = today(), s = stats(), g = {}, h = {};
  for (const n of db.nodes) if (inRange(t, n)) g[n.id] = progress(n);
  for (const x of db.habits) if (!x.archived) h[x.id] = count(x);
  db.snapshots[t] = { xp: s.total, lv: s.level.level, g, h };
  const cutoff = addDays(t, -SNAP_DAYS);
  for (const k of Object.keys(db.snapshots)) if (k < cutoff) delete db.snapshots[k];
}
/* 某日及之前最近的一份快照 */
function snapshotAt(d) { const keys = Object.keys(db.snapshots).filter(k => k <= d).sort(); return keys.length ? db.snapshots[keys[keys.length - 1]] : null; }

/* ---------- 视图：通用片段 ---------- */
const bar = (v, c = '#82cdb5') => `<div class="bar"><i style="width:${Math.max(0, Math.min(100, v))}%;background:${c}"></i></div>`;
const metric = (n, v) => `<div class="metric"><small>${n}</small><b>${v}</b></div>`;
const btn = (text, act, extra = '') => `<button type="button" data-act="${act}" ${extra}>${text}</button>`;
function header(ey, title, sub = '') {
  const s = stats(), l = s.level;
  return `<div class="row between"><div><div class="ey">${ey}</div><h2>${title}</h2><small>${sub}</small></div><button type="button" class="xpbox" data-act="nav" data-value="growth" title="查看成长仪表盘"><div style="color:var(--gold)">${l.icon} Lv.${l.level} ${l.stage} · ${s.total} XP${s.active ? ` · 🔥${s.active}` : ''}</div>${bar(l.pct, '#ebc58e')}<small class="muted">${l.into}/${l.need} · 距 Lv.${l.level + 1} 还需 ${l.need - l.into}</small></button></div>`;
}
/* 侧栏阶段卡：生命树当前阶段 + 等级进度 + 活跃连续天数 */
function stageCard() {
  const s = stats(), l = s.level;
  return `<button type="button" class="stage" data-act="nav" data-value="growth" title="查看成长仪表盘"><span class="stage-icon">${l.icon}</span><div style="flex:1;min-width:0"><b>Lv.${l.level} · ${l.stage}</b><small>${s.total} XP${s.active ? ` · 🔥${s.active} 天` : ''}</small>${bar(l.pct, '#ebc58e')}</div></button>`;
}
const datebar = () => `<div class="row">${btn('‹', 'prev')}<input type="date" id="date" value="${esc(day)}">${btn('›', 'next')}${btn('今天', 'today')}</div>`;
function footer() {
  const bad = sync.status === 'error' || sync.status === 'offline';
  return `SYNC · ${VERSION}<br><span class="${bad || sync.dirty ? 'warn' : ''}">${esc(syncText())}</span>${bad ? ' · ' + btn('重试', 'syncnow', 'class="link"') : ''}<br>${btn('导出 JSON 备份', 'export', 'class="link"')}`;
}

/* ---------- 视图：目标导图 ---------- */
function treeNode(n, visible) {
  const kids = visible.filter(x => x.parent === n.id), all = kidsOf(n.id), tasks = tasksOf(n.id), p = progress(n), hint = orphanHint(n);
  const tag = n.type === 'habit' ? '习惯 · ' : n.type === 'manual' ? '手动 · ' : '';
  const isCollapsed = kids.length && collapsed.has(n.id);
  return `<div class="branch"><button type="button" class="node ${selected === n.id ? 'selected' : ''}" style="--c:${n.color}" data-act="select" data-id="${esc(n.id)}"><b>${esc(n.name)}</b><small>${tag}${p}%${all.length ? ` · ${all.length} 子目标` : ''}${tasks.length ? ` · ${tasks.length} 任务` : ''}${hint ? ` · <em class="hint">${hint}</em>` : ''}${isCollapsed ? ' · ▸ 已折叠' : ''}</small><small class="muted">${esc(rangeText(n.start, n.end))}</small>${bar(p, n.color)}</button>${kids.length && !isCollapsed ? `<div class="children">${kids.map(k => treeNode(k, visible)).join('')}</div>` : ''}</div>`;
}
function nodeDetail(n, visible) {
  const parent = db.nodes.find(x => x.id === n.parent);
  const others = kidsOf(n.id).filter(x => !visible.includes(x));
  const tasks = tasksOf(n.id).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const habit = n.type === 'habit' ? db.habits.find(h => h.id === n.link) : null;
  return `<div class="panel"><div class="row between"><h3 style="color:${n.color};margin:0">${esc(n.name)}</h3><div class="row">${aiEnabled() ? btn(`✦ AI 建议${n.scope === 'week' ? '每日任务' : '子目标'}`, 'aisuggest', 'title="由 AI 给出候选，勾选后才创建"') : ''}${btn('编辑', 'editnode')}${btn('删除节点', 'delnode', 'class="danger"')}</div></div>
<small class="muted">${LABEL[n.scope]} · ${esc(rangeText(n.start, n.end))} · 进度 ${progress(n)}% · ${n.type === 'habit' ? '关联习惯' : n.type === 'manual' ? '手动进度' : '自动汇总子目标与任务'}</small>
<div style="margin-top:14px"><small>WHY / 目标动机</small><p style="white-space:pre-wrap;margin:6px 0 14px">${esc(n.why || '尚未填写')}</p><small>衡量标准 / 备注</small><p style="white-space:pre-wrap;margin:6px 0">${esc(n.note || '—')}</p></div>
${habit ? `<div class="task" style="margin-top:10px"><i class="dot" style="background:${habit.color}"></i><span style="flex:1">${esc(habit.name)}</span><small>${count(habit)}/${habit.target} 天 · 连续 ${streak(habit)}</small>${btn('查看习惯', 'nav', 'data-value="habits" class="mini"')}</div>` : ''}
${n.type !== 'habit' ? `<div class="row between" style="margin-top:14px"><small>关联任务 · ${tasks.filter(t => t.done).length}/${tasks.length}</small>${btn('＋ 关联任务', 'newtask', `data-goal="${esc(n.id)}" class="mini"`)}</div>${tasks.map(t => `<div class="todo"><input type="checkbox" data-act="taskcheck" data-id="${esc(t.id)}" ${t.done ? 'checked' : ''}><span class="name ${t.done ? 'done' : ''}">${esc(t.name)}</span><small class="meta">${esc(t.date)}${t.time ? ' ' + esc(t.time) : ''}</small><span class="ops">${btn('✎', 'edittask', `data-id="${esc(t.id)}" class="mini" title="编辑"`)}</span></div>`).join('')}` : ''}
<div class="row" style="margin-top:14px">${parent ? btn('↑ 上级：' + esc(parent.name), 'parent') : ''}${others.map(x => btn(esc(`${LABEL[x.scope]} · ${rangeText(x.start, x.end)} · ${x.name}`), 'jump', `data-id="${esc(x.id)}"`)).join('')}</div></div>`;
}
/* 年 / 月层级下有目标的全部日历周期（用于历史列表） */
function periodsWithGoals(s) {
  const map = new Map();
  db.nodes.filter(n => n.scope === s).forEach(n => {
    for (let d = bounds(s, n.start).start, i = 0; d <= n.end && i < 400; d = nextPeriodDay(s, d), i++) {
      const k = periodKey(s, d), e = map.get(k) || { start: bounds(s, d).start, count: 0, sum: 0 };
      e.count++; e.sum += progress(n); map.set(k, e);
    }
  });
  return [...map.values()].sort((a, b) => b.start.localeCompare(a.start)).map(e => ({ ...e, text: `${e.count} 目标 · ${Math.round(e.sum / e.count)}%` }));
}
let histOpen = false;
const scopeBtns = () => SCOPES.map(s => btn(LABEL[s], 'scope', `data-value="${s}" class="${scope === s ? 'active' : ''}"`)).join('');
/* 年 / 月：日历周期的 上一期 · 当前 · 下一期 + 复制按钮 + 历史列表 */
function periodNav(s) {
  const cur = bounds(s, day).start;
  const chip = (d, cls = '') => btn(esc(shortPeriod(s, d)), 'goperiod', `data-value="${d}" class="mini ${cls}" title="${esc(periodText(s, d))}"`);
  const hist = periodsWithGoals(s);
  return `<div class="row between" style="margin-top:12px"><div class="row"><small class="muted">周期</small>${chip(prevPeriodDay(s, cur))}${chip(cur, 'active')}${chip(nextPeriodDay(s, cur))}<small class="muted" style="margin-left:6px">复制目标：</small>${btn('← 从上期', 'copyprev', 'class="mini" title="把上一周期的目标复制到当前周期（进度归零，同名跳过）"')}${btn('到下期 →', 'copynext', 'class="mini" title="把当前周期的目标复制到下一周期（进度归零，同名跳过）"')}</div>
<details class="hist" ${histOpen ? 'open' : ''}><summary class="muted">历史周期（${hist.length}）</summary><div class="row" style="margin-top:8px">${hist.map(e => btn(`${esc(shortPeriod(s, e.start))} <small>${e.text}</small>`, 'goperiod', `data-value="${e.start}" class="mini ${e.start === cur ? 'active' : ''}"`)).join('') || '<small class="muted">暂无记录</small>'}</div></details></div>`;
}
/* 周 / 每日：用户创建的周期选择器（‹ 下拉 ›）与全部周期列表；没有周期时不显示任何周期名 */
function weekPicker(w) {
  const list = weeksSorted();
  return `<div class="row">${list.length ? `${btn('‹', 'weekprev', adjacentWeek(w, -1) ? '' : 'disabled')}<select id="weekpick" title="切换周期">${list.map(x => `<option value="${esc(x.id)}" ${w && x.id === w.id ? 'selected' : ''}>${esc(weekTitle(x))}</option>`).join('')}</select>${btn('›', 'weeknext', adjacentWeek(w, 1) ? '' : 'disabled')}` : ''}${btn('＋ 新建周期', 'newweek', list.length ? '' : 'class="primary"')}${w ? btn('编辑周期', 'editweek') + btn('删除周期', 'delweek', 'class="danger"') : ''}</div>`;
}
function weekNav(w) {
  const list = weeksSorted(); if (!list.length) return '';
  const i = list.findIndex(x => x.id === w?.id);
  const chip = x => btn(`${esc(x.name)} <small>${weekGoals(x).length} 目标</small>`, 'pickweek', `data-id="${esc(x.id)}" class="mini ${x.id === w?.id ? 'active' : ''}" title="${esc(rangeText(x.start, x.end))}"`);
  return `<div class="row between" style="margin-top:12px"><div class="row"><small class="muted">周期</small>${list.slice(Math.max(0, i - 1), i + 2).map(chip).join('')}</div><details class="hist" ${histOpen ? 'open' : ''}><summary class="muted">全部周期（${list.length}）</summary><div class="row" style="margin-top:8px">${[...list].reverse().map(chip).join('')}</div></details></div>`;
}
const noWeekPanel = () => `<div class="panel"><h3>还没有周期</h3><p class="muted">周期由你定义：名称与起止日期都手动填写，不会自动生成。</p><div class="row" style="margin-top:12px">${btn('＋ 新建周期', 'newweek', 'class="primary"')}${btn('去月度视图，从月目标拆解', 'scope', 'data-value="month"')}</div></div>`;
function weekMap() {
  const w = currentWeek(), visible = weekGoals(w), roots = visible.filter(n => !visible.some(x => x.id === n.parent));
  const n = visible.find(x => x.id === selected) || null, prevW = adjacentWeek(w, -1);
  return header('LIFE MAP / GOAL PLANNING', w ? `周度目标 · ${esc(weekTitle(w))}` : '周度目标', '周期的名称与起止日期由你定义。从月度目标「拆解至周度」，或在这里「新建周期」。')
    + `<div class="row between"><div class="row">${scopeBtns()}</div>${weekPicker(w)}</div>`
    + (w ? `<div class="row" style="margin-top:15px">${btn('＋ 新增目标', 'newnode', 'class="primary"')}${n ? btn('＋ 子节点', 'child') + btn('拆解为每日任务', 'decompose') + btn(collapsed.has(n.id) ? '展开' : '折叠', 'collapse') + btn('↑ 上移', 'moveup') + btn('↓ 下移', 'movedown') : ''}${prevW && weekGoals(prevW).length ? btn(`← 从「${esc(prevW.name)}」复制目标`, 'copyprev', 'title="进度归零，同名跳过"') : ''}${btn('每日执行板', 'goboard')}</div>` : '')
    + weekNav(w)
    + (w ? `<div class="canvas"><div class="tree"><div class="node root">${esc(w.name)}<small>${esc(rangeText(w.start, w.end))}</small></div><div class="children">${roots.length ? roots.map(x => treeNode(x, visible)).join('') : `<small>「${esc(w.name)}」还没有目标。点击「新增目标」，或到月度视图选中目标后「拆解至周度」。</small>`}</div></div></div>` : noWeekPanel())
    + (n ? nodeDetail(n, visible) : '');
}
function mapView() {
  if (scope === 'day') return weekBoard();
  if (scope === 'week') return weekMap();
  const b = bounds(scope, day);
  const visible = db.nodes.filter(n => n.scope === scope && overlaps(n, b));
  const roots = visible.filter(n => !visible.some(x => x.id === n.parent));
  const n = visible.find(x => x.id === selected) || null;
  const next = NODE_SCOPES[RANK[scope] + 1];
  const rootTitle = scope === 'year' ? day.slice(0, 4) : day.slice(0, 7);
  const prevN = db.nodes.filter(x => x.scope === scope && overlaps(x, bounds(scope, prevPeriodDay(scope, day)))).length;
  return header('LIFE MAP / GOAL PLANNING', `${LABEL[scope]}目标 · ${esc(periodText(scope, day))}`, '年度方向 → 月度成果 → 周度行动 → 每日执行。每个目标都有自己的起止日期，与所看周期有重叠即显示。')
    + `<div class="row between"><div class="row">${scopeBtns()}</div>${datebar()}</div>`
    + `<div class="row" style="margin-top:15px">${btn('＋ 新增目标', 'newnode', 'class="primary"')}${n ? btn('＋ 子节点', 'child') + btn('拆解至' + LABEL[next], 'decompose') + btn(collapsed.has(n.id) ? '展开' : '折叠', 'collapse') + btn('↑ 上移', 'moveup') + btn('↓ 下移', 'movedown') : ''}${btn('载入示例', 'sample')}</div>`
    + periodNav(scope)
    + `<div class="canvas"><div class="tree"><div class="node root">${esc(rootTitle)}<small>${esc(rangeText(b.start, b.end))}</small></div><div class="children">${roots.length ? roots.map(x => treeNode(x, visible)).join('') : `<small>这个周期还没有${LABEL[scope]}目标。点击「新增目标」，${scope === 'month' ? '或到年度视图选中目标后「拆解至月度」，' : ''}${prevN ? `也可以「← 从上期」复制 ${prevN} 个目标后再修改。` : ''}</small>`}</div></div></div>`
    + (n ? nodeDetail(n, visible) : '');
}

/* ---------- 视图：每日执行板（本周 7 天的任务清单） ---------- */
function boardTask(t) {
  const g = t.goal ? db.nodes.find(n => n.id === t.goal) : null;
  return `<div class="item ${t.done ? 'done' : ''} ${t.priority === 'high' ? 'hi' : ''}"><input type="checkbox" data-act="taskcheck" data-id="${esc(t.id)}" ${t.done ? 'checked' : ''}><i class="dot" style="background:${g ? g.color : '#ebc58e'}"></i><button type="button" class="txt" data-act="edittask" data-id="${esc(t.id)}" title="${esc((g ? g.name + ' · ' : '') + (t.note || '点击编辑'))}">${esc(t.name)}${t.time ? `<small>${esc(t.time)}</small>` : ''}</button></div>`;
}
function boardHabit(h, d) {
  const on = logged(h.id, d);
  return `<div class="item habit ${on ? 'done' : ''}"><input type="checkbox" data-act="log" data-id="${esc(h.id)}" data-date="${d}" ${on ? 'checked' : ''} ${d > today() ? 'disabled' : ''}><i class="dot" style="background:${h.color}"></i><span class="txt">${esc(h.name)}<small>习惯</small></span></div>`;
}
function weekBoard() {
  const t = today(), w = db.weeks.length ? currentWeek() : null;
  const wb = w ? { start: w.start, end: w.end } : bounds('week', day); // 没有周期时退回到日历周，只显示日期范围
  const goals = weekGoals(w), days = w ? weekDays(w) : Array.from({ length: 7 }, (_, i) => addDays(wb.start, i)), stats = days.map(dayItems);
  const total = stats.reduce((a, s) => a + s.total, 0), done = stats.reduce((a, s) => a + s.done, 0);
  const goalRow = g => { const ts = tasksOf(g.id).filter(x => inRange(x.date, wb)); return `<div class="focus"><i class="dot" style="background:${g.color}"></i><span class="name">${esc(g.name)}<small class="muted"> · ${g.type === 'habit' ? '跟随习惯' : `任务 ${ts.filter(x => x.done).length}/${ts.length}`}</small></span><small>${progress(g)}%</small>${btn('拆解为每日任务', 'weektasks', `data-id="${esc(g.id)}" class="mini"`)}${btn('导图', 'jump', `data-id="${esc(g.id)}" class="mini"`)}</div>${bar(progress(g), g.color)}`; };
  return header('LIFE MAP / DAILY EXECUTION', `每日执行 · ${esc(w ? weekTitle(w) : rangeText(wb.start, wb.end))}`, '把周度目标拆成每天的任务，勾选即记录；与「个人日程」是同一份数据。')
    + `<div class="row between"><div class="row">${scopeBtns()}</div>${w ? weekPicker(w) : datebar()}</div>`
    + `<div class="row" style="margin-top:15px">${btn('＋ 添加任务', 'newtask', 'class="primary"')}${btn('个人日程', 'nav', 'data-value="planner"')}<small class="muted">${done}/${total} 项行动${total ? ` · ${pct(done, total)}%` : ''}</small></div>`
    + weekNav(w)
    + (w ? `<div class="panel"><div class="row between"><h3 style="margin:0">「${esc(w.name)}」目标 · ${goals.length}</h3>${btn('去周度导图', 'gomap', 'class="mini"')}</div>${goals.map(goalRow).join('') || '<p class="muted" style="margin-top:10px">这个周期还没有目标。先在「月度」视图选中目标并「拆解至周度」，再回到这里把目标拆成每天的任务。</p>'}</div>` : `<div class="panel"><p class="muted">还没有周期。下面按日历周显示任务；新建周期后，这里会按你定义的周期显示。</p><div class="row" style="margin-top:10px">${btn('＋ 新建周期', 'newweek', 'class="primary"')}${btn('去月度视图拆解', 'scope', 'data-value="month"')}</div></div>`)
    + `<div class="board" style="grid-template-columns:repeat(${Math.min(7, days.length)},minmax(0,1fr))">${days.map((d, i) => { const s = stats[i]; return `<div class="col ${d === t ? 'today' : ''} ${d === day ? 'sel' : ''} ${d < t ? 'past' : ''}"><button type="button" class="colhead" data-act="goday" data-value="${d}" title="在个人日程中查看"><b>周${WD[parse(d).getDay()]}</b><small>${d.slice(5)}</small><small class="cnt">${s.total ? `${s.done}/${s.total}` : ''}</small></button><div class="items">${s.tasks.map(boardTask).join('')}${s.habits.map(h => boardHabit(h, d)).join('')}</div>${btn('＋', 'newtask', `data-date="${d}" class="mini" title="在 ${d} 添加任务"`)}</div>`; }).join('')}</div>`;
}

/* ---------- 视图：个人日程（月历 + 行动清单） ---------- */
function taskRow(t, opts = {}) {
  const g = t.goal ? db.nodes.find(n => n.id === t.goal) : null;
  const meta = [t.time, t.duration ? t.duration + ' min' : ''].filter(Boolean).join(' · ');
  return `<div class="todo ${t.priority === 'low' ? 'lo' : ''}"><input type="checkbox" data-act="taskcheck" data-id="${esc(t.id)}" ${t.done ? 'checked' : ''}><i class="dot" style="background:${g ? g.color : '#ebc58e'}"></i><span class="name ${t.done ? 'done' : ''}">${t.priority === 'high' ? '<em class="pri">!</em>' : ''}${esc(t.name)}${g ? `<small class="muted"> / ${esc(g.name)}</small>` : ''}${t.note ? `<small class="muted"> · ${esc(t.note)}</small>` : ''}</span><small class="meta">${opts.overdue ? `<em class="late">逾期 ${esc(t.date.slice(5))}</em>${meta ? ' · ' : ''}` : ''}${esc(meta)}</small><span class="ops">${opts.overdue ? btn('顺延', 'postpone', `data-id="${esc(t.id)}" class="mini"`) : ''}${btn('✎', 'edittask', `data-id="${esc(t.id)}" class="mini" title="编辑"`)}${btn('↻', 'tohabit', `data-id="${esc(t.id)}" class="mini" title="以此任务新建 21 天习惯"`)}${btn('✕', 'deltask', `data-id="${esc(t.id)}" class="mini" title="删除"`)}</span></div>`;
}
function habitRow(h, d) {
  const l = db.logs[logKey(h.id, d)];
  const detail = l && typeof l === 'object' ? [l.q ? l.q + (h.unit || '') : '', l.n].filter(Boolean).join(' · ') : '';
  const meta = h.freq === 'weekly' ? `本周 ${weekCount(h, d)}/${h.perWeek}` : h.duration ? h.duration + ' min' : `${count(h)}/${h.target} 天`;
  return `<div class="todo"><input type="checkbox" data-act="log" data-id="${esc(h.id)}" data-date="${esc(d)}" ${l ? 'checked' : ''} ${d > today() ? 'disabled' : ''}><i class="dot" style="background:${h.color}"></i><span class="name ${l ? 'done' : ''}">${esc(h.name)}${h.note ? `<small class="muted"> / ${esc(h.note)}</small>` : ''}${detail ? `<small class="muted"> · ${esc(detail)}</small>` : ''}</span><small class="meta">${esc(meta)}</small><span class="ops">${l ? btn('✎', 'logdetail', `data-id="${esc(h.id)}" data-date="${esc(d)}" class="mini" title="记录数量 / 备注"`) : ''}</span></div>`;
}
function planner() {
  const t = today(), mb = bounds('month', day), ms = monthStats(day), items = dayItems(day);
  const w = weekOf(day), wGoals = weekGoals(w); // 当天所属的自定义周期及其目标
  const overdue = day === t ? db.tasks.filter(x => !x.done && x.date < t).sort((a, b) => a.date.localeCompare(b.date)) : [];
  const dim = +mb.end.slice(8), offset = (parse(mb.start).getDay() + 6) % 7;
  const cells = Array.from({ length: offset }, () => '<span></span>');
  for (let i = 1; i <= dim; i++) {
    const d = mb.start.slice(0, 8) + pad(i), s = dayItems(d);
    const cls = ['cell', d === day ? 'sel' : '', d === t ? 'today' : '', d > t ? 'future' : '', s.total && s.done === s.total && d <= t ? 'full' : ''].join(' ');
    cells.push(`<button type="button" class="${cls}" data-act="pickday" data-value="${d}"><b>${pad(i)}</b><small>${s.total ? `${s.done}/${s.total}` : '—'}</small></button>`);
  }
  const goalRow = g => `<div class="focus"><i class="dot" style="background:${g.color}"></i><span class="name">${esc(g.name)}</span><small>${progress(g)}%</small>${btn('＋ 任务', 'newtask', `data-goal="${esc(g.id)}" class="mini"`)}${btn('导图', 'jump', `data-id="${esc(g.id)}" class="mini"`)}</div>${bar(progress(g), g.color)}`;
  return header('DAILY PLANNER', `个人日程 · ${esc(periodText('month', day))}`, '月历看全局，清单管当天。习惯与任务共用一份记录。')
    + `<div class="panel"><div class="row between"><h3 style="margin:0">${w ? `本周聚焦 · ${esc(weekTitle(w))}` : '本周聚焦'}</h3><div class="row">${btn('每日执行板', 'goboard', `class="mini" ${w ? `data-id="${esc(w.id)}"` : ''}`)}${btn('去导图规划', 'gomap', `class="mini" ${w ? `data-id="${esc(w.id)}"` : ''}`)}</div></div>${wGoals.map(goalRow).join('') || `<p class="muted" style="margin-top:10px">${w ? `「${esc(w.name)}」还没有目标。在导图的月度视图拆解月目标，这里会显示进度。` : `${esc(day)} 不属于任何已创建的周期。到导图「月度」视图选中目标「拆解至周度」并定义周期，或在「周度」视图新建周期。`}</p>`}</div>`
    + `<div class="panel tracker"><div class="row between"><div><h3 style="margin:0">每日追踪 / DAILY TRACKER</h3><small class="muted">已完成 ${ms.done} / ${ms.items} 项（截至今天）</small></div><div style="text-align:right"><div class="pct">${ms.pct}%</div><small class="muted">完整打卡 ${ms.full} / ${ms.days} 天</small></div></div>${bar(ms.pct)}`
    + `<div class="row between" style="margin:14px 0 10px"><div class="row">${btn('‹', 'prev')}<b style="font-weight:500">${esc(periodText('month', day))}</b>${btn('›', 'next')}${btn('今天', 'today')}</div><input type="date" id="date" value="${esc(day)}"></div>`
    + `<div class="cal">${'一二三四五六日'.split('').map(w => `<span class="wd">${w}</span>`).join('')}${cells.join('')}</div>`
    + `<div class="row between" style="margin-top:24px"><h3 style="margin:0">DAY ${esc(day.slice(8))} · 周${WD[parse(day).getDay()]} · 行动清单</h3><div class="row">${btn('＋ 添加任务', 'newtask', 'class="mini"')}<small class="muted">${items.done} / ${items.total}</small></div></div>`
    + (overdue.length ? `<div class="row between" style="margin-top:10px"><small class="late">逾期未完成 ${overdue.length} 项</small>${btn('全部顺延到今天', 'postponeall', 'class="mini"')}</div>${overdue.map(x => taskRow(x, { overdue: true })).join('')}` : '')
    + `<div class="todos">${items.tasks.map(x => taskRow(x)).join('')}${items.habits.map(h => habitRow(h, day)).join('')}${!items.total ? '<p class="muted" style="padding:14px 0">这一天暂无安排。添加任务，或在「21天习惯」中设置计划执行日。</p>' : ''}</div>`
    + dailyLog(day) + '</div>'
    + (day === t ? questsCard(t) : '');
}
/* 每日记录：精力能量 1–10（点同一格可清除）、手机使用时长（小时）、今日策略；未来日期禁用，过去日期可在月历选中后补填 */
function dailyLog(d) {
  const fut = d > today(), rec = dailyOf(d);
  return `<div class="dlog"><div class="row between"><small class="ey">DAILY LOG · 每日记录</small><small class="muted">${fut ? '未来日期不能填写' : '可留空，之后点月历中的日期补填 · 填写任一项 +2 XP'}</small></div>
<div class="row" style="margin-top:10px;gap:18px"><div class="row" style="gap:8px"><small style="white-space:nowrap">精力能量</small><div class="seg">${Array.from({ length: 10 }, (_, i) => i + 1).map(v => `<button type="button" class="segb ${rec.energy === v ? 'on' : ''}" style="--lv:${v}" data-act="energy" data-value="${v}" data-date="${d}" ${fut ? 'disabled' : ''} title="精力 ${v}/10${rec.energy === v ? '（再点一次清除）' : ''}">${v}</button>`).join('')}</div><small class="muted" style="min-width:64px">${rec.energy ? `${rec.energy}/10 · ${energyText(rec.energy)}` : '未填'}</small></div>
<div class="row" style="gap:8px"><small style="white-space:nowrap">手机使用</small><input type="number" id="phone" data-date="${d}" min="0" max="24" step="0.5" inputmode="decimal" placeholder="—" value="${rec.phone ?? ''}" ${fut ? 'disabled' : ''} style="width:90px"><small>小时</small></div></div>
<div class="daynote"><small style="white-space:nowrap">今日策略</small><input id="daynote" data-date="${esc(d)}" maxlength="200" placeholder="先完成，再完美。即使只做最低版本，也值得记录。" value="${esc(db.dayNotes[d] || '')}" ${fut ? 'disabled' : ''}></div></div>`;
}
function questsCard(d) {
  const quests = dailyQuests(d), n = quests.filter(q => q.done).length, s = stats();
  return `<div class="panel"><div class="row between"><h3 style="margin:0">今日挑战 · ${n}/${quests.length}</h3><small class="muted">今日 +${s.perDay.get(d) || 0} XP${n === quests.length ? ' · 全部完成 ✓' : ''}</small></div><div class="quests">${quests.map(q => `<div class="quest ${q.done ? 'done' : ''} ${q.na ? 'na' : ''}"><span class="qmark">${q.done ? '✓' : '○'}</span><span class="name">${esc(q.name)}</span><small>${q.na ? '今天没有安排' : q.need > 1 ? `${q.cur}/${q.need}` : ''}</small><b>${esc(q.xp)}</b></div>`).join('')}</div></div>`;
}

/* ---------- 视图：21 天习惯 ---------- */
function habitCard(h) {
  const t = today(), c = count(h), s = streak(h);
  const gridEnd = h.end && h.end < t ? h.end : t, gridStart = monday(addDays(gridEnd, -14));
  const phase = c >= h.target ? '里程碑达成' : c >= 14 ? '强化期' : c >= 7 ? '巩固期' : '启动期';
  const freq = h.freq === 'weekly' ? `每周 ${h.perWeek} 次` : h.days.length === 7 ? '每天' : '周' + [1, 2, 3, 4, 5, 6, 0].filter(d => h.days.includes(d)).map(d => WD[d]).join('');
  const hd = habitDay[h.id] || t;
  const cells = Array.from({ length: 21 }, (_, i) => addDays(gridStart, i)).map(d => {
    const on = logged(h.id, d), ok = due(h, d) && d <= t;
    return `<button type="button" class="day ${on ? 'checked' : ''}" data-act="log" data-id="${esc(h.id)}" data-date="${d}" ${ok ? '' : 'disabled'} title="${d}">${d.slice(5)}<br><small>${on ? '✓' : d > t ? '' : !habitActive(h, d) ? '—' : due(h, d) ? '·' : '休息'}</small></button>`;
  }).join('');
  return `<div class="panel ${h.archived ? 'archived' : ''}"><div class="row between"><div><h3 style="color:${h.color};margin:0">${esc(h.name)}${h.archived ? ' <small class="muted">已归档</small>' : ''}</h3><small class="muted">${esc(freq)} · ${esc(h.start)} 开始${h.end ? ' · ' + esc(h.end) + ' 结束' : ''}${h.duration ? ` · ${h.duration} min` : ''}${h.note ? ' · ' + esc(h.note) : ''}</small></div><div class="row">${btn('编辑', 'edithabit', `data-id="${esc(h.id)}"`)}${btn(h.archived ? '恢复' : '归档', 'archivehabit', `data-id="${esc(h.id)}"`)}${btn('删除', 'delhabit', `data-id="${esc(h.id)}" class="danger"`)}</div></div>
<div class="row between" style="margin-top:10px"><span style="font-size:26px;color:${h.color}">${c} / ${h.target} 天</span><small>${h.freq === 'weekly' ? `连续 ${s} 周达标 · 本周 ${weekCount(h, t)}/${h.perWeek}` : `连续 ${s} 个计划日`} · ${phase}</small></div>${bar(pct(c, h.target), h.color)}
<small class="ey">最近三周 · ${esc(rangeText(gridStart, addDays(gridStart, 20)))}</small><div class="days">${'一二三四五六日'.split('').map(w => `<span class="wd">${w}</span>`).join('')}${cells}</div>
<div class="row" style="margin-top:13px">${btn(logged(h.id, t) ? '撤销今日打卡' : '今日打卡 +10 XP', 'log', `data-id="${esc(h.id)}" data-date="${t}" ${due(h, t) ? '' : 'disabled'}`)}<input type="date" value="${esc(hd)}" data-hdate="${esc(h.id)}" max="${t}">${btn('所选日打卡 / 撤销', 'logselected', `data-id="${esc(h.id)}"`)}</div></div>`;
}
function habitsPage() {
  const list = db.habits.filter(h => showArchived || !h.archived), archivedN = db.habits.filter(h => h.archived).length;
  return header('HABIT LAB / 21 DAY CHALLENGE', '让习惯慢慢生长', '每个习惯独立积累；21 天是里程碑，不是固定形成期限。')
    + `<div class="row between">${btn('＋ 新建习惯', 'newhabit', 'class="primary"')}${archivedN ? btn(showArchived ? '隐藏已归档' : `显示已归档（${archivedN}）`, 'togglearchived') : ''}</div>`
    + list.map(habitCard).join('') + (!list.length ? '<div class="panel">添加一个想养成的习惯，从第一次行动开始。</div>' : '');
}

/* ---------- 视图：成长仪表盘 ---------- */
/* 生命树：随等级生长的 SVG（树干高度、树冠层数、果实 = 已获徽章数），今日完成度决定叶色亮度 */
function treeSVG(l, todayPct, fruits) {
  const g = Math.min(1, (l.level - 1) / 30), trunkH = 40 + g * 80, trunkW = 6 + g * 14, baseY = 270;
  const layers = l.level < 3 ? 0 : Math.min(5, 1 + Math.floor((l.level - 3) / 5));
  const leaf = `hsl(${158 + todayPct * 0.1},${35 + todayPct * 0.2}%,${30 + todayPct * 0.15}%)`, leaf2 = `hsl(${158 + todayPct * 0.1},${35 + todayPct * 0.2}%,${26 + todayPct * 0.12}%)`;
  let canopy = '';
  const r0 = 36 + g * 28, cy0 = baseY - trunkH - r0 * .5; // 树冠底层中心略高于树干顶端，让树干露出来
  for (let i = 0; i < layers; i++) { const y = cy0 - i * 15, r = r0 - i * 5; canopy += `<circle cx="${150 - r * .6}" cy="${y + 10}" r="${r * .78}" fill="${leaf2}"/><circle cx="${150 + r * .6}" cy="${y + 10}" r="${r * .78}" fill="${leaf2}"/><circle cx="150" cy="${y}" r="${r}" fill="${leaf}"/>`; }
  let fr = '';
  const fcy = cy0 - (layers - 1) * 7;
  for (let i = 0; i < Math.min(fruits, 24); i++) { const a = i * 2.39996, rr = 12 + (i % 5) * 8 + g * 10; fr += `<circle cx="${150 + Math.cos(a) * rr * 1.5}" cy="${fcy + Math.sin(a) * rr * .9}" r="4" fill="#ebc58e" stroke="#101822" stroke-width="1"/>`; }
  const seed = l.level < 3 ? `<ellipse cx="150" cy="${baseY - 10}" rx="14" ry="10" fill="#8a6a3c"/><path d="M150 ${baseY - 18} q 6 -22 22 -26 q -4 18 -22 26 z" fill="${leaf}"/>${l.level === 2 ? `<path d="M150 ${baseY - 18} q -6 -18 -20 -20 q 2 14 20 20 z" fill="${leaf}"/>` : ''}` : '';
  return `<svg class="tree-svg" viewBox="0 0 300 300" role="img" aria-label="生命树 Lv.${l.level} ${l.stage}"><defs><radialGradient id="glow" cx="50%" cy="45%" r="60%"><stop offset="0" stop-color="#2a4b45" stop-opacity=".9"/><stop offset="1" stop-color="#101822" stop-opacity="0"/></radialGradient></defs><rect width="300" height="300" fill="url(#glow)"/><ellipse cx="150" cy="${baseY + 8}" rx="${70 + g * 60}" ry="10" fill="#1d2d3c"/>${l.level >= 3 ? `<path d="M${150 - trunkW / 2} ${baseY} L${150 - trunkW / 3} ${baseY - trunkH} L${150 + trunkW / 3} ${baseY - trunkH} L${150 + trunkW / 2} ${baseY} Z" fill="#7a5a36"/>` : ''}${canopy}${fr}${seed}</svg>`;
}
function growth() {
  const year = day.slice(0, 4), start = year + '-01-01', end = year + '-12-31', s = stats(), l = s.level, t = today();
  const dates = []; for (let d = start; d <= end; d = addDays(d, 1)) dates.push(d);
  const offset = (parse(start).getDay() + 6) % 7, cols = Math.ceil((offset + dates.length) / 7);
  const earned = BADGES.filter(b => db.achievements[b.id]).length, todayS = dayItems(t), todayPct = pct(todayS.done, todayS.total);
  const srcs = [['习惯打卡', s.xp.habits], ['连续加成', s.xp.streaks], ['任务', s.xp.tasks], ['完整的一天', s.xp.fullDays], ['目标达成', s.xp.goals], ['复盘', s.xp.reviews], ['每日记录', s.xp.notes], ['规划', s.xp.planning]].filter(a => a[1] > 0);
  const maxSrc = Math.max(1, ...srcs.map(a => a[1]));
  const last14 = Array.from({ length: 14 }, (_, i) => addDays(t, i - 13)).map(d => [d, s.perDay.get(d) || 0]), max14 = Math.max(10, ...last14.map(a => a[1]));
  const quests = dailyQuests(t), qDone = quests.filter(q => q.done).length;
  const groups = Object.keys(BG).map(g => [g, BADGES.filter(b => b.g === g)]);
  return header('GROWTH DASHBOARD', '看见自己的成长', '所有统计来源于本机真实记录；撤销打卡会相应扣回经验值')
    + `<div class="row" style="margin-top:4px">${btn('◫ 数据中心：趋势 · 投入 · 精力 · 报告', 'nav', 'data-value="data"')}</div>`
    + `<div class="panel hero"><div class="hero-tree">${treeSVG(l, todayPct, earned)}</div><div class="hero-info"><div class="ey">LIFE TREE · 第 ${l.stageIndex + 1} 阶段</div><h2 style="margin:4px 0 2px">${l.icon} ${l.stage} · Lv.${l.level}</h2><small class="muted">${s.total} XP 累计 · 今日 +${s.perDay.get(t) || 0}${s.active ? ` · 🔥 连续活跃 ${s.active} 天` : ''}</small>${bar(l.pct, '#ebc58e')}<small class="muted">本级 ${l.into}/${l.need} · 距 Lv.${l.level + 1} 还需 ${l.need - l.into} XP${l.nextStage ? ` · Lv.${l.nextStage.level} 进入「${l.nextStage.name}」${l.nextStage.icon}` : ' · 已是最终阶段'}</small>
<div class="grid" style="margin-top:14px;grid-template-columns:repeat(auto-fit,minmax(110px,1fr))">${metric('徽章', `${earned}<small style="font-size:14px">/${BADGES.length}</small>`)}${metric('完整的一天', s.fullDays)}${metric('最长连击', s.bestStreak)}${metric('活跃天数', s.activeDays)}</div></div></div>`
    + `<div class="cols2"><div class="panel"><div class="row between"><h3 style="margin:0">今日挑战 · ${qDone}/${quests.length}</h3><small class="muted">${t}</small></div>${quests.map(q => `<div class="quest ${q.done ? 'done' : ''} ${q.na ? 'na' : ''}"><span class="qmark">${q.done ? '✓' : '○'}</span><span class="name">${esc(q.name)}</span><small>${q.na ? '今天没有安排' : q.need > 1 ? `${q.cur}/${q.need}` : ''}</small><b>${esc(q.xp)}</b></div>`).join('')}<p class="tip">每天的挑战来自当天的习惯与任务安排；在「个人日程」勾选即可完成。</p></div>
<div class="panel"><h3>最近 14 天经验值</h3><div class="chart">${last14.map(([d, v]) => `<button type="button" class="cbar" data-act="goday" data-value="${d}" title="${d} · +${v} XP"><i style="height:${Math.max(2, v / max14 * 100)}%;background:${d === t ? '#ebc58e' : '#82cdb5'}"></i><small>${d.slice(8)}</small></button>`).join('')}</div><small class="muted">点击柱子查看当天日程。</small></div></div>`
    + `<div class="cols2"><div class="panel"><h3>经验值来源</h3>${srcs.length ? srcs.map(([n, v]) => `<div class="row between"><span>${n}</span><small>${v} XP · ${pct(v, s.total)}%</small></div>${bar(v / maxSrc * 100, '#8ccdd9')}`).join('') : '<small class="muted">还没有记录。</small>'}</div>
<div class="panel"><h3>经验值规则</h3>${XP_RULES.map(([n, v]) => `<div class="row between" style="padding:5px 0;border-bottom:1px solid #223241"><span>${n}</span><small class="muted">${v}</small></div>`).join('')}<p class="tip">升级所需：Lv.1→2 需 100 XP，之后每级多 50。阶段：${STAGES.map(x => `${x[2]}${x[1]} Lv.${x[0]}`).join(' → ')}</p></div></div>`
    + `<div class="panel"><div class="row between"><h3 style="margin:0">${esc(year)} · 行动热力图</h3><div class="row">${btn('‹', 'prev')}<b style="font-weight:500">${esc(year)}</b>${btn('›', 'next')}${btn('今年', 'today')}</div></div><div class="heatwrap" style="margin-top:12px"><div class="heat" style="grid-template-columns:repeat(${cols},minmax(6px,1fr))">${'<span></span>'.repeat(offset)}${dates.map(d => { const n = actionsOn(d); return `<button type="button" class="hday" title="${d}：${n} 次 · +${s.perDay.get(d) || 0} XP" data-act="goday" data-value="${d}" style="background:${n ? `rgba(130,205,181,${Math.min(1, .2 + n * .15)})` : '#293b4a'}"></button>`; }).join('')}</div></div><small>颜色越亮，记录的行动越多；点击方块查看当天日程。</small></div>`
    + `<div class="panel"><h3>各习惯成长进度</h3>${db.habits.map(h => `<div class="row between"><span>${esc(h.name)}${h.archived ? ' <small class="muted">已归档</small>' : ''}</span><small>${count(h)}/${h.target} · 连续 ${streak(h)}${h.freq === 'weekly' ? ' 周' : ''}</small></div>${bar(pct(count(h), h.target), h.color)}`).join('') || '<small>暂无习惯</small>'}</div>`
    + timelinePanel()
    + `<div class="panel"><div class="row between"><h3 style="margin:0">成长勋章 · ${earned}/${BADGES.length}</h3><small class="muted">未获得的显示进度；隐藏勋章达成后揭晓</small></div>${groups.map(([g, list]) => `<div class="ey" style="margin:16px 0 8px">${BG[g]} · ${list.filter(b => db.achievements[b.id]).length}/${list.length}</div><div class="badges">${list.map(b => { const st = badgeState(b); const hide = b.hidden && !st.earned; return `<div class="badge ${st.earned ? 'earned' : 'locked'}" title="${esc(hide ? '隐藏勋章 · 达成后揭晓' : b.desc)}"><b>${hide ? '？' : b.icon}</b><span>${hide ? '？？？' : esc(b.name)}</span><small>${st.earned ? '获得于 ' + esc(st.at) : hide ? '隐藏勋章' : `${Math.min(st.cur, b.need)}/${b.need}`}</small>${st.earned || hide ? '' : bar(st.pct, '#6e6048')}</div>`; }).join('')}</div>`).join('')}</div>`;
}

/* ============================================================
   数据中心：分桶统计 → 图表 → 趋势 / 投入 / 精力与手机 / 快照 / 纪录 / 报告
   ============================================================ */
/* 进行中的周期只比较「截至今天的同段」：本月前 4 天 vs 上月前 4 天 */
function compareRanges(s, d) {
  const range = bounds(s, d), prevR = bounds(s, prevPeriodDay(s, d)), t = today();
  if (range.end <= t || range.start > t) return { range, prevR, partial: false, n: 0 };
  const n = Math.round((parse(t) - parse(range.start)) / 864e5) + 1, end = addDays(prevR.start, n - 1);
  return { range, prevR: { start: prevR.start, end: end < prevR.end ? end : prevR.end }, partial: true, n };
}
/* 周期内的桶：周 → 7 天；月 → 每天；年 → 12 个月 */
function buckets(s, d) {
  if (s === 'year') return Array.from({ length: 12 }, (_, i) => { const m = `${d.slice(0, 4)}-${pad(i + 1)}-01`; return { start: m, end: monthEnd(m), label: `${i + 1}月`, day: '' }; });
  const b = bounds(s, d), out = [];
  for (let x = b.start; x <= b.end; x = addDays(x, 1)) out.push({ start: x, end: x, label: s === 'week' ? '周' + WD[parse(x).getDay()] : x.slice(8), day: x });
  return out;
}
/* 一个时间段（桶）的全部指标；只统计到今天 */
function bucketMetrics(bk) {
  const s = stats(), t = today(), end = bk.end < t ? bk.end : t;
  const m = { xp: 0, logs: 0, due: 0, tasks: 0, tasksDone: 0, active: 0, full: 0, days: 0, planned: 0, eSum: 0, eN: 0, pSum: 0, pN: 0, estMin: 0, actMin: 0, noGoal: 0 };
  const finish = () => Object.assign(m, {
    habitRate: m.due ? Math.round(m.logs / m.due * 100) : null, taskRate: m.tasks ? Math.round(m.tasksDone / m.tasks * 100) : null,
    rate: (m.due + m.tasks) ? Math.round((m.logs + m.tasksDone) / (m.due + m.tasks) * 100) : null,
    energy: m.eN ? +(m.eSum / m.eN).toFixed(1) : null, phone: m.pN ? +(m.pSum / m.pN).toFixed(1) : null,
  });
  if (bk.start > end) return finish();
  const single = bk.start === bk.end;
  if (!single) for (const h of db.habits) { const r = dueStats(h, { start: bk.start, end }); m.due += r.due; m.logs += r.done; }
  for (let d = bk.start; d <= end; d = addDays(d, 1)) {
    m.days++; m.xp += s.perDay.get(d) || 0;
    const di = dayItems(d);
    if (single) for (const h of di.habits) { const on = logged(h.id, d); if (h.freq === 'weekly') { if (on) { m.due++; m.logs++; } } else { m.due++; if (on) m.logs++; } } // 单日桶：每周型习惯只在打卡时计入
    m.tasks += di.tasks.length;
    for (const x of di.tasks) { if (x.done) { m.tasksDone++; m.estMin += x.duration || 0; m.actMin += x.actual || 0; } if (!x.goal) m.noGoal++; }
    for (const h of di.habits) if (logged(h.id, d)) m.estMin += h.duration || 0;
    if (di.total) m.planned++;
    if (di.total >= 3 && di.done === di.total) m.full++;
    if (s.perDay.has(d)) m.active++;
    const dd = db.daily[d]; if (dd) { if (dd.energy) { m.eSum += dd.energy; m.eN++; } if (dd.phone != null) { m.pSum += dd.phone; m.pN++; } }
  }
  return finish();
}
const hrs = min => (min / 60).toFixed(1) + ' h';
const fmtTick = (v, unit = '') => (Number.isInteger(v) ? v : +v.toFixed(1)) + unit;

/* 折线图（SVG）：series = [{name, color, values:(number|null)[]}]；null 断开；o.min/o.max 固定坐标轴；o.avg 画均值虚线 */
function lineChart(series, labels, o = {}) {
  const W = 640, H = o.h || 190, L = 38, R = 14, T = 14, B = 28, n = labels.length;
  const vals = series.flatMap(s => s.values).filter(v => v != null);
  if (!vals.length) return `<div class="nodata">${esc(o.empty || '该周期暂无数据')}</div>`;
  let min = o.min ?? (o.zero === false ? Math.min(...vals) : Math.min(0, ...vals)), max = o.max ?? Math.max(...vals);
  if (max <= min) max = min + 1;
  const x = i => L + (n > 1 ? i / (n - 1) : .5) * (W - L - R), y = v => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const grid = [0, .5, 1].map(f => { const v = min + (max - min) * f; return `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#2a3a4b"/><text x="${L - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end" fill="#8fa5bb" font-size="10">${fmtTick(v, o.unit)}</text>`; }).join('');
  const step = Math.ceil(n / (o.maxLabels || 12));
  const xl = labels.map((lb, i) => (i % step === 0 || i === n - 1) ? `<text x="${x(i).toFixed(1)}" y="${H - 9}" text-anchor="middle" fill="#8fa5bb" font-size="10">${esc(lb)}</text>` : '').join('');
  const body = series.map(s => {
    let d = '', pen = false, dots = '';
    s.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `; pen = true; dots += `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${n > 40 ? 1.6 : 3}" fill="${s.color}"><title>${esc(labels[i])} · ${esc(s.name)} ${v}${esc(o.unit || '')}</title></circle>`; });
    const got = s.values.filter(v => v != null), avg = got.length ? got.reduce((a, b) => a + b, 0) / got.length : null;
    const avgLine = o.avg && avg != null && got.length > 1 ? `<line x1="${L}" x2="${W - R}" y1="${y(avg).toFixed(1)}" y2="${y(avg).toFixed(1)}" stroke="${s.color}" stroke-dasharray="4 4" opacity=".55"/><text x="${W - R}" y="${(y(avg) - 4).toFixed(1)}" text-anchor="end" fill="${s.color}" font-size="10">均值 ${fmtTick(avg, o.unit)}</text>` : '';
    return `<path d="${d.trim()}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}${avgLine}`;
  }).join('');
  const legend = series.length > 1 ? `<div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  return `<div class="chartwrap"><svg class="lc" viewBox="0 0 ${W} ${H}" role="img">${grid}${xl}${body}</svg></div>${legend}`;
}
/* 柱状图（DOM）：o.days 给出每根柱对应的日期则可点击跳到当天 */
function barChart(values, labels, o = {}) {
  const max = Math.max(o.minMax || 10, ...values.map(v => v || 0));
  const tag = i => (o.days && o.days[i] ? `button type="button" data-act="goday" data-value="${o.days[i]}"` : 'div');
  return `<div class="chart ${values.length > 16 ? 'dense' : ''}" style="height:${o.h || 120}px">${values.map((v, i) => `<${tag(i)} class="cbar" title="${esc(labels[i])} · ${v ?? '—'}${esc(o.unit || '')}"><i style="height:${Math.max(2, (v || 0) / max * 100)}%;background:${o.color ? o.color(i, v) : '#82cdb5'}"></i><small>${esc(labels[i])}</small></${o.days && o.days[i] ? 'button' : 'div'}>`).join('')}</div>`;
}
/* 对比卡：本期 vs 上期 */
function cmpCard(name, cur, prev, o = {}) {
  const f = v => v == null ? '—' : (o.fmt ? o.fmt(v) : v);
  let delta;
  if (cur != null && prev != null) { const d = +(cur - prev).toFixed(1); delta = d === 0 ? '<small class="muted">与上期持平</small>' : `<small class="${(o.lowerBetter ? d < 0 : d > 0) ? 'up' : 'down'}">${d > 0 ? '↑' : '↓'} ${o.fmt ? o.fmt(Math.abs(d)) : Math.abs(d)}${o.unit || ''}</small><small class="muted"> · 上期 ${f(prev)}</small>`; }
  else delta = `<small class="muted">上期 ${f(prev)}</small>`;
  return `<div class="metric"><small>${name}</small><b>${f(cur)}${cur != null && o.unit ? `<small class="unit">${o.unit}</small>` : ''}</b>${delta}</div>`;
}

/* 洞察：最近 90 天里精力 / 手机与完成率的关系（样本不足时不下结论） */
function insights() {
  const t = today(), rows = [];
  for (let d = addDays(t, -89); d <= t; d = addDays(d, 1)) { const di = dayItems(d); if (!di.total) continue; const dd = dailyOf(d); rows.push({ d, rate: di.done / di.total * 100, energy: dd.energy ?? null, phone: dd.phone ?? null }); }
  const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null, out = [];
  const hi = rows.filter(r => r.energy >= 7), lo = rows.filter(r => r.energy != null && r.energy <= 4);
  if (hi.length >= 5 && lo.length >= 5) out.push(`精力 ≥7 的日子平均完成率 ${avg(hi.map(r => r.rate))}%，精力 ≤4 的日子 ${avg(lo.map(r => r.rate))}%（各 ${hi.length} / ${lo.length} 天）`);
  const ph = rows.filter(r => r.phone != null).sort((a, b) => a.phone - b.phone);
  if (ph.length >= 10) { const med = ph[Math.floor(ph.length / 2)].phone, low = ph.filter(r => r.phone <= med), high = ph.filter(r => r.phone > med); if (low.length >= 5 && high.length >= 5) out.push(`手机 ≤${med}h 的日子平均完成率 ${avg(low.map(r => r.rate))}%，>${med}h 的日子 ${avg(high.map(r => r.rate))}%`); }
  const both = rows.filter(r => r.energy != null && r.phone != null);
  if (both.length >= 10) { const r = pearson(both.map(x => x.phone), both.map(x => x.energy)); if (r != null) out.push(`手机时长与精力的相关系数 ${r.toFixed(2)}：${Math.abs(r) < .2 ? '基本无关' : r < 0 ? '手机用得多的日子精力偏低' : '手机用得多的日子精力反而偏高'}（${both.length} 天样本）`); }
  return { out, n: rows.length, withE: rows.filter(r => r.energy != null).length, withP: rows.filter(r => r.phone != null).length };
}
function pearson(xs, ys) {
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}
/* 星期分析：默认最近 90 天 */
function weekdayStats(range = { start: addDays(today(), -89), end: today() }) {
  const s = stats(), t = today(), acc = Array.from({ length: 7 }, () => ({ rate: [], e: [], p: [], xp: 0 }));
  for (let d = range.start; d <= range.end && d <= t; d = addDays(d, 1)) { const w = parse(d).getDay(), di = dayItems(d), dd = dailyOf(d); if (di.total) acc[w].rate.push(di.done / di.total * 100); if (dd.energy) acc[w].e.push(dd.energy); if (dd.phone != null) acc[w].p.push(dd.phone); acc[w].xp += s.perDay.get(d) || 0; }
  const avg = a => a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : null;
  return [1, 2, 3, 4, 5, 6, 0].map(w => ({ w, name: '周' + WD[w], rate: acc[w].rate.length ? Math.round(avg(acc[w].rate)) : null, energy: avg(acc[w].e), phone: avg(acc[w].p), xp: acc[w].xp, n: acc[w].rate.length }));
}
/* 时段分析：只统计带时刻的记录（当天即时打卡、勾选完成的任务） */
function timeOfDay() {
  const from = addDays(today(), -89), slots = [['清晨 5–9', 5, 9], ['上午 9–12', 9, 12], ['下午 12–18', 12, 18], ['晚间 18–23', 18, 23], ['深夜 23–5', 23, 29]], counts = slots.map(() => 0); let n = 0;
  const put = iso => { if (iso.slice(0, 10) < from) return; let h = +iso.slice(11, 13); if (h < 5) h += 24; const i = slots.findIndex(sl => h >= sl[1] && h < sl[2]); if (i >= 0) { counts[i]++; n++; } };
  for (const v of Object.values(db.logs)) if (v && typeof v === 'object' && v.at) put(v.at);
  for (const x of db.tasks) if (x.done && x.doneAt) put(x.doneAt);
  return { slots: slots.map((sl, i) => [sl[0], counts[i]]), n };
}
/* 时间投入（估算 = 已完成任务的预计时长 + 已打卡习惯的单次时长；实际 = 任务填写的实际用时） */
function rootOf(id) { let n = db.nodes.find(x => x.id === id), guard = 0; while (n && n.parent && guard++ < 30) { const p = db.nodes.find(x => x.id === n.parent); if (!p) break; n = p; } return n || null; }
function investment(range) {
  const byRoot = new Map(), byHabit = new Map(), byWd = Array(7).fill(0); let est = 0, act = 0;
  const add = (map, key, v) => map.set(key, (map.get(key) || 0) + v);
  for (const x of db.tasks) if (x.done && inRange(x.date, range)) { const v = x.duration || 0; est += v; act += x.actual || 0; byWd[parse(x.date).getDay()] += v; const r = x.goal ? rootOf(x.goal) : null; if (v) add(byRoot, r ? r.id : '', v); }
  for (const h of db.habits) { if (!h.duration) continue; const days = logsFor(h).filter(d => inRange(d, range)); const v = days.length * h.duration; if (!v) continue; est += v; days.forEach(d => { byWd[parse(d).getDay()] += h.duration; }); add(byHabit, h.id, v); const link = db.nodes.find(n => n.type === 'habit' && n.link === h.id); const r = link ? rootOf(link.id) : null; add(byRoot, r ? r.id : '', v); }
  const name = id => id ? (db.nodes.find(n => n.id === id)?.name || '（已删除的目标）') : '未关联目标';
  return { est, act, byRoot: [...byRoot].sort((a, b) => b[1] - a[1]).map(([id, v]) => ({ id, name: name(id), v, color: db.nodes.find(n => n.id === id)?.color || '#8fa5bb' })), byHabit: [...byHabit].sort((a, b) => b[1] - a[1]).map(([id, v]) => ({ id, name: db.habits.find(h => h.id === id)?.name || '', v, color: db.habits.find(h => h.id === id)?.color || '#8fa5bb' })), byWd };
}
/* 目标进度历史（来自每日快照）；最多 60 个采样点 */
function goalHistory(goals, range) {
  const t = today(), dates = []; for (let d = range.start; d <= range.end && d <= t; d = addDays(d, 1)) dates.push(d);
  const step = Math.max(1, Math.ceil(dates.length / 60)), sampled = dates.filter((_, i) => i % step === 0 || i === dates.length - 1);
  return { labels: sampled.map(d => d.slice(5)), series: goals.map(g => ({ name: g.name, color: g.color, values: sampled.map(d => db.snapshots[d]?.g?.[g.id] ?? null) })) };
}
function records(range) {
  const s = stats(), inR = d => !range || inRange(d, range); let bestDay = null, mostActions = null, topEnergy = null, lowPhone = null;
  const weeks = new Map();
  for (const [d, v] of s.perDay) { if (!inR(d)) continue; if (!bestDay || v > bestDay[1]) bestDay = [d, v]; const k = monday(d); weeks.set(k, (weeks.get(k) || 0) + v); const n = actionsOn(d); if (!mostActions || n > mostActions[1]) mostActions = [d, n]; }
  let bestWeek = null; for (const [k, v] of weeks) if (!bestWeek || v > bestWeek[1]) bestWeek = [k, v];
  for (const [d, v] of Object.entries(db.daily)) { if (!inR(d)) continue; if (v.energy && (!topEnergy || v.energy > topEnergy[1])) topEnergy = [d, v.energy]; if (v.phone != null && (!lowPhone || v.phone < lowPhone[1])) lowPhone = [d, v.phone]; }
  return { bestDay, bestWeek, mostActions, longest: s.bestStreak, topEnergy, lowPhone };
}
/* 成长时间线：升级日期由每日 XP 累加反推；勋章取获得日期 */
function timeline() {
  const s = stats(), items = []; let cum = 0, lv = 1;
  for (const d of [...s.perDay.keys()].sort()) { cum += s.perDay.get(d); const l = levelInfo(cum); while (lv < l.level) { lv++; const st = STAGES.find(x => x[0] === lv); items.push({ d, text: `升到 Lv.${lv}${st ? ` · 进入「${st[1]}」阶段` : ''}`, icon: st ? st[2] : '▲', kind: 'level' }); } }
  for (const b of BADGES) if (db.achievements[b.id]) items.push({ d: db.achievements[b.id], text: `获得勋章「${b.name}」`, icon: b.icon, kind: 'badge' });
  return items.sort((a, b) => b.d.localeCompare(a.d) || (a.kind === 'level' ? -1 : 1));
}
function timelinePanel() {
  const items = timeline(), show = items.slice(0, 12);
  return `<div class="panel"><div class="row between"><h3 style="margin:0">成长时间线 · ${items.length} 个节点</h3><small class="muted">升级日期由每日经验值反推</small></div>${show.length ? `<div class="tl">${show.map(i => `<div class="tli ${i.kind}"><small class="muted">${esc(i.d)}</small><span class="ico">${i.icon}</span><span>${esc(i.text)}</span></div>`).join('')}</div>${items.length > show.length ? `<details class="hist" style="margin-top:8px"><summary class="muted">更早的 ${items.length - show.length} 个</summary><div class="tl">${items.slice(12).map(i => `<div class="tli ${i.kind}"><small class="muted">${esc(i.d)}</small><span class="ico">${i.icon}</span><span>${esc(i.text)}</span></div>`).join('')}</div></details>` : ''}` : '<p class="muted" style="margin-top:8px">还没有升级或勋章记录。</p>'}</div>`;
}
/* 习惯 12 周小热力图 */
function habitHeat(h) {
  const t = today(), start = monday(addDays(t, -83)); let cells = '';
  for (let i = 0; i < 84; i++) { const d = addDays(start, i), on = logged(h.id, d), dd = due(h, d) && d <= t; cells += `<i style="grid-column:${Math.floor(i / 7) + 1};grid-row:${i % 7 + 1};background:${on ? h.color : dd ? '#2a3a4b' : 'transparent'}" title="${d}${on ? ' ✓' : ''}"></i>`; }
  return `<div class="mini-heat">${cells}</div>`;
}
const allTasksUnder = id => { const ids = descendants(id); ids.add(id); return db.tasks.filter(t => ids.has(t.goal)); };
const levelAt = date => { const s = stats(); let cum = 0; for (const [d, v] of s.perDay) if (d <= date) cum += v; return levelInfo(cum); };

/* ---------- 视图：数据中心 ---------- */
function dataPage() {
  const s = dataScope, t = today(), { range, prevR, partial, n: partN } = compareRanges(s, day);
  const cur = bucketMetrics(range), prev = bucketMetrics(prevR), bks = buckets(s, day), ms = bks.map(bucketMetrics), labels = bks.map(b => b.label), days = bks.map(b => b.day);
  const elapsed = Math.max(0, cur.days), inv = investment(range), ins = insights(), wd = weekdayStats(s === 'week' ? undefined : range), tod = timeOfDay(), rec = records(range);
  const missing = []; if (s !== 'year') for (let d = range.start; d <= range.end && d <= t; d = addDays(d, 1)) { const dd = dailyOf(d); if (dd.energy == null || dd.phone == null) missing.push(d); }
  const goals = db.nodes.filter(n => n.scope === s && overlaps(n, range)).sort((a, b) => progress(b) - progress(a)), gh = goalHistory(goals.slice(0, 6), range);
  const snapDays = Object.keys(db.snapshots).length, ago30 = addDays(t, -30), snapOld = snapshotAt(ago30);
  const activeGoals = db.nodes.filter(n => inRange(t, n)).map(n => ({ n, now: progress(n), then: snapOld?.g?.[n.id] })).filter(g => g.then != null);
  const years = db.nodes.filter(n => n.scope === 'year' && overlaps(n, range));
  const pr = (a, b) => a == null ? '—' : a + (b || '');
  const periodTitle = s === 'week' ? `${rangeText(range.start, range.end)}（日历周）` : periodText(s, day);
  return header('DATA CENTER', `数据中心 · ${esc(periodTitle)}`, '趋势 · 时间投入 · 精力与手机 · 快照 · 报告。所有数字由本机记录推导。')
    + `<div class="row between"><div class="row">${['week', 'month', 'year'].map(x => btn(LABEL[x], 'datascope', `data-value="${x}" class="${s === x ? 'active' : ''}"`)).join('')}<small class="muted">${s === 'week' ? '周 = 周一至周日的日历周' : s === 'month' ? '按天' : '按月'}</small></div>${datebar()}</div>`
    + (partial ? `<p class="tip" style="margin-top:10px">周期进行中：下方「上期」取上一周期的前 ${partN} 天（${esc(rangeText(prevR.start, prevR.end))}），与本期已过的天数对齐。</p>` : '')
    + `<div class="grid" style="margin-top:12px">${cmpCard('经验值', cur.xp, prev.xp, { unit: ' XP' })}${cmpCard('习惯完成率', cur.habitRate, prev.habitRate, { unit: '%' })}${cmpCard('任务完成率', cur.taskRate, prev.taskRate, { unit: '%' })}${cmpCard('活跃天数', cur.active, prev.active, { unit: ' 天' })}${cmpCard('完整的一天', cur.full, prev.full, { unit: ' 天' })}${cmpCard('精力均值', cur.energy, prev.energy, { unit: '/10' })}${cmpCard('手机均值', cur.phone, prev.phone, { unit: ' h/天', lowerBetter: true })}${cmpCard('估算投入', cur.estMin, prev.estMin, { fmt: v => (v / 60).toFixed(1), unit: ' h' })}</div>`
    + `<div class="cols2"><div class="panel"><h3>完成率趋势</h3>${lineChart([{ name: '习惯', color: '#82cdb5', values: ms.map(m => m.habitRate) }, { name: '任务', color: '#85baf3', values: ms.map(m => m.taskRate) }, { name: '合计', color: '#ebc58e', values: ms.map(m => m.rate) }], labels, { min: 0, max: 100, unit: '%' })}</div>
<div class="panel"><h3>经验值</h3>${barChart(ms.map(m => m.xp), labels, { days, unit: ' XP', color: (i, v) => (bks[i].day === t ? '#ebc58e' : '#82cdb5') })}<small class="muted">本期合计 ${cur.xp} XP${elapsed ? ` · 日均 ${Math.round(cur.xp / elapsed)}` : ''}</small></div></div>`
    + `<div class="cols2"><div class="panel"><div class="row between"><h3 style="margin:0">精力能量值</h3><small class="muted">记录 ${cur.eN} 天${cur.energy != null ? ` · 均值 ${cur.energy}` : ''}</small></div>${lineChart([{ name: '精力', color: '#ebc58e', values: ms.map(m => m.energy) }], labels, { min: 1, max: 10, avg: true, empty: '还没有精力记录。在「个人日程」每天点选 1–10。' })}</div>
<div class="panel"><div class="row between"><h3 style="margin:0">手机使用时长</h3><small class="muted">记录 ${cur.pN} 天${cur.phone != null ? ` · 均值 ${cur.phone} h` : ''}</small></div>${lineChart([{ name: '手机', color: '#eb9e9b', values: ms.map(m => m.phone) }], labels, { min: 0, unit: 'h', avg: true, empty: '还没有手机时长记录。在「个人日程」每天填写小时数。' })}</div></div>`
    + `<div class="panel"><div class="row between"><h3 style="margin:0">洞察 · 最近 90 天</h3><small class="muted">有安排的 ${ins.n} 天中，精力记录 ${ins.withE} 天，手机记录 ${ins.withP} 天</small></div>${ins.out.length ? ins.out.map(x => `<div class="task"><span>💡</span><span style="flex:1">${esc(x)}</span></div>`).join('') : '<p class="muted" style="margin-top:8px">样本还不够（每组至少 5 天）。坚持记录精力和手机时长，这里会出现它们与完成率的关系。</p>'}${missing.length ? `<div class="row" style="margin-top:10px"><small class="muted">本期有 ${missing.length} 天缺精力或手机记录</small>${btn('去补录 ' + missing[missing.length - 1].slice(5), 'goday', `data-value="${missing[missing.length - 1]}" class="mini"`)}</div>` : ''}</div>`
    + `<div class="cols2"><div class="panel"><div class="row between"><h3 style="margin:0">星期分析</h3><small class="muted">${s === 'week' ? '最近 90 天' : '本期'}</small></div><div class="wdgrid">${wd.map(w => `<div class="wdc"><b>${w.name}</b><div class="bar vert"><i style="height:${w.rate ?? 0}%"></i></div><small>${pr(w.rate, '%')}</small><small class="muted">精力 ${pr(w.energy)}</small><small class="muted">手机 ${pr(w.phone, 'h')}</small></div>`).join('')}</div><small class="muted">柱高 = 平均完成率；下方为该星期的精力与手机均值。</small></div>
<div class="panel"><div class="row between"><h3 style="margin:0">时段分析</h3><small class="muted">最近 90 天 · ${tod.n} 条带时刻的记录</small></div>${tod.n ? tod.slots.map(([nm, c]) => `<div class="row between"><span>${nm}</span><small>${c} 次 · ${pct(c, tod.n)}%</small></div>${bar(pct(c, tod.n), '#8ccdd9')}`).join('') : '<p class="muted" style="margin-top:8px">当天即时打卡与勾选完成的任务会记录时刻，之后在这里看到你最常行动的时段。</p>'}</div></div>`
    + `<div class="panel"><div class="row between"><h3 style="margin:0">时间投入 · ${esc(periodTitle)}</h3><small class="muted">估算 ${hrs(inv.est)}${inv.act ? ` · 实际记录 ${hrs(inv.act)}` : ''}</small></div><p class="tip">估算 = 已完成任务的预计时长 + 已打卡习惯的单次时长。在任务编辑里填「实际用时」可得到真实数据。</p>${inv.est ? `<div class="cols2" style="margin-top:6px"><div><small class="ey">按目标（归到年度根目标）</small>${inv.byRoot.map(r => `<div class="row between" style="margin-top:6px"><span>${esc(r.name)}</span><small>${hrs(r.v)} · ${pct(r.v, inv.est)}%</small></div>${bar(pct(r.v, inv.est), r.color)}`).join('')}</div><div><small class="ey">按习惯</small>${inv.byHabit.map(r => `<div class="row between" style="margin-top:6px"><span>${esc(r.name)}</span><small>${hrs(r.v)}</small></div>${bar(pct(r.v, inv.est), r.color)}`).join('') || '<p class="muted">习惯未设置单次时长</p>'}<small class="ey" style="display:block;margin-top:12px">按星期</small>${barChart([1, 2, 3, 4, 5, 6, 0].map(w => Math.round(inv.byWd[w] / 60 * 10) / 10), [1, 2, 3, 4, 5, 6, 0].map(w => '周' + WD[w]), { h: 70, unit: ' h', minMax: 1 })}</div></div>` : '<p class="muted">本期没有带时长的已完成任务或已打卡习惯。</p>'}</div>`
    + `<div class="panel"><div class="row between"><h3 style="margin:0">目标进度曲线</h3><small class="muted">来自每日快照 · 已有 ${snapDays} 天</small></div>${goals.length ? lineChart(gh.series, gh.labels, { min: 0, max: 100, unit: '%', maxLabels: 10, empty: '本期目标还没有快照。快照从今天起每天自动记录。' }) : `<p class="muted" style="margin-top:8px">本期没有${LABEL[s]}目标。</p>`}${activeGoals.length ? `<small class="ey" style="display:block;margin-top:14px">与 30 天前相比（${esc(ago30)}）</small>${activeGoals.map(g => `<div class="row between" style="margin-top:6px"><span><i class="dot" style="background:${g.n.color};margin-right:6px"></i>${esc(g.n.name)} <small class="muted">${LABEL[g.n.scope]}</small></span><small>${g.then}% → ${g.now}% <span class="${g.now > g.then ? 'up' : g.now < g.then ? 'down' : 'muted'}">${g.now > g.then ? '+' : ''}${g.now - g.then}</span></small></div>`).join('')}` : '<p class="tip">30 天后这里会显示每个进行中目标相比一个月前的变化。</p>'}</div>`
    + `<div class="panel"><h3>目标树总览</h3>${years.length ? years.map(y => { const months = kidsOf(y.id).filter(n => n.scope === 'month'), weeksN = descendants(y.id).size - months.length, ts = allTasksUnder(y.id), invR = inv.byRoot.find(r => r.id === y.id); return `<div class="gt"><div class="row between"><span><i class="dot" style="background:${y.color};margin-right:6px"></i><b style="font-weight:500">${esc(y.name)}</b> <small class="muted">${esc(rangeText(y.start, y.end))}</small></span><small>${progress(y)}% · ${months.length} 月目标 · ${weeksN} 周目标 · 任务 ${ts.filter(x => x.done).length}/${ts.length}${invR ? ` · ${hrs(invR.v)}` : ''}</small></div>${bar(progress(y), y.color)}<div class="row" style="gap:6px">${months.map(m => btn(`${progress(m) >= 100 ? '✓ ' : ''}${esc(m.name)} <small>${progress(m)}%</small>`, 'jump', `data-id="${esc(m.id)}" class="mini chip ${progress(m) >= 100 ? 'ok' : ''}"`)).join('') || '<small class="muted">尚未拆解为月度目标</small>'}</div></div>`; }).join('') : '<p class="muted">本期没有年度目标。</p>'}</div>`
    + `<div class="panel"><div class="row between"><h3 style="margin:0">习惯 · 最近 12 周</h3><small class="muted">亮格 = 已打卡 · 暗格 = 计划日未打卡</small></div><div class="hh">${db.habits.filter(h => !h.archived).map(h => `<div class="hhrow"><div><b style="font-weight:500;color:${h.color}">${esc(h.name)}</b><small class="muted" style="display:block">${count(h)}/${h.target} · 连续 ${streak(h)}${h.freq === 'weekly' ? ' 周' : ''}</small></div>${habitHeat(h)}</div>`).join('') || '<p class="muted">暂无习惯</p>'}</div></div>`
    + (s === 'year' ? `<div class="panel"><h3>月度汇总 · ${esc(day.slice(0, 4))}</h3><div class="tblwrap"><table class="tbl"><thead><tr><th>月</th><th>XP</th><th>打卡</th><th>习惯完成率</th><th>任务</th><th>完整日</th><th>活跃天</th><th>精力</th><th>手机 h</th><th>投入 h</th></tr></thead><tbody>${ms.map((m, i) => `<tr class="${bks[i].start > t ? 'muted' : ''}"><td>${i + 1}月</td><td>${m.xp}</td><td>${m.logs}</td><td>${pr(m.habitRate, '%')}</td><td>${m.tasksDone}/${m.tasks}</td><td>${m.full}</td><td>${m.active}/${m.days}</td><td>${pr(m.energy)}</td><td>${pr(m.phone)}</td><td>${(m.estMin / 60).toFixed(1)}</td></tr>`).join('')}</tbody></table></div></div>` : '')
    + `<div class="cols2"><div class="panel"><h3>个人纪录 · ${esc(periodTitle)}</h3>${[['单日最高经验值', rec.bestDay, v => `+${v} XP`], ['最佳一周（周一起）', rec.bestWeek, v => `+${v} XP`], ['单日最多行动', rec.mostActions, v => `${v} 项`], ['精力最高的一天', rec.topEnergy, v => `${v}/10`], ['手机用得最少的一天', rec.lowPhone, v => `${v} h`]].map(([n, r, f]) => `<div class="row between" style="padding:7px 0;border-bottom:1px solid #223241"><span>${n}</span><small>${r ? `<b style="color:var(--gold);font-weight:500">${f(r[1])}</b> · ${btn(esc(r[0]), 'goday', `data-value="${r[0]}" class="link"`)}` : '—'}</small></div>`).join('')}<div class="row between" style="padding:7px 0"><span>最长连续打卡（历史）</span><small><b style="color:var(--gold);font-weight:500">${rec.longest} 天</b></small></div></div>
<div class="panel"><h3>规划覆盖率</h3>${[['有安排的天数', cur.planned, elapsed, '天'], ['有行动记录的天数', cur.active, elapsed, '天'], ['填写每日记录的天数', Math.max(cur.eN, cur.pN), elapsed, '天'], ['任务挂到了目标', cur.tasks - cur.noGoal, cur.tasks, '项']].map(([n, a, b, u]) => `<div class="row between" style="margin-top:8px"><span>${n}</span><small>${a}/${b} ${u} · ${pct(a, b)}%</small></div>${bar(pct(a, b), '#8ccdd9')}`).join('')}<p class="tip">覆盖率低说明规划没有落到日程上；任务没挂目标则无法计入目标进度与投入。</p></div></div>`
    + aiDataPanel(s)
    + aiChatPanel()
    + `<div class="panel"><h3>报告与导出</h3><div class="row">${btn(`生成${LABEL[s]}报告（可打印 / 存为 PDF）`, 'report', 'class="primary"')}${btn('导出 Markdown 报告', 'mdreport')}${btn('复制 AI 总结提示词', 'aireport')}</div><div class="row" style="margin-top:10px"><small class="muted">CSV：</small>${btn('打卡记录', 'csv', 'data-value="logs" class="mini"')}${btn('任务', 'csv', 'data-value="tasks" class="mini"')}${btn('每日记录', 'csv', 'data-value="daily" class="mini"')}${btn('每日汇总', 'csv', 'data-value="days" class="mini"')}</div><p class="tip">报告内容按当前选择的周期生成（${esc(periodTitle)}）。CSV 为 UTF-8 带 BOM，可直接用 Numbers / Excel 打开。</p></div>`;
}

const aiDataKey = () => dataScope + '|' + periodKey(dataScope, day);
function aiDataPanel(s) {
  const key = aiDataKey(), id = 'data:' + key, lv = aiLevelData;
  return aiRegister(id, {
    title: `AI 数据分析 · ${LABEL[s]}`, level: lv, saved: db.aiNotes[key] || null, saveAct: 'aisavedata',
    task: `分析用户${LABEL[s]}数据。先用数字说明事实（含与上期对比），再指出进步与退步，分析精力、手机使用与完成率之间可能的关系（只在样本足够时下结论，并说明样本量），最后给出下一周期 3 条可执行建议。`,
    hint: '把本期的对比、趋势、星期分析、洞察等数据交给 AI 解读。结果可保存，并会出现在报告里。',
    quick: [{ label: '分析本期数据', prompt: '' }, { label: '精力与手机的规律', prompt: '只分析精力能量值、手机使用时长与完成率三者的关系与规律，给出 2 条针对性建议。' }, { label: '哪个目标最可能拖期', prompt: '基于目标进度、任务完成情况与投入时长，判断哪个目标最可能无法按期完成，说明依据并给出补救建议。' }, { label: '下周怎么安排', prompt: '基于星期分析与精力规律，给出下周每天的安排建议（哪些事放在哪天、什么时段）。' }],
    build: p => { const payload = aiAnalysisPayload(lv), user = `${p ? p + '\n\n' : ''}以下是 ${payload.period} 的数据（JSON）：\n` + JSON.stringify(payload, null, 1); return { user, preview: user }; },
  });
}

/* ---------- 报告 ---------- */
function reviewStart(k) { const i = k.indexOf('|'), s = k.slice(0, i), p = k.slice(i + 1); if (s === 'year') return isDate(p + '-01-01') ? p + '-01-01' : ''; if (s === 'month') return isDate(p + '-01') ? p + '-01' : ''; const w = weekById(p); return w ? w.start : isDate(p) ? p : ''; }
function reportData(s, d) {
  const t = today(), { range, prevR, partial, n: partN } = compareRanges(s, d), cur = bucketMetrics(range), prev = bucketMetrics(prevR), bks = buckets(s, d), ms = bks.map(bucketMetrics);
  const goals = db.nodes.filter(n => n.scope === s && overlaps(n, range)).map(n => ({ name: n.name, progress: progress(n), range: rangeText(n.start, n.end), why: n.why, note: n.note, tasks: tasksOf(n.id).length, tasksDone: tasksOf(n.id).filter(x => x.done).length }));
  const sub = s === 'year' ? 'month' : s === 'month' ? 'week' : null, subGoals = sub ? db.nodes.filter(n => n.scope === sub && overlaps(n, range)).map(n => ({ name: n.name, progress: progress(n), range: rangeText(n.start, n.end) })) : [];
  const badges = BADGES.filter(b => db.achievements[b.id] && inRange(db.achievements[b.id], range)).map(b => ({ name: b.name, icon: b.icon, at: db.achievements[b.id] }));
  const habits = db.habits.map(h => ({ name: h.name, ...dueStats(h, range), total: count(h), target: h.target, streak: streak(h) })).filter(h => h.due || h.done);
  const reviews = Object.entries(db.reviews).filter(([, r]) => r.text?.trim()).map(([k, r]) => ({ start: reviewStart(k), scope: k.slice(0, k.indexOf('|')), text: r.text.trim() })).filter(x => x.start && inRange(x.start, range)).sort((a, b) => a.start.localeCompare(b.start));
  const notes = Object.entries(db.dayNotes).filter(([k, v]) => inRange(k, range) && v.trim()).sort().map(([k, v]) => ({ date: k, note: v.trim() }));
  const end = range.end < t ? range.end : t, lv0 = levelAt(addDays(range.start, -1)), lv1 = levelAt(end);
  const tag = s === 'year' ? d.slice(0, 4) : s === 'month' ? d.slice(0, 7) : range.start;
  const ai = db.aiNotes[s + '|' + periodKey(s, d)] || null, aiReviews = reviews.length ? [] : Object.entries(db.reviews).filter(([k, r]) => r.ai && reviewStart(k) && inRange(reviewStart(k), range) && k.startsWith(s + '|')).map(([k, r]) => ({ start: reviewStart(k), ...r.ai }));
  return { scope: s, period: s === 'week' ? rangeText(range.start, range.end) : periodText(s, d), range, prevR, partial, partN, cur, prev, bks, ms, goals, subGoals, sub, badges, habits, reviews, notes, inv: investment(range), lv0, lv1, rec: records(range), wd: weekdayStats(range), ins: insights(), ai, aiReviews, generated: stamp(), fileTag: tag, tree: treeSVG(lv1, cur.rate ?? 50, Object.keys(db.achievements).length), year: s === 'year' ? d.slice(0, 4) : '' };
}
const prevLabel = r => r.partial ? `上期同段（${rangeText(r.prevR.start, r.prevR.end)}，前 ${r.partN} 天）` : '上期';
const reportTitle = r => `${r.period} · ${LABEL[r.scope]}报告`;
const dlt = (a, b, unit = '') => (a == null || b == null) ? '' : (a - b === 0 ? '（持平）' : `（上期 ${b}${unit}，${a > b ? '↑' : '↓'}${Math.abs(+(a - b).toFixed(1))}${unit}）`);
function reportMarkdown(r) {
  const c = r.cur, p = r.prev, L = [];
  L.push(`# ${reportTitle(r)}`, '', `生成于 ${r.generated} · LifeTree OS${r.partial ? `　·　周期进行中（已过 ${r.partN} 天），「上期」指${prevLabel(r)}` : ''}`, '', '## 概览',
    `- 经验值 +${c.xp} XP${dlt(c.xp, p.xp)}；等级 Lv.${r.lv0.level} → Lv.${r.lv1.level}（${r.lv1.icon} ${r.lv1.stage}）`,
    `- 习惯打卡 ${c.logs} / 应打卡 ${c.due}${c.habitRate != null ? `，完成率 ${c.habitRate}%` : ''}${dlt(c.habitRate, p.habitRate, '%')}`,
    `- 任务完成 ${c.tasksDone} / ${c.tasks}${c.taskRate != null ? `，完成率 ${c.taskRate}%` : ''}${dlt(c.taskRate, p.taskRate, '%')}`,
    `- 完整的一天 ${c.full} 天；活跃 ${c.active} / ${c.days} 天；有安排 ${c.planned} 天`,
    `- 精力均值 ${c.energy ?? '—'}/10（记录 ${c.eN} 天）${dlt(c.energy, p.energy)}；手机均值 ${c.phone ?? '—'} h/天（记录 ${c.pN} 天）${dlt(c.phone, p.phone, 'h')}`,
    `- 估算投入 ${hrs(r.inv.est)}${r.inv.act ? `，实际记录 ${hrs(r.inv.act)}` : ''}`,
    r.rec.bestDay ? `- 最佳一天 ${r.rec.bestDay[0]}（+${r.rec.bestDay[1]} XP）${r.rec.mostActions ? `；单日最多行动 ${r.rec.mostActions[1]} 项（${r.rec.mostActions[0]}）` : ''}` : '', '');
  if (r.badges.length) L.push('## 本期获得的勋章', ...r.badges.map(b => `- ${b.icon} ${b.name}（${b.at}）`), '');
  L.push(`## ${LABEL[r.scope]}目标（${r.goals.length}）`, ...(r.goals.length ? r.goals.map(g => `- ${g.progress >= 100 ? '✅' : '◻︎'} ${g.name}（${g.range}）：${g.progress}%${g.tasks ? `，任务 ${g.tasksDone}/${g.tasks}` : ''}${g.why ? `\n  - 动机：${g.why}` : ''}${g.note ? `\n  - 衡量：${g.note}` : ''}`) : ['- （无）']), '');
  if (r.sub) L.push(`## ${LABEL[r.sub]}目标（${r.subGoals.length}）`, ...(r.subGoals.length ? r.subGoals.map(g => `- ${g.progress >= 100 ? '✅' : '◻︎'} ${g.name}（${g.range}）：${g.progress}%`) : ['- （无）']), '');
  L.push('## 习惯', ...(r.habits.length ? ['| 习惯 | 打卡 / 计划 | 完成率 | 累计 | 连续 |', '|---|---|---|---|---|', ...r.habits.map(h => `| ${h.name} | ${h.done} / ${h.due} | ${pct(h.done, h.due)}% | ${h.total}/${h.target} | ${h.streak} |`)] : ['（无）']), '');
  if (r.inv.est) L.push('## 时间投入（估算）', ...r.inv.byRoot.map(x => `- ${x.name}：${hrs(x.v)}（${pct(x.v, r.inv.est)}%）`), ...(r.inv.byHabit.length ? ['', '按习惯：', ...r.inv.byHabit.map(x => `- ${x.name}：${hrs(x.v)}`)] : []), '');
  if (r.scope === 'year') L.push('## 月度汇总', '| 月 | XP | 打卡 | 习惯完成率 | 任务 | 完整日 | 活跃天 | 精力 | 手机 h | 投入 h |', '|---|---|---|---|---|---|---|---|---|---|', ...r.ms.map((m, i) => `| ${i + 1}月 | ${m.xp} | ${m.logs} | ${m.habitRate ?? '—'}${m.habitRate != null ? '%' : ''} | ${m.tasksDone}/${m.tasks} | ${m.full} | ${m.active}/${m.days} | ${m.energy ?? '—'} | ${m.phone ?? '—'} | ${(m.estMin / 60).toFixed(1)} |`), '');
  if (r.scope === 'month' || r.scope === 'week') L.push('## 每日明细', '| 日期 | XP | 完成 | 精力 | 手机 h | 策略 |', '|---|---|---|---|---|---|', ...r.ms.filter(m => m.days).map((m, i) => { const d = r.bks[i].day; return `| ${d} | ${m.xp} | ${m.logs + m.tasksDone}/${m.due + m.tasks} | ${m.energy ?? '—'} | ${m.phone ?? '—'} | ${(db.dayNotes[d] || '').replace(/\|/g, '/')} |`; }), '');
  if (r.scope !== 'week') L.push('## 星期分析', '| 星期 | 完成率 | 精力 | 手机 h | 样本天 |', '|---|---|---|---|---|', ...r.wd.map(w => `| ${w.name} | ${w.rate ?? '—'}${w.rate != null ? '%' : ''} | ${w.energy ?? '—'} | ${w.phone ?? '—'} | ${w.n} |`), '');
  if (r.ins.out.length) L.push('## 洞察（最近 90 天）', ...r.ins.out.map(x => `- ${x}`), '');
  if (r.ai) L.push(`## AI 数据分析（${r.ai.model} · ${r.ai.at}）`, r.ai.text, '');
  if (r.reviews.length) L.push('## 复盘摘录', ...r.reviews.map(x => `### ${x.start} · ${LABEL[x.scope]}复盘\n${x.text}`), '');
  if (r.aiReviews.length) L.push('## AI 复盘', ...r.aiReviews.map(x => `### ${x.start}（${x.model}）\n${x.text}`), '');
  if (r.notes.length) L.push('## 每日策略', ...r.notes.slice(0, 40).map(n => `- ${n.date}：${n.note}`), '');
  return L.filter(x => x !== null).join('\n');
}
function reportJSON(r) {
  const c = r.cur, p = r.prev;
  return { period: r.period, scope: r.scope, summary: { xp: c.xp, xpPrev: p.xp, level: `Lv.${r.lv0.level} → Lv.${r.lv1.level} ${r.lv1.stage}`, habitRate: c.habitRate, habitRatePrev: p.habitRate, taskRate: c.taskRate, taskRatePrev: p.taskRate, fullDays: c.full, activeDays: `${c.active}/${c.days}`, energyAvg: c.energy, energyDays: c.eN, phoneAvgHours: c.phone, phoneDays: c.pN, investedHours: +(r.inv.est / 60).toFixed(1) }, badges: r.badges, goals: r.goals, subGoals: r.subGoals, habits: r.habits, investmentByGoal: r.inv.byRoot.map(x => ({ name: x.name, hours: +(x.v / 60).toFixed(1) })), buckets: r.ms.map((m, i) => ({ label: r.bks[i].label, xp: m.xp, rate: m.rate, energy: m.energy, phone: m.phone })), weekday: r.scope !== 'week' ? r.wd : undefined, insights: r.ins.out, reviews: r.reviews, dayNotes: r.notes.slice(0, 40) };
}
/* 打印版报告：渲染到 #report，隐藏主界面；按钮区不打印 */
function openReport(r) {
  const c = r.cur, p = r.prev, labels = r.bks.map(b => b.label), pr = (a, u = '') => a == null ? '—' : a + u;
  const row = (n, a, b, u = '', lower) => `<tr><td>${n}</td><td><b>${pr(a, u)}</b></td><td>${pr(b, u)}</td><td class="${a != null && b != null && a !== b ? ((lower ? a < b : a > b) ? 'up' : 'down') : ''}">${a != null && b != null ? (a === b ? '持平' : `${a > b ? '↑' : '↓'} ${Math.abs(+(a - b).toFixed(1))}${u}`) : '—'}</td></tr>`;
  const html = `<div class="rp-tools noprint row between"><div class="row">${btn('← 返回', 'closereport')}${btn('🖨 打印 / 存为 PDF', 'printreport', 'class="primary"')}${btn('导出 Markdown', 'mdreport')}${btn('复制 AI 提示词', 'aireport')}</div><small class="muted">浅色排版便于打印；在打印对话框中选择「存储为 PDF」即可保存。</small></div>
<div class="rp-head"><div><div class="ey">LIFETREE OS · ${LABEL[r.scope].toUpperCase()} REPORT</div><h1>${esc(reportTitle(r))}</h1><p class="muted">${esc(rangeText(r.range.start, r.range.end))} · 生成于 ${esc(r.generated)}</p></div><div class="rp-tree">${r.tree}<div class="rp-lv">${r.lv1.icon} Lv.${r.lv1.level} ${esc(r.lv1.stage)}${r.lv1.level > r.lv0.level ? `<small>本期从 Lv.${r.lv0.level} 升级</small>` : ''}</div></div></div>
<div class="rp-metrics">${[['经验值', `+${c.xp}`, 'XP'], ['习惯完成率', pr(c.habitRate, '%'), `${c.logs}/${c.due}`], ['任务完成', `${c.tasksDone}/${c.tasks}`, pr(c.taskRate, '%')], ['完整的一天', c.full, `活跃 ${c.active}/${c.days} 天`], ['精力均值', pr(c.energy), `记录 ${c.eN} 天`], ['手机均值', pr(c.phone, ' h'), `记录 ${c.pN} 天`], ['估算投入', hrs(r.inv.est), r.inv.act ? `实际 ${hrs(r.inv.act)}` : '按预计时长'], ['勋章', r.badges.length, '本期获得']].map(([n, v, sub]) => `<div class="rp-m"><small>${n}</small><b>${v}</b><small>${sub}</small></div>`).join('')}</div>
<h2>与${r.partial ? '上期同段' : '上期'}对比</h2>${r.partial ? `<p class="muted">周期进行中（已过 ${r.partN} 天）：上期取 ${esc(rangeText(r.prevR.start, r.prevR.end))}，与本期已过天数对齐。</p>` : ''}<table class="rp-tbl"><thead><tr><th></th><th>本期</th><th>上期</th><th>变化</th></tr></thead><tbody>${row('经验值', c.xp, p.xp, ' XP')}${row('习惯完成率', c.habitRate, p.habitRate, '%')}${row('任务完成率', c.taskRate, p.taskRate, '%')}${row('活跃天数', c.active, p.active, ' 天')}${row('完整的一天', c.full, p.full, ' 天')}${row('精力均值', c.energy, p.energy)}${row('手机均值', c.phone, p.phone, ' h', true)}${row('估算投入', +(c.estMin / 60).toFixed(1), +(p.estMin / 60).toFixed(1), ' h')}</tbody></table>
<div class="rp-cols"><div><h2>完成率趋势</h2>${lineChart([{ name: '习惯', color: '#2a9d7f', values: r.ms.map(m => m.habitRate) }, { name: '任务', color: '#3b7dd8', values: r.ms.map(m => m.taskRate) }, { name: '合计', color: '#c99a3c', values: r.ms.map(m => m.rate) }], labels, { min: 0, max: 100, unit: '%' })}</div><div><h2>经验值</h2>${barChart(r.ms.map(m => m.xp), labels, { unit: ' XP', color: () => '#2a9d7f' })}</div></div>
<div class="rp-cols"><div><h2>精力能量值</h2>${lineChart([{ name: '精力', color: '#c99a3c', values: r.ms.map(m => m.energy) }], labels, { min: 1, max: 10, avg: true, empty: '本期没有精力记录' })}</div><div><h2>手机使用时长</h2>${lineChart([{ name: '手机', color: '#d9534f', values: r.ms.map(m => m.phone) }], labels, { min: 0, unit: 'h', avg: true, empty: '本期没有手机时长记录' })}</div></div>
${r.badges.length ? `<h2>本期获得的勋章</h2><div class="rp-badges">${r.badges.map(b => `<span>${b.icon} ${esc(b.name)} <small>${esc(b.at)}</small></span>`).join('')}</div>` : ''}
<h2>${LABEL[r.scope]}目标 · ${r.goals.length}</h2>${r.goals.length ? `<table class="rp-tbl"><thead><tr><th>目标</th><th>周期</th><th>进度</th><th>任务</th></tr></thead><tbody>${r.goals.map(g => `<tr><td>${esc(g.name)}${g.why ? `<br><small class="muted">${esc(g.why)}</small>` : ''}</td><td>${esc(g.range)}</td><td><div class="rp-bar"><i style="width:${g.progress}%"></i></div>${g.progress}%</td><td>${g.tasks ? `${g.tasksDone}/${g.tasks}` : '—'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">无</p>'}
${r.sub && r.subGoals.length ? `<h2>${LABEL[r.sub]}目标 · ${r.subGoals.length}</h2><div class="rp-chips">${r.subGoals.map(g => `<span class="${g.progress >= 100 ? 'ok' : ''}">${g.progress >= 100 ? '✓ ' : ''}${esc(g.name)} <b>${g.progress}%</b></span>`).join('')}</div>` : ''}
<h2>习惯</h2>${r.habits.length ? `<table class="rp-tbl"><thead><tr><th>习惯</th><th>打卡 / 计划</th><th>完成率</th><th>累计</th><th>连续</th></tr></thead><tbody>${r.habits.map(h => `<tr><td>${esc(h.name)}</td><td>${h.done} / ${h.due}</td><td>${pct(h.done, h.due)}%</td><td>${h.total}/${h.target}</td><td>${h.streak}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">无</p>'}
${r.inv.est ? `<h2>时间投入（估算 ${hrs(r.inv.est)}${r.inv.act ? ` · 实际记录 ${hrs(r.inv.act)}` : ''}）</h2><table class="rp-tbl"><tbody>${r.inv.byRoot.map(x => `<tr><td>${esc(x.name)}</td><td>${hrs(x.v)}</td><td><div class="rp-bar"><i style="width:${pct(x.v, r.inv.est)}%"></i></div>${pct(x.v, r.inv.est)}%</td></tr>`).join('')}</tbody></table>` : ''}
${r.scope === 'year' ? `<h2>月度汇总</h2><table class="rp-tbl small"><thead><tr><th>月</th><th>XP</th><th>打卡</th><th>习惯完成率</th><th>任务</th><th>完整日</th><th>活跃天</th><th>精力</th><th>手机 h</th><th>投入 h</th></tr></thead><tbody>${r.ms.map((m, i) => `<tr><td>${i + 1}月</td><td>${m.xp}</td><td>${m.logs}</td><td>${pr(m.habitRate, '%')}</td><td>${m.tasksDone}/${m.tasks}</td><td>${m.full}</td><td>${m.active}/${m.days}</td><td>${pr(m.energy)}</td><td>${pr(m.phone)}</td><td>${(m.estMin / 60).toFixed(1)}</td></tr>`).join('')}</tbody></table>` : ''}
${r.scope !== 'week' ? `<h2>星期分析</h2><table class="rp-tbl small"><thead><tr><th>星期</th><th>完成率</th><th>精力</th><th>手机 h</th><th>XP</th><th>样本天</th></tr></thead><tbody>${r.wd.map(w => `<tr><td>${w.name}</td><td>${pr(w.rate, '%')}</td><td>${pr(w.energy)}</td><td>${pr(w.phone)}</td><td>${w.xp}</td><td>${w.n}</td></tr>`).join('')}</tbody></table>` : ''}
${r.ins.out.length ? `<h2>洞察（最近 90 天）</h2><ul>${r.ins.out.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
${r.ai ? `<h2>AI 数据分析 <small class="muted">${esc(r.ai.model)} · ${esc(r.ai.at)}</small></h2><div class="rp-text rp-ai">${mdLite(r.ai.text)}</div>` : ''}
${r.rec.bestDay ? `<h2>本期纪录</h2><ul><li>最佳一天：${esc(r.rec.bestDay[0])}，+${r.rec.bestDay[1]} XP</li>${r.rec.mostActions ? `<li>单日最多行动：${r.rec.mostActions[1]} 项（${esc(r.rec.mostActions[0])}）</li>` : ''}${r.rec.topEnergy ? `<li>精力最高：${r.rec.topEnergy[1]}/10（${esc(r.rec.topEnergy[0])}）</li>` : ''}${r.rec.lowPhone ? `<li>手机用得最少：${r.rec.lowPhone[1]} h（${esc(r.rec.lowPhone[0])}）</li>` : ''}</ul>` : ''}
${r.reviews.length ? `<h2>复盘摘录</h2>${r.reviews.map(x => `<h3>${esc(x.start)} · ${LABEL[x.scope]}复盘</h3><p class="rp-text">${esc(x.text)}</p>`).join('')}` : ''}
${r.notes.length ? `<h2>每日策略</h2><ul class="rp-notes">${r.notes.slice(0, 40).map(n => `<li><small class="muted">${esc(n.date)}</small> ${esc(n.note)}</li>`).join('')}</ul>` : ''}
<p class="muted rp-foot">LifeTree OS · 本地数据，未上传任何服务器。</p>`;
  $('#report').innerHTML = html; document.body.classList.add('report-mode'); window.scrollTo(0, 0);
}
/* ---------- CSV ---------- */
const csvCell = v => { const s = str(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const toCSV = rows => '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\n');
function exportCSV(kind) {
  const t = today(); let rows, name;
  if (kind === 'logs') { rows = [['习惯', '日期', '星期', '打卡时刻', '数量', '单位', '备注']]; for (const h of db.habits) for (const d of logsFor(h)) { const v = db.logs[logKey(h.id, d)], o = v && typeof v === 'object' ? v : {}; rows.push([h.name, d, '周' + WD[parse(d).getDay()], o.at ? o.at.slice(11) : '', o.q || '', h.unit, o.n || '']); } name = '打卡记录'; }
  else if (kind === 'tasks') { rows = [['任务', '日期', '时间', '已完成', '完成时刻', '优先级', '预计分钟', '实际分钟', '所属目标', '备注']]; for (const x of [...db.tasks].sort((a, b) => a.date.localeCompare(b.date))) rows.push([x.name, x.date, x.time, x.done ? '是' : '否', x.doneAt ? x.doneAt.replace('T', ' ') : '', { high: '高', normal: '中', low: '低' }[x.priority], x.duration || '', x.actual || '', db.nodes.find(n => n.id === x.goal)?.name || '', x.note]); name = '任务'; }
  else if (kind === 'daily') { rows = [['日期', '精力(1-10)', '手机(小时)', '今日策略']]; const keys = new Set([...Object.keys(db.daily), ...Object.keys(db.dayNotes)]); for (const d of [...keys].sort()) { const o = dailyOf(d); rows.push([d, o.energy ?? '', o.phone ?? '', db.dayNotes[d] || '']); } name = '每日记录'; }
  else { rows = [['日期', '星期', 'XP', '习惯打卡', '习惯应打卡', '任务完成', '任务总数', '完整的一天', '精力', '手机(小时)', '估算投入(分钟)']]; const first = [...stats().perDay.keys(), ...Object.keys(db.daily)].sort()[0] || t; for (let d = first; d <= t; d = addDays(d, 1)) { const m = bucketMetrics({ start: d, end: d }); rows.push([d, '周' + WD[parse(d).getDay()], m.xp, m.logs, m.due, m.tasksDone, m.tasks, m.full ? '是' : '', m.energy ?? '', m.phone ?? '', m.estMin]); } name = '每日汇总'; }
  downloadFile(`LifeTree-${name}-${t}.csv`, toCSV(rows), 'text/csv;charset=utf-8'); notify(`已导出 ${name} CSV（${rows.length - 1} 行）`);
}

/* ============================================================
   AI 成长助手
   配置在服务器的 config.json 里，请求经服务器的 /api/ai 转发；密钥不会到达浏览器，界面不提供输入。
   所有请求都由用户点击触发；发送前可查看完整内容；结果（纯文本）可保存进本地数据。
   ============================================================ */
const AI_NAMES = { openai: 'ChatGPT', anthropic: 'Claude' };
/* AI 配置在服务器的 config.json 里，登录后由服务器告知是否可用；密钥不会到达浏览器 */
function aiConfig() {
  const a = server.ai;
  return a && a.enabled ? { mode: 'server', provider: a.provider, name: AI_NAMES[a.provider] || a.provider, model: a.model, about: str(a.about) } : { mode: 'off', provider: 'openai', name: '', model: '', about: '' };
}
const aiEnabled = () => aiConfig().mode !== 'off';
/* 流式调用（经服务器转发）；onToken(片段, 累计全文)；返回全文 */
async function aiStream({ system, messages, onToken, signal }) {
  const cfg = aiConfig();
  if (cfg.mode === 'off') throw Error('未配置 AI：请在服务器的 config.json 里填写');
  let res;
  try { res = await fetch('api/ai', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ system, messages: messages.map(m => ({ role: m.role, content: m.content })) }), signal }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw Error(`无法连接服务器（${e.message}）`); }
  if (!res.ok) {
    const txt = await res.text().catch(() => ''); let j = null, msg = '';
    try { j = JSON.parse(txt); msg = j.error?.message || j.message || ''; } catch { msg = txt.slice(0, 200); }
    if (res.status === 401 && j?.error === 'unauthorized') { lockApp('login', '登录已过期，请重新登录'); throw Error('登录已过期'); }
    const head = res.status === 401 || res.status === 403 ? 'AI 密钥无效或无权限' : res.status === 429 ? '请求过于频繁或额度不足' : res.status === 404 ? '接口地址或模型不存在' : `HTTP ${res.status}`;
    throw Error(head + (msg ? '：' + msg : ''));
  }
  const extract = j => cfg.provider === 'anthropic' ? (j.type === 'content_block_delta' && j.delta?.type === 'text_delta' ? j.delta.text : '') : (j.choices?.[0]?.delta?.content || '');
  if (!res.body || !(res.headers.get('content-type') || '').includes('text/event-stream')) { // 非流式响应
    const j = await res.json(); const full = cfg.provider === 'anthropic' ? (j.content || []).map(c => c.text || '').join('') : (j.choices?.[0]?.message?.content || '');
    if (j.error) throw Error(j.error.message || '服务返回错误'); onToken?.(full, full); return full;
  }
  const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '', full = '';
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    for (const line of lines) {
      const s = line.trim(); if (!s.startsWith('data:')) continue;
      const data = s.slice(5).trim(); if (!data || data === '[DONE]') continue;
      let j; try { j = JSON.parse(data); } catch { continue; }
      if (j.error) throw Error(j.error.message || '服务返回错误');
      const t = extract(j); if (t) { full += t; onToken?.(t, full); }
    }
  }
  return full;
}
function aiSystem(task) {
  const c = aiConfig();
  return '你是 LifeTree OS 内置的个人成长助手。用户提供的是应用导出的真实记录（目标、任务、习惯打卡、精力能量值 1–10、手机使用时长、每日策略、复盘等）。要求：只基于给定数据，严格区分「事实」「推测」「建议」；数据不足时直接说明，不要编造；用简体中文，结构清晰（小标题 + 要点），语气像一位冷静务实的教练，少空话。'
    + (c.about ? `\n\n关于用户：${c.about}` : '') + (task ? `\n\n本次任务：${task}` : '');
}
/* 发送级别：full 含文字（动机、备注、反思、策略）；data 只有名称与数字；anon 名称也替换为 目标A / 习惯B */
function anonymizer() { const map = new Map(); return (kind, name) => { const k = kind + '|' + name; if (!map.has(k)) { const i = [...map.keys()].filter(x => x.startsWith(kind + '|')).length; map.set(k, `${kind}${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ''}`); } return map.get(k); }; }
function aiReviewPayload(level) {
  const d = reviewData(), an = anonymizer(), nm = (k, n) => level === 'anon' ? an(k, n) : n, full = level === 'full', m = bucketMetrics(d.range), t = today();
  const days = []; for (let x = d.range.start; x <= d.range.end && x <= t && days.length < 62; x = addDays(x, 1)) { const di = dayItems(x), dd = dailyOf(x); days.push({ date: x, done: di.done, total: di.total, energy: dd.energy ?? null, phoneHours: dd.phone ?? null, ...(full && db.dayNotes[x] ? { note: db.dayNotes[x] } : {}) }); }
  return {
    period: d.period, scope: d.scope, range: d.range,
    metrics: { xp: m.xp, habitRate: m.habitRate, taskRate: m.taskRate, fullDays: m.full, activeDays: `${m.active}/${m.days}`, energyAvg: m.energy, phoneAvgHours: m.phone, investedHours: +(m.estMin / 60).toFixed(1) },
    goals: d.goals.map(g => ({ name: nm('目标', g.name), progress: g.progress, range: g.range, ...(full ? { why: g.why, note: g.note } : {}) })),
    tasks: d.tasks.map(x => ({ name: nm('任务', x.name), done: x.done, date: x.date })),
    habits: d.habits.map(h => ({ name: nm('习惯', h.name), done: h.done, due: h.due, weekly: h.weekly })),
    days, ...(full ? { reflection: d.reflection, previousReflection: d.prev } : {}),
  };
}
function aiAnalysisPayload(level) {
  const j = reportJSON(reportData(dataScope, day)), an = anonymizer(), nm = (k, n) => level === 'anon' ? an(k, n) : n;
  if (level !== 'full') { delete j.reviews; delete j.dayNotes; j.goals = j.goals.map(g => ({ name: g.name, progress: g.progress, range: g.range, tasks: g.tasks, tasksDone: g.tasksDone })); }
  if (level === 'anon') { j.goals = j.goals.map(g => ({ ...g, name: nm('目标', g.name) })); j.subGoals = j.subGoals.map(g => ({ ...g, name: nm('目标', g.name) })); j.habits = j.habits.map(h => ({ ...h, name: nm('习惯', h.name) })); j.investmentByGoal = j.investmentByGoal.map(x => ({ ...x, name: x.name === '未关联目标' ? x.name : nm('目标', x.name) })); }
  return j;
}
/* 面板状态（内存）：按 id 区分，页面重绘时从状态恢复，流式输出直接写入 DOM */
const aiState = {};
const aiSt = id => aiState[id] || (aiState[id] = { status: 'idle', text: '', error: '', messages: [], preview: '', prompt: '' });
function mdLite(s) { // 极简 Markdown：标题 / 列表 / 粗体 / 段落
  const lines = esc(s).split('\n'), out = []; let inList = false;
  for (const raw of lines) {
    const l = raw.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    const h = /^(#{1,4})\s+(.*)/.exec(l), li = /^\s*(?:[-*•]|\d+[.、)])\s+(.*)/.exec(l);
    if (li) { if (!inList) { out.push('<ul>'); inList = true; } out.push(`<li>${li[1]}</li>`); continue; }
    if (inList) { out.push('</ul>'); inList = false; }
    if (h) out.push(`<h4>${h[2]}</h4>`); else if (l.trim()) out.push(`<p>${l}</p>`);
  }
  if (inList) out.push('</ul>');
  return out.join('');
}
const aiModelBadge = () => { const c = aiConfig(); return `<small class="ai-badge" title="经服务器转发">${esc(c.name)} · ${esc(c.model)}</small>`; };
/* 通用 AI 面板。o = { title, task, level, build(prompt) → { user, preview }, quick: [{label, prompt}], saved: {text, at, model}|null, saveAct, insertAct, followUp:boolean } */
function aiPanel(id, o) {
  const st = aiSt(id), cfg = aiConfig(), key = esc(id);
  if (cfg.mode === 'off') return `<div class="panel ai off"><div class="row between"><h3 style="margin:0">✦ ${o.title}</h3><small class="muted">未配置</small></div><p class="tip">在服务器的 config.json 里填写 AI 配置即可启用（支持 ChatGPT / Claude），密钥只保存在服务器上。${btn('配置说明', 'nav', 'data-value="settings" class="mini"')}</p>${o.fallback || ''}</div>`;
  const running = st.status === 'running', text = st.text || (st.status === 'idle' && o.saved ? o.saved.text : '');
  const showSaved = st.status === 'idle' && o.saved;
  return `<div class="panel ai" id="ai-${key}"><div class="row between"><h3 style="margin:0">✦ ${o.title}</h3><div class="row">${aiModelBadge()}<small class="muted">发送级别：${AI_LEVELS[o.level]}</small></div></div>
<div class="row" style="margin-top:10px">${(o.quick || []).map((q, i) => btn(esc(q.label), 'airun', `data-id="${key}" data-q="${i}" class="mini ${i === 0 ? 'primary' : ''}" ${running ? 'disabled' : ''}`)).join('')}${running ? btn('■ 停止', 'aistop', `data-id="${key}" class="mini danger"`) : ''}</div>
${st.status === 'error' ? `<p class="late" style="margin-top:10px">${esc(st.error)}</p>` : ''}
${text ? `<div class="ai-out ${running ? 'running' : ''}">${mdLite(text)}</div>` : running ? '<div class="ai-out running"><p class="muted">正在生成…</p></div>' : `<p class="tip">${esc(o.hint || '点击上方按钮开始。')}</p>`}
${showSaved ? `<small class="muted">已保存的分析 · ${esc(o.saved.at)} · ${esc(o.saved.model)}</small>` : ''}
${st.status === 'done' && st.text ? `<div class="row" style="margin-top:10px">${o.saveAct ? btn('保存结果', o.saveAct, `data-id="${key}" class="mini primary"`) : ''}${o.insertAct ? btn('插入到我的反思', o.insertAct, `data-id="${key}" class="mini"`) : ''}${btn('复制', 'aicopytext', `data-id="${key}" class="mini"`)}${btn('重新生成', 'airun', `data-id="${key}" data-q="0" class="mini"`)}</div>` : ''}
${o.followUp !== false && st.messages.length ? `<div class="row" style="margin-top:10px"><input class="ai-ask" data-id="${key}" placeholder="追问，例如：为什么周三完成率最低？" ${running ? 'disabled' : ''} style="flex:1;min-width:200px">${btn('发送', 'aiask', `data-id="${key}" class="mini" ${running ? 'disabled' : ''}`)}</div>` : ''}
<details class="hist" style="margin-top:10px"><summary class="muted">查看将发送的内容${st.preview ? `（约 ${st.preview.length} 字）` : ''}</summary><pre class="ai-pre">${esc(st.preview || o.build((o.quick || [{}])[0].prompt || '').preview)}</pre></details></div>`;
}
const aiPanels = {}; // id → o（面板定义，供事件处理取 build / quick）
function aiRegister(id, o) { aiPanels[id] = o; return aiPanel(id, o); }
async function aiRun(id, prompt, followUp = false) {
  const o = aiPanels[id], st = aiSt(id); if (!o || st.status === 'running') return;
  if (followUp) { st.messages.push({ role: 'user', content: prompt }); }
  else { const b = o.build(prompt); st.messages = [{ role: 'user', content: b.user }]; st.preview = b.preview || b.user; }
  st.status = 'running'; st.text = ''; st.error = ''; st.ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null; render();
  try {
    const text = await aiStream({ system: aiSystem(o.task), messages: st.messages, signal: st.ctrl?.signal, onToken: (t, full) => { st.text = full; const el = document.querySelector(`#ai-${cssId(id)} .ai-out`); if (el) el.innerHTML = mdLite(full); } });
    st.text = text; st.messages.push({ role: 'assistant', content: text }); st.status = 'done';
  } catch (e) {
    if (e.name === 'AbortError') { st.status = st.text ? 'done' : 'idle'; if (st.text) st.messages.push({ role: 'assistant', content: st.text }); }
    else { st.status = 'error'; st.error = e.message; st.messages = st.messages.filter(m => m.role !== 'user' || st.messages.indexOf(m) < st.messages.length - 1 || !followUp); }
  }
  st.ctrl = null; render();
}
const cssId = id => id.replace(/[^\w-]/g, m => '\\' + m);
function aiSave(id, into) { const st = aiSt(id); if (!st.text) return; const note = { text: st.text, model: aiConfig().model, at: stamp() }; into(note); save(); notify('AI 分析已保存'); }
/* 结构化建议：宽松解析模型返回的 JSON 数组（允许代码块与前后说明文字） */
function parseSuggestions(text) {
  const m = /\[[\s\S]*\]/.exec(text.replace(/```(?:json)?/gi, '')); if (!m) return [];
  try { const arr = JSON.parse(m[0]); return Array.isArray(arr) ? arr.filter(x => x && typeof x === 'object' && str(x.name).trim()).slice(0, 12) : []; } catch { return []; }
}
/* AI 拆解建议：年 → 月目标、月 → 周目标（放入当前周期）、周 → 每日任务；勾选后才创建 */
function aiSuggest(n) {
  if (!aiEnabled()) { notify('未配置 AI'); return; }
  let kind, targetText, extra = '';
  if (n.scope === 'year') { const mb = inRange(day, n) ? bounds('month', day) : bounds('month', n.start); kind = { label: '月度目标', scope: 'month', range: mb }; targetText = `目标月份：${periodText('month', mb.start)}`; }
  else if (n.scope === 'month') { const w = currentWeek(); if (!w || !overlaps(w, n)) { notify('请先在周度视图创建一个与该月目标重叠的周期'); return; } kind = { label: '周度目标', scope: 'week', week: w, range: { start: w.start, end: w.end } }; targetText = `目标周期：${weekTitle(w)}`; }
  else { const w = weekById(n.week) || { start: n.start, end: n.end, name: '' }; kind = { label: '每日任务', scope: 'task', range: { start: w.start, end: w.end }, days: weekDays(w) }; targetText = `周期：${rangeText(w.start, w.end)}，可选日期：${kind.days.join('、')}`; extra = '每项格式 {"name": "任务名", "dates": ["YYYY-MM-DD", ...], "duration": 分钟数}；一条任务可对应多个日期。'; }
  const kids = kidsOf(n.id).map(k => k.name), parent = n.parent ? db.nodes.find(x => x.id === n.parent) : null;
  const user = `上级目标：${n.name}（${LABEL[n.scope]}，${rangeText(n.start, n.end)}）\n${n.why ? `动机：${n.why}\n` : ''}${n.note ? `衡量标准：${n.note}\n` : ''}${parent ? `它所属的更高层目标：${parent.name}\n` : ''}${kids.length ? `已有的子目标：${kids.join('、')}\n` : ''}${targetText}\n\n请给出 3–6 个${kind.label}建议，要具体、可衡量、与上级目标直接相关，避免与已有子目标重复。${extra || '每项格式 {"name": "名称", "note": "衡量标准（一句话）"}。'}\n只返回一个 JSON 数组，不要其他文字。`;
  const d = $('#dlg'); if (d.open) d.close();
  d.innerHTML = `<form id="form"><h2>✦ AI 建议 · ${esc(kind.label)}</h2><small class="muted">${esc(targetText)} · ${aiModelBadge()}</small><div id="aisug" class="ai-out running" style="margin-top:12px"><p class="muted">正在生成…</p></div><div class="row" style="margin-top:20px;justify-content:flex-end"><button type="button" id="cancel">取消</button><button class="primary" type="submit" id="aisugok" disabled>创建选中的项</button></div></form>`;
  d.showModal(); $('#cancel').onclick = () => { ctrl?.abort(); d.close(); };
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null; let items = [];
  $('#form').onsubmit = e => {
    e.preventDefault(); const f = new FormData(e.target), picked = f.getAll('pick').map(Number);
    if (!picked.length) { alert('请至少勾选一项'); return; }
    let made = 0;
    picked.forEach(i => {
      const it = items[i], name = str(f.get('name' + i)).trim() || str(it.name).trim(); if (!name) return;
      if (kind.scope === 'task') { const dates = (Array.isArray(it.dates) ? it.dates : []).filter(x => isDate(x) && inRange(x, kind.range)); (dates.length ? dates : [kind.days.find(x => x >= today()) || kind.days[0]]).forEach(x => { db.tasks.push({ id: uid(), name, date: x, time: '', done: false, note: '', priority: 'normal', goal: n.id, duration: int(it.duration), doneAt: '', actual: 0 }); made++; }); if (n.type === 'manual') n.type = 'group'; }
      else { db.nodes.push({ id: uid(), name, why: '', note: str(it.note).slice(0, 300), scope: kind.scope, start: kind.range.start, end: kind.range.end, week: kind.week ? kind.week.id : '', parent: n.id, color: n.color, type: 'group', progress: 0, link: '' }); made++; }
    });
    d.close(); if (kind.scope === 'task') { scope = 'day'; if (kind.week) weekId = kind.week.id; } else { scope = kind.scope; if (kind.week) weekId = kind.week.id; day = inRange(day, kind.range) ? day : kind.range.start; }
    selected = kind.scope === 'task' ? n.id : null; saveUI(); save(); notify(`已创建 ${made} 项`);
  };
  aiStream({ system: aiSystem('根据上级目标给出拆解建议，只输出 JSON 数组'), messages: [{ role: 'user', content: user }], signal: ctrl?.signal, onToken: (t, full) => { const el = $('#aisug'); if (el) el.innerHTML = `<pre class="ai-pre">${esc(full)}</pre>`; } })
    .then(text => {
      items = parseSuggestions(text); const el = $('#aisug'); if (!el) return; el.classList.remove('running');
      if (!items.length) { el.innerHTML = `<p class="late">没有解析出建议。原始回复：</p><pre class="ai-pre">${esc(text)}</pre>`; return; }
      el.innerHTML = items.map((it, i) => `<label class="ai-sug"><input type="checkbox" name="pick" value="${i}" checked><div style="flex:1"><input name="name${i}" value="${esc(it.name)}" maxlength="80"><small class="muted">${esc(kind.scope === 'task' ? `${(Array.isArray(it.dates) ? it.dates.filter(isDate) : []).map(x => x.slice(5)).join('、') || '日期未指定 → 周期内最近一天'}${it.duration ? ` · ${int(it.duration)} 分钟` : ''}` : (it.note || ''))}</small></div></label>`).join('');
      const ok = $('#aisugok'); if (ok) ok.disabled = false;
    })
    .catch(e => { const el = $('#aisug'); if (el && e.name !== 'AbortError') el.innerHTML = `<p class="late">${esc(e.message)}</p>`; });
}
/* 成长助手对话（数据中心底部）：上下文 = 当前统计摘要 + 进行中目标 + 最近复盘 */
function aiChatContext() {
  const s = stats(), t = today(), l = s.level, goals = db.nodes.filter(n => inRange(t, n)).map(n => `${LABEL[n.scope]}「${n.name}」${progress(n)}%`).slice(0, 20);
  const recent = Object.entries(db.reviews).filter(([, r]) => r.text?.trim()).map(([k, r]) => ({ k, start: reviewStart(k), text: r.text.trim().slice(0, 600) })).filter(x => x.start).sort((a, b) => b.start.localeCompare(a.start)).slice(0, 2);
  const m30 = bucketMetrics({ start: addDays(t, -29), end: t });
  return `今天 ${t}。用户当前 Lv.${l.level}（${l.stage}），累计 ${s.total} XP，连续活跃 ${s.active} 天，最长连击 ${s.bestStreak}。最近 30 天：习惯完成率 ${m30.habitRate ?? '—'}%，任务完成率 ${m30.taskRate ?? '—'}%，完整的一天 ${m30.full}，精力均值 ${m30.energy ?? '—'}，手机均值 ${m30.phone ?? '—'} 小时。\n进行中的目标：${goals.join('；') || '无'}。\n${aiLevelData === 'full' && recent.length ? '最近的复盘：\n' + recent.map(x => `- ${x.start}：${x.text}`).join('\n') : ''}`;
}
function aiChatPanel() {
  const st = aiSt('chat'), cfg = aiConfig(), running = st.status === 'running';
  if (cfg.mode === 'off') return '';
  const quick = ['根据最近 30 天的数据，我最该改进的一件事是什么？', '我的精力和手机使用有什么规律？', '帮我规划下一周：哪些目标优先？', '哪个进行中的目标最可能拖期？为什么？'];
  return `<div class="panel ai" id="ai-chat"><div class="row between"><h3 style="margin:0">✦ 成长助手</h3><div class="row">${aiModelBadge()}<small class="muted">上下文：统计摘要 + 进行中目标${aiLevelData === 'full' ? ' + 最近复盘' : ''}</small></div></div>
<div class="row" style="margin-top:10px">${quick.map((q, i) => btn(esc(q), 'aichatq', `data-q="${i}" class="mini" ${running ? 'disabled' : ''}`)).join('')}</div>
<div class="ai-chat">${st.messages.filter(m => m.role !== 'system').map((m, i) => `<div class="msg ${m.role}">${m.role === 'user' ? esc(m.content) : mdLite(m.content)}</div>`).join('')}${running ? `<div class="msg assistant running" id="ai-chat-live">${st.text ? mdLite(st.text) : '<p class="muted">思考中…</p>'}</div>` : ''}${st.status === 'error' ? `<p class="late">${esc(st.error)}</p>` : ''}</div>
<div class="row" style="margin-top:10px"><input class="ai-ask" id="ai-chat-input" placeholder="问我任何关于你记录的问题…" ${running ? 'disabled' : ''} style="flex:1;min-width:200px">${running ? btn('■ 停止', 'aistop', 'data-id="chat" class="mini danger"') : btn('发送', 'aichat', 'class="mini primary"')}${st.messages.length ? btn('清空对话', 'aichatclear', 'class="mini"') : ''}</div>
<details class="hist" style="margin-top:8px"><summary class="muted">查看随对话发送的上下文</summary><pre class="ai-pre">${esc(aiChatContext())}</pre></details></div>`;
}
async function aiChat(text) {
  const st = aiSt('chat'); if (!text.trim() || st.status === 'running') return;
  st.messages.push({ role: 'user', content: text.trim() }); st.status = 'running'; st.text = ''; st.error = ''; st.ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null; render();
  try {
    const out = await aiStream({ system: aiSystem('与用户对话，回答关于其成长记录的问题。以下是当前上下文：\n' + aiChatContext()), messages: st.messages.slice(-12), signal: st.ctrl?.signal, onToken: (t, full) => { st.text = full; const el = $('#ai-chat-live'); if (el) el.innerHTML = mdLite(full); } });
    st.messages.push({ role: 'assistant', content: out }); st.status = 'done';
  } catch (e) { if (e.name === 'AbortError') { if (st.text) st.messages.push({ role: 'assistant', content: st.text }); st.status = 'done'; } else { st.status = 'error'; st.error = e.message; st.messages.pop(); } }
  st.text = ''; st.ctrl = null; render();
}
async function aiTest() {
  notify('正在测试连接…');
  try { const t = await aiStream({ system: '你是连接测试助手。', messages: [{ role: 'user', content: '请只回复两个字：成功' }] }); notify(`连接成功：${t.trim().slice(0, 40) || '（空回复）'}`); }
  catch (e) { alert('连接失败：' + e.message); }
}
/* 设置页的 AI 区块：只展示状态与说明，不提供任何输入 */
function aiSettingsPanel() {
  const c = aiConfig();
  return `<div class="panel"><h3>AI 成长助手</h3><p class="tip">状态：${c.mode === 'off' ? '<span class="warn">未配置</span>' : `<span class="up">已启用</span> · ${esc(c.name)} · ${esc(c.model)}`}${c.about ? `<br>关于你：${esc(c.about)}` : ''}</p>
<p class="tip">配置方式：在服务器上编辑 <code>server/config.json</code> 的 <code>ai</code> 一节（provider 填 openai 或 anthropic，并填 apiKey），或设置环境变量 OPENAI_API_KEY / ANTHROPIC_API_KEY，然后重启服务。密钥只保存在服务器上，请求经服务器转发，不会到达浏览器。</p>
<div class="cols"><div class="f"><label>复盘发送级别</label><select id="ailevelreview">${Object.entries(AI_LEVELS).map(([k, v]) => `<option value="${k}" ${aiLevelReview === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div class="f"><label>数据分析 / 助手发送级别</label><select id="aileveldata">${Object.entries(AI_LEVELS).map(([k, v]) => `<option value="${k}" ${aiLevelData === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
<p class="tip">完整 = 含动机、备注、反思、每日策略等文字；仅数据 = 目标 / 习惯名称 + 数字；匿名 = 名称也替换为「目标A」「习惯B」。每个 AI 面板都能展开查看将发送的全部内容。</p>
<div class="row">${c.mode !== 'off' ? btn('测试连接', 'aitest') : ''}</div></div>`;
}

/* ---------- 视图：定期复盘 ---------- */
/* 复盘周期：周 = 包含 day 的自定义周期（键为周期 id；没有周期时退回日历周），年 / 月 = 日历周期 */
function reviewPeriod() {
  if (reviewScope !== 'week') {
    const b = bounds(reviewScope, day), prevB = bounds(reviewScope, prevPeriodDay(reviewScope, day));
    return { key: reviewScope + '|' + periodKey(reviewScope, day), prevKey: reviewScope + '|' + periodKey(reviewScope, prevB.start), range: b, text: periodText(reviewScope, day), goals: db.nodes.filter(n => n.scope === reviewScope && overlaps(n, b)), w: null };
  }
  const w = weekOf(day);
  if (w) { const p = adjacentWeek(w, -1); return { key: 'week|' + w.id, prevKey: p ? 'week|' + p.id : '', range: { start: w.start, end: w.end }, text: weekTitle(w), goals: weekGoals(w), w }; }
  const b = bounds('week', day);
  return { key: 'week|' + b.start, prevKey: 'week|' + prevPeriodDay('week', b.start), range: b, text: rangeText(b.start, b.end) + '（未创建周期）', goals: [], w: null };
}
function reviewData() {
  const p = reviewPeriod(), b = p.range, key = p.key;
  const tasks = db.tasks.filter(t => inRange(t.date, b)).sort((a, c) => a.date.localeCompare(c.date));
  const habits = db.habits.map(h => ({ name: h.name, weekly: h.freq === 'weekly', ...dueStats(h, b) })).filter(h => h.due || h.done);
  const goals = p.goals.map(n => ({ id: n.id, name: n.name, progress: progress(n), why: n.why, note: n.note, range: rangeText(n.start, n.end) }));
  const notes = Object.entries(db.dayNotes).filter(([d, v]) => inRange(d, b) && v.trim()).sort().map(([d, v]) => ({ date: d, note: v }));
  const r = db.reviews[key] || {}, prev = p.prevKey ? db.reviews[p.prevKey] : null;
  return { key, scope: reviewScope, period: p.text, week: p.w, range: b, tasks: tasks.map(t => ({ name: t.name, done: t.done, date: t.date })), habits, goals, notes, reflection: r.text || '', savedAt: r.savedAt || '', snapshot: r.snapshot || null, prev: prev?.text || '' };
}
function reviewPage() {
  const d = reviewData(), habitDone = d.habits.reduce((a, h) => a + h.done, 0), habitDue = d.habits.reduce((a, h) => a + h.due, 0);
  return header('REFLECTION / REVIEW', `${LABEL[reviewScope]}复盘 · ${esc(d.period)}`, '从记录中发现规律，而非只追求完成率')
    + `<div class="row between"><div class="row">${['week', 'month', 'year'].map(s => btn(LABEL[s], 'reviewscope', `data-value="${s}" class="${reviewScope === s ? 'active' : ''}"`)).join('')}</div>${datebar()}</div>`
    + `<div class="grid" style="margin-top:12px">${metric('任务完成', `${d.tasks.filter(t => t.done).length}/${d.tasks.length}`)}${metric('习惯完成率', habitDue ? pct(habitDone, habitDue) + '%' : '—')}${metric('目标节点', d.goals.length)}${metric('每日策略', d.notes.length + ' 条')}</div>`
    + `<div class="panel"><h3>目标回顾</h3>${d.goals.map(g => { const s = d.snapshot?.goals.find(x => x.id === g.id); return `<div class="row between"><span>${esc(g.name)} <small class="muted">${esc(g.range)}</small></span><small>${s && s.progress !== g.progress ? `保存时 ${s.progress}% → ` : ''}${g.progress}%</small></div>${bar(g.progress)}`; }).join('') || '<small class="muted">该周期没有此层级的目标。</small>'}</div>`
    + `<div class="panel"><h3>习惯完成情况</h3>${d.habits.map(h => `<div class="row between"><span>${esc(h.name)}</span><small>${h.done}/${h.due} ${h.weekly ? '次' : '个计划日'} · ${pct(h.done, h.due)}%</small></div>${bar(pct(h.done, h.due))}`).join('') || '<small class="muted">该周期没有习惯记录。</small>'}</div>`
    + (d.notes.length ? `<div class="panel"><h3>每日策略回顾</h3>${d.notes.map(n => `<div class="task"><small class="muted">${esc(n.date.slice(5))}</small><span>${esc(n.note)}</span></div>`).join('')}</div>` : '')
    + `<div class="panel"><h3>我的反思</h3><small class="muted">最大的收获是什么？未达成的原因？下一周期如何调整？</small>${d.prev ? `<details style="margin:10px 0"><summary class="muted">上一周期的反思</summary><p style="white-space:pre-wrap;margin-top:8px">${esc(d.prev)}</p></details>` : ''}<textarea id="reflection" data-key="${esc(d.key)}" placeholder="写下你的思考…">${esc(d.reflection)}</textarea><div class="row">${btn('保存复盘（含进度快照）', 'savereview', 'class="primary"')}${btn('复制 AI 复盘提示词', 'aicopy')}${btn('导出 Markdown', 'mdexport')}</div><small class="muted">${d.savedAt ? `上次保存 ${esc(d.savedAt)} · ` : ''}${aiEnabled() ? '也可以直接使用下方的 AI 复盘。' : '未配置 AI 时，可复制提示词粘贴到 ChatGPT 等工具。'}提示词包含目标与备注，发送前请检查。</small></div>`
    + aiReviewPanel(d) + nextSteps() + reviewHistory();
}
function aiReviewPanel(d) {
  const id = 'review:' + d.key, lv = aiLevelReview, saved = db.reviews[d.key]?.ai || null;
  return aiRegister(id, {
    title: `AI ${LABEL[reviewScope]}复盘`, level: lv, saved, saveAct: 'aisavereview', insertAct: 'aiinsert',
    task: `为用户做${LABEL[reviewScope]}复盘。结构：1）事实回顾（完成了什么、数字如何、与上期相比）；2）值得肯定的点；3）问题与可能原因（标明是推测）；4）精力 / 手机与完成情况的关系（数据不足则说明）；5）下一周期的 3 条具体行动。${lv === 'full' ? '如果用户写了自己的反思，先回应它。' : ''}`,
    hint: '基于本周期的目标、任务、习惯、精力与手机记录生成复盘；结果可保存，也可插入到「我的反思」。',
    quick: [{ label: '生成 AI 复盘', prompt: '' }, { label: '只给 3 条建议', prompt: '只输出下一周期最重要的 3 条具体建议，每条一句话说明依据。' }, { label: '找出执行障碍', prompt: '重点分析没有完成的任务与中断的习惯，找出模式与可能原因，不要泛泛而谈。' }],
    build: p => { const payload = aiReviewPayload(lv), user = `${p ? p + '\n\n' : ''}以下是 ${payload.period} 的记录（JSON）：\n` + JSON.stringify(payload, null, 1); return { user, preview: user }; },
  });
}
/* 复盘后的下一步：按用户节奏，周复盘 → 从月度拆解下周；月复盘 → 从年度拆解下月或复制本月；年复盘 → 复制本年到下年 */
function nextSteps() {
  const s = reviewScope;
  if (s === 'week') {
    const w = weekOf(day), n = weekGoals(w).length, nx = adjacentWeek(w, 1);
    return `<div class="panel"><h3>复盘后的下一步 · 规划下一周期</h3><div class="row">${btn('从月度目标拆解下一周期', 'plannext', 'title="到月度视图，选中目标后点「拆解至周度」，在弹窗里新建周期（自定义名称与日期）"')}${w && n ? btn(`复制「${esc(w.name)}」的 ${n} 个目标到新周期`, 'reviewcopynext', 'title="新建一个周期并复制目标（进度归零）"') : ''}${nx ? btn(`查看「${esc(nx.name)}」导图`, 'pickweekmap', `data-id="${esc(nx.id)}"`) : ''}</div><p class="tip">建议：每周末写完周复盘后，从月度目标拆解下一周期（名称与起止日期自定），再到「每日」视图把目标分配到每一天。</p></div>`;
  }
  const nx = nextPeriodDay(s, day), nxLabel = shortPeriod(s, nx), cur = shortPeriod(s, day), upper = NODE_SCOPES[RANK[s] - 1];
  const n = db.nodes.filter(x => x.scope === s && overlaps(x, bounds(s, day))).length;
  return `<div class="panel"><h3>复盘后的下一步 · 规划 ${esc(nxLabel)}</h3><div class="row">${upper ? btn(`从${LABEL[upper]}目标拆解 ${esc(nxLabel)}`, 'plannext', 'title="到上一层级视图，选中目标后点「拆解」，在弹窗里选择下一周期"') : ''}${n ? btn(`复制 ${esc(cur)} 的 ${n} 个目标到 ${esc(nxLabel)}`, 'reviewcopynext', 'title="进度归零、同名跳过，复制后可逐个编辑"') : ''}${btn(`查看 ${esc(nxLabel)} 导图`, 'goperiodmap', `data-value="${nx}"`)}</div><p class="tip">${s === 'month' ? '建议：月末写完月复盘后，从年度目标拆解下月目标，或直接复制本月目标再修改。' : '建议：年末写完年复盘后，复制本年目标作为下年参考，再逐个修改。'}</p></div>`;
}
function reviewHistory() {
  const curKey = reviewPeriod().key;
  const list = Object.entries(db.reviews).filter(([k, r]) => k.startsWith(reviewScope + '|') && (r.text?.trim() || r.snapshot)).map(([k, r]) => {
    const p = k.slice(k.indexOf('|') + 1);
    if (reviewScope === 'week') {
      const w = weekById(p);
      if (w) return { start: w.start, label: w.name, title: rangeText(w.start, w.end), week: w.id, r, cur: k === curKey };
      return isDate(p) ? { start: p, label: rangeText(p, addDays(p, 6)), title: '未创建周期的日历周', week: '', r, cur: k === curKey } : null;
    }
    const start = reviewScope === 'year' ? p + '-01-01' : p + '-01';
    return isDate(start) ? { start, label: shortPeriod(reviewScope, start), title: periodText(reviewScope, start), week: '', r, cur: k === curKey } : null;
  }).filter(Boolean).sort((a, b) => b.start.localeCompare(a.start));
  return `<div class="panel"><details class="hist" ${histOpen ? 'open' : ''}><summary><h3 style="display:inline">历史复盘 · ${list.length} 篇</h3></summary><div style="margin-top:10px">${list.map(x => `<div class="task"><button type="button" class="mini ${x.cur ? 'active' : ''}" data-act="goperiod" data-value="${x.start}" ${x.week ? `data-week="${esc(x.week)}"` : ''} title="${esc(x.title)}">${esc(x.label)}</button><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" class="${x.r.text?.trim() ? '' : 'muted'}">${esc(x.r.text?.trim().split('\n')[0] || '（仅进度快照）')}</span><small class="muted">${esc((x.r.savedAt || '').slice(0, 10))}</small></div>`).join('') || '<small class="muted">还没有保存过复盘。</small>'}</div></details></div>`;
}
function reviewMarkdown(d) {
  return [`# ${LABEL[d.scope]}复盘 · ${d.period}`, '', `## 目标（${d.goals.length}）`,
    ...d.goals.map(g => `- ${g.name}（${g.range}）：${g.progress}%${g.why ? `\n  - 动机：${g.why}` : ''}${g.note ? `\n  - 衡量：${g.note}` : ''}`),
    '', `## 任务 ${d.tasks.filter(t => t.done).length}/${d.tasks.length}`, ...d.tasks.map(t => `- [${t.done ? 'x' : ' '}] ${t.date} ${t.name}`),
    '', '## 习惯', ...d.habits.map(h => `- ${h.name}：${h.done}/${h.due}（${pct(h.done, h.due)}%）`),
    ...(d.notes.length ? ['', '## 每日策略', ...d.notes.map(n => `- ${n.date}：${n.note}`)] : []),
    '', '## 反思', d.reflection || '（未填写）', ''].join('\n');
}
function saveReview() {
  const d = reviewData(), r = db.reviews[d.key] || { text: '', savedAt: '', snapshot: null };
  r.text = $('#reflection')?.value ?? r.text;
  r.savedAt = stamp();
  r.snapshot = { goals: d.goals.map(g => ({ id: g.id, name: g.name, progress: g.progress })), tasksDone: d.tasks.filter(t => t.done).length, tasksTotal: d.tasks.length, habitDone: d.habits.reduce((a, h) => a + h.done, 0), habitDue: d.habits.reduce((a, h) => a + h.due, 0) };
  db.reviews[d.key] = r; save(); notify('复盘已保存（含进度快照）');
}

/* ---------- 视图：数据设置 ---------- */
function settingsPage() {
  const size = Math.round(JSON.stringify(db).length / 1024), logs = Object.values(db.logs).filter(Boolean).length;
  return header('SETTINGS / DATA', '数据与设置', '数据保存在你的服务器上，并在登录的设备间同步')
    + `<div class="panel"><h3>备份与迁移</h3><div class="row">${btn('导出 JSON 备份', 'export', 'class="primary"')}<label class="row" style="margin:0;color:var(--text);font-size:14px"><input type="file" id="import" accept="application/json,.json"></label></div>
<div class="row" style="margin-top:12px"><label class="chk"><input type="radio" name="importmode" value="replace" checked> 覆盖导入（替换当前账户的全部数据）</label><label class="chk"><input type="radio" name="importmode" value="merge"> 合并导入（按 id 合并）</label></div>
<p class="tip">合并规则：本机没有的目标、习惯、任务会加入；同一 id 以导入文件为准；打卡记录取并集；复盘与每日策略保留本机已有内容。本地版（V1）导出的备份文件可直接导入，导入后会同步到服务器。</p>
<p class="tip">${lastExport ? '上次导出：' + esc(stamp(new Date(lastExport))) : '尚未导出过备份'}。服务器每天自动留一份备份；这里的导出是额外的一份，可保存到 iCloud Drive 或其他目录。</p></div>`
    + `<div class="panel"><h3>存储状态</h3><p class="tip">${db.nodes.length} 个目标 · ${db.habits.length} 个习惯 · ${db.tasks.length} 个任务 · ${logs} 条打卡 · ${Object.keys(db.reviews).length} 篇复盘 · 约 ${size} KB<br><span id="storage"></span></p>
<p class="tip">以上是本浏览器里的副本。Safari 长时间不打开本站时可能清除这份副本，数据仍在服务器上，重新打开后会自动取回；只有离线期间做的、还没同步的修改会丢失。</p></div>`
    + accountPanel()
    + aiSettingsPanel()
    + `<div class="panel"><h3>应用安装</h3><p class="tip">将本目录部署到 HTTPS 静态站点后访问，Mac Safari 选择「文件 › 添加到程序坞」，iPad Safari 在分享菜单选择「添加到主屏幕」。首次在线打开后，离线也能启动。发布新版本时会在右下角提示刷新。</p></div>`
    + `<div class="panel"><h3>示例数据</h3><div class="row">${btn('载入示例目标与习惯', 'sample')}</div><p class="tip">示例包含四组年→月→周关联目标、四个习惯和两个今日任务，不含虚构打卡记录。</p></div>`;
}

/* ---------- 表单 ---------- */
/* opts.more：额外的「保存并继续」按钮文案，保存后调用 opts.onMore() 重新打开表单 */
function modal(title, html, onSubmit, opts = {}) {
  const d = $('#dlg');
  if (d.open) d.close();
  d.innerHTML = `<form id="form"><h2>${title}</h2>${html}<div class="row" style="margin-top:20px;justify-content:flex-end"><button type="button" id="cancel">${opts.cancel || '取消'}</button>${onSubmit && opts.more ? `<button type="button" id="more">${opts.more}</button>` : ''}${onSubmit ? `<button class="primary" type="submit">${opts.ok || '保存'}</button>` : ''}</div></form>`;
  d.showModal();
  $('#cancel').onclick = () => d.close();
  const form = $('#form');
  form.onsubmit = e => {
    e.preventDefault();
    if (!onSubmit) { d.close(); return; }
    if (onSubmit(new FormData(e.target)) !== false) { d.close(); save(); }
  };
  if (opts.more) $('#more').onclick = () => { if (!form.reportValidity || form.reportValidity()) { if (onSubmit(new FormData(form)) !== false) { save(); opts.onMore?.(); } } };
  opts.onOpen?.(d);
}
const field = (name, title, v = '', type = 'text', required = false, extra = '') => `<div class="f"><label>${title}</label><input name="${name}" type="${type}" value="${esc(v)}" ${required ? 'required' : ''} ${extra}></div>`;
const area = (name, title, v = '') => `<div class="f"><label>${title}</label><textarea name="${name}">${esc(v)}</textarea></div>`;
const select = (name, title, options, current) => `<div class="f"><label>${title}</label><select name="${name}">${options.map(([v, l]) => `<option value="${esc(v)}" ${v === current ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
const colorSelect = c => select('color', '颜色', COLORS.map(x => [x, x]), c);
const showIf = (dlg, selName, attr) => {
  const sel = dlg.querySelector(`[name=${selName}]`);
  const sync = () => dlg.querySelectorAll(`[${attr}]`).forEach(el => el.classList.toggle('hidden', !el.getAttribute(attr).split(' ').includes(sel.value)));
  sel.addEventListener('change', sync); sync();
};

function parentOptions(n) {
  const desc = descendants(n.id);
  return db.nodes.filter(x => x.id !== n.id && !desc.has(x.id) && RANK[x.scope] <= RANK[n.scope])
    .sort((a, b) => RANK[a.scope] - RANK[b.scope] || a.start.localeCompare(b.start))
    .map(x => `<option value="${esc(x.id)}" ${x.id === n.parent ? 'selected' : ''}>${esc(`${LABEL[x.scope]} · ${rangeText(x.start, x.end)} · ${x.name}`)}</option>`).join('');
}
function focusNode(n) {
  scope = n.scope; selected = n.id;
  if (n.scope === 'week' && n.week) weekId = n.week;
  if (!inRange(day, n)) day = inRange(today(), n) ? today() : n.start;
  saveUI();
}
function nodeForm(old, parentId) {
  const s0 = NODE_SCOPES.includes(scope) ? scope : 'week', cw = currentWeek();
  const n = old ? { ...old } : { id: uid(), name: '', why: '', note: '', scope: s0, parent: parentId || null, color: COLORS[db.nodes.length % COLORS.length], type: 'group', progress: 0, link: '', week: s0 === 'week' && cw ? cw.id : '', ...bounds(s0 === 'week' ? 'month' : s0, day) };
  const p0 = !old && parentId ? db.nodes.find(x => x.id === parentId) : null;
  if (p0) { n.color = p0.color; if (s0 !== 'week') { n.start = n.start < p0.start ? p0.start : n.start; n.end = n.end > p0.end ? p0.end : n.end; if (n.start > n.end) { n.start = p0.start; n.end = p0.end; } } }
  if (!old && s0 === 'week' && !cw) { weekForm(null, { after: () => nodeForm(null, parentId) }); return; } // 还没有周期：先建周期
  const weeks = weeksSorted();
  modal(old ? '编辑目标' : '新增目标',
    field('name', '名称', n.name, 'text', true)
    + `<div class="cols">${select('scope', '层级', NODE_SCOPES.map(s => [s, LABEL[s] + '目标']), n.scope)}${select('type', '进度方式', [['group', '自动汇总（子目标与关联任务）'], ['manual', '手动填写进度'], ['habit', '跟随一个习惯的累计进度']], n.type)}</div>`
    + `<div data-scope="year month"><div class="cols">${field('start', '开始日期', n.start, 'date')}${field('end', '结束日期', n.end, 'date')}</div><p class="tip">起止日期可自由设置，跨年的年度目标也可以。目标会显示在与其日期有重叠的所有周期里。</p></div>`
    + `<div data-scope="week">${select('week', '所属周期（周度目标的日期随周期）', weeks.length ? weeks.map(w => [w.id, weekTitle(w)]) : [['', '— 还没有周期，请先在周度视图新建 —']], n.week || cw?.id || '')}</div>`
    + `<div class="f"><label>上级目标</label><select name="parent"><option value="">（无 · 作为根节点）</option>${parentOptions(n)}</select></div>`
    + `<div data-type="manual group">${field('progress', '手动进度（0–100，自动汇总时仅在没有子目标和任务时生效）', n.progress, 'number', false, 'min="0" max="100"')}</div>`
    + `<div data-type="habit">${select('link', '关联习惯', [['', '请选择习惯'], ...db.habits.filter(h => !h.archived || h.id === n.link).map(h => [h.id, h.name])], n.link)}</div>`
    + area('why', '动机 WHY', n.why) + area('note', '衡量标准 / 备注', n.note) + colorSelect(n.color),
    f => {
      const v = Object.fromEntries(f);
      if (!v.name.trim() || !NODE_SCOPES.includes(v.scope)) return false;
      let start = v.start, end = v.end, week = '';
      if (v.scope === 'week') {
        const w = weekById(v.week); if (!w) { alert('请选择所属周期（没有周期时请先在周度视图新建）'); return false; }
        week = w.id; start = w.start; end = w.end;
      } else if (!isDate(start) || !isDate(end) || start > end) { alert('请检查日期范围'); return false; }
      const parent = v.parent ? db.nodes.find(x => x.id === v.parent) : null;
      if (v.parent && !parent) { alert('上级目标不存在'); return false; }
      if (parent && (parent.id === n.id || descendants(n.id).has(parent.id) || RANK[parent.scope] > RANK[v.scope])) { alert('上级目标必须是同级或更高层级，且不能是自己的下级'); return false; }
      if (parent && !overlaps({ start, end }, parent)) { alert(`时间范围需与上级目标（${rangeText(parent.start, parent.end)}）有重叠`); return false; }
      if (v.type === 'habit' && !db.habits.some(h => h.id === v.link)) { alert('请选择要关联的习惯'); return false; }
      Object.assign(n, { name: v.name.trim(), why: v.why, note: v.note, scope: v.scope, start, end, week, parent: parent ? parent.id : null, type: v.type, progress: clamp(v.progress), link: v.type === 'habit' ? v.link : '', color: HEX.test(v.color) ? v.color : n.color });
      if (old) Object.assign(old, n); else db.nodes.push(n);
      focusNode(old || n);
    },
    { onOpen: dlg => {
      showIf(dlg, 'type', 'data-type'); showIf(dlg, 'scope', 'data-scope');
      const sc = dlg.querySelector('[name=scope]');
      sc.addEventListener('change', () => {
        if (!old && sc.value !== 'week') { const b = bounds(sc.value, day); dlg.querySelector('[name=start]').value = b.start; dlg.querySelector('[name=end]').value = b.end; }
        dlg.querySelector('[name=parent]').innerHTML = '<option value="">（无 · 作为根节点）</option>' + parentOptions({ ...n, scope: sc.value });
      });
    } });
}
/* 周期表单：名称 + 起止日期全部手填；新建时可顺带复制某个周期的目标 */
function weekForm(w, opts = {}) {
  const n = w ? { ...w } : { id: uid(), name: '', start: '', end: '' };
  const src = !w && opts.copyFrom ? opts.copyFrom : null, srcGoals = weekGoals(src);
  modal(w ? '编辑周期' : '新建周期',
    field('name', '周期名称', n.name, 'text', true, 'placeholder="如 12.1、12月第1周、冲刺周" maxlength="40"')
    + `<div class="cols">${field('start', '开始日期', n.start, 'date', true)}${field('end', '结束日期', n.end, 'date', true)}</div>`
    + (srcGoals.length ? `<label class="chk" style="margin-top:12px"><input type="checkbox" name="copy" ${opts.copyChecked ? 'checked' : ''}> 同时把「${esc(src.name)}」的 ${srcGoals.length} 个目标复制到新周期（进度归零）</label>` : '')
    + `<p class="tip">周期的名称与起止日期完全由你决定，不必是周一到周日。周度目标的日期随周期${w ? '，修改日期后其目标会一并更新' : ''}。</p>`,
    f => {
      const v = Object.fromEntries(f), name = v.name.trim();
      if (!name || !isDate(v.start) || !isDate(v.end) || v.start > v.end) { alert('请填写名称，并检查起止日期'); return false; }
      if (db.weeks.some(x => x.id !== n.id && x.name === name)) { alert(`已有名为「${name}」的周期，请换一个名称`); return false; }
      Object.assign(n, { name, start: v.start, end: v.end });
      if (w) { Object.assign(w, n); syncWeekDates(w); }
      else {
        db.weeks.push(n);
        if (v.copy && src) copyWeekGoals(src, n, { silent: true });
      }
      setWeek(w || n);
      if (scope !== 'day') scope = 'week';
      if (opts.after) setTimeout(() => opts.after(w || n), 0); // 等本弹窗关闭后再执行（可能会打开下一个弹窗）
    });
}
/* 把一个周期的目标复制到另一个周期：进度归零、同名跳过；同周期内的父子关系跟着复制 */
function copyWeekGoals(from, to, opts = {}) {
  const src = weekGoals(from), existing = weekGoals(to), todo = src.filter(n => !existing.some(e => e.name === n.name));
  if (!todo.length) { if (!opts.silent) notify(`「${to.name}」已有同名目标，没有需要复制的`); return false; }
  if (!opts.silent && !confirm(`把「${from.name}」的 ${todo.length} 个目标复制到「${to.name}」？\n进度归零，同名目标跳过，复制后可逐个编辑。`)) return false;
  if (!opts.silent) snapshot('复制目标');
  const map = new Map();
  todo.forEach(n => { const c = { ...n, id: uid(), week: to.id, start: to.start, end: to.end, progress: 0 }; map.set(n.id, c); db.nodes.push(c); });
  map.forEach(c => { if (!c.parent) return; const p = map.get(c.parent) || db.nodes.find(x => x.id === c.parent); c.parent = p && (map.has(c.parent) || overlaps(p, to)) ? p.id : null; });
  if (!opts.silent) { setWeek(to); save(); notify(`已复制 ${todo.length} 个目标到「${to.name}」`, { act: 'undo', label: '撤销' }); }
  return true;
}
function deleteWeek(w) {
  if (!w) return;
  const ids = new Set(weekGoals(w).map(n => n.id)); [...ids].forEach(id => descendants(id).forEach(x => ids.add(x)));
  if (!confirm(`删除周期「${w.name}」${ids.size ? `及其 ${ids.size} 个目标` : ''}？任务与习惯记录会保留，8 秒内可撤销。`)) return;
  snapshot('删除周期');
  const next = adjacentWeek(w, 1) || adjacentWeek(w, -1);
  db.nodes = db.nodes.filter(n => !ids.has(n.id));
  db.tasks.forEach(t => { if (ids.has(t.goal)) t.goal = ''; });
  db.weeks = db.weeks.filter(x => x.id !== w.id);
  weekId = next ? next.id : ''; selected = null; saveUI(); save();
  notify(`已删除周期「${w.name}」`, { act: 'undo', label: '撤销' });
}
/* 上级目标范围内的全部子周期（月 / 周），用于拆解时直接选「下周」「下月」 */
/* 年目标范围内的各个日历月（年 → 月拆解时快速填入日期用；月份是日历固定的，周期则由用户自定义） */
function subMonths(parent) {
  const list = [], t = today(), curKey = periodKey('month', t), nextKey = periodKey('month', nextPeriodDay('month', t));
  for (let d = bounds('month', parent.start).start, i = 0; d <= parent.end && i < 120; d = nextPeriodDay('month', d), i++) {
    const b = bounds('month', d), k = periodKey('month', d), hint = k === curKey ? '本月' : k === nextKey ? '下月' : '';
    list.push({ value: d, label: `${d.slice(0, 4)}年${+d.slice(5, 7)}月${hint ? `（${hint}）` : ''}`, start: b.start, end: b.end });
  }
  return list;
}
let lastWeekId = ''; // 本次会话最近创建的周期，连续拆解时默认选它
function decompose(n) {
  if (n.scope === 'week') return weekTaskForm(n);
  if (n.scope === 'month') return decomposeToWeek(n);
  const periods = subMonths(n);
  const cur = periods.find(p => inRange(day, bounds('month', p.value))) || periods.find(p => p.end >= today()) || periods[0];
  modal('拆解为月度目标',
    field('name', '子目标名称', n.name, 'text', true)
    + select('period', '快速填入日期（可选：选一个月，再按需修改起止日期）', [['', '— 自定义起止日期 —'], ...periods.map(p => [p.value, p.label])], cur.value)
    + `<div class="cols">${field('start', '开始日期（可自由修改）', cur.start, 'date', true)}${field('end', '结束日期（可自由修改）', cur.end, 'date', true)}</div>`
    + area('why', '动机', n.why) + area('note', '衡量标准', n.note)
    + `<p class="tip">上级目标周期：${esc(rangeText(n.start, n.end))}。子目标的起止日期由你决定，只需与上级有重叠。</p>`,
    f => {
      const v = Object.fromEntries(f);
      if (!v.name.trim()) return false;
      if (!isDate(v.start) || !isDate(v.end) || v.start > v.end) { alert('请检查日期范围'); return false; }
      if (!overlaps({ start: v.start, end: v.end }, n)) { alert(`子目标时间范围需与上级目标重叠（${rangeText(n.start, n.end)}）`); return false; }
      const child = { id: uid(), name: v.name.trim(), why: v.why, note: v.note, scope: 'month', start: v.start, end: v.end, parent: n.id, color: n.color, type: 'group', progress: 0, link: '', week: '' };
      db.nodes.push(child); focusNode(child);
    },
    { more: '保存并继续拆解', onMore: () => decompose(n), onOpen: dlg => {
      const sel = dlg.querySelector('[name=period]'), st = dlg.querySelector('[name=start]'), en = dlg.querySelector('[name=end]');
      sel.addEventListener('change', () => { const p = periods.find(x => x.value === sel.value); if (p) { st.value = p.start; en.value = p.end; } });
      [st, en].forEach(el => el.addEventListener('input', () => { const p = periods.find(x => x.value === sel.value); if (p && (st.value !== p.start || en.value !== p.end)) sel.value = ''; }));
    } });
}
/* 月目标 → 周度目标：周期由用户定义（名称 + 起止日期全部手填），或选一个已创建的周期；不自动生成任何周期 */
function decomposeToWeek(n) {
  const existing = weeksSorted().filter(w => overlaps(w, n));
  const def = existing.find(w => w.id === lastWeekId)?.id || 'new';
  modal(`拆解为周度目标 · ${esc(n.name)}`,
    field('name', '周度目标名称', n.name, 'text', true)
    + `<div class="f"><label>所属周期</label><select name="week"><option value="new" ${def === 'new' ? 'selected' : ''}>＋ 新建周期（自定义名称与日期）</option>${existing.map(w => `<option value="${esc(w.id)}" ${def === w.id ? 'selected' : ''}>${esc(weekTitle(w))}</option>`).join('')}</select></div>`
    + `<div data-week="new">${field('wname', '周期名称', '', 'text', false, 'placeholder="如 12.1、12月第1周" maxlength="40"')}<div class="cols">${field('wstart', '周期开始日期', '', 'date')}${field('wend', '周期结束日期', '', 'date')}</div></div>`
    + area('why', '动机', n.why) + area('note', '衡量标准', n.note)
    + `<p class="tip">上级月目标：${esc(rangeText(n.start, n.end))}。周期名称与起止日期完全由你填写，需与月目标有重叠；已创建过的周期可直接选用。「保存并继续」可把其他月目标也拆到同一周期。</p>`,
    f => {
      const v = Object.fromEntries(f);
      if (!v.name.trim()) return false;
      let w = v.week === 'new' ? null : weekById(v.week);
      if (v.week === 'new') {
        const name = str(v.wname).trim();
        if (!name || !isDate(v.wstart) || !isDate(v.wend) || v.wstart > v.wend) { alert('请填写周期名称，并检查周期的起止日期'); return false; }
        if (db.weeks.some(x => x.name === name)) { alert(`已有名为「${name}」的周期，可在「所属周期」里直接选择它`); return false; }
        if (!overlaps({ start: v.wstart, end: v.wend }, n)) { alert(`周期需与月目标（${rangeText(n.start, n.end)}）有重叠`); return false; }
        w = { id: uid(), name, start: v.wstart, end: v.wend }; db.weeks.push(w);
      } else if (!w) { alert('请选择所属周期'); return false; }
      lastWeekId = w.id;
      const child = { id: uid(), name: v.name.trim(), why: v.why, note: v.note, scope: 'week', start: w.start, end: w.end, week: w.id, parent: n.id, color: n.color, type: 'group', progress: 0, link: '' };
      db.nodes.push(child); focusNode(child);
      notify(`已在「${w.name}」下创建周度目标`);
    },
    { more: '保存并继续拆解', onMore: () => decompose(n), onOpen: dlg => showIf(dlg, 'week', 'data-week') });
}
/* 周目标 → 每日任务：一个任务名 + 勾选周期内的日子，每个勾选日生成一条任务并挂到该周目标 */
function weekTaskForm(n) {
  const w = weekById(n.week) || { name: '', start: n.start, end: n.end };
  const days = weekDays(w), existing = tasksOf(n.id).filter(t => inRange(t.date, w)).sort((a, b) => a.date.localeCompare(b.date));
  modal(`拆解为每日任务 · ${esc(n.name)}`,
    `<p class="tip">周期 ${esc(w.name ? weekTitle(w) : rangeText(w.start, w.end))}</p>`
    + field('name', '任务名称', existing.length ? '' : n.name, 'text', true)
    + `<div class="f"><label>执行日（可多选，每天生成一条任务）</label><div class="row">${days.map(d => `<label class="chk"><input type="checkbox" name="days" value="${d}" ${d >= today() && !existing.length ? 'checked' : ''}>周${WD[parse(d).getDay()]}<small>${d.slice(5)}</small></label>`).join('')}</div><div class="row" style="margin-top:6px">${btn('全选', 'pickall', 'class="mini"')}${btn('工作日', 'pickwork', 'class="mini"')}${btn('清空', 'picknone', 'class="mini"')}</div></div>`
    + `<div class="cols">${field('time', '时间（可留空）', '', 'time')}${field('duration', '预计时长（分钟，可留空）', '', 'number', false, 'min="0" step="5"')}</div>`
    + select('priority', '优先级', [['high', '高'], ['normal', '中'], ['low', '低']], 'normal')
    + (existing.length ? `<div class="f"><label>已有任务 · ${existing.length}</label>${existing.map(t => `<div class="task" style="padding:6px 0"><small class="muted">${esc(t.date.slice(5))} 周${WD[parse(t.date).getDay()]}</small><span style="flex:1" class="${t.done ? 'done' : ''}">${esc(t.name)}</span>${btn('✕', 'wtdel', `data-id="${esc(t.id)}" class="mini" title="删除此任务"`)}</div>`).join('')}</div>` : '')
    + `<p class="tip">「保存并继续」可连续添加多条任务。任务会出现在「每日」执行板与「个人日程」里，完成后周目标进度自动更新。</p>`,
    f => {
      const v = Object.fromEntries(f), picked = f.getAll('days').filter(d => isDate(d) && inRange(d, w));
      if (!v.name.trim()) return false;
      if (!picked.length) { alert('请至少选择一个执行日'); return false; }
      picked.forEach(d => db.tasks.push({ id: uid(), name: v.name.trim(), date: d, time: TIME.test(v.time) ? v.time : '', done: false, note: '', priority: ['high', 'normal', 'low'].includes(v.priority) ? v.priority : 'normal', goal: n.id, duration: int(v.duration) }));
      if (n.type === 'manual') n.type = 'group';
      day = picked[0]; scope = 'day'; if (n.week) weekId = n.week; selected = null; saveUI();
      notify(`已为「${n.name}」添加 ${picked.length} 条任务`);
    },
    { more: '保存并继续', onMore: () => weekTaskForm(n), onOpen: dlg => {
      const boxes = () => [...dlg.querySelectorAll('[name=days]')];
      dlg.querySelector('[data-act=pickall]').onclick = e => { e.stopPropagation(); boxes().forEach(b => b.checked = true); };
      dlg.querySelector('[data-act=pickwork]').onclick = e => { e.stopPropagation(); boxes().forEach(b => b.checked = parse(b.value).getDay() % 6 !== 0); };
      dlg.querySelector('[data-act=picknone]').onclick = e => { e.stopPropagation(); boxes().forEach(b => b.checked = false); };
      dlg.querySelectorAll('[data-act=wtdel]').forEach(b => { b.onclick = e => { e.stopPropagation(); if (!confirm('删除这条任务？')) return; db.tasks = db.tasks.filter(x => x.id !== b.dataset.id); save(); weekTaskForm(n); }; });
    } });
}
function goalOptions(date, current) {
  const wb = bounds('week', date);
  const list = db.nodes.filter(n => n.scope !== 'year' && (overlaps(n, wb) || n.id === current)).sort((a, b) => RANK[a.scope] - RANK[b.scope] || a.start.localeCompare(b.start));
  return `<option value="">（不关联）</option>` + list.map(n => `<option value="${esc(n.id)}" ${n.id === current ? 'selected' : ''}>${esc(`${LABEL[n.scope]} · ${n.name}`)}</option>`).join('');
}
function taskForm(t, preset = {}) {
  const n = t || { id: uid(), name: '', date: preset.date || day, time: '', done: false, note: '', priority: 'normal', goal: preset.goal || '', duration: 0, doneAt: '', actual: 0 };
  modal(t ? '编辑任务' : '新增任务',
    field('name', '任务名称', n.name, 'text', true)
    + `<div class="cols">${field('date', '日期', n.date, 'date', true)}${field('time', '时间（可留空）', n.time, 'time')}</div>`
    + `<div class="cols">${field('duration', '预计时长（分钟，可留空）', n.duration || '', 'number', false, 'min="0" step="5"')}${select('priority', '优先级', [['high', '高'], ['normal', '中'], ['low', '低']], n.priority)}</div>`
    + `<div class="f"><label>所属目标（列出与该日期同一周有重叠的目标）</label><select name="goal">${goalOptions(n.date, n.goal)}</select></div>`
    + field('note', '备注', n.note)
    + (t ? `<div class="cols">${field('actual', '实际用时（分钟，可留空 · 用于时间投入统计）', n.actual || '', 'number', false, 'min="0" step="5"')}<div class="f"><label>完成时间</label><input value="${esc(n.done ? (n.doneAt ? n.doneAt.replace('T', ' ') : '已完成（未记录时刻）') : '未完成')}" disabled></div></div>` : ''),
    f => {
      const v = Object.fromEntries(f);
      if (!v.name.trim() || !isDate(v.date)) { alert('请检查任务名称与日期'); return false; }
      Object.assign(n, { name: v.name.trim(), date: v.date, time: TIME.test(v.time) ? v.time : '', duration: int(v.duration), priority: ['high', 'normal', 'low'].includes(v.priority) ? v.priority : 'normal', goal: db.nodes.some(x => x.id === v.goal) ? v.goal : '', note: v.note, actual: t ? int(v.actual) : 0 });
      if (!t) db.tasks.push(n);
      if (!t && (page === 'planner' || (page === 'map' && scope === 'day'))) day = n.date;
    },
    { onOpen: dlg => { const dt = dlg.querySelector('[name=date]'), g = dlg.querySelector('[name=goal]'); dt.addEventListener('change', () => { if (isDate(dt.value)) g.innerHTML = goalOptions(dt.value, g.value); }); } });
}
/* 日程里出现过的任务名（近 90 天 + 未来），供新建习惯时直接选用 */
function taskTemplates() {
  const since = addDays(today(), -90), seen = new Map();
  db.tasks.filter(t => t.date >= since && t.name.trim()).sort((a, b) => b.date.localeCompare(a.date)).forEach(t => { const k = t.name.trim(); if (!seen.has(k)) seen.set(k, t); });
  return [...seen.values()].slice(0, 60);
}
function habitForm(h, preset = {}) {
  const n = h || { id: uid(), name: '', start: today(), end: '', target: 21, days: [0, 1, 2, 3, 4, 5, 6], freq: 'days', perWeek: 3, duration: 0, unit: '', note: '', color: COLORS[db.habits.length % COLORS.length], archived: false, ...preset };
  const tpl = h ? [] : taskTemplates();
  modal(h ? '编辑习惯' : '新建习惯',
    (tpl.length ? select('fromtask', '从日程任务中选择（可选，自动填入名称、时长、备注）', [['', preset.name ? `已选：${preset.name}` : '— 手动填写 —'], ...tpl.map(t => [t.id, `${t.name}${t.duration ? ` · ${t.duration} min` : ''}${t.time ? ` · ${t.time}` : ''} · ${t.date.slice(5)}`])], '') : '')
    + field('name', '习惯名称', n.name, 'text', true) + field('note', '行动标准（如：精听 30 分钟）', n.note)
    + `<div class="cols">${field('start', '开始日期', n.start, 'date', true)}${field('end', '结束日期（可留空）', n.end, 'date')}</div>`
    + `<div class="cols">${field('target', '累计打卡目标（天）', n.target, 'number', true, 'min="1"')}${select('freq', '频率', [['days', '固定星期'], ['weekly', '每周 N 次（任意日）']], n.freq)}</div>`
    + `<div data-freq="days" class="f"><label>计划执行日</label><div class="row">${[1, 2, 3, 4, 5, 6, 0].map(d => `<label class="chk"><input type="checkbox" name="days" value="${d}" ${n.days.includes(d) ? 'checked' : ''}>${WD[d]}</label>`).join('')}</div></div>`
    + `<div data-freq="weekly">${field('perWeek', '每周次数（1–7）', n.perWeek, 'number', false, 'min="1" max="7"')}</div>`
    + `<div class="cols">${field('duration', '单次时长（分钟，可留空）', n.duration || '', 'number', false, 'min="0" step="5"')}${field('unit', '记录单位（可选，如 页、公里）', n.unit)}</div>`
    + colorSelect(n.color),
    f => {
      const v = Object.fromEntries(f), days = f.getAll('days').map(Number);
      if (!v.name.trim() || !isDate(v.start) || (v.end && !isDate(v.end)) || (v.end && v.end < v.start) || int(v.target) < 1) { alert('请检查名称、日期与目标天数'); return false; }
      if (v.freq === 'days' && !days.length) { alert('请至少选择一个执行日'); return false; }
      Object.assign(n, { name: v.name.trim(), note: v.note, start: v.start, end: v.end, target: int(v.target), freq: v.freq === 'weekly' ? 'weekly' : 'days', days: v.freq === 'weekly' ? [0, 1, 2, 3, 4, 5, 6] : days, perWeek: Math.min(7, int(v.perWeek, 1)), duration: int(v.duration), unit: v.unit.trim(), color: HEX.test(v.color) ? v.color : n.color });
      if (!h) db.habits.push(n);
    },
    { onOpen: dlg => {
      showIf(dlg, 'freq', 'data-freq');
      const ft = dlg.querySelector('[name=fromtask]');
      if (ft) ft.addEventListener('change', () => {
        const t = db.tasks.find(x => x.id === ft.value); if (!t) return;
        dlg.querySelector('[name=name]').value = t.name;
        if (t.duration) dlg.querySelector('[name=duration]').value = t.duration;
        if (t.note && !dlg.querySelector('[name=note]').value) dlg.querySelector('[name=note]').value = t.note;
      });
    } });
}
function logDetailForm(h, d) {
  const l = db.logs[logKey(h.id, d)], cur = l && typeof l === 'object' ? l : { q: 0, n: '' };
  modal(`${esc(h.name)} · ${esc(d)}`,
    field('q', `数量${h.unit ? `（${esc(h.unit)}）` : ''}`, cur.q || '', 'number', false, 'min="0" step="any"') + field('n', '备注', cur.n),
    f => { const q = Math.max(0, Number(f.get('q')) || 0), n = str(f.get('n')).trim(), at = l && typeof l === 'object' ? l.at : undefined; db.logs[logKey(h.id, d)] = q || n || at ? { q, n, ...(at ? { at } : {}) } : true; });
}

/* ---------- 动作 ---------- */
function notify(msg, action, ms) {
  const t = $('#toast');
  t.innerHTML = esc(msg) + (action ? ` <button type="button" class="mini" data-act="${action.act}">${esc(action.label)}</button>` : '');
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  const dur = ms ?? (action ? 8000 : 2500);
  if (dur > 0) toastTimer = setTimeout(() => t.classList.add('hidden'), dur);
}
function save() {
  invalidateStats(); takeSnapshot(); persist();
  const fresh = checkBadges(), lv = stats().level;
  if (fresh.length) persist();
  render();
  if (lv.level > lastLevel) celebrate(`${lv.icon} 升级！Lv.${lv.level} · ${lv.stage}`, lv.level === STAGES.find(s => s[0] === lv.level)?.[0] ? `生命树进入新阶段「${lv.stage}」` : `距 Lv.${lv.level + 1} 还需 ${lv.need - lv.into} XP`, fresh);
  else if (fresh.length) celebrate(`${fresh[0].icon} 获得徽章「${fresh[0].name}」`, fresh.length > 1 ? `以及 ${fresh.slice(1).map(b => `「${b.name}」`).join('')}` : fresh[0].desc, fresh);
  lastLevel = lv.level;
}
let lastLevel = 1;
/* 庆祝层：升级 / 获得徽章时的即时反馈，3.5 秒自动消失，点击关闭 */
function celebrate(title, sub, badges = []) {
  const c = $('#cheer'); if (!c) return;
  c.innerHTML = `<div class="cheer-card">${Array.from({ length: 14 }, (_, i) => `<i class="p p${i}"></i>`).join('')}<div class="cheer-title">${esc(title)}</div><div class="cheer-sub">${esc(sub)}</div>${badges.length > 1 ? `<div class="row" style="justify-content:center;margin-top:10px">${badges.map(b => `<span class="badge mini-badge">${b.icon} ${esc(b.name)}</span>`).join('')}</div>` : ''}<small class="muted">点击任意处关闭</small></div>`;
  c.classList.remove('hidden'); c.classList.remove('show'); void c.offsetWidth; c.classList.add('show');
  clearTimeout(cheerTimer); cheerTimer = setTimeout(() => c.classList.add('hidden'), 3500);
}
let cheerTimer = 0;
function snapshot(label) { undo = { data: JSON.stringify(db), label }; }
function doUndo() { if (!undo) return; const meta = db.sync; db = normalize(JSON.parse(undo.data)); db.sync = meta; undo = null; save(); notify('已撤销'); } // 同步标记只增不退：恢复的记录会在保存时重新打上「刚修改」
function go(id) {
  if (!PAGES.some(p => p.id === id)) return;
  if (location.hash.slice(1) !== id) location.hash = id; else { page = id; saveUI(); render(); }
}
function jump(n) { if (!n) return; focusNode(n); go('map'); }
function moveDate(dir) {
  const unit = page === 'map' ? (scope === 'day' ? 'week' : scope) : page === 'review' ? reviewScope : page === 'data' ? dataScope : page === 'planner' ? 'month' : page === 'growth' ? 'year' : 'day';
  selected = null;
  if (unit === 'week' && db.weeks.length && page !== 'data') { // 周：在用户定义的周期间移动（数据中心用日历周）；day 不在任何周期内时，找方向上最近的周期
    const w = weekOf(day), list = weeksSorted();
    const nx = w ? adjacentWeek(w, dir) : (dir > 0 ? list.find(x => x.start > day) : [...list].reverse().find(x => x.end < day));
    if (nx) setWeek(nx); else notify(dir > 0 ? '后面没有周期了。可在周度视图「新建周期」' : '前面没有周期了');
    return;
  }
  day = unit === 'day' ? addDays(day, dir) : shiftPeriod(unit, day, dir);
}
/* 把 fromDay 所在周期的 s 级目标复制到 toDay 所在周期：进度归零、同名跳过、上级仍重叠则保留 */
function copyGoals(s, fromDay, toDay) {
  const fb = bounds(s, fromDay), tb = bounds(s, toDay), from = shortPeriod(s, fromDay), to = shortPeriod(s, toDay);
  const src = db.nodes.filter(n => n.scope === s && overlaps(n, fb));
  if (!src.length) { notify(`${from} 没有可复制的${LABEL[s]}目标`); return false; }
  const existing = db.nodes.filter(n => n.scope === s && overlaps(n, tb));
  const todo = src.filter(n => !existing.some(e => e.name === n.name));
  if (!todo.length) { notify(`${to} 已有同名目标，没有需要复制的`); return false; }
  if (!confirm(`把 ${from} 的 ${todo.length} 个${LABEL[s]}目标复制到 ${to}？\n进度归零、日期改为 ${rangeText(tb.start, tb.end)}，同名目标已跳过。复制后可逐个编辑。`)) return false;
  snapshot('复制目标');
  todo.forEach(n => db.nodes.push({ ...n, id: uid(), start: tb.start, end: tb.end, progress: 0, parent: n.parent && db.nodes.some(p => p.id === n.parent && overlaps(p, tb)) ? n.parent : null }));
  day = tb.start; selected = null; save();
  notify(`已复制 ${todo.length} 个目标到 ${to}`, { act: 'undo', label: '撤销' });
  return true;
}
function toggleLog(h, d) {
  if (!h || !isDate(d) || d > today() || !due(h, d)) { notify('该日期不是可打卡的计划日'); return; }
  const k = logKey(h.id, d);
  if (db.logs[k]) delete db.logs[k]; else db.logs[k] = d === today() ? { q: 0, n: '', at: localISO() } : true; // 只有当天打卡才记录时刻（补录不算早起 / 夜间）
  save();
}
function moveNode(n, dir) {
  const visible = scope === 'week' ? weekGoals(currentWeek()) : db.nodes.filter(x => x.scope === scope && overlaps(x, bounds(scope, day)));
  const parentVisible = visible.some(x => x.id === n.parent);
  const siblings = visible.filter(x => parentVisible ? x.parent === n.parent : !visible.some(y => y.id === x.parent));
  const i = siblings.indexOf(n), j = i + dir;
  if (i < 0 || j < 0 || j >= siblings.length) return false;
  const a = db.nodes.indexOf(n), c = db.nodes.indexOf(siblings[j]);
  [db.nodes[a], db.nodes[c]] = [db.nodes[c], db.nodes[a]];
  return true;
}
function sample() {
  const names = ['英语精听', '运动恢复', '每日冥想', '每日阅读'];
  if (db.habits.some(h => names.includes(h.name)) && !confirm('示例已存在，仍要再添加一份吗？')) return;
  if (!confirm('添加示例目标、习惯和今日任务？不会删除现有记录，也不会伪造打卡。')) return;
  const yb = bounds('year', day), mb = bounds('month', day), wb = bounds('week', day), t = today();
  /* 示例周期：当前日历周；已有同范围周期则复用 */
  let w = db.weeks.find(x => x.start === wb.start && x.end === wb.end);
  if (!w) { let name = weekLabel(day), k = 2; while (db.weeks.some(x => x.name === name)) name = `${weekLabel(day)}（${k++}）`; w = { id: uid(), name, start: wb.start, end: wb.end }; db.weeks.push(w); }
  weekId = w.id;
  [['学习目标', '英语精听', '每天精听 30 分钟', '提高会议听说能力', 30, '整理本周精听笔记', '20:00'],
   ['生活目标', '运动恢复', '运动或拉伸 30 分钟', '保持体能与健康', 30, '预约周末跑步路线', '18:30'],
   ['心灵成长', '每日冥想', '冥想 10 分钟', '提升专注力', 10],
   ['认知成长', '每日阅读', '阅读 20 分钟', '积累知识', 20]].forEach((a, i) => {
    const h = { id: uid(), name: a[1], note: a[2], start: t, end: '', target: 21, days: [0, 1, 2, 3, 4, 5, 6], freq: 'days', perWeek: 3, duration: a[4], unit: '', color: COLORS[i], archived: false };
    db.habits.push(h);
    let parent = null;
    [['year', yb, a[0]], ['month', mb, a[1] + ' · 本月目标'], ['week', wb, a[2]]].forEach(([s, b, name], j) => {
      const n = { id: uid(), name, scope: s, start: b.start, end: b.end, parent, why: a[3], note: a[2], color: COLORS[i], type: j === 2 ? 'habit' : 'group', link: j === 2 ? h.id : '', progress: 0, week: j === 2 ? w.id : '' };
      db.nodes.push(n);
      if (j === 1 && a[5]) db.tasks.push({ id: uid(), name: a[5], date: t, time: a[6], done: false, note: '', priority: 'normal', goal: n.id, duration: 25 });
      parent = n.id;
    });
  });
  save(); notify('示例已载入');
}

/* ---------- 导入 / 导出 ---------- */
function downloadFile(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function exportJSON() {
  db.stats.exports = (db.stats.exports || 0) + 1;
  downloadFile('LifeTree-' + today() + '.json', JSON.stringify(db, null, 2), 'application/json');
  lastExport = new Date().toISOString(); saveUI(); save(); notify('已导出备份');
}
function mergeData(local, inc) {
  const out = JSON.parse(JSON.stringify(local)), added = { nodes: 0, weeks: 0, habits: 0, tasks: 0, logs: 0 };
  out.weeks ||= [];
  for (const k of ['nodes', 'weeks', 'habits', 'tasks']) inc[k].forEach(item => { const i = out[k].findIndex(x => x.id === item.id); if (i < 0) { out[k].push(item); added[k]++; } else out[k][i] = item; });
  for (const [k, v] of Object.entries(inc.logs)) { if (!out.logs[k]) added.logs++; out.logs[k] = v; }
  for (const [k, v] of Object.entries(inc.reviews)) if (!out.reviews[k]?.text?.trim()) out.reviews[k] = v;
  for (const [k, v] of Object.entries(inc.dayNotes)) if (!out.dayNotes[k]?.trim()) out.dayNotes[k] = v;
  for (const [k, v] of Object.entries(inc.achievements)) if (!out.achievements[k] || v < out.achievements[k]) out.achievements[k] = v;
  out.stats = { exports: Math.max(out.stats?.exports || 0, inc.stats?.exports || 0) };
  out.daily ||= {}; out.snapshots ||= {}; out.aiNotes ||= {};
  for (const [k, v] of Object.entries(inc.aiNotes || {})) if (!out.aiNotes[k]) out.aiNotes[k] = v;
  for (const [k, v] of Object.entries(inc.daily)) out.daily[k] = { ...v, ...(out.daily[k] || {}) }; // 本机已填的值优先，缺的用导入补
  for (const [k, v] of Object.entries(inc.snapshots)) if (!out.snapshots[k]) out.snapshots[k] = v;
  return { db: normalize(out), added };
}
async function importFile(file) {
  try {
    const parsed = JSON.parse(await file.text());
    const x = normalize(parsed && parsed.doc && typeof parsed.rev === 'number' ? parsed.doc : parsed); // 也接受服务器 data/backups 里的备份文件（{rev, doc}）
    const mode = document.querySelector('[name=importmode]:checked')?.value || 'replace';
    if (mode === 'merge') {
      const m = mergeData(db, x);
      if (!confirm(`合并导入：新增 ${m.added.nodes} 个目标、${m.added.habits} 个习惯、${m.added.tasks} 个任务、${m.added.logs} 条打卡。继续？`)) return;
      snapshot('合并导入'); db = m.db;
    } else {
      if (!confirm('覆盖导入会替换当前账户的全部数据，并同步到服务器和其他设备。确定继续？')) return;
      snapshot('覆盖导入'); x.sync = db.sync; db = x;
    }
    selected = null; collapsed = new Set(); save(); notify('导入成功', { act: 'undo', label: '撤销' });
  } catch (err) { alert('导入失败：' + err.message); }
}

/* ---------- 渲染 ---------- */
const VIEWS = { map: mapView, planner, habits: habitsPage, growth, data: dataPage, review: reviewPage, settings: settingsPage };
function render() {
  if (!db) return;
  invalidateStats();
  const canvas = $('.canvas'), sl = canvas ? canvas.scrollLeft : 0, st = canvas ? canvas.scrollTop : 0, sy = window.scrollY;
  $('#nav').innerHTML = PAGES.map(p => btn(`${p.icon}　${p.name}`, 'nav', `data-value="${p.id}" class="${page === p.id ? 'active' : ''}"`)).join('');
  $('#main').innerHTML = VIEWS[page]();
  const ac = $('#account'); if (ac) ac.innerHTML = accountChip();
  const sc = $('#stage'); if (sc) sc.innerHTML = stageCard();
  $('#foot').innerHTML = footer();
  const c2 = $('.canvas'); if (c2) { c2.scrollLeft = sl; c2.scrollTop = st; }
  window.scrollTo(0, sy);
  if (page === 'settings' && navigator.storage?.estimate) navigator.storage.estimate().then(e => { const el = $('#storage'); if (el) el.textContent = `浏览器已用约 ${Math.round((e.usage || 0) / 1024)} KB，配额约 ${Math.round((e.quota || 0) / 1048576)} MB`; }).catch(() => {});
}

/* ---------- 事件 ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled || !db) return; // 登录页有自己的事件处理
  const a = b.dataset.act, v = b.dataset.value, i = b.dataset.id;
  const n = db.nodes.find(x => x.id === selected), h = db.habits.find(x => x.id === i), t = db.tasks.find(x => x.id === i);
  switch (a) {
    /* 纯界面状态 */
    case 'nav': go(v); return;
    case 'scope': scope = v; selected = null; saveUI(); render(); return;
    case 'reviewscope': reviewScope = v; saveUI(); render(); return;
    case 'prev': moveDate(-1); render(); return;
    case 'next': moveDate(1); render(); return;
    case 'today': day = today(); selected = null; render(); return;
    case 'pickday': if (isDate(v)) day = v; render(); return;
    case 'goday': if (isDate(v)) day = v; go('planner'); return;
    case 'gomap': scope = 'week'; selected = null; if (weekById(i)) weekId = i; saveUI(); go('map'); return;
    case 'goboard': scope = 'day'; selected = null; if (weekById(i)) weekId = i; saveUI(); go('map'); return;
    case 'goperiod': { const w = weekById(b.dataset.week); if (w) setWeek(w); if (isDate(v)) { day = v; selected = null; } render(); return; }
    case 'goperiodmap': if (isDate(v)) { day = v; scope = reviewScope; selected = null; saveUI(); } go('map'); return;
    case 'pickweek': setWeek(weekById(i)); render(); return;
    case 'pickweekmap': setWeek(weekById(i)); scope = 'week'; saveUI(); go('map'); return;
    case 'weekprev': case 'weeknext': { const nx = adjacentWeek(currentWeek(), a === 'weekprev' ? -1 : 1); if (nx) setWeek(nx); render(); return; }
    case 'plannext': { const up = NODE_SCOPES[RANK[reviewScope] - 1]; scope = up || 'year'; if (!up) day = nextPeriodDay('year', day); selected = null; saveUI(); go('map'); return; }
    case 'select': selected = selected === i ? null : i; render(); return;
    case 'collapse': if (n) { if (collapsed.has(n.id)) collapsed.delete(n.id); else collapsed.add(n.id); saveUI(); render(); } return;
    case 'parent': if (n) jump(db.nodes.find(x => x.id === n.parent)); return;
    case 'jump': jump(db.nodes.find(x => x.id === i)); return;
    case 'togglearchived': showArchived = !showArchived; saveUI(); render(); return;
    /* 表单（提交时自行 save） */
    case 'newnode': nodeForm(null, null); return;
    case 'child': if (n) nodeForm(null, n.id); return;
    case 'editnode': if (n) nodeForm(n); return;
    case 'decompose': if (n) decompose(n); return;
    case 'newtask': { const g = b.dataset.goal ? db.nodes.find(x => x.id === b.dataset.goal) : null, d0 = isDate(b.dataset.date) ? b.dataset.date : day; taskForm(null, { goal: g ? g.id : '', date: g && !inRange(d0, g) ? (inRange(today(), g) ? today() : g.start) : d0 }); return; }
    case 'edittask': if (t) taskForm(t); return;
    case 'weektasks': { const g = db.nodes.find(x => x.id === i); if (g && g.scope === 'week') weekTaskForm(g); return; }
    case 'newweek': weekForm(null, { copyFrom: scope === 'week' || scope === 'day' ? currentWeek() : null }); return;
    case 'editweek': { const w = currentWeek(); if (w) weekForm(w); return; }
    case 'delweek': deleteWeek(currentWeek()); return;
    case 'tohabit': if (t) habitForm(null, { name: t.name, note: t.note, duration: t.duration, start: today() }); return;
    case 'newhabit': habitForm(); return;
    case 'edithabit': if (h) habitForm(h); return;
    case 'logdetail': if (h) logDetailForm(h, b.dataset.date); return;
    case 'sample': sample(); return;
    /* 数据变更 */
    case 'moveup': case 'movedown': if (n && moveNode(n, a === 'moveup' ? -1 : 1)) save(); return;
    case 'copyprev': if (scope === 'week') { const w = currentWeek(), p = adjacentWeek(w, -1); if (w && p) copyWeekGoals(p, w); } else if (NODE_SCOPES.includes(scope)) copyGoals(scope, prevPeriodDay(scope, day), day); return;
    case 'copynext': if (scope === 'month' || scope === 'year') copyGoals(scope, day, nextPeriodDay(scope, day)); return;
    case 'reviewcopynext':
      if (reviewScope === 'week') { const w = weekOf(day); if (w) weekForm(null, { copyFrom: w, copyChecked: true, after: () => { scope = 'week'; saveUI(); go('map'); } }); }
      else if (copyGoals(reviewScope, day, nextPeriodDay(reviewScope, day))) { scope = reviewScope; saveUI(); go('map'); }
      return;
    case 'delnode': {
      if (!n || !confirm('删除此目标及其所有下级目标？关联的任务与习惯记录会保留。')) return;
      snapshot('删除目标');
      const ids = descendants(n.id); ids.add(n.id);
      db.nodes = db.nodes.filter(x => !ids.has(x.id));
      db.tasks.forEach(x => { if (ids.has(x.goal)) x.goal = ''; });
      selected = null; save(); notify('已删除目标', { act: 'undo', label: '撤销' }); return;
    }
    case 'deltask': if (t) { snapshot('删除任务'); db.tasks = db.tasks.filter(x => x.id !== i); save(); notify('已删除任务', { act: 'undo', label: '撤销' }); } return;
    case 'delhabit': {
      if (!h || !confirm('删除习惯及其全部打卡记录？')) return;
      snapshot('删除习惯');
      db.habits = db.habits.filter(x => x.id !== i);
      Object.keys(db.logs).filter(k => k.startsWith(i + '|')).forEach(k => delete db.logs[k]);
      db.nodes.filter(x => x.type === 'habit' && x.link === i).forEach(x => { x.type = 'manual'; x.link = ''; });
      save(); notify('已删除习惯', { act: 'undo', label: '撤销' }); return;
    }
    case 'archivehabit': if (h) { if (h.archived) { h.archived = false; h.end = ''; } else { h.archived = true; if (!h.end || h.end > today()) h.end = today(); } save(); } return;
    case 'taskcheck': if (t) { t.done = b.checked; t.doneAt = t.done ? localISO() : ''; save(); } return;
    case 'energy': { const d = b.dataset.date, v = +b.dataset.value; if (isDate(d) && d <= today() && v >= 1 && v <= 10) { setDaily(d, { energy: dailyOf(d).energy === v ? null : v }); save(); } return; }
    case 'datascope': if (['week', 'month', 'year'].includes(v)) { dataScope = v; saveUI(); render(); } return;
    /* AI */
    case 'airun': { const o = aiPanels[i]; if (o) aiRun(i, (o.quick || [])[+b.dataset.q]?.prompt || ''); return; }
    case 'aiask': { const inp = document.querySelector(`#ai-${cssId(i)} .ai-ask`), q = inp?.value.trim(); if (q) aiRun(i, q, true); return; }
    case 'aistop': aiSt(i).ctrl?.abort(); return;
    case 'aicopytext': { const txt = aiSt(i).text; try { await navigator.clipboard.writeText(txt); notify('已复制'); } catch { modal('复制', area('t', '手动复制以下内容', txt), null, { cancel: '关闭' }); } return; }
    case 'aisavereview': { const key = i.slice('review:'.length); aiSave(i, note => { db.reviews[key] = Object.assign(db.reviews[key] || { text: '', savedAt: '', snapshot: null }, { ai: note }); }); return; }
    case 'aiinsert': { const key = i.slice('review:'.length), st = aiSt(i); if (!st.text) return; const r = db.reviews[key] || (db.reviews[key] = { text: '', savedAt: '', snapshot: null }); r.text = (r.text ? r.text.trimEnd() + '\n\n' : '') + '【AI 复盘】\n' + st.text.trim(); save(); notify('已插入到我的反思'); return; }
    case 'aisavedata': { const key = i.slice('data:'.length); aiSave(i, note => { db.aiNotes[key] = note; }); return; }
    case 'aisuggest': if (n) aiSuggest(n); return;
    case 'aichat': { const inp = $('#ai-chat-input'); if (inp?.value.trim()) aiChat(inp.value); return; }
    case 'aichatq': { const qs = ['根据最近 30 天的数据，我最该改进的一件事是什么？', '我的精力和手机使用有什么规律？', '帮我规划下一周：哪些目标优先？', '哪个进行中的目标最可能拖期？为什么？']; if (qs[+b.dataset.q]) aiChat(qs[+b.dataset.q]); return; }
    case 'aichatclear': aiState.chat = { status: 'idle', text: '', error: '', messages: [], preview: '', prompt: '' }; render(); return;
    case 'aitest': aiTest(); return;
    case 'reload': location.reload(); return;
    /* 账户 */
    case 'logout': logout(); return;
    case 'pwchange': changePasswordForm(); return;
    case 'syncnow': syncNow(); return;
    case 'report': openReport(reportData(dataScope, day)); return;
    case 'closereport': document.body.classList.remove('report-mode'); $('#report').innerHTML = ''; return;
    case 'printreport': window.print?.(); return;
    case 'mdreport': { const r = reportData(dataScope, day); downloadFile(`LifeTree-${LABEL[dataScope]}报告-${r.fileTag}.md`, reportMarkdown(r), 'text/markdown'); return; }
    case 'aireport': {
      const r = reportData(dataScope, day);
      const prompt = `以下是我在 ${r.period} 的个人成长数据（由 LifeTree OS 导出）。请写一份${LABEL[dataScope]}总结：先用数据说明事实，再指出进步与退步，分析精力、手机使用与完成率之间可能的关系（只在数据足够时下结论），最后给出下一周期 3 条可执行建议。不要编造数据。\n` + JSON.stringify(reportJSON(r), null, 2);
      try { await navigator.clipboard.writeText(prompt); notify('已复制报告提示词'); } catch { modal('复制报告提示词', area('prompt', '手动复制以下内容', prompt), null, { cancel: '关闭' }); }
      return;
    }
    case 'csv': exportCSV(v); return;
    case 'log': toggleLog(h, b.dataset.date); return;
    case 'logselected': toggleLog(h, habitDay[i] || today()); return;
    case 'postpone': if (t) { t.date = today(); save(); } return;
    case 'postponeall': db.tasks.forEach(x => { if (!x.done && x.date < today()) x.date = today(); }); save(); return;
    case 'savereview': saveReview(); return;
    case 'aicopy': {
      const d = reviewData();
      const prompt = `请基于以下真实记录进行${LABEL[d.scope]}复盘，区分事实、推测和建议，不编造缺失数据。分析目标达成、执行障碍（若有证据）、值得保留的习惯，提供可执行的下一周期计划草稿。\n`
        + JSON.stringify({ period: d.period, range: d.range, goals: d.goals, tasks: d.tasks, habits: d.habits, dayNotes: d.notes, reflection: d.reflection }, null, 2);
      try { await navigator.clipboard.writeText(prompt); notify('已复制 AI 提示词'); }
      catch { modal('复制 AI 复盘提示词', area('prompt', '手动复制以下内容', prompt), null, { cancel: '关闭' }); }
      return;
    }
    case 'mdexport': { const d = reviewData(); downloadFile(`LifeTree-复盘-${(d.week ? d.week.name : d.key.slice(d.key.indexOf('|') + 1)).replace(/[\\/:*?"<>|]/g, '_')}.md`, reviewMarkdown(d), 'text/markdown'); return; }
    case 'export': exportJSON(); return;
    case 'undo': doUndo(); return;
    case 'cheerclose': clearTimeout(cheerTimer); $('#cheer').classList.add('hidden'); return;
    case 'swupdate': navigator.serviceWorker?.getRegistration().then(r => r?.waiting?.postMessage('SKIP_WAITING')); return;
    default: return;
  }
});
document.addEventListener('input', e => {
  if (!db) return;
  const el = e.target;
  if (el.id === 'reflection') { const k = el.dataset.key; db.reviews[k] = Object.assign(db.reviews[k] || { text: '', savedAt: '', snapshot: null }, { text: el.value }); debouncePersist(); }
  if (el.id === 'daynote') { const d = el.dataset.date; if (el.value.trim()) db.dayNotes[d] = el.value; else delete db.dayNotes[d]; debouncePersist(); }
});
document.addEventListener('change', async e => {
  if (!db) return;
  const el = e.target;
  if (el.id === 'date') { if (isDate(el.value)) { day = el.value; selected = null; const w = weekOf(day); if (w) weekId = w.id; render(); } return; }
  if (el.id === 'weekpick') { setWeek(weekById(el.value)); render(); return; }
  if (el.id === 'ailevelreview' && AI_LEVELS[el.value]) { aiLevelReview = el.value; saveUI(); render(); return; }
  if (el.id === 'aileveldata' && AI_LEVELS[el.value]) { aiLevelData = el.value; saveUI(); render(); return; }
  if (el.id === 'phone') { const d = el.dataset.date; if (!isDate(d) || d > today()) return; const raw = el.value.trim(), n = Number(raw); if (raw !== '' && (isNaN(n) || n < 0 || n > 24)) { notify('手机时长请填 0–24 小时'); el.value = dailyOf(d).phone ?? ''; return; } setDaily(d, { phone: raw === '' ? null : Math.round(n * 10) / 10 }); save(); return; }
  if (el.dataset.hdate) { if (isDate(el.value)) habitDay[el.dataset.hdate] = el.value; return; }
  if (el.id === 'import' && el.files[0]) { await importFile(el.files[0]); el.value = ''; }
});
document.addEventListener('toggle', e => { if (e.target.classList?.contains('hist')) histOpen = e.target.open; }, true);
document.addEventListener('keydown', e => { // 回车发送追问 / 对话
  if (!db || e.key !== 'Enter' || e.isComposing) return;
  const el = e.target; if (!(el instanceof HTMLInputElement) || !el.classList.contains('ai-ask')) return;
  e.preventDefault(); const q = el.value.trim(); if (!q) return;
  if (el.id === 'ai-chat-input') aiChat(q); else if (el.dataset.id) aiRun(el.dataset.id, q, true);
});
window.addEventListener('hashchange', () => { if (!db) return; const id = location.hash.slice(1); if (PAGES.some(p => p.id === id)) { page = id; saveUI(); render(); } });

/* ---------- 启动 ---------- */
/* 向服务器确认登录状态：已登录 → 进入并同步；未登录 → 登录页（服务器还没有账户时为创建页）；
   连不上服务器但本机有上次的账户 → 用本机副本离线进入，联网后同步 */
async function boot() {
  try {
    const me = await api('me'); server.ai = me.ai;
    if (me.user) await startSession(me.user); else lockApp(me.setup ? 'create' : 'login');
  } catch (e) {
    const u = cachedUser();
    if (e.offline && u) { enterApp(u); setSync('offline', e.message); } else lockApp('login', e.message);
  }
}
boot();
document.addEventListener('visibilitychange', () => { if (db && document.visibilityState === 'visible') syncNow(); });
window.addEventListener('online', () => { if (db) syncNow(); });
setInterval(() => { if (db && document.visibilityState !== 'hidden') syncNow(); }, 60000);
let tday = today();
setInterval(() => { if (today() !== tday) { tday = today(); if (db) render(); } }, 60000);
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').then(reg => {
    const prompt = () => notify('新版本已就位', { act: 'swupdate', label: '刷新' }, 0);
    if (reg.waiting && navigator.serviceWorker.controller) prompt();
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) prompt(); }); });
  }).catch(() => {});
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!refreshing) { refreshing = true; location.reload(); } });
}
