"""Generate candidate NSDL fortnightly sector-wise URLs, download and cache raw HTML.

Usage: python scripts/fetch.py [--start 2019-01] [--end YYYY-MM] [--retry-missing]
Missing pages (404 or WAF 'Request Rejected') are recorded in data/raw/_missing.json
so they are not re-requested unless --retry-missing is passed.
"""
import argparse, calendar, datetime as dt, json, time
from pathlib import Path
import requests

BASE = "https://www.fpi.nsdl.co.in/web/StaticReports/Fortnightly_Sector_wise_FII_Investment_Data/FIIInvestSector_{}.html"
MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
RAW = Path(__file__).resolve().parent.parent / "data" / "raw"
UA = {"User-Agent": "fpi-dashboard-research/0.1 (personal, non-commercial data viz; polite 1 req/s)"}


def period_ends(start: dt.date, end: dt.date):
    y, m = start.year, start.month
    while (y, m) <= (end.year, end.month):
        for d in (15, calendar.monthrange(y, m)[1]):
            p = dt.date(y, m, d)
            if start <= p <= end:
                yield p
        m += 1
        if m > 12: y, m = y + 1, 1


def key(p: dt.date) -> str:
    return f"{MON[p.month-1]}{p.day:02d}{p.year}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", default="2019-01")
    ap.add_argument("--end", default=None)
    ap.add_argument("--retry-missing", action="store_true")
    a = ap.parse_args()
    RAW.mkdir(parents=True, exist_ok=True)
    mp = RAW / "_missing.json"
    missing = set(json.loads(mp.read_text())) if mp.exists() else set()
    sy, sm = map(int, a.start.split("-"))
    today = dt.date.today()
    ey, em = map(int, a.end.split("-")) if a.end else (today.year, today.month)
    sess = requests.Session(); sess.headers.update(UA)
    got = 0
    for p in period_ends(dt.date(sy, sm, 1), dt.date(ey, em, 28) if False else dt.date(ey, em, calendar.monthrange(ey, em)[1])):
        if p > today: continue
        k = key(p); f = RAW / f"FIIInvestSector_{k}.html"
        if f.exists() or (k in missing and not a.retry_missing): continue
        try:
            r = sess.get(BASE.format(k), timeout=30)
        except requests.RequestException as e:
            print("ERR", k, e); time.sleep(2); continue
        ok = r.status_code == 200 and "<table" in r.text and "Request Rejected" not in r.text
        if ok:
            f.write_text(r.text, encoding="utf-8"); missing.discard(k); got += 1; print("OK ", k)
        else:
            missing.add(k); print("MISS", k, r.status_code)
        mp.write_text(json.dumps(sorted(missing)))
        time.sleep(1.0)
    print(f"downloaded {got}; missing {len(missing)}")


if __name__ == "__main__":
    main()
