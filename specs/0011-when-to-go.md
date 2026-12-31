# 0011 When to go

Status: Approved

Not built yet: WHEN-1, WHEN-2, WHEN-3, WHEN-4, WHEN-5, WHEN-6, WHEN-7, WHEN-8, WHEN-9, WHEN-10, WHEN-11, WHEN-12, WHEN-13, WHEN-14, WHEN-15, WHEN-16, WHEN-17

## Goal

Show what travelling in a given period means for a trip, stop by stop: weather, crowds, cost, public
and school holidays, events and theme park hours. Let two periods be compared by their pros and cons.

This informs a decision and never makes it. The travellers like shoulder months, with good rather
than perfect weather, fewer people and lower prices. That is a preference, not a rule: a trip may be
in peak season, or built around an event on a fixed date and shifted only a few days.

Everything here about weather is an average of past years, not a forecast. Crowd and cost levels are
estimates.

On 31 December 2026 the owner approved this spec, including what it marks as proposed, and said:
place locations may be sent to the lookup services; the weather limits are about right, and the fewer
wet days the better; rough crowd estimates by month from general travel information are good enough.

## Terms

| Term | Meaning |
| --- | --- |
| **Period** | When a plan would happen: a departure date. Each stop's dates follow from it ([DATA-2](0002-data-and-calculations.md)) |
| **Monthly conditions** | For a place and a month: weather, crowd level, cost level |
| **Dated entry** | Something on certain dates at a place or at home: public holiday, school holiday, event, busy, quiet or closed |
| **Wanted event** | An event entry the travellers want to be there for |

| Factor | Levels |
| --- | --- |
| Weather | `ideal`, `fair`, `poor` |
| Crowds | `quiet`, `moderate`, `busy` |
| Cost | `low`, `mid`, `high` |

A level that has not been filled in is `unknown`. It is never counted as good or bad.

Conditions, dated entries and flight prices belong to the trip, like places, so every option and
version sees the same ones.

## Requirements

### WHEN-1 Informs, never limits [Decided]

No period is refused, hidden, filtered out or ranked. The app names no best month and raises no
warning that must be cleared. A draft with any departure date can be saved.

- **Accept:** a departure date on which every stop has poor weather, is busy and costs most is
  accepted, saved and shown like any other.
- **Accept:** the year view (WHEN-10) shows all twelve months, in calendar order, with none marked as
  the one to choose.

### WHEN-2 Monthly conditions for a place [Proposed]

A place takes, for any month, average high and low temperature, wet days, a crowd level and a cost
level. Each has its basis, source and date checked
([DATA-10](0002-data-and-calculations.md)). They are filled by the lookups below, by hand or by the
assistant. A lookup never overwrites a figure typed by hand. Cost means what stays and things to do
cost there that month; no free source for it was found.

The weather level follows from the numbers, unless the user sets it:

| Level | Rule |
| --- | --- |
| `ideal` | average high 18 to 28 °C and at most 6 wet days |
| `poor` | average high under 12 °C or over 32 °C, or more than 12 wet days |
| `fair` | anything else |

- **Accept:** the levels for the places in
  [europe-2026.when.json](fixtures/europe-2026.when.json) follow the table, and a level set by hand
  wins.
- **Accept:** conditions survive export and import, and saving a version does not copy them.

### WHEN-3 Weather from past years [Proposed]

"Get weather" fills the temperatures and wet days for the trip's places from
[Open-Meteo](https://open-meteo.com/), averaged over the last ten full years. A wet day has at least
5 mm, because the data counts light drizzle that would not spoil a day. Only coordinates are sent.
The result is stored, so it is fetched once. Places are fetched one at a time, since ten years of one
place counts heavily against the free limit; when refused, the app says which places are still to do.
It is shown as "average of" those years, with the credit Open-Meteo asks for.

- **Accept:** reading [open-meteo-sample.json](fixtures/open-meteo-sample.json), with no network,
  gives the figures in [open-meteo-sample.expected.json](fixtures/open-meteo-sample.expected.json).
- **Accept:** a refused request, or no network, is reported and changes nothing for that place.

### WHEN-4 Crowd level from visitor numbers, in Europe [Proposed]

A European place can be given its statistical region, chosen from a bundled list. "Get crowds" then
reads Eurostat's nights spent in tourist accommodation by month for the latest full year, and sets
each month against the busiest one: `busy` at 75% or more, `quiet` at 40% or less, else `moderate`.
It is shown as a figure for the whole region and that year, not for the town. A region such as
Salzburg peaks with winter sport, so the user can change any month. Elsewhere, and for cost, the
level is typed or researched.

- **Accept:** reading [eurostat-sample.json](fixtures/eurostat-sample.json) gives the levels in
  [eurostat-sample.expected.json](fixtures/eurostat-sample.expected.json).
- **Accept:** a level from Eurostat shows the region's name and the year.

### WHEN-5 Holidays, events and busy days [Decided]

A dated entry has a place or home, a kind, a name, a first and last day, a source and a date checked.
Entries are added by hand or by the assistant. A stop overlaps an entry when any day from arrival to
departure falls inside it. Home overlaps when the day of leaving or of getting back does.

- **Accept:** an entry that starts on the day a stop is left counts for that stop.
- **Accept:** entries survive export and import.

### WHEN-6 Public and school holidays looked up [Proposed]

A place takes a country and, for school holidays, a region. "Get holidays" adds the holidays for
home and each place, for the years the chosen periods touch:

| What | Source | Network |
| --- | --- | --- |
| Public holidays | the `date-holidays` package, bundled | None needed |
| School holidays where the package has them, which includes Victoria | the same | None needed |
| Other school holidays | [OpenHolidays](https://www.openholidaysapi.org/), for the countries it covers, mostly in Europe | Country and region codes are sent |

Where there is no source (school holidays in Greece, the United States and Canada among others), the
app says so, and they are added by hand or by the assistant. A place whose holidays were never looked
up for a year reads "holidays not checked", never "no holidays". Sources are credited.

- **Accept:** with the network disabled, public holidays are added for a place with a country, and
  school holidays for a home in Victoria.
- **Accept:** a saved, made-up OpenHolidays response gives school holiday entries, and asking twice
  adds nothing twice.
- **Accept:** a place never looked up is listed as not checked.

### WHEN-7 Theme park opening hours [Proposed]

A dated entry can name a theme park. The park is chosen from
[ThemeParks.wiki](https://www.themeparks.wiki/)'s list, and "Get park hours" reads it for the days of
the stay: opening and closing times, days shut and ticketed events that end the day early. A shut day
becomes a `closed` entry; the hours show on each day (WHEN-12). Only the park's identifier is sent. Parks
publish a few months ahead, so a day with no answer reads "not published yet". The credit the site
asks for is shown.

These are hours, not crowds. No free source of past crowds that the app may use was found, so the
best months and days for a park are read from a site such as Thrill Data and recorded as `quiet` and
`busy` entries, with the link (WHEN-16).

- **Accept:** a saved, made-up schedule response gives each day's hours, and marks a closed day and
  an early close.
- **Accept:** a day with no schedule reads "not published yet".

### WHEN-8 What a period means for the trip [Decided]

For a plan and a departure date, the app shows each stop with its dates, its conditions and the dated
entries it overlaps, then:

| List | Holds |
| --- | --- |
| **For** | Nights with ideal weather, quiet or low cost; `quiet` entries; wanted events you are there for |
| **Against** | Nights with poor weather, busy or high cost; public holidays, school holidays, `busy` and `closed` entries; wanted events you miss |
| **Also on** | Other events |

Each night takes the conditions of the month it falls in, so a stop can span two. Nights in transit
are not counted. Fair, moderate and mid are shown but are neither for nor against. Unknown nights and
places not checked are listed. Also shown is the number of wet days to expect on the nights with known
weather: each night adds its month's wet days divided by the days in that month, and the sum is
rounded to one decimal. Fewer is better. The order of stops matters: moving a stop changes its dates, and so
what is shown.

- **Accept:** Europe version 2 leaving 2027-05-14 and 2027-09-10 gives the stops and lists in
  [europe-2026.when.expected.json](fixtures/europe-2026.when.expected.json).

### WHEN-9 Compare periods [Decided]

Two to four departure dates for one plan can be shown side by side: each stop's dates and conditions,
the lists of WHEN-8 and the flight price (WHEN-13). Differences are highlighted. "Use this date" sets
it on the draft (WHEN-14).

- **Accept:** comparing the two fixture dates shows each one's lists from the expected file.

### WHEN-10 The year at a glance [Proposed]

A grid with the plan's stops as rows and departure months as columns, using the 15th of each month.
Each cell shows that stop's weather, crowd and cost levels on those dates and how many dated entries
it overlaps. Below are the flight price and the count of nights at each level. Levels are told apart
by words or icons as well as colour.

- **Accept:** the May column for Europe version 2 matches WHEN-8 for 2027-05-15.
- **Accept:** moving a stop changes its row without fetching anything.

### WHEN-11 An event on a fixed date [Decided]

An event entry can be marked as wanted. For each one, the app lists the departure dates that put you
at its place on at least one of its days, with each date's count of poor, busy and high-cost nights
and of holidays. Picking another date, or changing the plan, is never blocked; a missed wanted event
is listed under Against.

- **Accept:** in the fixture, the event in Florence on 2027-05-30 lists departures 2027-05-11 to
  2027-05-17.

### WHEN-12 The best day at a stop [Decided]

A stop opens to its days, with date, weekday and the dated entries on each, so a day can be chosen
for something such as a theme park. An entry can name what it is about ("Disneyland"). An activity is
put on a day with [LIST-3](0008-activities.md).

- **Accept:** a `busy` entry on one day of a stop shows on that day only, and an activity can still
  be put there.

### WHEN-13 Flight price by month [Proposed]

The trip keeps a price per person for its main flights by departure month, typed or researched, with
source and date checked. It is for comparing periods and changes no total; the plan's ticket
([PLAN-8](0003-planning.md)) still does that.

- **Accept:** adding prices for two months leaves every version's total unchanged, and each period
  shows its month's price or "not known".

### WHEN-14 Each option can have its own date [Proposed]

A version can have its own departure date, which replaces the trip's for that version. Setting it is
a change to a draft. So "May or September?" is two options. The version comparison
([VER-7](0004-iterations-and-options.md)) then also shows each column's departure date and its For
and Against lists. A trip with no date still works: choose periods in WHEN-9 or WHEN-10.

- **Accept:** option A in May and option B in September show different dates and the same total.
- **Accept:** a version with no date of its own uses the trip's, as today.

### WHEN-15 By hand or by assistant [Decided]

Everything here can be done from a screen or by the assistant, with these actions:

| Item | Actions | In a draft? |
| --- | --- | --- |
| Monthly conditions | `conditions.set_month`, `conditions.clear_month`, `conditions.get_weather`, `conditions.get_crowds` | No |
| Dated entry | `conditions.add_date`, `conditions.update_date`, `conditions.remove_date`, `conditions.get_holidays`, `conditions.get_park_hours` | No |
| Flight price | `conditions.set_fare`, `conditions.remove_fare` | No |
| Departure date | `plan.set_start_date` | Yes |

The assistant can read every period view, so it can be asked "what would we hit if we left a week
later?". Its figures are `sourced` with a link or else `estimate` ([AI-4](0007-assistant.md)), and
are marked as such. Its actions take effect at once ([AI-10](0007-assistant.md)). What it removes or
replaces can be put back ([AI-11](0007-assistant.md)), and a figure the user typed stays unless the
user asked for it to change ([AI-12](0007-assistant.md)).

- **Accept:** an assistant's crowd level with no link shows as an estimate until the user confirms
  it.
- **Accept:** an assistant change to a typed level is refused unless the call says the user asked.

### WHEN-16 Credit, and no collecting from sites that did not offer it [Proposed]

A figure read from a site is shown with the site's name and link. For this spec the app fetches only
from Open-Meteo, Eurostat, OpenHolidays and ThemeParks.wiki. It does not download data from Thrill
Data, whose terms ask for permission before an app is built on its data, from Disney, whose terms
forbid automated access, or from Queue-Times' statistics pages, which its API terms do not cover. The
travellers read those sites and record what they need.

- **Accept:** an entry sourced from a link shows that link, after export and import too.
- **Accept:** the only outside addresses added to the app's code for this spec are the four above.

### WHEN-17 Rough figures are enough [Decided]

Crowd and cost levels are a rough guide. Any level the user did not type is shown as rough. When the
assistant fills a trip in, it gives a crowd level and a cost level to each month of each stay, from
general travel knowledge when it has nothing better, marked `estimate`.

- **Accept:** a level from the assistant or a lookup shows as rough, and one typed by the user does
  not.
- **Accept:** reading a period as the assistant names each place and month with no crowd or cost
  level.

## Changes to other specs

Made with the approval:

| Spec | Change |
| --- | --- |
| [0001](0001-platform.md) PLAT-2 | Coordinates, country, region and theme park identifiers leave the computer when the user asks for a lookup |
| [0002](0002-data-and-calculations.md) | A version may have its own departure date (DATA-2, DATA-8); places take a country, a school region and a statistical region; export includes conditions, entries and prices (DATA-9) |
| [0004](0004-iterations-and-options.md) VER-7 | Compare shows departure dates and the For and Against lists |
| [0006](0006-actions.md) | The actions in WHEN-15 |
| [0007](0007-assistant.md) AI-11 and AI-12 | Conditions, entries and prices can be put back, and typed figures stay |

The design system needs a period grid and a pros and cons list before these screens are built
([PLAT-6](0001-platform.md)).

## Not included

Weather forecasts, sea temperature, searching flight or hotel prices, attraction and activity
listings for a place, event ticket listings, suggesting a period or a route order, and showing any of
this in a presentation.
