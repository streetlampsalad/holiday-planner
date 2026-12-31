# 0003 Trips and planning

Status: Approved

## Goal

Keep several holiday ideas, and build each one from stops, nights, order, transport and costs.
Calculations follow [0002](0002-data-and-calculations.md). Saving follows
[0004](0004-iterations-and-options.md).

## Requirements

### PLAN-1 Trip list [Decided]

The home screen lists all trips. Each shows its name, number of options, and for each option the
nights away and total cost (marked incomplete if so).

- **Accept:** with both fixtures loaded, two trips are listed with the values in the expected files.

### PLAN-2 Create, rename and archive a trip [Proposed]

A new trip needs only a name. Home, travellers (two by default), currency (AUD by default), start
date, length limit and default split can be set or changed at any time. Archiving hides a trip and
can be undone. Deleting asks for confirmation.

- **Accept:** a trip made with only a name can be opened and given its first stop.
- **Accept:** an archived trip leaves the list and can be restored unchanged.

### PLAN-3 Places [Proposed]

A place has a name and coordinates. The app searches a place list bundled with it (no internet
needed). A place not in the list can be added by typing its name and clicking the map.

- **Accept:** searching "Krakow" and "Salzburg" returns them with coordinates, with the network
  disabled.
- **Accept:** a hand-placed place appears on the map where it was put.

### PLAN-4 Plan grid [Decided]

A version is shown as one screen: stops in order with nights and dates, and between them each leg
with mode, duration and price. Totals (nights, travel time, cost, share per traveller) stay visible.
A stop may be a placeholder such as "Greek island", placed by hand (PLAN-3). Each stop also shows its
planned days and opens to its activity list ([0008](0008-activities.md)).

- **Accept:** Europe version 2 shows all its stops, legs, dates and totals matching the expected file.

### PLAN-5 Edit a plan [Decided]

In a draft the user can add, remove and reorder stops, change nights, and change the chosen transport
option. Dates and totals update immediately, along with the difference from the saved version the
draft started from.

- **Accept:** from Europe version 2, moving one night from Florence to Salzburg gives Salzburg 7 and
  Florence 5, Cinque Terre from 2026-05-25, total 34433.31 (100.00 less), travel time unchanged.

### PLAN-6 Length limit [Decided]

When a length limit is set, the draft shows nights under or over it. Going over is a warning, not a
block.

- **Accept:** with a limit of 30, Europe version 2 shows "1 night over" and can still be saved.

### PLAN-7 Shortlisted transport [Decided]

For each pair of places the trip keeps a shortlist of transport options, entered by hand or by the
assistant, each with segments, door-to-door duration, price per person, source and date checked. A leg
chooses one. The shortlist is remembered by pair and direction, so reordering stops reuses what was
already entered. A leg whose two places a reorder leaves unchanged keeps its choice; a leg between a
new pair starts with none. A draft leg follows later edits to the option it chose; saved versions do
not.

- **Accept:** add two options Salzburg to Florence, choose the second: totals use it.
- **Accept:** reorder stops away from that pair and back: both options are still listed.
- **Accept:** a leg with no options yet can be saved and counts as missing (DATA-7).

### PLAN-8 Tickets that cover several legs [Proposed]

The user can add a ticket with one price per person and mark the legs it covers, for return and open
jaw flights. If a reorder removes a covered leg, the draft warns before it can be saved.

- **Accept:** the Europe long-haul return (5500.00 per person) covers the first and last legs and is
  counted once.
- **Accept:** removing Amsterdam as the first stop warns that the ticket no longer matches.

### PLAN-9 Stay rate, daily spend and other costs [Proposed]

Each stop takes a nightly rate for the whole party. A version takes a daily spend per person per
night, which a stop can replace with its own ([EST-1](0012-estimates.md)), and any number of named cost items.
Each of these, like every price, may be in any currency ([FX-1](0013-currencies.md)).

- **Accept:** changing the daily spend from 150 to 160 on Europe version 2 raises the total by
  580.00.

## Screens

1. Trip list.
2. Trip: its options, each with its current version, history and compare.
3. Plan: grid and map side by side.
4. Compare.
5. Present and feedback ([0009](0009-presenting.md)).

Layout and components come from the [design system](../design-system/README.md).
