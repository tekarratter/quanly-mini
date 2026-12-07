// Danh mục nhà phân phối (NPP): dùng cho ô "Gửi BH nhà phân phối" trong quản lý bảo hành.
// Phiếu bảo hành lưu TÊN nhà phân phối; đổi tên ở đây thì các phiếu đang dùng tên cũ đổi theo.
import { T, get, all, run, tx, now } from './db.js';
import { AppError } from './services.js';

export const distributorCode = (id) => 'NPP-' + String(id).padStart(4, '0');
export const plain = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
const FIELDS = ['name', 'phone', 'email', 'address', 'notes', 'extra'];
const J = (s) => { try { return s && typeof s === 'string' ? JSON.parse(s) : s || {}; } catch { return {}; } };
const clean = (v) => (typeof v === 'string' ? v.trim() || null : v);
const out = (r) => ({ ...r, code: distributorCode(r.id), extra: J(r.extra) });

export async function listDistributors({ search = '', limit = 1000 } = {}) {
  const used = new Map();
  for (const w of await all(`SELECT distributor, status FROM ${T.warranties} WHERE distributor IS NOT NULL`)) {
    const u = used.get(w.distributor) || { n: 0, open: 0 };
    u.n++; if (w.status === 'at_npp') u.open++;
    used.set(w.distributor, u);
  }
  const s = plain(search), d = /^[\d .+()-]+$/.test(s) ? s.replace(/\D/g, '') : '';
  return (await all(`SELECT * FROM ${T.distributors} ORDER BY id`)).map(out)
    .map((r) => ({ ...r, warranty_count: used.get(r.name)?.n || 0, at_npp: used.get(r.name)?.open || 0 }))
    .filter((r) => !s || [r.code, r.name, r.phone, r.email, r.address, r.extra?.ma_cu].some((v) => plain(v).includes(s)) || (d.length > 2 && String(r.phone || '').replace(/\D/g, '').includes(d)))
    .slice(0, Number(limit) || 1000);
}
export async function getDistributor(id) {
  const r = await get(`SELECT * FROM ${T.distributors} WHERE id = ?`, [Number(id)]);
  if (!r) throw new AppError('Không tìm thấy nhà phân phối', 404);
  return out(r);
}
export async function saveDistributor(data = {}) {
  return tx(async () => {
    const old = data.id ? await getDistributor(data.id) : null;
    const rec = {};
    for (const f of FIELDS) if (data[f] !== undefined) rec[f] = f === 'extra' ? JSON.stringify(data.extra || {}) : clean(data[f]);
    if ((!old || 'name' in rec) && !rec.name) throw new AppError('Chưa nhập tên nhà phân phối');
    if (rec.name) {
      const dup = (await all(`SELECT id, name FROM ${T.distributors}`)).find((x) => Number(x.id) !== Number(old?.id) && plain(x.name) === plain(rec.name));
      if (dup) throw new AppError(`Đã có nhà phân phối này: ${distributorCode(dup.id)} ${dup.name}`);
    }
    const cols = Object.keys(rec), vals = Object.values(rec), ts = now();
    if (!old) {
      const r = await run(`INSERT INTO ${T.distributors} (${[...cols, 'created_at', 'updated_at'].join(', ')}) VALUES (${[...cols, 1, 2].map(() => '?').join(', ')})`, [...vals, ts, ts]);
      return getDistributor(r.id);
    }
    await run(`UPDATE ${T.distributors} SET ${[...cols, 'updated_at'].map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...vals, ts, old.id]);
    if (rec.name && rec.name !== old.name) await run(`UPDATE ${T.warranties} SET distributor = ? WHERE distributor = ?`, [rec.name, old.name]);
    return getDistributor(old.id);
  });
}
export async function deleteDistributor(id) {
  const r = await getDistributor(id);
  const n = Number((await get(`SELECT COUNT(*) AS n FROM ${T.warranties} WHERE distributor = ?`, [r.name])).n);
  if (n) throw new AppError(`Đang có ${n} phiếu bảo hành gửi nhà phân phối này nên không xoá được`);
  await run(`DELETE FROM ${T.distributors} WHERE id = ?`, [r.id]);
  return { ok: true };
}
/** Tên gõ tay khớp danh mục (không phân biệt dấu, hoa thường) hoặc là mã NPP-xxxx → lấy đúng tên trong danh mục. */
export async function matchName(name) {
  const s = plain(name);
  if (!s) return name;
  const hit = (await all(`SELECT id, name FROM ${T.distributors}`)).find((x) => plain(x.name) === s || distributorCode(x.id).toLowerCase() === s);
  return hit ? hit.name : name;
}
