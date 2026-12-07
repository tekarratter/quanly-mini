# Quote Manager — Quản lý báo giá (web + MCP + PDF)

Chạy trên Windows / macOS / Linux / Docker. Node.js ≥ 22.13, không cần biên dịch module native.

```
npm install
npm start            # http://localhost:3950   (Windows: start.bat · macOS/Linux: ./start.sh)
```

## Tính năng
- **Khách hàng**: tên, SĐT, email, công ty, địa chỉ, MST, ghi chú, lịch sử báo giá của từng khách (tạo báo giá từ trang khách).
- **Sản phẩm**: mã, tên, danh mục, ĐVT, **3 mức giá** (đặt tên trong Cài đặt), thông tin báo giá, thông tin kỹ thuật, ảnh; nhập hàng loạt CSV/JSON.
- **Báo giá**: màn hình soạn như mẫu (tìm sản phẩm, hạng mục tự nhập, SL/kích thước, đơn giá, chiết khấu, VAT, hiệu lực),
  **loại báo giá** (tiền tố số, mẫu & điều khoản mặc định riêng), ngôn ngữ báo giá vi/en, trường tuỳ chỉnh, định dạng riêng.
  Trạng thái: **Nháp · Đã gửi · Khách đồng ý · Từ chối**.
- **Lịch sử thay đổi**: mỗi lần lưu = một phiên bản + tóm tắt thay đổi tự động (ai sửa, sửa gì), xem & khôi phục phiên bản cũ.
- **Mẫu báo giá**: HTML/CSS + Mustache, sửa trực tiếp có xem trước; tuỳ chọn mẫu (màu, font, ẩn/hiện cột, ảnh, thông số, chữ ký, CSS thêm);
  thư viện ảnh (logo, con dấu `con_dau`, chữ ký `chu_ky`). Có sẵn mẫu Tiếng Việt và English.
- **Bộ điều khoản**: hiệu lực, thanh toán, giao hàng, bảo hành, khác — chọn khi soạn, sửa riêng từng báo giá.
- **Xuất PDF** A4 bằng Chrome/Edge/Chromium có sẵn trên máy (không tải trình duyệt riêng).
- **MCP** (40 công cụ) cho AI: nhập liệu, tra cứu, tạo/sửa báo giá, tinh chỉnh mẫu + xem trước PNG, tải logo, xuất PDF, cấu hình CSDL.
- **CSDL**: SQLite (mặc định) hoặc PostgreSQL / MySQL / MariaDB có sẵn của khách (tiền tố bảng, schema riêng, chép dữ liệu). Xem **DEPLOY.md**.
- **Giao diện đa ngôn ngữ**: Tiếng Việt / English (nút VI/EN). Thêm ngôn ngữ: sửa `public/i18n.js`.

## MCP
- **Claude Desktop cùng máy (kết nối trực tiếp):** `npm run mcp:install` (Windows: bấm đúp `install-mcp.bat`), rồi thoát hẳn và mở lại Claude Desktop. Gỡ: `npm run mcp:uninstall`.
- stdio thủ công: `node src/mcp-stdio.js` — chạy song song được với web server (cùng CSDL, mỗi tiến trình có trình duyệt PDF riêng)
- HTTP: `POST http://host:3950/mcp` (Bearer `API_TOKEN`; không đặt token thì chỉ nhận localhost)

Công cụ chính: `get_guide` (biến mẫu & cách tuỳ biến) · `list/get/save_customer` · `list/get/save_product(s)` ·
`list_quote_types` · `create_quote` · `update_quote` · `set_quote_status` · `get_quote_history` · `restore_quote_revision` ·
`export_quote_pdf` (đường dẫn file + link tải, `include_file` để nhận PDF) · `render_quote_html` ·
`list/get/save_template` · `preview_template` (ảnh PNG) · `upload_asset` · `save_terms_set` ·
`get_deploy_info` · `test_database_connection` · `configure_database`.

## Cấu trúc
```
src/config.js     .env, cấu hình        src/db.js        lớp CSDL (sqlite/postgres/mysql), schema, seed, chép dữ liệu
src/services.js   nghiệp vụ             src/render.js    view-model mẫu, số thành chữ vi/en, PDF/PNG
src/server.js     REST + /mcp + web     src/mcp.js       công cụ MCP      src/mcp-stdio.js  MCP stdio
src/migrate.js    chép dữ liệu sang CSDL khác            public/          giao diện (i18n.js, app.js, style.css)
templates/        mẫu HTML gốc (nạp vào CSDL lần đầu)   data/            SQLite + PDF đã xuất
```

## Tuỳ biến mẫu
Biến: `{{company.*}} {{customer.*}} {{quote.*}} {{#items}}…{{/items}} {{total}} {{total_words}} {{#terms}}…{{/terms}}
{{extra.*}} {{opt.*}} {{{assets.logo}}}` — danh sách đầy đủ ở tab **Biến** trong trang Mẫu báo giá hoặc MCP `get_guide`.
