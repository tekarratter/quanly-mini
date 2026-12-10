// Cấu hình hệ thống (data/system.json – KHÔNG nằm trong CSDL nên không lộ qua API/MCP), mạng LAN, sao lưu và phục hồi.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { config, DATA_DIR } from './config.js';
import { db, T, TABLES, SCHEMA, all, run, tx } from './db.js';
import { AppError } from './services.js';

const gzip = promisify(zlib.gzip), gunzip = promisify(zlib.gunzip);
const FILE = path.join(DATA_DIR, 'system.json');
export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const HANDOVER_DIR = path.join(DATA_DIR, 'handovers');
const DEFAULTS = {
  lan: { enabled: true },
  telegram: { token: '', chats: [], events: { quotes: true, contracts: true, handovers: true, warranties: true, security: true, backup: true }, daily: { enabled: true, time: '17:30' }, weekly: { enabled: false }, last_daily: '', last_weekly: '' },
  backup: { enabled: true, time: '12:00', keep: 30, extra_dir: '', last: '' },
};
let cache = null;
export function sys() {
  if (cache) return cache;
  let f = {};
  if (fs.existsSync(FILE)) f = JSON.parse(fs.readFileSync(FILE, 'utf8')); // hỏng thì báo lỗi, không âm thầm ghi đè
  cache = {
    lan: { ...DEFAULTS.lan, ...f.lan },
    telegram: { ...DEFAULTS.telegram, ...f.telegram, events: { ...DEFAULTS.telegram.events, ...f.telegram?.events }, daily: { ...DEFAULTS.telegram.daily, ...f.telegram?.daily }, weekly: { ...DEFAULTS.telegram.weekly, ...f.telegram?.weekly } },
    backup: { ...DEFAULTS.backup, ...f.backup },
  };
  return cache;
}
export function saveSys(section, patch) {
  const s = sys();
  s[section] = { ...s[section], ...patch };
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(s, null, 1), { mode: 0o600 });
  fs.renameSync(FILE + '.tmp', FILE);
  return s[section];
}
export const validTime = (t) => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new AppError('Giờ không hợp lệ (dạng HH:MM)'); return t; };

// ---------- LAN ----------
const bare = (ip) => String(ip || '').replace(/^::ffff:/, '');
export const isLoopback = (ip) => ['127.0.0.1', '::1'].includes(bare(ip));
/** Chỉ nhận máy trong mạng nội bộ; địa chỉ Internet bị từ chối. */
export const isPrivate = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd]|fe80:)/i.test(bare(ip));
export function lanUrls() {
  return Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal && isPrivate(i.address) && !i.address.startsWith('169.254')).map((i) => `http://${i.address}:${config.port}`);
}

// ---------- sao lưu ----------
const SKIP = ['users', 'sessions', 'audit_log']; // tài khoản giữ nguyên khi phục hồi
const DATA_TABLES = TABLES.filter((t) => !SKIP.includes(t));
const LATER = ['distributors']; // bảng thêm sau, file sao lưu cũ không có
const NAME = /^quanly-[\w-]+\.qmbak$/;
const stamp = () => new Date().toLocaleString('sv-SE').replace(/[^\d]/g, '').replace(/^(\d{8})(\d{6}).*$/, '$1-$2');
export let restoring = false;

export async function createBackup(reason = 'tay') {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const tables = {};
  await tx(async () => { for (const t of DATA_TABLES) tables[t] = await all(`SELECT * FROM ${T[t]}`); });
  const files = fs.existsSync(HANDOVER_DIR)
    ? fs.readdirSync(HANDOVER_DIR, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => ({ name: f.name, data: fs.readFileSync(path.join(HANDOVER_DIR, f.name)).toString('base64') })) : [];
  const counts = Object.fromEntries(DATA_TABLES.map((t) => [t, tables[t].length]));
  const buf = await gzip(JSON.stringify({ app: 'quan-ly-datapower', format: 1, created_at: new Date().toISOString(), reason, counts, tables, files }));
  const name = `quanly-${stamp()}-${reason}.qmbak`;
  const file = path.join(BACKUP_DIR, name);
  fs.writeFileSync(file + '.tmp', buf);
  await readBackup(fs.readFileSync(file + '.tmp')); // đọc lại để chắc file dùng được
  fs.renameSync(file + '.tmp', file);
  const b = sys().backup;
  let warning = '';
  if (b.extra_dir) {
    try { fs.mkdirSync(b.extra_dir, { recursive: true }); fs.copyFileSync(file, path.join(b.extra_dir, name)); prune(b.extra_dir, b.keep); }
    catch (e) { warning = `Không chép được sang ${b.extra_dir}: ${e.message}`; }
  }
  prune(BACKUP_DIR, b.keep);
  return { name, size: buf.length, counts, warning };
}
/** Chỉ dọn bản tự động; bản tạo tay và bản trước phục hồi giữ nguyên. */
function prune(dir, keep) {
  const auto = fs.readdirSync(dir).filter((f) => NAME.test(f) && f.endsWith('-tudong.qmbak')).sort().reverse();
  for (const f of auto.slice(Math.max(1, Number(keep) || 30))) fs.rmSync(path.join(dir, f), { force: true });
}
export function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter((f) => NAME.test(f)).map((name) => { const st = fs.statSync(path.join(BACKUP_DIR, name)); return { name, size: st.size, time: st.mtime.toLocaleString('sv-SE') }; }).sort((a, b) => b.time.localeCompare(a.time));
}
export function backupPath(name) {
  const f = path.join(BACKUP_DIR, String(name));
  if (!NAME.test(String(name)) || !fs.existsSync(f)) throw new AppError('Không có bản sao lưu này', 404);
  return f;
}
export async function readBackup(buf) {
  let d;
  try { d = JSON.parse(await new Promise((res, rej) => zlib.gunzip(buf, { maxOutputLength: 1024 ** 3 }, (e, r) => (e ? rej(e) : res(r.toString('utf8')))))); }
  catch { throw new AppError('File sao lưu bị hỏng hoặc không đúng định dạng'); }
  if (!['quan-ly-datapower', 'quan-ly-viettech'].includes(d.app) || d.format !== 1 || !d.tables) throw new AppError('Đây không phải file sao lưu của Quản lí DataPower');
  // bản sao lưu cũ chưa có danh mục nhà phân phối: bỏ qua, giữ danh mục hiện tại
  const missing = (t) => LATER.includes(t) && d.tables[t] === undefined && d.counts?.[t] === undefined;
  for (const t of DATA_TABLES) if (!missing(t)) if (!Array.isArray(d.tables[t]) || d.tables[t].length !== d.counts?.[t]) throw new AppError(`File sao lưu thiếu dữ liệu bảng ${t}`);
  d.files = Array.isArray(d.files) ? d.files : [];
  for (const f of d.files) if (typeof f?.name !== 'string' || !f.name || path.basename(f.name) !== f.name || /[\\/:]/.test(f.name) || f.name.startsWith('.')) throw new AppError('File sao lưu có tên tệp không hợp lệ');
  return d;
}
/** Thay toàn bộ dữ liệu bằng bản sao lưu. Luôn tự sao lưu hiện trạng trước; lỗi giữa chừng thì CSDL giữ nguyên. */
export async function restoreBackup(buf) {
  if (restoring) throw new AppError('Đang phục hồi, vui lòng đợi', 409);
  const d = await readBackup(buf);
  restoring = true;
  try {
    const safety = await createBackup('truocphuchoi');
    const names = new Set(d.files.map((f) => f.name));
    const qi = (n) => (db.dialect === 'mysql' ? `\`${n}\`` : `"${n}"`);
    // tệp: ghi trước, chưa xoá tệp cũ (nếu CSDL lỗi thì tệp cũ còn trong bản trước phục hồi)
    fs.mkdirSync(HANDOVER_DIR, { recursive: true });
    await tx(async () => {
      for (const t of DATA_TABLES) {
        if (!d.tables[t]) continue;
        const cols = Object.keys(SCHEMA[t]);
        await run(`DELETE FROM ${T[t]}`);
        for (const r of d.tables[t]) {
          const row = { ...r };
          if (t === 'handovers' && row.file_path) { // đường dẫn luôn nằm trong thư mục của máy này
            const n = path.win32.basename(String(row.file_path));
            row.file_path = names.has(n) ? path.join(HANDOVER_DIR, n) : null;
            if (!row.file_path) row.file_name = null;
          }
          const pgTail = db.dialect === 'postgres' && !SCHEMA[t].id ? ' ON CONFLICT DO NOTHING' : '';
          await run(`INSERT INTO ${qi(T[t])} (${cols.map(qi).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})${pgTail}`, cols.map((c) => row[c] ?? null));
        }
        if (db.dialect === 'postgres' && SCHEMA[t].id) await all(`SELECT setval(pg_get_serial_sequence('${T[t]}', 'id'), COALESCE((SELECT MAX(id) FROM ${T[t]}), 0) + 1, false)`);
      }
      for (const f of d.files) fs.writeFileSync(path.join(HANDOVER_DIR, f.name), Buffer.from(String(f.data), 'base64'));
    });
    return { ok: true, safety: safety.name, counts: d.counts, files: d.files.length, created_at: d.created_at };
  } finally { restoring = false; }
}
