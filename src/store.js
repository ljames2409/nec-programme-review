'use strict';
// Project storage: one folder per project in the "data" folder next to the app.
const fs = require('fs');
const path = require('path');
const { uid } = require('./util');

let ROOT;
function init(root) {
  ROOT = root;
  fs.mkdirSync(path.join(ROOT, 'projects'), { recursive: true });
}
const pdir = id => {
  if (!/^[a-z0-9]+$/i.test(id)) throw new Error('Bad id');
  return path.join(ROOT, 'projects', id);
};
const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return dflt; } };
const writeJson = (f, o) => { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(o, null, 1)); fs.renameSync(tmp, f); };

function settings() { return readJson(path.join(ROOT, 'settings.json'), {}); }
function saveSettings(s) { writeJson(path.join(ROOT, 'settings.json'), s); }

function newProject(name) {
  return {
    id: uid(), name: name || 'New project', ref: '', client: '', contractor: '', acceptorName: '', location: '',
    contract: 'ECC4', mainOption: 'A', acceptorRole: '',
    secondary: { x5: false, x7: false, x16: false, other: '' },
    dates: { contractDate: null, startingDate: null, accessDates: [], completionDate: null, currentCompletionDate: null, keyDates: [], sections: [] },
    programmeRules: { firstWithinWeeks: null, intervalWeeks: null, replyWeeks: 2, scopeRequirements: '' },
    documents: [], accepted: null, createdAt: new Date().toISOString()
  };
}

function listProjects() {
  const dir = path.join(ROOT, 'projects');
  return fs.readdirSync(dir).map(id => readJson(path.join(dir, id, 'project.json'), null)).filter(Boolean)
    .map(p => ({ id: p.id, name: p.name, contract: p.contract, reviews: listReviews(p.id).length }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
function getProject(id) { return readJson(path.join(pdir(id), 'project.json'), null); }
function saveProject(p) {
  fs.mkdirSync(path.join(pdir(p.id), 'files'), { recursive: true });
  fs.mkdirSync(path.join(pdir(p.id), 'reviews'), { recursive: true });
  writeJson(path.join(pdir(p.id), 'project.json'), p);
  return p;
}
function deleteProject(id) { fs.rmSync(pdir(id), { recursive: true, force: true }); }

function saveFile(projectId, name, buf) {
  const id = uid();
  const safe = String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120);
  const file = `${id}-${safe}`;
  fs.writeFileSync(path.join(pdir(projectId), 'files', file), buf);
  return { id, name, file, size: buf.length, added: new Date().toISOString() };
}
function filePath(projectId, file) { return path.join(pdir(projectId), 'files', path.basename(file)); }
function deleteFile(projectId, file) { try { fs.unlinkSync(filePath(projectId, file)); } catch { /* gone */ } }

function listReviews(projectId) {
  const dir = path.join(pdir(projectId), 'reviews');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => readJson(path.join(dir, f), null)).filter(Boolean)
    .map(r => ({ id: r.id, createdAt: r.createdAt, meta: r.meta, programme: r.programme, verdict: r.verdict, aiUsed: !!r.ai, aiError: r.aiError || null }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
function getReview(projectId, id) { return readJson(path.join(pdir(projectId), 'reviews', `${path.basename(id)}.json`), null); }
function saveReview(projectId, r) { writeJson(path.join(pdir(projectId), 'reviews', `${r.id}.json`), r); }
function deleteReview(projectId, id) { try { fs.unlinkSync(path.join(pdir(projectId), 'reviews', `${path.basename(id)}.json`)); } catch { /* gone */ } }

module.exports = { init, settings, saveSettings, newProject, listProjects, getProject, saveProject, deleteProject, saveFile, filePath, deleteFile, listReviews, getReview, saveReview, deleteReview };
