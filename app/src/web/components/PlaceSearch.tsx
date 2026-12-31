import { useEffect, useState } from 'react';
import { get } from '../api.ts';

export type PlaceValue = string | { name: string; lat: number; lon: number } | null;
interface Found { name: string; country: string; lat: number; lon: number }

/** Picks a place this trip has, or one from the bundled list (PLAN-3). */
export function PlaceSearch({ label, places, value, onChange, onPlaceOnMap }: {
  label: string;
  places: { id: string; name: string }[];
  value: PlaceValue;
  onChange(value: PlaceValue): void;
  onPlaceOnMap?(name: string): void;
}) {
  const known = typeof value === 'string' ? places.find((p) => p.id === value)?.name : value?.name;
  const [text, setText] = useState(known ?? '');
  const [found, setFound] = useState<Found[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || text.trim().length < 2) return setFound([]);
    let current = true;
    void get<Found[]>(`/api/places?q=${encodeURIComponent(text)}`).then((r) => current && setFound(r));
    return () => { current = false; };
  }, [text, open]);

  const mine = open ? places.filter((p) => p.name.toLowerCase().includes(text.trim().toLowerCase())).slice(0, 5) : [];
  const pick = (next: PlaceValue, name: string) => {
    onChange(next);
    setText(name);
    setOpen(false);
  };
  return (
    <div className="stack stack--tight">
      <label className="hp-field">
        <span className="hp-field__label">{label}</span>
        <input className="hp-input" value={text} placeholder="Type a place" autoComplete="off"
          onChange={(e) => { setText(e.target.value); setOpen(true); onChange(null); }} />
      </label>
      {open && text.trim() && (
        <ul className="plain results">
          {mine.map((p) => (
            <li key={p.id}><button type="button" className="hp-button hp-button--quiet" onClick={() => pick(p.id, p.name)}>{p.name} <span className="hp-caption">in this trip</span></button></li>
          ))}
          {found.map((f) => (
            <li key={`${f.name}${f.lat}${f.lon}`}>
              <button type="button" className="hp-button hp-button--quiet" onClick={() => pick({ name: f.name, lat: f.lat, lon: f.lon }, f.name)}>
                {f.name} <span className="hp-caption">{f.country}</span>
              </button>
            </li>
          ))}
          {onPlaceOnMap && (
            <li><button type="button" className="hp-button hp-button--quiet" onClick={() => onPlaceOnMap(text.trim())}>Put “{text.trim()}” on the map yourself</button></li>
          )}
        </ul>
      )}
    </div>
  );
}
