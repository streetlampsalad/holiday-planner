# 0010 Look and feel of the screens

Status: Approved

Not built yet: UX-13, UX-14

## Goal

The screens feel modern and simple to use: the thing being decided is easy to see, and everything
else stays out of the way until it is wanted.

On 31 December 2026 the owner asked for the design and UX to be improved until the app feels modern
and simple to use, with typography researched and defined. That approves this spec as work to do.
The choices marked proposed are judged by the owner from before and after pictures (UX-12).

## What the screens got wrong

Seen on 31 December 2026 with both fixture trips at 1440×900:

- Almost every row carried bordered buttons, so controls outweighed the trip.
- Only five of the eight Europe stops fitted on the plan screen.
- Leg labels on the map covered pins and each other.
- The trip screen listed every saved way of travelling and every place at full length.
- A new trip hid "Add a stop" below the costs.

## Requirements

### UX-1 One type system [Decided]

All text uses the type styles of the [design system](../design-system/README.md): one bundled family,
a fixed set of sizes, body text large enough to read comfortably.

- **Accept:** on the trip list, trip, plan and compare screens, every piece of visible text has a
  size that one of the design system's type styles has, and the bundled font is loaded.

### UX-2 A header that says where you are [Proposed]

Every screen has the same header: the app's name, which leads to the trip list, and inside a trip the
way back to the trip.

- **Accept:** the header's links are not underlined, and on a plan the header names the trip.

### UX-3 Quiet rows [Proposed]

In a list (stops, legs, activities, places, ways of travelling, history, notes), the content leads.
Buttons that act on one row have no border or fill until pointed at or focused, and stay usable by
keyboard.

- **Accept:** at rest, no icon button on the trip or plan screen has a visible border or fill.

### UX-4 The whole route at a glance [Proposed]

The plan shows the route as one connected line of stops and legs, compact enough that a month-long
trip can be read without scrolling.

- **Accept:** at 1440×900, with Europe version 2 and no draft, all eight stops and the home row at
  both ends are visible in the plan without scrolling.

### UX-5 Totals stay visible [Proposed]

The total, nights, travel time and each traveller's share are a short summary that stays in place
while the route scrolls, keeping [PLAN-4](0003-planning.md).

- **Accept:** at 1280×600, after scrolling the plan to its end, the totals are still in view.

### UX-6 A map that stays readable [Proposed]

A leg's label on the map is its mode's icon, with the mode's name for screen readers and on hover.
A label that would cover a pin or a place name is left out until there is room. The line's pattern,
the legend and the leg list still tell the mode ([MAP-3](0005-map.md)).

- **Accept:** on opening each fixture trip, no visible leg label overlaps a pin or a place name.

### UX-7 A trip list that says where each trip goes [Proposed]

Each option on the home screen shows its places in order with its nights and total. The whole card
opens the trip. Archiving and deleting are behind one menu on the card.

- **Accept:** the Europe card lists Krakow, Salzburg, Cinque Terre, Florence, Athens, Rhodes and
  Amsterdam in that order.
- **Accept:** "Delete" is not visible until the card's menu is opened.

### UX-8 A trip screen that reads as a summary [Proposed]

Options come first, each with its total, nights, travel time and shares side by side. Places, ways of
travelling, notes and conversations are tabs below, one shown at a time.

- **Accept:** on opening the Europe trip, the list of ways of travelling is not shown; choosing its
  tab shows it.

### UX-9 A comparison that leads with what differs [Proposed]

The comparison starts with total cost, travel time and nights for each version. Each place then has
one row with its nights and how you get there and leave, keeping [VER-7](0004-iterations-and-options.md).

- **Accept:** comparing Europe versions 1 and 2, each place has one row for nights and travel
  together.
- **Accept:** total cost, travel time and nights away are the first rows.

### UX-10 A new trip starts with its first stop [Proposed]

On a plan with no stops, the box for adding a stop is at the top, above costs.

- **Accept:** on a new trip at 1280×800, "Add a stop" is in view and above "Tickets and other costs".

### UX-11 Every screen passes the basic checks [Proposed]

No screen scrolls sideways or has accessibility violations that an automated check can find.

- **Accept:** at 1280×800 and 1440×900, the trip list, trip, plan, compare and saved version screens
  have no [axe-core](https://github.com/dequelabs/axe-core) violations outside the map canvas and no
  sideways scrolling of the page.

### UX-12 It feels modern and simple [Decided]

- **Accept (person):** the owner looks at before and after pictures of each screen and says the app
  feels modern and simple to use.

### UX-13 Long text stays in its place [Decided]

The owner found on 1 January 2027 that an activity with a long note broke its row in the plan: the
text ran under the buttons that act on the row.

- In the plan, no text lies under or over a button. A long web address breaks or is cut to fit, and
  the plan's side panel does not scroll sideways.
- A note, on an activity or a stop, and what the assistant says a figure was found from, show at most
  three lines, with "Show more" to read the rest and "Show less" to cut it again. Shorter text has
  neither.
- An activity's web address on its own is one line, cut with "…" where it is too long.
- An activity's note, link and source go under its name and buttons, across the width of the row.

- **Accept:** at 1440×900, with an activity and a stop note holding long text and long web addresses,
  no text in the opened stop overlaps a button, and the plan's side panel has no sideways scrolling.
- **Accept:** a long note shows three lines and "Show more", pressing it shows all of it, and a short
  note has no such button.

### UX-14 Controls that share a row line up [Decided]

The owner found on 1 January 2027 that the video buttons did not line up with the box beside them.

- Where a box with a label above it shares a row with buttons, the buttons are as tall as the box
  and level with it.
- Where a highlight's video is changed, the start box, the button that adds or replaces the video
  and the button that removes it are on one row.

- **Accept:** for a highlight with a video, in the window where its photo is changed, the start box,
  "Replace the video" and "Remove video" have the same top and bottom edges. Without a video, the box
  and "Add a video file" do.

## Not included

Phone layout, dark mode, the presentation screens ([0009](0009-presenting.md)), and new features.
