/* Quản lý bảo hành: nhận hàng BH của khách → gửi NPP → NPP trả về → trả khách. Dùng helper của app.js ($, api, modal, guard, toast…). */
const WMETA = { statuses: {}, distributors: [], npp_list: [], stats: {} };
async function loadWMeta() { Object.assign(WMETA, await api('GET', '/api/warranties/meta')); }
const wBadge = (w) => `<span class="badge wst-${w.status}">${esc(WMETA.statuses[w.status] || w.status)}</span>`;
const W_NEXT = { received: ['sent', '📦 Gửi NPP'], at_npp: ['npp_return', '↩ NPP đã trả'], back: ['return', '✅ Trả khách'], rejected: ['return', '✅ Trả khách'] };
const wToday = () => new Date().toLocaleDateString('sv-SE');

async function pageWarranties(main) {
  await loadWMeta();
  const st = WMETA.stats || {};
  main.innerHTML = `<div class="page-head"><h1>${esc(t('nav_warranties'))}</h1>
      <button class="btn primary" id="wnew">＋ Nhận hàng bảo hành</button></div>
    <p class="small muted" style="margin:-6px 0 12px">Quy trình: <b>Nhận hàng của khách</b> → <b>Gửi NPP</b> → <b>NPP trả về</b> → <b>Trả khách</b>. Trạng thái tự đổi theo các ngày đã nhập; bấm nút ở cuối dòng để ghi nhanh bước tiếp theo là hôm nay.</p>
    <div class="stats" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr))">
      <div class="stat"><span class="muted small">Chờ gửi NPP</span><b>${st.received || 0}</b></div>
      <div class="stat"><span class="muted small">Đang ở NPP${st.overdue ? ` · <span style="color:var(--danger)">${st.overdue} quá 14 ngày</span>` : ''}</span><b>${st.at_npp || 0}</b></div>
      <div class="stat"><span class="muted small">NPP đã trả – chờ trả khách</span><b>${st.back || 0}</b></div>
    </div>
    <div class="stats" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr))">
      ${[['done', 'Đã trả khách'], ['exchange_shop', 'Công ty ứng hàng đổi mới'], ['exchange_npp', 'Hãng / NPP đổi mới'], ['rejected', 'Từ chối bảo hành']].map(([k, l]) => `<div class="stat" data-wf="${k}" style="cursor:pointer" title="Bấm để xem danh sách"><span class="muted small">${l}</span><b>${st[k] || 0}</b></div>`).join('')}
    </div>
    <p class="small muted">Phiếu đã trả khách tự ẩn sau ${WMETA.archive_days || 15} ngày nếu khách không phản hồi.${st.archived ? ` Đang ẩn ${st.archived} phiếu, xem ở mục “Đã tự ẩn”.` : ''}</p>
    <div class="toolbar">
      <input type="text" id="ws" placeholder="Tìm số phiếu, khách, SĐT, hàng hoá, serial, NPP…" style="max-width:340px">
      <select id="wst" style="max-width:220px"><option value="open">Chưa xong</option><option value="exchange_shop">Công ty ứng hàng đổi mới</option><option value="exchange_npp">Hãng / NPP đổi mới</option><option value="">Mọi trạng thái</option>${Object.entries(WMETA.statuses).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}<option value="archived">Đã tự ẩn</option></select>
      <select id="wnpp" style="max-width:220px"><option value="">Mọi NPP</option>${WMETA.distributors.map((d) => `<option>${esc(d)}</option>`).join('')}</select>
    </div>
    <div id="wlist"></div>`;
  $('#wnew').onclick = () => openWarrantyEditor();
  const dcell = (d, extra = '') => d ? `${fdate(d)}${extra}` : '<span class="muted">—</span>';
  const load = guard(async () => {
    const rows = await api('GET', `/api/warranties?search=${encodeURIComponent($('#ws').value)}&hide_archived=1&status=${$('#wst').value}&distributor=${encodeURIComponent($('#wnpp').value)}`);
    $('#wlist').innerHTML = rows.length ? `<table class="list"><thead><tr><th>Số phiếu</th><th>Khách hàng</th><th>Hàng hoá · Serial</th><th class="right">SL</th><th>Tình trạng</th>
        <th>Nhận BH</th><th>Gửi NPP</th><th>NPP trả</th><th>Trả khách</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${rows.map((w) => {
        const nx = W_NEXT[w.status];
        const late = w.status === 'at_npp' && w.waiting_days > 14;
        return `<tr class="click" data-id="${w.id}">
        <td class="nowrap"><b>${esc(w.number)}</b></td>
        <td>${esc(w.customer_name || '')}${w.customer_phone ? `<div class="small muted">${esc(w.customer_phone)}</div>` : ''}</td>
        <td>${esc(w.product_name)}${w.serial ? `<div class="small muted">S/N: ${esc(w.serial)}</div>` : ''}${w.exchange_type ? `<div class="small" style="color:var(--ok)">🔁 ${w.new_product !== w.product_name ? esc(w.new_product || '') + ' · ' : ''}S/N mới: ${w.new_serial ? esc(w.new_serial) : '<span style="color:var(--warn)">chưa nhập</span>'}</div>${w.stock_serial ? `<div class="small muted">S/N NPP trả: ${esc(w.stock_serial)}</div>` : ''}` : ''}</td>
        <td class="right">${money(w.qty)}</td>
        <td class="small">${esc(w.defect || '')}</td>
        <td class="nowrap small">${dcell(w.received_date)}</td>
        <td class="small">${w.distributor ? `<b>${esc(w.distributor)}</b><br>` : ''}${dcell(w.sent_date)}</td>
        <td class="nowrap small">${dcell(w.npp_return_date)}${w.result ? `<div class="muted">${esc(w.result)}</div>` : ''}</td>
        <td class="nowrap small">${dcell(w.return_date)}</td>
        <td>${wBadge(w)}${w.rejected && w.status !== 'rejected' ? '<div class="small" style="color:var(--danger)">Từ chối bảo hành</div>' : ''}${w.archived ? '<div class="small muted">Đã tự ẩn</div>' : w.archive_in_days != null ? `<div class="small muted">Tự ẩn sau ${w.archive_in_days} ngày</div>` : ''}${w.customer_feedback ? `<div class="small" style="color:var(--warn)">Khách: ${esc(w.customer_feedback)}</div>` : ''}${w.exchange_type ? `<div class="small" style="color:var(--ok)">${w.exchanged ? 'Đã đổi cho khách' : 'Đổi mới, chờ giao khách'}</div>` : ''}${w.waiting_days != null ? `<div class="small ${late ? '' : 'muted'}" ${late ? 'style="color:var(--danger)"' : ''}>${w.waiting_days} ngày</div>` : ''}</td>
        <td class="nowrap right">${nx ? `<button class="btn sm" data-step="${nx[0]}" data-stop>${nx[1]}</button>` : ''}
          <button class="btn sm" data-act="rc" data-stop title="In phiếu nhận bảo hành cho khách">🖨 Phiếu nhận</button>
          ${!w.exchange_type && w.status !== 'done' ? '<button class="btn sm" data-act="ex" data-stop>🔁 Đổi mới</button>' : ''}${w.exchanged ? `<a class="btn sm" href="/api/warranties/${w.id}/pdf" target="_blank" data-stop>In BB</a>` : ''}
          <button class="btn sm danger" data-act="del" data-stop>✕</button></td></tr>`; }).join('')}</tbody></table>`
      : `<div class="card empty">Không có phiếu bảo hành nào. Bấm “Nhận hàng bảo hành” để lập phiếu.</div>`;
    $$('#wlist tr.click').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('[data-stop]')) return; openWarrantyEditor(tr.dataset.id); });
    $$('#wlist [data-step]').forEach((b) => b.onclick = guard(async () => {
      const id = b.closest('tr').dataset.id, step = b.dataset.step;
      const w = rows.find((x) => String(x.id) === id);
      const body = {};
      if (step === 'sent' && !w.distributor) return askNpp(w, async (d) => { await api('POST', `/api/warranties/${id}/step/sent`, { distributor: d }); toast(t('saved')); window._reloadWarranties?.full(); });
      if (step === 'npp_return') { const r = prompt('Kết quả NPP trả về (vd: Đã sửa / Đổi mới / Từ chối…) – có thể để trống', w.result || ''); if (r === null) return; body.result = r; }
      await api('POST', `/api/warranties/${id}/step/${step}`, body); toast(t('saved')); window._reloadWarranties?.full();
    }));
    $$('#wlist [data-act=rc]').forEach((b) => b.onclick = guard(() => openReceipt(b.closest('tr').dataset.id)));
    $$('#wlist [data-act=ex]').forEach((b) => b.onclick = () => openExchange(rows.find((x) => String(x.id) === b.closest('tr').dataset.id)));
    $$('#wlist [data-act=del]').forEach((b) => b.onclick = guard(async () => {
      if (!confirm(t('confirm_delete'))) return;
      await api('DELETE', `/api/warranties/${b.closest('tr').dataset.id}`); toast(t('deleted')); window._reloadWarranties?.full();
    }));
  });
  $$('[data-wf]').forEach((el) => el.onclick = () => { $('#wst').value = el.dataset.wf; load(); });
  $('#ws').oninput = debounce(load); $('#wst').onchange = load; $('#wnpp').onchange = load;
  window._reloadWarranties = { list: load, full: () => { if (location.hash.startsWith('#warranties')) pageWarranties(main); } };
  load();
}

const wProducts = () => api('GET', '/api/warranties/products').catch(() => []);
/* Ô nhập tên hàng: gợi ý từ danh mục sản phẩm (tìm không dấu theo tên, mã), vẫn gõ tay được */
function attachProducts(el, prods, { what = 'sản phẩm', onNew } = {}) {
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const wrap = document.createElement('div'), dd = document.createElement('div');
  wrap.className = 'search-wrap'; dd.className = 'dropdown hidden'; el.autocomplete = 'off';
  el.before(wrap); wrap.append(el, dd);
  const list = prods.map((p) => ({ ...p, k: norm(`${p.code || ''} ${p.name}`) }));
  let rows = [], at = -1;
  const hide = () => { dd.classList.add('hidden'); at = -1; };
  const pick = (p) => { el.value = p.name; hide(); };
  const show = (all) => {
    const words = all ? [] : norm(el.value).split(/\s+/).filter(Boolean);
    const hit = list.filter((p) => words.every((x) => p.k.includes(x)));
    rows = hit.slice(0, 30); at = -1;
    dd.innerHTML = rows.map((p, i) => `<div class="opt" data-i="${i}"><div class="grow"><b>${esc(p.name)}</b><div class="small muted">${esc([p.code, p.category].filter(Boolean).join(' · '))}</div></div></div>`).join('')
      + (hit.length > rows.length ? `<div class="small muted" style="padding:6px 10px">Còn ${hit.length - rows.length} ${what}, gõ thêm để lọc</div>` : '')
      + (!hit.length && words.length ? '<div class="small muted" style="padding:6px 10px">Không có trong danh mục. Vẫn lưu được tên vừa gõ.</div>' : '')
      + (onNew ? `<div class="opt" data-new style="color:var(--accent)"><b>＋ Thêm ${what}${el.value.trim() && !hit.some((p) => p.name === el.value) ? ` “${esc(el.value.trim())}”` : ''}</b></div>` : '');
    dd.classList.toggle('hidden', !dd.innerHTML);
    $$('.opt', dd).forEach((o) => o.onmousedown = (e) => { e.preventDefault(); if ('new' in o.dataset) { hide(); onNew(el.value.trim(), (p) => { list.unshift({ ...p, k: norm(`${p.code || ''} ${p.name}`) }); pick(p); }); } else pick(rows[o.dataset.i]); });
  };
  el.addEventListener('focus', () => show(list.some((p) => p.name === el.value)));
  el.addEventListener('input', () => show());
  el.addEventListener('blur', () => setTimeout(hide, 150));
  el.addEventListener('keydown', (e) => {
    if (dd.classList.contains('hidden') || !rows.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      $$('.opt', dd).forEach((o, i) => { o.style.background = i === at ? 'var(--hover, rgba(127,127,127,.2))' : ''; if (i === at) o.scrollIntoView({ block: 'nearest' }); });
    } else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); pick(rows[at]); } else if (e.key === 'Escape') { e.stopPropagation(); hide(); }
  });
}
const nppPicks = () => WMETA.npp_list.map((d) => ({ code: d.code, name: d.name, category: d.phone || (d.code ? '' : 'chưa có trong danh mục') }));
const attachNpp = (el) => attachProducts(el, nppPicks(), { what: 'nhà phân phối',
  onNew: can('distributors', 'create') ? (name, done) => openDistributor(null, (r) => { WMETA.npp_list.unshift(r); done(r); }, { name: WMETA.npp_list.some((d) => d.code && d.name === name) ? '' : name }) : null });
/* Hỏi nhà phân phối khi bấm "Gửi NPP" mà phiếu chưa ghi */
function askNpp(w, done) {
  const m = modal(`Gửi nhà phân phối · ${w.number}`, `<div class="small"><b>${esc(w.product_name)}</b> · ${esc(w.customer_name || '')}</div><label class="f"><span>Gửi bảo hành cho nhà phân phối nào?</span><input type="text" name="distributor" placeholder="Gõ tên hoặc mã NPP"></label><div style="height:170px"></div>`,
    `<button class="btn" data-close>${t('cancel')}</button><button class="btn primary" id="nppgo">Ghi đã gửi hôm nay</button>`);
  const el = $('[name=distributor]', m); attachNpp(el);
  $('#nppgo', m).onclick = guard(async () => { if (!el.value.trim()) throw new Error('Chưa chọn nhà phân phối'); await done(el.value.trim()); m.remove(); });
}
async function openWarrantyEditor(id, preset = {}) {
  await loadWMeta();
  const [w, customers, prods] = await Promise.all([
    id ? api('GET', `/api/warranties/${id}`) : Promise.resolve({ qty: 1, received_date: wToday(), ...preset }),
    api('GET', '/api/customers?limit=5000').catch(() => []), wProducts(),
  ]);
  const custLabel = (c) => c.company ? `${c.company}${c.name && c.name !== c.company ? ' – ' + c.name : ''}` : c.name;
  const inp = (name, label, val, attrs = '', span = 1) => `<label class="f" ${span > 1 ? `style="grid-column: span ${span}"` : ''}><span>${label}</span><input type="text" name="${name}" value="${esc(val ?? '')}" ${attrs}></label>`;
  const dt = (name, label, val) => `<label class="f"><span>${label}</span><input type="date" name="${name}" value="${esc(val || '')}"></label>`;
  const body = `
    <div class="box"><b>1. Khách hàng gửi bảo hành</b>
      <div class="grid g4" style="margin-top:8px">
        <div class="f" style="grid-column: span 2"><label class="f"><span>Khách hàng / công ty</span></label>
          <div class="row" style="margin-top:5px"><div class="search-wrap" style="flex:1"><input type="text" name="customer_name" value="${esc(w.customer_name ?? '')}" autocomplete="off" placeholder="Gõ tên hoặc SĐT để tìm khách"><div class="dropdown hidden" id="wcdd"></div></div>
          ${can('customers', 'create') ? '<button type="button" class="btn" id="wcnew">＋ Khách mới</button>' : ''}</div><div class="small muted" id="wcinfo" style="margin-top:4px"></div></div>
        ${inp('customer_phone', 'Điện thoại', w.customer_phone)}
        ${inp('purchase_ref', 'Số HĐ / ngày mua (tuỳ chọn)', w.purchase_ref)}
      </div></div>
    <div class="box"><b>2. Hàng hoá nhận bảo hành</b>
      <div class="grid g4" style="margin-top:8px">
        ${inp('product_name', 'Tên hàng hoá', w.product_name, 'placeholder="Gõ tên hoặc mã để chọn sản phẩm"', 2)}
        ${inp('qty', 'Số lượng', w.qty, 'inputmode="decimal" class="right"')}
        ${inp('serial', 'Serial', w.serial, 'placeholder="nhiều serial cách nhau dấu phẩy"')}
        <label class="f" style="grid-column: span 2"><span>Tình trạng sản phẩm / lỗi khách báo</span><textarea name="defect" rows="2">${esc(w.defect || '')}</textarea></label>
        <label class="f" style="grid-column: span 2"><span>Phụ kiện kèm theo / ngoại quan</span><textarea name="accessories" rows="2" placeholder="vd: nguồn, chân đế, hộp; trầy nhẹ…">${esc(w.accessories || '')}</textarea></label>
      </div></div>
    <div class="box"><b>3. Tiến trình bảo hành</b>
      <div class="grid g4" style="margin-top:8px">
        ${dt('received_date', '① Ngày nhận bảo hành', w.received_date)}
        ${inp('distributor', 'Gửi BH nhà phân phối (NPP)', w.distributor, 'placeholder="Gõ tên hoặc mã NPP"')}
        ${dt('sent_date', '② Ngày gửi NPP', w.sent_date)}
        ${inp('npp_ref', 'Số phiếu BH của NPP', w.npp_ref)}
        ${dt('npp_return_date', '③ Ngày NPP trả về', w.npp_return_date)}
        ${inp('result', 'Kết quả (sửa / đổi mới / …)', w.result)}
        ${dt('return_date', '④ Ngày trả khách', w.return_date)}
        <label class="f" style="align-self:end"><span></span><label class="row" style="gap:6px"><input type="checkbox" name="rejected" ${w.rejected ? 'checked' : ''}> NPP từ chối bảo hành</label></label>
      </div>
      <div class="small muted" style="margin-top:6px">Bấm <b>Hôm nay</b> cạnh ô ngày để điền nhanh. Ngày sau không được trước ngày trước.</div></div>
    ${w.exchange_type ? `<div class="box"><b>4. Đổi mới</b>
      <div class="grid g4" style="margin-top:8px">
        <label class="f" style="grid-column: span 2"><span>Kiểu đổi</span><select name="exchange_type">${opt('', 'Bỏ đổi mới', w.exchange_type)}${Object.entries(WMETA.exchange_types).map(([k, v]) => opt(k, v, w.exchange_type)).join('')}</select></label>
        ${inp('new_product', 'Hàng mới giao khách', w.new_product)}${inp('new_serial', 'Serial mới (cùng thứ tự serial lỗi)', w.new_serial)}
        ${dt('new_warranty_until', 'Hàng mới bảo hành đến', w.new_warranty_until)}
        <label class="f"><span>Tiền bù (âm = hoàn khách)</span><input type="number" name="exchange_diff" value="${esc(w.exchange_diff ?? '')}"></label>
        ${inp('exchange_reason', 'Lý do đổi', w.exchange_reason)}${inp('stock_serial', 'Serial NPP trả về nhập kho', w.stock_serial)}
      </div></div>` : ''}
    ${id ? `<label class="f"><span>Khách phản hồi sau khi nhận lại hàng (có ghi thì phiếu không tự ẩn)</span><textarea name="customer_feedback" rows="2">${esc(w.customer_feedback || '')}</textarea></label>` : ''}
    <textarea name="notes" rows="2" placeholder="Ghi chú nội bộ">${esc(w.notes || '')}</textarea>`;
  const foot = `${id ? `<span class="muted small" style="margin-right:auto">${esc(w.number)} · ${wBadge(w)}${w.total_days != null ? ` · ${w.total_days} ngày kể từ khi nhận` : ''}</span>` : ''}
    ${id && !w.exchange_type && w.status !== 'done' ? '<button class="btn" id="wexbtn">🔁 Đổi mới</button>' : ''}${w.exchanged ? `<a class="btn" href="/api/warranties/${w.id}/pdf" target="_blank">In biên bản đổi</a>` : ''}
    <button class="btn" data-close>${t('cancel')}</button>
    <button class="btn" id="wsaveprint">${id ? '🖨 Phiếu nhận' : 'Lưu &amp; in phiếu nhận'}</button>
    ${id ? '' : '<button class="btn" id="wsavenext" title="Lưu rồi nhận tiếp món khác của cùng khách">Lưu &amp; nhận tiếp</button>'}
    <button class="btn primary" id="wsave">${t('save')}</button>`;
  const m = modal(id ? `Phiếu bảo hành ${w.number}` : 'Nhận hàng bảo hành', body, foot, { wide: true });
  m.dataset.cid = w.customer_id || '';

  attachNpp($('[name=distributor]', m));
  for (const f of ['product_name', 'new_product']) { const el = $(`[name=${f}]`, m); if (el) attachProducts(el, prods); }
  // tra serial vừa nhập: đã từng bảo hành / là hàng đổi mới
  const sn = $('[name=serial]', m), snBox = document.createElement('div');
  snBox.style.gridColumn = '1 / -1'; sn.closest('.grid').appendChild(snBox);
  const look = guard(async () => { const v = sn.value; const h = await serialHistory(v, id); if (sn.value === v) snBox.innerHTML = h; });
  sn.addEventListener('input', debounce(look, 400)); if (w.serial) look();
  // nút "Hôm nay" cạnh các ô ngày
  $$('input[type=date]', m).forEach((el) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = 'Hôm nay'; b.style.marginTop = '4px';
    b.onclick = () => { el.value = wToday(); };
    el.after(b);
  });
  // chọn khách có sẵn hoặc tạo khách mới → điền tên, SĐT, nhớ customer_id
  const cn = $('[name=customer_name]', m), cp = $('[name=customer_phone]', m), cdd = $('#wcdd', m);
  const info = () => {
    const c = customers.find((x) => String(x.id) === m.dataset.cid);
    $('#wcinfo', m).textContent = c ? '✓ Đã gắn với khách trong danh sách' : cn.value.trim() ? 'Chưa gắn khách: chọn trong danh sách, hoặc tạo khách mới' : '';
  };
  const pick = (c) => { m.dataset.cid = c.id; cn.value = custLabel(c); cp.value = c.phone || ''; cdd.classList.add('hidden'); info(); };
  const createNew = () => {
    cdd.classList.add('hidden');
    const v = cn.value.trim(), isPhone = /^[\d\s.+-]{8,}$/.test(v), linked = !!m.dataset.cid;
    openCustomer(null, (c) => { customers.unshift(c); pick(c); window._reloadCustomers?.(); },
      linked ? {} : { name: isPhone ? '' : v, phone: cp.value.trim() || (isPhone ? v : '') });
  };
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const suggest = () => {
    const v = norm(cn.value.trim());
    const rows = customers.filter((c) => !v || [c.name, c.company, c.phone].some((x) => norm(x).includes(v))).slice(0, 8);
    cdd.innerHTML = rows.map((c, i) => `<div class="opt" data-i="${i}"><div class="grow"><b>${esc(custLabel(c))}</b><div class="small muted">${esc([c.phone, c.address].filter(Boolean).join(' · '))}</div></div></div>`).join('')
      + (can('customers', 'create') ? `<div class="opt" data-new style="color:var(--accent)"><b>＋ Tạo khách mới${cn.value.trim() ? ` “${esc(cn.value.trim())}”` : ''}</b></div>` : '');
    cdd.classList.toggle('hidden', !cdd.innerHTML);
    $$('.opt', cdd).forEach((o) => o.onmousedown = (e) => { e.preventDefault(); if ('new' in o.dataset) createNew(); else pick(rows[o.dataset.i]); });
  };
  cn.onfocus = suggest;
  cn.oninput = () => { m.dataset.cid = ''; suggest(); info(); };
  cn.onblur = () => setTimeout(() => cdd.classList.add('hidden'), 150);
  $('#wcnew', m)?.addEventListener('click', createNew);
  info();

  const collect = () => {
    const d = formData(m);
    return { ...d, qty: num(d.qty) || 1, customer_id: m.dataset.cid ? Number(m.dataset.cid) : null };
  };
  const save = async () => {
    const r = id ? await api('PUT', `/api/warranties/${id}`, collect()) : await api('POST', '/api/warranties', collect());
    toast(`${t('saved')} · ${r.number}`); m.remove(); window._reloadWarranties?.full();
    return r;
  };
  $('#wsave', m).onclick = guard(save);
  $('#wsaveprint', m).onclick = guard(async () => openReceipt(id && !(can('warranties', 'edit')) ? id : (await save()).id));
  $('#wexbtn', m)?.addEventListener('click', guard(async () => openExchange(await save())));
  $('#wsavenext', m)?.addEventListener('click', guard(async () => {
    const d = collect(); const r = await save();
    openWarrantyEditor(null, { customer_name: d.customer_name, customer_phone: d.customer_phone, customer_id: d.customer_id, purchase_ref: d.purchase_ref,
      received_date: d.received_date, distributor: d.distributor, sent_date: d.sent_date });
  }));
}

const splitSn = (s) => (s ? String(s).split(/[,;\n]+/).map((x) => x.trim()) : []);
/* Lịch sử của từng serial trong các phiếu bảo hành khác */
async function serialHistory(text, exceptId) {
  const lines = [];
  for (const s of [...new Set(splitSn(text).filter((x) => x.length > 2))].slice(0, 20)) {
    const eq = (v) => splitSn(v).some((x) => x.toLowerCase() === s.toLowerCase());
    for (const x of await api('GET', `/api/warranties?search=${encodeURIComponent(s)}`)) {
      if (String(x.id) === String(exceptId || '')) continue;
      const at = (from, to) => { const v = splitSn(to)[splitSn(from).findIndex((y) => y.toLowerCase() === s.toLowerCase())]; return v && v !== '-' ? v : ''; };
      const who = `${esc(x.number)} · ${esc(x.customer_name || '')}`;
      if (eq(x.new_serial)) lines.push(`🔁 <b>${esc(s)}</b> là hàng đổi mới ở phiếu ${who}${x.return_date ? ', giao ' + fdate(x.return_date) : ''}${at(x.new_serial, x.serial) ? ', thay cho S/N ' + esc(at(x.new_serial, x.serial)) : ''}${x.new_warranty_until ? `, bảo hành đến <b>${fdate(x.new_warranty_until)}</b>${x.new_warranty_until < wToday() ? ' <span style="color:var(--danger)">(đã hết hạn)</span>' : ''}` : ''}`);
      if (eq(x.stock_serial)) lines.push(`📦 <b>${esc(s)}</b> là hàng NPP trả về ở phiếu ${who}`);
      if (eq(x.serial)) lines.push(`🛠️ <b>${esc(s)}</b> đã nhận bảo hành ở phiếu ${who} (${esc(x.status_label)})${at(x.serial, x.new_serial) ? ', đã đổi sang S/N ' + esc(at(x.serial, x.new_serial)) : ''}`);
    }
  }
  return lines.length ? `<div class="small" style="border-left:3px solid var(--warn);padding:4px 10px;margin-top:4px">${lines.join('<br>')}</div>` : '';
}
/* In phiếu nhận bảo hành (biên nhận cho khách) */
async function openReceipt(id) {
  const same = await api('GET', `/api/warranties/${id}/same-visit`);
  let size = 'a5'; try { size = localStorage.getItem('qm_receipt') || 'a5'; } catch { /* không lưu được */ }
  const m = modal('In phiếu nhận bảo hành', `<label class="f"><span>Khổ giấy</span><select name="size">${opt('a5', 'A5 (ngang)', size)}${opt('a4', 'A4 (dọc)', size)}</select></label>
    ${same.length > 1 ? `<label class="row small"><input type="checkbox" name="all" checked style="width:auto"> Gộp ${same.length} món khách gửi cùng ngày vào một phiếu</label><div class="small muted">${same.map((x) => esc(x.number + ' – ' + x.product_name)).join('<br>')}</div>` : ''}
    <div class="small muted">Khi in, chọn đúng khổ giấy trong máy in và để tỉ lệ 100%.</div>`, `<button class="btn" data-close>${t('cancel')}</button><button class="btn" id="rcdl">Tải PDF</button><button class="btn primary" id="rcgo">Mở để in</button>`);
  const url = (dl) => { const d = formData(m); try { localStorage.setItem('qm_receipt', d.size); } catch { /* */ } return `/api/warranties/${id}/receipt?size=${d.size}${d.all ? '&all=1' : ''}${dl ? '&download=1' : ''}`; };
  $('#rcgo', m).onclick = () => { window.open(url(), '_blank'); m.remove(); };
  $('#rcdl', m).onclick = () => { window.open(url(1), '_blank'); m.remove(); };
}
/* Đổi mới hàng bảo hành */
async function openExchange(w) {
  const prods = await wProducts();
  const old = splitSn(w.serial), n = Math.min(100, Math.max(1, Math.ceil(w.qty) || 1, old.length));
  const def = w.status === 'back' ? 'npp' : w.status === 'rejected' ? 'shop_keep' : 'shop';
  const types = Object.entries(WMETA.exchange_types).filter(([k]) => k !== 'npp' || (w.sent_date && !w.rejected));
  const m = modal(`Đổi mới · ${w.number}`, `<div class="small"><b>${esc(w.product_name)}</b> · SL ${money(w.qty)}<br>${esc(w.customer_name || '')}</div>
    <div class="grid g2">
      <label class="f" style="grid-column: span 2"><span>Kiểu đổi</span><select name="type">${types.map(([k, v]) => opt(k, v, def)).join('')}</select></label>
      <label class="f"><span>Hàng mới giao khách</span><input type="text" name="new_product" value="${esc(w.product_name)}"></label>
      <label class="f"><span>Ngày đổi</span><input type="date" name="date" value="${wToday()}"></label>
      <label class="f"><span>Hàng mới bảo hành đến</span><input type="date" name="new_warranty_until"></label>
      <label class="f"><span>Tiền bù (đ): khách trả thêm, số âm là hoàn khách</span><input type="number" name="exchange_diff" placeholder="0"></label>
      <label class="f"><span>Lý do đổi</span><input type="text" name="exchange_reason" placeholder="vd: lỗi nguồn, không sửa được"></label></div>
    <table class="list"><thead><tr><th>#</th><th>Serial hàng lỗi</th><th>Serial hàng mới</th></tr></thead><tbody>${Array.from({ length: n }, (_, i) => `<tr><td>${i + 1}</td><td><input type="text" data-os="${i}" value="${esc(old[i] === '-' ? '' : old[i] || '')}" autocomplete="off"></td><td><input type="text" data-ns="${i}" autocomplete="off" placeholder="quét hoặc gõ serial mới"></td></tr>`).join('')}</tbody></table>
    <div id="wexsn"></div>
    <label class="row small" id="wexd"><input type="checkbox" name="delivered" checked style="width:auto"> Đã giao hàng mới cho khách</label>
    <div class="small muted" id="wexh"></div>`, `<button class="btn" data-close>${t('cancel')}</button><button class="btn primary" id="wexgo">Ghi đổi mới</button>`);
  const HINT = { npp: 'NPP trả hàng mới, giao lại cho khách.', shop: 'Khách nhận hàng mới ngay. Phiếu vẫn mở để theo dõi hàng lỗi gửi NPP.', shop_keep: 'Khách nhận hàng mới ngay. Phiếu đóng luôn.' };
  attachProducts($('[name=new_product]', m), prods);
  const sel = $('[name=type]', m);
  const upd = () => { $('#wexd', m).style.display = sel.value === 'npp' ? '' : 'none'; $('#wexh', m).textContent = HINT[sel.value] + ' App không tự trừ tồn kho.'; };
  sel.onchange = upd; upd();
  // Enter (máy quét mã vạch) → nhảy sang ô serial kế tiếp; tra serial mới
  const nsEl = $$('[data-ns]', m), vals = (k) => { const a = $$(`[data-${k}]`, m).map((e) => e.value.trim().replace(/[,;]+/g, ' ') || '-'); while (a.length && a[a.length - 1] === '-') a.pop(); return a; };
  const look = debounce(guard(async () => { $('#wexsn', m).innerHTML = await serialHistory(vals('ns').join(','), w.id); }), 400);
  nsEl.forEach((e, i) => { e.oninput = look; e.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); nsEl[i + 1]?.focus(); } }; });
  const go = $('#wexgo', m);
  go.onclick = guard(async () => {
    const d = formData(m);
    d.serial = vals('os').join(', '); d.new_serial = vals('ns').join(', ');
    const miss = nsEl.filter((e) => !e.value.trim()).length;
    if (miss && !confirm(`Còn ${miss}/${n} máy chưa có serial mới. Vẫn ghi đổi mới?`)) return;
    if (d.exchange_diff === '') delete d.exchange_diff;
    go.disabled = true;
    try { const r = await api('POST', `/api/warranties/${w.id}/exchange`, d); m.remove(); toast(`Đã ghi đổi mới · ${r.number}`); window._reloadWarranties?.full(); } finally { go.disabled = false; }
  });
}
