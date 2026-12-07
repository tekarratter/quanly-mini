# DEPLOY.md — Hướng dẫn triển khai (dành cho người cài đặt và Claude)

> **Claude:** khi được giao triển khai Quote Manager cho một khách hàng, đọc file này trước,
> rồi đọc **Ghi chú triển khai** (Cài đặt → Triển khai, hoặc MCP `get_deploy_info`) — người dùng
> ghi ở đó thông tin máy chủ / CSDL của khách. Hỏi lại những gì còn thiếu (bảng dưới).

## 1. Thông tin cần có

| Mục | Ví dụ | Bắt buộc |
|---|---|---|
| Hệ điều hành máy chủ | Windows 11 / macOS / Ubuntu 22.04 / Docker | có |
| Node.js ≥ 22.13 | `node -v` | có (trừ khi dùng Docker) |
| CSDL | SQLite (mặc định) · PostgreSQL · MySQL/MariaDB có sẵn của khách | có |
| Chuỗi kết nối | `postgres://user:pass@10.0.0.5:5432/erp` | khi dùng CSDL của khách |
| Tiền tố bảng / schema | `qm_` / `quotes` | nên có khi dùng chung CSDL có sẵn |
| Trình duyệt cho PDF | Chrome / Edge / Chromium (hoặc `CHROME_PATH`) | có |
| Cổng, tên miền, HTTPS | `3950`, `baogia.congty.vn` (reverse proxy) | tuỳ |
| Mật khẩu web / API token | `APP_PASSWORD`, `API_TOKEN` | **bắt buộc khi mở ra mạng** |

## 2. Chọn cơ sở dữ liệu

| Trường hợp | Cấu hình `.env` |
|---|---|
| Máy đơn / văn phòng nhỏ | không cần gì — SQLite tại `data/quotes.db` |
| Khách có PostgreSQL | `DB_CLIENT=postgres` · `DATABASE_URL=postgres://…` · `DB_SCHEMA=quotes` (khuyên dùng schema riêng) |
| Khách có MySQL / MariaDB | `DB_CLIENT=mysql` · `DATABASE_URL=mysql://…` · `DB_TABLE_PREFIX=qm_` |
| CSDL cloud cần SSL | thêm `DB_SSL=true` |

- Ứng dụng **tự tạo bảng** khi khởi động (và tự thêm cột mới khi nâng cấp). Không sửa / xoá bảng nào khác.
- Dùng chung CSDL đang có dữ liệu khác → **luôn đặt `DB_TABLE_PREFIX`** (vd `qm_`) hoặc `DB_SCHEMA` (Postgres).
  Bảng của app: `settings, customers, products, templates, terms_sets, quotes, quote_revisions, assets`.
- Tài khoản CSDL cần quyền: CREATE TABLE / ALTER / INDEX (lần đầu), SELECT / INSERT / UPDATE / DELETE.
  Postgres với `DB_SCHEMA`: thêm quyền CREATE SCHEMA (hoặc tạo schema trước).

### Claude Desktop tự thiết lập (khuyên dùng cho người dùng thường)
MCP có sẵn quy trình: `get_setup_status` (việc còn thiếu + dò PostgreSQL 5432 / MySQL 3306 trên máy) →
`provision_database(client, admin_url, database, app_user)` tạo database + tài khoản riêng (mật khẩu tự sinh, lưu trong `.env`),
chép dữ liệu và **chuyển ngay** — web server tự theo dõi `.env` và chuyển theo, không cần khởi động lại →
`update_settings` / `upload_asset` / `save_products` → `mark_setup_done`. Prompt sẵn: **"Thiết lập ban đầu Quote Manager"**.

### Quy trình chuyển CSDL (an toàn)
1. **Kiểm tra**: Cài đặt → Triển khai → *Kiểm tra kết nối* — hoặc MCP `test_database_connection`
   — hoặc `node src/migrate.js --test --to-client postgres --to-url "postgres://…" --to-schema quotes`.
   Kết quả báo bảng trùng tên (`conflicts`) → đổi tiền tố/schema.
2. **Chép dữ liệu + lưu cấu hình**: *Lưu cấu hình* (tick "Chép dữ liệu") — hoặc MCP `configure_database(copy_data=true)`
   — hoặc `node src/migrate.js --to-client … --to-url … --save-env`.
3. Ứng dụng **chuyển ngay** (web và MCP), không cần khởi động lại. Kiểm tra: Cài đặt → Triển khai → "CSDL đang dùng".

## 3. Cài đặt theo nền tảng

### Windows
```powershell
winget install OpenJS.NodeJS.LTS      # nếu chưa có Node ≥ 22.13
cd C:\duong-dan\quote-manager
npm install
start.bat                              # http://localhost:3950
```
Chạy nền khi khởi động máy: Task Scheduler → "At startup" → `node C:\…\quote-manager\src\server.js`
(hoặc `npm i -g pm2 pm2-windows-startup` → `pm2 start src/server.js --name quote-manager` → `pm2 save`).
PDF dùng Microsoft Edge có sẵn của Windows.

### macOS
```bash
brew install node
cd ~/quote-manager && npm install && ./start.sh
```
PDF dùng Google Chrome / Edge / Chromium trong `/Applications`.

### Linux server (Ubuntu/Debian)
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs chromium fonts-noto
cd /opt/quote-manager && npm install --omit=dev
cp .env.example .env && nano .env      # APP_PASSWORD, API_TOKEN, DB…
```
systemd (`/etc/systemd/system/quote-manager.service`):
```ini
[Unit]
Description=Quote Manager
After=network.target
[Service]
WorkingDirectory=/opt/quote-manager
ExecStart=/usr/bin/node src/server.js
Restart=always
User=www-data
[Install]
WantedBy=multi-user.target
```
`sudo systemctl enable --now quote-manager`. Đặt sau Nginx/Caddy để có HTTPS, đặt `PUBLIC_URL=https://…`.

### Docker
```bash
docker compose up -d                         # SQLite trong volume ./data
docker compose --profile postgres up -d      # kèm PostgreSQL riêng (xem docker-compose.yml)
```

## 4. Kết nối AI qua MCP

**Cùng máy (stdio, kết nối trực tiếp — không cần mcp-remote/proxy):**
```
npm run mcp:install        # Windows: bấm đúp install-mcp.bat
```
Lệnh tự tìm file cấu hình Claude Desktop (Windows: `%APPDATA%\Claude\` và `%LOCALAPPDATA%\Claude-Data\<id>\`;
macOS: `~/Library/Application Support/Claude/`; Linux: `~/.config/Claude/`), sao lưu `.bak`, thêm mục `quote-manager`
với đường dẫn tuyệt đối tới `node` và `src/mcp-stdio.js`, giữ nguyên các thiết lập khác. Sau đó **thoát hẳn Claude Desktop rồi mở lại**.
Gỡ: `npm run mcp:uninstall`. Xem đoạn JSON: `node src/install-claude.js --print`. Đường dẫn khác: `--config <file>`.

Khai báo tay (Claude Desktop / Claude Code `.mcp.json`):
```json
{ "mcpServers": { "quote-manager": { "command": "node", "args": ["/duong-dan/quote-manager/src/mcp-stdio.js"] } } }
```
**Từ xa (Streamable HTTP)** — đặt `API_TOKEN` trong `.env`, rồi:
```json
{ "mcpServers": { "quote-manager": { "type": "http", "url": "https://baogia.congty.vn/mcp", "headers": { "Authorization": "Bearer <API_TOKEN>" } } } }
```
Không có `API_TOKEN` thì `/mcp` chỉ nhận kết nối từ localhost.

## 5. Kiểm tra sau triển khai
- [ ] Mở web, tạo 1 báo giá thử, bấm **PDF** → ra file A4 đúng tiếng Việt (nếu lỗi font trên Linux: `apt install fonts-noto`).
- [ ] Cài đặt → nhập thông tin công ty, tải logo (tick "Dùng làm logo"), con dấu `con_dau`, chữ ký `chu_ky`.
- [ ] Loại báo giá: tiền tố số, mẫu & điều khoản mặc định từng loại.
- [ ] MCP: gọi `get_deploy_info`, `list_quotes`, `export_quote_pdf`.
- [ ] Mở ra mạng: đã đặt `APP_PASSWORD` + `API_TOKEN`, có HTTPS.
- [ ] Sao lưu: SQLite → chép `data/quotes.db` (+ `-wal`); Postgres/MySQL → theo lịch sao lưu CSDL của khách.
- [ ] Ghi lại kết quả vào **Ghi chú triển khai**.
