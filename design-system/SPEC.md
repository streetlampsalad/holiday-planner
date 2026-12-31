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

## Element inventory

`activity-list`, `app-layout`, `badge`, `button`, `card`, `checkbox`, `day-meter`, `dialog`,
`empty-state`, `field`, `icon-button`, `leg-label`, `leg-row`, `map-legend`, `map-pin`, `message`,
`money-total`, `nights-stepper`, `route-line`, `segmented-control`, `select`, `stop-row`,
`story-photo`, `story-progress`, `story-screen`, `table`, `tabs`, `version-list`

## Changing the design system

Change this spec first, then the tokens or elements, then run the checks. A new element
is added to the inventory above. A new colour that carries text or meaning is added to
`checks/pairs.json`.
