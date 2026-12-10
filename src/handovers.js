// Biên bản bàn giao (BBBG): lưu kèm báo giá / hợp đồng, tự tạo khi khách đồng ý báo giá, in PDF / Word theo mẫu BBBG DataPower,
// lưu kèm file biên bản đã ký (scan / ảnh / docx).
import fs from 'node:fs';
import path from 'node:path';
import Mustache from 'mustache';
import { T, get, all, run, tx, now } from './db.js';
import { ROOT, DATA_DIR, EXPORT_DIR } from './config.js';
import { fmtMoney, fmtDate, htmlToPdf } from './render.js';
import { AppError, getSettings, getQuote } from './services.js';

export const HANDOVER_STATUS = { pending: 'Chờ bàn giao', delivered: 'Đã bàn giao', signed: 'Đã nhận bản ký' };
const DOTS = '……………………';
const FILE_DIR = path.join(DATA_DIR, 'handovers');
const TEMPLATE_FILE = path.join(ROOT, 'templates', 'bbbg.html');

const J = (s, d) => { if (s && typeof s === 'object') return s; try { return s ? JSON.parse(s) : d; } catch { return d; } };
const clean = (v) => (typeof v === 'string' ? v.trim() : v);
const isId = (v) => /^\d+$/.test(String(v));
const pad2 = (n) => String(Number(n) || 0).padStart(2, '0');
const today = () => new Date().toLocaleDateString('sv-SE');

const FIELDS = ['quote_id', 'contract_id', 'customer_id', 'status', 'handover_date', 'ref_text', 'place', 'receiver_name', 'receiver_rep', 'receiver_position',
  'receiver_phone', 'giver_rep', 'giver_position', 'giver_dept', 'notes'];
const parse = (r) => (r ? { ...r, items: J(r.items, []), extra: J(r.extra, {}), status_label: HANDOVER_STATUS[r.status] || r.status, has_file: !!r.file_path } : r);
const normItem = (it) => ({ name: String(it.name || '').trim(), unit: it.unit || '', qty: Number(it.qty ?? 1) || 0, note: it.note || '' });

async function nextNumber(date) {
  const prefix = `BBBG-${String(date || today()).slice(0, 4)}-`;
  const rows = await all(`SELECT number FROM ${T.handovers} WHERE number LIKE ?`, [prefix + '%']);
  const max = rows.reduce((m, r) => Math.max(m, parseInt(r.number.slice(prefix.length), 10) || 0), 0);
  return prefix + String(max + 1).padStart(4, '0');
}

export async function listHandovers({ search = '', status = '', quote_id = null, customer_id = null, limit = 300 } = {}) {
  const s = `%${String(search || '').trim().toLowerCase()}%`;
  const qid = quote_id ? Number(quote_id) : 0, cid = customer_id ? Number(customer_id) : 0;
  return (await all(`SELECT h.id, h.number, h.quote_id, h.contract_id, h.customer_id, h.status, h.handover_date, h.ref_text, h.place, h.receiver_name, h.receiver_rep,
      h.items, h.file_name, h.file_path, h.created_at, h.updated_at, q.number AS quote_number, q.total AS quote_total, c.number AS contract_number
    FROM ${T.handovers} h LEFT JOIN ${T.quotes} q ON q.id = h.quote_id LEFT JOIN ${T.contracts} c ON c.id = h.contract_id
    WHERE (LOWER(COALESCE(h.number,'')) LIKE ? OR LOWER(COALESCE(h.receiver_name,'')) LIKE ? OR LOWER(COALESCE(h.items,'')) LIKE ? OR LOWER(COALESCE(q.number,'')) LIKE ? OR LOWER(COALESCE(c.number,'')) LIKE ?)
      AND (? = '' OR h.status = ?) AND (? = 0 OR h.quote_id = ?) AND (? = 0 OR h.customer_id = ?)
    ORDER BY h.id DESC LIMIT ?`, [s, s, s, s, s, status || '', status || '', qid, qid, cid, cid, Number(limit)]))
    .map((r) => { const p = parse(r); return { ...p, item_count: p.items.length, items: undefined }; });
}
export async function getHandover(idOrNumber) {
  const r = isId(idOrNumber) ? await get(`SELECT * FROM ${T.handovers} WHERE id = ?`, [Number(idOrNumber)]) : await get(`SELECT * FROM ${T.handovers} WHERE number = ?`, [String(idOrNumber)]);
  if (!r) throw new AppError('Không tìm thấy biên bản bàn giao: ' + idOrNumber, 404);
  return parse(r);
}

function build(data, base = {}) {
  const rec = { ...base };
  for (const f of FIELDS) if (data[f] !== undefined) rec[f] = clean(data[f]) === '' && /_id$/.test(f) ? null : clean(data[f]);
  if (rec.status && !HANDOVER_STATUS[rec.status]) throw new AppError('Trạng thái không hợp lệ: ' + Object.keys(HANDOVER_STATUS).join(', '));
  if (data.items !== undefined) rec.items = (data.items || []).map(normItem).filter((x) => x.name);
  rec.items = rec.items || [];
  if (data.extra && typeof data.extra === 'object') rec.extra = { ...(base.extra || {}), ...data.extra };
  rec.extra = rec.extra || {};
  return rec;
}
async function write(rec, id) {
  const cols = [...FIELDS, 'items', 'extra', 'file_name', 'file_path'];
  const vals = cols.map((c) => (c === 'items' || c === 'extra' ? JSON.stringify(rec[c] || (c === 'items' ? [] : {})) : rec[c] ?? null));
  if (id) { await run(`UPDATE ${T.handovers} SET ${cols.map((c) => `${c} = ?`).join(', ')}, number = ?, updated_at = ? WHERE id = ?`, [...vals, rec.number, now(), id]); return id; }
  const ts = now();
  const r = await run(`INSERT INTO ${T.handovers} (number, created_at, updated_at, ${cols.join(', ')}) VALUES (?, ?, ?, ${cols.map(() => '?').join(', ')})`, [rec.number, ts, ts, ...vals]);
  return Number(r.id);
}

export async function createHandover(data = {}) {
  return tx(async () => {
    const S = await getSettings();
    const base = { status: 'pending', handover_date: today(), giver_rep: S.signer_name || '', giver_position: S.signer_title || '', giver_dept: 'Kinh Doanh' };
    const rec = build(data, base);
    rec.number = clean(data.number) || await nextNumber(rec.handover_date);
    if (await get(`SELECT id FROM ${T.handovers} WHERE number = ?`, [rec.number])) throw new AppError('Số biên bản đã tồn tại: ' + rec.number);
    return getHandover(await write(rec));
  });
}
export async function updateHandover(id, data = {}) {
  return tx(async () => {
    const old = await getHandover(id);
    const rec = build(data, old);
    rec.number = clean(data.number) || old.number;
    if (rec.number !== old.number && await get(`SELECT id FROM ${T.handovers} WHERE number = ? AND id <> ?`, [rec.number, old.id])) throw new AppError('Số biên bản đã tồn tại: ' + rec.number);
    return getHandover(await write(rec, old.id));
  });
}
export async function deleteHandover(id) {
  const h = await getHandover(id);
  if (h.file_path && h.file_path.startsWith(FILE_DIR) && fs.existsSync(h.file_path)) fs.rmSync(h.file_path, { force: true });
  await run(`DELETE FROM ${T.handovers} WHERE id = ?`, [h.id]);
  return { ok: true };
}

/** Dữ liệu biên bản lấy từ báo giá (và hợp đồng của báo giá nếu có). Hàng tặng (giá 0) ghi "tặng kèm". */
async function fromQuoteData(q) {
  const contract = await get(`SELECT id, number, buyer_name, buyer_address, buyer_phone FROM ${T.contracts} WHERE quote_id = ? AND status <> 'cancelled' ORDER BY id DESC LIMIT 1`, [q.id]);
  const items = (q.items || []).map((it) => {
    const free = !(Number(it.unit_price) > 0) && !/tặng/i.test(it.name);
    return { name: it.name, unit: it.unit || '', qty: it.qty, note: free ? 'tặng kèm' : '' };
  });
  return {
    quote_id: q.id, contract_id: contract?.id || null, customer_id: q.customer_id || null,
    ref_text: contract ? `hợp đồng số ${contract.number}` : `báo giá số ${q.number}`,
    receiver_name: contract?.buyer_name || q.customer_company || q.customer_name || '',
    // người ký nhận thực tế thường khác người đại diện ký HĐ → để trống (in dòng chấm) cho điền tay
    receiver_rep: '', receiver_position: '',
    receiver_phone: contract?.buyer_phone || q.customer_phone || '',
    place: contract?.buyer_address || q.customer_address || '', items,
  };
}
export async function handoverFromQuote(quoteId, extra = {}) {
  const q = await getQuote(quoteId);
  return createHandover({ ...(await fromQuoteData(q)), ...extra });
}
/** Gọi sau khi lưu báo giá: báo giá "Khách đồng ý" mà chưa có biên bản → tự tạo biên bản (chờ bàn giao). */
export async function ensureHandoverForQuote(q) {
  if (!q || q.status !== 'accepted') return null;
  const ex = await get(`SELECT id FROM ${T.handovers} WHERE quote_id = ? LIMIT 1`, [q.id]);
  if (ex) return null;
  return handoverFromQuote(q.id, { notes: `Tự tạo khi báo giá ${q.number} chuyển sang "Khách đồng ý".` });
}
/** Gọi sau khi tạo hợp đồng từ báo giá: biên bản của báo giá đó ghi "theo hợp đồng số …" */
export async function linkContractToHandovers(contract) {
  if (!contract?.quote_id) return;
  const rows = await all(`SELECT id, ref_text FROM ${T.handovers} WHERE quote_id = ? AND contract_id IS NULL`, [contract.quote_id]);
  for (const r of rows) {
    const ref = /^báo giá số /i.test(r.ref_text || '') || !r.ref_text ? `hợp đồng số ${contract.number}` : r.ref_text;
    await run(`UPDATE ${T.handovers} SET contract_id = ?, ref_text = ?, updated_at = ? WHERE id = ?`, [contract.id, ref, now(), r.id]);
  }
}

// ---------- file biên bản đã ký ----------
export async function attachHandoverFile(id, { filename, data, path: srcPath } = {}) {
  const h = await getHandover(id);
  fs.mkdirSync(FILE_DIR, { recursive: true });
  let buf, name;
  if (srcPath) { if (!fs.existsSync(srcPath)) throw new AppError('Không thấy file: ' + srcPath); buf = fs.readFileSync(srcPath); name = path.basename(srcPath); }
  else { if (!data) throw new AppError('Thiếu nội dung file'); buf = Buffer.from(String(data).replace(/^data:[^,]*,/, ''), 'base64'); name = filename || 'bien-ban'; }
  name = name.replace(/[\\/:*?"<>|]+/g, '_');
  const file = path.join(FILE_DIR, `${h.id}_${name}`);
  if (h.file_path && h.file_path !== file && h.file_path.startsWith(FILE_DIR) && fs.existsSync(h.file_path)) fs.rmSync(h.file_path, { force: true });
  fs.writeFileSync(file, buf);
  await run(`UPDATE ${T.handovers} SET file_name = ?, file_path = ?, updated_at = ? WHERE id = ?`, [name, file, now(), h.id]);
  return getHandover(h.id);
}
export async function removeHandoverFile(id) {
  const h = await getHandover(id);
  if (h.file_path && h.file_path.startsWith(FILE_DIR) && fs.existsSync(h.file_path)) fs.rmSync(h.file_path, { force: true });
  await run(`UPDATE ${T.handovers} SET file_name = NULL, file_path = NULL, updated_at = ? WHERE id = ?`, [now(), h.id]);
  return getHandover(h.id);
}
export async function handoverFile(id) {
  const h = await getHandover(id);
  if (!h.file_path || !fs.existsSync(h.file_path)) throw new AppError('Biên bản chưa có file đính kèm', 404);
  return { file: h.file_path, filename: h.file_name || path.basename(h.file_path), buffer: fs.readFileSync(h.file_path) };
}

// ---------- render ----------
export function handoverTemplateHtml() { return fs.readFileSync(TEMPLATE_FILE, 'utf8'); }
export async function handoverView(h, settings) {
  const S = settings || await getSettings();
  const or = (v) => (v === undefined || v === null || String(v).trim() === '' ? DOTS : String(v));
  const d = h.handover_date ? new Date(String(h.handover_date).slice(0, 10) + 'T00:00:00') : null;
  const ok = d && !isNaN(d);
  const giver = h.giver_rep || S.signer_name || '';
  const pos = h.giver_position || S.signer_title || '';
  const short = /giám đốc/i.test(pos) ? 'GĐ. ' : '';
  return {
    seller: { name: S.company_name, address: S.company_address, phone: S.company_phone, tax_code: S.company_tax_code },
    h: {
      number: h.number, ref_text: h.ref_text || '', has_ref: !!h.ref_text, day: ok ? pad2(d.getDate()) : DOTS, month: ok ? pad2(d.getMonth() + 1) : DOTS, year: ok ? d.getFullYear() : DOTS,
      date: ok ? fmtDate(h.handover_date) : '', place: or(h.place), receiver_name: or(h.receiver_name), receiver_rep: or(h.receiver_rep), receiver_position: or(h.receiver_position),
      receiver_phone: h.receiver_phone || '', giver_rep: giver, giver_rep_upper: or(String(giver).toUpperCase()), giver_position: or(pos), giver_dept: h.giver_dept || '',
      giver_sign: giver ? `${short}${String(giver).toUpperCase()}` : '', receiver_sign: h.receiver_rep ? String(h.receiver_rep).toUpperCase() : '',
    },
    items: (h.items || []).map((it, i) => ({ ...it, index: i + 1, qty_fmt: fmtMoney(it.qty) })),
    settings: S,
  };
}
export async function renderHandoverHtml(idOrH) {
  const h = typeof idOrH === 'object' ? idOrH : await getHandover(idOrH);
  return Mustache.render(handoverTemplateHtml(), await handoverView(h));
}
const fileBase = (h) => `BBBG_${String(h.number).replace(/[\\/:*?"<>|\s]+/g, '-')}${h.receiver_name ? '_' + String(h.receiver_name).replace(/^(CÔNG TY|CTY)\s+(TNHH|CP|CỔ PHẦN)?\s*/i, '').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 40) : ''}`;
export async function exportHandoverPdf(id) {
  const h = await getHandover(id);
  const pdf = await htmlToPdf(await renderHandoverHtml(h), { margin: { top: '20mm', right: '15mm', bottom: '20mm', left: '25mm' } });
  const file = path.join(EXPORT_DIR, `${fileBase(h)}.pdf`);
  fs.writeFileSync(file, pdf);
  return { file, filename: path.basename(file), size: pdf.length, buffer: pdf, handover: h };
}
export async function exportHandoverDoc(id) {
  const h = await getHandover(id);
  let html = await renderHandoverHtml(h);
  const wordCss = `<style>@page WordSection1 { size: 21cm 29.7cm; margin: 20mm 15mm 20mm 25mm; } div.WordSection1 { page: WordSection1; } body { padding: 0 !important; width: auto !important; }</style>`;
  html = html.replace(/<html[^>]*>/i, '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">')
    .replace(/<\/head>/i, `${wordCss}</head>`).replace(/<body([^>]*)>/i, '<body$1><div class="WordSection1">').replace(/<\/body>/i, '</div></body>');
  const buf = Buffer.from('﻿' + html, 'utf8');
  const file = path.join(EXPORT_DIR, `${fileBase(h)}.doc`);
  fs.writeFileSync(file, buf);
  return { file, filename: path.basename(file), size: buf.length, buffer: buf, handover: h };
}
export async function handoverStats() {
  const r = await get(`SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END),0) AS pending,
    COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END),0) AS delivered, COALESCE(SUM(CASE WHEN status = 'signed' THEN 1 ELSE 0 END),0) AS signed,
    COALESCE(SUM(CASE WHEN file_path IS NOT NULL AND file_path <> '' THEN 1 ELSE 0 END),0) AS with_file FROM ${T.handovers}`);
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)]));
}
