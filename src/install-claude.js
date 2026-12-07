#!/usr/bin/env node
// Register Quote Manager as a LOCAL (stdio) MCP server in Claude Desktop – no proxy / mcp-remote needed:
// Claude Desktop starts `node src/mcp-stdio.js` itself and talks to it directly.
//   node src/install-claude.js              install / update
//   node src/install-claude.js --uninstall  remove
//   node src/install-claude.js --print      only print the JSON snippet
//   options: --name <server-name> (default quote-manager)  --config <path to claude_desktop_config.json>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './config.js';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : undefined; };
const NAME = opt('name') || 'quote-manager';
const entry = { command: process.execPath, args: [path.join(ROOT, 'src', 'mcp-stdio.js')] };

if (args.includes('--print')) {
  console.log(JSON.stringify({ mcpServers: { [NAME]: entry } }, null, 2));
  process.exit(0);
}

function candidates() {
  if (opt('config')) return [opt('config')];
  const home = os.homedir();
  const found = [];
  const scan = (dir) => { // newer Claude Desktop builds: <base>/Claude-Data/<id>/claude_desktop_config.json
    try { for (const d of fs.readdirSync(dir)) { const f = path.join(dir, d, 'claude_desktop_config.json'); if (fs.existsSync(f) || fs.existsSync(path.join(dir, d, 'config.json'))) found.push(f); } } catch { /* none */ }
  };
  let classic;
  if (process.platform === 'win32') {
    const appdata = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    scan(path.join(local, 'Claude-Data'));
    try { // Microsoft Store (MSIX) build
      for (const d of fs.readdirSync(path.join(local, 'Packages')).filter((x) => /^Claude_/i.test(x))) {
        const f = path.join(local, 'Packages', d, 'LocalCache', 'Roaming', 'Claude', 'claude_desktop_config.json');
        if (fs.existsSync(f)) found.push(f);
      }
    } catch { /* none */ }
    classic = path.join(appdata, 'Claude', 'claude_desktop_config.json');
  } else if (process.platform === 'darwin') {
    scan(path.join(home, 'Library', 'Application Support', 'Claude-Data'));
    classic = path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  } else {
    scan(path.join(home, '.config', 'Claude-Data'));
    classic = path.join(home, '.config', 'Claude', 'claude_desktop_config.json');
  }
  // write the classic location too when its folder exists (builds differ in which file they read)
  if (fs.existsSync(classic) || fs.existsSync(path.dirname(classic)) || !found.length) found.push(classic);
  return [...new Set(found)];
}

const uninstall = args.includes('--uninstall');
for (const file of candidates()) {
  let cfg = {};
  if (fs.existsSync(file)) {
    try { cfg = JSON.parse(fs.readFileSync(file, 'utf8') || '{}'); }
    catch (e) { console.error(`✗ ${file}: JSON lỗi (${e.message}) – bỏ qua, không sửa.`); continue; }
    fs.copyFileSync(file, file + '.bak');
  } else fs.mkdirSync(path.dirname(file), { recursive: true });
  cfg.mcpServers = cfg.mcpServers || {};
  if (uninstall) delete cfg.mcpServers[NAME];
  else cfg.mcpServers[NAME] = entry;
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
  console.log(`✓ ${uninstall ? 'Đã gỡ' : 'Đã đăng ký'} "${NAME}" → ${file}`);
}
if (!uninstall) {
  console.log(`\n  command: ${entry.command}\n  args:    ${entry.args[0]}`);
  console.log('\nThoát hẳn Claude Desktop (cả biểu tượng ở khay hệ thống) rồi mở lại để nạp MCP.');
}
