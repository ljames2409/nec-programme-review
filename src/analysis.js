'use strict';
// Automatic checks on a normalised programme: schedule quality (DCMA-style metrics), contract dates,
// clause 31.2 content indicators, critical path, and comparison with the Accepted Programme.
const { daysBetween, round1, pct } = require('./util');
const { prepare } = require('./documents');
const { analyseCeDocs } = require('./cedocs');
const U_join = a => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

const HIGH = 44; // working days, the usual high float / high duration threshold
const ref = a => ({ code: a.code, name: a.name, start: a.start, finish: a.finish, tf: a.totalFloatDays });
const isMilestone = a => a.type === 'milestone_start' || a.type === 'milestone_finish';
const tokens = s => String(s || '').toLowerCase().match(/[a-z0-9]{3,}/g) || [];

const PATTERNS = {
  tra: /\b(time risk|risk allowance|tra\b|contingenc|programme risk|weather allowance|risk buffer|buffer)/i,
  float: /\bfloat\b/i,
  others: /\b(client|employer|others?\b|utilit|statutory|stats\b|network rail|\bnr\b|council|highway authority|third[- ]part|possession|wayleave|bt\b|openreach|virgin|water|gas\b|electric|dno\b|nged|western power|sse\b|ukpn|cadent|wales & west|by others|pm |project manager)/i,
  acceptance: /\b(accept|approv|consent|permit|licen|review|comment|sign[- ]off|agree)/i,
  submission: /\b(submi|issue|notice|notif|design submission|for acceptance)/i,
  hs: /\b(cdm|health|safety|h&s|rams|risk assessment|method statement|f10|construction phase plan|\bcpp\b|traffic management|\btm\b|temporary works|permit to dig|induction)/i,
  access: /\b(access|possession|site (set ?up|establishment)|mobilis|handover of site)/i,
  design: /\b(design|drawing|ifc|afc|ific|detail)/i,
  completion: /\bcomplet/i,
  keyDate: /\b(key date|\bkd ?\d)/i,
  section: /\b(section(al)?)\b/i,
  defects: /\b(defect|snag)/i
};

function matchMilestone(acts, item, extra, must) {
  const want = [...tokens(item.description || ''), ...tokens(item.ref || '')].filter(t => !['date', 'the', 'and', 'for', 'key'].includes(t));
  let best = null, bestScore = 0;
  for (const a of acts) {
    if (!isMilestone(a) && a.durationDays) continue;
    if (must && !must.test(a.name)) continue;
    if (/^\s*(ce|cen|ewn?|pmi)[\s-]*\d/i.test(a.name)) continue; // change-event markers are not contract milestones
    const name = a.name.toLowerCase() + ' ' + String(a.code).toLowerCase();
    let score = want.filter(t => name.includes(t)).length;
    if (item.ref && String(item.ref).replace(/[^a-z0-9]/gi, '').length > 1 && new RegExp(`\\b${String(item.ref).replace(/[^a-z0-9]/gi, '').split('').join('\\s*-?\\s*')}\\b`, 'i').test(name)) score += 3;
    if (extra && extra.test(name)) score += 0.5;
    if (score > bestScore) { best = a; bestScore = score; }
  }
  return bestScore >= 2 || (bestScore >= 1 && want.length <= 2) ? best : null;
}

// Planned Completion: a Completion milestone (excluding sectional ones), else the latest finish.
function findCompletion(prog) {
  const work = prog.activities.filter(a => a.type !== 'wbs_summary' && a.type !== 'loe');
  const noLogic = !!prog.logicUnavailable;
  const linkedIn = new Set((prog.relationships || []).map(r => r.succ));
  const hasPred = a => noLogic || linkedIn.has(a.key);
  const lastFinish = work.reduce((m, a) => (a.finish && (!m || a.finish > m.finish) ? a : m), null);
  const complCands = work.filter(a => isMilestone(a) && PATTERNS.completion.test(a.name) && !/section|key date|kd\d|phase|stage|partial|substantial|site works|construction complete|by others/i.test(a.name));
  // Prefer an explicit "planned Completion" milestone, then any logic-driven Completion milestone, then any.
  const complMs = complCands.find(a => /planned completion/i.test(a.name) && hasPred(a))
    || complCands.filter(hasPred).sort((a, b) => (b.finish || '').localeCompare(a.finish || ''))[0]
    || [...complCands].sort((a, b) => (b.finish || '').localeCompare(a.finish || ''))[0] || null;
  const completionAct = complMs || lastFinish;
  return { complCands, complMs, lastFinish, completionAct, plannedCompletion: completionAct?.finish || prog.projectFinish || null };
}

function analyse(prog, projectIn, meta = {}, accepted = null, docsIn = []) {
  // Contract documents fill gaps in the project information and add Scope and narrative evidence.
  const docs = prepare(projectIn, docsIn);
  const project = docs.project;
  const acts = prog.activities.filter(a => a.type !== 'wbs_summary');
  const byKey = Object.fromEntries(acts.map(a => [a.key, a]));
  const rels = prog.relationships.filter(r => byKey[r.pred] && byKey[r.succ]);
  const predsOf = {}, succsOf = {};
  for (const r of rels) { (predsOf[r.succ] = predsOf[r.succ] || []).push(r); (succsOf[r.pred] = succsOf[r.pred] || []).push(r); }
  const work = acts.filter(a => a.type !== 'loe');
  const incomplete = work.filter(a => a.status !== 'complete');
  const tasks = incomplete.filter(a => a.type === 'task');
  const dd = prog.dataDate || meta.submittedDate || null;
  const d = project.dates || {};
  const completionDate = d.currentCompletionDate || d.completionDate || null;

  const noLogic = !!prog.logicUnavailable; // e.g. a PDF: dates and float are known, links are not
  const hasPred = a => noLogic || !!prog.relationships.find(r => r.succ === a.key);
  const { complCands, complMs, lastFinish, completionAct, plannedCompletion } = findCompletion(prog);
  // A milestone stating the contractual Completion Date (often unlinked, with a constraint).
  const contractComplMs = complCands.find(a => a !== complMs && /contract|completion date/i.test(a.name)) || null;

  const metrics = [];
  const NA = 'Not available: logic links are not shown in a PDF.';
  const LOGIC_IDS = new Set(['logic', 'leads', 'lags', 'fs', 'sf', 'outOfSequence']);
  const M = (id, label, value, threshold, pass, detail, list = [], unit = '') => metrics.push(noLogic && LOGIC_IDS.has(id)
    ? { id, label, value: null, threshold, pass: null, detail: NA, unit: '', list: [], count: 0 }
    : { id, label, value, threshold, pass, detail, unit, list: list.slice(0, 60).map(ref), count: list.length });

  // 1. Logic
  const firstStart = work.reduce((m, a) => (a.start && (!m || a.start < m.start) ? a : m), null);
  const noPred = incomplete.filter(a => !predsOf[a.key] && !(a.type === 'milestone_start') && a !== firstStart && a.status === 'not_started');
  const noSucc = incomplete.filter(a => !succsOf[a.key] && a !== completionAct && a !== lastFinish && !(plannedCompletion && a.finish >= plannedCompletion) &&
    !/terminal float|contract completion/i.test(a.name) && !(isMilestone(a) && /complet|key date|kd ?\d|section/i.test(a.name)));
  const openEnds = [...new Set([...noPred, ...noSucc])];
  const logicPct = pct(openEnds.length, incomplete.length);
  M('logic', 'Missing logic (open ends)', round1(logicPct), '≤ 5%', logicPct <= 5,
    `${noPred.length} activities have no predecessor and ${noSucc.length} have no successor, out of ${incomplete.length} incomplete activities.`, openEnds, '%');

  const liveRels = rels.filter(r => byKey[r.succ].status !== 'complete');
  const leads = liveRels.filter(r => r.lagDays < 0);
  M('leads', 'Leads (negative lags)', leads.length, '0', leads.length === 0, `${leads.length} relationships use a negative lag.`, leads.map(r => byKey[r.succ]));
  const lags = liveRels.filter(r => r.lagDays > 0);
  const lagPct = pct(lags.length, liveRels.length);
  M('lags', 'Lags', round1(lagPct), '≤ 5%', lagPct <= 5, `${lags.length} of ${liveRels.length} relationships carry a positive lag.`, lags.map(r => byKey[r.succ]), '%');
  const fs = liveRels.filter(r => r.type === 'FS');
  const fsPct = pct(fs.length, liveRels.length);
  M('fs', 'Finish-to-start relationships', round1(fsPct), '≥ 90%', fsPct >= 90 || !liveRels.length, `${fs.length} of ${liveRels.length} relationships are finish-to-start.`, [], '%');
  const sf = liveRels.filter(r => r.type === 'SF');
  M('sf', 'Start-to-finish relationships', sf.length, '0', sf.length === 0, `${sf.length} start-to-finish relationships (rarely valid).`, sf.map(r => byKey[r.succ]));

  // 2. Constraints, float, durations
  const hard = incomplete.filter(a => a.constraint?.hard || a.constraint2?.hard);
  const hardPct = pct(hard.length, incomplete.length);
  M('hardConstraints', 'Hard constraints', round1(hardPct), '≤ 5%', hardPct <= 5, `${hard.length} incomplete activities have hard (fixed date) constraints, which override logic.`, hard, '%');
  const highFloat = incomplete.filter(a => a.totalFloatDays != null && a.totalFloatDays > HIGH);
  const hfPct = pct(highFloat.length, incomplete.length);
  M('highFloat', `High float (> ${HIGH} days)`, round1(hfPct), '≤ 5%', hfPct <= 5, `${highFloat.length} incomplete activities have more than ${HIGH} working days total float, which usually signals missing logic.`, highFloat.sort((a, b) => b.totalFloatDays - a.totalFloatDays), '%');
  const negFloat = incomplete.filter(a => a.totalFloatDays != null && a.totalFloatDays < 0);
  M('negativeFloat', 'Negative float', negFloat.length, '0', negFloat.length === 0, `${negFloat.length} activities have negative float (they cannot meet a constraint or date).`, negFloat.sort((a, b) => a.totalFloatDays - b.totalFloatDays));
  const highDur = tasks.filter(a => (a.durationDays || 0) > HIGH);
  const hdPct = pct(highDur.length, tasks.length);
  M('highDuration', `High duration (> ${HIGH} days)`, round1(hdPct), '≤ 5%', hdPct <= 5, `${highDur.length} incomplete activities are longer than ${HIGH} working days and may need breaking down.`, highDur.sort((a, b) => b.durationDays - a.durationDays), '%');

  // 3. Progress and dates
  let invalid = [];
  if (dd) {
    invalid = work.filter(a => (a.actualStart && a.actualStart > dd) || (a.actualFinish && a.actualFinish > dd) ||
      (a.status === 'not_started' && a.start && a.start < dd) || (a.status === 'in_progress' && a.finish && a.finish < dd));
  }
  M('invalidDates', 'Invalid dates', invalid.length, '0', invalid.length === 0,
    dd ? `${invalid.length} activities have actual dates after the data date, or forecast dates before it.` : 'No data date in the file, so dates cannot be checked against it.', invalid);
  const oos = liveRels.filter(r => {
    const p = byKey[r.pred], s = byKey[r.succ];
    if (r.type === 'FS') return s.actualStart && p.status !== 'complete';
    if (r.type === 'SS') return s.actualStart && p.status === 'not_started';
    return false;
  });
  M('outOfSequence', 'Out-of-sequence progress', oos.length, '0', oos.length === 0, `${oos.length} activities have started before their predecessors allow.`, oos.map(r => byKey[r.succ]));
  const resourced = tasks.filter(a => a.resources.length);
  const resPct = pct(resourced.length, tasks.length);
  M('resources', 'Resource-loaded activities', round1(resPct), 'Informative', true, `${resourced.length} of ${tasks.length} incomplete activities have resources assigned.`, [], '%');

  // 4. Critical path: walk back from planned Completion along driving predecessors.
  const path = [];
  if (completionAct && completionAct.status !== 'complete') {
    let node = completionAct, guard = 0;
    const seen = new Set();
    while (node && guard++ < 2000 && !seen.has(node.key)) {
      seen.add(node.key);
      path.unshift(node);
      const ps = (predsOf[node.key] || []).map(r => byKey[r.pred]).filter(p => p.status !== 'complete');
      if (!ps.length) break;
      const tf = node.totalFloatDays ?? 0;
      const drv = ps.filter(p => p.totalFloatDays != null).sort((a, b) => a.totalFloatDays - b.totalFloatDays || (b.finish || '').localeCompare(a.finish || ''))[0];
      if (!drv || drv.totalFloatDays > tf + 1) break;
      node = drv;
    }
  }
  if (noLogic) {
    // No links: list the lowest-float activities as the apparent critical path.
    path.length = 0;
    const floats = incomplete.map(a => a.totalFloatDays).filter(v => v != null);
    if (floats.length) {
      const minTf = Math.min(...floats);
      path.push(...incomplete.filter(a => a.totalFloatDays != null && a.totalFloatDays <= minTf + 0.5).sort((a, b) => (a.start || '').localeCompare(b.start || '')).slice(0, 120));
    }
  }
  const cpStart = path[0];
  const cpOk = noLogic ? null : path.length >= 3 && cpStart && (cpStart.status === 'in_progress' || !dd || daysBetween(dd, cpStart.start) <= 20 || isMilestone(cpStart) && !predsOf[cpStart.key]);
  const cpBreak = cpOk === false && cpStart ? cpStart : null;
  if (noLogic) metrics.push({ id: 'criticalPath', label: 'Continuous critical path', value: null, threshold: 'Continuous to Completion', pass: null, unit: '', list: [], count: 0,
    detail: path.length ? `Not verifiable from a PDF. ${path.length} activities share the lowest total float (${path[0].totalFloatDays} days) and are listed as the apparent critical path.` : 'Not verifiable from a PDF, and no float values are shown.' });
  else M('criticalPath', 'Continuous critical path', path.length, 'Continuous to Completion', cpOk,
    path.length ? (cpOk ? `A driving path of ${path.length} activities runs from ${cpStart.code} to ${completionAct.code}.` : `The driving path to ${completionAct?.code || 'Completion'} stops at ${cpStart.code} (${cpStart.name}), starting ${cpStart.start}${cpStart.constraint?.hard ? `, held by a "${cpStart.constraint.type}" constraint` : !predsOf[cpStart.key] ? ', which has no predecessor' : ''}.`) : 'No driving path to Completion could be traced.',
    cpBreak ? [cpBreak] : []);
  const cpLen = dd && plannedCompletion ? daysBetween(dd, plannedCompletion) : null;
  const terminalFloat = plannedCompletion && completionDate ? daysBetween(plannedCompletion, completionDate) : null;
  const cpli = cpLen > 0 && terminalFloat != null ? round1((cpLen + terminalFloat) / cpLen * 100) / 100 : null;
  M('cpli', 'Critical path length index', cpli, '≥ 0.95', cpli == null || cpli >= 0.95, cpli == null ? 'Needs the data date, planned Completion and Completion Date.' : `${cpLen} days of remaining work with ${terminalFloat} days of terminal float to the Completion Date.`);

  // 5. Contract dates
  const dateChecks = [];
  const DC = (item, contract, programme, status, assessment, act) => dateChecks.push({ item, contract, programme, status, assessment, activity: act ? ref(act) : null });
  const milestones = work.filter(a => isMilestone(a) || !a.durationDays);
  if (d.startingDate) {
    const ms = matchMilestone(milestones, { description: 'starting date start' }, /start/i);
    const early = work.filter(a => a.type === 'task' && a.start && a.start < d.startingDate && !a.actualStart);
    const differs = ms && ms.start !== d.startingDate;
    DC('Starting Date', d.startingDate, ms?.start || firstStart?.start || null, differs ? 'non_compliant' : early.length ? 'concern' : ms ? 'ok' : 'not_shown',
      differs ? `The programme shows the Starting Date as ${ms.start} (${ms.code} ${ms.name}); the Contract Data states ${d.startingDate}.`
        : early.length ? `${early.length} unstarted activities are planned before the Starting Date (e.g. ${early[0].code} ${early[0].name}).`
          : ms ? `Shown as ${ms.code} ${ms.name}.` : 'No Starting Date milestone found; the earliest activity starts ' + (firstStart?.start || '-') + '.', ms);
  }
  for (const ad of d.accessDates || []) {
    const ms = matchMilestone(milestones, { description: `${ad.description} access`, ref: '' }, PATTERNS.access, /access|possession/i);
    const early = ms && ms.start < ad.date;
    const mob = work.filter(a => /site (set ?up|establishment|mobilis)|compound|mobilis\w* (to|on) site|possession/i.test(a.name)).sort((a, b) => (a.start || '').localeCompare(b.start || ''))[0];
    DC(`Access date: ${ad.description || 'Site'}`, ad.date, ms?.start || null, !ms ? 'not_shown' : early ? 'non_compliant' : 'ok',
      !ms ? `No access date milestone is shown.${mob ? ` The earliest site set-up activity (${mob.code} ${mob.name}) starts ${mob.start}${mob.start < ad.date ? ', before the access date' : ''}.` : ''}`
        : early ? `Programme needs access ${daysBetween(ms.start, ad.date)} days before the access date in the Contract Data.` : `Shown as ${ms.code} ${ms.name}.`, ms || mob);
  }
  for (const kd of d.keyDates || []) {
    const ms = matchMilestone(milestones, kd, PATTERNS.keyDate);
    const late = ms && kd.date && ms.finish > kd.date;
    DC(`Key Date ${kd.ref || ''} ${kd.description || ''}`.trim(), kd.date, ms?.finish || null, !ms ? 'not_shown' : late ? 'non_compliant' : 'ok',
      !ms ? 'Key Date not shown as a milestone.' : late ? `Programme meets the Condition ${daysBetween(kd.date, ms.finish)} days after the Key Date.` : `Shown as ${ms.code} ${ms.name}${ms.totalFloatDays != null ? `, ${ms.totalFloatDays} days float` : ''}.`, ms);
  }
  for (const s of project.secondary?.x5 ? d.sections || [] : []) {
    const ms = matchMilestone(milestones, { description: `${s.description} completion`, ref: s.ref }, PATTERNS.section);
    const late = ms && s.date && ms.finish > s.date;
    DC(`Sectional Completion ${s.ref || ''} ${s.description || ''}`.trim(), s.date, ms?.finish || null, !ms ? 'not_shown' : late ? 'concern' : 'ok',
      !ms ? 'Section completion not shown.' : late ? `Planned ${daysBetween(s.date, ms.finish)} days after the Completion Date for the section.` : `Shown as ${ms.code} ${ms.name}.`, ms);
  }
  if (completionDate || plannedCompletion) {
    const status = !complMs ? 'not_shown' : terminalFloat != null && terminalFloat < 0 ? 'concern' : 'ok';
    DC('Completion Date / planned Completion', completionDate, plannedCompletion, status,
      !complMs ? `No Completion milestone; the last activity finishes ${plannedCompletion}.`
        : terminalFloat == null ? `Planned Completion ${plannedCompletion}.`
          : terminalFloat < 0 ? `Planned Completion is ${-terminalFloat} days after the Completion Date.` : `Planned Completion is ${terminalFloat} days before the Completion Date (terminal float).`, complMs);
    if (contractComplMs && completionDate && contractComplMs.finish !== completionDate) {
      DC('Completion Date stated in the programme', completionDate, contractComplMs.finish, 'non_compliant',
        `The programme shows the Completion Date as ${contractComplMs.finish} (${contractComplMs.code} ${contractComplMs.name}); the Contract Data / current Completion Date is ${completionDate}.`, contractComplMs);
    }
    if (complMs?.constraint?.hard) DC('Constraint on Completion', '-', `${complMs.constraint.type} ${complMs.constraint.date || ''}`, 'concern', 'A hard constraint on the Completion milestone hides the true float and any delay.', complMs);
  }

  // 6. Content indicators for the clause 31.2 checklist
  const find = re => work.filter(a => re.test(a.name) || re.test(a.wbs || ''));
  const indicators = {
    tra: find(PATTERNS.tra), float: find(PATTERNS.float), others: find(PATTERNS.others), acceptance: find(PATTERNS.acceptance),
    submission: find(PATTERNS.submission), hs: find(PATTERNS.hs), access: find(PATTERNS.access), design: find(PATTERNS.design),
    keyDates: find(PATTERNS.keyDate), defects: find(PATTERNS.defects)
  };
  const ind = Object.fromEntries(Object.entries(indicators).map(([k, v]) => [k, { count: v.length, examples: v.slice(0, 8).map(ref) }]));
  ind.floatValues = { present: work.some(a => a.totalFloatDays != null) };
  ind.resources = { count: resourced.length, of: tasks.length };
  ind.actuals = { count: work.filter(a => a.actualStart).length };

  // 7. Comparison with an earlier programme (the Accepted Programme, a previous submission or another file).
  let comparison = null;
  const cmp = {}; // full lists, used by the clause 62.2 checks
  if (accepted) {
    const accActs = accepted.activities.filter(a => a.type !== 'wbs_summary' && a.type !== 'loe');
    const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    // Match on activity ID; fall back to the activity name where IDs differ or aren't shown.
    const accBy = Object.fromEntries(accActs.map(a => [a.code, a]));
    const accByName = {};
    for (const a of accActs) if (!accByName[norm(a.name)]) accByName[norm(a.name)] = a;
    const match = a => accBy[a.code] || accByName[norm(a.name)] || null;
    const matched = new Set();
    const pairs = [];
    for (const a of work) { const b = match(a); if (b && !matched.has(b)) { matched.add(b); pairs.push([a, b]); } }
    const added = work.filter(a => !pairs.some(p => p[0] === a));
    const removed = accActs.filter(b => !matched.has(b));
    const durChanged = pairs.filter(([a, b]) => a.durationDays != null && b.durationDays != null && Math.abs(a.durationDays - b.durationDays) >= 1)
      .map(([a, b]) => ({ ...ref(a), was: b.durationDays, now: a.durationDays }));
    const actualsChanged = pairs.filter(([a, b]) => (b.actualStart && a.actualStart !== b.actualStart) || (b.actualFinish && a.actualFinish !== b.actualFinish))
      .map(([a, b]) => ({ ...ref(a), was: `${b.actualStart || '-'} / ${b.actualFinish || '-'}`, now: `${a.actualStart || '-'} / ${a.actualFinish || '-'}` }));
    const moves = pairs.filter(([a, b]) => a.finish && b.finish && a.finish !== b.finish && a.status !== 'complete')
      .map(([a, b]) => ({ ...ref(a), was: b.finish, now: a.finish, moved: daysBetween(b.finish, a.finish), milestone: isMilestone(a) }))
      .sort((x, y) => Math.abs(y.moved) - Math.abs(x.moved));
    const floatChanges = pairs.filter(([a, b]) => a.totalFloatDays != null && b.totalFloatDays != null && Math.abs(a.totalFloatDays - b.totalFloatDays) >= 1 && a.status !== 'complete')
      .map(([a, b]) => ({ ...ref(a), was: b.totalFloatDays, now: a.totalFloatDays }));
    let relAdded = null, relRemoved = null;
    cmp.relAddedList = []; cmp.relRemovedList = [];
    if (!noLogic && !accepted.logicUnavailable) {
      const accKey = Object.fromEntries(accActs.map(a => [a.key, a.code]));
      const toKey = r => `${r.predCode}>${r.succCode}:${r.type}:${r.lagDays}`;
      const accR = accepted.relationships.filter(r => accKey[r.pred] && accKey[r.succ]).map(r => ({ ...r, predCode: accKey[r.pred], succCode: accKey[r.succ] }));
      const curR = rels.map(r => ({ ...r, predCode: byKey[r.pred].code, succCode: byKey[r.succ].code }));
      const accSet = new Set(accR.map(toKey)), curSet = new Set(curR.map(toKey));
      cmp.relAddedList = curR.filter(r => !accSet.has(toKey(r)));
      cmp.relRemovedList = accR.filter(r => !curSet.has(toKey(r)));
      relAdded = cmp.relAddedList.length; relRemoved = cmp.relRemovedList.length;
    }
    // Planned Completion in the earlier programme: the same milestone, else its own Completion milestone, else its last finish.
    const accComplMs = (completionAct && match(completionAct))
      || accActs.filter(a => isMilestone(a) && /planned completion/i.test(a.name)).sort((a, b) => (b.finish || '').localeCompare(a.finish || ''))[0];
    const accCompl = accComplMs?.finish || accActs.reduce((m, a) => (a.finish && a.finish > m ? a.finish : m), '') || null;
    const due = dd && meta.type !== 'ce' ? accActs.filter(a => a.finish && a.finish <= dd) : [];
    const doneOfDue = due.filter(b => pairs.find(p => p[1] === b)?.[0].status === 'complete').length;
    const bei = due.length ? round1(doneOfDue / due.length * 100) / 100 : null;
    const missed = due.map(b => pairs.find(p => p[1] === b)?.[0]).filter(a => a && a.status !== 'complete');
    Object.assign(cmp, { added, removed, durChanged, pairs });
    comparison = {
      label: meta.compareLabel || accepted.name, acceptedName: accepted.name, acceptedDataDate: accepted.dataDate, acceptedSource: accepted.source,
      plannedCompletionWas: accCompl, plannedCompletionNow: plannedCompletion,
      completionMovement: accCompl && plannedCompletion ? daysBetween(accCompl, plannedCompletion) : null,
      matched: pairs.length, added: added.length, removed: removed.length,
      addedList: added.slice(0, 60).map(ref), removedList: removed.slice(0, 60).map(ref),
      durationChanges: durChanged.length, durationList: durChanged.slice(0, 60),
      logicAdded: relAdded, logicRemoved: relRemoved,
      moves: moves.slice(0, 60), movedCount: moves.length, slippedCount: moves.filter(m => m.moved > 0).length, improvedCount: moves.filter(m => m.moved < 0).length,
      milestoneMoves: moves.filter(m => m.milestone).slice(0, 30),
      floatChanges: floatChanges.sort((x, y) => (x.now - x.was) - (y.now - y.was)).slice(0, 40), floatErodedCount: floatChanges.filter(f => f.now < f.was).length,
      actualsChanged: actualsChanged.slice(0, 40), actualsChangedCount: actualsChanged.length,
      bei, plannedToFinish: due.length, finished: doneOfDue, missedList: missed.slice(0, 40).map(ref)
    };
    if (meta.type !== 'ce') M('bei', 'Baseline execution index', bei, '≥ 0.95', bei == null || bei >= 0.95,
      bei == null ? 'No activities in the earlier programme were due by the data date.' : `${doneOfDue} of ${due.length} activities due to finish by the data date (per the earlier programme) have finished.`, missed);
  }

  // 7b. Clause 62.2: a programme submitted with a compensation event quotation.
  let ce = null;
  if (meta.type === 'ce') {
    const num = String(meta.ceRef || '').match(/(\d+)(?!.*\d)/)?.[1];
    const ceRe = num ? new RegExp(`\\b(?:ce|cen|ce\\s*no\\.?|compensation event)\\s*[-_#:.]?\\s*0*${+num}\\b`, 'i') : null;
    const named = ceRe ? work.filter(a => ceRe.test(a.name) || ceRe.test(a.code) || ceRe.test(a.wbs || '')) : [];
    const addedSet = new Set(cmp.added || []);
    const ceActs = [...new Set([...named, ...(cmp.added || [])])];
    const ceCodes = new Set(ceActs.map(a => a.code));
    const cpCodes = new Set(path.map(a => a.code));
    const onCp = ceActs.filter(a => cpCodes.has(a.code));
    const unlinked = noLogic ? [] : ceActs.filter(a => a.status !== 'complete' && (!predsOf[a.key] || !succsOf[a.key]));
    // Event activities that drive planned Completion: linked through to it, with no more float than it has.
    const reaches = a => {
      if (!completionAct) return false;
      const seen = new Set([a.key]), q = [a.key];
      while (q.length && seen.size < 20000) {
        const k = q.shift();
        if (k === completionAct.key) return true;
        for (const r of succsOf[k] || []) if (!seen.has(r.succ)) { seen.add(r.succ); q.push(r.succ); }
      }
      return false;
    };
    const ctf = completionAct?.totalFloatDays;
    const driving = noLogic ? [] : ceActs.filter(a => a.status !== 'complete' && (ctf != null && a.totalFloatDays != null ? a.totalFloatDays <= ctf + 0.5 : a.critical) && reaches(a));
    const otherDur = (cmp.durChanged || []).filter(x => !ceCodes.has(x.code));
    const otherLogic = [...(cmp.relAddedList || []), ...(cmp.relRemovedList || [])].filter(r => !ceCodes.has(r.predCode) && !ceCodes.has(r.succCode));
    const keyMoves = comparison ? comparison.milestoneMoves.filter(m => (d.keyDates || []).some(k => matchMilestone([work.find(a => a.code === m.code)].filter(Boolean), k, PATTERNS.keyDate)) || PATTERNS.keyDate.test(m.name) || /section/i.test(m.name)) : [];
    const quoted = meta.quotedDelay === '' || meta.quotedDelay == null ? null : +meta.quotedDelay;
    ce = {
      ref: meta.ceRef || '', dividingDate: meta.dividingDate || null, quotedDelay: quoted,
      delay: comparison?.completionMovement ?? null,
      activities: ceActs.slice(0, 60).map(ref), named: named.length, added: addedSet.size,
      onCriticalPath: onCp.map(ref), driving: driving.map(ref), unlinked: unlinked.map(ref),
      otherDurations: otherDur.slice(0, 40), otherDurationCount: otherDur.length,
      removed: (cmp.removed || []).slice(0, 40).map(ref), removedCount: (cmp.removed || []).length,
      otherLogicCount: otherLogic.length, actualsChangedCount: comparison?.actualsChangedCount || 0,
      dataDateChanged: !!(accepted?.dataDate && dd && accepted.dataDate !== dd), acceptedDataDate: accepted?.dataDate || null,
      keyDateMoves: keyMoves, tra: ceActs.some(a => PATTERNS.tra.test(a.name)),
      hasBaseline: !!accepted
    };
    // The CE documents (instruction, notification, drawings…): dates, and whether the work they describe is shown.
    const ceDocs = (docsIn || []).filter(x => x.label === 'CE document' && x.pages?.length);
    ce.docs = ceDocs.length ? analyseCeDocs(ceDocs, { ceActs, work, submittedDate: meta.submittedDate || null }) : null;
  }

  // 8. Findings from the automatic checks
  const findings = [];
  const F = (severity, category, title, detail, ground, list = [], recommendation = '') => findings.push({ severity, category, title, detail, ground, recommendation, activities: list.slice(0, 25).map(ref), count: list.length });
  const mt = id => metrics.find(m => m.id === id);
  const narr = docs.narrative; // what a submitted narrative covers (text excerpts), if one was uploaded
  const narrative = !!(meta.narrative || meta.hasNarrative || narr);
  if (mt('criticalPath').pass === false) F('critical', 'logic', 'No continuous critical path to Completion', mt('criticalPath').detail + ' The programme cannot be relied on to show how delay to any activity affects Completion.', 'not_realistic', mt('criticalPath').list.map(x => work.find(a => a.code === x.code)).filter(Boolean),
    'Link the logic so that a continuous driving path runs from the data date to planned Completion, and remove any constraint that breaks it.');
  if (mt('logic').pass === false) F('major', 'logic', 'Activities without logic', mt('logic').detail + ' Open-ended activities make the dates unreliable.', 'not_practicable', openEnds,
    'Give every activity at least one predecessor and one successor (other than the first and last activities).');
  if (leads.length) F('major', 'logic', 'Negative lags (leads) used', mt('leads').detail + ' Leads hide the true sequence of work.', 'not_realistic', leads.map(r => byKey[r.succ]),
    'Replace leads with start-to-start relationships or split the activities so the overlap is shown explicitly.');
  if (mt('hardConstraints').pass === false) F('major', 'logic', 'Excessive hard constraints', mt('hardConstraints').detail, 'not_realistic', hard,
    'Remove hard constraints and drive the dates with logic; keep only contractually fixed dates, each justified in the narrative.');
  else if (hard.length) F('minor', 'logic', 'Hard constraints used', mt('hardConstraints').detail + ' Each should be justified.', null, hard,
    'Explain each constraint in the narrative or replace it with logic.');
  if (negFloat.length) F('major', 'dates', 'Negative float', mt('negativeFloat').detail, 'not_practicable', negFloat,
    'Resolve the negative float: show how the work will be re-sequenced or recovered, or notify the cause if it is a compensation event.');
  if (mt('highFloat').pass === false) F('minor', 'logic', 'High float', mt('highFloat').detail, null, highFloat,
    'Check the logic of the high-float activities; most will need further successors.');
  if (mt('highDuration').pass === false) F('minor', 'presentation', 'Long activity durations', mt('highDuration').detail, null, highDur,
    'Break long activities into shorter operations so that progress can be measured.');
  if (invalid.length && prog.dataDateAssumed) F('minor', 'progress_and_change', 'Dates may be invalid against the data date', `${mt('invalidDates').detail} The PDF does not state its data date, so ${dd} was assumed; confirm the data date before relying on this.`, null, invalid,
    'State the data date on the programme, and reschedule from it so that no actual dates are in the future and no remaining work is in the past.');
  else if (invalid.length) F('major', 'progress_and_change', 'Invalid dates against the data date', mt('invalidDates').detail, 'not_realistic', invalid,
    'Reschedule from the data date so that no actual dates are in the future and no remaining work is in the past.');
  if (oos.length) F('minor', 'progress_and_change', 'Out-of-sequence progress', mt('outOfSequence').detail, null, oos.map(r => byKey[r.succ]),
    'Correct the logic to reflect how the work is actually being carried out.');
  if (sf.length) F('minor', 'logic', 'Start-to-finish relationships', mt('sf').detail, null, sf.map(r => byKey[r.succ]),
    'Replace start-to-finish links with conventional logic.');
  if (mt('lags').pass === false) F('minor', 'logic', 'Heavy use of lags', mt('lags').detail, null, lags.map(r => byKey[r.succ]),
    'Replace lags that represent work or waiting time (curing, approvals, deliveries) with activities.');
  for (const c of dateChecks) {
    const act = c.activity ? [work.find(a => a.code === c.activity.code)].filter(Boolean) : [];
    if (c.status === 'non_compliant') F('major', 'dates', `${c.item}: not in line with the Contract Data`, c.assessment, c.item.startsWith('Access') ? 'not_practicable' : 'missing_required_information', act,
      `Correct the programme so that the ${c.item.split(':')[0].toLowerCase()} matches the Contract Data (or the date as changed by implemented compensation events).`);
    else if (c.status === 'not_shown') F('major', 'dates', `${c.item} not shown`, c.assessment, 'missing_required_information', [],
      `Add a milestone for the ${c.item.split(':')[0].toLowerCase()} at the date in the Contract Data.`);
    else if (c.status === 'concern') F(c.item.startsWith('Completion') ? 'major' : 'minor', 'dates', c.item, c.assessment, null, act,
      c.item.startsWith('Completion') ? 'Explain the delay to planned Completion and show how it will be recovered or which compensation events it depends on.' : 'Review against the Contract Data.');
  }
  if (!ind.tra.count && narr?.tra) F('minor', 'float_and_risk', 'Time risk allowances described only in the narrative', `The narrative refers to time risk allowance ("${narr.tra}") but no allowance can be identified in the programme itself.`, null, [],
    'Show the time risk allowances in the programme, or identify which activity durations include them.');
  else if (!ind.tra.count) F('major', 'float_and_risk', 'No time risk allowances shown', `No activities or allowances identified as time risk allowance${narr ? ', and the narrative does not mention them' : ''}. The programme must show provisions for time risk allowances.`, 'missing_required_information', [],
    'Identify the time risk allowances, either as separate activities or by stating which activity durations include them.');
  if (narr && meta.type === 'revised') {
    if (!narr.delays && comparison && (comparison.completionMovement > 0 || (comparison.bei != null && comparison.bei < 0.95))) F('major', 'progress_and_change', 'Narrative does not explain how delays will be dealt with', 'Progress is behind the Accepted Programme but the narrative does not describe the delay or any recovery.', 'missing_required_information', [], 'Explain in the narrative how the Contractor plans to deal with the delays (clause 32.1).');
    if (!narr.ces && meta.implementedCEs) F('minor', 'progress_and_change', 'Narrative does not mention the implemented compensation events', `Implemented compensation events (${meta.implementedCEs}) are not referred to in the narrative.`, null, [], 'Describe how each implemented compensation event is shown in the programme.');
  }
  // Revised programme submitted later than the interval in the Contract Data.
  if (meta.type === 'revised' && docs.revisedIntervalWeeks && accepted?.dataDate && dd) {
    const gap = daysBetween(accepted.dataDate, dd);
    if (gap > docs.revisedIntervalWeeks * 7 + 7) F('minor', 'procedures', 'Revised programme later than the Contract Data interval', `The Contract Data requires revised programmes at intervals of no more than ${docs.revisedIntervalWeeks} weeks; the data dates are ${Math.round(gap / 7)} weeks apart.`, null, [], `Submit revised programmes at least every ${docs.revisedIntervalWeeks} weeks.`);
  }
  for (const c of docs.contractData?.compare || []) {
    if (c.status === 'differs') F('observation', 'dates', `${c.item} differs from the Contract Data`, `The project information says ${c.project}; the Contract Data says ${c.contractData}. The project information was used for this review.`, null);
  }
  if (!ind.others.count) F('major', 'client_and_others', 'Work of the Client and Others not shown', 'No activities for the Client, Others, utilities or approvals were found.', 'missing_required_information', [],
    'Show the work of the Client and Others (utilities, statutory bodies, other contractors) and the dates the Contractor needs information, access and acceptances.');
  if (!ind.hs.count) F('minor', 'health_and_safety', 'Health and safety provisions not evident', 'No activities relating to health and safety requirements (e.g. CDM, RAMS, traffic management) were found.', 'missing_required_information', [],
    'Show the health and safety provisions, such as RAMS submissions, traffic management and CDM requirements.');
  if (!ind.acceptance.count && !ind.submission.count) F('minor', 'procedures', 'Contract procedures not shown', 'No submissions or acceptance periods are shown.', 'missing_required_information', [],
    'Show submissions and the periods allowed for acceptance (for example design, Plant and Materials, method statements).');
  if (!resourced.length && !narrative) F('major', 'resources_and_method', 'No resources or method statement', 'No activities are resourced and no programme narrative or method statement was submitted, so the programme does not show how the work will be done or the principal resources.', 'missing_required_information', [],
    'Provide a statement for each operation of how the work will be done, with the principal Plant and other resources (resource-loaded programme or narrative).');
  if (meta.type === 'revised' && !dd) F('major', 'progress_and_change', 'No data date', 'A revised programme must show progress to a stated date.', 'missing_required_information', [], 'Set and state the data date.');
  if (meta.type === 'revised' && dd && !ind.actuals.count) F('major', 'progress_and_change', 'No progress recorded', 'No activities have actual dates, so the programme does not show actual progress.', 'missing_required_information', [],
    'Record actual start and finish dates and remaining durations for all work in progress and complete.');
  if (dd && meta.type !== 'ce' && meta.submittedDate && daysBetween(dd, meta.submittedDate) > 31) F('minor', 'progress_and_change', 'Data date is out of date', `The data date (${dd}) is ${daysBetween(dd, meta.submittedDate)} days before submission.`, null, [],
    'Update the programme to a current data date before submission.');
  if (comparison?.actualsChangedCount && meta.type !== 'ce') F('major', 'progress_and_change', 'Actual dates changed since the earlier programme', `${comparison.actualsChangedCount} activities have different actual dates from ${comparison.label}. Actual dates should not change once recorded.`, 'not_realistic', [],
    'Restore the actual dates recorded previously, or explain each change.');
  if (comparison && comparison.completionMovement > 0 && meta.type === 'revised') F('minor', 'progress_and_change', 'Planned Completion later than the earlier programme', `Planned Completion has moved ${comparison.completionMovement} days later than in ${comparison.label} (${comparison.plannedCompletionWas} to ${comparison.plannedCompletionNow}).`, null, [],
    'Explain the cause of the delay (Contractor risk or compensation event) and how it will be dealt with (clause 32.1).');
  if (comparison?.bei != null && comparison.bei < 0.95) F('minor', 'progress_and_change', 'Progress behind the earlier programme', mt('bei').detail, null, [],
    'Explain the slippage and how the Contractor plans to deal with the delay (clause 32.1).');

  // Scope requirements the user has ticked for this project.
  const sc = project.scope || {};
  const fmt = meta.sourceFormat;
  const fromScope = k => (docs.scope?.source?.[k] === 'Scope document' ? ' (from the Scope document)' : '');
  if (sc.format === 'xer' && fmt !== 'xer') F('major', 'scope_compliance', 'Not submitted in the required format', `The Scope${fromScope('format')} requires a Primavera P6 (.xer) file; a ${fmt === 'mpp' || fmt === 'mspxml' ? 'Microsoft Project' : fmt} file was submitted.`, 'not_compliant_with_scope', [], 'Resubmit in Primavera P6 (.xer) format.');
  if (sc.format === 'msp' && fmt !== 'mpp' && fmt !== 'mspxml') F('major', 'scope_compliance', 'Not submitted in the required format', `The Scope requires a Microsoft Project file; a ${fmt} file was submitted.`, 'not_compliant_with_scope', [], 'Resubmit in Microsoft Project format.');
  if (sc.resourced && resPct < 80) F('major', 'scope_compliance', 'Programme not resource-loaded', `The Scope requires a resourced programme; ${round1(resPct)}% of incomplete activities have resources.`, 'not_compliant_with_scope', [], 'Resource-load the programme with labour and principal Plant.');
  if (sc.narrative && !narrative) F('major', 'scope_compliance', 'No programme narrative', 'The Scope requires a narrative with the programme and none was submitted.', 'not_compliant_with_scope', [], 'Submit the programme narrative with the programme.');
  if (sc.maxDuration > 0) {
    const tooLong = tasks.filter(a => (a.durationDays || 0) > sc.maxDuration);
    if (tooLong.length) F('major', 'scope_compliance', `Activities longer than ${sc.maxDuration} days`, `The Scope limits activity durations to ${sc.maxDuration} working days; ${tooLong.length} incomplete activities are longer.`, 'not_compliant_with_scope', tooLong, `Split activities longer than ${sc.maxDuration} days.`);
  }
  // PDF-only submissions.
  if (noLogic) {
    F('minor', 'presentation', 'Programme submitted as a PDF only', 'The logic links, lags and constraint types are not shown in a PDF, so the critical path and the sequence of work cannot be verified. Dates, durations and float were read from the printed table.', null, [],
      'Ask for the native programme file (P6 .xer or MS Project) with each submission so the logic can be checked.');
    if (!ind.floatValues.present) F('major', 'float_and_risk', 'Float not shown', 'The PDF has no total float column, so the programme does not show the provisions for float.', 'missing_required_information', [], 'Show total float for each activity.');
  }

  // Clause 62.2 checks: the programme submitted with a compensation event quotation.
  if (ce) {
    const cl = meta.clauses || {};
    if (!ce.hasBaseline) {
      F('major', 'progress_and_change', 'No Accepted Programme to compare with', `The alterations caused by the compensation event can only be identified against the Accepted Programme current at the dividing date${ce.dividingDate ? ` (${ce.dividingDate})` : ''}.`, 'ce_not_based_on_accepted', [],
        'Add the Accepted Programme current at the dividing date and run the review again.');
    } else {
      if (ce.dividingDate && ce.acceptedDataDate && ce.acceptedDataDate > ce.dividingDate) F('minor', 'progress_and_change', 'Comparison programme is later than the dividing date', `The programme compared against has a data date of ${ce.acceptedDataDate}, after the dividing date of ${ce.dividingDate}. Check that the Accepted Programme current at the dividing date was used.`, null, [],
        'Compare against the Accepted Programme current at the dividing date.');
      if (!ce.activities.length) F('major', 'progress_and_change', 'Compensation event not shown in the programme', `No activities for ${ce.ref || 'the compensation event'} were found${ce.ref ? ' by reference' : ''}, and no activities were added to the Accepted Programme.`, 'ce_not_shown', [],
        'Show the compensation event work as separate activities, referenced to the CE and linked into the programme logic.');
      else if (!ce.named && ce.ref) F('minor', 'presentation', 'Compensation event activities not referenced', `${ce.added} activities were added to the Accepted Programme but none refer to ${ce.ref} in their name or ID.`, null, [], `Name or code the new activities with the CE reference (${ce.ref}).`);
      if (ce.unlinked.length) F('major', 'logic', 'Compensation event activities not linked', `${ce.unlinked.length} of the compensation event activities have no predecessor or no successor, so their effect on planned Completion is not shown by the logic.`, 'ce_impact_not_demonstrated', ce.unlinked.map(x => work.find(a => a.code === x.code)).filter(Boolean),
        'Link the compensation event activities into the programme logic.');
      if (ce.quotedDelay != null && ce.delay != null && Math.abs(ce.quotedDelay - ce.delay) > 1) F('major', 'dates', 'Quoted delay does not match the programme', `The quotation claims ${ce.quotedDelay} days' delay to planned Completion, but the programme shows planned Completion moving ${ce.delay} days (${comparison.plannedCompletionWas} to ${comparison.plannedCompletionNow}).`, 'ce_impact_not_demonstrated', [],
        `Make the quoted delay agree with the change in planned Completion shown on the programme (clause ${cl.delay || '63.5'}).`);
      if (ce.delay > 0 && !noLogic && ce.activities.length && !ce.onCriticalPath.length && !ce.driving.length) F('major', 'logic', 'Delay not shown to be caused by the compensation event', `Planned Completion moves ${ce.delay} days, but none of the compensation event activities are linked through to planned Completion with zero float (or on the critical path). The delay appears to come from other changes.`, 'ce_impact_not_demonstrated', [],
        'Show how the compensation event activities drive planned Completion, or remove the delay from the quotation.');      if (ce.delay > 0 && noLogic) F('minor', 'logic', 'Cause of delay cannot be verified from a PDF', `Planned Completion moves ${ce.delay} days. Without the logic it cannot be confirmed that the compensation event causes this.`, null, [], 'Ask for the native file to confirm the compensation event drives the delay.');
      const unrelated = [];
      const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
      if (ce.otherDurationCount) unrelated.push(`${n(ce.otherDurationCount, 'other activity', 'other activities')} changed duration`);
      if (ce.removedCount) unrelated.push(`${n(ce.removedCount, 'activity was', 'activities were')} removed`);
      if (ce.otherLogicCount) unrelated.push(`${n(ce.otherLogicCount, 'logic link', 'logic links')} not involving the compensation event changed`);
      if (ce.actualsChangedCount) unrelated.push(`${n(ce.actualsChangedCount, 'activity has', 'activities have')} different actual dates`);
      if (unrelated.length) F('major', 'progress_and_change', 'Changes not caused by the compensation event', `Compared with the Accepted Programme, ${U_join(unrelated)}. A programme with a quotation should show only the alterations caused by the compensation event (clause ${cl.quote || '62.2'}).`, 'ce_unrelated_changes', (ce.otherDurations || []).map(x => work.find(a => a.code === x.code)).filter(Boolean),
        'Remove changes that are not caused by the compensation event, or explain why each is a consequence of it.');
      const cd = ce.docs;
      if (cd) {
        const missing = cd.items.filter(x => x.shown === 'no');
        if (missing.length) F('minor', 'progress_and_change', 'Work in the instruction not found in the programme', `No activities were found for: ${missing.map(x => `"${x.text}"`).join('; ')}. The matching is by wording, so check the programme by eye.`, null, [],
          'Show the work described in the instruction as activities, named so they can be traced to it.');
        if (cd.suggestedDividingDate && ce.dividingDate && cd.suggestedDividingDate !== ce.dividingDate) F('minor', 'dates', 'Dividing date differs from the CE documents', `The dividing date entered is ${ce.dividingDate}, but the ${cd.instruction ? 'instruction' : 'notification'} is dated ${cd.suggestedDividingDate}.`, null, [],
          'Check the dividing date: the date of the instruction, or of the notification for an event notified by the Contractor.');
        if (cd.quotationDays != null && cd.quotationDays > 21) F('minor', 'progress_and_change', 'Quotation submitted more than three weeks after the instruction', `The quotation was received ${cd.quotationDays} days after the instruction of ${cd.instruction.date}. Clause ${cl.reply || '62.3'} allows three weeks from being instructed to submit it, unless the time was extended (clause 62.5).`, null, [],
          'Check whether the time for the quotation was extended; if not, the Project Manager may assess the event (clause 64.1).');
      }
      if (ce.dataDateChanged) F('minor', 'progress_and_change', 'Data date differs from the Accepted Programme', `The data date is ${dd}; the Accepted Programme's is ${ce.acceptedDataDate}. Progress updates belong in a revised programme under clause 32, not in the quotation programme.`, null, [], 'Base the quotation programme on the Accepted Programme current at the dividing date.');
      if (ce.activities.length && !ce.tra) F('minor', 'float_and_risk', 'No time risk allowance for the compensation event', `No time risk allowance is identified for the compensation event work. The assessment should allow for matters with a significant chance of occurring (clause ${cl.risk || '63.8'}).`, null, [], 'Consider whether a time risk allowance is needed for the compensation event work and show it.');
    }
    // General programme weaknesses are comments here: they are matters for the next revised programme under
    // clause 32, not reasons for a revised quotation. The time-effect checks above cover what the quotation relies on.
    for (const f of findings) {
      if (f.ground && f.ground.startsWith('ce_')) continue;
      f.ground = null;
      if (f.severity === 'critical' || f.severity === 'major') f.severity = 'minor';
    }
  }

  for (const w of prog.warnings || []) F('observation', 'presentation', 'File note', w, null);

  const sevRank = { critical: 0, major: 1, minor: 2, observation: 3 };
  findings.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);
  const grounds = findings.filter(f => f.ground && (f.severity === 'critical' || f.severity === 'major'));
  const verdict = findings.some(f => f.severity === 'critical') || grounds.length ? 'do_not_accept' : findings.some(f => f.severity !== 'observation') ? 'accept_with_comments' : 'accept';

  return {
    stats: {
      dataDate: dd, activities: acts.length, incomplete: incomplete.length, complete: work.filter(a => a.status === 'complete').length,
      inProgress: work.filter(a => a.status === 'in_progress').length, milestones: work.filter(isMilestone).length,
      relationships: rels.length, critical: incomplete.filter(a => a.critical).length,
      start: firstStart?.start || prog.projectStart, plannedCompletion, completionDate, terminalFloat,
      completionActivity: completionAct ? ref(completionAct) : null, calendars: prog.calendars
    },
    metrics, dateChecks, indicators: ind,
    criticalPath: path.map(ref),
    comparison, findings, verdict, ce, logicAvailable: !noLogic, source: prog.source,
    documents: { list: docs.list, contractData: docs.contractData, scope: docs.scope, narrative: narr, scopeApplied: project.scope, effectiveDates: project.dates }
  };
}

module.exports = { analyse, findCompletion };
