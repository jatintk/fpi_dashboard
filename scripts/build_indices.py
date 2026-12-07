"""Ingest sector index history CSVs (downloaded manually from the BSE Index Archive / niftyindices.com)
and align them to the NSDL fortnight-ends.   Usage: python scripts/build_indices.py

Inputs : data/indices/sector_index_mapping.csv  +  data/indices/<index name>*.csv  (any file whose name starts with the index name,
         e.g. 'BSE AUTO.csv', 'NIFTY MEDIA_2019-2026.csv'). Needs a date column and a 'Close' column.
Rule   : BSE index when the mapping has one, else the NSE index (gap fill). 'none' rows get no index.
Output : data/sector_indices.json  {sector: {provider,index,match,values:[close at each NSDL period end | null]}}
Alignment: close on the period-end date, or the last trading day within the 7 days before it.
"""
import csv, datetime as dt, json, os, re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
IDX = Path(os.environ.get("FPI_IDX_DIR", ROOT / "data" / "indices"))  # override for testing
OUT = Path(os.environ.get("FPI_IDX_OUT", ROOT / "data" / "sector_indices.json"))
FMTS = ["%d-%b-%Y", "%d %b %Y", "%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d-%b-%y", "%b %d, %Y"]
norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())


def pdate(s):
    s = s.strip().strip('"')
    for f in FMTS:
        try: return dt.datetime.strptime(s, f).date()
        except ValueError: pass
    return None


def read_index(path):
    txt = path.read_text(encoding="utf-8-sig", errors="replace")
    rows = list(csv.reader(txt.splitlines()))
    hdr_i = next((i for i, r in enumerate(rows) if any(norm(c) == "close" for c in r)), None)
    if hdr_i is None: raise ValueError("no Close column")
    h = [norm(c) for c in rows[hdr_i]]
    ci = h.index("close"); di = next(i for i, c in enumerate(h) if c in ("date", "tradingdate") or "date" in c)
    out = {}
    for r in rows[hdr_i + 1:]:
        if len(r) <= max(ci, di): continue
        d = pdate(r[di])
        try: v = float(r[ci].replace(",", "").strip())
        except ValueError: continue
        if d: out[d] = v
    if len(out) < 20: raise ValueError(f"only {len(out)} usable rows")
    return out


def resolve(r):
    if r["bse_match"] != "none" and r["bse_index"]: return "BSE", r["bse_index"], r["bse_match"]
    if r["nse_match"] != "none" and r["nse_index"]: return "NSE", r["nse_index"], r["nse_match"]
    return None


def main():
    meta = json.loads((ROOT / "data" / "meta.json").read_text(encoding="utf-8"))
    periods = json.loads((ROOT / "data" / "fpi_sector.json").read_text(encoding="utf-8"))["periods"]
    mapping = list(csv.DictReader(open(IDX / "sector_index_mapping.csv", encoding="utf-8")))
    files = {p: norm(p.stem) for p in IDX.glob("*.csv") if p.name != "sector_index_mapping.csv"}
    cache, out, missing = {}, {}, []
    for r in mapping:
        res = resolve(r)
        if not res: continue
        provider, index, match = res
        key = norm(index)
        cand = sorted((p for p, n in files.items() if n.startswith(key)), key=lambda p: len(p.stem))
        if not cand: missing.append(f"{index}.csv  (for {r['sector']}, {provider}, {match})"); continue
        if cand[0] not in cache:
            try: cache[cand[0]] = read_index(cand[0])
            except Exception as e: print("SKIP", cand[0].name, e); missing.append(f"{index}.csv (unreadable: {e})"); continue
        s = cache[cand[0]]; days = sorted(s)
        vals = []
        for p in periods:
            pd_ = dt.date.fromisoformat(p)
            ok = [d for d in days if pd_ - dt.timedelta(days=7) <= d <= pd_]
            vals.append(s[ok[-1]] if ok else None)
        out[r["sector"]] = dict(provider=provider, index=index, match=match, file=cand[0].name, first=str(days[0]), last=str(days[-1]), values=vals)
    OUT.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"indices loaded: {len(out)} sectors")
    for k, v in out.items(): print(f"  {k}: {v['provider']} {v['index']} ({v['match']}) {v['first']}..{v['last']}, {sum(x is not None for x in v['values'])}/{len(periods)} periods")
    if missing:
        print(f"\nFiles still needed ({len(missing)}):"); [print("  -", m) for m in sorted(set(missing))]


if __name__ == "__main__":
    main()
