'use strict';
// Automatic checks on a normalised programme: schedule quality (DCMA-style metrics), contract dates,
// clause 31.2 content indicators, critical path, and comparison with the Accepted Programme.
const { daysBetween, round1, pct } = require('./util');
const { prepare } = require('./documents');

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

  // Planned Completion: a Completion milestone (excluding sectional), else the latest finish.
  const lastFinish = work.reduce((m, a) => (a.finish && (!m || a.finish > m.finish) ? a : m), null);
  const hasPred = a => !!prog.relationships.find(r => r.succ === a.key);
  const complCands = work.filter(a => isMilestone(a) && PATTERNS.completion.test(a.name) && !/section|key date|kd\d|phase|stage|partial|substantial|site works|construction complete|by others/i.test(a.name));
  // Prefer an explicit "planned Completion" milestone, then any logic-driven Completion milestone, then any.
  const complMs = complCands.find(a => /planned completion/i.test(a.name) && hasPred(a))
    || complCands.filter(hasPred).sort((a, b) => (b.finish || '').localeCompare(a.finish || ''))[0]
    || complCands.sort((a, b) => (b.finish || '').localeCompare(a.finish || ''))[0] || null;
  // A milestone stating the contractual Completion Date (often unlinked, with a constraint).
  const contractComplMs = complCands.find(a => a !== complMs && /contract|completion date/i.test(a.name)) || null;
  const completionAct = complMs || lastFinish;
  const plannedCompletion = completionAct?.finish || prog.projectFinish || null;

  const metrics = [];
  const M = (id, label, value, threshold, pass, detail, list = [], unit = '') => metrics.push({ id, label, value, threshold, pass, detail, unit, list: list.slice(0, 60).map(ref), count: list.length });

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
  const cpStart = path[0];
  const cpOk = path.length >= 3 && cpStart && (cpStart.status === 'in_progress' || !dd || daysBetween(dd, cpStart.start) <= 20 || isMilestone(cpStart) && !predsOf[cpStart.key]);
  const cpBreak = !cpOk && cpStart ? cpStart : null;
  M('criticalPath', 'Continuous critical path', path.length, 'Continuous to Completion', cpOk,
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

  // 7. Comparison with the Accepted Programme
  let comparison = null;
  if (accepted) {
    const accActs = accepted.activities.filter(a => a.type !== 'wbs_summary' && a.type !== 'loe');
    const accBy = Object.fromEntries(accActs.map(a => [a.code, a]));
    const curBy = Object.fromEntries(work.map(a => [a.code, a]));
    const added = work.filter(a => !accBy[a.code]);
    const removed = accActs.filter(a => !curBy[a.code]);
    const durChanged = work.filter(a => accBy[a.code] && a.durationDays != null && accBy[a.code].durationDays != null && Math.abs(a.durationDays - accBy[a.code].durationDays) >= 1)
      .map(a => ({ ...ref(a), was: accBy[a.code].durationDays, now: a.durationDays }));
    const actualsChanged = work.filter(a => accBy[a.code] && ((accBy[a.code].actualStart && a.actualStart !== accBy[a.code].actualStart) || (accBy[a.code].actualFinish && a.actualFinish !== accBy[a.code].actualFinish)))
      .map(a => ({ ...ref(a), was: `${accBy[a.code].actualStart || '-'} / ${accBy[a.code].actualFinish || '-'}`, now: `${a.actualStart || '-'} / ${a.actualFinish || '-'}` }));
    const accKey = Object.fromEntries(accActs.map(a => [a.key, a.code]));
    const relSet = rs => new Set(rs.map(r => `${r.predCode}>${r.succCode}:${r.type}:${r.lagDays}`));
    const accRels = relSet(accepted.relationships.filter(r => accKey[r.pred] && accKey[r.succ]).map(r => ({ ...r, predCode: accKey[r.pred], succCode: accKey[r.succ] })));
    const curRels = relSet(rels.map(r => ({ ...r, predCode: byKey[r.pred].code, succCode: byKey[r.succ].code })));
    const relAdded = [...curRels].filter(x => !accRels.has(x)).length;
    const relRemoved = [...accRels].filter(x => !curRels.has(x)).length;
    const msMoves = work.filter(a => isMilestone(a) && accBy[a.code] && a.finish && accBy[a.code].finish && a.finish !== accBy[a.code].finish)
      .map(a => ({ ...ref(a), was: accBy[a.code].finish, now: a.finish, moved: daysBetween(accBy[a.code].finish, a.finish) }))
      .sort((a, b) => Math.abs(b.moved) - Math.abs(a.moved));
    const accCompl = (complMs && accBy[complMs.code]?.finish) || accepted.activities.reduce((m, a) => (a.finish && a.finish > m ? a.finish : m), '');
    const due = dd ? accActs.filter(a => a.finish && a.finish <= dd) : [];
    const doneOfDue = due.filter(a => curBy[a.code]?.status === 'complete').length;
    const bei = due.length ? round1(doneOfDue / due.length * 100) / 100 : null;
    const missed = due.filter(a => curBy[a.code] && curBy[a.code].status !== 'complete');
    comparison = {
      acceptedName: accepted.name, acceptedDataDate: accepted.dataDate,
      plannedCompletionWas: accCompl || null, plannedCompletionNow: plannedCompletion,
      completionMovement: accCompl && plannedCompletion ? daysBetween(accCompl, plannedCompletion) : null,
      added: added.length, removed: removed.length, addedList: added.slice(0, 40).map(ref), removedList: removed.slice(0, 40).map(ref),
      durationChanges: durChanged.length, durationList: durChanged.slice(0, 40),
      logicAdded: relAdded, logicRemoved: relRemoved,
      milestoneMoves: msMoves.slice(0, 30),
      actualsChanged: actualsChanged.slice(0, 40), actualsChangedCount: actualsChanged.length,
      bei, plannedToFinish: due.length, finished: doneOfDue, missedList: missed.slice(0, 40).map(a => ref(curBy[a.code]))
    };
    M('bei', 'Baseline execution index', bei, '≥ 0.95', bei == null || bei >= 0.95,
      bei == null ? 'No activities in the Accepted Programme were due by the data date.' : `${doneOfDue} of ${due.length} activities due to finish by the data date (per the Accepted Programme) have finished.`, missed.map(a => curBy[a.code]));
  }

  // 8. Findings from the automatic checks
  const findings = [];
  const F = (severity, category, title, detail, ground, list = [], recommendation = '') => findings.push({ severity, category, title, detail, ground, recommendation, activities: list.slice(0, 25).map(ref), count: list.length });
  const mt = id => metrics.find(m => m.id === id);
  const narr = docs.narrative; // what a submitted narrative covers (text excerpts), if one was uploaded
  const narrative = !!(meta.narrative || meta.hasNarrative || narr);
  if (!mt('criticalPath').pass) F('critical', 'logic', 'No continuous critical path to Completion', mt('criticalPath').detail + ' The programme cannot be relied on to show how delay to any activity affects Completion.', 'not_realistic', mt('criticalPath').list.map(x => work.find(a => a.code === x.code)).filter(Boolean),
    'Link the logic so that a continuous driving path runs from the data date to planned Completion, and remove any constraint that breaks it.');
  if (!mt('logic').pass) F('major', 'logic', 'Activities without logic', mt('logic').detail + ' Open-ended activities make the dates unreliable.', 'not_practicable', openEnds,
    'Give every activity at least one predecessor and one successor (other than the first and last activities).');
  if (leads.length) F('major', 'logic', 'Negative lags (leads) used', mt('leads').detail + ' Leads hide the true sequence of work.', 'not_realistic', leads.map(r => byKey[r.succ]),
    'Replace leads with start-to-start relationships or split the activities so the overlap is shown explicitly.');
  if (!mt('hardConstraints').pass) F('major', 'logic', 'Excessive hard constraints', mt('hardConstraints').detail, 'not_realistic', hard,
    'Remove hard constraints and drive the dates with logic; keep only contractually fixed dates, each justified in the narrative.');
  else if (hard.length) F('minor', 'logic', 'Hard constraints used', mt('hardConstraints').detail + ' Each should be justified.', null, hard,
    'Explain each constraint in the narrative or replace it with logic.');
  if (negFloat.length) F('major', 'dates', 'Negative float', mt('negativeFloat').detail, 'not_practicable', negFloat,
    'Resolve the negative float: show how the work will be re-sequenced or recovered, or notify the cause if it is a compensation event.');
  if (!mt('highFloat').pass) F('minor', 'logic', 'High float', mt('highFloat').detail, null, highFloat,
    'Check the logic of the high-float activities; most will need further successors.');
  if (!mt('highDuration').pass) F('minor', 'presentation', 'Long activity durations', mt('highDuration').detail, null, highDur,
    'Break long activities into shorter operations so that progress can be measured.');
  if (invalid.length) F('major', 'progress_and_change', 'Invalid dates against the data date', mt('invalidDates').detail, 'not_realistic', invalid,
    'Reschedule from the data date so that no actual dates are in the future and no remaining work is in the past.');
  if (oos.length) F('minor', 'progress_and_change', 'Out-of-sequence progress', mt('outOfSequence').detail, null, oos.map(r => byKey[r.succ]),
    'Correct the logic to reflect how the work is actually being carried out.');
  if (sf.length) F('minor', 'logic', 'Start-to-finish relationships', mt('sf').detail, null, sf.map(r => byKey[r.succ]),
    'Replace start-to-finish links with conventional logic.');
  if (!mt('lags').pass) F('minor', 'logic', 'Heavy use of lags', mt('lags').detail, null, lags.map(r => byKey[r.succ]),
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
  if (dd && meta.submittedDate && daysBetween(dd, meta.submittedDate) > 31) F('minor', 'progress_and_change', 'Data date is out of date', `The data date (${dd}) is ${daysBetween(dd, meta.submittedDate)} days before submission.`, null, [],
    'Update the programme to a current data date before submission.');
  if (comparison?.actualsChangedCount) F('major', 'progress_and_change', 'Actual dates changed since the Accepted Programme', `${comparison.actualsChangedCount} activities have different actual dates from the Accepted Programme. Actual dates should not change once recorded.`, 'not_realistic', [],
    'Restore the actual dates recorded in the Accepted Programme, or explain each change.');
  if (comparison?.bei != null && comparison.bei < 0.95) F('minor', 'progress_and_change', 'Progress behind the Accepted Programme', mt('bei').detail, null, [],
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
    comparison, findings, verdict,
    documents: { list: docs.list, contractData: docs.contractData, scope: docs.scope, narrative: narr, scopeApplied: project.scope, effectiveDates: project.dates }
  };
}

module.exports = { analyse };
