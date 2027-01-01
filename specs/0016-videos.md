# 0016 Short video clips for highlights

Status: Approved

Not built yet: CLIP-1, CLIP-2, CLIP-3, CLIP-4, CLIP-5

## Goal

A highlight builds excitement: a few seconds of the real thing moving, sharp on a 4K TV, then the
still photo. Disneyland shows its fireworks or its parade, not only a picture of the castle.

The owner asked for this on 31 December 2026, after a first presentation, and asked for it to be
thought through before it is built. On 1 January 2027 the owner chose adding clips from Pexels'
website by hand, which approves this spec.

## Terms

| Term | Meaning |
| --- | --- |
| **Clip** | A silent video of at most 5 seconds for one highlight, kept beside its photo |

## Where clips come from

Video files the user adds, downloaded by hand from [Pexels](https://www.pexels.com/videos/), which is
free and has footage up to 4K, or from anywhere else, their own camera included. The footage needs no
credit on screen.

The app does not search for clips itself. Pexels would have been searched with a free key, but on
1 January 2027 the owner found that it was not issuing new ones. Looked at that day and the day
before:

- Pexels' website had footage named for Disneyland, Universal Studios, Santa Monica Pier, Niagara
  Falls, the CN Tower, Moraine Lake, Lake Louise and Waikiki Beach, and none clearly of a Rams game or
  the Rocky Mountaineer.
- Pixabay found less: nothing for Disneyland, and little or nothing for Universal Studios, Diamond
  Head and the Rocky Mountaineer. It was also reported, and not confirmed, to have paused new keys.
- Coverr had 2 clips of Niagara Falls. Wikimedia Commons had few usable clips. YouTube's terms
  [do not allow keeping a copy](https://developers.google.com/youtube/terms/developer-policies).

## Requirements

### CLIP-1 A highlight can have a clip [Decided]

A highlight ([LIST-10](0008-activities.md)), a journey's included, can have one clip as well as its
photo ([PIC-1](0014-photos.md)). The photo is still what every other screen shows. A clip belongs to
the trip, as an activity's photo does ([PIC-5](0014-photos.md)), so options and versions share it.

- **Accept:** a clip set on a highlight in one option's draft shows on the same highlight in another
  option.
- **Accept:** a highlight without a clip is presented as before.

### CLIP-2 Added from a file [Proposed]

Where a highlight's photo is changed, the user can add a video file, and replace or remove it. A link
there opens a Pexels video search for the highlight's name in the browser, and the app itself asks
Pexels for nothing.

- **Accept:** a browser test adds a video file to a highlight, replaces it and removes it.
- **Accept:** the link's address holds the highlight's name, and no request is made to Pexels.
- **Accept:** a file that is not a video is refused, and says why.

### CLIP-3 Kept on the computer, ready for the TV [Proposed]

The app keeps at most 5 seconds of an added file, from a start the user can change, without sound,
no larger than 3840×2160. Presenting needs no internet. A trip's export does not carry the video
files.

- **Accept:** a 12 second test file with sound is kept as a video of 5 seconds with no sound.
- **Accept:** with no internet, a kept clip still plays.

### CLIP-4 Played once, then the photo [Proposed]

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

### CLIP-5 No credits on screen [Decided]

A presentation shows no author, licence or source for a clip.

- **Accept:** a highlight screen with a clip holds no author's name and no link.

## Not included

The app finding or downloading clips by itself, clips on stop screens or collages, clips for activities that are not highlights, sound, YouTube,
videos made by AI, and more than one clip for a highlight.
