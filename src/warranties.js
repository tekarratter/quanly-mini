// Quản lý bảo hành: nhận hàng bảo hành của khách → gửi nhà phân phối (NPP) → NPP trả về → trả khách.
// Trạng thái tự suy ra từ các mốc ngày (có thể đặt tay "Từ chối / không bảo hành").
import { T, get, all, run, tx, now } from './db.js';
import fs from 'node:fs';
import path from 'node:path';
import Mustache from 'mustache';
import { EXPORT_DIR } from './config.js';
import { fmtDate, fmtMoney, htmlToPdf } from './render.js';
import { AppError, getSettings, getAsset } from './services.js';
import { listDistributors, matchName, plain } from './distributors.js';

export const WARRANTY_STATUS = {
  received: 'Đã nhận – chờ gửi NPP',
  at_npp: 'Đang ở NPP',
  back: 'NPP đã trả – chờ trả khách',
  done: 'Đã trả khách',
  rejected: 'Từ chối / không BH',
};
// Đổi mới: npp = NPP đổi máy mới; shop = cửa hàng đổi trước, hàng lỗi vẫn gửi NPP; shop_keep = cửa hàng đổi, không gửi NPP
export const EXCHANGE_TYPES = { npp: 'NPP đổi hàng mới', shop: 'Cửa hàng đổi trước, hàng lỗi gửi NPP', shop_keep: 'Cửa hàng đổi, không gửi NPP' };
const isShop = (w) => w.exchange_type === 'shop' || w.exchange_type === 'shop_keep';
const EX_FIELDS = ['exchange_type', 'new_product', 'new_serial', 'new_warranty_until', 'exchange_diff', 'exchange_reason', 'stock_serial'];
const serials = (s) => String(s || '').split(/[,;\n]+/).map((x) => x.trim().toLowerCase()).filter((x) => x && x !== '-'); // "-" = máy không có serial, giữ chỗ để cặp cũ/mới khớp nhau
const FIELDS = ['customer_id', 'customer_name', 'customer_phone', 'product_name', 'qty', 'serial', 'defect', 'accessories', 'purchase_ref',
  'received_date', 'distributor', 'npp_ref', 'sent_date', 'npp_return_date', 'return_date', 'result', 'rejected', 'notes', 'customer_feedback', ...EX_FIELDS];
// Phiếu đã xong mà khách không phản hồi thì tự ẩn khỏi danh sách sau số ngày này (dữ liệu vẫn giữ để tra serial)
export const ARCHIVE_DAYS = 15;
const clean = (v) => (typeof v === 'string' ? v.trim() : v);
const today = () => new Date().toLocaleDateString('sv-SE');
const isId = (v) => /^\d+$/.test(String(v));
const daysBetween = (a, b) => (a ? Math.floor((new Date(String(b || today()).slice(0, 10)) - new Date(String(a).slice(0, 10))) / 86400000) : null);

export function statusOf(w) {
  if (Number(w.rejected) && !w.return_date) return 'rejected';
  // cửa hàng đổi trước: khách xong rồi nhưng hàng lỗi còn phải theo dõi với NPP
  if (w.exchange_type === 'shop' && w.return_date && !Number(w.rejected)) return w.npp_return_date ? 'done' : w.sent_date ? 'at_npp' : 'received';
  if (w.return_date) return 'done';
  if (w.npp_return_date) return 'back';
  if (w.sent_date) return 'at_npp';
  return 'received';
}
const parse = (r) => {
  if (!r) return r;
  const status = statusOf(r);
  // số ngày đang chờ ở bước hiện tại
  const waiting = status === 'received' ? daysBetween(r.received_date) : status === 'at_npp' ? daysBetween(r.sent_date) : status === 'back' ? daysBetween(r.npp_return_date) : null;
  // đếm từ ngày trả khách, hoặc ngày NPP trả hàng nếu công ty ứng hàng trước và NPP trả sau
  const closed = status === 'done' ? [r.return_date, isShop(r) ? r.npp_return_date : null].filter(Boolean).sort().pop() : null;
  const left = closed && !String(r.customer_feedback || '').trim() ? ARCHIVE_DAYS - daysBetween(closed) : null;
  return { ...r, archive_in_days: left, archived: left != null && left <= 0, exchange_diff: r.exchange_diff == null ? null : Number(r.exchange_diff), exchange_label: EXCHANGE_TYPES[r.exchange_type] || '', exchanged: !!r.exchange_type && !!r.return_date, qty: Number(r.qty) || 0, rejected: !!Number(r.rejected), status, status_label: WARRANTY_STATUS[status], waiting_days: waiting,
    total_days: daysBetween(r.received_date, r.return_date || today()) };
};

async function nextNumber(date) {
  const prefix = `BH-${String(date || today()).slice(0, 4)}-`;
  const rows = await all(`SELECT number FROM ${T.warranties} WHERE number LIKE ?`, [prefix + '%']);
  const max = rows.reduce((m, r) => Math.max(m, parseInt(r.number.slice(prefix.length), 10) || 0), 0);
  return prefix + String(max + 1).padStart(4, '0');
}

export async function listWarranties({ search = '', status = '', distributor = '', customer_id = null, limit = 500, hide_archived = '' } = {}) {
  const s = `%${String(search || '').trim().toLowerCase()}%`;
  const cid = customer_id ? Number(customer_id) : 0;
  const rows = (await all(`SELECT * FROM ${T.warranties}
    WHERE (LOWER(COALESCE(number,'')) LIKE ? OR LOWER(COALESCE(customer_name,'')) LIKE ? OR LOWER(COALESCE(customer_phone,'')) LIKE ?
      OR LOWER(COALESCE(product_name,'')) LIKE ? OR LOWER(COALESCE(serial,'')) LIKE ? OR LOWER(COALESCE(distributor,'')) LIKE ? OR LOWER(COALESCE(defect,'')) LIKE ? OR LOWER(COALESCE(new_product,'')) LIKE ? OR LOWER(COALESCE(new_serial,'')) LIKE ? OR LOWER(COALESCE(stock_serial,'')) LIKE ?)
      AND (? = '' OR distributor = ?) AND (? = 0 OR customer_id = ?)
    ORDER BY id DESC LIMIT ?`, [s, s, s, s, s, s, s, s, s, s, distributor || '', distributor || '', cid, cid, Number(limit)])).map(parse);
  if (status === 'archived') return rows.filter((r) => r.archived);
  return filterStatus(hide_archived === '1' ? rows.filter((r) => !r.archived) : rows, status);
}
function filterStatus(rows, status) {
  if (status === 'exchange') return rows.filter((r) => r.exchange_type);
  if (status === 'exchange_shop') return rows.filter(isShop);
  if (status === 'exchange_npp') return rows.filter((r) => r.exchange_type === 'npp');
  if (status === 'rejected') return rows.filter((r) => r.rejected);
  return status ? rows.filter((r) => r.status === status || (status === 'open' && !['done', 'rejected'].includes(r.status))) : rows;
}
export async function getWarranty(idOrNumber) {
  const r = isId(idOrNumber) ? await get(`SELECT * FROM ${T.warranties} WHERE id = ?`, [Number(idOrNumber)]) : await get(`SELECT * FROM ${T.warranties} WHERE number = ?`, [String(idOrNumber)]);
  if (!r) throw new AppError('Không tìm thấy phiếu bảo hành: ' + idOrNumber, 404);
  return parse(r);
}

function build(data, base = {}) {
  const rec = { ...base };
  for (const f of FIELDS) if (data[f] !== undefined) rec[f] = clean(data[f]) === '' ? null : clean(data[f]);
  rec.qty = Number(rec.qty ?? 1) || 1;
  rec.rejected = rec.rejected === true || rec.rejected === 1 || rec.rejected === '1' || rec.rejected === 'true' ? 1 : 0;
  if (!rec.product_name) throw new AppError('Chưa nhập tên hàng hoá');
  if (!rec.customer_name) throw new AppError('Chưa nhập khách hàng');
  if (!rec.received_date) rec.received_date = today();
  if (rec.exchange_type && !EXCHANGE_TYPES[rec.exchange_type]) throw new AppError('Kiểu đổi không hợp lệ: ' + Object.keys(EXCHANGE_TYPES).join(', '));
  if (!rec.exchange_type) {
    // bỏ đổi mới: ngày giao khách của lần đổi cũng bỏ theo
    if (isShop(base) && rec.return_date === base.return_date) rec.return_date = null;
    for (const f of EX_FIELDS) rec[f] = null;
  } else {
    if (rec.exchange_diff !== null && rec.exchange_diff !== undefined) { rec.exchange_diff = Number(rec.exchange_diff); if (!Number.isFinite(rec.exchange_diff)) throw new AppError('Tiền bù không hợp lệ'); }
    rec.new_product = rec.new_product || rec.product_name;
    if (isShop(rec) && !rec.return_date) rec.return_date = today();
    if (rec.exchange_type === 'npp' && rec.rejected) throw new AppError('NPP đã từ chối bảo hành thì không thể chọn "NPP đổi hàng mới"');
    if (rec.exchange_type === 'npp' && rec.return_date && !rec.npp_return_date) throw new AppError('Chưa có ngày NPP trả hàng mới về');
    const nl = serials(rec.new_serial);
    if (new Set(nl).size !== nl.length) throw new AppError('Serial mới bị nhập trùng nhau');
    if (nl.length > rec.qty) throw new AppError(`Có ${nl.length} serial mới nhưng phiếu chỉ có số lượng ${rec.qty}`);
    if (serials(rec.new_serial).some((x) => serials(rec.serial).includes(x))) throw new AppError('Serial hàng mới trùng serial hàng lỗi');
    if (rec.new_warranty_until && rec.return_date && rec.new_warranty_until < rec.return_date) throw new AppError('Hạn bảo hành mới không được trước ngày giao khách');
  }
  const chain = [['received_date', 'Ngày nhận BH'], ['sent_date', 'Ngày gửi NPP'], ['npp_return_date', 'Ngày NPP trả về']], last = ['return_date', 'Ngày trả khách'];
  if (isShop(rec) && rec.return_date < rec.received_date) throw new AppError(`Ngày đổi (${rec.return_date}) không được trước Ngày nhận BH (${rec.received_date})`);
  const order = isShop(rec) ? chain : [...chain, last]; // đổi trước thì khách nhận hàng trước cả khi gửi NPP
  for (let i = 1; i < order.length; i++) {
    const [k, label] = order[i];
    const prev = order.slice(0, i).reverse().find(([pk]) => rec[pk]);
    if (rec[k] && prev && String(rec[k]) < String(rec[prev[0]])) throw new AppError(`${label} (${rec[k]}) không được trước ${prev[1]} (${rec[prev[0]]})`);
  }
  return rec;
}
async function write(rec, id) {
  const ns = serials(rec.new_serial);
  if (ns.length) for (const o of await all(`SELECT number, new_serial FROM ${T.warranties} WHERE new_serial IS NOT NULL AND id <> ?`, [id || 0])) {
    const hit = serials(o.new_serial).find((x) => ns.includes(x));
    if (hit) throw new AppError(`Serial mới ${hit.toUpperCase()} đã giao ở phiếu ${o.number}`);
  }
  const cols = [...FIELDS, 'status'];
  rec.distributor = await matchName(rec.distributor) ?? null;
  rec.status = statusOf(rec);
  const vals = cols.map((c) => rec[c] ?? null);
  if (id) { await run(`UPDATE ${T.warranties} SET ${cols.map((c) => `${c} = ?`).join(', ')}, number = ?, updated_at = ? WHERE id = ?`, [...vals, rec.number, now(), id]); return id; }
  const ts = now();
  const r = await run(`INSERT INTO ${T.warranties} (number, created_at, updated_at, ${cols.join(', ')}) VALUES (?, ?, ?, ${cols.map(() => '?').join(', ')})`, [rec.number, ts, ts, ...vals]);
  return Number(r.id);
}
export async function createWarranty(data = {}) {
  return tx(async () => {
    const rec = build(data, { qty: 1, received_date: today() });
    rec.number = clean(data.number) || await nextNumber(rec.received_date);
    if (await get(`SELECT id FROM ${T.warranties} WHERE number = ?`, [rec.number])) throw new AppError('Số phiếu đã tồn tại: ' + rec.number);
    return getWarranty(await write(rec));
  });
}
export async function updateWarranty(id, data = {}) {
  return tx(async () => {
    const old = await getWarranty(id);
    const rec = build(data, { ...old, rejected: old.rejected ? 1 : 0 });
    rec.number = clean(data.number) || old.number;
    if (rec.number !== old.number && await get(`SELECT id FROM ${T.warranties} WHERE number = ? AND id <> ?`, [rec.number, old.id])) throw new AppError('Số phiếu đã tồn tại: ' + rec.number);
    return getWarranty(await write(rec, old.id));
  });
}
/** Ghi nhanh một mốc: step = sent | npp_return | return, date mặc định hôm nay */
export async function warrantyStep(id, step, { date, distributor, result } = {}) {
  const key = { sent: 'sent_date', npp_return: 'npp_return_date', return: 'return_date' }[step];
  if (!key) throw new AppError('Bước không hợp lệ: sent | npp_return | return');
  const patch = { [key]: date || today() };
  if (distributor) patch.distributor = distributor;
  if (result) patch.result = result;
  return updateWarranty(id, patch);
}
/** Ghi đổi mới. type = npp | shop | shop_keep; delivered=false (chỉ npp): NPP đã đổi nhưng chưa giao khách. */
export async function exchangeWarranty(id, { type, date, delivered = true, serial, new_product, new_serial, new_warranty_until, exchange_diff, exchange_reason } = {}) {
  const w = await getWarranty(id);
  if (w.exchange_type) throw new AppError('Phiếu này đã ghi đổi mới. Mở phiếu để sửa');
  if (w.status === 'done') throw new AppError('Phiếu đã trả khách. Hãy lập phiếu mới nếu khách gửi lại');
  if (!EXCHANGE_TYPES[type]) throw new AppError('Chọn kiểu đổi: ' + Object.keys(EXCHANGE_TYPES).join(' | '));
  const d = date || today(), patch = { exchange_type: type, serial, new_product, new_serial, new_warranty_until, exchange_diff, exchange_reason, result: 'Đổi mới' };
  if (type === 'npp') {
    if (!w.sent_date) throw new AppError('Chưa gửi NPP nên không thể ghi "NPP đổi hàng mới"');
    if (!w.npp_return_date) patch.npp_return_date = d;
    if (delivered) patch.return_date = d;
  } else patch.return_date = d;
  return updateWarranty(id, patch);
}
const SLIP = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><style>body{font:13pt/1.5 "Times New Roman",serif;color:#000;margin:0}h1{text-align:center;font-size:17pt;margin:18px 0 0}.c{text-align:center}table{width:99.5%;border-collapse:collapse;margin:12px 0}th,td{overflow-wrap:anywhere;border:1px solid #000;padding:6px 8px;text-align:left;vertical-align:top}.s td{border:0;text-align:center;width:50%;padding-bottom:90px}</style></head><body>
<div style="display:flex;gap:14px;align-items:center">{{#logo}}<img src="{{{logo}}}" alt="" style="height:22mm;max-width:45mm;object-fit:contain">{{/logo}}<div><b>{{S.company_name}}</b><br>{{S.company_address}}{{#S.company_phone}}<br>Điện thoại: {{S.company_phone}}{{/S.company_phone}}</div></div>
<h1>BIÊN BẢN ĐỔI HÀNG BẢO HÀNH</h1><div class="c">Phiếu: {{w.number}} · Ngày đổi: {{date}}</div>
<p>Khách hàng: <b>{{w.customer_name}}</b>{{#w.customer_phone}} · Điện thoại: {{w.customer_phone}}{{/w.customer_phone}}<br>Ngày nhận bảo hành: {{received}}{{#w.purchase_ref}} · Chứng từ mua: {{w.purchase_ref}}{{/w.purchase_ref}}</p>
<table><tr><th></th><th>Hàng lỗi thu lại</th><th>Hàng mới giao khách</th></tr><tr><td>Tên hàng</td><td>{{w.product_name}}</td><td>{{w.new_product}}</td></tr>{{#pairs}}<tr><td>Serial{{n}}</td><td>{{old}}</td><td>{{new}}</td></tr>{{/pairs}}<tr><td>Số lượng</td><td>{{qty}}</td><td>{{qty}}</td></tr></table>
<p>{{#w.defect}}Tình trạng lỗi: {{w.defect}}<br>{{/w.defect}}{{#w.accessories}}Phụ kiện kèm theo: {{w.accessories}}<br>{{/w.accessories}}{{#w.exchange_reason}}Lý do đổi: {{w.exchange_reason}}<br>{{/w.exchange_reason}}{{#pay}}Khách bù thêm: <b>{{pay}}</b><br>{{/pay}}{{#refund}}Hoàn lại khách: <b>{{refund}}</b><br>{{/refund}}{{#until}}Hàng mới bảo hành đến: <b>{{until}}</b>{{/until}}</p>
<p>Hai bên đã kiểm tra và giao nhận đủ hàng.</p><table class="s"><tr><td><b>Khách hàng</b><br><i>(Ký, ghi rõ họ tên)</i></td><td><b>Bên giao</b><br><i>(Ký, ghi rõ họ tên)</i></td></tr></table></body></html>`;
export async function exportExchangePdf(id) {
  const w = await getWarranty(id);
  if (!w.exchange_type) throw new AppError('Phiếu chưa ghi đổi mới');
  if (!w.return_date) throw new AppError('Chưa giao hàng mới cho khách nên chưa in được biên bản');
  const m = (n) => fmtMoney(n) + 'đ';
  const st = await getSettings();
  const cut = (s) => (s ? String(s).split(/[,;\n]+/).map((x) => x.trim()) : []), os = cut(w.serial), ns = cut(w.new_serial), k = Math.max(os.length, ns.length, 1);
  const pairs = Array.from({ length: k }, (_, i) => ({ n: k > 1 ? ' ' + (i + 1) : '', old: os[i] || '', new: ns[i] || '' }));
  const html = Mustache.render(SLIP, { pairs, S: st, logo: await logoSrc(st), w, qty: fmtMoney(w.qty), date: fmtDate(w.return_date), received: fmtDate(w.received_date), until: w.new_warranty_until ? fmtDate(w.new_warranty_until) : '', pay: w.exchange_diff > 0 ? m(w.exchange_diff) : '', refund: w.exchange_diff < 0 ? m(-w.exchange_diff) : '' });
  const buffer = await htmlToPdf(html, { margin: { top: '20mm', right: '15mm', bottom: '20mm', left: '25mm' } });
  const file = path.join(EXPORT_DIR, `DoiHang_${String(w.number).replace(/[^\w-]+/g, '-')}.pdf`);
  fs.mkdirSync(EXPORT_DIR, { recursive: true }); fs.writeFileSync(file, buffer);
  return { file, filename: path.basename(file), size: buffer.length, buffer, warranty: w };
}
// ---------- phiếu nhận bảo hành (biên nhận cho khách) ----------
async function logoSrc(S) {
  const l = String(S.company_logo || '').trim();
  if (!l || /^(https?:|data:)/i.test(l)) return l;
  try { const a = await getAsset(l); return `data:${a.mime};base64,${a.data}`; } catch { return ''; }
}
const RECEIPT_SIZES = {
  a5: { label: 'A5 ngang', page: 'A5 landscape', margin: '8mm 10mm', font: '10.5pt', h1: '15pt', logo: '17mm', sign: '17mm' },
  a4: { label: 'A4 dọc', page: 'A4', margin: '15mm 15mm 15mm 18mm', font: '12.5pt', h1: '19pt', logo: '24mm', sign: '28mm' },
};
const RECEIPT = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><style>
@page{size:{{z.page}};margin:{{z.margin}}}*{box-sizing:border-box}body{font:{{z.font}}/1.35 "Times New Roman",serif;color:#000;margin:0}
.hd{display:flex;gap:12px;align-items:center;border-bottom:1.5px solid #000;padding-bottom:6px}.hd img{height:{{z.logo}};max-width:45mm;object-fit:contain}.hd b{font-size:1.08em}
h1{text-align:center;font-size:{{z.h1}};margin:8px 0 0}.c{text-align:center}.info{display:grid;grid-template-columns:1.6fr 1fr;gap:1px 14px;margin:8px 0}
table{width:99.5%;border-collapse:collapse}th,td{border:1px solid #000;padding:3px 6px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{font-weight:bold;text-align:center;overflow-wrap:normal}tr{break-inside:avoid}
.n{text-align:center;white-space:nowrap}.note{margin:7px 0;font-style:italic}.sg{display:grid;grid-template-columns:1fr 1fr;text-align:center;break-inside:avoid}.sg div{padding-bottom:{{z.sign}}}</style></head><body>
<div class="hd">{{#logo}}<img src="{{{logo}}}" alt="">{{/logo}}<div><b>{{S.company_name}}</b><br>{{S.company_address}}{{#S.company_phone}}<br>Điện thoại: {{S.company_phone}}{{/S.company_phone}}{{#S.company_email}} · Email: {{S.company_email}}{{/S.company_email}}</div></div>
<h1>PHIẾU NHẬN BẢO HÀNH</h1><div class="c">{{#one}}Số phiếu: <b>{{one}}</b> · {{/one}}Ngày nhận: <b>{{date}}</b>{{^one}}<br>Số phiếu: <b>{{numbers}}</b>{{/one}}</div>
<div class="info"><div>Khách hàng: <b>{{w.customer_name}}</b></div><div>Điện thoại: <b>{{w.customer_phone}}</b></div>{{#address}}<div>Địa chỉ: {{address}}</div>{{/address}}{{#w.purchase_ref}}<div>Số HĐ / ngày mua: {{w.purchase_ref}}</div>{{/w.purchase_ref}}</div>
<table><tr><th style="width:6%;padding:3px 1px">STT</th><th style="width:27%">Tên hàng</th><th style="width:6%">SL</th><th style="width:20%">Serial</th><th>Tình trạng lỗi</th><th style="width:19%">Phụ kiện kèm</th></tr>
{{#items}}<tr><td class="n">{{i}}</td><td>{{product_name}}{{#many}}<br><small>{{number}}</small>{{/many}}</td><td class="n">{{q}}</td><td>{{serial}}</td><td>{{defect}}</td><td>{{accessories}}</td></tr>{{/items}}</table>
<div style="break-inside:avoid"><div class="note">Quý khách vui lòng giữ phiếu này và mang theo khi nhận lại hàng.</div>
<div class="sg"><div><b>Khách hàng</b><br><i>(Ký, ghi rõ họ tên)</i></div><div><b>Người nhận hàng</b><br><i>(Ký, ghi rõ họ tên)</i></div></div></div></body></html>`;
/** Các phiếu cùng khách, cùng ngày nhận (kể cả phiếu đang xem). */
export async function sameVisit(id) {
  const w = await getWarranty(id);
  const rows = (await all(`SELECT * FROM ${T.warranties} WHERE received_date = ? ORDER BY id`, [w.received_date])).map(parse);
  const k = (x) => `${String(x.customer_name || '').trim().toLowerCase()}|${String(x.customer_phone || '').replace(/\D/g, '')}`;
  return rows.filter((x) => x.id === w.id || (w.customer_id && x.customer_id ? x.customer_id === w.customer_id : k(x) === k(w)));
}
/** size = a5 | a4; all = gộp các món khách gửi cùng ngày */
export async function exportReceiptPdf(id, { size = 'a5', all: merge = false } = {}) {
  const z = RECEIPT_SIZES[String(size).toLowerCase()];
  if (!z) throw new AppError('Khổ giấy: a5 hoặc a4');
  const w = await getWarranty(id), list = merge ? await sameVisit(id) : [w], S = await getSettings();
  const c = w.customer_id ? await get(`SELECT address FROM ${T.customers} WHERE id = ?`, [w.customer_id]) : null;
  const small = z === RECEIPT_SIZES.a5 && list.length > 2; // nhiều món: thu nhỏ để vừa một tờ A5
  const html = Mustache.render(RECEIPT, { z: small ? { ...z, font: '9pt', h1: '13pt', logo: '13mm', sign: '14mm', margin: '6mm 10mm' } : z, one: list.length === 1 ? w.number : '', S, w, logo: await logoSrc(S), address: c?.address || '', date: fmtDate(w.received_date), numbers: list.map((x) => x.number).join(', '),
    items: list.map((x, i) => ({ ...x, i: i + 1, q: fmtMoney(x.qty), many: list.length > 1 })) });
  const buffer = await htmlToPdf(html);
  const file = path.join(EXPORT_DIR, `PhieuNhanBH_${String(w.number).replace(/[^\w-]+/g, '-')}_${String(size).toUpperCase()}.pdf`);
  fs.mkdirSync(EXPORT_DIR, { recursive: true }); fs.writeFileSync(file, buffer);
  return { file, filename: path.basename(file), size: buffer.length, buffer, warranty: w };
}
export async function deleteWarranty(id) {
  const w = await getWarranty(id);
  await run(`DELETE FROM ${T.warranties} WHERE id = ?`, [w.id]);
  return { ok: true };
}
export async function warrantyMeta() {
  const rows = (await all(`SELECT * FROM ${T.warranties}`)).map(parse), live = rows.filter((r) => !r.archived);
  const c = (s) => filterStatus(live, s).length;
  // danh mục nhà phân phối + tên đã ghi trên phiếu mà chưa có trong danh mục
  const npp_list = (await listDistributors({ limit: 5000 })).map((d) => ({ code: d.code, name: d.name, phone: d.phone }));
  const known = new Set(npp_list.map((d) => plain(d.name)));
  const used = [...new Set(rows.map((r) => r.distributor).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  for (const u of used) if (!known.has(plain(u))) npp_list.push({ code: '', name: u, phone: '' });
  const distributors = used; // dùng để lọc: chỉ NPP đã có phiếu
  return {
    statuses: WARRANTY_STATUS, archive_days: ARCHIVE_DAYS, exchange_types: EXCHANGE_TYPES, distributors, npp_list,
    stats: { n: rows.length, received: c('received'), at_npp: c('at_npp'), back: c('back'), done: c('done'), rejected: c('rejected'), exchange_shop: c('exchange_shop'), exchange_npp: c('exchange_npp'), archived: rows.length - live.length,
      overdue: rows.filter((r) => r.status === 'at_npp' && r.waiting_days > 14).length },
  };
}
