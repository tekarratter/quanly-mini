#!/usr/bin/env node
// Copy all data from the current database (.env) to another one.
//   node src/migrate.js --to-client postgres --to-url postgres://user:pass@host:5432/db [--to-prefix qm_] [--to-schema quotes] [--ssl] [--save-env]
//   node src/migrate.js --test --to-client mysql --to-url mysql://user:pass@host:3306/db
import { config, dbConfigFromEnv, writeEnv } from './config.js';
import { testConnection, copyData } from './db.js';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : undefined; };
const flag = (n) => args.includes('--' + n);
const target = dbConfigFromEnv({
  DB_CLIENT: opt('to-client'), DATABASE_URL: opt('to-url'), SQLITE_FILE: opt('to-sqlite'),
  DB_TABLE_PREFIX: opt('to-prefix') ?? '', DB_SCHEMA: opt('to-schema'), DB_SSL: flag('ssl') ? 'true' : '',
});
if (!opt('to-client')) { console.error('Thiếu --to-client (sqlite | postgres | mysql)'); process.exit(1); }

console.log('Kiểm tra kết nối đích…');
console.log(await testConnection(target));
if (flag('test')) process.exit(0);
console.log(`Chép dữ liệu ${config.db.client} → ${target.client}…`);
await copyData(config.db, target);
if (flag('save-env')) {
  writeEnv({ DB_CLIENT: target.client, DATABASE_URL: target.url || null, SQLITE_FILE: opt('to-sqlite') || null, DB_TABLE_PREFIX: target.prefix || null, DB_SCHEMA: target.schema || null, DB_SSL: target.ssl ? 'true' : null });
  console.log('Đã ghi .env – khởi động lại ứng dụng.');
}
console.log('Xong.');
process.exit(0);
