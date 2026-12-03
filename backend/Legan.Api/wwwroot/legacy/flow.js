/* The main path, shown on top of every page that belongs to it:
   1 البيانات الأساسية → 2 جدولة الامتحانات → 3 توزيع المراقبين → 4 الجدول النهائي */
const FLOW = [
  ['data', 'البيانات الأساسية', ['subjects', 'staff', 'rooms', 'busy'], 'subjects', 'book'],
  ['timetable', 'جدولة الامتحانات', ['timetable'], 'timetable', 'grid'],
  ['build', 'توزيع المراقبين', ['build'], 'build', 'users'],
  ['schedule', 'الجدول النهائي', ['schedule'], 'schedule', 'calendar']
];
function flowState() {
  const subs = (adm.subjects || []).length, staff = adm.staff.filter(eligible).length, rooms = adm.rooms.length;
  const up = adm.sessions.filter(s => !isPast(s)); const pool = up.length ? up : adm.sessions;
  const slots = pool.reduce((t, s) => t + Sched.slotsFor(s).length, 0);
  const unf = pool.reduce((t, s) => t + (idx().unfilled.get(s.id) || 0), 0);
  const asg = adm.assignments.filter(a => pool.some(s => s.id === a.sessionId)).length;
  return {
    data: { ok: subs && staff && rooms, note: subs && staff && rooms ? `${num(subs)} مادة، ${num(staff)} عضو، ${num(rooms)} قاعة` : !subs ? 'ضيف المواد' : !staff ? 'ضيف الأعضاء' : 'ضيف القاعات' },
    timetable: { ok: pool.length > 0, note: pool.length ? `${num(pool.length)} امتحان على ${num(new Set(pool.map(s => s.date)).size)} يوم` : 'لسه متعملتش' },
    build: { ok: pool.length && asg && !unf, note: !pool.length ? 'بعد الجدولة' : !asg ? 'لسه متوزعش' : unf ? `${num(unf)} مكان فاضي` : `${num(slots)} مكان متغطي` },
    schedule: { ok: pool.length && asg && !unf, note: pool.length && asg ? 'مراجعة، طباعة، Excel' : 'بعد التوزيع' }
  };
}
function flowStripHTML() {
  const cur = FLOW.findIndex(f => f[2].includes(ui.tab)); if (cur < 0) return '';
  const st = flowState();
  const next = FLOW.findIndex(f => !st[f[0]].ok);
  return `<nav class="flow-strip" aria-label="مسار العمل">${FLOW.map(([id, label, tabs, go, icon], i) => {
    const s = st[id]; const cls = i === cur ? 'on' : s.ok ? 'ok' : i === next ? 'next' : '';
    return `<a class="fs-step ${cls}" href="#admin/${go}"><span class="fs-n">${s.ok && i !== cur ? ic('check') : num(i + 1)}</span><span class="fs-t"><b>${label}</b><small>${s.note}</small></span></a>${i < FLOW.length - 1 ? `<span class="fs-arrow${s.ok ? ' ok' : ''}">${ic('arrow')}</span>` : ''}`;
  }).join('')}</nav>`;
}
const _adminContentFlow = adminContent;
// eslint-disable-next-line no-func-assign
adminContent = () => flowStripHTML() + _adminContentFlow();
