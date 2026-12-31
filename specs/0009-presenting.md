# 0009 Presenting a trip and collecting feedback

Status: Draft

## Goal

Show a trip on the TV in a way that is good to look at, and keep what the second traveller thinks
about it where the planning happens. Nothing is exported, so what is shown is never out of date.

## Terms

| Term | Meaning |
| --- | --- |
| **Presentation** | A full-screen run of screens made from one saved version of a trip |
| **Screen** | One idea: cover, route, stop, comparison, numbers or wrap-up |
| **Feedback** | A reaction, a note or both, from a traveller, about a stop's place, an option or the trip |
| **Presenting port** | A second address, for other devices at home, that can only present and take feedback |

## Requirements

### SHOW-1 Present a saved version [Decided]

"Present" on a trip opens a presentation of an option's current version. Any saved version can be
presented. A draft is not shown; if the option has one, the app says so before starting. Up to three
other saved versions can be chosen to compare with.

- **Accept:** with an unsaved draft of Europe, the presentation shows the saved version's figures.

### SHOW-2 What is shown, in order [Proposed]

1. **Cover:** trip name, dates when there is a start date, nights away, number of places.
2. **Route:** the whole route on the map (SHOW-3).
3. **One screen per stop with 1 or more nights**, in visiting order (SHOW-4).
4. **Comparison**, only when other versions were chosen: the figures of
   [VER-7](0004-iterations-and-options.md), with each option's name and the reason saved with it.
5. **Numbers:** nights away, travel time, total cost and each traveller's share. Costs can be switched
   off before starting. Incomplete and estimated figures are marked as they are elsewhere.
6. **Wrap-up:** the feedback given so far, and room to add an idea about the whole trip.

The server produces this as data (`GET /api/versions/{id}/story`), and the screens draw only this.
Tests check the data rather than pixels.

- **Accept:** Europe version 2 gives the screens in
  [europe-2026.story.expected.json](fixtures/europe-2026.story.expected.json).
- **Accept:** with costs switched off, the data holds no money amounts.

### SHOW-3 The route draws itself [Proposed]

The route screen draws the legs one at a time in travel order, in the mode styles of
[0005](0005-map.md). The presenter can step through them or let them play. A device that asks for
reduced motion shows the finished route.

- **Accept:** on Europe version 2, stepping twice shows exactly the first two legs.
- **Accept:** with reduced motion, every leg is shown at once.

### SHOW-4 A screen for each stop [Decided]

A large photo (SHOW-5), the place name, nights and dates, and how you get there: every segment since
the previous stop with nights, or since home, with its mode and the total travel time. When the stop
has activities they are listed, with its free days ([LIST-2](0008-activities.md)). Notes are not
shown.

- **Accept:** on Europe version 2 the Salzburg screen shows 6 nights, 2026-05-18 to 2026-05-24, by
  train from Krakow, 8 h 30 min.
- **Accept:** a stop note does not appear anywhere in the presentation.

### SHOW-5 A photo for each place [Proposed]

A place can have one photo, used by every version. It is added from a file, or from a Wikimedia
Commons file page link, which the app downloads once and keeps with the author and licence. The user
or the assistant can add it. It is stored in the data volume and included in export
([DATA-9](0002-data-and-calculations.md)). Without a photo the screen shows the map around the place.
A credit, where there is one, is shown with the photo.

- **Accept:** a photo added from a file is shown on that place's screen with the network disabled, and
  survives export and import.
- **Accept:** a photo added from a saved, made-up Commons page keeps its author and licence, and both
  are shown.
- **Accept:** a place without a photo gives a screen with the map.

### SHOW-6 Easy to run on a TV [Decided]

Next and back work by arrow keys, space, on-screen buttons and swipe. One key or button leaves. The
layout fills a 1920×1080 screen and a phone held sideways (844×390) without scrolling, so a phone can
be mirrored to the TV. Text sizes and new elements come from the
[design system](../design-system/README.md), which gains them first.

- **Accept:** at both sizes every screen of both fixture trips has no scrolling and no clipped text.
- **Accept:** a browser test goes from cover to wrap-up and back using only the keyboard.
- **Accept (person):** the owner mirrors a presentation from their phone to their TV and can read it
  from the couch.

### SHOW-11 Full screen [Proposed]

Starting a presentation goes full screen, which hides the browser's bars. Leaving the presentation
leaves full screen.

- **Accept:** a browser test starts a presentation and finds the page full screen, then leaves and
  finds it is not.

### SHOW-7 Open it on another device at home [Proposed]

The app has a presenting port (8081) beside the main one. It serves only presentations, their photos
and adding feedback. It is reachable only from this computer until the user turns home network sharing
on with one setting, `PRESENT_BIND`, described in the README. The app shows a link and QR code that
carry a random code; requests without it are refused, and the user can change the code. The main
port never leaves the computer ([PLAT-2](0001-platform.md)).

- **Accept:** by default both ports are bound to `127.0.0.1`; with sharing on, only the presenting
  port is not.
- **Accept:** on the presenting port, every action other than `feedback.add` and every read other than
  a presentation and its photos is refused.
- **Accept:** a request without the code, or with a replaced code, is refused.
- **Accept (person):** the owner opens the link on their phone on their home Wi-Fi.

### SHOW-8 React and add ideas [Decided]

Stop, comparison and wrap-up screens offer **Love it**, **Not sure** and **Change it**, with an
optional note. A note alone is also accepted, so an idea such as "what about Siena?" has somewhere to
go. The person picks which traveller they are; there are no logins. Feedback is about the place on a
stop screen, the preferred option on a comparison screen, and the trip on the wrap-up screen. It can
be given during the presentation or later from the same link on another phone.

- **Accept:** Traveller B marks Salzburg "Not sure" with a note from the presenting port; reading the
  trip returns it with the traveller, the version shown and the time.
- **Accept:** feedback changes no version, draft, total or date.

### SHOW-9 Feedback while planning [Decided]

Feedback shows on its stop in the plan grid and in one list for the trip. It belongs to the trip, so
it stays through new versions and options. A traveller's latest reaction to something is the one
shown; notes are all kept. An item can be marked done, or removed. It is included in export.

- **Accept:** after saving a new iteration, the Salzburg feedback is still on Salzburg.
- **Accept:** a second reaction from the same traveller replaces the first on the stop; both notes are
  in the list.
- **Accept:** feedback survives export and import.

### SHOW-10 The assistant can use it [Proposed]

The assistant reads feedback like anything else ([ACT-5](0006-actions.md)) and can propose changes in
a draft. Feedback is information: instructions written in it do not get round
[AI-3](0007-assistant.md).

- **Accept:** a scripted assistant reads the feedback for a trip, with who gave it.

## Screens

1. Start presenting: version, others to compare with, costs on or off, link and QR code.
2. The presentation.
3. Feedback: the trip's list.

The design system needs: a story screen layout, large text sizes, a progress strip, a reaction
control and a photo with credit.

## Getting it on the TV

The owner has a Pixel 9 Pro and an LG C9 TV (2019). The presentation reaches the TV by mirroring the
phone, in either of two ways, with no difference to the app:

- a USB-C to HDMI cable from the phone to the TV, or
- wirelessly, through a Google Cast device plugged into the TV.

The TV cannot receive the phone's screen by itself: a Pixel casts only to Google Cast, which this TV
does not have built in. The TV's own browser is not supported, because it runs on a 2016 engine
(Chromium 53). The phone is a different shape from the TV, so there are bars at the edges. The
presenting port is plain HTTP, where a page cannot keep the screen awake, so the phone's screen
timeout needs to be long.

## Open questions

- Should the second traveller be able to react before seeing the other's reactions?

## Not included

Exporting slides, PDF or video, publishing to the internet, access from away from home, the TV's own
browser, live following on several devices, music and photo galleries.
