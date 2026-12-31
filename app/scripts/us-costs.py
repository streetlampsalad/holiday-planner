"""Turns the General Services Administration's per diem workbook into the USA part of
src/server/costs-us.json (spec 0012, EST-6). Run once a year, when the new rates come out:
  python3 scripts/us-costs.py FY2027_PerDiemRates.xlsx > src/server/costs-us.json
Needs openpyxl, and node_modules for the place list."""
import json
import re
import subprocess
import sys
import unicodedata
from collections import defaultdict
from datetime import datetime

import openpyxl


def fold(text):
    text = unicodedata.normalize("NFD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z ]", "", re.sub(r"\bst\b\.?", "saint", text)).strip()


cities = json.loads(subprocess.run(
    ["node", "-e", "console.log(JSON.stringify(require('all-the-cities').filter(c=>c.country==='US').map(c=>[c.name,c.adminCode,c.loc.coordinates[1],c.loc.coordinates[0],c.population])))"],
    capture_output=True, text=True, check=True).stdout)
where = {}
for name, state, lat, lon, population in sorted(cities, key=lambda c: c[4]):
    where[(state, fold(name))] = (round(lat, 2), round(lon, 2))

# Parks, islands and spellings the place list does not have.
where.update({
    ("DC", "district of columbia"): (38.91, -77.04), ("MD", "baltimore city"): (39.29, -76.61),
    ("CA", "yosemite national park"): (37.75, -119.59), ("CA", "death valley"): (36.46, -116.87),
    ("CA", "tahoe city"): (39.17, -120.14), ("MA", "marthas vineyard"): (41.39, -70.61),
    ("MI", "mackinac island"): (45.85, -84.62), ("VT", "manchester"): (43.16, -73.07),
})

rows = defaultdict(list)
sheet = openpyxl.load_workbook(sys.argv[1], data_only=True).worksheets[0]
for state, name, _, start, end, hotel, meals in list(sheet.iter_rows(values_only=True))[2:]:
    if state and name:
        first, last = (datetime.strptime(d, "%B %d, %Y") for d in (start, end))
        rows[(state, name)].append(((last - first).days + 1, hotel, meals))

out, lost = [], []
for (state, name), seasons in sorted(rows.items()):
    spot = next((where[(state, fold(n))] for n in re.split(r"\s*/\s*", name) if (state, fold(n)) in where), None)
    if not spot:
        lost.append(f"{name}, {state}")
        continue
    days = sum(s[0] for s in seasons)
    out.append([name, *spot, seasons[0][2], round(sum(s[0] * s[1] for s in seasons) / days)])
print("[\n" + ",\n".join(json.dumps(r) for r in out) + "\n]")
print(f"{len(out)} places; not found on the map: {', '.join(lost)}", file=sys.stderr)
