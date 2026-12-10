/* Quote Manager – single page UI (vanilla JS, no build step) */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => new Intl.NumberFormat(LANG === 'en' ? 'en-US' : 'vi-VN', { maximumFractionDigits: 2 }).format(Number(n) || 0);
const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
const fdate = (d) => { if (!d) return ''; const x = new Date(String(d).replace(' ', 'T')); return isNaN(x) ? d : x.toLocaleDateString(LANG === 'en' ? 'en-GB' : 'vi-VN'); };
const debounce = (fn, ms = 250) => { let tm; return (...a) => { clearTimeout(tm); tm = setTimeout(() => fn(...a), ms); }; };
const META = { settings: {}, quote_types: [], product_fields: [], templates: [], terms_sets: [], categories: [], stats: {} };
const fieldLabel = (f) => (LANG === 'en' && f.label_en) || f.label || f.key;

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { renderLogin(); throw new Error('auth'); }
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error(data.error || data || r.statusText);
  return data;
}
function toast(msg, err) {
  const el = document.createElement('div'); el.className = 'toast' + (err ? ' err' : ''); el.textContent = msg;
  document.body.appendChild(el); setTimeout(() => el.remove(), err ? 5000 : 2200);
}
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { if (e.message !== 'auth') toast(e.message, true); } };
async function loadMeta() { Object.assign(META, await api('GET', '/api/meta')); }
const statusBadge = (s) => `<span class="badge st-${s}">${esc(t('s_' + s))}</span>`;
const typeName = (code) => { const x = META.quote_types.find((q) => q.code === code); return x ? (LANG === 'en' ? x.name_en || x.name : x.name) : (code || ''); };
const priceLabel = (i) => META.settings[`price_label_${i}`] || t('price' + i);

function modal(title, body, foot = '', { wide = false } = {}) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><div class="modal-head"><h2>${esc(title)}</h2><button class="x" data-close>×</button></div>
    <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) bg._downOnBg = true; });
  bg.addEventListener('mouseup', (e) => { if (e.target === bg && bg._downOnBg) bg.remove(); bg._downOnBg = false; });
  bg.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => bg.remove());
  document.body.appendChild(bg);
  const esck = (e) => { if (e.key === 'Escape' && document.body.lastElementChild === bg) { bg.remove(); document.removeEventListener('keydown', esck); } };
  document.addEventListener('keydown', esck);
  return bg;
}
const formData = (root) => {
  const o = {};
  $$('[name]', root).forEach((el) => { o[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
  return o;
};

// ---------------- shell / router ----------------
const PAGES = { quotes: pageQuotes, contracts: pageContracts, handovers: pageHandovers, warranties: pageWarranties, distributors: pageDistributors, customers: pageCustomers, products: pageProducts, templates: pageTemplates, terms: pageTerms, settings: pageSettings, users: pageUsers, audit: pageAudit, system: pageSystem };
const ICONS = { quotes: '📄', contracts: '📝', handovers: '🤝', warranties: '🛠️', distributors: '🚚', customers: '👥', products: '📦', templates: '🎨', terms: '📋', settings: '⚙️', users: '🔐', audit: '🕘', system: '🖥️' };
function renderShell() {
  applyPermCss();
  document.documentElement.lang = LANG;
  $('#root').innerHTML = `<div class="app">
    <aside class="side">
      <div class="logo"><span>VT</span>${esc(t('app_name'))}</div>
      <nav class="nav">${Object.keys(PAGES).filter(canPage).map((p) => `<a href="#${p}" data-p="${p}">${ICONS[p]} ${esc(t('nav_' + p))}</a>`).join('')}</nav>
      <div class="bottom">
        <div class="lang-sw">${Object.entries(LANGS).map(([k, v]) => `<button class="btn sm ${k === LANG ? 'on' : ''}" data-lang="${k}" title="${esc(v)}">${k.toUpperCase()}</button>`).join('')}</div>
        <div class="small" style="margin:6px 0">👤 ${esc(META.me?.full_name || '')}</div><button class="btn sm ghost" id="mypw">Đổi mật khẩu</button> <button class="btn sm ghost" id="logout">${esc(t('logout'))}</button>
      </div>
    </aside>
    <main class="main" id="main"></main></div>`;
  $$('[data-lang]').forEach((b) => b.onclick = () => { setLang(b.dataset.lang); renderShell(); route(); });
  $('#mypw').onclick = openMyPassword;
  pinTop($('#main'));
  $('#logout').onclick = async () => { await api('POST', '/api/auth/logout'); location.reload(); };
}
/* Đo chiều cao phần ghim để thanh lọc và tiêu đề bảng nằm ngay dưới nhau */
function pinTop(main) {
  const px = (el) => (el ? Math.floor(el.getBoundingClientRect().height) : 0);
  const set = () => { main.style.setProperty('--pin1', px($(':scope > .page-head', main)) + 'px'); main.style.setProperty('--pin2', px($(':scope > .toolbar', main)) + 'px'); };
  const ro = new ResizeObserver(set);
  new MutationObserver(() => { ro.disconnect(); ro.observe(main); $$(':scope > .page-head, :scope > .toolbar', main).forEach((el) => ro.observe(el)); set(); }).observe(main, { childList: true });
}
function route() {
  const first = Object.keys(PAGES).find(canPage);
  let p = (location.hash.slice(1) || 'quotes').split('/')[0];
  if (!PAGES[p] || !canPage(p)) p = first;
  if (!p) { $('#main').innerHTML = '<div class="card empty">Tài khoản chưa được cấp quyền. Hãy liên hệ quản trị viên.</div>'; return; }
  if (route.last !== p) { route.last = p; window.scrollTo(0, 0); }
  $$('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.p === p));
  guard(PAGES[p])($('#main'));
}
window.addEventListener('hashchange', route);
const boot = guard(async () => { await loadMeta(); renderShell(); route(); });

// ---------------- quotes ----------------
async function pageQuotes(main) {
  const st = META.stats || {};
  main.innerHTML = `<div class="page-head"><h1>${esc(t('nav_quotes'))}</h1><button class="btn primary" id="newq">＋ ${esc(t('new_quote'))}</button></div>
    <div class="stats">
      <div class="stat"><span class="muted small">${t('st_quotes')}</span><b>${st.n || 0}</b></div>
      <div class="stat"><span class="muted small">${t('st_value')}</span><b>${money(st.sum)}</b></div>
      <div class="stat"><span class="muted small">${t('st_accepted')}</span><b>${st.acc || 0} · ${money(st.acc_sum)}</b></div>
      <div class="stat"><span class="muted small">${t('st_customers')}</span><b>${st.customers || 0}</b></div>
    </div>
    <div class="toolbar">
      <input type="text" id="qs" placeholder="${esc(t('search'))}" style="max-width:320px">
      <select id="qst" style="max-width:200px"><option value="">${t('all_status')}</option>${Object.keys(META.statuses || {}).map((s) => `<option value="${s}">${esc(t('s_' + s))}</option>`).join('')}</select>
      <select id="qty" style="max-width:240px"><option value="">${t('all_types')}</option>${META.quote_types.map((x) => `<option value="${esc(x.code)}">${esc(typeName(x.code))}</option>`).join('')}</select>
    </div>
    <div id="qlist"></div>`;
  $('#newq').onclick = () => openQuoteEditor();
  const load = guard(async () => {
    const [rows, hos] = await Promise.all([api('GET', `/api/quotes?search=${encodeURIComponent($('#qs').value)}&status=${$('#qst').value}&quote_type=${$('#qty').value}`), can('handovers') ? api('GET', '/api/handovers?limit=2000') : []]);
    const hoBy = {}; for (const h of hos) if (h.quote_id && !hoBy[h.quote_id]) hoBy[h.quote_id] = h;
    const hoBtn = (q) => { const h = hoBy[q.id]; return h
      ? `<button class="btn sm" data-act="bbbg" data-stop title="Biên bản ${esc(h.number)} · ${esc(h.status_label)}${h.has_file ? ' · có file ký' : ''}" style="${h.status === 'pending' ? 'border-color:#e0a100;color:#a06b00' : 'border-color:#2e9d5b;color:#1f7a44'}">BBBG${h.has_file ? ' 📎' : h.status === 'pending' ? ' ⏳' : ' ✓'}</button>`
      : can('handovers', 'create') ? `<button class="btn sm" data-act="bbbg" data-stop title="Lập biên bản bàn giao từ báo giá này">BBBG</button>` : ''; };
    $('#qlist').innerHTML = rows.length ? `<table class="list"><thead><tr><th>${t('q_number')}</th><th>${t('q_date')}</th><th>${t('q_customer')}</th><th>${t('q_type')}</th>
      <th class="right">${t('q_total')}</th><th>${t('q_status')}</th><th>${t('q_version')}</th><th></th></tr></thead><tbody>
      ${rows.map((q) => `<tr class="click" data-id="${q.id}">
        <td class="nowrap"><b>${esc(q.number)}</b>${q.language === 'en' ? ' <span class="tag">EN</span>' : ''}<div class="small muted">${esc(q.title || '')}</div></td>
        <td class="nowrap">${fdate(q.quote_date || q.created_at)}</td>
        <td>${esc(q.customer_name || '')}<div class="small muted">${esc([q.customer_phone, q.customer_company].filter(Boolean).join(' · '))}</div></td>
        <td class="small">${esc(typeName(q.quote_type))}</td>
        <td class="right nowrap"><b>${money(q.total)}</b></td>
        <td><select class="st-sel" data-id="${q.id}" style="padding:3px 6px;width:auto">${Object.keys(META.statuses).map((s) => `<option value="${s}" ${s === q.status ? 'selected' : ''}>${esc(t('s_' + s))}</option>`).join('')}</select></td>
        <td class="small muted">v${q.version}</td>
        <td class="nowrap right">
          <a class="btn sm" href="/api/quotes/${q.id}/pdf" target="_blank" data-stop>${t('pdf')}</a>
          <button class="btn sm" data-act="hist" data-stop>${t('history')}</button>
          <button class="btn sm" data-act="hd" data-stop title="Tạo hợp đồng mua bán từ báo giá này">HĐ</button>
          ${hoBtn(q)}
          <button class="btn sm" data-act="dup" data-stop title="${esc(t('duplicate'))}">⧉</button>
          <button class="btn sm danger" data-act="del" data-stop>✕</button></td></tr>`).join('')}</tbody></table>`
      : `<div class="card empty">${t('none')}</div>`;
    $$('#qlist tr.click').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('[data-stop], select')) return; openQuoteEditor(tr.dataset.id); });
    $$('#qlist .st-sel').forEach((s) => s.onchange = guard(async () => {
      await api('POST', `/api/quotes/${s.dataset.id}/status`, { status: s.value }); META.stats = (await api('GET', '/api/meta')).stats;
      if (s.value === 'accepted' && !hoBy[s.dataset.id]) { toast('Đã lưu · đã tạo biên bản bàn giao lưu kèm'); load(); } else toast(t('saved'));
    }));
    $$('#qlist [data-act]').forEach((b) => b.onclick = guard(async () => {
      const id = b.closest('tr').dataset.id;
      if (b.dataset.act === 'hist') openHistory(id);
      if (b.dataset.act === 'hd') openContractFromQuote(id);
      if (b.dataset.act === 'bbbg') openHandoverForQuote(id);
      if (b.dataset.act === 'dup') { const q = await api('POST', `/api/quotes/${id}/duplicate`); toast(q.number); openQuoteEditor(q.id); load(); }
      if (b.dataset.act === 'del' && confirm(t('confirm_delete'))) { await api('DELETE', `/api/quotes/${id}`); toast(t('deleted')); load(); }
    }));
  });
  $('#qs').oninput = debounce(load); $('#qst').onchange = load; $('#qty').onchange = load;
  window._reloadQuotes = load;
  load();
}

const opt = (v, label, sel) => `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(label)}</option>`;

async function openQuoteEditor(id, preset = {}) {
  await loadMeta();
  const S = META.settings;
  const q = id ? await api('GET', `/api/quotes/${id}`) : {
    items: [], discount: 0, vat_percent: Number(S.default_vat) || 0, validity_days: 15, price_level: 1, status: 'draft',
    quote_type: META.quote_types[0]?.code || '', language: 'vi',
    template_id: META.templates.find((x) => x.is_default)?.id, terms_set_id: META.terms_sets.find((x) => x.is_default)?.id, terms: null, extra: {}, template_options: {}, ...preset,
  };
  if (!id && !q.terms) {
    const ts = META.terms_sets.find((x) => String(x.id) === String(q.terms_set_id));
    if (ts) { q.terms = { payment_terms: ts.payment_terms, delivery_terms: ts.delivery_terms, warranty_terms: ts.warranty_terms, other_terms: ts.other_terms }; q.validity_days = ts.validity_days; }
  }
  q.terms = q.terms || {};
  let items = (q.items || []).map((x) => ({ ...x }));

  const body = `
    <div class="grid g2">
      <div class="search-wrap"><input type="text" name="customer_name" placeholder="${esc(t('cust_name'))}" value="${esc(q.customer_name)}" autocomplete="off"><div class="dropdown hidden" id="custdd"></div></div>
      <input type="text" name="customer_phone" placeholder="${esc(t('cust_phone'))}" value="${esc(q.customer_phone)}">
    </div>
    <div class="grid g2">
      <input type="email" name="customer_email" placeholder="${esc(t('cust_email'))}" value="${esc(q.customer_email)}">
      <input type="text" name="customer_company" placeholder="${esc(t('cust_company'))}" value="${esc(q.customer_company)}">
    </div>
    <input type="text" name="customer_address" placeholder="${esc(t('cust_address'))}" value="${esc(q.customer_address)}">
    <input type="hidden" name="customer_id" value="${esc(q.customer_id || '')}">
    <div class="grid g4">
      <label class="f"><span>${t('quote_type')}</span><select name="quote_type">${META.quote_types.map((x) => opt(x.code, typeName(x.code), q.quote_type)).join('')}</select></label>
      <label class="f"><span>${t('price_level')}</span><select name="price_level">${[1, 2, 3].map((i) => opt(i, `${i} · ${priceLabel(i)}`, q.price_level)).join('')}</select></label>
      <label class="f"><span>${t('quote_lang')}</span><select name="language">${opt('vi', 'Tiếng Việt', q.language)}${opt('en', 'English', q.language)}</select></label>
      <label class="f"><span>${t('quote_date')}</span><input type="date" name="quote_date" value="${esc(q.quote_date || new Date().toISOString().slice(0, 10))}"></label>
    </div>
    <input type="text" name="title" placeholder="${esc(t('quote_title'))}" value="${esc(q.title)}">
    <div class="search-wrap"><span class="ico">⌕</span><input type="text" id="psearch" placeholder="${esc(t('product_search'))}" autocomplete="off"><div class="dropdown hidden" id="pdd"></div></div>
    <div><button class="chip" id="addcustom" type="button">＋${esc(t('custom_item'))}</button></div>
    <div>
      <div class="items-head"><div>${t('col_item')}</div><div>${t('col_qty_size')}</div><div>${t('col_price')}</div><div>${t('col_amount')}</div><div></div></div>
      <div id="items"></div>
    </div>
    <div class="grid g3">
      <label class="f"><span>${t('discount')}</span><input type="text" name="discount" value="${money(q.discount)}" inputmode="decimal"></label>
      <label class="f"><span>${t('vat')}</span><input type="number" name="vat_percent" value="${esc(q.vat_percent)}" step="0.1"></label>
      <label class="f"><span>${t('validity')}</span><input type="number" name="validity_days" value="${esc(q.validity_days)}"></label>
    </div>
    <div class="grid g2">
      <label class="f"><span>${t('template')}</span><select name="template_id">${META.templates.map((x) => opt(x.id, x.name + (x.is_default ? ' ' + t('default_suffix') : ''), q.template_id)).join('')}</select></label>
      <label class="f"><span>${t('terms_set')}</span><select name="terms_set_id"><option value="">—</option>${META.terms_sets.map((x) => opt(x.id, x.name, q.terms_set_id)).join('')}</select></label>
    </div>
    <textarea name="notes" placeholder="${esc(t('notes_ph'))}" rows="3">${esc(q.notes)}</textarea>
    <details class="box"><summary>${t('terms_detail')}</summary><div class="grid g2">
      ${['payment_terms', 'delivery_terms', 'warranty_terms', 'other_terms'].map((k) => `<label class="f"><span>${t(k)}</span><textarea data-term="${k}" rows="2">${esc(q.terms[k])}</textarea></label>`).join('')}
    </div></details>
    <details class="box"><summary>${t('extra_fields')} · ${t('format_opts')}</summary><div class="grid g2">
      <label class="f"><span>${t('extra_fields')}</span><textarea id="extra" rows="4" placeholder="du_an = Nhà phố Q7">${esc(Object.entries(q.extra || {}).map(([k, v]) => `${k} = ${v}`).join('\n'))}</textarea><span class="small muted">${esc(t('extra_hint'))}</span></label>
      <label class="f"><span>${t('format_opts')}</span><textarea id="topts" rows="4" placeholder='{"primary_color":"#c0392b"}'>${esc(Object.keys(q.template_options || {}).length ? JSON.stringify(q.template_options, null, 1) : '')}</textarea><span class="small muted">${esc(t('format_hint'))}</span></label>
    </div></details>
    <div class="totals" id="totals"></div>
    ${id ? `<input type="text" name="change_note" placeholder="${esc(t('change_note'))}">` : ''}`;
  const foot = `${id ? `<span class="muted small" style="margin-right:auto">${esc(q.number)} · v${q.version} · ${statusBadge(q.status)}</span>` : ''}
    <select name="status" form="" id="qstatus" style="width:auto">${Object.keys(META.statuses).map((s) => opt(s, t('s_' + s), q.status)).join('')}</select>
    <button class="btn" data-close>${t('cancel')}</button>
    <button class="btn" id="savepdf">${t('save_pdf')}</button>
    <button class="btn primary" id="saveq">${t('save_draft')}</button>`;
  const m = modal(id ? `${t('edit_quote')} ${q.number}` : t('compose_quote'), body, foot);
  const F = (n) => $(`[name="${n}"]`, m);

  function renderItems() {
    const box = $('#items', m);
    if (!items.length) { box.innerHTML = `<div class="items-empty">${esc(t('items_empty'))}</div>`; renderTotals(); return; }
    box.innerHTML = items.map((it, i) => `<div class="item-row" data-i="${i}">
      <div><input type="text" data-k="name" value="${esc(it.name)}" placeholder="${esc(t('item_name'))}">
        ${it.code ? `<span class="tag">${esc(it.code)}</span>` : ''}
        <textarea data-k="description" rows="1" placeholder="${esc(t('item_desc'))}">${esc(it.description)}</textarea></div>
      <div><div class="qs"><input type="text" data-k="qty" value="${esc(it.qty)}" inputmode="decimal" title="${esc(t('qty'))}"><input type="text" data-k="size" value="${esc(it.size)}" placeholder="${esc(t('size'))}"></div>
        <input type="text" data-k="unit" value="${esc(it.unit)}" placeholder="${esc(t('unit'))}" style="margin-top:4px"></div>
      <div><input type="text" data-k="unit_price" value="${money(it.unit_price)}" class="right" inputmode="decimal"></div>
      <div class="amt">${money(num(it.qty) * num(it.unit_price))}</div>
      <div><button class="btn sm ghost" data-del>✕</button></div></div>`).join('');
    $$('.item-row', box).forEach((row) => {
      const it = items[row.dataset.i];
      $$('[data-k]', row).forEach((inp) => inp.oninput = () => {
        const k = inp.dataset.k;
        it[k] = ['qty', 'unit_price'].includes(k) ? num(inp.value) : inp.value;
        $('.amt', row).textContent = money(num(it.qty) * num(it.unit_price)); renderTotals();
      });
      $('[data-k=unit_price]', row).onblur = (e) => { e.target.value = money(it.unit_price); };
      $('[data-del]', row).onclick = () => { items.splice(row.dataset.i, 1); renderItems(); };
    });
    renderTotals();
  }
  function renderTotals() {
    const sub = items.reduce((s, it) => s + num(it.qty) * num(it.unit_price), 0);
    const disc = num(F('discount').value), after = Math.max(0, sub - disc), vat = after * (Number(F('vat_percent').value) || 0) / 100;
    $('#totals', m).innerHTML = `<span class="muted">${t('subtotal')}</span><span class="right">${money(sub)}</span>
      ${disc ? `<span class="muted">${t('discount')}</span><span class="right">- ${money(disc)}</span>` : ''}
      ${vat ? `<span class="muted">${t('vat_amount')}</span><span class="right">${money(vat)}</span>` : ''}
      <span class="grand">${t('total')}</span><span class="right grand">${money(after + vat)}</span>`;
  }
  F('discount').oninput = renderTotals; F('discount').onblur = (e) => { e.target.value = money(num(e.target.value)); };
  F('vat_percent').oninput = renderTotals;
  renderItems();

  // product search
  const pin = $('#psearch', m), pdd = $('#pdd', m);
  const addProduct = (p) => {
    const lvl = Number(F('price_level').value) || 1;
    items.push({ product_id: p.id, code: p.code, name: p.name, unit: p.unit, description: p.quote_info || '', qty: 1, size: '', unit_price: p['price' + lvl] || p.price1 || 0, extra: { ...(p.extra || {}) } });
    pin.value = ''; pdd.classList.add('hidden'); renderItems();
  };
  pin.oninput = debounce(guard(async () => {
    if (!pin.value.trim()) return pdd.classList.add('hidden');
    const rows = await api('GET', `/api/products?search=${encodeURIComponent(pin.value)}&limit=30`);
    const lvl = Number(F('price_level').value) || 1;
    pdd.innerHTML = rows.length ? rows.map((p, i) => `<div class="opt" data-i="${i}"><div class="grow"><b>${esc(p.name)}</b> <span class="tag">${esc(p.code || '')}</span>
      <div class="small muted">${esc(p.category || '')} ${p.unit ? '· ' + esc(p.unit) : ''}</div></div><div class="right nowrap">${money(p['price' + lvl] || p.price1)}</div></div>`).join('')
      : `<div class="opt muted">${t('none')}</div>`;
    pdd.classList.remove('hidden');
    $$('.opt[data-i]', pdd).forEach((o) => o.onclick = () => addProduct(rows[o.dataset.i]));
  }), 200);
  pin.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('.opt[data-i]', pdd)?.click(); } };
  $('#addcustom', m).onclick = () => { items.push({ name: '', qty: 1, unit_price: 0, size: '', unit: '', description: '' }); renderItems(); $$('.item-row [data-k=name]', m).pop()?.focus(); };

  // re-price on level change
  F('price_level').onchange = guard(async () => {
    const lvl = Number(F('price_level').value);
    for (const it of items) if (it.product_id) { try { const p = await api('GET', `/api/products/${it.product_id}`); it.unit_price = p['price' + lvl] || p.price1; } catch { /* removed */ } }
    renderItems();
  });
  // customer autocomplete
  const cin = F('customer_name'), cdd = $('#custdd', m);
  const cust = debounce(guard(async (v) => {
    if (!v.trim()) return cdd.classList.add('hidden');
    const rows = await api('GET', `/api/customers?search=${encodeURIComponent(v)}&limit=8`);
    if (!rows.length) return cdd.classList.add('hidden');
    cdd.innerHTML = rows.map((c, i) => `<div class="opt" data-i="${i}"><div class="grow"><b>${esc(c.name)}</b><div class="small muted">${esc([c.code, c.phone, c.company, c.email].filter(Boolean).join(' · '))}</div></div></div>`).join('');
    cdd.classList.remove('hidden');
    $$('.opt', cdd).forEach((o) => o.onmousedown = () => {
      const c = rows[o.dataset.i];
      F('customer_id').value = c.id; cin.value = c.name; F('customer_phone').value = c.phone || ''; F('customer_email').value = c.email || '';
      F('customer_company').value = c.company || ''; F('customer_address').value = c.address || ''; cdd.classList.add('hidden');
    });
  }), 200);
  cin.oninput = () => { F('customer_id').value = ''; cust(cin.value); };
  cin.onblur = () => setTimeout(() => cdd.classList.add('hidden'), 150);
  m.addEventListener('click', (e) => { if (!e.target.closest('.search-wrap')) pdd.classList.add('hidden'); });

  // terms set / type
  F('terms_set_id').onchange = () => {
    const ts = META.terms_sets.find((x) => String(x.id) === F('terms_set_id').value);
    if (!ts) return;
    for (const k of ['payment_terms', 'delivery_terms', 'warranty_terms', 'other_terms']) $(`[data-term=${k}]`, m).value = ts[k] || '';
    F('validity_days').value = ts.validity_days;
  };
  F('quote_type').onchange = () => {
    const qt = META.quote_types.find((x) => x.code === F('quote_type').value);
    if (qt?.template_id) F('template_id').value = qt.template_id;
    if (qt?.terms_set_id) { F('terms_set_id').value = qt.terms_set_id; F('terms_set_id').onchange(); }
  };
  F('template_id').onchange = () => {
    const tp = META.templates.find((x) => String(x.id) === F('template_id').value);
    if (tp && /english|\(en\)/i.test(tp.name)) F('language').value = 'en';
  };

  const collect = () => {
    const d = formData(m);
    if (!d.customer_name.trim()) throw new Error(t('need_customer'));
    if (!items.length) throw new Error(t('need_items'));
    let tOpts = {};
    const raw = $('#topts', m).value.trim();
    if (raw) { try { tOpts = JSON.parse(raw); } catch { throw new Error('JSON: ' + t('format_opts')); } }
    const extra = {};
    $('#extra', m).value.split('\n').forEach((l) => { const i = l.indexOf('='); if (i > 0) extra[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
    return {
      ...d, status: $('#qstatus', m).value, customer_id: d.customer_id ? Number(d.customer_id) : null,
      price_level: Number(d.price_level), discount: num(d.discount), vat_percent: Number(d.vat_percent) || 0, validity_days: Number(d.validity_days) || 0,
      template_id: Number(d.template_id) || null, terms_set_id: Number(d.terms_set_id) || null,
      terms: Object.fromEntries($$('[data-term]', m).map((x) => [x.dataset.term, x.value])),
      extra, template_options: tOpts,
      items: items.filter((it) => String(it.name || '').trim()).map((it) => ({ ...it, qty: num(it.qty), unit_price: num(it.unit_price) })),
    };
  };
  const save = async () => {
    const d = collect();
    const r = id ? await api('PUT', `/api/quotes/${id}`, d) : await api('POST', '/api/quotes', d);
    toast(`${t('saved')} · ${r.number} v${r.version}`); m.remove(); loadMeta().then(() => { if (location.hash.startsWith('#quotes') || !location.hash) route(); });
    return r;
  };
  $('#saveq', m).onclick = guard(save);
  $('#savepdf', m).onclick = guard(async () => { const w = window.open('about:blank'); try { const r = await save(); w.location = `/api/quotes/${r.id}/pdf`; } catch (e) { w.close(); throw e; } });
}

async function openHistory(id) {
  const [q, revs] = await Promise.all([api('GET', `/api/quotes/${id}`), api('GET', `/api/quotes/${id}/history`)]);
  const m = modal(`${t('history_of')} · ${q.number}`, `<div class="timeline">${revs.map((r) => `<div class="ev">
    <div class="row"><b>v${r.version}</b><span class="muted small">${esc(r.created_at)} · ${t('by')} ${esc(r.author || '')}</span>
    <span style="margin-left:auto" class="row"><button class="btn sm" data-view="${r.id}">${t('view')}</button>${r.version !== q.version ? `<button class="btn sm" data-res="${r.id}">${t('restore')}</button>` : ''}</span></div>
    <div class="small" style="margin-top:4px">${esc(r.change_summary || '')}</div><div class="snap" id="snap${r.id}"></div></div>`).join('')}</div>`, `<button class="btn" data-close>${t('close')}</button>`);
  $$('[data-view]', m).forEach((b) => b.onclick = guard(async () => {
    const box = $('#snap' + b.dataset.view, m);
    if (box.innerHTML) { box.innerHTML = ''; return; }
    const r = await api('GET', `/api/revisions/${b.dataset.view}`); const s = r.snapshot;
    box.innerHTML = `<table class="list small" style="margin-top:6px"><tbody>${(s.items || []).map((it) => `<tr><td>${esc(it.name)}</td><td class="right">${money(it.qty)} ${esc(it.size || '')}</td><td class="right">${money(it.unit_price)}</td><td class="right">${money(it.amount)}</td></tr>`).join('')}
      <tr><td colspan="3" class="right">${t('total')}</td><td class="right"><b>${money(s.total)}</b></td></tr></tbody></table>`;
  }));
  $$('[data-res]', m).forEach((b) => b.onclick = guard(async () => {
    if (!confirm(t('restore_confirm'))) return;
    await api('POST', `/api/quotes/${id}/restore/${b.dataset.res}`); toast(t('saved')); m.remove(); openHistory(id); window._reloadQuotes?.();
  }));
}

// ---------------- customers ----------------
async function pageCustomers(main) {
  main.innerHTML = `<div class="page-head"><h1>${t('nav_customers')}</h1><button class="btn primary" id="newc">＋ ${t('new_customer')}</button></div>
    <div class="toolbar"><input type="text" id="cs" placeholder="${esc(t('search'))}" style="max-width:340px"></div><div id="clist"></div>`;
  const load = guard(async () => {
    const rows = await api('GET', `/api/customers?search=${encodeURIComponent($('#cs').value)}&limit=5000`);
    $('#clist').innerHTML = rows.length ? `<div class="small muted" style="margin:4px 0">${rows.length} khách</div><table class="list"><thead><tr><th>Mã</th><th>${t('name')}</th><th>${t('cust_phone')}</th><th>${t('cust_email')}</th><th>${t('cust_company')}</th>
      <th class="right">${t('quote_count')}</th><th class="right">${t('q_total')}</th><th>${t('last_quote')}</th></tr></thead><tbody>
      ${rows.map((c) => `<tr class="click" data-id="${c.id}"><td style="white-space:nowrap">${esc(c.code)}</td><td><b>${esc(c.name)}</b></td><td>${esc(c.phone)}</td><td>${esc(c.email)}</td><td>${esc(c.company)}</td>
        <td class="right">${c.quote_count}</td><td class="right">${money(c.quote_total)}</td><td class="small muted">${fdate(c.last_quote_at)}</td></tr>`).join('')}</tbody></table>`
      : `<div class="card empty">${t('none')}</div>`;
    $$('#clist tr.click').forEach((tr) => tr.onclick = () => openCustomer(tr.dataset.id, load));
  });
  $('#cs').oninput = debounce(load); $('#newc').onclick = () => openCustomer(null, load);
  load();
}
async function openCustomer(id, reload, preset = {}) {
  const c = id ? await api('GET', `/api/customers/${id}`) : { quotes: [], ...preset };
  const fields = ['name', 'phone', 'email', 'company', 'address', 'tax_code'];
  const lbl = { name: 'cust_name', phone: 'cust_phone', email: 'cust_email', company: 'cust_company', address: 'cust_address', tax_code: 'tax_code' };
  const m = modal(id ? `${c.code} · ${c.name}` : t('new_customer'), `
    <div class="grid g2">${fields.map((f) => `<label class="f"><span>${t(lbl[f])}</span><input type="text" name="${f}" value="${esc(c[f])}"></label>`).join('')}</div>
    <label class="f"><span>${t('notes')}</span><textarea name="notes" rows="2">${esc(c.notes)}</textarea></label>
    ${id ? `<h3 style="margin:8px 0 0">${t('customer_quotes')} (${c.quotes.length})</h3>
      ${c.quotes.length ? `<table class="list"><tbody>${c.quotes.map((q) => `<tr class="click" data-q="${q.id}"><td><b>${esc(q.number)}</b> <span class="small muted">${esc(q.title || '')}</span></td>
        <td class="small">${fdate(q.quote_date || q.created_at)}</td><td>${statusBadge(q.status)}</td><td class="small muted">v${q.version}</td><td class="right"><b>${money(q.total)}</b></td>
        <td class="right"><a class="btn sm" href="/api/quotes/${q.id}/pdf" target="_blank" data-stop>PDF</a></td></tr>`).join('')}</tbody></table>` : `<div class="muted small">${t('none')}</div>`}` : ''}`,
  `${id ? `<button class="btn danger" id="delc" style="margin-right:auto">${t('delete')}</button><button class="btn" id="newqc">＋ ${t('new_quote_for')}</button>` : ''}
   <button class="btn" data-close>${t('cancel')}</button><button class="btn primary" id="savec">${t('save')}</button>`);
  $('#savec', m).onclick = guard(async () => { const r = await api(id ? 'PUT' : 'POST', id ? `/api/customers/${id}` : '/api/customers', formData(m)); toast(t('saved')); m.remove(); reload?.(r); });
  $('#delc', m)?.addEventListener('click', guard(async () => { if (!confirm(t('confirm_delete'))) return; await api('DELETE', `/api/customers/${id}`); m.remove(); reload?.(); }));
  $('#newqc', m)?.addEventListener('click', () => { m.remove(); openQuoteEditor(null, { customer_id: c.id, customer_name: c.name, customer_phone: c.phone, customer_email: c.email, customer_company: c.company, customer_address: c.address }); });
  $$('tr[data-q]', m).forEach((tr) => tr.onclick = (e) => { if (e.target.closest('[data-stop]')) return; m.remove(); openQuoteEditor(tr.dataset.q); });
}

// ---------------- products ----------------
async function pageProducts(main) {
  main.innerHTML = `<div class="page-head"><h1>${t('nav_products')}</h1><button class="btn" id="imp">${t('import_json')}</button><button class="btn primary" id="newp">＋ ${t('new_product')}</button></div>
    <div class="toolbar"><input type="text" id="ps" placeholder="${esc(t('search'))}" style="max-width:340px">
      <select id="pc" style="max-width:220px"><option value="">${t('all_categories')}</option>${META.categories.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div><div id="plist"></div>`;
  const load = guard(async () => {
    const rows = await api('GET', `/api/products?include_inactive=1&search=${encodeURIComponent($('#ps').value)}&category=${encodeURIComponent($('#pc').value)}`);
    // DataPower: giá vốn (trường mở rộng gia_von) hiện ngay sau Giá lẻ, định dạng tiền
    const costF = META.product_fields.find((f) => f.key === 'gia_von' && f.show_in_list);
    const lf = META.product_fields.filter((f) => f.show_in_list && f !== costF);
    $('#plist').innerHTML = rows.length ? `<table class="list"><thead><tr><th>${t('code')}</th><th>${t('name')}</th><th>${t('category')}</th>${lf.map((f) => `<th>${esc(fieldLabel(f))}</th>`).join('')}<th>${t('unit')}</th>
      <th class="right">${esc(priceLabel(1))}</th>${costF ? `<th class="right">${esc(fieldLabel(costF))}</th>` : ''}<th class="right">${esc(priceLabel(2))}</th><th class="right">${esc(priceLabel(3))}</th></tr></thead><tbody>
      ${rows.map((p) => `<tr class="click" data-id="${p.id}" style="${p.active ? '' : 'opacity:.5'}"><td class="nowrap">${esc(p.code)}</td><td><b>${esc(p.name)}</b><div class="small muted">${esc((p.quote_info || '').slice(0, 90))}</div></td>
        <td>${esc(p.category)}</td>${lf.map((f) => `<td class="small">${esc((p.extra || {})[f.key] ?? '')}</td>`).join('')}<td>${esc(p.unit)}</td><td class="right">${money(p.price1)}</td>${costF ? `<td class="right muted">${(p.extra || {}).gia_von != null ? money((p.extra || {}).gia_von) : ''}</td>` : ''}<td class="right">${money(p.price2)}</td><td class="right">${money(p.price3)}</td></tr>`).join('')}</tbody></table>`
      : `<div class="card empty">${t('none')}</div>`;
    $$('#plist tr.click').forEach((tr) => tr.onclick = () => openProduct(tr.dataset.id, load));
  });
  $('#ps').oninput = debounce(load); $('#pc').onchange = load; $('#newp').onclick = () => openProduct(null, load);
  $('#imp').onclick = () => {
    const m = modal(t('import_json'), `<p class="small muted">${esc(t('import_hint'))}</p><textarea id="impt" rows="12" style="font-family:monospace"></textarea>`,
      `<button class="btn" data-close>${t('cancel')}</button><button class="btn primary" id="impgo">${t('save')}</button>`);
    $('#impgo', m).onclick = guard(async () => {
      const raw = $('#impt', m).value.trim(); let products;
      if (raw.startsWith('[')) products = JSON.parse(raw);
      else {
        const lines = raw.split(/\r?\n/).filter(Boolean); const parse = (l) => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) || []).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim());
        const head = parse(lines.shift()); products = lines.map((l) => Object.fromEntries(parse(l).map((v, i) => [head[i], v])));
      }
      const r = await api('POST', '/api/products/bulk', { products });
      toast(`${r.filter((x) => x.ok).length}/${r.length} ${t('saved')}`); m.remove(); await loadMeta(); load();
    });
  };
  load();
}
async function openProduct(id, reload) {
  const p = id ? await api('GET', `/api/products/${id}`) : { active: 1 };
  const defs = META.product_fields || [], ex = p.extra || {};
  const free = Object.entries(ex).filter(([k]) => !defs.some((f) => f.key === k)).map(([k, v]) => `${k} = ${v}`).join('\n');
  const fieldInput = (f, v) => {
    const a = `data-x="${esc(f.key)}"`, val = esc(v ?? '');
    const ctl = f.type === 'textarea' ? `<textarea ${a} rows="2">${val}</textarea>`
      : f.type === 'select' ? `<select ${a}><option value=""></option>${String(f.options || '').split(',').map((o) => o.trim()).filter(Boolean).map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`
      : `<input ${a} type="${f.type === 'number' ? 'number' : f.type === 'url' ? 'url' : 'text'}" value="${val}">`;
    return `<label class="f"><span>${esc(fieldLabel(f))}${f.show_in_quote ? ' <span class="tag">BG</span>' : ''}</span>${ctl}</label>`;
  };
  const m = modal(id ? p.name : t('new_product'), `
    <div class="grid g2"><label class="f"><span>${t('code')}</span><input type="text" name="code" value="${esc(p.code)}"></label>
      <label class="f"><span>${t('name')}</span><input type="text" name="name" value="${esc(p.name)}"></label>
      <label class="f"><span>${t('category')}</span><input type="text" name="category" value="${esc(p.category)}" list="cats"><datalist id="cats">${META.categories.map((c) => `<option>${esc(c)}</option>`).join('')}</datalist></label>
      <label class="f"><span>${t('unit')}</span><input type="text" name="unit" value="${esc(p.unit)}"></label></div>
    <div class="grid g3">${[1, 2, 3].map((i) => `<label class="f"><span>${i}. ${esc(priceLabel(i))}</span><input type="text" name="price${i}" value="${money(p['price' + i])}" inputmode="decimal"></label>`).join('')}</div>
    <label class="f"><span>${t('quote_info')}</span><textarea name="quote_info" rows="3">${esc(p.quote_info)}</textarea></label>
    <label class="f"><span>${t('tech_specs')}</span><textarea name="tech_specs" rows="4">${esc(p.tech_specs)}</textarea></label>
    <label class="f"><span>${t('image_url')}</span><input type="text" name="image_url" value="${esc(p.image_url)}"></label>
    <details class="box" open><summary>${t('extra_info')}</summary>
      <div class="grid g2">${defs.map((f) => fieldInput(f, ex[f.key])).join('')}</div>
      <label class="f" style="margin-top:10px"><span>${t('extra_free')}</span><textarea id="pfree" rows="3" placeholder="${esc(t('extra_free_hint'))}">${esc(free)}</textarea></label>
    </details>
    <label class="row small"><input type="checkbox" name="active" ${p.active ? 'checked' : ''} style="width:auto"> ${t('active')}</label>`,
  `${id ? `<button class="btn danger" id="delp" style="margin-right:auto">${t('delete')}</button>` : ''}<button class="btn" data-close>${t('cancel')}</button><button class="btn primary" id="savep">${t('save')}</button>`);
  $('#savep', m).onclick = guard(async () => {
    const d = formData(m); for (const i of [1, 2, 3]) d['price' + i] = num(d['price' + i]);
    const extra = {};
    $$('[data-x]', m).forEach((el) => { extra[el.dataset.x] = el.type === 'number' && el.value !== '' ? Number(el.value) : el.value.trim(); });
    $('#pfree', m).value.split('\n').forEach((l) => { const i = l.indexOf('='); if (i > 0) extra[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
    d.extra = extra; d.replace_extra = true;
    await api(id ? 'PUT' : 'POST', id ? `/api/products/${id}` : '/api/products', d); toast(t('saved')); m.remove(); await loadMeta(); reload?.();
  });
  $('#delp', m)?.addEventListener('click', guard(async () => { if (!confirm(t('confirm_delete'))) return; await api('DELETE', `/api/products/${id}`); m.remove(); reload?.(); }));
}

// ---------------- templates ----------------
const OPT_TYPES = { primary_color: 'color', accent_color: 'color', text_color: 'color' };
async function pageTemplates(main, selId) {
  if (location.hash.startsWith('#templates/hd')) return pageContractTemplates(main, selId);
  await loadMeta();
  const list = META.templates;
  const cur = await api('GET', `/api/templates/${selId || list.find((x) => x.is_default)?.id || list[0].id}`);
  const quotes = await api('GET', '/api/quotes?limit=30');
  const ref = await api('GET', '/api/template-reference');
  const DEF = {
    primary_color: '#1d4ed8', accent_color: '#f8fafc', text_color: '#1f2937', font_family: '"Segoe UI", Arial, sans-serif', font_size: '12.5px', title_text: 'BẢNG BÁO GIÁ',
    intro_text: '', footer_text: '', logo_height: '64px', logo_asset: '', show_code: true, show_unit: true, show_size: true, show_description: true, show_specs: false, show_images: false,
    show_signature: true, show_bank: true, show_total_words: true, show_customer_box: true, show_extra: true, custom_css: '',
  };
  const opts = { ...DEF, ...(cur.options || {}) };
  main.innerHTML = `<div class="page-head">${tplTabs('bg')}
      <input type="text" id="tname" value="${esc(cur.name)}" style="max-width:300px">
      <label class="row small"><input type="checkbox" id="tdef" ${cur.is_default ? 'checked' : ''} style="width:auto">${t('is_default')}</label>
      <button class="btn" id="tdup">${t('duplicate')}</button><button class="btn danger" id="tdel">${t('delete')}</button><button class="btn primary" id="tsave">${t('save')}</button></div>
    <div class="tpl-layout">
      <div class="tpl-list">${list.map((x) => `<div class="item ${x.id === cur.id ? 'active' : ''}" data-id="${x.id}"><b>${esc(x.name)}</b>${x.is_default ? ` <span class="tag">${t('is_default')}</span>` : ''}<div class="small muted">${esc(x.description || '')}</div></div>`).join('')}
        <button class="btn" id="tnew">＋ ${t('new_template')}</button></div>
      <div class="tpl-edit">
        <div class="tabs"><button class="on" data-tab="html">${t('tab_html')}</button><button data-tab="opts">${t('tab_options')}</button><button data-tab="vars">${t('tab_vars')}</button></div>
        <textarea class="code" id="thtml" spellcheck="false">${esc(cur.html)}</textarea>
        <div class="opts-grid hidden" id="topts">${Object.entries(opts).map(([k, v]) => typeof v === 'boolean'
          ? `<label class="cb"><input type="checkbox" data-o="${k}" ${v ? 'checked' : ''} style="width:auto">${k}</label>`
          : `<label>${k}${k === 'custom_css' || k.endsWith('_text') ? `<textarea data-o="${k}" rows="2">${esc(v)}</textarea>` : `<input type="${OPT_TYPES[k] || 'text'}" data-o="${k}" value="${esc(v)}" ${OPT_TYPES[k] ? 'style="height:36px;padding:2px"' : ''}>`}</label>`).join('')}</div>
        <pre class="ref hidden" id="tvars">${esc(ref)}</pre>
        <input type="text" id="tdesc" placeholder="${esc(t('tpl_desc'))}" value="${esc(cur.description || '')}">
      </div>
      <div class="tpl-edit">
        <div class="row"><span class="small muted nowrap">${t('preview_with')}</span><select id="tq"><option value="">${t('sample_data')}</option>${quotes.map((q) => `<option value="${q.id}">${esc(q.number)} · ${esc(q.customer_name || '')}</option>`).join('')}</select>
          <button class="btn sm" id="tref">${t('refresh')}</button></div>
        <div class="preview-wrap" id="twrap"><iframe class="preview-frame" id="tframe"></iframe></div>
      </div></div>`;
  const collectOpts = () => Object.fromEntries($$('[data-o]', main).map((el) => [el.dataset.o, el.type === 'checkbox' ? el.checked : el.value]));
  const preview = guard(async () => {
    const html = await api('POST', '/api/templates/preview', { html: $('#thtml').value, options: collectOpts(), quote_id: $('#tq').value || undefined });
    $('#tframe').srcdoc = html;
    fitPreview();
  });
  const fitPreview = () => {
    const w = $('#twrap'); if (!w) return;
    const sc = Math.min(1, w.clientWidth / 794);
    const f = $('#tframe'); f.style.transform = `scale(${sc})`; f.style.height = (w.clientHeight / sc) + 'px';
  };
  window.onresize = fitPreview;
  const dp = debounce(preview, 600);
  $('#thtml').oninput = dp; $$('[data-o]', main).forEach((el) => el.oninput = dp); $('#tq').onchange = preview; $('#tref').onclick = preview;
  $('#thtml').onkeydown = (e) => { if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); } };
  $$('.tabs button', main).forEach((b) => b.onclick = () => {
    $$('.tabs button', main).forEach((x) => x.classList.toggle('on', x === b));
    $('#thtml').classList.toggle('hidden', b.dataset.tab !== 'html'); $('#topts').classList.toggle('hidden', b.dataset.tab !== 'opts'); $('#tvars').classList.toggle('hidden', b.dataset.tab !== 'vars');
  });
  $$('.tpl-list .item', main).forEach((el) => el.onclick = () => pageTemplates(main, el.dataset.id));
  $('#tsave').onclick = guard(async () => {
    await api('PUT', `/api/templates/${cur.id}`, { name: $('#tname').value, html: $('#thtml').value, options: collectOpts(), description: $('#tdesc').value, is_default: $('#tdef').checked });
    toast(t('saved')); pageTemplates(main, cur.id);
  });
  $('#tdup').onclick = guard(async () => { const r = await api('POST', '/api/templates', { name: cur.name + ' (copy)', html: $('#thtml').value, options: collectOpts(), description: $('#tdesc').value }); pageTemplates(main, r.id); });
  $('#tnew').onclick = guard(async () => { const r = await api('POST', '/api/templates', { name: t('new_template'), html: cur.html, options: cur.options }); pageTemplates(main, r.id); });
  $('#tdel').onclick = guard(async () => { if (!confirm(t('confirm_delete'))) return; await api('DELETE', `/api/templates/${cur.id}`); pageTemplates(main); });
  preview();
}

// ---------------- terms ----------------
async function pageTerms(main) {
  const rows = await api('GET', '/api/terms');
  main.innerHTML = `<div class="page-head"><h1>${t('nav_terms')}</h1><button class="btn primary" id="newt">＋ ${t('new_terms')}</button></div>
    ${rows.length ? `<table class="list"><thead><tr><th>${t('terms_name')}</th><th>${t('validity')}</th><th>${t('payment_terms')}</th><th>${t('delivery_terms')}</th><th>${t('warranty_terms')}</th></tr></thead><tbody>
    ${rows.map((r) => `<tr class="click" data-id="${r.id}"><td><b>${esc(r.name)}</b>${r.is_default ? ` <span class="tag">${t('is_default')}</span>` : ''}</td><td>${r.validity_days} ${t('days')}</td>
      <td class="small">${esc(r.payment_terms)}</td><td class="small">${esc(r.delivery_terms)}</td><td class="small">${esc(r.warranty_terms)}</td></tr>`).join('')}</tbody></table>` : `<div class="card empty">${t('none')}</div>`}`;
  const open = (r = { validity_days: 15 }) => {
    const m = modal(r.id ? r.name : t('new_terms'), `
      <div class="grid g2"><label class="f"><span>${t('terms_name')}</span><input type="text" name="name" value="${esc(r.name)}"></label>
        <label class="f"><span>${t('validity')}</span><input type="number" name="validity_days" value="${esc(r.validity_days)}"></label></div>
      ${['payment_terms', 'delivery_terms', 'warranty_terms', 'other_terms'].map((k) => `<label class="f"><span>${t(k)}</span><textarea name="${k}" rows="3">${esc(r[k])}</textarea></label>`).join('')}
      <label class="row small"><input type="checkbox" name="is_default" ${r.is_default ? 'checked' : ''} style="width:auto">${t('is_default')}</label>`,
    `${r.id ? `<button class="btn danger" id="delt" style="margin-right:auto">${t('delete')}</button>` : ''}<button class="btn" data-close>${t('cancel')}</button><button class="btn primary" id="savet">${t('save')}</button>`);
    $('#savet', m).onclick = guard(async () => { const d = formData(m); d.validity_days = Number(d.validity_days) || 0; await api(r.id ? 'PUT' : 'POST', r.id ? `/api/terms/${r.id}` : '/api/terms', d); m.remove(); toast(t('saved')); pageTerms(main); });
    $('#delt', m)?.addEventListener('click', guard(async () => { if (!confirm(t('confirm_delete'))) return; await api('DELETE', `/api/terms/${r.id}`); m.remove(); pageTerms(main); }));
  };
  $('#newt').onclick = () => open();
  $$('tr.click', main).forEach((tr) => tr.onclick = () => open(rows.find((r) => String(r.id) === tr.dataset.id)));
}

// ---------------- settings ----------------
async function pageSettings(main) {
  await loadMeta();
  const S = META.settings;
  const [assets, dep] = await Promise.all([api('GET', '/api/assets'), isAdmin() ? api('GET', '/api/deploy') : null]);
  const inp = (k, type = 'text') => `<label class="f"><span>${t(k)}</span><input type="${type}" name="${k}" value="${esc(S[k])}"></label>`;
  const types = META.quote_types.map((x) => ({ ...x }));
  main.innerHTML = `<div class="page-head"><h1>${t('nav_settings')}</h1><button class="btn primary" id="sset">${t('save')}</button></div>
  <div class="grid" style="gap:16px">
    <div class="card" id="scompany"><h3>${t('company')}</h3><div class="grid g2">
      ${inp('company_name')}${inp('company_phone')}${inp('company_address')}${inp('company_email')}${inp('company_website')}${inp('company_tax_code')}
      ${inp('signer_name')}${inp('signer_title')}${inp('company_logo')}
      <label class="f"><span>${t('company_bank')}</span><textarea name="company_bank" rows="3">${esc(S.company_bank)}</textarea></label></div>
      <h3 style="margin:16px 0 4px">${t('hd_extra')}</h3><p class="small muted" style="margin:0 0 10px">${esc(t('hd_extra_hint'))}</p>
      <div class="grid g3">${['hd_signer_gender', 'hd_company_fax', 'hd_seller_short', 'hd_bank_account', 'hd_bank_short', 'hd_bank_full', 'hd_court'].map((k) => inp(k)).join('')}</div></div>
    <div class="grid g2" style="gap:16px">
      <div class="card"><h3>${t('price_labels')}</h3><div class="grid g3">${[1, 2, 3].map((i) => `<label class="f"><span>${i}</span><input type="text" name="price_label_${i}" value="${esc(S['price_label_' + i])}"></label>`).join('')}</div></div>
      <div class="card"><h3>${t('quote_numbering')}</h3><div class="grid g3">${inp('quote_prefix')}${inp('default_vat', 'number')}${inp('currency')}</div></div>
    </div>
    <div class="card"><h3>${t('quote_types')}</h3>
      <table class="list"><thead><tr><th>${t('qt_code')}</th><th>${t('qt_name')}</th><th>${t('qt_name_en')}</th><th>${t('qt_prefix')}</th><th>${t('qt_template')}</th><th>${t('qt_terms')}</th><th></th></tr></thead><tbody id="qtrows"></tbody></table>
      <button class="btn sm" id="addqt" style="margin-top:8px">＋ ${t('add_type')}</button></div>
    <div class="card"><h3>${t('product_fields')}</h3><p class="small muted">${esc(t('pf_hint'))}</p>
      <table class="list"><thead><tr><th>${t('pf_key')}</th><th>${t('pf_label')}</th><th>${t('pf_label_en')}</th><th>${t('pf_type')}</th><th>${t('pf_options')}</th>
        <th class="nowrap">${t('pf_in_quote')}</th><th class="nowrap">${t('pf_in_list')}</th><th></th></tr></thead><tbody id="pfrows"></tbody></table>
      <button class="btn sm" id="addpf" style="margin-top:8px">＋ ${t('add_field')}</button></div>
    <div class="card"><h3>${t('assets')}</h3><p class="small muted">${esc(t('assets_hint'))}</p>
      <div class="row" style="margin-bottom:10px"><input type="text" id="aname" placeholder="${esc(t('asset_name'))}" style="max-width:260px"><input type="file" id="afile" accept="image/*" style="max-width:300px">
        <label class="row small nowrap"><input type="checkbox" id="alogo" style="width:auto">${t('use_as_logo')}</label><button class="btn" id="aup">${t('upload')}</button></div>
      <div class="assets">${assets.map((a) => `<div class="asset"><img src="/assets/${encodeURIComponent(a.name)}"><b>${esc(a.name)}</b>${S.company_logo === a.name ? ' <span class="tag">logo</span>' : ''}<div class="muted">${Math.round(a.size / 1024)} KB</div>
        <button class="btn sm" data-logo="${esc(a.name)}">${t('use_as_logo')}</button> <button class="btn sm danger" data-adel="${esc(a.name)}">✕</button></div>`).join('') || `<span class="muted small">${t('none')}</span>`}</div></div>
    ${!dep ? '' : `<div class="card"><h3>${t('deploy')}</h3>
      <div class="grid g2">
        <div class="small"><div><span class="muted">${t('current_db')}:</span> <code class="k">${esc(dep.database)}</code></div>
          <div><span class="muted">${t('table_prefix')}:</span> <code class="k">${esc(dep.table_prefix || '—')}</code></div>
          <div><span class="muted">${t('platform')}:</span> ${esc(dep.platform)}</div>
          <div style="margin-top:8px"><b>${t('mcp_info')}</b></div>
          <div>HTTP: <code class="k">${esc(dep.mcp_url)}</code> ${dep.auth.api_token ? '(Bearer API_TOKEN)' : '(localhost)'}</div>
          <div>stdio: <code class="k">${esc(dep.mcp_stdio)}</code></div></div>
        <label class="f"><span>${t('deploy_notes')}</span><textarea name="deploy_notes" rows="6" placeholder="${esc(t('deploy_notes_ph'))}">${esc(S.deploy_notes)}</textarea></label>
      </div>
      <div class="grid g4" style="margin-top:12px" id="dbform">
        <label class="f"><span>${t('db_client')}</span><select data-db="client">${['sqlite', 'postgres', 'mysql'].map((c) => opt(c, { sqlite: 'SQLite (file)', postgres: 'PostgreSQL', mysql: 'MySQL / MariaDB' }[c], dep.client)).join('')}</select></label>
        <label class="f" style="grid-column: span 2"><span>${t('db_url')} / ${t('sqlite_file')}</span><input type="text" data-db="url" placeholder="postgres://user:pass@host:5432/db · mysql://user:pass@host:3306/db" value="${esc(dep.client === 'sqlite' ? dep.sqlite_file : dep.url)}"></label>
        <label class="f"><span>${t('table_prefix')}</span><input type="text" data-db="table_prefix" placeholder="qm_" value="${esc(dep.table_prefix)}"></label>
        <label class="f"><span>${t('schema')}</span><input type="text" data-db="schema" value="${esc(dep.schema)}"></label>
        <label class="row small"><input type="checkbox" data-db="ssl" ${dep.ssl ? 'checked' : ''} style="width:auto">${t('ssl')}</label>
        <label class="row small" style="grid-column: span 2"><input type="checkbox" data-db="copy_data" style="width:auto">${t('copy_data')}</label>
      </div>
      <div class="row" style="margin-top:10px"><button class="btn" id="dbtest">${t('test_conn')}</button><button class="btn" id="dbsave">${t('save_conn')}</button></div>
      <pre class="ref" id="dbout" style="margin-top:8px"></pre></div>`}
    <div class="card"><h3>${t('ui_language')}</h3><div class="lang-sw" style="max-width:260px">${Object.entries(LANGS).map(([k, v]) => `<button class="btn ${k === LANG ? 'on' : ''}" data-lang2="${k}">${esc(v)}</button>`).join('')}</div></div>
  </div>`;
  const renderTypes = () => {
    $('#qtrows').innerHTML = types.map((x, i) => `<tr data-i="${i}">
      <td><input type="text" data-q="code" value="${esc(x.code)}"></td><td><input type="text" data-q="name" value="${esc(x.name)}"></td><td><input type="text" data-q="name_en" value="${esc(x.name_en)}"></td>
      <td><input type="text" data-q="prefix" value="${esc(x.prefix)}" style="width:90px"></td>
      <td><select data-q="template_id"><option value="">—</option>${META.templates.map((tp) => opt(tp.id, tp.name, x.template_id)).join('')}</select></td>
      <td><select data-q="terms_set_id"><option value="">—</option>${META.terms_sets.map((ts) => opt(ts.id, ts.name, x.terms_set_id)).join('')}</select></td>
      <td><button class="btn sm ghost" data-qdel>✕</button></td></tr>`).join('');
    $$('#qtrows tr').forEach((tr) => {
      const x = types[tr.dataset.i];
      $$('[data-q]', tr).forEach((el) => el.oninput = el.onchange = () => { x[el.dataset.q] = /_id$/.test(el.dataset.q) ? (Number(el.value) || null) : el.value; });
      $('[data-qdel]', tr).onclick = () => { types.splice(tr.dataset.i, 1); renderTypes(); };
    });
  };
  renderTypes();
  const pfs = (META.product_fields || []).map((x) => ({ ...x }));
  const renderPF = () => {
    $('#pfrows').innerHTML = pfs.map((f, i) => `<tr data-i="${i}">
      <td><input type="text" data-f="key" value="${esc(f.key)}" style="width:110px"></td><td><input type="text" data-f="label" value="${esc(f.label)}"></td>
      <td><input type="text" data-f="label_en" value="${esc(f.label_en)}"></td>
      <td><select data-f="type">${['text', 'textarea', 'number', 'select', 'url'].map((ty) => opt(ty, t('t_' + ty), f.type)).join('')}</select></td>
      <td><input type="text" data-f="options" value="${esc(f.options)}"></td>
      <td class="c"><input type="checkbox" data-f="show_in_quote" ${f.show_in_quote ? 'checked' : ''} style="width:auto"></td>
      <td class="c"><input type="checkbox" data-f="show_in_list" ${f.show_in_list ? 'checked' : ''} style="width:auto"></td>
      <td><button class="btn sm ghost" data-pfdel>✕</button></td></tr>`).join('');
    $$('#pfrows tr').forEach((tr) => {
      const f = pfs[tr.dataset.i];
      $$('[data-f]', tr).forEach((el) => el.oninput = el.onchange = () => { f[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; });
      $('[data-pfdel]', tr).onclick = () => { pfs.splice(tr.dataset.i, 1); renderPF(); };
    });
  };
  renderPF();
  $('#addpf').onclick = () => { pfs.push({ key: 'field' + (pfs.length + 1), label: '', label_en: '', type: 'text', options: '', show_in_quote: false, show_in_list: false }); renderPF(); };
  $('#addqt').onclick = () => { types.push({ code: 'type' + (types.length + 1), name: '', name_en: '', prefix: 'BG', template_id: null, terms_set_id: null }); renderTypes(); };
  $('#sset').onclick = guard(async () => {
    const d = {};
    $$('[name]', main).forEach((el) => { d[el.name] = el.value; });
    d.quote_types = JSON.stringify(types.filter((x) => x.code));
    $$('#pfrows [data-f]').forEach((el) => delete d[el.name]);
    await api('PUT', '/api/settings', d); await api('PUT', '/api/product-fields', { fields: pfs }); toast(t('saved')); await loadMeta();
  });
  $('#aup').onclick = guard(async () => {
    const f = $('#afile').files[0]; if (!f) return;
    const name = $('#aname').value.trim() || f.name.replace(/\.\w+$/, '');
    const data_url = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
    const a = await api('POST', '/api/assets', { name, data_url });
    if ($('#alogo').checked) await api('PUT', '/api/settings', { company_logo: a.name });
    toast(t('saved')); pageSettings(main);
  });
  $$('[data-logo]', main).forEach((b) => b.onclick = guard(async () => { await api('PUT', '/api/settings', { company_logo: b.dataset.logo }); pageSettings(main); }));
  $$('[data-adel]', main).forEach((b) => b.onclick = guard(async () => { if (!confirm(t('confirm_delete'))) return; await api('DELETE', `/api/assets/${encodeURIComponent(b.dataset.adel)}`); pageSettings(main); }));
  $$('[data-lang2]', main).forEach((b) => b.onclick = async () => { setLang(b.dataset.lang2); if (can('settings', 'edit')) await api('PUT', '/api/settings', { ui_language: b.dataset.lang2 }); renderShell(); route(); });
  const dbBody = () => {
    const o = {}; $$('[data-db]', main).forEach((el) => { o[el.dataset.db] = el.type === 'checkbox' ? el.checked : el.value.trim(); });
    if (o.client === 'sqlite') { o.sqlite_file = o.url; o.url = ''; }
    return o;
  };
  if (dep) $('#dbtest').onclick = guard(async () => { $('#dbout').textContent = '…'; try { $('#dbout').textContent = JSON.stringify(await api('POST', '/api/deploy/test', dbBody()), null, 2); } catch (e) { $('#dbout').textContent = '✗ ' + e.message; } });
  if (dep) $('#dbsave').onclick = guard(async () => {
    $('#dbout').textContent = '…';
    try { const r = await api('POST', '/api/deploy/save', dbBody()); $('#dbout').textContent = t('restart_needed') + '\n' + JSON.stringify(r, null, 2); }
    catch (e) { $('#dbout').textContent = '✗ ' + e.message; }
  });
}

boot();
