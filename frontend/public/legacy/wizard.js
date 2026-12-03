'use strict';
/* LEGAN — guided schedule creation (admin). Loaded after admin.js; extends A/F/C/I.
   Steps: 1 data → 2 rules → 3 times & breaks → 4 excuses → 5 pre-flight check → 6 generate & verify.
   Generation is only possible when nothing blocks it, and the result can only be saved when every hard check passes. */
Object.assign(ui, { wstep: 1, wgen: null, wopts: { mode: 'all', from: '', to: '' }, splan: null });

Object.assign(A, { wDay: el => openDialog(dayTimelineHTML(el.dataset.id), { wide: true, label: 'مواعيد اليوم' }) });
const WSTEPS = [[1, 'البيانات', 'file'], [2, 'القواعد', 'sliders'], [3, 'المواعيد والفواصل', 'clock'], [4, 'الأعذار والانشغالات', 'bell'], [5, 'الفحص قبل الإنشاء', 'shield'], [6, 'الإنشاء والتحقق', 'bolt']];
const minOf = toMin;

// ---------- Pre-flight: can every time period be staffed at all? ----------
function preflight() {
  const ctxBlocks = new Map();
  const push = (id, b) => { if (!ctxBlocks.has(id)) ctxBlocks.set(id, []); ctxBlocks.get(id).push(b); };
  adm.busy.forEach(b => push(b.staffId, b)); adm.requests.filter(r => r.status === 'approved').forEach(r => push(r.staffId, r));
  const people = adm.staff.filter(eligible);
  const freeAt = (p, list) => !list.some(s => (ctxBlocks.get(p.id) || []).some(b => Sched.blockHits(b, s)) || adm.sessions.some(t => t.professorId === p.id && t.date === s.date && minOf(t.start) < minOf(s.end) && minOf(s.start) < minOf(t.end)));
  const errors = [], periods = [];
  const days = [...new Set(adm.sessions.map(s => s.date))].sort();
  for (const d of days) {
    const list = adm.sessions.filter(s => s.date === d);
    const instants = [...new Set(list.map(s => s.start))].sort();
    for (const t of instants) {
      const at = list.filter(s => minOf(s.start) <= minOf(t) && minOf(t) < minOf(s.end));
      const need = at.reduce((n, s) => n + Sched.slotsFor(s).length, 0);
      const needH = at.reduce((n, s) => n + (Number(s.heads) || 0), 0);
      const free = people.filter(p => freeAt(p, at));
      const freeH = free.filter(p => p.canHead && headAllowed(p.title)).length;
      const row = { date: d, time: t, exams: at.length, need, free: free.length, needH, freeH };
      periods.push(row);
      if (need > free.length) errors.push({ ...row, kind: 'people', text: `${fmtDayShort(d)} ${fmtTime(t)}: مطلوب ${num(need)} مكلف والمتاح ${num(free.length)} فقط` });
      if (needH > freeH) errors.push({ ...row, kind: 'heads', text: `${fmtDayShort(d)} ${fmtTime(t)}: مطلوب ${num(needH)} رئيس لجنة فرعية والمتاح ${num(freeH)}` });
    }
    const daySlots = list.reduce((n, s) => n + Sched.slotsFor(s).length, 0);
    const dayFree = people.filter(p => !(ctxBlocks.get(p.id) || []).some(b => Sched.blockHits({ ...b, start: b.start, end: b.end }, { date: d, start: '00:00', end: '23:59' }) && !b.start)).length;
    if (daySlots > dayFree * Number(adm.settings.maxPerDay)) errors.push({ date: d, kind: 'day', text: `${fmtDayShort(d)}: ${num(daySlots)} تكليف أكبر من طاقة اليوم (${num(dayFree)} عضو × ${num(adm.settings.maxPerDay)} لجان)` });
  }
  return { errors, periods };
}

// ---------- Step statuses ----------
function wStatus() {
  const pend = adm.requests.filter(r => r.status === 'pending').length;
  const elig = adm.staff.filter(eligible).length;
  const pf = preflight();
  return {
    1: !adm.sessions.length || !elig ? 'bad' : 'ok',
    2: !adm.staff.some(p => p.active !== false && p.canHead && headAllowed(p.title)) ? 'bad' : 'ok',
    3: timesWarnings().length ? 'warn' : 'ok',
    4: pend ? 'bad' : 'ok',
    5: pf.errors.length ? 'bad' : 'ok',
    6: ui.wgen ? (ui.wgen.hard ? 'bad' : 'ok') : 'todo',
    pf
  };
}
function timesWarnings() {
  const out = [];
  for (const s of adm.sessions) if (minOf(s.end) - minOf(s.start) <= 0) out.push(`${s.subject}: وقت النهاية قبل البداية`);
  return out;
}

// ---------- Layout ----------
function buildTab() {
  const st = wStatus();
  const blockers = [1, 2, 4, 5].filter(k => st[k] === 'bad');
  const icon = v => v === 'ok' ? ic('check') : v === 'bad' ? ic('alert') : v === 'warn' ? ic('alert') : '';
  return `<div class="wizard"><nav class="wsteps" aria-label="خطوات إنشاء الجدول">${WSTEPS.map(([n, l, i]) => `<button type="button" class="wstep ${st[n]}${ui.wstep === n ? ' on' : ''}" data-act="wgo" data-id="${n}"><span class="wnum">${st[n] === 'ok' || st[n] === 'bad' || st[n] === 'warn' ? icon(st[n]) : num(n)}</span><span class="wl"><small>الخطوة ${num(n)}</small><b>${l}</b></span></button>`).join('')}</nav>
  <div class="wbody">${[null, wData, wRules, wTimes, wExcuses, wCheck, wGenerate][ui.wstep](st, blockers)}
  <div class="wnav">${ui.wstep > 1 ? `<button class="btn outline" data-act="wgo" data-id="${ui.wstep - 1}"><span class="wn-dir">→ السابق</span><small>${WSTEPS[ui.wstep - 2][1]}</small></button>` : '<span></span>'}
    <div class="wn-mid"><span>الخطوة ${num(ui.wstep)} من ${num(WSTEPS.length)}</span><i style="--p:${(ui.wstep / WSTEPS.length) * 100}%"></i></div>
    ${ui.wstep < 6 ? `<button class="btn" data-act="wgo" data-id="${ui.wstep + 1}"><span class="wn-dir">التالي ←</span><small>${WSTEPS[ui.wstep][1]}</small></button>` : '<span></span>'}</div></div></div>`;
}
const wHead = (title, desc, status) => `<header class="whead"><div><span class="w-eyebrow">الخطوة ${num(ui.wstep)} من ${num(WSTEPS.length)}</span><h2>${title}</h2><p class="muted">${desc}</p></div>${status ? `<span class="pill ${status === 'ok' ? 's-ok' : status === 'bad' ? 's-bad' : 's-warn'}">${status === 'ok' ? 'جاهز' : status === 'bad' ? 'يمنع الإنشاء' : 'للمراجعة'}</span>` : ''}</header>`;

function wData(st) {
  const days = [...new Set(adm.sessions.map(s => s.date))].sort();
  const elig = adm.staff.filter(eligible);
  const heads = adm.staff.filter(p => p.active !== false && p.canHead && headAllowed(p.title)).length;
  const subs = (adm.subjects || []).length;
  const src = (icon, title, value, desc, tab, ok) => `<a class="src-card ${ok ? 'ok' : 'todo'}" href="#admin/${tab}"><span class="src-ic">${ic(icon)}</span><span class="src-txt"><b>${title}</b><small>${desc}</small></span><span class="src-val">${value}</span></a>`;
  return `<section class="panel">${wHead('البيانات اللي هيتوزع عليها المراقبين', 'التوزيع بيتعمل على الامتحانات اللي اتعملت في «جدولة الامتحانات» (المواد بمواعيدها)، وعلى الأعضاء والقاعات.', st[1])}
    <div class="src-grid">
      ${src('book', '١ المواد', num(subs), 'كل مادة بأستاذها وفرقتها ونوعها', 'subjects', subs > 0)}
      ${src('users', '٢ أعضاء الهيئة', num(elig.length), `${num(heads)} مسموح لهم برئاسة اللجان`, 'staff', elig.length > 0)}
      ${src('door', '٣ اللجان والقاعات', num(adm.rooms.length), 'القاعات وأعداد المراقبين والفصول', 'rooms', adm.rooms.length > 0)}
      ${src('grid', '٤ جدولة الامتحانات', num(adm.sessions.length), days.length ? `${num(days.length)} يوم، ${esc(fmtDayShort(days[0]))} – ${esc(fmtDayShort(days.at(-1)))}` : 'لسه مفيش امتحانات — ابدأ بالجدولة', 'timetable', adm.sessions.length > 0)}
    </div>
    ${adm.sessions.length ? `<p class="muted" style="margin:12px 0 0">${num(adm.assignments.length)} تكليف حالي. لتعديل مواعيد المواد ارجع لـ«جدولة الامتحانات».</p>` : `<div class="note-box">${ic('grid')}<div><b>ابدأ بجدولة الامتحانات</b><p class="muted">اختار الفرق والأيام ونوع كل مادة، والنظام يرتّب المواد على الأيام. بعدها ارجع هنا لتوزيع المراقبين.</p><a class="btn sm" href="#admin/timetable">${ic('grid')} جدولة الامتحانات</a></div></div>`}
    <details class="alt-src"><summary>عندك جدول امتحانات جاهز؟</summary><div class="wactions"><button class="btn outline sm" data-act="schedImport">${ic('upload')} استيراد جدول جاهز من Excel</button><button class="btn outline sm" data-act="sessionForm">${ic('plus')} إضافة امتحان يدويًا</button></div></details></section>`;
}
function wRules(st) {
  const s = adm.settings;
  const chip = (l, v) => `<div class="rule-chip"><small>${l}</small><b>${v}</b></div>`;
  return `<section class="panel">${wHead('القواعد', 'هذه القواعد سيلتزم بها الإنشاء التلقائي. للتعديل افتح صفحة القواعد ثم ارجع هنا.', st[2])}
    <div class="rule-chips">${chip('أقصى لجان للشخص في اليوم', num(s.maxPerDay))}${chip('أقصى فاصل بين لجانه', fmtDuration(Number(s.maxGap)))}${chip('رئيس اللجنة الفرعية', esc(headTitles().join('، ') || 'أي وظيفة'))}${chip('عند العجز', s.relax !== false ? 'فاصل أطول مع تمييزه' : 'ترك المكان فارغًا')}</div>
    <div class="fixed-rules" style="margin-top:14px"><b>وبيلتزم دايمًا بـ</b><span>${ic('check')} لا لجنتين في نفس الوقت</span><span>${ic('check')} الأعذار المعتمدة والمحاضرات والسكاشن</span><span>${ic('check')} أستاذ المادة لا يراقب وقت امتحان مادته</span><span>${ic('check')} تساوي الساعات ثم الرئاسة ثم الاحتياطي</span></div>
    <div class="wactions"><button class="btn outline" data-act="tab" data-id="rules">${ic('sliders')} تعديل القواعد</button></div></section>`;
}
// Periods of one day: consecutive groups of exams that share the same start/end.
function dayPeriods(d) {
  const periods = [];
  for (const s of adm.sessions.filter(x => x.date === d).sort(byTime)) { let p = periods.find(x => x.start === s.start && x.end === s.end); if (!p) periods.push(p = { start: s.start, end: s.end, list: [] }); p.list.push(s); }
  periods.sort((a, b) => minOf(a.start) - minOf(b.start));
  periods.forEach((p, i) => { p.need = p.list.reduce((n, s) => n + Sched.slotsFor(s).length, 0); p.gapBefore = i ? minOf(p.start) - minOf(periods[i - 1].end) : null; });
  return periods;
}
function wTimes(st) {
  const days = [...new Set(adm.sessions.map(s => s.date))].sort();
  const gapMax = Number(adm.settings.maxGap);
  const rows = days.map(d => { const P = dayPeriods(d); const gaps = P.map(p => p.gapBefore).filter(g => g !== null);
    const sess = adm.sessions.filter(x => x.date === d);
    const peakNow = Math.max(0, ...P.map(p => P.filter(q => minOf(q.start) <= minOf(p.start) && minOf(p.start) < minOf(q.end)).reduce((n, q) => n + q.need, 0)));
    const clash = sess.filter((a, i) => sess.some((b, j) => j > i && a.grade && a.grade === b.grade && norm(a.subject) !== norm(b.subject) && minOf(a.start) < minOf(b.end) && minOf(b.start) < minOf(a.end))).length;
    return { d, P, sess, peakNow, clash, exams: P.reduce((n, p) => n + p.list.length, 0), need: P.reduce((n, p) => n + p.need, 0), peak: Math.max(0, ...P.map(p => p.need)), over: gaps.filter(g => g < 0).length, long: gaps.filter(g => g > gapMax).length, maxGap: gaps.filter(g => g >= 0).length ? Math.max(...gaps.filter(g => g >= 0)) : null, first: P[0]?.start, last: P.at(-1)?.end }; });
  const tot = k => rows.reduce((n, r) => n + r[k], 0);
  const elig = adm.staff.filter(eligible).length;
  const peak = rows.reduce((m, r) => r.peak > m.peak ? r : m, { peak: 0 });
  const status = r => r.clash ? `<span class="pill s-bad" title="فرقة عندها امتحانين في نفس الوقت">تعارض لفرقة</span>`
    : r.peakNow > elig ? `<span class="pill s-bad" title="المطلوبين في نفس اللحظة ${num(r.peakNow)} والمتاحين ${num(elig)}">عجز مراقبين</span>`
    : r.long ? `<span class="pill s-warn" title="استراحة بين فترتين أطول من الفاصل المسموح للمراقب">استراحة طويلة</span>` : '<span class="pill s-ok" title="المراقبين يكفوا ومفيش تعارض">سليم</span>';
  return `<section class="panel">${wHead('المواعيد والفواصل', 'ملخص فترات الامتحانات في كل يوم. اضغط على أي يوم لتشوف فتراته والاستراحات بينها.', st[3])}
    ${timesWarnings().map(w => `<div class="order-note">${esc(w)}</div>`).join('')}
    <div class="stats">${stat('أيام امتحانات', num(days.length))}${stat('فترات', num(rows.reduce((n, r) => n + r.P.length, 0)))}${stat('أيام فيها تعارض لفرقة', num(rows.filter(r => r.clash).length), rows.some(r => r.clash))}${stat('استراحات أطول من المسموح', num(tot('long')), tot('long') > 0)}</div>
    <div class="stats">${stat('أكبر عدد مطلوب في فترة واحدة', num(peak.peak))}${stat('أعضاء متاحين للمراقبة', num(elig), peak.peak > elig)}${stat('يوم الذروة', peak.d ? esc(fmtDayShort(peak.d)) : '—')}${stat('الفاصل المسموح', fmtDuration(gapMax))}</div>
    ${days.length ? `<div class="table-wrap"><table class="stack-table times-table"><thead><tr><th>اليوم</th><th>من – إلى</th><th>الفترات</th><th>الامتحانات</th><th>المكلفين</th><th title="أكبر عدد مراقبين مطلوبين في نفس اللحظة">ذروة الفترة</th><th>أطول استراحة</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr class="click-row" data-act="wDay" data-id="${r.d}"><td data-label="اليوم"><b>${esc(fmtDay(r.d))}</b></td><td data-label="من – إلى" class="nowrap">${esc(fmtTime(r.first))} – ${esc(fmtTime(r.last))}</td><td data-label="الفترات">${num(r.P.length)}${r.over ? ` <small class="muted" title="فترات بتبدأ قبل ما اللي قبلها تخلص — عادي لو لفرق مختلفة">(${num(r.over)} متداخلة)</small>` : ''}</td><td data-label="الامتحانات">${num(r.exams)}</td><td data-label="المكلفين">${num(r.need)}</td><td data-label="ذروة الفترة"><b class="${r.peakNow > elig ? 'bad-text' : ''}">${num(r.peakNow)}</b></td><td data-label="أطول استراحة">${r.maxGap === null ? '—' : fmtDuration(r.maxGap)}</td><td data-label="الحالة">${status(r)}</td><td data-label=""><span class="go">${ic('arrow')}</span></td></tr>`).join('')}
    </tbody></table></div>
    <div class="status-legend"><b>الحالة:</b><span><span class="pill s-ok">سليم</span> المراقبين يكفوا ومفيش تعارض</span><span><span class="pill s-warn">استراحة طويلة</span> فيه انتظار بين فترتين أطول من الفاصل المسموح للمراقب (${esc(fmtDuration(gapMax))})</span><span><span class="pill s-bad">عجز مراقبين</span> المطلوبين في نفس اللحظة أكتر من الأعضاء المتاحين (${num(elig)})</span><span><span class="pill s-bad">تعارض لفرقة</span> فرقة عندها امتحانين في نفس الوقت</span></div>` : '<div class="empty"><strong>لا توجد امتحانات</strong></div>'}</section>`;
}
// Drill-down: one day's periods and the breaks between them.
function dayTimelineHTML(d) {
  const gapMax = Number(adm.settings.maxGap); const P = dayPeriods(d);
  return `<h2>${esc(fmtDay(d))}</h2><p class="muted" style="margin:4px 0 14px">${num(P.reduce((n, p) => n + p.list.length, 0))} امتحان في ${num(P.length)} فترة</p>
  <div class="tl-day">${P.map(p => `${p.gapBefore === null ? '' : `<div class="tl-break ${p.gapBefore < 0 ? 'overlap' : p.gapBefore > gapMax ? 'long' : ''}"><span>${ic('clock')} ${p.gapBefore < 0 ? 'الفترة دي بتبدأ قبل اللي قبلها تخلص بـ ' + fmtDuration(-p.gapBefore) + ' (فرق مختلفة)' : 'استراحة ' + fmtDuration(p.gapBefore)}</span>${p.gapBefore > gapMax ? `<small>أطول من الفاصل المسموح (${fmtDuration(gapMax)})</small>` : p.gapBefore < 0 ? '<small>لا يُكلَّف نفس الشخص في الفترتين</small>' : ''}</div>`}
    <div class="tl-period"><div class="tl-time"><b>${esc(fmtTime(p.start))}</b><span>${esc(fmtTime(p.end))}</span><small>${fmtDuration(minOf(p.end) - minOf(p.start))}</small></div><div class="tl-info"><b>${num(p.list.length)} امتحان · ${num(p.need)} مكلف</b><ul class="tl-list">${p.list.map(s => `<li>${esc(s.subject)} <small class="muted">${esc(s.grade || '')}</small></li>`).join('')}</ul></div></div>`).join('')}</div>`;
}
function wExcuses(st) {
  const pend = adm.requests.filter(r => r.status === 'pending');
  const appr = adm.requests.filter(r => r.status === 'approved');
  return `<section class="panel">${wHead('الأعذار والانشغالات', 'كل عذر معتمد ومحاضرة/سكشن مسجل يمنع تكليف العضو في وقته. الطلبات المعلقة يجب البت فيها قبل الإنشاء.', st[4])}
    ${pend.length || appr.length || adm.busy.length ? `<div class="stats">${stat('تنتظر القرار', num(pend.length), pend.length > 0)}${stat('أعذار معتمدة', num(appr.length))}${stat('محاضرات وانشغالات', num(adm.busy.length))}${stat('أعضاء لديهم قيود', num(new Set([...appr, ...adm.busy].map(x => x.staffId)).size))}</div>`
      : `<div class="empty-line">${ic('check')}<div><b>مفيش أعذار ولا محاضرات مسجلة</b><small>كل الأعضاء متاحين في كل الفترات — تقدر تكمل للخطوة الجاية، أو تسجّل عذر/محاضرة لو فيه.</small></div></div>`}
    ${pend.length ? `<h3 class="sub-h">${ic('alert')} طلبات يجب البت فيها</h3>${pend.map(r => `<div class="line-item"><span class="grow"><b>${esc(staffName(r.staffId))}</b> — ${esc(kindLabel(r.kind))}<br><small class="muted">${esc(periodText(r))} — «${esc(r.reason)}»</small></span><div class="row-actions"><button class="btn sm" data-act="wApprove" data-id="${esc(r.id)}">موافقة</button><button class="btn danger sm" data-act="reject" data-id="${esc(r.id)}">رفض</button></div></div>`).join('')}` : (appr.length || adm.busy.length) ? `<div class="ok-bar" style="margin-top:14px">${ic('check')} مفيش طلبات مستنية قرار.</div>` : ''}
    ${appr.length ? `<h3 class="sub-h">الأعذار المعتمدة</h3>${appr.slice(0, 30).map(r => `<div class="line-item"><span class="grow"><b>${esc(staffName(r.staffId))}</b> <small class="muted">${esc(kindLabel(r.kind))}</small><br><small>${esc(periodText(r))}</small></span></div>`).join('')}` : ''}
    ${adm.busy.length ? `<h3 class="sub-h">المحاضرات والانشغالات</h3>${adm.busy.slice(0, 30).map(b => `<div class="line-item"><span class="grow"><b>${esc(staffName(b.staffId))}</b><br><small>${esc(busyWhen(b))}${b.note ? ' — ' + esc(b.note) : ''}</small></span></div>`).join('')}` : ''}
    <div class="wactions"><button class="btn outline" data-act="busyForm">${ic('plus')} إضافة محاضرة / انشغال</button><button class="btn outline" data-act="emergencyForm">${ic('alert')} تسجيل عذر</button></div></section>`;
}
function wCheck(st) {
  const pf = st.pf;
  const worst = [...pf.periods].sort((a, b) => (b.need - b.free) - (a.need - a.free)).slice(0, 8);
  return `<section class="panel">${wHead('الفحص قبل الإنشاء', 'يتأكد أن كل فترة يمكن تغطيتها بالمتاحين فعلًا بعد استبعاد الأعذار والمحاضرات وأساتذة المواد.', st[5])}
    ${pf.errors.length ? `<div class="alert-bar">${ic('alert')}<span>${num(pf.errors.length)} مشكلة تمنع الإنشاء بدون أخطاء:</span></div><ul class="issue-details">${pf.errors.map(e => `<li>${esc(e.text)}</li>`).join('')}</ul><p class="muted">الحل: أضف أعضاء، أو فعّل الرئاسة لمزيد من المدرسين المساعدين، أو قلّل عدد المراقبين المطلوب في هذه الفترات، أو زِد الحد اليومي.</p>` : `<div class="ok-bar">${ic('check')} كل الفترات يمكن تغطيتها بالكامل.</div>`}
    <h3 class="sub-h">أضيق الفترات</h3><p class="muted" style="margin:-4px 0 10px">الفترات اللي الأعضاء المتاحين فيها أقرب ما يكون للعدد المطلوب. «الأعضاء الزيادة» = المتاحين − المطلوبين: كل ما يقل الرقم، الفترة تبقى أضيق لو حد اعتذر.</p><div class="table-wrap"><table class="stack-table"><thead><tr><th>اليوم</th><th>الوقت</th><th>امتحانات</th><th>مطلوب</th><th>متاح</th><th>رؤساء مطلوبون</th><th>رؤساء متاحون</th><th title="المتاحين ناقص المطلوبين">الأعضاء الزيادة</th></tr></thead><tbody>
    ${worst.map(p => { const m = p.free - p.need; return `<tr><td data-label="اليوم">${esc(fmtDayShort(p.date))}</td><td data-label="الوقت">${esc(fmtTime(p.time))}</td><td data-label="امتحانات">${num(p.exams)}</td><td data-label="مطلوب">${num(p.need)}</td><td data-label="متاح">${num(p.free)}</td><td data-label="رؤساء مطلوبون">${num(p.needH)}</td><td data-label="رؤساء متاحون">${num(p.freeH)}</td><td data-label="الأعضاء الزيادة"><span class="pill ${m < 0 || p.freeH < p.needH ? 's-bad' : m < 5 ? 's-warn' : 's-ok'}">${m < 0 ? 'ناقص ' + num(-m) : p.freeH < p.needH ? 'ناقص ' + num(p.needH - p.freeH) + ' رئيس' : num(m) + ' زيادة'}</span></td></tr>`; }).join('')}
    </tbody></table></div></section>`;
}
function wGenerate(st, blockers) {
  const o = ui.wopts; const g = ui.wgen;
  const blocked = blockers.length > 0;
  const days = [...new Set(adm.sessions.map(s => s.date))].sort();
  return `<section class="panel">${wHead('الإنشاء التلقائي والتحقق', 'يُنشئ النظام الجدول ثم يتحقق من كل قاعدة. لا يمكن حفظ النتيجة إلا إذا نجحت كل الفحوص الأساسية.', g ? (g.hard ? 'bad' : 'ok') : '')}
    ${blocked ? `<div class="alert-bar">${ic('alert')}<span>لا يمكن الإنشاء قبل حل: ${blockers.map(b => WSTEPS[b - 1][1]).join('، ')}</span><button class="btn sm" data-act="wgo" data-id="${blockers[0]}">اذهب للخطوة</button></div>` : ''}
    <form class="form-grid" data-form="wgen">
      <div class="field wide"><span>نوع الإنشاء</span><div class="radio-chips"><label><input type="radio" name="mode" value="all" ${o.mode === 'all' ? 'checked' : ''}>${ic('bolt')} إنشاء جديد بالكامل <small>(التكليفات المثبّتة بتفضل زي ما هي)</small></label><label><input type="radio" name="mode" value="fill" ${o.mode === 'fill' ? 'checked' : ''}>${ic('scale')} إكمال الناقص + موازنة</label></div></div>
      <div class="gen-row wide gen-auto">${(() => { const up = days.filter(d => d >= todayISO()); const f = (up[0] || days[0] || todayISO()), t = (days.at(-1) || f); const n = adm.sessions.filter(s => s.date >= f && s.date <= t).length;
        return `<input type="hidden" name="from" value="${esc(f)}"><input type="hidden" name="to" value="${esc(t)}"><div class="ga-info">${ic('calendar')}<div><b>الفترة من جدول الامتحانات: ${esc(fmtDay(f))} – ${esc(fmtDay(t))}</b><small>${num(n)} امتحان${up.length && up.length < days.length ? '، الأيام اللي فاتت مش بتتغير' : ''}. اللجان والقاعات جاية من «جدولة الامتحانات».</small></div></div>`; })()}
      <button class="btn big gen-btn" ${blocked ? 'disabled' : ''}>${ic('bolt')} وزّع المراقبين</button></div></form>
    ${g ? verifyHTML(g) : ''}</section>`;
}
function verifyHTML(g) {
  const row = (ok, title, detail, hard) => `<li class="${ok ? 'ok' : hard ? 'bad' : 'warn'}">${ok ? ic('check') : ic('alert')}<span class="grow"><b>${title}</b><small>${detail}</small></span>${hard ? '<em>أساسي</em>' : ''}</li>`;
  return `<div class="verify"><h3 class="sub-h">${ic('shield')} نتيجة التحقق</h3><ul class="checklist">
    ${row(!g.unfilled, 'كل الأماكن مكتملة', g.unfilled ? `${num(g.unfilled)} مكان بدون مراقب` : `${num(g.slots)} مكان`, true)}
    ${row(!g.overlap, 'لا يوجد عضو في لجنتين في نفس الوقت', g.overlap ? `${num(g.overlap)} حالة` : 'صفر حالات', true)}
    ${row(!g.busy, 'لا تكليف وقت عذر أو محاضرة', g.busy ? `${num(g.busy)} حالة` : 'صفر حالات', true)}
    ${row(!g.prof, 'أستاذ المادة لا يراقب وقت مادته', g.prof ? `${num(g.prof)} حالة` : 'صفر حالات', true)}
    ${row(!g.headTitle, 'رئاسة اللجان للوظائف المحددة فقط', g.headTitle ? `${num(g.headTitle)} حالة` : 'صفر حالات', true)}
    ${row(!g.perday, 'الحد اليومي محترم', g.perday ? `${num(g.perday)} حالة` : 'صفر حالات', false)}
    ${row(!g.gap, 'الفاصل بين اللجان محترم', g.gap ? `${num(g.gap)} استثناء عند العجز (للمراجعة)` : 'صفر استثناءات', false)}
    ${row(g.hours <= 120, 'تساوي الساعات', `الفرق ${fmtDuration(g.hours)}`, false)}
    ${row(g.headSpread <= 1, 'تساوي الرئاسة', `الفرق ${num(g.headSpread)}`, false)}
    ${row(g.resSpread <= 1, 'تساوي الاحتياطي', `الفرق ${num(g.resSpread)}`, false)}
  </ul>
  <div class="wactions">${g.hard ? `<div class="alert-bar">${ic('alert')}<span>لا يمكن الحفظ: ${num(g.hard)} مخالفة أساسية. راجع الخطوة ٥ أو القواعد ثم أعد الإنشاء.</span></div>` : `<button class="btn big" data-act="wSave">${ic('check')} حفظ الجدول (${num(g.changes)} تغيير)</button>`}<button class="btn outline" data-act="wDiscard">تجاهل النتيجة</button></div></div>`;
}
function runGeneration(mode, from, to) {
  const res = Sched.run(adm, { mode, fromDate: from || undefined, toDate: to || undefined, relax: adm.settings.relax !== false, balance: true });
  const st = { ...adm, assignments: res.assignments };
  const issues = Sched.validate(st);
  const count = r => issues.filter(i => i.type === 'rule' && i.reasons.includes(r)).length;
  const L = Sched.loads(st);
  const inRange = s => (!from || s.date >= from) && (!to || s.date <= to);
  const slots = adm.sessions.filter(inRange).reduce((n, s) => n + Sched.slotsFor(s).length, 0);
  const unfilled = issues.filter(i => i.type === 'unfilled' && inRange(adm.sessions.find(s => s.id === i.sessionId))).reduce((n, i) => n + i.count, 0);
  const elig = adm.staff.filter(eligible).map(p => L.get(p.id));
  const span = f => { const v = elig.map(f); return v.length ? Math.max(...v) - Math.min(...v) : 0; };
  const headIds = adm.staff.filter(p => p.active !== false && p.canHead && headAllowed(p.title)).map(p => L.get(p.id).roles.head || 0);
  const resIds = adm.staff.filter(p => p.active !== false && p.canReserve).map(p => L.get(p.id).roles.reserve || 0);
  const g = { res, slots, unfilled, overlap: count('overlap') + count('same'), busy: count('busy'), prof: count('professor'), headTitle: count('headTitle') + count('role') + count('inactive'), perday: count('perday'), gap: res.assignments.filter(a => a.warn).length, hours: span(l => l.min), headSpread: headIds.length ? Math.max(...headIds) - Math.min(...headIds) : 0, resSpread: resIds.length ? Math.max(...resIds) - Math.min(...resIds) : 0, changes: res.changes.length };
  g.hard = g.unfilled + g.overlap + g.busy + g.prof + g.headTitle;
  return g;
}

// ---------- Reset / start over ----------
const RESETS = [['assignments', 'مسح التكليفات فقط', 'تبقى الامتحانات والأعضاء والقاعات والأعذار — ابدأ التوزيع من الصفر.', false], ['schedule', 'مسح الجدول', 'حذف كل الامتحانات وتكليفاتها — يبقى الأعضاء والقاعات والأعذار.', false], ['all', 'بدء موسم جديد', 'حذف الامتحانات والتكليفات والأعذار والانشغالات والقاعات — يبقى الأعضاء والإعدادات.', true], ['fresh', 'نظام فارغ تمامًا', 'حذف كل البيانات بما فيها الأعضاء — تبقى الإعدادات وحسابات الإدارة فقط.', true], ['seed', 'استرجاع البيانات التجريبية', 'إرجاع البيانات المستوردة من الشيت الأصلي (للتجربة).', true]];
function resetImpact(k) {
  const req = (adm.requests || []).length, rows = [];
  const add = (label, n) => rows.push([label, n]);
  add('تكليفات', adm.assignments.length);
  if (k !== 'assignments') add('امتحانات', adm.sessions.length);
  if (['all', 'fresh'].includes(k)) { add('أعذار وطلبات', req); add('انشغالات وتدريس', (adm.busy || []).length); add('قاعات', adm.rooms.length); }
  if (k === 'fresh') add('أعضاء', adm.staff.length);
  return rows;
}
function resetFlowHTML() {
  const { k, step, backup } = ui.rs; const [, t, d] = RESETS.find(x => x[0] === k);
  const steps = ['ما سيُحذف', 'نسخة احتياطية', 'التأكيد'];
  const bar = `<ol class="rs-steps">${steps.map((x, i) => `<li class="${i + 1 < step ? 'ok' : i + 1 === step ? 'on' : ''}"><span>${i + 1 < step ? ic('check') : num(i + 1)}</span>${x}</li>`).join('')}</ol>`;
  const head = `<h2>${esc(t)}</h2><p class="muted" style="margin:6px 0 14px">${esc(d)}</p>`;
  if (step === 4) return `<div class="rs-done">${ic('check')}<h2>تم ${esc(t)}</h2><p class="muted">${backup ? 'النسخة الاحتياطية اتنزلت على جهازك — تقدر تسترجعها من الإعدادات.' : 'تم بدون نسخة احتياطية.'}</p><button type="button" class="btn primary big" data-act="rsStart">${ic('bolt')} ابدأ إنشاء الجدول</button></div>`;
  if (step === 1) {
    const rows = k === 'seed' ? [] : resetImpact(k);
    return head + bar + (rows.length ? `<div class="rs-impact">${rows.map(([l, n]) => `<div><small>${l}</small><b>${num(n)}</b></div>`).join('')}</div>` : '<div class="order-note">سيتم استبدال كل البيانات الحالية بالبيانات الأصلية من الشيت.</div>') +
      `<p class="muted" style="margin-top:12px">${ic('check')} يبقى: ${k === 'assignments' ? 'الامتحانات والأعضاء والقاعات والأعذار' : k === 'schedule' ? 'الأعضاء والقاعات والأعذار' : k === 'all' ? 'الأعضاء والإعدادات' : 'الإعدادات وحسابات الإدارة'}</p>
      <div class="rs-nav"><button type="button" class="btn outline" data-act="close">إلغاء</button><button type="button" class="btn primary" data-act="rsNext">التالي</button></div>`;
  }
  if (step === 2) return head + bar + `<div class="rs-choice"><button type="button" class="rs-opt rec" data-act="rsBackup">${ic('download')}<b>نزّل نسخة احتياطية وكمّل</b><small>مُوصى به — ملف JSON تقدر ترجّع منه كل حاجة</small></button><button type="button" class="rs-opt" data-act="rsNext">${ic('alert')}<b>كمّل بدون نسخة</b><small>مش هتقدر ترجع البيانات بعد المسح</small></button></div>
      <div class="rs-nav"><button type="button" class="btn outline" data-act="rsBack">رجوع</button></div>`;
  return head + bar + `<div class="rs-final ${backup ? 'safe' : ''}">${ic(backup ? 'check' : 'alert')}<div><b>${backup ? 'النسخة الاحتياطية جاهزة' : 'بدون نسخة احتياطية'}</b><small>اضغط الزرار لتنفيذ «${esc(t)}». الإجراء يؤثر على كل المستخدمين.</small></div></div>
    <div class="rs-nav"><button type="button" class="btn outline" data-act="rsBack">رجوع</button><button type="button" class="btn danger big" data-act="rsGo">${ic('trash')} ${esc(t)} الآن</button></div>`;
}
function resetPanelHTML() {
  return `<section class="panel danger-zone"><h3 class="sub-h">${ic('trash')} البدء من جديد</h3><p class="muted">اختار نوع المسح وامشِ على الخطوات: تشوف اللي هيتحذف ← نسخة احتياطية ← تأكيد.</p>
    <div class="reset-grid">${RESETS.map(([k, t, d, dean]) => `<button type="button" class="reset-card" data-act="resetAsk" data-id="${k}" ${dean && !isDean() ? 'disabled title="للعميد فقط"' : ''}><b>${t}</b><small>${d}</small>${dean ? '<em>للعميد</em>' : ''}</button>`).join('')}</div></section>`;
}

// ---------- Excel schedule import ----------
function schedImportHTML(err = '') {
  return `<h2>استيراد الجدول من Excel</h2><p class="muted" style="margin:6px 0 16px">يدعم شكلين: <b>شيت المراقبات</b> (مثل الشيت الأصلي: صفوف التاريخ والمادة وأستاذ المادة، وعمود لكل امتحان، وتكليفات «لجنة أ ف 2 / ر.ل.ف / (ح)») أو <b>قائمة امتحانات</b> بأعمدة: التاريخ، من، إلى، المادة، الفرقة، أستاذ المادة، القاعات (مثل: المسرح:12، مدرج 2:8).</p>${err ? `<div class="order-note">${esc(err)}</div>` : ''}
    <label class="drop">${ic('file')}<b>اختر ملف Excel (.xlsx) أو CSV</b><small>يتم التعرف على الشكل تلقائيًا وتظهر معاينة قبل أي تغيير</small><input type="file" accept=".xlsx,.csv" data-change="schedFile" hidden></label>`;
}
function schedPreviewHTML() {
  const P = ui.splan; const byName = new Map(adm.staff.map(p => [norm(p.name), p]));
  const days = [...new Set(P.sessions.map(s => s.date).filter(Boolean))].sort();
  const profs = [...new Set(P.sessions.map(s => s.professor).filter(Boolean))];
  const newStaff = P.staff.filter(x => !byName.has(norm(x.name))).length;
  const newProfs = profs.filter(n => !byName.has(norm(n))).length;
  const rooms = [...new Set(P.sessions.flatMap(s => s.rooms.map(r => r.name)))];
  return `<h2>معاينة استيراد الجدول</h2><p class="muted" style="margin:6px 0 14px">${esc(P.file)} — ${P.format === 'matrix' ? 'شيت مراقبات (امتحانات + تكليفات)' : 'قائمة امتحانات (بدون تكليفات)'}${P.sheet ? ` · الورقة «${esc(P.sheet)}»` : ''}</p>
    <div class="stats compact">${stat('امتحانات', num(P.sessions.length))}${stat('أيام', num(days.length))}${stat('تكليفات', num(P.assignments.length))}${stat('قاعات', num(rooms.length))}</div>
    <div class="stats compact">${stat('مراقبون في الملف', num(P.staff.length))}${stat('جدد سيُضافون', num(newStaff))}${stat('أساتذة مواد', num(profs.length))}${stat('أساتذة جدد', num(newProfs))}</div>
    ${days.length ? `<p class="muted">من ${esc(fmtDay(days[0]))} إلى ${esc(fmtDay(days[days.length - 1]))}</p>` : ''}
    ${P.warnings.length ? `<div class="order-note">${P.warnings.slice(0, 6).map(esc).join('<br>')}</div>` : ''}
    <div class="table-wrap" style="margin:12px 0"><table class="stack-table"><thead><tr><th>التاريخ</th><th>الوقت</th><th>المادة</th><th>الفرقة</th><th>القاعات</th></tr></thead><tbody>${P.sessions.slice(0, 8).map(s => `<tr><td data-label="التاريخ">${esc(s.date ? fmtDayShort(s.date) : '—')}</td><td data-label="الوقت" class="nowrap">${esc(timeRange(s))}</td><td data-label="المادة">${esc(s.subject)}</td><td data-label="الفرقة">${esc(s.grade)}</td><td data-label="القاعات">${esc(s.rooms.map(r => `${r.name} (${r.proctors})`).join('، '))}</td></tr>`).join('')}</tbody></table></div>
    <form class="stack-form" data-form="schedCommit">
      <div class="field"><span>طريقة الاستيراد</span><div class="radio-chips"><label><input type="radio" name="mode" value="replace" checked>استبدال الجدول الحالي</label><label><input type="radio" name="mode" value="merge">إضافة للجدول الحالي</label></div></div>
      ${P.format === 'matrix' ? '<label class="check-line"><input type="checkbox" name="withAssign" checked> استيراد التكليفات الموجودة في الملف (بدون تحديد = امتحانات فقط ثم إنشاء تلقائي)</label>' : ''}
      <button class="btn primary block">${ic("check")} استيراد ${num(P.sessions.length)} امتحان</button></form>`;
}
function applySchedulePlan(P, mode, withAssign) {
  const byName = new Map(adm.staff.map(p => [norm(p.name), p]));
  const codes = new Set(adm.staff.map(p => p.code));
  const addStaff = (name, title, extra = {}) => {
    const k = norm(name); if (!k) return null; if (byName.has(k)) return byName.get(k);
    const category = catOf('', title, name); const doc = category === 'doctor';
    let code = genCode(); while (codes.has(code)) code = genCode(); codes.add(code);
    const p = { id: uid('s'), name: clean(name), title: fixTitle(title) || (doc ? 'دكتور' : ''), category, dept: '', phone: '', code, canHead: !doc && headAllowed(fixTitle(title)), canProctor: !doc, canReserve: !doc, factor: 1, active: true, ...extra };
    adm.staff.push(p); byName.set(k, p); return p;
  };
  function clean(v) { return String(v || '').replace(/\s+/g, ' ').trim(); }
  P.staff.forEach(x => addStaff(x.name, x.title));
  const key = s => [s.date, s.start, norm(s.subject), norm(s.grade)].join('|');
  const existing = new Set(mode === 'merge' ? adm.sessions.map(key) : []);
  const idMap = new Map(); const sessions = [];
  for (const s of P.sessions) {
    if (!s.date || existing.has(key(s))) continue;
    const prof = s.professor ? addStaff(s.professor, 'دكتور', { category: 'doctor', phone: fixPhone(s.phone), canHead: false, canProctor: false, canReserve: false }) : null;
    const id = uid('x'); idMap.set(s.id, id);
    sessions.push({ id, date: s.date, start: s.start, end: s.end, grade: s.grade, subject: s.subject, professorId: prof?.id || '', place: s.place, heads: s.heads, reserves: s.reserves, rooms: s.rooms.map(r => ({ name: r.name, proctors: r.proctors, classes: r.classes || [], location: adm.rooms.find(x => x.name === r.name)?.location || '' })) });
  }
  for (const s of sessions) for (const r of s.rooms) {
    let m = adm.rooms.find(x => x.name === r.name);
    if (!m) adm.rooms.push(m = { id: uid('r'), name: r.name, location: '', proctors: r.proctors, classes: [] });
    m.proctors = Math.max(Number(m.proctors) || 0, r.proctors); m.classes = [...new Set([...(m.classes || []), ...r.classes])].sort((a, b) => a - b);
  }
  const assigns = withAssign ? P.assignments.filter(a => idMap.has(a.sessionId)).map(a => ({ id: uid('a'), sessionId: idMap.get(a.sessionId), staffId: byName.get(norm(a.staffName))?.id, role: a.role, room: a.room, cls: a.cls, locked: false, source: 'import' })).filter(a => a.staffId) : [];
  if (mode === 'replace') { adm.sessions = sessions; adm.assignments = assigns; }
  else { adm.sessions.push(...sessions); adm.assignments.push(...assigns); }
  cache = null;
  return { sessions: sessions.length, assigns: assigns.length };
}

// ---------- Actions ----------
Object.assign(A, {
  wgo: el => { ui.wstep = Number(el.dataset.id); if (ui.tab !== 'build') { ui.tab = 'build'; render(); } else refreshAdmin(); window.scrollTo(0, 0); },
  wApprove: async el => { await A.approve(el); refreshAdmin(); },
  wSave: async () => {
    const g = ui.wgen; if (!g || g.hard) return;
    adm.assignments = g.res.assignments; cache = null;
    if (await save(`تم حفظ الجدول — ${num(g.changes)} تغيير.`)) { ui.wgen = null; ui.tab = 'schedule'; render(); }
  },
  wDiscard: () => { ui.wgen = null; refreshAdmin(); },
  schedImport: () => openDialog(schedImportHTML(), { wide: true, label: 'استيراد الجدول' }),
  resetAsk: el => { ui.rs = { k: el.dataset.id, step: 1, backup: false }; openDialog(resetFlowHTML(), { label: 'البدء من جديد' }); },
  rsNext: () => { ui.rs.step++; patch(dialogBody(), resetFlowHTML()); },
  rsBack: () => { ui.rs.step--; patch(dialogBody(), resetFlowHTML()); },
  rsBackup: () => { download(`legan-backup-before-reset-${todayISO()}.json`, JSON.stringify(adm, null, 1), 'application/json'); ui.rs.backup = true; ui.rs.step = 3; patch(dialogBody(), resetFlowHTML()); },
  rsGo: async el => {
    el.disabled = true;
    try {
      await api('/api/admin/reset', jsonOpts('POST', { scope: ui.rs.k }));
      await loadState(); ui.wgen = null; ui.wstep = 1; ui.rs.step = 4; refreshAdmin(); patch(dialogBody(), resetFlowHTML());
    } catch (e) { el.disabled = false; toast(errText(e), 'error'); }
  },
  rsStart: () => { closeDialog(); ui.wstep = 1; refreshAdmin(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
});
Object.assign(F, {
  wgen: form => {
    const d = Object.fromEntries(new FormData(form));
    ui.wopts = { mode: d.mode, from: d.from, to: d.to };
    if (d.to && d.from && d.to < d.from) return toast('تاريخ النهاية قبل البداية.', 'error');
    const t = performance.now();
    ui.wgen = runGeneration(d.mode === 'fill' ? 'fill' : 'all', d.from, d.to);
    refreshAdmin();
    toast(`تم الإنشاء في ${num(Math.round(performance.now() - t))} ms — راجع نتيجة التحقق.`, ui.wgen.hard ? 'error' : 'success');
    setTimeout(() => $('.verify')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  },
  schedCommit: async form => {
    const fd = new FormData(form);
    const r = applySchedulePlan(ui.splan, fd.get('mode') === 'merge' ? 'merge' : 'replace', fd.has('withAssign'));
    if (await save(`تم استيراد ${num(r.sessions)} امتحان${r.assigns ? ` و${num(r.assigns)} تكليف` : ''}.`)) { ui.splan = null; closeDialog(); ui.wgen = null; refreshAdmin(); }
  }
});
Object.assign(C, {
  schedFile: async el => {
    const file = el.files?.[0]; if (!file) return;
    try {
      const sheets = await SheetReader.readSheetFile(file);
      const plan = SchedImport.parseSchedule(sheets);
      if (!plan) return patch(dialogBody(), schedImportHTML('لم يتم التعرف على شكل الجدول. تأكد من وجود صف «اسم المراقب» مع أعمدة الأوقات، أو أعمدة: التاريخ، من، إلى، المادة.'));
      ui.splan = { ...plan, file: file.name };
      patch(dialogBody(), schedPreviewHTML());
    } catch (e) {
      const m = { xls: 'صيغة .xls القديمة غير مدعومة. احفظ الملف بصيغة .xlsx.', browser: 'المتصفح لا يدعم قراءة Excel. استخدم Chrome أو Edge حديث.', notzip: 'الملف ليس Excel صالحًا.' };
      patch(dialogBody(), schedImportHTML(m[e.message] || 'تعذرت قراءة الملف.'));
    }
  }
});

// ---------- Review the generated schedule before saving (by day / by person / changes) ----------
Object.assign(ui, { wview: 'day', wday: null, wterm: '' });
function draftList(g) { return s => g.res.assignments.filter(a => a.sessionId === s.id).map(a => ({ ...a, name: staffName(a.staffId) })); }
function genReviewHTML(g) {
  const days = [...new Set(adm.sessions.map(s => s.date))].sort();
  if (!days.includes(ui.wday)) ui.wday = days.find(d => d >= (ui.wopts.from || '')) || days[0];
  const seg = (id, label) => `<button type="button" data-act="wview" data-id="${id}" aria-pressed="${ui.wview === id}">${label}</button>`;
  let body = '';
  if (ui.wview === 'day') {
    const list = adm.sessions.filter(s => s.date === ui.wday);
    body = `<div class="chips">${days.map(d => `<button type="button" class="chip" aria-pressed="${d === ui.wday}" data-act="wday" data-id="${esc(d)}">${esc(fmtDayShort(d))}</button>`).join('')}</div><div style="margin-top:12px">${daySheetHTML(admSessions(list), draftList(g))}</div>`;
  } else if (ui.wview === 'person') {
    body = `<div class="toolbar" style="margin-bottom:10px">${searchBox('wSearch', ui.wterm, 'wsearch', 'ابحث باسم العضو…')}</div><div id="wperson">${personReviewHTML(g)}</div>`;
  } else {
    body = g.res.changes.length ? `<ul class="change-list">${g.res.changes.slice(0, 400).map(changeLine).join('')}</ul>` : '<p class="muted">لا توجد تغييرات.</p>';
  }
  return `<div class="review-box"><div class="panel-head"><h3 class="sub-h">${ic('search')} مراجعة الجدول قبل الحفظ</h3><div class="seg">${seg('day', 'حسب اليوم')}${seg('person', 'حسب العضو')}${seg('changes', `التغييرات (${num(g.res.changes.length)})`)}</div></div>${body}</div>`;
}
function personReviewHTML(g) {
  const L = Sched.loads({ ...adm, assignments: g.res.assignments });
  const f = (() => { const v = adm.staff.filter(eligible).map(p => L.get(p.id).min); return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length); })();
  const t = ui.wterm.trim();
  const rows = adm.staff.filter(p => eligible(p) && (!t || has(p.name, t))).map(p => ({ p, l: L.get(p.id) })).sort((a, b) => b.l.min - a.l.min);
  return `<div class="table-wrap"><table class="stack-table"><thead><tr><th>العضو</th><th>اللجان</th><th>الساعات</th><th>فرق عن المتوسط</th><th>رئاسة</th><th>احتياطي</th><th>الأيام</th><th>التفاصيل</th></tr></thead><tbody>
    ${rows.slice(0, 200).map(({ p, l }) => { const mine = g.res.assignments.filter(a => a.staffId === p.id).map(a => ({ a, s: idx().sessions.get(a.sessionId) })).filter(x => x.s).sort((x, y) => byTime(x.s, y.s)); const d = new Set(mine.map(x => x.s.date)).size;
      return `<tr><td data-label="العضو"><b>${esc(p.name)}</b><br><small class="muted">${esc(p.title)}</small></td><td data-label="اللجان">${num(l.count)}</td><td data-label="الساعات">${hours(l.min)}</td><td data-label="فرق عن المتوسط">${devBadge(l.min - f)}</td><td data-label="رئاسة">${num(l.roles.head || 0)}</td><td data-label="احتياطي">${num(l.roles.reserve || 0)}</td><td data-label="الأيام">${num(d)}</td><td data-label=""><details class="mini-details"><summary>عرض</summary><ul>${mine.map(({ a, s }) => `<li>${esc(fmtDayShort(s.date))} · ${esc(timeRange(s))} — ${esc(s.subject)} <span class="pill role-${a.role}">${ROLE[a.role]}</span>${a.room ? ` <small>${esc(a.room)}${a.cls ? ' ف ' + num(a.cls) : ''}</small>` : ''}</li>`).join('')}</ul></details></td></tr>`; }).join('')}
  </tbody></table></div>`;
}
const _verify = verifyHTML;
// eslint-disable-next-line no-func-assign
verifyHTML = g => _verify(g) + genReviewHTML(g);
Object.assign(A, {
  wview: el => { ui.wview = el.dataset.id; const box = $('.review-box'); if (box && ui.wgen) box.outerHTML = genReviewHTML(ui.wgen); },
  wday: el => { ui.wday = el.dataset.id; const box = $('.review-box'); if (box && ui.wgen) box.outerHTML = genReviewHTML(ui.wgen); }
});
Object.assign(I, { wSearch: debounce(el => { ui.wterm = el.value; if (ui.wgen) patch($('#wperson'), personReviewHTML(ui.wgen)); }, 200) });

// ---------- Participation by department + custom statistics builder ----------
Object.assign(ui, { dby: 'dept', sb: { measure: 'hours', by: 'dept', chart: 'bar', from: '', to: '' } });
const SB_BY = [['dept', 'القسم'], ['title', 'الوظيفة'], ['category', 'الفئة'], ['day', 'اليوم'], ['grade', 'الفرقة'], ['room', 'القاعة'], ['role', 'المهمة'], ['staff', 'العضو']];
const SB_MEASURE = [['hours', 'الساعات'], ['count', 'عدد التكليفات'], ['members', 'عدد الأعضاء المشاركين'], ['avg', 'متوسط الساعات للعضو'], ['head', 'رئاسة لجنة فرعية'], ['proctor', 'مراقبة'], ['reserve', 'احتياطي'], ['excuses', 'الأعذار المعتمدة']];
function groupKey(by, a, p, s) {
  switch (by) {
    case 'dept': return p?.dept || 'بدون قسم';
    case 'title': return p?.title || 'بدون وظيفة';
    case 'category': return catLabel(p?.category);
    case 'day': return s ? fmtDayShort(s.date) : '—';
    case 'grade': return s?.grade || '—';
    case 'room': return a?.role === 'proctor' ? a.room || '—' : ROLE[a?.role] || '—';
    case 'role': return ROLE[a?.role] || '—';
    default: return p?.name || '—';
  }
}
function aggregate(measure, by, from, to) {
  const X = idx(); const groups = new Map();
  const g = k => { if (!groups.has(k)) groups.set(k, { min: 0, count: 0, staff: new Set(), head: 0, proctor: 0, reserve: 0, excuses: 0 }); return groups.get(k); };
  const inRange = d => (!from || d >= from) && (!to || d <= to);
  if (measure === 'excuses') {
    for (const r of adm.requests.filter(r => r.status === 'approved' && inRange(r.dateFrom || ''))) { const p = X.staff.get(r.staffId); g(groupKey(by, null, p, r.dateFrom ? { date: r.dateFrom, grade: '' } : null)).excuses++; }
  } else {
    for (const a of adm.assignments) {
      const s = X.sessions.get(a.sessionId); if (!s || !inRange(s.date)) continue;
      const p = X.staff.get(a.staffId); const x = g(groupKey(by, a, p, s));
      x.min += Sched.dur(s); x.count++; x.staff.add(a.staffId); x[a.role]++;
    }
  }
  const val = x => ({ hours: x.min / 60, count: x.count, members: x.staff.size, avg: x.staff.size ? x.min / 60 / x.staff.size : 0, head: x.head, proctor: x.proctor, reserve: x.reserve, excuses: x.excuses }[measure]);
  const rows = [...groups].map(([label, x]) => ({ label, value: Math.round(val(x) * 10) / 10, x })).filter(r => r.value > 0).sort((a, b) => by === 'grade' ? gradeCmp(a.label, b.label) : b.value - a.value);
  return rows;
}
function deptHTML() {
  const X = idx(); const by = ui.dby;
  const groups = new Map();
  for (const p of adm.staff.filter(eligible)) { const k = groupKey(by, null, p, null); if (!groups.has(k)) groups.set(k, { members: 0, min: 0, count: 0, head: 0, reserve: 0 }); groups.get(k).members++; const l = X.loads.get(p.id) || { min: 0, count: 0, roles: {} }; const gr = groups.get(k); gr.min += l.min; gr.count += l.count; gr.head += l.roles.head || 0; gr.reserve += l.roles.reserve || 0; }
  const total = [...groups.values()].reduce((t, x) => t + x.min, 0) || 1;
  const totalM = [...groups.values()].reduce((t, x) => t + x.members, 0) || 1;
  const rows = [...groups].sort((a, b) => b[1].min - a[1].min);
  const noDept = by === 'dept' && rows.length === 1 && rows[0][0] === 'بدون قسم';
  const seg = (id, l) => `<button type="button" data-act="dby" data-id="${id}" aria-pressed="${by === id}">${l}</button>`;
  return `<section class="panel"><div class="panel-head"><h2>نسبة المشاركة والساعات</h2><div class="seg">${seg('dept', 'حسب القسم')}${seg('title', 'حسب الوظيفة')}${seg('category', 'حسب الفئة')}</div></div>
    ${noDept ? `<div class="order-note">لم يُسجَّل القسم للأعضاء بعد — أضفه من «أعضاء الهيئة» (تعديل العضو) أو عمود «القسم» في استيراد Excel. يمكنك العرض حسب الوظيفة الآن.</div>` : ''}
    <div class="charts-grid two">${donut('نسبة الساعات', rows.map(([k, x]) => ({ label: k, value: Math.round(x.min / 60) })), { sub: 'ساعة' })}${donut('نسبة الأعضاء المشاركين', rows.map(([k, x]) => ({ label: k, value: x.members })), { sub: 'عضو' })}</div>
    <div class="table-wrap"><table class="stack-table"><thead><tr><th>${by === 'dept' ? 'القسم' : by === 'title' ? 'الوظيفة' : 'الفئة'}</th><th>الأعضاء</th><th>نسبة المشاركة</th><th>التكليفات</th><th>الساعات</th><th>نسبة الساعات</th><th>متوسط الساعات للعضو</th><th>رئاسة</th><th>احتياطي</th></tr></thead><tbody>
    ${rows.map(([k, x]) => `<tr><td data-label="المجموعة"><b>${esc(k)}</b></td><td data-label="الأعضاء">${num(x.members)}</td><td data-label="نسبة المشاركة">${num(Math.round(x.members / totalM * 100))}%</td><td data-label="التكليفات">${num(x.count)}</td><td data-label="الساعات">${hours(x.min)}</td><td data-label="نسبة الساعات"><span class="pct"><i style="width:${(x.min / total * 100).toFixed(1)}%"></i><b>${num(Math.round(x.min / total * 100))}%</b></span></td><td data-label="متوسط الساعات">${hours(x.members ? x.min / x.members : 0)}</td><td data-label="رئاسة">${num(x.head)}</td><td data-label="احتياطي">${num(x.reserve)}</td></tr>`).join('')}
    </tbody></table></div></section>`;
}
function builderHTML() {
  const b = ui.sb; const rows = aggregate(b.measure, b.by, b.from, b.to);
  const mLabel = SB_MEASURE.find(x => x[0] === b.measure)[1]; const byLabel = SB_BY.find(x => x[0] === b.by)[1];
  const total = rows.reduce((t, r) => t + r.value, 0) || 1;
  const chart = b.chart === 'donut' ? donut(`${mLabel} حسب ${byLabel}`, rows.map(r => ({ label: r.label, value: r.value })), { sub: mLabel }) : b.chart === 'bar' ? bars(`${mLabel} حسب ${byLabel}`, rows.slice(0, 25).map(r => ({ label: r.label, value: r.value }))) : '';
  const opt = (list, cur) => list.map(([k, l]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${l}</option>`).join('');
  return `<section class="panel builder"><div class="panel-head"><h2>${ic('chart')} إنشاء إحصائية</h2><button class="btn outline sm" data-act="sbExport">${ic('download')} تصدير Excel</button></div>
    <form class="sb-form" data-form="sb" data-change="sbLive"><label class="field"><span>المقياس</span><select name="measure">${opt(SB_MEASURE, b.measure)}</select></label><label class="field"><span>حسب</span><select name="by">${opt(SB_BY, b.by)}</select></label><label class="field"><span>الشكل</span><select name="chart">${opt([['bar', 'أعمدة'], ['donut', 'دونات'], ['table', 'جدول فقط']], b.chart)}</select></label><label class="field"><span>من تاريخ</span><input type="date" name="from" value="${esc(b.from)}"></label><label class="field"><span>إلى تاريخ</span><input type="date" name="to" value="${esc(b.to)}"></label></form>
    <div id="sb-out">${rows.length ? `${chart}<div class="table-wrap" style="margin-top:14px"><table class="stack-table"><thead><tr><th>${byLabel}</th><th>${mLabel}</th><th>النسبة</th></tr></thead><tbody>${rows.slice(0, 100).map(r => `<tr><td data-label="${byLabel}">${esc(r.label)}</td><td data-label="${mLabel}"><b>${num(r.value)}</b></td><td data-label="النسبة">${['avg'].includes(b.measure) ? '—' : num(Math.round(r.value / total * 100)) + '%'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><strong>لا توجد بيانات لهذه الاختيارات</strong></div>'}</div></section>`;
}
const _statsTab = statsTab;
// eslint-disable-next-line no-func-assign
statsTab = () => _statsTab() + deptHTML() + builderHTML();
Object.assign(A, {
  dby: el => { ui.dby = el.dataset.id; refreshAdmin(); },
  sbExport: () => { const b = ui.sb; const rows = aggregate(b.measure, b.by, b.from, b.to); download(`احصائية-${todayISO()}.csv`, csv([[SB_BY.find(x => x[0] === b.by)[1], SB_MEASURE.find(x => x[0] === b.measure)[1]], ...rows.map(r => [r.label, r.value])])); }
});
Object.assign(C, { sbLive: el => { const d = Object.fromEntries(new FormData(el.closest('form'))); ui.sb = { measure: d.measure, by: d.by, chart: d.chart, from: d.from, to: d.to }; const t = document.createElement('div'); t.innerHTML = builderHTML(); patch($('#sb-out'), t.querySelector('#sb-out').innerHTML); } });
