// Draws a presentation from its story data (specs/0009). Plain DOM with no framework, so the same
// code can draw on a TV's old browser: no newer methods such as replaceChildren or flatMap.
import { REACTIONS } from '../core/feedback.ts';
import type { PointProps } from '../core/mapdata.ts';
import type { ComparisonScreen, Figures, NumbersScreen, Screen, StopScreen, Story } from '../server/story.ts';
import { duration, MODE_ICONS, MODE_NAMES, money, nights, plural } from '../web/format.ts';
import { boundsOf, drawMap, type Box, type Outline } from './map.ts';
import { legsOf, moved } from './steps.ts';

export interface PresentationOptions {
  outline: Outline;
  reducedMotion: boolean;
  photoUrl(place: string): string;
  onChange?(position: Position): void;
}
export interface Position {
  screen: number;
  screens: number;
  kind: Screen['screen'];
  /** Legs drawn so far on the route screen, out of `steps`. */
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
/** No writing on a presentation is under this share of the screen's shorter side (SHOW-18). */
const SMALLEST = 0.028;
const smallest = () => SMALLEST * Math.min(window.innerWidth, window.innerHeight);
const stat = (value: string, label: string) => el('div', 'hp-story__stat', el('strong', '', value), el('span', '', label));

export function createPresentation(container: HTMLElement, story: Story, options: PresentationOptions) {
  let screens: Screen[] = story.screens;
  const legs = legsOf(story);
  let current = 0;
  let step = options.reducedMotion ? legs : 0;
  let timer: number | undefined;
  const root = el('div', 'hp-story');
  container.appendChild(root);

  const stepsHere = () => (screens[current].screen === 'route' ? legs : 0);
  const position = (): Position => {
    const here = screens[current];
    return {
      screen: current,
      screens: screens.length,
      kind: here.screen,
      step: stepsHere() ? step : 0,
      steps: stepsHere(),
    };
  };

  const points = story.map.features.filter((f) => f.geometry.type === 'Point');
  const lines = story.map.features.filter((f) => f.geometry.type === 'LineString');
  const at = (feature: (typeof points)[number]) => feature.geometry.coordinates as [number, number];

  /** The width of a map 600 high in the shape of the box it goes in. */
  const widthOf = (box: HTMLElement) => Math.round((600 * (box.clientWidth || 16)) / (box.clientHeight || 9));
  /** The writing on a map in that box, big enough once the map is at the box's size. */
  const textOf = (box: HTMLElement) => Math.max(20, Math.ceil((600 * smallest()) / (box.clientHeight || 600)));

  function routeMap(box: HTMLElement) {
    const all = boundsOf(([] as [number, number][]).concat(...story.map.features.map((f) => (f.geometry.type === 'Point' ? [at(f)] : (f.geometry.coordinates as [number, number][])))));
    const stops = boundsOf(points.filter((f) => (f.properties as PointProps).kind !== 'home').map(at));
    // Home is often far from everywhere else: then the stops fill the map, and a corner shows it all.
    const far = stops[0] !== Infinity && all[2] - all[0] > 2.5 * Math.max(stops[2] - stops[0], 6);
    const drawn = (number: number) => (number <= step ? ('mode' as const) : null);
    box.textContent = '';
    box.appendChild(drawMap({ data: story.map, outline: options.outline, width: widthOf(box), box: far ? stops : all, leg: drawn, text: textOf(box) }));
    if (!far) return;
    const inset = el('div', 'hp-story__inset');
    box.appendChild(inset);
    inset.appendChild(drawMap({ data: story.map, outline: options.outline, width: widthOf(inset), box: all, leg: drawn, labels: false }));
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
    box.appendChild(drawMap({
      data: story.map, outline: options.outline, width: widthOf(box), box: near, text: textOf(box),
      leg: (number) => (mine(number) && lines.length ? 'mode' : 'faint'),
    }));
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

  function content(screen: Screen, box: HTMLElement): (() => void) | undefined {
    const add = (...children: Child[]) => children.forEach((c) => c && box.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
    if (screen.screen === 'cover') {
      box.className += ' hp-story__screen--centred';
      add(el('h1', 'hp-story__title', screen.name),
        screen.start && screen.home_arrive ? el('p', 'hp-story__lead', span(screen.start, screen.home_arrive, true)) : null,
        el('div', 'hp-story__stats', stat(String(screen.nights_away), 'nights away'), stat(String(screen.places), screen.places === 1 ? 'place' : 'places')));
    } else if (screen.screen === 'route') {
      const visual = el('div', 'hp-story__visual');
      visual.style.flex = '1';
      add(el('h1', 'hp-story__title', 'The route'), visual);
      return () => routeMap(visual);
    } else if (screen.screen === 'stop') {
      const visual = el('div', 'hp-story__visual');
      const list = el('ul', 'hp-story__list', ...screen.segments.map((s) => el('li', '', icon(MODE_ICONS[s.mode]), `${MODE_NAMES[s.mode]} from ${s.from} to ${s.to}`)));
      const activities = screen.activities;
      const free = screen.free_days ?? 0;
      const words = el('div', 'hp-story__words',
        el('p', 'hp-story__quiet', `Stop ${screen.number} of ${story.stops.length}`),
        el('h1', 'hp-story__title', screen.place),
        el('p', 'hp-story__lead', [nights(screen.nights), screen.arrive && screen.depart ? span(screen.arrive, screen.depart) : ''].filter(Boolean).join(', ')),
        list,
        screen.segments.length > 0 && el('p', 'hp-story__quiet', screen.travel_minutes === null ? 'Travel time unknown' : `${duration(screen.travel_minutes, screen.estimated)} getting there`),
        activities && el('p', 'hp-story__lead', free > 0 ? `To do, with ${days(free)} free` : free < 0 ? `To do, ${days(-free)} more than there is` : 'To do'),
        activities && el('ul', 'hp-story__list', ...activities.map((a) => el('li', '', a.days ? `${a.name} (${days(a.days)})` : a.name))));
      add(el('div', 'hp-story__split', words, visual));
      const here = story.stops[screen.number - 1];
      return () => {
        visual.textContent = '';
        if (!here.photo) return stopMap(visual, screen);
        const image = el('img') as HTMLImageElement;
        image.alt = screen.place;
        image.src = options.photoUrl(here.place);
        visual.appendChild(el('figure', 'hp-photo', image, here.photo.credit ? el('figcaption', '', here.photo.credit) : null));
      };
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

  function draw() {
    root.textContent = '';
    const box = el('div', 'hp-story__screen');
    box.setAttribute('data-screen', screens[current].screen);
    root.appendChild(box);
    const progress = el('ol', 'hp-progress', ...screens.map((_, i) => el('li', i < current ? 'is-done' : i === current ? 'is-current' : '')));
    progress.setAttribute('aria-label', `Screen ${current + 1} of ${screens.length}`);
    root.appendChild(progress);
    const picture = content(screens[current], box);
    fitScreen();
    // The map is drawn once the words have their final size, so it knows the room it has.
    picture?.();
    options.onChange?.(position());
  }

  function stopPlaying() {
    window.clearInterval(timer);
    timer = undefined;
  }

  function move(by: 1 | -1) {
    const to = moved(story, { screen: current, step }, by, options.reducedMotion);
    if (!to) return;
    current = to.screen;
    step = to.step;
    draw();
  }

  const resized = () => draw();
  window.addEventListener('resize', resized);
  draw();

  return {
    next() {
      stopPlaying();
      move(1);
    },
    back() {
      stopPlaying();
      move(-1);
    },
    /** Draws the rest of the route one leg at a time (SHOW-3). */
    play() {
      stopPlaying();
      if (!stepsHere()) return;
      if (step >= legs) step = 0;
      draw();
      timer = window.setInterval(() => {
        step += 1;
        draw();
        if (step >= legs) stopPlaying();
      }, 1200);
    },
    position,
    /** Shows a given screen, as the TV does when the remote says so (SHOW-12). */
    goTo(screen: number, at: number) {
      stopPlaying();
      current = Math.max(0, Math.min(screen, screens.length - 1));
      step = options.reducedMotion ? legs : Math.min(at, legs);
      draw();
    },
    /** Takes newer data for the same screens, such as after feedback was given. */
    update(next: Story) {
      screens = next.screens;
      if (screens[current].screen === 'wrap_up') draw();
    },
    destroy() {
      stopPlaying();
      window.removeEventListener('resize', resized);
      container.removeChild(root);
    },
  };
}
export type Presentation = ReturnType<typeof createPresentation>;
