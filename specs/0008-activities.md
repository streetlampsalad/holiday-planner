# 0008 Activity lists

Status: Approved

## Goal

Keep a loose list of things to do at each stop, each taking some time, so it is easy to see whether
the nights are enough. It is not a day-by-day itinerary: most days stay empty, and nothing has to be
given a day.

## Terms

| Term | Meaning |
| --- | --- |
| **Activity** | Something to do at a stop, such as a theme park, with the time it needs |
| **Time needed** | In days, in halves: 0, 0.5, 1, 1.5 and so on. 0 is for reference only |
| **Planned days** | The sum of the time needed by a stop's activities, with or without a day |
| **Free days** | The stop's nights minus its planned days. Below zero the stop is **over** |
| **Day** | Optional. Day 1 is the day of arrival; the last day, nights + 1, is the day of leaving |

## Requirements

### LIST-1 A list for each stop [Decided]

Each stop has its own list of activities, which may be empty. An activity needs only a name. It also
takes a time needed (1 day when not given), a day, a note and a link. A place visited twice has a
list for each visit. Activities change nothing else: not cost, travel time, nights or dates.

- **Accept:** an activity added with only a name has 1 day and no day number.
- **Accept:** adding activities to Europe version 2 leaves its totals, dates and travel time as in
  the expected file.
- **Accept:** a time needed that is negative or not a multiple of 0.5 is refused.

### LIST-2 See whether the nights are enough [Decided]

A stop that has activities shows its planned days against its nights and says, in words, how many
days are free, that it is full, or how many days it is over. A stop without activities shows none of
this. Being over is a warning, not a block. The version's totals area says how many stops are over.

A stay of N nights counts as N days to fill: the days of arriving and leaving count as half a day
each. The app does not take travel hours off; a person who wants time to recover or pack adds it as
an activity.

- **Accept:** the steps in
  [us-canada.activities.json](fixtures/us-canada.activities.json) give the planned and free days in
  [us-canada.activities.expected.json](fixtures/us-canada.activities.expected.json).
- **Accept:** a draft with a stop over can still be saved.

### LIST-3 Put an activity on a day [Decided]

An activity may be given a day of its stay, or left without one. The list shows activities with a day
first, in day order, then the rest in the order they were added. With a trip start date, each day also
shows its calendar date.

An activity with a day fills that day and, if it needs more than 1 day, the days after it, at most 1
day each. A day filled with more than 1 day is marked. Choosing a day outside the stay is refused.

- **Accept:** the steps in the fixture mark the days listed as `full_days` in the expected file.
- **Accept:** on Europe version 2, day 2 of the Salzburg stop shows 2026-05-19.

### LIST-4 When nights or order change [Proposed]

Activities stay with their stop when it is moved, and keep their day number, so their dates move with
the stop. Changing nights never removes an activity or its day. One whose day, or last day, is now
past the day of leaving is marked "No longer fits" and fits again if the nights come back.

Removing a stop removes its activities. The screen says how many went, and undo
([ACT-4](0006-actions.md)) brings them back. An activity can be moved to another stop; it then has no
day.

- **Accept:** the fewer nights, nights back, stop moved, stop removed and activity moved steps in the
  fixture give the lists in the expected file.

### LIST-5 Iterations and options [Proposed]

Activities are part of the version, like stop notes ([DATA-8](0002-data-and-calculations.md)). Adding
or changing one is a change to a draft ([VER-1](0004-iterations-and-options.md)). Both "Replace with
this" and "Keep both" carry every list over. After that, each option's lists are its own.

- **Accept:** save as a new option and add an activity to it: option A's lists are unchanged.
- **Accept:** restoring an earlier version restores its lists.

### LIST-6 Compare [Proposed]

Compare ([VER-7](0004-iterations-and-options.md)) shows, under each place's nights, its planned and
free days and its activities. Activities are matched between columns by place and name, ignoring
capitals and surrounding spaces. Those in only one column, and those whose time needed differs, are
highlighted. Which day they are on is not compared. A place visited twice adds its visits together.

- **Accept:** the compare step in the fixture gives the rows in the expected file.

### LIST-7 By hand or by assistant [Decided]

Activities are added, changed, moved and removed with the actions in [0006](0006-actions.md), from a
screen or by the assistant, including from research and from a conversation brought into the trip
([0007](0007-assistant.md)).

- **Accept:** running the fixture steps gives the same result as the person and as the assistant.

### LIST-8 Estimated time is marked [Proposed]

Time needed follows [DATA-10](0002-data-and-calculations.md): a figure from the assistant is
`sourced` or `estimate`. Planned and free days that include an `estimate` start with `~`. The user
confirms a figure with an ordinary change.

- **Accept:** a time needed given by the assistant with no link marks that stop's planned and free
  days, and changing it by hand removes the mark.

## Screens

Each stop in the plan grid ([PLAN-4](0003-planning.md)) shows its planned days and opens to its list.
The list and the day meter come from the [design system](../design-system/README.md).

## Open questions

- Should an activity carry a price that counts in the trip total? For now costs are entered
  separately as cost items ([PLAN-9](0003-planning.md)).
- Is there a need to copy activities from one option to another after they have split?

## Not included

Times of day, fixed calendar dates such as a match or a concert, opening hours, booking state,
activities on the map, suggested lists for a place, and a day-by-day itinerary.
