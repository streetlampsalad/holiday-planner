// A highlight's video clip (specs/0016): added from a file Jack has downloaded, replaced or removed.
import { useState } from 'react';
import { CLIP_SECONDS } from '../../core/clips.ts';
import { act } from '../api.ts';
import { Icon, Message } from './ui.tsx';

/** A search there for the highlight's name. The app itself asks Pexels for nothing (CLIP-2). */
export const pexelsSearch = (name: string) => `https://www.pexels.com/search/videos/${encodeURIComponent(name)}/`;

async function upload(file: File, start: number): Promise<string> {
  // The file's own kind, so something that is not a video is refused by name.
  const res = await fetch(`/api/clips?start=${start}`, { method: 'POST', headers: { 'content-type': file.type || 'video/mp4' }, body: file });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  return (body as { clip: string }).clip;
}

export function ClipSection({ trip, place, name, clip }: { trip: string; place: string; name: string; clip?: string }) {
  const [start, setStart] = useState('0');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const subject = { trip, place, activity: name };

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
  const add = (file: File) => during('Cutting the clip…', async () => {
    await act('activity.set_clip', { ...subject, clip: await upload(file, Math.max(0, Number(start) || 0)) });
  });

  return (
    <section className="stack" aria-label="Video clip">
      {clip && <video className="clip-preview" src={`/api/clips/${clip}.mp4`} controls muted playsInline preload="metadata" />}
      <div className="row row--between">
        <span className="hp-field__label">Video clip, up to {CLIP_SECONDS} seconds, played when presenting</span>
        <a href={pexelsSearch(name)} target="_blank" rel="noreferrer">Search Pexels for videos</a>
      </div>
      {/* Bottoms level: the box has its label above it (UX-14). */}
      <div className="row row--end">
        <label className="hp-field clip-start">
          <span className="hp-field__label">Start at (seconds)</span>
          <input className="hp-input" type="number" min="0" step="any" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="hp-button file-button">
          {clip ? 'Replace the video' : 'Add a video file'}
          <input type="file" className="visually-hidden" accept="video/*" disabled={Boolean(busy)}
            onChange={(e) => { const file = e.target.files?.[0]; if (file) void add(file); e.target.value = ''; }} />
        </label>
        {clip && <button type="button" className="hp-button hp-button--quiet" disabled={Boolean(busy)} onClick={() => void during('Removing…', () => act('activity.remove_clip', subject))}><Icon name="trash-2" />Remove video</button>}
      </div>
      <div role="status">{busy && <span className="hp-muted">{busy}</span>}</div>
      {error && <Message kind="danger">{error}</Message>}
    </section>
  );
}
