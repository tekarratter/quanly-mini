// Nhật ký thao tác: ai, lúc nào, làm gì, đổi trường nào (giá trị cũ → mới). Dùng cho cả web và Claude (MCP).
// Ghi nhật ký bị lỗi thì chỉ báo ở server.log, không làm hỏng thao tác của người dùng.
import { T, get, all, run, now } from './db.js';

export const AUDIT_MODULES = {
  quotes: 'Báo giá', contracts: 'Hợp đồng', handovers: 'Biên bản bàn giao', warranties: 'Bảo hành', distributors: 'Nhà phân phối', customers: 'Khách hàng', products: 'Sản phẩm',
  templates: 'Mẫu', terms: 'Điều khoản', settings: 'Cài đặt', assets: 'Ảnh', users: 'Người dùng', auth: 'Đăng nhập', system: 'Hệ thống', backup: 'Sao lưu', audit: 'Nhật ký',
};
export const AUDIT_ACTS = { create: 'Tạo mới', edit: 'Sửa', delete: 'Xoá', export: 'Xuất / tải file', login: 'Đăng nhập', logout: 'Đăng xuất', fail: 'Đăng nhập sai', denied: 'Bị từ chối quyền', restore: 'Phục hồi', other: 'Khác' };
const SECRET = /pass|token|secret|api_?key|database_url/i;
const IGNORE = new Set(['id', 'created_at', 'updated_at', 'version']);
const TABLE_OF = { quotes: 'quotes', contracts: 'contracts', handovers: 'handovers', warranties: 'warranties', distributors: 'distributors', customers: 'customers', products: 'products', templates: 'templates', 'contract-templates': 'contract_templates', terms: 'terms_sets', settings: 'settings', 'product-fields': 'settings', users: 'users' };
const MODULE_OF = { 'contract-templates': 'templates', 'product-fields': 'settings', revisions: 'quotes', deploy: 'system', telegram: 'system', system: 'system' };

const cut = (s, n = 300) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + '…' : s; };
const parse = (v) => { if (typeof v !== 'string' || !/^[[{]/.test(v)) return v; try { return JSON.parse(v); } catch { return v; } };
const itemLine = (x) => (x && typeof x === 'object' ? [x.name || x.code || '', x.qty != null ? `× ${x.qty}` : '', x.unit_price != null ? `@ ${x.unit_price}` : ''].filter(Boolean).join(' ') : String(x));
const text = (v) => (v === null || v === undefined ? '' : Array.isArray(v) ? v.map(itemLine).join('\n') : typeof v === 'object' ? JSON.stringify(v) : String(v));
function flat(row) {
  const o = {};
  for (const [k, raw] of Object.entries(row || {})) {
    if (IGNORE.has(k)) continue;
    if (k === 'password_hash') { o.password = raw; continue; }
    const v = parse(raw);
    if (v && typeof v === 'object' && !Array.isArray(v)) for (const [kk, x] of Object.entries(v)) o[`${k}.${kk}`] = x;
    else o[k] = v;
  }
  return o;
}
/** Danh sách trường thay đổi: [{f, o, n}]. Không ghi mật khẩu / token. */
export function diff(a, b) {
  const x = flat(a), y = flat(b), out = [];
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    const o = text(x[k]), n = text(y[k]);
    if (o === n || (JSON.stringify(x[k]) === JSON.stringify(y[k]))) continue;
    if (SECRET.test(k)) out.push({ f: k, o: o && '(ẩn)', n: n && '(ẩn)' });
    else out.push({ f: k, o: cut(o), n: cut(n) });
  }
  // mảng đổi mà phần tóm tắt giống nhau (vd chỉ đổi mô tả dòng hàng)
  for (const k of Object.keys(x)) if (Array.isArray(x[k]) && JSON.stringify(x[k]) !== JSON.stringify(y[k]) && text(x[k]) === text(y[k])) out.push({ f: k, o: '(đổi chi tiết dòng hàng)', n: '' });
  return out.slice(0, 60);
}
const label = (r) => (r ? [r.number || r.code || r.username || r.skey, r.name || r.full_name || r.customer_name || r.buyer_name || r.receiver_name || r.product_name].filter(Boolean).join(' · ') : '');

async function snap(table) {
  const rows = await all(`SELECT * FROM ${T[table]}`);
  return new Map(rows.map((r) => [String(r.id ?? r.skey), r]));
}
const rowOf = async (table, id) => get(`SELECT * FROM ${T[table]} WHERE ${table === 'settings' ? 'skey' : 'id'} = ?`, [table === 'settings' ? id : Number(id)]);
const findIn = (m, key) => { if (key === undefined || key === null || key === '') return null; const k = String(key); return m.get(k) || [...m.values()].find((r) => [r.number, r.code].some((x) => x && String(x).toLowerCase() === k.toLowerCase())) || null; };

export async function write(e) {
  try {
    const changes = e.changes?.length ? JSON.stringify(e.changes) : '';
    await run(`INSERT INTO ${T.audit_log} (username, action, detail, ip, created_at, module, act, source, changes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [cut(e.username, 60), cut(e.action || AUDIT_ACTS[e.act] || '', 200), cut(e.detail, 500), e.ip || '', now(), e.module || '', e.act || 'other', e.source || 'web', changes]);
  } catch (err) { console.error('[audit]', err.message); }
}

/** Chụp dữ liệu trước thao tác; gọi hàm trả về sau khi thao tác xong. */
async function begin(table) {
  let before = null;
  try { if (table) before = await snap(table); } catch (e) { console.error('[audit]', e.message); }
  return async (base, { ids = [], target, act, fallback = '' }) => {
    try {
      const done = [];
      if (table === 'settings' && before) {
        const after = await snap(table), ch = [];
        for (const k of new Set([...before.keys(), ...after.keys()])) {
          if (before.get(k)?.svalue === after.get(k)?.svalue) continue;
          ch.push(...diff({ [k]: before.get(k)?.svalue }, { [k]: after.get(k)?.svalue }));
        }
        return write({ ...base, act, detail: fallback, changes: ch });
      }
      if (before && table) {
        if (act === 'delete') {
          const old = findIn(before, target);
          if (old) done.push({ act, detail: label(old), changes: diff(old, null) });
        } else {
          const t = ids.length ? ids : [findIn(before, target)?.id];
          for (const id of t.filter((x) => x !== undefined && x !== null)) {
            const old = before.get(String(id)), cur = await rowOf(table, id);
            if (!old && !cur) continue;
            const ch = diff(old, cur);
            if (old && !ch.length && t.length > 1) continue; // nhập hàng loạt: bỏ dòng không đổi
            done.push({ act: old ? (act === 'create' ? 'edit' : act) : 'create', detail: label(cur || old), changes: ch });
          }
        }
      }
      if (!done.length) return write({ ...base, act, detail: fallback });
      for (const d of done) await write({ ...base, ...d });
    } catch (e) { console.error('[audit]', e.message); return write({ ...base, act, detail: fallback }); }
  };
}
const idsOf = (r) => (Array.isArray(r) ? r : [r]).map((x) => x?.id).filter((x) => x !== undefined && x !== null);

// ---------- web ----------
const EXPORT = /^\/(?:(quotes|contracts|handovers|warranties)\/([^/]+)\/(pdf|doc|file|receipt)|(backup)\/file\/(.+)|(audit)\/export)\/?$/i;
/** Gắn ghi nhật ký vào một yêu cầu web đã qua kiểm tra quyền. */
export async function trackWeb(req, res, p, ip) {
  const base = { username: req.user.username, ip, source: 'web' };
  if (req.method === 'GET' || req.method === 'HEAD') {
    const m = EXPORT.exec(p);
    if (m && req.method === 'GET') res.on('finish', async () => {
      if (res.statusCode >= 400) return;
      let d = m[5] ? decodeURIComponent(m[5]) : '';
      if (m[1]) { try { d = `${label(await rowOf(m[1].toLowerCase(), m[2])) || m[2]} (${m[3] === 'receipt' ? 'phiếu nhận' : m[3]})`; } catch { d = `${m[2]} (${m[3]})`; } }
      write({ ...base, module: (m[1] || m[4] || m[6]).toLowerCase(), act: 'export', detail: d });
    });
    return;
  }
  if (/preview$/i.test(p) || /^\/(deploy\/test|telegram\/(chats|test|report))/i.test(p)) return;
  const [a0, id, sub, rid] = p.split('/').filter(Boolean);
  const a = a0.toLowerCase();
  if (a === 'auth') { res.on('finish', () => { if (res.statusCode < 400) write({ ...base, module: 'auth', act: id === 'logout' ? 'logout' : 'edit', detail: id === 'password' ? 'Tự đổi mật khẩu' : '' }); }); return; }
  let act = req.method === 'DELETE' ? 'delete' : req.method === 'PUT' ? 'edit' : 'create';
  if (['status', 'step', 'exchange', 'restore', 'file'].includes(sub) && a !== 'backup') act = 'edit';
  if (a === 'backup' && ['restore', 'upload'].includes(id)) act = 'restore';
  if (['deploy', 'telegram', 'system', 'settings', 'product-fields'].includes(a)) act = 'edit';
  if (a === 'backup' && id === 'config') act = 'edit';
  const isNew = act === 'create';
  const note = { status: 'Đổi trạng thái', step: `Bước bảo hành: ${rid || ''}`, exchange: 'Đổi mới', restore: 'Khôi phục phiên bản cũ', file: req.method === 'DELETE' ? 'Gỡ file đã ký' : 'Đính kèm file đã ký', duplicate: 'Nhân bản' }[sub];
  const fin = await begin(TABLE_OF[a]);
  let result; const j = res.json.bind(res);
  res.json = (b) => { result = b; return j(b); };
  res.on('finish', () => {
    const b2 = { ...base, module: MODULE_OF[a] || a, action: note };
    if (res.statusCode === 403) return write({ ...b2, act: 'denied', detail: `${req.method} ${p}`, action: undefined });
    if (res.statusCode >= 400) return;
    const extra = a === 'system' ? `LAN: ${req.body?.enabled ? 'bật' : 'tắt'}` : a === 'telegram' ? 'Cấu hình Telegram' : a === 'deploy' ? 'Đổi cơ sở dữ liệu' : a === 'backup' ? (id === 'config' ? 'Cấu hình sao lưu' : result?.name || decodeURIComponent(sub || '') || 'từ file tải lên') : a === 'assets' ? (id ? decodeURIComponent(id) : req.body?.name) : (id || '');
    const target = isNew ? undefined : id;
    fin(b2, { ids: isNew ? idsOf(result) : [], target, act, fallback: extra || '' });
  });
}
export const deny = (req, p, ip) => { if (req.method !== 'GET' && req.method !== 'HEAD') { const a = p.split('/').filter(Boolean)[0]?.toLowerCase() || ''; write({ username: req.user.username, ip, source: 'web', module: MODULE_OF[a] || a, act: 'denied', detail: `${req.method} ${p}` }); } };

// ---------- Claude (MCP) ----------
export function toolInfo(name) {
  let act = /^delete_/.test(name) ? 'delete' : /^(create|duplicate|upload|provision)_/.test(name) ? 'create' : /^(update|exchange|save|set|restore|attach|configure|mark)_/.test(name) || name === 'warranty_step' ? 'edit' : /^export_/.test(name) ? 'export' : null;
  if (!act) return null;
  const x = [[/quote_types|product_fields|settings|setup_done/, 'settings', 'settings'], [/database/, 'system', null], [/contract_template/, 'templates', 'contract_templates'], [/template/, 'templates', 'templates'], [/contract/, 'contracts', 'contracts'], [/handover/, 'handovers', 'handovers'],
    [/distributor/, 'distributors', 'distributors'], [/warranty/, 'warranties', 'warranties'], [/quote/, 'quotes', 'quotes'], [/customer/, 'customers', 'customers'], [/product/, 'products', 'products'], [/terms/, 'terms', 'terms_sets'], [/asset/, 'assets', null]].find(([re]) => re.test(name));
  return { act, module: x?.[1] || '', table: x?.[2] || null };
}
export async function trackTool(name, args, fn) {
  const i = toolInfo(name);
  if (!i) return fn();
  const fin = await begin(i.table);
  const r = await fn();
  if (r?.isError) return r;
  let res = null;
  for (const c of r?.content || []) if (c.type === 'text') { try { res = JSON.parse(c.text); break; } catch { /* không phải JSON */ } }
  const target = args.id ?? args.quote_id ?? args.code ?? args.number;
  const ids = i.act === 'delete' || i.act === 'export' ? [] : idsOf(res);
  const base = { username: 'Claude (MCP)', source: 'ai', module: i.module, action: name };
  if (i.act === 'export') {
    let d = String(target ?? '');
    try { if (target !== undefined) d = label(await rowOf(i.table, target)) || d; } catch { /* giữ mã */ }
    await write({ ...base, act: 'export', detail: `${d}${args.format ? ` (${args.format})` : ''}` });
  } else await fin(base, { ids, target: /_from_quote$/.test(name) ? undefined : target, act: i.act, fallback: String(args.name || target || '') });
  return r;
}

// ---------- xem ----------
function where(q) {
  const w = [], p = [];
  for (const k of ['username', 'module', 'act', 'source']) if (q[k]) { w.push(`${k} = ?`); p.push(String(q[k])); }
  if (/^\d{4}-\d\d-\d\d$/.test(q.from || '')) { w.push('created_at >= ?'); p.push(`${q.from} 00:00:00`); }
  if (/^\d{4}-\d\d-\d\d$/.test(q.to || '')) { w.push('created_at <= ?'); p.push(`${q.to} 23:59:59`); }
  if (q.q) { w.push('(LOWER(detail) LIKE ? OR LOWER(action) LIKE ? OR LOWER(changes) LIKE ? OR LOWER(username) LIKE ? OR ip LIKE ?)'); const s = `%${String(q.q).toLowerCase().slice(0, 100)}%`; p.push(s, s, s, s, s); }
  return [w.length ? 'WHERE ' + w.join(' AND ') : '', p];
}
export async function list(q = {}) {
  const [w, p] = where(q);
  const size = Math.min(500, Math.max(1, Math.floor(Number(q.limit)) || 50)), page = Math.max(1, Math.floor(Number(q.page)) || 1);
  const total = Number((await get(`SELECT COUNT(*) AS n FROM ${T.audit_log} ${w}`, p)).n);
  const rows = await all(`SELECT * FROM ${T.audit_log} ${w} ORDER BY id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`, p);
  const users = (await all(`SELECT DISTINCT username FROM ${T.audit_log} WHERE username <> '' ORDER BY username`)).map((x) => x.username);
  return { total, page, size, users, modules: AUDIT_MODULES, acts: AUDIT_ACTS, rows: rows.map((r) => ({ ...r, changes: parse(r.changes || '[]') })) };
}
export async function csv(q = {}) {
  const [w, p] = where(q);
  const rows = await all(`SELECT * FROM ${T.audit_log} ${w} ORDER BY id DESC LIMIT 50000`, p);
  const c = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; }; // chống công thức lạ khi mở bằng Excel
  const ch = (r) => { const a = parse(r.changes || '[]'); return Array.isArray(a) ? a.map((x) => `${x.f}: ${x.o} → ${x.n}`).join('\n') : ''; };
  return '﻿' + [['Lúc', 'Người', 'Nguồn', 'Chức năng', 'Thao tác', 'Ghi chú', 'Đối tượng', 'Thay đổi', 'Máy'], ...rows.map((r) => [r.created_at, r.username, r.source === 'ai' ? 'Claude' : 'Web', AUDIT_MODULES[r.module] || r.module, AUDIT_ACTS[r.act] || '', r.action, r.detail, ch(r), r.ip])].map((x) => x.map(c).join(',')).join('\r\n');
}
