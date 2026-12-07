/* Danh mục nhà phân phối. Dùng helper của app.js. */
async function pageDistributors(main) {
  main.innerHTML = `<div class="page-head"><h1>${esc(t('nav_distributors'))}</h1>${can('distributors', 'create') ? '<button class="btn primary" id="dnew">＋ Thêm nhà phân phối</button>' : ''}</div>
    <div class="toolbar"><input type="text" id="ds" placeholder="Tìm mã, tên, SĐT, địa chỉ, mã cũ…" style="max-width:340px"></div><div id="dlist"></div>`;
  const load = guard(async () => {
    const rows = await api('GET', `/api/distributors?search=${encodeURIComponent($('#ds').value)}`);
    $('#dlist').innerHTML = rows.length ? `<div class="small muted" style="margin:4px 0">${rows.length} nhà phân phối</div><table class="list"><thead><tr><th>Mã</th><th>Tên</th><th>Điện thoại</th><th>Địa chỉ</th><th class="right">Phiếu BH</th><th class="right">Đang giữ</th></tr></thead><tbody>
      ${rows.map((d) => `<tr class="click" data-id="${d.id}"><td class="nowrap">${esc(d.code)}</td><td><b>${esc(d.name)}</b></td><td>${esc(d.phone || '')}</td><td class="small">${esc(d.address || '')}</td><td class="right">${d.warranty_count || ''}</td><td class="right">${d.at_npp || ''}</td></tr>`).join('')}</tbody></table>`
      : '<div class="card empty">Không có nhà phân phối nào.</div>';
    $$('#dlist tr.click').forEach((tr) => tr.onclick = () => openDistributor(rows.find((x) => String(x.id) === tr.dataset.id), load));
  });
  $('#ds').oninput = debounce(load);
  $('#dnew')?.addEventListener('click', () => openDistributor(null, load));
  load();
}
function openDistributor(d, done, preset = {}) {
  const id = d?.id, v = d || preset, write = can('distributors', id ? 'edit' : 'create');
  const f = (n, l, span) => `<label class="f" ${span ? 'style="grid-column: span 2"' : ''}><span>${l}</span><input type="text" name="${n}" value="${esc(v[n] || '')}" autocomplete="off"></label>`;
  const m = modal(id ? `${d.code} · ${d.name}` : 'Thêm nhà phân phối', `<div class="grid g2">${f('name', 'Tên nhà phân phối', 1)}${f('phone', 'Điện thoại')}${f('email', 'Email')}${f('address', 'Địa chỉ', 1)}</div>
    <label class="f"><span>Ghi chú nội bộ</span><textarea name="notes" rows="2">${esc(v.notes || '')}</textarea></label>
    ${v.extra?.ma_cu ? `<div class="small muted">Mã cũ: ${esc(v.extra.ma_cu)}</div>` : ''}
    ${id && d.warranty_count ? `<div class="small muted">Có ${d.warranty_count} phiếu bảo hành. Đổi tên ở đây thì các phiếu đổi tên theo.</div>` : ''}`,
  `${id && can('distributors', 'delete') ? `<button class="btn danger" id="ddel" style="margin-right:auto">${t('delete')}</button>` : ''}<button class="btn" data-close>${t('cancel')}</button>${write ? `<button class="btn primary" id="dsave">${t('save')}</button>` : ''}`);
  $('#dsave', m)?.addEventListener('click', guard(async () => { const r = await api(id ? 'PUT' : 'POST', `/api/distributors${id ? '/' + id : ''}`, formData(m)); toast(`${t('saved')} · ${r.code}`); m.remove(); done?.(r); }));
  $('#ddel', m)?.addEventListener('click', guard(async () => { if (!confirm(`Xoá nhà phân phối ${d.name}?`)) return; await api('DELETE', `/api/distributors/${id}`); toast(t('deleted')); m.remove(); done?.(); }));
}
