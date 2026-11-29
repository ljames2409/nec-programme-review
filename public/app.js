// NEC Programme Review - app shell (fully offline).
(function () {
  const { esc, fd } = Report;
  const main = document.getElementById('main');
  const S = { state: null, p: null, tab: 'review', review: null, busy: false, nr: null };

  // ---------- server (desktop) or in-browser engine (web version) ----------
  const WEB = !!window.LocalAPI;
  const FORMATS = WEB ? 'P6 .xer · MS Project .xml' : 'P6 .xer · MS Project .mpp / .xml';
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
      const { reviews, ...p } = S.p;
      try { await api('PUT', `/api/projects/${S.p.id}`, p); } catch (e) { toast('Not saved: ' + e.message); }
    }, 400);
  }

  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const size = n => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
  const terms = () => S.state.contracts[S.p.contract] || {};
  const freshReview = () => ({ file: null, meta: { type: S.p?.accepted || S.p?.reviews?.length ? 'revised' : 'first', reference: '', submittedDate: today(), narrative: false, implementedCEs: '' } });

  async function loadState() { S.state = await api('GET', '/api/state'); }
  async function openProject(id) {
    S.p = await api('GET', `/api/projects/${id}`);
    S.p.scope = S.p.scope || {};
    try { localStorage.setItem('pr.last', id); } catch { /* ignore */ }
    if (!S.nr || S.nr.pid !== id) S.nr = { pid: id, ...freshReview() };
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
    return `<div class="welcome"><h1>NEC programme review</h1>
      <p>Check a Contractor's programme against the contract and get a detailed acceptance report. ${WEB ? 'Your projects and programmes stay in this browser and are never uploaded.' : 'Everything runs on this PC.'}</p>
      <button class="btn primary big" data-action="new-project">Set up a project</button></div>`;
  }

  function vReview() {
    const p = S.p, nr = S.nr, t = terms();
    if (S.busy) return `<div class="narrow"><div class="panel center"><div class="spinner"></div><p>Checking the programme…</p></div></div>`;
    const needsDates = !p.dates.startingDate && !p.dates.completionDate;
    const hist = p.reviews.map(r => `<button data-action="open-review" data-id="${r.id}">
      <span class="t">${esc(r.meta?.reference || r.programme?.name || 'Programme')}</span>
      <span class="pill ${r.verdict}">${esc(Report.VERDICT[r.verdict]?.label || r.verdict)}</span>
      <span class="s">${fd(r.createdAt.slice(0, 10))} · ${r.meta?.type === 'revised' ? 'Revised' : 'First'} ${esc(t.doc || 'programme')}</span></button>`).join('');

    let form = '';
    if (!nr.file) {
      form = `<div class="drop big" data-drop="programme"><b>Drop the programme here</b>or click to choose · ${FORMATS}<input type="file" hidden accept=".xer,.xml,.mpp,.pdf,.pp"></div>`;
    } else {
      const acc = p.accepted;
      form = `${fileRow(nr.file, 'clear-file')}
        <div class="seg block"><button data-action="nr-type" data-v="first" class="${nr.meta.type === 'first' ? 'on' : ''}">First (clause 31)</button><button data-action="nr-type" data-v="revised" class="${nr.meta.type === 'revised' ? 'on' : ''}">Revised (clause 32)</button></div>
        <div class="grid two">
          ${fld('Reference', `<input data-nr="reference" value="${esc(nr.meta.reference)}" placeholder="e.g. Programme 12 rev A">`)}
          ${fld('Date submitted', `<input type="date" data-nr="submittedDate" value="${esc(nr.meta.submittedDate)}">`)}
        </div>
        <label class="chk"><input type="checkbox" data-nr-check="narrative" ${nr.meta.narrative ? 'checked' : ''}> A narrative or method statement was submitted with it</label>
        ${nr.meta.type === 'revised' ? `
          ${fld('Compensation events implemented since the last acceptance', `<input data-nr="implementedCEs" value="${esc(nr.meta.implementedCEs)}" placeholder="Optional, e.g. CE-12, CE-15">`)}
          <div class="accepted">${acc
            ? `<span class="muted">Compared with the Accepted Programme</span><span class="nm">${esc(acc.name)}</span><button class="btn small ghost" data-action="pick-accepted">Change</button>`
            : `<span class="muted">No Accepted Programme to compare with.</span><button class="btn small ghost" data-action="pick-accepted">Add one</button>`}
            <input type="file" id="acceptedFile" hidden accept=".xer,.xml,.mpp"></div>` : ''}
        <button class="btn primary big wide" data-action="run">Run review</button>`;
    }
    return `<div class="narrow">
      <div class="pagehead"><h1>Review a ${esc(t.doc || 'programme')}</h1></div>
      ${needsDates ? `<div class="note warn">Add the contract dates on the <a href="#" data-action="tab" data-tab="project">Project</a> tab so they can be checked.</div>` : ''}
      <div class="panel stack">${form}</div>
      ${hist ? `<div class="section-title">Previous reviews</div><div class="panel history">${hist}</div>` : ''}
    </div>`;
  }
  const fld = (label, control) => `<label class="fld"><span>${label}</span>${control}</label>`;
  const fileRow = (f, action) => `<div class="file"><span class="ext">${esc(f.name.split('.').pop())}</span><span class="nm" title="${esc(f.name)}">${esc(f.name)}</span><span class="meta">${size(f.size)}</span><button class="icon" data-action="${action}" title="Remove">✕</button></div>`;

  function vProject() {
    const p = S.p, d = p.dates, c = terms(), sc = p.scope;
    const B = (path, v, type = 'text', extra = '') => `<input type="${type}" data-path="${path}" value="${esc(v ?? '')}" ${extra}>`;
    const rows = (key, withRef, ph) => `<div class="rows">${(d[key] || []).map((x, i) => `<div class="row ${withRef ? 'r3' : 'r2'}">
      ${withRef ? B(`dates.${key}.${i}.ref`, x.ref, 'text', 'placeholder="Ref"') : ''}
      ${B(`dates.${key}.${i}.description`, x.description, 'text', `placeholder="${ph}"`)}
      ${B(`dates.${key}.${i}.date`, x.date, 'date')}
      <button class="icon" data-action="del-row" data-key="${key}" data-i="${i}" title="Remove">✕</button></div>`).join('')}</div>
      <button class="btn small ghost" data-action="add-row" data-key="${key}">＋ Add</button>`;
    return `<div class="narrow">
      <div class="pagehead"><h1>Project</h1><span class="sub">Saved automatically</span></div>
      <div class="panel">
        <div class="section-title">Details</div>
        <div class="grid two">
          ${fld('Project name', B('name', p.name))}${fld('Reference', B('ref', p.ref))}
          ${fld('Client', B('client', p.client))}${fld(esc(c.submitter || 'Contractor'), B('contractor', p.contractor))}
          ${fld(`${esc(c.acceptor || 'Project Manager')} name`, B('acceptorName', p.acceptorName))}
        </div>
        <div class="section-title">Contract</div>
        <div class="grid two">
          ${fld('Form of contract', `<select data-path="contract">${Object.entries(S.state.contracts).map(([k, v]) => `<option value="${k}"${p.contract === k ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`)}
          ${fld('Main Option', `<select data-path="mainOption">${(c.options || []).map(o => `<option${p.mainOption === o ? ' selected' : ''}>${o}</option>`).join('')}</select>`)}
        </div>
        <label class="chk" style="margin-top:12px"><input type="checkbox" data-path="secondary.x5" ${p.secondary.x5 ? 'checked' : ''}> X5 Sectional Completion</label>

        <div class="section-title">Contract dates</div>
        <div class="grid two">
          ${fld('Starting Date', B('dates.startingDate', d.startingDate, 'date'))}
          ${fld('Completion Date', B('dates.completionDate', d.completionDate, 'date'))}
          ${fld('Current Completion Date <span class="faint">if changed by CEs</span>', B('dates.currentCompletionDate', d.currentCompletionDate, 'date'))}
        </div>
        <div class="sub-title">Access dates</div>${rows('accessDates', false, 'Part of the Site')}
        <div class="sub-title">Key Dates</div>${rows('keyDates', true, 'Condition to be met')}
        ${p.secondary.x5 ? `<div class="sub-title">Sections</div>${rows('sections', true, 'Section')}` : ''}

        <div class="section-title">What the Scope requires of the programme</div>
        <div class="grid two">
          ${fld('File format', `<select data-path="scope.format"><option value="">Any</option><option value="xer"${sc.format === 'xer' ? ' selected' : ''}>Primavera P6 (.xer)</option><option value="msp"${sc.format === 'msp' ? ' selected' : ''}>Microsoft Project</option></select>`)}
          ${fld('Longest activity allowed (days)', B('scope.maxDuration', sc.maxDuration, 'number', 'min="0" placeholder="No limit"'))}
        </div>
        <div class="checks">
          <label class="chk"><input type="checkbox" data-path="scope.resourced" ${sc.resourced ? 'checked' : ''}> Resource-loaded</label>
          <label class="chk"><input type="checkbox" data-path="scope.narrative" ${sc.narrative ? 'checked' : ''}> Narrative with each submission</label>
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
      <button class="btn ghost" data-action="delete-review">Delete</button><button class="btn" data-action="copy-response">Copy response</button><button class="btn primary" data-action="print">Save as PDF</button></div>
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
    if (el.type === 'file' && el.closest('[data-drop]') && el.files[0]) handleDrop(el.closest('[data-drop]'), el.files[0]);
  });
  document.addEventListener('input', e => { if (e.target.dataset.nr) S.nr.meta[e.target.dataset.nr] = e.target.value; });

  function bindDrops() {
    main.querySelectorAll('[data-drop]').forEach(z => {
      z.addEventListener('click', ev => { if (ev.target.tagName !== 'INPUT') z.querySelector('input').click(); });
      z.addEventListener('dragover', ev => { ev.preventDefault(); z.classList.add('over'); });
      z.addEventListener('dragleave', () => z.classList.remove('over'));
      z.addEventListener('drop', ev => { ev.preventDefault(); z.classList.remove('over'); if (ev.dataTransfer.files[0]) handleDrop(z, ev.dataTransfer.files[0]); });
    });
  }
  async function handleDrop(zone, file) {
    if (/\.(pdf|pp)$/i.test(file.name)) {
      return toast(/\.pp$/i.test(file.name) ? 'Asta .pp files can\'t be read. Ask for a P6 .xer or MS Project export.' : `A PDF can't be checked. Ask for the native file (${FORMATS}).`);
    }
    if (WEB && /\.mpp$/i.test(file.name)) return toast('The web version can\'t open .mpp files. In MS Project use File > Save As and choose XML Format, then add the .xml.');
    zone.innerHTML = `<b>Uploading…</b>${esc(file.name)}`;
    try { S.nr.file = await upload(file, 'upload'); } catch (e) { toast(e.message); }
    render();
  }
  async function setAccepted(file) {
    toast('Saving the Accepted Programme…');
    try { await upload(file, 'accepted'); const nr = S.nr; await openProject(S.p.id); S.nr = nr; toast('Accepted Programme saved.'); } catch (e) { toast(e.message); }
    render();
  }

  const ACTIONS = {
    tab: el => { S.tab = el.dataset.tab; location.hash = ''; render(); },
    'new-project': () => newProjectModal(),
    'nr-type': el => { S.nr.meta.type = el.dataset.v; render(); },
    'clear-file': () => { S.nr.file = null; render(); },
    'pick-accepted': () => document.getElementById('acceptedFile').click(),
    'add-row': el => { (S.p.dates[el.dataset.key] = S.p.dates[el.dataset.key] || []).push({ ref: '', description: '', date: null }); save(); render(); },
    'del-row': el => { S.p.dates[el.dataset.key].splice(+el.dataset.i, 1); save(); render(); },
    'delete-project': async () => {
      if (!confirm(`Delete "${S.p.name}" and all its reviews? This cannot be undone.`)) return;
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
      const { jobId } = await api('POST', `/api/projects/${S.p.id}/reviews`, { programmeFileId: S.nr.file.id, meta: S.nr.meta });
      for (;;) {
        await new Promise(r => setTimeout(r, 700));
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
    try { await loadState(); } catch (e) { main.innerHTML = `<div class="narrow"><div class="panel">Could not reach the app: ${esc(e.message)}</div></div>`; return; }
    let last = null; try { last = localStorage.getItem('pr.last'); } catch { /* ignore */ }
    const id = (S.state.projects.find(p => p.id === last) || S.state.projects[0])?.id;
    if (id) { try { await openProject(id); } catch { /* deleted */ } }
    if (location.hash && !S.p) location.hash = '';
    render();
  })();
})();
