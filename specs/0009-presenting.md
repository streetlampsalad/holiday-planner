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
layout fills screens of 1920×1080 and 1280×720, and a phone held sideways (844×390), without
scrolling, so a phone can also be mirrored to a TV. Text sizes and new elements come from the
[design system](../design-system/README.md), which gains them first.

- **Accept:** at all three sizes every screen of both fixture trips has no scrolling and no clipped text.
- **Accept:** a browser test goes from cover to wrap-up and back using only the keyboard.
- **Accept (person):** the owner shows a presentation on their TV from their phone and can read it
  from the couch.

### SHOW-11 Full screen [Proposed]

Starting a presentation goes full screen, which hides the browser's bars. Leaving the presentation
leaves full screen.

- **Accept:** a browser test starts a presentation and finds the page full screen, then leaves and
  finds it is not.

### SHOW-7 Open it on another device at home [Proposed]

The app has a presenting port (8081) beside the main one. It serves only presentations, their photos,
adding feedback and the remote control (SHOW-12). It is reachable only from this computer until the user turns home network sharing
on with one setting, `PRESENT_BIND`, described in the README. The app shows a link and QR code that
carry a random code; requests without it are refused, and the user can change the code. The main
port never leaves the computer ([PLAT-2](0001-platform.md)).

- **Accept:** by default both ports are bound to `127.0.0.1`; with sharing on, only the presenting
  port is not.
- **Accept:** on the presenting port, every action other than `feedback.add` and every read other than
  a presentation and its photos is refused. Moving between screens changes no data and is allowed.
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

### SHOW-12 On the TV, with the phone as the remote [Decided]

"Show on TV" works like casting a slide deck: the TV shows the presentation and the phone becomes the
remote. The TV page has no controls of its own. The phone shows which screen is up, with next, back,
stop and the reactions of SHOW-8. The phone is not mirrored: it shows its
own remote page. A computer can be the remote too, and presenting on one device still works. If the phone sleeps, the TV stays where it is, and opening the link
again picks up the remote.

- **Accept:** with one browser window as the TV and another as the remote, next and back on the
  remote change the TV's screen within 1 second, and a reaction given on the remote is stored.
- **Accept:** a reloaded remote shows the screen the TV is on.
- **Accept (person):** the owner starts and steps through a presentation on their TV using only
  their phone.

### SHOW-13 Opening it on an LG TV [Proposed]

The app asks an LG webOS TV on the home network to open the TV page in the TV's browser. No Google
account, casting device or internet address is needed. Setting up is done once: allow mobile apps to
connect on the TV, give the app the TV's network address, and accept the prompt the TV shows. It needs
home network sharing on (SHOW-7). Without it, the app shows a short address to type into any TV's
browser, and the phone is still the remote.

The TV page and everything it loads runs on Chromium 68, the engine in a 2020 LG TV. The build fails
if the page uses a feature that engine lacks.

- **Accept:** with a stand-in TV that records what it is asked, "Show on TV" asks it to open the TV
  page's address, and a second time needs no new prompt.
- **Accept:** a TV that does not answer is reported, with the address to type instead.
- **Accept:** adding a feature Chromium 68 lacks to the TV page makes `verify` fail.
- **Accept (person):** the owner's TV opens the presentation from the phone and draws every screen.

## Screens

1. Start presenting: version, others to compare with, costs on or off, Show on TV, link and QR code.
2. The presentation.
3. The remote.
4. Feedback: the trip's list.
5. TV setup.

The design system needs: a story screen layout, large text sizes, a progress strip, a reaction
control, remote buttons and a photo with credit, all drawable on Chromium 68.

## The owner's TV and phone

A Pixel 9 Pro and an LG CX 77 inch TV (OLED77CXPTA, 2020, webOS 5). LG
[lists](https://www.lg.com/au/tv-soundbars/oled-tv/oled77cxpta/) a web browser, AirPlay 2 and Miracast
for it, and no Google Cast. A Pixel does not do Miracast. LG gives the browser engine as
[Chromium 68](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine).
Opening the browser from the app (SHOW-13) has not been tried on this TV. If it does not work, the
fallbacks are typing the address on the TV, or mirroring the phone with a USB-C to HDMI cable.

## Open questions

- Should the second traveller be able to react before seeing the other's reactions?
- The owner believes the TV has Chromecast. If casting slides from the phone works on it with nothing
  plugged in, is a Google Cast button wanted as well? It would need a one-off US$5
  [Google registration](https://developers.google.com/cast/docs/registration).

## Not included

Exporting slides, PDF or video, publishing to the internet, access from away from home, Google Cast,
following on more than one TV and its remotes, music and photo galleries.
