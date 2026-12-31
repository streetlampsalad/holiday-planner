# 0004 Iterations, options and comparison

Status: Approved

## Goal

Improving a plan and weighing an alternative are two different actions, and alternatives can be
compared fairly.

## Requirements

### VER-1 Drafts [Proposed]

Changing a saved version starts a draft. An option has at most one draft, shared by every screen and
the assistant. It is kept automatically, even if the browser closes, until it is saved or discarded.
The saved version is untouched meanwhile. A new trip starts as a draft of option A, and its first save
makes version 1.

- **Accept:** edit, reload the page: the draft is still there and the saved version is unchanged.
- **Accept:** a change made by the assistant appears in the draft the user has open.
- **Accept:** discard: the draft is gone and nothing else changed.

### VER-2 Save as an iteration [Decided]

"Replace with this" saves the draft as the option's new current version. The earlier version moves to
the option's history. No new option appears.

- **Accept:** importing only Europe version 1, applying version 2's changes and saving as an
  iteration gives option A with two versions, the second current.

### VER-3 Save as an alternative option [Decided]

"Keep both" saves the draft as version 1 of a new option, labelled with the next letter. The option it
came from keeps its current version. Both stay open until a decision.

- **Accept:** branch Europe option A and save: there are options A and B, A unchanged.

### VER-4 Why it changed [Proposed]

Saving takes an optional short reason and records the date. Option names can be edited ("B: add a
week in Hawaii").

- **Accept:** the reason appears in the option's history.

### VER-5 History [Proposed]

Every earlier version can be opened read-only. It can be used to start a draft, which is then saved
as an iteration or an option like any other. If the option already has a draft, it must be saved or
discarded first. History is never rewritten.

- **Accept:** restoring version 1 adds a version 3 with version 1's plan; versions 1 and 2 remain.

### VER-6 Decide [Proposed]

The user can mark one option as chosen. The others are marked not chosen, stay readable, and can be
reopened. A decision can be undone.

- **Accept:** choose B: A is marked not chosen; undo: both are open and unchanged.

### VER-7 Compare [Decided]

Any two to four versions of a trip can be shown side by side, including history. The table shows, with
the difference from the first column:

1. Nights in each place, one row per place, with its activities ([LIST-6](0008-activities.md)).
2. For each place, how you get there and leave: mode, duration, price.
3. Travel time.
4. Total cost and each traveller's share, marked incomplete if so.
5. Nights away.
6. Departure date, with what is for and against it ([WHEN-14](0011-when-to-go.md)).

Every column is converted at the same exchange rates ([FX-5](0013-currencies.md)). Places and legs
that differ are highlighted. The app does not pick a winner.

- **Accept:** Europe version 1 against version 2 shows equal nights in every place, equal cost,
  250 minutes less travel, and exactly these legs: removed Salzburg to Florence, Florence to Cinque
  Terre, Cinque Terre to Athens; added Salzburg to Cinque Terre, Cinque Terre to Florence, Florence
  to Athens.
- **Accept:** a place that is in only one column shows as absent in the other, not as 0 nights
  passing through.

### VER-8 No silent overwrite [Proposed]

Every change to a draft, and every save, says which state of the draft it was made against. If the
draft has changed since (in a second browser tab, or by the assistant), it is refused and the current
draft is shown.

- **Accept:** two sessions read the same draft and the first changes it: a change or save from the
  second is refused and nothing is lost.

## Open question

A change to a single transport leg is handled by the shortlist (PLAN-7). A whole alternative plan is
an option. Is there a need for a named A/B decision on anything smaller than a whole plan, such as one
block of the trip?
