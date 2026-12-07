# India FPI sector-wise investment dashboard

Static, offline-capable dashboard (Vite + React + TypeScript + D3) for NSDL's fortnightly sector-wise FPI data,
plus the Python pipeline that scrapes, parses, validates and exports it. Spec: `CLAUDE_CODE_BRIEF.md`.

```
scripts/fetch.py                generate candidate URLs, download politely (1 req/s), cache raw HTML in data/raw/
scripts/parse.py                HTML -> tidy rows (maps columns by header text, not position)
scripts/validate.py             sanity checks + spot checks against the brief
scripts/build_data.py           dedupe overlapping blocks, write data/*.csv|json, run validation
scripts/parse_nse_ownership.py  NSE ownership PDF -> FPI holdings by market-cap decile
scripts/build_indices.py        user-downloaded BSE/NSE index CSVs -> data/sector_indices.json
data/                           processed outputs (fpi_sector_long.csv, fpi_sector.json, meta.json, top10_others_debt.json,
                                validation_report.json, ownership_deciles.json, sector_indices.json)
src/                            front end (charts are plain SVG + d3 scales; every chart reads the JSON in data/)
```

## Setup

```powershell
python -m venv .venv                      # Python deps live in a project-local venv
.venv\Scripts\python -m pip install lxml beautifulsoup4 requests pdfplumber
npm install
```

## Refresh the data

```powershell
.venv\Scripts\python scripts\fetch.py            # new pages only; add --retry-missing to re-probe known gaps
.venv\Scripts\python scripts\build_data.py       # parse + validate + export (add --fetch to run fetch.py first)
```

`build_data.py` prints validation results and rewrites `data/validation_report.json`. Missing pages are remembered in
`data/raw/_missing.json` so they are not re-requested.

## Build and deploy the site

```powershell
npm run build        # type-check + production build into dist/ (data is bundled; no backend, no network at runtime)
npm run preview      # local check at http://localhost:4173
```

`dist/` uses relative asset paths (`base: './'`), so it can be hosted from any static host or sub-path. It is a module
script, so open it through a web server (not `file://`).

## What was found about the source

* **Continuous coverage only starts in Sep 2020.** Before that NSDL has just two isolated pages (15 May 2019 and 31 May 2020).
  After that, Jun-Jul (and Aug in 2021) of 2021, 2022, 2024, 2025 and Jun 2026 are missing. In total **51 fortnight-ends
  between the first and last period have no page** (full list on the About page and in `data/meta.json`). A retry pass
  returned the same result, so they are not transient errors. For 8 of them the *next* page repeats the missing period,
  so those values are recovered (marked `source = repeat` in the CSV).
* NSDL's server answers missing pages with HTTP 200 and a "Request Rejected" body, so the fetcher checks the body, not the status code.
* Three layouts: 2019-Apr 2020 (Equity, Debt, Hybrid, Total; Western digit grouping), Apr 2020-Aug 2024 (adds Debt VRR),
  Aug 2024+ (adds Debt-FAR, 5 mutual-fund columns, AIF).
* **Sector scheme changes on 30 Apr 2022**: before it, ~45 rows in a hierarchy (sub-sectors such as Banks or Airlines carry
  Sr. No. like `2a`, `32 b`; footnote digits are glued to names such as `Utilities 3`); after it, the 24 BSE sectors.

## Decisions and conventions

* Empty or `-` cells -> **null** (distinct from a reported 0). Segments that do not exist yet are null, not zero.
* Sector names are cleaned (footnote digit stripped, whitespace collapsed). Across the 2022 change sectors are matched by
  **exact name only**; unmatched names are listed on the About page. No legacy-to-BSE mapping was invented.
* Legacy sub-sector rows are flagged `is_subsector=1` and excluded from totals checks and from the Overview/Heatmap.
* **Dedup:** one canonical value per (period, sector, measure, segment, currency): the figure from the page published for
  that period; if that page is missing, from the earliest later page that repeats it. Other same-scheme copies are compared
  and disagreements go to `validation_report.json -> dedup_conflicts`.
* Front-end `fpi_sector.json` groups segments: debt = general + VRR + FAR; mf = sum of the five MF columns.
  The long CSV keeps all 12 original segments.

## Validation status

Spot checks from the brief all pass (IT net equity 5,080 Cr / 539 Mn; Financial Services total AUC 22,83,596 Cr; Grand Total
net 92,568 Cr / 9,827 Mn on 15 Nov 2026). Remaining failures are in NSDL's own published numbers, not parser errors:

| check | failures | where |
|---|---|---|
| segments sum to total (+/-1 INR) | 18 | e.g. Grand Total +/-2 in May 2022; Automobile AUC Oct 2022 off by 10; Financial Services AUC Nov 2022 |
| 24 sectors sum to Grand Total | 4 | AUC total Oct 2022 (14 Cr), net total Dec 2022 (90 Cr), USD debt Jan 2023 |
| repeated block differs from original | 323 cells (255 beyond +/-2) | mostly Nov 2021 net (e.g. Realty 3,893.22 vs 84, decimals on the original page) and Jul-Nov 2023 revisions |

USD checks use looser tolerances because every USD cell is rounded separately.

## Overview ranking

The Overview has a 6-month sector ranking: sum of net investment over the 6 months ending at the selected fortnight, honouring the
segment and currency filters, ranked from most preferred to most sold, with rank movement vs the prior 6 months and an optional
"% of opening AUC" ranking. It warns when fortnights in the window are missing.

## Cap-decile page (NSE data)

NSDL has no market-cap split, so the *Cap deciles* page uses NSE's India Ownership Tracker (Jun 2026, Tables 20-22):
FPI **holdings** (not flows) by market-cap decile, quarterly Jun 2022 - Jun 2026. `scripts/parse_nse_ownership.py` downloads the PDF
into `data/raw/nse/` (needs `pdfplumber`) and writes `data/ownership_deciles.json`. To extend or update, point it at a newer
edition (the layout is assumed unchanged; the script asserts 10 deciles x 17 quarters). Decile 1 is about the largest 250 companies, so
it is *not* SEBI "large cap"; SME is not covered.

## Sector indices (optional)

BSE sector indices are the default match for NSDL's BSE-based sectors; NSE indices fill gaps (mapping and match quality in
`data/indices/sector_index_mapping.csv`, editable). Download each index's history as CSV yourself from the
[BSE Index Archive](https://bseindia.com/indices/IndexArchiveData.html) / [niftyindices.com](https://niftyindices.com/reports)
into `data/indices/` (file name must start with the index name, e.g. `BSE AUTO.csv`; needs Date and Close columns), then run:

```powershell
.venv\Scripts\python scripts\build_indices.py   # prints which files are still missing, writes data/sector_indices.json
npm run build
```

With files loaded, the index (rebased to 100, right axis) appears beside net investment on Trends small multiples and Sector detail,
and the Overview ranking gets an "Index 6m" column. With none loaded the site simply shows no index. Check BSE / NSE terms before redistributing the data.

## Known limitations

* Heatmap/trends for sectors that were renamed in 2022 have a visible break (marked on charts).
* The legacy "Total Financial Services" is not equal to the BSE "Financial Services".
* Keyboard users: charts take Left/Right arrows to read values; bar and treemap items are focusable (Enter opens the sector);
  heatmap rows are buttons (Left/Right reads values by fortnight).
