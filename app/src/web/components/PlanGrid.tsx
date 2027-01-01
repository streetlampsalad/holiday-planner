// The plan: stops in order with nights and dates, and the leg between each pair (PLAN-4).
import { useState, type ReactNode } from 'react';
import { PhotoButton, Thumb, type PhotoTarget } from './Photos.tsx';
import { StopFeedback } from './Feedback.tsx';
import type { PlanView, TripView } from '../../server/views.ts';
import { act } from '../api.ts';
import { STYLE_NAMES } from '../../core/estimates.ts';
import { STYLES } from '../../core/types.ts';
import { coded, duration, day as dayText, MODE_ICONS, MODE_NAMES, money, nights, plural, price as priceText } from '../format.ts';
import { activityForm, costForm, dailySpendForm, journeyForm, legForm, noteForm, stopForm, stopSpendForm, ticketForm, timesForm, transportForm, type Edit } from '../forms.ts';
import type { FormSpec } from './Form.tsx';
import { Badge, Clamped, Icon, IconButton, Message } from './ui.tsx';

export type Selection = { kind: 'leg' | 'stop'; n: number } | null;
type Stop = PlanView['stops'][number];
type Leg = PlanView['legs'][number];
interface Props {
  trip: TripView;
  plan: PlanView;
  selected: Selection;
  onSelect(selection: Selection): void;
  /** Missing when the plan is a saved version being read. */
  edit?: Edit;
  openForm?(form: FormSpec): void;
  openPhoto?(target: PhotoTarget): void;
  run?(work: () => Promise<unknown>): void;
  /** Shown between the route and its other costs. */
  afterRoute?: ReactNode;
}

function Origin({ figure, onConfirm }: { figure?: { basis?: string; source?: string; checked_on?: string; made_by?: string }; onConfirm?(): void }) {
  if (!figure) return null;
  const link = figure.source && /^https?:\/\//.test(figure.source);
  return (
    <span className="row">
      {figure.basis === 'estimate' && <Badge kind="estimate">~ Estimate</Badge>}
      {figure.basis === 'sourced' && <Badge kind="info" icon="info">Found by the assistant</Badge>}
      <span className="hp-caption">
        <Clamped>
          {figure.source && (link ? <a href={figure.source} target="_blank" rel="noreferrer">Source</a> : figure.made_by ? figure.source : `From ${figure.source}`)}
          {figure.checked_on && ` · checked ${dayText(figure.checked_on)}`}
        </Clamped>
      </span>
      {onConfirm && figure.basis && figure.basis !== 'typed' && <button type="button" className="hp-button hp-button--compact" onClick={onConfirm}>Confirm</button>}
    </span>
  );
}

const isEstimate = (figure?: { basis?: string } | null) => figure?.basis === 'estimate';

const paid = (total: number, currency: string) => `paid ${money(total, currency)}`;

/** What sets a price apart: a rate fixed for it (FX-7), or the amount really paid (FX-9). */
function Settled({ item, currency }: { item: { currency?: string; rate_to_trip_currency?: number; paid_total?: number }; currency: string }) {
  if (item.paid_total !== undefined) return <Badge kind="success" icon="check">{`P${paid(item.paid_total, currency).slice(1)} in all`}</Badge>;
  if (item.rate_to_trip_currency === undefined) return null;
  return <Badge kind="info">Fixed rate {item.rate_to_trip_currency}</Badge>;
}

/** The leg's stretch of the route's line, drawn in the style of each way of travelling. */
function Rail({ segments }: { segments: { mode: string }[] }) {
  const n = Math.max(segments.length, 1);
  return (
    <span className="hp-leg__rail" aria-hidden="true">
      <svg>
        {segments.map((s, i) => <g key={i} className={`hp-mode--${s.mode}`}><line className="hp-line" x1="50%" x2="50%" y1={`${(i / n) * 100}%`} y2={`${((i + 1) / n) * 100}%`} /></g>)}
        {!segments.length && <line className="hp-line hp-line--none" x1="50%" x2="50%" y1="0" y2="100%" />}
      </svg>
    </span>
  );
}

function ModeChips({ leg }: { leg: Leg }) {
  if (!leg.segments.length) return <span className="hp-muted">No transport chosen</span>;
  return (
    <>
      {leg.segments.map((s, i) => (
        <span key={i} className={`hp-leg__mode hp-mode--${s.mode}`}><Icon name={MODE_ICONS[s.mode]} />{MODE_NAMES[s.mode]}</span>
      ))}
    </>
  );
}

/** What a way of travelling's time is made of, and how it compares with the chosen one (TIME-4, TIME-6). */
function wayTime(way: { duration_minutes: number | null; extra_minutes?: number; segments: { mode: string }[] }, chosen: number | null) {
  const { duration_minutes: total, extra_minutes: extra } = way;
  const by = total === null || chosen === null ? 0 : total - chosen;
  return [
    extra ? `${duration(extra)} of it getting there, checking in and waiting` : '',
    extra === undefined && way.segments.some((s) => s.mode === 'flight') ? 'may leave out airport time' : '',
    by ? `${duration(by)} ${by > 0 ? 'longer' : 'shorter'} than the chosen way` : '',
  ].filter(Boolean).join(' · ');
}

function LegRow({ leg, trip, plan, selected, onSelect, edit, openForm, openPhoto, run }: Props & { leg: Leg }) {
  const open = selected?.kind === 'leg' && selected.n === leg.number;
  const ticket = plan.tickets.find((t) => t.id === leg.ticket);
  const name = `${leg.from_name} to ${leg.to_name}`;
  const price = ticket ? `On ${ticket.name}` : leg.price_per_person === null ? 'Price missing' : `${priceText(leg.price_per_person, leg, trip.currency, leg.provenance?.price_per_person?.basis === 'estimate')} each`;
  return (
    <li aria-label={`Leg ${leg.number}, ${name}`}>
      <div className="hp-leg" aria-current={open} data-testid={`leg-${leg.number}`}>
        <Rail segments={leg.segments} />
        <button type="button" className="row-button row-button--leg" aria-expanded={open} onClick={() => onSelect(open ? null : { kind: 'leg', n: leg.number })}>
          <span className="visually-hidden">{name}: </span>
          <ModeChips leg={leg} />
          <span className="hp-leg__meta">{duration(leg.duration_minutes, leg.provenance?.duration_minutes?.basis === 'estimate')} · {price}{leg.paid_total !== undefined && !ticket && `, ${paid(leg.paid_total, trip.currency)}`}</span>
          {leg.highlight && <span className="leg-highlight"><Icon name="star-filled" /><span className="visually-hidden">Highlight: </span>{leg.highlight}</span>}
        </button>
      </div>
      {open && (
        <div className="details">
          <h2>{name}</h2>
          {leg.segments.length > 0 && (
            <ol className="plain stack stack--tight" aria-label="Segments">
              {leg.segments.map((s, i) => <li key={i}>{MODE_NAMES[s.mode]} from {s.from_name} to {s.to_name}</li>)}
            </ol>
          )}
          {leg.transit_nights > 0 && <span>{nights(leg.transit_nights)} on the way</span>}
          {!edit && wayTime(leg, null) && <span className="hp-caption">{wayTime(leg, null)}</span>}
          {leg.highlight && leg.highlight_place && (
            <div className="row">
              <PhotoButton photo={leg.highlight_photo ?? null} name={leg.highlight} icon="image" onOpen={openPhoto && (() => openPhoto({ place: leg.highlight_place!, activity: leg.highlight!, name: leg.highlight! }))} />
              <span className="grow">{leg.highlight}</span>
              <Badge icon="star-filled">Highlight</Badge>
            </div>
          )}
          {edit && openForm && run && (
            <div className="row">
              <button type="button" className="hp-button hp-button--compact" onClick={() => openForm(journeyForm(leg, edit))}>
                <Icon name="star" />{leg.highlight ? 'Rename the highlight' : 'Make this journey a highlight'}
              </button>
              {leg.highlight && <button type="button" className="hp-button hp-button--compact hp-button--quiet" onClick={() => run(() => edit('leg.update', { leg: leg.number, highlight: null }))}>Not a highlight</button>}
            </div>
          )}
          <Origin figure={leg.provenance?.price_per_person} />
          {edit && openForm && run && (
            <>
              <fieldset className="stack stack--tight">
                <legend>Ways to get there</legend>
                {!leg.shortlist.length && <span className="hp-muted">None saved for {name} yet.</span>}
                {leg.shortlist.map((o) => {
                  const label = `${o.segments.map((s) => MODE_NAMES[s.mode]).join(' then ')}, ${duration(o.duration_minutes)}, ${o.price_per_person === null ? 'no price' : `${priceText(o.price_per_person, o, trip.currency, isEstimate(o.provenance?.price_per_person))} each`}`;
                  return (
                    <div key={o.id} className="stack stack--tight">
                      <div className="row">
                        <label className="hp-checkbox grow">
                          <input type="radio" name={`leg-${leg.number}`} checked={leg.transport === o.id} onChange={() => run(() => edit('leg.choose_transport', { leg: leg.number, transport: o.id }))} />
                          {label}
                        </label>
                        <IconButton icon="pencil" label={`Change ${label}`} onClick={() => openForm(transportForm(trip, leg, o, async () => {}))} />
                        <IconButton icon="trash-2" label={`Remove ${label}`} onClick={() => run(() => act('transport.remove', { trip: trip.id, transport: o.id }))} />
                      </div>
                      {wayTime(o, leg.duration_minutes) && <span className="hp-caption">{wayTime(o, leg.duration_minutes)}</span>}
                      <Origin figure={o.provenance?.price_per_person}
                        onConfirm={() => run(() => act('transport.update', { trip: trip.id, transport: o.id, price_per_person: o.price_per_person, duration_minutes: o.duration_minutes }))} />
                    </div>
                  );
                })}
              </fieldset>
              <div className="row">
                <button type="button" className="hp-button hp-button--compact" disabled={!leg.from || !leg.to}
                  onClick={() => openForm(transportForm(trip, leg, null, (transport) => edit('leg.choose_transport', { leg: leg.number, transport })))}>
                  <Icon name="plus" />Add a way to get there
                </button>
                {leg.segments.length > 0 && <button type="button" className="hp-button hp-button--compact hp-button--quiet" onClick={() => run(() => edit('leg.choose_transport', { leg: leg.number, transport: null }))}>Clear</button>}
                <button type="button" className="hp-button hp-button--compact hp-button--quiet" onClick={() => openForm(legForm(trip, leg, edit))}>Nights and split</button>
              </div>
              {(!leg.from || !leg.to) && <Message>Set your home in the trip's settings to add this leg.</Message>}
            </>
          )}
        </div>
      )}
    </li>
  );
}

function DayMeter({ stop }: { stop: Stop }) {
  const days = stop.days!;
  const over = Math.max(0, days.planned - stop.nights);
  const block = (filled: number) => (filled >= 1 ? ' is-full' : filled >= 0.5 ? ' is-half' : '');
  return (
    <div className={`hp-days${days.free < 0 ? ' hp-days--over' : ''}`}>
      <span className="hp-days__blocks" aria-hidden="true">
        {Array.from({ length: stop.nights }, (_, i) => <i key={i} className={`hp-days__block${block(Math.min(days.planned, stop.nights) - i)}`} />)}
        {Array.from({ length: Math.ceil(over) }, (_, i) => <i key={`o${i}`} className={`hp-days__block is-over${block(over - i)}`} />)}
      </span>
      <span className="hp-days__text">{days.free < 0 && <Icon name="triangle-alert" />}{days.words}</span>
    </div>
  );
}

function Activities({ trip, stop, plan, edit, openForm, openPhoto, run }: Props & { stop: Stop }) {
  const [name, setName] = useState('');
  const list = stop.days?.list ?? [];
  const full = new Set(stop.days?.full_days);
  const covers = (a: (typeof list)[number]) => a.day !== null && a.day !== undefined && [...full].find((d) => d >= a.day! && d < a.day! + Math.max(Math.ceil(a.days), 1));
  const dayOptions = Array.from({ length: stop.nights + 1 }, (_, i) => i + 1);
  return (
    <div className="section" aria-label={`Things to do at ${stop.name}`} role="group">
      {stop.days && <DayMeter stop={stop} />}
      <ul className="hp-activities">
        {list.map((a) => {
          const at = { stop: stop.position, activity: a.position };
          const tooFull = covers(a);
          const date = (d: number) => (stop.arrive ? `Day ${d}, ${dayText(addDay(stop.arrive, d - 1))}` : `Day ${d}`);
          // What can run long goes under the name and its buttons, across the row (UX-13).
          const about = (a.price !== undefined && a.provenance?.price || a.link || a.note) && (
            <span className="hp-activity__about">
              {a.link && <span className="one-line" title={a.link}>{linked(a.link)}</span>}
              {a.note && <span className="hp-caption"><Clamped>{a.note}</Clamped></span>}
              {a.price !== undefined && <Origin figure={a.provenance?.price} onConfirm={edit && run && (() => run(() => edit('activity.update', { ...at, price: a.price })))} />}
            </span>
          );
          return (
            <li key={a.position} className="hp-activity">
              <PhotoButton photo={a.photo} name={a.name} icon="image" onOpen={openPhoto && (() => openPhoto({ place: stop.place, activity: a.name, name: a.name }))} />
              <span className="hp-activity__name">
                {a.name}
                {!edit && a.highlight && <Badge icon="star-filled">Highlight</Badge>}
                {a.price !== undefined && (
                  <span className="hp-caption">{priceText(a.price, a, trip.currency, a.provenance?.price?.basis === 'estimate')}{a.per_person === false ? '' : ' each'}</span>
                )}
                <Settled item={a} currency={trip.currency} />
                {tooFull ? <Badge kind="warning">Day {tooFull} is too full</Badge> : null}
                {!a.fits && <Badge kind="warning" icon="triangle-alert">No longer fits</Badge>}
                {a.provenance?.days?.basis === 'estimate' && <Badge kind="estimate">~ Estimate</Badge>}
              </span>
              {edit && openForm && run ? (
                <>
                  <span className="hp-activity__actions">
                    <IconButton icon={a.highlight ? 'star-filled' : 'star'} label={`Highlight ${a.name}`} aria-pressed={Boolean(a.highlight)}
                      onClick={() => run(() => edit('activity.update', { ...at, highlight: !a.highlight }))} />
                    <IconButton icon="pencil" label={`Change ${a.name}`} onClick={() => openForm(activityForm(trip, plan, stop, a, edit))} />
                    <IconButton icon="trash-2" label={`Remove ${a.name}`} onClick={() => run(() => edit('activity.remove', at))} />
                  </span>
                  {about}
                  <span className="hp-activity__controls">
                    <select className="hp-select" aria-label={`Day for ${a.name}`} value={a.day ?? ''}
                      onChange={(e) => run(() => edit('activity.update', { ...at, day: e.target.value ? Number(e.target.value) : null }))}>
                      <option value="">No day</option>
                      {dayOptions.map((d) => <option key={d} value={d}>{date(d)}</option>)}
                      {a.day && a.day > stop.nights + 1 ? <option value={a.day}>Day {a.day}</option> : null}
                    </select>
                    <span className="hp-stepper">
                      <IconButton icon="minus" label={`Half a day less for ${a.name}`} disabled={a.days <= 0}
                        onClick={() => run(() => edit('activity.update', (p) => ({ ...at, days: Math.max(0, activityAt(p, at).days - 0.5) })))} />
                      <output aria-label={`Time needed for ${a.name}`}>{plural(a.days, 'day')}</output>
                      <IconButton icon="plus" label={`Half a day more for ${a.name}`} onClick={() => run(() => edit('activity.update', (p) => ({ ...at, days: activityAt(p, at).days + 0.5 })))} />
                    </span>
                  </span>
                </>
              ) : (
                <>
                  {about}
                  <span className="hp-activity__controls">{a.day ? `${date(a.day)} · ` : ''}{plural(a.days, 'day')}</span>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {edit && run && (
        <form className="hp-activity-add" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { run(() => edit('activity.add', { stop: stop.position, name })); setName(''); } }}>
          <input className="hp-input" aria-label={`New activity at ${stop.name}`} placeholder="Add something to do" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="hp-button">Add</button>
        </form>
      )}
    </div>
  );
}

const addDay = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const activityAt = (plan: PlanView, at: { stop: number; activity: number }) => plan.stops[at.stop - 1].days!.list.find((a) => a.position === at.activity)!;

const STEP = 10;

/** Its daily spend in a few characters, in the trip's currency when there is a rate for it. */
function perDay({ daily_spend: spend }: Stop, currency: string) {
  if (spend.amount === null) return '';
  const estimate = isEstimate(spend.provenance);
  if (spend.converted === null) return `${estimate ? '~' : ''}${coded(spend.amount, spend.currency!)}/day`;
  return `${money(spend.converted === undefined ? spend.amount : Math.round(Number(spend.converted)), currency, estimate)}/day`;
}

/** What a day costs here, and how they will live, each changed with one press (EST-1, EST-2). */
function DailySpend({ stop, trip, edit, openForm, run }: Props & { stop: Stop }) {
  const { daily_spend: spend } = stop;
  const words = spend.amount === null ? 'No daily spend' : `${priceText(spend.amount, spend, trip.currency, isEstimate(spend.provenance))} a day each`;
  const origin = spend.own && (
    <Origin figure={spend.provenance ?? undefined} onConfirm={edit && run && (() => run(() => edit('stop.set_daily_spend', { stop: stop.position, amount: spend.amount })))} />
  );
  if (!edit || !run || !openForm) {
    return <div className="daily"><span>{words}{stop.daily_style && ` · ${STYLE_NAMES[stop.daily_style]}`}</span>{origin}</div>;
  }
  const step = (by: number) => run(() => edit('stop.set_daily_spend', (p) => {
    const now = p.stops[stop.position - 1].daily_spend;
    return {
      stop: stop.position, amount: Math.max(0, (now.amount ?? 0) + by), currency: now.currency ?? trip.currency,
      ...(now.rate_to_trip_currency ? { rate_to_trip_currency: now.rate_to_trip_currency } : {}),
    };
  }));
  return (
    <div className="daily" role="group" aria-label={`Daily spend in ${stop.name}`}>
      <button type="button" className="row-button daily__amount" title="Type an amount" onClick={() => openForm(stopSpendForm(trip, stop, edit))}>{words}</button>
      <span className="hp-stepper">
        <IconButton icon="minus" label={`Spend less a day in ${stop.name}`} disabled={!spend.amount} onClick={() => step(-STEP)} />
        <IconButton icon="plus" label={`Spend more a day in ${stop.name}`} onClick={() => step(STEP)} />
      </span>
      <span className="hp-segmented" role="group" aria-label={`How you'll live in ${stop.name}`}>
        {STYLES.map((style) => <button key={style} type="button" aria-pressed={stop.daily_style === style} onClick={() => run(() => edit('stop.set_daily_spend', { stop: stop.position, style }))}>{STYLE_NAMES[style]}</button>)}
      </span>
      {origin}
    </div>
  );
}

function StopRow(props: Props & { stop: Stop; number: number | null }) {
  const { stop, number, trip, plan, selected, onSelect, edit, openForm, run } = props;
  const open = selected?.kind === 'stop' && selected.n === stop.position;
  const dates = stop.arrive ? (stop.nights ? `${dayText(stop.arrive)} to ${dayText(stop.depart!)}` : dayText(stop.arrive)) : '';
  const spend = stop.nights ? perDay(stop, trip.currency) : '';
  const cost = spend && <span className="hp-caption">{spend}</span>;
  const change = (by: number) => run!(() => edit!('stop.update', (p) => ({ stop: stop.position, nights: p.stops[stop.position - 1].nights + by })));
  return (
    <li aria-label={`Stop ${stop.position}, ${stop.name}`}>
      <div className="hp-stop" aria-current={open} data-testid={`stop-${stop.position}`}>
        <span className="hp-stop__marker">{number ? <span className="hp-pin">{number}</span> : <span className="hp-pin hp-pin--pass" />}</span>
        <Thumb photo={stop.photo} icon="map-pin" row />
        <button type="button" className="row-button" aria-expanded={open} onClick={() => onSelect(open ? null : { kind: 'stop', n: stop.position })}>
          <span className="hp-stop__name">
            {stop.name}
            <span title={stop.days?.words}>
              {[dates, stop.nights ? '' : 'transit'].filter(Boolean).join(' · ')}
              {stop.days && <><span className="row-days" aria-hidden="true">{dates || !stop.nights ? ' · ' : ''}{daysLeft(stop.days.free)}</span><span className="visually-hidden"> {stop.days.words}</span></>}
            </span>
          </span>
        </button>
        {edit ? (
          <span className="hp-stepper">
            <IconButton icon="minus" label={`One night less in ${stop.name}`} disabled={stop.nights === 0} onClick={() => change(-1)} />
            <span className="row-nights"><output aria-label={`Nights in ${stop.name}`}>{nights(stop.nights)}</output>{cost}</span>
            <IconButton icon="plus" label={`One night more in ${stop.name}`} onClick={() => change(1)} />
          </span>
        ) : <span className="row-nights"><span>{nights(stop.nights)}</span>{cost}</span>}
      </div>
      <StopFeedback trip={trip} place={stop.place} />
      {open && (
        <div className="details">
          {(stop.photo || props.openPhoto) && (
            <div className={stop.photo ? 'hp-banner' : undefined}>
              {stop.photo && <img src={stop.photo.url} alt="" />}
              {props.openPhoto && (
                <button type="button" className="hp-button hp-button--compact" onClick={() => props.openPhoto!({ place: stop.place, name: stop.name })}>
                  <Icon name="image" />{stop.photo ? 'Change photo' : 'Add a photo'}<span className="visually-hidden"> of {stop.name}</span>
                </button>
              )}
            </div>
          )}
          {stop.nights > 0 && <DailySpend {...props} />}
          <div className="row">
            <span>{stop.nightly_rate === null ? (stop.nights ? 'Nightly rate missing' : '') : `Stay ${priceText(stop.nightly_rate, stop, trip.currency, isEstimate(stop.provenance?.nightly_rate))} a night`}</span>
            <Settled item={stop} currency={trip.currency} />
            <Origin figure={stop.provenance?.nightly_rate} onConfirm={edit && (() => run!(() => edit('stop.update', { stop: stop.position, nightly_rate: stop.nightly_rate })))} />
          </div>
          {edit && openForm && run && (
            <div className="row">
              <button type="button" className="hp-button hp-button--compact" onClick={() => openForm(stopForm(trip, stop, edit))}><Icon name="pencil" />Place and rate</button>
              <IconButton icon="arrow-up" label={`Move ${stop.name} earlier`} disabled={stop.position === 1} onClick={() => run(() => edit('stop.move', { from: stop.position, to: stop.position - 1 }))} />
              <IconButton icon="arrow-down" label={`Move ${stop.name} later`} disabled={stop.position === plan.stops.length} onClick={() => run(() => edit('stop.move', { from: stop.position, to: stop.position + 1 }))} />
              <IconButton icon="trash-2" label={`Remove ${stop.name}`} onClick={() => run(async () => { await edit('stop.remove', { stop: stop.position }); onSelect(null); })} />
            </div>
          )}
          <Activities {...props} />
          <div className="section" role="group" aria-label={`Notes on ${stop.name}`}>
            {(stop.notes ?? []).map((note, i) => (
              <div key={i} className="row">
                <span className="grow about-note">
                  <Clamped>{linked(note.text)}</Clamped>
                  {note.author === 'assistant' && <Badge kind="info">Assistant</Badge>}
                </span>
                {edit && openForm && run && (
                  <>
                    <IconButton icon="pencil" label={`Change note ${i + 1}`} onClick={() => openForm(noteForm(`Note on ${stop.name}`, note.text, (text) => edit('stop.note_update', { stop: stop.position, note: i + 1, text })))} />
                    <IconButton icon="trash-2" label={`Remove note ${i + 1}`} onClick={() => run(() => edit('stop.note_remove', { stop: stop.position, note: i + 1 }))} />
                  </>
                )}
              </div>
            ))}
            {edit && openForm && <div><button type="button" className="hp-button hp-button--compact hp-button--quiet" onClick={() => openForm(noteForm(`Note on ${stop.name}`, '', (text) => edit('stop.note_add', { stop: stop.position, text })))}><Icon name="plus" />Add a note</button></div>}
          </div>
        </div>
      )}
    </li>
  );
}

/** Short enough for one line on the row. The opened stop says how it is made up. */
const daysLeft = (free: number) => (free === 0 ? 'full' : `${plural(Math.abs(free), 'day')} ${free > 0 ? 'free' : 'over'}`);

export const linked = (text: string) => text.split(/(https?:\/\/\S+)/).map((part, i) => (i % 2 ? <a key={i} href={part} target="_blank" rel="noreferrer">{part}</a> : part));

export function PlanGrid(props: Props) {
  const { trip, plan, edit, openForm, run } = props;
  const home = trip.places.find((p) => p.id === trip.home)?.name;
  const numbers: (number | null)[] = [];
  plan.stops.reduce((n, stop, i) => {
    numbers[i] = stop.nights ? n + 1 : null;
    return stop.nights ? n + 1 : n;
  }, 0);
  const homeRow = (end: 'leave' | 'back') => {
    const [clock, words] = end === 'leave' ? [plan.leave_home_at, 'leave at'] : [plan.get_home_at, 'back at'];
    return (
      <li><div className="hp-stop hp-stop--home">
        <span className="hp-stop__marker"><Icon name="map-pin" small={false} /></span>
        <span className="hp-stop__name">{home ?? 'Home not set'}<span>{['Home', clock && `${words} ${clock}`].filter(Boolean).join(' · ')}</span></span>
        {edit && openForm && plan.stops.length > 0 && <IconButton icon="pencil" label={end === 'leave' ? 'Set when you leave home' : 'Set when you get home'} onClick={() => openForm(timesForm(plan, edit))} />}
      </div></li>
    );
  };
  const unsaid = plan.summary.time.flights_without_extra;
  return (
    <>
      <ol className="hp-route" aria-label="Route">
        {homeRow('leave')}
        {plan.stops.map((stop, i) => [
          <LegRow key={`l${i}`} {...props} leg={plan.legs[i]} />,
          <StopRow key={`s${i}`} {...props} stop={stop} number={numbers[i]} />,
        ])}
        {plan.stops.length > 0 && <LegRow {...props} leg={plan.legs[plan.legs.length - 1]} />}
        {plan.stops.length > 0 && homeRow('back')}
      </ol>
      {unsaid > 0 && <p className="hp-caption">{plural(unsaid, 'flight')} may leave out airport time. Open one to add it.</p>}
      {props.afterRoute}
      <section className="section" aria-label="Other costs">
        <h2>Tickets and other costs</h2>
        {plan.tickets.map((t) => (
          <div key={t.id} className="stack stack--tight">
            <div className="row">
              <span className="grow">{t.name}, {t.price_per_person === null ? 'price missing' : `${priceText(t.price_per_person, t, trip.currency, isEstimate(t.provenance?.price_per_person))} each`}</span>
              <Settled item={t} currency={trip.currency} />
              {edit && openForm && run && (
                <>
                  <IconButton icon="pencil" label={`Change ${t.name}`} onClick={() => openForm(ticketForm(trip, plan, t, edit))} />
                  <IconButton icon="trash-2" label={`Remove ${t.name}`} onClick={() => run(() => edit('ticket.remove', { ticket: t.id }))} />
                </>
              )}
            </div>
            {t.broken && <Message kind="warning">{t.name} no longer matches its legs. Mark its legs again or remove it before saving.</Message>}
            <Origin figure={t.provenance?.price_per_person} onConfirm={edit && (() => run!(() => edit('ticket.update', { ticket: t.id, price_per_person: t.price_per_person })))} />
          </div>
        ))}
        {plan.cost_items.map((c, i) => (
          <div key={i} className="row">
            <span className="grow">{c.name}, {priceText(c.amount, c, trip.currency)}{c.per_person ? ' each' : ''}</span>
            <Settled item={c} currency={trip.currency} />
            <Origin figure={c.provenance?.amount} onConfirm={edit && (() => run!(() => edit('cost.update', { cost: i + 1, amount: c.amount })))} />
            {edit && openForm && run && (
              <>
                <IconButton icon="pencil" label={`Change ${c.name}`} onClick={() => openForm(costForm(trip, plan, i + 1, edit))} />
                <IconButton icon="trash-2" label={`Remove ${c.name}`} onClick={() => run(() => edit('cost.remove', { cost: i + 1 }))} />
              </>
            )}
          </div>
        ))}
        <div className="row">
          <span className="grow">Daily spend: {plan.daily_spend_per_person === null ? (plan.stops.some((s) => s.daily_spend.own) ? 'set at each stop' : 'not set') : `${priceText(plan.daily_spend_per_person, plan.daily_spend, trip.currency, isEstimate(plan.daily_spend_provenance))} per person per night`}</span>
          <Settled item={plan.daily_spend} currency={trip.currency} />
          <Origin figure={plan.daily_spend_provenance ?? undefined} onConfirm={edit && (() => run!(() => edit('plan.set_daily_spend', { amount: plan.daily_spend_per_person })))} />
          {edit && openForm && <IconButton icon="pencil" label="Change daily spend" onClick={() => openForm(dailySpendForm(trip, plan, edit))} />}
        </div>
        {edit && openForm && (
          <div className="row">
            <button type="button" className="hp-button hp-button--compact" onClick={() => openForm(ticketForm(trip, plan, null, edit))}><Icon name="plus" />Add a ticket</button>
            <button type="button" className="hp-button hp-button--compact" onClick={() => openForm(costForm(trip, plan, null, edit))}><Icon name="plus" />Add a cost</button>
          </div>
        )}
      </section>
    </>
  );
}
