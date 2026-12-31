// Draws a presentation from its story data (specs/0009). Plain DOM with no framework, so the same
// code can draw on a TV's old browser: no newer methods such as replaceChildren or flatMap.
import { REACTIONS } from '../core/feedback.ts';
import type { PointProps } from '../core/mapdata.ts';
import type { ComparisonScreen, Figures, NumbersScreen, Screen, StopScreen, Story } from '../server/story.ts';
import { duration, MODE_ICONS, MODE_NAMES, money, nights, plural } from '../web/format.ts';
import { boundsOf, drawMap, type Box, type Outline } from './map.ts';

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
  /** The place a stop screen is about. */
  place?: string;
  /** That place's name. */
  title?: string;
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
const stat = (value: string, label: string) => el('div', 'hp-story__stat', el('strong', '', value), el('span', '', label));

export function createPresentation(container: HTMLElement, story: Story, options: PresentationOptions) {
  let screens: Screen[] = story.screens;
  const legs = story.map.features.length ? (screens[1] as { legs: unknown[] }).legs.length : 0;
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
      place: here.screen === 'stop' ? story.stops[here.number - 1].place : undefined,
      title: here.screen === 'stop' ? here.place : undefined,
      step: stepsHere() ? step : 0,
      steps: stepsHere(),
    };
  };

  const points = story.map.features.filter((f) => f.geometry.type === 'Point');
  const lines = story.map.features.filter((f) => f.geometry.type === 'LineString');
  const at = (feature: (typeof points)[number]) => feature.geometry.coordinates as [number, number];

  /** The width of a map 600 high in the shape of the box it goes in. */
  const widthOf = (box: HTMLElement) => Math.round((600 * (box.clientWidth || 16)) / (box.clientHeight || 9));

  function routeMap(box: HTMLElement) {
    const all = boundsOf(([] as [number, number][]).concat(...story.map.features.map((f) => (f.geometry.type === 'Point' ? [at(f)] : (f.geometry.coordinates as [number, number][])))));
    const stops = boundsOf(points.filter((f) => (f.properties as PointProps).kind !== 'home').map(at));
    // Home is often far from everywhere else: then the stops fill the map, and a corner shows it all.
    const far = stops[0] !== Infinity && all[2] - all[0] > 2.5 * Math.max(stops[2] - stops[0], 6);
    const drawn = (number: number) => (number <= step ? ('mode' as const) : null);
    box.textContent = '';
    box.appendChild(drawMap({ data: story.map, outline: options.outline, width: widthOf(box), box: far ? stops : all, leg: drawn }));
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
      data: story.map, outline: options.outline, width: widthOf(box), box: near,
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
    const stats = el('div', 'hp-story__stats', ...figures(screen, screen.estimates, screen.estimated_durations));
    return [el('h1', 'hp-story__title', 'In numbers'), stats, notes ? el('p', 'hp-story__quiet', notes) : null];
  }

  function comparison(screen: ComparisonScreen) {
    const row = (label: string, cells: (string | Node)[], changed = false) =>
      el('tr', changed ? 'is-changed' : '', el('th', '', label), ...cells.map((c) => el('td', '', c)));
    const differ = (values: unknown[]) => values.some((v) => JSON.stringify(v) !== JSON.stringify(values[0]));
    const table = el('table', 'hp-story__table',
      el('tbody', '',
        row('', screen.columns.map((c) => el('strong', '', `${c.name}, ${c.title.replace(/^Option \w+, /, '')}`))),
        screen.columns.some((c) => c.reason) && row('Why', screen.columns.map((c) => c.reason ?? '')),
        row('Nights away', screen.columns.map((c) => String(c.nights_away)), differ(screen.columns.map((c) => c.nights_away))),
        row('Travelling', screen.columns.map((c) => `${duration(c.travel_minutes)}${c.missing_durations ? ' (incomplete)' : ''}`), differ(screen.columns.map((c) => c.travel_minutes))),
        screen.columns[0].total !== undefined && row('Total', screen.columns.map((c) => `${money(c.total!, story.currency)}${c.missing_prices || c.unconverted ? ' (incomplete)' : ''}`), differ(screen.columns.map((c) => c.total))),
        ...screen.places.filter((p) => p.differs.nights || p.differs.travel).map((p) =>
          row(p.place, p.cells.map((cell) => (cell.nights === null ? 'not visited' : [nights(cell.nights), ...cell.arrive.map((leg) => `${leg.modes.map((m) => MODE_NAMES[m].toLowerCase()).join(' then ') || 'travel'} from ${leg.from}`)].join(', '))), true)),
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

  /** Makes the text smaller until the screen holds all of it, without scrolling (SHOW-6). */
  function shrink() {
    root.style.fontSize = '';
    const size = parseFloat(getComputedStyle(root).fontSize);
    const parts = () => Array.prototype.slice.call(root.querySelectorAll('.hp-story__screen, .hp-story__words')) as HTMLElement[];
    const over = () => parts().some((p) => p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1);
    for (let scale = 0.94; over() && scale > 0.3; scale -= 0.06) root.style.fontSize = `${size * scale}px`;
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
    shrink();
    // The map is drawn once the words have their final size, so it knows the room it has.
    picture?.();
    options.onChange?.(position());
  }

  function stopPlaying() {
    window.clearInterval(timer);
    timer = undefined;
  }

  function move(by: 1 | -1) {
    const steps = stepsHere();
    if (steps && !options.reducedMotion && (by === 1 ? step < steps : step > 0)) step += by;
    else {
      const to = current + by;
      if (to < 0 || to >= screens.length) return;
      current = to;
      // Going forward the route starts empty; coming back to it, it is complete.
      step = options.reducedMotion || by === -1 ? legs : 0;
    }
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
