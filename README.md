# NEC Programme Review

Checks a contractor's programme against an NEC contract and produces a detailed acceptance report.

There are two ways to use it:
- **Web version:** https://ljames2409.github.io/nec-programme-review/
  - It runs entirely in your browser. Projects and programmes are stored in that browser only and are never uploaded.
  - .mpp files must be saved as XML in MS Project first.
- **Desktop version:** double-click **NEC Programme Review.exe**. It opens the app in your browser.
  - Keep the small black window open while you work; close it to stop.
  - It can read .mpp files directly if MS Project is installed.

Every push to `main` republishes the web version automatically (see `.github/workflows/pages.yml`).

### Project tab (once per project)
1. Drop in **everything you have** at once (PDF or Word): Contract Data, Scope, specification, site information, and the Accepted Programme if you have it. Each file is read in your browser and sorted automatically into Contract Data, Scope or Other; change the type with the pill next to the file if it gets one wrong. A programme file (.xer, .xml, .mpp, or a programme PDF) is offered as the Accepted Programme.
   - **Contract Data:** fills in the project automatically:
     - the form of contract and the main Option
     - X5 and its Sections
     - the Client and Project Manager names
     - the Starting Date, Completion Date, access dates and Key Dates

     The first-programme period, revised-programme interval and period for reply are also read.
   - **Scope:** its programme requirements (format, resourcing, narrative, activity durations) are applied in reviews, and the relevant passages are quoted in the report with page numbers.
2. Check the project name, form of contract and contract dates. The names and Options are under **More details**. Anything you change takes priority over what the documents say.

### Review tab
1. Drop the submitted programme in box 1. For a revised (clause 32) or CE quotation (clause 62.2) programme, box 2 takes the programme to compare against: drop a file, or choose one saved on the project. Supported formats:
   - Primavera P6 .xer
   - MS Project .xml
   - MS Project .mpp, converted automatically by the copy of MS Project installed on the PC (desktop only)
   - **PDF** printed from P6, MS Project or Asta. The activity table (IDs, names, durations, dates, float) is read from the PDF text in your browser. A PDF has no logic links, so those checks show as N/A; a scanned (image) PDF can't be read.
2. Choose what you are reviewing from the dropdown at the top:
   - **First** programme for acceptance (clause 31)
   - **Revised** programme (clause 32)
   - **CE quotation** programme (clause 62.2): enter the CE reference, the dividing date and the delay quoted.
3. Choose what to **compare with**:
   - the Accepted Programme
   - the programme from any earlier review
   - another programme file (any format, including PDF)
   - nothing

   Revised and CE programmes default to the Accepted Programme. Any review can be made the Accepted Programme with **Set as Accepted Programme**.
4. Add the programme narrative or method statement if there is one. It is checked for what it covers, such as time risk allowances, resources, and delays and recovery.
5. Click **Run review**.

Switch between light and dark mode with the sun/moon button, top right.

Asta .pp files can't be read; ask for a P6 or MS Project export, or a PDF.

### The report
It covers:
- the recommendation, with reasons tied to the four grounds in clause 31.3
- a written summary
- the contract dates
- the contract documents: Contract Data compared with the project information, the Scope's programme requirements, and what the narrative covers
- the clause 31.2 (and 32.1) checklist
- schedule checks: logic, leads and lags, constraints, float, durations, invalid dates and the critical path
- changes compared with the earlier programme: planned Completion, moved milestones, the largest date changes, activities added and removed, duration changes, float erosion, changed actual dates and work behind plan
- findings, each with an action, and the actions required before resubmission
- a draft response to the Contractor

For a **CE quotation programme** (clause 62.2), the report instead checks:
- that it is based on the Accepted Programme current at the dividing date
- that it shows the event's activities, linked into the logic
- that it contains no changes unrelated to the event
- that the delay quoted matches the change in planned Completion (clause 63.5, NEC3 63.3) and that the event drives it
- the effect on Key Dates
- time risk allowances (clause 63.8, NEC3 63.6)

The recommendation is either that the programme supports the quotation, or that a revised quotation should be instructed with reasons (clauses 62.3 and 62.4). General programme points become comments for the next revised programme, not reasons to reject the quotation.

### Accepted Programmes over time
Every Accepted Programme is kept with the date it was accepted. A revised programme is compared with the current one by default. A CE quotation is compared with the one current at the dividing date. Any other can be chosen in "Compare with".

### CE documents (clause 62.2)
Box 3 on a CE quotation review takes the event's own documents: the instruction, the notification, drawings, the quotation, emails. Each is sorted automatically (change the type if it's wrong). The dividing date and CE reference are filled in from the instruction or notification if you haven't entered them. The review then:
- checks the programme shows the work the instruction describes (its subject line and the work items in it, matched by wording);
- flags a dividing date that differs from the instruction's date;
- flags a quotation received more than three weeks after the instruction (clause 62.3, unless extended under 62.5);
- lists the documents in the report.

Scanned drawings with no text are still listed.

### Programme at the dividing date (from the Supervisor's records)
For a CE quotation, the review form has a fourth box, **Site records**:
1. Drop the daily site diaries up to the dividing date (text PDFs or Word; scanned images can't be read), then click **Find the progress**. The programme in box 2 is the one updated.
2. The tool matches each diary line to the activities of the Accepted Programme current at the dividing date. It uses the activity names, and the location (WBS) to tell apart activities with the same name.
3. Check the list and tick what is right. Correct any dates or "% done". Where a line fits several activities, choose which.
4. Work planned before the dividing date with nothing in the diaries can be treated as done to plan, or as not started.
5. **Create the programme**: actual progress is applied and the remaining work is rescheduled from the dividing date through the programme's logic and calendars, as P6 does.

The report then shows how far the site records moved planned Completion up to the dividing date, and the event's effect measured from there. Download the updated programme as MS Project XML (opens in MS Project, imports into P6), or use it in "Compare with". The rescheduler reproduces P6's own dates on Bath Road, Farnham Road and Cardiff programmes (over 99.8% of activities identical).

### The report
The report opens with the verdict, a few plain sentences, the reasons (each with what to do), key numbers, the contract checklist and the draft response. The detail (schedule checks, critical path, changes, contract dates, documents, all findings) is in folded sections at the end. Sections you open are included when you save as PDF.

Delete a review with the ✕ next to it under Previous reviews, or from inside the report. Use **Save as PDF** to print it, or **Copy response** to paste it into CEMAR.

Projects and reviews are saved in a `data` folder next to the .exe.

## Cost report tab
Each project has a **Cost report** tab: the NEC monthly cost report (CEs, early warnings, payments, cashflow, other costs and the client report), saved with the project. A new cost report starts from the project's details (client, contractor, Project Manager, main Option and dates); finish the contract sums on its **Setup** tab.

Each month, update the registers with **Import register** on the Compensation events or Early warnings tab:
- drop the Excel/CSV export from CEMAR or Contract Bee, or copy the cells and press Ctrl+V; or
- **screenshots**: take a screenshot of the register (Win+Shift+S) and press Ctrl+V, or drop one or more screenshots of a long register. The text is read in your browser (Tesseract, included with the app, nothing is uploaded), the table rebuilt, and each figure read a second time on its own. Columns are matched as for Excel; check the references and figures against the screen before importing. Sharp, full-size screenshots read far better than small or compressed ones.

**Cashflow:** on the Cashflow tab, **S-curve** sets the budget and the final account forecast to a typical construction spend profile (slow start, peak about 40% through, tailing off), from the Starting Date to Completion at tender for the budget and to planned Completion for the forecast. Every month can be edited afterwards. Actual payments (from the Payments tab) replace the forecast in their months automatically, and the later months are rebalanced so the forecast still totals the anticipated final account. **Rebalance** does the same on demand, keeping the shape of the current forecast.

**Programme tab (cost report):** drop the latest programme (P6 .xer, MS Project .xml or .mpp, or a PDF) and the Contractor's planned Completion is read from it (and the contractual Completion Date, where the programme has a "Completion Date" milestone). The change is shown before anything is updated; applying it sets the planned Completion note to "As per <programme>" and keeps a list of the programmes used. The programme dates moved here from Setup.

**Report layout as issued:** the sections follow the issued Volos reports (Executive Summary, Project Overview, Anticipated Change, Cashflow, Cost Profile, CE register appendix); the Movement table is optional under Report contents. The Project Overview fits on one page with the issued rows and wording.

**Cashflow by scheme (e.g. Main Scheme / DFR):** on the Cashflow tab, enter the schemes in **Schemes** ("Main Scheme, DFR"; the first takes whatever the others don't). Each further scheme gets its own monthly forecast on the Cashflow tab and its share of the total certified on the Payments tab; the report's cashflow pages then show Budget, Final Account Forecast and Actual Payments for each scheme, with a line for each on the chart. **Split from a report…** takes each scheme's forecast and payments from a report workbook issued from Excel, without changing anything else; uploading previous reports reads the split too, and certificates uploaded later take their scheme share for the months the report covered. Valuations missing from a workbook's Valuation Overview are filled from its cashflow sheet.

**Payment certificates (PDF):** on the Payments tab, **Upload certificates (PDF)…** reads any number of payment certificates at once: the certificate number, assessment date (or the date the application / invoice was received), the date certified, the value of work done to date, retention and the total certified to date (before VAT). Each is checked (previous + this certificate = total, and each one's "previously certified" against the one before), and added to Payments or updates the valuation with the same number. The cashflow's actual payments and the report follow. It reads the Volos contract / payment certificate, the Pembrokeshire certificate of payment and the RLB recommendation for payment; scanned certificates are read with the offline text reader and flagged for checking.

**Printed report layout:** every page is one A4 sheet. Long tables (compensation events, anticipated change, the appendix registers) are split across pages with **Carried forward** totals at the foot of each page and **Brought forward** at the top of the next, and every table runs to the foot of its page so its totals sit at the bottom. The browser's own date, time and web address are replaced by a page number. Print with Destination "Save as PDF".

**CE register from CEMAR:** CEMAR's "Implemented" column is the implemented date, and its "Price" only gives a new CE its first forecast; it never overwrites the quotation, implemented value or forecast already on a CE. "From" (Contractor / Project Manager) is used for Notified by, and event types such as "(1) PM instruction changing the Scope" are shown as "60.1 (1)".

**Early warnings:** an early warning with a reply (or closed) date is closed. The register import picks up a "Reply date" / "Replied on" / "Date closed" column (a "Reply due" date is ignored). CEMAR's EW register export works as it is: "Communicated" is read as the date notified, "Reply Date" closes the early warning, "Reply Description" is the response, "Content unavailable" is left blank, and DRAFT/VOID rows are skipped, and the Early warnings tab has a **Replied** column; entering a date closes it. In a report, an early warning counts as closed only if its reply date is on or before the report date.

**Previous reports issued from Excel:** on the Reports tab, click **Upload previous reports…** and drop the workbooks (.xlsx) of the reports already issued, all at once. Each is read back into its position (CE register, valuations, cashflow, contract details and dates), checked against the anticipated total it states, and recorded as issued; the project is set to the latest one, so the next report carries on with the right movement. Where an issued report used its own "Current Forecast" figure that differs from the register, the issued figure is kept and the CEs are listed. The workbooks hold early warning counts but not the register, so import the EW register separately.

The standalone cost report app in the Dashboard folder still works on its own; projects there are not linked to this app.

## Building from source
Requires Node.js 22 or later.

```
npm install
npm run build       # desktop: creates dist/NEC Programme Review.exe
npm start           # desktop: run without packaging
npm run build:web   # web: builds ./site (try it with: node scripts/serve-web.js)
```

## Code layout
- `src/parsers/`: readers for P6 .xer, MS Project XML and PDF programmes (`pdfprog.js` rebuilds the activity table from the PDF text positions; `convert.js` turns .mpp into XML through MS Project)
- `src/analysis.js`: schedule checks, contract date checks, comparison with an earlier programme, clause 62.2 checks and findings
- `src/schedule.js`: critical path scheduler (forward and backward pass with P6 calendars, constraints and retained logic)
- `src/progress.js`: reads site diaries into progress and updates a programme to the dividing date
- `src/export/mspdi.js`: writes MS Project XML
- `src/accepted.js`: the project's Accepted Programmes over time
- `src/contracts.js`: what each NEC contract requires of a programme (clauses paraphrased)
- `src/server.js`, `src/store.js`, `src/main.js`: the local server and storage, and the .exe entry point
- `public/`: the app (`app.js`) and the report (`report.js`), shared by both versions
- `web/entry.js`: the web version's in-browser engine, which uses browser storage in place of the server
