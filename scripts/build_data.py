"""Build processed data for the site:  python scripts/build_data.py [--fetch]

Pipeline: (optional fetch) -> parse cached HTML -> validate -> dedupe overlapping blocks ->
write data/fpi_sector_long.csv, data/fpi_sector.json, data/meta.json, data/top10_others_debt.json,
data/validation_report.json (and copies to public/data for the front end).

Dedup rule (see README): each (period, measure) is taken from the page *published for that period*
('own'); if that page is missing it is taken from the earliest later page that repeats it
('repeat'). Other copies in the same sector scheme are compared and any disagreement is reported.
"""
import calendar, csv, datetime as dt, json, shutil, subprocess, sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
from parse import parse_all, is_child, SEGMENTS
from validate import check_pages, spot_checks

DATA = ROOT / "data"
BSE_FROM = dt.date(2022, 4, 30)
GROUPS = {  # compact front-end groups (derived: sums of non-null parts)
    "equity": ["equity"], "debt": ["debt_general", "debt_vrr", "debt_far"], "hybrid": ["hybrid"],
    "mf": ["mf_equity", "mf_debt", "mf_hybrid", "mf_solution", "mf_other"], "aif": ["aif"], "total": ["total"],
}
GROUP_ORDER = list(GROUPS)


def expected_periods(a, b):
    y, m = a.year, a.month
    out = []
    while (y, m) <= (b.year, b.month):
        for d in (15, calendar.monthrange(y, m)[1]):
            p = dt.date(y, m, d)
            if a <= p <= b: out.append(p)
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def main():
    if "--fetch" in sys.argv:
        subprocess.check_call([sys.executable, str(ROOT / "scripts" / "fetch.py")])
    pages = parse_all()
    issues = check_pages(pages)
    spots = spot_checks(pages)

    # ---- dedupe ----
    by_key = defaultdict(list)  # (block_date, measure) -> [(page_period, scheme, {(sector,cy,seg):val}, sr)]
    for p in pages:
        scheme = "bse24" if p["period_end"] >= BSE_FROM else "legacy"
        blocks = defaultdict(dict); sr = {}
        for r in p["rows"]:
            blocks[(r["block_date"], r["measure"])][(r["sector"], r["currency"], r["segment"])] = r["value"]
            sr[r["sector"]] = r["sr_no"]
        for (d, m), vals in blocks.items():
            by_key[(d, m)].append((p["period_end"], scheme, vals, sr))
    canon, conflicts, provenance = {}, [], {}
    for (d, m), cands in sorted(by_key.items()):
        cands.sort(key=lambda c: (c[0] != d, c[0]))  # own page first, else earliest repeat
        src = cands[0]
        canon[(d, m)] = src
        provenance[(d, m)] = "own" if src[0] == d else "repeat"
        for other in cands[1:]:
            if other[1] != src[1]: continue
            for k, v in src[2].items():
                o = other[2].get(k)
                if v is not None and o is not None and v != o:
                    conflicts.append(dict(period=d.isoformat(), measure=m, sector=k[0], currency=k[1], segment=k[2],
                                          canonical=v, canonical_page=src[0].isoformat(), repeat=o, repeat_page=other[0].isoformat()))
    periods = sorted({d for d, _ in canon})
    fx = {}
    for p in pages:
        for k, v in p["fx"].items(): fx.setdefault(k, v)

    # ---- long CSV ----
    with open(DATA / "fpi_sector_long.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f); w.writerow(["period_end", "sector", "scheme", "is_subsector", "measure", "currency", "segment", "value", "source"])
        for (d, m), (pg, scheme, vals, sr) in sorted(canon.items(), key=lambda x: (x[0][0], x[0][1])):
            for (s, cy, seg), v in vals.items():
                w.writerow([d.isoformat(), s, scheme, int(is_child(sr[s])), "net_investment" if m == "net" else "auc", cy, seg, "" if v is None else v, provenance[(d, m)]])

    # ---- compact JSON ----
    pidx = {d: i for i, d in enumerate(periods)}
    sectors, sec_meta = [], {}
    out = {"net": {"inr": {}, "usd": {}}, "auc": {"inr": {}, "usd": {}}}
    for (d, m), (pg, scheme, vals, sr) in canon.items():
        for (s, cy, seg), v in vals.items():
            key = (s, scheme)
            if key not in sec_meta:
                sec_meta[key] = dict(name=s, scheme=scheme, sub=is_child(sr[s]), total=(s == "Grand Total")); sectors.append(key)
    sec_names = {}
    for k in sectors:  # unique ids
        sec_names[k] = k[0] if k[0] != "Grand Total" else "Grand Total"
    order = {k: i for i, k in enumerate(sectors)}
    for (d, m), (pg, scheme, vals, sr) in canon.items():
        for cy_key, cy in (("inr", "INR_cr"), ("usd", "USD_mn")):
            tgt = out[m][cy_key]
            for s in {k[0] for k in vals}:
                row = tgt.setdefault(f"{scheme}|{s}", [None] * len(periods))
                rec = []
                for g in GROUP_ORDER:
                    parts = [vals.get((s, cy, seg)) for seg in GROUPS[g]]
                    parts = [x for x in parts if x is not None]
                    rec.append(sum(parts) if parts else None)
                row[pidx[d]] = rec
    miss_net = lambda: None
    doc = dict(
        groups=GROUP_ORDER, periods=[d.isoformat() for d in periods],
        sectors=[dict(id=f"{k[1]}|{k[0]}", name=k[0], scheme=k[1], sub=sec_meta[k]["sub"], total=sec_meta[k]["total"]) for k in sectors],
        provenance={m: {d.isoformat(): provenance[(d, m)] for d in periods if (d, m) in provenance} for m in ("net", "auc")},
        net=out["net"], auc=out["auc"])
    (DATA / "fpi_sector.json").write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")

    # ---- missing fortnights ----
    exp = expected_periods(periods[0], periods[-1])
    have_net = {d for d, m in canon if m == "net"}; have_auc = {d for d, m in canon if m == "auc"}
    missing = [dict(period_end=p.isoformat(), net_investment=p in have_net, auc=p in have_auc,
                    page_published=p in {x["period_end"] for x in pages}) for p in exp if p not in {x["period_end"] for x in pages}]

    meta = dict(
        source="https://www.fpi.nsdl.co.in/web/StaticReports/Fortnightly_Sector_wise_FII_Investment_Data/",
        date_range=[periods[0].isoformat(), periods[-1].isoformat()], pages_parsed=len(pages), periods=len(periods),
        last_updated=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        latest_page=pages[-1]["period_end"].isoformat(),
        fx_rbi_end_of_period={k: v for k, v in sorted(fx.items())},
        sector_scheme_changes=[{"from": "2019-05-15", "scheme": "legacy"}, {"from": BSE_FROM.isoformat(), "scheme": "bse24"}],
        missing_fortnights=missing, groups=GROUPS,
        notes=sorted({n for p in pages for n in p["notes"]})[:6])
    (DATA / "meta.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    top = {p["period_end"].isoformat(): p["top10"] for p in pages if p["top10"]}
    (DATA / "top10_others_debt.json").write_text(json.dumps(top, separators=(",", ":")), encoding="utf-8")
    report = dict(spot_checks=[dict(label=a, expected=b, got=c, ok=b == c) for a, b, c in spots],
                  issues={k: v for k, v in issues.items()}, dedup_conflicts=conflicts,
                  counts={k: len(v) for k, v in issues.items()} | {"dedup_conflicts": len(conflicts)})
    (DATA / "validation_report.json").write_text(json.dumps(report, indent=1, default=str), encoding="utf-8")
    pub = ROOT / "public" / "data"
    if (ROOT / "public").exists():
        pub.mkdir(parents=True, exist_ok=True)
        for n in ("fpi_sector.json", "meta.json", "top10_others_debt.json", "fpi_sector_long.csv"): shutil.copy(DATA / n, pub / n)
    print(f"pages {len(pages)}, periods {len(periods)} ({periods[0]}..{periods[-1]}), sectors {len(sectors)}")
    print("spot checks:", all(b == c for _, b, c in spots), "| issues:", report["counts"])
    print("missing fortnights (no page):", len(missing), "- of which AUC recoverable:", sum(x["auc"] for x in missing), "net recoverable:", sum(x["net_investment"] for x in missing))


if __name__ == "__main__":
    main()
