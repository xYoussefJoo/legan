/* LEGAN — subjects catalogue: every subject with its professor, grade, academic year and term.
   Exams pick a subject from here so the professor and grade are filled in automatically. */
'use strict';

const TERMS = ['الفصل الأول', 'الفصل الثاني', 'الفصل الصيفي'];
Object.assign(ui, { subTerm: '', subGrade: 'all' });
const subjects = () => adm.subjects || (adm.subjects = []);
const profName = id => adm.staff.find(p => p.id === id)?.name || '';
const examsOf = sub => adm.sessions.filter(s => s.subjectId === sub.id || (!s.subjectId && s.subject === sub.name && (s.grade || '') === (sub.grade || '')));
const doctorsFirst = () => [...adm.staff].sort((a, b) => (a.category === 'doctor' ? 0 : 1) - (b.category === 'doctor' ? 0 : 1) || a.name.localeCompare(b.name, 'ar'));

function subjectsTab() {
  const list = subjects();
  const grades = [...new Set(list.map(x => x.grade).filter(Boolean))].sort(gradeCmp);
  const noProf = list.filter(x => !x.professorId).length;
  const linked = adm.sessions.filter(s => s.subjectId).length;
  const loose = adm.sessions.filter(s => !s.subjectId || !list.some(x => x.id === s.subjectId)).length;
  return `<section class="panel"><div class="panel-head"><div><h2>${ic('book')} المواد</h2><p class="muted">كل مادة بأستاذها والفرقة والسنة الدراسية. عند إضافة امتحان تختار المادة فيتم ملء الأستاذ والفرقة تلقائيًا.</p></div>
    <div class="row-actions"><button class="btn" data-act="subjectForm">${ic('plus')} إضافة مادة</button><button class="btn outline" data-act="subImport">${ic('upload')} استيراد من Excel</button>${loose ? `<button class="btn outline" data-act="subjectsFromExams">${ic('swap')} استخراج من الامتحانات (${num(loose)})</button>` : ''}<button class="btn outline" data-act="subjectsCsv">${ic('download')} تصدير</button></div></div>
    <div class="stats compact">${stat('المواد', num(list.length))}${stat('الفرق', num(grades.length))}${stat('امتحانات مرتبطة بمادة', num(linked))}${stat('مواد بدون أستاذ', num(noProf))}</div>
    <div class="toolbar sub-tools">${searchBox('subSearch', ui.subTerm, 'subsearch', 'ابحث باسم المادة أو الأستاذ أو الكود…')}<label class="field inline"><span>الفرقة</span><select data-change="subGrade"><option value="all">كل الفرق</option>${grades.map(g => `<option ${g === ui.subGrade ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></label></div>
    <div id="subjects-list">${subjectsList()}</div></section>`;
}
function subjectsList() {
  const t = ui.subTerm.trim();
  const rows = subjects().filter(x => (ui.subGrade === 'all' || x.grade === ui.subGrade) && (!t || has(x.name, t) || has(x.code || '', t) || has(profName(x.professorId), t) || has(x.grade || '', t)));
  if (!subjects().length) return `<div class="empty"><strong>لا توجد مواد بعد</strong><p class="muted">أضف المواد يدويًا، أو استخرجها من الامتحانات الموجودة في الجدول.</p></div>`;
  if (!rows.length) return '<p class="muted">لا توجد نتائج.</p>';
  const groups = new Map(); rows.forEach(x => { const g = x.grade || 'بدون فرقة'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); });
  return [...groups.entries()].sort((a, b) => gradeCmp(a[0], b[0])).map(([g, items]) => `<div class="sub-group"><h3 class="sub-h">${ic('users')} ${esc(g)} <span class="pill">${num(items.length)} مادة</span></h3>
    <div class="table-wrap"><table class="stack-table sub-table"><thead><tr><th>المادة</th><th>النوع</th><th>مدة الامتحان</th><th>أستاذ المادة</th><th>السنة / الفصل</th><th>الامتحانات</th><th>إجراءات</th></tr></thead><tbody>
    ${items.sort((a, b) => a.name.localeCompare(b.name, 'ar')).map(x => { const ex = examsOf(x); const next = Sched.sortSessions(ex).find(s => !isPast(s));
      return `<tr><td data-label="المادة"><b>${esc(x.name)}</b>${x.code ? ` <span class="code-chip" dir="ltr">${esc(x.code)}</span>` : ''}</td>
      <td data-label="النوع">${typeof subType === 'function' ? `<span class="pill ${subType(x) === 'major' ? 's-new' : 's-info'}">${subType(x) === 'major' ? 'تخصص' : 'ثقافي / عام'}</span>` : '—'}</td>
      <td data-label="مدة الامتحان" class="nowrap">${typeof subHours === 'function' ? fmtDuration(Math.round(subHours(x) * 60)) : '—'}</td>
      <td data-label="أستاذ المادة">${x.professorId ? esc(profName(x.professorId)) : '<span class="pill s-warn">بدون أستاذ</span>'}</td>
      <td data-label="السنة / الفصل">${esc(x.year || '—')}<br><small class="muted">${esc(x.term || '')}</small></td>
      <td data-label="الامتحانات">${ex.length ? `${num(ex.length)} امتحان${next ? `<br><small class="muted">القادم: ${esc(fmtDayShort(next.date))} ${esc(fmtTime(next.start))}</small>` : ''}` : '<span class="muted">—</span>'}</td>
      <td data-label=""><div class="row-actions"><button class="icon-btn sm" data-act="subjectForm" data-id="${esc(x.id)}" aria-label="تعديل">${ic('edit')}</button><button class="icon-btn sm" data-act="subjectDel" data-id="${esc(x.id)}" aria-label="حذف">${ic('trash')}</button></div></td></tr>`; }).join('')}
    </tbody></table></div></div>`).join('');
}
function subjectFormHTML(x, err = '') {
  const v = x || { id: '', name: '', code: '', grade: ui.subGrade !== 'all' ? ui.subGrade : '', year: adm.settings.academicYear || '2026/2027', term: TERMS[0], professorId: '' };
  const grades = [...new Set([...subjects().map(s => s.grade), ...adm.sessions.map(s => s.grade)].filter(Boolean))];
  const years = [...new Set([v.year, ...subjects().map(s => s.year)].filter(Boolean))];
  const used = x ? examsOf(x).length : 0;
  return `<h2>${x ? 'تعديل مادة' : 'إضافة مادة'}</h2>${err ? `<div class="order-note" style="margin-top:10px">${esc(err)}</div>` : ''}
  <form class="stack-form" data-form="subject" data-id="${esc(v.id)}" style="margin-top:14px">
    <div class="form-grid">
      <label class="field wide"><span>اسم المادة</span><input name="name" value="${esc(v.name)}" required maxlength="200" placeholder="مثال: نظم التحكم الآلي"></label>
      <label class="field"><span>كود المادة (اختياري)</span><input name="code" value="${esc(v.code || '')}" maxlength="40" dir="ltr" placeholder="EE-301"></label>
      <label class="field"><span>أستاذ المادة</span><select name="professorId"><option value="">— بدون —</option>${doctorsFirst().map(p => `<option value="${esc(p.id)}" ${p.id === v.professorId ? 'selected' : ''}>${esc(p.name)}${p.category === 'doctor' ? '' : ' (' + esc(p.title) + ')'}</option>`).join('')}</select><small>لو الأستاذ مش موجود أضفه من «أعضاء الهيئة».</small></label>
      ${gradePickerHTML(v.grade || '')}
      <label class="field"><span>السنة الدراسية</span><input name="year" value="${esc(v.year || '')}" list="sub-years" maxlength="40" dir="ltr" placeholder="2026/2027"></label>
      <label class="field"><span>الفصل الدراسي</span><select name="term">${TERMS.map(t => `<option ${t === v.term ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    </div>
    ${used ? `<label class="check-line"><input type="checkbox" name="syncExams" checked> تحديث ${num(used)} امتحان مرتبط بالمادة (الاسم والفرقة والأستاذ)</label>` : ''}
    <datalist id="sub-grades">${grades.sort(gradeCmp).map(g => `<option value="${esc(g)}">`).join('')}</datalist><datalist id="sub-years">${years.map(g => `<option value="${esc(g)}">`).join('')}</datalist>
    <button class="btn block">${ic('check')} حفظ المادة</button></form>`;
}

Object.assign(A, {
  subjectForm: el => openDialog(subjectFormHTML(el.dataset.id ? subjects().find(x => x.id === el.dataset.id) : null), { label: 'مادة' }),
  subjectDel: async el => {
    const x = subjects().find(s => s.id === el.dataset.id); if (!x) return;
    const ex = examsOf(x).length;
    if (!await ask(`حذف مادة «${x.name}»؟${ex ? ` الامتحانات (${num(ex)}) ستبقى كما هي.` : ''}`, 'حذف')) return;
    adm.subjects = subjects().filter(s => s.id !== x.id);
    adm.sessions.forEach(s => { if (s.subjectId === x.id) delete s.subjectId; });
    if (await save(`تم حذف مادة ${x.name}.`)) refreshAdmin();
  },
  subjectsFromExams: async () => {
    let created = 0, linked = 0;
    for (const s of adm.sessions) {
      if (s.subjectId && subjects().some(x => x.id === s.subjectId)) continue;
      let x = subjects().find(y => y.name === s.subject && (y.grade || '') === (s.grade || ''));
      if (!x) { x = { id: uid('sub'), name: s.subject, code: '', grade: s.grade || '', year: adm.settings.academicYear || '2026/2027', term: TERMS[0], professorId: s.professorId || '' }; subjects().push(x); created++; }
      else if (!x.professorId && s.professorId) x.professorId = s.professorId;
      s.subjectId = x.id; linked++;
    }
    if (await save(`تم: ${num(created)} مادة جديدة، وربط ${num(linked)} امتحان.`, 'استخراج المواد من الامتحانات')) refreshAdmin();
  },
  subjectsCsv: () => download('المواد.csv', '﻿' + csv([['المادة', 'الكود', 'الفرقة', 'السنة الدراسية', 'الفصل', 'أستاذ المادة', 'عدد الامتحانات'], ...subjects().map(x => [x.name, x.code, x.grade, x.year, x.term, profName(x.professorId), examsOf(x).length])]))
});
Object.assign(F, {
  subject: async form => {
    const d = Object.fromEntries(new FormData(form));
    const v = { id: form.dataset.id || uid('sub'), name: String(d.name || '').trim(), code: String(d.code || '').trim(), grade: String(d.grade || '').trim(), year: String(d.year || '').trim(), term: d.term || '', professorId: d.professorId || '' };
    if (d.type) v.type = d.type === 'general' ? 'general' : 'major';
    if (d.hours) v.hours = Math.max(0.5, Math.min(6, Number(d.hours) || 2));
    if (!v.name) { patch(dialogBody(), subjectFormHTML(form.dataset.id ? v : null, 'اسم المادة مطلوب.')); return; }
    if (subjects().some(x => x.id !== v.id && x.name === v.name && (x.grade || '') === v.grade)) { patch(dialogBody(), subjectFormHTML(form.dataset.id ? v : null, 'المادة دي موجودة بالفعل لنفس الفرقة.')); return; }
    const i = subjects().findIndex(x => x.id === v.id);
    const old = i >= 0 ? { ...subjects()[i] } : null;
    if (i >= 0) subjects()[i] = v; else subjects().push(v);
    let changedExams = 0;
    if (old && d.syncExams) adm.sessions.forEach(s => { if (s.subjectId === v.id || (!s.subjectId && s.subject === old.name && (s.grade || '') === (old.grade || ''))) { s.subjectId = v.id; s.subject = v.name; s.grade = v.grade; s.professorId = v.professorId; changedExams++; } });
    if (await save(old ? `تم تعديل المادة${changedExams ? ` وتحديث ${num(changedExams)} امتحان` : ''}.` : 'تمت إضافة المادة.')) {
      closeDialog(); refreshAdmin();
      if (changedExams && old && old.professorId !== v.professorId) await reconcile('تغيير أستاذ المادة');
    }
  }
});
Object.assign(C, {
  subGrade: el => { ui.subGrade = el.value; patch($('#subjects-list'), subjectsList()); },
  // Exam form: choosing a subject fills its name, grade and professor.
  pickSubject: el => {
    const x = subjects().find(s => s.id === el.value); const f = el.closest('form'); if (!f) return;
    f.subjectId.value = x ? x.id : '';
    if (x) { f.subject.value = x.name; setGradePick(f, x.grade || ''); f.professorId.value = x.professorId || ''; }
  }
});
Object.assign(I, { subSearch: el => { ui.subTerm = el.value; patch($('#subjects-list'), subjectsList()); } });

const _adminContent2 = adminContent;
// eslint-disable-next-line no-func-assign
adminContent = () => ui.tab === 'subjects' ? subjectsTab() : _adminContent2();

// ---------- Import subjects from Excel / CSV (Arabic or English headers) ----------
const SUB_COLS = [
  ['name', 'اسم المادة', /^(اسم ?المادة|المادة|المقرر|اسم المقرر|subject|course|course name|name)$/],
  ['code', 'الكود', /^(الكود|كود|كود المادة|رمز|رمز المادة|code|course code)$/],
  ['grade', 'الفرقة', /^(الفرقة|الفرقه|الفرقة \/ الشعبة|الشعبة|المستوى|grade|level|class|year level)$/],
  ['dept', 'القسم', /^(القسم|التخصص|department|dept|program)$/],
  ['professor', 'أستاذ المادة', /^(استاذ المادة|الاستاذ|الدكتور|المحاضر|عضو هيئة التدريس|القائم بالتدريس|professor|instructor|lecturer|doctor|teacher)$/],
  ['type', 'النوع', /^(النوع|نوع المادة|تخصص\/ثقافي|type|category)$/],
  ['hours', 'المدة (ساعات)', /^(المدة|مدة الامتحان|الساعات|عدد الساعات|hours|duration)$/],
  ['year', 'السنة الدراسية', /^(السنة الدراسية|العام الدراسي|العام الجامعي|academic year|year)$/],
  ['term', 'الفصل', /^(الفصل|الفصل الدراسي|الترم|term|semester)$/]
];
function subDetect(rows) {
  let best = { hr: 0, map: {}, score: -1 };
  rows.slice(0, 10).forEach((r, hr) => {
    const map = {}; let score = 0;
    r.forEach((c, i) => { const h = norm(c).replace(/[:*]/g, '').trim(); const col = SUB_COLS.find(([k, , rx]) => map[k] === undefined && new RegExp(norm(rx.source)).test(h)); if (col) { map[col[0]] = i; score++; } });
    if (score > best.score) best = { hr, map, score };
  });
  return best;
}
function subRowsFrom(I) {
  const profBy = new Map(adm.staff.map(p => [norm(p.name).replace(/^(د|ا\.?د|د\.)\s*/, ''), p]));
  const findProf = n => { const k = norm(n).replace(/^(د|ا\.?د|د\.)\s*\.?\s*/, ''); return k ? (profBy.get(k) || adm.staff.find(p => norm(p.name).includes(k))) : null; };
  const get = (r, k) => I.map[k] === undefined ? '' : String(r[I.map[k]] ?? '').trim();
  return I.sheets[I.si].rows.slice(I.hr + 1).filter(r => get(r, 'name')).map(r => {
    const dept = get(r, 'dept'); let grade = get(r, 'grade'); if (dept && grade && !grade.includes(dept)) grade = `${grade} ${dept}`; else if (!grade) grade = dept;
    const t = norm(get(r, 'type')); const type = /ثقاف|عام|general|elective|اختياري/.test(t) ? 'general' : /تخصص|major|core|اساسي/.test(t) ? 'major' : '';
    const h = parseFloat(get(r, 'hours').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    const profName = get(r, 'professor'); const prof = profName ? findProf(profName) : null;
    const existing = subjects().find(x => norm(x.name) === norm(get(r, 'name')) && norm(x.grade || '') === norm(grade));
    return { name: get(r, 'name'), code: get(r, 'code'), grade, year: get(r, 'year') || adm.settings.academicYear || '2026/2027', term: get(r, 'term') || TERMS[0], type, hours: h > 0 ? Math.min(6, h) : 0, profName, prof, existing };
  });
}
function subImportHTML(err = '') {
  const I = ui.subImp;
  const head = `<h2>استيراد المواد من Excel</h2><p class="muted" style="margin:4px 0 14px">ملف .xlsx أو .csv. أول صف فيه عناوين الأعمدة بالعربي أو الإنجليزي: اسم المادة، الكود، الفرقة، القسم، أستاذ المادة، النوع (تخصص / ثقافي)، المدة، السنة الدراسية، الفصل. المطلوب «اسم المادة» بس.</p>${err ? `<div class="order-note">${esc(err)}</div>` : ''}`;
  if (!I) return `${head}<label class="drop-zone"><input type="file" accept=".xlsx,.csv" data-change="subFile">${ic('upload')}<b>اختار ملف المواد</b><small>أو اسحبه هنا</small></label><button type="button" class="btn outline sm" data-act="subTemplate" style="margin-top:12px">${ic('download')} تنزيل نموذج فارغ</button>`;
  const rows = subRowsFrom(I);
  const fresh = rows.filter(r => !r.existing).length, upd = rows.length - fresh, noProf = rows.filter(r => r.profName && !r.prof).length;
  return `${head}<div class="form-grid">${I.sheets.length > 1 ? `<label class="field"><span>الشيت</span><select data-change="subSheet">${I.sheets.map((s, i) => `<option value="${i}" ${i === I.si ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>` : ''}</div>
    <div class="map-grid">${SUB_COLS.map(([k, l]) => `<label class="field"><span>${l}${k === 'name' ? ' *' : ''}</span><select data-change="subMap" data-field="${k}"><option value="">— غير موجود —</option>${(I.sheets[I.si].rows[I.hr] || []).map((c, i) => `<option value="${i}" ${I.map[k] === i ? 'selected' : ''}>${esc(c || 'عمود ' + (i + 1))}</option>`).join('')}</select></label>`).join('')}</div>
    <div class="stats compact">${stat('مواد في الملف', num(rows.length))}${stat('جديدة', num(fresh))}${stat('موجودة (هتتحدث)', num(upd))}${stat('أستاذ مش موجود', num(noProf), noProf > 0)}</div>
    ${noProf ? `<label class="check-line"><input type="checkbox" id="sub-addprof" checked> إضافة الأساتذة غير الموجودين لأعضاء الهيئة (فئة «عضو هيئة تدريس» بكود دخول جديد)</label>` : ''}
    <div class="table-wrap" style="max-height:300px;overflow:auto"><table class="stack-table"><thead><tr><th>المادة</th><th>الفرقة</th><th>الأستاذ</th><th>النوع</th><th>المدة</th><th></th></tr></thead><tbody>${rows.slice(0, 40).map(r => `<tr><td data-label="المادة"><b>${esc(r.name)}</b>${r.code ? ` <span class="code-chip" dir="ltr">${esc(r.code)}</span>` : ''}</td><td data-label="الفرقة">${esc(r.grade || '—')}</td><td data-label="الأستاذ">${r.prof ? esc(r.prof.name) : r.profName ? `<span class="pill s-warn">${esc(r.profName)} (جديد)</span>` : '—'}</td><td data-label="النوع">${r.type === 'general' ? 'ثقافي / عام' : r.type === 'major' ? 'تخصص' : '<span class="muted">تلقائي</span>'}</td><td data-label="المدة">${r.hours ? num(r.hours) + ' س' : '—'}</td><td data-label="">${r.existing ? '<span class="pill">تحديث</span>' : '<span class="pill s-ok">جديدة</span>'}</td></tr>`).join('')}</tbody></table></div>
    ${rows.length > 40 ? `<p class="muted">… و${num(rows.length - 40)} مادة أخرى</p>` : ''}
    <div class="row-actions" style="margin-top:14px"><button type="button" class="btn" data-act="subImportGo" ${I.map.name === undefined || !rows.length ? 'disabled' : ''}>${ic('check')} استيراد ${num(rows.length)} مادة</button><button type="button" class="btn outline" data-act="subImportReset">ملف آخر</button></div>`;
}
Object.assign(A, {
  subImport: () => { ui.subImp = null; openDialog(subImportHTML(), { wide: true, label: 'استيراد المواد' }); },
  subImportReset: () => { ui.subImp = null; patch(dialogBody(), subImportHTML()); },
  subTemplate: () => download('نموذج-المواد.csv', '﻿' + csv([SUB_COLS.map(c => c[1]), ['نظم التحكم الآلي', 'EE-301', 'الثالثة', 'كهرباء', 'د. أحمد محمد', 'تخصص', '2', adm.settings.academicYear || '2026/2027', TERMS[0]], ['لغة إنجليزية', 'GEN-101', 'الأولى', 'كهرباء', 'د. منى علي', 'ثقافي', '1', adm.settings.academicYear || '2026/2027', TERMS[0]]])),
  subImportGo: async () => {
    const rows = subRowsFrom(ui.subImp); const addProf = $('#sub-addprof')?.checked;
    let created = 0, updated = 0, profs = 0; const newProf = new Map();
    for (const r of rows) {
      let prof = r.prof;
      if (!prof && r.profName && addProf) {
        prof = newProf.get(norm(r.profName));
        if (!prof) { prof = { id: uid('s'), name: r.profName, title: 'دكتور', category: 'doctor', dept: '', phone: '', code: genCode(), canProctor: false, canHead: false, canReserve: false, factor: 1, active: true }; adm.staff.push(prof); newProf.set(norm(r.profName), prof); profs++; }
      }
      const data = { name: r.name, code: r.code, grade: r.grade, year: r.year, term: r.term, professorId: prof?.id || r.existing?.professorId || '' };
      if (r.type) data.type = r.type; if (r.hours) data.hours = r.hours;
      if (r.existing) { Object.assign(r.existing, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== ''))); updated++; }
      else { subjects().push({ id: uid('sub'), ...data }); created++; }
    }
    if (await save(`تم الاستيراد: ${num(created)} مادة جديدة، ${num(updated)} تحديث${profs ? `، ${num(profs)} أستاذ جديد` : ''}.`, 'استيراد المواد من Excel')) { ui.subImp = null; closeDialog(); refreshAdmin(); }
  }
});
Object.assign(C, {
  subFile: async el => {
    const file = el.files?.[0]; if (!file) return;
    try {
      const sheets = (await SheetReader.readSheetFile(file)).filter(x => x.rows.some(r => r.some(Boolean)));
      if (!sheets.length) throw new Error('empty');
      const d = subDetect(sheets[0].rows); ui.subImp = { sheets, si: 0, hr: d.hr, map: d.map };
      patch(dialogBody(), subImportHTML(d.map.name === undefined ? 'مالقيتش عمود «اسم المادة» — اختاره من القوائم.' : ''));
    } catch (e) { patch(dialogBody(), subImportHTML(e.message === 'xls' ? 'صيغة .xls القديمة غير مدعومة — احفظ الملف .xlsx.' : 'تعذّر قراءة الملف. تأكد إنه .xlsx أو .csv.')); }
  },
  subSheet: el => { const I = ui.subImp; I.si = Number(el.value); const d = subDetect(I.sheets[I.si].rows); I.hr = d.hr; I.map = d.map; patch(dialogBody(), subImportHTML()); },
  subMap: el => { ui.subImp.map[el.dataset.field] = el.value === '' ? undefined : Number(el.value); patch(dialogBody(), subImportHTML()); }
});

// ---------- Grade picker: «الفرقة» + «الشعبة / القسم» as two dropdowns (stored together as one grade text) ----------
const LEVELS = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة'];
const gLevel = g => String(g || '').trim().split(/\s+/)[0] || '';
const gDept = g => String(g || '').trim().split(/\s+/).slice(1).join(' ');
function allGrades() { return [...new Set([...subjects().map(x => x.grade), ...adm.sessions.map(x => x.grade)].filter(Boolean))]; }
function gradePickerHTML(value) {
  const all = allGrades();
  const levels = [...new Set([...LEVELS, ...all.map(gLevel)].filter(Boolean))];
  const depts = [...new Set(all.map(gDept).filter(Boolean))].sort(deptCmp);
  const lv = gLevel(value), dp = gDept(value);
  if (lv && !levels.includes(lv)) levels.push(lv);
  if (dp && !depts.includes(dp)) depts.push(dp);
  return `<div class="grade-pick" data-grade-pick><input type="hidden" name="grade" value="${esc(value)}">
    <label class="field"><span>الفرقة</span><select data-change="gradePart"><option value="">— اختر الفرقة —</option>${levels.map(l => `<option ${l === lv ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    <label class="field"><span>الشعبة / القسم</span><select data-change="gradePart"><option value="">بدون شعبة</option>${depts.map(d => `<option ${d === dp ? 'selected' : ''}>${esc(d)}</option>`).join('')}<option value="__new">+ شعبة جديدة…</option></select><input class="input grade-new" placeholder="اكتب اسم الشعبة" maxlength="80" hidden data-input="gradeNew"></label></div>`;
}
function gradeCompose(box) {
  const [lv, dp] = box.querySelectorAll('select'); const nw = box.querySelector('.grade-new');
  nw.hidden = dp.value !== '__new';
  const dept = dp.value === '__new' ? nw.value.trim() : dp.value;
  box.querySelector('input[name=grade]').value = [lv.value, dept].filter(Boolean).join(' ');
}
function setGradePick(form, value) {
  const box = form.querySelector('[data-grade-pick]'); if (!box) { if (form.grade) form.grade.value = value; return; }
  const [lv, dp] = box.querySelectorAll('select'); const l = gLevel(value), d = gDept(value);
  if (l && ![...lv.options].some(o => o.value === l)) lv.add(new Option(l, l), 1);
  if (d && ![...dp.options].some(o => o.value === d)) dp.add(new Option(d, d), dp.options.length - 1);
  lv.value = l; dp.value = d; gradeCompose(box);
}
Object.assign(C, { gradePart: el => { const box = el.closest('[data-grade-pick]'); gradeCompose(box); if (el.value === '__new') box.querySelector('.grade-new').focus(); } });
Object.assign(I, { gradeNew: el => gradeCompose(el.closest('[data-grade-pick]')) });
