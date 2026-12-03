/* LEGAN — measurable fairness, before/after comparison, simulation, archive of approved schedules, audit log.
   Loaded after wizard.js. Everything here reads the same data the scheduler uses, so the numbers shown to the
   dean are exactly the numbers the engine optimised. */
'use strict';

// ---------- Fairness metrics (work on the live schedule or on any archived snapshot) ----------
const mins = s => Sched.toMin(s.end) - Sched.toMin(s.start);
function fairMetrics({ sessions, assignments, people, headPeople, maxGap }) {
  const S = new Map(sessions.map(s => [s.id, s]));
  const per = new Map(people.map(id => [id, { min: 0, n: 0, head: 0, reserve: 0, days: new Map() }]));
  for (const a of assignments) {
    const s = S.get(a.sessionId); if (!s) continue;
    if (!per.has(a.staffId)) per.set(a.staffId, { min: 0, n: 0, head: 0, reserve: 0, days: new Map() });
    const p = per.get(a.staffId); p.min += mins(s); p.n++;
    if (a.role === 'head') p.head++; if (a.role === 'reserve') p.reserve++;
    if (!p.days.has(s.date)) p.days.set(s.date, []); p.days.get(s.date).push(s);
  }
  let longGaps = 0, overlaps = 0, busyDays = 0;
  for (const p of per.values()) for (const list of p.days.values()) {
    busyDays++;
    list.sort((x, y) => x.start.localeCompare(y.start));
    for (let i = 1; i < list.length; i++) {
      const gap = Sched.toMin(list.at(i).start) - Sched.toMin(list.at(i - 1).end);
      if (gap < 0) overlaps++; else if (gap > maxGap) longGaps++;
    }
  }
  const vals = [...per.values()];
  const h = vals.map(p => p.min / 60);
  const stats = arr => {
    if (!arr.length) return { mean: 0, min: 0, max: 0, range: 0, sd: 0 };
    const mean = arr.reduce((x, y) => x + y, 0) / arr.length;
    const sd = Math.sqrt(arr.reduce((x, y) => x + (y - mean) ** 2, 0) / arr.length);
    return { mean, min: Math.min(...arr), max: Math.max(...arr), range: Math.max(...arr) - Math.min(...arr), sd };
  };
  const gini = arr => { const v = [...arr].sort((x, y) => x - y), n = v.length, sum = v.reduce((x, y) => x + y, 0); if (!n || !sum) return 0; return v.reduce((acc, x, i) => acc + (2 * (i + 1) - n - 1) * x, 0) / (n * sum); };
  const within = (arr, tol) => { const m = stats(arr).mean; return arr.length ? arr.filter(x => Math.abs(x - m) <= tol + 1e-9).length / arr.length : 1; };
  const headVals = headPeople.map(id => per.get(id)?.head || 0);
  const resVals = vals.map(p => p.reserve);
  const H = stats(h), HD = stats(headVals), RS = stats(resVals);
  // Score = share of people inside the tolerance band: hours ±1 h (60 %), chairing ±1 (20 %), reserve ±1 (20 %).
  const sh = within(h, 1) * 100, shd = within(headVals, 1) * 100, srs = within(resVals, 1) * 100;
  return {
    people: vals.length, assignments: assignments.length, hours: H, gini: gini(h), heads: HD, reserves: RS,
    withinH: sh, withinHead: shd, withinRes: srs, longGaps, overlaps, busyDays,
    score: Math.round(0.6 * sh + 0.2 * shd + 0.2 * srs), hist: h
  };
}
const gradeOf = sc => sc >= 95 ? ['ممتاز', 's-ok'] : sc >= 85 ? ['جيد جدًا', 's-ok'] : sc >= 70 ? ['جيد', 's-warn'] : ['يحتاج تحسين', 's-bad'];
function liveMetrics(assignments = adm.assignments) {
  const people = adm.staff.filter(eligible).map(p => p.id);
  const headPeople = adm.staff.filter(p => p.active !== false && p.canHead && headAllowed(p.title)).map(p => p.id);
  return fairMetrics({ sessions: adm.sessions, assignments, people, headPeople, maxGap: Number(adm.settings.maxGap) || 30 });
}
function snapMetrics(snap) {
  const ids = [...new Set(snap.assignments.map(a => a.staffId))];
  const title = new Map(snap.assignments.map(a => [a.staffId, a.title]));
  const headPeople = ids.filter(id => headAllowed(title.get(id)));
  return fairMetrics({ sessions: snap.sessions, assignments: snap.assignments, people: ids, headPeople, maxGap: Number(adm.settings.maxGap) || 30 });
}

// ---------- Archive & audit data (loaded on demand) ----------
Object.assign(ui, { arch: null, archFull: new Map(), cmpId: '', cmpB: 'live', audit: null, auditTerm: '', sims: null });
async function loadArchive(force) {
  if (ui.arch && !force) return ui.arch;
  try { ui.arch = (await api('/api/admin/archive')).items; } catch { ui.arch = []; }
  if (!ui.cmpId) ui.cmpId = (ui.arch.find(x => x.baseline) || ui.arch[0])?.id || '';
  return ui.arch;
}
async function snapFull(id) {
  if (!id || id === 'live') return null;
  if (!ui.archFull.has(id)) ui.archFull.set(id, await api('/api/admin/archive/' + encodeURIComponent(id)));
  return ui.archFull.get(id);
}
async function loadAudit(more) {
  const skip = more && ui.audit ? ui.audit.items.length : 0;
  const r = await api(`/api/admin/audit?skip=${skip}&take=50`);
  ui.audit = more && ui.audit ? { total: r.total, items: [...ui.audit.items, ...r.items] } : r;
}

// ---------- Fairness index panel + before / after comparison ----------
const pct = v => num(Math.round(v)) + '٪';
const h1 = v => num(Math.round(v * 10) / 10);
const ROWS = [
  ['score', 'مؤشر التكافؤ (من 100)', m => m.score, v => num(v), +1],
  ['withinH', 'أعضاء ساعاتهم في حدود ±1 ساعة من المتوسط', m => m.withinH, pct, +1],
  ['range', 'الفرق بين أعلى وأقل ساعات', m => m.hours.range, v => h1(v) + ' س', -1],
  ['sd', 'الانحراف المعياري للساعات', m => m.hours.sd, v => h1(v) + ' س', -1],
  ['gini', 'معامل جيني (0 = تساوٍ تام)', m => m.gini, v => num(Math.round(v * 1000) / 1000), -1],
  ['mean', 'متوسط ساعات العضو', m => m.hours.mean, v => h1(v) + ' س', 0],
  ['headR', 'الفرق في مرات رئاسة اللجنة', m => m.heads.range, v => num(v), -1],
  ['resR', 'الفرق في مرات الاحتياطي', m => m.reserves.range, v => num(v), -1],
  ['gaps', 'فواصل طويلة بين لجان نفس اليوم', m => m.longGaps, v => num(v), -1],
  ['over', 'تعارضات (عضو في لجنتين في نفس الوقت)', m => m.overlaps, v => num(v), -1],
  ['people', 'أعضاء مشاركون', m => m.people, v => num(v), 0],
  ['asg', 'إجمالي التكليفات', m => m.assignments, v => num(v), 0]
];
function deltaCell(a, b, dir) {
  const d = b - a; if (Math.abs(d) < 1e-9 || !dir) return '<span class="muted">—</span>';
  const good = d * dir > 0;
  return `<span class="pill ${good ? 's-ok' : 's-bad'}">${good ? '▲ أفضل' : '▼ أسوأ'}</span>`;
}
function gaugeHTML(m, label) {
  const [g, cls] = gradeOf(m.score); const r = 52, c = 2 * Math.PI * r, f = Math.max(0, Math.min(100, m.score)) / 100;
  return `<div class="gauge"><svg viewBox="0 0 130 130" role="img" aria-label="${esc(label)}: ${m.score}"><circle cx="65" cy="65" r="${r}" fill="none" stroke="var(--soft)" stroke-width="12"/><circle cx="65" cy="65" r="${r}" fill="none" stroke="var(--brand)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 65 65)"/><text x="65" y="66" text-anchor="middle" font-size="30" font-weight="700" fill="var(--brand-dark)">${num(m.score)}</text><text x="65" y="88" text-anchor="middle" font-size="11" fill="var(--muted)">من 100</text></svg><div><small class="muted">${esc(label)}</small><b>${g}</b><span class="pill ${cls}">${pct(m.withinH)} في حدود ±1 ساعة</span></div></div>`;
}
// Grouped bars: how many members fall in each 1-hour band, before vs after (two fixed categorical hues + legend).
function histHTML(a, b, la, lb) {
  const lo = Math.floor(Math.min(...a.hist, ...b.hist, 0)), hi = Math.ceil(Math.max(...a.hist, ...b.hist, 1));
  const bins = []; for (let x = lo; x < hi; x++) bins.push(x);
  if (!bins.length) return '';
  const cnt = (arr, x) => arr.filter(v => v >= x && (v < x + 1 || (x === hi - 1 && v <= hi))).length;
  const A = bins.map(x => cnt(a.hist, x)), B = bins.map(x => cnt(b.hist, x));
  const max = Math.max(1, ...A, ...B), W = 640, H = 210, pad = 34, bw = (W - pad * 2) / bins.length;
  const bar = (v, i, k, color, name) => { const hgt = (v / max) * (H - 60); const x = pad + i * bw + 4 + k * ((bw - 8) / 2 + 1); return v ? `<rect x="${x.toFixed(1)}" y="${(H - 30 - hgt).toFixed(1)}" width="${Math.max(2, (bw - 8) / 2 - 1).toFixed(1)}" height="${hgt.toFixed(1)}" rx="3" fill="${color}"><title>${name}: ${num(v)} عضو بين ${num(bins.at(i))} و${num(bins.at(i) + 1)} ساعة</title></rect>` : ''; };
  return `<figure class="hist"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="توزيع ساعات الأعضاء قبل وبعد"><line x1="${pad}" x2="${W - pad}" y1="${H - 30}" y2="${H - 30}" stroke="var(--line-strong)"/>
    ${bins.map((x, i) => `${bar(A.at(i), i, 0, '#8a94a3', la)}${bar(B.at(i), i, 1, '#1f5fa6', lb)}<text x="${(pad + i * bw + bw / 2).toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="11" fill="var(--muted)">${num(x)}–${num(x + 1)}</text>`).join('')}</svg>
    <figcaption><span class="lg"><i style="background:#8a94a3"></i>${esc(la)}</span><span class="lg"><i style="background:#1f5fa6"></i>${esc(lb)}</span><span class="muted">عدد الأعضاء في كل نطاق ساعات — كلما تجمّعت الأعمدة في نطاق ضيق كان التوزيع أعدل</span></figcaption></figure>`;
}
function compareHTML(ma, mb, la, lb) {
  return `<div class="table-wrap"><table class="stack-table cmp-table"><thead><tr><th>المقياس</th><th>${esc(la)}</th><th>${esc(lb)}</th><th>التغيير</th></tr></thead><tbody>
    ${ROWS.map(([, label, get, fmt, dir]) => { const a = get(ma), b = get(mb); return `<tr><td data-label="المقياس">${label}</td><td data-label="${esc(la)}">${fmt(a)}</td><td data-label="${esc(lb)}"><b>${fmt(b)}</b></td><td data-label="التغيير">${deltaCell(a, b, dir)}</td></tr>`; }).join('')}
  </tbody></table></div>${histHTML(ma, mb, la, lb)}`;
}
function fairIndexHTML() {
  if (!ui.arch) { loadArchive().then(refreshAdmin); }
  const live = liveMetrics();
  const opts = (ui.arch || []).map(x => `<option value="${esc(x.id)}" ${x.id === ui.cmpId ? 'selected' : ''}>${esc(x.name)}${x.baseline ? ' (مرجع)' : ''}</option>`).join('');
  const snap = ui.cmpId && ui.archFull.get(ui.cmpId);
  if (ui.cmpId && !snap) snapFull(ui.cmpId).then(refreshAdmin).catch(() => {});
  const cmp = snap ? (() => { const ma = snapMetrics(snap); const diff = live.score - ma.score; const same = snap.assignments.length === adm.assignments.length && snap.assignments.every((a, i) => { const b = adm.assignments.at(i); return b && a.sessionId === b.sessionId && a.staffId === b.staffId && a.role === b.role; });
    if (same) return `<div class="note-box">${ic('alert')}<div><b>الجدول الحالي هو نفسه «${esc(snap.name)}»</b><p class="muted">مفيش فرق تقارنه لسه. أنشئ الجدول من «إنشاء الجدول» واحفظه، وبعدها ارجع هنا تشوف الفرق بالأرقام.</p><a class="btn sm" href="#admin/build">${ic('bolt')} إنشاء الجدول</a></div></div>`;
    return `<div class="cmp-head"><div class="cmp-big">${gaugeHTML(ma, snap.name)}</div><div class="cmp-arrow">${diff >= 0 ? '+' : '−'}${num(Math.abs(diff))}<small>نقطة</small></div><div class="cmp-big">${gaugeHTML(live, 'الجدول الحالي')}</div></div>${compareHTML(ma, live, snap.baseline ? 'قبل (يدوي)' : 'النسخة المؤرشفة', 'بعد (الحالي)')}`; })() : `<p class="muted">${ui.arch ? 'لا توجد نسخ مؤرشفة للمقارنة بعد — اعتمد الجدول من تبويب «الأرشيف».' : 'جارٍ تحميل الأرشيف…'}</p>`;
  return `<section class="panel fair-index"><div class="panel-head"><div><h2>${ic('scale')} مؤشر التكافؤ</h2><p class="muted">نسبة الأعضاء داخل حدود التكافؤ: الساعات ±1 ساعة من المتوسط (60٪)، رئاسة اللجان ±1 (20٪)، الاحتياطي ±1 (20٪).</p></div>
    <div class="row-actions"><button class="btn outline sm" data-act="printFair">${ic('print')} تقرير التكافؤ الرسمي</button></div></div>
    <div class="fi-grid">${gaugeHTML(live, 'الجدول الحالي')}<div class="stats compact">${stat('الفرق بين أعلى وأقل', h1(live.hours.range) + ' س')}${stat('الانحراف المعياري', h1(live.hours.sd) + ' س')}${stat('فرق الرئاسة', num(live.heads.range))}${stat('فرق الاحتياطي', num(live.reserves.range))}</div></div>
    <h3 class="sub-h">${ic('swap')} قبل وبعد — مقارنة بالأرقام</h3>
    <div class="toolbar"><label class="field inline"><span>قارن الجدول الحالي مع</span><select data-change="cmpPick">${opts || '<option value="">—</option>'}</select></label></div>
    ${cmp}</section>`;
}
const _fairnessTab = fairnessTab;
// eslint-disable-next-line no-func-assign
fairnessTab = () => fairIndexHTML() + _fairnessTab();

// ---------- Archive tab ----------
function archiveTab() {
  if (!ui.arch) { loadArchive().then(refreshAdmin); return '<section class="panel"><p class="muted">جارٍ تحميل الأرشيف…</p></section>'; }
  const live = liveMetrics();
  const def = `${adm.settings.title || 'جدول المراقبات'} — معتمد ${todayISO()}`;
  const rows = ui.arch.map(x => `<tr><td data-label="النسخة"><b>${esc(x.name)}</b>${x.baseline ? ' <span class="pill">مرجع</span>' : ''}${x.note ? `<br><small class="muted">${esc(x.note)}</small>` : ''}</td><td data-label="التاريخ">${esc(fmtStamp(x.at))}</td><td data-label="بواسطة">${esc(x.by)}</td><td data-label="امتحانات">${num(x.sessions)}</td><td data-label="تكليفات">${num(x.assignments)}</td>
    <td data-label=""><div class="row-actions"><button class="btn outline sm" data-act="archCompare" data-id="${esc(x.id)}">${ic('scale')} مقارنة بالحالي</button><button class="btn outline sm" data-act="archPrint" data-id="${esc(x.id)}">${ic('print')} طباعة</button><button class="btn outline sm" data-act="archCsv" data-id="${esc(x.id)}">${ic('download')} CSV</button>${isDean() ? `<button class="btn outline sm danger-text" data-act="archDel" data-id="${esc(x.id)}">${ic('trash')}</button>` : ''}</div></td></tr>`).join('');
  const sel = (name, v) => `<select data-change="${name}"><option value="live" ${v === 'live' ? 'selected' : ''}>الجدول الحالي</option>${ui.arch.map(x => `<option value="${esc(x.id)}" ${x.id === v ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;
  const A = ui.cmpA || (ui.arch.find(x => x.baseline) || ui.arch[0])?.id || 'live', B = ui.cmpB || 'live';
  const sa = A === 'live' ? null : ui.archFull.get(A), sb = B === 'live' ? null : ui.archFull.get(B);
  if (A !== 'live' && !sa) snapFull(A).then(refreshAdmin).catch(() => {});
  if (B !== 'live' && !sb) snapFull(B).then(refreshAdmin).catch(() => {});
  const ready = (A === 'live' || sa) && (B === 'live' || sb);
  const nameOf = (id, s) => id === 'live' ? 'الجدول الحالي' : s?.name || '';
  return `<section class="panel"><div class="panel-head"><div><h2>${ic('check')} اعتماد الجدول الحالي وأرشفته</h2><p class="muted">نسخة ثابتة لا تتعدل: الامتحانات والتكليفات وأسماء الأعضاء وقت الاعتماد، باسم المعتمِد والتاريخ.</p></div><span class="pill ${gradeOf(live.score)[1]}">مؤشر التكافؤ الحالي: ${num(live.score)}</span></div>
    <form class="stack-form arch-form" data-form="archSave"><label class="field"><span>اسم النسخة</span><input name="name" value="${esc(def)}" maxlength="150" required></label><label class="field"><span>ملاحظة (اختياري)</span><input name="note" maxlength="500" placeholder="مثال: بعد اعتماد أعذار الأسبوع الأول"></label><button class="btn">${ic('check')} اعتماد وأرشفة</button></form></section>
  <section class="panel"><h2>${ic('file')} الجداول المؤرشفة <small class="muted">(${num(ui.arch.length)})</small></h2>
    <div class="table-wrap"><table class="stack-table"><thead><tr><th>النسخة</th><th>التاريخ</th><th>بواسطة</th><th>امتحانات</th><th>تكليفات</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="muted">لا توجد نسخ بعد.</td></tr>'}</tbody></table></div></section>
  <section class="panel"><h2>${ic('swap')} مقارنة نسختين (فصل بفصل)</h2><div class="toolbar cmp-pick"><label class="field inline"><span>النسخة أ</span>${sel('cmpA', A)}</label><label class="field inline"><span>النسخة ب</span>${sel('cmpB', B)}</label></div>
    ${ready ? compareHTML(A === 'live' ? liveMetrics() : snapMetrics(sa), B === 'live' ? liveMetrics() : snapMetrics(sb), nameOf(A, sa), nameOf(B, sb)) + deptCompareHTML(A === 'live' ? null : sa, B === 'live' ? null : sb, nameOf(A, sa), nameOf(B, sb)) : '<p class="muted">جارٍ التحميل…</p>'}</section>`;
}
// Hours per department in two schedules side by side.
function deptCompareHTML(sa, sb, la, lb) {
  const deptOf = new Map(adm.staff.map(p => [p.id, p.dept || '']));
  const agg = snap => {
    const ss = new Map((snap ? snap.sessions : adm.sessions).map(s => [s.id, s])); const m = new Map();
    for (const a of snap ? snap.assignments : adm.assignments) { const s = ss.get(a.sessionId); if (!s) continue; const d = (snap ? a.dept : deptOf.get(a.staffId)) || 'غير محدد'; const x = m.get(d) || { min: 0, people: new Set() }; x.min += mins(s); x.people.add(a.staffId); m.set(d, x); }
    return m;
  };
  const A = agg(sa), B = agg(sb); const keys = [...new Set([...A.keys(), ...B.keys()])].sort();
  if (keys.length < 2) return '<p class="muted" style="margin-top:10px">مقارنة الأقسام تظهر بعد تسجيل القسم لكل عضو (من «أعضاء الهيئة»).</p>';
  const avg = x => x && x.people.size ? x.min / 60 / x.people.size : 0;
  return `<h3 class="sub-h">${ic('users')} متوسط ساعات العضو حسب القسم</h3><div class="table-wrap"><table class="stack-table"><thead><tr><th>القسم</th><th>${esc(la)}</th><th>${esc(lb)}</th><th>الفرق</th></tr></thead><tbody>${keys.map(k => { const a = avg(A.get(k)), b = avg(B.get(k)); return `<tr><td data-label="القسم">${esc(k)}</td><td data-label="${esc(la)}">${h1(a)} س</td><td data-label="${esc(lb)}">${h1(b)} س</td><td data-label="الفرق">${b - a >= 0 ? '+' : '−'}${h1(Math.abs(b - a))} س</td></tr>`; }).join('')}</tbody></table></div>`;
}

// ---------- Audit tab ----------
const KIND = { assign: ['تكليفات', 's-info'], data: ['بيانات', ''], reset: ['تصفير', 's-bad'], request: ['عذر', 's-warn'], archive: ['أرشيف', 's-ok'] };
function auditTab() {
  if (!ui.audit) { loadAudit().then(refreshAdmin).catch(e => toast(errText(e), 'error')); return '<section class="panel"><p class="muted">جارٍ تحميل السجل…</p></section>'; }
  return `<section class="panel"><div class="panel-head"><div><h2>${ic('list')} سجل التعديلات</h2><p class="muted">كل حفظ مسجّل: مين، إمتى، السبب، وكل تكليف اتضاف أو اتشال.</p></div><button class="btn outline sm" data-act="auditReload">تحديث</button></div>
    <div class="toolbar">${searchBox('auditSearch', ui.auditTerm, 'auditsearch', 'ابحث باسم عضو أو مستخدم…')}</div><div id="audit-list">${auditList()}</div></section>`;
}
function auditList() {
  const t = ui.auditTerm.trim();
  const rowTxt = r => `${esc(r.name || 'عضو محذوف')} — ${ROLE[r.role] || r.role}${r.room ? ' · ' + esc(r.room) + (r.cls ? ' ف ' + num(r.cls) : '') : ''} — ${esc(r.subject)} ${r.date ? '· ' + esc(fmtDayShort(r.date)) : ''} ${r.start ? esc(fmtTime(r.start)) : ''}`;
  const items = ui.audit.items.filter(e => !t || has(e.by, t) || has(e.note, t) || e.added.some(r => has(r.name, t)) || e.removed.some(r => has(r.name, t)));
  if (!items.length) return '<p class="muted">لا توجد تعديلات مسجلة.</p>';
  return `<ol class="audit">${items.map(e => { const [k, cls] = KIND[e.kind] || [e.kind, '']; const add = t ? e.added.filter(r => has(r.name, t)) : e.added, rem = t ? e.removed.filter(r => has(r.name, t)) : e.removed;
    return `<li><div class="au-top"><span class="pill ${cls}">${k}</span><b>${esc(e.note)}</b><span class="au-meta">${ic('user')} ${esc(e.by || '—')} · ${esc(fmtStamp(e.at))}</span></div>
      ${e.addedCount + e.removedCount ? `<details class="mini-details" ${t ? 'open' : ''}><summary><span class="add">+${num(e.addedCount)}</span> <span class="rem">−${num(e.removedCount)}</span> تكليف</summary><ul>${add.slice(0, 300).map(r => `<li class="add">+ ${rowTxt(r)}</li>`).join('')}${rem.slice(0, 300).map(r => `<li class="rem">− ${rowTxt(r)}</li>`).join('')}${add.length + rem.length > 600 ? '<li class="muted">… والباقي في التصدير</li>' : ''}</ul></details>` : ''}</li>`; }).join('')}</ol>
    ${ui.audit.items.length < ui.audit.total ? `<button class="btn outline block" data-act="auditMore">عرض المزيد (${num(ui.audit.total - ui.audit.items.length)})</button>` : ''}`;
}

// ---------- Simulation: several candidate schedules side by side, pick the best ----------
const SIMS = [['balanced', 'متوازن (افتراضي)', {}], ['alt2', 'بديل 2', { seed: 7 }], ['alt3', 'بديل 3', { seed: 13 }], ['strict', 'فواصل صارمة', { relax: false }]];
function simHTML() {
  if (!ui.sims) return `<div class="sim-box"><div><b>${ic('swap')} المحاكاة قبل الاعتماد</b><p class="muted">ينشئ ${num(SIMS.length)} بدائل بقواعد وترتيب مختلف ويقارنها بالأرقام — اختار الأفضل قبل الحفظ.</p></div><button type="button" class="btn outline" data-act="simRun">${ic('bolt')} محاكاة ومقارنة البدائل</button></div>`;
  const best = ui.sims.filter(x => !x.g.hard).sort((a, b) => b.m.score - a.m.score || a.g.gap - b.g.gap || a.g.changes - b.g.changes)[0];
  return `<div class="sim-box open"><div class="panel-head"><b>${ic('swap')} نتيجة المحاكاة</b><button type="button" class="btn outline sm" data-act="simClear">إغلاق</button></div><div class="table-wrap"><table class="stack-table sim-table"><thead><tr><th>البديل</th><th>مؤشر التكافؤ</th><th>أخطاء أساسية</th><th>فرق الساعات</th><th>فرق الرئاسة</th><th>فواصل أقصر من المطلوب</th><th>تغييرات</th><th></th></tr></thead><tbody>
    ${ui.sims.map(x => `<tr class="${x === best ? 'best' : ''}"><td data-label="البديل"><b>${x.label}</b>${x === best ? ' <span class="pill s-ok">الأفضل</span>' : ''}</td><td data-label="مؤشر التكافؤ"><b>${num(x.m.score)}</b></td><td data-label="أخطاء أساسية">${x.g.hard ? `<span class="pill s-bad">${num(x.g.hard)}</span>` : '<span class="pill s-ok">0</span>'}</td><td data-label="فرق الساعات">${hours(x.g.hours)} س</td><td data-label="فرق الرئاسة">${num(x.g.headSpread)}</td><td data-label="فواصل أقصر">${num(x.g.gap)}</td><td data-label="تغييرات">${num(x.g.changes)}</td><td data-label=""><button type="button" class="btn sm ${x === best ? '' : 'outline'}" data-act="simPick" data-id="${x.id}" ${x.g.hard ? 'disabled title="فيه أخطاء أساسية"' : ''}>اختيار</button></td></tr>`).join('')}
  </tbody></table></div><p class="muted">«الأفضل» = بدون أخطاء أساسية وأعلى مؤشر تكافؤ، ثم أقل فواصل قصيرة، ثم أقل تغييرات.</p></div>`;
}
const _verify2 = verifyHTML;
// eslint-disable-next-line no-func-assign
verifyHTML = g => `${g.m ? `<div class="ok-bar" style="margin-bottom:12px">${ic('scale')} مؤشر التكافؤ لهذه النتيجة: <b>${num(g.m.score)}</b> من 100 (${gradeOf(g.m.score)[0]})</div>` : ''}${_verify2(g)}`;
const _wGen = typeof wGenerate === 'function' ? wGenerate : null;
if (_wGen) {
  // eslint-disable-next-line no-func-assign
  wGenerate = (...a) => { const html = _wGen(...a); const i = html.indexOf('</form>'); const sim = `<div id="sim-area">${simHTML()}</div>`; return i > 0 ? html.slice(0, i + 7) + sim + html.slice(i + 7) : html + sim; };
}
const _runGen = runGeneration;
// eslint-disable-next-line no-func-assign
runGeneration = (mode, from, to, extra = {}) => {
  let g;
  if (Object.keys(extra).length) {
    const orig = Sched.run; Sched.run = (st, o) => orig(st, { ...o, ...extra });
    try { g = _runGen(mode, from, to); } finally { Sched.run = orig; }
  } else g = _runGen(mode, from, to);
  g.m = liveMetrics(g.res.assignments);
  return g;
};

// ---------- Official fairness report (print / save as PDF) ----------
function fairReportHTML() {
  const live = liveMetrics(); const snap = ui.cmpId && ui.archFull.get(ui.cmpId);
  const row = (l, v) => `<tr><th>${l}</th><td>${v}</td></tr>`;
  const single = `<table class="print-table"><tbody>${row('مؤشر التكافؤ', `${num(live.score)} من 100 — ${gradeOf(live.score)[0]}`)}${row('أعضاء في حدود ±1 ساعة من المتوسط', pct(live.withinH))}${row('متوسط ساعات العضو', h1(live.hours.mean) + ' ساعة')}${row('أقل / أعلى ساعات', `${h1(live.hours.min)} / ${h1(live.hours.max)} ساعة`)}${row('الانحراف المعياري', h1(live.hours.sd) + ' ساعة')}${row('فرق رئاسة اللجان / الاحتياطي', `${num(live.heads.range)} / ${num(live.reserves.range)}`)}${row('تعارضات / فواصل طويلة', `${num(live.overlaps)} / ${num(live.longGaps)}`)}</tbody></table>`;
  let cmp = '';
  if (snap) { const ma = snapMetrics(snap); cmp = `<h2 class="print-h">مقارنة مع: ${esc(snap.name)}</h2><table class="print-table"><thead><tr><th>المقياس</th><th>${snap.baseline ? 'قبل (يدوي)' : 'المؤرشف'}</th><th>بعد (الحالي)</th></tr></thead><tbody>${ROWS.map(([, l, get, fmt]) => `<tr><td>${l}</td><td>${fmt(get(ma))}</td><td><b>${fmt(get(live))}</b></td></tr>`).join('')}</tbody></table>${histHTML(ma, live, snap.baseline ? 'قبل (يدوي)' : 'المؤرشف', 'بعد (الحالي)')}`; }
  return `<p>طريقة الحساب: مؤشر التكافؤ = 60٪ نسبة الأعضاء الذين تقع ساعاتهم في حدود ساعة من المتوسط + 20٪ نسبة من تقع مرات رئاستهم في حدود ±1 + 20٪ نسبة من تقع مرات الاحتياطي في حدود ±1.</p>${single}${cmp}`;
}

// ---------- Wiring ----------
TABS.splice(TABS.findIndex(t => t[0] === 'fairness') + 1, 0, ['archive', 'الأرشيف والاعتماد', 'file'], ['audit', 'سجل التعديلات', 'list']);
const _adminContent = adminContent;
// eslint-disable-next-line no-func-assign
adminContent = () => ui.tab === 'archive' ? archiveTab() : ui.tab === 'audit' ? auditTab() : _adminContent();

Object.assign(A, {
  printFair: async () => { if (ui.cmpId) await snapFull(ui.cmpId).catch(() => {}); printHTML('تقرير مؤشر التكافؤ في توزيع المراقبات', fairReportHTML(), { subtitle: `${num(adm.assignments.length)} تكليف · ${num(adm.sessions.length)} امتحان` }); },
  archCompare: el => { ui.cmpId = el.dataset.id; ui.tab = 'fairness'; render(); window.scrollTo(0, 0); },
  archPrint: async el => {
    const s = await snapFull(el.dataset.id); const ss = Sched.sortSessions(s.sessions); const by = new Map();
    s.assignments.forEach(a => { if (!by.has(a.sessionId)) by.set(a.sessionId, []); by.get(a.sessionId).push(a); });
    const names = (list, r) => list.filter(a => a.role === r).map(a => esc(a.name) + (a.room ? ` <small>(${esc(a.room)}${a.cls ? ' ف ' + esc(a.cls) : ''})</small>` : '')).join('، ');
    printHTML(s.name, `<table class="print-table"><thead><tr><th>اليوم</th><th>الوقت</th><th>المادة</th><th>رئيس اللجنة الفرعية</th><th>المراقبون</th><th>احتياطي</th></tr></thead><tbody>${ss.map(x => { const l = by.get(x.id) || []; return `<tr><td>${esc(fmtDayShort(x.date))}</td><td>${esc(timeRange(x))}</td><td>${esc(x.subject)}<br><small>${esc(x.grade)}</small></td><td>${names(l, 'head')}</td><td>${names(l, 'proctor')}</td><td>${names(l, 'reserve')}</td></tr>`; }).join('')}</tbody></table>`, { landscape: true, subtitle: `نسخة معتمدة · ${fmtStamp(s.at)} · ${s.by}` });
  },
  archCsv: async el => { const s = await snapFull(el.dataset.id); const ss = new Map(s.sessions.map(x => [x.id, x])); download(`${s.name}.csv`, '﻿' + csv([['التاريخ', 'من', 'إلى', 'المادة', 'الفرقة', 'العضو', 'الوظيفة', 'القسم', 'الدور', 'القاعة', 'الفصل'], ...s.assignments.map(a => { const x = ss.get(a.sessionId) || {}; return [x.date, x.start, x.end, x.subject, x.grade, a.name, a.title, a.dept, ROLE[a.role] || a.role, a.room, a.cls]; })])); },
  archDel: async el => { if (!await ask('حذف هذه النسخة من الأرشيف نهائيًا؟', 'حذف')) return; try { await api('/api/admin/archive/' + encodeURIComponent(el.dataset.id), { method: 'DELETE' }); ui.archFull.delete(el.dataset.id); if (ui.cmpId === el.dataset.id) ui.cmpId = ''; await loadArchive(true); refreshAdmin(); toast('تم الحذف.', 'success'); } catch (e) { toast(errText(e), 'error'); } },
  auditReload: async () => { ui.audit = null; refreshAdmin(); },
  auditMore: async () => { await loadAudit(true); patch($('#audit-list'), auditList()); },
  simRun: el => { el.disabled = true; el.textContent = 'جارٍ المحاكاة…'; const o = ui.wopts || {}; setTimeout(() => { ui.sims = SIMS.map(([id, label, extra]) => { const g = runGeneration(o.mode === 'fill' ? 'fill' : 'all', o.from, o.to, extra); return { id, label, g, m: g.m }; }); patch($('#sim-area'), simHTML()); }, 30); },
  simPick: el => { const x = ui.sims.find(s => s.id === el.dataset.id); if (!x) return; ui.wgen = x.g; ui.sims = null; refreshAdmin(); toast(`تم اختيار «${x.label}» — راجع التحقق ثم احفظ.`, 'success'); setTimeout(() => $('.verify')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); },
  simClear: () => { ui.sims = null; patch($('#sim-area'), simHTML()); }
});
Object.assign(F, {
  archSave: async form => {
    const d = Object.fromEntries(new FormData(form));
    try { await api('/api/admin/archive', jsonOpts('POST', { name: d.name, note: d.note })); await loadArchive(true); ui.audit = null; refreshAdmin(); toast('تم اعتماد الجدول وحفظه في الأرشيف.', 'success'); } catch (e) { toast(e.code === 'empty' ? 'لا توجد تكليفات لاعتمادها.' : errText(e), 'error'); }
  }
});
Object.assign(C, {
  cmpPick: el => { ui.cmpId = el.value; refreshAdmin(); },
  cmpA: el => { ui.cmpA = el.value; refreshAdmin(); },
  cmpB: el => { ui.cmpB = el.value; refreshAdmin(); }
});
Object.assign(I, { auditSearch: el => { ui.auditTerm = el.value; patch($('#audit-list'), auditList()); } });
