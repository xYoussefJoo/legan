'use strict';
/* LEGAN — invigilation scheduling engine.
   Pure functions, no DOM: runs in the browser (admin) and in Node (tests).
   Hard rules: role eligibility, approved absences / teaching blocks, the professor's own exam,
   no overlapping sessions, max sessions per day, and no long idle gap between a person's sessions on the same day.
   Goal: equal hours (then equal count) for everyone, weighted by each person's load factor. */
(function (root) {
  const toMin = t => { const p = String(t || '').split(':'); return (Number(p[0]) || 0) * 60 + (Number(p[1]) || 0); };
  const dur = s => Math.max(0, toMin(s.end) - toMin(s.start));
  const weekday = d => new Date(d + 'T00:00:00Z').getUTCDay(); // 0 = Sunday … 6 = Saturday
  const overlap = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;
  const ROLES = ['head', 'proctor', 'reserve'];
  const ROLE_FLAG = { head: 'canHead', proctor: 'canProctor', reserve: 'canReserve' };
  const HARD = ['inactive', 'role', 'headTitle', 'busy', 'professor', 'same', 'overlap'];

  function mulberry(seed) {
    let a = seed >>> 0;
    return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const sortSessions = list => [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : toMin(a.start) - toMin(b.start) || toMin(a.end) - toMin(b.end) || (typeof gradeCmp === 'function' ? gradeCmp(a.grade, b.grade) : 0)));

  // Does an absence/teaching block cover this session?
  function blockHits(b, s) {
    if (Array.isArray(b.dates) && b.dates.length) {
      if (!b.dates.includes(s.date)) return false;
    } else if (Array.isArray(b.weekdays) && b.weekdays.length) {
      if (!b.weekdays.map(Number).includes(weekday(s.date))) return false;
      if (b.dateFrom && s.date < b.dateFrom) return false;
      if (b.dateTo && s.date > b.dateTo) return false;
    } else {
      if (!b.dateFrom) return false;
      if (s.date < b.dateFrom || s.date > (b.dateTo || b.dateFrom)) return false;
    }
    if (!b.start || !b.end) return true; // whole day
    return overlap(toMin(b.start), toMin(b.end), toMin(s.start), toMin(s.end));
  }

  function slotsFor(s) {
    const out = [];
    for (let i = 0; i < (Number(s.heads) || 0); i++) out.push({ role: 'head', room: null });
    for (const r of s.rooms || []) for (let i = 0; i < (Number(r.proctors) || 0); i++) out.push({ role: 'proctor', room: r.name });
    for (let i = 0; i < (Number(s.reserves) || 0); i++) out.push({ role: 'reserve', room: null });
    return out;
  }
  const slotKey = (role, room) => role + '|' + (role === 'proctor' ? room || '' : '');

  function createContext(state) {
    const settings = Object.assign({ maxGap: 30, maxPerDay: 5, headTitles: ['مدرس مساعد'] }, state.settings || {});
    settings.headTitles = (Array.isArray(settings.headTitles) ? settings.headTitles : String(settings.headTitles || '').split(/[,،]/)).map(t => String(t).trim()).filter(Boolean);
    const ctx = {
      settings,
      sessions: new Map((state.sessions || []).map(s => [s.id, s])),
      staff: new Map((state.staff || []).map(p => [p.id, p])),
      blocks: new Map(), teaches: new Map(), byStaff: new Map(), bySession: new Map(), load: new Map()
    };
    const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    for (const b of state.busy || []) push(ctx.blocks, b.staffId, b);
    for (const r of state.requests || []) if (r.status === 'approved') push(ctx.blocks, r.staffId, r);
    for (const s of ctx.sessions.values()) if (s.professorId) push(ctx.teaches, s.professorId, s);
    return ctx;
  }
  const loadOf = (ctx, id) => ctx.load.get(id) || { min: 0, count: 0 };
  function addA(ctx, a) {
    const s = ctx.sessions.get(a.sessionId); if (!s) return;
    if (!ctx.byStaff.has(a.staffId)) ctx.byStaff.set(a.staffId, new Set());
    if (!ctx.bySession.has(a.sessionId)) ctx.bySession.set(a.sessionId, new Set());
    ctx.byStaff.get(a.staffId).add(a); ctx.bySession.get(a.sessionId).add(a);
    const l = loadOf(ctx, a.staffId); ctx.load.set(a.staffId, { min: l.min + dur(s), count: l.count + 1 });
  }
  function removeA(ctx, a) {
    const s = ctx.sessions.get(a.sessionId); if (!s) return;
    if (!ctx.byStaff.get(a.staffId)?.delete(a)) return;
    ctx.bySession.get(a.sessionId)?.delete(a);
    const l = loadOf(ctx, a.staffId); ctx.load.set(a.staffId, { min: l.min - dur(s), count: l.count - 1 });
  }
  const effective = (ctx, id) => { const p = ctx.staff.get(id); const f = Number(p?.factor) > 0 ? Number(p.factor) : 1; const l = loadOf(ctx, id); return { min: l.min / f, count: l.count / f }; };

  // Every reason why `staffId` cannot take `role` in session `s` (empty array = allowed). `ignore` = assignment to skip.
  function reasons(ctx, staffId, s, role, ignore) {
    const out = [];
    const p = ctx.staff.get(staffId);
    if (!p || p.active === false) { out.push('inactive'); return out; }
    if (!p[ROLE_FLAG[role]]) out.push('role');
    // Sub-committee head is restricted to specific job titles (default: مدرس مساعد only).
    if (role === 'head' && ctx.settings.headTitles.length && !ctx.settings.headTitles.includes(String(p.title || '').trim())) out.push('headTitle');
    if ((ctx.blocks.get(staffId) || []).some(b => blockHits(b, s))) out.push('busy');
    if ((ctx.teaches.get(staffId) || []).some(t => t.date === s.date && overlap(toMin(t.start), toMin(t.end), toMin(s.start), toMin(s.end)))) out.push('professor');
    const day = [];
    for (const a of ctx.byStaff.get(staffId) || []) {
      if (a === ignore) continue;
      const o = ctx.sessions.get(a.sessionId);
      if (!o || o.date !== s.date) continue;
      if (o.id === s.id) { if (!out.includes('same')) out.push('same'); continue; }
      if (overlap(toMin(o.start), toMin(o.end), toMin(s.start), toMin(s.end)) && !out.includes('overlap')) out.push('overlap');
      day.push([toMin(o.start), toMin(o.end)]);
    }
    if (day.length + 1 > Number(ctx.settings.maxPerDay)) out.push('perday');
    if (day.length) {
      day.push([toMin(s.start), toMin(s.end)]);
      day.sort((x, y) => x[0] - y[0]);
      let end = day[0][1];
      for (let i = 1; i < day.length; i++) {
        if (day[i][0] - end > Number(ctx.settings.maxGap)) { out.push('gap'); break; }
        end = Math.max(end, day[i][1]);
      }
    }
    return out;
  }

  // Lower is better. Loads are compared in one-hour bands; inside a band we prefer someone already working that day
  // (keeps fresh people for later blocks and keeps each person's day compact), then exact load, then count.
  function score(ctx, id, s, rnd, role) {
    const e = effective(ctx, id);
    let sameDay = 0, sameRole = 0;
    for (const a of ctx.byStaff.get(id) || []) { if (ctx.sessions.get(a.sessionId)?.date === s.date) sameDay++; if (a.role === role) sameRole++; }
    // Head and reserve duties are balanced by COUNT first (everyone gets the same number ±1), then by hours.
    if (role === 'head' || role === 'reserve') return [sameRole, Math.floor(e.min / 60), sameDay ? 0 : 1, e.min, e.count, rnd()];
    return [Math.floor(e.min / 60), 0, sameDay ? 0 : 1, e.min, e.count, rnd()];
  }
  // After removing someone from a session, is the rest of their day still compact?
  function dayOk(ctx, id, date) {
    const day = [];
    for (const a of ctx.byStaff.get(id) || []) { const o = ctx.sessions.get(a.sessionId); if (o && o.date === date) day.push([toMin(o.start), toMin(o.end)]); }
    day.sort((x, y) => x[0] - y[0]);
    for (let i = 1, end = day[0]?.[1]; i < day.length; i++) { if (day[i][0] - end > Number(ctx.settings.maxGap)) return false; end = Math.max(end, day[i][1]); }
    return true;
  }
  const cmp = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };

  function pick(ctx, s, role, rnd, exclude) {
    let best = null, bestScore = null;
    for (const id of ctx.staff.keys()) {
      if (exclude && exclude.has(id)) continue;
      if (reasons(ctx, id, s, role).length) continue;
      const sc = score(ctx, id, s, rnd, role);
      if (!best || cmp(sc, bestScore) < 0) { best = id; bestScore = sc; }
    }
    return best;
  }

  // Committee rooms can be split into numbered classes (فصول); a new proctor goes to the class with the fewest proctors.
  function classFor(session, room, list) {
    const r = (session.rooms || []).find(x => x.name === room);
    const classes = (r && Array.isArray(r.classes) ? r.classes : []).map(Number).filter(n => n > 0);
    if (!classes.length) return null;
    const used = new Map(classes.map(c => [c, 0]));
    for (const a of list) if (a.role === 'proctor' && a.room === room && used.has(Number(a.cls))) used.set(Number(a.cls), used.get(Number(a.cls)) + 1);
    return [...used].sort((x, y) => x[1] - y[1] || x[0] - y[0])[0][0];
  }
  function nextClass(state, sessionId, room) {
    const s = (state.sessions || []).find(x => x.id === sessionId);
    return s ? classFor(s, room, (state.assignments || []).filter(a => a.sessionId === sessionId)) : null;
  }

  /* run(state, { mode, fromDate, seed })
     mode 'all'  : rebuild every unlocked assignment from fromDate on.
     mode 'fill' : keep valid assignments, drop the ones that break a hard rule (e.g. an approved absence), fill the gaps.
     Assignments before fromDate are never changed but still count toward fairness. */
  function run(state, opts = {}) {
    const mode = opts.mode === 'all' ? 'all' : 'fill';
    const from = opts.fromDate || '0000-00-00';
    const to = opts.toDate || '9999-12-31';
    const rnd = mulberry(opts.seed ?? 20262027);
    const ctx = createContext(state);
    const removed = []; const kept = [];
    let seq = Date.now() % 1e6;
    const nextId = () => 'a' + (seq++).toString(36) + Math.floor(rnd() * 1e6).toString(36);
    const inScope = a => { const s = ctx.sessions.get(a.sessionId); return !!s && s.date >= from && s.date <= to; };

    // 1. Decide what to keep. Locked first so they win slot competition, then chronological.
    const original = (state.assignments || []).filter(a => ctx.sessions.has(a.sessionId) && ctx.staff.has(a.staffId));
    const order = [...original].sort((a, b) => (b.locked ? 1 : 0) - (a.locked ? 1 : 0));
    const capacity = new Map(); // sessionId -> Map(slotKey -> remaining)
    for (const s of ctx.sessions.values()) {
      const m = new Map(); for (const sl of slotsFor(s)) { const k = slotKey(sl.role, sl.room); m.set(k, (m.get(k) || 0) + 1); }
      capacity.set(s.id, m);
    }
    for (const a of order) {
      const s = ctx.sessions.get(a.sessionId);
      if (!inScope(a)) { addA(ctx, a); kept.push(a); continue; }
      if (mode === 'all' && !a.locked) { removed.push({ a, why: 'rebuild' }); continue; }
      const cap = capacity.get(s.id); const k = slotKey(a.role, a.room);
      if (!(cap.get(k) > 0)) { removed.push({ a, why: 'slot' }); continue; }
      const hard = reasons(ctx, a.staffId, s, a.role).filter(r => HARD.includes(r));
      if (hard.length) { removed.push({ a, why: hard[0] }); continue; }
      cap.set(k, cap.get(k) - 1); addA(ctx, a); kept.push(a);
    }
    // Fill capacity bookkeeping for out-of-scope sessions is irrelevant (they are not filled).

    // 2. Fill open slots chronologically. Heads first (smallest pool), then proctors, then reserves.
    const added = []; const unfilled = [];
    const targets = sortSessions([...ctx.sessions.values()].filter(s => s.date >= from && s.date <= to));
    for (const s of targets) {
      const cap = capacity.get(s.id);
      for (const role of ROLES) {
        for (const [k, n] of cap) {
          if (!k.startsWith(role + '|')) continue;
          const room = role === 'proctor' ? k.slice(role.length + 1) : null;
          for (let i = 0; i < n; i++) {
            const id = pick(ctx, s, role, rnd);
            if (!id) { unfilled.push({ sessionId: s.id, role, room }); continue; }
            const a = { id: nextId(), sessionId: s.id, staffId: id, role, room, cls: role === 'proctor' ? classFor(s, room, [...(ctx.bySession.get(s.id) || [])]) : null, locked: false, source: 'auto' };
            addA(ctx, a); added.push(a); kept.push(a);
          }
          cap.set(k, 0);
        }
      }
    }

    // 2b. Repair: for each open slot, free someone by handing one of their same-day sessions to another person.
    for (let u = unfilled.length - 1; u >= 0; u--) {
      const slot = unfilled[u]; const s = ctx.sessions.get(slot.sessionId);
      let fixed = false;
      for (const Q of ctx.staff.keys()) {
        if (fixed) break;
        const own = [...(ctx.byStaff.get(Q) || [])].filter(b => !b.locked && inScope(b) && ctx.sessions.get(b.sessionId).date === s.date && b.sessionId !== s.id);
        for (const b of own) {
          if (reasons(ctx, Q, s, slot.role, b).length) continue;
          const sb = ctx.sessions.get(b.sessionId);
          removeA(ctx, b);
          const R = pick(ctx, sb, b.role, rnd, new Set([Q]));
          if (!R) { addA(ctx, b); continue; }
          b.staffId = R; b.source = 'auto'; addA(ctx, b);
          if (reasons(ctx, Q, s, slot.role).length) { removeA(ctx, b); b.staffId = Q; addA(ctx, b); continue; }
          const a = { id: nextId(), sessionId: s.id, staffId: Q, role: slot.role, room: slot.room, cls: slot.role === 'proctor' ? classFor(s, slot.room, [...(ctx.bySession.get(s.id) || [])]) : null, locked: false, source: 'auto' };
          addA(ctx, a); added.push(a); kept.push(a); unfilled.splice(u, 1); fixed = true; break;
        }
      }
    }

    // 2c. Optional last resort: if there are simply not enough people, allow a longer idle gap (never an overlap,
    //     never an absence, never more than maxPerDay). Those assignments are flagged so the office can review them.
    if (opts.relax) {
      for (let u = unfilled.length - 1; u >= 0; u--) {
        const slot = unfilled[u]; const s = ctx.sessions.get(slot.sessionId);
        let best = null, bestScore = null;
        for (const id of ctx.staff.keys()) {
          const r = reasons(ctx, id, s, slot.role);
          if (r.length !== 1 || r[0] !== 'gap') continue;
          const sc = score(ctx, id, s, rnd, slot.role);
          if (!best || cmp(sc, bestScore) < 0) { best = id; bestScore = sc; }
        }
        if (!best) continue;
        const a = { id: nextId(), sessionId: s.id, staffId: best, role: slot.role, room: slot.room, cls: slot.role === 'proctor' ? classFor(s, slot.room, [...(ctx.bySession.get(s.id) || [])]) : null, locked: false, source: 'auto', warn: 'gap' };
        addA(ctx, a); added.push(a); kept.push(a); unfilled.splice(u, 1);
      }
    }

    // 3. Balance hours: move (or swap) unlocked in-scope assignments from the busiest to the least busy person while it narrows the gap.
    let moves = 0;
    const doBalance = opts.balance !== false;
    function balanceHours(roles) {
      const fac = id => (Number(ctx.staff.get(id)?.factor) > 0 ? Number(ctx.staff.get(id).factor) : 1);
      const movableOf = id => [...(ctx.byStaff.get(id) || [])].filter(a => !a.locked && !a.warn && inScope(a) && roles.includes(a.role));
      for (let guard = 0; guard < 4000; guard++) {
        const pool = [...ctx.staff.keys()].filter(id => { const p = ctx.staff.get(id); return p.active !== false && roles.some(r => p[ROLE_FLAG[r]]); })
          .sort((x, y) => effective(ctx, x).min - effective(ctx, y).min);
        if (pool.length < 2) return;
        const holders = [...pool].reverse();
        let done = false;
        // (a) single move
        for (const P of holders) {
          const lp = effective(ctx, P).min; const fp = fac(P);
          for (const a of movableOf(P)) {
            const sa = ctx.sessions.get(a.sessionId); const d = dur(sa);
            for (const Q of pool) {
              if (Q === P) continue;
              const fq = fac(Q); const lq = effective(ctx, Q).min;
              if (lq + d / fq >= lp) break;
              if (reasons(ctx, Q, sa, a.role).length) continue;
              removeA(ctx, a);
              if (!dayOk(ctx, P, sa.date)) { addA(ctx, a); continue; }
              a.staffId = Q; a.source = 'auto'; addA(ctx, a); moves++; done = true; break;
            }
            if (done) break;
          }
          if (done) break;
        }
        // (b) swap a long duty of the busiest with a short duty of the least busy
        if (!done) {
          outer: for (const P of holders.slice(0, 12)) {
            const lp = effective(ctx, P).min; const fp = fac(P);
            for (const Q of pool.slice(0, 12)) {
              if (Q === P) continue;
              const lq = effective(ctx, Q).min; const fq = fac(Q);
              if (lp - lq <= 30) break;
              for (const a of movableOf(P)) for (const b of movableOf(Q)) {
                const sa = ctx.sessions.get(a.sessionId), sb = ctx.sessions.get(b.sessionId);
                const da = dur(sa), db = dur(sb);
                if (da <= db || a.sessionId === b.sessionId) continue;
                const np = lp + (db - da) / fp, nq = lq + (da - db) / fq;
                if (Math.max(np, nq) >= lp) continue;
                removeA(ctx, a); removeA(ctx, b);
                const ok = !reasons(ctx, Q, sa, a.role).length && !reasons(ctx, P, sb, b.role).length;
                if (ok) {
                  a.staffId = Q; b.staffId = P; addA(ctx, a); addA(ctx, b);
                  if (reasons(ctx, Q, sa, a.role, a).length || reasons(ctx, P, sb, b.role, b).length || !dayOk(ctx, P, sa.date) || !dayOk(ctx, Q, sb.date) || !dayOk(ctx, P, sb.date) || !dayOk(ctx, Q, sa.date)) {
                    removeA(ctx, a); removeA(ctx, b); a.staffId = P; b.staffId = Q; addA(ctx, a); addA(ctx, b); continue;
                  }
                  a.source = b.source = 'auto'; moves++; done = true; break outer;
                }
                addA(ctx, a); addA(ctx, b);
              }
            }
          }
        }
        if (!done) return;
      }
    }
    if (doBalance) balanceHours(['head', 'proctor', 'reserve']);

    // 3b. Role balance: head and reserve counts must be equal for everyone eligible (difference of at most one).
    //     First try swapping roles inside the same session (hours stay identical), then moving the duty to another session holder.
    if (doBalance) { for (const role of ['head', 'reserve']) roleBalance(role); balanceHours(['proctor']); }
    function roleBalance(role) {
      const flag = ROLE_FLAG[role];
      const elig = [...ctx.staff.values()].filter(p => p.active !== false && p[flag] && (role !== 'head' || !ctx.settings.headTitles.length || ctx.settings.headTitles.includes(String(p.title || '').trim()))).map(p => p.id);
      if (elig.length < 2) return;
      const fac = id => (Number(ctx.staff.get(id)?.factor) > 0 ? Number(ctx.staff.get(id).factor) : 1);
      const cnt = id => { let n = 0; for (const a of ctx.byStaff.get(id) || []) if (a.role === role) n++; return n; };
      const eligible = (id, r) => { const p = ctx.staff.get(id); return p && p.active !== false && p[ROLE_FLAG[r]] && (r !== 'head' || !ctx.settings.headTitles.length || ctx.settings.headTitles.includes(String(p.title || '').trim())); };
      for (let guard = 0; guard < 3000; guard++) {
        const order = elig.map(id => ({ id, c: cnt(id), f: fac(id) })).sort((x, y) => y.c / y.f - x.c / x.f);
        let done = false;
        for (const P of order) {
          for (const Q of [...order].reverse()) {
            if (Q.id === P.id) continue;
            if (Math.max((P.c - 1) / P.f, (Q.c + 1) / Q.f) >= P.c / P.f) break; // no improvement possible for this P
            const mine = [...(ctx.byStaff.get(P.id) || [])].filter(a => a.role === role && !a.locked && inScope(a));
            for (const a of mine) {
              const sess = ctx.sessions.get(a.sessionId);
              // (a) swap roles with Q inside the same session
              const b = [...(ctx.bySession.get(a.sessionId) || [])].find(x => x.staffId === Q.id && !x.locked && x.role !== role);
              if (b && eligible(P.id, b.role)) { removeA(ctx, a); removeA(ctx, b); a.staffId = Q.id; b.staffId = P.id; a.source = b.source = 'auto'; addA(ctx, a); addA(ctx, b); done = true; break; }
              // (b) hand the duty over to Q
              if (reasons(ctx, Q.id, sess, role).length) continue;
              removeA(ctx, a);
              if (!dayOk(ctx, P.id, sess.date)) { addA(ctx, a); continue; }
              a.staffId = Q.id; a.source = 'auto'; addA(ctx, a); done = true; break;
            }
            if (done) break;
          }
          if (done) break;
        }
        if (!done) break;
      }
    }

    // 4. Report what changed, slot by slot.
    const changes = [];
    const before = new Map(); const after = new Map();
    const bucket = (m, a) => { const k = a.sessionId + '#' + slotKey(a.role, a.room); if (!m.has(k)) m.set(k, []); m.get(k).push(a.staffId); };
    for (const a of original) if (inScope(a)) bucket(before, a);
    for (const a of kept) if (inScope(a)) bucket(after, a);
    const reasonOf = new Map(removed.map(r => [r.a.sessionId + '#' + r.a.staffId, r.why]));
    for (const k of new Set([...before.keys(), ...after.keys()])) {
      const b = [...(before.get(k) || [])]; const n = [...(after.get(k) || [])];
      const out = b.filter(x => { const i = n.indexOf(x); if (i >= 0) { n.splice(i, 1); return false; } return true; });
      const [sessionId, rest] = k.split('#'); const [role, room] = rest.split('|');
      const len = Math.max(out.length, n.length);
      for (let i = 0; i < len; i++) changes.push({ sessionId, role, room: room || null, from: out[i] || null, to: n[i] || null, why: out[i] ? reasonOf.get(sessionId + '#' + out[i]) || 'balance' : null });
    }
    const order2 = new Map(sortSessions([...ctx.sessions.values()]).map((s, i) => [s.id, i]));
    changes.sort((x, y) => order2.get(x.sessionId) - order2.get(y.sessionId));
    unfilled.sort((x, y) => order2.get(x.sessionId) - order2.get(y.sessionId));
    return { assignments: kept, changes, unfilled, moves, removed: removed.length };
  }

  // Issues for display: hard/soft rule breaks on current assignments + unfilled slots.
  function validate(state) {
    const ctx = createContext(state);
    const issues = [];
    const list = (state.assignments || []).filter(a => ctx.sessions.has(a.sessionId));
    for (const a of list) addA(ctx, a);
    for (const a of list) {
      const s = ctx.sessions.get(a.sessionId);
      const r = reasons(ctx, a.staffId, s, a.role, a);
      if (r.length) issues.push({ type: 'rule', assignmentId: a.id, sessionId: a.sessionId, staffId: a.staffId, reasons: r });
    }
    for (const s of ctx.sessions.values()) {
      const need = new Map(); for (const sl of slotsFor(s)) { const k = slotKey(sl.role, sl.room); need.set(k, (need.get(k) || 0) + 1); }
      for (const a of ctx.bySession.get(s.id) || []) { const k = slotKey(a.role, a.room); need.set(k, (need.get(k) || 0) - 1); }
      for (const [k, n] of need) if (n > 0) { const [role, room] = k.split('|'); issues.push({ type: 'unfilled', sessionId: s.id, role, room: room || null, count: n }); }
        else if (n < 0) { const [role, room] = k.split('|'); issues.push({ type: 'extra', sessionId: s.id, role, room: room || null, count: -n }); }
    }
    return issues;
  }

  function loads(state) {
    const ctx = createContext(state);
    for (const a of state.assignments || []) addA(ctx, a);
    const out = new Map();
    for (const p of ctx.staff.values()) {
      const l = loadOf(ctx, p.id); const roles = { head: 0, proctor: 0, reserve: 0 };
      for (const a of ctx.byStaff.get(p.id) || []) roles[a.role] = (roles[a.role] || 0) + 1;
      out.set(p.id, { min: l.min, count: l.count, roles });
    }
    return out;
  }

  // Candidates for one slot (for the manual picker): allowed first, ordered by load; blocked ones carry their reasons.
  function candidates(state, sessionId, role, replacing) {
    const ctx = createContext(state);
    const list = state.assignments || [];
    let ignore = null;
    for (const a of list) { addA(ctx, a); if (replacing && a.id === replacing) ignore = a; }
    const s = ctx.sessions.get(sessionId);
    if (!s) return [];
    return [...ctx.staff.values()].map(p => ({ id: p.id, reasons: reasons(ctx, p.id, s, role, ignore && ignore.staffId === p.id ? ignore : null), load: loadOf(ctx, p.id) }))
      .sort((a, b) => a.reasons.length - b.reasons.length || a.load.min - b.load.min || a.load.count - b.load.count);
  }

  const api = { toMin, dur, weekday, slotsFor, blockHits, run, validate, loads, candidates, sortSessions, nextClass, HARD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Sched = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
