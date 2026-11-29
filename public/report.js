// Renders a programme review as a printable report (white A4 paper). Everything is generated offline
// from the automatic checks.
(function (g) {
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const iso = d => `${+d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
  // Escape, and show ISO dates inside text as "8 Dec 2025".
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
    .replace(/\b(\d{4}-\d{2}-\d{2})\b/g, m => iso(m));
  const fd = d => { if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return d ? esc(d) : '–'; return iso(d); };
  const plain = d => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? iso(d) : d || '–');
  const paras = s => esc(s || '').split(/\n\s*\n/).map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  const VERDICT = {
    accept: { label: 'Accept', cls: 'v-accept' },
    accept_with_comments: { label: 'Accept with comments', cls: 'v-comments' },
    do_not_accept: { label: 'Do not accept', cls: 'v-reject' }
  };
  const GROUND = {
    not_practicable: 'Plans not practicable',
    missing_required_information: 'Does not show information the contract requires',
    not_realistic: 'Does not represent the plans realistically',
    not_compliant_with_scope: 'Does not comply with the Scope'
  };
  const STATUS = {
    ok: ['OK', 'c-ok'], shown: ['Shown', 'c-ok'], partly_shown: ['Partly shown', 'c-warn'], concern: ['Concern', 'c-warn'],
    non_compliant: ['Non-compliant', 'c-bad'], not_shown: ['Not shown', 'c-bad'], not_applicable: ['N/A', 'c-na'], cannot_verify: ['Check', 'c-na']
  };
  const chip = s => { const [l, c] = STATUS[s] || [s, 'c-na']; return `<span class="chip ${c}">${esc(l)}</span>`; };
  const SEV = { critical: ['Critical', 'c-bad'], major: ['Major', 'c-bad'], minor: ['Minor', 'c-warn'], observation: ['Note', 'c-na'] };
  const sev = s => { const [l, c] = SEV[s] || [s, 'c-na']; return `<span class="chip ${c}">${l}</span>`; };

  function checklist(r) {
    const a = r.analysis, ind = a.indicators, items = [...r.contract.items, ...(r.meta.type === 'revised' ? r.contract.revisedItems : [])];
    const bad = a.dateChecks.filter(c => c.status === 'not_shown' || c.status === 'non_compliant');
    const ex = k => ind[k]?.examples?.slice(0, 3).map(x => `${x.code} ${x.name}`).join('; ') || '';
    const m = id => a.metrics.find(x => x.id === id);
    const scope = r.project.scope || {};
    const scopeSet = scope.format || scope.resourced || scope.narrative || scope.maxDuration;
    const scopeBad = a.findings.filter(f => f.category === 'scope_compliance');
    const c = a.comparison;
    const st = {
      '31.2-dates': [bad.length ? 'partly_shown' : 'shown', bad.length ? `Missing or not in line with the Contract Data: ${bad.map(b => b.item).join(', ')}.` : 'The contract dates entered for the project are shown.'],
      '31.2-planned': [a.stats.completionActivity ? 'shown' : 'not_shown', a.stats.completionActivity ? `${a.stats.completionActivity.code} ${a.stats.completionActivity.name}, ${plain(a.stats.plannedCompletion)}.` : 'No planned Completion milestone.'],
      '31.2-order': [m('logic').pass && m('criticalPath').pass ? 'shown' : 'partly_shown', `${a.stats.activities} activities and ${a.stats.relationships} relationships. ${m('criticalPath').pass ? 'A continuous critical path runs to planned Completion.' : 'The critical path is broken.'}${m('logic').pass ? '' : ` ${m('logic').detail}`}`],
      '31.2-others': [ind.others.count ? 'shown' : 'not_shown', ind.others.count ? `${plural(ind.others.count, 'activity')}, for example ${ex('others')}.` : 'No Client, Others or third-party activities found.'],
      '31.2-conditions': [ind.keyDates.count ? 'shown' : (r.project.dates?.keyDates || []).length ? 'not_shown' : 'not_applicable', ind.keyDates.count ? ex('keyDates') : (r.project.dates?.keyDates || []).length ? 'Key Dates are in the Contract Data but no Key Date milestones were found.' : 'No Key Dates in the Contract Data.'],
      '31.2-float': [ind.floatValues.present ? 'shown' : 'not_shown', ind.floatValues.present ? 'Total float is calculated for every incomplete activity.' : 'No float values in the file.'],
      '31.2-tra': [ind.tra.count ? 'shown' : 'not_shown', ind.tra.count ? ex('tra') : 'No time risk allowance identified.'],
      '31.2-hs': [ind.hs.count ? 'shown' : 'not_shown', ind.hs.count ? `${plural(ind.hs.count, 'activity')}, for example ${ex('hs')}.` : 'No health and safety activities found.'],
      '31.2-procedures': [ind.acceptance.count || ind.submission.count ? 'shown' : 'not_shown', `${plural(ind.submission.count, 'submission activity')} and ${plural(ind.acceptance.count, 'acceptance or approval activity')}.`],
      '31.2-needs': [ind.access.count && ind.others.count ? 'partly_shown' : 'not_shown', `${plural(ind.access.count, 'access-related activity')} and ${plural(ind.others.count, 'Client or Others activity')}. Confirm the dates for information, acceptances and things to be provided are shown.`],
      '31.2-method': [ind.resources.count || r.meta.narrative ? (ind.resources.count && r.meta.narrative ? 'shown' : 'partly_shown') : 'not_shown', `${ind.resources.count} of ${ind.resources.of} incomplete activities are resourced; ${r.meta.narrative ? 'a narrative or method statement was submitted' : 'no narrative or method statement was submitted'}.`],
      '31.2-scope': [!scopeSet ? 'cannot_verify' : scopeBad.length ? 'not_shown' : 'shown', !scopeSet ? (a.documents?.scope ? `The Scope was read but no specific format, resourcing or duration requirement was identified; see the Scope passages in "Contract documents".` : 'No Scope programme requirements are set and no Scope was provided.') : scopeBad.length ? scopeBad.map(f => f.title).join('; ') + '.' : `Meets the Scope requirements${a.documents?.scope ? ' read from the Scope document' : ' set for this project'}.`],
      '32.1-progress': [ind.actuals.count ? 'shown' : 'not_shown', `${plural(ind.actuals.count, 'activity')} with actual dates; data date ${plain(a.stats.dataDate)}.`],
      '32.1-ces': ['cannot_verify', r.meta.implementedCEs ? `Check these implemented compensation events are shown: ${r.meta.implementedCEs}` : 'No implemented compensation events were listed for this submission.'],
      '32.1-delays': [c && (c.completionMovement > 0 || (c.bei != null && c.bei < 0.95)) ? 'cannot_verify' : 'not_applicable', c && c.completionMovement > 0 ? `Planned Completion is ${c.completionMovement} days later than in the Accepted Programme; check the narrative explains how the delay will be dealt with.` : c && c.bei != null && c.bei < 0.95 ? 'Progress is behind the Accepted Programme; check the narrative explains the recovery.' : 'No delay against the Accepted Programme identified.'],
      '32.1-changes': [c ? 'shown' : 'cannot_verify', c ? `${c.added} activities added, ${c.removed} removed, ${c.logicAdded + c.logicRemoved} logic changes, ${c.durationChanges} duration changes.` : 'No Accepted Programme on file to compare with.']
    };
    return items.map(i => ({ item: i, status: st[i.id]?.[0] || 'cannot_verify', comment: st[i.id]?.[1] || '' }));
  }

  function summary(r, reasons) {
    const a = r.analysis, s = a.stats, t = r.contract.terms, c = a.comparison;
    const out = [];
    out.push(`${r.project.contractor || `The ${t.submitter}`} submitted ${r.meta.reference || r.programme.name}${r.meta.revision ? ` revision ${r.meta.revision}` : ''}${r.meta.submittedDate ? ` on ${plain(r.meta.submittedDate)}` : ''} as ${r.meta.type === 'revised' ? `a revised ${t.doc} under clause ${r.contract.clauses.revised}` : `the first ${t.doc} for acceptance under clause ${r.contract.clauses.first}`}. It contains ${s.activities} activities and ${s.relationships} relationships${s.dataDate ? `, with a data date of ${plain(s.dataDate)}` : ''}.`);
    let p2 = s.plannedCompletion ? `Planned Completion is ${plain(s.plannedCompletion)}` : 'No planned Completion is shown';
    if (s.terminalFloat != null) p2 += s.terminalFloat >= 0 ? `, ${s.terminalFloat} days before the Completion Date of ${plain(s.completionDate)}.` : `, ${-s.terminalFloat} days after the Completion Date of ${plain(s.completionDate)}.`;
    else p2 += '.';
    const cp = a.metrics.find(m => m.id === 'criticalPath');
    p2 += cp.pass ? ` A continuous critical path of ${a.criticalPath.length} activities runs to planned Completion.` : ' No continuous critical path to Completion could be traced.';
    out.push(p2);
    if (c) out.push(`Compared with the ${t.accepted} (${r.accepted?.name || c.acceptedName}), planned Completion has ${c.completionMovement ? `moved ${Math.abs(c.completionMovement)} days ${c.completionMovement > 0 ? 'later' : 'earlier'}` : 'not moved'}; ${c.added} activities were added, ${c.removed} removed and ${c.logicAdded + c.logicRemoved} links changed.${c.bei != null ? ` ${c.finished} of the ${c.plannedToFinish} activities due by the data date have finished.` : ''}`);
    const failed = a.metrics.filter(m => m.threshold !== 'Informative' && !m.pass);
    const counted = a.metrics.filter(m => m.threshold !== 'Informative');
    out.push(`${counted.length - failed.length} of the ${counted.length} schedule checks pass${failed.length ? `; ${failed.map(m => m.label.toLowerCase()).join(', ')} ${failed.length === 1 ? 'does' : 'do'} not` : ''}.`);
    if (reasons.length) {
      const groups = [...new Set(reasons.map(x => GROUND[x.ground]))];
      out.push(`There ${reasons.length === 1 ? 'is one reason' : `are ${reasons.length} reasons`} under clause ${r.contract.clauses.reply} for not accepting the ${t.doc} (${groups.join('; ').toLowerCase()}). The most significant ${reasons.length === 1 ? 'is' : 'are'}: ${reasons.slice(0, 3).map(x => x.title.toLowerCase()).join('; ')}.`);
    } else {
      const minors = a.findings.filter(f => f.severity === 'minor').length;
      out.push(`No grounds for non-acceptance under clause ${r.contract.clauses.reply} were found${minors ? `, but there are ${plural(minors, 'comment')} for the ${t.submitter} to address in the next revision` : ''}.`);
    }
    return out.join('\n\n');
  }

  function render(r) {
    const a = r.analysis, t = r.contract.terms, doc = t.doc, s = a.stats;
    const verdict = VERDICT[r.verdict] || VERDICT.do_not_accept;
    const reasons = a.findings.filter(f => f.ground && (f.severity === 'critical' || f.severity === 'major'));
    let n = 0;
    const H = title => `<h2><span class="num">${++n}</span>${esc(title)}</h2>`;
    let h = '';

    h += `<header class="cover">
      <div class="kicker">${r.meta.type === 'revised' ? `Revised ${doc} · clause ${r.contract.clauses.revised}` : `First ${doc} · clause ${r.contract.clauses.first}`}</div>
      <h1>${esc(doc[0].toUpperCase() + doc.slice(1))} Acceptance Review</h1>
      <div class="proj">${esc(r.project.ref ? `${r.project.ref} ` : '')}${esc(r.project.name)}</div>
      <table class="facts">
        <tr><td>Client</td><td>${esc(r.project.client || '–')}</td><td>Contract</td><td>${esc(r.contract.short)}${r.project.mainOption ? ` Option ${esc(r.project.mainOption)}` : ''}</td></tr>
        <tr><td>${esc(t.submitter)}</td><td>${esc(r.project.contractor || '–')}</td><td>${esc(t.acceptor)}</td><td>${esc(r.project.acceptorName || '–')}</td></tr>
        <tr><td>Submission</td><td>${esc(r.meta.reference || r.programme.name)}${r.meta.revision ? ` rev ${esc(r.meta.revision)}` : ''}</td><td>Submitted</td><td>${fd(r.meta.submittedDate)}</td></tr>
        <tr><td>File</td><td>${esc(r.programme.name)}</td><td>Data date</td><td>${fd(r.programme.dataDate)}</td></tr>
        <tr><td>Reviewed</td><td>${fd(r.createdAt.slice(0, 10))}</td><td>Reply due</td><td>${r.meta.submittedDate ? fd(addDays(r.meta.submittedDate, 14)) : '–'}</td></tr>
      </table>
    </header>`;

    h += `<section>${H('Recommendation')}
      <div class="verdict ${verdict.cls}"><div class="vl">${verdict.label}</div><div class="vh">${esc(headline(r, reasons))}</div></div>
      ${paras(summary(r, reasons))}
      ${reasons.length ? `<h3>Reasons for not accepting (clause ${esc(r.contract.clauses.reply)})</h3>
        <table class="rt"><thead><tr><th style="width:26%">Ground</th><th>Reason</th></tr></thead><tbody>
        ${reasons.map(x => `<tr><td><b>${esc(GROUND[x.ground])}</b></td><td><b>${esc(x.title)}</b><br>${esc(x.detail)}</td></tr>`).join('')}
        </tbody></table>` : ''}
    </section>`;

    h += `<section>${H('At a glance')}<div class="tiles">
      ${tile('Planned Completion', fd(s.plannedCompletion), s.completionActivity ? s.completionActivity.code : '')}
      ${tile('Completion Date', fd(s.completionDate), r.project.dates?.currentCompletionDate ? 'current' : 'Contract Data')}
      ${tile('Terminal float', s.terminalFloat == null ? '–' : `${s.terminalFloat} days`, s.terminalFloat < 0 ? 'planned late' : '', s.terminalFloat < 0 ? 'bad' : '')}
      ${tile('Activities', s.activities, `${s.complete} complete · ${s.inProgress} in progress`)}
      ${tile('Relationships', s.relationships, '')}
      ${tile('Critical activities', s.critical, 'float of zero or less')}
    </div></section>`;

    if (a.dateChecks.length) {
      h += `<section>${H('Contract dates')}<table class="rt"><thead><tr><th style="width:24%">Item</th><th style="width:13%">Contract</th><th style="width:13%">Programme</th><th style="width:12%"></th><th>Assessment</th></tr></thead><tbody>
        ${a.dateChecks.map(d => `<tr><td><b>${esc(d.item)}</b></td><td>${fd(d.contract)}</td><td>${fd(d.programme)}</td><td>${chip(d.status)}</td><td>${esc(d.assessment)}</td></tr>`).join('')}</tbody></table></section>`;
    }

    h += documentsSection(r, H);

    h += `<section>${H(`What the contract requires the ${doc} to show`)}
      <table class="rt"><thead><tr><th style="width:38%">Requirement (clause ${r.contract.clauses.contents}${r.meta.type === 'revised' ? ` and ${r.contract.clauses.revised}` : ''})</th><th style="width:12%"></th><th>Comment</th></tr></thead><tbody>
      ${checklist(r).map(c => `<tr><td>${esc(c.item.text)}</td><td>${chip(c.status)}</td><td>${esc(c.comment)}</td></tr>`).join('')}
      </tbody></table><p class="small">Clause content is paraphrased; refer to the contract for the exact wording. "Check" items need a manual check.</p></section>`;

    h += `<section>${H('Schedule checks')}<table class="rt"><thead><tr><th style="width:27%">Check</th><th style="width:10%">Result</th><th style="width:13%">Target</th><th style="width:9%"></th><th>Detail</th></tr></thead><tbody>
      ${a.metrics.map(m => `<tr><td><b>${esc(m.label)}</b></td><td>${m.value == null ? '–' : esc(m.value) + esc(m.unit)}</td><td>${esc(m.threshold)}</td><td>${m.threshold === 'Informative' ? '' : m.pass ? '<span class="chip c-ok">Pass</span>' : '<span class="chip c-bad">Fail</span>'}</td><td>${esc(m.detail)}</td></tr>`).join('')}
      </tbody></table><p class="small">Targets follow common practice (DCMA 14-point assessment). They are indicators, not contract requirements.</p></section>`;

    const cp = a.criticalPath || [];
    if (cp.length) {
      h += `<section>${H('Critical path')}<p>${cp.length} activities lie on the driving path to planned Completion, traced back through the lowest-float predecessors.</p>
        <table class="rt compact"><thead><tr><th style="width:14%">ID</th><th>Activity</th><th style="width:13%">Start</th><th style="width:13%">Finish</th><th style="width:8%">Float</th></tr></thead><tbody>
        ${(cp.length > 45 ? [...cp.slice(0, 25), null, ...cp.slice(-15)] : cp).map(x => x ? `<tr><td>${esc(x.code)}</td><td>${esc(x.name)}</td><td>${fd(x.start)}</td><td>${fd(x.finish)}</td><td>${x.tf ?? '–'}</td></tr>` : `<tr><td colspan="5" class="small">… ${cp.length - 40} further activities …</td></tr>`).join('')}
        </tbody></table></section>`;
    }

    const c = a.comparison;
    if (c) {
      h += `<section>${H(`Changes since the ${t.accepted}`)}<div class="tiles">
        ${tile('Planned Completion', `${fd(c.plannedCompletionWas)} → ${fd(c.plannedCompletionNow)}`, c.completionMovement == null ? '' : c.completionMovement === 0 ? 'no change' : `${Math.abs(c.completionMovement)} days ${c.completionMovement > 0 ? 'later' : 'earlier'}`, c.completionMovement > 0 ? 'bad' : '')}
        ${tile('Activities', `+${c.added} / −${c.removed}`, 'added / removed')}
        ${tile('Logic', `+${c.logicAdded} / −${c.logicRemoved}`, 'links added / removed')}
        ${tile('Durations changed', c.durationChanges, 'activities')}
        ${tile('Work done to plan', c.bei ?? '–', `${c.finished} of ${c.plannedToFinish} due activities finished`, c.bei != null && c.bei < 0.95 ? 'bad' : '')}
        ${tile('Actual dates changed', c.actualsChangedCount, 'should be 0', c.actualsChangedCount ? 'bad' : '')}
      </div>
      ${c.milestoneMoves.length ? `<table class="rt compact"><thead><tr><th style="width:14%">ID</th><th>Milestone</th><th style="width:14%">Was</th><th style="width:14%">Now</th><th style="width:9%">Days</th></tr></thead><tbody>
        ${c.milestoneMoves.slice(0, 20).map(x => `<tr><td>${esc(x.code)}</td><td>${esc(x.name)}</td><td>${fd(x.was)}</td><td>${fd(x.now)}</td><td class="${x.moved > 0 ? 'neg' : ''}">${x.moved > 0 ? '+' : ''}${x.moved}</td></tr>`).join('')}</tbody></table>` : ''}</section>`;
    }

    const findings = a.findings.filter(f => f.severity !== 'observation');
    if (findings.length) {
      h += `<section>${H('Findings')}${findings.map(f => `<div class="finding"><div class="fh">${sev(f.severity)}<b>${esc(f.title)}</b></div>
        <p>${esc(f.detail)}</p>${f.recommendation ? `<p class="rec"><b>Action:</b> ${esc(f.recommendation)}</p>` : ''}
        ${f.activities?.length ? `<p class="small refs">${esc(f.activities.slice(0, 10).map(x => `${x.code} ${x.name}`).join(' · '))}${f.count > 10 ? ` · and ${f.count - 10} more` : ''}</p>` : ''}</div>`).join('')}</section>`;
    }

    const actions = actionsList(a);
    if (actions.length) h += `<section>${H('Required before resubmission')}<ol class="actions">${actions.map(x => `<li>${esc(x)}</li>`).join('')}</ol></section>`;

    h += `<section>${H(`Draft response to the ${t.submitter}`)}<div class="response" id="pmResponse">${paras(response(r, reasons))}</div></section>`;

    const lists = a.metrics.filter(m => !m.pass && m.list.length);
    if (lists.length) {
      h += `<section class="appendix"><h2>Appendix: activities flagged by the checks</h2>${lists.map(m => `<h3>${esc(m.label)} (${m.count})</h3>
        <table class="rt compact"><thead><tr><th style="width:14%">ID</th><th>Activity</th><th style="width:13%">Start</th><th style="width:13%">Finish</th><th style="width:8%">Float</th></tr></thead><tbody>
        ${m.list.slice(0, 40).map(x => `<tr><td>${esc(x.code)}</td><td>${esc(x.name)}</td><td>${fd(x.start)}</td><td>${fd(x.finish)}</td><td>${x.tf ?? '–'}</td></tr>`).join('')}
        </tbody></table>${m.count > 40 ? `<p class="small">Showing 40 of ${m.count}.</p>` : ''}`).join('')}</section>`;
    }

    const notes = [...(r.programme.warnings || []), ...(r.notes || [])];
    h += `<footer class="foot">${notes.length ? `<p>${notes.map(esc).join('<br>')}</p>` : ''}
      <p>Prepared from automated checks of the submitted file${r.accepted ? ` and comparison with the ${esc(t.accepted)} (${esc(r.accepted.name)})` : ''}. The ${esc(t.acceptor)} remains responsible for the decision to accept or not accept the ${esc(doc)}. Contract clauses are paraphrased.</p></footer>`;
    return `<article class="paper">${h}</article>`;
  }

  // What the contract documents contributed to the review.
  function documentsSection(r, H) {
    const D = r.analysis.documents;
    if (!D || !D.list?.length) {
      return `<section>${H('Contract documents')}<p>No contract documents were provided, so the Contract Data and Scope could not be checked. Add them on the Project tab for a fuller review.</p></section>`;
    }
    let h = `<section>${H('Contract documents')}
      <table class="rt compact"><thead><tr><th style="width:22%">Document</th><th>File</th><th style="width:12%">Pages</th></tr></thead><tbody>
      ${D.list.map(d => `<tr><td><b>${esc(d.label)}</b></td><td>${esc(d.name)}</td><td>${d.pages || '–'}</td></tr>`).join('')}</tbody></table>`;
    const cd = D.contractData;
    if (cd?.compare?.length) {
      const ST = { used: ['Used', 'c-ok'], ok: ['Matches', 'c-ok'], differs: ['Differs', 'c-warn'], info: ['Noted', 'c-na'] };
      h += `<h3>From the Contract Data</h3><table class="rt"><thead><tr><th style="width:26%">Item</th><th>Contract Data</th><th style="width:16%">Project information</th><th style="width:11%"></th></tr></thead><tbody>
        ${cd.compare.map(c => `<tr><td><b>${esc(c.item)}</b>${c.evidence ? `<div class="small">"${esc(c.evidence)}"</div>` : ''}</td><td>${typeof c.contractData === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.contractData) ? fd(c.contractData) : esc(c.contractData)}</td><td>${c.project == null ? '–' : fd(c.project)}</td><td><span class="chip ${(ST[c.status] || ST.info)[1]}">${(ST[c.status] || ST.info)[0]}</span></td></tr>`).join('')}
        </tbody></table><p class="small">"Used" means the project information was blank, so the Contract Data value was used in this review.</p>`;
    } else if (D.list.some(d => d.label === 'Contract Data')) {
      h += '<p class="small">The standard Contract Data wording could not be found in the Contract Data provided; the dates entered on the project were used.</p>';
    }
    const sc = D.scope;
    if (sc) {
      const applied = D.scopeApplied || {};
      const req = [
        applied.format && `${applied.format === 'xer' ? 'Primavera P6 (.xer)' : 'Microsoft Project'} format`,
        applied.resourced && 'a resource-loaded programme',
        applied.narrative && 'a narrative with each submission',
        applied.maxDuration && `activities no longer than ${applied.maxDuration} days`
      ].filter(Boolean);
      h += `<h3>Programme requirements in the Scope</h3>
        <p>${req.length ? `Checked in this review: ${req.join(', ')}.` : 'No specific format, resourcing, narrative or duration requirement was identified automatically.'} ${sc.total} passage${sc.total === 1 ? '' : 's'} about the programme were found${sc.excerpts.length < sc.total ? `; the ${sc.excerpts.length} most relevant are listed` : ''}. Check them against the submission.</p>
        ${sc.excerpts.length ? `<table class="rt compact"><thead><tr><th style="width:9%">Page</th><th>Scope says</th></tr></thead><tbody>
        ${sc.excerpts.map(e => `<tr><td>${e.page}</td><td>${esc(e.text)}</td></tr>`).join('')}</tbody></table>` : ''}`;
    }
    const n = D.narrative;
    if (n) {
      const T = [['tra', 'Time risk allowances'], ['float', 'Float'], ['criticalPath', 'Critical path'], ['method', 'Method and sequence'], ['resources', 'Resources and Plant'], ['others', 'Client and Others'], ['hs', 'Health and safety'], ['delays', 'Delays and recovery'], ['ces', 'Compensation events'], ['defects', 'Defects']];
      h += `<h3>What the narrative covers</h3><table class="rt compact"><thead><tr><th style="width:24%">Topic</th><th style="width:11%"></th><th>Where it is mentioned</th></tr></thead><tbody>
        ${T.map(([k, l]) => `<tr><td>${l}</td><td>${n[k] ? '<span class="chip c-ok">Covered</span>' : '<span class="chip c-warn">Not found</span>'}</td><td class="small">${n[k] ? `…${esc(n[k])}…` : ''}</td></tr>`).join('')}</tbody></table>`;
    }
    return h + '</section>';
  }

  function actionsList(a) {
    const seen = new Set(), out = [];
    for (const f of a.findings) {
      if (!f.recommendation || f.severity === 'observation' || seen.has(f.recommendation)) continue;
      seen.add(f.recommendation);
      out.push(f.recommendation);
    }
    return out;
  }
  const tile = (k, v, s, cls = '') => `<div class="tile ${cls}"><div class="k">${esc(k)}</div><div class="v">${v}</div><div class="s">${esc(s)}</div></div>`;
  function addDays(d, n) { const x = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) + n * 864e5); return x.toISOString().slice(0, 10); }
  function headline(r, reasons) {
    const t = r.contract.terms;
    if (r.verdict === 'do_not_accept') return `The ${t.doc} should not be accepted: ${plural(reasons.length, 'reason')} under clause ${r.contract.clauses.reply}.`;
    if (r.verdict === 'accept_with_comments') return `The ${t.doc} can be accepted. There are comments for the ${t.submitter} to address in the next revision.`;
    return `The ${t.doc} can be accepted. No issues were found.`;
  }
  function response(r, reasons) {
    const t = r.contract.terms, c = r.contract.clauses;
    const ref = `${r.meta.reference || r.programme.name}${r.meta.revision ? ` revision ${r.meta.revision}` : ''}`;
    const when = r.meta.submittedDate ? ` submitted on ${plain(r.meta.submittedDate)}` : '';
    const minors = r.analysis.findings.filter(f => f.severity === 'minor' && f.recommendation);
    const sign = `Regards,\n${r.project.acceptorName || t.acceptor}\n${t.acceptor}`;
    const head = `${r.project.contractor || t.submitter}\n\n${r.project.ref ? `${r.project.ref} ` : ''}${r.project.name}: ${t.doc} ${ref}`;
    if (r.verdict === 'do_not_accept') {
      return `${head}\n\nIn accordance with clause ${c.reply}, the ${t.acceptor} does not accept the ${t.doc}${when}, for the following reasons:\n\n${reasons.map((x, i) => `${i + 1}. ${GROUND[x.ground]}: ${x.title}. ${x.detail}${x.recommendation ? ` ${x.recommendation}` : ''}`).join('\n')}${minors.length ? `\n\nThe following should also be addressed in the revised ${t.doc}:\n\n${minors.map(x => `- ${x.title}: ${x.recommendation}`).join('\n')}` : ''}\n\nPlease submit a revised ${t.doc} for acceptance which addresses these points within the period required by the contract.\n\n${sign}`;
    }
    return `${head}\n\nIn accordance with clause ${c.reply}, the ${t.acceptor} accepts the ${t.doc}${when}.${minors.length ? `\n\nPlease address the following in the next revised ${t.doc}:\n\n${minors.map(x => `- ${x.title}: ${x.recommendation}`).join('\n')}` : ''}\n\n${sign}`;
  }

  g.Report = { render, VERDICT, fd, esc };
})(window);
