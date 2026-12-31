// Current exchange rates (specs/0013, FX-3 and FX-4). The request says nothing about any trip.
import { z } from 'zod';
import type { RateTable } from '../core/money.ts';
import { isoDate } from './schemas.ts';
import type { Store } from './store.ts';

export const RATES_URL = 'https://api.frankfurter.dev/v2/rates?base=AUD';
const REFRESH_AFTER = 6 * 3_600_000;
const RETRY_AFTER = 10 * 60_000;

const answer = z.array(z.object({ date: isoDate, base: z.string().regex(/^[A-Z]{3}$/), quote: z.string(), rate: z.number().positive() })).min(1);

/** Checks the source's answer. Anything unexpected refuses all of it, so good rates are not replaced by bad. */
export function readRates(body: unknown, now: Date): RateTable {
  const rows = answer.parse(body);
  const { base } = rows[0];
  if (rows.some((r) => r.base !== base)) throw new Error('The rates have more than one base');
  const units = Object.fromEntries(rows.filter((r) => r.quote !== base && /^[A-Z]{3}$/.test(r.quote)).map((r) => [r.quote, { rate: r.rate, date: r.date }]));
  if (!Object.keys(units).length) throw new Error('There are no rates');
  return { base, units, fetched_at: now.toISOString() };
}

export type RateSource = () => Promise<unknown>;
export const ratesFrom = (url: string): RateSource => async () => {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`The rates answered ${res.status}`);
  return res.json();
};

export interface RateKeeper {
  /** Asks the source when it is due. Never throws, and nothing waits for it. */
  refresh(force?: boolean): Promise<void>;
}

export function keepRates(store: Store, source: RateSource | null, changed: () => void, clock = () => new Date()): RateKeeper {
  let tried = -Infinity;
  let asking: Promise<void> | null = null;
  const ask = async () => {
    try {
      const body = await source!();
      const table = readRates(body, clock());
      const before = store.rates();
      store.putRates(table);
      if (JSON.stringify(before?.units) !== JSON.stringify(table.units)) changed();
    } catch (error) {
      console.warn(`Exchange rates were not updated, so the last ones stay in use: ${(error as Error).message.split('\n')[0]}`);
    }
  };
  return {
    refresh(force = false) {
      if (!source) return Promise.resolve();
      if (asking) return asking;
      const now = clock().getTime();
      const last = store.rates()?.fetched_at;
      if (!force && (now - tried < RETRY_AFTER || (last && now - Date.parse(last) < REFRESH_AFTER))) return Promise.resolve();
      tried = now;
      asking = ask().finally(() => { asking = null; });
      return asking;
    },
  };
}
