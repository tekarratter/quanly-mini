#!/usr/bin/env sh
# macOS / Linux launcher
cd "$(dirname "$0")"
[ -d node_modules ] || npm install --omit=dev
PORT="${PORT:-3950}"
( sleep 2; (command -v open >/dev/null && open "http://localhost:$PORT") || (command -v xdg-open >/dev/null && xdg-open "http://localhost:$PORT") ) >/dev/null 2>&1 &
exec node src/server.js
