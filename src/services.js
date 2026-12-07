// Business logic shared by the REST API, the web UI and the MCP server (async, DB-agnostic)
import fs from 'node:fs';
import path from 'node:path';
import { T, get, all, run, tx, now } from './db.js';
import { EXPORT_DIR } from './config.js';
import { computeTotals, normalizeItem, renderHtml, htmlToPdf, htmlToPng, fmtMoney, STATUS_LABEL } from './render.js';

export class AppError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const clean = (v) => (v === undefined ? undefined : v === null ? null : typeof v === 'string' ? v.trim() : v);
const like = (s) => `%${String(s || '').trim().toLowerCase()}%`;
const J = (s, d) => { if (s && typeof s === 'object') return s; try { return s ? JSON.parse(s) : d; } catch { return d; } };
const isId = (v) => /^\d+$/.test(String(v));

// ---------- settings ----------
const SECRET_KEYS = [];
export async function getSettings() {
  const out = {};
  for (const r of await all(`SELECT skey, svalue FROM ${T.settings}`)) out[r.skey] = r.svalue ?? '';
  return out;
}
export async function saveSettings(obj) {
  await tx(async () => {
    for (const [k, v] of Object.entries(obj || {})) {
      if (SECRET_KEYS.includes(k)) continue;
      const val = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
      const r = await run(`UPDATE ${T.settings} SET svalue = ? WHERE skey = ?`, [val, k]);
      if (!r.changes) await run(`INSERT INTO ${T.settings} (skey, svalue) VALUES (?, ?)`, [k, val]);
    }
  });
  return getSettings();
}

// ---------- generic upsert ----------
async function upsert(table, fields, data) {
  const id = data.id ? Number(data.id) : null;
  const cols = fields.filter((f) => data[f] !== undefined);
  const vals = cols.map((c) => { const v = clean(data[c]); return v && typeof v === 'object' ? JSON.stringify(v) : v; });
  if (id) {
    if (!await get(`SELECT id FROM ${table} WHERE id = ?`, [id])) throw new AppError(`Không tìm thấy #${id}`, 404);
    await run(`UPDATE ${table} SET ${[...cols, 'updated_at'].map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...vals, now(), id]);
    return id;
  }
  const ts = now();
  const r = await run(`INSERT INTO ${table} (${[...cols, 'created_at', 'updated_at'].join(', ')}) VALUES (${[...cols, 1, 2].map(() => '?').join(', ')})`, [...vals, ts, ts]);
  return Number(r.id);
}
const withExtra = (r) => (r ? { ...r, extra: J(r.extra, {}) } : r);

// ---------- customers ----------
const CUST_FIELDS = ['name', 'phone', 'email', 'company', 'address', 'tax_code', 'notes', 'extra'];
// Mã khách = KH- + số thứ tự trong dữ liệu (không trùng, không dùng lại)
export const customerCode = (id) => 'KH-' + String(id).padStart(4, '0');
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
const withCode = (c) => (c ? { ...c, code: customerCode(c.id) } : c);
export async function listCustomers({ search = '', limit = 200 } = {}) {
  const s = plain(search), digits = /^[\d .+-]+$/.test(s) ? s.replace(/\D/g, '') : '';
  const rows = (await all(`
    SELECT c.*, (SELECT COUNT(*) FROM ${T.quotes} q WHERE q.customer_id = c.id) AS quote_count,
           (SELECT COALESCE(SUM(total),0) FROM ${T.quotes} q WHERE q.customer_id = c.id) AS quote_total,
           (SELECT MAX(created_at) FROM ${T.quotes} q WHERE q.customer_id = c.id) AS last_quote_at
    FROM ${T.customers} c ORDER BY c.updated_at DESC, c.id`)).map(withExtra).map(withCode);
  // tìm không dấu: mã, tên, công ty, email, MST, điện thoại, mã cũ
  return rows.filter((c) => !s || [c.code, c.name, c.phone, c.email, c.company, c.tax_code, c.extra?.ma_cu].some((v) => plain(v).includes(s))
    || (digits.length > 2 && String(c.phone || '').replace(/\D/g, '').includes(digits))).slice(0, Number(limit) || 200);
}
export async function getCustomer(id) {
  const c = withCode(withExtra(await get(`SELECT * FROM ${T.customers} WHERE id = ?`, [Number(id)])));
  if (!c) throw new AppError('Không tìm thấy khách hàng', 404);
  c.quotes = (await all(`SELECT id, number, title, status, total, version, quote_date, created_at, updated_at
    FROM ${T.quotes} WHERE customer_id = ? ORDER BY id DESC`, [c.id])).map((q) => ({ ...q, status_label: STATUS_LABEL[q.status] || q.status }));
  return c;
}
export async function saveCustomer(data) {
  if (!data.id && !clean(data.name)) throw new AppError('Tên khách hàng là bắt buộc');
  return getCustomer(await upsert(T.customers, CUST_FIELDS, data));
}
export async function deleteCustomer(id) {
  await run(`UPDATE ${T.quotes} SET customer_id = NULL WHERE customer_id = ?`, [Number(id)]);
  await run(`DELETE FROM ${T.customers} WHERE id = ?`, [Number(id)]);
  return { ok: true };
}
async function resolveCustomer(q) {
  if (q.customer_id) return Number(q.customer_id);
  const name = clean(q.customer_name);
  if (!name) return null;
  let row = null;
  if (clean(q.customer_phone)) row = await get(`SELECT id FROM ${T.customers} WHERE phone = ?`, [clean(q.customer_phone)]);
  if (!row && clean(q.customer_email)) row = await get(`SELECT id FROM ${T.customers} WHERE email = ?`, [clean(q.customer_email)]);
  if (row) return row.id;
  return upsert(T.customers, CUST_FIELDS, { name, phone: q.customer_phone, email: q.customer_email, company: q.customer_company, address: q.customer_address });
}

// ---------- products ----------
const PROD_FIELDS = ['code', 'name', 'category', 'unit', 'price1', 'price2', 'price3', 'quote_info', 'tech_specs', 'image_url', 'extra', 'active'];
export async function listProducts({ search = '', category = '', include_inactive = false, limit = 500 } = {}) {
  const s = like(search);
  return (await all(`SELECT * FROM ${T.products}
    WHERE (LOWER(name) LIKE ? OR LOWER(COALESCE(code,'')) LIKE ? OR LOWER(COALESCE(category,'')) LIKE ? OR LOWER(COALESCE(quote_info,'')) LIKE ? OR LOWER(COALESCE(extra,'')) LIKE ?)
      AND (? = '' OR category = ?) AND (? = 1 OR active = 1)
    ORDER BY category, name LIMIT ?`, [s, s, s, s, s, category || '', category || '', include_inactive ? 1 : 0, Number(limit)])).map(withExtra);
}
export async function getProduct(idOrCode) {
  let p = isId(idOrCode) ? await get(`SELECT * FROM ${T.products} WHERE id = ?`, [Number(idOrCode)]) : null;
  p = p || await get(`SELECT * FROM ${T.products} WHERE code = ?`, [String(idOrCode)]);
  if (!p) throw new AppError('Không tìm thấy sản phẩm: ' + idOrCode, 404);
  return withExtra(p);
}
export async function productFields() {
  try { return JSON.parse((await getSettings()).product_fields || '[]'); } catch { return []; }
}
export async function saveProductFields(fields) {
  const clean = (fields || []).filter((f) => f && f.key).map((f) => ({
    key: String(f.key).trim().replace(/[^\w]+/g, '_'), label: f.label || f.key, label_en: f.label_en || '', type: f.type || 'text',
    options: f.options || '', show_in_quote: !!f.show_in_quote, show_in_list: !!f.show_in_list,
  }));
  await saveSettings({ product_fields: JSON.stringify(clean) });
  return clean;
}
/** data.extra (object) is MERGED with the stored one; keys set to null/'' are removed. Top-level keys matching a
 *  defined product field (e.g. CSV column "brand") are moved into extra. replace_extra=true replaces it entirely. */
export async function saveProduct(data) {
  data = { ...data };
  if (!data.id && clean(data.code)) {
    const ex = await get(`SELECT id FROM ${T.products} WHERE code = ?`, [clean(data.code)]);
    if (ex) data.id = ex.id;
  }
  if (!data.id && !clean(data.name)) throw new AppError('Tên sản phẩm là bắt buộc');
  const defs = await productFields();
  let extra = data.extra && typeof data.extra === 'object' ? { ...data.extra } : (typeof data.extra === 'string' && data.extra ? J(data.extra, {}) : null);
  for (const f of defs) if (data[f.key] !== undefined && !PROD_FIELDS.includes(f.key)) { extra = extra || {}; extra[f.key] = data[f.key]; delete data[f.key]; }
  if (extra) {
    const old = data.id && !data.replace_extra ? J((await get(`SELECT extra FROM ${T.products} WHERE id = ?`, [Number(data.id)]))?.extra, {}) : {};
    const merged = { ...old, ...extra };
    for (const [k, v] of Object.entries(merged)) if (v === null || v === '') delete merged[k];
    data.extra = merged;
  } else delete data.extra;
  for (const k of ['price1', 'price2', 'price3']) if (data[k] !== undefined) data[k] = Number(data[k]) || 0;
  if (data.active !== undefined) data.active = data.active ? 1 : 0;
  else if (!data.id) data.active = 1;
  if (data.code === '') data.code = null;
  try { return getProduct(await upsert(T.products, PROD_FIELDS, data)); }
  catch (e) { if (/unique|duplicate/i.test(e.message)) throw new AppError('Mã sản phẩm đã tồn tại'); throw e; }
}
export async function deleteProduct(id) { await run(`DELETE FROM ${T.products} WHERE id = ?`, [Number(id)]); return { ok: true }; }
export async function productCategories() {
  return (await all(`SELECT DISTINCT category FROM ${T.products} WHERE category IS NOT NULL AND category <> '' ORDER BY category`)).map((r) => r.category);
}

// ---------- assets (logo, stamp, signature, images used in templates) ----------
export async function listAssets() {
  return all(`SELECT id, name, mime, size, created_at FROM ${T.assets} ORDER BY name`);
}
export async function getAsset(name) {
  const a = await get(`SELECT * FROM ${T.assets} WHERE name = ?`, [String(name)]);
  if (!a) throw new AppError('Không tìm thấy ảnh: ' + name, 404);
  return a;
}
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' };
/** data: { name, data_base64 | data_url | file_path | url, mime? } */
export async function saveAsset({ name, data_base64, data_url, file_path, url, mime }) {
  name = String(name || '').trim().replace(/[^\w.-]+/g, '_');
  if (!name) throw new AppError('Cần tên ảnh (vd: logo, con_dau, chu_ky)');
  let buf;
  if (data_url) { const m = /^data:([^;]+);base64,(.*)$/s.exec(data_url); if (!m) throw new AppError('data_url không hợp lệ'); mime = mime || m[1]; buf = Buffer.from(m[2], 'base64'); }
  else if (data_base64) buf = Buffer.from(data_base64, 'base64');
  else if (file_path) { buf = fs.readFileSync(file_path); mime = mime || MIME[path.extname(file_path).slice(1).toLowerCase()]; }
  else if (url) { const r = await fetch(url); if (!r.ok) throw new AppError('Tải ảnh lỗi: ' + r.status); mime = mime || r.headers.get('content-type'); buf = Buffer.from(await r.arrayBuffer()); }
  else throw new AppError('Cần data_base64, data_url, file_path hoặc url');
  if (buf.length > 5 * 1024 * 1024) throw new AppError('Ảnh tối đa 5MB');
  mime = mime || 'image/png';
  const ex = await get(`SELECT id FROM ${T.assets} WHERE name = ?`, [name]);
  if (ex) await run(`UPDATE ${T.assets} SET mime = ?, data = ?, size = ? WHERE id = ?`, [mime, buf.toString('base64'), buf.length, ex.id]);
  else await run(`INSERT INTO ${T.assets} (name, mime, data, size, created_at) VALUES (?, ?, ?, ?, ?)`, [name, mime, buf.toString('base64'), buf.length, now()]);
  return { name, mime, size: buf.length, usage: `{{{assets.${name}}}} trong src của <img>, vd <img src="{{{assets.${name}}}}">` };
}
export async function deleteAsset(name) { await run(`DELETE FROM ${T.assets} WHERE name = ?`, [String(name)]); return { ok: true }; }
async function assetMap(html, settings) {
  const names = new Set([...String(html).matchAll(/assets\.([\w.-]+?)(?=\s*\}\})/g)].map((m) => m[1]));
  const logo = settings.company_logo || '';
  if (logo && !/^(data:|https?:)/.test(logo)) names.add(logo.replace(/^asset:/, ''));
  if (!names.size) return {};
  const rows = await all(`SELECT name, mime, data FROM ${T.assets} WHERE name IN (${[...names].map(() => '?').join(',')})`, [...names]);
  return Object.fromEntries(rows.map((r) => [r.name, `data:${r.mime};base64,${r.data}`]));
}

// ---------- templates ----------
const parseTpl = (t) => (t ? { ...t, options: J(t.options, {}) } : t);
export async function listTemplates() {
  return (await all(`SELECT id, name, description, options, is_default, updated_at FROM ${T.templates} ORDER BY is_default DESC, name`)).map(parseTpl);
}
export async function getTemplate(id) {
  const t = id ? await get(`SELECT * FROM ${T.templates} WHERE id = ?`, [Number(id)])
    : await get(`SELECT * FROM ${T.templates} ORDER BY is_default DESC, id LIMIT 1`);
  if (!t) throw new AppError('Không tìm thấy mẫu báo giá', 404);
  return parseTpl(t);
}
export async function saveTemplate(data) {
  if (!data.id && (!clean(data.name) || !data.html)) throw new AppError('Cần tên và nội dung HTML của mẫu');
  return tx(async () => {
    const d = { ...data };
    if (d.options && d.merge_options !== false && d.id) d.options = { ...(await getTemplate(d.id)).options, ...d.options };
    const id = await upsert(T.templates, ['name', 'html', 'options', 'description'], d);
    if (data.is_default) await setDefault(T.templates, id);
    return getTemplate(id);
  });
}
export async function deleteTemplate(id) {
  if (Number((await get(`SELECT COUNT(*) AS n FROM ${T.templates}`)).n) <= 1) throw new AppError('Phải giữ lại ít nhất một mẫu');
  await run(`DELETE FROM ${T.templates} WHERE id = ?`, [Number(id)]);
  if (!await get(`SELECT id FROM ${T.templates} WHERE is_default = 1`)) {
    const f = await get(`SELECT MIN(id) AS id FROM ${T.templates}`);
    await setDefault(T.templates, f.id);
  }
  return { ok: true };
}
async function setDefault(table, id) {
  await run(`UPDATE ${table} SET is_default = CASE WHEN id = ? THEN 1 ELSE 0 END`, [Number(id)]);
}

// ---------- terms sets ----------
const TERMS_FIELDS = ['name', 'validity_days', 'payment_terms', 'delivery_terms', 'warranty_terms', 'other_terms'];
export const listTermsSets = () => all(`SELECT * FROM ${T.terms_sets} ORDER BY is_default DESC, name`);
export async function getTermsSet(id) {
  const t = await get(`SELECT * FROM ${T.terms_sets} WHERE id = ?`, [Number(id)]);
  if (!t) throw new AppError('Không tìm thấy bộ điều khoản', 404);
  return t;
}
export async function saveTermsSet(data) {
  if (!data.id && !clean(data.name)) throw new AppError('Tên bộ điều khoản là bắt buộc');
  return tx(async () => {
    const id = await upsert(T.terms_sets, TERMS_FIELDS, data);
    if (data.is_default) await setDefault(T.terms_sets, id);
    return getTermsSet(id);
  });
}
export async function deleteTermsSet(id) { await run(`DELETE FROM ${T.terms_sets} WHERE id = ?`, [Number(id)]); return { ok: true }; }

// ---------- quotes ----------
function parseQuote(r) {
  if (!r) return r;
  return { ...r, items: J(r.items, []), terms: J(r.terms, {}), extra: J(r.extra, {}), template_options: J(r.template_options, {}), status_label: STATUS_LABEL[r.status] || r.status };
}
export async function listQuotes({ search = '', status = '', customer_id = null, quote_type = '', limit = 300 } = {}) {
  const s = like(search);
  const cid = customer_id ? Number(customer_id) : 0;
  return (await all(`SELECT id, number, title, customer_id, customer_name, customer_phone, customer_company,
      status, quote_type, language, subtotal, total, version, quote_date, created_at, updated_at
    FROM ${T.quotes}
    WHERE (LOWER(COALESCE(number,'')) LIKE ? OR LOWER(COALESCE(customer_name,'')) LIKE ? OR LOWER(COALESCE(customer_phone,'')) LIKE ?
           OR LOWER(COALESCE(customer_company,'')) LIKE ? OR LOWER(COALESCE(title,'')) LIKE ? OR LOWER(COALESCE(items,'')) LIKE ?)
      AND (? = '' OR status = ?) AND (? = 0 OR customer_id = ?) AND (? = '' OR quote_type = ?)
    ORDER BY id DESC LIMIT ?`, [s, s, s, s, s, s, status || '', status || '', cid, cid, quote_type || '', quote_type || '', Number(limit)]))
    .map((r) => ({ ...r, status_label: STATUS_LABEL[r.status] || r.status }));
}
export async function getQuote(idOrNumber) {
  const r = isId(idOrNumber)
    ? await get(`SELECT * FROM ${T.quotes} WHERE id = ?`, [Number(idOrNumber)])
    : await get(`SELECT * FROM ${T.quotes} WHERE number = ?`, [String(idOrNumber)]);
  if (!r) throw new AppError('Không tìm thấy báo giá: ' + idOrNumber, 404);
  return parseQuote(r);
}

export async function quoteTypes() {
  try { return JSON.parse((await getSettings()).quote_types || '[]'); } catch { return []; }
}
async function nextNumber(type) {
  const s = await getSettings();
  const qt = (await quoteTypes()).find((x) => x.code === type);
  const prefix = `${(qt && qt.prefix) || s.quote_prefix || 'BG'}-${new Date().getFullYear()}-`;
  const rows = await all(`SELECT number FROM ${T.quotes} WHERE number LIKE ?`, [prefix + '%']);
  const max = rows.reduce((m, r) => Math.max(m, parseInt(r.number.slice(prefix.length), 10) || 0), 0);
  return prefix + String(max + 1).padStart(4, '0');
}

async function prepareItems(items = [], priceLevel = 1) {
  const out = [];
  for (const raw of items) {
    const it = { ...raw };
    const noPrice = it.unit_price === undefined || it.unit_price === null || it.unit_price === '';
    if ((it.product_id || it.code) && (!it.name || noPrice)) {
      let p = null;
      try { p = await getProduct(it.product_id || it.code); } catch { /* custom line */ }
      if (p) {
        it.product_id = p.id; it.code = it.code || p.code; it.name = it.name || p.name;
        it.unit = it.unit || p.unit; it.description = it.description ?? p.quote_info ?? '';
        if (noPrice) it.unit_price = p[`price${it.price_level || priceLevel}`] || p.price1 || 0;
        if (it.include_specs && p.tech_specs) it.specs = p.tech_specs;
        if (p.extra && Object.keys(p.extra).length) it.extra = { ...p.extra, ...(it.extra || {}) };
        if (!it.image && it.include_image && p.image_url) it.image = p.image_url;
      }
    }
    if (!it.name) throw new AppError('Mỗi hạng mục cần có tên (hoặc product_id / code hợp lệ)');
    out.push(normalizeItem(it));
  }
  return out;
}

const QUOTE_FIELDS = ['customer_id', 'customer_name', 'customer_phone', 'customer_email', 'customer_company', 'customer_address',
  'title', 'price_level', 'discount', 'vat_percent', 'validity_days', 'template_id', 'terms_set_id', 'notes', 'status', 'quote_date', 'quote_type', 'language'];

async function buildRecord(data, base = {}) {
  const rec = { ...base };
  for (const f of QUOTE_FIELDS) if (data[f] !== undefined) rec[f] = clean(data[f]);
  rec.price_level = Number(rec.price_level) || 1;
  for (const f of ['discount', 'vat_percent', 'validity_days']) rec[f] = Number(rec[f]) || 0;
  if (data.items !== undefined) rec.items = await prepareItems(data.items, rec.price_level);
  rec.items = rec.items || [];
  if (data.extra && typeof data.extra === 'object') rec.extra = { ...(base.extra || {}), ...data.extra };
  if (data.template_options && typeof data.template_options === 'object') rec.template_options = { ...(base.template_options || {}), ...data.template_options };
  if (data.terms && typeof data.terms === 'object') rec.terms = { ...(base.terms || {}), ...data.terms };
  else if (data.terms_set_id && (!base.id || Number(data.terms_set_id) !== Number(base.terms_set_id))) {
    const ts = await getTermsSet(data.terms_set_id);
    rec.terms = { payment_terms: ts.payment_terms, delivery_terms: ts.delivery_terms, warranty_terms: ts.warranty_terms, other_terms: ts.other_terms };
    if (data.validity_days === undefined) rec.validity_days = ts.validity_days;
  }
  rec.terms = rec.terms || {}; rec.extra = rec.extra || {}; rec.template_options = rec.template_options || {};
  const t = computeTotals(rec.items, rec.discount, rec.vat_percent);
  rec.subtotal = t.subtotal; rec.vat_amount = t.vat_amount; rec.total = t.total;
  return rec;
}

const JSON_COLS = ['items', 'terms', 'extra', 'template_options'];
const SNAP_KEYS = [...QUOTE_FIELDS, ...JSON_COLS, 'subtotal', 'vat_amount', 'total', 'number'];
const snapshot = (q) => Object.fromEntries(SNAP_KEYS.map((k) => [k, q[k]]));

function diffSummary(a, b) {
  const out = [];
  const LBL = { customer_name: 'Tên khách', customer_phone: 'SĐT', customer_email: 'Email', customer_company: 'Công ty', customer_address: 'Địa chỉ',
    title: 'Tiêu đề', price_level: 'Mức giá', discount: 'Chiết khấu', vat_percent: 'VAT %', validity_days: 'Hiệu lực', template_id: 'Mẫu',
    terms_set_id: 'Bộ điều khoản', notes: 'Ghi chú', status: 'Trạng thái', quote_date: 'Ngày báo giá', quote_type: 'Loại', language: 'Ngôn ngữ' };
  for (const [k, l] of Object.entries(LBL)) {
    const x = a[k] ?? '', y = b[k] ?? '';
    if (String(x) !== String(y)) out.push(k === 'status' ? `${l}: ${STATUS_LABEL[x] || x} → ${STATUS_LABEL[y] || y}` : k === 'notes' ? `${l} thay đổi` : `${l}: ${x === '' ? '∅' : x} → ${y === '' ? '∅' : y}`);
  }
  const key = (it) => (it.product_id ? `p${it.product_id}` : `n${it.name}`);
  const A = new Map((a.items || []).map((i) => [key(i), i])), B = new Map((b.items || []).map((i) => [key(i), i]));
  for (const [k, i] of B) {
    const o = A.get(k);
    if (!o) out.push(`+ ${i.name} (${fmtMoney(i.qty)} × ${fmtMoney(i.unit_price)})`);
    else {
      const ch = [];
      if (o.qty !== i.qty) ch.push(`SL ${fmtMoney(o.qty)}→${fmtMoney(i.qty)}`);
      if (o.unit_price !== i.unit_price) ch.push(`giá ${fmtMoney(o.unit_price)}→${fmtMoney(i.unit_price)}`);
      if ((o.size || '') !== (i.size || '')) ch.push(`KT ${o.size || '∅'}→${i.size || '∅'}`);
      if ((o.description || '') !== (i.description || '')) ch.push('mô tả');
      if (ch.length) out.push(`~ ${i.name}: ${ch.join(', ')}`);
    }
  }
  for (const [k, i] of A) if (!B.has(k)) out.push(`− ${i.name}`);
  if (JSON.stringify(a.terms || {}) !== JSON.stringify(b.terms || {})) out.push('Điều khoản thay đổi');
  if (JSON.stringify(a.extra || {}) !== JSON.stringify(b.extra || {})) out.push('Trường tuỳ chỉnh thay đổi');
  if (JSON.stringify(a.template_options || {}) !== JSON.stringify(b.template_options || {})) out.push('Tuỳ chọn định dạng thay đổi');
  if (a.total !== b.total) out.push(`Tổng: ${fmtMoney(a.total)} → ${fmtMoney(b.total)}`);
  return out.join('; ');
}

async function writeQuote(rec, id) {
  const cols = [...QUOTE_FIELDS, ...JSON_COLS, 'subtotal', 'vat_amount', 'total'];
  const vals = cols.map((c) => (JSON_COLS.includes(c) ? JSON.stringify(rec[c] || (c === 'items' ? [] : {})) : rec[c] ?? null));
  if (id) {
    await run(`UPDATE ${T.quotes} SET ${cols.map((c) => `${c} = ?`).join(', ')}, version = ?, updated_at = ? WHERE id = ?`, [...vals, rec.version, now(), id]);
    return id;
  }
  const ts = now();
  const r = await run(`INSERT INTO ${T.quotes} (number, version, created_at, updated_at, ${cols.join(', ')}) VALUES (?, 1, ?, ?, ${cols.map(() => '?').join(', ')})`, [rec.number, ts, ts, ...vals]);
  return Number(r.id);
}
async function addRevision(q, summary, author) {
  await run(`INSERT INTO ${T.quote_revisions} (quote_id, version, snapshot, change_summary, author, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [q.id, q.version, JSON.stringify(snapshot(q)), summary, author, now()]);
}

/** Báo giá vừa lưu ở trạng thái "Khách đồng ý" → tự tạo biên bản bàn giao lưu kèm (nếu chưa có) */
async function afterQuoteSaved(q) {
  try { await (await import('./handovers.js')).ensureHandoverForQuote(q); } catch (e) { console.error('Tạo biên bản bàn giao lỗi:', e.message); }
  return q;
}
export async function createQuote(data, author = 'web') {
  return afterQuoteSaved(await createQuoteTx(data, author));
}
async function createQuoteTx(data, author) {
  return tx(async () => {
    const s = await getSettings();
    const base = { status: 'draft', quote_type: 'product', language: 'vi', price_level: 1, discount: 0, vat_percent: Number(s.default_vat) || 0, validity_days: 15, quote_date: new Date().toISOString().slice(0, 10) };
    data = { ...data };
    const qt = (await quoteTypes()).find((x) => x.code === data.quote_type);
    if (qt?.template_id && !data.template_id) data.template_id = qt.template_id;
    if (qt?.terms_set_id && !data.terms_set_id && !data.terms) data.terms_set_id = qt.terms_set_id;
    if (!data.language && data.template_id) {
      const tp = await get(`SELECT name FROM ${T.templates} WHERE id = ?`, [Number(data.template_id)]);
      if (tp && /english|\(en\)/i.test(tp.name)) data.language = 'en';
    }
    if (!data.terms_set_id && !data.terms) { const d = await get(`SELECT id FROM ${T.terms_sets} WHERE is_default = 1`); if (d) data.terms_set_id = d.id; }
    if (!data.template_id) { const d = await get(`SELECT id FROM ${T.templates} WHERE is_default = 1`); if (d) data.template_id = d.id; }
    const rec = await buildRecord(data, base);
    rec.customer_id = await resolveCustomer({ ...rec, customer_id: data.customer_id });
    if (rec.customer_id && !rec.customer_name) {
      const c = await get(`SELECT * FROM ${T.customers} WHERE id = ?`, [rec.customer_id]);
      if (c) Object.assign(rec, { customer_name: c.name, customer_phone: c.phone, customer_email: c.email, customer_company: c.company, customer_address: c.address });
    }
    rec.number = clean(data.number) || await nextNumber(rec.quote_type);
    const q = await getQuote(await writeQuote(rec));
    await addRevision(q, data.change_note || 'Tạo báo giá', author);
    return q;
  });
}

export async function updateQuote(id, data, author = 'web') {
  return afterQuoteSaved(await updateQuoteTx(id, data, author));
}
async function updateQuoteTx(id, data, author) {
  return tx(async () => {
    const old = await getQuote(id);
    const rec = await buildRecord(data, old);
    if (data.customer_id !== undefined || data.customer_name !== undefined) rec.customer_id = await resolveCustomer({ ...rec, customer_id: data.customer_id });
    const summary = diffSummary(old, rec);
    if (!summary && !data.change_note) return old;
    rec.version = old.version + 1;
    await writeQuote(rec, old.id);
    const q = await getQuote(old.id);
    await addRevision(q, [data.change_note, summary].filter(Boolean).join(' — '), author);
    return q;
  });
}
export async function setQuoteStatus(id, status, author = 'web') {
  if (!STATUS_LABEL[status]) throw new AppError('Trạng thái không hợp lệ: ' + Object.keys(STATUS_LABEL).join(', '));
  return updateQuote(id, { status }, author);
}
export async function duplicateQuote(id, author = 'web') {
  const q = await getQuote(id);
  const { id: _i, number: _n, version: _v, created_at: _c, updated_at: _u, status: _s, quote_date: _d, status_label: _l, ...rest } = q;
  return createQuote({ ...rest, change_note: `Nhân bản từ ${q.number}` }, author);
}
export async function deleteQuote(id) {
  await run(`DELETE FROM ${T.quote_revisions} WHERE quote_id = ?`, [Number(id)]);
  await run(`DELETE FROM ${T.quotes} WHERE id = ?`, [Number(id)]);
  return { ok: true };
}
export async function quoteHistory(id) {
  const q = await getQuote(id);
  return all(`SELECT id, version, change_summary, author, created_at FROM ${T.quote_revisions} WHERE quote_id = ? ORDER BY version DESC, id DESC`, [q.id]);
}
export async function getRevision(revId) {
  const r = await get(`SELECT * FROM ${T.quote_revisions} WHERE id = ?`, [Number(revId)]);
  if (!r) throw new AppError('Không tìm thấy phiên bản', 404);
  return { ...r, snapshot: J(r.snapshot, {}) };
}
export async function restoreRevision(quoteId, revId, author = 'web') {
  const r = await getRevision(revId);
  const q = await getQuote(quoteId);
  if (Number(r.quote_id) !== q.id) throw new AppError('Phiên bản không thuộc báo giá này');
  const { number: _n, subtotal: _s, vat_amount: _v, total: _t, ...data } = r.snapshot;
  return updateQuote(q.id, { ...data, change_note: `Khôi phục phiên bản v${r.version}` }, author);
}

// ---------- render / export ----------
async function renderWith(tplHtml, tplOptions, q, overrideOptions = {}) {
  const settings = await getSettings();
  settings._quote_types = await quoteTypes();
  settings._product_fields = await productFields();
  const assets = await assetMap(tplHtml, settings);
  return renderHtml(tplHtml, q, settings, { options: { ...tplOptions, ...(q.template_options || {}), ...overrideOptions }, assets });
}
export async function renderQuoteHtml(idOrQuote, templateId, overrideOptions) {
  const q = typeof idOrQuote === 'object' ? idOrQuote : await getQuote(idOrQuote);
  const tpl = await getTemplate(templateId || q.template_id);
  return renderWith(tpl.html, tpl.options, q, overrideOptions);
}
/** Preview an unsaved template (html/options) against a quote or sample data */
export async function renderPreview({ html, options, template_id, quote_id, quote } = {}) {
  const tpl = template_id ? await getTemplate(template_id) : null;
  const q = quote || (quote_id ? await getQuote(quote_id) : await sampleQuote());
  return renderWith(html || tpl?.html || (await getTemplate()).html, { ...(tpl?.options || {}), ...(options || {}) }, q);
}
const fileBase = (q) => `${String(q.number).replace(/[^\w.-]+/g, '_')}${q.version > 1 ? `-v${q.version}` : ''}`;
export async function exportQuotePdf(id, templateId, overrideOptions) {
  const q = await getQuote(id);
  const pdf = await htmlToPdf(await renderQuoteHtml(q, templateId, overrideOptions));
  const file = path.join(EXPORT_DIR, `${fileBase(q)}.pdf`);
  fs.writeFileSync(file, pdf);
  return { file, filename: path.basename(file), size: pdf.length, buffer: pdf, quote: q };
}
export async function previewPng(args) {
  return htmlToPng(await renderPreview(args), args.full_page !== false);
}

export async function sampleQuote() {
  const items = [
    normalizeItem({ code: 'SP-001', name: 'Sản phẩm mẫu A', description: 'Mô tả ngắn cho sản phẩm\nThông số chính', unit: 'cái', qty: 2, unit_price: 1500000 }),
    normalizeItem({ code: 'DV-01', name: 'Dịch vụ lắp đặt', unit: 'm²', size: '3.2 × 2.5 m', qty: 8, unit_price: 250000 }),
  ];
  const t = computeTotals(items, 200000, 8);
  const ts = (await get(`SELECT * FROM ${T.terms_sets} ORDER BY is_default DESC, id LIMIT 1`)) || {};
  return {
    number: 'BG-MAU-0001', title: 'Báo giá cung cấp & lắp đặt', customer_name: 'Nguyễn Văn A', customer_phone: '0901 234 567',
    customer_email: 'khach@example.com', customer_company: 'Công ty TNHH ABC', customer_address: '123 Đường XYZ, Quận 1, TP.HCM',
    items, discount: 200000, vat_percent: 8, validity_days: ts.validity_days || 15, price_level: 1,
    terms: { payment_terms: ts.payment_terms, delivery_terms: ts.delivery_terms, warranty_terms: ts.warranty_terms, other_terms: ts.other_terms },
    extra: { du_an: 'Dự án mẫu', nguoi_lien_he: 'Anh B' }, template_options: {},
    notes: 'Ghi chú mẫu cho báo giá.', status: 'draft', version: 1, quote_date: new Date().toISOString().slice(0, 10), ...t,
  };
}

export async function stats() {
  const r = await get(`SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS sum,
    COALESCE(SUM(CASE WHEN status='accepted' THEN 1 ELSE 0 END),0) AS acc, COALESCE(SUM(CASE WHEN status='accepted' THEN total ELSE 0 END),0) AS acc_sum,
    COALESCE(SUM(CASE WHEN status='draft' THEN 1 ELSE 0 END),0) AS draft, COALESCE(SUM(CASE WHEN status='sent' THEN 1 ELSE 0 END),0) AS sent FROM ${T.quotes}`);
  const c = await get(`SELECT COUNT(*) AS n FROM ${T.customers}`), p = await get(`SELECT COUNT(*) AS n FROM ${T.products}`);
  return Object.fromEntries(Object.entries({ ...r, customers: c.n, products: p.n }).map(([k, v]) => [k, Number(v)]));
}
