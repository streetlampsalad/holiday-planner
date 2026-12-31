// What a trip is made of (specs/0002). The export format is this shape without the internal fields.

export const MODES = ['flight', 'train', 'bus', 'car', 'boat'] as const;
export type Mode = (typeof MODES)[number];
export type Basis = 'typed' | 'sourced' | 'estimate';
export type Actor = 'user' | 'assistant';

/** Where a figure came from (DATA-10). No entry means the user typed it. */
export interface Provenance {
  basis?: Basis;
  source?: string;
  checked_on?: string;
}
export type Figures = Record<string, Provenance>;

export interface Place {
  id: string;
  name: string;
  lat: number;
  lon: number;
  photo?: { mime: string; data_base64: string; credit?: string };
}
export interface Note {
  text: string;
  author: Actor;
}
export interface Activity {
  name: string;
  days: number;
  day?: number | null;
  note?: string;
  link?: string;
  /** Optional, to count it in the trip's budget (LIST-9). Per person unless per_person is false. */
  price?: number;
  per_person?: boolean;
  currency?: string;
  rate_to_trip_currency?: number;
  split_percent?: number[];
  provenance?: Figures;
}
export interface Segment {
  mode: Mode;
  from: string;
  to: string;
}
export interface Leg {
  transit_nights: number;
  /** Door to door. */
  duration_minutes: number | null;
  /** The part of it spent getting to and from the station or airport and waiting (TIME-4). */
  extra_minutes?: number;
  price_per_person: number | null;
  segments: Segment[];
  ticket?: string;
  split_percent?: number[];
  provenance?: Figures;
  /** Internal: the shortlisted option this leg chose. */
  option?: string;
}
export interface Stop {
  place: string;
  nights: number;
  nightly_rate: number | null;
  split_percent?: number[];
  provenance?: Figures;
  notes?: Note[];
  activities?: Activity[];
}
export interface Ticket {
  id: string;
  name: string;
  price_per_person: number | null;
  split_percent?: number[];
  provenance?: Figures;
  /** Internal: the pairs of places this ticket was marked for (PLAN-8). */
  pairs?: [string, string][];
}
export interface CostItem {
  name: string;
  amount: number;
  currency: string;
  rate_to_trip_currency?: number;
  per_person: boolean;
  split_percent?: number[];
  provenance?: Figures;
}
export interface Plan {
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
}
export interface TransportOption {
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
/** Something the assistant asked for that waits for the person (AI-3). */
export interface Held {
  id: string;
  at: string;
  action: string;
  input: Record<string, unknown>;
  says: string;
  request_id?: string;
  conversation?: string;
}
export interface Feedback {
  id: string;
  traveller: string;
  on: { kind: 'place' | 'option' | 'trip'; id?: string };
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
  conversations: Conversation[];
  feedback: Feedback[];
  /** Internal: not exported. */
  requests?: Held[];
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
