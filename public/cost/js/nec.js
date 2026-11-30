// NEC calculation engine: what each main Option reports, CE forecasts, target share, programme,
// payment dates, period movement and the auto-written narrative.
(function (g) {
  const U = g.U;

  const OPTIONS = {
    A: { code: 'A', short: 'Priced contract with activity schedule', title: 'Option A Priced contract with activity schedule', family: 'priced' },
    B: { code: 'B', short: 'Priced contract with bill of quantities', title: 'Option B Priced contract with bill of quantities', family: 'priced', remeasure: true },
    C: { code: 'C', short: 'Target contract with activity schedule', title: 'Option C Target contract with activity schedule', family: 'target' },
    D: { code: 'D', short: 'Target contract with bill of quantities', title: 'Option D Target contract with bill of quantities', family: 'target', remeasure: true },
    E: { code: 'E', short: 'Cost reimbursable contract', title: 'Option E Cost reimbursable contract', family: 'cost' },
    F: { code: 'F', short: 'Management contract', title: 'Option F Management contract', family: 'management' }
  };
  const FAMILY_NOTES = {
    priced: 'Reports the anticipated total of the Prices against the tendered total and budget.',
    target: 'Reports the Target, the forecast of Defined Cost plus Fee, and the pain/gain share.',
    cost: 'Reports the forecast of Defined Cost plus Fee against the budget (no target or share).',
    management: 'Reports subcontract packages plus the Fee against the budget.'
  };

  const CE_STATUSES = ['Notified', 'Quoted', 'Implemented', 'Not accepted', 'Withdrawn'];
  const DEAD = new Set(['Not accepted', 'Withdrawn']);
  const AC_STATUSES = ['To agree', 'Agreed', 'Rejected'];

  const DEFAULT_SECTIONS = {
    pence: false,
    execTime: true, execPayment: true, execEw: true, execCashflow: true, execExclusions: true,
    ceQuotePosition: true,
    overviewEw: true,
    movementTable: false,
    anticipatedChange: true,
    cashflow: true,
    costProfile: true,
    ceRegister: true,
    ewRegister: false
  };

  // Wording as in the issued reports.
  const DEFAULT_TEXT = {
    exclusions: 'This cost report relates solely to construction cost.\nPlease note, no risk allowance has been made within this report and reports cost against the tendered total of the Prices only.\nThe anticipated total of the Prices will increase as further CE\'s get notified on the scheme.\nPlease note all costs stated are exclusive of Value Added Tax (VAT).',
    cashflow: '',
    ewMitigation: 'All early warnings notified to date have been discussed and weekly meetings are in place to discuss outstanding early warnings.'
  };

  // Earlier standard wording, replaced by the issued wording when a project is opened.
  const OLD_TEXT = {
    exclusions: 'This cost report relates solely to construction cost.\nPlease note, no risk allowance has been made within this report and cost is reported against the tendered total of the Prices only.\nThe anticipated total of the Prices will increase as further compensation events are notified on the scheme.\nPlease note all costs stated are exclusive of Value Added Tax (VAT).',
    cashflow: 'The cashflow forecast has been reasonably forecast at this stage.'
  };

  function newProject(name) {
    return {
      costReportVersion: 1,
      name: name || 'New project',
      reportTitle: '',
      ref: '',
      client: '',
      clientContact: '',
      pm: '',
      contractor: '',
      edition: 'NEC4 ECC',
      option: 'B',
      contract: {
        tenderedTotal: 0, budget: null, remeasure: 0,
        dcfMode: 'target', dcfForecast: null, dcfBudget: null,
        feePct: 0,
        shareBands: [
          { from: null, to: 90, share: 50 },
          { from: 90, to: 110, share: 50 },
          { from: 110, to: null, share: 50 }
        ]
      },
      secondary: { x5: false, sections: '', x7: false, delayDamagesPerDay: null, x16: false, retentionPct: null },
      programme: { startDate: null, accessDate: null, tenderCompletion: null, completionDate: null, plannedCompletion: null, plannedNote: '', anticipatedCompletion: null, anticipatedNote: '', measureFrom: 'start' },
      payment: { assessmentDay: 'last', certificateDays: 7 },
      refStyle: { ce: 'source', ew: 'source' },
      ces: [], ews: [], valuations: [],
      cashflow: { rows: [], split: 'auto' },
      anticipatedChange: [],
      costLines: [],
      projectCosts: { enabled: false, fees: [], risk: 0 },
      text: U.clone(DEFAULT_TEXT),
      reportDefaults: { sections: U.clone(DEFAULT_SECTIONS) },
      importMaps: {}, statusMaps: {},
      reports: []
    };
  }

  // Map whatever status text CEMAR / Contract Bee shows to our five statuses.
  function guessCeStatus(raw) {
    const s = String(raw || '').toLowerCase().trim();
    if (!s) return 'Notified';
    if (/not\s*(a\s*)?(accept|ce\b|compensation|valid)|reject|declin|invalid/.test(s)) return 'Not accepted';
    if (/withdr|cancel|void|supersed|duplicate/.test(s)) return 'Withdrawn';
    if (/await\w*\s+(the\s+)?(contractor'?s?\s+)?quot|quotation\s+(instructed|requested|due|required)|notified|pending|open|new/.test(s)) return 'Notified';
    if (/implement|(quotation|quote)\s+accepted|accepted\s+quot|agreed|closed|complete/.test(s)) return 'Implemented';
    if (/quot|submit|assess|revis|budget|await/.test(s)) return 'Quoted';
    return 'Notified';
  }
  function guessEwStatus(raw) {
    return /clos|mitigat|resolv|complete|removed|cancel|superseded/i.test(String(raw || '')) ? 'Closed' : 'Open';
  }

  function ceForecast(ce) {
    if (DEAD.has(ce.status)) return 0;
    if (ce.status === 'Implemented') return ce.implemented ?? ce.forecastManual ?? ce.quotation ?? 0;
    return ce.forecastManual ?? ce.quotation ?? 0;
  }
  function ceCostStatus(ce) {
    if (ce.status === 'Implemented') return 'Implemented';
    if (DEAD.has(ce.status)) return ce.status;
    return 'Budget';
  }
  // Positive = saving against the Contractor's quotation.
  function ceSavingPct(ce) {
    const q = ce.quotation;
    if (q == null || !q || DEAD.has(ce.status)) return null;
    return (q - ceForecast(ce)) / Math.abs(q);
  }

  const within = (d, asAt) => !asAt || !d || d <= asAt;
  const netOf = v => v.net ?? ((v.gross || 0) - (v.retention || 0));

  function view(p, asAt) {
    return {
      ces: (p.ces || []).filter(c => within(c.dateNotified, asAt)).sort((a, b) => (U.refNum(a.ref) ?? 1e9) - (U.refNum(b.ref) ?? 1e9)),
      ews: (p.ews || []).filter(e => within(e.date, asAt)),
      vals: (p.valuations || []).filter(v => within(v.assessmentDate, asAt)).sort((a, b) => (a.no || 0) - (b.no || 0)),
      ac: p.anticipatedChange || []
    };
  }

  // NEC4 cl. 54: Contractor's share = share % applied to each portion of the difference in each range.
  // Bands are % of the Target (Price for Work Done to Date / total of the Prices). Positive = Contractor gains.
  function shareCalc(target, forecast, bands) {
    if (!target || forecast == null || !bands || !bands.length) return 0;
    const r = (forecast / target) * 100;
    const lo = Math.min(r, 100), hi = Math.max(r, 100);
    let share = 0;
    for (const b of bands) {
      const from = b.from == null || b.from === '' ? -Infinity : +b.from;
      const to = b.to == null || b.to === '' ? Infinity : +b.to;
      const overlap = Math.max(0, Math.min(hi, to) - Math.max(lo, from));
      share += (overlap / 100) * target * ((+b.share || 0) / 100);
    }
    return r < 100 ? share : -share;
  }

  function totals(p, asAt) {
    const o = OPTIONS[p.option] || OPTIONS.B;
    const fam = o.family;
    const c = p.contract || {};
    const v = view(p, asAt);
    const live = v.ces.filter(x => !DEAD.has(x.status));
    const impl = live.filter(x => x.status === 'Implemented');
    const t = { family: fam, option: o.code };
    t.tendered = c.tenderedTotal || 0;
    t.remeasure = o.remeasure ? (c.remeasure || 0) : 0;
    t.ce = U.sum(live, ceForecast);
    t.ceImplemented = U.sum(impl, ceForecast);
    t.ceBudget = t.ce - t.ceImplemented;
    t.ceImplQuote = U.sum(impl, x => x.quotation || 0);
    t.ceImplSaving = t.ceImplQuote - t.ceImplemented;
    t.ceImplSavingPct = t.ceImplQuote ? t.ceImplSaving / Math.abs(t.ceImplQuote) : null;
    t.ceQuoteAll = U.sum(live, x => x.quotation || 0);
    t.ceSavingAllPct = t.ceQuoteAll ? (t.ceQuoteAll - t.ce) / Math.abs(t.ceQuoteAll) : null;

    const ac = v.ac;
    t.acAgreed = U.sum(ac.filter(a => a.status === 'Agreed'), a => a.forecast);
    t.acToAgree = U.sum(ac.filter(a => a.status === 'To agree' || !a.status), a => a.forecast);
    t.ac = t.acAgreed + t.acToAgree;
    t.acQuoteAgreed = U.sum(ac.filter(a => a.status === 'Agreed'), a => a.quotation);
    t.acQuoteToAgree = U.sum(ac.filter(a => a.status === 'To agree' || !a.status), a => a.quotation);
    t.acRejected = U.sum(ac.filter(a => a.status === 'Rejected'), a => a.quotation);

    t.budget = c.budget ?? t.tendered;
    t.prices = t.tendered + t.remeasure + t.ce + t.ac;

    if (fam === 'priced') {
      t.liability = t.prices;
      t.cashflowTotal = t.prices;
    } else if (fam === 'target') {
      t.target = t.prices;
      t.dcf = c.dcfMode === 'manual' && c.dcfForecast != null ? c.dcfForecast : t.target;
      t.dcfBudget = c.dcfBudget ?? t.budget;
      t.pctTarget = t.target ? t.dcf / t.target : null;
      t.difference = t.target - t.dcf;
      t.contractorShare = shareCalc(t.target, t.dcf, c.shareBands);
      t.clientShare = t.difference - t.contractorShare;
      t.liability = t.dcf + t.contractorShare;
      t.cashflowTotal = t.dcf;
    } else {
      const lines = p.costLines || [];
      t.dcForecast = lines.length ? U.sum(lines, l => l.forecast) : (c.dcfForecast || 0);
      t.dcLinesBudget = U.sum(lines, l => l.budget);
      t.feePct = c.feePct || 0;
      t.fee = (t.dcForecast * t.feePct) / 100;
      t.forecastTotal = t.dcForecast + t.fee;
      t.revisedBudget = t.prices;
      t.variance = t.forecastTotal - t.revisedBudget;
      t.liability = t.forecastTotal;
      t.cashflowTotal = t.forecastTotal;
    }

    const pc = p.projectCosts || {};
    t.pcEnabled = !!pc.enabled;
    t.fees = t.pcEnabled ? U.sum(pc.fees, f => f.amount) : 0;
    t.risk = t.pcEnabled ? (pc.risk || 0) : 0;
    t.subtotal = t.liability + t.fees;
    t.grand = t.subtotal + t.risk;
    t.headline = t.pcEnabled ? t.grand : t.liability;
    return t;
  }

  function programme(p, asAt) {
    const gp = p.programme || {};
    const base = gp.measureFrom === 'access' ? (gp.accessDate || gp.startDate) : gp.startDate;
    const wk = (a, b) => (a && b ? U.weeksBetween(a, b) : null);
    const o = { base };
    o.duration = wk(base, gp.tenderCompletion);
    o.end = gp.plannedCompletion || gp.completionDate;
    o.revised = wk(base, o.end);
    o.outturnPct = o.duration && o.revised ? o.revised / o.duration : null;
    o.movementDays = gp.tenderCompletion && gp.completionDate ? U.daysBetween(gp.tenderCompletion, gp.completionDate) : null;
    o.weeksDone = base && asAt ? Math.max(0, wk(base, asAt)) : null;
    o.pctDone = o.revised && o.weeksDone != null ? Math.min(1, o.weeksDone / o.revised) : null;
    o.lateDays = gp.plannedCompletion && gp.completionDate ? U.daysBetween(gp.completionDate, gp.plannedCompletion) : null;
    if (p.secondary?.x7 && p.secondary.delayDamagesPerDay && o.lateDays > 0) o.delayDamages = o.lateDays * p.secondary.delayDamagesPerDay;
    return o;
  }

  function assessmentDateIn(mk, day) {
    const [y, m] = mk.split('-').map(Number);
    const dim = U.daysInMonth(y, m);
    const d = !day || day === 'last' ? dim : Math.min(+day, dim);
    return `${mk}-${U.pad(d)}`;
  }

  function payment(p, asAt) {
    const vals = view(p, asAt).vals;
    const last = vals[vals.length - 1] || null;
    const pay = p.payment || {};
    let next = null;
    if (last?.assessmentDate) next = assessmentDateIn(U.addMonths(last.assessmentDate.slice(0, 7), 1), pay.assessmentDay);
    else if (asAt) {
      next = assessmentDateIn(asAt.slice(0, 7), pay.assessmentDay);
      if (next <= asAt) next = assessmentDateIn(U.addMonths(asAt.slice(0, 7), 1), pay.assessmentDay);
    }
    return {
      last, next,
      certDue: next ? U.addDays(next, +(pay.certificateDays ?? 7)) : null,
      gross: last ? last.gross ?? null : null,
      retention: last ? last.retention ?? null : null,
      net: last ? netOf(last) : null,
      count: vals.length
    };
  }

  // Month-by-month cashflow: budget and forecast from the Cashflow tab, actuals from valuations.
  // Schemes the cashflow is split into ("Main Scheme, DFR"): the first takes what the others don't. The total
  // forecast and the certified totals stay as they are; each further scheme has its own monthly forecast (row.sf) and
  // its own certified amount to date on each valuation (v.split).
  function schemesOf(p) {
    const names = String(p.cashflow?.schemesText || '').split(',').map(x => x.trim()).filter(Boolean);
    return names.length > 1 ? names : [];
  }

  function cashflow(p, asAt) {
    const rows = p.cashflow?.rows || [];
    const vals = view(p, asAt).vals;
    const extra = schemesOf(p).slice(1);
    const actualCum = {}, splitCum = {};
    for (const v of vals) if (v.assessmentDate) {
      const m = v.assessmentDate.slice(0, 7);
      actualCum[m] = netOf(v);
      const known = p.cashflow?.splitActuals?.[m] || {};
      // A scheme with no figure for a valuation stays where it was (nothing paid for it that month).
      if (extra.length) splitCum[m] = Object.fromEntries(extra.map(x => [x, v.split?.[x] ?? known[x] ?? null]));
    }
    const months = new Set(rows.map(r => r.month));
    Object.keys(actualCum).forEach(m => months.add(m));
    const list = [...months].filter(Boolean).sort();
    if (!list.length) return [];
    const all = U.monthRange(list[0], list[list.length - 1]);
    const byM = Object.fromEntries(rows.map(r => [r.month, r]));
    const lastActual = Object.keys(actualCum).sort().pop();
    let prev = 0;
    const prevS = Object.fromEntries(extra.map(x => [x, 0]));
    return all.map((m, i) => {
      const r = byM[m] || {};
      let actual = null, aCum = null;
      const sa = {}, saCum = {}, sf = {};
      if (actualCum[m] != null) {
        aCum = actualCum[m]; actual = aCum - prev; prev = aCum;
        for (const x of extra) { saCum[x] = splitCum[m][x] == null ? prevS[x] : +splitCum[m][x]; sa[x] = saCum[x] - prevS[x]; prevS[x] = saCum[x]; }
      } else if (lastActual && m < lastActual) {
        actual = 0; aCum = prev;
        for (const x of extra) { sa[x] = 0; saCum[x] = prevS[x]; }
      }
      for (const x of extra) sf[x] = r.sf?.[x] ?? null;
      return { no: i + 1, month: m, payMonth: U.addMonths(m, 1), budget: r.budget ?? 0, forecast: r.forecast ?? null, actual, actualCum: aCum, sf, sa, saCum };
    });
  }

  // A general construction S-curve: slow start, peak monthly spend about 40% of the way through, tailing off to
  // Completion (a beta(2, 2.5) spend profile). The share of the total in each of n months.
  function sCurveShares(n) {
    if (n <= 0) return [];
    const pdf = x => x * Math.pow(1 - x, 1.5);
    const w = [];
    for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < 20; k++) s += pdf((i + (k + 0.5) / 20) / n); w.push(s); }
    const total = w.reduce((a, b) => a + b, 0);
    return w.map(x => x / total);
  }
  // Spread a total over months by shares, in pence, with any rounding left in the largest month.
  function spread(total, months, shares) {
    const out = {};
    months.forEach((m, i) => { out[m] = Math.round(total * shares[i] * 100) / 100; });
    const diff = Math.round((total - U.sum(months, m => out[m])) * 100) / 100;
    if (diff && months.length) { const big = months.reduce((a, m) => (out[m] > out[a] ? m : a), months[0]); out[big] = Math.round((out[big] + diff) * 100) / 100; }
    return out;
  }
  function cashflowDates(p, asAt) {
    const gp = p.programme || {};
    const firstVal = (p.valuations || []).map(v => v.assessmentDate).filter(Boolean).sort()[0];
    const start = (gp.measureFrom === 'access' ? gp.accessDate || gp.startDate : gp.startDate || gp.accessDate) || firstVal;
    const budgetEnd = gp.tenderCompletion || gp.completionDate || gp.plannedCompletion;
    const forecastEnd = programme(p, asAt).end || budgetEnd;
    return { start, budgetEnd, forecastEnd };
  }
  // Actual payments by month (from Payments), and the last month that has one.
  function actualsByMonth(p, asAt) {
    const act = {};
    let last = null, cum = 0;
    for (const r of cashflow(p, asAt)) if (r.actual != null) { act[r.month] = r.actual; last = r.month; cum = r.actualCum; }
    return { act, last, cum };
  }
  // The forecast for the months after the last payment: the rest of the total on the tail of the S-curve.
  function forecastTail(startM, endM, after, remaining) {
    const months = U.monthRange(startM, endM < after ? after : endM);
    const shares = sCurveShares(months.length);
    const idx = months.findIndex(m => m > after);
    let tailM = idx < 0 ? [] : months.slice(idx), tailS = idx < 0 ? [] : shares.slice(idx);
    if (!tailM.length) { tailM = [U.addMonths(after, 1)]; tailS = [1]; }
    const total = tailS.reduce((a, b) => a + b, 0) || 1;
    return spread(remaining, tailM, tailS.map(s => s / total));
  }

  /**
   * Budget and final account forecast as S-curves. Budget: the budget total from the start to Completion at tender.
   * Forecast: actual payments to date, then the rest of the forecast total on an S-curve to planned Completion.
   */
  function sCurveCashflow(p, asAt) {
    const t = totals(p, asAt), { start, budgetEnd, forecastEnd } = cashflowDates(p, asAt);
    if (!start || !budgetEnd) throw new Error('Enter the Starting Date and the Completion Date (at tender) on the Setup tab first.');
    const sm = start.slice(0, 7), bm = budgetEnd.slice(0, 7), fm = (forecastEnd || budgetEnd).slice(0, 7);
    const bMonths = U.monthRange(sm, bm < sm ? sm : bm);
    const budget = spread(t.budget, bMonths, sCurveShares(bMonths.length));
    const { act, last, cum } = actualsByMonth(p, asAt);
    let forecast;
    if (last) forecast = { ...act, ...forecastTail(sm, fm, last, t.cashflowTotal - cum) };
    else {
      const fMonths = U.monthRange(sm, fm < sm ? sm : fm);
      forecast = spread(t.cashflowTotal, fMonths, sCurveShares(fMonths.length));
    }
    const months = [...new Set([...Object.keys(budget), ...Object.keys(forecast)])].sort();
    return U.monthRange(months[0], months[months.length - 1]).map(m => ({ month: m, budget: budget[m] || 0, forecast: forecast[m] ?? 0 }));
  }

  /**
   * Keep the final account forecast in step with Payments: any month with an actual payment shows it, and when that
   * changes anything the later months are rebalanced (keeping their shape) so the forecast still adds up to the
   * forecast total. Returns true if the cashflow changed.
   */
  function syncActuals(p, asAt) {
    const rows = p.cashflow?.rows || [];
    if (!rows.length) return false;
    const { act, last, cum } = actualsByMonth(p, asAt);
    if (!last) return false;
    let changed = false, totalChanged = false;
    for (const m of Object.keys(act)) {
      let r = rows.find(x => x.month === m);
      if (!r) { r = { id: U.uid(), month: m, budget: 0, forecast: null }; rows.push(r); }
      if (r.forecast == null || Math.abs(r.forecast - act[m]) > 0.005) { r.forecast = act[m]; changed = totalChanged = true; }
    }
    const extra = schemesOf(p).slice(1);
    if (extra.length) {
      for (const c of cashflow(p, asAt)) {
        if (c.actual == null) continue;
        const r = rows.find(x => x.month === c.month);
        if (!r) continue;
        for (const x of extra) {
          const v = Math.round((c.sa[x] || 0) * 100) / 100;
          if (r.sf?.[x] == null || Math.abs(r.sf[x] - v) > 0.005) { r.sf = { ...(r.sf || {}), [x]: v }; changed = true; }
        }
      }
    }
    if (!changed) return false;
    rows.sort((a, b) => (a.month < b.month ? -1 : 1));
    if (!totalChanged) return true;
    const remaining = totals(p, asAt).cashflowTotal - cum;
    const tail = rows.filter(r => r.month > last);
    const cur = U.sum(tail, r => r.forecast || 0);
    if (tail.length && cur > 0) {
      const scaled = spread(remaining, tail.map(r => r.month), tail.map(r => (r.forecast || 0) / cur));
      for (const r of tail) r.forecast = scaled[r.month];
    } else {
      const { start, forecastEnd } = cashflowDates(p, asAt);
      const f = forecastTail((start || rows[0].month).slice(0, 7), (forecastEnd || last).slice(0, 7), last, remaining);
      for (const [m, v] of Object.entries(f)) {
        let r = rows.find(x => x.month === m);
        if (!r) { r = { id: U.uid(), month: m, budget: 0, forecast: null }; rows.push(r); }
        r.forecast = v;
      }
      rows.sort((a, b) => (a.month < b.month ? -1 : 1));
    }
    return true;
  }

  // Forecast = actuals to date, then the remaining total spread over the remaining months
  // in the shape of the current forecast (or the budget, or an S-curve where both are empty).
  function autoForecast(p, asAt) {
    const t = totals(p, asAt);
    const rows = cashflow(p, asAt);
    const endMonth = (programme(p, asAt).end || '').slice(0, 7);
    let months = rows.map(r => r.month);
    if (endMonth && (!months.length || endMonth > months[months.length - 1])) {
      months = months.length ? U.monthRange(months[0], endMonth) : [endMonth];
    }
    const byM = Object.fromEntries(rows.map(r => [r.month, r]));
    const lastActualIdx = months.reduce((acc, m, i) => (byM[m]?.actualCum != null ? i : acc), -1);
    const done = lastActualIdx >= 0 ? byM[months[lastActualIdx]].actualCum : 0;
    let future = months.slice(lastActualIdx + 1);
    if (endMonth) future = future.filter(m => m <= endMonth);
    const remaining = t.cashflowTotal - done;
    // Keep the shape of the current forecast; else the budget; else the tail of an S-curve.
    const old = Object.fromEntries((p.cashflow?.rows || []).map(r => [r.month, r]));
    let weights = future.map(m => Math.max(0, old[m]?.forecast || 0));
    if (!U.sum(weights, x => x)) weights = future.map(m => Math.max(0, byM[m]?.budget || 0));
    if (!U.sum(weights, x => x)) { const sh = sCurveShares(months.length); weights = future.map(m => sh[months.indexOf(m)] || 0); }
    const wSum = weights.reduce((a, b) => a + b, 0);
    return months.map((m, i) => {
      let f;
      if (i <= lastActualIdx) f = byM[m]?.actual ?? 0;
      else {
        const fi = future.indexOf(m);
        f = fi < 0 ? 0 : wSum > 0 ? (remaining * weights[fi]) / wSum : remaining / future.length;
      }
      return { month: m, budget: old[m]?.budget ?? 0, forecast: Math.round(f * 100) / 100 };
    });
  }

  // What gets frozen when a report is issued; the next report compares against it.
  function summary(p, asAt) {
    const v = view(p, asAt);
    const ce = {};
    for (const c of v.ces) ce[c.key || U.refKey(c.ref)] = { f: ceForecast(c), s: c.status, r: c.ref, d: c.description };
    const ac = {};
    for (const a of v.ac) ac[a.id] = { f: ['Agreed', 'To agree', undefined, null, ''].includes(a.status) ? a.forecast || 0 : 0, r: a.ref, d: a.description };
    return { totals: totals(p, asAt), ce, ac, ewCount: v.ews.length, ceCount: v.ces.length };
  }

  function prevReport(project, report) {
    return (project.reports || [])
      .filter(r => r.status === 'issued' && r.snapshot && r.no < report.no)
      .sort((a, b) => b.no - a.no)[0] || null;
  }

  function movement(p, asAt, prevSum) {
    if (!prevSum) return null;
    const v = view(p, asAt);
    const rows = [];
    const seen = new Set();
    const cePrefix = 'CE';
    for (const c of v.ces) {
      const k = c.key || U.refKey(c.ref);
      seen.add(k);
      const now = ceForecast(c);
      const before = prevSum.ce[k];
      const was = before ? before.f : 0;
      const d = now - was;
      if (Math.abs(d) < 0.005) continue;
      let reason, kind;
      if (!before) { kind = 'new'; reason = c.status === 'Implemented' ? 'Notified and implemented in the period.' : 'Notified in the period; forecast included.'; }
      else if (DEAD.has(c.status) && !DEAD.has(before.s)) { kind = 'removed'; reason = `${c.status}; removed from the forecast.`; }
      else if (c.status === 'Implemented' && before.s !== 'Implemented') { kind = 'implemented'; reason = 'Quotation implemented.'; }
      else { kind = 'revised'; reason = 'Forecast revised.'; }
      rows.push({ group: 'Compensation Events', key: k, ref: U.fmtRef(c.ref, cePrefix, p.refStyle?.ce), n: U.refNum(c.ref), description: c.description, change: d, reason, kind });
    }
    for (const k in prevSum.ce) {
      if (seen.has(k) || Math.abs(prevSum.ce[k].f) < 0.005) continue;
      rows.push({ group: 'Compensation Events', key: k, ref: U.fmtRef(prevSum.ce[k].r, cePrefix, p.refStyle?.ce), n: U.refNum(prevSum.ce[k].r), description: prevSum.ce[k].d, change: -prevSum.ce[k].f, reason: 'Removed from the register.', kind: 'removed' });
    }
    const acNow = summary(p, asAt).ac;
    for (const id of new Set([...Object.keys(acNow), ...Object.keys(prevSum.ac || {})])) {
      const d = (acNow[id]?.f || 0) - (prevSum.ac?.[id]?.f || 0);
      if (Math.abs(d) < 0.005) continue;
      const src = acNow[id] || prevSum.ac[id];
      rows.push({ group: 'Anticipated Change', key: id, ref: src.r, description: src.d, change: d, reason: prevSum.ac?.[id] ? 'Forecast revised.' : 'New anticipated change.', kind: 'ac' });
    }
    const t = totals(p, asAt), pt = prevSum.totals;
    if (Math.abs(t.tendered - pt.tendered) >= 0.005) rows.unshift({ group: 'Tendered Total', ref: '', description: 'Tendered total of the Prices', change: t.tendered - pt.tendered, reason: 'Tendered total amended.', kind: 'other' });
    if (Math.abs(t.remeasure - (pt.remeasure || 0)) >= 0.005) rows.unshift({ group: 'Tendered Total', ref: '', description: 'Remeasurement adjustment', change: t.remeasure - (pt.remeasure || 0), reason: 'Remeasurement of quantities.', kind: 'other' });
    return { rows, total: t.prices - pt.prices };
  }

  // An early warning's status at a date: closed once it has a reply (or closed) date on or before it.
  function ewStatus(e, asAt) {
    if (e.replyDate) return !asAt || e.replyDate <= asAt ? 'Closed' : 'Open';
    return e.status === 'Closed' ? 'Closed' : 'Open';
  }

  function stats(p, asAt, prevSum, prevDate) {
    const v = view(p, asAt);
    const inPeriod = d => d && (!prevDate || d > prevDate) && d <= asAt;
    const impl = v.ces.filter(c => c.status === 'Implemented');
    return {
      ewTotal: v.ews.length,
      ewPeriod: v.ews.filter(e => inPeriod(e.date)).length,
      ewOpen: v.ews.filter(e => ewStatus(e, asAt) === 'Open').length,
      ewClosed: v.ews.filter(e => ewStatus(e, asAt) === 'Closed').length,
      ceTotal: v.ces.length,
      cePeriod: v.ces.filter(c => inPeriod(c.dateNotified)).length,
      ceImpl: impl.length,
      ceImplPeriod: prevSum
        ? impl.filter(c => prevSum.ce[c.key || U.refKey(c.ref)]?.s !== 'Implemented').length
        : impl.filter(c => inPeriod(c.implementedDate)).length,
      ceDead: v.ces.filter(c => DEAD.has(c.status)).length,
      ceAwaitingQuote: v.ces.filter(c => c.status === 'Notified').length,
      ceQuoted: v.ces.filter(c => c.status === 'Quoted').length
    };
  }

  function reportContext(project, report) {
    const issued = report.status === 'issued' && report.snapshot?.data;
    const p = issued ? Object.assign({}, report.snapshot.data, { reports: project.reports }) : project;
    const asAt = report.date;
    const prev = prevReport(project, report);
    const prevSum = prev?.snapshot?.summary || null;
    const prevDate = prev?.date || null;
    const opt = OPTIONS[p.option] || OPTIONS.B;
    return {
      p, report, asAt, prev, prevSum, prevDate, opt,
      t: totals(p, asAt),
      pt: prevSum?.totals || null,
      prog: programme(p, asAt),
      pay: payment(p, asAt),
      v: view(p, asAt),
      st: stats(p, asAt, prevSum, prevDate),
      moves: movement(p, asAt, prevSum)
    };
  }

  const L = n => U.fmt.money(Math.abs(n), { pound: true, zero: '£0' });

  // Auto-written paragraphs. Every one can be overwritten per report.
  function autoText(ctx) {
    const { p, t, pt, prog, pay, st, moves, report } = ctx;
    const gp = p.programme || {};
    const fam = t.family;
    const out = {};
    const chg = (a, b) => (b == null ? null : a - b);
    const changePhrase = d => (d == null ? '' : Math.abs(d) < 0.5 ? ', which is unchanged in the period' : `, which has ${d > 0 ? 'increased' : 'decreased'} by ${L(d)} in the period`);

    if (fam === 'priced') {
      out.position = `The anticipated total of the Prices is ${L(t.prices)}.\nThe construction budget is ${L(t.budget)}.`;
    } else if (fam === 'target') {
      out.position = `The anticipated total of the Prices (Target) is ${L(t.target)}${changePhrase(chg(t.target, pt?.target ?? pt?.prices))}.\n` +
        `The current Defined Cost Forecast is ${L(t.dcf)}${changePhrase(chg(t.dcf, pt?.dcf))}.\n` +
        `This is ${U.fmt.pct(t.pctTarget)} of the Target.` +
        (Math.abs(t.contractorShare) >= 0.5 ? `\nThe Contractor's share is ${t.contractorShare < 0 ? '-' : ''}${L(t.contractorShare)}, giving a Client construction liability of ${L(t.liability)}.` : '');
    } else {
      out.position = `The forecast total of the Prices (Defined Cost plus Fee) is ${L(t.forecastTotal)}${changePhrase(chg(t.forecastTotal, pt?.forecastTotal))}.\n` +
        `The revised budget, including compensation events, is ${L(t.revisedBudget)}, a ${t.variance > 0 ? 'forecast overspend' : 'forecast saving'} of ${L(t.variance)}.`;
    }

    const label = fam === 'target' ? 'anticipated total of the Prices (Target)' : fam === 'priced' ? 'anticipated total of the Prices' : 'budget (tendered total plus compensation events)';
    if (!moves) out.movement = 'This is the first report recorded for this project, so there is no movement from a previous report.';
    else if (Math.abs(moves.total) < 0.5 && !moves.rows.length) out.movement = `There has been no change to the ${label} in the period.`;
    else {
      const pick = kind => moves.rows.filter(r => r.kind === kind && r.group === 'Compensation Events').map(r => ({ n: r.n, label: r.ref }));
      const parts = [];
      const nw = pick('new'), im = pick('implemented'), rv = pick('revised'), rm = pick('removed');
      if (nw.length) parts.push(`the notification of ${U.compressRefs(nw)}`);
      if (im.length) parts.push(`the implementation of ${U.compressRefs(im)}`);
      if (rv.length) parts.push(`revised forecasts for ${U.compressRefs(rv)}`);
      if (rm.length) parts.push(`the removal of ${U.compressRefs(rm)}`);
      if (moves.rows.some(r => r.kind === 'ac')) parts.push('changes to anticipated compensation events');
      if (moves.rows.some(r => r.kind === 'other')) parts.push('an amendment to the tendered total');
      const d = moves.total;
      out.movement = Math.abs(d) < 0.5
        ? `The ${label} is unchanged in the period${parts.length ? `; movements arising from ${U.joinAnd(parts)} net to nil` : ''}.`
        : `The ${label} has ${d > 0 ? 'increased' : 'decreased'} by ${L(d)} in the period${parts.length ? ` due to ${U.joinAnd(parts)}` : ''}.`;
    }

    out.ew = "Please refer to the 'Project Overview' section of this report for a brief narrative on the status of early warnings in the period.";

    const t1 = [];
    if (gp.startDate) t1.push(`The Starting Date is ${U.fmt.dShort(gp.startDate)}.`);
    if (gp.completionDate) t1.push(`The current Completion Date is ${U.fmt.dShort(gp.completionDate)}.`);
    if (gp.plannedCompletion) t1.push(`The Contractor's planned Completion is ${U.fmt.dShort(gp.plannedCompletion)}.`);
    if (prog.delayDamages) t1.push(`Planned Completion is ${prog.lateDays} days after the Completion Date; delay damages (X7) would amount to ${L(prog.delayDamages)}.`);
    out.time = t1.join('\n') || 'Programme dates have not been entered.';

    const t2 = [];
    if (pay.last) {
      const when = pay.last.certifiedDate ? `certified on the ${U.fmt.dOrd(pay.last.certifiedDate)}` : pay.last.assessmentDate ? `assessed on the ${U.fmt.dOrd(pay.last.assessmentDate)}` : 'certified';
      t2.push(`Valuation no. ${pay.last.no} was ${when}.`);
    }
    if (pay.next) t2.push(`The next assessment date is the ${U.fmt.dOrd(pay.next)}.`);
    out.payment = t2.join('\n') || 'No valuations have been recorded yet.';

    // Cashflow: says how many construction years it is split across, as the issued reports do.
    const cfRows = cashflow(p, ctx.asAt);
    const years = p.cashflow?.split === 'yearly' || (p.cashflow?.split !== 'single' && cfRows.length > 30) ? Math.ceil(cfRows.length / 12) : 1;
    const N = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
    out.cashflow = p.text?.cashflow || (years > 1 ? `Cashflow forecast has been split across ${N[years] || years} construction years and has been reasonably forecast at this stage.` : 'The cashflow forecast has been reasonably forecast at this stage.');
    out.exclusions = p.text?.exclusions ?? DEFAULT_TEXT.exclusions;
    out.ewMitigation = p.text?.ewMitigation ?? DEFAULT_TEXT.ewMitigation;
    out.ceNote = '';
    void report;
    return out;
  }

  g.NEC = {
    OPTIONS, FAMILY_NOTES, CE_STATUSES, AC_STATUSES, DEAD, DEFAULT_SECTIONS, DEFAULT_TEXT, OLD_TEXT,
    newProject, guessCeStatus, guessEwStatus, ceForecast, ceCostStatus, ceSavingPct, netOf,
    view, shareCalc, totals, programme, payment, cashflow, schemesOf, autoForecast, ewStatus, sCurveCashflow, sCurveShares, syncActuals, summary, prevReport,
    movement, stats, reportContext, autoText
  };
})(typeof window !== 'undefined' ? window : globalThis);
