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
  const plural = (n, w, many) => `${n} ${n === 1 ? w : many || `${w}s`}`;

  const VERDICT = {
    accept: { label: 'Accept', cls: 'v-accept' },
    accept_with_comments: { label: 'Accept with comments', cls: 'v-comments' },
    do_not_accept: { label: 'Do not accept', cls: 'v-reject' }
  };
  const GROUND = {
    not_practicable: 'Plans not practicable',
    missing_required_information: 'Does not show information the contract requires',
    not_realistic: 'Does not represent the plans realistically',
    not_compliant_with_scope: 'Does not comply with the Scope',
    ce_not_based_on_accepted: 'Not based on the Accepted Programme',
    ce_not_shown: 'Compensation event not shown',
    ce_unrelated_changes: 'Changes not caused by the event',
    ce_impact_not_demonstrated: 'Time effect not demonstrated'
  };
  const isCE = r => r.meta?.type === 'ce';
  // Verdict wording: a quotation programme either supports the quotation or a revised quotation is needed.
  const CE_VERDICT = {
    accept: { label: 'Supports the quotation', cls: 'v-accept' },
    accept_with_comments: { label: 'Supports the quotation, with comments', cls: 'v-comments' },
    do_not_accept: { label: 'Instruct a revised quotation', cls: 'v-reject' }
  };
  const verdictOf = r => (isCE(r) ? CE_VERDICT : VERDICT)[r.verdict] || VERDICT.do_not_accept;
  const TYPE = { first: 'First programme', revised: 'Revised programme', ce: 'CE quotation programme' };
  const ceRef = r => r.meta.ceRef || r.analysis.ce?.ref || 'the compensation event';
  const cmpName = c => c?.label || 'the earlier programme';
  const STATUS = {
    ok: ['OK', 'c-ok'], shown: ['Shown', 'c-ok'], partly_shown: ['Partly shown', 'c-warn'], concern: ['Concern', 'c-warn'],
    non_compliant: ['Non-compliant', 'c-bad'], not_shown: ['Not shown', 'c-bad'], not_applicable: ['N/A', 'c-na'], cannot_verify: ['Check', 'c-na']
  };
  const chip = s => { const [l, c] = STATUS[s] || [s, 'c-na']; return `<span class="chip ${c}">${esc(l)}</span>`; };
  const SEV = { critical: ['Critical', 'c-bad'], major: ['Major', 'c-bad'], minor: ['Minor', 'c-warn'], observation: ['Note', 'c-na'] };
  const sev = s => { const [l, c] = SEV[s] || [s, 'c-na']; return `<span class="chip ${c}">${l}</span>`; };

  // Clause 62.2: what the programme submitted with a quotation should show.
  function ceChecklist(r) {
    const a = r.analysis, ce = a.ce || {}, c = a.comparison, items = r.contract.ceItems || [];
    const keyDates = (r.project.dates?.keyDates || []).length;
    const unrelatedN = (ce.otherDurationCount || 0) + (ce.removedCount || 0) + (ce.otherLogicCount || 0) + (ce.actualsChangedCount || 0);
    const acts = (ce.activities || []).slice(0, 4).map(x => `${x.code} ${x.name}`).join('; ');
    const st = {
      '62.2-based': !ce.hasBaseline ? ['cannot_verify', 'No Accepted Programme was compared with, so this cannot be checked.']
        : ce.dataDateChanged ? ['concern', `Compared with ${cmpName(c)}. The data date has changed (${plain(ce.acceptedDataDate)} to ${plain(a.stats.dataDate)}), which suggests it has been updated for progress rather than based on the programme current at the dividing date.`]
        : ['shown', `Compared with ${cmpName(c)}${ce.acceptedDataDate ? ` (data date ${plain(ce.acceptedDataDate)})` : ''}; ${c?.matched || 0} activities matched.`],
      '62.2-alterations': ce.activities?.length ? ['shown', `${plural(ce.activities.length, 'activity')} for the event (${ce.named} referenced to ${ceRef(r)}, ${ce.added} added): ${acts}${ce.activities.length > 4 ? '…' : ''}.`]
        : [ce.hasBaseline ? 'not_shown' : 'cannot_verify', ce.hasBaseline ? 'No activities added or referenced to the event.' : `No activities referenced to ${ceRef(r)} were found.`],
      '62.2-linked': !a.logicAvailable ? ['cannot_verify', 'A PDF does not show logic links, so this cannot be checked.']
        : !ce.activities?.length ? ['not_shown', 'No compensation event activities to check.']
        : ce.unlinked.length ? ['partly_shown', `${ce.unlinked.length} of ${ce.activities.length} event activities are missing a predecessor or successor.`]
        : ['shown', `All event activities are linked.${(ce.driving || []).length || ce.onCriticalPath.length ? ` ${Math.max((ce.driving || []).length, ce.onCriticalPath.length)} drive planned Completion.` : ' None drive planned Completion.'}`],
      '62.2-only': !ce.hasBaseline ? ['cannot_verify', 'No Accepted Programme was compared with.']
        : unrelatedN ? ['non_compliant', [ce.otherDurationCount && `${ce.otherDurationCount} other durations changed`, ce.removedCount && `${ce.removedCount} activities removed`, ce.otherLogicCount && `${ce.otherLogicCount} other logic changes`, ce.actualsChangedCount && `${ce.actualsChangedCount} actual dates changed`].filter(Boolean).join('; ') + '.']
        : ['shown', 'No other changes to durations, logic or actual dates were found.'],
      '62.2-docs': !ce.docs ? ['cannot_verify', 'No CE documents were added to this review.']
        : !ce.docs.items.length ? ['cannot_verify', 'No description of the work was found in the CE documents.']
        : ce.docs.items.every(x => x.shown !== 'no') ? ['shown', ce.docs.items.map(x => `"${x.text}": ${x.activities[0] ? x.activities[0].code : ''}`).slice(0, 3).join('; ') + '.']
        : ['concern', `Not found: ${ce.docs.items.filter(x => x.shown === 'no').map(x => `"${x.text}"`).join('; ')}.`],
      'ce-completion': ce.delay == null ? ['cannot_verify', 'Planned Completion could not be compared.']
        : [ce.quotedDelay != null && Math.abs(ce.quotedDelay - ce.delay) > 1 ? 'concern' : 'shown', `Planned Completion ${ce.delay === 0 ? 'does not move' : `moves ${Math.abs(ce.delay)} days ${ce.delay > 0 ? 'later' : 'earlier'}`} (${plain(c.plannedCompletionWas)} to ${plain(c.plannedCompletionNow)}).${ce.quotedDelay != null ? ` The quotation claims ${ce.quotedDelay} days.` : ''}`],
      'ce-keydates': ce.keyDateMoves?.length ? ['shown', ce.keyDateMoves.slice(0, 4).map(m => `${m.name}: ${m.moved > 0 ? '+' : ''}${m.moved} days`).join('; ') + '.']
        : keyDates ? ['ok', 'No Key Date milestone moves.'] : ['not_applicable', 'No Key Dates in the contract.'],
      'ce-risk': ce.tra ? ['shown', 'A time risk allowance is shown for the event work.'] : ['concern', 'No time risk allowance identified for the event work.']
    };
    return items.map(i => ({ item: i, status: st[i.id]?.[0] || 'cannot_verify', comment: st[i.id]?.[1] || '' }));
  }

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
      '31.2-order': a.logicAvailable === false ? ['partly_shown', `${a.stats.activities} activities with dates. A PDF does not show the logic links, so the sequence and critical path cannot be verified.`]
        : [m('logic').pass && m('criticalPath').pass ? 'shown' : 'partly_shown', `${a.stats.activities} activities and ${a.stats.relationships} relationships. ${m('criticalPath').pass ? 'A continuous critical path runs to planned Completion.' : 'The critical path is broken.'}${m('logic').pass ? '' : ` ${m('logic').detail}`}`],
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
      '32.1-delays': [c && (c.completionMovement > 0 || (c.bei != null && c.bei < 0.95)) ? 'cannot_verify' : c ? 'not_applicable' : 'cannot_verify', c && c.completionMovement > 0 ? `Planned Completion is ${c.completionMovement} days later than in ${cmpName(c)}; check the narrative explains how the delay will be dealt with.` : c && c.bei != null && c.bei < 0.95 ? `Progress is behind ${cmpName(c)}; check the narrative explains the recovery.` : c ? `No delay against ${cmpName(c)} identified.` : 'No earlier programme was compared with.'],
      '32.1-changes': [c ? 'shown' : 'cannot_verify', c ? `Compared with ${cmpName(c)}: ${c.added} activities added, ${c.removed} removed, ${c.logicAdded == null ? 'logic not compared (PDF)' : `${c.logicAdded + c.logicRemoved} logic changes`}, ${c.durationChanges} duration changes, ${c.movedCount} activities with different finish dates.` : 'No earlier programme was compared with.']
    };
    return items.map(i => ({ item: i, status: st[i.id]?.[0] || 'cannot_verify', comment: st[i.id]?.[1] || '' }));
  }

  // The few plain sentences at the top of the report.
  function points(r, reasons) {
    const a = r.analysis, s = a.stats, t = r.contract.terms, c = a.comparison, ce = a.ce, cc = r.contract.clauses.ce || {};
    const out = [];
    const what = r.meta.type === 'revised' ? `Revised ${t.doc}` : isCE(r) ? `${t.doc[0].toUpperCase() + t.doc.slice(1)} for the ${ceRef(r)} quotation` : `First ${t.doc}`;
    out.push(`${what}: ${r.meta.reference || r.programme.name}, ${s.activities} activities${s.dataDate ? `, data date ${plain(s.dataDate)}` : ''}.${a.logicAvailable === false ? ' Read from a PDF, so the logic could not be checked.' : ''}`);
    if (s.plannedCompletion) {
      out.push(`Planned Completion is ${plain(s.plannedCompletion)}${s.terminalFloat == null ? '.' : s.terminalFloat >= 0 ? `, ${plural(s.terminalFloat, 'day')} before the Completion Date (${plain(s.completionDate)}).` : `, ${plural(-s.terminalFloat, 'day')} after the Completion Date (${plain(s.completionDate)}).`}`);
    } else out.push('No planned Completion is shown.');
    if (isCE(r) && ce?.hasBaseline) {
      out.push(`The event adds ${plural(ce.activities.length, 'activity', 'activities')} and moves planned Completion ${ce.delay ? `${plural(Math.abs(ce.delay), 'day')} ${ce.delay > 0 ? 'later' : 'earlier'}` : 'by 0 days'}${ce.quotedDelay != null ? `; the quotation says ${plural(ce.quotedDelay, 'day')}` : ''}.`);
    }
    const pr = isCE(r) && ce?.progress;
    if (pr) {
      out.push(`Site records to the dividing date (${plain(pr.dividingDate)}) move planned Completion ${pr.progressEffect ? `${plural(Math.abs(pr.progressEffect), 'day')} ${pr.progressEffect > 0 ? 'later' : 'earlier'}` : 'by 0 days'} (${plain(pr.completionBefore)} to ${plain(pr.completionAtDividing)}).${pr.eventEffect != null ? ` Measured from there, the event moves it ${plural(Math.abs(pr.eventEffect), 'day')} ${pr.eventEffect >= 0 ? 'later' : 'earlier'}.` : ''}`);
    }
    if (!isCE(r) && c) {
      out.push(`Since ${cmpName(c)}: planned Completion ${c.completionMovement ? `${plural(Math.abs(c.completionMovement), 'day')} ${c.completionMovement > 0 ? 'later' : 'earlier'}` : 'unchanged'}, ${c.added} activities added, ${c.removed} removed.${c.bei != null ? ` ${c.finished} of ${c.plannedToFinish} activities due by now are finished.` : ''}`);
    }
    const counted = a.metrics.filter(m => m.threshold !== 'Informative' && m.pass != null);
    out.push(`${counted.filter(m => m.pass).length} of ${counted.length} schedule checks pass.`);
    return out;
  }
  const firstSentence = s => { const m = String(s || '').match(/^.*?[.!?](?=\s|$)/); return m ? m[0] : String(s || ''); };

  function render(r) {
    const a = r.analysis, t = r.contract.terms, doc = t.doc, s = a.stats;
    const verdict = verdictOf(r);
    const reasons = a.findings.filter(f => f.ground && (f.severity === 'critical' || f.severity === 'major'));
    const comments = a.findings.filter(f => f.severity !== 'observation' && !reasons.includes(f));
    const ce = a.ce, cc = r.contract.clauses.ce || {};
    const H = title => `<h2>${esc(title)}</h2>`;
    const none = () => '';
    const det = (title, body, open = false) => (body ? `<details class="det"${open ? ' open' : ''}><summary>${esc(title)}</summary><div class="det-body">${body}</div></details>` : '');
    const Doc = doc[0].toUpperCase() + doc.slice(1);
    let h = '';

    // 1. What this is.
    h += `<header class="cover">
      <div class="kicker">${r.meta.type === 'revised' ? `Revised ${doc} · clause ${r.contract.clauses.revised}` : isCE(r) ? `Compensation event quotation · clause ${esc(cc.quote || '62.2')}` : `First ${doc} · clause ${r.contract.clauses.first}`}</div>
      <h1>${isCE(r) ? `Quotation ${esc(Doc)} Review` : `${esc(Doc)} Review`}</h1>
      <div class="proj">${esc(r.project.ref ? `${r.project.ref} ` : '')}${esc(r.project.name)}</div>
      <table class="facts">
        <tr><td>Submission</td><td>${esc(r.meta.reference || r.programme.name)}${r.meta.submittedDate ? `, received ${fd(r.meta.submittedDate)}` : ''}</td><td>Contract</td><td>${esc(r.contract.short)}${r.project.mainOption ? ` Option ${esc(r.project.mainOption)}` : ''}</td></tr>
        ${isCE(r) ? `<tr><td>Event</td><td>${esc(ceRef(r))}</td><td>Dividing date</td><td>${fd(ce?.dividingDate)}</td></tr>` : ''}
        ${a.comparison ? `<tr><td>Compared with</td><td colspan="3">${esc(cmpName(a.comparison).replace(/^the /, 'The '))}</td></tr>` : ''}
        <tr><td>Reviewed</td><td>${fd(r.createdAt.slice(0, 10))}</td><td>Reply due</td><td>${r.meta.submittedDate ? fd(addDays(r.meta.submittedDate, 14)) : '–'}</td></tr>
      </table>
    </header>`;

    // 2. The answer, in a few lines.
    h += `<section class="lead"><div class="verdict ${verdict.cls}"><div class="vl">${verdict.label}</div><div class="vh">${esc(headline(r, reasons))}</div></div>
      <ul class="short">${points(r, reasons).map(x => `<li>${esc(x)}</li>`).join('')}</ul></section>`;

    // 3. Why, and what to do.
    if (reasons.length) {
      h += `<section>${H(isCE(r) ? 'Why it does not support the quotation' : `Reasons not to accept (clause ${r.contract.clauses.reply})`)}
        <ol class="reasons">${reasons.map(x => `<li><b>${esc(x.title)}.</b> ${esc(firstSentence(x.detail))}${x.recommendation ? `<div class="todo">To fix: ${esc(x.recommendation)}</div>` : ''}</li>`).join('')}</ol></section>`;
    }
    if (comments.length) {
      const shown = comments.slice(0, 8);
      h += `<section>${H(reasons.length ? 'Also to address' : 'Comments')}
        <ul class="comments">${shown.map(x => `<li><b>${esc(x.title)}.</b> ${esc(x.recommendation || firstSentence(x.detail))}</li>`).join('')}</ul>
        ${comments.length > shown.length ? `<p class="small">${comments.length - shown.length} more in the detail below.</p>` : ''}</section>`;
    }

    // 4. Key numbers.
    const cp = a.metrics.find(m => m.id === 'criticalPath');
    const counted = a.metrics.filter(m => m.threshold !== 'Informative' && m.pass != null);
    const c = a.comparison;
    h += `<section>${H('Key numbers')}<div class="tiles four">
      ${tile('Planned Completion', fd(s.plannedCompletion), s.completionDate ? `Completion Date ${plain(s.completionDate)}` : '')}
      ${tile('Float to Completion', s.terminalFloat == null ? '–' : `${s.terminalFloat} days`, s.terminalFloat < 0 ? 'planned late' : s.terminalFloat == null ? '' : 'ahead of the Completion Date', s.terminalFloat < 0 ? 'bad' : '')}
      ${isCE(r) && ce ? tile('Delay shown', ce.delay == null ? '–' : `${ce.delay} days`, ce.quotedDelay == null ? 'to planned Completion' : `quotation says ${ce.quotedDelay}`, ce.quotedDelay != null && ce.delay != null && Math.abs(ce.quotedDelay - ce.delay) > 1 ? 'bad' : '')
        : c ? tile('Completion moved', c.completionMovement == null ? '–' : `${c.completionMovement > 0 ? '+' : ''}${c.completionMovement} days`, `since ${cmpName(c).replace(/ \(.*$/, '')}`, c.completionMovement > 0 ? 'bad' : '')
        : tile('Critical path', a.logicAvailable === false ? 'Not shown' : cp?.pass ? 'Continuous' : 'Broken', a.logicAvailable === false ? 'PDF has no logic' : `${a.criticalPath.length} activities`, cp?.pass === false ? 'bad' : '')}
      ${tile('Checks passed', `${counted.filter(m => m.pass).length} / ${counted.length}`, 'schedule checks')}
    </div></section>`;

    // 5. The contract checklist.
    const list = isCE(r) ? ceChecklist(r) : checklist(r);
    h += `<section>${H(isCE(r) ? `What clause ${cc.quote || '62.2'} needs` : `What the contract requires (clause ${r.contract.clauses.contents}${r.meta.type === 'revised' ? ` and ${r.contract.clauses.revised}` : ''})`)}
      <table class="rt check"><tbody>${list.map(x => `<tr><td>${esc(x.item.text)}</td><td class="st">${chip(x.status)}</td><td class="small">${esc(x.comment)}</td></tr>`).join('')}</tbody></table>
      <p class="small">Clause wording is paraphrased; check the contract for the exact words.</p></section>`;

    // 6. The reply.
    h += `<section>${H(`Draft response to the ${t.submitter}`)}<div class="response" id="pmResponse">${paras(response(r, reasons))}</div></section>`;

    // 7. Everything else, folded away (opened sections are included when saved as PDF).
    const resChip = m => m.threshold === 'Informative' ? '' : m.pass == null ? '<span class="chip c-na">N/A</span>' : m.pass ? '<span class="chip c-ok">Pass</span>' : '<span class="chip c-bad">Fail</span>';
    const cpl = a.criticalPath || [];
    const lists = a.metrics.filter(m => m.pass === false && m.list.length);
    const notes = [...(r.programme.warnings || []), ...(r.notes || [])];
    let d = '';
    if (isCE(r) && ce) d += det(`The compensation event in the ${doc}`, ceSection(r, none));
    if (c) d += det(`What changed since ${cmpName(c).replace(/ \(.*$/, '')}`, changesSection(r, none));
    d += det('Schedule checks', `<table class="rt"><thead><tr><th style="width:27%">Check</th><th style="width:10%">Result</th><th style="width:13%">Target</th><th style="width:9%"></th><th>Detail</th></tr></thead><tbody>
      ${a.metrics.map(m => `<tr><td><b>${esc(m.label)}</b></td><td>${m.value == null ? '–' : esc(m.value) + esc(m.unit)}</td><td>${esc(m.threshold)}</td><td>${resChip(m)}</td><td>${esc(m.detail)}</td></tr>`).join('')}
      </tbody></table><p class="small">Targets follow common practice (DCMA 14-point). They are indicators, not contract requirements.${a.logicAvailable === false ? ' N/A checks need logic links, which a PDF does not contain.' : ''}</p>`);
    if (cpl.length) d += det(a.logicAvailable === false ? 'Lowest-float activities' : `Critical path (${cpl.length} activities)`, `<table class="rt compact"><thead><tr><th style="width:14%">ID</th><th>Activity</th><th style="width:13%">Start</th><th style="width:13%">Finish</th><th style="width:8%">Float</th></tr></thead><tbody>
      ${(cpl.length > 45 ? [...cpl.slice(0, 25), null, ...cpl.slice(-15)] : cpl).map(x => x ? `<tr><td>${esc(x.code)}</td><td>${esc(x.name)}</td><td>${fd(x.start)}</td><td>${fd(x.finish)}</td><td>${x.tf ?? '–'}</td></tr>` : `<tr><td colspan="5" class="small">… ${cpl.length - 40} more …</td></tr>`).join('')}</tbody></table>`);
    if (a.dateChecks.length) d += det('Contract dates', `<table class="rt"><thead><tr><th style="width:24%">Item</th><th style="width:13%">Contract</th><th style="width:13%">Programme</th><th style="width:12%"></th><th>Assessment</th></tr></thead><tbody>
      ${a.dateChecks.map(x => `<tr><td><b>${esc(x.item)}</b></td><td>${fd(x.contract)}</td><td>${fd(x.programme)}</td><td>${chip(x.status)}</td><td>${esc(x.assessment)}</td></tr>`).join('')}</tbody></table>`);
    d += det('Contract documents used', documentsSection(r, none));
    if (isCE(r)) d += det(`General ${doc} content (clause ${r.contract.clauses.contents})`, `<p class="small">For the next revised ${esc(doc)}; not reasons to reject the quotation.</p><table class="rt check"><tbody>${checklist(r).map(x => `<tr><td>${esc(x.item.text)}</td><td class="st">${chip(x.status)}</td><td class="small">${esc(x.comment)}</td></tr>`).join('')}</tbody></table>`);
    const all = a.findings.filter(f => f.severity !== 'observation');
    if (all.length) d += det(`All findings (${all.length})`, all.map(f => `<div class="finding"><div class="fh">${sev(f.severity)}<b>${esc(f.title)}</b></div><p>${esc(f.detail)}</p>${f.recommendation ? `<p class="rec"><b>Action:</b> ${esc(f.recommendation)}</p>` : ''}${f.activities?.length ? `<p class="small refs">${esc(f.activities.slice(0, 10).map(x => `${x.code} ${x.name}`).join(' · '))}${f.count > 10 ? ` · and ${f.count - 10} more` : ''}</p>` : ''}</div>`).join(''));
    if (lists.length) d += det('Activities flagged by the checks', lists.map(m => `<h3>${esc(m.label)} (${m.count})</h3><table class="rt compact"><thead><tr><th style="width:14%">ID</th><th>Activity</th><th style="width:13%">Start</th><th style="width:13%">Finish</th><th style="width:8%">Float</th></tr></thead><tbody>
      ${m.list.slice(0, 40).map(x => `<tr><td>${esc(x.code)}</td><td>${esc(x.name)}</td><td>${fd(x.start)}</td><td>${fd(x.finish)}</td><td>${x.tf ?? '–'}</td></tr>`).join('')}</tbody></table>${m.count > 40 ? `<p class="small">Showing 40 of ${m.count}.</p>` : ''}`).join(''));
    if (notes.length) d += det('Notes on the files', `<p class="small">${notes.map(esc).join('<br>')}</p>`);
    h += `<section class="detail"><h2>Detail</h2><p class="small no-print">Click a heading to open it. Open sections are included when you save as PDF.</p>${d}</section>`;

    h += `<footer class="foot"><p>Prepared from automated checks of the submitted file${c ? ` and ${esc(cmpName(c))}` : ''}. The ${esc(t.acceptor)} remains responsible for the decision ${isCE(r) ? 'on the quotation' : `to accept or not accept the ${esc(doc)}`}.</p></footer>`;
    return `<article class="paper">${h}</article>`;
  }

  const actTable = (rows, cols) => `<table class="rt compact"><thead><tr><th style="width:14%">ID</th><th>Activity</th>${cols.map(c => `<th style="width:${c[2] || 13}%">${c[0]}</th>`).join('')}</tr></thead><tbody>
    ${rows.map(x => `<tr><td>${esc(x.code)}</td><td>${esc(x.name)}</td>${cols.map(c => `<td${c[3] ? ` class="${c[3](x)}"` : ''}>${c[1](x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const signed = v => `${v > 0 ? '+' : ''}${v}`;
  const more = (shown, total) => (total > shown ? `<p class="small">Showing ${shown} of ${total}.</p>` : '');

  // Clause 62.2: the compensation event as it appears in the programme.
  function ceSection(r, H) {
    const a = r.analysis, ce = a.ce, c = a.comparison, cc = r.contract.clauses.ce || {};
    const mismatch = ce.quotedDelay != null && ce.delay != null && Math.abs(ce.quotedDelay - ce.delay) > 1;
    let h = `<section>${H(`Compensation event ${ceRef(r)}`)}<div class="tiles">
      ${tile('Event activities', ce.activities.length, `${ce.named} referenced · ${ce.added} added`, ce.activities.length ? '' : 'bad')}
      ${tile('Delay shown', ce.delay == null ? '–' : `${signed(ce.delay)} days`, 'change in planned Completion', ce.delay > 0 ? 'bad' : '')}
      ${tile('Delay quoted', ce.quotedDelay == null ? '–' : `${signed(ce.quotedDelay)} days`, mismatch ? 'does not match the programme' : ce.quotedDelay == null ? 'not entered' : 'matches the programme', mismatch ? 'bad' : '')}
      ${tile('Driving Completion', a.logicAvailable === false ? '–' : new Set([...ce.onCriticalPath, ...(ce.driving || [])].map(x => x.code)).size, a.logicAvailable === false ? 'needs logic (PDF)' : 'event activities', a.logicAvailable !== false && ce.delay > 0 && !ce.onCriticalPath.length && !(ce.driving || []).length ? 'bad' : '')}
    </div>
    <p>Under clause ${esc(cc.delay || '63.5')}, the delay to the Completion Date is assessed as the length of time that, due to the compensation event, planned Completion is later than planned Completion on the ${esc(r.contract.terms.accepted)} current at the dividing date. Key Dates are assessed in the same way using the planned dates for meeting their Conditions. ${!ce.hasBaseline ? `With no ${esc(r.contract.terms.accepted)} to compare with, the ${esc(r.contract.terms.acceptor)} may need to assess the event (clause ${esc(cc.assess || '64.1')}).` : ''}</p>`;
    if (ce.progress) {
      const pr = ce.progress;
      h += `<h3>Progress to the dividing date (Supervisor's records)</h3><div class="tiles">
        ${tile('Before the records', fd(pr.completionBefore), 'planned Completion')}
        ${tile('At the dividing date', fd(pr.completionAtDividing), pr.progressEffect == null ? '' : pr.progressEffect === 0 ? 'no change' : `${Math.abs(pr.progressEffect)} days ${pr.progressEffect > 0 ? 'later' : 'earlier'}`, pr.progressEffect > 0 ? 'bad' : '')}
        ${tile('Event effect from there', pr.eventEffect == null ? '–' : `${pr.eventEffect > 0 ? '+' : ''}${pr.eventEffect} days`, 'to planned Completion', '')}
      </div><p class="small">${pr.fromRecords ?? 0} activities were updated from the site records${pr.asPlanned ? `, ${pr.asPlanned} taken as progressed to plan` : ''}. Under clause ${esc(cc.delay || '63.5')} the delay is still measured against the Accepted Programme current at the dividing date; this shows the effect on the programme as actually progressed.</p>`;
    }
    if (ce.docs) {
      const D = ce.docs;
      h += `<h3>CE documents</h3><table class="rt compact"><thead><tr><th>Document</th><th style="width:15%">Type</th><th style="width:13%">Dated</th><th style="width:10%">Ref</th><th style="width:8%">Pages</th></tr></thead><tbody>
        ${D.list.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.kind)}</td><td>${fd(x.date)}</td><td>${esc(x.ref || '')}</td><td>${x.pages}</td></tr>`).join('')}</tbody></table>`;
      if (D.items.length) h += `<h3>Work described in the ${D.instruction ? 'instruction' : 'documents'}</h3><table class="rt compact"><thead><tr><th>Item</th><th style="width:12%"></th><th style="width:38%">Activities</th></tr></thead><tbody>
        ${D.items.map(x => `<tr><td>${esc(x.text)}</td><td>${x.shown === 'event' ? '<span class="chip c-ok">Shown</span>' : x.shown === 'elsewhere' ? '<span class="chip c-warn">Existing only</span>' : '<span class="chip c-bad">Not found</span>'}</td><td class="small">${esc(x.activities.map(a => `${a.code} ${a.name}`).join('; '))}</td></tr>`).join('')}</tbody></table>
        <p class="small">Matched by wording; "Existing only" means the work matches activities already in the Accepted Programme rather than new event activities.</p>`;
    }
    if (ce.activities.length) h += `<h3>Activities for the event</h3>${actTable(ce.activities.slice(0, 40), [['Start', x => fd(x.start)], ['Finish', x => fd(x.finish)], ['Float', x => x.tf ?? '–', 8]])}${more(Math.min(40, ce.activities.length), ce.activities.length)}`;
    if (ce.keyDateMoves?.length) h += `<h3>Key Dates and Sections</h3>${actTable(ce.keyDateMoves, [['Was', x => fd(x.was)], ['Now', x => fd(x.now)], ['Days', x => signed(x.moved), 9, x => (x.moved > 0 ? 'neg' : '')]])}`;
    if (ce.otherDurations?.length) h += `<h3>Other duration changes (not referenced to the event)</h3>${actTable(ce.otherDurations.slice(0, 25), [['Was', x => `${x.was}d`, 10], ['Now', x => `${x.now}d`, 10]])}${more(Math.min(25, ce.otherDurations.length), ce.otherDurationCount)}`;
    if (ce.removed?.length) h += `<h3>Activities removed</h3>${actTable(ce.removed.slice(0, 25), [['Finish', x => fd(x.finish)]])}${more(Math.min(25, ce.removed.length), ce.removedCount)}`;
    return h + '</section>';
  }

  // Everything that changed against the earlier programme.
  function changesSection(r, H) {
    const a = r.analysis, c = a.comparison;
    const noLogic = c.logicAdded == null;
    let h = `<section>${H(`Changes compared with ${cmpName(c)}`)}
      <p class="small">${esc(r.compare?.name || c.acceptedName || '')}${c.acceptedDataDate ? `, data date ${fd(c.acceptedDataDate)}` : ''}. Activities matched by ID (or by name where IDs differ): ${c.matched}.</p>
      <div class="tiles">
      ${tile('Planned Completion', `${fd(c.plannedCompletionWas)} → ${fd(c.plannedCompletionNow)}`, c.completionMovement == null ? '' : c.completionMovement === 0 ? 'no change' : `${Math.abs(c.completionMovement)} days ${c.completionMovement > 0 ? 'later' : 'earlier'}`, c.completionMovement > 0 ? 'bad' : '')}
      ${tile('Activities', `+${c.added} / −${c.removed}`, 'added / removed')}
      ${tile('Logic', noLogic ? '–' : `+${c.logicAdded} / −${c.logicRemoved}`, noLogic ? 'not in a PDF' : 'links added / removed')}
      ${tile('Finish dates moved', c.movedCount, `${c.slippedCount} later · ${c.improvedCount} earlier`)}
      ${tile('Durations changed', c.durationChanges, 'activities')}
      ${tile('Float eroded', c.floatErodedCount ?? 0, 'activities with less float', c.floatErodedCount ? 'bad' : '')}
      ${r.meta.type === 'ce' ? '' : tile('Work done to plan', c.bei ?? '–', c.bei == null ? 'nothing was due' : `${c.finished} of ${c.plannedToFinish} due activities finished`, c.bei != null && c.bei < 0.95 ? 'bad' : '')}
      ${tile('Actual dates changed', c.actualsChangedCount, 'should be 0', c.actualsChangedCount ? 'bad' : '')}
    </div>`;
    if (c.milestoneMoves.length) h += `<h3>Milestones that moved</h3>${actTable(c.milestoneMoves.slice(0, 25), [['Was', x => fd(x.was)], ['Now', x => fd(x.now)], ['Days', x => signed(x.moved), 9, x => (x.moved > 0 ? 'neg' : '')]])}`;
    const acts = c.moves.filter(m => !m.milestone);
    if (acts.length) h += `<h3>Largest changes to finish dates</h3>${actTable(acts.slice(0, 25), [['Was', x => fd(x.was)], ['Now', x => fd(x.now)], ['Days', x => signed(x.moved), 9, x => (x.moved > 0 ? 'neg' : '')]])}${more(Math.min(25, acts.length), c.movedCount - c.milestoneMoves.length)}`;
    if (c.addedList.length) h += `<h3>Activities added (${c.added})</h3>${actTable(c.addedList.slice(0, 30), [['Start', x => fd(x.start)], ['Finish', x => fd(x.finish)]])}${more(Math.min(30, c.addedList.length), c.added)}`;
    if (c.removedList.length) h += `<h3>Activities removed (${c.removed})</h3>${actTable(c.removedList.slice(0, 30), [['Start', x => fd(x.start)], ['Finish', x => fd(x.finish)]])}${more(Math.min(30, c.removedList.length), c.removed)}`;
    if (c.durationList.length) h += `<h3>Duration changes (${c.durationChanges})</h3>${actTable(c.durationList.slice(0, 30), [['Was', x => `${x.was}d`, 10], ['Now', x => `${x.now}d`, 10], ['Change', x => signed(Math.round((x.now - x.was) * 10) / 10), 10]])}${more(Math.min(30, c.durationList.length), c.durationChanges)}`;
    const eroded = (c.floatChanges || []).filter(x => x.now < x.was);
    if (eroded.length) h += `<h3>Float eroded</h3>${actTable(eroded.slice(0, 25), [['Was', x => `${x.was}d`, 10], ['Now', x => `${x.now}d`, 10], ['Change', x => signed(Math.round((x.now - x.was) * 10) / 10), 10, () => 'neg']])}${more(Math.min(25, eroded.length), c.floatErodedCount)}`;
    if (c.actualsChanged.length) h += `<h3>Actual dates changed</h3>${actTable(c.actualsChanged.slice(0, 25), [['Was (start / finish)', x => esc(x.was), 22], ['Now (start / finish)', x => esc(x.now), 22]])}`;
    if (r.meta.type !== 'ce' && c.missedList?.length) h += `<h3>Due by the data date but not finished</h3>${actTable(c.missedList.slice(0, 25), [['Now forecast to finish', x => fd(x.finish), 18]])}`;
    return h + '</section>';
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

  const tile = (k, v, s, cls = '') => `<div class="tile ${cls}"><div class="k">${esc(k)}</div><div class="v">${v}</div><div class="s">${esc(s)}</div></div>`;
  function addDays(d, n) { const x = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) + n * 864e5); return x.toISOString().slice(0, 10); }
  function headline(r, reasons) {
    const t = r.contract.terms;
    if (isCE(r)) {
      if (r.verdict === 'do_not_accept') return `The ${t.doc} does not support the quotation for ${ceRef(r)}: ${plural(reasons.length, 'reason')}.`;
      if (r.verdict === 'accept_with_comments') return `The ${t.doc} supports the time effect in the quotation. There are comments on the ${t.doc}.`;
      return `The ${t.doc} supports the time effect in the quotation.`;
    }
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
    if (isCE(r)) {
      const cc = c.ce || {}, ce = r.analysis.ce || {}, ev = ceRef(r);
      const ceHead = `${r.project.contractor || t.submitter}\n\n${r.project.ref ? `${r.project.ref} ` : ''}${r.project.name}: quotation for ${ev}, ${t.doc} ${ref}`;
      const comments = minors.length ? `\n\nComments on the ${t.doc} (to be addressed in the next revised ${t.doc}):\n\n${minors.map(x => `- ${x.title}: ${x.recommendation}`).join('\n')}` : '';
      if (r.verdict === 'do_not_accept') {
        return `${ceHead}\n\nIn accordance with clause ${cc.reply || '62.3'}, the ${t.acceptor} instructs the ${t.submitter} to submit a revised quotation for ${ev}. As required by clause ${cc.revise || '62.4'}, the reasons are explained below. The ${t.doc} submitted with the quotation${r.meta.submittedDate ? ` (received ${plain(r.meta.submittedDate)})` : ''} does not show the alterations to the ${t.accepted} caused by the compensation event in a way that supports the quotation (clause ${cc.quote || '62.2'}):\n\n${reasons.map((x, i) => `${i + 1}. ${GROUND[x.ground] || 'Reason'}: ${x.title}. ${x.detail}${x.recommendation ? ` ${x.recommendation}` : ''}`).join('\n')}\n\nThe revised quotation should include a ${t.doc} based on the ${t.accepted} current at the dividing date${ce.dividingDate ? ` (${plain(ce.dividingDate)})` : ''}, showing only the alterations caused by the compensation event, with the delay to planned Completion assessed under clause ${cc.delay || '63.5'}.${comments}\n\n${sign}`;
      }
      return `${ceHead}\n\nThe ${t.acceptor} has reviewed the ${t.doc} submitted with the quotation for ${ev}${r.meta.submittedDate ? ` (received ${plain(r.meta.submittedDate)})` : ''}. It shows the alterations to the ${t.accepted} caused by the compensation event, and supports ${ce.delay ? `a change to planned Completion of ${ce.delay} days` : 'no change to planned Completion'} (clause ${cc.delay || '63.5'}). This review covers the ${t.doc} only; the reply to the quotation under clause ${cc.reply || '62.3'} also takes account of the assessment of the Prices.${comments}\n\n${sign}`;
    }
    if (r.verdict === 'do_not_accept') {
      return `${head}\n\nIn accordance with clause ${c.reply}, the ${t.acceptor} does not accept the ${t.doc}${when}, for the following reasons:\n\n${reasons.map((x, i) => `${i + 1}. ${GROUND[x.ground]}: ${x.title}. ${x.detail}${x.recommendation ? ` ${x.recommendation}` : ''}`).join('\n')}${minors.length ? `\n\nThe following should also be addressed in the revised ${t.doc}:\n\n${minors.map(x => `- ${x.title}: ${x.recommendation}`).join('\n')}` : ''}\n\nPlease submit a revised ${t.doc} for acceptance which addresses these points within the period required by the contract.\n\n${sign}`;
    }
    return `${head}\n\nIn accordance with clause ${c.reply}, the ${t.acceptor} accepts the ${t.doc}${when}.${minors.length ? `\n\nPlease address the following in the next revised ${t.doc}:\n\n${minors.map(x => `- ${x.title}: ${x.recommendation}`).join('\n')}` : ''}\n\n${sign}`;
  }

  g.Report = { render, VERDICT, verdictLabel: r => verdictOf(r).label, TYPE, fd, esc };
})(window);
