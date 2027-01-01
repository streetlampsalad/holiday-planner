# 0006 Actions: one way to change anything

Status: Approved

## Goal

A person and an AI assistant can do the same things, through the same actions, under the same rules.
Anything the assistant changes can also be changed by hand.

## Actions

A **change** to a **draft** is a change to the plan being worked on. It is unsaved and can be undone.
Everything else belongs to the trip and takes effect at once. The assistant's actions never wait for
the person ([AI-10](0007-assistant.md)).

| Item | Actions | In a draft? |
| --- | --- | --- |
| Trip | `trip.create`, `trip.update`, `trip.archive`, `trip.restore`, `trip.delete` | No |
| Place | `place.add`, `place.update`, `place.remove` | No |
| Place photo | `place.set_photo`, `place.remove_photo` | No |
| Activity photo ([PIC-5](0014-photos.md)) | `activity.set_photo`, `activity.remove_photo` | No |
| Shortlisted transport | `transport.add`, `transport.update`, `transport.remove` | No |
| Trip note | `note.add`, `note.update`, `note.remove` | No |
| Stop | `stop.add`, `stop.move`, `stop.update`, `stop.remove` | Yes |
| Leg | `leg.update`, `leg.choose_transport` | Yes |
| Ticket | `ticket.add`, `ticket.update`, `ticket.remove` | Yes |
| Cost item | `cost.add`, `cost.update`, `cost.remove` | Yes |
| Daily spend | `plan.set_daily_spend`, and `stop.set_daily_spend` for one stop ([EST-1](0012-estimates.md)) | Yes |
| Blank prices | `plan.fill_estimates` ([EST-3](0012-estimates.md)) | Yes |
| Times of leaving and getting home | `plan.set_times` ([TIME-7](0015-travel-and-time-in-places.md)) | Yes |
| Departure date of an option ([WHEN-14](0011-when-to-go.md)) | `plan.set_start_date` | Yes |
| Stop note | `stop.note_add`, `stop.note_update`, `stop.note_remove` | Yes |
| Activity | `activity.add`, `activity.update`, `activity.move`, `activity.remove` | Yes |
| Draft | `draft.start`, `draft.undo`, `draft.discard`, `draft.save` | |
| Option | `option.rename`, `option.choose`, `option.reopen` | No |
| Conversation | `conversation.add`, `conversation.remove` | No |
| Feedback | `feedback.add`, `feedback.resolve`, `feedback.remove` | No |
| Monthly conditions ([WHEN-15](0011-when-to-go.md)) | `conditions.set_month`, `conditions.clear_month`, `conditions.get_weather`, `conditions.get_crowds` | No |
| Dated entry | `conditions.add_date`, `conditions.update_date`, `conditions.remove_date`, `conditions.get_holidays`, `conditions.get_park_hours` | No |
| Flight price | `conditions.set_fare`, `conditions.remove_fare` | No |

`draft.save` must say which kind: `iteration` ("Replace with this") or `option` ("Keep both"). There
is no default.

Actions not built yet: `activity.set_clip`, `activity.remove_clip`, which put a highlight's video on
and take it off, outside a draft ([CLIP-1](0016-videos.md)).

In a draft, a stop is addressed by its position, a leg by its number, and an activity by its stop and
its position in that stop's list in the order added, counting from 1.
[fixtures/europe-2026.actions.json](fixtures/europe-2026.actions.json) is a worked script.

## Requirements

### ACT-1 Every change is an action [Proposed]

Data changes only through the actions above, served by the app. The screens and the assistant both
use them. Each action publishes the shape of its input.

- **Accept:** `GET /api/actions` lists every action in the table with its input shape.
- **Accept:** no other endpoint changes data, apart from the person putting something back
  ([AI-11](0007-assistant.md)).

### ACT-2 Anything can be done by hand [Decided]

Every action can be performed from a screen, with no assistant set up.

An action that serves a later build step (place photos, conversations, feedback) gets its screen with
that step. Until then the app serves and stores it without one.

- **Accept:** a browser test performs each action in the table that has its screen.

### ACT-3 Same rules for both [Decided]

Checks, calculations and the draft, iteration and option rules live in the actions, not the screens.

- **Accept:** running the worked script on a draft of Europe version 1, then saving as an iteration,
  gives the expected results of version 2, whether sent as the person or as the assistant.
- **Accept:** invalid input, such as negative nights or a split that does not add to 100, is refused
  with the same message for both, and nothing changes.

### ACT-4 Who changed what, and undo [Proposed]

Each change records who made it (person or assistant) and when. `draft.undo` steps back one change,
latest first. All the changes from one request to the assistant undo as one step.

- **Accept:** an assistant request that makes three changes, then one change by hand: the first undo
  removes the hand change, the second removes all three, and the draft matches its starting point.

### ACT-5 Read what you can see [Proposed]

The assistant can read everything a person can see, including drafts, comparisons and totals as the
app calculated them. It never works out totals itself.

- **Accept:** reading the comparison of Europe versions 1 and 2 returns the same nights, costs,
  travel minutes and changed legs that the compare screen shows.
