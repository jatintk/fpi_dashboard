# Project brief: FPI sector-wise investment dashboard (website)

Build a static, interactive website that visualises India's fortnightly sector-wise Foreign Portfolio Investor (FPI/FII) data published by NSDL. Start by scraping and cleaning the data into JSON/CSV. Then build the front end on top of it.

## 1. Data source

- Example report page (latest at time of writing, fortnight ending 15 Nov 2026):
  `https://www.fpi.nsdl.co.in/web/StaticReports/Fortnightly_Sector_wise_FII_Investment_Data/FIIInvestSector_Nov152026.html`
- Each fortnight is a separate static HTML page. The pattern is `FIIInvestSector_<Mon><DD><YYYY>.html`.
  - `<Mon>` is the three-letter month (Jan, Feb, ... Dec).
  - `<DD>` is `15` or the last day of the month (28/29/30/31).
  - `<YYYY>` is the four-digit year.
  - Examples: `Oct312026`, `Nov152024`.
- Pages for 31 Oct 2026 and 15 Nov 2024 are confirmed to load with the same layout. The page index is not linked from the report pages. Generate candidate URLs from the pattern and skip 404s.
- Be polite when scraping. Use a descriptive User-Agent, keep to 1–2 requests per second, and cache raw HTML in `data/raw/` so the site is never re-fetched needlessly.
- Check how far back the series goes. Probe a few dates (for example Dec 2019, Dec 2021, Dec 2023) to see where pages start and whether the layout differs.

## 2. Page structure (how to parse)

Each page has one big table with a multi-level header.

**Four period blocks, left to right:**

1. AUC at the start of the fortnight, which is the previous period end (for example "AUC as on October 31, 2026")
2. Net investment in the previous fortnight (for example "Oct 16-31, 2026")
3. Net investment in the current fortnight (for example "Nov 01-15, 2026")
4. AUC at the current period end (for example "AUC as on November 15, 2026")

**Each block has two currency sub-blocks:** `INR Cr.` then `USD Mn`.

**Each currency sub-block has 12 columns in this order:**

`Equity | Debt General Limit | Debt VRR | Debt-FAR | Hybrid | MF Equity | MF Debt General Limit | MF Hybrid | MF Solution oriented | MF Other | AIF | Total`

That makes 4 blocks × 2 currencies × 12 columns = 96 numeric columns per row. The first two columns are `Sr. No.` and `Sectors`.

**Rows:**

- 24 sectors:
  - Automobile and Auto Components
  - Capital Goods
  - Chemicals
  - Construction
  - Construction Materials
  - Consumer Durables
  - Consumer Services
  - Diversified
  - Fast Moving Consumer Goods
  - Financial Services
  - Forest Materials
  - Healthcare
  - Information Technology
  - Media, Entertainment & Publication
  - Metals & Mining
  - Oil, Gas & Consumable Fuels
  - Power
  - Realty
  - Services
  - Telecommunication
  - Textiles
  - Utilities
  - Sovereign
  - Others
- A final `Grand Total` row.

**Below the table:**

- A "Top 10 companies under Others category in Debt" table.
- The RBI reference FX rates used for conversion.
- Methodology notes.

Parse these too. The FX rate is end-of-period, so keep it as metadata.

**Parsing quirks:**

- Numbers use the **Indian digit grouping** (`4,74,488` = 474488). Strip commas and parse as ints.
- Negative values use a leading `-`. Treat empty or `-` cells as 0 or null, and document which.
- Column sets differ in older pages. Per the notes on the page:
  - Debt VRR is included from 30 Apr 2020.
  - Debt-FAR, Mutual Funds and AIF AUC are included from 31 Aug 2024.
  - Net investment for those segments is included from 15 Sep 2024.
  - The sector classification changed to the BSE common structure from 30 Apr 2022.
  - Map by header text, not by fixed column position. Missing columns become null.
- The 24-sector list may change over time. Match sector names across periods with a normalisation step, and flag any that do not match.
- Use `lxml` or BeautifulSoup. If the table markup is awkward, flatten the multi-level header into keys like `net_current.inr.equity`.

## 3. Data model

Long-format tidy table, one row per (period_end, sector, block, currency, segment):

| field | example |
|---|---|
| `period_end` | `2026-11-15` |
| `sector` | `Information Technology` |
| `measure` | `net_investment` or `auc` |
| `currency` | `INR_cr` or `USD_mn` |
| `segment` | `equity`, `debt_general`, `debt_vrr`, `debt_far`, `hybrid`, `mf_equity`, `mf_debt`, `mf_hybrid`, `mf_solution`, `mf_other`, `aif`, `total` |
| `value` | `5080` |

Deduplicate the overlapping blocks. Each page repeats the previous fortnight's net investment and AUC, so keep one canonical value per (period, sector, measure, segment). Warn if the repeated value disagrees across pages, since NSDL may revise figures.

Export these files:

- `data/fpi_sector_long.csv`
- `data/fpi_sector.json`, a compact version for the front end, with equity, debt and total per sector per fortnight
- `data/meta.json`, with the FX rates, the date range and the last updated time

**Sanity checks (must pass before building the UI):**

- The segments sum to `total` per row. Allow ±1 for rounding.
- The 24 sector rows sum to `Grand Total`.
- Previous AUC + net investment is roughly the current AUC. It will not be exact because of price movements, so do not assert equality.
- Spot check against the 15 Nov 2026 page:
  - Information Technology, net investment 1–15 Nov 2026, equity: **5,080 INR Cr** (539 USD Mn).
  - Financial Services, total AUC at 15 Nov 2026: **22,83,596 INR Cr**.
  - Grand Total net investment 1–15 Nov 2026: **92,568 INR Cr** (9,827 USD Mn). This figure is mostly the "Others" category.

## 4. The website

**Stack:** a static site that can be hosted anywhere. Vite + React + TypeScript with D3, or ECharts, or Observable Plot. Keep the data in static JSON. No backend is required. Tailwind is fine for styling. The site must work offline once built.

**Pages and visuals:**

1. **Overview**
   - KPI tiles for the latest fortnight: total net investment, equity net investment, debt net investment, and total AUC. Show the change against the previous fortnight.
   - A diverging horizontal bar chart of net investment by sector for the selected fortnight, sorted. Inflows are one colour, outflows another.
   - A treemap of AUC by sector, sized by AUC and coloured by net flow direction.

2. **Trends**
   - Net investment over time, as a bar series by fortnight with a cumulative line.
   - A sector picker with multi-select and small multiples.
   - A toggle between INR Cr and USD Mn, and between fortnightly and monthly aggregation.

3. **Sector heatmap**
   - Rows are sectors and columns are fortnights. Cells are net investment, on a diverging colour scale centred at 0.
   - Hover shows the exact value.
   - Click a row to open the sector detail.

4. **Sector detail**
   - AUC over time.
   - Net investment over time.
   - A segment breakdown (equity, debt, hybrid, MF, AIF) as a stacked bar.
   - A share-of-total-AUC line.

5. **Compare**
   - Two to four sectors side by side, with the same metrics.

6. **About / methodology**
   - The source link, the notes from section 2, the FX note, and data caveats such as the segments added in 2020 and 2024, and the BSE classification from April 2022.
   - The data last updated date.

**Global controls:** date range slider, the INR/USD toggle, a segment filter (All / Equity / Debt / Hybrid / MF / AIF), and CSV download of the currently filtered data.

**Design guidance:**

- Clean, financial-dashboard look. Light and dark themes.
- Colour-blind-safe diverging palette for inflow/outflow, such as blue/orange. Do not rely on red/green alone.
- Always label units (INR Cr, USD Mn).
- Format numbers with the Indian grouping (lakh/crore) when the unit is INR, with a compact option such as "₹5.3 L Cr".
- Responsive, with the charts usable at mobile widths.
- Accessible: keyboard focus, ARIA labels on charts, and tooltips that do not depend on hover alone.

## 5. Project layout

```
fpi-dashboard/
  scripts/
    fetch.py        # generate URLs, download, cache raw HTML
    parse.py        # HTML -> tidy rows
    validate.py     # sanity checks above
    build_data.py   # produce JSON/CSV for the site
  data/raw/         # cached HTML (gitignored)
  data/             # processed outputs
  src/              # front end
  README.md
```

## 6. Deliverables and acceptance criteria

- A README with setup, how to refresh the data, and how to build and deploy.
- A single command to refresh the data (`python scripts/build_data.py`) and a single command to build the site.
- All validation checks pass, or each failure is documented in the README with a reason.
- The site shows the full available history, with no gaps unexplained. List missing fortnights in the About page.
- Every chart reads from the processed JSON, not hardcoded numbers.
- Take screenshots of each page at desktop and mobile widths and check them before finishing.

## 7. Suggested order of work

1. Probe the URL range and find the earliest page. Report the layout variants.
2. Write and test the parser on 3–4 pages from different eras, including 2020, 2022, 2024 and 2026.
3. Backfill all periods and run validation.
4. Build the Overview page first, then Trends, then the rest.
5. Polish, test, and write the README.

Ask before making any change that alters how a figure is defined, such as dropping a segment or changing how the overlapping blocks are deduplicated.
