# Specs

This app is built spec first. Nothing is built or changed unless a spec says so.

## The specs

| File | Covers | Status |
| --- | --- | --- |
| [0001-platform.md](0001-platform.md) | Running locally in Docker, how work is checked | Approved |
| [0002-data-and-calculations.md](0002-data-and-calculations.md) | What a trip is made of, how totals are worked out | Approved |
| [0003-planning.md](0003-planning.md) | Trips, stops, nights, legs and prices | Approved |
| [0004-iterations-and-options.md](0004-iterations-and-options.md) | Iterations, A/B options, comparing | Approved |
| [0005-map.md](0005-map.md) | The route map | Approved |
| [0006-actions.md](0006-actions.md) | The actions a person and an AI assistant share, and undo | Approved |
| [0007-assistant.md](0007-assistant.md) | Asking AI to research and update, bringing in conversations | Approved |
| [0008-activities.md](0008-activities.md) | Things to do at each stop, and whether the nights are enough | Approved |
| [0009-presenting.md](0009-presenting.md) | Presenting a trip on the TV, and feedback on it | Approved |
| [0010-look-and-feel.md](0010-look-and-feel.md) | How the screens look and work | Approved |
| [0011-when-to-go.md](0011-when-to-go.md) | Weather, crowds, holidays and events for a period, and comparing periods | Approved |
| [0012-estimates.md](0012-estimates.md) | Daily costs by place, and rough estimates for blank prices | Approved |
| [0013-currencies.md](0013-currencies.md) | Prices in their own currency, totals in one, exchange rates | Approved |
| [0014-photos.md](0014-photos.md) | Photos of places and activities in the plan | Approved |
| [0015-travel-and-time-in-places.md](0015-travel-and-time-in-places.md) | How much of a trip is travelling and how much is in places | Approved |
| [0016-videos.md](0016-videos.md) | Short video clips for highlights | Approved |
| [0017-themes.md](0017-themes.md) | Looks and colour sets for a presentation | Approved |

## Build order [Decided]

The owner agreed the order of steps 1 to 3 on 31 December 2026. Step 4 is still a proposal.

| Step | What the user gets | Specs |
| --- | --- | --- |
| 1 | Planning, comparing and the map by hand, with every change an action | 0001 to 0006, 0008 |
| 2 | Connect the Claude desktop app: start a trip from a rough idea, research, change, review, undo | AI-1, AI-2, AI-4, AI-5, AI-8, AI-10 to AI-13, AI-15 |
| 3 | Bring a conversation or Gemini share link into a trip and turn it into a plan | AI-6, AI-7, AI-9 |
| 4 | Present a trip on the TV and collect feedback, starting with a cast test (SHOW-14) | 0009 |
| Later | A chat panel in the app, route order search | Own specs |

Steps 1 to 3 make the first build. Step 4 needs only step 1, so it can move earlier, and its cast
test needs only the platform. Actions come first because adding them after the screens would mean
rewriting the screens.

Continuous integration has its own spec, [ci/SPEC.md](../ci/SPEC.md). Run `bash ci/run.sh` before
pushing.

Look and feel (colours, type, spacing, components, how each transport mode is drawn) lives in the
[design system](../design-system/README.md), not in these specs.

## Status and approval

- **Draft**: under review. No app code is written against it.
- **Approved**: the owner has said so. A pull request that changes the status records it.

Merging a draft does not approve it.

An Approved spec is often built in several pieces. Its requirements that have no code yet are named
on one line under its status, for example `Not built yet: AB-1, AB-2`, and the traceability check
asks for no test for them ([PLAT-5](0001-platform.md)). Once a requirement's tests are merged, a
spec pull request takes it off the line.

On 31 December 2026 the owner asked for the first version of the app to be built. That approves
0001 to 0009, including what they mark as proposed.

## Requirements

Each requirement has an ID (for example `VER-3`), a tag and one or more **Accept** lines.

- **[Decided]**: the owner asked for the capability or agreed to it. Exact wording and numbers are
  still open until the spec is approved.
- **[Proposed]**: a suggestion awaiting the owner's approval. Approving the spec approves it.

An Accept line is an observable outcome that a command can check. A requirement that needs a person
to judge it says **Accept (person)**.

## The change loop for agents

1. **Spec.** Change or add the requirement first, in its own pull request. Get it approved.
2. **Test.** Write tests that fail. Each test name starts with the requirement ID, for example
   `VER-3: saving as an option keeps both`.
3. **Build.** Write the code until the tests pass.
4. **Verify.** Run `docker compose run --rm verify` ([PLAT-3](0001-platform.md)). Paste its summary
   into the pull request.
5. **Report.** List the requirement IDs covered and anything not covered.

Rules:

- A code pull request never edits `specs/`. If the spec is wrong, stop and change the spec first.
- Never skip or weaken a test to get a pass.
- Expected numbers in [fixtures/](fixtures/) are part of the spec.

## Checking the specs themselves

`python3 specs/check.py` (Python 3, no packages) confirms that requirement IDs are unique, every
requirement has an Accept line, links resolve, no colour values have crept in, and the expected
numbers in the fixtures follow from the rules in 0002. It must print `OK` before a spec pull request
is opened. It is a second, independent calculation: app code must not import or copy it.

## Privacy

Booking references, names of people and payment details never go into this repository, including
in test data. Travellers in fixtures are `Traveller A` and `Traveller B`.

## Not in these specs yet

Each needs its own spec before any work: searching route orders for the best plan, flight and train
price lookup, a chat panel inside the app, stay shortlists,
suggested activities inside the app, day-by-day itinerary,
bookings, payments and reminders, importing from Wanderlog or the old spreadsheet, offline and phone
use.
