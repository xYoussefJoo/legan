/* LEGAN — reviewing excuses before approving them.
   Several people may ask to be excused for the same time; each request alone looks fine, but approving all of
   them can leave a period without enough invigilators. This module measures, per exam period:
   needed invigilators vs. free ones (after teaching blocks, approved excuses, professors in their own exam),
   with and without the pending requests, and explains every problem before anything is approved. */
'use strict';

function excuseCapacity(extra = [], sessionsIn = null) {
  const blocks = new Map(); const push = (id, b) => { if (!blocks.has(id)) blocks.set(id, []); blocks.get(id).push(b); };
  adm.busy.forEach(b => push(b.staffId, b));
  adm.requests.filter(r => r.status === 'approved').forEach(r => push(r.staffId, r));
  extra.forEach(r => push(r.staffId, r));
  const people = adm.staff.filter(eligible); const today = todayISO(); const rows = [];
  const sessions = sessionsIn || adm.sessions;
  const future = sessions.filter(s => s.date >= today);
  for (const d of [...new Set(future.map(s => s.date))].sort()) {
    const list = future.filter(s => s.date === d);
    for (const t of [...new Set(list.map(s => s.start))].sort()) {
      const at = list.filter(s => minOf(s.start) <= minOf(t) && minOf(t) < minOf(s.end));
      const need = at.reduce((n, s) => n + Sched.slotsFor(s).length, 0);
      const needH = at.reduce((n, s) => n + (Number(s.heads) || 0), 0);
      const blockedBy = [];
      const free = people.filter(p => {
        const hit = (blocks.get(p.id) || []).find(b => at.some(s => Sched.blockHits(b, s)));
        if (hit) { if (hit.id && extra.includes(hit)) blockedBy.push(hit); return false; }
        return !sessions.some(x => x.professorId === p.id && x.date === d && minOf(x.start) < minOf(at[0].end) && minOf(at[0].start) < minOf(x.end));
      });
      const freeH = free.filter(p => p.canHead && headAllowed(p.title)).length;
      rows.push({ key: d + ' ' + t, date: d, time: t, need, free: free.length, needH, freeH, blockedBy, short: Math.max(0, need - free.length), shortH: Math.max(0, needH - freeH) });
    }
  }
  return rows;
}
const sharesTime = (a, b) => adm.sessions.some(s => s.date >= todayISO() && Sched.blockHits(a, s) && Sched.blockHits(b, s));

// Full review of the pending requests (cached until data changes).
let _rev = null, _revKey = '';
function excuseReview() {
  const key = adm.rev + '|' + adm.requests.map(r => r.id + r.status).join(',');
  if (_rev && _revKey === key) return _rev;
  const pending = adm.requests.filter(r => r.status === 'pending');
  const base = new Map(excuseCapacity().map(r => [r.key, r]));
  const all = excuseCapacity(pending);
  const per = new Map();
  for (const r of pending) {
    const one = excuseCapacity([r]).filter(x => (x.short > (base.get(x.key)?.short || 0)) || (x.shortH > (base.get(x.key)?.shortH || 0)));
    const overlaps = pending.filter(q => q !== r && q.staffId !== r.staffId && sharesTime(r, q));
    const inAllShort = all.filter(x => (x.short || x.shortH) && x.blockedBy.includes(r));
    const risk = one.length ? 'bad' : (inAllShort.length || overlaps.length) ? 'warn' : 'ok';
    per.set(r.id, { r, affected: affectedCount(r), one, overlaps, inAllShort, risk });
  }
  const allShort = all.filter(x => (x.short || x.shortH) && !(base.get(x.key)?.short || base.get(x.key)?.shortH));
  const baseShort = [...base.values()].filter(x => x.short || x.shortH);
  // groups of pending requests that hit the same time
  const groups = []; const seen = new Set();
  for (const r of pending) { if (seen.has(r.id)) continue; const g = [r, ...per.get(r.id).overlaps]; if (g.length > 1) { g.forEach(x => seen.add(x.id)); groups.push(g); } }
  _rev = { pending, per, allShort, baseShort, groups }; _revKey = key;
  return _rev;
}
const who = r => `<span class="who">${esc(staffName(r.staffId))} <span class="rid">${esc(r.id)}</span></span>`;
const whoList = (list, n = 5) => list.slice(0, n).map(who).join('، ') + (list.length > n ? ` <b>و${num(list.length - n)} آخرين</b>` : '');
const nameList = (list, n = 3) => list.slice(0, n).map(q => staffName(q.staffId)).join('، ') + (list.length > n ? ` و${num(list.length - n)} آخرين` : '');
const slotTxt = x => `${esc(fmtDayShort(x.date))} ${esc(fmtTime(x.time))}`;
function excuseReviewHTML(compact = false) {
  const R = excuseReview();
  if (!R.pending.length && !R.baseShort.length) return compact ? '' : `<section class="panel ex-review ok"><div class="ex-head">${ic('check')}<div><b>مفيش أعذار تنتظر المراجعة</b><small class="muted">كل الفترات القادمة فيها مراقبين كفاية.</small></div></div></section>`;
  const aff = [...R.per.values()].reduce((n, x) => n + x.affected, 0);
  const bad = [...R.per.values()].filter(x => x.risk === 'bad').length;
  const problems = [];
  R.allShort.forEach(x => problems.push(`<li class="bad">${ic('alert')}<div><b>${slotTxt(x)} — لو اتوافق على كل الطلبات: ${x.short ? `عجز ${num(x.short)} مراقب (مطلوب ${num(x.need)} والمتاح ${num(x.free)})` : ''}${x.short && x.shortH ? ' و' : ''}${x.shortH ? `عجز ${num(x.shortH)} رئيس لجنة` : ''}</b><small>بسبب أعذار: ${whoList(x.blockedBy)}</small></div></li>`));
  R.groups.forEach(g => problems.push(`<li class="warn">${ic('users')}<div><b>${num(g.length)} طلبات في نفس الوقت</b><small>${whoList(g)} — الموافقة عليهم مع بعض بتقلل المتاحين في نفس الفترة.</small></div></li>`));
  R.baseShort.forEach(x => problems.push(`<li class="bad">${ic('alert')}<div><b>${slotTxt(x)} — فيه عجز حتى من غير الطلبات الجديدة (مطلوب ${num(x.need)} والمتاح ${num(x.free)})</b><small>راجع الأعذار المعتمدة والمحاضرات في الفترة دي.</small></div></li>`));
  return `<section class="panel ex-review ${problems.length ? 'has' : 'ok'}"><div class="ex-head">${ic(problems.length ? 'alert' : 'check')}<div><b>مراجعة الأعذار قبل الموافقة</b><small class="muted">النظام بيحسب لكل فترة امتحان: المطلوب مقابل المتاح، مع الطلبات المعلقة كلها ومع كل طلب لوحده.</small></div></div>
    <div class="stats">${stat('طلبات تنتظر القرار', num(R.pending.length))}${stat('لجان هتتعاد', num(aff))}${stat('طلبات متداخلة في نفس الوقت', num(R.groups.reduce((n, g) => n + g.length, 0)), R.groups.length > 0)}${stat('فترات هيبقى فيها عجز', num(R.allShort.length + R.baseShort.length), R.allShort.length + R.baseShort.length > 0)}</div>
    ${R.pending.length ? `<div class="ex-actions"><button type="button" class="btn" data-act="resolveExcuses">${ic('bolt')} حل المشاكل تلقائيًا</button><span class="muted">يوافق على أكبر عدد ممكن من الأعذار حسب الأولوية من غير ما يسيب أي فترة فيها عجز، ويقترح تعديلات بسيطة لو لزم.</span></div>` : ''}
    ${problems.length ? `<ul class="ex-problems">${problems.join('')}</ul><p class="muted ex-tip">${bad ? `${num(bad)} طلب لو اتوافق عليه لوحده هيعمل عجز — علّمناه بالأحمر. ` : ''}وافق على الأعذار الأهم الأول، والباقي إمّا تأجّله أو تسجّل بديل (عضو إضافي أو تقليل عدد المراقبين في القاعة).</p>` : `<div class="ok-bar">${ic('check')} الموافقة على كل الطلبات المعلقة مش هتعمل عجز في أي فترة.</div>`}
  </section>`;
}
function riskBlock(r) {
  const x = excuseReview().per.get(r.id); if (!x) return '';
  const label = { ok: ['آمن — مفيش عجز', 's-ok'], warn: ['محتاج انتباه', 's-warn'], bad: ['هيعمل عجز', 's-bad'] }[x.risk];
  const lines = [];
  if (x.one.length) lines.push(`${ic('alert')} لو اتوافق عليه: عجز في ${x.one.slice(0, 3).map(slotTxt).join('، ')}${x.one.length > 3 ? ` و${num(x.one.length - 3)} فترة أخرى` : ''}`);
  if (x.overlaps.length) lines.push(`${ic('users')} متداخل مع: ${whoList(x.overlaps, 3)}`);
  if (!x.one.length && x.inAllShort.length) lines.push(`${ic('clock')} لو اتوافق على كل الطلبات المعلقة: عجز في ${x.inAllShort.slice(0, 2).map(slotTxt).join('، ')}`);
  return `<div class="risk-box ${x.risk}"><span class="pill ${label[1]}">${label[0]}</span>${lines.map(l => `<span class="risk-line">${l}</span>`).join('')}</div>`;
}

// Request cards: show the risk next to the approve button.
const _requestCard = requestCard;
// eslint-disable-next-line no-func-assign
requestCard = r => { const html = _requestCard(r); if (r.status !== 'pending') return html; const i = html.lastIndexOf('<div class="row-actions"'); return i > 0 ? html.slice(0, i) + riskBlock(r) + html.slice(i) : html; };
// Requests page: the review panel on top.
const _requestsTab = requestsTab;
// eslint-disable-next-line no-func-assign
requestsTab = () => { const html = _requestsTab(); const i = html.indexOf('<div id="req-list">'); return i > 0 ? html.slice(0, i) + excuseReviewHTML() + html.slice(i) : html; };
// Wizard step «الأعذار والانشغالات»: same review.
if (typeof wExcuses === 'function') {
  const _wEx = wExcuses;
  // eslint-disable-next-line no-func-assign
  wExcuses = st => { const html = _wEx(st); const i = html.indexOf('</div>', html.indexOf('<div class="stats">')) + 6; return i > 5 ? html.slice(0, i) + excuseReviewHTML(true) + html.slice(i) : html; };
}
// Approving a request that creates a shortage asks first, and says exactly where.
const _approve = A.approve;
A.approve = async el => {
  const x = excuseReview().per.get(el.dataset.id);
  if (x && x.one.length) {
    const where = x.one.slice(0, 4).map(s => `${fmtDayShort(s.date)} ${fmtTime(s.time)} (عجز ${num(s.short || s.shortH)})`).join('، ');
    if (!await ask(`الموافقة على عذر ${staffName(x.r.staffId)} هتعمل عجز في: ${where}. تكمّل؟`, 'موافقة رغم العجز', false)) return;
  } else if (x && x.overlaps.length) {
    if (!await ask(`عذر ${staffName(x.r.staffId)} متداخل مع طلبات ${nameList(x.overlaps)} في نفس الوقت. الموافقة عليه لوحده آمنة، بس راجع الباقيين قبل ما توافق عليهم كلهم. تكمّل؟`, 'موافقة', false)) return;
  }
  await _approve(el);
};

// ---------- Automatic resolution ----------
// 1) approve as many requests as possible, most urgent first (emergency → official mission → teaching → leave → other,
//    then oldest first), as long as no period ends up short;
// 2) when a request would create a shortage, try small, reversible remedies in that period only:
//    fewer reserves in the exams of that period, then one sub-committee head less where an exam has more than one;
// 3) anything still impossible stays pending with the exact reason, for the dean to decide.
const PRIORITY = { emergency: 0, mission: 1, teaching: 2, leave: 3, other: 4 };
function resolvePlan() {
  const pending = adm.requests.filter(r => r.status === 'pending').sort((a, b) => (PRIORITY[a.kind] ?? 9) - (PRIORITY[b.kind] ?? 9) || String(a.created).localeCompare(String(b.created)));
  const sessions = JSON.parse(JSON.stringify(adm.sessions));
  const baseShort = new Map(excuseCapacity([], sessions).map(x => [x.key, x]));
  const worse = (rows) => rows.filter(x => x.short > (baseShort.get(x.key)?.short || 0) || x.shortH > (baseShort.get(x.key)?.shortH || 0));
  const accepted = [], remedies = [], held = [];
  for (const r of pending) {
    const trial = [...accepted, r];
    let bad = worse(excuseCapacity(trial, sessions));
    if (!bad.length) { accepted.push(r); continue; }
    // try remedies on a copy, period by period
    const copy = JSON.parse(JSON.stringify(sessions)); const local = [];
    for (const x of bad) {
      const at = copy.filter(s => s.date === x.date && minOf(s.start) <= minOf(x.time) && minOf(x.time) < minOf(s.end));
      let need = x.short - (baseShort.get(x.key)?.short || 0);
      for (const s of [...at].sort((a, b) => (b.reserves || 0) - (a.reserves || 0))) {
        while (need > 0 && (s.reserves || 0) > 0) { s.reserves--; need--; local.push({ type: 'reserve', s, date: x.date, time: x.time }); }
      }
      let needH = x.shortH - (baseShort.get(x.key)?.shortH || 0);
      for (const s of at) while (needH > 0 && (s.heads || 0) > 1) { s.heads--; needH--; local.push({ type: 'head', s, date: x.date, time: x.time }); }
    }
    bad = worse(excuseCapacity(trial, copy));
    if (!bad.length && local.length) {
      accepted.push(r);
      local.forEach(l => { const o = sessions.find(z => z.id === l.s.id); if (l.type === 'reserve') o.reserves--; else o.heads--; remedies.push({ ...l, req: r, subject: o.subject, grade: o.grade }); });
    } else held.push({ r, bad: worse(excuseCapacity(trial, sessions)) });
  }
  // Final check with the real scheduler (it also honours per-day limits, gaps and chair rules): fill every
  // upcoming slot; whatever stays empty gets a remedy on that exam, or the least urgent request blocking it waits.
  let sim = null;
  for (let iter = 0; iter < 60; iter++) {
    const st = { ...adm, sessions, requests: adm.requests.map(r => accepted.includes(r) ? { ...r, status: 'approved' } : r) };
    sim = Sched.run(st, { mode: 'all', fromDate: todayISO(), relax: relax(), balance: true });
    if (!sim.unfilled.length) break;
    const u = sim.unfilled[0]; const ss = sessions.find(x => x.id === u.sessionId); if (!ss) break;
    if (u.role === 'reserve' && (ss.reserves || 0) > 0) { ss.reserves--; remedies.push({ type: 'reserve', s: ss, date: ss.date, time: ss.start, subject: ss.subject, grade: ss.grade, req: null }); continue; }
    if (u.role === 'head' && (ss.heads || 0) > 1) { ss.heads--; remedies.push({ type: 'head', s: ss, date: ss.date, time: ss.start, subject: ss.subject, grade: ss.grade, req: null }); continue; }
    if (u.role !== 'reserve' && (ss.reserves || 0) > 0) { ss.reserves--; remedies.push({ type: 'reserve', s: ss, date: ss.date, time: ss.start, subject: ss.subject, grade: ss.grade, req: null }); continue; }
    const blocking = accepted.filter(r => Sched.blockHits(r, ss));
    if (!blocking.length) break;
    const drop = blocking.at(-1);                                   // least urgent / newest
    accepted.splice(accepted.indexOf(drop), 1);
    held.push({ r: drop, bad: [{ date: ss.date, time: ss.start, short: u.role === 'head' ? 0 : 1, shortH: u.role === 'head' ? 1 : 0 }] });
  }
  return { pending, accepted, remedies, held, sessions, sim };
}
function resolvePlanHTML(P) {
  const plain = P.accepted.filter(r => !P.remedies.some(m => m.req === r));
  const withFix = P.accepted.filter(r => P.remedies.some(m => m.req === r));
  const extraFix = P.remedies.filter(m => !m.req).length;
  const byExam = new Map(); P.remedies.forEach(m => { const k = m.s.id + m.type; const e = byExam.get(k) || { ...m, n: 0 }; e.n++; byExam.set(k, e); });
  return `<h2>${ic('bolt')} حل مشاكل الأعذار تلقائيًا</h2><p class="muted" style="margin:6px 0 14px">الأولوية: ظرف طارئ ← مهمة رسمية ← محاضرة / سكشن ← إجازة ← أخرى، ثم الأقدم تقديمًا. مفيش فترة هتفضل فيها عجز.</p>
    <div class="stats compact">${stat('هيتوافق عليها', num(P.accepted.length))}${stat('منها بتعديل بسيط', num(withFix.length))}${stat('تفضل لقرارك', num(P.held.length), P.held.length > 0)}${stat('لجان هيتعدّل عددها', num(byExam.size))}</div>
    <ol class="plan">
      ${plain.length ? `<li><b>${ic('check')} موافقة مباشرة على ${num(plain.length)} طلب</b><small>${whoList(plain, 8)}</small></li>` : ''}
      ${withFix.length ? `<li><b>${ic('swap')} موافقة على ${num(withFix.length)} طلب مع تعديل بسيط في لجان فترة العجز</b><small>${whoList(withFix, 8)}</small>
        <ul class="plan-fix">${[...byExam.values()].map(m => `<li>${esc(fmtDayShort(m.date))} ${esc(fmtTime(m.s.start))} — ${esc(m.subject)} <small class="muted">${esc(m.grade || '')}</small>: ${m.type === 'reserve' ? `احتياطي أقل بـ ${num(m.n)}` : `رئيس لجنة فرعية أقل بـ ${num(m.n)}`}</li>`).join('')}</ul></li>` : ''}
      ${extraFix && !withFix.length ? `<li><b>${ic('swap')} تعديلات بسيطة علشان كل اللجان تتغطى</b>
        <ul class="plan-fix">${[...byExam.values()].map(m => `<li>${esc(fmtDayShort(m.date))} ${esc(fmtTime(m.s.start))} — ${esc(m.subject)} <small class="muted">${esc(m.grade || '')}</small>: ${m.type === 'reserve' ? `احتياطي أقل بـ ${num(m.n)}` : `رئيس لجنة فرعية أقل بـ ${num(m.n)}`}</li>`).join('')}</ul></li>` : ''}
      ${P.held.length ? `<li class="held"><b>${ic('alert')} ${num(P.held.length)} طلب يفضل معلّق — الموافقة عليه هتعمل عجز مالوش حل تلقائي</b>
        <ul class="plan-fix">${P.held.map(h => `<li>${who(h.r)} — عجز في ${h.bad.slice(0, 2).map(x => `${esc(fmtDayShort(x.date))} ${esc(fmtTime(x.time))}${x.short ? ` (${num(x.short)} مراقب)` : ''}${x.shortH ? ` (${num(x.shortH)} رئيس)` : ''}`).join('، ')}</li>`).join('')}</ul>
        <small>الحلول المتاحة: إضافة أعضاء للمراقبة، أو السماح لوظائف أكتر برئاسة اللجان من «قواعد التوزيع»، أو تقليل عدد المراقبين في قاعات الفترة دي، أو رفض/تأجيل العذر.</small></li>` : ''}
      <li><b>${ic('users')} إعادة توزيع اللجان القادمة مرة واحدة بعد التنفيذ</b><small>لجان أصحاب الأعذار تتوزع على الزملاء، والساعات والرئاسة والاحتياطي تتوازن.</small></li>
    </ol>
    ${P.sim ? `<div class="ok-bar" style="margin-top:12px">${ic('check')} اتجرّب التوزيع الفعلي: ${P.sim.unfilled.length ? `${num(P.sim.unfilled.length)} مكان هيفضل فاضي` : 'كل اللجان القادمة هتتغطى من غير أماكن فاضية'}، و${num(P.sim.changes.length)} تغيير في التكليفات.</div>` : ''}
    <div class="row-actions" style="margin-top:16px"><button type="button" class="btn" data-act="resolveGo" ${P.accepted.length ? '' : 'disabled'}>${ic('check')} تنفيذ الخطة</button><button type="button" class="btn outline" data-act="close">إلغاء</button></div>`;
}
Object.assign(A, {
  resolveExcuses: () => { ui.resPlan = resolvePlan(); openDialog(resolvePlanHTML(ui.resPlan), { wide: true, label: 'حل مشاكل الأعذار' }); },
  resolveGo: async el => {
    const P = ui.resPlan; if (!P) return; el.disabled = true; el.textContent = 'جارٍ التنفيذ…';
    let ok = 0;
    for (const r of P.accepted) { try { await api(`/api/admin/requests/${encodeURIComponent(r.id)}`, jsonOpts('PATCH', { status: 'approved', note: P.remedies.some(m => m.req === r) ? 'موافقة تلقائية مع تقليل الاحتياطي/الرئاسة في فترة العجز' : '' })); ok++; } catch (e) { toast(errText(e), 'error'); } }
    await loadState();
    const changed = new Map(P.sessions.map(s => [s.id, s]));
    adm.sessions.forEach(s => { const n = changed.get(s.id); if (n) { s.reserves = n.reserves; s.heads = n.heads; } });
    if (P.remedies.length) await save('', `حل مشاكل الأعذار: تعديل ${num(new Set(P.remedies.map(m => m.s.id)).size)} لجنة`);
    closeDialog(); ui.resPlan = null; _rev = null;
    toast(`تمت الموافقة على ${num(ok)} طلب${P.held.length ? `، و${num(P.held.length)} طلب منتظر قرارك` : ''}.`, 'success');
    const res = Sched.run(adm, { mode: 'all', fromDate: todayISO(), relax: relax(), balance: true });
    adm.assignments = res.assignments; cache = null;
    if (await save('', `إعادة التوزيع بعد الموافقة على ${num(ok)} عذر`)) { refreshAdmin(); openDialog(reportHTML(res, true, 'إعادة التوزيع بعد الموافقة على الأعذار'), { label: 'نتيجة التوزيع' }); }
  }
});
