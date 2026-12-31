# 0014 Photos in the plan

Status: Approved

## Goal

A plan can be recognised by scrolling through it: Toronto looks like Toronto, and the Raptors game
has a photo of the Raptors. A photo appears by itself when a stop or an activity is added.

On 31 December 2026 the owner asked for this to be researched, added to the design system and built,
which approves this spec. How photos are found and laid out is judged by the owner from the result.

## Terms

| Term | Meaning |
| --- | --- |
| **Photo** | One picture with its credit, for a place or for an activity at a place |
| **Found photo** | One the app picked by itself |
| **Chosen photo** | One the user or the assistant picked. It is never replaced by a found one |
| **Placeholder** | A quiet tile with an icon, the size of the photo it stands in for |

## Where photos come from

English Wikipedia and Wikimedia Commons. They are free, need no account or key, and allow a copy to
be kept as long as the author and licence stay with it.

Google's photos were the first idea and do not fit. Its terms allow only place IDs, and coordinates
for 30 days, to be kept, so every look at a plan would be a new request. They also do not allow its
place data [beside a map that is not Google's](https://cloud.google.com/archive/maps-platform/terms/maps-service-terms-20260610),
and ours is not. It needs a billing account, with [1,000 free photos a month](https://developers.google.com/maps/billing/pricing).

## Requirements

### PIC-1 A photo for every stop and activity [Decided]

Each stop shows a photo of its place, small on its row and wide at the top when it is opened. Each
activity shows a small photo beside its name. The same photo shows in drafts, in saved versions and in
the [presentation](0009-presenting.md). One that has no photo shows a placeholder, so names stay in line.
Photos keep the whole route in view ([UX-4](0010-look-and-feel.md)).

- **Accept:** on a trip where a stop and one of its two activities have photos, the plan shows both
  photos and one placeholder, each loaded from the app itself.
- **Accept:** a place's photo set here is the one on its presentation screen.

### PIC-2 Found when something is added [Decided]

When a stop or an activity is added or renamed, by hand, by the assistant or by import, the app looks
for its photo in the background. Adding never waits for it, and it never makes an unsaved change, a
step to undo or a change to a saved version. Trips made before this get photos too. A look that fails
because there is no connection is tried again later.

- **Accept:** an activity added by hand shows its photo without reloading, and the draft's list of
  changes holds only the activity.
- **Accept:** with the photo source unreachable, adding works as before and shows a placeholder; once
  the source answers, the photo appears.

### PIC-3 No photo rather than a wrong one [Decided]

The app takes a photo by itself only when the article found is clearly about the thing: its title
covers the words of the name that carry meaning, and it is tied to the place by its position or by
naming it. When there is no such article, a picture on Commons whose own name has every one of those
words and the place's will do. A picture searched for to show an article that has a position must have
been taken near it, so Florence in Italy is not shown as Florence in Alabama. "Rest day" finds nothing. Logos, maps, flags and drawings are not photos.

- **Accept:** with recorded answers from the photo source, the names in
  [photo-matches.json](fixtures/photo-matches.json) find the pictures listed there, and those listed
  as having none find none.
- **Accept (person):** the owner looks through a real trip and says the photos are the right ones.

### PIC-4 Easy to change [Decided]

Choosing a photo opens it large. There the user can search in other words and pick
from what is found, use a picture file, paste a Wikimedia Commons link, or remove it. A removed photo
does not come back by itself.

- **Accept:** a browser test picks another photo from a search, uses a file, and removes one; after a
  new look for photos the removed one is still gone.
- **Accept:** a link that is not a Commons file page is refused.

### PIC-5 One photo, shared by every version [Proposed]

A place's photo belongs to the trip ([SHOW-5](0009-presenting.md)). An activity's photo belongs to its
place and name, ignoring capitals, so options and versions share it. Renaming or moving an activity
keeps a chosen photo.

- **Accept:** a photo chosen in option B's draft shows on the same activity in option A.
- **Accept:** after an activity with a chosen photo is renamed, and after it is moved, it still has it.

### PIC-6 Kept on the computer, with its credit [Decided]

The app downloads each photo once and keeps it with its author, licence and link, which are not shown
anywhere (SHOW-5: the owner asked, the app being private). Plans work offline,
and the screens never load a picture from the internet. Photos are in export and import
([DATA-9](0002-data-and-calculations.md)).

The only thing sent out is the name of the place or activity being looked up. `PHOTO_LOOKUP=off`
turns looking up off; photos can still be added from a file.

Wikimedia answers a program that gives no way to contact its owner
[10 times a minute](https://enterprise.wikimedia.com/wikimedia-api-rate-limits/), so a large new trip
fills in over several minutes. `PHOTO_CONTACT`, empty by default, is an address the owner may choose
to send with each request, which allows 200.

- **Accept:** photos and credits are the same after export and import.
- **Accept:** with looking up off, nothing is requested.
- **Accept:** a file that is not a JPEG, PNG or WebP picture is refused.

### PIC-7 The assistant can do it too [Decided]

The assistant can set a photo by giving words to search for, such as "Toronto Raptors" for "See the
game", or a Commons link, and can remove one ([ACT-3](0006-actions.md)). It is told when nothing fits.

- **Accept:** an assistant sets an activity's photo with words to search for, and is told when nothing
  was found.

### PIC-8 Sharp on a 4K TV [Decided]

The owner asked on 31 December 2026 for presentations to be as sharp as possible on a 4K TV. The plan
keeps loading small copies, so it stays quick. For presenting, the app also keeps larger copies of
found and searched-for photos, from Wikimedia's ready sizes:

| Copy | Width in pixels | For |
| --- | --- | --- |
| Small | 960 | The plan, and any screen until a larger copy is here |
| Medium | 1920 | A screen drawn at 1080p |
| Large | 3840, or the original's width when that is less | A screen drawn at 4K |

- Larger copies are fetched in the background, after every missing photo has been found, and also for
  photos found before this requirement.
- When a picture is chosen from several that fit equally well, one at least 3840 wide and 2160 high
  is preferred. A better match still wins over a larger picture.
- A picture is never enlarged. One larger than 20 MB is skipped for the next smaller copy.
- A place's and an activity's photo each have an address that takes the width wanted. It gives the
  smallest copy at least that wide, or the largest there is. Without a width it gives the largest.
- A photo from a file is kept as it is and used at every size.
- Exports hold the small copy, so that a trip stays a file of reasonable size. The app fetches the
  larger ones again after import, from the photo's link.

- **Accept:** with a stand-in source, a place and an activity each get the three copies, all missing
  photos are found before the first larger copy is asked for, and the plan's pages load only small ones.
- **Accept:** the address gives the right copy for widths of 900, 1920, 3840 and none, and the small
  copy while the others are missing.
- **Accept:** after export and import, the larger copies are fetched again.
- **Accept (person):** the owner says the photos look sharp on their TV.

### PIC-9 A photo for a journey highlight [Proposed]

A journey highlight ([LIST-10](0008-activities.md)) has a photo like an activity does, found, changed
and kept in the same ways (PIC-2 to PIC-7). It goes with its name and the place the journey ends.

- **Accept:** with a stand-in source, naming a leg's highlight finds it a photo, which its highlight
  screen shows, and the user can change it from the leg.

### PIC-10 Understands how items are named [Decided]

On 31 December 2026 the owner used the app with a real trip and found many items without a photo.
Items are named as a person writes them, not as an article is titled, so the app reads a name like this:

- What is in brackets is left out. A name joined by a comma, "and", "or" or the like holds several
  things, and each is looked for in its order. "CN Tower, downtown and waterfront" shows the CN Tower.
- Words for what is done there are left off either end: "Niagara Falls day trip" is Niagara Falls. So
  is where it is said to be, when the rest finds nothing: "Rams NFL game at SoFi Stadium" shows the stadium.
- A name that another article is known by finds that article, such as "Lakers". It must still be near
  the place, name the place, or be a name of its own in several words (PIC-3).
- A thing that says no more than the place, such as "Banff town" at Banff, comes after the others.
- When a name has one telling word and no article fits, a picture on Commons named with that word and
  the place will do: "Poutine quest" in Montréal shows a poutine there. With two telling words, leaving
  one off could show something else entirely, so nothing is shown.
- A photo found for an item that is only the place's own photo again is looked for once more, and so
  is everything that had no photo before this.

- **Accept:** with recorded answers from the photo source, the names in
  [photo-names.json](fixtures/photo-names.json) find the pictures listed there, and those listed as
  having none find none.

### PIC-11 A busy source holds nothing up [Decided]

Wikimedia's search is often too busy to answer, while looking articles up by their title works. The
owner saw this as an error, and as photos that never came.

- Missing photos are first looked for by title, up to 50 titles in one request. Only what that does not
  find is searched for.
- A search that is too busy puts that one item off. The others go on, and it is tried again within
  two minutes.
- When a person or the assistant looks for a photo, a busy source is asked again for a few seconds, and
  does not wait behind the background's own looking. If the search still does not answer, the pictures in the
  article of that name are offered.
- If there is still nothing, the message is in the app's own words, says what to do, and never
  repeats the source's.

- **Accept:** with a source whose search is always too busy, a trip's places and activities that have
  an article of their name all get photos, with fewer requests than there are photos.
- **Accept:** with such a source, searching by hand still offers pictures, and for words that have no
  article gives a message of the app's own.
- **Accept:** when the search is too busy once, searching by hand gives its results with no error.

### PIC-12 Good words to search for [Decided]

The photo dialog of an item starts with words that fit it, not its whole name, and shows pictures for them
at once when the item has no photo yet. When its name holds several things, each is a button that
searches for it. A single word gets the place's name too, as in "Poutine Montréal" (PIC-13 says which
name when the place is part of a city). The user can always type other words.

- **Accept:** opening the photo of "CN Tower, downtown and waterfront" at Toronto searches for "CN
  Tower" and offers "waterfront Toronto" as a button; pressing it searches for that.
- **Accept:** opening an item that has a photo searches for nothing until asked.

### PIC-13 Things elsewhere in the city [Decided]

A stop can be one part of a city, such as "Venice Beach, Los Angeles", with items all over the city. On
31 December 2026 the owner was offered "Universal Studios Hollywood Venice Beach, Los Angeles" as the
words to search for, which finds nothing, and Universal Studios is not in Venice Beach.

- When a place's name has a comma, the words offered for a search never hold the part before it, unless
  the item's own name does. A single word gets the part after it: "Disneyland Los Angeles". An item that names nothing to see, such as "Rest day",
  is still offered the part of the city itself.
- When looking for a photo by itself finds nothing with the place's whole name, it looks once more with
  only the part after the comma. How near something must be does not change (PIC-3).
- Words typed by hand that no article is named by are shortened from the end, the first thing in them
  before the next, to find an article whose pictures can be offered.

- **Accept:** at the stop "Venice Beach, Los Angeles", the words offered for "Universal Studios Hollywood"
  are exactly those, and for "Disneyland" they are "Disneyland Los Angeles".
- **Accept:** with a source that has a picture named for an item and Los Angeles, and none that also
  names Venice Beach, the item gets that picture.
- **Accept:** searching by hand for "Universal Studios Hollywood Venice Beach, Los Angeles" offers the
  pictures in the article "Universal Studios Hollywood".

## Not included

More than one photo for each thing, photos of stays, photos on the map, video, and photos made by AI.
