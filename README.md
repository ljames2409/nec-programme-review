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
Enter:
- the project details and form of contract: NEC4 ECC, NEC3 ECC, NEC4 ECS, NEC4 TSC or NEC4 PSC
- the main Option
- the contract dates: Starting Date, Completion Date, access dates, Key Dates and (with X5) sections
- what the Scope requires of the programme: file format, resource loading, narrative and the longest activity allowed

### Review tab
1. Drop in the submitted programme. Supported formats:
   - Primavera P6 .xer
   - MS Project .xml
   - MS Project .mpp, converted automatically by the copy of MS Project installed on the PC
2. Choose first (clause 31) or revised (clause 32).
3. For a revised programme, add the Accepted Programme to compare against.
4. Click **Run review**.

PDF and Asta .pp files can't be checked; ask for the native file.

### The report
It covers:
- the recommendation, with reasons tied to the four grounds in clause 31.3
- a written summary
- the contract dates
- the clause 31.2 (and 32.1) checklist
- schedule checks: logic, leads and lags, constraints, float, durations, invalid dates and the critical path
- changes since the Accepted Programme
- findings, each with an action, and the actions required before resubmission
- a draft response to the Contractor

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
- `src/parsers/`: readers for P6 .xer and MS Project XML (`convert.js` turns .mpp into XML through MS Project)
- `src/analysis.js`: schedule checks, contract date checks, Accepted Programme comparison and findings
- `src/contracts.js`: what each NEC contract requires of a programme (clauses paraphrased)
- `src/server.js`, `src/store.js`, `src/main.js`: the local server and storage, and the .exe entry point
- `public/`: the app (`app.js`) and the report (`report.js`), shared by both versions
- `web/entry.js`: the web version's in-browser engine, which uses browser storage in place of the server
