/* Room availability by weekday: some halls are free only one or two days a week.
   room.days = [0..6] (0 = Sunday); missing/empty = available every day. */
const roomByName = n => adm.rooms.find(r => r.name === n);
const roomDays = r => (Array.isArray(r?.days) && r.days.length && r.days.length < 7 ? r.days : null);
const roomOpen = (name, date) => { const d = roomDays(roomByName(name)); return !d || !date || d.includes(Sched.weekday(date)); };
const daysText = r => { const d = roomDays(r); return d ? WEEK.filter(([n]) => d.includes(n)).map(x => x[1]).join('، ') : 'كل الأيام'; };
const closedRooms = s => (s.rooms || []).filter(r => r.name && !roomOpen(r.name, s.date));
const sameTime = (a, b) => a.date === b.date && toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end);

// Move every room that is closed on its exam day to an open hall (free at that time first, closest capacity).
function fitRoomsToDays(list, all = adm.sessions) {
  const moved = [], stuck = [];
  for (const s of Sched.sortSessions(list)) for (const r of s.rooms || []) {
    if (!r.name || roomOpen(r.name, s.date)) continue;
    const need = Number(r.proctors) || 0;
    const busyNames = new Set(all.filter(x => x !== s && sameTime(x, s)).flatMap(x => (x.rooms || []).map(y => y.name)));
    const cand = adm.rooms.filter(h => h.name !== r.name && roomOpen(h.name, s.date) && !(s.rooms || []).some(y => y.name === h.name))
      .sort((a, b) => (busyNames.has(a.name) - busyNames.has(b.name)) || ((Number(a.proctors) || 0) < need) - ((Number(b.proctors) || 0) < need) || Math.abs((a.proctors || 0) - need) - Math.abs((b.proctors || 0) - need));
    const h = cand[0];
    if (!h) { stuck.push({ s, room: r.name }); continue; }
    const from = r.name;
    adm.assignments.forEach(a => { if (a.sessionId === s.id && a.room === from) { a.room = h.name; a.cls = null; } });
    Object.assign(r, { name: h.name, location: h.location || '', classes: [...(h.classes || [])] });
    if (s.place === from) s.place = h.name;
    moved.push({ s, from, to: h.name });
  }
  return { moved, stuck };
}

// ---------- Rooms page: availability column + dialog ----------
const _roomsTab = roomsTab;
roomsTab = function () {
  let html = _roomsTab();
  html = html.replace('<th>الاستخدام</th>', '<th>الأيام المتاحة</th><th>الاستخدام</th>').replace('colspan="6"', 'colspan="7"');
  for (const r of adm.rooms) {
    const bad = adm.sessions.filter(s => !isPast(s) && (s.rooms || []).some(x => x.name === r.name) && !roomOpen(r.name, s.date)).length;
    const cell = `<td data-label="الأيام المتاحة"><button type="button" class="days-btn${roomDays(r) ? ' limited' : ''}" data-act="roomDays" data-id="${esc(r.id)}">${ic('clock')} ${esc(daysText(r))}</button>${bad ? `<small class="warn-text" style="display:block">${num(bad)} امتحان في يوم مش متاحة فيه</small>` : ''}</td>`;
    html = html.replace(`data-field="classes" data-id="${esc(r.id)}" aria-label="الفصول"></td>`, `data-field="classes" data-id="${esc(r.id)}" aria-label="الفصول"></td>${cell}`);
  }
  const bad = adm.sessions.filter(s => !isPast(s) && closedRooms(s).length).length;
  return (bad ? `<div class="order-note room-days-note">${ic('warn')} <span class="grow">فيه ${num(bad)} امتحان قادم في قاعة مش متاحة يومها.</span><button class="btn sm" data-act="fixRoomDays">${ic('bolt')} نقلهم لقاعات متاحة</button></div>` : '') + html;
};
function roomDaysHTML(r) {
  const d = roomDays(r) || [];
  return `<div class="rd-head"><span class="rd-ic">${ic('door')}</span><div><h2>أيام إتاحة «${esc(r.name)}»</h2><p class="muted">علّم الأيام اللي القاعة بتبقى متاحة فيها للامتحانات. من غير اختيار = متاحة كل الأيام.</p></div></div>
  <form data-form="roomDays" data-id="${esc(r.id)}" class="stack"><div class="rd-presets"><button type="button" class="chip" data-act="rdPreset" data-id="work">أيام الدراسة (السبت – الخميس)</button><button type="button" class="chip" data-act="rdPreset" data-id="none">مسح الاختيار</button></div><div class="day-chips">${WEEK.map(([n, l]) => `<label class="${d.includes(n) ? 'on' : ''}"><input type="checkbox" name="d" value="${n}" ${d.includes(n) ? 'checked' : ''} data-change="dayChip">${l}</label>`).join('')}</div>
  <div class="rd-actions"><button type="button" class="btn ghost" data-act="close">إلغاء</button><button type="button" class="btn outline" data-act="roomDaysAll">متاحة كل الأيام</button><button class="btn">${ic('check')} حفظ الأيام</button></div></form>`;
}
A.rdPreset = el => { document.querySelectorAll('[data-form=roomDays] input[name=d]').forEach(i => { i.checked = el.dataset.id === 'work' ? i.value !== '5' : false; i.closest('label').classList.toggle('on', i.checked); }); };
Object.assign(C, { dayChip: el => el.closest('label').classList.toggle('on', el.checked) });
async function afterRoomDays(r) {
  const hit = adm.sessions.filter(s => !isPast(s) && closedRooms(s).some(x => x.name === r.name));
  if (!hit.length) return;
  if (!await ask(`فيه ${num(hit.length)} امتحان قادم في «${r.name}» في أيام مش متاحة فيها. أنقلهم تلقائيًا لقاعات متاحة؟`, 'نقل تلقائي', false)) return;
  await runFit(hit);
}
async function runFit(list) {
  const { moved, stuck } = fitRoomsToDays(list); cache = null;
  if (!moved.length) return toast('مفيش قاعة متاحة في الأيام دي — زوّد أيام إتاحة قاعة أو أضف قاعة.', 'error');
  if (await save(`اتنقل ${num(moved.length)} امتحان لقاعات متاحة${stuck.length ? `، و${num(stuck.length)} مالقاش قاعة` : ''}.`, `نقل ${num(moved.length)} امتحان لقاعات متاحة في يومها`)) {
    refreshAdmin();
    toast(moved.map(m => `${m.s.subject}: ${m.from} ← ${m.to}`).slice(0, 3).join(' · ') + (moved.length > 3 ? ` و${num(moved.length - 3)} غيرهم` : ''), 'success');
    await reconcile('تحديث التوزيع بعد نقل القاعات');
  }
}
Object.assign(A, {
  roomDays: el => { const r = adm.rooms.find(x => x.id === el.dataset.id); if (r) openDialog(roomDaysHTML(r), { narrow: true, label: 'أيام الإتاحة' }); },
  roomDaysAll: async () => { const f = $('[data-form=roomDays]'); const r = adm.rooms.find(x => x.id === f.dataset.id); delete r.days; cache = null; if (await save('القاعة متاحة كل الأيام.', `أيام إتاحة ${r.name}: كل الأيام`)) { closeDialog(); refreshAdmin(); } },
  fixRoomDays: () => runFit(adm.sessions.filter(s => !isPast(s) && closedRooms(s).length))
});
Object.assign(F, {
  roomDays: async form => {
    const r = adm.rooms.find(x => x.id === form.dataset.id); if (!r) return;
    const d = [...new FormData(form).getAll('d')].map(Number);
    if (d.length && d.length < 7) r.days = d.sort((a, b) => WEEK.findIndex(w => w[0] === a) - WEEK.findIndex(w => w[0] === b)); else delete r.days;
    cache = null;
    if (await save(`«${r.name}» متاحة: ${daysText(r)}.`, `أيام إتاحة ${r.name}: ${daysText(r)}`)) { closeDialog(); refreshAdmin(); await afterRoomDays(r); }
  }
});

// ---------- Exam form: warn before saving into a closed hall ----------
const _fSession = F.session;
F.session = async form => {
  const s = readSessionForm(form); const bad = closedRooms(s);
  if (s.date && bad.length && !await ask(`${bad.map(r => `«${r.name}» متاحة ${daysText(roomByName(r.name))} بس`).join(' — ')}، والامتحان يوم ${fmtDayShort(s.date)}. تحفظ برضه؟`, 'حفظ برضه', false)) return;
  return _fSession(form);
};

// ---------- Issues: closed hall on exam day ----------
EXPLAIN.roomDay = ['القاعة دي مش متاحة في اليوم ده حسب أيام إتاحتها.', 'انقل الامتحان لقاعة متاحة (زرار «نقل تلقائي»)، أو عدّل أيام إتاحة القاعة من «اللجان والقاعات».'];
const _issueList = issueList;
issueList = function (scope = ui.issScope) {
  const out = _issueList(scope);
  for (const s of adm.sessions) {
    if (scope !== 'all' && isPast(s)) continue;
    const bad = closedRooms(s); if (!bad.length) continue;
    out.unshift({ sev: 'error', cat: 'roomDay', title: 'قاعة مش متاحة يوم الامتحان', text: `${fmtDay(s.date)} · ${fmtTime(s.start)} · ${s.subject}`, sessionId: s.id, edit: true, action: 'roomfix',
      details: bad.map(r => `<b>${esc(r.name)}</b> متاحة: ${esc(daysText(roomByName(r.name)))}`) });
  }
  return out;
};
Object.assign(A, { roomFixOne: el => runFit(adm.sessions.filter(s => s.id === el.dataset.id)) });
