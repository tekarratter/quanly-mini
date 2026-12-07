#!/usr/bin/env node
// Build a distributable zip:  node pack.mjs   →  ../quote-manager-release/quote-manager-<version>.zip
// Excludes node_modules, data, .env, .claude. Refuses to pack files with broken Vietnamese encoding (mojibake).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const OUT_DIR = path.resolve(ROOT, '..', 'quote-manager-release');
const NAME = `quote-manager-${pkg.version}`;
const STAGE = path.join(OUT_DIR, NAME);
const SKIP = new Set(['node_modules', 'data', '.env', '.claude', '.git']);
const TEXT = /\.(js|mjs|json|html|css|md|bat|sh|vbs|yml|example|gitignore|dockerignore)$|Dockerfile$/;
const MOJIBAKE = /Ã[\u0080-ÿ]|áº|á»|Ä[\u0080-¿]|Æ°/;

fs.rmSync(STAGE, { recursive: true, force: true });
fs.mkdirSync(STAGE, { recursive: true });
const bad = [];
(function copy(src, dst) {
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP.has(e.name) || e.name === path.basename(OUT_DIR)) continue;
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) { fs.mkdirSync(d, { recursive: true }); copy(s, d); continue; }
    if (TEXT.test(e.name) && e.name !== 'pack.mjs' && MOJIBAKE.test(fs.readFileSync(s, 'utf8'))) bad.push(path.relative(ROOT, s));
    fs.copyFileSync(s, d);
  }
})(ROOT, STAGE);
if (bad.length) { console.error('✗ Lỗi mã hoá tiếng Việt trong:', bad.join(', ')); process.exit(1); }

const zip = path.join(OUT_DIR, NAME + '.zip');
fs.rmSync(zip, { force: true });
if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', NAME + '.zip', NAME], { cwd: OUT_DIR });
else execFileSync('zip', ['-qr', zip, NAME], { cwd: OUT_DIR });
fs.rmSync(STAGE, { recursive: true, force: true });
console.log(`✓ ${zip} (${Math.round(fs.statSync(zip).size / 1024)} KB)`);
