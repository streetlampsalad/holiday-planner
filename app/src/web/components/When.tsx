// Pieces for the when-to-go screens (specs/0011): levels told by word and shape, and reasons for and against.
import type { Counts, Factor, Level } from '../../core/when.ts';
import type { PeriodView, PointView } from '../../server/when-views.ts';
import { day, nights } from '../format.ts';
import { Icon } from './ui.tsx';

export const FACTOR_NAMES: Record<Factor, string> = { weather: 'Weather', crowds: 'Crowds', cost: 'Cost' };
const WORDS: Record<Factor, Partial<Record<Level, string>>> = {
  weather: { ideal: 'Ideal weather', fair: 'Fair weather', poor: 'Poor weather', unknown: 'Weather not known' },
  crowds: { quiet: 'Quiet', moderate: 'Moderate crowds', busy: 'Busy', unknown: 'Crowds not known' },
  cost: { low: 'Low cost', mid: 'Mid cost', high: 'High cost', unknown: 'Cost not known' },
};
const TONES: Partial<Record<Level, string>> = { ideal: 'good', quiet: 'good', low: 'good', poor: 'bad', busy: 'bad', high: 'bad', unknown: 'unknown' };
export const KIND_NAMES: Record<string, string> = {
  public_holiday: 'Public holiday', school_holiday: 'School holiday', event: 'Event', busy: 'Busy', quiet: 'Quiet', closed: 'Closed',
};
export const span = (from: string, to: string) => (from === to ? day(from) : `${day(from)} to ${day(to)}`);

/** For a narrow column, where each cell lists weather, crowds and cost in that order. */
const SHORT: Partial<Record<Level, string>> = { ideal: 'Ideal', fair: 'Fair', poor: 'Poor', quiet: 'Quiet', moderate: 'Moderate', busy: 'Busy', low: 'Low cost', mid: 'Mid cost', high: 'High cost' };

/** The levels of the nights of a stay; a level nobody typed starts with ~ (WHEN-17). */
export function Levels({ factor, counts, rough, short }: { factor: Factor; counts: Counts; rough: boolean; short?: boolean }) {
  const all = Object.entries(counts) as [Level, number][];
  // In a narrow column, nights with no level are left out where others have one.
  const found = short && all.length > 1 ? all.filter(([level]) => level !== 'unknown') : all;
  return (
    <>
      {found.map(([level, count]) => (
        <span key={level} className={`hp-level${TONES[level] ? ` hp-level--${TONES[level]}` : ''}`}>
          {rough && level !== 'unknown' ? '~' : ''}{short ? SHORT[level] ?? `${FACTOR_NAMES[factor]} ?` : WORDS[factor][level]}{!short && found.length > 1 ? `, ${nights(count)}` : ''}
        </span>
      ))}
    </>
  );
}

const GOOD: Record<Factor, Level> = { weather: 'ideal', crowds: 'quiet', cost: 'low' };
const BAD: Record<Factor, Level> = { weather: 'poor', crowds: 'busy', cost: 'high' };
/** A reason in words. Which end of its scale a level is follows from the list it is in. */
function reason(point: PointView, good: boolean) {
  if (point.entry) {
    // A wanted event says whether you are there for it or would miss it (WHEN-11).
    const lead = !point.entry.wanted ? '' : good ? 'there for ' : 'misses ';
    return `${point.name}: ${lead}${point.entry.name}, ${span(point.entry.from, point.entry.to)}`;
  }
  const words = WORDS[point.factor][(good ? GOOD : BAD)[point.factor]]!;
  return `${point.name}: ${nights(point.nights)}, ${point.rough ? '~' : ''}${words.toLowerCase()}`;
}

const LISTS = [
  { key: 'for', title: 'For', kind: 'for', icon: 'circle-check' },
  { key: 'against', title: 'Against', kind: 'against', icon: 'triangle-alert' },
  { key: 'also_on', title: 'Also on', kind: 'also', icon: 'info' },
] as const;

export function Points({ period, only }: { period: PeriodView; only?: 'for' | 'against' | 'also_on' }) {
  return (
    <div className="hp-points">
      {LISTS.filter((l) => !only || l.key === only).map((list) => (
        <ul key={list.key} className={`hp-points__list hp-points__list--${list.kind}`} aria-label={list.title}>
          {!only && <li className="hp-points__title">{list.title}</li>}
          {period[list.key].map((point, i) => (
            <li key={i} className="hp-points__item"><Icon name={list.icon} />{reason(point, list.key === 'for')}</li>
          ))}
          {!period[list.key].length && <li className="hp-muted">Nothing</li>}
        </ul>
      ))}
    </div>
  );
}
