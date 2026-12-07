// Quote view-model, template rendering (Mustache) and PDF export (puppeteer-core + system Chrome/Edge/Chromium)
import Mustache from 'mustache';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function computeTotals(items, discount = 0, vatPercent = 0) {
  const subtotal = round(items.reduce((s, it) => s + (Number(it.amount) || 0), 0));
  const afterDiscount = Math.max(0, subtotal - (Number(discount) || 0));
  const vat_amount = round(afterDiscount * (Number(vatPercent) || 0) / 100);
  return { subtotal, after_discount: afterDiscount, vat_amount, total: round(afterDiscount + vat_amount) };
}
export const round = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function normalizeItem(it) {
  const qty = Number(it.qty ?? 1) || 0;
  const unit_price = Number(it.unit_price ?? 0) || 0;
  return {
    product_id: it.product_id ? Number(it.product_id) : null,
    code: it.code || '',
    name: it.name || '',
    description: it.description || '',
    unit: it.unit || '',
    size: it.size || '',
    qty,
    unit_price,
    amount: round(qty * unit_price),
    specs: it.specs || '',
    image: it.image || '',
    extra: it.extra && typeof it.extra === 'object' ? it.extra : {},
  };
}

export const fmtMoney = (n, lang = 'vi') => new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'vi-VN', { maximumFractionDigits: lang === 'en' ? 2 : 0 }).format(Number(n) || 0);
export const fmtDate = (d) => {
  if (!d) return '';
  const dt = new Date(String(d).replace(' ', 'T'));
  if (isNaN(dt)) return String(d);
  return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
};
const nl2br = (s) => esc(s || '').replace(/\r?\n/g, '<br>');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- Vietnamese number to words ----
const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
function readTriple(n, full) {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10;
  const out = [];
  if (full || h > 0) out.push(DIGITS[h], 'trăm');
  if (t > 1) { out.push(DIGITS[t], 'mươi'); }
  else if (t === 1) out.push('mười');
  else if ((full || h > 0) && u > 0) out.push('linh');
  if (u > 0) {
    if (u === 1 && t > 1) out.push('mốt');
    else if (u === 5 && t > 0) out.push('lăm');
    else if (u === 4 && t > 1) out.push('tư');
    else out.push(DIGITS[u]);
  }
  return out.join(' ');
}
export function numberToVietnameseWords(num) {
  let n = Math.round(Math.abs(Number(num) || 0));
  if (n === 0) return 'Không đồng';
  const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];
  const groups = [];
  while (n > 0) { groups.push(n % 1000); n = Math.floor(n / 1000); }
  const parts = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    parts.push(readTriple(g, i < groups.length - 1) + (units[i] ? ' ' + units[i] : ''));
  }
  const s = parts.join(' ').replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1) + ' đồng';
}

// ---- English number to words ----
const EN1 = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN10 = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function en3(n) {
  const h = Math.floor(n / 100), r = n % 100, out = [];
  if (h) out.push(EN1[h], 'hundred');
  if (r) out.push(r < 20 ? EN1[r] : EN10[Math.floor(r / 10)] + (r % 10 ? '-' + EN1[r % 10] : ''));
  return out.join(' ');
}
export function numberToEnglishWords(num, currency = 'VND') {
  let n = Math.round(Math.abs(Number(num) || 0));
  if (!n) return 'Zero ' + currency;
  const sc = ['', 'thousand', 'million', 'billion', 'trillion'], parts = [];
  for (let i = 0; n > 0; i++, n = Math.floor(n / 1000)) { const g = n % 1000; if (g) parts.unshift(en3(g) + (sc[i] ? ' ' + sc[i] : '')); }
  const s = parts.join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1) + ' ' + currency;
}

const STATUS_LABEL_EN = { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', rejected: 'Rejected' };
const STATUS_LABEL = { draft: 'Nháp', sent: 'Đã gửi', accepted: 'Khách đồng ý', rejected: 'Từ chối' };
export { STATUS_LABEL };

/** Default template options – every template receives them as {{opt.*}}; templates/quotes can override any key */
export const DEFAULT_OPTIONS = {
  primary_color: '#1d4ed8', accent_color: '#f8fafc', text_color: '#1f2937', font_family: '"Segoe UI", Arial, sans-serif', font_size: '12.5px',
  title_text: 'BẢNG BÁO GIÁ', intro_text: '', footer_text: '', logo_height: '64px', logo_asset: '',
  show_code: true, show_unit: true, show_size: true, show_description: true, show_specs: false, show_images: false,
  show_signature: true, show_bank: true, show_total_words: true, show_customer_box: true, show_extra: true, show_attrs: true, custom_css: '',
};

export function buildView(quote, settings, { options = {}, assets = {} } = {}) {
  const L = quote.language === 'en' ? 'en' : 'vi';
  const cur = L === 'en' && (settings.currency || 'đ') === 'đ' ? 'VND' : (settings.currency || 'đ');
  const fm = (n) => fmtMoney(n, L);
  const defs = settings._product_fields || [];
  const attrsOf = (it, all = false) => {
    const ex = it.extra || {};
    const out = defs.filter((f) => (all || f.show_in_quote) && ex[f.key] !== undefined && ex[f.key] !== '')
      .map((f) => ({ key: f.key, label: (L === 'en' && f.label_en) || f.label, value: String(ex[f.key]) }));
    return out.map((a, i) => ({ ...a, last: i === out.length - 1 }));
  };
  const items = (quote.items || []).map((it, i) => ({
    ...it,
    attrs: attrsOf(it), has_attrs: attrsOf(it).length > 0, all_attrs: attrsOf(it, true),
    index: i + 1,
    qty_fmt: fm(it.qty),
    unit_price_fmt: fm(it.unit_price),
    amount_fmt: fm(it.amount),
    description_html: nl2br(it.description),
    has_size: !!it.size,
    has_description: !!it.description,
    specs_html: nl2br(it.specs),
    has_specs: !!it.specs,
    has_image: !!it.image,
    has_detail: !!it.description || attrsOf(it).length > 0 || !!it.specs, // có nội dung cho cột diễn giải
    is_free: !(Number(it.unit_price) > 0) && !(Number(it.amount) > 0), // hàng tặng: in "Tặng" thay cho 0
  }));
  const opt = { ...DEFAULT_OPTIONS, ...options };
  for (const [k, v] of Object.entries(opt)) if (v === 'false') opt[k] = false; else if (v === 'true') opt[k] = true;
  let logo = settings.company_logo || '';
  if (logo && !/^(data:|https?:)/.test(logo)) logo = assets[logo.replace(/^asset:/, '')] || '';
  if (opt.logo_asset && assets[opt.logo_asset]) logo = assets[opt.logo_asset];
  const t = computeTotals(quote.items || [], quote.discount, quote.vat_percent);
  const date = quote.quote_date || quote.created_at || new Date().toISOString();
  const d = new Date(String(date).replace(' ', 'T'));
  const validUntil = isNaN(d) ? '' : fmtDate(new Date(d.getTime() + (Number(quote.validity_days) || 0) * 86400000).toISOString());
  const terms = quote.terms || {};
  const termsList = [
    ['Hiệu lực báo giá', `${quote.validity_days || 0} ngày (đến ${validUntil})`, 'Validity', `${quote.validity_days || 0} days (until ${validUntil})`],
    ['Thanh toán', terms.payment_terms, 'Payment'],
    ['Giao hàng', terms.delivery_terms, 'Delivery'],
    ['Bảo hành', terms.warranty_terms, 'Warranty'],
    ['Điều khoản khác', terms.other_terms, 'Other terms'],
  ].filter((x) => x[1]).map(([label, text, label_en, text_en]) => ({ label, label_en, text_html: nl2br(text), text_en_html: nl2br(text_en || text) }));

  return {
    company: {
      name: settings.company_name, address: settings.company_address, phone: settings.company_phone,
      email: settings.company_email, website: settings.company_website, tax_code: settings.company_tax_code,
      bank_html: nl2br(settings.company_bank), has_bank: !!settings.company_bank,
      logo, has_logo: !!logo,
      signer_name: settings.signer_name, signer_title: settings.signer_title,
    },
    customer: {
      name: quote.customer_name, phone: quote.customer_phone, email: quote.customer_email,
      company: quote.customer_company, address: quote.customer_address,
    },
    lang: quote.language || 'vi', is_en: quote.language === 'en', is_vi: quote.language !== 'en',
    quote: {
      type: quote.quote_type,
      type_name: ((settings._quote_types || []).find((x) => x.code === quote.quote_type) || {})[quote.language === 'en' ? 'name_en' : 'name'] || '',
      status_en: STATUS_LABEL_EN[quote.status] || quote.status,
      number: quote.number, title: quote.title, date: fmtDate(date), valid_until: validUntil,
      date_words: isNaN(d) ? '' : `Ngày ${String(d.getDate()).padStart(2, '0')} tháng ${String(d.getMonth() + 1).padStart(2, '0')} năm ${d.getFullYear()}`,
      validity_days: quote.validity_days, status: STATUS_LABEL[quote.status] || quote.status,
      version: quote.version, notes_html: nl2br(quote.notes), has_notes: !!quote.notes,
      price_level_label: settings[`price_label_${quote.price_level || 1}`] || '',
    },
    items,
    has_items: items.length > 0,
    currency: cur,
    subtotal: fm(t.subtotal),
    discount: fm(quote.discount), has_discount: Number(quote.discount) > 0,
    after_discount: fm(t.after_discount),
    vat_percent: quote.vat_percent, vat_amount: fm(t.vat_amount), has_vat: Number(quote.vat_percent) > 0,
    total: fm(t.total),
    total_words: quote.language === 'en' ? numberToEnglishWords(t.total, cur === 'đ' ? 'VND' : cur) : numberToVietnameseWords(t.total),
    total_words_vi: numberToVietnameseWords(t.total), total_words_en: numberToEnglishWords(t.total, cur === 'đ' ? 'VND' : cur),
    terms: termsList, has_terms: termsList.length > 0,
    terms_raw: terms,
    extra: quote.extra || {},
    extra_list: Object.entries(quote.extra || {}).map(([key, value]) => ({ key, value })),
    has_extra: Object.keys(quote.extra || {}).length > 0,
    opt,
    assets,
    intro_html: nl2br(opt.intro_text), footer_html: nl2br(opt.footer_text),
    settings,
    today: fmtDate(new Date().toISOString()),
  };
}

export function renderHtml(templateHtml, quote, settings, ctx = {}) {
  return Mustache.render(templateHtml, buildView(quote, settings, ctx));
}

// ---- PDF ----
function findBrowser() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const p = process.platform;
  const cands = p === 'win32' ? [
    path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
    path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe'),
  ] : p === 'darwin' ? [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  ] : [
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/snap/bin/chromium', '/opt/pw-browsers/chromium', '/usr/bin/microsoft-edge',
  ];
  return cands.find((c) => c && fs.existsSync(c));
}

let browserPromise = null;
let profileDir = null;
async function getBrowser() {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    if (b && b.connected) return b;
  }
  const exe = findBrowser();
  if (!exe) throw new Error('Không tìm thấy Chrome / Edge / Chromium để xuất PDF. Cài một trình duyệt hoặc đặt biến môi trường CHROME_PATH.');
  const puppeteer = (await import('puppeteer-core')).default;
  browserPromise = puppeteer.launch({
    executablePath: exe, headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
    // one profile per process: web server and MCP stdio may render PDFs at the same time
    userDataDir: (profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quote-manager-chrome-'))),
  });
  return browserPromise;
}

export async function htmlToPdf(html, { margin } = {}) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: 'networkidle0', timeout: 30000 });
    return Buffer.from(await page.pdf({
      format: 'A4', printBackground: true, preferCSSPageSize: true,
      margin: margin || { top: '12mm', bottom: '14mm', left: '12mm', right: '12mm' },
    }));
  } finally { await page.close().catch(() => {}); }
}

export async function htmlToPng(html, fullPage = true) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'networkidle0', timeout: 30000 });
    return Buffer.from(await page.screenshot({ type: 'png', fullPage }));
  } finally { await page.close().catch(() => {}); }
}

export async function closeBrowser() {
  if (browserPromise) { const b = await browserPromise.catch(() => null); await b?.close().catch(() => {}); browserPromise = null; }
  if (profileDir) { try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch { /* still locked */ } profileDir = null; }
}
