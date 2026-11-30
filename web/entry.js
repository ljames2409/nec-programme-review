'use strict';
// Web version: the same checks as the desktop app, run entirely in the browser.
// Stands in for the local server: answers the app's /api/... calls from IndexedDB, so programmes and
// projects never leave the user's browser.
const { parseProgrammeBytes, displayName } = require('../src/parsers/bytes');
const { analyse } = require('../src/analysis');
const { framework, CONTRACTS } = require('../src/contracts');
const { newProject } = require('../src/project');
const { uid } = require('../src/util');
const { prepare, classify, applyContractData } = require('../src/documents');
const acc = require('../src/accepted');
const { costSeed } = require('../src/costseed');
const { analyseCeDocs } = require('../src/cedocs');
const { scanRecords, buildAtDividingDate, recordsEffect } = require('../src/progress');
const { toMspXml } = require('../src/export/mspdi');
const { programmeDates } = require('../src/progdates');

const VERSION = '1.2.0-web';

async function loadDocs(p) {
  const out = [];
  for (const d of p.documents || []) {
    const f = await get('files', d.id);
    out.push({ label: d.label, name: d.name, pages: f?.pages || [] });
  }
  return out;
}

// ---------- IndexedDB ----------
let dbp;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open('nec-programme-review', 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const s of ['projects', 'reviews', 'files']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error('This browser is blocking storage, so projects cannot be saved. Try a normal (not private) window.'));
    });
  }
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
    t.onerror = () => reject(t.error);
  });
}
const all = store => tx(store, 'readonly', s => s.getAll());
const get = (store, id) => tx(store, 'readonly', s => s.get(id));
const put = (store, v) => tx(store, 'readwrite', s => s.put(v));
const del = (store, id) => tx(store, 'readwrite', s => s.delete(id));

// ---------- programmes ----------
function readProgramme(name, bytes) {
  const ext = String(name).toLowerCase().split('.').pop();
  if (ext === 'mpp') throw new Error('The web version can\'t open .mpp files. In MS Project use File > Save As and choose XML Format (or print to PDF), then upload that.');
  if (ext === 'pdf') throw new Error('Add the PDF through the app so its activity table can be read.');
  if (ext === 'pp') throw new Error('Asta .pp files can\'t be read. Ask for a P6 .xer or MS Project .xml export, or a PDF.');
  const p = parseProgrammeBytes(name, bytes);
  if (!p) throw new Error('Upload the programme as P6 .xer, MS Project .xml or PDF.');
  return p;
}
const progBytes = programme => new TextEncoder().encode(JSON.stringify(programme));

const contractSummary = fw => ({ key: fw.key, label: fw.label, short: fw.short, terms: fw.terms, clauses: fw.clauses, items: fw.items, revisedItems: fw.revisedItems, reasons: fw.reasons, ceItems: fw.ceItems, ceReasons: fw.ceReasons, notes: fw.notes });

// The earlier programme to compare with. Revised and clause 62.2 programmes default to the Accepted Programme.
async function earlierProgramme(p, body, meta) {
  let c = body.compareTo;
  if (c === undefined) c = p.accepted && (meta.type === 'revised' || meta.type === 'ce') ? { kind: 'accepted' } : null;
  if (!c || !c.kind || c.kind === 'none') return null;
  if (c.kind === 'accepted') {
    // A compensation event is assessed against the Accepted Programme current at the dividing date.
    const { entry, atDividing, note } = acc.pick(p, { id: c.id, dividingDate: meta.type === 'ce' && !c.id ? meta.dividingDate : null });
    if (!entry) throw new Error(note || 'No Accepted Programme has been added to this project.');
    const f = await get('files', entry.id);
    if (!f) throw new Error('The Accepted Programme file is missing. Please add it again.');
    const when = entry.acceptedDate ? `, accepted ${entry.acceptedDate}` : '';
    const label = atDividing ? `the Accepted Programme current at the dividing date (${displayName(entry.name)}${when})` : `the Accepted Programme (${displayName(entry.name)}${when})`;
    return { programme: readProgramme(f.name, f.bytes), note, compare: { kind: 'accepted', name: displayName(entry.name), label, acceptedDate: entry.acceptedDate || null } };
  }
  if (c.kind === 'update') {
    const u = (p.updates || []).find(x => x.id === c.id);
    const f = u && await get('files', u.id);
    if (!f) throw new Error('That programme at the dividing date is no longer on the project.');
    return { programme: readProgramme(f.name, f.bytes), compare: { kind: 'update', name: u.name, label: `the programme at the dividing date (${u.dividingDate}, updated from the Supervisor's records)` } };
  }
  if (c.kind === 'review') {
    const r = await get('reviews', c.id);
    const f = r && await get('files', `prog-${r.id}`);
    if (!f) throw new Error('That earlier review has no stored programme (reviews made before this version can\'t be compared with).');
    return { programme: readProgramme(f.name, f.bytes), compare: { kind: 'review', name: r.programme.name, label: `the programme reviewed on ${r.createdAt.slice(0, 10)} (${r.programme.name})` } };
  }
  if (c.kind === 'file') {
    const f = await get('files', c.fileId);
    if (!f) throw new Error('The earlier programme file was not found. Please add it again.');
    const programme = readProgramme(f.name, f.bytes);
    return { programme, compare: { kind: 'file', name: displayName(f.name), label: displayName(f.name) } };
  }
  throw new Error('Unknown comparison');
}

const reviewSummary = r => ({ id: r.id, createdAt: r.createdAt, meta: r.meta, programme: r.programme, verdict: r.verdict });
const jobs = new Map();

async function listProjects() {
  const [ps, rs] = await Promise.all([all('projects'), all('reviews')]);
  return ps.map(p => ({ id: p.id, name: p.name, contract: p.contract, reviews: rs.filter(r => r.projectId === p.id).length }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
async function projectWithReviews(id) {
  const p = await get('projects', id);
  if (!p) throw new Error('Project not found');
  acc.sync(p);
  const rs = (await all('reviews')).filter(r => r.projectId === id).map(reviewSummary).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { ...p, reviews: rs };
}

async function runReview(p, body) {
  const meta = body.meta || {};
  const fw = framework(p);
  const file = await get('files', body.programmeFileId);
  if (!file) throw new Error('Programme file not found. Please add it again.');
  const programme = readProgramme(file.name, file.bytes);
  const notes = [];
  let earlier = null;
  try { earlier = await earlierProgramme(p, body, meta); if (earlier?.note) notes.push(earlier.note); } catch (e) { notes.push(`The earlier programme could not be read: ${e.message}`); }
  const compare = earlier?.compare || null;
  const narratives = (body.narrativeDocs || []).map(n => ({ label: 'Narrative', name: n.name, pages: n.pages || [] }));
  // Compensation event documents (instruction, notification, drawings…) for a clause 62.2 review.
  narratives.push(...(body.ceDocs || []).map(n => ({ label: 'CE document', name: n.name, kind: n.kind || null, pages: n.pages || [] })));
  const analysis = analyse(programme, p, { ...meta, sourceFormat: programme.source, compareLabel: compare?.label, clauses: fw.clauses.ce }, earlier?.programme || null, [...await loadDocs(p), ...narratives]);
  // Site records to the dividing date: how far progress moved planned Completion before the event, and the
  // event's effect measured from there.
  if (meta.type === 'ce' && meta.updateId && analysis.ce) {
    const u = (p.updates || []).find(x => x.id === meta.updateId);
    const uf = u && await get('files', u.id);
    if (uf) analysis.ce.progress = recordsEffect(u, readProgramme(uf.name, uf.bytes), analysis.stats.plannedCompletion);
  }
  const id = uid();
  const review = {
    id, projectId: p.id, createdAt: new Date().toISOString(), meta,
    contract: contractSummary(fw),
    project: { name: p.name, ref: p.ref, client: p.client, contractor: p.contractor, acceptorName: p.acceptorName, mainOption: p.mainOption || analysis.documents.contractData?.found.mainOption, dates: analysis.documents.effectiveDates, secondary: p.secondary, scope: analysis.documents.scopeApplied || {} },
    programme: { name: displayName(file.name), source: programme.source, dataDate: programme.dataDate || null, activities: programme.activities.length, relationships: programme.relationships.length, logicAvailable: !programme.logicUnavailable, warnings: programme.warnings || [] },
    compare, accepted: compare?.kind === 'accepted' ? { name: compare.name } : null,
    analysis, notes, verdict: analysis.verdict
  };
  await put('reviews', review);
  // Keep the programme as read (so later submissions can be compared with it), not the uploaded file.
  await put('files', { id: `prog-${id}`, name: `${id}.prog.json`, bytes: progBytes(programme) });
  await del('files', file.id);
  if (body.compareTo?.kind === 'file' && body.compareTo.fileId) await del('files', body.compareTo.fileId);
  return review;
}

// ---------- the /api router ----------
async function request(method, url, body) {
  const u = new URL(url, location.href);
  const [, , a, id, b, c] = u.pathname.replace(/^.*?\/api\//, '/api/').split('/');
  const q = u.searchParams;

  if (a === 'state' && method === 'GET') {
    return { version: VERSION, web: true, projects: await listProjects(), contracts: Object.fromEntries(Object.entries(CONTRACTS).map(([k, v]) => [k, { label: v.label, short: v.short, options: v.options, acceptor: v.terms.acceptor, submitter: v.terms.submitter, doc: v.terms.doc }])) };
  }
  if (a === 'jobs' && method === 'GET') {
    const j = jobs.get(id);
    if (!j) throw new Error('No such job');
    return j;
  }
  if (a !== 'projects') throw new Error('Not found');

  if (!id && method === 'POST') { const p = newProject(body?.name); await put('projects', p); return p; }
  const p = await get('projects', id);
  if (!p) throw new Error('Project not found');
  acc.sync(p); // older projects held a single Accepted Programme

  if (!b && method === 'GET') return projectWithReviews(id);
  if (!b && method === 'PUT') {
    for (const k of ['name', 'ref', 'client', 'contractor', 'acceptorName', 'contract', 'mainOption', 'secondary', 'dates', 'scope']) if (k in body) p[k] = body[k];
    await put('projects', p);
    return p;
  }
  if (!b && method === 'DELETE') {
    for (const r of (await all('reviews')).filter(r => r.projectId === id)) { await del('reviews', r.id); await del('files', `prog-${r.id}`); }
    for (const e of acc.history(p)) await del('files', e.id);
    for (const u of p.updates || []) await del('files', u.id);
    for (const d of p.documents || []) await del('files', d.id);
    await del('files', `cost-${id}`);
    await del('projects', id);
    return { ok: true };
  }
  // The cost report's Programme tab: read a programme just for its dates (nothing is kept).
  if (b === 'programme-dates' && method === 'POST') {
    const name = q.get('name') || body.name || 'programme';
    return programmeDates(readProgramme(name, new Uint8Array(await body.arrayBuffer())), displayName(name));
  }
  if (b === 'files' && method === 'POST') {
    const name = q.get('name') || body.name || 'file';
    const bytes = new Uint8Array(await body.arrayBuffer());
    const f = { id: uid(), name, size: bytes.length, added: new Date().toISOString() };
    if (q.get('kind') === 'accepted') {
      // Earlier Accepted Programmes are kept: a compensation event uses the one current at its dividing date.
      const prog = readProgramme(name, bytes); // check it can be read before keeping it
      await put('files', { ...f, bytes });
      const d = q.get('acceptedDate') || '';
      acc.add(p, { ...f, summary: { source: prog.source, activities: prog.activities.length, dataDate: prog.dataDate }, acceptedDate: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : f.added.slice(0, 10) });
      await put('projects', p);
    } else {
      const prog = readProgramme(name, bytes); // report a bad file straight away
      f.summary = { source: prog.source, activities: prog.activities.length, dataDate: prog.dataDate };
      await put('files', { ...f, bytes });
    }
    return f;
  }
  if (b === 'documents' && !c && method === 'POST') {
    const label = body.label && body.label !== 'auto' ? body.label : classify(body.name, body.pages || []);
    const f = { id: uid(), pages: body.pages || [] };
    await put('files', f);
    p.documents = p.documents || [];
    p.documents.push({ id: f.id, label, name: body.name, size: body.size || 0, pages: f.pages.length, added: new Date().toISOString() });
    const applied = label === 'Contract Data' ? applyContractData(p, prepare(p, await loadDocs(p)).contractData?.found) : [];
    await put('projects', p);
    return { ...await projectWithReviews(id), added: { name: body.name, label }, applied };
  }
  if (b === 'documents' && c && method === 'PUT') {
    const d = (p.documents || []).find(x => x.id === c);
    if (d && ['Contract Data', 'Scope', 'Other'].includes(body.label)) d.label = body.label;
    const applied = body.label === 'Contract Data' ? applyContractData(p, prepare(p, await loadDocs(p)).contractData?.found) : [];
    await put('projects', p);
    return { ...await projectWithReviews(id), applied };
  }
  if (b === 'documents' && c && method === 'DELETE') {
    await del('files', c);
    p.documents = (p.documents || []).filter(x => x.id !== c);
    await put('projects', p);
    return projectWithReviews(id);
  }
  if (b === 'ce-docs' && method === 'POST') {
    const r = analyseCeDocs((body.docs || []).map(d => ({ name: d.name, kind: d.kind || null, pages: d.pages || [] })), {});
    return r ? { list: r.list, suggestedDividingDate: r.suggestedDividingDate, suggestedRef: r.suggestedRef, instruction: r.instruction, notification: r.notification } : { list: [] };
  }
  // The cost report for this project (shown in the Cost report tab).
  if (b === 'cost' && method === 'GET') {
    const c = await get('files', `cost-${id}`);
    return c?.data || { __new: true, seed: costSeed(p) };
  }
  if (b === 'cost' && method === 'PUT') {
    const cur = (await get('files', `cost-${id}`))?.data;
    if (cur && !body.force && (cur._rev || 0) !== (body.baseRev || 0)) { const e = new Error('The cost report was changed elsewhere.'); e.status = 409; throw e; }
    const rev = (cur?._rev || 0) + 1;
    await put('files', { id: `cost-${id}`, data: { ...body.project, _rev: rev } });
    return { rev };
  }
  if (b === 'contract-data' && method === 'GET') {
    const r = prepare(p, await loadDocs(p));
    return { contractData: r.contractData, scope: r.scope ? { derived: r.scope.derived, count: r.scope.total } : null };
  }
  if (b === 'accepted' && !c && method === 'POST') {
    const r = await get('reviews', body.reviewId);
    const f = r && await get('files', `prog-${r.id}`);
    if (!f) throw new Error('That review has no stored programme.');
    const nf = { id: uid(), name: `${r.programme.name}.prog.json`, size: f.bytes.length, added: new Date().toISOString() };
    await put('files', { ...nf, bytes: f.bytes });
    acc.add(p, { ...nf, summary: { source: r.programme.source, activities: r.programme.activities, dataDate: r.programme.dataDate }, fromReview: r.id, acceptedDate: /^\d{4}-\d{2}-\d{2}$/.test(body.acceptedDate || '') ? body.acceptedDate : nf.added.slice(0, 10) });
    await put('projects', p);
    return projectWithReviews(id);
  }
  if (b === 'accepted' && c && method === 'PUT') {
    acc.setDate(p, c, body.acceptedDate); await put('projects', p);
    return projectWithReviews(id);
  }
  if (b === 'accepted' && method === 'DELETE') {
    const gone = acc.remove(p, c || p.accepted?.id);
    if (gone) await del('files', gone.id);
    await put('projects', p);
    return projectWithReviews(id);
  }

  // Progress from the Supervisor's records to a dividing date, and the programme updated with it.
  if (b === 'progress' && (c === 'scan' || c === 'build') && method === 'POST') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.dividingDate || '')) throw new Error('Enter the dividing date first.');
    // The programme to update: whatever is in box 2 of the review (by default the Accepted Programme current
    // at the dividing date).
    let src;
    try { src = await earlierProgramme(p, { compareTo: body.base?.kind && body.base.kind !== 'none' ? body.base : { kind: 'accepted' } }, { type: 'ce', dividingDate: body.dividingDate }); }
    catch (e) { throw new Error(`Add the Accepted Programme current at the dividing date in box 2 first. (${e.message})`); }
    const base = src.programme;
    const baseInfo = { name: src.compare.name, acceptedDate: src.compare.acceptedDate || null, dataDate: base.dataDate, logic: !base.logicUnavailable, note: src.note || null };
    if (c === 'scan') return { base: baseInfo, ...scanRecords(base, body.records || [], body.dividingDate) };
    const label = src.compare.label;
    const { programme, summary } = buildAtDividingDate(base, label, body.dividingDate, body.updates || [], body.asPlanned !== false);
    const u = { id: uid(), name: programme.name, dividingDate: body.dividingDate, base: baseInfo, ceRef: body.ceRef || '', created: new Date().toISOString(), summary };
    await put('files', { id: u.id, name: `${u.id}.prog.json`, bytes: progBytes(programme) });
    p.updates = [...(p.updates || []), u];
    await put('projects', p);
    return { project: await projectWithReviews(id), update: u };
  }
  if (b === 'updates' && c && method === 'GET') {
    const u = (p.updates || []).find(x => x.id === c);
    const f = u && await get('files', u.id);
    if (!f) throw new Error('Not found');
    return { name: `${u.name}.xml`, xml: toMspXml(readProgramme(f.name, f.bytes), { title: u.name }) };
  }
  if (b === 'updates' && c && method === 'DELETE') {
    await del('files', c);
    p.updates = (p.updates || []).filter(x => x.id !== c);
    await put('projects', p);
    return projectWithReviews(id);
  }
  if (b === 'reviews' && !c && method === 'POST') {
    const job = { id: uid(), status: 'running', message: 'Checking the programme…' };
    jobs.set(job.id, job);
    try { const r = await runReview(p, body); job.status = 'done'; job.reviewId = r.id; }
    catch (e) { job.status = 'error'; job.error = e.message; }
    return { jobId: job.id };
  }
  if (b === 'reviews' && c && method === 'GET') {
    const r = await get('reviews', c);
    if (!r) throw new Error('Review not found');
    return r;
  }
  if (b === 'reviews' && c && method === 'DELETE') { await del('reviews', c); await del('files', `prog-${c}`); return { ok: true }; }
  throw new Error('Not found');
}

window.LocalAPI = { request };
