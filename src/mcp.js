// MCP tools – used by stdio (src/mcp-stdio.js) and Streamable HTTP (/mcp on the web server)
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import * as S from './services.js';
import * as C from './contracts.js';
import * as H from './handovers.js';
import * as W from './warranties.js';
import * as N from './distributors.js';
import { trackTool } from './audit.js';
import { DEFAULT_OPTIONS } from './render.js';
import { config, writeEnv, dbConfigFromEnv, maskUrl } from './config.js';
import { db, testConnection, copyData, switchDb, provisionDatabase, probeLocalDatabases } from './db.js';

export const TEMPLATE_REFERENCE = `
# Mẫu báo giá = HTML + CSS + cú pháp Mustache
Mẫu được render bằng Mustache rồi in ra PDF A4 bằng Chrome (hỗ trợ đầy đủ CSS: flex, grid, @page, font web, ảnh data URL).
{{x}} = chèn có escape · {{{x}}} = chèn HTML thô · {{#list}}…{{/list}} = lặp / điều kiện · {{^x}}…{{/x}} = khi rỗng/false.

## Biến
company.{name,address,phone,email,website,tax_code,logo,has_logo,bank_html,has_bank,signer_name,signer_title}
customer.{name,phone,email,company,address}
quote.{number,title,date,valid_until,validity_days,status,version,notes_html,has_notes,price_level_label}
quote.date_words ("Ngày 27 tháng 11 năm 2026")
items[] → {index,code,name,unit,size,qty,qty_fmt,unit_price_fmt,amount_fmt,is_free (đơn giá 0 = hàng tặng),description_html,has_description,specs_html,has_specs,image,has_image,extra.*,
           attrs[] {label,value,last} (trường mở rộng của SP có show_in_quote), has_attrs, all_attrs[] (mọi trường mở rộng có giá trị)}
subtotal, discount, has_discount, after_discount, vat_percent, vat_amount, has_vat, total, total_words (bằng chữ), currency
terms[] → {label,text_html,label_en,text_en_html}, has_terms, terms_raw.{payment_terms,delivery_terms,warranty_terms,other_terms}
extra.* (trường tuỳ chỉnh của báo giá), extra_list[] → {key,value}, has_extra
opt.* (tuỳ chọn định dạng: mặc định ← tuỳ chọn mẫu ← tuỳ chọn riêng của báo giá), intro_html, footer_html
assets.<tên> (ảnh đã tải lên, dạng data URL – dùng <img src="{{{assets.logo}}}">), today, settings.* (cài đặt công ty)

## Tuỳ chọn mặc định (opt)
${Object.entries(DEFAULT_OPTIONS).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n')}
Có thể thêm bất kỳ khoá mới nào vào options rồi dùng {{opt.khoa_moi}} trong mẫu.

## Logo / ảnh
upload_asset(name="logo", file_path|url|data_base64) → đặt cài đặt company_logo="logo" (hoặc opt.logo_asset), hoặc dùng {{{assets.logo}}} trực tiếp.
Mẫu mặc định tự hiện {{{assets.chu_ky}}} và {{{assets.con_dau}}} ở ô ký nếu có ảnh tên chu_ky / con_dau.

## Quy trình đề xuất khi tinh chỉnh
get_template → sửa html/options → preview_template (xem ảnh PNG) → lặp lại → save_template.
Chỉ đổi định dạng cho 1 báo giá: update_quote(template_options={...}) hoặc export_quote_pdf(options={...}).
`.trim();

const json = (o) => ({ content: [{ type: 'text', text: JSON.stringify(o, null, 2) }] });
const AUTHOR = 'AI (MCP)';
const itemSchema = z.object({
  product_id: z.number().optional().describe('id sản phẩm trong danh mục'),
  code: z.string().optional().describe('mã SKU (thay cho product_id)'),
  name: z.string().optional().describe('tên hạng mục (bắt buộc với hạng mục tự nhập)'),
  description: z.string().optional(),
  unit: z.string().optional(),
  size: z.string().optional().describe('kích thước, vd "3.2 × 2.5 m"'),
  qty: z.number().optional(),
  unit_price: z.number().optional().describe('bỏ trống = lấy theo mức giá của báo giá'),
  price_level: z.number().int().min(1).max(3).optional(),
  include_specs: z.boolean().optional().describe('kèm thông tin kỹ thuật của sản phẩm'),
  include_image: z.boolean().optional().describe('kèm ảnh sản phẩm'),
  specs: z.string().optional(), image: z.string().optional(),
  extra: z.record(z.string(), z.any()).optional().describe('trường tuỳ chỉnh của dòng, dùng {{extra.x}} trong mẫu'),
}).passthrough();
const STATUS = z.enum(['draft', 'sent', 'accepted', 'rejected']).describe('draft=Nháp, sent=Đã gửi, accepted=Khách đồng ý, rejected=Từ chối');
const quoteFields = {
  customer_id: z.number().optional().describe('id khách có sẵn; hoặc truyền customer_name/phone để tự tìm hoặc tạo khách'),
  customer_name: z.string().optional(), customer_phone: z.string().optional(), customer_email: z.string().optional(),
  customer_company: z.string().optional(), customer_address: z.string().optional(),
  title: z.string().optional(),
  price_level: z.number().int().min(1).max(3).optional().describe('mức giá 1/2/3 áp cho sản phẩm'),
  items: z.array(itemSchema).optional().describe('danh sách hạng mục (thay toàn bộ khi cập nhật)'),
  discount: z.number().optional().describe('chiết khấu (số tiền)'),
  vat_percent: z.number().optional(), validity_days: z.number().int().optional(),
  template_id: z.number().optional(), terms_set_id: z.number().optional().describe('áp bộ điều khoản mẫu'),
  terms: z.object({ payment_terms: z.string().optional(), delivery_terms: z.string().optional(), warranty_terms: z.string().optional(), other_terms: z.string().optional() }).optional(),
  quote_type: z.string().optional().describe('mã loại báo giá (xem list_quote_types) – quyết định tiền tố số, mẫu & điều khoản mặc định'),
  language: z.enum(['vi', 'en']).optional().describe('ngôn ngữ báo giá (bằng chữ, nhãn)'),
  notes: z.string().optional(), status: STATUS.optional(), quote_date: z.string().optional().describe('YYYY-MM-DD'),
  extra: z.record(z.string(), z.any()).optional().describe('trường tuỳ chỉnh {{extra.*}}'),
  template_options: z.record(z.string(), z.any()).optional().describe('ghi đè tuỳ chọn định dạng riêng cho báo giá này'),
  change_note: z.string().optional().describe('ghi chú lý do thay đổi (lưu vào lịch sử)'),
};

export function buildMcpServer({ baseUrl = '' } = {}) {
  const s = new McpServer({ name: 'quote-manager', version: '1.1.0' }, { instructions:
    'Quản lý báo giá: khách hàng, sản phẩm (3 mức giá), báo giá có lịch sử phiên bản, mẫu báo giá HTML tuỳ biến, bộ điều khoản, ảnh (logo/con dấu), xuất PDF. ' +
    'Hợp đồng mua bán (HĐMB): list_contract_templates → create_contract / create_contract_from_quote → export_contract (pdf|doc); trạng thái draft/signed/delivered/paid/cancelled. ' +
    'Biên bản bàn giao (BBBG): báo giá chuyển sang accepted sẽ TỰ tạo biên bản lưu kèm; list_handovers / update_handover / attach_handover_file (file đã ký) / export_handover. ' +
    'Bảo hành: list_warranties / create_warranty / warranty_step (gửi NPP, NPP trả, trả khách) / update_warranty. ' +
    'Đọc get_guide trước khi tinh chỉnh mẫu.Trạng thái: draft/sent/accepted/rejected. Mọi thay đổi báo giá được lưu thành phiên bản. ' +
    'KHI BẮT ĐẦU làm việc với người dùng (hoặc khi họ nói "cài đặt / thiết lập"), gọi get_setup_status; nếu setup_complete=false thì TỰ dẫn dắt ' +
    'người dùng hoàn tất từng bước bằng lời thường (họ không phải người kỹ thuật): hỏi thông tin công ty rồi update_settings; xin logo rồi upload_asset(set_as_logo); ' +
    'CSDL: mặc định SQLite đã chạy sẵn – chỉ đổi khi người dùng có/ muốn dùng PostgreSQL hoặc MySQL (khi đó provision_database hoặc configure_database, ' +
    'có chép dữ liệu, chuyển ngay không cần khởi động lại); cuối cùng mark_setup_done. Không bao giờ hiện mật khẩu đầy đủ trong câu trả lời.' });
  const t = (name, description, inputSchema, fn) => s.registerTool(name, { description, inputSchema }, async (args) => {
    try { return await trackTool(name, args || {}, () => fn(args || {})); } catch (e) { return { isError: true, content: [{ type: 'text', text: 'Lỗi: ' + e.message }] }; }
  });

  t('get_guide', 'Hướng dẫn: biến của mẫu báo giá, tuỳ chọn định dạng, cách chèn logo/ảnh, quy trình tinh chỉnh', {}, async () => ({ content: [{ type: 'text', text: TEMPLATE_REFERENCE }] }));
  t('get_settings', 'Xem cài đặt công ty (tên, địa chỉ, logo, ngân hàng, người ký, nhãn 3 mức giá, tiền tố số báo giá, VAT mặc định)', {}, async () => json(await S.getSettings()));
  t('update_settings', 'Cập nhật cài đặt (chỉ các khoá truyền vào). company_logo = tên ảnh đã upload hoặc URL', { values: z.record(z.string(), z.any()) }, async ({ values }) => json(await S.saveSettings(values)));

  t('list_quote_types', 'Các loại báo giá (code, tên, tiền tố số, mẫu & bộ điều khoản mặc định)', {}, async () => json(await S.quoteTypes()));
  t('save_quote_types', 'Ghi đè danh sách loại báo giá', { types: z.array(z.object({ code: z.string(), name: z.string(), name_en: z.string().optional(), prefix: z.string().optional(), template_id: z.number().nullable().optional(), terms_set_id: z.number().nullable().optional() })) },
    async ({ types }) => { await S.saveSettings({ quote_types: JSON.stringify(types) }); return json(await S.quoteTypes()); });

  // customers
  t('list_customers', 'Tìm khách hàng theo mã (KH-0001) / tên / SĐT / email / công ty / mã cũ, không cần gõ dấu', { search: z.string().optional(), limit: z.number().optional() }, async (a) => json(await S.listCustomers(a)));
  t('get_customer', 'Chi tiết khách + lịch sử các báo giá của khách', { id: z.number() }, async ({ id }) => json(await S.getCustomer(id)));
  t('save_customer', 'Tạo mới (không có id) hoặc cập nhật khách hàng', {
    id: z.number().optional(), name: z.string().optional(), phone: z.string().optional(), email: z.string().optional(), company: z.string().optional(),
    address: z.string().optional(), tax_code: z.string().optional(), notes: z.string().optional(), extra: z.record(z.string(), z.any()).optional(),
  }, async (a) => json(await S.saveCustomer(a)));
  t('delete_customer', 'Xoá khách hàng (báo giá cũ vẫn giữ)', { id: z.number() }, async ({ id }) => json(await S.deleteCustomer(id)));

  // products
  const prodFields = {
    id: z.number().optional(), code: z.string().optional().describe('mã SKU – trùng mã sẽ cập nhật'), name: z.string().optional(), category: z.string().optional(), unit: z.string().optional(),
    price1: z.number().optional(), price2: z.number().optional(), price3: z.number().optional(),
    quote_info: z.string().optional().describe('mô tả đưa vào báo giá'), tech_specs: z.string().optional().describe('thông tin kỹ thuật'),
    image_url: z.string().optional(), active: z.boolean().optional(),
    extra: z.record(z.string(), z.any()).optional().describe('thông tin mở rộng {key: giá trị} – key theo list_product_fields hoặc tự do; gộp với dữ liệu cũ, giá trị rỗng/null = xoá'),
    replace_extra: z.boolean().optional().describe('true = thay toàn bộ extra thay vì gộp'),
  };
  t('list_product_fields', 'Các trường thông tin mở rộng của sản phẩm (key, nhãn vi/en, kiểu, có in vào báo giá / hiện ở danh sách)', {}, async () => json(await S.productFields()));
  t('save_product_fields', 'Ghi đè danh sách trường mở rộng. type: text|textarea|number|select|url; options: các lựa chọn cách nhau bởi dấu phẩy (cho select)', {
    fields: z.array(z.object({ key: z.string(), label: z.string(), label_en: z.string().optional(), type: z.enum(['text', 'textarea', 'number', 'select', 'url']).optional(),
      options: z.string().optional(), show_in_quote: z.boolean().optional(), show_in_list: z.boolean().optional() })),
  }, async ({ fields }) => json(await S.saveProductFields(fields)));
  t('list_products', 'Tìm sản phẩm theo tên / SKU / danh mục', { search: z.string().optional(), category: z.string().optional(), include_inactive: z.boolean().optional(), limit: z.number().optional() }, async (a) => json(await S.listProducts(a)));
  t('get_product', 'Chi tiết sản phẩm theo id hoặc mã', { id_or_code: z.string() }, async ({ id_or_code }) => json(await S.getProduct(id_or_code)));
  t('save_product', 'Tạo / cập nhật một sản phẩm (3 mức giá price1..3)', prodFields, async (a) => json(await S.saveProduct(a)));
  t('save_products', 'Nhập hàng loạt sản phẩm (trùng code thì cập nhật)', { products: z.array(z.object(prodFields)) }, async ({ products }) => {
    const out = []; for (const p of products) { try { out.push({ ok: true, id: (await S.saveProduct(p)).id, code: p.code }); } catch (e) { out.push({ ok: false, code: p.code, name: p.name, error: e.message }); } }
    return json(out);
  });
  t('delete_product', 'Xoá sản phẩm', { id: z.number() }, async ({ id }) => json(await S.deleteProduct(id)));

  // quotes
  t('list_quotes', 'Danh sách báo giá (lọc theo từ khoá, trạng thái, khách)', { search: z.string().optional(), status: STATUS.optional(), quote_type: z.string().optional(), customer_id: z.number().optional(), limit: z.number().optional() }, async (a) => json(await S.listQuotes(a)));
  t('get_quote', 'Chi tiết báo giá theo id hoặc số báo giá', { id_or_number: z.string() }, async ({ id_or_number }) => json(await S.getQuote(id_or_number)));
  t('create_quote', 'Tạo báo giá mới. Hạng mục theo product_id/code tự lấy tên, ĐVT, mô tả, đơn giá theo mức giá.', quoteFields, async (a) => json(await S.createQuote(a, AUTHOR)));
  t('update_quote', 'Cập nhật báo giá (chỉ trường truyền vào; items thay toàn bộ). Tự lưu phiên bản + tóm tắt thay đổi.', { id: z.number(), ...quoteFields }, async ({ id, ...a }) => json(await S.updateQuote(id, a, AUTHOR)));
  t('set_quote_status', 'Đổi trạng thái: draft=Nháp, sent=Đã gửi, accepted=Khách đồng ý, rejected=Từ chối', { id: z.number(), status: STATUS, change_note: z.string().optional() }, async ({ id, status, change_note }) => json(await S.updateQuote(id, { status, change_note }, AUTHOR)));
  t('duplicate_quote', 'Nhân bản báo giá thành báo giá mới', { id: z.number() }, async ({ id }) => json(await S.duplicateQuote(id, AUTHOR)));
  t('delete_quote', 'Xoá báo giá và lịch sử của nó', { id: z.number() }, async ({ id }) => json(await S.deleteQuote(id)));
  t('get_quote_history', 'Lịch sử thay đổi (các phiên bản) của báo giá', { id: z.number() }, async ({ id }) => json(await S.quoteHistory(id)));
  t('get_quote_revision', 'Nội dung đầy đủ của một phiên bản', { revision_id: z.number() }, async ({ revision_id }) => json(await S.getRevision(revision_id)));
  t('restore_quote_revision', 'Khôi phục báo giá về một phiên bản cũ (tạo phiên bản mới)', { id: z.number(), revision_id: z.number() }, async ({ id, revision_id }) => json(await S.restoreRevision(id, revision_id, AUTHOR)));

  // export
  t('export_quote_pdf', 'Xuất báo giá ra PDF. Trả đường dẫn file trên máy chủ + link tải; include_file=true để nhận luôn nội dung PDF.', {
    id: z.number(), template_id: z.number().optional().describe('dùng mẫu khác mẫu đã chọn'),
    options: z.record(z.string(), z.any()).optional().describe('ghi đè tuỳ chọn định dạng chỉ cho lần xuất này'),
    include_file: z.boolean().optional(),
  }, async ({ id, template_id, options, include_file }) => {
    const r = await S.exportQuotePdf(id, template_id, options);
    const info = { file: r.file, filename: r.filename, size: r.size, number: r.quote.number, version: r.quote.version, total: r.quote.total, download_url: baseUrl ? `${baseUrl}/api/quotes/${id}/pdf` : undefined };
    const content = [{ type: 'text', text: JSON.stringify(info, null, 2) }];
    if (include_file) content.push({ type: 'resource', resource: { uri: `file:///${r.file.replace(/\\/g, '/')}`, mimeType: 'application/pdf', blob: r.buffer.toString('base64') } });
    return { content };
  });
  t('render_quote_html', 'Lấy HTML đã render của báo giá (để AI đọc / xử lý tiếp)', { id: z.number(), template_id: z.number().optional(), options: z.record(z.string(), z.any()).optional() },
    async ({ id, template_id, options }) => ({ content: [{ type: 'text', text: await S.renderQuoteHtml(id, template_id, options) }] }));

  // templates
  t('list_templates', 'Danh sách mẫu báo giá', {}, async () => json(await S.listTemplates()));
  t('get_template', 'Lấy HTML + tuỳ chọn của mẫu', { id: z.number() }, async ({ id }) => json(await S.getTemplate(id)));
  t('save_template', 'Tạo (không id) / sửa mẫu báo giá: html (Mustache), options (màu, cột, chữ…), is_default. Đọc get_guide để biết biến.', {
    id: z.number().optional(), name: z.string().optional(), description: z.string().optional(), html: z.string().optional(),
    options: z.record(z.string(), z.any()).optional(), merge_options: z.boolean().optional().describe('mặc định true: gộp với tuỳ chọn cũ; false: thay toàn bộ'),
    is_default: z.boolean().optional(),
  }, async (a) => { const r = await S.saveTemplate(a); return json({ ...r, html: `(${r.html.length} ký tự)` }); });
  t('delete_template', 'Xoá mẫu', { id: z.number() }, async ({ id }) => json(await S.deleteTemplate(id)));
  t('preview_template', 'Xem trước mẫu thành ảnh PNG (trang A4) – dùng HTML/options chưa lưu hoặc mẫu có sẵn, với dữ liệu một báo giá hoặc dữ liệu mẫu.', {
    template_id: z.number().optional(), html: z.string().optional(), options: z.record(z.string(), z.any()).optional(),
    quote_id: z.number().optional(), full_page: z.boolean().optional(),
  }, async (a) => {
    const png = await S.previewPng(a);
    return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }] };
  });

  // terms
  t('list_terms_sets', 'Danh sách bộ điều khoản mẫu (hiệu lực, thanh toán, giao hàng, bảo hành, khác)', {}, async () => json(await S.listTermsSets()));
  t('save_terms_set', 'Tạo / sửa bộ điều khoản', {
    id: z.number().optional(), name: z.string().optional(), validity_days: z.number().int().optional(), payment_terms: z.string().optional(),
    delivery_terms: z.string().optional(), warranty_terms: z.string().optional(), other_terms: z.string().optional(), is_default: z.boolean().optional(),
  }, async (a) => json(await S.saveTermsSet(a)));
  t('delete_terms_set', 'Xoá bộ điều khoản', { id: z.number() }, async ({ id }) => json(await S.deleteTermsSet(id)));

  // assets
  t('list_assets', 'Danh sách ảnh (logo, con dấu, chữ ký, ảnh minh hoạ) dùng trong mẫu', {}, async () => json(await S.listAssets()));
  t('upload_asset', 'Tải ảnh lên (logo, con_dau, chu_ky…) từ file_path trên máy chủ, url hoặc base64. Dùng trong mẫu: <img src="{{{assets.TEN}}}">', {
    name: z.string(), file_path: z.string().optional(), url: z.string().optional(), data_base64: z.string().optional(), data_url: z.string().optional(), mime: z.string().optional(),
    set_as_logo: z.boolean().optional().describe('đặt làm logo công ty'),
  }, async ({ set_as_logo, ...a }) => { const r = await S.saveAsset(a); if (set_as_logo) await S.saveSettings({ company_logo: r.name }); return json({ ...r, set_as_logo: !!set_as_logo }); });
  t('delete_asset', 'Xoá ảnh', { name: z.string() }, async ({ name }) => json(await S.deleteAsset(name)));

  // deployment / database
  t('get_deploy_info', 'Thông tin triển khai: CSDL đang dùng, tiền tố bảng, ghi chú triển khai, cổng, URL', {}, async () => json({
    database: db.describe, client: config.db.client, table_prefix: config.db.prefix, schema: config.db.schema,
    port: config.port, public_url: config.publicUrl, auth: { app_password: !!config.appPassword, api_token: !!config.apiToken },
    deploy_notes: (await S.getSettings()).deploy_notes || '',
  }));
  t('test_database_connection', 'Kiểm tra kết nối tới CSDL của khách (postgres / mysql / sqlite) trước khi chuyển: liệt kê bảng, báo trùng tên', {
    client: z.enum(['sqlite', 'postgres', 'mysql']), url: z.string().optional().describe('vd postgres://user:pass@host:5432/db hoặc mysql://user:pass@host:3306/db'),
    sqlite_file: z.string().optional(), table_prefix: z.string().optional(), schema: z.string().optional(), ssl: z.boolean().optional(),
  }, async (a) => json(await testConnection(dbConfigFromEnv({ DB_CLIENT: a.client, DATABASE_URL: a.url, SQLITE_FILE: a.sqlite_file, DB_TABLE_PREFIX: a.table_prefix ?? '', DB_SCHEMA: a.schema, DB_SSL: a.ssl ? 'true' : '' }))));
  t('get_setup_status', 'Trạng thái thiết lập ban đầu: CSDL đang dùng, CSDL có sẵn trên máy, thông tin công ty, logo, sản phẩm, ghi chú triển khai… và các bước còn thiếu. Gọi khi bắt đầu.', {}, async () => {
    const st = await S.getSettings();
    const stats = await S.stats();
    const assets = await S.listAssets();
    const local = await probeLocalDatabases();
    const steps = [
      { step: 'database', done: true, info: `Đang dùng ${db.describe}. SQLite chạy sẵn, không cần cài. Chỉ đổi nếu người dùng muốn dùng PostgreSQL/MySQL (máy chủ chung, nhiều máy truy cập).` },
      { step: 'company_info', done: !!st.company_name && st.company_name !== 'CÔNG TY CỦA BẠN' && !!st.company_phone, info: 'Tên, địa chỉ, điện thoại, email, MST, tài khoản ngân hàng, người ký → update_settings' },
      { step: 'logo', done: !!st.company_logo, info: 'upload_asset(name="logo", file_path|url, set_as_logo=true). Tuỳ chọn: con_dau, chu_ky' },
      { step: 'price_levels', done: true, info: `Tên 3 mức giá: ${st.price_label_1} / ${st.price_label_2} / ${st.price_label_3} (đổi bằng update_settings price_label_1..3)` },
      { step: 'products', done: stats.products > 0, info: `${stats.products} sản phẩm. Nhập bằng save_products (có thể đọc từ file Excel/CSV/báo giá cũ người dùng gửi)` },
      { step: 'quote_types_terms', done: true, info: 'Loại báo giá và bộ điều khoản đã có mẫu sẵn – hỏi người dùng có muốn chỉnh không' },
    ];
    return json({
      setup_complete: st.setup_done === '1' || steps.every((x) => x.done),
      setup_marked_done: st.setup_done === '1',
      steps, local_database_servers: local,
      web_ui: config.publicUrl || `http://localhost:${config.port}`,
      deploy_notes: st.deploy_notes || '',
    });
  });
  t('mark_setup_done', 'Đánh dấu đã hoàn tất thiết lập ban đầu (ghi chú tuỳ chọn vào ghi chú triển khai)', { note: z.string().optional() }, async ({ note }) => {
    const st = await S.getSettings();
    await S.saveSettings({ setup_done: '1', ...(note ? { deploy_notes: [st.deploy_notes, `[${new Date().toISOString().slice(0, 10)}] ${note}`].filter(Boolean).join('\n') } : {}) });
    return json({ ok: true });
  });
  t('provision_database', 'Tạo database (và tài khoản riêng cho ứng dụng) trên máy chủ PostgreSQL/MySQL bằng tài khoản quản trị, rồi chuyển ứng dụng sang dùng nó NGAY (chép dữ liệu hiện có). Dùng lại nếu đã tồn tại.', {
    client: z.enum(['postgres', 'mysql']),
    admin_url: z.string().describe('tài khoản quản trị, vd postgres://postgres:matkhau@localhost:5432/postgres hoặc mysql://root:matkhau@localhost:3306'),
    database: z.string().optional().describe('tên database, mặc định quote_manager'),
    app_user: z.string().optional().describe('tạo tài khoản riêng cho app (khuyên dùng), vd quote_app'),
    app_password: z.string().optional().describe('bỏ trống = tự sinh mật khẩu mạnh'),
    ssl: z.boolean().optional(), copy_data: z.boolean().optional().describe('mặc định true'), apply: z.boolean().optional().describe('mặc định true: chuyển ngay'),
  }, async (a) => {
    const r = await provisionDatabase(a);
    const target = dbConfigFromEnv({ DB_CLIENT: a.client, DATABASE_URL: r.url, DB_SSL: a.ssl ? 'true' : '' });
    const test = await testConnection(target);
    let copied = null, switched = null;
    if (a.apply !== false) {
      if (a.copy_data !== false) copied = await copyData(config.db, target, { log: () => {} });
      writeEnv({ DB_CLIENT: a.client, DATABASE_URL: r.url, SQLITE_FILE: null, DB_TABLE_PREFIX: null, DB_SCHEMA: null, DB_SSL: a.ssl ? 'true' : null });
      switched = await switchDb(target);
    }
    return json({ steps: r.steps, app_url: maskUrl(r.url), password_generated: r.generated_password, password_saved_in: '.env (DATABASE_URL)', test: { ok: test.ok }, copied, switched,
      note: 'Web và MCP đều đã dùng CSDL mới, không cần khởi động lại.' });
  });
  t('configure_database', 'Chuyển ứng dụng sang CSDL khác NGAY (không cần khởi động lại web/MCP) và lưu vào .env. copy_data=true: chép toàn bộ dữ liệu hiện tại sang CSDL mới (ghi đè bảng của app ở đích). Dùng khi đã có sẵn chuỗi kết nối; nếu cần tạo database thì dùng provision_database.', {
    client: z.enum(['sqlite', 'postgres', 'mysql']), url: z.string().optional(), sqlite_file: z.string().optional(),
    table_prefix: z.string().optional(), schema: z.string().optional(), ssl: z.boolean().optional(), copy_data: z.boolean().optional(),
  }, async (a) => {
    const env = { DB_CLIENT: a.client, DATABASE_URL: a.url || '', SQLITE_FILE: a.sqlite_file || '', DB_TABLE_PREFIX: a.table_prefix ?? '', DB_SCHEMA: a.schema || '', DB_SSL: a.ssl ? 'true' : '' };
    const target = dbConfigFromEnv(env);
    const test = await testConnection(target);
    let copied = null;
    if (a.copy_data) copied = await copyData(config.db, target, { log: () => {} });
    writeEnv(Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v === '' ? null : v])));
    const switched = await switchDb(target);
    return json({ saved_to_env: true, target: { client: target.client, url: maskUrl(target.url), prefix: target.prefix, schema: target.schema }, test, copied, switched,
      note: 'Đã chuyển ngay; web server tự chuyển theo trong vài giây.' });
  });

  // ---- prompts (menu "+" / "/" in Claude Desktop) ----
  s.registerPrompt('thiet-lap-ban-dau', { title: 'Thiết lập ban đầu Quote Manager', description: 'Claude hướng dẫn cài đặt: công ty, logo, CSDL, sản phẩm' },
    () => ({ messages: [{ role: 'user', content: { type: 'text', text:
      'Hãy giúp tôi thiết lập Quote Manager từ đầu. Gọi get_setup_status, rồi hỏi tôi từng bước những gì còn thiếu bằng lời dễ hiểu (tôi không rành kỹ thuật). ' +
      'Về cơ sở dữ liệu: nếu tôi không có yêu cầu gì thì giữ SQLite; nếu tôi có PostgreSQL/MySQL thì tự tạo và chuyển giúp tôi. Xong thì tóm tắt và mark_setup_done.' } }] }));
  s.registerPrompt('tao-bao-gia', { title: 'Tạo báo giá nhanh', description: 'Mô tả nhu cầu khách, Claude tạo báo giá và xuất PDF', argsSchema: { yeu_cau: z.string().describe('khách, sản phẩm, số lượng…') } },
    ({ yeu_cau }) => ({ messages: [{ role: 'user', content: { type: 'text', text:
      `Tạo báo giá theo yêu cầu sau, tìm sản phẩm trong danh mục (list_products), hỏi lại nếu thiếu thông tin quan trọng, rồi xuất PDF: ${yeu_cau}` } }] }));

  // ---- Hợp đồng mua bán (HĐMB) ----
  const C_STATUS = z.enum(['draft', 'signed', 'delivered', 'paid', 'cancelled']).describe('draft=Nháp, signed=Đã ký, delivered=Đã giao hàng, paid=Đã thanh toán, cancelled=Đã huỷ');
  const cItem = z.object({ name: z.string(), unit: z.string().optional(), qty: z.number().optional(), unit_price: z.number().optional().describe('đơn giá; mẫu 2 (vat_mode=inclusive) là giá ĐÃ gồm VAT'), description: z.string().optional(), code: z.string().optional() }).passthrough();
  const contractFields = {
    template_id: z.number().optional(), template_code: z.string().optional().describe('mau1 = HĐ mua bán (DataPower Bên A, VAT tách riêng) · mau2 = HĐ kinh tế (khách Bên A, giá đã gồm VAT). Xem list_contract_templates'),
    number: z.string().optional().describe('bỏ trống = tự đánh số dạng DDMM/HĐKT/VT-<viết tắt bên mua>'),
    contract_date: z.string().optional().describe('YYYY-MM-DD, mặc định hôm nay'), status: C_STATUS.optional(),
    customer_id: z.number().optional(), quote_id: z.number().optional(),
    buyer_name: z.string().optional().describe('tên bên mua (công ty hoặc cá nhân, viết HOA như mẫu)'), buyer_short: z.string().optional().describe('viết tắt bên mua cho số HĐ, vd TS'),
    buyer_address: z.string().optional(), buyer_representative: z.string().optional().describe('người đại diện, vd Nguyễn Văn A'), buyer_gender: z.enum(['Ông', 'Bà', '']).optional(),
    buyer_position: z.string().optional(), buyer_tax_code: z.string().optional(), buyer_phone: z.string().optional(), buyer_account: z.string().optional().describe('STK / ngân hàng bên mua (nếu có)'),
    goods_desc: z.string().optional().describe('loại hàng hoá trong Điều I, vd "thiết bị camera giám sát"'), delivery_place: z.string().optional().describe('địa điểm giao hàng (mẫu 1)'),
    delivery_days: z.number().optional().describe('số ngày làm việc giao hàng (mặc định 2)'), payment_days: z.number().optional().describe('thanh toán trong N ngày (mặc định 15)'),
    warranty_months: z.number().optional().describe('bảo hành (tháng, mặc định 24)'), warranty_subject: z.string().optional().describe('đối tượng bảo hành, vd "Camera (KX-A2014N-VN)"'),
    items: z.array(cItem).optional().describe('hàng hoá (thay toàn bộ khi cập nhật)'), vat_mode: z.enum(['exclusive', 'inclusive']).optional(), vat_percent: z.number().optional().describe('mặc định 8'),
    paid_amount: z.number().optional().describe('số tiền khách đã thanh toán'), notes: z.string().optional().describe('ghi chú nội bộ (không in ra HĐ)'),
  };
  t('list_contract_templates', 'Danh sách mẫu hợp đồng mua bán (mau1, mau2…) và cách tính VAT của từng mẫu', {}, async () => json(await C.listContractTemplates()));
  t('get_contract_template', 'Lấy HTML (Mustache) của mẫu hợp đồng để xem/sửa', { id_or_code: z.string() }, async ({ id_or_code }) => json(await C.getContractTemplate(id_or_code)));
  t('get_contract_guide', 'Hướng dẫn mẫu hợp đồng: toàn bộ biến (seller/buyer/contract/items…), tuỳ chọn định dạng opt.* và giá trị mặc định', {}, async () => ({ content: [{ type: 'text', text: C.CONTRACT_TEMPLATE_REFERENCE }] }));
  t('save_contract_template', 'Tạo (không id) / sửa mẫu hợp đồng: html (Mustache), options (font, cỡ chữ, lề, tiêu đề, logo, chữ ký/con dấu, điều khoản thêm… – gộp với cũ). Đọc get_contract_guide để biết biến.', {
    id: z.number().optional(), code: z.string().optional(), name: z.string().optional(), html: z.string().optional(), vat_mode: z.enum(['exclusive', 'inclusive']).optional(),
    options: z.record(z.string(), z.any()).optional().describe('tuỳ chọn định dạng {{opt.*}}, vd {"title_text":"HỢP ĐỒNG MUA BÁN","font_size":"12pt","show_stamp":true}'),
    replace_options: z.boolean().optional(),
    number_kind: z.string().optional().describe('phần giữa của số HĐ, vd HĐKT / HĐMB'), description: z.string().optional(), is_default: z.boolean().optional(),
  }, async (a) => json(await C.saveContractTemplate(a)));
  t('list_contracts', 'Tìm hợp đồng mua bán theo số HĐ / bên mua / MST / hàng hoá, lọc trạng thái', { search: z.string().optional(), status: C_STATUS.optional(), customer_id: z.number().optional(), limit: z.number().optional() },
    async (a) => json(await C.listContracts(a)));
  t('get_contract', 'Chi tiết hợp đồng theo id hoặc số HĐ', { id_or_number: z.string() }, async ({ id_or_number }) => json(await C.getContract(id_or_number)));
  t('create_contract', 'Tạo hợp đồng mua bán mới theo mẫu (tự đánh số, tự tính tổng + bằng chữ, tự gắn/tạo khách hàng). Hỏi người dùng nếu thiếu thông tin bên mua.', contractFields,
    async (a) => json(await C.createContract(a)));
  t('create_contract_from_quote', 'Tạo hợp đồng từ một báo giá có sẵn (lấy khách + hàng hoá). Mẫu giá đã gồm VAT sẽ tự cộng VAT vào đơn giá (convert_vat=false để giữ nguyên).', {
    quote_id: z.number(), template_code: z.string().optional(), template_id: z.number().optional(), convert_vat: z.boolean().optional(), vat_percent: z.number().optional(),
    contract_date: z.string().optional(), goods_desc: z.string().optional(), delivery_place: z.string().optional(), warranty_subject: z.string().optional(),
    buyer_representative: z.string().optional(), buyer_position: z.string().optional(), buyer_tax_code: z.string().optional(),
  }, async ({ quote_id, ...o }) => json(await C.contractFromQuote(quote_id, o)));
  t('update_contract', 'Cập nhật hợp đồng (chỉ trường truyền vào; items thay toàn bộ). Dùng để đổi trạng thái, ghi số tiền đã thanh toán…', { id: z.number(), ...contractFields },
    async ({ id, ...a }) => json(await C.updateContract(id, a)));
  t('delete_contract', 'Xoá hợp đồng', { id: z.number() }, async ({ id }) => json(await C.deleteContract(id)));
  t('export_contract', 'Xuất hợp đồng ra PDF (mặc định) hoặc Word (.doc, sửa được bằng Word). Trả đường dẫn file + link tải.', {
    id: z.number(), format: z.enum(['pdf', 'doc']).optional(), template_id: z.number().optional(), include_file: z.boolean().optional(),
  }, async ({ id, format = 'pdf', template_id, include_file }) => {
    const r = format === 'doc' ? await C.exportContractDoc(id, template_id) : await C.exportContractPdf(id, template_id);
    const info = { file: r.file, filename: r.filename, size: r.size, number: r.contract.number, total: r.contract.total, download_url: baseUrl ? `${baseUrl}/api/contracts/${id}/${format}` : undefined };
    const content = [{ type: 'text', text: JSON.stringify(info, null, 2) }];
    if (include_file) content.push({ type: 'resource', resource: { uri: `file:///${r.file.replace(/\\/g, '/')}`, mimeType: format === 'doc' ? 'application/msword' : 'application/pdf', blob: r.buffer.toString('base64') } });
    return { content };
  });
  t('preview_contract', 'Xem trước hợp đồng (hoặc mẫu HĐ với dữ liệu mẫu) thành ảnh PNG; html/options chưa lưu để thử', { id: z.number().optional(), template_id: z.number().optional(), html: z.string().optional(), options: z.record(z.string(), z.any()).optional() },
    async (a) => ({ content: [{ type: 'image', data: (await C.previewContractPng(a)).toString('base64'), mimeType: 'image/png' }] }));

  // ---- Biên bản bàn giao ----
  const hoItem = z.object({ name: z.string(), unit: z.string().optional(), qty: z.number().optional(), note: z.string().optional() });
  const hoFields = {
    number: z.string().optional(), quote_id: z.number().optional(), contract_id: z.number().optional(), customer_id: z.number().optional(),
    status: z.enum(['pending', 'delivered', 'signed']).optional(), handover_date: z.string().optional().describe('YYYY-MM-DD'),
    ref_text: z.string().optional().describe('vd "báo giá số BG-2026-0001" / "hợp đồng số 0112/HĐKT/VT-AB" (in sau "V/v bàn giao thiết bị cung cấp theo")'),
    place: z.string().optional(), receiver_name: z.string().optional(), receiver_rep: z.string().optional(), receiver_position: z.string().optional(), receiver_phone: z.string().optional(),
    giver_rep: z.string().optional(), giver_position: z.string().optional(), giver_dept: z.string().optional(), notes: z.string().optional(), items: z.array(hoItem).optional(),
  };
  t('list_handovers', 'Danh sách biên bản bàn giao (BBBG). Báo giá chuyển sang "Khách đồng ý" sẽ tự có biên bản lưu kèm. Lọc theo search/status/quote_id/customer_id.', {
    search: z.string().optional(), status: z.string().optional(), quote_id: z.number().optional(), customer_id: z.number().optional(), limit: z.number().optional(),
  }, async (a) => json(await H.listHandovers(a)));
  t('get_handover', 'Xem chi tiết biên bản bàn giao (id hoặc số BBBG-…)', { id: z.union([z.number(), z.string()]) }, async ({ id }) => json(await H.getHandover(id)));
  t('create_handover_from_quote', 'Tạo biên bản bàn giao từ báo giá (hàng, khách, nơi giao; có HĐ thì ghi theo HĐ). Hàng giá 0 ghi "tặng kèm".', { quote_id: z.number(), ...hoFields },
    async ({ quote_id, ...o }) => json(await H.handoverFromQuote(quote_id, o)));
  t('create_handover', 'Tạo biên bản bàn giao tự nhập', hoFields, async (a) => json(await H.createHandover(a)));
  t('update_handover', 'Cập nhật biên bản bàn giao (chỉ trường truyền vào; items thay toàn bộ). Đổi trạng thái: pending=Chờ bàn giao, delivered=Đã bàn giao, signed=Đã nhận bản ký.', { id: z.number(), ...hoFields },
    async ({ id, ...a }) => json(await H.updateHandover(id, a)));
  t('delete_handover', 'Xoá biên bản bàn giao', { id: z.number() }, async ({ id }) => json(await H.deleteHandover(id)));
  t('attach_handover_file', 'Lưu kèm file biên bản đã ký (scan PDF/ảnh/docx) vào biên bản: truyền path (file trên máy) hoặc filename + data (base64)', {
    id: z.number(), path: z.string().optional(), filename: z.string().optional(), data: z.string().optional(),
  }, async ({ id, ...a }) => json(await H.attachHandoverFile(id, a)));
  t('export_handover', 'Xuất biên bản bàn giao ra PDF (mặc định) hoặc Word (.doc)', { id: z.number(), format: z.enum(['pdf', 'doc']).optional() }, async ({ id, format = 'pdf' }) => {
    const r = format === 'doc' ? await H.exportHandoverDoc(id) : await H.exportHandoverPdf(id);
    return json({ file: r.file, filename: r.filename, size: r.size, number: r.handover.number, download_url: baseUrl ? `${baseUrl}/api/handovers/${id}/${format}` : undefined });
  });

  // ---- Quản lý bảo hành ----
  const wFields = {
    number: z.string().optional(), customer_id: z.number().optional(), customer_name: z.string().optional(), customer_phone: z.string().optional(),
    product_name: z.string().optional(), qty: z.number().optional(), serial: z.string().optional(), defect: z.string().optional().describe('tình trạng / lỗi khách báo'),
    accessories: z.string().optional().describe('phụ kiện kèm theo'), purchase_ref: z.string().optional().describe('số hoá đơn / ngày mua'),
    received_date: z.string().optional().describe('YYYY-MM-DD ngày nhận BH'), distributor: z.string().optional().describe('NPP gửi bảo hành: tên hoặc mã NPP-0001 (xem list_distributors)'),
    npp_ref: z.string().optional().describe('số phiếu BH của NPP'), sent_date: z.string().optional(), npp_return_date: z.string().optional(), return_date: z.string().optional(),
    result: z.string().optional().describe('kết quả: sửa / đổi mới / ...'), stock_serial: z.string().optional().describe('serial NPP trả về nhập kho (khi cửa hàng đã đổi trước)'), rejected: z.boolean().optional().describe('NPP từ chối bảo hành'), customer_feedback: z.string().optional().describe('khách phản hồi sau khi nhận lại hàng; có nội dung thì phiếu không tự ẩn sau 15 ngày'), notes: z.string().optional(),
  };
  t('list_distributors', 'Danh mục nhà phân phối (NPP) + số phiếu bảo hành đang gửi', { search: z.string().optional(), limit: z.number().optional() }, async (a) => json(await N.listDistributors(a)));
  t('save_distributor', 'Tạo mới (không có id) hoặc sửa nhà phân phối. Đổi tên thì phiếu bảo hành đổi theo.', {
    id: z.number().optional(), name: z.string().optional(), phone: z.string().optional(), email: z.string().optional(), address: z.string().optional(), notes: z.string().optional(),
  }, async (a) => json(await N.saveDistributor(a)));
  t('delete_distributor', 'Xoá nhà phân phối (không xoá được khi còn phiếu bảo hành)', { id: z.number() }, async ({ id }) => json(await N.deleteDistributor(id)));
  t('list_warranties', 'Danh sách phiếu bảo hành. status: received (chờ gửi NPP) | at_npp | back (chờ trả khách) | done | rejected | open (chưa xong) | exchange (có đổi mới) | exchange_shop (công ty ứng hàng) | exchange_npp (hãng/NPP đổi) | archived (đã tự ẩn sau 15 ngày)', {
    search: z.string().optional(), status: z.string().optional(), distributor: z.string().optional(), customer_id: z.number().optional(), limit: z.number().optional(),
  }, async (a) => json(await W.listWarranties(a)));
  t('get_warranty', 'Xem phiếu bảo hành (id hoặc số BH-…)', { id: z.union([z.number(), z.string()]) }, async ({ id }) => json(await W.getWarranty(id)));
  t('create_warranty', 'Nhận hàng bảo hành của khách (mỗi phiếu một mặt hàng/serial)', wFields, async (a) => json(await W.createWarranty(a)));
  t('update_warranty', 'Sửa phiếu bảo hành (chỉ trường truyền vào)', { id: z.number(), ...wFields }, async ({ id, ...a }) => json(await W.updateWarranty(id, a)));
  t('warranty_step', 'Ghi nhanh mốc: sent (gửi NPP) | npp_return (NPP trả về) | return (trả khách); date mặc định hôm nay', {
    id: z.number(), step: z.enum(['sent', 'npp_return', 'return']), date: z.string().optional(), distributor: z.string().optional(), result: z.string().optional(),
  }, async ({ id, step, ...a }) => json(await W.warrantyStep(id, step, a)));
  t('export_warranty_receipt', 'Xuất phiếu nhận bảo hành (biên nhận cho khách, có logo) ra PDF. size = a5 | a4; all=true gộp các món khách gửi cùng ngày', { id: z.number(), size: z.enum(['a5', 'a4']).optional(), all: z.boolean().optional() },
    async ({ id, ...o }) => { const r = await W.exportReceiptPdf(id, o); return json({ file: r.file, filename: r.filename, size: r.size, number: r.warranty.number }); });
  t('exchange_warranty', 'Ghi đổi mới hàng bảo hành. type: npp = NPP đổi máy mới (phải gửi NPP trước; delivered=false nếu chưa giao khách) | shop = cửa hàng đổi trước cho khách, hàng lỗi vẫn gửi NPP | shop_keep = cửa hàng đổi, không gửi NPP. exchange_diff > 0 khách bù thêm, < 0 hoàn lại khách. KHÔNG tự trừ tồn kho.', {
    id: z.number(), type: z.enum(['npp', 'shop', 'shop_keep']), date: z.string().optional().describe('YYYY-MM-DD'), delivered: z.boolean().optional(), serial: z.string().optional().describe('serial hàng lỗi (bổ sung nếu phiếu chưa có)'), new_product: z.string().optional(), new_serial: z.string().optional().describe('serial mới, cách nhau dấu phẩy, cùng thứ tự với serial cũ; "-" = không có'),
    new_warranty_until: z.string().optional().describe('YYYY-MM-DD'), exchange_diff: z.number().optional(), exchange_reason: z.string().optional(),
  }, async ({ id, ...a }) => json(await W.exchangeWarranty(id, a)));
  t('delete_warranty', 'Xoá phiếu bảo hành', { id: z.number() }, async ({ id }) => json(await W.deleteWarranty(id)));

  return s;
}
