// Runtime configuration: read from .env (next to package.json) and process env.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENV_FILE = path.join(ROOT, '.env');
if (fs.existsSync(ENV_FILE)) { try { process.loadEnvFile(ENV_FILE); } catch { /* ignore */ } }

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
export const EXPORT_DIR = path.join(DATA_DIR, 'exports');
fs.mkdirSync(EXPORT_DIR, { recursive: true });

export const config = {
  port: Number(process.env.PORT || 3950),
  host: process.env.HOST || '0.0.0.0',
  publicUrl: process.env.PUBLIC_URL || '',
  appPassword: process.env.APP_PASSWORD || '',
  apiToken: process.env.API_TOKEN || '',
  db: dbConfigFromEnv(process.env),
};

export function dbConfigFromEnv(env) {
  const url = env.DATABASE_URL || '';
  let client = (env.DB_CLIENT || '').toLowerCase();
  if (!client) client = /^postgres/.test(url) ? 'postgres' : /^(mysql|mariadb)/.test(url) ? 'mysql' : 'sqlite';
  if (client === 'pg' || client === 'postgresql') client = 'postgres';
  if (client === 'mariadb') client = 'mysql';
  return {
    client,
    url,
    sqliteFile: env.SQLITE_FILE || path.join(DATA_DIR, 'quotes.db'),
    prefix: env.DB_TABLE_PREFIX ?? '',
    schema: env.DB_SCHEMA || '',
    ssl: /^(1|true|yes|require)$/i.test(env.DB_SSL || ''),
  };
}

/** Update keys in .env (keeps other lines and comments). */
export function writeEnv(updates) {
  let lines = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/) : [];
  for (const [k, v] of Object.entries(updates)) {
    const line = v === null || v === undefined ? null : `${k}=${/[\s#"']/.test(String(v)) ? JSON.stringify(String(v)) : v}`;
    const i = lines.findIndex((l) => l.replace(/^#\s*/, '').startsWith(k + '=') && !l.startsWith('#'));
    if (i >= 0) { if (line === null) lines.splice(i, 1); else lines[i] = line; }
    else if (line !== null) lines.push(line);
  }
  fs.writeFileSync(ENV_FILE, lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n');
}

/** Database config as currently written in .env (used to follow changes made by another process, e.g. MCP). */
export async function dbConfigFromEnvFile() {
  const { parseEnv } = await import('node:util');
  const env = fs.existsSync(ENV_FILE) ? parseEnv(fs.readFileSync(ENV_FILE, 'utf8')) : {};
  return dbConfigFromEnv({ DATA_DIR: process.env.DATA_DIR, ...env });
}

export function maskUrl(url) {
  return String(url || '').replace(/(\/\/[^:/@]+:)([^@]*)@/, '$1****@');
}
