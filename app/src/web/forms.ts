// The dialogs behind the plan grid: what each asks, and which action it sends.
import type { PlanView, TripView } from '../server/views.ts';
import { act } from './api.ts';
import { numberOf, type Field, type FormSpec, type Value, type Values } from './components/Form.tsx';
import type { PlaceValue } from './components/PlaceSearch.tsx';
import { MODE_NAMES, nights } from './format.ts';

export type Edit = (action: string, input: object | ((plan: PlanView) => object)) => Promise<unknown>;
type Stop = PlanView['stops'][number];
type Leg = PlanView['legs'][number];
type Option = Leg['shortlist'][number];
type Activity = NonNullable<Stop['days']>['list'][number];

const splitField = (trip: TripView, value?: number[]): Field => ({
  key: 'split', label: `Split, ${trip.travellers.join(' / ')} (empty for the trip's split)`, value: value?.join('/') ?? '',
});
export function splitOf(value: Value): number[] | null {
  const text = String(value).trim();
  return text ? text.split('/').map((p) => numberOf(p, 'The split') ?? 0) : null;
}
const modeOptions = Object.entries(MODE_NAMES).map(([value, label]) => ({ value, label }));
const only = (changed: Set<string>, entries: [string, string, () => unknown][]) =>
  Object.fromEntries(entries.filter(([field]) => changed.has(field)).map(([, key, value]) => [key, value()]));

export function transportForm(trip: TripView, ends: { from: string; to: string; from_name: string; to_name: string }, option: Option | null, done: (id: string) => Promise<unknown>): FormSpec {
  const first = option?.segments[0];
  const second = option && option.segments.length > 1 ? option.segments[1] : undefined;
  const extraWas = option?.extra_minutes;
  const minutes = option?.duration_minutes == null ? null : option.duration_minutes - (extraWas ?? 0);
  // Two hours of airport time to start from, for a new way that includes a flight (TIME-4).
  const airport = (v: Values) => (v.mode === 'flight' || (v.via && v.mode2 === 'flight') ? '2' : '');
  return {
    title: `${option ? 'Change' : 'Add'} a way from ${ends.from_name} to ${ends.to_name}`,
    message: 'Give hours really spent, not the difference between local clock times.',
    submit: option ? 'Save' : 'Add',
    places: trip.places,
    fields: [
      { key: 'mode', label: 'Travel by', type: 'select', options: modeOptions, value: first?.mode ?? 'train' },
      { key: 'via', label: 'Changing at (only if it takes two)', type: 'place', value: second ? first!.to : null },
      { key: 'mode2', label: 'Then travel by', type: 'select', options: modeOptions, value: second?.mode ?? 'flight', when: (v) => Boolean(v.via) },
      { key: 'hours', label: 'On board, hours', type: 'number', value: minutes == null ? '' : String(Math.floor(minutes / 60)) },
      { key: 'minutes', label: 'and minutes', type: 'number', value: minutes == null ? '' : String(minutes % 60) },
      { key: 'extra', label: 'Getting there, checking in and waiting, hours', type: 'number', value: extraWas === undefined ? '' : String(Math.round(extraWas / 0.6) / 100), ...(option ? {} : { suggest: airport }) },
      { key: 'price', label: `Price per person (${trip.currency})`, type: 'number', value: option?.price_per_person?.toString() ?? '' },
      { key: 'transit', label: 'Nights spent on the way', type: 'number', value: String(option?.transit_nights ?? 0) },
      { key: 'source', label: 'Where the figures came from (link or words)', value: option?.provenance?.price_per_person?.source ?? '' },
      { key: 'checked', label: 'Date checked', type: 'date', value: option?.provenance?.price_per_person?.checked_on ?? '' },
    ],
    run: async (v: Values, changed) => {
      let via = v.via as PlaceValue;
      if (via && typeof via !== 'string') via = (await act<{ place: string }>('place.add', { trip: trip.id, ...via })).place;
      const segments = via
        ? [{ mode: v.mode, from: ends.from, to: via }, { mode: v.mode2, from: via, to: ends.to }]
        : [{ mode: v.mode, from: ends.from, to: ends.to }];
      // The two add up to the door-to-door time. Extra time alone says nothing about the journey.
      const times = () => {
        const [h, m, e] = [numberOf(v.hours, 'Hours'), numberOf(v.minutes, 'Minutes'), numberOf(v.extra, 'Extra time')];
        if (h === null && m === null) return { duration_minutes: null, extra_minutes: null };
        // An extra time left alone keeps its exact minutes.
        const extra = changed.has('extra') || !option ? (e === null ? null : Math.round(e * 60)) : extraWas ?? null;
        return { duration_minutes: Math.round((h ?? 0) * 60 + (m ?? 0)) + (extra ?? 0), extra_minutes: extra };
      };
      const meta = { ...(v.source ? { source: v.source } : {}), ...(v.checked ? { checked_on: v.checked } : {}) };
      const price = () => numberOf(v.price, 'Price');
      const transit = () => numberOf(v.transit, 'Nights on the way') ?? 0;
      if (!option) {
        const { transport } = await act<{ transport: string }>('transport.add', { trip: trip.id, segments, ...times(), price_per_person: price(), transit_nights: transit(), ...meta });
        return done(transport);
      }
      const input = {
        ...(['mode', 'via', 'mode2'].some((k) => changed.has(k)) ? { segments } : {}),
        ...(['hours', 'minutes', 'extra'].some((k) => changed.has(k)) ? times() : {}),
        ...only(changed, [['price', 'price_per_person', price], ['transit', 'transit_nights', transit], ['source', 'source', () => v.source], ['checked', 'checked_on', () => v.checked || undefined]]),
      };
      await act('transport.update', { trip: trip.id, transport: option.id, ...input });
    },
  };
}

export function timesForm(plan: PlanView, edit: Edit): FormSpec {
  return {
    title: 'Leaving and getting home', submit: 'Save',
    message: 'Local time at home, for both. With both, the whole trip is timed exactly.',
    fields: [
      { key: 'leave', label: 'Leave home at', type: 'time', value: plan.leave_home_at ?? '' },
      { key: 'back', label: 'Get home at', type: 'time', value: plan.get_home_at ?? '' },
    ],
    run: (v) => edit('plan.set_times', { leave_home_at: v.leave || null, get_home_at: v.back || null }),
  };
}

export function stopForm(trip: TripView, stop: Stop, edit: Edit): FormSpec {
  return {
    title: `Change ${stop.name}`, submit: 'Save', places: trip.places,
    fields: [
      { key: 'place', label: 'Place', type: 'place', value: stop.place, required: true },
      { key: 'rate', label: `Stay, per night for everyone (${trip.currency})`, type: 'number', value: stop.nightly_rate?.toString() ?? '' },
      { key: 'source', label: 'Where the rate came from', value: stop.provenance?.nightly_rate?.source ?? '' },
      splitField(trip, stop.split_percent),
    ],
    run: (v, changed) => edit('stop.update', {
      stop: stop.position,
      ...only(changed, [['place', 'place', () => v.place], ['rate', 'nightly_rate', () => numberOf(v.rate, 'The rate')], ['split', 'split_percent', () => splitOf(v.split)]]),
      ...(changed.has('source') ? { nightly_rate: numberOf(v.rate, 'The rate'), source: v.source } : {}),
    }),
  };
}

export function legForm(trip: TripView, leg: Leg, edit: Edit): FormSpec {
  return {
    title: `${leg.from_name} to ${leg.to_name}`, submit: 'Save',
    fields: [{ key: 'transit', label: 'Nights spent on the way', type: 'number', value: String(leg.transit_nights) }, splitField(trip, leg.split_percent)],
    run: (v, changed) => edit('leg.update', {
      leg: leg.number,
      ...only(changed, [['transit', 'transit_nights', () => numberOf(v.transit, 'Nights') ?? 0], ['split', 'split_percent', () => splitOf(v.split)]]),
    }),
  };
}

export function ticketForm(trip: TripView, plan: PlanView, ticket: PlanView['tickets'][number] | null, edit: Edit): FormSpec {
  return {
    title: ticket ? `Change ${ticket.name}` : 'Add a ticket', submit: ticket ? 'Save' : 'Add',
    fields: [
      { key: 'name', label: 'Ticket name', value: ticket?.name ?? '', required: true },
      { key: 'price', label: `Price per person (${trip.currency})`, type: 'number', value: ticket?.price_per_person?.toString() ?? '' },
      { key: 'legs', label: 'Legs it covers', type: 'checks', value: ticket?.legs.map(String) ?? [], options: plan.legs.map((l) => ({ value: String(l.number), label: `${l.from_name} to ${l.to_name}` })) },
      splitField(trip, ticket?.split_percent),
    ],
    run: (v, changed) => {
      const legs = (v.legs as string[]).map(Number).sort((a, b) => a - b);
      if (!legs.length) throw new Error('Choose the legs it covers');
      const split = splitOf(v.split);
      if (!ticket) return edit('ticket.add', { name: v.name, price_per_person: numberOf(v.price, 'Price'), legs, ...(split ? { split_percent: split } : {}) });
      return edit('ticket.update', {
        ticket: ticket.id, legs,
        ...only(changed, [['name', 'name', () => v.name], ['price', 'price_per_person', () => numberOf(v.price, 'Price')], ['split', 'split_percent', () => split]]),
      });
    },
  };
}

export function costForm(trip: TripView, plan: PlanView, position: number | null, edit: Edit): FormSpec {
  const item = position ? plan.cost_items[position - 1] : null;
  return {
    title: item ? `Change ${item.name}` : 'Add a cost', submit: item ? 'Save' : 'Add',
    fields: [
      { key: 'name', label: 'What it is', value: item?.name ?? '', required: true },
      { key: 'amount', label: 'Amount', type: 'number', value: item?.amount.toString() ?? '', required: true },
      { key: 'currency', label: 'Currency', value: item?.currency ?? trip.currency },
      { key: 'rate', label: `Exchange rate to ${trip.currency}`, type: 'number', value: item?.rate_to_trip_currency?.toString() ?? '', when: (v) => v.currency !== trip.currency },
      { key: 'per', label: 'This amount is for each person', type: 'checkbox', value: item?.per_person ?? false },
      splitField(trip, item?.split_percent),
    ],
    run: (v, changed) => {
      const amount = numberOf(v.amount, 'Amount')!;
      const currency = String(v.currency).toUpperCase();
      const rate = currency === trip.currency ? null : numberOf(v.rate, 'The exchange rate');
      const split = splitOf(v.split);
      const extra = rate ? { rate_to_trip_currency: rate } : {};
      if (!item) return edit('cost.add', { name: v.name, amount, currency, per_person: v.per, ...extra, ...(split ? { split_percent: split } : {}) });
      return edit('cost.update', {
        cost: position!, ...extra,
        ...only(changed, [['name', 'name', () => v.name], ['amount', 'amount', () => amount], ['currency', 'currency', () => currency], ['per', 'per_person', () => v.per], ['split', 'split_percent', () => split]]),
      });
    },
  };
}

export function dailySpendForm(trip: TripView, plan: PlanView, edit: Edit): FormSpec {
  return {
    title: 'Daily spend', submit: 'Save',
    fields: [{ key: 'amount', label: `Per person, per night (${trip.currency})`, type: 'number', value: plan.daily_spend_per_person?.toString() ?? '' }],
    run: (v) => edit('plan.set_daily_spend', { amount: numberOf(v.amount, 'Daily spend') }),
  };
}

export function noteForm(title: string, text: string, run: (text: string) => Promise<unknown>): FormSpec {
  return { title, submit: 'Save', fields: [{ key: 'text', label: 'Note', type: 'textarea', value: text, required: true }], run: (v) => run(v.text as string) };
}

export function activityForm(trip: TripView, plan: PlanView, stop: Stop, activity: Activity, edit: Edit): FormSpec {
  const priced = (v: Values) => String(v.price).trim() !== '';
  const elsewhere = plan.stops.filter((s) => s.position !== stop.position);
  return {
    title: `Change ${activity.name}`, submit: 'Save',
    fields: [
      { key: 'name', label: 'Activity', value: activity.name, required: true },
      { key: 'note', label: 'Note', type: 'textarea', value: activity.note ?? '' },
      { key: 'link', label: 'Link', value: activity.link ?? '' },
      { key: 'price', label: 'Price (empty if it is not counted)', type: 'number', value: activity.price?.toString() ?? '' },
      { key: 'per', label: 'This price is for each person', type: 'checkbox', value: activity.per_person ?? true, when: priced },
      { key: 'currency', label: 'Currency', value: activity.currency ?? trip.currency, when: priced },
      { key: 'rate', label: `Exchange rate to ${trip.currency}`, type: 'number', value: activity.rate_to_trip_currency?.toString() ?? '', when: (v) => priced(v) && String(v.currency).toUpperCase() !== trip.currency },
      { ...splitField(trip, activity.split_percent), when: priced },
      {
        key: 'move', label: 'Move to another stop', type: 'select', value: '',
        options: [{ value: '', label: `Keep it at ${stop.name}` }, ...elsewhere.map((s) => ({ value: String(s.position), label: `${s.position}. ${s.name}, ${nights(s.nights)}` }))],
      },
    ],
    run: async (v, changed) => {
      const at = { stop: stop.position, activity: activity.position };
      const price = priced(v) ? numberOf(v.price, 'Price') : null;
      const currency = String(v.currency).toUpperCase();
      const rate = price !== null && currency !== trip.currency ? numberOf(v.rate, 'The exchange rate') : null;
      const money = price === null
        ? (changed.has('price') && activity.price !== undefined ? { price: null } : {})
        : {
            ...only(changed, [['price', 'price', () => price], ['per', 'per_person', () => v.per], ['currency', 'currency', () => currency], ['split', 'split_percent', () => splitOf(v.split)]]),
            ...(rate !== null && (changed.has('rate') || changed.has('currency')) ? { rate_to_trip_currency: rate } : {}),
          };
      const update = { ...only(changed, [['name', 'name', () => v.name], ['note', 'note', () => v.note], ['link', 'link', () => v.link]]), ...money };
      if (Object.keys(update).length) await edit('activity.update', { ...at, ...update });
      if (v.move) await edit('activity.move', { ...at, to_stop: Number(v.move) });
    },
  };
}
