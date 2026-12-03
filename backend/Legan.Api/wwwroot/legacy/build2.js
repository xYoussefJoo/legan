/* «توزيع المراقبين» as one page: header + readiness cards (details open in a dialog) + generate & verify. */
const BSTEPS = [
  [1, 'البيانات والجدولة', 'file', wData], [2, 'القواعد', 'sliders', wRules], [3, 'المواعيد والفواصل', 'clock', wTimes],
  [4, 'الأعذار والانشغالات', 'bell', wExcuses], [5, 'الفحص قبل الإنشاء', 'shield', wCheck]
];
const noEyebrow = h => h.replace(/<span class="w-eyebrow">[^<]*<\/span>/g, '');
function bMetric(n, st) {
  const s = adm.settings;
  if (n === 1) { const elig = adm.staff.filter(eligible).length; return [`${num(adm.sessions.length)} امتحان`, `${num(elig)} عضو، ${num(adm.rooms.length)} قاعة`]; }
  if (n === 2) return [`${num(s.maxPerDay)} لجان / يوم`, `فاصل ${fmtDuration(Number(s.maxGap))}، رئاسة: ${headTitles().length ? num(headTitles().length) + ' وظيفة' : 'الكل'}`];
  if (n === 3) { const ds = [...new Set(adm.sessions.map(x => x.date))]; const per = ds.reduce((t, d) => t + dayPeriods(d).length, 0); return [`${num(ds.length)} يوم`, `${num(per)} فترة امتحانات`]; }
  if (n === 4) { const p = adm.requests.filter(r => r.status === 'pending').length, a = adm.requests.filter(r => r.status === 'approved').length; return p ? [`${num(p)} طلب مستني`, 'لازم تبت فيهم قبل التوزيع'] : [`${num(a)} عذر معتمد`, `${num(adm.busy.length)} محاضرة / انشغال`]; }
  if (n === 5) { const pf = st.pf; const tight = pf.periods.filter(p => p.free - p.need < 5).length; return pf.errors.length ? [`${num(pf.errors.length)} مشكلة`, 'فترات مش هتتغطى بالمتاحين'] : [`${num(pf.periods.length)} فترة متغطية`, tight ? `${num(tight)} فترة ضيقة` : 'كل الفترات فيها زيادة مريحة']; }
  return ['', ''];
}
const _buildTabOld = buildTab;
// eslint-disable-next-line no-func-assign
buildTab = function () {
  const st = wStatus();
  const blockers = [1, 2, 4, 5].filter(k => st[k] === 'bad');
  const X = idx();
  const up = adm.sessions.filter(s => !isPast(s)); const pool = up.length ? up : adm.sessions;
  const slots = pool.reduce((t, s) => t + Sched.slotsFor(s).length, 0);
  const filled = slots - [...X.unfilled.values()].reduce((a, b) => a + b, 0);
  const g = ui.wgen;
  const stIcon = v => v === 'ok' ? ic('check') : ic('alert');
  const stLabel = v => v === 'ok' ? 'جاهز' : v === 'bad' ? 'لازم يتحل' : 'للمراجعة';
  const cards = BSTEPS.map(([n, l, icon]) => { const [big, small] = bMetric(n, st); return `<button type="button" class="rd-card ${st[n]}" data-act="bDetail" data-id="${n}"><span class="rc-top"><span class="rc-ic">${ic(icon)}</span><span class="rc-st">${stIcon(st[n])} ${stLabel(st[n])}</span></span><span class="rc-l">${l}</span><b class="rc-big">${big}</b><small class="rc-small">${small}</small><span class="rc-more">عرض التفاصيل ←</span></button>`; }).join('');
  const gen = noEyebrow(wGenerate(st, blockers)).replace(/data-act="wgo" data-id="(\d)"/g, 'data-act="bDetail" data-id="$1"');
  return `<section class="panel sched-head b-head"><div class="sh-top"><div class="sh-title"><h2>توزيع المراقبين</h2>
      <p class="muted">${num(pool.length)} امتحان${up.length ? ' قادم' : ''}، ${num(slots)} مكان مراقبة، ${filled >= slots ? 'كلها متغطية' : `<span class="bad-text">${num(slots - filled)} فاضي</span>`}</p></div>
      <div class="sh-actions"><a class="btn outline" href="#admin/timetable">${ic('grid')} جدولة الامتحانات</a><a class="btn outline" href="#admin/rules">${ic('sliders')} القواعد</a><a class="btn outline" href="#admin/schedule">${ic('calendar')} الجدول النهائي</a></div></div>
    <div class="b-progress"><span style="--p:${slots ? Math.min(100, (filled / slots) * 100) : 0}%"></span></div>
    <h3 class="b-sub">${blockers.length ? `${ic('alert')} قبل التوزيع لازم يتحل: ${blockers.map(b => BSTEPS[b - 1][1]).join('، ')}` : `${ic('check')} كل حاجة جاهزة للتوزيع`}</h3>
    <div class="rd-grid">${cards}</div></section>
  ${gen}
  <details class="adv-reset"><summary>${ic('trash')} البدء من جديد — مسح التكليفات أو الجدول أو بدء موسم جديد</summary>${resetPanelHTML()}</details>`;
};
Object.assign(A, {
  bDetail: el => {
    const n = Number(el.dataset.id); const stp = BSTEPS.find(x => x[0] === n); if (!stp) return;
    const st = wStatus(); const prev = ui.wstep; ui.wstep = n;
    let html = stp[3](st, []); ui.wstep = prev;
    html = noEyebrow(html).replace(/^<section class="panel">/, '<div class="b-detail">').replace(/<\/section>\s*$/, '</div>');
    openDialog(html, { wide: true, label: stp[1] });
  }
});
// old step links (from other pages) land on the one-page view
const _wgo = A.wgo;
A.wgo = el => { const n = Number(el.dataset.id); if (ui.tab === 'build' && n >= 1 && n <= 5) return A.bDetail(el); ui.wstep = 6; if (ui.tab !== 'build') { ui.tab = 'build'; location.hash = '#admin/build'; render(); } else refreshAdmin(); window.scrollTo(0, 0); };
