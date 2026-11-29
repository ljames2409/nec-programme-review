// NEC Programme Review - app shell. Runs against the desktop server, or the in-browser engine on the web.
(function () {
  const { fd } = Report;
  // Plain HTML escaping (the report's own escape also reformats dates, which would break date inputs).
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const main = document.getElementById('main');
  const S = { state: null, p: null, tab: 'review', review: null, busy: false, nr: null, cd: null, docBusy: null };

  // ---------- theme ----------
  const THEME_KEY = 'pr.theme';
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    const b = document.getElementById('themeBtn');
    if (b) { b.title = t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'; b.innerHTML = t === 'dark' ? ICON.sun : ICON.moon; }
  }
  function initTheme() {
    let t = null;
    try { t = localStorage.getItem(THEME_KEY); } catch { /* ignore */ }
    if (!t) t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    applyTheme(t);
  }
  function toggleTheme() {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, t); } catch { /* ignore */ }
    applyTheme(t);
  }

  const ICON = {
    sun: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    moon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    upload: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>',
    doc: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
    info: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    cal: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>',
    scale: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M7 21h10M5 7h14M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/></svg>'
  };

  // ---------- server (desktop) or in-browser engine (web version) ----------
  const WEB = !!window.LocalAPI;
  const FORMATS = WEB ? 'P6 .xer · MS Project .xml · PDF' : 'P6 .xer · MS Project .mpp / .xml · PDF';
  async function api(method, url, body, raw) {
    if (WEB) return window.LocalAPI.request(method, url, body);
    const r = await fetch(url, {
      method, cache: 'no-store',
      headers: raw ? { 'X-Programme-Review': '1' } : { 'Content-Type': 'application/json', 'X-Programme-Review': '1' },
      body: raw ? body : body ? JSON.stringify(body) : undefined
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j;
  }
  const upload = (file, kind) => api('POST', `/api/projects/${S.p.id}/files?kind=${kind}&name=${encodeURIComponent(file.name)}`, file, true);

  let saveTimer;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const { reviews, documents, ...p } = S.p;
      try { await api('PUT', `/api/projects/${S.p.id}`, p); } catch (e) { toast('Not saved: ' + e.message); }
    }, 400);
  }

  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const size = n => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
  const terms = () => S.state.contracts[S.p.contract] || {};
  const freshReview = () => {
    const type = S.p?.accepted || S.p?.reviews?.length ? 'revised' : 'first';
    return { file: null, narratives: [], compare: defaultCompare(type), meta: { type, reference: '', submittedDate: today(), narrative: false, implementedCEs: '', ceRef: '', dividingDate: '', quotedDelay: '' } };
  };

  async function loadState() { S.state = await api('GET', '/api/state'); }
  async function openProject(id) {
    S.p = await api('GET', `/api/projects/${id}`);
    S.p.scope = S.p.scope || {};
    S.p.documents = S.p.documents || [];
    try { localStorage.setItem('pr.last', id); } catch { /* ignore */ }
    if (!S.nr || S.nr.pid !== id) { S.nr = { pid: id, ...freshReview() }; S.cd = null; }
  }
  async function loadContractData() {
    try { S.cd = S.p.documents.length ? await api('GET', `/api/projects/${S.p.id}/contract-data`) : null; } catch { S.cd = null; }
  }

  const route = () => { const m = location.hash.match(/^#\/r\/(\w+)/); return m ? m[1] : null; };
  window.addEventListener('hashchange', () => render());

  // ---------- render ----------
  function render() {
    renderTop();
    const rid = route();
    if (rid && S.p) return renderReview(rid);
    if (!S.p) { main.innerHTML = vWelcome(); bindDrops(); return; }
    main.innerHTML = S.tab === 'project' ? vProject() : vReview();
    bindDrops();
  }

  function renderTop() {
    const sel = document.getElementById('projSel');
    sel.innerHTML = (S.p ? '' : '<option value="">Choose a project…</option>') +
      S.state.projects.map(p => `<option value="${p.id}"${S.p?.id === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('') +
      '<option disabled>──────────</option><option value="__new">＋ New project…</option>';
    document.getElementById('tabs').innerHTML = S.p && !route()
      ? [['review', 'Review'], ['project', 'Project']].map(([k, l]) => `<button data-action="tab" data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${l}</button>`).join('')
      : '';
  }

  function vWelcome() {
    return `<div class="welcome">
      <div class="hero-badge">NEC4 · NEC3 · ECC · ECS · TSC · PSC</div>
      <h1>Programme reviews,<br><span class="grad">done properly.</span></h1>
      <p>Check a Contractor's programme against the contract and its documents, and get a detailed acceptance report with a draft response. ${WEB ? 'Your projects and documents stay in this browser and are never uploaded.' : 'Everything runs on this PC.'}</p>
      <button class="btn primary big" data-action="new-project">Set up a project</button>
      <div class="features">
        <div><span class="ic">${ICON.scale}</span><b>Clauses 31, 32 and 62.2</b><span>First, revised and CE quotation programmes</span></div>
        <div><span class="ic">${ICON.doc}</span><b>Contract documents</b><span>Contract Data and Scope read for you</span></div>
        <div><span class="ic">${ICON.check}</span><b>P6, MS Project or PDF</b><span>Compared with any earlier programme</span></div>
      </div></div>`;
  }

  const fld = (label, control) => `<label class="fld"><span>${label}</span>${control}</label>`;
  const fileRow = (f, action, i = '') => `<div class="file"><span class="ext">${esc(f.name.split('.').pop())}</span><span class="nm" title="${esc(f.name)}">${esc(f.name)}</span><span class="meta">${f.pagesCount != null ? `${f.pagesCount} pages` : size(f.size)}</span><button class="icon" data-action="${action}" data-i="${i}" title="Remove">✕</button></div>`;
  const head = (icon, title, sub = '') => `<div class="ph"><span class="ic">${ICON[icon]}</span><div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div></div>`;

  const DOC_TYPES = ['Contract Data', 'Scope', 'Other'];
  const TYPE_LABEL = { first: 'First programme', revised: 'Revised programme', ce: 'CE quotation programme' };

  // What the submission is compared with: the Accepted Programme, the programme from an earlier review, or another file.
  function vCompare() {
    const p = S.p, nr = S.nr, c = nr.compare || { kind: 'none' };
    const val = c.kind === 'review' ? `review:${c.id}` : c.kind;
    const revs = p.reviews.filter(r => r.programme);
    const opt = (v, l) => `<option value="${esc(v)}"${val === v ? ' selected' : ''}>${esc(l)}</option>`;
    const sel = `<select id="cmpSel">
      ${opt('none', 'Nothing (review this programme on its own)')}
      ${p.accepted ? opt('accepted', `The Accepted Programme · ${p.accepted.name.replace(/\.(pdfprog|prog)\.json$/i, '')}`) : ''}
      ${revs.length ? `<optgroup label="Programme from an earlier review">${revs.map(r => opt(`review:${r.id}`, `${r.meta?.reference || r.programme.name} · ${fd(r.createdAt.slice(0, 10))}`)).join('')}</optgroup>` : ''}
      ${opt('file', 'Another programme file…')}
    </select>`;
    const need = nr.meta.type === 'ce' ? 'A quotation programme is checked against the Accepted Programme current at the dividing date.'
      : nr.meta.type === 'revised' ? 'Shows what has changed: dates, durations, logic, float and progress.' : 'Optional: compare with a draft or earlier issue.';
    let extra = '';
    if (c.kind === 'file') {
      extra = c.file ? fileRow(c.file, 'clear-cmp-file')
        : S.cmpBusy ? `<div class="drop slim busy"><span class="spinner sm"></span> ${esc(S.cmpBusy)}</div>`
        : `<div class="drop slim" data-drop="compare">Drop the earlier programme · ${FORMATS}<input type="file" hidden accept=".xer,.xml,.mpp,.pdf"></div>`;
    }
    return `<div class="sub-title">Compare with <span class="faint">${need}</span></div>
      <div class="cmp-row">${sel}<button class="btn small ghost" data-action="pick-accepted" title="Set the project's Accepted Programme from a file">${p.accepted ? 'Change Accepted Programme' : 'Add Accepted Programme'}</button>
      <input type="file" id="acceptedFile" hidden accept=".xer,.xml,.mpp,.pdf"></div>${extra}
      ${nr.meta.type === 'ce' && c.kind === 'none' ? `<div class="warnline">${ICON.info} Without the Accepted Programme the tool can't tell which changes the compensation event caused.</div>` : ''}`;
  }
  function defaultCompare(type) {
    const p = S.p;
    if (type === 'first') return { kind: 'none' };
    if (p?.accepted) return { kind: 'accepted' };
    const last = p?.reviews?.find(r => r.programme);
    return last && type === 'revised' ? { kind: 'review', id: last.id } : { kind: 'none' };
  }

  // A PDF programme is read here in the browser: its text and positions are turned into a file the checks can read.
  async function programmeFile(file, onMsg) {
    if (!/\.pdf$/i.test(file.name)) return file;
    onMsg('Reading the PDF…');
    const layout = await Docs.layout(file, onMsg);
    return new File([JSON.stringify(layout)], `${file.name}.pdfprog.json`, { type: 'application/json' });
  }
  const shown = f => f && ({ ...f, name: f.name.replace(/\.(pdfprog|prog)\.json$/i, '') });

  function vReview() {
    const p = S.p, nr = S.nr, t = terms();
    if (S.busy) return `<div class="narrow"><div class="panel center"><div class="spinner"></div><p>Checking the programme against the contract…</p></div></div>`;
    const docs = p.documents;
    const hasCD = docs.some(d => d.label === 'Contract Data'), hasScope = docs.some(d => d.label === 'Scope');
    const hist = p.reviews.map(r => `<button data-action="open-review" data-id="${r.id}">
      <span class="t">${esc(r.meta?.reference || r.programme?.name || 'Programme')}</span>
      <span class="pill ${r.verdict}">${esc(Report.verdictLabel(r))}</span>
      <span class="s">${fd(r.createdAt.slice(0, 10))} · ${esc(TYPE_LABEL[r.meta?.type] || 'First programme')}${p.accepted?.fromReview === r.id ? ' · <b>Accepted Programme</b>' : ''}</span></button>`).join('');

    let form;
    if (S.progBusy) {
      form = `<div class="drop big busy"><span class="spinner"></span><b>${esc(S.progBusy)}</b></div>`;
    } else if (!nr.file) {
      form = `<div class="drop big" data-drop="programme"><span class="drop-ic">${ICON.upload}</span><b>Drop the programme here</b>or click to choose · ${FORMATS}<input type="file" hidden accept=".xer,.xml,.mpp,.pdf,.pp"></div>`;
    } else {
      const type = nr.meta.type;
      const seg = (v, l, c) => `<button data-action="nr-type" data-v="${v}" class="${type === v ? 'on' : ''}">${l}<small>${c}</small></button>`;
      form = `${fileRow(nr.file, 'clear-file')}
        ${nr.file.summary ? `<div class="readnote">${ICON.check} Read ${nr.file.summary.activities} activities${nr.file.summary.dataDate ? ` · data date ${fd(nr.file.summary.dataDate)}` : ''}${nr.file.summary.source === 'pdf' ? ' · from the PDF printout (no logic links)' : ''}</div>` : ''}
        <div class="seg block three">${seg('first', 'First', `${esc(t.doc || 'programme')} · cl. 31`)}${seg('revised', 'Revised', `${esc(t.doc || 'programme')} · cl. 32`)}${seg('ce', 'CE quotation', `${esc(t.doc || 'programme')} · cl. 62.2`)}</div>
        <div class="grid two">
          ${fld('Reference', `<input data-nr="reference" value="${esc(nr.meta.reference)}" placeholder="${type === 'ce' ? 'e.g. CE 14 quotation programme' : 'e.g. Programme 12 rev A'}">`)}
          ${fld('Date submitted', `<input type="date" data-nr="submittedDate" value="${esc(nr.meta.submittedDate)}">`)}
        </div>
        ${type === 'ce' ? `<div class="ce-box">
          <div class="sub-title">Compensation event</div>
          <div class="grid three">
            ${fld('CE reference', `<input data-nr="ceRef" value="${esc(nr.meta.ceRef || '')}" placeholder="e.g. CE 14">`)}
            ${fld('Dividing date', `<input type="date" data-nr="dividingDate" value="${esc(nr.meta.dividingDate || '')}">`)}
            ${fld('Delay quoted (days)', `<input type="number" data-nr="quotedDelay" value="${esc(nr.meta.quotedDelay ?? '')}" placeholder="to planned Completion">`)}
          </div>
          <p class="hint">The dividing date is when the instruction was given, or when the event was notified. The quotation programme should be the Accepted Programme current at that date, altered only for this event.</p>
        </div>` : ''}
        ${vCompare()}
        <div class="sub-title">Narrative or method statement <span class="faint">optional · read and checked</span></div>
        ${nr.narratives.length ? `<div class="files">${nr.narratives.map((f, i) => fileRow(f, 'clear-narr', i)).join('')}</div>` : ''}
        ${S.docBusy === 'Narrative' ? '<div class="drop slim busy"><span class="spinner sm"></span> Reading…</div>' : `<div class="drop slim" data-drop="narrative">Drop the narrative here · PDF or Word<input type="file" hidden multiple accept=".pdf,.docx,.txt"></div>`}
        ${!nr.narratives.length ? `<label class="chk"><input type="checkbox" data-nr-check="narrative" ${nr.meta.narrative ? 'checked' : ''}> A narrative was submitted but I haven't added it</label>` : ''}
        ${type === 'revised' ? fld('Compensation events implemented since the last acceptance', `<input data-nr="implementedCEs" value="${esc(nr.meta.implementedCEs)}" placeholder="Optional, e.g. CE-12, CE-15">`) : ''}
        <button class="btn primary big wide" data-action="run">Run review</button>`;
    }
    const docChips = `<div class="chips">
      <span class="chipx ${hasCD ? 'on' : ''}">${hasCD ? ICON.check : ICON.doc} Contract Data</span>
      <span class="chipx ${hasScope ? 'on' : ''}">${hasScope ? ICON.check : ICON.doc} Scope</span>
      ${docs.filter(d => d.label === 'Other').length ? `<span class="chipx on">${ICON.check} ${docs.filter(d => d.label === 'Other').length} other</span>` : ''}
      <a href="#" class="link" data-action="tab" data-tab="project">${hasCD && hasScope ? 'Manage' : 'Add contract documents'}</a></div>`;
    return `<div class="narrow">
      <div class="pagehead"><div><h1>Review a ${esc(t.doc || 'programme')}</h1><p class="sub">${esc(p.name)} · ${esc(t.short || '')}${p.mainOption ? ` Option ${esc(p.mainOption)}` : ''}</p></div></div>
      <div class="panel stack hero-panel">
        <div class="docs-line"><span class="muted">Reviewed against</span>${docChips}</div>
        ${form}
      </div>
      ${hist ? `<div class="section-title">Previous reviews</div><div class="panel history">${hist}</div>` : ''}
    </div>`;
  }

  function vProject() {
    const p = S.p, d = p.dates, c = terms(), sc = p.scope;
    const B = (path, v, type = 'text', extra = '') => `<input type="${type}" data-path="${path}" value="${esc(v ?? '')}" ${extra}>`;
    const rows = (key, withRef, ph) => `<div class="rows">${(d[key] || []).map((x, i) => `<div class="row ${withRef ? 'r3' : 'r2'}">
      ${withRef ? B(`dates.${key}.${i}.ref`, x.ref, 'text', 'placeholder="Ref"') : ''}
      ${B(`dates.${key}.${i}.description`, x.description, 'text', `placeholder="${ph}"`)}
      ${B(`dates.${key}.${i}.date`, x.date, 'date')}
      <button class="icon" data-action="del-row" data-key="${key}" data-i="${i}" title="Remove">✕</button></div>`).join('')}</div>
      <button class="btn small ghost" data-action="add-row" data-key="${key}">＋ Add</button>`;
    const order = { 'Contract Data': 0, Scope: 1, Other: 2 };
    const docs = [...p.documents].sort((a, b) => order[a.label] - order[b.label]);
    const docRow = x => `<div class="file doc"><span class="ext">${esc(x.name.split('.').pop())}</span><span class="nm" title="${esc(x.name)}">${esc(x.name)}</span>
      <select class="doctype t-${x.label === 'Contract Data' ? 'cd' : x.label === 'Scope' ? 'scope' : 'other'}" data-doc-label="${x.id}" title="Change what this document is">${DOC_TYPES.map(l => `<option${x.label === l ? ' selected' : ''}>${l}</option>`).join('')}</select>
      <span class="meta">${x.pages ? `${x.pages} pp` : size(x.size)}</span><button class="icon" data-action="del-doc" data-id="${x.id}" title="Remove">✕</button></div>`;
    const acc = p.accepted;
    const accRow = acc ? `<div class="file doc"><span class="ext">${esc(acc.name.replace(/\.(pdfprog|prog)\.json$/i, '').split('.').pop())}</span><span class="nm" title="${esc(acc.name)}">${esc(acc.name.replace(/\.(pdfprog|prog)\.json$/i, ''))}</span>
      <span class="doctype t-prog">Accepted Programme</span><span class="meta">${acc.summary?.activities ? `${acc.summary.activities} activities` : ''}</span><button class="icon" data-action="del-accepted" title="Remove">✕</button></div>` : '';
    const drop = S.docBusy
      ? `<div class="drop big busy"><span class="spinner"></span><b>${esc(S.docMsg || 'Reading…')}</b></div>`
      : `<div class="drop ${docs.length || acc ? '' : 'big'}" data-drop="docs">${docs.length || acc ? '' : `<span class="drop-ic">${ICON.upload}</span>`}<b>${docs.length || acc ? 'Add more documents' : 'Drop everything you have'}</b>Contract Data, Scope, specification, the Accepted Programme · PDF, Word${WEB ? '' : ', .mpp'}, .xer or .xml<input type="file" hidden multiple accept=".pdf,.docx,.docm,.txt,.xer,.xml,.mpp"></div>`;

    const found = S.cd?.contractData?.found || {};
    const derived = S.cd?.scope?.derived || {};
    const fmtVal = (k, v) => Array.isArray(v) ? v.map(x => (x.description ? `${x.description}: ${fd(x.date)}` : esc(x))).join(typeof v[0] === 'string' ? ', ' : '; ') : /Date$/.test(k) ? fd(v) : k === 'contract' ? esc(S.state.contracts[v]?.short || v) : esc(v);
    const LABELS = { contract: 'Contract', mainOption: 'Main Option', secondaryOptions: 'Secondary Options', clientName: 'Client', pmName: 'Project Manager', contractorName: 'Contractor', startingDate: 'Starting Date', completionDate: 'Completion Date', contractDate: 'Contract Date', accessDates: 'Access dates', keyDates: 'Key Dates', sections: 'Sections', firstProgrammeWeeks: 'First programme within (weeks)', revisedIntervalWeeks: 'Revised programme interval (weeks)', periodForReplyWeeks: 'Period for reply (weeks)' };
    const fKeys = Object.keys(LABELS).filter(k => found[k] != null);
    const scopeAsks = [derived.format && (derived.format === 'xer' ? 'Primavera P6 format' : 'Microsoft Project format'), derived.resourced && 'a resourced programme', derived.narrative && 'a narrative', derived.maxDuration && `activities no longer than ${derived.maxDuration} days`].filter(Boolean);
    const cdBox = fKeys.length ? `<div class="found"><div class="found-h">${ICON.check}<b>Read from the Contract Data</b><span class="faint">and filled in below</span></div>
      <div class="kv">${fKeys.map(k => `<div><span>${LABELS[k]}</span><b>${fmtVal(k, found[k])}</b></div>`).join('')}</div>
      ${scopeAsks.length ? `<div class="found-note">The Scope asks for ${scopeAsks.join(', ')}. This is checked in every review.</div>` : ''}</div>`
      : p.documents.some(x => x.label === 'Contract Data') ? `<div class="found muted-box">${ICON.info} Couldn't find the standard Contract Data wording in that file. Enter the dates below.</div>` : '';
    const moreSummary = [p.mainOption && `Option ${p.mainOption}`, p.secondary?.x5 && 'X5', p.client, p.acceptorName && `${c.acceptor || 'PM'} ${p.acceptorName}`].filter(Boolean).map(esc).join(' · ');

    return `<div class="narrow">
      <div class="pagehead"><div><h1>${esc(p.name)}</h1><p class="sub">Project information · saved automatically</p></div></div>

      <div class="panel">${head('doc', 'Contract documents', 'Drop them all in at once. Each one is sorted and read in your browser, and the Contract Data fills in the project for you.')}
        ${docs.length || acc ? `<div class="files">${docs.map(docRow).join('')}${accRow}</div>` : ''}
        ${drop}
        ${cdBox}
      </div>

      <div class="panel">${head('info', 'Project')}
        <div class="grid two">
          ${fld('Project name', B('name', p.name))}
          ${fld('Form of contract', `<select data-path="contract">${Object.entries(S.state.contracts).map(([k, v]) => `<option value="${k}"${p.contract === k ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`)}
        </div>
        <details class="more"${S.moreOpen ? ' open' : ''}><summary>More details <span class="faint">${moreSummary || 'optional: names for the report and response'}</span></summary>
          <div class="grid two">
            ${fld('Main Option', `<select data-path="mainOption">${(c.options || []).map(o => `<option${p.mainOption === o ? ' selected' : ''}>${o}</option>`).join('')}</select>`)}
            <label class="chk" style="align-self:end;padding-bottom:10px"><input type="checkbox" data-path="secondary.x5" ${p.secondary?.x5 ? 'checked' : ''}> X5 Sectional Completion</label>
            ${fld('Client', B('client', p.client))}${fld(esc(c.submitter || 'Contractor'), B('contractor', p.contractor))}
            ${fld(`${esc(c.acceptor || 'Project Manager')} name`, B('acceptorName', p.acceptorName))}${fld('Project reference', B('ref', p.ref))}
          </div>
        </details>
      </div>

      <div class="panel">${head('cal', 'Contract dates', fKeys.length ? 'Filled in from the Contract Data. Change anything that is wrong.' : 'Filled in automatically when you add the Contract Data.')}
        <div class="grid two">
          ${fld('Starting Date', B('dates.startingDate', d.startingDate, 'date'))}
          ${fld('Completion Date', B('dates.completionDate', d.completionDate, 'date'))}
          ${fld('Current Completion Date <span class="faint">if changed by CEs</span>', B('dates.currentCompletionDate', d.currentCompletionDate, 'date'))}
        </div>
        <div class="sub-title">Access dates</div>${rows('accessDates', false, 'Part of the Site')}
        <div class="sub-title">Key Dates</div>${rows('keyDates', true, 'Condition to be met')}
        ${p.secondary?.x5 ? `<div class="sub-title">Sections</div>${rows('sections', true, 'Section')}` : ''}
      </div>

      <div class="panel">${head('check', 'Programme requirements', 'Set these to override what the Scope document says.')}
        <div class="grid two">
          ${fld('File format', `<select data-path="scope.format"><option value="">${derived.format ? `From the Scope (${derived.format === 'xer' ? 'P6' : 'MS Project'})` : 'Any'}</option><option value="xer"${sc.format === 'xer' ? ' selected' : ''}>Primavera P6 (.xer)</option><option value="msp"${sc.format === 'msp' ? ' selected' : ''}>Microsoft Project</option></select>`)}
          ${fld('Longest activity allowed (days)', B('scope.maxDuration', sc.maxDuration, 'number', `min="0" placeholder="${derived.maxDuration ? `${derived.maxDuration} (from the Scope)` : 'No limit'}"`))}
        </div>
        <div class="checks">
          <label class="chk"><input type="checkbox" data-path="scope.resourced" ${sc.resourced ? 'checked' : ''}> Resource-loaded${derived.resourced && !sc.resourced ? ' <span class="faint">(Scope asks for this)</span>' : ''}</label>
          <label class="chk"><input type="checkbox" data-path="scope.narrative" ${sc.narrative ? 'checked' : ''}> Narrative with each submission${derived.narrative && !sc.narrative ? ' <span class="faint">(Scope asks for this)</span>' : ''}</label>
        </div>
      </div>
      <div class="foot-actions"><button class="btn ghost danger small" data-action="delete-project">Delete project</button></div>
    </div>`;
  }

  async function renderReview(rid) {
    main.innerHTML = '';
    try { if (!S.review || S.review.id !== rid) S.review = await api('GET', `/api/projects/${S.p.id}/reviews/${rid}`); }
    catch (e) { main.innerHTML = `<div class="narrow"><div class="panel">${esc(e.message)}</div></div>`; return; }
    main.innerHTML = `<div class="reviewbar no-print"><button class="btn ghost" data-action="back">← Back</button><span class="sp"></span>
      <button class="btn ghost" data-action="delete-review">Delete</button>
      ${S.review.programmeFile || WEB ? (S.p.accepted?.fromReview === S.review.id ? '<span class="tag-ok">Accepted Programme</span>' : '<button class="btn ghost" data-action="set-accepted" title="Use this programme as the Accepted Programme for later reviews">Set as Accepted Programme</button>') : ''}
      <button class="btn" data-action="copy-response">Copy response</button><button class="btn primary" data-action="print">Save as PDF</button></div>
      <div class="paper-wrap">${Report.render(S.review)}</div>`;
    window.scrollTo(0, 0);
  }

  // ---------- events ----------
  function setPath(obj, path, v) {
    const ks = path.split('.');
    let o = obj;
    for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null) o[ks[i]] = {}; o = o[ks[i]]; }
    o[ks[ks.length - 1]] = v;
  }
  document.addEventListener('change', async e => {
    const el = e.target;
    if (el.id === 'projSel') {
      if (el.value === '__new') { renderTop(); return newProjectModal(); }
      if (el.value) { location.hash = ''; S.tab = 'review'; await openProject(el.value); render(); }
      return;
    }
    if (el.id === 'acceptedFile' && el.files[0]) return setAccepted(el.files[0]);
    if (el.dataset.docLabel) {
      try {
        const np = await api('PUT', `/api/projects/${S.p.id}/documents/${el.dataset.docLabel}`, { label: el.value });
        Object.assign(S.p, { ...np, applied: undefined });
        await loadContractData(); render();
        if (np.applied?.length) toast(`Filled in: ${np.applied.join(', ')}.`);
      } catch (e) { toast(e.message); }
      return;
    }
    if (el.id === 'cmpSel') {
      const v = el.value;
      S.nr.compare = v.startsWith('review:') ? { kind: 'review', id: v.slice(7) } : { kind: v };
      return render();
    }
    if (el.dataset.path) {
      const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : +el.value) : el.type === 'date' ? (el.value || null) : el.value;
      setPath(S.p, el.dataset.path, v);
      if (el.dataset.path === 'contract') { const c = S.state.contracts[v]; if (!c.options.includes(S.p.mainOption)) S.p.mainOption = c.options[0]; }
      if (el.dataset.path === 'name') { const x = S.state.projects.find(q => q.id === S.p.id); if (x) x.name = v; renderTop(); }
      save();
      if (['contract', 'secondary.x5'].includes(el.dataset.path)) render();
      return;
    }
    if (el.dataset.nr) S.nr.meta[el.dataset.nr] = el.value;
    if (el.dataset.nrCheck) S.nr.meta[el.dataset.nrCheck] = el.checked;
    if (el.type === 'file' && el.closest('[data-drop]') && el.files.length) handleDrop(el.closest('[data-drop]'), [...el.files]);
  });
  document.addEventListener('toggle', e => { if (e.target.classList?.contains('more')) S.moreOpen = e.target.open; }, true);
  document.addEventListener('input', e => { if (e.target.dataset.nr) S.nr.meta[e.target.dataset.nr] = e.target.value; });

  function bindDrops() {
    main.querySelectorAll('[data-drop]').forEach(z => {
      z.addEventListener('click', ev => { if (ev.target.tagName !== 'INPUT') z.querySelector('input').click(); });
      z.addEventListener('dragover', ev => { ev.preventDefault(); z.classList.add('over'); });
      z.addEventListener('dragleave', () => z.classList.remove('over'));
      z.addEventListener('drop', ev => { ev.preventDefault(); z.classList.remove('over'); if (ev.dataTransfer.files.length) handleDrop(z, [...ev.dataTransfer.files]); });
    });
  }
  async function readDoc(file, label) {
    const pages = await Docs.extract(file, m => { S.docMsg = m; const b = main.querySelector('.drop.busy'); if (b) b.lastChild.textContent = ' ' + m; });
    if (!pages.join('').trim()) throw new Error(`${file.name} has no readable text (it may be a scanned image). Use a text-based PDF or the Word version.`);
    return { name: file.name, size: file.size, pages, pagesCount: pages.length, label };
  }
  async function handleDrop(zone, files) {
    const kind = zone.dataset.drop;
    if (kind === 'programme' || kind === 'compare') {
      const file = files[0];
      if (/\.pp$/i.test(file.name)) return toast('Asta .pp files can\'t be read. Ask for a P6 .xer or MS Project export, or print the programme to PDF.');
      if (WEB && /\.mpp$/i.test(file.name)) return toast('The web version can\'t open .mpp files. In MS Project use File > Save As and choose XML Format (or print to PDF), then add that.');
      const busyKey = kind === 'programme' ? 'progBusy' : 'cmpBusy';
      const msg = m => { S[busyKey] = m; render(); };
      S[busyKey] = 'Adding…'; render();
      try {
        const f = shown({ ...await upload(await programmeFile(file, msg), 'upload'), size: file.size });
        if (kind === 'programme') S.nr.file = f; else S.nr.compare = { kind: 'file', file: f, fileId: f.id };
      } catch (e) { toast(e.message); }
      S[busyKey] = null;
      return render();
    }
    if (kind === 'docs') return addDocuments(files);
    S.docBusy = 'Narrative'; S.docMsg = 'Reading…'; render();
    try { for (const f of files) S.nr.narratives.push(await readDoc(f, 'Narrative')); } catch (e) { toast(e.message); }
    S.docBusy = null; render();
  }

  // A PDF printed from planning software: an activity table with dates.
  const looksLikeProgramme = pages => {
    const t = (pages[0] || '') + ' ' + (pages[1] || '');
    return /\b(activity id|activity name|task name)\b/i.test(t) && /\b(total float|duration|remaining)\b/i.test(t)
      && (t.match(/\b\d{1,2}[-\/ .](?:[A-Za-z]{3}|\d{1,2})[-\/ .]\d{2,4}\b/g) || []).length >= 10;
  };

  // The Project tab's single drop zone: every file is read and sorted; programmes can become the Accepted Programme.
  async function addDocuments(files) {
    const added = { 'Contract Data': 0, Scope: 0, Other: 0 }, applied = new Set(), problems = [];
    let programme = null;
    S.docBusy = 'docs'; render();
    for (const [i, f] of files.entries()) {
      S.docMsg = `Reading ${files.length > 1 ? `${i + 1} of ${files.length}: ` : ''}${f.name}`; render();
      try {
        if (/\.(xer|xml|mpp)$/i.test(f.name)) { programme = programme || f; continue; }
        const pages = await Docs.extract(f, m => { S.docMsg = `${f.name}: ${m}`; const b = main.querySelector('.drop.busy b'); if (b) b.textContent = S.docMsg; });
        if (!pages.join('').trim()) throw new Error(`${f.name} has no readable text (it may be a scanned image).`);
        if (/\.pdf$/i.test(f.name) && looksLikeProgramme(pages)) { programme = programme || f; continue; }
        const np = await api('POST', `/api/projects/${S.p.id}/documents`, { label: 'auto', name: f.name, size: f.size, pages });
        added[np.added.label]++;
        (np.applied || []).forEach(x => applied.add(x));
        Object.assign(S.p, { ...np, added: undefined, applied: undefined });
      } catch (e) { problems.push(e.message); }
    }
    if (programme && confirm(`"${programme.name}" looks like a programme.\n\nSave it as the Accepted Programme for this project? Later reviews will be compared with it.`)) {
      S.docMsg = `Reading ${programme.name}`; render();
      try { await saveAccepted(programme); added.programme = true; } catch (e) { problems.push(e.message); }
    }
    await loadContractData();
    S.docBusy = null; render();
    const parts = Object.entries(added).filter(([k, v]) => v && k !== 'programme').map(([k, v]) => `${v} ${k}`);
    const msg = [parts.length && `Added ${parts.join(', ')}.`, added.programme && 'Accepted Programme saved.', applied.size && `Filled in: ${[...applied].join(', ')}.`, problems.length && problems.join(' ')].filter(Boolean).join(' ');
    if (msg) toast(msg);
  }
  async function saveAccepted(file) {
    await upload(await programmeFile(file, () => {}), 'accepted');
    const nr = S.nr; await openProject(S.p.id); S.nr = nr;
    if (S.nr.compare?.kind === 'none' && S.nr.meta.type !== 'first') S.nr.compare = { kind: 'accepted' };
  }
  async function setAccepted(file) {
    toast('Saving the Accepted Programme…');
    try { await saveAccepted(file); toast('Accepted Programme saved.'); } catch (e) { toast(e.message); }
    render();
  }

  const ACTIONS = {
    tab: async el => { S.tab = el.dataset.tab; location.hash = ''; if (S.tab === 'project' && !S.cd) await loadContractData(); render(); },
    theme: () => toggleTheme(),
    'new-project': () => newProjectModal(),
    'nr-type': el => {
      const was = S.nr.meta.type; S.nr.meta.type = el.dataset.v;
      // Move to the usual comparison for the new type unless the user picked one.
      const dflt = defaultCompare(was);
      if (!S.nr.compare || (S.nr.compare.kind === dflt.kind && S.nr.compare.id === dflt.id)) S.nr.compare = defaultCompare(el.dataset.v);
      render();
    },
    'clear-file': () => { S.nr.file = null; render(); },
    'clear-cmp-file': () => { S.nr.compare = { kind: 'file' }; render(); },
    'set-accepted': async () => {
      if (!confirm('Make the programme from this review the Accepted Programme for this project? Later reviews will compare with it.')) return;
      try {
        await api('POST', `/api/projects/${S.p.id}/accepted`, { reviewId: S.review.id });
        const nr = S.nr; await openProject(S.p.id); S.nr = nr;
        if (S.nr.compare?.kind !== 'file') S.nr.compare = defaultCompare(S.nr.meta.type);
        renderReview(S.review.id); toast('Set as the Accepted Programme.');
      } catch (e) { toast(e.message); }
    },
    'clear-narr': el => { S.nr.narratives.splice(+el.dataset.i, 1); render(); },
    'pick-accepted': () => document.getElementById('acceptedFile').click(),
    'add-row': el => { (S.p.dates[el.dataset.key] = S.p.dates[el.dataset.key] || []).push({ ref: '', description: '', date: null }); save(); render(); },
    'del-row': el => { S.p.dates[el.dataset.key].splice(+el.dataset.i, 1); save(); render(); },
    'del-accepted': async () => {
      if (!confirm('Remove the Accepted Programme from this project?')) return;
      await api('DELETE', `/api/projects/${S.p.id}/accepted`); S.p.accepted = null;
      if (S.nr?.compare?.kind === 'accepted') S.nr.compare = defaultCompare(S.nr.meta.type);
      render();
    },
    'del-doc': async el => {
      const np = await api('DELETE', `/api/projects/${S.p.id}/documents/${el.dataset.id}`);
      S.p.documents = np.documents || []; await loadContractData(); render();
    },
    'use-cd': () => {
      const f = S.cd?.contractData?.found || {};
      if (f.startingDate) S.p.dates.startingDate = f.startingDate;
      if (f.completionDate) S.p.dates.completionDate = f.completionDate;
      if (f.accessDates) S.p.dates.accessDates = f.accessDates.map(x => ({ ...x }));
      if (f.keyDates) S.p.dates.keyDates = f.keyDates.map(x => ({ ...x }));
      if (f.mainOption && terms().options?.includes(f.mainOption)) S.p.mainOption = f.mainOption;
      if (f.secondaryOptions?.includes('X5')) { S.p.secondary = { ...(S.p.secondary || {}), x5: true }; if (f.sections) S.p.dates.sections = f.sections.map(x => ({ ...x })); }
      save(); render(); toast('Project details updated from the Contract Data.');
    },
    'delete-project': async () => {
      if (!confirm(`Delete "${S.p.name}" with all its reviews and documents? This cannot be undone.`)) return;
      await api('DELETE', `/api/projects/${S.p.id}`); S.p = null; await loadState(); render();
    },
    run: () => runReview(),
    'open-review': el => { location.hash = `#/r/${el.dataset.id}`; },
    back: async () => { location.hash = ''; S.review = null; },
    print: () => window.print(),
    'copy-response': async () => {
      const t = document.getElementById('pmResponse')?.innerText || '';
      try { await navigator.clipboard.writeText(t); toast('Response copied.'); } catch { toast('Copy failed: select the text and press Ctrl+C.'); }
    },
    'delete-review': async () => {
      if (!confirm('Delete this review?')) return;
      await api('DELETE', `/api/projects/${S.p.id}/reviews/${S.review.id}`); S.review = null; const nr = S.nr; await openProject(S.p.id); S.nr = nr; location.hash = '';
    }
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    if (el.closest('#modal') && MODAL[el.dataset.action]) return MODAL[el.dataset.action](el);
    if (ACTIONS[el.dataset.action]) { e.preventDefault(); ACTIONS[el.dataset.action](el); }
  });

  async function runReview() {
    S.busy = true; render();
    try {
      const c = S.nr.compare || { kind: 'none' };
      if (c.kind === 'file' && !c.fileId) throw new Error('Add the earlier programme file, or choose something else to compare with.');
      const meta = { ...S.nr.meta, narrative: S.nr.meta.narrative || S.nr.narratives.length > 0 };
      if (meta.type !== 'ce') { delete meta.ceRef; delete meta.dividingDate; delete meta.quotedDelay; }
      const body = { programmeFileId: S.nr.file.id, compareTo: c.kind === 'file' ? { kind: 'file', fileId: c.fileId } : c, meta, narrativeDocs: S.nr.narratives.map(n => ({ name: n.name, pages: n.pages })) };
      const { jobId } = await api('POST', `/api/projects/${S.p.id}/reviews`, body);
      for (;;) {
        await new Promise(r => setTimeout(r, 600));
        const j = await api('GET', `/api/jobs/${jobId}`);
        if (j.status === 'done') { S.busy = false; await openProject(S.p.id); S.nr = { pid: S.p.id, ...freshReview() }; location.hash = `#/r/${j.reviewId}`; return; }
        if (j.status === 'error') throw new Error(j.error);
      }
    } catch (e) { S.busy = false; render(); toast(e.message); }
  }

  // ---------- modal ----------
  const modal = document.getElementById('modal');
  function openModal(html) { modal.innerHTML = `<div class="card" role="dialog" aria-modal="true">${html}</div>`; modal.hidden = false; modal.querySelector('[autofocus]')?.focus(); }
  function closeModal() { modal.hidden = true; modal.innerHTML = ''; }
  modal.addEventListener('mousedown', e => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) closeModal(); if (e.key === 'Enter' && !modal.hidden && e.target.id === 'np-name') MODAL.create(); });
  function newProjectModal() {
    openModal(`<h2>New project</h2>
      ${fld('Project name', '<input id="np-name" autofocus placeholder="e.g. A4 Bath Road Cycleway">')}
      <div style="margin-top:12px">${fld('Form of contract', `<select id="np-contract">${Object.entries(S.state.contracts).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select>`)}</div>
      <p class="muted" style="font-size:13px;margin:14px 0 0">Next, drop in the contract documents. The form of contract, dates, Options and names are read from the Contract Data for you.</p>
      <div class="actions"><button class="btn ghost" data-action="close">Cancel</button><button class="btn primary" data-action="create">Create</button></div>`);
  }
  const MODAL = {
    close: () => closeModal(),
    create: async () => {
      const name = document.getElementById('np-name').value.trim();
      if (!name) return toast('Enter a project name.');
      const p = await api('POST', '/api/projects', { name });
      p.contract = document.getElementById('np-contract').value;
      p.mainOption = S.state.contracts[p.contract].options[0];
      await api('PUT', `/api/projects/${p.id}`, p);
      closeModal(); await loadState(); await openProject(p.id); S.tab = 'project'; location.hash = ''; render();
    }
  };

  let tt;
  function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, 4500); }

  (async function start() {
    initTheme();
    try { await loadState(); } catch (e) { main.innerHTML = `<div class="narrow"><div class="panel">Could not reach the app: ${esc(e.message)}</div></div>`; return; }
    let last = null; try { last = localStorage.getItem('pr.last'); } catch { /* ignore */ }
    const id = (S.state.projects.find(p => p.id === last) || S.state.projects[0])?.id;
    if (id) { try { await openProject(id); } catch { /* deleted */ } }
    if (location.hash && !S.p) location.hash = '';
    render();
  })();
})();
