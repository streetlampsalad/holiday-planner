// What a trip is made of (specs/0002). The export format is this shape without the internal fields.

import type { ColourSet, Look } from './themes.ts';

export const MODES = ['flight', 'train', 'bus', 'car', 'boat'] as const;
export type Mode = (typeof MODES)[number];
export type Basis = 'typed' | 'sourced' | 'estimate';
export type Actor = 'user' | 'assistant';
/** How the travellers will live at a stop (EST-2). */
export const STYLES = ['one_meal', 'eat_out', 'splurge', 'all_inclusive'] as const;
export type Style = (typeof STYLES)[number];

/** Where a figure came from (DATA-10). No entry means the user typed it. */
export interface Provenance {
  basis?: Basis;
  source?: string;
  checked_on?: string;
  /** The app worked this estimate out itself, so it may work it out again (EST-4). */
  made_by?: 'app';
}
export type Figures = Record<string, Provenance>;

/** The currency a price is really in, left out when it is the trip's (specs/0013). */
export interface Priced {
  currency?: string;
  /** A rate fixed for this price. Without one the current rate is used (FX-7). */
  rate_to_trip_currency?: number;
}
/** Something that can be paid for. The amount is for the whole line, in the trip's currency (FX-9). */
export interface Payable extends Priced {
  paid_total?: number;
}
/** Spending money per person per night, for a version or for one of its stops (EST-1). */
export interface DailySpend {
  daily_spend_per_person?: number | null;
  daily_spend_currency?: string;
  daily_spend_rate_to_trip_currency?: number;
}
/** The rates a version was saved at, to show what exchange rates did since (FX-6). */
export interface SavedRates {
  date: string;
  rates: Record<string, number>;
}

export interface Place {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Null when the user removed it, so that none is found again (PIC-4). */
  photo?: Photo | null;
  /** For holidays: a two letter country code and, for school holidays, a region such as AU-VIC (WHEN-6). */
  country?: string;
  school_region?: string;
  /** A Eurostat region code such as EL42, for crowd figures (WHEN-4). */
  statistical_region?: string;
}
/** One picture with its credit (specs/0014). */
export interface Photo {
  mime: string;
  /** The picture itself, on its way in or out. The store keeps it apart, as `image`. */
  data_base64?: string;
  image?: string;
  credit?: string;
  /** The page it came from. */
  link?: string;
  /** The app picked it by itself. */
  found?: boolean;
  /** Copies for presenting, smallest first (PIC-8). Missing until they have been looked for. Not exported. */
  larger?: { width: number; image: string }[];
}
/** An activity's photo goes with its place and name, so every version shares it (PIC-5). */
export interface ActivityPhoto {
  place: string;
  activity: string;
  photo: Photo | null;
}

/** A highlight's short video (specs/0016), which goes with a place and name as its photo does. */
export interface ActivityClip {
  place: string;
  activity: string;
  /** The video itself is kept apart, by this id. */
  clip: string;
  /** How long it runs. */
  seconds?: number;
}

// When to go (specs/0011). Conditions, dated entries and fares belong to the trip, like places.
export type WeatherLevel = 'ideal' | 'fair' | 'poor';
export type CrowdLevel = 'quiet' | 'moderate' | 'busy';
export type CostLevel = 'low' | 'mid' | 'high';
export const DATE_KINDS = ['public_holiday', 'school_holiday', 'event', 'busy', 'quiet', 'closed'] as const;
export type DateKind = (typeof DATE_KINDS)[number];

/** A place in one month. A field with no provenance was typed. */
export interface MonthConditions {
  /** The place and the month, such as "rhodes:5". */
  id: string;
  place: string;
  month: number;
  avg_high_c?: number;
  avg_low_c?: number;
  wet_days?: number;
  crowds?: CrowdLevel;
  cost?: CostLevel;
  /** Set only by hand or by an assistant; otherwise it follows from the numbers. */
  weather_level?: WeatherLevel;
  provenance?: Figures;
  /** The first and last year the weather figures were averaged over (WHEN-3). */
  weather_years?: [number, number];
  /** The region and year a crowd level was read for (WHEN-4). */
  crowds_from?: { region: string; year: number };
}
export interface ThemePark {
  id: string;
  name: string;
}
export interface DatedEntry {
  id: string;
  place: string;
  kind: DateKind;
  name: string;
  from: string;
  to: string;
  /** What it is about, such as "Disneyland" (WHEN-12). */
  about?: string;
  wanted?: boolean;
  park?: ThemePark;
  provenance?: Provenance;
}
/** A price per person for the main flights in a departure month (WHEN-13). */
export interface Fare {
  id: string;
  month: number;
  price_per_person: number;
  provenance?: Figures;
}
/** That holidays were looked up for a place and year, and whether school holidays have a source. */
export interface HolidayCheck {
  /** The place and the year, such as "rhodes:2027". */
  id: string;
  place: string;
  year: number;
  school: 'found' | 'no_source' | 'no_region' | 'failed';
}
export interface ParkDay {
  date: string;
  opens?: string;
  closes?: string;
  closed?: boolean;
  /** A ticketed event that day, in words. */
  event?: string;
}
/** A theme park's hours as last read (WHEN-7). */
export interface ParkHours {
  /** The place and the park. */
  id: string;
  place: string;
  park: ThemePark;
  checked_on: string;
  days: ParkDay[];
}
export interface Note {
  text: string;
  author: Actor;
}
export interface Activity extends Payable {
  name: string;
  days: number;
  day?: number | null;
  note?: string;
  link?: string;
  /** Shown off on a screen of its own when presenting (LIST-10). */
  highlight?: boolean;
  /** Optional, to count it in the trip's budget (LIST-9). Per person unless per_person is false. */
  price?: number;
  per_person?: boolean;
  split_percent?: number[];
  provenance?: Figures;
}
export interface Segment {
  mode: Mode;
  from: string;
  to: string;
}
export interface Leg extends Payable {
  transit_nights: number;
  /** Door to door. */
  duration_minutes: number | null;
  /** The part of it spent getting to and from the station or airport and waiting (TIME-4). */
  extra_minutes?: number;
  price_per_person: number | null;
  segments: Segment[];
  /** The name of a journey worth showing off, such as "Rocky Mountaineer" (LIST-10). */
  highlight?: string;
  ticket?: string;
  split_percent?: number[];
  provenance?: Figures;
  /** Internal: the shortlisted option this leg chose. */
  option?: string;
}
export interface Stop extends Payable, DailySpend {
  place: string;
  nights: number;
  nightly_rate: number | null;
  /** Left out when the stop uses the version's daily spend. */
  daily_spend_per_person?: number;
  /** Only once chosen. */
  daily_style?: Style;
  split_percent?: number[];
  provenance?: Figures;
  notes?: Note[];
  activities?: Activity[];
}
export interface Ticket extends Payable {
  id: string;
  name: string;
  price_per_person: number | null;
  split_percent?: number[];
  provenance?: Figures;
  /** Internal: the pairs of places this ticket was marked for (PLAN-8). */
  pairs?: [string, string][];
}
export interface CostItem extends Payable {
  name: string;
  amount: number;
  currency: string;
  per_person: boolean;
  split_percent?: number[];
  provenance?: Figures;
}
export interface Plan extends DailySpend {
  /** This plan's own departure date, which replaces the trip's (WHEN-14). */
  start_date?: string;
  daily_spend_per_person: number | null;
  daily_spend_provenance?: Provenance;
  /** Local times at home, such as 11:00 (TIME-2). */
  leave_home_at?: string;
  get_home_at?: string;
  tickets: Ticket[];
  cost_items: CostItem[];
  stops: Stop[];
  legs: Leg[];
}
export interface Version extends Plan {
  number: number;
  reason: string | null;
  saved_on?: string;
  saved_rates?: SavedRates;
}
export interface TransportOption extends Priced {
  id: string;
  from: string;
  to: string;
  transit_nights: number;
  /** Door to door. */
  duration_minutes: number | null;
  /** The part of it spent getting to and from the station or airport and waiting (TIME-4). */
  extra_minutes?: number;
  price_per_person: number | null;
  segments: Segment[];
  split_percent?: number[];
  provenance?: Figures;
}
export interface Change {
  actor: Actor;
  at: string;
  request_id?: string;
  summary: string;
  before: Plan;
  /** The conversation the assistant was working from (AI-7). */
  conversation?: string;
}
export interface Draft {
  /** The saved version the draft started from, or null for a new trip. */
  base: number | null;
  plan: Plan;
  changes: Change[];
}
export interface Option {
  label: string;
  name: string;
  revision: number;
  versions: Version[];
  draft: Draft | null;
}
export interface Conversation {
  id: string;
  title: string;
  source_link?: string;
  added_at: string;
  text: string;
  /** What has been changed from it, which outlasts saving (AI-7). */
  changes?: { at: string; summary: string }[];
}
export interface Feedback {
  id: string;
  traveller: string;
  /** A highlight's id is its place and its name, as `highlightId` gives it. */
  on: { kind: 'place' | 'highlight' | 'option' | 'trip'; id?: string };
  reaction?: 'love' | 'unsure' | 'change';
  note?: string;
  version?: string;
  at: string;
  done?: boolean;
}
export interface Trip {
  id: string;
  name: string;
  archived: boolean;
  home: string | null;
  currency: string;
  start_date: string | null;
  length_limit_nights: number | null;
  travellers: string[];
  split_percent: number[];
  places: Place[];
  notes: Note[];
  shortlist: TransportOption[];
  options: Option[];
  chosen: string | null;
  /** How a presentation is drawn (specs/0017). Without `colours` the suggested set is used. */
  look?: Look;
  colours?: ColourSet;
  conversations: Conversation[];
  feedback: Feedback[];
  conditions?: MonthConditions[];
  dates?: DatedEntry[];
  fares?: Fare[];
  holidays_checked?: HolidayCheck[];
  parks?: ParkHours[];
  activity_photos: ActivityPhoto[];
  /** Left out until a highlight has one. Not exported (specs/0016). */
  activity_clips?: ActivityClip[];
}

export const clone = <T>(value: T): T => structuredClone(value);
export const emptyPlan = (): Plan => ({
  daily_spend_per_person: null,
  tickets: [],
  cost_items: [],
  stops: [],
  legs: [{ transit_nights: 0, duration_minutes: null, price_per_person: null, segments: [] }],
});
export const emptyLeg = (): Leg => ({ transit_nights: 0, duration_minutes: null, price_per_person: null, segments: [] });
