#!/usr/bin/env python3
"""Checks the specs against themselves. Standard library only. Prints OK or the failures."""
import json
import re
import sys
from calendar import monthrange
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Context, Decimal
from math import ceil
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
        for rid in re.findall(r"\b(?:PLAT|DATA|PLAN|VER|MAP|ACT|AI|LIST|SHOW|UX|PIC|WHEN|EST|FX|TIME|CLIP|LOOK)-\d+\b", text):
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


def rate_table(answer, currency):
    """What 1 unit of each currency is worth in the trip currency (FX-2)."""
    units = {row["quote"]: D(row["rate"]) for row in answer}
    units[answer[0]["base"]] = Decimal(1)
    six = Context(prec=6, rounding=ROUND_HALF_UP)
    return {code: six.divide(units[currency], value) for code, value in units.items()}


def calculate(trip, version, ticket_split=None, rates=None):
    travellers = len(trip["travellers"])
    default = trip["split_percent"]
    check(sum(default) == 100, f"{trip['name']}: split does not add to 100")
    stops, legs = version["stops"], version["legs"]
    lines = {k: [] for k in ("transport", "tickets", "stays", "daily_spend", "cost_items", "activities")}
    missing_prices = missing_durations = minutes = 0
    ticket_ids = {t["id"] for t in version["tickets"]}
    covered = set()
    unconverted = 0

    def add(part, amount, split, item, prefix=""):
        nonlocal unconverted
        currency = item.get(f"{prefix}currency", trip["currency"])
        if currency != trip["currency"]:
            fixed = item.get(f"{prefix}rate_to_trip_currency")
            rate = D(fixed) if fixed else (rates or {}).get(currency)
            if rate is None:
                unconverted += 1
                return
            amount *= rate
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
            add("transport", D(leg["price_per_person"]) * travellers, leg.get("split_percent", default), leg)
    for ticket in version["tickets"]:
        check(ticket["id"] in covered, f"{trip['name']}: ticket {ticket['id']} covers no leg")
        add("tickets", D(ticket["price_per_person"]) * travellers,
            ticket_split or ticket.get("split_percent", default), ticket)
    for stop in stops:
        if not stop["nights"]:
            continue
        if stop["nightly_rate"] is None:
            missing_prices += 1
        else:
            add("stays", D(stop["nightly_rate"]) * stop["nights"], stop.get("split_percent", default), stop)
    nights = sum(s["nights"] for s in stops)
    own = [s for s in stops if s.get("daily_spend_per_person") is not None]
    for stop in own:
        add("daily_spend", D(stop["daily_spend_per_person"]) * travellers * stop["nights"], default,
            stop, "daily_spend_")
    if version["daily_spend_per_person"] is not None:
        rest = nights - sum(s["nights"] for s in own)
        add("daily_spend", D(version["daily_spend_per_person"]) * travellers * rest, default,
            version, "daily_spend_")
    for item in version["cost_items"]:
        amount = D(item["amount"]) * (travellers if item["per_person"] else 1)
        add("cost_items", amount, item.get("split_percent", default), item)
    for item in (i for stop in stops for i in stop.get("activities", [])):
        if item.get("price") is None:
            continue
        amount = D(item["price"]) * (travellers if item.get("per_person", True) else 1)
        add("activities", amount, item.get("split_percent", default), item)

    cost = {part: cents(sum((a for a, _ in rows), Decimal(0))) for part, rows in lines.items()}
    total = sum(cost.values(), Decimal(0))
    if not lines["activities"]:
        del cost["activities"]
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
        "unconverted": unconverted,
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


def check_currencies():
    """The three countries trip at each set of rates and with none (0013)."""
    trip, answers, expected = (json.loads((FIXTURES / f"three-countries{part}.json").read_text(encoding="utf-8"))
                               for part in ("", ".rates", ".expected"))
    tables = {name: rate_table(answer, trip["currency"]) for name, answer in answers.items()}
    versions = trip["options"][0]["versions"]
    fields = ("cost", "shares", "unconverted")
    actual = {}
    for name in (*tables, "none"):
        results = [calculate(trip, v, rates=tables.get(name)) for v in versions]
        actual[name] = {
            **{f"A{v['number']}": {f: r[f] for f in fields} for v, r in zip(versions, results)},
            "difference": str(D(results[1]["cost"]["total"]) - D(results[0]["cost"]["total"])),
        }
    used = ("CAD", "NZD", "USD")
    actual["saved_rates"] = {"date": answers["first"][0]["date"], "rates": {c: float(tables["first"][c]) for c in used}}
    actual["rate_change"] = str(D(actual["second"]["A1"]["cost"]["total"]) - D(actual["first"]["A1"]["cost"]["total"]))
    for key in sorted({*actual, *expected}):
        check(actual.get(key) == expected.get(key), f"three countries: {key} is {json.dumps(actual.get(key))}")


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


def highlight_screens(trip, plan):
    """The stop and highlight screens in travel order (0009 SHOW-21 and SHOW-22)."""
    names = {p["id"]: p["name"] for p in trip["places"]}
    pairs = chain(trip, plan)
    journeys = []  # [name, first leg, last leg]
    for i, leg in enumerate(plan["legs"]):
        name = leg.get("highlight")
        if name and journeys and journeys[-1][0] == name and journeys[-1][2] == i - 1:
            journeys[-1][2] = i
        elif name:
            journeys.append([name, i, i])
    screens, found, waiting = [], [], []
    for i, stop in enumerate(plan["stops"]):
        for name, first, last in journeys:
            if first == i:
                waiting.append(f"journey {name}: {names[pairs[first][0]]} to {names[pairs[last][1]]}")
                found.append(name)
        marked = sorted((a for a in stop.get("activities", []) if a.get("highlight")), key=lambda a: (a.get("day") is None, a.get("day") or 0))
        found += [a["name"] for a in marked]
        own = [f"highlight {a['name']}" for a in marked]
        if stop["nights"]:
            screens += [*waiting, f"stop {names[stop['place']]}", *own]
            waiting = []
        else:
            waiting += own
    for name, first, last in journeys:
        if first == len(plan["stops"]):
            waiting.append(f"journey {name}: {names[pairs[first][0]]} to {names[pairs[last][1]]}")
            found.append(name)
    screens += waiting
    if len(found) > 1:
        screens.append("all: " + ", ".join(found[:8]))
    return screens


def check_highlights(trip):
    """The highlight steps give the screens in the expected file."""
    version = trip["options"][0]["versions"][-1]
    plan = json.loads(json.dumps(version))
    script = json.loads((FIXTURES / "us-canada.highlights.json").read_text(encoding="utf-8"))
    expected = json.loads((FIXTURES / "us-canada.highlights.expected.json").read_text(encoding="utf-8"))
    for step in script:
        for a in step["actions"]:
            name = a["action"]
            stop = plan["stops"][a["stop"] - 1] if "stop" in a else None
            if name == "activity.add":
                stop.setdefault("activities", []).append({k: a[k] for k in ("name", "day", "highlight") if k in a})
            elif name == "activity.update":
                stop["activities"][a["activity"] - 1]["highlight"] = a["highlight"]
            elif name == "activity.remove":
                del stop["activities"][a["activity"] - 1]
            elif name == "stop.update":
                stop["nights"] = a["nights"]
            elif name == "leg.update":
                plan["legs"][a["leg"] - 1]["highlight"] = a["highlight"]
            elif name == "leg.choose_transport":
                plan["legs"][a["leg"] - 1].pop("highlight", None)
            else:
                check(False, f"highlights script: unknown action {name}")
        actual = highlight_screens(trip, plan)
        check(actual == expected.get(step["step"]), f"highlights {step['step']}: got {json.dumps(actual)}")


def time_split(version, leave=None, home=None):
    """Travelling, awake in places and asleep (0015)."""
    travel = sum(leg["duration_minutes"] or 0 for leg in version["legs"])
    nights = sum(s["nights"] for s in version["stops"])
    away = nights + sum(leg["transit_nights"] for leg in version["legs"])
    whole = away * 1440
    if leave and home:
        minutes = [int(t[:2]) * 60 + int(t[3:]) for t in (leave, home)]
        whole += minutes[1] - minutes[0]
    asleep = nights * 480
    awake = whole - travel - asleep
    share = (D(100 * travel) / (travel + awake)).quantize(Decimal(1), rounding=ROUND_HALF_UP)
    unsaid = sum("extra_minutes" not in leg and any(s["mode"] == "flight" for s in leg["segments"])
                 for leg in version["legs"])
    return {"trip_minutes": whole, "travel_minutes": travel, "awake_minutes": awake, "asleep_minutes": asleep,
            "travel_share_percent": int(share), "flights_without_extra": unsaid}


def check_time(europe):
    v1, v2 = europe["options"][0]["versions"]
    expected = json.loads((FIXTURES / "europe-2026.time.expected.json").read_text(encoding="utf-8"))
    actual = {"A1": time_split(v1), "A2": time_split(v2), "A2 with times": time_split(v2, "11:00", "18:00")}
    check(actual == expected, f"time expected file: got {json.dumps(actual)}")
    check(actual["A2"]["awake_minutes"] - actual["A1"]["awake_minutes"] == 250, "TIME-6 example")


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

    # The newer layout: what was asked is on the page in order, and every expected line and link is
    # somewhere on it, a report's lines being in its closed template.
    page = (FIXTURES / "sample-share-page-2.html").read_text(encoding="utf-8")
    newer = json.loads((FIXTURES / "sample-share-page-2.expected.json").read_text(encoding="utf-8"))
    words = re.sub(r"<span data-hide-from-message-actions.*?</span></span>|<[^>]+>", "", page)
    words = re.sub(r"\s+", " ", words)
    at = 0
    for turn in newer["turns"]:
        at = words.find(turn["asked"], at)
        check(at >= 0, f"newer share page: missing or out of order: {turn['asked']}")
        for line in turn["answered"].split("\n"):
            check(line in words, f"newer share page: missing: {line}")
    check(page.count('data-test-id="user-query"') == len(newer["turns"]), "newer share page: turn count differs")
    for link in newer["links"]:
        check(f'href="{link}"' in page, f"newer share page: missing link: {link}")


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


def story(trip, version):
    """The screens of a presentation of one version (SHOW-2), with costs on."""
    result = calculate(trip, version)
    names = {p["id"]: p["name"] for p in trip["places"]}
    dates = {(i, s["place"]): s for i, s in enumerate(result.get("stops", []))}
    stops, segments, minutes = [], [], 0
    for index, (leg, stop) in enumerate(zip(version["legs"], version["stops"])):
        segments += [{"mode": s["mode"], "from": names[s["from"]], "to": names[s["to"]]} for s in leg["segments"]]
        minutes = None if minutes is None or leg["duration_minutes"] is None else minutes + leg["duration_minutes"]
        if not stop["nights"]:
            continue
        when = dates.get((index, stop["place"]), {})
        stops.append({"screen": "stop", "number": len(stops) + 1, "place": names[stop["place"]],
                      "nights": stop["nights"], "arrive": when.get("arrive"), "depart": when.get("depart"),
                      "travel_minutes": minutes, "segments": segments})
        segments, minutes = [], 0
    cover = {"screen": "cover", "name": trip["name"], "start": trip["start_date"],
             "home_arrive": result.get("home_arrive"), "nights_away": result["nights_away"], "places": len(stops)}
    route = {"screen": "route", "legs": [[s["mode"] for s in leg["segments"]] for leg in version["legs"]]}
    numbers = {"screen": "numbers", **{k: result[k] for k in ("nights_away", "travel_minutes", "shares",
                                                              "missing_prices", "missing_durations")},
               "total": result["cost"]["total"]}
    return [cover, route, *stops, numbers, {"screen": "wrap_up"}]


def check_story(europe):
    expected = json.loads((FIXTURES / "europe-2026.story.expected.json").read_text(encoding="utf-8"))
    actual = story(europe, europe["options"][0]["versions"][1])
    check(len(actual) == len(expected), f"story: {len(actual)} screens, expected {len(expected)}")
    for number, (got, want) in enumerate(zip(actual, expected), 1):
        check(got == want, f"story screen {number}: got {json.dumps(got)}")
    salzburg = next(s for s in expected if s.get("place") == "Salzburg")
    check((salzburg["nights"], salzburg["arrive"], salzburg["depart"], salzburg["travel_minutes"],
           [(s["mode"], s["from"]) for s in salzburg["segments"]])
          == (6, "2026-05-18", "2026-05-24", 510, [("train", "Krakow")]), "SHOW-4 example")


def activity_summary(plan):
    stops, over = {}, 0
    for position, stop in enumerate(plan, 1):
        items = stop["list"]
        if not items:
            continue
        planned = sum(i["days"] for i in items)
        load = {}
        for item in items:
            day, left = item["day"], item["days"]
            while day and left > 0:
                load[day] = load.get(day, 0) + min(1, left)
                day, left = day + 1, left - 1
        over += stop["nights"] < planned
        stops[str(position)] = {
            "place": stop["place"], "nights": stop["nights"], "planned": planned,
            "free": stop["nights"] - planned,
            "full_days": sorted(d for d, used in load.items() if used > 1),
            "no_longer_fits": [i["name"] for i in items
                               if i["day"] and i["day"] + max(ceil(i["days"]), 1) - 1 > stop["nights"] + 1],
            "list": [[i["name"], i["day"]]
                     for i in sorted(items, key=lambda i: (i["day"] is None, i["day"] or 0))],
        }
    return {"stops_over": over, "stops": stops}


def activity_compare(first, second):
    rows = {}
    for place in dict.fromkeys(s["place"] for s in first + second):
        columns = [[s for s in plan if s["place"] == place] for plan in (first, second)]
        items = [[i for s in column for i in s["list"]] for column in columns]
        if not any(items):
            continue
        planned = [sum(i["days"] for i in column) for column in items]
        unmatched, only_first, differs = list(items[1]), [], []
        for item in items[0]:
            key = item["name"].strip().casefold()
            match = next((o for o in unmatched if o["name"].strip().casefold() == key), None)
            if match is None:
                only_first.append(item["name"])
                continue
            unmatched.remove(match)
            if match["days"] != item["days"]:
                differs.append(item["name"])
        rows[place] = {
            "planned": planned,
            "free": [sum(s["nights"] for s in column) - p for column, p in zip(columns, planned)],
            "only_first": only_first, "only_second": [i["name"] for i in unmatched],
            "time_differs": differs,
        }
    return rows


def apply_activity_step(plan, step):
    name = step["action"]
    if name == "stop.move":
        plan.insert(step["to"] - 1, plan.pop(step["from"] - 1))
        return
    if name == "stop.remove":
        plan.pop(step["stop"] - 1)
        return
    stop = plan[step["stop"] - 1]
    if name == "stop.update":
        stop["nights"] = step["nights"]
        return
    fields = ("name", "days", "day", "price", "per_person", "currency", "rate_to_trip_currency", "split_percent")
    changes = {k: step[k] for k in fields if k in step}
    if changes.get("price") is not None:
        check(changes["price"] >= 0, f"activities script: negative price {step}")
    if "days" in changes:
        check(changes["days"] >= 0 and changes["days"] * 2 % 1 == 0, f"activities script: bad days {step}")
    if changes.get("day") is not None:
        check(1 <= changes["day"] <= stop["nights"] + 1, f"activities script: day outside the stay {step}")
    if name == "activity.add":
        stop["list"].append({"days": 1, "day": None, **changes})
    elif name == "activity.update":
        stop["list"][step["activity"] - 1].update(changes)
    elif name == "activity.move":
        item = stop["list"].pop(step["activity"] - 1)
        plan[step["to_stop"] - 1]["list"].append({**item, "day": None})
    elif name == "activity.remove":
        stop["list"].pop(step["activity"] - 1)
    else:
        check(False, f"activities script: check.py cannot run {name}")


def check_activities(trip, europe):
    """The worked activity steps, and the date quoted in LIST-3."""
    script = json.loads((FIXTURES / "us-canada.activities.json").read_text(encoding="utf-8"))
    expected = json.loads((FIXTURES / "us-canada.activities.expected.json").read_text(encoding="utf-8"))
    table = (SPECS / "0006-actions.md").read_text(encoding="utf-8")
    plan = [{"place": s["place"], "nights": s["nights"], "list": []}
            for s in trip["options"][0]["versions"][0]["stops"]]
    saved = {}
    for step in script:
        label, base = step["step"], step.get("compare_with")
        target = json.loads(json.dumps(saved[base])) if base else plan
        for action in step["actions"]:
            check(f"`{action['action']}`" in table, f"activities script: {action['action']} is not in 0006")
            apply_activity_step(target, action)
        actual = activity_compare(saved[base], target) if base else activity_summary(target)
        check(actual == expected.get(label), f"activities step '{label}': got {json.dumps(actual)}")
        saved[label] = json.loads(json.dumps(target))
    check(sorted(expected) == sorted(saved), "activities expected file does not match the steps")

    dated = calculate(europe, europe["options"][0]["versions"][1])["stops"]
    salzburg = next(s for s in dated if s["place"] == "salzburg")
    second_day = date.fromisoformat(salzburg["arrive"]) + timedelta(days=1)
    check(second_day.isoformat() == "2026-05-19", "LIST-3 date example")


def check_activity_prices(trip, europe):
    """The priced steps, and the worked example quoted in LIST-9."""
    script = json.loads((FIXTURES / "us-canada.activity-prices.json").read_text(encoding="utf-8"))
    expected = json.loads((FIXTURES / "us-canada.activity-prices.expected.json").read_text(encoding="utf-8"))
    version = trip["options"][0]["versions"][0]
    plan = [{"place": s["place"], "nights": s["nights"], "list": []} for s in version["stops"]]

    def totals(stops):
        priced = {**version, "stops": [{**s, "nightly_rate": None, "activities": s["list"]} for s in stops]}
        result = calculate(trip, priced)
        return {"activities": result["cost"].get("activities", "0.00"), "shares": result["shares"]}

    saved = {}
    for step in script:
        label, base = step["step"], step.get("compare_with")
        target = json.loads(json.dumps(saved[base])) if base else plan
        for action in step["actions"]:
            apply_activity_step(target, action)
        actual = totals(target)
        if base:
            before = {i["name"]: i for s in saved[base] for i in s["list"]}
            differs = [i["name"] for s in target for i in s["list"] if i["name"] in before
                       and any(i.get(k) != before[i["name"]].get(k)
                               for k in ("price", "per_person", "currency", "rate_to_trip_currency"))]
            actual = {"activities": [totals(saved[base])["activities"], actual["activities"]],
                      "cost_differs": differs}
        check(actual == expected.get(label), f"activity prices step '{label}': got {json.dumps(actual)}")
        saved[label] = json.loads(json.dumps(target))
    check(sorted(expected) == sorted(saved), "activity prices expected file does not match the steps")

    v2 = json.loads(json.dumps(europe["options"][0]["versions"][1]))
    v2["stops"][1]["activities"] = [{"name": "Tickets", "price": 120}]
    result = calculate(europe, v2)
    check(result["cost"].get("activities") == "240.00" and result["cost"]["total"] == "34773.31"
          and result["shares"] == ["17386.66", "17386.65"], f"LIST-9 example: {result['cost']} {result['shares']}")


def weather_level(month):
    if "weather_level" in month:
        return month["weather_level"]
    high, wet = month["avg_high_c"], month["wet_days"]
    if high < 12 or high > 32 or wet > 12:
        return "poor"
    return "ideal" if 18 <= high <= 28 and wet <= 6 else "fair"


def period(trip, version, when, departure):
    """What leaving on a date means for a plan (WHEN-8)."""
    dated = calculate({**trip, "start_date": departure}, version)
    good = {"weather": "ideal", "crowds": "quiet", "cost": "low"}
    bad = {"weather": "poor", "crowds": "busy", "cost": "high"}
    result = {"home_arrive": dated["home_arrive"], "stops": [], "for": [], "against": [], "also_on": [],
              "unknown_nights": {f: 0 for f in good}, "not_checked": [],
              "flight_price_per_person": next((f["price_per_person"] for f in when["fares"]
                                               if f["month"] == int(departure[5:7])), None)}
    seen = set()
    wet = Decimal(0)

    def overlapping(place, days):
        return sorted((e for e in when["dated"] if e["place"] == place
                       and any(e["from"] <= d <= e["to"] for d in days)), key=lambda e: (e["from"], e["name"]))

    def place_entry(entry):
        if entry["name"] in seen:
            return
        seen.add(entry["name"])
        kind = entry["kind"]
        if kind == "quiet" or (kind == "event" and entry.get("wanted")):
            side = "for"
        else:
            side = "also_on" if kind == "event" else "against"
        result[side].append({"place": entry["place"], "entry": entry["name"]})

    for entry in overlapping(trip["home"], [departure]):
        place_entry(entry)
    for stop in dated["stops"]:
        place = stop["place"]
        info = when["places"].get(place, {"holiday_years": [], "months": {}})
        first, last = date.fromisoformat(stop["arrive"]), date.fromisoformat(stop["depart"])
        days = [first + timedelta(days=i) for i in range((last - first).days + 1)]
        levels = {f: {} for f in good}
        for night in days[:-1]:
            month = info["months"].get(str(night.month), {})
            found = {"weather": weather_level(month) if month else "unknown",
                     "crowds": month.get("crowds", "unknown"), "cost": month.get("cost", "unknown")}
            if month:
                wet += D(month["wet_days"]) / monthrange(night.year, night.month)[1]
            for factor, level in found.items():
                levels[factor][level] = levels[factor].get(level, 0) + 1
                result["unknown_nights"][factor] += level == "unknown"
        result["stops"].append({**stop, **levels})
        for factor in good:
            for side, level in (("for", good[factor]), ("against", bad[factor])):
                if levels[factor].get(level):
                    result[side].append({"place": place, "factor": factor, "nights": levels[factor][level]})
        for entry in overlapping(place, [d.isoformat() for d in days]):
            place_entry(entry)
        if any(d.year not in info["holiday_years"] for d in days) and place not in result["not_checked"]:
            result["not_checked"].append(place)
    for entry in overlapping(trip["home"], [dated["home_arrive"]]):
        place_entry(entry)
    for entry in when["dated"]:
        if entry.get("wanted") and entry["name"] not in seen:
            result["against"].append({"place": entry["place"], "entry": entry["name"]})
    result["wet_days"] = float(wet.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
    return result


def check_when(europe):
    """The worked periods, wanted event dates and weather sample in 0011."""
    when = json.loads((FIXTURES / "europe-2026.when.json").read_text(encoding="utf-8"))
    expected = json.loads((FIXTURES / "europe-2026.when.expected.json").read_text(encoding="utf-8"))
    version = europe["options"][0]["versions"][1]
    for departure in when["departures"]:
        actual = period(europe, version, when, departure)
        for field in sorted(set(actual) | set(expected[departure])):
            check(actual.get(field) == expected[departure].get(field),
                  f"when {departure}: {field} is {json.dumps(actual.get(field))}")

    wanted = {}
    for entry in (e for e in when["dated"] if e.get("wanted")):
        start = date.fromisoformat(entry["from"])
        for back in range(-60, 61):
            departure = (start - timedelta(days=back)).isoformat()
            stops = calculate({**europe, "start_date": departure}, version)["stops"]
            if any(s["place"] == entry["place"] and s["arrive"] <= entry["to"] and s["depart"] >= entry["from"]
                   for s in stops):
                wanted.setdefault(entry["name"], []).append(departure)
    check({k: sorted(v) for k, v in wanted.items()} == expected["wanted_departures"],
          f"WHEN-11 example: {wanted}")

    daily = json.loads((FIXTURES / "open-meteo-sample.json").read_text(encoding="utf-8"))["daily"]
    months = {}
    for day, high, low, rain in zip(daily["time"], daily["temperature_2m_max"],
                                    daily["temperature_2m_min"], daily["precipitation_sum"]):
        months.setdefault(str(int(day[5:7])), []).append((day[:4], high, low, rain))
    actual = {month: {"avg_high_c": round(sum(r[1] for r in rows) / len(rows), 1),
                      "avg_low_c": round(sum(r[2] for r in rows) / len(rows), 1),
                      "wet_days": round(sum(r[3] >= 5.0 for r in rows) / len({r[0] for r in rows}), 1)}
              for month, rows in months.items()}
    sample = json.loads((FIXTURES / "open-meteo-sample.expected.json").read_text(encoding="utf-8"))
    check(actual == sample, f"WHEN-3 example: {actual}")

    data = json.loads((FIXTURES / "eurostat-sample.json").read_text(encoding="utf-8"))
    places = data["dimension"]["month"]["category"]["index"]
    nights = [data["value"][str(places[f"M{m:02d}"])] for m in range(1, 13)]
    levels = ["busy" if n >= 0.75 * max(nights) else "quiet" if n <= 0.40 * max(nights) else "moderate"
              for n in nights]
    wanted_levels = json.loads((FIXTURES / "eurostat-sample.expected.json").read_text(encoding="utf-8"))
    check(levels == wanted_levels, f"WHEN-4 example: {levels}")


def check_estimates(europe):
    """The worked figures of 0012, and the example quoted in EST-1."""
    given = json.loads((FIXTURES / "cost-estimates.json").read_text(encoding="utf-8"))
    expected = json.loads((FIXTURES / "cost-estimates.expected.json").read_text(encoding="utf-8"))
    meals = {1: 75, 2: 110, 3: 150, 4: 195, 5: 235, 6: 280, "AU": 145}
    extras = {1: 25, 2: 30, 3: 35, 4: 35, 5: 40, 6: 45, "AU": 25}
    top_meals = {1: 120, 2: 180, 3: 230, 4: 290, 5: 365, 6: 415, "AU": 145}
    top_extras = {1: 30, 2: 40, 3: 45, 4: 50, 5: 60, 6: 60, "AU": 25}
    travel = {"flight": (250, "0.055"), "train": (20, "0.10"), "bus": (10, "0.07"), "car": (0, "0.15"), "boat": (40, "0.20")}

    def nearest(value, step):
        return int((value / step).quantize(Decimal(1), rounding=ROUND_HALF_UP) * step)

    actual = {"places": {}, "journeys": {}}
    for p in given["places"]:
        group, city = p["group"], p.get("us_city")
        scale = D(city["meals"]) / 92 if city else Decimal(1)
        base = meals[group] * scale
        daily = {"one_meal": base * D("0.58") + extras[group], "eat_out": base + extras[group],
                 "splurge": top_meals[group] * scale + top_extras[group], "all_inclusive": D(extras[group])}
        room = D(city["hotel"]) * D("1.15") if city else meals[group] * D("1.6")
        actual["places"][p["name"]] = {**{k: nearest(v, 5) for k, v in daily.items()},
                                       "nightly_rate": nearest(room * ceil(p["travellers"] / 2), 10),
                                       "rate_currency": "USD" if city else "AUD"}
    for j in given["journeys"]:
        amount = sum((travel[s["mode"]][0] + D(travel[s["mode"]][1]) * s["km"] for s in j["segments"]), Decimal(0))
        actual["journeys"][j["name"]] = nearest(amount, 10)
    check(actual == expected, f"cost estimates: got {json.dumps(actual)}")

    v2 = json.loads(json.dumps(europe["options"][0]["versions"][1]))
    next(s for s in v2["stops"] if s["place"] == "rhodes")["daily_spend_per_person"] = 200
    cost = calculate(europe, v2)["cost"]
    check(cost["daily_spend"] == "9200.00" and cost["total"] == "35033.31", f"EST-1 example: {cost}")


count = check_documents()
trips = check_fixtures()
europe = trips["europe-2026"]
check_examples(europe)
check_actions(europe)
check_time(europe)
check_highlights(trips["us-canada"])
check_share_page()
check_activities(trips["us-canada"], europe)
check_activity_prices(trips["us-canada"], europe)
check_story(europe)
check_currencies()
check_when(europe)
check_estimates(europe)
if failures:
    print("\n".join(failures))
    sys.exit(1)
print(f"OK: {count} requirements, fixtures and examples agree")
