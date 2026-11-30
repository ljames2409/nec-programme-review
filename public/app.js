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
    document.getElementById('costFrame')?.contentWindow?.postMessage({ theme: t }, '*');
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
    if (!r.ok) { const e = new Error(j.error || r.statusText); e.status = r.status; throw e; }
    return j;
  }
  const upload = (file, kind, extra = '') => api('POST', `/api/projects/${S.p.id}/files?kind=${kind}&name=${encodeURIComponent(file.name)}${extra}`, file, true);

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
    return { file: null, narratives: [], ceDocs: [], records: [], updateId: null, compare: defaultCompare(type), meta: { type, reference: '', submittedDate: today(), narrative: false, implementedCEs: '', ceRef: '', dividingDate: '', quotedDelay: '' } };
  };

  async function loadState() { S.state = await api('GET', '/api/state'); }
  async function openProject(id) {
    S.p = await api('GET', `/api/projects/${id}`);
    S.p.scope = S.p.scope || {};
    S.p.documents = S.p.documents || [];
    try { localStorage.setItem('pr.last', id); } catch { /* ignore */ }
    if (!S.nr || S.nr.pid !== id) { S.nr = { pid: id, ...freshReview() }; S.cd = null; S.upd = null; }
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
    if (S.tab === 'cost') { main.innerHTML = vCost(); return; }
    main.innerHTML = S.tab === 'project' ? vProject() : S.upd ? vUpdate() : vReview();
    bindDrops();
  }

  function renderTop() {
    const sel = document.getElementById('projSel');
    sel.innerHTML = (S.p ? '' : '<option value="">Choose a project…</option>') +
      S.state.projects.map(p => `<option value="${p.id}"${S.p?.id === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('') +
      '<option disabled>──────────</option><option value="__new">＋ New project…</option>';
    document.getElementById('tabs').innerHTML = S.p && !route()
      ? [['review', 'Review'], ['project', 'Project'], ['cost', 'Cost report']].map(([k, l]) => `<button data-action="tab" data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${l}</button>`).join('')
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
  const fileRow = (f, action, i = '') => `<div class="file"><span class="ext">${esc(f.name.split('.').pop())}</span><span class="nm" title="${esc(f.name)}">${esc(f.name)}</span><span class="meta">${f.pagesCount != null ? `${f.pagesCount} page${f.pagesCount === 1 ? '' : 's'}` : size(f.size)}</span><button class="icon" data-action="${action}" data-i="${i}" title="Remove">✕</button></div>`;
  const head = (icon, title, sub = '') => `<div class="ph"><span class="ic">${ICON[icon]}</span><div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div></div>`;

  const DOC_TYPES = ['Contract Data', 'Scope', 'Other'];
  const TYPE_LABEL = { first: 'First programme', revised: 'Revised programme', ce: 'CE quotation programme' };

  // What the submission is compared with: an Accepted Programme, a programme at a dividing date, the programme
  // from an earlier review, or a file dropped in the second box.
  const nameOf = n => String(n || '').replace(/\.(pdfprog|prog)\.json$/i, '');
  const accList = () => (S.p.acceptedHistory || (S.p.accepted ? [S.p.accepted] : [])).slice().sort((a, b) => (b.acceptedDate || '').localeCompare(a.acceptedDate || ''));
  // The Accepted Programme current at a date (the latest accepted on or before it).
  const acceptedAt = d => { const l = accList(); return (d && l.find(x => x.acceptedDate && x.acceptedDate <= d)) || null; };
  const readNote = f => (f?.summary ? `<div class="readnote">${ICON.check} ${f.summary.activities} activities${f.summary.dataDate ? ` · data date ${fd(f.summary.dataDate)}` : ''}${f.summary.source === 'pdf' ? ' · from a PDF (no logic links)' : ''}</div>` : '');

  // The second upload box (clauses 32 and 62.2): the programme to compare against.
  function vCompareBox() {
    const p = S.p, nr = S.nr, c = nr.compare || { kind: 'file' }, ce = nr.meta.type === 'ce';
    const accs = accList(), ups = (p.updates || []).slice().reverse(), revs = p.reviews.filter(r => r.programme);
    const val = c.kind === 'review' || c.kind === 'update' || (c.kind === 'accepted' && c.id) ? `${c.kind}:${c.id}` : c.kind;
    const opt = (v, l) => `<option value="${esc(v)}"${val === v ? ' selected' : ''}>${esc(l)}</option>`;
    const groups = (accs.length ? `<optgroup label="Accepted Programmes">${opt('accepted', ce ? 'The one current at the dividing date' : 'The current Accepted Programme')}${accs.map(x => opt(`accepted:${x.id}`, `Accepted ${fd(x.acceptedDate)} · ${nameOf(x.name)}`)).join('')}</optgroup>` : '')
      + (ups.length ? `<optgroup label="Programmes at a dividing date">${ups.map(u => opt(`update:${u.id}`, `At ${fd(u.dividingDate)}${u.ceRef ? ` (${u.ceRef})` : ''} · from the Supervisor's records`)).join('')}</optgroup>` : '')
      + (revs.length ? `<optgroup label="From an earlier review">${revs.map(r => opt(`review:${r.id}`, `${r.meta?.reference || r.programme.name} · ${fd(r.createdAt.slice(0, 10))}`)).join('')}</optgroup>` : '');

    if (S.cmpBusy) return `<div class="drop mid busy"><span class="spinner sm"></span><b>${esc(S.cmpBusy)}</b></div>`;
    if (c.kind === 'file' && c.file) return `${fileRow(c.file, 'clear-cmp-file')}${readNote(c.file)}`;
    if (c.kind === 'file' || c.kind === 'none') {
      return `<div class="drop mid" data-drop="compare"><span class="drop-ic sm">${ICON.upload}</span><b>${ce ? 'Drop the Accepted Programme' : 'Drop the earlier programme'}</b>${FORMATS}<input type="file" hidden accept=".xer,.xml,.mpp,.pdf"></div>
        ${groups ? `<div class="or-saved"><span class="faint">or use one saved on this project</span><select id="cmpSel" class="cmpsel"><option value="file">Choose…</option>${groups}</select></div>` : ''}`;
    }
    // A programme saved on the project.
    let which = '';
    if (c.kind === 'accepted' && !c.id) {
      const e = ce ? acceptedAt(nr.meta.dividingDate) : p.accepted;
      which = ce && !nr.meta.dividingDate ? `<div class="hintline">${ICON.info} Enter the dividing date below to pick the one current then.</div>`
        : e ? `<div class="hintline">${ICON.check} ${esc(nameOf(e.name))}, accepted ${fd(e.acceptedDate)}.</div>`
        : `<div class="warnline">${ICON.info} No Accepted Programme is dated on or before ${fd(nr.meta.dividingDate)}. Drop it here instead.</div>`;
    }
    return `<div class="saved-card"><select id="cmpSel" class="cmpsel">${groups}</select></div>${which}
      <div class="drop slim" data-drop="compare">Or drop a different programme · ${FORMATS}<input type="file" hidden accept=".xer,.xml,.mpp,.pdf"></div>`;
  }
  function defaultCompare(type) {
    const p = S.p;
    if (type === 'first') return { kind: 'none' };
    if (p?.accepted) return { kind: 'accepted' };
    const last = p?.reviews?.find(r => r.programme);
    return last && type === 'revised' ? { kind: 'review', id: last.id } : { kind: 'file' };
  }
  function setType(v) {
    const was = S.nr.meta.type; S.nr.meta.type = v;
    // Move to the usual comparison for the new type unless the user chose one.
    const dflt = defaultCompare(was), c = S.nr.compare;
    if (!c || (c.kind === dflt.kind && c.id === dflt.id && !c.file)) S.nr.compare = defaultCompare(v);
    render();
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
    const p = S.p, nr = S.nr, t = terms(), doc = t.doc || 'programme';
    if (S.busy) return `<div class="narrow"><div class="panel center"><div class="spinner"></div><p>Checking the programme against the contract…</p></div></div>`;
    const hist = p.reviews.map(r => `<div class="hrow"><button data-action="open-review" data-id="${r.id}">
      <span class="t">${esc(r.meta?.reference || r.programme?.name || 'Programme')}</span>
      <span class="pill ${r.verdict}">${esc(Report.verdictLabel(r))}</span>
      <span class="s">${fd(r.createdAt.slice(0, 10))} · ${esc(TYPE_LABEL[r.meta?.type] || 'First programme')}${p.accepted?.fromReview === r.id ? ' · <b>Accepted Programme</b>' : ''}</span></button><button class="icon del" data-action="del-review-row" data-id="${r.id}" title="Delete this review">✕</button></div>`).join('');

    const type = nr.meta.type, two = type !== 'first';
    const TYPES = [['first', `First ${doc} (clause 31)`], ['revised', `Revised ${doc} (clause 32)`], ['ce', `Compensation event quotation (clause 62.2)`]];
    const typeSel = fld('What are you reviewing?', `<select id="typeSel" class="typesel">${TYPES.map(([v, l]) => `<option value="${v}"${type === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`);
    const reviewBox = S.progBusy ? `<div class="drop ${two ? 'mid' : 'big'} busy"><span class="spinner sm"></span><b>${esc(S.progBusy)}</b></div>`
      : nr.file ? `${fileRow(nr.file, 'clear-file')}${readNote(nr.file)}`
      : `<div class="drop ${two ? 'mid' : 'big'}" data-drop="programme"><span class="drop-ic${two ? ' sm' : ''}">${ICON.upload}</span><b>Drop the ${type === 'ce' ? 'quotation programme' : type === 'revised' ? 'revised programme' : 'programme'}</b>${FORMATS}<input type="file" hidden accept=".xer,.xml,.mpp,.pdf,.pp"></div>`;
    const ceBox = type === 'ce' ? `<div class="ce-box">
          <div class="sub-title">Compensation event</div>
          <div class="grid three">
            ${fld('CE reference', `<input data-nr="ceRef" value="${esc(nr.meta.ceRef || '')}" placeholder="e.g. CE 14">`)}
            ${fld('Dividing date', `<input type="date" data-nr="dividingDate" value="${esc(nr.meta.dividingDate || '')}">`)}
            ${fld('Delay quoted (days)', `<input type="number" data-nr="quotedDelay" value="${esc(nr.meta.quotedDelay ?? '')}" placeholder="to planned Completion">`)}
          </div>
          <p class="hint">The dividing date is when the instruction was given, or when the event was notified. The quotation programme should be the Accepted Programme current at that date, altered only for this event.</p>
        </div>` : '';
    const ceDocsBox = type === 'ce' ? `<div class="upbox"><div class="uphead"><span class="n">3</span>CE documents<span class="faint">instruction, notification, drawings, quotation, anything else</span></div>${vCeDocsBox()}</div>` : '';
    const box3 = type === 'ce' ? `<div class="upbox"><div class="uphead"><span class="n">4</span>Site records<span class="faint">optional · Supervisor's diaries up to the dividing date</span></div>${vRecordsBox()}</div>` : '';
    const boxes = two
      ? `<div class="uploads two"><div class="upbox"><div class="uphead"><span class="n">1</span>${type === 'ce' ? 'Quotation programme' : 'Revised programme'}<span class="faint">to review</span></div>${reviewBox}</div>
          <div class="upbox"><div class="uphead"><span class="n">2</span>${type === 'ce' ? 'Accepted Programme' : 'Earlier programme'}<span class="faint">to compare against</span></div>${vCompareBox()}</div></div>`
      : `<div class="uploads">${reviewBox}</div>`;

    let rest = '';
    if (nr.file) {
      rest = `<div class="grid two">
          ${fld('Reference', `<input data-nr="reference" value="${esc(nr.meta.reference)}" placeholder="${type === 'ce' ? 'e.g. CE 14 quotation programme' : 'e.g. Programme 12 rev A'}">`)}
          ${fld('Date submitted', `<input type="date" data-nr="submittedDate" value="${esc(nr.meta.submittedDate)}">`)}
        </div>
        <div class="sub-title">Narrative or method statement <span class="faint">optional · read and checked</span></div>
        ${nr.narratives.length ? `<div class="files">${nr.narratives.map((f, i) => fileRow(f, 'clear-narr', i)).join('')}</div>` : ''}
        ${S.docBusy === 'Narrative' ? '<div class="drop slim busy"><span class="spinner sm"></span> Reading…</div>' : `<div class="drop slim" data-drop="narrative">Drop the narrative here · PDF or Word<input type="file" hidden multiple accept=".pdf,.docx,.txt"></div>`}
        ${!nr.narratives.length ? `<label class="chk"><input type="checkbox" data-nr-check="narrative" ${nr.meta.narrative ? 'checked' : ''}> A narrative was submitted but I haven't added it</label>` : ''}
        ${type === 'revised' ? fld('Compensation events implemented since the last acceptance', `<input data-nr="implementedCEs" value="${esc(nr.meta.implementedCEs)}" placeholder="Optional, e.g. CE-12, CE-15">`) : ''}
        <button class="btn primary big wide" data-action="run">Run review</button>`;
    }
    return `<div class="narrow">
      <div class="pagehead"><div><h1>Review a ${esc(doc)}</h1><p class="sub">${esc(p.name)} · ${esc(t.short || '')}${p.mainOption ? ` Option ${esc(p.mainOption)}` : ''}</p></div></div>
      <div class="panel stack hero-panel">
        ${typeSel}
        ${ceBox}
        ${boxes}
        ${ceDocsBox}
        ${box3}
        ${rest}
      </div>
      ${hist ? `<div class="section-title">Previous reviews</div><div class="panel history">${hist}</div>` : ''}
    </div>`;
  }

  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  // Box 3 (clause 62.2): the compensation event's own documents.
  const CE_KINDS = ['Instruction', 'Notification', 'Quotation', 'Drawing', 'Programme', 'Other'];
  function vCeDocsBox() {
    const docs = S.nr.ceDocs || [];
    const rows = docs.map((d, i) => `<div class="file doc"><span class="ext">${esc(d.name.split('.').pop())}</span><span class="nm" title="${esc(d.name)}">${esc(d.name)}</span>
      <select class="doctype t-${d.kind === 'Instruction' || d.kind === 'Notification' ? 'cd' : d.kind === 'Drawing' ? 'scope' : 'other'}" data-ce-kind="${i}" title="Change what this document is">${CE_KINDS.map(k => `<option${d.kind === k ? ' selected' : ''}>${k}</option>`).join('')}</select>
      <span class="meta">${d.date ? fd(d.date) : d.pages.some(p => p.trim()) ? `${d.pages.length} pp` : 'no text'}</span><button class="icon" data-action="ce-del" data-i="${i}" title="Remove">✕</button></div>`).join('');
    const drop = S.docBusy === 'CE' ? `<div class="drop slim busy"><span class="spinner sm"></span> ${esc(S.docMsg || 'Reading…')}</div>`
      : `<div class="drop ${docs.length ? 'slim' : 'mid low'}" data-drop="cedocs">${docs.length ? '<b>Add more</b>' : '<b>Drop the CE documents</b>PDF or Word · the dividing date and CE reference are read from the instruction'}<input type="file" hidden multiple accept=".pdf,.docx,.docm,.txt"></div>`;
    return `${rows ? `<div class="files">${rows}</div>` : ''}${drop}`;
  }
  // Read dropped CE documents, sort them, and fill in the dividing date and CE reference if still blank.
  async function addCeDocs(files) {
    S.docBusy = 'CE'; render();
    for (const [i, f] of files.entries()) {
      S.docMsg = `Reading ${files.length > 1 ? `${i + 1} of ${files.length}: ` : ''}${f.name}`; render();
      try {
        // Scanned drawings have no text; they are still listed.
        let pages = [];
        try { pages = await Docs.extract(f, () => {}); } catch { pages = []; }
        S.nr.ceDocs.push({ name: f.name, size: f.size, pages, kind: null });
      } catch (e) { toast(e.message); }
    }
    try {
      const r = await api('POST', `/api/projects/${S.p.id}/ce-docs`, { docs: S.nr.ceDocs.map(d => ({ name: d.name, kind: d.userKind ? d.kind : null, pages: d.pages })) });
      r.list.forEach((x, i) => { const d = S.nr.ceDocs[i]; if (d) { if (!d.userKind) d.kind = x.kind; d.date = x.date; d.ref = x.ref; } });
      const set = [];
      if (!S.nr.meta.dividingDate && r.suggestedDividingDate) { S.nr.meta.dividingDate = r.suggestedDividingDate; S.nr.updateId = null; set.push(`dividing date ${fd(r.suggestedDividingDate)}`); }
      if (!S.nr.meta.ceRef && r.suggestedRef) { S.nr.meta.ceRef = r.suggestedRef; set.push(r.suggestedRef); }
      if (set.length) toast(`From the ${r.instruction ? 'instruction' : 'notification'}: ${set.join(' and ')}. Check they are right.`);
    } catch (e) { toast(e.message); }
    S.docBusy = null; render();
  }

  // Box 4 (clause 62.2): the Supervisor's site records up to the dividing date.
  function vRecordsBox() {
    const nr = S.nr, recs = nr.records || [];
    const u = nr.updateId && (S.p.updates || []).find(x => x.id === nr.updateId);
    const rows = recs.map((r, i) => fileRow({ name: r.name, size: r.size, pagesCount: r.pages.length }, 'rec-del', i)).join('');
    const drop = S.docBusy === 'Records' ? `<div class="drop slim busy"><span class="spinner sm"></span> ${esc(S.docMsg || 'Reading…')}</div>`
      : `<div class="drop ${recs.length ? 'slim' : 'mid low'}" data-drop="records">${recs.length ? '<b>Add more diaries</b>' : '<b>Drop the site diaries</b>PDF or Word · all of them up to the dividing date'}<input type="file" hidden multiple accept=".pdf,.docx,.txt"></div>`;
    let action = '';
    if (u) {
      const s2 = u.summary || {};
      action = `<div class="rec-result"><span>${ICON.check} Up to ${fd(u.dividingDate)} the site records move planned Completion ${fd(s2.completionWas)} → ${fd(s2.completionNow)}${s2.movement ? ` (${Math.abs(s2.movement)} days ${s2.movement > 0 ? 'later' : 'earlier'})` : ''}. This goes in the report.</span>
        <span class="btnrow"><button class="btn small ghost" data-action="dl-update" data-id="${u.id}">Download programme</button><button class="btn small ghost" data-action="open-update">Check again</button></span></div>`;
    } else if (recs.length) {
      const need = !nr.meta.dividingDate ? 'Enter the dividing date above first.' : !compareReady() ? 'Add the Accepted Programme in box 2 first.' : '';
      action = need ? `<div class="hintline">${ICON.info} ${need}</div>` : `<button class="btn primary" data-action="open-update">Find the progress up to ${fd(nr.meta.dividingDate)}</button>`;
    }
    return `${rows ? `<div class="files">${rows}</div>` : ''}${drop}${action}`;
  }
  const compareReady = () => { const c = S.nr.compare || {}; return c.kind === 'file' ? !!c.fileId : !!c.kind && c.kind !== 'none'; };
  const compareSpec = () => { const c = S.nr.compare || { kind: 'none' }; return c.kind === 'file' ? { kind: 'file', fileId: c.fileId } : c; };
  // A readable name for whatever is in box 2.
  function compareName() {
    const c = S.nr.compare || {};
    if (c.kind === 'file') return c.file?.name || '';
    if (c.kind === 'accepted') { const e = c.id ? accList().find(x => x.id === c.id) : acceptedAt(S.nr.meta.dividingDate); return e ? `${nameOf(e.name)} (accepted ${fd(e.acceptedDate)})` : 'the Accepted Programme'; }
    if (c.kind === 'review') { const r = S.p.reviews.find(x => x.id === c.id); return r ? r.programme.name : ''; }
    if (c.kind === 'update') return 'the programme at the dividing date';
    return '';
  }

  // ---------- cost report ----------
  // The cost report app runs in a frame; it reads and saves this project's cost report through CostBridge.
  function vCost() {
    return `<div class="costwrap"><iframe id="costFrame" title="Cost report" src="cost/index.html?theme=${encodeURIComponent(document.documentElement.dataset.theme || 'dark')}&p=${encodeURIComponent(S.p.id)}"></iframe></div>`;
  }
  window.CostBridge = {
    async request(method, url, body) {
      const pid = S.p.id;
      if (method === 'GET' && /\/api\/projects\/?$/.test(url)) return [{ id: pid, name: S.p.name }];
      if (/\/api\/projects\/[^/?]+$/.test(url)) {
        if (method === 'GET') return api('GET', `/api/projects/${pid}/cost`);
        if (method === 'PUT') return api('PUT', `/api/projects/${pid}/cost`, body);
      }
      throw new Error('Not available inside the programme review app.');
    },
    async programmeDates(file, onMsg = () => {}) {
      const f = await programmeFile(file, onMsg);
      onMsg('Reading the programme…');
      return api('POST', `/api/projects/${S.p.id}/programme-dates?name=${encodeURIComponent(f.name)}`, f, true);
    }
  };

  // ---------- programme at the dividing date, from the Supervisor's records ----------
  function vUpdate() {
    const U = S.upd, nr = S.nr, dd = nr.meta.dividingDate;
    const backBar = `<div class="pagehead"><div><h1>Programme at the dividing date</h1><p class="sub">${esc(S.p.name)}${nr.meta.ceRef ? ` · ${esc(nr.meta.ceRef)}` : ''}</p></div><button class="btn ghost" data-action="upd-close">← Back to the review</button></div>`;
    if (U.busy) return `<div class="narrow">${backBar}<div class="panel center"><div class="spinner"></div><p>${esc(U.busy)}</p></div></div>`;

    if (U.result) {
      const s = U.result.update.summary;
      return `<div class="narrow">${backBar}<div class="panel stack hero-panel">
        <div class="result-big"><div><span class="k">Planned Completion</span><b>${fd(s.completionWas)} → ${fd(s.completionNow)}</b>
          <span class="${s.movement > 0 ? 'neg' : 'muted'}">${s.movement == null ? '' : s.movement === 0 ? 'No change' : `${Math.abs(s.movement)} days ${s.movement > 0 ? 'later' : 'earlier'}`}</span></div></div>
        <p class="muted">${s.fromRecords} activities updated from the Supervisor's records${s.asPlanned ? `, ${s.asPlanned} taken as progressed to plan` : ''}. The remaining work was rescheduled from ${fd(dd)} through the logic of ${esc(compareName())}.</p>
        <div class="btnrow"><button class="btn primary" data-action="upd-close">Back to the review</button><button class="btn" data-action="dl-update" data-id="${U.result.update.id}">Download for MS Project / P6</button></div>
        <p class="hint">The download is MS Project XML. It opens in MS Project and can be imported into P6. Activity IDs are kept in an "Activity ID" column.</p>
      </div></div>`;
    }

    const top = `<div class="panel"><div class="kv">
      <div><span>Dividing date</span><b>${fd(dd)}</b></div>
      <div><span>Programme updated</span><b>${esc(compareName())}</b></div>
      <div><span>Site records</span><b>${plural((nr.records || []).length, 'file')} · ${plural((nr.records || []).reduce((n, r) => n + r.pages.length, 0), 'page')}</b></div>
    </div></div>`;
    if (!U.scan) return `<div class="narrow">${backBar}${top}<div class="panel"><p class="muted">No progress found yet.</p></div></div>`;

    const sc = U.scan;
    const evText = r => r.evidence.slice(0, 2).map(e => `<div class="ev"><b>${fd(e.date)}</b> ${esc(e.text.replace(/^[-–•\s]+/, ''))}</div>`).join('') + (r.evidenceCount > 2 ? `<div class="faint">and ${r.evidenceCount - 2} more</div>` : '');
    const rows = sc.proposals.map((r, i) => `<tr class="${r.include ? '' : 'off'}">
      <td><input type="checkbox" data-upd-inc="${i}" ${r.include ? 'checked' : ''}></td>
      <td>${r.choices ? `<select data-upd-pick="${i}" class="pick"><option value="">Which ${esc(r.name)}?</option>${r.choices.map(c => `<option value="${esc(c.key)}"${c.key === r.key && r.picked ? ' selected' : ''}>${esc(c.code)} · ${esc(c.where)} · planned ${fd(c.plannedStart)}</option>`).join('')}</select>`
        : `<b>${esc(r.code)}</b> ${esc(r.name)}<div class="faint">${esc(r.where || '')} · planned ${fd(r.plannedStart)} – ${fd(r.plannedFinish)}</div>`}
        <div class="evcell">${evText(r)}</div></td>
      <td><input type="date" data-upd-f="actualStart" data-i="${i}" value="${esc(r.actualStart || '')}" max="${esc(dd)}"></td>
      <td><input type="date" data-upd-f="actualFinish" data-i="${i}" value="${esc(r.actualFinish || '')}" max="${esc(dd)}" title="Leave blank if still in progress">
        ${r.actualFinish ? '' : `<div class="pctline"><input type="number" min="0" max="99" data-upd-f="pct" data-i="${i}" value="${esc(r.pct)}" class="pct">% done</div>`}</td></tr>`).join('');
    const unrec = sc.unrecorded;
    return `<div class="narrow wide">${backBar}${top}
      <div class="panel stack">
        <div class="ph"><span class="ic">${ICON.check}</span><div><h2>Progress found</h2><p>${sc.days} diary days read up to ${fd(dd)}${sc.later ? ` (${sc.later} later entries ignored)` : ''}${sc.undated ? `, ${sc.undated} pages without a date` : ''}. Tick what is right and correct any dates. Rows asking "which activity?" match several activities with the same name.</p></div></div>
        ${sc.proposals.length ? `<div class="tablewrap"><table class="updt"><thead><tr><th></th><th>Activity and what the diaries say</th><th>Started</th><th>Finished</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">No activities were recognised in the diaries. Check they are text (not scanned images) and cover the dates up to the dividing date.</p>'}
        <div class="sub-title">Work planned to start by ${fd(dd)} with nothing in the diaries <span class="faint">${unrec.length} activities</span></div>
        <div class="seg block"><button data-action="upd-asplanned" data-v="1" class="${U.asPlanned ? 'on' : ''}">Treat it as done to plan</button><button data-action="upd-asplanned" data-v="0" class="${U.asPlanned ? '' : 'on'}">Treat it as not started</button></div>
        ${unrec.length ? `<details class="more"><summary>Show them</summary><div class="tablewrap"><table class="updt small"><tbody>${unrec.slice(0, 80).map(a => `<tr><td><b>${esc(a.code)}</b> ${esc(a.name)}</td><td>${fd(a.plannedStart)} – ${fd(a.plannedFinish)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
        <button class="btn primary big wide" data-action="upd-build">Create the programme at ${fd(dd)}</button>
      </div></div>`;
  }

  async function updScan() {
    const U = S.upd;
    U.busy = 'Reading the diaries and matching them to the programme…'; render();
    try {
      U.scan = await api('POST', `/api/projects/${S.p.id}/progress/scan`, { dividingDate: S.nr.meta.dividingDate, base: compareSpec(), records: (S.nr.records || []).map(r => ({ name: r.name, pages: r.pages })) });
    } catch (e) { toast(e.message); }
    U.busy = null; render();
  }
  async function updBuild() {
    const U = S.upd;
    const updates = U.scan.proposals.filter(r => r.include && r.actualStart && (!r.choices || r.picked)).map(r => ({ key: r.key, actualStart: r.actualStart, actualFinish: r.actualFinish || null, pct: +r.pct || 0 }));
    U.busy = 'Updating the programme and rescheduling the remaining work…'; render();
    try {
      const res = await api('POST', `/api/projects/${S.p.id}/progress/build`, { dividingDate: S.nr.meta.dividingDate, base: compareSpec(), updates, asPlanned: U.asPlanned, ceRef: S.nr.meta.ceRef });
      const nr = S.nr; Object.assign(S.p, res.project); S.nr = nr;
      U.result = res; S.nr.updateId = res.update.id;
    } catch (e) { toast(e.message); }
    U.busy = null; render();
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
    const accRow = accList().map(x => `<div class="file doc"><span class="ext">${esc(nameOf(x.name).split('.').pop())}</span><span class="nm" title="${esc(nameOf(x.name))}">${esc(nameOf(x.name))}</span>
      <span class="doctype t-prog">${x.id === acc?.id ? 'Accepted Programme' : 'Earlier accepted'}</span>
      <input type="date" class="accdate" data-acc-date="${x.id}" value="${esc(x.acceptedDate || '')}" title="Date it was accepted">
      <button class="icon" data-action="del-accepted" data-id="${x.id}" title="Remove">✕</button></div>`).join('')
      + (p.updates || []).map(u => `<div class="file doc"><span class="ext">xml</span><span class="nm" title="${esc(u.name)}">At the dividing date ${fd(u.dividingDate)}${u.ceRef ? ` · ${esc(u.ceRef)}` : ''}</span>
      <span class="doctype t-upd">From records</span><button class="btn small ghost" data-action="dl-update" data-id="${u.id}">Download</button>
      <button class="icon" data-action="del-update" data-id="${u.id}" title="Remove">✕</button></div>`).join('');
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
    if (el.id === 'typeSel') return setType(el.value);
    if (el.dataset.ceKind) { const d = S.nr.ceDocs[+el.dataset.ceKind]; if (d) { d.kind = el.value; d.userKind = true; } return render(); }
    // The progress table on the dividing-date screen.
    if (S.upd?.scan && (el.dataset.updInc || el.dataset.updPick || el.dataset.updF)) {
      const rows = S.upd.scan.proposals;
      if (el.dataset.updInc) rows[+el.dataset.updInc].include = el.checked;
      if (el.dataset.updPick) {
        const r = rows[+el.dataset.updPick], c = r.choices.find(x => x.key === el.value);
        if (c) Object.assign(r, { key: c.key, code: c.code, where: c.where, plannedStart: c.plannedStart, plannedFinish: c.plannedFinish, picked: true, include: true });
        else Object.assign(r, { picked: false, include: false });
      }
      if (el.dataset.updF) { const r = rows[+el.dataset.i]; r[el.dataset.updF] = el.value || null; if (el.dataset.updF === 'actualFinish') r.pct = el.value ? 100 : Math.min(r.pct, 95); }
      return render();
    }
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
      const [kind, cid] = el.value.split(':');
      S.nr.compare = cid ? { kind, id: cid } : { kind };
      S.nr.updateId = null; // the site-records result was built from the old box 2 programme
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
    if (el.dataset.nr) { S.nr.meta[el.dataset.nr] = el.value; if (el.dataset.nr === 'dividingDate') { S.nr.updateId = null; return render(); } }
    if (el.dataset.accDate) {
      try { Object.assign(S.p, await api('PUT', `/api/projects/${S.p.id}/accepted/${el.dataset.accDate}`, { acceptedDate: el.value })); render(); } catch (e) { toast(e.message); }
      return;
    }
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
        if (kind === 'programme') S.nr.file = f; else { S.nr.compare = { kind: 'file', file: f, fileId: f.id }; S.nr.updateId = null; }
      } catch (e) { toast(e.message); }
      S[busyKey] = null;
      return render();
    }
    if (kind === 'docs') return addDocuments(files);
    if (kind === 'cedocs') return addCeDocs(files);
    if (kind === 'records') {
      S.docBusy = 'Records'; render();
      try {
        for (const [i, f] of files.entries()) {
          S.docMsg = `Reading ${files.length > 1 ? `${i + 1} of ${files.length}: ` : ''}${f.name}`; render();
          S.nr.records.push(await readDoc(f, 'Records'));
        }
      } catch (e) { toast(e.message); }
      S.nr.updateId = null; S.docBusy = null; render();
      return;
    }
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
    if (programme) {
      S.docBusy = null; render();
      const d = await askAcceptedDate(programme.name);
      if (d) {
        S.docBusy = 'docs'; S.docMsg = `Reading ${programme.name}`; render();
        try { await saveAccepted(programme, d); added.programme = true; } catch (e) { problems.push(e.message); }
      }
    }
    await loadContractData();
    S.docBusy = null; render();
    const parts = Object.entries(added).filter(([k, v]) => v && k !== 'programme').map(([k, v]) => `${v} ${k}`);
    const msg = [parts.length && `Added ${parts.join(', ')}.`, added.programme && 'Accepted Programme saved.', applied.size && `Filled in: ${[...applied].join(', ')}.`, problems.length && problems.join(' ')].filter(Boolean).join(' ');
    if (msg) toast(msg);
  }
  async function saveAccepted(file, acceptedDate) {
    await upload(await programmeFile(file, () => {}), 'accepted', `&acceptedDate=${encodeURIComponent(acceptedDate || '')}`);
    const nr = S.nr; await openProject(S.p.id); S.nr = nr;
    if (S.nr.compare?.kind === 'none' && S.nr.meta.type !== 'first') S.nr.compare = { kind: 'accepted' };
  }
  // The programme at the dividing date, as MS Project XML (opens in MS Project; imports into P6).
  async function downloadUpdate(uid) {
    try {
      const { name, xml } = await api('GET', `/api/projects/${S.p.id}/updates/${uid}`);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
      a.download = name.replace(/[<>:"/\\|?*]/g, '_');
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { toast(e.message); }
  }

  // When was it accepted? This decides which Accepted Programme applies at a compensation event's dividing date.
  function askAcceptedDate(name) {
    return new Promise(resolve => {
      S.ask = resolve;
      openModal(`<h2>Accepted Programme</h2>
        <p class="muted" style="font-size:13.5px;margin:0 0 14px">${esc(nameOf(name))}</p>
        ${fld('Date it was accepted', `<input type="date" id="ask-date" value="${today()}" autofocus>`)}
        <p class="hint">Earlier Accepted Programmes are kept. For a compensation event, the one current at the dividing date is used.</p>
        <div class="actions"><button class="btn ghost" data-action="ask-cancel">Cancel</button><button class="btn primary" data-action="ask-ok">Save</button></div>`);
    });
  }

  const ACTIONS = {
    tab: async el => { S.tab = el.dataset.tab; location.hash = ''; if (S.tab === 'project' && !S.cd) await loadContractData(); render(); },
    theme: () => toggleTheme(),
    'new-project': () => newProjectModal(),
    'clear-file': () => { S.nr.file = null; render(); },
    'clear-cmp-file': () => { S.nr.compare = { kind: 'file' }; render(); },
    'set-accepted': async () => {
      const d = await askAcceptedDate(S.review.programme.name);
      if (!d) return;
      try {
        await api('POST', `/api/projects/${S.p.id}/accepted`, { reviewId: S.review.id, acceptedDate: d });
        const nr = S.nr; await openProject(S.p.id); S.nr = nr;
        if (S.nr.compare?.kind !== 'file') S.nr.compare = defaultCompare(S.nr.meta.type);
        renderReview(S.review.id); toast('Set as the Accepted Programme.');
      } catch (e) { toast(e.message); }
    },
    'clear-narr': el => { S.nr.narratives.splice(+el.dataset.i, 1); render(); },
    'add-row': el => { (S.p.dates[el.dataset.key] = S.p.dates[el.dataset.key] || []).push({ ref: '', description: '', date: null }); save(); render(); },
    'del-row': el => { S.p.dates[el.dataset.key].splice(+el.dataset.i, 1); save(); render(); },
    'del-accepted': async el => {
      if (!confirm('Remove this Accepted Programme from the project?')) return;
      Object.assign(S.p, await api('DELETE', `/api/projects/${S.p.id}/accepted/${el.dataset.id || ''}`));
      if (S.nr?.compare?.kind === 'accepted' && (S.nr.compare.id === el.dataset.id || !S.p.accepted)) S.nr.compare = defaultCompare(S.nr.meta.type);
      render();
    },
    'del-update': async el => {
      if (!confirm('Remove this programme at the dividing date?')) return;
      Object.assign(S.p, await api('DELETE', `/api/projects/${S.p.id}/updates/${el.dataset.id}`));
      if (S.nr?.compare?.id === el.dataset.id) S.nr.compare = defaultCompare(S.nr.meta.type);
      render();
    },
    'dl-update': el => downloadUpdate(el.dataset.id),
    'open-update': () => { S.upd = { scan: null, asPlanned: true, result: null }; window.scrollTo(0, 0); updScan(); },
    'ce-del': el => { S.nr.ceDocs.splice(+el.dataset.i, 1); render(); },
    'rec-del': el => { S.nr.records.splice(+el.dataset.i, 1); S.nr.updateId = null; render(); },
    'del-review-row': async el => {
      if (!confirm('Delete this review? This cannot be undone.')) return;
      try {
        await api('DELETE', `/api/projects/${S.p.id}/reviews/${el.dataset.id}`);
        const nr = S.nr; await openProject(S.p.id); S.nr = nr;
        if (S.nr.compare?.id === el.dataset.id) S.nr.compare = defaultCompare(S.nr.meta.type);
        render(); toast('Review deleted.');
      } catch (e) { toast(e.message); }
    },
    'upd-close': () => { S.upd = null; render(); },
    'upd-scan': () => updScan(),
    'upd-build': () => updBuild(),
    'upd-asplanned': el => { S.upd.asPlanned = el.dataset.v === '1'; render(); },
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
      // A first programme stands on its own; revised and CE programmes need the programme in box 2.
      const c = S.nr.meta.type === 'first' ? { kind: 'none' } : S.nr.compare || { kind: 'file' };
      if (c.kind === 'none' || (c.kind === 'file' && !c.fileId)) throw new Error(`Add the ${S.nr.meta.type === 'ce' ? 'Accepted Programme' : 'earlier programme'} to compare against in box 2, or choose one saved on the project.`);
      const meta = { ...S.nr.meta, narrative: S.nr.meta.narrative || S.nr.narratives.length > 0 };
      if (meta.type !== 'ce') { delete meta.ceRef; delete meta.dividingDate; delete meta.quotedDelay; }
      else if (S.nr.updateId) meta.updateId = S.nr.updateId;
      const body = { programmeFileId: S.nr.file.id, compareTo: c.kind === 'file' ? { kind: 'file', fileId: c.fileId } : c, meta, narrativeDocs: S.nr.narratives.map(n => ({ name: n.name, pages: n.pages })), ceDocs: S.nr.meta.type === 'ce' ? (S.nr.ceDocs || []).map(d => ({ name: d.name, kind: d.kind, pages: d.pages })) : [] };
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
  function closeModal() { modal.hidden = true; modal.innerHTML = ''; if (S.ask) { const r = S.ask; S.ask = null; r(null); } }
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
    'ask-ok': () => { const v = document.getElementById('ask-date')?.value || today(); const r = S.ask; S.ask = null; closeModal(); r?.(v); },
    'ask-cancel': () => closeModal(),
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
