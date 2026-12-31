// A trip's plan: the grid beside the map.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MapData } from '../../core/mapdata.ts';
import type { OptionView, TripView } from '../../server/views.ts';
import { act, get, useData } from '../api.ts';
import { FormDialog, type FormSpec } from '../components/Form.tsx';
import { PlaceSearch, type PlaceValue } from '../components/PlaceSearch.tsx';
import { PlanGrid, type Selection } from '../components/PlanGrid.tsx';
import { PhotoDialog, type PhotoTarget } from '../components/Photos.tsx';
import { Removed } from '../components/Removed.tsx';
import { Totals } from '../components/Totals.tsx';
import { Badge, Icon, IconButton, Message } from '../components/ui.tsx';
import type { Edit } from '../forms.ts';
import { duration, money, nights } from '../format.ts';
import { RouteMap } from '../map/RouteMap.tsx';

export function Plan({ id, label }: { id: string; label: string }) {
  const { data: trip, error, reload } = useData<TripView>(`/api/trips/${id}`, id);
  const { data: config } = useData<{ basemapStyleUrl: string }>('/api/config');
  const option = trip?.options.find((o) => o.label === label);
  const { data: map } = useData<MapData>(option ? `/api/versions/${option.plan_id}/map?r=${option.revision}` : null, id);
  const lastMap = useRef<MapData>({ type: 'FeatureCollection', features: [] });
  if (map) lastMap.current = map;

  const [selected, setSelected] = useState<Selection>(null);
  const [form, setForm] = useState<FormSpec | null>(null);
  const [photo, setPhoto] = useState<PhotoTarget | null>(null);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [place, setPlace] = useState<PlaceValue>(null);
  const [placing, setPlacing] = useState('');
  const [searchKey, setSearchKey] = useState(0);

  // Changes go one at a time, each against the draft as the person last saw it plus their own changes (VER-8).
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const advanced = useRef(new Map<number, number>());
  const latest = useRef<OptionView | undefined>(option);
  if (option && option.revision >= (latest.current?.revision ?? 0)) latest.current = option;
  const seen = option?.revision ?? 0;

  const refresh = useCallback(async () => {
    const view = await get<TripView>(`/api/trips/${id}`);
    latest.current = view.options.find((o) => o.label === label);
    await reload();
  }, [id, label, reload]);

  const edit: Edit = useCallback((action, input) => {
    const next = queue.current.catch(() => {}).then(async () => {
      let revision = seen;
      while (advanced.current.has(revision)) revision = advanced.current.get(revision)!;
      const body = typeof input === 'function' ? input(latest.current!.plan) : input;
      try {
        const result = await act(action, { trip: id, option: label, revision, ...body });
        const now = result.revision ?? revision + 1;
        if (now !== revision) advanced.current.set(revision, now);
        // Say how many activities went with a removed stop, where it can be seen (LIST-4).
        if (action === 'stop.remove') setNotice(result.summary?.includes(' its ') ? `${result.summary}. Undo brings them back.` : '');
        else setNotice('');
      } finally {
        await refresh();
      }
    });
    queue.current = next;
    return next;
  }, [id, label, seen, refresh]);

  const run = useCallback((work: () => Promise<unknown>) => {
    setProblem('');
    work().then(refresh, (e: Error) => { setProblem(e.message); void refresh(); });
  }, [refresh]);

  useEffect(() => {
    if (!placing) return;
    const stop = (e: KeyboardEvent) => e.key === 'Escape' && setPlacing('');
    addEventListener('keydown', stop);
    return () => removeEventListener('keydown', stop);
  }, [placing]);

  if (error) {
    return (
      <div className="page">
        <Message kind="danger">{error}</Message>
        <Removed title="Deleted by the assistant" open show={(e) => e.trip === id && e.action === 'trip.delete'} onPutBack={() => void reload()} />
      </div>
    );
  }
  if (!trip || !option || !config) return <div className="page">{trip && !option ? <Message kind="danger">There is no option {label}</Message> : <p>Loading…</p>}</div>;
  const plan = option.plan;
  const isNew = !option.versions.length;

  const addStop = (value: PlaceValue) => {
    // The box clears at once, ready for the next place.
    setPlace(null);
    setSearchKey((k) => k + 1);
    run(() => edit('stop.add', { place: value! }));
  };
  const save = (kind: 'iteration' | 'option') => setForm({
    title: kind === 'option' ? 'Keep both' : isNew ? 'Save this plan' : 'Replace with this',
    message: kind === 'option'
      ? 'This becomes a new option. The one you started from stays as it was.'
      : isNew ? 'This becomes version 1.' : 'This becomes the current version. The earlier one stays in the history.',
    submit: kind === 'option' ? 'Keep both' : isNew ? 'Save' : 'Replace',
    fields: [
      { key: 'reason', label: 'Why it changed (optional)', type: 'textarea' },
      ...(kind === 'option' ? [{ key: 'name', label: 'Name for the new option (optional)' }] : []),
    ],
    run: async (v) => {
      await edit('draft.save', { kind, reason: v.reason, ...(v.name ? { name: v.name } : {}) });
      if (kind === 'option') {
        const view = await get<TripView>(`/api/trips/${id}`);
        location.hash = `#/plan/${id}/${view.options.at(-1)!.label}`;
      }
    },
  });
  const diff = option.difference;

  const addBox = (
    <section className="section" aria-label="Add a stop">
      <PlaceSearch key={searchKey} label="Add a stop" places={trip.places} value={place}
        onChange={(v) => { setPlace(v); if (v) addStop(v); }} onPlaceOnMap={(name) => setPlacing(name)} />
      {placing && <Message>Click the map where {placing} is. Press Escape to stop.</Message>}
    </section>
  );

  return (
    <div className="hp-app plan">
      <div className="hp-app__panel">
        <div className="plan__head">
          <div className="row">
            <h1 className="grow">{trip.name}</h1>
            <a className="hp-button hp-button--compact hp-button--quiet" href={`#/when/${id}/${label}`}><Icon name="history" />When to go</a>
            {option.state !== 'open' && <Badge kind={option.state === 'chosen' ? 'success' : undefined}>{option.state === 'chosen' ? 'Chosen' : 'Not chosen'}</Badge>}
            {trip.options.length > 1 ? (
              <div className="hp-segmented" role="group" aria-label="Option">
                {trip.options.map((o) => <button key={o.label} type="button" aria-pressed={o.label === label} title={o.name} onClick={() => { location.hash = `#/plan/${id}/${o.label}`; }}>{o.label}</button>)}
              </div>
            ) : <Badge kind="option">Option {option.label}</Badge>}
          </div>
          <Totals plan={plan} currency={trip.currency} travellers={trip.travellers} compact onEstimate={() => run(() => edit('plan.fill_estimates', {}))} />
          {option.has_draft && (
            <section className="draft" aria-label="Unsaved changes">
              <div className="row row--between">
                <strong>{isNew ? 'Not saved yet' : 'Unsaved changes'}</strong>
                <span className="grow" />
                {diff && <span data-testid="difference" className="hp-caption">
                  {Number(diff.total) === 0 ? 'Same cost' : `${money(Math.abs(Number(diff.total)), trip.currency)} ${Number(diff.total) > 0 ? 'more' : 'less'}`}
                  {diff.travel_minutes !== 0 && ` · ${duration(diff.travel_minutes)} ${diff.travel_minutes > 0 ? 'more' : 'less'} travel`}
                  {Boolean(diff.awake_minutes) && ` · ${duration(diff.awake_minutes)} ${diff.awake_minutes! > 0 ? 'more' : 'less'} awake in places`}
                  {diff.nights_away !== 0 && ` · ${nights(Math.abs(diff.nights_away))} ${diff.nights_away > 0 ? 'more' : 'fewer'}`}
                </span>}
                <IconButton icon="undo-2" label="Undo" disabled={!option.changes.length} onClick={() => run(() => edit('draft.undo', {}))} />
              </div>
              <div className="row">
                <button type="button" className="hp-button hp-button--compact hp-button--primary" onClick={() => save('iteration')}>{isNew ? 'Save' : 'Replace with this'}</button>
                {!isNew && <button type="button" className="hp-button hp-button--compact" onClick={() => save('option')}><Icon name="git-branch" />Keep both</button>}
                {!isNew && <button type="button" className="hp-button hp-button--compact hp-button--quiet" onClick={() => run(() => edit('draft.discard', {}))}>Discard</button>}
              </div>
              {option.changes.length > 0 && (
                <details className="draft__changes" open={option.changes.some((c) => c.actor === 'assistant') || undefined}>
                  <summary>{option.changes.length === 1 ? '1 change' : `${option.changes.length} changes`}</summary>
                  <ol className="plain stack stack--tight" aria-label="Changes">
                    {option.changes.map((c, i) => <li key={i}>{c.summary} <span className="hp-caption">by {c.actor === 'assistant' ? 'the assistant' : 'you'}{c.from !== null && `, from “${c.from}”`}</span></li>)}
                  </ol>
                </details>
              )}
            </section>
          )}
        </div>
        <Removed title="Removed or replaced by the assistant" show={(e) => e.trip === id} onPutBack={() => void refresh()} />
        {problem && <Message kind="danger">{problem}</Message>}
        {notice && <Message>{notice}</Message>}
        {!trip.home && <Message>Set where you leave from in the <a href={`#/trip/${id}`}>trip's settings</a> to plan the flights there and back.</Message>}
        {!plan.stops.length && <><p className="hp-muted">No stops yet. Where to first?</p>{addBox}</>}
        <PlanGrid trip={trip} plan={plan} selected={selected} onSelect={setSelected} edit={edit} openForm={setForm} openPhoto={setPhoto} run={run} afterRoute={plan.stops.length ? addBox : undefined} />
      </div>
      <div className="hp-app__map">
        <RouteMap data={lastMap.current} basemap={{ url: config.basemapStyleUrl }} view={`${id}.${label}`} selected={selected} onSelect={setSelected}
          onPick={placing ? (lat, lon) => { const name = placing; setPlacing(''); addStop({ name, lat, lon }); } : undefined} />
      </div>
      {photo && <PhotoDialog trip={id} target={photo} plan={plan} onClose={() => { setPhoto(null); void refresh(); }} />}
      {form && <FormDialog spec={form} onClose={() => setForm(null)} />}
    </div>
  );
}
