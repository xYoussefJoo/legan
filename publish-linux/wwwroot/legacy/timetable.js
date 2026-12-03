/* LEGAN — exam timetabling page: choose the scope (whole faculty / years / departments / grades), the exam
   days and the spacing rule, place every subject on a day and time, review, then create the exams.
   Invigilators are assigned afterwards in «توزيع المراقبين». Engine: ttengine.js (TT). */
'use strict';

const GENERAL_RX = /انجليز|إنجليز|الماني|ألماني|فرنس|english|german|french|حقوق|ريادة|مهارات|ثقاف|قضايا|عربية|لغة|اخلاقيات|أخلاقيات|تفكير|بيئة/i;
const levelOf = g => String(g || '').trim().split(/\s+/)[0] || 'بدون';
const deptOf = g => String(g || '').trim().split(/\s+/).slice(1).join(' ') || 'عام';
const subType = s => s.type || (GENERAL_RX.test(s.name) ? 'general' : 'major');
const subHours = s => {
  if (Number(s.hours) > 0) return Number(s.hours);
  const ex = adm.sessions.find(x => x.subjectId === s.id || (x.subject === s.name && x.grade === s.grade));
  return ex ? Math.max(0.5, (TT.toMin(ex.end) - TT.toMin(ex.start)) / 60) : 2;
};
const DURATIONS = [[0.5, 'نص ساعة'], [1, 'ساعة'], [1.5, 'ساعة ونص'], [2, 'ساعتين'], [2.5, 'ساعتين ونص'], [3, '3 ساعات']];
const durSelect = (h, attrs) => { const v = DURATIONS.reduce((b, d) => Math.abs(d[0] - h) < Math.abs(b - h) ? d[0] : b, 2); return `<select ${attrs}>${DURATIONS.map(([n, l]) => `<option value="${n}" ${n === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`; };
// Exam round: which term and which kind of exam is being timetabled.
const ROUND_TERMS = ['الفصل الأول', 'الفصل الثاني', 'الدور الثاني', 'الفصل الصيفي'];
const ROUND_KINDS = ['أعمال السنة', 'نهاية الفصل الدراسي'];
const roundHasKind = term => term === 'الفصل الأول' || term === 'الفصل الثاني';
const roundLabel = t => roundHasKind(t.term) ? `${t.kind === 'أعمال السنة' ? 'امتحانات أعمال السنة' : 'امتحانات نهاية الفصل الدراسي'} — ${t.term}` : t.term === 'الدور الثاني' ? 'امتحانات الدور الثاني' : 'امتحانات الفصل الصيفي';
const TT_RULES = [
  ['gap', 'يوم راحة بين مواد التخصص', 'مادتين تخصص لنفس الفرقة بينهم يوم امتحانات على الأقل — المواد الثقافية تتحط في الأيام اللي بينهم.'],
  ['alternate', 'تبادل تخصص / ثقافي', 'يحاول يخلي يوم تخصص بعده يوم ثقافي، من غير ما يمنع لو مفيش بديل.'],
  ['generalFirst', 'الثقافي أولًا ثم التخصص', 'المواد العامة والثقافية في أول الامتحانات، ومواد التخصص بعدها.'],
  ['none', 'بدون قاعدة', 'توزيع متساوٍ للمواد على الأيام فقط.']
];
function ttState() {
  if (!ui.tt) {
    const days = [...new Set(adm.sessions.map(s => s.date))].sort();
    ui.tt = Object.assign({ term: 'الفصل الأول', kind: 'نهاية الفصل الدراسي', scope: 'all', picks: [], from: days[0] || todayISO(), to: days.at(-1) || todayISO(), off: [5], holidays: [], dayStart: '09:00', dayEnd: '15:00', brk: 30, maxSame: 60, rule: 'gap', excluded: [], rooms: {} }, adm.settings.tt || {});
    if (!ui.tt.rooms) ui.tt.rooms = {};
    ui.ttRes = null;
  }
  return ui.tt;
}
function scopeGrades() {
  const t = ttState(); const all = [...new Set(subjects().map(s => s.grade).filter(Boolean))].sort(gradeCmp);
  if (t.scope === 'all' || !t.picks.length) return t.scope === 'all' ? all : [];
  if (t.scope === 'level') return all.filter(g => t.picks.includes(levelOf(g)));
  if (t.scope === 'dept') return all.filter(g => t.picks.includes(deptOf(g)));
  return all.filter(g => t.picks.includes(g));
}
function termMatch(s) {
  const t = ttState().term; if (t === 'الدور الثاني') return true;                       // resits: subjects of both terms
  if (t === 'الفصل الصيفي') return s.term === 'الفصل الصيفي' || !subjects().some(x => x.term === 'الفصل الصيفي');
  return !s.term || s.term === t;
}
function scopeSubjects() { const gs = new Set(scopeGrades()); return subjects().filter(s => gs.has(s.grade) && termMatch(s)); }
// The exam row a new timetable entry copies its rooms / heads / reserves from.
const ttTemplate = (sub, pool = adm.sessions) => pool.find(x => x.subjectId === sub.id) || pool.find(x => x.subject === sub.name && x.grade === sub.grade) || adm.sessions.find(x => x.subject === sub.name);
const ttDefRooms = () => adm.rooms[0] ? [{ name: adm.rooms[0].name, location: adm.rooms[0].location || '', proctors: adm.rooms[0].proctors || 2, classes: [...(adm.rooms[0].classes || [])] }] : [];
/* ---------- Halls per grade ---------- */
// Default: the hall combination the grade used most often before.
function ttDefaultHalls(g) {
  const c = new Map();
  const ex = new Map();                                    // one exam can be split into a row per hall
  adm.sessions.filter(s => s.grade === g).forEach(s => { const k = norm(s.subject) + '|' + s.date + '|' + s.start; ex.set(k, [...(ex.get(k) || []), ...(s.rooms || []).map(r => r.name).filter(Boolean)]); });
  ex.forEach(list => { const k = [...new Set(list)].sort().join('|'); if (k) c.set(k, (c.get(k) || 0) + 1); });
  const best = [...c.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0].split('|').filter(n => adm.rooms.some(r => r.name === n)) : [];
}
const ttHalls = g => { const t = ttState(); return Array.isArray(t.rooms[g]) ? t.rooms[g] : ttDefaultHalls(g); };
// The room objects a grade's exam will use (keeps the proctors / classes it had in that hall before).
function ttHallObjs(g) {
  return ttHalls(g).map(n => { const prev = adm.sessions.filter(s => s.grade === g).flatMap(s => s.rooms || []).find(r => r.name === n); const def = adm.rooms.find(r => r.name === n) || {};
    return prev ? JSON.parse(JSON.stringify(prev)) : { name: n, location: def.location || '', proctors: def.proctors || 2, classes: [...(def.classes || [])] }; });
}
const ttHallSeats = g => ttHallObjs(g).reduce((t, r) => t + (Number(r.proctors) || 0), 0);
const ttRoomDays = () => Object.fromEntries(adm.rooms.filter(r => Array.isArray(r.days) && r.days.length && r.days.length < 7).map(r => [r.name, r.days]));
function ttDemand(sub) { const tp = ttTemplate(sub); const s = { heads: tp ? tp.heads : 1, reserves: tp ? tp.reserves : 1, rooms: ttHallObjs(sub.grade).length ? ttHallObjs(sub.grade) : (tp ? tp.rooms : ttDefRooms()) }; const sl = Sched.slotsFor(s); return { need: sl.length, needH: sl.filter(x => x.role === 'head').length }; }
// How many invigilators can work at the same moment (kept 5% spare for excuses on the day).
function ttCapacity() {
  const act = adm.staff.filter(eligible);
  return { cap: Math.floor(act.length * 0.95), capH: Math.floor(act.filter(p => p.canHead && headAllowed(p.title)).length * 0.95) };
}
function ttUnits() {
  const t = ttState(); const map = new Map();
  for (const s of scopeSubjects()) {
    if (t.excluded.includes(s.id)) continue;
    const k = s.name.trim() + '|' + levelOf(s.grade);           // same subject, same year → one shared exam
    if (!map.has(k)) map.set(k, { id: k, name: s.name, grades: [], subs: [], major: subType(s) === 'major', minutes: 0 });
    const u = map.get(k); u.grades.push(s.grade); u.subs.push(s); u.minutes = Math.max(u.minutes, Math.round(subHours(s) * 60));
    const dm = ttDemand(s); u.need = (u.need || 0) + dm.need; u.needH = (u.needH || 0) + dm.needH;
    if (subType(s) === 'major') u.major = true;
    u.rooms = [...new Set([...(u.rooms || []), ...ttHalls(s.grade)])];
  }
  return [...map.values()];
}

function timetableTab() {
  if (!subjects().length) return `<section class="panel"><div class="empty"><strong>محتاج المواد الأول</strong><p class="muted">جدولة الامتحانات بتشتغل على قائمة المواد (كل مادة بفرقتها وأستاذها). أضف المواد أو استخرجها من الامتحانات.</p><a class="btn" href="#admin/subjects">${ic('book')} الذهاب إلى المواد</a></div></section>`;
  const t = ttState();
  const all = [...new Set(subjects().map(s => s.grade).filter(Boolean))];
  const options = t.scope === 'level' ? [...new Set(all.map(levelOf))] : t.scope === 'dept' ? [...new Set(all.map(deptOf))] : t.scope === 'grade' ? all : [];
  const grades = scopeGrades(), subs = scopeSubjects(), units = ttUnits();
  const days = TT.examDays(t.from, t.to, t.off, t.holidays);
  const cur = ui.ttSec || 1;
  const step = (n, title, sub, body) => `<section class="panel tt-step" id="tt-step-${n}" ${n === cur ? '' : 'hidden'}><header class="tt-h"><span class="tt-n">${num(n)}</span><div><h2>${title}</h2><p class="muted">${sub}</p></div></header>${body}</section>`;
  const majors = units.filter(u => u.major).length;
  const ruleL = (TT_RULES.find(r => r[0] === t.rule) || [, 'بدون قاعدة'])[1];
  const ready = units.length && days.length;
  const row = (icon, k, v, n) => `<a class="ts-row" href="#tt-step-${n}" data-act="ttJump" data-id="${n}">${ic(icon)}<span class="ts-k">${k}</span><span class="ts-v">${v}</span></a>`;
  const side = `<aside class="tt-side"><div class="ts-card"><h3>ملخص الجدولة</h3>
      ${row('file', 'الامتحانات', esc(roundLabel(t)), 1)}
      ${row('users', 'النطاق', `${num(grades.length)} فرقة`, 2)}
      ${row('book', 'المواد', `${num(subs.length)} مادة ← ${num(units.length)} امتحان`, 4)}
      ${row('calendar', 'الأيام', days.length ? `${num(days.length)} يوم <small>${esc(fmtDayShort(days[0]))} – ${esc(fmtDayShort(days.at(-1)))}</small>` : '<span class="bad-text">مش محددة</span>', 3)}
      ${row('clock', 'اليوم', `${esc(fmtTime(t.dayStart))} – ${esc(fmtTime(t.dayEnd))}`, 3)}
      ${row('swap', 'الفواصل', `استراحة ${esc(fmtDuration(Number(t.brk) || 0) || '0')}، انتظار ${t.maxSame === '' ? 'بدون حد' : esc(fmtDuration(Number(t.maxSame ?? 60)))}`, 3)}
      ${row('door', 'القاعات', (() => { const miss = grades.filter(g => !ttHalls(g).length).length; return miss ? `<span class="bad-text">${num(miss)} فرقة من غير قاعة</span>` : `${num(new Set(grades.flatMap(ttHalls)).size)} قاعة`; })(), 5)}
      ${row('sliders', 'الترتيب', esc(ruleL), 6)}
      <div class="ts-mix"><span style="--w:${units.length ? (majors / units.length) * 100 : 0}%"></span></div><div class="ts-mix-l"><span><i class="lg major"></i> ${num(majors)} تخصص</span><span><i class="lg general"></i> ${num(units.length - majors)} ثقافي</span></div>
      <button class="btn big block" ${ready ? '' : 'disabled'}>${ic('bolt')} إنشاء جدول الامتحانات</button>
      <p class="ts-hint">${!units.length ? 'اختار فرق فيها مواد.' : !days.length ? 'حدد أيام الامتحانات.' : 'النتيجة هتظهر في صفحة المراجعة، ومفيش حاجة بتتحفظ قبل ما تعتمد.'}</p></div>
      ${adm.sessions.some(x => !isPast(x)) ? `<button type="button" class="ts-link" data-act="ttCurrent">${ic('shield')}<span><b>عندك جدول حالي؟</b><small>راجعه ووزّع المراقبين عليه من غير جدولة جديدة</small></span></button>` : ''}</aside>`;
  return `<form data-form="ttGo" novalidate><div class="tt-layout"><div class="tt-main">${ttSecBar(cur, { grades, units, days, t })}
  ${step(1, 'الفصل الدراسي ونوع الامتحان', 'الجدول ده لأنهي امتحانات؟ المواد بتتفلتر حسب الفصل اللي بتتدرس فيه.', `<div class="form-grid round-grid">
      <label class="field"><span>الفصل الدراسي</span><select name="term" data-change="ttField">${ROUND_TERMS.map(x => { const n = subjects().filter(s => x === 'الدور الثاني' || (x === 'الفصل الصيفي' ? s.term === x : (!s.term || s.term === x))).length; return `<option value="${x}" ${x === t.term ? 'selected' : ''}>${x} — ${n ? num(n) + ' مادة' : 'مفيش مواد'}</option>`; }).join('')}</select></label>
      ${roundHasKind(t.term) ? `<label class="field"><span>نوع الامتحان</span><select name="kind" data-change="ttField">${ROUND_KINDS.map(x => `<option ${x === t.kind ? 'selected' : ''}>${x === 'أعمال السنة' ? 'أعمال السنة (منتصف الفصل)' : 'اختبار نهاية الفصل الدراسي'}</option>`.replace(`<option ${x === t.kind ? 'selected' : ''}>`, `<option value="${x}" ${x === t.kind ? 'selected' : ''}>`)).join('')}</select></label>` : `<div class="round-note">${t.term === 'الدور الثاني' ? 'الدور الثاني بيشمل مواد الفصلين — شيل من الخطوة ٤ المواد اللي مفيهاش طلاب دور تاني.' : 'مواد الفصل الصيفي بس (لو مفيش مواد متعلّمة صيفي، كل المواد بتظهر).'}</div>`}
      <div class="round-chip">${ic('calendar')}<b>${roundLabel(t)}</b></div></div>`)}
  ${step(2, 'النطاق', 'هتجدول امتحانات مين؟', `<div class="tt-scope"><div class="tt-scope-main"><div class="scope-cards">${[['all', 'الكلية كلها', 'كل الفرق في كل الأقسام', 'grid', `${num(all.length)} فرقة`], ['level', 'حسب السنة', 'سنة أو أكتر بكل أقسامها', 'calendar', `${num(new Set(all.map(levelOf)).size)} سنوات`], ['dept', 'حسب القسم', 'قسم أو أكتر بكل سنينه', 'book', `${num(new Set(all.map(deptOf)).size)} أقسام`], ['grade', 'فرق محددة', 'تختار الفرق واحدة واحدة', 'users', `${num(all.length)} فرقة متاحة`]].map(([v, l, d, icon, n]) => `<label class="sc-card${t.scope === v ? ' on' : ''}"><input type="radio" name="scope" value="${v}" ${t.scope === v ? 'checked' : ''} data-change="ttScope"><span class="sc-ic">${ic(icon)}</span><b>${l}</b><small>${d}</small><em>${n}</em></label>`).join('')}</div>
    ${options.length ? `<p class="pick-hint">${t.picks.length ? 'المختار:' : `اختار ${t.scope === 'level' ? 'سنة' : t.scope === 'dept' ? 'قسم' : 'فرقة'} أو أكتر:`}</p><div class="pick-chips">${options.sort(t.scope === 'level' ? (a, b) => gradeCmp(a, b) : t.scope === 'dept' ? deptCmp : gradeCmp).map(o => `<label class="${t.picks.includes(o) ? 'on' : ''}"><input type="checkbox" value="${esc(o)}" ${t.picks.includes(o) ? 'checked' : ''} data-change="ttPick">${esc(o)}</label>`).join('')}</div>` : '<p class="pick-hint">كل فرق الكلية هتدخل في الجدولة.</p>'}</div>
    <div class="tt-scope-sum"><div><b>${grades.length ? num(grades.length) : '—'}</b><small>فرقة</small></div><div><b>${subs.length ? num(subs.length) : '—'}</b><small>مادة</small></div><div><b>${units.length ? num(units.length) : '—'}</b><small>امتحان بعد دمج المشترك</small></div></div></div>`)}
  ${step(3, 'الأيام والمواعيد', 'فترة الامتحانات، أيام الإجازة، وبداية ونهاية اليوم.', `<div class="tt-when">
      <div class="tw-card"><h4>${ic('calendar')} فترة الامتحانات</h4><div class="tw-2">
        <label class="field"><span>من يوم</span><input type="date" name="from" value="${esc(t.from)}" data-change="ttField"></label>
        <label class="field"><span>إلى يوم</span><input type="date" name="to" value="${esc(t.to)}" data-change="ttField"></label></div></div>
      <div class="tw-card"><h4>${ic('clock')} مواعيد اليوم</h4><div class="tw-2">
        <label class="field"><span>بداية أول امتحان</span><input type="time" name="dayStart" value="${esc(t.dayStart)}" data-change="ttField"></label>
        <label class="field"><span>آخر نهاية امتحان</span><input type="time" name="dayEnd" value="${esc(t.dayEnd)}" data-change="ttField"></label></div></div>
      <div class="tw-card"><h4>${ic('swap')} بين امتحانين لنفس الفرقة</h4><div class="tw-2">
        <label class="field"><span>استراحة لا تقل عن</span><select name="brk" data-change="ttField">${BRK_OPTS.map(([v, l]) => `<option value="${v}" ${Number(t.brk) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field"><span>انتظار لا يزيد عن</span><select name="maxSame" data-change="ttField">${MAX_SAME.map(([v, l]) => `<option value="${v}" ${String(t.maxSame ?? 60) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
        <p class="tw-hint">لو الفرقة عندها امتحانين في يوم، يبقوا ورا بعض.</p></div>
    </div>
    <div class="tw-card tw-off"><div class="tw-off-grid">
      <div class="tw-sec"><h4>${ic('calendar')} الإجازة الأسبوعية <small>الأيام اللي مفيهاش امتحانات</small></h4>
        <div class="wk-row">${WEEKDAYS_AR.map(([d, n]) => `<label class="${t.off.includes(d) ? 'on' : ''}"><input type="checkbox" value="${d}" ${t.off.includes(d) ? 'checked' : ''} data-change="ttOff"><span>${n}</span></label>`).join('')}</div></div>
      <div class="tw-sec"><h4>${ic('bell')} إجازات رسمية <small>أيام معيّنة في الفترة</small></h4>
        <div class="hol-add"><input type="date" id="tt-hol" class="hol-input" min="${esc(t.from)}" max="${esc(t.to)}"><button type="button" class="btn outline" data-act="ttHolAdd">${ic('plus')} إضافة</button></div>
        <div class="hol-list">${t.holidays.length ? t.holidays.map(h => `<span class="hol">${esc(fmtDayShort(h))}<button type="button" data-act="ttHolDel" data-id="${esc(h)}" aria-label="حذف">×</button></span>`).join('') : '<small class="muted">مفيش إجازات رسمية متضافة.</small>'}</div></div>
    </div></div>
    <p class="tt-days">${ic('calendar')} <span><b>${num(days.length)}</b> يوم امتحانات</span>${days.length ? `<span class="muted">من ${esc(fmtDay(days[0]))} إلى ${esc(fmtDay(days.at(-1)))}</span>` : ''}</p>`)}
  ${step(4, 'المواد ونوعها ومدتها', 'نوع كل مادة (تخصص أو ثقافي/عام) ومدتها. المادة المشتركة بين أقسام نفس السنة بتتعمل في نفس الوقت.', !units.length ? ttEmptyHTML() : `<details class="tt-subs-box"${ui.ttSubsOpen ? ' open' : ''} data-key="ttsubs"><summary><span class="tsb-n"><b>${num(units.length)}</b> امتحان</span><span class="pill s-info">${num(majors)} تخصص</span><span class="pill s-ok">${num(units.length - majors)} ثقافي / عام</span>${t.excluded.length ? `<span class="pill s-warn">${num(t.excluded.length)} مستبعدة</span>` : ''}<span class="tsb-act">${ic('edit')} مراجعة وتعديل الأنواع والمدد</span></summary>${ttSubjectsTable(units)}</details>`)}
  ${step(5, 'القاعات', 'كل فرقة بتمتحن في أنهي قاعات. القاعة مش بتاخد امتحانين مختلفين في نفس الوقت، وبتتراعى أيام إتاحتها.', ttHallsHTML(grades))}
  ${step(6, 'ترتيب مواد التخصص', 'اختار القاعدة اللي تناسبكم. في كل الأحوال: الفرقة متمتحنش مادتين تخصص في نفس اليوم، وبحد أقصى امتحانين لو واحد منهم ثقافي.', `<div class="rule-cards">${TT_RULES.map(([v, l, d]) => `<label class="${t.rule === v ? 'on' : ''}"><input type="radio" name="rule" value="${v}" ${t.rule === v ? 'checked' : ''} data-change="ttField"><b>${l}</b><small>${d}</small></label>`).join('')}</div>`)}
  ${ttSecNav(cur, ready)}</div>${side}</div></form>`;
}
function ttSubjectsTable(units) {
  if (!units.length && !scopeSubjects().length) return '<p class="muted">اختار نطاق فيه مواد.</p>';
  const t = ttState();
  const rows = [...scopeSubjects()].sort((a, b) => gradeCmp(a.grade, b.grade) || a.name.localeCompare(b.name, 'ar'));
  const shared = new Map(); units.forEach(u => u.subs.forEach(s => shared.set(s.id, u.grades.length)));
  return `<div class="table-wrap tt-subs"><table class="stack-table"><thead><tr><th>ضمن الجدولة</th><th>المادة</th><th>الفرقة</th><th>النوع</th><th>المدة</th></tr></thead><tbody>${rows.map(s => `<tr class="${t.excluded.includes(s.id) ? 'off' : ''}"><td data-label="ضمن الجدولة"><input type="checkbox" ${t.excluded.includes(s.id) ? '' : 'checked'} data-change="ttInc" data-id="${esc(s.id)}" aria-label="ضمن الجدولة"></td>
    <td data-label="المادة"><b>${esc(s.name)}</b>${shared.get(s.id) > 1 ? ` <span class="pill s-info">مشتركة مع ${num(shared.get(s.id) - 1)}</span>` : ''}</td><td data-label="الفرقة">${esc(s.grade)}</td>
    <td data-label="النوع"><div class="seg sm">${[['major', 'تخصص'], ['general', 'ثقافي / عام']].map(([v, l]) => `<button type="button" class="${subType(s) === v ? 'on' : ''}" data-act="ttType" data-id="${esc(s.id)}" data-v="${v}">${l}</button>`).join('')}</div></td>
    <td data-label="المدة">${durSelect(subHours(s), `data-change="ttHours" data-id="${esc(s.id)}" aria-label="مدة الامتحان"`)}</td></tr>`).join('')}</tbody></table></div>`;
}
function ttResultHTML(r) {
  const t = ttState();
  const grades = [...new Set(r.placed.flatMap(p => p.unit.grades).concat(r.failed.flatMap(u => u.grades)))].sort(gradeCmp);
  const usedDays = r.days.filter((d, i) => r.placed.some(p => p.di === i));
  const cell = (g, d) => r.placed.filter(p => p.date === d && p.unit.grades.includes(g)).map(p => `<button type="button" class="tt-cell ${p.unit.major ? 'major' : 'general'}${p.manual ? ' manual' : ''}" data-act="ttSlots" data-id="${esc(p.unit.id)}" title="اضغط لنقل المادة لمكان تاني"><b>${esc(p.unit.name)}</b><small>${esc(fmtTime(p.start))} – ${esc(fmtTime(p.end))}${p.manual ? '، يدوي' : ''}</small><small class="tc-halls">${esc(ttHalls(g).join('، ') || 'من غير قاعة')}</small></button>`).join('');
  const issues = TT.check(r, t);
  return `<section class="panel tt-result"><div class="panel-head"><div><h2>${ic('check')} جدول ${roundLabel(t)}</h2><p class="muted">راجع توزيع المواد على الأيام قبل الاعتماد.</p></div>
</div>
    <div class="tt-sum">${stat('امتحانات مجدولة', num(r.placed.length))}${stat('لم تُجدول', num(r.failed.length), r.failed.length > 0)}${stat('أيام مستخدمة', num(usedDays.length))}${stat('مخالفات للقواعد', num(issues.length), issues.length > 0)}</div>
    ${r.failed.length ? ttFailedHTML(r) : '<div class="ok-bar">' + ic('check') + ' كل المواد اتجدولت. تقدر تضغط على أي مادة في الجدول لو عايز تنقلها.</div>'}
    <div class="tt-legend"><span><i class="lg major"></i> مادة تخصص</span><span><i class="lg general"></i> مادة ثقافي / عام</span><span><i class="lg manual"></i> اتحطت يدوي</span><span class="muted">اضغط على أي مادة لنقلها</span></div>
    <div class="ds-wrap tt-grid-wrap"><table class="tt-table"><thead><tr><th>الفرقة</th>${usedDays.map(d => `<th>${esc(fmtDayShort(d))}</th>`).join('')}</tr></thead><tbody>${grades.map(g => `<tr><th>${esc(g)}</th>${usedDays.map(d => `<td>${cell(g, d)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
}
function ttDone(n) {
  if (!n) return ttVerifyHTML();
  return `<section class="panel tt-done"><span>${ic('check')}</span><div><h2>تم إنشاء ${num(n)} امتحان</h2><p class="muted">راجع الفحص تحت. لو كله سليم، الخطوة الجاية «توزيع المراقبين».</p></div></section>${ttVerifyHTML()}`;
}
/* ---------- Step 2 of the flow: verify the exam timetable, then distribute invigilators equally ---------- */
function ttVerify() {
  const S = adm.sessions.filter(s => !isPast(s)); const t = adm.settings.tt || ttState(); const B = Number(t.brk) || 0;
  const err = [], warn = [];
  const by = new Map(); S.forEach(s => { const k = s.grade + '|' + s.date; if (!by.has(k)) by.set(k, []); by.get(k).push(s); });
  for (const raw of by.values()) {
    // one exam may be split into several rows (rooms / parts): same subject = one exam
    const m = new Map(); raw.forEach(s => { const k = norm(s.subject); const x = m.get(k); if (!x) m.set(k, { ...s }); else { if (toMin(s.start) < toMin(x.start)) x.start = s.start; if (toMin(s.end) > toMin(x.end)) x.end = s.end; } });
    const l = [...m.values()];
    l.sort(byTime); const g = l[0].grade, d = fmtDayShort(l[0].date);
    if (l.length > 2) err.push(`${g} — ${d}: ${num(l.length)} امتحانات في يوم واحد`);
    if (l.filter(s => subjectTypeOf(s) === 'major').length > 1) err.push(`${g} — ${d}: مادتين تخصص في نفس اليوم`);
    for (let i = 1; i < l.length; i++) { const w = toMin(l[i].start) - toMin(l[i - 1].end); if (w < 0) err.push(`${g} — ${d}: «${l[i - 1].subject}» و«${l[i].subject}» متداخلين`); else if (w < B) warn.push(`${g} — ${d}: استراحة ${fmtDuration(w)} بس بين امتحانين`); }
  }
  for (const x of sameDayGaps()) err.push(`${x.a.grade} — ${fmtDayShort(x.a.date)}: انتظار ${fmtDuration(x.wait)} بين «${x.a.subject}» و«${x.b.subject}»`);
  S.filter(s => !(s.rooms || []).some(r => r.name && Number(r.proctors) > 0)).forEach(s => err.push(`«${s.subject}» (${s.grade}) — ${fmtDayShort(s.date)}: من غير قاعة أو مراقبين`));
  if (typeof closedRooms === 'function') S.filter(s => closedRooms(s).length).forEach(s => err.push(`«${s.subject}» — ${fmtDayShort(s.date)}: القاعة ${closedRooms(s).map(r => r.name).join('، ')} مش متاحة يومها`));
  if (typeof excuseCapacity === 'function') excuseCapacity().filter(x => x.short || x.shortH).forEach(x => err.push(`${fmtDayShort(x.date)} ${fmtTime(x.time)}: محتاجين ${num(x.need)} والمتاحين ${num(x.free)}${x.shortH ? ` (رؤساء لجان: محتاجين ${num(x.needH)} والمتاحين ${num(x.freeH)})` : ''}`));
  return { err: [...new Set(err)], warn: [...new Set(warn)], count: S.length, days: new Set(S.map(s => s.date)).size };
}
const subjectTypeOf = s => { const sub = (adm.subjects || []).find(x => x.id === s.subjectId) || (adm.subjects || []).find(x => x.name === s.subject && x.grade === s.grade); return sub ? subType(sub) : (GENERAL_RX.test(s.subject) ? 'general' : 'major'); };
function ttVerifyHTML() {
  const v = ttVerify(); const ok = !v.err.length;
  const list = (arr, cls) => `<ul class="tv-list ${cls}">${arr.slice(0, 30).map(x => `<li>${esc(x)}</li>`).join('')}${arr.length > 30 ? `<li class="muted">و${num(arr.length - 30)} غيرهم…</li>` : ''}</ul>`;
  return `<section class="panel tt-verify" id="tt-verify"><div class="panel-head"><h2>${ic('shield')} مراجعة جدول المواد والقاعات</h2><button type="button" class="btn outline sm" data-act="ttVerifyAgain">إعادة الفحص</button></div>
    <div class="stats compact">${stat('امتحانات قادمة', num(v.count))}${stat('أيام', num(v.days))}${stat('مشاكل لازم تتحل', num(v.err.length), v.err.length > 0)}${stat('ملاحظات', num(v.warn.length))}</div>
    <ul class="tv-checks"><li class="${v.err.some(e => e.includes('متداخلين') || e.includes('امتحانات في يوم') || e.includes('تخصص')) ? 'bad' : 'ok'}">مفيش فرقة عندها امتحانين في نفس الوقت، ولا أكتر من امتحانين في اليوم، ولا مادتين تخصص في يوم واحد</li>
      <li class="${v.err.some(e => e.includes('انتظار')) ? 'bad' : 'ok'}">لو فيه امتحانين في نفس اليوم يبقوا ورا بعض (أقصى انتظار ${esc(isFinite(maxSameMin()) ? fmtDuration(maxSameMin()) : 'بدون حد')})</li>
      <li class="${v.err.some(e => e.includes('قاعة') || e.includes('القاعة')) ? 'bad' : 'ok'}">كل امتحان ليه قاعة متاحة يومها وعدد مراقبين</li>
      <li class="${v.err.some(e => e.includes('محتاجين')) ? 'bad' : 'ok'}">عدد الأعضاء المتاحين يكفي كل فترة (بعد الأعذار والانشغالات)</li></ul>
    ${v.err.length ? `<h3 class="tv-h bad">${ic('alert')} لازم تتحل قبل التوزيع</h3>${list(v.err, 'bad')}<div class="row-actions"><a class="btn outline sm" href="#admin/issues">فتح المشاكل والأخطاء</a><a class="btn outline sm" href="#admin/schedule">تعديل الجدول</a></div>` : ''}
    ${v.warn.length ? `<h3 class="tv-h">ملاحظات</h3>${list(v.warn, 'warn')}` : ''}
    <div class="tv-go"><div><b>الخطوة الجاية: توزيع المراقبين</b><p class="muted">جدول المواد والقاعات جاهز. في صفحة «توزيع المراقبين» النظام بيوزّع الأعضاء بالتساوي بكل القواعد، وبعدها «الجدول النهائي».</p></div>
      <a class="btn big${ok ? '' : ' disabled'}" href="#admin/build" ${ok ? '' : 'aria-disabled="true" title="حل المشاكل الأول"'}>${ic('users')} توزيع المراقبين ←</a></div>
    </section>`;
}
function ttDistHTML(best, tried) {
  const L = Sched.loads({ ...adm }); const P = adm.staff.filter(eligible).map(p => L.get(p.id) || { min: 0, count: 0, roles: {} });
  const rng = f => { const v = P.map(f); return v.length ? [Math.min(...v), Math.max(...v)] : [0, 0]; };
  const heads = adm.staff.filter(p => eligible(p) && p.canHead && headAllowed(p.title)).map(p => (L.get(p.id)?.roles.head) || 0);
  const res = adm.staff.filter(p => eligible(p) && p.canReserve).map(p => (L.get(p.id)?.roles.reserve) || 0);
  const box = (label, [a, b], unit = '') => `<div class="stat${b - a > (unit ? 60 : 1) ? ' alert' : ''}"><small>${label}</small><strong>${unit ? `${hours(a)} – ${hours(b)} س` : `${num(a)} – ${num(b)}`}</strong><span class="muted">${b - a <= (unit ? 60 : 1) ? 'متساوي ✓' : `الفرق ${unit ? hours(b - a) + ' س' : num(b - a)}`}</span></div>`;
  return `<div class="ok-bar" style="margin-top:14px">${ic('check')} اتجرّب ${num(tried)} توزيع واتختار الأعدل — مؤشر التكافؤ <b>${num(Math.round(best.m?.score ?? 0))}</b> من ${num(100)}${best.unfilled ? ` · <span class="warn-text">${num(best.unfilled)} مكان من غير مراقب</span>` : ' · كل الأماكن متغطية'}</div>
    <div class="stats compact" style="margin-top:12px">${box('الساعات لكل عضو', rng(l => l.min), 'h')}${box('عدد اللجان لكل عضو', rng(l => l.count)).replace(/الفرق ([^<]+)/, 'الفرق $1 — علشان مدد الامتحانات مختلفة، والمساواة بالساعات')}${box('رئاسة اللجنة', heads.length ? [Math.min(...heads), Math.max(...heads)] : [0, 0])}${box('الاحتياطي', res.length ? [Math.min(...res), Math.max(...res)] : [0, 0])}</div>
    <div class="row-actions" style="margin-top:14px"><a class="btn" href="#admin/schedule">${ic('calendar')} الجدول النهائي</a><a class="btn outline" href="#admin/fairness">${ic('scale')} تفاصيل التكافؤ</a><a class="btn outline" href="#admin/archive">اعتماد وأرشفة</a></div>`;
}
Object.assign(A, {
  ttVerifyAgain: () => { cache = null; const el = $('#tt-verify'); if (el) el.outerHTML = ttVerifyHTML(); },
  ttDistribute: async el => {
    el.disabled = true; el.textContent = 'جارٍ تجربة التوزيعات…';
    await new Promise(r => setTimeout(r, 30));
    const SEEDS = [{}, { seed: 7 }, { seed: 13 }, { seed: 29 }, { seed: 101 }, { seed: 2027 }];
    const runs = SEEDS.map(x => runGeneration('all', todayISO(), '', x));
    const sc = g => [g.hard, g.unfilled, -(g.m?.score ?? 0), g.hours, g.headSpread + g.resSpread, g.gap];
    runs.sort((a, b) => { const x = sc(a), y = sc(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; });
    const best = runs[0];
    adm.assignments = best.res.assignments; cache = null;
    if (await save('تم توزيع المراقبين.', `توزيع المراقبين بعد جدولة الامتحانات (أفضل ${num(runs.length)} تجارب — التكافؤ ${Math.round(best.m?.score ?? 0)})`)) {
      const box = $('#tt-dist'); if (box) { box.innerHTML = ttDistHTML(best, runs.length); box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
      el.disabled = false; el.innerHTML = `${ic('swap')} أعد التوزيع`;
    } else { el.disabled = false; el.innerHTML = `${ic('users')} وزّع المراقبين بالتساوي`; }
  }
});

function ttRun() {
  const t = ttState();
  const units = ttUnits().map(u => ({ ...u }));
  ui.ttRes = TT.plan(units, TT.examDays(t.from, t.to, t.off, t.holidays), { ...t, ...ttCapacity(), roomDays: ttRoomDays() });
  ui.ttSugg = null; ttShow('result');
}
const ttRefresh = () => { ui.ttRes = null; refreshAdmin(); };
Object.assign(A, {
  ttType: el => { const s = subjects().find(x => x.id === el.dataset.id); if (s) { s.type = el.dataset.v; ui.ttDirty = true; ttRefresh(); } },
  ttHolAdd: () => { const v = $('#tt-hol')?.value; const t = ttState(); if (v && !t.holidays.includes(v)) { t.holidays.push(v); t.holidays.sort(); ttRefresh(); } },
  ttHolDel: el => { const t = ttState(); t.holidays = t.holidays.filter(h => h !== el.dataset.id); ttRefresh(); },
  ttRetry: () => ttRun(),
  ttApply: async () => {
    const r = ui.ttRes; if (!r || r.failed.length) return;
    const t = ttState(); const gs = new Set(scopeGrades());
    const rl = roundLabel(t);
    const oldSessions = adm.sessions.filter(s => gs.has(s.grade) && (!s.round || s.round === rl));
    const oldIds = new Set(oldSessions.map(s => s.id));
    const oldAsg = adm.assignments.filter(a => oldIds.has(a.sessionId)).length;
    if (oldSessions.length && !await ask(`«${rl}»: هيتم استبدال ${num(oldSessions.length)} امتحان حالي للفرق دي${oldAsg ? ` ومسح ${num(oldAsg)} تكليف مراقبة` : ''} بالجدول الجديد. تكمّل؟`, 'استبدال وإنشاء', false)) return;
    const template = sub => ttTemplate(sub, oldSessions.length ? oldSessions : adm.sessions);
    const def = ttDefRooms();
    const created = [];
    for (const p of r.placed) for (const sub of p.unit.subs) {
      const tp = template(sub);
      created.push({ id: uid('x'), round: rl, term: t.term, examType: roundHasKind(t.term) ? t.kind : t.term, date: p.date, start: p.start, end: p.end, grade: sub.grade, subject: sub.name, subjectId: sub.id, professorId: sub.professorId || '', place: ttHalls(sub.grade).join('، ') || tp?.place || '', heads: tp ? tp.heads : 1, reserves: tp ? tp.reserves : 1, rooms: ttHallObjs(sub.grade).length ? ttHallObjs(sub.grade) : (tp ? JSON.parse(JSON.stringify(tp.rooms)) : JSON.parse(JSON.stringify(def))) });
    }
    adm.sessions = adm.sessions.filter(s => !oldIds.has(s.id)).concat(created);
    const fit = typeof fitRoomsToDays === 'function' ? fitRoomsToDays(created) : { moved: [], stuck: [] };
    if (fit.moved.length || fit.stuck.length) toast(`القاعات: ${num(fit.moved.length)} امتحان اتنقل لقاعة متاحة يومها${fit.stuck.length ? `، و${num(fit.stuck.length)} محتاج قاعة (شوف المشاكل)` : ''}.`, fit.stuck.length ? 'error' : 'success');
    adm.assignments = adm.assignments.filter(a => !oldIds.has(a.sessionId));
    adm.settings.tt = { ...t }; adm.settings.examRound = rl;
    cache = null;
    if (await save(`تم إنشاء ${num(created.length)} امتحان.`, `جدولة الامتحانات: ${num(created.length)} امتحان على ${num(new Set(created.map(s => s.date)).size)} يوم`)) {
      ui.ttRes = null; ui.ttDirty = false; ui.ttDoneN = created.length; ttShow('done');
    }
  }
});
Object.assign(F, { ttGo: async () => { if (ui.ttDirty) { ui.ttDirty = false; await save('', 'تعديل نوع/مدة المواد'); } ttRun(); } });
Object.assign(C, {
  ttScope: el => { const t = ttState(); t.scope = el.value; t.picks = []; ttRefresh(); },
  ttPick: el => { const t = ttState(); t.picks = el.checked ? [...new Set([...t.picks, el.value])] : t.picks.filter(x => x !== el.value); ttRefresh(); },
  ttOff: el => { const t = ttState(); const d = Number(el.value); t.off = el.checked ? [...new Set([...t.off, d])] : t.off.filter(x => x !== d); ttRefresh(); },
  ttField: el => { const t = ttState(); t[el.name] = el.type === 'number' ? Number(el.value) || 0 : el.value; ttRefresh(); },
  ttInc: el => { const t = ttState(); t.excluded = el.checked ? t.excluded.filter(x => x !== el.dataset.id) : [...t.excluded, el.dataset.id]; ttRefresh(); },
  ttHours: el => { const s = subjects().find(x => x.id === el.dataset.id); if (s) { s.hours = Math.max(0.5, Math.min(3, Number(el.value) || 2)); ui.ttDirty = true; ui.ttRes = null; patch($('#tt-result'), ''); } }
});

// Tabs: «جدولة الامتحانات» first, then «توزيع المراقبين» (the existing build wizard).
TABS.splice(TABS.findIndex(t => t[0] === 'build'), 0, ['timetable', 'جدولة الامتحانات', 'grid']);
TABS.find(t => t[0] === 'build')[1] = 'توزيع المراقبين';
const _adminContent3 = adminContent;
// eslint-disable-next-line no-func-assign
adminContent = () => ui.tab === 'timetable' ? timetableTab() : _adminContent3();

// Subjects page: type and duration columns / fields.
const _subjectFormHTML = subjectFormHTML;
// eslint-disable-next-line no-func-assign
subjectFormHTML = (x, err) => {
  const html = _subjectFormHTML(x, err);
  const extra = `<label class="field"><span>نوع المادة</span><select name="type"><option value="major" ${!x || subType(x) === 'major' ? 'selected' : ''}>تخصص</option><option value="general" ${x && subType(x) === 'general' ? 'selected' : ''}>ثقافي / عام</option></select></label>
    <label class="field"><span>مدة الامتحان</span>${durSelect(x ? subHours(x) : 2, 'name="hours"')}</label>`;
  return html.replace('</div>\n    ', extra + '</div>\n    ');
};

// Same-day spacing for a grade (also checked on the current schedule, wherever it came from).
const BRK_OPTS = [[0, 'من غير استراحة'], [15, 'ربع ساعة'], [30, 'نص ساعة'], [45, '45 دقيقة'], [60, 'ساعة']];
const MAX_SAME = [[30, 'نص ساعة'], [60, 'ساعة'], [90, 'ساعة ونص'], [120, 'ساعتين'], [180, '3 ساعات'], ['', 'بدون حد (مش مستحسن)']];
const maxSameMin = () => { const v = adm.settings.tt?.maxSame; return v === '' ? Infinity : Number(v ?? 60); };
function sameDayGaps(scope = 'upcoming') {
  const out = []; const lim = maxSameMin(); if (!isFinite(lim)) return out;
  const by = new Map();
  for (const s of adm.sessions) { if (!s.grade || (scope !== 'all' && isPast(s))) continue; const k = s.grade + '|' + s.date; if (!by.has(k)) by.set(k, []); by.get(k).push(s); }
  for (const l of by.values()) {
    if (l.length < 2) continue;
    l.sort(byTime);
    for (let i = 1; i < l.length; i++) { const w = toMin(l[i].start) - toMin(l[i - 1].end); if (w > lim) out.push({ a: l[i - 1], b: l[i], wait: w }); }
  }
  return out;
}
EXPLAIN.sameDayGap = ['الفرقة عندها امتحانين في نفس اليوم والانتظار بينهم طويل.', 'قرّب ميعاد الامتحان التاني، أو انقله ليوم تاني، أو اعمل جدولة الامتحانات من جديد.'];
const _issueListTT = issueList;
issueList = function (scope = ui.issScope) {
  const out = _issueListTT(scope);
  for (const g of sameDayGaps(scope)) out.push({ sev: 'warn', cat: 'sameDayGap', title: `${g.a.grade}: انتظار ${fmtDuration(g.wait)} بين امتحانين في نفس اليوم`, text: fmtDay(g.a.date), sessionId: g.b.id, edit: true,
    details: [`${esc(fmtTime(g.a.start))} – ${esc(fmtTime(g.a.end))}: <b>${esc(g.a.subject)}</b>`, `${esc(fmtTime(g.b.start))} – ${esc(fmtTime(g.b.end))}: <b>${esc(g.b.subject)}</b>`, `المسموح: ${esc(fmtDuration(maxSameMin()))} بالكتير`] });
  return out;
};

/* ---------- Timetable flow: settings → review (separate page) → verify & distribute ---------- */
function ttHeadHTML(n) {
  const t = ttState(); const r = ui.ttRes;
  const sub = n === 2 && r ? `${num(r.placed.length)} امتحان مجدول${r.failed.length ? `، <span class="bad-text">${num(r.failed.length)} من غير مكان</span>` : ''}، ${num(new Set(r.placed.map(p => p.date)).size)} يوم`
    : n === 3 ? `${num(adm.sessions.filter(s => !isPast(s)).length)} امتحان قادم` : `${esc(roundLabel(t))}`;
  const steps = [['setup', 'الإعدادات', 'النطاق، الأيام، المواد، القاعات'], ['result', 'مراجعة جدول المواد', r ? `${num(r.placed.length)} مجدول${r.failed.length ? `، ${num(r.failed.length)} ناقص` : ''}` : 'بعد الإنشاء'], ['done', 'الفحص والاعتماد', 'تداخلات، قاعات، كفاية الأعضاء']];
  return `<section class="panel sched-head tt-head"><div class="sh-top"><div class="sh-title"><h2>جدولة الامتحانات${n === 2 ? ' <span class="stage-tag">مراجعة الجدول</span>' : n === 3 ? ' <span class="stage-tag ok">الفحص والاعتماد</span>' : ''}</h2><p class="muted">${sub}</p></div>
    <div class="sh-actions">${n === 1 ? `<button type="button" class="btn" data-act="ttSubmit" ${ttUnits().length ? '' : 'disabled'}>${ic('bolt')} إنشاء جدول الامتحانات</button>` : n === 2 && r ? `<button type="button" class="btn ghost" data-act="ttBack">→ الإعدادات</button><button type="button" class="btn outline" data-act="ttRetry">${ic('swap')} إعادة الإنشاء</button><button type="button" class="btn" data-act="ttApply" ${r.failed.length ? 'disabled title="فيه مواد لسه من غير مكان"' : ''}>${ic('check')} اعتماد الجدول</button>` : `<a class="btn" href="#admin/build">${ic('users')} التالي: توزيع المراقبين ←</a>`}</div></div>
  </section>`;
}
function ttFlowBar(n) {
  const steps = [['setup', 'إعدادات الجدولة'], ['result', 'مراجعة جدول المواد'], ['done', 'مراجعة وتوزيع المراقبين']];
  return `<nav class="ttx-flow">${steps.map(([v, l], i) => `<button type="button" class="${i + 1 === n ? 'on' : i + 1 < n ? 'done' : ''}" data-act="ttView" data-id="${v}" ${(v === 'result' && !ui.ttRes) || (v === 'done' && n < 3) ? 'disabled' : ''}><span>${i + 1 < n ? ic('check') : num(i + 1)}</span>${l}</button>`).join('<i></i>')}</nav>`;
}
function ttShow(v) { ui.ttView = v; refreshAdmin(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
const _timetableTabBase = timetableTab;
// eslint-disable-next-line no-func-assign
timetableTab = () => {
  const v = ui.ttView || 'setup';
  if (v === 'result' && ui.ttRes) return ttHeadHTML(2) + ttResultHTML(ui.ttRes);
  if (v === 'done') return ttHeadHTML(3) + ttDone(ui.ttDoneN || 0);
  return (subjects().length ? ttHeadHTML(1) : '') + _timetableTabBase();
};
const ttOpts = () => ({ ...ttState(), ...ttCapacity(), roomDays: ttRoomDays() });
function ttFailedHTML(r) {
  const S = ui.ttSugg;
  return `<div class="tt-failed"><div class="tf-head">${ic('alert')}<div><b>${num(r.failed.length)} مادة مالقتلهاش مكان بالقواعد الحالية</b><small>عندك اختيارين: تحط كل مادة بنفسك في المكان اللي يناسبك، أو تخلّي النظام يقترح تعديل في الإعدادات ويعيد الجدولة.</small></div></div>
    <div class="tf-list">${r.failed.map(u => `<div class="tf-item"><div class="grow"><b>${esc(u.name)}</b><small>${u.grades.map(esc).join('، ')} · ${fmtDuration(u.minutes)} · ${u.major ? 'تخصص' : 'ثقافي'}</small></div><button type="button" class="btn sm" data-act="ttSlots" data-id="${esc(u.id)}">${ic('calendar')} اختار مكان</button><button type="button" class="btn ghost sm" data-act="ttSkip" data-id="${esc(u.id)}" title="شيلها من الجدولة دي">استبعاد</button></div>`).join('')}</div>
    <div class="tf-sugg"><div class="panel-head"><b>${ic('bolt')} اقتراحات النظام</b>${S ? '' : `<button type="button" class="btn outline sm" data-act="ttSuggest">اقترح حلول</button>`}</div>
      ${S ? (S.length ? `<div class="sugg-list">${S.map((x, i) => `<div class="sugg ${x.failed ? '' : 'full'}"><div class="grow"><b>${esc(x.label)}</b><small>${x.failed ? `يجدول ${num(x.placed)} ويفضل ${num(x.failed)}` : `يجدول كل المواد (${num(x.placed)}) ✓`}${x.days ? ` — على ${num(x.days)} يوم` : ''}</small></div><button type="button" class="btn ${x.failed ? 'outline' : ''} sm" data-act="ttSuggApply" data-id="${i}">طبّق وأعد الجدولة</button></div>`).join('')}</div>` : '<p class="muted">مفيش تعديل بسيط بيحل المشكلة — زوّد الأيام أو الأعضاء، أو حط المواد بنفسك.</p>') : '<p class="muted">النظام بيجرّب: أيام زيادة، مد آخر موعد في اليوم، قاعدة ترتيب أخف، استراحة أقصر — ويوريك اللي بيحل.</p>'}</div></div>`;
}
function ttSuggestions() {
  const t = ttState(); const cap = ttCapacity(); const out = [];
  const tryV = (label, patch) => { const o = { ...t, ...patch }; const days = TT.examDays(o.from, o.to, o.off, o.holidays); const r = TT.plan(ttUnits().map(u => ({ ...u })), days, { ...o, ...cap, roomDays: ttRoomDays() }); out.push({ label, patch, placed: r.placed.length, failed: r.failed.length, days: days.length }); };
  const addDays = n => { const d = new Date(t.to + 'T12:00:00Z'); let k = 0; while (k < n) { d.setUTCDate(d.getUTCDate() + 1); if (!t.off.map(Number).includes(d.getUTCDay())) k++; } return d.toISOString().slice(0, 10); };
  for (const n of [2, 4, 6, 10]) tryV(`زوّد ${num(n)} أيام امتحانات (لحد ${fmtDayShort(addDays(n))})`, { to: addDays(n) });
  const endPlus = h => { const m = toMin(t.dayEnd) + h * 60; return m <= 19 * 60 ? `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` : null; };
  for (const h of [1, 2]) { const e = endPlus(h); if (e) tryV(`مد آخر موعد في اليوم لـ ${fmtTime(e)}`, { dayEnd: e }); }
  if (t.rule === 'gap') tryV('قاعدة أخف: «تبادل تخصص / ثقافي» بدل «يوم راحة»', { rule: 'alternate' });
  if (t.rule !== 'none') tryV('من غير قاعدة ترتيب لمواد التخصص', { rule: 'none' });
  if (Number(t.brk) > 15) tryV('استراحة ربع ساعة بين امتحانين', { brk: 15 });
  if (t.maxSame !== '' && Number(t.maxSame ?? 60) < 120) tryV('انتظار لحد ساعتين بين امتحانين في نفس اليوم', { maxSame: 120 });
  const e1 = endPlus(1); tryV(`مزيج: «تبادل» + ${num(2)} أيام زيادة${e1 ? ' + مد اليوم ساعة' : ''}`, { rule: t.rule === 'gap' ? 'alternate' : t.rule, to: addDays(2), ...(e1 ? { dayEnd: e1 } : {}) });
  const cur = ui.ttRes ? ui.ttRes.failed.length : Infinity;
  return out.filter(x => x.failed < cur).sort((a, b) => a.failed - b.failed || a.days - b.days).slice(0, 6);
}
function ttSlotsHTML(u) {
  const r = ui.ttRes; const opts = TT.options(r, u, ttOpts()); const cur = r.placed.find(p => p.unit === u);
  const ok = opts.filter(o => !o.why.length), bad = opts.filter(o => o.why.length);
  const ar = t => String(t).replace(/\d+(\.\d+)?/g, m => num(Number(m)));
  const row = o => `<div class="slot ${o.why.length ? 'warn' : 'ok'}"><div class="grow"><b>${esc(fmtDay(o.date))}</b> <span class="nowrap">${esc(fmtTime(o.start))} – ${esc(fmtTime(o.end))}</span>${o.why.length ? `<small>${o.why.map(w => esc(ar(w))).join(' — ')}</small>` : '<small class="ok-text">مناسب لكل القواعد</small>'}</div><button type="button" class="btn ${o.why.length ? 'outline' : ''} sm" data-act="ttPlace" data-id="${esc(u.id)}" data-di="${o.di}" data-start="${o.start}">حط هنا</button></div>`;
  return `<h2>${cur ? 'نقل' : 'مكان لـ'} «${esc(u.name)}»</h2><p class="muted">${u.grades.map(esc).join('، ')} · ${fmtDuration(u.minutes)}${cur ? ` · حاليًا ${esc(fmtDayShort(cur.date))} ${esc(fmtTime(cur.start))}` : ''}</p>
    ${ok.length ? `<h3 class="sub-h">${ic('check')} أماكن مناسبة</h3><div class="slot-list">${ok.map(row).join('')}</div>` : '<div class="order-note">مفيش مكان بيحقق كل القواعد. تقدر تختار من الأماكن اللي تحت وأنت عارف القاعدة اللي هتتكسر، أو ترجع للاقتراحات.</div>'}
    ${bad.length ? `<details class="slot-more" ${ok.length ? '' : 'open'}><summary>أماكن ممكنة مع ملاحظة (${num(bad.length)})</summary><div class="slot-list">${bad.map(row).join('')}</div></details>` : ''}
    ${cur ? `<div class="row-actions" style="margin-top:12px"><button type="button" class="btn ghost sm" data-act="ttUnplace" data-id="${esc(u.id)}">شيلها من الجدول (ترجع لغير مجدولة)</button></div>` : ''}`;
}
const ttUnitById = id => { const r = ui.ttRes; return r && (r.placed.find(p => p.unit.id === id)?.unit || r.failed.find(u => u.id === id)); };
const ttRerender = () => { const sy = window.scrollY; refreshAdmin(); window.scrollTo(0, sy); };
Object.assign(A, {
  ttView: el => { const v = el.dataset.id; if (v === 'result' && !ui.ttRes) return; ttShow(v); },
  ttBack: () => ttShow('setup'),
  ttSuggest: el => { el.disabled = true; el.textContent = 'جارٍ التجربة…'; setTimeout(() => { ui.ttSugg = ttSuggestions(); ttRerender(); }, 20); },
  ttSuggApply: el => { const x = ui.ttSugg?.[Number(el.dataset.id)]; if (!x) return; Object.assign(ttState(), x.patch); ttRun(); toast(`اتطبّق: ${x.label}`, 'success'); },
  ttSlots: el => { const u = ttUnitById(el.dataset.id); if (u) openDialog(ttSlotsHTML(u), { label: 'اختيار مكان' }); },
  ttPlace: el => {
    const r = ui.ttRes; const u = ttUnitById(el.dataset.id); if (!u) return;
    const di = Number(el.dataset.di); const st = toMin(el.dataset.start);
    r.placed = r.placed.filter(p => p.unit !== u); r.failed = r.failed.filter(x => x !== u);
    r.placed.push({ unit: u, di, date: r.days[di], start: el.dataset.start, end: TT.toHM(st + u.minutes), manual: true });
    r.placed.sort((a, b) => a.di - b.di || a.start.localeCompare(b.start));
    ui.ttSugg = null; closeDialog(); ttRerender(); toast(`«${u.name}» اتحطت ${fmtDayShort(r.days[di])} ${fmtTime(el.dataset.start)}`, 'success');
  },
  ttUnplace: el => { const r = ui.ttRes; const u = ttUnitById(el.dataset.id); if (!u) return; r.placed = r.placed.filter(p => p.unit !== u); r.failed.push(u); closeDialog(); ttRerender(); },
  ttSkip: el => { const r = ui.ttRes; const u = ttUnitById(el.dataset.id); if (!u) return; const t = ttState(); t.excluded = [...new Set([...t.excluded, ...u.subs.map(s => s.id)])]; r.failed = r.failed.filter(x => x !== u); ui.ttSugg = null; ttRerender(); toast(`«${u.name}» اتشالت من الجدولة دي.`); }
});

Object.assign(A, {
  ttSubmit: () => { const f = $('[data-form=ttGo]'); if (f) f.requestSubmit(); },
  ttJump: (el, e) => { e?.preventDefault?.(); const x = $('#tt-step-' + el.dataset.id); if (x) { x.scrollIntoView({ behavior: 'smooth', block: 'start' }); x.classList.add('flash'); setTimeout(() => x.classList.remove('flash'), 1200); } if (el.dataset.id === '4') { ui.ttSubsOpen = true; const d = $('.tt-subs-box'); if (d) d.open = true; } },
  ttCurrent: () => { ui.ttDoneN = 0; ttShow('done'); }
});
document.addEventListener('toggle', e => { if (e.target.matches?.('.tt-subs-box')) ui.ttSubsOpen = e.target.open; }, true);

/* ---------- Setup as 6 short sections (one at a time) ---------- */
const TT_SECS = [[1, 'الامتحانات', 'file'], [2, 'النطاق', 'users'], [3, 'الأيام والمواعيد', 'calendar'], [4, 'المواد', 'book'], [5, 'القاعات', 'door'], [6, 'الترتيب', 'sliders']];
function ttSecState(n, c) {
  if (n === 2) return c.grades.length ? 'ok' : 'bad';
  if (n === 3) return c.days.length ? 'ok' : 'bad';
  if (n === 4) return c.units.length ? 'ok' : 'bad';
  if (n === 5) return c.grades.every(g => ttHalls(g).length) ? 'ok' : 'bad';
  return 'ok';
}
function ttSecBar(cur, c) {
  return `<nav class="sec-bar" aria-label="أقسام الإعدادات">${TT_SECS.map(([n, l, icon]) => { const s = ttSecState(n, c); return `<button type="button" class="sb ${s}${n === cur ? ' on' : ''}" data-act="ttSec" data-id="${n}"><span class="sb-n">${s === 'bad' && n !== cur ? '!' : num(n)}</span><span class="sb-l">${l}</span></button>`; }).join('')}</nav>`;
}
function ttSecNav(cur, ready) {
  const prev = TT_SECS[cur - 2], next = TT_SECS[cur];
  return `<div class="sec-nav">${prev ? `<button type="button" class="btn outline" data-act="ttSec" data-id="${prev[0]}">→ ${prev[1]}</button>` : '<span></span>'}
    <span class="muted">${num(cur)} من ${num(TT_SECS.length)}</span>
    ${next ? `<button type="button" class="btn" data-act="ttSec" data-id="${next[0]}">${next[1]} ←</button>` : `<button class="btn" ${ready ? '' : 'disabled'}>${ic('bolt')} إنشاء جدول الامتحانات</button>`}</div>`;
}
function ttHallsHTML(grades) {
  if (!grades.length) return '<p class="muted">اختار النطاق الأول.</p>';
  if (!adm.rooms.length) return `<div class="order-note">مفيش قاعات متسجلة. <a href="#admin/rooms">أضف القاعات</a> الأول.</div>`;
  const users = new Map(); grades.forEach(g => ttHalls(g).forEach(h => users.set(h, [...(users.get(h) || []), g])));
  const rd = ttRoomDays();
  return `<div class="halls-tools"><span class="muted">الافتراضي هو القاعات اللي الفرقة امتحنت فيها قبل كده. اضغط «تعديل» لتغييرها.</span><button type="button" class="btn ghost sm" data-act="ttHallsReset">رجّع الافتراضي</button></div>
  <div class="halls-list">${grades.map(g => { const hs = ttHalls(g); const seats = ttHallSeats(g); const closed = hs.filter(h => rd[h]);
    return `<div class="hall-row${hs.length ? '' : ' bad'}"><div class="hr-g"><b>${esc(g)}</b><small>${hs.length ? `${num(hs.length)} قاعة، ${num(seats)} مراقب` : 'مفيش قاعة'}</small></div>
      <div class="hr-halls">${hs.length ? hs.map(h => `<span class="hall-chip${rd[h] ? ' limited' : ''}" title="${rd[h] ? 'متاحة: ' + esc(rd[h].map(d => (WEEKDAYS_AR.find(w => w[0] === d) || [, ''])[1]).join('، ')) : 'متاحة كل الأيام'}">${ic('door')} ${esc(h)}${(users.get(h) || []).length > 1 ? `<em>+${num(users.get(h).length - 1)}</em>` : ''}</span>`).join('') : '<span class="bad-text">اختار قاعة واحدة على الأقل</span>'}
        ${closed.length ? `<small class="warn-text">${esc(closed.join('، '))}: متاحة أيام محددة بس</small>` : ''}</div>
      <button type="button" class="btn outline sm" data-act="ttHallsEdit" data-id="${esc(g)}">${ic('edit')} تعديل</button></div>`; }).join('')}</div>
  <p class="muted halls-note">«+١» يعني القاعة دي متختارة لفرقة تانية كمان — عادي، النظام مش هيحط امتحانين مختلفين فيها في نفس الوقت.</p>`;
}
function ttHallsDialog(g) {
  const hs = ttHalls(g); const rd = ttRoomDays();
  return `<h2>قاعات «${esc(g)}»</h2><p class="muted">علّم القاعات اللي الفرقة دي بتمتحن فيها. عدد المراقبين جنب كل قاعة.</p>
  <form data-form="ttHalls" data-id="${esc(g)}"><div class="hall-pick">${adm.rooms.map(r => `<label class="${hs.includes(r.name) ? 'on' : ''}"><input type="checkbox" name="h" value="${esc(r.name)}" ${hs.includes(r.name) ? 'checked' : ''} data-change="dayChip"><span class="hp-n">${esc(r.name)}</span><small>${num(r.proctors || 0)} مراقب${rd[r.name] ? '، أيام محددة' : ''}</small></label>`).join('')}</div>
  <div class="rd-actions"><button type="button" class="btn ghost" data-act="close">إلغاء</button><button class="btn">${ic('check')} حفظ القاعات</button></div></form>`;
}
Object.assign(A, {
  ttSec: el => { ui.ttSec = Number(el.dataset.id); refreshAdmin(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
  ttHallsEdit: el => openDialog(ttHallsDialog(el.dataset.id), { label: 'القاعات' }),
  ttHallsReset: () => { ttState().rooms = {}; ui.ttRes = null; refreshAdmin(); toast('رجعت القاعات الافتراضية.'); }
});
A.ttJump = el => { ui.ttSec = Number(el.dataset.id); refreshAdmin(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
Object.assign(F, {
  ttHalls: form => { const g = form.dataset.id; ttState().rooms[g] = new FormData(form).getAll('h'); ui.ttRes = null; closeDialog(); refreshAdmin(); }
});

/* Why there is nothing to schedule — and the one click that fixes it. */
function ttEmptyHTML() {
  const t = ttState(); const gs = scopeGrades();
  const box = (title, text, btns) => `<div class="tt-empty">${ic('alert')}<div><b>${title}</b><p>${text}</p><div class="row-actions">${btns}</div></div></div>`;
  if (!subjects().length) return box('مفيش مواد متسجلة', 'الجدولة بتشتغل على قايمة المواد.', `<a class="btn sm" href="#admin/subjects">${ic('book')} روح للمواد</a>`);
  if (!gs.length) return box(`اخترت «${t.scope === 'level' ? 'حسب السنة' : t.scope === 'dept' ? 'حسب القسم' : 'فرق محددة'}» ومحددتش ${t.scope === 'level' ? 'سنة' : t.scope === 'dept' ? 'قسم' : 'فرقة'}`, 'ارجع للنطاق واختار، أو خلّيها الكلية كلها.', `<button type="button" class="btn sm" data-act="ttSec" data-id="2">→ النطاق</button><button type="button" class="btn outline sm" data-act="ttScopeAll">الكلية كلها</button>`);
  const inGrades = subjects().filter(s => gs.includes(s.grade));
  if (!inGrades.some(termMatch)) {
    const terms = [...new Set(inGrades.map(s => s.term).filter(Boolean))];
    return box(`مفيش مواد مسجلة لـ«${t.term}»`, `المواد بتاعة الفرق دي مسجلة في: ${terms.map(x => `«${x}»`).join('، ') || 'من غير فصل'}. غيّر الفصل الدراسي، أو حدّث فصل المواد من صفحة المواد.`, `${terms.map(x => `<button type="button" class="btn sm" data-act="ttSetTerm" data-id="${esc(x)}">استخدم «${esc(x)}»</button>`).join('')}<a class="btn outline sm" href="#admin/subjects">${ic('book')} صفحة المواد</a>`);
  }
  if (t.excluded.length) return box('كل المواد مستبعدة', 'شلت كل المواد من الجدولة دي.', `<button type="button" class="btn sm" data-act="ttUnexclude">رجّع كل المواد</button>`);
  return box('مفيش مواد في النطاق ده', 'جرّب نطاق تاني.', `<button type="button" class="btn sm" data-act="ttSec" data-id="2">→ النطاق</button>`);
}
Object.assign(A, {
  ttScopeAll: () => { const t = ttState(); t.scope = 'all'; t.picks = []; ttRefresh(); },
  ttSetTerm: el => { const t = ttState(); t.term = el.dataset.id; ttRefresh(); toast(`الفصل الدراسي: ${el.dataset.id}`, 'success'); },
  ttUnexclude: () => { ttState().excluded = []; ttRefresh(); }
});
