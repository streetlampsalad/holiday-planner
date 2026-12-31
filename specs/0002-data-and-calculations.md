# 0002 Data and calculations

Status: Approved

## Terms

| Term | Meaning |
| --- | --- |
| **Trip** | One holiday idea: home, travellers, currency, optional start date and length limit |
| **Option** | One alternative for a trip still being weighed, labelled A, B, C |
| **Version** | A saved, unchangeable plan. An option is a line of versions; the newest is current |
| **Stop** | A place in a version, with a number of nights. 0 nights means passing through |
| **Leg** | Getting from one stop (or home) to the next |
| **Transport option** | One way to travel a leg, with duration and price. A leg chooses one |
| **Segment** | One vehicle within a transport option: mode, from, to |
| **Ticket** | One price that covers several legs, such as a return flight |
| **Cost item** | Any other cost in a version, such as insurance |
| **Activity** | Something to do at a stop and the time it needs ([0008](0008-activities.md)). Its price is optional |
| **Highlight** | An activity, or a journey, the travellers are most looking forward to ([LIST-10](0008-activities.md)) |
| **Note** | Text, with any links, on a trip or a stop |
| **Photo** | One picture for a place or an activity, with its credit ([0014](0014-photos.md)) |
| **Feedback** | A traveller's reaction or idea ([SHOW-8](0009-presenting.md)) |
| **Conversation** | A chat or research report brought into a trip ([AI-6](0007-assistant.md)) |

Transport modes: `flight`, `train`, `bus`, `car`, `boat`.

The exact shape is shown by [fixtures/europe-2026.json](fixtures/europe-2026.json). That format is
also the import and export format (DATA-9).

## Requirements

### DATA-1 A version is a chain [Proposed]

A version lists stops in visiting order. Legs join home to the first stop, each stop to the next, and
the last stop to home, so there is always one more leg than stops. The first and last places may
differ (open jaw).

- **Accept:** reordering, adding or removing a stop leaves exactly `stops + 1` legs.

### DATA-2 Dates follow from nights [Proposed]

Each leg has `transit_nights` (default 0; 1 for an overnight flight or train). Starting from the
trip's start date, each leg adds its transit nights and each stop adds its nights. Without a start
date, no dates are shown. A version may have its own start date, which replaces the trip's for it
([WHEN-14](0011-when-to-go.md)).

- **Accept:** Europe version 2 gives the arrival and departure dates in
  [europe-2026.expected.json](fixtures/europe-2026.expected.json), leaving 2026-05-14 and getting home
  2026-06-14.

### DATA-3 Nights [Proposed]

`nights_in_places` is the sum of stop nights. `nights_away` adds all transit nights. The length limit
applies to `nights_away`.

- **Accept:** Europe version 2 has 29 nights in places and 31 nights away.

### DATA-4 Travel time [Decided]

A version's travel time is the sum of the door-to-door minutes of each leg's chosen transport option.
Waiting between legs is not counted.

- **Accept:** Europe version 1 is 4515 minutes and version 2 is 4265 minutes.

### DATA-5 Total cost [Decided]

The trip total for a version, for all travellers, is the sum of:

| Part | Calculation |
| --- | --- |
| Transport | chosen option price per person × travellers, for legs not covered by a ticket |
| Tickets | ticket price per person × travellers, counted once |
| Stays | nightly rate (for the whole party) × stop nights |
| Daily spend | rate per person per night × travellers × nights: one line for each stop with its own rate ([EST-1](0012-estimates.md)), and one for the nights at all other stops |
| Cost items | amount, × travellers if the item is per person |
| Activities | price of each activity that has one, × travellers if it is per person ([LIST-9](0008-activities.md)). The part is left out when no activity has a price |

A price in another currency is converted at the current exchange rate, or at a rate fixed for it
([0013](0013-currencies.md)). An amount recorded as paid replaces its line
([FX-9](0013-currencies.md)). Each line (price × quantity, then
converted) is calculated with exact decimals and rounded half-up to cents. Parts and the total are
sums of those rounded lines.

- **Accept:** Europe version 2 gives transport 3500.00, tickets 11000.00, stays 10500.00, daily spend
  8700.00, cost items 833.31, total 34533.31.

### DATA-6 Split per person [Decided]

A trip has a default split in percentages that add to 100. A ticket, transport option, stay, cost
item or activity may have its own split. Each traveller's share is the sum of their percentage of every line,
rounded half-up to cents once, at the end. The last traveller gets the total minus the others, so shares always add to the total.
No budget limit is enforced.

- **Accept:** Europe version 2 at 50/50 gives 17266.66 and 17266.65.
- **Accept:** setting the long-haul ticket to 100/0 gives 22766.66 and 11766.65.
- **Accept:** a split that does not add to 100 is rejected.

### DATA-7 Missing values are visible [Proposed]

A missing price (a chosen transport option without a price or ticket, or a stop with 1 or more nights
and no nightly rate) or a missing duration never counts as zero silently. An activity's price is
optional, so one without a price is not missing. The affected total is marked
incomplete with the number of missing values.

- **Accept:** the US and Canada fixture reports 19 missing prices and 9 missing durations, and every
  total it shows is marked incomplete.

### DATA-8 Saved versions never change [Proposed]

A version keeps its own copy of its plan: stops, stop notes and activity lists, legs and their chosen transport,
tickets, stay rates, daily spend, cost items and their splits. Editing a shortlisted transport option
later does not alter any saved version. What it comes to in the trip currency follows the exchange
rates ([FX-6](0013-currencies.md)).

Home, travellers, currency, start date, default split, length limit and places belong to the trip and
apply to every version, so changing one changes what all versions show. Home and currency cannot
change once a version is saved.

- **Accept:** change a price in the Europe shortlist: the totals of versions 1 and 2 are unchanged.
- **Accept:** changing the Europe home or currency is refused.

### DATA-9 Import and export [Proposed]

A trip with all its options, versions, notes, activity lists, conversations, photos and feedback, and
the monthly conditions, dated entries and flight prices of [0011](0011-when-to-go.md) with each place's
country and regions, can
be exported to one JSON file and imported again. Photos and feedback are left out when there are none. A stop's `activities` is left out when empty. This is the backup, and how tests load fixtures. Importing fills the transport shortlist (PLAN-7) from the
versions' legs. Shortlisted options no version uses are exported under `shortlist`, which is left out
when empty. Drafts are not exported.

The trip list calls such a file a backup, never a "trip file", and makes clear that none is needed to
start.

- **Accept:** importing each fixture and exporting it gives the same data.
- **Accept:** an invalid file is rejected with a message naming the first problem, and nothing is
  saved.
- **Accept:** with no trips, the trip list says to choose New trip, and that a backup is only for a
  trip saved earlier with Export. The button that loads one is named Import a backup.

### DATA-10 Where a figure came from [Proposed]

Every price, rate and duration has a `basis`:

| Basis | Meaning |
| --- | --- |
| `typed` | The user entered or confirmed it. Assumed when not stated |
| `sourced` | The assistant found it and gives a link. The app does not check the link |
| `estimate` | The assistant's figure with no link, or one the app worked out ([EST-3](0012-estimates.md)) |

It may also record a `source` (free text or link) and a `checked_on` date. A total that includes an
`estimate` is marked and counts them. The user can confirm a figure with an ordinary update, which
makes it `typed`.

- **Accept:** a source and date entered on a transport option are shown with it and survive
  export and import.
- **Accept:** an assistant price with no link is stored as `estimate` and marks the totals that use
  it. Confirming it removes the mark.

### DATA-11 Notes [Proposed]

A trip and each stop take notes: text, any links, and who wrote it (user or assistant). Stop notes are
part of the version.

- **Accept:** a note added to a stop is still on that stop after it is moved, saved, exported and
  imported.
