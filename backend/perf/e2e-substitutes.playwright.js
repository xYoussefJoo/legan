async page => {
  // Browser check for smart substitutes (approve → preview → confirm, cancel, «إيجاد بدلاء», portal badge).
  // Run ONLY against a scratch database — it moves exams and creates accounts/requests:
  //   cd backend/Legan.Api && ConnectionStrings__Legan="Data Source=<scratch>/e2e.db" dotnet run --urls http://localhost:5190
  //   playwright-cli open http://localhost:5190/ && playwright-cli run-code --filename=backend/perf/e2e-substitutes.playwright.js
  const B = 'http://localhost:5190';
  const DAY = '2026-12-09';                       // the seed's 2026-11-22 exams, moved into the future
  const api = async (path, method = 'GET', body) => {
    const r = await page.request.fetch(B + path, { method, data: body === undefined ? undefined : body, headers: body === undefined ? {} : { 'Content-Type': 'application/json' } });
    const t = await r.text();
    if (!r.ok()) throw new Error(`${method} ${path} → ${r.status()} ${t.slice(0, 200)}`);
    return t ? JSON.parse(t) : null;
  };
  const must = (ok, msg) => { if (!ok) throw new Error('FAILED: ' + msg); };
  const log = [];

  // ---- setup (demo DB only) ----
  if ((await api('/api/admin/needs-setup')).needed) await api('/api/admin/setup', 'POST', { username: 'dean', name: 'العميد', password: 'demo-pass-123' });
  await api('/api/admin/login', 'POST', { username: 'dean', password: 'demo-pass-123' });
  let st = await api('/api/admin/state');
  if (!st.sessions.some(s => s.date === DAY)) { st.sessions.forEach(s => { if (s.date === '2026-11-22') s.date = DAY; }); await api('/api/admin/state', 'PUT', st); st = await api('/api/admin/state'); }
  const code = id => st.staff.find(p => p.id === id).code;
  const onDay = id => st.assignments.filter(a => a.staffId === id && st.sessions.find(s => s.id === a.sessionId)?.date === DAY).length;

  // ---- 1. approve → preview dialog → confirm ----
  const r1 = await api('/api/public/requests', 'POST', { code: code('s24'), kind: 'leave', dateFrom: DAY, reason: 'اختبار البدلاء' });
  await page.goto(B + '/#admin/requests'); await page.reload();
  await page.waitForSelector(`[data-act=approve][data-id="${r1.id}"]`, { timeout: 15000 });
  await page.click(`[data-act=approve][data-id="${r1.id}"]`);
  await page.waitForSelector('.subs-dialog', { timeout: 10000 });
  const rows = await page.$$eval('.subs-row', els => els.length);
  must(rows === onDay('s24'), `dialog rows ${rows} ≠ seats ${onDay('s24')}`);
  must((await page.textContent('.subs-dialog')).includes('لا تغيير على أي عضو آخر'), 'summary line missing');
  must(await page.$$eval('.subs-tier', els => els.length) > 0, 'tier labels missing');
  await page.click('[data-act=subsApply]');
  await page.waitForFunction(() => !document.querySelector('.subs-dialog'), null, { timeout: 10000 });
  let after = await api('/api/admin/state');
  must(after.requests.find(r => r.id === r1.id).status === 'approved', 'request not approved');
  must(!after.assignments.some(a => a.staffId === 's24' && after.sessions.find(s => s.id === a.sessionId)?.date === DAY), 'excused still assigned');
  const subs = after.assignments.filter(a => a.source === 'substitute' && a.substituteFor === 's24');
  must(subs.length > 0, 'no substitutes saved');
  const audit = (await api('/api/admin/audit')).items;
  must(audit[0].kind === 'assign' && audit[1].kind === 'request', 'audit entries ' + audit.slice(0, 2).map(x => x.kind));
  log.push(`approve: ${rows} seats, ${subs.length} substitutes, audit ok`);

  // ---- 2. cancel → nothing changes ----
  const r2 = await api('/api/public/requests', 'POST', { code: code('s37'), kind: 'leave', dateFrom: DAY, reason: 'إلغاء' });
  const revBefore = (await api('/api/admin/state')).rev;
  await page.reload(); await page.waitForSelector(`[data-act=approve][data-id="${r2.id}"]`, { timeout: 15000 });
  await page.click(`[data-act=approve][data-id="${r2.id}"]`);
  await page.waitForSelector('.subs-dialog', { timeout: 10000 });
  await page.click('.subs-dialog [data-act=close]');
  await page.waitForFunction(() => !document.querySelector('.subs-dialog'), null, { timeout: 10000 });
  after = await api('/api/admin/state');
  must(after.rev === revBefore && after.requests.find(r => r.id === r2.id).status === 'pending', 'cancel changed something');
  log.push('cancel: nothing changed');

  // ---- 3. emergency already approved → "إيجاد بدلاء" ----
  const other = after.assignments.find(a => !['s24', 's37'].includes(a.staffId) && a.source !== 'substitute' && after.sessions.find(s => s.id === a.sessionId)?.date === DAY).staffId;
  const em = await api('/api/admin/requests', 'POST', { staffId: other, kind: 'emergency', dateFrom: DAY, reason: 'حادث' });
  await page.reload(); await page.waitForSelector('[data-act=reqFilter][data-id=approved]', { timeout: 15000 }); await page.click('[data-act=reqFilter][data-id=approved]');
  await page.waitForSelector(`[data-act=findSubs][data-id="${em.id}"]`, { timeout: 15000 });
  await page.click(`[data-act=findSubs][data-id="${em.id}"]`);
  await page.waitForSelector('.subs-dialog', { timeout: 10000 });
  await page.click('[data-act=subsApply]');
  await page.waitForFunction(() => !document.querySelector('.subs-dialog'), null, { timeout: 10000 });
  after = await api('/api/admin/state');
  must(!after.assignments.some(a => a.staffId === other && after.sessions.find(s => s.id === a.sessionId)?.date === DAY), 'emergency seats not replaced');
  await page.reload(); await page.waitForSelector('[data-act=reqFilter][data-id=approved]', { timeout: 15000 }); await page.click('[data-act=reqFilter][data-id=approved]');
  await page.waitForSelector(`#req-list [data-act=reopen][data-id="${em.id}"]`, { timeout: 15000 });   // the card is visible…
  must(!(await page.$(`[data-act=findSubs][data-id="${em.id}"]`)), 'find-substitutes button still shown after replacing');
  log.push('emergency: find-substitutes ok');

  // ---- 4. portal: badge + highlight on first visit only ----
  const subCode = code(subs[0].staffId);
  await page.goto(B + '/#portal?c=' + subCode); await page.waitForSelector('.my-table', { timeout: 15000 });
  must(await page.$$eval('.my-table .pill.sub', els => els.length) > 0, 'بديل badge missing');
  must(await page.$$eval('.my-table tr.is-new', els => els.length) > 0, 'new highlight missing');
  must(!!(await page.$('.subs-notice')), 'notice missing');
  await page.reload(); await page.waitForSelector('.my-table', { timeout: 15000 });
  must(await page.$$eval('.my-table tr.is-new', els => els.length) === 0, 'highlight still shown on second visit');
  must(await page.$$eval('.my-table .pill.sub', els => els.length) > 0, 'badge gone on second visit');
  log.push('portal: badge + first-visit highlight ok');
  return 'ALL OK — ' + log.join(' | ');
}
