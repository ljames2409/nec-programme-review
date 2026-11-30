// Previous cost reports issued from the Volos Excel template: each workbook is read back into the position at that
// report (CE register, valuations, cashflow, contract details and dates), so the reports carry on from it.
(function (g) {
  const num = v => (v === '' || v == null ? null : U.num(v));
  const flat = tables => tables.flatMap(t => t);
  // The value next to a label anywhere in the workbook: "Tendered total of the Prices | 9960550.82".
  function labelled(tables, re) {
    for (const r of flat(tables)) {
      const i = r.findIndex(c => re.test(String(c || '').trim()));
      if (i >= 0) { const v = r.slice(i + 1).find(c => c !== '' && c != null); if (v != null) return v; }
    }
    return null;
  }

  function reportNo(tables, name) {
    for (const r of flat(tables).slice(0, 40)) for (const c of r) { const m = String(c).match(/cost report no\.?\s*(\d+)/i); if (m) return +m[1]; }
    const m = String(name).match(/no\.?\s*(\d+)/i);
    return m ? +m[1] : null;
  }
  // The report date: the first date cell under the "Cost Report No" heading.
  function reportDate(tables) {
    const t = tables[0] || [];
    const i = t.findIndex(r => r.some(c => /cost report no/i.test(c)));
    for (const r of t.slice(i + 1, i + 4)) for (const c of r) { const d = U.date(c); if (d) return d; }
    return U.date(labelled(tables, /^this report$/i));
  }

  // Valuations: the "Valuation Overview" table (monthly certified amounts, so gross to date is the running total).
  function valuations(tables) {
    for (const t of tables) {
      const hi = t.findIndex(r => r.some(c => /valuation number/i.test(c)) && r.some(c => /certified/i.test(c)));
      if (hi < 0) continue;
      const h = t[hi].map(c => String(c || '').toLowerCase());
      const iNo = h.findIndex(c => /valuation number/.test(c)), iMonth = h.findIndex(c => /^month$|date/.test(c)), iCert = h.findIndex(c => /certified/.test(c));
      let gross = 0;
      const out = [];
      for (const r of t.slice(hi + 1)) {
        const no = num(r[iNo]);
        if (no == null || !Number.isInteger(no)) continue;
        const cert = num(r[iCert]);
        if (cert == null) continue;
        gross += cert;
        out.push({ id: U.uid(), no, assessmentDate: U.date(r[iMonth]), certifiedDate: null, gross: Math.round(gross * 100) / 100, retention: 0, net: Math.round(gross * 100) / 100 });
      }
      if (out.length) return out;
    }
    return [];
  }

  // Cashflow: the "Cashflow Forecast" sheets (budget and final account forecast by month, plus any DFR forecast).
  function cashflow(tables) {
    const rows = new Map();
    for (const t of tables) {
      const hi = t.findIndex(r => r.some(c => /due date/i.test(c)) && r.some(c => /budget forecast/i.test(c)));
      if (hi < 0) continue;
      const h = t[hi].map(c => String(c || '').toLowerCase());
      const iDue = h.findIndex(c => /due date/.test(c)), iBud = h.findIndex(c => /budget forecast/.test(c));
      const iFc = h.findIndex(c => /final account forecast/.test(c) && !/dfr/.test(c));
      const iDfr = h.findIndex(c => /final account forecast dfr/.test(c));
      for (const r of t.slice(hi + 2)) {
        const d = U.date(r[iDue]);
        if (!d) continue;
        const month = d.slice(0, 7);
        const budget = num(r[iBud]) || 0, forecast = (num(r[iFc]) || 0) + (iDfr >= 0 ? num(r[iDfr]) || 0 : 0);
        const cur = rows.get(month) || { id: U.uid(), month, budget: 0, forecast: 0 };
        cur.budget += budget; cur.forecast += forecast;
        rows.set(month, cur);
      }
    }
    return [...rows.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
  }

  // One workbook -> the project position at that report.
  async function readWorkbook(buf, name, base) {
    const tables = await Importer.readXlsx(buf);
    const no = reportNo(tables, name), date = reportDate(tables);
    if (!no || !date) throw new Error(`${name}: couldn't find the report number and date.`);
    const p = U.clone(base);
    delete p.reports; delete p._rev;
    p.ces = []; p.valuations = []; p.cashflow = { ...p.cashflow, rows: [] };
    // CE register (the appendix), matched with the same column rules as a register import.
    let ceTable = null;
    for (const t of tables) {
      const hi = t.findIndex(r => r.some(c => /^ce ref/i.test(String(c).trim())) && r.some(c => /description|title/i.test(c)));
      if (hi >= 0) { ceTable = { headers: t[hi].map(c => String(c || '').trim()), rows: t.slice(hi + 1) }; break; }
    }
    const warnings = [];
    if (ceTable) {
      const map = Importer.guessMap('ces', ceTable.headers, base.importMaps?.['Excel:ces'], ceTable.rows);
      Importer.apply(p, 'ces', Importer.mapRows('ces', ceTable, map, base.statusMaps?.Excel), 'Excel');
    } else warnings.push('No CE register found.');
    p.valuations = valuations(tables);
    p.cashflow.rows = cashflow(tables);
    // Contract details and dates (only fill what's blank on the project, except the figures that change).
    const tendered = num(labelled(tables, /^tendered total of the prices$/i));
    if (tendered != null) p.contract.tenderedTotal = tendered;
    const form = String(labelled(tables, /^form of contract$/i) || '');
    const opt = form.match(/option\s*([A-F])\b/i);
    if (opt) p.option = opt[1].toUpperCase();
    const head = tables[0]?.[0]?.[0];
    if (!p.client && head) p.client = String(head);
    // A party's name, not a register entry beside the same word ("Contractor | EW-1") or a placeholder.
    const party = v => { const x = String(v ?? '').trim(); return /^(n\/?a|tbc|tba|-|[a-z]{2,5}[-\s]?\d+)$/i.test(x) ? '' : x; };
    if (!p.clientContact) p.clientContact = party(labelled(tables, /^client$/i));
    if (!p.pm) p.pm = party(labelled(tables, /project manager$/i));
    if (!p.contractor) p.contractor = party(labelled(tables, /^contractor$/i));
    const d = re => U.date(labelled(tables, re));
    Object.assign(p.programme, {
      startDate: d(/^starting date$/i) || p.programme.startDate,
      accessDate: d(/^access date$/i) || p.programme.accessDate,
      tenderCompletion: d(/^completion date \(at tender\)$/i) || p.programme.tenderCompletion,
      plannedCompletion: d(/^contractor'?s planned completion$/i) || p.programme.plannedCompletion,
      completionDate: d(/^current completion date$/i) || p.programme.completionDate
    });
    // What the report itself said, to check the rebuild against.
    const stated = { prices: num(labelled(tables, /^anticipated total of the prices$/i)), ceTotal: num(labelled(tables, /^total number of ce'?s$/i)) };
    const statedCeValue = (() => { for (const r of flat(tables)) { const i = r.findIndex(c => /^total number of ce'?s$/i.test(String(c).trim())); if (i >= 0) return num(r[i + 2]); } return null; })();
    const ewCounts = { total: num(labelled(tables, /^total ew notified to date$/i)), period: num(labelled(tables, /^ew notified since last report$/i)), open: num(labelled(tables, /^open ew$/i)) };
    // The latest valuation is in the project overview, even when the valuation table stops earlier.
    const lastNo = num(labelled(tables, /^previous valuation number$/i)), lastGross = num(labelled(tables, /^gross valuation to date$/i));
    if (lastNo && lastGross != null && !p.valuations.some(v => v.no === lastNo)) {
      const ret = num(labelled(tables, /^retention$/i)) || 0;
      p.valuations.push({ id: U.uid(), no: lastNo, assessmentDate: d(/^previous valuation dated$/i), certifiedDate: null, gross: lastGross, retention: ret, net: num(labelled(tables, /^nett? valuation to date$/i)) ?? lastGross - ret });
    }
    const summary = NEC.summary(p, date);
    // The issued report used its own "Current Forecast" column. Where that differs from what the register now gives
    // (a spreadsheet slip), keep the figures as issued so the next report's movement follows on from them.
    const slips = [];
    for (const c of p.ces) {
      if (c.forecastManual == null) continue;
      const now = NEC.ceForecast(c), k = c.key || U.refKey(c.ref);
      if (Math.abs(now - c.forecastManual) > 0.005 && summary.ce[k]) { slips.push({ ref: c.ref, issued: c.forecastManual, register: now }); summary.ce[k].f = c.forecastManual; }
    }
    const delta = slips.reduce((s, x) => s + x.issued - x.register, 0);
    if (delta) {
      const t = summary.totals;
      for (const f of ['ce', 'prices', 'subtotal', 'grand', 'headline']) if (typeof t[f] === 'number') t[f] += delta;
      if (t.family === 'priced' && typeof t.liability === 'number') t.liability += delta;
    }
    return { no, date, name, data: p, summary, stated: { ...stated, ceValue: statedCeValue }, ewCounts, warnings, slips };
  }

  g.History = { readWorkbook };
})(window);
