// Draws a presentation from its story data (specs/0009), in the trip's look and colours (specs/0017). Plain DOM with no framework, so the same
// code can draw on a TV's old browser: no newer methods such as replaceChildren or flatMap.
import { airportCode } from '../core/airports.ts';
import { REACTIONS } from '../core/feedback.ts';
import type { PointProps } from '../core/mapdata.ts';
import type { ComparisonScreen, CoverScreen, Figures, HighlightScreen, HighlightsScreen, NumbersScreen, Screen, StopScreen, Story } from '../server/story.ts';
import { duration, MODE_ICONS, MODE_NAMES, money, nights, plural } from '../web/format.ts';
import { boundsOf, drawMap, svg, type Box, type Outline } from './map.ts';
import { ARRIVING_MS, ENTERING_MS, moved, MOVING_MS, picturesOf, stepsOf } from './steps.ts';
import { camera, CLOSE_SPAN, freeCorner, marks, placed } from './camera.ts';
import { routeOf, type View } from './route.ts';

export interface PresentationOptions {
  outline: Outline;
  reducedMotion: boolean;
  /** A movement stays where it is put until told to end, as when it is being recorded (SHOW-20). */
  held?: boolean;
  /** A photo at least `width` pixels wide, where one that wide is kept. */
  photoUrl(place: string, activity: string | undefined, width: number): string;
  onChange?(position: Position): void;
}
export interface Position {
  screen: number;
  screens: number;
  kind: Screen['screen'];
  /** Steps taken on this screen, out of `steps`: legs on the route, parts of a stop (SHOW-19). */
  step: number;
  steps: number;
}

type Child = Node | string | null | false | undefined;
function el(tag: string, className = '', ...children: Child[]): HTMLElement {
  const element = document.createElement(tag);
  if (className) element.className = className;
  for (const child of children) {
    if (child) element.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return element;
}
const icon = (name: string) => {
  const element = el('span', `hp-icon hp-icon--${name}`);
  element.setAttribute('aria-hidden', 'true');
  return element;
};

const date = (value: string, year = false) =>
  new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));
const span = (from: string, to: string, year = false) => `${date(from)} to ${date(to, year)}`;
const days = (n: number) => plural(n, 'day');
/** The most photos in a stop's collage (SHOW-24). */
const IN_A_COLLAGE = 9;
/** The longest the screen before stays in view while a new one's photos load (SHOW-19). */
const PHOTOS_WAIT_MS = 2000;
/** One photo of a collage, or a star where there is none. */
interface Tile {
  place: string;
  activity?: string;
  photo: boolean;
  alt: string;
  name?: string;
  highlight?: boolean;
}
/** No writing on a presentation is under this share of the screen's shorter side (SHOW-18). */
const SMALLEST = 0.028;
const smallest = () => SMALLEST * Math.min(window.innerWidth, window.innerHeight);
/** Shown from this step of its screen on (SHOW-19). */
function from<T extends Element>(step: number, element: T): T {
  element.setAttribute('data-step', String(step));
  return element;
}
const within = (element: Element, selector: string) => Array.prototype.slice.call(element.querySelectorAll(selector)) as Element[];
let traces = 0;
const stat = (value: string, label: string) => el('div', 'hp-story__stat', el('strong', '', value), el('span', '', label));

export function createPresentation(container: HTMLElement, story: Story, options: PresentationOptions) {
  let screens: Screen[] = story.screens;
  let current = 0;
  let step = 0;
  let settling: number | undefined;
  /** How long the movement of the screen being drawn lasts. */
  let lasts = MOVING_MS;
  /** What is moving the route's maps and their corner, kept so that it can be ended. */
  let cameras: Animation[] = [];
  /** The screen being drawn is one to play a clip on. */
  let clipDue = false;
  let root = el('div', 'hp-story');
  container.appendChild(root);
  let theme = story.theme;
  /** The stylesheet draws from these two (LOOK-1, LOOK-2). */
  const dress = () => {
    root.setAttribute('data-look', theme.look);
    root.setAttribute('data-colours', theme.colours);
  };
  dress();
  /** A city's airport code, which only the boarding pass shows (LOOK-1). */
  const code = (place: string, className = 'hp-story__code') => {
    const known = theme.look === 'pass' ? airportCode(place) : undefined;
    return known ? el('span', className, ` ${known}`) : null;
  };
  /** The screen before, in view under the new one until that is ready to fade in over it. */
  let before: HTMLElement | undefined;
  let leaving: number | undefined;
  let draws = 0;
  /** The video playing over a highlight's photo (specs/0016). */
  let playing: HTMLVideoElement | undefined;

  const stepsHere = () => stepsOf(story, screens[current]);
  const position = (): Position => ({
    screen: current,
    screens: screens.length,
    kind: screens[current].screen,
    step,
    steps: stepsHere(),
  });

  const points = story.map.features.filter((f) => f.geometry.type === 'Point');
  const lines = story.map.features.filter((f) => f.geometry.type === 'LineString');
  const at = (feature: (typeof points)[number]) => feature.geometry.coordinates as [number, number];

  /** The width of a map 600 high in the shape of the box it goes in. */
  const widthOf = (box: HTMLElement) => Math.round((600 * (box.clientWidth || 16)) / (box.clientHeight || 9));
  /** The writing on a map in that box, big enough once the map is at the box's size. */
  const textOf = (box: HTMLElement) => Math.max(20, Math.ceil((600 * smallest()) / (box.clientHeight || 600)));

  /** The whole route, on one map or on the maps a camera would move between (SHOW-3). */
  function routeMap(box: HTMLElement, animate: boolean) {
    const route = routeOf(story);
    const width = widthOf(box);
    const all = boundsOf(([] as [number, number][]).concat(...story.map.features.map((f) => (f.geometry.type === 'Point' ? [at(f)] : (f.geometry.coordinates as [number, number][])))));
    const drawn = () => 'mode' as const;
    box.textContent = '';
    const home = points.map((f) => f.properties as PointProps).filter((p) => p.kind === 'home').map((p) => p.place);
    const seen: View[] = [route.first, route.rest].concat(route.moves.map((m) => m.to));
    // The map of the whole journey goes under the close-ups.
    const views: View[] = ([null] as View[]).concat(route.regions.map((_, i) => i)).filter((view) => seen.indexOf(view) >= 0);
    const layers = views.map((view) => {
      const layer = el('div', view === route.rest ? 'hp-story__view' : 'hp-story__view is-away');
      box.appendChild(layer);
      const frame = view === null ? all : route.regions[view].box;
      // Far out, places are too close together to name them all.
      const named = view === null && route.regions.length ? new Set(home.concat(route.regions.map((r) => r.names))) : undefined;
      layer.appendChild(drawMap({ data: story.map, outline: options.outline, width, box: frame, leg: drawn, text: textOf(box), named, minSpan: view === null ? undefined : CLOSE_SPAN }));
      return { view, layer };
    });
    const corner = route.rest === null ? undefined : freeCorner(route.regions[route.rest], width);
    let inset: HTMLElement | undefined;
    if (corner !== undefined) {
      inset = el('div', `hp-story__inset${corner}`);
      box.appendChild(inset);
      inset.appendChild(drawMap({ data: story.map, outline: options.outline, width: widthOf(inset), box: all, leg: drawn, labels: false }));
    }
    if (!animate) return route.total;

    for (const { layer } of layers) {
      trace(within(layer, 'g[data-leg]'), (group) => route.draws.filter((d) =>
        String(d.leg) === group.getAttribute('data-leg') && String(d.segment) === group.getAttribute('data-segment'))[0]);
    }
    if (route.moves.length) {
      for (const { view, layer } of layers) {
        cameras.push(layer.animate(camera(route, view, (region) => placed(all, route.regions[region].box, width)), { duration: route.total, fill: 'both' }));
        if (view === null) cameras.push(layer.querySelector('.hp-story__marks')!.animate(marks(route), { duration: route.total, fill: 'both' }));
      }
    }
    // The whole journey comes into its corner once the drawing is done.
    if (inset) cameras.push(inset.animate([{ opacity: 0, offset: 0 }, { opacity: 0, offset: Math.max(0, 1 - ENTERING_MS / route.total) }, { opacity: 1, offset: 1 }], { duration: route.total, fill: 'both' }));
    return route.total;
  }

  function stopMap(box: HTMLElement, screen: StopScreen) {
    const here = story.stops[screen.number - 1];
    const stop = points.find((f) => (f.properties as PointProps).place === here.place && (f.properties as PointProps).number === screen.number);
    const arriving = stop ? (stop.properties as PointProps).stop! : 0;
    // The legs since the last stop with nights are how you get here (SHOW-4).
    const previous = points.filter((f) => (f.properties as PointProps).number === screen.number - 1)[0];
    const first = previous ? (previous.properties as PointProps).stop! + 1 : 1;
    const mine = (number: number) => number >= first && number <= arriving;
    // The stop and where the journey to it starts. For the first stop that is the places passed
    // through, since home is often too far away to show with it.
    const before = previous ? [previous] : points.filter((f) => (f.properties as PointProps).kind === 'pass' && (f.properties as PointProps).stop! <= arriving);
    const focus: [number, number][] = stop ? before.map(at).concat([at(stop)]) : [[here.lon, here.lat]];
    const near: Box = boundsOf(focus);
    const map = drawMap({
      data: story.map, outline: options.outline, width: widthOf(box), box: near, text: textOf(box),
      leg: (number) => (mine(number) && lines.length ? 'mode' : 'faint'),
    });
    box.appendChild(map);
    return within(map, 'g[data-leg]').filter((g) => mine(Number(g.getAttribute('data-leg'))));
  }

  /** Up to three photos of the trip for the cover: places' first, then highlights' (LOOK-1). */
  function coverPhotos(): Tile[] {
    const names = screens.map((s) => (s.screen === 'stop' ? s.place : '')).filter(Boolean);
    const places: Tile[] = story.stops.map((stop, i) => ({ place: stop.place, photo: Boolean(stop.photo), alt: names[i], name: names[i] }));
    const highlighted: Tile[] = screens.map((s) => (s.screen === 'highlight' ? { place: s.at, activity: s.title, photo: Boolean(s.photo), alt: s.title, name: s.title } : { place: '', photo: false, alt: '' }));
    return places.concat(highlighted).filter((tile) => tile.photo).slice(0, 3);
  }

  /** The two ends of the journey out, as a ticket has them. */
  function ends() {
    const home = points.filter((f) => (f.properties as PointProps).kind === 'home')[0];
    const first = screens.filter((s) => s.screen === 'stop')[0] as StopScreen | undefined;
    if (!home || !first) return null;
    const end = (label: string, place: string) => el('div', 'hp-ticket__end', el('span', '', label), el('strong', '', code(place, '') ? airportCode(place)! : place));
    return el('div', 'hp-ticket__ends', end('From', (home.properties as PointProps).name), icon('plane'), end('To', first.place));
  }

  /** A round stamp with when, and how many are going. */
  function stamp(screen: CoverScreen) {
    const month = screen.start && new Intl.DateTimeFormat('en-AU', { month: 'short', timeZone: 'UTC' }).format(new Date(`${screen.start}T00:00:00Z`));
    return el('div', 'hp-stamp',
      month ? el('span', '', month) : null,
      month ? el('strong', '', screen.start!.slice(0, 4)) : el('strong', '', String(story.travellers.length)),
      el('span', '', month ? `${story.travellers.length} seats` : 'seats'));
  }

  function cover(screen: CoverScreen, box: HTMLElement) {
    const tiles = coverPhotos();
    const words = el('div', 'hp-cover__words',
      theme.look === 'pass' ? ends() : null,
      el('h1', 'hp-story__title', screen.name),
      screen.start && screen.home_arrive ? el('p', 'hp-story__lead', span(screen.start, screen.home_arrive, true)) : null,
      el('div', 'hp-story__stats', stat(String(screen.nights_away), 'nights away'), stat(String(screen.places), screen.places === 1 ? 'place' : 'places')),
      theme.look === 'postcards' ? stamp(screen) : null);
    box.className += tiles.length ? ' hp-cover' : ' hp-story__screen--centred hp-cover hp-cover--plain';
    box.appendChild(words);
    if (!tiles.length) return;
    const photos = el('ul', `hp-cover__photos hp-cover__photos--${tiles.length}`, ...tiles.map((tile) =>
      el('li', 'hp-photo', photograph(tile), theme.look === 'postcards' ? el('strong', '', tile.alt) : null)));
    box.appendChild(photos);
  }

  function figures(screen: Figures, estimates = 0, estimatedTime = 0): HTMLElement[] {
    const out = [
      stat(String(screen.nights_away), 'nights away'),
      stat(duration(screen.travel_minutes, estimatedTime > 0), 'travelling'),
    ];
    if (screen.total !== undefined) out.push(stat(money(screen.total, story.currency, estimates > 0), 'in all'));
    if (screen.shares) screen.shares.forEach((share, i) => out.push(stat(money(share, story.currency, estimates > 0), story.travellers[i])));
    return out;
  }

  const incomplete = (screen: Figures) =>
    [
      screen.missing_prices ? `${plural(screen.missing_prices, 'price')} missing` : '',
      screen.unconverted ? `${plural(screen.unconverted, 'price')} not converted` : '',
      screen.missing_durations ? `${plural(screen.missing_durations, 'travel time')} missing` : '',
    ].filter(Boolean).join(', ');

  function numbers(screen: NumbersScreen) {
    const notes = [incomplete(screen), screen.estimates || screen.estimated_durations ? '~ marks an estimate' : ''].filter(Boolean).join('. ');
    const shown = figures(screen, screen.estimates, screen.estimated_durations);
    const stats = el('div', shown.length === 4 ? 'hp-story__stats hp-story__stats--two' : 'hp-story__stats', ...shown);
    return [el('h1', 'hp-story__title', 'In numbers'), stats, notes ? el('p', 'hp-story__quiet', notes) : null];
  }

  function comparison(screen: ComparisonScreen) {
    const row = (label: string, cells: (string | Node)[], changed = false, kind = '') =>
      el('tr', [changed ? 'is-changed' : '', kind].filter(Boolean).join(' '), el('th', '', label), ...cells.map((c) => el('td', '', c)));
    const differ = (values: unknown[]) => values.some((v) => JSON.stringify(v) !== JSON.stringify(values[0]));
    const table = el('table', 'hp-story__table',
      el('tbody', '',
        row('', screen.columns.map((c) => el('strong', '', `${c.name}, ${c.title.replace(/^Option \w+, /, '')}`))),
        screen.columns.some((c) => c.reason) && row('Why', screen.columns.map((c) => c.reason ?? '')),
        row('Nights away', screen.columns.map((c) => String(c.nights_away)), differ(screen.columns.map((c) => c.nights_away))),
        row('Travelling', screen.columns.map((c) => `${duration(c.travel_minutes)}${c.missing_durations ? ' (incomplete)' : ''}`), differ(screen.columns.map((c) => c.travel_minutes))),
        screen.columns[0].total !== undefined && row('Total', screen.columns.map((c) => `${money(c.total!, story.currency)}${c.missing_prices || c.unconverted ? ' (incomplete)' : ''}`), differ(screen.columns.map((c) => c.total))),
        ...screen.places.filter((p) => p.differs.nights || p.differs.travel).map((p) =>
          row(p.place, p.cells.map((cell) => (cell.nights === null ? 'not visited' : [nights(cell.nights), ...cell.arrive.map((leg) => `${leg.modes.map((m) => MODE_NAMES[m].toLowerCase()).join(' then ') || 'travel'} from ${leg.from}`)].join(', '))), true, 'is-place')),
      ));
    return [el('h1', 'hp-story__title', 'Side by side'), table];
  }

  /** A photo to fill its box, or a star where there is none. It is asked for once its size is known. */
  function photograph(tile: Tile, className = '') {
    if (!tile.photo) return el('div', 'hp-highlight__none', icon('star-filled'));
    const image = el('img', className) as HTMLImageElement;
    image.alt = tile.alt;
    image.setAttribute('data-place', tile.place);
    if (tile.activity) image.setAttribute('data-activity', tile.activity);
    return image;
  }

  /** Asks for each photo at the size it is drawn, since larger ones make a small device stall (SHOW-20). */
  function loadPhotos() {
    (within(root, 'img[data-place]:not([src])') as HTMLImageElement[]).forEach((image) => {
      // A photo cut to fill a tall box needs the width that gives it the height.
      const width = Math.max(image.clientWidth, image.clientHeight * 1.5) * (window.devicePixelRatio || 1);
      image.src = options.photoUrl(image.getAttribute('data-place')!, image.getAttribute('data-activity') ?? undefined, Math.ceil(width));
    });
  }

  /** Photos filling a box together, the first larger than the rest (SHOW-22, SHOW-24). */
  function collage(tiles: Tile[], className = '') {
    const count = tiles.length;
    const list = el('ul', `hp-collage ${className}`, ...tiles.map((tile, i) => {
      const item = el('li', 'hp-photo', photograph(tile),
        tile.name ? el('strong', '', tile.highlight && icon('star-filled'), tile.name) : null);
      // One after another, the last still within a movement's time (SHOW-19).
      item.style.animationDelay = `${Math.round((i * MOVING_MS) / 2 / Math.max(1, count - 1))}ms`;
      return item;
    }));
    const items = Array.prototype.slice.call(list.children) as HTMLElement[];
    const big = count > 3;
    const rows = count === 1 || count === 2 ? 1 : count < 8 ? 2 : 3;
    const columns = count < 4 ? Math.min(count, 2) : count < 8 ? Math.ceil((count + 3) / 2) : 4;
    list.style.gridTemplateColumns = count === 2 || count === 3 ? 'minmax(0, 3fr) minmax(0, 2fr)' : `repeat(${columns}, minmax(0, 1fr))`;
    list.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;
    if (count === 3) items[0].style.gridRow = 'span 2';
    if (big) {
      items[0].style.gridColumn = 'span 2';
      items[0].style.gridRow = 'span 2';
      // The first takes four places, so one may be left over at the end.
      if (rows * columns - count - 3 === 1) items[count - 1].style.gridColumn = 'span 2';
    }
    return list;
  }

  /** A highlight's clip. It is seen only while it has pictures to show, then the photo under it is. */
  function video(clip: string, photo: boolean) {
    const element = el('video', 'hp-highlight__clip') as HTMLVideoElement;
    element.muted = true;
    element.setAttribute('playsinline', '');
    element.preload = 'auto';
    element.src = `/api/clips/${clip}.mp4`;
    element.addEventListener('playing', () => element.classList.add('is-playing'));
    const done = () => {
      if (playing === element) playing = undefined;
      // With no photo the last picture stays.
      if (photo) element.classList.remove('is-playing');
    };
    element.addEventListener('ended', done);
    element.addEventListener('error', () => {
      if (playing === element) playing = undefined;
      element.classList.remove('is-playing');
    });
    playing = element;
    return element;
  }

  /** A press during a clip goes to how it ends: the photo, or its own last picture. */
  function endClip() {
    const element = playing;
    if (!element) return;
    playing = undefined;
    element.pause();
    if (!element.parentNode) return;
    if (element.parentNode.querySelector('.hp-highlight__photo') || !element.duration) element.classList.remove('is-playing');
    else {
      element.currentTime = element.duration;
      element.classList.add('is-playing');
    }
  }

  function startClip() {
    const element = playing;
    if (!element) return;
    const started = element.play();
    if (started) started.catch(() => { if (playing === element) endClip(); });
  }

  /** One big thing: its photo over the whole screen, and a card saying what and where (SHOW-21). */
  function highlight(screen: HighlightScreen, box: HTMLElement) {
    const { journey } = screen;
    const how = journey && journey.modes.map((m) => MODE_NAMES[m]).join(' and ');
    const where = journey ? `${how ? `${how} from` : 'From'} ${journey.from} to ${journey.to}` : screen.place;
    box.className += ' hp-highlight';
    box.appendChild(photograph({ place: screen.at, activity: screen.title, photo: Boolean(screen.photo), alt: screen.title }, 'hp-highlight__photo'));
    if (!screen.photo) box.className += ' hp-highlight--plain';
    // Only coming to the screen from before plays it. A recording is given the video by the recorder.
    if (screen.clip && clipDue) box.appendChild(video(screen.clip, Boolean(screen.photo)));
    box.appendChild(el('div', 'hp-highlight__card',
      el('p', 'hp-highlight__kicker', icon('star-filled'), 'Highlight'),
      el('h1', 'hp-story__title', screen.title),
      el('p', 'hp-story__lead', [where, screen.date ? date(screen.date, true) : ''].filter(Boolean).join(', '))));
  }

  function highlights(screen: HighlightsScreen) {
    const tiles = screen.items.map((item) => ({ place: item.at, activity: item.title, photo: Boolean(item.photo), alt: item.title, name: item.title }));
    return [el('div', 'hp-board__head', el('h1', 'hp-story__title', 'The highlights'), screen.more ? el('p', 'hp-story__quiet', `and ${screen.more} more`) : null),
      collage(tiles, 'hp-highlights')];
  }

  /** Everything there is to see at a stop, filling the screen (SHOW-24). */
  function board(screen: StopScreen) {
    const pictures = picturesOf(story, screen);
    if (!pictures.length) return null;
    const more = pictures.length - IN_A_COLLAGE;
    const tiles = pictures.slice(0, IN_A_COLLAGE).map((p) => ({ place: p.place, activity: p.activity, photo: true, alt: p.activity ?? screen.place, name: p.activity, highlight: p.highlight }));
    return from(1, el('div', 'hp-board',
      el('div', 'hp-board__head',
        el('h2', 'hp-story__title', screen.place, code(screen.place)),
        el('p', 'hp-story__lead', [nights(screen.nights), screen.arrive && screen.depart ? span(screen.arrive, screen.depart) : ''].filter(Boolean).join(', ')),
        more > 0 ? el('p', 'hp-story__quiet', `and ${more} more`) : null),
      collage(tiles)));
  }

  /** Draws the screen's words, and gives back what draws its picture once they have their size. */
  function content(screen: Screen, box: HTMLElement): ((animate: boolean) => void) | undefined {
    const add = (...children: Child[]) => children.forEach((c) => c && box.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
    if (screen.screen === 'cover') {
      cover(screen, box);
    } else if (screen.screen === 'route') {
      const visual = el('div', 'hp-story__visual');
      visual.style.flex = '1';
      add(el('h1', 'hp-story__title', 'The route'), visual);
      return (animate) => {
        const total = routeMap(visual, animate);
        if (animate) lasts = total;
      };
    } else if (screen.screen === 'stop') {
      const visual = el('div', 'hp-story__visual');
      const list = el('ul', 'hp-story__list', ...screen.segments.map((s) => el('li', '', icon(MODE_ICONS[s.mode]), `${MODE_NAMES[s.mode]} from ${s.from} to ${s.to}`)));
      const activities = screen.activities;
      const free = screen.free_days ?? 0;
      const words = el('div', 'hp-story__words',
        el('p', 'hp-story__quiet', `Stop ${screen.number} of ${story.stops.length}`),
        el('h1', 'hp-story__title', screen.place, code(screen.place)),
        el('p', 'hp-story__lead', [nights(screen.nights), screen.arrive && screen.depart ? span(screen.arrive, screen.depart) : ''].filter(Boolean).join(', ')),
        list,
        screen.segments.length > 0 && el('p', 'hp-story__quiet', screen.travel_minutes === null ? 'Travel time unknown' : `${duration(screen.travel_minutes, screen.estimated)} getting there`),
        activities && el('p', 'hp-story__lead', free > 0 ? `To do, with ${days(free)} free` : free < 0 ? `To do, ${days(-free)} more than there is` : 'To do'),
        activities && el('ul', 'hp-story__list', ...activities.map((a) =>
          el('li', a.highlight ? 'is-highlight' : '', a.highlight && icon('star-filled'), a.days ? `${a.name} (${days(a.days)})` : a.name))));
      add(el('div', 'hp-story__split', words, visual));
      // The collage goes over all of it, so it is the story's own child and not the screen's.
      const all = board(screen);
      if (all) root.appendChild(all);
      return (animate) => {
        visual.textContent = '';
        const legs = stopMap(visual, screen);
        if (!animate || !legs.length) return;
        // How you get here draws once the screen is in view.
        trace(legs, (_, i) => ({ start: ENTERING_MS + (i * MOVING_MS) / legs.length, length: MOVING_MS / legs.length }));
        lasts = ARRIVING_MS;
      };
    } else if (screen.screen === 'highlight') {
      highlight(screen, box);
    } else if (screen.screen === 'highlights') {
      box.className += ' hp-bleed';
      add(...highlights(screen));
    } else if (screen.screen === 'comparison') {
      add(...comparison(screen));
    } else if (screen.screen === 'numbers') {
      box.className += ' hp-story__screen--centred';
      add(...numbers(screen));
    } else {
      box.className += ' hp-story__screen--centred';
      add(el('h1', 'hp-story__title', 'What do you think?'),
        screen.feedback && el('ul', 'hp-story__list', ...screen.feedback.map((f) =>
          el('li', '', `${f.traveller} on ${f.about}: ${[f.reaction && REACTIONS[f.reaction], f.note].filter(Boolean).join('. ')}`))));
    }
  }

  /**
   * Cuts the longest entry of a list or table short, again and again, while the screen is too full.
   * No entry is cut to under `least` characters.
   */
  function cutLongest(over: () => boolean, least: number) {
    // The writing of an entry, past any icon.
    const words = (entry: Node): Node => (entry.lastChild ? words(entry.lastChild) : entry);
    const longest = () => (Array.prototype.slice.call(root.querySelectorAll('.hp-story__list li, .hp-story__table td')) as Node[])
      .map(words).sort((a, b) => b.textContent!.length - a.textContent!.length)[0];
    for (let node = longest(); over() && node && node.textContent!.length > least; node = longest()) {
      node.textContent = `${node.textContent!.slice(0, Math.floor(node.textContent!.length * 0.85)).trim()}\u2026`;
    }
  }

  /**
   * Fits the screen without scrolling (SHOW-6): the text gets smaller, but never too small to read
   * from across the room, and then there is less of it (SHOW-18).
   */
  function fitScreen() {
    root.style.fontSize = '';
    const size = parseFloat(getComputedStyle(root).fontSize);
    const least = Math.min(size, smallest());
    const all = (selector: string) => Array.prototype.slice.call(root.querySelectorAll(selector)) as HTMLElement[];
    const over = () => all('.hp-story__screen, .hp-story__words').some((p) => p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1);
    for (let now = size * 0.94; over() && now > least; now -= size * 0.06) root.style.fontSize = `${Math.max(now, least)}px`;

    // Then long notes and reasons are cut short, and after them the ends of lists go, the last list
    // first, with the screen saying how many are not shown.
    cutLongest(over, 120);
    const leaveOut = (items: HTMLElement[], note: HTMLElement, what: (left: number) => string) => {
      let left = 0;
      while (over() && items.length > 1) {
        const item = items.pop()!;
        item.parentNode!.removeChild(item);
        left += 1;
        note.textContent = `and ${left} more${what(left)}`;
        const list = items[0].closest('ul, table') as HTMLElement;
        if (!note.parentNode) list.parentNode!.insertBefore(note, list.nextSibling);
      }
    };
    for (const list of all('.hp-story__list').reverse()) leaveOut(all('li').filter((li) => li.parentNode === list), el('p', 'hp-story__quiet'), () => '');
    leaveOut(all('tr.is-place'), el('p', 'hp-story__quiet'), (left) => (left === 1 ? ' place that differs' : ' places that differ'));
    cutLongest(over, 40);
  }

  /** Shows what belongs to the steps taken so far, bringing in the last one if `moving`. */
  function showStep(moving: boolean) {
    within(root, '[data-step]').forEach((part) => {
      const at = Number(part.getAttribute('data-step'));
      part.classList.toggle('is-waiting', at > step);
      part.classList.toggle('is-new', moving && at === step);
    });
  }

  /** Draws lines along their length, each when it is due, by uncovering it with a line of its own. */
  function trace(groups: Element[], due: (group: Element, i: number) => { start: number; length: number }) {
    groups.forEach((group, i) => {
      const line = group.querySelector('.hp-line') as SVGPathElement | null;
      const length = line ? Math.ceil(line.getTotalLength()) : 0;
      if (!line || !length) return;
      traces += 1;
      const id = `hp-trace-${traces}`;
      const map = line.ownerSVGElement!.viewBox.baseVal;
      const mask = svg('mask', { id, class: 'hp-story__mask', maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: map.width, height: map.height });
      const pen = svg('path', { d: line.getAttribute('d')!, class: 'hp-story__pen' }) as SVGPathElement;
      const when = due(group, i);
      pen.style.strokeDasharray = `${length}`;
      pen.style.strokeDashoffset = `${length}`;
      pen.style.animationDuration = `${when.length}ms`;
      pen.style.animationDelay = `${when.start}ms`;
      mask.appendChild(pen);
      group.parentNode!.insertBefore(mask, group);
      group.setAttribute('mask', `url(#${id})`);
    });
  }

  /** Ends any movement: everything is as it will stay. */
  function settle() {
    window.clearTimeout(settling);
    window.clearTimeout(leaving);
    cameras.forEach((movement) => movement.cancel());
    cameras = [];
    root.classList.remove('is-moving', 'is-coming', 'is-over');
    if (before) {
      container.removeChild(before);
      before = undefined;
    }
    within(root, '.is-new').forEach((part) => part.classList.remove('is-new'));
    within(root, '.is-entering').forEach((part) => part.classList.remove('is-entering'));
    within(root, 'g[mask]').forEach((group) => group.removeAttribute('mask'));
    within(root, 'mask').forEach((mask) => mask.parentNode!.removeChild(mask));
  }

  function moving() {
    root.classList.add('is-moving');
    if (options.held) return;
    settling = window.setTimeout(settle, lasts);
    // A long drawing does not keep the screen before under it.
    if (before && lasts > MOVING_MS) {
      leaving = window.setTimeout(() => {
        if (before) container.removeChild(before);
        before = undefined;
        root.classList.remove('is-over');
      }, MOVING_MS);
    }
  }

  /** Starts the movement once the new screen's photos are there, or it has waited long enough. */
  function bringIn() {
    const mine = draws;
    const images = within(root, 'img[data-place]') as HTMLImageElement[];
    const loaded = Promise.all(images.map((image) => image.decode().catch(() => {})));
    const late = new Promise((done) => window.setTimeout(done, PHOTOS_WAIT_MS));
    void Promise.race([loaded, late]).then(() => {
      // A press, or another screen, has already ended the wait.
      if (mine !== draws || !root.classList.contains('is-coming')) return;
      root.classList.remove('is-coming');
      root.classList.add('is-over');
      moving();
      startClip();
    });
  }

  function draw(entering = false, onwards = true) {
    settle();
    endClip();
    clipDue = entering && onwards && !options.reducedMotion && !options.held;
    draws += 1;
    lasts = MOVING_MS;
    // Going back, a screen is shown as it ended.
    const animate = entering && onwards && !options.reducedMotion;
    // A page drawn live keeps the screen before in view while the new one gets ready (SHOW-19).
    const waits = entering && !options.reducedMotion && !options.held && root.firstChild !== null;
    if (waits) {
      before = root;
      before.classList.add('is-before');
      before.setAttribute('aria-hidden', 'true');
      root = el('div', 'hp-story is-coming');
      dress();
      container.insertBefore(root, before);
    } else root.textContent = '';
    const box = el('div', 'hp-story__screen');
    box.setAttribute('data-screen', screens[current].screen);
    root.appendChild(box);
    const progress = el('ol', 'hp-progress', ...screens.map((_, i) => el('li', i < current ? 'is-done' : i === current ? 'is-current' : '')));
    progress.setAttribute('aria-label', `Screen ${current + 1} of ${screens.length}`);
    root.appendChild(progress);
    const picture = content(screens[current], box);
    // What a later step brings is laid out from the start, so that nothing jumps when it comes.
    fitScreen();
    // The map is drawn once the words have their final size, so it knows the room it has.
    picture?.(animate);
    loadPhotos();
    showStep(false);
    if (entering && !options.reducedMotion) {
      box.classList.add('is-entering');
      within(root, '.hp-board').forEach((part) => part.classList.add('is-entering'));
      if (waits) {
        root.classList.add('is-moving');
        bringIn();
      } else {
        moving();
        startClip();
      }
    }
    options.onChange?.(position());
  }

  /** Another step of the screen that is up. */
  function toStep(to: number) {
    settle();
    const forward = to === step + 1 && !options.reducedMotion;
    step = to;
    showStep(forward);
    if (forward) {
      lasts = MOVING_MS;
      moving();
    }
    options.onChange?.(position());
  }

  /** Puts a screen at a step, moving there if it is the one that follows. */
  function show(screen: number, at: number) {
    const another = screen !== current;
    const onwards = screen > current;
    current = screen;
    const to = Math.max(0, Math.min(at, stepsHere()));
    if (!another) return toStep(to);
    step = to;
    draw(true, onwards);
  }

  function move(by: 1 | -1) {
    const to = moved(story, { screen: current, step }, by);
    if (to) show(to.screen, to.step);
  }

  const resized = () => draw();
  window.addEventListener('resize', resized);
  draw(true);

  return {
    next() {
      // A press during a movement or a clip ends it and goes no further (SHOW-19, CLIP-4).
      if (root.classList.contains('is-moving') || playing) {
        settle();
        return endClip();
      }
      move(1);
    },
    finish() {
      settle();
      endClip();
    },
    back() {
      move(-1);
    },
    /** Draws the route again from its start (SHOW-3). */
    replay() {
      if (screens[current].screen === 'route') draw(true);
    },
    position,
    /** Shows a given screen, as the TV does when the remote says so (SHOW-12). */
    goTo(screen: number, at: number) {
      show(Math.max(0, Math.min(screen, screens.length - 1)), at);
    },
    /** Takes newer data for the same screens, such as after feedback was given. */
    update(next: Story) {
      screens = next.screens;
      const redressed = next.theme.look !== theme.look || next.theme.colours !== theme.colours;
      theme = next.theme;
      dress();
      if (redressed || screens[current].screen === 'wrap_up') draw();
    },
    destroy() {
      settle();
      endClip();
      window.removeEventListener('resize', resized);
      container.removeChild(root);
    },
  };
}
export type Presentation = ReturnType<typeof createPresentation>;
