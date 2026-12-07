# CÀI ĐẶT QUOTE MANAGER LÊN MÁY CÓ CLAUDE DESKTOP

Thời gian: ~5 phút. Cần Internet lần đầu (tải Node.js + thư viện).

## Bước 1 — Giải nén
Giải nén `quote-manager-*.zip` vào nơi cố định, ví dụ
- Windows: `C:\QuoteManager`
- macOS: `~/QuoteManager`

> Đừng để trong thư mục Downloads/Temp — Claude Desktop sẽ chạy app từ đúng đường dẫn này.

## Bước 2 — Chạy file cài đặt
- **Windows:** bấm đúp `setup-windows.bat`
- **macOS / Linux:** mở Terminal trong thư mục, chạy `bash setup-mac.sh`

File cài đặt tự động:
1. Cài Node.js 22 LTS nếu máy chưa có (Windows dùng winget, macOS dùng Homebrew)
2. Cài thư viện (`npm install`)
3. Tạo cấu hình mặc định (SQLite — không cần cài CSDL)
4. Đăng ký MCP **quote-manager** vào Claude Desktop (kết nối trực tiếp, không cần cài thêm gì)
5. Tạo lối tắt "Quote Manager" trên Desktop; tuỳ chọn chạy web cùng hệ điều hành

## Bước 3 — Khởi động lại Claude Desktop
**Thoát hẳn** Claude Desktop (Windows: chuột phải icon ở khay hệ thống → Quit; macOS: Cmd+Q) rồi mở lại.

## Bước 4 — Để Claude tự thiết lập
Trong Claude Desktop, mở cuộc trò chuyện mới và gõ:

> **Thiết lập Quote Manager giúp tôi**

(hoặc chọn prompt **"Thiết lập ban đầu Quote Manager"** trong menu ＋ / biểu tượng công cụ).
Claude sẽ tự kiểm tra và hỏi bạn từng bước bằng lời thường:
- Thông tin công ty, người ký, tài khoản ngân hàng
- Logo / con dấu / chữ ký (gửi file ảnh hoặc đường dẫn)
- Cơ sở dữ liệu: **mặc định dùng SQLite, không phải làm gì**. Nếu công ty có sẵn PostgreSQL/MySQL,
  chỉ cần đưa Claude tài khoản quản trị — Claude tự tạo database + tài khoản riêng, chép dữ liệu và chuyển sang ngay.
- Nhập danh sách sản phẩm (gửi file Excel/CSV/báo giá cũ cho Claude đọc và nhập)

## Dùng hằng ngày
- **Web:** bấm lối tắt "Quote Manager" → http://localhost:3950
- **Claude Desktop:** "Tạo báo giá cho anh Minh 10m² cửa Xingfa, mức giá đại lý, xuất PDF",
  "Báo giá BG-2026-0003 đổi số lượng thành 12 rồi gửi lại PDF", "Khách Minh đã đồng ý báo giá nào?",
  "Đổi mẫu báo giá sang màu đỏ, thêm logo to hơn"…

## Máy khác trong mạng LAN muốn dùng web
Mở `http://<IP máy này>:3950`. Nên đặt mật khẩu: mở file `.env`, bỏ dấu `#` ở dòng `APP_PASSWORD=` và điền mật khẩu, rồi khởi động lại web.

## Gỡ / sự cố
| Vấn đề | Cách xử lý |
|---|---|
| Claude Desktop không thấy công cụ báo giá | Thoát hẳn và mở lại; chạy lại `install-mcp.bat` (macOS: `node src/install-claude.js`) |
| Không xuất được PDF | Cài Google Chrome hoặc Microsoft Edge (Windows có sẵn Edge) |
| Cổng 3950 bị chiếm | Sửa `PORT=` trong `.env` |
| Gỡ MCP khỏi Claude Desktop | `node src/install-claude.js --uninstall` |
| Sao lưu dữ liệu | Chép thư mục `data\` (SQLite + PDF đã xuất) |

Tài liệu kỹ thuật: `README.md` (tính năng), `DEPLOY.md` (triển khai máy chủ, Docker, CSDL — dành cho kỹ thuật / Claude).
