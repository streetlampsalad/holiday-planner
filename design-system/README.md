# Holiday Planner design system

The one reference for how the app looks and feels. Open `reference.html` in a browser to see it.

**Status: a proposal, awaiting review.** The requirements and their checks are in [SPEC.md](SPEC.md).

## Direction

- **Colour means something.** Warm neutrals and near-black ink. Saturated colour is for transport modes, status and keyboard focus.
- **The map is the centre.** A side panel sits beside it and shares the basemap's neutrals.
- **Never colour alone.** Modes use colour, line pattern and icon. Status uses colour, icon and words.
- **Numbers are easy to compare.** Tabular figures. Estimates start with `~` and carry a badge. A total with missing prices says so.
- **Content leads, controls follow.** Row actions are quiet until pointed at. One filled button per view.
- **One type family.** Inter, in the seven styles listed in [SPEC.md](SPEC.md#typography). Use a `--text-*` token, never a size.

## Rules for building screens

1. Use token variables for every colour, size, space, radius, shadow and font. Do not write values.
2. Use the elements below before making a new one. To add one, change SPEC.md first.
3. Use role tokens such as `--color-surface-raised`, never the raw palette.
4. One primary button per view.
5. Write "1 night", "2 nights". Keep labels short and in sentence case.
6. A stop's label on the map is its name only. Nights belong in the stop list.

## Files

| File | What it is |
| --- | --- |
| `tokens/tokens.json` | Source of truth for all values ([DTCG 2025.10](https://www.designtokens.org/tr/2025.10/)) |
| `tokens.css`, `tokens.js`, `icons.css` | Generated: `node scripts/build.mjs` |
| `fonts.css`, `fonts/` | Inter with its optical size axis, bundled so nothing is fetched from the internet (SIL Open Font License) |
| `icons/` | [Lucide](https://lucide.dev) icons (ISC and MIT, see `icons/LICENSE`) |
| `components.css` | The elements, as plain CSS classes. No framework needed |
| `reference.html`, `reference.css`, `example/` | The visual reference. Its trip and prices are made up |

Load order: `fonts.css`, `tokens.css`, `icons.css`, `components.css`, then `story.css` for presentation screens and `looks.css`, which draws them in the trip's look and colour set ([LOOK-1](../specs/0017-themes.md)).

## Transport modes

| Mode | Token | Line | Icon |
| --- | --- | --- | --- |
| Flight | `color.mode.flight` | long dashes, thinner, drawn as a curve | `plane` |
| Train | `color.mode.train` | solid | `train-front` |
| Car | `color.mode.car` | dash and dot | `car` |
| Bus | `color.mode.bus` | same line as car | `bus` |
| Boat | `color.mode.boat` | round dots | `ship` |
| Day trip | `color.mode.daytrip` | fine dots out from the stop | `footprints` |

Widths and dash lengths are the `line.*` tokens, in pixels. Draw the white casing first
(`map.casing`, `line.casing` on each side), then the line. In SVG, use
`<g class="hp-mode--train">` with `.hp-line-casing` and `.hp-line` paths. MapLibre's
`line-dasharray` counts in line widths, so divide each dash length by the line width.

## Elements

`reference.html` shows each one, marked `data-element`. The class names are in `components.css`.

| Element | Class |
| --- | --- |
| app-header | `hp-header` (`__brand`, `__mark`, `__crumb`, `__separator`) |
| app-layout | `hp-app`, `hp-app__panel`, `hp-app__map` |
| menu | `hp-menu`, `hp-menu__list`: quiet buttons behind an icon button, for actions rarely wanted |
| route | `hp-route` holding `hp-leg` and `hp-stop` rows. `hp-leg__rail` draws the leg in its mode's line, `hp-stop__marker` holds the pin |
| button, icon-button | `hp-button` (`--primary`, `--quiet`, `--danger`, `--compact`), `hp-icon-button` |
| field, select, checkbox | `hp-field`, `hp-input`, `hp-money`, `hp-select`, `hp-checkbox` |
| segmented-control, tabs | `hp-segmented`, `hp-tabs` |
| nights-stepper | `hp-stepper` |
| card, badge | `hp-card`, `hp-badge` (`--option`, `--estimate`, `--success`, `--warning`, `--danger`, `--info`) |
| message, empty-state, dialog | `hp-message`, `hp-empty`, `hp-dialog` |
| table, money-total | `hp-table` (`is-changed`, `hp-delta`), `hp-total` |
| stop-row, leg-row, version-list | `hp-stop`, `hp-leg`, `hp-versions` |
| day-meter | `hp-days` (`--over`): one `hp-days__block` per day (`is-full`, `is-half`, `is-over`), always with words |
| time-bar | `hp-time` (`__bar`, `__text`): one `hp-time__part` each for `--travel`, `--awake` and `--asleep`, sized with `flex-grow`, always with words |
| period-grid | `hp-table hp-periods`: things against dates or months. Each cell holds `hp-level`s (`--good`, `--mid`, `--bad`, `--unknown`), each a mark and a word, so none is told by colour alone. A rough level starts with `~` |
| pros-cons | `hp-points` holding `hp-points__list`s (`--for`, `--against`, `--also`), each headed, one `hp-points__item` per reason with an icon |
| activity-list | `hp-activities`, `hp-activity` (`__name`, `__actions`, `__about` for a note, link or source under them, `__controls`); time needed uses `hp-stepper`, day uses `hp-select` |
| photo-thumb | `hp-thumb`, `--row` on a stop's row. An `img`, or an icon when there is no photo: `image` for an activity, `map-pin` for a place |
| photo-banner, photo-choices | `hp-banner` (`--large` in a dialog) with `hp-credit` under it; `hp-photo-choices` of `hp-photo-choice` buttons, in `hp-dialog--wide` |
| map-pin, leg-label, map-legend | `hp-pin` (`--pass` for a connection passed through), `hp-map-label`, `hp-leg-label` (`--icon` on a map), `hp-legend` (`--row`) |
| route-line | `hp-line`, `hp-line-casing`, `hp-line--removed`, `hp-line--unchanged`, `hp-swatch` |
| story-screen, story-progress, story-photo | `hp-story` (`__screen`, `__title`, `__split`, `__list`, `__stats`, `__table`, `__map`), `hp-progress`, and `hp-collage` of `hp-photo`s, each with its name in a `strong`. `hp-board` is a collage with its heading over a whole screen. In `story.css`, for TV screens |
| story-highlight | `hp-highlight` (`__photo`, `__none` without one, `__card`, `__kicker`, `--plain`), and `hp-bleed` with `hp-highlights`, a collage, for all of them together. A highlight is marked by the `star-filled` icon and words; a button that marks one is an icon button with `star` or `star-filled` and `aria-pressed` |

Icons: `<span class="hp-icon hp-icon--plane" aria-hidden="true"></span>`. They take the text colour.

## Checking your work

Everything, in Docker (from the repository root):

```sh
docker build -t holiday-planner-design design-system && docker run --rm holiday-planner-design
```

For the app's own source, with Node 22 and nothing to install, this fails on any colour
value written outside the token files (CSS, HTML, JS, TS, SVG):

```sh
node design-system/checks/static.mjs --scan <app source folder>
```

Without Docker: `cd design-system/checks && npm ci && npx playwright install chromium && npm test`.
`node page.mjs --screenshots` saves pictures to `checks/screenshots/` to compare by eye.

The checks do not judge whether it looks right. A person does that.
