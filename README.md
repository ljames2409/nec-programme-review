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
1. Drop in the submitted programme. Supported formats:
   - Primavera P6 .xer
   - MS Project .xml
   - MS Project .mpp, converted automatically by the copy of MS Project installed on the PC (desktop only)
   - **PDF** printed from P6, MS Project or Asta. The activity table (IDs, names, durations, dates, float) is read from the PDF text in your browser. A PDF has no logic links, so those checks show as N/A; a scanned (image) PDF can't be read.
2. Choose the type of submission:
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

Use **Save as PDF** to print it, or **Copy response** to paste it into CEMAR.

Projects and reviews are saved in a `data` folder next to the .exe.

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
- `src/contracts.js`: what each NEC contract requires of a programme (clauses paraphrased)
- `src/server.js`, `src/store.js`, `src/main.js`: the local server and storage, and the .exe entry point
- `public/`: the app (`app.js`) and the report (`report.js`), shared by both versions
- `web/entry.js`: the web version's in-browser engine, which uses browser storage in place of the server
