/* LEGAN — one look for every dropdown. Each native <select> (single choice) is kept in the form for its value
   and events, and gets the same custom face as the «رئيس اللجنة الفرعية» picker: a bordered box with the chosen
   value and a chevron, opening a card with search (for long lists) and a list of options.
   Existing data-change handlers keep working: choosing an option sets select.value and fires a bubbling 'change'. */
'use strict';
(() => {
  const SKIP = sel => sel.multiple || sel.dataset.native !== undefined || sel.closest('.print-root,#print-root');
  let open = null;   // { sel, panel, btn }

  function label(sel) { const o = sel.options[sel.selectedIndex]; return o ? o.textContent : ''; }
  function sync(sel) {
    const w = sel._sx; if (!w) return;
    const t = label(sel), ph = !sel.value && sel.options[sel.selectedIndex]?.value === '';
    w.text.textContent = t || '—'; w.btn.classList.toggle('placeholder', ph); w.btn.disabled = sel.disabled;
  }
  function enhance(sel) {
    if (sel._sx || SKIP(sel)) return;
    const wrap = document.createElement('div'); wrap.className = 'sx';
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'sx-btn';
    btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
    const lab = sel.getAttribute('aria-label') || sel.closest('label')?.querySelector('span')?.textContent || '';
    if (lab) btn.setAttribute('aria-label', lab.trim());
    const text = document.createElement('span'); text.className = 'sx-text';
    btn.append(text); btn.insertAdjacentHTML('beforeend', ic('chevron'));
    sel.classList.add('sx-native'); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');
    sel.after(wrap); wrap.append(btn);
    sel._sx = { wrap, btn, text };
    btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); open && open.sel === sel ? close() : show(sel); });
    btn.addEventListener('keydown', e => { if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(sel); } });
    sync(sel);
  }
  function show(sel) {
    close();
    const { btn } = sel._sx; const opts = [...sel.options];
    const panel = document.createElement('div'); panel.className = 'sx-panel'; panel.setAttribute('role', 'listbox');
    const many = opts.length > 8;
    panel.innerHTML = `${many ? '<input class="input sx-search" type="search" placeholder="بحث…" autocomplete="off">' : ''}<div class="sx-list">${opts.map((o, i) => `<button type="button" role="option" class="sx-opt${o.selected ? ' on' : ''}${o.value === '' ? ' empty' : ''}" data-i="${i}" ${o.disabled ? 'disabled' : ''} aria-selected="${o.selected}"><span>${esc(o.textContent)}</span>${o.selected ? ic('check') : ''}</button>`).join('')}</div>`;
    document.body.append(panel);
    const r = btn.getBoundingClientRect(); const vh = window.innerHeight;
    panel.style.width = Math.max(r.width, 220) + 'px';
    panel.style.insetInlineStart = 'auto';
    panel.style.left = Math.max(8, Math.min(window.innerWidth - Math.max(r.width, 220) - 8, r.right - Math.max(r.width, 220))) + 'px';
    const below = vh - r.bottom; const h = Math.min(360, panel.scrollHeight);
    if (below < h + 12 && r.top > below) { panel.style.bottom = (vh - r.top + 6) + 'px'; panel.style.maxHeight = Math.min(360, r.top - 16) + 'px'; }
    else { panel.style.top = (r.bottom + 6) + 'px'; panel.style.maxHeight = Math.min(360, below - 16) + 'px'; }
    btn.setAttribute('aria-expanded', 'true'); btn.classList.add('open');
    open = { sel, panel, btn };
    panel.addEventListener('click', e => {
      const o = e.target.closest('.sx-opt'); if (!o) return;
      const i = Number(o.dataset.i); if (sel.selectedIndex !== i) { sel.selectedIndex = i; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      close(); btn.focus();
    });
    const search = panel.querySelector('.sx-search');
    if (search) {
      search.addEventListener('input', () => { const t = search.value.trim(); panel.querySelectorAll('.sx-opt').forEach(b => { b.hidden = !!t && !has(b.textContent, t); }); });
      setTimeout(() => search.focus(), 0);
    } else (panel.querySelector('.sx-opt.on') || panel.querySelector('.sx-opt'))?.focus();
    panel.querySelector('.sx-opt.on')?.scrollIntoView({ block: 'nearest' });
    panel.addEventListener('keydown', e => {
      const items = [...panel.querySelectorAll('.sx-opt:not([hidden]):not(:disabled)')]; const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); (items[i + 1] || items[0])?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); (items[i - 1] || items.at(-1))?.focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); }
      else if (e.key === 'Tab') close();
    });
  }
  function close() { if (!open) return; open.panel.remove(); open.btn.setAttribute('aria-expanded', 'false'); open.btn.classList.remove('open'); open = null; }

  // Keep the face in step when code changes the value or the options.
  for (const prop of ['value', 'selectedIndex']) {
    const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop);
    Object.defineProperty(HTMLSelectElement.prototype, prop, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); if (this._sx) sync(this); } });
  }
  document.addEventListener('change', e => { if (e.target instanceof HTMLSelectElement && e.target._sx) sync(e.target); }, true);
  document.addEventListener('click', e => { if (open && !open.panel.contains(e.target)) close(); });
  window.addEventListener('resize', close);
  document.addEventListener('scroll', e => { if (open && !open.panel.contains(e.target)) close(); }, true);
  document.addEventListener('reset', e => setTimeout(() => e.target.querySelectorAll?.('select').forEach(sync), 0), true);

  const scan = root => (root.querySelectorAll ? root.querySelectorAll('select') : []).forEach(s => { s._sx ? sync(s) : enhance(s); });
  const mo = new MutationObserver(list => { for (const m of list) m.addedNodes.forEach(n => { if (n.nodeType !== 1) return; if (n.tagName === 'SELECT') enhance(n); else scan(n); if (n.tagName === 'OPTION' && n.parentElement?._sx) sync(n.parentElement); }); });
  const start = () => { scan(document.body); mo.observe(document.body, { childList: true, subtree: true }); };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start();
})();
