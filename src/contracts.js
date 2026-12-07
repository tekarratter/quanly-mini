// Hợp đồng mua bán (HĐMB): lưu trữ, đánh số, tạo từ báo giá, render theo mẫu (Mustache) và xuất PDF / Word.
import fs from 'node:fs';
import path from 'node:path';
import Mustache from 'mustache';
import { T, get, all, run, tx, now } from './db.js';
import { EXPORT_DIR } from './config.js';
import { fmtMoney, fmtDate, numberToVietnameseWords, htmlToPdf, htmlToPng } from './render.js';
import { AppError, getSettings, getQuote } from './services.js';

export const CONTRACT_STATUS = { draft: 'Nháp', signed: 'Đã ký', delivered: 'Đã giao hàng', paid: 'Đã thanh toán', cancelled: 'Đã huỷ' };
const DOTS = '……………………';

/** Tuỳ chọn mặc định của mẫu hợp đồng – mẫu nhận qua {{opt.*}}; mỗi mẫu ghi đè trong cột options */
export const CONTRACT_DEFAULT_OPTIONS = {
  title_text: 'HỢP ĐỒNG', title_size: '16pt',
  font_family: '"Times New Roman", Times, serif', font_size: '13pt', table_font_size: '12pt', line_height: '1.35', text_color: '#000000',
  margin_top: '20mm', margin_right: '15mm', margin_bottom: '20mm', margin_left: '25mm',
  show_logo: false, logo_height: '50px',
  show_buyer_phone: true, show_description: true, show_total_words: true,
  show_signature_image: false, show_stamp: false, signature_space: '26mm',
  extra_terms: '', footer_text: '', custom_css: '',
};

export const CONTRACT_TEMPLATE_REFERENCE = `
# Mẫu hợp đồng = HTML + CSS + Mustache (in PDF A4 bằng Chrome, xuất Word .doc)
{{x}} = chèn có escape · {{{x}}} = chèn HTML thô (dùng cho opt.font_family, opt.custom_css, *_html, ảnh) · {{#x}}…{{/x}} = lặp / điều kiện · {{^x}}…{{/x}} = khi rỗng.
Trường để trống sẽ tự in "${DOTS}" (như chỗ điền tay trong mẫu giấy).

## Bên bán (Cài đặt → thông tin bên bán)
seller.name, seller.address, seller.phone, seller.fax, seller.tax_code
seller.signer_gender (Ông/Bà), seller.signer_name, seller.signer_full ("Ông Nguyễn Thiên Nam"), seller.signer_name_upper, seller.signer_title
seller.bank_account ("7610 237 115"), seller.bank_account_plain ("7610237115"), seller.bank_short, seller.bank_full, seller.court

## Bên mua
buyer.name, buyer.address, buyer.representative, buyer.rep_full ("Ông Nguyễn Văn A"), buyer.rep_upper ("NGUYỄN VĂN A")
buyer.position, buyer.position_raw (không chấm), buyer.tax_code, buyer.phone, buyer.has_phone, buyer.account, buyer.has_account

## Hợp đồng
contract.number, contract.day, contract.month, contract.year, contract.date (dd/mm/yyyy)
contract.goods_desc, contract.delivery_place, contract.has_delivery_place, contract.delivery_days ("02"), contract.payment_days
contract.warranty_months, contract.warranty_subject, contract.status, contract.notes_html, contract.has_notes

## Hàng hoá & tiền
items[] → {index, name, unit, qty_fmt, unit_price_fmt, amount_fmt, code, description_html, has_description}, has_items
subtotal, vat_percent, vat_amount, total, total_words ("Ba mươi ba triệu đồng"), total_words_lower, is_inclusive (giá đã gồm VAT), is_exclusive

## Khác
opt.* (tuỳ chọn bên dưới), logo, has_logo, assets.<tên ảnh> (vd {{{assets.chu_ky}}}, {{{assets.con_dau}}}), extra_terms_html, footer_html, today, settings.*

## Tuỳ chọn mặc định (opt)
${Object.entries(CONTRACT_DEFAULT_OPTIONS).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n')}
margin_* dùng cho lề trang khi xuất PDF và Word. Có thể thêm khoá mới rồi dùng {{opt.khoa_moi}} trong mẫu.
Ảnh chữ ký / con dấu: tải lên ở Cài đặt với tên chu_ky / con_dau, rồi bật show_signature_image / show_stamp.
`.trim();

const J = (s, d) => { if (s && typeof s === 'object') return s; try { return s ? JSON.parse(s) : d; } catch { return d; } };
const clean = (v) => (typeof v === 'string' ? v.trim() : v);
const isId = (v) => /^\d+$/.test(String(v));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl2br = (s) => esc(s).replace(/\r?\n/g, '<br>');
const r0 = (n) => Math.round(Number(n) || 0);
const pad2 = (n) => String(Number(n) || 0).padStart(2, '0');
const noAccent = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');

// ---------- templates ----------
export const listContractTemplates = async () => (await all(`SELECT id, code, name, options, vat_mode, number_kind, description, is_default, updated_at FROM ${T.contract_templates} ORDER BY code`))
  .map((t) => ({ ...t, options: J(t.options, {}) }));
export async function getContractTemplate(idOrCode) {
  const t = idOrCode
    ? (isId(idOrCode) ? await get(`SELECT * FROM ${T.contract_templates} WHERE id = ?`, [Number(idOrCode)]) : await get(`SELECT * FROM ${T.contract_templates} WHERE code = ?`, [String(idOrCode)]))
    : await get(`SELECT * FROM ${T.contract_templates} ORDER BY is_default DESC, id LIMIT 1`);
  if (!t) throw new AppError('Không tìm thấy mẫu hợp đồng: ' + (idOrCode ?? ''), 404);
  return { ...t, options: J(t.options, {}) };
}
/** options: gộp với tuỳ chọn cũ (replace_options=true để thay toàn bộ) */
export async function saveContractTemplate(d) {
  return tx(async () => {
    const ts = now();
    let id = d.id ? Number(d.id) : null;
    d = { ...d };
    if (d.options !== undefined) {
      const o = typeof d.options === 'string' ? J(d.options, {}) : (d.options || {});
      d.options = JSON.stringify(id && !d.replace_options ? { ...(await getContractTemplate(id)).options, ...o } : o);
    }
    const cols = ['code', 'name', 'html', 'options', 'vat_mode', 'number_kind', 'description'].filter((c) => d[c] !== undefined);
    if (id) {
      if (cols.length) await run(`UPDATE ${T.contract_templates} SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...cols.map((c) => clean(d[c])), ts, id]);
    } else {
      if (!clean(d.name) || !d.html) throw new AppError('Cần tên và HTML của mẫu hợp đồng');
      if (!d.code) d.code = 'mau' + Date.now().toString(36);
      if (!cols.includes('code')) cols.push('code');
      const r = await run(`INSERT INTO ${T.contract_templates} (${[...cols, 'is_default', 'created_at', 'updated_at'].join(', ')}) VALUES (${[...cols, 1, 2, 3].map(() => '?').join(', ')})`, [...cols.map((c) => clean(d[c])), 0, ts, ts]);
      id = Number(r.id);
    }
    if (d.is_default) await run(`UPDATE ${T.contract_templates} SET is_default = CASE WHEN id = ? THEN 1 ELSE 0 END`, [id]);
    return getContractTemplate(id);
  });
}
export async function deleteContractTemplate(id) {
  if (Number((await get(`SELECT COUNT(*) AS n FROM ${T.contract_templates}`)).n) <= 1) throw new AppError('Phải giữ lại ít nhất một mẫu hợp đồng');
  if (await get(`SELECT id FROM ${T.contracts} WHERE template_id = ?`, [Number(id)])) throw new AppError('Mẫu đang được hợp đồng sử dụng – không xoá được');
  await run(`DELETE FROM ${T.contract_templates} WHERE id = ?`, [Number(id)]);
  return { ok: true };
}

// ---------- helpers ----------
/** Viết tắt bên mua cho số hợp đồng: "CÔNG TY TNHH MẪU AN BÌNH" → "AB" (chữ đầu 2 từ cuối) */
export function buyerShort(name) {
  let s = noAccent(name).toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ');
  s = s.replace(/\b(CONG TY|CTY|TNHH|CO PHAN|CP|MTV|MOT THANH VIEN|DNTN|HKD|HO KINH DOANH|CHI NHANH)\b/g, ' ');
  const w = s.split(/\s+/).filter(Boolean);
  return w.slice(-2).map((x) => x[0]).join('');
}
function computeTotals(items, vatMode, vatPercent) {
  const sum = r0(items.reduce((s, it) => s + (Number(it.amount) || 0), 0));
  const p = Number(vatPercent) || 0;
  if (vatMode === 'inclusive') {
    const vat = r0(sum - sum / (1 + p / 100));
    return { subtotal: sum - vat, vat_amount: vat, total: sum };
  }
  const vat = r0(sum * p / 100);
  return { subtotal: sum, vat_amount: vat, total: sum + vat };
}
function normItem(it) {
  const qty = Number(it.qty ?? 1) || 0, unit_price = Number(it.unit_price ?? 0) || 0;
  return { name: String(it.name || '').trim(), description: it.description || '', unit: it.unit || '', qty, unit_price, amount: r0(qty * unit_price), code: it.code || '', product_id: it.product_id || null };
}
async function nextNumber(tpl, buyer_short, date) {
  const s = await getSettings();
  const d = new Date(String(date || new Date().toISOString().slice(0, 10)) + 'T00:00:00');
  const base = `${pad2(d.getDate())}${pad2(d.getMonth() + 1)}/${tpl.number_kind || 'HĐMB'}/${s.hd_seller_short || 'VT'}${buyer_short ? '-' + buyer_short : ''}`;
  let n = base, i = 2;
  while (await get(`SELECT id FROM ${T.contracts} WHERE number = ?`, [n])) n = `${base}-${i++}`;
  return n;
}
async function linkCustomer(c) {
  if (c.customer_id) return Number(c.customer_id);
  const name = clean(c.buyer_name);
  if (!name) return null;
  let row = null;
  if (clean(c.buyer_tax_code)) row = await get(`SELECT id FROM ${T.customers} WHERE REPLACE(COALESCE(tax_code,''),' ','') = ?`, [String(c.buyer_tax_code).replace(/\s+/g, '')]);
  if (!row) row = await get(`SELECT id FROM ${T.customers} WHERE LOWER(COALESCE(company,'')) = ? OR (LOWER(name) = ? AND COALESCE(company,'') = '')`, [name.toLowerCase(), name.toLowerCase()]);
  if (row) return row.id;
  const ts = now();
  const r = await run(`INSERT INTO ${T.customers} (name, phone, company, address, tax_code, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [clean(c.buyer_representative) || name, clean(c.buyer_phone) || null, name, clean(c.buyer_address) || null, clean(c.buyer_tax_code) || null, ts, ts]);
  return Number(r.id);
}
const parse = (r) => (r ? { ...r, items: J(r.items, []), extra: J(r.extra, {}), status_label: CONTRACT_STATUS[r.status] || r.status } : r);

// ---------- CRUD ----------
const FIELDS = ['template_id', 'quote_id', 'customer_id', 'status', 'contract_date', 'buyer_name', 'buyer_short', 'buyer_address', 'buyer_representative', 'buyer_gender',
  'buyer_position', 'buyer_tax_code', 'buyer_phone', 'buyer_account', 'goods_desc', 'delivery_place', 'delivery_days', 'payment_days', 'warranty_months', 'warranty_subject',
  'vat_mode', 'vat_percent', 'paid_amount', 'notes'];

export async function listContracts({ search = '', status = '', customer_id = null, limit = 300 } = {}) {
  const s = `%${String(search || '').trim().toLowerCase()}%`;
  const cid = customer_id ? Number(customer_id) : 0;
  return (await all(`SELECT c.id, c.number, c.template_id, c.quote_id, c.customer_id, c.status, c.contract_date, c.buyer_name, c.buyer_representative, c.buyer_phone,
      c.total, c.paid_amount, c.vat_mode, c.created_at, c.updated_at, t.name AS template_name, t.code AS template_code, q.number AS quote_number
    FROM ${T.contracts} c LEFT JOIN ${T.contract_templates} t ON t.id = c.template_id LEFT JOIN ${T.quotes} q ON q.id = c.quote_id
    WHERE (LOWER(COALESCE(c.number,'')) LIKE ? OR LOWER(COALESCE(c.buyer_name,'')) LIKE ? OR LOWER(COALESCE(c.buyer_representative,'')) LIKE ?
           OR LOWER(COALESCE(c.buyer_tax_code,'')) LIKE ? OR LOWER(COALESCE(c.items,'')) LIKE ?)
      AND (? = '' OR c.status = ?) AND (? = 0 OR c.customer_id = ?)
    ORDER BY c.id DESC LIMIT ?`, [s, s, s, s, s, status || '', status || '', cid, cid, Number(limit)]))
    .map((r) => ({ ...r, status_label: CONTRACT_STATUS[r.status] || r.status }));
}
export async function getContract(idOrNumber) {
  const r = isId(idOrNumber) ? await get(`SELECT * FROM ${T.contracts} WHERE id = ?`, [Number(idOrNumber)]) : await get(`SELECT * FROM ${T.contracts} WHERE number = ?`, [String(idOrNumber)]);
  if (!r) throw new AppError('Không tìm thấy hợp đồng: ' + idOrNumber, 404);
  return parse(r);
}

async function build(data, base = {}) {
  const rec = { ...base };
  for (const f of FIELDS) if (data[f] !== undefined) rec[f] = clean(data[f]);
  const tpl = await getContractTemplate(data.template_id || data.template_code || base.template_id || null);
  const changedTpl = base.template_id && Number(base.template_id) !== tpl.id;
  rec.template_id = tpl.id;
  if (!data.vat_mode && (!rec.vat_mode || changedTpl)) rec.vat_mode = tpl.vat_mode || 'exclusive';
  if (rec.status && !CONTRACT_STATUS[rec.status]) throw new AppError('Trạng thái không hợp lệ: ' + Object.keys(CONTRACT_STATUS).join(', '));
  for (const f of ['delivery_days', 'payment_days', 'warranty_months']) if (rec[f] !== undefined && rec[f] !== null) rec[f] = Number(rec[f]) || 0;
  for (const f of ['vat_percent', 'paid_amount']) rec[f] = Number(rec[f]) || 0;
  if (data.items !== undefined) rec.items = (data.items || []).map(normItem).filter((x) => x.name);
  rec.items = rec.items || [];
  if (data.extra && typeof data.extra === 'object') rec.extra = { ...(base.extra || {}), ...data.extra };
  rec.extra = rec.extra || {};
  if (data.buyer_name !== undefined && data.buyer_short === undefined && !base.buyer_short) rec.buyer_short = buyerShort(rec.buyer_name);
  Object.assign(rec, computeTotals(rec.items, rec.vat_mode, rec.vat_percent));
  return { rec, tpl };
}
async function write(rec, id) {
  const cols = [...FIELDS, 'items', 'extra', 'subtotal', 'vat_amount', 'total'];
  const vals = cols.map((c) => (c === 'items' || c === 'extra' ? JSON.stringify(rec[c] || (c === 'items' ? [] : {})) : rec[c] ?? null));
  if (id) { await run(`UPDATE ${T.contracts} SET ${cols.map((c) => `${c} = ?`).join(', ')}, number = ?, updated_at = ? WHERE id = ?`, [...vals, rec.number, now(), id]); return id; }
  const ts = now();
  const r = await run(`INSERT INTO ${T.contracts} (number, created_at, updated_at, ${cols.join(', ')}) VALUES (?, ?, ?, ${cols.map(() => '?').join(', ')})`, [rec.number, ts, ts, ...vals]);
  return Number(r.id);
}

export async function createContract(data = {}) {
  const c = await createContractTx(data);
  try { await (await import('./handovers.js')).linkContractToHandovers(c); } catch (e) { console.error('Gắn HĐ vào biên bản bàn giao lỗi:', e.message); }
  return c;
}
async function createContractTx(data) {
  return tx(async () => {
    const base = { status: 'draft', contract_date: new Date().toLocaleDateString('sv-SE'), vat_percent: 8, delivery_days: 2, payment_days: 15, warranty_months: 24,
      goods_desc: 'thiết bị', warranty_subject: 'sản phẩm', buyer_gender: 'Ông', paid_amount: 0 };
    const { rec, tpl } = await build(data, base);
    rec.customer_id = await linkCustomer(rec);
    rec.number = clean(data.number) || await nextNumber(tpl, rec.buyer_short, rec.contract_date);
    if (await get(`SELECT id FROM ${T.contracts} WHERE number = ?`, [rec.number])) throw new AppError('Số hợp đồng đã tồn tại: ' + rec.number);
    return getContract(await write(rec));
  });
}
export async function updateContract(id, data = {}) {
  return tx(async () => {
    const old = await getContract(id);
    const { rec } = await build(data, old);
    if (data.customer_id !== undefined || data.buyer_name !== undefined) rec.customer_id = data.customer_id ? Number(data.customer_id) : await linkCustomer({ ...rec, customer_id: null });
    if (data.number !== undefined && clean(data.number) && clean(data.number) !== old.number) {
      if (await get(`SELECT id FROM ${T.contracts} WHERE number = ? AND id <> ?`, [clean(data.number), old.id])) throw new AppError('Số hợp đồng đã tồn tại: ' + data.number);
      rec.number = clean(data.number);
    } else rec.number = old.number;
    return getContract(await write(rec, old.id));
  });
}
export async function deleteContract(id) { await run(`DELETE FROM ${T.contracts} WHERE id = ?`, [Number(id)]); return { ok: true }; }

/** Tạo HĐ từ báo giá. Giá báo giá là giá CHƯA thuế: mẫu "giá đã gồm VAT" tự cộng VAT vào đơn giá (convert_vat=false để giữ nguyên). */
export async function contractFromQuote(quoteId, opts = {}) {
  const q = await getQuote(quoteId);
  const tpl = await getContractTemplate(opts.template_id || opts.template_code || null);
  const vat = opts.vat_percent ?? (Number(q.vat_percent) || 8);
  const k = tpl.vat_mode === 'inclusive' && opts.convert_vat !== false ? 1 + vat / 100 : 1;
  const items = (q.items || []).map((it) => ({
    name: it.code && !String(it.name).includes(it.code) ? `${it.name} (${it.code})` : it.name,
    unit: it.unit, qty: it.qty, unit_price: r0(it.unit_price * k), code: it.code, product_id: it.product_id,
  }));
  if (Number(q.discount) > 0) items.push({ name: 'Chiết khấu', unit: '', qty: 1, unit_price: -r0(q.discount * k) });
  const cust = q.customer_id ? await get(`SELECT * FROM ${T.customers} WHERE id = ?`, [q.customer_id]) : null;
  const company = q.customer_company || cust?.company;
  return createContract({
    template_id: tpl.id, quote_id: q.id, customer_id: q.customer_id || undefined,
    buyer_name: company || q.customer_name, buyer_representative: company ? q.customer_name : '',
    buyer_address: q.customer_address || cust?.address, buyer_phone: q.customer_phone || cust?.phone, buyer_tax_code: cust?.tax_code || '',
    vat_percent: vat, items, ...opts, template_code: undefined,
  });
}

// ---------- render ----------
async function loadAssets(S, html = '') {
  const names = new Set(['chu_ky', 'con_dau', ...[...String(html).matchAll(/assets\.([\w.-]+?)(?=\s*\}\})/g)].map((m) => m[1])]);
  const logo = S.company_logo || '';
  if (logo && !/^(data:|https?:)/.test(logo)) names.add(logo.replace(/^asset:/, ''));
  const rows = await all(`SELECT name, mime, data FROM ${T.assets} WHERE name IN (${[...names].map(() => '?').join(',')})`, [...names]);
  return Object.fromEntries(rows.map((r) => [r.name, `data:${r.mime};base64,${r.data}`]));
}
const contractOptions = (o = {}) => {
  const opt = { ...CONTRACT_DEFAULT_OPTIONS, ...o };
  for (const [k, v] of Object.entries(opt)) if (v === 'false') opt[k] = false; else if (v === 'true') opt[k] = true;
  return opt;
};
export async function contractView(c, settings, { options = {}, assets = {} } = {}) {
  const S = settings || await getSettings();
  const opt = contractOptions(options);
  let logo = S.company_logo || '';
  if (logo && !/^(data:|https?:)/.test(logo)) logo = assets[logo.replace(/^asset:/, '')] || '';
  const or = (v) => (v === undefined || v === null || String(v).trim() === '' ? DOTS : String(v));
  const d = c.contract_date ? new Date(String(c.contract_date).slice(0, 10) + 'T00:00:00') : null;
  const ok = d && !isNaN(d);
  const fm = (n) => fmtMoney(r0(n));
  const repFull = c.buyer_representative ? `${c.buyer_gender ? c.buyer_gender + ' ' : ''}${c.buyer_representative}` : '';
  const items = (c.items || []).map((it, i) => ({ ...it, index: i + 1, qty_fmt: fmtMoney(it.qty), unit_price_fmt: fm(it.unit_price), amount_fmt: fm(it.amount), description_html: nl2br(it.description), has_description: !!it.description }));
  const words = numberToVietnameseWords(c.total);
  return {
    seller: {
      // thông tin công ty lấy từ Cài đặt → Công ty (dùng chung với báo giá); hd_* là phần thêm riêng cho hợp đồng
      name: S.company_name, address: S.company_address, phone: S.company_phone, email: S.company_email, website: S.company_website,
      fax: S.hd_company_fax || '', tax_code: S.company_tax_code,
      signer_gender: S.hd_signer_gender || '', signer_name: S.signer_name || '', signer_name_upper: String(S.signer_name || '').toUpperCase(),
      signer_title: S.signer_title || '', signer_full: `${S.hd_signer_gender ? S.hd_signer_gender + ' ' : ''}${S.signer_name || ''}`,
      bank_account: S.hd_bank_account || '', bank_account_plain: String(S.hd_bank_account || '').replace(/\s+/g, ''), bank_short: S.hd_bank_short || '', bank_full: S.hd_bank_full || '',
      court: S.hd_court || 'Tòa án có thẩm quyền',
    },
    buyer: {
      name: or(c.buyer_name), address: or(c.buyer_address), representative: or(c.buyer_representative), rep_full: or(repFull),
      rep_upper: c.buyer_representative ? String(c.buyer_representative).toUpperCase() : '', position: or(c.buyer_position), position_raw: c.buyer_position || '',
      tax_code: or(c.buyer_tax_code), phone: or(c.buyer_phone), has_phone: !!c.buyer_phone, account: c.buyer_account || '', has_account: !!c.buyer_account,
    },
    contract: {
      number: or(c.number), day: ok ? pad2(d.getDate()) : DOTS, month: ok ? pad2(d.getMonth() + 1) : DOTS, year: ok ? d.getFullYear() : DOTS, date: ok ? fmtDate(c.contract_date) : '',
      goods_desc: c.goods_desc || 'thiết bị', delivery_place: or(c.delivery_place), has_delivery_place: !!c.delivery_place,
      delivery_days: pad2(c.delivery_days ?? 2), payment_days: c.payment_days ?? 15, warranty_months: c.warranty_months ?? 24, warranty_subject: c.warranty_subject || 'sản phẩm',
      status: CONTRACT_STATUS[c.status] || c.status, notes_html: nl2br(c.notes), has_notes: !!c.notes,
    },
    items, has_items: items.length > 0,
    vat_percent: Number(c.vat_percent) || 0, is_inclusive: c.vat_mode === 'inclusive', is_exclusive: c.vat_mode !== 'inclusive',
    subtotal: fm(c.subtotal), vat_amount: fm(c.vat_amount), total: fm(c.total), total_words: words, total_words_lower: words.charAt(0).toLowerCase() + words.slice(1),
    extra: c.extra || {}, dots: DOTS, settings: S, today: fmtDate(new Date().toISOString()),
    opt, logo, has_logo: !!logo, assets, extra_terms_html: nl2br(opt.extra_terms), footer_html: nl2br(opt.footer_text),
  };
}
async function renderContract(idOrContract, templateId, htmlOverride, optionsOverride) {
  const c = typeof idOrContract === 'object' ? idOrContract : await getContract(idOrContract);
  const tpl = await getContractTemplate(templateId || c.template_id);
  const html = htmlOverride || tpl.html;
  const options = { ...tpl.options, ...(optionsOverride || {}) };
  const S = await getSettings();
  const view = await contractView(c, S, { options, assets: await loadAssets(S, html) });
  return { html: Mustache.render(html, view), opt: view.opt, contract: c };
}
export async function renderContractHtml(idOrContract, templateId, htmlOverride, optionsOverride) {
  return (await renderContract(idOrContract, templateId, htmlOverride, optionsOverride)).html;
}
const fileBase = (c) => `HD_${String(c.number).replace(/[\\/:*?"<>|\s]+/g, '-')}`;
export async function exportContractPdf(id, templateId) {
  const c = await getContract(id);
  const r = await renderContract(c, templateId);
  const pdf = await htmlToPdf(r.html, { margin: { top: r.opt.margin_top, right: r.opt.margin_right, bottom: r.opt.margin_bottom, left: r.opt.margin_left } });
  const file = path.join(EXPORT_DIR, `${fileBase(c)}.pdf`);
  fs.writeFileSync(file, pdf);
  return { file, filename: path.basename(file), size: pdf.length, buffer: pdf, contract: c };
}
/** Word (.doc dạng HTML – mở/sửa được bằng Microsoft Word) */
export async function exportContractDoc(id, templateId) {
  const c = await getContract(id);
  const rr = await renderContract(c, templateId);
  let html = rr.html;
  const o = rr.opt;
  const wordCss = `<style>@page WordSection1 { size: 21cm 29.7cm; margin: ${o.margin_top} ${o.margin_right} ${o.margin_bottom} ${o.margin_left}; } div.WordSection1 { page: WordSection1; } body { padding: 0 !important; width: auto !important; }</style>`;
  html = html.replace(/<html[^>]*>/i, '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">')
    .replace(/<\/head>/i, `${wordCss}</head>`).replace(/<body([^>]*)>/i, '<body$1><div class="WordSection1">').replace(/<\/body>/i, '</div></body>');
  const buf = Buffer.from('﻿' + html, 'utf8');
  const file = path.join(EXPORT_DIR, `${fileBase(c)}.doc`);
  fs.writeFileSync(file, buf);
  return { file, filename: path.basename(file), size: buf.length, buffer: buf, contract: c };
}
export async function previewContractPng({ id, template_id, html, options } = {}) {
  const c = id ? await getContract(id) : await sampleContract(template_id);
  return htmlToPng(await renderContractHtml(c, template_id, html, options), true);
}
export async function sampleContract(templateId) {
  const tpl = await getContractTemplate(templateId || null);
  const items = [normItem({ name: 'Camera (KX-A2014N-VN), phụ kiện', unit: 'Bộ', qty: 60, unit_price: 550000 })];
  return {
    number: '0112/' + (tpl.number_kind || 'HĐKT') + '/VT-AB', template_id: tpl.id, status: 'draft', contract_date: new Date().toLocaleDateString('sv-SE'),
    buyer_name: 'CÔNG TY TNHH MẪU AN BÌNH', buyer_address: '123 Đường Mẫu, Phường Mẫu, TP. Hồ Chí Minh',
    buyer_representative: 'Nguyễn Văn A', buyer_gender: 'Ông', buyer_position: 'Giám đốc', buyer_tax_code: '0300000000', buyer_phone: '0900000000',
    goods_desc: 'thiết bị camera giám sát', delivery_place: 'Kho Bên B', delivery_days: 2, payment_days: 15, warranty_months: 24, warranty_subject: 'Camera (KX-A2014N-VN)',
    items, vat_mode: tpl.vat_mode, vat_percent: 8, ...computeTotals(items, tpl.vat_mode, 8), extra: {},
  };
}
export async function contractStats() {
  const r = await get(`SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN total ELSE 0 END),0) AS sum,
    COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN paid_amount ELSE 0 END),0) AS paid,
    COALESCE(SUM(CASE WHEN status IN ('signed','delivered') THEN 1 ELSE 0 END),0) AS open FROM ${T.contracts}`);
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)]));
}
