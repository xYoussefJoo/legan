'use strict';
/* Substitutes for approved excuses: the server proposes a like-for-like substitute (academic first) for each of the
   excused member's upcoming committees in the excuse period; the dean sees a preview and confirms. Nobody else moves,
   except at most one shown swap per seat. Used by «موافقة», «ظرف طارئ» and «إيجاد بدلاء». (Auto-resolve is unchanged.) */

const SUB_TIER = { 1: 'نفس الوظيفة', 2: 'نفس الفئة', 3: 'أكاديمي آخر', 4: '⚠ غير أكاديمي' };

// Does this member still hold an upcoming committee covered by the (approved) request? Then «إيجاد بدلاء» is useful.
function subsPending(r) {
  if (r.status !== 'approved') return false;
  const today = todayISO();
  return adm.assignments.some(a => a.staffId === r.staffId && (() => { const s = idx().sessions.get(a.sessionId); return s && s.date >= today && Sched.blockHits(r, s); })());
}

function subsRowHTML(it) {
  const where = `<b>${esc(fmtDayShort(it.date))} ${esc(fmtTime(it.start))}</b> — ${esc(it.subject)} <small class="muted">${esc(it.grade || '')}</small>
    <br><small class="muted">${esc(ROLE[it.role] || it.role)}${it.room ? ` · ${esc(it.room)}` : ''}${it.cls ? ` · فصل ${num(it.cls)}` : ''}</small>`;
  let who;
  if (it.substitute) {
    const s = it.substitute;
    who = `${ic('users')} بديل: <b>${esc(s.name)}</b> <small class="muted">${esc(s.title || '')} (${num(Math.round(s.hours * 10) / 10)} ساعة)</small>
      <span class="pill subs-tier ${s.tier === 4 ? 's-warn' : 's-ok'}">${esc(SUB_TIER[s.tier] || '')}</span>`;
    if (it.swap) {
      const w = it.swap;
      who += `<br><small class="subs-swap">${ic('swap')} يتطلب نقل لجنة واحدة: ${esc(w.fromName)} من ${esc(fmtTime(w.start))} (${esc(w.subject)}) ← إلى ${esc(w.toName)}</small>`;
    }
  } else who = `<span class="pill s-bad">سيبقى المكان فاضي</span> <small class="muted">مفيش حد متاح ولا تبديل ممكن</small>`;
  return `<li class="subs-row${it.warning ? ' warn-' + esc(it.warning) : ''}"><div>${where}</div><div class="subs-who">${who}</div></li>`;
}

function subsHTML(p, approving) {
  const sm = p.summary; const reqs = p.requests;
  const title = approving ? `الموافقة على عذر: ${esc(reqs.map(r => r.name).join('، '))}` : `بدلاء لعذر: ${esc(reqs.map(r => r.name).join('، '))}`;
  return `<div class="subs-dialog"><h2>${ic('users')} ${title}</h2>
    <p class="muted" style="margin:6px 0 12px">البديل من نفس الوظيفة أولًا، ثم نفس الفئة، ثم أكاديمي آخر، والأقل ساعات أولًا. التكليفات القادمة داخل فترة العذر فقط.</p>
    <div class="stats compact">${stat('لجان متأثرة', num(sm.seats))}${stat('ليها بديل', num(sm.filled))}${stat('بتبديل', num(sm.swaps))}${stat('هتفضل فاضية', num(sm.empty), sm.empty > 0)}</div>
    ${p.items.length ? `<ol class="subs-list">${p.items.map(subsRowHTML).join('')}</ol>` : '<p class="muted">مفيش لجان قادمة متأثرة بالعذر ده.</p>'}
    <div class="ok-bar" style="margin-top:12px">${ic('check')} لا تغيير على أي عضو آخر${sm.swaps ? ` غير ${num(sm.swaps)} تبديل موضّح فوق` : ''}.</div>
    <div class="row-actions" style="margin-top:16px"><button type="button" class="btn" data-act="subsApply">${ic('check')} ${approving ? 'موافقة وحفظ' : 'حفظ البدلاء'}</button><button type="button" class="btn outline" data-act="close">إلغاء</button></div></div>`;
}

Object.assign(A, {
  // Preview substitutes for these request ids; nothing is saved until «موافقة وحفظ».
  subsPreview: async (ids, { approving = false } = {}) => {
    try {
      const p = await api('/api/admin/substitutes/preview', jsonOpts('POST', { requestIds: ids }));
      ui.subs = { p, approving };
      openDialog(subsHTML(p, approving), { wide: true, label: 'البدلاء' });
    } catch (e) { toast(errText(e), 'error'); }
  },
  subsApply: async el => {
    const { p, approving } = ui.subs || {}; if (!p) return;
    el.disabled = true;
    const body = {
      rev: p.rev,
      requests: p.requests.map(r => ({ id: r.id, status: r.status })),
      decisions: p.items.map(i => ({ assignmentId: i.assignmentId, substituteId: i.substitute?.staffId ?? null, swapAssignmentId: i.swap?.assignmentId ?? null, swapToId: i.swap?.toStaffId ?? null })),
    };
    try {
      await api('/api/admin/substitutes/apply', jsonOpts('POST', body));
      ui.subs = null; closeDialog(); await loadState(); refreshAdmin();
      toast(`${approving ? 'تمت الموافقة على العذر و' : 'تم '}حفظ ${num(p.summary.filled)} بديل${p.summary.empty ? `، و${num(p.summary.empty)} مكان فاضي` : ''}.`, 'success');
    } catch (e) {
      el.disabled = false;
      if (e.code === 'changed' || e.code === 'conflict') {
        await loadState(); refreshAdmin();
        if (await ask('الجدول أو العذر اتغيّر من وقت المعاينة. تعرض البدلاء من جديد؟', 'معاينة مرة أخرى', false)) A.subsPreview(p.requests.map(r => r.id), { approving });
      } else toast(errText(e), 'error');
    }
  },
  findSubs: el => A.subsPreview([el.dataset.id]),
});
