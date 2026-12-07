"""Extract FPI holdings by market-cap decile from the NSE 'India Ownership Tracker' PDF.

Tables used (NSE-listed universe, source CMIE Prowess / NSE EPR; deciles re-ranked by market cap each quarter):
  Table 20  value held by FPIs per decile (Rs lakh crore)
  Table 21  decile share of FPI portfolio (%)
  Table 22  market cap of NSE-listed companies per decile (Rs lakh crore)
Output: data/ownership_deciles.json.  These are HOLDINGS (stock), not flows.
Usage: python scripts/parse_nse_ownership.py [path-to-pdf]
"""
import json, re, sys
from pathlib import Path
import pdfplumber, requests

ROOT = Path(__file__).resolve().parent.parent
URL = "https://nsearchives.nseindia.com//web/mediaattachment/2026-08/India_Ownership_Report_June_2026_20260818113541.pdf"
PDF = ROOT / "data" / "raw" / "nse" / "India_Ownership_Report_June_2026.pdf"
NQ = 17  # Jun FY23 .. Jun FY27 (Jun 2022 .. Jun 2026)


def quarters(n=NQ):
    out, y, m = [], 2022, 6
    for _ in range(n):
        out.append(f"{y}-{m:02d}-{30 if m in (6, 9) else 31}")
        m += 3
        if m > 12: m, y = 3, y + 1
    return out


def grab(text, title_prefix):
    i = text.index(title_prefix)
    rows = {}
    for line in text[i:].split("\n")[1:]:
        m = re.match(r"^(\d{1,2})\s+((?:-?\d+\.\d\s*){%d})$" % NQ, line.strip())
        if m: rows[int(m[1])] = [float(x) for x in m[2].split()]
        if len(rows) == 10: break
    assert sorted(rows) == list(range(1, 11)), (title_prefix, sorted(rows))
    return rows


def main():
    pdf_path = Path(sys.argv[1]) if len(sys.argv) > 1 else PDF
    if not pdf_path.exists():
        pdf_path.parent.mkdir(parents=True, exist_ok=True)
        pdf_path.write_bytes(requests.get(URL, headers={"User-Agent": "fpi-dashboard-research/0.1"}, timeout=120).content)
    with pdfplumber.open(pdf_path) as pdf:
        pages = {i + 1: (p.extract_text() or "") for i, p in enumerate(pdf.pages) if 64 <= i + 1 <= 69}
    full = "\n".join(pages.values())
    out = dict(
        source=URL, report="NSE India Ownership Tracker, Q1 FY27 (June 2026), Tables 20-22", data_note="Holdings (stock) by market-cap decile of NSE-listed companies; not flows. Deciles are re-ranked by market cap every quarter.",
        quarters=quarters(), held_inr_lakh_cr=grab(full, "Table 20:"), share_of_fpi_portfolio_pct=grab(full, "Table 21:"), universe_mcap_inr_lakh_cr=grab(full, "Table 22:"))
    for k in ("held_inr_lakh_cr", "universe_mcap_inr_lakh_cr"): out[k + "_total"] = [round(sum(out[k][d][q] for d in range(1, 11)), 1) for q in range(NQ)]
    (ROOT / "data" / "ownership_deciles.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    t = out["held_inr_lakh_cr_total"]
    print("FPI total held (lakh cr) first/last:", t[0], t[-1], "| decile1 share last:", out["share_of_fpi_portfolio_pct"][1][-1])


if __name__ == "__main__":
    main()
