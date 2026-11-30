# ING Space Optimizer

Tool that allocates sub-departments to office zones (clusters) under business rules
(Information Barriers, mandatory locations, co-presence, capacity) and compares several
scenarios.

## Architecture

A **static web application** of plain HTML, CSS and JavaScript, delivered as **one
self-contained HTML file** (`release/ING_Space_Optimizer.html`). Everything runs in the user's
browser:

- Excel files are read and written locally (`src/utils/spreadsheet.js`, `src/utils/zip.js`).
- The working documents are recognised and mapped locally (`src/importer/`).
- Data validation runs locally (`src/utils/dataValidator.js`).
- The optimization engine runs locally in a Web Worker (`src/engine/`).

There is no backend, no API, no database and no secret. Input data never leaves the
user's workstation, and the built page cannot connect to any server (enforced by its
Content-Security-Policy, see `tools/build.py`).

### Technologies (ING Belgium tech radar)

Only technologies on the radar's ADOPT ring are used:

| Part | Technology | Radar |
|---|---|---|
| Application code | **JavaScript**, types written as JSDoc comments | 9. JavaScript (ADOPT) |
| User interface | **Web Components** with **Lit**, the base of ING's web components | 5. ing-web (lit) (ADOPT) |
| Build script | **Python** 3 standard library (`tools/build.py`) | 15. Python (ADOPT) |
| Tests | **Python** + **Selenium WebDriver** on Chrome | 15. Python, 163. Global Selenium Grid, 57. Chrome (ADOPT) |
| Runs in | **Edge** or **Chrome** | 66. Edge, 57. Chrome (ADOPT) |
| Editor (optional) | **Visual Studio Code** | 100. Visual Studio Code (ADOPT) |

No TypeScript, no Node.js and no npm: the project has no package to install.

Everything else is part of the code base, with no external package:

- **Lit** 3.3.1 (BSD-3-Clause) is vendored in `vendor/` (its published files, unchanged).
- **Excel files**: read and written with the browser's own ZIP compression and XML parser.
  Reading follows the same rules as the `read-excel-file` library used before (checked on 35
  test workbooks), and also handles the 1904 date system of files saved by LibreOffice.
- **Charts**: plain SVG elements (`src/ui/charts.js`).
- **Icons**: the outlines of the 50 icons used, in `src/ui/icon-data.js` (from the Lucide icon
  set, ISC licence), drawn by `src/ui/icons.js`.
- **Styles**: one plain stylesheet, `src/index.css` (generated once with Tailwind CSS, now
  maintained by hand: utility class names such as `flex`, `gap-6`, `text-xs` are kept).
- **Font**: Inter (SIL Open Font License), the four weights used, in `src/assets/fonts/`.
- **Panels**: resizable / foldable panels implemented in `src/App.js`.

Each screen part is a custom element (`<ing-app>`, `<ing-data-editor>`, `<ing-heatmap-view>`…)
in `src/components/`. Components render into the light DOM (so the stylesheet applies) and
their host element is `display: contents` (`src/ui/app-element.js`).

## Develop

The source runs as is, with no build step: serve the folder with any static web server and
open `index.html` (modules cannot be loaded from `file://`). For example:

```
python -m http.server 8000      # then open http://localhost:8000/
```

`index.html` loads `src/main.js` and maps the `lit` imports to `vendor/` with an import map.

Types are written as JSDoc comments (`@type`, `@param`, `@typedef`, `@import`; shared data types
in `src/types.js`). Visual Studio Code checks them as you type, with nothing to install: its
JavaScript support reads `jsconfig.json` (type checking on, `lit` mapped to `vendor/`) and
underlines type errors in the open files.

### Build

```
python tools/build.py           # writes release/ING_Space_Optimizer.html
```

Python 3.10 or later, standard library only. The script bundles the modules reached from
`src/main.js` (and the worker's modules) into one inline script, inlines the stylesheets and
fonts, and adds the Content-Security-Policy with the script's SHA-256 hash.

### Tests

Python 3.10+ with Selenium (`pip install -r tests/requirements.txt`) and Google Chrome (the test scripts drive Chrome only; check Edge by hand). Selenium
finds the matching driver by itself; set `CHROME_BINARY` / `CHROMEDRIVER` to use a specific Chrome
or driver. Run on the single-file build:

```
python tests/test_e2e.py        # functional checks: import, samples, run, comparison, exports, panels, theme
python tests/visual_capture.py release/ING_Space_Optimizer.html <out-dir>     # 62 screenshots
python tests/visual_diff.py <reference-dir> <out-dir> <diff-dir> [threshold %] [channel tolerance]
```

The visual capture covers every screen and state in both themes; comparing two captures shows
any visual change. It was used to check each move (React to Web Components, then the removal of
every external library and tool): all 62 screens are pixel-identical.

## Distribute as a single file (no install, no server)

`python tools/build.py` writes `release/ING_Space_Optimizer.html` (about 1 MB). Users just
open it in Edge or Chrome (double-click, or from a shared folder / Teams / SharePoint):
nothing to install, no server. Scripts, styles, fonts and the optimisation worker are all
inside the file. Its security policy allows only that embedded script (by its SHA-256 hash)
and blocks every outbound connection. Rebuild and redistribute the file after any change.

Note: some corporate setups block HTML attachments in e-mail or scripts in local files;
test once on a standard workstation.

## Deploy on a web host

The same file can be served by any static web host (behind ING single sign-on), for example
as `index.html`. Recommended HTTP header on the host, in addition to the built-in policy:
`Content-Security-Policy: frame-ancestors 'self'`.

## Input files

Only `.xlsx` workbooks are supported (not legacy `.xls`).

Users drop **all their working documents at once, as they are** (several files, any sheet
order, French or English headers, title rows above the table, merged cells). For every
sheet the importer (`src/importer/`) finds the header row, what the sheet holds and which
column holds which information, then gathers the model's input data:

| Sheet holds | Typical source | Gives |
|---|---|---|
| People list | UWP_xxxx.xlsx, Simplified UWP.xlsx | sub-departments, headcount = distinct People_ID (D-01), perimeter = Work Location (D-02), latest month, business line |
| Seat capacity per cluster | Marnix list headcount capacity per zone.xlsx | zones 'Zone · Floor · Cluster' (D-05), seats, floor, building part & side (D-06), IB zone (D-03) |
| Information barrier per sub-department | Information Barriers - teams.xlsx | requires IB, 'Oui' prevails on conflicts (D-04) |
| Observed presence | Overall_CoPresence-Permanent.xlsx › Permanent_Overview | observed presence rate (D-07); days are not derived (D-08) |
| Current seating | Marnix seating plan (assumed, D-09) | current zone of each sub-department: 'stay where they are' objective, utopia placement |
| Co-presence / IB relations | pair lists, partner lists or matrices | co-presence partners, IB exclusions |
| App format (Zones, Sub-departments, Presence & preferences, Department rules) | input file exported from the editor, or a sheet filled by hand | settings the documents do not hold (days, preferences, mandatory assignments, dedicated zones…) |
| Allocation plan | allocation exported by the tool | added to the scenario comparison |

The *Review mapping* dialog shows where each piece of information was found
(file › sheet › column) or that it is missing, lets the user change what a sheet holds,
its header row and any column, sets the perimeter and the business line → family table,
and lists the checks raised (conflicts, unmatched names, rows skipped).
Personal data columns (names, e-mails, gender, language, supervisor…) are never read;
People IDs are only counted. Matching across files uses Department + Sub-department, then
the sub-department or team name alone when it is unique.

### Sample data

*Valid Data* and *Data with Errors* load dummy working documents shaped like the real inputs
(`src/data/sampleSources.js`: UWP and Simplified UWP people lists, Marnix capacity per cluster,
IB list, current seating plan, presence overview with co-presence and IB relations, presence days,
preferred zones and department rules filled in by hand). All names and figures are invented; generation is deterministic. They go
through the same import as uploaded files, so the mapping review, the checks and the
*Raw input files* viewer (data editor) all work on them. The same files, as .xlsx, are in
`docs/sample-working-documents/` to try the upload itself.
