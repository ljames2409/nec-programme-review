'use strict';
// Web version: the same checks as the desktop app, run entirely in the browser.
// Stands in for the local server: answers the app's /api/... calls from IndexedDB, so programmes and
// projects never leave the user's browser.
const { parseXer } = require('../src/parsers/xer');
const { parseMspXml } = require('../src/parsers/mspxml');
const { analyse } = require('../src/analysis');
const { framework, CONTRACTS } = require('../src/contracts');
const { newProject } = require('../src/project');
const { uid } = require('../src/util');
const { prepare } = require('../src/documents');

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
  if (ext === 'xer') return parseXer(bytes);
  if (ext === 'xml') return parseMspXml(bytes);
  if (ext === 'mpp') throw new Error('The web version can\'t open .mpp files. In MS Project use File > Save As and choose XML Format, then upload the .xml.');
  if (ext === 'pdf') throw new Error('A PDF can\'t be checked. Ask for the native file (P6 .xer or MS Project .xml).');
  if (ext === 'pp') throw new Error('Asta .pp files can\'t be read. Ask for a P6 .xer or MS Project .xml export.');
  throw new Error('Upload the programme as P6 .xer or MS Project .xml.');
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
  const rs = (await all('reviews')).filter(r => r.projectId === id).map(reviewSummary).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { ...p, reviews: rs };
}

async function runReview(p, body) {
  const meta = body.meta || {};
  const fw = framework(p);
  const file = await get('files', body.programmeFileId);
  if (!file) throw new Error('Programme file not found. Please add it again.');
  const programme = readProgramme(file.name, file.bytes);
  let accepted = null;
  const notes = [];
  if (p.accepted && meta.type === 'revised') {
    const af = await get('files', p.accepted.id);
    try { accepted = af ? readProgramme(af.name, af.bytes) : null; } catch (e) { notes.push(`The Accepted Programme could not be read: ${e.message}`); }
  }
  const narratives = (body.narrativeDocs || []).map(n => ({ label: 'Narrative', name: n.name, pages: n.pages || [] }));
  const analysis = analyse(programme, p, { ...meta, sourceFormat: programme.source }, accepted, [...await loadDocs(p), ...narratives]);
  const review = {
    id: uid(), projectId: p.id, createdAt: new Date().toISOString(), meta,
    contract: { key: fw.key, label: fw.label, short: fw.short, terms: fw.terms, clauses: fw.clauses, items: fw.items, revisedItems: fw.revisedItems, reasons: fw.reasons, notes: fw.notes },
    project: { name: p.name, ref: p.ref, client: p.client, contractor: p.contractor, acceptorName: p.acceptorName, mainOption: p.mainOption || analysis.documents.contractData?.found.mainOption, dates: analysis.documents.effectiveDates, secondary: p.secondary, scope: analysis.documents.scopeApplied || {} },
    programme: { name: file.name, source: programme.source, dataDate: programme.dataDate || null, activities: programme.activities.length, relationships: programme.relationships.length, warnings: programme.warnings || [] },
    accepted: accepted ? { name: p.accepted.name } : null,
    analysis, notes, verdict: analysis.verdict
  };
  await put('reviews', review);
  // The submitted file is only needed for this review.
  await del('files', file.id);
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

  if (!b && method === 'GET') return projectWithReviews(id);
  if (!b && method === 'PUT') {
    for (const k of ['name', 'ref', 'client', 'contractor', 'acceptorName', 'contract', 'mainOption', 'secondary', 'dates', 'scope']) if (k in body) p[k] = body[k];
    await put('projects', p);
    return p;
  }
  if (!b && method === 'DELETE') {
    for (const r of (await all('reviews')).filter(r => r.projectId === id)) await del('reviews', r.id);
    if (p.accepted) await del('files', p.accepted.id);
    for (const d of p.documents || []) await del('files', d.id);
    await del('projects', id);
    return { ok: true };
  }
  if (b === 'files' && method === 'POST') {
    const name = q.get('name') || body.name || 'file';
    const bytes = new Uint8Array(await body.arrayBuffer());
    const f = { id: uid(), name, size: bytes.length, added: new Date().toISOString() };
    if (q.get('kind') === 'accepted') {
      const prog = readProgramme(name, bytes); // check it can be read before keeping it
      if (p.accepted) await del('files', p.accepted.id);
      await put('files', { ...f, bytes });
      p.accepted = { ...f, summary: { source: prog.source, activities: prog.activities.length, dataDate: prog.dataDate } };
      await put('projects', p);
    } else {
      await put('files', { ...f, bytes });
    }
    return f;
  }
  if (b === 'documents' && !c && method === 'POST') {
    const f = { id: uid(), pages: body.pages || [] };
    await put('files', f);
    p.documents = p.documents || [];
    p.documents.push({ id: f.id, label: body.label || 'Other', name: body.name, size: body.size || 0, pages: f.pages.length, added: new Date().toISOString() });
    await put('projects', p);
    return projectWithReviews(id);
  }
  if (b === 'documents' && c && method === 'DELETE') {
    await del('files', c);
    p.documents = (p.documents || []).filter(x => x.id !== c);
    await put('projects', p);
    return projectWithReviews(id);
  }
  if (b === 'contract-data' && method === 'GET') {
    const r = prepare(p, await loadDocs(p));
    return { contractData: r.contractData, scope: r.scope ? { derived: r.scope.derived, count: r.scope.total } : null };
  }
  if (b === 'accepted' && method === 'DELETE') {
    if (p.accepted) await del('files', p.accepted.id);
    p.accepted = null; await put('projects', p);
    return p;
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
  if (b === 'reviews' && c && method === 'DELETE') { await del('reviews', c); return { ok: true }; }
  throw new Error('Not found');
}

window.LocalAPI = { request };
