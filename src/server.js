'use strict';
// Local web server for the programme review app (127.0.0.1 only).
const http = require('http');
const fs = require('fs');
const path = require('path');
const store = require('./store');
const { readProgramme } = require('./parsers');
const { analyse } = require('./analysis');
const { framework, CONTRACTS } = require('./contracts');
const { uid } = require('./util');
const { prepare, classify, applyContractData } = require('./documents');
const { displayName } = require('./parsers/bytes');
const acc = require('./accepted');
const { costSeed } = require('./costseed');
const { analyseCeDocs } = require('./cedocs');
const { scanRecords, buildAtDividingDate, recordsEffect } = require('./progress');
const { toMspXml } = require('./export/mspdi');
const { programmeDates } = require('./progdates');
const os = require('os');

const VERSION = '1.0.0';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const jobs = new Map();

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function body(req, limit = 300 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { reject(new Error('File too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const json = async req => { const b = await body(req, 120 * 1024 * 1024); return b.length ? JSON.parse(b.toString('utf8')) : {}; };

// Contract documents are stored as page text (extracted in the browser) next to the project.
function loadDocs(p) {
  return (p.documents || []).map(d => {
    let pages = [];
    try { pages = JSON.parse(fs.readFileSync(store.filePath(p.id, d.file), 'utf8')); } catch { /* missing */ }
    return { label: d.label, name: d.name, pages };
  });
}

async function runReview(job, project, reqBody) {
  const p = project;
  const meta = reqBody.meta || {};
  const fw = framework(p);
  const progFile = p._files[reqBody.programmeFileId];
  if (!progFile) throw new Error('Programme file not found');
  job.message = 'Reading the programme…';
  const { programme } = await readProgramme(store.filePath(p.id, progFile.file), progFile.name);

  // The earlier programme to compare with: the Accepted Programme, the programme from an earlier review, or another file.
  const cmpReq = compareRequest(reqBody, meta, p);
  let earlier = null, compare = null;
  if (cmpReq) {
    job.message = 'Reading the earlier programme…';
    try {
      const src = earlierSource(p, cmpReq, meta);
      earlier = (await readProgramme(store.filePath(p.id, src.file), src.fileName)).programme;
      compare = { kind: cmpReq.kind, name: displayName(src.name), label: src.label, acceptedDate: src.acceptedDate || null };
      if (src.note) job.notes.push(src.note);
    } catch (e) { job.notes.push(`The earlier programme could not be read: ${e.message}`); }
  }

  job.message = 'Checking the programme…';
  const narratives = (reqBody.narrativeDocs || []).map(n => ({ label: 'Narrative', name: n.name, pages: n.pages || [] }));
  // Compensation event documents (instruction, notification, drawings…) for a clause 62.2 review.
  narratives.push(...(reqBody.ceDocs || []).map(n => ({ label: 'CE document', name: n.name, kind: n.kind || null, pages: n.pages || [] })));
  const analysis = analyse(programme, p, { ...meta, sourceFormat: programme.source, compareLabel: compare?.label, clauses: fw.clauses.ce }, earlier, [...loadDocs(p), ...narratives]);

  // Site records to the dividing date: how far progress moved planned Completion before the event, and the
  // event's effect measured from there.
  if (meta.type === 'ce' && meta.updateId && analysis.ce) {
    const u = (p.updates || []).find(x => x.id === meta.updateId);
    if (u) {
      try {
        const at = JSON.parse(fs.readFileSync(store.filePath(p.id, u.file), 'utf8'));
        analysis.ce.progress = recordsEffect(u, at, analysis.stats.plannedCompletion);
      } catch (e) { job.notes.push(`The programme at the dividing date could not be read: ${e.message}`); }
    }
  }

  const id = uid();
  // Keep the programme as read, so later submissions can be compared with it.
  const kept = store.saveFile(p.id, `${id}.prog.json`, Buffer.from(JSON.stringify(programme)));
  const review = {
    id, createdAt: new Date().toISOString(), meta,
    contract: contractSummary(fw),
    project: { name: p.name, ref: p.ref, client: p.client, contractor: p.contractor, acceptorName: p.acceptorName, mainOption: p.mainOption || analysis.documents.contractData?.found.mainOption, dates: analysis.documents.effectiveDates, secondary: p.secondary, scope: analysis.documents.scopeApplied || {} },
    programme: { name: displayName(progFile.name), source: programme.source, dataDate: programme.dataDate || null, activities: programme.activities.length, relationships: programme.relationships.length, logicAvailable: !programme.logicUnavailable, warnings: programme.warnings || [] },
    programmeFile: kept.file,
    compare, accepted: compare?.kind === 'accepted' ? { name: compare.name } : null,
    analysis, notes: job.notes,
    verdict: analysis.verdict
  };
  store.saveReview(p.id, review);
  return review;
}

const contractSummary = fw => ({ key: fw.key, label: fw.label, short: fw.short, terms: fw.terms, clauses: fw.clauses, items: fw.items, revisedItems: fw.revisedItems, reasons: fw.reasons, ceItems: fw.ceItems, ceReasons: fw.ceReasons, notes: fw.notes });

// What to compare with. Revised and clause 62.2 programmes default to the Accepted Programme.
function compareRequest(reqBody, meta, p) {
  const c = reqBody.compareTo;
  if (c === undefined) return p.accepted && (meta.type === 'revised' || meta.type === 'ce') ? { kind: 'accepted' } : null;  if (!c || !c.kind || c.kind === 'none') return null;
  return c;
}
function earlierSource(p, c, meta = {}) {
  if (c.kind === 'accepted') {
    // A compensation event is assessed against the Accepted Programme current at the dividing date.
    const { entry, atDividing, note } = acc.pick(p, { id: c.id, dividingDate: meta.type === 'ce' && !c.id ? meta.dividingDate : null });
    if (!entry) throw new Error(note || 'No Accepted Programme has been added to this project.');
    const when = entry.acceptedDate ? `, accepted ${entry.acceptedDate}` : '';
    return { file: entry.file, fileName: entry.name, name: entry.name, acceptedDate: entry.acceptedDate, note, label: atDividing ? `the Accepted Programme current at the dividing date (${displayName(entry.name)}${when})` : `the Accepted Programme (${displayName(entry.name)}${when})` };
  }
  if (c.kind === 'update') {
    const u = (p.updates || []).find(x => x.id === c.id);
    if (!u) throw new Error('That programme at the dividing date is no longer on the project.');
    return { file: u.file, fileName: u.file, name: u.name, label: `the programme at the dividing date (${u.dividingDate}, updated from the Supervisor's records)` };
  }
  if (c.kind === 'review') {
    const r = store.getReview(p.id, c.id);
    if (!r || !r.programmeFile) throw new Error('That earlier review has no stored programme (reviews made before this version can\'t be compared with).');
    return { file: r.programmeFile, fileName: r.programmeFile, name: r.programme.name, label: `the programme reviewed on ${r.createdAt.slice(0, 10)} (${r.programme.name})` };
  }
  if (c.kind === 'file') {
    const f = p._files[c.fileId];
    if (!f) throw new Error('The earlier programme file was not found.');
    return { file: f.file, fileName: f.name, name: f.name, label: displayName(f.name) };
  }
  throw new Error('Unknown comparison');
}

async function api(req, res, parts, query) {
  const [, , a, id, b, c] = parts; // /api/a/id/b/c

  if (a === 'state' && req.method === 'GET') {
    return send(res, 200, { version: VERSION, projects: store.listProjects(), contracts: Object.fromEntries(Object.entries(CONTRACTS).map(([k, v]) => [k, { label: v.label, short: v.short, options: v.options, acceptor: v.terms.acceptor, submitter: v.terms.submitter, doc: v.terms.doc }])) });
  }
  if (a === 'jobs' && id && req.method === 'GET') {
    const j = jobs.get(id);
    return j ? send(res, 200, j) : send(res, 404, { error: 'No such job' });
  }
  if (a !== 'projects') return send(res, 404, { error: 'Not found' });

  if (!id && req.method === 'POST') {
    const { name } = await json(req);
    return send(res, 200, store.saveProject(store.newProject(name)));
  }
  const p = id ? store.getProject(id) : null;
  if (!p) return send(res, 404, { error: 'Project not found' });
  acc.sync(p); // older projects held a single Accepted Programme

  if (!b && req.method === 'GET') return send(res, 200, { ...p, reviews: store.listReviews(id) });
  if (!b && req.method === 'PUT') {
    const upd = await json(req);
    for (const k of ['name', 'ref', 'client', 'contractor', 'acceptorName', 'location', 'contract', 'mainOption', 'acceptorRole', 'secondary', 'dates', 'programmeRules', 'scope']) if (k in upd) p[k] = upd[k];
    return send(res, 200, store.saveProject(p));
  }
  if (!b && req.method === 'DELETE') { store.deleteProject(id); return send(res, 200, { ok: true }); }

  // The cost report's Programme tab: read a programme just for its dates (nothing is kept).
  if (b === 'programme-dates' && req.method === 'POST') {
    const name = String(query.get('name') || 'programme');
    const tmp = path.join(os.tmpdir(), `progdates-${Date.now()}-${path.basename(name).replace(/[^\w.-]+/g, '_')}`);
    fs.writeFileSync(tmp, await body(req));
    try {
      const r = await readProgramme(tmp, name);
      return send(res, 200, programmeDates(r.programme, displayName(name)));
    } catch (e) { return send(res, 400, { error: e.message }); }
    finally { try { fs.unlinkSync(tmp); } catch { /* ignore */ } }
  }
  if (b === 'files' && req.method === 'POST') {
    const name = String(query.get('name') || 'file');
    const kind = String(query.get('kind') || 'upload'); // 'accepted' | 'upload'
    const f = store.saveFile(id, name, await body(req));
    if (kind === 'accepted') {
      // Earlier Accepted Programmes are kept: a compensation event uses the one current at its dividing date.
      try {
        const r = await readProgramme(store.filePath(id, f.file), f.name);
        f.summary = { source: r.programme.source, activities: r.programme.activities.length, dataDate: r.programme.dataDate };
      } catch (e) { store.deleteFile(id, f.file); return send(res, 400, { error: e.message }); }
      f.acceptedDate = /^\d{4}-\d{2}-\d{2}$/.test(query.get('acceptedDate') || '') ? query.get('acceptedDate') : f.added.slice(0, 10);
      acc.add(p, f);
    } else {
      // Read it now (except .mpp, which needs MS Project and is slow) so a bad file is reported straight away.
      if (!/\.mpp$/i.test(name)) {
        try {
          const r = await readProgramme(store.filePath(id, f.file), f.name);
          f.summary = { source: r.programme.source, activities: r.programme.activities.length, dataDate: r.programme.dataDate };
        } catch (e) { store.deleteFile(id, f.file); return send(res, 400, { error: e.message }); }
      }
      p.uploads = (p.uploads || []).filter(u => Date.now() - Date.parse(u.added) < 7 * 864e5);
      p.uploads.push(f);
    }
    store.saveProject(p);
    return send(res, 200, f);
  }
  if (b === 'documents' && !c && req.method === 'POST') {
    const d = await json(req);
    const label = d.label && d.label !== 'auto' ? d.label : classify(d.name, d.pages || []);
    const f = store.saveFile(id, `${d.name}.pages.json`, Buffer.from(JSON.stringify(d.pages || [])));
    p.documents = p.documents || [];
    p.documents.push({ id: f.id, file: f.file, label, name: d.name, size: d.size || 0, pages: (d.pages || []).length, added: f.added });
    const applied = label === 'Contract Data' ? applyContractData(p, prepare(p, loadDocs(p)).contractData?.found) : [];
    store.saveProject(p);
    return send(res, 200, { ...p, reviews: store.listReviews(id), added: { name: d.name, label }, applied });
  }
  if (b === 'documents' && c && req.method === 'PUT') {
    const { label } = await json(req);
    const d = (p.documents || []).find(x => x.id === c);
    if (d && ['Contract Data', 'Scope', 'Other'].includes(label)) d.label = label;
    const applied = label === 'Contract Data' ? applyContractData(p, prepare(p, loadDocs(p)).contractData?.found) : [];
    store.saveProject(p);
    return send(res, 200, { ...p, reviews: store.listReviews(id), applied });
  }
  if (b === 'documents' && c && req.method === 'DELETE') {
    const d = (p.documents || []).find(x => x.id === c);
    if (d) { store.deleteFile(id, d.file); p.documents = p.documents.filter(x => x.id !== c); store.saveProject(p); }
    return send(res, 200, { ...p, reviews: store.listReviews(id) });
  }
  if (b === 'ce-docs' && req.method === 'POST') {
    const q = await json(req);
    const r = analyseCeDocs((q.docs || []).map(d => ({ name: d.name, kind: d.kind || null, pages: d.pages || [] })), {});
    return send(res, 200, r ? { list: r.list, suggestedDividingDate: r.suggestedDividingDate, suggestedRef: r.suggestedRef, instruction: r.instruction, notification: r.notification } : { list: [] });
  }
  // The cost report for this project (shown in the Cost report tab).
  if (b === 'cost' && req.method === 'GET') {
    const c = store.getCost(id);
    return send(res, 200, c || { __new: true, seed: costSeed(p) });
  }
  if (b === 'cost' && req.method === 'PUT') {
    const { project, baseRev, force } = await json(req);
    const cur = store.getCost(id);
    if (cur && !force && (cur._rev || 0) !== (baseRev || 0)) return send(res, 409, { error: 'The cost report was changed elsewhere.' });
    const rev = (cur?._rev || 0) + 1;
    store.saveCost(id, { ...project, _rev: rev });
    return send(res, 200, { rev });
  }
  if (b === 'contract-data' && req.method === 'GET') {
    const r = prepare(p, loadDocs(p));
    return send(res, 200, { contractData: r.contractData, scope: r.scope ? { derived: r.scope.derived, count: r.scope.total } : null });
  }
  if (b === 'accepted' && !c && req.method === 'POST') {
    // Make the programme from a review an Accepted Programme.
    const { reviewId, acceptedDate } = await json(req);
    const r = store.getReview(id, reviewId);
    if (!r || !r.programmeFile) return send(res, 400, { error: 'That review has no stored programme.' });
    const f = store.saveFile(id, `${r.programme.name}.prog.json`, fs.readFileSync(store.filePath(id, r.programmeFile)));
    acc.add(p, { ...f, summary: { source: r.programme.source, activities: r.programme.activities, dataDate: r.programme.dataDate }, fromReview: r.id, acceptedDate: /^\d{4}-\d{2}-\d{2}$/.test(acceptedDate || '') ? acceptedDate : f.added.slice(0, 10) });
    store.saveProject(p);
    return send(res, 200, { ...p, reviews: store.listReviews(id) });
  }
  if (b === 'accepted' && c && req.method === 'PUT') {
    const { acceptedDate } = await json(req);
    acc.setDate(p, c, acceptedDate); store.saveProject(p);
    return send(res, 200, { ...p, reviews: store.listReviews(id) });
  }
  if (b === 'accepted' && req.method === 'DELETE') {
    const gone = acc.remove(p, c || p.accepted?.id);
    if (gone?.file) store.deleteFile(id, gone.file);
    store.saveProject(p);
    return send(res, 200, { ...p, reviews: store.listReviews(id) });
  }

  // Progress from the Supervisor's records to a dividing date, and the programme updated with it.
  if (b === 'progress' && (c === 'scan' || c === 'build') && req.method === 'POST') {
    const q = await json(req);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(q.dividingDate || '')) return send(res, 400, { error: 'Enter the dividing date first.' });
    // The programme to update: whatever is in box 2 of the review (by default the Accepted Programme current
    // at the dividing date).
    p._files = Object.fromEntries((p.uploads || []).map(x => [x.id, x]));
    let src;
    try { src = earlierSource(p, q.base?.kind && q.base.kind !== 'none' ? q.base : { kind: 'accepted' }, { type: 'ce', dividingDate: q.dividingDate }); }
    catch (e) { return send(res, 400, { error: `Add the Accepted Programme current at the dividing date in box 2 first. (${e.message})` }); }
    const base = (await readProgramme(store.filePath(id, src.file), src.fileName)).programme;
    const baseInfo = { name: displayName(src.name), acceptedDate: src.acceptedDate || null, dataDate: base.dataDate, logic: !base.logicUnavailable, note: src.note || null };
    if (c === 'scan') return send(res, 200, { base: baseInfo, ...scanRecords(base, q.records || [], q.dividingDate) });
    const label = src.label;
    const { programme, summary } = buildAtDividingDate(base, label, q.dividingDate, q.updates || [], q.asPlanned !== false);
    const uidv = uid();
    const f = store.saveFile(id, `${uidv}.prog.json`, Buffer.from(JSON.stringify(programme)));
    const u = { id: uidv, file: f.file, name: programme.name, dividingDate: q.dividingDate, base: baseInfo, ceRef: q.ceRef || '', created: f.added, summary };
    p.updates = [...(p.updates || []), u];
    store.saveProject(p);
    return send(res, 200, { project: { ...p, reviews: store.listReviews(id) }, update: u });
  }
  if (b === 'updates' && c && req.method === 'GET') {
    const u = (p.updates || []).find(x => x.id === c);
    if (!u) return send(res, 404, { error: 'Not found' });
    const prog = JSON.parse(fs.readFileSync(store.filePath(id, u.file), 'utf8'));
    return send(res, 200, { name: `${u.name}.xml`, xml: toMspXml(prog, { title: u.name }) });
  }
  if (b === 'updates' && c && req.method === 'DELETE') {
    const u = (p.updates || []).find(x => x.id === c);
    if (u) { store.deleteFile(id, u.file); p.updates = p.updates.filter(x => x.id !== c); store.saveProject(p); }
    return send(res, 200, { ...p, reviews: store.listReviews(id) });
  }
  if (b === 'reviews' && !c && req.method === 'POST') {
    const reqBody = await json(req);
    p._files = Object.fromEntries((p.uploads || []).map(f => [f.id, f]));
    const job = { id: uid(), status: 'running', message: 'Starting…', notes: [], started: Date.now() };
    jobs.set(job.id, job);
    runReview(job, p, reqBody)
      .then(r => { job.status = 'done'; job.reviewId = r.id; job.message = 'Done'; })
      .catch(e => { job.status = 'error'; job.error = e.message; });
    return send(res, 200, { jobId: job.id });
  }
  if (b === 'reviews' && c && req.method === 'GET') {
    const r = store.getReview(id, c);
    return r ? send(res, 200, r) : send(res, 404, { error: 'Review not found' });
  }
  if (b === 'reviews' && c && req.method === 'DELETE') {
    const r = store.getReview(id, c);
    if (r?.programmeFile) store.deleteFile(id, r.programmeFile);
    store.deleteReview(id, c);
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'Not found' });
}

function createServer(readAsset) {
  return http.createServer(async (req, res) => {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || '')) { res.writeHead(403); return res.end('Forbidden'); }
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); return res.end(); }
    const parts = url.pathname.split('/');
    if (parts[1] === 'api') {
      if (req.method !== 'GET' && req.headers['x-programme-review'] !== '1') return send(res, 403, { error: 'Forbidden' });
      try { return await api(req, res, parts, url.searchParams); } catch (e) { return send(res, 500, { error: e.message }); }
    }
    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/index.html';
    const name = path.posix.normalize(p).replace(/^\/+/, '');
    const data = readAsset(name);
    if (!data) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

module.exports = { createServer, VERSION };
