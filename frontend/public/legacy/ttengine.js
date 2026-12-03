/* LEGAN — exam timetabling engine: places subjects on exam days before invigilators are assigned.
   Pure functions (no DOM) so it can be tested in Node.

   Hard rules
   - A grade (فرقة) never sits two exams at the same time; between two exams on the same day there is a break.
   - A grade sits at most one exam a day, or two when no more than one of them is a specialised (major) subject.
   - A subject shared by several grades of the same year is one exam at the same time for all of them.
   - Two exams of a grade on the same day stay close: the wait between them is at most maxSame minutes
     (never an 8 AM exam and another at 3 PM).
   - Invigilator capacity: at any moment the exams running need no more people than cap (and heads than capH);
     units carry need / needH.
   - Halls: a unit sits in its halls (u.rooms); a hall never holds two different exams at the same time,
     and only on the weekdays it is open (opt.roomDays: { name: [0..6] }).
   - Exams start no earlier than dayStart and end no later than dayEnd.
   Optional spacing rule for specialised subjects (chosen by the admin)
   - 'gap'          at least one exam day between two specialised exams of the same grade (hard)
   - 'alternate'    try not to put two specialised exams of a grade on consecutive exam days (soft)
   - 'generalFirst' general / cultural subjects early in the period, specialised ones after (soft)
   - 'none'         no spacing rule; exams are only spread evenly. */
(function (root) {
  'use strict';
  const toMin = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  const toHM = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const dayOfWeek = iso => new Date(iso + 'T12:00:00Z').getUTCDay();

  // Exam days between from and to, skipping weekly off days and listed holidays.
  function examDays(from, to, offDays = [5], holidays = []) {
    const out = []; if (!from || !to || from > to) return out;
    const off = new Set(offDays.map(Number)), hol = new Set(holidays);
    for (let d = new Date(from + 'T12:00:00Z'); d.toISOString().slice(0, 10) <= to && out.length < 400; d.setUTCDate(d.getUTCDate() + 1)) {
      const iso = d.toISOString().slice(0, 10);
      if (!off.has(d.getUTCDay()) && !hol.has(iso)) out.push(iso);
    }
    return out;
  }

  // units: [{ id, name, grades: [grade], major: bool, minutes }]
  function plan(units, days, o = {}) {
    const opt = { dayStart: '09:00', dayEnd: '15:00', brk: 30, maxSame: 60, rule: 'gap', ...o };
    const S = toMin(opt.dayStart), E = toMin(opt.dayEnd), B = Number(opt.brk) || 0, N = days.length;
    const MG = opt.maxSame === '' || opt.maxSame == null ? Infinity : Math.max(B, Number(opt.maxSame));
    const byGrade = new Map();               // grade -> [{ di, start, end, major }]
    const G = g => byGrade.get(g) || (byGrade.set(g, []), byGrade.get(g));
    const total = new Map();                  // grade -> number of exams it must sit
    units.forEach(u => u.grades.forEach(g => total.set(g, (total.get(g) || 0) + 1)));
    // Hardest first: shared subjects, specialised ones, long ones, grades with many exams.
    const order = [...units].sort((a, b) => b.grades.length - a.grades.length || (b.major - a.major) || b.minutes - a.minutes || Math.max(...b.grades.map(g => total.get(g))) - Math.max(...a.grades.map(g => total.get(g))));
    const placed = [], failed = [];
    const CAP = Number(opt.cap) || Infinity, CAPH = Number(opt.capH) || Infinity;
    const running = new Map();                // di -> [{ start, end, need, needH, rooms }]
    const RD = opt.roomDays || {};
    const hallOpen = (u, di) => (u.rooms || []).every(r => !RD[r] || !RD[r].length || RD[r].includes(dayOfWeek(days[di])));
    const hallFree = (di, st, en, u) => !(u.rooms || []).length || !R(di).some(x => x.start < en && st < x.end && x.rooms && x.rooms.some(r => u.rooms.includes(r)));
    const R = di => running.get(di) || (running.set(di, []), running.get(di));
    const fits = (di, st, en, u) => { const l = R(di).filter(x => x.start < en && st < x.end); const pts = [st, ...l.map(x => x.start).filter(t => t > st && t < en)];
      return pts.every(t => { const on = l.filter(x => x.start <= t && t < x.end); return on.reduce((n, x) => n + x.need, 0) + (u.need || 0) <= CAP && on.reduce((n, x) => n + x.needH, 0) + (u.needH || 0) <= CAPH; }); };
    for (const u of order) {
      let best = null;
      for (let di = 0; di < N; di++) {
        let ok = true, pen = 0; const todays = [];
        for (const g of u.grades) {
          const today = G(g).filter(x => x.di === di);
          if (today.length >= 2) { ok = false; break; }
          if (today.length === 1 && (today[0].major && u.major)) { ok = false; break; }   // two specialised exams the same day
          todays.push(...today);
          if (opt.rule === 'gap' && u.major && G(g).some(x => x.major && Math.abs(x.di - di) === 1)) { ok = false; break; }
          // soft: spread a grade's exams across the period
          for (const x of G(g)) { const dd = Math.abs(x.di - di); pen += dd === 0 ? 3 : 4 / dd; }
          if (today.length) pen += 2;                                                     // prefer one exam a day
          if (opt.rule === 'alternate' && u.major && G(g).some(x => x.major && Math.abs(x.di - di) === 1)) pen += 8;
        }
        if (!ok || !hallOpen(u, di)) continue;
        // Earliest start that keeps the break before/after every same-day exam of these grades, and keeps them close.
        const M = u.minutes;
        const cands = [...new Set([S, ...todays.map(x => x.end + B), ...todays.map(x => x.start - B - M)])].filter(t => t >= S && t + M <= E).sort((a, b) => a - b);
        const others = R(di).flatMap(x => [x.end, x.start - M]);           // capacity: also try just after / before other exams
        if (CAP < Infinity || (u.rooms || []).length) cands.push(...[...new Set(others)].filter(t => t >= S && t + M <= E && !cands.includes(t))), cands.sort((a, b) => a - b);
        const start = cands.find(st => fits(di, st, st + M, u) && hallFree(di, st, st + M, u) && todays.every(x => (st >= x.end + B && st - x.end <= MG) || (st + M + B <= x.start && x.start - (st + M) <= MG)));
        if (start == null) continue;
        if (opt.rule === 'generalFirst') pen += u.major ? (N - di) * 0.6 : di * 0.6;
        pen += (start - S) / 600;                                                          // earlier in the day is nicer
        if (!best || pen < best.pen - 1e-9) best = { di, start, pen };
      }
      if (!best) { failed.push(u); continue; }
      const p = { unit: u, di: best.di, date: days[best.di], start: toHM(best.start), end: toHM(best.start + u.minutes) };
      placed.push(p);
      u.grades.forEach(g => G(g).push({ di: best.di, start: best.start, end: best.start + u.minutes, major: u.major }));
      R(best.di).push({ start: best.start, end: best.start + u.minutes, need: u.need || 0, needH: u.needH || 0, rooms: u.rooms || [] });
    }
    placed.sort((a, b) => a.di - b.di || a.start.localeCompare(b.start));
    return { placed, failed, days };
  }

  // Check a plan against the hard rules (used by tests and shown before applying).
  function check(res, o = {}) {
    const B = Number(o.brk) || 0, issues = [];
    const by = new Map();
    for (const p of res.placed) for (const g of p.unit.grades) { if (!by.has(g)) by.set(g, []); by.get(g).push(p); }
    for (const [g, list] of by) {
      const days = new Map(); list.forEach(p => { if (!days.has(p.di)) days.set(p.di, []); days.get(p.di).push(p); });
      for (const l of days.values()) {
        if (l.length > 2) issues.push(`${g}: أكثر من امتحانين في يوم`);
        if (l.filter(p => p.unit.major).length > 1) issues.push(`${g}: مادتين تخصص في نفس اليوم`);
        l.sort((a, b) => a.start.localeCompare(b.start));
        for (let i = 1; i < l.length; i++) { const w = toMin(l[i].start) - toMin(l[i - 1].end); if (w < B) issues.push(`${g}: تداخل امتحانات`); else if (o.maxSame != null && o.maxSame !== '' && w > Math.max(B, Number(o.maxSame))) issues.push(`${g}: فاصل طويل بين امتحانين في نفس اليوم`); }
      }
      if (o.rule === 'gap') { const md = list.filter(p => p.unit.major).map(p => p.di).sort((a, b) => a - b); for (let i = 1; i < md.length; i++) if (md[i] - md[i - 1] < 2) issues.push(`${g}: مادتين تخصص في يومين متتاليين`); }
    }
    return issues;
  }

  /* Every possible place for one unit given the rest of a plan, with the rules each place would break.
     Never offers a time where one of its grades already sits another exam (incl. the break). */
  function options(res, unit, o = {}) {
    const opt = { dayStart: '09:00', dayEnd: '15:00', brk: 30, maxSame: 60, rule: 'gap', ...o };
    const S = toMin(opt.dayStart), E = toMin(opt.dayEnd), B = Number(opt.brk) || 0, M = unit.minutes;
    const MG = opt.maxSame === '' || opt.maxSame == null ? Infinity : Math.max(B, Number(opt.maxSame));
    const CAP = Number(opt.cap) || Infinity, CAPH = Number(opt.capH) || Infinity;
    const others = res.placed.filter(p => p.unit !== unit);
    const out = [];
    res.days.forEach((date, di) => {
      const day = others.filter(p => p.di === di).map(p => ({ p, s: toMin(p.start), e: toMin(p.end) }));
      const mine = day.filter(x => x.p.unit.grades.some(g => unit.grades.includes(g)));
      const starts = new Set([S]); for (let t = S; t + M <= Math.max(E, S + M) + 120; t += 30) starts.add(t);
      mine.forEach(x => { starts.add(x.e + B); starts.add(x.s - B - M); }); day.forEach(x => { starts.add(x.e); starts.add(x.s - M); });
      const cands = [];
      for (const st of [...starts].filter(t => t >= S - 60).sort((a, b) => a - b)) {
        const en = st + M;
        if (mine.some(x => st < x.e + B && x.s < en + B)) continue;                                 // clash with its own grade
        const why = [];
        if (en > E) why.push(`بيخلص ${toHM(en)} بعد آخر موعد`);
        if (st < S) why.push(`بيبدأ ${toHM(st)} قبل بداية اليوم`);
        for (const g of unit.grades) {
          const today = mine.filter(x => x.p.unit.grades.includes(g));
          if (today.length >= 2) why.push(`${g}: تالت امتحان في اليوم`);
          else if (today.length === 1 && today[0].p.unit.major && unit.major) why.push(`${g}: مادتين تخصص في نفس اليوم`);
          const wait = today.map(x => (st >= x.e ? st - x.e : x.s - en)).filter(w => w > MG);
          if (wait.length) why.push(`${g}: انتظار ${Math.round(Math.max(...wait) / 6) / 10} ساعة بين امتحانين`);
          if (opt.rule === 'gap' && unit.major && others.some(p => p.unit.major && p.unit.grades.includes(g) && Math.abs(p.di - di) === 1)) why.push(`${g}: تخصص في يومين ورا بعض`);
        }
        const run = day.filter(x => x.s < en && st < x.e);
        const need = run.reduce((n, x) => n + (x.p.unit.need || 0), 0) + (unit.need || 0), needH = run.reduce((n, x) => n + (x.p.unit.needH || 0), 0) + (unit.needH || 0);
        const RD = opt.roomDays || {};
        const closed = (unit.rooms || []).filter(r => RD[r] && RD[r].length && !RD[r].includes(dayOfWeek(date)));
        if (closed.length) why.push(`القاعة ${closed.join('، ')} مش متاحة اليوم ده`);
        const busy = (unit.rooms || []).filter(r => day.some(x => x.s < en && st < x.e && (x.p.unit.rooms || []).includes(r)));
        if (busy.length) why.push(`القاعة ${busy.join('، ')} مشغولة في الوقت ده`);
        if (need > CAP) why.push(`محتاج ${need} مراقب والمتاح ${CAP}`); else if (needH > CAPH) why.push(`محتاج ${needH} رئيس لجنة والمتاح ${CAPH}`);
        cands.push({ di, date, start: toHM(st), end: toHM(en), why: [...new Set(why)] });
      }
      cands.sort((a, b) => a.why.length - b.why.length || toMin(a.start) - toMin(b.start));
      if (cands.length) out.push(cands[0]);
      const alt = cands.find(c => c !== cands[0] && c.why.length === 0 && c.start !== cands[0].start); if (alt && cands[0].why.length === 0) out.push(alt);
    });
    return out.sort((a, b) => a.why.length - b.why.length || a.di - b.di || toMin(a.start) - toMin(b.start));
  }

  const api = { examDays, plan, check, options, toMin, toHM, dayOfWeek };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TT = api;
})(typeof window !== 'undefined' ? window : globalThis);
