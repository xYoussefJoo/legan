'use strict';
/* Import a full exam schedule from Excel (runs in the admin browser).
   Format A — the faculty's invigilation matrix (like the original sheet): label rows in the first columns
     (اليوم / التاريخ / الفرقة / المادة / أستاذ المادة / رقم التليفون / اللجنة), a header row with «اسم المراقب» + «الوظيفة»
     and one column per exam with «من 9:00 إلى 10:00»; each staff row holds «لجنة أ ف 2» / «ر.ل.ف» / «(ح)».
   Format B — a plain list of exams, one per row: التاريخ، من، إلى، المادة، الفرقة، أستاذ المادة، القاعات (المسرح:12، مدرج 2:8)، رؤساء، احتياطي.
   Returns a normalized plan; nothing is changed until the admin confirms. */
(function (root) {
  const N = v => String(v ?? '').toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
  const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim();
  const pad = n => String(n).padStart(2, '0');
  function toDate(v) {
    const s = clean(v); if (!s) return '';
    if (/^\d{4,6}(\.\d+)?$/.test(s)) { const n = Math.floor(Number(s)); if (n > 20000 && n < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; } }
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${pad(m[2])}-${pad(m[1])}`; }
    return '';
  }
  // 8:00–7:59 → morning..evening heuristic used by Egyptian sheets (1:00 means 13:00). "م/pm" forces afternoon.
  function toTime(v, pm) {
    const s = clean(v); if (!s) return '';
    if (/^0?\.\d+$/.test(s)) { const mins = Math.round(Number(s) * 1440); return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`; }
    const m = s.match(/(\d{1,2})[:.](\d{2})/) || s.match(/^(\d{1,2})$/); if (!m) return '';
    let h = Number(m[1]); const mi = Number(m[2] || 0);
    if ((pm || /م|pm/i.test(s)) && h < 12) h += 12; else if (h < 8) h += 12;
    return `${pad(h)}:${pad(mi)}`;
  }
  function timesIn(text) {
    const t = clean(text); const all = t.match(/\d{1,2}[:.]\d{2}/g) || [];
    if (all.length < 2) return null;
    let a = toTime(all[0]), b = toTime(all[1]);
    if (b <= a) b = toTime(all[1], true);
    return a && b && a < b ? [a, b] : null;
  }
  function roomOf(v) {
    let s = clean(v).replace(/لجنةأ/g, 'لجنة أ');
    s = s.replace(/ف\s*\d+\s*$/, '').trim().replace(/^لجنة\s*/, '').trim().replace(/^ا(\s|$)/, 'أ$1');
    if (!s) return '';
    return /^(المسرح|مدرج|قاعة|معمل|لجنة)/.test(s) ? s : 'لجنة ' + s;
  }
  const LABELS = { day: ['اليوم', 'day'], date: ['التاريخ', 'date'], grade: ['الفرقه', 'الشعبه', 'grade', 'level'], subject: ['الماده', 'subject', 'course'], prof: ['استاذ الماده', 'الاستاذ', 'professor', 'instructor'], phone: ['رقم التليفون', 'التليفون', 'phone', 'mobile'], place: ['اللجنه', 'المكان', 'place', 'venue'] };
  function labelOf(cell) { const c = N(cell); if (!c || c.length > 30) return null; for (const k of ['prof', 'phone', 'subject', 'grade', 'date', 'day', 'place']) if (LABELS[k].some(x => c === N(x) || c.startsWith(N(x)))) return k; return null; }

  function parseMatrix(rows) {
    let hr = -1, nameCol = -1, titleCol = -1, startCol = -1;
    for (let r = 0; r < Math.min(rows.length, 40) && hr < 0; r++) {
      const row = rows[r] || [];
      const ni = row.findIndex((c, i) => i < 6 && /اسم|name/i.test(N(c)) && !/الماده/.test(N(c)));
      const ti = row.findIndex(c => timesIn(c));
      if (ni >= 0 && ti > ni) { hr = r; nameCol = ni; startCol = ti; titleCol = row.findIndex((c, i) => i > ni && i < ti && /وظيف|درج|title|job/i.test(N(c))); }
    }
    if (hr < 0) return null;
    const lab = {};
    for (let r = 0; r < hr; r++) for (let c = 0; c < startCol; c++) { const k = labelOf(rows[r]?.[c]); if (k && lab[k] === undefined) lab[k] = r; }
    const cols = []; for (let c = startCol; c < (rows[hr] || []).length; c++) if (timesIn(rows[hr][c])) cols.push(c);
    const cell = (k, c) => (lab[k] === undefined ? '' : clean(rows[lab[k]]?.[c]));
    const staffRows = [];
    for (let r = hr + 1; r < rows.length; r++) { const name = clean(rows[r]?.[nameCol]); if (name && !/^\d+$/.test(name)) staffRows.push({ r, name, title: titleCol >= 0 ? clean(rows[r][titleCol]) : '' }); }
    const sessions = [], assignments = [], warnings = [];
    let lastDate = '';
    cols.forEach((c, k) => {
      const [start, end] = timesIn(rows[hr][c]);
      const date = toDate(cell('date', c)) || lastDate; lastDate = date || lastDate;
      if (!date) warnings.push(`العمود ${k + 1}: لا يوجد تاريخ صالح`);
      const id = 'x' + (k + 1);
      const perRoom = new Map(); let heads = 0, reserves = 0;
      for (const sr of staffRows) {
        const v = clean(rows[sr.r]?.[c]); if (!v) continue;
        let role = 'proctor', room = null, cls = null;
        if (/ر\.?\s?ل\.?\s?ف|رئيس/.test(v)) { role = 'head'; heads++; }
        else if (/\(ح\)|احتياطي/.test(v)) { role = 'reserve'; reserves++; }
        else {
          room = roomOf(v) || 'لجنة'; const m = v.match(/ف\s*(\d+)\s*$/); cls = m ? Number(m[1]) : null;
          const pr = perRoom.get(room) || { n: 0, classes: new Set() }; pr.n++; if (cls) pr.classes.add(cls); perRoom.set(room, pr);
        }
        assignments.push({ sessionId: id, staffName: sr.name, role, room, cls });
      }
      sessions.push({ id, date, start, end, grade: cell('grade', c), subject: cell('subject', c) || `امتحان ${k + 1}`, professor: cell('prof', c), phone: cell('phone', c), place: cell('place', c), heads: Math.max(1, heads), reserves, rooms: [...perRoom].map(([name, x]) => ({ name, proctors: x.n, classes: [...x.classes].sort((a, b) => a - b) })) });
    });
    return { format: 'matrix', sessions, assignments, staff: staffRows.map(x => ({ name: x.name, title: x.title })), warnings };
  }

  const LIST_KEYS = { date: ['التاريخ', 'date', 'اليوم'], start: ['من', 'start', 'from', 'بدايه'], end: ['الي', 'إلى', 'end', 'to', 'نهايه'], time: ['الوقت', 'الموعد', 'time'], subject: ['الماده', 'subject', 'course'], grade: ['الفرقه', 'grade', 'level', 'الشعبه'], prof: ['استاذ', 'professor', 'instructor', 'الدكتور'], rooms: ['القاعات', 'اللجان', 'rooms', 'القاعه', 'اللجنه', 'المكان'], heads: ['رؤساء', 'رئيس', 'heads'], reserves: ['احتياطي', 'reserve'] };
  function parseList(rows) {
    let best = null;
    for (let r = 0; r < Math.min(rows.length, 25); r++) {
      const map = {};
      (rows[r] || []).forEach((c, i) => { const n = N(c); if (!n || n.length > 30) return; for (const k of Object.keys(LIST_KEYS)) if (map[k] === undefined && LIST_KEYS[k].some(x => n === N(x) || n.startsWith(N(x)))) { map[k] = i; break; } });
      if (map.date !== undefined && map.subject !== undefined && (map.start !== undefined || map.time !== undefined)) { best = { r, map }; break; }
    }
    if (!best) return null;
    const { r: hr, map } = best; const sessions = [], warnings = [];
    let k = 0;
    for (let r = hr + 1; r < rows.length; r++) {
      const row = rows[r] || []; const g = f => (map[f] === undefined ? '' : clean(row[map[f]]));
      if (!g('subject')) continue;
      const date = toDate(g('date'));
      let start = toTime(g('start')), end = toTime(g('end'));
      if (map.time !== undefined) { const t = timesIn(g('time')); if (t) [start, end] = t; }
      if (end && start && end <= start) end = toTime(g('end'), true);
      if (!date || !start || !end) { warnings.push(`الصف ${r + 1}: تاريخ أو وقت غير صالح`); continue; }
      const rooms = g('rooms').split(/[،,;|]+/).map(x => x.trim()).filter(Boolean).map(x => { const m = x.match(/^(.+?)\s*[:=×x]\s*(\d+)$/); return m ? { name: m[1].trim(), proctors: Number(m[2]), classes: [] } : { name: x, proctors: 2, classes: [] }; });
      k++;
      sessions.push({ id: 'x' + k, date, start, end, subject: g('subject'), grade: g('grade'), professor: g('prof'), phone: '', place: g('rooms'), heads: Math.max(0, parseInt(g('heads'), 10)) || 1, reserves: Math.max(0, parseInt(g('reserves'), 10) || 0), rooms: rooms.length ? rooms : [{ name: 'قاعة', proctors: 2, classes: [] }] });
    }
    return { format: 'list', sessions, assignments: [], staff: [], warnings };
  }
  function parseSchedule(sheets) {
    for (const sh of sheets) { const m = parseMatrix(sh.rows); if (m && m.sessions.length) return { ...m, sheet: sh.name }; }
    for (const sh of sheets) { const l = parseList(sh.rows); if (l && l.sessions.length) return { ...l, sheet: sh.name }; }
    return null;
  }
  const api = { parseSchedule, parseMatrix, parseList, toDate, toTime, timesIn, roomOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SchedImport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
