// Database layer – one async API over SQLite (built-in node:sqlite), PostgreSQL (pg) and MySQL/MariaDB (mysql2).
// All SQL in services is written with "?" placeholders and portable syntax; table names come from T (prefix aware).
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { config, ROOT } from './config.js';

// ---------- schema (logical types → per-dialect DDL) ----------
export const SCHEMA = {
  settings: { skey: 'key!', svalue: 'text' },
  customers: { id: 'id', name: 'str', phone: 'str', email: 'str', company: 'str', address: 'text', tax_code: 'str', notes: 'text', extra: 'text', created_at: 'ts', updated_at: 'ts' },
  products: { id: 'id', code: 'key?', name: 'str', category: 'str', unit: 'str', price1: 'num', price2: 'num', price3: 'num', quote_info: 'text', tech_specs: 'text', image_url: 'text', extra: 'text', active: 'int', created_at: 'ts', updated_at: 'ts' },
  templates: { id: 'id', name: 'str', html: 'text', options: 'text', description: 'text', is_default: 'int', created_at: 'ts', updated_at: 'ts' },
  terms_sets: { id: 'id', name: 'str', validity_days: 'int', payment_terms: 'text', delivery_terms: 'text', warranty_terms: 'text', other_terms: 'text', is_default: 'int', created_at: 'ts', updated_at: 'ts' },
  quotes: {
    id: 'id', number: 'key?', customer_id: 'int', customer_name: 'str', customer_phone: 'str', customer_email: 'str', customer_company: 'str', customer_address: 'text',
    title: 'text', price_level: 'int', items: 'text', discount: 'num', vat_percent: 'num', validity_days: 'int', template_id: 'int', terms_set_id: 'int',
    terms: 'text', notes: 'text', status: 'str', subtotal: 'num', vat_amount: 'num', total: 'num', version: 'int', quote_date: 'str',
    extra: 'text', template_options: 'text', quote_type: 'str', language: 'str', created_at: 'ts', updated_at: 'ts',
  },
  quote_revisions: { id: 'id', quote_id: 'int', version: 'int', snapshot: 'text', change_summary: 'text', author: 'str', created_at: 'ts' },
  assets: { id: 'id', name: 'key?', mime: 'str', data: 'text', size: 'int', created_at: 'ts' },
  // Hợp đồng mua bán (HĐMB) – xem src/contracts.js
  contract_templates: { id: 'id', code: 'key?', name: 'str', html: 'text', options: 'text', vat_mode: 'str', number_kind: 'str', description: 'text', is_default: 'int', created_at: 'ts', updated_at: 'ts' },
  contracts: {
    id: 'id', number: 'key?', template_id: 'int', quote_id: 'int', customer_id: 'int', status: 'str', contract_date: 'str',
    buyer_name: 'text', buyer_short: 'str', buyer_address: 'text', buyer_representative: 'str', buyer_gender: 'str', buyer_position: 'str',
    buyer_tax_code: 'str', buyer_phone: 'str', buyer_account: 'text',
    goods_desc: 'text', delivery_place: 'text', delivery_days: 'int', payment_days: 'int', warranty_months: 'int', warranty_subject: 'text',
    items: 'text', vat_mode: 'str', vat_percent: 'num', subtotal: 'num', vat_amount: 'num', total: 'num', paid_amount: 'num',
    notes: 'text', extra: 'text', created_at: 'ts', updated_at: 'ts',
  },
  // Biên bản bàn giao (BBBG) – xem src/handovers.js; tự tạo khi báo giá chuyển sang "Khách đồng ý"
  handovers: {
    id: 'id', number: 'key?', quote_id: 'int', contract_id: 'int', customer_id: 'int', status: 'str', handover_date: 'str',
    ref_text: 'text', place: 'text', receiver_name: 'text', receiver_rep: 'str', receiver_position: 'str', receiver_phone: 'str',
    giver_rep: 'str', giver_position: 'str', giver_dept: 'str', items: 'text', notes: 'text',
    file_name: 'str', file_path: 'text', extra: 'text', created_at: 'ts', updated_at: 'ts',
  },
  // Quản lý bảo hành – xem src/warranties.js
  warranties: {
    id: 'id', number: 'key?', customer_id: 'int', customer_name: 'text', customer_phone: 'str', product_name: 'text', qty: 'num', serial: 'text',
    defect: 'text', accessories: 'text', purchase_ref: 'str', received_date: 'str', distributor: 'str', npp_ref: 'str', sent_date: 'str',
    npp_return_date: 'str', return_date: 'str', result: 'text', rejected: 'int', status: 'str', notes: 'text',
    exchange_type: 'str', new_product: 'text', new_serial: 'text', new_warranty_until: 'str', exchange_diff: 'num', exchange_reason: 'text', stock_serial: 'text', customer_feedback: 'text',
    created_at: 'ts', updated_at: 'ts',
  },
  // Danh mục nhà phân phối – xem src/distributors.js
  distributors: { id: 'id', name: 'str', phone: 'str', email: 'str', address: 'text', notes: 'text', extra: 'text', created_at: 'ts', updated_at: 'ts' },
  // Tài khoản & phân quyền – xem src/users.js
  users: { id: 'id', username: 'key?', full_name: 'str', password_hash: 'text', role: 'str', perms: 'text', active: 'int', created_at: 'ts', updated_at: 'ts' },
  sessions: { id: 'id', token: 'key?', user_id: 'int', expires: 'str', created_at: 'ts' },
  audit_log: { id: 'id', username: 'str', action: 'str', detail: 'text', ip: 'str', created_at: 'ts', module: 'str', act: 'str', source: 'str', changes: 'text' },
};
const INDEXES = [['customers', 'phone'], ['quotes', 'customer_id'], ['quote_revisions', 'quote_id'], ['contracts', 'customer_id'], ['handovers', 'quote_id'], ['warranties', 'customer_id'], ['audit_log', 'created_at']];
export const TABLES = Object.keys(SCHEMA);

const TYPES = {
  sqlite: { id: 'INTEGER PRIMARY KEY AUTOINCREMENT', str: 'TEXT', 'key!': 'TEXT PRIMARY KEY', 'key?': 'TEXT UNIQUE', text: 'TEXT', num: 'REAL', int: 'INTEGER', ts: 'TEXT' },
  postgres: { id: 'SERIAL PRIMARY KEY', str: 'VARCHAR(255)', 'key!': 'VARCHAR(191) PRIMARY KEY', 'key?': 'VARCHAR(191) UNIQUE', text: 'TEXT', num: 'DOUBLE PRECISION', int: 'INTEGER', ts: 'VARCHAR(19)' },
  mysql: { id: 'INT AUTO_INCREMENT PRIMARY KEY', str: 'VARCHAR(255)', 'key!': 'VARCHAR(191) PRIMARY KEY', 'key?': 'VARCHAR(191) UNIQUE', text: 'LONGTEXT', num: 'DOUBLE', int: 'INT', ts: 'VARCHAR(19)' },
};

export const tableNames = (prefix = '') => Object.fromEntries(TABLES.map((t) => [t, prefix + t]));
export const now = () => new Date().toLocaleString('sv-SE').slice(0, 19);

// ---------- adapters ----------
function sqliteAdapter(cfg) {
  return (async () => {
    const { DatabaseSync } = await import('node:sqlite');
    fs.mkdirSync(path.dirname(cfg.sqliteFile), { recursive: true });
    const d = new DatabaseSync(cfg.sqliteFile);
    d.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    // SQLite's built-in LOWER() only folds ASCII – override it so Vietnamese search (Đ, Ả, Ư…) is case-insensitive
    d.function('lower', { deterministic: true }, (v) => (v == null ? v : String(v).toLowerCase()));
    const norm = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
    let chain = Promise.resolve();
    return {
      dialect: 'sqlite',
      describe: `SQLite · ${cfg.sqliteFile}`,
      async all(sql, p = []) { return d.prepare(sql).all(...norm(p)); },
      async run(sql, p = []) { const r = d.prepare(sql).run(...norm(p)); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; },
      async exec(sql) { d.exec(sql); },
      // SQLite is single-connection: serialize transactions
      async tx(fn) {
        const job = chain.then(async () => {
          d.exec('BEGIN');
          try { const r = await fn(); d.exec('COMMIT'); return r; } catch (e) { d.exec('ROLLBACK'); throw e; }
        });
        chain = job.catch(() => {});
        return job;
      },
      async listTables() { return (await this.all("SELECT name FROM sqlite_master WHERE type='table'")).map((r) => r.name); },
      async close() { d.close(); },
    };
  })();
}

function pgAdapter(cfg) {
  return (async () => {
    const pg = (await import('pg')).default;
    pg.types.setTypeParser(20, (v) => parseInt(v, 10));   // int8 (COUNT)
    pg.types.setTypeParser(1700, (v) => parseFloat(v));   // numeric (SUM)
    const pool = new pg.Pool({
      connectionString: cfg.url, max: 8,
      ssl: cfg.ssl ? { rejectUnauthorized: false } : undefined,
      options: cfg.schema ? `-c search_path=${cfg.schema},public` : undefined,
    });
    const conv = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };
    const als = new AsyncLocalStorage();
    const q = (sql, p) => (als.getStore() || pool).query(conv(sql), p.map((v) => (v === undefined ? null : v)));
    if (cfg.schema) await pool.query(`CREATE SCHEMA IF NOT EXISTS "${cfg.schema.replace(/"/g, '')}"`);
    return {
      dialect: 'postgres',
      describe: `PostgreSQL · ${cfg.url.replace(/\/\/[^@]*@/, '//***@')}${cfg.schema ? ' · schema ' + cfg.schema : ''}`,
      async all(sql, p = []) { return (await q(sql, p)).rows; },
      async run(sql, p = []) {
        const isIns = /^\s*insert/i.test(sql) && !/returning|on conflict/i.test(sql) && !/settings/i.test(sql.split('(')[0]);
        const r = await q(isIns ? sql + ' RETURNING id' : sql, p);
        return { changes: r.rowCount, id: isIns ? r.rows[0]?.id : undefined };
      },
      async exec(sql) { await pool.query(sql); },
      async tx(fn) {
        if (als.getStore()) return fn();
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const r = await als.run(c, fn);
          await c.query('COMMIT'); return r;
        } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
      },
      async listTables() {
        return (await this.all('SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ?', [cfg.schema || 'public'])).map((r) => r.name);
      },
      async close() { await pool.end(); },
    };
  })();
}

function mysqlAdapter(cfg) {
  return (async () => {
    const mysql = (await import('mysql2/promise')).default;
    const pool = mysql.createPool({
      uri: cfg.url.replace(/^mariadb:/, 'mysql:'), connectionLimit: 8, charset: 'utf8mb4', dateStrings: true,
      ssl: cfg.ssl ? { rejectUnauthorized: false } : undefined, decimalNumbers: true,
    });
    const als = new AsyncLocalStorage();
    const q = (sql, p) => (als.getStore() || pool).query(sql, p.map((v) => (v === undefined ? null : v)));
    return {
      dialect: 'mysql',
      describe: `MySQL/MariaDB · ${cfg.url.replace(/\/\/[^@]*@/, '//***@')}`,
      async all(sql, p = []) { const [rows] = await q(sql, p); return rows; },
      async run(sql, p = []) { const [r] = await q(sql, p); return { changes: r.affectedRows, id: r.insertId }; },
      async exec(sql) { await pool.query(sql); },
      async tx(fn) {
        if (als.getStore()) return fn();
        const c = await pool.getConnection();
        try {
          await c.beginTransaction();
          const r = await als.run(c, fn);
          await c.commit(); return r;
        } catch (e) { await c.rollback().catch(() => {}); throw e; } finally { c.release(); }
      },
      async listTables() { return (await this.all('SHOW TABLES')).map((r) => Object.values(r)[0]); },
      async close() { await pool.end(); },
    };
  })();
}

export async function createAdapter(cfg) {
  if (cfg.client === 'sqlite') return sqliteAdapter(cfg);
  if (!cfg.url) throw new Error('Thiếu DATABASE_URL cho ' + cfg.client);
  if (cfg.client === 'postgres') return pgAdapter(cfg);
  if (cfg.client === 'mysql') return mysqlAdapter(cfg);
  throw new Error('DB_CLIENT không hỗ trợ: ' + cfg.client + ' (sqlite | postgres | mysql)');
}

export async function ensureSchema(a, prefix = '') {
  const T = tableNames(prefix);
  const types = TYPES[a.dialect];
  const qi = (n) => (a.dialect === 'mysql' ? `\`${n}\`` : `"${n}"`);
  const existing = new Set((await a.listTables()).map((n) => String(n).toLowerCase()));
  for (const [t, cols] of Object.entries(SCHEMA)) {
    const name = T[t];
    if (!existing.has(name.toLowerCase())) {
      const defs = Object.entries(cols).map(([c, ty]) => `${qi(c)} ${types[ty]}`).join(', ');
      await a.exec(`CREATE TABLE ${qi(name)} (${defs})${a.dialect === 'mysql' ? ' DEFAULT CHARSET=utf8mb4' : ''}`);
    } else {
      // add columns introduced by newer versions
      const have = new Set((a.dialect === 'sqlite'
        ? await a.all(`PRAGMA table_info(${qi(name)})`)
        : await a.all('SELECT column_name AS name FROM information_schema.columns WHERE table_name = ?' + (a.dialect === 'postgres' ? ' AND table_schema = current_schema()' : ' AND table_schema = DATABASE()'), [name])
      ).map((r) => String(r.name).toLowerCase()));
      for (const [c, ty] of Object.entries(cols)) {
        if (!have.has(c)) await a.exec(`ALTER TABLE ${qi(name)} ADD COLUMN ${qi(c)} ${types[ty].replace(/ (PRIMARY KEY|UNIQUE)/, '')}`);
      }
    }
  }
  for (const [t, c] of INDEXES) {
    const idx = `${prefix}idx_${t}_${c}`;
    try {
      await a.exec(a.dialect === 'mysql' ? `CREATE INDEX ${qi(idx)} ON ${qi(T[t])} (${qi(c)})` : `CREATE INDEX IF NOT EXISTS ${qi(idx)} ON ${qi(T[t])} (${qi(c)})`);
    } catch { /* already exists */ }
  }
}

// ---------- the live connection ----------
export const T = tableNames(config.db.prefix);
export let db = null;

export async function initDb() {
  db = await createAdapter(config.db);
  await ensureSchema(db, config.db.prefix);
  await seed();
  return db;
}

const sameDb = (a, b) => a.client === b.client && a.url === b.url && a.sqliteFile === b.sqliteFile && a.prefix === b.prefix && a.schema === b.schema && a.ssl === b.ssl;
/** Switch the live connection to another database WITHOUT restarting (MCP + web server both use this). */
export async function switchDb(cfg) {
  if (db && sameDb(cfg, config.db)) return { switched: false, database: db.describe };
  const next = await createAdapter(cfg);
  try { await ensureSchema(next, cfg.prefix); } catch (e) { await next.close().catch(() => {}); throw e; }
  const old = db;
  db = next; config.db = cfg; Object.assign(T, tableNames(cfg.prefix));
  await seed();
  setTimeout(() => old?.close().catch(() => {}), 2000); // let in-flight queries finish
  return { switched: true, database: db.describe };
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const randomPassword = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 55]).join('');
/**
 * Create a database (+ optional dedicated login) on a PostgreSQL / MySQL server using an admin account.
 * Returns the connection URL the app should use. Idempotent: existing database / user are reused.
 */
export async function provisionDatabase({ client, admin_url, database = 'quote_manager', app_user, app_password, ssl = false }) {
  if (!IDENT.test(database)) throw new Error('Tên database chỉ gồm chữ, số, gạch dưới');
  if (app_user && !IDENT.test(app_user)) throw new Error('Tên user chỉ gồm chữ, số, gạch dưới');
  const pass = app_user ? (app_password || randomPassword()) : null;
  const q = (s) => String(s).replace(/'/g, "''");
  const u = new URL(admin_url);
  const steps = [];
  if (client === 'postgres') {
    const pg = (await import('pg')).default;
    const sslOpt = ssl ? { rejectUnauthorized: false } : undefined;
    const admin = new pg.Client({ connectionString: admin_url, ssl: sslOpt });
    await admin.connect();
    try {
      if (app_user) {
        const r = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [app_user]);
        if (!r.rowCount) { await admin.query(`CREATE ROLE "${app_user}" LOGIN PASSWORD '${q(pass)}'`); steps.push(`tạo user ${app_user}`); }
        else { await admin.query(`ALTER ROLE "${app_user}" LOGIN PASSWORD '${q(pass)}'`); steps.push(`đặt lại mật khẩu user ${app_user}`); }
      }
      const d = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
      if (!d.rowCount) { await admin.query(`CREATE DATABASE "${database}" ENCODING 'UTF8'${app_user ? ` OWNER "${app_user}"` : ''}`); steps.push(`tạo database ${database}`); }
      else steps.push(`database ${database} đã có – dùng lại`);
      if (app_user) await admin.query(`GRANT ALL PRIVILEGES ON DATABASE "${database}" TO "${app_user}"`);
    } finally { await admin.end(); }
    if (app_user) { // PostgreSQL 15+: public schema needs an explicit grant
      const u2 = new URL(admin_url); u2.pathname = '/' + database;
      const c2 = new pg.Client({ connectionString: u2.toString(), ssl: sslOpt });
      await c2.connect();
      try { await c2.query(`GRANT ALL ON SCHEMA public TO "${app_user}"`); } finally { await c2.end(); }
    }
  } else if (client === 'mysql') {
    const mysql = (await import('mysql2/promise')).default;
    const admin = await mysql.createConnection({ uri: admin_url.replace(/^mariadb:/, 'mysql:'), ssl: ssl ? { rejectUnauthorized: false } : undefined });
    try {
      await admin.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`); steps.push(`database ${database} sẵn sàng`);
      if (app_user) {
        await admin.query(`CREATE USER IF NOT EXISTS '${app_user}'@'%' IDENTIFIED BY '${q(pass)}'`);
        await admin.query(`ALTER USER '${app_user}'@'%' IDENTIFIED BY '${q(pass)}'`);
        await admin.query(`GRANT ALL PRIVILEGES ON \`${database}\`.* TO '${app_user}'@'%'`);
        await admin.query('FLUSH PRIVILEGES'); steps.push(`user ${app_user} có toàn quyền trên ${database}`);
      }
    } finally { await admin.end(); }
  } else throw new Error('client phải là postgres hoặc mysql');
  const appUrl = new URL(admin_url);
  appUrl.pathname = '/' + database;
  if (app_user) { appUrl.username = app_user; appUrl.password = pass; }
  return { url: appUrl.toString(), steps, generated_password: app_user && !app_password ? true : false };
}

/** Which database servers answer on this machine (helps Claude propose a choice) */
export async function probeLocalDatabases() {
  const net = await import('node:net');
  const probe = (port) => new Promise((res) => {
    const s = net.connect({ host: '127.0.0.1', port, timeout: 600 }, () => { s.destroy(); res(true); });
    s.on('error', () => res(false)); s.on('timeout', () => { s.destroy(); res(false); });
  });
  const [pg, my] = await Promise.all([probe(5432), probe(3306)]);
  return { postgres_5432: pg, mysql_3306: my };
}

export const get =async (sql, p) => (await db.all(sql, p))[0];
export const all = (sql, p) => db.all(sql, p);
export const run = (sql, p) => db.run(sql, p);
export const tx = (fn) => db.tx(fn);

async function seed() {
  const count = async (t) => Number((await get(`SELECT COUNT(*) AS n FROM ${T[t]}`)).n);
  const ts = now();
  if (await count('templates') === 0) {
    const vi = fs.readFileSync(path.join(ROOT, 'templates', 'default-vi.html'), 'utf8');
    const en = fs.readFileSync(path.join(ROOT, 'templates', 'default-en.html'), 'utf8');
    const opts = JSON.stringify({ primary_color: '#1d4ed8', show_code: true, show_unit: true, show_signature: true, font_size: '12.5px' });
    const ins = `INSERT INTO ${T.templates} (name, html, options, description, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`;
    await run(ins, ['Mẫu báo giá chuẩn (Tiếng Việt)', vi, opts, 'Mẫu mặc định, đổi màu/ẩn cột qua Tuỳ chọn mẫu', 1, ts, ts]);
    await run(ins, ['Quotation (English)', en, JSON.stringify({ primary_color: '#0f766e' }), 'English layout', 0, ts, ts]);
  }
  if (await count('terms_sets') === 0) {
    const ins = `INSERT INTO ${T.terms_sets} (name, validity_days, payment_terms, delivery_terms, warranty_terms, other_terms, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    await run(ins, ['Điều khoản tiêu chuẩn', 15,
      'Tạm ứng 50% khi ký hợp đồng / xác nhận đơn hàng.\nThanh toán 50% còn lại khi bàn giao, nghiệm thu.',
      'Giao hàng trong 7–10 ngày làm việc kể từ ngày nhận tạm ứng.',
      'Bảo hành 12 tháng theo tiêu chuẩn nhà sản xuất.',
      'Giá trên chưa bao gồm chi phí phát sinh ngoài phạm vi báo giá.', 1, ts, ts]);
    await run(ins, ['Standard terms (English)', 15,
      '50% deposit upon order confirmation.\nRemaining 50% upon delivery and acceptance.',
      'Delivery within 7–10 working days after deposit.',
      '12-month warranty according to manufacturer standards.',
      'Prices exclude any costs outside the scope of this quotation.', 0, ts, ts]);
    await run(ins, ['Thanh toán 100% trước', 7, 'Thanh toán 100% trước khi giao hàng.', 'Giao hàng trong 3 ngày làm việc.', 'Bảo hành 6 tháng.', '', 0, ts, ts]);
  }
  const defaults = {
    company_name: 'CÔNG TY CỦA BẠN', company_address: 'Địa chỉ công ty', company_phone: '', company_email: '', company_website: '',
    company_tax_code: '', company_bank: '', company_logo: '', signer_name: '', signer_title: 'Giám đốc',
    price_label_1: 'Giá lẻ', price_label_2: 'Giá đại lý', price_label_3: 'Giá dự án',
    quote_prefix: 'BG', default_vat: '0', currency: 'đ', deploy_notes: '', ui_language: 'vi',
    // product custom fields: type text | textarea | number | select | url ; show_in_quote prints "label: value" under the item
    product_fields: JSON.stringify([
      { key: 'brand', label: 'Thương hiệu', label_en: 'Brand', type: 'text', options: '', show_in_quote: true, show_in_list: true },
      { key: 'origin', label: 'Xuất xứ', label_en: 'Origin', type: 'text', options: '', show_in_quote: true, show_in_list: false },
      { key: 'model', label: 'Model', label_en: 'Model', type: 'text', options: '', show_in_quote: false, show_in_list: false },
      { key: 'warranty', label: 'Bảo hành', label_en: 'Warranty', type: 'text', options: '', show_in_quote: false, show_in_list: false },
      { key: 'datasheet', label: 'Tài liệu kỹ thuật (link)', label_en: 'Datasheet', type: 'url', options: '', show_in_quote: false, show_in_list: false },
    ]),
    quote_types: JSON.stringify([
      { code: 'product', name: 'Báo giá sản phẩm', name_en: 'Product quotation', prefix: 'BG', template_id: null, terms_set_id: null },
      { code: 'service', name: 'Báo giá dịch vụ / thi công', name_en: 'Service quotation', prefix: 'BGDV', template_id: null, terms_set_id: null },
      { code: 'project', name: 'Báo giá dự án', name_en: 'Project quotation', prefix: 'BGDA', template_id: null, terms_set_id: null },
    ]),
  };
  const have = new Set((await all(`SELECT skey FROM ${T.settings}`)).map((r) => r.skey));
  for (const [k, v] of Object.entries(defaults)) if (!have.has(k)) await run(`INSERT INTO ${T.settings} (skey, svalue) VALUES (?, ?)`, [k, v]);
  // HĐMB: mẫu hợp đồng + thông tin bên bán dùng riêng cho hợp đồng
  // Hợp đồng dùng thông tin công ty ở Cài đặt (company_*, signer_*). Bản trước lưu riêng hd_company_* → chuyển sang
  // company_* nếu ô công ty còn để mặc định, rồi xoá khoá cũ.
  const cur = Object.fromEntries((await all(`SELECT skey, svalue FROM ${T.settings}`)).map((r) => [r.skey, r.svalue ?? '']));
  const moved = { company_name: 'hd_company_name', company_address: 'hd_company_address', company_phone: 'hd_company_phone', company_tax_code: 'hd_company_tax_code', signer_name: 'hd_signer_name', signer_title: 'hd_signer_title' };
  const isDefault = { company_name: 'CÔNG TY CỦA BẠN', company_address: 'Địa chỉ công ty', signer_title: 'Giám đốc' };
  for (const [ck, hk] of Object.entries(moved)) {
    if (!(hk in cur)) continue;
    if (cur[hk] && (!cur[ck] || cur[ck] === isDefault[ck])) await run(`UPDATE ${T.settings} SET svalue = ? WHERE skey = ?`, [cur[hk], ck]);
    await run(`DELETE FROM ${T.settings} WHERE skey = ?`, [hk]);
  }
  if (!cur.company_bank && cur.hd_bank_account) await run(`UPDATE ${T.settings} SET svalue = ? WHERE skey = 'company_bank'`, [`Số TK: ${cur.hd_bank_account} – ${cur.hd_bank_full || cur.hd_bank_short || ''}`]);
  const hdDefaults = {
    hd_company_fax: '', hd_signer_gender: 'Ông',
    hd_bank_account: '7610 237 115', hd_bank_short: 'NH BIDV Bà Rịa',
    hd_bank_full: 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam (BIDV) - CN Bà Rịa',
    hd_seller_short: 'VT', hd_court: 'Tòa án nhân dân Thành phố Hồ Chí Minh',
  };
  for (const [k, v] of Object.entries(hdDefaults)) if (!(k in cur)) await run(`INSERT INTO ${T.settings} (skey, svalue) VALUES (?, ?)`, [k, v]);
  if (await count('contract_templates') === 0) {
    const ins = `INSERT INTO ${T.contract_templates} (code, name, html, options, vat_mode, number_kind, description, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    const rd = (f) => fs.readFileSync(path.join(ROOT, 'templates', f), 'utf8');
    await run(ins, ['mau1', 'Mẫu 1 – Hợp đồng mua bán (DataPower là Bên A, VAT tách riêng)', rd('hdmb-mau1.html'), JSON.stringify({ title_text: 'HỢP ĐỒNG MUA BÁN' }), 'exclusive', 'HĐMB',
      'Bên bán (A) = DataPower, bên mua (B) = khách. Bảng: Cộng tiền hàng + Thuế GTGT + Tổng thanh toán. Thanh toán 15 ngày, giao hàng tại địa điểm.', 0, ts, ts]);
    await run(ins, ['mau2', 'Mẫu 2 – Hợp đồng kinh tế (khách là Bên A, giá đã gồm VAT)', rd('hdmb-mau2.html'), JSON.stringify({ title_text: 'HỢP ĐỒNG KINH TẾ' }), 'inclusive', 'HĐKT',
      'Bên mua (A) = khách, bên bán (B) = DataPower. Đơn giá đã gồm VAT; có bảo hành, quyền & trách nhiệm, bất khả kháng. Số dạng DDMM/HĐKT/VT-XX.', 1, ts, ts]);
  }
  // mẫu HĐ cũ chưa có tuỳ chọn → gán tiêu đề mặc định
  for (const r of await all(`SELECT id, code FROM ${T.contract_templates} WHERE options IS NULL OR options = ''`)) {
    const title = r.code === 'mau1' ? 'HỢP ĐỒNG MUA BÁN' : r.code === 'mau2' ? 'HỢP ĐỒNG KINH TẾ' : 'HỢP ĐỒNG';
    await run(`UPDATE ${T.contract_templates} SET options = ? WHERE id = ?`, [JSON.stringify({ title_text: title }), r.id]);
  }
}

// ---------- tools: test a connection, copy all data between databases ----------
export async function testConnection(cfg) {
  const a = await createAdapter(cfg);
  try {
    await a.all('SELECT 1 AS ok');
    const tables = (await a.listTables()).map(String);
    const mine = TABLES.map((t) => cfg.prefix + t);
    const present = mine.filter((t) => tables.map((x) => x.toLowerCase()).includes(t.toLowerCase()));
    return {
      ok: true, dialect: a.dialect, describe: a.describe,
      tables_total: tables.length, app_tables_present: present,
      conflicts: present.length && present.length < mine.length ? 'Một số bảng trùng tên đã tồn tại — cân nhắc đặt DB_TABLE_PREFIX (vd: qm_)' : null,
      other_tables_sample: tables.filter((t) => !mine.includes(t)).slice(0, 30),
    };
  } finally { await a.close(); }
}

export async function copyData(fromCfg, toCfg, { log = console.log } = {}) {
  const src = await createAdapter(fromCfg), dst = await createAdapter(toCfg);
  try {
    await ensureSchema(dst, toCfg.prefix);
    const S = tableNames(fromCfg.prefix), D = tableNames(toCfg.prefix);
    const qi = (n) => (dst.dialect === 'mysql' ? `\`${n}\`` : `"${n}"`);
    const res = {};
    await dst.tx(async () => {
      for (const t of TABLES) {
        const rows = await src.all(`SELECT * FROM ${S[t]}`);
        await dst.run(`DELETE FROM ${D[t]}`);
        const cols = Object.keys(SCHEMA[t]);
        for (const r of rows) {
          await dst.run(`INSERT INTO ${qi(D[t])} (${cols.map(qi).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})${dst.dialect === 'postgres' && t === 'settings' ? ' ON CONFLICT DO NOTHING' : ''}`, cols.map((c) => r[c] ?? null));
        }
        if (dst.dialect === 'postgres' && SCHEMA[t].id) await dst.all(`SELECT setval(pg_get_serial_sequence('${D[t]}', 'id'), COALESCE((SELECT MAX(id) FROM ${D[t]}), 0) + 1, false)`);
        res[t] = rows.length; log(`  ${t}: ${rows.length}`);
      }
    });
    return res;
  } finally { await src.close(); await dst.close(); }
}
