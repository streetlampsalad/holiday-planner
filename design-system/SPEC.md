# Spec: design system, first iteration

Status: proposed, awaiting the user's review.

## Purpose

One reference that keeps the app's look and feel consistent, that a build agent can
follow without guessing, and that it can check its own work against.

## Scope

In scope: design tokens, plain-CSS UI elements, icons, font, a visual reference page
and automated checks, for the first iteration (trips, iterations, A/B options, a map of
routes by mode of transport) on a computer screen.

Not in scope: app screens or features, a choice of front-end framework or map library,
dark mode, phone layouts.

## Direction (a proposal)

1. **Colour means something.** The interface is warm neutrals and near-black ink.
   Saturated colour is kept for transport modes, status and keyboard focus.
2. **The map is the centre.** Panels sit beside it and use the same neutrals as the basemap.
3. **Never colour alone.** Modes use colour, line pattern and icon. Status uses colour,
   icon and words.
4. **Numbers are easy to compare.** Prices, nights and durations use tabular figures.
   Estimates and missing prices are marked.
5. **Content leads, controls follow.** A row shows what it is. The buttons that act on it are quiet
   until pointed at or focused. One filled button per view marks the next step.

Presentation screens are the exception to the first: they are there to excite, so each has a look and
a colour set ([LOOK-1 and LOOK-2](../specs/0017-themes.md)).

## Requirements and how each is checked

`S` checks run in `checks/static.mjs`, `P` checks in `checks/page.mjs` (a real browser),
`H` checks are done by a person.

| ID | Requirement | Check |
| --- | --- | --- |
| DS-1 | `tokens/tokens.json` is the only source of values, in the [DTCG 2025.10](https://www.designtokens.org/tr/2025.10/) format. Every token has a type, a value of the right shape, and aliases that resolve. | S |
| DS-2 | `tokens.css` and `icons.css` are generated, and match their sources. | S |
| DS-3 | `components.css` has no literal colours or `px`/`rem` lengths, and every `var()` it uses is defined. | S |
| DS-4 | Every text and background pair listed in `checks/pairs.json` has a contrast of at least 4.5:1, for every accent option. | S |
| DS-5 | Input borders, the focus ring, map pins and transport lines have a contrast of at least 3:1 against every background they sit on, including map land and water. | S |
| DS-6 | The mode colours (flight, train, bus and car, boat, day trip) stay apart: OKLab difference (×100) of at least 8 under simulated protanopia and deuteranopia, and 15 with normal vision, for every pair. | S |
| DS-7 | Every mode (flight, train, bus, car, boat, day trip) has its own icon, and its own colour and line pattern. Bus and car share a colour and pattern and differ by icon and label. | S |
| DS-8 | Every element listed below appears on `reference.html`, marked `data-element="<name>"`. | S, P |
| DS-9 | The page opens from disk at 1280×800 and 1920×1080 with no console errors, no failed or outside requests, no sideways scrolling, and the bundled font loaded. | P |
| DS-10 | The page has no [axe-core](https://github.com/dequelabs/axe-core) accessibility violations. | P |
| DS-11 | Every control reached with Tab shows the focus ring. | P |
| DS-12 | Every control is at least 32×32 px to click. | P |
| DS-13 | No colour value is written outside the token files, in this folder or in any app source folder given to the check. | S |
| DS-14 | All checks run in Docker with one command. | H |
| DS-15 | The user has looked at `reference.html` and accepted the direction. | H |
| DS-16 | A stop's label on the map is the place name only. Nights are shown in the stop list. | P |
| DS-17 | `story.css`, the presentation screens shown on a TV, follows DS-3 and uses nothing Chromium 68 lacks: no `gap` in a flex layout, `min()`, `max()`, `clamp()`, `aspect-ratio`, `inset`, `:is()`, `:where()`, `:focus-visible` or `backdrop-filter`. Its text is sized from the screen. | S |
| DS-18 | Every type style uses the bundled family, none is smaller than 12 px, `text.body` is at least 15 px, and the bundled font files have the optical size axis. | S |
| DS-19 | An icon button has no border or fill until pointed at. | P |
| DS-20 | A photo and the placeholder that stands in for it are the same size, and a photo fills its frame without being stretched. | P |
| DS-21 | A highlight is marked by a star icon and words or an accessible name, never by colour alone. On a presentation its screen (`story-highlight`) lets the photo fill the screen, with its words on a solid card, not on the picture itself, except as the Movie trailer and Postcards looks draw it ([LOOK-1](../specs/0017-themes.md)). | P |
| DS-22 | Every colour set of [LOOK-2](../specs/0017-themes.md) is a group of tokens with the same names: `page`, `panel`, `text`, `muted`, `accent` and `accent-2`. Each of the last four has a contrast of at least 4.5:1 on both `page` and `panel`, and no `page` is lighter than a relative luminance of 0.2. | S |

## Typography

One family, **Inter**, bundled with its optical size axis. The browser picks the letter shapes to
suit the size, so headings are tighter and sharper and small text stays open, without a second
family to load or to keep consistent.

The owner chose this on 31 December 2026, mainly for its clear numbers, after comparing it with other
families (Figtree and Geist among them) and with serif headings.

| Style | Size and weight | Used for |
| --- | --- | --- |
| `text.caption` | 12, medium | Badges, map credits, column headings. The smallest text there is |
| `text.small` | 13, regular | Supporting lines: dates, times, prices, help, field labels |
| `text.body` | 15, regular | Default text and controls |
| `text.body-strong` | 15, semibold | Stop names and other names in a list |
| `text.title` | 17, semibold | Card and section titles |
| `text.heading` | 24, bold (650) | Page headings, and the total above a plan |
| `text.display` | 34, bold (650) | A trip total |

- Sentence case everywhere. No all capitals.
- Numbers use tabular figures, so columns of prices and times line up.
- Two weights carry most of a screen (regular and semibold). Medium marks controls.
- Paragraphs are no wider than `size.text-measure`.

Why Inter, checked on 31 December 2026 against Geist, Figtree, Plus Jakarta Sans, Instrument Sans,
DM Sans, Manrope and Source Sans 3: of those with tabular figures it has the tallest lower case, so
it reads best at 12 and 13 px, and it is the one with an optical size axis. DM Sans has no tabular
figures. Fraunces and Newsreader were tried for headings and set aside as more decorative than asked.

### On a TV

Presentation screens are read from across a room, so their type follows the screen's height and not
the styles above. The smallest text is 1/36 of the height (60 pixels on a 3840×2160 picture), body
text about 1/27 and a screen's title at least 1/12. On a highlight's card, which leaves the photo to
be seen, the name is at least 1/18. [SHOW-18](../specs/0009-presenting.md) is the
requirement, tested in the app.

A presentation look may set titles in capitals, space them widely and use heavier weights of Inter
(800 and 900).

## Photos

Photos say where a row is at a glance. Rules:

- One photo for each thing. Three sizes: on a stop's row (`photo-thumb`, row size), beside an item in a
  list (`photo-thumb`), and across the top of an opened place (`photo-banner`).
- Cropped to fill its frame, never stretched. No filters or gradients over it, and text only on a
  solid label (a presentation's names on photos). The one exception is the Movie trailer look, which
  darkens the foot of a photo and sets words on that.
- No photo shows a quiet tile with an icon, so rows stay in line and nothing looks broken.
- The name is always written beside it. The photo is decoration to a screen reader, and its button
  says what it does.
- No credit is written. It is kept with the photo ([SHOW-5](../specs/0009-presenting.md)).

## Element inventory

`activity-list`, `app-header`, `app-layout`, `badge`, `button`, `card`, `checkbox`, `day-meter`, `dialog`,
`empty-state`, `field`, `icon-button`, `leg-label`, `leg-row`, `map-legend`, `map-pin`, `message`,
`menu`, `money-total`, `nights-stepper`, `period-grid`, `photo-banner`, `photo-choices`, `photo-thumb`, `pros-cons`, `route`, `route-line`, `segmented-control`, `select`, `stop-row`,
`story-highlight`, `story-photo`, `story-progress`, `story-screen`, `table`, `tabs`, `time-bar`, `version-list`

## Changing the design system

Change this spec first, then the tokens or elements, then run the checks. A new element
is added to the inventory above. A new colour that carries text or meaning is added to
`checks/pairs.json`.
