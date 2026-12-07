#!/usr/bin/env node
// MCP over stdio – for Claude Desktop / Claude Code on the same machine as the data.
// Uses the same database configuration (.env) as the web server.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { config } from './config.js';
import { initDb } from './db.js';
import { buildMcpServer } from './mcp.js';
import { closeBrowser } from './render.js';

// stdout is the protocol channel: route logs to stderr
console.log = (...a) => console.error(...a);

await initDb();
const server = buildMcpServer({ baseUrl: config.publicUrl || `http://localhost:${config.port}` });
await server.connect(new StdioServerTransport());
const stop = async () => { await closeBrowser(); process.exit(0); };
process.stdin.on('close', stop);
process.on('SIGINT', stop); process.on('SIGTERM', stop);
