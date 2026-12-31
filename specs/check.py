#!/usr/bin/env python3
"""Checks the specs against themselves. Standard library only. Prints OK or the failures."""
import json
import re
import sys
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

SPECS = Path(__file__).resolve().parent
FIXTURES = SPECS / "fixtures"
MODES = {"flight", "train", "bus", "car", "boat"}
failures = []


def check(ok, message):
    if not ok:
        failures.append(message)


def D(value):
    return Decimal(str(value))


def cents(value):
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def check_documents():
    seen = {}
    texts = {p: p.read_text(encoding="utf-8") for p in sorted(SPECS.rglob("*.md"))}
    for path, text in texts.items():
        for block in re.split(r"^(?=##+ )", text, flags=re.M):
            found = re.match(r"### ([A-Z]+-\d+) .*\[(Decided|Proposed)\]", block)
            if block.startswith("### "):
                check(found, f"{path.name}: heading without ID and tag: {block.splitlines()[0]}")
            if found:
                rid = found[1]
                check(rid not in seen, f"{rid} is defined twice")
                seen[rid] = path.name
                check("**Accept" in block, f"{rid} has no Accept line")
    for path, text in texts.items():
        for rid in re.findall(r"\b(?:PLAT|DATA|PLAN|VER|MAP|ACT|AI)-\d+\b", text):
            check(rid in seen, f"{path.name}: refers to unknown requirement {rid}")
        check(not re.search(r"#[0-9a-fA-F]{6}\b|\b(?:rgb|hsl)a?\(", text),
              f"{path.name}: colour values belong in the design system")
        for target in re.findall(r"\]\(([^)#]+)\)", text):
            if "://" in target:
                continue
            resolved = (path.parent / target).resolve()
            if "design-system" in target and not (SPECS.parent / "design-system").exists():
                continue  # arrives in its own pull request
            check(resolved.exists(), f"{path.name}: broken link {target}")
    return len(seen)


def calculate(trip, version, ticket_split=None):
    travellers = len(trip["travellers"])
    default = trip["split_percent"]
    check(sum(default) == 100, f"{trip['name']}: split does not add to 100")
    stops, legs = version["stops"], version["legs"]
    lines = {k: [] for k in ("transport", "tickets", "stays", "daily_spend", "cost_items")}
    missing_prices = missing_durations = minutes = 0
    ticket_ids = {t["id"] for t in version["tickets"]}
    covered = set()

    def add(part, amount, split):
        lines[part].append((cents(amount), split))

    for leg in legs:
        if leg["duration_minutes"] is None:
            missing_durations += 1
        else:
            minutes += leg["duration_minutes"]
        if leg.get("ticket"):
            check(leg["ticket"] in ticket_ids, f"{trip['name']}: unknown ticket {leg['ticket']}")
            covered.add(leg["ticket"])
            check(leg["price_per_person"] is None, f"{trip['name']}: covered leg has its own price")
        elif leg["price_per_person"] is None:
            missing_prices += 1
        else:
            add("transport", D(leg["price_per_person"]) * travellers, leg.get("split_percent", default))
    for ticket in version["tickets"]:
        check(ticket["id"] in covered, f"{trip['name']}: ticket {ticket['id']} covers no leg")
        add("tickets", D(ticket["price_per_person"]) * travellers,
            ticket_split or ticket.get("split_percent", default))
    for stop in stops:
        if not stop["nights"]:
            continue
        if stop["nightly_rate"] is None:
            missing_prices += 1
        else:
            add("stays", D(stop["nightly_rate"]) * stop["nights"], stop.get("split_percent", default))
    nights = sum(s["nights"] for s in stops)
    if version["daily_spend_per_person"] is not None:
        add("daily_spend", D(version["daily_spend_per_person"]) * travellers * nights, default)
    for item in version["cost_items"]:
        amount = D(item["amount"]) * (travellers if item["per_person"] else 1)
        if item["currency"] != trip["currency"]:
            amount *= D(item["rate_to_trip_currency"])
        add("cost_items", amount, item.get("split_percent", default))

    cost = {part: cents(sum((a for a, _ in rows), Decimal(0))) for part, rows in lines.items()}
    total = sum(cost.values(), Decimal(0))
    shares = [cents(sum((a * split[i] / 100 for rows in lines.values() for a, split in rows), Decimal(0)))
              for i in range(travellers - 1)]
    shares.append(total - sum(shares, Decimal(0)))
    result = {
        "nights_in_places": nights,
        "nights_away": nights + sum(leg["transit_nights"] for leg in legs),
        "travel_minutes": minutes,
        "cost": {**{k: str(v) for k, v in cost.items()}, "total": str(cents(total))},
        "shares": [str(cents(s)) for s in shares],
        "missing_prices": missing_prices,
        "missing_durations": missing_durations,
    }
    if trip["start_date"]:
        day = date.fromisoformat(trip["start_date"])
        dated = []
        for leg, stop in zip(legs, stops):
            day += timedelta(days=leg["transit_nights"])
            leave = day + timedelta(days=stop["nights"])
            dated.append({"place": stop["place"], "arrive": day.isoformat(), "depart": leave.isoformat()})
            day = leave
        result["stops"] = dated
        result["home_arrive"] = (day + timedelta(days=legs[-1]["transit_nights"])).isoformat()
    return result


def chain(trip, version):
    ids = [trip["home"], *(s["place"] for s in version["stops"]), trip["home"]]
    return list(zip(ids, ids[1:]))


def check_fixtures():
    trips = {}
    for name in ("europe-2026", "us-canada"):
        trip = json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))
        expected = json.loads((FIXTURES / f"{name}.expected.json").read_text(encoding="utf-8"))
        trips[name] = trip
        places = {p["id"] for p in trip["places"]}
        keys = []
        for option in trip["options"]:
            for version in option["versions"]:
                key = f"{option['label']}{version['number']}"
                keys.append(key)
                check(len(version["legs"]) == len(version["stops"]) + 1, f"{name} {key}: legs != stops + 1")
                for (start, end), leg in zip(chain(trip, version), version["legs"]):
                    segments = leg["segments"]
                    points = [segments[0]["from"], *(s["to"] for s in segments)]
                    joined = all(a["to"] == b["from"] for a, b in zip(segments, segments[1:]))
                    check(joined and points[0] == start and points[-1] == end,
                          f"{name} {key}: segments do not join {start} to {end}")
                    check(set(points) <= places, f"{name} {key}: unknown place in {points}")
                    check({s["mode"] for s in segments} <= MODES, f"{name} {key}: unknown mode")
                actual = calculate(trip, version)
                for field, value in expected[key].items():
                    check(actual.get(field) == value,
                          f"{name} {key}: {field} is {actual.get(field)}, expected {value}")
        check(sorted(keys) == sorted(expected), f"{name}: expected file does not match versions")
    return trips


def check_actions(europe):
    """The worked script turns version 1 into version 2, and uses only listed actions."""
    v1, v2 = europe["options"][0]["versions"]
    script = json.loads((FIXTURES / "europe-2026.actions.json").read_text(encoding="utf-8"))
    table = (SPECS / "0006-actions.md").read_text(encoding="utf-8")
    plan = json.loads(json.dumps(v1))
    shortlist = {}
    for step in script:
        name = step["action"]
        check(f"`{name}`" in table, f"actions script: {name} is not in 0006")
        if name == "stop.move":
            before = chain(europe, plan)
            kept = dict(zip(before, plan["legs"]))
            plan["stops"].insert(step["to"] - 1, plan["stops"].pop(step["from"] - 1))
            plan["legs"] = [kept.get(pair) for pair in chain(europe, plan)]
        elif name == "transport.add":
            shortlist[step["id"]] = step
        elif name == "leg.choose_transport":
            chosen = shortlist[step["transport"]]
            fields = ("duration_minutes", "price_per_person", "segments")
            plan["legs"][step["leg"] - 1] = {"transit_nights": 0, **{f: chosen[f] for f in fields}}
        else:
            check(False, f"actions script: check.py cannot run {name}")
    check(plan["stops"] == v2["stops"] and plan["legs"] == v2["legs"], "ACT-3 script does not give version 2")


def check_share_page():
    """The expected turns are all in the saved page, in order."""
    page = (FIXTURES / "sample-share-page.html").read_text(encoding="utf-8")
    turns = json.loads((FIXTURES / "sample-share-page.expected.json").read_text(encoding="utf-8"))
    at = 0
    for turn in turns:
        for field in ("asked", "answered"):
            at = page.find(turn[field], at)
            check(at >= 0, f"share page: missing or out of order: {turn[field]}")
    check(page.count("<share-turn-viewer>") == len(turns), "share page: turn count differs")


def check_examples(europe):
    """The worked numbers quoted in the Accept lines."""
    v1, v2 = europe["options"][0]["versions"]
    base = calculate(europe, v2)
    check(calculate(europe, v2, ticket_split=[100, 0])["shares"] == ["22766.66", "11766.65"], "DATA-6 example")

    moved = json.loads(json.dumps(v2))
    nights = {"salzburg": 7, "florence": 5}
    for stop in moved["stops"]:
        stop["nights"] = nights.get(stop["place"], stop["nights"])
    result = calculate(europe, moved)
    cinque = next(s for s in result["stops"] if s["place"] == "cinque-terre")
    check(result["cost"]["total"] == "34433.31" and cinque["arrive"] == "2026-05-25"
          and result["travel_minutes"] == base["travel_minutes"], "PLAN-5 example")

    dearer = {**v2, "daily_spend_per_person": 160}
    check(D(calculate(europe, dearer)["cost"]["total"]) - D(base["cost"]["total"]) == D("580.00"), "PLAN-9 example")

    old, new = set(chain(europe, v1)), set(chain(europe, v2))
    check(old - new == {("salzburg", "florence"), ("florence", "cinque-terre"), ("cinque-terre", "athens")}
          and new - old == {("salzburg", "cinque-terre"), ("cinque-terre", "florence"), ("florence", "athens")}
          and len(old & new) == 6, "VER-7 and MAP-7 examples")

    def per_place(version):
        return sorted((s["place"], s["nights"]) for s in version["stops"])
    check(per_place(v1) == per_place(v2), "VER-7 nights example")
    pins = [s["place"] for s in v2["stops"] if s["nights"]]
    check(pins == ["krakow", "salzburg", "cinque-terre", "florence", "athens", "rhodes", "amsterdam"],
          "MAP-2 example")


count = check_documents()
europe = check_fixtures()["europe-2026"]
check_examples(europe)
check_actions(europe)
check_share_page()
if failures:
    print("\n".join(failures))
    sys.exit(1)
print(f"OK: {count} requirements, fixtures and examples agree")
