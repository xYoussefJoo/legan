/* LEGAN — admin sidebar order and groups, following the real workflow:
   basic data → scheduling (subjects on days, then invigilators) → follow-up → reports. Loaded last. */
'use strict';
const TAB_GROUPS = [
  ['', ['overview']],
  ['البيانات الأساسية', ['subjects', 'staff', 'rooms', 'busy', 'rules']],
  ['الجدولة', ['timetable', 'build', 'schedule']],
  ['المتابعة', ['issues', 'requests']],
  ['التقارير والأرشيف', ['stats', 'fairness', 'archive', 'audit', 'codes']],
  ['', ['settings']]
];
(() => {
  const byId = new Map(TABS.map(t => [t[0], t]));
  const ordered = TAB_GROUPS.flatMap(([, ids]) => ids).map(id => byId.get(id)).filter(Boolean);
  TABS.filter(t => !ordered.includes(t)).forEach(t => ordered.push(t));
  TABS.splice(0, TABS.length, ...ordered);
  const LABELS = { timetable: 'جدولة الامتحانات', build: 'توزيع المراقبين', schedule: 'الجدول النهائي' };
  TABS.forEach(t => { if (LABELS[t[0]]) t[1] = LABELS[t[0]]; });
})();
const groupOf = id => (TAB_GROUPS.find(([, ids]) => ids.includes(id)) || [''])[0];
// Insert group headings into the rendered sidebar (keeps admin.js rendering untouched).
const _adminHTMLg = adminHTML;
// eslint-disable-next-line no-func-assign
adminHTML = () => {
  let html = _adminHTMLg(); let last = null;
  return html.replace(/<a href="[^"]*" class="tab" data-act="tab" data-id="(\w+)"/g, (m, id) => {
    const g = groupOf(id); const head = g && g !== last ? `<span class="tab-group">${g}</span>` : ''; last = g; return head + m;
  });
};
