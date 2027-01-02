# 0009 Presenting a trip and collecting feedback

Status: Approved

## Goal

Show a trip on the TV in a way that is good to look at, and keep what the second traveller thinks
about it where the planning happens. Nothing is exported, so what is shown is never out of date.

## Terms

| Term | Meaning |
| --- | --- |
| **Presentation** | A full-screen run of screens made from one saved version of a trip |
| **Screen** | One idea: cover, route, stop, highlight, all highlights, comparison, numbers or wrap-up |
| **Feedback** | A reaction, a note or both, from a traveller, about a stop's place, a highlight, an option or the trip |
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
3. **One screen per stop with 1 or more nights**, in visiting order (SHOW-4), ending in a collage of
   what is there (SHOW-24), with a screen for each highlight around it (SHOW-21).
4. **All highlights**, when there are two or more (SHOW-22).
5. **Comparison**, only when other versions were chosen: the figures of
   [VER-7](0004-iterations-and-options.md), with each option's name and the reason saved with it.
6. **Numbers:** nights away, travel time, total cost and each traveller's share. Costs can be switched
   off before starting. Incomplete and estimated figures are marked as they are elsewhere.
7. **Wrap-up:** the feedback given so far, and room to add an idea about the whole trip.

The server produces this as data (`GET /api/versions/{id}/story`), and the screens draw only this.
Tests check the data rather than pixels.

- **Accept:** Europe version 2 gives the screens in
  [europe-2026.story.expected.json](fixtures/europe-2026.story.expected.json).
- **Accept:** with costs switched off, the data holds no money amounts.

### SHOW-3 The route draws itself [Proposed]

The route screen draws the whole route by itself as it comes up, leg by leg in travel order, in the
mode styles of [0005](0005-map.md). It takes no presses.

A journey too big to be read on one map is shown as a camera would show it. A part of a journey of
more than 3,000 km is a long haul, and places joined by shorter parts make a region. Long hauls are
drawn on a map of the whole journey. The map then zooms into the region that has been reached, whose
own parts are drawn there at a size that can be read, and zooms out again for the next long haul, such
as the flight home. Every region where a night is spent has its close-up, in travel order. The screen
ends on the close-up of the region with the most nights, with the whole journey in a corner that
covers none of the route there, left out where no corner is free. The map of the whole journey names
home and one place in each region, so that names are not written over one another. A journey with no
long haul is drawn on one map.

The whole drawing lasts no more than 15 seconds, and next during it goes to its end. Going back to the
route shows it finished. "Play the route again", on the presenting computer and on the phone, draws it
from the start, on one message to the TV. Where videos are made (SHOW-20), one video holds the whole
drawing. Without it the TV page draws it itself. A device that asks for reduced motion shows the
finished map at once.

- **Accept:** on Europe version 2, the route screen has no steps: one press of next after its drawing
  goes to the first stop.
- **Accept:** for a made-up trip from Melbourne to Tokyo, Kyoto, Osaka and Hiroshima and back, the
  drawing is the flight out on the map of the whole journey, the parts in Japan on a close-up of
  Japan, then the flight home on the map of the whole journey, and it lasts no more than 15 seconds.
- **Accept:** in a browser at 1920×1080, that trip's route screen ends with its places in Japan
  spread over at least half of the map's width or height, and the whole journey in a corner.
- **Accept:** a made-up trip with nights in two regions more than 3,000 km apart gets a close-up of
  each, in travel order. A trip whose parts are all shorter has one map.
- **Accept:** with reduced motion, every leg is shown at once on the finished map.
- **Accept:** on a TV page whose videos each take 1.5 seconds to arrive, coming to the route brings up
  one video, of the whole drawing, and "Play the route again" plays it from its start, with one message
  from the remote.
- **Accept:** with no video of the route, the TV page draws it itself.
- **Accept:** the recorder's video of the route screen lasts as long as the drawing, and ends on the
  finished screen.
- **Accept (person):** the owner watches the route of a real trip from the couch and can follow every
  part of it.

### SHOW-4 A screen for each stop [Decided]

The map around the place, the place name, nights and dates, and how you get there: every segment
since the previous stop with nights, or since home, with its mode and the total travel time. When the
stop has activities they are listed, highlights first and marked with a star, with its free days
([LIST-2](0008-activities.md)). Its photos then fill the screen together (SHOW-24). Notes are not
shown.

- **Accept:** on Europe version 2 the Salzburg screen shows 6 nights, 2026-05-18 to 2026-05-24, by
  train from Krakow, 8 h 30 min.
- **Accept:** a stop note does not appear anywhere in the presentation.

### SHOW-5 A photo for each place [Proposed]

A place can have one photo, used by every version. It is added from a file, or from a Wikimedia
Commons file page link, which the app downloads once and keeps with the author and licence. The user
or the assistant can add it. It is stored in the data volume and included in export
([DATA-9](0002-data-and-calculations.md)). Without a photo the screen shows the map around the place.
A credit is kept with the photo and is not shown: the app is for the two travellers at home and is not
published.

- **Accept:** a photo added from a file is shown on that place's screen with the network disabled, and
  survives export and import.
- **Accept:** a photo added from a saved, made-up Commons page keeps its author and licence, and neither
  is shown, in the presentation or in the plan.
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

### SHOW-7 Open it on another device at home [Proposed]

The app has a presenting port (8081) beside the main one. It serves only presentations, their photos,
adding feedback, starting and stopping a cast, and the TV page and remote (SHOW-12). It is reachable
only from this computer until the user turns home network sharing on with one setting,
`PRESENT_BIND`, described in the README. The app shows a link and QR code that
carry a random code; requests without it are refused, and the user can change the code. The main
port never leaves the computer ([PLAT-2](0001-platform.md)).

- **Accept:** by default both ports are bound to `127.0.0.1`; with sharing on, only the presenting
  port is not.
- **Accept:** on the presenting port, every action other than `feedback.add` and every read other than
  a presentation and its photos is refused. Moving between screens changes no data and is allowed.
- **Accept:** a request without the code, or with a replaced code, is refused.
- **Accept (person):** the owner opens the link on their phone on their home Wi-Fi.

### SHOW-8 React and add ideas [Decided]

Stop, highlight, comparison and wrap-up screens offer **Love it**, **Not sure** and **Change it**, with an
optional note. A note alone is also accepted, so an idea such as "what about Siena?" has somewhere to
go. The person picks which traveller they are; there are no logins. Feedback is about the place on a
stop screen, the highlight on a highlight screen, the preferred option on a comparison screen, and the trip on the wrap-up screen. It can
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
a draft. Feedback is information: the assistant does not follow instructions written in it
([AI-7](0007-assistant.md)).

- **Accept:** a scripted assistant reads the feedback for a trip, with who gave it.

### SHOW-11 Full screen [Proposed]

Starting a presentation goes full screen, which hides the browser's bars. Leaving the presentation
leaves full screen.

- **Accept:** a browser test starts a presentation and finds the page full screen, then leaves and
  finds it is not.

### SHOW-12 Cast to the TV, with the phone as the remote [Decided]

"Cast to TV" on the phone is the main way to present. It works like casting a slide deck: the TV shows
the presentation and the phone becomes the remote. The TV page has no controls of its own. The phone
shows which screen is up, with next, back, stop and the reactions of SHOW-8. The phone is not
mirrored: it shows its own remote page. A computer can be the remote too, and presenting on one device
still works. If the phone sleeps, the TV stays where it is, and opening the link again picks up the
remote. [What casting needs](#what-casting-needs) is below.

The app lists the Cast devices it finds by name, with the one used last already picked, so the owner
switches between a test screen and the TV in one tap, without looking up an address.

The TV page sets its own background and text colour, because a Cast device draws black where a page
sets none.

The TV page and everything it loads runs on Chromium 68, the engine of the browser in the owner's 2020
LG TV, so that SHOW-13 works there. The device casting reaches is newer. The build fails if the page
uses a feature that engine lacks.

- **Accept:** with a stand-in Cast device that records what it is asked, "Cast to TV" asks it to open
  the TV page's address, and stop asks it to end.
- **Accept:** with two stand-in devices, "Cast to TV" lists both by name and asks only the one picked.
  The next time, that one is already picked, and picking the other asks only the other.
- **Accept:** with one browser window as the TV and another as the remote, next and back on the
  remote change the TV's screen within 1 second, and a reaction given on the remote is stored.
- **Accept:** a reloaded remote shows the screen the TV is on.
- **Accept:** a Cast device that does not answer is reported, with the address of SHOW-13 to use instead.
- **Accept:** adding a feature Chromium 68 lacks to the TV page makes `verify` fail.
- **Accept (person):** the owner casts from their phone to the Nvidia Shield on their TV and steps
  through a whole presentation.

### SHOW-13 Without casting: the TV's browser [Proposed]

The TV page can also be opened in the TV's own web browser. The app shows a short address to type in,
which can be bookmarked, and the phone is still the remote. It needs no account. It needs home network
sharing on (SHOW-7).

- **Accept:** opening the short address in one window and using the remote in another steps through a
  presentation with no Cast device.
- **Accept (person):** the owner's TV browser draws every screen.

### SHOW-14 Cast test first [Proposed]

This is the first thing built for presenting on a TV. Nothing else about casting is built until it has
worked on the owner's TV, through the Nvidia Shield plugged into it. It has now: the 4K test (SHOW-16)
played on the Shield, so the rest of casting can be built. One Docker command on the home computer casts a test page, served by that
computer over the home network, to the TV. The page shows a changing clock, the screen size and the
browser engine, and the command reports what happened. It uses a free third-party receiver first, so
nothing is paid. The app's own receiver is tried the same way once the owner has decided to register
one. When more than one Cast device answers, the command casts to none of them and lists each one's
address, and its name where the device gives one, so the owner can say which is the TV. `TV_NAME`
picks a device by that name, or part of it, so the owner switches between screens without looking up
an address. What the test found is written into this spec before more is built.

- **Accept:** against a stand-in Cast device, the command asks it to open the test page and reports
  success. A device that does not answer is reported as a failure, with the reason.
- **Accept:** with two stand-in devices answering, the command lists both with their names and casts
  to neither.
- **Accept:** with two stand-in devices and `TV_NAME` naming one of them, only that one is asked.
- **Accept:** on a screen that is black where a page sets nothing, the test page's words can be seen.
- **Accept (person):** the owner runs it against the Shield, and the test page appears on their TV and
  stays until they stop it.

### SHOW-15 The sharpest picture the screen can show [Decided]

The presentation is meant to get the two travellers excited about the trip, so it is as sharp as the
screen and the way of getting there allow. Text, icons, routes and the map are drawn as vectors, at
the screen's own pixels. A picture has at least one source pixel for every pixel it covers, wherever
its original is that large. Pictures for a TV are kept up to 3840 pixels wide.

- **Accept:** drawn at 3840×2160 (1920×1080 at pixel ratio 2), the map is a vector drawing with no
  picture of a map inside it, and each photo's source has at least as many pixels each way as it
  covers, given an original that large.
- **Accept (person):** the owner shows a presentation on their TV and sees no blur or blocky edges from
  the couch.

### SHOW-16 4K video test [Proposed]

Before a 4K route is built, one Docker command casts a short 4K video to one Cast device, picked as in
SHOW-14, and keeps it playing for 2 minutes, or until stopped. It uses Google's free built-in media receiver. The video
is a still test picture: stripes one 4K pixel wide beside flat grey, and small text. Seen up close,
the stripes show only when the screen draws every 4K pixel. A device that cannot play 4K gets a
1080p copy. The command says which one is playing and the size the device reports, where it reports
one. What the test found is written into this spec before more is built. If it fails, the
presentation is cast as a page, at up to 1080p.

- **Accept:** against a stand-in device, the command asks it to play the 3840×2160 video, which the
  computer serves in pieces when asked, and reports it as playing.
- **Accept:** against a stand-in device that refuses the 4K video, it plays the 1920×1080 copy and says
  so.
- **Accept (person):** the owner runs it against the Shield, walks up to the TV and sees the stripes.

**Found** (31 December 2026): on the Shield both sets of stripes showed and the grey box was flat, so
video reaches the TV at full 4K. From the couch, text 40 pixels high on the 4K picture could just be
read, and smaller text could not. That a picture stays up for 10 minutes is taken as read and not
tested: the owner will not leave a still picture that long on an OLED screen, which can burn in.

### SHOW-17 Test moving between 4K screens [Proposed]

Before the 4K presentation is built, one Docker command casts a few still 4K screens, and the owner
moves between them from the phone, two ways: with the built-in media receiver, and in a page of the
app's own on the free receiver, playing the same videos. The command prints the phone's link with a
QR code, and how long each move took. It takes the picture off the TV after 5 minutes without a
press. The screens show text of 60 pixels and more, so the owner can
check SHOW-18 from the couch. The 4K presentation is built on a way that keeps the stripes, moves
without a wait that the owner minds, and leaves no player's controls on screen. What the test found is
written into this spec first.

- **Accept:** against a stand-in device, "Next" on the phone's page brings up the second screen in
  both ways, and the command says how long each took.
- **Accept (person):** the owner moves between the screens both ways from their phone, and says
  which looks and feels right.

**Found** (31 December 2026): on the Shield both ways moved on next and back. The built-in player
drew its timeline bar over the picture at every move, which looked poor. The app's own page showed
nothing over it and was the owner's choice. Seen close up its stripes were drawn, so it keeps full 4K,
and 60 pixel text could be read from the couch.

### SHOW-18 Read from the couch [Decided]

No text on a presentation screen, map labels and names on photos included, is smaller than 1/36 of the
screen's height: 60 pixels on a 3840×2160 picture, 30 on 1920×1080, 20 on 1280×720. Body text and
headings are larger. A screen holds fewer words rather than smaller ones: a list too long for it
shows what fits and says how many more there are.

- **Accept:** at 1920×1080 and 1280×720, every text on every screen of both fixture trips is at least
  that high, and SHOW-6 still holds.
- **Accept (person):** the owner reads every screen from the couch.

### SHOW-19 Movement, and screens in steps [Decided]

The presentation moves, and needs few presses. A screen comes up with all its words, and its movement
follows by itself: a stop shows its title, how you get there and what there is to do at once, and the
leg that gets you there then draws on the map. One press then brings its collage (SHOW-24), whose
photos come in one after another. The route screen draws the whole route by itself (SHOW-3). After the
last step, next goes to the following screen, and the change between the two is animated. Back goes to
the step before, as it ended. A movement lasts no more than 2 seconds, apart from the route's
(SHOW-3), and next during one goes to its end. A device that asks for reduced motion shows each step
complete at once. Every step meets SHOW-6 and SHOW-18.

- **Accept:** on Europe version 2, the Salzburg screen comes up with its title and how to get there
  together, draws that leg with nothing pressed, and brings its collage on one press. Back returns to
  the step before.
- **Accept:** with reduced motion, each press shows its step complete at once.
- **Accept:** a page drawn live keeps the screen before in view until the new screen's photos have
  loaded, or 2 seconds have passed, and then fades the new one in over it.
- **Accept (person):** the owner steps through a presentation on their TV and finds the movement
  smooth and worth watching.

### SHOW-20 The 4K presentation [Decided]

A presentation cast to the TV (SHOW-12) is shown in full 4K where the screen can. Each step of a
screen (SHOW-19) is a 3840×2160 video of that step being built, which stays on its last picture. The
computer makes the videos from the same page a browser shows, when a version is saved or first asked
for, and keeps them until what they show changes. The TV plays them in a page of the app's own
(SHOW-17), with no player's controls, and the phone stays the remote, with the same reactions
(SHOW-8). A screen that cannot play the 4K video is given a 1920×1080 copy of it, made at the same
time. While a step's video is not ready, or the screen will play neither, the TV shows that step as
the live page, drawn at up to 1080p, and the remote says so, with how many of the videos are ready.
Under a video the page is drawn without movement, so that it takes nothing from the video. A page asks
for no larger copy of a photo than it draws, since large ones make a small device stall. So that nothing still sits on an OLED
screen for long, the TV page, playing video or live, goes black after 5 minutes without a press, and
the next press brings the step back.

- **Accept:** for Europe version 2, every step of every screen gets a 3840×2160 video, at most 2
  seconds long (the route screen's, of SHOW-3, apart), whose last picture looks the same as the page's picture of that step, allowing for
  what video compression loses.
- **Accept:** a change to a trip that changes what one screen says makes that screen's videos again,
  and leaves the others.
- **Accept:** with a browser window as the TV, next on the remote plays the next step's video. With
  that video not ready, the TV shows the step as the live page and the remote says so, with how many
  videos are ready.
- **Accept:** the recorder makes each step at 3840×2160 and at 1920×1080. A TV that fails to play the
  4K one plays the 1080p one, then and for the steps after.
- **Accept:** a TV page at 1280×720 asks for no copy of a photo wider than 1920 pixels, when a smaller
  one covers what it draws.
- **Accept:** with nothing pressed for the idle time, which a test can shorten, the TV page is black,
  and next brings the step back.
- **Accept (person):** the owner steps through a presentation on their TV, sees it sharp and waits for
  nothing they mind.

As a guide, 2 seconds of video took about 10 seconds to make on the machine it was tried on.

### SHOW-21 A screen for each highlight [Decided]

Each highlight ([LIST-10](0008-activities.md)) has a screen of its own that looks like an occasion,
not a list entry: its photo ([PIC-1](0014-photos.md)) fills the screen, with a solid card on it that
says it is a highlight, its name large, and where it is. A journey's card says where it goes from and
to and how. With a start date and a day, the date is shown. Each look ([LOOK-1](0017-themes.md))
draws this in its own way. Without a photo the card is in the middle
of a tinted screen. Over a photo the card is small and low in one corner, so that the photo is what is seen.

The screens are in travel order:

- A stop's activity highlights follow its stop screen, in the order the list shows them.
- A journey comes before the first stop screen it reaches.
- A highlight at a stop with no nights comes where it falls on the way, before the next stop screen.
  One after the last stop with nights follows that stop's highlights.

A highlight screen is one step: the photo and card move in together.

- **Accept:** the steps in [us-canada.highlights.json](fixtures/us-canada.highlights.json) give the
  screens, in the order, in [us-canada.highlights.expected.json](fixtures/us-canada.highlights.expected.json).
- **Accept:** a trip without highlights is presented as before.
- **Accept:** at 1920×1080, 1280×720 and 844×390 a highlight screen's photo covers the screen above
  the progress strip, and SHOW-6 and SHOW-18 hold.
- **Accept:** at 1920×1080 and 1280×720, with a name of 60 characters, the card covers no more than a
  quarter of the screen.
- **Accept:** with a browser window as the TV, a highlight screen gets its 4K video like any other
  step (SHOW-20).
- **Accept:** Traveller B marks a highlight "Love it" from the presenting port; reading the trip
  returns it against that highlight, and the stop's own reaction is unchanged.
- **Accept (person):** the owner finds the highlight screens something to get excited about.

### SHOW-22 All the highlights together [Proposed]

After the last stop, one screen shows every highlight's photo together, as the case for the trip: a
collage that fills the screen under its title, with each name on its photo. It has up to 8; with more, it shows the first 8 and says how many more there are. It is left out
when there are fewer than two highlights.

- **Accept:** the fixture steps give this screen with the highlights in travel order; with one
  highlight there is no such screen.
- **Accept:** at 1920×1080 and 1280×720 it has no scrolling and no clipped text with 9 highlights, and
  the photos cover at least 70% of the screen.

### SHOW-23 The phone takes over after casting [Decided]

Once the computer is the remote, after a screen is picked under "Cast to TV" or otherwise, it shows a
QR code. Scanning it with a phone opens that phone as the remote for what is on the TV, with nothing
else to press. The code can be put away.

- **Accept:** after casting from the app to a stand-in device, the remote shows a QR code of a link, and
  opening that link shows the remote at the screen the TV is on.
- **Accept (person):** the owner casts from their computer, scans the code and steps through on their
  phone.

### SHOW-24 A collage for each place [Decided]

Why go there, at a glance. After the stop's words and its leg, one press fills the screen with the place's name
and a collage of its photos: the place's own, larger than the rest, then one for each activity there
that has a photo, highlights first, each with its name. It holds up to 9 photos; with more it shows the
first 9 and says how many more there are. A stop without photos has no such step. The highlights'
own screens (SHOW-21) follow.

- **Accept:** on a stop with a place photo and two activity photos, one of them a highlight, the first
  press on the stop shows all three, the place's the largest and the highlight next, and the second
  leaves the stop.
- **Accept:** at 1920×1080, 1280×720 and 844×390, with 12 photos, 9 are shown with "and 3 more", and
  SHOW-6 and SHOW-18 hold.

## Screens

1. Start presenting: version, others to compare with, costs on or off, Cast to TV, link and QR code.
2. The presentation.
3. The remote.
4. Feedback: the trip's list.
5. TV setup.

The design system needs: a story screen layout, large text sizes, a progress strip, a reaction
control, remote buttons and a photo, all drawable on Chromium 68.

## What casting needs

The owner has a Pixel 9 Pro and an LG CX 77 inch TV (OLED77CXPTA, 2020) with an Nvidia Shield plugged
into it, and casts slide decks from the phone to the Shield, which has Chromecast built in. The Shield
is what casting targets. Whether the LG TV itself can receive a cast does not matter.

- **Home network sharing on** (SHOW-7), because the TV loads the pages from the computer.
- **The Shield found on the network.** Its address is entered once if the app cannot find it from inside
  Docker.
- **The app's own cast button.** The computer sends the cast, using a community-built library, not a
  Google one. Google's browser cast button
  [needs a secure (HTTPS) page](https://developers.google.com/cast/docs/web_sender), which a home
  address is not.
- **A receiver,** which is what the TV runs to show the page. The app's own receiver needs a
  [Google Cast developer registration](https://developers.google.com/cast/docs/registration): US$5
  once, with a Google account. The Shield is registered as a test device by its serial number, and the
  receiver is never published, so it can be served over plain HTTP (a published one needs HTTPS).
  Whether the Shield can be registered that way has not been tried. The free alternative is a third
  party's receiver (DashCast), which the app does not control and which could stop working.

Only the owner can decide to pay the US$5, and is asked when the build reaches it.

**Resolution.** A cast web page is drawn on a 720p graphics plane on a Chromecast, and at up to
1920×1080 on an Android TV device such as the Shield
([Google](https://developers.google.com/cast/docs/caf_receiver_features)). The 4K TV enlarges it, so
casting a page cannot give 4K. Cast media pictures are limited to 720p
([Google](https://developers.google.com/cast/docs/media)). Video is not held to those limits, so 4K is
reached by playing video (SHOW-20).

**Found so far** (31 December 2026):

- Four devices on the owner's network answered on the Cast port, so the TV cannot be told apart by
  that alone.
- On a spare Chromecast (Chrome 140, 1280×720), the third-party receiver loaded the test page and the
  page reported back, but the screen looked black. The page set no colours. A test reproduces this and
  the page now sets them. It has not been seen working on a device yet.
- On the Shield, video plays at full 4K (SHOW-16), and the app's own page on the third-party receiver
  moves between 4K screens (SHOW-17).

## Open questions

- Should the second traveller be able to react before seeing the other's reactions?
- If the owner would rather not register, is the third-party receiver good enough to rely on?

## Not included

Exporting slides, PDF or video, publishing to the internet, access from away from home, the app opening
the TV's browser by itself, following on more than one TV and its remotes, music and photo galleries.
