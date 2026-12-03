'use strict';
/* Minimal .xlsx / .csv reader for the browser (no libraries, CSP-safe).
   .xlsx is a zip of XML parts: we read the central directory, inflate with DecompressionStream,
   and parse sharedStrings + each worksheet with DOMParser. Returns [{ name, rows: string[][] }]. */
(function (root) {
  const td = new TextDecoder('utf-8');
  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function unzip(buf) {
    const dv = new DataView(buf); const u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('notzip');
    const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
    const files = new Map();
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nameLen));
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      files.set(name, { method, data: u8.subarray(start, start + size) });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return async name => {
      const f = files.get(name) || files.get(name.replace(/^\//, ''));
      if (!f) return null;
      return td.decode(f.method === 0 ? f.data : await inflate(f.data));
    };
  }
  const xml = t => new DOMParser().parseFromString(t, 'application/xml');
  const els = (node, local) => [...node.getElementsByTagName('*')].filter(e => e.localName === local);
  const colIndex = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  function numText(v) {
    if (!/^-?\d+(\.\d+)?(E[+-]?\d+)?$/i.test(v)) return v;
    const n = Number(v);
    return Number.isInteger(n) ? BigInt(Math.round(n)).toString() : String(n);
  }
  async function readXlsx(buf) {
    const get = await unzip(buf);
    const shared = [];
    const ss = await get('xl/sharedStrings.xml');
    if (ss) for (const si of els(xml(ss), 'si')) shared.push(els(si, 't').map(t => t.textContent).join(''));
    const wb = xml(await get('xl/workbook.xml') || '<x/>');
    const rels = xml(await get('xl/_rels/workbook.xml.rels') || '<x/>');
    const target = new Map(els(rels, 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
    const sheets = [];
    for (const sh of els(wb, 'sheet')) {
      const rid = sh.getAttribute('r:id') || [...sh.attributes].find(a => a.localName === 'id')?.value;
      let t = target.get(rid) || ''; t = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
      const text = await get(t); if (!text) continue;
      const rows = [];
      for (const row of els(xml(text), 'row')) {
        const r = (Number(row.getAttribute('r')) || rows.length + 1) - 1;
        const out = [];
        for (const c of els(row, 'c')) {
          const ref = c.getAttribute('r'); const type = c.getAttribute('t');
          const i = ref ? colIndex(ref) : out.length;
          let v = '';
          if (type === 'inlineStr') v = els(c, 't').map(x => x.textContent).join('');
          else { const ve = els(c, 'v')[0]; v = ve ? ve.textContent : ''; if (type === 's') v = shared[Number(v)] ?? ''; else if (type !== 'str' && type !== 'b') v = numText(v); }
          out[i] = String(v).replace(/\s+/g, ' ').trim();
        }
        rows[r] = Array.from(out, x => x ?? '');
      }
      sheets.push({ name: sh.getAttribute('name') || 'Sheet', rows: Array.from(rows, x => x || []) });
    }
    return sheets;
  }
  function readCsv(text) {
    const rows = []; let row = [], cell = '', q = false;
    const delim = (text.split('\n')[0].match(/\t/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? '\t' : ',';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cell.trim()); cell = ''; }
      else if (ch === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
      else if (ch !== '\r') cell += ch;
    }
    if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
    return [{ name: 'CSV', rows }];
  }
  async function readSheetFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.csv') || name.endsWith('.txt')) return readCsv((await file.text()).replace(/^﻿/, ''));
    if (name.endsWith('.xls')) throw new Error('xls');
    if (typeof DecompressionStream === 'undefined') throw new Error('browser');
    return readXlsx(await file.arrayBuffer());
  }
  root.SheetReader = { readSheetFile, readCsv };
})(globalThis);
