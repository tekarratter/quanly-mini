// UI translations. Add a language: copy the `en` block, translate, add its code to LANGS.
// Missing keys fall back to Vietnamese, then to the key itself.
window.LANGS = { vi: 'Tiếng Việt', en: 'English' };
window.I18N = {
  vi: {
    app_name: 'Quản lí DataPower',
    hd_extra: 'Thông tin thêm cho hợp đồng mua bán', hd_extra_hint: 'Hợp đồng dùng tên, địa chỉ, điện thoại, MST, người ký, chức vụ ở trên; các ô dưới đây chỉ in trên hợp đồng.',
    hd_signer_gender: 'Danh xưng người ký (Ông/Bà)', hd_company_fax: 'Fax', hd_seller_short: 'Viết tắt công ty trong số HĐ (vd VT)',
    hd_bank_account: 'Số tài khoản (in trên HĐ)', hd_bank_short: 'Ngân hàng – ghi ngắn (vd NH BIDV Bà Rịa)', hd_bank_full: 'Ngân hàng – ghi đầy đủ (Điều II mẫu 2)',
    hd_court: 'Toà án giải quyết tranh chấp (mẫu 2)',
    nav_quotes: 'Báo giá', nav_contracts: 'Hợp đồng mua bán', nav_handovers: 'Biên bản bàn giao', nav_warranties: 'Quản lý bảo hành', nav_distributors: 'Nhà phân phối', nav_customers: 'Khách hàng', nav_products: 'Sản phẩm', nav_templates: 'Mẫu HĐ & báo giá', nav_terms: 'Bộ điều khoản', nav_settings: 'Cài đặt', nav_users: 'Người dùng & quyền', nav_system: 'Hệ thống', nav_audit: 'Nhật ký thao tác',
    logout: 'Đăng xuất', login: 'Đăng nhập', password: 'Mật khẩu',
    search: 'Tìm kiếm…', add: 'Thêm', save: 'Lưu', cancel: 'Huỷ', close: 'Đóng', delete: 'Xoá', edit: 'Sửa', duplicate: 'Nhân bản', view: 'Xem',
    confirm_delete: 'Xoá mục này?', saved: 'Đã lưu', deleted: 'Đã xoá', error: 'Lỗi', none: 'Chưa có dữ liệu', yes: 'Có', no: 'Không',
    // stats
    st_quotes: 'Báo giá', st_value: 'Tổng giá trị', st_accepted: 'Khách đồng ý', st_customers: 'Khách hàng',
    // statuses
    all_status: 'Mọi trạng thái', s_draft: 'Nháp', s_sent: 'Đã gửi', s_accepted: 'Khách đồng ý', s_rejected: 'Từ chối',
    all_types: 'Mọi loại báo giá',
    // quotes list
    new_quote: 'Soạn báo giá', q_number: 'Số BG', q_date: 'Ngày', q_customer: 'Khách hàng', q_type: 'Loại', q_total: 'Tổng tiền', q_status: 'Trạng thái', q_version: 'Phiên bản',
    pdf: 'PDF', history: 'Lịch sử', html: 'HTML',
    // quote editor
    compose_quote: 'Soạn báo giá', edit_quote: 'Sửa báo giá',
    cust_name: 'Tên khách', cust_phone: 'Số điện thoại', cust_email: 'Email', cust_company: 'Công ty', cust_address: 'Địa chỉ',
    quote_title: 'Tiêu đề báo giá (tuỳ chọn)', quote_type: 'Loại báo giá', quote_lang: 'Ngôn ngữ báo giá', price_level: 'Mức giá', quote_date: 'Ngày báo giá',
    product_search: 'Tìm sản phẩm theo tên / SKU / danh mục...', custom_item: 'Hạng mục tự nhập',
    col_item: 'Hạng mục', col_qty_size: 'SL / Kích thước', col_price: 'Đơn giá', col_amount: 'Thành tiền',
    items_empty: 'Tìm và thêm sản phẩm / dịch vụ ở trên', item_name: 'Tên hạng mục', item_desc: 'Mô tả (tuỳ chọn)', qty: 'SL', size: 'Kích thước', unit: 'ĐVT',
    discount: 'Chiết khấu (đ)', vat: 'VAT %', validity: 'Hiệu lực (ngày)', template: 'Mẫu báo giá', terms_set: 'Bộ điều khoản', default_suffix: '(mặc định)',
    notes_ph: 'Ghi chú / điều khoản thêm', terms_detail: 'Điều khoản chi tiết',
    payment_terms: 'Thanh toán', delivery_terms: 'Giao hàng', warranty_terms: 'Bảo hành', other_terms: 'Điều khoản khác',
    extra_fields: 'Trường tuỳ chỉnh', extra_hint: 'Mỗi dòng: tên = giá trị — dùng trong mẫu bằng {{extra.tên}}',
    format_opts: 'Định dạng riêng cho báo giá này', format_hint: 'JSON ghi đè tuỳ chọn mẫu, vd {"primary_color":"#c0392b","show_images":true}',
    subtotal: 'Cộng tiền hàng', after_discount: 'Sau chiết khấu', vat_amount: 'Thuế VAT', total: 'Tổng cộng',
    change_note: 'Ghi chú thay đổi (lưu vào lịch sử)', save_draft: 'Lưu', save_pdf: 'Lưu & xem PDF', pick_customer: 'Chọn khách có sẵn',
    need_items: 'Cần ít nhất một hạng mục', need_customer: 'Cần tên khách',
    // history
    history_of: 'Lịch sử thay đổi', restore: 'Khôi phục', restore_confirm: 'Khôi phục về phiên bản này? (tạo phiên bản mới)', by: 'bởi',
    // customers
    new_customer: 'Thêm khách hàng', customer: 'Khách hàng', tax_code: 'Mã số thuế', notes: 'Ghi chú', quote_count: 'Số BG', last_quote: 'BG gần nhất',
    customer_quotes: 'Lịch sử báo giá của khách', new_quote_for: 'Tạo báo giá cho khách này',
    // products
    new_product: 'Thêm sản phẩm', product: 'Sản phẩm', code: 'Mã (SKU)', name: 'Tên', category: 'Danh mục', all_categories: 'Mọi danh mục',
    price1: 'Mức giá 1', price2: 'Mức giá 2', price3: 'Mức giá 3', quote_info: 'Thông tin báo giá (mô tả in trong báo giá)', tech_specs: 'Thông tin kỹ thuật',
    image_url: 'Ảnh (URL hoặc tên ảnh đã tải lên)', active: 'Đang bán', import_json: 'Nhập hàng loạt (JSON/CSV)', import_hint: 'Dán CSV có dòng tiêu đề: code,name,category,unit,price1,price2,price3,quote_info,tech_specs — hoặc mảng JSON',
    // templates
    new_template: 'Mẫu mới', tpl_name: 'Tên mẫu', tpl_desc: 'Mô tả', set_default: 'Đặt mặc định', is_default: 'Mặc định',
    tab_html: 'HTML', tab_options: 'Tuỳ chọn', tab_vars: 'Biến', preview_with: 'Xem trước với', sample_data: 'Dữ liệu mẫu', refresh: 'Làm mới',
    // terms
    new_terms: 'Thêm bộ điều khoản', terms_name: 'Tên bộ điều khoản', days: 'ngày',
    // settings
    company: 'Thông tin công ty', company_name: 'Tên công ty', company_address: 'Địa chỉ', company_phone: 'Điện thoại', company_email: 'Email', company_website: 'Website',
    company_tax_code: 'Mã số thuế', company_bank: 'Thông tin chuyển khoản', company_logo: 'Logo (tên ảnh đã tải lên hoặc URL)', signer_name: 'Người ký', signer_title: 'Chức vụ',
    price_labels: 'Tên 3 mức giá', quote_numbering: 'Đánh số & thuế', quote_prefix: 'Tiền tố số báo giá mặc định', default_vat: 'VAT mặc định %', currency: 'Đơn vị tiền',
    quote_types: 'Loại báo giá', qt_code: 'Mã', qt_name: 'Tên', qt_name_en: 'Tên tiếng Anh', qt_prefix: 'Tiền tố số', qt_template: 'Mẫu mặc định', qt_terms: 'Điều khoản mặc định', add_type: 'Thêm loại',
    assets: 'Thư viện ảnh (logo, con dấu, chữ ký)', asset_name: 'Tên ảnh (vd logo, con_dau, chu_ky)', upload: 'Tải lên', use_as_logo: 'Dùng làm logo',
    assets_hint: 'Trong mẫu dùng <img src="{{{assets.tên}}}">. Mẫu mặc định tự in ảnh chu_ky và con_dau ở ô ký.',
    ui_language: 'Ngôn ngữ giao diện',
    product_fields: 'Trường thông tin mở rộng của sản phẩm', pf_key: 'Khoá', pf_label: 'Nhãn', pf_label_en: 'Nhãn tiếng Anh', pf_type: 'Kiểu',
    pf_options: 'Lựa chọn (cách nhau dấu phẩy)', pf_in_quote: 'In vào báo giá', pf_in_list: 'Hiện ở danh sách', add_field: 'Thêm trường',
    pf_hint: 'Trường mới hiện ngay trong form sản phẩm. Khoá dùng trong mẫu: {{extra.khoá}}; trường "In vào báo giá" tự in dưới tên hạng mục. Nhập CSV: thêm cột trùng khoá.',
    extra_info: 'Thông tin mở rộng', extra_free: 'Thông tin khác (tự do)', extra_free_hint: 'Mỗi dòng: tên = giá trị',
    t_text: 'Chữ', t_textarea: 'Đoạn văn', t_number: 'Số', t_select: 'Danh sách chọn', t_url: 'Liên kết',
    // deploy
    deploy: 'Triển khai & cơ sở dữ liệu', current_db: 'CSDL đang dùng', db_client: 'Loại CSDL', db_url: 'Chuỗi kết nối (DATABASE_URL)', sqlite_file: 'File SQLite',
    table_prefix: 'Tiền tố bảng', schema: 'Schema (PostgreSQL)', ssl: 'Dùng SSL', copy_data: 'Chép dữ liệu hiện tại sang CSDL mới',
    test_conn: 'Kiểm tra kết nối', save_conn: 'Lưu cấu hình (.env)', restart_needed: 'Đã lưu và chuyển sang CSDL mới (không cần khởi động lại).',
    deploy_notes: 'Ghi chú triển khai (cho người cài đặt / Claude)', deploy_notes_ph: 'Ví dụ: Máy chủ khách: Ubuntu 22.04, PostgreSQL 15 có sẵn tại 10.0.0.5:5432, db erp, user quote_app, dùng tiền tố qm_ để không đụng bảng ERP…',
    mcp_info: 'Kết nối MCP cho AI', platform: 'Nền tảng',
  },
  en: {
    app_name: 'DataPower Manager',
    nav_quotes: 'Quotes', nav_contracts: 'Sales contracts', nav_handovers: 'Handover records', nav_warranties: 'Warranty', nav_distributors: 'Distributors', nav_customers: 'Customers', nav_products: 'Products', nav_templates: 'Contract & quote templates', nav_terms: 'Terms sets', nav_settings: 'Settings', nav_users: 'Users & permissions', nav_system: 'System', nav_audit: 'Audit log',
    logout: 'Log out', login: 'Log in', password: 'Password',
    search: 'Search…', add: 'Add', save: 'Save', cancel: 'Cancel', close: 'Close', delete: 'Delete', edit: 'Edit', duplicate: 'Duplicate', view: 'View',
    confirm_delete: 'Delete this item?', saved: 'Saved', deleted: 'Deleted', error: 'Error', none: 'No data yet', yes: 'Yes', no: 'No',
    st_quotes: 'Quotes', st_value: 'Total value', st_accepted: 'Accepted', st_customers: 'Customers',
    all_status: 'All statuses', s_draft: 'Draft', s_sent: 'Sent', s_accepted: 'Accepted', s_rejected: 'Rejected',
    all_types: 'All quote types',
    new_quote: 'New quote', q_number: 'No.', q_date: 'Date', q_customer: 'Customer', q_type: 'Type', q_total: 'Total', q_status: 'Status', q_version: 'Rev.',
    pdf: 'PDF', history: 'History', html: 'HTML',
    compose_quote: 'New quote', edit_quote: 'Edit quote',
    cust_name: 'Customer name', cust_phone: 'Phone', cust_email: 'Email', cust_company: 'Company', cust_address: 'Address',
    quote_title: 'Quote title (optional)', quote_type: 'Quote type', quote_lang: 'Quote language', price_level: 'Price level', quote_date: 'Quote date',
    product_search: 'Search products by name / SKU / category...', custom_item: 'Custom item',
    col_item: 'Item', col_qty_size: 'Qty / Size', col_price: 'Unit price', col_amount: 'Amount',
    items_empty: 'Search and add products / services above', item_name: 'Item name', item_desc: 'Description (optional)', qty: 'Qty', size: 'Size', unit: 'Unit',
    discount: 'Discount', vat: 'VAT %', validity: 'Valid for (days)', template: 'Template', terms_set: 'Terms set', default_suffix: '(default)',
    notes_ph: 'Notes / additional terms', terms_detail: 'Detailed terms',
    payment_terms: 'Payment', delivery_terms: 'Delivery', warranty_terms: 'Warranty', other_terms: 'Other terms',
    extra_fields: 'Custom fields', extra_hint: 'One per line: name = value — use {{extra.name}} in templates',
    format_opts: 'Formatting for this quote only', format_hint: 'JSON overriding template options, e.g. {"primary_color":"#c0392b","show_images":true}',
    subtotal: 'Subtotal', after_discount: 'After discount', vat_amount: 'VAT', total: 'Total',
    change_note: 'Change note (saved in history)', save_draft: 'Save', save_pdf: 'Save & view PDF', pick_customer: 'Pick existing customer',
    need_items: 'Add at least one item', need_customer: 'Customer name is required',
    history_of: 'Change history', restore: 'Restore', restore_confirm: 'Restore this revision? (creates a new revision)', by: 'by',
    new_customer: 'New customer', customer: 'Customer', tax_code: 'Tax ID', notes: 'Notes', quote_count: 'Quotes', last_quote: 'Last quote',
    customer_quotes: 'Quote history of this customer', new_quote_for: 'New quote for this customer',
    new_product: 'New product', product: 'Product', code: 'Code (SKU)', name: 'Name', category: 'Category', all_categories: 'All categories',
    price1: 'Price level 1', price2: 'Price level 2', price3: 'Price level 3', quote_info: 'Quote description (printed on quotes)', tech_specs: 'Technical specifications',
    image_url: 'Image (URL or uploaded image name)', active: 'Active', import_json: 'Bulk import (JSON/CSV)', import_hint: 'Paste CSV with header: code,name,category,unit,price1,price2,price3,quote_info,tech_specs — or a JSON array',
    new_template: 'New template', tpl_name: 'Template name', tpl_desc: 'Description', set_default: 'Set as default', is_default: 'Default',
    tab_html: 'HTML', tab_options: 'Options', tab_vars: 'Variables', preview_with: 'Preview with', sample_data: 'Sample data', refresh: 'Refresh',
    new_terms: 'New terms set', terms_name: 'Terms set name', days: 'days',
    company: 'Company information', company_name: 'Company name', company_address: 'Address', company_phone: 'Phone', company_email: 'Email', company_website: 'Website',
    company_tax_code: 'Tax ID', company_bank: 'Bank details', company_logo: 'Logo (uploaded image name or URL)', signer_name: 'Signer', signer_title: 'Title',
    price_labels: 'Names of the 3 price levels', quote_numbering: 'Numbering & tax', quote_prefix: 'Default quote number prefix', default_vat: 'Default VAT %', currency: 'Currency',
    quote_types: 'Quote types', qt_code: 'Code', qt_name: 'Name', qt_name_en: 'English name', qt_prefix: 'Number prefix', qt_template: 'Default template', qt_terms: 'Default terms', add_type: 'Add type',
    assets: 'Image library (logo, stamp, signature)', asset_name: 'Image name (e.g. logo, con_dau, chu_ky)', upload: 'Upload', use_as_logo: 'Use as logo',
    assets_hint: 'In templates use <img src="{{{assets.name}}}">. Default templates print chu_ky (signature) and con_dau (stamp) in the signature box.',
    ui_language: 'Interface language',
    product_fields: 'Product custom fields', pf_key: 'Key', pf_label: 'Label', pf_label_en: 'English label', pf_type: 'Type',
    pf_options: 'Options (comma separated)', pf_in_quote: 'Print on quote', pf_in_list: 'Show in list', add_field: 'Add field',
    pf_hint: 'New fields appear in the product form at once. Use {{extra.key}} in templates; "Print on quote" fields are printed under the item name. CSV import: add a column named after the key.',
    extra_info: 'Additional information', extra_free: 'Other information (free form)', extra_free_hint: 'One per line: name = value',
    t_text: 'Text', t_textarea: 'Paragraph', t_number: 'Number', t_select: 'Dropdown', t_url: 'Link',
    deploy: 'Deployment & database', current_db: 'Current database', db_client: 'Database type', db_url: 'Connection string (DATABASE_URL)', sqlite_file: 'SQLite file',
    table_prefix: 'Table prefix', schema: 'Schema (PostgreSQL)', ssl: 'Use SSL', copy_data: 'Copy current data into the new database',
    test_conn: 'Test connection', save_conn: 'Save config (.env)', restart_needed: 'Saved and switched to the new database (no restart needed).',
    deploy_notes: 'Deployment notes (for installer / Claude)', deploy_notes_ph: 'e.g. Customer server: Ubuntu 22.04, existing PostgreSQL 15 at 10.0.0.5:5432, db erp, user quote_app, use prefix qm_ to avoid ERP tables…',
    mcp_info: 'MCP connection for AI', platform: 'Platform',
  },
};
window.LANG = localStorage.getItem('qm_lang') || 'vi';
window.t = (key, vars) => {
  let s = (I18N[LANG] && I18N[LANG][key]) ?? I18N.vi[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
};
window.setLang = (l) => { localStorage.setItem('qm_lang', l); window.LANG = l; document.documentElement.lang = l; };

