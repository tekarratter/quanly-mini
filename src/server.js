// Web server: UI (public/), REST API (/api), MCP over Streamable HTTP (/mcp)
import express from 'express';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { config, ROOT, ENV_FILE, writeEnv, dbConfigFromEnv, dbConfigFromEnvFile, maskUrl } from './config.js';
import { initDb, db, T, get, testConnection, copyData, switchDb } from './db.js';
import * as S from './services.js';
import * as C from './contracts.js';
import * as H from './handovers.js';
import * as W from './warranties.js';
import * as N from './distributors.js';
import * as U from './users.js';
import * as Y from './system.js';
import * as A from './audit.js';
import * as TG from './telegram.js';
import { STATUS_LABEL, closeBrowser } from './render.js';
import { buildMcpServer, TEMPLATE_REFERENCE } from './mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

await initDb();
const app = express();
app.disable('x-powered-by');

// ---------- auth ----------
const cookie = (req, name) => (req.headers.cookie || '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === name)?.[1];
const ipOf = (req) => String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
const isLocal = (req) => Y.isLoopback(req.socket.remoteAddress);
const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || req.query.token || '';
const setSid = (res, v, age) => res.setHeader('Set-Cookie', `${U.COOKIE}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}`);
const fail = (res, e) => res.status(e.status || 500).json({ error: e.message });
// máy khác chỉ vào được khi bật LAN và đang ở mạng nội bộ
app.use((req, res, next) => {
  if (isLocal(req) || (Y.sys().lan.enabled && Y.isPrivate(req.socket.remoteAddress))) return next();
  res.status(403).json({ error: 'Truy cập từ máy khác đang tắt' });
});
app.use((req, res, next) => (Y.restoring ? res.status(503).json({ error: 'Đang phục hồi dữ liệu, vui lòng đợi' }) : next()));
// Kiểm tra quyền TRƯỚC khi đọc nội dung gửi lên
app.use(['/api', '/assets'], async (req, res, next) => {
  try {
    const p = req.baseUrl.toLowerCase() === '/api' ? req.path : null; // Express không phân biệt hoa/thường
    if (['/auth/state', '/auth/login', '/auth/setup'].includes(p)) return next();
    // chống trang web lạ gửi lệnh thay người dùng
    if (req.headers.origin && req.method !== 'GET' && new URL(req.headers.origin).host !== req.headers.host) return res.status(403).json({ error: 'Sai nguồn gửi' });
    req.user = config.apiToken && bearer(req) === config.apiToken ? { id: 0, username: 'api', full_name: 'API', role: 'admin', perms: {} } : await U.userOfToken(cookie(req, U.COOKIE));
    if (!req.user) return res.status(401).json({ error: 'auth', login_required: true });
    if (p !== null && !U.allowed(req.user, U.ruleFor(req.method, decodeURIComponent(p).toLowerCase()))) { A.deny(req, decodeURIComponent(p), ipOf(req)); return res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này' }); }
    if (!U.can(req.user, 'products', 'cost')) { const j = res.json.bind(res); res.json = (b) => j(U.stripInternal(b === undefined ? b : JSON.parse(JSON.stringify(b)))); }
    if (p !== null) await A.trackWeb(req, res, decodeURIComponent(p), ipOf(req));
    next();
  } catch (e) { fail(res, e); }
});
app.use(express.json({ limit: '20mb' }));
// Nội dung gửi qua web không được chỉ đường dẫn file trên máy chủ, cũng không được đổi id của lệnh "tạo mới"
app.use('/api', async (req, res, next) => {
  try {
    const b = req.body;
    if (b && typeof b === 'object' && !Array.isArray(b)) {
      if (/^\/(assets|handovers)/i.test(req.path)) { delete b.file_path; delete b.path; delete b.url; }
      if (req.method === 'POST' && !/^\/(products\/bulk)/i.test(req.path)) delete b.id;
      if (req.user) {
        const prodId = /^\/products\/(\d+)$/i.exec(req.path)?.[1];
        if (req.method === 'POST' && /^\/products\/?$/i.test(req.path) && b.code && !U.can(req.user, 'products', 'edit')) {
          if (await get(`SELECT id FROM ${T.products} WHERE code = ?`, [String(b.code).trim()])) throw new S.AppError('Mã sản phẩm đã có; bạn không có quyền sửa', 403);
        }
        // người không được xem giá vốn thì cũng không ghi đè được giá vốn
        if (!U.can(req.user, 'products', 'cost')) {
          const list = Array.isArray(b.products) ? b.products : [b];
          if (/^\/products/i.test(req.path) && req.method !== 'GET') for (const x of list) {
            if (typeof x?.extra === 'string') { try { x.extra = JSON.parse(x.extra); } catch { x.extra = {}; } }
            for (const k of U.INTERNAL_KEYS) { delete x[k]; if (x.extra) delete x.extra[k]; }
            if (x.replace_extra) {
              const code = String(x.code || '').trim();
              const old = prodId ? await S.getProduct(prodId) : code ? await S.getProduct(code).catch(() => null) : null;
              for (const k of U.INTERNAL_KEYS) if (old?.extra?.[k] !== undefined) x.extra = { ...x.extra, [k]: old.extra[k] };
            }
          }
        }
      }
    }
    next();
  } catch (e) { fail(res, e); }
});

app.get('/api/auth/state', async (req, res) => { try { res.json({ setup_needed: !(await U.userCount()), local: isLocal(req) }); } catch (e) { fail(res, e); } });
let settingUp = false;
app.post('/api/auth/setup', async (req, res) => {
  // chỉ tạo quản trị viên đầu tiên, ngay trên máy chủ
  if (!isLocal(req) || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '')) return res.status(403).json({ error: 'Chỉ tạo được tài khoản đầu tiên trên máy chủ (localhost)' });
  if (settingUp) return res.status(409).json({ error: 'Đang tạo' });
  settingUp = true;
  try {
    if (await U.userCount()) throw new S.AppError('Đã có tài khoản quản trị', 403);
    const u = await U.createUser({ ...req.body, role: 'admin' });
    setSid(res, await U.newSession(u.id), 1209600);
    await A.write({ username: u.username, module: 'users', act: 'create', detail: 'Tạo quản trị viên đầu tiên', ip: ipOf(req) });
    res.json({ user: u });
  } catch (e) { fail(res, e); } finally { settingUp = false; }
});
app.post('/api/auth/login', async (req, res) => {
  try {
    const r = await U.login(req.body?.username, req.body?.password, ipOf(req));
    setSid(res, r.token, 1209600);
    await A.write({ username: r.user.username, module: 'auth', act: 'login', ip: ipOf(req) });
    res.json({ user: r.user });
  } catch (e) {
    if (e.status === 401) { await A.write({ username: e.username, module: 'auth', act: 'fail', detail: e.locked ? 'Đã khoá tạm 5 phút' : '', ip: ipOf(req) }); if (e.locked) TG.notify('security', '🔒 Đăng nhập sai nhiều lần từ máy ' + ipOf(req) + ', đã khoá tạm 5 phút'); }
    fail(res, e);
  }
});
app.post('/api/auth/logout', async (req, res) => { await U.endSession(cookie(req, U.COOKIE)); setSid(res, '', 0); res.json({ ok: true }); });
app.post('/api/auth/password', async (req, res) => { try { res.json(await U.changeOwnPassword(req.user, req.body || {}, cookie(req, U.COOKIE))); } catch (e) { fail(res, e); } });

// ---------- helpers ----------
const h = (fn) => async (req, res) => {
  try { const r = await fn(req, res); if (r !== undefined && !res.headersSent) res.json(r); }
  catch (e) { console.error(e.message); res.status(e.status || 500).json({ error: e.message }); }
};
const author = (req) => String(req.user?.full_name || req.user?.username || 'web').slice(0, 60);
const baseUrl = (req) => config.publicUrl || `${req.protocol}://${req.get('host')}`;

// ---------- meta ----------
app.get('/api/meta', h(async (req) => ({
  me: { id: req.user.id, username: req.user.username, full_name: req.user.full_name, role: req.user.role, perms: req.user.perms },
  settings: await S.getSettings(), quote_types: await S.quoteTypes(), product_fields: await S.productFields(), statuses: STATUS_LABEL,
  templates: await S.listTemplates(), terms_sets: await S.listTermsSets(), categories: await S.productCategories(),
  stats: U.can(req.user, 'quotes') ? await S.stats() : {}, auth: { password: true, api_token: !!config.apiToken },
})));
app.get('/api/template-reference', (req, res) => res.type('text/plain; charset=utf-8').send(TEMPLATE_REFERENCE));
app.get('/api/settings', h(() => S.getSettings()));
app.get('/api/product-fields', h(() => S.productFields()));
app.put('/api/product-fields', h((req) => S.saveProductFields(req.body.fields || req.body)));
app.put('/api/settings', h((req) => S.saveSettings(req.body)));

// ---------- customers ----------
const noQuotes = (req, c) => { if (U.can(req.user, 'quotes')) return c; const { quotes, quote_count, quote_total, last_quote_at, ...x } = c; return { ...x, quotes: [] }; };
app.get('/api/customers', h(async (req) => (await S.listCustomers(req.query)).map((c) => noQuotes(req, c))));
app.get('/api/customers/:id', h(async (req) => noQuotes(req, await S.getCustomer(req.params.id))));
app.post('/api/customers', h((req) => S.saveCustomer(req.body)));
app.put('/api/customers/:id', h((req) => S.saveCustomer({ ...req.body, id: req.params.id })));
app.delete('/api/customers/:id', h((req) => S.deleteCustomer(req.params.id)));

// ---------- products ----------
app.get('/api/products', h((req) => S.listProducts({ ...req.query, include_inactive: req.query.include_inactive === '1' })));
app.get('/api/products/:id', h((req) => S.getProduct(req.params.id)));
app.post('/api/products', h((req) => S.saveProduct(req.body)));
app.post('/api/products/bulk', h(async (req) => {
  const out = [];
  for (const p of req.body.products || []) { try { out.push({ ok: true, id: (await S.saveProduct(p)).id }); } catch (e) { out.push({ ok: false, name: p.name, error: e.message }); } }
  return out;
}));
app.put('/api/products/:id', h((req) => S.saveProduct({ ...req.body, id: req.params.id })));
app.delete('/api/products/:id', h((req) => S.deleteProduct(req.params.id)));

// ---------- quotes ----------
app.get('/api/quotes', h((req) => S.listQuotes(req.query)));
app.get('/api/quotes/:id', h((req) => S.getQuote(req.params.id)));
app.post('/api/quotes', h((req) => S.createQuote(req.body, author(req))));
app.put('/api/quotes/:id', h((req) => S.updateQuote(req.params.id, req.body, author(req))));
app.post('/api/quotes/:id/status', h((req) => S.updateQuote(req.params.id, { status: req.body.status, change_note: req.body.change_note }, author(req))));
app.post('/api/quotes/:id/duplicate', h((req) => S.duplicateQuote(req.params.id, author(req))));
app.delete('/api/quotes/:id', h((req) => S.deleteQuote(req.params.id)));
app.get('/api/quotes/:id/history', h((req) => S.quoteHistory(req.params.id)));
app.get('/api/revisions/:rid', h((req) => S.getRevision(req.params.rid)));
app.post('/api/quotes/:id/restore/:rid', h((req) => S.restoreRevision(req.params.id, req.params.rid, author(req))));
app.get('/api/quotes/:id/html', h(async (req, res) => { res.type('html').send(await S.renderQuoteHtml(req.params.id, req.query.template_id)); }));
app.get('/api/quotes/:id/pdf', h(async (req, res) => {
  const r = await S.exportQuotePdf(req.params.id, req.query.template_id);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${r.filename}"`);
  res.send(r.buffer);
}));

// ---------- hợp đồng mua bán (HĐMB) ----------
app.get('/api/contracts/meta', h(async () => ({ statuses: C.CONTRACT_STATUS, templates: await C.listContractTemplates(), stats: await C.contractStats() })));
app.get('/api/contracts', h((req) => C.listContracts(req.query)));
app.get('/api/contracts/:id', h((req) => C.getContract(req.params.id)));
app.post('/api/contracts', h((req) => C.createContract(req.body)));
app.post('/api/contracts/from-quote/:qid', h((req) => C.contractFromQuote(req.params.qid, req.body || {})));
app.put('/api/contracts/:id', h((req) => C.updateContract(req.params.id, req.body)));
app.delete('/api/contracts/:id', h((req) => C.deleteContract(req.params.id)));
app.get('/api/contracts/:id/html', h(async (req, res) => { res.type('html').send(await C.renderContractHtml(req.params.id, req.query.template_id)); }));
const sendFile = (res, r, type, download) => {
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${encodeURIComponent(r.filename)}"; filename*=UTF-8''${encodeURIComponent(r.filename)}`);
  res.send(r.buffer);
};
app.get('/api/contracts/:id/pdf', h(async (req, res) => sendFile(res, await C.exportContractPdf(req.params.id, req.query.template_id), 'application/pdf', req.query.download)));
app.get('/api/contracts/:id/doc', h(async (req, res) => sendFile(res, await C.exportContractDoc(req.params.id, req.query.template_id), 'application/msword', true)));
// Biên bản bàn giao
app.get('/api/handovers/meta', h(async () => ({ statuses: H.HANDOVER_STATUS, stats: await H.handoverStats() })));
app.get('/api/handovers', h((req) => H.listHandovers(req.query)));
app.get('/api/handovers/:id', h((req) => H.getHandover(req.params.id)));
app.post('/api/handovers', h((req) => H.createHandover(req.body)));
app.post('/api/handovers/from-quote/:qid', h((req) => H.handoverFromQuote(req.params.qid, req.body || {})));
app.put('/api/handovers/:id', h((req) => H.updateHandover(req.params.id, req.body)));
app.delete('/api/handovers/:id', h((req) => H.deleteHandover(req.params.id)));
app.get('/api/handovers/:id/html', h(async (req, res) => { res.type('html').send(await H.renderHandoverHtml(req.params.id)); }));
app.get('/api/handovers/:id/pdf', h(async (req, res) => sendFile(res, await H.exportHandoverPdf(req.params.id), 'application/pdf', req.query.download)));
app.get('/api/handovers/:id/doc', h(async (req, res) => sendFile(res, await H.exportHandoverDoc(req.params.id), 'application/msword', true)));
app.post('/api/handovers/:id/file', h((req) => H.attachHandoverFile(req.params.id, req.body || {})));
app.delete('/api/handovers/:id/file', h((req) => H.removeHandoverFile(req.params.id)));
app.get('/api/handovers/:id/file', h(async (req, res) => {
  const r = await H.handoverFile(req.params.id);
  const ext = path.extname(r.filename).toLowerCase();
  const type = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.doc': 'application/msword' }[ext] || 'application/octet-stream';
  sendFile(res, r, type, !['.pdf', '.png', '.jpg', '.jpeg', '.webp'].includes(ext) || req.query.download);
}));
// Quản lý bảo hành
app.get('/api/distributors', h((req) => N.listDistributors(req.query)));
app.post('/api/distributors', h((req) => N.saveDistributor({ ...req.body, id: undefined })));
app.put('/api/distributors/:id', h((req) => N.saveDistributor({ ...req.body, id: req.params.id })));
app.delete('/api/distributors/:id', h((req) => N.deleteDistributor(req.params.id)));
app.get('/api/warranties/meta', h(() => W.warrantyMeta()));
// chỉ mã + tên: người làm bảo hành không cần quyền xem Sản phẩm (giá vốn, tồn kho)
app.get('/api/warranties/products', h(async () => (await S.listProducts({ limit: 5000 })).map(({ id, code, name, category, unit }) => ({ id, code, name, category, unit }))));
app.get('/api/warranties', h((req) => W.listWarranties(req.query)));
app.get('/api/warranties/:id', h((req) => W.getWarranty(req.params.id)));
app.post('/api/warranties', h((req) => W.createWarranty(req.body)));
app.put('/api/warranties/:id', h((req) => W.updateWarranty(req.params.id, req.body)));
app.post('/api/warranties/:id/step/:step', h((req) => W.warrantyStep(req.params.id, req.params.step, req.body || {})));
app.post('/api/warranties/:id/exchange', h((req) => W.exchangeWarranty(req.params.id, req.body || {})));
app.get('/api/warranties/:id/same-visit', h(async (req) => (await W.sameVisit(req.params.id)).map((x) => ({ id: x.id, number: x.number, product_name: x.product_name }))));
app.get('/api/warranties/:id/receipt', h(async (req, res) => sendFile(res, await W.exportReceiptPdf(req.params.id, { size: req.query.size || 'a5', all: req.query.all === '1' }), 'application/pdf', req.query.download)));
app.get('/api/warranties/:id/pdf', h(async (req, res) => sendFile(res, await W.exportExchangePdf(req.params.id), 'application/pdf', req.query.download)));
app.delete('/api/warranties/:id', h((req) => W.deleteWarranty(req.params.id)));
app.get('/api/contract-templates', h(() => C.listContractTemplates()));app.get('/api/contract-templates/:id', h((req) => C.getContractTemplate(req.params.id)));
app.post('/api/contract-templates', h((req) => C.saveContractTemplate(req.body)));
app.put('/api/contract-templates/:id', h((req) => C.saveContractTemplate({ ...req.body, id: req.params.id })));
app.delete('/api/contract-templates/:id', h((req) => C.deleteContractTemplate(req.params.id)));
app.post('/api/contract-templates/preview', h(async (req, res) => {
  const b = req.body || {};
  const c = b.contract_id ? await C.getContract(b.contract_id) : await C.sampleContract(b.template_id);
  res.type('html').send(await C.renderContractHtml(c, b.template_id, b.html, b.options));
}));
app.get('/api/contract-template-reference', (req, res) => res.type('text/plain; charset=utf-8').send(C.CONTRACT_TEMPLATE_REFERENCE));
app.get('/api/contract-template-defaults', (req, res) => res.json(C.CONTRACT_DEFAULT_OPTIONS));

// ---------- templates ----------
app.get('/api/templates', h(() => S.listTemplates()));
app.get('/api/templates/:id', h((req) => S.getTemplate(req.params.id)));
app.post('/api/templates', h((req) => S.saveTemplate(req.body)));
app.put('/api/templates/:id', h((req) => S.saveTemplate({ ...req.body, id: req.params.id, merge_options: false })));
app.delete('/api/templates/:id', h((req) => S.deleteTemplate(req.params.id)));
app.post('/api/templates/preview', h(async (req, res) => { res.type('html').send(await S.renderPreview(req.body)); }));

// ---------- terms ----------
app.get('/api/terms', h(() => S.listTermsSets()));
app.post('/api/terms', h((req) => S.saveTermsSet(req.body)));
app.put('/api/terms/:id', h((req) => S.saveTermsSet({ ...req.body, id: req.params.id })));
app.delete('/api/terms/:id', h((req) => S.deleteTermsSet(req.params.id)));

// ---------- assets ----------
app.get('/api/assets', h(() => S.listAssets()));
app.post('/api/assets', h((req) => S.saveAsset(req.body)));
app.delete('/api/assets/:name', h((req) => S.deleteAsset(req.params.name)));
app.get('/assets/:name', h(async (req, res) => {
  const a = await S.getAsset(req.params.name);
  res.type(a.mime).send(Buffer.from(a.data, 'base64'));
}));

// ---------- deployment / database ----------
app.get('/api/deploy', h(async (req) => ({
  database: db.describe, client: config.db.client, table_prefix: config.db.prefix, schema: config.db.schema, ssl: config.db.ssl,
  url: maskUrl(config.db.url), sqlite_file: config.db.client === 'sqlite' ? config.db.sqliteFile : '',
  port: config.port, public_url: config.publicUrl || baseUrl(req), mcp_url: `${baseUrl(req)}/mcp`,
  mcp_stdio: `node ${path.join(ROOT, 'src', 'mcp-stdio.js')}`, platform: `${os.platform()} ${os.arch()} · Node ${process.version}`,
  auth: { password: true, api_token: !!config.apiToken },
  deploy_notes: (await S.getSettings()).deploy_notes || '',
})));
const cfgFromBody = (b) => dbConfigFromEnv({ DB_CLIENT: b.client, DATABASE_URL: b.url, SQLITE_FILE: b.sqlite_file, DB_TABLE_PREFIX: b.table_prefix ?? '', DB_SCHEMA: b.schema, DB_SSL: b.ssl ? 'true' : '' });
app.post('/api/deploy/test', h((req) => testConnection(cfgFromBody(req.body))));
app.post('/api/deploy/save', h(async (req) => {
  if (!isLocal(req)) throw new S.AppError('Chỉ được đổi cấu hình CSDL ngay trên máy chủ (localhost)', 403);
  const b = req.body; const target = cfgFromBody(b);
  const test = await testConnection(target);
  const copied = b.copy_data ? await copyData(config.db, target, { log: () => {} }) : null;
  writeEnv({ DB_CLIENT: target.client, DATABASE_URL: b.url || null, SQLITE_FILE: b.sqlite_file || null, DB_TABLE_PREFIX: b.table_prefix || null, DB_SCHEMA: b.schema || null, DB_SSL: b.ssl ? 'true' : null });
  const sw = await switchDb(target);
  return { ok: true, test, copied, ...sw, restart_required: false };
}));

// ---------- người dùng, LAN, Telegram, sao lưu (chỉ quản trị viên – xem ruleFor) ----------
app.get('/api/users', h(async () => ({ users: await U.listUsers(), modules: U.MODULES, actions: U.ACTIONS })));
const userNote = (req, text) => TG.notify('security', `👤 ${text.replace(/[&<>]/g, '')} (bởi ${req.user.username})`);
app.post('/api/users', h(async (req) => { const u = await U.createUser(req.body || {}); userNote(req, 'Thêm tài khoản ' + u.username); return u; }));
app.put('/api/users/:id', h(async (req) => { const u = await U.updateUser(req.params.id, req.body || {}); userNote(req, 'Sửa tài khoản ' + u.username); return u; }));
app.delete('/api/users/:id', h(async (req) => { const r = await U.deleteUser(req.params.id, req.user); userNote(req, 'Xoá tài khoản #' + req.params.id); return r; }));
app.get('/api/audit', h((req) => A.list(req.query)));
app.get('/api/audit/export', h(async (req, res) => { res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="nhat-ky-thao-tac.csv"'); res.send(await A.csv(req.query)); }));
app.get('/api/system', h(() => ({ lan: { ...Y.sys().lan, urls: Y.lanUrls(), host_ok: !['127.0.0.1', 'localhost'].includes(config.host) }, telegram: TG.publicTelegram(), backup: Y.sys().backup, backups: Y.listBackups() })));
app.put('/api/system/lan', h((req) => Y.saveSys('lan', { enabled: !!req.body?.enabled })));
app.put('/api/telegram', h((req) => TG.saveTelegram(req.body || {})));
app.post('/api/telegram/chats', h(() => TG.findChats()));
app.post('/api/telegram/test', h(() => TG.send('✅ Quản lí DataPower đã kết nối Telegram')));
app.post('/api/telegram/report', h(async () => TG.send(await TG.report(1))));
app.put('/api/backup/config', h((req) => {
  const b = req.body || {}, keep = Number(b.keep), dir = String(b.extra_dir || '').trim();
  if (!Number.isInteger(keep) || keep < 1 || keep > 365) throw new S.AppError('Số bản giữ lại từ 1 đến 365');
  if (dir && !path.isAbsolute(dir)) throw new S.AppError('Thư mục phải là đường dẫn đầy đủ');
  return Y.saveSys('backup', { enabled: !!b.enabled, time: Y.validTime(String(b.time)), keep, extra_dir: dir });
}));
app.post('/api/backup', h(() => Y.createBackup('tay')));
app.get('/api/backup/file/:name', h((req, res) => { res.download(Y.backupPath(req.params.name)); }));
app.delete('/api/backup/file/:name', h((req) => { fs.rmSync(Y.backupPath(req.params.name)); return { ok: true }; }));
const doRestore = async (req, buf) => {
  const r = await Y.restoreBackup(buf); TG.resetWatch();
  TG.notify('backup', `♻️ ${req.user.username} vừa phục hồi dữ liệu về bản ${r.created_at}`);
  return r;
};
const CONFIRM = 'PHUC HOI';
app.post('/api/backup/restore/:name', h((req) => { if (req.body?.confirm !== CONFIRM) throw new S.AppError('Chưa xác nhận phục hồi'); return doRestore(req, fs.readFileSync(Y.backupPath(req.params.name))); }));
app.post('/api/backup/upload', express.raw({ type: 'application/octet-stream', limit: '500mb' }), h((req) => { if (req.get('X-Confirm') !== CONFIRM) throw new S.AppError('Chưa xác nhận phục hồi'); return doRestore(req, req.body); }));

// ---------- MCP (Streamable HTTP, stateless) ----------
app.all('/mcp', async (req, res) => {
  if (config.apiToken ? bearer(req) !== config.apiToken : !isLocal(req)) {
    return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Cần API_TOKEN (Authorization: Bearer …)' }, id: null });
  }
  if (req.method !== 'POST') return res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  const server = buildMcpServer({ baseUrl: baseUrl(req) });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  try { await server.connect(transport); await transport.handleRequest(req, res, req.body); }
  catch (e) { if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: e.message }, id: null }); }
});

// ---------- UI ----------
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));
app.get(/^\/(?!api|mcp|assets).*/, (req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));

TG.startJobs();
const server = app.listen(config.port, config.host, () => {
  console.log(`Quote Manager → http://localhost:${config.port}  (${db.describe})`);
  console.log(`MCP HTTP     → http://localhost:${config.port}/mcp${config.apiToken ? '  (Bearer API_TOKEN)' : '  (chỉ localhost – đặt API_TOKEN để mở cho máy khác)'}`);
});
// follow database changes written to .env by another process (e.g. Claude Desktop via MCP configure_database)
let envTimer = null;
const followEnv = () => {
  clearTimeout(envTimer);
  envTimer = setTimeout(async () => {
    try {
      const r = await switchDb(await dbConfigFromEnvFile());
      if (r.switched) console.log('CSDL đã chuyển theo .env →', r.database);
    } catch (e) { console.error('Không chuyển được CSDL theo .env:', e.message); }
  }, 500);
};
fs.watchFile(ENV_FILE, { interval: 1500 }, followEnv);

const stop = async () => { server.close(); await closeBrowser(); await db.close?.(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
