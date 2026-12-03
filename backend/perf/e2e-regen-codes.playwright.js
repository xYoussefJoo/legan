async page => {
  // Browser check for «أكواد جديدة للجميع» (dean only): every member gets a new, unique 6-digit code; old codes stop working.
  // Run ONLY against a scratch database — it replaces every access code:
  //   cd backend/Legan.Api && ConnectionStrings__Legan="Data Source=<scratch>/codes.db" dotnet run --urls http://localhost:5190
  //   playwright-cli open http://localhost:5190/ && playwright-cli run-code --filename=backend/perf/e2e-regen-codes.playwright.js
  const B = 'http://localhost:5190';
  const api = async (path, method = 'GET', body) => {
    const r = await page.request.fetch(B + path, { method, data: body === undefined ? undefined : body, headers: body === undefined ? {} : { 'Content-Type': 'application/json' } });
    const t = await r.text();
    return { status: r.status(), body: t ? JSON.parse(t) : null };
  };
  const must = (ok, msg) => { if (!ok) throw new Error('FAILED: ' + msg); };
  const log = [];

  // ---- setup (demo DB only): a dean and a coordinator ----
  if ((await api('/api/admin/needs-setup')).body.needed) await api('/api/admin/setup', 'POST', { username: 'dean', name: 'العميد', password: 'demo-pass-123' });
  must((await api('/api/admin/login', 'POST', { username: 'dean', password: 'demo-pass-123' })).status === 200, 'dean login');
  const users = (await api('/api/admin/users')).body;
  if (!users.some(u => u.username === 'coord')) await api('/api/admin/users', 'POST', { username: 'coord', name: 'المسؤول', role: 'coordinator', password: 'coord-pass-123' });
  const before = (await api('/api/admin/state')).body;
  const oldCodes = new Map(before.staff.map(p => [p.id, p.code]));

  // ---- 1. cancel changes nothing ----
  await page.goto(B + '/#admin/codes'); await page.reload();
  await page.waitForSelector('[data-act=regenAllCodes]', { timeout: 15000 });
  await page.click('[data-act=regenAllCodes]');
  await page.waitForSelector('[data-act=askYes]', { timeout: 5000 });
  must((await page.textContent('dialog, .dialog, [role=dialog]'))?.includes(String(before.staff.length).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d])) ?? false, 'dialog does not name the member count');
  await page.click('[data-act=close]');
  must((await api('/api/admin/state')).body.staff.every(p => p.code === oldCodes.get(p.id)), 'cancel changed codes');
  log.push('cancel: nothing changed');

  // ---- 2. confirm: every code new, unique, 6 digits ----
  await page.click('[data-act=regenAllCodes]');
  await page.click('[data-act=askYes]');
  await page.waitForFunction(() => !document.querySelector('[data-act=askYes]'), null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  const after = (await api('/api/admin/state')).body;
  const codes = after.staff.map(p => p.code);
  must(after.staff.length === before.staff.length, 'member count changed');
  must(after.staff.every(p => p.code !== oldCodes.get(p.id)), 'some code was not replaced');
  must(codes.every(c => /^\d{6}$/.test(c)), 'a code is not 6 digits');
  must(new Set(codes).size === codes.length, 'duplicate codes');
  must(codes.every(c => ![...oldCodes.values()].includes(c)), 'an old code was reissued');
  must(after.rev === before.rev + 1, 'expected one save');
  log.push(`confirm: ${codes.length} new unique codes in one save`);

  // ---- 3. old codes are refused, new ones work (member portal) ----
  const p0 = after.staff.find(p => p.active !== false) || after.staff[0];
  must((await api('/api/public/me', 'POST', { code: oldCodes.get(p0.id) })).status !== 200, 'old code still logs in');
  must((await api('/api/public/me', 'POST', { code: p0.code })).status === 200, 'new code does not log in');
  must(await page.textContent('#code-rows').then(t => t.includes(p0.code)), 'codes page not refreshed');
  log.push('portal: old code refused, new code works');

  // ---- 4. coordinator does not see the button ----
  await api('/api/admin/logout', 'POST', {});
  must((await api('/api/admin/login', 'POST', { username: 'coord', password: 'coord-pass-123' })).status === 200, 'coordinator login');
  await page.goto(B + '/#admin/codes'); await page.reload();
  await page.waitForSelector('#code-rows', { timeout: 15000 });
  must(!(await page.$('[data-act=regenAllCodes]')), 'coordinator sees the button');
  log.push('coordinator: no button');

  return 'ALL OK — ' + log.join(' | ');
}
