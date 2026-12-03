'use strict';
/* LEGAN — public schedule + "my schedule" + shared core (v1).
   Same architecture as WEFT v13: no inline handlers; every interaction goes through
   data-act / data-form / data-change / data-input. Admin screens live in admin.js and extend A, F, C, I. */

// ---------- Utilities ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Arabic-aware search: ignores hamza forms, taa marbuta, alef maqsura, diacritics, tatweel and extra spaces.
const norm = v => String(v ?? '').toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/\s+/g, ' ').trim();
const has = (hay, term) => { const t = norm(term); return !!t && norm(hay).includes(t); };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
// A lone Arabic-Indic zero «٠» reads like a stray dot, so zero is written as 0.
const num = v => { const n = Number(v || 0); return n === 0 ? '0' : n.toLocaleString('ar-EG', { maximumFractionDigits: 1 }); };
const hours = min => num(Math.round((min / 60) * 10) / 10);
const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const fmtDay = iso => { const d = new Date(iso + 'T12:00:00Z'); return isNaN(d) ? iso : new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d); };
const fmtDayShort = iso => { const d = new Date(iso + 'T12:00:00Z'); return isNaN(d) ? iso : new Intl.DateTimeFormat('ar-EG', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' }).format(d); };
const fmtStamp = iso => { const d = new Date(iso); return isNaN(d) ? '' : new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(d); };
function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const h12 = ((h + 11) % 12) + 1;
  return `${h12.toLocaleString('ar-EG')}:${String(m).padStart(2, '0').replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d])} ${h < 12 ? 'ص' : 'م'}`;
}
const timeRange = s => `${fmtTime(s.start)} – ${fmtTime(s.end)}`;
// Human duration: 30 → «٣٠ دقيقة», 60 → «ساعة», 90 → «ساعة ونصف», 120 → «ساعتان», 135 → «ساعتان و١٥ د»
function fmtDuration(min) {
  min = Math.round(min);
  if (min <= 0) return min === 0 ? 'بدون فاصل' : `تداخل ${num(-min)} د`;
  const h = Math.floor(min / 60), m = min % 60;
  const hs = h === 0 ? '' : h === 1 ? 'ساعة' : h === 2 ? 'ساعتان' : `${num(h)} ساعات`;
  if (!h) return `${num(m)} دقيقة`;
  if (!m) return hs;
  if (m === 30) return `${hs} ونصف`;
  if (m === 15) return `${hs} وربع`;
  return `${hs} و${num(m)} د`;
}
const nowHM = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
// A session is finished once its end time has passed (Cairo time).
const isPast = s => s.date < todayISO() || (s.date === todayISO() && s.end <= nowHM());

const ICONS = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.3 2.2 3.8 5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  trash: '<path d="M4 7h16M10 4h4M7 7l1 13h8l1-13M10 11v6M14 11v6"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/>',
  shield: '<path d="M12 2 3 6v6c0 5 3.5 8 9 10 5.5-2 9-5 9-10V6l-9-4Z"/><path d="m8 12 3 3 5-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  door: '<path d="M5 21V4a1 1 0 0 1 1-1h9l4 2v16"/><path d="M3 21h18M12 12h.01"/>',
  scale: '<path d="M12 3v18M5 21h14M5 7h14"/><path d="m5 7-3 7a3 3 0 0 0 6 0L5 7ZM19 7l-3 7a3 3 0 0 0 6 0l-3-7Z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
  swap: '<path d="M3 11a9 9 0 0 1 15-5l3 3M21 5v4h-4M21 13a9 9 0 0 1-15 5l-3-3M3 19v-4h4"/>',
  print: '<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2"/><rect x="6" y="14" width="12" height="7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  alert: '<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 21h16"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5Z"/><path d="M4 19a2 2 0 0 1 2-2h13"/><path d="M9 7h6"/>',
  grid: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M9 4v17M15 4v17"/>',
  arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  dashboard: '<rect x="3" y="3" width="8" height="10" rx="1.5"/><rect x="13" y="3" width="8" height="6" rx="1.5"/><rect x="13" y="11" width="8" height="10" rx="1.5"/><rect x="3" y="15" width="8" height="6" rx="1.5"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  chart: '<path d="M12 3a9 9 0 1 0 9 9h-9V3Z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15V3.5Z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  upload: '<path d="M12 21V9m-5 5 5-5 5 5M4 3h16"/>',
  file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Z"/><path d="M14 3v5h5"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>'
};
const ic = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

// ---------- Domain labels ----------
const ROLE = { head: 'رئيس لجنة فرعية', proctor: 'مراقب', reserve: 'احتياطي' };
const ROLE_SHORT = { head: 'ر.ل.ف', proctor: 'م', reserve: 'ح' };
const KINDS = [['emergency', 'ظرف طارئ / حادث'], ['leave', 'إجازة'], ['teaching', 'محاضرة / سكشن'], ['mission', 'مهمة رسمية'], ['other', 'أخرى']];
const kindLabel = k => (KINDS.find(x => x[0] === k) || [k, k])[1];
const REQ_STATUS = { pending: ['قيد المراجعة', 's-warn'], approved: ['تمت الموافقة', 's-ok'], rejected: ['مرفوض', 's-bad'] };
const reqPill = s => `<span class="pill ${(REQ_STATUS[s] || [])[1] || ''}">${esc((REQ_STATUS[s] || [s])[0])}</span>`;
const WEEKDAYS_AR = [[6, 'السبت'], [0, 'الأحد'], [1, 'الاثنين'], [2, 'الثلاثاء'], [3, 'الأربعاء'], [4, 'الخميس'], [5, 'الجمعة']];
function periodText(r) {
  let d;
  if ((r.dates || []).length) d = r.dates.map(fmtDayShort).join('، ');
  else if ((r.weekdays || []).length) d = 'كل ' + WEEKDAYS_AR.filter(w => r.weekdays.map(Number).includes(w[0])).map(w => w[1]).join(' و') + (r.dateFrom ? ` من ${fmtDayShort(r.dateFrom)}` : '') + (r.dateTo ? ` حتى ${fmtDayShort(r.dateTo)}` : '');
  else d = `${fmtDayShort(r.dateFrom)}${r.dateTo && r.dateTo !== r.dateFrom ? ' ← ' + fmtDayShort(r.dateTo) : ''}`;
  return d + (r.start ? ` · ${fmtTime(r.start)} – ${fmtTime(r.end)}` : ' · اليوم كاملًا');
}
const toMin = t => { const p = String(t || '').split(':'); return (+p[0] || 0) * 60 + (+p[1] || 0); };
const sessionMin = s => Math.max(0, toMin(s.end) - toMin(s.start));
/* Grade order: always level first (الأولى → الرابعة …), then departments in ONE fixed order used for every level.
   The order comes from settings.deptOrder (set in الإعدادات), else the order departments first appear in the data. */
const LEVEL_WORDS = [['اولى', 'اول', '1', 'first'], ['ثانيه', 'ثاني', '2', 'second'], ['ثالثه', 'ثالث', '3', 'third'], ['رابعه', 'رابع', '4', 'fourth'], ['خامسه', 'خامس', '5', 'fifth'], ['سادسه', 'سادس', '6', 'sixth'], ['سابعه', 'سابع', '7']];
const arNorm = t => String(t || '').trim().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^ال/, '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const gradeParts = g => { const w = String(g || '').trim().split(/\s+/); const n = arNorm(w[0]).replace(/^(الفرقه|فرقه|المستوي|مستوي|السنه|سنه)$/, ''); 
  let words = w; if (!n && w.length > 1) words = w.slice(1);
  const lv = LEVEL_WORDS.findIndex(ws => ws.map(arNorm).includes(arNorm(words[0]).toLowerCase()));
  return lv < 0 ? { lv: 99, dept: String(g || '').trim() } : { lv, dept: words.slice(1).join(' ') }; };
function deptOrderList() {
  const st = (typeof adm !== 'undefined' && adm?.settings) || pub.settings || {};
  const saved = Array.isArray(st.deptOrder) ? st.deptOrder : [];
  const src = typeof adm !== 'undefined' && adm ? [...(adm.subjects || []), ...adm.sessions] : pub.sessions;
  const seen = [...new Set(src.map(x => gradeParts(x.grade)).sort((a, b) => a.lv - b.lv).map(p => p.dept))];   // appearance order, lowest level first
  return [...saved, ...seen.filter(d => !saved.includes(d))];
}
const deptCmp = (a, b) => { const o = deptOrderList(); const i = o.indexOf(a), j = o.indexOf(b); return (i < 0 ? 999 : i) - (j < 0 ? 999 : j) || String(a).localeCompare(String(b), 'ar'); };
const gradeCmp = (a, b) => { const x = gradeParts(a), y = gradeParts(b); return x.lv - y.lv || deptCmp(x.dept, y.dept) || String(a || '').localeCompare(String(b || ''), 'ar'); };
const levelCmp = (a, b) => gradeCmp(a, b);
const byTime = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : toMin(a.start) - toMin(b.start) || gradeCmp(a.grade, b.grade));

// ---------- State ----------
let pub = { settings: { title: '', faculty: '' }, sessions: [], assignments: [] };
let view = 'site';
const ui = {
  day: null, term: '', grade: 'all', ptab: 'schedule', trackCode: '', pview: matchMedia('(min-width: 900px)').matches ? 'table' : 'cards',
  me: null, code: '', showPast: false,
  authed: false, user: null, tab: 'overview'
};
const viewFor = () => (location.hash.startsWith('#admin') ? 'admin' : location.hash.startsWith('#portal') || location.hash.startsWith('#mine?') ? 'portal' : 'site');

// ---------- API ----------
const mkErr = (code, status, message) => Object.assign(new Error(message || code), { code, status });
async function api(path, opts = {}) {
  let res;
  try { res = await fetch(path, { credentials: 'same-origin', ...opts }); } catch { throw mkErr('network', 0); }
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (!res.ok) throw mkErr(data?.code || 'http', res.status, data?.error);
  return data;
}
const jsonOpts = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
function errText(e) {
  const m = {
    network: 'تعذر الاتصال بالسيرفر. تأكد أنه يعمل.',
    badcode: 'كود الدخول غير صحيح.',
    locked: 'محاولات كثيرة. حاول مرة أخرى بعد 10 دقائق.',
    badpass: 'اسم المستخدم أو كلمة المرور غير صحيحة.',
    weak: 'كلمة المرور يجب أن تكون 10 أحرف على الأقل.',
    username: 'اسم المستخدم: حروف إنجليزية صغيرة وأرقام فقط (3–32).',
    configured: 'تم إعداد حساب العميد بالفعل.',
    conflict: 'تم تعديل الجدول من مستخدم آخر. سيتم تحميل أحدث نسخة.',
    invalid: 'بيانات غير صالحة: ' + (e?.message || ''),
    note: 'اكتب سبب الرفض.',
    toomany: 'لديك طلبات كثيرة قيد المراجعة.',
    exists: 'اسم المستخدم موجود بالفعل.',
    self: 'لا يمكنك حذف حسابك.',
    lastdean: 'يجب أن يبقى حساب عميد واحد على الأقل.',
    role: 'صلاحية غير صحيحة.', name: 'الاسم مطلوب.'
  };
  if (e?.status === 403) return 'غير مسموح بهذه العملية.';
  return m[e?.code] || 'حدث خطأ غير متوقع. حاول مرة أخرى.';
}

// ---------- UI primitives (same behaviour as WEFT) ----------
function toast(message, kind = 'info') {
  const host = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  const icon = document.createElement('span'); icon.className = 'toast-ic'; icon.innerHTML = ic(kind === 'error' ? 'alert' : kind === 'success' ? 'check' : 'bell');
  const text = document.createElement('span'); text.className = 'toast-text'; text.textContent = String(message);
  const close = document.createElement('button');
  close.type = 'button'; close.textContent = '×'; close.setAttribute('aria-label', 'إغلاق');
  const bye = () => { el.classList.add('out'); setTimeout(() => el.remove(), 220); };
  close.onclick = bye;
  el.append(icon, text, close);
  host.append(el);
  while (host.children.length > 3) host.firstElementChild.remove();
  setTimeout(bye, kind === 'error' ? 7000 : 4200);
}
function patch(el, html) {
  if (!el) return;
  const key = document.activeElement?.dataset?.key;
  el.innerHTML = html;
  if (key) {
    const f = el.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (f) { f.focus(); try { if (typeof f.value === 'string') f.setSelectionRange(f.value.length, f.value.length); } catch { /* not a text input */ } }
  }
}
let opener = null, pendingAsk = null;
const dialogOpen = () => !!$('#dialog-root .overlay');
function openDialog(html, { drawer = false, small = false, label = '', narrow = false, wide = false } = {}) {
  if (!dialogOpen()) opener = document.activeElement;
  else clearDialog();
  $('#dialog-root').innerHTML = `<div class="overlay${drawer ? ' is-drawer' : ''}${small ? ' is-small' : ''}" data-overlay><div class="sheet${narrow ? ' narrow' : ''}${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(label)}" tabindex="-1"><button type="button" class="sheet-close" data-act="close" aria-label="إغلاق">×</button><div class="sheet-body">${html}</div></div></div>`;
  document.body.classList.add('locked');
  $('.sheet')?.focus();
  if (!(history.state && history.state.dlg)) history.pushState({ dlg: 1 }, '');
}
const dialogBody = () => $('#dialog-root .sheet-body');
function clearDialog() { $('#dialog-root').innerHTML = ''; if (pendingAsk) { const r = pendingAsk; pendingAsk = null; r(false); } }
let ignorePop = false;
function closeDialog(fromPop = false) {
  if (!fromPop && history.state && history.state.dlg) { ignorePop = true; history.back(); }
  clearDialog();
  document.body.classList.remove('locked');
  if (opener && document.contains(opener)) opener.focus();
  opener = null;
}
function ask(message, okLabel, danger = true) {
  return new Promise(resolve => {
    openDialog(`${message.length > 70 ? `<h2>تأكيد</h2><p class="ask-msg">${esc(message)}</p>` : `<h2>${esc(message)}</h2>`}<div class="stack" style="margin-top:20px"><button class="btn ${danger ? 'danger' : ''} block" data-act="askYes">${esc(okLabel || 'حذف')}</button><button class="btn outline block" data-act="close">إلغاء</button></div>`, { small: true, label: message });
    pendingAsk = resolve;
  });
}
function focusables(root) {
  return $$('a[href],button:not(:disabled),input:not(:disabled):not([type=hidden]),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])', root).filter(e => e.offsetParent !== null);
}
// Print any HTML fragment on its own page (the app itself is hidden by print CSS).
const SIGNATURES = () => String(site().signatures || '').split(/[,،]/).map(x => x.trim()).filter(Boolean);
function printHTML(title, html, { landscape = false, subtitle = '', signatures = true } = {}) {
  const root = $('#print-root');
  const faculty = (typeof adm !== 'undefined' && adm?.settings?.faculty) || pub.settings.faculty || '';
  const period = (typeof adm !== 'undefined' && adm?.settings?.title) || pub.settings.title || '';
  const S = site();
  root.innerHTML = `<header class="print-head"><div class="ph-side">${S.logo ? `<img class="print-logo" src="${esc(S.logo)}" alt="">` : ''}${S.university ? `<b>${esc(S.university)}</b>` : ''}<b>${esc(faculty)}</b><span>شؤون الامتحانات</span></div><div class="ph-mid"><h1>${esc(title)}</h1>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}<small>${esc(period)}</small></div><div class="ph-side ph-end"><span>تاريخ الطباعة</span><b>${esc(fmtStamp(new Date().toISOString()))}</b></div></header>
    ${html}${signatures && SIGNATURES().length ? `<footer class="print-sign" style="grid-template-columns:repeat(${Math.min(SIGNATURES().length, 5)},1fr)">${SIGNATURES().map(x => `<div><span>${esc(x)}</span><i></i></div>`).join('')}</footer>` : ''}`;
  let page = $('#print-page');
  if (!page) { page = document.createElement('style'); page.id = 'print-page'; document.head.append(page); }
  page.textContent = `@page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:9mm}`;
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); root.innerHTML = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}
function download(name, text, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([type.startsWith('text/csv') ? '﻿' + text : text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const csvCell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const csv = rows => rows.map(r => r.map(csvCell).join(',')).join('\r\n');

// ---------- Editable site texts (Settings → واجهة الموقع) ----------
const SITE_DEFAULTS = { brand: 'جامعة أسيوط التكنولوجية الدولية', brandSub: 'Assiut International Technological University', adminBrand: 'جامعة أسيوط التكنولوجية الدولية', logo: '/assets/aitu-logo.png', university: 'جامعة أسيوط التكنولوجية الدولية', heroText: '', periodFrom: '', periodTo: '', announce: '', navSchedule: 'جدول الامتحانات', navMine: 'بوابة الأعضاء', headerLinks: '', footerLinks: '', footerAbout: 'منظومة شؤون الامتحانات لتوزيع اللجان والمراقبات بعدالة في عدد اللجان والساعات.', footerNotice: 'الجدول المنشور هو المعتمد. أي تعديل يتم عبر شؤون الامتحانات فقط.', contact: '', copyright: '', signatures: 'مسؤول شؤون الامتحانات، رئيس الكنترول، وكيل الكلية لشؤون التعليم والطلاب، عميد الكلية' };
const site = () => { const s = (typeof adm !== 'undefined' && adm?.settings?.site) || pub.settings.site || {}; const out = { ...SITE_DEFAULTS }; for (const k in s) if (s[k] !== '' && s[k] != null) out[k] = s[k]; return out; };
const safeUrl = u => (/^(https?:\/\/|mailto:|tel:|#|\/)/i.test(String(u || '').trim()) ? String(u).trim() : '');
// "label | url" per line
const parseLinks = t => String(t || '').split(/\r?\n/).map(l => l.split('|').map(x => x.trim())).filter(x => x[0] && safeUrl(x[1])).map(([label, url]) => ({ label, url: safeUrl(url) }));
const linkHTML = l => `<a href="${esc(l.url)}"${/^https?:/i.test(l.url) ? ' target="_blank" rel="noopener"' : ''}>${esc(l.label)}</a>`;
const brandHTML = (big = false) => { const S = site(); return `${S.logo ? `<img class="brand-logo${big ? ' big' : ''}" src="${esc(S.logo)}" alt="">` : ''}<span class="brand-words"><b>${esc(S.brand)}</b>${S.brandSub ? `<small>${esc(S.brandSub)}</small>` : ''}</span>`; };

// ---------- Public site ----------
const days = list => [...new Set(list.map(s => s.date))].sort();
function headerHTML() {
  const S = site(); const extra = parseLinks(S.headerLinks);
  const nav = `<a href="#schedule" data-act="go" data-to="schedule">${esc(S.navSchedule)}</a><a href="#portal">${esc(S.navMine)}</a>${extra.map(linkHTML).join('')}`;
  return `${S.announce ? `<div class="announce"><div class="wrap"><span>${esc(S.announce)}</span></div></div>` : ''}<header class="header"><div class="wrap header-row">
    <div class="header-start"><button type="button" class="icon-btn menu-toggle" data-act="menu" aria-label="القائمة" aria-expanded="false">${ic('menu')}</button></div>
    <a class="brand brand-text" href="#home" data-act="go" data-to="top">${brandHTML()}</a>
    <nav class="nav" aria-label="القائمة الرئيسية">${nav}</nav>
    <div class="header-end"><a class="btn outline sm" href="/guide">${ic('book')}<span class="hide-sm">الدليل</span></a><a class="btn outline sm" href="#admin">${ic('shield')}<span class="hide-sm">الإدارة</span></a></div>
  </div><div class="mnav" id="mnav"><div class="wrap">${nav}<a href="#admin">لوحة الإدارة</a><a href="/guide">دليل التشغيل</a></div></div></header>`;
}
function heroHTML() {
  const d = days(pub.sessions);
  const people = new Set(pub.assignments.map(a => a.name)).size;
  const S = site();
  const from = S.periodFrom || d[0], to = S.periodTo || d[d.length - 1];
  const range = S.heroText || (from ? `${fmtDay(from)} — ${fmtDay(to || from)}` : 'لم يتم نشر الجدول بعد');
  return `<section class="hero hero-plain">${S.logo ? `<img class="hero-seal" src="${esc(S.logo)}" alt="" aria-hidden="true">` : ''}<div class="wrap"><div class="hero-copy">
    <span class="eyebrow">${esc(['شؤون الامتحانات', pub.settings.faculty].filter(Boolean).join(' — '))}</span>
    <h1>${esc(pub.settings.title || 'جدول المراقبات')}</h1>
    <p>${esc(range)}</p>${S.heroText && from ? `<p class="hero-dates">${ic('calendar')} ${esc(fmtDay(from))} — ${esc(fmtDay(to || from))}</p>` : ''}
    <form class="hero-search" data-form="heroSearch" role="search"><div class="search-box">${ic('search')}<input class="input" name="q" type="search" placeholder="اكتب اسمك لمعرفة لجانك…" aria-label="بحث بالاسم" value="${esc(ui.term)}" data-input="heroSearch"></div><button class="btn">بحث</button></form>
    <div class="hero-actions"><button class="btn outline" data-act="go" data-to="schedule">${ic('calendar')} عرض الجدول</button><a class="btn outline" href="#portal">${ic('user')} بوابة الأعضاء</a></div>
  </div></div></section>
  <div class="wrap"><div class="benefits">
    <div class="benefit">${ic('calendar')}<span>${num(d.length)} أيام امتحانات</span></div>
    <div class="benefit">${ic('clock')}<span>${num(pub.sessions.length)} فترة امتحان</span></div>
    <div class="benefit">${ic('users')}<span>${pub.settings.publicNames ? num(people) + ' مكلف بالمراقبة' : 'التكليفات عبر الكود'}</span></div>
    <div class="benefit">${ic('scale')}<span>توزيع عادل للساعات</span></div>
  </div></div>`;
}
function grades() { return [...new Set(pub.sessions.map(s => s.grade).filter(Boolean))].sort(gradeCmp); }
// With a search term the whole period is searched (all days); otherwise only the selected day is shown.
function visibleSessions() {
  const term = ui.term.trim();
  return pub.sessions.filter(s => (term || s.date === ui.day) && (ui.grade === 'all' || s.grade === ui.grade)
    && (!term || [s.subject, s.grade, s.professor, s.place].some(v => has(v, term)) || pub.assignments.some(a => a.sessionId === s.id && has(a.name, term)))).sort(byTime);
}
// Card view: header with time + meta, a highlighted head strip, then one block per room (full width when alone)
// with names in a numbered multi-column grid, and reserves as chips.
function sessionPublicCard(s, override) {
  const list = override || pub.assignments.filter(a => a.sessionId === s.id);
  const term = override ? '' : ui.term.trim();
  const hit = a => (a.me || has(a.name, term) ? ' hit' : '');
  const heads = list.filter(a => a.role === 'head');
  const res = list.filter(a => a.role === 'reserve');
  const proctors = list.filter(a => a.role === 'proctor').length;
  const meta = [s.grade && `<span>${ic('users')}${esc(s.grade)}</span>`, s.professor && `<span>${ic('user')}${esc(s.professor)}</span>`, s.place && `<span>${ic('door')}${esc(s.place)}</span>`].filter(Boolean).join('');
  const rooms = (s.rooms || []).map(r => {
    const ppl = list.filter(a => a.role === 'proctor' && a.room === r.name);
    const body = !ppl.length ? '<p class="muted">لم يتم التكليف بعد</p>'
      : ppl.some(a => a.cls) ? `<div class="cls-grid">${byClass(ppl).map(g => `<div class="cls-box"><em>${g.cls ? 'فصل ' + num(g.cls) : 'بدون فصل'}</em>${g.list.map(a => `<span class="${hit(a)}">${esc(a.name)}</span>`).join('')}</div>`).join('')}</div>`
      : `<ol class="names-grid">${ppl.map(a => `<li class="${hit(a)}">${esc(a.name)}</li>`).join('')}</ol>`;
    return `<div class="room-block"><h4><span>${ic('door')} ${esc(r.name)}${roomClassesText(r) ? ` <small class="cls-range">${esc(roomClassesText(r))}</small>` : ''}</span><small>${num(ppl.length)} مراقب</small></h4>${r.location ? `<p class="room-loc">${ic('door')} ${esc(r.location)}</p>` : ''}${body}</div>`;
  }).join('');
  return `<article class="session-card"><header class="session-head"><div class="session-time">${ic('clock')}<b>${esc(timeRange(s))}</b></div><div class="grow"><h3>${esc(s.subject)}</h3><div class="meta">${meta}</div></div></header>
    ${pub.settings.publicNames || override ? `<div class="session-body">
      <div class="head-strip"><span class="label">رئيس اللجنة الفرعية</span>${heads.length ? heads.map(a => `<b class="${hit(a)}">${esc(a.name)}</b>`).join('') : '<span class="muted">—</span>'}</div>
      <div class="rooms">${rooms}</div>
      <footer class="session-foot">${res.length ? `<span class="label">احتياطي</span><span class="chips-inline">${res.map(a => `<span class="chip-name${hit(a)}">${esc(a.name)}</span>`).join('')}</span>` : ''}<span class="count">${num((s.rooms || []).length)} قاعة · ${num(proctors)} مراقب</span></footer>
    </div>` : ''}</article>`;
}
function scheduleInnerHTML() {
  const list = visibleSessions();
  const term = ui.term.trim();
  if (!list.length) return `<div class="empty"><strong>لا توجد نتائج${term ? ` لـ «${esc(term)}»` : ''}</strong>${term ? 'تأكد من كتابة الاسم أو جرّب جزءًا منه.' : 'جرّب يومًا آخر.'}</div>`;
  if (!term) return ui.pview === 'table' && pub.settings.publicNames ? daySheetHTML(list, pubList) : `<div class="session-list">${list.map(s => sessionPublicCard(s)).join('')}</div>`;
  const mine = list.flatMap(s => pub.assignments.filter(a => a.sessionId === s.id && has(a.name, term)));
  const groups = days(list).map(d => `<h3 class="day-title">${ic('calendar')} ${esc(fmtDay(d))}</h3>${ui.pview === 'table' && pub.settings.publicNames ? daySheetHTML(list.filter(s => s.date === d), pubList, { term }) : `<div class="session-list">${list.filter(s => s.date === d).map(s => sessionPublicCard(s)).join('')}</div>`}`).join('');
  return `<div class="search-note">${ic('search')}<span>نتائج «${esc(term)}» في كل أيام الامتحانات: ${num(list.length)} امتحان${mine.length ? ` · ${num(mine.length)} تكليف بالاسم` : ''}</span><button class="btn outline sm" data-act="clearSearch">مسح البحث</button></div>${groups}`;
}
function scheduleHTML() {
  const d = days(pub.sessions);
  if (!d.includes(ui.day)) ui.day = d.find(x => x >= todayISO()) || d[0] || null;
  return `<section class="section" id="schedule"><div class="wrap"><div class="section-head"><h2>جدول الامتحانات واللجان</h2>
    <div class="chips" role="group" aria-label="الأيام">${d.map(x => `<button type="button" class="chip${x === todayISO() ? ' today' : ''}" aria-pressed="${x === ui.day}" data-act="day" data-id="${esc(x)}">${esc(fmtDayShort(x))}</button>`).join('')}</div>
    <div class="toolbar"><div class="search-box">${ic('search')}<input class="input" type="search" placeholder="ابحث بالاسم أو المادة أو أستاذ المادة (في كل الأيام)…" value="${esc(ui.term)}" data-input="pubSearch" data-key="pubsearch" aria-label="بحث"></div>
    <select class="sort" data-change="grade" aria-label="الفرقة"><option value="all">كل الفرق</option>${grades().map(g => `<option ${g === ui.grade ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>
    <div class="seg" role="group" aria-label="طريقة العرض"><button type="button" data-act="pview" data-id="table" aria-pressed="${ui.pview === 'table'}">${ic('list')} جدول</button><button type="button" data-act="pview" data-id="cards" aria-pressed="${ui.pview === 'cards'}">${ic('grid')} كروت</button></div>
    <button class="btn outline sm" data-act="printDay">${ic('print')} طباعة اليوم</button></div></div>
    <div id="schedule-inner">${scheduleInnerHTML()}</div></div></section>`;
}
const refreshSchedule = () => patch($('#schedule-inner'), scheduleInnerHTML());

// ---------- Home: entry card to the member portal ----------
function mineHTML() {
  return `<section class="section portal-cta" id="mine"><div class="wrap"><div class="cta-card">
    <div class="cta-text"><span class="eyebrow">بوابة الأعضاء</span><h2>جدولك وطلباتك في صفحة واحدة</h2>
      <ul class="cta-list"><li>${ic('calendar')} لجانك القادمة بالقاعة والفصل ورئيس اللجنة</li><li>${ic('bell')} تقديم عذر أو مواعيد لا تستطيع الحضور فيها</li><li>${ic('search')} متابعة حالة طلبك بكود المتابعة</li></ul></div>
    <form class="cta-form" data-form="code" novalidate><label class="field"><span>كود الدخول (٦ أرقام)</span><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr" placeholder="••••••" value="${esc(ui.code)}"></label>
      <button class="btn block big">${ic('user')} الدخول إلى صفحتي</button>
      <a class="cta-link" href="#portal" data-act="portalTab" data-id="track">لديك كود متابعة طلب؟ تابع طلبك بدون تسجيل ←</a></form>
  </div></div></section>`;
}
// ---------- Member portal (#portal) ----------
function portalPageHTML() {
  return `${headerHTML()}<main id="main" tabindex="-1"><section class="portal-hero">${site().logo ? `<img class="hero-seal" src="${esc(site().logo)}" alt="" aria-hidden="true">` : ''}<div class="wrap"><nav class="crumbs"><a href="#home">الرئيسية</a><span>/</span><b>بوابة الأعضاء</b></nav><h1>بوابة الأعضاء</h1><p>جدولك، أعذارك، ومتابعة طلباتك — بكود الدخول الشخصي.</p></div></section>
    <div class="wrap portal"><div id="mine-inner">${portalInner()}</div></div></main>${footerHTML()}`;
}
function codeFormHTML(err = '') { return portalInner(err); }
function portalInner(err = '') {
  if (!ui.me) {
    if (ui.ptab === 'track') return `<button type="button" class="back-link" data-act="portalTab" data-id="schedule">${ic('arrow')} رجوع لتسجيل الدخول</button><div class="portal-guest"><div class="panel">${trackPanelHTML()}</div><aside class="panel portal-help"><h3>تسجيل الدخول</h3><p class="muted">لعرض جدولك وتقديم الطلبات ادخل بكودك.</p><button class="btn outline block" data-act="portalTab" data-id="schedule">الدخول بالكود</button></aside></div>`;
    return `<div class="portal-guest"><form class="panel login-box" data-form="code" novalidate><span class="login-ic">${ic('lock')}</span><h2>تسجيل الدخول</h2><p class="muted">أدخل كود الدخول المكوّن من ٦ أرقام الذي استلمته من شؤون الامتحانات.</p>
      <label class="field${err ? ' invalid' : ''}"><span>كود الدخول</span><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr" class="code-input" value="${esc(ui.code)}" required>${err ? `<span class="field-error">${esc(err)}</span>` : ''}</label>
      <button class="btn block big">دخول</button></form>
      <aside class="panel portal-help"><h3>${ic('search')} متابعة طلب بدون تسجيل</h3><p class="muted">لديك كود متابعة من ٨ حروف؟ اعرف حالة طلبك مباشرة.</p><button class="btn outline block" data-act="portalTab" data-id="track">متابعة طلب</button>
        <h3 style="margin-top:20px">${ic('alert')} لا تعرف الكود؟</h3><p class="muted">تواصل مع شؤون الامتحانات بالكلية. الكود شخصي، لا تشاركه مع أحد.</p></aside></div>`;
  }
  const me = ui.me;
  const initials = me.staff.name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join(' ');
  const pend = me.requests.filter(r => r.status === 'pending').length;
  const tab = (id, label, icon, badge) => `<button type="button" class="ptab" role="tab" aria-selected="${ui.ptab === id}" data-act="portalTab" data-id="${id}">${ic(icon)}<span>${label}</span>${badge ? `<em>${num(badge)}</em>` : ''}</button>`;
  const body = { schedule: portalSchedule, new: portalNew, requests: portalRequests, track: () => trackPanelHTML() }[ui.ptab] || portalSchedule;
  return `<div class="profile-bar"><span class="avatar">${esc(initials)}</span><div class="grow"><b>${esc(me.staff.name)}</b><small>${esc(me.staff.title)}</small></div><div class="row-actions"><button class="btn outline sm" data-act="printMine">${ic('print')} طباعة جدولي</button><button class="btn outline sm" data-act="logoutMe">خروج</button></div></div>
    <div class="ptabs" role="tablist">${tab('schedule', 'جدولي', 'calendar')}${tab('new', 'طلب عذر جديد', 'plus')}${tab('requests', 'طلباتي', 'bell', pend)}${tab('track', 'متابعة بالكود', 'search')}</div>
    <div class="ptab-body">${ui.ptab && ui.ptab !== 'schedule' ? `<button type="button" class="back-link" data-act="portalTab" data-id="schedule">${ic('arrow')} رجوع إلى جدولي</button>` : ''}${body()}</div>`;
}
// When this member last opened the portal on this device (read once per page load, then moved to now), so committees
// given to them as a substitute since then are highlighted for this visit only. No storage → nothing highlighted.
function portalSeenBefore() {
  if (ui.seenFor !== ui.code) {
    const key = 'legan-seen-' + ui.code;
    ui.seenFor = ui.code; ui.seenBefore = null;     // null = storage unavailable → highlight nothing
    try { const before = localStorage.getItem(key) || ''; localStorage.setItem(key, new Date().toISOString()); ui.seenBefore = before; } catch { /* private mode */ }
  }
  return ui.seenBefore;
}
function portalSchedule() {
  const me = ui.me; const team = me.team || [];
  const seen = portalSeenBefore();               // '' on a first visit: every substitute committee is new
  const isNewSub = a => a.substitute && seen !== null && String(a.assignedAt || '') > seen;
  const list = me.assignments.map(a => ({ a, s: pub.sessions.find(s => s.id === a.sessionId) })).filter(x => x.s).sort((x, y) => byTime(x.s, y.s));
  const total = list.reduce((t, x) => t + sessionMin(x.s), 0);
  const upcoming = list.filter(x => !isPast(x.s));
  const done = list.length - upcoming.length;
  const shown = ui.showPast ? list : upcoming;
  const cnt = r => list.filter(x => x.a.role === r).length;
  const headOf = s => team.filter(t => t.sessionId === s.id && t.role === 'head').map(t => t.name).join('، ') || '—';
  const locOf = (s, room) => (s.rooms || []).find(r => r.name === room)?.location || '';
  const place = (a, s) => a.role === 'proctor' ? `${esc(a.room || '')}${a.cls ? ` <span class="pill gold">فصل ${num(a.cls)}</span>` : ''}${locOf(s, a.room) ? `<br><small class="muted">${esc(locOf(s, a.room))}</small>` : ''}` : a.role === 'head' ? `${esc(s.place || 'كل القاعات')}` : '<span class="muted">احتياطي — حسب التوجيه</span>';
  // Rows grouped by day, with the break between consecutive committees shown between them.
  let rows = '';
  for (const d of [...new Set(shown.map(x => x.s.date))]) {
    const items = shown.filter(x => x.s.date === d);
    const mins = items.reduce((t, x) => t + sessionMin(x.s), 0);
    rows += `<tr class="day-row"><td colspan="6">${ic('calendar')} <b>${esc(fmtDay(d))}</b> <span>${num(items.length)} ${items.length === 1 ? 'لجنة' : 'لجان'} · ${fmtDuration(mins)}</span></td></tr>`;
    items.forEach((x, k) => {
      if (k) { const g = toMin(x.s.start) - toMin(items[k - 1].s.end); rows += `<tr class="break-row"><td colspan="6"><span class="break-chip ${g < 0 ? 'over' : g === 0 ? 'none' : ''}">${ic('clock')} ${g < 0 ? 'تعارض في الوقت' : g === 0 ? 'لجنة متتالية مباشرة' : 'استراحة ' + fmtDuration(g)}</span></td></tr>`; }
      const { a, s } = x;
      rows += `<tr class="${isPast(s) ? 'past' : ''}${a.role === 'reserve' ? ' is-reserve' : ''}${isNewSub(a) ? ' is-new' : ''}"><td data-label="الوقت" class="nowrap"><b>${esc(timeRange(s))}</b><br><small class="muted">${fmtDuration(sessionMin(s))}</small></td><td data-label="المادة">${esc(s.subject)}<br><small class="muted">${esc(s.grade)}${s.professor ? ' · ' + esc(s.professor) : ''}</small></td><td data-label="مهمتي"><span class="pill role-${a.role}">${ROLE[a.role]}</span>${a.substitute ? ' <span class="pill sub">بديل</span>' : ''}</td><td data-label="المكان">${place(a, s)}</td><td data-label="رئيس اللجنة الفرعية">${a.role === 'head' ? '<b>أنت</b>' : esc(headOf(s))}</td><td data-label=""><button class="btn outline sm" data-act="myCommittee" data-id="${esc(s.id)}">التفاصيل</button></td></tr>`;
    });
  }
  const next = upcoming[0];
  const newSubs = upcoming.filter(x => isNewSub(x.a)).length;
  return `${newSubs ? `<div class="subs-notice">${ic('users')}<span>تم تكليفك <b>بديلًا</b> في ${num(newSubs)} ${newSubs === 1 ? 'لجنة' : 'لجان'} منذ آخر زيارة — مميّزة في الجدول.</span></div>` : ''}${next ? `<div class="next-duty">${ic('clock')}<div class="grow"><small>أقرب تكليف</small><b>${esc(fmtDay(next.s.date))} · ${esc(timeRange(next.s))} — ${esc(next.s.subject)}</b><span>${ROLE[next.a.role]}${next.a.room ? ' · ' + esc(next.a.room) : ''}${next.a.cls ? ' · فصل ' + num(next.a.cls) : ''}</span></div><button class="btn sm" data-act="myCommittee" data-id="${esc(next.s.id)}">تفاصيل اللجنة</button></div>` : ''}
    <div class="stats compact five">${[['إجمالي اللجان', num(list.length)], ['الساعات', hours(total)], ['مراقبة', num(cnt('proctor'))], ['رئاسة لجنة فرعية', num(cnt('head'))], ['احتياطي', num(cnt('reserve'))]].map(([l, v]) => `<div class="stat"><small>${l}</small><strong>${v}</strong></div>`).join('')}</div>
    <div class="panel"><div class="panel-head"><h3>${ui.showPast ? 'كل اللجان من أول الامتحانات لآخرها' : `اللجان القادمة (${num(upcoming.length)})`}</h3>${done ? `<button class="btn outline sm" data-act="togglePast">${ui.showPast ? 'إخفاء اللجان المنتهية' : `عرض كل اللجان (${num(done)} منتهية)`}</button>` : ''}</div>
    ${shown.length ? `<div class="table-wrap"><table class="stack-table my-table"><thead><tr><th>الوقت</th><th>المادة</th><th>مهمتي</th><th>المكان</th><th>رئيس اللجنة الفرعية</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty"><strong>${list.length ? 'انتهت كل لجانك' : 'لا توجد لجان مسندة إليك حاليًا'}</strong>${list.length ? 'اضغط «عرض كل اللجان» لرؤية السجل كاملًا.' : ''}</div>`}</div>`;
}
function portalNew() {
  return `<div class="panel new-req"><h3>تقديم عذر أو مواعيد لا تستطيع الحضور فيها</h3><p class="muted">مثل: ظرف طارئ، إجازة، محاضرات أو سكاشن أسبوعية، مهمة رسمية.</p>
    <ol class="how"><li><b>حدّد الأيام والوقت</b><small>من أيام الامتحانات، أو أسبوعيًا، أو فترة متصلة — اليوم كاملًا أو بالساعات.</small></li><li><b>راجع الطلب</b><small>يظهر لك عدد لجانك المتأثرة قبل الإرسال.</small></li><li><b>احتفظ بكود المتابعة</b><small>تعرف به قرار العميد / مسؤول الامتحانات في أي وقت.</small></li></ol>
    <button class="btn big" data-act="newRequest">${ic('plus')} ابدأ طلبًا جديدًا</button></div>`;
}
function portalRequests() {
  const me = ui.me;
  if (!me.requests.length) return `<div class="empty"><strong>لم تقدّم أي طلبات</strong><button class="btn" data-act="portalTab" data-id="new" style="margin-top:12px">${ic('plus')} طلب جديد</button></div>`;
  return `<div class="req-list">${me.requests.map(r => `<article class="panel req-item ${esc(r.status)}"><div class="req-top"><div><b>${esc(kindLabel(r.kind))}</b> <small class="muted">${esc(r.id)} · ${esc(fmtStamp(r.created))}</small></div>${reqPill(r.status)}</div>
    <p>${esc(periodText(r))}</p><p class="muted">«${esc(r.reason)}»</p>${r.decisionNote ? `<div class="order-note">ملاحظة الإدارة: ${esc(r.decisionNote)}</div>` : ''}
    ${r.track ? `<div class="req-track"><span>كود المتابعة</span><span class="track-mini" dir="ltr">${esc(r.track)}</span><button class="btn outline sm" data-act="copyTrack" data-id="${esc(r.track)}">نسخ</button></div>` : ''}</article>`).join('')}</div>`;
}
function trackPanelHTML() {
  return `<div class="track-panel"><h3>${ic('search')} متابعة طلب بالكود</h3><p class="muted">أدخل كود المتابعة (٨ حروف وأرقام) الذي ظهر بعد إرسال الطلب.</p>
    <form class="track-form" data-form="track" novalidate><input class="input code-input" name="track" maxlength="8" dir="ltr" autocomplete="off" placeholder="ABCD2345" value="${esc(ui.trackCode || '')}"><button class="btn">${ic('search')} عرض الحالة</button></form>
    <div id="track-result"></div></div>`;
}
/* "Times I can't attend" modal for any staff member (engineer, TA, assistant lecturer…).
   Three ways to pick days: exam days (chips with my committees count), weekly weekdays, or a continuous range. */
function requestFormHTML(err = '', v = {}) {
  v = { kind: 'emergency', mode: 'dates', dates: [], weekdays: [], dateFrom: todayISO(), dateTo: '', fullDay: true, start: '', end: '', reason: '', ...v };
  const mine = ui.me ? ui.me.assignments.map(a => pub.sessions.find(s => s.id === a.sessionId)).filter(Boolean) : [];
  const examDays = days(pub.sessions).filter(d => d >= todayISO());
  const chips = examDays.map(d => { const n = mine.filter(s => s.date === d).length; return `<label class="day-chip"><input type="checkbox" name="dates" value="${d}" ${v.dates.includes(d) ? 'checked' : ''}><b>${esc(fmtDayShort(d))}</b><small>${n ? `${num(n)} لجنة لك` : 'لا لجان لك'}</small></label>`; }).join('');
  return `<div class="steps"><span class="on">١ البيانات</span><span>٢ المراجعة</span><span>٣ الإرسال</span></div><h2>مواعيد لا أستطيع الحضور فيها</h2><p class="muted" style="margin:6px 0 16px">حدّد الأيام أو الأوقات واكتب السبب. يصل الطلب فورًا للعميد / مسؤول الامتحانات، وعند الموافقة تُوزَّع لجانك المتأثرة على زملائك.</p>${err ? `<div class="order-note">${esc(err)}</div>` : ''}
  <form class="stack-form mode-${v.mode}" data-form="request" data-change="reqForm" data-input="reqForm" novalidate>
    <fieldset class="fs"><legend>${ic('alert')} نوع العذر</legend><div class="radio-chips">${KINDS.map(([k, l]) => `<label><input type="radio" name="kind" value="${k}" ${v.kind === k ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
    <fieldset class="fs"><legend>${ic('calendar')} الأيام</legend>
      <div class="radio-chips" style="margin-bottom:12px"><label><input type="radio" name="mode" value="dates" ${v.mode === 'dates' ? 'checked' : ''}>أيام من جدول الامتحانات</label><label><input type="radio" name="mode" value="weekly" ${v.mode === 'weekly' ? 'checked' : ''}>كل أسبوع (محاضرات / سكاشن)</label><label><input type="radio" name="mode" value="range" ${v.mode === 'range' ? 'checked' : ''}>فترة متصلة</label></div>
      <div class="only-dates">${chips ? `<div class="day-chips">${chips}</div>` : '<p class="muted">لا توجد أيام امتحانات قادمة.</p>'}</div>
      <div class="only-weekly check-grid days">${WEEKDAYS_AR.map(([d, l]) => `<label><input type="checkbox" name="wd" value="${d}" ${v.weekdays.includes(d) ? 'checked' : ''}>${l}</label>`).join('')}</div>
      <div class="only-range form-grid"><label class="field"><span>من تاريخ</span><input type="date" name="dateFrom" value="${esc(v.dateFrom)}"></label><label class="field"><span>إلى تاريخ</span><input type="date" name="dateTo" value="${esc(v.dateTo)}"><small>فارغ = يوم واحد</small></label></div>
    </fieldset>
    <fieldset class="fs"><legend>${ic('clock')} الوقت</legend><div class="form-grid">
      <label class="check-line wide"><input type="checkbox" name="fullDay" ${v.fullDay ? 'checked' : ''}> اليوم كاملًا</label>
      <label class="field time-field"><span>من الساعة</span><input type="time" name="start" value="${esc(v.start)}" ${v.fullDay ? 'disabled' : ''}></label>
      <label class="field time-field"><span>إلى الساعة</span><input type="time" name="end" value="${esc(v.end)}" ${v.fullDay ? 'disabled' : ''}></label>
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('edit')} إيضاح السبب</legend><textarea class="input" name="reason" rows="3" maxlength="1000" placeholder="مثال: سكشن الفرقة الثالثة كل أحد من 9 إلى 11">${esc(v.reason)}</textarea></fieldset>
    <div class="impact" id="req-impact">${impactText(v)}</div>
    <button class="btn block">مراجعة الطلب ←</button></form>`;
}
function readRequestForm(form) {
  const fd = new FormData(form); const d = Object.fromEntries(fd);
  const v = { kind: d.kind, mode: d.mode || 'range', dates: fd.getAll('dates'), weekdays: fd.getAll('wd').map(Number), dateFrom: d.dateFrom || '', dateTo: d.dateTo || '', fullDay: fd.has('fullDay'), start: d.start || '', end: d.end || '', reason: String(d.reason || '').trim() };
  if (v.fullDay) { v.start = ''; v.end = ''; }
  let err = '';
  if (v.mode === 'dates' && !v.dates.length) err = 'اختر يومًا واحدًا على الأقل.';
  else if (v.mode === 'weekly' && !v.weekdays.length) err = 'اختر يوم الأسبوع.';
  else if (v.mode === 'range' && !v.dateFrom) err = 'حدد تاريخ البداية.';
  else if (v.mode === 'range' && v.dateTo && v.dateTo < v.dateFrom) err = 'تاريخ النهاية قبل البداية.';
  else if (!v.fullDay && (!v.start || !v.end || v.start >= v.end)) err = 'حدد وقت بداية ونهاية صحيح، أو اختر «اليوم كاملًا».';
  else if (v.reason.length < 3) err = 'إيضاح السبب مطلوب.';
  return { v, err };
}
const blockOf = v => ({ dates: v.mode === 'dates' ? v.dates : [], weekdays: v.mode === 'weekly' ? v.weekdays : [], dateFrom: v.mode === 'range' ? v.dateFrom : '', dateTo: v.mode === 'range' ? v.dateTo || v.dateFrom : '', start: v.start, end: v.end });
function impactText(v) {
  if (!ui.me) return '';
  const b = blockOf(v);
  if (!b.dates.length && !b.weekdays.length && !b.dateFrom) return '';
  const hit = ui.me.assignments.map(a => pub.sessions.find(s => s.id === a.sessionId)).filter(s => s && !isPast(s) && Sched.blockHits(b, s));
  return hit.length ? `${ic('alert')} هذا العذر يؤثر على <b>${num(hit.length)}</b> من لجانك القادمة: ${hit.slice(0, 6).map(s => esc(`${fmtDayShort(s.date)} ${fmtTime(s.start)}`)).join('، ')}${hit.length > 6 ? '…' : ''}` : `${ic('check')} لا يؤثر على أي لجنة قادمة لك حاليًا (يُسجَّل لمنع تكليفك في هذه الأوقات).`;
}
// Step 2: review before sending. Step 3: send and show the tracking code.
function reviewHTML(v) {
  const b = blockOf(v);
  const hit = ui.me ? ui.me.assignments.map(a => ({ a, s: pub.sessions.find(s => s.id === a.sessionId) })).filter(x => x.s && !isPast(x.s) && Sched.blockHits(b, x.s)) : [];
  const row = (k, val) => `<tr><th>${k}</th><td>${val}</td></tr>`;
  return `<div class="steps"><span class="done">١ البيانات</span><span class="on">٢ المراجعة</span><span>٣ الإرسال</span></div>
  <h2>راجع طلبك قبل الإرسال</h2><p class="muted" style="margin:6px 0 14px">تأكد من الأيام والأوقات والسبب. بعد الإرسال لا يمكن تعديل الطلب، لكن يمكنك تقديم طلب جديد.</p>
  <table class="review-table">${row('مقدم الطلب', esc(ui.me?.staff.name || ''))}${row('نوع العذر', esc(kindLabel(v.kind)))}${row('الأيام والوقت', esc(periodText({ ...b, dateTo: b.dateTo })))}${row('السبب', esc(v.reason))}${row('اللجان المتأثرة', hit.length ? `<b>${num(hit.length)}</b> لجنة:<ul class="hit-list">${hit.map(x => `<li>${esc(fmtDay(x.s.date))} · ${esc(timeRange(x.s))} — ${esc(x.s.subject)} <span class="pill role-${x.a.role}">${ROLE[x.a.role]}</span></li>`).join('')}</ul>` : 'لا توجد لجان قادمة متأثرة')}</table>
  <div class="row-actions" style="margin-top:18px"><button class="btn" data-act="reqSend">${ic('check')} تأكيد وإرسال للإدارة</button><button class="btn outline" data-act="reqEdit">تعديل البيانات</button></div>`;
}
function sentHTML(r) {
  return `<div class="steps"><span class="done">١ البيانات</span><span class="done">٢ المراجعة</span><span class="on">٣ تم الإرسال</span></div>
  <div class="sent-box">${ic('check')}<h2>تم إرسال طلبك للإدارة</h2><p>رقم الطلب <b>${esc(r.id)}</b> — الحالة: ${reqPill('pending')}</p>
  <div class="track-code" dir="ltr">${esc(r.track)}</div><p class="muted">هذا هو <b>كود متابعة الطلب</b>. تقدر تتابع حالة الطلب من «طلباتي» في صفحتك، أو بالكود ده من «متابعة بالكود» حتى بدون كود الدخول.</p>
  <div class="row-actions" style="justify-content:center"><button class="btn" data-act="copyTrack" data-id="${esc(r.track)}">نسخ الكود</button>${ui.me ? `<button class="btn outline" data-act="myRequests">عرض طلباتي</button>` : ''}<button class="btn outline" data-act="close">تم</button></div></div>`;
}
async function submitRequest(form) {
  const { v, err } = readRequestForm(form);
  if (err) { patch(dialogBody(), requestFormHTML(err, v)); return; }
  ui.reqDraft = v;
  patch(dialogBody(), reviewHTML(v));
}
async function sendDraft(btn) {
  const v = ui.reqDraft; if (!v) return;
  const b = blockOf(v);
  btn.disabled = true;
  try {
    const r = await api('/api/public/requests', jsonOpts('POST', { code: ui.code, kind: v.kind, reason: v.reason, start: v.start, end: v.end, dates: b.dates, weekdays: b.weekdays, dateFrom: b.dateFrom, dateTo: b.dateTo }));
    ui.reqDraft = null; ui.ptab = 'requests';
    patch(dialogBody(), sentHTML(r));
    await loadMe();
  } catch (e) { btn.disabled = false; toast(errText(e), 'error'); }
}
// ---------- Track a request by its code ----------
function trackResultHTML(r) {
  const st = { pending: ['الطلب قيد المراجعة', 'لم يتخذ العميد / مسؤول الامتحانات قرارًا بعد.', 'clock'], approved: ['تمت الموافقة على طلبك', 'تم إعادة توزيع لجانك المتأثرة على زملائك.', 'check'], rejected: ['تم رفض الطلب', 'راجع ملاحظة الإدارة بالأسفل.', 'alert'] }[r.status] || [r.status, '', 'clock'];
  return `<div class="panel track-card ${esc(r.status)}"><div class="track-status">${ic(st[2])}<div><b>${esc(st[0])}</b><small>${esc(st[1])}</small></div></div>
    <table class="review-table"><tr><th>رقم الطلب</th><td>${esc(r.id)}</td></tr><tr><th>مقدم الطلب</th><td>${esc(r.staffName || '')}</td></tr><tr><th>النوع</th><td>${esc(kindLabel(r.kind))}</td></tr><tr><th>الأيام والوقت</th><td>${esc(periodText(r))}</td></tr><tr><th>تاريخ الإرسال</th><td>${esc(fmtStamp(r.created))}</td></tr>${r.decidedAt ? `<tr><th>تاريخ القرار</th><td>${esc(fmtStamp(r.decidedAt))}</td></tr>` : ''}${r.decisionNote ? `<tr><th>ملاحظة الإدارة</th><td>${esc(r.decisionNote)}</td></tr>` : ''}</table></div>`;
}

async function loadMe() {
  ui.me = await api('/api/public/me', jsonOpts('POST', { code: ui.code }));
  try { sessionStorage.setItem('legan-code', ui.code); } catch { /* private mode */ }
  patch($('#mine-inner'), portalInner());
}
const meHTML = () => portalInner();
async function enterPortal() {
  if (ui.me || !ui.code) return;
  try { await loadMe(); } catch (e) { ui.code = ''; try { sessionStorage.removeItem('legan-code'); } catch { /* ignore */ } patch($('#mine-inner'), portalInner(errText(e))); }
}
function footerHTML() {
  const S = site(); const links = parseLinks(S.footerLinks);
  const contact = String(S.contact || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const fa = (href, text, icon, extra = '') => `<a href="${href}" ${extra}>${ic(icon)}<span>${esc(text)}</span></a>`;
  const about = [pub.settings.faculty, S.footerAbout].filter(Boolean).map(esc).join(' — ');
  return `<footer class="footer"><div class="wrap">
  <div class="footer-grid">
    <div class="f-brand">${S.logo ? `<img class="f-logo" src="${esc(S.logo)}" alt="">` : ''}<div class="f-names"><b>${esc(S.brand)}</b><small>${esc(S.brandSub)}</small></div>${about ? `<p class="f-about">${about}</p>` : ''}</div>
    <nav class="f-col" aria-label="روابط"><h3>روابط سريعة</h3>${fa('#schedule', S.navSchedule, 'calendar', 'data-act="go" data-to="schedule"')}${fa('#portal', S.navMine, 'user')}${fa('#admin', 'لوحة الإدارة', 'shield')}${links.map(linkHTML).join('')}</nav>
    <nav class="f-col" aria-label="خدمات العضو"><h3>خدمات العضو</h3>${fa('#portal', 'جدولي الشخصي', 'list')}${fa('#portal/new', 'تقديم عذر', 'plus')}${fa('#portal/track', 'متابعة طلب بالكود', 'search')}</nav>
    <div class="f-col"><h3>${contact.length ? 'تواصل معنا' : 'تنبيه'}</h3>${contact.map(c => `<p>${/^\+?[\d\s-]{8,}$/.test(c) ? `<a href="tel:${esc(c.replace(/\s/g, ''))}" dir="ltr">${esc(c)}</a>` : /@/.test(c) ? `<a href="mailto:${esc(c)}">${esc(c)}</a>` : esc(c)}</p>`).join('')}${S.footerNotice ? `<p class="f-notice">${ic('alert')}<span>${esc(S.footerNotice)}</span></p>` : ''}</div>
  </div>
  <div class="copyright"><span>${esc(S.copyright || `© ${new Date().getFullYear()} ${S.brand}`)}</span><span>شؤون الامتحانات · منظومة توزيع لجان الامتحانات</span></div></div></footer>`;
}
function siteHTML() {
  return `${headerHTML()}<main id="main" tabindex="-1">${heroHTML()}${mineHTML()}${scheduleHTML()}</main>${footerHTML()}`;
}
/* Official day sheet: one band per time period, one row per room. Used on screen and for printing.
   listOf(s) -> [{ role, room, name, staffId? }]. nameHTML(a) lets admin turn names into links. */
function daySheetHTML(sessions, listOf, { nameHTML = a => esc(a.name), term = '', compact = false } = {}) {
  if (!sessions.length) return '<div class="empty"><strong>لا توجد امتحانات</strong></div>';
  const slots = [];
  for (const s of [...sessions].sort(byTime)) { const k = s.start + '|' + s.end; let g = slots.find(x => x.k === k && x.date === s.date); if (!g) slots.push(g = { k, date: s.date, start: s.start, end: s.end, list: [] }); g.list.push(s); }
  const multiDay = new Set(sessions.map(s => s.date)).size > 1;
  const nm = a => `<span class="nm${has(a.name, term) ? ' hit' : ''}">${nameHTML(a)}</span>`;
  const join = arr => arr.length ? `<div class="nms">${arr.map(nm).join('')}</div>` : '<span class="muted">—</span>';
  let body = '', n = 0;
  for (const g of slots) {
    const people = g.list.reduce((t, s) => t + listOf(s).length, 0);
    body += `<tr class="ds-band"><th colspan="7">${ic('clock')} ${multiDay ? esc(fmtDayShort(g.date)) + ' · ' : ''}الفترة ${esc(timeRange(g))} <small>${num(g.list.length)} امتحان · ${num(people)} مكلف</small></th></tr>`;
    for (const s of g.list) {
      n++;
      const list = listOf(s);
      const rooms = (s.rooms || []).length ? s.rooms : [{ name: s.place || '—', proctors: 0 }];
      const heads = list.filter(a => a.role === 'head'); const res = list.filter(a => a.role === 'reserve');
      rooms.forEach((r, i) => {
        const pr = list.filter(a => a.role === 'proctor' && a.room === r.name);
        body += `<tr class="${i === 0 ? 'ds-first' : ''}">${i === 0 ? `<td rowspan="${rooms.length}" class="ds-n">${num(n)}</td><td rowspan="${rooms.length}" class="ds-subj"><b>${esc(s.subject)}</b><small>${esc(s.grade)}</small></td><td rowspan="${rooms.length}" class="ds-prof">${esc(s.professor || '—')}</td><td rowspan="${rooms.length}" class="ds-head">${join(heads)}</td>` : ''}
          <td class="ds-room"><b>${esc(r.name)}</b>${r.location ? `<small class="room-loc">${esc(r.location)}</small>` : ''}${roomClassesText(r) ? `<small class="cls-range">${esc(roomClassesText(r))}</small>` : ''}<small>${num(pr.length)} مراقب${r.proctors && pr.length !== Number(r.proctors) ? ` من ${num(r.proctors)}` : ''}</small></td><td class="ds-names">${pr.some(a => a.cls) ? `<div class="cls-rows">${byClass(pr).map(g => `<div class="cls-row"><em>${g.cls ? 'ف ' + num(g.cls) : '—'}</em>${join(g.list)}</div>`).join('')}</div>` : join(pr)}</td>${i === 0 ? `<td rowspan="${rooms.length}" class="ds-res">${join(res)}</td>` : ''}</tr>`;
      });
    }
  }
  return `<div class="ds-wrap${compact ? ' compact' : ''}"><table class="day-sheet"><thead><tr><th class="ds-n">م</th><th>المادة / الفرقة</th><th>أستاذ المادة</th><th>رئيس اللجنة الفرعية</th><th>اللجنة</th><th>المراقبون</th><th>احتياطي</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
const pubList = s => pub.assignments.filter(a => a.sessionId === s.id);
// فصول (classes) inside a committee room
const clsLabel = a => (a && a.cls ? `ف ${num(a.cls)}` : '');
function rangeText(list) {
  const n = [...new Set((list || []).map(Number).filter(Boolean))].sort((a, b) => a - b);
  const out = []; for (let i = 0; i < n.length; i++) { let j = i; while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++; out.push(j > i ? `${num(n[i])}–${num(n[j])}` : num(n[i])); i = j; }
  return out.join('، ');
}
const roomClassesText = r => ((r.classes || []).length ? `${(r.classes || []).length > 1 ? 'فصول' : 'فصل'} ${rangeText(r.classes)}` : '');
// Group a room's proctors by class: [{ cls, list }] (cls null = no class).
function byClass(list) {
  const g = new Map();
  for (const a of list) { const k = a.cls ? Number(a.cls) : 0; if (!g.has(k)) g.set(k, []); g.get(k).push(a); }
  return [...g].sort((x, y) => (x[0] || 999) - (y[0] || 999)).map(([cls, l]) => ({ cls, list: l }));
}
function printTableFor(sessions, nameOf) {
  return sessions.map(s => {
    const list = nameOf(s);
    const line = role => list.filter(a => a.role === role).map(a => esc(a.name)).join('، ') || '—';
    const rooms = (s.rooms || []).map(r => `<div><b>${esc(r.name)}:</b> ${list.filter(a => a.role === 'proctor' && a.room === r.name).map(a => esc(a.name)).join('، ') || '—'}</div>`).join('');
    return `<table class="print-table"><tr><th colspan="2">${esc(timeRange(s))} — ${esc(s.subject)} <small>(${esc(s.grade)})</small></th></tr><tr><td>رئيس اللجنة</td><td>${line('head')}</td></tr><tr><td>المراقبون</td><td>${rooms}</td></tr><tr><td>احتياطي</td><td>${line('reserve')}</td></tr></table>`;
  }).join('');
}

// ---------- Render & boot ----------
function closeMenu() { $('#mnav')?.classList.remove('open'); $('[data-act=menu]')?.setAttribute('aria-expanded', 'false'); }
function render() {
  const y = window.scrollY;
  document.title = view === 'admin' ? `${site().brand} | الإدارة` : view === 'portal' ? `${site().brand} | بوابة الأعضاء` : `${site().brand} | ${pub.settings.title || 'جدول المراقبات'}`;
  const fav = $('link[rel=icon]'); if (fav && site().logo && site().logo !== SITE_DEFAULTS.logo) fav.href = site().logo;
  $('#app').innerHTML = view === 'admin' ? (ui.authed ? adminHTML() : loginHTML()) : view === 'portal' ? portalPageHTML() : siteHTML();
  window.scrollTo(0, y);
  syncHeaderHeight();
}
// Table headers stick right under the site header while scrolling; keep its real height in a CSS variable.
function syncHeaderHeight() {
  const h = $('.header'); document.documentElement.style.setProperty('--hdr-h', (h && getComputedStyle(h).position === 'sticky' ? h.offsetHeight : 0) + 'px');
  $$('.ds-wrap').forEach(w => { const t = w.querySelector('table'); w.classList.toggle('fits', !t || t.scrollWidth <= w.clientWidth + 1); });
}
// Day sheets are re-rendered by patch() too (day/grade filters); re-check whenever the DOM changes.
new MutationObserver(() => { clearTimeout(syncHeaderHeight.t); syncHeaderHeight.t = setTimeout(syncHeaderHeight, 30); }).observe(document.getElementById('app') || document.body, { childList: true, subtree: true });
window.addEventListener('resize', () => syncHeaderHeight());
function scrollToSection(id) {
  const el = id === 'top' ? document.body : document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function goTo(id) { closeMenu(); if (viewFor() !== 'site') { location.hash = '#' + id; return; } history.replaceState(null, '', '#' + (id === 'top' ? 'home' : id)); scrollToSection(id); }
async function loadPublic() { pub = await api('/api/public/schedule'); }
function showFatal(e) {
  $('#app').innerHTML = `<div class="login-page"><div class="login-card"><h1>تعذر تحميل الجدول</h1><p>${esc(errText(e))}</p><button class="btn block" data-act="reload">إعادة المحاولة</button></div></div>`;
}
async function boot() {
  view = viewFor();
  { const am = location.hash.match(/^#admin\/(\w+)/); if (am) ui.tab = am[1]; const pm = location.hash.match(/^#portal\/(\w+)/); if (pm) ui.ptab = pm[1]; }
  try { await loadPublic(); } catch (e) { return showFatal(e); }
  if (view === 'admin') await enterAdmin();
  takeLinkCode();
  if (!ui.code) { try { ui.code = sessionStorage.getItem('legan-code') || ''; } catch { /* ignore */ } }
  render();
  if (view === 'portal') await enterPortal();
  else if (view === 'site' && location.hash.length > 1 && location.hash !== '#home') setTimeout(() => scrollToSection(location.hash.slice(1).split('?')[0]), 60);
}
// Direct login link sent by WhatsApp: /#mine?c=123456 or /#portal?c=123456 → open the portal and drop the code from the address bar.
function takeLinkCode() {
  const m = location.hash.match(/^#(?:mine|portal)\?c=(\d{6})$/);
  if (!m) return false;
  ui.code = m[1]; ui.me = null; ui.ptab = 'schedule';
  history.replaceState(null, '', '#portal'); view = 'portal';
  return true;
}
window.addEventListener('popstate', () => { if (ignorePop) { ignorePop = false; return; } if (dialogOpen()) closeDialog(true); });
window.addEventListener('hashchange', async () => {
  takeLinkCode();
  const v = viewFor();
  ui.navDepth = (ui.navDepth || 0) + 1;
  if (v === 'portal') { const m = location.hash.match(/^#portal\/(\w+)/); ui.ptab = m ? m[1] : 'schedule'; }
  if (v === 'admin') {
    const m = location.hash.match(/^#admin\/(\w+)/); const t = m ? m[1] : 'overview';
    if (view === 'admin' && ui.authed) { if (dialogOpen()) closeDialog(true); if (ui.tab !== t) { ui.tab = t; render(); window.scrollTo(0, 0); $('.tab[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); } return; }
    ui.tab = t;
  }
  if (v === 'portal' && view === 'portal' && ui.me && $('#mine-inner')) { if (dialogOpen()) closeDialog(true); patch($('#mine-inner'), portalInner()); window.scrollTo(0, 0); return; }
  if (v !== view || v === 'portal') {
    const changed = v !== view;
    view = v; if (typeof stopWatch === 'function') stopWatch();
    if (dialogOpen()) closeDialog(true);
    if (v === 'admin') await enterAdmin(); else if (changed) await loadPublic().catch(() => {});
    render(); window.scrollTo(0, 0);
    if (v === 'portal') await enterPortal();
    else if (v === 'site' && location.hash.length > 1 && location.hash !== '#home') setTimeout(() => scrollToSection(location.hash.slice(1)), 60);
  } else if (v === 'site') scrollToSection(location.hash.slice(1));
});

// ---------- Event delegation ----------
const A = {
  go: el => goTo(el.dataset.to),
  reload: () => location.reload(),
  menu: el => { const open = $('#mnav').classList.toggle('open'); el.setAttribute('aria-expanded', open); },
  day: el => { ui.day = el.dataset.id; ui.term = ''; const i = $('[data-input=pubSearch]'); if (i) i.value = ''; $$('[data-act=day]').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === ui.day)); refreshSchedule(); },
  clearSearch: () => setTerm('', null),
  printDay: () => printHTML(`جدول توزيع المراقبات — ${fmtDay(ui.day)}`, daySheetHTML(pub.sessions.filter(s => s.date === ui.day), pubList, { compact: true }), { landscape: true, subtitle: `${num(pub.sessions.filter(s => s.date === ui.day).length)} امتحان` }),
  pview: el => { ui.pview = el.dataset.id; $$('[data-act=pview]').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === ui.pview)); refreshSchedule(); },
  reqSend: el => sendDraft(el),
  reqEdit: () => patch(dialogBody(), requestFormHTML('', ui.reqDraft || {})),
  copyTrack: async el => { try { await navigator.clipboard.writeText(el.dataset.id); toast('تم نسخ كود المتابعة.', 'success'); } catch { toast(el.dataset.id); } },
  togglePast: () => { ui.showPast = !ui.showPast; patch($('#mine-inner'), portalInner()); },
  portalTab: el => { const id = el.dataset.id; ui.ptab = id; const h = id === 'schedule' ? '#portal' : '#portal/' + id; if (location.hash !== h) location.hash = h; else if (view === 'portal') patch($('#mine-inner'), portalInner()); },
  goBack: () => { if ((ui.navDepth || 0) > 0) history.back(); else location.hash = view === 'admin' ? '#admin' : view === 'portal' ? '#portal' : '#home'; },
  myRequests: () => { closeDialog(true); location.hash = '#portal/requests'; },
  myCommittee: el => { const s = pub.sessions.find(x => x.id === el.dataset.id); if (!s) return; openDialog(`<h2>تفاصيل اللجنة</h2><p class="muted" style="margin:4px 0 14px">${esc(fmtDay(s.date))} — اسمك مميز باللون الأصفر</p>${sessionPublicCard(s, (ui.me.team || []).filter(t => t.sessionId === s.id))}`, { wide: true, label: 'تفاصيل اللجنة' }); },
  newRequest: () => openDialog(requestFormHTML(), { wide: true, label: 'مواعيد لا أستطيع الحضور فيها' }),
  logoutMe: () => { ui.me = null; ui.code = ''; ui.ptab = 'schedule'; try { sessionStorage.removeItem('legan-code'); } catch { /* ignore */ } patch($('#mine-inner'), portalInner()); },
  printMine: () => {
    const me = ui.me; const list = me.assignments.map(a => ({ a, s: pub.sessions.find(s => s.id === a.sessionId) })).filter(x => x.s).sort((x, y) => byTime(x.s, y.s));
    const shown = ui.showPast ? list : list.filter(x => !isPast(x.s));
    printHTML(`تكليف مراقبة — ${me.staff.name}`, `<table class="print-table"><thead><tr><th>اليوم</th><th>الوقت</th><th>المادة</th><th>المهمة</th><th>اللجنة / الفصل</th><th>رئيس اللجنة الفرعية</th></tr></thead><tbody>${shown.map(({ a, s }) => `<tr><td>${esc(fmtDay(s.date))}</td><td>${esc(timeRange(s))}</td><td>${esc(s.subject)} <small>(${esc(s.grade)})</small></td><td>${ROLE[a.role]}</td><td>${esc(a.room || '—')}${a.cls ? ' — فصل ' + num(a.cls) : ''}</td><td>${esc((me.team || []).filter(t => t.sessionId === s.id && t.role === 'head').map(t => t.name).join('، ') || '—')}</td></tr>`).join('')}</tbody></table>`, { subtitle: me.staff.title, signatures: false });
  },
  close: closeDialog,
  askYes: () => { const r = pendingAsk; pendingAsk = null; closeDialog(); r?.(true); }
};
const F = {
  code: async form => {
    const code = String(new FormData(form).get('code') || '').trim().replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    if (!/^\d{6}$/.test(code)) { if (view === 'portal') patch($('#mine-inner'), portalInner('الكود ٦ أرقام')); else toast('كود الدخول ٦ أرقام.', 'error'); return; }
    ui.code = code; ui.me = null; ui.ptab = 'schedule';
    if (view !== 'portal') { location.hash = '#portal'; return; }
    await enterPortal();
  },
  request: submitRequest,
  track: async form => {
    const t = String(new FormData(form).get('track') || '').trim().toUpperCase();
    ui.trackCode = t;
    if (!/^[A-Z0-9]{8}$/.test(t)) { patch($('#track-result'), `<div class="panel"><p class="low">الكود ٨ حروف وأرقام إنجليزية.</p></div>`); return; }
    try { const r = await api('/api/public/track', jsonOpts('POST', { code: t })); patch($('#track-result'), trackResultHTML(r)); }
    catch (e) { patch($('#track-result'), `<div class="panel"><p class="low">${esc(e.code === 'badtrack' ? 'لا يوجد طلب بهذا الكود.' : errText(e))}</p></div>`); }
  },
  heroSearch: form => { setTerm(String(new FormData(form).get('q') || '').trim(), null); scrollToSection('schedule'); }
};
const C = {
  grade: el => { ui.grade = el.value; refreshSchedule(); },
  reqForm: (el, e) => {
    const f = el; const t = e.target;
    if (t.name === 'mode') { f.classList.remove('mode-dates', 'mode-weekly', 'mode-range'); f.classList.add('mode-' + t.value); }
    if (t.name === 'fullDay') f.querySelectorAll('.time-field input').forEach(i => { i.disabled = t.checked; if (t.checked) i.value = ''; });
    const box = $('#req-impact'); if (box) box.innerHTML = impactText(readRequestForm(f).v);
  }
};
// Both search boxes stay in sync; clearing either one (typing or the ✕ button) removes the highlight immediately.
function setTerm(v, from) {
  ui.term = v;
  $$('[data-input=pubSearch],[data-input=heroSearch]').forEach(i => { if (i !== from) i.value = v; });
  refreshSchedule();
}
const liveTerm = debounce((el) => setTerm(el.value, el), 220);
const I = {
  reqForm: (el, e) => C.reqForm(el, e),
  pubSearch: el => { if (!el.value.trim()) setTerm('', el); else liveTerm(el); },
  heroSearch: el => { if (!el.value.trim()) setTerm('', el); else liveTerm(el); }
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el) {
    const fn = A[el.dataset.act];
    if (fn) { if (el.tagName === 'A') e.preventDefault(); fn(el, e); }
    return;
  }
  if (e.target.matches('[data-overlay]')) closeDialog();
});
document.addEventListener('submit', e => { const f = e.target.closest('[data-form]'); if (f && F[f.dataset.form]) { e.preventDefault(); F[f.dataset.form](f, e); } });
document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el && C[el.dataset.change]) C[el.dataset.change](el, e); });
document.addEventListener('input', e => { const el = e.target.closest('[data-input]'); if (el && I[el.dataset.input]) I[el.dataset.input](el, e); });
document.addEventListener('keydown', e => {
  if (!dialogOpen()) return;
  if (e.key === 'Escape') { e.preventDefault(); closeDialog(); return; }
  if (e.key === 'Tab') {
    const f = focusables($('.sheet'));
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === $('.sheet'))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
