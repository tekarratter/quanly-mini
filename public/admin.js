/* Đăng nhập, người dùng & quyền, LAN, Telegram, sao lưu. Dùng helper của app.js. */
const can = (mod, act = 'view') => { const u = META.me; return !!u && (u.role === 'admin' || (u.perms?.[mod] || []).includes(act)); };
const isAdmin = () => META.me?.role === 'admin';
const canPage = (p) => (['users', 'system', 'audit'].includes(p) ? isAdmin() : can(p));

/* Ẩn nút không có quyền (máy chủ vẫn là nơi chặn thật). */
function applyPermCss() {
  const S = {
    quotes: { create: ['#newq', '#qlist [data-act=dup]', '#newqc'], edit: ['[data-res]'], delete: ['#qlist [data-act=del]'] },
    contracts: { create: ['#hdnew', '#hdfromq', '#qlist [data-act=hd]'], edit: [], delete: ['#hdlist [data-act=del]', '#hlist [data-act=del]'] },
    handovers: { create: ['#honew', '#hofromq'], edit: ['#hofdel'], delete: ['#holist [data-act=del]'] },
    warranties: { create: ['#wnew', '#wsavenext'], edit: ['#wlist [data-step]', '#wlist [data-act=ex]', '#wexbtn'], delete: ['#wlist [data-act=del]'] },
    customers: { create: ['#newc'], edit: [], delete: ['#delc'] },
    products: { create: ['#newp'], edit: [], delete: ['#delp'] },
    templates: { create: ['#tdup', '#tnew', '#ctcopy'], edit: ['#tsave', '#ctsave'], delete: ['#tdel', '#ctdel'] },
    terms: { create: ['#newt'], edit: [], delete: ['#delt'] },
    settings: { create: [], edit: ['#sset', '#aup', '[data-logo]'], delete: ['[data-adel]'] },
  };
  const hide = [];
  for (const [m, acts] of Object.entries(S)) for (const [a, sel] of Object.entries(acts)) if (!can(m, a)) hide.push(...sel);
  const neither = { quotes: ['#saveq', '#savepdf'], warranties: ['#wsave'], customers: ['#savec'], products: ['#savep'], terms: ['#savet'], handovers: ['#hosave', '#hofile'] };
  for (const [m, sel] of Object.entries(neither)) if (!can(m, 'create') && !can(m, 'edit')) hide.push(...sel);
  if (!can('products', 'create') || !can('products', 'edit')) hide.push('#imp');
  let el = $('#permcss'); if (!el) { el = document.createElement('style'); el.id = 'permcss'; document.head.appendChild(el); }
  el.textContent = (hide.length ? `${hide.join(',')}{display:none!important}` : '') + (can('quotes', 'edit') ? '' : '#qlist .st-sel{pointer-events:none;opacity:.7}') + (can('handovers', 'edit') ? '' : '#holist .hos-sel{pointer-events:none;opacity:.7}');
}

/* ---------- đăng nhập / thiết lập lần đầu ---------- */
async function renderLogin() {
  let st = {};
  try { st = await (await fetch('/api/auth/state')).json(); } catch { /* máy chủ tắt */ }
  if (st.error) { $('#root').innerHTML = `<div class="card login"><h3>${esc(t('app_name'))}</h3><p>${esc(st.error)}</p></div>`; return; }
  if (st.setup_needed && !st.local) { $('#root').innerHTML = `<div class="card login"><h3>${esc(t('app_name'))}</h3><p>Chưa có tài khoản quản trị. Hãy mở <b>http://localhost:${esc(location.port)}</b> trên máy chủ để tạo.</p></div>`; return; }
  const setup = st.setup_needed;
  $('#root').innerHTML = `<div class="card login"><h3>${esc(t('app_name'))}</h3>${setup ? '<p class="small muted">Lần đầu: tạo tài khoản quản trị viên. Mật khẩu ít nhất 8 ký tự.</p>' : ''}
    <form id="lf" class="grid">
      ${setup ? '<input type="text" name="full_name" placeholder="Họ tên">' : ''}
      <input type="text" name="username" placeholder="Tên đăng nhập" autocomplete="username" autofocus>
      <input type="password" name="password" placeholder="${esc(t('password'))}" autocomplete="${setup ? 'new-password' : 'current-password'}">
      ${setup ? '<input type="password" id="pw2" placeholder="Nhập lại mật khẩu" autocomplete="new-password">' : ''}
      <button class="btn primary">${setup ? 'Tạo tài khoản quản trị' : esc(t('login'))}</button></form></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    if (setup && d.password !== $('#pw2').value) return toast('Hai mật khẩu không khớp', true);
    const r = await fetch(setup ? '/api/auth/setup' : '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.error || 'Lỗi đăng nhập', true);
    boot();
  };
}
function openMyPassword() {
  const m = modal('Đổi mật khẩu', `<label class="f"><span>Mật khẩu hiện tại</span><input type="password" name="current" autocomplete="current-password"></label>
    <label class="f"><span>Mật khẩu mới (ít nhất 8 ký tự)</span><input type="password" name="password" autocomplete="new-password"></label>`, `<button class="btn" data-close>${t('cancel')}</button><button class="btn primary" id="pwgo">${t('save')}</button>`);
  $('#pwgo', m).onclick = guard(async () => { await api('POST', '/api/auth/password', formData(m)); toast('Đã đổi mật khẩu'); m.remove(); });
}

/* ---------- người dùng & quyền ---------- */
const PRESETS = {
  'Chỉ xem': () => Object.fromEntries(['quotes', 'contracts', 'handovers', 'warranties', 'customers', 'products'].map((m) => [m, ['view']])),
  'Kinh doanh': () => ({ quotes: ['view', 'create', 'edit'], contracts: ['view', 'create', 'edit'], handovers: ['view', 'create', 'edit'], warranties: ['view', 'create'], customers: ['view', 'create', 'edit'], products: ['view'], terms: ['view'] }),
  'Kỹ thuật / bảo hành': () => ({ warranties: ['view', 'create', 'edit'], distributors: ['view', 'create', 'edit'], handovers: ['view', 'edit'], customers: ['view'], products: ['view'] }),
  'Bỏ hết': () => ({}),
};
async function pageUsers(main) {
  const { users, modules, actions } = await api('GET', '/api/users');
  const sum = (u) => u.role === 'admin' ? '<b>Toàn quyền</b>' : Object.entries(u.perms).map(([m, a]) => `${esc(modules[m])}: ${a.map((x) => esc(x === 'cost' ? 'giá vốn' : actions[x])).join(', ')}`).join('<br>') || '<span class="muted">Chưa có quyền</span>';
  main.innerHTML = `<div class="page-head"><h1>Người dùng & quyền</h1><button class="btn primary" id="unew">＋ Thêm người dùng</button></div>
    <table class="list"><thead><tr><th>Tên đăng nhập</th><th>Họ tên</th><th>Vai trò</th><th>Quyền</th><th>Trạng thái</th></tr></thead><tbody>
    ${users.map((u) => `<tr class="click" data-id="${u.id}" style="${u.active ? '' : 'opacity:.5'}"><td><b>${esc(u.username)}</b></td><td>${esc(u.full_name)}</td><td>${u.role === 'admin' ? 'Quản trị viên' : 'Nhân viên'}</td><td class="small">${sum(u)}</td><td>${u.active ? 'Đang dùng' : 'Đã khoá'}</td></tr>`).join('')}</tbody></table>`;
  const open = (u) => {
    const isNew = !u; u = u || { role: 'user', perms: PRESETS['Kinh doanh'](), active: true };
    const cols = Object.keys(actions);
    const m = modal(isNew ? 'Thêm người dùng' : u.username, `
      <div class="grid g2">
        <label class="f"><span>Tên đăng nhập</span><input type="text" name="username" value="${esc(u.username)}" ${isNew ? '' : 'disabled'} autocomplete="off"></label>
        <label class="f"><span>Họ tên</span><input type="text" name="full_name" value="${esc(u.full_name)}"></label>
        <label class="f"><span>${isNew ? 'Mật khẩu (ít nhất 8 ký tự)' : 'Đặt mật khẩu mới (bỏ trống = giữ nguyên)'}</span><input type="password" name="password" autocomplete="new-password"></label>
        <label class="f"><span>Vai trò</span><select name="role"><option value="user">Nhân viên (theo bảng quyền)</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Quản trị viên (toàn quyền)</option></select></label></div>
      <label class="row small"><input type="checkbox" name="active" ${u.active ? 'checked' : ''} style="width:auto"> Cho phép đăng nhập</label>
      <div id="permbox"><div class="row" style="flex-wrap:wrap;margin:8px 0">Mẫu quyền: ${Object.keys(PRESETS).map((k) => `<button type="button" class="chip" data-preset="${esc(k)}">${esc(k)}</button>`).join('')}</div>
      <table class="list"><thead><tr><th>Chức năng</th>${cols.map((a) => `<th class="c">${esc(actions[a])}</th>`).join('')}</tr></thead><tbody>
      ${Object.entries(modules).map(([k, n]) => `<tr><td>${esc(n)}</td>${cols.map((a) => `<td class="c"><input type="checkbox" data-pm="${k}" data-pa="${a}" style="width:auto"></td>`).join('')}</tr>`).join('')}</tbody></table>
      <label class="row small" style="margin-top:8px"><input type="checkbox" data-pm="products" data-pa="cost" style="width:auto"> Được xem giá vốn và lãi (nội bộ)</label></div>`,
    `${isNew || u.id === META.me.id ? '' : `<button class="btn danger" id="udel" style="margin-right:auto">${t('delete')}</button>`}<button class="btn" data-close>${t('cancel')}</button><button class="btn primary" id="usave">${t('save')}</button>`, { wide: true });
    const fill = (p) => $$('[data-pm]', m).forEach((el) => { el.checked = (p[el.dataset.pm] || []).includes(el.dataset.pa); });
    const role = () => { $('#permbox', m).style.display = $('[name=role]', m).value === 'admin' ? 'none' : ''; };
    fill(u.perms); role(); $('[name=role]', m).onchange = role;
    $$('[data-preset]', m).forEach((b) => b.onclick = () => fill(PRESETS[b.dataset.preset]()));
    $$('[data-pm]', m).forEach((el) => el.onchange = () => {
      const row = (a) => $(`[data-pm="${el.dataset.pm}"][data-pa="${a}"]`, m);
      if (el.checked && el.dataset.pa !== 'view') row('view').checked = true;
      if (!el.checked && el.dataset.pa === 'view') $$(`[data-pm="${el.dataset.pm}"]`, m).forEach((x) => { x.checked = false; });
    });
    $('#usave', m).onclick = guard(async () => {
      const d = formData(m); d.perms = {};
      $$('[data-pm]:checked', m).forEach((el) => (d.perms[el.dataset.pm] ||= []).push(el.dataset.pa));
      await api(isNew ? 'POST' : 'PUT', isNew ? '/api/users' : `/api/users/${u.id}`, d); toast(t('saved')); m.remove();
      if (u.id === META.me.id) return boot();
      pageUsers(main);
    });
    $('#udel', m)?.addEventListener('click', guard(async () => { if (!confirm(`Xoá tài khoản ${u.username}?`)) return; await api('DELETE', `/api/users/${u.id}`); m.remove(); pageUsers(main); }));
  };
  $('#unew').onclick = () => open();
  $$('tr.click', main).forEach((tr) => tr.onclick = () => open(users.find((u) => String(u.id) === tr.dataset.id)));
}

/* ---------- hệ thống: LAN, Telegram, sao lưu ---------- */
async function pageSystem(main) {
  const s = await api('GET', '/api/system');
  const tg = s.telegram, bk = s.backup;
  const cb = (id, on, label) => `<label class="row small"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} style="width:auto"> ${label}</label>`;
  const EV = { quotes: 'Báo giá', contracts: 'Hợp đồng', handovers: 'Biên bản bàn giao', warranties: 'Bảo hành', security: 'Bảo mật (đăng nhập sai nhiều lần, đổi tài khoản)', backup: 'Sao lưu / phục hồi' };
  main.innerHTML = `<div class="page-head"><h1>Hệ thống</h1></div><div class="grid" style="gap:16px">
    <div class="card"><h3>🌐 Truy cập từ mạng LAN</h3>
      ${cb('lanon', s.lan.enabled, 'Cho máy khác trong mạng nội bộ truy cập (phải đăng nhập)')}
      <p class="small">Địa chỉ: ${s.lan.urls.map((u) => `<code class="k">${esc(u)}</code>`).join(' ') || '<span class="muted">không có mạng</span>'}${s.lan.host_ok ? '' : ' <span style="color:var(--danger)">⚠ HOST trong .env đang là 127.0.0.1: đổi thành 0.0.0.0 rồi khởi động lại</span>'}</p></div>
    <div class="card"><h3>✈️ Telegram</h3>
      <p class="small muted">1) Nhắn <b>@BotFather</b> → /newbot để lấy token. 2) Dán token, bấm Lưu. 3) Nhắn một tin bất kỳ cho bot (hoặc thêm bot vào nhóm), rồi bấm Tìm nơi nhận.</p>
      <div class="row"><input type="password" id="tgtoken" autocomplete="off" placeholder="${tg.has_token ? 'Đã lưu token (nhập để thay)' : 'Token bot'}" style="max-width:380px"><button class="btn" id="tgfind">Tìm nơi nhận</button></div>
      <div id="tgchats" style="margin:8px 0"></div>
      <div><b class="small">Thông báo khi có thay đổi</b>${Object.entries(EV).map(([k, l]) => cb('ev_' + k, tg.events[k], l)).join('')}</div>
      <div style="margin-top:8px"><b class="small">Báo cáo</b>${cb('tgd', tg.daily.enabled, 'Hằng ngày lúc')}<input type="time" id="tgtime" value="${esc(tg.daily.time)}" style="max-width:130px">${cb('tgw', tg.weekly.enabled, 'Hằng tuần, 8 giờ sáng thứ Hai')}</div>
      <div class="row" style="margin-top:10px"><button class="btn primary" id="tgsave">${t('save')}</button><button class="btn" id="tgtest">Gửi thử</button><button class="btn" id="tgrep">Gửi báo cáo ngay</button>${tg.has_token ? '<button class="btn danger" id="tgclear">Ngắt kết nối</button>' : ''}</div></div>
    <div class="card"><h3>💾 Sao lưu và phục hồi</h3>
      <p class="small muted">Gồm toàn bộ báo giá, hợp đồng, biên bản (kèm file ký), bảo hành, khách hàng, sản phẩm, mẫu, cài đặt. Không gồm tài khoản đăng nhập và token Telegram. File có giá vốn, hãy giữ kín.</p>
      ${cb('bkon', bk.enabled, 'Tự sao lưu hằng ngày')}
      <div class="grid g3"><label class="f"><span>Giờ</span><input type="time" id="bktime" value="${esc(bk.time)}"></label><label class="f"><span>Giữ bao nhiêu bản tự động</span><input type="number" id="bkkeep" min="1" max="365" value="${esc(bk.keep)}"></label><label class="f"><span>Chép thêm sang thư mục (ổ khác / Google Drive)</span><input type="text" id="bkdir" value="${esc(bk.extra_dir)}" placeholder="vd: D:\\SaoLuuDataPower"></label></div>
      <div class="row" style="margin:10px 0"><button class="btn" id="bksave">${t('save')}</button><button class="btn primary" id="bknow">Sao lưu ngay</button><label class="btn">Phục hồi từ file… <input type="file" id="bkfile" accept=".qmbak" style="display:none"></label></div>
      <table class="list"><thead><tr><th>Bản sao lưu</th><th>Lúc</th><th class="right">Cỡ</th><th></th></tr></thead><tbody>${s.backups.map((b) => `<tr data-n="${esc(b.name)}"><td>${esc(b.name)}</td><td class="nowrap">${esc(b.time)}</td><td class="right">${Math.ceil(b.size / 1024)} KB</td><td class="right nowrap"><a class="btn sm" href="/api/backup/file/${encodeURIComponent(b.name)}">Tải về</a> <button class="btn sm" data-bres>Phục hồi</button> <button class="btn sm danger" data-bdel>✕</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Chưa có bản nào</td></tr>'}</tbody></table></div></div>`;
  $('#lanon').onchange = guard(async (e) => {
    if (!e.target.checked && !confirm('Tắt thì các máy khác sẽ không vào được nữa. Tiếp tục?')) { e.target.checked = true; return; }
    await api('PUT', '/api/system/lan', { enabled: e.target.checked }); toast(t('saved'));
  });
  let chats = tg.chats.map((c) => ({ ...c, on: true }));
  const drawChats = () => { $('#tgchats').innerHTML = chats.length ? chats.map((c, i) => `<label class="row small"><input type="checkbox" data-c="${i}" ${c.on ? 'checked' : ''} style="width:auto"> ${esc(c.name)} <span class="muted">(${esc(c.id)})</span></label>`).join('') : '<span class="small muted">Chưa có nơi nhận</span>'; $$('[data-c]', main).forEach((el) => el.onchange = () => { chats[el.dataset.c].on = el.checked; }); };
  drawChats();
  const saveTg = () => api('PUT', '/api/telegram', { token: $('#tgtoken').value.trim() || undefined, chats: chats.filter((c) => c.on), events: Object.fromEntries(Object.keys(EV).map((k) => [k, $('#ev_' + k).checked])), daily: { enabled: $('#tgd').checked, time: $('#tgtime').value }, weekly: { enabled: $('#tgw').checked } });
  $('#tgsave').onclick = guard(async () => { await saveTg(); toast(t('saved')); pageSystem(main); });
  $('#tgfind').onclick = guard(async () => {
    if ($('#tgtoken').value.trim()) await saveTg();
    const f = await api('POST', '/api/telegram/chats', {});
    for (const c of f) if (!chats.some((x) => x.id === c.id)) chats.push({ ...c, on: false });
    drawChats(); toast(f.length ? 'Tích chọn nơi nhận rồi bấm Lưu' : 'Chưa thấy tin nào. Hãy nhắn cho bot một tin rồi thử lại', !f.length);
  });
  $('#tgtest').onclick = guard(async () => { const r = await api('POST', '/api/telegram/test', {}); toast(`Đã gửi tới ${r.sent}/${r.total} nơi`); });
  $('#tgrep').onclick = guard(async () => { const r = await api('POST', '/api/telegram/report', {}); toast(`Đã gửi báo cáo tới ${r.sent}/${r.total} nơi`); });
  $('#tgclear')?.addEventListener('click', guard(async () => { if (!confirm('Xoá token và nơi nhận?')) return; await api('PUT', '/api/telegram', { clear: true }); pageSystem(main); }));
  $('#bksave').onclick = guard(async () => { await api('PUT', '/api/backup/config', { enabled: $('#bkon').checked, time: $('#bktime').value, keep: Number($('#bkkeep').value), extra_dir: $('#bkdir').value.trim() }); toast(t('saved')); });
  $('#bknow').onclick = guard(async () => { const r = await api('POST', '/api/backup', {}); toast(r.warning || `Đã sao lưu ${r.name}`, !!r.warning); pageSystem(main); });
  const ask = (n) => prompt(`PHỤC HỒI TỪ: ${n}\n\nToàn bộ dữ liệu hiện tại sẽ bị thay bằng bản này. Dữ liệu hiện tại được tự sao lưu trước.\n\nGõ PHUC HOI để xác nhận:`) === 'PHUC HOI';
  const done = async (r) => { toast(`Đã phục hồi. Bản trước đó lưu ở ${r.safety}`); await loadMeta(); pageSystem(main); };
  $$('[data-bres]', main).forEach((b) => b.onclick = guard(async () => { const n = b.closest('tr').dataset.n; if (ask(n)) await done(await api('POST', `/api/backup/restore/${encodeURIComponent(n)}`, { confirm: 'PHUC HOI' })); }));
  $$('[data-bdel]', main).forEach((b) => b.onclick = guard(async () => { const n = b.closest('tr').dataset.n; if (!confirm(`Xoá hẳn bản ${n}?`)) return; await api('DELETE', `/api/backup/file/${encodeURIComponent(n)}`); pageSystem(main); }));
  $('#bkfile').onchange = guard(async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f || !ask(f.name)) return;
    const r = await fetch('/api/backup/upload', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Confirm': 'PHUC HOI' }, body: f });
    const j = await r.json(); if (!r.ok) throw new Error(j.error); await done(j);
  });
}

/* ---------- nhật ký thao tác ---------- */
const AUDIT_FIELD = { number: 'Số', status: 'Trạng thái', total: 'Tổng tiền', subtotal: 'Tiền hàng', vat_amount: 'Tiền VAT', vat_percent: 'VAT %', discount: 'Chiết khấu', items: 'Hàng hoá', title: 'Tiêu đề', notes: 'Ghi chú', name: 'Tên', full_name: 'Họ tên', username: 'Tên đăng nhập', password: 'Mật khẩu', role: 'Vai trò', active: 'Đang dùng', phone: 'Điện thoại', email: 'Email', address: 'Địa chỉ', company: 'Công ty', tax_code: 'MST', code: 'Mã', category: 'Danh mục', unit: 'ĐVT', price1: 'Giá 1', price2: 'Giá 2', price3: 'Giá 3', paid_amount: 'Đã thu', customer_name: 'Khách hàng', customer_phone: 'SĐT khách', customer_address: 'Địa chỉ khách', customer_company: 'Công ty khách', buyer_name: 'Bên mua', receiver_name: 'Bên nhận', product_name: 'Sản phẩm', serial: 'Serial', defect: 'Lỗi', distributor: 'NPP', received_date: 'Ngày nhận', sent_date: 'Ngày gửi NPP', npp_return_date: 'NPP trả', return_date: 'Ngày trả khách', result: 'Kết quả', quote_date: 'Ngày báo giá', contract_date: 'Ngày HĐ', handover_date: 'Ngày bàn giao', file_name: 'File đính kèm', exchange_type: 'Kiểu đổi', new_product: 'Hàng mới', new_serial: 'Serial mới', new_warranty_until: 'BH mới đến', exchange_diff: 'Tiền bù', exchange_reason: 'Lý do đổi', stock_serial: 'Serial nhập kho', html: 'Nội dung mẫu', 'extra.gia_von': 'Giá vốn', 'extra.lai_pct': 'Lãi %' };
async function pageAudit(main) {
  let page = 1, first = true;
  const pd = (n) => String(n).padStart(2, '0'), ds = (d) => `${d.getFullYear()}-${pd(d.getMonth() + 1)}-${pd(d.getDate())}`;
  main.innerHTML = `<div class="page-head"><h1>${esc(t('nav_audit'))}</h1><a class="btn" id="axp">⬇ Xuất Excel (CSV)</a></div>
    <div class="toolbar"><input type="text" id="aq" placeholder="Tìm số báo giá, tên khách, nội dung…" style="max-width:260px">
      <select id="au" style="max-width:160px"><option value="">Mọi người</option></select><select id="am" style="max-width:170px"><option value="">Mọi chức năng</option></select>
      <select id="aa" style="max-width:170px"><option value="">Mọi thao tác</option></select>
      <select id="as" style="max-width:140px"><option value="">Web + Claude</option><option value="web">Web</option><option value="ai">Claude</option></select>
      <input type="date" id="af" title="Từ ngày" style="max-width:150px"><input type="date" id="at" title="Đến ngày" style="max-width:150px">
      <button class="btn sm" data-d="0">Hôm nay</button><button class="btn sm" data-d="6">7 ngày</button><button class="btn sm" data-d="-1">Bỏ lọc</button></div>
    <div id="alist"></div>`;
  const qs = () => new URLSearchParams({ q: $('#aq').value, username: $('#au').value, module: $('#am').value, act: $('#aa').value, source: $('#as').value, from: $('#af').value, to: $('#at').value }).toString();
  const load = guard(async () => {
    $('#axp').href = '/api/audit/export?' + qs();
    const r = await api('GET', `/api/audit?limit=50&page=${page}&${qs()}`);
    if (!$('#alist')) return;
    if (first) {
      first = false;
      const add = (id, list) => $(id).insertAdjacentHTML('beforeend', list.map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join(''));
      add('#au', r.users.map((x) => [x, x])); add('#am', Object.entries(r.modules)); add('#aa', Object.entries(r.acts));
    }
    const pages = Math.max(1, Math.ceil(r.total / r.size)), color = { delete: 'var(--danger)', fail: 'var(--danger)', denied: 'var(--danger)', create: 'var(--ok)', restore: 'var(--warn)', edit: 'var(--accent)' };
    const fl = (k) => AUDIT_FIELD[k] || k;
    const note = (l) => (l.source === 'ai' || l.action === r.acts[l.act] ? '' : l.action);
    const chg = (l) => (l.act === 'edit' || l.act === 'restore') && l.changes?.length ? l.changes.slice(0, 3).map((c) => fl(c.f)).join(', ') + (l.changes.length > 3 ? ` +${l.changes.length - 3}` : '') : '';
    $('#alist').innerHTML = r.rows.length ? `<table class="list"><thead><tr><th>Lúc</th><th>Người</th><th>Chức năng</th><th>Thao tác</th><th>Đối tượng</th><th>Trường đã đổi</th><th>Máy</th></tr></thead><tbody>
      ${r.rows.map((l, i) => `<tr class="click" data-i="${i}"><td class="nowrap">${esc(l.created_at)}</td><td class="nowrap">${l.source === 'ai' ? '🤖 ' : ''}${esc(l.username)}</td><td>${esc(r.modules[l.module] || l.module || '')}</td><td><b style="color:${color[l.act] || 'inherit'}">${esc(r.acts[l.act] || l.action)}</b><div class="small muted">${esc(l.act ? note(l) : '')}</div></td><td style="overflow-wrap:anywhere">${esc(l.detail)}</td><td class="small muted">${esc(chg(l))}</td><td class="small muted nowrap">${esc(l.ip)}</td></tr>`).join('')}</tbody></table>
      <div class="row" style="margin-top:12px"><button class="btn sm" id="ap" ${page <= 1 ? 'disabled' : ''}>‹ Trước</button><span class="small muted">Trang ${page}/${pages} · ${r.total} dòng</span><button class="btn sm" id="an" ${page >= pages ? 'disabled' : ''}>Sau ›</button></div>` : `<div class="card empty">Không có dòng nào</div>`;
    if ($('#ap')) { $('#ap').onclick = () => { page--; load(); window.scrollTo(0, 0); }; $('#an').onclick = () => { page++; load(); window.scrollTo(0, 0); }; }
    $$('#alist tr.click').forEach((tr) => tr.onclick = () => {
      const l = r.rows[tr.dataset.i], ch = Array.isArray(l.changes) ? l.changes : [];
      modal(`${r.acts[l.act] || l.action} · ${r.modules[l.module] || l.module || ''}`, `<div class="small"><b>${esc(l.detail)}</b><br>${esc(l.created_at)} · ${esc(l.username)}${l.ip ? ' · máy ' + esc(l.ip) : ''}${note(l) ? ' · ' + esc(note(l)) : ''}</div>
        ${ch.length ? `<div style="overflow-x:auto"><table class="list small"><thead><tr><th>Trường</th><th>Trước</th><th>Sau</th></tr></thead><tbody>${ch.map((c) => `<tr><td>${esc(fl(c.f))}</td><td style="white-space:pre-wrap;overflow-wrap:anywhere;color:var(--muted)">${esc(c.o)}</td><td style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(c.n)}</td></tr>`).join('')}</tbody></table></div>` : '<span class="muted small">Không có chi tiết thay đổi</span>'}`);
    });
  });
  const again = () => { page = 1; load(); };
  $('#aq').oninput = debounce(again); ['#au', '#am', '#aa', '#as', '#af', '#at'].forEach((k) => { $(k).onchange = again; });
  $$('[data-d]', main).forEach((b) => b.onclick = () => {
    const n = Number(b.dataset.d), f = new Date(); f.setDate(f.getDate() - Math.max(0, n));
    $('#af').value = n < 0 ? '' : ds(f); $('#at').value = n < 0 ? '' : ds(new Date());
    if (n < 0) ['#aq', '#au', '#am', '#aa', '#as'].forEach((k) => { $(k).value = ''; });
    again();
  });
  load();
}
