"""Parse one cached NSDL fortnightly sector-wise HTML page into tidy rows.

Mapping is by header text (group row + leaf row), never by fixed column position.
Empty / '-' cells -> None (null), distinct from a reported 0. Indian ('4,74,488')
and Western ('156,798') digit grouping both parse by stripping commas.
"""
import datetime as dt, re, sys
from pathlib import Path
from bs4 import BeautifulSoup

MONTHS = {m: i + 1 for i, m in enumerate(["January","February","March","April","May","June","July","August","September","October","November","December"])}
SEGMENTS = ["equity","debt_general","debt_vrr","debt_far","hybrid","mf_equity","mf_debt","mf_hybrid","mf_solution","mf_other","aif"]
CURRENCY = {"inr": "INR_cr", "usd": "USD_mn"}


def num(s):
    s = s.replace(",", "").replace("\xa0", " ").strip()
    if s in ("", "-", "--", "NA", "N.A."): return None
    try:
        return int(s)
    except ValueError:
        return float(s)


def txt(c): return re.sub(r"\s+", " ", c.get_text(" ", strip=True)).strip()


def segment(group, leaf):
    g, l = (group or "").lower(), leaf.lower()
    if l == "total": return "total"
    if l.startswith("debt vrr"): return "debt_vrr"
    if l.startswith("debt-far") or l.startswith("debt far"): return "debt_far"
    if g.startswith("mutual"):
        if l.startswith("equity"): return "mf_equity"
        if l.startswith("debt"): return "mf_debt"
        if l.startswith("hybrid"): return "mf_hybrid"
        if l.startswith("solution"): return "mf_solution"
        if l.startswith("other"): return "mf_other"
    elif g.startswith("alternative") or l == "aif": return "aif"
    elif l.startswith("equity"): return "equity"
    elif l.startswith("debt"): return "debt_general"
    elif l.startswith("hybrid"): return "hybrid"
    raise ValueError(f"unmapped column group={group!r} leaf={leaf!r}")


def parse_block_label(label):
    m = re.search(r"AUC as on\s+([A-Za-z]+)\s+(\d+),\s*(\d{4})", label)
    if m: return "auc", dt.date(int(m[3]), MONTHS[m[1]], int(m[2]))
    m = re.search(r"([A-Za-z]+)\s+(\d+)\s*-\s*(\d+),\s*(\d{4})", label)
    if m and label.lower().startswith("net"): return "net", dt.date(int(m[4]), MONTHS[m[1]], int(m[3]))
    raise ValueError(f"unparsed block label {label!r}")


def expand(cells):
    out = []
    for c in cells:
        out += [txt(c)] * int(c.get("colspan") or 1)
    return out


def clean_sector(s):
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"\s+\d$", "", s)  # footnote markers e.g. 'Utilities 3', 'Others 4'
    return s


def parse_file(path):
    soup = BeautifulSoup(Path(path).read_text(encoding="utf-8"), "lxml")
    tables = soup.find_all("table")
    main = next(t for t in tables if "Sr. No." in t.get_text())
    trs = main.find_all("tr")
    leaf_i = next(i for i, r in enumerate(trs) if txt(r.find_all(["td", "th"])[0]) == "Sr. No.")
    blk = expand(trs[0].find_all(["td", "th"]))
    cur = expand(trs[1].find_all(["td", "th"]))
    leaf = expand(trs[leaf_i].find_all(["td", "th"]))
    grp = expand(trs[2].find_all(["td", "th"])) if leaf_i == 3 else [""] * len(leaf)
    n = len(leaf)
    assert len(blk) == len(cur) == len(grp) == n, (len(blk), len(cur), len(grp), n)
    cols = {}
    blocks = []
    for j in range(2, n):
        measure, date = parse_block_label(blk[j])
        if (measure, date) not in blocks: blocks.append((measure, date))
        cy = CURRENCY["inr" if "INR" in cur[j] else "usd"]
        cols[j] = (measure, date, cy, segment(grp[j], leaf[j]))
    assert len(blocks) == 4, blocks
    period_end = blocks[-1][1]
    rows = []
    for r in trs[leaf_i + 1:]:
        tds = r.find_all("td")
        if len(tds) != n: continue
        vals = [txt(t) for t in tds]
        name = clean_sector(vals[1])
        if not name: continue
        for j, (measure, date, cy, seg) in cols.items():
            rows.append(dict(page_period=period_end, sector_raw=vals[1], sector=name, sr_no=vals[0], measure=measure,
                             block_date=date, currency=cy, segment=seg, value=num(vals[j])))
    # FX
    fx = {}
    for t in tables:
        if "RBI reference rate" in t.get_text():
            s = t.get_text(" | ", strip=True)
            for m in re.finditer(r"((?:AUC as on|Net Investment)[^|]*?)\s*\|\s*([\d.]+)", s):
                fx[m[1].strip()] = float(m[2])
            break
    fx_by_date = {}
    for lab, v in fx.items():
        try: fx_by_date[parse_block_label(lab)[1].isoformat()] = v
        except ValueError: pass
    # Top-10 'Others' in Debt
    top10 = None
    for t in tables:
        if "Companies" in t.get_text() and "Sr. No." in t.get_text() and t is not main:
            hdr = [txt(c) for c in t.find_all("tr")[0].find_all(["td", "th"])]
            dates = [re.search(r"As on ([A-Za-z]+ \d+, \d{4})", h) for h in hdr]
            dates = [dt.datetime.strptime(d[1], "%B %d, %Y").date().isoformat() for d in dates if d]
            comp = []
            for r in t.find_all("tr")[1:]:
                c = [txt(x) for x in r.find_all("td")]
                if len(c) == 5 and c[0].isdigit():
                    comp.append(dict(rank=int(c[0]), company=c[1], value=num(c[2]), company_other=c[3], value_other=num(c[4])))
                elif c and c[0] == "Total":
                    comp.append(dict(rank=None, company="Total", value=num(c[1]), company_other="Total", value_other=num(c[2])))
            top10 = dict(dates=dates, rows=comp)
            break
    notes = [txt(t) for t in tables if t is not main and txt(t).startswith("Note")]
    return dict(period_end=period_end, blocks=blocks, rows=rows, fx=fx_by_date, top10=top10, notes=notes)


if __name__ == "__main__":
    for p in sys.argv[1:]:
        d = parse_file(p)
        print(p, d["period_end"], [(m, x.isoformat()) for m, x in d["blocks"]], len(d["rows"]), d["fx"], bool(d["top10"]))


def parse_all(raw_dir=None):
    raw = Path(raw_dir) if raw_dir else Path(__file__).resolve().parent.parent / "data" / "raw"
    pages = [parse_file(f) for f in sorted(raw.glob("FIIInvestSector_*.html"))]
    pages.sort(key=lambda p: p["period_end"])
    return pages


def is_child(sr_no):
    """Legacy (pre 30-Apr-2022) pages list sub-sectors with Sr. No. like '2a' or '32 b'."""
    s = sr_no.strip()
    return bool(s) and not s.isdigit()
