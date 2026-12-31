# 0015 Travelling against time in places

Status: Approved

Not built yet: TIME-1, TIME-2, TIME-3, TIME-4, TIME-5, TIME-6, TIME-7

## Goal

Of the whole trip, from leaving home to arriving back, show how much goes on travelling and how much
is spent in the places. It helps choose between options, between iterations, and between ways of
doing one leg, such as a 2 hour flight or a 6 hour train.

On 31 December 2026 the owner asked for this breakdown. That approves this spec as work to do. The
choices marked proposed are open to change once seen.

## Where it comes from

The owner's spreadsheet for a past trip divided total travel hours by "vacation hours": the time at
each stop, less 8 hours of sleep a night, plus 2 hours of airport time for each flight. This spec
keeps the idea and the 8 hours, and changes three things:

- Airport time counts as travelling, not as holiday.
- The share is of all waking time, travel included, so it can never pass 100%.
- Travel is hours really spent. The spreadsheet's outbound flight was 20 hours, which is the
  difference between the local clock times. Eight hours of time zones make it about 28.

For the last version of that trip the spreadsheet had 435 hours in places before airport time. The
rules below give 441.

## Terms

| Term | Meaning |
| --- | --- |
| **Whole trip** | From leaving home to arriving back home |
| **Travelling** | The travel time of [DATA-4](0002-data-and-calculations.md): door-to-door time of every leg |
| **Asleep** | 8 hours for each night in a place |
| **Awake in places** | The whole trip, less travelling, less asleep |
| **Travel share** | Travelling ÷ (travelling + awake in places), as a whole percentage |
| **Extra time** | The part of a door-to-door time spent getting to and from the station or airport, checking in, and waiting |

## Requirements

### TIME-1 The whole trip in three parts [Decided]

Each version shows its travelling, awake in places and asleep time, which add up to the whole trip,
and its travel share. The share is rounded half-up. The travel time of DATA-4 does not change.

- **Accept:** each version of the Europe fixture gives the minutes and share in
  [europe-2026.time.expected.json](fixtures/europe-2026.time.expected.json).
- **Accept:** for each of them the three parts add up to the whole trip.

### TIME-2 Works from nights alone [Proposed]

The whole trip is 24 hours for each night away. With nothing more known, it is taken that the trip
gets home at the time of day it left, and the figures that depend on this start with `~`. No start
date is needed.

A version may also have the local time it leaves home and the local time it gets home. The whole trip
then becomes nights away × 24 hours, plus the time of getting home, less the time of leaving. Both
are needed; one alone changes nothing. They belong to the version, because flights differ between
options. The plan shows them beside home at each end.

Both times are at home, so time zones never enter into it. A clock change at home while away, which
is an hour, is ignored.

- **Accept:** Europe version 2, leaving at 11:00 and getting home at 18:00, gives the `A2 with times`
  entry in the expected file.
- **Accept:** with only one of the times, or without a start date, the figures are those of `A2`.
- **Accept:** a time that is not a time of day, such as 25:00, is refused.
- **Accept:** both times survive saving, export and import, and are left out of the file when not set.

### TIME-3 What counts as travelling [Proposed]

- **Waiting** inside a leg counts, such as a layover or a change of trains. It is part of the
  door-to-door time.
- **Overnight travel** counts in full, including sleep on the way. No sleep is taken off for a night
  in transit, because it is not a night in a bed.
- **Passing through** a stop with 0 nights counts as time in places. If it is only a wait between
  flights, it belongs in the next leg's door-to-door time.
- **Time zones** do not count. A duration is hours really spent, not the difference between two local
  clock times. The form says so, and so does the description the assistant reads.
- **Trips out for the day** and getting around a city are time in places.

- **Accept:** choosing a 10 hour night train with 1 night on the way, in place of a 6 hour day train,
  adds 4 hours of travelling, 24 hours to the whole trip and nothing to asleep.

### TIME-4 Door to door, so ways compare fairly [Proposed]

A way of travelling may say how much of its door-to-door time is extra time. The form asks for time
on board and extra time and adds them up. For a new way that includes a flight, extra time starts at
2 hours, the spreadsheet's figure, and can be changed before saving. Otherwise it starts empty.

Extra time is stored as `extra_minutes`, a part of `duration_minutes` and never more than it. Saved
plans are not changed: a leg with a flight and no extra time is counted as "may leave out airport
time", and the plan says how many there are. Giving 0 says there is none.

Extra time follows the duration's basis ([DATA-10](0002-data-and-calculations.md)).

- **Accept:** adding a flight with 2 hours on board and the extra time left as it starts stores 240
  minutes, 120 of them extra.
- **Accept:** extra time longer than the door-to-door time is refused, as is extra time without one.
- **Accept:** Europe version 2 says 7 flights may leave out airport time. Giving one of them extra
  time, or 0, makes it 6.
- **Accept:** extra time survives choosing, saving, export and import, and is left out of the file
  when not given.

### TIME-5 Unknown is not zero [Proposed]

While any leg has no travel time, awake in places and the travel share are not shown. The plan says
how many travel times are missing ([DATA-7](0002-data-and-calculations.md)). The same goes for a
plan whose travelling and sleep do not fit in the whole trip.

A travel time that is an `estimate` puts `~` before the figures that use it.

- **Accept:** the US and Canada fixture gives no awake time and no share, and its 9 missing travel
  times are named.

### TIME-6 See it where choices are made [Decided]

- **A plan** shows the three parts as one bar under its totals, with the travel share and awake time
  in words.
- **Comparing** ([VER-7](0004-iterations-and-options.md)) shows the travel share with the travel
  time, and a row for awake time in places with the difference from the first column.
- **A draft** shows how much awake time it gains or loses against the version it started from.
- **Choosing how to do a leg** shows, for each way, its door-to-door time with the extra time named,
  and how much longer or shorter it is than the chosen one.

The bar comes from the [design system](../design-system/README.md). It is never the only place a
figure appears. The first three rows of a comparison stay as [UX-9](0010-look-and-feel.md) has them,
and the plan still fits as [UX-4](0010-look-and-feel.md) asks.

- **Accept:** comparing Europe versions 1 and 2 shows 15% and 14%, and 4h 10m more awake time in
  places for version 2.
- **Accept:** a leg with a 4 hour flight chosen and a 6 hour train beside it says the train is 2 hours
  longer.

### TIME-7 By hand or by assistant [Decided]

The assistant reads the same breakdown, worked out by the app, for a version, a draft and a
comparison. `plan.set_times` sets or clears the times of leaving and getting home, in a draft.
`transport.add` and `transport.update` take the extra time. Undo covers them like any other change.

- **Accept:** setting the times and the extra time gives the same figures as the person and as the
  assistant, and undoing the times brings the earlier figures back.

## Not included

Working out a duration from local departure and arrival times, clock times for each leg, waking hours
for each stop, a chosen number of sleeping hours, jet lag, the Present view
([0009](0009-presenting.md)), and searching for the route with the least travelling.
