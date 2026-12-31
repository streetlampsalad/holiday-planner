import type { PlanView } from '../../server/views.ts';
import { duration, fullDay, hours, money, nights, plural, travelShare } from '../format.ts';
import { Badge } from './ui.tsx';

/** The whole trip as travelling, awake in places and asleep. The words carry it; the bar repeats them (TIME-6). */
function TimeBar({ time }: { time: PlanView['summary']['time'] }) {
  if (time.awake_minutes === null) return null;
  const parts = [['travel', time.travel_minutes], ['awake', time.awake_minutes], ['asleep', time.asleep_minutes]] as const;
  const about = time.approximate ? '~' : '';
  return (
    <div className="hp-time" data-testid="time-split" title={`Of ${about}${hours(time.trip_minutes)} from leaving home to getting back: ${hours(time.travel_minutes)} travelling, ${about}${hours(time.awake_minutes)} awake in places, ${hours(time.asleep_minutes)} asleep. Travelling is ${travelShare(time)} of waking time.`}>
      <span className="hp-time__bar" aria-hidden="true">
        {parts.map(([part, minutes]) => <i key={part} className={`hp-time__part hp-time__part--${part}`} style={{ flexGrow: minutes }} />)}
      </span>
      <span className="hp-time__text">{travelShare(time)} travelling · {about}{hours(time.awake_minutes)} awake in places</span>
    </div>
  );
}

/** Nights, travel time, cost and each traveller's share, with anything incomplete said (PLAN-4). */
export function Totals({ plan, currency, travellers, compact, onEstimate }: { plan: PlanView; currency: string; travellers: string[]; compact?: boolean; onEstimate?(): void }) {
  const s = plan.summary;
  const estimate = s.estimates > 0;
  const activityEstimate = plan.stops.some((stop) => stop.days?.list.some((a) => a.provenance?.price?.basis === 'estimate'));
  return (
    <section className={`hp-total${compact ? ' hp-total--compact' : ''}`} aria-label="Totals">
      <div className="hp-total__head">
        <span className="hp-total__amount" data-testid="total">{money(s.cost.total, currency, estimate)}</span>
        <span className="hp-total__facts">{nights(s.nights_away)} · <span data-testid="travel-time">{duration(s.travel_minutes, s.estimated_durations > 0)}</span> travel
          {s.cost.activities && <> · <span data-testid="activities-total">{money(s.cost.activities, currency, activityEstimate)}</span> activities</>}
        </span>
      </div>
      {plan.stops.length > 0 && <TimeBar time={s.time} />}
      {plan.rates && <p className="hp-caption" data-testid="rates">In {currency}, at exchange rates from {fullDay(plan.rates.date)}</p>}
      {plan.rate_change && (
        <p className="hp-caption" data-testid="rate-change">
          Exchange rates have made it {money(plan.rate_change.amount.replace('-', ''), currency)} {plan.rate_change.amount.startsWith('-') ? 'cheaper' : 'dearer'} since {fullDay(plan.rate_change.since)}
        </p>
      )}
      <dl className="hp-total__shares">
        {travellers.map((t, i) => <div key={t}><dt>{t}</dt><dd>{money(s.shares[i], currency, estimate)}</dd></div>)}
      </dl>
      <div className="row">
        {estimate && <Badge kind="estimate">~ {plural(s.estimates, 'estimate')}</Badge>}
        {plan.stops.length > 0 && s.missing_prices > 0 && <Badge kind="warning" icon="triangle-alert">Incomplete: {plural(s.missing_prices, 'price')} missing</Badge>}
        {onEstimate && plan.estimable > 0 && <button type="button" className="hp-button hp-button--compact" onClick={onEstimate}>Estimate what's missing</button>}
        {s.unconverted > 0 && <Badge kind="warning" icon="triangle-alert">Incomplete: {plural(s.unconverted, 'price')} not converted</Badge>}
        {plan.rates?.old && <Badge kind="warning" icon="triangle-alert">Old exchange rates</Badge>}
        {plan.stops.length > 0 && s.missing_durations > 0 && <Badge kind="warning" icon="triangle-alert">{plural(s.missing_durations, 'travel time')} missing</Badge>}
        {plan.stops_over > 0 && <Badge kind="warning" icon="triangle-alert">{plural(plan.stops_over, 'stop')} over on activities</Badge>}
        {plan.nights_over_limit !== null && (plan.nights_over_limit > 0
          ? <Badge kind="warning" icon="triangle-alert">{nights(plan.nights_over_limit)} over</Badge>
          : <Badge kind="success" icon="check">{plan.nights_over_limit === 0 ? 'At your limit' : `${nights(-plan.nights_over_limit)} under`}</Badge>)}
      </div>
    </section>
  );
}
