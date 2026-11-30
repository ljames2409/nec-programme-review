// Builds the client cost report as print-ready HTML (A4 portrait pages, CE register in landscape).
// The section list and the summary table change with the NEC main Option.
(function (g) {
  const U = g.U, NEC = g.NEC;
  const { esc, fmt } = U;

  // ---------- cashflow chart (inline SVG, prints crisply) ----------
  function niceStep(max) {
    const raw = max / 8;
    const pow = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    const n = raw / pow;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
  }
  function chart(rows, labels, opts = {}) {
    const W = opts.w || 1000, H = opts.h || 430;
    const series = opts.series || [
      { key: 'budgetCum', label: labels.budget, cls: 'c-budget', area: true },
      { key: 'forecastCum', label: labels.forecast, cls: 'c-forecast' },
      { key: 'actualCum', label: labels.actual, cls: 'c-actual' }
    ];
    // Legend rows (wrapped to the chart's width).
    const legend = [];
    { let x = 0, row = 0; for (const se of series) { const w = 46 + se.label.length * 7.2; if (x && x + w > W - 120) { row++; x = 0; } legend.push({ se, x, row }); x += w; } }
    const legendRows = Math.max(1, ...legend.map(l => l.row + 1));
    const vals = rows.flatMap(r => series.map(s => r[s.key]).filter(v => v != null));
    const max = Math.max(1, ...vals);
    const step = niceStep(max);
    const top = Math.ceil(max / step) * step;
    // Room on the left for the longest axis figure and the axis title beside it.
    const m = { l: Math.max(92, 36 + Math.round(top).toLocaleString('en-GB').length * 7), r: 18, t: 26 + legendRows * 20, b: 64 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const n = rows.length;
    const x = i => m.l + (n <= 1 ? iw / 2 : (i * iw) / (n - 1));
    const y = v => m.t + ih - (v / top) * ih;
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Cumulative cashflow">`;
    for (let v = 0; v <= top + 1e-6; v += step) {
      s += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`;
      s += `<text class="ax" x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${v ? Math.round(v).toLocaleString('en-GB') : '-'}</text>`;
    }
    rows.forEach((r, i) => {
      s += `<text class="ax" transform="translate(${x(i) + 4},${H - m.b + 10}) rotate(-90)" text-anchor="end">${esc(fmt.mon(r.month))}</text>`;
    });
    s += `<text class="ax-title" transform="translate(16,${m.t + ih / 2}) rotate(-90)" text-anchor="middle">Cumulative Amount (£)</text>`;
    for (const se of series) {
      const pts = rows.map((r, i) => (r[se.key] == null ? null : [x(i), y(r[se.key])])).filter(Boolean);
      if (!pts.length) continue;
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
      if (se.area) s += `<path class="${se.cls}-area" d="${d}L${pts[pts.length - 1][0].toFixed(1)},${y(0)}L${pts[0][0].toFixed(1)},${y(0)}Z"/>`;
      else s += `<path class="${se.cls}" d="${d}" fill="none"/>`;
    }
    // legend
    for (const { se, x, row } of legend) {
      const lx = m.l + 10 + x, ly = row * 20;
      s += se.area
        ? `<rect class="${se.cls}-area" x="${lx}" y="${12 + ly}" width="26" height="12"/>`
        : `<line class="${se.cls}" x1="${lx}" x2="${lx + 26}" y1="${18 + ly}" y2="${18 + ly}"/>`;
      s += `<text class="lg" x="${lx + 32}" y="${22 + ly}">${esc(se.label)}</text>`;
    }
    return s + '</svg>';
  }

  // ---------- helpers ----------
  const money = (n, ctx, o = {}) => fmt.money(n, { dp: ctx.S.pence ? 2 : 0, ...o });
  const mcell = (n, ctx, cls = '') => `<td class="num ${cls} ${n < -0.004 ? 'neg' : ''}" data-n="${typeof n === 'number' && isFinite(n) ? n : ''}">${money(n, ctx)}</td>`;
  const pg = ctx => `data-pg data-fmt="${ctx.S.pence ? 2 : 0}"`;
  const lines = s => esc(s || '').split('\n').map(l => `<p>${l || '&nbsp;'}</p>`).join('');
  const refCE = (ctx, ref) => U.fmtRef(ref, 'CE', ctx.p.refStyle?.ce);
  const refEW = (ctx, ref) => U.fmtRef(ref, 'EW', ctx.p.refStyle?.ew);

  function header(ctx) {
    const p = ctx.p;
    const title = p.reportTitle || (p.ref ? `${p.ref} ${p.name}` : p.name);
    return `<header class="rh"><div>${esc(p.client)}</div><div>${esc(title)}</div><div>Cost Report No ${esc(ctx.report.no)}</div><div>${fmt.dMed(ctx.report.date)}</div></header>`;
  }

  function summaryTable(ctx) {
    const { t, pt, p } = ctx;
    const fam = t.family;
    const ch = k => (pt ? (t[k] ?? 0) - (pt[k] ?? 0) : null);
    const rows = [];
    const H = label => rows.push({ head: label });
    const R = (label, k, bud, opts = {}) => rows.push({ label, cur: t[k], chg: opts.noChange ? undefined : ch(k), bud, vr: bud === undefined ? undefined : opts.varOverride ?? (bud == null ? t[k] : t[k] - bud), ...opts });

    if (fam === 'priced' || fam === 'target') {
      H(fam === 'target' ? 'Target' : 'Tendered Total');
      R('Tendered total of the Prices', 'tendered', t.budget);
      if (ctx.opt.remeasure && (t.remeasure || pt?.remeasure)) R('Remeasurement adjustment', 'remeasure', null);
      if (fam === 'priced') H('Change Control');
      R('Compensation Events', 'ce', null);
      R('Anticipated Compensation Events', 'ac', null);
      R(fam === 'target' ? 'Anticipated Total of The Prices (Target)' : 'Anticipated total of The Prices', 'prices', t.budget, { total: true });
      if (fam === 'target') {
        R('Defined Cost Forecast', 'dcf', t.dcfBudget, { total: true });
        rows.push({ label: '% of Target', text: fmt.pct(t.pctTarget), textChg: pt ? fmt.pct((t.pctTarget ?? 0) - (pt.pctTarget ?? 0)) : '-', indent: true });
        R('Difference (Target less Defined Cost Forecast)', 'difference', undefined, { indent: true });
        R("Client's Share", 'clientShare', undefined, { indent: true });
        R("Contractor's Share", 'contractorShare', undefined, { indent: true });
        R('Client Construction Liability', 'liability', undefined, { total: true, boxed: true });
      }
    } else {
      H('Budget');
      R('Tendered total of the Prices', 'tendered', t.budget);
      R('Compensation Events', 'ce', null);
      R('Anticipated Compensation Events', 'ac', null);
      R('Revised Budget', 'revisedBudget', undefined, { total: true });
      H('Forecast');
      R(fam === 'management' ? 'Subcontract packages and Defined Cost' : 'Forecast Defined Cost', 'dcForecast', undefined);
      R(`Fee (${t.feePct}%)`, 'fee', undefined);
      R('Forecast total of the Prices', 'forecastTotal', t.revisedBudget, { total: true, boxed: true });
    }
    if (t.pcEnabled) {
      H('Project Fees');
      for (const f of p.projectCosts.fees || []) {
        const prevF = ctx.prev?.snapshot?.data?.projectCosts?.fees?.find(x => x.id === f.id);
        rows.push({ label: f.description, cur: f.amount || 0, chg: ctx.prev ? (f.amount || 0) - (prevF?.amount || 0) : null, indent: true });
      }
      R('Total Fees', 'fees', undefined, { total: true });
      R('Sub-Total Project Cost', 'subtotal', undefined, { total: true });
      R('Risk Allowance', 'risk', undefined, { total: true });
      R('Grand Total Project Cost', 'grand', undefined, { total: true, grand: true });
    }

    const body = rows.map(r => {
      if (r.head) return `<tr class="sub"><td><u><b>${esc(r.head)}</b></u></td><td></td><td class="chg"></td><td class="pab"></td><td class="pab"></td></tr>`;
      const cls = [r.total ? 'tot' : '', r.grand ? 'grand' : '', r.boxed ? 'boxed' : '', r.indent ? 'ind' : ''].join(' ');
      const cur = r.text != null ? `<td class="num">${r.text}</td>` : mcell(r.cur, ctx);
      const chg = r.text != null ? `<td class="num chg">${r.textChg}</td>` : r.chg === undefined ? '<td class="chg"></td>' : mcell(r.chg, ctx, 'chg');
      const bud = r.bud === undefined ? '<td class="pab"></td>' : mcell(r.bud, ctx, 'pab');
      const vr = r.vr === undefined ? '<td class="pab"></td>' : mcell(r.vr, ctx, 'pab');
      return `<tr class="${cls}"><td>${esc(r.label)}</td>${cur}${chg}${bud}${vr}</tr>`;
    }).join('');

    return `<table class="summary">
      <colgroup><col style="width:38%"><col style="width:15.5%"><col style="width:15.5%"><col style="width:15.5%"><col style="width:15.5%"></colgroup>
      <thead><tr class="pabh"><th colspan="3" class="none"></th><th colspan="2">Performance Against Budget</th></tr>
      <tr><th>Description</th><th class="num">Current Forecast<br>(£)</th><th class="num">Change this Report<br>(£)</th><th class="num">Budget<br>(£)</th><th class="num">Budget Variance<br>(£)</th></tr></thead>
      <tbody>${body}</tbody></table>`;
  }

  function execSummary(ctx, T) {
    const { t, S } = ctx;
    let h = '';
    h += `<h3>${t.family === 'target' ? 'Current Construction Financial Position' : 'Current Position'}</h3>${lines(T('position'))}`;
    if (S.ceQuotePosition && t.ceImplQuote) {
      h += `<h3>Implemented CE Quotation Position</h3><table class="kv">
        <tr><td>Contractor submitted quotation</td><td class="num">${fmt.money(t.ceImplQuote, { dp: 2, pound: true, minus: true })}</td></tr>
        <tr><td>Implemented CE value</td><td class="num">${fmt.money(t.ceImplemented, { dp: 2, pound: true, minus: true })}</td></tr>
        <tr class="${t.ceImplSaving >= 0 ? 'good' : 'bad'}"><td><b>CE saving</b></td><td class="num"><b>${fmt.money(t.ceImplSaving, { dp: 2, pound: true, minus: true, zero: '£0.00' })}</b></td></tr>
        <tr class="${t.ceImplSaving >= 0 ? 'good' : 'bad'}"><td><b>CE saving %</b></td><td class="num"><b>${fmt.pct(t.ceImplSavingPct)}</b></td></tr></table>`;
    }
    h += `<h3>Movement Since Last Report</h3>${lines(T('movement'))}`;
    if (S.execEw) h += `<h3>Early warnings notified in the period</h3>${lines(T('ew'))}`;
    if (S.execTime) h += `<h3>Time</h3>${lines(T('time'))}`;
    if (S.execPayment) h += `<h3>Payment</h3>${lines(T('payment'))}`;
    if (S.execCashflow) h += `<h3>Cashflow</h3>${lines(T('cashflow'))}`;
    if (S.execExclusions) h += `<h3>Exclusions</h3>${lines(T('exclusions'))}`;
    if (T('ceNote')) h += `<h3>Notes</h3>${lines(T('ceNote'))}`;
    return `<div class="exec">${h}</div>${summaryTable(ctx)}`;
  }

  function overview(ctx, T) {
    const { p, t, prog, pay, st, S, opt } = ctx;
    const gp = p.programme || {};
    // A value with no note runs on into the note column, as in the issued reports.
    const row = (a, b, note = '') => (note ? `<tr><td>${a}</td><td>${b}</td><td class="note">${note}</td></tr>` : `<tr><td>${a}</td><td colspan="2">${b}</td></tr>`);
    const L = n => fmt.money(n, { pound: true, zero: '£ 0' }).replace('£', '£ ');
    let h = `<div class="box"><div class="bar">Project details</div><table class="ov">
      ${row('Client', esc(p.clientContact || p.client))}
      ${row(`${esc(p.edition)} Project Manager`, esc(p.pm))}
      ${row('Contractor', esc(p.contractor))}
      ${row('Form of Contract', esc(`${p.edition} ${opt.title}`))}
      ${row('Tendered total of the Prices', L(t.tendered))}`;
    if (t.family === 'priced') h += row('Anticipated total of the Prices', L(t.prices));
    if (t.family === 'target') h += row('Anticipated Total of The Prices (Target)', L(t.target)) + row('Defined Cost Forecast', L(t.dcf)) + row('Client Construction Liability', L(t.liability));
    if (t.family === 'cost' || t.family === 'management') h += row('Revised Budget', L(t.revisedBudget)) + row('Forecast total of the Prices', L(t.forecastTotal));
    if (t.pcEnabled) h += row('Grand Total Project Cost', L(t.grand));
    h += '</table>';

    if (S.overviewEw) {
      h += `<div class="bar">Early warnings</div><table class="ov">
        <tr><td></td><td><b><u>Early warnings</u></b></td><td></td></tr>
        ${row('Total EW notified to date', `${st.ewTotal} Nr`)}
        ${row('EW notified since last report', `${st.ewPeriod} Nr`)}
        ${row('Open EW', `${st.ewOpen} Nr`)}
        ${row('Total EW mitigated', `${st.ewClosed} Nr`)}
        <tr class="gap"><td colspan="3"></td></tr><tr><td></td><td colspan="2"><b><u>Mitigation</u></b>${lines(T('ewMitigation'))}</td></tr></table>`;
    }

    h += `<div class="bar">Time</div><table class="ov">
      ${row('Starting Date', fmt.dLong(gp.startDate))}
      ${gp.accessDate ? row('Access Date', fmt.dLong(gp.accessDate)) : ''}
      ${row('Completion Date (at tender)', fmt.dLong(gp.tenderCompletion))}
      ${row('Programme Duration', fmt.wks(prog.duration), prog.base ? `From the ${gp.measureFrom === 'access' ? 'Access' : 'Starting'} Date.` : '')}
      ${row("<i>Contractor's</i> planned Completion", fmt.dLong(gp.plannedCompletion), esc(gp.plannedNote))}
      ${row('Movement to Completion Date', prog.movementDays == null ? '-' : `${prog.movementDays} Days`)}
      ${row('Current Completion Date', fmt.dLong(gp.completionDate))}
      ${gp.anticipatedCompletion ? row('Anticipated Completion Date', fmt.dLong(gp.anticipatedCompletion), esc(gp.anticipatedNote)) : ''}
      ${row('Revised Programme Duration', fmt.wks(prog.revised), 'Based on planned Completion.')}
      ${row('Outturn Programme from Completion Date %', prog.outturnPct == null ? '-' : Math.round(prog.outturnPct * 100) + '%')}
      ${prog.delayDamages ? row('Potential delay damages (X7)', L(prog.delayDamages), `${prog.lateDays} days late on planned Completion.`) : ''}
      <tr class="gap"><td colspan="3"></td></tr>
      ${row('This Report', fmt.dLong(ctx.asAt))}
      ${row('Programme Weeks Completed', fmt.wks(prog.weeksDone, 1))}
      ${row('Percentage of Programme Complete', prog.pctDone == null ? '-' : Math.round(prog.pctDone * 100) + '%', 'Based on planned Completion.')}
    </table>`;

    const pwdd = t.family === 'priced' ? 'Gross Valuation to date' : 'Price for Work Done to Date';
    const x16 = p.secondary?.x16;
    h += `<div class="bar">Payment</div><table class="ov">
      ${row('Previous Valuation Number', pay.last ? esc(String(pay.last.no).padStart(2, '0')) : '-')}
      ${row('Previous Valuation Dated', fmt.dLong(pay.last?.certifiedDate || pay.last?.assessmentDate), pay.last && !pay.last.certifiedDate ? 'Assessment date.' : '')}
      <tr class="gap"><td colspan="3"></td></tr>
      ${row(pwdd, pay.last ? L(pay.gross) : '-')}
      ${row('Retention', pay.last ? L(pay.retention || 0) : '-', x16 ? `Retention (X16) at ${p.secondary.retentionPct ?? '-'}%.` : pay.retention ? '' : 'No retention applied.')}
      ${row('Nett Valuation to date', pay.last ? L(pay.net) : '-')}
      <tr class="gap"><td colspan="3"></td></tr>
      ${row('Next Assessment Date', fmt.dLong(pay.next))}
      ${row('Next Payment Certificate Due', fmt.dLong(pay.certDue))}
    </table>`;

    h += `<div class="bar">Compensation events</div><table class="ov">
      <tr><td></td><td><b><u>Compensation events</u></b></td><td class="v"><b><u>Value (£)</u></b></td></tr>
      <tr><td>Total number of CE's</td><td>${st.ceTotal} Nr</td><td>${L(t.ce)}</td></tr>
      ${row('Notified since previous report', `${st.cePeriod} Nr`)}
      <tr><td>Implemented CE's to date</td><td>${st.ceImpl} Nr</td><td>${L(t.ceImplemented)}</td></tr>
      ${row("Implemented CE's since previous report", `${st.ceImplPeriod} Nr`)}
    </table></div>`;
    // Same column widths in every block.
    return h.replace(/<table class="ov">/g, '<table class="ov"><colgroup><col style="width:38%"><col style="width:31%"><col style="width:31%"></colgroup>');
  }

  function movementSection(ctx) {
    const m = ctx.moves;
    if (!m) return '<p class="muted">No previous report has been issued, so there is no movement to show. Issue this report to make it the baseline for the next one.</p>';
    let body = '';
    let group = null;
    for (const r of m.rows) {
      if (r.group !== group) { group = r.group; body += `<tr class="sub"><td></td><td><b>${esc(group)}</b></td><td></td><td></td></tr>`; }
      const note = ctx.report.notes?.[r.key] || r.reason;
      body += `<tr><td>${esc(r.ref)}</td><td>${esc(r.description)}</td>${mcell(r.change, ctx)}<td>${esc(note)}</td></tr>`;
    }
    if (!m.rows.length) body = '<tr><td></td><td class="muted">No changes in the period.</td><td></td><td></td></tr>';
    return `<table class="grid" ${pg(ctx)}><colgroup><col style="width:9%"><col style="width:45%"><col style="width:14%"><col style="width:32%"></colgroup>
      <thead><tr><th>Ref</th><th>Description</th><th class="num">Change this Report<br>(£)</th><th>Reason for change</th></tr></thead>
      <tbody>${body}</tbody>
      <tfoot><tr><td></td><td class="r"><b>Total Changes in the Period (£)</b></td>${mcell(m.total, ctx, 'b')}<td></td></tr></tfoot></table>`;
  }

  function acTable(ctx) {
    const { v, t } = ctx;
    const body = v.ac.map(a => `<tr><td>${esc(a.ref)}</td><td>${esc(a.description)}</td>${mcell(a.quotation, ctx)}${mcell(a.status === 'Rejected' ? null : a.forecast, ctx)}${mcell(a.quotation == null || a.status === 'Rejected' ? null : (a.forecast || 0) - a.quotation, ctx)}<td class="c">${esc(a.status || 'To agree')}</td></tr>`).join('');
    const tq = t.acQuoteAgreed + t.acQuoteToAgree;
    return `<table class="grid" ${pg(ctx)}><colgroup><col style="width:9%"><col style="width:39%"><col style="width:13%"><col style="width:13%"><col style="width:13%"><col style="width:13%"></colgroup>
      <thead><tr><th>Ref</th><th>Description</th><th class="num">Contractor's Quotation<br>(£)</th><th class="num">Current Cost Forecast<br>(£)</th><th class="num">Variance<br>(£)</th><th class="c">Cost Status</th></tr></thead>
      <tbody>${body}</tbody>
      <tfoot>
        <tr><td colspan="2" class="r">Total Agreed (£)</td>${mcell(t.acQuoteAgreed, ctx)}${mcell(t.acAgreed, ctx)}${mcell(t.acAgreed - t.acQuoteAgreed, ctx)}<td></td></tr>
        <tr><td colspan="2" class="r">Total to Agree (£)</td>${mcell(t.acQuoteToAgree, ctx)}${mcell(t.acToAgree, ctx)}${mcell(t.acToAgree - t.acQuoteToAgree, ctx)}<td></td></tr>
        <tr class="tot"><td colspan="2" class="r"><b>To Cost Report Summary (£)</b></td>${mcell(tq, ctx)}${mcell(t.ac, ctx)}${mcell(t.ac - tq, ctx)}<td></td></tr>
        <tr><td colspan="2" class="r">Total Rejected or Withdrawn (£)</td>${mcell(t.acRejected, ctx)}<td></td><td></td><td></td></tr>
      </tfoot></table>`;
  }

  function costLinesTable(ctx) {
    const { p, t } = ctx;
    const body = (p.costLines || []).map(l => `<tr><td>${esc(l.ref)}</td><td>${esc(l.description)}</td>${mcell(l.budget, ctx)}${mcell(l.committed, ctx)}${mcell(l.forecast, ctx)}${mcell((l.forecast || 0) - (l.budget || 0), ctx)}</tr>`).join('');
    return `<table class="grid" ${pg(ctx)}><colgroup><col style="width:9%"><col style="width:39%"><col style="width:13%"><col style="width:13%"><col style="width:13%"><col style="width:13%"></colgroup>
      <thead><tr><th>Ref</th><th>${t.family === 'management' ? 'Subcontract package' : 'Cost element'}</th><th class="num">Budget<br>(£)</th><th class="num">${t.family === 'management' ? 'Let / committed' : 'Committed'}<br>(£)</th><th class="num">Forecast Defined Cost<br>(£)</th><th class="num">Variance<br>(£)</th></tr></thead>
      <tbody>${body}</tbody>
      <tfoot>
        <tr><td colspan="2" class="r">Total Defined Cost</td>${mcell(t.dcLinesBudget, ctx)}<td></td>${mcell(t.dcForecast, ctx)}${mcell(t.dcForecast - t.dcLinesBudget, ctx)}</tr>
        <tr><td colspan="2" class="r">Fee (${t.feePct}%)</td><td></td><td></td>${mcell(t.fee, ctx)}<td></td></tr>
        <tr class="tot"><td colspan="2" class="r"><b>Forecast total of the Prices (£)</b></td><td></td><td></td>${mcell(t.forecastTotal, ctx)}<td></td></tr>
      </tfoot></table>`;
  }

  function cashflowLabels(ctx) {
    const fam = ctx.t.family;
    return { budget: 'Budget Forecast', forecast: fam === 'priced' ? 'Final Account Forecast' : fam === 'target' ? 'Defined Cost Forecast' : 'Forecast of the Prices', actual: 'Actual Payments' };
  }

  function cashflowPages(ctx) {
    const rows = NEC.cashflow(ctx.p, ctx.asAt);
    if (!rows.length) return [{ title: 'Cashflow Forecast', body: '<p class="muted">No cashflow has been entered yet.</p>' }];
    const split = ctx.p.cashflow?.split === 'yearly' || (ctx.p.cashflow?.split !== 'single' && rows.length > 30);
    const chunks = [];
    if (split) for (let i = 0; i < rows.length; i += 12) chunks.push(rows.slice(i, i + 12));
    else chunks.push(rows);
    const lb = cashflowLabels(ctx);
    ctx = Object.assign({}, ctx, { S: Object.assign({}, ctx.S, { pence: false }) }); // cashflow always in whole pounds
    const schemes = NEC.schemesOf(ctx.p);
    if (schemes.length) return schemePages(ctx, chunks, split, lb, schemes);
    return chunks.map((chunk, ci) => {
      let b = 0, f = 0;
      const startA = ci > 0 && split ? (chunks[ci - 1].slice().reverse().find(r => r.actualCum != null)?.actualCum ?? null) : 0;
      const enriched = chunk.map(r => {
        b += r.budget || 0;
        f += r.forecast || 0;
        const aCum = r.actualCum == null ? null : r.actualCum - (startA || 0);
        return { ...r, budgetCum: b, forecastCum: r.forecast == null && f === 0 ? null : f, actualCumY: aCum };
      });
      const lastA = enriched.slice().reverse().find(r => r.actualCumY != null);
      const body = enriched.map(r => `<tr><td class="c">${String(r.no).padStart(2, '0')}</td><td class="c">${fmt.mon(r.month)}</td><td class="c">${fmt.mon(r.payMonth)}</td>
        ${mcell(r.budget, ctx)}${mcell(r.budgetCum, ctx)}${mcell(r.forecast, ctx)}${mcell(r.forecastCum, ctx)}
        ${r.actual == null ? '<td></td><td></td>' : mcell(r.actual, ctx) + mcell(r.actualCumY, ctx)}</tr>`).join('');
      const table = `<table class="grid cf"><thead>
        <tr><th rowspan="2" class="c">Valuation Number</th><th rowspan="2" class="c">Due Date</th><th rowspan="2" class="c">Payment Date</th><th colspan="2" class="c">${lb.budget}</th><th colspan="2" class="c">${lb.forecast}</th><th colspan="2" class="c">${lb.actual}</th></tr>
        <tr><th class="num">Monthly</th><th class="num">Cumulative</th><th class="num">Monthly</th><th class="num">Cumulative</th><th class="num">Monthly</th><th class="num">Cumulative</th></tr></thead>
        <tbody>${body}</tbody>
        <tfoot><tr class="tot"><td><b>Total</b></td><td></td><td></td>${mcell(b, ctx, 'b')}<td></td>${mcell(f, ctx, 'b')}<td></td>${mcell(lastA?.actualCumY ?? null, ctx, 'b')}<td></td></tr></tfoot></table>`;
      const chartRows = enriched.map(r => ({ month: r.month, budgetCum: r.budgetCum, forecastCum: r.forecastCum, actualCum: r.actualCumY }));
      const disclaimer = '<div class="disc"><b>This cashflow is for indicative purposes only</b><br>The anticipated total of the Prices will be subject to change throughout the project<br>Programme timescales may be subject to change</div>';
      return {
        title: split ? `Cashflow Forecast - Construction Year ${ci + 1}` : 'Cashflow Forecast',
        body: table + `<div class="chartwrap">${chart(chartRows, lb)}<div class="ax-x">Valuation Due Date</div></div>` + disclaimer
      };
    });
  }

  // The cashflow split by scheme, as the issued reports show it: Budget | forecast and actual for the main scheme |
  // forecast and actual for each further scheme. The main scheme is the total less the others.
  function schemePages(ctx, chunks, split, lb, schemes) {
    const [main, ...extra] = schemes;
    const disclaimer = '<div class="disc"><b>This cashflow is for indicative purposes only</b><br>The anticipated total of the Prices will be subject to change throughout the project<br>Programme timescales may be subject to change</div>';
    let aStart = 0;
    const sStart = Object.fromEntries(extra.map(x => [x, 0]));
    return chunks.map((chunk, ci) => {
      let b = 0, fm = 0, am = 0;
      const fs = Object.fromEntries(extra.map(x => [x, 0])), as = Object.fromEntries(extra.map(x => [x, 0]));
      let anyActual = false;
      const rows = chunk.map(r => {
        const sumF = U.sum(extra, x => r.sf[x] || 0), sumA = U.sum(extra, x => r.sa[x] || 0);
        const fMain = r.forecast == null ? null : r.forecast - sumF;
        const aMain = r.actual == null ? null : r.actual - sumA;
        b += r.budget || 0;
        if (fMain != null) fm += fMain;
        if (aMain != null) { am += aMain; anyActual = true; }
        const o = { r, fMain, aMain, budgetCum: b, fMainCum: r.forecast == null && !fm ? null : fm, aMainCum: r.actual == null ? null : am, s: {} };
        for (const x of extra) {
          if (r.sf[x] != null) fs[x] += r.sf[x];
          if (r.sa[x] != null) as[x] += r.sa[x];
          o.s[x] = { f: r.sf[x], fCum: r.sf[x] == null && !fs[x] ? null : fs[x], a: r.actual == null ? null : r.sa[x] || 0, aCum: r.actual == null ? null : as[x] };
        }
        return o;
      });
      void aStart; void sStart;
      const pair = (v, cum) => mcell(v, ctx) + mcell(cum, ctx);
      const body = rows.map(o => `<tr><td class="c">${String(o.r.no).padStart(2, '0')}</td><td class="c">${fmt.mon(o.r.month)}</td><td class="c">${fmt.mon(o.r.payMonth)}</td>
        ${pair(o.r.budget, o.budgetCum)}${pair(o.fMain, o.fMainCum)}${o.r.actual == null ? '<td></td><td></td>' : pair(o.aMain, o.aMainCum)}
        ${extra.map(x => pair(o.s[x].f, o.s[x].fCum) + (o.r.actual == null ? '<td></td><td></td>' : pair(o.s[x].a, o.s[x].aCum))).join('')}</tr>`).join('');
      const head = [`${lb.forecast} ${main}`, `${lb.actual} ${main}`, ...extra.flatMap(x => [`${lb.forecast} ${x}`, `${lb.actual} ${x}`])];
      const lastA = rows.slice().reverse().find(o => o.r.actual != null);
      const table = `<table class="grid cf"><thead>
        <tr><th rowspan="2" class="c">Valuation Number</th><th rowspan="2" class="c">Due Date</th><th rowspan="2" class="c">Payment Date</th><th colspan="2" class="c">${lb.budget}</th>${head.map((h, i) => `<th colspan="2" class="c${i >= 2 ? ' sch2' : ''}">${esc(h)}</th>`).join('')}</tr>
        <tr>${'<th class="num">Monthly</th><th class="num">Cumulative</th>'.repeat(1 + head.length)}</tr></thead>
        <tbody>${body}</tbody>
        <tfoot><tr class="tot"><td><b>Total</b></td><td></td><td></td>${mcell(b, ctx, 'b')}<td></td>${mcell(fm, ctx, 'b')}<td></td>${mcell(anyActual ? am : null, ctx, 'b')}<td></td>${extra.map(x => mcell(fs[x], ctx, 'b') + '<td></td>' + mcell(anyActual ? as[x] : null, ctx, 'b') + '<td></td>').join('')}</tr></tfoot></table>`;
      void lastA;
      const series = [
        { key: 'budgetCum', label: lb.budget, cls: 'c-budget', area: true },
        { key: 'fMainCum', label: `${lb.forecast} ${main}`, cls: 'c-forecast' },
        { key: 'aMainCum', label: `${lb.actual} ${main}`, cls: 'c-actual' },
        ...extra.flatMap((x, i) => [{ key: `f${i}`, label: `${lb.forecast} ${x}`, cls: 'c-forecast2' }, { key: `a${i}`, label: `${lb.actual} ${x}`, cls: 'c-actual2' }])
      ];
      const chartRows = rows.map(o => {
        const c = { month: o.r.month, budgetCum: o.budgetCum, fMainCum: o.fMainCum, aMainCum: o.aMainCum };
        extra.forEach((x, i) => { c[`f${i}`] = o.s[x].fCum; c[`a${i}`] = o.s[x].aCum; });
        return c;
      });
      return {
        title: split ? `Cashflow Forecast - Construction Year ${ci + 1}` : 'Cashflow Forecast',
        body: table + `<div class="chartwrap">${chart(chartRows, lb, { series })}<div class="ax-x">Valuation Due Date</div></div>` + disclaimer
      };
    });
  }

  function costProfile(ctx) {
    const { t } = ctx;
    const rows = NEC.cashflow(ctx.p, ctx.asAt);
    const span = rows.length ? `${fmt.monDash(rows[0].month)} to ${fmt.monDash(rows[rows.length - 1].month)}` : '-';
    const items = [['01', 'Tendered Total of the Prices', t.tendered, 'Agreed']];
    if (ctx.opt.remeasure && t.remeasure) items.push(['', 'Remeasurement adjustment', t.remeasure, 'Budget']);
    items.push(['02', 'Compensation Events', t.ce, 'Budget'], ['03', 'Anticipated Change', t.ac, 'Budget']);
    let total = t.prices, totalLabel = t.family === 'target' ? 'Anticipated Total of the Prices (Target)' : 'Anticipated Total of the Prices';
    if (t.family === 'cost' || t.family === 'management') {
      items.length = 0;
      items.push(['01', 'Forecast Defined Cost', t.dcForecast, 'Forecast'], ['02', `Fee (${t.feePct}%)`, t.fee, 'Forecast']);
      total = t.forecastTotal; totalLabel = 'Forecast total of the Prices';
    }
    const body = items.map(i => `<tr><td class="c">${i[0]}</td><td>${esc(i[1])}</td><td class="c">${span}</td>${mcell(i[2], ctx)}<td class="c">${i[3]}</td></tr>`).join('');
    return `<table class="grid" ${pg(ctx)}><colgroup><col style="width:7%"><col style="width:47%"><col style="width:16%"><col style="width:15%"><col style="width:15%"></colgroup>
      <thead><tr><th class="c">Ref</th><th>Description</th><th class="c">Payment Due Date Forecast</th><th class="num">Current Cost Forecast<br>(£)</th><th class="c">Cost Status</th></tr></thead>
      <tbody>${body}</tbody>
      <tfoot><tr class="tot"><td></td><td class="r"><b>${totalLabel}</b></td><td></td>${mcell(total, ctx, 'b')}<td></td></tr></tfoot></table>`;
  }

  function ceRegister(ctx) {
    const { v, t, p } = ctx;
    const sections = p.secondary?.x5;
    const statusCls = c => (c.status === 'Implemented' ? 'st-impl' : NEC.DEAD.has(c.status) ? 'st-dead' : 'st-budget');
    const statusTxt = c => (c.status === 'Implemented' ? 'Implemented' : NEC.DEAD.has(c.status) ? (c.status === 'Not accepted' ? 'CE not accepted' : 'Withdrawn') : c.status === 'Notified' ? 'Awaiting quotation' : 'Budget');
    const m2 = n => fmt.money(n, { dp: 2, pound: true, minus: true, zero: '£0.00', blank: '' });
    const dn = n => (typeof n === 'number' && isFinite(n) ? ` data-n="${n}"` : ' data-n=""');
    const body = v.ces.map(c => {
      const dead = NEC.DEAD.has(c.status);
      const f = NEC.ceForecast(c);
      return `<tr><td class="c b">${esc(refCE(ctx, c.ref))}</td><td class="c">${fmt.dShort(c.dateNotified)}</td><td class="c">${esc(c.notifiedBy)}</td><td>${esc(c.description)}</td>
        <td class="c">${esc(c.clause)}</td><td class="c ${statusCls(c)}">${statusTxt(c)}</td>${sections ? `<td class="c">${esc(c.section || '')}</td>` : ''}
        <td class="num"${dn(dead ? 0 : c.quotation)}>${dead ? '£0.00' : m2(c.quotation)}</td><td class="num"${dn(c.status === 'Implemented' ? c.implemented ?? f : dead ? 0 : null)}>${c.status === 'Implemented' ? m2(c.implemented ?? f) : dead ? '£0.00' : ''}</td><td class="num"${dn(f)}>${m2(f)}</td>
        <td class="num">${fmt.pct(NEC.ceSavingPct(c))}</td><td class="c" data-int${/^-?\d+$/.test(String(c.timeImpact ?? '').trim()) ? ` data-n="${+c.timeImpact}"` : ' data-n="0"'}>${esc(c.timeImpact ?? '')}</td><td class="narr">${esc(c.narrative || '')}</td></tr>`;
    }).join('');
    const days = U.sum(v.ces, c => (/^-?\d+$/.test(String(c.timeImpact ?? '').trim()) ? +c.timeImpact : 0));
    return `<table class="reg" data-pg data-fmt="reg">
      <thead><tr><th>CE Ref</th><th>Date of CE Notification</th><th>Notified by</th><th>Description</th><th>Clause</th><th>CE Quotation Status</th>${sections ? '<th>Section</th>' : ''}
      <th>Contractor Submitted Quotation</th><th>Implemented CE Value (Cl 66.1)</th><th>Current Forecast (including agreed CEs)</th><th>% CE Quotation Saving</th><th>Impact on Completion Date (Days)</th><th>Compensation Event Narrative</th></tr></thead>
      <tbody>${body}</tbody>
      <tfoot><tr><td colspan="${sections ? 7 : 6}" class="r"><b>Totals</b></td><td class="num">${m2(t.ceQuoteAll)}</td><td class="num">${m2(t.ceImplemented)}</td><td class="num">${m2(t.ce)}</td><td class="num">${fmt.pct(t.ceSavingAllPct)}</td><td class="c">${days}</td><td></td></tr></tfoot></table>
      <p class="small">% CE quotation saving is the reduction from the Contractor's quotation to the current forecast (positive = saving).</p>`;
  }

  function ewRegister(ctx) {
    const body = ctx.v.ews.slice().sort((a, b) => (U.refNum(a.ref) ?? 0) - (U.refNum(b.ref) ?? 0)).map(e => `<tr><td class="c b">${esc(refEW(ctx, e.ref))}</td><td class="c">${fmt.dShort(e.date)}</td><td class="c">${esc(e.raisedBy || '')}</td><td>${esc(e.description)}</td>${(st => `<td class="c ${st === 'Closed' ? 'st-impl' : 'st-budget'}">${st}${st === 'Closed' && e.replyDate ? `<br><span class="small">${fmt.dShort(e.replyDate)}</span>` : ''}</td>`)(NEC.ewStatus(e, ctx.asAt))}<td class="narr">${esc(e.mitigation || '')}</td></tr>`).join('');
    return `<table class="reg" data-pg><thead><tr><th>EW Ref</th><th>Date notified</th><th>Raised by</th><th>Description</th><th>Status</th><th>Mitigation</th></tr></thead><tbody>${body}</tbody></table>`;
  }

  function render(project, report) {
    const ctx = NEC.reportContext(project, report);
    ctx.S = Object.assign({}, NEC.DEFAULT_SECTIONS, ctx.p.reportDefaults?.sections, report.sections);
    const auto = NEC.autoText(ctx);
    const T = k => (report.text && report.text[k] != null ? report.text[k] : auto[k]);
    const S = ctx.S;
    const fam = ctx.t.family;
    const pages = [];
    let n = 0;
    const add = (title, body, cls = '') => pages.push(`<section class="page ${cls}">${header(ctx)}<h2>${++n}. ${esc(title)}</h2>${body}</section>`);

    add('Executive Summary', execSummary(ctx, T));
    add('Project Overview', overview(ctx, T));
    if (S.movementTable) add('Movement In Cost Since Last Report', movementSection(ctx));
    if (S.anticipatedChange) add('Anticipated Change', acTable(ctx));
    if (fam === 'cost' || fam === 'management') add(fam === 'management' ? 'Subcontract Packages and Defined Cost' : 'Defined Cost Forecast', costLinesTable(ctx));
    if (S.cashflow) for (const pg of cashflowPages(ctx)) add(pg.title, pg.body);
    if (S.costProfile) add('Cost Profile', costProfile(ctx));
    let ax = 0;
    const appendix = (title, body) => pages.push(`<section class="page landscape">${header(ctx)}<h2 class="app">Appendix ${String.fromCharCode(65 + ax++)}. ${esc(title)}</h2>${body}</section>`);
    if (S.ceRegister) appendix('Compensation Event Register', ceRegister(ctx));
    if (S.ewRegister) appendix('Early Warning Register', ewRegister(ctx));
    return { html: pages.join('\n'), ctx, auto };
  }


  // ---------- A4 pages ----------
  // Long tables are split so every page is one A4 sheet: each page's table runs to the foot of the page, ends with
  // "Carried forward" totals and the next page starts with "Brought forward". Rows are measured as drawn (the screen
  // page and the printed page have the same content width), so the split matches the printout.
  function paginate(root) {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;height:100mm;width:1px';
    root.appendChild(probe);
    const mm = probe.getBoundingClientRect().height / 100;
    probe.remove();
    const H = r => r.getBoundingClientRect().height;
    const contentTop = sec => sec.getBoundingClientRect().top + parseFloat(getComputedStyle(sec).paddingTop);
    const pageHeight = sec => ((sec.classList.contains('landscape') ? 189.8 : 277) - 3) * mm; // with a little in hand
    const continued = (sec, upTo) => {
      const page = document.createElement('section');
      page.className = sec.className;
      for (let el = sec.firstElementChild; el && el !== upTo; el = el.nextElementSibling) {
        const copy = el.cloneNode(true);
        if (el.tagName === 'H2') copy.textContent += ' (continued)';
        page.appendChild(copy);
      }
      return page;
    };
    // Sections of blocks (the project overview) that run past one page carry on to the next, between blocks.
    for (const sec of [...root.querySelectorAll('section.page')]) {
      const box = sec.querySelector(':scope > .box');
      if (!box || sec.querySelector('table[data-pg]')) continue;
      let cur = sec;
      for (;;) {
        const b = cur.querySelector(':scope > .box');
        if (b.getBoundingClientRect().bottom - contentTop(cur) <= pageHeight(cur)) break;
        const kids = [...b.children];
        const bars = kids.filter(k => k.classList.contains('bar'));
        if (bars.length < 2) break;
        // Move whole blocks (a heading bar and what follows it) from the end until the page fits.
        const next = continued(cur, b);
        const nb = b.cloneNode(false);
        next.appendChild(nb);
        cur.parentNode.insertBefore(next, cur.nextSibling);
        while (b.getBoundingClientRect().bottom - contentTop(cur) > pageHeight(cur) && b.querySelectorAll(':scope > .bar').length > 1) {
          const lastBar = [...b.children].filter(k => k.classList.contains('bar')).pop();
          const moving = [];
          for (let el = lastBar; el; el = el.nextElementSibling) moving.push(el);
          nb.prepend(...moving);
        }
        cur = next;
      }
    }
    for (const sec of [...root.querySelectorAll('section.page')]) {
      const table = sec.querySelector('table[data-pg]');
      if (!table) continue;
      const pageH = pageHeight(sec);
      const top = contentTop(sec);
      // Fix the column widths as they are now, so every page of the table lines up and rows keep their height.
      if (!table.querySelector('colgroup')) {
        const first = [...table.tBodies[0].rows].find(r => r.cells.length && [...r.cells].every(c => c.colSpan === 1));
        if (first) {
          const total = table.getBoundingClientRect().width;
          const cg = document.createElement('colgroup');
          for (const c of first.cells) { const col = document.createElement('col'); col.style.width = (c.getBoundingClientRect().width / total * 100).toFixed(3) + '%'; cg.appendChild(col); }
          table.prepend(cg);
          table.style.tableLayout = 'fixed';
        }
      }
      const tbody = table.tBodies[0], thead = table.tHead, tfoot = table.tFoot;
      const headH = table.getBoundingClientRect().top - top; // report header and section title
      const theadH = thead ? H(thead) : 0;
      const footH = tfoot ? H(tfoot) : 0;
      const last = sec.lastElementChild;
      const afterH = last && last !== table ? last.getBoundingClientRect().bottom - table.getBoundingClientRect().bottom + 2 * mm : 0;
      const rows = [...tbody.rows];
      const cols = rows[0] ? [...rows[0].cells].reduce((n, c) => n + c.colSpan, 0) : 0;
      const totals = !!tfoot && rows.some(r => r.querySelector('td[data-n]'));
      const fm = table.dataset.fmt;
      const show = (n, cell) => (cell?.dataset.int != null ? String(Math.round(n)) : fm === 'reg' ? fmt.money(n, { dp: 2, pound: true, minus: true, zero: '£0.00' }) : fmt.money(n, { dp: +fm || 0 }));
      // Running totals of the summed columns up to (and including) a set of rows.
      const sums = new Map();
      const sample = rows.find(r => r.querySelector('td[data-n]'));
      const firstSum = sample ? [...sample.cells].findIndex(c => c.dataset.n != null) : -1;
      const add = rs => { for (const r of rs) [...r.cells].forEach((c, i) => { if (c.dataset.n != null && c.dataset.n !== '') sums.set(i, (sums.get(i) || 0) + +c.dataset.n); }); };
      const totalRow = (label, cls) => {
        let h = '<tr class="' + cls + '"><td colspan="' + firstSum + '" class="r"><b>' + label + '</b></td>';
        for (let i = firstSum; i < cols; i++) {
          const c = sample.cells[i], n = sums.get(i);
          h += c && c.dataset.n != null && n != null ? '<td class="num b' + (n < -0.004 ? ' neg' : '') + '">' + show(n, c) + '</td>' : '<td></td>';
        }
        return h + '</tr>';
      };
      // How tall a carried / brought forward line is.
      let lineH = 0;
      if (totals) { tbody.insertAdjacentHTML('beforeend', totalRow('Carried forward', 'cf')); lineH = H(tbody.lastElementChild); tbody.lastElementChild.remove(); }
      // Split the rows: every page but the last keeps room for "carried forward", the last for the totals.
      const room = (first, isLast) => pageH - headH - theadH - (first ? 0 : lineH) - (isLast ? footH + afterH : lineH);
      const pages = [[]];
      let used = 0;
      rows.forEach(r => {
        const h = H(r);
        if (used + h > room(pages.length === 1, false) && pages[pages.length - 1].length) { pages.push([]); used = 0; }
        pages[pages.length - 1].push(r); used += h;
      });
      // The totals must fit under the last page's rows: move rows on to a new page until they do.
      const lastFits = () => U.sum(pages[pages.length - 1], H) <= room(pages.length === 1, true);
      if (!lastFits()) {
        const spill = [];
        while (!lastFits() && pages[pages.length - 1].length) spill.unshift(pages[pages.length - 1].pop());
        pages.push(spill);
      }
      const filler = () => (tfoot ? '<tr class="filler">' + '<td></td>'.repeat(cols) + '</tr>' : '');
      if (pages.length === 1) {
        sec.classList.add('pg');
        if (tfoot) tbody.insertAdjacentHTML('beforeend', filler());
        continue;
      }
      const title = sec.querySelector('h2');
      const after = [];
      for (let el = table.nextElementSibling; el; el = el.nextElementSibling) after.push(el);
      pages.forEach((chunk, i) => {
        const isLast = i === pages.length - 1;
        const page = document.createElement('section');
        page.className = sec.className + ' pg';
        for (let el = sec.firstElementChild; el && el !== table; el = el.nextElementSibling) {
          const copy = el.cloneNode(true);
          if (el === title && i) copy.textContent += ' (continued)';
          page.appendChild(copy);
        }
        const t = table.cloneNode(false);
        for (const k of table.children) if (k.tagName === 'COLGROUP' || k.tagName === 'THEAD') t.appendChild(k.cloneNode(true));
        const body = document.createElement('tbody');
        if (i && totals) body.insertAdjacentHTML('beforeend', totalRow('Brought forward', 'bf'));
        chunk.forEach(r => body.appendChild(r));
        body.insertAdjacentHTML('beforeend', filler());
        t.appendChild(body);
        add(chunk);
        if (isLast) { if (tfoot) t.appendChild(tfoot); }
        else if (totals) { const f = document.createElement('tfoot'); f.innerHTML = totalRow('Carried forward', 'cf'); t.appendChild(f); }
        page.appendChild(t);
        if (isLast) after.forEach(el => page.appendChild(el));
        sec.parentNode.insertBefore(page, sec);
      });
      sec.remove();
    }
  }

  g.Report = { render, chart, cashflowLabels, paginate };
})(typeof window !== 'undefined' ? window : globalThis);
