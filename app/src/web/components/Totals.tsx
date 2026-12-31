import type { PlanView } from '../../server/views.ts';
import { duration, money, nights, plural } from '../format.ts';
import { Badge } from './ui.tsx';

/** Nights, travel time, cost and each traveller's share, with anything incomplete said (PLAN-4). */
export function Totals({ plan, currency, travellers }: { plan: PlanView; currency: string; travellers: string[] }) {
  const s = plan.summary;
  const estimate = s.estimates > 0;
  return (
    <section className="hp-total" aria-label="Totals">
      <span className="hp-total__amount" data-testid="total">{money(s.cost.total, currency, estimate)}</span>
      <dl className="hp-total__split">
        {travellers.map((t, i) => [<dt key={`t${i}`}>{t}</dt>, <dd key={`d${i}`}>{money(s.shares[i], currency, estimate)}</dd>])}
        <dt>Nights away</dt><dd>{nights(s.nights_away)}</dd>
        <dt>Travel time</dt><dd data-testid="travel-time">{duration(s.travel_minutes, s.estimated_durations > 0)}</dd>
      </dl>
      <div className="row">
        {estimate && <Badge kind="estimate">~ {plural(s.estimates, 'estimate')}</Badge>}
        {s.missing_prices > 0 && <Badge kind="warning" icon="triangle-alert">Incomplete: {plural(s.missing_prices, 'price')} missing</Badge>}
        {s.missing_durations > 0 && <Badge kind="warning" icon="triangle-alert">{plural(s.missing_durations, 'travel time')} missing</Badge>}
        {plan.stops_over > 0 && <Badge kind="warning" icon="triangle-alert">{plural(plan.stops_over, 'stop')} over on activities</Badge>}
        {plan.nights_over_limit !== null && (plan.nights_over_limit > 0
          ? <Badge kind="warning" icon="triangle-alert">{nights(plan.nights_over_limit)} over</Badge>
          : <Badge kind="success" icon="check">{plan.nights_over_limit === 0 ? 'At your limit' : `${nights(-plan.nights_over_limit)} under`}</Badge>)}
      </div>
    </section>
  );
}
