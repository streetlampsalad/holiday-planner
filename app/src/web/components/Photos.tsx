// Photos of places and activities (specs/0014): the small ones in a plan, and choosing another.
import { useEffect, useState } from 'react';
import { suggestions } from '../../core/photo-words.ts';
import type { Choice } from '../../server/photos/wikimedia.ts';
import type { PhotoView, PlanView } from '../../server/views.ts';
import { act, get } from '../api.ts';
import { ClipSection } from './Clips.tsx';
import { Dialog, Icon, Message } from './ui.tsx';

/** What a photo is of: a place, or an activity there. */
export interface PhotoTarget {
  place: string;
  activity?: string;
  name: string;
}

const Inside = ({ photo, icon, small }: { photo: PhotoView; icon: string; small?: boolean }) =>
  photo ? <img src={photo.url} alt="" loading="lazy" /> : <Icon name={icon} small={small} />;

export const Thumb = ({ photo, icon, row }: { photo: PhotoView; icon: string; row?: boolean }) => (
  <span className={`hp-thumb${row ? ' hp-thumb--row' : ''}`} aria-hidden="true"><Inside photo={photo} icon={icon} small={row} /></span>
);

/** Opens the photo. In a plan that is only being read it is just the picture. */
export function PhotoButton({ photo, name, icon, onOpen }: { photo: PhotoView; name: string; icon: string; onOpen?(): void }) {
  if (!onOpen) return <Thumb photo={photo} icon={icon} />;
  const label = photo ? `Photo of ${name}` : `Add a photo of ${name}`;
  return <button type="button" className="hp-thumb" aria-label={label} title={label} onClick={onOpen}><Inside photo={photo} icon={icon} small={false} /></button>;
}

const base64 = (file: File) => new Promise<string>((done, failed) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => failed(new Error('That file could not be read'));
  reader.readAsDataURL(file);
});

export function PhotoDialog({ trip, target, plan, onClose }: { trip: string; target: PhotoTarget; plan: PlanView; onClose(): void }) {
  const stop = plan.stops.find((s) => s.place === target.place);
  const activity = stop?.days?.list.find((a) => a.name === target.activity);
  const photo = (target.activity === undefined ? stop?.photo : activity?.photo) ?? null;
  // Only a highlight has a clip (CLIP-1): a marked activity, or a named journey.
  const journey = plan.legs.find((l) => l.highlight_place === target.place && l.highlight === target.activity);
  const highlight = Boolean(journey || activity?.highlight);
  const offered = target.activity === undefined ? suggestions(target.name) : suggestions(target.name, stop?.name ?? '');
  const [words, setWords] = useState(offered[0]);
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const kind = target.activity === undefined ? 'place' : 'activity';
  const subject = { trip, place: target.place, ...(target.activity === undefined ? {} : { activity: target.activity }) };

  const during = async (what: string, work: () => Promise<unknown>) => {
    setBusy(what);
    setError('');
    try {
      await work();
    } catch (problem) {
      setError((problem as Error).message);
    }
    setBusy('');
  };
  const choose = (input: object) => during('Getting the photo…', async () => {
    await act(`${kind}.set_photo`, { ...subject, ...input });
    onClose();
  });
  const search = (typed: string) => {
    const text = typed.trim();
    if (!text) return;
    // A link is the picture itself. Anything else that looks like one is refused by the app with the reason.
    if (/^https?:/.test(text)) void choose({ link: text });
    else void during('Searching…', async () => setChoices(await get<Choice[]>(`/api/photo-search?q=${encodeURIComponent(text)}`)));
  };

  // With no photo yet, there is something to pick from at once (PIC-12).
  useEffect(() => { if (!photo) search(offered[0]); }, []);

  return (
    <Dialog title={target.name} wide onClose={onClose}>
      <div className="dialog-body">
        {photo && <div className="hp-banner hp-banner--large"><img src={photo.url} alt={`The photo of ${target.name}`} /></div>}
        {highlight && <ClipSection trip={trip} place={target.place} name={target.activity!} clip={journey ? journey.highlight_clip : activity!.clip} />}
        <form onSubmit={(e) => { e.preventDefault(); search(words); }} className="stack">
          <label className="hp-field">
            <span className="hp-field__label">{photo ? 'Find another, by words or a Wikimedia Commons link' : 'Find one, by words or a Wikimedia Commons link'}</span>
            <input className="hp-input" value={words} onChange={(e) => setWords(e.target.value)} />
          </label>
          {offered.length > 1 && (
            <div className="row" role="group" aria-label="Search for">
              {offered.map((text) => (
                <button key={text} type="button" className="hp-button hp-button--compact" disabled={Boolean(busy)} onClick={() => { setWords(text); search(text); }}>{text}</button>
              ))}
            </div>
          )}
          <div className="row">
            <button type="submit" className="hp-button hp-button--primary" disabled={Boolean(busy)}>Search</button>
            <label className="hp-button file-button">
              Use a picture file
              <input type="file" className="visually-hidden" accept="image/jpeg,image/png,image/webp" disabled={Boolean(busy)}
                onChange={(e) => { const file = e.target.files?.[0]; if (file) void during('Saving…', async () => { await act(`${kind}.set_photo`, { ...subject, mime: file.type, data_base64: await base64(file) }); onClose(); }); e.target.value = ''; }} />
            </label>
            <span className="grow" />
            {photo && <button type="button" className="hp-button hp-button--quiet" disabled={Boolean(busy)} onClick={() => void during('Removing…', async () => { await act(`${kind}.remove_photo`, subject); onClose(); })}><Icon name="trash-2" />Remove photo</button>}
          </div>
        </form>
        <div role="status">{busy && <span className="hp-muted">{busy}</span>}</div>
        {error && <Message kind="danger">{error}</Message>}
        {choices && !choices.length && !busy && <p className="hp-muted">Nothing was found. Try fewer or other words.</p>}
        {choices && choices.length > 0 && (
          <ul className="hp-photo-choices" aria-label="Photos found">
            {choices.map((c) => (
              <li key={c.link}><button type="button" className="hp-photo-choice" aria-label={`Use ${c.title}`} title={c.title} disabled={Boolean(busy)} onClick={() => void choose({ link: c.link })}><img src={c.preview} alt="" /></button></li>
            ))}
          </ul>
        )}
      </div>
      <div className="hp-dialog__actions"><button type="button" className="hp-button hp-button--quiet" onClick={onClose}>Close</button></div>
    </Dialog>
  );
}
