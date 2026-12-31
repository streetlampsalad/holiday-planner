# 0001 Platform and verification

Status: Approved

## Goal

The app runs on a home computer with Docker, and any agent can prove its own work with one command.

## Requirements

### PLAT-1 Starts with one command [Decided]

`docker compose up` builds and starts the whole app. Nothing but Docker is installed on the computer,
and nothing done by hand needs an account or API key. An AI assistant
([0007](0007-assistant.md)) and casting to a TV ([SHOW-12](0009-presenting.md)) are optional.

- **Accept:** from a fresh clone, `docker compose up -d --wait` exits 0 and
  `GET http://localhost:8080/api/health` returns 200.

### PLAT-2 Data survives restarts and stays on the computer [Proposed]

All trip data is stored in one Docker volume. The app is reachable only from the computer it runs on,
except the presenting port, and only when the user turns that on
([SHOW-7](0009-presenting.md)). There are no logins. Trip data leaves the computer only through an assistant the user connects, and in
the names of places and activities that photos are looked up by ([PIC-6](0014-photos.md)).
The app fetches exchange rates, which sends nothing about a trip ([FX-3](0013-currencies.md)).
When the user or the assistant asks for weather, crowd figures, school holidays or park hours
([0011](0011-when-to-go.md)), a place's coordinates, country, region or park is sent to the service
asked.

- **Accept:** create a trip, run `docker compose down` then `up -d --wait`: the trip is still there.
- **Accept:** with default settings every published port is bound to `127.0.0.1`.
- **Accept:** `.gitignore` excludes the data directory and exported trip files.

### PLAT-3 One verify command [Proposed]

`docker compose run --rm verify` runs, in order: spec check, lint, type check, unit tests, API tests,
browser tests, traceability and design check. It prints a pass or fail line for each and exits
non-zero if any fails. It needs no network once the images are built. When the app exists, it becomes
a check in CI, which means changing the [CI spec](../ci/SPEC.md) first.

- **Accept:** it exits 0 on the main branch.
- **Accept:** breaking any one calculation in 0002 makes it exit non-zero.
- **Accept:** it passes with the container's network disabled.

### PLAT-4 Tests use their own data [Proposed]

Tests run against a new empty database loaded from [fixtures/](fixtures/). They never read or write
the real data volume.

- **Accept:** real data is unchanged after a `verify` run.

### PLAT-5 Traceability [Proposed]

Every requirement in an Approved spec has at least one test whose name starts with its ID.
`Accept (person)` lines are excluded. So are the requirements a spec names on a line starting
`Not built yet:`, so that one can be approved before its code exists.

- **Accept:** removing the only test for an approved requirement fails the traceability step.
- **Accept:** a requirement on a `Not built yet:` line needs no test, and an ID on that line that its
  spec does not define fails the traceability step.

### PLAT-6 Design system only [Decided]

Screens use the tokens and components of the [design system](../design-system/README.md). If the
design system lacks something, it is added there first.

- **Accept:** the design check, `node design-system/checks/static.mjs --scan <app source folder>`
  (Node 22), passes. It fails on a colour value written outside the design token files.
- **Accept (person):** the owner approves reference screenshots of each screen once. Later runs
  compare against them and fail on a difference.

## Open question

Other devices at home can only present and give feedback ([SHOW-7](0009-presenting.md)). Does the
second traveller also need to plan from another computer?

## Proposed technology [Proposed]

Not yet agreed. Change freely before approval.

| Part | Proposal | Why |
| --- | --- | --- |
| Language | TypeScript for front end and back end | One language; types catch agent mistakes |
| Front end | React with Vite | Widely used, so agents write it well |
| Back end | Node HTTP API that also serves the front end | One app container |
| Storage | SQLite file in the Docker volume | No database server; easy to back up |
| Map | MapLibre GL JS with the OpenFreeMap basemap | Free, no account (see 0005) |
| Tests | Vitest for unit and API, Playwright for browser | Run headless in Docker |

Calculations (0002) are plain functions with no database or screen code, so they can be tested
directly and reused later by route search.
