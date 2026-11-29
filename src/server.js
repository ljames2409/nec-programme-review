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
      const src = earlierSource(p, cmpReq);
      earlier = (await readProgramme(store.filePath(p.id, src.file), src.fileName)).programme;
      compare = { kind: cmpReq.kind, name: displayName(src.name), label: src.label };
    } catch (e) { job.notes.push(`The earlier programme could not be read: ${e.message}`); }
  }

  job.message = 'Checking the programme…';
  const narratives = (reqBody.narrativeDocs || []).map(n => ({ label: 'Narrative', name: n.name, pages: n.pages || [] }));
  const analysis = analyse(programme, p, { ...meta, sourceFormat: programme.source, compareLabel: compare?.label, clauses: fw.clauses.ce }, earlier, [...loadDocs(p), ...narratives]);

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
  if (c === undefined) return p.accepted && (meta.type === 'revised' || meta.type === 'ce') ? { kind: 'accepted' } : null;
  if (!c || !c.kind || c.kind === 'none') return null;
  return c;
}
function earlierSource(p, c) {
  if (c.kind === 'accepted') {
    if (!p.accepted) throw new Error('No Accepted Programme has been added to this project.');
    return { file: p.accepted.file, fileName: p.accepted.name, name: p.accepted.name, label: 'the Accepted Programme' };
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

  if (!b && req.method === 'GET') return send(res, 200, { ...p, reviews: store.listReviews(id) });
  if (!b && req.method === 'PUT') {
    const upd = await json(req);
    for (const k of ['name', 'ref', 'client', 'contractor', 'acceptorName', 'location', 'contract', 'mainOption', 'acceptorRole', 'secondary', 'dates', 'programmeRules', 'scope']) if (k in upd) p[k] = upd[k];
    return send(res, 200, store.saveProject(p));
  }
  if (!b && req.method === 'DELETE') { store.deleteProject(id); return send(res, 200, { ok: true }); }

  if (b === 'files' && req.method === 'POST') {
    const name = String(query.get('name') || 'file');
    const kind = String(query.get('kind') || 'upload'); // 'accepted' | 'upload'
    const f = store.saveFile(id, name, await body(req));
    if (kind === 'accepted') {
      if (p.accepted) store.deleteFile(id, p.accepted.file);
      p.accepted = f;
      try {
        const r = await readProgramme(store.filePath(id, f.file), f.name);
        p.accepted.summary = r.programme ? { source: r.programme.source, activities: r.programme.activities.length, dataDate: r.programme.dataDate } : { source: 'pdf' };
      } catch (e) { p.accepted.summary = { error: e.message }; }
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
  if (b === 'contract-data' && req.method === 'GET') {
    const r = prepare(p, loadDocs(p));
    return send(res, 200, { contractData: r.contractData, scope: r.scope ? { derived: r.scope.derived, count: r.scope.total } : null });
  }
  if (b === 'accepted' && req.method === 'POST') {
    // Make the programme from a review the Accepted Programme.
    const { reviewId } = await json(req);
    const r = store.getReview(id, reviewId);
    if (!r || !r.programmeFile) return send(res, 400, { error: 'That review has no stored programme.' });
    const f = store.saveFile(id, `${r.programme.name}.prog.json`, fs.readFileSync(store.filePath(id, r.programmeFile)));
    if (p.accepted) store.deleteFile(id, p.accepted.file);
    p.accepted = { ...f, summary: { source: r.programme.source, activities: r.programme.activities, dataDate: r.programme.dataDate }, fromReview: r.id };
    store.saveProject(p);
    return send(res, 200, { ...p, reviews: store.listReviews(id) });
  }
  if (b === 'accepted' && req.method === 'DELETE') {
    if (p.accepted) store.deleteFile(id, p.accepted.file);
    p.accepted = null; store.saveProject(p);
    return send(res, 200, p);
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
