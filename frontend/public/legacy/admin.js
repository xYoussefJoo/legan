'use strict';
/* LEGAN — admin (dean / exams coordinator). Extends the action tables from app.js.
   Every edit is saved immediately with optimistic concurrency (rev). Distribution runs locally via Sched (scheduler.js). */

let adm = null;               // full state from /api/admin/state
let users = [];
let cache = null;             // derived indexes, rebuilt after each change
let preview = null;           // pending distribution result waiting for approval
let watchTimer = null, lastPending = -1;
Object.assign(ui, { codeTerm: '', codeCat: 'eligible', aday: null, reqFilter: 'pending', staffTerm: '', staffCat: 'all', busyTerm: '', fairCat: 'eligible', schedTerm: '', reqTerm: '', fairTerm: '', aview: 'edit', issScope: 'upcoming', personPast: false, imp: null, setup: null });
const headTitles = () => { const h = adm?.settings?.headTitles; return (Array.isArray(h) ? h : String(h || 'مدرس مساعد').split(/[,،]/)).map(x => String(x).trim()).filter(Boolean); };
const headAllowed = title => !headTitles().length || headTitles().includes(String(title || '').trim());
const searchBox = (input, value, key, placeholder, extra = '') => `<div class="search-box">${ic('search')}<input class="input" type="search" placeholder="${esc(placeholder)}" value="${esc(value)}" data-input="${input}" data-key="${key}" aria-label="${esc(placeholder)}" ${extra}></div>`;
const nameBtn = (id, name) => `<button type="button" class="name-link" data-act="person" data-id="${esc(id)}">${esc(name)}</button>`;

const REASON = { inactive: 'غير نشط', role: 'غير مؤهل لهذه المهمة', headTitle: 'رئيس اللجنة الفرعية يجب أن يكون مدرس مساعد', busy: 'لديه عذر / تدريس', professor: 'أستاذ مادة في نفس الوقت', same: 'مكلف بنفس الامتحان', overlap: 'لجنة أخرى بنفس الوقت', perday: 'تجاوز الحد اليومي', gap: 'فاصل طويل بين لجانه', rebuild: 'إعادة توزيع', slot: 'المكان لم يعد مطلوبًا', balance: 'موازنة الأحمال' };
const CATS = [['assistant', 'هيئة معاونة'], ['doctor', 'عضو هيئة تدريس'], ['teacher', 'معلم'], ['admin', 'إداري / فني']];
const catLabel = c => (CATS.find(x => x[0] === c) || [c, c])[1];
const WEEK = [[6, 'السبت'], [0, 'الأحد'], [1, 'الاثنين'], [2, 'الثلاثاء'], [3, 'الأربعاء'], [4, 'الخميس'], [5, 'الجمعة']];
const BUSY_TYPES = [['lecture', 'محاضرة'], ['section', 'سكشن'], ['other', 'انشغال آخر']];
const ACADEMIC = ['معيد', 'مدرس مساعد', 'مدرس عملي'];
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const isDean = () => ui.user?.role === 'dean';

function idx() {
  if (cache) return cache;
  const staff = new Map(adm.staff.map(p => [p.id, p]));
  const sessions = new Map(adm.sessions.map(s => [s.id, s]));
  const issues = Sched.validate(adm);
  const byAssign = new Map(); const unfilled = new Map();
  for (const i of issues) {
    if (i.type === 'rule') byAssign.set(i.assignmentId, i.reasons);
    else if (i.type === 'unfilled') unfilled.set(i.sessionId, (unfilled.get(i.sessionId) || 0) + i.count);
  }
  const loads = Sched.loads(adm);
  cache = { staff, sessions, issues, byAssign, unfilled, loads };
  return cache;
}
const staffName = id => idx().staff.get(id)?.name || 'عضو محذوف';
const pending = () => (adm?.requests || []).filter(r => r.status === 'pending').length;
const eligible = p => p.active !== false && (p.canHead || p.canProctor || p.canReserve);
const hardOf = reasons => reasons.filter(r => Sched.HARD.includes(r));

// ---------- Session & data ----------
async function enterAdmin() {
  try {
    const s = await api('/api/admin/session');
    ui.authed = !!s.authenticated;
    ui.user = s.authenticated ? s : null;
    if (ui.authed) { await loadState(); startWatch(); }
    else ui.setup = await api('/api/admin/needs-setup');
  } catch (e) { ui.authed = false; toast(errText(e), 'error'); }
}
async function loadState() {
  adm = await api('/api/admin/state');
  if (!Array.isArray(adm.subjects)) adm.subjects = [];
  cache = null;
  lastPending = pending();
  if (isDean()) users = await api('/api/admin/users').catch(() => []);
}
async function save(msg, note) {
  const body = { note: String(note || msg || '').slice(0, 200), rev: adm.rev, settings: adm.settings, staff: adm.staff, rooms: adm.rooms, sessions: adm.sessions, assignments: adm.assignments, busy: adm.busy, subjects: adm.subjects || [] };
  try {
    const r = await api('/api/admin/state', jsonOpts('PUT', body));
    adm.rev = r.rev; cache = null;
    if (msg) toast(msg, 'success');
    return true;
  } catch (e) {
    toast(errText(e), 'error');
    if (e.code === 'conflict') { await loadState(); refreshAdmin(); }
    return false;
  }
}
// Short two-tone chime (WebAudio, no file needed). Can be muted from Settings; preference kept per browser.
const soundOn = () => { try { return localStorage.getItem('legan-sound') !== 'off'; } catch { return true; } };
function chime() {
  if (!soundOn()) return;
  try {
    const ctx = chime.ctx || (chime.ctx = new (window.AudioContext || window.webkitAudioContext)());
    if (ctx.state === 'suspended') ctx.resume();
    [880, 1318.5].forEach((f, i) => {
      const t = ctx.currentTime + i * 0.2, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.5);
    });
  } catch { /* audio not available */ }
}
let titleBlink = null;
function flashTitle(n) {
  clearInterval(titleBlink); const base = document.title; let on = false;
  titleBlink = setInterval(() => { document.title = (on = !on) ? `(${num(n)}) طلب جديد` : base; }, 1000);
  const stop = () => { clearInterval(titleBlink); document.title = base; window.removeEventListener('focus', stop); document.removeEventListener('click', stop); };
  window.addEventListener('focus', stop); document.addEventListener('click', stop);
}
function startWatch() {
  stopWatch();
  watchTimer = setInterval(async () => {
    if (view !== 'admin' || !ui.authed) return;
    try {
      const n = await api('/api/admin/requests/pending');
      if (n.pending > lastPending && lastPending >= 0) {
        chime(); flashTitle(n.pending);
        toast(`وصل طلب جديد (${n.latest}) — مواعيد لا يستطيع العضو الحضور فيها.`);
        if (!dialogOpen()) { await loadState(); refreshAdmin(); } else { adm.requests = (await api('/api/admin/state')).requests; }
      }
      lastPending = n.pending;
      updateBadges(n.pending);
    } catch (e) { if (e.status === 401) { stopWatch(); ui.authed = false; render(); } }
  }, 15000);
}
function stopWatch() { if (watchTimer) clearInterval(watchTimer); watchTimer = null; }
function updateBadges(n = pending()) {
  $$('[data-badge=req]').forEach(b => { b.textContent = num(n); b.hidden = !n; });
  if (adm) { const k = issueCount(); $$('[data-badge=iss]').forEach(b => { b.textContent = num(k); b.hidden = !k; }); }
}

// ---------- Distribution ----------
const relax = () => adm.settings.relax !== false;
function changeLine(c) {
  const s = idx().sessions.get(c.sessionId);
  return `<li><span class="when">${esc(fmtDayShort(s?.date))} · ${esc(fmtTime(s?.start))}</span><span class="grow"><b>${esc(s?.subject || '')}</b> <small class="muted">${ROLE[c.role]}${c.room ? ' · ' + esc(c.room) : ''}</small><br>${c.from ? `<s>${esc(staffName(c.from))}</s>` : '<span class="muted">مكان فارغ</span>'} ← ${c.to ? `<b>${esc(staffName(c.to))}</b>` : '<span class="low">لم يتوفر بديل</span>'}${c.why ? ` <small class="muted">(${esc(REASON[c.why] || c.why)})</small>` : ''}</span></li>`;
}
function roleSpread(assignments) {
  const st = { ...adm, assignments }; const L = Sched.loads(st);
  const rng = (ids, f) => { const v = ids.map(id => f(L.get(id))); return v.length ? [Math.min(...v), Math.max(...v)] : [0, 0]; };
  const heads = adm.staff.filter(p => p.active !== false && p.canHead && headAllowed(p.title)).map(p => p.id);
  const res = adm.staff.filter(p => p.active !== false && p.canReserve).map(p => p.id);
  const hrs = adm.staff.filter(p => eligible(p)).map(p => p.id);
  const [h1, h2] = rng(heads, l => l.roles.head || 0), [r1, r2] = rng(res, l => l.roles.reserve || 0), [m1, m2] = rng(hrs, l => l.min);
  const box = (label, a, b, diff, ok) => `<div class="${ok ? 'ok' : 'bad'}"><small>${label}</small><b>${a} – ${b}</b><span>${diff}</span></div>`;
  return `<div class="spread">${box('الساعات لكل عضو', hours(m1) + ' س', hours(m2) + ' س', m2 - m1 < 1 ? 'متساوية تمامًا' : `الفرق ${hours(m2 - m1)} ساعة ${m2 - m1 <= 120 ? '✓' : '— أكبر من ساعتين'}`, m2 - m1 <= 120)}${box('رئاسة اللجنة لكل مدرس مساعد', num(h1), num(h2), h2 - h1 <= 1 ? `الفرق ${num(h2 - h1)} ✓` : `الفرق ${num(h2 - h1)}`, h2 - h1 <= 1)}${box('احتياطي لكل عضو', num(r1), num(r2), r2 - r1 <= 1 ? `الفرق ${num(r2 - r1)} ✓` : `الفرق ${num(r2 - r1)}`, r2 - r1 <= 1)}</div>`;
}
function reportHTML(res, applied, title) {
  const warn = res.assignments.filter(a => a.warn && res.changes.some(c => c.to === a.staffId && c.sessionId === a.sessionId)).length;
  const repl = res.changes.filter(c => c.from && c.to).length;
  return `<h2>${esc(title || (applied ? 'تم تحديث التوزيع' : 'معاينة التوزيع'))}</h2>
    <div class="stats compact" style="margin-top:16px"><div class="stat"><small>تغييرات</small><strong>${num(res.changes.length)}</strong></div><div class="stat"><small>استبدالات</small><strong>${num(repl)}</strong></div><div class="stat${res.unfilled.length ? ' alert' : ''}"><small>أماكن بدون مراقب</small><strong>${num(res.unfilled.length)}</strong></div><div class="stat${warn ? ' alert' : ''}"><small>استثناءات الفاصل</small><strong>${num(warn)}</strong></div></div>
    ${roleSpread(res.assignments)}
    ${res.unfilled.length ? `<div class="order-note">لا يوجد عدد كافٍ من المتاحين لبعض الفترات. زِد «أقصى عدد لجان في اليوم» أو «أقصى فاصل» من الإعدادات، أو أضف أعضاء، ثم أعد التوزيع.</div>` : ''}
    ${warn ? `<p class="muted" style="margin-top:8px">«استثناء الفاصل»: لم يوجد بديل إلا بفاصل أطول من المسموح، وتم تمييزه في الجدول للمراجعة.</p>` : ''}
    ${res.changes.length ? `<ul class="change-list">${res.changes.slice(0, 300).map(changeLine).join('')}</ul>${res.changes.length > 300 ? `<p class="muted">و${num(res.changes.length - 300)} تغييرًا آخر…</p>` : ''}` : '<p class="muted" style="margin-top:12px">لا توجد تغييرات.</p>'}
    <div class="row-actions" style="margin-top:20px">${applied ? '<button class="btn" data-act="close">تم</button>' : '<button class="btn" data-act="applyPreview">اعتماد وحفظ</button><button class="btn outline" data-act="close">إلغاء</button>'}</div>`;
}
// Called after any change to availability (approved request, accident, teaching block, deactivation):
// only the affected future slots are refilled; everything else stays as it is.
async function reconcile(title) {
  // Any change (approved excuse, accident, teaching block, edits) re-distributes from today AND re-balances,
  // so hours stay equal for everyone (gap of an hour or two at most) and head / reserve counts stay equal.
  const res = Sched.run(adm, { mode: 'fill', fromDate: todayISO(), relax: relax(), balance: true });
  if (!res.changes.length) { if (title) toast('لا توجد لجان قادمة متأثرة.', 'success'); return; }
  adm.assignments = res.assignments; cache = null;
  if (await save()) { refreshAdmin(); openDialog(reportHTML(res, true, title), { label: 'نتيجة التوزيع' }); }
}
function distFormHTML() {
  const appr = adm.requests.filter(r => r.status === 'approved');
  const pend = adm.requests.filter(r => r.status === 'pending');
  return `<h2>التوزيع التلقائي</h2>
  ${pend.length ? `<div class="alert-bar" style="margin:12px 0">${ic('alert')}<span>يوجد ${num(pend.length)} طلب لم يُبت فيه بعد. التوزيع يراعي الطلبات المعتمدة فقط — يُفضّل الموافقة أو الرفض أولًا.</span><button class="btn sm" data-act="tab" data-id="requests">فتح الطلبات</button></div>` : ''}
  <div class="dist-rules"><div><b>${num(appr.length)}</b><span>عذر معتمد بالأيام والمواعيد</span></div><div><b>${num(adm.busy.length)}</b><span>محاضرة / سكشن / انشغال</span></div><div><b>${num(adm.settings.maxPerDay)}</b><span>أقصى لجان في اليوم</span></div><div><b>${num(adm.settings.maxGap)}</b><span>دقيقة أقصى فاصل</span></div></div>
  <p class="muted" style="margin:10px 0 16px">يتم التوزيع بعد تطبيق كل الأعذار المعتمدة والانشغالات، مع مراعاة أستاذ المادة وعدم التعارض، و<b>مساواة عدد مرات رئاسة اللجنة الفرعية والاحتياطي بين الجميع</b> (فرق لجنة واحدة على الأكثر)، ثم مساواة الساعات.</p>
  <form class="form-grid" data-form="dist">
    <label class="field wide"><span>نوع التوزيع</span><select name="mode"><option value="balance">ملء الفراغات + موازنة الرئاسة والاحتياطي والساعات (موصى به)</option><option value="fill">ملء الفراغات واستبدال غير المتاحين فقط (بدون تغيير الباقي)</option><option value="all">إعادة توزيع كاملة (عدا التكليفات المثبّتة 🔒)</option></select></label>
    <label class="field"><span>من تاريخ</span><input type="date" name="from" value="${esc(todayISO())}" required></label>
    <label class="field"><span>إلى تاريخ (اختياري)</span><input type="date" name="to" value=""></label>
    <small class="muted wide">التوزيع يتم داخل الفترة فقط. ما قبلها وما بعدها لا يتغير، لكنه يُحسب في العدالة.</small>
    <button class="btn block wide">${ic('bolt')} معاينة النتيجة</button></form>`;
}

// ---------- Login ----------
function loginHTML() {
  const s = ui.setup;
  if (s?.needed) return `<div class="login-page"><div class="login-card setup-redirect"><div class="brand-text big">${brandHTML(true)}</div><h1>إنشاء حساب العميد</h1><p>أول حساب له كل الصلاحيات، ويمكنه إضافة مسؤولي الامتحانات لاحقًا. الحساب بيتعمل من صفحة الإنشاء المخصصة.</p>
    <a class="btn block" href="/signup">${ic('user')} فتح صفحة إنشاء الحساب</a>
    <a class="back-link" href="/guide">${ic('book')} دليل التشغيل</a>
    <a class="back-link" href="#home">← الرجوع للجدول</a></div></div>`;
  return `<div class="login-page"><form class="login-card" data-form="login" novalidate><div class="brand-text big">${brandHTML(true)}</div><h1>دخول الإدارة</h1><p>للعميد ومسؤولي شؤون الامتحانات.</p>
    <label class="field"><span>اسم المستخدم</span><input name="username" required dir="ltr" autocomplete="username"></label>
    <label class="field"><span>كلمة المرور</span><input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn block">دخول</button><a class="back-link" href="/guide">${ic('book')} دليل التشغيل</a><a class="back-link" href="#home">← الرجوع للجدول</a></form></div>`;
}

// ---------- Layout ----------
const TABS = [['overview', 'نظرة عامة', 'dashboard'], ['build', 'إنشاء الجدول', 'bolt'], ['schedule', 'الجدول والتوزيع', 'calendar'], ['issues', 'المشاكل والأخطاء', 'alert'], ['requests', 'الأعذار والطلبات', 'bell'], ['busy', 'التدريس والانشغالات', 'clock'], ['staff', 'أعضاء الهيئة', 'users'], ['subjects', 'المواد', 'book'], ['codes', 'أكواد الدخول', 'lock'], ['stats', 'الإحصائيات', 'chart'], ['fairness', 'التكافؤ والتقارير', 'scale'], ['rooms', 'اللجان والقاعات', 'door'], ['rules', 'قواعد التوزيع', 'sliders'], ['settings', 'الإعدادات', 'shield']];
function adminHTML() {
  const t = TABS.find(x => x[0] === ui.tab) || TABS[0];
  const S = site();
  return `<div class="admin"><aside class="admin-side"><div class="admin-brand">${S.logo ? `<img class="side-logo" src="${esc(S.logo)}" alt="">` : ''}<span class="ab-names"><b>${esc(S.adminBrand)}</b><small>شؤون الامتحانات</small></span></div>
    <nav class="admin-tabs" aria-label="أقسام الإدارة">${TABS.map(([id, label, icon]) => `<a href="${id === 'overview' ? '#admin' : '#admin/' + id}" class="tab" data-act="tab" data-id="${id}" ${ui.tab === id ? 'aria-current="page"' : ''}>${ic(icon)}${label}${id === 'requests' ? `<span class="badge-count" data-badge="req" ${pending() ? '' : 'hidden'}>${num(pending())}</span>` : ''}${id === 'issues' ? `<span class="badge-count bad" data-badge="iss" ${issueCount() ? '' : 'hidden'}>${num(issueCount())}</span>` : ''}</a>`).join('')}</nav>
    <div class="admin-foot"><small class="muted-light">${esc(ui.user?.name || '')} · ${ui.user?.role === 'dean' ? 'العميد' : 'مسؤول الامتحانات'}</small><a class="btn sm" href="#home">عرض الجدول العام</a><a class="btn sm" href="/guide">دليل التشغيل</a><button class="btn sm" data-act="logout">تسجيل الخروج</button></div></aside>
    <main class="admin-main" id="main" tabindex="-1"><div class="admin-top"><div class="at-title"><h1>${t[1]}</h1><small class="muted">${esc(adm.settings.title)}${adm.settings.examRound ? ` · <b class="round-inline">${esc(adm.settings.examRound)}</b>` : ''}${adm.updatedBy ? ` · آخر تعديل: ${esc(adm.updatedBy)} ${esc(fmtStamp(adm.updatedAt))}` : ''}</small>
      <div class="gsearch" role="search">${searchBox('gsearch', '', 'gsearch', 'ابحث عن أي عضو بالاسم أو الكود…', 'autocomplete="off"')}<div class="gresults" id="gresults"></div></div></div>
    <div class="admin-actions">${ui.tab !== 'overview' ? `<button type="button" class="back-link" data-act="goBack">${ic('arrow')} رجوع</button>` : ''}<a class="btn outline sm admin-logout-mobile" href="#home">الجدول</a><button class="btn outline sm admin-logout-mobile" data-act="logout">خروج</button></div></div>
    <div id="admin-content">${adminContent()}</div></main></div>`;
}
function adminContent() {
  switch (ui.tab) {
    case 'schedule': return scheduleTab();
    case 'build': return buildTab();
    case 'issues': return issuesTab();
    case 'requests': return requestsTab();
    case 'busy': return busyTab();
    case 'staff': return staffTab();
    case 'codes': return codesTab();
    case 'fairness': return fairnessTab();
    case 'stats': return statsTab();
    case 'rooms': return roomsTab();
    case 'settings': return settingsTab();
    case 'rules': return rulesTab();
    default: return overviewTab();
  }
}
function refreshAdmin() { if (view === 'admin' && ui.authed && $('#admin-content')) { patch($('#admin-content'), adminContent()); updateBadges(); } }
// Zero counts show as a clear dash (an Arabic zero «٠» looks like a stray dot at display size).
const stat = (label, value, alert) => { const zero = value === num(0) || value === '0' || value === 0; return `<div class="stat${alert ? ' alert' : ''}${zero ? ' is-zero' : ''}"><small>${label}</small><strong>${zero ? '—' : value}</strong></div>`; };

// ---------- Overview ----------
function fairSummary() {
  const L = idx().loads;
  const list = adm.staff.filter(eligible).map(p => L.get(p.id) || { min: 0, count: 0 });
  if (!list.length) return { n: 0, min: 0, max: 0, avg: 0, cmin: 0, cmax: 0 };
  const m = list.map(x => x.min), c = list.map(x => x.count);
  return { n: list.length, min: Math.min(...m), max: Math.max(...m), avg: m.reduce((a, b) => a + b, 0) / m.length, cmin: Math.min(...c), cmax: Math.max(...c) };
}
function overviewTab() {
  const X = idx();
  const unf = [...X.unfilled.values()].reduce((a, b) => a + b, 0);
  const warnDays = new Set(X.issues.filter(i => i.type === 'rule').map(i => i.staffId + '|' + X.sessions.get(i.sessionId)?.date)).size;
  const f = fairSummary();
  const d = [...new Set(adm.sessions.map(s => s.date))].sort();
  const next = d.find(x => x >= todayISO()) || d[d.length - 1];
  const nextList = adm.sessions.filter(s => s.date === next).sort(byTime);
  const reqs = adm.requests.filter(r => r.status === 'pending').slice(0, 5);
  const errs = issueCount();
  return `<div class="guide-strip">${ic('book')}<span class="grow"><b>أول مرة على النظام؟</b> <small class="muted">دليل من ست خطوات: البيانات ← الجدولة ← التوزيع ← الاعتماد والنشر.</small></span><a class="btn outline sm" href="/guide">افتح دليل التشغيل</a></div>
  <div class="stats">${stat('امتحانات', num(adm.sessions.length))}${stat('مشاركون في المراقبة', num(f.n))}${stat('طلبات قيد المراجعة', num(pending()), pending() > 0)}${stat('أماكن بدون مراقب', num(unf), unf > 0)}</div>
  ${errs ? `<div class="alert-bar">${ic('alert')}<span>يوجد ${num(errs)} خطأ في الجدول القادم يحتاج إصلاح.</span><button class="btn sm" data-act="tab" data-id="issues">عرض المشاكل والأخطاء</button></div>` : ''}
  <div class="cols"><section class="panel"><div class="panel-head"><h2>التكافؤ الحالي</h2><button class="btn outline sm" data-act="tab" data-id="fairness">التفاصيل</button></div>
    <div class="fair-range"><div><small>أقل</small><b>${hours(f.min)} س</b></div><div><small>المتوسط</small><b>${hours(f.avg)} س</b></div><div><small>أعلى</small><b>${hours(f.max)} س</b></div></div>
    <p class="${f.max - f.min <= 120 ? 'ok-text' : 'low'}" style="margin-top:10px;font-weight:700">${f.max - f.min <= 120 ? `✓ الفرق في الساعات ${hours(f.max - f.min)} ساعة فقط` : `الفرق في الساعات ${hours(f.max - f.min)} ساعة — استخدم «موازنة من اليوم»`}</p>
    <p class="muted">عدد اللجان للفرد: من ${num(f.cmin)} إلى ${num(f.cmax)} · ${num(warnDays)} حالة تحتاج مراجعة (فاصل/حد يومي/تعارض).</p>
    <div class="row-actions" style="margin-top:14px"><button class="btn sm" data-act="distForm">${ic('bolt')} توزيع تلقائي</button></div></section>
  <section class="panel"><div class="panel-head"><h2>طلبات تنتظر الموافقة</h2><button class="btn outline sm" data-act="tab" data-id="requests">كل الطلبات</button></div>${reqs.length ? reqs.map(r => `<div class="line-item"><div class="grow"><strong>${esc(staffName(r.staffId))}</strong> — ${esc(kindLabel(r.kind))}<br><small class="muted">${esc(periodText(r))}</small></div><button class="btn sm" data-act="approve" data-id="${esc(r.id)}">موافقة</button></div>`).join('') : '<p class="muted">لا توجد طلبات جديدة.</p>'}</section></div>
  <section class="panel"><div class="panel-head"><h2>${next ? esc(fmtDay(next)) : 'لا توجد امتحانات'}</h2>${next ? `<button class="btn outline sm" data-act="openDay" data-id="${esc(next)}">فتح اليوم</button>` : ''}</div>
    ${nextList.map(s => `<div class="line-item"><span class="nowrap">${esc(timeRange(s))}</span><span class="grow"><b>${esc(s.subject)}</b> <small class="muted">${esc(s.grade)}</small></span>${X.unfilled.get(s.id) ? `<span class="pill s-bad">${num(X.unfilled.get(s.id))} ناقص</span>` : '<span class="pill s-ok">مكتمل</span>'}</div>`).join('')}</section>`;
}

// ---------- Schedule ----------
function slotRows(s) {
  const X = idx();
  const list = adm.assignments.filter(a => a.sessionId === s.id);
  const used = new Set();
  const take = (role, room) => { const a = list.find(x => !used.has(x.id) && x.role === role && (role !== 'proctor' || x.room === room)); if (a) used.add(a.id); return a; };
  const row = (role, room, a) => {
    if (!a) return `<li class="slot empty"><span class="slot-role">${ROLE_SHORT[role]}</span><span class="grow muted">مكان فارغ</span><button class="btn sm" data-act="pick" data-session="${esc(s.id)}" data-role="${role}" data-room="${esc(room || '')}">${ic('plus')} اختيار</button></li>`;
    const p = X.staff.get(a.staffId); const r = X.byAssign.get(a.id) || [];
    const hard = hardOf(r).length;
    return `<li class="slot${hard ? ' bad' : r.length || a.warn ? ' warn' : ''}"><span class="slot-role">${ROLE_SHORT[role]}</span><span class="grow"><b class="${has(p?.name, ui.schedTerm) ? 'hit' : ''}">${p ? nameBtn(p.id, p.name) : 'عضو محذوف'}</b>${a.cls ? ` <span class="pill gold">فصل ${num(a.cls)}</span>` : ''} <small class="muted">${esc(p?.title || '')}</small>${r.length ? `<br><small class="${hard ? 'low' : 'warn-text'}">${r.map(x => esc(REASON[x] || x)).join('، ')}</small>` : ''}</span>
      <span class="slot-actions"><button class="icon-btn sm" data-act="lock" data-id="${esc(a.id)}" aria-label="${a.locked ? 'إلغاء التثبيت' : 'تثبيت'}" title="${a.locked ? 'مثبّت: لا يتغير في إعادة التوزيع' : 'تثبيت'}" aria-pressed="${!!a.locked}">${ic(a.locked ? 'lock' : 'unlock')}</button><button class="icon-btn sm" data-act="pick" data-session="${esc(s.id)}" data-role="${role}" data-room="${esc(room || '')}" data-replace="${esc(a.id)}" aria-label="استبدال" title="استبدال">${ic('swap')}</button><button class="icon-btn sm" data-act="unassign" data-id="${esc(a.id)}" aria-label="إزالة" title="إزالة">${ic('trash')}</button></span></li>`;
  };
  const heads = Array.from({ length: Number(s.heads) || 0 }, () => row('head', null, take('head', null))).join('');
  const rooms = (s.rooms || []).map(r => `<li class="slot-group">${ic('door')} ${esc(r.name)}${roomClassesText(r) ? ` <small class="cls-range">${esc(roomClassesText(r))}</small>` : ''}</li>` + Array.from({ length: Number(r.proctors) || 0 }, () => row('proctor', r.name, take('proctor', r.name))).join('')).join('');
  const res = Array.from({ length: Number(s.reserves) || 0 }, () => row('reserve', null, take('reserve', null))).join('');
  const extra = list.filter(a => !used.has(a.id)).map(a => `<li class="slot bad"><span class="slot-role">!</span><span class="grow"><b>${esc(staffName(a.staffId))}</b> <small class="low">تكليف زائد (${ROLE[a.role]}${a.room ? ' · ' + esc(a.room) : ''})</small></span><button class="icon-btn sm" data-act="unassign" data-id="${esc(a.id)}" aria-label="إزالة">${ic('trash')}</button></li>`).join('');
  return `<ul class="slots">${heads ? `<li class="slot-group">رئيس اللجنة</li>${heads}` : ''}${rooms}${res ? `<li class="slot-group">احتياطي</li>${res}` : ''}${extra}</ul>`;
}
function adminSessionCard(s) {
  const X = idx(); const prof = X.staff.get(s.professorId);
  const miss = X.unfilled.get(s.id) || 0;
  return `<article class="session-card admin-card" id="s-${esc(s.id)}"><header class="session-head"><div class="session-time">${ic('clock')}<b>${esc(timeRange(s))}</b></div><div class="grow"><h3>${esc(s.subject)}</h3><small>${esc(s.grade)}${prof ? ' · ' + esc(prof.name) : ''}${s.place ? ' · ' + esc(s.place) : ''}</small></div>
    ${miss ? `<span class="pill s-bad">${num(miss)} ناقص</span>` : '<span class="pill s-ok">مكتمل</span>'}<div class="row-actions"><button class="icon-btn sm" data-act="sessionForm" data-id="${esc(s.id)}" aria-label="تعديل">${ic('edit')}</button><button class="icon-btn sm" data-act="delSession" data-id="${esc(s.id)}" aria-label="حذف">${ic('trash')}</button></div></header>
    <div class="session-body">${slotRows(s)}</div></article>`;
}
function scheduleTab() {
  const d = [...new Set(adm.sessions.map(s => s.date))].sort();
  if (ui.aday !== 'all' && !d.includes(ui.aday)) ui.aday = d.find(x => x >= todayISO()) || d[0] || null;
  if (!ui.aview) ui.aview = 'edit';
  const all = ui.aday === 'all';
  const X = idx();
  const unf = x => adm.sessions.filter(s => s.date === x).reduce((t, s) => t + (X.unfilled.get(s.id) || 0), 0);
  const list = all ? adm.sessions : adm.sessions.filter(s => s.date === ui.aday);
  const miss = list.reduce((t, s) => t + (X.unfilled.get(s.id) || 0), 0);
  const people = new Set(adm.assignments.filter(a => list.some(s => s.id === a.sessionId)).map(a => a.staffId)).size;
  const view = (id, icon, label) => `<button type="button" data-act="aview" data-id="${id}" aria-pressed="${ui.aview === id}">${ic(icon)} ${label}</button>`;
  return `<section class="panel sched-head">
    <div class="sh-top"><div class="sh-title"><h2>${all ? 'الجدول كامل' : esc(fmtDay(ui.aday || ''))}</h2>
        <p class="muted">${num(list.length)} امتحان، ${num(people)} مراقب مكلّف${all ? `، ${num(d.length)} يوم` : ''}${miss ? `، <span class="bad-text">${num(miss)} مكان فاضي</span>` : ''}</p></div>
      <div class="sh-actions"><button class="btn" data-act="wgo" data-id="1">${ic('bolt')} توزيع المراقبين</button>
        <button class="btn outline" data-act="sessionForm">${ic('plus')} امتحان جديد</button>
        <button class="btn outline" data-act="printAdminDay">${ic('print')} ${all ? 'طباعة الكل' : 'طباعة اليوم'}</button>
        <button class="btn outline" data-act="exportMatrix">${ic('download')} Excel</button>
        <details class="more-menu"><summary class="btn outline" aria-label="المزيد">⋯</summary><div class="mm-panel"><button type="button" data-act="distForm">${ic('swap')} توزيع سريع</button><button type="button" data-act="schedImport">${ic('upload')} استيراد جدول من Excel</button></div></details></div></div>
    <div class="day-tabs" role="tablist" aria-label="الأيام"><button type="button" class="dt all" role="tab" aria-selected="${all}" data-act="openDay" data-id="all"><b>كل الأيام</b><small>${num(adm.sessions.length)} امتحان</small></button>
      ${d.map(x => { const n = unf(x); const c = adm.sessions.filter(s => s.date === x).length; return `<button type="button" class="dt${x === todayISO() ? ' today' : ''}${n ? ' has-bad' : ''}" role="tab" aria-selected="${x === ui.aday}" data-act="openDay" data-id="${esc(x)}"><b>${esc(fmtDayShort(x))}</b><small>${n ? `${num(n)} فاضي` : `${num(c)} امتحان`}</small></button>`; }).join('')}</div>
    <div class="sh-tools">${searchBox('schedSearch', ui.schedTerm, 'schedsearch', 'ابحث باسم المراقب أو المادة في كل الأيام…')}
      <div class="seg" role="group" aria-label="طريقة العرض">${view('grid', 'grid', 'الجدول كامل')}${view('sheet', 'list', 'كشف')}${view('edit', 'edit', 'تحرير')}</div></div>
    ${miss ? `<div class="order-note" style="margin-top:12px">${num(miss)} مكان من غير مراقب${all ? '' : ' في اليوم ده'}. افتح «توزيع المراقبين» أو اختار يدوي من «تحرير».</div>` : ''}</section>
    <div id="sched-list">${schedListHTML()}</div>`;
}
/* The whole timetable at a glance: grades × days, each cell = exam, time, rooms, chair, gaps. */
function schedGridHTML(list) {
  const X = idx();
  const days = [...new Set(list.map(s => s.date))].sort();
  const grades = [...new Set(list.map(s => s.grade).filter(Boolean))].sort(gradeCmp);
  if (!days.length) return '<div class="empty"><strong>لا توجد امتحانات</strong></div>';
  const cell = (g, d) => {
    // one exam may be split into several rows (one per hall): show it once
    const groups = new Map();
    list.filter(s => s.grade === g && s.date === d).sort(byTime).forEach(s => { const k = norm(s.subject) + '|' + s.start; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); });
    return [...groups.values()].map(ss => {
      const s = ss[0]; const ids = new Set(ss.map(x => x.id));
      const asg = adm.assignments.filter(a => ids.has(a.sessionId));
      const heads = asg.filter(a => a.role === 'head').map(a => staffName(a.staffId).split(' ').slice(0, 2).join(' '));
      const n = asg.filter(a => a.role !== 'reserve').length; const miss = ss.reduce((t, x) => t + (X.unfilled.get(x.id) || 0), 0);
      const rooms = [...new Set(ss.flatMap(x => (x.rooms || []).map(r => r.name)))];
      const type = typeof subjectTypeOf === 'function' ? subjectTypeOf(s) : 'major';
      return `<button type="button" class="sg-cell ${type}${miss ? ' bad' : ''}" data-act="openDay" data-id="${esc(d)}" title="${esc(heads.length ? 'رؤساء اللجان: ' + heads.join('، ') : 'افتح اليوم')}"><b>${esc(s.subject)}</b><span class="sg-time">${esc(fmtTime(s.start))} – ${esc(fmtTime(ss.reduce((m, x) => toMin(x.end) > toMin(m) ? x.end : m, s.end)))}</span><span class="sg-meta">${ic('door')} ${esc(rooms.join('، ') || '—')}</span><span class="sg-meta">${ic('users')} ${num(n)} مراقب${heads.length ? ` — ${num(heads.length)} رئيس` : ''}</span>${miss ? `<em>${num(miss)} فاضي</em>` : ''}</button>`;
    }).join('');
  };
  return `<section class="panel sg-panel"><div class="sg-legend"><span><i class="lg major"></i> تخصص</span><span><i class="lg general"></i> ثقافي / عام</span><span><i class="lg bad"></i> فيه مكان فاضي</span><span class="muted">اضغط على أي امتحان لفتح يومه</span></div>
    <div class="sg-wrap"><table class="sg-table"><thead><tr><th class="sg-g">الفرقة</th>${days.map(d => `<th><button type="button" data-act="openDay" data-id="${esc(d)}">${esc(fmtDayShort(d))}</button></th>`).join('')}</tr></thead>
    <tbody>${grades.map(g => `<tr><th class="sg-g">${esc(g)}</th>${days.map(d => `<td>${cell(g, d)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
}
function schedListHTML() {
  const term = ui.schedTerm.trim();
  if (!term) {
    const list = (ui.aday === 'all' ? adm.sessions : adm.sessions.filter(s => s.date === ui.aday)).slice().sort(byTime);
    if (!list.length) return '<div class="empty"><strong>لا توجد امتحانات</strong>أضف امتحانًا جديدًا.</div>';
    if (ui.aview === 'grid') return schedGridHTML(list);
    if (ui.aday === 'all') { const ds = [...new Set(list.map(s => s.date))]; return ds.map(d => `<h3 class="day-title">${ic('calendar')} ${esc(fmtDay(d))} <small class="muted">${num(list.filter(s => s.date === d).length)} امتحان</small></h3>${ui.aview === 'sheet' ? `<section class="panel">${daySheetHTML(admSessions(list.filter(s => s.date === d)), admList, { nameHTML: a => nameBtn(a.staffId, a.name) })}</section>` : `<div class="session-list admin-list">${list.filter(s => s.date === d).map(adminSessionCard).join('')}</div>`}`).join(''); }
    return ui.aview === 'sheet' ? `<section class="panel">${daySheetHTML(admSessions(list), admList, { nameHTML: a => nameBtn(a.staffId, a.name) })}</section>` : `<div class="session-list admin-list">${list.map(adminSessionCard).join('')}</div>`;
  }
  const X = idx();
  const ids = new Set(adm.staff.filter(p => has(p.name, term) || p.code === term).map(p => p.id));
  const list = adm.sessions.filter(s => [s.subject, s.grade, s.place, X.staff.get(s.professorId)?.name].some(v => has(v, term)) || adm.assignments.some(a => a.sessionId === s.id && ids.has(a.staffId))).sort(byTime);
  if (!list.length) return `<div class="empty"><strong>لا توجد نتائج لـ «${esc(term)}»</strong></div>`;
  const ds = [...new Set(list.map(s => s.date))];
  return `<div class="search-note">${ic('search')}<span>«${esc(term)}» في ${num(list.length)} امتحان على ${num(ds.length)} يوم</span>${ids.size === 1 ? `<button class="btn outline sm" data-act="person" data-id="${esc([...ids][0])}">ملف العضو</button>` : ''}<button class="btn outline sm" data-act="clearSched">مسح البحث</button></div>` +
    ds.map(d => `<h3 class="day-title">${ic('calendar')} ${esc(fmtDay(d))}</h3>${ui.aview === 'sheet' ? `<section class="panel">${daySheetHTML(admSessions(list.filter(s => s.date === d)), admList, { nameHTML: a => nameBtn(a.staffId, a.name), term })}</section>` : `<div class="session-list admin-list">${list.filter(s => s.date === d).map(adminSessionCard).join('')}</div>`}`).join('');
}
const admList = s => adm.assignments.filter(a => a.sessionId === s.id).map(a => ({ ...a, name: staffName(a.staffId) }));
const admSessions = list => list.map(s => ({ ...s, professor: idx().staff.get(s.professorId)?.name || '' }));
function pickerHTML(sessionId, role, room, replace, term = '') {
  const s = idx().sessions.get(sessionId);
  const list = Sched.candidates(adm, sessionId, role, replace || null).filter(c => !term || has(idx().staff.get(c.id)?.name, term) || idx().staff.get(c.id)?.code === term.trim());
  const rows = list.slice(0, 120).map(c => {
    const p = idx().staff.get(c.id); const hard = hardOf(c.reasons).length;
    return `<button type="button" class="cand${hard ? ' blocked' : c.reasons.length ? ' soft' : ''}" ${hard ? 'disabled' : ''} data-act="choose" data-id="${esc(c.id)}"><span class="grow"><b>${esc(p.name)}</b> <small class="muted">${esc(p.title)}</small>${c.reasons.length ? `<br><small>${c.reasons.map(r => esc(REASON[r] || r)).join('، ')}</small>` : ''}</span><small class="nowrap">${hours(c.load.min)} س · ${num(c.load.count)} لجنة</small></button>`;
  }).join('');
  return `<h2>${replace ? 'استبدال' : 'اختيار'} ${ROLE[role]}</h2><p class="muted" style="margin:6px 0 14px">${esc(s.subject)} · ${esc(fmtDay(s.date))} · ${esc(timeRange(s))}${room ? ' · ' + esc(room) : ''}</p>
    <input class="input" type="search" placeholder="ابحث بالاسم…" value="${esc(term)}" data-input="pickSearch" data-key="picksearch" data-session="${esc(sessionId)}" data-role="${role}" data-room="${esc(room || '')}" data-replace="${esc(replace || '')}">
    <p class="muted" style="margin:10px 0"><small>المتاحون أولًا مرتبين بالأقل حملًا. الاختيار اليدوي يتم تثبيته 🔒.</small></p>
    <div class="cand-list" id="cand-list">${rows || '<p class="muted">لا يوجد.</p>'}</div>`;
}
let pickCtx = null;
function sessionFormHTML(s, err = '') {
  const v = s || { id: '', date: ui.aday || todayISO(), start: '09:00', end: '10:00', grade: '', subject: '', professorId: '', place: '', heads: 1, reserves: 2, rooms: [{ name: adm.rooms[0]?.name || '', proctors: adm.rooms[0]?.proctors || 2 }] };
  const doctors = [...adm.staff].sort((a, b) => (a.category === 'doctor' ? 0 : 1) - (b.category === 'doctor' ? 0 : 1) || a.name.localeCompare(b.name, 'ar'));
  return `<h2>${s?.id ? 'تعديل امتحان' : 'امتحان جديد'}</h2>${err ? `<div class="order-note" style="margin-top:10px">${esc(err)}</div>` : ''}
  <form class="stack-form" data-form="session" data-id="${esc(v.id)}" style="margin-top:16px">
    <fieldset class="fs"><legend>${ic('calendar')} الموعد</legend><div class="form-grid three">
      <label class="field"><span>التاريخ</span><input type="date" name="date" value="${esc(v.date)}" required></label>
      <label class="field"><span>من</span><input type="time" name="start" value="${esc(v.start)}" required></label>
      <label class="field"><span>إلى</span><input type="time" name="end" value="${esc(v.end)}" required></label>
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('book')} المادة</legend><div class="form-grid">
      ${(adm.subjects || []).length ? `<label class="field wide"><span>اختر من قائمة المواد</span><select data-change="pickSubject"><option value="">— اختر مادة لملء البيانات تلقائيًا —</option>${[...adm.subjects].sort((a, b) => gradeCmp(a.grade, b.grade) || a.name.localeCompare(b.name, 'ar')).map(x => `<option value="${esc(x.id)}" ${x.id === v.subjectId ? 'selected' : ''}>${esc(x.name)}${x.grade ? ' — ' + esc(x.grade) : ''}</option>`).join('')}</select><small>أو اكتب البيانات يدويًا. <a href="#admin/subjects">إدارة المواد</a></small></label>` : ''}
      <input type="hidden" name="subjectId" value="${esc(v.subjectId || '')}">
      <label class="field wide"><span>اسم المادة</span><input name="subject" value="${esc(v.subject)}" required maxlength="200"></label>
      ${typeof gradePickerHTML === 'function' ? gradePickerHTML(v.grade || '') : `<label class="field"><span>الفرقة / الشعبة</span><input name="grade" value="${esc(v.grade)}" list="grades-dl"></label>`}
      <label class="field"><span>أستاذ المادة</span><select name="professorId"><option value="">—</option>${doctors.map(p => `<option value="${esc(p.id)}" ${p.id === v.professorId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label class="field wide"><span>مكان الامتحان (وصف عام)</span><input name="place" value="${esc(v.place)}"></label>
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('users')} التكليفات المطلوبة</legend><div class="form-grid">
      <label class="field"><span>رؤساء لجان فرعية</span><input type="number" name="heads" min="0" max="20" value="${Number(v.heads)}"><small>من المدرسين المساعدين فقط</small></label>
      <label class="field"><span>احتياطي</span><input type="number" name="reserves" min="0" max="50" value="${Number(v.reserves)}"></label>
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('door')} القاعات وعدد المراقبين والفصول</legend><small class="muted">لكل قاعة: الاسم، عدد المراقبين، وأرقام الفصول داخلها (اختياري) — يتم توزيع المراقبين على الفصول بالتساوي.</small>
      <div class="room-rows">${(v.rooms.length ? v.rooms : [{ name: '', proctors: 1 }]).map((r, i) => `<div class="inline-form"><input class="input" name="room_${i}" value="${esc(r.name)}" list="rooms-dl" placeholder="اسم القاعة"><input class="input num-input" type="number" min="0" max="200" name="cnt_${i}" value="${Number(r.proctors)}" aria-label="عدد المراقبين" title="عدد المراقبين"><input class="input cls-input" name="cls_${i}" value="${esc(classesInput(r.classes))}" placeholder="الفصول: 1-9" aria-label="أرقام الفصول" title="أرقام الفصول مثل 1-9 أو 1,2,5"><button type="button" class="icon-btn" data-act="roomRowDel" data-i="${i}" aria-label="حذف القاعة">${ic('trash')}</button></div>`).join('')}</div>
      <button type="button" class="btn outline sm" data-act="roomRowAdd">${ic('plus')} إضافة قاعة</button></fieldset>
    <datalist id="rooms-dl">${adm.rooms.map(r => `<option value="${esc(r.name)}">`).join('')}</datalist><datalist id="grades-dl">${[...new Set(adm.sessions.map(x => x.grade))].sort(gradeCmp).map(g => `<option value="${esc(g)}">`).join('')}</datalist>
    <button class="btn block">${ic('check')} حفظ</button></form>`;
}
// "1-9, 12" <-> [1..9, 12]
function parseClasses(t) {
  const out = new Set();
  String(t || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).split(/[,،\s]+/).forEach(part => {
    const m = part.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (m) { const a = +m[1], b = +m[2]; for (let i = Math.min(a, b); i <= Math.max(a, b) && i - Math.min(a, b) < 100; i++) out.add(i); }
    else if (/^\d+$/.test(part)) out.add(+part);
  });
  return [...out].filter(n => n > 0 && n < 1000).sort((a, b) => a - b);
}
function classesInput(list) {
  const n = [...new Set((list || []).map(Number))].sort((a, b) => a - b); const out = [];
  for (let i = 0; i < n.length; i++) { let j = i; while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++; out.push(j > i ? `${n[i]}-${n[j]}` : `${n[i]}`); i = j; }
  return out.join(', ');
}
function readSessionForm(form) {
  const d = Object.fromEntries(new FormData(form));
  const rooms = [];
  for (let i = 0; `room_${i}` in d; i++) { const name = String(d[`room_${i}`]).trim(); if (name) rooms.push({ name, proctors: Math.max(0, Math.min(200, parseInt(d[`cnt_${i}`], 10) || 0)), classes: parseClasses(d[`cls_${i}`]) }); }
  return { id: form.dataset.id || uid('x'), date: d.date, start: d.start, end: d.end, grade: String(d.grade || '').trim(), subject: String(d.subject || '').trim(), subjectId: String(d.subjectId || ''), professorId: d.professorId || '', place: String(d.place || '').trim(), heads: Math.max(0, parseInt(d.heads, 10) || 0), reserves: Math.max(0, parseInt(d.reserves, 10) || 0), rooms };
}

// ---------- Issues & errors ----------
/* Everything wrong with the schedule, grouped by severity:
   error = must be fixed (empty slot, overlap, absence, wrong role…), warn = rule bent (long gap, daily limit…), info = data hints. */
const dayOf = (staffId, date) => adm.assignments.filter(a => a.staffId === staffId).map(a => ({ a, s: idx().sessions.get(a.sessionId) })).filter(x => x.s && x.s.date === date).sort((x, y) => byTime(x.s, y.s));
const slotLabel = a => `${ROLE[a.role]}${a.room ? ' — ' + a.room : ''}`;
const sessLine = (s, a) => `<b>${esc(fmtTime(s.start))} – ${esc(fmtTime(s.end))}</b> · ${esc(s.subject)} <small class="muted">(${esc(s.grade)})</small>${a ? ` · <span class="pill">${esc(slotLabel(a))}</span>` : ''}`;
const replaceBtn = a => `<button class="btn sm" data-act="pick" data-session="${esc(a.sessionId)}" data-role="${a.role}" data-room="${esc(a.room || '')}" data-replace="${esc(a.id)}">${ic('swap')} استبدال هنا</button>`;
/* Plain-language explanation for every rule: what is wrong, and how to fix it. */
const EXPLAIN = {
  unfilled: ['اللجنة فيها أماكن مطلوبة ولم يُكلَّف بها أحد، أي أن قاعة ستبدأ الامتحان بعدد مراقبين أقل من المطلوب.', 'اضغط «ملء تلقائي» ليختار النظام الأقل حملًا من المتاحين، أو افتح اليوم واختر يدويًا. إن لم يوجد متاحون: زِد «أقصى عدد لجان في اليوم» أو «أقصى فاصل» من الإعدادات أو أضف أعضاء.'],
  overlap: ['نفس العضو مكلف بلجنتين في وقت متداخل، ومستحيل أن يكون في مكانين في نفس اللحظة.', 'استبدل العضو في إحدى اللجنتين (الزر بجانب كل لجنة)، أو استخدم «إصلاح تلقائي».'],
  busy: ['العضو لديه عذر معتمد أو محاضرة / سكشن مسجل في نفس الوقت، فلن يكون متواجدًا.', 'استبدله في هذه اللجنة. لو العذر سُجّل بالخطأ عدّله من «الأعذار» أو «التدريس والانشغالات».'],
  professor: ['العضو هو أستاذ مادة يُمتحَن طلابها في نفس الوقت، ويجب أن يكون متواجدًا مع لجنة مادته.', 'استبدله في لجنة المراقبة هذه.'],
  headTitle: ['قاعدة الكلية: رئيس اللجنة الفرعية يجب أن يكون مدرسًا مساعدًا، ووظيفة هذا العضو مختلفة.', 'استبدله بمدرس مساعد متاح (النظام يعرض المسموح لهم فقط). لتغيير القاعدة: الإعدادات ← وظائف رئيس اللجنة الفرعية.'],
  role: ['هذه المهمة غير مسموحة للعضو في بياناته (مثلًا غير مسموح له بالاحتياطي أو المراقبة).', 'استبدله، أو فعّل المهمة له من «أعضاء الهيئة» إن كان ذلك صحيحًا.'],
  inactive: ['العضو موقوف (غير نشط) ولا يزال مكلفًا.', 'استبدله، أو أعِد تفعيله من «أعضاء الهيئة».'],
  same: ['العضو مكلف مرتين في نفس الامتحان.', 'احذف أحد التكليفين أو استبدله.'],
  extra: ['عدد المكلفين أكبر من المطلوب لهذه اللجنة (غالبًا بعد تقليل عدد المراقبين أو حذف قاعة).', 'افتح اليوم واحذف التكليف الزائد (يظهر بعلامة «!» في آخر اللجنة).'],
  gap: ['بين لجان العضو في نفس اليوم فاصل أطول من المسموح، أي أنه سينتظر في الكلية بدون عمل.', 'استبدله في إحدى اللجان البعيدة، أو اقبلها كاستثناء إن لم يوجد بديل (يحدث عند نقص العدد).'],
  perday: ['عدد لجان العضو في هذا اليوم أكبر من الحد اليومي المسموح.', 'استبدله في إحدى لجان اليوم، أو زِد الحد اليومي من الإعدادات إن كان العدد غير كافٍ.']
};
function issueList(scope = ui.issScope) {
  const X = idx(); const S = adm.settings;
  const inScope = s => s && (scope === 'all' || !isPast(s));
  const out = []; const seen = new Set();
  const where = s => `${fmtDay(s.date)} · ${fmtTime(s.start)} · ${s.subject}`;
  for (const [sid] of X.unfilled) {
    const s = X.sessions.get(sid); if (!inScope(s)) continue;
    const miss = X.issues.filter(i => i.type === 'unfilled' && i.sessionId === sid);
    out.push({ sev: 'error', cat: 'unfilled', title: 'أماكن بدون مراقب', text: where(s), sessionId: sid,
      details: miss.map(i => `ناقص <b>${num(i.count)}</b> ${esc(ROLE[i.role])}${i.room ? ` في <b>${esc(i.room)}</b>` : ''}`) });
  }
  const softDays = new Map();
  for (const i of X.issues) {
    const s = X.sessions.get(i.sessionId); if (!inScope(s)) continue;
    if (i.type === 'extra') { out.push({ sev: 'warn', cat: 'extra', title: 'تكليف زائد عن المطلوب', text: where(s), sessionId: s.id, details: [`${num(i.count)} ${esc(ROLE[i.role])} زيادة${i.room ? ` في ${esc(i.room)}` : ''}`] }); continue; }
    if (i.type !== 'rule') continue;
    const a = adm.assignments.find(x => x.id === i.assignmentId); const p = X.staff.get(i.staffId);
    const hard = hardOf(i.reasons);
    if (hard.includes('headTitle')) hard.splice(0, hard.length, 'headTitle', ...hard.filter(r => r !== 'headTitle' && r !== 'role'));
    if (!hard.length) { const k = i.staffId + '|' + s.date; if (!softDays.has(k)) softDays.set(k, { staffId: i.staffId, date: s.date, reasons: new Set() }); i.reasons.forEach(r => softDays.get(k).reasons.add(r)); continue; }
    const cat = hard[0];
    if (cat === 'overlap' || cat === 'same') {
      // Show every committee the person holds at that moment, each with its own replace button.
      const clash = dayOf(i.staffId, s.date).filter(x => x.s.id === s.id || (toMin(x.s.start) < toMin(s.end) && toMin(s.start) < toMin(x.s.end)));
      const key = cat + i.staffId + clash.map(x => x.a.id).sort().join();
      if (seen.has(key)) continue; seen.add(key);
      out.push({ sev: 'error', cat, title: cat === 'same' ? 'مكلف مرتين في نفس الامتحان' : `${num(clash.length)} لجان في نفس الوقت`, text: `${p?.name || ''} — ${fmtDay(s.date)}`, staffId: i.staffId, related: clash });
      continue;
    }
    const details = [];
    if (cat === 'busy') {
      const blocks = [...adm.busy.filter(b => b.staffId === i.staffId), ...adm.requests.filter(r => r.staffId === i.staffId && r.status === 'approved')].filter(b => Sched.blockHits(b, s));
      blocks.forEach(b => details.push(b.reason !== undefined ? `عذر معتمد <b>${esc(b.id)}</b> (${esc(kindLabel(b.kind))}): ${esc(periodText(b))} — «${esc(b.reason)}»` : `${esc((BUSY_TYPES.find(t => t[0] === b.type) || ['', 'انشغال'])[1])}: ${esc(busyWhen(b))}${b.note ? ' — ' + esc(b.note) : ''}`));
    }
    if (cat === 'professor') adm.sessions.filter(t => t.professorId === i.staffId && t.date === s.date && toMin(t.start) < toMin(s.end) && toMin(s.start) < toMin(t.end)).forEach(t => details.push(`أستاذ مادة: ${sessLine(t)}`));
    if (cat === 'headTitle') details.push(`وظيفته: <b>${esc(p?.title || 'غير محددة')}</b> — المسموح: ${esc(headTitles().join('، '))}`);
    out.push({ sev: 'error', cat, title: REASON[cat] || cat, text: `${p?.name || ''} — ${where(s)}`, staffId: i.staffId, related: a ? [{ a, s }] : [], details });
  }
  for (const d of softDays.values()) {
    const list = dayOf(d.staffId, d.date);
    const details = list.map((x, k) => { const prev = list[k - 1]; const gap = prev ? toMin(x.s.start) - toMin(prev.s.end) : 0; return `${prev ? `<span class="gap-line ${gap > S.maxGap ? 'low' : 'muted'}">↓ فاصل ${num(gap)} دقيقة${gap > S.maxGap ? ` (المسموح ${num(S.maxGap)})` : ''}</span>` : ''}<span class="tl-row"><span class="grow">${sessLine(x.s, x.a)}</span><button class="icon-btn sm" data-act="pick" data-session="${esc(x.a.sessionId)}" data-role="${x.a.role}" data-room="${esc(x.a.room || '')}" data-replace="${esc(x.a.id)}" title="استبدال في هذه اللجنة" aria-label="استبدال">${ic('swap')}</button></span>`; });
    const r = [...d.reasons];
    out.push({ sev: 'warn', cat: r.includes('perday') ? 'perday' : 'gap', title: r.map(x => REASON[x]).join(' + '), text: `${staffName(d.staffId)} — ${fmtDay(d.date)}: ${num(list.length)} لجان${r.includes('perday') ? ` (الحد ${num(S.maxPerDay)})` : ''}`, staffId: d.staffId, sessionId: list[0]?.s.id, timeline: true, details });
  }
  const DATA = { noRooms: ['الامتحان ليس له قاعات، فلن يُكلَّف به أي مراقب.', 'عدّل الامتحان وأضف القاعات وعدد المراقبين.'], noHead: ['الامتحان بدون رئيس لجنة فرعية.', 'عدّل الامتحان واجعل عدد رؤساء اللجان 1 على الأقل.'], noProf: ['أستاذ المادة غير محدد، فلن يمنع النظام تكليفه مراقبًا في نفس الوقت.', 'عدّل الامتحان واختر أستاذ المادة.'], dup: ['يوجد أكثر من عضو بنفس الاسم، وقد يكون نفس الشخص مسجلًا مرتين.', 'افتح ملف العضو واحذف المكرر أو ميّز الاسم.'], headFlag: ['العضو مسموح له برئاسة اللجان في بياناته لكن وظيفته ليست مدرس مساعد.', 'افتح بياناته: إما تصحيح الوظيفة أو إلغاء الرئاسة.'], noRole: ['عضو نشط لكن غير مسموح له بأي مهمة، فلن يدخل في التوزيع.', 'افتح بياناته وفعّل المهام المناسبة، أو أوقفه.'], noHeads: ['لا يوجد أي مدرس مساعد مسموح له برئاسة اللجان، فكل أماكن الرئاسة ستبقى فارغة.', 'من «أعضاء الهيئة» فعّل «رئيس لجنة فرعية» للمدرسين المساعدين.'], fair: ['الفرق بين أقل وأعلى حمل كبير.', 'استخدم «موازنة من اليوم» في تبويب العدالة.'], request: ['أعذار مقدمة من الأعضاء لم يُتخذ فيها قرار، وقد تؤثر على لجان قريبة.', 'افتح «الأعذار والطلبات» ووافق أو ارفض.'] };
  const data = (sev, k, title, text, extra = {}) => out.push({ sev, cat: 'data', title, text, why: DATA[k][0], fix: DATA[k][1], ...extra });
  for (const s of adm.sessions) {
    if (!inScope(s)) continue;
    if (!(s.rooms || []).length) data('error', 'noRooms', 'امتحان بدون قاعات', where(s), { sessionId: s.id, edit: true });
    if (!Number(s.heads)) data('info', 'noHead', 'امتحان بدون رئيس لجنة فرعية', where(s), { sessionId: s.id, edit: true });
    if (!s.professorId) data('info', 'noProf', 'أستاذ المادة غير محدد', where(s), { sessionId: s.id, edit: true });
  }
  const names = new Map(); adm.staff.forEach(p => { const k = norm(p.name); names.set(k, (names.get(k) || 0) + 1); });
  for (const p of adm.staff) {
    if (names.get(norm(p.name)) > 1) data('warn', 'dup', 'اسم مكرر', p.name, { staffId: p.id });
    if (p.canHead && !headAllowed(p.title)) data('warn', 'headFlag', 'مسموح له بالرئاسة ووظيفته ليست مدرس مساعد', `${p.name} — ${p.title || 'بدون وظيفة'}`, { staffId: p.id });
    if (p.active !== false && p.category !== 'doctor' && !(p.canHead || p.canProctor || p.canReserve)) data('info', 'noRole', 'عضو نشط بدون أي مهمة مسموحة', p.name, { staffId: p.id });
  }
  if (!adm.staff.some(p => p.active !== false && p.canHead && headAllowed(p.title))) data('error', 'noHeads', 'لا يوجد مدرس مساعد مسموح له برئاسة اللجان', '');
  const f = fairSummary();
  if (f.max - f.min > 180) data('info', 'fair', 'فرق كبير في الأحمال', `أقل ${hours(f.min)} س وأعلى ${hours(f.max)} س`, { action: 'fair' });
  const pend = adm.requests.filter(r => r.status === 'pending').length;
  if (pend) data('warn', 'request', 'أعذار تنتظر القرار', `${num(pend)} طلب`, { action: 'request' });
  const order = { error: 0, warn: 1, info: 2 };
  return out.sort((a, b) => order[a.sev] - order[b.sev]);
}
function issueCount() { try { return issueList('upcoming').filter(i => i.sev === 'error').length; } catch { return 0; } }
const SEV = { error: ['أخطاء يجب إصلاحها', 's-bad'], warn: ['تحذيرات للمراجعة', 's-warn'], info: ['ملاحظات على البيانات', ''] };
function issueRow(i) {
  const s = i.sessionId ? idx().sessions.get(i.sessionId) : null;
  const [why, fix] = EXPLAIN[i.cat] || [i.why, i.fix];
  const related = (i.related || []).length ? `<div class="issue-related">${i.related.map(({ a, s: rs }) => `<div class="rel"><span class="grow">${sessLine(rs, a)}</span>${i.relatedCompact ? '' : replaceBtn(a)}${i.relatedCompact ? `<button class="icon-btn sm" data-act="pick" data-session="${esc(a.sessionId)}" data-role="${a.role}" data-room="${esc(a.room || '')}" data-replace="${esc(a.id)}" title="استبدال" aria-label="استبدال">${ic('swap')}</button>` : ''}</div>`).join('')}</div>` : '';
  const btns = [
    i.cat === 'unfilled' ? `<button class="btn sm" data-act="fixSession" data-id="${esc(i.sessionId)}">${ic('bolt')} ملء تلقائي</button>` : '',
    i.edit ? `<button class="btn outline sm" data-act="sessionForm" data-id="${esc(i.sessionId)}">${ic('edit')} تعديل الامتحان</button>` : '',
    s && !i.edit ? `<button class="btn outline sm" data-act="openDay" data-id="${esc(s.date)}">فتح اليوم</button>` : '',
    !s && i.related?.length ? `<button class="btn outline sm" data-act="openDay" data-id="${esc(i.related[0].s.date)}">فتح اليوم</button>` : '',
    i.staffId ? `<button class="btn outline sm" data-act="person" data-id="${esc(i.staffId)}">ملف العضو</button>` : '',
    i.action === 'request' ? '<button class="btn outline sm" data-act="tab" data-id="requests">فتح الطلبات</button>' : '',
    i.action === 'roomfix' ? `<button class="btn sm" data-act="roomFixOne" data-id="${esc(i.sessionId)}">${ic('bolt')} نقل تلقائي</button>` : '',
    i.action === 'fair' ? '<button class="btn outline sm" data-act="rebalance">موازنة</button>' : ''
  ].join('');
  return `<article class="issue ${i.sev}"><div class="issue-top"><span class="issue-dot"></span><div class="grow"><b>${esc(i.title)}</b>${i.text ? `<br><small>${esc(i.text)}</small>` : ''}</div><div class="row-actions">${btns}</div></div>
    ${(i.details || []).length ? `<ul class="issue-details${i.timeline ? ' timeline' : ''}">${i.details.map(d => `<li>${d}</li>`).join('')}</ul>` : ''}${related}
    ${why ? `<div class="issue-explain"><p><b>المشكلة:</b> ${esc(why)}</p><p><b>الحل:</b> ${esc(fix)}</p></div>` : ''}</article>`;
}
function issuesTab() {
  const list = issueList();
  const by = sev => list.filter(i => i.sev === sev);
  const e = by('error').length, w = by('warn').length, n = by('info').length;
  return `<div class="stats">${stat('أخطاء', num(e), e > 0)}${stat('تحذيرات', num(w))}${stat('ملاحظات', num(n))}${stat('الحالة', e ? 'يحتاج إصلاح' : 'سليم ✓', e > 0)}</div>
  <section class="panel"><div class="panel-head"><div class="seg"><button type="button" data-act="issScope" data-id="upcoming" aria-pressed="${ui.issScope === 'upcoming'}">القادم فقط</button><button type="button" data-act="issScope" data-id="all" aria-pressed="${ui.issScope === 'all'}">كل أيام الامتحانات</button></div>
    <div class="row-actions">${e ? `<button class="btn sm" data-act="autoFix">${ic('bolt')} إصلاح الأخطاء تلقائيًا</button>` : ''}<button class="btn outline sm" data-act="printIssues">${ic('print')} طباعة التقرير</button></div></div>
    <p class="muted">الإصلاح التلقائي يملأ الأماكن الفارغة ويستبدل المكلفين المخالفين للقواعد في اللجان القادمة فقط، مع معاينة قبل الحفظ.</p></section>
  ${list.length ? ['error', 'warn', 'info'].filter(sv => by(sv).length).map(sv => `<section class="panel"><div class="panel-head"><h2>${SEV[sv][0]}</h2><span class="pill ${SEV[sv][1]}">${num(by(sv).length)}</span></div><div class="issue-list">${by(sv).slice(0, 400).map(issueRow).join('')}</div>${by(sv).length > 400 ? `<p class="muted">و${num(by(sv).length - 400)} أخرى…</p>` : ''}</section>`).join('') : '<div class="empty"><strong>لا توجد مشاكل ✓</strong>الجدول مطابق لكل القواعد.</div>'}`;
}

// ---------- Requests ----------
function affectedCount(r) {
  return adm.assignments.filter(a => a.staffId === r.staffId).map(a => idx().sessions.get(a.sessionId)).filter(s => s && s.date >= todayISO() && Sched.blockHits(r, s)).length;
}
function requestCard(r) {
  const p = idx().staff.get(r.staffId); const aff = r.status !== 'approved' ? affectedCount(r) : 0;
  return `<article class="order-card${r.status === 'pending' ? ' is-new' : ''}"><div class="order-head"><span class="id">${esc(r.id)}</span>${r.track ? `<span class="track-mini" dir="ltr" title="كود المتابعة">${esc(r.track)}</span>` : ''}<span class="when">${esc(fmtStamp(r.created))}${r.by === 'admin' ? ` · سجّله ${esc(r.createdBy || '')}` : ' · مقدم من العضو'}</span><span class="grow"></span>${reqPill(r.status)}</div>
    <div class="order-body"><div><h3>العضو</h3><strong>${p ? nameBtn(p.id, p.name) : 'عضو محذوف'}</strong><br><small class="muted">${esc(p?.title || '')}${p?.phone ? ` · <a href="tel:${esc(p.phone)}" dir="ltr">${esc(p.phone)}</a>` : ''}</small></div>
    <div><h3>${esc(kindLabel(r.kind))}</h3><div>${esc(periodText(r))}</div><div class="order-note" style="margin-top:8px"><strong>السبب:</strong> ${esc(r.reason)}</div>
    ${r.status !== 'pending' ? `<small class="muted" style="display:block;margin-top:8px">${r.status === 'approved' ? 'وافق' : 'رفض'}: ${esc(r.decidedBy || '')} · ${esc(fmtStamp(r.decidedAt))}${r.decisionNote ? ' — ' + esc(r.decisionNote) : ''}</small>` : ''}
    ${aff ? `<small class="warn-text" style="display:block;margin-top:8px">${num(aff)} لجنة قادمة ستتم إعادة توزيعها عند الموافقة.</small>` : ''}
    <div class="row-actions" style="margin-top:12px">${r.status === 'pending' ? `<button class="btn sm" data-act="approve" data-id="${esc(r.id)}">${ic('check')} موافقة واختيار البدلاء</button><button class="btn danger sm" data-act="reject" data-id="${esc(r.id)}">رفض</button>` : `${subsPending(r) ? `<button class="btn sm" data-act="findSubs" data-id="${esc(r.id)}">${ic('users')} إيجاد بدلاء</button>` : ''}<button class="btn outline sm" data-act="reopen" data-id="${esc(r.id)}">إرجاع للمراجعة</button>`}</div></div></div></article>`;
}
function requestsTab() {
  const f = ui.reqFilter;
  const count = s => adm.requests.filter(r => r.status === s).length;
  const chip = (id, label, n) => `<button class="chip" aria-pressed="${f === id}" data-act="reqFilter" data-id="${id}">${label}${n != null ? ` (${num(n)})` : ''}</button>`;
  return `<section class="panel"><div class="panel-head"><div class="chips">${chip('pending', 'قيد المراجعة', count('pending'))}${chip('approved', 'تمت الموافقة', count('approved'))}${chip('rejected', 'مرفوضة', count('rejected'))}${chip('all', 'الكل')}</div><button class="btn sm" data-act="emergencyForm">${ic('alert')} تسجيل ظرف طارئ / حادث</button></div>
    <div class="toolbar" style="margin-bottom:10px">${searchBox('reqSearch', ui.reqTerm, 'reqsearch', 'ابحث باسم العضو أو رقم الطلب أو السبب…')}</div>
    <p class="muted">عند الموافقة على عذر تظهر معاينة بالبدلاء للجان العضو القادمة داخل فترة العذر: من نفس الوظيفة أولًا، ثم نفس الفئة، ثم أكاديمي آخر، والأقل ساعات أولًا. لا يتغيّر أي عضو آخر (إلا تبديل واحد موضّح عند الضرورة)، ولا يُحفظ شيء قبل «موافقة وحفظ». «حل المشاكل تلقائيًا» يعيد توزيع اللجان القادمة كلها كما هو.</p></section>
    <div id="req-list">${reqListHTML()}</div>`;
}
function reqListHTML() {
  const f = ui.reqFilter, t = ui.reqTerm.trim();
  const list = adm.requests.filter(r => (f === 'all' || r.status === f) && (!t || has(staffName(r.staffId), t) || has(r.id, t) || has(r.reason, t) || String(r.track || '').toUpperCase() === t.toUpperCase()));
  return list.length ? list.map(requestCard).join('') : `<div class="empty"><strong>لا توجد طلبات${t ? ` مطابقة لـ «${esc(t)}»` : ''}</strong></div>`;
}
function staffOptions(selected = '', term = '') {
  const list = [...adm.staff].filter(p => p.active !== false && (!term || has(p.name, term) || p.code === term.trim() || p.id === selected)).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  return `<option value="">${term ? `${num(list.length)} نتيجة — اختر…` : 'اختر العضو…'}</option>${list.map(p => `<option value="${esc(p.id)}" ${p.id === selected ? 'selected' : ''}>${esc(p.name)} — ${esc(p.title)}</option>`).join('')}`;
}
// A select with a live name filter above it (128+ members is too long to scroll).
function staffSelect(name, selected = '') {
  return `<span class="select-filter"><input class="input" type="search" placeholder="اكتب جزءًا من الاسم للتصفية…" data-input="selFilter" data-target="${name}" autocomplete="off" aria-label="تصفية الأسماء"><select name="${name}" required>${staffOptions(selected)}</select></span>`;
}
function emergencyFormHTML(err = '', v = {}) {
  v = { kind: 'emergency', dateFrom: todayISO(), dateTo: '', start: '', end: '', reason: '', note: '', staffId: '', ...v };
  const full = !v.start && !v.end;
  return `<h2>تسجيل ظرف طارئ / عذر</h2><p class="muted" style="margin:6px 0 16px">يُعتمد فورًا باسمك، ويتم توزيع لجان العضو القادمة في الفترة على زملائه.</p>${err ? `<div class="order-note">${esc(err)}</div>` : ''}
  <form class="stack-form" data-form="emergency" novalidate>
    <fieldset class="fs"><legend>${ic('user')} العضو ونوع الظرف</legend><div class="form-grid">
      <label class="field wide"><span>العضو</span>${staffSelect('staffId', v.staffId)}</label>
      <div class="field wide"><span>نوع الظرف</span><div class="radio-chips">${KINDS.map(([k, l]) => `<label><input type="radio" name="kind" value="${k}" ${k === v.kind ? 'checked' : ''}>${l}</label>`).join('')}</div></div>
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('calendar')} الفترة</legend><div class="form-grid">
      <label class="field"><span>من تاريخ</span><input type="date" name="dateFrom" value="${esc(v.dateFrom)}" required></label>
      <label class="field"><span>إلى تاريخ</span><input type="date" name="dateTo" value="${esc(v.dateTo)}"><small>فارغ = يوم واحد</small></label>
      <label class="check-line wide"><input type="checkbox" name="fullDay" data-change="fullDay" ${full ? 'checked' : ''}> اليوم كاملًا</label>
      <label class="field time-field"><span>من الساعة</span><input type="time" name="start" value="${esc(v.start)}" ${full ? 'disabled' : ''}></label>
      <label class="field time-field"><span>إلى الساعة</span><input type="time" name="end" value="${esc(v.end)}" ${full ? 'disabled' : ''}></label>
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('edit')} السبب</legend><div class="form-grid">
      <label class="field wide"><span>إيضاح السبب</span><textarea name="reason" required>${esc(v.reason)}</textarea></label>
      <label class="field wide"><span>ملاحظة الإدارة (اختياري)</span><input name="note" value="${esc(v.note)}"></label>
    </div></fieldset>
    <button class="btn block">${ic('check')} اعتماد وإعادة التوزيع</button></form>`;
}

// ---------- Busy (teaching) ----------
function busyWhen(b) {
  const days = (b.weekdays || []).length ? 'كل ' + WEEK.filter(w => b.weekdays.map(Number).includes(w[0])).map(w => w[1]).join('، ') : `${fmtDayShort(b.dateFrom)}${b.dateTo && b.dateTo !== b.dateFrom ? ' ← ' + fmtDayShort(b.dateTo) : ''}`;
  return `${days} · ${b.start ? `${fmtTime(b.start)} – ${fmtTime(b.end)}` : 'اليوم كاملًا'}`;
}
function busyTab() {
  const term = ui.busyTerm.trim();
  const list = adm.busy.filter(b => !term || has(staffName(b.staffId), term) || has(b.note, term)).sort((a, b) => staffName(a.staffId).localeCompare(staffName(b.staffId), 'ar'));
  return `<section class="panel"><div class="panel-head"><h2>جداول التدريس (محاضرات وسكاشن) وأي انشغال ثابت</h2><button class="btn sm" data-act="busyForm">${ic('plus')} إضافة</button></div>
    <p class="muted">لن يتم تكليف العضو بأي لجنة تتعارض مع هذه الأوقات. يمكن أن تكون أسبوعية (مثلاً كل أحد 9–11) أو في أيام محددة.</p>
    <div class="toolbar" style="margin-top:12px">${searchBox('busySearch', ui.busyTerm, 'busysearch', 'ابحث باسم العضو أو الملاحظة…')}</div></section>
    <section class="panel"><div class="table-wrap"><table class="stack-table"><thead><tr><th>العضو</th><th>النوع</th><th>الموعد</th><th>ملاحظة</th><th></th></tr></thead><tbody id="busy-rows">
    ${list.map(b => `<tr><td data-label="العضو"><b>${nameBtn(b.staffId, staffName(b.staffId))}</b></td><td data-label="النوع">${esc((BUSY_TYPES.find(t => t[0] === b.type) || ['', 'انشغال'])[1])}</td><td data-label="الموعد">${esc(busyWhen(b))}</td><td data-label="ملاحظة">${esc(b.note || '')}</td><td data-label=""><button class="icon-btn sm" data-act="delBusy" data-id="${esc(b.id)}" aria-label="حذف">${ic('trash')}</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">لا توجد بيانات.</td></tr>'}
    </tbody></table></div></section>`;
}
function busyFormHTML(err = '', v = {}) {
  v = { staffId: '', type: 'lecture', repeat: 'weekly', weekdays: [], dateFrom: '', dateTo: '', start: '', end: '', note: '', ...v };
  const full = v.fullDay ?? false;
  return `<h2>إضافة محاضرة / سكشن / انشغال</h2><p class="muted" style="margin:6px 0 16px">لن يُكلَّف العضو بأي لجنة تتعارض مع هذا الموعد، ولجانه القادمة المتعارضة يتم توزيعها تلقائيًا.</p>${err ? `<div class="order-note">${esc(err)}</div>` : ''}
  <form class="stack-form repeat-${v.repeat}" data-form="busy" novalidate>
    <fieldset class="fs"><legend>${ic('user')} العضو ونوع الانشغال</legend><div class="form-grid">
      <label class="field wide"><span>العضو</span>${staffSelect('staffId', v.staffId)}</label>
      <div class="field wide"><span>النوع</span><div class="radio-chips">${BUSY_TYPES.map(([k, l]) => `<label><input type="radio" name="type" value="${k}" ${k === v.type ? 'checked' : ''}>${l}</label>`).join('')}</div></div>
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('calendar')} الموعد</legend><div class="form-grid">
      <div class="field wide"><span>التكرار</span><div class="radio-chips"><label><input type="radio" name="repeat" value="weekly" data-change="busyRepeat" ${v.repeat === 'weekly' ? 'checked' : ''}>كل أسبوع</label><label><input type="radio" name="repeat" value="dates" data-change="busyRepeat" ${v.repeat === 'dates' ? 'checked' : ''}>أيام محددة</label></div></div>
      <div class="field wide only-weekly"><span>أيام الأسبوع</span><div class="check-grid days">${WEEK.map(([d, l]) => `<label><input type="checkbox" name="wd" value="${d}" ${v.weekdays.includes(d) ? 'checked' : ''}>${l}</label>`).join('')}</div></div>
      <label class="field"><span class="only-weekly">يسري من (اختياري)</span><span class="only-dates">من تاريخ</span><input type="date" name="dateFrom" value="${esc(v.dateFrom)}"></label>
      <label class="field"><span class="only-weekly">حتى (اختياري)</span><span class="only-dates">إلى تاريخ (اختياري)</span><input type="date" name="dateTo" value="${esc(v.dateTo)}"></label>
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('clock')} الوقت</legend><div class="form-grid">
      <label class="check-line wide"><input type="checkbox" name="fullDay" data-change="fullDay" ${full ? 'checked' : ''}> اليوم كاملًا</label>
      <label class="field time-field"><span>من الساعة</span><input type="time" name="start" value="${esc(v.start)}" ${full ? 'disabled' : ''}></label>
      <label class="field time-field"><span>إلى الساعة</span><input type="time" name="end" value="${esc(v.end)}" ${full ? 'disabled' : ''}></label>
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('edit')} ملاحظة</legend><div class="form-grid">
      <label class="field wide"><span>وصف (اختياري)</span><input name="note" maxlength="200" value="${esc(v.note)}" placeholder="مثال: سكشن شبكات — الفرقة الثالثة"></label>
    </div></fieldset>
    <button class="btn block">${ic('check')} حفظ وتطبيق على الجدول</button></form>`;
}

// ---------- Staff ----------
function staffFiltered() {
  const term = ui.staffTerm.trim();
  return adm.staff.filter(p => (ui.staffCat === 'all' || p.category === ui.staffCat) && (!term || has(p.name, term) || has(p.title, term) || has(p.dept, term) || p.code === term || (p.phone || '').includes(term)));
}
function staffRows() {
  const L = idx().loads;
  return staffFiltered().map(p => {
    const l = L.get(p.id) || { min: 0, count: 0, roles: {} };
    const roles = [p.canHead && 'رئيس', p.canProctor && 'مراقب', p.canReserve && 'احتياطي'].filter(Boolean);
    return `<tr class="${p.active === false ? 'inactive' : ''}"><td data-label="الاسم"><span class="cell-stack start"><b>${nameBtn(p.id, p.name)}</b><small class="muted">${esc(p.title)}${p.dept ? ' · ' + esc(p.dept) : ''}</small></span></td><td data-label="الفئة">${esc(catLabel(p.category))}</td><td data-label="المهام">${roles.length ? roles.map(r => `<span class="pill">${r}</span>`).join(' ') : '<span class="muted">لا يشارك</span>'}</td><td data-label="الحمل" class="nowrap"><span class="cell-stack"><span><b>${num(l.count)}</b> لجنة</span><small class="muted">${hours(l.min)} ساعة</small></span></td><td data-label="الكود"><span class="code-pill" dir="ltr">${esc(p.code)}</span></td><td data-label="الحالة">${p.active === false ? '<span class="pill s-bad">موقوف</span>' : '<span class="pill s-ok">نشط</span>'}</td><td data-label=""><div class="row-actions"><button class="icon-btn sm" data-act="staffForm" data-id="${esc(p.id)}" aria-label="تعديل">${ic('edit')}</button><button class="icon-btn sm" data-act="printStaff" data-id="${esc(p.id)}" aria-label="طباعة جدوله">${ic('print')}</button><button class="icon-btn sm" data-act="delStaff" data-id="${esc(p.id)}" aria-label="حذف">${ic('trash')}</button></div></td></tr>`;
  }).join('');
}
function staffTab() {
  const chip = (id, label) => `<button class="chip" aria-pressed="${ui.staffCat === id}" data-act="staffCat" data-id="${id}">${label} (${num(id === 'all' ? adm.staff.length : adm.staff.filter(p => p.category === id).length)})</button>`;
  return `<section class="panel"><div class="panel-head"><div class="chips">${chip('all', 'الكل')}${CATS.map(([id, l]) => chip(id, l)).join('')}</div><div class="row-actions"><button class="btn sm" data-act="staffForm">${ic('plus')} عضو جديد</button><button class="btn outline sm" data-act="importForm">${ic('upload')} استيراد أعضاء من Excel</button><button class="btn outline sm" data-act="printCodes">${ic('print')} أكواد الدخول</button></div></div>
    <div class="toolbar">${searchBox('staffSearch', ui.staffTerm, 'staffsearch', 'ابحث بالاسم أو الوظيفة أو القسم أو الكود أو الموبايل…')}</div></section>
    <section class="panel"><div class="table-wrap"><table class="stack-table staff-table"><colgroup><col style="width:26%"><col style="width:11%"><col style="width:21%"><col style="width:11%"><col style="width:11%"><col style="width:8%"><col style="width:12%"></colgroup><thead><tr><th>الاسم</th><th>الفئة</th><th>المهام المسموحة</th><th>الحمل</th><th>كود الدخول</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody id="staff-rows">${staffRows()}</tbody></table></div></section>`;
}
// Access codes: cryptographically random, never equal to a current code or to any code issued before.
function genCode() {
  const hist = adm.settings.codeHistory || (adm.settings.codeHistory = []);
  const known = new Set(hist); adm.staff.forEach(p => { if (p.code && !known.has(p.code)) { hist.push(p.code); known.add(p.code); } });   // remember every code ever given out
  const used = known;
  for (let i = 0; i < 100000; i++) {
    const c = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    if (!used.has(c) && !/^(\d)\1{5}$/.test(c) && c !== '123456' && c !== '654321') { hist.push(c); if (hist.length > 20000) hist.splice(0, hist.length - 20000); return c; }
  }
  throw new Error('no free code');
}
function staffFormHTML(p) {
  const v = p || { id: '', name: '', title: 'مدرس مساعد', category: 'assistant', dept: '', phone: '', code: genCode(), canHead: true, canProctor: true, canReserve: true, factor: 1, active: true };
  const okHead = headAllowed(v.title);
  return `<h2>${p ? 'تعديل بيانات عضو' : 'عضو جديد'}</h2><form class="stack-form" data-form="staff" data-id="${esc(v.id)}" style="margin-top:16px">
    <fieldset class="fs"><legend>${ic('user')} البيانات الأساسية</legend><div class="form-grid">
      <label class="field wide"><span>الاسم رباعي</span><input name="name" value="${esc(v.name)}" required maxlength="160"></label>
      <label class="field"><span>الوظيفة</span><input name="title" value="${esc(v.title)}" list="titles-dl" maxlength="80" data-input="staffTitle"></label>
      <label class="field"><span>الفئة</span><select name="category">${CATS.map(([k, l]) => `<option value="${k}" ${k === v.category ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><span>القسم</span><input name="dept" value="${esc(v.dept)}" maxlength="120"></label>
      <label class="field"><span>رقم الموبايل</span><input name="phone" value="${esc(v.phone)}" dir="ltr" inputmode="tel" maxlength="30"></label>
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('shield')} المهام المسموحة</legend>
      <div class="check-grid"><label class="${okHead ? '' : 'is-disabled'}" id="head-check"><input type="checkbox" name="canHead" ${v.canHead && okHead ? 'checked' : ''} ${okHead ? '' : 'disabled'}>رئيس لجنة فرعية</label><label><input type="checkbox" name="canProctor" ${v.canProctor ? 'checked' : ''}>مراقب</label><label><input type="checkbox" name="canReserve" ${v.canReserve ? 'checked' : ''}>احتياطي</label></div>
      <small class="muted" id="head-hint">رئاسة اللجنة الفرعية متاحة فقط لوظيفة: ${esc(headTitles().join('، ') || 'أي وظيفة')}.</small></fieldset>
    <fieldset class="fs"><legend>${ic('scale')} الحمل والدخول</legend><div class="form-grid">
      <label class="field"><span>معامل الحمل</span><input type="number" name="factor" step="0.1" min="0.1" max="3" value="${Number(v.factor) || 1}"><small>1 = حمل كامل، 0.5 = نصف حمل</small></label>
      <label class="field"><span>كود الدخول</span><div class="inline-form" style="margin:0"><input class="input mono" name="code" value="${esc(v.code)}" readonly dir="ltr"><button type="button" class="btn outline sm" data-act="regenCode">كود جديد</button></div></label>
      <label class="check-line wide"><input type="checkbox" name="active" ${v.active !== false ? 'checked' : ''}> نشط ويدخل في التوزيع</label>
    </div></fieldset>
    <datalist id="titles-dl">${[...new Set(adm.staff.map(x => x.title))].map(t => `<option value="${esc(t)}">`).join('')}</datalist>
    <button class="btn block">${ic('check')} حفظ</button></form>`;
}
function importFormHTML(err = '') {
  return `<h2>استيراد أعضاء</h2><p class="muted" style="margin:6px 0 16px">من ملف Excel أو CSV بعناوين عربي أو إنجليزي (الاسم / Name، الوظيفة / Title، الموبايل / Phone، القسم / Department، الفئة، الكود)، أو بالنسخ واللصق.</p>${err ? `<div class="order-note">${esc(err)}</div>` : ''}
    <fieldset class="fs"><legend>${ic('upload')} من ملف</legend>
      <label class="drop">${ic('file')}<b>اختر ملف Excel (.xlsx) أو CSV</b><small>يتم التعرف على صف العناوين والأعمدة تلقائيًا — ويمكنك تعديل الربط قبل الاستيراد</small><input type="file" accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" data-change="importFile" hidden></label></fieldset>
    <fieldset class="fs"><legend>${ic('edit')} نسخ ولصق</legend>
      <form data-form="import" class="stack"><small class="muted">سطر لكل عضو: <b>الاسم، الوظيفة، الموبايل، القسم</b> (مفصولة بفاصلة أو Tab — يمكن النسخ من Excel مباشرة). الأسماء المكررة يتم تجاهلها.</small><textarea class="input" name="rows" rows="7" dir="auto" placeholder="أحمد محمد علي, مدرس مساعد, 01000000000, حاسبات"></textarea><button class="btn block">استيراد</button></form></fieldset>`;
}
// ----- Excel import: header detection (AR/EN) + column mapping -----
const IMP_FIELDS = [['name', 'الاسم'], ['title', 'الوظيفة'], ['phone', 'الموبايل'], ['dept', 'القسم'], ['category', 'الفئة'], ['code', 'كود الدخول']];
const IMP_KEYS = { code: ['كود', 'code', 'pin'], phone: ['موبايل', 'محمول', 'تليفون', 'هاتف', 'جوال', 'mobile', 'phone', 'tel', 'whatsapp', 'cell'], dept: ['قسم', 'اداره', 'department', 'dept', 'section', 'unit'], category: ['فئه', 'category', 'type'], title: ['وظيف', 'درجه', 'مسمي', 'job', 'title', 'position', 'rank', 'degree'], name: ['اسم', 'name', 'المراقب', 'employee', 'staff', 'member'] };
const fieldOf = cell => { const c = norm(cell); if (!c || c.length > 40) return null; for (const f of ['code', 'phone', 'dept', 'category', 'title', 'name']) if (IMP_KEYS[f].some(k => c.includes(k))) return f; return null; };
function detectImport(rows) {
  let best = { hr: -1, score: 0, map: {} };
  for (let r = 0; r < Math.min(rows.length, 25); r++) {
    const map = {};
    (rows[r] || []).forEach((cell, i) => { const f = fieldOf(cell); if (f && map[f] === undefined) map[f] = i; });
    const score = Object.keys(map).length;
    if (map.name !== undefined && score > best.score) best = { hr: r, score, map };
  }
  if (best.hr < 0) best.map = { name: 0, title: 1, phone: 2, dept: 3 };
  return best;
}
const TITLE_EN = [[/assistant\s*lecturer/i, 'مدرس مساعد'], [/teaching\s*assistant|demonstrator|\bTA\b/i, 'معيد'], [/lab|practical/i, 'مدرس عملي'], [/professor|lecturer|\bdr\b|doctor/i, 'دكتور'], [/teacher/i, 'معلم']];
const fixTitle = t => { t = String(t || '').trim(); if (/[a-z]/i.test(t)) { const m = TITLE_EN.find(([re]) => re.test(t)); if (m) return m[1]; } return t; };
const fixPhone = v => { let d = String(v || '').replace(/[^\d+]/g, ''); if (/^1\d{9}$/.test(d)) d = '0' + d; if (/^20(1\d{9})$/.test(d)) d = '0' + d.slice(2); return d.slice(0, 30); };
function catOf(cat, title, name) {
  const c = norm(cat + ' ' + title);
  if (/دكتور|هيئه تدريس|استاذ|doctor|professor|lecturer/.test(c) && !/مساعد|assistant/.test(c) || /^د\.?\s/.test(name)) return 'doctor';
  if (/معيد|مدرس مساعد|مدرس عملي|معاون|assistant|demonstrator/.test(c)) return 'assistant';
  if (/معلم|teacher/.test(c)) return 'teacher';
  return 'admin';
}
function impRows() {
  const I = ui.imp; const rows = I.sheets[I.si].rows; const m = I.map;
  const cell = (r, f) => (m[f] === undefined || m[f] === '' ? '' : String(r[m[f]] ?? '').trim());
  return rows.slice(I.hr + 1).map(r => ({ name: cell(r, 'name').replace(/\s+/g, ' '), title: fixTitle(cell(r, 'title')), phone: fixPhone(cell(r, 'phone')), dept: cell(r, 'dept'), category: cell(r, 'category'), code: cell(r, 'code') }))
    .filter(x => x.name && !/^\d+$/.test(x.name) && fieldOf(x.name) !== 'name' && x.name.length <= 160);
}
function importPreviewHTML() {
  const I = ui.imp; const sheet = I.sheets[I.si]; const head = I.hr >= 0 ? sheet.rows[I.hr] : [];
  const cols = Math.max(0, ...sheet.rows.slice(0, 60).map(r => r.length));
  const rows = impRows(); const existing = new Set(adm.staff.map(p => norm(p.name)));
  const isNew = rows.filter(r => !existing.has(norm(r.name))).length;
  const colOpt = (f) => `<option value="">— غير موجود —</option>${Array.from({ length: cols }, (_, i) => `<option value="${i}" ${String(I.map[f]) === String(i) ? 'selected' : ''}>${esc(head[i] || 'عمود ' + (i + 1))}</option>`).join('')}`;
  return `<h2>معاينة الاستيراد</h2><p class="muted" style="margin:6px 0 14px">${esc(I.file)} — ${I.hr >= 0 ? `صف العناوين: ${num(I.hr + 1)}` : 'لم يتم العثور على عناوين، تم افتراض ترتيب: الاسم، الوظيفة، الموبايل، القسم'}</p>
    ${I.sheets.length > 1 ? `<label class="field"><span>الورقة (Sheet)</span><select data-change="impSheet">${I.sheets.map((x, i) => `<option value="${i}" ${i === I.si ? 'selected' : ''}>${esc(x.name)} (${num(x.rows.length)} صف)</option>`).join('')}</select></label>` : ''}
    <fieldset class="fs"><legend>ربط الأعمدة</legend><div class="form-grid three">${IMP_FIELDS.map(([f, l]) => `<label class="field"><span>${l}${f === 'name' ? ' *' : ''}</span><select data-change="impMap" data-field="${f}">${colOpt(f)}</select></label>`).join('')}</div></fieldset>
    <div class="stats compact">${stat('صفوف صالحة', num(rows.length))}${stat('أعضاء جدد', num(isNew))}${stat('موجودون بالفعل', num(rows.length - isNew))}${stat('مدرس مساعد', num(rows.filter(r => headAllowed(r.title)).length))}</div>
    <label class="check-line"><input type="checkbox" data-change="impUpdate" ${I.update ? 'checked' : ''}> تحديث بيانات الموجودين (الوظيفة، الموبايل، القسم)</label>
    <div class="table-wrap" style="margin-top:12px"><table class="stack-table"><thead><tr><th>الاسم</th><th>الوظيفة</th><th>الموبايل</th><th>القسم</th><th></th></tr></thead><tbody>${rows.slice(0, 12).map(r => `<tr><td data-label="الاسم">${esc(r.name)}</td><td data-label="الوظيفة">${esc(r.title)}</td><td data-label="الموبايل" dir="ltr">${esc(r.phone)}</td><td data-label="القسم">${esc(r.dept)}</td><td data-label="">${existing.has(norm(r.name)) ? '<span class="pill">موجود</span>' : '<span class="pill s-ok">جديد</span>'}</td></tr>`).join('')}</tbody></table></div>
    ${rows.length > 12 ? `<p class="muted">و${num(rows.length - 12)} صفًا آخر…</p>` : ''}
    <div class="row-actions" style="margin-top:16px"><button class="btn" data-act="impCommit" ${rows.length ? '' : 'disabled'}>${ic('check')} استيراد ${num(I.update ? rows.length : isNew)} عضو</button><button class="btn outline" data-act="importForm">رجوع</button></div>`;
}
// Adds new members (and optionally updates existing ones). Shared by Excel and paste import.
function importStaffRows(rows, update = false) {
  const byName = new Map(adm.staff.map(p => [norm(p.name), p]));
  const codes = new Set(adm.staff.map(p => p.code));
  let added = 0, updated = 0;
  for (const r of rows) {
    const key = norm(r.name); if (!key) continue;
    const ex = byName.get(key);
    if (ex) {
      if (!update) continue;
      if (r.title) ex.title = r.title; if (r.phone) ex.phone = r.phone; if (r.dept) ex.dept = r.dept;
      if (ex.canHead && !headAllowed(ex.title)) ex.canHead = false;
      updated++; continue;
    }
    const category = catOf(r.category || '', r.title || '', r.name);
    const doc = category === 'doctor';
    let code = /^\d{6}$/.test(r.code || '') && !codes.has(r.code) ? r.code : genCode();
    codes.add(code);
    const p = { id: uid('s'), name: r.name, title: r.title || (doc ? 'دكتور' : ''), category, dept: r.dept || '', phone: r.phone || '', code, canHead: !doc && headAllowed(r.title), canProctor: !doc, canReserve: !doc, factor: 1, active: true };
    adm.staff.push(p); byName.set(key, p); added++;
  }
  cache = null;
  return { added, updated };
}
function staffScheduleTable(id) {
  const list = adm.assignments.filter(a => a.staffId === id).map(a => ({ a, s: idx().sessions.get(a.sessionId) })).filter(x => x.s).sort((x, y) => byTime(x.s, y.s));
  return `<table class="print-table"><tr><th>اليوم</th><th>الوقت</th><th>المادة</th><th>المهمة</th><th>اللجنة</th></tr>${list.map(({ a, s }) => `<tr><td>${esc(fmtDay(s.date))}</td><td>${esc(timeRange(s))}</td><td>${esc(s.subject)} <small>(${esc(s.grade)})</small></td><td>${ROLE[a.role]}</td><td>${esc(a.room || '—')}</td></tr>`).join('')}</table><p>إجمالي: ${num(list.length)} لجنة — ${hours(list.reduce((t, x) => t + sessionMin(x.s), 0))} ساعة</p>`;
}

// ---------- Access codes page (export / print / send) ----------
const siteUrl = () => location.origin + location.pathname;
const loginLink = code => `${siteUrl()}#portal?c=${code}`;
const intlPhone = ph => { const d = String(ph || '').replace(/\D/g, ''); return /^01\d{9}$/.test(d) ? '2' + d : /^201\d{9}$/.test(d) ? d : d.length >= 10 ? d : ''; };
const codeMessage = p => `أ/ ${p.name}\nكود الدخول الخاص بك على نظام لجان المراقبة (${adm.settings.title || ''}): ${p.code}\nلعرض لجانك وتقديم الأعذار: ${loginLink(p.code)}\nالكود شخصي، برجاء عدم مشاركته.`;
function codesList() {
  const t = ui.codeTerm.trim();
  return adm.staff.filter(p => (ui.codeCat === 'all' || (ui.codeCat === 'eligible' ? eligible(p) : p.category === ui.codeCat)) && (!t || has(p.name, t) || has(p.title, t) || p.code === t || (p.phone || '').includes(t))).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}
function codeRows() {
  const list = codesList();
  return list.map(p => { const ph = intlPhone(p.phone); return `<tr class="${p.active === false ? 'inactive' : ''}"><td data-label="الاسم"><b>${nameBtn(p.id, p.name)}</b><br><small class="muted">${esc(p.title)}</small></td><td data-label="الموبايل" dir="ltr">${esc(p.phone || '—')}</td><td data-label="الكود"><span class="code-pill mono" dir="ltr">${esc(p.code)}</span></td>
    <td data-label=""><div class="row-actions">${ph ? `<a class="btn sm wa" href="https://wa.me/${ph}?text=${encodeURIComponent(codeMessage(p))}" target="_blank" rel="noopener">واتساب</a>` : ''}<button class="btn outline sm" data-act="copyCode" data-id="${esc(p.id)}">نسخ الرسالة</button><button class="icon-btn sm" data-act="printCard" data-id="${esc(p.id)}" aria-label="طباعة الكارت" title="طباعة الكارت">${ic('print')}</button><button class="icon-btn sm" data-act="newCode" data-id="${esc(p.id)}" aria-label="كود جديد" title="إصدار كود جديد">${ic('swap')}</button></div></td></tr>`; }).join('') || '<tr><td colspan="4" class="muted">لا توجد نتائج.</td></tr>';
}
function codesTab() {
  const chip = (id, label, n) => `<button class="chip" aria-pressed="${ui.codeCat === id}" data-act="codeCat" data-id="${id}">${label} (${num(n)})</button>`;
  return `<section class="panel"><div class="panel-head"><div><h2>أكواد دخول الأعضاء</h2><small class="muted">كل عضو يدخل بكوده من «بوابة الأعضاء»: <span dir="ltr">${esc(siteUrl())}#portal</span></small></div>
    <div class="row-actions"><button class="btn sm" data-act="exportCodes">${ic('download')} تصدير Excel</button><button class="btn outline sm" data-act="printCards">${ic('print')} طباعة كروت</button><button class="btn outline sm" data-act="printCodes">${ic('print')} طباعة كشف</button><button class="btn outline sm" data-act="copyLink">نسخ رابط الصفحة</button>${isDean() ? `<button class="btn danger sm" data-act="regenAllCodes">${ic('swap')} أكواد جديدة للجميع</button>` : ''}</div></div>
    <div class="chips">${chip('eligible', 'المشاركون', adm.staff.filter(eligible).length)}${chip('all', 'الكل', adm.staff.length)}${CATS.map(([id, l]) => chip(id, l, adm.staff.filter(p => p.category === id).length)).join('')}</div>
    <div class="toolbar" style="margin-top:12px">${searchBox('codeSearch', ui.codeTerm, 'codesearch', 'ابحث بالاسم أو الكود أو الموبايل…')}</div>
    <p class="muted" style="margin-top:8px">زر «واتساب» يظهر لمن له رقم موبايل ويفتح رسالة جاهزة فيها الكود ورابط دخول مباشر. الأكواد سرية: الكشف والكروت للتوزيع اليدوي فقط.</p></section>
  <section class="panel"><div class="table-wrap"><table class="stack-table"><thead><tr><th>الاسم</th><th>الموبايل</th><th>الكود</th><th></th></tr></thead><tbody id="code-rows">${codeRows()}</tbody></table></div></section>`;
}
const cardHTML = p => `<div class="code-card"><b>${esc(p.name)}</b><small>${esc(p.title)}</small><div class="cc-code" dir="ltr">${esc(p.code)}</div><small>ادخل على: <span dir="ltr">${esc(siteUrl())}#portal</span></small></div>`;
async function copyText(t, msg = 'تم النسخ.') { try { await navigator.clipboard.writeText(t); toast(msg, 'success'); } catch { openDialog(`<h2>انسخ النص</h2><textarea class="input" rows="8" readonly>${esc(t)}</textarea>`, { narrow: true }); } }

// ---------- Statistics (donuts + bars) ----------
/* Categorical palette validated with the dataviz validator (light surface): CVD ΔE ≥ 9, contrast ≥ 3:1.
   Max 4 hues in fixed order; anything beyond folds into a neutral "أخرى". Status donuts use the status colors + labels. */
const CAT = ['#1f5fa6', '#b07c12', '#2a9d8f', '#a3477a'];
const OTHER = '#8a94a3';
const STATUS = { ok: '#2b6a4d', warn: '#b07c12', bad: '#a3321f', idle: '#8a94a3' };
function donut(title, items, { center = '', sub = '' } = {}) {
  let list = items.filter(x => x.value > 0);
  if (list.length > 5) { const rest = list.slice(4); list = [...list.slice(0, 4), { label: 'أخرى', value: rest.reduce((t, x) => t + x.value, 0), color: OTHER }]; }
  list = list.map((x, i) => ({ ...x, color: x.color || CAT[i] || OTHER }));
  const total = list.reduce((t, x) => t + x.value, 0);
  const R = 62, C = 2 * Math.PI * R, gap = list.length > 1 ? 2 : 0;
  let acc = 0;
  const segs = total ? list.map(x => { const len = (x.value / total) * C; const seg = `<circle r="${R}" cx="80" cy="80" fill="none" stroke="${x.color}" stroke-width="22" stroke-dasharray="${Math.max(0, len - gap)} ${C}" stroke-dashoffset="${-acc}" transform="rotate(-90 80 80)"><title>${esc(x.label)}: ${num(x.value)} (${num(Math.round(x.value / total * 100))}%)</title></circle>`; acc += len; return seg; }).join('') : `<circle r="${R}" cx="80" cy="80" fill="none" stroke="var(--line)" stroke-width="22"/>`;
  return `<figure class="donut-card"><figcaption>${esc(title)}</figcaption><div class="donut-body"><svg viewBox="0 0 160 160" class="donut" role="img" aria-label="${esc(title)}">${segs}<text x="80" y="78" text-anchor="middle" class="donut-num">${esc(center || num(total))}</text><text x="80" y="98" text-anchor="middle" class="donut-sub">${esc(sub)}</text></svg>
    <table class="donut-legend"><tbody>${list.map(x => `<tr><td><i style="background:${x.color}"></i>${esc(x.label)}</td><td>${num(x.value)}</td><td class="muted">${total ? num(Math.round(x.value / total * 100)) : 0}%</td></tr>`).join('') || '<tr><td class="muted">لا توجد بيانات</td></tr>'}</tbody></table></div></figure>`;
}
function bars(title, rows, unit = '') {
  const max = Math.max(1, ...rows.map(r => r.value));
  return `<figure class="bar-card"><figcaption>${esc(title)}</figcaption><div class="hbars">${rows.map(r => `<div class="hbar" title="${esc(r.label)}: ${num(r.value)}${unit}"><span class="hbar-label">${esc(r.label)}</span><span class="hbar-track"><i style="width:${(r.value / max * 100).toFixed(1)}%;${r.color ? `background:${r.color}` : ''}"></i></span><b>${num(r.value)}${unit}</b></div>`).join('')}</div></figure>`;
}
function statsTab() {
  const X = idx(); const L = X.loads;
  const A = adm.assignments;
  const byRole = r => A.filter(a => a.role === r).length;
  const byCat = c => A.filter(a => X.staff.get(a.staffId)?.category === c).length;
  const slots = adm.sessions.reduce((t, s) => t + Sched.slotsFor(s).length, 0);
  const unfilled = [...X.unfilled.values()].reduce((t, n) => t + n, 0);
  const req = st => adm.requests.filter(r => r.status === st).length;
  const kinds = KINDS.map(([k, l]) => ({ label: l, value: adm.requests.filter(r => r.kind === k).length })).sort((a, b) => b.value - a.value);
  const elig = adm.staff.filter(eligible);
  const hrs = elig.map(p => (L.get(p.id)?.min || 0) / 60);
  const bins = new Map(); hrs.forEach(h => { const b = Math.floor(h); bins.set(b, (bins.get(b) || 0) + 1); });
  const days = [...new Set(adm.sessions.map(s => s.date))].sort();
  const totalMin = A.reduce((t, a) => t + Sched.dur(X.sessions.get(a.sessionId) || { start: '0:0', end: '0:0' }), 0);
  const done = adm.sessions.filter(s => isPast(s)).length;
  return `<div class="stats">${stat('امتحانات', num(adm.sessions.length))}${stat('تكليفات', num(A.length))}${stat('إجمالي ساعات المراقبة', hours(totalMin))}${stat('امتحانات انتهت', `${num(done)} من ${num(adm.sessions.length)}`)}</div>
  <div class="charts-grid">
    ${donut('التكليفات حسب المهمة', [{ label: 'مراقب', value: byRole('proctor') }, { label: 'رئيس لجنة فرعية', value: byRole('head') }, { label: 'احتياطي', value: byRole('reserve') }], { sub: 'تكليف' })}
    ${donut('التكليفات حسب الفئة', CATS.map(([k, l]) => ({ label: l, value: byCat(k) })).sort((a, b) => b.value - a.value), { sub: 'تكليف' })}
    ${donut('اكتمال الأماكن', [{ label: 'مكتمل', value: Math.max(0, slots - unfilled), color: STATUS.ok }, { label: 'بدون مراقب', value: unfilled, color: STATUS.bad }], { center: `${num(slots ? Math.round((slots - unfilled) / slots * 100) : 100)}%`, sub: 'مكتمل' })}
    ${donut('الأعذار حسب الحالة', [{ label: 'تمت الموافقة', value: req('approved'), color: STATUS.ok }, { label: 'قيد المراجعة', value: req('pending'), color: STATUS.warn }, { label: 'مرفوض', value: req('rejected'), color: STATUS.bad }], { sub: 'طلب' })}
    ${donut('الأعذار حسب النوع', kinds, { sub: 'طلب' })}
    ${donut('المشاركون حسب الفئة', CATS.map(([k, l]) => ({ label: l, value: elig.filter(p => p.category === k).length })).sort((a, b) => b.value - a.value), { sub: 'عضو' })}
  </div>
  <div class="charts-grid two">
    ${bars('عدد الامتحانات في كل يوم', days.map(d => ({ label: fmtDayShort(d), value: adm.sessions.filter(s => s.date === d).length })))}
    ${bars('توزيع الساعات على الأعضاء (عدد الأعضاء لكل مدى)', [...bins].sort((a, b) => a[0] - b[0]).map(([b, n]) => ({ label: `${num(b)}–${num(b + 1)} س`, value: n })), ' عضو')}
  </div>`;
}

// ---------- Fairness ----------
function fairnessTab() {
  const L = idx().loads; const f = fairSummary();

  return `<div class="stats">${stat('المتوسط', hours(f.avg) + ' س')}${stat('أقل حمل', hours(f.min) + ' س')}${stat('أعلى حمل', hours(f.max) + ' س')}${stat('الفرق بين الأعلى والأقل', hours(f.max - f.min) + ' س' + (f.max - f.min <= 120 ? ' ✓' : ''), f.max - f.min > 120)}</div>
  <section class="panel"><div class="panel-head"><div class="chips"><button class="chip" aria-pressed="${ui.fairCat === 'eligible'}" data-act="fairCat" data-id="eligible">المشاركون فقط</button><button class="chip" aria-pressed="${ui.fairCat === 'all'}" data-act="fairCat" data-id="all">الكل</button></div>
    <div class="row-actions"><button class="btn sm" data-act="rebalance">${ic('scale')} موازنة من اليوم</button><button class="btn outline sm" data-act="exportLoads">${ic('download')} تصدير الأحمال</button><button class="btn outline sm" data-act="exportMatrix">${ic('download')} تصدير الجدول (Excel)</button></div></div>
    <div class="toolbar" style="margin-bottom:10px">${searchBox('fairSearch', ui.fairTerm, 'fairsearch', 'ابحث باسم العضو…')}</div>
    <p class="muted">العدالة محسوبة بالساعات أولًا ثم بعدد اللجان، مع مراعاة معامل الحمل لكل عضو. الأيام السابقة تُحسب ولا تتغير.</p></section>
  <section class="panel"><div class="table-wrap"><table class="stack-table"><thead id="fair-head">${fairHead()}</thead><tbody id="fair-rows">${fairRows()}</tbody></table></div></section>`;
}
// Extra / missing hours vs. the average, as its own column: green within ±30 min, amber within ±1.5 h, red beyond.
function devBadge(dev) {
  const a = Math.abs(dev); const cls = a <= 30 ? 's-ok' : a <= 90 ? 's-warn' : 's-bad';
  return `<span class="pill dev ${cls}" title="${dev >= 0 ? 'ساعات إضافية' : 'ساعات ناقصة'}"><bdi dir="ltr">${a < 1 ? '±0' : (dev > 0 ? '+' : '−') + hours(a)}</bdi> س</span>`;
}
// Sortable load table: click a header (or its arrow) → most first, click again → least first.
const FAIR_COLS = [['name', 'العضو'], ['count', 'اللجان'], ['min', 'الساعات'], ['dev', 'فرق عن المتوسط'], ['head', 'رئيس ل.ف'], ['proctor', 'مراقب'], ['reserve', 'احتياطي'], ['load', 'الحمل', 'bar-col']];
const SORT_IC = { none: '<path d="M8 9l4-4 4 4M8 15l4 4 4-4"/>', desc: '<path d="M12 5v14M6 13l6 6 6-6"/>', asc: '<path d="M12 19V5M6 11l6-6 6 6"/>' };
function fairHead() {
  const s = ui.fairSort || (ui.fairSort = { k: 'min', dir: 'desc' });
  return `<tr>${FAIR_COLS.map(([k, l, cls]) => { const on = s.k === k; const dir = on ? s.dir : 'none';
    return `<th class="${cls || ''}${on ? ' sorted' : ''}" aria-sort="${on ? (dir === 'desc' ? 'descending' : 'ascending') : 'none'}"><button type="button" class="th-sort" data-act="fairSort" data-id="${k}" title="${on ? (dir === 'desc' ? 'من الأكثر للأقل — اضغط للعكس' : 'من الأقل للأكثر — اضغط للعكس') : 'رتّب من الأكثر للأقل'}">${l}<svg class="sort-ic" viewBox="0 0 24 24" aria-hidden="true">${SORT_IC[dir]}</svg></button></th>`; }).join('')}</tr>`;
}
A.fairSort = el => {
  const k = el.dataset.id; const s = ui.fairSort || { k: 'min', dir: 'desc' };
  const kk = k === 'load' || k === 'dev' ? 'min' : k;
  ui.fairSort = s.k === kk ? { k: kk, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { k: kk, dir: kk === 'name' ? 'asc' : 'desc' };
  patch($('#fair-head'), fairHead()); patch($('#fair-rows'), fairRows());
};
function fairRows() {
  const L = idx().loads; const f = fairSummary();
  const all = adm.staff.filter(p => ui.fairCat === 'all' || eligible(p)).map(p => ({ p, l: L.get(p.id) || { min: 0, count: 0, roles: {} } }));
  const s = ui.fairSort || { k: 'min', dir: 'desc' };
  const val = x => s.k === 'count' ? x.l.count : s.k === 'head' || s.k === 'proctor' || s.k === 'reserve' ? (x.l.roles[s.k] || 0) : x.l.min;
  all.sort((a, b) => s.k === 'name' ? (s.dir === 'asc' ? 1 : -1) * a.p.name.localeCompare(b.p.name, 'ar') : (s.dir === 'desc' ? 1 : -1) * (val(b) - val(a) || b.l.min - a.l.min || b.l.count - a.l.count) || a.p.name.localeCompare(b.p.name, 'ar'));
  const max = Math.max(1, ...all.map(x => x.l.min));
  const list = all.filter(x => !ui.fairTerm.trim() || has(x.p.name, ui.fairTerm));
  if (!list.length) return '<tr><td colspan="8" class="muted">لا توجد نتائج.</td></tr>';
  return `${list.map(({ p, l }) => { const dev = l.min - f.avg; return `<tr><td data-label="العضو"><b>${nameBtn(p.id, p.name)}</b><br><small class="muted">${esc(p.title)}${Number(p.factor) !== 1 ? ` · معامل ${num(p.factor)}` : ''}</small></td><td data-label="اللجان">${num(l.count)}</td><td data-label="الساعات"><b>${hours(l.min)}</b></td><td data-label="فرق عن المتوسط">${devBadge(dev)}</td><td data-label="رئيس">${num(l.roles.head || 0)}</td><td data-label="مراقب">${num(l.roles.proctor || 0)}</td><td data-label="احتياطي">${num(l.roles.reserve || 0)}</td><td data-label="" class="bar-col"><span class="bar"><i style="width:${(l.min / max * 100).toFixed(1)}%"></i></span></td></tr>`; }).join('')}`;
}
function matrixCSV() {
  const ss = Sched.sortSessions(adm.sessions);
  const head = (label, fn) => ['', label, '', ...ss.map(fn)];
  const rows = [head('اليوم', s => fmtDay(s.date).split('،')[0]), head('التاريخ', s => s.date), head('الفرقة', s => s.grade), head('المادة', s => s.subject), head('أستاذ المادة', s => staffName(s.professorId) === 'عضو محذوف' ? '' : staffName(s.professorId)), head('اللجنة', s => s.place), ['م', 'إسم المراقب', 'الوظيفة', ...ss.map(s => `من ${s.start} إلى ${s.end}`)]];
  const cell = new Map(adm.assignments.map(a => [a.staffId + '|' + a.sessionId, a]));
  adm.staff.filter(p => eligible(p) || adm.assignments.some(a => a.staffId === p.id)).forEach((p, i) => rows.push([i + 1, p.name, p.title, ...ss.map(s => { const a = cell.get(p.id + '|' + s.id); return !a ? '' : a.role === 'head' ? 'ر.ل.ف' : a.role === 'reserve' ? '(ح)' : `${a.room || 'مراقب'}${a.cls ? ' ف ' + a.cls : ''}`; })]));
  return csv(rows);
}

// ---------- Rooms ----------
function roomsTab() {
  return `<section class="panel"><div class="panel-head"><h2>اللجان والقاعات</h2></div><p class="muted">اسم القاعة ومكانها (المبنى / الدور) وعدد المراقبين والفصول الافتراضية. المكان يظهر في كشف اليوم وجدول كل عضو.</p>
    <form class="room-form" data-form="room" style="margin-top:14px"><input class="input" name="name" placeholder="اسم القاعة (مثال: مدرج 3)" required maxlength="120"><input class="input" name="location" placeholder="المكان (مثال: المبنى الرئيسي — الدور الثاني)" maxlength="160"><input class="input num-input" type="number" name="proctors" min="0" max="200" value="2" aria-label="عدد المراقبين" title="عدد المراقبين"><input class="input cls-input" name="classes" placeholder="الفصول: 1-4" aria-label="الفصول"><button class="btn">${ic('plus')} إضافة</button></form></section>
  <section class="panel"><div class="table-wrap"><table class="stack-table"><thead><tr><th>القاعة</th><th>المكان</th><th>عدد المراقبين</th><th>الفصول</th><th>الاستخدام</th><th></th></tr></thead><tbody>
    ${adm.rooms.map(r => `<tr><td data-label="القاعة"><input class="input cell-input" value="${esc(r.name)}" data-change="roomField" data-field="name" data-id="${esc(r.id)}" aria-label="اسم القاعة"></td><td data-label="المكان"><input class="input cell-input" value="${esc(r.location || '')}" placeholder="—" data-change="roomField" data-field="location" data-id="${esc(r.id)}" aria-label="المكان"></td><td data-label="عدد المراقبين"><input class="input num-input" type="number" min="0" max="200" value="${Number(r.proctors)}" data-change="roomField" data-field="proctors" data-id="${esc(r.id)}" aria-label="عدد المراقبين"></td><td data-label="الفصول"><input class="input cls-input" dir="ltr" value="${esc(classesInput(r.classes))}" placeholder="—" data-change="roomField" data-field="classes" data-id="${esc(r.id)}" aria-label="الفصول"></td><td data-label="الاستخدام">${num(adm.sessions.filter(s => s.rooms.some(x => x.name === r.name)).length)} امتحان</td><td data-label=""><button class="icon-btn sm" data-act="delRoom" data-id="${esc(r.id)}" aria-label="حذف">${ic('trash')}</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">لا توجد قاعات.</td></tr>'}
  </tbody></table></div></section>`;
}
// Copy each room's location from the rooms list into every session that uses it (so the public page can show it).
function syncRoomLocations(oldName, room) {
  for (const s of adm.sessions) for (const r of s.rooms || []) {
    if (r.name === (oldName ?? room.name)) { r.name = room.name; r.location = room.location || ''; }
  }
  if (oldName && oldName !== room.name) adm.assignments.forEach(a => { if (a.room === oldName) a.room = room.name; });
}

// ---------- Settings ----------
// Multi-select dropdown of job titles (all titles used by staff + anything added), with "add new title".
function headTitlesPicker() {
  const chosen = headTitles();
  const all = [...new Set([...adm.staff.map(p => String(p.title || '').trim()).filter(Boolean), ...chosen])].sort((a, b) => a.localeCompare(b, 'ar'));
  const count = t => adm.staff.filter(p => String(p.title || '').trim() === t).length;
  return `<details class="multi" id="head-multi"><summary><span class="multi-value">${chosen.length ? chosen.map(t => `<span class="pill s-new">${esc(t)}</span>`).join(' ') : '<span class="muted">اختر الوظائف…</span>'}</span>${ic('chevron')}</summary>
    <div class="multi-panel"><input class="input" type="search" placeholder="بحث في الوظائف…" data-input="multiFilter" autocomplete="off"><div class="multi-list">${all.map(t => `<label data-t="${esc(norm(t))}"><input type="checkbox" name="headTitle" value="${esc(t)}" ${chosen.includes(t) ? 'checked' : ''} data-change="multiPick"><span>${esc(t)}</span><small>${num(count(t))}</small></label>`).join('')}</div>
    <div class="multi-add"><input class="input" placeholder="إضافة وظيفة جديدة…" id="new-title" maxlength="80"><button type="button" class="btn outline sm" data-act="addHeadTitle">${ic('plus')} إضافة</button></div></div></details>`;
}
// ---------- Distribution rules page ----------
const GAP_PRESETS = [0, 15, 30, 45, 60, 90, 120];
function rulesDraft(form) {
  const fd = new FormData(form); const d = Object.fromEntries(fd);
  return { maxGap: Math.max(0, Math.min(600, parseInt(d.maxGap, 10) || 0)), maxPerDay: Math.max(1, Math.min(12, parseInt(d.maxPerDay, 10) || 1)), relax: fd.has('relax'), publicNames: fd.has('publicNames'), headTitles: fd.getAll('headTitle').map(x => String(x).trim()).filter(Boolean), enableHeads: fd.has('enableHeads') };
}
// How many heads are needed at the same moment vs how many people may be heads.
function headCapacity(titles) {
  const ok = p => p.active !== false && (!titles.length || titles.includes(String(p.title || '').trim()));
  const flagged = adm.staff.filter(p => ok(p) && p.canHead).length;
  const possible = adm.staff.filter(ok).length;
  let peak = 0, at = null;
  for (const s of adm.sessions) {
    const n = adm.sessions.filter(o => o.date === s.date && toMin(o.start) < toMin(s.end) && toMin(s.start) < toMin(o.end)).reduce((t, o) => t + (Number(o.heads) || 0), 0);
    if (n > peak) { peak = n; at = s; }
  }
  return { flagged, possible, peak, at };
}
function gapDemo(gap) {
  const base = 9 * 60, end = 10 * 60;
  const t = m => fmtTime(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  const okStart = end + gap, badStart = end + gap + 30;
  return `<div class="gap-demo"><div class="gd-row ok"><span class="gd-block">${t(base)} – ${t(end)}</span><span class="gd-gap">${ic('clock')} ${num(gap)} د</span><span class="gd-block">${t(okStart)} – ${t(okStart + 60)}</span><b>${ic('check')} مسموح</b></div>
    <div class="gd-row bad"><span class="gd-block">${t(base)} – ${t(end)}</span><span class="gd-gap">${ic('clock')} ${num(gap + 30)} د</span><span class="gd-block">${t(badStart)} – ${t(badStart + 60)}</span><b>${ic('alert')} غير مسموح</b></div></div>`;
}
// One member's day at the chosen daily limit: allowed committees, then the first one the scheduler refuses.
function perDayDemo(n) {
  n = Math.max(1, Math.min(12, Number(n) || 1)); const shown = Math.min(n, 8);
  return `<div class="pd-demo"><div class="pd-row">${Array.from({ length: shown }, (_, i) => `<span class="pd-ok">${num(i + 1)}</span>`).join('')}${n > shown ? `<span class="pd-more">+${num(n - shown)}</span>` : ''}<span class="pd-bad" title="لا يُكلَّف بها">${num(n + 1)}</span></div>
    <div class="pd-legend"><span>${ic('check')} حتى ${num(n)} لجان في اليوم</span><span class="bad">${ic('alert')} اللجنة رقم ${num(n + 1)} تُعطى لزميل آخر</span></div></div>`;
}
function rulesTab() {
  const s = adm.settings; const titles = headTitles(); const cap = headCapacity(titles);
  const f = fairSummary();
  const sw = (name, on, title, desc) => `<label class="switch-row"><span class="grow"><b>${title}</b><small>${desc}</small></span><input type="checkbox" name="${name}" ${on ? 'checked' : ''} data-change="rulesLive"><span class="switch" aria-hidden="true"></span></label>`;
  return `<form class="rules" data-form="rules" novalidate>
  <div class="rules-intro panel">${ic('sliders')}<div><h2>قواعد التوزيع</h2><p class="muted">القواعد التي يلتزم بها التوزيع التلقائي وإعادة التوزيع بعد الأعذار. عدّل، ثم اضغط «معاينة» لترى النتيجة على الجدول القادم قبل الحفظ.</p></div></div>
  <div class="rules-grid">
    <section class="panel rule-card"><header><span class="rule-ic">${ic('calendar')}</span><div><h3>الحد اليومي</h3><small>أقصى عدد لجان للشخص الواحد في نفس اليوم.</small></div></header>
      <div class="stepper"><button type="button" class="icon-btn" data-act="step" data-target="maxPerDay" data-d="-1" aria-label="تقليل">−</button><input name="maxPerDay" type="number" min="1" max="12" value="${Number(s.maxPerDay)}" data-input="rulesLive" aria-label="أقصى عدد لجان في اليوم"><button type="button" class="icon-btn" data-act="step" data-target="maxPerDay" data-d="1" aria-label="زيادة">+</button><span>لجان / يوم</span></div>
      <div class="radio-chips gap-chips">${[2, 3, 4, 5, 6, 8].map(n => `<label><input type="radio" name="perDayPreset" value="${n}" ${Number(s.maxPerDay) === n ? 'checked' : ''} data-change="perDayPreset">${num(n)} لجان</label>`).join('')}</div>
      <div id="perday-demo">${perDayDemo(Number(s.maxPerDay))}</div>
      <div class="demand-row"><span><small>متوسط الطلب الحالي</small><b>${num(Math.round(adm.assignments.length / Math.max(1, adm.staff.filter(eligible).length) / Math.max(1, new Set(adm.sessions.map(x => x.date)).size) * 10) / 10)}</b><small>لجنة للفرد يوميًا</small></span><span><small>أيام الامتحانات</small><b>${num(new Set(adm.sessions.map(x => x.date)).size)}</b><small>يوم</small></span><span><small>المشاركون</small><b>${num(adm.staff.filter(eligible).length)}</b><small>عضو</small></span></div>
      <p class="rule-note">قيمة منخفضة جدًا قد تترك أماكن فارغة في أيام الضغط.</p></section>
    <section class="panel rule-card"><header><span class="rule-ic">${ic('clock')}</span><div><h3>أقصى فاصل بين اللجان</h3><small>أطول انتظار مسموح بين لجنتين لنفس الشخص في نفس اليوم.</small></div></header>
      <div class="radio-chips gap-chips">${GAP_PRESETS.map(g => `<label><input type="radio" name="gapPreset" value="${g}" ${Number(s.maxGap) === g ? 'checked' : ''} data-change="gapPreset">${g ? num(g) + ' د' : 'بدون فاصل'}</label>`).join('')}</div>
      <label class="custom-val"><span>أو اكتب قيمة أخرى</span><span class="cv-box"><input type="number" name="maxGap" min="0" max="600" step="5" value="${Number(s.maxGap)}" data-input="rulesLive" inputmode="numeric"><em>دقيقة</em></span></label>
      <div id="gap-demo">${gapDemo(Number(s.maxGap))}</div></section>
    <section class="panel rule-card wide-card"><header><span class="rule-ic">${ic('shield')}</span><div><h3>رئيس اللجنة الفرعية</h3><small>الوظائف المسموح لها برئاسة اللجان الفرعية.</small></div></header>
      ${headTitlesPicker()}
      <div class="cap-row" id="cap-row">${capHTML(cap)}</div>
      <label class="check-line"><input type="checkbox" name="enableHeads" checked> عند الحفظ: تفعيل «رئيس لجنة فرعية» تلقائيًا لكل الأعضاء النشطين من هذه الوظائف</label></section>
    <section class="panel rule-card"><header><span class="rule-ic">${ic('scale')}</span><div><h3>أولويات العدالة</h3><small>بهذا الترتيب يوازن النظام بين الأعضاء.</small></div></header>
      <ol class="priority"><li><b>تساوي الساعات</b><small>أقل فرق ممكن بين الأعضاء</small></li><li><b>تساوي مرات رئاسة اللجنة</b><small>بين المسموح لهم بالرئاسة</small></li><li><b>تساوي مرات الاحتياطي</b><small>بين كل المشاركين</small></li><li><b>تقليل الأيام المتقطعة</b><small>من يعمل في يوم يُفضَّل للجنة المجاورة</small></li></ol>
      <div class="fair-now"><span>الوضع الحالي</span><b>${hours(f.min)} – ${hours(f.max)} س</b><small class="${f.max - f.min <= 120 ? 'ok-text' : 'low'}">الفرق ${hours(f.max - f.min)} ساعة</small></div></section>
    <section class="panel rule-card"><header><span class="rule-ic">${ic('alert')}</span><div><h3>الاستثناءات والعرض</h3><small>ماذا يحدث عند نقص العدد، وماذا يرى الجميع.</small></div></header>
      ${sw('relax', s.relax !== false, 'السماح بفاصل أطول عند العجز فقط', 'إن لم يوجد بديل يلتزم بالفاصل، يُكلَّف أقرب شخص ويُميَّز بالأصفر في «المشاكل والأخطاء». عند الإيقاف يبقى المكان فارغًا.')}
      ${sw('publicNames', s.publicNames !== false, 'إظهار أسماء المراقبين في الجدول العام', 'عند الإيقاف يرى كل عضو لجانه فقط بكوده.')}
      <div class="fixed-rules"><b>قواعد ثابتة دائمًا</b><span>${ic('check')} لا لجنتين في نفس الوقت</span><span>${ic('check')} احترام الأعذار المعتمدة والمحاضرات</span><span>${ic('check')} أستاذ المادة لا يراقب وقت امتحان مادته</span><span>${ic('check')} التكليف المثبّت 🔒 لا يتغير</span></div></section>
  </div>
  <div id="rules-preview"></div>
  <div class="rules-bar"><span class="muted" id="rules-dirty">لا توجد تغييرات غير محفوظة</span><div class="row-actions"><button type="button" class="btn outline" data-act="rulesPreview">${ic('bolt')} معاينة</button><button type="button" class="btn outline" data-act="rulesReset">القيم الافتراضية</button><button class="btn">${ic('check')} حفظ القواعد</button></div></div>
  </form>`;
}
function capHTML(cap) {
  const enough = cap.flagged >= cap.peak;
  return `<div class="cap ${enough ? 'ok' : 'bad'}"><b>${num(cap.flagged)}</b><small>مسموح لهم الآن</small></div><div class="cap"><b>${num(cap.possible)}</b><small>بهذه الوظائف</small></div><div class="cap"><b>${num(cap.peak)}</b><small>أقصى عدد مطلوب في نفس الوقت${cap.at ? ` (${esc(fmtDayShort(cap.at.date))} ${esc(fmtTime(cap.at.start))})` : ''}</small></div><p class="${enough ? 'ok-text' : 'low'}">${enough ? `${ic('check')} العدد كافٍ للرئاسة.` : `${ic('alert')} العدد أقل من المطلوب في وقت الذروة — أضف وظيفة أو فعّل الرئاسة لمزيد من الأعضاء.`}</p>`;
}
function rulesLive() {
  const form = $('[data-form=rules]'); if (!form) return;
  const d = rulesDraft(form);
  $('#gap-demo').innerHTML = gapDemo(d.maxGap);
  const pd = $('#perday-demo'); if (pd) pd.innerHTML = perDayDemo(d.maxPerDay);
  $$('[name=perDayPreset]', form).forEach(r => { r.checked = Number(r.value) === d.maxPerDay; });
  $$('[name=gapPreset]', form).forEach(r => { r.checked = Number(r.value) === d.maxGap; });
  const titles = d.headTitles; const cap = headCapacity(titles);
  if (d.enableHeads) cap.flagged = cap.possible;
  $('#cap-row').innerHTML = capHTML(cap);
  const s = adm.settings;
  const dirty = d.maxGap !== Number(s.maxGap) || d.maxPerDay !== Number(s.maxPerDay) || d.relax !== (s.relax !== false) || d.publicNames !== (s.publicNames !== false) || d.headTitles.join('|') !== headTitles().join('|');
  const el = $('#rules-dirty'); el.textContent = dirty ? '● توجد تغييرات غير محفوظة' : 'لا توجد تغييرات غير محفوظة'; el.className = dirty ? 'warn-text' : 'muted';
}

function settingsTab() {
  const s = adm.settings;
  return `<div class="cols"><section class="panel rules-link"><h2>قواعد التوزيع</h2><p class="muted">الحد اليومي، الفاصل بين اللجان، وظائف رئيس اللجنة الفرعية، والعدالة — انتقلت لصفحة مستقلة مع معاينة قبل الحفظ.</p><button class="btn" data-act="tab" data-id="rules">${ic('sliders')} فتح قواعد التوزيع</button></section>
  <section class="panel"><h2>تغيير كلمة المرور</h2><form class="stack" data-form="password"><label class="field"><span>كلمة المرور الحالية</span><input type="password" name="current" required autocomplete="current-password"></label><label class="field"><span>الجديدة (10 أحرف على الأقل)</span><input type="password" name="next" required minlength="10" autocomplete="new-password"></label><button class="btn">تغيير</button></form>
    <h2 style="margin-top:28px">التنبيهات</h2><label class="check-line"><input type="checkbox" data-change="sound" ${soundOn() ? 'checked' : ''}> تنبيه صوتي عند وصول طلب جديد</label><button class="btn outline sm" data-act="testSound" style="margin-top:8px">تجربة الصوت</button>
    <h2 style="margin-top:28px">نسخة احتياطية</h2><div class="row-actions"><button class="btn outline sm" data-act="backup">${ic('download')} تنزيل نسخة</button><label class="btn outline sm file-btn">استرجاع نسخة<input type="file" accept="application/json" data-change="restore" hidden></label></div></section></div>
  ${gradeOrderHTML()}
  ${siteSettingsHTML()}
  ${isDean() ? `<section class="panel"><div class="panel-head"><h2>حسابات الإدارة</h2></div>${users.map(u => `<div class="line-item"><span class="grow"><b>${esc(u.name)}</b> <small class="muted" dir="ltr">${esc(u.username)}</small></span><span class="pill">${u.role === 'dean' ? 'العميد' : 'مسؤول امتحانات'}</span>${u.username !== ui.user.username ? `<button class="icon-btn sm" data-act="delUser" data-id="${u.id}" aria-label="حذف">${ic('trash')}</button>` : ''}</div>`).join('')}
    <form class="form-grid" data-form="user" style="margin-top:16px"><label class="field"><span>الاسم</span><input name="name" required maxlength="80"></label><label class="field"><span>اسم المستخدم</span><input name="username" required dir="ltr"></label><label class="field"><span>الصلاحية</span><select name="role"><option value="coordinator">مسؤول امتحانات</option><option value="dean">عميد / وكيل</option></select></label><label class="field"><span>كلمة المرور</span><input type="password" name="password" required minlength="10" autocomplete="new-password"></label><button class="btn wide">إضافة حساب</button></form>
    <p class="muted" style="margin-top:10px">العميد ومسؤول الامتحانات كلاهما يستطيع الموافقة على الأعذار. إدارة الحسابات للعميد فقط.</p></section>` : ''}`;
}

// ---------- Grade / department order (one order for every level) ----------
function gradeOrderHTML() {
  const depts = deptOrderList().filter(Boolean);
  if (!depts.length) return '';
  const levels = [...new Set([...(adm.subjects || []), ...adm.sessions].map(x => gradeParts(x.grade)).filter(p => p.lv < 99).map(p => p.lv))].sort((a, b) => a - b);
  const LV = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة'];
  return `<section class="panel grade-order"><div class="panel-head"><div><h2>${ic('grid')} ترتيب الفرق والأقسام</h2><p class="muted">الفرق بتتعرض دايمًا من الأولى للرابعة، وجوّه كل سنة الأقسام بنفس الترتيب ده في كل الصفحات والجداول والطباعة.</p></div></div>
    <ol class="dept-order">${depts.map((d, i) => `<li><span class="do-n">${num(i + 1)}</span><b>${esc(d)}</b><span class="do-btns"><button type="button" class="icon-btn sm" data-act="deptMove" data-id="${esc(d)}" data-dir="-1" ${i ? '' : 'disabled'} aria-label="لفوق">▲</button><button type="button" class="icon-btn sm" data-act="deptMove" data-id="${esc(d)}" data-dir="1" ${i < depts.length - 1 ? '' : 'disabled'} aria-label="لتحت">▼</button></span></li>`).join('')}</ol>
    <div class="do-preview"><small class="muted">شكل الترتيب:</small>${levels.map(l => `<div class="do-row"><em>${esc(LV[l] || '')}</em>${depts.map(d => `<span class="pill">${esc(LV[l] || '')} ${esc(d)}</span>`).join('')}</div>`).join('')}</div></section>`;
}
Object.assign(A, {
  deptMove: async el => {
    const list = deptOrderList().filter(Boolean); const i = list.indexOf(el.dataset.id); const j = i + Number(el.dataset.dir);
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    adm.settings.deptOrder = list; cache = null;
    if (await save('اتحفظ ترتيب الأقسام', 'تغيير ترتيب الأقسام')) refreshAdmin();
  }
});

// ---------- Person file (opened from any name or from the global search) ----------
function personHTML(id) {
  const X = idx(); const p = X.staff.get(id);
  if (!p) return '<p class="muted">العضو غير موجود.</p>';
  const l = X.loads.get(id) || { min: 0, count: 0, roles: {} };
  const all = adm.assignments.filter(a => a.staffId === id).map(a => ({ a, s: X.sessions.get(a.sessionId) })).filter(x => x.s).sort((x, y) => byTime(x.s, y.s));
  const done = all.filter(x => isPast(x.s)).length;
  const list = ui.personPast ? all : all.filter(x => !isPast(x.s));
  const reqs = adm.requests.filter(r => r.staffId === id);
  const busy = adm.busy.filter(b => b.staffId === id);
  const teaches = adm.sessions.filter(s => s.professorId === id).length;
  const today = todayISO();
  return `<div class="person-head"><div><h2>${esc(p.name)}</h2><small class="muted">${esc(p.title)} · ${esc(catLabel(p.category))}${p.dept ? ' · ' + esc(p.dept) : ''}${p.phone ? ` · <a href="tel:${esc(p.phone)}" dir="ltr">${esc(p.phone)}</a>` : ''} · الكود <span class="mono" dir="ltr">${esc(p.code)}</span></small></div>
    <div class="row-actions"><button class="btn sm" data-act="staffForm" data-id="${esc(id)}">${ic('edit')} تعديل</button><button class="btn outline sm" data-act="printStaff" data-id="${esc(id)}">${ic('print')} طباعة</button><button class="btn outline sm" data-act="emergencyFor" data-id="${esc(id)}">${ic('alert')} تسجيل عذر</button></div></div>
    <div class="stats compact">${stat('اللجان', num(l.count))}${stat('الساعات', hours(l.min))}${stat('رئاسة', num(l.roles.head || 0))}${stat(teaches ? 'امتحانات يدرّسها' : 'طلبات', num(teaches || reqs.length))}</div>
    ${p.active === false ? '<div class="order-note">العضو موقوف ولا يدخل في التوزيع.</div>' : ''}
    <div class="panel-head" style="margin:18px 0 6px"><h3>${ui.personPast ? 'كل التكليفات' : 'التكليفات القادمة'}</h3>${done ? `<button class="btn outline sm" data-act="personPast" data-id="${esc(id)}">${ui.personPast ? 'إخفاء المنتهية' : `عرض الكل (${num(done)} منتهية)`}</button>` : ''}</div>${list.length ? `<div class="table-wrap"><table class="stack-table"><thead><tr><th>اليوم</th><th>الوقت</th><th>المادة</th><th>المهمة</th><th></th></tr></thead><tbody>${list.map(({ a, s }) => `<tr class="${isPast(s) ? 'past' : ''}"><td data-label="اليوم">${esc(fmtDayShort(s.date))}</td><td data-label="الوقت" class="nowrap">${esc(timeRange(s))}</td><td data-label="المادة">${esc(s.subject)}<br><small class="muted">${esc(s.grade)}</small></td><td data-label="المهمة"><span class="pill ${a.role === 'head' ? 's-new' : ''}">${ROLE[a.role]}</span>${a.room ? ` <small>${esc(a.room)}${a.cls ? ' · فصل ' + num(a.cls) : ''}</small>` : ''}${a.locked ? ' 🔒' : ''}</td><td data-label=""><button class="btn outline sm" data-act="openDay" data-id="${esc(s.date)}">فتح اليوم</button></td></tr>`).join('')}</tbody></table></div>` : `<p class="muted">${all.length ? 'انتهت كل تكليفاته.' : 'لا توجد تكليفات.'}</p>`}
    ${busy.length ? `<h3 class="day-title">التدريس والانشغالات</h3>${busy.map(b => `<div class="line-item"><span class="grow">${esc((BUSY_TYPES.find(t => t[0] === b.type) || ['', 'انشغال'])[1])} — ${esc(busyWhen(b))}${b.note ? ` <small class="muted">${esc(b.note)}</small>` : ''}</span></div>`).join('')}` : ''}
    ${reqs.length ? `<h3 class="day-title">الأعذار</h3>${reqs.map(r => `<div class="line-item"><span class="grow"><b>${esc(kindLabel(r.kind))}</b> <small class="muted">${esc(r.id)}</small><br><small>${esc(periodText(r))} — ${esc(r.reason)}</small></span>${reqPill(r.status)}</div>`).join('')}` : ''}`;
}
function gresultsHTML(term) {
  const t = term.trim();
  if (!t) return '';
  const list = adm.staff.filter(p => has(p.name, t) || p.code === t || (p.phone || '').includes(t)).slice(0, 8);
  const L = idx().loads;
  if (!list.length) return '<div class="muted" style="padding:12px 14px">لا يوجد عضو بهذا الاسم.</div>';
  return list.map(p => `<button type="button" data-act="person" data-id="${esc(p.id)}">${ic('user')}<span class="grow"><b>${esc(p.name)}</b><br><small>${esc(p.title)} · ${num((L.get(p.id) || {}).count || 0)} لجنة · ${hours((L.get(p.id) || {}).min || 0)} س</small></span></button>`).join('');
}

// ---------- Site appearance editor ----------
function siteSettingsHTML() {
  const S = { ...SITE_DEFAULTS, ...(adm.settings.site || {}) };
  const f = (name, label, hint = '', type = 'text', attrs = '') => `<label class="field"><span>${label}</span><input type="${type}" name="${name}" value="${esc(S[name] || '')}" ${attrs}>${hint ? `<small>${hint}</small>` : ''}</label>`;
  const t = (name, label, hint = '', rows = 3) => `<label class="field wide"><span>${label}</span><textarea name="${name}" rows="${rows}" dir="auto">${esc(S[name] || '')}</textarea>${hint ? `<small>${hint}</small>` : ''}</label>`;
  return `<section class="panel"><div class="panel-head"><h2>واجهة الموقع</h2><a class="btn outline sm" href="#home" target="_blank" rel="noopener">معاينة الموقع</a></div>
  <form class="stack-form" data-form="site">
    <fieldset class="fs"><legend>${ic('shield')} الشعار والاسم</legend><div class="form-grid">
      <div class="field wide"><span>اللوجو</span><div class="logo-row">${S.logo ? `<img class="logo-preview" src="${esc(S.logo)}" alt="">` : '<span class="logo-empty">لا يوجد لوجو</span>'}<label class="btn outline sm file-btn">${ic('upload')} رفع لوجو<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" data-change="logoFile" hidden></label>${S.logo ? '<button type="button" class="btn danger sm" data-act="logoRemove">حذف اللوجو</button>' : ''}</div><small>PNG أو JPG أو SVG — يُصغَّر تلقائيًا ويظهر في الهيدر والقائمة الجانبية والطباعة وأيقونة المتصفح.</small></div>
      ${f('brand', 'اسم الموقع (الهيدر)')}${f('brandSub', 'السطر الصغير تحت الاسم')}
      ${f('adminBrand', 'الاسم في القائمة الجانبية للإدارة')}${f('university', 'اسم الجامعة')}
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('calendar')} العنوان والتواريخ</legend><div class="form-grid">
      <label class="field wide"><span>عنوان الجدول (الصفحة الرئيسية)</span><input name="title" value="${esc(adm.settings.title)}" maxlength="200"></label>
      <label class="field"><span>اسم الكلية / الجهة</span><input name="faculty" value="${esc(adm.settings.faculty)}" maxlength="200"></label>
      ${f('heroText', 'سطر تحت العنوان (اختياري)', 'لو تركته فارغًا يظهر مدى تواريخ الامتحانات')}
      ${f('periodFrom', 'بداية الامتحانات المعروضة', 'فارغ = من أول امتحان مسجل', 'date')}${f('periodTo', 'نهاية الامتحانات المعروضة', 'فارغ = آخر امتحان مسجل', 'date')}
      <label class="field wide"><span>شريط إعلان أعلى الموقع (اختياري)</span><input name="announce" value="${esc(S.announce)}" maxlength="300" placeholder="مثال: يرجى الحضور قبل موعد اللجنة بـ 30 دقيقة"></label>
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('list')} الهيدر والروابط</legend><div class="form-grid">
      ${f('navSchedule', 'اسم رابط الجدول')}${f('navMine', 'اسم رابط جدولي')}
      ${t('headerLinks', 'روابط إضافية في الهيدر', 'سطر لكل رابط: الاسم | الرابط — مثال: موقع الكلية | https://example.edu.eg', 2)}
      ${t('footerLinks', 'روابط إضافية في الفوتر', 'سطر لكل رابط: الاسم | الرابط', 3)}
    </div></fieldset>
    <fieldset class="fs"><legend>${ic('file')} الفوتر والطباعة</legend><div class="form-grid">
      ${t('footerAbout', 'نبذة في الفوتر', '', 2)}${t('footerNotice', 'تنبيه في الفوتر', '', 2)}
      ${t('contact', 'بيانات التواصل', 'سطر لكل بند: عنوان، رقم تليفون، بريد إلكتروني', 3)}
      ${f('copyright', 'نص حقوق النشر', 'فارغ = © السنة + اسم الكلية', 'text', 'class="wide"')}
      ${t('signatures', 'خانات التوقيع في الطباعة', 'مفصولة بفاصلة — حتى 5 خانات', 2)}
    </div></fieldset>
    <button class="btn block">${ic('check')} حفظ واجهة الموقع</button></form></section>`;
}
// Shrink an uploaded logo to max 320px and store it as a data URL (no file server needed).
function readLogo(file) {
  return new Promise((resolve, reject) => {
    if (file.size > 3 * 1024 * 1024) return reject(new Error('big'));
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('read'));
    fr.onload = () => {
      if (file.type === 'image/svg+xml') { if (fr.result.length > 200000) return reject(new Error('big')); return resolve(fr.result); }
      const img = new Image();
      img.onload = () => { const k = Math.min(1, 320 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); resolve(c.toDataURL('image/png')); };
      img.onerror = () => reject(new Error('read'));
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

// ---------- Actions ----------
const sessionDay = id => idx().sessions.get(id)?.date;
Object.assign(A, {
  tab: el => { const id = el.dataset.id; const h = id === 'overview' ? '#admin' : '#admin/' + id; if (location.hash !== h) { location.hash = h; return; } ui.tab = id; render(); window.scrollTo(0, 0); },
  person: el => { const r = $('#gresults'); if (r) r.innerHTML = ''; const g = $('[data-input=gsearch]'); if (g) g.value = ''; openDialog(personHTML(el.dataset.id), { label: 'ملف العضو' }); },
  emergencyFor: el => openDialog(emergencyFormHTML('', { staffId: el.dataset.id }), { narrow: true, label: 'ظرف طارئ' }),
  clearSched: () => { ui.schedTerm = ''; const i = $('[data-input=schedSearch]'); if (i) i.value = ''; patch($('#sched-list'), schedListHTML()); },
  logout: async () => { try { await api('/api/admin/logout', { method: 'POST' }); } catch { /* ignore */ } stopWatch(); ui.authed = false; ui.setup = { needed: false }; render(); },
  openDay: el => { ui.aday = el.dataset.id; ui.schedTerm = ''; if (dialogOpen()) closeDialog(); if (ui.tab !== 'schedule') { ui.tab = 'schedule'; render(); } else refreshAdmin(); },
  distForm: () => openDialog(distFormHTML(), { narrow: true, label: 'التوزيع التلقائي' }),
  applyPreview: async () => { if (!preview) return; adm.assignments = preview.assignments; preview = null; cache = null; if (await save('تم حفظ التوزيع.')) { closeDialog(); refreshAdmin(); } },
  rebalance: () => { preview = Sched.run(adm, { mode: 'fill', fromDate: todayISO(), relax: relax() }); openDialog(reportHTML(preview, false), { label: 'معاينة' }); },
  pick: el => { pickCtx = { s: el.dataset.session, role: el.dataset.role, room: el.dataset.room || null, replace: el.dataset.replace || '' }; openDialog(pickerHTML(pickCtx.s, pickCtx.role, pickCtx.room, pickCtx.replace), { narrow: true, label: 'اختيار' }); },
  choose: async el => {
    if (!pickCtx) return;
    const c = pickCtx;
    if (c.replace) { const a = adm.assignments.find(x => x.id === c.replace); if (a) Object.assign(a, { staffId: el.dataset.id, locked: true, source: 'manual', warn: undefined }); }
    else adm.assignments.push({ id: uid('a'), sessionId: c.s, staffId: el.dataset.id, role: c.role, room: c.role === 'proctor' ? c.room : null, cls: c.role === 'proctor' ? Sched.nextClass(adm, c.s, c.room) : null, locked: true, source: 'manual' });
    cache = null; pickCtx = null;
    if (await save('تم التكليف.')) { closeDialog(); refreshAdmin(); }
  },
  lock: async el => { const a = adm.assignments.find(x => x.id === el.dataset.id); if (!a) return; a.locked = !a.locked; if (await save()) refreshAdmin(); },
  unassign: async el => { adm.assignments = adm.assignments.filter(x => x.id !== el.dataset.id); cache = null; if (await save('تمت الإزالة.')) refreshAdmin(); },
  sessionForm: el => openDialog(sessionFormHTML(el.dataset.id ? idx().sessions.get(el.dataset.id) : null), { narrow: true, label: 'امتحان' }),
  roomRowAdd: () => { const form = $('[data-form=session]'); const s = readSessionForm(form); s.id = form.dataset.id; s.rooms.push({ name: '', proctors: 2 }); patch(dialogBody(), sessionFormHTML(s)); },
  roomRowDel: el => { const form = $('[data-form=session]'); const d = Object.fromEntries(new FormData(form)); const s = readSessionForm(form); s.id = form.dataset.id; const name = String(d['room_' + el.dataset.i] || '').trim(); const i = s.rooms.findIndex(r => r.name === name); if (i >= 0) s.rooms.splice(i, 1); patch(dialogBody(), sessionFormHTML(s)); },
  delSession: async el => {
    const s = idx().sessions.get(el.dataset.id);
    if (!(await ask(`حذف امتحان «${s.subject}» وكل تكليفاته؟`))) return;
    adm.sessions = adm.sessions.filter(x => x.id !== s.id); adm.assignments = adm.assignments.filter(a => a.sessionId !== s.id); cache = null;
    if (await save('تم الحذف.')) refreshAdmin();
  },
  printAdminDay: () => { if (ui.aday === 'all') { const ds = [...new Set(adm.sessions.map(s => s.date))].sort(); return printHTML('جدول توزيع المراقبات — كل الأيام', ds.map(d => `<h2 style="margin:18px 0 8px">${esc(fmtDay(d))}</h2>${daySheetHTML(admSessions(adm.sessions.filter(s => s.date === d).sort(byTime)), admList, { compact: true })}`).join('<div style="page-break-after:always"></div>'), { landscape: true, subtitle: `${num(adm.sessions.length)} امتحان · ${num(ds.length)} يوم` }); }
    const list = adm.sessions.filter(s => s.date === ui.aday); printHTML(`جدول توزيع المراقبات — ${fmtDay(ui.aday)}`, daySheetHTML(admSessions(list), admList, { compact: true }), { landscape: true, subtitle: `${num(list.length)} امتحان · ${num(adm.assignments.filter(a => list.some(s => s.id === a.sessionId)).length)} تكليف` }); },
  aview: el => { if (el.dataset.id === 'grid' && ui.aday !== 'all') { ui.aview = 'grid'; ui.aday = 'all'; return refreshAdmin(); } ui.aview = el.dataset.id; $$('[data-act=aview]').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === ui.aview)); patch($('#sched-list'), schedListHTML()); },
  issScope: el => { ui.issScope = el.dataset.id; refreshAdmin(); },
  autoFix: () => { preview = Sched.run(adm, { mode: 'fill', fromDate: todayISO(), relax: relax(), balance: false }); openDialog(reportHTML(preview, false, 'معاينة الإصلاح التلقائي'), { label: 'إصلاح' }); },
  fixSession: async el => { const s = idx().sessions.get(el.dataset.id); preview = Sched.run(adm, { mode: 'fill', fromDate: s.date, toDate: s.date, relax: relax(), balance: false }); openDialog(reportHTML(preview, false, `ملء أماكن ${s.subject}`), { label: 'ملء' }); },
  printIssues: () => { const list = issueList(); printHTML('تقرير المشاكل والأخطاء', `<table class="print-table"><thead><tr><th>النوع</th><th>المشكلة</th><th>التفاصيل</th></tr></thead><tbody>${list.map(i => `<tr><td>${esc(SEV[i.sev][0])}</td><td>${esc(i.title)}</td><td>${esc(i.text)}</td></tr>`).join('')}</tbody></table>`, { signatures: false }); },
  testSound: () => { const prev = soundOn(); try { localStorage.setItem('legan-sound', 'on'); } catch { /* ignore */ } chime(); if (!prev) try { localStorage.setItem('legan-sound', 'off'); } catch { /* ignore */ } },
  codeCat: el => { ui.codeCat = el.dataset.id; $$('[data-act=codeCat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === ui.codeCat)); patch($('#code-rows'), codeRows()); },
  copyCode: el => copyText(codeMessage(idx().staff.get(el.dataset.id)), 'تم نسخ الرسالة.'),
  copyLink: () => copyText(`${siteUrl()}#portal`, 'تم نسخ رابط الصفحة.'),
  exportCodes: () => download(`أكواد-الدخول-${todayISO()}.csv`, csv([['الاسم', 'الوظيفة', 'الفئة', 'الموبايل', 'كود الدخول', 'رابط الدخول المباشر'], ...codesList().map(p => [p.name, p.title, catLabel(p.category), p.phone, p.code, loginLink(p.code)])])),
  printCards: () => printHTML('كروت أكواد الدخول (سري)', `<div class="code-cards">${codesList().map(cardHTML).join('')}</div>`, { signatures: false }),
  printCard: el => printHTML('كارت كود الدخول', `<div class="code-cards">${cardHTML(idx().staff.get(el.dataset.id))}</div>`, { signatures: false }),
  newCode: async el => { const p = idx().staff.get(el.dataset.id); if (!(await ask(`إصدار كود جديد لـ «${p.name}»؟ الكود القديم لن يعمل.`, 'إصدار', false))) return; p.code = genCode(); if (await save(`الكود الجديد: ${p.code}`)) refreshAdmin(); },
  // Dean only: replace every member's code at once (e.g. before go-live, or after the codes leaked). genCode() keeps every
  // old code in codeHistory, so none is ever given out again.
  regenAllCodes: async () => {
    if (!isDean()) return;
    if (!(await ask(`إصدار أكواد جديدة لكل الأعضاء (${num(adm.staff.length)} عضو)؟ كل الأكواد الحالية ستتوقف فورًا، وبعدها لازم توزّع الأكواد الجديدة (تصدير Excel أو طباعة الكروت).`, 'إصدار أكواد جديدة'))) return;
    for (const p of adm.staff) p.code = genCode();
    if (await save(`تم إصدار ${num(adm.staff.length)} كود جديد. وزّعها الآن من «تصدير Excel» أو «طباعة كروت».`)) refreshAdmin();
  },
  logoRemove: async () => { adm.settings.site = { ...(adm.settings.site || {}), logo: '' }; if (await save('تم حذف اللوجو.')) { pub.settings.site = adm.settings.site; render(); } },
  addHeadTitle: () => {
    const inp = $('#new-title'); const t = String(inp?.value || '').trim(); if (!t) return;
    const list = $('#head-multi .multi-list');
    if (![...list.querySelectorAll('input')].some(i => i.value === t)) list.insertAdjacentHTML('afterbegin', `<label data-t="${esc(norm(t))}"><input type="checkbox" name="headTitle" value="${esc(t)}" checked data-change="multiPick"><span>${esc(t)}</span><small>${num(0)}</small></label>`);
    else list.querySelector(`input[value="${CSS.escape(t)}"]`).checked = true;
    inp.value = ''; C.multiPick();
  },
  step: el => { const i = $(`[data-form=rules] [name=${el.dataset.target}]`); i.value = Math.max(Number(i.min), Math.min(Number(i.max), (Number(i.value) || 0) + Number(el.dataset.d))); rulesLive(); },
  rulesReset: () => { const f = $('[data-form=rules]'); f.maxGap.value = 30; f.maxPerDay.value = 5; f.relax.checked = true; f.publicNames.checked = true; $$('[name=headTitle]', f).forEach(i => { i.checked = i.value === 'مدرس مساعد'; }); C.multiPick(); rulesLive(); },
  rulesPreview: () => {
    const d = rulesDraft($('[data-form=rules]'));
    const titles = d.headTitles;
    const staff = adm.staff.map(p => (d.enableHeads && p.active !== false && titles.includes(String(p.title || '').trim()) ? { ...p, canHead: true } : p));
    const draft = { ...adm, staff, settings: { ...adm.settings, maxGap: d.maxGap, maxPerDay: d.maxPerDay, relax: d.relax, headTitles: titles } };
    const t = performance.now();
    const res = Sched.run(draft, { mode: 'fill', fromDate: todayISO(), relax: d.relax, balance: true });
    const warn = res.assignments.filter(a => a.warn).length;
    $('#rules-preview').innerHTML = `<section class="panel preview-card"><div class="panel-head"><h2>${ic('bolt')} معاينة (بدون حفظ)</h2><small class="muted">${num(Math.round(performance.now() - t))} ms</small></div>
      <div class="stats compact">${stat('تغييرات على الجدول القادم', num(res.changes.length))}${stat('أماكن ستبقى فارغة', num(res.unfilled.length), res.unfilled.length > 0)}${stat('استثناءات الفاصل', num(warn), warn > 0)}${stat('الحد اليومي والفاصل', `<span class="stat-pair"><bdi>${num(d.maxPerDay)}</bdi> لجان · <bdi>${num(d.maxGap)}</bdi> د</span>`)}</div>
      ${roleSpread(res.assignments)}
      <p class="muted" style="margin-top:10px">${res.unfilled.length ? 'بعض الأماكن لن تجد مراقبًا بهذه القواعد. جرّب زيادة الحد اليومي أو الفاصل.' : 'كل الأماكن ستكتمل بهذه القواعد.'} الحفظ لا يغيّر الجدول تلقائيًا — استخدم «توزيع تلقائي» بعدها لتطبيقها.</p></section>`;
    $('#rules-preview').scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  personPast: el => { ui.personPast = !ui.personPast; patch(dialogBody(), personHTML(el.dataset.id)); },
  exportMatrix: () => download(`جدول-المراقبات-${todayISO()}.csv`, matrixCSV()),
  exportLoads: () => { const L = idx().loads; const f = fairSummary(); download(`الأحمال-${todayISO()}.csv`, csv([['الاسم', 'الوظيفة', 'اللجان', 'الساعات', 'فرق عن المتوسط (ساعة)', 'رئيس لجنة فرعية', 'مراقب', 'احتياطي'], ...adm.staff.filter(eligible).map(p => { const l = L.get(p.id); return [p.name, p.title, l.count, (l.min / 60).toFixed(1), ((l.min - f.avg) / 60).toFixed(1), l.roles.head || 0, l.roles.proctor || 0, l.roles.reserve || 0]; })])); },
  reqFilter: el => { ui.reqFilter = el.dataset.id; $$('[data-act=reqFilter]').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === ui.reqFilter)); patch($('#req-list'), reqListHTML()); },
  // Approving opens the substitutes preview (substitutes.js); the excuse is approved only when the dean confirms it.
  approve: async el => {
    const r = adm.requests.find(x => x.id === el.dataset.id); if (!r) return;
    await A.subsPreview([r.id], { approving: true });
  },
  reject: el => openDialog(`<h2>رفض الطلب ${esc(el.dataset.id)}</h2><form class="stack" data-form="reject" data-id="${esc(el.dataset.id)}" style="margin-top:16px"><label class="field"><span>سبب الرفض (يظهر للعضو)</span><textarea name="note" required maxlength="500"></textarea></label><button class="btn danger block">رفض</button></form>`, { small: true, label: 'رفض' }),
  reopen: async el => {
    try { await api(`/api/admin/requests/${encodeURIComponent(el.dataset.id)}`, jsonOpts('PATCH', { status: 'pending', note: '' })); await loadState(); refreshAdmin(); toast('تم إرجاع الطلب للمراجعة. لجان العضو لا تعود تلقائيًا؛ أعِد التكليف يدويًا إن لزم.'); } catch (e) { toast(errText(e), 'error'); }
  },
  emergencyForm: () => openDialog(emergencyFormHTML(), { narrow: true, label: 'ظرف طارئ' }),
  busyForm: () => openDialog(busyFormHTML(), { narrow: true, label: 'انشغال' }),
  delBusy: async el => { if (!(await ask('حذف هذا الانشغال؟'))) return; adm.busy = adm.busy.filter(b => b.id !== el.dataset.id); cache = null; if (await save('تم الحذف.')) refreshAdmin(); },
  staffCat: el => { ui.staffCat = el.dataset.id; refreshAdmin(); },
  staffForm: el => openDialog(staffFormHTML(el.dataset.id ? idx().staff.get(el.dataset.id) : null), { narrow: true, label: 'عضو' }),
  regenCode: () => { const i = $('[data-form=staff] [name=code]'); if (i) i.value = genCode(); },
  delStaff: async el => {
    const p = idx().staff.get(el.dataset.id);
    const n = adm.assignments.filter(a => a.staffId === p.id).length;
    if (!(await ask(`حذف «${p.name}»؟ سيتم حذف ${num(n)} تكليف له. (الأفضل: إيقافه بدل الحذف)`))) return;
    adm.staff = adm.staff.filter(x => x.id !== p.id); adm.assignments = adm.assignments.filter(a => a.staffId !== p.id); adm.busy = adm.busy.filter(b => b.staffId !== p.id);
    adm.sessions.forEach(s => { if (s.professorId === p.id) s.professorId = ''; });
    cache = null;
    if (await save('تم الحذف.')) { refreshAdmin(); await reconcile('ملء أماكن العضو المحذوف'); }
  },
  importForm: () => { if (dialogOpen()) patch(dialogBody(), importFormHTML()); else openDialog(importFormHTML(), { narrow: true, label: 'استيراد' }); },
  impCommit: async () => {
    if (!ui.imp) return;
    if (ui.imp.map.name === undefined) return toast('حدد عمود الاسم.', 'error');
    const r = importStaffRows(impRows(), ui.imp.update); ui.imp = null;
    if (await save(`تم استيراد ${num(r.added)} عضو جديد${r.updated ? ` وتحديث ${num(r.updated)}` : ''}.`)) { closeDialog(); refreshAdmin(); }
  },
  printCodes: () => printHTML('أكواد دخول الأعضاء (سري)', `<table class="print-table"><thead><tr><th>الاسم</th><th>الوظيفة</th><th>الكود</th></tr></thead>${(ui.tab === 'codes' ? codesList() : staffFiltered()).map(p => `<tr><td>${esc(p.name)}</td><td>${esc(p.title)}</td><td dir="ltr">${esc(p.code)}</td></tr>`).join('')}</table><p>الدخول على الموقع ← «بوابة الأعضاء» ← إدخال الكود.</p>`),
  printStaff: el => { const p = idx().staff.get(el.dataset.id); printHTML(`تكليف مراقبة — ${p.name}`, staffScheduleTable(p.id)); },
  fairCat: el => { ui.fairCat = el.dataset.id; $$('[data-act=fairCat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === ui.fairCat)); patch($('#fair-rows'), fairRows()); },
  delRoom: async el => { adm.rooms = adm.rooms.filter(r => r.id !== el.dataset.id); if (await save('تم الحذف.')) refreshAdmin(); },
  backup: () => download(`legan-backup-${todayISO()}.json`, JSON.stringify(adm, null, 1), 'application/json'),
  delUser: async el => {
    if (!(await ask('حذف هذا الحساب؟'))) return;
    try { await api('/api/admin/users/' + Number(el.dataset.id), { method: 'DELETE' }); users = await api('/api/admin/users'); refreshAdmin(); toast('تم الحذف.', 'success'); } catch (e) { toast(errText(e), 'error'); }
  }
});

Object.assign(F, {
  site: async form => {
    const d = Object.fromEntries(new FormData(form));
    const keys = Object.keys(SITE_DEFAULTS).filter(k => k !== 'logo');
    const siteObj = { ...(adm.settings.site || {}) };
    keys.forEach(k => { siteObj[k] = String(d[k] ?? '').trim().slice(0, 2000); });
    if (siteObj.periodFrom && siteObj.periodTo && siteObj.periodTo < siteObj.periodFrom) return toast('نهاية الامتحانات قبل البداية.', 'error');
    adm.settings = { ...adm.settings, title: String(d.title || '').trim(), faculty: String(d.faculty || '').trim(), site: siteObj };
    if (await save('تم حفظ واجهة الموقع.')) { pub.settings = { ...pub.settings, title: adm.settings.title, faculty: adm.settings.faculty, site: siteObj }; render(); }
  },
  login: async form => {
    const d = Object.fromEntries(new FormData(form));
    try { await api('/api/admin/login', jsonOpts('POST', d)); await enterAdmin(); render(); } catch (e) { toast(errText(e), 'error'); }
  },
  setup: async form => {
    const d = Object.fromEntries(new FormData(form));
    try {
      await api('/api/admin/setup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Setup-Token': d.token || '' }, body: JSON.stringify(d) });
      await api('/api/admin/login', jsonOpts('POST', d)); await enterAdmin(); render(); toast('تم إنشاء حساب العميد.', 'success');
    } catch (e) { toast(errText(e), 'error'); }
  },
  dist: form => {
    const d = Object.fromEntries(new FormData(form));
    const t = performance.now();
    if (d.to && d.to < d.from) { toast('تاريخ النهاية قبل البداية.', 'error'); return; }
    preview = Sched.run(adm, { mode: d.mode === 'all' ? 'all' : 'fill', fromDate: d.from || todayISO(), toDate: d.to || undefined, relax: relax(), balance: d.mode !== 'fill' });
    patch(dialogBody(), reportHTML(preview, false) + `<p class="muted"><small>تم الحساب في ${num(Math.round(performance.now() - t))} ms.</small></p>`);
  },
  session: async form => {
    const s = readSessionForm(form);
    if (!s.date || !s.start || !s.end || s.start >= s.end) { patch(dialogBody(), sessionFormHTML(s, 'حدد التاريخ ووقت بداية ونهاية صحيح.')); return; }
    if (!s.subject) { patch(dialogBody(), sessionFormHTML(s, 'اسم المادة مطلوب.')); return; }
    s.rooms.forEach(r => { const m = adm.rooms.find(x => x.name === r.name); r.location = m?.location || r.location || ''; if (!r.classes.length && m?.classes?.length) r.classes = [...m.classes]; });
    const i = adm.sessions.findIndex(x => x.id === s.id);
    if (i >= 0) adm.sessions[i] = s; else adm.sessions.push(s);
    ui.aday = s.date; cache = null;
    if (await save('تم حفظ الامتحان.')) { closeDialog(); refreshAdmin(); await reconcile('تحديث تكليفات الامتحان'); }
  },
  reject: async form => {
    const note = String(new FormData(form).get('note') || '').trim();
    if (!note) { toast('اكتب سبب الرفض.', 'error'); return; }
    try { await api(`/api/admin/requests/${encodeURIComponent(form.dataset.id)}`, jsonOpts('PATCH', { status: 'rejected', note })); await loadState(); closeDialog(); refreshAdmin(); toast('تم رفض الطلب.'); } catch (e) { toast(errText(e), 'error'); }
  },
  emergency: async form => {
    const fd = new FormData(form); const d = Object.fromEntries(fd);
    if (fd.has('fullDay')) { d.start = ''; d.end = ''; }
    form.querySelectorAll('.time-field input').forEach(i => { if (fd.has('fullDay')) i.value = ''; });
    if (!d.staffId) { patch(dialogBody(), emergencyFormHTML('اختر العضو.', d)); return; }
    const { err } = readRequestForm(form);
    if (Object.keys(err).length) { patch(dialogBody(), emergencyFormHTML(Object.values(err)[0], d)); return; }
    try {
      const r = await api('/api/admin/requests', jsonOpts('POST', d));
      await loadState(); closeDialog(); refreshAdmin();
      toast(`تم تسجيل ${r.id}.`, 'success');
      await A.subsPreview([r.id]);
    } catch (e) { toast(errText(e), 'error'); }
  },
  busy: async form => {
    const fd = new FormData(form); const d = Object.fromEntries(fd);
    const weekdays = d.repeat === 'weekly' ? fd.getAll('wd').map(Number) : [];
    const full = fd.has('fullDay');
    const start = full ? '' : d.start || '', end = full ? '' : d.end || '';
    const v = { staffId: d.staffId, type: d.type, repeat: d.repeat, weekdays, dateFrom: d.dateFrom, dateTo: d.dateTo, start, end, note: d.note, fullDay: full };
    const fail = m => patch(dialogBody(), busyFormHTML(m, v));
    if (!d.staffId) return fail('اختر العضو.');
    if (d.repeat === 'weekly' && !weekdays.length) return fail('اختر يومًا واحدًا على الأقل.');
    if (d.repeat === 'dates' && !d.dateFrom) return fail('حدد التاريخ.');
    if (!full && (!start || !end || start >= end)) return fail('حدد وقت بداية ونهاية صحيح، أو اختر «اليوم كاملًا».');
    if (d.dateTo && d.dateFrom && d.dateTo < d.dateFrom) return fail('تاريخ النهاية قبل البداية.');
    adm.busy.push({ id: uid('b'), staffId: d.staffId, type: d.type || 'other', weekdays, dateFrom: d.dateFrom || '', dateTo: d.dateTo || '', start, end, note: String(d.note || '').trim() });
    cache = null;
    if (await save('تمت الإضافة.')) { closeDialog(); refreshAdmin(); await reconcile(`تطبيق انشغال ${staffName(d.staffId)}`); }
  },

  staff: async form => {
    const fd = new FormData(form); const d = Object.fromEntries(fd);
    const name = String(d.name || '').trim();
    if (!name) return toast('الاسم مطلوب.', 'error');
    const id = form.dataset.id || uid('s');
    const p = { ...(idx().staff.get(id) || {}), id, name, title: String(d.title || '').trim(), category: d.category, dept: String(d.dept || '').trim(), phone: String(d.phone || '').trim(), code: d.code, canHead: fd.has('canHead') && headAllowed(d.title), canProctor: fd.has('canProctor'), canReserve: fd.has('canReserve'), active: fd.has('active'), factor: Math.min(3, Math.max(0.1, Number(d.factor) || 1)) };
    if (adm.staff.some(x => x.code === p.code && x.id !== id)) p.code = genCode();
    const i = adm.staff.findIndex(x => x.id === id);
    if (i >= 0) adm.staff[i] = p; else adm.staff.push(p);
    cache = null;
    if (await save('تم الحفظ.')) { closeDialog(); refreshAdmin(); await reconcile(`تحديث لجان ${p.name}`); }
  },
  import: async form => {
    const rows = String(new FormData(form).get('rows') || '').split(/\r?\n/).map(l => l.split(/\t|,|،/).map(x => x.trim())).filter(x => x[0])
      .map(([name, title = '', phone = '', dept = '']) => ({ name: name.replace(/\s+/g, ' '), title: fixTitle(title), phone: fixPhone(phone), dept }));
    const r = importStaffRows(rows, false);
    if (await save(`تم استيراد ${num(r.added)} عضو.`)) { closeDialog(); refreshAdmin(); }
  },

  room: async form => {
    const d = Object.fromEntries(new FormData(form)); const name = String(d.name || '').trim();
    if (!name || adm.rooms.some(r => r.name === name)) return toast('اسم القاعة فارغ أو موجود.', 'error');
    const room = { id: uid('r'), name, location: String(d.location || '').trim(), proctors: Math.max(0, parseInt(d.proctors, 10) || 0), classes: parseClasses(d.classes) };
    adm.rooms.push(room); syncRoomLocations(null, room);
    if (await save('تمت الإضافة.')) refreshAdmin();
  },

  rules: async form => {
    const d = rulesDraft(form);
    if (!d.headTitles.length && !(await ask('لم تختر أي وظيفة لرئاسة اللجنة — سيُسمح لأي عضو مُفعَّل له «رئيس لجنة فرعية». متابعة؟', 'متابعة', false))) return;
    adm.settings = { ...adm.settings, maxGap: d.maxGap, maxPerDay: d.maxPerDay, relax: d.relax, publicNames: d.publicNames, headTitles: d.headTitles };
    let enabled = 0;
    adm.staff.forEach(p => {
      if (p.canHead && !headAllowed(p.title)) p.canHead = false;
      if (d.enableHeads && d.headTitles.length && p.active !== false && !p.canHead && headAllowed(p.title)) { p.canHead = true; enabled++; }
    });
    cache = null;
    if (await save(`تم حفظ القواعد${enabled ? ` وتفعيل الرئاسة لـ ${num(enabled)} عضو` : ''}.`)) { pub.settings = { ...pub.settings, publicNames: d.publicNames }; refreshAdmin(); }
  },

  password: async form => {
    const d = Object.fromEntries(new FormData(form));
    try { await api('/api/admin/password', jsonOpts('POST', d)); form.reset(); toast('تم تغيير كلمة المرور.', 'success'); } catch (e) { toast(e.code === 'badpass' ? 'كلمة المرور الحالية غير صحيحة.' : errText(e), 'error'); }
  },
  user: async form => {
    const d = Object.fromEntries(new FormData(form));
    try { await api('/api/admin/users', jsonOpts('POST', d)); users = await api('/api/admin/users'); refreshAdmin(); toast('تمت إضافة الحساب.', 'success'); } catch (e) { toast(errText(e), 'error'); }
  }
});

Object.assign(C, {
  rulesLive: () => rulesLive(),
  gapPreset: el => { const f = el.closest('form'); f.maxGap.value = el.value; rulesLive(); },
  perDayPreset: el => { const f = el.closest('form'); f.maxPerDay.value = el.value; rulesLive(); },
  multiPick: () => { const box = $('#head-multi'); if (!box) return; setTimeout(rulesLive, 0); const v = [...box.querySelectorAll('input[name=headTitle]:checked')].map(i => i.value); box.querySelector('.multi-value').innerHTML = v.length ? v.map(t => `<span class="pill s-new">${esc(t)}</span>`).join(' ') : '<span class="muted">اختر الوظائف…</span>'; },
  logoFile: async el => {
    const file = el.files?.[0]; if (!file) return;
    try { const logo = await readLogo(file); adm.settings.site = { ...(adm.settings.site || {}), logo }; if (await save('تم رفع اللوجو.')) { pub.settings.site = adm.settings.site; render(); } }
    catch (e) { toast(e.message === 'big' ? 'حجم الصورة كبير (الحد 3 ميجا).' : 'تعذرت قراءة الصورة.', 'error'); }
  },
  sound: el => { try { localStorage.setItem('legan-sound', el.checked ? 'on' : 'off'); } catch { /* ignore */ } if (el.checked) chime(); },
  busyRepeat: el => { const f = el.closest('form'); f.classList.toggle('repeat-weekly', el.value === 'weekly'); f.classList.toggle('repeat-dates', el.value === 'dates'); },
  fullDay: el => { el.closest('form').querySelectorAll('.time-field input').forEach(i => { i.disabled = el.checked; if (el.checked) i.value = ''; }); },
  importFile: async el => {
    const file = el.files?.[0]; if (!file) return;
    try {
      const sheets = (await SheetReader.readSheetFile(file)).filter(x => x.rows.some(r => r.some(Boolean)));
      if (!sheets.length) throw new Error('empty');
      let si = 0, best = -1;
      sheets.forEach((sh, i) => { const d = detectImport(sh.rows); const sc = d.score * 1000 + sh.rows.length; if (sc > best) { best = sc; si = i; } });
      const d = detectImport(sheets[si].rows);
      ui.imp = { file: file.name, sheets, si, hr: d.hr, map: d.map, update: false };
      patch(dialogBody(), importPreviewHTML());
    } catch (e) {
      const m = { xls: 'صيغة .xls القديمة غير مدعومة. افتح الملف في Excel واحفظه بصيغة .xlsx.', browser: 'المتصفح قديم ولا يدعم قراءة Excel. استخدم Chrome أو Edge حديث، أو احفظ الملف CSV.', notzip: 'الملف ليس Excel صالحًا (.xlsx).', empty: 'الملف فارغ.' };
      patch(dialogBody(), importFormHTML(m[e.message] || 'تعذرت قراءة الملف.'));
    }
  },
  impSheet: el => { const I = ui.imp; I.si = Number(el.value); const d = detectImport(I.sheets[I.si].rows); I.hr = d.hr; I.map = d.map; patch(dialogBody(), importPreviewHTML()); },
  impMap: el => { ui.imp.map[el.dataset.field] = el.value === '' ? undefined : Number(el.value); patch(dialogBody(), importPreviewHTML()); },
  impUpdate: el => { ui.imp.update = el.checked; patch(dialogBody(), importPreviewHTML()); },
  roomField: async el => {
    const r = adm.rooms.find(x => x.id === el.dataset.id); if (!r) return;
    const f = el.dataset.field; const old = r.name;
    if (f === 'name') { const v = el.value.trim(); if (!v || adm.rooms.some(x => x.name === v && x.id !== r.id)) { el.value = r.name; return toast('اسم القاعة فارغ أو مكرر.', 'error'); } r.name = v; }
    else if (f === 'location') r.location = el.value.trim();
    else if (f === 'proctors') r.proctors = Math.max(0, parseInt(el.value, 10) || 0);
    else if (f === 'classes') { r.classes = parseClasses(el.value); el.value = classesInput(r.classes); }
    syncRoomLocations(old, r); cache = null;
    await save('تم الحفظ.');
  },
  roomCount: async el => { const r = adm.rooms.find(x => x.id === el.dataset.id); if (!r) return; r.proctors = Math.max(0, parseInt(el.value, 10) || 0); await save('تم الحفظ.'); },
  restore: async el => {
    const file = el.files?.[0]; if (!file) return;
    let data; try { data = JSON.parse(await file.text()); } catch { return toast('ملف غير صالح.', 'error'); }
    if (!Array.isArray(data.staff) || !Array.isArray(data.sessions) || !Array.isArray(data.assignments)) return toast('الملف ليس نسخة احتياطية من لِجان.', 'error');
    if (!(await ask('استبدال الجدول الحالي بالكامل بهذه النسخة؟ (الطلبات الحالية تبقى كما هي)', 'استرجاع'))) return;
    const rev = adm.rev;
    Object.assign(adm, { settings: data.settings || adm.settings, staff: data.staff, rooms: data.rooms || [], sessions: data.sessions, assignments: data.assignments, busy: data.busy || [], rev });
    cache = null;
    if (await save('تم الاسترجاع.')) refreshAdmin(); else { await loadState(); refreshAdmin(); }
  }
});

Object.assign(I, {
  rulesLive: () => rulesLive(),
  multiFilter: el => { const t = norm(el.value); el.closest('.multi-panel').querySelectorAll('.multi-list label').forEach(l => { l.hidden = !!t && !l.dataset.t.includes(t); }); },
  codeSearch: debounce(el => { ui.codeTerm = el.value; patch($('#code-rows'), codeRows()); }, 200),
  staffTitle: el => { const ok = headAllowed(el.value); const box = $('#head-check'); if (!box) return; const cb = box.querySelector('input'); cb.disabled = !ok; if (!ok) cb.checked = false; box.classList.toggle('is-disabled', !ok); },
  staffSearch: debounce(el => { ui.staffTerm = el.value; patch($('#staff-rows'), staffRows()); }, 200),
  busySearch: debounce(el => { ui.busyTerm = el.value; const t = document.createElement('div'); t.innerHTML = busyTab(); patch($('#busy-rows'), t.querySelector('#busy-rows').innerHTML); }, 220),
  schedSearch: debounce(el => { ui.schedTerm = el.value; patch($('#sched-list'), schedListHTML()); }, 250),
  reqSearch: debounce(el => { ui.reqTerm = el.value; patch($('#req-list'), reqListHTML()); }, 220),
  fairSearch: debounce(el => { ui.fairTerm = el.value; patch($('#fair-rows'), fairRows()); }, 200),
  gsearch: debounce(el => { $('#gresults').innerHTML = gresultsHTML(el.value); }, 150),
  selFilter: el => { const sel = el.closest('form')?.querySelector(`select[name="${CSS.escape(el.dataset.target)}"]`); if (!sel) return; const cur = sel.value; sel.innerHTML = staffOptions(cur, el.value); const opts = [...sel.options].filter(o => o.value); if (!cur && opts.length === 1) sel.value = opts[0].value; },
  pickSearch: debounce(el => { if (!pickCtx) return; const tmp = document.createElement('div'); tmp.innerHTML = pickerHTML(pickCtx.s, pickCtx.role, pickCtx.room, pickCtx.replace, el.value); patch($('#cand-list'), tmp.querySelector('#cand-list').innerHTML); }, 150)
});

// Close the global search results when clicking elsewhere or pressing Escape inside it.
document.addEventListener('click', e => { if (!e.target.closest('.gsearch')) { const r = $('#gresults'); if (r) r.innerHTML = ''; } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.matches('[data-input=gsearch]')) { e.target.value = ''; $('#gresults').innerHTML = ''; } });
// Close an open multi-select when clicking outside it or pressing Escape.
document.addEventListener('click', e => { $$('details.multi[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; }); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $$('details.multi[open]').forEach(d => { d.open = false; }); });
