"""Sanity checks on parsed pages. Run standalone: python scripts/validate.py"""
import json, math, sys
from collections import defaultdict
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from parse import parse_all, is_child, SEGMENTS

PARTS = SEGMENTS  # all non-total segments
ROW_TOL = 1       # brief: segments sum to total within +/-1 (INR)


def tol_row(cy, n): return ROW_TOL if cy == "INR_cr" else 1 + n // 3   # USD rounding accumulates per column
def tol_sector(cy, n): return max(2, math.ceil(n / 2))                # rounding of n rows


def check_pages(pages):
    issues = defaultdict(list)
    for p in pages:
        pe = p["period_end"].isoformat()
        grid = defaultdict(dict)  # (measure,date,cy,sector) -> seg -> val
        sr = {}
        for r in p["rows"]:
            grid[(r["measure"], r["block_date"], r["currency"], r["sector"])][r["segment"]] = r["value"]
            sr[r["sector"]] = r["sr_no"]
        # 1. segments sum to total
        for (m, d, cy, s), segs in grid.items():
            parts = [segs[k] for k in PARTS if segs.get(k) is not None]
            tot = segs.get("total")
            if tot is None or not parts: continue
            if abs(sum(parts) - tot) > tol_row(cy, len(parts)):
                issues["segments_vs_total"].append(dict(page=pe, measure=m, block=str(d), cy=cy, sector=s, sum=sum(parts), total=tot))
        # 2. sectors sum to Grand Total (children of legacy parents excluded)
        for (m, d, cy, s), segs in list(grid.items()):
            if s != "Grand Total": continue
            tops = [g for (m2, d2, cy2, s2), g in grid.items() if (m2, d2, cy2) == (m, d, cy) and s2 != "Grand Total" and not is_child(sr[s2])]
            for k in PARTS + ["total"]:
                vals = [g[k] for g in tops if g.get(k) is not None]
                if segs.get(k) is None or not vals: continue
                if abs(sum(vals) - segs[k]) > tol_sector(cy, len(vals)):
                    issues["sectors_vs_grand_total"].append(dict(page=pe, measure=m, block=str(d), cy=cy, segment=k, sum=sum(vals), grand_total=segs[k]))
        # 3. block date consistency
        b = p["blocks"]
        if not (b[0][1] == b[1][1] and b[2][1] == b[3][1] and b[0][1] < b[3][1]):
            issues["block_dates"].append(dict(page=pe, blocks=[(m, str(d)) for m, d in b]))
        # 4. Sr.No. / row count
        if len({r["sector"] for r in p["rows"]}) < 20:
            issues["few_sectors"].append(dict(page=pe))
    return issues


def spot_checks(pages):
    """Spot values from the brief (15 Nov 2026 page). Returns list of (label, expected, got)."""
    p = next((x for x in pages if x["period_end"].isoformat() == "2026-11-15"), None)
    if not p: return []
    def g(sector, measure, date, cy, seg):
        return next(r["value"] for r in p["rows"] if r["sector"] == sector and r["measure"] == measure and r["block_date"].isoformat() == date and r["currency"] == cy and r["segment"] == seg)
    return [
        ("IT net equity 1-15 Nov INR", 5080, g("Information Technology", "net", "2026-11-15", "INR_cr", "equity")),
        ("IT net equity 1-15 Nov USD", 539, g("Information Technology", "net", "2026-11-15", "USD_mn", "equity")),
        ("Fin Services total AUC INR", 2283596, g("Financial Services", "auc", "2026-11-15", "INR_cr", "total")),
        ("Grand total net 1-15 Nov INR", 92568, g("Grand Total", "net", "2026-11-15", "INR_cr", "total")),
        ("Grand total net 1-15 Nov USD", 9827, g("Grand Total", "net", "2026-11-15", "USD_mn", "total")),
    ]


def main():
    pages = parse_all()
    issues = check_pages(pages)
    ok = True
    for label, exp, got in spot_checks(pages):
        flag = "PASS" if exp == got else "FAIL"; ok &= exp == got
        print(f"{flag} spot {label}: expected {exp} got {got}")
    for k, v in issues.items():
        print(f"ISSUE {k}: {len(v)}"); ok = False
        for x in v[:8]: print("   ", x)
    print("pages:", len(pages), "ALL OK" if ok else "see issues")
    return issues


if __name__ == "__main__":
    main()
