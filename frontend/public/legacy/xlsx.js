/* Real .xlsx export (no library): styled, right-to-left, frozen headers, merged titles, several sheets.
   A tiny writer — workbook parts as XML, packed in a stored (uncompressed) zip. */
const XL = (() => {
  const enc = new TextEncoder();
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {                        // [{ name, data: string }]
    const parts = [], central = []; let off = 0;
    const u16 = v => [v & 255, (v >>> 8) & 255], u32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.data), crc = crc32(data);
      const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)]);
      parts.push(local, name, data);
      central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), name);
      off += local.length + name.length + data.length;
    }
    const cdSize = central.reduce((n, p) => n + p.length, 0);
    const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(off), ...u16(0)]);
    return new Blob([...parts, ...central, end], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const x = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u200e\u200f\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const col = n => { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  // Style ids (cellXfs order below)
  const S = { def: 0, title: 1, sub: 2, head: 3, cell: 4, alt: 5, day: 6, num: 7, major: 8, general: 9, gradeCol: 10, bad: 11, numAlt: 12, bold: 13, center: 14 };
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="9"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="16"/><color rgb="FF03309A"/><name val="Arial"/></font><font><sz val="10"/><color rgb="FF5B6575"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FF7A5A12"/><name val="Arial"/></font><font><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><sz val="10"/><color rgb="FF0B4F4E"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FF021D61"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFD7191F"/><name val="Arial"/></font></fonts>
<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF03309A"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF4F7FC"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF8F1E1"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6F4F2"/></patternFill></fill></fills>
<borders count="2"><border/><border><left style="thin"><color rgb="FFD5DCE8"/></left><right style="thin"><color rgb="FFD5DCE8"/></right><top style="thin"><color rgb="FFD5DCE8"/></top><bottom style="thin"><color rgb="FFD5DCE8"/></bottom></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="15">
<xf fontId="0" fillId="0" borderId="0"/>
<xf fontId="1" fillId="0" borderId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
<xf fontId="2" fillId="0" borderId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
<xf fontId="3" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf fontId="0" fillId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf fontId="0" fillId="3" borderId="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf fontId="4" fillId="4" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
<xf fontId="0" fillId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf fontId="5" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top" wrapText="1" readingOrder="2"/></xf>
<xf fontId="6" fillId="5" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top" wrapText="1" readingOrder="2"/></xf>
<xf fontId="7" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf fontId="8" fillId="0" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf fontId="0" fillId="3" borderId="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf fontId="7" fillId="0" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf fontId="0" fillId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
  /* sheet = { name, cols:[widths], rows:[{ h, cells:[{ v, s, span }] }], freeze:{ row, col }, merges:[] }
     a cell { v, s, span } spans `span` columns (merged). */
  function sheetXML(sh) {
    const merges = [];
    const rowsXml = sh.rows.map((r, ri) => {
      let ci = 0; const cells = [];
      for (const c of r.cells) {
        if (c == null) { ci++; continue; }
        const ref = col(ci) + (ri + 1);
        const isNum = typeof c.v === 'number';
        cells.push(c.v === '' || c.v == null ? `<c r="${ref}" s="${c.s ?? 0}"/>` : isNum ? `<c r="${ref}" s="${c.s ?? 0}"><v>${c.v}</v></c>` : `<c r="${ref}" s="${c.s ?? 0}" t="inlineStr"><is><t xml:space="preserve">${x(c.v)}</t></is></c>`);
        const span = c.span || 1;
        if (span > 1) { for (let k = 1; k < span; k++) cells.push(`<c r="${col(ci + k)}${ri + 1}" s="${c.s ?? 0}"/>`); merges.push(`${ref}:${col(ci + span - 1)}${ri + 1}`); }
        ci += span;
      }
      return `<row r="${ri + 1}"${r.h ? ` ht="${r.h}" customHeight="1"` : ''}>${cells.join('')}</row>`;
    }).join('');
    const fr = sh.freeze; const pane = fr ? `<pane ${fr.col ? `xSplit="${fr.col}" ` : ''}${fr.row ? `ySplit="${fr.row}" ` : ''}topLeftCell="${col(fr.col || 0)}${(fr.row || 0) + 1}" activePane="${fr.row && fr.col ? 'bottomRight' : fr.row ? 'bottomLeft' : 'topRight'}" state="frozen"/>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView rightToLeft="1" workbookViewId="0" zoomScale="100">${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="20"/>
<cols>${(sh.cols || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${rowsXml}</sheetData>
${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
  }
  function book(sheets) {
    const files = [
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
      { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: styles },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXML(s) }))
    ];
    return zip(files);
  }
  function save(name, sheets) { const a = document.createElement('a'); a.href = URL.createObjectURL(book(sheets)); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  return { book, save, S, col };
})();

/* ---------- The workbook for the exam schedule ---------- */
function xlTitleRows(title, span) {
  const site = (pub.settings && pub.settings.site) || {};
  return [
    { h: 30, cells: [{ v: title, s: XL.S.title, span }] },
    { h: 20, cells: [{ v: `${site.brand || 'جامعة أسيوط التكنولوجية الدولية'} — ${adm.settings.examRound || adm.settings.title || 'شؤون الامتحانات'} — اتطبع ${fmtDay(todayISO())}`, s: XL.S.sub, span }] },
    { h: 8, cells: [] }
  ];
}
const xlRole = { head: 'رئيس لجنة', proctor: 'مراقب', reserve: 'احتياطي' };
const xlName = id => { const n = staffName(id); return n === 'عضو محذوف' ? '' : n; };
function xlGroups(list) {                          // one exam split into a row per hall → one group
  const g = new Map();
  Sched.sortSessions(list).forEach(s => { const k = s.date + '|' + s.start + '|' + s.grade + '|' + norm(s.subject); g.set(k, [...(g.get(k) || []), s]); });
  return [...g.values()];
}
function xlMatrixSheet() {                         // grades × days
  const days = [...new Set(adm.sessions.map(s => s.date))].sort();
  const grades = [...new Set(adm.sessions.map(s => s.grade).filter(Boolean))].sort(gradeCmp);
  const span = days.length + 1;
  const rows = [...xlTitleRows('الجدول كامل — الفرق والأيام', span)];
  rows.push({ h: 34, cells: [{ v: 'الفرقة', s: XL.S.head }, ...days.map(d => ({ v: fmtDay(d), s: XL.S.head }))] });
  for (const g of grades) {
    let maxLines = 1;
    const cells = days.map(d => {
      const grp = xlGroups(adm.sessions.filter(s => s.grade === g && s.date === d));
      if (!grp.length) return { v: '', s: XL.S.cell };
      const txt = grp.map(ss => { const s = ss[0]; const rooms = [...new Set(ss.flatMap(x => (x.rooms || []).map(r => r.name)))].join('، '); const n = adm.assignments.filter(a => ss.some(x => x.id === a.sessionId) && a.role !== 'reserve').length; return `${s.subject}\n${fmtTime(s.start)} – ${fmtTime(s.end)}\n${rooms}${n ? ` — ${n} مراقب` : ''}`; }).join('\n\n');
      maxLines = Math.max(maxLines, txt.split('\n').length);
      const type = typeof subjectTypeOf === 'function' ? subjectTypeOf(grp[0][0]) : 'major';
      return { v: txt, s: type === 'general' ? XL.S.general : XL.S.major };
    });
    rows.push({ h: Math.max(48, maxLines * 15 + 8), cells: [{ v: g, s: XL.S.gradeCol }, ...cells] });
  }
  rows.push({ cells: [] }, { cells: [{ v: 'الأزرق = مادة تخصص، الأخضر الفاتح = مادة ثقافي / عام', s: XL.S.sub, span }] });
  return { name: 'الجدول كامل', cols: [18, ...days.map(() => 30)], rows, freeze: { row: 4, col: 1 } };
}
function xlSheetDetail() {                         // per day → exam → hall rows with names
  const cols = ['الوقت', 'الفرقة', 'المادة', 'أستاذ المادة', 'القاعة', 'الفصول', 'رئيس اللجنة', 'المراقبين', 'الاحتياطي'];
  const rows = [...xlTitleRows('كشف المراقبات التفصيلي', cols.length)];
  rows.push({ h: 28, cells: cols.map(v => ({ v, s: XL.S.head })) });
  const days = [...new Set(adm.sessions.map(s => s.date))].sort();
  let alt = false;
  for (const d of days) {
    const list = adm.sessions.filter(s => s.date === d);
    rows.push({ h: 24, cells: [{ v: `${fmtDay(d)} — ${num(xlGroups(list).length)} امتحان`, s: XL.S.day, span: cols.length }] });
    for (const ss of xlGroups(list)) {
      const s = ss[0]; const ids = new Set(ss.map(x => x.id));
      const asg = adm.assignments.filter(a => ids.has(a.sessionId));
      const heads = asg.filter(a => a.role === 'head').map(a => xlName(a.staffId)).join('\n');
      const res = asg.filter(a => a.role === 'reserve').map(a => xlName(a.staffId)).join('\n');
      const halls = ss.flatMap(x => (x.rooms || []).map(r => ({ r, sid: x.id })));
      const unf = ss.reduce((t, x) => t + (idx().unfilled.get(x.id) || 0), 0);
      (halls.length ? halls : [{ r: { name: s.place || '' }, sid: s.id }]).forEach((h, i) => {
        const pr = asg.filter(a => a.role === 'proctor' && a.room === h.r.name && a.sessionId === h.sid).sort((a, b) => (a.cls || 0) - (b.cls || 0)).map(a => `${a.cls ? `ف${a.cls}: ` : ''}${xlName(a.staffId)}`);
        const st = alt ? XL.S.alt : XL.S.cell;
        rows.push({ h: Math.max(22, Math.max(pr.length, i === 0 ? heads.split('\n').length : 1, i === 0 ? res.split('\n').length : 1) * 15 + 6), cells: [
          { v: i === 0 ? `${fmtTime(s.start)} – ${fmtTime(s.end)}` : '', s: st }, { v: i === 0 ? s.grade : '', s: st }, { v: i === 0 ? s.subject : '', s: i === 0 ? XL.S.bold : st },
          { v: i === 0 ? xlName(s.professorId) : '', s: st }, { v: h.r.name, s: st }, { v: (h.r.classes || []).join('، '), s: st },
          { v: i === 0 ? heads : '', s: st }, { v: pr.join('\n') + (i === 0 && unf ? `\n(${unf} مكان فاضي)` : ''), s: unf && i === 0 ? XL.S.bad : st }, { v: i === 0 ? res : '', s: st }] });
      });
      alt = !alt;
    }
  }
  return { name: 'كشف المراقبات', cols: [16, 16, 30, 20, 14, 12, 22, 40, 22], rows, freeze: { row: 4 } };
}
function xlMembersMatrix() {                       // the original sheet: members × exams
  const groups = xlGroups(adm.sessions);
  const people = adm.staff.filter(p => eligible(p) || adm.assignments.some(a => a.staffId === p.id));
  const span = groups.length + 4;
  const rows = [...xlTitleRows('مصفوفة المراقبات — الأعضاء والامتحانات', span)];
  const hd = (label, fn) => ({ h: label === 'المادة' ? 60 : 22, cells: [{ v: '', s: XL.S.head }, { v: label, s: XL.S.head }, { v: '', s: XL.S.head }, { v: '', s: XL.S.head }, ...groups.map(ss => ({ v: fn(ss[0]), s: XL.S.head }))] });
  rows.push(hd('اليوم', s => fmtDay(s.date).split('،')[0]), hd('التاريخ', s => fmtDayShort(s.date)), hd('الوقت', s => `${fmtTime(s.start)} – ${fmtTime(s.end)}`), hd('الفرقة', s => s.grade), hd('المادة', s => s.subject));
  rows.push({ h: 24, cells: [{ v: 'م', s: XL.S.head }, { v: 'الاسم', s: XL.S.head }, { v: 'الوظيفة', s: XL.S.head }, { v: 'الساعات', s: XL.S.head }, ...groups.map(() => ({ v: '', s: XL.S.head }))] });
  const L = idx().loads;
  people.forEach((p, i) => {
    const st = i % 2 ? XL.S.alt : XL.S.cell, ns = i % 2 ? XL.S.numAlt : XL.S.num;
    rows.push({ cells: [{ v: i + 1, s: ns }, { v: p.name, s: st }, { v: p.title || '', s: st }, { v: Math.round(((L.get(p.id)?.min) || 0) / 6) / 10, s: ns },
      ...groups.map(ss => { const a = adm.assignments.find(x => x.staffId === p.id && ss.some(s => s.id === x.sessionId)); return { v: !a ? '' : a.role === 'head' ? 'ر.ل.ف' : a.role === 'reserve' ? 'احتياطي' : `${a.room || ''}${a.cls ? ' ف' + a.cls : ''}`, s: ns }; })] });
  });
  return { name: 'مصفوفة الأعضاء', cols: [5, 26, 14, 9, ...groups.map(() => 12)], rows, freeze: { row: 9, col: 4 } };
}
function xlLoadsSheet() {
  const L = idx().loads;
  const people = adm.staff.filter(p => eligible(p) || adm.assignments.some(a => a.staffId === p.id)).map(p => ({ p, l: L.get(p.id) || { min: 0, count: 0, roles: {} } })).sort((a, b) => b.l.min - a.l.min || a.p.name.localeCompare(b.p.name, 'ar'));
  const avg = people.length ? people.reduce((t, x) => t + x.l.min, 0) / people.length : 0;
  const cols = ['م', 'الاسم', 'الوظيفة', 'عدد اللجان', 'الساعات', 'فرق عن المتوسط (ساعة)', 'رئيس لجنة', 'مراقب', 'احتياطي'];
  const rows = [...xlTitleRows('الأحمال — كل عضو', cols.length)];
  rows.push({ h: 28, cells: cols.map(v => ({ v, s: XL.S.head })) });
  people.forEach(({ p, l }, i) => { const st = i % 2 ? XL.S.alt : XL.S.cell, ns = i % 2 ? XL.S.numAlt : XL.S.num; rows.push({ cells: [{ v: i + 1, s: ns }, { v: p.name, s: st }, { v: p.title || '', s: st }, { v: l.count, s: ns }, { v: Math.round(l.min / 6) / 10, s: ns }, { v: Math.round((l.min - avg) / 6) / 10, s: ns }, { v: l.roles.head || 0, s: ns }, { v: l.roles.proctor || 0, s: ns }, { v: l.roles.reserve || 0, s: ns }] }); });
  rows.push({ cells: [] }, { cells: [{ v: `متوسط الساعات: ${Math.round(avg / 6) / 10} ساعة لكل عضو — ${people.length} عضو`, s: XL.S.sub, span: cols.length }] });
  return { name: 'الأحمال', cols: [5, 28, 16, 12, 10, 18, 12, 10, 10], rows, freeze: { row: 4 } };
}
function xlPersonSheet() {                         // each member: his duties day by day
  const days = [...new Set(adm.sessions.map(s => s.date))].sort();
  const people = adm.staff.filter(p => adm.assignments.some(a => a.staffId === p.id)).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const S = new Map(adm.sessions.map(s => [s.id, s]));
  const rows = [...xlTitleRows('جدول كل عضو', days.length + 2)];
  rows.push({ h: 30, cells: [{ v: 'الاسم', s: XL.S.head }, { v: 'الوظيفة', s: XL.S.head }, ...days.map(d => ({ v: fmtDay(d), s: XL.S.head }))] });
  people.forEach((p, i) => {
    const st = i % 2 ? XL.S.alt : XL.S.cell; let lines = 1;
    const cells = days.map(d => { const t = adm.assignments.filter(a => a.staffId === p.id && S.get(a.sessionId)?.date === d).map(a => ({ a, s: S.get(a.sessionId) })).sort((x, y) => toMin(x.s.start) - toMin(y.s.start)).map(({ a, s }) => `${fmtTime(s.start)} ${xlRole[a.role]}${a.room ? ' — ' + a.room : ''}`); lines = Math.max(lines, t.length); return { v: t.join('\n'), s: st }; });
    rows.push({ h: Math.max(22, lines * 15 + 6), cells: [{ v: p.name, s: i % 2 ? XL.S.gradeCol : XL.S.bold }, { v: p.title || '', s: st }, ...cells] });
  });
  return { name: 'جدول كل عضو', cols: [26, 14, ...days.map(() => 24)], rows, freeze: { row: 4, col: 2 } };
}
function exportScheduleXlsx() {
  XL.save(`جدول-المراقبات-${todayISO()}.xlsx`, [xlMatrixSheet(), xlSheetDetail(), xlPersonSheet(), xlMembersMatrix(), xlLoadsSheet()]);
  toast('اتحمّل ملف Excel فيه 5 شيتات: الجدول كامل، كشف المراقبات، جدول كل عضو، مصفوفة الأعضاء، الأحمال.', 'success');
}
Object.assign(A, {
  exportMatrix: () => exportScheduleXlsx(),
  exportLoads: () => XL.save(`الأحمال-${todayISO()}.xlsx`, [xlLoadsSheet()])
});
