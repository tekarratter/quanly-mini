// Tài khoản, phiên đăng nhập, phân quyền theo chức năng và nhật ký thao tác.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { T, get, all, run, now } from './db.js';
import { AppError } from './services.js';

const scrypt = promisify(crypto.scrypt);
const TTL = 14 * 24 * 3600 * 1000;
export const COOKIE = 'qm_sid';

export const MODULES = {
  quotes: 'Báo giá', contracts: 'Hợp đồng mua bán', handovers: 'Biên bản bàn giao', warranties: 'Quản lý bảo hành', distributors: 'Nhà phân phối',
  customers: 'Khách hàng', products: 'Sản phẩm', templates: 'Mẫu HĐ & báo giá', terms: 'Bộ điều khoản', settings: 'Cài đặt công ty',
};
export const ACTIONS = { view: 'Xem', create: 'Tạo mới', edit: 'Sửa (ghi)', delete: 'Xoá' };
export const INTERNAL_KEYS = ['gia_von', 'lai_pct']; // chỉ người có quyền products.cost được thấy

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const parse = (u) => { let perms = {}; try { perms = JSON.parse(u.perms || '{}'); } catch { /* hỏng → không có quyền */ } return { ...u, perms, active: !!Number(u.active) }; };
const pub = ({ password_hash, ...u }) => u;
export const can = (u, mod, act = 'view') => !!u && (u.role === 'admin' || (u.perms?.[mod] || []).includes(act));

function cleanPerms(p) {
  const out = {};
  for (const m of Object.keys(MODULES)) {
    const allowed = [...Object.keys(ACTIONS), ...(m === 'products' ? ['cost'] : [])];
    const list = allowed.filter((a) => Array.isArray(p?.[m]) && p[m].includes(a));
    if (list.length && !list.includes('view')) list.unshift('view'); // tạo / sửa / xoá thì phải xem được
    if (list.length) out[m] = list;
  }
  return out;
}
async function hash(pw) {
  if (String(pw || '').length < 8) throw new AppError('Mật khẩu phải có ít nhất 8 ký tự');
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${(await scrypt(String(pw), salt, 64)).toString('hex')}`;
}
async function verify(pw, stored) {
  const [salt, h] = String(stored).split(':');
  return crypto.timingSafeEqual(await scrypt(String(pw ?? ''), salt, 64), Buffer.from(h, 'hex'));
}
const DUMMY = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

export const userCount = async () => Number((await get(`SELECT COUNT(*) AS n FROM ${T.users}`)).n);
export const listUsers = async () => (await all(`SELECT * FROM ${T.users} ORDER BY id`)).map((u) => pub(parse(u)));
async function byId(id) {
  const u = await get(`SELECT * FROM ${T.users} WHERE id = ?`, [Number(id)]);
  if (!u) throw new AppError('Không tìm thấy tài khoản', 404);
  return parse(u);
}
const dropSessions = (id, keep = '') => run(`DELETE FROM ${T.sessions} WHERE user_id = ? AND token <> ?`, [Number(id), keep ? sha(keep) : '']);
async function otherAdmins(id) {
  return Number((await get(`SELECT COUNT(*) AS n FROM ${T.users} WHERE role = 'admin' AND active = 1 AND id <> ?`, [Number(id)])).n);
}

export async function createUser(d) {
  const username = String(d.username || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new AppError('Tên đăng nhập gồm 3–32 ký tự: chữ không dấu, số, dấu . _ -');
  const h = await hash(d.password);
  if (await get(`SELECT id FROM ${T.users} WHERE username = ?`, [username])) throw new AppError('Tên đăng nhập đã có');
  const r = await run(`INSERT INTO ${T.users} (username, full_name, password_hash, role, perms, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [username, String(d.full_name || username).trim(), h, d.role === 'admin' ? 'admin' : 'user', JSON.stringify(cleanPerms(d.perms)), 1, now(), now()]);
  return pub(await byId(r.id));
}
export async function updateUser(id, d) {
  const u = await byId(id);
  const role = d.role === undefined ? u.role : d.role === 'admin' ? 'admin' : 'user';
  const active = d.active === undefined ? u.active : !!d.active;
  if (u.role === 'admin' && (role !== 'admin' || !active) && !(await otherAdmins(id))) throw new AppError('Phải còn ít nhất một quản trị viên đang hoạt động');
  const h = d.password ? await hash(d.password) : u.password_hash;
  await run(`UPDATE ${T.users} SET full_name = ?, role = ?, perms = ?, active = ?, password_hash = ?, updated_at = ? WHERE id = ?`,
    [String(d.full_name ?? u.full_name).trim(), role, JSON.stringify(d.perms === undefined ? u.perms : cleanPerms(d.perms)), active ? 1 : 0, h, now(), u.id]);
  if (d.password || !active) await dropSessions(u.id);
  return pub(await byId(id));
}
export async function deleteUser(id, me) {
  const u = await byId(id);
  if (u.id === me.id) throw new AppError('Không thể tự xoá tài khoản của mình');
  if (u.role === 'admin' && !(await otherAdmins(id))) throw new AppError('Phải còn ít nhất một quản trị viên');
  await dropSessions(u.id);
  await run(`DELETE FROM ${T.users} WHERE id = ?`, [u.id]);
  return { ok: true };
}
export async function changeOwnPassword(me, { current, password }, token) {
  const u = await byId(me.id);
  if (!(await verify(current, u.password_hash))) throw new AppError('Mật khẩu hiện tại không đúng');
  await run(`UPDATE ${T.users} SET password_hash = ?, updated_at = ? WHERE id = ?`, [await hash(password), now(), u.id]);
  await dropSessions(u.id, token);
  return { ok: true };
}

// ---------- đăng nhập ----------
const fails = new Map(); // khoá tạm 5 phút sau 6 lần sai
const keysOf = (ip, name) => [`ip:${ip}`, `u:${name}`];
export async function login(username, password, ip) {
  const name = String(username || '').trim().toLowerCase().slice(0, 64);
  if (fails.size > 5000) fails.clear();
  for (const k of keysOf(ip, name)) {
    const f = fails.get(k);
    if (f && f.until > Date.now()) throw new AppError('Sai quá nhiều lần. Đợi 5 phút rồi thử lại', 429);
  }
  const row = await get(`SELECT * FROM ${T.users} WHERE username = ?`, [name]);
  const ok = await verify(password, row?.password_hash || DUMMY);
  if (!row || !ok || !Number(row.active)) {
    let locked = false;
    for (const k of keysOf(ip, name)) {
      const f = fails.get(k) || { n: 0, until: 0 };
      f.n += 1;
      if (f.n >= 6) { f.n = 0; f.until = Date.now() + 5 * 60_000; locked = true; }
      fails.set(k, f);
    }
    const e = new AppError('Sai tên đăng nhập hoặc mật khẩu', 401); e.locked = locked; e.username = name; throw e;
  }
  for (const k of keysOf(ip, name)) fails.delete(k);
  return { user: pub(parse(row)), token: await newSession(row.id) };
}
export async function newSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await run(`DELETE FROM ${T.sessions} WHERE expires < ?`, [String(Date.now())]);
  await run(`INSERT INTO ${T.sessions} (token, user_id, expires, created_at) VALUES (?, ?, ?, ?)`, [sha(token), Number(userId), String(Date.now() + TTL), now()]);
  return token;
}
export const endSession = (token) => run(`DELETE FROM ${T.sessions} WHERE token = ?`, [sha(token || '')]);
export async function userOfToken(token) {
  if (!token) return null;
  const s = await get(`SELECT * FROM ${T.sessions} WHERE token = ?`, [sha(token)]);
  if (!s || Number(s.expires) < Date.now()) return null;
  const u = await get(`SELECT * FROM ${T.users} WHERE id = ?`, [s.user_id]);
  return u && Number(u.active) ? pub(parse(u)) : null;
}

// ---------- phân quyền cho từng đường dẫn API ----------
// Trả về 'open' (mọi người đã đăng nhập) | 'admin' | hàm(user) => được phép?
export function ruleFor(method, p) {
  const read = method === 'GET' || method === 'HEAD';
  const seg = p.split('/').filter(Boolean); // bỏ tiền tố /api
  const [a, id, sub] = seg;
  if (['meta', 'auth'].includes(a)) return 'open';
  const uses = (u, mods) => mods.some((m) => can(u, m, 'create') || can(u, m, 'edit'));
  const std = (mod, also = []) => (u) => {
    if (read) return can(u, mod) || uses(u, also);
    return can(u, mod, method === 'POST' ? 'create' : method === 'DELETE' ? 'delete' : 'edit');
  };
  switch (a) {
    case 'customers': return std('customers', id ? [] : ['quotes', 'contracts', 'handovers', 'warranties']);
    case 'products':
      if (id === 'bulk') return (u) => can(u, 'products', 'create') && can(u, 'products', 'edit');
      return std('products', ['quotes', 'contracts', 'handovers']);
    case 'quotes':
      if (!read && (sub === 'status' || sub === 'restore')) return (u) => can(u, 'quotes', 'edit');
      if (read && !id) return (u) => can(u, 'quotes') || can(u, 'contracts', 'create') || can(u, 'handovers', 'create'); // chọn báo giá để lập HĐ / biên bản
      return std('quotes');
    case 'revisions': return std('quotes');
    case 'contracts':
      if (id === 'from-quote') return (u) => can(u, 'contracts', 'create') && can(u, 'quotes');
      return std('contracts', id === 'meta' ? ['quotes'] : []);
    case 'handovers':
      if (id === 'from-quote') return (u) => can(u, 'handovers', 'create') && can(u, 'quotes');
      if (sub === 'file' && !read) return (u) => can(u, 'handovers', 'edit');
      return std('handovers');
    case 'warranties':
      if (sub === 'step' || sub === 'exchange') return (u) => can(u, 'warranties', 'edit');
      return std('warranties');
    case 'distributors': return std('distributors');
    case 'contract-templates':
      if (id === 'preview') return (u) => can(u, 'templates') && can(u, 'contracts');
      return std('templates', ['contracts']);
    case 'templates':
      if (id === 'preview') return (u) => can(u, 'templates') && can(u, 'quotes');
      return std('templates');
    case 'contract-template-reference': case 'contract-template-defaults': case 'template-reference': return std('templates', ['contracts']);
    case 'terms': return std('terms');
    case 'settings': case 'product-fields': return std('settings');
    case 'assets':
      if (read) return (u) => can(u, 'settings') || can(u, 'templates');
      return (u) => can(u, 'settings', method === 'DELETE' ? 'delete' : 'edit'); // POST ghi đè được ảnh trùng tên
    default: return 'admin'; // deploy, users, telegram, backup, lan… và mọi đường dẫn mới
  }
}
export const allowed = (u, rule) => u.role === 'admin' || rule === 'open' || (typeof rule === 'function' && rule(u));

/** Bỏ giá vốn / lãi khỏi dữ liệu trả về. */
export function stripInternal(v) {
  if (Array.isArray(v)) return v.map(stripInternal);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => !INTERNAL_KEYS.includes(k)).map(([k, x]) => [k, stripInternal(x)]));
  return v;
}
