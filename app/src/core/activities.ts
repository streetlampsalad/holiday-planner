// Whether the nights are enough (specs/0008).
import type { Activity, Stop } from './types.ts';

export interface ListedActivity extends Activity {
  /** 1-based position in the order added, which is how actions address it. */
  position: number;
  date?: string;
  fits: boolean;
}
export interface StopActivities {
  planned: number;
  free: number;
  estimated: boolean;
  full_days: number[];
  list: ListedActivity[];
}

const lastDay = (a: Activity) => (a.day ?? 1) + Math.max(Math.ceil(a.days), 1) - 1;

/** A stay of N nights has days 1 to N + 1; day 1 is arrival. */
export const dayInStay = (day: number, nights: number) => day >= 1 && day <= nights + 1;

export function stopActivities(stop: Stop, arrive?: string, addDays?: (d: string, n: number) => string): StopActivities | null {
  const items = stop.activities ?? [];
  if (items.length === 0) return null;
  const planned = items.reduce((n, a) => n + a.days, 0);
  const load = new Map<number, number>();
  for (const item of items) {
    let left = item.days;
    for (let day = item.day; day && left > 0; day += 1, left -= 1) load.set(day, (load.get(day) ?? 0) + Math.min(1, left));
  }
  const list = items.map((a, i): ListedActivity => ({
    ...a,
    day: a.day ?? null,
    position: i + 1,
    fits: !a.day || lastDay(a) <= stop.nights + 1,
    date: a.day && arrive && addDays ? addDays(arrive, a.day - 1) : undefined,
  }));
  list.sort((a, b) => Number(!a.day) - Number(!b.day) || (a.day ?? 0) - (b.day ?? 0));
  return {
    planned,
    free: stop.nights - planned,
    estimated: items.some((a) => a.provenance?.days?.basis === 'estimate'),
    full_days: [...load].filter(([, used]) => used > 1).map(([day]) => day).sort((a, b) => a - b),
    list,
  };
}

export const stopsOver = (stops: Stop[]) => stops.filter((s) => (stopActivities(s)?.free ?? 0) < 0).length;

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** The words beside the day meter; they always say what the blocks show (LIST-2). */
export function dayWords(nights: number, a: Pick<StopActivities, 'planned' | 'free' | 'estimated'>): string {
  const mark = a.estimated ? '~' : '';
  const planned = `${mark}${a.planned} of ${days(nights)} planned`;
  if (a.free < 0) return `${planned}, ${mark}${days(-a.free)} over`;
  if (a.free === 0) return `${planned}, full`;
  return `${planned}, ${mark}${days(a.free)} free`;
}
