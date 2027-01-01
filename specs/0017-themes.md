# 0017 Looks and colour sets for a presentation

Status: Approved

Not built yet: LOOK-1, LOOK-2, LOOK-3, LOOK-4, LOOK-5

## Goal

A presentation has a personality that suits the trip. The owner found the first one clean but sterile,
black and white, and asked on 31 December 2026 for stylised looks and a catalogue of colour sets to
pick from. On 1 January 2027 the owner saw pictures of four looks and eight colour sets and asked for
all four looks.

## Terms

| Term | Meaning |
| --- | --- |
| **Look** | How the screens are drawn: shapes, frames, headings and decoration |
| **Colour set** | The background, text and accent colours of a presentation. Any set goes with any look |

## Requirements

### LOOK-1 Four looks [Decided]

| Look | Id | How it is drawn |
| --- | --- | --- |
| Travel poster | `poster` | Bold capital headings, retro stripes, suns, thick frames around photos |
| Boarding pass | `pass` | Tickets with a torn-off stub for titles, names and figures |
| Movie trailer | `trailer` | Photos to the edges, wide capital headings, a darkening at the foot of a photo |
| Postcards | `postcards` | Photos as taped postcards laid at slight angles, round stamps |

A look changes how a screen is drawn and nothing else: the screens, their order, their steps
([SHOW-19](0009-presenting.md)) and what they say are the same in all four. A look may add decoration
and short labels of its own. Travel poster is used until another is picked.

Two looks draw a highlight ([SHOW-21](0009-presenting.md)) their own way. In Movie trailer its words
stand on the darkening at the foot of the photo, with no card. In Postcards the photo is a postcard
that covers at least 70% of the screen.

In every look the cover also shows photos of the trip, where it has any: up to three, its places'
first and then its highlights'.

Boarding pass shows a city's airport code beside its name where the app knows it, from a short list
kept with the app. No code is made up, and nothing is looked up.

- **Accept:** for Europe version 2, each look gives the same screens and steps, and every screen holds
  the same places, activities and figures.
- **Accept:** at 1920×1080, 1280×720 and 844×390, every screen of both fixture trips in every look has
  no scrolling and no clipped text, and [SHOW-18](0009-presenting.md) holds.
- **Accept:** in each look, the cover of a trip with photos shows up to three of them, and of a trip
  without photos shows none.
- **Accept:** in Boarding pass, Los Angeles shows `LAX` and a made-up place shows no code.
- **Accept (person):** the owner finds each look has a personality of its own on their TV.

### LOOK-2 Eight colour sets [Decided]

| Colour set | Id | Suits |
| --- | --- | --- |
| Pacific sunset | `sunset` | California and the west coast |
| Rocky Mountains | `mountains` | Western Canada and mountains |
| City lights | `city` | Big cities |
| Island | `island` | Beaches and the tropics |
| Mediterranean | `mediterranean` | Europe and the Mediterranean |
| Desert road | `desert` | Texas, the south west and the outback |
| Blossom | `blossom` | Japan and Korea |
| Northern lights | `northern` | Winter and the far north |

The colours are in the [design system](../design-system/README.md). Every set has a deep background,
never white, and its text is easy to read on it. The map keeps its own colours, so that each way of
travelling looks the same as in the app.

- **Accept:** the design checks pass for every set.
- **Accept:** a presentation in each set draws its background and headings in that set's colours, and
  its route lines in the same colours as the app.

### LOOK-3 Picked when presenting, and kept with the trip [Decided]

Starting a presentation offers **Look** and **Colours**. What is picked is kept with the trip and
picked already next time. The computer, the phone's remote, the TV and the 4K videos
([SHOW-20](0009-presenting.md)) all draw it. It changes no version, draft, total or date.

- **Accept:** picking Postcards and Island, then presenting, draws that look in those colours, on a
  browser window standing in as the TV as well; both are picked already when presenting again.
- **Accept:** a change of look or colour set makes the 4K videos again.
- **Accept:** the choice survives export and import.

### LOOK-4 A colour set is suggested [Proposed]

Until a colour set is picked for a trip, the app uses the one that suits where its nights are, and
says in the list which it suggests. Each stop with nights counts for the first line below that fits
it. The set with the most nights wins, and of two that tie, the one reached first. Nothing is looked
up: only the stop's position and the month of arrival are used.

| Order | Set | A stop fits when |
| --- | --- | --- |
| 1 | Blossom | latitude 24 to 46, longitude 123 to 146 |
| 2 | Island | latitude −23.5 to 23.5 |
| 3 | Northern lights | latitude 60 or more, or 40 or more when arriving in December, January or February |
| 4 | Rocky Mountains | latitude 44 to 60, longitude −128 to −110 |
| 5 | Pacific sunset | latitude 32 to 44, longitude −125 to −117 |
| 6 | Desert road | latitude 23.5 to 42, longitude −117 to −93; or latitude −30 to −18, longitude 120 to 142 |
| 7 | Mediterranean | latitude 30 to 60, longitude −11 to 35 |
| 8 | City lights | anywhere else |

- **Accept:** every case in [colour-suggestions.json](fixtures/colour-suggestions.json) gives its set.
- **Accept:** picking a set keeps it when the trip's stops change later.

### LOOK-5 The assistant can set them [Proposed]

The assistant can set a trip's look and colour set when asked, as it can any other trip setting
([ACT-5](0006-actions.md)).

- **Accept:** a scripted assistant sets Boarding pass and Desert road, and reading the trip returns them.

## Not included

Making your own colour sets, a different set for each stop, music, and looks for the app's own
screens.
