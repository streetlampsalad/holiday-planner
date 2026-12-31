// What the assistant removed or replaced, for the person to put back (specs/0007, AI-11).
import { useState } from 'react';
import type { Removed as Entry } from '../../server/actions/removed.ts';
import { putBack, useData } from '../api.ts';
import { FormDialog, type FormSpec } from './Form.tsx';
import { Message } from './ui.tsx';

const when = (at: string) => new Date(at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function Removed({ title, show, open, onPutBack }: { title: string; show(entry: Entry): boolean; open?: boolean; onPutBack?(): void }) {
  const { data, reload } = useData<Entry[]>('/api/removed');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<FormSpec | null>(null);
  const entries = data?.filter(show) ?? [];
  if (!entries.length && !problem && !form) return null;

  const done = async () => {
    await reload();
    onPutBack?.();
  };
  const send = async (entry: Entry) => {
    setProblem('');
    setBusy(true);
    try {
      const changed = await putBack(entry.id, false);
      if (changed === null) return await done();
      setForm({
        title: 'Put it back anyway?', message: changed, submit: 'Put it back',
        run: async () => {
          await putBack(entry.id, true);
          await done();
        },
      });
    } catch (e) {
      setProblem((e as Error).message);
      await reload();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="hp-card" aria-label={title}>
      <details className="removed" open={open}>
        <summary>{title} <span className="hp-caption">{entries.length}</span></summary>
        <ul className="plain rows">
          {entries.map((entry) => (
            <li key={entry.id} className="row" aria-label={entry.says}>
              <span className="grow">{entry.says} <span className="hp-caption">{when(entry.at)}</span></span>
              <button type="button" className="hp-button hp-button--compact" disabled={busy} onClick={() => void send(entry)}>Put back</button>
            </li>
          ))}
        </ul>
      </details>
      {problem && <Message kind="danger">{problem}</Message>}
      {form && <FormDialog spec={form} onClose={() => setForm(null)} />}
    </section>
  );
}
