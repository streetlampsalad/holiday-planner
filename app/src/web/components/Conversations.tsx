// The chats and research reports kept with a trip (specs/0007, AI-6 and AI-9).
import { useEffect, useRef, useState } from 'react';
import type { TripView } from '../../server/views.ts';
import { SHARE_LINK } from '../../core/share.ts';
import type { Conversation } from '../../core/types.ts';
import { act, get } from '../api.ts';
import { day, plural } from '../format.ts';
import { FormDialog, type FormSpec } from './Form.tsx';
import { linked } from './PlanGrid.tsx';
import { Icon, IconButton, Message } from './ui.tsx';

/** What the app said about a chat brought in before this trip's page was open. */
const said = new Map<string, string>();
export const sayOnTrip = (trip: string, note: string) => said.set(trip, note);

export function Conversations({ trip, onChange }: { trip: TripView; onChange(): void }) {
  const [form, setForm] = useState<FormSpec | null>(null);
  const [notice, setNotice] = useState(() => said.get(trip.id) ?? '');
  useEffect(() => void said.delete(trip.id), [trip.id]);
  const [problem, setProblem] = useState('');
  const [open, setOpen] = useState<Conversation | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const add = async (input: object) => {
    setNotice('');
    setProblem('');
    const added = await act<{ note?: string }>('conversation.add', { trip: trip.id, ...input });
    setNotice(added.note ?? '');
    onChange();
  };
  const run = (work: () => Promise<unknown>) => {
    setProblem('');
    work().catch((e: Error) => setProblem(e.message));
  };

  const paste: FormSpec = {
    title: 'Paste a conversation', submit: 'Add',
    fields: [
      { key: 'title', label: 'Title (optional)' },
      { key: 'text', label: 'Conversation or report', type: 'textarea', required: true },
    ],
    run: (v) => add({ title: v.title, text: v.text }),
  };
  const share: FormSpec = {
    title: 'Add from a Gemini link', submit: 'Read the link',
    message: 'In Gemini, share the chat and copy the public link. Reading it can take up to a minute.',
    fields: [{ key: 'link', label: 'Gemini share link', required: true }],
    run: (v) => add({ share_link: (v.link as string).trim() }),
  };
  const upload = (chosen: File) => run(async () => add({ title: chosen.name.replace(/\.[^.]+$/, ''), text: await chosen.text() }));

  return (
    <section className="hp-card" aria-label="Conversations and research">
      <p className="hp-muted">Bring in a chat or a report, then ask Claude to make or change the plan from it.</p>
      {notice && <Message>{linked(notice)}</Message>}
      {problem && <Message kind="danger">{problem}</Message>}
      <ul className="plain stack">
        {trip.conversations.map((c) => (
          <li key={c.id} className="stack stack--tight" aria-label={c.title}>
            <div className="row">
              <span className="grow">{c.title}</span>
              <IconButton icon="trash-2" label={`Remove ${c.title}`} onClick={() => setForm({
                title: `Remove ${c.title}?`, message: 'The stored copy is deleted. The plan stays as it is.', submit: 'Remove', danger: true,
                run: async () => { await act('conversation.remove', { trip: trip.id, conversation: c.id }); setOpen(null); onChange(); },
              })} />
            </div>
            <span className="hp-caption">Added {day(c.added_at.slice(0, 10))}{c.source_link && <> · {linked(c.source_link)}</>}</span>
            {c.source_link && SHARE_LINK.test(c.source_link) && <span className="hp-caption">Anyone with that link can read the chat. You can delete it at {linked('https://gemini.google.com/sharing')}</span>}
            {Boolean(c.changes?.length) && (
              <details>
                <summary>{plural(c.changes!.length, 'change')} made from it</summary>
                <ul className="plain stack stack--tight">{c.changes!.map((change, i) => <li key={i}>{change.summary}</li>)}</ul>
              </details>
            )}
            <span className="row">
              <button type="button" className="hp-button hp-button--compact hp-button--quiet" aria-expanded={open?.id === c.id}
                onClick={() => (open?.id === c.id ? setOpen(null) : run(async () => setOpen(await get<Conversation>(`/api/trips/${trip.id}/conversations/${c.id}`))))}>
                {open?.id === c.id ? 'Close' : 'Read'}
              </button>
            </span>
            {open?.id === c.id && <pre className="conversation-text">{open.text}</pre>}
          </li>
        ))}
      </ul>
      <div className="row">
        <button type="button" className="hp-button hp-button--compact" onClick={() => setForm(share)}><Icon name="plus" />Gemini link</button>
        <button type="button" className="hp-button hp-button--compact" onClick={() => setForm(paste)}><Icon name="plus" />Paste text</button>
        <button type="button" className="hp-button hp-button--compact" onClick={() => file.current!.click()}><Icon name="plus" />Upload a file</button>
        <input ref={file} type="file" accept=".txt,.md,text/plain,text/markdown" hidden aria-label="Conversation file"
          onChange={(e) => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) upload(chosen); }} />
      </div>
      {form && <FormDialog spec={form} onClose={() => setForm(null)} />}
    </section>
  );
}
