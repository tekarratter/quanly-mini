/* Biên bản bàn giao (BBBG) – lưu kèm báo giá/hợp đồng; tự tạo khi báo giá "Khách đồng ý". Dùng helper của app.js ($, api, modal, guard, toast…). */
const HMETA = { statuses: {}, stats: {} };
async function loadHMeta() { Object.assign(HMETA, await api('GET', '/api/handovers/meta')); }
const hoBadge = (s) => `<span class="badge hst-${s}">${esc(HMETA.statuses[s] || s)}</span>`;

async function pageHandovers(main) {
  await loadHMeta();
  const st = HMETA.stats || {};
  main.innerHTML = `<div class="page-head"><h1>${esc(t('nav_handovers'))}</h1>
      <button class="btn" id="hofromq">⇢ Tạo từ báo giá</button>
      <button class="btn primary" id="honew">＋ Lập biên bản</button></div>
    <p class="small muted" style="margin:-6px 0 12px">Báo giá chuyển sang <b>Khách đồng ý</b> sẽ tự có biên bản bàn giao lưu kèm (trạng thái “Chờ bàn giao”). Bàn giao xong thì đổi trạng thái và lưu kèm file biên bản đã ký.</p>
    <div class="stats">
      <div class="stat"><span class="muted small">Số biên bản</span><b>${st.n || 0}</b></div>
      <div class="stat"><span class="muted small">Chờ bàn giao</span><b>${st.pending || 0}</b></div>
      <div class="stat"><span class="muted small">Đã bàn giao · Đã nhận bản ký</span><b>${st.delivered || 0} · ${st.signed || 0}</b></div>
      <div class="stat"><span class="muted small">Có file đính kèm</span><b>${st.with_file || 0}</b></div>
    </div>
    <div class="toolbar">
      <input type="text" id="hos" placeholder="Tìm số BBBG, bên nhận, số báo giá / HĐ, hàng hoá…" style="max-width:360px">
      <select id="host" style="max-width:200px"><option value="">Mọi trạng thái</option>${Object.entries(HMETA.statuses).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
    </div>
    <div id="holist"></div>`;
  $('#honew').onclick = () => openHandoverEditor();
  $('#hofromq').onclick = () => openHandoverFromQuote();
  const load = guard(async () => {
    const rows = await api('GET', `/api/handovers?search=${encodeURIComponent($('#hos').value)}&status=${$('#host').value}`);
    $('#holist').innerHTML = rows.length ? `<table class="list"><thead><tr><th>Số BBBG</th><th>Ngày</th><th>Bên nhận</th><th>Theo</th><th class="right">Số món</th><th>File ký</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${rows.map((h) => `<tr class="click" data-id="${h.id}">
        <td class="nowrap"><b>${esc(h.number)}</b></td>
        <td class="nowrap">${fdate(h.handover_date)}</td>
        <td>${esc(h.receiver_name || '')}<div class="small muted">${esc(h.place || '')}</div></td>
        <td class="small">${h.quote_number ? `BG ${esc(h.quote_number)}` : ''}${h.contract_number ? `<div>HĐ ${esc(h.contract_number)}</div>` : ''}</td>
        <td class="right">${h.item_count}</td>
        <td class="small">${h.has_file ? `<a href="/api/handovers/${h.id}/file" target="_blank" data-stop>📎 ${esc(h.file_name || 'file')}</a>` : '<span class="muted">—</span>'}</td>
        <td><select class="hos-sel" data-id="${h.id}" style="padding:3px 6px;width:auto">${Object.entries(HMETA.statuses).map(([k, v]) => `<option value="${k}" ${k === h.status ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></td>
        <td class="nowrap right">
          <a class="btn sm" href="/api/handovers/${h.id}/pdf" target="_blank" data-stop>PDF</a>
          <a class="btn sm" href="/api/handovers/${h.id}/doc" data-stop title="Tải file Word để sửa">Word</a>
          <button class="btn sm danger" data-act="del" data-stop>✕</button></td></tr>`).join('')}</tbody></table>`
      : `<div class="card empty">Chưa có biên bản. Đổi báo giá sang “Khách đồng ý”, hoặc bấm “Tạo từ báo giá”.</div>`;
    $$('#holist tr.click').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('[data-stop], select')) return; openHandoverEditor(tr.dataset.id); });
    $$('#holist .hos-sel').forEach((s) => s.onchange = guard(async () => { await api('PUT', `/api/handovers/${s.dataset.id}`, { status: s.value }); toast(t('saved')); window._reloadHandovers?.full(); }));
    $$('#holist [data-act=del]').forEach((b) => b.onclick = guard(async () => {
      if (!confirm(t('confirm_delete'))) return;
      await api('DELETE', `/api/handovers/${b.closest('tr').dataset.id}`); toast(t('deleted')); window._reloadHandovers?.full();
    }));
  });
  $('#hos').oninput = debounce(load); $('#host').onchange = load;
  window._reloadHandovers = { list: load, full: () => { if (location.hash.startsWith('#handovers')) pageHandovers(main); } };
  load();
}

async function openHandoverEditor(id, preset = {}) {
  await loadHMeta();
  const h = id ? await api('GET', `/api/handovers/${id}`) : { status: 'pending', handover_date: new Date().toLocaleDateString('sv-SE'), giver_dept: 'Kinh Doanh', items: [], ...preset };
  let items = (h.items || []).map((x) => ({ ...x }));
  const inp = (name, label, val, attrs = '') => `<label class="f"><span>${label}</span><input type="text" name="${name}" value="${esc(val ?? '')}" ${attrs}></label>`;
  const body = `
    <div class="grid g4">
      ${inp('number', 'Số biên bản', h.number, 'placeholder="Tự động: BBBG-YYYY-NNNN"')}
      <label class="f"><span>Ngày bàn giao</span><input type="date" name="handover_date" value="${esc(h.handover_date || '')}"></label>
      <label class="f" style="grid-column: span 2"><span>V/v bàn giao thiết bị cung cấp theo…</span><input type="text" name="ref_text" value="${esc(h.ref_text || '')}" placeholder="báo giá số BG-2026-0001 / hợp đồng số 0112/HĐKT/VT-AB"></label>
      <label class="f" style="grid-column: span 4"><span>Nơi bàn giao</span><input type="text" name="place" value="${esc(h.place || '')}"></label>
    </div>
    <details class="box" open><summary>Bên nhận (khách hàng)</summary>
      <div class="grid g4" style="margin-top:8px">
        <label class="f" style="grid-column: span 4"><span>Tên bên nhận</span><input type="text" name="receiver_name" value="${esc(h.receiver_name || '')}"></label>
        ${inp('receiver_rep', 'Ông/Bà (để trống = dòng chấm điền tay)', h.receiver_rep)}
        ${inp('receiver_position', 'Chức danh', h.receiver_position)}
        ${inp('receiver_phone', 'Điện thoại (tuỳ chọn, có thì in)', h.receiver_phone)}
      </div>
    </details>
    <details class="box"><summary>Bên giao (DataPower – mặc định lấy người ký ở Cài đặt)</summary>
      <div class="grid g3" style="margin-top:8px">
        ${inp('giver_rep', 'Ông/Bà', h.giver_rep)}${inp('giver_position', 'Chức danh', h.giver_position)}${inp('giver_dept', 'Bộ phận', h.giver_dept)}
      </div>
    </details>
    <div><button class="chip" id="hoadd" type="button">＋ Thêm dòng</button></div>
    <div>
      <div class="items-head" style="grid-template-columns: 1fr 90px 90px 160px 40px"><div>Tên hàng hoá, dịch vụ</div><div>ĐVT</div><div>Số lượng</div><div>Ghi chú (vd tặng kèm)</div><div></div></div>
      <div id="hoitems"></div>
    </div>
    <textarea name="notes" rows="2" placeholder="Ghi chú nội bộ (không in ra biên bản)">${esc(h.notes || '')}</textarea>
    ${id ? `<div class="box" id="hofilebox"></div>` : '<p class="small muted">Lưu biên bản xong sẽ đính kèm được file biên bản đã ký (scan PDF / ảnh / Word).</p>'}`;
  const foot = `${id ? `<span class="muted small" style="margin-right:auto">${esc(h.number)} · ${hoBadge(h.status)}${h.quote_number || h.quote_id ? ' · báo giá #' + h.quote_id : ''}</span>` : ''}
    <select id="hostatus" style="width:auto">${Object.entries(HMETA.statuses).map(([k, v]) => opt(k, v, h.status)).join('')}</select>
    <button class="btn" data-close>${t('cancel')}</button>
    <button class="btn" id="hosdoc">Lưu &amp; tải Word</button>
    <button class="btn" id="hospdf">Lưu &amp; xem PDF</button>
    <button class="btn primary" id="hosave">${t('save')}</button>`;
  const m = modal(id ? `Biên bản bàn giao ${h.number}` : 'Lập biên bản bàn giao', body, foot, { wide: true });

  function renderItems() {
    const box = $('#hoitems', m);
    if (!items.length) { box.innerHTML = `<div class="items-empty">Chưa có hàng hoá – bấm “Thêm dòng”</div>`; return; }
    box.innerHTML = items.map((it, i) => `<div class="item-row" data-i="${i}" style="grid-template-columns: 1fr 90px 90px 160px 40px">
      <div><input type="text" data-k="name" value="${esc(it.name)}"></div>
      <div><input type="text" data-k="unit" value="${esc(it.unit || '')}"></div>
      <div><input type="text" data-k="qty" value="${esc(it.qty)}" inputmode="decimal" class="right"></div>
      <div><input type="text" data-k="note" value="${esc(it.note || '')}"></div>
      <div><button class="btn sm ghost" data-del>✕</button></div></div>`).join('');
    $$('.item-row', box).forEach((row) => {
      const it = items[row.dataset.i];
      $$('[data-k]', row).forEach((el) => el.oninput = () => { it[el.dataset.k] = el.dataset.k === 'qty' ? num(el.value) : el.value; });
      $('[data-del]', row).onclick = () => { items.splice(row.dataset.i, 1); renderItems(); };
    });
  }
  renderItems();
  $('#hoadd', m).onclick = () => { items.push({ name: '', unit: '', qty: 1, note: '' }); renderItems(); $$('.item-row [data-k=name]', m).pop()?.focus(); };

  function renderFile(cur) {
    const box = $('#hofilebox', m); if (!box) return;
    box.innerHTML = `<b>File biên bản đã ký</b> <span class="small muted">(scan PDF / ảnh / Word – lưu kèm để theo dõi)</span>
      <div class="row" style="margin-top:6px;gap:8px;flex-wrap:wrap">
        ${cur.has_file ? `<a class="btn sm" href="/api/handovers/${cur.id}/file" target="_blank">📎 ${esc(cur.file_name || 'Xem file')}</a><button class="btn sm danger" id="hofdel" type="button">Bỏ file</button>` : '<span class="small muted">Chưa có file</span>'}
        <label class="btn sm" style="cursor:pointer">${cur.has_file ? 'Thay file…' : 'Chọn file…'}<input type="file" id="hofile" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx" style="display:none"></label>
      </div>`;
    $('#hofile', box).onchange = guard(async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
      const r = await api('POST', `/api/handovers/${cur.id}/file`, { filename: f.name, data });
      toast('Đã lưu kèm file'); renderFile(r); window._reloadHandovers?.list();
    });
    $('#hofdel', box)?.addEventListener('click', guard(async () => { if (!confirm('Bỏ file đính kèm?')) return; renderFile(await api('DELETE', `/api/handovers/${cur.id}/file`)); window._reloadHandovers?.list(); }));
  }
  if (id) renderFile(h);

  const collect = () => {
    const d = formData(m);
    const out = { ...d, status: $('#hostatus', m).value, items: items.filter((it) => String(it.name || '').trim()).map((it) => ({ ...it, qty: num(it.qty) })) };
    if (!out.number) delete out.number;
    if (!id) Object.assign(out, { quote_id: h.quote_id, contract_id: h.contract_id, customer_id: h.customer_id });
    return out;
  };
  const save = async () => {
    const r = id ? await api('PUT', `/api/handovers/${id}`, collect()) : await api('POST', '/api/handovers', collect());
    toast(`${t('saved')} · ${r.number}`); m.remove(); window._reloadHandovers?.full(); window._reloadQuotes?.();
    return r;
  };
  $('#hosave', m).onclick = guard(save);
  $('#hospdf', m).onclick = guard(async () => { const w = window.open('about:blank'); try { const r = await save(); w.location = `/api/handovers/${r.id}/pdf`; } catch (e) { w.close(); throw e; } });
  $('#hosdoc', m).onclick = guard(async () => { const r = await save(); location.href = `/api/handovers/${r.id}/doc`; });
}

async function openHandoverFromQuote(presetQuoteId) {
  const quotes = await api('GET', '/api/quotes?limit=200');
  const m = modal('Tạo biên bản bàn giao từ báo giá', `
    <label class="f"><span>Báo giá</span><select id="hoq">${quotes.map((q) => opt(q.id, `${q.number} · ${q.customer_company || q.customer_name || ''} · ${money(q.total)}`, presetQuoteId)).join('')}</select></label>
    <p class="small muted">Hàng hoá, số lượng, bên nhận, nơi giao chép từ báo giá (có hợp đồng thì ghi “theo hợp đồng số …”). Hàng giá 0 ghi “tặng kèm”.</p>`,
  `<button class="btn" data-close>${t('cancel')}</button><button class="btn primary" id="hogo">Tạo biên bản</button>`);
  if (!quotes.length) $('#hogo', m).disabled = true;
  $('#hogo', m).onclick = guard(async () => {
    const r = await api('POST', `/api/handovers/from-quote/${$('#hoq', m).value}`, {});
    m.remove(); toast(`Đã tạo ${r.number}`);
    if (location.hash.startsWith('#handovers')) window._reloadHandovers?.full(); else window._reloadQuotes?.();
    openHandoverEditor(r.id);
  });
}

/** Nút BBBG ở danh sách báo giá: có biên bản → mở; chưa có → tạo từ báo giá */
async function openHandoverForQuote(quoteId) {
  const rows = await api('GET', `/api/handovers?quote_id=${quoteId}`);
  if (rows.length) return openHandoverEditor(rows[0].id);
  if (!confirm('Báo giá này chưa có biên bản bàn giao. Tạo biên bản từ báo giá?')) return;
  const r = await api('POST', `/api/handovers/from-quote/${quoteId}`, {});
  toast(`Đã tạo ${r.number}`); window._reloadQuotes?.(); openHandoverEditor(r.id);
}
