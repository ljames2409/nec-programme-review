// NEC Cost Reports - app shell: projects, data tabs, paste import, report workflow.
(function () {
  const { esc, fmt } = U;
  const main = document.getElementById('main');
  const S = {
    list: [], p: null, tab: 'dashboard', reportId: null,
    dirty: false, saving: false, again: false,
    ceQ: '', ceStatus: '', ewQ: '', imp: null
  };
  const TABS = [
    ['dashboard', 'Overview'], ['ces', 'Compensation events'], ['ews', 'Early warnings'], ['programme', 'Programme'], ['payments', 'Payments'],
    ['cashflow', 'Cashflow'], ['costs', 'Other costs'], ['reports', 'Reports'], ['setup', 'Setup']
  ];

  // Inside NEC Programme Review the cost report belongs to the open project, and the host app stores it.
  const HOST = window.parent !== window && window.parent.CostBridge ? window.parent.CostBridge : null;
  window.CostData = { project: () => S.p }; // the report page reads the figures from here

  // ---------------- server ----------------
  async function api(method, url, body) {
    if (HOST) return HOST.request(method, url, body);
    const r = await fetch(url, {
      method, cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Cost-Report': '1' },
      body: body ? JSON.stringify(body) : undefined
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || r.statusText); e.status = r.status; throw e; }
    return j;
  }

  function setSaveState(text, err) {
    const el = document.getElementById('saveState');
    el.textContent = text;
    el.classList.toggle('err', !!err);
  }
  let saveTimer;
  function touch() {
    S.dirty = true;
    setSaveState('Unsaved changes…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 600);
  }
  async function save(force) {
    if (!S.p || (!S.dirty && !force)) return;
    if (S.saving) { S.again = true; return; }
    S.saving = true; S.dirty = false;
    setSaveState('Saving…');
    try {
      const r = await api('PUT', `/api/projects/${S.p.id}`, { project: S.p, baseRev: S.p._rev, force: force === true });
      S.p._rev = r.rev;
      setSaveState('Saved ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
      if (S.tab === 'reports') refreshPreview();
    } catch (e) {
      S.dirty = true;
      if (e.status === 409) { setSaveState('Not saved: changed elsewhere', true); conflictModal(); }
      else setSaveState('Save failed: ' + e.message, true);
    } finally {
      S.saving = false;
      if (S.again) { S.again = false; save(); }
    }
  }
  async function flush() {
    clearTimeout(saveTimer);
    if (S.dirty) await save();
    while (S.saving) await new Promise(r => setTimeout(r, 50));
  }

  // Fill in anything older project files don't have yet.
  function migrate(p) {
    const d = NEC.newProject(p.name);
    for (const k of Object.keys(d)) if (p[k] === undefined) p[k] = d[k];
    for (const k of ['contract', 'secondary', 'programme', 'payment', 'refStyle', 'cashflow', 'projectCosts', 'text']) p[k] = Object.assign({}, d[k], p[k]);
    p.reportDefaults = p.reportDefaults || {};
    p.reportDefaults.sections = Object.assign({}, NEC.DEFAULT_SECTIONS, p.reportDefaults.sections);
    for (const list of [p.ces, p.ews, p.valuations, p.anticipatedChange, p.costLines, p.cashflow.rows, p.projectCosts.fees, p.reports]) {
      for (const x of list) if (!x.id) x.id = U.uid();
    }
    for (const c of p.ces) if (!c.key) c.key = U.refKey(c.ref);
    for (const e of p.ews) { if (!e.key) e.key = U.refKey(e.ref); if (e.replyDate) e.status = 'Closed'; }
    for (const [k, old] of Object.entries(NEC.OLD_TEXT || {})) if (p.text[k] === old) p.text[k] = NEC.DEFAULT_TEXT[k];
    return p;
  }

  async function loadList() {
    S.list = await api('GET', '/api/projects');
    renderTop();
  }
  async function openProject(id) {
    await flush();
    try {
      let got = await api('GET', `/api/projects/${id}`);
      if (got && got.__new) {
        const sd = got.seed || {};
        got = Object.assign(NEC.newProject(sd.name), { id, ref: sd.ref || '', client: sd.client || '', contractor: sd.contractor || '', pm: sd.pm || '', edition: sd.edition || 'NEC4 ECC', option: sd.option || 'B' });
        got.programme.startDate = sd.startDate || null; got.programme.completionDate = sd.completionDate || null;
        got.secondary.x5 = !!sd.x5;
        S.tab = 'setup'; S.dirty = true;
      }
      S.p = migrate(got);
      try { localStorage.setItem('cr.last', id); } catch { /* private mode */ }
      S.reportId = null;
      setSaveState('Opened');
    } catch (e) {
      S.p = null;
      toast('Could not open project: ' + e.message);
    }
    render();
  }

  // ---------------- controls ----------------
  const fkeyOf = b => (b.list ? `${b.list}|${b.id}|${b.field}` : b.bind);
  const attrs = b => (b.list
    ? `data-list="${esc(b.list)}" data-id="${esc(b.id)}" data-field="${esc(b.field)}"`
    : `data-bind="${esc(b.bind)}"`) + ` data-fkey="${esc(fkeyOf(b))}"`;
  function inp(b, value, type = 'text', extra = '') {
    const html = { money: 'text', num: 'text', int: 'number', date: 'date', month: 'month', text: 'text' }[type] || 'text';
    const v = type === 'money' ? fmt.input(value) : value ?? '';
    const im = type === 'money' || type === 'num' ? ' inputmode="decimal"' : '';
    return `<input type="${html}" class="in in-${type}" ${attrs(b)} data-type="${type}" value="${esc(v)}"${im} ${extra}>`;
  }
  function sel(b, value, options, extra = '') {
    const opts = options.map(o => (Array.isArray(o) ? o : [o, o]))
      .map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
    return `<select class="in" ${attrs(b)} data-type="text" ${extra}>${opts}</select>`;
  }
  const chk = (b, value, label, extra = '') => `<label class="chk"><input type="checkbox" ${attrs(b)} data-type="bool"${value ? ' checked' : ''} ${extra}> ${label}</label>`;
  const area = (b, value, rows = 3, extra = '') => `<textarea ${attrs(b)} data-type="text" rows="${rows}" ${extra}>${esc(value ?? '')}</textarea>`;
  const field = (label, control, help = '') => `<label class="fld"><span>${label}</span>${control}${help ? `<small>${help}</small>` : ''}</label>`;
  const B = bind => ({ bind });
  const R = (list, id, field) => ({ list, id, field });
  const money = (n, o = {}) => fmt.money(n, { dp: 0, pound: true, minus: true, zero: '£0', ...o });

  function getPath(obj, path) {
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  }
  function setPath(obj, path, v) {
    const ks = path.split('.');
    let o = obj;
    for (let i = 0; i < ks.length - 1; i++) {
      if (o[ks[i]] == null || typeof o[ks[i]] !== 'object') o[ks[i]] = {};
      o = o[ks[i]];
    }
    o[ks[ks.length - 1]] = v;
  }
  function readVal(el) {
    const t = el.dataset.type;
    if (t === 'bool') return el.checked;
    const v = el.value;
    if (t === 'money' || t === 'num') return U.num(v);
    if (t === 'int') return v === '' ? null : parseInt(v, 10);
    if (t === 'date' || t === 'month') return v || null;
    return v;
  }

  document.addEventListener('change', e => {
    const el = e.target;
    if (el.closest('#modal')) return onModalChange(e);
    if (el.id === 'projSel') {
      if (el.value === '__new' || el.value === '__open') {
        const v = el.value;
        renderTop();
        return v === '__new' ? newProjectModal() : openProjectModal();
      }
      return el.value ? openProject(el.value) : undefined;
    }
    if (!S.p) return;
    if (el.dataset.bind) {
      setPath(S.p, el.dataset.bind, readVal(el));
    } else if (el.dataset.list) {
      const list = getPath(S.p, el.dataset.list) || [];
      const row = list.find(r => r.id === el.dataset.id);
      if (!row) return;
      setPath(row, el.dataset.field, readVal(el));
      if (el.dataset.field === 'ref' && (el.dataset.list === 'ces' || el.dataset.list === 'ews')) row.key = U.refKey(row.ref);
      if (el.dataset.list === 'ces' || el.dataset.list === 'ews') row.updatedAt = new Date().toISOString();
      if (el.dataset.list === 'ews' && el.dataset.field === 'replyDate') row.status = row.replyDate ? 'Closed' : 'Open';
      if (el.dataset.list === 'valuations') S.p.valuations.sort((a, b) => (a.no || 0) - (b.no || 0));
    } else if (el.dataset.filter) {
      S[el.dataset.filter] = el.value;
      return render();
    } else return;
    touch();
    scheduleRender();
  });
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.filter && el.type === 'search') { S[el.dataset.filter] = el.value; filterRows(el.dataset.filter); }
  });

  // ---------------- rendering ----------------
  let rt;
  const scheduleRender = () => { clearTimeout(rt); rt = setTimeout(render, 0); };
  function render() {
    renderTop();
    if (!S.p) { main.innerHTML = vWelcome(); return; }
    const a = document.activeElement;
    const fkey = a && a.dataset ? a.dataset.fkey : null;
    const selStart = a && 'selectionStart' in a ? safe(() => a.selectionStart) : null;
    const scrolls = [...main.querySelectorAll('.tablewrap')].map(w => [w.scrollLeft, w.scrollTop]);
    S.folds = S.folds || {};
    main.querySelectorAll('details.fold').forEach(d => { S.folds[S.tab + ':' + d.querySelector('summary').textContent] = d.open; });
    if (['cashflow', 'reports', 'dashboard'].includes(S.tab) && safe(() => NEC.syncActuals(S.p, U.today()))) touch();
    main.innerHTML = VIEWS[S.tab]();
    main.querySelectorAll('details.fold').forEach(d => { const k = S.tab + ':' + d.querySelector('summary').textContent; if (k in S.folds) d.open = S.folds[k]; });
    [...main.querySelectorAll('.tablewrap')].forEach((w, i) => { if (scrolls[i]) [w.scrollLeft, w.scrollTop] = scrolls[i]; });
    if (fkey) {
      const el = main.querySelector(`[data-fkey="${CSS.escape(fkey)}"]`);
      if (el) { el.focus({ preventScroll: true }); if (selStart != null) safe(() => el.setSelectionRange(selStart, selStart)); }
    }
    if (S.tab === 'reports') refreshPreview();
    if (S.tab === 'programme') bindProgramme();
    if (S.ceQ && S.tab === 'ces') filterRows('ceQ');
    if (S.ewQ && S.tab === 'ews') filterRows('ewQ');
  }
  function safe(f) { try { return f(); } catch { return null; } }

  function renderTop() {
    const sel = document.getElementById('projSel');
    sel.innerHTML = (S.p ? '' : '<option value="">Choose a project…</option>') +
      S.list.map(x => `<option value="${esc(x.id)}"${S.p && S.p.id === x.id ? ' selected' : ''}>${esc(x.name)}${x.missing ? ' (file missing)' : ''}</option>`).join('') +
      '<option disabled>──────────</option><option value="__new">＋ New project…</option><option value="__open">Open project file…</option>';
    document.getElementById('tabs').innerHTML = S.p
      ? TABS.map(([k, l]) => `<button type="button" data-action="tab" data-tab="${k}" class="${S.tab === k ? 'on' : ''}${k === 'setup' ? ' end' : ''}">${l}</button>`).join('')
      : '';
    // Sections are a list down the left once a project is open; keep it below the sticky top bar.
    document.getElementById('shell').classList.toggle('has-nav', !!S.p);
    document.documentElement.style.setProperty('--chrome-h', document.querySelector('.chrome').offsetHeight + 'px');
  }

  function filterRows(key) {
    const q = (S[key] || '').toLowerCase();
    main.querySelectorAll('tr[data-search]').forEach(tr => { tr.hidden = q && !tr.dataset.search.includes(q); });
  }

  const lastIssued = () => S.p.reports.filter(r => r.status === 'issued' && r.snapshot).sort((a, b) => b.no - a.no)[0] || null;
  const fam = () => (NEC.OPTIONS[S.p.option] || NEC.OPTIONS.B).family;
  const headlineLabel = f => ({ priced: 'Anticipated total of the Prices', target: 'Client construction liability', cost: 'Forecast total of the Prices', management: 'Forecast total of the Prices' }[f]);
  const headlineOf = t => (t.pcEnabled ? t.liability : t.liability);

  // ---------------- views ----------------
  function vWelcome() {
    return `<div class="panel" style="max-width:720px;margin:40px auto">
      <h2>NEC cost reports</h2>
      <p>Set up a project once, then each month paste the latest registers from CEMAR or Contract Bee, check the figures and print the client report.</p>
      <div class="toolbar"><button class="btn primary" data-action="new-project">New project</button><button class="btn" data-action="open-project">Open a project file…</button></div>
      ${S.list.length ? '<p class="muted">Or pick an existing project from the list at the top.</p>' : ''}
    </div>`;
  }

  function vDashboard() {
    const p = S.p, asAt = U.today();
    const t = NEC.totals(p, asAt);
    const last = lastIssued();
    const pt = last?.snapshot?.summary?.totals || null;
    const st = NEC.stats(p, asAt, last?.snapshot?.summary || null, last?.date || null);
    const prog = NEC.programme(p, asAt);
    const opt = NEC.OPTIONS[p.option];
    const f = t.family;
    const head = headlineOf(t);
    const d = pt ? head - headlineOf(pt) : null;
    const vsBudget = f === 'cost' || f === 'management' ? t.variance : t.prices - t.budget;
    const drafts = p.reports.filter(r => r.status !== 'issued');
    const nextNo = Math.max(0, ...p.reports.map(r => r.no || 0)) + 1;
    const kpi = (k, v, s = '', cls = '') => `<div class="kpi"><div class="k">${k}</div><div class="v ${cls}">${v}</div><div class="s">${s}</div></div>`;
    const sign = n => (n == null ? '' : Math.abs(n) < 0.5 ? 'No change' : `${n > 0 ? '▲' : '▼'} ${money(Math.abs(n))}`);

    const tone = n => (n > 0.5 ? 'up' : n < -0.5 ? 'down' : '');
    let k = kpi(headlineLabel(f), money(head),
      f === 'target' ? `${fmt.pct(t.pctTarget, 1)} of Target` : f === 'priced' ? `Tendered ${money(t.tendered)}` : `Budget ${money(t.revisedBudget)}`);
    k += kpi('Since last report', d == null ? '—' : sign(d), last ? `Report No ${last.no}, ${fmt.dMed(last.date)}` : 'No report issued yet', tone(d));
    k += kpi('Against budget', vsBudget == null ? '—' : (vsBudget > 0 ? '+' : '') + money(vsBudget), `Budget ${money(f === 'cost' || f === 'management' ? t.revisedBudget : t.budget)}`, tone(vsBudget));
    k += kpi('Open CEs', `${st.ceQuoted + st.ceAwaitingQuote}`, `${money(t.ceBudget)} at budget · ${st.ceImpl} implemented`);

    const repBtn = drafts.length
      ? `<button class="btn primary" data-action="goto-report" data-id="${drafts[0].id}">Continue Report No ${drafts[0].no}</button>`
      : `<button class="btn primary" data-action="new-report">Start Report No ${nextNo}</button>`;
    const facts = [
      prog.pctDone == null ? null : `${Math.round(prog.pctDone * 100)}% through programme`,
      prog.end ? `Completion ${fmt.dMed(prog.end)}${prog.lateDays > 0 ? ` (${prog.lateDays} days late)` : ''}` : null,
      `${st.ewOpen} open early warning${st.ewOpen === 1 ? '' : 's'}`
    ].filter(Boolean).join(' · ');

    const rows = NEC.cashflow(p, asAt);
    let b = 0, fc = 0;
    const cr = rows.map(r => { b += r.budget || 0; fc += r.forecast || 0; return { month: r.month, budgetCum: b, forecastCum: r.forecast == null && !fc ? null : fc, actualCum: r.actualCum }; });

    return `<div class="pagehead"><h1>${esc(p.name)}</h1><span class="pill opt">Option ${opt.code}</span><span class="sp"></span><span class="sub">${facts}</span>${repBtn}</div>
      <div class="kpis">${k}</div>
      <div>
        <div class="panel"><h2>Cashflow</h2>${rows.length ? `<div class="report chartbox bare">${Report.chart(cr, Report.cashflowLabels({ t }), { h: 360 })}</div>` : '<p class="muted">No cashflow yet.</p>'}</div>
      </div>`;
  }

  function vSetup() {
    const p = S.p, c = p.contract, gp = p.programme, opt = NEC.OPTIONS[p.option], f = opt.family;
    const optCards = Object.values(NEC.OPTIONS).map(o => `<button type="button" class="opt ${p.option === o.code ? 'on' : ''}" data-action="set-option" data-opt="${o.code}">
      <b>Option ${o.code}</b><small>${esc(o.short)}</small></button>`).join('');
    const bands = (c.shareBands || []).map((b, i) => `<tr>
      <td>${inp(B(`contract.shareBands.${i}.from`), b.from, 'num', 'placeholder="(none)"')}</td>
      <td>${inp(B(`contract.shareBands.${i}.to`), b.to, 'num', 'placeholder="(none)"')}</td>
      <td>${inp(B(`contract.shareBands.${i}.share`), b.share, 'num')}</td>
      <td><button class="icon" data-action="del-band" data-i="${i}" title="Remove range">✕</button></td></tr>`).join('');
    const secs = p.reportDefaults.sections;
    const secToggle = (k, l) => chk(B(`reportDefaults.sections.${k}`), secs[k], l);
    const file = S.list.find(x => x.id === p.id)?.file || '';

    return `<div class="pagehead"><h1>Setup</h1></div>
    <div class="panel"><h2>Project</h2><div class="grid2">
      ${field('Project name', inp(B('name'), p.name))}
      ${field('Report title (header line)', inp(B('reportTitle'), p.reportTitle, 'text', `placeholder="${esc(p.ref ? p.ref + ' ' + p.name : p.name)}"`), 'Leave blank to use the project ref and name.')}
      ${field('Project reference', inp(B('ref'), p.ref))}
      ${field('Client organisation', inp(B('client'), p.client), 'First line of the report header.')}
      ${field('Client contact', inp(B('clientContact'), p.clientContact), 'Shown as "Client" in Project Overview.')}
      ${field('Project Manager', inp(B('pm'), p.pm))}
      ${field('Contractor', inp(B('contractor'), p.contractor))}
      ${field('Contract', sel(B('edition'), p.edition, ['NEC4 ECC', 'NEC3 ECC']))}
    </div>
    ${HOST ? '' : `<p class="muted" style="margin:12px 0 0">Saved to <span class="mono">${esc(file)}</span> <button class="btn small" data-action="forget-project">Remove from list</button></p>`}</div>

    <div class="panel"><h2>NEC main Option</h2><p class="help">${esc(NEC.FAMILY_NOTES[f])}</p><div class="opts">${optCards}</div></div>

    <div class="panel"><h2>Contract sums</h2><div class="grid2">
      ${field('Tendered total of the Prices (£)', inp(B('contract.tenderedTotal'), c.tenderedTotal, 'money'))}
      ${field('Construction budget (£)', inp(B('contract.budget'), c.budget, 'money', `placeholder="Same as tendered total"`), 'Used for "Performance Against Budget".')}
      ${opt.remeasure ? field('Remeasurement adjustment (£)', inp(B('contract.remeasure'), c.remeasure, 'money'), 'Bill of quantities remeasure to date (Option ' + opt.code + ').') : ''}
      ${f === 'target' ? field('Defined Cost Forecast', sel(B('contract.dcfMode'), c.dcfMode, [['target', 'Equal to the Target'], ['manual', 'Enter a forecast']])) : ''}
      ${f === 'target' && c.dcfMode === 'manual' ? field('Forecast final Price for Work Done to Date (£)', inp(B('contract.dcfForecast'), c.dcfForecast, 'money'), "Defined Cost plus Fee at completion, from the Contractor's forecast.") : ''}
      ${f === 'target' ? field('Defined Cost Forecast budget (£)', inp(B('contract.dcfBudget'), c.dcfBudget, 'money', 'placeholder="Same as construction budget"')) : ''}
      ${f === 'cost' || f === 'management' ? field('Fee percentage (%)', inp(B('contract.feePct'), c.feePct, 'num')) : ''}
      ${(f === 'cost' || f === 'management') && !p.costLines.length ? field('Forecast Defined Cost (£)', inp(B('contract.dcfForecast'), c.dcfForecast, 'money'), 'Or break it down on the Other costs tab.') : ''}
    </div>
    ${f === 'target' ? `<h3 style="margin:16px 0 6px;font-size:14px">Contractor's share ranges</h3><p class="help" style="margin:0 0 8px">From Contract Data part one. Ranges are Price for Work Done to Date as % of the total of the Prices; leave "from" blank for "less than" and "to" blank for "greater than".</p>
      <div class="tablewrap" style="max-width:520px"><table class="data"><thead><tr><th>From %</th><th>To %</th><th>Contractor's share %</th><th></th></tr></thead><tbody>${bands}</tbody></table></div>
      <button class="btn small" style="margin-top:8px" data-action="add-band">Add range</button>` : ''}
    </div>

    <details class="panel fold"><summary>Secondary Options</summary><div class="grid2">
      <div>${chk(B('secondary.x5'), p.secondary.x5, 'X5 Sectional Completion')}${p.secondary.x5 ? field('Sections (comma separated)', inp(B('secondary.sections'), p.secondary.sections, 'text', 'placeholder="e.g. Section 1, Section 2"')) : ''}</div>
      <div>${chk(B('secondary.x7'), p.secondary.x7, 'X7 Delay damages')}${p.secondary.x7 ? field('Delay damages (£ per day)', inp(B('secondary.delayDamagesPerDay'), p.secondary.delayDamagesPerDay, 'money')) : ''}</div>
      <div>${chk(B('secondary.x16'), p.secondary.x16, 'X16 Retention')}${p.secondary.x16 ? field('Retention percentage (%)', inp(B('secondary.retentionPct'), p.secondary.retentionPct, 'num')) : ''}</div>
    </div></details>

    <div class="panel"><h2>Programme</h2><p class="muted">The programme dates are on the <a href="#" data-action="tab" data-tab="programme">Programme</a> tab, where the latest programme can be dropped in.</p></div>

    <details class="panel fold"><summary>Payment dates and references</summary><div class="grid2">
      ${field('Assessment day of the month', sel(B('payment.assessmentDay'), p.payment.assessmentDay, [['last', 'Last day of the month'], ...Array.from({ length: 31 }, (_, i) => [String(i + 1), String(i + 1)])]))}
      ${field('Payment certificate due (days after assessment)', inp(B('payment.certificateDays'), p.payment.certificateDays, 'int'))}
      ${field('CE reference style', sel(B('refStyle.ce'), p.refStyle.ce, [['source', 'As in source system'], ['1', 'CE-1'], ['01', 'CE-01'], ['001', 'CE-001']]))}
      ${field('EW reference style', sel(B('refStyle.ew'), p.refStyle.ew, [['source', 'As in source system'], ['1', 'EW-1'], ['01', 'EW-01'], ['001', 'EW-001']]))}
    </div></details>

    <details class="panel fold"><summary>Report contents and standard text</summary><div class="chks">
      ${secToggle('ceQuotePosition', 'Implemented CE quotation position')}
      ${secToggle('execEw', 'Executive summary: early warnings')}
      ${secToggle('execTime', 'Executive summary: time')}
      ${secToggle('execPayment', 'Executive summary: payment')}
      ${secToggle('execCashflow', 'Executive summary: cashflow')}
      ${secToggle('execExclusions', 'Executive summary: exclusions')}
      ${secToggle('overviewEw', 'Project overview: early warnings')}
      ${secToggle('movementTable', 'Movement in cost since last report (table)')}
      ${secToggle('anticipatedChange', 'Anticipated change')}
      ${secToggle('cashflow', 'Cashflow forecast')}
      ${secToggle('costProfile', 'Cost profile')}
      ${secToggle('ceRegister', 'Appendix: CE register')}
      ${secToggle('ewRegister', 'Appendix: EW register')}
      ${secToggle('pence', 'Show pence in tables')}
      ${chk(B('projectCosts.enabled'), p.projectCosts.enabled, 'Include wider project costs (fees and risk)')}
    </div>
    <div class="grid2" style="margin-top:14px">
      ${field('Standard exclusions text', area(B('text.exclusions'), p.text.exclusions, 5))}
      ${field('Standard cashflow comment', area(B('text.cashflow'), p.text.cashflow, 5))}
      ${field('Standard early warning mitigation text', area(B('text.ewMitigation'), p.text.ewMitigation, 5))}
    </div></details>`;
  }

  function vCes() {
    const p = S.p, asAt = U.today(), t = NEC.totals(p, asAt);
    const sections = p.secondary.x5 ? String(p.secondary.sections || '').split(',').map(s => s.trim()).filter(Boolean) : null;
    const list = p.ces.slice().sort((a, b) => (U.refNum(a.ref) ?? 1e9) - (U.refNum(b.ref) ?? 1e9)).filter(c => !S.ceStatus || c.status === S.ceStatus);
    const all = !!S.ceAll;
    const rows = list.map(c => {
      const b = f => R('ces', c.id, f);
      const fc = NEC.ceForecast(c);
      const impl = c.status === 'Implemented';
      const search = esc(`${c.ref} ${c.description} ${c.narrative} ${c.status} ${c.notifiedBy}`.toLowerCase());
      return `<tr class="${NEC.DEAD.has(c.status) ? 'dead' : ''}" data-search="${search}">
        <td>${inp(b('ref'), c.ref, 'text', 'style="min-width:76px"')}</td>
        ${all ? `<td>${inp(b('dateNotified'), c.dateNotified, 'date')}</td><td>${inp(b('notifiedBy'), c.notifiedBy, 'text', 'style="min-width:110px"')}</td>` : ''}
        <td class="wide">${inp(b('description'), c.description)}</td>
        <td>${sel(b('status'), c.status, NEC.CE_STATUSES, c.rawStatus && c.rawStatus !== c.status ? `title="In source: ${esc(c.rawStatus)}"` : '')}</td>
        ${sections ? `<td>${sel(b('section'), c.section || '', ['', ...sections])}</td>` : ''}
        <td>${inp(b('quotation'), c.quotation, 'money')}</td>
        <td>${inp(b('implemented'), c.implemented, 'money')}</td>
        <td>${inp(b('forecastManual'), c.forecastManual, 'money', impl ? 'disabled' : `placeholder="${esc(fmt.input(c.quotation) || '0.00')}"`)}</td>
        <td class="num strong ${fc < 0 ? 'neg' : ''}">${fmt.money(fc, { dp: 2, minus: true, zero: '0.00' })}</td>
        ${all ? `<td class="num">${fmt.pct(NEC.ceSavingPct(c), 1)}</td><td>${inp(b('timeImpact'), c.timeImpact, 'text', 'style="min-width:56px"')}</td>
        <td>${inp(b('implementedDate'), c.implementedDate, 'date')}</td><td class="wide">${inp(b('narrative'), c.narrative)}</td>` : ''}
        <td><button class="icon" data-action="del-row" data-rlist="ces" data-id="${c.id}" title="Delete">✕</button></td></tr>`;
    }).join('');
    const statusCounts = NEC.CE_STATUSES.map(s => [s, p.ces.filter(c => c.status === s).length]);
    const lead = 1 + (all ? 2 : 0) + 2 + (sections ? 1 : 0);
    return `<div class="pagehead"><h1>Compensation events</h1><span class="sub">${p.ces.length} · forecast ${money(t.ce)}</span></div>
      <div class="toolbar">
        <button class="btn primary" data-action="import" data-type="ces">Import register</button>
        <input type="search" placeholder="Search" data-filter="ceQ" value="${esc(S.ceQ)}">
        <select data-filter="ceStatus"><option value="">All statuses</option>${statusCounts.filter(([, n]) => n).map(([s, n]) => `<option${S.ceStatus === s ? ' selected' : ''} value="${s}">${s} (${n})</option>`).join('')}</select>
        <span class="sp"></span>
        <button class="btn ghost" data-action="toggle-ce-cols">${all ? 'Fewer columns' : 'All columns'}</button>
        <button class="btn ghost" data-action="add-row" data-rlist="ces">＋ Add</button>
      </div>
      ${p.ces.length ? `<div class="tablewrap"><table class="data"><thead><tr>
        <th>Ref</th>${all ? '<th>Notified</th><th>By</th>' : ''}<th>Description</th><th>Status</th>${sections ? '<th>Section</th>' : ''}
        <th class="num">Quotation</th><th class="num">Implemented</th><th class="num" title="Your forecast for CEs not yet implemented. Blank uses the quotation.">Budget</th><th class="num" title="Implemented value once implemented, otherwise your budget, otherwise the quotation.">Forecast</th>
        ${all ? '<th class="num">Saving</th><th>Days</th><th>Implemented on</th><th>Narrative</th>' : ''}<th></th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td colspan="${lead}">Total</td><td class="num">${fmt.money(t.ceQuoteAll, { dp: 2, minus: true })}</td><td class="num">${fmt.money(t.ceImplemented, { dp: 2, minus: true })}</td><td></td><td class="num">${fmt.money(t.ce, { dp: 2, minus: true })}</td><td colspan="${all ? 5 : 1}"></td></tr></tfoot>
        </table></div>` : `<div class="panel empty"><p>No compensation events yet.</p><button class="btn primary" data-action="import" data-type="ces">Import the CE register</button></div>`}`;
  }

  function vEws() {
    const p = S.p;
    const list = p.ews.slice().sort((a, b) => (U.refNum(a.ref) ?? 1e9) - (U.refNum(b.ref) ?? 1e9));
    const rows = list.map(e => {
      const b = f => R('ews', e.id, f);
      return `<tr data-search="${esc(`${e.ref} ${e.description} ${e.mitigation}`.toLowerCase())}">
        <td>${inp(b('ref'), e.ref, 'text', 'style="min-width:80px"')}</td><td>${inp(b('date'), e.date, 'date')}</td>
        <td>${inp(b('raisedBy'), e.raisedBy)}</td><td class="wide">${inp(b('description'), e.description)}</td>
        <td>${inp(b('replyDate'), e.replyDate, 'date')}</td><td>${sel(b('status'), e.status, ['Open', 'Closed'])}</td><td class="wide">${inp(b('mitigation'), e.mitigation)}</td>
        <td><button class="icon" data-action="del-row" data-rlist="ews" data-id="${e.id}" title="Delete">✕</button></td></tr>`;
    }).join('');
    const open = p.ews.filter(e => e.status !== 'Closed').length;
    return `<div class="pagehead"><h1>Early warnings</h1><span class="sub">${p.ews.length} · ${open} open</span></div>
      <div class="toolbar"><button class="btn primary" data-action="import" data-type="ews">Import register</button>
      <input type="search" placeholder="Search" data-filter="ewQ" value="${esc(S.ewQ)}"><span class="sp"></span>
      <button class="btn ghost" data-action="add-row" data-rlist="ews">＋ Add</button></div>
      ${p.ews.length ? `<div class="tablewrap"><table class="data"><thead><tr><th>Ref</th><th>Notified</th><th>Raised by</th><th>Description</th><th>Replied</th><th>Status</th><th>Mitigation</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
        : '<div class="panel empty"><p>No early warnings yet.</p><button class="btn primary" data-action="import" data-type="ews">Import the EW register</button></div>'}`;
  }

  // ---- Programme: drop the latest programme to bring planned Completion (and the Completion Date) up to date ----
  function vProgramme() {
    const p = S.p, gp = p.programme, P = S.prog || {};
    const hist = (gp.history || []).slice().reverse();
    const fd = d => (d ? fmt.dMed(d) : '–');
    let top;
    if (P.busy) top = `<div class="panel"><div class="paste-zone"><b>${esc(P.busy)}</b></div></div>`;
    else if (P.result) {
      const r = P.result;
      const ch = (label, was, now) => `<tr><td>${label}</td><td>${fd(was)}</td><td><b>${fd(now)}</b></td><td>${was && now && was !== now ? `<span class="${now > was ? 'neg' : 'pos'}">${Math.abs(U.daysBetween(was, now))} days ${now > was ? 'later' : 'earlier'}</span>` : was && now ? '<span class="muted">No change</span>' : ''}</td></tr>`;
      const cdLater = r.completionDate && (!gp.completionDate || r.completionDate >= gp.completionDate);
      top = `<div class="panel"><h2>${esc(r.name)}</h2>
        <p class="muted">Data date ${fd(r.dataDate)} · ${r.activities} activities${r.plannedBy ? ` · planned Completion is “${esc(r.plannedBy.name)}”` : ''}</p>
        <div class="tablewrap"><table class="data"><thead><tr><th></th><th>In the report now</th><th>From this programme</th><th></th></tr></thead><tbody>
          ${ch("Contractor's planned Completion", gp.plannedCompletion, r.plannedCompletion)}
          ${r.completionDate ? ch(`Completion Date <span class="muted">(“${esc(r.completionBy?.name || '')}”)</span>`, gp.completionDate, r.completionDate) : ''}
          ${!gp.startDate && r.start ? ch('Starting Date', gp.startDate, r.start) : ''}
        </tbody></table></div>
        ${r.completionDate ? `<label class="chk"><input type="checkbox" id="progCd"${cdLater ? ' checked' : ''}> Also update the Completion Date${cdLater ? '' : ' (the programme shows an earlier date than the report: it may not include implemented compensation events)'}</label>` : '<p class="muted">The programme has no separate contractual Completion Date milestone, so the Completion Date is left as it is.</p>'}
        <p class="muted">The planned Completion note becomes “As per ${esc(r.name)}”.</p>
        <div class="toolbar"><button class="btn primary" data-action="prog-apply">Update the report</button><button class="btn ghost" data-action="prog-cancel">Cancel</button></div></div>`;
    } else {
      top = `<div class="panel"><h2>Latest programme</h2>
        <div class="paste-zone" id="progZone" tabindex="0"><b>Drop the latest programme here</b><br><span>P6 .xer · MS Project .xml or .mpp · PDF · or <label class="link">browse<input type="file" id="progFile" accept=".xer,.xml,.mpp,.pdf" hidden></label></span></div>
        <p class="muted">The Contractor's planned Completion (and the Completion Date, where the programme shows it) are read and shown before anything changes.</p></div>`;
    }
    const dates = `<div class="panel"><h2>Programme dates</h2><div class="grid2">
      ${field('Starting Date', inp(B('programme.startDate'), gp.startDate, 'date'))}
      ${field('Access Date', inp(B('programme.accessDate'), gp.accessDate, 'date'))}
      ${field('Completion Date at tender', inp(B('programme.tenderCompletion'), gp.tenderCompletion, 'date'))}
      ${field('Current Completion Date', inp(B('programme.completionDate'), gp.completionDate, 'date'), 'Including any extension from implemented CEs.')}
      ${field("Contractor's planned Completion", inp(B('programme.plannedCompletion'), gp.plannedCompletion, 'date'))}
      ${field('Planned Completion note', inp(B('programme.plannedNote'), gp.plannedNote, 'text', 'placeholder="e.g. As per Programme 14"'))}
      ${field('Anticipated Completion (optional)', inp(B('programme.anticipatedCompletion'), gp.anticipatedCompletion, 'date'))}
      ${field('Anticipated Completion note', inp(B('programme.anticipatedNote'), gp.anticipatedNote))}
      ${field('Measure programme weeks from', sel(B('programme.measureFrom'), gp.measureFrom, [['start', 'Starting Date'], ['access', 'Access Date']]))}
    </div></div>`;
    const histHtml = hist.length ? `<div class="panel"><h2>Programmes used</h2><div class="tablewrap"><table class="data"><thead><tr><th>Programme</th><th>Data date</th><th>Planned Completion</th><th>Completion Date</th><th>Added</th></tr></thead><tbody>
      ${hist.map(h => `<tr><td>${esc(h.name)}</td><td>${fd(h.dataDate)}</td><td>${fd(h.plannedCompletion)}</td><td>${h.completionDate ? fd(h.completionDate) : '<span class="muted">–</span>'}</td><td>${fd(h.added)}</td></tr>`).join('')}
      </tbody></table></div></div>` : '';
    return `<div class="pagehead"><h1>Programme</h1><span class="sub">${gp.plannedCompletion ? `Planned Completion ${fd(gp.plannedCompletion)}${gp.completionDate ? ` · Completion Date ${fd(gp.completionDate)}` : ''}` : 'Drop the latest programme to set planned Completion'}</span></div>${top}${dates}${histHtml}`;
  }
  function bindProgramme() {
    const zone = document.getElementById('progZone'), file = document.getElementById('progFile');
    if (zone) {
      zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('over'); });
      zone.addEventListener('dragleave', () => zone.classList.remove('over'));
      zone.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) readProgramme(f); });
    }
    if (file) file.addEventListener('change', () => file.files[0] && readProgramme(file.files[0]));
  }
  async function readProgramme(file) {
    if (!HOST || !HOST.programmeDates) return toast('Open the cost report from the project in NEC Programme Review to read a programme.');
    S.prog = { busy: `Reading ${file.name}…` }; render();
    try {
      const r = await HOST.programmeDates(file, msg => { S.prog.busy = msg; render(); });
      if (!r.plannedCompletion) throw new Error("No planned Completion could be found in this programme.");
      S.prog = { result: r };
    } catch (e) { S.prog = {}; toast(e.message); }
    render();
  }
  function applyProgramme() {
    const r = S.prog?.result, gp = S.p.programme;
    if (!r) return;
    const cd = document.getElementById('progCd');
    gp.plannedCompletion = r.plannedCompletion;
    gp.plannedNote = `As per ${r.name}`;
    if (r.completionDate && cd && cd.checked) gp.completionDate = r.completionDate;
    if (!gp.startDate && r.start) gp.startDate = r.start;
    gp.history = (gp.history || []).concat({ name: r.name, dataDate: r.dataDate, plannedCompletion: r.plannedCompletion, completionDate: r.completionDate || null, added: U.today() });
    S.prog = {};
    touch(); render();
    toast('Programme dates updated. The report uses them from now on.');
  }

  function vPayments() {
    const p = S.p, t = NEC.totals(p, U.today()), pay = NEC.payment(p, U.today());
    const extra = NEC.schemesOf(p).slice(1);
    const label = t.family === 'priced' ? 'Gross valuation to date £' : 'Price for Work Done to Date £';
    let prev = 0;
    const rows = p.valuations.map(v => {
      const b = f => R('valuations', v.id, f);
      const net = NEC.netOf(v);
      const period = net - prev; prev = net;
      return `<tr><td>${inp(b('no'), v.no, 'int', 'style="min-width:60px"')}</td><td>${inp(b('assessmentDate'), v.assessmentDate, 'date')}</td><td>${inp(b('certifiedDate'), v.certifiedDate, 'date')}</td>
        <td>${inp(b('gross'), v.gross, 'money')}</td><td>${inp(b('retention'), v.retention, 'money')}</td>
        <td>${inp(b('net'), v.net, 'money', `placeholder="${esc(fmt.input((v.gross || 0) - (v.retention || 0)))}"`)}</td>
        ${extra.map(x => `<td>${inp(b(`split.${x}`), v.split?.[x], 'money')}</td>`).join('')}
        <td class="num">${fmt.money(period, { dp: 2, minus: true })}</td><td class="wide">${inp(b('notes'), v.notes)}</td>
        <td><button class="icon" data-action="del-row" data-rlist="valuations" data-id="${v.id}" title="Delete">✕</button></td></tr>`;
    }).join('');
    return `<div class="pagehead"><h1>Payments</h1><span class="sub">${pay.next ? `Next assessment ${fmt.dMed(pay.next)}` : 'Cumulative figures per assessment'}</span></div>
      <div class="toolbar"><button class="btn primary" data-action="upload-certs" title="Read the payment certificates (PDF) and add or update the valuations">Upload certificates (PDF)…</button><button class="btn ghost" data-action="import" data-type="valuations">Import</button><span class="sp"></span><button class="btn ghost" data-action="add-row" data-rlist="valuations">＋ Add valuation</button></div>
      ${p.valuations.length ? `<div class="tablewrap"><table class="data"><thead><tr><th>No</th><th>Assessed</th><th>Certified</th><th class="num">${label.replace(' £', '')}</th><th class="num">Retention</th><th class="num">Net to date</th>${extra.map(x => `<th class="num">of which ${esc(x)}<br>to date</th>`).join('')}<th class="num">This period</th><th>Notes</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
        : '<div class="panel empty"><p>No valuations yet.</p><button class="btn primary" data-action="upload-certs">Upload the payment certificates (PDF)</button></div>'}`;
  }

  function vCashflow() {
    const p = S.p, asAt = U.today(), t = NEC.totals(p, asAt);
    const rows = NEC.cashflow(p, asAt);
    const byM = Object.fromEntries(p.cashflow.rows.map(r => [r.month, r]));
    const extra = NEC.schemesOf(p).slice(1);
    let b = 0, f = 0;
    const chartRows = [];
    const body = rows.map(r => {
      b += r.budget || 0; f += r.forecast || 0;
      chartRows.push({ month: r.month, budgetCum: b, forecastCum: r.forecast == null && !f ? null : f, actualCum: r.actualCum });
      const row = byM[r.month];
      const cell = (k, v) => (row ? inp(R('cashflow.rows', row.id, k), v, 'money') : `<button class="btn small" data-action="add-month" data-month="${r.month}">Add</button>`);
      return `<tr><td>${String(r.no).padStart(2, '0')}</td><td>${fmt.mon(r.month)}</td><td>${cell('budget', row?.budget)}</td><td class="num">${fmt.money(b, { dp: 0 })}</td>
        <td>${cell('forecast', row?.forecast)}</td><td class="num">${fmt.money(f, { dp: 0 })}</td>
        <td class="num">${r.actual == null ? '' : fmt.money(r.actual, { dp: 0, minus: true })}</td><td class="num">${r.actualCum == null ? '' : fmt.money(r.actualCum, { dp: 0 })}</td>
        ${extra.map(x => `<td>${row ? inp(R('cashflow.rows', row.id, `sf.${x}`), row.sf?.[x], 'money') : ''}</td><td class="num">${r.actual == null ? '' : fmt.money(r.sa[x] || 0, { dp: 0, minus: true })}</td>`).join('')}
        <td>${row ? `<button class="icon" data-action="del-row" data-rlist="cashflow.rows" data-id="${row.id}" title="Remove month">✕</button>` : ''}</td></tr>`;
    }).join('');
    const lb = Report.cashflowLabels({ t });
    const diff = f - t.cashflowTotal;
    return `<div class="pagehead"><h1>Cashflow</h1><span class="sub">Actuals come from Payments and replace the forecast in those months</span></div>
      <div class="toolbar">
        <button class="btn primary" data-action="s-curve" title="Budget and final account forecast as a typical construction S-curve, with actual payments to date in the forecast">S-curve</button>
        <button class="btn ghost" data-action="import" data-type="cashflow">Import</button>
        <button class="btn ghost" data-action="auto-forecast" title="Keep the forecast's shape and rebalance the months after the last payment to the forecast total">Rebalance</button>
        <span class="sp"></span>
        <label class="chk muted" title="Split the final account forecast and payments by scheme in the report, e.g. Main Scheme, DFR (the first takes what the others don't)">Schemes ${inp(B('cashflow.schemesText'), p.cashflow.schemesText, 'text', 'placeholder="e.g. Main Scheme, DFR" style="width:170px"')}</label>
        <button class="btn ghost" data-action="scheme-split" title="Take each scheme's forecast and payments from a report workbook issued from Excel">Split from a report…</button>
        ${sel(B('cashflow.split'), p.cashflow.split, [['auto', 'Report: automatic layout'], ['single', 'Report: one table'], ['yearly', 'Report: split by year']])}
        <button class="btn ghost" data-action="fill-months" title="Add any missing months up to planned Completion">＋ Months</button>
      </div>
      ${Math.abs(diff) > 1 && rows.length ? `<div class="note warn">The ${esc(lb.forecast.toLowerCase())} totals ${money(f)}, which is ${money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than the current forecast of ${money(t.cashflowTotal)}. Use "Rebalance" to bring it back in line.</div>` : ''}
      ${rows.length ? `<div class="cols"><div class="tablewrap"><table class="data"><thead><tr><th>No</th><th>Month</th><th class="num">${esc(lb.budget)} £</th><th class="num">Cumulative</th><th class="num">${esc(lb.forecast)} £</th><th class="num">Cumulative</th><th class="num">Actual £</th><th class="num">Cumulative</th>${extra.map(x => `<th class="num">of which ${esc(x)}<br>forecast £</th><th class="num">${esc(x)}<br>actual £</th>`).join('')}<th></th></tr></thead><tbody>${body}</tbody></table></div>
        <div class="report chartbox" style="align-self:start">${Report.chart(chartRows, lb, { h: 420 })}</div></div>`
        : '<div class="panel empty">No cashflow yet. Use "S-curve" for a typical construction spend profile from the Starting Date to Completion, or import the tender cashflow.</div>'}`;
  }

  function vCosts() {
    const p = S.p, t = NEC.totals(p, U.today()), f = t.family;
    const ac = p.anticipatedChange.map(a => {
      const b = k => R('anticipatedChange', a.id, k);
      return `<tr><td>${inp(b('ref'), a.ref, 'text', 'style="min-width:70px"')}</td><td class="wide">${inp(b('description'), a.description)}</td><td>${inp(b('quotation'), a.quotation, 'money')}</td><td>${inp(b('forecast'), a.forecast, 'money')}</td><td>${sel(b('status'), a.status || 'To agree', NEC.AC_STATUSES)}</td><td><button class="icon" data-action="del-row" data-rlist="anticipatedChange" data-id="${a.id}">✕</button></td></tr>`;
    }).join('');
    const cl = p.costLines.map(l => {
      const b = k => R('costLines', l.id, k);
      return `<tr><td>${inp(b('ref'), l.ref, 'text', 'style="min-width:70px"')}</td><td class="wide">${inp(b('description'), l.description)}</td><td>${inp(b('budget'), l.budget, 'money')}</td><td>${inp(b('committed'), l.committed, 'money')}</td><td>${inp(b('forecast'), l.forecast, 'money')}</td><td><button class="icon" data-action="del-row" data-rlist="costLines" data-id="${l.id}">✕</button></td></tr>`;
    }).join('');
    const fees = p.projectCosts.fees.map(x => `<tr><td class="wide">${inp(R('projectCosts.fees', x.id, 'description'), x.description)}</td><td>${inp(R('projectCosts.fees', x.id, 'amount'), x.amount, 'money')}</td><td><button class="icon" data-action="del-row" data-rlist="projectCosts.fees" data-id="${x.id}">✕</button></td></tr>`).join('');
    return `<div class="pagehead"><h1>Other costs</h1></div>
      <div class="panel"><h2>Anticipated compensation events <span class="sp"></span><button class="btn small" data-action="add-row" data-rlist="anticipatedChange">Add item</button></h2>
        <p class="help">Change you expect but which has not been notified as a CE yet. "Agreed" and "To agree" items count in the forecast; "Rejected" ones don't.</p>
        ${p.anticipatedChange.length ? `<div class="tablewrap"><table class="data"><thead><tr><th>Ref</th><th>Description</th><th class="num">Quotation £</th><th class="num">Forecast £</th><th>Status</th><th></th></tr></thead><tbody>${ac}</tbody>
        <tfoot><tr><td colspan="3">Total in forecast</td><td class="num">${fmt.money(t.ac, { dp: 2, minus: true })}</td><td colspan="2"></td></tr></tfoot></table></div>` : '<p class="muted">None.</p>'}</div>
      ${f === 'cost' || f === 'management' ? `<div class="panel"><h2>${f === 'management' ? 'Subcontract packages' : 'Defined Cost breakdown'} <span class="sp"></span><button class="btn small" data-action="add-row" data-rlist="costLines">Add line</button></h2>
        <p class="help">The forecast total of the Prices is the sum of these forecasts plus the Fee (${t.feePct}%).</p>
        ${p.costLines.length ? `<div class="tablewrap"><table class="data"><thead><tr><th>Ref</th><th>Description</th><th class="num">Budget £</th><th class="num">${f === 'management' ? 'Let / committed £' : 'Committed £'}</th><th class="num">Forecast £</th><th></th></tr></thead><tbody>${cl}</tbody>
        <tfoot><tr><td colspan="2">Total Defined Cost</td><td class="num">${fmt.money(t.dcLinesBudget, { dp: 2 })}</td><td></td><td class="num">${fmt.money(t.dcForecast, { dp: 2 })}</td><td></td></tr></tfoot></table></div>` : '<p class="muted">No lines yet.</p>'}</div>` : ''}
      <div class="panel"><h2>Wider project costs <span class="sp"></span>${chk(B('projectCosts.enabled'), p.projectCosts.enabled, 'Include in report')}</h2>
        <p class="help">Professional fees, statutory and other client costs, and risk, shown under the construction figures to give a grand total project cost.</p>
        ${p.projectCosts.enabled ? `<div class="tablewrap" style="max-width:760px"><table class="data"><thead><tr><th>Fee / cost line</th><th class="num">Forecast £</th><th></th></tr></thead><tbody>${fees}</tbody>
          <tfoot><tr><td>Total fees</td><td class="num">${fmt.money(t.fees, { dp: 2 })}</td><td></td></tr></tfoot></table></div>
          <div class="toolbar" style="margin-top:10px"><button class="btn small" data-action="add-row" data-rlist="projectCosts.fees">Add fee line</button></div>
          <div class="grid2" style="max-width:520px">${field('Risk allowance (£)', inp(B('projectCosts.risk'), p.projectCosts.risk, 'money'))}</div>` : ''}
      </div>`;
  }

  const NARR = [
    ['position', 'Current position'], ['movement', 'Movement since last report'], ['ew', 'Early warnings'], ['time', 'Time'],
    ['payment', 'Payment'], ['cashflow', 'Cashflow'], ['exclusions', 'Exclusions'], ['ewMitigation', 'Early warning mitigation (Project Overview)'], ['ceNote', 'Additional notes (optional)']
  ];
  const SECTION_LABELS = [
    ['ceQuotePosition', 'Implemented CE quotation position'], ['execEw', 'Exec summary: early warnings'], ['execTime', 'Exec summary: time'],
    ['execPayment', 'Exec summary: payment'], ['execCashflow', 'Exec summary: cashflow'], ['execExclusions', 'Exec summary: exclusions'],
    ['overviewEw', 'Overview: early warnings'], ['movementTable', 'Movement in cost (table)'], ['anticipatedChange', 'Anticipated change'],
    ['cashflow', 'Cashflow'], ['costProfile', 'Cost profile'], ['ceRegister', 'Appendix: CE register'], ['ewRegister', 'Appendix: EW register'], ['pence', 'Show pence']
  ];

  function vReports() {
    const p = S.p;
    const reps = p.reports.slice().sort((a, b) => b.no - a.no);
    const r = reps.find(x => x.id === S.reportId) || reps[0];
    if (r) S.reportId = r.id;
    const listHtml = reps.map(x => `<button type="button" class="rep-item ${r && x.id === r.id ? 'on' : ''}" data-action="goto-report" data-id="${x.id}">
      <b>Cost Report No ${esc(x.no)}</b><span class="muted">${fmt.dMed(x.date)}</span> <span class="pill ${x.status === 'issued' ? 'issued' : 'draft'}">${x.status === 'issued' ? 'Issued' : 'Draft'}</span></button>`).join('');
    const left = `<div class="rep-list"><button class="btn primary" data-action="new-report">New report</button>${listHtml}
      <button class="btn small" data-action="upload-reports" title="Read the Excel workbooks of reports already issued, so this tool carries on from them">Upload previous reports…</button>
      <button class="btn small" data-action="opening-report" title="For projects already running: record the last report you issued from Excel so the next one shows the movement">Record a previous report…</button></div>`;
    if (!r) {
      return `<div class="pagehead"><h1>Reports</h1></div><div class="rep-layout">${left}<div class="panel">
        <h2>No reports yet</h2>
        <p>Create Report No 1, or if this project already has reports issued from Excel, use <b>Record a previous report</b> first: enter its number and date, and the current data is frozen as that report's position. Then paste this period's registers and create the next report; the movement is worked out automatically.</p></div></div>`;
    }
    const issued = r.status === 'issued';
    const ctx = NEC.reportContext(p, r);
    ctx.S = Object.assign({}, NEC.DEFAULT_SECTIONS, p.reportDefaults.sections, r.sections);
    const auto = NEC.autoText(ctx);
    const dis = issued ? 'disabled' : '';
    const prev = ctx.prev;
    const narr = NARR.map(([k, l]) => {
      const edited = r.text && r.text[k] != null;
      return `<div class="narr"><div class="hd">${l} <span class="tag ${edited ? 'edited' : ''}">${edited ? 'Edited' : 'Automatic'}</span><span class="sp"></span>
        ${edited && !issued ? `<button class="btn small" data-action="reset-text" data-k="${k}">Reset to automatic</button>` : ''}</div>
        ${area(R('reports', r.id, `text.${k}`), edited ? r.text[k] : auto[k], 3, dis)}</div>`;
    }).join('');
    const moveRows = ctx.moves?.rows || [];
    const notes = moveRows.length ? `<details class="panel fold"><summary>Reasons for change (${moveRows.length})</summary>
      ${moveRows.map(m => `<div class="fld" style="margin-bottom:8px"><span>${esc(m.ref || m.group)} · ${esc(m.description || '')} · <b>${fmt.money(m.change, { dp: 0, pound: true, minus: true })}</b></span>${inp(R('reports', r.id, `notes.${m.key}`), r.notes?.[m.key], 'text', `placeholder="${esc(m.reason)}" ${dis}`)}</div>`).join('')}</details>` : '';
    const later = p.reports.filter(x => x.status === 'issued' && x.no > r.no).length;

    const editor = `<div>
      <div class="panel"><h2>Cost Report No ${esc(r.no)} <span class="pill ${issued ? 'issued' : 'draft'}">${issued ? 'Issued' : 'Draft'}</span></h2>
        <div class="grid2">
          ${field('Report number', inp(R('reports', r.id, 'no'), r.no, 'int', dis))}
          ${field('Report date (cut-off)', inp(R('reports', r.id, 'date'), r.date, 'date', dis), 'Items notified after this date fall into the next report.')}
        </div>
        <p class="muted" style="margin:10px 0">${prev ? `Period: after Report No ${prev.no} (${fmt.dMed(prev.date)}) up to ${fmt.dMed(r.date)}.` : 'No earlier issued report, so there is no period movement.'}
          ${issued ? ` Issued ${r.issuedAt ? new Date(r.issuedAt).toLocaleString('en-GB') : ''}; figures are frozen.` : ''}</p>
        <div class="toolbar">
          <button class="btn primary" data-action="print-report">Print / Save as PDF</button>
          ${issued ? `<button class="btn" data-action="reopen-report">Reopen for editing</button>` : `<button class="btn" data-action="issue-report">Issue report (freeze figures)</button><button class="btn danger" data-action="delete-report">Delete draft</button>`}
        </div>
        ${later && issued ? `<div class="note warn">${later} later report(s) compare against this one; reopening and changing it will change their movement figures.</div>` : ''}
      </div>
      <details class="panel fold" open><summary>Narrative</summary>${narr}</details>
      ${notes}
      <details class="panel fold"><summary>Sections to include</summary><div class="chks">${SECTION_LABELS.map(([k, l]) => chk(R('reports', r.id, `sections.${k}`), ctx.S[k], l, dis)).join('')}</div></details>
    </div>`;
    const preview = `<div class="preview-wrap"><div class="bar"><b>Preview</b><span class="sp"></span><button class="btn small" data-action="open-report">Open in new tab</button></div><iframe id="preview" class="preview" title="Report preview"></iframe></div>`;
    return `<div class="pagehead"><h1>Reports</h1></div>
      <div class="rep-layout">${left}<div class="rep-editor">${editor}${preview}</div></div>`;
  }

  const VIEWS = { dashboard: vDashboard, setup: vSetup, ces: vCes, ews: vEws, programme: vProgramme, payments: vPayments, cashflow: vCashflow, costs: vCosts, reports: vReports };

  // ---------------- report preview ----------------
  let pvTimer;
  function refreshPreview() {
    clearTimeout(pvTimer);
    pvTimer = setTimeout(async () => {
      const fr = document.getElementById('preview');
      if (!fr || !S.reportId) return;
      await flush();
      const y = safe(() => fr.contentWindow.scrollY) || 0;
      fr.onload = () => safe(() => fr.contentWindow.scrollTo(0, y));
      fr.src = `report.html?embed=1&p=${encodeURIComponent(S.p.id)}&r=${encodeURIComponent(S.reportId)}&t=${Date.now()}`;
    }, 250);
  }

  // ---------------- actions ----------------
  const newRow = {
    ces: () => ({ id: U.uid(), ref: `CE-${Math.max(0, ...S.p.ces.map(c => U.refNum(c.ref) || 0)) + 1}`, dateNotified: U.today(), status: 'Notified', quotation: null, implemented: null, forecastManual: null, description: '', updatedAt: new Date().toISOString() }),
    ews: () => ({ id: U.uid(), ref: `EW-${Math.max(0, ...S.p.ews.map(c => U.refNum(c.ref) || 0)) + 1}`, date: U.today(), status: 'Open', description: '', updatedAt: new Date().toISOString() }),
    valuations: () => ({ id: U.uid(), no: Math.max(0, ...S.p.valuations.map(v => v.no || 0)) + 1, assessmentDate: null, certifiedDate: null, gross: null, retention: null, net: null }),
    anticipatedChange: () => ({ id: U.uid(), ref: `AC-${S.p.anticipatedChange.length + 1}`, description: '', quotation: null, forecast: null, status: 'To agree' }),
    costLines: () => ({ id: U.uid(), ref: String(S.p.costLines.length + 1).padStart(2, '0'), description: '', budget: null, committed: null, forecast: null }),
    'projectCosts.fees': () => ({ id: U.uid(), description: '', amount: null })
  };

  const ACTIONS = {
    tab: el => { S.tab = el.dataset.tab; render(); window.scrollTo(0, 0); },
    'new-project': () => newProjectModal(),
    'open-project': () => openProjectModal(),
    'forget-project': async () => {
      if (!confirm('Remove this project from the list? The project file itself is not deleted.')) return;
      await flush();
      await api('POST', `/api/projects/${S.p.id}/forget`);
      S.p = null; await loadList(); render();
    },
    'toggle-ce-cols': () => { S.ceAll = !S.ceAll; render(); },
    'set-option': el => { S.p.option = el.dataset.opt; touch(); render(); },
    'add-band': () => { S.p.contract.shareBands.push({ from: null, to: null, share: 50 }); touch(); render(); },
    'del-band': el => { S.p.contract.shareBands.splice(+el.dataset.i, 1); touch(); render(); },
    'add-row': el => {
      const list = getPath(S.p, el.dataset.rlist);
      const row = newRow[el.dataset.rlist]();
      list.push(row);
      touch(); render();
      const first = main.querySelector(`[data-id="${row.id}"]`);
      if (first) { first.focus(); first.scrollIntoView({ block: 'center' }); }
    },
    'del-row': el => {
      const list = getPath(S.p, el.dataset.rlist);
      const i = list.findIndex(r => r.id === el.dataset.id);
      if (i < 0) return;
      if (['ces', 'ews', 'valuations'].includes(el.dataset.rlist) && !confirm('Delete this row?')) return;
      list.splice(i, 1); touch(); render();
    },
    import: el => importModal(el.dataset.type),
    'add-month': el => { S.p.cashflow.rows.push({ id: U.uid(), month: el.dataset.month, budget: 0, forecast: null }); S.p.cashflow.rows.sort((a, b) => (a.month < b.month ? -1 : 1)); touch(); render(); },
    'fill-months': () => {
      const p = S.p, gp = p.programme;
      const have = p.cashflow.rows.map(r => r.month).sort();
      const startD = have[0] || (p.valuations[0]?.assessmentDate) || gp.accessDate || gp.startDate;
      const endD = gp.plannedCompletion || gp.completionDate;
      if (!startD || !endD) return toast('Enter the Starting Date and Completion dates in Project setup first.');
      const start = startD.slice(0, 7), end = endD.slice(0, 7);
      const set = new Set(have);
      let added = 0;
      for (const m of U.monthRange(start, end)) if (!set.has(m)) { p.cashflow.rows.push({ id: U.uid(), month: m, budget: 0, forecast: null }); added++; }
      p.cashflow.rows.sort((a, b) => (a.month < b.month ? -1 : 1));
      touch(); render(); toast(`${added} month(s) added.`);
    },
    's-curve': () => {
      const p = S.p, asAt = U.today(), t = NEC.totals(p, asAt);
      let rows;
      try { rows = NEC.sCurveCashflow(p, asAt); } catch (e) { return toast(e.message); }
      const paid = rows.length && NEC.cashflow(p, asAt).some(r => r.actual != null);
      if (p.cashflow.rows.length && !confirm(`Replace the budget and forecast with S-curves?

Budget: ${money(t.budget)} to Completion at tender.
Forecast: ${paid ? 'actual payments to date, then the rest of ' : ''}${money(t.cashflowTotal)} to planned Completion.

You can edit any month afterwards.`)) return;
      const old = Object.fromEntries(p.cashflow.rows.map(r => [r.month, r]));
      p.cashflow.rows = rows.map(r => ({ id: old[r.month]?.id || U.uid(), month: r.month, budget: r.budget, forecast: r.forecast }));
      touch(); render(); toast('Cashflow set to an S-curve. Edit any month as needed.');
    },
    'auto-forecast': () => {
      const p = S.p;
      const t = NEC.totals(p, U.today());
      if (!confirm(`Rebalance the forecast: actuals to date, then the rest of ${money(t.cashflowTotal)} over the remaining months in the shape of the current forecast?`)) return;
      const rows = NEC.autoForecast(p, U.today());
      const old = Object.fromEntries(p.cashflow.rows.map(r => [r.month, r]));
      p.cashflow.rows = rows.map(r => ({ id: old[r.month]?.id || U.uid(), month: r.month, budget: r.budget, forecast: r.forecast }));
      touch(); render(); toast('Forecast rebuilt.');
    },
    'new-report': () => {
      const p = S.p;
      const no = Math.max(0, ...p.reports.map(r => r.no || 0)) + 1;
      const r = { id: U.uid(), no, date: U.today(), status: 'draft', sections: U.clone(p.reportDefaults.sections), text: {}, notes: {} };
      p.reports.push(r);
      S.reportId = r.id; S.tab = 'reports';
      touch(); render();
    },
    'goto-report': el => { S.reportId = el.dataset.id; S.tab = 'reports'; render(); },
    'opening-report': () => openingModal(),
    'upload-reports': () => uploadReportsModal(),
    'upload-certs': () => uploadCertsModal(),
    'prog-apply': () => applyProgramme(),
    'scheme-split': () => {
      const inpF = document.createElement('input');
      inpF.type = 'file'; inpF.accept = '.xlsx,.xlsm';
      inpF.onchange = async () => {
        const f = inpF.files[0];
        if (!f) return;
        try {
          const sp = await History.readSplit(await f.arrayBuffer());
          if (!sp) return toast('No scheme columns (e.g. "Final Account Forecast DFR") were found in that workbook.');
          const n = History.applySplit(S.p, sp);
          safe(() => NEC.syncActuals(S.p, U.today()));
          touch(); render();
          toast(`Split into ${sp.schemes.join(' and ')}: forecasts by month, and payments on ${n} valuation${n === 1 ? '' : 's'}.`);
        } catch (e) { toast(e.message); }
      };
      inpF.click();
    },
    'prog-cancel': () => { S.prog = {}; render(); },
    'issue-report': () => {
      const r = curReport();
      if (!confirm(`Issue Cost Report No ${r.no} dated ${fmt.dMed(r.date)}?\n\nThis freezes its figures. The next report will show movement from this one.`)) return;
      issue(r);
      touch(); render(); toast(`Report No ${r.no} issued.`);
    },
    'reopen-report': () => {
      const r = curReport();
      if (!confirm(`Reopen Report No ${r.no}? Its frozen figures are discarded and it will show live data again until you re-issue it.`)) return;
      r.status = 'draft'; r.snapshot = null; r.issuedAt = null;
      touch(); render();
    },
    'delete-report': () => {
      const r = curReport();
      if (!confirm(`Delete draft Report No ${r.no}?`)) return;
      S.p.reports = S.p.reports.filter(x => x.id !== r.id);
      S.reportId = null; touch(); render();
    },
    'reset-text': el => { const r = curReport(); delete r.text[el.dataset.k]; touch(); render(); },
    'print-report': async () => { await flush(); window.open(`report.html?p=${encodeURIComponent(S.p.id)}&r=${encodeURIComponent(S.reportId)}&print=1`, '_blank'); },
    'open-report': async () => { await flush(); window.open(`report.html?p=${encodeURIComponent(S.p.id)}&r=${encodeURIComponent(S.reportId)}`, '_blank'); },
    'close-modal': () => closeModal()
  };
  const curReport = () => S.p.reports.find(r => r.id === S.reportId);

  function issue(r) {
    const data = U.clone(S.p);
    delete data.reports; delete data.importMaps; delete data.statusMaps; delete data._rev;
    r.snapshot = { data, summary: NEC.summary(S.p, r.date) };
    r.status = 'issued';
    r.issuedAt = new Date().toISOString();
  }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    if (el.closest('#modal') && MODAL_ACTIONS[el.dataset.action]) return MODAL_ACTIONS[el.dataset.action](el);
    const f = ACTIONS[el.dataset.action];
    if (f) { e.preventDefault(); f(el); }
  });

  // ---------------- modals ----------------
  const modal = document.getElementById('modal');
  function openModal(html, narrow) {
    modal.innerHTML = `<div class="card ${narrow ? 'narrow' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    modal.hidden = false;
    const f = modal.querySelector('[autofocus]');
    if (f) f.focus();
  }
  function closeModal() { modal.hidden = true; modal.innerHTML = ''; S.imp = null; }
  modal.addEventListener('mousedown', e => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

  function newProjectModal() {
    openModal(`<h2>New project</h2>
      <div class="grid2" style="grid-template-columns:1fr">
        ${field('Project name', '<input id="np-name" autofocus placeholder="e.g. Town Centre Highway Improvements">')}
        ${field('NEC main Option', `<select id="np-opt">${Object.values(NEC.OPTIONS).map(o => `<option value="${o.code}">Option ${o.code} - ${esc(o.short)}</option>`).join('')}</select>`)}
        ${field('Save the project file in this folder (optional)', '<input id="np-folder" placeholder="e.g. C:\\Users\\you\\Volos Ltd\\...\\7.9 Cost Reports">', 'Paste the folder path from File Explorer (click the address bar, Ctrl+C). Saving it in the SharePoint project folder lets colleagues open the same project. Leave blank to keep it in this app\'s data folder.')}
      </div>
      <div class="actions"><button class="btn" data-action="close-modal">Cancel</button><button class="btn primary" data-action="create-project">Create project</button></div>`, true);
  }
  function openProjectModal() {
    openModal(`<h2>Open a project file</h2>
      <p class="muted">Open a <b>.costreport.json</b> file a colleague created, for example in the project's SharePoint folder. In File Explorer, hold Shift, right-click the file and choose "Copy as path", then paste it here.</p>
      ${field('File path', '<input id="op-file" autofocus placeholder="C:\\...\\Project.costreport.json">')}
      <div class="actions"><button class="btn" data-action="close-modal">Cancel</button><button class="btn primary" data-action="do-open-project">Open</button></div>`, true);
  }
  function openingModal() {
    const no = Math.max(0, ...S.p.reports.map(r => r.no || 0)) + 1;
    openModal(`<h2>Record a previous report</h2>
      <p>Use this when moving a running project over from Excel. The project data <b>as it stands now</b> is frozen as that report's position, so do this <b>before</b> you paste this period's registers.</p>
      <div class="note">Tip: paste the CE register from the last issued Excel report first (copy the register range in Excel and paste it on the Compensation events tab), then record it here.</div>
      <div class="grid2">${field('Report number', `<input id="or-no" type="number" value="${no}" autofocus>`)}${field('Report date', `<input id="or-date" type="date" value="${U.today()}">`)}</div>
      <div class="actions"><button class="btn" data-action="close-modal">Cancel</button><button class="btn primary" data-action="do-opening">Record as issued</button></div>`, true);
  }
  // ---- previous reports issued from the Excel template ----
  function uploadReportsModal() {
    S.hist = { results: [], busy: null };
    drawHistory();
  }
  function drawHistory() {
    const H = S.hist, money = v => (v == null ? '–' : '£' + Math.round(v).toLocaleString('en-GB'));
    let body;
    if (H.busy) body = `<div class="paste-zone"><b>${esc(H.busy)}</b></div>`;
    else if (!H.results.length) {
      body = `<p class="muted">Drop the Excel workbooks of the reports already issued (one per report, any order). Each is read back into the position at that report (CE register, valuations, cashflow, contract details and dates) and recorded as issued, so the next report here carries on from the last one.</p>
        <div class="paste-zone" id="histZone" tabindex="0"><b>Drop the report workbooks here</b><br><span>.xlsx · or <label class="link">browse<input type="file" id="histFile" accept=".xlsx,.xlsm" multiple hidden></label></span></div>`;
    } else {
      const rows = H.results.map(r => r.error
        ? `<tr><td colspan="5" style="color:var(--bad)">${esc(r.name)}: ${esc(r.error)}</td></tr>`
        : `<tr><td><b>No ${r.no}</b></td><td>${esc(r.date.split('-').reverse().join('/'))}</td><td>${r.data.ces.length}</td><td>${money(r.summary.totals.prices)}</td>
            <td>${r.stated.prices == null ? '<span class="muted">–</span>' : Math.abs(r.summary.totals.prices - r.stated.prices) < 1 ? '<span style="color:var(--good)">✓ matches the report</span>' : `<span style="color:var(--bad)">report says ${money(r.stated.prices)}</span>`}
            ${r.slips.length ? `<div class="muted" style="font-size:12px">Issued with the report's own forecast for ${r.slips.map(x => esc(x.ref)).join(', ')} (${money(r.slips.reduce((a, x) => a + x.issued - x.register, 0))} different from the register)</div>` : ''}</td></tr>`).join('');
      const ok = H.results.filter(r => !r.error);
      const clash = ok.filter(r => S.p.reports.some(x => x.no === r.no && !x.imported));
      body = `<div class="tablewrap"><table class="data"><thead><tr><th>Report</th><th>Date</th><th>CEs</th><th>Anticipated total</th><th>Check</th></tr></thead><tbody>${rows}</tbody></table></div>
        ${clash.length ? `<div class="note warn">Reports ${clash.map(r => r.no).join(', ')} already exist here and will be replaced.</div>` : ''}
        <p class="muted" style="font-size:12.5px">The project is then set to the position at the latest report (No ${Math.max(...ok.map(r => r.no))}). The workbooks hold early warning counts but not the register, so import the EW register from CEMAR for the current position.</p>`;
    }
    const can = H.results.some(r => !r.error) && !H.busy;
    openModal(`<h2>Upload previous reports</h2>${body}
      <div class="actions">${H.results.length ? '<button class="btn ghost" data-action="hist-reset">Choose different files</button>' : ''}<span class="sp"></span><button class="btn" data-action="close-modal">Cancel</button>${can ? '<button class="btn primary" data-action="hist-apply">Add these reports</button>' : ''}</div>`);
    const zone = document.getElementById('histZone'), file = document.getElementById('histFile');
    if (zone) {
      zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('over'); });
      zone.addEventListener('dragleave', () => zone.classList.remove('over'));
      zone.addEventListener('drop', e => { e.preventDefault(); readHistory([...e.dataTransfer.files]); });
    }
    if (file) file.addEventListener('change', () => readHistory([...file.files]));
  }
  async function readHistory(files) {
    const H = S.hist;
    const xl = files.filter(f => /\.xls[xm]$/i.test(f.name));
    if (!xl.length) return toast(files.some(f => /\.pdf$/i.test(f.name)) ? 'Use the Excel workbook saved with each report: the PDF doesn\'t hold the CE register in a form that can be read back.' : 'Drop the .xlsx workbooks of the reports.');
    H.results = [];
    for (const [i, f] of xl.entries()) {
      H.busy = `Reading ${i + 1} of ${xl.length}: ${f.name}`; drawHistory();
      try { H.results.push(await History.readWorkbook(await f.arrayBuffer(), f.name, S.p)); } catch (e) { H.results.push({ name: f.name, error: e.message }); }
    }
    H.results.sort((a, b) => (a.no || 0) - (b.no || 0));
    H.busy = null; drawHistory();
  }
  function applyHistory() {
    const ok = S.hist.results.filter(r => !r.error).sort((a, b) => a.no - b.no);
    for (const r of ok) {
      S.p.reports = S.p.reports.filter(x => x.no !== r.no);
      const data = U.clone(r.data);
      delete data.reports; delete data.importMaps; delete data.statusMaps; delete data._rev;
      S.p.reports.push({ id: U.uid(), no: r.no, date: r.date, status: 'issued', sections: U.clone(S.p.reportDefaults.sections), text: {}, notes: {}, opening: true, imported: true,
        snapshot: { data, summary: r.summary }, issuedAt: new Date().toISOString() });
    }
    // The project now stands at the latest report.
    const last = ok[ok.length - 1];
    if (last) {
      for (const k of ['ces', 'valuations', 'option', 'client', 'clientContact', 'pm', 'contractor']) S.p[k] = U.clone(last.data[k]);
      S.p.cashflow.rows = U.clone(last.data.cashflow.rows);
      for (const k of ['schemesText', 'splitActuals']) if (last.data.cashflow[k] != null) S.p.cashflow[k] = U.clone(last.data.cashflow[k]);
      S.p.contract = U.clone(last.data.contract);
      S.p.programme = U.clone(last.data.programme);
    }
    S.p.reports.sort((a, b) => a.no - b.no);
    closeModal(); S.reportId = null; touch(); render();
    toast(`${ok.length} previous report${ok.length === 1 ? '' : 's'} added. The next report will be No ${(last?.no || 0) + 1}.`);
  }

  // ---- payment certificates (PDF) ----
  function uploadCertsModal() {
    S.certs = { results: [], busy: null };
    drawCerts();
  }
  // Does a certificate's title look like this project? (Shares a meaningful word with the project's name.)
  function sameProject(title) {
    if (!title) return true;
    const words = s => new Set(String(s).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !/^(the|and|road|scheme|works|project|phase|stage|contract|improvements?)$/.test(w)));
    const a = words(title), b = words([S.p.name, S.p.reportTitle, S.p.ref].join(' '));
    return !a.size || !b.size || [...a].some(w => b.has(w));
  }
  function drawCerts() {
    const C = S.certs, m2 = v => (v == null ? '<span class="muted">–</span>' : fmt.money(v, { dp: 2, pound: true, minus: true }));
    let body;
    if (C.busy) body = `<div class="paste-zone"><b>${esc(C.busy)}</b></div>`;
    else if (!C.results.length) {
      body = `<p class="muted">Drop the payment certificates (PDF), as many as you like, in any order. Each one's number, assessment date, value of work done to date, retention and the total certified are read and added to Payments (a certificate already there is updated). The cashflow's actual payments and the report follow.</p>
        <div class="paste-zone" id="certZone" tabindex="0"><b>Drop the payment certificates here</b><br><span>.pdf · or <label class="link">browse<input type="file" id="certFile" accept=".pdf" multiple hidden></label></span></div>`;
    } else {
      const have = new Map(S.p.valuations.map(v => [v.no, v]));
      const rows = C.results.map(r => r.error
        ? `<tr><td colspan="8" class="neg">${esc(r.name)}: ${esc(r.error)}</td></tr>`
        : `<tr><td><b>${r.no ?? '?'}</b>${have.has(r.no) ? '<div class="muted" style="font-size:11.5px">updates</div>' : ''}</td><td>${esc(fmt.dMed ? fmt.dMed(r.assessmentDate) : r.assessmentDate || '–')}</td><td>${esc(r.certifiedDate ? fmt.dMed(r.certifiedDate) : '–')}</td>
            <td class="num">${m2(r.gross)}</td><td class="num">${m2(r.retention)}</td><td class="num"><b>${m2(r.net)}</b></td><td class="num">${m2(r.thisCert)}</td>
            <td>${r.warnings.length ? r.warnings.map(w => `<div class="neg" style="font-size:12px">${esc(w)}</div>`).join('') : '<span class="pos">✓ adds up</span>'}</td></tr>`).join('');
      body = `<div class="tablewrap" style="max-height:52vh"><table class="data"><thead><tr><th>Cert</th><th>Assessed</th><th>Certified</th><th class="num">Work done to date</th><th class="num">Retention</th><th class="num">Certified to date</th><th class="num">This certificate</th><th>Check</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="muted" style="font-size:12.5px">Figures are before VAT. "Certified to date" is what the cashflow's actual payments use.</p>`;
    }
    const ok = C.results.filter(r => !r.error && r.no != null);
    const can = ok.length && !C.busy;
    openModal(`<h2>Upload payment certificates</h2>${body}
      <div class="actions">${C.results.length ? '<button class="btn ghost" data-action="certs-reset">Choose different files</button>' : ''}<span class="sp"></span><button class="btn" data-action="close-modal">Cancel</button>${can ? `<button class="btn primary" data-action="certs-apply">Add ${ok.length} certificate${ok.length === 1 ? '' : 's'}</button>` : ''}</div>`);
    const zone = document.getElementById('certZone'), file = document.getElementById('certFile');
    if (zone) {
      zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('over'); });
      zone.addEventListener('dragleave', () => zone.classList.remove('over'));
      zone.addEventListener('drop', e => { e.preventDefault(); readCerts([...e.dataTransfer.files]); });
    }
    if (file) file.addEventListener('change', () => readCerts([...file.files]));
  }
  async function readCerts(files) {
    const C = S.certs;
    const pdfs = files.filter(f => /\.pdf$/i.test(f.name));
    if (!pdfs.length) return toast('Drop the payment certificates as PDF files.');
    C.results = [];
    for (const [i, f] of pdfs.entries()) {
      C.busy = `Reading ${i + 1} of ${pdfs.length}: ${f.name}`; drawCerts();
      try {
        const r = await Certs.read(f, msg => { C.busy = `${f.name}: ${msg}`; drawCerts(); });
        if (!sameProject(r.title)) r.warnings.unshift(`Is this for another project? It says "${r.title}".`);
        C.results.push(r);
      } catch (e) { C.results.push({ name: f.name, error: e.message }); }
    }
    C.results.sort((a, b) => (a.no ?? 1e9) - (b.no ?? 1e9));
    Certs.crossCheck(C.results.filter(r => !r.error), S.p.valuations);
    C.busy = null; drawCerts();
  }
  function applyCerts() {
    const ok = S.certs.results.filter(r => !r.error && r.no != null);
    let added = 0, updated = 0;
    for (const r of ok) {
      const fields = { assessmentDate: r.assessmentDate, certifiedDate: r.certifiedDate, gross: r.gross, retention: r.retention ?? 0, net: r.net };
      for (const k of Object.keys(fields)) if (fields[k] == null) delete fields[k];
      const cur = S.p.valuations.find(v => v.no === r.no);
      const known = r.assessmentDate && S.p.cashflow.splitActuals?.[r.assessmentDate.slice(0, 7)];
      if (known) fields.split = { ...known };
      if (cur) { Object.assign(cur, fields); if (!cur.notes || /cashflow sheet/.test(cur.notes)) cur.notes = r.name; updated++; }
      else { S.p.valuations.push({ id: U.uid(), no: r.no, assessmentDate: null, certifiedDate: null, gross: null, retention: 0, net: null, ...fields, notes: r.name }); added++; }
    }
    S.p.valuations.sort((a, b) => (a.no || 0) - (b.no || 0));
    // The cashflow's actual payments follow the valuations.
    safe(() => NEC.syncActuals(S.p, U.today()));
    closeModal(); touch(); render();
    toast(`${added ? `${added} added` : ''}${added && updated ? ', ' : ''}${updated ? `${updated} updated` : ''}. The cashflow and report now use these payments.`);
  }

  function conflictModal() {
    openModal(`<h2>Project changed elsewhere</h2>
      <p>Someone else (or another browser tab) saved this project since you opened it, for example via the shared SharePoint folder. Your latest changes have not been saved.</p>
      <div class="actions"><button class="btn" data-action="conflict-reload">Load their version (lose my changes)</button><button class="btn primary" data-action="conflict-overwrite">Keep my version (overwrite)</button></div>`, true);
  }

  const MODAL_ACTIONS = {
    'close-modal': () => closeModal(),
    'create-project': async () => {
      const name = document.getElementById('np-name').value.trim();
      if (!name) return toast('Enter a project name.');
      const p = NEC.newProject(name);
      p.option = document.getElementById('np-opt').value;
      try {
        const r = await api('POST', '/api/projects', { project: p, folder: document.getElementById('np-folder').value });
        closeModal(); await loadList(); S.tab = 'setup'; await openProject(r.id);
        toast('Project created. Fill in the setup, then paste your registers.');
      } catch (e) { toast('Could not create: ' + e.message); }
    },
    'do-open-project': async () => {
      try {
        const r = await api('POST', '/api/projects/open', { file: document.getElementById('op-file').value });
        closeModal(); await loadList(); await openProject(r.id);
      } catch (e) { toast(e.message); }
    },
    'certs-apply': () => applyCerts(),
    'certs-reset': () => { S.certs.results = []; drawCerts(); },
    'hist-apply': () => applyHistory(),
    'hist-reset': () => { S.hist.results = []; drawHistory(); },
    'do-opening': () => {
      const no = parseInt(document.getElementById('or-no').value, 10);
      const date = document.getElementById('or-date').value;
      if (!no || !date) return toast('Enter the report number and date.');
      const r = { id: U.uid(), no, date, status: 'draft', sections: U.clone(S.p.reportDefaults.sections), text: {}, notes: {}, opening: true };
      S.p.reports.push(r);
      issue(r);
      S.reportId = r.id; closeModal(); touch(); render();
      toast(`Report No ${no} recorded as the opening position.`);
    },
    'conflict-reload': async () => { S.dirty = false; closeModal(); await openProject(S.p.id); },
    'conflict-overwrite': async () => { closeModal(); await save(true); },
    'imp-apply': () => applyImport(),
    'imp-reset': () => { S.imp.parsed = null; drawImport(); }
  };

  // ---------------- paste import ----------------
  function importModal(type) {
    let source = 'CEMAR';
    try { source = localStorage.getItem('cr.source') || 'CEMAR'; } catch { /* ignore */ }
    S.imp = { type, source, parsed: null, map: {}, statusMap: {} };
    drawImport();
  }
  function drawImport() {
    const im = S.imp, def = Importer.TYPES[im.type];
    let body = '';
    if (!im.parsed) {
      body = `<p class="muted">${im.type === 'cashflow' ? "Use the Contractor's cashflow spreadsheet." : `Export the ${esc(def.label.toLowerCase())} register from ${esc(im.source === 'Other' ? 'your system' : im.source)} to Excel.`} Columns are matched automatically and remembered for next time.</p>
        <div class="paste-zone" id="pasteZone" contenteditable="true" tabindex="0" autofocus>
          <b>Drop the .xlsx or .csv file, or screenshots of the register</b><br><span>or <label class="link" contenteditable="false">browse<input type="file" id="impFile" accept=".xlsx,.xlsm,.csv,.txt,.tsv,.png,.jpg,.jpeg,.bmp,.webp" multiple hidden></label> · or copy cells in Excel and press Ctrl+V · or take a screenshot (Win+Shift+S) and press Ctrl+V</span>
        </div>`;
    } else {
      const pr = im.parsed;
      const ex = h => { const i = pr.headers.indexOf(h); const v = pr.rows.find(r => r[i])?.[i]; return v ? esc(v) : ''; };
      const opts = h => `<option value="">— not imported —</option>` + pr.headers.map(x => `<option${x === h ? ' selected' : ''}>${esc(x)}</option>`).join('');
      const mapRows = def.fields.map(f => `<div>${esc(f.label)}${f.req ? ' *' : ''}</div><select data-imp-map="${f.k}">${opts(im.map[f.k])}</select><div class="ex">${im.map[f.k] ? ex(im.map[f.k]) : ''}</div>`).join('');
      let statusHtml = '';
      if (im.type === 'ces' && im.map.status) {
        const i = pr.headers.indexOf(im.map.status);
        const raws = [...new Set(pr.rows.map(r => (r[i] || '').trim()))].filter(Boolean).slice(0, 30);
        statusHtml = `<h3 style="margin:14px 0 6px;font-size:14px">Status mapping</h3><div class="mapgrid"><div class="hdr">Status in ${esc(im.source)}</div><div class="hdr">Treat as</div><div></div>
          ${raws.map(rw => `<div>${esc(rw)}</div><select data-imp-status="${esc(rw)}">${NEC.CE_STATUSES.map(s => `<option${(im.statusMap[rw] || NEC.guessCeStatus(rw)) === s ? ' selected' : ''}>${s}</option>`).join('')}</select><div></div>`).join('')}</div>`;
      }
      const rows = Importer.mapRows(im.type, pr, im.map, im.statusMap);
      const plan = Importer.plan(S.p, im.type, rows);
      const ok = !def.fields.filter(f => f.req).some(f => !im.map[f.k]);
      const sample = [...plan.add.slice(0, 5).map(r => `<li><b>New</b> ${esc(r.ref ?? r.no ?? r.month)} ${esc(r.description || '')}</li>`),
        ...plan.update.slice(0, 8).map(u => `<li><b>Update</b> ${esc(u.r.ref ?? u.r.no ?? u.r.month)}: ${u.changed.map(f => esc(def.fields.find(x => x.k === f)?.label || f)).join(', ')}</li>`)].join('');
      body = `${im.fromImage ? '<div class="note warn">Read from a screenshot. Check the references and figures against the screen before importing.</div>' : ''}<p class="muted">${im.fileName ? `${esc(im.fileName)}: ` : ''}${pr.rows.length} rows, ${pr.headers.length} columns. Check the matches below.</p>
        <div class="mapgrid"><div class="hdr">Field</div><div class="hdr">Column in your paste</div><div class="hdr">First value</div>${mapRows}</div>
        ${statusHtml}
        <div class="summary-line"><span><b>${plan.add.length}</b> new</span><span><b>${plan.update.length}</b> updated</span><span><b>${plan.same}</b> unchanged</span><span><b>${pr.rows.length - rows.length}</b> skipped (no reference or totals)</span></div>
        ${sample ? `<ul class="muted" style="margin:0;padding-left:18px;font-size:13px">${sample}</ul>` : ''}
        ${!ok ? '<div class="note warn">Choose the column that holds the reference before importing.</div>' : ''}
        <p class="muted" style="font-size:12.5px">Rows already in the project but not in this paste are left alone. Your own budget forecasts and notes are only replaced if you map a column to them.</p>`;
    }
    openModal(`<h2>Import ${esc(def.label.toLowerCase())}</h2>
      <div class="toolbar"><label class="chk muted">From <select data-imp-source>${['CEMAR', 'Contract Bee', 'Excel', 'Other'].map(s => `<option${s === im.source ? ' selected' : ''}>${s}</option>`).join('')}</select></label></div>
      ${body}
      <div class="actions">${im.parsed ? '<button class="btn ghost" data-action="imp-reset">Use a different file</button>' : ''}<span class="sp"></span><button class="btn" data-action="close-modal">Cancel</button>
      ${im.parsed ? '<button class="btn primary" data-action="imp-apply">Import</button>' : ''}</div>`);
    const zone = document.getElementById('pasteZone');
    if (zone) {
      zone.focus();
      zone.addEventListener('paste', e => {
        e.preventDefault();
        // A screenshot on the clipboard (Win+Shift+S) is read as a table.
        const shots = [...e.clipboardData.files].filter(f => /^image\//.test(f.type));
        if (shots.length) return readShots(shots);
        const html = e.clipboardData.getData('text/html');
        const text = e.clipboardData.getData('text/plain');
        gotTable(Importer.parse({ html, text }, S.imp.type));
      });
      zone.addEventListener('keydown', e => { if (!(e.ctrlKey || e.metaKey) && e.key.length === 1) e.preventDefault(); });
      zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('over'); });
      zone.addEventListener('dragleave', () => zone.classList.remove('over'));
      zone.addEventListener('drop', e => {
        e.preventDefault(); zone.classList.remove('over');
        const all = [...e.dataTransfer.files], shots = all.filter(f => /^image\//.test(f.type));
        if (shots.length) readShots(shots); else if (all[0]) readImportFile(all[0]);
      });
    }
    const file = document.getElementById('impFile');
    if (file) file.addEventListener('change', () => { const all = [...file.files], shots = all.filter(f => /^image\//.test(f.type)); if (shots.length) readShots(shots); else if (all[0]) readImportFile(all[0]); });
  }
  // Screenshots of the register: read the text and rebuild the table, then the usual column matching.
  async function readShots(files) {
    const zone = document.getElementById('pasteZone');
    const say = m => { if (zone) zone.innerHTML = `<b>${esc(m)}</b><br><span>The first screenshot takes a little longer while the text reader starts.</span>`; };
    say('Reading the screenshot…');
    try {
      const text = await Ocr.read(files, say);
      S.imp.fileName = files.length > 1 ? `${files.length} screenshots` : 'Screenshot';
      S.imp.fromImage = true;
      gotTable(Importer.parse({ text }, S.imp.type));
    } catch (e) { toast('Could not read the screenshot: ' + e.message); drawImport(); }
  }
  async function readImportFile(f) {
    try { S.imp.fileName = f.name; S.imp.fromImage = false; gotTable(await Importer.parseFile(f, S.imp.type)); } catch (e) { toast(e.message); }
  }
  function gotTable(parsed) {
    if (!parsed || !parsed.rows.length) return toast("Couldn't find a table in what was pasted. Try selecting from the column headings to the last row.");
    const im = S.imp;
    im.parsed = parsed;
    im.map = Importer.guessMap(im.type, parsed.headers, S.p.importMaps[`${im.source}:${im.type}`], parsed.rows);
    im.statusMap = Object.assign({}, S.p.statusMaps[im.source]);
    drawImport();
  }
  function onModalChange(e) {
    const el = e.target, im = S.imp;
    if (!im) return;
    if (el.matches('[data-imp-source]')) {
      im.source = el.value;
      try { localStorage.setItem('cr.source', im.source); } catch { /* ignore */ }
      if (im.parsed) { im.map = Importer.guessMap(im.type, im.parsed.headers, S.p.importMaps[`${im.source}:${im.type}`], im.parsed.rows); im.statusMap = Object.assign({}, S.p.statusMaps[im.source]); }
    } else if (el.dataset.impMap) im.map[el.dataset.impMap] = el.value || undefined;
    else if (el.dataset.impStatus) im.statusMap[el.dataset.impStatus] = el.value;
    else return;
    drawImport();
  }
  function applyImport() {
    const im = S.imp, def = Importer.TYPES[im.type];
    if (def.fields.filter(f => f.req).some(f => !im.map[f.k])) return toast('Choose the reference column first.');
    const rows = Importer.mapRows(im.type, im.parsed, im.map, im.statusMap);
    S.p.importMaps[`${im.source}:${im.type}`] = im.map;
    S.p.statusMaps[im.source] = Object.assign({}, S.p.statusMaps[im.source], im.statusMap);
    const res = Importer.apply(S.p, im.type, rows, im.source);
    closeModal(); touch(); render();
    toast(`Imported from ${im.source}: ${res.added} new, ${res.updated} updated, ${res.same} unchanged.`);
  }

  // ---------------- misc ----------------
  let toastTimer;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 4200);
  }

  window.addEventListener('beforeunload', e => { if (S.dirty || S.saving) { save(); e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); });

  (async function start() {
    if (HOST) {
      document.body.classList.add('embed');
      try { await loadList(); await openProject(S.list[0].id); if (S.dirty) save(); } catch (e) { main.innerHTML = `<div class="panel">Could not open the cost report: ${esc(e.message)}</div>`; }
      return;
    }
    try { await loadList(); } catch (e) { main.innerHTML = `<div class="panel">Could not reach the local server: ${esc(e.message)}</div>`; return; }
    let last = null;
    try { last = localStorage.getItem('cr.last'); } catch { /* ignore */ }
    const id = S.list.find(x => x.id === last && !x.missing)?.id || S.list.find(x => !x.missing)?.id;
    if (id) await openProject(id); else render();
  })();
})();
