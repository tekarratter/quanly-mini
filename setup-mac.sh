#!/usr/bin/env bash
# Cài đặt Quote Manager trên macOS / Linux:  bash setup-mac.sh
set -e
cd "$(dirname "$0")"
echo "== CÀI ĐẶT QUOTE MANAGER =="; echo "Thư mục: $PWD"

node_ok() { command -v node >/dev/null && node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"; }
if ! node_ok; then
  echo "[1/4] Cần Node.js ≥ 22.13"
  if [ "$(uname)" = "Darwin" ] && command -v brew >/dev/null; then brew install node
  elif command -v apt-get >/dev/null; then curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
  else echo "  ! Cài Node.js LTS từ https://nodejs.org rồi chạy lại."; exit 1; fi
else echo "[1/4] Node.js $(node -v) – OK"; fi

echo "[2/4] npm install…"; npm install --omit=dev --no-audit --no-fund
[ -f .env ] || { cp .env.example .env; echo "[3/4] Đã tạo .env (SQLite, cổng 3950)"; }
echo "[4/4] Đăng ký MCP cho Claude Desktop…"; node src/install-claude.js
chmod +x start.sh

if [ "$(uname)" = "Darwin" ]; then
  read -r -p "Chạy web cùng macOS (LaunchAgent)? [y/N] " a
  if [[ "$a" =~ ^[Yy]$ ]]; then
    P="$HOME/Library/LaunchAgents/vn.quote-manager.plist"
    cat > "$P" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>vn.quote-manager</string>
  <key>ProgramArguments</key><array><string>$(command -v node)</string><string>$PWD/src/server.js</string></array>
  <key>WorkingDirectory</key><string>$PWD</string>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$PWD/data/server.log</string><key>StandardErrorPath</key><string>$PWD/data/server.log</string>
</dict></plist>
EOF
    mkdir -p data; launchctl unload "$P" 2>/dev/null || true; launchctl load "$P"; echo "  Đã bật LaunchAgent."
  fi
fi
echo; echo "XONG. Web: ./start.sh (http://localhost:3950)"
echo "Claude Desktop: thoát hẳn (Cmd+Q) rồi mở lại, hỏi \"liệt kê các báo giá\" để kiểm tra."
