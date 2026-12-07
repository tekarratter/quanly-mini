// Telegram: thông báo thay đổi + báo cáo ngày/tuần. Theo dõi CSDL nên bắt được cả thay đổi do Claude (MCP) thực hiện.
// Không bao giờ gửi giá vốn / lãi.
import { T, all, get, db } from './db.js';
import { AppError } from './services.js';
import { STATUS_LABEL } from './render.js';
import { CONTRACT_STATUS } from './contracts.js';
import { HANDOVER_STATUS } from './handovers.js';
import { listWarranties } from './warranties.js';
import { sys, saveSys, createBackup, restoring } from './system.js';

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const money = (n) => `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(n) || 0))}đ`;
const day = (d = new Date()) => d.toLocaleDateString('sv-SE');
const hm = () => new Date().toLocaleTimeString('sv-SE').slice(0, 5);
const API = process.env.TELEGRAM_API || 'https://api.telegram.org';

export async function call(method, body = {}, token = sys().telegram.token) {
  if (!token) throw new AppError('Chưa nhập token bot Telegram');
  let r;
  try { r = await fetch(`${API}/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) }); }
  catch { throw new AppError('Không kết nối được Telegram', 502); } // không in lỗi gốc: có thể chứa token
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new AppError(`Telegram: ${j.description || 'lỗi ' + r.status}`, 400);
  return j.result;
}
export async function send(text) {
  const { chats } = sys().telegram;
  if (!chats.length) throw new AppError('Chưa chọn nơi nhận Telegram');
  let ok = 0, err = null;
  for (const c of chats) { try { await call('sendMessage', { chat_id: c.id, text: text.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true }); ok++; } catch (e) { err = e; } }
  if (!ok) throw err;
  return { sent: ok, total: chats.length, error: err?.message || '' };
}
export async function notify(event, text) {
  const t = sys().telegram;
  if (!t.token || !t.chats.length || !t.events[event]) return;
  try { await send(text); } catch (e) { console.error('[telegram]', e.message); }
}
export async function saveTelegram(b) {
  const patch = {};
  if (b.clear) return publicTelegram(saveSys('telegram', { token: '', chats: [] }));
  if (b.token) {
    const token = String(b.token).trim();
    if (!/^\d{5,}:[\w-]{30,}$/.test(token)) throw new AppError('Token không đúng dạng 123456:ABC…');
    await call('getMe', {}, token);
    patch.token = token;
  }
  if (Array.isArray(b.chats)) patch.chats = b.chats.filter((c) => /^-?\d+$/.test(String(c.id))).map((c) => ({ id: String(c.id), name: String(c.name || c.id).slice(0, 80) }));
  if (b.events) patch.events = Object.fromEntries(Object.keys(sys().telegram.events).map((k) => [k, !!b.events[k]]));
  if (b.daily) patch.daily = { enabled: !!b.daily.enabled, time: String(b.daily.time) };
  if (b.daily && !/^([01]\d|2[0-3]):[0-5]\d$/.test(patch.daily.time)) throw new AppError('Giờ không hợp lệ (dạng HH:MM)');
  if (b.weekly) patch.weekly = { enabled: !!b.weekly.enabled };
  return publicTelegram(saveSys('telegram', patch));
}
export const publicTelegram = ({ token, ...t } = sys().telegram) => ({ ...t, has_token: !!token });
/** Các cuộc trò chuyện đã nhắn cho bot gần đây, để quản trị viên chọn nơi nhận. */
export async function findChats() {
  const m = new Map();
  for (const u of await call('getUpdates', { limit: 100 })) {
    const c = (u.message || u.my_chat_member || u.channel_post)?.chat;
    if (c) m.set(String(c.id), { id: String(c.id), name: c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || String(c.id) });
  }
  return [...m.values()];
}

// ---------- báo cáo ----------
export async function report(days = 1) {
  const from = new Date(); from.setDate(from.getDate() - (days - 1));
  const f = day(from);
  const inRange = (x) => String(x.created_at || '').slice(0, 10) >= f;
  const quotes = await all(`SELECT number, customer_name, status, total, created_at FROM ${T.quotes}`);
  const q = quotes.filter(inRange), acc = q.filter((x) => x.status === 'accepted');
  const contracts = await all(`SELECT number, status, total, paid_amount, created_at FROM ${T.contracts}`);
  const c = contracts.filter(inRange);
  const debt = contracts.filter((x) => ['signed', 'delivered'].includes(x.status)).reduce((s, x) => s + Math.max(0, (Number(x.total) || 0) - (Number(x.paid_amount) || 0)), 0);
  const ho = Number((await get(`SELECT COUNT(*) AS n FROM ${T.handovers} WHERE status = 'pending'`)).n);
  const w = await listWarranties({ status: 'open', limit: 5000 });
  const late = w.filter((x) => x.status === 'at_npp' && x.waiting_days > 14);
  const sum = (a) => money(a.reduce((s, x) => s + (Number(x.total) || 0), 0));
  return [
    `📊 <b>Báo cáo ${days === 1 ? 'ngày ' + day() : `${days} ngày (từ ${f})`}</b>`,
    `📄 Báo giá mới: <b>${q.length}</b> · ${sum(q)}`,
    `   Trong đó khách đã đồng ý: <b>${acc.length}</b> · ${sum(acc)}`,
    `⏳ Đang chờ khách trả lời: <b>${quotes.filter((x) => x.status === 'sent').length}</b>`,
    `📝 Hợp đồng mới: <b>${c.length}</b> · ${sum(c)}`,
    `💰 Hợp đồng chưa thu đủ: <b>${money(debt)}</b>`,
    `🤝 Biên bản chờ bàn giao: <b>${ho}</b>`,
    `🛠️ Bảo hành chưa xong: <b>${w.length}</b>${late.length ? ` · ⚠️ ${late.length} phiếu ở NPP quá 14 ngày` : ''}`,
    ...late.slice(0, 5).map((x) => `   • ${esc(x.number)} ${esc(x.customer_name)} – ${esc(x.product_name)} (${x.waiting_days} ngày)`),
  ].join('\n');
}

// ---------- theo dõi thay đổi ----------
const W_LABEL = { received: 'Đã nhận, chờ gửi NPP', at_npp: 'Đang ở NPP', back: 'NPP đã trả, chờ trả khách', done: 'Đã trả khách', rejected: 'Từ chối bảo hành' };
const KINDS = {
  quotes: { icon: '📄', name: 'báo giá', labels: STATUS_LABEL, sql: () => `SELECT id, number, status, total, customer_name AS who FROM ${T.quotes}` },
  contracts: { icon: '📝', name: 'hợp đồng', labels: CONTRACT_STATUS, sql: () => `SELECT id, number, status, total, buyer_name AS who FROM ${T.contracts}` },
  handovers: { icon: '🤝', name: 'biên bản bàn giao', labels: HANDOVER_STATUS, sql: () => `SELECT id, number, status, receiver_name AS who FROM ${T.handovers}` },
  warranties: { icon: '🛠️', name: 'phiếu bảo hành', labels: W_LABEL, sql: () => `SELECT id, number, status, customer_name AS who, product_name AS item, exchange_type AS ex, new_product, new_serial FROM ${T.warranties}` },
};
let seen = null, seenDb = null;
const snapshot = async () => { const o = {}; for (const [k, v] of Object.entries(KINDS)) o[k] = new Map((await all(v.sql())).map((r) => [r.id, r])); return o; };
export function resetWatch() { seen = null; }
export async function watchOnce() {
  if (restoring) { seen = null; return; }
  const cur = await snapshot();
  if (!seen || seenDb !== db) { seen = cur; seenDb = db; return; }
  const old = seen; seen = cur;
  for (const [k, v] of Object.entries(KINDS)) {
    const L = (s) => esc(v.labels[s] || s), msgs = [];
    const line = (r) => `<b>${esc(r.number)}</b> · ${esc(r.who || '')}${r.item ? ' · ' + esc(r.item) : ''}${r.total != null ? ' · ' + money(r.total) : ''}`;
    for (const [id, r] of cur[k]) {
      const o = old[k].get(id);
      if (!o) msgs.push(`${v.icon} <b>Mới:</b> ${v.name} ${line(r)} · ${L(r.status)}`);
      else if (r.ex && !o.ex) msgs.push(`🔁 <b>Đổi mới</b> ${line(r)}\n   Hàng mới: ${esc(r.new_product)}${r.new_serial ? ' · S/N ' + esc(r.new_serial) : ''}`);
      else if (o.status !== r.status) msgs.push(`${v.icon} ${v.name} ${line(r)}\n   ${L(o.status)} → <b>${L(r.status)}</b>`);
      else if (Number(o.total) !== Number(r.total) && r.total != null) msgs.push(`${v.icon} ${v.name} ${line(r)}\n   Giá trị cũ: ${money(o.total)}`);
    }
    for (const [id, o] of old[k]) if (!cur[k].has(id)) msgs.push(`🗑️ <b>Đã xoá</b> ${v.name} ${line(o)}`);
    if (msgs.length) await notify(k, msgs.slice(0, 10).join('\n\n') + (msgs.length > 10 ? `\n\n… và ${msgs.length - 10} thay đổi khác` : ''));
  }
}

// ---------- lịch chạy ----------
const retryAt = {};
async function scheduled(key, due, fn) {
  if (!due || (retryAt[key] || 0) > Date.now()) return;
  try { await fn(); } catch (e) { retryAt[key] = Date.now() + 5 * 60_000; console.error(`[${key}]`, e.message); if (key === 'backup') await notify('backup', `⚠️ Sao lưu tự động bị lỗi: ${esc(e.message)}`); }
}
export function startJobs() {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await watchOnce();
      const t = sys().telegram, b = sys().backup, d = day(), ready = !!t.token && t.chats.length > 0;
      await scheduled('daily', ready && t.daily.enabled && t.last_daily !== d && hm() >= t.daily.time, async () => { await send(await report(1)); saveSys('telegram', { last_daily: d }); });
      await scheduled('weekly', ready && t.weekly.enabled && new Date().getDay() === 1 && t.last_weekly !== d && hm() >= '08:00', async () => { await send(await report(7)); saveSys('telegram', { last_weekly: d }); });
      await scheduled('backup', b.enabled && b.last !== d && hm() >= b.time && !restoring, async () => {
        const r = await createBackup('tudong'); saveSys('backup', { last: d });
        await notify('backup', `💾 Đã sao lưu tự động: ${esc(r.name)}${r.warning ? '\n⚠️ ' + esc(r.warning) : ''}`);
      });
    } catch (e) { console.error('[jobs]', e.message); } finally { busy = false; }
  };
  tick();
  return setInterval(tick, 20_000);
}
