/* Hợp đồng mua bán (HĐMB) – trang quản lý, soạn hợp đồng, mẫu hợp đồng. Dùng helper của app.js ($, api, modal, guard, toast, money…). */
const CMETA = { statuses: {}, templates: [], stats: {} };
async function loadCMeta() { Object.assign(CMETA, await api('GET', '/api/contracts/meta')); }
const cBadge = (s) => `<span class="badge cst-${s}">${esc(CMETA.statuses[s] || s)}</span>`;
const cTplName = (id) => (CMETA.templates.find((x) => String(x.id) === String(id)) || {}).name || '';

async function pageContracts(main) {
  await loadCMeta();
  const st = CMETA.stats || {};
  main.innerHTML = `<div class="page-head"><h1>${esc(t('nav_contracts'))}</h1>
      <button class="btn" id="hdfromq">⇢ Tạo từ báo giá</button>
      <button class="btn primary" id="hdnew">＋ Soạn hợp đồng</button></div>
    <div class="stats">
      <div class="stat"><span class="muted small">Số hợp đồng</span><b>${st.n || 0}</b></div>
      <div class="stat"><span class="muted small">Tổng giá trị (trừ HĐ huỷ)</span><b>${money(st.sum)}</b></div>
      <div class="stat"><span class="muted small">Đã thu</span><b>${money(st.paid)}</b></div>
      <div class="stat"><span class="muted small">Còn phải thu · HĐ đang thực hiện</span><b>${money((st.sum || 0) - (st.paid || 0))} · ${st.open || 0}</b></div>
    </div>
    <div class="toolbar">
      <input type="text" id="hs" placeholder="Tìm số HĐ, bên mua, MST, hàng hoá…" style="max-width:340px">
      <select id="hst" style="max-width:200px"><option value="">Mọi trạng thái</option>${Object.entries(CMETA.statuses).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
    </div>
    <div id="hlist"></div>`;
  $('#hdnew').onclick = () => openContractEditor();
  $('#hdfromq').onclick = () => openContractFromQuote();
  const load = guard(async () => {
    const rows = await api('GET', `/api/contracts?search=${encodeURIComponent($('#hs').value)}&status=${$('#hst').value}`);
    $('#hlist').innerHTML = rows.length ? `<table class="list"><thead><tr><th>Số HĐ</th><th>Ngày</th><th>Bên mua</th><th>Mẫu</th>
      <th class="right">Giá trị</th><th class="right">Đã thu</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${rows.map((c) => `<tr class="click" data-id="${c.id}">
        <td class="nowrap"><b>${esc(c.number)}</b>${c.quote_number ? `<div class="small muted">từ ${esc(c.quote_number)}</div>` : ''}</td>
        <td class="nowrap">${fdate(c.contract_date)}</td>
        <td>${esc(c.buyer_name || '')}<div class="small muted">${esc([c.buyer_representative, c.buyer_phone].filter(Boolean).join(' · '))}</div></td>
        <td class="small">${esc((c.template_code || '').replace('mau', 'Mẫu '))}</td>
        <td class="right nowrap"><b>${money(c.total)}</b></td>
        <td class="right nowrap ${c.paid_amount >= c.total && c.total > 0 ? '' : 'muted'}">${money(c.paid_amount)}</td>
        <td><select class="hst-sel" data-id="${c.id}" style="padding:3px 6px;width:auto">${Object.entries(CMETA.statuses).map(([k, v]) => `<option value="${k}" ${k === c.status ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></td>
        <td class="nowrap right">
          <a class="btn sm" href="/api/contracts/${c.id}/pdf" target="_blank" data-stop>PDF</a>
          <a class="btn sm" href="/api/contracts/${c.id}/doc" data-stop title="Tải file Word để sửa">Word</a>
          <button class="btn sm" data-act="dup" data-stop title="Nhân bản">⧉</button>
          <button class="btn sm danger" data-act="del" data-stop>✕</button></td></tr>`).join('')}</tbody></table>`
      : `<div class="card empty">Chưa có hợp đồng. Bấm “Soạn hợp đồng” hoặc “Tạo từ báo giá”.</div>`;
    $$('#hlist tr.click').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('[data-stop], select')) return; openContractEditor(tr.dataset.id); });
    $$('#hlist .hst-sel').forEach((s) => s.onchange = guard(async () => {
      const body = { status: s.value };
      if (s.value === 'paid') { const c = rows.find((x) => String(x.id) === s.dataset.id); if (c && !(c.paid_amount >= c.total)) body.paid_amount = c.total; }
      await api('PUT', `/api/contracts/${s.dataset.id}`, body); toast(t('saved')); window._reloadContracts?.full();
    }));
    $$('#hlist [data-act]').forEach((b) => b.onclick = guard(async () => {
      const id = b.closest('tr').dataset.id;
      if (b.dataset.act === 'dup') {
        const c = await api('GET', `/api/contracts/${id}`);
        const { id: _i, number: _n, status: _s, contract_date: _d, created_at: _c, updated_at: _u, status_label: _l, paid_amount: _p, ...rest } = c;
        const r = await api('POST', '/api/contracts', rest); toast(r.number); openContractEditor(r.id); load();
      }
      if (b.dataset.act === 'del' && confirm(t('confirm_delete'))) { await api('DELETE', `/api/contracts/${id}`); toast(t('deleted')); window._reloadContracts?.full(); }
    }));
  });
  $('#hs').oninput = debounce(load); $('#hst').onchange = load;
  window._reloadContracts = { list: load, full: () => { if (location.hash.startsWith('#contracts')) pageContracts(main); } };
  load();
}

async function openContractEditor(id, preset = {}) {
  await loadCMeta();
  const defTpl = CMETA.templates.find((x) => x.is_default) || CMETA.templates[0] || {};
  const c = id ? await api('GET', `/api/contracts/${id}`) : {
    template_id: defTpl.id, vat_mode: defTpl.vat_mode, vat_percent: 8, status: 'draft', contract_date: new Date().toLocaleDateString('sv-SE'),
    buyer_gender: 'Ông', goods_desc: 'thiết bị', delivery_days: 2, payment_days: 15, warranty_months: 24, warranty_subject: 'sản phẩm', paid_amount: 0, items: [], ...preset,
  };
  let items = (c.items || []).map((x) => ({ ...x }));
  const inp = (name, label, val, attrs = '') => `<label class="f"><span>${label}</span><input type="text" name="${name}" value="${esc(val ?? '')}" ${attrs}></label>`;
  const body = `
    <div class="grid g4">
      <label class="f" style="grid-column: span 2"><span>Mẫu hợp đồng</span><select name="template_id">${CMETA.templates.map((x) => opt(x.id, x.name, c.template_id)).join('')}</select></label>
      ${inp('number', 'Số hợp đồng', c.number, 'placeholder="Tự động: DDMM/HĐKT/VT-XX"')}
      <label class="f"><span>Ngày hợp đồng</span><input type="date" name="contract_date" value="${esc(c.contract_date || '')}"></label>
    </div>
    <details class="box" open><summary>Bên mua (khách hàng)</summary>
      <div class="grid g4" style="margin-top:8px">
        <label class="f search-wrap" style="grid-column: span 3"><span>Tên bên mua (công ty / cá nhân)</span><input type="text" name="buyer_name" value="${esc(c.buyer_name)}" autocomplete="off" placeholder="Gõ để tìm khách có sẵn…"><div class="dropdown hidden" id="hcdd"></div></label>
        ${inp('buyer_short', 'Viết tắt (cho số HĐ)', c.buyer_short, 'placeholder="vd TS"')}
      </div>
      <div class="grid g4" style="margin-top:8px">
        <label class="f" style="grid-column: span 4"><span>Địa chỉ</span><input type="text" name="buyer_address" value="${esc(c.buyer_address || '')}"></label>
        <label class="f"><span>Danh xưng</span><select name="buyer_gender">${['Ông', 'Bà', ''].map((g) => opt(g, g || '(không)', c.buyer_gender)).join('')}</select></label>
        ${inp('buyer_representative', 'Người đại diện', c.buyer_representative)}
        ${inp('buyer_position', 'Chức vụ', c.buyer_position, 'placeholder="Giám đốc"')}
        ${inp('buyer_tax_code', 'Mã số thuế', c.buyer_tax_code)}
        ${inp('buyer_phone', 'Điện thoại', c.buyer_phone)}
        <label class="f" style="grid-column: span 3"><span>Số tài khoản bên mua (nếu có)</span><input type="text" name="buyer_account" value="${esc(c.buyer_account || '')}"></label>
      </div>
      <input type="hidden" name="customer_id" value="${esc(c.customer_id || '')}">
    </details>
    <details class="box" open><summary>Điều khoản</summary>
      <div class="grid g3" style="margin-top:8px">
        ${inp('goods_desc', 'Loại hàng hoá (Điều I)', c.goods_desc, 'placeholder="thiết bị camera giám sát"')}
        ${inp('delivery_place', 'Địa điểm giao hàng', c.delivery_place)}
        ${inp('warranty_subject', 'Bảo hành đối với', c.warranty_subject, 'placeholder="sản phẩm / Camera (KX-A2014N-VN)"')}
        <label class="f"><span>Giao hàng trong (ngày làm việc)</span><input type="number" name="delivery_days" value="${esc(c.delivery_days)}"></label>
        <label class="f"><span>Thanh toán trong (ngày)</span><input type="number" name="payment_days" value="${esc(c.payment_days)}"></label>
        <label class="f"><span>Bảo hành (tháng)</span><input type="number" name="warranty_months" value="${esc(c.warranty_months)}"></label>
      </div>
    </details>
    <div class="search-wrap"><span class="ico">⌕</span><input type="text" id="hpsearch" placeholder="${esc(t('product_search'))}" autocomplete="off"><div class="dropdown hidden" id="hpdd"></div></div>
    <div><button class="chip" id="hadd" type="button">＋ Dòng tự nhập</button> <span class="small muted" id="hvathint"></span></div>
    <div>
      <div class="items-head"><div>Tên hàng hoá, dịch vụ</div><div>SL / ĐVT</div><div>Đơn giá</div><div>Thành tiền</div><div></div></div>
      <div id="hitems"></div>
    </div>
    <div class="grid g4">
      <label class="f" style="grid-column: span 2"><span>Cách tính VAT</span><select name="vat_mode">${opt('exclusive', 'Đơn giá chưa VAT – cộng thuế riêng (Mẫu 1)', c.vat_mode)}${opt('inclusive', 'Đơn giá đã gồm VAT (Mẫu 2)', c.vat_mode)}</select></label>
      <label class="f"><span>Thuế suất GTGT %</span><input type="number" name="vat_percent" value="${esc(c.vat_percent)}" step="0.5"></label>
      <label class="f"><span>Đã thanh toán (đ)</span><input type="text" name="paid_amount" value="${money(c.paid_amount)}" inputmode="decimal"></label>
    </div>
    <textarea name="notes" rows="2" placeholder="Ghi chú nội bộ (không in ra hợp đồng)">${esc(c.notes || '')}</textarea>
    <div class="totals" id="htotals"></div>`;
  const foot = `${id ? `<span class="muted small" style="margin-right:auto">${esc(c.number)} · ${cBadge(c.status)}${c.quote_id ? ' · từ báo giá #' + c.quote_id : ''}</span>` : ''}
    <select id="hstatus" style="width:auto">${Object.entries(CMETA.statuses).map(([k, v]) => opt(k, v, c.status)).join('')}</select>
    <button class="btn" data-close>${t('cancel')}</button>
    <button class="btn" id="hsdoc">Lưu &amp; tải Word</button>
    <button class="btn" id="hspdf">Lưu &amp; xem PDF</button>
    <button class="btn primary" id="hsave">${t('save')}</button>`;
  const m = modal(id ? `Hợp đồng ${c.number}` : 'Soạn hợp đồng mua bán', body, foot, { wide: true });
  const F = (n) => $(`[name="${n}"]`, m);
  const vatK = () => (F('vat_mode').value === 'inclusive' ? 1 + (Number(F('vat_percent').value) || 0) / 100 : 1);

  function renderTotals() {
    const sum = Math.round(items.reduce((s, it) => s + num(it.qty) * num(it.unit_price), 0));
    const p = Number(F('vat_percent').value) || 0;
    let sub, vat, total;
    if (F('vat_mode').value === 'inclusive') { total = sum; vat = Math.round(sum - sum / (1 + p / 100)); sub = sum - vat; }
    else { sub = sum; vat = Math.round(sum * p / 100); total = sub + vat; }
    $('#htotals', m).innerHTML = `<span class="muted">Cộng tiền hàng</span><span class="right">${money(sub)}</span>
      <span class="muted">Thuế GTGT ${p}%${F('vat_mode').value === 'inclusive' ? ' (đã gồm)' : ''}</span><span class="right">${money(vat)}</span>
      <span class="grand">Tổng thanh toán</span><span class="right grand">${money(total)}</span>`;
    $('#hvathint', m).textContent = F('vat_mode').value === 'inclusive' ? 'Đơn giá nhập là giá ĐÃ gồm VAT (sản phẩm thêm từ danh mục được tự cộng VAT).' : 'Đơn giá nhập là giá CHƯA VAT.';
  }
  function renderItems() {
    const box = $('#hitems', m);
    if (!items.length) { box.innerHTML = `<div class="items-empty">Tìm sản phẩm ở trên hoặc thêm dòng tự nhập</div>`; renderTotals(); return; }
    box.innerHTML = items.map((it, i) => `<div class="item-row" data-i="${i}">
      <div><input type="text" data-k="name" value="${esc(it.name)}" placeholder="Tên hàng hoá, vd Camera (KX-A2014N-VN), phụ kiện">
        <textarea data-k="description" rows="1" placeholder="Mô tả thêm (tuỳ chọn, in nghiêng dưới tên)">${esc(it.description || '')}</textarea></div>
      <div><div class="qs"><input type="text" data-k="qty" value="${esc(it.qty)}" inputmode="decimal" title="Số lượng"><input type="text" data-k="unit" value="${esc(it.unit || '')}" placeholder="ĐVT"></div></div>
      <div><input type="text" data-k="unit_price" value="${money(it.unit_price)}" class="right" inputmode="decimal"></div>
      <div class="amt">${money(num(it.qty) * num(it.unit_price))}</div>
      <div><button class="btn sm ghost" data-del>✕</button></div></div>`).join('');
    $$('.item-row', box).forEach((row) => {
      const it = items[row.dataset.i];
      $$('[data-k]', row).forEach((el) => el.oninput = () => {
        const k = el.dataset.k; it[k] = ['qty', 'unit_price'].includes(k) ? num(el.value) : el.value;
        $('.amt', row).textContent = money(num(it.qty) * num(it.unit_price)); renderTotals();
      });
      $('[data-k=unit_price]', row).onblur = (e) => { e.target.value = money(it.unit_price); };
      $('[data-del]', row).onclick = () => { items.splice(row.dataset.i, 1); renderItems(); };
    });
    renderTotals();
  }
  renderItems();
  F('vat_mode').onchange = renderTotals; F('vat_percent').oninput = renderTotals;
  F('paid_amount').onblur = (e) => { e.target.value = money(num(e.target.value)); };
  F('template_id').onchange = () => { const tp = CMETA.templates.find((x) => String(x.id) === F('template_id').value); if (tp?.vat_mode) { F('vat_mode').value = tp.vat_mode; renderTotals(); } };

  // product search
  const pin = $('#hpsearch', m), pdd = $('#hpdd', m);
  pin.oninput = debounce(guard(async () => {
    if (!pin.value.trim()) return pdd.classList.add('hidden');
    const rows = await api('GET', `/api/products?search=${encodeURIComponent(pin.value)}&limit=30`);
    pdd.innerHTML = rows.length ? rows.map((p, i) => `<div class="opt" data-i="${i}"><div class="grow"><b>${esc(p.name)}</b> <span class="tag">${esc(p.code || '')}</span>
      <div class="small muted">${esc(p.category || '')} ${p.unit ? '· ' + esc(p.unit) : ''}</div></div><div class="right nowrap">${money(p.price1)}</div></div>`).join('') : `<div class="opt muted">${t('none')}</div>`;
    pdd.classList.remove('hidden');
    $$('.opt[data-i]', pdd).forEach((o) => o.onclick = () => {
      const p = rows[o.dataset.i];
      items.push({ product_id: p.id, code: p.code, name: p.code && !String(p.name).includes(p.code) ? `${p.name} (${p.code})` : p.name, unit: p.unit || '', qty: 1, unit_price: Math.round((p.price1 || 0) * vatK()), description: '' });
      pin.value = ''; pdd.classList.add('hidden'); renderItems();
    });
  }), 200);
  pin.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('.opt[data-i]', pdd)?.click(); } };
  $('#hadd', m).onclick = () => { items.push({ name: '', qty: 1, unit: '', unit_price: 0, description: '' }); renderItems(); $$('.item-row [data-k=name]', m).pop()?.focus(); };
  m.addEventListener('click', (e) => { if (!e.target.closest('.search-wrap')) { pdd.classList.add('hidden'); $('#hcdd', m).classList.add('hidden'); } });

  // customer autocomplete
  const cin = F('buyer_name'), cdd = $('#hcdd', m);
  cin.oninput = debounce(guard(async () => {
    F('customer_id').value = '';
    if (!cin.value.trim()) return cdd.classList.add('hidden');
    const rows = await api('GET', `/api/customers?search=${encodeURIComponent(cin.value)}&limit=8`);
    if (!rows.length) return cdd.classList.add('hidden');
    cdd.innerHTML = rows.map((x, i) => `<div class="opt" data-i="${i}"><div class="grow"><b>${esc(x.company || x.name)}</b><div class="small muted">${esc([x.company ? x.name : '', x.phone, x.tax_code ? 'MST ' + x.tax_code : ''].filter(Boolean).join(' · '))}</div></div></div>`).join('');
    cdd.classList.remove('hidden');
    $$('.opt', cdd).forEach((o) => o.onmousedown = () => {
      const x = rows[o.dataset.i];
      F('customer_id').value = x.id; cin.value = (x.company || x.name || '').toUpperCase();
      if (x.company) F('buyer_representative').value = x.name || '';
      F('buyer_address').value = x.address || ''; F('buyer_phone').value = x.phone || ''; F('buyer_tax_code').value = x.tax_code || '';
      F('buyer_short').value = ''; cdd.classList.add('hidden');
    });
  }), 200);

  const collect = () => {
    const d = formData(m);
    if (!d.buyer_name.trim()) throw new Error('Cần tên bên mua');
    const out = {
      ...d, status: $('#hstatus', m).value, template_id: Number(d.template_id), customer_id: d.customer_id ? Number(d.customer_id) : undefined,
      vat_percent: Number(d.vat_percent) || 0, paid_amount: num(d.paid_amount),
      delivery_days: Number(d.delivery_days) || 0, payment_days: Number(d.payment_days) || 0, warranty_months: Number(d.warranty_months) || 0,
      items: items.filter((it) => String(it.name || '').trim()).map((it) => ({ ...it, qty: num(it.qty), unit_price: num(it.unit_price) })),
    };
    if (!out.number) delete out.number;
    if (!out.buyer_short) delete out.buyer_short;
    return out;
  };
  const save = async () => {
    const d = collect();
    const r = id ? await api('PUT', `/api/contracts/${id}`, d) : await api('POST', '/api/contracts', d);
    toast(`${t('saved')} · ${r.number}`); m.remove(); window._reloadContracts?.full();
    return r;
  };
  $('#hsave', m).onclick = guard(save);
  $('#hspdf', m).onclick = guard(async () => { const w = window.open('about:blank'); try { const r = await save(); w.location = `/api/contracts/${r.id}/pdf`; } catch (e) { w.close(); throw e; } });
  $('#hsdoc', m).onclick = guard(async () => { const r = await save(); location.href = `/api/contracts/${r.id}/doc`; });
}

async function openContractFromQuote(presetQuoteId) {
  await loadCMeta();
  const quotes = await api('GET', '/api/quotes?limit=100');
  const defTpl = CMETA.templates.find((x) => x.is_default) || CMETA.templates[0] || {};
  const m = modal('Tạo hợp đồng từ báo giá', `
    <label class="f"><span>Báo giá</span><select id="fq">${quotes.map((q) => opt(q.id, `${q.number} · ${q.customer_company || q.customer_name || ''} · ${money(q.total)}`, presetQuoteId)).join('')}</select></label>
    <label class="f"><span>Mẫu hợp đồng</span><select id="ft">${CMETA.templates.map((x) => opt(x.id, x.name, defTpl.id)).join('')}</select></label>
    <label class="row small"><input type="checkbox" id="fconv" checked style="width:auto"> Mẫu “giá đã gồm VAT”: tự cộng VAT 8% vào đơn giá báo giá (báo giá là giá chưa thuế)</label>
    <p class="small muted">Thông tin khách, hàng hoá, số lượng, đơn giá được chép từ báo giá; sau đó bạn bổ sung người đại diện, MST, điều khoản rồi lưu.</p>`,
  `<button class="btn" data-close>${t('cancel')}</button><button class="btn primary" id="fgo">Tạo hợp đồng</button>`);
  if (!quotes.length) $('#fgo', m).disabled = true;
  $('#fgo', m).onclick = guard(async () => {
    const r = await api('POST', `/api/contracts/from-quote/${$('#fq', m).value}`, { template_id: Number($('#ft', m).value), convert_vat: $('#fconv', m).checked, vat_percent: 8 });
    m.remove(); toast(`Đã tạo ${r.number}`);
    if (!location.hash.startsWith('#contracts')) location.hash = '#contracts'; else window._reloadContracts?.full();
    openContractEditor(r.id);
  });
}

/** Nhãn tiếng Việt cho tuỳ chọn mẫu hợp đồng (opt.*) */
const CT_OPT_LABELS = {
  title_text: 'Tiêu đề hợp đồng', title_size: 'Cỡ chữ tiêu đề', font_family: 'Phông chữ', font_size: 'Cỡ chữ', table_font_size: 'Cỡ chữ bảng hàng hoá',
  line_height: 'Giãn dòng', text_color: 'Màu chữ', margin_top: 'Lề trên', margin_right: 'Lề phải', margin_bottom: 'Lề dưới', margin_left: 'Lề trái',
  show_logo: 'Hiện logo công ty (góc trên trái)', logo_height: 'Chiều cao logo', show_buyer_phone: 'Hiện điện thoại bên mua',
  show_description: 'Hiện mô tả dưới tên hàng', show_total_words: 'Hiện dòng số tiền bằng chữ trong bảng',
  show_signature_image: 'In ảnh chữ ký (ảnh tên chu_ky)', show_stamp: 'In con dấu (ảnh tên con_dau)', signature_space: 'Khoảng trống ký tên',
  court_text: 'Toà án giải quyết tranh chấp', extra_terms: 'Điều khoản bổ sung (in trước phần ký)', footer_text: 'Chân trang', custom_css: 'CSS tuỳ chỉnh',
};
const CT_OPT_TYPES = { text_color: 'color' };

/** Thanh chuyển tab của trang "Mẫu HĐ & báo giá" */
function tplTabs(active) {
  return `<div class="tpl-tabs"><a href="#templates" class="${active === 'bg' ? 'on' : ''}">🎨 Mẫu báo giá</a><a href="#templates/hd" class="${active === 'hd' ? 'on' : ''}">📝 Mẫu hợp đồng</a></div>`;
}

/** Tab "Mẫu hợp đồng" trong trang Mẫu HĐ & báo giá (#templates/hd). Thông tin bên bán lấy từ Cài đặt → Công ty. */
async function pageContractTemplates(main, selId) {
  await loadCMeta();
  const list = CMETA.templates;
  const [cur, contracts, ref, defs] = await Promise.all([
    api('GET', `/api/contract-templates/${selId || list.find((x) => x.is_default)?.id || list[0].id}`),
    api('GET', '/api/contracts?limit=30'), api('GET', '/api/contract-template-reference'), api('GET', '/api/contract-template-defaults'),
  ]);
  const opts = { ...defs, ...(cur.options || {}) };
  const optInput = (k, v) => {
    const lbl = esc(CT_OPT_LABELS[k] || k);
    if (typeof defs[k] === 'boolean' || typeof v === 'boolean') return `<label class="cb"><input type="checkbox" data-co="${k}" ${v === true || v === 'true' ? 'checked' : ''} style="width:auto">${lbl}</label>`;
    if (['extra_terms', 'footer_text', 'custom_css'].includes(k)) return `<label style="grid-column: span 2">${lbl}<textarea data-co="${k}" rows="3">${esc(v)}</textarea></label>`;
    return `<label>${lbl}<input type="${CT_OPT_TYPES[k] || 'text'}" data-co="${k}" value="${esc(v)}" ${CT_OPT_TYPES[k] ? 'style="height:36px;padding:2px"' : ''}></label>`;
  };
  main.innerHTML = `<div class="page-head">${tplTabs('hd')}
      <input type="text" id="ctn" value="${esc(cur.name)}" style="max-width:340px" title="Tên mẫu">
      <label class="row small nowrap"><input type="checkbox" id="ctd" ${cur.is_default ? 'checked' : ''} style="width:auto">Mặc định</label>
      <button class="btn" id="ctcopy">${t('duplicate')}</button><button class="btn danger" id="ctdel">${t('delete')}</button><button class="btn primary" id="ctsave">${t('save')}</button></div>
    <p class="small muted" style="margin:-6px 0 12px">Thông tin bên bán (tên công ty, địa chỉ, MST, người ký, tài khoản…) lấy từ <a href="#settings">Cài đặt → Công ty</a>.</p>
    <div class="tpl-layout">
      <div class="tpl-list">${list.map((x) => `<div class="item ${x.id === cur.id ? 'active' : ''}" data-tid="${x.id}"><b>${esc(x.name)}</b>${x.is_default ? ` <span class="tag">${t('is_default')}</span>` : ''}<div class="small muted">${esc(x.description || '')}</div></div>`).join('')}</div>
      <div class="tpl-edit">
        <div class="grid g2">
          <label class="f"><span>Ký hiệu trong số HĐ</span><input type="text" id="ctk" value="${esc(cur.number_kind || '')}" placeholder="HĐKT / HĐMB"></label>
          <label class="f"><span>Cách tính VAT</span><select id="ctv">${opt('exclusive', 'Chưa VAT, cộng thuế riêng', cur.vat_mode)}${opt('inclusive', 'Đã gồm VAT', cur.vat_mode)}</select></label>
        </div>
        <div class="tabs"><button class="on" data-ctab="html">${t('tab_html')}</button><button data-ctab="opts">${t('tab_options')}</button><button data-ctab="vars">${t('tab_vars')}</button></div>
        <textarea class="code" id="cth" spellcheck="false">${esc(cur.html)}</textarea>
        <div class="opts-grid hidden" id="ctopts">${Object.entries(opts).map(([k, v]) => optInput(k, v)).join('')}</div>
        <pre class="ref hidden" id="ctvars">${esc(ref)}</pre>
      </div>
      <div class="tpl-edit">
        <div class="row"><span class="small muted nowrap">${t('preview_with')}</span><select id="ctc"><option value="">${t('sample_data')}</option>${contracts.map((x) => opt(x.id, `${x.number} · ${x.buyer_name || ''}`, '')).join('')}</select>
          <button class="btn sm" id="ctref">${t('refresh')}</button></div>
        <iframe id="ctf" style="width:100%;flex:1;min-height:400px;border:1px solid var(--line);border-radius:8px;background:#fff"></iframe>
      </div>
    </div>`;
  const preview = guard(async () => {
    if (!$('#cth')) return;
    const html = await api('POST', '/api/contract-templates/preview', { html: $('#cth').value, options: collectOpts(), template_id: cur.id, contract_id: $('#ctc').value || undefined });
    const f = $('#ctf'); if (!f) return;
    const z = Math.min(1, (f.clientWidth - 20) / 800).toFixed(3);
    f.srcdoc = html.replace(/<\/head>/i, `<style>html{zoom:${z}}</style></head>`);
  });
  const collectOpts = () => Object.fromEntries($$('[data-co]', main).map((el) => [el.dataset.co, el.type === 'checkbox' ? el.checked : el.value]));
  const dp = debounce(preview, 600);
  $('#cth').oninput = dp; $$('[data-co]', main).forEach((el) => el.oninput = el.onchange = dp);
  $('#ctc').onchange = preview; $('#ctref').onclick = preview;
  window.onresize = debounce(preview, 300);
  $('#cth').onkeydown = (e) => { if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); } };
  $$('[data-ctab]', main).forEach((b) => b.onclick = () => {
    $$('[data-ctab]', main).forEach((x) => x.classList.toggle('on', x === b));
    $('#cth').classList.toggle('hidden', b.dataset.ctab !== 'html'); $('#ctopts').classList.toggle('hidden', b.dataset.ctab !== 'opts'); $('#ctvars').classList.toggle('hidden', b.dataset.ctab !== 'vars');
  });
  $$('[data-tid]', main).forEach((el) => el.onclick = () => pageContractTemplates(main, el.dataset.tid));
  $('#ctsave').onclick = guard(async () => {
    await api('PUT', `/api/contract-templates/${cur.id}`, { name: $('#ctn').value, number_kind: $('#ctk').value, vat_mode: $('#ctv').value, html: $('#cth').value, options: collectOpts(), replace_options: true, is_default: $('#ctd').checked });
    toast(t('saved')); pageContractTemplates(main, cur.id);
  });
  $('#ctcopy').onclick = guard(async () => {
    const r = await api('POST', '/api/contract-templates', { name: $('#ctn').value + ' (bản sao)', number_kind: $('#ctk').value, vat_mode: $('#ctv').value, html: $('#cth').value, options: collectOpts(), description: cur.description });
    pageContractTemplates(main, r.id);
  });
  $('#ctdel').onclick = guard(async () => { if (!confirm(t('confirm_delete'))) return; await api('DELETE', `/api/contract-templates/${cur.id}`); pageContractTemplates(main); });
  setTimeout(preview, 50);
}
