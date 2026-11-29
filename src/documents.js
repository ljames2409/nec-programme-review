'use strict';
// Reads the contract documents (already turned into text, page by page) and pulls out what the
// programme review needs: Contract Data dates and Options, the Scope's programme requirements,
// and what a programme narrative covers. Runs on the desktop server and in the browser.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DATE_RE = /(\d{1,2})(?:st|nd|rd|th)?[\s\-]+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s,\-]+(\d{4})|(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})/i;
const DATE_RE_G = new RegExp(DATE_RE.source, 'gi');
const pad = n => String(n).padStart(2, '0');

function toIso(m) {
  if (!m) return null;
  let y, mo, d;
  if (m[1]) { d = +m[1]; mo = MONTHS.findIndex(x => x.startsWith(m[2].toLowerCase().slice(0, 3))) + 1; y = +m[3]; }
  else { d = +m[4]; mo = +m[5]; y = +m[6]; if (y < 100) y += 2000; }
  if (!(y > 1990 && y < 2200 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}
const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
const flat = pages => clean(pages.join(' '));

// Text after a phrase, up to `len` characters.
function after(text, re, len = 260) {
  const m = re.exec(text);
  return m ? { text: text.slice(m.index + m[0].length, m.index + m[0].length + len), at: m.index, phrase: m[0] } : null;
}
function firstDate(s) { return s ? toIso(DATE_RE.exec(s)) : null; }

// "description ... date" pairs inside a block of Contract Data (access dates, Key Dates, sections).
function pairs(block) {
  const out = [];
  if (!block) return out;
  let last = 0, m;
  DATE_RE_G.lastIndex = 0;
  while ((m = DATE_RE_G.exec(block)) && out.length < 20) {
    let desc = clean(block.slice(last, m.index)), prev;
    do { prev = desc; desc = desc.replace(/^(part of the site|condition to be met|key date|access date|date|and|:|-|\||\d+\.?)\s*/i, ''); } while (desc !== prev);
    desc = desc.replace(/\s*(access date|key date|date)\s*$/i, '').slice(-140);
    const iso = toIso(m);
    if (iso) out.push({ description: desc || (out.length ? `Part ${out.length + 1}` : 'Site'), date: iso });
    last = m.index + m[0].length;
  }
  return out;
}

// Where a list of dates in the Contract Data ends: the next Contract Data statement.
const BLOCK_END = /\b(?:the\s+)?(?:main option|completion date|contractor (?:submits|is to)|period for reply|key dates|starting date|secondary options?|contract date|period after the contract date|the client is|the project manager is|the supervisor is|the works are|the site is|the scope is|if the client|the following matters|delay damages|the boundaries)\b/i;

// The form of contract named in the Contract Data. June 2017 and later editions are NEC4.
function detectForm(t) {
  const m = t.match(/\bNEC\s*([34])?\b[^.]{0,30}?\b(Engineering and Construction (?:Sub)?[Cc]ontract|Engineering and Construction Subcontract|Term Service Contract|Professional Service Contract)\b(?:\s*\(([^)]{0,60})\))?/i);
  if (!m) return null;
  let ed = m[1];
  if (!ed && m[3]) ed = /\b20(1[7-9]|2\d)\b/.test(m[3]) ? '4' : /\b(2005|2006|2013)\b/.test(m[3]) ? '3' : null;
  ed = ed || '4';
  const kind = /subcontract/i.test(m[2]) ? 'ECS' : /term service/i.test(m[2]) ? 'TSC' : /professional/i.test(m[2]) ? 'PSC' : 'ECC';
  const key = ed === '3' ? (kind === 'ECC' ? 'ECC3' : null) : `${kind}4`;
  return key ? { key, evidence: clean(m[0]).slice(0, 120) } : null;
}

// Sort an uploaded document: Contract Data, Scope or Other.
function classify(name, pages) {
  const n = String(name || '').toLowerCase();
  const head = clean(pages.slice(0, 2).join(' ')).slice(0, 400);
  const all = pages.join(' ');
  const cdHits = (all.match(/\b(?:starting date is|completion date (?:for the whole of the works )?is|the main option|access dates? (?:are|is)|period for reply is|the (?:client|employer|project manager|supervisor) is|key dates and conditions|delay damages)\b/gi) || []).length;
  if (/contract data/.test(n) || /\bcontract data part (?:one|two|1|2)\b/i.test(head) || cdHits >= 4) return 'Contract Data';
  if (/\b(scope|works information)\b/.test(n) || /^.{0,200}\b(scope|works information)\b/i.test(head)) return 'Scope';
  return 'Other';
}

function parseContractData(pages) {
  const t = flat(pages);
  const found = {};
  const ev = {};
  const pick = (key, re, fn, len) => {
    const a = after(t, re, len);
    if (!a) return;
    const v = fn(a.text);
    if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) { found[key] = v; ev[key] = clean(a.phrase + ' ' + a.text.slice(0, 90)); }
  };
  pick('startingDate', /\bstarting date is\b[:\s]*/i, firstDate);
  pick('completionDate', /\bcompletion date for the whole of the works is\b[:\s]*/i, firstDate);
  if (!found.completionDate) pick('completionDate', /\bthe completion date (?:is|for the works is)\b[:\s]*/i, firstDate);
  pick('contractDate', /\bcontract date is\b[:\s]*/i, firstDate);
  pick('accessDates', /\baccess dates? (?:are|is)\b[:\s]*/i, s => pairs(s.split(BLOCK_END)[0]), 700);
  pick('keyDates', /\bkey dates and conditions to be met are\b[:\s]*/i, s => pairs(s.split(BLOCK_END)[0]).map((k, i) => ({ ref: `KD${i + 1}`, ...k })), 900);
  pick('mainOption', /\bmain option\b[:\s]*(?:is\s*)?(?:option\s*)?/i, s => (s.match(/^\s*([A-G])\b/) || [])[1] || null, 20);
  pick('secondaryOptions', /\bsecondary options?\b[^.]{0,20}?\b(?:is|are)\b[:\s]*/i, s => [...new Set((s.slice(0, 240).match(/\b(X\d{1,2}|Y\(UK\)\d|Z\d*)\b/gi) || []).map(x => x.toUpperCase()))], 240);
  if (!found.secondaryOptions) {
    // Contract Data part one often lists each chosen Option as its own heading, e.g. "Option X7 Delay damages".
    const xs = [...new Set((t.match(/\bOption\s+(X\d{1,2})\b/gi) || []).map(x => x.replace(/option\s+/i, '').toUpperCase()))];
    if (xs.length) { found.secondaryOptions = xs; ev.secondaryOptions = `Option headings found: ${xs.join(', ')}`; }
  }
  pick('firstProgrammeWeeks', /\bsubmit a first programme for acceptance is\b[:\s]*/i, s => { const m = s.match(/^\s*(\d+)\s*weeks?/i); return m ? +m[1] : null; }, 30);
  pick('revisedIntervalWeeks', /\brevised programmes? at intervals no longer than\b[:\s]*/i, s => { const m = s.match(/^\s*(\d+)\s*weeks?/i); return m ? +m[1] : null; }, 30);
  pick('periodForReplyWeeks', /\bperiod for reply is\b[:\s]*/i, s => { const m = s.match(/^\s*(\d+)\s*weeks?/i); return m ? +m[1] : null; }, 30);
  // Parties. The layout varies ("The Client is Name X Address…" or "The Project Manager is Y Name X Address…"),
  // so take the first non-empty text either side of the "Name" label, stopping at the address.
  const party = s => {
    const seg = s.split(/\b(?:address|e-?mail|telephone|tel\b|the \w+(?: \w+)? is\b)/i)[0];
    const parts = seg.split(/\bname\b/i).map(x => x.replace(/[:|]/g, ' ').replace(/\s+/g, ' ').trim()).filter(x => x.length > 1);
    const v = parts[0];
    return v && v.length <= 80 && /[A-Za-z]/.test(v) ? v : null;
  };
  pick('clientName', /\bthe (?:client|employer) is\b(?!\s+(?:not|to|willing|the)\b)[:\s]*/i, party, 160);
  pick('pmName', /\bthe project manager is\b(?!\s+(?:not|to)\b)[:\s]*/i, party, 160);
  pick('contractorName', /\bthe contractor is\b(?!\s+(?:not|to)\b)[:\s]*/i, party, 160);
  const form = detectForm(t);
  if (form) { found.contract = form.key; ev.contract = form.evidence; }
  if (found.secondaryOptions && found.secondaryOptions.includes('X5')) {
    pick('sections', /\bcompletion date for each section is\b[:\s]*/i, s => pairs(s).map((x, i) => ({ ref: `S${i + 1}`, ...x })), 700);
  }
  return { found, evidence: ev };
}

const TOPICS = {
  format: /\b(primavera|p6|\.xer|microsoft project|ms project|\.mpp|asta|powerproject|native (?:file|format))\b/i,
  narrative: /\b(narrative|method statement|commentary)\b/i,
  resources: /\b(resourc\w*|labour|plant|gang|crew|histogram)\b/i,
  criticalPath: /\bcritical path\b/i,
  float: /\b(float|time risk allowance|contingency)\b/i,
  durations: /\b(duration|no activity|activities (?:shall|should|must)|working days|level of detail)\b/i,
  logic: /\b(logic|predecessor|successor|constraint|lag)\b/i,
  progress: /\b(progress|data date|status date|update|revised programme|baseline)\b/i,
  coding: /\b(wbs|coding|activity id|code)\b/i
};
const CUE = /\b(shall|must|is to|are to|required|requires|include|includes|show|shows|submit|provide|identify|demonstrate)\b/i;
const PROG = /\bprogramme|schedule|gantt|primavera|p6|ms project|microsoft project\b/i;

function scopeRequirements(pages) {
  const excerpts = [];
  pages.forEach((pg, i) => {
    const sentences = clean(pg).split(/(?<=[.;])\s+(?=[A-Z(•\-–\d])/);
    for (const s of sentences) {
      if (s.length < 25 || s.length > 600 || !PROG.test(s)) continue;
      const topics = Object.keys(TOPICS).filter(k => TOPICS[k].test(s));
      if (!topics.length && !CUE.test(s)) continue;
      excerpts.push({ page: i + 1, text: s, topics });
    }
  });
  const all = excerpts.map(e => e.text).join(' ');
  const derived = {};
  const p6 = /\b(primavera|p6|\.xer)\b/i.test(all), msp = /\b(microsoft project|ms project|\.mpp)\b/i.test(all);
  if (p6 && !msp) derived.format = 'xer';
  else if (msp && !p6) derived.format = 'msp';
  if (/\bresourc\w*[- ](load|levell|histogram)|\bresourced\b|\blabour and plant\b|\bshow\w* (?:the )?resources?\b/i.test(all)) derived.resourced = true;
  if (/\bnarrative\b/i.test(all)) derived.narrative = true;
  const md = all.match(/\b(?:no activity|activities|activity durations?)\b[^.]{0,60}?\b(?:exceed|longer than|greater than|more than|maximum(?: of)?)\s*(\d{1,3})\s*(working days|days|weeks)/i);
  if (md) derived.maxDuration = /week/i.test(md[2]) ? +md[1] * 5 : +md[1];
  // Keep the most relevant excerpts, in page order.
  const ranked = excerpts.map(e => ({ ...e, score: e.topics.length * 2 + (CUE.test(e.text) ? 1 : 0) }))
    .sort((a, b) => b.score - a.score).slice(0, 40).sort((a, b) => a.page - b.page);
  return { excerpts: ranked, derived, total: excerpts.length };
}

const NARRATIVE = {
  tra: /\btime risk allowance|\btra\b|contingenc|risk allowance/i,
  float: /\bfloat\b/i,
  criticalPath: /\bcritical path\b/i,
  resources: /\b(resourc\w*|labour|operatives|gangs?|plant|excavator|crew)\b/i,
  method: /\b(method|sequence|phase|approach|stage)\b/i,
  delays: /\b(delay|recover|mitigat|slippage|behind)\b/i,
  ces: /\bcompensation events?|\bCE[- ]?\d+/i,
  defects: /\bdefect/i,
  hs: /\b(health|safety|cdm|rams|traffic management)\b/i,
  others: /\b(utilit|statutory|client|others|third part|network rail|possession)\b/i
};
function narrativeCoverage(pages) {
  const t = flat(pages);
  const out = {};
  for (const [k, re] of Object.entries(NARRATIVE)) {
    const m = re.exec(t);
    out[k] = m ? clean(t.slice(Math.max(0, m.index - 80), m.index + 120)) : null;
  }
  return out;
}

// Combine the documents with the project information.
// Returns the effective project (blanks filled from the Contract Data) and notes for the report.
function prepare(project, docs = []) {
  const byLabel = l => docs.filter(d => d.label === l && d.pages?.length);
  const cdDocs = byLabel('Contract Data'), scopeDocs = byLabel('Scope'), narrDocs = docs.filter(d => d.label === 'Narrative' && d.pages?.length);
  const cd = cdDocs.length ? parseContractData(cdDocs.flatMap(d => d.pages)) : null;
  const scope = scopeDocs.length ? scopeRequirements(scopeDocs.flatMap(d => d.pages)) : null;
  const narrative = narrDocs.length ? narrativeCoverage(narrDocs.flatMap(d => d.pages)) : null;

  const p = JSON.parse(JSON.stringify(project));
  p.dates = p.dates || {};
  const compare = [];
  if (cd) {
    const f = cd.found;
    const cmp = (label, key, projVal, cdVal) => {
      if (cdVal == null) return;
      const same = JSON.stringify(projVal ?? null) === JSON.stringify(cdVal);
      compare.push({ item: label, contractData: cdVal, project: projVal ?? null, status: projVal == null || projVal === '' ? 'used' : same ? 'ok' : 'differs', evidence: cd.evidence[key] });
    };
    cmp('Starting Date', 'startingDate', p.dates.startingDate, f.startingDate);
    cmp('Completion Date', 'completionDate', p.dates.completionDate, f.completionDate);
    cmp('Main Option', 'mainOption', p.mainOption, f.mainOption);
    if (!p.dates.startingDate && f.startingDate) p.dates.startingDate = f.startingDate;
    if (!p.dates.completionDate && f.completionDate) p.dates.completionDate = f.completionDate;
    if (!(p.dates.accessDates || []).length && f.accessDates) { p.dates.accessDates = f.accessDates; compare.push({ item: 'Access dates', contractData: f.accessDates.map(a => `${a.description}: ${a.date}`).join('; '), project: null, status: 'used', evidence: cd.evidence.accessDates }); }
    if (!(p.dates.keyDates || []).length && f.keyDates) { p.dates.keyDates = f.keyDates; compare.push({ item: 'Key Dates', contractData: f.keyDates.map(a => `${a.description}: ${a.date}`).join('; '), project: null, status: 'used', evidence: cd.evidence.keyDates }); }
    if (f.secondaryOptions) {
      compare.push({ item: 'Secondary Options', contractData: f.secondaryOptions.join(', '), project: null, status: 'info', evidence: cd.evidence.secondaryOptions });
      if (f.secondaryOptions.includes('X5') && !p.secondary?.x5) { p.secondary = { ...(p.secondary || {}), x5: true }; if (f.sections && !(p.dates.sections || []).length) p.dates.sections = f.sections; }
    }
    for (const [k, l] of [['firstProgrammeWeeks', 'First programme to be submitted within (weeks)'], ['revisedIntervalWeeks', 'Revised programme interval (weeks)'], ['periodForReplyWeeks', 'Period for reply (weeks)']]) {
      if (f[k] != null) compare.push({ item: l, contractData: f[k], project: null, status: 'info', evidence: cd.evidence[k] });
    }
  }
  // Scope requirements: anything the user ticked wins; otherwise use what the Scope says.
  const ticked = p.scope || {};
  const effectiveScope = { ...ticked };
  const scopeSource = {};
  for (const k of Object.keys(ticked)) if (ticked[k]) scopeSource[k] = 'project';
  if (scope) for (const [k, v] of Object.entries(scope.derived)) if (!ticked[k]) { effectiveScope[k] = v; scopeSource[k] = 'Scope document'; }
  p.scope = effectiveScope;

  return {
    project: p,
    contractData: cd ? { found: cd.found, compare } : null,
    scope: scope ? { ...scope, source: scopeSource } : null,
    narrative,
    revisedIntervalWeeks: cd?.found.revisedIntervalWeeks ?? null,
    list: docs.map(d => ({ label: d.label, name: d.name, pages: d.pages?.length || 0 }))
  };
}

// Fill in the project from the Contract Data, where the project doesn't already say something.
// The form of contract and main Option are always taken from the Contract Data when found.
function applyContractData(p, found) {
  if (!found) return [];
  const set = [];
  p.dates = p.dates || {};
  const blank = v => v == null || v === '' || (Array.isArray(v) && !v.length);
  const fill = (obj, k, v, label) => { if (v != null && blank(obj[k])) { obj[k] = JSON.parse(JSON.stringify(v)); set.push(label); } };
  fill(p.dates, 'startingDate', found.startingDate, 'Starting Date');
  fill(p.dates, 'completionDate', found.completionDate, 'Completion Date');
  fill(p.dates, 'accessDates', found.accessDates, 'access dates');
  fill(p.dates, 'keyDates', found.keyDates, 'Key Dates');
  fill(p, 'client', found.clientName, 'Client');
  fill(p, 'acceptorName', found.pmName, 'Project Manager');
  fill(p, 'contractor', found.contractorName, 'Contractor');
  if (found.contract && p.contract !== found.contract) { p.contract = found.contract; set.push('form of contract'); }
  if (found.mainOption && p.mainOption !== found.mainOption) { p.mainOption = found.mainOption; set.push('main Option'); }
  if (found.secondaryOptions?.includes('X5') && !p.secondary?.x5) {
    p.secondary = { ...(p.secondary || {}), x5: true }; set.push('X5');
    fill(p.dates, 'sections', found.sections, 'Sections');
  }
  return set;
}

module.exports = { prepare, parseContractData, scopeRequirements, narrativeCoverage, classify, applyContractData };
