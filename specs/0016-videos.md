# 0016 Short video clips for highlights

Status: Draft

## Goal

A highlight builds excitement: a few seconds of the real thing moving, sharp on a 4K TV, then the
still photo. Disneyland shows its fireworks or its parade, not only a picture of the castle.

The owner asked for this on 31 December 2026, after a first presentation, and asked for it to be
thought through before it is built.

## Terms

| Term | Meaning |
| --- | --- |
| **Clip** | A silent video of at most 5 seconds for one highlight, kept beside its photo |
| **Found clip** | One the app picked by itself |
| **Chosen clip** | One the user or the assistant picked. It is never replaced by a found one |

## Where clips come from

[Pexels](https://www.pexels.com/api/documentation/), and files the user adds. Pexels is free and has
footage up to 4K. It needs a free account and a key, allows 200 requests an hour, and asks that the
place where its videos are searched links to it. The footage itself needs no credit on screen.

Looked at on 31 December 2026, from search result titles and pictures: Niagara Falls, Santa Monica
Pier, Moraine Lake, Lake Louise, Waikiki Beach, the CN Tower, Disneyland and Universal Studios had
footage named for them. A Rams game at SoFi Stadium and the Rocky Mountaineer did not: the results
were other stadiums, crowds and roads.

The others looked at do not serve as well. Wikimedia Commons, where the photos come from, has few
clips of these places, many minutes long and some of something else. Pixabay has a free key too, but
returned nothing for "Disneyland". YouTube's terms
[do not allow keeping a copy](https://developers.google.com/youtube/terms/developer-policies).

## Requirements

### CLIP-1 A highlight can have a clip [Decided]

A highlight ([LIST-10](0008-activities.md)), a journey's included, can have one clip as well as its
photo ([PIC-1](0014-photos.md)). The photo is still what every other screen shows. A clip belongs to
the trip, as an activity's photo does ([PIC-5](0014-photos.md)), so options and versions share it.

- **Accept:** a clip set on a highlight in one option's draft shows on the same highlight in another
  option.
- **Accept:** a highlight without a clip is presented as before.

### CLIP-2 From Pexels or from a file [Proposed]

The user picks a clip from a search of Pexels, or adds a video file from the computer. The search
needs the `PEXELS_KEY` setting, described in the README. Without it only files can be added, and the
app says how to get a key. The only thing sent to Pexels is the words being looked up.

- **Accept:** with a stand-in source, the clip picker offers its results, and picking one keeps it.
- **Accept:** without a key, no request is made to the source and a file can still be added.

### CLIP-3 No clip rather than a wrong one [Proposed]

The app picks a clip by itself only when the footage's own title has every word of the highlight's
name that carries meaning, is wider than it is high and is at least 1920 pixels wide. A 3840 pixel
file is taken when there is one. Otherwise there is no clip, and the picker offers what was found.
A removed clip does not come back by itself.

- **Accept:** with recorded answers, the names in a fixture find the clips listed there, and those
  listed as having none find none.
- **Accept (person):** the owner looks through a real trip's clips and says they are the right ones.

### CLIP-4 Kept on the computer, ready for the TV [Proposed]

The app downloads a clip once and keeps at most 5 seconds of it, from a start the user can change,
without sound, no larger than 3840×2160. Presenting needs no internet. A trip's export keeps where a
found or picked clip came from, so it can be fetched again. It does not carry the video files.

- **Accept:** a 12 second test file with sound is kept as a video of 5 seconds with no sound.
- **Accept:** with the source unreachable, a kept clip still plays.

### CLIP-5 Played once, then the photo [Proposed]

On a highlight's screen ([SHOW-21](0009-presenting.md)) the clip fills the screen, the card comes in
over it, the clip plays once and fades to the photo, which stays. With no photo its last picture
stays. Next during the clip goes to the photo, and back to this screen shows the photo. A device that
asks for reduced motion shows the photo only. A clip may run longer than the movements of
[SHOW-19](0009-presenting.md).

On a TV the clip is part of the step's 4K video ([SHOW-20](0009-presenting.md)). While that is not
ready, the live page plays the clip.

- **Accept:** for a highlight with a clip, the step's 4K video is longer than 2 seconds and no longer
  than 6, its early pictures show the clip and its last shows the photo, with the card on both.
- **Accept:** in a browser, pressing next during the clip leaves the photo and card.
- **Accept:** with reduced motion the clip is never requested.
- **Accept (person):** the owner casts a presentation and finds the clips sharp, smooth and worth
  watching.

### CLIP-6 No credits on screen [Decided]

A presentation shows no author, licence or source for a clip. The author and link are kept with it.
The clip picker says the videos come from Pexels and links there.

- **Accept:** a highlight screen with a clip holds no author's name and no link.
- **Accept:** the picker links to Pexels.

## Not included

Clips on stop screens or collages, clips for activities that are not highlights, sound, YouTube,
videos made by AI, and more than one clip for a highlight.
